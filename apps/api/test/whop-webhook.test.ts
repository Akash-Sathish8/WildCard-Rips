import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ACCOUNT_DELETED_REASON, checkLedgerInvariants, ensureSystemAccounts, type Alert, type CoreContext, type PaymentsProvider } from '@rip/core';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { verifyWhopWebhook } from '../src/whop';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';
import { whopSignedHeaders } from './whop-sign';

// Deposits through a provider that behaves like Whop's embedded checkout: the API hands out a
// checkout id, and nothing settles until an authenticated `payment.succeeded` says so.

const handle = createTestDb();
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => new Date('2026-11-15T15:00:00.000Z'),
};
const SECRETS = ['ws_account_endpoint_secret', 'ws_subaccounts_endpoint_secret'];
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';

const checkouts: { depositId: string; userId: string; amount: bigint; payer: unknown }[] = [];
const refunded: string[] = [];
const whopLike: PaymentsProvider = {
  name: 'whop',
  async createPayment(p) {
    checkouts.push(p);
    // Whop returns the same configuration for the same deposit (Idempotency-Key deposit:<id>).
    return { providerRef: null, checkoutId: `ch_${p.depositId.slice(0, 8)}`, checkoutUrl: `https://whop.com/checkout/ch_${p.depositId.slice(0, 8)}`, settled: false };
  },
  async refundPayment(paymentId) {
    refunded.push(paymentId);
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
    payments: whopLike,
    whopWebhookSecrets: SECRETS,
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

/** An event the way Whop sends it: Standard Webhooks signature over the raw body. */
function webhook(type: string, data: Record<string, unknown>, secret = SECRETS[0]!) {
  const body = JSON.stringify({ id: `msg_${randomUUID()}`, type, api_version: 'v1', api_version_date: '2026-11-03', timestamp: new Date().toISOString(), account_id: 'biz_ours', data });
  return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, secret), payload: body });
}

const money = (cents: number, currency = 'usd') => ({ amount: (cents / 100).toFixed(2), currency, decimals: 2, display_decimals: 2 });

/** A paid payment for a deposit; sales tax is added on top of the subtotal. */
const paid = (depositId: string, cents: number, paymentId = `pay_${randomUUID().slice(0, 12)}`, currency = 'usd', taxCents = 0) => ({
  id: paymentId,
  status: 'paid',
  currency,
  metadata: { depositId, userId: 'ignored' },
  subtotal: money(cents, currency),
  tax_amount: taxCents ? money(taxCents, currency) : null,
  tax_behavior: 'exclusive',
  total: money(cents + taxCents, currency),
});

const balance = async () => (await app.inject({ method: 'GET', url: '/wallet', headers: auth() })).json().balanceCents as string;
const status = async (id: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0]!;

