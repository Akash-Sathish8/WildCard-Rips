import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type EdgeAnswer, InFlight, RefreshGate, edgeCatalogKey, serveCatalog, sharedAskHeaders } from '../deploy/src/edge-cache';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { schema } from '@rip/db';
import { inTransaction, openDb, rawAll } from '@rip/db';
import { createTestDb, testDatabaseUrl, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, checkLedgerInvariants, createPack, ensureSystemAccounts, forgetCatalog, intakeItem, type CoreContext } from '@rip/core';
import { and, eq, sql } from 'drizzle-orm';
import { buildApp } from '../src/app';
import type { Env } from '../src/env';
import { makeOps } from '../src/ops/commands';
import { opsRunner } from '../src/ops/run';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const clock = { now: new Date('2026-11-06T15:00:00.000Z') };
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => clock.now,
};
let app: FastifyInstance;
let appDeps: Parameters<typeof buildApp>[0];
let packId: string;
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.blockedRegions).values({ code: 'US-WA' });
  appDeps = {
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
  };
  app = await buildApp(appDeps);

  const actor = { type: 'system', name: 'test' } as const;
  const ids: string[] = [];
  const values = [800, 1000, 1200, 1300, 1500, 9000]; // pays 98.7% at $25: no pack may pay 100% or more
  for (const [i, guide] of values.entries()) {
    const { item } = await intakeItem(ctx, actor, {
      categoryId: 'fragrances',
      title: `Test House Scent ${i} EDP 100 ml`,
      attributes: {
        brand: 'Test House', name: `Scent ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100,
        family: 'woody', discontinued: false, guideValueCents: String(guide),
      },
      costBasisCents: BigInt(guide) * 8n / 10n,
    });
    ids.push(item.id);
  }
  const pack = await createPack(ctx, actor, {
    slug: 'api-test', name: 'API Test Pack', categoryId: 'fragrances', tier: 'starter', priceCents: 2500n,
    targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999,
  });
  await addToPool(ctx, actor, pack.id, ids.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, actor, pack.id);
  packId = pack.id;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

async function signIn(email = `${randomUUID()}@test.local`): Promise<string> {
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
  expect(start.statusCode).toBe(200);
  const { devCode } = start.json();
  expect(devCode).toMatch(/^\d{6}$/);
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: devCode }, headers: REGION });
  expect(verify.statusCode).toBe(200);
  const token: string = verify.json().token;
  // Purchases and deposits need sign-up's one step: a home state that's allowed, and 18+ / Terms.
  const headers = { authorization: `Bearer ${token}`, ...REGION };
  const eligibility = await app.inject({ method: 'PUT', url: '/me/eligibility', headers, payload: { region: 'NC', acceptTerms: true } });
  expect(eligibility.statusCode).toBe(200);
  // The first deposit asks for the legal name, birthday and home address.
  expect((await app.inject({ method: 'PUT', url: '/me/profile', headers, payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } })).statusCode).toBe(200);
  expect((await app.inject({ method: 'PUT', url: '/me/address', headers, payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } })).statusCode).toBe(200);
  return token;
}

const auth = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, ...extra });

it('redacts credentials when request and response headers are logged', async () => {
  const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const logged = await buildApp({ ...appDeps, logger: true, logLevel: 'warn' });
  try {
    // Fastify normally omits headers. Include them here to exercise Pino's redaction.
    const log = logged.log.child({}, { serializers: { req: (r) => r, res: (r) => r } });
    const headers = {
      authorization: 'secret-bearer', cookie: 'secret-session', 'x-origin-secret': 'secret-origin',
      'x-ops-secret': 'secret-ops', 'x-job-secret': 'secret-job',
    };
    log.warn({ req: { headers: { ...headers, accept: 'application/json' } }, res: { headers: { 'set-cookie': 'secret-renewal' } } });
    const output = write.mock.calls.map(([line]) => String(line)).join('');
    expect(output).toContain('application/json');
    for (const value of [...Object.values(headers), 'secret-renewal']) expect(output).not.toContain(value);
  } finally {
    write.mockRestore();
    await logged.close();
  }
});

describe('API main flow', () => {
  it('auth -> deposit -> browse -> purchase -> sell', async () => {
    const token = await signIn();

    const me = await app.inject({ method: 'GET', url: '/me', headers: auth(token) });
    expect(me.json()).toMatchObject({ balanceCents: '0', user: { role: 'user', kycStatus: 'none' } });
    expect(me.json().fairness.serverSeedHash).toMatch(/^[0-9a-f]{64}$/);

    const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': 'dep-000001' }), payload: { amountCents: '10000' } });
    expect(dep.statusCode).toBe(200);
    expect(dep.json()).toMatchObject({ deposit: { status: 'succeeded', amountCents: '10000' }, checkoutUrl: null, balanceCents: '10000' });
    const depAgain = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': 'dep-000001' }), payload: { amountCents: '10000' } });
    expect(depAgain.json().balanceCents).toBe('10000');

    const cats = await app.inject({ method: 'GET', url: '/categories', headers: REGION });
    expect(cats.json().categories.map((c: { id: string; rippable: boolean }) => [c.id, c.rippable])).toEqual([
      ['fragrances', true],
      ['makeup', true],
      ['bags', false],
      ['wallets', true],
      ['tech', true],
      ['golf', true],
      ['lego', true],
      ['gold', false],
    ]);

    const list = await app.inject({ method: 'GET', url: '/packs', headers: REGION });
    const summary = list.json().packs.find((p: { id: string }) => p.id === packId);
    expect(summary).toMatchObject({ priceCents: '2500', status: 'active', poolSize: 6 });
    expect(summary.topItems).toHaveLength(3);
    expect(summary.topItems[0].fmvCents).toBe('9000');

    // Signed out, a pack page is open to anyone (browse first, sign up at Rip): the odds, no seed.
    const visitor = await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: REGION });
    expect(visitor.statusCode).toBe(200);
    expect(visitor.json().odds).toHaveLength(6);
    expect(visitor.json().volatilities).toHaveLength(3);
    expect(visitor.json().fairness).toBeNull();
    // The same pack by an upper-case id (the API's copy is keyed by the id as the database has it).
    const upper = await app.inject({ method: 'GET', url: `/packs/${packId.toUpperCase()}`, headers: REGION });
    expect(upper.statusCode).toBe(200);
    expect(upper.json()).toEqual(visitor.json());
    // No HEAD twin of the catalog: it built and serialized the whole page past the edge cache.
    for (const url of ['/packs', '/categories', `/packs/${packId}`]) {
      const head = await app.inject({ method: 'HEAD', url, headers: REGION });
      expect(head.statusCode, url).toBe(404);
    }
    // …and ripping it is not.
    const anonBuy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: { ...REGION, 'idempotency-key': 'buy-anon-0001' }, payload: {} });
    expect(anonBuy.statusCode).toBe(401);

    const detail = await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: auth(token) });
    expect(detail.json().odds).toHaveLength(6);
    // The page leads with the same bottles the shelf showed for this pack.
    expect(detail.json().topItems).toEqual(summary.topItems);
    expect(detail.json().odds[0]).toMatchObject({ rarity: 'epic', weight: 1, probabilityPpm: 166_666 });
    expect(detail.json().fairness.serverSeedHash).toBe(me.json().fairness.serverSeedHash);
    // Volatility: this pool only has Classic odds, so Steady and Wild aren't offered yet.
    expect(detail.json().volatilities.map((v: { id: string; available: boolean }) => [v.id, v.available])).toEqual([['steady', false], ['classic', true], ['wild', false]]);
    expect(detail.json().odds[0].probabilityPpmBy).toEqual({ steady: null, classic: 166_666, wild: null });
    const bogus = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': 'buy-vol-bogus' }), payload: { volatility: 'extreme' } });
    expect(bogus.statusCode).toBe(400);
    const unsolved = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': 'buy-vol-wild1' }), payload: { volatility: 'wild' } });
    expect(unsolved.statusCode).toBe(400);
    expect(unsolved.json().error.message).toMatch(/Wild odds/);
    // Every offered level carries an odds version; a purchase that sends a stale one is refused.
    const classic = detail.json().volatilities.find((v: { id: string }) => v.id === 'classic');
    expect(classic.oddsVersion).toMatch(/^[0-9a-f]{64}$/);
    expect(detail.json().volatilities.find((v: { id: string }) => v.id === 'wild').oddsVersion).toBeNull();
    expect(summary.volatilities.find((v: { id: string }) => v.id === 'classic').oddsVersion).toBe(classic.oddsVersion);
    const staleOdds = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': 'buy-odds-old' }), payload: { expectedPriceCents: '2500', expectedOddsVersion: 'f'.repeat(64) } });
    expect(staleOdds.statusCode).toBe(409);
    expect(staleOdds.json().error).toMatchObject({ code: 'ODDS_CHANGED', details: { oddsVersion: classic.oddsVersion } });
    const badOdds = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': 'buy-odds-bad' }), payload: { expectedOddsVersion: 'nope' } });
    expect(badOdds.statusCode).toBe(400);

    const buy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': 'buy-000001' }), payload: { expectedPriceCents: '2500', expectedOddsVersion: classic.oddsVersion } });
    expect(buy.statusCode).toBe(200);
    const { pull, balanceCents, replayed } = buy.json();
    expect(replayed).toBe(false);
    expect(pull.volatility).toBe('classic');
    expect(balanceCents).toBe('7500');
    expect(pull).toMatchObject({ status: 'revealed', packName: 'API Test Pack', priceCents: '2500', buyback: { available: true, bps: 10_000 } });
    expect(pull.fairness.poolSnapshot).toHaveLength(6);
    // Drawn with replacement: the proof names the pool's unit, the player owns a new unit of it.
    expect(pull.fairness.selectedItemId).toBe(pull.fairness.poolSnapshot[pull.fairness.selectedIndex].itemId);
    expect(pull.item.id).not.toBe(pull.fairness.selectedItemId);
    expect(detail.json().odds.map((o: { item: { id: string } }) => o.item.id)).toContain(pull.fairness.selectedItemId);
    expect(pull.item).toMatchObject({ categoryId: 'fragrances', subtitle: 'Eau de Parfum · 100 ml', badges: [] });
    expect(pull.item.facts.map((f: { label: string }) => f.label)).toEqual(['Brand', 'Fragrance', 'Concentration', 'Size', 'Family']);
    expect(pull.item.facts[0]).toEqual({ label: 'Brand', value: 'Test House' });
    expect(pull.createdAt).toBe('2026-11-06T15:00:00.000Z');

    const replay = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': 'buy-000001' }), payload: { expectedPriceCents: '2500', expectedOddsVersion: classic.oddsVersion } });
    expect(replay.json()).toMatchObject({ replayed: true, pull: { id: pull.id }, balanceCents: '7500' });
    // The pool keeps all six units.
    const after = await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: auth(token) });
    expect(after.json()).toMatchObject({ poolSize: 6, status: 'active' });

    // Past the 2-minute mark and the 15 s allowed for a slow answer to the tap.
    clock.now = new Date(clock.now.getTime() + 136_000);
    const stale = await app.inject({ method: 'POST', url: `/pulls/${pull.id}/sell`, headers: auth(token, { 'idempotency-key': 'sell-000001' }), payload: { expectedOfferCents: pull.buyback.offerCents } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('PRICE_CHANGED');
    const expected = ((BigInt(pull.fmvAtRevealCents) * 9000n) / 10000n).toString();
    expect(stale.json().error.details.offerCents).toBe(expected);

    const sell = await app.inject({ method: 'POST', url: `/pulls/${pull.id}/sell`, headers: auth(token, { 'idempotency-key': 'sell-000002' }), payload: { expectedOfferCents: expected } });
    expect(sell.statusCode).toBe(200);
    expect(sell.json()).toMatchObject({ soldForCents: expected, pull: { status: 'sold', buyback: { available: false } } });
    expect(sell.json().balanceCents).toBe((7500n + BigInt(expected)).toString());

    const wallet = await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) });
    expect(wallet.json().transactions.map((t: { kind: string }) => t.kind)).toEqual(['buyback', 'pack_purchase', 'deposit']);
  });

  it('fairness: the device seed is taken only for the committed hash, and no server seed leaks before a rotate', async () => {
    const token = await signIn();
    const post = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/fairness/client-seed', headers: auth(token), payload });
    const me = await app.inject({ method: 'GET', url: '/me', headers: auth(token) });
    const committed = me.json().fairness as { serverSeedHash: string; clientSeed: string; clientSeedSource: string };
    // A new pair starts on the server's stand-in seed, and says so.
    expect(committed.clientSeedSource).toBe('server');
    expect(me.body).not.toContain('serverSeed"');
    expect(me.body).not.toContain('serverSeedEnc');

    // A seed for some other commitment is refused and changes nothing.
    const stale = await post({ clientSeed: 'device-seed-1', serverSeedHash: 'a'.repeat(64), onlyIfServerPicked: true });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('INVALID_STATE');
    expect((await post({ clientSeed: 'device-seed-1', serverSeedHash: 'not-a-hash' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().fairness).toMatchObject({ clientSeed: committed.clientSeed, clientSeedSource: 'server' });

    const set = await post({ clientSeed: 'device-seed-1', serverSeedHash: committed.serverSeedHash, onlyIfServerPicked: true });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toEqual({ serverSeedHash: committed.serverSeedHash, clientSeed: 'device-seed-1', nextNonce: 0, clientSeedSource: 'device' });
    // A second device launching later does not replace it.
    const second = await post({ clientSeed: 'device-seed-2', serverSeedHash: committed.serverSeedHash, onlyIfServerPicked: true });
    expect(second.json()).toMatchObject({ clientSeed: 'device-seed-1', clientSeedSource: 'device' });
    // An app from before this sends only the seed: still accepted.
    expect((await post({ clientSeed: 'typed_by_hand' })).json()).toMatchObject({ clientSeed: 'typed_by_hand', clientSeedSource: 'device', serverSeedHash: committed.serverSeedHash });

    // Reset: the old seed is revealed, the new pair is sealed and back on a stand-in until the device answers its hash.
    const rotate = await app.inject({ method: 'POST', url: '/fairness/rotate', headers: auth(token) });
    const { revealed, next } = rotate.json();
    expect(revealed.serverSeedHash).toBe(committed.serverSeedHash);
    expect(createHash('sha256').update(revealed.serverSeed, 'utf8').digest('hex')).toBe(committed.serverSeedHash);
    expect(next.clientSeedSource).toBe('server');
    expect(next.serverSeedHash).not.toBe(committed.serverSeedHash);
    expect(Object.keys(next).sort()).toEqual(['clientSeed', 'clientSeedSource', 'nextNonce', 'serverSeedHash']);
    expect((await post({ clientSeed: 'device-seed-3', serverSeedHash: committed.serverSeedHash, onlyIfServerPicked: true })).statusCode).toBe(409);
    const reset = await post({ clientSeed: 'device-seed-3', serverSeedHash: next.serverSeedHash, onlyIfServerPicked: true });
    expect(reset.json()).toEqual({ serverSeedHash: next.serverSeedHash, clientSeed: 'device-seed-3', nextNonce: 0, clientSeedSource: 'device' });
    expect(reset.body).not.toContain('serverSeed"');
  });

  it('money asked for on another account\'s page is refused before anything happens; a page that says no account still works', async () => {
    const [a, b] = [await signIn(), await signIn()];
    const idOf = async (token: string): Promise<string> => (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
    const [aId, bId] = [await idOf(a), await idOf(b)];
    const post = (url: string, key: string, payload: object) => app.inject({ method: 'POST', url, headers: auth(b, { 'idempotency-key': key }), payload });
    const balance = async () => (await app.inject({ method: 'GET', url: '/wallet', headers: auth(b) })).json().balanceCents;

    const refusedDeposit = await post('/wallet/deposit', 'other-dep-01', { amountCents: '5000', userId: aId });
    expect(refusedDeposit.statusCode).toBe(409);
    expect(refusedDeposit.json().error).toMatchObject({ code: 'INVALID_STATE', details: { accountChanged: true } });
    expect(await balance()).toBe('0');
    expect((await post('/wallet/deposit', 'other-dep-02', { amountCents: '5000', userId: bId })).json().balanceCents).toBe('5000');
    expect((await post('/wallet/deposit', 'other-dep-03', { amountCents: '5000' })).json().balanceCents).toBe('10000');

    const refused = await post(`/packs/${packId}/purchase`, 'other-buy-01', { userId: aId });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toMatchObject({ code: 'INVALID_STATE', message: 'Another account is signed in now. Sign back in and check your collection.', details: { accountChanged: true } });
    const pulls = async () => (await app.inject({ method: 'GET', url: '/pulls', headers: auth(b) })).json();
    expect(await pulls()).toEqual({ userId: bId, pulls: [] });
    expect((await post(`/packs/${packId}/purchase`, 'other-buy-02', { userId: bId })).statusCode).toBe(200);
    expect((await post(`/packs/${packId}/purchase`, 'other-buy-03', {})).statusCode).toBe(200);
    expect((await pulls()).pulls).toHaveLength(2);
  });

  it('every write made on another account\'s page is refused before it stores anything; one that says no account, or its own, is not', async () => {
    const [a, b] = [await signIn(), await signIn()];
    const me = async (token: string) => (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json();
    const [aId, bId] = [(await me(a)).user.id as string, (await me(b)).user.id as string];
    const id = '6f1c2c0e-58f5-4f0b-9d3a-1d2f3e4a5b6c';
    const writes: ['POST' | 'PUT' | 'DELETE', string, object][] = [
      ['PUT', '/me/address', { line1: '9 Other St', city: 'Durham', region: 'NC', postalCode: '27701' }],
      ['PUT', '/me/profile', { legalFirstName: 'Other', legalLastName: 'Person', dateOfBirth: '1990-04-12' }],
      ['PUT', '/me/eligibility', { region: 'SC', acceptTerms: true }],
      ['PUT', '/me/username', { username: 'other.person' }],
      ['PUT', '/me/collection/visibility', { public: true }],
      ['PUT', '/me/wants', { add: ['other'] }],
      ['PUT', '/me/payout-account/bank', { routingNumber: '021000021', accountNumber: '000123456789', accountType: 'checking' }],
      ['PUT', '/me/payout-account/plaid', { publicToken: 'public-production-11111111' }],
      ['POST', '/me/payout-account/plaid/token', {}],
      ['POST', '/me/payout-account/link', {}],
      ['POST', '/me/identity/session', {}],
      ['POST', '/me/terms', {}],
      ['POST', '/me/onboarding/complete', {}],
      ['POST', '/fairness/client-seed', { clientSeed: 'other-seed' }],
      ['POST', '/fairness/rotate', {}],
      ['POST', '/users/someone/report', { reason: 'spam' }],
      ['POST', `/pulls/${id}/sell`, {}],
      ['POST', `/pulls/${id}/vault`, {}],
      ['POST', `/pulls/${id}/ship`, {}],
      ['POST', '/wallet/deposit/quote', { amountCents: '5000' }],
      ['POST', `/wallet/deposits/${id}/apple-pay`, { quoteId: 'q', confirmationToken: 't' }],
      ['DELETE', '/me', { expectedBalanceCents: '0', expectedItems: 0 }],
    ];
    const before = [await me(b), (await app.inject({ method: 'GET', url: '/me/wants', headers: auth(b) })).json()];
    for (const [method, url, body] of writes) {
      const res = await app.inject({ method, url, headers: auth(b), payload: { ...body, userId: aId } });
      expect(res.statusCode, `${method} ${url}`).toBe(409);
      expect(res.json().error, `${method} ${url}`).toEqual({ code: 'INVALID_STATE', message: 'Another account is signed in now. Sign back in to carry on.', details: { accountChanged: true } });
    }
    expect([await me(b), (await app.inject({ method: 'GET', url: '/me/wants', headers: auth(b) })).json()]).toEqual(before);

    // An older page or the iPhone app says nothing; the web app says its own.
    const save = async (line1: string, who: object) => (await app.inject({ method: 'PUT', url: '/me/address', headers: auth(b), payload: { line1, city: 'Durham', region: 'NC', postalCode: '27701', ...who } })).json().user.address.line1;
    expect(await save('1 Main St', {})).toBe('1 Main St');
    expect(await save('2 Main St', { userId: bId })).toBe('2 Main St');
    // Signed out, it is still "sign in", not "someone else".
    expect((await app.inject({ method: 'PUT', url: '/me/username', payload: { username: 'nobody', userId: aId } })).statusCode).toBe(401);
  });

  it('fairness: concurrent first purchases from an app that sends no seed claim nonces 0..n-1 on one pair', async () => {
    const token = await signIn();
    await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': 'dep-first-race' }), payload: { amountCents: '10000' } });
    const buy = (key: string) => app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': key }), payload: {} });
    // No /me first: the purchases create the pair. One key is sent twice.
    const res = await Promise.all([buy('first-race-1'), buy('first-race-2'), buy('first-race-3'), buy('first-race-3')]);
    expect(res.map((r) => r.statusCode)).toEqual([200, 200, 200, 200]);
    expect(res[2]!.json().pull.id).toBe(res[3]!.json().pull.id);
    const proofs = res.slice(0, 3).map((r) => r.json().pull.fairness as { nonce: number; serverSeedHash: string; serverSeed: string | null });
    expect(proofs.map((f) => f.nonce).sort()).toEqual([0, 1, 2]);
    expect(new Set(proofs.map((f) => f.serverSeedHash)).size).toBe(1);
    for (const f of proofs) expect(f.serverSeed).toBeNull();
    const me = await app.inject({ method: 'GET', url: '/me', headers: auth(token) });
    expect(me.json().fairness).toMatchObject({ serverSeedHash: proofs[0]!.serverSeedHash, nextNonce: 3, clientSeedSource: 'server' });
  });

  it('vault, pull history and seed rotation reveal', async () => {
    const token = await signIn();
    await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': 'dep-vault-1' }), payload: { amountCents: '5000' } });
    const buy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': 'buy-vault-1' }), payload: {} });
    const pullId = buy.json().pull.id;

    const vaulted = await app.inject({ method: 'POST', url: `/pulls/${pullId}/vault`, headers: { ...auth(token), 'content-type': 'application/json' } });
    expect(vaulted.statusCode).toBe(200);
    expect(vaulted.json().pull.status).toBe('vaulted');

    const vault = await app.inject({ method: 'GET', url: '/vault', headers: auth(token) });
    expect(vault.json().items.map((p: { id: string }) => p.id)).toEqual([pullId]);
    expect(vault.json().totalValueCents).toBe(vault.json().items[0].item.fmvCents);

    const seed = await app.inject({ method: 'POST', url: '/fairness/client-seed', headers: auth(token), payload: { clientSeed: 'abc_123' } });
    expect(seed.json()).toMatchObject({ clientSeed: 'abc_123', nextNonce: 1 });

    const rotate = await app.inject({ method: 'POST', url: '/fairness/rotate', headers: auth(token) });
    expect(rotate.statusCode).toBe(200);
    expect(rotate.json().revealed.noncesUsed).toBe(1);

    const pulls = await app.inject({ method: 'GET', url: '/pulls?limit=10', headers: auth(token) });
    expect(pulls.json().pulls[0].fairness.serverSeed).toBe(rotate.json().revealed.serverSeed);

    // Lists leave the pool snapshot out unless asked; a single pull always has it.
    expect(pulls.json().pulls[0].fairness.poolSnapshot).toBeUndefined();
    const poolSize = pulls.json().pulls[0].fairness.poolSize as number;
    expect(poolSize).toBeGreaterThan(0);
    expect(vault.json().items[0].fairness.poolSnapshot).toBeUndefined();
    const withPool = await app.inject({ method: 'GET', url: '/pulls?limit=10&include=pool', headers: auth(token) });
    expect(withPool.json().pulls[0].fairness.poolSnapshot).toHaveLength(poolSize);
    const vaultWithPool = await app.inject({ method: 'GET', url: '/vault?include=pool', headers: auth(token) });
    expect(vaultWithPool.json().items[0].fairness.poolSnapshot).toHaveLength(poolSize);
    const one = await app.inject({ method: 'GET', url: `/pulls/${pullId}`, headers: auth(token) });
    expect(one.json().fairness.poolSnapshot).toHaveLength(poolSize);
    expect(one.json().item).toHaveProperty('imageCredit', null);
  });
});

describe('Whose catalog is the shared one (GET /me catalogShared)', () => {
  // The web app asks for the catalog without its cookie when this is true, and gets the edge's
  // signed-out copy: it must be false for anyone whose catalog differs from that copy.
  const catalogOf = async (token: string) => {
    const headers = auth(token);
    const [packs, cats] = await Promise.all([
      app.inject({ method: 'GET', url: '/packs', headers }),
      app.inject({ method: 'GET', url: '/categories', headers }),
    ]);
    return { packs: packs.json().packs, features: packs.json().features, categories: cats.json().categories };
  };
  const signedOut = async () => {
    const [packs, cats] = await Promise.all([
      app.inject({ method: 'GET', url: '/packs', headers: REGION }),
      app.inject({ method: 'GET', url: '/categories', headers: REGION }),
    ]);
    return { packs: packs.json().packs, features: packs.json().features, categories: cats.json().categories };
  };

  it('is true for a player, whose catalog is the signed-out one', async () => {
    const token = await signIn();
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().catalogShared).toBe(true);
    expect(await catalogOf(token)).toEqual(await signedOut());
  });

  it('is false for an admin and for anyone with a flag of their own (a demo account, a tester)', async () => {
    const admin = await signIn();
    const adminId = (await app.inject({ method: 'GET', url: '/me', headers: auth(admin) })).json().user.id as string;
    await handle.db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, adminId));
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(admin) })).json().catalogShared).toBe(false);

    const tester = await signIn();
    const testerId = (await app.inject({ method: 'GET', url: '/me', headers: auth(tester) })).json().user.id as string;
    await handle.db.insert(schema.featureFlagUsers).values({ flag: 'demo_account', userId: testerId, enabled: true });
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(tester) })).json().catalogShared).toBe(false);
    // And theirs really does differ: a demo account may rip every category.
    expect(await catalogOf(tester)).not.toEqual(await signedOut());
  });
});

describe('A signed-in shelf through the edge (launch plan R2), with the real API behind the Worker’s own cache code', () => {
  /** The Worker's catalog branch (deploy/src/index.ts), one cache slot per key, this API as origin. */
  function edge() {
    const copies = new Map<string, Response>();
    const gate = new RefreshGate();
    const inFlight = new InFlight<EdgeAnswer>();
    const calls = { api: 0 };
    const ask = async (path: string, headers: Headers) => {
      calls.api++;
      const res = await app.inject({ method: 'GET', url: path, headers: Object.fromEntries(headers) });
      return new Response(res.body, { status: res.statusCode, headers: Object.entries(res.headers).map(([k, v]) => [k, String(v)] as [string, string]) });
    };
    const get = (path: string, headers: Record<string, string>) => {
      const h = new Headers({ ...REGION, ...headers });
      const key = edgeCatalogKey('GET', new URL(`https://api.test${path}`), h, undefined, true);
      if (!key) return ask(path, h);
      return serveCatalog(
        { key, match: async () => copies.get(key)?.clone(), put: async (c) => void copies.set(key, c), ask: () => ask(path, sharedAskHeaders(h, true)), waitUntil: () => undefined, busy: () => new Response(null, { status: 503 }), now: Date.now },
        gate,
        inFlight,
      );
    };
    return { get, calls, copies };
  }

  it('a player reads the shelf without credentials, as the web does once /me says catalogShared, and gets the edge’s copy: HIT, the same catalog they get signed in', async () => {
    const token = await signIn();
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().catalogShared).toBe(true);
    const own = (await app.inject({ method: 'GET', url: '/packs', headers: auth(token) })).json();
    const e = edge();
    expect((await e.get('/packs', {})).headers.get('x-edge-cache')).toBe('MISS');
    const shelf = await e.get('/packs', {});
    expect(shelf.headers.get('x-edge-cache')).toBe('HIT');
    expect(e.calls.api).toBe(1);
    expect(await shelf.json()).toEqual(own);
  });

  it('a read that carries a session (a demo account, an admin, anyone before /me answers) is never the copy and never becomes it', async () => {
    const tester = await signIn();
    const testerId = (await app.inject({ method: 'GET', url: '/me', headers: auth(tester) })).json().user.id as string;
    await handle.db.insert(schema.featureFlagUsers).values({ flag: 'demo_account', userId: testerId, enabled: true });
    const e = edge();
    for (const creds of [{ authorization: `Bearer ${tester}` }, { cookie: `rip_session=${tester}` }] as Array<Record<string, string>>) {
      for (let i = 0; i < 2; i++) {
        const res = await e.get('/packs', creds);
        expect([res.status, res.headers.get('x-edge-cache'), res.headers.get('cache-control')]).toEqual([200, null, 'no-store']);
      }
    }
    expect(e.calls.api).toBe(4);
    expect(e.copies.size).toBe(0);
    // And the copy made for everyone else is not the demo account's catalog.
    const demo = (await app.inject({ method: 'GET', url: '/packs', headers: auth(tester) })).json();
    await e.get('/packs', {});
    const shared = await (await e.get('/packs', {})).json();
    expect(shared).not.toEqual(demo);
    expect((await e.get('/packs', { authorization: `Bearer ${tester}` })).headers.get('x-edge-cache')).toBeNull();
  });
});

