import type { FastifyBaseLogger } from 'fastify';
import { and, eq, gte, isNull, or, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { ACCOUNT_DELETED_REASON, failDeposit, isDomainError, settleDeposit, type CoreContext, type DepositRow, type PaymentsProvider } from '@rip/core';

/**
 * A processor reports `paymentId` paid `amountCents` (USD) for a deposit: credit it exactly once.
 * Safe to call again for the same payment (the synchronous answer and the webhook both land here).
 * - A different amount or currency is never credited (critical alert).
 * - The first payment to claim the deposit is credited; any other payment for it is refunded.
 * - A deposit closed meanwhile (account deleted) is not credited; its payment is refunded.
 * - A deposit made with another processor is never credited here (critical alert, never silent).
 * Returns the deposit as it stands, or null when there's no such deposit or it isn't this provider's.
 */
/** Why a deposit whose payment was refunded before it was credited is closed. */
export const REFUNDED_BEFORE_CREDIT = 'Refunded at the processor before it was credited';

export async function creditDepositPayment(
  ctx: CoreContext,
  payments: PaymentsProvider,
  log: FastifyBaseLogger,
  p: { depositId: string; paymentId: string; amountCents: bigint | null; currency: string; settlesAt?: Date | null },
): Promise<DepositRow | null> {
  const read = async () => (await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, p.depositId)))[0] ?? null;
  const dep = await read();
  if (!dep) return null;
  if (dep.provider !== payments.name) {
    await ctx.alerts.send({
      severity: 'critical',
      code: 'DEPOSIT_PROVIDER_MISMATCH',
      message: `A ${payments.name} payment arrived for a deposit made with ${dep.provider}; not credited. Check it in both dashboards and credit or refund it by hand.`,
      data: { depositId: dep.id, paymentId: p.paymentId, depositProvider: dep.provider, paymentProvider: payments.name, amountCents: p.amountCents?.toString() ?? null },
    });
    return null;
  }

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

  // Refunded before its credit landed (Whop retries a missed "paid" event for days, and ops may
  // have refunded the player meanwhile): never credited as well. Asked of Whop, not of the event,
  // which is the payment as it was when it was paid. Failing to ask throws: asked again on retry.
  if (claimed.status === 'pending' && payments.paymentRefunded && (await payments.paymentRefunded(p.paymentId))) {
    await failDeposit(ctx, dep.id, REFUNDED_BEFORE_CREDIT);
    await ctx.alerts.send({
      severity: 'critical',
      code: 'DEPOSIT_REFUNDED_BEFORE_CREDIT',
      message: `${payments.name} shows payment ${p.paymentId} refunded before deposit ${dep.id} was credited: not credited. If the refund was a mistake, credit it by hand.`,
      data: { depositId: dep.id, paymentId: p.paymentId, userId: dep.userId, amountCents: dep.amountCents.toString() },
    });
    return (await read())!;
  }

  // Card money clears when the processor settles it (or after its fallback, when it doesn't say):
  // playable now, withdrawable then. A processor that can't pull money back has no clearing.
  const clearsAt = payments.clearingMs === undefined ? null : clearsAtFor(p.settlesAt ?? null, ctx.now(), payments.clearingMs);
  const settled = await settleDeposit(ctx, dep.id, { clearsAt }).catch(async (err: unknown) => {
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
      // Refunded before its credit: told once when it was closed; Whop's retries are quiet.
      quietIfRefunded: forDeleted || settled.failureReason === REFUNDED_BEFORE_CREDIT,
    });
  }
  return settled;
}

/** Never past CLEARING_MAX_MS from now, whatever the processor says: a bad date must not lock money for long. */
const CLEARING_MAX_MS = 14 * 86_400_000;
const clearsAtFor = (settlesAt: Date | null, now: Date, fallbackMs: number): Date => {
  const t = settlesAt && Number.isFinite(settlesAt.getTime()) ? settlesAt.getTime() : now.getTime() + fallbackMs;
  return new Date(Math.min(t, now.getTime() + CLEARING_MAX_MS));
};

/**
 * Whether a refund or void the processor reports is one WildCard sent itself (recorded in
 * deposit_refunds by refundOrAlert). `ids` are the processor's ids on the event: the refund's own
 * id and, when known, the payment it refunds.
 */
