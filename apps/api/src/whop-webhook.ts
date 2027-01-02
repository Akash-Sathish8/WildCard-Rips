import type { FastifyBaseLogger } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { recordPaymentDecline, reverseDeposit, settleCharge, type CoreContext, type DepositReversal, type DepositRow, type PaidPayment, type PaymentsProvider } from '@rip/core';
import { creditDepositPayment, depositShares, isOwnRefund, shareRoundingSlackCents } from './deposit-credit';
import { centsFromDecimal, payoutWithdrawalId, whopPayoutState, type WhopEvent, type WhopPayout } from './whop';
import { applyPayoutState } from './payout-watch';
import { reasonSaid } from './provider-said';
import { recordKycResult, type KycProvider } from './kyc';
import type { EmailSender } from './providers';

const WHOP_ACTOR = { type: 'system', name: 'whop' } as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID_RE.test(v) ? v : null);
const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;
const MONEY_EVENT = /^(payment|refund|dispute)\./;
/** The money events handled below: each can credit, decline or take back a deposit. */
const ACTED_ON = new Set(['payment.succeeded', 'payment.failed', 'refund.created', 'refund.updated', 'dispute.created', 'dispute.updated']);
/** Those of them that credit or take back balance (a decline or a won dispute changes none). */
const MOVES_BALANCE = new Set(['payment.succeeded', 'refund.created', 'refund.updated', 'dispute.created']);

type Money = { amount?: string | number | null; currency?: string | null } | number | string | null | undefined;
const centsOf = (m: Money): bigint | null => (m !== null && typeof m === 'object' ? centsFromDecimal(m.amount) : centsFromDecimal(m));

async function depositById(ctx: CoreContext, id: string | null): Promise<DepositRow | undefined> {
  return id ? (await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0] : undefined;
}
async function depositByPayment(ctx: CoreContext, paymentId: string | null | undefined): Promise<DepositRow | undefined> {
  return paymentId ? (await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.providerRef, paymentId)))[0] : undefined;
}

/**
 * One Whop webhook, already verified. Whop delivers at least once, in any order, and retries for
 * about three days until it gets a 2xx, so every branch is safe to repeat (crediting, refunds and
 * reversals are each keyed once per deposit or withdrawal). Throwing makes Whop retry.
 */