describe('A purchase refused because the pack moved', () => {
  it('drops the cached pack, so going back to it shows it as it is now', async () => {
    const token = await signIn();
    await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': 'dep-moved-0001' }), payload: { amountCents: '50000' } });
    // Production keeps the catalog in memory (catalogCacheMs): a reprice isn't seen until it expires.
    ctx.catalogCacheMs = 60_000;
    const [before] = await handle.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    try {
      const seen = (await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: auth(token) })).json();
      await handle.db.update(schema.packs).set({ priceCents: before!.priceCents + 100n }).where(eq(schema.packs.id, packId));
      // Still the cached copy...
      expect((await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: auth(token) })).json().priceCents).toBe(seen.priceCents);
      const buy = await app.inject({
        method: 'POST',
        url: `/packs/${packId}/purchase`,
        headers: auth(token, { 'idempotency-key': 'buy-moved-0001' }),
        payload: { expectedPriceCents: seen.priceCents },
      });
      expect(buy.json().error.code).toBe('PRICE_CHANGED');
      // ...until the refusal: then the page and the shelf show the new price.
      const now = (before!.priceCents + 100n).toString();
      expect((await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: auth(token) })).json().priceCents).toBe(now);
      const shelf = (await app.inject({ method: 'GET', url: '/packs', headers: auth(token) })).json().packs as { id: string; priceCents: string }[];
      expect(shelf.find((p) => p.id === packId)!.priceCents).toBe(now);
    } finally {
      await handle.db.update(schema.packs).set({ priceCents: before!.priceCents }).where(eq(schema.packs.id, packId));
      ctx.catalogCacheMs = undefined;
    }
  });

  it('refuses an item value that changed under the same odds, charges nothing, and still serves an app that sends no versions', async () => {
    const token = await signIn();
    await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': 'dep-offer-0001' }), payload: { amountCents: '50000' } });
    const userId = (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id as string;
    const balance = async () => (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().balanceCents as string;
    const pulls = async () => (await handle.db.select().from(schema.pulls).where(eq(schema.pulls.userId, userId))).length;
    const nonces = async () => (await handle.db.select().from(schema.fairnessSeeds).where(eq(schema.fairnessSeeds.userId, userId))).reduce((n, s) => n + s.nextNonce, 0);
    const classicOf = (detail: { volatilities: { id: string; oddsVersion: string; offerVersion: string }[] }) => detail.volatilities.find((v) => v.id === 'classic')!;
    const buyWith = (key: string, payload: Record<string, string>) =>
      app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': key }), payload });

    // Start from the pack as it is, not a copy an earlier test left cached.
    forgetCatalog(ctx, packId);
    ctx.catalogCacheMs = 60_000;
    const [entry] = await handle.db.select().from(schema.poolEntries).where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.status, 'active')));
    const [item] = await handle.db.select().from(schema.items).where(eq(schema.items.id, entry!.itemId));
    try {
      const seen = (await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: auth(token) })).json();
      const shown = classicOf(seen);
      expect(shown.offerVersion).toMatch(/^[0-9a-f]{64}$/);
      expect(shown.offerVersion).not.toBe(shown.oddsVersion);
      const shelf = (await app.inject({ method: 'GET', url: '/packs', headers: auth(token) })).json().packs as { id: string; volatilities: { id: string; oddsVersion: string; offerVersion: string }[] }[];
      expect(classicOf(shelf.find((p) => p.id === packId)!).offerVersion).toBe(shown.offerVersion);
      const before = { balance: await balance(), pulls: await pulls(), nonces: await nonces() };

      // One item is now shown at a different value; no weight moved.
      await handle.db.update(schema.items).set({ fmvOverrideCents: item!.fmvCents! + 1n, fmvOverrideReason: 'test', fmvOverrideAt: new Date() }).where(eq(schema.items.id, item!.id));
      const sent = { expectedPriceCents: seen.priceCents as string, expectedOddsVersion: shown.oddsVersion, expectedOfferVersion: shown.offerVersion };
      const stale = await buyWith('buy-offer-0001', sent);
      expect(stale.statusCode).toBe(409);
      expect(stale.json().error).toMatchObject({ code: 'ODDS_CHANGED', details: { oddsVersion: shown.oddsVersion } });
      // The same request again is refused again, and nothing was charged, claimed or created.
      expect((await buyWith('buy-offer-0001', sent)).statusCode).toBe(409);
      expect({ balance: await balance(), pulls: await pulls(), nonces: await nonces() }).toEqual(before);
      expect((await buyWith('buy-offer-bad1', { expectedOfferVersion: 'nope' })).statusCode).toBe(400);

      // The refusal dropped the cached pack: going back shows the offer as it is now, and that buys.
      const fresh = classicOf((await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: auth(token) })).json());
      expect(fresh.oddsVersion).toBe(shown.oddsVersion);
      expect(fresh.offerVersion).toBe(stale.json().error.details.offerVersion);
      expect(fresh.offerVersion).not.toBe(shown.offerVersion);
      const ok = await buyWith('buy-offer-0001', { ...sent, expectedOfferVersion: fresh.offerVersion });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().replayed).toBe(false);
      const replay = await buyWith('buy-offer-0001', { ...sent, expectedOfferVersion: fresh.offerVersion });
      expect(replay.json()).toMatchObject({ replayed: true, pull: { id: ok.json().pull.id } });
      expect({ pulls: await pulls(), nonces: await nonces() }).toEqual({ pulls: before.pulls + 1, nonces: before.nonces + 1 });

      // An older app: no price, no versions. It buys.
      const legacy = await buyWith('buy-offer-0002', {});
      expect(legacy.statusCode).toBe(200);
      expect(await pulls()).toBe(before.pulls + 2);
      expect(BigInt(await balance())).toBe(BigInt(before.balance) - 2n * BigInt(seen.priceCents as string));
    } finally {
      await handle.db.update(schema.items).set({ fmvOverrideCents: item!.fmvOverrideCents, fmvOverrideReason: item!.fmvOverrideReason, fmvOverrideAt: item!.fmvOverrideAt }).where(eq(schema.items.id, item!.id));
      ctx.catalogCacheMs = undefined;
    }
  });
});

