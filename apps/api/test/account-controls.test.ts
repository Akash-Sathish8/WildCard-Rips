/**
 * Two controls that can stop a real player by mistake: where they are (the IP's region and the saved
 * address), and a hold or block on the account, which a person has to hear about and can lift.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, createPack, ensureSystemAccounts, holdUser, intakeItem, openHold, releaseHold, setKycStatus, type CoreContext, type PaymentsProvider } from '@rip/core';
import { buildApp, type AppDeps } from '../src/app';
import { verifyLedger } from '../src/database';
import type { Env } from '../src/env';
import { opsRunner } from '../src/ops/run';
import { cloudflareClientIp, cloudflareGeoProvider, emailAlerts, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';
import { whopSignedHeaders } from './whop-sign';

const handle = createTestDb();
const SYSTEM = { type: 'system', name: 'test' } as const;
const PASSWORD = 'correct horse battery';
const WHOP_SECRET = 'ws_test_webhook_secret_for_tests';
const OPS_SECRET = 'o'.repeat(40);
const ORIGIN_SECRET = 'e'.repeat(40);
const ADMIN = 'controls-admin@rip.local';

/** What reached ops: the alert mailbox and the phone. */
const sent: { to: string; subject: string; text: string }[] = [];
const alerts = emailAlerts('key', 'from@x', 'ops@x', (async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as { to: string[]; subject: string; text: string };
  sent.push({ to: body.to[0]!, subject: body.subject, text: body.text });
  return new Response('{"id":"1"}', { status: 200 });
}) as typeof fetch, Date.now, { smsTo: 'sms@x' });
const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts, now: () => new Date() };

const whopLike: PaymentsProvider = {
  name: 'whop',
  async createPayment({ depositId }) {
    return { providerRef: null, checkoutId: `ch_${depositId.slice(0, 8)}`, checkoutUrl: `https://whop.test/checkout/${depositId}`, settled: false };
  },
  async paymentRefundedCents() {
    return 0n;
  },
  async paymentRefunds() {
    return [];
  },
  async paymentChargedCents(id) {
    return (await handle.db.select({ cents: schema.deposits.amountCents }).from(schema.deposits).where(eq(schema.deposits.providerRef, id)))[0]?.cents ?? null;
  },
};