export async function handleWhopEvent(
  ctx: CoreContext,
  payments: PaymentsProvider,
  event: WhopEvent,
  log: FastifyBaseLogger,
  extra: { kyc?: KycProvider; email?: EmailSender; accountId?: string } = {},
): Promise<void> {
  const type = event.type ?? '';
  const d = event.data ?? {};

  if (type === 'identity_profile.updated') {
    // An ID check changed (KYC_PROVIDER=whop). The event names the check; its state is read back.
    const kyc = extra.kyc;
    if (!kyc?.userForReference || !kyc.refresh || !d.id) {
      log.info({ type, reference: d.id }, 'whop identity update with no whop ID check configured');
      return;
    }
    const userId = await kyc.userForReference(d.id);
    if (!userId) {
      log.info({ type, reference: d.id }, 'whop identity update for no known player');
      return;
    }
    const result = await kyc.refresh(userId);
    if (result) await recordKycResult(ctx, kyc, userId, result, extra.email);
    return;
  }

  // Players' sub-accounts are our account's children, and a webhook can carry their events too.
  // A payment, refund or dispute there is never ours: crediting one would let a player pay
  // themselves on their own sub-account (with a deposit's id in its metadata) and be credited here.
  // The object's own account first (payments and disputes carry it); refunds only have the envelope's.
  // An event that names no account at all can't be told from a sub-account's: it moves nothing
  // unless Whop's own API shows the payment paid on our business (paidPayment checks the account).
  let confirmed: PaidPayment | null = null;
  if (extra.accountId && MONEY_EVENT.test(type)) {
    const owner = d.account_id ?? event.account_id ?? event.company_id ?? null;
    if (!owner && ACTED_ON.has(type)) {
      if (type === 'payment.succeeded' && d.id && payments.paidPayment) {
        const found = await payments.paidPayment(d.id);
        if (found?.paymentId === d.id) confirmed = found;
      }
      const depositId = uuidOrNull(confirmed?.depositId ?? d.metadata?.deposit_id);
      const data = { type, objectId: d.id ?? null, depositId, confirmed: confirmed !== null };
      if (!confirmed && MOVES_BALANCE.has(type)) {
        log.warn(data, 'whop money event naming no account; nothing changed');
        await ctx.alerts.send({
          severity: type === 'payment.succeeded' && depositId ? 'critical' : 'warning',
          code: 'WHOP_EVENT_NO_ACCOUNT',
          message:
            type === 'payment.succeeded'
              ? `Whop sent ${type} (${d.id ?? 'no id'}) naming no account${depositId ? `, for deposit ${depositId}` : ''}, and Whop's API doesn't show it paid on our business. Nobody was credited. If it is ours, the deposit watch credits it from Whop's own list within about 15 minutes; if not, someone may be paying a sub-account to get credited: look at it in the Whop dashboard now.`
              : `Whop sent ${type} (${d.id ?? 'no id'}) naming no account, so it can't be told from a player's sub-account's. No balance changed. If it is ours, the refund and dispute watch applies it from Whop's own list within about 15 minutes. Check it in the Whop dashboard.`,
          data,
        });
        return;
      }
      log.warn(data, confirmed ? "whop payment naming no account, confirmed on our business by Whop's API" : 'whop money event naming no account; it changes no balance, handled');
      await ctx.alerts.send({
        severity: 'warning',
        code: 'WHOP_EVENT_NO_ACCOUNT',
        message: `Whop sent ${type} (${d.id ?? 'no id'}) naming no account. ${confirmed ? "Whop's API shows the payment paid on our business, so it was handled as ours." : 'It changes no balance, so it was handled as usual.'} Whop's webhooks should name the account: check the webhook's settings in the Whop dashboard.`,
        data,
      });
    }
    if (owner && owner !== extra.accountId) {
      const depositId = uuidOrNull(d.metadata?.deposit_id);
      log.warn({ type, owner, objectId: d.id ?? null, depositId }, 'whop money event on another account; nothing changed');
      await ctx.alerts.send({
        severity: depositId ? 'critical' : 'warning',
        code: 'WHOP_EVENT_OTHER_ACCOUNT',
        message: depositId
          ? `Whop sent ${type} (${d.id ?? 'no id'}) on ${owner}, not our business, naming deposit ${depositId}. Nobody was credited. Someone may be paying a sub-account to get credited: look at it in the Whop dashboard now.`
          : `Whop sent ${type} (${d.id ?? 'no id'}) on ${owner}, not our business. No balance changed. Check it in the Whop dashboard.`,
        data: { type, owner, objectId: d.id ?? null, depositId },
      });
      return;
    }
  }

  if (type === 'payment.succeeded') {
    // The payment as Whop's API read it back, when the event named no account; else as the event says.
    const pay = confirmed
      ? { id: confirmed.paymentId, depositId: uuidOrNull(confirmed.depositId), chargeId: uuidOrNull(confirmed.chargeId), amountCents: confirmed.amountCents, currency: confirmed.currency, settlesAt: confirmed.settlesAt ?? null }
      : {
          id: d.id ?? null,
          depositId: uuidOrNull(d.metadata?.deposit_id),
          chargeId: uuidOrNull(d.metadata?.charge_id),
          // The deposit is the subtotal: the price, before the sales tax the player paid on top (the tax
          // was never balance). Checkouts from the inclusive days (12/10) have the price as subtotal too.
          amountCents: centsOf(d.subtotal),
          currency: (typeof d.subtotal === 'object' && d.subtotal?.currency) || d.currency || '',
          settlesAt: typeof d.settlement_time_at === 'string' ? new Date(d.settlement_time_at) : null,
        };
    const { depositId } = pay;
    if (!depositId || !pay.id) {
      // Every payment on this business is a deposit: one that isn't was taken from someone for
      // nothing we can credit. (deposit-watch only sees payments that name a deposit.)
      log.warn({ type, paymentId: pay.id }, 'whop payment for no deposit');
      await ctx.alerts.send({
        severity: 'warning',
        code: 'DEPOSIT_PAYMENT_UNMATCHED',
        message: `Whop took a payment (${pay.id ?? 'no id'}) that names no deposit, so nobody was credited. Check it in the Whop dashboard and refund it or credit the player by hand.`,
        data: { paymentId: pay.id ?? null },
      });
      return;
    }
    const dep = await creditDepositPayment(ctx, payments, log, {
      depositId,
      chargeId: pay.chargeId,
      paymentId: pay.id,
      amountCents: pay.amountCents,
      currency: pay.currency,
      settlesAt: pay.settlesAt,
    });
    // Null is also a deposit made with another processor (creditDepositPayment told ops about that).
    if (!dep && !(await depositById(ctx, depositId))) {
      log.warn({ type, depositId }, 'whop payment for no known deposit');
      await ctx.alerts.send({
        severity: 'warning',
        code: 'DEPOSIT_PAYMENT_UNMATCHED',
        message: `Whop took a payment (${pay.id}) for deposit ${depositId}, which this database doesn't have, so nobody was credited. Check it in the Whop dashboard.`,
        data: { paymentId: pay.id, depositId },
      });
    }
    return;
  }

  if (type === 'payment.failed') {
    // The checkout stays open: the player can try another card on the same deposit.
    const dep = await depositById(ctx, uuidOrNull(d.metadata?.deposit_id));
    if (dep) {
      await settleCharge(ctx, { depositId: dep.id, chargeId: uuidOrNull(d.metadata?.charge_id), status: 'declined', reason: 'declined' });
      // Once per payment, however often Whop sends it (and when the wallet charge's own answer already recorded it).
      await recordPaymentDecline(ctx, { depositId: dep.id, provider: payments.name, attempt: d.id ?? event.id ?? 'unknown', reason: reasonSaid(d.decline_code, d.failure_message) });
    }
    return;
  }

  if (type === 'refund.created' || type === 'refund.updated') {
    if (d.status && d.status !== 'succeeded') return;
    // Newer API versions send payment_id; webhooks made in the dashboard (older shape) nest it as payment.id.
    await applyWhopRefund(ctx, payments, log, { refundId: d.id ?? null, paymentId: d.payment_id ?? d.payment?.id ?? null, amountCents: centsOf(d.amount) });
    return;
  }

  // Disputes name the payment nested (payment.id); read payment_id too, as refunds do.
  const disputedPayment = d.payment?.id ?? d.payment_id ?? null;

  if (type === 'dispute.created') {
    await applyWhopDispute(ctx, payments, { disputeId: d.id ?? null, paymentId: disputedPayment, amountCents: centsOf(d.amount) });
    return;
  }

  if (type === 'dispute.updated') {
    // Lost: already reversed when it opened. Won: the money comes back to us; the player stays on a
    // hold until ops look (their deposit was reversed when the dispute opened).
    if (d.status === 'won') {
      const dep = await depositByPayment(ctx, disputedPayment);
      await ctx.alerts.send({
        severity: 'warning',
        code: 'CHARGEBACK_WON',
        message: `Whop: a dispute was won. Review the player (their deposit was reversed and they are on a hold). \`ops deposit:restore ${dep?.id ?? '<depositId>'} ${d.id ?? '<disputeId>'} <reason>\` gives back what this dispute took, and nothing else. If it finds no such reversal it lists the deposit's: name the one this dispute made by the id shown. If someone also reversed it by hand (deposit:reverse), restore that one too: until then it holds the money back.`,
        data: { disputeId: d.id ?? null, paymentId: disputedPayment, depositId: dep?.id ?? null, userId: dep?.userId ?? null },
      });
    }
    return;
  }

  if (type === 'payout.updated' || type === 'payout.reversed' || type === 'payout.created') {
    // Where the payout is now: on its way (with its arrival date), arrived, or bounced (the money
    // goes back to the player). The jobs tick reads the same from Whop for a webhook that never
    // comes; both go through applyPayoutState (payout-watch.ts).
    // Named in metadata (our account) or notes (a player's sub-account, where Whop refuses metadata).
    const withdrawalId = uuidOrNull(payoutWithdrawalId(d as WhopPayout));
    if (!withdrawalId) return;
    const [w] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, withdrawalId));
    if (!w) return;
    const state = whopPayoutState(type === 'payout.reversed' ? { ...(d as WhopPayout), status: 'reversed' } : (d as WhopPayout));
    if (!state) {
      log.warn({ type, payoutId: d.id ?? null, withdrawalId }, 'whop payout webhook without an id or status; the jobs tick reads the payout from Whop');
      return;
    }
    // The payout itself doesn't say whose account it is from: the event does.
    const from = w.payoutSource ?? extra.accountId ?? null;
    await applyPayoutState(ctx, 'whop', w, { ...state, accountId: event.account_id ?? event.company_id ?? null }, log, { from });
    return;
  }

  log.info({ type }, 'whop webhook ignored');
}

