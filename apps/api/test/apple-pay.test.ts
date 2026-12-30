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
import { eq, like } from 'drizzle-orm';
import { checkLedgerInvariants, ensureSystemAccounts, failDeposit, type Alert, type CoreContext, type PaymentsProvider } from '@rip/core';
import { buildApp } from '../src/app';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { whopErrorAlerts, whopPayments } from '../src/whop';
import { applyMissedReversals } from '../src/reversal-watch';
import { creditMissedDeposits, creditPaymentByHand } from '../src/deposit-watch';
import { REFUNDED_BEFORE_CREDIT, creditDepositPayment } from '../src/deposit-credit';
import { testIdentity } from './identity-keys';
import { withWhopContract } from './whop-contract';
import { whopSignedHeaders } from './whop-sign';

const handle = createTestDb();
/** The API's clock against the real one (the shared wallet quotes and their 429 pause are timed). */
let clockSkewMs = 0;
const sentAlerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void sentAlerts.push(a) },
  now: () => new Date(Date.now() + clockSkewMs),
};
const SECRET = 'ws_test_webhook_secret_for_tests';
const REGION = { 'x-dev-region': 'US-NC' };

type Call = { method: string; path: string; headers: Record<string, string>; body: Record<string, unknown> };
const calls: Call[] = [];
let refuseCharge = false;
/** Whop answers the charge with HTTP 200 and a payment whose status is `failed` (a decline that is not an error). */
let failCharge: false | 'reason' | 'bare' = false;
/** Whop is rate limiting quotes (600 a minute per operation, for the whole business). */
let quotesLimited = false;
/** Whop answers 200 to the charge but with no payment in it (a shape we can't read). */
let answerWithoutPayment = false;
/** Whop's answer to the charge itself: 'limited' (429, turned away), 'down' (500), 'slow' (no answer: the request fails). */
let chargeTrouble: 'limited' | 'down' | 'slow' | null = null;
/** What Whop's own payment list says was paid (GET /payments), newest first. */
let paidAtWhop: Record<string, unknown>[] = [];
/** Pages of that list asked for. */
let paidListCalls = 0;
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
    // Whop's list as the real one answers: our account, paid only, created inside the window asked
    // for, newest created first, a hundred a page at most, the next page by cursor.
    const q = new URL(`https://x${c.path}`).searchParams;
    const since = Date.parse(q.get('created_after') ?? '');
    const until = q.has('created_before') ? Date.parse(q.get('created_before')!) : Infinity;
    const first = Number(q.get('first') ?? 20);
    if (q.get('account_id') !== 'biz_ours' || q.get('statuses[]') !== 'paid' || q.get('order') !== 'created_at' || q.get('direction') !== 'desc' || Number.isNaN(since) || Number.isNaN(until) || !(first >= 1 && first <= 100)) return json({ error: { message: 'bad list query' } }, 400);
    const created = (r: Record<string, unknown>) => (typeof r.created_at === 'string' ? Date.parse(r.created_at) : Date.now());
    const rows = paidAtWhop.filter((r) => created(r) > since && created(r) < until).sort((a, b) => created(b) - created(a));
    const from = q.has('after') ? Number(q.get('after')!.replace('cur_', '')) : 0;
    if (Number.isNaN(from)) return json({ error: { message: 'bad cursor' } }, 400);
    paidListCalls++;
    const more = from + first < rows.length;
    return json({ data: rows.slice(from, from + first), page_info: { has_next_page: more, end_cursor: more ? `cur_${from + first}` : null } });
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
    if (c.method === 'POST' && one[2]) {
      // No partial_amount: Whop refunds the rest of the charge (its total: the price plus tax). Nothing left: 409.
      const charge = (found.total ?? found.subtotal) as { amount: string };
      if (Number((found.refunded_amount as { amount: string } | undefined)?.amount ?? 0) >= Number(charge.amount)) return json({ error: { type: 'conflict', message: 'Payment is already refunded' } }, 409);
      found.refunded_amount = charge;
    }
    return json(found);
  }
  if (c.path === '/payments' && answerWithoutPayment) return json({ status: 'pending' });
  if (c.path === '/payments' && chargeTrouble === 'limited') return json({ error: { type: 'rate_limit', message: 'Too many requests' } }, 429);
  if (c.path === '/payments' && chargeTrouble === 'down') return json({ error: { type: 'api_error', message: 'Something went wrong' } }, 500);
  if (c.path === '/payments' && chargeTrouble === 'slow') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  if (c.path === '/payments' && refuseCharge) return json({ error: { type: 'invalid_request', message: 'Your card was declined.' } }, 400);
  if (c.path === '/payments' && failCharge) {
    const made = { id: `pay_${calls.length}`, status: 'failed', client_secret: null, failure_message: failCharge === 'bare' ? null : 'Your card was declined.', refunded_amount: { amount: '0.00', currency: 'usd' } };
    madeAtWhop.set(made.id, made);
    return json(made);
  }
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

  const webQuote = (p: Player, amountCents: string) => app.inject({ method: 'POST', url: '/wallet/deposit/quote', headers: p.h(), payload: { amountCents } });
  const quotesAsked = (from: number) => calls.slice(from).filter((c) => c.path === '/payment_quotes');

  it('web: the sheet and its wallet button share one quote per amount: one call to Whop, however many ask at once (M14)', async () => {
    const p = await newPlayer();
    const other = await newPlayer();
    const before = calls.length;
    // The deposit sheet and the wallet button price the same amount at the same moment, and again.
    const asked = await Promise.all([webQuote(p, '5000'), webQuote(p, '5000'), webQuote(p, '5000')]);
    const again = await webQuote(p, '5000');
    for (const q of [...asked, again]) expect(q.json()).toEqual({ ...asked[0]!.json(), totalCents: '5363' });
    expect(quotesAsked(before)).toHaveLength(1);

    // Another amount, and another player, are each their own quote (signed for that amount and player).
    const dearer = await webQuote(p, '10000');
    const theirs = await webQuote(other, '5000');
    expect(dearer.json().totalCents).toBe('10725');
    expect(new Set([asked[0]!.json().quoteId, dearer.json().quoteId, theirs.json().quoteId]).size).toBe(3);
    expect(whopQuote(theirs.json().quoteId)).not.toBe(whopQuote(asked[0]!.json().quoteId));
    expect(quotesAsked(before)).toHaveLength(3);
    const id = await openDeposit(p, '5000');
    expect((await pay(p, id, theirs.json().quoteId, 'ctok_theirs2')).json().error.code).toBe('VALIDATION');

    // A new home address is a new price: never the quote made for the old one.
    await app.inject({ method: 'PUT', url: '/me/address', headers: p.h(), payload: { line1: '2 Rosemary St', city: 'Chapel Hill', region: 'NC', postalCode: '27516' } });
    const moved = await webQuote(p, '5000');
    expect(moved.json().quoteId).not.toBe(asked[0]!.json().quoteId);
    expect(calls.at(-1)!.body).toMatchObject({ shipping_address: { line1: '2 Rosemary St', postal_code: '27516' } });
    expect(quotesAsked(before)).toHaveLength(4);
  });

  it('web: a quote sent to be charged is never handed out again, and a shared quote lapses after a moment (M14)', async () => {
    const p = await newPlayer();
    const before = calls.length;
    const first = (await webQuote(p, '2500')).json().quoteId as string;
    const id = await openDeposit(p, '2500');
    expect((await pay(p, id, first, 'ctok_once')).json()).toEqual({ status: 'pending', clientSecret: 'secret_1' });
    // The button prices again after the tap: a new quote from Whop, not the spent one.
    const second = (await webQuote(p, '2500')).json().quoteId as string;
    expect(whopQuote(second)).not.toBe(whopQuote(first));
    expect(quotesAsked(before)).toHaveLength(2);
    // Unspent, it is shared for a second and no longer.
    expect((await webQuote(p, '2500')).json().quoteId).toBe(second);
    clockSkewMs = 1_001;
    try {
      expect((await webQuote(p, '2500')).json().quoteId).not.toBe(second);
    } finally {
      clockSkewMs = 0;
    }
    expect(quotesAsked(before)).toHaveLength(3);
    // Charged once, credited nothing yet: the money is where it was.
    expect(calls.slice(before).filter((c) => c.path === '/payments')).toHaveLength(1);
    expect(await balance(p)).toBe('0');
    expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });
  });

  it('web: the re-price after the wallet sheet never gets the quote about to be charged (M14)', async () => {
    const p = await newPlayer();
    const before = calls.length;
    // The order the button runs: priced, tapped and authorised, priced again 350 ms on, then charged.
    const first = (await webQuote(p, '2500')).json().quoteId as string;
    clockSkewMs = 1_500;
    try {
      const repriced = (await webQuote(p, '2500')).json().quoteId as string;
      expect(whopQuote(repriced)).not.toBe(whopQuote(first));
      const id = await openDeposit(p, '2500');
      refuseCharge = true;
      expect((await pay(p, id, first, 'ctok_tap1')).json().error.code).toBe('PAYMENT_DECLINED');
      refuseCharge = false;
      // "Try again" is armed with the re-price: a quote Whop has not been sent.
      const sent = calls.slice(before).filter((c) => c.path === '/payments').map((c) => c.body.quote_id);
      expect(sent).toEqual([whopQuote(first)]);
      expect((await pay(p, id, repriced, 'ctok_tap2')).json()).toEqual({ status: 'pending', clientSecret: 'secret_1' });
      expect(calls.at(-1)!.body).toMatchObject({ quote_id: whopQuote(repriced), metadata: { deposit_id: id } });
      // And the price after that is new again.
      const next = (await webQuote(p, '2500')).json().quoteId as string;
      expect(new Set([whopQuote(first), whopQuote(repriced), whopQuote(next)]).size).toBe(3);
    } finally {
      refuseCharge = false;
      clockSkewMs = 0;
    }
    expect(quotesAsked(before)).toHaveLength(3);
    expect(await balance(p)).toBe('0');
    expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });
  });

  it('web: Whop rate limiting quotes is asked once, then left alone: the wallet steps aside for the card (M14)', async () => {
    const p = await newPlayer();
    const other = await newPlayer();
    const before = calls.length;
    const alertsBefore = sentAlerts.length;
    // Timed in the past, so the pause is over when the clock is put back (other tests quote too).
    clockSkewMs = -60_000;
    quotesLimited = true;
    try {
      const turnedAway = await Promise.all([webQuote(p, '2500'), webQuote(p, '2500'), webQuote(other, '5000')]);
      // What the web takes quietly: no wallet button, the card checkout alone (it never retries this).
      for (const res of turnedAway) {
        expect(res.statusCode).toBe(503);
        expect(res.headers['retry-after']).toBe('5');
        expect(res.json().error).toMatchObject({ code: 'BUSY', details: { reason: 'provider' } });
      }
      const askedWhileLimited = quotesAsked(before).length;
      // The sheet and button shared one call; the other player's went out before the 429 came back, at most.
      expect(askedWhileLimited).toBeGreaterThanOrEqual(1);
      expect(askedWhileLimited).toBeLessThanOrEqual(2);
      // Whop is left alone for the next five seconds, whoever asks and whatever the amount.
      quotesLimited = false;
      clockSkewMs = -60_000 + 4_000;
      for (const res of [await webQuote(p, '2500'), await webQuote(other, '10000')]) expect(res.json().error).toMatchObject({ code: 'BUSY', details: { reason: 'provider' } });
      expect(quotesAsked(before)).toHaveLength(askedWhileLimited);

      // The card is open meanwhile: the deposit is made and its checkout opened, nothing credited.
      const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: p.h({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents: '2500' } });
      expect(dep.statusCode).toBe(200);
      expect(dep.json().deposit.status).toBe('pending');
      expect(await balance(p)).toBe('0');

      // Then the wallet is back, at a fresh quote.
      clockSkewMs = -60_000 + 5_001;
      const back = await webQuote(p, '2500');
      expect(back.statusCode).toBe(200);
      expect(back.json().totalCents).toBe('2681');
      expect(quotesAsked(before)).toHaveLength(askedWhileLimited + 1);
    } finally {
      quotesLimited = false;
      clockSkewMs = 0;
    }
    expect((await webQuote(p, '2500')).statusCode).toBe(200);
    expect(sentAlerts.slice(alertsBefore).filter((a) => a.severity === 'critical')).toEqual([]);
    expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });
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

  const declinesOf = (depositId: string) => handle.db.select().from(schema.paymentDeclines).where(eq(schema.paymentDeclines.depositId, depositId));
  const failedWebhook = (paymentId: string, depositId: string, eventId = `evt_${randomUUID()}`, reason = 'Your card was declined.') => {
    const body = JSON.stringify({ id: eventId, type: 'payment.failed', account_id: 'biz_ours', data: { id: paymentId, account_id: 'biz_ours', status: 'failed', metadata: { deposit_id: depositId }, failure_message: reason } });
    return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body });
  };

  it('a decline Whop answers as HTTP 200 with status failed is recorded once, with the webhook about it, and the deposit stays open', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    failCharge = 'reason';
    let res;
    try {
      res = await pay(p, id, (await quote(p, id)).json().quoteId, 'ctok_failed200');
    } finally {
      failCharge = false;
    }
    // The app is told Whop's status, as before: it reads `failed` as declined.
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'failed', clientSecret: null });
    const paymentId = [...madeAtWhop.keys()].at(-1)!;
    const [dep] = await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id));
    expect(dep).toMatchObject({ status: 'pending', failureReason: 'Your card was declined.', providerRef: null });
    expect(await declinesOf(id)).toEqual([expect.objectContaining({ userId: dep!.userId, depositId: id, provider: 'whop', reason: 'Your card was declined.' })]);
    // Whop's payment.failed webhook for the same payment, delivered three times, two of them at once: still one decline.
    const again = await Promise.all([failedWebhook(paymentId, id, 'evt_same_failed200'), failedWebhook(paymentId, id, 'evt_same_failed200')]);
    expect(again.map((r) => r.statusCode)).toEqual([200, 200]);
    expect((await failedWebhook(paymentId, id)).statusCode).toBe(200);
    expect(await declinesOf(id)).toHaveLength(1);
    // Nothing was credited, and the same deposit can still be paid.
    expect(await balance(p)).toBe('0');
    expect((await pay(p, id, (await quote(p, id)).json().quoteId, 'ctok_after200')).json().status).toBe('pending');
    // A second card declined on it (another payment) is a second decline.
    expect((await failedWebhook('pay_secondcard', id, undefined, 'Insufficient funds.')).statusCode).toBe(200);
    expect(await declinesOf(id)).toHaveLength(2);
    // The first payment's webhook arriving late neither replaces the newer reason nor makes the decline look recent.
    const [before] = await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id));
    expect((await failedWebhook(paymentId, id)).statusCode).toBe(200);
    const [after] = await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id));
    expect(after).toMatchObject({ failureReason: 'Insufficient funds.', updatedAt: before!.updatedAt });
    expect(await declinesOf(id)).toHaveLength(2);
  });

  it("a decline answered with a bare status takes Whop's reason from the webhook that follows, still as one decline", async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    failCharge = 'bare';
    try {
      expect((await pay(p, id, (await quote(p, id)).json().quoteId, 'ctok_bare200')).json()).toEqual({ status: 'failed', clientSecret: null });
    } finally {
      failCharge = false;
    }
    const paymentId = [...madeAtWhop.keys()].at(-1)!;
    expect(await declinesOf(id)).toEqual([expect.objectContaining({ reason: 'declined' })]);
    for (let i = 0; i < 2; i++) expect((await failedWebhook(paymentId, id, undefined, 'Do not honor.')).statusCode).toBe(200);
    expect(await declinesOf(id)).toEqual([expect.objectContaining({ reason: 'Do not honor.' })]);
    const [dep] = await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id));
    expect(dep).toMatchObject({ status: 'pending', failureReason: 'Do not honor.' });
  });

  it('a wallet charge Whop refuses outright (4xx) is recorded once per sheet, however often the request is retried', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    refuseCharge = true;
    try {
      for (let i = 0; i < 2; i++) expect((await pay(p, id, (await quote(p, id)).json().quoteId, 'ctok_refused')).statusCode).toBe(402);
    } finally {
      refuseCharge = false;
    }
    expect(await declinesOf(id)).toEqual([expect.objectContaining({ provider: 'whop', reason: expect.stringContaining('Your card was declined.') })]);
  });

  it('a decline reported after the deposit was paid is kept, and changes nothing on the deposit', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '1000');
    knownAtWhop('pay_paidthen', { subtotal: { amount: '10.00', currency: 'usd' }, total: { amount: '10.00', currency: 'usd' } });
    const paidBody = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payment.succeeded', data: { id: 'pay_paidthen', account_id: 'biz_ours', status: 'paid', currency: 'usd', metadata: { deposit_id: id }, subtotal: { amount: '10.00', currency: 'usd' } } });
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(paidBody, SECRET), payload: paidBody })).statusCode).toBe(200);
    expect((await failedWebhook('pay_firstcard', id)).statusCode).toBe(200);
    const [dep] = await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id));
    expect(dep).toMatchObject({ status: 'succeeded', failureReason: null, providerRef: 'pay_paidthen' });
    expect(await declinesOf(id)).toHaveLength(1);
    expect(await balance(p)).toBe('1000');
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

  it('is still found when more than 2,000 newer payments are in the window: the list is read through by time', async () => {
    const p = await newPlayer();
    const id = await openDeposit(p, '2000');
    // 2,500 payments for deposits of another environment, one every half minute, all newer than ours.
    const others = Array.from({ length: 2500 }, (_, i) => paid(`pay_other${i}`, randomUUID(), '10.00', 11 + i * 0.5));
    paidAtWhop = [...others, paid('pay_oldest1', id, '20.00', 40 * 60)];
    paidListCalls = 0;
    const first = await watch();
    expect(first.out).toMatchObject({ seen: 2501, unknown: 2500, credited: 1, unresolved: 0, missed: ['pay_oldest1'] });
    expect(await balance(p)).toBe('2000');
    expect(first.alerts.map((a) => a.code)).toEqual(['DEPOSIT_CREDITED_WITHOUT_WEBHOOK']);
    // 20 pages, then carried on from the oldest read: every payment once, a hundred at a time.
    expect(paidListCalls).toBeGreaterThan(25);
    expect(paidListCalls).toBeLessThanOrEqual(28);
    // The next tick reads it all again and credits nothing twice.
    const again = await watch();
    expect(again.out).toMatchObject({ seen: 2501, alreadyCredited: 1, credited: 0, missed: [] });
    expect(again.alerts).toEqual([]);
    expect(await balance(p)).toBe('2000');
    expect(await checkLedgerInvariants(handle.db)).toEqual({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
    paidAtWhop = [];
  });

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
      paid('pay_refunded1', refunded, '10.00', 30, { total: { amount: '10.00', currency: 'usd' }, refunded_amount: { amount: '10.00', currency: 'usd' } }),
      paid('pay_elsewhere1', randomUUID(), '10.00', 30),
      paid('pay_nodeposit1', 'not-a-deposit', '10.00', 30, { metadata: {} }),
    ];
    const { out, alerts } = await watch();
    expect(out).toMatchObject({ seen: 2, alreadyCredited: 1, unknown: 1, credited: 0, unresolved: 0, missed: [] });
    // The refunded one's deposit was still open (no webhook came): closed uncredited, and ops hear once.
    expect(alerts.map((a) => a.code)).toEqual(['DEPOSIT_REFUNDED_BEFORE_CREDIT']);
    expect((await watch()).alerts).toEqual([]);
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
    knownAtWhop('pay_refundedfirst', { total: { amount: '10.00', currency: 'usd' }, refunded_amount: { amount: '10.00', currency: 'usd' } });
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

describe('a payment refunded in part before its deposit was credited (fix plan #2)', () => {
  const quiet = { info() {}, error() {}, warn() {} } as never;
  const admin = { type: 'system' as const, name: 'test' };
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const money = (amount: string) => ({ amount, currency: 'usd' });
  const newPaymentId = () => `pay_${randomBytes(6).toString('hex')}`;
  /** A payment as Whop has it, paid `minutes` ago, with what Whop shows refunded of it. */
  const payment = (id: string, depositId: string, subtotal: string, refunded: string, minutes = 30, over: Record<string, unknown> = {}) => ({
    id,
    account_id: 'biz_ours',
    status: 'paid',
    currency: 'usd',
    paid_at: minutesAgo(minutes),
    created_at: minutesAgo(minutes + 1),
    metadata: { deposit_id: depositId },
    subtotal: money(subtotal),
    refunded_amount: money(refunded),
    ...over,
  });
  /** A refund that went through, as Whop lists it (GET /refunds) and as its webhook carries it. */
  const refund = (id: string, paymentId: string, amount: string, minutes = 20, over: Record<string, unknown> = {}) => ({ id, account_id: 'biz_ours', payment_id: paymentId, amount: money(amount), status: 'succeeded', created_at: minutesAgo(minutes), ...over });
  const webhook = (type: string, data: Record<string, unknown>) => {
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, account_id: 'biz_ours', data });
    return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body });
  };
  /** Whop's (re)delivery of the "paid" event: the payment as it was when it was paid, no refund on it. */
  const paidWebhook = (paymentId: string, depositId: string, subtotal: string) => webhook('payment.succeeded', { id: paymentId, account_id: 'biz_ours', status: 'paid', currency: 'usd', metadata: { deposit_id: depositId }, subtotal: money(subtotal) });
  const depositWatch = async () => {
    const alerts: Alert[] = [];
    const out = await creditMissedDeposits({ ...ctx, alerts: { send: (a) => void alerts.push(a) } }, whop, quiet);
    return { out, alerts };
  };
  const byHand = (paymentId: string) => creditPaymentByHand(ctx, whop, quiet, admin, paymentId);
  const deposit = async (id: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0]!;
  const postings = async (depositId: string) =>
    (await handle.db.select({ kind: schema.ledgerTransactions.kind, key: schema.ledgerTransactions.idempotencyKey }).from(schema.ledgerTransactions).where(like(schema.ledgerTransactions.idempotencyKey, `deposit:${depositId}%`)))
      .map((t) => `${t.kind} ${t.key.replace(depositId, 'D')}`)
      .sort();
  const user = async (depositId: string) => (await handle.db.select().from(schema.users).where(eq(schema.users.id, (await deposit(depositId)).userId)))[0]!;
  const ledgerOk = async () => expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });
  const criticals = () => sentAlerts.filter((a) => a.severity === 'critical').map((a) => a.code);
  /** A player whose $100 deposit was paid with a payment Whop shows `refunded` of, through `refunds`; nothing credited yet. */
  const paidAndRefunded = async (refunded: string, refunds: Array<[id: string, amount: string]>, minutes = 30) => {
    const p = await newPlayer();
    const depositId = await openDeposit(p, '10000');
    const paymentId = newPaymentId();
    // The charge: the $100 price plus 7.25% sales tax on top.
    paidAtWhop = [payment(paymentId, depositId, '100.00', refunded, minutes, { total: money('107.25') })];
    refundsAtWhop = refunds.map(([id, amount]) => refund(id, paymentId, amount));
    sentAlerts.length = 0;
    return { p, depositId, paymentId };
  };

  it('the webhook credits what is left, once however often it is retried, and the refund arriving later takes nothing more', async () => {
    // $30.00 of the $107.25 charge is $27.98 of the $100.00 price (rounded up) and the rest tax (M16). Until 2026-12-28 it took $30.00.
    const { p, depositId, paymentId } = await paidAndRefunded('30.00', [['rf_w1', '30.00']]);
    for (let i = 0; i < 3; i++) expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(await balance(p)).toBe('7202');
    expect(await deposit(depositId)).toMatchObject({ status: 'succeeded', providerRef: paymentId, amountCents: 10_000n });
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_w1']);
    expect(criticals()).toEqual(['DEPOSIT_REVERSED', 'DEPOSIT_PARTLY_REFUNDED_BEFORE_CREDIT']);
    expect(sentAlerts.find((a) => a.code === 'DEPOSIT_PARTLY_REFUNDED_BEFORE_CREDIT')!.message).toMatch(/\$30\.00 of payment .* \$100\.00 deposit .* \$72\.02 left/);
    expect(await user(depositId)).toMatchObject({ unplayedDepositCents: 7_202n });
    expect((await user(depositId)).paymentsHoldAt).not.toBeNull();
    // The refund's own webhook, late, twice; then the reversal watch reading Whop's refund list; then the deposit watch.
    sentAlerts.length = 0;
    for (let i = 0; i < 2; i++) expect((await webhook('refund.created', { id: 'rf_w1', payment_id: paymentId, status: 'succeeded', amount: money('30.00') })).statusCode).toBe(200);
    expect(await applyMissedReversals(ctx, whop, quiet)).toMatchObject({ alreadyApplied: 1, applied: 0, missed: [] });
    expect((await depositWatch()).out).toMatchObject({ seen: 1, alreadyCredited: 1, credited: 0, unresolved: 0 });
    expect(await byHand(paymentId)).toMatchObject({ outcome: 'already' });
    expect(sentAlerts).toEqual([]);
    expect(await balance(p)).toBe('7202');
    await ledgerOk();
  });

  it('several partial refunds are each taken back; one more after the credit, then a chargeback of the payment, take only what is left', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('50.00', [['rf_m1', '30.00'], ['rf_m2', '20.00']]);
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(await balance(p)).toBe('5337');
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_m1', 'deposit_reversed deposit:D:reversed:rf_m2']);
    expect((await webhook('refund.created', { id: 'rf_m3', payment_id: paymentId, status: 'succeeded', amount: money('10.00') })).statusCode).toBe(200);
    expect(await balance(p)).toBe('4404');
    sentAlerts.length = 0;
    expect((await webhook('dispute.created', { id: 'dp_m1', payment: { id: paymentId }, amount: 100 })).statusCode).toBe(200);
    expect(await balance(p)).toBe('0');
    expect(criticals()).toEqual(['DEPOSIT_REVERSED', 'CHARGEBACK_OPENED']);
    expect(sentAlerts.find((a) => a.code === 'DEPOSIT_REVERSED')!.data).toMatchObject({ amountCents: '4404', fromCashCents: '4404', owedCents: '0' });
    expect(await user(depositId)).toMatchObject({ unplayedDepositCents: 0n });
    await ledgerOk();
  });

  it('the watch credits what is left when the webhook never came (it used to skip any refunded payment)', async () => {
    const { p, depositId } = await paidAndRefunded('30.00', [['rf_t1', '30.00']]);
    const first = await depositWatch();
    expect(first.out).toMatchObject({ seen: 1, credited: 1, unresolved: 0 });
    expect(first.alerts.map((a) => a.code)).toEqual(['DEPOSIT_REVERSED', 'DEPOSIT_PARTLY_REFUNDED_BEFORE_CREDIT', 'DEPOSIT_CREDITED_WITHOUT_WEBHOOK']);
    expect(await balance(p)).toBe('7202');
    const again = await depositWatch();
    expect(again.out).toMatchObject({ seen: 1, alreadyCredited: 1, credited: 0 });
    expect(again.alerts).toEqual([]);
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_t1']);
    await ledgerOk();
  });

  it('refunded up to its pre-tax price and the webhook never came: the watch closes the deposit and tells ops, as the webhook does', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('100.00', [['rf_w1', '100.00']]);
    const first = await depositWatch();
    expect(first.alerts.map((a) => a.code)).toEqual(['DEPOSIT_REFUNDED_BEFORE_CREDIT']);
    expect(first.alerts[0]!.data).toMatchObject({ depositId, paymentId });
    // The $7.25 of tax still held is refunded, once.
    expect(calls.filter((c) => c.method === 'POST' && c.path === `/payments/${paymentId}/refund`)).toHaveLength(1);
    expect((paidAtWhop.find((x) => x.id === paymentId)!.refunded_amount as { amount: string }).amount).toBe('107.25');
    expect(first.out).toMatchObject({ seen: 0, credited: 0 });
    expect(await deposit(depositId)).toMatchObject({ status: 'failed', failureReason: 'Refunded at the processor before it was credited' });
    // Told once: the next ticks, and a paid webhook arriving late, add nothing.
    expect((await depositWatch()).alerts).toEqual([]);
    sentAlerts.length = 0;
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(sentAlerts).toEqual([]);
    expect(await balance(p)).toBe('0');
    expect(await postings(depositId)).toEqual([]);
    await ledgerOk();
  });

  it('a refunded payment and a second, still paid one for the same deposit, no webhooks: the watch credits the paid one', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('100.00', [['rf_w3', '100.00']]);
    const second = newPaymentId();
    paidAtWhop.push(payment(second, depositId, '100.00', '0.00', 20, { total: money('107.25') }));
    const { out } = await depositWatch();
    expect(out).toMatchObject({ credited: 1 });
    expect(await deposit(depositId)).toMatchObject({ status: 'succeeded', providerRef: second });
    expect(await balance(p)).toBe('10000');
    expect(calls.filter((c) => c.method === 'POST' && /\/refund$/.test(c.path) && (c.path.includes(paymentId) || c.path.includes(second)))).toEqual([]);
    await ledgerOk();
  });

  it('credited by another worker while this one was reading the refund: the credited payment is not refunded as ours', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('100.00', [['rf_w4', '100.00']]);
    const args = { depositId, paymentId, amountCents: 10_000n, currency: 'usd', settlesAt: null };
    // The other worker asked Whop before the refund and credits; this one asks after it.
    const racing = { ...whop, paymentRefundedCents: async () => (await creditDepositPayment(ctx, { ...whop, paymentRefundedCents: async () => 0n }, quiet, args), 10_000n) };
    await creditDepositPayment(ctx, racing, quiet, args);
    expect(await deposit(depositId)).toMatchObject({ status: 'succeeded' });
    expect(await balance(p)).toBe('10000');
    expect(calls.filter((c) => c.method === 'POST' && c.path === `/payments/${paymentId}/refund`)).toEqual([]);
    expect(await ctx.db.select().from(schema.depositRefunds).where(eq(schema.depositRefunds.paymentRef, paymentId))).toEqual([]);
    await ledgerOk();
  });

  const refundsSent = (paymentId: string) => calls.filter((c) => c.method === 'POST' && c.path === `/payments/${paymentId}/refund`);
  const refundedNow = (paymentId: string) => (paidAtWhop.find((x) => x.id === paymentId)!.refunded_amount as { amount: string }).amount;

  it('a wrong-amount payment that was then refunded: the watch says so once, not on every tick', async () => {
    const p = await newPlayer();
    const depositId = await openDeposit(p, '10000');
    const paymentId = newPaymentId();
    paidAtWhop = [payment(paymentId, depositId, '50.00', '50.00', 30, { total: money('50.00') })];
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) codes.push(...(await depositWatch()).alerts.map((a) => a.code));
    expect(codes).toEqual(['DEPOSIT_AMOUNT_MISMATCH']);
    expect(await deposit(depositId)).toMatchObject({ status: 'pending' });
    expect(await balance(p)).toBe('0');
  });

  it('stopped after closing the deposit and before refunding the tax: a later webhook, or the watch, finishes the refund once', async () => {
    for (const by of ['webhook', 'watch'] as const) {
      const { p, depositId, paymentId } = await paidAndRefunded('100.00', [['rf_c' + by, '100.00']]);
      // The process dies at the alert, after the deposit is closed.
      const dying = { ...ctx, alerts: { send: () => Promise.reject(new Error('process stopped')) } };
      await expect(creditDepositPayment(dying, whop, quiet, { depositId, paymentId, amountCents: 10_000n, currency: 'usd', settlesAt: null })).rejects.toThrow('process stopped');
      expect(await deposit(depositId)).toMatchObject({ status: 'failed', failureReason: REFUNDED_BEFORE_CREDIT });
      expect(refundsSent(paymentId)).toEqual([]);
      sentAlerts.length = 0;
      if (by === 'webhook') for (let i = 0; i < 3; i++) expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
      else for (let i = 0; i < 3; i++) expect((await depositWatch()).alerts).toEqual([]);
      expect(refundedNow(paymentId)).toBe('107.25');
      expect(new Set(refundsSent(paymentId).map((c) => c.headers['idempotency-key'])).size).toBe(1);
      expect((await ctx.db.select().from(schema.depositRefunds).where(eq(schema.depositRefunds.paymentRef, paymentId))).map((r) => r.amountCents)).toEqual([725n]);
      expect(sentAlerts).toEqual([]);
      expect(await balance(p)).toBe('0');
      expect(await postings(depositId)).toEqual([]);
    }
    await ledgerOk();
  });

  it('a closed deposit whose last decline was recorded in Whop\'s words: the alert and the ops command leave them out', async () => {
    const depositId = await openDeposit(await newPlayer(), '10000');
    const paymentId = newPaymentId();
    paidAtWhop = [payment(paymentId, depositId, '100.00', '0.00', 40)];
    refundsAtWhop = [];
    const old = 'Whop error 400: No card for Zephyrine';
    await handle.db.update(schema.deposits).set({ status: 'failed', failureReason: old }).where(eq(schema.deposits.id, depositId));
    const { alerts } = await depositWatch();
    expect(alerts.map((a) => a.code)).toEqual(['DEPOSIT_PAID_NOT_CREDITED']);
    expect(alerts[0]!.message).toContain("for a deposit that was closed (Whop error 400 (a reason we don't list: see Whop's dashboard))");
    expect(JSON.stringify(alerts)).not.toContain('Zephyrine');
    expect((await deposit(depositId)).failureReason).toBe(old);
  });

  it('closed as refunded with only part of the price refunded: retries still refund nothing (ops choose)', async () => {
    const { depositId, paymentId } = await paidAndRefunded('30.00', [['rf_o1', '30.00']]);
    await handle.db.update(schema.deposits).set({ status: 'failed', failureReason: REFUNDED_BEFORE_CREDIT, providerRef: paymentId }).where(eq(schema.deposits.id, depositId));
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(refundsSent(paymentId)).toEqual([]);
    expect(refundedNow(paymentId)).toBe('30.00');
  });

  it('a second payment refunded up to its pre-tax price, no webhook: the watch refunds the tax left, once', async () => {
    const p = await newPlayer();
    const depositId = await openDeposit(p, '10000');
    const first = newPaymentId();
    const second = newPaymentId();
    paidAtWhop = [payment(first, depositId, '100.00', '0.00', 40, { total: money('107.25') }), payment(second, depositId, '100.00', '100.00', 30, { total: money('107.25') })];
    refundsAtWhop = [refund('rf_s2', second, '100.00')];
    const one = await depositWatch();
    expect(one.out).toMatchObject({ credited: 1 });
    const two = await depositWatch();
    await depositWatch();
    expect(await deposit(depositId)).toMatchObject({ status: 'succeeded', providerRef: first });
    expect(refundedNow(second)).toBe('107.25');
    expect(refundsSent(second)).toHaveLength(1);
    expect(refundsSent(first)).toEqual([]);
    expect(two.alerts).toEqual([]);
    expect(await balance(p)).toBe('10000');
    await ledgerOk();
  });

  it('a deleted account whose payment was refunded up to its pre-tax price, no webhook: the watch refunds the tax left, or says it could not', async () => {
    for (const refundable of [true, false]) {
      const { p, depositId, paymentId } = await paidAndRefunded('100.00', [['rf_del' + refundable, '100.00']]);
      expect((await app.inject({ method: 'DELETE', url: '/me', headers: p.h(), payload: { expectedBalanceCents: '0', expectedItems: 0 } })).statusCode).toBe(200);
      expect(await deposit(depositId)).toMatchObject({ status: 'failed' });
      if (!refundable) paidAtWhop[0]!.refundable = false;
      const { alerts } = await depositWatch();
      expect((await depositWatch()).alerts).toEqual([]);
      if (refundable) {
        expect(alerts).toEqual([]);
        expect(refundedNow(paymentId)).toBe('107.25');
        expect(refundsSent(paymentId)).toHaveLength(1);
      } else {
        expect(alerts.map((a) => a.code)).toEqual(['DEPOSIT_REFUND_INCOMPLETE']);
        expect(alerts[0]!.message).toMatch(/REFUND FAILED/);
        expect(refundsSent(paymentId)).toEqual([]);
      }
      expect(await postings(depositId)).toEqual([]);
    }
    await ledgerOk();
  });

  it('refunded up to its pre-tax price, Whop not answering: the deposit stays open, ops are told, and the next tick closes it', async () => {
    const { depositId } = await paidAndRefunded('100.00', [['rf_w2', '100.00']]);
    const alerts: Alert[] = [];
    const down = { ...whop, paymentRefundedCents: () => Promise.reject(new Error('Whop is not answering')) };
    await creditMissedDeposits({ ...ctx, alerts: { send: (a) => void alerts.push(a) } }, down, quiet);
    expect(alerts.map((a) => a.code)).toEqual(['DEPOSIT_PAID_NOT_CREDITED']);
    expect(alerts[0]!.message).toContain('Whop is not answering');
    expect(await deposit(depositId)).toMatchObject({ status: 'pending' });
    const second = await depositWatch();
    expect(second.alerts.map((a) => a.code)).toEqual(['DEPOSIT_REFUNDED_BEFORE_CREDIT']);
    expect(await deposit(depositId)).toMatchObject({ status: 'failed' });
    expect(await postings(depositId)).toEqual([]);
    await ledgerOk();
  });

  it('ops deposit:credit credits what is left of an old payment and says so', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('25.50', [['rf_h1', '25.50']], 5 * 24 * 60);
    refundsAtWhop = [refund('rf_h1', paymentId, '25.50', 4 * 24 * 60)];
    expect(await byHand(paymentId)).toMatchObject({ outcome: 'credited', depositId, amountCents: 10_000n, refundedCents: 2_378n });
    expect(await balance(p)).toBe('7622');
    expect(await byHand(paymentId)).toMatchObject({ outcome: 'already' });
    expect(await balance(p)).toBe('7622');
    await ledgerOk();
  });

  it('the webhook, the watch and ops racing each other credit once and take each refund back once', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('35.00', [['rf_r1', '30.00'], ['rf_r2', '5.00']]);
    const results = await Promise.allSettled([
      paidWebhook(paymentId, depositId, '100.00'),
      creditMissedDeposits(ctx, whop, quiet),
      byHand(paymentId),
      paidWebhook(paymentId, depositId, '100.00'),
      webhook('refund.created', { id: 'rf_r1', payment_id: paymentId, status: 'succeeded', amount: money('30.00') }),
      byHand(paymentId),
      paidWebhook(paymentId, depositId, '100.00'),
      webhook('refund.created', { id: 'rf_r2', payment_id: paymentId, status: 'succeeded', amount: money('5.00') }),
    ]);
    expect(results.map((r) => r.status)).toEqual(Array(8).fill('fulfilled'));
    expect(await balance(p)).toBe('6735');
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_r1', 'deposit_reversed deposit:D:reversed:rf_r2']);
    expect(sentAlerts.filter((a) => a.code === 'DEPOSIT_REVERSED')).toHaveLength(2);
    expect(await user(depositId)).toMatchObject({ unplayedDepositCents: 6_735n });
    await ledgerOk();
  });

  it('either order ends the same: the refund event before the paid event, or after it', async () => {
    // The refund's webhook first: there is no credited deposit yet (ops are told), nothing moves.
    const a = await paidAndRefunded('30.00', [['rf_o1', '30.00']]);
    expect((await webhook('refund.created', { id: 'rf_o1', payment_id: a.paymentId, status: 'succeeded', amount: money('30.00') })).statusCode).toBe(200);
    expect(await balance(a.p)).toBe('0');
    expect((await paidWebhook(a.paymentId, a.depositId, '100.00')).statusCode).toBe(200);
    expect((await webhook('refund.created', { id: 'rf_o1', payment_id: a.paymentId, status: 'succeeded', amount: money('30.00') })).statusCode).toBe(200);
    // The paid event first (nothing refunded yet), then the refund.
    const b = await paidAndRefunded('0.00', []);
    expect((await paidWebhook(b.paymentId, b.depositId, '100.00')).statusCode).toBe(200);
    expect(await balance(b.p)).toBe('10000');
    expect((await webhook('refund.created', { id: 'rf_o2', payment_id: b.paymentId, status: 'succeeded', amount: money('30.00') })).statusCode).toBe(200);
    for (const x of [a, b]) {
      expect(await balance(x.p)).toBe('7202');
      expect(await user(x.depositId)).toMatchObject({ unplayedDepositCents: 7_202n });
      expect((await user(x.depositId)).paymentsHoldAt).not.toBeNull();
      expect((await postings(x.depositId)).map((k) => k.replace(/rf_o\d/, 'rf'))).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf']);
    }
    await ledgerOk();
  });

  it('refunded up to its pre-tax price before the paid webhook: closed uncredited, and the tax still held is refunded once across three webhooks', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('100.00', [['rf_x1', '100.00']]);
    const sent = () => calls.filter((c) => c.method === 'POST' && c.path === `/payments/${paymentId}/refund`);
    const before = sent().length;
    await Promise.all([0, 1, 2].map(() => paidWebhook(paymentId, depositId, '100.00')));
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(await deposit(depositId)).toMatchObject({ status: 'failed', failureReason: REFUNDED_BEFORE_CREDIT });
    expect((paidAtWhop.find((x) => x.id === paymentId)!.refunded_amount as { amount: string }).amount).toBe('107.25');
    expect(new Set(sent().slice(before).map((c) => c.headers['idempotency-key'])).size).toBe(1);
    const rows = await ctx.db.select().from(schema.depositRefunds).where(eq(schema.depositRefunds.paymentRef, paymentId));
    expect(rows.map((r) => r.amountCents)).toEqual([725n]);
    // Webhooks racing may each say it was closed; none says a refund failed.
    expect([...new Set(criticals())]).toEqual(['DEPOSIT_REFUNDED_BEFORE_CREDIT']);
    expect(await balance(p)).toBe('0');
    expect(await postings(depositId)).toEqual([]);
    await ledgerOk();
  });

  it('refunded up to its pre-tax price and Whop will not refund the tax left: ops are told the refund failed', async () => {
    const { depositId, paymentId } = await paidAndRefunded('100.00', [['rf_x2', '100.00']]);
    paidAtWhop[0]!.refundable = false;
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(await deposit(depositId)).toMatchObject({ status: 'failed' });
    expect(criticals()).toEqual(['DEPOSIT_REFUNDED_BEFORE_CREDIT', 'DEPOSIT_REFUND_INCOMPLETE']);
    expect(sentAlerts.find((a) => a.code === 'DEPOSIT_REFUND_INCOMPLETE')!.message).toMatch(/REFUND FAILED/);
    expect(calls.filter((c) => c.method === 'POST' && c.path === `/payments/${paymentId}/refund`)).toEqual([]);
    await ledgerOk();
  });

  it('a refund of the whole charge (price plus tax) is still a full refund: closed, never credited, by nobody', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('107.25', [['rf_f1', '107.25']]);
    for (let i = 0; i < 2; i++) expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(await deposit(depositId)).toMatchObject({ status: 'failed', failureReason: REFUNDED_BEFORE_CREDIT });
    expect(criticals()).toEqual(['DEPOSIT_REFUNDED_BEFORE_CREDIT']);
    const { out, alerts } = await depositWatch();
    expect(out).toMatchObject({ seen: 0, credited: 0, missed: [] });
    expect(alerts).toEqual([]);
    await expect(byHand(paymentId)).rejects.toThrow(/refunded in full/);
    expect(await deposit(depositId)).toMatchObject({ status: 'failed' });
    expect(await balance(p)).toBe('0');
    expect(await postings(depositId)).toEqual([]);
    await ledgerOk();
  });

  it("when Whop's refunds do not add up to what it shows refunded, nothing is credited or closed until they do", async () => {
    // The total says $30; the list only has $20 of it so far (and one refund still pending).
    const { p, depositId, paymentId } = await paidAndRefunded('30.00', [['rf_u1', '20.00']]);
    refundsAtWhop.push(refund('rf_u2', paymentId, '10.00', 20, { status: 'pending' }));
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(500);
    await expect(byHand(paymentId)).rejects.toThrow(/\$30\.00 of .* refunded but lists refunds for \$20\.00/);
    const { out, alerts } = await depositWatch();
    expect(out).toMatchObject({ seen: 1, credited: 0, unresolved: 1 });
    expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical DEPOSIT_PAID_NOT_CREDITED']);
    expect(alerts[0]!.message).toContain('lists refunds for $20.00');
    expect(await deposit(depositId)).toMatchObject({ status: 'pending' });
    expect(await balance(p)).toBe('0');
    expect(await postings(depositId)).toEqual([]);
    // The next tick tries again without telling ops again; once Whop's list agrees, a tick credits it.
    const second = await depositWatch();
    expect(second.out).toMatchObject({ credited: 0, unresolved: 1 });
    expect(second.alerts).toEqual([]);
    const other = await paidAndRefunded('30.00', [['rf_u9', '20.00']]);
    await depositWatch();
    refundsAtWhop = [refund('rf_u9', other.paymentId, '30.00')];
    expect((await depositWatch()).out).toMatchObject({ credited: 1, unresolved: 0 });
    expect(await balance(other.p)).toBe('7202');
    paidAtWhop = [payment(paymentId, depositId, '100.00', '30.00')];
    // A refund without an amount, an amount Whop garbles, and the refund list down: the same.
    refundsAtWhop = [refund('rf_u1', paymentId, '20.00'), refund('rf_u2', paymentId, '10.00', 20, { amount: null })];
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(500);
    paidAtWhop = [payment(paymentId, depositId, '100.00', 'thirty')];
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(500);
    paidAtWhop = [payment(paymentId, depositId, '100.00', '30.00')];
    refundsDown = true;
    try {
      expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(500);
    } finally {
      refundsDown = false;
    }
    expect(await deposit(depositId)).toMatchObject({ status: 'pending' });
    expect(await balance(p)).toBe('0');
    // Whop's list catches up: the retry credits what is left.
    refundsAtWhop = [refund('rf_u1', paymentId, '20.00'), refund('rf_u2', paymentId, '10.00')];
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(await balance(p)).toBe('7000');
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_u1', 'deposit_reversed deposit:D:reversed:rf_u2']);
    await ledgerOk();
  });

  it('a deposit closed as refunded before this fix, when only part was: ops are told how, and deposit:credit credits the rest once', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('30.00', [['rf_l1', '30.00']]);
    // What the old code left: closed as refunded, holding the payment.
    await handle.db.update(schema.deposits).set({ status: 'failed', failureReason: REFUNDED_BEFORE_CREDIT, providerRef: paymentId }).where(eq(schema.deposits.id, depositId));
    // Whop still retrying the paid event changes nothing and sends no refund (ops decide).
    expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(calls.filter((c) => c.method === 'POST' && c.path === `/payments/${paymentId}/refund`)).toEqual([]);
    expect(await deposit(depositId)).toMatchObject({ status: 'failed' });
    const { out, alerts } = await depositWatch();
    expect(out).toMatchObject({ seen: 1, credited: 0, unresolved: 1 });
    expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical DEPOSIT_PAID_NOT_CREDITED']);
    expect(alerts[0]!.message).toContain(`ops deposit:credit ${paymentId}`);
    expect(alerts[0]!.message).toContain('$30.00');
    expect(await balance(p)).toBe('0');
    const done = await Promise.allSettled([byHand(paymentId), byHand(paymentId)]);
    expect(done.filter((d) => d.status === 'fulfilled').length).toBeGreaterThanOrEqual(1);
    expect(await byHand(paymentId)).toMatchObject({ outcome: 'already' });
    expect(await balance(p)).toBe('7202');
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_l1']);
    await ledgerOk();
  });

  const refundCalls = (paymentId: string) => calls.filter((c) => c.method === 'POST' && c.path === `/payments/${paymentId}/refund`);
  const ownRefunds = async (paymentId: string) => (await handle.db.select().from(schema.depositRefunds).where(eq(schema.depositRefunds.paymentRef, paymentId))).map((r) => r.amountCents);
  const refundedAtWhop = (paymentId: string) => (paidAtWhop.find((x) => x.id === paymentId)!.refunded_amount as { amount: string }).amount;

  it('an account deleted while the credit was landing is not credited, and the rest of the charge is refunded once', async () => {
    const { depositId, paymentId } = await paidAndRefunded('30.00', [['rf_d1', '30.00']]);
    paidAtWhop = [payment(paymentId, depositId, '100.00', '30.00', 30, { total: money('107.25') })];
    await handle.db.update(schema.users).set({ deletedAt: new Date() }).where(eq(schema.users.id, (await deposit(depositId)).userId));
    for (let i = 0; i < 3; i++) expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    expect(await deposit(depositId)).toMatchObject({ status: 'failed' });
    expect(await postings(depositId)).toEqual([]);
    expect(refundCalls(paymentId)).toHaveLength(1);
    expect(refundedAtWhop(paymentId)).toBe('107.25');
    expect(await ownRefunds(paymentId)).toEqual([7_725n]);
    await ledgerOk();
  });

  it('an account deleted through DELETE /me before the paid webhook: the $30 already refunded is not taken for the whole charge', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('30.00', [['rf_d2', '30.00']]);
    paidAtWhop = [payment(paymentId, depositId, '100.00', '30.00', 30, { total: money('107.25') })];
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: p.h(), payload: { expectedBalanceCents: '0', expectedItems: 0 } })).statusCode).toBe(200);
    // DELETE /me closed the unpaid deposit first: the paid webhook finds it already closed.
    expect(await deposit(depositId)).toMatchObject({ status: 'failed' });
    sentAlerts.length = 0;
    for (let i = 0; i < 3; i++) expect((await paidWebhook(paymentId, depositId, '100.00')).statusCode).toBe(200);
    // The other $77.25 of the charge goes back, once; nothing is credited.
    expect(refundCalls(paymentId)).toHaveLength(1);
    expect(refundCalls(paymentId)[0]!.body).toEqual({});
    expect(refundedAtWhop(paymentId)).toBe('107.25');
    expect(await ownRefunds(paymentId)).toEqual([7_725n]);
    expect(await postings(depositId)).toEqual([]);
    await ledgerOk();
  });

  it('a deleted account whose paid webhook never came: the watch says $30 was refunded and the rest was not', async () => {
    const { p, depositId, paymentId } = await paidAndRefunded('30.00', [['rf_d3', '30.00']]);
    paidAtWhop = [payment(paymentId, depositId, '100.00', '30.00', 30, { total: money('107.25') })];
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: p.h(), payload: { expectedBalanceCents: '0', expectedItems: 0 } })).statusCode).toBe(200);
    const alerts: Alert[] = [];
    const out = await creditMissedDeposits({ ...ctx, alerts: { send: (a) => void alerts.push(a) } }, whop, quiet);
    expect(out).toMatchObject({ credited: 0, unresolved: 1 });
    const mine = alerts.filter((a) => a.data?.paymentId === paymentId);
    expect(mine.map((a) => a.code)).toEqual(['DEPOSIT_PAID_NOT_CREDITED']);
    expect(mine[0]!.message).toContain('only $30.00 of the payment has been refunded');
    expect(mine[0]!.message).not.toContain('has not been refunded');
    expect(await postings(depositId)).toEqual([]);
    await ledgerOk();
  });

  it('a second payment for a credited deposit, $30 of it already refunded: the rest is refunded, and "refunded" is only said when it is', async () => {
    const p = await newPlayer();
    const depositId = await openDeposit(p, '10000');
    const first = newPaymentId();
    const second = newPaymentId();
    paidAtWhop = [payment(first, depositId, '100.00', '0.00', 40, { total: money('107.25') }), payment(second, depositId, '100.00', '30.00', 30, { total: money('107.25') })];
    refundsAtWhop = [refund('rf_s1', second, '30.00')];
    expect((await paidWebhook(first, depositId, '100.00')).statusCode).toBe(200);
    expect(await balance(p)).toBe('10000');
    sentAlerts.length = 0;
    for (let i = 0; i < 2; i++) expect((await paidWebhook(second, depositId, '100.00')).statusCode).toBe(200);
    expect(refundCalls(second)).toHaveLength(1);
    expect(refundedAtWhop(second)).toBe('107.25');
    expect(await ownRefunds(second)).toEqual([7_725n]);
    expect(sentAlerts.map((a) => a.code)).toEqual(['DEPOSIT_PAID_TWICE']);
    expect(sentAlerts[0]!.data).toMatchObject({ refunded: true });
    expect(refundCalls(first)).toEqual([]);
    expect(await balance(p)).toBe('10000');
    await ledgerOk();
  });

  it('a second payment Whop will not refund the rest of: ops are told the refund failed, never that it is refunded', async () => {
    const p = await newPlayer();
    const depositId = await openDeposit(p, '10000');
    const first = newPaymentId();
    const second = newPaymentId();
    // Whop names a refund on the second payment but not the charge it is against: it cannot be sized.
    paidAtWhop = [payment(first, depositId, '100.00', '0.00', 40, { total: money('107.25') }), payment(second, depositId, '100.00', '30.00', 30)];
    expect((await paidWebhook(first, depositId, '100.00')).statusCode).toBe(200);
    sentAlerts.length = 0;
    expect((await paidWebhook(second, depositId, '100.00')).statusCode).toBe(200);
    expect(refundCalls(second)).toEqual([]);
    expect(sentAlerts.map((a) => a.code)).toEqual(['DEPOSIT_PAID_TWICE']);
    expect(sentAlerts[0]!.data).toMatchObject({ refunded: false });
    expect(sentAlerts[0]!.message).toContain('REFUND FAILED');
    expect(await ownRefunds(second)).toEqual([]);
    expect(await balance(p)).toBe('10000');
    await ledgerOk();
  });
});
