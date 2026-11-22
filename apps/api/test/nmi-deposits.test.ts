import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { checkLedgerInvariants, ensureSystemAccounts, releaseHold, setKycStatus, type Alert, type CoreContext, type Payer, type PaymentsProvider, type TokenCharge } from '@rip/core';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { headerGeoProvider } from '../src/providers';
import { manualPayouts } from '../src/manual-payouts';
import { manualKyc } from '../src/kyc';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

// Card deposits the way NMI works: the API hands out card-field settings, the page tokenizes the
// card, POST /wallet/deposits/:id/pay charges the token. Withdrawals are manual.

const handle = createTestDb();
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => new Date('2026-11-15T15:00:00.000Z'),
};
const SIGNING_KEY = 'nmi-webhook-signing-key-test';
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const FORM = { provider: 'nmi', tokenizationKey: 'tok-public', scriptUrl: 'https://secure.nmi.com/token/Collect.js' };

/** Tokens decide the outcome: `ok-token-<id>` approves as transaction <id>; anything else declines. */
const charges: { depositId: string; token: string; payer: Payer }[] = [];
const refunded: string[] = [];
let chargedAmountOverride: bigint | null = null;
const nmiLike: PaymentsProvider = {
  name: 'nmi',
  async createPayment() {
    return { providerRef: null, checkoutUrl: null, cardForm: FORM, settled: false };
  },
  async chargeToken({ depositId, amount, token, payer }): Promise<TokenCharge> {
    charges.push({ depositId, token, payer });
    if (token.startsWith('ok-token-')) return { approved: true, paymentId: token.slice('ok-token-'.length), amountCents: chargedAmountOverride ?? amount };
    return { approved: false, reason: 'DECLINE', paymentId: null };
  },
  async refundPayment(id) {
    refunded.push(id);
    return { kind: 'refund', refundId: `r-${id}`, amountCents: null };
  },
};

let app: FastifyInstance;
let token: string;
let userId: string;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: nmiLike,
    nmiWebhookKey: SIGNING_KEY,
    withdrawalsEnabled: true,
    payouts: manualPayouts({ supportEmail: 'support@test.local' }),
    kyc: manualKyc({ alerts: ctx.alerts }),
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
  userId = (await app.inject({ method: 'GET', url: '/me', headers: auth() })).json().user.id;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

/** The app here is a build that shows card fields (it says so with X-Rip-Card-Form). */
const CARD_APP = { 'x-rip-client': 'ios', 'x-rip-card-form': '1' };
const auth = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, ...CARD_APP, ...extra });
const balance = async () => BigInt((await app.inject({ method: 'GET', url: '/wallet', headers: auth() })).json().balanceCents);
const row = async (id: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0]!;

async function deposit(amountCents: string) {
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents } });
  expect(res.statusCode).toBe(200);
  return res.json() as { deposit: { id: string; status: string }; cardForm: typeof FORM | null; checkoutUrl: string | null };
}
const pay = (id: string, paymentToken: string, extra: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: `/wallet/deposits/${id}/pay`, headers: auth(), payload: { paymentToken, ...extra } });

function webhook(event: Record<string, unknown>, key = SIGNING_KEY) {
  const body = JSON.stringify(event);
  const nonce = randomUUID();
  const s = createHmac('sha256', key).update(`${nonce}.${body}`).digest('hex');
  return app.inject({ method: 'POST', url: '/webhooks/nmi', headers: { 'content-type': 'application/json', 'webhook-signature': `t=${nonce},s=${s}` }, payload: body });
}
const sale = (orderId: string, transactionId: string, amount: string) => ({
  event_id: randomUUID(),
  event_type: 'transaction.sale.success',
  event_body: { transaction_id: transactionId, order_id: orderId, condition: 'pendingsettlement', requested_amount: amount, action: { amount, action_type: 'sale', success: '1' } },
});

