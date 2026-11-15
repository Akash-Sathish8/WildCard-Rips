import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  checkLedgerInvariants,
  enabledCategoriesFor,
  getActiveSeed,
  getPackDetail,
  getPullView,
  getUserCashBalance,
  getVault,
  getWallet,
  isDomainError,
  listPacks,
  purchasePack,
  refreshItemPrice,
  rotateSeed,
  sellBack,
  setClientSeed,
  setPriceOverride,
  vaultPull,
  verifyPull,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData, widgetPrices } from './helpers';

const env = makeEnv({ poolSize: 20 });
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => isDomainError(e) && e.code === code);
}

describe('purchase', () => {
  it('debits the user, hands over the item, records a verifiable pull', async () => {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [500n, 900n, 3000n]);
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
    expect(view.fairness.selectedItemId).toBe(view.item.id);
    expect(view.fairness.serverSeed).toBeNull();

    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, view.item.id));
    expect(item).toMatchObject({ status: 'owned', ownerUserId: user });

    const detail = await getPackDetail(env.ctx, packId, user);
    expect(detail.poolSize).toBe(2);
    expect(detail.odds.map((o) => o.item.id)).not.toContain(view.item.id);
    expect(detail.rarityOdds.reduce((s, r) => s + r.probabilityPpm, 0)).toBeGreaterThan(999_990);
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

  it('never gives the same item twice under concurrent load', async () => {
    const items = await createItems(env, [300n, 400n, 500n, 600n, 700n, 800n, 900n, 1000n, 1500n, 4000n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n });
    const users = await Promise.all(Array.from({ length: 40 }, () => createUser(env, 2000n)));

    const settled = await Promise.allSettled(users.map((userId) => purchasePack(env.ctx, { userId, packId, idempotencyKey: idem(), geo: GEO_NC })));
    const ok = settled.filter((s) => s.status === 'fulfilled');
    const failed = settled.filter((s): s is PromiseRejectedResult => s.status === 'rejected');
    expect(ok).toHaveLength(10);
    for (const f of failed) expect(isDomainError(f.reason, 'PACK_UNAVAILABLE')).toBe(true);

    const pulls = await env.ctx.db.select().from(schema.pulls);
    expect(pulls).toHaveLength(10);
    expect(new Set(pulls.map((p) => p.itemId)).size).toBe(10);
    expect(new Set(pulls.map((p) => p.userId)).size).toBe(10);
    const [pack] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    expect(pack!.status).toBe('paused');
    expect(pack!.pausedReason).toMatch(/empty_pool/);

    const report = await checkLedgerInvariants(env.ctx.db);
    expect(report.totalSum).toBe(0n);
    expect(report.unbalancedTransactions).toEqual([]);
    expect(report.cacheMismatches).toEqual([]);
    const balances = await Promise.all(users.map((u) => getUserCashBalance(env.ctx.db, u)));
    expect(balances.filter((b) => b === 1000n)).toHaveLength(10);
    expect(balances.filter((b) => b === 2000n)).toHaveLength(30);
  });
});

describe('fairness', () => {
  it('every past pull re-verifies once the seed is rotated', async () => {
    const user = await createUser(env, 100_000n);
    const items = await createItems(env, Array.from({ length: 12 }, (_, i) => BigInt(300 + i * 150)));
    const packId = await createActivePack(env, items.map((itemId, i) => ({ itemId, weight: 1 + (i % 4) })), { priceCents: 1000n });
    const before = await getActiveSeed(env.ctx, user);
    await setClientSeed(env.ctx, user, 'my-lucky-seed');

    const pullIds: string[] = [];
    for (let i = 0; i < 6; i++) pullIds.push((await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC })).pullId);

    const rotated = await rotateSeed(env.ctx, user);
    expect(rotated.revealed.serverSeedHash).toBe(before.serverSeedHash);
    expect(rotated.revealed.noncesUsed).toBe(6);
    expect(rotated.next.serverSeedHash).not.toBe(before.serverSeedHash);
    expect(rotated.next.clientSeed).toBe('my-lucky-seed');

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

  it('a client seed change racing a rotate lands on the new active seed', async () => {
    const user = await createUser(env);
    for (let round = 0; round < 5; round++) {
      const seed = `racing-${round}`;
      const [, set] = await Promise.all([rotateSeed(env.ctx, user), setClientSeed(env.ctx, user, seed)]);
      expect(set.clientSeed).toBe(seed);
      expect((await getActiveSeed(env.ctx, user)).clientSeed).toBe(seed);
    }
  });

  it('rejects malformed client seeds', async () => {
    const user = await createUser(env);
    await expectCode(setClientSeed(env.ctx, user, 'has spaces'), 'VALIDATION');
    await expectCode(setClientSeed(env.ctx, user, 'a'.repeat(65)), 'VALIDATION');
  });
});

describe('expected-value guard', () => {
  it('auto-pauses when a price move pushes EV out of band, and alerts', async () => {
    const items = await createItems(env, [800n, 1000n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n, target: 9000, low: 8500, high: 9500 });
    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, items[1]!));
    widgetPrices.set((item!.attributes as { sku: string }).sku, 5000n);
    const refreshed = await refreshItemPrice(env.ctx, items[1]!);
    expect(refreshed.packsChecked).toEqual([packId]);
    const [pack] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    expect(pack!.status).toBe('paused');
    expect(pack!.pausedReason).toMatch(/above_band/);
    expect(env.alerts.some((a) => a.code === 'pack_auto_paused')).toBe(true);

    const user = await createUser(env, 5000n);
    await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC }), 'PACK_UNAVAILABLE');
  });

  it('auto-pauses when a pull leaves the remaining pool out of band', async () => {
    // One cheap item and one chase: after either is pulled the remaining EV is far from 90%.
    const items = await createItems(env, [100n, 1700n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n, low: 8500, high: 9500 });
    const user = await createUser(env, 5000n);
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const [pack] = await env.ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    expect(pack!.status).toBe('paused');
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

  it('refuses if the accepted offer is higher than the live one', async () => {
    const { user, pullId, fmv } = await pulled();
    env.clock.advance(120_000);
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
  });

  it('a sold item can be pooled and pulled again', async () => {
    const { user, pullId, packId } = await pulled();
    await sellBack(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC });
    const live = await env.ctx.db
      .select()
      .from(schema.pulls)
      .where(and(eq(schema.pulls.id, pullId), sql`${schema.pulls.status} = 'sold'`));
    expect(live).toHaveLength(1);
    expect((await getPackDetail(env.ctx, packId, null)).poolSize).toBe(2);
  });
});
