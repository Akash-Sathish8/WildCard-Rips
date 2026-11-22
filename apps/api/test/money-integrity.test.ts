/**
 * Review 2026-11-21 #11 #15 #22 #25 #26 #36 #38 #39 #40 #41 #46 through the API: reversals of
 * refunded or charged-back deposits (and not of our own refunds), payments holds, card-decline caps,
 * returned payouts, Coinflow double payments, a payment for another processor's deposit, and
 * account deletion that forfeits exactly what was shown.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  checkLedgerInvariants,
  ensureSystemAccounts,
  getUserReceivable,
  markWithdrawalPaid,
  releaseHold,
  setKycStatus,
  type Alert,
  type CoreContext,
  type PaymentsProvider,
  type TokenCharge,
} from '@rip/core';
import { buildApp } from '../src/app';
import { checkWebhookCoverage } from '../src/deposit-credit';
import { manualPayouts } from '../src/manual-payouts';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const alerts: Alert[] = [];
const clock = { now: new Date('2026-11-20T15:00:00.000Z') };
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => clock.now,
};
const NMI_KEY = 'nmi-webhook-signing-key-test';
const CF_KEY = 'cf-validation-key-for-tests';
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const OPS = { type: 'system', name: 'test' } as const;

const refunded: string[] = [];
/** What NMI would say about the credited sale when asked (a refund webhook names only itself). */
let creditedSaleStands = false;
const nmiLike: PaymentsProvider = {
  name: 'nmi',
  async createPayment() {
    return { providerRef: null, checkoutUrl: null, cardForm: { provider: 'nmi', tokenizationKey: 'tok', scriptUrl: 'https://x/Collect.js' }, settled: false };
  },
  async chargeToken({ amount, token }): Promise<TokenCharge> {
    if (token.startsWith('ok-token-')) return { approved: true, paymentId: token.slice('ok-token-'.length), amountCents: amount };
    return { approved: false, reason: 'CVV2/CVC2 Mismatch', paymentId: null };
  },
  async refundPayment(id) {
    refunded.push(id);
    return { kind: 'refund', refundId: `r-${id}`, amountCents: null };
  },
  async paymentStanding() {
    return creditedSaleStands;
  },
};
const coinflowLike: PaymentsProvider = {
  name: 'coinflow',
  async createPayment() {
    return { providerRef: null, checkoutUrl: 'https://coinflow.test/pay', settled: false };
  },
  async refundPayment(id) {
    refunded.push(id);
    return { kind: 'refund', refundId: `rf_${id}`, amountCents: null };
  },
};

let app: FastifyInstance;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    // NMI takes new deposits; Coinflow's webhook still serves the deposits made with it before.
    payments: nmiLike,
    paymentProviders: [nmiLike, coinflowLike],
    nmiWebhookKey: NMI_KEY,
    coinflowWebhookKey: CF_KEY,
    withdrawalsEnabled: true,
    payouts: manualPayouts({ alerts: ctx.alerts, supportEmail: 'support@test.local' }),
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

async function newUser() {
  const email = `${randomUUID()}@test.local`;
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
  const token: string = verify.json().token;
  const h = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, ...extra });
  await app.inject({ method: 'PUT', url: '/me/profile', headers: h(), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
  await app.inject({ method: 'PUT', url: '/me/address', headers: h(), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
  await app.inject({ method: 'POST', url: '/me/terms', headers: h() });
  const id: string = (await app.inject({ method: 'GET', url: '/me', headers: h() })).json().user.id;
  return { h, id };
}
type User = Awaited<ReturnType<typeof newUser>>;

const balance = async (u: User) => BigInt((await app.inject({ method: 'GET', url: '/wallet', headers: u.h() })).json().balanceCents);
const depositRow = async (id: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0]!;
const userRow = async (id: string) => (await handle.db.select().from(schema.users).where(eq(schema.users.id, id)))[0]!;
const codes = () => alerts.map((a) => a.code);

async function openDeposit(u: User, amountCents = '2500'): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: u.h({ 'x-rip-client': 'ios', 'x-rip-card-form': '1', 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents } });
  expect(res.statusCode).toBe(200);
  return res.json().deposit.id;
}
const pay = (u: User, id: string, paymentToken: string) => app.inject({ method: 'POST', url: `/wallet/deposits/${id}/pay`, headers: u.h(), payload: { paymentToken } });

/** A credited NMI deposit paid with sale `sale`. */
async function credited(u: User, sale: string, amountCents = '2500'): Promise<string> {
  const id = await openDeposit(u, amountCents);
  expect((await pay(u, id, `ok-token-${sale}`)).json().deposit.status).toBe('succeeded');
  return id;
}

/** Played-through money a verified user can withdraw. */
async function makeWithdrawable(u: User) {
  await setKycStatus(ctx, u.id, 'verified', 'test');
  await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, u.id));
}
const withdraw = (u: User, amountCents: string) =>
  app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: u.h({ 'idempotency-key': `wd-${randomUUID()}` }), payload: { amountCents } });

