import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { rawAll, schema } from '@rip/db';
import {
  activatePack,
  addToPool,
  categoryManifest,
  checkEvBand,
  createPack,
  SOLVE_TOLERANCE_BPS,
  checkLedgerInvariants,
  enabledCategoriesFor,
  viewerFeatures,
  getActiveSeed,
  getPackDetail,
  getPullView,
  getUserCashBalance,
  getVault,
  getWallet,
  isDomainError,
  listPacks,
  oddsVersionOf,
  purchasePack,
  refreshItemPrice,
  rotateSeed,
  SELL_GRACE_MS,
  sellBack,
  setClientSeed,
  setPoolWeights,
  setPriceOverride,
  vaultPull,
  verifyPull,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData, widgetPrices, widgetsPlugin } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => isDomainError(e) && e.code === code);
}

/** Ledger balanced, caches right, and inventory book value equals the cost of every platform-held item. */
async function expectLedgerClean() {
  const report = await checkLedgerInvariants(env.ctx.db);
  expect(report.totalSum).toBe(0n);
  expect(report.unbalancedTransactions).toEqual([]);
  expect(report.cacheMismatches).toEqual([]);
  expect(report.overdrawnUsers).toEqual([]);
  const [row] = await rawAll<{ inv: string; items: string }>(env.ctx.db, sql`
    SELECT CAST((SELECT balance FROM ledger_balances WHERE code = 'system:inventory') AS TEXT) AS inv,
           CAST((SELECT COALESCE(SUM(cost_basis_cents), 0) FROM items WHERE owner_user_id IS NULL) AS TEXT) AS items`);
  expect(BigInt(row!.inv)).toBe(BigInt(row!.items));
}

