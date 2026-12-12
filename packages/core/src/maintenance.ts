/**
 * Housekeeping that keeps the database small: every byte in it is copied into the API at each boot
 * and shipped to D1 on every write that touches it.
 *
 * - compactPullSnapshots: pulls from before pool_snapshots carry their ~30 KB pool inline; move it
 *   to the shared copy (same proof, same answers from the API).
 * - pruneExpired: rows nothing reads any more (expired sessions and sign-in codes, old idempotency
 *   keys and wallet-link requests). Small transactions, so writes from players keep flowing.
 */
import { and, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { inTransaction, rawAll, rawRun, schema } from '@rip/db';
import type { CoreContext } from './context';
import { poolSnapshotKey, type PoolSnapshotEntry } from './fairness/fairness';

const DAY = 24 * 60 * 60 * 1000;

/** Move up to `limit` inline pull pools into pool_snapshots. Returns how many pulls moved. */
export async function compactPullSnapshots(ctx: CoreContext, limit = 50): Promise<number> {
  const rows = await rawAll<{ id: string; pool: string | PoolSnapshotEntry[] }>(
    ctx.db,
    sql`SELECT id, pool_snapshot AS pool FROM pulls WHERE pool_snapshot_hash IS NULL AND pool_snapshot <> '[]' LIMIT ${limit}`,
  );
  if (rows.length === 0) return 0;
  const now = ctx.now();
  await inTransaction(ctx.db, async (tx) => {
    for (const r of rows) {
      const entries = (typeof r.pool === 'string' ? JSON.parse(r.pool) : r.pool) as PoolSnapshotEntry[];
      const snap = poolSnapshotKey(entries);
      // The stored JSON must be exactly what the pull held, so the proof re-derives the same draw.
      await tx.insert(schema.poolSnapshots).values({ hash: snap.hash, entries, createdAt: now }).onConflictDoNothing({ target: schema.poolSnapshots.hash });
      await tx
        .update(schema.pulls)
        .set({ poolSnapshot: [], poolSnapshotHash: snap.hash })
        .where(and(sql`${schema.pulls.id} = ${r.id}`, isNull(schema.pulls.poolSnapshotHash)));
    }
  });
  return rows.length;
}

/** Compact every inline pull pool, `batch` pulls per transaction. */
export async function compactAllPullSnapshots(ctx: CoreContext, batch = 50, maxBatches = 10_000): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i++) {
    const n = await compactPullSnapshots(ctx, batch);
    total += n;
    if (n < batch) break;
  }
  return total;
}

export interface PruneReport {
  sessions: number;
  emailCodes: number;
  idempotencyKeys: number;
  walletLinkRequests: number;
}

/** Delete in batches of `batch` rows per transaction until nothing is left (or `maxBatches`). */
async function deleteInBatches(ctx: CoreContext, table: string, where: ReturnType<typeof sql>, batch: number, maxBatches: number): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i++) {
    const n = await inTransaction(ctx.db, async (tx) => {
      const ids = await rawAll<{ id: string }>(tx, sql`SELECT id FROM ${sql.identifier(table)} WHERE ${where} LIMIT ${batch}`);
      if (ids.length === 0) return 0;
      await rawRun(tx, sql`DELETE FROM ${sql.identifier(table)} WHERE id IN (${sql.join(ids.map((r) => sql`${r.id}`), sql`, `)})`);
      return ids.length;
    });
    total += n;
    if (n < batch) break;
  }
  return total;
}

/** Remove rows nothing reads any more. Safe to run any time; meant for the daily quiet hour. */
export async function pruneExpired(ctx: CoreContext, opts: { batch?: number; maxBatches?: number } = {}): Promise<PruneReport> {
  const now = ctx.now().getTime();
  const batch = opts.batch ?? 500;
  const maxBatches = opts.maxBatches ?? 200;
  const dayAgo = now - DAY;
  const s = schema.sessions;
  const c = schema.emailLoginCodes;
  const w = schema.walletLinkRequests;
  return {
    // Expired or signed out more than a day ago (a day of grace for "why was I signed out" questions).
    sessions: await deleteInBatches(ctx, 'sessions', or(lt(s.expiresAt, new Date(dayAgo)), and(isNotNull(s.revokedAt), lt(s.revokedAt, new Date(dayAgo))))!, batch, maxBatches),
    // Codes live 15 minutes; the per-email send cap looks back 15 minutes.
    emailCodes: await deleteInBatches(ctx, 'email_login_codes', lt(c.createdAt, new Date(dayAgo)), batch, maxBatches),
    // A client retries within seconds; 30 days covers any webhook redelivery (Whop retries ~3 days).
    idempotencyKeys: await deleteInBatches(ctx, 'idempotency_keys', lt(schema.idempotencyKeys.createdAt, new Date(now - 30 * DAY)), batch, maxBatches),
    walletLinkRequests: await deleteInBatches(ctx, 'wallet_link_requests', lt(w.expiresAt, new Date(dayAgo)), batch, maxBatches),
  };
}