describe('NMI card deposits', () => {
  it('hands out the card fields, then credits the balance from an approved charge, once', async () => {
    const before = await balance();
    const d = await deposit('2500');
    expect(d).toMatchObject({ deposit: { status: 'pending' }, cardForm: FORM, checkoutUrl: null });
    const paid = await pay(d.deposit.id, 'ok-token-1001');
    expect(paid.statusCode).toBe(200);
    expect(paid.json()).toMatchObject({ deposit: { status: 'succeeded', amountCents: '2500' }, balanceCents: (before + 2500n).toString() });
    expect(await row(d.deposit.id)).toMatchObject({ status: 'succeeded', providerRef: '1001' });
    // A repeat (double click, retry) charges nothing more.
    const n = charges.length;
    expect((await pay(d.deposit.id, 'ok-token-1002')).json()).toMatchObject({ deposit: { status: 'succeeded' } });
    expect(charges.length).toBe(n);
    expect(await balance()).toBe(before + 2500n);
  });

  it('a decline is a 402 that keeps the deposit open for another card', async () => {
    const before = await balance();
    const d = await deposit('5000');
    const declined = await pay(d.deposit.id, 'bad-card-token');
    expect(declined.statusCode).toBe(402);
    // The processor's reason ('DECLINE') stays on the server.
    expect(declined.json().error).toMatchObject({ code: 'PAYMENT_DECLINED', message: 'Card declined.', details: { depositId: d.deposit.id, depositClosed: false } });
    expect(await row(d.deposit.id)).toMatchObject({ status: 'pending', failureReason: 'DECLINE', providerRef: null });
    expect((await pay(d.deposit.id, 'ok-token-2001')).json()).toMatchObject({ deposit: { status: 'succeeded' } });
    expect(await balance()).toBe(before + 5000n);
  });

  it('never credits a different amount than the deposit', async () => {
    const before = await balance();
    const d = await deposit('2500');
    alerts.length = 0;
    chargedAmountOverride = 100n;
    const res = await pay(d.deposit.id, 'ok-token-3001');
    chargedAmountOverride = null;
    expect(res.json()).toMatchObject({ deposit: { status: 'pending' } });
    expect(await balance()).toBe(before);
    expect(alerts.map((a) => a.code)).toEqual(['DEPOSIT_AMOUNT_MISMATCH']);
  });

  it('refuses someone else\'s deposit and a malformed token', async () => {
    expect((await pay(randomUUID(), 'ok-token-4001')).statusCode).toBe(404);
    const d = await deposit('2500');
    expect((await pay(d.deposit.id, 'x')).statusCode).toBe(400);
  });

  it('the webhook credits a sale whose answer was lost, and refunds a second sale for one deposit', async () => {
    const before = await balance();
    const d = await deposit('2500');
    expect((await webhook(sale(d.deposit.id, '5001', '25.00'))).statusCode).toBe(200);
    expect(await row(d.deposit.id)).toMatchObject({ status: 'succeeded', providerRef: '5001' });
    expect(await balance()).toBe(before + 2500n);
    expect((await webhook(sale(d.deposit.id, '5001', '25.00'))).statusCode).toBe(200); // redelivery
    alerts.length = 0;
    await webhook(sale(d.deposit.id, '5002', '25.00'));
    expect(refunded).toContain('5002');
    expect(alerts.map((a) => a.code)).toEqual(['DEPOSIT_PAID_TWICE']);
    expect(await balance()).toBe(before + 2500n);
  });

  it('reverses a refunded or charged-back credited deposit once, and holds the user', async () => {
    const d = await deposit('2500');
    await pay(d.deposit.id, 'ok-token-6001');
    const open = await deposit('2500');
    const before = await balance();
    alerts.length = 0;
    await webhook({ event_type: 'transaction.refund.success', event_body: { transaction_id: '6002', order_id: d.deposit.id } });
    await webhook({ event_type: 'chargeback.batch.complete', event_body: { count: 1, chargebacks: [{ transaction_id: '6001', reason: 'Fraud' }] } });
    expect(alerts.map((a) => [a.severity, a.code])).toEqual([['critical', 'DEPOSIT_REVERSED']]);
    expect(await balance()).toBe(before - 2500n);
    // On hold: no card charges and no new deposits until ops release.
    expect((await pay(open.deposit.id, 'ok-token-6003')).json().error.code).toBe('PAYMENTS_HOLD');
    const fresh = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents: '2500' } });
    expect(fresh.json().error.code).toBe('PAYMENTS_HOLD');
    await releaseHold(ctx, { type: 'system', name: 'test' }, userId);
  });

  it('rejects unsigned webhooks', async () => {
    const d = await deposit('2500');
    expect((await webhook(sale(d.deposit.id, '7001', '25.00'), 'wrong-key-wrong')).statusCode).toBe(401);
    const bare = await app.inject({ method: 'POST', url: '/webhooks/nmi', headers: { 'content-type': 'application/json' }, payload: JSON.stringify(sale(d.deposit.id, '7001', '25.00')) });
    expect(bare.statusCode).toBe(401);
    expect((await row(d.deposit.id)).status).toBe('pending');
  });

  it('tells app builds without card fields to use the web, without opening a deposit', async () => {
    const before = (await handle.db.select().from(schema.deposits)).length;
    for (const headers of [{ 'x-rip-client': '' }, { 'x-rip-client': 'ios', 'x-rip-card-form': '0' }]) {
      const res = await app.inject({
        method: 'POST',
        url: '/wallet/deposit',
        headers: { authorization: `Bearer ${token}`, ...REGION, ...headers, 'idempotency-key': `dep-${randomUUID()}` },
        payload: { amountCents: '2500' },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatchObject({ code: 'CARD_FORM_UNSUPPORTED', message: 'Add funds on the web for now.' });
    }
    expect((await handle.db.select().from(schema.deposits)).length).toBe(before);
  });

  it('passes the typed cardholder name and billing ZIP to the processor, else the legal name', async () => {
    const d = await deposit('2500');
    expect((await pay(d.deposit.id, 'bad-card-token', { cardholderName: '  Ann  Marie Lee ', billingZip: '10001' })).statusCode).toBe(402);
    expect(charges.at(-1)!.payer).toMatchObject({ firstName: 'Ann Marie', lastName: 'Lee', billingZip: '10001', address: { postalCode: '27514' } });
    expect((await pay(d.deposit.id, 'bad-card-token', { billingZip: 'nope' })).statusCode).toBe(400);
    await pay(d.deposit.id, 'ok-token-8001');
    expect(charges.at(-1)!.payer).toMatchObject({ firstName: 'Test', lastName: 'User', billingZip: null });
  });

  it('keeps the ledger balanced', async () => {
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });
});