describe('purchase', () => {
  it('debits the user, hands over a copy of the drawn item, records a verifiable pull', async () => {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [500n, 900n, 1200n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n });

    const { pullId, replayed } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, expectedPriceCents: 1000n });
    expect(replayed).toBe(false);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(4000n);

    const view = await getPullView(env.ctx, pullId, user);
    expect(view.status).toBe('revealed');
    expect(view.priceCents).toBe('1000');
    expect(view.buyback).toMatchObject({ available: true, bps: 10_000, offerCents: view.fmvAtRevealCents });
    expect(view.fairness.poolSize).toBe(3);
    expect(view.fairness.poolSnapshot).toHaveLength(3);
    // The proof names the drawn pool entry's item; the buyer owns a new unit of the same product.
    const drawn = view.fairness.poolSnapshot![view.fairness.selectedIndex]!.itemId;
    expect(view.fairness.selectedItemId).toBe(drawn);
    expect(items).toContain(drawn);
    expect(view.item.id).not.toBe(drawn);
    expect(view.fairness.serverSeed).toBeNull();

    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, view.item.id));
    const [template] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, drawn));
    expect(item).toMatchObject({ status: 'owned', ownerUserId: user, title: template!.title, costBasisCents: template!.costBasisCents, fmvCents: template!.fmvCents });
    expect(template).toMatchObject({ status: 'available', ownerUserId: null });

    // Drawn with replacement: the pool is exactly as it was.
    const detail = await getPackDetail(env.ctx, packId, user);
    expect(detail.poolSize).toBe(3);
    expect(detail.odds.map((o) => o.item.id).sort()).toEqual([...items].sort());
    expect(detail.rarityOdds.reduce((s, r) => s + r.probabilityPpm, 0)).toBeGreaterThan(999_990);
    await expectLedgerClean();
  });

  it('refuses when the odds changed since the client showed them', async () => {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [500n, 900n, 1200n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n });
    const shown = (await getPackDetail(env.ctx, packId, user)).volatilities.find((v) => v.id === 'classic')!.oddsVersion!;
    expect(shown).toMatch(/^[0-9a-f]{64}$/);

    await setPoolWeights(env.ctx, env.admin, packId, [{ itemId: items[2]!, weight: 2 }]);
    const now = (await getPackDetail(env.ctx, packId, user)).volatilities.find((v) => v.id === 'classic')!.oddsVersion!;
    expect(now).not.toBe(shown);

    await expect(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, expectedOddsVersion: shown })).rejects.toSatisfy(
      (e: unknown) => isDomainError(e, 'ODDS_CHANGED') && e.httpStatus === 409 && e.details?.oddsVersion === now,
    );
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5000n);
    const ok = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, expectedOddsVersion: now });
    expect(ok.replayed).toBe(false);
    // The version is the sha256 of the drawn snapshot's itemId:weight lines.
    const view = await getPullView(env.ctx, ok.pullId, user);
    expect(oddsVersionOf(view.fairness.poolSnapshot!)).toBe(now);
  });

  it('refuses when the balance is short, and moves nothing', async () => {
    const user = await createUser(env, 999n);
    const items = await createItems(env, [500n, 900n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC }), 'INSUFFICIENT_FUNDS');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(999n);
    expect((await getPackDetail(env.ctx, packId, null)).poolSize).toBe(2);
  });

  it('refuses a stale price', async () => {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [500n]);
    const packId = await createActivePack(env, [{ itemId: items[0]!, weight: 1 }]);
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, expectedPriceCents: 900n }), 'PRICE_CHANGED');
  });

  it('replays the same idempotency key and rejects reuse with a different body', async () => {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [500n, 900n, 1200n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    const key = idem();
    const first = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC });
    const again = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC });
    expect(again).toEqual({ pullId: first.pullId, replayed: true });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(4000n);
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC, expectedPriceCents: 1000n }), 'IDEMPOTENCY_CONFLICT');
  });

  it('concurrent duplicate requests with one key charge once', async () => {
    const user = await createUser(env, 50_000n);
    const items = await createItems(env, [500n, 900n, 1200n, 700n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    const key = idem();
    const results = await Promise.all(Array.from({ length: 6 }, () => purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC })));
    expect(new Set(results.map((r) => r.pullId)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(49_000n);
  });

  it('concurrent buyers each get their own unit and the pool never shrinks', async () => {
    const items = await createItems(env, [300n, 400n, 500n, 600n, 700n, 800n, 900n, 1000n, 1500n, 3000n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n });
    const users = await Promise.all(Array.from({ length: 40 }, () => createUser(env, 2000n)));

    const settled = await Promise.allSettled(users.map((userId) => purchasePack(env.ctx, { userId, packId, idempotencyKey: idem(), geo: GEO_NC })));
    expect(settled.filter((s) => s.status === 'rejected')).toEqual([]);

    const pulls = await env.ctx.db.select().from(schema.pulls);
    expect(pulls).toHaveLength(40);
    expect(new Set(pulls.map((p) => p.itemId)).size).toBe(40);
    expect(new Set(pulls.map((p) => p.userId)).size).toBe(40);
    for (const p of pulls) expect(items).not.toContain(p.itemId);
    const [pack] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    expect(pack!.status).toBe('active');
    expect((await getPackDetail(env.ctx, packId, null)).poolSize).toBe(10);

    await expectLedgerClean();
    const balances = await Promise.all(users.map((u) => getUserCashBalance(env.ctx.db, u)));
    expect(balances.every((b) => b === 1000n)).toBe(true);
  });

  it('rips the cheapest pack 500 times without it pausing, and the books stay clean', async () => {
    // A minis-like pool: a few units under the price, most above it. Under the old depleting pool
    // the cheap units went first and the pack paused for good after a handful of rips.
    const values = [300n, 450n, 600n, 750n, 900n, 1100n, 1300n, 1600n, 2000n, 2600n, 3400n, 5000n];
    const items = await createItems(env, values);
    const weights = [400, 300, 220, 160, 120, 80, 50, 30, 18, 10, 5, 2];
    const packId = await createActivePack(env, items.map((itemId, i) => ({ itemId, weight: weights[i]! })), { priceCents: 1000n });
    const before = await getPackDetail(env.ctx, packId, null);
    const users = await Promise.all(Array.from({ length: 5 }, () => createUser(env, 100_000n)));
    for (let i = 0; i < 500; i++) {
      const userId = users[i % users.length]!;
      await purchasePack(env.ctx, { userId, packId, idempotencyKey: idem(), geo: GEO_NC, expectedPriceCents: 1000n });
    }
    const after = await getPackDetail(env.ctx, packId, null);
    expect(after.status).toBe('active');
    expect(after.poolSize).toBe(items.length);
    expect(after.evRatioBps).toBe(before.evRatioBps);
    expect(after.volatilities.map((v) => v.oddsVersion)).toEqual(before.volatilities.map((v) => v.oddsVersion));
    expect(await env.ctx.db.select().from(schema.pulls)).toHaveLength(500);
    for (const u of users) expect(await getUserCashBalance(env.ctx.db, u)).toBe(100_000n - 100n * 1000n);
    await expectLedgerClean();
  }, 120_000);
});