describe('Public collections', () => {
  it('shows a public collection by username, hides private ones, and never sends cost', async () => {
    const owner = await signIn();
    const viewer = await signIn();
    await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(owner, { 'idempotency-key': 'dep-pub-0001' }), payload: { amountCents: '10000' } });
    const buy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(owner, { 'idempotency-key': 'buy-pub-0001' }), payload: {} });
    const pull = buy.json().pull;
    await app.inject({ method: 'POST', url: `/pulls/${pull.id}/vault`, headers: auth(owner) });

    const name = `Owner_${randomUUID().slice(0, 8)}`;
    const set = await app.inject({ method: 'PUT', url: '/me/username', headers: auth(owner), payload: { username: name } });
    expect(set.statusCode).toBe(200);
    expect(set.json().user).toMatchObject({ username: name.toLowerCase(), collectionPublic: false });

    const view = (who: string, username: string) => app.inject({ method: 'GET', url: `/users/${encodeURIComponent(username)}/collection`, headers: auth(who) });
    expect((await view(viewer, name)).statusCode).toBe(404); // private by default
    expect((await view(viewer, 'nobody_here')).statusCode).toBe(404); // looks the same as unknown
    expect((await app.inject({ method: 'GET', url: `/users/${name}/collection`, headers: REGION })).statusCode).toBe(404); // signed out: still private

    const pub = await app.inject({ method: 'PUT', url: '/me/collection/visibility', headers: auth(owner), payload: { public: true } });
    expect(pub.json().user.collectionPublic).toBe(true);
    const seen = await view(viewer, `@${name.toUpperCase()}`);
    expect(seen.statusCode).toBe(200);
    expect(seen.json()).toMatchObject({ username: name.toLowerCase(), totalValueCents: pull.item.fmvCents });
    expect(seen.json().items).toEqual([{ id: pull.id, item: pull.item, rarity: pull.rarity, packName: 'API Test Pack' }]);
    // A shared link works signed out once it's public.
    expect((await app.inject({ method: 'GET', url: `/users/${name}/collection`, headers: REGION })).json()).toMatchObject({ username: name.toLowerCase() });

    // A category the viewer can't see stays out of it, its value too.
    const flag = `category:${pull.item.categoryId}`;
    await handle.db.insert(schema.featureFlags).values({ flag, region: '*', enabled: false });
    for (const headers of [auth(viewer), REGION]) {
      const hidden = await app.inject({ method: 'GET', url: `/users/${name}/collection`, headers });
      expect(hidden.json()).toMatchObject({ username: name.toLowerCase(), items: [], totalValueCents: '0' });
      expect(hidden.body).not.toContain('API Test Pack');
    }
    await handle.db.delete(schema.featureFlags).where(eq(schema.featureFlags.flag, flag));

    // What we paid for a bottle stays on the server, everywhere the app reads items.
    const detail = await app.inject({ method: 'GET', url: `/packs/${packId}`, headers: auth(viewer) });
    for (const body of [seen.body, detail.body, buy.body]) expect(body.toLowerCase()).not.toMatch(/cost/);

    const report = await app.inject({ method: 'POST', url: `/users/${name}/report`, headers: auth(viewer), payload: { reason: 'offensive_username' } });
    expect(report.json()).toEqual({ ok: true });
    const [logged] = await handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'user.reported'));
    expect(logged).toMatchObject({ entityType: 'user', after: { username: name.toLowerCase(), reason: 'offensive_username' } });
    expect((await app.inject({ method: 'POST', url: `/users/${name}/report`, headers: auth(owner), payload: { reason: 'spam' } })).statusCode).toBe(409);

    await app.inject({ method: 'PUT', url: '/me/collection/visibility', headers: auth(owner), payload: { public: false } });
    expect((await view(viewer, name)).statusCode).toBe(404);
  });

  it('a link already shared stops working the moment its owner goes private, is blocked or closes the account: no copy of it is kept', async () => {
    const adminEmail = `${randomUUID()}@test.local`;
    await handle.db.insert(schema.users).values({ email: adminEmail, role: 'admin' });
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, adminEmail);
    const viewer = await signIn();
    const ways: Record<string, (owner: string, name: string) => Promise<unknown>> = {
      private: (owner) => app.inject({ method: 'PUT', url: '/me/collection/visibility', headers: auth(owner), payload: { public: false } }),
      blocked: (_owner, name) => ops['user:block']!([name, 'test']),
      closed: (owner) => app.inject({ method: 'DELETE', url: '/me', headers: auth(owner) }),
    };
    for (const [how, hide] of Object.entries(ways)) {
      const owner = await signIn();
      const name = `link_${randomUUID().slice(0, 8)}`;
      await app.inject({ method: 'PUT', url: '/me/username', headers: auth(owner), payload: { username: name } });
      await app.inject({ method: 'PUT', url: '/me/collection/visibility', headers: auth(owner), payload: { public: true } });
      const url = `/users/${name}/collection`;
      // Signed out, as most people a link is sent to are, and signed in.
      const visitors = [{ ...REGION }, auth(viewer)];
      for (const headers of visitors) {
        const seen = await app.inject({ method: 'GET', url, headers });
        expect([seen.statusCode, seen.headers['cache-control']], how).toEqual([200, 'no-store']);
      }
      // The Worker in front keeps no copy of it either, for anyone.
      expect(edgeCatalogKey('GET', new URL(url, 'https://api.example.com'), new Headers(), { country: 'US', regionCode: 'NC' })).toBeNull();
      await hide(owner, name);
      for (const headers of visitors) {
        const after = await app.inject({ method: 'GET', url, headers });
        expect([after.statusCode, after.headers['cache-control']], how).toEqual([404, 'no-store']);
        expect(after.body, how).not.toContain(name);
      }
    }
  });
});