describe('Whop deposits', () => {
  it('hands out a checkout to embed and waits for the webhook; balance unchanged', async () => {
    const { res, row } = await deposit('2500');
    expect(res).toMatchObject({ deposit: { status: 'pending', amountCents: '2500' }, balanceCents: '0', checkoutId: `ch_${row.id.slice(0, 8)}` });
    expect(res.checkoutUrl).toContain('whop.com');
    expect(row.providerRef).toBeNull();
    expect(checkouts.at(-1)).toMatchObject({ depositId: row.id, amount: 2500n, payer: { firstName: 'Test', lastName: 'User' } });
  });

  it('a retried request reuses the deposit and its checkout', async () => {
    const key = `dep-${randomUUID()}`;
    const first = await deposit('2500', key);
    const again = await deposit('2500', key);
    expect(again.row.id).toBe(first.row.id);
    expect(again.res.checkoutId).toBe(first.res.checkoutId);
    expect(await handle.db.select().from(schema.deposits).where(eq(schema.deposits.idempotencyKey, key))).toHaveLength(1);
  });

  it('refuses deposits under $10 or over $2,500 (Whop\'s checkout cap)', async () => {
    for (const amountCents of ['999', '250001']) {
      const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents } });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION');
    }
  });

  it('rejects an unsigned or wrongly signed webhook and credits nothing', async () => {
    const { row } = await deposit('2500');
    const before = await balance();
    expect((await webhook('payment.succeeded', paid(row.id, 2500), 'ws_not_ours')).statusCode).toBe(401);
    const body = JSON.stringify({ type: 'payment.succeeded', data: paid(row.id, 2500) });
    const bare = await app.inject({ method: 'POST', url: '/webhooks/whop', headers: { 'content-type': 'application/json' }, payload: body });
    expect(bare.statusCode).toBe(401);
    expect((await status(row.id)).status).toBe('pending');
    expect(await balance()).toBe(before);
  });

  it('accepts either endpoint\'s secret', async () => {
    const { row } = await deposit('2500');
    const before = BigInt(await balance());
    expect((await webhook('payment.succeeded', paid(row.id, 2500), SECRETS[1])).statusCode).toBe(200);
    expect(BigInt(await balance())).toBe(before + 2500n);
  });

  it('settles once on payment.succeeded; a redelivery changes nothing', async () => {
    const { row } = await deposit('5000');
    const before = BigInt(await balance());
    const event = paid(row.id, 5000);
    expect((await webhook('payment.succeeded', event)).statusCode).toBe(200);
    expect(await status(row.id)).toMatchObject({ status: 'succeeded', providerRef: event.id });
    expect(BigInt(await balance())).toBe(before + 5000n);
    const polled = await app.inject({ method: 'GET', url: `/wallet/deposits/${row.id}`, headers: auth() });
    expect(polled.json()).toMatchObject({ deposit: { status: 'succeeded' }, balanceCents: (before + 5000n).toString() });
    expect((await webhook('payment.succeeded', event)).statusCode).toBe(200);
    expect(BigInt(await balance())).toBe(before + 5000n);
  });

  it('credits the subtotal when sales tax was added on top', async () => {
    const { row } = await deposit('10000');
    const before = BigInt(await balance());
    await webhook('payment.succeeded', paid(row.id, 10000, undefined, 'usd', 725));
    expect((await status(row.id)).status).toBe('succeeded');
    expect(BigInt(await balance())).toBe(before + 10000n);
  });

  it('refuses a different amount or currency', async () => {
    const { row } = await deposit('10000');
    const before = await balance();
    alerts.length = 0;
    await webhook('payment.succeeded', paid(row.id, 1000));
    await webhook('payment.succeeded', paid(row.id, 10000, undefined, 'eur'));
    await webhook('payment.succeeded', { ...paid(row.id, 10000), subtotal: { amount: 'lots', currency: 'usd' } });
    expect((await status(row.id)).status).toBe('pending');
    expect(await balance()).toBe(before);
    expect(alerts.map((a) => [a.severity, a.code])).toEqual([
      ['critical', 'DEPOSIT_AMOUNT_MISMATCH'],
      ['critical', 'DEPOSIT_AMOUNT_MISMATCH'],
      ['critical', 'DEPOSIT_AMOUNT_MISMATCH'],
    ]);
  });

  it('a failed payment keeps the deposit open, and the same checkout can still pay it', async () => {
    const key = `dep-${randomUUID()}`;
    const { row, res } = await deposit('2500', key);
    const before = BigInt(await balance());
    await webhook('payment.failed', { id: 'pay_declined1', status: 'open', metadata: { depositId: row.id }, failure_message: 'Your card has insufficient funds.', decline_code: 'insufficient_funds' });
    expect(await status(row.id)).toMatchObject({ status: 'pending', providerRef: null, failureReason: 'Your card has insufficient funds.' });
    expect((await deposit('2500', key)).res.checkoutId).toBe(res.checkoutId);
    await webhook('payment.succeeded', paid(row.id, 2500));
    expect((await status(row.id)).status).toBe('succeeded');
    expect(BigInt(await balance())).toBe(before + 2500n);
  });

  it('refunds a second payment for the same deposit instead of crediting it twice', async () => {
    const { row } = await deposit('2500');
    const before = BigInt(await balance());
    await webhook('payment.succeeded', paid(row.id, 2500));
    alerts.length = 0;
    const second = paid(row.id, 2500);
    await webhook('payment.succeeded', second);
    expect(BigInt(await balance())).toBe(before + 2500n);
    expect(refunded).toContain(second.id);
    expect(alerts.map((a) => a.code)).toEqual(['DEPOSIT_PAID_TWICE']);
  });

  it('raises alerts for disputes, dispute alerts and dashboard refunds of credited deposits', async () => {
    const { row } = await deposit('2500');
    const event = paid(row.id, 2500);
    await webhook('payment.succeeded', event);
    alerts.length = 0;
    await webhook('dispute_alert.created', { id: 'dspa_1', payment_id: event.id, category: 'fraud', auto_refunded: false });
    await webhook('dispute.created', { id: 'dspt_1', status: 'needs_response', payment: { id: event.id }, evidence_due_at: '2026-11-30T00:00:00Z' });
    await webhook('dispute.updated', { id: 'dspt_1', status: 'under_review', payment: { id: event.id } });
    await webhook('dispute.updated', { id: 'dspt_1', status: 'lost', payment: { id: event.id } });
    await webhook('refund.created', { id: 'rf_1', status: 'succeeded', payment: { id: event.id }, amount: 25 });
    expect(alerts.map((a) => [a.severity, a.code])).toEqual([
      ['warning', 'DISPUTE_ALERT'],
      ['critical', 'CHARGEBACK_OPENED'],
      ['critical', 'CHARGEBACK_LOST'],
      ['critical', 'CREDITED_DEPOSIT_REFUNDED'],
    ]);
  });

  it('ignores events for payments it did not start', async () => {
    alerts.length = 0;
    expect((await webhook('payment.succeeded', { id: 'pay_someone_else', subtotal: money(2500), metadata: null })).statusCode).toBe(200);
    expect((await webhook('refund.created', { id: 'rf_x', payment: { id: 'pay_someone_else' } })).statusCode).toBe(200);
    expect(alerts).toEqual([]);
  });

  it('alerts when a payout or its funding transfer fails', async () => {
    alerts.length = 0;
    const withdrawalId = randomUUID();
    await webhook('payout.updated', { id: 'wdrl_1', status: 'processing', metadata: { withdrawalId } });
    await webhook('payout.updated', { id: 'wdrl_1', status: 'failed', metadata: { withdrawalId }, failure: { message: 'Account closed' } });
    await webhook('transfer.failed', { id: 'xfer_1', metadata: { withdrawalId }, failure_reason: 'insufficient balance' });
    expect(alerts.map((a) => [a.code, a.data?.withdrawalId])).toEqual([
      ['PAYOUT_PROBLEM', withdrawalId],
      ['PAYOUT_PROBLEM', withdrawalId],
    ]);
  });

  it('keeps the ledger balanced', async () => {
    const report = await checkLedgerInvariants(handle.db);
    expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });
});

