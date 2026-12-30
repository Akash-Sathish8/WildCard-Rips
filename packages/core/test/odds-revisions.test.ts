/**
 * Odds revisions (pack_odds_revisions): what every pack offered, kept so it can be rebuilt later
 * from the database alone, including offers nobody bought. Recording must change nothing about a draw.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { inTransaction, rawAll, schema } from '@rip/db';
import { lockUserCash } from '../src/ledger/ledger';
import {
  getPackDetail,
  getPullView,
  isDomainError,
  listOddsRevisions,
  loadActivePool,
  offeredOdds,
  oddsRevisionAt,
  pausePack,
  poolSnapshotKey,
  purchasePack,
  removeProductsFromPools,
  repriceAndRebalance,
  rotateSeed,
  setPackPrice,
  setPoolWeights,
  solveWeights,
  verifyPull,
  type PackDetailDto,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(async () => {
  await resetData(env);
  env.alerts.length = 0;
});

const BAND = { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
const VALUES = [400n, 600n, 900n, 1500n, 3000n];
const asOf = new Date('2026-11-20T00:00:00Z');
const feedOf = (prices: Record<string, bigint>, extra: Record<string, { inStock: boolean }> = {}) => ({
  name: 'test',
  rows: Object.entries(prices).map(([productKey, retailCents]) => ({ productKey, retailCents, costCents: null, inStock: null, source: 'test', asOf, ...extra[productKey] })),
});

/** An active pack of keyed items k0..kn, solved to 90% in an 85–95% band. */
async function keyedPack(values: bigint[] = VALUES) {
  const ids = await createItems(env, values);
  for (const [i, id] of ids.entries()) await env.ctx.db.update(schema.items).set({ productKey: `k${i}` }).where(eq(schema.items.id, id));
  const solved = solveWeights(values, BAND);
  if (!solved.ok) throw new Error('test pool not solvable');
  const packId = await createActivePack(env, ids.map((itemId, i) => ({ itemId, weight: solved.weights[i]! })), { target: 9000, low: 8500, high: 9500 });
  return { ids, packId };
}

/** What the pack page shows right now, reduced to the fields a revision must be able to give back. */
function shown(detail: PackDetailDto) {
  return {
    oddsVersion: detail.volatilities.find((v) => v.id === 'classic')!.oddsVersion,
    totalWeight: detail.totalWeight,
    rows: detail.odds
      .map((o) => ({ itemId: o.item.id, title: o.item.title, fmvCents: o.item.fmvCents, weight: o.weight, probabilityPpm: o.probabilityPpm }))
      .sort((a, b) => (a.itemId < b.itemId ? -1 : 1)),
  };
}
/** The same fields, rebuilt from a stored revision and nothing else. */
function rebuilt(revision: Parameters<typeof offeredOdds>[0]) {
  const odds = offeredOdds(revision)!;
  return {
    oddsVersion: odds.oddsVersion,
    totalWeight: odds.totalWeight.toString(),
    rows: odds.entries.map((e) => ({ itemId: e.itemId, title: e.title, fmvCents: e.fmvCents, weight: e.weight, probabilityPpm: e.probabilityPpm })),
  };
}
const live = async (packId: string) => shown(await getPackDetail(env.ctx, packId, null));
const latest = async (packId: string) => (await listOddsRevisions(env.ctx.db, packId)).at(-1)!;
const pullRow = async (id: string) => (await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, id)))[0]!;
const buy = (userId: string, packId: string, idempotencyKey = idem()) => purchasePack(env.ctx, { userId, packId, idempotencyKey, geo: GEO_NC });