describe('fairness', () => {
  it('every past pull re-verifies once the seed is rotated', async () => {
    const user = await createUser(env, 100_000n);
    const items = await createItems(env, Array.from({ length: 12 }, (_, i) => BigInt(300 + i * 100)));
    const packId = await createActivePack(env, items.map((itemId, i) => ({ itemId, weight: 1 + (i % 4) })), { priceCents: 1000n });
    const before = await getActiveSeed(env.ctx, user);
    await setClientSeed(env.ctx, user, 'my-lucky-seed');

    const pullIds: string[] = [];
    for (let i = 0; i < 6; i++) pullIds.push((await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC })).pullId);

    const rotated = await rotateSeed(env.ctx, user);
    expect(rotated.revealed.serverSeedHash).toBe(before.serverSeedHash);
    expect(rotated.revealed.noncesUsed).toBe(6);
    expect(rotated.next.serverSeedHash).not.toBe(before.serverSeedHash);
    // A fresh client seed on the new pair, never the old one carried over.
    expect(rotated.next.clientSeed).not.toBe('my-lucky-seed');
    expect(rotated.next.clientSeed).toMatch(/^[A-Za-z0-9_-]{1,64}$/);

    for (const [i, id] of pullIds.entries()) {
      const v = await getPullView(env.ctx, id, user);
      expect(v.fairness.nonce).toBe(i);
      expect(v.fairness.clientSeed).toBe('my-lucky-seed');
      expect(v.fairness.serverSeed).toBe(rotated.revealed.serverSeed);
      const res = verifyPull({
        serverSeed: v.fairness.serverSeed!,
        serverSeedHash: v.fairness.serverSeedHash,
        clientSeed: v.fairness.clientSeed,
        nonce: v.fairness.nonce,
        poolSnapshot: v.fairness.poolSnapshot!.map((e) => ({ entryId: '', ...e })),
        selectedItemId: v.fairness.selectedItemId,
      });
      expect(res.problems).toEqual([]);
      expect(res.recomputed?.hmacHex).toBe(v.fairness.hmacHex);
      expect(res.recomputed?.roll).toBe(v.fairness.roll);
    }
    const audits = await env.ctx.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'fairness.seed_rotated'));
    expect(audits).toHaveLength(1);
  });

  // FAIR-11: the second of two simultaneous rotates used to throw 'active seed missing' (a 500).
  it('two rotates at once: one reveals, the other is a 409, never a 500', async () => {
    const user = await createUser(env);
    const before = await getActiveSeed(env.ctx, user);
    for (let round = 0; round < 5; round++) {
      const results = await Promise.allSettled([rotateSeed(env.ctx, user), rotateSeed(env.ctx, user), rotateSeed(env.ctx, user)]);
      const ok = results.filter((r) => r.status === 'fulfilled');
      expect(ok.length).toBeGreaterThanOrEqual(1);
      for (const r of results) if (r.status === 'rejected') expect((r.reason as { code?: string }).code).toBe('INVALID_STATE');
    }
    const active = await env.ctx.db
      .select()
      .from(schema.fairnessSeeds)
      .where(and(eq(schema.fairnessSeeds.userId, user), eq(schema.fairnessSeeds.status, 'active')));
    expect(active).toHaveLength(1);
    expect(active[0]!.serverSeedHash).not.toBe(before.serverSeedHash);
  });

  it('a client seed change racing a rotate lands on exactly the pair it reports', async () => {
    const user = await createUser(env);
    for (let round = 0; round < 5; round++) {
      const seed = `racing-${round}`;
      const [, set] = await Promise.all([rotateSeed(env.ctx, user), setClientSeed(env.ctx, user, seed)]);
      expect(set.clientSeed).toBe(seed);
      // Either the change landed on the new pair, or on the old one before the rotate revealed it
      // (the new pair then gets a fresh client seed). Never lost, never on both.
      const withSeed = await env.ctx.db
        .select()
        .from(schema.fairnessSeeds)
        .where(and(eq(schema.fairnessSeeds.userId, user), eq(schema.fairnessSeeds.clientSeed, seed)));
      expect(withSeed).toHaveLength(1);
      expect(withSeed[0]!.serverSeedHash).toBe(set.serverSeedHash);
    }
  });

  it('rejects malformed client seeds', async () => {
    const user = await createUser(env);
    await expectCode(setClientSeed(env.ctx, user, 'has spaces'), 'VALIDATION');
    await expectCode(setClientSeed(env.ctx, user, 'a'.repeat(65)), 'VALIDATION');
  });
});

