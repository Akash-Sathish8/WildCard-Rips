import type { FastifyBaseLogger } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import { schema } from '@rip/db';
import { ACCOUNT_DELETED_REASON, failDeposit, isDomainError, setKycStatus, settleDeposit, type CoreContext, type PaymentsProvider } from '@rip/core';
import type { CoinflowEvent } from './coinflow';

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

  // Payouts. ops `wd:send` marks the withdrawal paid when Coinflow accepts it; a later failure needs a person.
  if (event.category === 'Withdraw' || type.startsWith('Withdraw ')) {
    const withdrawalId = uuidOrNull(d.idempotencyKey?.replace(/^withdrawal:/, ''));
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
  if (!dep || dep.provider !== payments.name) {
    if (type) log.info({ type, paymentId }, 'coinflow webhook for no known deposit');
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
      // Credit exactly what was asked for, in dollars, or nothing. (Fees ride on top in `total`.)
      const cents = d.subtotal?.cents;
      const received = typeof cents === 'number' && Number.isSafeInteger(cents) ? BigInt(cents) : null;
      if (d.subtotal?.currency !== 'USD' || received !== dep.amountCents) {
        await ctx.alerts.send({
          severity: 'critical',
          code: 'DEPOSIT_AMOUNT_MISMATCH',
          message: 'Coinflow reported a different amount or currency than the deposit; not credited',
          data: { depositId: dep.id, paymentId, expectedCents: dep.amountCents.toString(), receivedCents: received?.toString() ?? null, currency: d.subtotal?.currency ?? null },
        });
        return;
      }
      if (dep.providerRef && dep.providerRef !== paymentId) {
        // A second payment for one deposit (the idempotency key should prevent this): give it back.
        await refundOrAlert(ctx, payments, log, { paymentId, depositId: dep.id, code: 'DEPOSIT_PAID_TWICE', message: 'A second payment arrived for one deposit', quietIfRefunded: false });
        return;
      }
      if (!dep.providerRef) {
        await ctx.db
          .update(schema.deposits)
          .set({ providerRef: paymentId, updatedAt: ctx.now() })
          .where(and(eq(schema.deposits.id, dep.id), isNull(schema.deposits.providerRef)));
      }
      const settled = await settleDeposit(ctx, dep.id).catch(async (err: unknown) => {
        if (!isDomainError(err) || err.code !== 'INVALID_STATE') throw err;
        const [row] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, dep.id));
        return row!;
      });
      if (settled.status === 'failed') {
        // Paid after the account was deleted (or after the deposit was closed): give the money back.
        const forDeleted = settled.failureReason === ACCOUNT_DELETED_REASON;
        await refundOrAlert(ctx, payments, log, {
          paymentId,
          depositId: dep.id,
          code: forDeleted ? 'DEPOSIT_REFUND_FAILED' : 'DEPOSIT_SUCCEEDED_AFTER_FAILED',
          message: 'A payment succeeded for a deposit that will not be credited',
          quietIfRefunded: forDeleted,
        });
      }
      return;
    }

    case 'Card Payment Declined':
    case 'Card Payment Suspected Fraud':
    case 'ACH Failed': {
      // Not the end: the user can try another card on a new link for the same deposit.
      await recordAttempt(d.declineDescription ?? d.reason ?? type);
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
      await ctx.alerts.send({
        severity: 'critical',
        code: type === 'Card Payment Chargeback Lost' ? 'CHARGEBACK_LOST' : type === 'ACH Returned' ? 'DEPOSIT_RETURNED' : 'CHARGEBACK_OPENED',
        message: `Coinflow: ${type} on a $${(Number(dep.amountCents) / 100).toFixed(2)} deposit. The balance was not clawed back; consider \`ops user:block\`.`,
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
      // Our own refunds (deleted account, duplicate) close or skip the deposit first. A refund of a
      // credited deposit came from the dashboard and the balance still holds the money.
      if (dep.status === 'succeeded' && dep.providerRef === paymentId) {
        await ctx.alerts.send({
          severity: 'critical',
          code: 'CREDITED_DEPOSIT_REFUNDED',
          message: 'A credited deposit was refunded in Coinflow; debit the balance by hand',
          data: { depositId: dep.id, userId: dep.userId, paymentId, refundId: d.refundId ?? null },
        });
      }
      return;
    }

    default:
      log.info({ type, depositId: dep.id }, 'coinflow webhook ignored');
  }
}

/** Refund a payment we won't credit. Alerts unless `quietIfRefunded` and the refund went through. */
export async function refundOrAlert(
  ctx: CoreContext,
  payments: PaymentsProvider,
  log: FastifyBaseLogger,
  p: { paymentId: string; depositId: string; code: string; message: string; quietIfRefunded: boolean },
): Promise<void> {
  let refunded = false;
  try {
    if (!payments.refundPayment) throw new Error(`${payments.name} cannot refund`);
    await payments.refundPayment(p.paymentId, p.depositId);
    refunded = true;
  } catch (err) {
    log.error({ err, paymentId: p.paymentId, depositId: p.depositId }, 'refund of an uncredited payment failed');
  }
  if (refunded && p.quietIfRefunded) return;
  await ctx.alerts.send({
    severity: 'critical',
    code: p.code,
    message: `${p.message}; ${refunded ? 'refunded' : `REFUND FAILED: refund it in the ${payments.name} dashboard`}`,
    data: { depositId: p.depositId, paymentId: p.paymentId, refunded },
  });
}

/** Account deleted: close its unpaid deposits so a late payment is refunded instead of credited. */
export async function closeOpenDeposits(ctx: CoreContext, userId: string, provider: string): Promise<void> {
  const open = await ctx.db
    .select({ id: schema.deposits.id })
    .from(schema.deposits)
    .where(and(eq(schema.deposits.userId, userId), eq(schema.deposits.status, 'pending'), eq(schema.deposits.provider, provider)));
  for (const d of open) await failDeposit(ctx, d.id, ACCOUNT_DELETED_REASON);
}