let app: FastifyInstance;
/** The same API placing players as production does, by Cloudflare's headers. */
let edge: FastifyInstance;
let packId: string;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.blockedRegions).values({ code: 'US-WA' });
  await handle.db.insert(schema.users).values({ email: ADMIN, role: 'admin' });
  const ids: string[] = [];
  for (const [i, guide] of [1500, 1800, 2000, 2200, 2400, 3000].entries()) {
    for (let copy = 0; copy < 3; copy++) {
      const { item } = await intakeItem(ctx, SYSTEM, {
        categoryId: 'fragrances',
        title: `Test House Scent ${i}`,
        attributes: { brand: 'Test House', name: `Scent ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: String(guide) },
        costBasisCents: BigInt(guide) / 2n,
      });
      ids.push(item.id);
    }
  }
  const pack = await createPack(ctx, SYSTEM, { slug: 'controls', name: 'Controls', categoryId: 'fragrances', tier: 'starter', priceCents: 2500n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
  await addToPool(ctx, SYSTEM, pack.id, ids.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, SYSTEM, pack.id);
  packId = pack.id;
  const deps: Omit<AppDeps, 'geo'> = {
    ctx,
    payments: whopLike,
    paymentProviders: [whopLike],
    whopWebhookSecrets: [WHOP_SECRET],
    whopAccountId: 'biz_test',
    withdrawalsEnabled: true,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    emailAuthPerIp: 1000,
    logger: false,
    ops: { secret: OPS_SECRET, actor: ADMIN, run: opsRunner({ NODE_ENV: 'test' } as Env, ctx, undefined, { actor: ADMIN }) },
  };
  app = await buildApp({ ...deps, geo: headerGeoProvider });
  edge = await buildApp({ ...deps, geo: cloudflareGeoProvider(ORIGIN_SECRET), originSecret: ORIGIN_SECRET, clientIp: cloudflareClientIp });
});
afterAll(async () => {
  await edge.close();
  await app.close();
  await handle.close();
});
beforeEach(() => {
  sent.length = 0;
});

/** The region header for an IP in `region`; null: the IP's region isn't known. */
const from = (region: string | null) => (region ? { 'x-dev-region': region } : {});

async function signIn(email: string, region: string | null = 'US-NC') {
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: from(region) });
  return app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: from(region) });
}

function webhook(type: string, data: object) {
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, api_version: 'v1', timestamp: new Date().toISOString(), account_id: 'biz_test', data });
  return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, WHOP_SECRET), payload: body });
}

/** A verified player living in NC, with $100 (or `dollars`) paid by card that they can withdraw. */
async function player(dollars = 100) {
  const email = `${randomUUID()}@test.local`;
  let token: string = (await signIn(email)).json().token;
  const as = (region: string | null) => async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}`, 'idempotency-key': `k-${randomUUID()}`, ...from(region) }, ...(payload ? { payload } : {}) });
  const home = as('US-NC');
  await home('PUT', '/me/eligibility', { region: 'NC', acceptTerms: true });
  await home('PUT', '/me/profile', { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' });
  await home('PUT', '/me/address', { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' });
  const id: string = (await home('GET', '/me')).json().user.id;
  const depositId: string = (await home('POST', '/wallet/deposit', { amountCents: `${dollars}00` })).json().deposit.id;
  const paymentId = `pay_${randomUUID().slice(0, 8)}`;
  const usd = (amount: string) => ({ amount, currency: 'usd' });
  await webhook('payment.succeeded', { id: paymentId, account_id: 'biz_test', status: 'paid', currency: 'usd', metadata: { deposit_id: depositId }, subtotal: usd(`${dollars}.00`), total: usd(`${dollars}.00`) });
  await setKycStatus(ctx, id, 'verified', 'test');
  // Played through, and cleared: the holds under test are not these.
  await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, id));
  await handle.db.update(schema.deposits).set({ clearsAt: null }).where(eq(schema.deposits.id, depositId));
  const balance = async () => (await home('GET', '/wallet')).json().balanceCents as string;
  expect(await balance()).toBe(`${dollars}00`);
  /** Asked with a key of the caller's own, so it can be asked again. */
  const keyed = (region: string | null) => (key: string, url: string, payload: object = {}) =>
    app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${token}`, 'idempotency-key': key, ...from(region) }, payload });
  /** Through Cloudflare, with the location headers it would add. */
  const through = (location: Record<string, string>) => async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
    edge.inject({ method, url, headers: { authorization: `Bearer ${token}`, 'idempotency-key': `k-${randomUUID()}`, 'x-origin-secret': ORIGIN_SECRET, 'cf-connecting-ip': '203.0.113.9', ...location }, ...(payload ? { payload } : {}) });
  return { email, id, as, home, keyed, through, depositId, paymentId, balance, signedInAgain: (t: string) => void (token = t) };
}
type Player = Awaited<ReturnType<typeof player>>;
type Call = Player['home'];

const rip = (call: Call) => call('POST', `/packs/${packId}/purchase`, {});
/** Everything that moves money or an item, each asked from where `call` is. */
const moves = async (call: Call, pullId: string) => ({
  deposit: await call('POST', '/wallet/deposit', { amountCents: '1000' }),
  rip: await rip(call),
  sell: await call('POST', `/pulls/${pullId}/sell`, {}),
  ship: await call('POST', `/pulls/${pullId}/ship`, {}),
  withdraw: await call('POST', '/wallet/withdrawals', { amountCents: '1000' }),
});
const answers = (r: Awaited<ReturnType<typeof moves>>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.json().error?.code ?? v.statusCode]));
const all = (answer: string) => ({ deposit: answer, rip: answer, sell: answer, ship: answer, withdraw: answer });

describe("the IP's region and the saved address", () => {
  it('disagree but both are open: a player away from home does everything', async () => {
    const p = await player();
    const away = p.as('US-TX');
    const pulls = [(await rip(away)).json().pull.id, (await rip(away)).json().pull.id];
    expect((await away('POST', `/pulls/${pulls[0]}/ship`, {})).statusCode).toBe(200);
    expect((await away('POST', `/pulls/${pulls[1]}/sell`, {})).statusCode).toBe(200);
    expect((await away('POST', '/wallet/deposit', { amountCents: '1000' })).statusCode).toBe(200);
    expect((await away('POST', '/wallet/withdrawals', { amountCents: '1000' })).statusCode).toBe(200);
  });

  it('either one blocked stops everything that moves money or an item, and moves nothing', async () => {
    const p = await player();
    const pullId: string = (await rip(p.home)).json().pull.id;
    const before = await p.balance();
    const byIp = await moves(p.as('US-WA'), pullId);
    expect(answers(byIp)).toEqual(all('REGION_BLOCKED'));

    // The address's state closed after it was saved (the API refuses to save one that's closed already).
    await handle.db.update(schema.addresses).set({ region: 'WA' }).where(eq(schema.addresses.userId, p.id));
    const byAddress = await moves(p.home, pullId);
    expect(answers(byAddress)).toEqual(all('REGION_BLOCKED'));
    expect(byAddress.rip.json().error.details.region).toBe('US-WA');
    expect(await p.balance()).toBe(before);
    expect((await p.home('GET', `/pulls/${pullId}`)).json().status).toBe('revealed');
  });

  it("the IP's region unknown: signing in and looking work, moving money or an item doesn't, whatever the address", async () => {
    const p = await player();
    const pullId: string = (await rip(p.home)).json().pull.id;
    const before = await p.balance();
    const nowhere = p.as(null);
    expect((await signIn(p.email, null)).statusCode).toBe(200);
    for (const url of ['/me', '/wallet', '/packs', '/vault']) expect((await nowhere('GET', url)).statusCode, url).toBe(200);
    expect(answers(await moves(nowhere, pullId))).toEqual(all('REGION_UNKNOWN'));
    expect(await p.balance()).toBe(before);
  });

  /** What a player holds, for "nothing moved". */
  const holdings = async (p: Player) => {
    const [wallet, vault] = [(await p.home('GET', '/wallet')).json(), (await p.home('GET', '/vault')).json()];
    return { balance: wallet.balanceCents, withdrawals: wallet.withdrawals.length, items: vault.items.map((i: { id: string }) => i.id).sort() };
  };

  it('a visit to a blocked state: signing in and looking work there, and back home the same requests go through once', async () => {
    const p = await player();
    const pullId: string = (await rip(p.home)).json().pull.id;
    const before = await holdings(p);
    const there = p.as('US-WA');
    expect((await signIn(p.email, 'US-WA')).statusCode).toBe(200);
    for (const url of ['/me', '/wallet', '/packs', '/vault']) expect((await there('GET', url)).statusCode, url).toBe(200);

    const asked: [string, string, object][] = [
      [`k-${randomUUID()}`, `/pulls/${pullId}/ship`, {}],
      [`k-${randomUUID()}`, '/wallet/withdrawals', { amountCents: '1000' }],
      [`k-${randomUUID()}`, '/wallet/deposit', { amountCents: '1000' }],
    ];
    for (const a of asked) expect((await p.keyed('US-WA')(...a)).json().error.code, a[1]).toBe('REGION_BLOCKED');
    expect(await holdings(p)).toEqual(before);

    // Home again, the app asks again with the keys it had, twice.
    for (let i = 0; i < 2; i++) for (const a of asked) expect((await p.keyed('US-NC')(...a)).statusCode, a[1]).toBe(200);
    expect(BigInt(await p.balance())).toBe(BigInt(before.balance) - 999n - 1000n);
    expect(await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, p.id))).toHaveLength(1);
    expect(await handle.db.select().from(schema.shipments).where(eq(schema.shipments.userId, p.id))).toHaveLength(1);
    expect(await handle.db.select().from(schema.deposits).where(eq(schema.deposits.userId, p.id))).toHaveLength(2);
  });

  it("the saved address's state closes: saving an address in an open one is allowed, and lifts it", async () => {
    const p = await player();
    await handle.db.update(schema.addresses).set({ region: 'WA' }).where(eq(schema.addresses.userId, p.id));
    const withdraw = () => p.home('POST', '/wallet/withdrawals', { amountCents: '1000' });
    expect((await withdraw()).json().error).toMatchObject({ code: 'REGION_BLOCKED', details: { region: 'US-WA' } });
    expect((await p.home('PUT', '/me/address', { line1: '2 Main St', city: 'Austin', region: 'TX', postalCode: '78701' })).statusCode).toBe(200);
    expect((await withdraw()).statusCode).toBe(200);
  });

  const UNPLACED: Record<string, Record<string, string>> = {
    'no location headers': {},
    'a state but no country': { 'cf-region-code': 'NC' },
    'unknown (XX)': { 'cf-ipcountry': 'XX' },
    'Tor (T1)': { 'cf-ipcountry': 'T1' },
    'a country that is not a code': { 'cf-ipcountry': 'United States', 'cf-region-code': 'NC' },
    'an empty country': { 'cf-ipcountry': '', 'cf-region-code': 'NC' },
  };
  for (const [name, headers] of Object.entries(UNPLACED)) {
    it(`a place Cloudflare can't give, ${name}: money and items stay where they are, and deleting the account can't give them up`, async () => {
      const p = await player();
      const pullId: string = (await rip(p.home)).json().pull.id;
      const before = await holdings(p);
      const nowhere = p.through(headers);
      expect((await nowhere('GET', '/wallet')).statusCode).toBe(200);
      expect(answers(await moves(nowhere, pullId))).toEqual(all('REGION_UNKNOWN'));
      const deleted = await nowhere('DELETE', '/me', { expectedBalanceCents: before.balance, expectedItems: 1 });
      expect(deleted.json().error.code).toBe('WITHDRAW_FIRST');
      expect(await holdings(p)).toEqual(before);
      // Placed again: all of it is theirs to take.
      const placed = p.through({ 'cf-ipcountry': 'us', 'cf-region-code': 'nc' });
      expect((await placed('POST', `/pulls/${pullId}/ship`, {})).statusCode).toBe(200);
      expect((await placed('POST', '/wallet/withdrawals', { amountCents: '1000' })).statusCode).toBe(200);
    });
  }

  it('signing up with no known location works; a deposit then waits for one', async () => {
    const email = `${randomUUID()}@test.local`;
    const via = { 'x-origin-secret': ORIGIN_SECRET, 'cf-connecting-ip': '203.0.113.10', 'cf-ipcountry': 'XX' };
    const start = await edge.inject({ method: 'POST', url: '/auth/email/start', headers: via, payload: { email, password: PASSWORD } });
    const token: string = (await edge.inject({ method: 'POST', url: '/auth/email/verify', headers: via, payload: { email, code: start.json().devCode } })).json().token;
    const headers = { ...via, authorization: `Bearer ${token}`, 'idempotency-key': `k-${randomUUID()}` };
    expect((await edge.inject({ method: 'PUT', url: '/me/eligibility', headers, payload: { region: 'NC', acceptTerms: true } })).statusCode).toBe(200);
    expect((await edge.inject({ method: 'POST', url: '/wallet/deposit', headers, payload: { amountCents: '1000' } })).json().error.code).toBe('REGION_UNKNOWN');
  });

  it("abroad, with production's switches: no deposit and no rip, but selling, shipping home and withdrawing stay open", async () => {
    const p = await player();
    const pulls: string[] = [(await rip(p.home)).json().pull.id, (await rip(p.home)).json().pull.id];
    const flags = ['packs', 'deposits'].flatMap((flag) => [{ flag, region: '*', enabled: false }, { flag, region: 'US', enabled: true }]);
    await handle.db.insert(schema.featureFlags).values(flags);
    try {
      for (const location of [{ 'cf-ipcountry': 'GB', 'cf-region-code': 'ENG' }, { 'cf-ipcountry': 'CA' }, { 'cf-ipcountry': 'FR', 'cf-region-code': 'not a region' }]) {
        const abroad = p.through(location as Record<string, string>);
        for (const refused of [await abroad('POST', '/wallet/deposit', { amountCents: '1000' }), await abroad('POST', `/packs/${packId}/purchase`, {})])
          expect(refused.json().error).toMatchObject({ code: 'FEATURE_DISABLED', message: 'Wildcard is only available in the US.' });
      }
      const abroad = p.through({ 'cf-ipcountry': 'GB', 'cf-region-code': 'ENG' });
      expect((await abroad('POST', `/pulls/${pulls[0]}/sell`, {})).statusCode).toBe(200);
      expect((await abroad('POST', `/pulls/${pulls[1]}/ship`, {})).statusCode).toBe(200);
      expect((await abroad('POST', '/wallet/withdrawals', { amountCents: '1000' })).statusCode).toBe(200);
      expect((await rip(p.home)).statusCode).toBe(200);
    } finally {
      await handle.db.delete(schema.featureFlags);
    }
  });
});

describe('an account held or blocked by mistake', () => {
  const ops = async (command: string, ...args: string[]) => {
    const res = await app.inject({ method: 'POST', url: '/ops/run', headers: { 'x-ops-secret': OPS_SECRET }, payload: { command, args } });
    expect(res.json(), command).toMatchObject({ ok: true });
    return res.json().output as string;
  };
  /** Lifts the hold as ops do: read it, then name the one that was read. */
  const release = async (email: string) => ops('user:release', email, /code ([0-9a-f]{8}):/.exec(await ops('user:identity', email))![1]!);
  const audited = async (userId: string, action: string) => {
    const [admin] = await handle.db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, ADMIN));
    const rows = await handle.db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, userId), eq(schema.auditLog.action, action)));
    expect(rows).toMatchObject([{ actorUserId: admin!.id }]);
  };

  it("a bank's dispute that we win: ops are emailed and texted, the player is sent to support, and ops give it all back", async () => {
    const p = await player();
    const pullId: string = (await rip(p.home)).json().pull.id;
    const before = await p.balance();
    await webhook('dispute.created', { id: 'dspt_wrong', payment: { id: p.paymentId }, amount: 100, status: 'needs_response' });

    // A person hears at once, twice, with who it is and what lifts it.
    const mail = sent.find((m) => m.to === 'ops@x' && m.subject.includes('DEPOSIT_REVERSED'))!;
    expect(mail.text).toContain(p.id);
    expect(mail.text).toContain('ops user:release');
    expect(sent.some((m) => m.to === 'sms@x' && m.text.startsWith('DEPOSIT_REVERSED'))).toBe(true);

    for (const refused of [await p.home('POST', '/wallet/withdrawals', { amountCents: '1000' }), await p.home('POST', `/pulls/${pullId}/ship`, {})])
      expect(refused.json().error).toMatchObject({ code: 'PAYMENTS_HOLD', message: 'Your account is on hold. Contact support@ripwildcard.com.' });

    await webhook('dispute.updated', { id: 'dspt_wrong', payment: { id: p.paymentId }, amount: 100, status: 'won' });
    expect(sent.some((m) => m.text.includes(`ops deposit:restore ${p.depositId} dspt_wrong`))).toBe(true);
    await ops('deposit:restore', p.depositId, 'dspt_wrong', 'dispute', 'won');
    expect(await release(p.email)).toContain(`Released ${p.email}.`);
    await audited(p.id, 'user.payments_released');

    // The hold is gone: a shipment goes. The money is back, and like any deposit must be played before it's withdrawn.
    expect((await p.home('POST', `/pulls/${pullId}/ship`, {})).statusCode).toBe(200);
    expect(BigInt(await p.balance())).toBe(BigInt(before) - 999n);
    const unplayed = await p.home('POST', '/wallet/withdrawals', { amountCents: '1000' });
    expect(unplayed.json().error).toMatchObject({ code: 'INSUFFICIENT_FUNDS', details: { availableCents: '0' } });
  });

  it('money already played can be withdrawn as soon as a hold is lifted', async () => {
    const p = await player();
    await ops('user:hold', p.email, 'mistaken', 'identity');
    const withdraw = () => p.home('POST', '/wallet/withdrawals', { amountCents: '1000' });
    expect((await withdraw()).json().error.code).toBe('PAYMENTS_HOLD');
    await release(p.email);
    expect((await withdraw()).statusCode).toBe(200);
  });

  it('while held: playing goes on, money and items stay, what was already asked for waits; lifting it lets each go once', async () => {
    const p = await player(200);
    const pulls: string[] = [];
    for (let i = 0; i < 3; i++) pulls.push((await rip(p.home)).json().pull.id);
    // Asked for before the hold: one item on its way out, and one withdrawal.
    const shipmentId: string = (await p.home('POST', `/pulls/${pulls[0]}/ship`, {})).json().shipment.id;
    const withdrawalId: string = (await p.home('POST', '/wallet/withdrawals', { amountCents: '1000' })).json().withdrawal.id;
    await ops('user:hold', p.email, 'mistaken', 'identity');

    expect((await signIn(p.email)).statusCode).toBe(200);
    const before = BigInt(await p.balance());
    const sold = await p.home('POST', `/pulls/${pulls[1]}/sell`, {});
    expect(sold.statusCode).toBe(200);
    expect((await rip(p.home)).statusCode).toBe(200);
    const paid = BigInt(await p.balance()) - before + 2500n;
    expect(paid).toBeGreaterThan(0n);

    const after = await p.balance();
    const asked: [string, string, object][] = [
      [`k-${randomUUID()}`, `/pulls/${pulls[2]}/ship`, {}],
      [`k-${randomUUID()}`, '/wallet/withdrawals', { amountCents: '1000' }],
      [`k-${randomUUID()}`, '/wallet/deposit', { amountCents: '1000' }],
    ];
    for (const a of asked) expect((await p.keyed('US-NC')(...a)).json().error.code, a[1]).toBe('PAYMENTS_HOLD');
    expect((await p.home('DELETE', '/me', { expectedBalanceCents: after, expectedItems: 4 })).json().error.code).toBe('PAYMENTS_HOLD');
    const refused = async (command: string, ...args: string[]) =>
      (await app.inject({ method: 'POST', url: '/ops/run', headers: { 'x-ops-secret': OPS_SECRET }, payload: { command, args } })).json();
    expect(await refused('ship:mark', shipmentId, 'UPS', '1Z999')).toMatchObject({ ok: false, error: expect.stringContaining('on hold') });
    expect(await refused('wd:pay', withdrawalId, 'ref-1')).toMatchObject({ ok: false, error: expect.stringContaining('on hold') });
    expect(await p.balance()).toBe(after);
    expect((await p.home('GET', '/wallet')).json().withdrawals).toMatchObject([{ id: withdrawalId, state: 'held' }]);

    await release(p.email);
    await ops('ship:mark', shipmentId, 'UPS', '1Z999');
    await ops('wd:pay', withdrawalId, 'ref-1');
    // The app's own retries, with the keys it had: each goes once.
    for (let i = 0; i < 2; i++) for (const a of asked) expect((await p.keyed('US-NC')(...a)).statusCode, a[1]).toBe(200);
    expect(BigInt(await p.balance())).toBe(BigInt(after) - 999n - 1000n);
    expect(await handle.db.select().from(schema.shipments).where(eq(schema.shipments.userId, p.id))).toHaveLength(2);
    expect(await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, p.id))).toHaveLength(2);
    expect((await verifyLedger(handle.db)).problems).toEqual([]);
  });

  it('held and released again and again, and twice at once: the balance and the items never change', async () => {
    const p = await player();
    await rip(p.home);
    const have = async () => ({ balance: await p.balance(), items: (await p.home('GET', '/vault')).json().items });
    const before = await have();
    // Straight to core: over HTTP ops commands take turns, but the direct fallback or a webhook may not.
    const hold = (reason: string) => holdUser(ctx, SYSTEM, p.id, reason);
    for (let i = 0; i < 3; i++) {
      expect((await Promise.all([hold('mistaken identity'), hold('the same mistake')])).sort()).toEqual([false, true]);
      expect(await hold('once more')).toBe(false);
      const { reasons, code } = await openHold(handle.db, p.id);
      expect(reasons).toHaveLength(3);
      const lift = () => releaseHold(ctx, SYSTEM, p.id, { code });
      expect((await Promise.all([lift(), lift()])).sort()).toEqual([false, true]);
      expect(await lift()).toBe(false);
      expect(await openHold(handle.db, p.id)).toEqual({ reasons: [], code: null });
      expect(await have()).toEqual(before);
    }
    expect((await p.home('POST', '/wallet/withdrawals', { amountCents: '1000' })).statusCode).toBe(200);
    expect(BigInt(await p.balance())).toBe(BigInt(before.balance) - 1000n);
    expect((await verifyLedger(handle.db)).problems).toEqual([]);
  });

  it('a block: signing in says where to write, and lifting it takes both commands', async () => {
    const p = await player();
    await ops('user:block', p.email, 'mistaken', 'identity');
    expect((await p.home('GET', '/me')).statusCode).toBe(401);
    expect((await signIn(p.email)).json().error).toMatchObject({ code: 'ACCOUNT_BLOCKED', message: 'This account has been blocked. Contact support@ripwildcard.com.' });

    expect(await ops('user:unblock', p.email)).toContain('The payments hold stays; user:release lifts it.');
    await audited(p.id, 'ops.user_unblocked');
    p.signedInAgain((await signIn(p.email)).json().token);
    expect((await p.home('POST', '/wallet/withdrawals', { amountCents: '1000' })).json().error.code).toBe('PAYMENTS_HOLD');
    await release(p.email);
    expect((await p.home('POST', '/wallet/withdrawals', { amountCents: '1000' })).statusCode).toBe(200);
    expect(await p.balance()).toBe('9000');
  });
});