export async function isOwnRefund(ctx: CoreContext, provider: string, ids: Array<string | null | undefined>): Promise<boolean> {
  const known = ids.filter((x): x is string => typeof x === 'string' && x.length > 0);
  if (known.length === 0) return false;
  const conds = known.flatMap((id) => [eq(schema.depositRefunds.providerRef, id), eq(schema.depositRefunds.paymentRef, id)]);
  const [row] = await ctx.db
    .select({ id: schema.depositRefunds.id })
    .from(schema.depositRefunds)
    .where(and(eq(schema.depositRefunds.provider, provider), or(...conds)))
    .limit(1);
  return Boolean(row);
}

/**
 * Refund a payment we won't credit, once: a payment already in deposit_refunds is not sent again
 * (a webhook retry), and every refund or void sent is recorded there with the processor's id.
 * Alerts unless `quietIfRefunded` and the refund went through.
 */
export async function refundOrAlert(
  ctx: CoreContext,
  payments: PaymentsProvider,
  log: FastifyBaseLogger,
  p: { paymentId: string; depositId: string; code: string; message: string; quietIfRefunded: boolean },
): Promise<void> {
  let refunded = false;
  let repeat = false;
  try {
    const [done] = await ctx.db
      .select({ id: schema.depositRefunds.id })
      .from(schema.depositRefunds)
      .where(and(eq(schema.depositRefunds.provider, payments.name), eq(schema.depositRefunds.paymentRef, p.paymentId)))
      .limit(1);
    if (done) {
      refunded = true;
      repeat = true;
    } else {
      if (!payments.refundPayment) throw new Error(`${payments.name} cannot refund`);
      const outcome = await payments.refundPayment(p.paymentId, p.depositId);
      refunded = true;
      if (outcome) {
        const [dep] = await ctx.db.select({ amountCents: schema.deposits.amountCents }).from(schema.deposits).where(eq(schema.deposits.id, p.depositId));
        await ctx.db
          .insert(schema.depositRefunds)
          .values({
            depositId: p.depositId,
            provider: payments.name,
            paymentRef: p.paymentId,
            providerRef: outcome.refundId,
            kind: outcome.kind,
            amountCents: outcome.amountCents ?? dep?.amountCents ?? 0n,
            createdAt: ctx.now(),
          })
          .onConflictDoNothing();
      }
    }
  } catch (err) {
    log.error({ err, paymentId: p.paymentId, depositId: p.depositId }, 'refund of an uncredited payment failed');
  }
  // The first delivery already alerted; a retry of a refunded payment is quiet.
  if (refunded && (p.quietIfRefunded || repeat)) return;
  await ctx.alerts.send({
    severity: 'critical',
    code: p.code,
    message: `${p.message}; ${refunded ? 'refunded' : `REFUND FAILED: refund it in the ${payments.name} dashboard`}`,
    data: { depositId: p.depositId, paymentId: p.paymentId, refunded },
  });
}

/**
 * At startup: a processor with deposits still waiting for payment needs its webhook route (and
 * signing key) live, or those payments are never credited. Critical alert per such processor.
 */
export async function checkWebhookCoverage(ctx: CoreContext, webhooks: Record<string, boolean>, days = 30): Promise<string[]> {
  const since = new Date(ctx.now().getTime() - days * 86_400_000);
  const rows = await ctx.db
    .select({ provider: schema.deposits.provider, n: sql<number>`count(*)::int` })
    .from(schema.deposits)
    .where(and(eq(schema.deposits.status, 'pending'), gte(schema.deposits.createdAt, since)))
    .groupBy(schema.deposits.provider);
  const missing = rows.filter((r) => r.provider in webhooks && !webhooks[r.provider]);
  for (const r of missing) {
    await ctx.alerts.send({
      severity: 'critical',
      code: 'WEBHOOK_KEY_MISSING',
      message: `${r.n} pending ${r.provider} deposit(s) but the ${r.provider} webhook is off. Keep its webhook key (and API keys) set until they settle, or their payments are never credited.`,
      data: { provider: r.provider, pending: r.n },
    });
  }
  return missing.map((r) => r.provider);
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
