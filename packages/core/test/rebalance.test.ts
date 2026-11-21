import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  FeedError,
  ceilToDollar,
  checkEvBand,
  checkLedgerInvariants,
  getPullView,
  loadActivePool,
  parseFeedCsv,
  pausePack,
  purchasePack,
  refreshItemPrice,
  repriceAndRebalance,
  rotateSeed,
  setPriceOverride,
  bandFor,
  feedPriceAppliesTo,
  shipFeeForPull,
  solveWeights,
  verifyPull,
  type FeedRow,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData } from './helpers';

const BAND = { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };

describe('ceilToDollar', () => {
  it('rounds up to the next whole dollar', () => {
    expect(ceilToDollar(7999n)).toBe(8000n);
    expect(ceilToDollar(8000n)).toBe(8000n);
    expect(ceilToDollar(8001n)).toBe(8100n);
    expect(ceilToDollar(1n)).toBe(100n);
    expect(ceilToDollar(0n)).toBe(0n);
  });
});

describe('solveWeights', () => {
  it('lands on the target for a spread of values', () => {
    const values = [300n, 450n, 600n, 800n, 950n, 1200n, 2500n, 6000n];
    const r = solveWeights(values, BAND);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Math.abs(r.check.ratioBps - 9000)).toBeLessThanOrEqual(1);
    expect(r.weights.every((w) => Number.isInteger(w) && w >= 1 && w <= 1_000_000)).toBe(true);
  });

  it('leans on pricier bottles when the plain average is below target (Ace-like)', () => {
    const values = [14099n, 15000n, 16000n, 18000n, 20000n, 22000n, 25000n, 60000n, 90000n]; // average $311 vs a $450 target
    const r = solveWeights(values, { priceCents: 50000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.alpha).toBeLessThan(0);
    expect(Math.abs(r.check.ratioBps - 9000)).toBeLessThanOrEqual(1);
  });

  it('is deterministic', () => {
    const values = [500n, 700n, 1500n, 4000n];
    expect(solveWeights(values, BAND)).toEqual(solveWeights(values, BAND));
  });

  it('reports pools it cannot balance instead of clamping', () => {
    expect(solveWeights([], BAND)).toMatchObject({ ok: false, reason: 'empty_pool' });
    expect(solveWeights([500n, 0n], BAND)).toMatchObject({ ok: false, reason: 'invalid_value' });
    expect(solveWeights([2000n, 3000n], BAND)).toMatchObject({ ok: false, reason: 'infeasible' }); // every bottle above the band
    expect(solveWeights([100n, 200n], BAND)).toMatchObject({ ok: false, reason: 'infeasible' }); // every bottle below it
    expect(solveWeights([900n], BAND)).toMatchObject({ ok: true }); // one bottle, exactly 90%
    expect(solveWeights([700n, 700n], BAND)).toMatchObject({ ok: false, reason: 'infeasible' }); // equal values off target
  });
});

describe('parseFeedCsv', () => {
  const header = 'product_key,retail_cents,cost_cents,in_stock,source,as_of';
  it('parses rows, with cost and stock optional', () => {
    const rows = parseFeedCsv(`${header}\nkey-a,7999,6100,true,fx,2026-11-20\nkey-b,1500,,,fx,2026-11-20\nkey-c,900,,false,fx,2026-11-20\n`);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ productKey: 'key-a', retailCents: 7999n, costCents: 6100n, inStock: true, source: 'fx' });
    expect(rows[1]).toMatchObject({ costCents: null, inStock: null });
    expect(rows[2]!.inStock).toBe(false);
  });
  it('rejects malformed files with the line number', () => {
    expect(() => parseFeedCsv('')).toThrow(FeedError);
    expect(() => parseFeedCsv('product_key,retail_cents\nk,1')).toThrow(/missing/);
    expect(() => parseFeedCsv(`${header}\nk,79.99,,,fx,2026-11-20`)).toThrow(/line 2/);
    expect(() => parseFeedCsv(`${header}\nk,0,,,fx,2026-11-20`)).toThrow(/positive/);
    expect(() => parseFeedCsv(`${header}\nk,100,,,fx,2026-11-20\nk,200,,,fx,2026-11-20`)).toThrow(/twice/);
    expect(() => parseFeedCsv(`${header}\nk,100,,maybe,fx,2026-11-20`)).toThrow(/in_stock/);
    expect(() => parseFeedCsv(`${header}\nk,100,,,fx,someday`)).toThrow(/as_of/);
  });
});

