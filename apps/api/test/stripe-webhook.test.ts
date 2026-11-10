import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ACCOUNT_DELETED_REASON, checkLedgerInvariants, ensureSystemAccounts, type Alert, type CoreContext, type PaymentsProvider } from '@rip/core';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

// Deposits through a provider that behaves like Stripe: nothing settles until a signed webhook says so.

const handle = createTestDb();
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => new Date('2026-11-09T15:00:00.000Z'),
};
const WEBHOOK_SECRET = `whsec_${'t'.repeat(32)}`;
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';

const stripeLike: PaymentsProvider = {
  name: 'stripe',
  publishableKey: 'pk_test_wildcard',
  async createPayment({ depositId }) {
    const id = `pi_${depositId.replaceAll('-', '')}`;
    return { providerRef: id, clientSecret: `${id}_secret_test`, settled: false };
  },
  async resumePayment(providerRef) {
    return { clientSecret: `${providerRef}_secret_test` };
  },
  async cancelPayment(providerRef) {
    if (alreadyPaid.has(providerRef)) throw new Error('This PaymentIntent has already succeeded');
    canceled.push(providerRef);
  },
  async refundPayment(providerRef) {
    refunded.push(providerRef);
  },
};
const canceled: string[] = [];
const refunded: string[] = [];
const alreadyPaid = new Set<string>();

let app: FastifyInstance;
let token: string;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: stripeLike,
    stripeWebhookSecret: WEBHOOK_SECRET,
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