describe('expected-value guard', () => {
  it('a price move re-solves the odds back onto the target, and the pack stays on sale', async () => {
    const items = await createItems(env, [800n, 1000n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n, target: 9000, low: 8500, high: 9500 });
    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, items[1]!));
    widgetPrices.set((item!.attributes as { sku: string }).sku, 5000n);
    const refreshed = await refreshItemPrice(env.ctx, items[1]!);
    expect(refreshed.packsChecked).toEqual([packId]);
    const [pack] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    expect(pack!.status).toBe('active');
    const detail = await getPackDetail(env.ctx, packId, null);
    expect(Math.abs(detail.evRatioBps - 9000)).toBeLessThanOrEqual(SOLVE_TOLERANCE_BPS);

    const user = await createUser(env, 5000n);
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
  });

  it('pauses and alerts when a price move leaves odds that cannot reach the target', async () => {
    const items = await createItems(env, [800n, 1000n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n, target: 9000, low: 8500, high: 9500 });
    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, items[0]!));
    widgetPrices.set((item!.attributes as { sku: string }).sku, 2000n); // both now above the 95% top of the band
    await refreshItemPrice(env.ctx, items[0]!);
    const [pack] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    expect(pack!.status).toBe('paused');
    expect(pack!.pausedReason).toMatch(/infeasible/);
    expect(env.alerts.some((a) => a.code === 'pack_auto_paused')).toBe(true);

    const user = await createUser(env, 5000n);
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC }), 'PACK_UNAVAILABLE');
  });

  it('never sells a pack paying 100% or more, whatever its band says', async () => {
    await expectCode(
      createPack(env.ctx, env.admin, { slug: 'over', name: 'Over', categoryId: 'widgets', tier: 'core', priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 10_000 }),
      'VALIDATION',
    );
    // A pool that pays exactly 100% can't be put on sale.
    const pack = await createPack(env.ctx, env.admin, { slug: 'even', name: 'Even', categoryId: 'widgets', tier: 'core', priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
    const items = await createItems(env, [1000n]);
    await addToPool(env.ctx, env.admin, pack.id, [{ itemId: items[0]!, weight: 1 }]);
    await expectCode(activatePack(env.ctx, env.admin, pack.id), 'INVALID_STATE');
    // A legacy band past 100% (rows from before the rule) still refuses at the check itself.
    expect(checkEvBand({ priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 20_000 }, [{ itemId: 'a', weight: 1, fmvCents: 1000n }])).toMatchObject({ ok: false, reason: 'above_band' });
    expect(checkEvBand({ priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 20_000 }, [{ itemId: 'a', weight: 1, fmvCents: 999n }])).toMatchObject({ ok: true });
  });

  it('a pull leaves the pool and its EV as they were (drawn with replacement)', async () => {
    // One cheap item and one chase: under a depleting pool either pull would leave EV far from 90%.
    const items = await createItems(env, [100n, 1700n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n, low: 8500, high: 9500 });
    const user = await createUser(env, 5000n);
    for (let i = 0; i < 4; i++) await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const [pack] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    expect(pack!.status).toBe('active');
    expect((await getPackDetail(env.ctx, packId, null)).poolSize).toBe(2);
  });

  it('price overrides require a reason and are audited', async () => {
    const items = await createItems(env, [900n]);
    await expectCode(setPriceOverride(env.ctx, env.admin, items[0]!, 950n, '  '), 'VALIDATION');
    await setPriceOverride(env.ctx, env.admin, items[0]!, 950n, 'Recent auction comps');
    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, items[0]!));
    expect(item!.fmvCents).toBe(950n);
    const audits = await env.ctx.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'price.override_set'));
    expect(audits[0]?.reason).toBe('Recent auction comps');
  });
});