describe('repriceAndRebalance', () => {
  const env = makeEnv({ poolSize: 20 });
  afterAll(() => env.handle.close());
  beforeEach(async () => {
    await resetData(env);
    env.alerts.length = 0;
  });
  const asOf = new Date('2026-11-20T00:00:00Z');
  const feedOf = (prices: Record<string, bigint | null>, extra: Partial<Record<string, Partial<FeedRow>>> = {}) => ({
    name: 'test',
    rows: Object.entries(prices)
      .filter(([, v]) => v !== null)
      .map(([productKey, retailCents]) => ({ productKey, retailCents: retailCents!, costCents: null, inStock: null, source: 'test', asOf, ...extra[productKey] })),
  });

  /** A pack of keyed bottles k0..kn at the given values, band 85–95%. */
  async function keyedPack(values: bigint[], opts: { priceCents?: bigint } = {}) {
    const ids = await createItems(env, values);
    for (const [i, id] of ids.entries()) await env.ctx.db.update(schema.items).set({ productKey: `k${i}` }).where(eq(schema.items.id, id));
    const solved = solveWeights(values, { ...BAND, priceCents: opts.priceCents ?? 1000n });
    if (!solved.ok) throw new Error('test pool not solvable');
    const packId = await createActivePack(env, ids.map((itemId, i) => ({ itemId, weight: solved.weights[i]! })), { priceCents: opts.priceCents ?? 1000n, target: 9000, low: 8500, high: 9500 });
    return { ids, packId };
  }
  const packRow = async (id: string) => (await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, id)))[0]!;
  const entryOf = async (packId: string, itemId: string) =>
    (await env.ctx.db.select().from(schema.poolEntries).where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.itemId, itemId))))[0]!;
  const ratio = async (packId: string) => {
    const pack = await packRow(packId);
    return checkEvBand(pack, await loadActivePool(env.ctx.db, packId));
  };

  it('reprices (rounded up) and re-solves the odds in one step, without pausing', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    // A big jump on one bottle would push EV far out of band if applied on its own.
    const report = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 6199n }), acceptMoves: true });
    expect(report.aborted).toBeNull();
    const pack = report.packs[0]!;
    expect(pack).toMatchObject({ outcome: 'rebalanced', statusAfter: 'active', pricesChanged: 5 });
    expect(Math.abs(pack.ratioBpsAfter! - 9000)).toBeLessThanOrEqual(1);
    const items = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, ids));
    expect(items.map((i) => i.fmvCents).sort((a, b) => Number(a! - b!))).toEqual([500n, 700n, 1000n, 1600n, 6200n]);
    expect(items.every((i) => i.oracleFmvSource === 'feed:test')).toBe(true);
    expect((await packRow(packId)).status).toBe('active');
    expect((await ratio(packId)).ok).toBe(true);
    expect(env.alerts.filter((a) => a.code === 'pack_auto_paused')).toEqual([]);
    const audits = await env.ctx.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'pack.rebalanced'));
    expect(audits).toHaveLength(1);
    expect((await env.ctx.db.select().from(schema.productPrices)).length).toBe(5);
  });

  it('solves Steady and Wild alongside Classic, each on its own payout', async () => {
    const { packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const before = await loadActivePool(env.ctx.db, packId);
    expect(before.every((p) => p.weightSteady === null && p.weightWild === null)).toBe(true);
    const report = await repriceAndRebalance(env.ctx, env.admin, { feed: null });
    const levels = report.packs[0]!.levelsBps;
    expect(Math.abs(levels.classic! - 9000)).toBeLessThanOrEqual(1);
    expect(Math.abs(levels.steady! - 8800)).toBeLessThanOrEqual(2);
    expect(Math.abs(levels.wild! - 9200)).toBeLessThanOrEqual(2);
    const after = await loadActivePool(env.ctx.db, packId);
    expect(after.every((p) => p.weightSteady !== null && p.weightWild !== null)).toBe(true);
    // Classic odds didn't move: they were already solved.
    expect(after.map((p) => p.weight).sort()).toEqual(before.map((p) => p.weight).sort());
    const again = await repriceAndRebalance(env.ctx, env.admin, { feed: null });
    expect(again.packs[0]).toMatchObject({ weightsChanged: 0 });
  });

  it('a second run with the same feed changes nothing', async () => {
    await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const feed = feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 3099n });
    await repriceAndRebalance(env.ctx, env.admin, { feed });
    const again = await repriceAndRebalance(env.ctx, env.admin, { feed });
    expect(again.packs[0]).toMatchObject({ outcome: 'unchanged', pricesChanged: 0, weightsChanged: 0 });
  });

  it('pulls a bottle the feed no longer prices, and puts it back once it does', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const r1 = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n }) });
    expect(r1.packs[0]!.pulled).toEqual([{ itemId: ids[4], productKey: 'k4', reason: 'unpriced' }]);
    expect(await entryOf(packId, ids[4]!)).toMatchObject({ status: 'removed', removedReason: 'unpriced' });
    expect((await packRow(packId)).status).toBe('active');

    const r2 = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: 3000n }) });
    expect(r2.packs[0]!.restored).toEqual([{ itemId: ids[4], productKey: 'k4' }]);
    expect(await entryOf(packId, ids[4]!)).toMatchObject({ status: 'active', removedReason: null });
    expect((await ratio(packId)).ok).toBe(true);
  });

  it('takes out-of-stock bottles out, and never restores a manual removal', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: 3000n }, { k3: { inStock: false } }) });
    expect(await entryOf(packId, ids[3]!)).toMatchObject({ status: 'removed', removedReason: 'out_of_stock' });

    await env.ctx.db.update(schema.poolEntries).set({ removedReason: null }).where(eq(schema.poolEntries.itemId, ids[3]!)); // as if removed by hand
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: 3000n }) });
    expect((await entryOf(packId, ids[3]!)).status).toBe('removed');
  });

  it('keeps a hand-priced bottle in the pack even without a feed price', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await setPriceOverride(env.ctx, env.admin, ids[4]!, 3200n, 'Vintage batch, priced by hand');
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n }) });
    expect(r.packs[0]!.pulled).toEqual([]);
    expect((await entryOf(packId, ids[4]!)).status).toBe('active');
  });

  it('holds a price that moved more than 50% until accepted', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const feed = feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: 7000n });
    const r1 = await repriceAndRebalance(env.ctx, env.admin, { feed });
    expect(r1.held).toEqual([{ productKey: 'k4', fromCents: '3000', toCents: '7000' }]);
    expect(await entryOf(packId, ids[4]!)).toMatchObject({ status: 'removed', removedReason: 'held' });
    const [held] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, ids[4]!));
    expect(held!.fmvCents).toBe(3000n);
    expect(env.alerts.some((a) => a.code === 'reprice_held')).toBe(true);

    const r2 = await repriceAndRebalance(env.ctx, env.admin, { feed, acceptMoves: true });
    expect(r2.packs[0]!.restored.map((r) => r.itemId)).toEqual([ids[4]]);
    const [moved] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, ids[4]!));
    expect(moved!.fmvCents).toBe(7000n);
    expect((await ratio(packId)).ok).toBe(true);
  });

  it('aborts without writing when the feed covers too little', async () => {
    const { ids } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 999n, k1: 999n, k2: 999n }) });
    expect(r.aborted).toMatch(/60\.0%/);
    const items = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, ids));
    expect(items.every((i) => i.oracleFmvSource === 'test_oracle')).toBe(true);
    expect(await env.ctx.db.select().from(schema.productPrices)).toEqual([]);
    expect(env.alerts.some((a) => a.code === 'reprice_aborted')).toBe(true);
  });

  it('aborts when a pooled bottle is not linked to a product', async () => {
    const { ids } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await env.ctx.db.update(schema.items).set({ productKey: null }).where(eq(schema.items.id, ids[0]!));
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k1: 600n, k2: 900n, k3: 1500n, k4: 3000n }) });
    expect(r.aborted).toMatch(/aren't linked/);
  });

  it('a dry run reports the same changes and writes nothing', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const weightsBefore = (await loadActivePool(env.ctx.db, packId)).map((p) => p.weight).sort();
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n }), dryRun: true });
    expect(r.packs[0]).toMatchObject({ outcome: 'rebalanced', pricesChanged: 4 });
    expect(r.packs[0]!.pulled.map((p) => p.itemId)).toEqual([ids[4]]);
    expect((await entryOf(packId, ids[4]!)).status).toBe('active');
    expect((await loadActivePool(env.ctx.db, packId)).map((p) => p.weight).sort()).toEqual(weightsBefore);
    const items = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, ids));
    expect(items.every((i) => i.oracleFmvSource === 'test_oracle')).toBe(true);
    expect(await env.ctx.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'pack.rebalanced'))).toEqual([]);
    expect(env.alerts).toEqual([]);
  });

  it('resumes a pack the EV guard paused, but leaves an admin pause alone', async () => {
    const a = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await env.ctx.db.update(schema.packs).set({ status: 'paused', pausedBy: 'ev_guard', pausedReason: 'ev_guard:below_band' }).where(eq(schema.packs.id, a.packId));
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: null, onlyAutoPaused: true });
    expect(r.packs.find((p) => p.packId === a.packId)).toMatchObject({ statusBefore: 'paused', statusAfter: 'active' });
    expect((await packRow(a.packId)).pausedBy).toBeNull();

    await pausePack(env.ctx, env.admin, a.packId, 'Supplier issue');
    expect((await packRow(a.packId)).pausedBy).toBe('admin');
    const r2 = await repriceAndRebalance(env.ctx, env.admin, { feed: null });
    expect(r2.packs[0]).toMatchObject({ outcome: 'skipped' });
    expect((await packRow(a.packId)).status).toBe('paused');
  });

  it('pauses a pack whose odds cannot reach the band, and alerts', async () => {
    const { packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    // Everything gets cheap: no weighting reaches 85%.
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 200n, k1: 250n, k2: 300n, k3: 350n, k4: 400n }), acceptMoves: true });
    expect(r.packs[0]).toMatchObject({ outcome: 'paused', statusAfter: 'paused' });
    expect(await packRow(packId)).toMatchObject({ status: 'paused', pausedBy: 'rebalance' });
    expect(env.alerts.some((x) => x.code === 'pack_auto_paused')).toBe(true);
    // Prices recover: the next run resumes it.
    const r2 = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: 3000n }), acceptMoves: true });
    expect(r2.packs[0]).toMatchObject({ statusAfter: 'active' });
  });

  const evenPool = Array.from({ length: 24 }, (_, i) => BigInt(600 + i * 25));
  const evenFeed = () => feedOf(Object.fromEntries(evenPool.map((v, i) => [`k${i}`, v + 49n])));

  it('pulls made before a rebalance still verify after it', async () => {
    const { packId } = await keyedPack(evenPool);
    const user = await createUser(env, 100_000n);
    const pullIds: string[] = [];
    for (let i = 0; i < 3; i++) pullIds.push((await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC })).pullId);
    await repriceAndRebalance(env.ctx, env.admin, { feed: evenFeed() });
    await rotateSeed(env.ctx, user);
    for (const id of pullIds) {
      const v = await getPullView(env.ctx, id, user);
      const res = verifyPull({
        serverSeed: v.fairness.serverSeed!,
        serverSeedHash: v.fairness.serverSeedHash,
        clientSeed: v.fairness.clientSeed,
        nonce: v.fairness.nonce,
        poolSnapshot: v.fairness.poolSnapshot!.map((e) => ({ entryId: '', ...e })),
        selectedItemId: v.fairness.selectedItemId,
      });
      expect(res.problems).toEqual([]);
    }
    // A pulled bottle's sell-back value stays what it was at reveal.
    const v = await getPullView(env.ctx, pullIds[0]!, user);
    expect(v.buyback.offerCents).toBe(v.fmvAtRevealCents);
  });

  it('purchases during a rebalance serialize on the pack lock', async () => {
    const { packId } = await keyedPack(evenPool);
    const users = await Promise.all([1, 2, 3].map(() => createUser(env, 10_000n)));
    const feed = evenFeed();
    const results = await Promise.allSettled([
      ...users.map((userId) => purchasePack(env.ctx, { userId, packId, idempotencyKey: idem(), geo: GEO_NC })),
      repriceAndRebalance(env.ctx, env.admin, { feed }),
    ]);
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await checkLedgerInvariants(env.ctx.db)).toEqual({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('new units of a product the feed quotes are priced from the feed at intake', async () => {
    await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 3099n }) });
    const [fresh] = await createItems(env, [100n]);
    await env.ctx.db.update(schema.items).set({ productKey: 'k4' }).where(eq(schema.items.id, fresh!));
    await refreshItemPrice(env.ctx, fresh!);
    const [row] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, fresh!));
    expect(row).toMatchObject({ fmvCents: 3100n, oracleFmvSource: 'feed:test' });
  });

  // --- Review 2026-11-21 pricing/margin fixes ---

  it('ignores stale quotes, and aborts when every quote is stale (#27, #44)', async () => {
    await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const old = new Date(env.ctx.now().getTime() - 10 * 86_400_000);
    const allStale = await repriceAndRebalance(env.ctx, env.admin, {
      feed: feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 3099n }, { k0: { asOf: old }, k1: { asOf: old }, k2: { asOf: old }, k3: { asOf: old }, k4: { asOf: old } }),
    });
    expect(allStale.aborted).toMatch(/stale/);
    expect(allStale.packs).toEqual([]);
    expect(env.alerts.some((a) => a.code === 'reprice_aborted')).toBe(true);

    // One stale quote: that bottle counts as unpriced and leaves the pack; the rest are repriced.
    const some = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 3099n }, { k4: { asOf: old } }) });
    expect(some.aborted).toBeNull();
    expect(some.staleQuotes).toBe(1);
    expect(some.packs[0]!.pulled.map((p) => [p.productKey, p.reason])).toEqual([['k4', 'unpriced']]);
  });

  it('counts coverage only over products still for sale, so churn never aborts every run (#10)', async () => {
    await keyedPack([300n, 400n, 500n, 600n, 700n, 800n, 900n, 1200n, 1500n, 2500n]);
    const quote = (keys: number[]) => feedOf(Object.fromEntries(keys.map((k) => [`k${k}`, BigInt([300, 400, 500, 600, 700, 800, 900, 1200, 1500, 2500][k]! - 1)])));
    // Day 1: the feed drops k8 and k9 (80% coverage), so they leave the pack.
    const day1 = await repriceAndRebalance(env.ctx, env.admin, { feed: quote([0, 1, 2, 3, 4, 5, 6, 7]) });
    expect(day1.aborted).toBeNull();
    // Day 2: k7 drops too. Counted over all ten that's 70% and would abort; over what's for sale it's 7/8.
    const day2 = await repriceAndRebalance(env.ctx, env.admin, { feed: quote([0, 1, 2, 3, 4, 5, 6]) });
    expect(day2.aborted).toBeNull();
    expect(day2.coverageBps).toBe(8750);
  });

  it('caps every level inside the pack band: Wild never pays above the ceiling (#4, #5)', () => {
    const band = { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
    expect(bandFor(band, 'wild')).toMatchObject({ targetEvBps: 9200, evBandLowBps: 8700, evBandHighBps: 9500 });
    expect(bandFor(band, 'steady')).toMatchObject({ targetEvBps: 8800, evBandLowBps: 8500, evBandHighBps: 9300 });
    expect(bandFor(band, 'classic')).toMatchObject({ targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 });
  });

  it('reports each level’s expected margin, and enforces the floor (#14)', async () => {
    // Units cost 80% of their value (createItems default), so Classic at 90% keeps about 28%.
    const { packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const open = await repriceAndRebalance(env.ctx, env.admin, { feed: null, margin: { floorBps: 0, processorFeeBps: 0, labelCostCents: 0n } });
    const m = open.packs[0]!.levelsMarginBps;
    expect(Math.abs(m.classic! - 2800)).toBeLessThanOrEqual(5);
    expect(m.steady!).toBeGreaterThan(m.classic!);
    expect(m.wild!).toBeLessThan(m.classic!);
    expect((await packRow(packId)).status).toBe('active');

    // A 29% floor: Wild (about 26.4%) is withdrawn, Classic (28%) pauses the pack, Steady (29.6%) stays solved.
    const strict = await repriceAndRebalance(env.ctx, env.admin, { feed: null, margin: { floorBps: 2900, processorFeeBps: 0, labelCostCents: 0n } });
    expect(strict.packs[0]).toMatchObject({ statusAfter: 'paused' });
    expect((await packRow(packId)).pausedReason).toMatch(/margin_floor/);
    const pool = await loadActivePool(env.ctx.db, packId);
    expect(pool.every((p) => p.weightWild === null)).toBe(true);
    expect(pool.every((p) => p.weightSteady !== null)).toBe(true);
    expect(env.alerts.map((a) => a.code)).toEqual(expect.arrayContaining(['volatility_withdrawn', 'pack_auto_paused']));

    // Labels count for bottles that ship free: a $10 label on the two $15+ bottles lowers the margin.
    const labelled = await repriceAndRebalance(env.ctx, env.admin, { feed: null, packIds: [packId], margin: { floorBps: -10_000, processorFeeBps: 100, labelCostCents: 1000n, freeShippingFromCents: 1500n } });
    expect(labelled.packs[0]!.levelsMarginBps.classic!).toBeLessThan(m.classic! - 100);
  });

  it('reprices bottles in a pack an admin paused, without touching its odds (#28)', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await pausePack(env.ctx, env.admin, packId, 'Supplier issue');
    const before = await loadActivePool(env.ctx.db, packId);
    const report = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 3099n }) });
    expect(report.packs[0]).toMatchObject({ outcome: 'skipped' });
    expect(report.otherItemsRepriced).toBe(5);
    const items = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, ids));
    expect(items.map((i) => i.oracleFmvCents).sort((a, b) => Number(a! - b!))).toEqual([500n, 700n, 1000n, 1600n, 3100n]);
    const after = await loadActivePool(env.ctx.db, packId);
    expect(after.map((p) => p.weight)).toEqual(before.map((p) => p.weight));
    expect((await packRow(packId)).status).toBe('paused');
  });
});

describe('feed price rules and the ship fee', () => {
  it('lets the category decide whether a feed price fits a unit (#45)', () => {
    const registry = {
      has: (id: string) => id === 'cat',
      get: () => ({
        itemSchema: { safeParse: (a: unknown) => ({ success: true, data: a }) },
        feedPriceApplies: (a: { sealed: boolean }) => a.sealed,
      }),
    } as unknown as Parameters<typeof feedPriceAppliesTo>[0]['registry'];
    expect(feedPriceAppliesTo({ registry }, 'cat', { sealed: true })).toBe(true);
    expect(feedPriceAppliesTo({ registry }, 'cat', { sealed: false })).toBe(false);
    expect(feedPriceAppliesTo({ registry }, 'other', {})).toBe(true);
  });

  it('keeps shipping free when the bottle was worth the threshold at the reveal (#29)', () => {
    expect(shipFeeForPull(9_500n, 12_000n)).toBe(0n);
    expect(shipFeeForPull(12_000n, 9_500n)).toBe(0n);
    expect(shipFeeForPull(null, 12_000n)).toBe(0n);
    expect(shipFeeForPull(9_000n, 9_500n)).toBe(999n);
  });
});
