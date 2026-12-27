import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  activatePack,
  addToPool,
  createPack,
  getPackDetail,
  getPullView,
  isDomainError,
  listPacks,
  purchasePack,
  rotateSeed,
  solveVolatility,
  verifyPull,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => isDomainError(e) && e.code === code);
}

/** Three items; Wild piles almost all its weight on the 3000 one, Steady on the 900 one. */
async function threeLevelPack() {
  const items = await createItems(env, [500n, 900n, 3000n]);
  const packId = await createActivePack(env, [
    { itemId: items[0]!, weight: 1, weightSteady: 1, weightWild: 1 },
    { itemId: items[1]!, weight: 1, weightSteady: 1_000_000, weightWild: 1 },
    { itemId: items[2]!, weight: 1, weightSteady: 1, weightWild: 1_000_000 },
  ], { priceCents: 4000n });
  return { items, packId };
}

describe('volatility', () => {
  it('draws with the chosen level’s weights, snapshots them, and records the level', async () => {
    const user = await createUser(env, 10_000n);
    const { items, packId } = await threeLevelPack();
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, volatility: 'wild' });
    const view = await getPullView(env.ctx, pullId, user);
    expect(view.volatility).toBe('wild');
    expect(view.fairness.selectedItemId).toBe(items[2]);
    expect(view.item.title).toBe((await getPackDetail(env.ctx, packId, null)).odds.find((o) => o.item.id === items[2])!.item.title);
    const snapshot = new Map(view.fairness.poolSnapshot!.map((e) => [e.itemId, e.weight]));
    expect(snapshot.get(items[2]!)).toBe(1_000_000);
    expect(view.fairness.totalWeight).toBe('1000002');

    // Still provable: reveal the seed and verify from the snapshot alone.
    await rotateSeed(env.ctx, user);
    const revealed = await getPullView(env.ctx, pullId, user);
    const res = verifyPull({
      serverSeed: revealed.fairness.serverSeed!,
      serverSeedHash: revealed.fairness.serverSeedHash,
      clientSeed: revealed.fairness.clientSeed,
      nonce: revealed.fairness.nonce,
      poolSnapshot: revealed.fairness.poolSnapshot!.map((e) => ({ entryId: '', ...e })),
      selectedItemId: revealed.fairness.selectedItemId,
    });
    expect(res.problems).toEqual([]);
    expect(res.valid).toBe(true);
  });

  it('defaults to Classic', async () => {
    const user = await createUser(env, 10_000n);
    const { packId } = await threeLevelPack();
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const view = await getPullView(env.ctx, pullId, user);
    expect(view.volatility).toBe('classic');
    expect(view.fairness.totalWeight).toBe('3');
  });

  it('refuses a level the pack doesn’t offer yet', async () => {
    const user = await createUser(env, 10_000n);
    const items = await createItems(env, [500n, 900n, 3000n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 4000n });
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, volatility: 'steady' }), 'VALIDATION');
    const [summary] = await listPacks(env.ctx, { region: 'US-NC' });
    expect(summary!.volatilities.map((v) => [v.id, v.available])).toEqual([['steady', false], ['classic', true], ['wild', false]]);
  });

  it('an idempotency key replays only for the same level', async () => {
    const user = await createUser(env, 10_000n);
    const { packId } = await threeLevelPack();
    const key = idem();
    const first = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC, volatility: 'wild' });
    const again = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC, volatility: 'wild' });
    expect(again).toEqual({ pullId: first.pullId, replayed: true });
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC, volatility: 'steady' }), 'IDEMPOTENCY_CONFLICT');
  });

  it('shows every level’s odds on the pack page', async () => {
    const { items, packId } = await threeLevelPack();
    const detail = await getPackDetail(env.ctx, packId, null);
    expect(detail.volatilities.map((v) => v.id)).toEqual(['steady', 'classic', 'wild']);
    expect(detail.volatilities.every((v) => v.available)).toBe(true);
    const wild = detail.volatilities.find((v) => v.id === 'wild')!;
    const steady = detail.volatilities.find((v) => v.id === 'steady')!;
    expect(wild.evRatioBps).toBeGreaterThan(steady.evRatioBps);
    const top = detail.odds.find((o) => o.item.id === items[2])!;
    expect(top.probabilityPpmBy.wild).toBeGreaterThan(999_000);
    expect(top.probabilityPpmBy.classic).toBe(top.probabilityPpm);
    for (const level of ['steady', 'classic', 'wild'] as const) {
      const sum = detail.rarityOddsBy[level]!.reduce((s, r) => s + r.probabilityPpm, 0);
      expect(sum).toBeGreaterThan(999_990);
    }
  });

  it('tells a tier under 1 in a million from one nobody can pull', async () => {
    // Price 1000: 400 is Common, 3000 Epic, 6000 Legendary. Uncommon and Rare are empty.
    const items = await createItems(env, [400n, 3000n, 6000n]);
    const packId = await createActivePack(env, [
      { itemId: items[0]!, weight: 2_999_996 },
      { itemId: items[1]!, weight: 3 },
      { itemId: items[2]!, weight: 1 },
    ]);
    const detail = await getPackDetail(env.ctx, packId, null);
    expect(detail.totalWeight).toBe('3000000');
    const expected = [
      { rarity: 'common', probabilityPpm: 999_998, belowOnePpm: false },
      { rarity: 'uncommon', probabilityPpm: 0, belowOnePpm: false },
      { rarity: 'rare', probabilityPpm: 0, belowOnePpm: false },
      // Exactly 1 in a million: an exact figure, not a bound.
      { rarity: 'epic', probabilityPpm: 1, belowOnePpm: false },
      // 1 in 3 million: still floored to 0, never rounded up, but marked as winnable.
      { rarity: 'legendary', probabilityPpm: 0, belowOnePpm: true },
    ];
    expect(detail.rarityOdds).toEqual(expected);
    expect(detail.rarityOddsBy.classic).toEqual(expected);
    // The draw's own numbers are untouched.
    expect(detail.odds.map((o) => [o.item.id, o.weight, o.probabilityPpm])).toEqual([[items[2], 1, 0], [items[1], 3, 1], [items[0], 2_999_996, 999_998]]);
  });

  it('won’t put a pack on sale while any offered level is out of its band', async () => {
    const items = await createItems(env, [500n, 1300n]);
    const pack = await createPack(env.ctx, env.admin, {
      slug: 'vol-band', name: 'Band', categoryId: 'widgets', tier: 'core', priceCents: 1000n,
      targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500,
    });
    // Classic 1:1 pays 90%; this Steady pays ~130%, far above its 83–93% band.
    await addToPool(env.ctx, env.admin, pack.id, [
      { itemId: items[0]!, weight: 1, weightSteady: 1, weightWild: 1 },
      { itemId: items[1]!, weight: 1, weightSteady: 1000, weightWild: 1 },
    ]);
    await expect(activatePack(env.ctx, env.admin, pack.id)).rejects.toThrow(/steady/);
    const [row] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, pack.id));
    expect(row!.status).toBe('draft');
  });

  it('solves to each level’s own payout', () => {
    const values = [400n, 600n, 900n, 1500n, 3000n];
    const band = { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
    const ratio = (level: 'steady' | 'classic' | 'wild') => {
      const r = solveVolatility(values, band, level);
      if (!r.ok) throw new Error(level);
      return r.check.ratioBps;
    };
    expect(Math.abs(ratio('steady') - 8800)).toBeLessThanOrEqual(2);
    expect(Math.abs(ratio('classic') - 9000)).toBeLessThanOrEqual(1);
    expect(Math.abs(ratio('wild') - 9000)).toBeLessThanOrEqual(2);
  });
});
