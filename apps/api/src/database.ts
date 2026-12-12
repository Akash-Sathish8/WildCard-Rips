/**
 * Open the API's database (Postgres, DATABASE_URL) and bring its schema up to date. Migrations
 * run under an advisory lock, so two containers starting at once (a rolling deploy) can't both
 * run one; each is a transaction of its own.
 */
import { checkLedgerInvariants } from '@rip/core';
import { openMigrated, type DbHandle } from '@rip/db';
import type { Env } from './env';

export async function openDatabase(env: Env, opts: { log?: (msg: string) => void } = {}): Promise<DbHandle> {
  const h = await openMigrated({
    url: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
    // A queue of buyers on one row gives up after 5 s (503) instead of holding connections.
    lockTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
    busyTimeoutMs: 5_000,
  });
  if (h.migrated.length) (opts.log ?? console.log)(`[db] migrated: ${h.migrated.join(', ')}`);
  return h;
}

export interface LedgerCheck {
  ok: boolean;
  problems: string[];
  ms: number;
}

/** The ledger's invariants, recomputed from every entry (the daily check and ops db:verify). */
export async function verifyLedger(db: DbHandle['db']): Promise<LedgerCheck> {
  const started = Date.now();
  const r = await checkLedgerInvariants(db);
  const problems = [
    ...(r.totalSum !== 0n ? [`entries sum to ${r.totalSum}, not 0`] : []),
    ...r.unbalancedTransactions.slice(0, 10).map((id) => `unbalanced ledger transaction ${id}`),
    ...r.cacheMismatches.slice(0, 10).map((m) => `${m.code}: balance ${m.cached}, entries ${m.actual}`),
    ...r.overdrawnUsers.slice(0, 10).map((c) => `${c} overdrawn`),
  ];
  return { ok: problems.length === 0, problems, ms: Date.now() - started };
}