/**
 * What a refund or a dispute did to its deposit:
 *  - reversed: taken back off it now (`reversal` says how);
 *  - replayed: taken back before, under the same refund or dispute (the webhook again, or the watch);
 *  - nothing_left: the deposit was already taken back in full by others (ops were told: CHARGEBACK_OPENED);
 *  - own: a refund we sent ourselves, never of the credited payment;
 *  - unmatched: no credited deposit was paid with that payment (ops were told).
 */
export type ReversalOutcome = { outcome: 'reversed' | 'replayed' | 'nothing_left' | 'own' | 'unmatched'; depositId: string | null; reversal: DepositReversal | null };

/**
 * A refund Whop made on a payment, applied to its deposit, from the `refund.*` webhook or, when that
 * never came, the jobs tick (reversal-watch.ts). Each refund is its own reversal (a partial refund,
 * then another, then a chargeback of the rest), keyed by the refund's id: applying it twice from
 * either place takes nothing twice.
 *
 * Whop's amount is of the whole charge, sales tax included, and the deposit is the price before
 * tax: the refund takes its part of the deposit (depositShares). Until 2026-12-28 it took Whop's
 * amount as it was, so a partial refund took the tax off the player's balance too.
 */
export async function applyWhopRefund(ctx: CoreContext, payments: PaymentsProvider, log: FastifyBaseLogger, r: { refundId: string | null; paymentId: string | null; amountCents: bigint | null }): Promise<ReversalOutcome> {
  const { refundId, paymentId } = r;
  const dep = await depositByPayment(ctx, paymentId);
  if (!dep || dep.status !== 'succeeded') {
    if (!(await isOwnRefund(ctx, 'whop', [refundId, paymentId]))) {
      await ctx.alerts.send({
        severity: 'warning',
        code: 'REFUND_UNMATCHED',
        message: 'Whop: a refund went through that matches no credited deposit. Check it in the Whop dashboard.',
        data: { refundId, paymentId, depositId: dep?.id ?? null, depositStatus: dep?.status ?? null },
      });
      return { outcome: 'unmatched', depositId: dep?.id ?? null, reversal: null };
    }
    return { outcome: 'own', depositId: dep?.id ?? null, reversal: null };
  }
  // Our own refunds (a second payment for one deposit, a deleted account) never touch the credited payment.
  if (await isOwnRefund(ctx, 'whop', [refundId, paymentId])) {
    log.info({ refundId, depositId: dep.id }, 'whop refund we sent ourselves');
    return { outcome: 'own', depositId: dep.id, reversal: null };
  }
  const shares = r.amountCents === null ? null : await depositShares(payments, dep, paymentId!);
  const refunded = r.amountCents === null ? null : shares!(r.amountCents);
  const rev = await reverseDeposit(ctx, WHOP_ACTOR, dep.id, 'Whop refund', { amountCents: refunded ?? undefined, eventKey: refundId ?? undefined });
  // A refund on money a chargeback already took back: the player may get it twice.
  const overlap = (refunded ?? 0n) - rev.amountCents;
  const sameEventAgain = rev.replayed && rev.amountCents > 0n;
  // A few cents over what is left, on a charge with tax on top, is the rounding of the shares:
  // even when the refunds before it left nothing for this one.
  const slack = await shareRoundingSlackCents(ctx, rev, shares);
  if (!sameEventAgain && ((rev.amountCents === 0n && slack === 0n) || overlap > slack)) {
    await ctx.alerts.send({
      severity: 'critical',
      code: 'CHARGEBACK_OPENED',
      message: `Whop: a ${r.amountCents === null ? '' : `${usd(r.amountCents)} `}refund on a payment for a ${usd(dep.amountCents)} deposit that was already taken back${rev.amountCents === 0n ? ' in full' : ` except ${usd(rev.amountCents)}`} (a dispute?). The money may go out twice: check the dispute and the refund in the Whop dashboard.`,
      data: { refundId, paymentId, depositId: dep.id, refundedCents: r.amountCents?.toString() ?? null, depositShareCents: refunded?.toString() ?? null, reversedCents: rev.amountCents.toString() },
    });
  }
  return { outcome: sameEventAgain ? 'replayed' : rev.amountCents === 0n ? 'nothing_left' : 'reversed', depositId: dep.id, reversal: rev };
}