async function expectVerifies(pullId: string, userId: string) {
  const v = await getPullView(env.ctx, pullId, userId);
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

describe('odds revisions', () => {
  it('rebuilds old and new offers from the stored records, including one nobody bought', async () => {
    const { ids, packId } = await keyedPack();
    const user = await createUser(env, 100_000n);

    // Offer A: bought once.
    const shownA = await live(packId);
    const revA = await latest(packId);
    expect(revA.status).toBe('active');
    const pullA = await buy(user, packId);

    // Offer B: a reprice that also takes out one item the feed no longer prices. Nobody buys it.
    env.clock.advance(60_000);
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k1: 649n, k2: 999n, k3: 1599n, k4: 2999n }), acceptMoves: true });
    const shownB = await live(packId);
    const revB = await latest(packId);
    expect(revB.revision).toBeGreaterThan(revA.revision);
    expect(revB.cause).toBe('pack.rebalanced');
    expect(shownB.rows.map((r) => r.itemId)).not.toContain(ids[0]);
    expect(shownB.oddsVersion).not.toBe(shownA.oddsVersion);

    // Offer C: a manual weight edit, bought once.
    env.clock.advance(60_000);
    const poolB = await loadActivePool(env.ctx.db, packId);
    await setPoolWeights(env.ctx, env.admin, packId, [{ itemId: poolB[0]!.itemId, weight: poolB[0]!.weight + 1 }]);
    const shownC = await live(packId);
    const revC = await latest(packId);
    expect(revC.cause).toBe('pool.weights_changed');
    const pullC = await buy(user, packId);

    // Later the live rows move on: a title is edited and prices change again.
    env.clock.advance(60_000);
    await env.ctx.db.update(schema.items).set({ title: 'Renamed later' }).where(eq(schema.items.id, ids[1]!));
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 499n, k1: 699n, k2: 1099n, k3: 1699n, k4: 3099n }), acceptMoves: true });

    // Every offer is still there, exactly as it was shown, from the revision rows alone.
    const revisions = await listOddsRevisions(env.ctx.db, packId);
    const byId = new Map(revisions.map((r) => [r.id, r]));
    expect(rebuilt(byId.get(revA.id)!)).toEqual(shownA);
    expect(rebuilt(byId.get(revB.id)!)).toEqual(shownB);
    expect(rebuilt(byId.get(revC.id)!)).toEqual(shownC);
    expect(rebuilt(await latest(packId))).toEqual(await live(packId));
    expect(revisions.map((r) => r.revision)).toEqual(revisions.map((_, i) => i + 1));

    // Pulls point at the offer they were bought from; B has none.
    expect((await pullRow(pullA.pullId)).oddsRevisionId).toBe(revA.id);
    expect((await pullRow(pullC.pullId)).oddsRevisionId).toBe(revC.id);
    const pulls = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.packId, packId));
    expect(pulls.filter((p) => p.oddsRevisionId === revB.id)).toEqual([]);

    // And the offer in force at a moment can be looked up by time.
    expect((await oddsRevisionAt(env.ctx.db, packId, revB.createdAt))!.id).toBe(revB.id);
    expect((await oddsRevisionAt(env.ctx.db, packId, new Date(revC.createdAt.getTime() - 1)))!.id).toBe(revB.id);
    expect(await oddsRevisionAt(env.ctx.db, packId, new Date('2020-01-01T00:00:00Z'))).toBeNull();
  });

  it('records availability, price and status changes with the terms then in force', async () => {
    const { packId } = await keyedPack();
    const before = await latest(packId);

    await removeProductsFromPools(env.ctx, env.admin, ['k4'], 'Recalled');
    const removed = await latest(packId);
    expect(removed.cause).toBe('pool.products_removed');
    expect(removed.status).toBe('paused');
    expect(removed.entries).toHaveLength(before.entries.length - 1);
    // The earlier offer still lists the item that was taken out.
    expect((await listOddsRevisions(env.ctx.db, packId)).find((r) => r.id === before.id)!.entries).toHaveLength(VALUES.length);

    await setPackPrice(env.ctx, env.admin, packId, 1100n, 'Supplier price rise');
    const repriced = await latest(packId);
    expect(repriced.priceCents).toBe(1100n);
    expect(before.priceCents).toBe(1000n);

    const other = await keyedPack();
    await pausePack(env.ctx, env.admin, other.packId, 'Supplier issue');
    const paused = await latest(other.packId);
    expect(paused).toMatchObject({ cause: 'pack.paused', status: 'paused' });
    // A pause changes whether the pack is on sale, not its odds.
    const active = (await listOddsRevisions(env.ctx.db, other.packId)).at(-2)!;
    expect(active.status).toBe('active');
    expect(paused.oddsVersions).toEqual(active.oddsVersions);
  });

  it('a dry run or a failed change leaves no revision behind', async () => {
    const { ids, packId } = await keyedPack();
    const before = await listOddsRevisions(env.ctx.db, packId);

    const feed = feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 2999n });
    const dry = await repriceAndRebalance(env.ctx, env.admin, { feed, dryRun: true, acceptMoves: true });
    expect(dry.packs[0]).toMatchObject({ outcome: 'rebalanced' });
    expect(await listOddsRevisions(env.ctx.db, packId)).toEqual(before);

    // An edit that fails halfway (the second item is not in the pool) rolls its first change back.
    const [stranger] = await createItems(env, [700n]);
    const pool = await loadActivePool(env.ctx.db, packId);
    const first = pool.find((p) => p.itemId === ids[0])!;
    await expect(
      setPoolWeights(env.ctx, env.admin, packId, [
        { itemId: first.itemId, weight: first.weight + 5 },
        { itemId: stranger!, weight: 3 },
      ]),
    ).rejects.toSatisfy((e: unknown) => isDomainError(e) && e.code === 'NOT_FOUND');
    expect(await listOddsRevisions(env.ctx.db, packId)).toEqual(before);
    expect(rebuilt(await latest(packId))).toEqual(await live(packId));

    // The real run then records exactly one.
    await repriceAndRebalance(env.ctx, env.admin, { feed, acceptMoves: true });
    expect(await listOddsRevisions(env.ctx.db, packId)).toHaveLength(before.length + 1);
  });

  it('a retry adds no second revision', async () => {
    const { packId } = await keyedPack();
    const user = await createUser(env, 100_000n);
    const feed = feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 2999n });

    await repriceAndRebalance(env.ctx, env.admin, { feed, acceptMoves: true });
    const after = await listOddsRevisions(env.ctx.db, packId);
    await repriceAndRebalance(env.ctx, env.admin, { feed, acceptMoves: true });
    await repriceAndRebalance(env.ctx, env.admin, { feed: null });
    expect(await listOddsRevisions(env.ctx.db, packId)).toEqual(after);

    // Buying, replaying the same purchase, and buying again: all on the one offer.
    const key = idem();
    const first = await buy(user, packId, key);
    const replay = await buy(user, packId, key);
    expect(replay).toMatchObject({ pullId: first.pullId, replayed: true });
    await buy(user, packId);
    expect(await listOddsRevisions(env.ctx.db, packId)).toEqual(after);

    // Setting the weights to what they already are is no change.
    const pool = await loadActivePool(env.ctx.db, packId);
    await setPoolWeights(env.ctx, env.admin, packId, [{ itemId: pool[0]!.itemId, weight: pool[0]!.weight }]);
    expect(await listOddsRevisions(env.ctx.db, packId)).toEqual(after);
  });

  it('a change that began before the previous revision is not dated ahead of it', async () => {
    const { packId } = await keyedPack();
    const first = await latest(packId);
    // A rebalance that read the clock a minute before the last change committed (it waited for the pack lock).
    env.clock.now = new Date(first.createdAt.getTime() - 60_000);
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 2999n }), acceptMoves: true });
    const second = await latest(packId);
    expect(second.revision).toBe(first.revision + 1);
    expect(second.createdAt.getTime()).toBe(first.createdAt.getTime());
    // Before the first revision's time, the later offer is not reported as in force.
    const earlier = await oddsRevisionAt(env.ctx.db, packId, new Date(first.createdAt.getTime() - 30_000));
    expect(earlier?.id).not.toBe(second.id);
  });

  it('a pack on sale since before revisions were kept gets one, once, when buyers arrive together', async () => {
    const { packId } = await keyedPack();
    await env.ctx.db.delete(schema.packOddsRevisions).where(eq(schema.packOddsRevisions.packId, packId));
    const shownNow = await live(packId);
    const users = await Promise.all([1, 2, 3, 4, 5, 6].map(() => createUser(env, 10_000n)));

    const results = await Promise.all(users.map((u) => buy(u, packId)));

    const revisions = await listOddsRevisions(env.ctx.db, packId);
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({ revision: 1, cause: 'purchase', status: 'active' });
    expect(rebuilt(revisions[0]!)).toEqual(shownNow);
    for (const r of results) expect((await pullRow(r.pullId)).oddsRevisionId).toBe(revisions[0]!.id);
  });

  it('a purchase that was in progress while an item changed does not put the old offer back', async () => {
    const { ids, packId } = await keyedPack();
    const [slow, quick] = await Promise.all([createUser(env, 10_000n), createUser(env, 10_000n)]);
    const before = await latest(packId);

    // Hold the slow buyer's cash row, so their purchase stops after reading the pool and before the draw.
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    const holder = inTransaction(env.ctx.db, async (tx) => {
      await lockUserCash(tx, slow);
      held();
      await released;
    });
    await holding;
    const slowBuy = buy(slow, packId);
    try {
      for (let i = 0; ; i++) {
        const [w] = await rawAll<{ n: number }>(env.ctx.db, sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`);
        if (w!.n > 0) break;
        if (i > 200) throw new Error('the slow purchase never reached the cash lock');
        await new Promise((r) => setTimeout(r, 25));
      }
      // The item is renamed, and another buyer buys the renamed offer: that is the newest revision.
      await env.ctx.db.update(schema.items).set({ title: 'Renamed while buying' }).where(eq(schema.items.id, ids[0]!));
      await buy(quick, packId);
    } finally {
      release();
      await holder;
    }
    const slowPull = await slowBuy;

    const revisions = await listOddsRevisions(env.ctx.db, packId);
    expect(revisions).toHaveLength(before.revision + 1);
    const newest = revisions.at(-1)!;
    expect(newest.entries.find((e) => e.itemId === ids[0])!.title).toBe('Renamed while buying');
    expect(rebuilt(newest)).toEqual(await live(packId));
    // The slow buyer still bought the offer they were shown.
    expect((await pullRow(slowPull.pullId)).oddsRevisionId).toBe(before.id);
    await rotateSeed(env.ctx, slow);
    await expectVerifies(slowPull.pullId, slow);
  });

  it('changes nothing about the draw: the stored pool hash is the one the revision gives, and every pull verifies', async () => {
    const { packId } = await keyedPack();
    const user = await createUser(env, 100_000n);

    // A pull from before revisions existed: no revision link, and none is invented for it.
    const old = await buy(user, packId);
    const oldHash = (await pullRow(old.pullId)).poolSnapshotHash;
    await env.ctx.db.update(schema.pulls).set({ oddsRevisionId: null }).where(eq(schema.pulls.id, old.pullId));
    await env.ctx.db.delete(schema.packOddsRevisions).where(eq(schema.packOddsRevisions.packId, packId));

    const pullIds = [old.pullId];
    for (let i = 0; i < 3; i++) pullIds.push((await buy(user, packId)).pullId);
    await repriceAndRebalance(env.ctx, env.admin, { feed: feedOf({ k0: 449n, k1: 649n, k2: 999n, k3: 1599n, k4: 2999n }), acceptMoves: true });
    for (let i = 0; i < 3; i++) pullIds.push((await buy(user, packId)).pullId);

    const revisions = new Map((await listOddsRevisions(env.ctx.db, packId)).map((r) => [r.id, r]));
    for (const id of pullIds) {
      const pull = await pullRow(id);
      if (id === old.pullId) {
        expect(pull.oddsRevisionId).toBeNull();
        expect(pull.poolSnapshotHash).toBe(oldHash);
        continue;
      }
      // The pool the draw was made from is exactly the linked revision's Classic pool.
      const offer = offeredOdds(revisions.get(pull.oddsRevisionId!)!)!;
      expect(poolSnapshotKey(offer.entries).hash).toBe(pull.poolSnapshotHash);
      expect(offer.totalWeight).toBe(pull.totalWeight);
      const [snapshot] = await env.ctx.db.select().from(schema.poolSnapshots).where(eq(schema.poolSnapshots.hash, pull.poolSnapshotHash!));
      expect(snapshot!.entries).toEqual(offer.entries.map((e) => ({ entryId: e.entryId, itemId: e.itemId, weight: e.weight })));
    }

    await rotateSeed(env.ctx, user);
    for (const id of pullIds) await expectVerifies(id, user);
  });
});
