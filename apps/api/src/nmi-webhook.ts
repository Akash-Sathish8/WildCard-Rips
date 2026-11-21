import type { FastifyBaseLogger } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { reverseDeposit, type CoreContext, type DepositRow, type PaymentsProvider } from '@rip/core';
import { creditDepositPayment, isOwnRefund } from './deposit-credit';
import { centsFromAmount, type NmiEvent } from './nmi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID_RE.test(v) ? v : null);
const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;
const NMI_ACTOR = { type: 'system', name: 'nmi' } as const;

/** Partial amounts reverse what was taken back; anything unreadable reverses the whole deposit. */
const reversalAmount = (v: unknown): bigint | undefined => {
  const cents = centsFromAmount(typeof v === 'string' ? v.replace(/^-/, '') : v);
  return cents && cents > 0n ? cents : undefined;
};

/**
 * One NMI webhook, already authenticated. Every branch is safe to repeat; throwing makes NMI retry.
 * Deposits are normally credited by POST /wallet/deposits/:id/pay from the sale's answer; the
 * `transaction.sale.success` event credits one whose answer never came back.
 * A refund, void or chargeback of the credited sale reverses the deposit (balance, then receivable)
 * and puts the user on a payments hold. Refunds WildCard sent itself (deposit_refunds) are skipped.
 */
export async function handleNmiEvent(ctx: CoreContext, payments: PaymentsProvider, event: NmiEvent, log: FastifyBaseLogger): Promise<void> {
  const type = event.event_type ?? '';
  const b = event.event_body ?? {};

  if (type === 'transaction.sale.success') {
    const depositId = uuidOrNull(b.order_id);
    if (!depositId || !b.transaction_id) {
      log.info({ type, orderId: b.order_id }, 'nmi sale for no deposit');
      return;
    }
    const amount = centsFromAmount(b.action?.amount ?? b.requested_amount);
    const dep = await creditDepositPayment(ctx, payments, log, { depositId, paymentId: b.transaction_id, amountCents: amount, currency: 'USD' });
    if (!dep) log.info({ type, depositId }, 'nmi sale for no known deposit');
    return;
  }

  if (type === 'transaction.refund.success' || type === 'transaction.void.success' || type === 'transaction.credit.success') {
    const depositId = uuidOrNull(b.order_id);
    const [dep] = depositId ? await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)) : [];
    if (!dep || dep.status !== 'succeeded' || !dep.providerRef) return;
    if (await isOwnRefund(ctx, 'nmi', [b.transaction_id])) {
      log.info({ type, depositId: dep.id }, 'nmi refund we sent ourselves');
      return;
    }
    // A void names the sale it voided; only the credited one matters.
    if (type === 'transaction.void.success' && b.transaction_id && b.transaction_id !== dep.providerRef) return;
    // A refund names only itself: ask NMI whether the credited sale still stands. If it does, the
    // refund was of another sale on the order (ours, before it was recorded), not the credited one.
    if (type !== 'transaction.void.success' && payments.name === dep.provider && payments.paymentStanding) {
      if (await payments.paymentStanding(dep.providerRef, dep.id)) {
        log.info({ type, depositId: dep.id }, 'nmi refund of a sale other than the credited one');
        return;
      }
    }
    await reverseDeposit(ctx, NMI_ACTOR, dep.id, `NMI ${type.replace(/^transaction\.|\.success$/g, '')}`, {
      amountCents: type === 'transaction.void.success' ? undefined : reversalAmount(b.action?.amount ?? b.requested_amount),
    });
    return;
  }

  if (type === 'chargeback.batch.complete') {
    const items = b.chargebacks ?? [];
    let matched = 0;
    for (const cb of items) {
      const byRef = cb.transaction_id ? (await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.providerRef, cb.transaction_id)))[0] : undefined;
      const orderId = uuidOrNull(cb.order_id);
      const dep: DepositRow | undefined = byRef ?? (orderId ? (await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, orderId)))[0] : undefined);
      if (!dep) continue;
      matched++;
      const onCredited = dep.status === 'succeeded' && (!cb.transaction_id || cb.transaction_id === dep.providerRef);
      if (onCredited) {
        await reverseDeposit(ctx, NMI_ACTOR, dep.id, `NMI chargeback${cb.reason ? `: ${cb.reason}` : cb.reason_code ? `: ${cb.reason_code}` : ''}`, {
          amountCents: reversalAmount(cb.amount),
        });
        continue;
      }
      await ctx.alerts.send({
        severity: 'critical',
        code: 'CHARGEBACK_OPENED',
        message: `NMI: chargeback on a payment for a ${usd(dep.amountCents)} deposit that was not credited with it. Check it in the NMI portal.`,
        data: { depositId: dep.id, userId: dep.userId, transactionId: cb.transaction_id ?? null, reason: cb.reason ?? cb.reason_code ?? null },
      });
    }
    if (matched < items.length || (b.count ?? 0) > items.length) {
      await ctx.alerts.send({
        severity: 'critical',
        code: 'CHARGEBACK_OPENED',
        message: `NMI: chargeback batch with ${b.count ?? items.length} chargebacks, ${matched} matched to deposits. Check the rest in the NMI portal.`,
        data: { count: b.count ?? items.length, amount: b.chargeback_amount ?? null },
      });
    }
    return;
  }

  log.info({ type }, 'nmi webhook ignored');
}
