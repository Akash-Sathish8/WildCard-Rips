/**
 * Review 2026-11-21 #22: a purchase is refused, with nothing charged, when the price or the offer
 * (odds and the item values shown beside them) moved since the player was shown them. Apps that
 * send no expected values keep working.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { rawAll, schema } from '@rip/db';
import {
  activatePack,
  checkLedgerInvariants,
  forgetCatalog,
  getPackDetail,
  getPullView,
  getUserCashBalance,
  isDomainError,
  listOddsRevisions,
  offerVersionOf,
  offeredOdds,
  oddsVersionOf,
  purchasePack,
  rotateSeed,
  setPackPrice,
  setPoolWeights,
  verifyPull,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(async () => {
  await resetData(env);
  env.alerts.length = 0;
});

const VALUES = [500n, 900n, 1200n];

async function pack() {
  const items = await createItems(env, VALUES);
  const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 1000n });
  return { items, packId };
}
async function shownTerms(packId: string) {
  const detail = await getPackDetail(env.ctx, packId, null);
  const classic = detail.volatilities.find((v) => v.id === 'classic')!;
  return { priceCents: BigInt(detail.priceCents), oddsVersion: classic.oddsVersion!, offerVersion: classic.offerVersion! };
}
/** Everything a purchase writes: the balance, ledger rows, nonces claimed, pulls, units and stored replies. */
async function moneyState(userId: string) {
  const [row] = await rawAll<{ txns: string; entries: string; nonces: string; pulls: string; items: string; keys: string }>(env.ctx.db, sql`
    SELECT (SELECT count(*) FROM ledger_transactions) AS txns,
           (SELECT count(*) FROM ledger_entries) AS entries,
           (SELECT coalesce(sum(next_nonce), 0) FROM fairness_seeds) AS nonces,
           (SELECT count(*) FROM pulls) AS pulls,
           (SELECT count(*) FROM items) AS items,
           (SELECT count(*) FROM idempotency_keys) AS keys`);
  return { balance: await getUserCashBalance(env.ctx.db, userId), ...row! };
}
async function expectLedgerClean() {
  const report = await checkLedgerInvariants(env.ctx.db);
  expect(report.totalSum).toBe(0n);
  expect(report.unbalancedTransactions).toEqual([]);
  expect(report.cacheMismatches).toEqual([]);
  expect(report.overdrawnUsers).toEqual([]);
}
type Code = NonNullable<Parameters<typeof isDomainError>[1]>;
const MOVED: Code[] = ['ODDS_CHANGED', 'PRICE_CHANGED', 'PACK_UNAVAILABLE'];
const refusedWith = (code: Code) => (e: unknown) => isDomainError(e, code) && e.httpStatus === 409;
/** Change what one item is shown to be worth, leaving every weight as it is. */
const setValue = (itemId: string, fmvCents: bigint) => env.ctx.db.update(schema.items).set({ oracleFmvCents: fmvCents }).where(eq(schema.items.id, itemId));

describe('offer version', () => {
  it('is a fixed digest of the price and each itemId:weight:value line, in any order', () => {
    const entries = [
      { itemId: 'b', weight: 2, fmvCents: 900n },
      { itemId: 'a', weight: 1, fmvCents: null },
    ];
    const v = offerVersionOf(1000n, entries);
    // sha256 of "offer-v1\nprice:1000\na:1:\nb:2:900\n"
    expect(v).toBe('30500ff76f2159569e130f12e97ce61f5b77822b2c6e968e71a44117fc45b98a');
    expect(offerVersionOf(1000n, [...entries].reverse())).toBe(v);
    expect(offerVersionOf(1000n, entries.map((e) => ({ ...e, fmvCents: e.fmvCents === null ? null : e.fmvCents.toString() })))).toBe(v);
    expect(offerVersionOf(1100n, entries)).not.toBe(v);
    expect(offerVersionOf(1000n, [{ ...entries[0]!, fmvCents: 901n }, entries[1]!])).not.toBe(v);
    expect(offerVersionOf(1000n, [{ ...entries[0]!, weight: 3 }, entries[1]!])).not.toBe(v);
    expect(offerVersionOf(1000n, [entries[0]!, { ...entries[1]!, fmvCents: 0n }])).not.toBe(v);
    // The odds version is what it always was.
    expect(oddsVersionOf([{ itemId: 'b', weight: 2 }, { itemId: 'a', weight: 1 }])).toBe('6408fdc5c36df5df57957e7b230e4b48c55b06ce849303e855d52f1356f2980e');
  });
});

