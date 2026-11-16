import type { FastifyBaseLogger } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import { schema } from '@rip/db';
import { ACCOUNT_DELETED_REASON, isDomainError, settleDeposit, type CoreContext, type DepositRow, type PaymentsProvider } from '@rip/core';
import { refundOrAlert } from './coinflow-webhook';

/**
 * A processor reports `paymentId` paid `amountCents` (USD) for a deposit: credit it exactly once.
 * Safe to call again for the same payment (the synchronous answer and the webhook both land here).
 * - A different amount or currency is never credited (critical alert).
 * - The first payment to claim the deposit is credited; any other payment for it is refunded.
 * - A deposit closed meanwhile (account deleted) is not credited; its payment is refunded.
 * Returns the deposit as it stands, or null when it isn't this provider's.
 */
export async function creditDepositPayment(
  ctx: CoreContext,
  payments: PaymentsProvider,
  log: FastifyBaseLogger,
  p: { depositId: string; paymentId: string; amountCents: bigint | null; currency: string },
): Promise<DepositRow | null> {
  const read = async () => (await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, p.depositId)))[0] ?? null;
  const dep = await read();
  if (!dep || dep.provider !== payments.name) return null;

  if (p.currency.toUpperCase() !== 'USD' || p.amountCents !== dep.amountCents) {
    await ctx.alerts.send({
      severity: 'critical',
      code: 'DEPOSIT_AMOUNT_MISMATCH',
      message: `${payments.name} reported a different amount or currency than the deposit; not credited`,
      data: { depositId: dep.id, paymentId: p.paymentId, expectedCents: dep.amountCents.toString(), receivedCents: p.amountCents?.toString() ?? null, currency: p.currency },
    });
    return dep;
  }

  // Claim the deposit for this payment, only while unclaimed: of two racing payments exactly one wins.
  if (!dep.providerRef) {
    await ctx.db
      .update(schema.deposits)
      .set({ providerRef: p.paymentId, updatedAt: ctx.now() })
      .where(and(eq(schema.deposits.id, dep.id), isNull(schema.deposits.providerRef)));
  }
  const claimed = (await read())!;
  if (claimed.providerRef !== p.paymentId) {
    await refundOrAlert(ctx, payments, log, { paymentId: p.paymentId, depositId: dep.id, code: 'DEPOSIT_PAID_TWICE', message: 'A second payment arrived for one deposit', quietIfRefunded: false });
    return claimed;
  }

  const settled = await settleDeposit(ctx, dep.id).catch(async (err: unknown) => {
    if (!isDomainError(err) || err.code !== 'INVALID_STATE') throw err;
    return (await read())!;
  });
  if (settled.status === 'failed') {
    const forDeleted = settled.failureReason === ACCOUNT_DELETED_REASON;
    await refundOrAlert(ctx, payments, log, {
      paymentId: p.paymentId,
      depositId: dep.id,
      code: forDeleted ? 'DEPOSIT_REFUND_FAILED' : 'DEPOSIT_SUCCEEDED_AFTER_FAILED',
      message: 'A payment succeeded for a deposit that will not be credited',
      quietIfRefunded: forDeleted,
    });
  }
  return settled;
}
