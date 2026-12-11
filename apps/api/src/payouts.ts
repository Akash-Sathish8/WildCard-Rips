/**
 * Withdrawals: where a player's money goes and how it gets there.
 *
 * - `whop` (whop.ts): the player saves their bank once (routing + account number); Whop keeps it as
 *   a recipient payout method of ours (no Whop account for the player). A withdrawal is paid out
 *   from Wildcard's Whop balance as soon as it's requested (`payWithdrawal`), and the jobs tick
 *   retries one a processor hiccup left unpaid. Whop's payout webhooks settle or bounce it.
 * - `manual`: ops send a bank transfer by hand and record it with `ops wd:pay`.
 * - `fake`: "pays" instantly. Dev and test only.
 *
 * The ID check before the first withdrawal is separate (KYC_PROVIDER, kyc.ts).
 */
import type { FastifyBaseLogger } from 'fastify';
import { and, eq, lt } from 'drizzle-orm';
import { schema } from '@rip/db';
import { holdStateOf, markWithdrawalPaid, rejectWithdrawal, type Actor, type Cents, type ClientKind, type CoreContext } from '@rip/core';

export interface PayoutAccount {
  /** The provider's id for it (Whop: the payout method `potk_…`). */
  token: string;
  /** e.g. "Chase ••1234" */
  label: string;
}

/** A US bank account typed into the app. Sent straight to the provider; never stored or logged. */
export interface BankDetails {
  routingNumber: string;
  accountNumber: string;
  accountType: 'checking' | 'savings';
}

/** Who the bank account belongs to: the player's legal name and home address. */
export interface PayoutRecipient {
  firstName: string;
  lastName: string;
  email: string;
  address: { line1: string; city: string; region: string; postalCode: string; country: string };
}

export interface PayoutQuote {
  /** What leaves the balance (the withdrawal). */
  amountCents: Cents;
  /** The provider's payout fee, which the player bears. */
  feeCents: Cents;
  /** What arrives in the bank. */
  receiveCents: Cents;
}

/** The provider refused this payout for good (bad bank details, denied): the withdrawal is rejected and refunded. */
export class PayoutRefused extends Error {}
/** The payout can't go out yet (our Whop balance hasn't settled enough): stays in progress, retried. */
export class PayoutWaiting extends Error {}

/** Where and how withdrawals are paid. */
export interface PayoutsProvider {
  readonly name: string;
  /** True: the API sends the payout itself when a withdrawal is requested. False: ops pay it (`ops wd:pay`). */
  readonly auto: boolean;
  /** Manual only: where the player sends their bank details. */
  payoutAccountLinkUrl?(userId: string, client?: ClientKind): Promise<string>;
  /** The player's saved payout account, or null if there isn't one yet. */
  payoutAccount(userId: string): Promise<PayoutAccount | null>;
  /** Save (or replace) the player's bank. Throws DomainError VALIDATION when the provider refuses the details. */
  saveBank?(p: { userId: string; bank: BankDetails; recipient: PayoutRecipient }): Promise<PayoutAccount>;
  /** The fee and what arrives, for `amount` to `account`. */
  quote?(p: { amount: Cents; account: PayoutAccount }): Promise<PayoutQuote>;
  /**
   * Send `amount` to the account. Idempotent per withdrawal. Throws PayoutRefused when the provider
   * refused it for good; any other error is temporary (retried later).
   */
  sendPayout(p: { withdrawalId: string; userId: string; amount: Cents; account: PayoutAccount; createdAt?: Date }): Promise<{ reference: string }>;
}

/** "Pays" instantly. Dev and test only. */
export const fakePayouts: PayoutsProvider = {
  name: 'fake',
  auto: false,
  async payoutAccountLinkUrl() {
    return 'https://example.com/fake-bank-link';
  },
  async payoutAccount() {
    return { token: 'fake_bank', label: 'Test bank ••0000' };
  },
  async sendPayout({ withdrawalId }) {
    return { reference: `fake:${withdrawalId}` };
  },
};

/**
 * Withdrawals paid by hand: bank details by email, ops send the transfer and record it with
 * `ops wd:pay <id> <reference>`.
 */
export function manualPayouts(opts: { supportEmail: string }): PayoutsProvider {
  return {
    name: 'manual',
    auto: false,
    async payoutAccountLinkUrl() {
      return `mailto:${opts.supportEmail}?subject=${encodeURIComponent('Wildcard withdrawal: bank details')}`;
    },
    async payoutAccount() {
      return { token: 'manual', label: 'Bank transfer (we confirm details by email)' };
    },
    async sendPayout({ withdrawalId }) {
      throw new Error(`Payouts are manual: send the bank transfer, then \`ops wd:pay ${withdrawalId} <reference>\``);
    },
  };
}

/** The withdrawal's own copy of where it goes (fixed when it was requested). */
export function accountOf(w: { payoutMethod: string | null; payoutAddress: string | null }): PayoutAccount | null {
  return w.payoutMethod === 'whop_bank' && w.payoutAddress ? { token: w.payoutAddress, label: 'Bank' } : null;
}

const inFlight = new Set<string>();

