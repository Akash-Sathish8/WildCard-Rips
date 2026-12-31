import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { rawAll, schema } from '@rip/db';
import {
  activatePack,
  addToPool,
  assertRegionAllows,
  CategoryRegistry,
  categoryManifest,
  checkEvBand,
  createPack,
  DEMO_ACCOUNT_FLAG,
  type DomainError,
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
  productIdentityOf,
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

  // The player's device picks the client seed, and only after the server seed's hash is committed.
  const DEVICE_SEED = 'device-AbC_123';
  const activeRows = (user: string) =>
    env.ctx.db
      .select()
      .from(schema.fairnessSeeds)
      .where(and(eq(schema.fairnessSeeds.userId, user), eq(schema.fairnessSeeds.status, 'active')));

  it('first use: the pair starts on a disclosed server stand-in, then takes the device seed for the committed hash', async () => {
    const user = await createUser(env);
    const committed = await getActiveSeed(env.ctx, user);
    expect(committed.clientSeedSource).toBe('server');
    const [row] = await activeRows(user);
    // Committed before any device seed is accepted, and still sealed.
    expect(row!.serverSeedHash).toBe(committed.serverSeedHash);
    expect(row!.serverSeedRevealed).toBeNull();

    const set = await setClientSeed(env.ctx, user, DEVICE_SEED, { serverSeedHash: committed.serverSeedHash, onlyIfServerPicked: true });
    expect(set).toMatchObject({ clientSeed: DEVICE_SEED, clientSeedSource: 'device', serverSeedHash: committed.serverSeedHash, nextNonce: 0 });
    expect(await getActiveSeed(env.ctx, user)).toMatchObject({ clientSeed: DEVICE_SEED, clientSeedSource: 'device' });
    // Accepting it did not touch the commitment.
    const [after] = await activeRows(user);
    expect(after!.serverSeedEnc).toBe(row!.serverSeedEnc);
    expect(after!.serverSeedHash).toBe(row!.serverSeedHash);
    expect(after!.serverSeedRevealed).toBeNull();
  });

  it('a device seed is refused for a commitment that is not the active one', async () => {
    const user = await createUser(env);
    const first = await getActiveSeed(env.ctx, user);
    await expectCode(setClientSeed(env.ctx, user, DEVICE_SEED, { serverSeedHash: 'f'.repeat(64) }), 'INVALID_STATE');
    const { next } = await rotateSeed(env.ctx, user);
    // The hash the device saw before the rotate is stale now: nothing changes on the new pair.
    await expectCode(setClientSeed(env.ctx, user, DEVICE_SEED, { serverSeedHash: first.serverSeedHash }), 'INVALID_STATE');
    expect(await getActiveSeed(env.ctx, user)).toMatchObject({ clientSeed: next.clientSeed, clientSeedSource: 'server' });
    const audits = await env.ctx.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'fairness.client_seed_changed'));
    expect(audits).toHaveLength(0);
  });

  it('reset: the new pair is back on a server stand-in until the device sends a seed for the new hash', async () => {
    const user = await createUser(env);
    const first = await getActiveSeed(env.ctx, user);
    await setClientSeed(env.ctx, user, DEVICE_SEED, { serverSeedHash: first.serverSeedHash, onlyIfServerPicked: true });
    const { next } = await rotateSeed(env.ctx, user);
    expect(next.clientSeedSource).toBe('server');
    expect(next.clientSeed).not.toBe(DEVICE_SEED);
    const set = await setClientSeed(env.ctx, user, 'device-second', { serverSeedHash: next.serverSeedHash, onlyIfServerPicked: true });
    expect(set).toMatchObject({ clientSeed: 'device-second', clientSeedSource: 'device', serverSeedHash: next.serverSeedHash });
  });

  it("an automatic device seed never replaces one the player's side already set", async () => {
    const user = await createUser(env);
    const { serverSeedHash } = await getActiveSeed(env.ctx, user);
    await setClientSeed(env.ctx, user, 'my-own-seed');
    const kept = await setClientSeed(env.ctx, user, DEVICE_SEED, { serverSeedHash, onlyIfServerPicked: true });
    expect(kept).toMatchObject({ clientSeed: 'my-own-seed', clientSeedSource: 'device' });
    // Two devices launching at once: one seed wins, the other is told which.
    const other = await createUser(env);
    const hash = (await getActiveSeed(env.ctx, other)).serverSeedHash;
    const both = await Promise.all(['dev-a', 'dev-b'].map((s) => setClientSeed(env.ctx, other, s, { serverSeedHash: hash, onlyIfServerPicked: true })));
    expect(both[0]!.clientSeed).toBe(both[1]!.clientSeed);
    expect((await getActiveSeed(env.ctx, other)).clientSeed).toBe(both[0]!.clientSeed);
  });

  it('older apps: no seed sent, the server stand-in draws and the pull still verifies', async () => {
    const user = await createUser(env, 10_000n);
    const items = await createItems(env, [300n, 500n, 900n, 2000n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n });
    // No /me first either: the purchase itself creates the pair.
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const active = await getActiveSeed(env.ctx, user);
    expect(active).toMatchObject({ clientSeedSource: 'server', nextNonce: 1 });
    const sealed = await getPullView(env.ctx, pullId, user);
    expect(sealed.fairness.serverSeed).toBeNull();
    expect(sealed.fairness.clientSeed).toBe(active.clientSeed);
    await rotateSeed(env.ctx, user);
    const v = await getPullView(env.ctx, pullId, user);
    const res = verifyPull({
      serverSeed: v.fairness.serverSeed!,
      serverSeedHash: v.fairness.serverSeedHash,
      clientSeed: v.fairness.clientSeed,
      nonce: v.fairness.nonce,
      poolSnapshot: v.fairness.poolSnapshot!.map((e) => ({ entryId: '', ...e })),
      selectedItemId: v.fairness.selectedItemId,
    });
    expect(res.problems).toEqual([]);
  });

  it('pulls before and after the device seed lands each verify with the seed they recorded', async () => {
    const user = await createUser(env, 100_000n);
    const items = await createItems(env, Array.from({ length: 8 }, (_, i) => BigInt(300 + i * 150)));
    const packId = await createActivePack(env, items.map((itemId, i) => ({ itemId, weight: 1 + (i % 3) })), { priceCents: 1000n });
    const committed = await getActiveSeed(env.ctx, user);
    const buy = () => purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const old = [await buy(), await buy()];
    await setClientSeed(env.ctx, user, DEVICE_SEED, { serverSeedHash: committed.serverSeedHash, onlyIfServerPicked: true });
    const fresh = [await buy(), await buy()];
    // Sealed until the rotate, whichever seed drew.
    for (const p of [...old, ...fresh]) expect((await getPullView(env.ctx, p.pullId, user)).fairness.serverSeed).toBeNull();
    const { revealed } = await rotateSeed(env.ctx, user);
    expect(revealed.serverSeedHash).toBe(committed.serverSeedHash);
    for (const [i, p] of [...old, ...fresh].entries()) {
      const v = await getPullView(env.ctx, p.pullId, user);
      expect(v.fairness.nonce).toBe(i);
      expect(v.fairness.clientSeed).toBe(i < 2 ? committed.clientSeed : DEVICE_SEED);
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
    }
  });

  it('concurrent first purchases racing the device seed: one pair, nonces 0..n-1, no gap on rollback or replay', async () => {
    const items = await createItems(env, [300n, 500n, 900n, 2000n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n });
    for (let round = 0; round < 3; round++) {
      // Money for 6 of the 8 purchases: two roll back after claiming nothing they keep.
      const user = await createUser(env, 6000n);
      const key = idem();
      const buys = [
        ...Array.from({ length: 7 }, () => purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC })),
        // The same purchase sent twice.
        purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC }),
        purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC }),
      ];
      const seedSet = getActiveSeed(env.ctx, user).then((s) =>
        setClientSeed(env.ctx, user, `device-race-${round}`, { serverSeedHash: s.serverSeedHash, onlyIfServerPicked: true }),
      );
      const settled = await Promise.allSettled(buys);
      const set = await seedSet;
      expect(set.clientSeedSource).toBe('device');

      const rows = await env.ctx.db.select().from(schema.fairnessSeeds).where(eq(schema.fairnessSeeds.userId, user));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.serverSeedRevealed).toBeNull();
      const pulls = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.userId, user));
      expect(pulls).toHaveLength(6);
      expect(pulls.map((p) => p.nonce).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
      expect(rows[0]!.nextNonce).toBe(6);
      expect(settled.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(6);
      expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
      // Every pull drew with the stand-in or the device seed, whichever was active when it locked the pair.
      const standIn = pulls.map((p) => p.clientSeed).filter((c) => c !== `device-race-${round}`);
      expect(new Set(standIn).size).toBeLessThanOrEqual(1);
    }
    await expectLedgerClean();
  }, 60_000);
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
    expect(paused).toMatchObject({ code: 'FEATURE_DISABLED', message: 'Paused right now. Check Wallet for your balance.' });
    await env.ctx.db.update(schema.featureFlags).set({ enabled: true }).where(and(eq(schema.featureFlags.flag, 'packs'), eq(schema.featureFlags.region, 'US')));
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5000n);
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    expect(await getUserCashBalance(env.ctx.db, user)).toBeLessThan(5000n);
  });

  it('a category switched off for everyone says paused; one off in a state, or restricted there, says where', async () => {
    const { user, packId } = await setup();
    const rip = (ipRegion: string) => purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: { ipRegion, addressRegion: null } }).catch((e: unknown) => e);
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'category:widgets', region: 'US-TX', enabled: false });
    expect(await rip('US-TX')).toMatchObject({ code: 'FEATURE_DISABLED', message: expect.stringContaining('not available in your region') });
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'category:widgets', region: '*', enabled: false });
    expect(await rip('US-NC')).toMatchObject({ code: 'FEATURE_DISABLED', message: 'Paused right now. Check Wallet for your balance.' });
    expect(await rip('CA-QC')).toMatchObject({ code: 'FEATURE_DISABLED', message: expect.stringContaining('not available in your region') });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5000n);
  });

  it('why a rip is refused, for every mix of IP, address, account, packs switch and category switch: blocked, place, account, paused', async () => {
    await setup();
    const KINDS: Record<string, string> = {
      'This service is not available in your region': 'blocked',
      'Not available in your state yet.': 'place',
      'Wildcard is only available in the US.': 'place',
      'Widgets is not available in your region': 'place',
      'Widgets is not available on your account': 'account',
      'Paused right now. Check Wallet for your balance.': 'paused',
    };
    // What each switch's rows mean in each place (null: on). US-WA is blocked and CA-QC restricted for widgets, whatever they say.
    const places = ['US-NC', 'US-TX', 'CA-QC', 'US-WA', 'GB'] as const;
    type Means = Partial<Record<(typeof places)[number], 'place' | 'paused'>>;
    const switches: { rows: Record<string, boolean>; means: Means }[] = [
      { rows: { 'US-TX': false }, means: { 'US-TX': 'place' } },
      { rows: { US: false, 'US-TX': false }, means: { 'US-NC': 'paused', 'US-TX': 'place' } },
      { rows: { '*': false }, means: { 'US-NC': 'paused', 'US-TX': 'paused', 'CA-QC': 'place', GB: 'place' } },
      { rows: { '*': false, US: true }, means: { 'CA-QC': 'place', GB: 'place' } },
      { rows: { '*': false, US: false }, means: { 'US-NC': 'paused', 'US-TX': 'paused', 'CA-QC': 'place', GB: 'place' } },
      { rows: { US: false, 'US-TX': true }, means: { 'US-NC': 'place' } },
    ];
    const viewers = { signedOut: null, plain: await createUser(env, 0n), off: await createUser(env, 0n), on: await createUser(env, 0n), admin: await createUser(env, 0n), demo: await createUser(env, 0n) };
    await env.ctx.db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, viewers.admin));
    await env.ctx.db.insert(schema.featureFlagUsers).values([
      { flag: 'category:widgets', userId: viewers.off, enabled: false },
      { flag: 'category:widgets', userId: viewers.on, enabled: true },
      { flag: DEMO_ACCOUNT_FLAG, userId: viewers.demo, enabled: true },
    ]);
    const wrong: string[] = [];
    let tried = 0;
    for (const packs of switches)
      for (const category of switches) {
        await env.ctx.db.delete(schema.featureFlags);
        const rows = (flag: string, r: Record<string, boolean>) => Object.entries(r).map(([region, enabled]) => ({ flag, region, enabled }));
        await env.ctx.db.insert(schema.featureFlags).values([...rows('packs', packs.rows), ...rows('category:widgets', category.rows)]);
        for (const ipRegion of places)
          for (const addressRegion of [null, ...places])
            for (const [who, userId] of Object.entries(viewers)) {
              const reasons = new Set<string>();
              for (const at of addressRegion ? [ipRegion, addressRegion] : [ipRegion]) {
                if (at === 'US-WA') reasons.add('blocked');
                if (packs.means[at]) reasons.add(packs.means[at]);
                if (at === 'CA-QC') reasons.add('place');
                // Their own row, an admin or a demo account sees a category the rows switch off.
                if (['signedOut', 'plain', 'off'].includes(who) && category.means[at]) reasons.add(category.means[at]);
                if (who === 'off') reasons.add('account');
              }
              const want = ['blocked', 'place', 'account', 'paused'].find((k) => reasons.has(k)) ?? 'allowed';
              const got = await assertRegionAllows(env.ctx, { ipRegion, addressRegion }, { feature: 'packs', categoryId: 'widgets', userId }).then(
                () => 'allowed',
                (e: DomainError) => KINDS[e.message] ?? e.message,
              );
              tried++;
              if (got !== want) wrong.push(`packs ${JSON.stringify(packs.rows)}, category ${JSON.stringify(category.rows)}, ip ${ipRegion}, address ${addressRegion}, ${who}: ${got}, not ${want}`);
            }
      }
    expect(wrong).toEqual([]);
    expect(tried).toBe(6 * 6 * 5 * 6 * 6);
  });

  it('a pause never hides a longer reason, and a category open in one state is not "paused" in the others', async () => {
    await setup();
    const user = await createUser(env, 0n);
    const why = (ipRegion: string, addressRegion: string | null) =>
      assertRegionAllows(env.ctx, { ipRegion, addressRegion }, { feature: 'packs', categoryId: 'widgets', userId: user }).then(
        () => 'allowed',
        (e: DomainError) => e.message,
      );
    // Rips paused for the whole US; the address is off by its own row, abroad, or blocked.
    await env.ctx.db.insert(schema.featureFlags).values([
      { flag: 'packs', region: '*', enabled: false },
      { flag: 'packs', region: 'US', enabled: false },
      { flag: 'packs', region: 'US-TX', enabled: false },
    ]);
    expect(await why('US-NC', null)).toBe('Paused right now. Check Wallet for your balance.');
    expect(await why('US-NC', 'US-TX')).toBe('Not available in your state yet.');
    expect(await why('US-NC', 'GB')).toBe('Wildcard is only available in the US.');
    expect(await why('US-NC', 'US-WA')).toBe('This service is not available in your region');
    // The account's own switch outlasts the pause.
    await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: 'category:widgets', userId: user, enabled: false });
    expect(await why('US-NC', null)).toMatch(/ is not available on your account$/);
    await env.ctx.db.delete(schema.featureFlagUsers).where(eq(schema.featureFlagUsers.userId, user));
    // Off in the US but on in one state: not everyone, so not a pause. Rips and categories alike.
    await env.ctx.db.update(schema.featureFlags).set({ enabled: true }).where(and(eq(schema.featureFlags.flag, 'packs'), eq(schema.featureFlags.region, 'US-TX')));
    expect(await why('US-NC', null)).toBe('Not available in your state yet.');
    expect(await why('US-TX', null)).toBe('allowed');
    await env.ctx.db.delete(schema.featureFlags).where(eq(schema.featureFlags.flag, 'packs'));
    await env.ctx.db.insert(schema.featureFlags).values([
      { flag: 'category:widgets', region: 'US', enabled: false },
      { flag: 'category:widgets', region: 'US-NC', enabled: true },
    ]);
    expect(await why('US-NC', null)).toBe('allowed');
    expect(await why('US-TX', null)).toMatch(/ is not available in your region$/);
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
      // The same answer where the category is switched off too.
      await env.ctx.db.insert(schema.featureFlags).values({ flag: 'category:widgets', region: 'US-NC', enabled: false });
      await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC }), 'PACK_UNAVAILABLE');
    } finally {
      delete widgetsPlugin.rippable;
    }
    expect(categoryManifest(widgetsPlugin).rippable).toBe(true);
  });

  it('a category off by default is hidden and cannot be opened until a flag row turns it on', async () => {
    const { user, packId } = await setup();
    const other = await createUser(env, 5000n);
    widgetsPlugin.defaultEnabled = false;
    widgetsPlugin.rippable = false;
    try {
      expect(await enabledCategoriesFor(env.ctx, 'US-NC', other)).toEqual([]);
      expect(await enabledCategoriesFor(env.ctx, null)).toEqual([]);
      expect(await listPacks(env.ctx, { region: 'US-NC', userId: other })).toEqual([]);
      expect(await listPacks(env.ctx, { region: 'US-NC' })).toEqual([]);
      await expectCode(getPackDetail(env.ctx, packId, other, { region: 'US-NC' }), 'NOT_FOUND');
      // Refused word for word like a pack that isn't there: nothing says it exists, or what it is.
      const rip = (userId: string, id: string) => purchasePack(env.ctx, { userId, packId: id, idempotencyKey: idem(), geo: GEO_NC }).then(() => null, (e: DomainError) => ({ code: e.code, message: e.message, details: e.details }));
      const missing = await rip(other, randomUUID());
      expect(missing).toMatchObject({ code: 'NOT_FOUND' });
      expect(await rip(other, packId)).toEqual(missing);
      // A demo account gets no exception: it needs the category's own flag, like any tester.
      const demo = await createUser(env, 5000n);
      await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: DEMO_ACCOUNT_FLAG, userId: demo, enabled: true });
      expect(await enabledCategoriesFor(env.ctx, 'US-NC', demo)).toEqual([]);
      expect(await listPacks(env.ctx, { region: 'US-NC', userId: demo })).toEqual([]);
      await expectCode(getPackDetail(env.ctx, packId, demo, { region: 'US-NC' }), 'NOT_FOUND');
      expect(await rip(demo, packId)).toEqual(missing);
      await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: 'category:widgets', userId: demo, enabled: true });
      expect((await listPacks(env.ctx, { region: 'US-NC', userId: demo })).map((p) => p.id)).toEqual([packId]);
      expect(await rip(demo, packId)).toBeNull();
      // Turned on for one tester it shows, but still can't be opened while not rippable.
      await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: 'category:widgets', userId: user, enabled: true });
      expect((await listPacks(env.ctx, { region: 'US-NC', userId: user })).map((p) => p.id)).toEqual([packId]);
      expect(await listPacks(env.ctx, { region: 'US-NC', userId: other })).toEqual([]);
      await expectCode(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC }), 'PACK_UNAVAILABLE');
      expect(await getUserCashBalance(env.ctx.db, user)).toBe(5000n);
      expect(await getUserCashBalance(env.ctx.db, other)).toBe(5000n);
      // Rippable but still off by default: hidden players are refused by the category flag.
      delete widgetsPlugin.rippable;
      await expectCode(purchasePack(env.ctx, { userId: other, packId, idempotencyKey: idem(), geo: GEO_NC }), 'NOT_FOUND');
    } finally {
      delete widgetsPlugin.defaultEnabled;
      delete widgetsPlugin.rippable;
    }
    expect((await enabledCategoriesFor(env.ctx, 'US-NC', other)).map((c) => c.id)).toEqual(['widgets']);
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
  async function pulled(ctx = env.ctx) {
    const user = await createUser(env, 5000n);
    const items = await createItems(env, [600n, 800n, 1500n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    const { pullId } = await purchasePack(ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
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

  it('shows and pays 90% for the full day on an original default snapshot', async () => {
    const buybackPolicy = { steps: [{ untilSeconds: 120, bps: 10_000 }, { untilSeconds: 86_400, bps: 9_000 }, { untilSeconds: null, bps: 8_000 }] };
    const registry = new CategoryRegistry([{ ...env.ctx.registry.get('widgets'), buybackPolicy }]);
    const { user, pullId, fmv } = await pulled({ ...env.ctx, registry });
    const end = new Date(env.clock.now.getTime() + 86_520_000);
    env.clock.advance(86_519_999);
    const view = await getPullView(env.ctx, pullId, user);
    expect(view.buyback).toMatchObject({ bps: 9000, nextChangeAt: end.toISOString(), nextBps: 8000 });
    const result = await sellBack(env.ctx, { userId: user, pullId, geo: GEO_NC, idempotencyKey: idem() });
    expect(BigInt(result.soldForCents)).toBe((fmv * 9000n) / 10000n);
    const [row] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    expect(row!.buybackPolicy).toEqual(buybackPolicy);
    await expectLedgerClean();
  });

  it('pays 90% from the two-minute mark and 80% exactly 24 hours later', async () => {
    const a = await pulled();
    env.clock.advance(120_000);
    expect(BigInt((await sellBack(env.ctx, { userId: a.user, pullId: a.pullId, idempotencyKey: idem(), geo: GEO_NC })).soldForCents)).toBe((a.fmv * 9000n) / 10000n);

    await resetData(env);
    const b = await pulled();
    await vaultPull(env.ctx, b.user, b.pullId);
    env.clock.advance(86_520_000);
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

/**
 * Finding 10: the proof used to cover the draw only. A pull now records, in the purchase
 * transaction, the pool unit drawn, the new unit awarded, and the odds revision and versions
 * shown; verifyPull checks each as its own claim. Pulls without that record verify as before.
 */
describe('proof of the awarded item and the odds shown', () => {
  async function setup() {
    const user = await createUser(env, 100_000n);
    const items = await createItems(env, Array.from({ length: 8 }, (_, i) => BigInt(400 + i * 150)));
    const packId = await createActivePack(env, items.map((itemId, i) => ({ itemId, weight: 1 + (i % 3) })), { priceCents: 1000n });
    return { user, items, packId };
  }
  const shownFor = async (packId: string, user: string) => (await getPackDetail(env.ctx, packId, user)).volatilities.find((v) => v.id === 'classic')!;
  function inputFor(v: Awaited<ReturnType<typeof getPullView>>) {
    return {
      serverSeed: v.fairness.serverSeed!,
      serverSeedHash: v.fairness.serverSeedHash,
      clientSeed: v.fairness.clientSeed,
      nonce: v.fairness.nonce,
      poolSnapshot: v.fairness.poolSnapshot!.map((e) => ({ entryId: '', ...e })),
      selectedItemId: v.fairness.selectedItemId,
      awardedItemId: v.fairness.awardedItemId,
      provenance: v.fairness.provenance,
    };
  }

  it('a new pull proves the draw, the source-to-copy identity, and the odds revision shown', async () => {
    const { user, items, packId } = await setup();
    const shown = await shownFor(packId, user);
    const { pullId } = await purchasePack(env.ctx, {
      userId: user, packId, idempotencyKey: idem(), geo: GEO_NC,
      expectedPriceCents: 1000n, expectedOddsVersion: shown.oddsVersion!, expectedOfferVersion: shown.offerVersion!,
    });
    await rotateSeed(env.ctx, user);
    const v = await getPullView(env.ctx, pullId, user);
    const prov = v.fairness.provenance!;
    expect(v.fairness.scope).toBe('award-and-odds');

    // Source: the pool unit the draw picked. Award: a different, new unit, owned by the buyer, of the same product.
    expect(prov.source.itemId).toBe(v.fairness.selectedItemId);
    expect(items).toContain(prov.source.itemId);
    expect(prov.award.itemId).toBe(v.item.id);
    expect(prov.award.itemId).toBe(v.fairness.awardedItemId);
    expect(prov.award.itemId).not.toBe(prov.source.itemId);
    const [src] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, prov.source.itemId));
    const [won] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, prov.award.itemId));
    expect(won!.ownerUserId).toBe(user);
    expect(productIdentityOf(src!)).toEqual(prov.source.product);
    expect(productIdentityOf(won!)).toEqual(prov.award.product);
    expect(prov.award.product.hash).toBe(prov.source.product.hash);

    // Display: the stored revision (PR #35's row), its odds version, and what the app sent.
    const [row] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    const [rev] = await env.ctx.db.select().from(schema.packOddsRevisions).where(eq(schema.packOddsRevisions.id, row!.oddsRevisionId!));
    expect(prov.display).toEqual({
      revisionId: rev!.id,
      revision: rev!.revision,
      oddsVersion: shown.oddsVersion,
      offerVersion: shown.offerVersion,
      acceptedOddsVersion: shown.oddsVersion,
      acceptedOfferVersion: shown.offerVersion,
      revisionOddsVersion: rev!.oddsVersions.classic,
    });
    expect(oddsVersionOf(v.fairness.poolSnapshot!)).toBe(prov.display.oddsVersion);

    const res = verifyPull(inputFor(v));
    expect(res).toMatchObject({ valid: true, problems: [], scope: 'award-and-odds', claims: { draw: true, award: true, oddsShown: true } });
  });

  it('an item edited at the instant it is drawn still sells: the proof holds the product as it was copied', async () => {
    const user = await createUser(env, 10_000n);
    const [itemId] = await createItems(env, [800n]);
    const packId = await createActivePack(env, [{ itemId: itemId!, weight: 1 }], { priceCents: 1000n });
    const [original] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, itemId!));

    // Hold the purchase right after it has copied the drawn item (a trigger waiting on a lock this
    // test holds), commit an edit to that item from another connection, then let the purchase go on.
    const sql = env.handle.runtime.sql;
    const GATE = 727_274;
    await sql.unsafe(`CREATE FUNCTION test_hold_copy() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(${GATE}); RETURN NULL; END $$`);
    await sql.unsafe(`CREATE TRIGGER test_hold_copy AFTER INSERT ON items FOR EACH ROW WHEN (NEW.owner_user_id IS NOT NULL) EXECUTE FUNCTION test_hold_copy()`);
    const gate = await sql.reserve();
    let pullId: string;
    try {
      await gate.unsafe(`SELECT pg_advisory_lock(${GATE})`);
      const buying = purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
      buying.catch(() => undefined);
      try {
        await expect
          .poll(async () => (await sql.unsafe(`SELECT 1 FROM pg_locks WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND locktype = 'advisory' AND NOT granted`)).length, { timeout: 10_000 })
          .toBe(1);
        await env.ctx.db.update(schema.items).set({ title: 'Edited mid-draw' }).where(eq(schema.items.id, itemId!));
      } finally {
        await gate.unsafe(`SELECT pg_advisory_unlock(${GATE})`);
      }
      ({ pullId } = await buying);
    } finally {
      gate.release();
      await sql.unsafe(`DROP TRIGGER test_hold_copy ON items`);
      await sql.unsafe(`DROP FUNCTION test_hold_copy()`);
    }

    // Charged once, and the buyer holds the product as it stood when it was drawn and copied.
    expect((await getWallet(env.ctx, user)).balanceCents).toBe('9000');
    await expectLedgerClean();
    const [pull] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    const prov = pull!.proofProvenance!;
    expect(prov.source.itemId).toBe(itemId);
    expect(prov.source.product).toEqual(productIdentityOf(original!));
    expect(prov.award.product.hash).toBe(prov.source.product.hash);
    const [won] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, prov.award.itemId));
    expect(won!.title).toBe(original!.title);
    expect(productIdentityOf(won!)).toEqual(prov.award.product);
    const [edited] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, itemId!));
    expect(edited!.title).toBe('Edited mid-draw');

    await rotateSeed(env.ctx, user);
    const res = verifyPull(inputFor(await getPullView(env.ctx, pullId, user)));
    expect(res).toMatchObject({ valid: true, problems: [], claims: { draw: true, award: true, oddsShown: true } });
  });

  it('a wrong award or a wrong odds version fails only its own claim', async () => {
    const { user, items, packId } = await setup();
    const shown = await shownFor(packId, user);
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, expectedOddsVersion: shown.oddsVersion!, expectedOfferVersion: shown.offerVersion! });
    await rotateSeed(env.ctx, user);
    const good = inputFor(await getPullView(env.ctx, pullId, user));
    const prov = good.provenance!;
    const claims = (over: Partial<typeof good>) => verifyPull({ ...good, ...over }).claims;
    const other = items.find((id) => id !== prov.source.itemId)!;

    // Award: a different unit handed over, a different product, or a source that is not the unit drawn.
    expect(claims({ awardedItemId: other })).toEqual({ draw: true, award: false, oddsShown: true });
    expect(claims({ provenance: { ...prov, award: { ...prov.award, product: { ...prov.award.product, hash: 'f'.repeat(64) } } } })).toEqual({ draw: true, award: false, oddsShown: true });
    expect(claims({ provenance: { ...prov, source: { ...prov.source, itemId: other } } })).toEqual({ draw: true, award: false, oddsShown: true });
    expect(claims({ provenance: { ...prov, award: { ...prov.award, itemId: prov.source.itemId } }, awardedItemId: prov.source.itemId })).toEqual({ draw: true, award: false, oddsShown: true });

    // Odds shown: another revision's version, a tampered recorded version, or terms the app did not accept.
    const d = prov.display;
    for (const display of [
      { ...d, revisionOddsVersion: '0'.repeat(64) },
      { ...d, revisionOddsVersion: null },
      { ...d, oddsVersion: '0'.repeat(64) },
      { ...d, acceptedOddsVersion: '0'.repeat(64) },
      { ...d, acceptedOfferVersion: '0'.repeat(64) },
      { ...d, offerVersion: '0'.repeat(64) },
    ]) {
      const res = verifyPull({ ...good, provenance: { ...prov, display } });
      expect(res.claims).toEqual({ draw: true, award: true, oddsShown: false });
      expect(res.valid).toBe(false);
    }
    // A pool whose weights are not the revision's: the odds claim fails (and so does the draw's recorded roll or winner, or not, but never the award's product identity alone).
    const reweighted = good.poolSnapshot.map((e, i) => (i === 0 ? { ...e, weight: e.weight + 1 } : e));
    expect(verifyPull({ ...good, poolSnapshot: reweighted }).claims.oddsShown).toBe(false);

    // A wrong draw record still fails the draw claim alone.
    expect(claims({ serverSeedHash: '0'.repeat(64) })).toEqual({ draw: false, award: true, oddsShown: true });
  });

  it('a pull drawn after the odds changed records the new revision, and the old one no longer fits it', async () => {
    const { user, items, packId } = await setup();
    const first = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    await setPoolWeights(env.ctx, env.admin, packId, [{ itemId: items[0]!, weight: 5 }]);
    const second = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    await rotateSeed(env.ctx, user);
    const a = inputFor(await getPullView(env.ctx, first.pullId, user));
    const b = inputFor(await getPullView(env.ctx, second.pullId, user));
    expect(b.provenance!.display.revision).toBeGreaterThan(a.provenance!.display.revision);
    expect(b.provenance!.display.oddsVersion).not.toBe(a.provenance!.display.oddsVersion);
    // No versions were sent with these purchases: recorded as null, and the claim rests on the revision.
    expect(a.provenance!.display.acceptedOddsVersion).toBeNull();
    expect(verifyPull(a).valid).toBe(true);
    expect(verifyPull(b).valid).toBe(true);
    // The first pull's revision does not prove the second pull's odds.
    expect(verifyPull({ ...b, provenance: { ...b.provenance!, display: a.provenance!.display } }).claims).toEqual({ draw: true, award: true, oddsShown: false });
  });

  it('a legacy pull (no provenance) still verifies, at draw scope, through the same call as before', async () => {
    const { user, packId } = await setup();
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    // As pulls were before this change: no provenance and, before PR #35, no odds revision either.
    // (The column is write-once, so the test lifts that guard to put the row in its old shape.)
    await env.ctx.db.execute(sql`ALTER TABLE pulls DISABLE TRIGGER pulls_proof_provenance_immutable`);
    try {
      await env.ctx.db.execute(sql`UPDATE pulls SET proof_provenance = NULL, odds_revision_id = NULL WHERE id = ${pullId}`);
    } finally {
      await env.ctx.db.execute(sql`ALTER TABLE pulls ENABLE TRIGGER pulls_proof_provenance_immutable`);
    }
    await rotateSeed(env.ctx, user);
    const v = await getPullView(env.ctx, pullId, user);
    expect(v.fairness.scope).toBe('draw');
    expect(v.fairness.provenance).toBeNull();
    // The exact input older callers pass: no new fields at all.
    const res = verifyPull({
      serverSeed: v.fairness.serverSeed!,
      serverSeedHash: v.fairness.serverSeedHash,
      clientSeed: v.fairness.clientSeed,
      nonce: v.fairness.nonce,
      poolSnapshot: v.fairness.poolSnapshot!.map((e) => ({ entryId: '', ...e })),
      selectedItemId: v.fairness.selectedItemId,
    });
    expect(res).toMatchObject({ valid: true, problems: [], scope: 'draw', claims: { draw: true, award: null, oddsShown: null } });
    expect(res.recomputed).toMatchObject({ hmacHex: v.fairness.hmacHex, roll: v.fairness.roll, selectedItemId: v.fairness.selectedItemId });
    // And with the DTO's own (null) fields passed through, the result is the same.
    expect(verifyPull(inputFor(v))).toEqual(res);
  });

  it('provenance cannot be rewritten after the pull is saved', async () => {
    const { user, packId } = await setup();
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const before = (await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId)))[0]!.proofProvenance;
    await expect(env.ctx.db.execute(sql`UPDATE pulls SET proof_provenance = '{"v":1}'::jsonb WHERE id = ${pullId}`)).rejects.toThrow();
    await expect(env.ctx.db.execute(sql`UPDATE pulls SET proof_provenance = NULL WHERE id = ${pullId}`)).rejects.toThrow();
    // Other columns still update (selling, vaulting and shipping all write the pull).
    await vaultPull(env.ctx, user, pullId);
    const after = (await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId)))[0]!;
    expect(after.status).toBe('vaulted');
    expect(after.proofProvenance).toEqual(before);
  });

  it('a retry saves no second proof, and a purchase that fails halfway saves none at all', async () => {
    const { user, packId } = await setup();
    const counts = async () => {
      const [r] = await rawAll<{ pulls: string; proofs: string; owned: string; nonce: string }>(env.ctx.db, sql`
        SELECT (SELECT count(*) FROM pulls WHERE user_id = ${user})::text AS pulls,
               (SELECT count(*) FROM pulls WHERE user_id = ${user} AND proof_provenance IS NOT NULL)::text AS proofs,
               (SELECT count(*) FROM items WHERE owner_user_id = ${user})::text AS owned,
               (SELECT COALESCE(max(next_nonce), 0) FROM fairness_seeds WHERE user_id = ${user} AND status = 'active')::text AS nonce`);
      return { pulls: Number(r!.pulls), proofs: Number(r!.proofs), owned: Number(r!.owned), nonce: Number(r!.nonce) };
    };

    // Halfway: the charge, nonce claim, draw and copy are done, then saving the pull fails.
    const key = idem();
    await env.ctx.db.execute(sql.raw(`
      CREATE FUNCTION test_fail_pull() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'test: pull insert fails'; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER test_fail_pull BEFORE INSERT ON pulls FOR EACH ROW WHEN (NEW.user_id = '${user}') EXECUTE FUNCTION test_fail_pull();`));
    try {
      await expect(purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC })).rejects.toThrow();
    } finally {
      await env.ctx.db.execute(sql.raw(`DROP TRIGGER test_fail_pull ON pulls; DROP FUNCTION test_fail_pull();`));
    }
    expect(await counts()).toEqual({ pulls: 0, proofs: 0, owned: 0, nonce: 0 });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(100_000n);
    await expectLedgerClean();

    // The retry with the same key now goes through once; sequential and concurrent replays add nothing.
    const first = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC });
    expect(first.replayed).toBe(false);
    const saved = (await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, first.pullId)))[0]!.proofProvenance;
    const replays = await Promise.all(Array.from({ length: 5 }, () => purchasePack(env.ctx, { userId: user, packId, idempotencyKey: key, geo: GEO_NC })));
    for (const r of replays) expect(r).toMatchObject({ pullId: first.pullId, replayed: true });
    expect(await counts()).toEqual({ pulls: 1, proofs: 1, owned: 1, nonce: 1 });
    expect((await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, first.pullId)))[0]!.proofProvenance).toEqual(saved);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(99_000n);
    await expectLedgerClean();
  });
});