describe('A username ops took away', () => {
  it('can’t be taken back by the same player, until ops give it back', async () => {
    const token = await signIn();
    const adminEmail = `${randomUUID()}@test.local`;
    await handle.db.insert(schema.users).values({ email: adminEmail, role: 'admin' });
    const name = `taken_${randomUUID().slice(0, 8)}`;
    const choose = async (username: string) => (await app.inject({ method: 'PUT', url: '/me/username', headers: auth(token), payload: { username } })).statusCode;
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, adminEmail);
    expect(await choose(name)).toBe(200);
    await ops['user:clear-username']!([name]);
    expect(await choose(name.toUpperCase())).toBe(422);
    const next = `next_${name.slice(6)}`;
    expect(await choose(next)).toBe(200);
    // An appeal that was right: ops put it back, and saving it again is fine.
    await ops['user:rename']!([next, name]);
    expect(await choose(name)).toBe(200);
    // A rename takes the name away just the same.
    await ops['user:rename']!([name, next]);
    expect(await choose(name)).toBe(422);
  });

  it('is given back on appeal to a player who has no name since: by email, as they write in, and still private', async () => {
    const email = `${randomUUID()}@test.local`;
    const token = await signIn(email);
    const adminEmail = `${randomUUID()}@test.local`;
    await handle.db.insert(schema.users).values({ email: adminEmail, role: 'admin' });
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, adminEmail);
    const name = `appeal_${randomUUID().slice(0, 8)}`;
    await app.inject({ method: 'PUT', url: '/me/username', headers: auth(token), payload: { username: name } });
    await app.inject({ method: 'PUT', url: '/me/collection/visibility', headers: auth(token), payload: { public: true } });
    const me = async () => (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user;
    await ops['user:clear-username']!([name]);
    expect(await me()).toMatchObject({ username: null, collectionPublic: false });
    await ops['user:rename']!([email, name]);
    expect(await me()).toMatchObject({ username: name, collectionPublic: false });
  });

  /** Runs `during` while this player's row is held by `first`, then lets it commit. */
  async function whileHeld(userId: string, first: (tx: Parameters<Parameters<typeof inTransaction>[1]>[0]) => Promise<unknown>, during: () => Promise<unknown>) {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    let ready = () => {};
    const isReady = new Promise<void>((r) => (ready = r));
    const holding = inTransaction(handle.db, async (tx) => {
      await tx.select().from(schema.users).where(eq(schema.users.id, userId)).for('update');
      await first(tx);
      ready();
      await held;
    });
    await isReady;
    const result = during().then(
      (value) => ({ value }),
      (error: Error) => ({ error }),
    );
    await new Promise((r) => setTimeout(r, 300));
    release();
    await holding;
    return result;
  }

  it('ops touch nothing when the player moved to another name first; a closed account gets no name', async () => {
    const token = await signIn();
    const adminEmail = `${randomUUID()}@test.local`;
    await handle.db.insert(schema.users).values({ email: adminEmail, role: 'admin' });
    const old = `old_${randomUUID().slice(0, 8)}`;
    const next = `new_${old.slice(4)}`;
    const choose = async (username: string) => (await app.inject({ method: 'PUT', url: '/me/username', headers: auth(token), payload: { username } })).statusCode;
    expect(await choose(old)).toBe(200);
    const row = async () => (await handle.db.select().from(schema.users).where(eq(schema.users.id, id)))[0]!;
    const [{ id }] = (await handle.db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.username, old))) as [{ id: string }];
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, adminEmail);
    const commands = [() => ops['user:clear-username']!([old]), () => ops['user:rename']!([old, `ops_${old.slice(4)}`])];
    for (const command of commands) {
      const out = await whileHeld(id, (tx) => tx.update(schema.users).set({ username: next }).where(eq(schema.users.id, id)), command);
      expect((out as { error?: Error }).error?.message).toContain(`just became @${next}`);
      expect((await row()).username).toBe(next);
      expect(await choose(old)).toBe(200);
    }
    const closed = await whileHeld(id, (tx) => tx.update(schema.users).set({ username: null, deletedAt: new Date() }).where(eq(schema.users.id, id)), () => choose(old));
    expect(closed).toEqual({ value: 404 });
    expect((await row()).username).toBeNull();
  });

  it('can’t be taken back while ops are still renaming', async () => {
    const token = await signIn();
    const adminEmail = `${randomUUID()}@test.local`;
    await handle.db.insert(schema.users).values({ email: adminEmail, role: 'admin' });
    const name = `held_${randomUUID().slice(0, 8)}`;
    const choose = async () => (await app.inject({ method: 'PUT', url: '/me/username', headers: auth(token), payload: { username: name } })).statusCode;
    expect(await choose()).toBe(200);
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, adminEmail);
    // The removal's record is held back, as if the database were slow: the name must not be free, or still theirs, meanwhile.
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    let locked = () => {};
    const isLocked = new Promise<void>((r) => (locked = r));
    const holding = inTransaction(handle.db, async (tx) => {
      await tx.execute(sql`lock table audit_log in share mode`);
      locked();
      await held;
    });
    await isLocked;
    const renaming = ops['user:rename']!([name, `moved_${name.slice(5)}`]);
    await new Promise((r) => setTimeout(r, 300));
    const again = choose();
    await new Promise((r) => setTimeout(r, 300));
    release();
    await holding;
    await renaming;
    expect(await again).toBe(422);
  });
});

