/**
 * Apple Pay in the iOS app, through the API on a fake Whop: the deposit is priced for the sheet (tax
 * inside the price: we eat it), the sheet's token is charged at that price, and Whop's webhook
 * credits it like any deposit.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { schema } from '@rip/db';
import { eq } from 'drizzle-orm';
import { checkLedgerInvariants, ensureSystemAccounts, failDeposit, type Alert, type CoreContext, type PaymentsProvider } from '@rip/core';
import { buildApp } from '../src/app';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { whopErrorAlerts, whopPayments } from '../src/whop';
import { applyMissedReversals } from '../src/reversal-watch';
import { creditMissedDeposits, creditPaymentByHand } from '../src/deposit-watch';
import { testIdentity } from './identity-keys';
import { withWhopContract } from './whop-contract';
import { whopSignedHeaders } from './whop-sign';

const handle = createTestDb();
const sentAlerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void sentAlerts.push(a) },
  now: () => new Date(),
};
const SECRET = 'ws_test_webhook_secret_for_tests';
const REGION = { 'x-dev-region': 'US-NC' };

type Call = { method: string; path: string; headers: Record<string, string>; body: Record<string, unknown> };
const calls: Call[] = [];
let refuseCharge = false;
/** Whop is rate limiting quotes (600 a minute per operation, for the whole business). */
let quotesLimited = false;
/** Whop answers 200 to the charge but with no payment in it (a shape we can't read). */
let answerWithoutPayment = false;
/** Whop's answer to the charge itself: 'limited' (429, turned away), 'down' (500), 'slow' (no answer: the request fails). */
let chargeTrouble: 'limited' | 'down' | 'slow' | null = null;
/** What Whop's own payment list says was paid (GET /payments), newest first. */
let paidAtWhop: Record<string, unknown>[] = [];
/** Whop's own lists of refunds (GET /refunds) and disputes (GET /disputes), newest first, as Whop shapes them. */
let refundsAtWhop: Record<string, unknown>[] = [];
let disputesAtWhop: Record<string, unknown>[] = [];
/** Whop's refund list is down (a 500). */
let refundsDown = false;
/** Every other payment Whop has (GET /payments/:id answers 404 for any it doesn't). */
const madeAtWhop = new Map<string, Record<string, unknown>>();
/** Whop has this payment, paid and not refunded: what a payment.succeeded webhook says. */
const knownAtWhop = (id: string, over: Record<string, unknown> = {}) => void madeAtWhop.set(id, { id, status: 'paid', refunded_amount: { amount: '0.00', currency: 'usd' }, ...over });
const rawFakeWhop = async (url: string, init: RequestInit): Promise<Response> => {
  const c: Call = {
    method: init.method ?? 'GET',
    path: url.replace(/^https:\/\/sandbox-api\.whop\.com\/api\/v1/, ''),
    headers: init.headers as Record<string, string>,
    body: init.body ? JSON.parse(init.body as string) : {},
  };
  calls.push(c);
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
  if (c.path === '/checkout_configurations') return json({ id: 'ch_1', purchase_url: 'https://whop.com/checkout/ch_1' });
  if (c.path === '/payment_quotes' && quotesLimited) return json({ error: { type: 'rate_limit', message: 'Too many requests' } }, 429);
  if (c.path === '/payment_quotes') {
    // 7.25% sales tax: on top of an exclusive price, inside an inclusive one.
    const v = c.body.variant as { initial_price: number; override_tax_type?: string };
    const total = v.override_tax_type === 'inclusive' ? v.initial_price : v.initial_price * 1.0725;
    return json({ id: `pq_${calls.length}`, total: { amount: total.toFixed(2), currency: 'usd' } });
  }
  if (c.method === 'GET' && c.path.startsWith('/payments?')) {
    // Whop's list filters: our account, paid only, since a time, newest paid first.
    const q = new URL(`https://x${c.path}`).searchParams;
    if (q.get('account_id') !== 'biz_ours' || q.get('statuses[]') !== 'paid' || q.get('order') !== 'paid_at' || Number.isNaN(Date.parse(q.get('created_after') ?? ''))) return json({ error: { message: 'bad list query' } }, 400);
    return json({ data: paidAtWhop, page_info: { has_next_page: false, end_cursor: null } });
  }
  const list = /^\/(refunds|disputes)\?/.exec(c.path);
  if (c.method === 'GET' && list) {
    // Whop's list filters: our account, since a time, by creation, a hundred at most a page.
    const q = new URL(`https://x${c.path}`).searchParams;
    const since = Date.parse(q.get('created_after') ?? '');
    if (q.get('account_id') !== 'biz_ours' || Number.isNaN(since) || q.get('order') !== 'created_at' || Number(q.get('first') ?? 20) > 100) return json({ error: { type: 'bad_request', message: 'bad list query' } }, 400);
    if (list[1] === 'refunds' && refundsDown) return json({ error: { type: 'api_error', message: 'Something went wrong' } }, 500);
    const rows = (list[1] === 'refunds' ? refundsAtWhop : disputesAtWhop).filter((r) => Date.parse(String(r.created_at)) >= since);
    return json({ data: rows, page_info: { has_next_page: false, has_previous_page: false, end_cursor: null, start_cursor: null } });
  }
  // One payment, and refunding one (Whop answers a refund with the payment, refunded).
  const one = /^\/payments\/(pay_[A-Za-z0-9_]+)(\/refund)?$/.exec(c.path);
  if (one) {
    const found = paidAtWhop.find((p) => p.id === one[1]) ?? madeAtWhop.get(one[1]!);
    if (!found) return json({ error: { type: 'not_found', message: 'Payment not found' } }, 404);
    if (c.method === 'POST' && one[2]) found.refunded_amount = found.subtotal;
    return json(found);
  }
  if (c.path === '/payments' && answerWithoutPayment) return json({ status: 'pending' });
  if (c.path === '/payments' && chargeTrouble === 'limited') return json({ error: { type: 'rate_limit', message: 'Too many requests' } }, 429);
  if (c.path === '/payments' && chargeTrouble === 'down') return json({ error: { type: 'api_error', message: 'Something went wrong' } }, 500);
  if (c.path === '/payments' && chargeTrouble === 'slow') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  if (c.path === '/payments' && refuseCharge) return json({ error: { type: 'invalid_request', message: 'Your card was declined.' } }, 400);
  if (c.path === '/payments') {
    const made = { id: `pay_${calls.length}`, status: 'pending', client_secret: 'secret_1', refunded_amount: { amount: '0.00', currency: 'usd' } };
    madeAtWhop.set(made.id, made);
    return json(made);
  }
  return json({ error: { message: `fake Whop has no ${c.method} ${c.path}` } }, 404);
};
const fakeWhop = withWhopContract(rawFakeWhop, { apiKey: 'whop_test', primaryAccountId: 'biz_ours' }).fetch;