function nmiWebhook(event: Record<string, unknown>) {
  const body = JSON.stringify(event);
  const nonce = randomUUID();
  const s = createHmac('sha256', NMI_KEY).update(`${nonce}.${body}`).digest('hex');
  return app.inject({ method: 'POST', url: '/webhooks/nmi', headers: { 'content-type': 'application/json', 'webhook-signature': `t=${nonce},s=${s}` }, payload: body });
}
const nmiSale = (orderId: string, transactionId: string, amount = '25.00') => ({
  event_type: 'transaction.sale.success',
  event_body: { transaction_id: transactionId, order_id: orderId, requested_amount: amount, action: { amount, action_type: 'sale', success: '1' } },
});

function cfWebhook(eventType: string, data: Record<string, unknown>, category = 'Purchase') {
  const body = JSON.stringify({ eventType, category, created: clock.now.toISOString(), data });
  return app.inject({ method: 'POST', url: '/webhooks/coinflow', headers: { 'content-type': 'application/json', authorization: CF_KEY }, payload: body });
}
async function coinflowDeposit(u: User, amountCents = 2500n): Promise<string> {
  const [row] = await handle.db.insert(schema.deposits).values({ userId: u.id, provider: 'coinflow', amountCents, idempotencyKey: `cf-${randomUUID()}` }).returning();
  return row!.id;
}
const cfSettled = (depositId: string, paymentId: string, cents = 2500) => ({ id: paymentId, webhookInfo: { depositId }, subtotal: { cents, currency: 'USD' } });

async function expectBalancedBooks() {
  expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
}