export type PayResult = 'paid' | 'rejected' | 'retry' | 'skipped';

/**
 * Pay a requested withdrawal through an automatic provider: paid (reference recorded), rejected
 * and refunded when the provider refuses it for good, or left requested for the next tick to retry.
 * Never runs twice at once for one withdrawal (the provider's idempotency key backs this up).
 */
export async function payWithdrawal(ctx: CoreContext, payouts: PayoutsProvider, withdrawalId: string, log: FastifyBaseLogger): Promise<PayResult> {
  if (!payouts.auto || inFlight.has(withdrawalId)) return 'skipped';
  inFlight.add(withdrawalId);
  try {
    const [w] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, withdrawalId));
    const account = w ? accountOf(w) : null;
    if (!w || w.status !== 'requested' || !account) return 'skipped';
    // A refund or chargeback (reverseDeposit), ops user:hold or user:block can land while a payout
    // waits for Whop's balance: check right before any money leaves. It stays "Payout in progress"
    // until ops release the hold (user:release) or reject the withdrawal (wd:reject).
    const hold = await holdStateOf(ctx.db, w.userId);
    if (!hold || hold.blockedAt || hold.paymentsHoldAt || hold.deletedAt) {
      log.warn({ withdrawalId: w.id, userId: w.userId, reason: hold?.holdReason ?? null }, 'withdrawal held; not paying');
      return 'skipped';
    }
    const actor: Actor = { type: 'system', name: payouts.name };
    try {
      const { reference } = await payouts.sendPayout({ withdrawalId: w.id, userId: w.userId, amount: w.amountCents, account, createdAt: w.createdAt });
      await markWithdrawalPaid(ctx, actor, w.id, reference);
      return 'paid';
    } catch (err) {
      if (err instanceof PayoutRefused) {
        await rejectWithdrawal(ctx, actor, w.id, `${payouts.name} refused the payout: ${err.message}`.slice(0, 500));
        await ctx.alerts.send({
          severity: 'warning',
          code: 'WITHDRAWAL_PAYOUT_REFUSED',
          message: `${payouts.name} refused withdrawal ${w.id}; it was rejected and the money is back in the balance`,
          data: { withdrawalId: w.id, userId: w.userId, reason: err.message },
        });
        return 'rejected';
      }
      if (err instanceof PayoutWaiting) log.info({ withdrawalId: w.id, reason: err.message }, 'payout waiting for funds; the next tick retries it');
      else log.error({ err, withdrawalId: w.id }, 'payout failed; the next tick retries it');
      return 'retry';
    }
  } finally {
    inFlight.delete(withdrawalId);
  }
}

/**
 * A withdrawal still in progress after this long tells ops, at most once every six hours each. A day:
 * waiting for Whop's balance to settle (card payments take ~2 days) sorts itself out; past a day,
 * topping Whop up sends it now.
 */
const SLOW_MS = 24 * 60 * 60_000;
const SLOW_ALERT_EVERY_MS = 6 * 60 * 60_000;
const slowAlerted = new Map<string, number>();

/** Jobs tick: retry automatic payouts a temporary error left unpaid (requested over a minute ago). */
export async function retryWithdrawalPayouts(ctx: CoreContext, payouts: PayoutsProvider, log: FastifyBaseLogger): Promise<number> {
  if (!payouts.auto) return 0;
  const before = new Date(ctx.now().getTime() - 60_000);
  const rows = await ctx.db
    .select({ id: schema.withdrawals.id, createdAt: schema.withdrawals.createdAt })
    .from(schema.withdrawals)
    .where(and(eq(schema.withdrawals.status, 'requested'), eq(schema.withdrawals.payoutMethod, 'whop_bank'), lt(schema.withdrawals.createdAt, before)));
  let paid = 0;
  for (const r of rows) {
    const result = await payWithdrawal(ctx, payouts, r.id, log);
    if (result === 'paid') paid++;
    const now = ctx.now().getTime();
    if (result === 'retry' && now - r.createdAt.getTime() > SLOW_MS && now - (slowAlerted.get(r.id) ?? 0) > SLOW_ALERT_EVERY_MS) {
      slowAlerted.set(r.id, now);
      await ctx.alerts.send({
        severity: 'warning',
        code: 'WITHDRAWAL_PAYOUT_IN_PROGRESS',
        message: `Withdrawal ${r.id} is still in progress after an hour. It goes out on its own once ${payouts.name} can pay it (usually its balance is waiting for card payments to settle: top it up to send it now).`,
        data: { withdrawalId: r.id },
      });
    }
    if (result !== 'retry') slowAlerted.delete(r.id);
  }
  return paid;
}

/** A US (ABA) routing number's check digit: 3·(d1+d4+d7) + 7·(d2+d5+d8) + (d3+d6+d9) is a multiple of 10. */
export function validRoutingNumber(routing: string): boolean {
  if (!/^\d{9}$/.test(routing) || routing === '000000000') return false;
  const d = [...routing].map(Number);
  return (3 * (d[0]! + d[3]! + d[6]!) + 7 * (d[1]! + d[4]! + d[7]!) + (d[2]! + d[5]! + d[8]!)) % 10 === 0;
}
