import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { rawAll, rawRun, schema } from '@rip/db';
import { compactAllPullSnapshots, getPullView, pruneExpired, purchasePack } from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

const DAY = 24 * 60 * 60 * 1000;

async function pullRow(id: string) {
  const [row] = await rawAll<{ inline: unknown; hash: string | null }>(env.ctx.db, sql`SELECT pool_snapshot AS inline, pool_snapshot_hash AS hash FROM pulls WHERE id = ${id}`);
  return row!;
}

describe('pool snapshots', () => {
  it('a pull keeps its pool once in pool_snapshots, shared by every pull of the same pool', async () => {
    const user = await createUser(env, 10_000n);
    const items = await createItems(env, [500n, 900n, 1200n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n });
    const a = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const b = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    expect((await pullRow(a.pullId)).inline).toEqual([]);
    expect((await pullRow(a.pullId)).hash).toBe((await pullRow(b.pullId)).hash);
    expect(await env.ctx.db.select().from(schema.poolSnapshots)).toHaveLength(1);
    const view = await getPullView(env.ctx, a.pullId, user);
    expect(view.fairness.poolSize).toBe(3);
    expect(view.fairness.poolSnapshot).toHaveLength(3);
    expect(view.fairness.selectedItemId).toBe(view.fairness.poolSnapshot![view.fairness.selectedIndex]!.itemId);
  });

  it('compacting an old inline pull moves its pool and changes nothing the player or the proof sees', async () => {
    const user = await createUser(env, 10_000n);
    const items = await createItems(env, [500n, 900n, 3000n, 4000n]);
    const packId = await createActivePack(env, items.map((itemId, i) => ({ itemId, weight: i + 1 })), { priceCents: 3000n });
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const before = await getPullView(env.ctx, pullId, user);
    // As a pull from before pool_snapshots: pool inline, no hash.
    const [snap] = await env.ctx.db.select().from(schema.poolSnapshots);
    await rawRun(env.ctx.db, sql`UPDATE pulls SET pool_snapshot = ${JSON.stringify(snap!.entries)}, pool_snapshot_hash = NULL WHERE id = ${pullId}`);
    await rawRun(env.ctx.db, sql`DELETE FROM pool_snapshots`);
    expect(await getPullView(env.ctx, pullId, user)).toEqual(before);

    expect(await compactAllPullSnapshots(env.ctx, 1)).toBe(1);
    expect((await pullRow(pullId)).inline).toEqual([]);
    const after = await getPullView(env.ctx, pullId, user);
    expect(after).toEqual(before);
    expect(await compactAllPullSnapshots(env.ctx)).toBe(0);

  });
});

describe('pruneExpired', () => {
  it('deletes expired sessions, old codes and idempotency keys; keeps live ones', async () => {
    const user = await createUser(env, 0n);
    const now = env.ctx.now().getTime();
    await env.ctx.db.insert(schema.sessions).values([
      { tokenHash: 'old', userId: user, expiresAt: new Date(now - 2 * DAY) },
      { tokenHash: 'revoked', userId: user, expiresAt: new Date(now + DAY), revokedAt: new Date(now - 2 * DAY) },
      { tokenHash: 'live', userId: user, expiresAt: new Date(now + DAY) },
    ]);
    await env.ctx.db.insert(schema.emailLoginCodes).values([
      { email: 'a@b.c', codeHash: 'h', expiresAt: new Date(now - 2 * DAY), createdAt: new Date(now - 2 * DAY) },
      { email: 'a@b.c', codeHash: 'h', expiresAt: new Date(now + 60_000) },
    ]);
    await env.ctx.db.insert(schema.idempotencyKeys).values([
      { principal: 'p', scope: 's', key: 'old', requestHash: 'r', responseStatus: 200, responseBody: {}, createdAt: new Date(now - 31 * DAY) },
      { principal: 'p', scope: 's', key: 'new', requestHash: 'r', responseStatus: 200, responseBody: {} },
    ]);
    const report = await pruneExpired(env.ctx, { batch: 1 });
    expect(report).toMatchObject({ sessions: 2, emailCodes: 1 });
    expect(report.idempotencyKeys).toBeGreaterThanOrEqual(1);
    expect((await env.ctx.db.select().from(schema.sessions)).map((s) => s.tokenHash)).toEqual(['live']);
    expect(await env.ctx.db.select().from(schema.emailLoginCodes)).toHaveLength(1);
    expect((await env.ctx.db.select().from(schema.idempotencyKeys)).map((k) => k.key)).toContain('new');
  });
});