describe('Reversing refunded and charged-back deposits (#11, #15, #22)', () => {
  it('a refund in the NMI portal takes the deposit back, the shortfall is owed, and the held payout cannot be paid', async () => {
    const u = await newUser();
    const depositId = await credited(u, 'A100');
    await makeWithdrawable(u);
    const wd = await withdraw(u, '2000');
    expect(wd.statusCode).toBe(200);
    expect(await balance(u)).toBe(500n);

    alerts.length = 0;
    creditedSaleStands = false;
    expect((await nmiWebhook({ event_type: 'transaction.refund.success', event_body: { transaction_id: 'R900', order_id: depositId } })).statusCode).toBe(200);
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(2000n);
    expect((await userRow(u.id)).paymentsHoldAt).not.toBeNull();

    // Held: ops can't pay the queued withdrawal, the user can't ask for another or ship.
    await expect(markWithdrawalPaid(ctx, OPS, wd.json().withdrawal.id, 'ref')).rejects.toMatchObject({ code: 'PAYMENTS_HOLD' });
    expect((await withdraw(u, '1000')).json().error.code).toBe('PAYMENTS_HOLD');
    // A chargeback for the same deposit later changes nothing more.
    await nmiWebhook({ event_type: 'chargeback.batch.complete', event_body: { count: 1, chargebacks: [{ transaction_id: 'A100', reason: 'Fraud' }] } });
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    await expectBalancedBooks();
  });

  it('our own refund of a second sale is not reversed, and a retried sale webhook neither refunds again nor alerts again (#36)', async () => {
    const u = await newUser();
    const depositId = await credited(u, 'B100');
    alerts.length = 0;
    await nmiWebhook(nmiSale(depositId, 'B200'));
    expect(refunded.filter((r) => r === 'B200')).toHaveLength(1);
    expect(codes()).toEqual(['DEPOSIT_PAID_TWICE']);
    const [rec] = await handle.db.select().from(schema.depositRefunds).where(eq(schema.depositRefunds.paymentRef, 'B200'));
    expect(rec).toMatchObject({ provider: 'nmi', providerRef: 'r-B200', kind: 'refund', amountCents: 2500n, depositId });

    await nmiWebhook(nmiSale(depositId, 'B200')); // NMI retries the sale webhook
    expect(refunded.filter((r) => r === 'B200')).toHaveLength(1);
    // NMI reports our refund (and a void of the same sale): not the cardholder taking money back.
    await nmiWebhook({ event_type: 'transaction.refund.success', event_body: { transaction_id: 'r-B200', order_id: depositId } });
    await nmiWebhook({ event_type: 'transaction.void.success', event_body: { transaction_id: 'B200', order_id: depositId } });
    // A refund webhook that beat our record: NMI says the credited sale still stands, so it wasn't refunded.
    creditedSaleStands = true;
    await nmiWebhook({ event_type: 'transaction.refund.success', event_body: { transaction_id: 'R-unknown', order_id: depositId } });
    creditedSaleStands = false;
    expect(codes()).toEqual(['DEPOSIT_PAID_TWICE']);
    expect(await balance(u)).toBe(2500n);
    expect((await userRow(u.id)).paymentsHoldAt).toBeNull();
  });

  it('Coinflow: a chargeback reverses the credited deposit once, a payout that bounces comes back (#39)', async () => {
    const u = await newUser();
    const depositId = await coinflowDeposit(u, 5000n);
    await cfWebhook('Settled', cfSettled(depositId, 'cf-pay-1', 5000));
    expect(await balance(u)).toBe(5000n);
    await makeWithdrawable(u);
    const wd = (await withdraw(u, '3000')).json().withdrawal;
    await markWithdrawalPaid(ctx, OPS, wd.id, 'cf-ref');
    expect(await balance(u)).toBe(2000n);

    alerts.length = 0;
    // A failure that beats the payout's commit is retried by Coinflow (non-200), not dropped.
    const pending = (await withdraw(u, '1000')).json().withdrawal;
    expect((await cfWebhook('Withdraw Failure', { idempotencyKey: `withdrawal:${pending.id}`, wallet: u.id }, 'Withdraw')).statusCode).toBe(409);
    expect((await cfWebhook('Withdraw Failure', { idempotencyKey: `withdrawal:${wd.id}`, wallet: u.id, reason: 'account closed' }, 'Withdraw')).statusCode).toBe(200);
    await cfWebhook('Withdraw Failure', { idempotencyKey: `withdrawal:${wd.id}`, wallet: u.id }, 'Withdraw'); // repeat
    expect(codes().filter((c) => c !== 'WITHDRAWAL_REQUESTED')).toEqual(['PAYOUT_RETURNED']);
    const [w] = await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, wd.id));
    expect(w!.status).toBe('returned');
    expect(await balance(u)).toBe(4000n); // 2000 + 3000 back - 1000 still requested

    alerts.length = 0;
    await cfWebhook('Card Payment Chargeback Opened', { id: 'cf-pay-1', webhookInfo: { depositId }, chargebackId: 'cb_1', reasonDescription: 'Fraud' });
    await cfWebhook('Card Payment Chargeback Lost', { id: 'cf-pay-1', webhookInfo: { depositId }, chargebackId: 'cb_1' });
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(1000n);
    await releaseHold(ctx, OPS, u.id);
    await expectBalancedBooks();
  });
});

