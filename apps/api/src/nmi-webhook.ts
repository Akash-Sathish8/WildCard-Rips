import type { FastifyBaseLogger } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import type { CoreContext, PaymentsProvider } from '@rip/core';
import { creditDepositPayment } from './deposit-credit';
import { centsFromAmount, type NmiEvent } from './nmi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID_RE.test(v) ? v : null);
const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;

/**
 * One NMI webhook, already authenticated. Every branch is safe to repeat; throwing makes NMI retry.
 * Deposits are normally credited by POST /wallet/deposits/:id/pay from the sale's answer; the
 * `transaction.sale.success` event credits one whose answer never came back.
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
    if (!dep || dep.status !== 'succeeded') return;
    // Our own refunds are of payments never credited (a second payment, a deleted account); those
    // raise their own alert. Anything else gave back money the balance still holds.
    await ctx.alerts.send({
      severity: 'critical',
      code: 'CREDITED_DEPOSIT_REFUNDED',
      message: `NMI: ${type} on the order of a credited ${usd(dep.amountCents)} deposit. If this isn't the automatic refund of a second payment, debit the balance by hand.`,
      data: { depositId: dep.id, userId: dep.userId, creditedPayment: dep.providerRef, transactionId: b.transaction_id ?? null },
    });
    return;
  }

  if (type === 'chargeback.batch.complete') {
    const items = b.chargebacks ?? [];
    let matched = 0;
    for (const cb of items) {
      const byRef = cb.transaction_id ? (await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.providerRef, cb.transaction_id)))[0] : undefined;
      const orderId = uuidOrNull(cb.order_id);
      const dep = byRef ?? (orderId ? (await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, orderId)))[0] : undefined);
      if (!dep) continue;
      matched++;
      await ctx.alerts.send({
        severity: 'critical',
        code: 'CHARGEBACK_OPENED',
        message: `NMI: chargeback on a ${usd(dep.amountCents)} deposit. The balance was not clawed back; consider \`ops user:block\`.`,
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
