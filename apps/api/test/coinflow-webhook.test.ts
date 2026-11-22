import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ACCOUNT_DELETED_REASON, checkLedgerInvariants, ensureSystemAccounts, releaseHold, type Alert, type CoreContext, type PaymentsProvider } from '@rip/core';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { isPrivateIp, verifyCoinflowWebhook } from '../src/coinflow';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

// Deposits through a provider that behaves like Coinflow's hosted checkout: the API hands out a
// link, and nothing settles until an authenticated webhook says so.

const handle = createTestDb();
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => new Date('2026-11-12T15:00:00.000Z'),
};
const WEBHOOK_KEY = 'cf-validation-key-for-tests';
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';

const links: { depositId: string; userId: string; amount: bigint; payer: unknown }[] = [];
const refunded: string[] = [];
const coinflowLike: PaymentsProvider = {
  name: 'coinflow',
  async createPayment(p) {
    links.push(p);
    return { providerRef: null, checkoutUrl: `https://sandbox-merchant.coinflow.cash/purchase-v2/test?d=${p.depositId}&n=${links.length}`, settled: false };
  },
  async refundPayment(paymentId) {
    refunded.push(paymentId);
    return { kind: 'refund', refundId: `rf_${paymentId}`, amountCents: null };
  },
};

let app: FastifyInstance;
let token: string;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: coinflowLike,
    coinflowWebhookKey: WEBHOOK_KEY,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
  });

  const email = `${randomUUID()}@test.local`;
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
  token = verify.json().token;
  await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
  await app.inject({ method: 'PUT', url: '/me/address', headers: auth(), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
  await app.inject({ method: 'POST', url: '/me/terms', headers: auth() });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

const auth = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, ...extra });

async function deposit(amountCents: string, key = `dep-${randomUUID()}`) {
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth({ 'idempotency-key': key }), payload: { amountCents } });
  expect(res.statusCode).toBe(200);
  const [row] = await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, res.json().deposit.id));
  return { res: res.json(), row: row! };
}

/** A purchase event the way Coinflow sends it, authenticated with the Coinflow-Signature HMAC. */
function webhook(eventType: string, data: Record<string, unknown>, key = WEBHOOK_KEY, category = 'Purchase') {
  const body = JSON.stringify({ eventType, category, created: new Date().toISOString(), data });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', key).update(`${t}.${body}`).digest('hex');
  return app.inject({
    method: 'POST',
    url: '/webhooks/coinflow',
    headers: { 'content-type': 'application/json', 'coinflow-signature': `t=${t},v1=${v1}` },
    payload: body,
  });
}

const settled = (depositId: string, cents: number, paymentId = randomUUID(), currency = 'USD') => ({
  id: paymentId,
  webhookInfo: { depositId, userId: 'ignored' },
  subtotal: { cents, currency },
  fees: { cents: 46, currency: 'USD' },
  total: { cents: cents + 46, currency: 'USD' },
  customerId: 'x',
});

const balance = async () => (await app.inject({ method: 'GET', url: '/wallet', headers: auth() })).json().balanceCents as string;
const status = async (id: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0]!;