function webhook(type: string, object: Record<string, unknown>, secret = WEBHOOK_SECRET) {
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return app.inject({
    method: 'POST',
    url: '/webhooks/stripe',
    headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${v1}` },
    payload: body,
  });
}

const balance = async () => (await app.inject({ method: 'GET', url: '/wallet', headers: auth() })).json().balanceCents as string;
const status = async (id: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0]!;

describe('Stripe deposits', () => {
  it('waits for the webhook: pending with a client secret, balance unchanged', async () => {
    const { res, row } = await deposit('2500');
    expect(res).toMatchObject({ deposit: { status: 'pending', amountCents: '2500' }, balanceCents: '0', publishableKey: 'pk_test_wildcard' });
    expect(res.clientSecret).toBe(`${row.providerRef}_secret_test`);
  });

  it('a retried request resumes the same payment instead of starting another', async () => {
    const key = `dep-${randomUUID()}`;
    const first = await deposit('2500', key);
    const again = await deposit('2500', key);
    expect(again.row.id).toBe(first.row.id);
    expect(again.res.clientSecret).toBe(first.res.clientSecret);
    const count = await handle.db.select().from(schema.deposits).where(eq(schema.deposits.idempotencyKey, key));
    expect(count).toHaveLength(1);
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

  it('rejects a bad signature and credits nothing', async () => {
    const { row } = await deposit('2500');
    const before = await balance();
    const res = await webhook('payment_intent.succeeded', { id: row.providerRef, amount_received: 2500, currency: 'usd' }, `whsec_${'w'.repeat(32)}`);
    expect(res.statusCode).toBe(400);
    expect((await status(row.id)).status).toBe('pending');
    expect(await balance()).toBe(before);
  });

  it('settles once on success; a replayed event changes nothing', async () => {
    const { row } = await deposit('5000');
    const before = BigInt(await balance());
    const event = { id: row.providerRef, amount_received: 5000, currency: 'usd' };
    expect((await webhook('payment_intent.succeeded', event)).statusCode).toBe(200);
    expect((await status(row.id)).status).toBe('succeeded');
    expect(BigInt(await balance())).toBe(before + 5000n);
    const polled = await app.inject({ method: 'GET', url: `/wallet/deposits/${row.id}`, headers: auth() });
    expect(polled.json()).toMatchObject({ deposit: { status: 'succeeded' }, balanceCents: (before + 5000n).toString() });
    expect((await webhook('payment_intent.succeeded', event)).statusCode).toBe(200);
    expect(BigInt(await balance())).toBe(before + 5000n);
  });

  it('does not credit a different amount or currency, and raises a critical alert', async () => {
    const { row } = await deposit('10000');
    const before = await balance();
    alerts.length = 0;
    await webhook('payment_intent.succeeded', { id: row.providerRef, amount_received: 1000, currency: 'usd' });
    await webhook('payment_intent.succeeded', { id: row.providerRef, amount_received: 10000, currency: 'eur' });
    expect((await status(row.id)).status).toBe('pending');
    expect(await balance()).toBe(before);
    expect(alerts.map((a) => [a.severity, a.code])).toEqual([
      ['critical', 'DEPOSIT_AMOUNT_MISMATCH'],
      ['critical', 'DEPOSIT_AMOUNT_MISMATCH'],
    ]);
  });

  it('a declined card keeps the deposit open so a retry can still succeed', async () => {
    const { row } = await deposit('2500');
    const before = BigInt(await balance());
    await webhook('payment_intent.payment_failed', { id: row.providerRef, last_payment_error: { message: 'Your card was declined.' } });
    expect(await status(row.id)).toMatchObject({ status: 'pending', failureReason: 'Your card was declined.' });
    await webhook('payment_intent.succeeded', { id: row.providerRef, amount_received: 2500, currency: 'usd' });
    expect((await status(row.id)).status).toBe('succeeded');
    expect(BigInt(await balance())).toBe(before + 2500n);
  });

  it('a canceled intent fails the deposit for good', async () => {
    const { row } = await deposit('2500');
    const before = await balance();
    await webhook('payment_intent.canceled', { id: row.providerRef, cancellation_reason: 'abandoned' });
    expect(await status(row.id)).toMatchObject({ status: 'failed', failureReason: 'canceled: abandoned' });
    expect(await balance()).toBe(before);
  });

  it('ignores events for intents it did not create', async () => {
    const res = await webhook('payment_intent.succeeded', { id: 'pi_someone_else', amount_received: 2500, currency: 'usd' });
    expect(res.statusCode).toBe(200);
  });

  it('keeps the ledger balanced', async () => {
    const report = await checkLedgerInvariants(handle.db);
    expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });
});

describe('Deleting an account with a card payment open', () => {
  async function newUser() {
    const email = `${randomUUID()}@test.local`;
    const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
    const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
    const t: string = verify.json().token;
    const h = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${t}`, ...REGION, ...extra });
    await app.inject({ method: 'PUT', url: '/me/profile', headers: h(), payload: { legalFirstName: 'Del', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
    await app.inject({ method: 'PUT', url: '/me/address', headers: h(), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
    const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: h({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents: '2500' } });
    const row = await status(dep.json().deposit.id);
    return { h, row };
  }

  it('cancels a payment nobody has paid yet', async () => {
    const { h, row } = await newUser();
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: h() })).statusCode).toBe(200);
    expect(canceled).toContain(row.providerRef);
    expect(await status(row.id)).toMatchObject({ status: 'failed', failureReason: ACCOUNT_DELETED_REASON });
  });

  it('refunds a payment that lands after deletion instead of crediting it', async () => {
    const { h, row } = await newUser();
    alreadyPaid.add(row.providerRef!); // the card sheet was confirmed just before deleting
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: h() })).statusCode).toBe(200);
    const before = alerts.length;
    const paid = { id: row.providerRef, amount_received: 2500, currency: 'usd' };
    expect((await webhook('payment_intent.succeeded', paid)).statusCode).toBe(200);
    expect((await webhook('payment_intent.succeeded', paid)).statusCode).toBe(200); // Stripe retries
    expect(refunded.filter((r) => r === row.providerRef)).toHaveLength(2); // same idempotency key: one refund at Stripe
    expect(await status(row.id)).toMatchObject({ status: 'failed', failureReason: ACCOUNT_DELETED_REASON, ledgerTransactionId: null });
    expect(alerts.length).toBe(before);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });
});
