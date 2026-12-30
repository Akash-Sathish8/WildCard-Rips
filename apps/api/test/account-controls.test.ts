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
import { activatePack, addToPool, createPack, ensureSystemAccounts, intakeItem, setKycStatus, type CoreContext, type PaymentsProvider } from '@rip/core';
import { buildApp } from '../src/app';
import type { Env } from '../src/env';
import { opsRunner } from '../src/ops/run';
import { emailAlerts, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';
import { whopSignedHeaders } from './whop-sign';

const handle = createTestDb();
const SYSTEM = { type: 'system', name: 'test' } as const;
const PASSWORD = 'correct horse battery';
const WHOP_SECRET = 'ws_test_webhook_secret_for_tests';
const OPS_SECRET = 'o'.repeat(40);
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
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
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
  });
});
afterAll(async () => {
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

/** A verified player living in NC, with $100 paid by card that they can withdraw. */
async function player() {
  const email = `${randomUUID()}@test.local`;
  let token: string = (await signIn(email)).json().token;
  const as = (region: string | null) => async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}`, 'idempotency-key': `k-${randomUUID()}`, ...from(region) }, ...(payload ? { payload } : {}) });
  const home = as('US-NC');
  await home('PUT', '/me/eligibility', { region: 'NC', acceptTerms: true });
  await home('PUT', '/me/profile', { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' });
  await home('PUT', '/me/address', { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' });
  const id: string = (await home('GET', '/me')).json().user.id;
  const depositId: string = (await home('POST', '/wallet/deposit', { amountCents: '10000' })).json().deposit.id;
  const paymentId = `pay_${randomUUID().slice(0, 8)}`;
  const usd = (amount: string) => ({ amount, currency: 'usd' });
  await webhook('payment.succeeded', { id: paymentId, account_id: 'biz_test', status: 'paid', currency: 'usd', metadata: { deposit_id: depositId }, subtotal: usd('100.00'), total: usd('100.00') });
  await setKycStatus(ctx, id, 'verified', 'test');
  // Played through, and cleared: the holds under test are not these.
  await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, id));
  await handle.db.update(schema.deposits).set({ clearsAt: null }).where(eq(schema.deposits.id, depositId));
  const balance = async () => (await home('GET', '/wallet')).json().balanceCents as string;
  expect(await balance()).toBe('10000');
  return { email, id, as, home, depositId, paymentId, balance, signedInAgain: (t: string) => void (token = t) };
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