describe('compliance', () => {
  async function setup() {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [500n, 900n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    return { user, packId };
  }

  it('blocks purchases from Washington by default, by IP or by address', async () => {
    const { user, packId } = await setup();
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: { ipRegion: 'US-WA', addressRegion: null } }), 'REGION_BLOCKED');
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: { ipRegion: 'US-NC', addressRegion: 'US-WA' } }), 'REGION_BLOCKED');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5000n);
  });

  it('requires a known location', async () => {
    const { user, packId } = await setup();
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: { ipRegion: null, addressRegion: null } }), 'REGION_UNKNOWN');
  });

  it('country-level blocks cover subdivisions; the list is data, not code', async () => {
    const { user, packId } = await setup();
    await env.ctx.db.insert(schema.blockedRegions).values({ code: 'CA' });
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: { ipRegion: 'CA-ON', addressRegion: null } }), 'REGION_BLOCKED');
  });

  it('US-only (packs and deposits off everywhere, on in the US): abroad is told so in words, the US plays on', async () => {
    const { user, packId } = await setup();
    await env.ctx.db.insert(schema.featureFlags).values([
      { flag: 'packs', region: '*', enabled: false },
      { flag: 'packs', region: 'US', enabled: true },
    ]);
    const abroad = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: { ipRegion: 'GB-ENG', addressRegion: 'US-NC' } }).catch((e: unknown) => e);
    expect(abroad).toMatchObject({ code: 'FEATURE_DISABLED', message: 'Wildcard is only available in the US.' });
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'packs', region: 'US-TX', enabled: false });
    const offInState = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: { ipRegion: 'US-TX', addressRegion: null } }).catch((e: unknown) => e);
    expect(offInState).toMatchObject({ code: 'FEATURE_DISABLED', message: 'Not available in your state yet.' });
    // Ops pausing rips for the whole US (the launch-day switch) is a pause, not "your state".
    await env.ctx.db.update(schema.featureFlags).set({ enabled: false }).where(and(eq(schema.featureFlags.flag, 'packs'), eq(schema.featureFlags.region, 'US')));
    const paused = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC }).catch((e: unknown) => e);
    expect(paused).toMatchObject({ code: 'FEATURE_DISABLED', message: 'Paused for a few minutes. Your balance is safe.' });
    await env.ctx.db.update(schema.featureFlags).set({ enabled: true }).where(and(eq(schema.featureFlags.flag, 'packs'), eq(schema.featureFlags.region, 'US')));
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5000n);
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    expect(await getUserCashBalance(env.ctx.db, user)).toBeLessThan(5000n);
  });

  it('category restricted regions and per-region feature flags apply', async () => {
    const { user, packId } = await setup();
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: { ipRegion: 'CA-QC', addressRegion: null } }), 'FEATURE_DISABLED');
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'packs', region: 'US-NC', enabled: false });
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC }), 'FEATURE_DISABLED');
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'category:widgets', region: 'US', enabled: false });
    expect(await enabledCategoriesFor(env.ctx, 'US-TX')).toEqual([]);
    expect((await enabledCategoriesFor(env.ctx, 'GB')).map((c) => c.id)).toEqual(['widgets']);
    expect(await listPacks(env.ctx, { region: 'US-TX' })).toEqual([]);
  });

  it('every category is on by default; flag rows switch one off by region or person, admins see all', async () => {
    const { user, packId } = await setup();
    const other = await createUser(env, 5000n);
    // On for everyone, including requests with no known region.
    expect((await enabledCategoriesFor(env.ctx, 'US-NC', user)).map((c) => c.id)).toEqual(['widgets']);
    expect((await enabledCategoriesFor(env.ctx, null)).map((c) => c.id)).toEqual(['widgets']);

    // A "*" off row hides it; a per-user row turns it back on for one person; admins still see it.
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'category:widgets', region: '*', enabled: false });
    expect(await listPacks(env.ctx, { region: 'US-NC', userId: other })).toEqual([]);
    await expectCode(getPackDetail(env.ctx, packId, other, { region: 'US-NC' }), 'NOT_FOUND');
    await expectCode(purchasePack(env.ctx, { userId: other, packId, idempotencyKey: idem(), geo: GEO_NC }), 'FEATURE_DISABLED');
    await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: 'category:widgets', userId: user, enabled: true });
    expect((await listPacks(env.ctx, { region: 'US-NC', userId: user })).map((p) => p.id)).toEqual([packId]);
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    await env.ctx.db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, other));
    expect((await enabledCategoriesFor(env.ctx, 'US-NC', other)).map((c) => c.id)).toEqual(['widgets']);
    // Restricted regions win over both.
    expect(await enabledCategoriesFor(env.ctx, 'CA-QC', other)).toEqual([]);
    expect(await enabledCategoriesFor(env.ctx, 'CA-QC', user)).toEqual([]);
  });

  it('the cached catalog is shared across viewers but still filtered per viewer', async () => {
    const { user, packId } = await setup();
    const other = await createUser(env, 5000n);
    const cached = { ...env.ctx, catalogCacheMs: 60_000 };
    const uncached = await listPacks(env.ctx, { region: 'US-NC', userId: user });
    expect(await listPacks(cached, { region: 'US-NC', userId: user })).toEqual(uncached);
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'category:widgets', region: '*', enabled: false });
    await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: 'category:widgets', userId: user, enabled: true });
    // Same cached build, different viewers: the hidden category stays hidden for one, shown for the other.
    expect(await listPacks(cached, { region: 'US-NC', userId: other })).toEqual([]);
    expect((await listPacks(cached, { region: 'US-NC', userId: user })).map((p) => p.id)).toEqual([packId]);
    expect(await listPacks(cached, { region: 'US-NC', userId: user, categoryId: 'nope' })).toEqual([]);
  });

  it('a category that is not rippable shows its packs but refuses to open them', async () => {
    const { user, packId } = await setup();
    widgetsPlugin.rippable = false;
    try {
      expect((await listPacks(env.ctx, { region: 'US-NC', userId: user })).map((p) => p.id)).toEqual([packId]);
      const err = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC }).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: 'PACK_UNAVAILABLE', message: 'Not available yet' });
      expect(categoryManifest(widgetsPlugin).rippable).toBe(false);
    } finally {
      delete widgetsPlugin.rippable;
    }
    expect(categoryManifest(widgetsPlugin).rippable).toBe(true);
  });

  it('the Vault tab is on by default and can be switched off by region or person', async () => {
    const { user } = await setup();
    expect(await viewerFeatures(env.ctx, 'US-NC', user)).toEqual({ vault: true });
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'vault', region: 'US-NC', enabled: false });
    expect((await viewerFeatures(env.ctx, 'US-NC', null)).vault).toBe(false);
    await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: 'vault', userId: user, enabled: true });
    expect(await viewerFeatures(env.ctx, 'US-NC', user)).toEqual({ vault: true });
  });

  it('buyback can be switched off per region', async () => {
    const { user, packId } = await setup();
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'buyback', region: 'US-NC', enabled: false });
    await expectCode(sellBack(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC }), 'FEATURE_DISABLED');
  });
});