/**
 * A chargeback opened on a payment, applied to its deposit, from the `dispute.created` webhook or,
 * when that never came, the jobs tick (reversal-watch.ts). Keyed by the dispute's id, as refunds are.
 */
export async function applyWhopDispute(ctx: CoreContext, payments: PaymentsProvider, r: { disputeId: string | null; paymentId: string | null; amountCents: bigint | null }): Promise<ReversalOutcome> {
  const { disputeId, paymentId } = r;
  const dep = await depositByPayment(ctx, paymentId);
  if (dep?.status === 'succeeded') {
    // Whop's amount is of the whole charge, tax included: the dispute is for its part of the deposit.
    const shares = r.amountCents === null ? null : await depositShares(payments, dep, paymentId!);
    const disputed = r.amountCents === null ? dep.amountCents : shares!(r.amountCents, 'dispute');
    // What reading a whole-dollar dispute as the whole charge added (disputedChargeCents): ops can give it back.
    const rounded = r.amountCents === null ? 0n : disputed - shares!(r.amountCents);
    // Without an amount from Whop the dispute is for the whole deposit, and is recorded as that.
    const rev = await reverseDeposit(ctx, WHOP_ACTOR, dep.id, 'Whop dispute (chargeback)', { amountCents: disputed, eventKey: disputeId ?? undefined, roundedCents: rounded > 0n ? rounded : undefined });
    // Part or all of it refunded already: the player owes nothing more for that part, but the bank
    // may take it a second time. Ops answer the dispute with the refund. A re-delivered dispute
    // reads back what it took (replayed, not nothing): quiet.
    const alreadyBack = disputed - rev.amountCents;
    const sameEventAgain = rev.replayed && rev.amountCents > 0n;
    const slack = await shareRoundingSlackCents(ctx, rev, shares);
    if (alreadyBack > slack && !sameEventAgain) {
      await ctx.alerts.send({
        severity: 'critical',
        code: 'CHARGEBACK_OPENED',
        message: `Whop: a ${usd(disputed)} dispute on a payment for a ${usd(dep.amountCents)} deposit of which ${usd(alreadyBack)} was already refunded. Answer it in the Whop dashboard with the refund, or that money goes out twice.`,
        data: { disputeId, paymentId, depositId: dep.id, disputedCents: disputed.toString(), alreadyBackCents: alreadyBack.toString() },
      });
    }
    return { outcome: sameEventAgain ? 'replayed' : rev.amountCents === 0n ? 'nothing_left' : 'reversed', depositId: dep.id, reversal: rev };
  }
  await ctx.alerts.send({
    severity: 'critical',
    code: 'CHARGEBACK_OPENED',
    message: dep
      ? `Whop: dispute on a payment for a ${usd(dep.amountCents)} deposit that was not credited with it. Check it in the Whop dashboard.`
      : 'Whop: dispute on a payment that matches no deposit. Check it in the Whop dashboard.',
    data: { disputeId, paymentId, depositId: dep?.id ?? null },
  });
  return { outcome: 'unmatched', depositId: dep?.id ?? null, reversal: null };
}