describe('a purchase against terms that moved', () => {
  it('refuses a display-only value change: same weights, nothing charged, no nonce, no pull', async () => {
    const user = await createUser(env, 5000n);
    const { items, packId } = await pack();
    const shown = await shownTerms(packId);
    const before = await moneyState(user);

    await setValue(items[2]!, 1300n);
    const now = await shownTerms(packId);
    // The weights did not move, so the odds version alone cannot see it.
    expect(now.oddsVersion).toBe(shown.oddsVersion);
    expect(now.offerVersion).not.toBe(shown.offerVersion);

    const key = idem();
    const stale = { userId: user, packId, idempotencyKey: key, geo: GEO_NC, expectedPriceCents: shown.priceCents, expectedOddsVersion: shown.oddsVersion, expectedOfferVersion: shown.offerVersion };
    await expect(purchasePack(env.ctx, stale)).rejects.toSatisfy(
      (e: unknown) => refusedWith('ODDS_CHANGED')(e) && isDomainError(e, 'ODDS_CHANGED') && e.details?.offerVersion === now.offerVersion && e.details?.oddsVersion === now.oddsVersion,
    );
    expect(await moneyState(user)).toEqual(before);
    // The same request again, same key: refused again, still nothing.
    await expect(purchasePack(env.ctx, stale)).rejects.toSatisfy(refusedWith('ODDS_CHANGED'));
    await expect(Promise.allSettled(Array.from({ length: 5 }, () => purchasePack(env.ctx, stale)))).resolves.toSatisfy((all: PromiseSettledResult<unknown>[]) =>
      all.every((r) => r.status === 'rejected' && refusedWith('ODDS_CHANGED')(r.reason)),
    );
    expect(await moneyState(user)).toEqual(before);

    // After seeing the pack again, the same key buys once at the terms now shown, and replays.
    const fresh = { ...stale, expectedOfferVersion: now.offerVersion };
    const ok = await purchasePack(env.ctx, fresh);
    expect(ok.replayed).toBe(false);
    const again = await purchasePack(env.ctx, fresh);
    expect(again).toEqual({ pullId: ok.pullId, replayed: true });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(4000n);
    expect((await moneyState(user)).pulls).toBe('1');
    await expectLedgerClean();
  });

  it('refuses a changed price, with nothing charged, no nonce, no pull', async () => {
    const user = await createUser(env, 5000n);
    const { packId } = await pack();
    const shown = await shownTerms(packId);
    await setPackPrice(env.ctx, env.admin, packId, 1100n, 'test');
    await activatePack(env.ctx, env.admin, packId);
    const now = await shownTerms(packId);
    expect(now.priceCents).toBe(1100n);
    // The price is part of the offer too.
    expect(now.oddsVersion).toBe(shown.oddsVersion);
    expect(now.offerVersion).not.toBe(shown.offerVersion);
    const before = await moneyState(user);

    const key = idem();
    const base = { userId: user, packId, idempotencyKey: key, geo: GEO_NC };
    await expect(purchasePack(env.ctx, { ...base, expectedPriceCents: shown.priceCents, expectedOddsVersion: shown.oddsVersion, expectedOfferVersion: shown.offerVersion })).rejects.toSatisfy(
      (e: unknown) => refusedWith('PRICE_CHANGED')(e) && isDomainError(e, 'PRICE_CHANGED') && e.details?.priceCents === '1100',
    );
    // Without the price, the offer version alone still refuses it.
    await expect(purchasePack(env.ctx, { ...base, expectedOfferVersion: shown.offerVersion })).rejects.toSatisfy(refusedWith('ODDS_CHANGED'));
    await expect(purchasePack(env.ctx, { ...base, expectedPriceCents: shown.priceCents })).rejects.toSatisfy(refusedWith('PRICE_CHANGED'));
    expect(await moneyState(user)).toEqual(before);

    const ok = await purchasePack(env.ctx, { ...base, expectedPriceCents: now.priceCents, expectedOddsVersion: now.oddsVersion, expectedOfferVersion: now.offerVersion });
    expect(ok.replayed).toBe(false);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(3900n);
    await expectLedgerClean();
  });

  it('refuses changed odds, with nothing charged, no nonce, no pull', async () => {
    const user = await createUser(env, 5000n);
    const { items, packId } = await pack();
    const shown = await shownTerms(packId);
    await setPoolWeights(env.ctx, env.admin, packId, [{ itemId: items[2]!, weight: 2 }]);
    const now = await shownTerms(packId);
    expect(now.oddsVersion).not.toBe(shown.oddsVersion);
    expect(now.offerVersion).not.toBe(shown.offerVersion);
    const before = await moneyState(user);

    const base = { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, expectedPriceCents: 1000n };
    await expect(purchasePack(env.ctx, { ...base, expectedOddsVersion: shown.oddsVersion, expectedOfferVersion: shown.offerVersion })).rejects.toSatisfy(refusedWith('ODDS_CHANGED'));
    await expect(purchasePack(env.ctx, { ...base, expectedOfferVersion: shown.offerVersion })).rejects.toSatisfy(refusedWith('ODDS_CHANGED'));
    await expect(purchasePack(env.ctx, { ...base, expectedOddsVersion: shown.oddsVersion })).rejects.toSatisfy(refusedWith('ODDS_CHANGED'));
    // A fresh odds version does not excuse a stale offer version, nor the other way round.
    await expect(purchasePack(env.ctx, { ...base, expectedOddsVersion: now.oddsVersion, expectedOfferVersion: shown.offerVersion })).rejects.toSatisfy(refusedWith('ODDS_CHANGED'));
    await expect(purchasePack(env.ctx, { ...base, expectedOddsVersion: shown.oddsVersion, expectedOfferVersion: now.offerVersion })).rejects.toSatisfy(refusedWith('ODDS_CHANGED'));
    expect(await moneyState(user)).toEqual(before);
  });

  it('buys normally when the price, odds and offer all match, and the pull still verifies', async () => {
    const user = await createUser(env, 5000n);
    const { packId } = await pack();
    const shown = await shownTerms(packId);
    const { pullId, replayed } = await purchasePack(env.ctx, {
      userId: user, packId, idempotencyKey: idem(), geo: GEO_NC,
      expectedPriceCents: shown.priceCents, expectedOddsVersion: shown.oddsVersion, expectedOfferVersion: shown.offerVersion,
    });
    expect(replayed).toBe(false);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(4000n);
    expect(await moneyState(user)).toMatchObject({ pulls: '1', nonces: '1' });

    // The draw and its proof are untouched: the snapshot hashes to the odds version, and verifies.
    await rotateSeed(env.ctx, user);
    const v = await getPullView(env.ctx, pullId, user);
    expect(oddsVersionOf(v.fairness.poolSnapshot!)).toBe(shown.oddsVersion);
    const res = verifyPull({
      serverSeed: v.fairness.serverSeed!, serverSeedHash: v.fairness.serverSeedHash, clientSeed: v.fairness.clientSeed, nonce: v.fairness.nonce,
      poolSnapshot: v.fairness.poolSnapshot!.map((e) => ({ entryId: '', ...e })), selectedItemId: v.fairness.selectedItemId,
    });
    expect(res.problems).toEqual([]);
    // The offer the pull points at is the one that was shown.
    const [pull] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    const revision = (await listOddsRevisions(env.ctx.db, packId)).find((r) => r.id === pull!.oddsRevisionId)!;
    expect(offerVersionOf(revision.priceCents, offeredOdds(revision)!.entries)).toBe(shown.offerVersion);
    await expectLedgerClean();
  });

  it('an older app that sends none, or only some, of the expected values buys normally even after the terms moved', async () => {
    const user = await createUser(env, 10_000n);
    const { items, packId } = await pack();
    const shown = await shownTerms(packId);
    await setValue(items[2]!, 1300n);
    await setPoolWeights(env.ctx, env.admin, packId, [{ itemId: items[1]!, weight: 2 }]);
    const now = await shownTerms(packId);
    const base = { userId: user, packId, geo: GEO_NC };

    const sends = [
      {},
      { expectedPriceCents: shown.priceCents },
      { expectedOddsVersion: now.oddsVersion },
      { expectedPriceCents: now.priceCents, expectedOddsVersion: now.oddsVersion },
      { expectedOfferVersion: now.offerVersion },
    ];
    for (const [i, expected] of sends.entries()) {
      const key = idem();
      const first = await purchasePack(env.ctx, { ...base, idempotencyKey: key, ...expected });
      expect(first.replayed).toBe(false);
      expect(await purchasePack(env.ctx, { ...base, idempotencyKey: key, ...expected })).toEqual({ pullId: first.pullId, replayed: true });
      expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n - BigInt(i + 1) * 1000n);
    }
    expect((await moneyState(user)).pulls).toBe(String(sends.length));
    await expectLedgerClean();
  });

  it('a key that already bought replays its pull after the terms move, and cannot be reused for other terms', async () => {
    const user = await createUser(env, 5000n);
    const { items, packId } = await pack();
    const shown = await shownTerms(packId);
    const request = { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC, expectedPriceCents: shown.priceCents, expectedOddsVersion: shown.oddsVersion, expectedOfferVersion: shown.offerVersion };
    const first = await purchasePack(env.ctx, request);
    await setValue(items[0]!, 550n);
    const after = await moneyState(user);
    // The retry of a purchase that went through is that purchase, not a new one at the new terms.
    expect(await purchasePack(env.ctx, request)).toEqual({ pullId: first.pullId, replayed: true });
    const now = await shownTerms(packId);
    await expect(purchasePack(env.ctx, { ...request, expectedOfferVersion: now.offerVersion })).rejects.toSatisfy((e: unknown) => isDomainError(e, 'IDEMPOTENCY_CONFLICT'));
    expect(await moneyState(user)).toEqual(after);
    expect(after.balance).toBe(4000n);
  });

  it('racing buyers against value, odds and price changes: every pull was bought on the terms it was shown, every refusal cost nothing', async () => {
    const { items, packId } = await pack();
    const users = await Promise.all(Array.from({ length: 24 }, () => createUser(env, 3000n)));
    const shown = await shownTerms(packId);
    const expected = { expectedPriceCents: shown.priceCents, expectedOddsVersion: shown.oddsVersion, expectedOfferVersion: shown.offerVersion };
    const buy = (userId: string) => purchasePack(env.ctx, { userId, packId, idempotencyKey: `race-${userId}`, geo: GEO_NC, ...expected });

    const third = users.length / 3;
    const settled = await Promise.allSettled([
      ...users.slice(0, third).map(buy),
      setValue(items[2]!, 1300n),
      ...users.slice(third, 2 * third).map(buy),
      setPoolWeights(env.ctx, env.admin, packId, [{ itemId: items[1]!, weight: 2 }]),
      ...users.slice(2 * third).map(buy),
      setPackPrice(env.ctx, env.admin, packId, 1100n, 'test'),
      // Every buyer retries the same request with the same key while the terms are moving.
      ...users.map(buy),
    ]);

    const revisions = new Map((await listOddsRevisions(env.ctx.db, packId)).map((r) => [r.id, r]));
    const pulls = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.packId, packId));
    for (const pull of pulls) {
      const revision = revisions.get(pull.oddsRevisionId!)!;
      expect(pull.priceCents).toBe(shown.priceCents);
      expect(offerVersionOf(revision.priceCents, offeredOdds(revision)!.entries)).toBe(shown.offerVersion);
    }
    for (const r of settled) {
      if (r.status === 'rejected') expect(r.reason).toSatisfy((e: unknown) => MOVED.some((c) => isDomainError(e, c)));
    }
    // One pull at most per buyer, and exactly one charge per pull.
    const byUser = new Map<string, number>();
    for (const p of pulls) byUser.set(p.userId, (byUser.get(p.userId) ?? 0) + 1);
    for (const u of users) {
      expect(byUser.get(u) ?? 0).toBeLessThanOrEqual(1);
      expect(await getUserCashBalance(env.ctx.db, u)).toBe(3000n - BigInt(byUser.get(u) ?? 0) * shown.priceCents);
    }
    const [{ nonces }] = await rawAll<{ nonces: string }>(env.ctx.db, sql`SELECT coalesce(sum(next_nonce), 0) AS nonces FROM fairness_seeds`) as [{ nonces: string }];
    expect(Number(nonces)).toBe(pulls.length);
    await expectLedgerClean();

    // Once the changes have landed, the old terms never buy again.
    for (const u of users.filter((id) => !byUser.has(id)).slice(0, 3)) {
      await expect(buy(u)).rejects.toSatisfy((e: unknown) => MOVED.some((c) => isDomainError(e, c)));
      expect(await getUserCashBalance(env.ctx.db, u)).toBe(3000n);
    }
  });
});

describe('pack detail cache', () => {
  it('is one copy per pack however the id is spelled, and forgetting any spelling drops it', async () => {
    const { packId } = await pack();
    const upper = packId.toUpperCase();
    const ctx = { ...env.ctx, catalogCacheMs: 60_000 };
    expect((await getPackDetail(ctx, upper, null)).priceCents).toBe('1000');
    await env.ctx.db.update(schema.packs).set({ priceCents: 1100n }).where(eq(schema.packs.id, packId));
    expect((await getPackDetail(ctx, packId, null)).priceCents).toBe('1000');
    forgetCatalog(ctx, upper);
    expect((await getPackDetail(ctx, packId, null)).priceCents).toBe('1100');
  });
});
