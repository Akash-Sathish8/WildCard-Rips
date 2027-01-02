/**
 * Review 2026-11-21 #11 #15 #22 #26 #36 #38 #39 #40 #41 #46 through the API, on Whop: reversals of
 * refunded or disputed deposits (and not of our own refunds), payments holds, payouts that bounce,
 * double payments, a payment for another processor's deposit, and account deletion that forfeits
 * exactly what was shown.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, like } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  activatePack,
  addToPool,
  cancelShipment,
  markShipmentDelivered,
  markShipmentShipped,
  pruneExpired,
  checkLedgerInvariants,
  createPack,
  ensureSystemAccounts,
  intakeItem,
  pausePack,
  getUserReceivable,
  markWithdrawalPaid,
  openHold,
  releaseHold,
  setKycStatus,
  type Alert,
  type CoreContext,
  type PaidPayment,
  type PaymentsProvider,
} from '@rip/core';
import { buildApp } from '../src/app';
import { checkWebhookCoverage } from '../src/deposit-credit';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';
import { watchSentPayouts } from '../src/payout-watch';
import { applyWhopDispute } from '../src/whop-webhook';
import { manualPayouts, type PayoutsProvider } from '../src/payouts';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { declineWatch } from '../src/decline-watch';
import { testIdentity } from './identity-keys';
import { whopSignedHeaders } from './whop-sign';

const handle = createTestDb();
const alerts: Alert[] = [];
const clock = { now: new Date('2026-11-20T15:00:00.000Z') };
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => clock.now,
};
const WHOP_SECRET = 'ws_test_webhook_secret_for_tests';
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const OPS = { type: 'system', name: 'test' } as const;

const refunded: string[] = [];
/** Whop, answered locally: a checkout per deposit, refunds recorded. */
const whopLike: PaymentsProvider = {
  name: 'whop',
  async createPayment({ depositId }) {
    return { providerRef: null, checkoutId: `ch_${depositId.slice(0, 8)}`, checkoutUrl: `https://whop.test/checkout/${depositId}`, settled: false };
  },
  async refundPayment(id) {
    refunded.push(id);
    return { kind: 'refund', refundId: `${id}:refund`, amountCents: null };
  },
  // What Whop shows refunded of a payment (nothing unless a test says so), and its refund list.
  async paymentRefundedCents(id) {
    const shown = refundsShown.get(id);
    if (shown?.down) throw new Error('Whop is not answering');
    return shown ? shown.refundedCents : 0n;
  },
  async paymentRefunds(id) {
    return refundsShown.get(id)?.refunds ?? [];
  },
  // The whole charge, sales tax on top: what a test says Whop shows, else the deposit's own amount (no tax).
  async paymentChargedCents(id) {
    const shown = chargesShown.get(id);
    if (shown === 'down') throw new Error('Whop is not answering');
    if (shown !== undefined) return shown;
    const [dep] = await handle.db.select({ amountCents: schema.deposits.amountCents }).from(schema.deposits).where(eq(schema.deposits.providerRef, id));
    return dep?.amountCents ?? null;
  },
  // One payment as Whop's API shows it paid on our business (none unless a test says so).
  async paidPayment(id) {
    return paidShown.get(id) ?? null;
  },
};
const paidShown = new Map<string, PaidPayment>();
const chargesShown = new Map<string, bigint | 'down'>();
const refundsShown = new Map<string, { refundedCents: bigint | null; refunds: Array<{ id: string; amountCents: bigint | null }>; down?: boolean }>();

let app: FastifyInstance;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: whopLike,
    paymentProviders: [whopLike],
    whopWebhookSecrets: [WHOP_SECRET],
    whopAccountId: 'biz_test',
    withdrawalsEnabled: true,
    payouts: manualPayouts({ supportEmail: 'support@test.local' }),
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
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: u.h({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents } });
  expect(res.statusCode).toBe(200);
  expect(res.json().checkoutId).toMatch(/^ch_/);
  return res.json().deposit.id;
}

function whopWebhook(type: string, data: Record<string, unknown>) {
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, api_version: 'v1', timestamp: clock.now.toISOString(), account_id: 'biz_test', data });
  return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, WHOP_SECRET), payload: body });
}
const paid = (depositId: string, paymentId: string, amount = '25.00') => ({
  id: paymentId,
  // Real payments name the business that took them (checked live).
  account_id: 'biz_test',
  status: 'paid',
  currency: 'usd',
  metadata: { deposit_id: depositId },
  subtotal: { amount, currency: 'usd' },
  // Whop adds sales tax on top: only the subtotal is the deposit.
  total: { amount: (Number(amount) * 1.0725).toFixed(2), currency: 'usd' },
});

/** A credited Whop deposit paid with payment `paymentId`. */
async function credited(u: User, paymentId: string, amountCents = '2500'): Promise<string> {
  const id = await openDeposit(u, amountCents);
  expect((await whopWebhook('payment.succeeded', paid(id, paymentId, (Number(amountCents) / 100).toFixed(2)))).statusCode).toBe(200);
  expect((await depositRow(id)).status).toBe('succeeded');
  return id;
}

/** Played-through money a verified user can withdraw. */
async function makeWithdrawable(u: User) {
  await setKycStatus(ctx, u.id, 'verified', 'test');
  await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, u.id));
}
const withdraw = (u: User, amountCents: string) =>
  app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: u.h({ 'idempotency-key': `wd-${randomUUID()}` }), payload: { amountCents } });

async function expectBalancedBooks() {
  expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
}

describe('Whop webhooks credit deposits', () => {
  it('credits the pre-tax subtotal once, however often Whop delivers it, and refuses bad signatures', async () => {
    const u = await newUser();
    const id = await openDeposit(u);
    const body = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', data: paid(id, 'pay_once') });
    const headers = whopSignedHeaders(body, WHOP_SECRET);
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers, payload: body })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers, payload: body })).statusCode).toBe(200);
    expect((await whopWebhook('payment.succeeded', paid(id, 'pay_once'))).statusCode).toBe(200);
    expect(await balance(u)).toBe(2500n);
    expect(await depositRow(id)).toMatchObject({ status: 'succeeded', providerRef: 'pay_once' });

    const forged = whopSignedHeaders(body, 'ws_someone_else');
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: forged, payload: body })).statusCode).toBe(401);
    const stale = whopSignedHeaders(body, WHOP_SECRET, Math.floor(Date.now() / 1000) - 600);
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: stale, payload: body })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: { 'content-type': 'application/json' }, payload: body })).statusCode).toBe(401);
    // A rotated secret refuses every real event: ops hear it once (anyone can post here), not per post.
    expect(codes().filter((c) => c === 'WHOP_WEBHOOK_REFUSED')).toHaveLength(1);
  });

  it('a failed payment leaves the deposit open for another card', async () => {
    const u = await newUser();
    const id = await openDeposit(u);
    await whopWebhook('payment.failed', { id: 'pay_fail', status: 'failed', metadata: { deposit_id: id }, failure_message: 'Your card was declined.' });
    expect(await depositRow(id)).toMatchObject({ status: 'pending', failureReason: 'Your card was declined.' });
    // The decline is kept (payment_declines), once however often Whop sends the event.
    await whopWebhook('payment.failed', { id: 'pay_fail', status: 'failed', metadata: { deposit_id: id }, failure_message: 'Your card was declined.' });
    expect(await handle.db.select().from(schema.paymentDeclines).where(eq(schema.paymentDeclines.depositId, id))).toEqual([expect.objectContaining({ userId: u.id, provider: 'whop', reason: 'Your card was declined.' })]);
    await whopWebhook('payment.succeeded', paid(id, 'pay_ok'));
    expect(await balance(u)).toBe(2500n);
  });

  it('a decline is kept, and told to ops, by its code or a message we list, never by other words of Whop\'s', async () => {
    const before = clock.now;
    clock.now = new Date(before.getTime() + 12 * 60 * 60_000); // earlier tests' deposits are out of the window
    try {
      const token = 'ctok_Synthetic4471Zq';
      const answers = [
        { failure_message: `Card ${token} of Ada was declined`, decline_code: 'insufficient_funds' },
        { failure_message: `Card ${token} of Ada was declined`, decline_code: token },
        { failure_message: `Card ${token} of Ada was declined` },
        { failure_message: { card: [token] } },
        { failure_message: 'Your card was declined.', decline_code: 'expired_card' },
      ];
      const kept: (string | null)[] = [];
      for (const [n, answer] of answers.entries()) {
        const id = await openDeposit(await newUser());
        await whopWebhook('payment.failed', { id: `pay_words_${n}`, status: 'failed', metadata: { deposit_id: id }, ...answer });
        const [row] = await handle.db.select().from(schema.paymentDeclines).where(eq(schema.paymentDeclines.depositId, id));
        expect(row!.reason).toBe((await depositRow(id)).failureReason);
        kept.push(row!.reason);
      }
      const unlisted = "a reason we don't list: see Whop's dashboard";
      expect(kept).toEqual(['insufficient_funds', unlisted, unlisted, unlisted, 'Your card was declined. (expired_card)']);
      alerts.length = 0;
      expect(await declineWatch()(ctx)).toMatchObject({ alerted: true });
      expect(alerts[0]!.message).toContain(`"${unlisted}" (3)`);
      expect(JSON.stringify(alerts)).not.toMatch(/Synthetic|Ada/);
      // Reasons recorded in the old way, each in its own words: told as one, and the records stay.
      const rows = await handle.db.select().from(schema.deposits).where(eq(schema.deposits.failureReason, unlisted));
      for (const [n, row] of rows.entries()) await handle.db.update(schema.deposits).set({ failureReason: `Card ${token}${n} of Ada was declined` }).where(eq(schema.deposits.id, row.id));
      alerts.length = 0;
      expect(await declineWatch()(ctx)).toMatchObject({ alerted: true });
      expect(alerts[0]!.message).toContain(`Most common: "${unlisted}" (3)`);
      expect(JSON.stringify(alerts)).not.toMatch(/Synthetic|Ada/);
      expect((await depositRow(rows[0]!.id)).failureReason).toContain(token);
    } finally {
      clock.now = before;
    }
  });

  it("many players declined and nobody paid: ops hear once; one player's bad card, or payments still landing, stay quiet", async () => {
    const before = clock.now;
    clock.now = new Date(before.getTime() + 24 * 60 * 60_000); // earlier tests' deposits are out of the window
    try {
      const watch = declineWatch();
      const decline = async (u: Awaited<ReturnType<typeof newUser>>, n: number) => {
        const id = await openDeposit(u);
        await whopWebhook('payment.failed', { id: `pay_dec_${n}`, status: 'failed', metadata: { deposit_id: id }, failure_message: 'Your card was declined.' });
      };
      // One player, five cards: their bad luck, not an outage.
      const unlucky = await newUser();
      for (let i = 0; i < 5; i++) await decline(unlucky, i);
      alerts.length = 0;
      expect(await watch(ctx)).toMatchObject({ declinedPlayers: 1, alerted: false });
      // Four more players declined: five in all, and nobody paid.
      for (let i = 0; i < 4; i++) await decline(await newUser(), 10 + i);
      expect(await watch(ctx)).toMatchObject({ declinedPlayers: 5, paid: 0, alerted: true });
      expect(alerts).toEqual([expect.objectContaining({ severity: 'critical', code: 'DEPOSITS_DECLINING', message: expect.stringContaining('"Your card was declined." (9)') })]);
      // Five minutes on, still the same outage: not again yet.
      clock.now = new Date(clock.now.getTime() + 5 * 60_000);
      expect(await watch(ctx)).toMatchObject({ alerted: false });
      expect(alerts).toHaveLength(1);

      // A fresh watch where payments still land: quiet however many are declined.
      const landing = declineWatch();
      const u = await newUser();
      await whopWebhook('payment.succeeded', paid(await openDeposit(u), 'pay_landed'));
      expect(await landing(ctx)).toMatchObject({ declinedPlayers: 5, paid: 1, alerted: false });
    } finally {
      clock.now = before;
    }
  });

  it('a payment whose amount differs from the deposit is not credited, and ops are told', async () => {
    const u = await newUser();
    const id = await openDeposit(u);
    alerts.length = 0;
    await whopWebhook('payment.succeeded', paid(id, 'pay_short', '20.00'));
    expect(await balance(u)).toBe(0n);
    expect(codes()).toEqual(['DEPOSIT_AMOUNT_MISMATCH']);
  });
});