describe('API errors and guards', () => {
  it('uses the error envelope and status codes from the contract', async () => {
    const token = await signIn();
    const noAuth = await app.inject({ method: 'GET', url: '/me' });
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.json()).toEqual({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue', details: {} } });

    const noKey = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token), payload: {} });
    expect(noKey.statusCode).toBe(400);
    expect(noKey.json().error.code).toBe('VALIDATION');

    const broke = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': 'buy-broke-1' }), payload: {} });
    expect(broke.statusCode).toBe(402);
    expect(broke.json().error.code).toBe('INSUFFICIENT_FUNDS');

    const badMoney = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': 'dep-bad-01' }), payload: { amountCents: 10.5 } });
    expect(badMoney.statusCode).toBe(400);
    expect(badMoney.json().error.code).toBe('VALIDATION');

    const missing = await app.inject({ method: 'GET', url: `/pulls/${randomUUID()}`, headers: auth(token) });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');

    const unknownRoute = await app.inject({ method: 'GET', url: '/nope' });
    expect(unknownRoute.json().error.code).toBe('NOT_FOUND');
  });

  it('blocks Washington and requires a location for purchases', async () => {
    const token = await signIn();
    await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': 'dep-wa-001' }), payload: { amountCents: '5000' } });
    const wa = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: { authorization: `Bearer ${token}`, 'x-dev-region': 'US-WA', 'idempotency-key': 'buy-wa-001' }, payload: {} });
    expect(wa.statusCode).toBe(451);
    expect(wa.json().error.code).toBe('REGION_BLOCKED');
    const none = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'buy-none-01' }, payload: {} });
    expect(none.json().error.code).toBe('REGION_UNKNOWN');

    const signupWa = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email: 'wa@test.local', password: PASSWORD }, headers: { 'x-dev-region': 'US-WA' } });
    const verifyWa = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email: 'wa@test.local', code: signupWa.json().devCode }, headers: { 'x-dev-region': 'US-WA' } });
    expect(verifyWa.json().error.code).toBe('REGION_BLOCKED');
  });

  it('rejects wrong login codes and rate-limits code requests', async () => {
    const email = `${randomUUID()}@test.local`;
    await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD } });
    const wrong = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: '000000' } });
    expect(wrong.statusCode).toBe(401);
    for (let i = 0; i < 4; i++) await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD } });
    // A sixth in the window is answered like the rest (so it says nothing about the email) and issues no code.
    const limited = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD } });
    expect(limited.statusCode).toBe(200);
    expect(limited.json().devCode).toBeUndefined();
    expect(await handle.db.select().from(schema.emailLoginCodes).where(eq(schema.emailLoginCodes.email, email))).toHaveLength(5);
  });

  it('logout revokes the token', async () => {
    const token = await signIn();
    await app.inject({ method: 'POST', url: '/auth/logout', headers: auth(token) });
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).statusCode).toBe(401);
  });
});