let app: FastifyInstance;
let whop: PaymentsProvider;
beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  whop = whopPayments({ env: 'sandbox', apiKey: 'whop_test', accountId: 'biz_ours', returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.test/wallet/return' }, fetch: fakeWhop });
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: whop,
    paymentProviders: [whop],
    whopWebhookSecrets: [SECRET],
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
  });
});
afterAll(async () => {
  await app.close();
  await handle.close();
});

async function newPlayer() {
  const email = `${randomUUID()}@test.local`;
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: 'correct horse battery' }, headers: REGION });
  const token: string = (await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION })).json().token;
  const h = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, ...extra });
  await app.inject({ method: 'PUT', url: '/me/eligibility', headers: h(), payload: { region: 'NC', acceptTerms: true } });
  await app.inject({ method: 'PUT', url: '/me/profile', headers: h(), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
  await app.inject({ method: 'PUT', url: '/me/address', headers: h(), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
  return { h, email };
}
type Player = Awaited<ReturnType<typeof newPlayer>>;

async function openDeposit(p: Player, amountCents = '2500'): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: p.h({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents } });
  expect(res.statusCode).toBe(200);
  return res.json().deposit.id;
}
const quote = (p: Player, id: string) => app.inject({ method: 'POST', url: `/wallet/deposits/${id}/apple-pay/quote`, headers: p.h() });
/** Whop's own quote id inside the one the app is given (signed with its amount and player). */
const whopQuote = (signed: string) => signed.split('~')[0];
const pay = (p: Player, id: string, quoteId: string, confirmationToken = 'ctok_sheet1') =>
  app.inject({ method: 'POST', url: `/wallet/deposits/${id}/apple-pay`, headers: p.h(), payload: { quoteId, confirmationToken } });
const balance = async (p: Player) => (await app.inject({ method: 'GET', url: '/wallet', headers: p.h() })).json().balanceCents;

describe('Apple Pay deposits', () => {
  it('prices the amount plus sales tax, charges the token at that price, and credits the amount by webhook', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p);

    const q = await quote(p, id);
    expect(q.statusCode).toBe(200);
    // The sheet shows what is charged: $25 plus the NC sales tax (the player pays it).
    expect(q.json()).toEqual({ quoteId: expect.stringMatching(/^pq_[^~]+~\d+~[\w-]+$/), totalCents: '2681', accountId: 'biz_ours', environment: 'sandbox' });
    expect(calls.at(-1)!.body).toMatchObject({ shipping_address: { line1: '1 Franklin St', state: 'NC', postal_code: '27514', country: 'US' } });

    const charged = await pay(p, id, q.json().quoteId);
    expect(charged.json()).toEqual({ status: 'pending', clientSecret: 'secret_1' });
    const charge = calls.at(-1)!;
    expect(charge.path).toBe('/payments');
    expect(charge.body).toMatchObject({ confirmation_token: 'ctok_sheet1', quote_id: whopQuote(q.json().quoteId), metadata: { deposit_id: id } });
    // Nothing is credited until Whop says it's paid.
    expect(await balance(p)).toBe('0');

    knownAtWhop('pay_ap1');
    const paidBody = JSON.stringify({
      id: `evt_${randomUUID()}`,
      type: 'payment.succeeded',
      data: { id: 'pay_ap1', status: 'paid', payment_method_type: 'apple_pay', currency: 'usd', metadata: { deposit_id: id }, subtotal: { amount: '25.00', currency: 'usd' }, total: { amount: '26.81', currency: 'usd' } },
    });
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(paidBody, SECRET), payload: paidBody })).statusCode).toBe(200);
    // The amount is credited; the tax went to the state.
    expect(await balance(p)).toBe('2500');

    // A settled deposit can't be charged again.
    expect((await quote(p, id)).json().error.code).toBe('INVALID_STATE');
    expect((await pay(p, id, q.json().quoteId, 'ctok_sheet2')).json().error.code).toBe('INVALID_STATE');
    expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });
  });

  it("refuses someone else's deposit and anything that isn't a wallet token", async () => {
    const owner = await newPlayer();
    const other = await newPlayer();
    const id = await openDeposit(owner);
    expect((await quote(other, id)).json().error.code).toBe('NOT_FOUND');
    expect((await pay(other, id, 'pq_1')).json().error.code).toBe('NOT_FOUND');
    expect((await pay(owner, id, 'pq_1', 'pay_notatoken')).statusCode).toBe(400);
  });

  it('tells the apps the wallet sheet is on (no quote is asked for otherwise)', async () => {
    const p = await newPlayer();
    const w = (await app.inject({ method: 'GET', url: '/wallet', headers: p.h() })).json();
    expect(w.depositMethods).toEqual(['card', 'wallet']);
  });

  it('web: quotes the amount before any deposit exists, then the deposit is charged at that quote', async () => {
    const p = await newPlayer();
    const q = await app.inject({ method: 'POST', url: '/wallet/deposit/quote', headers: p.h(), payload: { amountCents: '5000' } });
    expect(q.json()).toEqual({ quoteId: expect.stringMatching(/^pq_[^~]+~\d+~[\w-]+$/), totalCents: '5363', accountId: 'biz_ours', environment: 'sandbox' });
    const id = await openDeposit(p, '5000');
    expect((await pay(p, id, q.json().quoteId, 'ctok_web')).json()).toEqual({ status: 'pending', clientSecret: 'secret_1' });
    expect(calls.at(-1)!.body).toMatchObject({ quote_id: whopQuote(q.json().quoteId), metadata: { deposit_id: id }, variant: { initial_price: 50 } });

    const outOfRange = await app.inject({ method: 'POST', url: '/wallet/deposit/quote', headers: p.h(), payload: { amountCents: '500' } });
    expect(outOfRange.json().error.code).toBe('VALIDATION');
  });

  it('a quote pays only the amount and the player it was made for: a $10 quote never pays a $2,500 deposit', async () => {
    const p = await newPlayer();
    const cheap = (await app.inject({ method: 'POST', url: '/wallet/deposit/quote', headers: p.h(), payload: { amountCents: '1000' } })).json().quoteId as string;
    const big = await openDeposit(p, '250000');
    const before = calls.length;
    const refused = await pay(p, big, cheap, 'ctok_cheap');
    expect(refused.json().error).toMatchObject({ code: 'VALIDATION', message: 'That price is out of date. Try again.' });
    // Whop's bare id, a changed amount, a forged signature, another player's quote: all refused, nothing charged.
    const [id, , sig] = cheap.split('~');
    for (const forged of [id!, `${id}~250000~${sig}`, `${id}~250000~${'A'.repeat(sig!.length)}`]) {
      expect((await pay(p, big, forged, 'ctok_forged')).json().error.code).toBe('VALIDATION');
    }
    const other = await newPlayer();
    const theirs = (await app.inject({ method: 'POST', url: '/wallet/deposit/quote', headers: other.h(), payload: { amountCents: '250000' } })).json().quoteId as string;
    expect((await pay(p, big, theirs, 'ctok_theirs')).json().error.code).toBe('VALIDATION');
    expect(calls.slice(before).filter((c) => c.path === '/payments')).toEqual([]);
  });

  it('web: no quote until the first deposit details are in (the card checkout asks for them)', async () => {
    const email = `${randomUUID()}@test.local`;
    const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: 'correct horse battery' }, headers: REGION });
    const token: string = (await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION })).json().token;
    const h = { authorization: `Bearer ${token}`, ...REGION };
    await app.inject({ method: 'PUT', url: '/me/eligibility', headers: h, payload: { region: 'NC', acceptTerms: true } });
    const before = calls.length;
    const q = await app.inject({ method: 'POST', url: '/wallet/deposit/quote', headers: h, payload: { amountCents: '2500' } });
    expect(q.json().error.code).toMatch(/IDENTITY_DETAILS_REQUIRED|PROFILE/);
    expect(calls.length).toBe(before);
  });

  it('a declined wallet leaves the deposit open to pay another way', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    const q = (await quote(p, id)).json();
    refuseCharge = true;
    try {
      const res = await pay(p, id, q.quoteId);
      expect(res.statusCode).toBe(402);
      expect(res.json().error).toMatchObject({ code: 'PAYMENT_DECLINED', message: "That payment didn't go through. Try again or pay by card." });
    } finally {
      refuseCharge = false;
    }
    // Still pending: the card checkout (or Apple Pay again) can pay it.
    expect((await app.inject({ method: 'GET', url: `/wallet/deposits/${id}`, headers: p.h() })).json().deposit.status).toBe('pending');
    expect((await pay(p, id, (await quote(p, id)).json().quoteId, 'ctok_again')).json().status).toBe('pending');
  });

  it('Whop rate limiting quotes reads as busy for a moment, not as a crash', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    quotesLimited = true;
    try {
      const res = await quote(p, id);
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toMatchObject({ code: 'BUSY', details: { reason: 'provider' } });
    } finally {
      quotesLimited = false;
    }
    expect((await quote(p, id)).statusCode).toBe(200);
  });

  it('only a refusal from Whop reads as declined: busy is "try again", no answer is "couldn\'t confirm" (never an invitation to pay twice)', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    const tryWith = async (trouble: typeof chargeTrouble, ctok: string) => {
      chargeTrouble = trouble;
      try {
        return await pay(p, id, (await quote(p, id)).json().quoteId, ctok);
      } finally {
        chargeTrouble = null;
      }
    };
    // Turned away before anything was charged: busy for a moment.
    const limited = await tryWith('limited', 'ctok_limited');
    expect(limited.statusCode).toBe(503);
    expect(limited.json().error).toMatchObject({ code: 'BUSY' });
    // Whop failing on its side, or no answer in time: it may have charged.
    for (const [trouble, ctok] of [['down', 'ctok_down'], ['slow', 'ctok_slow']] as const) {
      const res = await tryWith(trouble, ctok);
      expect(res.statusCode, trouble).toBe(502);
      expect(res.json().error).toMatchObject({ code: 'PAYMENT_UNCONFIRMED', message: "We couldn't confirm that payment yet. If it went through, it's added within 10 minutes." });
    }
  });

  it('a wallet charge that fails without a refusal from Whop tells ops; a decline does not', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    sentAlerts.length = 0;
    refuseCharge = true;
    try {
      expect((await pay(p, id, (await quote(p, id)).json().quoteId)).statusCode).toBe(402);
    } finally {
      refuseCharge = false;
    }
    // A card declined is Whop's refusal: whopClient tells ops, not this route.
    expect(sentAlerts.map((a) => a.code)).not.toContain('DEPOSIT_WALLET_PAY_FAILED');
    // It is recorded on the deposit, like a card declined at checkout, for the decline watch.
    const [row] = await handle.db.select({ failureReason: schema.deposits.failureReason, status: schema.deposits.status }).from(schema.deposits).where(eq(schema.deposits.id, id));
    expect(row).toMatchObject({ status: 'pending', failureReason: expect.stringMatching(/.+/) });
    answerWithoutPayment = true;
    try {
      expect((await pay(p, id, (await quote(p, id)).json().quoteId, 'ctok_odd')).statusCode).toBe(502);
    } finally {
      answerWithoutPayment = false;
    }
    expect(sentAlerts.filter((a) => a.code === 'DEPOSIT_WALLET_PAY_FAILED')).toEqual([expect.objectContaining({ severity: 'warning', data: expect.objectContaining({ depositId: id }) })]);
  });
});

