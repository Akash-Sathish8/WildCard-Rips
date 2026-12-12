/**
 * Jobs tick: every payment Whop took must have its deposit credited.
 *
 * Whop's webhook is what credits a deposit. If it never arrives (the signing key rotated, the route
 * broke, Whop's delivery is failing), a player has paid and has no balance, and nothing else in the
 * system would notice: the deposit just stays pending. This is the deposit side of 2026-12-11, when
 * withdrawals failed for hours and only a log line knew.
 *
 * So every five minutes Whop's own list of paid payments (the last two days) is checked against
 * the deposits. One paid over ten minutes ago whose deposit is still pending is credited here,
 * through the same creditDepositPayment the webhook uses (same amount check, credited once however
 * many times it runs), and ops get a critical alert, because the webhook needs fixing. One that
 * can't be credited (the amount differs, the deposit was closed) is never touched: critical alert.
 */
import type { FastifyBaseLogger } from 'fastify';
import { inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import { formatUsd, type CoreContext, type PaymentsProvider } from '@rip/core';
import { creditDepositPayment } from './deposit-credit';

/** How far back Whop's payments are checked each tick. */
const LOOKBACK_MS = 48 * 60 * 60_000;
/** The webhook's time to arrive first (Whop retries a failed delivery within minutes). */
export const WEBHOOK_GRACE_MS = 10 * 60_000;
/** A payment that still can't be credited is raised again this often. */
const AGAIN_MS = 6 * 60 * 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const handledAt = new Map<string, number>();

export async function creditMissedDeposits(ctx: CoreContext, payments: PaymentsProvider, log: FastifyBaseLogger): Promise<{ credited: number; unresolved: number }> {
  const result = { credited: 0, unresolved: 0 };
  if (!payments.paidPayments) return result;
  const now = ctx.now().getTime();
  for (const [id, at] of handledAt) if (now - at > LOOKBACK_MS) handledAt.delete(id);

  const paid = (await payments.paidPayments(new Date(now - LOOKBACK_MS))).filter((p) => p.depositId && UUID_RE.test(p.depositId) && !p.refunded && now - p.paidAt.getTime() >= WEBHOOK_GRACE_MS);
  if (paid.length === 0) return result;
  const deposits = await ctx.db
    .select({ id: schema.deposits.id, status: schema.deposits.status, amountCents: schema.deposits.amountCents, userId: schema.deposits.userId, failureReason: schema.deposits.failureReason })
    .from(schema.deposits)
    .where(inArray(schema.deposits.id, [...new Set(paid.map((p) => p.depositId!))]));
  const byId = new Map(deposits.map((d) => [d.id, d]));

  for (const p of paid) {
    const dep = byId.get(p.depositId!);
    // Credited (the normal case), or a deposit this database never made (another environment's).
    if (!dep || dep.status === 'succeeded') continue;
    if (now - (handledAt.get(p.paymentId) ?? Number.NEGATIVE_INFINITY) < AGAIN_MS) continue;
    handledAt.set(p.paymentId, now);
    const data = { depositId: dep.id, paymentId: p.paymentId, userId: dep.userId, depositCents: dep.amountCents.toString(), paidCents: p.amountCents?.toString() ?? null, paidAt: p.paidAt.toISOString() };
    const minutes = Math.round((now - p.paidAt.getTime()) / 60_000);

    if (dep.status === 'pending') {
      let credited = false;
      let why = 'it could not be credited (see the alert before this one, if any)';
      try {
        credited = (await creditDepositPayment(ctx, payments, log, { depositId: dep.id, paymentId: p.paymentId, amountCents: p.amountCents, currency: p.currency }))?.status === 'succeeded';
      } catch (err) {
        why = `crediting it failed (${err instanceof Error ? err.message : String(err)})`;
        log.error({ err, depositId: dep.id, paymentId: p.paymentId }, 'could not credit a paid deposit the webhook missed');
      }
      if (credited) {
        result.credited++;
        await ctx.alerts.send({
          severity: 'critical',
          code: 'DEPOSIT_CREDITED_WITHOUT_WEBHOOK',
          message: `A ${formatUsd(dep.amountCents)} deposit was paid ${minutes} minutes ago and ${payments.name}'s webhook never credited it. It is credited now (from ${payments.name}'s own payment list), so the player has the money, but the webhook is not arriving: check its deliveries and signing key in the ${payments.name} dashboard.`,
          data,
        });
        continue;
      }
      result.unresolved++;
      await ctx.alerts.send({
        severity: 'critical',
        code: 'DEPOSIT_PAID_NOT_CREDITED',
        message: `A player paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${minutes} minutes ago for a ${formatUsd(dep.amountCents)} deposit that is still not credited: ${why}. Credit or refund it by hand (${payments.name} payment ${p.paymentId}).`,
        data,
      });
      continue;
    }

    // Closed (expired, the account deleted, a failed try) with a payment that still stands.
    result.unresolved++;
    await ctx.alerts.send({
      severity: 'critical',
      code: 'DEPOSIT_PAID_NOT_CREDITED',
      message: `A player paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${minutes} minutes ago for a deposit that was closed${dep.failureReason ? ` (${dep.failureReason})` : ''}, and the payment has not been refunded. Refund it in the ${payments.name} dashboard (payment ${p.paymentId}), or credit the player by hand.`,
      data,
    });
  }
  return result;
}