describe('Deleting an account with money and bottles in it', () => {
  it('gives up the balance and returns vaulted bottles to inventory, keeping the books balanced', async () => {
    const token = await signIn();
    const h = (key: string) => auth(token, { 'idempotency-key': key });
    const me = (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json();

    await app.inject({ method: 'POST', url: '/wallet/deposit', headers: h(`del-dep-${randomUUID()}`), payload: { amountCents: '10000' } });
    const buy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: h(`del-buy-${randomUUID()}`), payload: {} });
    expect(buy.statusCode).toBe(200);
    const pull = buy.json().pull;
    expect((await app.inject({ method: 'POST', url: `/pulls/${pull.id}/vault`, headers: auth(token) })).statusCode).toBe(200);

    // The dialog shows what will be given up; the delete sends it back.
    const preview = (await app.inject({ method: 'GET', url: '/me/deletion', headers: auth(token) })).json();
    expect(preview).toMatchObject({ balanceCents: '7500', items: 1, shippingItems: 0, pendingWithdrawals: [], withdrawalsEnabled: false, ripFirstCents: '7500' });
    // The $75 left is added funds that still buy a pack: they go on rips first (Akash, 2026-12-16).
    const unspent = await app.inject({ method: 'DELETE', url: '/me', headers: auth(token), payload: { expectedBalanceCents: '7500', expectedItems: 1 } });
    expect(unspent.json().error).toMatchObject({ code: 'RIP_FIRST', details: { ripFirstCents: '7500' } });
    // Played through (say, sell-backs), it's balance like any other, and deleting gives it up.
    await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, me.user.id));
    // An app that doesn't say what it showed only deletes an empty account; a stale amount is refused.
    const bare = await app.inject({ method: 'DELETE', url: '/me', headers: auth(token) });
    expect(bare.statusCode).toBe(409);
    expect(bare.json().error).toMatchObject({ code: 'BALANCE_CHANGED', details: { balanceCents: '7500', items: 1 } });
    const stale = await app.inject({ method: 'DELETE', url: '/me', headers: auth(token), payload: { expectedBalanceCents: '7400', expectedItems: 1 } });
    expect(stale.json().error.code).toBe('BALANCE_CHANGED');

    const revenueBefore = await balanceOf('system:platform_revenue');
    const res = await app.inject({ method: 'DELETE', url: '/me', headers: auth(token), payload: { expectedBalanceCents: preview.balanceCents, expectedItems: preview.items } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, forfeitedCents: '7500', forfeitedItems: 1 });

    // Cash: the user's liability is zero and the same amount is now revenue (credits are negative).
    expect(await balanceOf(`user:${me.user.id}:cash`)).toBe(0n);
    expect(revenueBefore - (await balanceOf('system:platform_revenue'))).toBe(7500n);

    // Bottle: back in inventory at no cost, and the pull is closed.
    const [item] = await handle.db.select().from(schema.items).where(eq(schema.items.id, pull.item.id));
    expect(item).toMatchObject({ status: 'available', ownerUserId: null, costBasisCents: 0n });
    const [closed] = await handle.db.select().from(schema.pulls).where(eq(schema.pulls.id, pull.id));
    expect(closed).toMatchObject({ status: 'sold', soldForCents: 0n });

    const report = await checkLedgerInvariants(handle.db);
    expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });

    const [audit] = await handle.db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, me.user.id), eq(schema.auditLog.action, 'account.deleted')));
    expect(audit).toMatchObject({ action: 'account.deleted', after: { forfeitedCents: '7500', forfeitedItems: 1 } });
  });
});

async function balanceOf(code: string): Promise<bigint> {
  const [row] = await rawAll<{ balance: string }>(handle.db, sql`SELECT balance::text FROM ledger_balances WHERE code = ${code}`);
  return BigInt(row!.balance);
}

describe('Database timeouts', () => {
  it('answers 503 BUSY, not 500, when the database connection fails (a restart or cold start)', async () => {
    const nowhere = openDb({ url: 'postgres://u:p@127.0.0.1:1/none', max: 1, pooled: true, statementTimeoutMs: 3000 });
    const downApp = await buildApp({ ...appDeps, ctx: { ...ctx, db: nowhere.db } });
    try {
      const res = await downApp.inject({ method: 'GET', url: '/packs' });
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toMatchObject({ code: 'BUSY', details: { reason: 'unavailable' } });
    } finally {
      await downApp.close();
      await nowhere.close();
    }
  });

  it('answers 503 BUSY when a row lock wait times out, and the purchase can be retried', async () => {
    const token = await signIn();
    await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents: '5000' } });
    const [pack] = await handle.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
    // Hold the pack's row lock in another session until the request is done.
    const blocker = openDb({ url: testDatabaseUrl(), max: 1 });
    let locked!: () => void;
    let release!: () => void;
    const lockHeld = new Promise<void>((r) => (locked = r));
    const released = new Promise<void>((r) => (release = r));
    const holding = inTransaction(blocker.db, async (tx) => {
      await rawAll(tx, sql`select id from packs where id = ${pack!.id} for update`);
      locked();
      await released;
    });
    await lockHeld;
    const timed = openDb({ url: testDatabaseUrl(), max: 2, lockTimeoutMs: 300 });
    const [setting] = await rawAll<{ lt: string }>(timed.db, sql`select current_setting('lock_timeout') as lt`);
    expect(setting!.lt).toBe('300ms');
    const busyApp = await buildApp({ ...appDeps, ctx: { ...ctx, db: timed.db } });
    const idem = `buy-${randomUUID()}`;
    try {
      const res = await busyApp.inject({ method: 'POST', url: `/packs/${pack!.id}/purchase`, headers: { ...auth(token), 'idempotency-key': idem }, payload: {} });
      expect(res.statusCode).toBe(503);
      expect(res.json().error.code).toBe('BUSY');
    } finally {
      release();
      await holding;
      await busyApp.close();
      await timed.close();
      await blocker.close();
    }
    const retry = await app.inject({ method: 'POST', url: `/packs/${pack!.id}/purchase`, headers: { ...auth(token), 'idempotency-key': idem }, payload: {} });
    expect(retry.statusCode).toBe(200);
  });
});