describe('Reversing refunded and disputed deposits (#11, #15, #22)', () => {
  it('a refund in the Whop dashboard takes the deposit back, the shortfall is owed, and the held payout cannot be paid', async () => {
    const u = await newUser();
    await credited(u, 'pay_A100');
    await makeWithdrawable(u);
    const wd = await withdraw(u, '2000');
    expect(wd.statusCode).toBe(200);
    expect(await balance(u)).toBe(500n);

    alerts.length = 0;
    expect((await whopWebhook('refund.created', { id: 'rf_900', payment_id: 'pay_A100', status: 'succeeded', amount: { amount: '25.00', currency: 'usd' } })).statusCode).toBe(200);
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(2000n);
    expect((await userRow(u.id)).paymentsHoldAt).not.toBeNull();

    // Held: ops can't pay the queued withdrawal, the user can't ask for another or ship.
    await expect(markWithdrawalPaid(ctx, OPS, wd.json().withdrawal.id, 'ref')).rejects.toMatchObject({ code: 'PAYMENTS_HOLD' });
    expect((await withdraw(u, '1000')).json().error.code).toBe('PAYMENTS_HOLD');
    // The refund's update changes nothing more. A dispute for the same payment takes nothing more
    // either (nothing is left), but ops hear: the bank may take the money a second time.
    await whopWebhook('refund.updated', { id: 'rf_900', payment_id: 'pay_A100', status: 'succeeded', amount: { amount: '25.00', currency: 'usd' } });
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    await whopWebhook('dispute.created', { id: 'dspt_1', payment: { id: 'pay_A100' }, amount: 25, status: 'needs_response' });
    expect(codes()).toEqual(['DEPOSIT_REVERSED', 'CHARGEBACK_OPENED']);
    expect(await getUserReceivable(handle.db, u.id)).toBe(2000n);
    // Owing $20 and on hold: the account can't be deleted out from under the debt.
    expect((await app.inject({ method: 'GET', url: '/me/deletion', headers: u.h() })).json().paymentsHold).toBe(true);
    const del = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: { expectedBalanceCents: '0', expectedItems: 0 } });
    expect(del.statusCode).toBe(403);
    expect(del.json().error).toMatchObject({ code: 'PAYMENTS_HOLD', details: { owedCents: '2000' } });
    expect((await userRow(u.id)).deletedAt ?? null).toBeNull();
    await expectBalancedBooks();
  });

  it('a partial refund, another, then a chargeback of the rest: each taken back once, never more than the deposit', async () => {
    const u = await newUser();
    await credited(u, 'pay_PART');
    expect(await balance(u)).toBe(2500n);
    alerts.length = 0;
    await whopWebhook('refund.created', { id: 'rf_p1', payment_id: 'pay_PART', status: 'succeeded', amount: { amount: '5.00', currency: 'usd' } });
    expect(await balance(u)).toBe(2000n);
    // The same refund again (Whop retries, or refund.updated): nothing more.
    await whopWebhook('refund.updated', { id: 'rf_p1', payment_id: 'pay_PART', status: 'succeeded', amount: { amount: '5.00', currency: 'usd' } });
    expect(await balance(u)).toBe(2000n);
    await whopWebhook('refund.created', { id: 'rf_p2', payment_id: 'pay_PART', status: 'succeeded', amount: { amount: '3.00', currency: 'usd' } });
    expect(await balance(u)).toBe(1700n);
    // Until 2026-12-13 this was taken for a replay of the first refund, and the player kept $17.
    await whopWebhook('dispute.created', { id: 'dspt_part', payment: { id: 'pay_PART' }, amount: 25, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    await whopWebhook('dispute.updated', { id: 'dspt_part', payment: { id: 'pay_PART' }, amount: 25, status: 'needs_response' });
    // The bank disputes the whole $25, though $8 went back already: ops hear, or $8 goes out twice.
    expect(codes()).toEqual(['DEPOSIT_REVERSED', 'DEPOSIT_REVERSED', 'DEPOSIT_REVERSED', 'CHARGEBACK_OPENED']);
    expect(alerts.at(-1)!.message).toContain('of which $8.00 was already refunded');
    // The same dispute delivered again: quiet.
    await whopWebhook('dispute.created', { id: 'dspt_part', payment: { id: 'pay_PART' }, amount: 25, status: 'needs_response' });
    expect(codes()).toHaveLength(4);
    await expectBalancedBooks();
  });

  it('a refund in the Whop dashboard after a chargeback took the money back: ops hear', async () => {
    const u = await newUser();
    await credited(u, 'pay_DR');
    alerts.length = 0;
    await whopWebhook('dispute.created', { id: 'dspt_dr', payment: { id: 'pay_DR' }, amount: 25, status: 'needs_response' });
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    await whopWebhook('refund.created', { id: 'rf_dr', payment_id: 'pay_DR', status: 'succeeded', amount: { amount: '25.00', currency: 'usd' } });
    expect(codes()).toEqual(['DEPOSIT_REVERSED', 'CHARGEBACK_OPENED']);
    expect(alerts.at(-1)!.message).toContain('already taken back in full');
    await expectBalancedBooks();
  });

  it('a refund still pending reverses nothing until it succeeds', async () => {
    const u = await newUser();
    await credited(u, 'pay_P1');
    alerts.length = 0;
    await whopWebhook('refund.created', { id: 'rf_p', payment_id: 'pay_P1', status: 'pending', amount: { amount: '25.00', currency: 'usd' } });
    expect(await balance(u)).toBe(2500n);
    await whopWebhook('refund.updated', { id: 'rf_p', payment_id: 'pay_P1', status: 'succeeded', amount: { amount: '10.00', currency: 'usd' } });
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    expect(await balance(u)).toBe(1500n);
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
  });

  it('a refund in the dashboard-made webhook shape (payment.id, bare amount) is reversed too; an unmatched one alerts', async () => {
    const u = await newUser();
    await credited(u, 'pay_L1');
    alerts.length = 0;
    await whopWebhook('refund.created', { id: 'rf_l', payment: { id: 'pay_L1' }, status: 'succeeded', amount: 10 });
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    expect(await balance(u)).toBe(1500n);
    alerts.length = 0;
    await whopWebhook('refund.created', { id: 'rf_x', payment: { id: 'pay_nobody' }, status: 'succeeded', amount: 10 });
    expect(codes()).toEqual(['REFUND_UNMATCHED']);
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    await expectBalancedBooks();
  });

  it('our own refund of a second payment is not reversed, and a retried webhook neither refunds again nor alerts again (#36)', async () => {
    const u = await newUser();
    const depositId = await credited(u, 'pay_B100');
    alerts.length = 0;
    await whopWebhook('payment.succeeded', paid(depositId, 'pay_B200'));
    expect(refunded.filter((r) => r === 'pay_B200')).toHaveLength(1);
    expect(codes()).toEqual(['DEPOSIT_PAID_TWICE']);
    const [rec] = await handle.db.select().from(schema.depositRefunds).where(eq(schema.depositRefunds.paymentRef, 'pay_B200'));
    expect(rec).toMatchObject({ provider: 'whop', providerRef: 'pay_B200:refund', kind: 'refund', amountCents: 2500n, depositId });

    await whopWebhook('payment.succeeded', paid(depositId, 'pay_B200')); // Whop retries
    expect(refunded.filter((r) => r === 'pay_B200')).toHaveLength(1);
    // Whop reports our refund: not the cardholder taking money back.
    await whopWebhook('refund.created', { id: 'rf_ours', payment_id: 'pay_B200', status: 'succeeded', amount: { amount: '25.00', currency: 'usd' } });
    expect(codes()).toEqual(['DEPOSIT_PAID_TWICE']);
    expect(await balance(u)).toBe(2500n);
    expect((await userRow(u.id)).paymentsHoldAt).toBeNull();
  });

  it('a dispute reverses the credited deposit once; a won dispute only alerts (#39)', async () => {
    const u = await newUser();
    await credited(u, 'pay_D1', '5000');
    alerts.length = 0;
    await whopWebhook('dispute.created', { id: 'dspt_2', payment: { id: 'pay_D1' }, amount: 50, status: 'needs_response' });
    await whopWebhook('dispute.created', { id: 'dspt_2', payment: { id: 'pay_D1' }, amount: 50, status: 'needs_response' });
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    expect(await balance(u)).toBe(0n);
    await whopWebhook('dispute.updated', { id: 'dspt_2', payment: { id: 'pay_D1' }, amount: 50, status: 'won' });
    expect(codes()).toEqual(['DEPOSIT_REVERSED', 'CHARGEBACK_WON']);
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    await expectBalancedBooks();
  });

  it('a refund, then a dispute we win: deposit:restore gives back the dispute only, once (review 2026-12-26 #1)', async () => {
    const u = await newUser();
    const depositId = await credited(u, 'pay_RW1', '10000');
    await handle.db.insert(schema.users).values({ email: 'restore-admin@rip.local', role: 'admin', displayName: 'Admin' }).onConflictDoNothing();
    const out: string[] = [];
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'restore-admin@rip.local');
    alerts.length = 0;
    // The cardholder really gets $30 back; then their bank disputes the other $70, and we win it.
    await whopWebhook('refund.created', { id: 'rf_w1', payment_id: 'pay_RW1', status: 'succeeded', amount: { amount: '30.00', currency: 'usd' } });
    await whopWebhook('dispute.created', { id: 'dspt_w1', payment: { id: 'pay_RW1' }, amount: 70, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);
    await whopWebhook('dispute.updated', { id: 'dspt_w1', payment: { id: 'pay_RW1' }, amount: 70, status: 'won' });
    await whopWebhook('dispute.updated', { id: 'dspt_w1', payment: { id: 'pay_RW1' }, amount: 70, status: 'won' }); // Whop retries
    // A won dispute moves no money by itself, however often it is delivered.
    expect(await balance(u)).toBe(0n);
    const won = alerts.find((a) => a.code === 'CHARGEBACK_WON')!;
    expect(won.message).toContain(`ops deposit:restore ${depositId} dspt_w1 `);

    // The old form (no reversal named) is refused before anything moves.
    await expect(ops['deposit:restore']!([depositId, 'won'])).rejects.toThrow(/deposit:restore <depositId> <refund or dispute id>/);
    await expect(ops['deposit:restore']!([depositId, 'dspt_nope', 'dispute', 'won'])).rejects.toThrow(/rf_w1 \(\$30\.00.*dspt_w1 \(\$70\.00/);
    expect(await balance(u)).toBe(0n);

    await ops['deposit:restore']!([depositId, 'dspt_w1', 'dispute', 'won']);
    // $70, not the whole $100: the $30 refund stays with the cardholder.
    expect(await balance(u)).toBe(7000n);
    expect(out.join('\n')).toContain('$70.00 given back');
    expect((await userRow(u.id)).paymentsHoldAt).not.toBeNull();
    await expect(ops['deposit:restore']!([depositId, 'dspt_w1', 'again'])).rejects.toThrow(/restored already/);
    await whopWebhook('dispute.updated', { id: 'dspt_w1', payment: { id: 'pay_RW1' }, amount: 70, status: 'won' });
    await whopWebhook('refund.created', { id: 'rf_w1', payment_id: 'pay_RW1', status: 'succeeded', amount: { amount: '30.00', currency: 'usd' } });
    expect(await balance(u)).toBe(7000n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    await expectBalancedBooks();
  });

  it('a dispute of the whole deposit, a late refund, the dispute won: deposit:restore keeps the refund back (review of #1)', async () => {
    const u = await newUser();
    const depositId = await credited(u, 'pay_RW2', '10000');
    await handle.db.insert(schema.users).values({ email: 'restore-admin@rip.local', role: 'admin', displayName: 'Admin' }).onConflictDoNothing();
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, 'restore-admin@rip.local');
    await whopWebhook('dispute.created', { id: 'dspt_w2', payment: { id: 'pay_RW2' }, amount: 100, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);
    await whopWebhook('refund.created', { id: 'rf_w2', payment_id: 'pay_RW2', status: 'succeeded', amount: { amount: '30.00', currency: 'usd' } });
    await whopWebhook('refund.updated', { id: 'rf_w2', payment_id: 'pay_RW2', status: 'succeeded', amount: { amount: '30.00', currency: 'usd' } }); // again
    await whopWebhook('dispute.updated', { id: 'dspt_w2', payment: { id: 'pay_RW2' }, amount: 100, status: 'won' });
    await ops['deposit:restore']!([depositId, 'dspt_w2', 'dispute', 'won']);
    expect(await balance(u)).toBe(7000n);
    await expect(ops['deposit:restore']!([depositId, 'dspt_w2', 'again'])).rejects.toThrow(/restored already/);
    expect(await balance(u)).toBe(7000n);
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    await expectBalancedBooks();
  });

  it('a dispute Whop gives no amount for is for the whole deposit: undoing an earlier refund while it is open pays nothing (review of #42)', async () => {
    const u = await newUser();
    const depositId = await credited(u, 'pay_NA1', '10000');
    await handle.db.insert(schema.users).values({ email: 'restore-admin@rip.local', role: 'admin', displayName: 'Admin' }).onConflictDoNothing();
    const out: string[] = [];
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'restore-admin@rip.local');
    await whopWebhook('refund.created', { id: 'rf_na1', payment_id: 'pay_NA1', status: 'succeeded', amount: { amount: '30.00', currency: 'usd' } });
    await whopWebhook('dispute.created', { id: 'dspt_na1', payment: { id: 'pay_NA1' }, status: 'needs_response' });
    await whopWebhook('dispute.updated', { id: 'dspt_na1', payment: { id: 'pay_NA1' }, status: 'needs_response' }); // again
    expect(await balance(u)).toBe(0n);

    // The dispute is open on all $100: the refund undone gives nothing back, and only once.
    await ops['deposit:restore']!([depositId, 'rf_na1', 'refund', 'never', 'went', 'through']);
    expect(out.join('\n')).toContain('$0.00 given back');
    expect(await balance(u)).toBe(0n);
    await expect(ops['deposit:restore']!([depositId, 'rf_na1', 'again'])).rejects.toThrow(/restored already/);
    // Both delivered again: nothing more is taken, nothing given.
    await whopWebhook('refund.updated', { id: 'rf_na1', payment_id: 'pay_NA1', status: 'succeeded', amount: { amount: '30.00', currency: 'usd' } });
    await whopWebhook('dispute.updated', { id: 'dspt_na1', payment: { id: 'pay_NA1' }, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);

    // Won: all of it comes back, once.
    await whopWebhook('dispute.updated', { id: 'dspt_na1', payment: { id: 'pay_NA1' }, status: 'won' });
    expect(await balance(u)).toBe(0n);
    await ops['deposit:restore']!([depositId, 'dspt_na1', 'dispute', 'won']);
    expect(await balance(u)).toBe(10000n);
    await expect(ops['deposit:restore']!([depositId, 'dspt_na1', 'again'])).rejects.toThrow(/restored already/);
    expect(await balance(u)).toBe(10000n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    await expectBalancedBooks();
  });

  it('a dispute or refund webhook with no id that took the money, then restored: the same webhook again moves nothing; deposit:reverse is a new claim (review of #48)', async () => {
    for (const kind of ['dispute', 'refund'] as const) {
      const u = await newUser();
      const pay = `pay_NOID_${kind}`;
      const depositId = await credited(u, pay, '10000');
      await handle.db.insert(schema.users).values({ email: 'restore-admin@rip.local', role: 'admin', displayName: 'Admin' }).onConflictDoNothing();
      const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, 'restore-admin@rip.local');
      const deliver = async (event: 'created' | 'updated') => {
        if (kind === 'dispute') await whopWebhook(`dispute.${event}`, { payment: { id: pay }, status: 'needs_response' });
        else await whopWebhook(`refund.${event}`, { payment_id: pay, status: 'succeeded', amount: { amount: '100.00', currency: 'usd' } });
      };
      await deliver('created');
      await deliver('updated');
      expect(await balance(u)).toBe(0n);
      const [rev] = await handle.db.select({ id: schema.ledgerTransactions.id }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, `deposit:${depositId}:reversed`));
      await ops['deposit:restore']!([depositId, rev!.id, 'won']);
      expect(await balance(u)).toBe(10000n);
      // Delivered again after the restore: a retry, not a new claim.
      await deliver('created');
      await deliver('updated');
      expect(await balance(u)).toBe(10000n);
      // A person saying there is a second one is a new claim, once.
      await ops['deposit:reverse']!([depositId, 'a', 'second', 'chargeback']);
      await ops['deposit:reverse']!([depositId, 'a', 'second', 'chargeback']);
      await deliver('created');
      expect(await balance(u)).toBe(0n);
      await ops['deposit:restore']!([depositId, 'by_hand:2', 'won']);
      expect(await balance(u)).toBe(10000n);
      expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
      await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    }
    await expectBalancedBooks();
  });

  it.each([
    ['ops deposit:reverse', 'hand'],
    ['a dispute webhook with no id', 'webhook'],
  ] as const)('a fully refunded deposit, then %s: the claim is on record, so undoing the refund while it is open pays nothing (review of #48)', async (_name, how) => {
    const u = await newUser();
    const pay = `pay_BH_${how}`;
    const depositId = await credited(u, pay, '10000');
    await handle.db.insert(schema.users).values({ email: 'restore-admin@rip.local', role: 'admin', displayName: 'Admin' }).onConflictDoNothing();
    const out: string[] = [];
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'restore-admin@rip.local');
    const rf = `rf_bh_${how}`;
    await whopWebhook('refund.created', { id: rf, payment_id: pay, status: 'succeeded', amount: { amount: '100.00', currency: 'usd' } });
    expect(await balance(u)).toBe(0n);
    const claim = async () => {
      if (how === 'hand') await ops['deposit:reverse']!([depositId, 'chargeback', 'seen', 'in', 'Whop']);
      else await whopWebhook('dispute.created', { payment: { id: pay }, status: 'needs_response' });
    };
    await claim();
    await claim(); // again: on record once
    if (how === 'hand') expect(out.join('\n')).toContain(`deposit:restore ${depositId} by_hand`);
    expect(await balance(u)).toBe(0n);

    // The claim is open on all $100: the refund undone gives nothing back.
    out.length = 0;
    await ops['deposit:restore']!([depositId, rf, 'refund', 'never', 'went', 'through']);
    expect(out.join('\n')).toContain('$0.00 given back');
    expect(await balance(u)).toBe(0n);
    await claim(); // and it is not taken a second time
    expect(await balance(u)).toBe(0n);

    // Won: named by_hand, all of it comes back, once.
    await ops['deposit:restore']!([depositId, 'by_hand', 'dispute', 'won']);
    expect(await balance(u)).toBe(10000n);
    await expect(ops['deposit:restore']!([depositId, 'by_hand', 'again'])).rejects.toThrow(/restored already/);
    expect(await balance(u)).toBe(10000n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);

    // That claim is over. The same webhook with no id delivered again cannot be told from a new
    // one, so it moves nothing, however often. Only a person says it is a new claim: deposit:reverse
    // takes the $100, once, and ops are not told it is held back already.
    out.length = 0;
    for (let i = 0; i < 2; i++) {
      await whopWebhook('dispute.created', { payment: { id: pay }, status: 'needs_response' });
      await whopWebhook('dispute.updated', { payment: { id: pay }, status: 'needs_response' });
      expect(await balance(u)).toBe(10000n);
    }
    await ops['deposit:reverse']!([depositId, 'a', 'second', 'chargeback']);
    expect(out[0]).toContain('$100.00');
    expect(out.join('\n')).not.toContain('holds the money back');
    expect(await balance(u)).toBe(0n);
    await ops['deposit:reverse']!([depositId, 'a', 'second', 'chargeback']);
    await whopWebhook('dispute.created', { payment: { id: pay }, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);
    await ops['deposit:restore']!([depositId, 'by_hand:2', 'dispute', 'won']);
    expect(await balance(u)).toBe(10000n);
    await whopWebhook('dispute.created', { payment: { id: pay }, status: 'needs_response' });
    expect(await balance(u)).toBe(10000n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    await expectBalancedBooks();
  });

  it.each([
    ['the refund first', ['rf', 'dspt']],
    ['the dispute first', ['dspt', 'rf']],
  ])('a full refund and a full dispute of one deposit, both undone, %s: the player has it all back (review of #42)', async (_name, order) => {
    const u = await newUser();
    const tag = order[0]!;
    const depositId = await credited(u, `pay_OV_${tag}`, '10000');
    await handle.db.insert(schema.users).values({ email: 'restore-admin@rip.local', role: 'admin', displayName: 'Admin' }).onConflictDoNothing();
    const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, 'restore-admin@rip.local');
    const refund = () => whopWebhook('refund.created', { id: `rf_ov_${tag}`, payment_id: `pay_OV_${tag}`, status: 'succeeded', amount: { amount: '100.00', currency: 'usd' } });
    const dispute = () => whopWebhook('dispute.created', { id: `dspt_ov_${tag}`, payment: { id: `pay_OV_${tag}` }, amount: 100, status: 'needs_response' });
    await refund();
    await dispute();
    expect(await balance(u)).toBe(0n);

    await ops['deposit:restore']!([depositId, `${order[0]}_ov_${tag}`, 'cleared']);
    expect(await balance(u)).toBe(0n); // the other still stands
    // Two at once: one lands.
    const both = await Promise.allSettled([1, 2].map(() => ops['deposit:restore']!([depositId, `${order[1]}_ov_${tag}`, 'cleared'])));
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await balance(u)).toBe(10000n);
    for (const name of order) await expect(ops['deposit:restore']!([depositId, `${name}_ov_${tag}`, 'again'])).rejects.toThrow(/restored already/);
    await refund();
    await dispute();
    expect(await balance(u)).toBe(10000n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    await expectBalancedBooks();
  });

  it('a dispute on a payment no deposit was credited with alerts ops', async () => {
    alerts.length = 0;
    await whopWebhook('dispute.created', { id: 'dspt_3', payment: { id: 'pay_unknown' }, amount: 10, status: 'needs_response' });
    expect(codes()).toEqual(['CHARGEBACK_OPENED']);
  });
});

describe('A payment refunded in part before its deposit was credited (fix plan #2)', () => {
  const deposited = async (depositId: string) =>
    (await handle.db.select({ kind: schema.ledgerTransactions.kind, key: schema.ledgerTransactions.idempotencyKey }).from(schema.ledgerTransactions).where(like(schema.ledgerTransactions.idempotencyKey, `deposit:${depositId}%`)))
      .map((t) => `${t.kind} ${t.key.replace(depositId, 'D')}`)
      .sort();

  it('duplicate paid webhooks at once credit the deposit once and take the refund back once: the player has what is left', async () => {
    const u = await newUser();
    const depositId = await openDeposit(u, '10000');
    refundsShown.set('pay_pre_a', { refundedCents: 3_000n, refunds: [{ id: 'rf_pre_a', amountCents: 3_000n }] });
    alerts.length = 0;
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => whopWebhook('payment.succeeded', paid(depositId, 'pay_pre_a', '100.00'))));
    expect(answers.map((a) => a.statusCode)).toEqual([200, 200, 200, 200, 200]);
    expect(await balance(u)).toBe(7_000n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    expect(await deposited(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_pre_a']);
    expect(codes().sort()).toEqual(['DEPOSIT_PARTLY_REFUNDED_BEFORE_CREDIT', 'DEPOSIT_REVERSED']);
    expect(refunded).not.toContain('pay_pre_a');
    const row = await userRow(u.id);
    expect(row.unplayedDepositCents).toBe(7_000n);
    expect(row.paymentsHoldAt).not.toBeNull();
    // The refund's own event, and another full-payment dispute: the first takes nothing, the second only the $70 left.
    await whopWebhook('refund.created', { id: 'rf_pre_a', payment_id: 'pay_pre_a', status: 'succeeded', amount: { amount: '30.00', currency: 'usd' } });
    expect(await balance(u)).toBe(7_000n);
    await whopWebhook('dispute.created', { id: 'dspt_pre_a', payment: { id: 'pay_pre_a' }, amount: 100, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    await expectBalancedBooks();
  });

  it('Whop not answering halfway leaves the deposit open and uncredited; the retry credits what is left', async () => {
    const u = await newUser();
    const depositId = await openDeposit(u, '5000');
    refundsShown.set('pay_pre_b', { refundedCents: 1_250n, refunds: [{ id: 'rf_pre_b', amountCents: 1_250n }], down: true });
    expect((await whopWebhook('payment.succeeded', paid(depositId, 'pay_pre_b', '50.00'))).statusCode).toBe(500);
    expect(await depositRow(depositId)).toMatchObject({ status: 'pending', providerRef: 'pay_pre_b' });
    expect(await balance(u)).toBe(0n);
    // It shows a refund it cannot size, then refunds that do not add up: still nothing, on a guess.
    refundsShown.set('pay_pre_b', { refundedCents: null, refunds: [] });
    expect((await whopWebhook('payment.succeeded', paid(depositId, 'pay_pre_b', '50.00'))).statusCode).toBe(500);
    refundsShown.set('pay_pre_b', { refundedCents: 1_250n, refunds: [{ id: 'rf_pre_b', amountCents: 1_000n }] });
    expect((await whopWebhook('payment.succeeded', paid(depositId, 'pay_pre_b', '50.00'))).statusCode).toBe(500);
    expect(await depositRow(depositId)).toMatchObject({ status: 'pending' });
    expect(await deposited(depositId)).toEqual([]);
    refundsShown.set('pay_pre_b', { refundedCents: 1_250n, refunds: [{ id: 'rf_pre_b', amountCents: 1_250n }] });
    expect((await whopWebhook('payment.succeeded', paid(depositId, 'pay_pre_b', '50.00'))).statusCode).toBe(200);
    expect(await balance(u)).toBe(3_750n);
    await expectBalancedBooks();
  });

  it('a second payment for that deposit is still refunded, not credited, and our own refund of it is not taken off the deposit', async () => {
    const u = await newUser();
    const depositId = await openDeposit(u, '4000');
    refundsShown.set('pay_pre_c', { refundedCents: 1_000n, refunds: [{ id: 'rf_pre_c', amountCents: 1_000n }] });
    await whopWebhook('payment.succeeded', paid(depositId, 'pay_pre_c', '40.00'));
    expect(await balance(u)).toBe(3_000n);
    alerts.length = 0;
    await whopWebhook('payment.succeeded', paid(depositId, 'pay_pre_c2', '40.00'));
    expect(refunded).toContain('pay_pre_c2');
    expect(codes()).toEqual(['DEPOSIT_PAID_TWICE']);
    await whopWebhook('refund.created', { id: 'rf_own_c2', payment_id: 'pay_pre_c2', status: 'succeeded', amount: { amount: '40.00', currency: 'usd' } });
    expect(await balance(u)).toBe(3_000n);
    expect(await deposited(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_pre_c']);
    await expectBalancedBooks();
  });

  it('a payment refunded in full is closed and never credited; one with nothing refunded is credited in full', async () => {
    const u = await newUser();
    const closed = await openDeposit(u, '2500');
    refundsShown.set('pay_pre_d', { refundedCents: 2_500n, refunds: [{ id: 'rf_pre_d', amountCents: 2_500n }] });
    alerts.length = 0;
    for (let i = 0; i < 2; i++) expect((await whopWebhook('payment.succeeded', paid(closed, 'pay_pre_d'))).statusCode).toBe(200);
    expect(await depositRow(closed)).toMatchObject({ status: 'failed' });
    expect(codes()).toEqual(['DEPOSIT_REFUNDED_BEFORE_CREDIT']);
    expect(await balance(u)).toBe(0n);
    const whole = await openDeposit(u, '2500');
    await whopWebhook('payment.succeeded', paid(whole, 'pay_pre_e'));
    expect(await balance(u)).toBe(2_500n);
    expect(await deposited(whole)).toEqual(['deposit deposit:D']);
    await expectBalancedBooks();
  });
});

describe('Whop payouts that bounce', () => {
  it('a reversed or failed payout puts the money back in the balance, once', async () => {
    const u = await newUser();
    await credited(u, 'pay_W1', '5000');
    await makeWithdrawable(u);
    const wd = (await withdraw(u, '3000')).json().withdrawal;
    await markWithdrawalPaid(ctx, OPS, wd.id, 'wdrl_1');
    expect(await balance(u)).toBe(2000n);

    alerts.length = 0;
    await whopWebhook('payout.updated', { id: 'wdrl_1', status: 'completed', amount: '30.0', metadata: { withdrawal_id: wd.id } });
    expect(await balance(u)).toBe(2000n);
    await whopWebhook('payout.reversed', { id: 'wdrl_1', status: 'reversed', amount: '30.0', metadata: { withdrawal_id: wd.id } });
    await whopWebhook('payout.reversed', { id: 'wdrl_1', status: 'reversed', amount: '30.0', metadata: { withdrawal_id: wd.id } });
    expect(codes().filter((c) => c === 'WITHDRAWAL_RETURNED')).toHaveLength(1);
    const [w] = await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, wd.id));
    expect(w!.status).toBe('returned');
    expect(await balance(u)).toBe(5000n);

    // A payout that fails before it was recorded as paid: the request is rejected and refunded.
    const pending = (await withdraw(u, '1000')).json().withdrawal;
    expect(await balance(u)).toBe(4000n);
    await whopWebhook('payout.updated', { id: 'wdrl_2', status: 'failed', amount: '10.0', metadata: { withdrawal_id: pending.id } });
    const [p] = await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, pending.id));
    expect(p!.status).toBe('rejected');
    expect(await balance(u)).toBe(5000n);
    await expectBalancedBooks();
  });
});

describe('Double payments and other processors (#40, #41, #46)', () => {
  it('two payments racing for one deposit: one is credited, the other refunded', async () => {
    const u = await newUser();
    const depositId = await openDeposit(u);
    alerts.length = 0;
    const [a, b] = await Promise.all([whopWebhook('payment.succeeded', paid(depositId, 'pay_race_a')), whopWebhook('payment.succeeded', paid(depositId, 'pay_race_b'))]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(await balance(u)).toBe(2500n);
    const winner = (await depositRow(depositId)).providerRef!;
    const loser = winner === 'pay_race_a' ? 'pay_race_b' : 'pay_race_a';
    expect(refunded).toContain(loser);
    expect(refunded).not.toContain(winner);
    expect(codes()).toEqual(['DEPOSIT_PAID_TWICE']);
  });

  it('a Whop payment for no deposit, or one this database does not have, tells ops', async () => {
    alerts.length = 0;
    await whopWebhook('payment.succeeded', { id: 'pay_stray1', status: 'paid', currency: 'usd', metadata: {}, subtotal: { amount: '10.00', currency: 'usd' } });
    await whopWebhook('payment.succeeded', paid(randomUUID(), 'pay_stray2'));
    expect(alerts.map((a) => [a.code, a.data?.paymentId])).toEqual([['DEPOSIT_PAYMENT_UNMATCHED', 'pay_stray1'], ['DEPOSIT_PAYMENT_UNMATCHED', 'pay_stray2']]);
  });

  it('a Whop payment for a deposit made with an older processor is never silently dropped', async () => {
    const u = await newUser();
    const [old] = await handle.db.insert(schema.deposits).values({ userId: u.id, provider: 'usdc', amountCents: 2500n, idempotencyKey: `old-${randomUUID()}` }).returning();
    alerts.length = 0;
    await whopWebhook('payment.succeeded', paid(old!.id, 'pay_wrong'));
    expect(alerts.map((a) => [a.code, a.data?.depositId])).toEqual([['DEPOSIT_PROVIDER_MISMATCH', old!.id]]);
    expect(await balance(u)).toBe(0n);
  });

  it('at startup, alerts when Whop has pending deposits and its webhook is off', async () => {
    const u = await newUser();
    await openDeposit(u);
    alerts.length = 0;
    expect(await checkWebhookCoverage(ctx, { whop: false })).toEqual(['whop']);
    expect(codes()).toEqual(['WEBHOOK_KEY_MISSING']);
    expect(await checkWebhookCoverage(ctx, { whop: true })).toEqual([]);
  });
});

describe('Deleting an account (#26, #38)', () => {
  it('refuses while a withdrawal is on its way or money could be withdrawn, and shows both', async () => {
    const u = await newUser();
    await credited(u, 'pay_D100');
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

describe('Deleting an account while a Whop payout is on its way, or a prize is to ship', () => {
  it('waits for the payout to arrive; one that bounces after the account is gone tells ops it went to revenue', async () => {
    const u = await newUser();
    await credited(u, 'pay_DWHOP');
    await makeWithdrawable(u);
    const wd = (await withdraw(u, '2500')).json().withdrawal;
    // Sent through Whop, in transit to the bank (payout-watch.ts follows it there).
    await markWithdrawalPaid(ctx, OPS, wd.id, 'wdrl_del');
    await handle.db.update(schema.withdrawals).set({ payoutMethod: 'whop_bank', payoutStatus: 'processing (in_transit)' }).where(eq(schema.withdrawals.id, wd.id));

    const preview = (await app.inject({ method: 'GET', url: '/me/deletion', headers: u.h() })).json();
    expect(preview).toMatchObject({ balanceCents: '0', pendingWithdrawals: [{ id: wd.id, amountCents: '2500' }] });
    const body = { expectedBalanceCents: '0', expectedItems: 0 };
    const refused = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: body });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toMatchObject({ code: 'WITHDRAW_FIRST', message: 'Your withdrawal is in progress. Delete your account once it settles.' });
    expect((await userRow(u.id)).deletedAt).toBeNull();

    // Arrived: deleting goes ahead.
    await handle.db.update(schema.withdrawals).set({ payoutStatus: 'completed', payoutArrivedAt: clock.now }).where(eq(schema.withdrawals.id, wd.id));
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: body })).json()).toEqual({ ok: true, forfeitedCents: '0', forfeitedItems: 0 });

    // Days later the bank sends it back: nobody's balance to put it in, so it is revenue, and ops hear at once.
    alerts.length = 0;
    expect((await whopWebhook('payout.reversed', { id: 'wdrl_del', status: 'reversed', amount: '25.0', metadata: { withdrawal_id: wd.id } })).statusCode).toBe(200);
    expect(alerts).toEqual([expect.objectContaining({ severity: 'critical', code: 'WITHDRAWAL_RETURNED_TO_REVENUE', data: expect.objectContaining({ withdrawalId: wd.id, payoutId: 'wdrl_del' }) })]);
    expect(alerts[0]!.message).toMatch(/deleted their account/);
    const [w] = await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, wd.id));
    expect(w!.status).toBe('returned');
    await expectBalancedBooks();
  });

  it('a payout returned to the balance, spent, and the account then deleted: the late alert never says revenue, so nobody pays it a second time', async () => {
    const { item } = await intakeItem(ctx, OPS, {
      categoryId: 'fragrances',
      title: 'Bought With A Return',
      attributes: { brand: 'Test House', name: 'Bought With A Return', concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: '1000' },
      costBasisCents: 500n,
    });
    const pack = await createPack(ctx, OPS, { slug: `returned-${randomUUID().slice(0, 8)}`, name: 'Returned then spent', categoryId: 'fragrances', tier: 'starter', priceCents: 2_500n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
    await addToPool(ctx, OPS, pack.id, [{ itemId: item.id, weight: 1 }]);
    await activatePack(ctx, OPS, pack.id);
    const u = await newUser();
    await credited(u, 'pay_RETSPENT');
    await makeWithdrawable(u);
    const wd = (await withdraw(u, '2500')).json().withdrawal;
    await markWithdrawalPaid(ctx, OPS, wd.id, 'wdrl_retspent');
    await handle.db.update(schema.withdrawals).set({ payoutMethod: 'whop_bank' }).where(eq(schema.withdrawals.id, wd.id));

    // The bank sends it back while alert email is down.
    const working = ctx.alerts;
    ctx.alerts = { send: async () => { throw new Error('email is down'); } };
    try {
      expect((await whopWebhook('payout.reversed', { id: 'wdrl_retspent', status: 'reversed', amount: '25.0', metadata: { withdrawal_id: wd.id } })).statusCode).toBe(200);
    } finally {
      ctx.alerts = working;
    }
    expect(await balance(u)).toBe(2500n);
    const buy = await app.inject({ method: 'POST', url: `/packs/${pack.id}/purchase`, headers: u.h({ 'idempotency-key': `buy-${randomUUID()}` }), payload: {} });
    expect(buy.statusCode, buy.body).toBe(200);
    await pausePack(ctx, OPS, pack.id, 'test');
    const gone = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: { expectedBalanceCents: '0', expectedItems: 1 } });
    expect(gone.json()).toMatchObject({ ok: true, forfeitedCents: '0' });

    alerts.length = 0;
    const unused = async () => { throw new Error('unused'); };
    const payouts: PayoutsProvider = { name: 'whop', auto: true, payoutAccount: async () => null, sendPayout: unused, payoutState: unused };
    const quiet = { info() {}, error() {}, warn() {} } as never;
    for (const minutes of [20, 40]) await watchSentPayouts({ ...ctx, now: () => new Date(clock.now.getTime() + minutes * 60_000) }, payouts, quiet);
    const aboutIt = alerts.filter((a) => a.data?.withdrawalId === wd.id);
    expect(aboutIt).toEqual([expect.objectContaining({ severity: 'warning', code: 'WITHDRAWAL_RETURNED' })]);
    expect(aboutIt[0]!.message).not.toMatch(/by hand|revenue/);
    await expectBalancedBooks();
  });

  async function waitingToShip() {
    const { item } = await intakeItem(ctx, OPS, {
      categoryId: 'fragrances',
      title: 'Deleted Before Shipping',
      attributes: { brand: 'Test House', name: 'Deleted Before Shipping', concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: '1000' },
      costBasisCents: 500n,
    });
    const pack = await createPack(ctx, OPS, { slug: `ship-del-${randomUUID().slice(0, 8)}`, name: 'Ship then delete', categoryId: 'fragrances', tier: 'starter', priceCents: 1_500n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
    await addToPool(ctx, OPS, pack.id, [{ itemId: item.id, weight: 1 }]);
    await activatePack(ctx, OPS, pack.id);
    const u = await newUser();
    const depositId = await credited(u, `pay_SHIPDEL_${randomUUID()}`);
    const buy = await app.inject({ method: 'POST', url: `/packs/${pack.id}/purchase`, headers: u.h({ 'idempotency-key': `buy-${randomUUID()}` }), payload: {} });
    expect(buy.statusCode, buy.body).toBe(200);
    const pullId: string = buy.json().pull.id;
    const ship = await app.inject({ method: 'POST', url: `/pulls/${pullId}/ship`, headers: u.h({ 'idempotency-key': `ship-${randomUUID()}` }), payload: {} });
    expect(ship.statusCode, ship.body).toBe(200);
    const shipmentId: string = ship.json().shipment.id;
    await pausePack(ctx, OPS, pack.id, 'test');
    const shipment = async () => (await handle.db.select().from(schema.shipments).where(eq(schema.shipments.id, shipmentId)))[0]!;
    return { u, shipmentId, shipment, depositId };
  }

  const cleared = { recipientName: '', line1: '', line2: null, city: '', region: '', postalCode: '', country: '' };

  it.each(['canceled', 'delivered', 'shipped'])('deleting with a %s order keeps only the address still needed for delivery', async (state) => {
    const { u, shipmentId, shipment } = await waitingToShip();
    if (state === 'canceled') await cancelShipment(ctx, OPS, shipmentId, 'test');
    else await markShipmentShipped(ctx, OPS, shipmentId, 'UPS', '12345');
    if (state === 'delivered') await markShipmentDelivered(ctx, OPS, shipmentId);
    await pruneExpired(ctx);
    const before = await shipment();
    expect(before.line1).toBe('1 Franklin St');
    const preview = (await app.inject({ method: 'GET', url: '/me/deletion', headers: u.h() })).json();
    const res = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: { expectedBalanceCents: preview.balanceCents, expectedItems: preview.items } });
    expect(res.statusCode, res.body).toBe(200);
    if (state === 'shipped') {
      await pruneExpired(ctx);
      expect(await shipment()).toEqual(before);
      await markShipmentDelivered(ctx, OPS, shipmentId);
      await pruneExpired(ctx);
    }
    expect(await shipment()).toMatchObject({ ...cleared, status: state === 'canceled' ? state : 'delivered', trackingNumber: before.trackingNumber, feeTransactionId: before.feeTransactionId, pullId: before.pullId });
    await expectBalancedBooks();
  });

  it('a prize waiting to ship: the shipment is canceled and ops hear which one', async () => {
    const { u, shipmentId, depositId } = await waitingToShip();
    const deposit = await depositRow(depositId);
    await handle.db.update(schema.users).set({ signupCreator: 'test', payoutOwnLabel: 'Bank ••1234', whopAccountId: 'biz_keep' }).where(eq(schema.users.id, u.id));
    await handle.db.insert(schema.payoutDestinations).values({ userId: u.id, method: 'usdc_solana', address: 'saved' });
    const preview = (await app.inject({ method: 'GET', url: '/me/deletion', headers: u.h() })).json();
    expect(preview).toMatchObject({ items: 1, shippingItems: 1 });
    alerts.length = 0;
    const res = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: { expectedBalanceCents: preview.balanceCents, expectedItems: preview.items } });
    expect(res.statusCode, res.body).toBe(200);
    const [s] = await handle.db.select().from(schema.shipments).where(eq(schema.shipments.id, shipmentId));
    expect(s).toMatchObject({ status: 'canceled', ...cleared });
    expect((await app.inject({ method: 'GET', url: '/me', headers: u.h() })).statusCode).toBe(401);
    expect(await userRow(u.id)).toMatchObject({ signupCreator: null, signupRegion: null, payoutOwnLabel: null, whopAccountId: 'biz_keep' });
    expect(await handle.db.select().from(schema.payoutDestinations).where(eq(schema.payoutDestinations.userId, u.id))).toHaveLength(0);
    expect(await handle.db.select().from(schema.addresses).where(eq(schema.addresses.userId, u.id))).toHaveLength(0);
    expect(await depositRow(depositId)).toEqual(deposit);
    expect(alerts.filter((a) => a.code === 'SHIPMENT_CANCELLED_BY_DELETION')).toEqual([
      expect.objectContaining({ severity: 'warning', data: expect.objectContaining({ shipmentId, itemId: s!.itemId, itemTitle: 'Deleted Before Shipping', userId: u.id }) }),
    ]);
    const msg = alerts.find((a) => a.code === 'SHIPMENT_CANCELLED_BY_DELETION')!.message;
    expect(msg).toContain(shipmentId);
    expect(msg).toContain('Deleted Before Shipping');
    await expectBalancedBooks();
  });
});

