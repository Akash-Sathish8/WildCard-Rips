import type { FastifyBaseLogger } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { rejectWithdrawal, reverseDeposit, reversePaidWithdrawal, type CoreContext, type DepositRow, type PaymentsProvider } from '@rip/core';
import { creditDepositPayment, isOwnRefund } from './deposit-credit';
import { centsFromDecimal, type WhopEvent } from './whop';
import { recordKycResult, type KycProvider } from './kyc';
import type { EmailSender } from './providers';

const WHOP_ACTOR = { type: 'system', name: 'whop' } as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID_RE.test(v) ? v : null);
const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;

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
  extra: { kyc?: KycProvider; email?: EmailSender } = {},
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

  if (type === 'payment.succeeded') {
    const depositId = uuidOrNull(d.metadata?.deposit_id);
    if (!depositId || !d.id) {
      log.info({ type, paymentId: d.id }, 'whop payment for no deposit');
      return;
    }
    // The deposit is the subtotal: the price, with sales tax inside it (tax-inclusive, so the player is
    // credited all they paid). Checkouts made before 12/10 added tax on top: their subtotal is the price too.
    const dep = await creditDepositPayment(ctx, payments, log, {
      depositId,
      paymentId: d.id,
      amountCents: centsOf(d.subtotal),
      currency: (typeof d.subtotal === 'object' && d.subtotal?.currency) || d.currency || '',
    });
    if (!dep) log.info({ type, depositId }, 'whop payment for no known deposit');
    return;
  }

  if (type === 'payment.failed') {
    // The checkout stays open: the player can try another card on the same deposit.
    const dep = await depositById(ctx, uuidOrNull(d.metadata?.deposit_id));
    if (dep?.status === 'pending') {
      const reason = (d.failure_message ?? d.decline_code ?? 'declined').slice(0, 500);
      await ctx.db.update(schema.deposits).set({ failureReason: reason, updatedAt: ctx.now() }).where(eq(schema.deposits.id, dep.id));
    }
    return;
  }

  if (type === 'refund.created' || type === 'refund.updated') {
    if (d.status && d.status !== 'succeeded') return;
    // Newer API versions send payment_id; webhooks made in the dashboard (older shape) nest it as payment.id.
    const paymentId = d.payment_id ?? d.payment?.id ?? null;
    const dep = await depositByPayment(ctx, paymentId);
    if (!dep || dep.status !== 'succeeded') {
      if (!(await isOwnRefund(ctx, 'whop', [d.id, paymentId]))) {
        await ctx.alerts.send({
          severity: 'warning',
          code: 'REFUND_UNMATCHED',
          message: 'Whop: a refund went through that matches no credited deposit. Check it in the Whop dashboard.',
          data: { refundId: d.id ?? null, paymentId, depositId: dep?.id ?? null, depositStatus: dep?.status ?? null },
        });
      }
      return;
    }
    // Our own refunds (a second payment for one deposit, a deleted account) never touch the credited payment.
    if (await isOwnRefund(ctx, 'whop', [d.id, paymentId])) {
      log.info({ type, depositId: dep.id }, 'whop refund we sent ourselves');
      return;
    }
    await reverseDeposit(ctx, WHOP_ACTOR, dep.id, 'Whop refund', { amountCents: centsOf(d.amount) ?? undefined });
    return;
  }

  if (type === 'dispute.created') {
    const dep = await depositByPayment(ctx, d.payment?.id);
    if (dep?.status === 'succeeded') {
      await reverseDeposit(ctx, WHOP_ACTOR, dep.id, 'Whop dispute (chargeback)', { amountCents: centsOf(d.amount) ?? undefined });
      return;
    }
    await ctx.alerts.send({
      severity: 'critical',
      code: 'CHARGEBACK_OPENED',
      message: dep
        ? `Whop: dispute on a payment for a ${usd(dep.amountCents)} deposit that was not credited with it. Check it in the Whop dashboard.`
        : 'Whop: dispute on a payment that matches no deposit. Check it in the Whop dashboard.',
      data: { disputeId: d.id ?? null, paymentId: d.payment?.id ?? null, depositId: dep?.id ?? null },
    });
    return;
  }

  if (type === 'dispute.updated') {
    // Lost: already reversed when it opened. Won: the money comes back to us; the player stays on a
    // hold until ops look (their deposit was reversed when the dispute opened).
    if (d.status === 'won') {
      const dep = await depositByPayment(ctx, d.payment?.id);
      await ctx.alerts.send({
        severity: 'warning',
        code: 'CHARGEBACK_WON',
        message: 'Whop: a dispute was won. Review the player (their deposit was reversed and they are on a hold).',
        data: { disputeId: d.id ?? null, paymentId: d.payment?.id ?? null, depositId: dep?.id ?? null, userId: dep?.userId ?? null },
      });
    }
    return;
  }

  if (type === 'payout.updated' || type === 'payout.reversed' || type === 'payout.created') {
    const withdrawalId = uuidOrNull(d.metadata?.withdrawal_id);
    if (!withdrawalId) return;
    const [w] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, withdrawalId));
    if (!w) return;
    const status = type === 'payout.reversed' ? 'reversed' : d.status;
    const bounced = status === 'reversed' || status === 'failed' || status === 'denied' || status === 'canceled';
    if (!bounced) return;
    const reason = `Whop payout ${d.id ?? ''} ${status}`.trim();
    if (w.status === 'paid' && (!w.reference || !d.id || w.reference === d.id)) {
      await reversePaidWithdrawal(ctx, WHOP_ACTOR, w.id, reason);
    } else if (w.status === 'requested') {
      await rejectWithdrawal(ctx, WHOP_ACTOR, w.id, reason);
    } else {
      return;
    }
    await ctx.alerts.send({
      severity: 'warning',
      code: 'WITHDRAWAL_RETURNED',
      message: `Withdrawal ${w.id} for ${usd(w.amountCents)} did not reach the bank (${status}); the money is back in the player's balance`,
      data: { withdrawalId: w.id, userId: w.userId, payoutId: d.id ?? null, status },
    });
    return;
  }

  log.info({ type }, 'whop webhook ignored');
}