describe('ops', () => {
  it('pauses a pack while another command runs: a kill switch never waits', async () => {
    const secret = 's'.repeat(32);
    let finish!: () => void;
    const long = new Promise<void>((r) => (finish = r));
    const opsApp = await buildApp({ ...appDeps, ops: { secret, actor: 'admin@rip.local', run: async (command) => (command === 'stock:upload' ? long : Promise.resolve()).then(() => ({ ok: true, output: command })) } });
    const send = (command: string) => opsApp.inject({ method: 'POST', url: '/ops/run', headers: { 'x-ops-secret': secret }, payload: { command, args: [] } });
    try {
      const upload = send('stock:upload');
      await new Promise((r) => setTimeout(r, 50));
      expect((await send('pack:pause')).json()).toEqual({ ok: true, output: 'pack:pause' });
      expect((await send('flag:set')).statusCode).toBe(200);
      expect((await send('rebalance')).statusCode).toBe(409);
      finish();
      expect((await upload).statusCode).toBe(200);
    } finally {
      await opsApp.close();
    }
  });

  it('takes a price feed over the 64 KB the other routes allow', async () => {
    const secret = 's'.repeat(32);
    let got = 0;
    const opsApp = await buildApp({ ...appDeps, ops: { secret, actor: 'admin@rip.local', run: async (_c, _a, files) => ((got = files['feed.csv']!.length), { ok: true, output: '' }) } });
    try {
      const payload = { command: 'reprice', args: ['--feed', 'feed.csv'], files: { 'feed.csv': 'x'.repeat(200_000) } };
      const res = await opsApp.inject({ method: 'POST', url: '/ops/run', headers: { 'x-ops-secret': secret }, payload });
      expect(res.statusCode).toBe(200);
      expect(got).toBe(200_000);
      expect((await opsApp.inject({ method: 'POST', url: '/auth/email/start', payload, headers: REGION })).statusCode).toBe(413);
    } finally {
      await opsApp.close();
    }
  });

  it('contains remote ops file arguments to declared uploads and preserves local CLI reads', async () => {
    const secret = 's'.repeat(32);
    const adminEmail = `ops-admin-${randomUUID()}@test.local`;
    await signIn(adminEmail);
    await handle.db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.email, adminEmail));

    const fixtureDir = await mkdtemp(join(tmpdir(), 'ops-fixture-'));
    const outsideInvites = join(fixtureDir, 'outside-invites.txt');
    const outsideFeed = join(fixtureDir, 'outside-feed.csv');
    const outsideKeys = join(fixtureDir, 'outside-keys.txt');
    const outsideEmail = `outside-${randomUUID()}@test.local`;
    const validFeedCsv = 'product_key,retail_cents,cost_cents,in_stock,source,as_of\n';
    await writeFile(outsideInvites, `${outsideEmail}\n`);
    await writeFile(outsideFeed, validFeedCsv);
    await writeFile(outsideKeys, 'nonexistent-key\n');

    const env = { NODE_ENV: 'test' } as Env;
    const opsApp = await buildApp({ ...appDeps, ops: { secret, actor: adminEmail, run: opsRunner(env, ctx, undefined, { actor: adminEmail }) } });
    const post = (payload: Record<string, unknown>) =>
      opsApp.inject({ method: 'POST', url: '/ops/run', headers: { 'x-ops-secret': secret }, payload });

    try {
      // Malformed files payloads are rejected at the HTTP boundary.
      for (const badFiles of ['nope', ['a.txt'], { 'a.txt': 123 }, null]) {
        const res = await post({ command: 'invite:import', args: ['a.txt'], files: badFiles, actor: adminEmail });
        expect(res.statusCode).toBe(400);
        expect(res.json().error.code).toBe('VALIDATION');
      }

      // Unmatched local paths are rejected before reading or dispatching.
      const unuploadedInvite = await post({ command: 'invite:import', args: [outsideInvites], files: {}, actor: adminEmail });
      expect(unuploadedInvite.statusCode).toBe(200);
      expect(unuploadedInvite.json().ok).toBe(false);
      const [leak] = await handle.db.select().from(schema.invites).where(eq(schema.invites.email, outsideEmail));
      expect(leak).toBeUndefined();

      const unuploadedFeed = await post({ command: 'reprice', args: ['--feed', outsideFeed, '--dry-run'], files: {}, actor: adminEmail });
      expect(unuploadedFeed.json().ok).toBe(false);

      const unuploadedSkuFeed = await post({ command: 'reprice', args: ['--sku-feed', outsideFeed, '--dry-run'], files: {}, actor: adminEmail });
      expect(unuploadedSkuFeed.json().ok).toBe(false);

      const unuploadedKeys = await post({ command: 'pool:remove', args: ['--keys', outsideKeys, 'test reason'], files: {}, actor: adminEmail });
      expect(unuploadedKeys.json().ok).toBe(false);

      // Unexpected files on non-file and file commands are rejected.
      const extraOnNonFile = await post({ command: 'stats', args: [], files: { 'extra.txt': 'hi' }, actor: adminEmail });
      expect(extraOnNonFile.json().ok).toBe(false);

      const extraOnFile = await post({
        command: 'invite:import',
        args: ['list.txt'],
        files: { 'list.txt': `extra-${randomUUID()}@test.local\n`, 'other.txt': 'unused' },
        actor: adminEmail,
      });
      expect(extraOnFile.json().ok).toBe(false);

      // Duplicate/conflicting file flags and invalid upload names are rejected.
      const conflictingFlags = await post({
        command: 'reprice',
        args: ['--feed', 'a.csv', '--sku-feed', 'b.csv', '--dry-run'],
        files: { 'a.csv': 'product_key,retail_cents\n', 'b.csv': 'sku,price\n' },
        actor: adminEmail,
      });
      expect(conflictingFlags.json().ok).toBe(false);

      const duplicateFeed = await post({
        command: 'reprice',
        args: ['--feed', 'a.csv', '--feed', 'b.csv', '--dry-run'],
        files: { 'a.csv': 'product_key,retail_cents\n', 'b.csv': 'product_key,retail_cents\n' },
        actor: adminEmail,
      });
      expect(duplicateFeed.json().ok).toBe(false);

      const duplicateKeys = await post({
        command: 'pool:remove',
        args: ['--keys', 'a.txt', '--keys', 'b.txt', 'reason'],
        files: { 'a.txt': 'k1\n', 'b.txt': 'k2\n' },
        actor: adminEmail,
      });
      expect(duplicateKeys.json().ok).toBe(false);

      for (const badName of ['..', '.', 'dir/..', 'dir/', 'bad\0name']) {
        const res = await post({ command: 'invite:import', args: [badName], files: { [badName]: 'ok@test.local\n' }, actor: adminEmail });
        expect(res.json().ok).toBe(false);
      }

      // Valid uploads work for invite:import, reprice, and pool:remove.
      const uploadedEmail = `uploaded-${randomUUID()}@test.local`;
      const okInvite = await post({
        command: 'invite:import',
        args: ['sub/invites.txt'],
        files: { 'sub/invites.txt': `${uploadedEmail}\n` },
        actor: adminEmail,
      });
      expect(okInvite.json().ok).toBe(true);
      const [invited] = await handle.db.select().from(schema.invites).where(eq(schema.invites.email, uploadedEmail));
      expect(invited?.invitedBy).toBe('import:invites.txt');

      // A header alone cannot price the fixture pack. The uploader must see the abort.
      const aborted = await post({ command: 'reprice', args: ['--feed', 'empty.csv'], files: { 'empty.csv': validFeedCsv } });
      expect(aborted.json()).toMatchObject({ ok: false, output: expect.stringContaining('Aborted:') });

      const okReprice = await post({
        command: 'reprice',
        args: ['--feed', 'feeds/today.csv', '--category', 'tech', '--dry-run'],
        files: { 'feeds/today.csv': validFeedCsv },
        actor: adminEmail,
      });
      expect(okReprice.json().ok).toBe(true);

      const okRemove = await post({
        command: 'pool:remove',
        args: ['--keys', 'keys.txt', 'keys.txt'],
        files: { 'keys.txt': 'no-such-product-key\n' },
        actor: adminEmail,
      });
      expect(okRemove.json().ok).toBe(true);

      // Temp upload dir is cleaned up even when a handler throws.
      const beforeTmp = new Set((await readdir(tmpdir())).filter((n) => n.startsWith('ops-')));
      const errRun = await post({
        command: 'invite:import',
        args: ['empty.txt'],
        files: { 'empty.txt': 'not-an-email\n' },
        actor: adminEmail,
      });
      expect(errRun.json().ok).toBe(false);
      const afterTmp = (await readdir(tmpdir())).filter((n) => n.startsWith('ops-') && !beforeTmp.has(n));
      expect(afterTmp).toEqual([]);

      // Local CLI (makeOps directly) still reads local files on disk.
      const out: string[] = [];
      const localOps = makeOps(env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, adminEmail);
      await localOps['invite:import']!([outsideInvites]);
      const [localInvited] = await handle.db.select().from(schema.invites).where(eq(schema.invites.email, outsideEmail));
      expect(localInvited?.invitedBy).toBe('import:outside-invites.txt');
    } finally {
      await opsApp.close();
      await rm(fixtureDir, { recursive: true, force: true });
    }
  });

  it('rejects bad uploads without dispatching and guards file reads to declared slots only', async () => {
    const fixtureDir = await mkdtemp(join(tmpdir(), 'ops-guard-'));
    const outsideFile = join(fixtureDir, 'outside.txt');
    await writeFile(outsideFile, 'synthetic-outside-content\n');

    let dispatched = 0;
    let receivedArgs: string[] = [];
    let outsideReadError = '';
    const runner = opsRunner({ NODE_ENV: 'test' } as Env, ctx, undefined, {
      makeCommands: (_env, _ctx, _io, _actor, _email, opts) => ({
        stats: async (args) => {
          dispatched++;
          receivedArgs = args;
        },
        'invite:import': async (args) => {
          dispatched++;
          receivedArgs = args;
          try {
            await opts!.readTextFile!(outsideFile);
          } catch (err) {
            outsideReadError = err instanceof Error ? err.message : String(err);
          }
          expect(await opts!.readTextFile!(args[0]!)).toBe('a@test.local\n');
        },
        reprice: async (args) => {
          dispatched++;
          receivedArgs = args;
        },
        'pool:remove': async (args) => {
          dispatched++;
          receivedArgs = args;
        },
        'catalog:restock': async (args) => {
          dispatched++;
          receivedArgs = args;
        },
      }),
    });

    try {
      // Every invalid request is rejected before the handler runs.
      expect((await runner('invite:import', [outsideFile], {})).ok).toBe(false);
      expect((await runner('invite:import', ['a.txt'], { 'a.txt': 'x', 'b.txt': 'y' })).ok).toBe(false);
      expect((await runner('stats', [], { 'a.txt': 'x' })).ok).toBe(false);
      expect((await runner('reprice', ['--feed', 'a.csv', '--sku-feed', 'b.csv'], { 'a.csv': '1', 'b.csv': '2' })).ok).toBe(false);
      expect((await runner('reprice', ['--feed=a.csv'], { 'a.csv': '1' })).ok).toBe(false);
      expect((await runner('pool:remove', ['--keys', 'a.txt', '--keys', 'b.txt', 'why'], { 'a.txt': '1', 'b.txt': '2' })).ok).toBe(false);
      expect((await runner('invite:import', ['../..'], { '../..': 'x' })).ok).toBe(false);
      expect((await runner('catalog:restock', ['--keys', 'a.txt'], {})).ok).toBe(false);
      expect((await runner('catalog:restock', ['--keys=a.txt'], { 'a.txt': 'k1' })).ok).toBe(false);
      expect((await runner('catalog:restock', [], { 'a.txt': 'k1' })).ok).toBe(false);
      expect(dispatched).toBe(0);

      // Only the declared file slot is rewritten; matching non-file args stay untouched.
      const removeRes = await runner('pool:remove', ['--keys', 'keys.txt', 'keys.txt'], { 'keys.txt': 'k1\n' });
      expect(removeRes.ok).toBe(true);
      expect(dispatched).toBe(1);
      expect(receivedArgs[0]).toBe('--keys');
      expect(receivedArgs[1]).not.toBe('keys.txt');
      expect(receivedArgs[2]).toBe('keys.txt');

      // Guarded readTextFile allows only the uploaded temp file and refuses paths outside it.
      const importRes = await runner('invite:import', ['list.txt'], { 'list.txt': 'a@test.local\n' });
      expect(importRes.ok).toBe(true);
      expect(outsideReadError).toMatch(/outside ops uploads/i);

      // An optional file: the command runs without it, and gets the uploaded copy with it.
      expect((await runner('catalog:restock', ['--dry-run'], {})).ok).toBe(true);
      expect(receivedArgs).toEqual(['--dry-run']);
      expect((await runner('catalog:restock', ['--keys', 'k.txt'], { 'k.txt': 'k1\n' })).ok).toBe(true);
      expect(receivedArgs[1]).toMatch(/^\/.*k\.txt$/);
    } finally {
      await rm(fixtureDir, { recursive: true, force: true });
    }
  });

  it('audits remote ops as the admin the secret acts as, never one the caller names', async () => {
    const secret = 's'.repeat(32);
    const makeAdmin = async (label: string) => {
      const email = `ops-${label}-${randomUUID()}@test.local`;
      await signIn(email);
      const [u] = await handle.db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.email, email)).returning({ id: schema.users.id });
      return { email, id: u!.id };
    };
    const bound = await makeAdmin('bound');
    const other = await makeAdmin('other');
    const flag = `test-switch-${randomUUID()}`;
    const env = { NODE_ENV: 'test' } as Env;
    const opsApp = await buildApp({ ...appDeps, ops: { secret, actor: bound.email, run: opsRunner(env, ctx, undefined, { actor: bound.email }) } });
    const post = (payload: Record<string, unknown>, headers: Record<string, string> = { 'x-ops-secret': secret }) =>
      opsApp.inject({ method: 'POST', url: '/ops/run', headers, payload });
    const audits = () =>
      handle.db
        .select({ actorUserId: schema.auditLog.actorUserId, actorType: schema.auditLog.actorType, after: schema.auditLog.after })
        .from(schema.auditLog)
        .where(and(eq(schema.auditLog.action, 'ops.flag_set'), eq(schema.auditLog.entityId, `${flag}@US`)))
        .orderBy(schema.auditLog.id);
    const flagRow = async () => (await handle.db.select().from(schema.featureFlags).where(eq(schema.featureFlags.flag, flag)))[0];

    try {
      // Naming another real admin (or anything that isn't the bound one) runs nothing and writes nothing.
      for (const actor of [other.email, other.email.toUpperCase(), `nobody-${randomUUID()}@test.local`, '', 7, { email: bound.email }, [bound.email]]) {
        const res = await post({ command: 'flag:set', args: [flag, 'US', 'off'], actor });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toMatchObject({ ok: false, output: '' });
        expect(res.json().error).toContain(bound.email);
      }
      expect(await flagRow()).toBeUndefined();
      expect(await audits()).toEqual([]);
      // A refused command doesn't leave the route busy, and a read-only one is refused the same way.
      expect((await post({ command: 'flag:list', args: [], actor: other.email })).statusCode).toBe(403);

      // The emergency switch with no actor at all (the new CLI, the runbook's curl without one).
      const off = await post({ command: 'flag:set', args: [flag, 'US', 'off'] });
      expect(off.statusCode).toBe(200);
      expect(off.json().ok).toBe(true);
      expect((await flagRow())?.enabled).toBe(false);

      // An older CLI that still sends the bound admin's own name, in any letter case.
      const on = await post({ command: 'flag:set', args: [flag, 'US', 'on'], actor: ` ${bound.email.toUpperCase()} ` });
      expect(on.statusCode).toBe(200);
      expect(on.json().ok).toBe(true);
      expect((await flagRow())?.enabled).toBe(true);
      expect((await post({ command: 'flag:set', args: [flag, 'US', 'off'], actor: null })).json().ok).toBe(true);

      // Every row names the bound admin, never the other one.
      const rows = await audits();
      expect(rows.map((r) => r.after)).toEqual(['off', 'on', 'off']);
      for (const r of rows) expect(r).toMatchObject({ actorUserId: bound.id, actorType: 'admin' });
      const byOther = await handle.db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.actorUserId, other.id), sql`${schema.auditLog.action} like 'ops.%'`));
      expect(byOther).toEqual([]);

      // The runner has no per-call actor to pass: a fourth argument changes nothing.
      const runner = opsRunner(env, ctx, undefined, { actor: bound.email }) as unknown as (c: string, a: string[], f: Record<string, string>, actor?: string) => Promise<{ ok: boolean }>;
      expect((await runner('flag:set', [flag, 'US', 'on'], {}, other.email)).ok).toBe(true);
      expect((await audits()).at(-1)).toMatchObject({ actorUserId: bound.id, after: 'on' });

      // No secret, or a wrong one: still no route, whoever is named.
      expect((await post({ command: 'flag:set', args: [flag, 'US', 'off'], actor: bound.email }, {})).statusCode).toBe(404);
      expect((await post({ command: 'flag:set', args: [flag, 'US', 'off'], actor: bound.email }, { 'x-ops-secret': 'w'.repeat(32) })).statusCode).toBe(404);
      expect((await flagRow())?.enabled).toBe(true);
    } finally {
      await opsApp.close();
    }

    // The bound identity must itself be an admin: one that isn't changes nothing.
    await handle.db.update(schema.users).set({ role: 'user' }).where(eq(schema.users.id, bound.id));
    const demoted = await buildApp({ ...appDeps, ops: { secret, actor: bound.email, run: opsRunner(env, ctx, undefined, { actor: bound.email }) } });
    try {
      const res = await demoted.inject({ method: 'POST', url: '/ops/run', headers: { 'x-ops-secret': secret }, payload: { command: 'flag:set', args: [flag, 'US', 'off'] } });
      expect(res.json().ok).toBe(false);
      expect(res.json().error).toMatch(/not an admin/);
      expect((await flagRow())?.enabled).toBe(true);
    } finally {
      await demoted.close();
    }
  });
});
