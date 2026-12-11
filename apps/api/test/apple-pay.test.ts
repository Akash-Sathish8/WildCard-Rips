/**
 * Apple Pay in the iOS app, through the API on a fake Whop: the deposit is priced for the sheet (tax
 * inside the price: we eat it), the sheet's token is charged at that price, and Whop's webhook
 * credits it like any deposit.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { checkLedgerInvariants, ensureSystemAccounts, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { whopPayments } from '../src/whop';
import { testIdentity } from './identity-keys';
import { whopSignedHeaders } from './whop-sign';

const handle = createTestDb();
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => new Date(),
};
const SECRET = 'ws_test_webhook_secret_for_tests';
const REGION = { 'x-dev-region': 'US-NC' };

type Call = { method: string; path: string; headers: Record<string, string>; body: Record<string, unknown> };
const calls: Call[] = [];
let refuseCharge = false;
const fakeWhop = (async (url: string, init: RequestInit) => {
  const c: Call = {
    method: init.method ?? 'GET',
    path: url.replace(/^https:\/\/sandbox-api\.whop\.com\/api\/v1/, ''),
    headers: init.headers as Record<string, string>,
    body: init.body ? JSON.parse(init.body as string) : {},
  };
  calls.push(c);
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
  if (c.path === '/checkout_configurations') return json({ id: 'ch_1', purchase_url: 'https://whop.com/checkout/ch_1' });
  if (c.path === '/payment_quotes') {
    // 7.25% sales tax: on top of an exclusive price, inside an inclusive one.
    const v = c.body.variant as { initial_price: number; override_tax_type?: string };
    const total = v.override_tax_type === 'inclusive' ? v.initial_price : v.initial_price * 1.0725;
    return json({ id: `pq_${calls.length}`, total: { amount: total.toFixed(2), currency: 'usd' } });
  }
  if (c.path === '/payments' && refuseCharge) return json({ error: { type: 'invalid_request', message: 'Your card was declined.' } }, 400);
  if (c.path === '/payments') return json({ id: `pay_${calls.length}`, status: 'pending', client_secret: 'secret_1' });
  return json({ error: { message: `fake Whop has no ${c.method} ${c.path}` } }, 404);
}) as unknown as typeof fetch;

let app: FastifyInstance;
beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  const whop = whopPayments({ env: 'sandbox', apiKey: 'whop_test', accountId: 'biz_ours', returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.test/wallet/return' }, fetch: fakeWhop });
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
    expect(q.json()).toEqual({ quoteId: expect.stringMatching(/^pq_/), totalCents: '2681', accountId: 'biz_ours', environment: 'sandbox' });
    expect(calls.at(-1)!.body).toMatchObject({ shipping_address: { line1: '1 Franklin St', state: 'NC', postal_code: '27514', country: 'US' } });

    const charged = await pay(p, id, q.json().quoteId);
    expect(charged.json()).toEqual({ status: 'pending', clientSecret: 'secret_1' });
    const charge = calls.at(-1)!;
    expect(charge.path).toBe('/payments');
    expect(charge.body).toMatchObject({ confirmation_token: 'ctok_sheet1', quote_id: q.json().quoteId, metadata: { deposit_id: id } });
    // Nothing is credited until Whop says it's paid.
    expect(await balance(p)).toBe('0');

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
    expect(q.json()).toEqual({ quoteId: expect.stringMatching(/^pq_/), totalCents: '5363', accountId: 'biz_ours', environment: 'sandbox' });
    const id = await openDeposit(p, '5000');
    expect((await pay(p, id, q.json().quoteId, 'ctok_web')).json()).toEqual({ status: 'pending', clientSecret: 'secret_1' });
    expect(calls.at(-1)!.body).toMatchObject({ quote_id: q.json().quoteId, metadata: { deposit_id: id }, variant: { initial_price: 50 } });

    const outOfRange = await app.inject({ method: 'POST', url: '/wallet/deposit/quote', headers: p.h(), payload: { amountCents: '500' } });
    expect(outOfRange.json().error.code).toBe('VALIDATION');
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
});
