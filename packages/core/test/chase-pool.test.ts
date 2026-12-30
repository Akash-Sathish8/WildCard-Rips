import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  chaseChance,
  getPackDetail,
  getPullView,
  loadActivePool,
  purchasePack,
  refreshItemPrice,
  repriceAndRebalance,
  rotateSeed,
  solveLevel,
  VOLATILITIES,
  verifyPull,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData, widgetPrices } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

const EVERYDAY = [200n, 300n, 450n, 600n, 700n, 800n, 900n, 1000n, 1100n, 1250n, 1500n, 1800n, 2000n, 2500n, 3000n, 4000n, 5000n, 7000n];
const CONSOLES = [44999n, 49999n, 54999n];
const ONE_IN = { steady: 1000, classic: 500, wild: 250 } as const;

/** A $10 pack with three consoles at fixed odds, solved and stocked like the seed does it. */
async function chasePack() {
  const everyday = await createItems(env, EVERYDAY);
  const consoles = await createItems(env, CONSOLES);
  const values = [...EVERYDAY, ...CONSOLES];
  const chase = values.map((_, i) => i >= EVERYDAY.length);
  const band = { priceCents: 1000n, targetEvBps: 8730, evBandLowBps: 8230, evBandHighBps: 9230 };
  const solved = Object.fromEntries(VOLATILITIES.map((l) => [l, solveLevel(values, chase, band, l, l === 'wild' ? 'standard' : 'centered', ONE_IN[l])]));
  for (const l of VOLATILITIES) expect(solved[l]!.ok).toBe(true);
  const ids = [...everyday, ...consoles];
  const packId = await createActivePack(
    env,
    ids.map((itemId, i) => ({ itemId, chase: chase[i], weight: solved.classic!.weights![i]!, weightSteady: solved.steady!.weights![i]!, weightWild: solved.wild!.weights![i]! })),
    { priceCents: 1000n, target: 8730, low: 8230, high: 9230 },
  );
  await env.ctx.db.update(schema.packs).set({ classicShape: 'centered', chaseOneInSteady: 1000, chaseOneInClassic: 500, chaseOneInWild: 250 }).where(eq(schema.packs.id, packId));
  return { packId, everyday, consoles };
}

async function expectExactOdds(packId: string) {
  const pool = await loadActivePool(env.ctx.db, packId);
  for (const level of VOLATILITIES) {
    const weights = pool.map((p) => (level === 'classic' ? p.weight : level === 'steady' ? p.weightSteady! : p.weightWild!));
    const { num, den } = chaseChance(weights, pool.map((p) => p.chase));
    expect(den).toBe(num * BigInt(ONE_IN[level]));
  }
  return pool;
}

describe('fixed chase odds in a live pack', () => {
  it('publishes the chance per level and marks the chase items', async () => {
    const { packId, consoles } = await chasePack();
    await expectExactOdds(packId);
    const detail = await getPackDetail(env.ctx, packId, null);
    expect(Object.fromEntries(detail.volatilities.map((v) => [v.id, v.chaseOneIn]))).toEqual(ONE_IN);
    const chaseRows = detail.odds.filter((o) => o.chase);
    expect(chaseRows.map((o) => o.item.id).sort()).toEqual([...consoles].sort());
    // 1 in 500 split equally between three consoles: 1 in 1,500 each (666.67 ppm, shown floored).
    for (const o of chaseRows) expect(o.probabilityPpmBy.classic).toBe(666);
    // The pack card has no room for the odds, so consoles stay off it.
    expect(detail.topItems.length).toBeGreaterThan(0);
    for (const t of detail.topItems) expect(consoles).not.toContain(t.id);
  });

  it('a pull is drawn from the published weights and verifies', async () => {
    const { packId } = await chasePack();
    const user = await createUser(env, 10_000n);
    for (const volatility of VOLATILITIES) {
      const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, volatility });
      await rotateSeed(env.ctx, user);
      const view = await getPullView(env.ctx, pullId, user);
      const snapshot = view.fairness.poolSnapshot!;
      const pool = await loadActivePool(env.ctx.db, packId);
      const w = new Map(pool.map((p) => [p.itemId, volatility === 'classic' ? p.weight : volatility === 'steady' ? p.weightSteady : p.weightWild]));
      for (const e of snapshot) expect(e.weight).toBe(w.get(e.itemId));
      const res = verifyPull({
        serverSeed: view.fairness.serverSeed!,
        serverSeedHash: view.fairness.serverSeedHash,
        clientSeed: view.fairness.clientSeed,
        nonce: view.fairness.nonce,
        poolSnapshot: snapshot.map((e) => ({ entryId: '', ...e })),
        selectedItemId: view.fairness.selectedItemId,
      });
      expect(res.problems).toEqual([]);
      expect(res.valid).toBe(true);
    }
  });

  it('keeps the published chance exact when a console is repriced, and re-solves the rest to the target', async () => {
    const { packId, consoles } = await chasePack();
    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, consoles[2]!));
    widgetPrices.set((item!.attributes as { sku: string }).sku, 59999n);
    await refreshItemPrice(env.ctx, consoles[2]!);
    await repriceAndRebalance(env.ctx, env.admin, { feed: null, packIds: [packId] });
    const pool = await expectExactOdds(packId);
    expect(pool.find((p) => p.itemId === consoles[2])!.fmvCents).toBe(59999n);
    const detail = await getPackDetail(env.ctx, packId, null);
    expect(detail.status).toBe('active');
    for (const v of detail.volatilities) expect(Math.abs(v.evRatioBps - (v.id === 'steady' ? 8530 : 8730))).toBeLessThanOrEqual(10);
  });

  it('when a console is removed the others share the same chance; with none left the pack pauses', async () => {
    const { packId, consoles } = await chasePack();
    const pe = schema.poolEntries;
    const remove = (ids: string[]) => env.ctx.db.update(pe).set({ status: 'removed', removedAt: new Date() }).where(and(eq(pe.packId, packId), inArray(pe.itemId, ids)));
    await remove([consoles[0]!]);
    await repriceAndRebalance(env.ctx, env.admin, { feed: null, packIds: [packId] });
    const pool = await expectExactOdds(packId);
    expect(pool.filter((p) => p.chase)).toHaveLength(2);
    expect((await getPackDetail(env.ctx, packId, null)).status).toBe('active');

    await remove([consoles[1]!, consoles[2]!]);
    await repriceAndRebalance(env.ctx, env.admin, { feed: null, packIds: [packId] });
    const [pack] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    expect(pack).toMatchObject({ status: 'paused', pausedReason: 'rebalance:chase_unavailable', pausedBy: 'rebalance' });
  });
});