describe('a paid deposit whose webhook never arrived', () => {
  const quiet = { info() {}, error() {}, warn() {} } as never;
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const paid = (id: string, depositId: string, subtotal: string, paidMinutesAgo: number, over: Record<string, unknown> = {}) => ({
    id,
    // Whop's payments carry the account they were taken on.
    account_id: 'biz_ours',
    status: 'paid',
    substatus: 'succeeded',
    currency: 'usd',
    paid_at: minutesAgo(paidMinutesAgo),
    created_at: minutesAgo(paidMinutesAgo + 1),
    metadata: { deposit_id: depositId },
    subtotal: { amount: subtotal, currency: 'usd' },
    refunded_amount: { amount: '0.00', currency: 'usd' },
    ...over,
  });
  const watch = async () => {
    const alerts: Alert[] = [];
    const out = await creditMissedDeposits({ ...ctx, alerts: { send: (a) => void alerts.push(a) } }, whop, quiet);
    return { out, alerts };
  };

  it('is credited from Whop\'s own payment list after ten minutes, once, and ops are told the webhook is failing', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '2000');
    // The player paid; no webhook came. A few minutes in, the webhook may still be on its way.
    paidAtWhop = [paid('pay_missed1', id, '20.00', 4)];
    expect((await watch()).out).toMatchObject({ seen: 1, waiting: 1, credited: 0, unresolved: 0 });
    expect(await balance(p)).toBe('0');
    // Ten minutes on: credited, with the same amount check the webhook has.
    paidAtWhop = [paid('pay_missed1', id, '20.00', 11)];
    const first = await watch();
    expect(first.out).toMatchObject({ seen: 1, credited: 1, unresolved: 0, missed: ['pay_missed1'] });
    expect(await balance(p)).toBe('2000');
    expect(first.alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical DEPOSIT_CREDITED_WITHOUT_WEBHOOK']);
    expect(first.alerts[0]!.message).toContain('$20.00');
    // The next ticks, and the webhook if it turns up late: nothing more, never credited twice.
    const again = await watch();
    expect(again.alerts).toEqual([]);
    expect(again.out).toMatchObject({ alreadyCredited: 1, credited: 0, missed: [] });
    knownAtWhop('pay_missed1');
    const late = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payment.succeeded', data: { id: 'pay_missed1', status: 'paid', currency: 'usd', metadata: { deposit_id: id }, subtotal: { amount: '20.00', currency: 'usd' } } });
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(late, SECRET), payload: late })).statusCode).toBe(200);
    expect(await balance(p)).toBe('2000');
    expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });
  });

  it('leaves alone what the webhook credited, what was refunded, and payments for no deposit of ours', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1500');
    knownAtWhop('pay_normal1');
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payment.succeeded', data: { id: 'pay_normal1', status: 'paid', currency: 'usd', metadata: { deposit_id: id }, subtotal: { amount: '15.00', currency: 'usd' } } });
    await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body });
    const refunded = await openDeposit(p, '1000');
    paidAtWhop = [
      paid('pay_normal1', id, '15.00', 30),
      paid('pay_refunded1', refunded, '10.00', 30, { refunded_amount: { amount: '10.00', currency: 'usd' } }),
      paid('pay_elsewhere1', randomUUID(), '10.00', 30),
      paid('pay_nodeposit1', 'not-a-deposit', '10.00', 30, { metadata: {} }),
    ];
    const { out, alerts } = await watch();
    expect(out).toMatchObject({ seen: 2, alreadyCredited: 1, unknown: 1, credited: 0, unresolved: 0, missed: [] });
    expect(alerts).toEqual([]);
    expect(await balance(p)).toBe('1500');
  });

  it("never credits a payment a player took on their own sub-account, naming their deposit", async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '2500');
    paidAtWhop = [paid('pay_own_sub1', id, '25.00', 30, { account_id: 'biz_player_sub' })];
    const { out } = await watch();
    expect(out).toMatchObject({ seen: 0, credited: 0 });
    expect(await balance(p)).toBe('0');
  });

  it('a payment refunded at Whop before its credit landed is never credited, however often Whop retries it', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    // The paid webhook was missed (a deploy), ops refunded the player in Whop; then Whop retries the old event.
    knownAtWhop('pay_refundedfirst', { refunded_amount: { amount: '10.00', currency: 'usd' } });
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payment.succeeded', data: { id: 'pay_refundedfirst', status: 'paid', currency: 'usd', metadata: { deposit_id: id }, subtotal: { amount: '10.00', currency: 'usd' } } });
    sentAlerts.length = 0;
    for (let i = 0; i < 3; i++) expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body })).statusCode).toBe(200);
    expect(await balance(p)).toBe('0');
    expect((await app.inject({ method: 'GET', url: `/wallet/deposits/${id}`, headers: p.h() })).json().deposit.status).toBe('failed');
    expect(sentAlerts.filter((a) => a.severity === 'critical').map((a) => a.code)).toEqual(['DEPOSIT_REFUNDED_BEFORE_CREDIT']);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('a second payment for a credited deposit, its webhook lost, is refunded and ops are told', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1200');
    knownAtWhop('pay_first2');
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payment.succeeded', data: { id: 'pay_first2', status: 'paid', currency: 'usd', metadata: { deposit_id: id }, subtotal: { amount: '12.00', currency: 'usd' } } });
    await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body });
    expect(await balance(p)).toBe('1200');
    // The player paid again on the same deposit (two tabs); that webhook never came. Until 2026-12-13
    // the watch counted this as "already credited" and nobody refunded it.
    paidAtWhop = [paid('pay_first2', id, '12.00', 40), paid('pay_second2', id, '12.00', 30)];
    const first = await watch();
    expect(first.out).toMatchObject({ alreadyCredited: 1, credited: 0, unresolved: 1, missed: ['pay_second2'] });
    expect(first.alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical DEPOSIT_PAID_TWICE']);
    expect(calls.some((c) => c.method === 'POST' && c.path === '/payments/pay_second2/refund')).toBe(true);
    expect(await balance(p)).toBe('1200');
    // Refunded at Whop now: the next tick leaves it alone.
    const again = await watch();
    expect(again.alerts).toEqual([]);
    expect(again.out).toMatchObject({ alreadyCredited: 1, unresolved: 0, missed: [] });
    paidAtWhop = [];
  });

  it('never credits a different amount: ops are told, once, and it stays uncredited', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '5000');
    paidAtWhop = [paid('pay_wrong1', id, '5.00', 20)];
    // Looking only (ops deposit:check --dry-run): found, nothing done, nobody told.
    const alerts: Alert[] = [];
    expect(await creditMissedDeposits({ ...ctx, alerts: { send: (a) => void alerts.push(a) } }, whop, quiet, { dryRun: true })).toMatchObject({ credited: 0, unresolved: 1, missed: ['pay_wrong1'] });
    expect(alerts).toEqual([]);
    const first = await watch();
    expect(first.out).toMatchObject({ credited: 0, unresolved: 1 });
    expect(first.alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical DEPOSIT_AMOUNT_MISMATCH', 'critical DEPOSIT_PAID_NOT_CREDITED']);
    expect(first.alerts[1]!.message).toContain('pay_wrong1');
    expect(await balance(p)).toBe('0');
    // Five minutes later: not said again (it repeats after six hours).
    expect((await watch()).alerts).toEqual([]);
    paidAtWhop = [];
  });
});