describe('Deleting an account with added funds left (Akash, 2026-12-16)', () => {
  async function packAt(priceCents: bigint): Promise<string> {
    const { item } = await intakeItem(ctx, OPS, {
      categoryId: 'fragrances',
      title: `Rip first ${priceCents}`,
      attributes: { brand: 'Test House', name: `Rip first ${priceCents}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: '1000' },
      costBasisCents: 500n,
    });
    const pack = await createPack(ctx, OPS, { slug: `rip-first-${randomUUID().slice(0, 8)}`, name: 'Rip first', categoryId: 'fragrances', tier: 'starter', priceCents, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
    await addToPool(ctx, OPS, pack.id, [{ itemId: item.id, weight: 1 }]);
    await activatePack(ctx, OPS, pack.id);
    return pack.id;
  }

  it('offers support while unused funds buy a pack and confirms forfeiture otherwise', async () => {
    const u = await newUser();
    await credited(u, 'pay_RIPFIRST');
    const packId = await packAt(1500n);
    const preview = (await app.inject({ method: 'GET', url: '/me/deletion', headers: u.h() })).json();
    expect(preview).toMatchObject({ balanceCents: '2500', withdrawableCents: '0', ripFirstCents: '2500' });
    const body = { expectedBalanceCents: preview.balanceCents, expectedItems: preview.items };
    const refused = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: body });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toMatchObject({ code: 'RIP_FIRST', message: 'Your $25.00 in added funds is unused. Email support@ripwildcard.com to close without buying a pack.', details: { ripFirstCents: '2500' } });
    expect(await balance(u)).toBe(2500n);

    // No pack they can open: nothing to spend it on, so deleting is never a dead end.
    await pausePack(ctx, OPS, packId, 'test');
    expect((await app.inject({ method: 'GET', url: '/me/deletion', headers: u.h() })).json().ripFirstCents).toBe('0');
    const ok = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: body });
    expect(ok.json()).toEqual({ ok: true, forfeitedCents: '2500', forfeitedItems: 0 });
    await expectBalancedBooks();
  });
});

describe('Whop money events on another account (a player\'s sub-account)', () => {
  const onAccount = (account: string, type: string, data: Record<string, unknown>) => {
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, api_version: 'v1', timestamp: clock.now.toISOString(), account_id: account, data });
    return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, WHOP_SECRET), payload: body });
  };

  it('a payment a player took on their own sub-account, naming their deposit, credits nobody and ops hear at once', async () => {
    const u = await newUser();
    const id = await openDeposit(u);
    alerts.length = 0;
    const res = await onAccount('biz_player_sub', 'payment.succeeded', { ...paid(id, 'pay_on_sub'), account_id: 'biz_player_sub' });
    expect(res.statusCode).toBe(200);
    expect((await depositRow(id)).status).toBe('pending');
    expect(await balance(u)).toBe(0n);
    expect(alerts).toEqual([expect.objectContaining({ code: 'WHOP_EVENT_OTHER_ACCOUNT', severity: 'critical' })]);
    // Ours still credits the same deposit afterwards.
    expect((await whopWebhook('payment.succeeded', paid(id, 'pay_ours'))).statusCode).toBe(200);
    expect((await depositRow(id)).status).toBe('succeeded');
    await expectBalancedBooks();
  });

  it('a refund or dispute on another account takes nothing back, even for a payment id we know', async () => {
    const u = await newUser();
    await credited(u, 'pay_KEEP');
    alerts.length = 0;
    await onAccount('biz_player_sub', 'refund.created', { id: 'rf_sub', payment: { id: 'pay_KEEP' }, status: 'succeeded', amount: '25.00' });
    await whopWebhook('dispute.created', { id: 'dspt_sub', account_id: 'biz_player_sub', payment: { id: 'pay_KEEP' }, amount: 25, status: 'needs_response' });
    expect(await balance(u)).toBe(2500n);
    expect(codes()).toEqual(['WHOP_EVENT_OTHER_ACCOUNT', 'WHOP_EVENT_OTHER_ACCOUNT']);
  });

  const unowned = (type: string, data: Record<string, unknown>) => {
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, api_version: 'v1', timestamp: clock.now.toISOString(), data });
    return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, WHOP_SECRET), payload: body });
  };
  const noAccount = (depositId: string, paymentId: string) => {
    const { account_id: _, ...data } = paid(depositId, paymentId);
    return data;
  };

  it('a payment naming no account credits nobody, and ops hear at once, unless Whop shows it paid on our business', async () => {
    const u = await newUser();
    const id = await openDeposit(u);
    alerts.length = 0;
    const res = await unowned('payment.succeeded', noAccount(id, 'pay_no_account'));
    expect(res.statusCode).toBe(200);
    expect(await depositRow(id)).toMatchObject({ status: 'pending', providerRef: null });
    expect(await balance(u)).toBe(0n);
    expect(alerts).toEqual([expect.objectContaining({ code: 'WHOP_EVENT_NO_ACCOUNT', severity: 'critical', data: expect.objectContaining({ depositId: id, confirmed: false }) })]);
    await expectBalancedBooks();
  });

  it('a payment naming no account that Whop shows paid on our business is credited, from what Whop shows', async () => {
    const u = await newUser();
    const id = await openDeposit(u);
    paidShown.set('pay_no_account_ours', { paymentId: 'pay_no_account_ours', depositId: id, chargeId: null, amountCents: 2500n, currency: 'usd', paidAt: clock.now, settlesAt: null, refunded: false, refundedCents: 0n });
    alerts.length = 0;
    expect((await unowned('payment.succeeded', noAccount(id, 'pay_no_account_ours'))).statusCode).toBe(200);
    expect(await depositRow(id)).toMatchObject({ status: 'succeeded', providerRef: 'pay_no_account_ours' });
    expect(await balance(u)).toBe(2500n);
    expect(alerts).toEqual([expect.objectContaining({ code: 'WHOP_EVENT_NO_ACCOUNT', severity: 'warning', data: expect.objectContaining({ confirmed: true }) })]);
    await expectBalancedBooks();
  });

  it('a refund or dispute naming no account takes nothing back, and ops hear', async () => {
    const u = await newUser();
    await credited(u, 'pay_KEEP2');
    alerts.length = 0;
    await unowned('refund.created', { id: 'rf_none', payment_id: 'pay_KEEP2', status: 'succeeded', amount: '25.00' });
    await unowned('dispute.created', { id: 'dspt_none', payment: { id: 'pay_KEEP2' }, amount: 25, status: 'needs_response' });
    expect(await balance(u)).toBe(2500n);
    expect(codes()).toEqual(['WHOP_EVENT_NO_ACCOUNT', 'WHOP_EVENT_NO_ACCOUNT']);
  });

  it('a decline or a won dispute naming no account changes no balance, so it is still handled, and ops hear', async () => {
    const u = await newUser();
    const id = await openDeposit(u);
    alerts.length = 0;
    await unowned('payment.failed', { id: 'pay_fail_none', status: 'failed', metadata: { deposit_id: id }, failure_message: 'Your card was declined.' });
    expect(await depositRow(id)).toMatchObject({ status: 'pending', failureReason: 'Your card was declined.' });
    const v = await newUser();
    await credited(v, 'pay_WON_NONE');
    await whopWebhook('dispute.created', { id: 'dspt_won_none', payment: { id: 'pay_WON_NONE' }, amount: 25, status: 'needs_response' });
    await unowned('dispute.updated', { id: 'dspt_won_none', payment: { id: 'pay_WON_NONE' }, amount: 25, status: 'won' });
    expect(await balance(v)).toBe(0n);
    expect(alerts.filter((a) => a.code === 'WHOP_EVENT_NO_ACCOUNT')).toEqual([expect.objectContaining({ severity: 'warning' }), expect.objectContaining({ severity: 'warning' })]);
    expect(codes()).toContain('CHARGEBACK_WON');
  });

  it('a dispute that names its payment as payment_id is still matched and reversed', async () => {
    const u = await newUser();
    await credited(u, 'pay_FLAT');
    alerts.length = 0;
    await whopWebhook('dispute.created', { id: 'dspt_flat', account_id: 'biz_test', payment_id: 'pay_FLAT', amount: 25, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    await expectBalancedBooks();
  });
});

describe('Card money clears before it can be withdrawn', () => {
  const DAY = 86_400_000;
  const clearing = whopLike as { clearingMs?: number };
  const start = clock.now;
  const wallet = async (u: User) => (await app.inject({ method: 'GET', url: '/wallet', headers: u.h() })).json();
  const paidSettling = (depositId: string, paymentId: string, settlesAt: string | null, amount = '25.00') => ({ ...paid(depositId, paymentId, amount), settlement_time_at: settlesAt });

  beforeEach(() => {
    clearing.clearingMs = 5 * DAY;
    clock.now = start;
  });
  afterEach(() => {
    delete clearing.clearingMs;
    clock.now = start;
  });

  it('playable at once, withdrawable when Whop settles it (its settlement time), and the wallet says when', async () => {
    const u = await newUser();
    const id = await openDeposit(u);
    const settles = new Date(start.getTime() + 3 * DAY).toISOString();
    await whopWebhook('payment.succeeded', paidSettling(id, 'pay_CLR1', settles));
    await makeWithdrawable(u); // played through: only clearing holds it back now
    expect(await wallet(u)).toMatchObject({ balanceCents: '2500', withdrawableCents: '0', clearingCents: '2500', clearsAt: settles });
    const early = await withdraw(u, '1000');
    expect(early.json().error).toMatchObject({ code: 'INSUFFICIENT_FUNDS', details: { availableCents: '0', clearingCents: '2500', clearsAt: settles } });

    clock.now = new Date(start.getTime() + 3 * DAY + 1);
    expect(await wallet(u)).toMatchObject({ withdrawableCents: '2500', clearingCents: '0', clearsAt: null });
    expect((await withdraw(u, '1000')).statusCode).toBe(200);
    await expectBalancedBooks();
  });

  it('deleting the account while it clears: says when, never "withdraw first" for money a withdrawal refuses', async () => {
    const u = await newUser();
    const settles = new Date(start.getTime() + 3 * DAY).toISOString();
    await whopWebhook('payment.succeeded', paidSettling(await openDeposit(u), 'pay_CLRDEL', settles));
    await makeWithdrawable(u);
    const preview = (await app.inject({ method: 'GET', url: '/me/deletion', headers: u.h() })).json();
    expect(preview).toMatchObject({ balanceCents: '2500', withdrawableCents: '0', withdrawableLaterCents: '2500', clearsAt: settles });
    const body = { expectedBalanceCents: preview.balanceCents, expectedItems: preview.items };
    const res = await app.inject({ method: 'DELETE', url: '/me', headers: u.h(), payload: body });
    expect(res.json().error).toMatchObject({ code: 'WITHDRAW_FIRST', details: { withdrawableLaterCents: '2500', clearsAt: settles } });
    expect(res.json().error.message).toMatch(/still clearing/);
    // And the withdrawal it would have sent them to does refuse it.
    expect((await withdraw(u, '1000')).json().error.code).toBe('INSUFFICIENT_FUNDS');
  });

  it('without a settlement time from Whop it clears after 5 days; a far-off one is capped at 14', async () => {
    const u = await newUser();
    await whopWebhook('payment.succeeded', paidSettling(await openDeposit(u), 'pay_CLR2', null));
    await makeWithdrawable(u);
    expect((await wallet(u)).clearsAt).toBe(new Date(start.getTime() + 5 * DAY).toISOString());

    const v = await newUser();
    await whopWebhook('payment.succeeded', paidSettling(await openDeposit(v), 'pay_CLR3', '2027-06-01T00:00:00.000Z'));
    expect((await wallet(v)).clearsAt).toBe(new Date(start.getTime() + 14 * DAY).toISOString());
  });

  it('older money stays withdrawable beside a deposit still clearing; only the larger of unplayed and clearing is held', async () => {
    const u = await newUser();
    await credited(u, 'pay_OLD');
    await makeWithdrawable(u);
    clock.now = new Date(start.getTime() + 6 * DAY); // the first has cleared (5 days, no settlement time)
    const id = await openDeposit(u, '1000');
    await whopWebhook('payment.succeeded', paidSettling(id, 'pay_NEW', new Date(clock.now.getTime() + 2 * DAY).toISOString(), '10.00'));
    // $25 older and played, $10 new: unplayed and clearing at once, held back once.
    expect(await wallet(u)).toMatchObject({ balanceCents: '3500', unplayedCents: '1000', clearingCents: '1000', withdrawableCents: '2500' });
    expect((await withdraw(u, '2600')).json().error.code).toBe('INSUFFICIENT_FUNDS');
    expect((await withdraw(u, '2500')).statusCode).toBe(200);
    await expectBalancedBooks();
  });

  it('a partial refund of a deposit still clearing: only what is still credited of it is held back (review of #43)', async () => {
    const u = await newUser();
    await credited(u, 'pay_OLD_PR');
    await makeWithdrawable(u);
    clock.now = new Date(start.getTime() + 6 * DAY); // the first has cleared
    const id = await openDeposit(u, '1000');
    await whopWebhook('payment.succeeded', paidSettling(id, 'pay_NEW_PR', new Date(clock.now.getTime() + 2 * DAY).toISOString(), '10.00'));
    expect(await wallet(u)).toMatchObject({ balanceCents: '3500', clearingCents: '1000', withdrawableCents: '2500' });
    // $4 of the $10 goes back to the card: $6 of it is still here, and still clearing.
    await whopWebhook('refund.created', { id: 'rf_clr_pr', payment_id: 'pay_NEW_PR', status: 'succeeded', amount: { amount: '4.00', currency: 'usd' } });
    await whopWebhook('refund.updated', { id: 'rf_clr_pr', payment_id: 'pay_NEW_PR', status: 'succeeded', amount: { amount: '4.00', currency: 'usd' } }); // again
    expect(await wallet(u)).toMatchObject({ balanceCents: '3100', unplayedCents: '600', clearingCents: '600', withdrawableCents: '2500' });
    await releaseHold(ctx, OPS, u.id, await openHold(ctx.db, u.id));
    expect((await withdraw(u, '2600')).json().error.code).toBe('INSUFFICIENT_FUNDS');
    expect((await withdraw(u, '2500')).statusCode).toBe(200);
    // The rest disputed: nothing of it is credited, so nothing is clearing.
    await whopWebhook('dispute.created', { id: 'dspt_clr_pr', payment: { id: 'pay_NEW_PR' }, status: 'needs_response' });
    expect(await wallet(u)).toMatchObject({ balanceCents: '0', clearingCents: '0', withdrawableCents: '0', clearsAt: null });
    await expectBalancedBooks();
  });

  it('a refund or a dispute while clearing takes the money back and holds the account', async () => {
    const u = await newUser();
    await whopWebhook('payment.succeeded', paidSettling(await openDeposit(u), 'pay_CLR_RF', null));
    await makeWithdrawable(u);
    await whopWebhook('refund.created', { id: 'rf_clr', payment_id: 'pay_CLR_RF', status: 'succeeded', amount: { amount: '25.00', currency: 'usd' } });
    expect(await wallet(u)).toMatchObject({ balanceCents: '0', withdrawableCents: '0' });
    expect((await userRow(u.id)).paymentsHoldAt).not.toBeNull();

    const v = await newUser();
    await whopWebhook('payment.succeeded', paidSettling(await openDeposit(v), 'pay_CLR_DS', null));
    await makeWithdrawable(v);
    await whopWebhook('dispute.created', { id: 'dspt_clr', account_id: 'biz_test', payment: { id: 'pay_CLR_DS' }, amount: 25, status: 'needs_response' });
    expect((await wallet(v)).balanceCents).toBe('0');
    expect((await userRow(v.id)).paymentsHoldAt).not.toBeNull();
    await expectBalancedBooks();
  });
});

describe('a refund of part of a charge that had sales tax on top (M16)', () => {
  const refund = (id: string, paymentId: string, amount: string) => whopWebhook('refund.created', { id, payment_id: paymentId, status: 'succeeded', amount: { amount, currency: 'usd' } });
  async function creditedWithTax(paymentId: string, chargedCents: bigint) {
    const u = await newUser();
    const depositId = await openDeposit(u, '10000');
    chargesShown.set(paymentId, chargedCents);
    expect((await whopWebhook('payment.succeeded', paid(depositId, paymentId, '100.00'))).statusCode).toBe(200);
    expect(await balance(u)).toBe(10_000n);
    alerts.length = 0;
    return u;
  }

  it('half the charge back takes half the deposit, not half the charge; the other half takes the rest, once each', async () => {
    const u = await creditedWithTax('pay_tax_a', 10_700n);
    // $53.50 of the $107.00 charge is $50.00 of the price and $3.50 of tax. Until 2026-12-28 it took $53.50.
    expect((await refund('rf_tax_a1', 'pay_tax_a', '53.50')).statusCode).toBe(200);
    expect(await balance(u)).toBe(5_000n);
    expect((await userRow(u.id)).unplayedDepositCents).toBe(5_000n);
    // The same refund again, and both at once: nothing more.
    await Promise.all([refund('rf_tax_a1', 'pay_tax_a', '53.50'), refund('rf_tax_a1', 'pay_tax_a', '53.50')]);
    expect(await balance(u)).toBe(5_000n);
    expect((await refund('rf_tax_a2', 'pay_tax_a', '53.50')).statusCode).toBe(200);
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    // No "taken back twice" alarm: the two refunds are the whole charge, which is the whole deposit.
    expect(codes()).toEqual(['DEPOSIT_REVERSED', 'DEPOSIT_REVERSED']);
    await expectBalancedBooks();
  });

  it('refunds that do not divide evenly add up to the whole deposit and no more, in any order, with no false alarm', async () => {
    const u = await creditedWithTax('pay_tax_b', 10_700n);
    await refund('rf_tax_b3', 'pay_tax_b', '35.66');
    expect(await balance(u)).toBe(10_000n - 3_333n);
    await refund('rf_tax_b1', 'pay_tax_b', '35.67');
    await refund('rf_tax_b2', 'pay_tax_b', '35.67');
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    expect(codes()).toEqual(['DEPOSIT_REVERSED', 'DEPOSIT_REVERSED', 'DEPOSIT_REVERSED']);
    await expectBalancedBooks();
  });

  it('a chargeback of the whole charge takes the whole deposit and does not say part was already refunded', async () => {
    const u = await creditedWithTax('pay_tax_c', 10_725n);
    expect((await whopWebhook('dispute.created', { id: 'dspt_tax_c', payment: { id: 'pay_tax_c' }, amount: 107.25, status: 'needs_response' })).statusCode).toBe(200);
    expect(await balance(u)).toBe(0n);
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    await expectBalancedBooks();
  });

  it('seven partial refunds of one charge: the last asks six cents more than is left, which is rounding, not an alarm (follow-up to #58)', async () => {
    const u = await creditedWithTax('pay_tax_f', 10_725n);
    // Each share rounds up by nearly a cent: 511 + 525 + 580 + 594 + 649 + 663 = 3522, then 6484 asked of the 6478 left.
    const parts = ['5.47', '5.62', '6.21', '6.36', '6.95', '7.10', '69.54'];
    for (const [i, amount] of parts.entries()) expect((await refund(`rf_tax_f${i}`, 'pay_tax_f', amount)).statusCode).toBe(200);
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    // Until 2026-12-28 the slack was five cents flat and the seventh refund raised CHARGEBACK_OPENED.
    expect(codes()).toEqual(Array(7).fill('DEPOSIT_REVERSED'));
    // The last one again, and twice at once: nothing more, and still quiet.
    await Promise.all([refund('rf_tax_f6', 'pay_tax_f', '69.54'), refund('rf_tax_f6', 'pay_tax_f', '69.54')]);
    expect(await balance(u)).toBe(0n);
    expect(codes()).toEqual(Array(7).fill('DEPOSIT_REVERSED'));
    await expectBalancedBooks();
  });

  it('a last one-cent refund that rounding left nothing for is quiet; a real second take of the money still alarms', async () => {
    const u = await creditedWithTax('pay_tax_g', 10_725n);
    // The first seven are a cent short of the whole charge and their shares already take the whole deposit.
    const parts = ['5.47', '5.62', '6.21', '6.36', '6.95', '7.10', '69.53'];
    for (const [i, amount] of parts.entries()) await refund(`rf_tax_g${i}`, 'pay_tax_g', amount);
    expect(await balance(u)).toBe(0n);
    expect((await refund('rf_tax_g7', 'pay_tax_g', '0.01')).statusCode).toBe(200);
    expect((await refund('rf_tax_g7', 'pay_tax_g', '0.01')).statusCode).toBe(200);
    expect(codes()).toEqual(Array(7).fill('DEPOSIT_REVERSED'));
    // A chargeback of the whole charge on top of those refunds is the money going out twice: ops hear.
    alerts.length = 0;
    await whopWebhook('dispute.created', { id: 'dspt_tax_g', payment: { id: 'pay_tax_g' }, amount: 107.25, status: 'needs_response' });
    expect(codes()).toEqual(['CHARGEBACK_OPENED']);
    // And so is a refund of real size after the deposit is gone.
    alerts.length = 0;
    await refund('rf_tax_g8', 'pay_tax_g', '20.00');
    expect(codes()).toEqual(['CHARGEBACK_OPENED']);
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    await expectBalancedBooks();
  });

  it('a chargeback listed in whole dollars ($107 on a $107.25 charge) takes the whole deposit, once (follow-up to #58)', async () => {
    const u = await creditedWithTax('pay_tax_h', 10_725n);
    const dispute = () => whopWebhook('dispute.created', { id: 'dspt_tax_h', payment: { id: 'pay_tax_h' }, amount: 107, status: 'needs_response' });
    // Until 2026-12-28 it took $99.77 and the player kept $0.23 of a full chargeback.
    expect((await dispute()).statusCode).toBe(200);
    expect(await balance(u)).toBe(0n);
    await Promise.all([dispute(), dispute()]);
    expect(await balance(u)).toBe(0n);
    expect(await getUserReceivable(handle.db, u.id)).toBe(0n);
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    await expectBalancedBooks();
  });

  it('a whole-dollar chargeback of a charge with no tax on top ($25 on $25.50) takes the whole deposit; one a dollar or more under is partial', async () => {
    const u = await newUser();
    const depositId = await openDeposit(u, '2550');
    chargesShown.set('pay_tax_i', 2_550n);
    await whopWebhook('payment.succeeded', paid(depositId, 'pay_tax_i', '25.50'));
    await whopWebhook('dispute.created', { id: 'dspt_tax_i', payment: { id: 'pay_tax_i' }, amount: 25, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);

    const v = await creditedWithTax('pay_tax_j', 10_725n);
    // $106 is $1.25 under the charge: a dispute of part of it, and it takes its part ($98.84).
    await whopWebhook('dispute.created', { id: 'dspt_tax_j', payment: { id: 'pay_tax_j' }, amount: 106, status: 'needs_response' });
    expect(await balance(v)).toBe(10_000n - 9_884n);
    await expectBalancedBooks();
  });

  describe('giving back what a whole-dollar dispute was rounded up by (dispute:round-back)', () => {
    const dispute = (id: string, paymentId: string, amount: number) => whopWebhook('dispute.created', { id, payment: { id: paymentId }, amount, status: 'needs_response' });
    const depositOfPayment = async (userId: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.userId, userId)))[0]!.id;
    async function opsForRounding() {
      await handle.db.insert(schema.users).values({ email: 'restore-admin@rip.local', role: 'admin', displayName: 'Admin' }).onConflictDoNothing();
      return makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: () => {}, err: () => {} }, 'restore-admin@rip.local');
    }

    it('gives back 23 cents of a $107 dispute on $107.25, once, even asked twice at once; winning it later gives the rest', async () => {
      const u = await creditedWithTax('pay_rb_a', 10_725n);
      const id = await depositOfPayment(u.id);
      const ops = await opsForRounding();
      await dispute('dspt_rb_a', 'pay_rb_a', 107);
      expect(await balance(u)).toBe(0n);
      expect(alerts[0]!.message).toContain(`$0.23 more than it says`);
      expect(alerts[0]!.message).toContain(`ops dispute:round-back ${id} dspt_rb_a `);
      const both = await Promise.allSettled([ops['dispute:round-back']!([id, 'dspt_rb_a', 'partial']), ops['dispute:round-back']!([id, 'dspt_rb_a', 'partial'])]);
      expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(await balance(u)).toBe(23n);
      expect((await userRow(u.id)).unplayedDepositCents).toBe(23n);
      expect((await userRow(u.id)).paymentsHoldAt).not.toBeNull();
      // The same dispute delivered again takes nothing back.
      await dispute('dspt_rb_a', 'pay_rb_a', 107);
      expect(await balance(u)).toBe(23n);
      await ops['deposit:restore']!([id, 'dspt_rb_a', 'won']);
      expect(await balance(u)).toBe(10_000n);
      await expect(ops['dispute:round-back']!([id, 'dspt_rb_a', 'again'])).rejects.toThrow(/restored already/);
      expect(await balance(u)).toBe(10_000n);
      await expectBalancedBooks();
    });

    it('refuses a dispute that was not rounded, a refund, an unknown one, and one already won', async () => {
      const u = await creditedWithTax('pay_rb_b', 10_725n);
      const id = await depositOfPayment(u.id);
      const ops = await opsForRounding();
      await refund('rf_rb_b', 'pay_rb_b', '10.00');
      await dispute('dspt_rb_b', 'pay_rb_b', 50);
      const before = await balance(u);
      for (const name of ['dspt_rb_b', 'rf_rb_b']) await expect(ops['dispute:round-back']!([id, name, 'x'])).rejects.toThrow(/not rounded up/);
      await expect(ops['dispute:round-back']!([id, 'dspt_nope', 'x'])).rejects.toThrow(/No dispute/);
      expect(await balance(u)).toBe(before);

      const v = await creditedWithTax('pay_rb_c', 10_725n);
      const vid = await depositOfPayment(v.id);
      await dispute('dspt_rb_c', 'pay_rb_c', 107);
      await ops['deposit:restore']!([vid, 'dspt_rb_c', 'won']);
      await expect(ops['dispute:round-back']!([vid, 'dspt_rb_c', 'x'])).rejects.toThrow(/restored already/);
      expect(await balance(v)).toBe(10_000n);
      await expectBalancedBooks();
    });

    it('a refund that covers the cents keeps them; once that refund is undone, both orders end the same', async () => {
      const ops = await opsForRounding();
      for (const [n, roundFirst] of [['d', true], ['e', false]] as const) {
        const u = await creditedWithTax(`pay_rb_${n}`, 10_725n);
        const id = await depositOfPayment(u.id);
        await refund(`rf_rb_${n}`, `pay_rb_${n}`, '53.63');
        await dispute(`dspt_rb_${n}`, `pay_rb_${n}`, 107);
        expect(await balance(u)).toBe(0n);
        // The refund and what the dispute says are together more than the deposit: nothing is free.
        await expect(ops['dispute:round-back']!([id, `dspt_rb_${n}`, 'x'])).rejects.toThrow(/cover it/);
        if (roundFirst) {
          await ops['deposit:restore']!([id, `rf_rb_${n}`, 'refund never went through']);
          await ops['dispute:round-back']!([id, `dspt_rb_${n}`, 'x']);
          expect(await balance(u)).toBe(23n);
          await ops['deposit:restore']!([id, `dspt_rb_${n}`, 'won']);
        } else {
          await ops['deposit:restore']!([id, `dspt_rb_${n}`, 'won']);
          await ops['deposit:restore']!([id, `rf_rb_${n}`, 'refund never went through']);
        }
        expect(await balance(u)).toBe(10_000n);
      }
      await expectBalancedBooks();
    });

    it('a player who had spent the money owes less, and gets nothing in cash', async () => {
      const u = await creditedWithTax('pay_rb_f', 10_725n);
      const id = await depositOfPayment(u.id);
      const ops = await opsForRounding();
      await makeWithdrawable(u);
      expect((await withdraw(u, '10000')).statusCode).toBe(200); // all of it is on its way out
      await dispute('dspt_rb_f', 'pay_rb_f', 107);
      expect(await getUserReceivable(handle.db, u.id)).toBe(10_000n);
      await ops['dispute:round-back']!([id, 'dspt_rb_f', 'x']);
      expect(await getUserReceivable(handle.db, u.id)).toBe(9_977n);
      expect(await balance(u)).toBe(0n);
      await expectBalancedBooks();
    });
  });

  it('the dispute the reversal watch reads from the list in whole dollars takes the whole deposit too', async () => {
    const u = await creditedWithTax('pay_tax_k', 10_725n);
    const rev = await applyWhopDispute(ctx, whopLike, { disputeId: 'dspt_tax_k', paymentId: 'pay_tax_k', amountCents: 10_700n });
    expect(rev.reversal?.amountCents).toBe(10_000n);
    // Then its webhook arrives: the same dispute, nothing more.
    await whopWebhook('dispute.created', { id: 'dspt_tax_k', payment: { id: 'pay_tax_k' }, amount: 107, status: 'needs_response' });
    expect(await balance(u)).toBe(0n);
    expect(codes()).toEqual(['DEPOSIT_REVERSED']);
    await expectBalancedBooks();
  });

  it('Whop not answering for the charge: nothing is taken on a guess, and the retry takes the right amount once', async () => {
    const u = await creditedWithTax('pay_tax_d', 10_700n);
    chargesShown.set('pay_tax_d', 'down');
    expect((await refund('rf_tax_d', 'pay_tax_d', '21.40')).statusCode).toBeGreaterThanOrEqual(500);
    expect(await balance(u)).toBe(10_000n);
    chargesShown.set('pay_tax_d', 10_700n);
    expect((await refund('rf_tax_d', 'pay_tax_d', '21.40')).statusCode).toBe(200);
    expect((await refund('rf_tax_d', 'pay_tax_d', '21.40')).statusCode).toBe(200);
    expect(await balance(u)).toBe(8_000n);
    await expectBalancedBooks();
  });

  it('refunded in part before the credit: the player is credited what is left of the price, not the price less tax too', async () => {
    const u = await newUser();
    const depositId = await openDeposit(u, '10000');
    chargesShown.set('pay_tax_e', 10_700n);
    refundsShown.set('pay_tax_e', { refundedCents: 2_140n, refunds: [{ id: 'rf_tax_e', amountCents: 2_140n }] });
    alerts.length = 0;
    const answers = await Promise.all([1, 2, 3].map(() => whopWebhook('payment.succeeded', paid(depositId, 'pay_tax_e', '100.00'))));
    expect(answers.map((a) => a.statusCode)).toEqual([200, 200, 200]);
    expect(await balance(u)).toBe(8_000n);
    // The refund's own webhook afterwards takes nothing more.
    await refund('rf_tax_e', 'pay_tax_e', '21.40');
    expect(await balance(u)).toBe(8_000n);
    expect(alerts.find((a) => a.code === 'DEPOSIT_PARTLY_REFUNDED_BEFORE_CREDIT')?.message).toContain('$80.00 left');
    await expectBalancedBooks();
  });
});