describe('Coinflow deposits', () => {
  it('hands out a checkout link and waits for the webhook; balance unchanged', async () => {
    const { res, row } = await deposit('2500');
    expect(res).toMatchObject({ deposit: { status: 'pending', amountCents: '2500' }, balanceCents: '0' });
    expect(res.checkoutUrl).toContain(row.id);
    expect(row.providerRef).toBeNull();
    // The payer details go to Coinflow for its fraud checks, with the device IP the link is bound to.
    expect(links.at(-1)).toMatchObject({ depositId: row.id, amount: 2500n, payer: { firstName: 'Test', lastName: 'User', address: { region: 'NC', country: 'US' } } });
  });

  it('a retried request reuses the deposit with a fresh link', async () => {
    const key = `dep-${randomUUID()}`;
    const first = await deposit('2500', key);
    const again = await deposit('2500', key);
    expect(again.row.id).toBe(first.row.id);
    expect(again.res.checkoutUrl).not.toBe(first.res.checkoutUrl);
    expect(await handle.db.select().from(schema.deposits).where(eq(schema.deposits.idempotencyKey, key))).toHaveLength(1);
  });

  it('reports a deposit\'s status; an unknown id is 404', async () => {
    const { row } = await deposit('2500');
    const mine = await app.inject({ method: 'GET', url: `/wallet/deposits/${row.id}`, headers: auth() });
    expect(mine.statusCode).toBe(200);
    expect(mine.json()).toMatchObject({ deposit: { id: row.id, status: 'pending', amountCents: '2500' } });
    const unknown = await app.inject({ method: 'GET', url: `/wallet/deposits/${randomUUID()}`, headers: auth() });
    expect(unknown.statusCode).toBe(404);
  });

  it('refuses deposits under $10', async () => {
    const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents: '999' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION');
  });

  it('rejects an unauthenticated webhook and credits nothing', async () => {
    const { row } = await deposit('2500');
    const before = await balance();
    expect((await webhook('Settled', settled(row.id, 2500), 'wrong-key-wrong-key')).statusCode).toBe(401);
    const bare = await app.inject({ method: 'POST', url: '/webhooks/coinflow', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ eventType: 'Settled', data: settled(row.id, 2500) }) });
    expect(bare.statusCode).toBe(401);
    expect((await status(row.id)).status).toBe('pending');
    expect(await balance()).toBe(before);
  });

  it('also accepts the validation key as the Authorization header', async () => {
    const { row } = await deposit('2500');
    const before = BigInt(await balance());
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks/coinflow',
      headers: { 'content-type': 'application/json', authorization: WEBHOOK_KEY },
      payload: JSON.stringify({ eventType: 'Settled', category: 'Purchase', data: settled(row.id, 2500) }),
    });
    expect(res.statusCode).toBe(200);
    expect(BigInt(await balance())).toBe(before + 2500n);
  });

  it('settles once on Settled; a replayed event changes nothing', async () => {
    const { row } = await deposit('5000');
    const before = BigInt(await balance());
    const event = settled(row.id, 5000);
    expect((await webhook('Settled', event)).statusCode).toBe(200);
    expect(await status(row.id)).toMatchObject({ status: 'succeeded', providerRef: event.id });
    expect(BigInt(await balance())).toBe(before + 5000n);
    const polled = await app.inject({ method: 'GET', url: `/wallet/deposits/${row.id}`, headers: auth() });
    expect(polled.json()).toMatchObject({ deposit: { status: 'succeeded' }, balanceCents: (before + 5000n).toString() });
    expect((await webhook('Settled', event)).statusCode).toBe(200);
    expect(BigInt(await balance())).toBe(before + 5000n);
  });

  it('credits the subtotal, not the total with fees, and refuses a different amount or currency', async () => {
    const { row } = await deposit('10000');
    const before = await balance();
    alerts.length = 0;
    await webhook('Settled', settled(row.id, 1000));
    await webhook('Settled', settled(row.id, 10000, randomUUID(), 'EUR'));
    expect((await status(row.id)).status).toBe('pending');
    expect(await balance()).toBe(before);
    expect(alerts.map((a) => [a.severity, a.code])).toEqual([
      ['critical', 'DEPOSIT_AMOUNT_MISMATCH'],
      ['critical', 'DEPOSIT_AMOUNT_MISMATCH'],
    ]);
  });

  it('a declined card keeps the deposit open so another card can still pay it', async () => {
    const { row } = await deposit('2500');
    const before = BigInt(await balance());
    await webhook('Card Payment Declined', { id: randomUUID(), webhookInfo: { depositId: row.id }, declineDescription: 'Insufficient funds' });
    expect(await status(row.id)).toMatchObject({ status: 'pending', failureReason: 'Insufficient funds' });
    await webhook('Settled', settled(row.id, 2500));
    expect((await status(row.id)).status).toBe('succeeded');
    expect(BigInt(await balance())).toBe(before + 2500n);
  });

  it('after Authorized, a retry stops handing out links; a void makes it payable again', async () => {
    const key = `dep-${randomUUID()}`;
    const { row } = await deposit('2500', key);
    const paymentId = randomUUID();
    await webhook('Card Payment Authorized', { id: paymentId, webhookInfo: { depositId: row.id } });
    expect((await status(row.id)).providerRef).toBe(paymentId);
    expect((await deposit('2500', key)).res).toMatchObject({ deposit: { status: 'pending' }, checkoutUrl: null });
    await webhook('Card Payment Voided', { id: paymentId, webhookInfo: { depositId: row.id } });
    expect(await status(row.id)).toMatchObject({ status: 'pending', providerRef: null });
    expect((await deposit('2500', key)).res.checkoutUrl).toBeTruthy();
  });

  it('refunds a second payment for the same deposit instead of crediting it twice', async () => {
    const { row } = await deposit('2500');
    const before = BigInt(await balance());
    await webhook('Settled', settled(row.id, 2500));
    alerts.length = 0;
    const second = settled(row.id, 2500);
    await webhook('Settled', second);
    expect(BigInt(await balance())).toBe(before + 2500n);
    expect(refunded).toContain(second.id);
    expect(alerts.map((a) => a.code)).toEqual(['DEPOSIT_PAID_TWICE']);
  });

  it('reverses a charged-back or dashboard-refunded credited deposit once, and holds the user', async () => {
    const { row } = await deposit('2500');
    const event = settled(row.id, 2500);
    await webhook('Settled', event);
    const before = BigInt(await balance());
    alerts.length = 0;
    await webhook('Card Payment Chargeback Opened', { id: event.id, webhookInfo: { depositId: row.id }, chargebackId: 'cb_1', reasonDescription: 'Fraud' });
    await webhook('Refund', { paymentId: event.id, refundId: 'rf_1', totals: { subtotal: { cents: 2500, currency: 'USD' } } });
    expect(alerts.map((a) => [a.severity, a.code])).toEqual([['critical', 'DEPOSIT_REVERSED']]);
    expect(BigInt(await balance())).toBe(before - 2500n);
    const [u] = await handle.db.select().from(schema.users).where(eq(schema.users.id, row.userId));
    expect(u!.paymentsHoldAt).not.toBeNull();
    await releaseHold(ctx, { type: 'system', name: 'test' }, row.userId);
  });

  it('ignores events for payments it did not start', async () => {
    expect((await webhook('Settled', { id: randomUUID(), subtotal: { cents: 2500, currency: 'USD' } })).statusCode).toBe(200);
  });

  it('keeps the ledger balanced', async () => {
    const report = await checkLedgerInvariants(handle.db);
    expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });
});