describe('sell-back and vault', () => {
  async function pulled() {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [600n, 800n, 1500n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const view = await getPullView(env.ctx, pullId, user);
    return { user, packId, pullId, fmv: BigInt(view.fmvAtRevealCents) };
  }

  it('pays 100% inside two minutes and returns the item to inventory', async () => {
    const { user, pullId, fmv } = await pulled();
    env.clock.advance(119_999);
    const res = await sellBack(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC });
    expect(BigInt(res.soldForCents)).toBe(fmv);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(4000n + fmv);
    const view = await getPullView(env.ctx, pullId, user);
    expect(view).toMatchObject({ status: 'sold', soldForCents: fmv.toString(), buyback: { available: false } });
    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, view.item.id));
    expect(item).toMatchObject({ status: 'available', ownerUserId: null, costBasisCents: fmv });
    await expectCode(sellBack(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC }), 'INVALID_STATE');
  });

  it('pays 90% from the two-minute mark and 80% after a day', async () => {
    const a = await pulled();
    env.clock.advance(120_000);
    expect(BigInt((await sellBack(env.ctx, { userId: a.user, pullId: a.pullId, idempotencyKey: idem(), geo: GEO_NC })).soldForCents)).toBe((a.fmv * 9000n) / 10000n);

    await resetData(env);
    const b = await pulled();
    await vaultPull(env.ctx, b.user, b.pullId);
    env.clock.advance(86_400_000);
    expect((await getPullView(env.ctx, b.pullId, b.user)).buyback.bps).toBe(8000);
    expect(BigInt((await sellBack(env.ctx, { userId: b.user, pullId: b.pullId, idempotencyKey: idem(), geo: GEO_NC })).soldForCents)).toBe((b.fmv * 8000n) / 10000n);
  });

  it('honours the offer the player tapped when the sale lands just after it changed (a slow or busy server)', async () => {
    const { user, pullId, fmv } = await pulled();
    // Tapped at 1:55 on 100%; the server got to it at 2:10.
    env.clock.advance(130_000);
    expect(BigInt((await sellBack(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC, expectedOfferCents: fmv })).soldForCents)).toBe(fmv);
  });

  it('refuses if the accepted offer is higher than the live one', async () => {
    const { user, pullId, fmv } = await pulled();
    env.clock.advance(120_000 + SELL_GRACE_MS);
    await expect(sellBack(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC, expectedOfferCents: fmv })).rejects.toSatisfy(
      (e: unknown) => isDomainError(e, 'PRICE_CHANGED') && e.details?.offerCents === ((fmv * 9000n) / 10000n).toString(),
    );
  });

  it('another user cannot sell or see my pull', async () => {
    const { pullId } = await pulled();
    const thief = await createUser(env);
    await expectCode(sellBack(env.ctx, { userId: thief, pullId, idempotencyKey: idem(), geo: GEO_NC }), 'NOT_FOUND');
    await expectCode(getPullView(env.ctx, pullId, thief), 'NOT_FOUND');
  });

  it('vault, wallet and pull history views', async () => {
    const { user, pullId } = await pulled();
    await vaultPull(env.ctx, user, pullId);
    await vaultPull(env.ctx, user, pullId); // idempotent
    const vault = await getVault(env.ctx, user);
    expect(vault.items.map((v) => v.id)).toEqual([pullId]);
    expect(vault.items[0]!.status).toBe('vaulted');
    const wallet = await getWallet(env.ctx, user);
    expect(wallet.balanceCents).toBe('4000');
    expect(wallet.transactions.map((t) => [t.kind, t.amountCents])).toEqual([
      ['pack_purchase', '-1000'],
      ['deposit', '5000'],
    ]);
    // Rows say what the buttons say: the pack by name, and "Added funds".
    expect(wallet.transactions[0]!.description).toMatch(/ pack$/);
    expect(wallet.transactions[1]!.description).toBe('Added funds');
    // Each row says what it points at, so the apps can name it and link to it.
    expect(wallet.transactions[0]!.detail).toMatchObject({ pullId, packName: expect.any(String), itemTitle: expect.any(String) });
    expect(wallet.transactions[1]!.detail).toMatchObject({ depositId: expect.any(String) });
    expect(wallet.transactions[1]!.detail.pullId).toBeUndefined();
  });

  it('a sold copy goes back to inventory; the pool keeps every unit', async () => {
    const { user, pullId, packId } = await pulled();
    await sellBack(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC });
    const live = await env.ctx.db
      .select()
      .from(schema.pulls)
      .where(and(eq(schema.pulls.id, pullId), sql`${schema.pulls.status} = 'sold'`));
    expect(live).toHaveLength(1);
    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, live[0]!.itemId));
    expect(item).toMatchObject({ status: 'available', ownerUserId: null });
    expect((await getPackDetail(env.ctx, packId, null)).poolSize).toBe(3);
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    await expectLedgerClean();
  });
});