describe('Coinflow deposits (#40, #41, #46)', () => {
  it('two Settled payments racing for one deposit: one is credited, the other refunded', async () => {
    const u = await newUser();
    const depositId = await coinflowDeposit(u);
    alerts.length = 0;
    const [a, b] = await Promise.all([cfWebhook('Settled', cfSettled(depositId, 'race-a')), cfWebhook('Settled', cfSettled(depositId, 'race-b'))]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(await balance(u)).toBe(2500n);
    const winner = (await depositRow(depositId)).providerRef!;
    const loser = winner === 'race-a' ? 'race-b' : 'race-a';
    expect(refunded).toContain(loser);
    expect(refunded).not.toContain(winner);
    expect(codes()).toEqual(['DEPOSIT_PAID_TWICE']);
  });

  it('a decline after Authorized releases the deposit for a new link', async () => {
    const u = await newUser();
    const depositId = await coinflowDeposit(u);
    await cfWebhook('Card Payment Authorized', { id: 'auth-1', webhookInfo: { depositId } });
    expect((await depositRow(depositId)).providerRef).toBe('auth-1');
    await cfWebhook('Card Payment Suspected Fraud', { id: 'auth-1', webhookInfo: { depositId }, reason: 'risk' });
    expect(await depositRow(depositId)).toMatchObject({ status: 'pending', providerRef: null, failureReason: 'risk' });
  });

  it('a payment for a deposit made with the other processor is never silently dropped', async () => {
    const u = await newUser();
    const nmiDeposit = await openDeposit(u);
    alerts.length = 0;
    await cfWebhook('Settled', cfSettled(nmiDeposit, 'cf-wrong'));
    const cfDeposit = await coinflowDeposit(u);
    await nmiWebhook(nmiSale(cfDeposit, 'N-wrong'));
    expect(alerts.map((a) => [a.code, a.data?.depositId])).toEqual([
      ['DEPOSIT_PROVIDER_MISMATCH', nmiDeposit],
      ['DEPOSIT_PROVIDER_MISMATCH', cfDeposit],
    ]);
    expect(await balance(u)).toBe(0n);
  });

  it('at startup, alerts when a processor with pending deposits has its webhook off', async () => {
    const u = await newUser();
    await coinflowDeposit(u);
    alerts.length = 0;
    expect(await checkWebhookCoverage(ctx, { nmi: true, coinflow: false })).toEqual(['coinflow']);
    expect(codes()).toEqual(['WEBHOOK_KEY_MISSING']);
    expect(await checkWebhookCoverage(ctx, { nmi: true, coinflow: true })).toEqual([]);
  });
});

describe('Card-testing caps (#25)', () => {
  it('a generic decline; 3 on one deposit close it; 5 in a day stop cards, hold the user and alert', async () => {
    const u = await newUser();
    alerts.length = 0;
    const first = await openDeposit(u);
    for (let i = 1; i <= 3; i++) {
      const res = await pay(u, first, `bad-card-${i}`);
      expect(res.statusCode).toBe(402);
      expect(res.json().error).toEqual({ code: 'PAYMENT_DECLINED', message: 'Card declined.', details: { depositId: first, depositClosed: i === 3 } });
    }
    expect((await depositRow(first)).status).toBe('failed');
    const declines = await handle.db.select().from(schema.paymentDeclines).where(eq(schema.paymentDeclines.userId, u.id));
    expect(declines.map((d) => d.reason)).toEqual(['CVV2/CVC2 Mismatch', 'CVV2/CVC2 Mismatch', 'CVV2/CVC2 Mismatch']);

    const second = await openDeposit(u);
    await pay(u, second, 'bad-card-4');
    expect(codes()).toEqual([]);
    await pay(u, second, 'bad-card-5');
    expect(codes()).toEqual(['CARD_TESTING_SUSPECTED']);
    expect((await userRow(u.id)).holdReason).toMatch(/card declines/);
    expect((await pay(u, second, 'ok-token-C1')).json().error.code).toBe('PAYMENTS_HOLD');

    // Released by ops: still no more card attempts until the day is over.
    await releaseHold(ctx, OPS, u.id);
    expect((await pay(u, second, 'ok-token-C1')).json().error.code).toBe('RATE_LIMITED');
    clock.now = new Date(clock.now.getTime() + 25 * 3_600_000);
    try {
      expect((await pay(u, second, 'ok-token-C1')).json().deposit.status).toBe('succeeded');
    } finally {
      clock.now = new Date('2026-11-20T15:00:00.000Z');
    }
  });
});

describe('Deleting an account (#26, #38)', () => {
  it('refuses while a withdrawal is on its way or money could be withdrawn, and shows both', async () => {
    const u = await newUser();
    await credited(u, 'D100');
    await makeWithdrawable(u);
    const wd = (await withdraw(u, '1000')).json().withdrawal;

    const preview = (await app.inject({ method: 'GET', url: '/me/deletion', headers: u.h() })).json();
    expect(preview).toMatchObject({ balanceCents: '1500', withdrawableCents: '1500', items: 0, pendingWithdrawals: [{ id: wd.id, amountCents: '1000' }], withdrawalsEnabled: true });
    const body = { expectedBalanceCents: preview.balanceCents, expectedItems: preview.items };
    const pendingRes = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: body });
    expect(pendingRes.statusCode).toBe(409);
    expect(pendingRes.json().error.code).toBe('WITHDRAW_FIRST');

    await markWithdrawalPaid(ctx, OPS, wd.id, 'ref');
    const withdrawable = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: body });
    expect(withdrawable.json().error).toMatchObject({ code: 'WITHDRAW_FIRST', details: { withdrawableCents: '1500' } });

    // Withdrawn to zero: deletes.
    const last = (await withdraw(u, '1500')).json().withdrawal;
    await markWithdrawalPaid(ctx, OPS, last.id, 'ref');
    const ok = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: { expectedBalanceCents: '0', expectedItems: 0 } });
    expect(ok.json()).toEqual({ ok: true, forfeitedCents: '0', forfeitedItems: 0 });
    await expectBalancedBooks();
  });
});