describe('Webhook authentication', () => {
  it('checks the HMAC, its freshness and the raw body', () => {
    const body = '{"eventType":"Settled"}';
    const t = 1_800_000_000;
    const v1 = createHmac('sha256', WEBHOOK_KEY).update(`${t}.${body}`).digest('hex');
    expect(verifyCoinflowWebhook(body, { signature: `t=${t},v1=${v1}` }, WEBHOOK_KEY, t)).toBe(true);
    expect(verifyCoinflowWebhook(`${body} `, { signature: `t=${t},v1=${v1}` }, WEBHOOK_KEY, t)).toBe(false);
    expect(verifyCoinflowWebhook(body, { signature: `t=${t},v1=${v1}` }, WEBHOOK_KEY, t + 3600)).toBe(false);
    expect(verifyCoinflowWebhook(body, { signature: 'garbage' }, WEBHOOK_KEY, t)).toBe(false);
    expect(verifyCoinflowWebhook(body, { authorization: WEBHOOK_KEY }, WEBHOOK_KEY)).toBe(true);
    expect(verifyCoinflowWebhook(body, { authorization: '' }, WEBHOOK_KEY)).toBe(false);
    expect(verifyCoinflowWebhook(body, {}, WEBHOOK_KEY)).toBe(false);
  });

  it('knows which client IPs are local (dev swaps them for the public one)', () => {
    expect(['127.0.0.1', '::1', '::ffff:127.0.0.1', '10.0.0.4', '192.168.1.20', '172.20.1.1', 'fd00::1'].every(isPrivateIp)).toBe(true);
    expect(['8.8.8.8', '172.32.0.1', '2606:4700::1111'].some(isPrivateIp)).toBe(false);
  });
});

describe('Deleting an account with a deposit open', () => {
  async function newUser() {
    const email = `${randomUUID()}@test.local`;
    const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
    const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
    const t: string = verify.json().token;
    const h = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${t}`, ...REGION, ...extra });
    await app.inject({ method: 'PUT', url: '/me/profile', headers: h(), payload: { legalFirstName: 'Del', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
    await app.inject({ method: 'PUT', url: '/me/address', headers: h(), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
    await app.inject({ method: 'POST', url: '/me/terms', headers: h() });
    const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: h({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents: '2500' } });
    const row = await status(dep.json().deposit.id);
    return { h, row };
  }

  it('closes a deposit nobody has paid yet', async () => {
    const { h, row } = await newUser();
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: h() })).statusCode).toBe(200);
    expect(await status(row.id)).toMatchObject({ status: 'failed', failureReason: ACCOUNT_DELETED_REASON });
  });

  it('refunds a payment that lands after deletion instead of crediting it', async () => {
    const { h, row } = await newUser();
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: h() })).statusCode).toBe(200);
    const before = alerts.length;
    const paid = settled(row.id, 2500);
    expect((await webhook('Settled', paid)).statusCode).toBe(200);
    expect((await webhook('Settled', paid)).statusCode).toBe(200); // Coinflow retries
    expect(refunded.filter((r) => r === paid.id).length).toBeGreaterThanOrEqual(1); // the provider skips already-refunded payments
    expect(await status(row.id)).toMatchObject({ status: 'failed', failureReason: ACCOUNT_DELETED_REASON, ledgerTransactionId: null });
    expect(alerts.length).toBe(before);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });
});
