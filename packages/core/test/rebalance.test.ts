import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  DRIFT_ALERT_BPS,
  FeedError,
  MAX_EV_BPS,
  STORE_CHECK_STALE_MS,
  SOLVE_TOLERANCE_BPS,
  VOLATILITIES,
  bandFor,
  ceilToDollar,
  checkEvBand,
  correctDrift,
  findDriftedPacks,
  solveVolatility,
  checkLedgerInvariants,
  getPullView,
  inTransaction,
  lockPack,
  loadActivePool,
  parseFeedCsv,
  pausePack,
  purchasePack,
  nextStockSeq,
  recordStock,
  refreshItemPrice,
  repriceAndRebalance,
  rotateSeed,
  setPackEvTarget,
  setPackPrice,
  removeProductsFromPools,
  resumePack,
  setPriceOverrides,
  setPriceOverride,
  solveWeights,
  verifyPull,
  type FeedRow,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData, widgetPrices, widgetsPlugin } from './helpers';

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

describe('the solver never lets the house edge drift', () => {
  it('a solve that succeeds lands within 10 bp of its level\'s target and under 100%, for any pool (property)', () => {
    const value = fc.integer({ min: 100, max: 500_000 }).map(BigInt);
    fc.assert(
      fc.property(
        fc.array(value, { minLength: 1, maxLength: 120 }),
        fc.integer({ min: 500, max: 250_000 }).map(BigInt),
        fc.integer({ min: 8000, max: 9500 }),
        (values, priceCents, target) => {
          const band = { priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: Math.min(target + 500, MAX_EV_BPS - 1) };
          for (const level of VOLATILITIES) {
            const r = solveVolatility(values, band, level);
            if (!r.ok) continue;
            expect(Math.abs(r.check.ratioBps - bandFor(band, level).targetEvBps)).toBeLessThanOrEqual(SOLVE_TOLERANCE_BPS);
            expect(r.check.ratioBps).toBeLessThan(MAX_EV_BPS);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('fails a solve that lands in the band but off the target, instead of selling it', () => {
    // Two equal values at 92%: inside the 85–95% band, but no weighting can move it to 90%.
    expect(solveWeights([920n, 920n], BAND)).toMatchObject({ ok: false, reason: 'infeasible' });
    expect(solveWeights([920n, 920n], BAND).check).toMatchObject({ ok: true, ratioBps: 9200 });
  });

  it('a band that reaches 100% still refuses a pool paying 100%', () => {
    const wide = { priceCents: 1000n, targetEvBps: 9900, evBandLowBps: 9400, evBandHighBps: 10_400 };
    expect(checkEvBand(wide, [{ itemId: 'a', weight: 1, fmvCents: 1000n }])).toMatchObject({ ok: false, reason: 'above_band' });
    expect(checkEvBand(wide, [{ itemId: 'a', weight: 1, fmvCents: 990n }])).toMatchObject({ ok: true });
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
  const env = makeEnv();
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

  it('a live-priced category (bullion) is requoted from its oracle, rounded up, before the odds are re-solved', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const items = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, ids));
    widgetsPlugin.livePrices = true;
    try {
      // Spot moved: every unit is worth 20% more, at odd cents.
      for (const i of items) widgetPrices.set((i.attributes as { sku: string }).sku, (i.fmvCents! * 12n) / 10n + 7n);
      const report = await repriceAndRebalance(env.ctx, env.admin, { feed: null });
      expect(report.liveRepriced).toBe(5);
      const after = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, ids));
      for (const i of after) {
        const before = items.find((x) => x.id === i.id)!;
        expect(i.fmvCents).toBe(ceilToDollar((before.fmvCents! * 12n) / 10n + 7n));
      }
      expect(Math.abs(report.packs[0]!.ratioBpsAfter! - 9000)).toBeLessThanOrEqual(1);
      expect((await ratio(packId)).ok).toBe(true);
      // The frequent tick leaves live prices alone.
      const tick = await repriceAndRebalance(env.ctx, env.admin, { feed: null, onlyAutoPaused: true });
      expect(tick.liveRepriced).toBeUndefined();
    } finally {
      delete widgetsPlugin.livePrices;
      widgetPrices.clear();
    }
  });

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
    expect(Math.abs(levels.wild! - 9000)).toBeLessThanOrEqual(2);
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

  describe('sold out at the store (decision 2026-12-27: it stays winnable, a win is bought elsewhere)', () => {
    const full = { k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: 3000n };
    const soldOutK3 = { k3: { inStock: false } };
    const itemOf = async (id: string) => (await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, id)))[0]!;
    /** As a run from before the decision left it: taken out as sold out. */
    const removeAsSoldOut = (packId: string, itemId: string) =>
      env.ctx.db
        .update(schema.poolEntries)
        .set({ status: 'removed', removedAt: asOf, removedReason: 'out_of_stock' })
        .where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.itemId, itemId)));
    const expectOnTarget = async (packId: string) => {
      const check = await ratio(packId);
      expect(check.ok).toBe(true);
      expect(Math.abs(check.ratioBps! - 9000)).toBeLessThanOrEqual(SOLVE_TOLERANCE_BPS);
      expect(check.ratioBps!).toBeLessThan(MAX_EV_BPS);
    };

    it('a sold-out item stays in its pack at its price, with the odds on target', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf(full, soldOutK3) });
      expect(r.packs[0]!.pulled).toEqual([]);
      expect(r.packs[0]!.poolSizeAfter).toBe(5);
      expect(await entryOf(packId, ids[3]!)).toMatchObject({ status: 'active', removedReason: null });
      expect((await itemOf(ids[3]!)).fmvCents).toBe(1500n);
      expect((await packRow(packId)).status).toBe('active');
      const pool = await loadActivePool(env.ctx.db, packId);
      expect(pool.find((p) => p.itemId === ids[3])!.weight).toBeGreaterThan(0);
      await expectOnTarget(packId);
    });

    it('a sold-out item can be drawn, and the pull verifies', async () => {
      const { ids, packId } = await keyedPack([900n]);
      await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 900n }, { k0: { inStock: false } }) });
      expect((await packRow(packId)).status).toBe('active');
      const user = await createUser(env, 5_000n);
      const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
      const [pull] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
      // Draws are with replacement: the buyer gets a new unit of the drawn product.
      expect((await itemOf(pull!.itemId)).productKey).toBe('k0');
      expect((await entryOf(packId, ids[0]!)).status).toBe('active');
      await rotateSeed(env.ctx, user);
      const v = await getPullView(env.ctx, pullId, user);
      expect(v.fairness.selectedItemId).toBe(ids[0]);
      const res = verifyPull({
        serverSeed: v.fairness.serverSeed!,
        serverSeedHash: v.fairness.serverSeedHash,
        clientSeed: v.fairness.clientSeed,
        nonce: v.fairness.nonce,
        poolSnapshot: v.fairness.poolSnapshot!.map((e) => ({ entryId: '', ...e })),
        selectedItemId: v.fairness.selectedItemId,
      });
      expect(res.problems).toEqual([]);
      expect(await checkLedgerInvariants(env.ctx.db)).toEqual({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
    });

    it('an item an earlier run took out as sold out comes back on the next reprice, still sold out', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await removeAsSoldOut(packId, ids[3]!);
      const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf(full, soldOutK3) });
      expect(r.packs[0]!.restored).toEqual([{ itemId: ids[3], productKey: 'k3' }]);
      expect(await entryOf(packId, ids[3]!)).toMatchObject({ status: 'active', removedReason: null });
      await expectOnTarget(packId);
    });

    it('leaves where the category only has what its store has, stays out, and comes back with the stock', async () => {
      widgetsPlugin.soldOutLeaves = true;
      try {
        const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
        const start = env.clock.now;
        const inStock = (productKey: string) => ({ productKey, source: 'store-check:x', inStock: true, readAt: env.clock.now });
        await recordStock(env.ctx.db, Object.keys(full).map(inStock), await nextStockSeq(env.ctx.db), start);
        const soldOut = feedOf(full, { k3: { inStock: false, asOf: start } });
        const r = await repriceAndRebalance(env.ctx, env.admin, { feed: soldOut });
        expect(r.packs[0]!.pulled).toEqual([{ itemId: ids[3], productKey: 'k3', reason: 'out_of_stock' }]);
        await expectOnTarget(packId);
        // Neither a run with no feed nor another sold-out evening puts it back.
        await repriceAndRebalance(env.ctx, env.admin, { feed: null });
        await repriceAndRebalance(env.ctx, env.admin, { feed: soldOut });
        expect(await entryOf(packId, ids[3]!)).toMatchObject({ status: 'removed', removedReason: 'out_of_stock' });
        // Nor a supplier's "in stock": only its store's.
        const known = feedOf(full, { k3: { inStock: true, asOf: start } });
        await repriceAndRebalance(env.ctx, env.admin, { feed: known });
        expect((await entryOf(packId, ids[3]!)).status).toBe('removed');
        env.clock.now = new Date(start.getTime() + 1000);
        await recordStock(env.ctx.db, [inStock('k3')], await nextStockSeq(env.ctx.db), env.clock.now);
        const back = await repriceAndRebalance(env.ctx, env.admin, { feed: known });
        env.clock.now = start;
        expect(back.packs[0]!.restored).toEqual([{ itemId: ids[3], productKey: 'k3' }]);
        await expectOnTarget(packId);
      } finally {
        delete widgetsPlugin.soldOutLeaves;
      }
    });

    it('and comes back on a run with no feed, when it has a price', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await removeAsSoldOut(packId, ids[3]!);
      const r = await repriceAndRebalance(env.ctx, env.admin, { feed: null });
      expect(r.packs[0]!.restored).toEqual([{ itemId: ids[3], productKey: 'k3' }]);
      expect((await entryOf(packId, ids[3]!)).status).toBe('active');
      await expectOnTarget(packId);
    });

    it('but not without a price: no feed leaves it out, and a feed without it marks it unpriced', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await removeAsSoldOut(packId, ids[3]!);
      await env.ctx.db.update(schema.items).set({ oracleFmvCents: null }).where(eq(schema.items.id, ids[3]!));
      await repriceAndRebalance(env.ctx, env.admin, { feed: null });
      expect(await entryOf(packId, ids[3]!)).toMatchObject({ status: 'removed', removedReason: 'out_of_stock' });
      await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ ...full, k3: null }) });
      expect(await entryOf(packId, ids[3]!)).toMatchObject({ status: 'removed', removedReason: 'unpriced' });
      await expectOnTarget(packId);
    });

    it('a sold-out row with no price never sets a value: the item keeps its price and leaves as unpriced', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      const feed = feedOf(full, { k3: { inStock: false, retailCents: 0n } });
      const r = await repriceAndRebalance(env.ctx, env.admin, { feed });
      expect(r.packs[0]!.pulled).toEqual([{ itemId: ids[3], productKey: 'k3', reason: 'unpriced' }]);
      expect((await itemOf(ids[3]!)).fmvCents).toBe(1500n);
      expect(await env.ctx.db.select().from(schema.productPrices).where(eq(schema.productPrices.productKey, 'k3'))).toMatchObject([{ retailCents: 1500n, omittedAt: env.ctx.now() }]);
      expect(await env.ctx.db.select().from(schema.priceQuotes).where(and(eq(schema.priceQuotes.itemId, ids[3]!), eq(schema.priceQuotes.cents, 0n)))).toEqual([]);
      await expectOnTarget(packId);
    });

    it('a sold-out item still leaves when the feed stops pricing it (a reading over 3 days old is dropped from the feed)', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf(full, soldOutK3) });
      expect((await entryOf(packId, ids[3]!)).status).toBe('active');
      const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ ...full, k3: null }) });
      expect(r.packs[0]!.pulled).toEqual([{ itemId: ids[3], productKey: 'k3', reason: 'unpriced' }]);
      await expectOnTarget(packId);
    });

    it('a sold-out item whose price moved over 50% is still held, at its old price', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ ...full, k4: 7000n }, { k4: { inStock: false } }) });
      expect(r.held).toEqual([{ productKey: 'k4', fromCents: '3000', toCents: '7000' }]);
      expect(await entryOf(packId, ids[4]!)).toMatchObject({ status: 'removed', removedReason: 'held' });
      expect((await itemOf(ids[4]!)).fmvCents).toBe(3000n);
      // An entry from before the decision is not let back in past the hold either.
      await env.ctx.db.update(schema.poolEntries).set({ removedReason: 'out_of_stock' }).where(eq(schema.poolEntries.itemId, ids[4]!));
      await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ ...full, k4: 7000n }, { k4: { inStock: false } }) });
      expect(await entryOf(packId, ids[4]!)).toMatchObject({ status: 'removed', removedReason: 'held' });
      await expectOnTarget(packId);
    });

    it.each([
      ['rose', 7000n],
      ['fell', 1000n],
    ])('an item taken out as sold out whose store price %s over 50% is held on a run with no feed, not put back', async (_way, storeCents) => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      // As the old code left it: sold out won over held, the store's price went to product_prices
      // and the item kept its old value.
      await removeAsSoldOut(packId, ids[4]!);
      await env.ctx.db.insert(schema.productPrices).values({ productKey: 'k4', retailCents: storeCents, costCents: null, inStock: false, source: 'test', asOf });
      // The 5-minute tick only works on auto-paused packs.
      await env.ctx.db.update(schema.packs).set({ status: 'paused', pausedBy: 'ev_guard', pausedReason: 'ev_guard:below_band' }).where(eq(schema.packs.id, packId));
      for (const opts of [{ feed: null, onlyAutoPaused: true }, { feed: null }, { feed: null, acceptMoves: true }]) {
        const r = await repriceAndRebalance(env.ctx, env.admin, opts);
        expect(r.packs.flatMap((p) => p.restored)).toEqual([]);
        expect(await entryOf(packId, ids[4]!)).toMatchObject({ status: 'removed', removedReason: 'held' });
      }
      expect((await itemOf(ids[4]!)).fmvCents).toBe(3000n);
      expect(env.alerts.filter((a) => a.code === 'reprice_held')).toHaveLength(1);
      await expectOnTarget(packId);
      // The next feed run still holds it; accepting the move prices it and puts it back.
      const feed = feedOf({ ...full, k4: storeCents }, { k4: { inStock: false } });
      await repriceAndRebalance(env.ctx, env.admin, { feed });
      expect(await entryOf(packId, ids[4]!)).toMatchObject({ status: 'removed', removedReason: 'held' });
      await repriceAndRebalance(env.ctx, env.admin, { feed, acceptMoves: true });
      expect((await entryOf(packId, ids[4]!)).status).toBe('active');
      expect((await itemOf(ids[4]!)).fmvCents).toBe(storeCents);
    });

    it('a store-check reading over 3 days old does not bring it back on a run with no feed; a fresh one does', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await removeAsSoldOut(packId, ids[3]!);
      const now = env.ctx.now();
      const price = { productKey: 'k3', retailCents: 1500n, costCents: null, inStock: false, source: 'store-check:target' };
      await env.ctx.db.insert(schema.productPrices).values({ ...price, asOf: new Date(now.getTime() - STORE_CHECK_STALE_MS) });
      await env.ctx.db.update(schema.packs).set({ status: 'paused', pausedBy: 'ev_guard', pausedReason: 'ev_guard:below_band' }).where(eq(schema.packs.id, packId));
      for (const opts of [{ feed: null, onlyAutoPaused: true }, { feed: null }, { feed: null, acceptMoves: true }]) {
        const r = await repriceAndRebalance(env.ctx, env.admin, opts);
        expect(r.packs.flatMap((p) => p.restored)).toEqual([]);
        expect(await entryOf(packId, ids[3]!)).toMatchObject({ status: 'removed', removedReason: 'out_of_stock' });
      }
      await expectOnTarget(packId);
      // Read again inside 3 days: it comes back.
      await env.ctx.db.update(schema.productPrices).set({ asOf: new Date(now.getTime() - STORE_CHECK_STALE_MS + 60_000) }).where(eq(schema.productPrices.productKey, 'k3'));
      const r = await repriceAndRebalance(env.ctx, env.admin, { feed: null });
      expect(r.packs[0]!.restored).toEqual([{ itemId: ids[3], productKey: 'k3' }]);
      await expectOnTarget(packId);
    });

    it('a store price that moved 50% or less does not stop it coming back on a run with no feed, at that price', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await removeAsSoldOut(packId, ids[4]!);
      await env.ctx.db.insert(schema.productPrices).values({ productKey: 'k4', retailCents: 1500n, costCents: null, inStock: false, source: 'test', asOf });
      await repriceAndRebalance(env.ctx, env.admin, { feed: null });
      expect((await entryOf(packId, ids[4]!)).status).toBe('active');
      expect((await itemOf(ids[4]!)).fmvCents).toBe(1500n);
      await expectOnTarget(packId);
    });

    it('a product removed for good (gone, or its page was removed) never comes back, sold out or not', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await removeProductsFromPools(env.ctx, env.admin, ['k3'], 'Gone from the store');
      await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf(full, soldOutK3) });
      expect(await entryOf(packId, ids[3]!)).toMatchObject({ status: 'removed', removedReason: null });
      await repriceAndRebalance(env.ctx, env.admin, { feed: null });
      expect((await entryOf(packId, ids[3]!)).status).toBe('removed');
    });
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

  it('applies a sale starting and ending at once, however big, and re-solves the odds', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const loose = (await createItems(env, [3000n]))[0]!;
    await env.ctx.db.update(schema.items).set({ productKey: 'k4' }).where(eq(schema.items.id, loose));
    for (const cents of [1300n, 3000n]) {
      const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: cents }, { k4: { regularCents: 3000n, catalogCents: 3000n } }) });
      expect(r.held).toEqual([]);
      expect(r.packs[0]).toMatchObject({ statusAfter: 'active', pulled: [], poolSizeAfter: 5 });
      const items = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, [ids[4]!, loose]));
      expect(items.map((i) => i.fmvCents)).toEqual([cents, cents]);
      expect(Math.abs(r.packs[0]!.ratioBpsAfter! - 9000)).toBeLessThanOrEqual(1);
    }
    expect((await packRow(packId)).status).toBe('active');
  });

  it('onlyListed corrects the products in the feed and leaves the rest where they are', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    // k0 was taken out as held: a correction to another product doesn't bring it back.
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 900n, k1: 600n, k2: 900n, k3: 1500n, k4: 3000n }) });
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k3: 1200n }), onlyListed: true });
    expect(r.aborted).toBeNull();
    expect(r.packs[0]).toMatchObject({ statusAfter: 'active', pricesChanged: 1, pulled: [], restored: [], poolSizeAfter: 4 });
    expect(await entryOf(packId, ids[0]!)).toMatchObject({ status: 'removed', removedReason: 'held' });
    const values = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, ids));
    expect(values.map((i) => i.fmvCents).sort((a, b) => Number(a! - b!))).toEqual([400n, 600n, 900n, 1200n, 3000n]);
    // Without it, the same short feed is refused.
    expect((await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k3: 1200n }) })).aborted).toMatch(/quotes only/);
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

  it("a feed scoped to other categories leaves this category's prices alone and still re-solves its odds", async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const feed = { ...feedOf({ k0: 999n }), categories: ['makeup'] };
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed });
    expect(r.aborted).toBeNull();
    expect(r.packs[0]).toMatchObject({ packId, pricesChanged: 0, pulled: [] });
    const items = await env.ctx.db.select().from(schema.items).where(inArray(schema.items.id, ids));
    expect(items.every((i) => i.oracleFmvSource === 'test_oracle')).toBe(true);
    expect((await ratio(packId)).ok).toBe(true);
    // The same feed scoped to this category is held to the coverage rail.
    const scoped = await repriceAndRebalance(env.ctx, env.admin, { feed: { ...feed, categories: ['widgets'] } });
    expect(scoped.aborted).toMatch(/20\.0%/);
  });

  it('a product sold in two categories is priced by the feed of either', async () => {
    const { ids } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const [elsewhere] = await createItems(env, [3000n]);
    await env.ctx.db.update(schema.items).set({ productKey: 'k4', categoryId: 'elsewhere' }).where(eq(schema.items.id, elsewhere!));
    await repriceAndRebalance(env.ctx, env.admin, { feed: { ...feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: 3100n }), categories: ['widgets'] } });
    const [k4] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, ids[4]!));
    expect(k4!.fmvCents).toBe(3100n);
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

  it('the 5-minute tick never takes the lock of a pack with nothing to do (a purchase holding it is not waited on)', async () => {
    const live = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const paused = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const admin = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await env.ctx.db.update(schema.packs).set({ status: 'paused', pausedBy: 'ev_guard', pausedReason: 'ev_guard:below_band' }).where(eq(schema.packs.id, paused.packId));
    await pausePack(env.ctx, env.admin, admin.packId, 'stock count');
    // Another transaction (a purchase, say) holds the live and admin-paused packs' locks for the whole tick.
    let release!: () => void;
    let holding!: () => void;
    const held = new Promise<void>((r) => (holding = r));
    const holder = inTransaction(env.ctx.db, async (tx) => {
      await lockPack(tx, live.packId);
      await lockPack(tx, admin.packId);
      holding();
      await new Promise<void>((r) => (release = r));
    });
    await held;
    try {
      const blocked = new Promise<'blocked'>((r) => setTimeout(() => r('blocked'), 5_000));
      const tick = await Promise.race([
        (async () => {
          const r = await repriceAndRebalance(env.ctx, env.admin, { feed: null, onlyAutoPaused: true });
          const drift = await correctDrift(env.ctx, { type: 'system', name: 'reprice' });
          return { r, drift };
        })(),
        blocked,
      ]);
      expect(tick).not.toBe('blocked');
      if (tick === 'blocked') return;
      // Only the auto-paused pack was worked on (and put back on sale); the others weren't touched.
      expect(tick.r.packs.map((p) => p.packId)).toEqual([paused.packId]);
      expect(tick.r.packs[0]).toMatchObject({ statusBefore: 'paused', statusAfter: 'active' });
      expect(tick.drift).toEqual({ drifted: [], report: null });
    } finally {
      release();
      await holder;
    }
    // A full run still reports the admin-paused pack, skipped, as before.
    const full = await repriceAndRebalance(env.ctx, env.admin, { feed: null });
    expect(full.packs.find((p) => p.packId === admin.packId)).toMatchObject({ outcome: 'skipped', note: 'paused by admin: stock count' });
  });

  it('a price change pauses the pack until its odds are re-solved for the new price', async () => {
    const a = await keyedPack([400n, 600n, 900n, 1500n, 3000n], { priceCents: 1500n });
    const paused = await setPackPrice(env.ctx, env.admin, a.packId, 1000n, 'Cheapest pack to $10');
    expect(paused).toMatchObject({ priceCents: 1000n, status: 'paused', pausedBy: 'rebalance' });
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: null, packIds: [a.packId] });
    expect(r.packs[0]).toMatchObject({ statusBefore: 'paused', statusAfter: 'active' });
    const check = await ratio(a.packId);
    expect(Math.abs(check.ratioBps! - 9000)).toBeLessThanOrEqual(1);
    await expect(setPackPrice(env.ctx, env.admin, a.packId, 1050n, 'cents')).rejects.toThrow(/whole number of dollars/);
  });

  it('a payout target change pauses the pack and re-solves its odds to the new target', async () => {
    const a = await keyedPack([400n, 600n, 900n, 1500n, 3000n], { priceCents: 1500n });
    const paused = await setPackEvTarget(env.ctx, env.admin, a.packId, 8500, 'Ace pays 85%');
    expect(paused).toMatchObject({ targetEvBps: 8500, evBandLowBps: 8000, evBandHighBps: 9000, status: 'paused', pausedBy: 'rebalance' });
    const r = await repriceAndRebalance(env.ctx, env.admin, { feed: null, packIds: [a.packId] });
    expect(r.packs[0]).toMatchObject({ statusBefore: 'paused', statusAfter: 'active' });
    expect(Math.abs((await ratio(a.packId)).ratioBps! - 8500)).toBeLessThanOrEqual(1);
    await expect(setPackEvTarget(env.ctx, env.admin, a.packId, 10_500, 'too generous')).rejects.toThrow(/50% to 99%/);
  });

  it('removes products for good: the next feed run does not put them back', async () => {
    const a = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const out = await removeProductsFromPools(env.ctx, env.admin, ['k1', 'k3'], 'Not what FragranceNet sells');
    expect(out).toEqual({ packIds: [a.packId], entries: 2 });
    expect((await entryOf(a.packId, a.ids[1]!)).status).toBe('removed');
    expect((await entryOf(a.packId, a.ids[1]!)).removedReason).toBeNull();
    expect((await packRow(a.packId)).status).toBe('paused');
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k3: 1500n, k4: 3000n }) });
    expect((await entryOf(a.packId, a.ids[1]!)).status).toBe('removed');
    expect((await entryOf(a.packId, a.ids[3]!)).status).toBe('removed');
    expect((await packRow(a.packId)).status).toBe('active');
    expect(Math.abs((await ratio(a.packId)).ratioBps! - 9000)).toBeLessThanOrEqual(1);
  });

  it('removes products from only the packs named, leaving the others alone', async () => {
    const a = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const b = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const out = await removeProductsFromPools(env.ctx, env.admin, ['k1'], 'Moved to the cheaper pack', { packIds: [a.packId] });
    expect(out).toEqual({ packIds: [a.packId], entries: 1 });
    expect((await entryOf(a.packId, a.ids[1]!)).status).toBe('removed');
    expect((await entryOf(b.packId, b.ids[1]!)).status).toBe('active');
    expect((await packRow(b.packId)).status).toBe('active');
    expect(await removeProductsFromPools(env.ctx, env.admin, ['k2'], 'nothing named', { packIds: [] })).toEqual({ packIds: [], entries: 0 });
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

  it('a hand price re-solves the pack back onto its target at once', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await setPriceOverride(env.ctx, env.admin, ids[2]!, 1300n, 'Priced by hand');
    expect((await packRow(packId)).status).toBe('active');
    expect(Math.abs((await ratio(packId)).ratioBps! - 9000)).toBeLessThanOrEqual(SOLVE_TOLERANCE_BPS);
    expect(await findDriftedPacks(env.ctx)).toEqual([]);
  });

  it('a payout target change never sets a band reaching 100%', async () => {
    const { packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    const pack = await setPackEvTarget(env.ctx, env.admin, packId, 9800, 'test');
    expect(pack).toMatchObject({ targetEvBps: 9800, evBandLowBps: 9300, evBandHighBps: MAX_EV_BPS - 1 });
  });

  it('resuming an admin-paused pack re-solves its odds on today\'s prices before it goes back on sale', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await pausePack(env.ctx, env.admin, packId, 'stock count');
    // The daily reprice skips an admin-paused pack: its prices move, its odds don't.
    await env.ctx.db.update(schema.items).set({ oracleFmvCents: 1700n }).where(eq(schema.items.id, ids[3]!));
    expect((await ratio(packId)).ratioBps! - 9000).toBeGreaterThanOrEqual(DRIFT_ALERT_BPS);
    const pack = await resumePack(env.ctx, env.admin, packId);
    expect(pack.status).toBe('active');
    expect(Math.abs((await ratio(packId)).ratioBps! - 9000)).toBeLessThanOrEqual(SOLVE_TOLERANCE_BPS);
    // Can't reach the target: refused, still paused.
    await pausePack(env.ctx, env.admin, packId, 'again');
    for (const id of ids) await env.ctx.db.update(schema.items).set({ oracleFmvCents: 960n }).where(eq(schema.items.id, id));
    await expect(resumePack(env.ctx, env.admin, packId)).rejects.toThrow(/Still paused/);
    expect((await packRow(packId)).status).toBe('paused');
  });

  it('a hand price brings back a bottle the feed left unpriced', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 400n, k1: 600n, k2: 900n, k4: 3000n }) });
    expect((await entryOf(packId, ids[3]!)).removedReason).toBe('unpriced');
    await repriceAndRebalance(env.ctx, env.admin, { feed: null });
    expect((await entryOf(packId, ids[3]!)).status).toBe('removed');
    await setPriceOverride(env.ctx, env.admin, ids[3]!, 1500n, 'Priced by hand');
    await repriceAndRebalance(env.ctx, env.admin, { feed: null });
    expect((await entryOf(packId, ids[3]!)).status).toBe('active');
  });

  it('prices every unit of a product before re-solving their pack once', async () => {
    const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
    await setPriceOverrides(env.ctx, env.admin, [ids[2]!, ids[3]!], 1300n, 'Priced by hand');
    const solves = await env.ctx.db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, 'pack.rebalanced'), eq(schema.auditLog.entityId, packId)));
    expect(solves).toHaveLength(1);
    expect(Math.abs((await ratio(packId)).ratioBps! - 9000)).toBeLessThanOrEqual(SOLVE_TOLERANCE_BPS);
  });

  describe('drift', () => {
    /** A price moved without its packs being re-solved (a hand edit, a path that forgot). */
    const movePriceQuietly = (itemId: string, cents: bigint) => env.ctx.db.update(schema.items).set({ oracleFmvCents: cents }).where(eq(schema.items.id, itemId));

    it('a live pack 0.5% or more off its target is re-solved and ops are told', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await movePriceQuietly(ids[3]!, 1700n); // classic now pays about 92.65%
      const before = (await ratio(packId)).ratioBps!;
      expect(before - 9000).toBeGreaterThanOrEqual(DRIFT_ALERT_BPS);
      expect((await ratio(packId)).ok).toBe(true); // still inside the band: the EV guard alone wouldn't see it

      const { drifted } = await correctDrift(env.ctx, { type: 'system', name: 'reprice' });
      expect(drifted.map((d) => [d.packId, d.level])).toContainEqual([packId, 'classic']);
      expect(drifted.find((d) => d.level === 'classic')!.ratioBps).toBe(before);
      const alert = env.alerts.find((a) => a.code === 'pack_ev_drift')!;
      expect(alert.message).toMatch(/re-solved/);
      expect((await packRow(packId)).status).toBe('active');
      expect(Math.abs((await ratio(packId)).ratioBps! - 9000)).toBeLessThanOrEqual(SOLVE_TOLERANCE_BPS);

      // Fixed: the next tick finds nothing and says nothing.
      env.alerts.length = 0;
      expect((await correctDrift(env.ctx, { type: 'system', name: 'reprice' })).drifted).toEqual([]);
      expect(env.alerts).toEqual([]);
    });

    it('drift under 0.5% is left alone', async () => {
      const { ids } = await keyedPack(evenPool);
      await movePriceQuietly(ids[0]!, evenPool[0]! + 100n); // one of 24 bottles, $1 more: about 0.1% of price
      expect(await findDriftedPacks(env.ctx)).toEqual([]);
      expect((await correctDrift(env.ctx, { type: 'system', name: 'reprice' })).report).toBeNull();
    });

    it('a drifted pack that can no longer be solved is paused, and both alerts go out', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      for (const id of ids) await movePriceQuietly(id, 960n); // every bottle 96%: no weighting reaches 90%
      await correctDrift(env.ctx, { type: 'system', name: 'reprice' });
      expect(await packRow(packId)).toMatchObject({ status: 'paused', pausedBy: 'rebalance' });
      expect(env.alerts.map((a) => a.code).sort()).toEqual(['pack_auto_paused', 'pack_ev_drift']);
      expect(env.alerts.find((a) => a.code === 'pack_ev_drift')!.message).toMatch(/now paused/);
    });

    it('a paused or admin-paused pack is not measured', async () => {
      const { ids, packId } = await keyedPack([400n, 600n, 900n, 1500n, 3000n]);
      await pausePack(env.ctx, env.admin, packId, 'stock count');
      await movePriceQuietly(ids[3]!, 1900n);
      expect(await findDriftedPacks(env.ctx)).toEqual([]);
    });
  });

  const evenPool = Array.from({ length: 24 }, (_, i) => BigInt(600 + i * 25));
  const evenFeed = () => feedOf(Object.fromEntries(evenPool.map((v, i) => [`k${i}`, v + 49n])));

  it('keeps admin pauses and earlier pull proofs through a missing feed, held price, sold-out quote and recovery', async () => {
    const { packId, ids } = await keyedPack(evenPool);
    const user = await createUser(env, 100_000n);
    const pullIds: string[] = [];
    for (let i = 0; i < 3; i++) pullIds.push((await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC })).pullId);
    const paused = await keyedPack(evenPool);
    await pausePack(env.ctx, env.admin, paused.packId, 'Supplier review');
    const reprice = async (feed: ReturnType<typeof evenFeed>) => {
      const report = await repriceAndRebalance(env.ctx, env.admin, { feed });
      expect(await packRow(paused.packId)).toMatchObject({ status: 'paused', pausedBy: 'admin', pausedReason: 'Supplier review' });
      return report;
    };
    expect((await reprice(feedOf({}))).aborted).toMatch(/quotes only/);
    const feed = evenFeed();
    feed.rows.pop(); // k23 missing
    feed.rows[0]!.retailCents = 2000n;
    feed.rows[1]!.inStock = false;
    const live = (await reprice(feed)).packs.find((p) => p.packId === packId)!;
    expect(live.statusAfter).toBe('active');
    expect(live.pulled.map((p) => [p.productKey, p.reason]).sort()).toEqual([['k0', 'held'], ['k23', 'unpriced']]);
    // Sold out at this store only. The item stays winnable at its updated price.
    const soldOut = (await loadActivePool(env.ctx.db, packId)).find((p) => p.itemId === ids[1]);
    expect(soldOut?.weight).toBeGreaterThan(0);
    expect(soldOut?.fmvCents).toBe(700n);
    const recovered = (await reprice(evenFeed())).packs.find((p) => p.packId === packId);
    expect(recovered).toMatchObject({ statusAfter: 'active', poolSizeAfter: evenPool.length });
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
});