describe('ops deposit:credit: one payment, by hand, whatever its age (M9)', () => {
  const quiet = { info() {}, error() {}, warn() {} } as never;
  const admin = { type: 'system' as const, name: 'test' };
  const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
  const atWhop = (id: string, depositId: string, subtotal: string, over: Record<string, unknown> = {}) =>
    void madeAtWhop.set(id, {
      id,
      account_id: 'biz_ours',
      status: 'paid',
      currency: 'usd',
      paid_at: daysAgo(5),
      created_at: daysAgo(5),
      metadata: { deposit_id: depositId },
      subtotal: { amount: subtotal, currency: 'usd' },
      refunded_amount: { amount: '0.00', currency: 'usd' },
      ...over,
    });
  const credit = (paymentId: string) => creditPaymentByHand(ctx, whop, quiet, admin, paymentId);

  it('credits a payment from five days ago (past the 48-hour watch), once', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '3000');
    atWhop('pay_old1', id, '30.00');
    expect(await credit('pay_old1')).toMatchObject({ outcome: 'credited', depositId: id });
    expect(await balance(p)).toBe('3000');
    expect(await credit('pay_old1')).toMatchObject({ outcome: 'already' });
    expect(await balance(p)).toBe('3000');
    expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });
  });

  it('opens a deposit closed uncredited when its payment stands, and credits it', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1500');
    await failDeposit(ctx, id, 'checkout expired');
    atWhop('pay_closed1', id, '15.00');
    expect(await credit('pay_closed1')).toMatchObject({ outcome: 'credited' });
    expect(await balance(p)).toBe('1500');
  });

  it('never credits a refunded payment, a different amount, a payment of another account, or a second payment for a credited deposit', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '2000');
    await failDeposit(ctx, id, 'checkout expired');
    atWhop('pay_refunded9', id, '20.00', { refunded_amount: { amount: '20.00', currency: 'usd' } });
    await expect(credit('pay_refunded9')).rejects.toThrow(/refunded/);
    atWhop('pay_wrong9', id, '2.00');
    await expect(credit('pay_wrong9')).rejects.toThrow(/\$2\.00/);
    atWhop('pay_sub9', id, '20.00', { account_id: 'biz_player_sub' });
    await expect(credit('pay_sub9')).rejects.toThrow(/not paid on our account|doesn't show/);
    await expect(credit('pay_nowhere9')).rejects.toThrow();
    // None of those opened the closed deposit.
    expect((await app.inject({ method: 'GET', url: `/wallet/deposits/${id}`, headers: p.h() })).json().deposit.status).toBe('failed');
    atWhop('pay_first9', id, '20.00');
    await credit('pay_first9');
    atWhop('pay_second9', id, '20.00');
    await expect(credit('pay_second9')).rejects.toThrow(/second payment/);
    expect(await balance(p)).toBe('2000');
  });
});

