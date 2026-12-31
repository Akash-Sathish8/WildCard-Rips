import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { rawAll, schema } from '@rip/db';
import { checkLedgerInvariants, getPackDetail, inTransaction, postPackSale, purchasePack, restorePools } from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

async function expectLedgerClean() {
  const report = await checkLedgerInvariants(env.ctx.db);
  expect(report.totalSum).toBe(0n);
  expect(report.unbalancedTransactions).toEqual([]);
  expect(report.cacheMismatches).toEqual([]);
  const [row] = await rawAll<{ inv: string; items: string }>(env.ctx.db, sql`
    SELECT CAST((SELECT balance FROM ledger_balances WHERE code = 'system:inventory') AS TEXT) AS inv,
           CAST((SELECT COALESCE(SUM(cost_basis_cents), 0) FROM items WHERE owner_user_id IS NULL) AS TEXT) AS items`);
  expect(BigInt(row!.inv)).toBe(BigInt(row!.items));
}

/** What a pull did before draws were with replacement: the entry goes 'pulled' and the unit to the buyer. */
async function legacyPull(packId: string, itemId: string, userId: string, opts: { soldBack?: boolean } = {}) {
  await inTransaction(env.ctx.db, async (tx) => {
    await tx
      .update(schema.poolEntries)
      .set({ status: 'pulled', pulledAt: env.ctx.now() })
      .where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.itemId, itemId)));
    if (opts.soldBack) return; // sold back since: the unit is in inventory again, outside every pool
    const [item] = await tx.update(schema.items).set({ status: 'owned', ownerUserId: userId }).where(eq(schema.items.id, itemId)).returning();
    await postPackSale(tx, { pullId: randomUUID(), userId, packId, itemId, price: 1000n, itemCost: item!.costBasisCents });
  });
}

describe('restorePools', () => {
  it('reactivates units back in inventory, restocks units players hold, and is idempotent', async () => {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [500n, 900n, 1300n]);
    const packId = await createActivePack(env, items.map((itemId, i) => ({ itemId, weight: 10 + i, weightSteady: 20 + i, weightWild: 30 + i })), { priceCents: 1000n });
    await legacyPull(packId, items[0]!, user);
    await legacyPull(packId, items[1]!, user, { soldBack: true });
    expect((await getPackDetail(env.ctx, packId, null)).poolSize).toBe(1);
    await expectLedgerClean();

    const dry = await restorePools(env.ctx, env.admin, { dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.packs).toHaveLength(1);
    expect(dry.packs[0]).toMatchObject({ reactivated: 1, restocked: 1, intakeCents: 400n, activeBefore: 1, activeAfter: 3, skipped: [] });
    expect((await getPackDetail(env.ctx, packId, null)).poolSize).toBe(1);
    await expectLedgerClean();

    const real = await restorePools(env.ctx, env.admin);
    expect(real.packs[0]).toMatchObject({ reactivated: 1, restocked: 1, intakeCents: 400n, activeBefore: 1, activeAfter: 3 });
    const detail = await getPackDetail(env.ctx, packId, null);
    expect(detail.poolSize).toBe(3);
    expect(detail.status).toBe('active');
    await expectLedgerClean();

    // The restocked entry is a new unit of the same product with the old entry's weights.
    const active = await env.ctx.db
      .select({ itemId: schema.poolEntries.itemId, weight: schema.poolEntries.weight, weightSteady: schema.poolEntries.weightSteady, weightWild: schema.poolEntries.weightWild, title: schema.items.title, status: schema.items.status })
      .from(schema.poolEntries)
      .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
      .where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.status, 'active')));
    const [original] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, items[0]!));
    const restocked = active.find((a) => !items.includes(a.itemId))!;
    expect(restocked).toMatchObject({ weight: 10, weightSteady: 20, weightWild: 30, title: original!.title, status: 'available' });
    expect(original).toMatchObject({ status: 'owned', ownerUserId: user });
    expect(active.map((a) => a.itemId)).toContain(items[1]);
    // The old entry stays as history.
    const old = await env.ctx.db.select().from(schema.poolEntries).where(eq(schema.poolEntries.itemId, items[0]!));
    expect(old.map((o) => o.status)).toEqual(['pulled']);

    const again = await restorePools(env.ctx, env.admin);
    expect(again.packs[0]).toMatchObject({ reactivated: 0, restocked: 0, intakeCents: 0n, activeAfter: 3 });
    await expectLedgerClean();

    // And it rips.
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    await expectLedgerClean();
  });

  it('a restocked chase unit is still a chase unit of its group', async () => {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [500n, 1300n]);
    const packId = await createActivePack(env, items.map((itemId, i) => ({ itemId, weight: 10, chaseGroup: i === 1 ? ('retro' as const) : null })), { priceCents: 1000n });
    await legacyPull(packId, items[1]!, user);
    await restorePools(env.ctx, env.admin);
    const active = await env.ctx.db
      .select({ itemId: schema.poolEntries.itemId, chaseGroup: schema.poolEntries.chaseGroup })
      .from(schema.poolEntries)
      .where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.status, 'active')));
    expect(active).toHaveLength(2);
    expect(active.find((a) => a.itemId === items[0])!.chaseGroup).toBeNull();
    expect(active.find((a) => !items.includes(a.itemId))!.chaseGroup).toBe('retro');
  });

  it('skips a sold-back unit that is already in another active pool', async () => {
    const user = await createUser(env);
    const items = await createItems(env, [500n, 900n]);
    const a = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    await legacyPull(a, items[0]!, user, { soldBack: true });
    // Someone pooled the sold-back unit in another pack by hand.
    const b = await createActivePack(env, [{ itemId: items[0]!, weight: 1 }]);
    const report = await restorePools(env.ctx, env.admin);
    const ra = report.packs.find((p) => p.packId === a)!;
    expect(ra.reactivated).toBe(0);
    expect(ra.skipped).toEqual([expect.objectContaining({ itemId: items[0], reason: 'unit already in an active pool' })]);
    expect(report.packs.find((p) => p.packId === b)!.skipped).toEqual([]);
    await expectLedgerClean();
  });
});
