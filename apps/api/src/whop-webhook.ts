import type { FastifyBaseLogger } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import { schema } from '@rip/db';
import { ACCOUNT_DELETED_REASON, failDeposit, isDomainError, setKycStatus, settleDeposit, type CoreContext, type PaymentsProvider } from '@rip/core';
import type { PayoutsProvider } from './providers';
import { centsFromDecimal, type WhopEvent } from './whop';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID_RE.test(v) ? v : null);
const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;

/**
 * One Whop webhook, already authenticated. Whop delivers at least once, in any order, and retries
 * for about three days until it gets a 2xx, so every branch is safe to repeat. Throwing makes
 * Whop retry.
 *
 * Deposits are credited only here, on `payment.succeeded`. The deposit's `providerRef` becomes the
 * paying `pay_…` id at that point and not before, so a failed attempt leaves the checkout payable.
 */
export async function handleWhopEvent(
  ctx: CoreContext,
  deps: { payments: PaymentsProvider; payouts: PayoutsProvider },
  event: WhopEvent,
  log: FastifyBaseLogger,
): Promise<void> {
  const type = event.type ?? '';
  const d = event.data ?? {};
  const accountId = event.account_id ?? event.company_id ?? null;

  // ID check on a user's subaccount. The event only says something changed: read where it stands.
  if (type === 'identity_profile.updated' || type === 'verification.succeeded') {
    const accountIds = new Set([accountId, ...(d.account_ids ?? [])].filter((x): x is string => !!x));
    for (const id of accountIds) {
      const [user] = await ctx.db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.payoutProviderAccountId, id));
      if (!user) continue;
      const status = type === 'verification.succeeded' ? 'verified' : await deps.payouts.identityStatus?.(user.id);
      if (status) await setKycStatus(ctx, user.id, status, `identity:${deps.payouts.name}`);
      return;
    }
    log.info({ type, accountId }, 'whop identity webhook for no known user');
    return;
  }

  // Withdrawals. ops `wd:send` marks a withdrawal paid once Whop accepts the payout; a later failure needs a person.
  if (type === 'transfer.failed' || type === 'payout.reversed' || (type === 'payout.updated' && ['failed', 'denied', 'canceled'].includes(d.status ?? ''))) {
    const withdrawalId = uuidOrNull(d.metadata?.withdrawalId);
    await ctx.alerts.send({
      severity: 'critical',
      code: 'PAYOUT_PROBLEM',
      message: `Whop: ${type}${d.status ? ` (${d.status})` : ''} for withdrawal ${withdrawalId ?? '?'}. The user's balance was already debited; check it in the Whop dashboard.`,
      data: { withdrawalId, userId: d.metadata?.userId ?? null, whopId: d.id ?? null, reason: d.failure?.message ?? d.failure_reason ?? null },
    });
    return;
  }

  // Everything below is about a deposit's payment: payment.* carry the payment itself (with our
  // metadata); refunds, disputes and dispute alerts point at it.
  const isPayment = type.startsWith('payment.');
  const paymentId = isPayment ? (d.id ?? null) : (d.payment?.id ?? d.payment_id ?? null);
  const depositId = isPayment ? uuidOrNull(d.metadata?.depositId) : null;
  const [dep] = depositId
    ? await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, depositId))
    : paymentId
      ? await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.providerRef, paymentId))
      : [];
  if (!dep || dep.provider !== deps.payments.name) {
    if (type) log.info({ type, paymentId }, 'whop webhook for no known deposit');
    return;
  }

  switch (type) {
    case 'payment.succeeded': {
      if (!paymentId) return;
      // Credit exactly what was asked for, in dollars, or nothing. Sales tax rides on top of the subtotal.
      const received = centsFromDecimal(d.subtotal?.amount);
      const currency = (d.subtotal?.currency ?? d.currency ?? '').toLowerCase();
      if (currency !== 'usd' || received !== dep.amountCents) {
        await ctx.alerts.send({
          severity: 'critical',
          code: 'DEPOSIT_AMOUNT_MISMATCH',
          message: 'Whop reported a different amount or currency than the deposit; not credited',
          data: { depositId: dep.id, paymentId, expectedCents: dep.amountCents.toString(), receivedCents: received?.toString() ?? null, currency: currency || null },
        });
        return;
      }
      if (!dep.providerRef) {
        // Only while unset, so of two payments racing for one deposit exactly one claims it.
        await ctx.db
          .update(schema.deposits)
          .set({ providerRef: paymentId, updatedAt: ctx.now() })
          .where(and(eq(schema.deposits.id, dep.id), isNull(schema.deposits.providerRef)));
      }
      const [current] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, dep.id));
      if (current!.providerRef !== paymentId) {
        // A second payment for one deposit: give it back.
        await refundOrAlert(ctx, deps.payments, log, { paymentId, depositId: dep.id, code: 'DEPOSIT_PAID_TWICE', message: 'A second payment arrived for one deposit', quietIfRefunded: false });
        return;
      }
      const settled = await settleDeposit(ctx, dep.id).catch(async (err: unknown) => {
        if (!isDomainError(err) || err.code !== 'INVALID_STATE') throw err;
        const [row] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, dep.id));
        return row!;
      });
      if (settled.status === 'failed') {
        // Paid after the account was deleted (or after the deposit was closed): give the money back.
        const forDeleted = settled.failureReason === ACCOUNT_DELETED_REASON;
        await refundOrAlert(ctx, deps.payments, log, {
          paymentId,
          depositId: dep.id,
          code: forDeleted ? 'DEPOSIT_REFUND_FAILED' : 'DEPOSIT_SUCCEEDED_AFTER_FAILED',
          message: 'A payment succeeded for a deposit that will not be credited',
          quietIfRefunded: forDeleted,
        });
      }
      return;
    }

    case 'payment.failed': {
      // Not the end: the checkout stays open and the user can try another card.
      await ctx.db
        .update(schema.deposits)
        .set({ failureReason: (d.failure_message ?? d.decline_code ?? 'payment failed').slice(0, 500), updatedAt: ctx.now() })
        .where(and(eq(schema.deposits.id, dep.id), eq(schema.deposits.status, 'pending')));
      return;
    }

    case 'refund.created': {
      // Our own refunds are of payments that were never credited (a second payment, or a deleted
      // account). A refund of the credited payment came from the dashboard or an auto-refunded
      // dispute alert, and the balance still holds the money.
      if (dep.status === 'succeeded' && dep.providerRef === paymentId) {
        await ctx.alerts.send({
          severity: 'critical',
          code: 'CREDITED_DEPOSIT_REFUNDED',
          message: `A credited ${usd(dep.amountCents)} deposit was refunded in Whop; debit the balance by hand`,
          data: { depositId: dep.id, userId: dep.userId, paymentId, refundId: d.id ?? null },
        });
      }
      return;
    }

    case 'dispute.created':
    case 'dispute.updated': {
      const status = d.status ?? '';
      if (type === 'dispute.updated' && !['won', 'lost', 'prevented'].includes(status)) return;
      const lost = status === 'lost' || status === 'prevented';
      await ctx.alerts.send({
        severity: status === 'won' ? 'info' : 'critical',
        code: status === 'won' ? 'CHARGEBACK_WON' : lost ? 'CHARGEBACK_LOST' : 'CHARGEBACK_OPENED',
        message:
          status === 'won'
            ? 'Whop: chargeback won'
            : `Whop: chargeback ${lost ? 'lost' : 'opened'} on a ${usd(dep.amountCents)} deposit. The balance was not clawed back; consider \`ops user:block\`.`,
        data: { depositId: dep.id, userId: dep.userId, paymentId, disputeId: d.id ?? null, status: status || null, respondBy: d.evidence_due_at ?? null },
      });
      return;
    }

    case 'dispute_alert.created': {
      // The bank warned a dispute is coming. Whop auto-refunds small ones (refund.created then alerts).
      await ctx.alerts.send({
        severity: 'warning',
        code: 'DISPUTE_ALERT',
        message: `Whop: dispute alert on a ${usd(dep.amountCents)} deposit${d.auto_refunded ? ' (auto-refunded)' : ''}`,
        data: { depositId: dep.id, userId: dep.userId, paymentId, alertId: d.id ?? null, category: d.category ?? null, autoRefunded: d.auto_refunded ?? null },
      });
      return;
    }

    default:
      log.info({ type, depositId: dep.id }, 'whop webhook ignored');
  }
}

/** Refund a payment we won't credit. Alerts unless `quietIfRefunded` and the refund went through. */
async function refundOrAlert(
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
    message: `${p.message}; ${refunded ? 'refunded' : 'REFUND FAILED: refund it in the Whop dashboard'}`,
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
