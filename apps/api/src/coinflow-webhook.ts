import type { FastifyBaseLogger } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  ACCOUNT_DELETED_REASON,
  failDeposit,
  isDomainError,
  reverseDeposit,
  reversePaidWithdrawal,
  setKycStatus,
  type CoreContext,
  type PaymentsProvider,
} from '@rip/core';
import type { CoinflowEvent } from './coinflow';
import { creditDepositPayment, isOwnRefund, refundOrAlert } from './deposit-credit';

export { refundOrAlert };
const COINFLOW_ACTOR = { type: 'system', name: 'coinflow' } as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID_RE.test(v) ? v : null);

/**
 * One Coinflow webhook, already authenticated. Coinflow retries until it gets a 200 and may send an
 * event more than once, so every branch is safe to repeat. Throwing makes Coinflow retry.
 */
export async function handleCoinflowEvent(ctx: CoreContext, payments: PaymentsProvider, event: CoinflowEvent, log: FastifyBaseLogger): Promise<void> {
  const type = event.eventType ?? '';
  const d = event.data ?? {};

  // ID check before the first withdrawal. `wallet` is the user id we sent as x-coinflow-auth-user-id.
  if (type.startsWith('KYC ')) {
    const userId = uuidOrNull(d.wallet);
    const status = type === 'KYC Success' ? 'verified' : type === 'KYC Failure' ? 'rejected' : type === 'KYC Created' ? 'pending' : null;
    if (userId && status) {
      await setKycStatus(ctx, userId, status, 'identity:coinflow').catch((err: unknown) => {
        if (!isDomainError(err, 'NOT_FOUND')) throw err;
      });
    }
    return;
  }

  // Payouts. ops `wd:send` marks the withdrawal paid when Coinflow accepts it. A failed or unclaimed
  // payout comes back: the money returns to the user's balance. One on hold needs a person.
  if (event.category === 'Withdraw' || type.startsWith('Withdraw ')) {
    const withdrawalId = uuidOrNull(d.idempotencyKey?.replace(/^withdrawal:/, ''));
    if ((type === 'Withdraw Failure' || type === 'Withdraw Unclaimed') && withdrawalId) {
      const [before] = await ctx.db.select({ status: schema.withdrawals.status }).from(schema.withdrawals).where(eq(schema.withdrawals.id, withdrawalId));
      if (before?.status === 'returned') return; // a repeat
      // Still 'requested' (the failure beat wd:send's commit) throws: Coinflow retries until it's paid.
      const returned = await reversePaidWithdrawal(ctx, COINFLOW_ACTOR, withdrawalId, `Coinflow: ${type}${d.reason ? ` (${d.reason})` : ''}`).catch(
        (err: unknown) => {
          if (isDomainError(err, 'NOT_FOUND')) return null;
          throw err;
        },
      );
      if (returned) {
        await ctx.alerts.send({
          severity: 'warning',
          code: 'PAYOUT_RETURNED',
          message: `Coinflow: ${type} for withdrawal ${withdrawalId}. The money is back in the user's balance.`,
          data: { withdrawalId, userId: returned.userId, signature: d.signature ?? null, reason: d.reason ?? null },
        });
        return;
      }
    }
    if (type === 'Withdraw Failure' || type === 'Withdraw Unclaimed' || type === 'Withdraw On Hold') {
      await ctx.alerts.send({
        severity: type === 'Withdraw On Hold' ? 'warning' : 'critical',
        code: 'PAYOUT_PROBLEM',
        message: `Coinflow: ${type} for withdrawal ${withdrawalId ?? d.idempotencyKey ?? '?'}. Check the payout in the Coinflow dashboard; the user's balance was already debited.`,
        data: { withdrawalId, userId: d.wallet ?? null, signature: d.signature ?? null, reason: d.reason ?? null },
      });
    }
    return;
  }

  // Purchases (deposits).
  const paymentId = d.id ?? d.paymentId ?? null;
  const depositId = uuidOrNull(d.webhookInfo?.depositId);
  const [dep] = depositId
    ? await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, depositId))
    : paymentId
      ? await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.providerRef, paymentId))
      : [];
  if (!dep) {
    if (type) log.info({ type, paymentId }, 'coinflow webhook for no known deposit');
    return;
  }
  if (dep.provider !== payments.name) {
    await ctx.alerts.send({
      severity: 'critical',
      code: 'DEPOSIT_PROVIDER_MISMATCH',
      message: `Coinflow: ${type || 'an event'} for a deposit made with ${dep.provider}; nothing done. Check it in both dashboards.`,
      data: { depositId: dep.id, paymentId, depositProvider: dep.provider, paymentProvider: payments.name },
    });
    return;
  }

  const recordAttempt = (reason: string) =>
    ctx.db
      .update(schema.deposits)
      .set({ failureReason: reason.slice(0, 500), updatedAt: ctx.now() })
      .where(and(eq(schema.deposits.id, dep.id), eq(schema.deposits.status, 'pending')));

  switch (type) {
    case 'Card Payment Authorized': {
      // The card is good; Settled follows. Remember the payment so retries stop making new links.
      if (paymentId) {
        await ctx.db
          .update(schema.deposits)
          .set({ providerRef: paymentId, updatedAt: ctx.now() })
          .where(and(eq(schema.deposits.id, dep.id), eq(schema.deposits.status, 'pending'), isNull(schema.deposits.providerRef)));
      }
      return;
    }

    case 'Settled': {
      if (!paymentId) return;
      // Credit exactly what was asked for, in dollars, or nothing (fees ride on top in `total`). Same
      // claim, re-read and refund-the-loser path as NMI.
      const cents = d.subtotal?.cents;
      const received = typeof cents === 'number' && Number.isSafeInteger(cents) ? BigInt(cents) : null;
      await creditDepositPayment(ctx, payments, log, { depositId: dep.id, paymentId, amountCents: received, currency: d.subtotal?.currency ?? '' });
      return;
    }

    case 'Card Payment Declined':
    case 'Card Payment Suspected Fraud':
    case 'ACH Failed': {
      // Not the end: the user can try another card on a new link for the same deposit. If this
      // payment had claimed the deposit (Authorized first), release it so a new link can be made.
      await recordAttempt(d.declineDescription ?? d.reason ?? type);
      if (paymentId && dep.status === 'pending' && dep.providerRef === paymentId) {
        await ctx.db
          .update(schema.deposits)
          .set({ providerRef: null, updatedAt: ctx.now() })
          .where(and(eq(schema.deposits.id, dep.id), eq(schema.deposits.status, 'pending'), eq(schema.deposits.providerRef, paymentId)));
      }
      return;
    }

    case 'Payment Pending Review': {
      await recordAttempt('in review at Coinflow');
      return;
    }

    case 'Card Payment Voided': {
      // The authorization was released without capture: the deposit is unpaid again.
      if (paymentId && dep.status === 'pending' && dep.providerRef === paymentId) {
        await ctx.db
          .update(schema.deposits)
          .set({ providerRef: null, failureReason: 'payment voided', updatedAt: ctx.now() })
          .where(and(eq(schema.deposits.id, dep.id), eq(schema.deposits.providerRef, paymentId)));
      }
      return;
    }

    case 'Card Payment Chargeback Opened':
    case 'Card Payment Chargeback Lost':
    case 'ACH Returned': {
      // The credited payment taken back: reverse the deposit (once) and hold the user.
      if (dep.status === 'succeeded' && (!paymentId || dep.providerRef === paymentId)) {
        await reverseDeposit(ctx, COINFLOW_ACTOR, dep.id, `Coinflow: ${type}${d.reasonDescription ? ` (${d.reasonDescription})` : ''}`);
        return;
      }
      await ctx.alerts.send({
        severity: 'critical',
        code: type === 'Card Payment Chargeback Lost' ? 'CHARGEBACK_LOST' : type === 'ACH Returned' ? 'DEPOSIT_RETURNED' : 'CHARGEBACK_OPENED',
        message: `Coinflow: ${type} on a payment that wasn't credited for a $${(Number(dep.amountCents) / 100).toFixed(2)} deposit. Check it in the Coinflow dashboard.`,
        data: { depositId: dep.id, userId: dep.userId, paymentId, chargebackId: d.chargebackId ?? null, reason: d.reasonDescription ?? null, respondBy: d.respondByDate ?? null },
      });
      return;
    }

    case 'Card Payment Chargeback Won': {
      await ctx.alerts.send({ severity: 'info', code: 'CHARGEBACK_WON', message: 'Coinflow: chargeback won', data: { depositId: dep.id, chargebackId: d.chargebackId ?? null } });
      return;
    }

    case 'Refund':
    case 'Refund Complete': {
      // Our own refunds (second payments, deleted accounts) are recorded in deposit_refunds and never
      // touch the credited payment. A refund of the credited payment came from the dashboard.
      if (dep.status === 'succeeded' && dep.providerRef === paymentId && !(await isOwnRefund(ctx, 'coinflow', [d.refundId]))) {
        await reverseDeposit(ctx, COINFLOW_ACTOR, dep.id, 'Coinflow refund');
      }
      return;
    }

    default:
      log.info({ type, depositId: dep.id }, 'coinflow webhook ignored');
  }
}

/**
 * Account deleted: close its unpaid deposits (with every processor, not just the current one) so a
 * late payment is refunded instead of credited.
 */
export async function closeOpenDeposits(ctx: CoreContext, userId: string): Promise<void> {
  const open = await ctx.db
    .select({ id: schema.deposits.id })
    .from(schema.deposits)
    .where(and(eq(schema.deposits.userId, userId), eq(schema.deposits.status, 'pending')));
  for (const d of open) await failDeposit(ctx, d.id, ACCOUNT_DELETED_REASON);
}