describe('Manual withdrawals', () => {
  it('ask ops to check the ID, then pay by bank transfer once verified', async () => {
    alerts.length = 0;
    const wallet = (await app.inject({ method: 'GET', url: '/wallet', headers: auth() })).json();
    expect(wallet).toMatchObject({ withdrawalsEnabled: true, payoutMode: 'manual', kycStatus: 'none' });

    const id = await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(), payload: {} });
    expect(id.json()).toEqual({ status: 'pending', verificationUrl: null });
    expect(alerts.map((a) => a.code)).toEqual(['KYC_REVIEW_REQUESTED']);
    // Tapping again within the hour doesn't alert again.
    await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(), payload: {} });
    expect(alerts.filter((a) => a.code === 'KYC_REVIEW_REQUESTED')).toHaveLength(1);

    await setKycStatus(ctx, userId, 'verified', 'identity:manual:test');
    expect((await app.inject({ method: 'GET', url: '/me/payout-account', headers: auth() })).json()).toEqual({ account: { label: 'Bank transfer (we confirm details by email)' } });
    expect((await app.inject({ method: 'POST', url: '/me/payout-account/link', headers: auth() })).json().url).toMatch(/^mailto:support@test\.local\?subject=/);
  });

  it('a rejection by ops stands when the player asks again', async () => {
    expect(await setKycStatus(ctx, userId, 'rejected', 'identity:manual:test', { manual: true })).toBe(true);
    alerts.length = 0;
    const again = await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(), payload: {} });
    expect(again.json()).toEqual({ status: 'rejected', verificationUrl: null });
    expect(alerts).toEqual([]);
    const [u] = await handle.db.select({ kyc: schema.users.kycStatus }).from(schema.users).where(eq(schema.users.id, userId));
    expect(u!.kyc).toBe('rejected');
  });

  it('reports whether the ID check changed; only ops can send a verified player back to pending', async () => {
    expect(await setKycStatus(ctx, userId, 'verified', 'identity:manual:test', { manual: true })).toBe(true);
    expect(await setKycStatus(ctx, userId, 'verified', 'identity:manual:test', { manual: true })).toBe(false);
    expect(await setKycStatus(ctx, userId, 'pending', 'identity:manual')).toBe(false);
    expect(await setKycStatus(ctx, userId, 'pending', 'identity:manual:test', { manual: true })).toBe(true);
  });

  it('asks for whatever the ID check is missing (name, birthday, address) before it starts', async () => {
    const email = `${randomUUID()}@test.local`;
    const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
    const fresh = (await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION })).json().token as string;
    const as = { authorization: `Bearer ${fresh}`, ...REGION };
    await app.inject({ method: 'PUT', url: '/me/eligibility', headers: as, payload: { region: 'NC', acceptTerms: true } });
    const session = () => app.inject({ method: 'POST', url: '/me/identity/session', headers: as, payload: {} });

    const first = await session();
    expect(first.statusCode).toBe(409);
    expect(first.json().error).toMatchObject({ code: 'IDENTITY_DETAILS_REQUIRED', details: { missing: ['name', 'birthday', 'address'] } });
    await app.inject({ method: 'PUT', url: '/me/profile', headers: as, payload: { legalFirstName: 'New', legalLastName: 'Player', dateOfBirth: '1995-02-03' } });
    expect((await session()).json().error).toMatchObject({ code: 'IDENTITY_DETAILS_REQUIRED', details: { missing: ['address'] } });
    await app.inject({ method: 'PUT', url: '/me/address', headers: as, payload: { line1: '2 Main St', city: 'Durham', region: 'NC', postalCode: '27701' } });
    await app.inject({ method: 'POST', url: '/me/terms', headers: as });
    expect((await session()).json()).toEqual({ status: 'pending', verificationUrl: null });
  });
});