describe('a refund or chargeback made at Whop whose webhook never arrived (M5)', () => {
  const quiet = { info() {}, error() {}, warn() {} } as never;
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const money = (amount: string) => ({ amount, currency: 'usd', decimals: 2, display_decimals: 2 });
  /** A refund as Whop lists it (GET /refunds, API version 2026-12-04). */
  const refund = (id: string, paymentId: string, amount: string, minutes: number, over: Record<string, unknown> = {}) => ({
    id,
    account_id: 'biz_ours',
    payment_id: paymentId,
    amount: money(amount),
    original_amount: money(amount),
    status: 'succeeded',
    provider: 'stripe',
    reason: 'requested_by_customer',
    failure_reason: null,
    failure_message: null,
    metadata: null,
    reference_status: 'pending',
    reference_type: null,
    reference_value: null,
    visa_rdr: false,
    created_at: minutesAgo(minutes),
    provider_created_at: minutesAgo(minutes),
    updated_at: minutesAgo(minutes),
    ...over,
  });
  /** A dispute as Whop lists it (GET /disputes): its amount is a number of dollars, the payment nested. */
  const dispute = (id: string, paymentId: string, amount: number, minutes: number, over: Record<string, unknown> = {}) => ({
    id,
    account_id: 'biz_ours',
    amount,
    currency: 'usd',
    status: 'needs_response',
    inquiry: false,
    reason: 'fraudulent',
    acceptable: true,
    fee_charged: true,
    payment: { id: paymentId, amount: amount * 1.0725, currency: 'usd', created_at: minutesAgo(minutes + 60) },
    created_at: minutesAgo(minutes),
    ...over,
  });
  /** A player with a deposit credited by its webhook, and the payment's id. */
  const credited = async (cents: string) => {
    const p = await newPlayer();
    const id = await openDeposit(p, cents);
    const paymentId = `pay_${randomBytes(6).toString('hex')}`;
    knownAtWhop(paymentId);
    const subtotal = (Number(cents) / 100).toFixed(2);
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payment.succeeded', data: { id: paymentId, account_id: 'biz_ours', status: 'paid', currency: 'usd', metadata: { deposit_id: id }, subtotal: { amount: subtotal, currency: 'usd' } } });
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body })).statusCode).toBe(200);
    expect(await balance(p)).toBe(cents);
    return { p, depositId: id, paymentId };
  };
  const webhook = (type: string, data: Record<string, unknown>) => {
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, account_id: 'biz_ours', data });
    return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body });
  };
  const watch = async (provider: PaymentsProvider = whop) => {
    const alerts: Alert[] = [];
    const out = await applyMissedReversals({ ...ctx, alerts: { send: (a) => void alerts.push(a) } }, provider, quiet);
    return { out, alerts };
  };
  const onHold = async (depositId: string) => {
    const [dep] = await handle.db.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
    const [u] = await handle.db.select({ at: schema.users.paymentsHoldAt }).from(schema.users).where(eq(schema.users.id, dep!.userId));
    return u!.at !== null;
  };
  const ledgerOk = async () => expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });

  it('a refund the webhook missed is taken back once, ops are told, and nothing more happens however often it is seen', async () => {
    const { p, depositId, paymentId } = await credited('2000');
    // Made in Whop's dashboard; its webhook never came. A few minutes in it may still be on its way.
    refundsAtWhop = [refund('rf_missed1', paymentId, '20.00', 4)];
    expect((await watch()).out).toMatchObject({ seen: 1, waiting: 1, applied: 0 });
    expect(await balance(p)).toBe('2000');
    refundsAtWhop = [refund('rf_missed1', paymentId, '20.00', 11)];
    const first = await watch();
    expect(first.out).toMatchObject({ seen: 1, applied: 1, unresolved: 0, missed: ['rf_missed1'] });
    expect(await balance(p)).toBe('0');
    expect(first.alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical DEPOSIT_REVERSED', 'critical DEPOSIT_REVERSED_WITHOUT_WEBHOOK']);
    expect(first.alerts[1]!.message).toContain('$20.00');
    expect(first.alerts[1]!.message).toContain('rf_missed1');
    expect(await onHold(depositId)).toBe(true);
    // The next tick: nothing. The webhook turning up late: nothing either.
    const again = await watch();
    expect(again.out).toMatchObject({ alreadyApplied: 1, applied: 0, missed: [] });
    expect(again.alerts).toEqual([]);
    sentAlerts.length = 0;
    expect((await webhook('refund.created', { id: 'rf_missed1', payment_id: paymentId, status: 'succeeded', amount: money('20.00') })).statusCode).toBe(200);
    expect(sentAlerts).toEqual([]);
    expect(await balance(p)).toBe('0');
    refundsAtWhop = [];
    await ledgerOk();
  });

  it('one the webhook already took back is left alone, and so are refunds that moved no money, on no deposit of ours, or on a sub-account', async () => {
    const { p, paymentId } = await credited('2000');
    expect((await webhook('refund.created', { id: 'rf_hooked1', payment_id: paymentId, status: 'succeeded', amount: money('5.00') })).statusCode).toBe(200);
    expect(await balance(p)).toBe('1500');
    refundsAtWhop = [
      refund('rf_hooked1', paymentId, '5.00', 30),
      refund('rf_failed1', paymentId, '5.00', 30, { status: 'failed', failure_reason: 'charge_disputed' }),
      refund('rf_pending1', paymentId, '5.00', 30, { status: 'pending' }),
      refund('rf_nodeposit1', 'pay_notadeposit1', '5.00', 30),
      refund('rf_sub1', paymentId, '5.00', 30, { account_id: 'biz_player_sub' }),
    ];
    const { out, alerts } = await watch();
    expect(out).toMatchObject({ seen: 2, alreadyApplied: 1, notOurs: 1, applied: 0, missed: [] });
    expect(alerts).toEqual([]);
    expect(await balance(p)).toBe('1500');
    refundsAtWhop = [];
    await ledgerOk();
  });

  it('a chargeback the webhook missed is taken back once; inquiries and disputes already won move nothing', async () => {
    const a = await credited('2500');
    const b = await credited('1000');
    const c = await credited('1000');
    disputesAtWhop = [
      dispute('dspt_missed1', a.paymentId, 25, 30),
      dispute('dspt_inquiry1', b.paymentId, 10, 30, { inquiry: true, status: 'warning_needs_response' }),
      dispute('dspt_won1', c.paymentId, 10, 30, { status: 'won' }),
    ];
    const first = await watch();
    expect(first.out).toMatchObject({ seen: 1, applied: 1, missed: ['dspt_missed1'] });
    expect(first.alerts.map((x) => x.code)).toEqual(['DEPOSIT_REVERSED', 'DEPOSIT_REVERSED_WITHOUT_WEBHOOK']);
    expect(first.alerts[1]!.message).toContain('chargeback');
    expect(await balance(a.p)).toBe('0');
    expect(await balance(b.p)).toBe('1000');
    expect(await balance(c.p)).toBe('1000');
    // Seen again, and its webhook arriving after all: taken once.
    expect((await watch()).alerts).toEqual([]);
    sentAlerts.length = 0;
    expect((await webhook('dispute.created', { id: 'dspt_missed1', account_id: 'biz_ours', payment: { id: a.paymentId }, amount: 25, status: 'needs_response' })).statusCode).toBe(200);
    expect(sentAlerts).toEqual([]);
    expect(await balance(a.p)).toBe('0');
    disputesAtWhop = [];
    await ledgerOk();
  });

  it('a refund on a deposit a chargeback already took back in full: ops are told once, nothing is taken twice', async () => {
    const { p, paymentId } = await credited('1000');
    expect((await webhook('dispute.created', { id: 'dspt_full2', account_id: 'biz_ours', payment: { id: paymentId }, amount: 10, status: 'needs_response' })).statusCode).toBe(200);
    expect(await balance(p)).toBe('0');
    refundsAtWhop = [refund('rf_overlap2', paymentId, '10.00', 30)];
    const first = await watch();
    expect(first.out).toMatchObject({ applied: 0, unresolved: 1, missed: ['rf_overlap2'] });
    expect(first.alerts.map((x) => `${x.severity} ${x.code}`)).toEqual(['critical CHARGEBACK_OPENED']);
    expect((await watch()).alerts).toEqual([]);
    expect(await balance(p)).toBe('0');
    refundsAtWhop = [];
    await ledgerOk();
  });

  it("Whop's list failing is never silent: whopClient tells ops what Whop said, and the tick's step fails", async () => {
    const told: Alert[] = [];
    const watched = whopPayments({ env: 'sandbox', apiKey: 'whop_test', accountId: 'biz_ours', returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.test/wallet/return' }, fetch: fakeWhop, onError: whopErrorAlerts({ send: (a) => void told.push(a) }) });
    refundsDown = true;
    try {
      await expect(watch(watched)).rejects.toThrow(/Whop error 500/);
    } finally {
      refundsDown = false;
    }
    await new Promise((r) => setTimeout(r, 0));
    expect(told).toEqual([expect.objectContaining({ code: 'WHOP_ERROR', data: expect.objectContaining({ method: 'GET', path: '/refunds', status: 500 }) })]);
  });
});