describe('Webhook authentication', () => {
  it('checks the signature, its freshness and the raw body', () => {
    const body = '{"type":"payment.succeeded"}';
    const t = 1_800_000_000;
    const h = whopSignedHeaders(body, SECRETS[0]!, t);
    const headers = { id: h['webhook-id'], timestamp: h['webhook-timestamp'], signature: h['webhook-signature'] };
    expect(verifyWhopWebhook(body, headers, SECRETS, t)).toBe(true);
    expect(verifyWhopWebhook(body, headers, [SECRETS[1]!], t)).toBe(false);
    expect(verifyWhopWebhook(`${body} `, headers, SECRETS, t)).toBe(false);
    expect(verifyWhopWebhook(body, { ...headers, id: 'msg_other' }, SECRETS, t)).toBe(false);
    expect(verifyWhopWebhook(body, headers, SECRETS, t + 3600)).toBe(false);
    expect(verifyWhopWebhook(body, { ...headers, signature: `v1,bogus ${headers.signature}` }, SECRETS, t)).toBe(true); // rotation: any listed signature
    expect(verifyWhopWebhook(body, { ...headers, signature: 'garbage' }, SECRETS, t)).toBe(false);
    expect(verifyWhopWebhook(body, {}, SECRETS, t)).toBe(false);
    expect(verifyWhopWebhook(body, headers, [], t)).toBe(false);
  });

  it('answers 404 when no secret is configured', async () => {
    const bare = await buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: whopLike,
      email: { name: 'test', async sendLoginCode() {} },
      identity: (await testIdentity()).verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: true,
      logger: false,
    });
    const res = await bare.inject({ method: 'POST', url: '/webhooks/whop', headers: { 'content-type': 'application/json' }, payload: '{}' });
    expect(res.statusCode).toBe(404);
    await bare.close();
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
    const event = paid(row.id, 2500);
    expect((await webhook('payment.succeeded', event)).statusCode).toBe(200);
    expect((await webhook('payment.succeeded', event)).statusCode).toBe(200); // Whop redelivers
    expect(refunded.filter((r) => r === event.id).length).toBeGreaterThanOrEqual(1);
    expect(await status(row.id)).toMatchObject({ status: 'failed', failureReason: ACCOUNT_DELETED_REASON, ledgerTransactionId: null });
    expect(alerts.length).toBe(before);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });
});
