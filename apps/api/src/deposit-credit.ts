import type { FastifyBaseLogger } from 'fastify';
import { and, asc, eq, gte, isNull, like, lte, or, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { ACCOUNT_DELETED_REASON, depositReversalCount, depositShareOfCharge, disputedChargeCents, failDeposit, formatUsd, isDomainError, settleDeposit, settleCharge, settleDepositNetOfRefunds, type Alert, type Cents, type CoreContext, type DepositReversal, type DepositRow, type PaymentsProvider } from '@rip/core';
import { forgetReminders, reminderDue, SENDING_MS, sendAlertSafely } from './reminders';

/**
 * A processor reports `paymentId` paid `amountCents` (USD) for a deposit: credit it exactly once.
 * Safe to call again for the same payment (the synchronous answer and the webhook both land here).
 * - A different amount or currency is never credited (critical alert). One the processor hasn't given
 *   yet is not a different one: nothing is credited, and the watch asks again (deposit-watch.ts).
 * - The first payment to claim the deposit is credited; any other payment for it is refunded.
 * - A payment refunded in full before its credit is not credited. One refunded in part is credited
 *   and each refund taken back off it at once (the player gets what is left), the same from the
 *   webhook, the watch and ops. When the processor can't say exactly what was refunded, nothing is
 *   credited and this throws: asked again on the next retry or tick.
 * - A deposit closed meanwhile (account deleted) is not credited; its payment is refunded.
 * - A deposit made with another processor is never credited here (critical alert, never silent).
 * Returns the deposit as it stands, or null when there's no such deposit or it isn't this provider's.
 */
/** How a payment's amount compares with its deposit's: `missing` when the processor hasn't given it, or its currency, which says neither. */
export function paidAmount(p: { amountCents: bigint | null; currency: string }, dep: Pick<DepositRow, 'amountCents'>): 'same' | 'different' | 'missing' {
  if ((p.currency !== '' && p.currency.toUpperCase() !== 'USD') || (p.amountCents !== null && p.amountCents !== dep.amountCents)) return 'different';
  return p.amountCents === null || p.currency === '' ? 'missing' : 'same';
}

/** Why a deposit whose payment was refunded before it was credited is closed. */
export const REFUNDED_BEFORE_CREDIT = 'Refunded at the processor before it was credited';

export async function creditDepositPayment(
  ctx: CoreContext,
  payments: PaymentsProvider,
  log: FastifyBaseLogger,
  p: { depositId: string; /** The wallet charge that made it, when it was one. */ chargeId?: string | null; paymentId: string; amountCents: bigint | null; currency: string; settlesAt?: Date | null },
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
  // Taken, whatever becomes of the deposit below.
  await settleCharge(ctx, { depositId: dep.id, chargeId: p.chargeId, status: 'paid' });

  const amount = paidAmount(p, dep);
  if (amount === 'missing') {
    log.warn({ depositId: dep.id, paymentId: p.paymentId, amountCents: p.amountCents?.toString() ?? null, currency: p.currency }, 'a payment came without its amount or currency; not credited, the deposit watch asks for it again');
    return dep;
  }
  if (amount === 'different') {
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
  // have refunded the player meanwhile). Asked of Whop, not of the event, which is the payment as
  // it was when it was paid. Failing to ask, or an answer that doesn't add up, throws: asked again
  // on retry, and nothing is credited or closed on a guess.
  const before = claimed.status === 'pending' ? await refundsBeforeCredit(payments, claimed, p.paymentId) : { kind: 'none' as const };
  if (before.kind === 'full') {
    await failDeposit(ctx, dep.id, REFUNDED_BEFORE_CREDIT);
    await ctx.alerts.send({
      severity: 'critical',
      code: 'DEPOSIT_REFUNDED_BEFORE_CREDIT',
      message: `${payments.name} shows payment ${p.paymentId} refunded before deposit ${dep.id} was credited: not credited. If the refund was a mistake, credit it by hand.`,
      data: { depositId: dep.id, paymentId: p.paymentId, userId: dep.userId, amountCents: dep.amountCents.toString() },
    });
    // Only once it is closed for that: one another worker credited meanwhile keeps its payment, and
    // the refund's own event takes it back.
    const closed = (await read())!;
    if (closed.status === 'failed' && closed.failureReason === REFUNDED_BEFORE_CREDIT) await refundRestOfClosed(ctx, payments, log, closed, p.paymentId, before.refundedCents);
    return closed;
  }

  // Card money clears when the processor settles it (or after its fallback, when it doesn't say):
  // playable now, withdrawable then. A processor that can't pull money back has no clearing.
  const clearsAt = payments.clearingMs === undefined ? null : clearsAtFor(p.settlesAt ?? null, ctx.now(), payments.clearingMs);
  const closedMeanwhile = async (err: unknown) => {
    if (!isDomainError(err) || err.code !== 'INVALID_STATE') throw err;
    return (await read())!;
  };
  let settled: DepositRow;
  if (before.kind === 'partial') {
    // A partial refund is not a full refund: the rest of the payment is the player's. Credited and
    // taken back in one transaction, each refund under its own id, as when it follows the credit.
    const net = await settleDepositNetOfRefunds(ctx, PROCESSOR_ACTOR(payments.name), dep.id, { clearsAt, reason: `${payments.name} refund before the credit`, refunds: before.refunds }).catch(closedMeanwhile);
    settled = 'deposit' in net ? net.deposit : net;
    if ('reversals' in net && net.reversals.some((r) => !r.replayed)) {
      await ctx.alerts.send({
        severity: 'critical',
        code: 'DEPOSIT_PARTLY_REFUNDED_BEFORE_CREDIT',
        message: `${payments.name} shows ${formatUsd(before.chargeRefundedCents)} of payment ${p.paymentId} refunded before its ${formatUsd(dep.amountCents)} deposit was credited: the deposit is credited and ${before.chargeRefundedCents === before.refundedCents ? 'that refund' : `the refund's ${formatUsd(before.refundedCents)} before tax`} taken back off it, so the player has the ${formatUsd(dep.amountCents - before.refundedCents)} left. They are on a payments hold, as after any refund: \`ops user:release\` if it is fine.`,
        data: { depositId: dep.id, paymentId: p.paymentId, userId: dep.userId, amountCents: dep.amountCents.toString(), refundedCents: before.refundedCents.toString(), chargeRefundedCents: before.chargeRefundedCents.toString(), refundIds: before.refunds.map((r) => r.id) },
      });
    }
  } else {
    settled = await settleDeposit(ctx, dep.id, { clearsAt }).catch(closedMeanwhile);
  }
  // Closed because the processor had already refunded it: told once when it was closed, and never
  // refunded from here (if only part was refunded, ops choose: credit the rest or refund it).
  // What is refunded when all of the deposit was: the rest of the charge (tax on top), in case the
  // run that closed it stopped before refunding it, or that refund failed.
  if (settled.status === 'failed' && settled.failureReason === REFUNDED_BEFORE_CREDIT) {
    if (settled.providerRef === p.paymentId) await refundRestOfClosed(ctx, payments, log, settled, p.paymentId);
    return settled;
  }
  if (settled.status === 'failed') {
    const forDeleted = settled.failureReason === ACCOUNT_DELETED_REASON;
    await refundOrAlert(ctx, payments, log, {
      paymentId: p.paymentId,
      depositId: dep.id,
      code: forDeleted ? 'DEPOSIT_REFUND_FAILED' : 'DEPOSIT_SUCCEEDED_AFTER_FAILED',
      message: 'A payment succeeded for a deposit that will not be credited',
      // A deleted account's payment is refunded without a word; a refund that fails is not.
      quietIfRefunded: forDeleted,
    });
  }
  return settled;
}

/**
 * A payment refunded up to its deposit's amount, for a deposit that will not be credited: "in
 * full" is measured against the deposit (the price before tax), the charge can be more, and what is
 * left of it is the player's too. Whop is asked; anything left is refunded once (refundOrAlert), or
 * ops hear. Nothing when only part of the deposit's amount is refunded: ops choose then.
 * `refundedCents`: what the processor shows refunded, when the caller already knows.
 */
export async function refundRestOfClosed(ctx: CoreContext, payments: PaymentsProvider, log: FastifyBaseLogger, dep: Pick<DepositRow, 'id' | 'amountCents'>, paymentId: string, refundedCents?: Cents | null): Promise<void> {
  if (!payments.refundPayment) return;
  const refunded = refundedCents ?? (payments.paymentRefundedCents ? await payments.paymentRefundedCents(paymentId) : null);
  if (refunded === null || refunded < dep.amountCents) return;
  await refundOrAlert(ctx, payments, log, {
    paymentId,
    depositId: dep.id,
    code: 'DEPOSIT_REFUND_INCOMPLETE',
    message: `Payment ${paymentId} was refunded ${formatUsd(refunded)} and its ${formatUsd(dep.amountCents)} deposit ${dep.id} is not credited to it. The rest of the charge (tax on top) is the player's too`,
    quietIfRefunded: true,
  });
}

/**
 * What refunds and disputes of a payment take off its deposit: each is an amount of the whole
 * charge (tax on top), and takes the same part of the deposit, which is the price before tax
 * (depositShareOfCharge). The processor is asked for the charge once; failing to ask throws (the
 * webhook is retried, and the watch tries again). A payment it shows no total for is read as
 * having no tax on top, as refundPayment reads it: the amount is taken as it is.
 *
 * A dispute's amount can be in whole dollars: one less than a dollar under the charge is for the
 * whole charge, and takes the whole deposit (disputedChargeCents).
 */
export async function depositShares(payments: PaymentsProvider, dep: Pick<DepositRow, 'id' | 'amountCents'>, paymentId: string): Promise<DepositShares> {
  const charged = payments.paymentChargedCents ? await payments.paymentChargedCents(paymentId) : null;
  const taxed = charged !== null && charged > dep.amountCents;
  // No total shown, or none above the deposit: the charge is the deposit.
  const charge = taxed ? charged : dep.amountCents;
  const share = (amountCents: Cents, kind: 'refund' | 'dispute' = 'refund') => {
    const of = kind === 'dispute' ? disputedChargeCents(amountCents, charge) : amountCents;
    return taxed ? depositShareOfCharge(of, dep.amountCents, charged) : of;
  };
  return Object.assign(share, { taxed });
}
/** `taxed`: the charge had tax on top, so each amount is scaled to its share and rounded up. */
export type DepositShares = ((amountCents: Cents, kind?: 'refund' | 'dispute') => Cents) & { taxed: boolean };

/**
 * Each refund's part of the deposit is rounded up to the cent, so several refunds of one taxed
 * charge can ask for more than is left of the deposit: under a cent for each reversal before this
 * one, so six cents on the seventh refund. That is rounding, not money taken back twice, and up
 * to that much is not alerted as an overlap. Until 2026-12-28 it was five cents flat, and a
 * seventh partial refund could raise a false CHARGEBACK_OPENED. A charge with no tax on top is
 * not scaled, so it has none.
 */
export async function shareRoundingSlackCents(ctx: CoreContext, rev: DepositReversal, shares: DepositShares | null): Promise<Cents> {
  if (!shares?.taxed) return 0n;
  const earlier = (await depositReversalCount(ctx.db, rev.depositId)) - (rev.amountCents > 0n ? 1 : 0);
  return BigInt(Math.max(earlier, 0));
}

const PROCESSOR_ACTOR = (name: string) => ({ type: 'system', name }) as const;

export type RefundsBeforeCredit =
  | { kind: 'none' }
  /** Nothing of the deposit is left to credit. */
  | { kind: 'full'; refundedCents: Cents }
  /**
   * Some of it is left: each refund that went through, with its id and what it takes off the
   * deposit (its part of the price before tax). `refundedCents` is what they take in all;
   * `chargeRefundedCents` what the processor gave back, tax included.
   */
  | { kind: 'partial'; refundedCents: Cents; chargeRefundedCents: Cents; refunds: Array<{ id: string; amountCents: Cents }> };

/**
 * What the processor shows refunded of a payment that is about to be credited to `dep`. Partial
 * only when it is exact: every refund has an id and an amount and they add up to the refunded
 * total. Anything else throws, in words ops can act on, and nothing is credited.
 */
export async function refundsBeforeCredit(payments: PaymentsProvider, dep: Pick<DepositRow, 'id' | 'amountCents'>, paymentId: string): Promise<RefundsBeforeCredit> {
  if (!payments.paymentRefundedCents) return { kind: 'none' };
  const refundedCents = await payments.paymentRefundedCents(paymentId);
  if (refundedCents === null) throw new Error(`${payments.name} shows a refund on ${paymentId} without a readable amount: not credited until it does`);
  if (refundedCents === 0n) return { kind: 'none' };
  // The deposit is the price before tax, so a refund of the whole charge can be more than it. One
  // of at least the price closes the deposit and the rest of the charge goes back to the card.
  if (refundedCents >= dep.amountCents) return { kind: 'full', refundedCents };
  if (!payments.paymentRefunds) throw new Error(`${payments.name} shows ${formatUsd(refundedCents)} of ${paymentId} refunded and can't list its refunds: not credited`);
  const listed = await payments.paymentRefunds(paymentId);
  const refunds: Array<{ id: string; amountCents: Cents }> = [];
  for (const r of listed) {
    if (r.amountCents === null || r.amountCents <= 0n) throw new Error(`${payments.name} lists refund ${r.id} of ${paymentId} without an amount: not credited until it does`);
    refunds.push({ id: r.id, amountCents: r.amountCents });
  }
  const sum = refunds.reduce((a, r) => a + r.amountCents, 0n);
  if (new Set(refunds.map((r) => r.id)).size !== refunds.length || sum !== refundedCents) {
    throw new Error(`${payments.name} shows ${formatUsd(refundedCents)} of ${paymentId} refunded but lists refunds for ${formatUsd(sum)}: not credited until they agree`);
  }
  const share = await depositShares(payments, dep, paymentId);
  const shares = refunds.map((r) => ({ id: r.id, amountCents: share(r.amountCents) }));
  const taken = shares.reduce((a, r) => a + r.amountCents, 0n);
  return { kind: 'partial', refundedCents: taken > dep.amountCents ? dep.amountCents : taken, chargeRefundedCents: refundedCents, refunds: shares };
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
 * A second payment that was refunded, with ops still to be told. Nothing else brings that alert
 * back: the refund is recorded, so the payment is quiet from then on. The row is there from before
 * the send until it is delivered. Its told_at is the claim of whoever is sending; FREE when nobody is.
 */
const paidTwicePrefix = (provider: string) => `deposit_paid_twice_retry:${provider}:`;
const paidTwiceKey = (provider: string, p: { depositId: string; paymentId: string }) => `${paidTwicePrefix(provider)}${p.depositId}:${p.paymentId}`;
const FREE = new Date(0);
/** Owed alerts retried per tick. */
const OWED_PER_TICK = 10;

/** Send an owed alert claimed at `at`: forgotten once delivered, free for the next tick when not. Never throws. */
export async function sendOwed(ctx: CoreContext, log: FastifyBaseLogger, key: string, at: Date, alert: Alert): Promise<boolean> {
  const delivered = await sendAlertSafely(ctx.alerts, alert, (err) => log.error({ err, ...alert.data }, 'could not send an alert that is owed'));
  const settle = delivered
    ? forgetReminders(ctx.db, [key], at)
    : ctx.db.insert(schema.alertReminders).values({ key, toldAt: FREE }).onConflictDoUpdate({ target: schema.alertReminders.key, set: { toldAt: FREE }, setWhere: eq(schema.alertReminders.toldAt, at) });
  await settle.catch((err: unknown) => log.error({ err, ...alert.data }, 'could not update the alert still to tell'));
  return delivered;
}

/** Tell ops of refunded second payments whose alert never went out. Only tells: no payment is looked at or refunded again. */
export async function retryPaidTwiceAlerts(ctx: CoreContext, provider: string, log: FastifyBaseLogger): Promise<void> {
  const prefix = paidTwicePrefix(provider);
  const free = () => lte(schema.alertReminders.toldAt, new Date(ctx.now().getTime() - SENDING_MS));
  const owed = await ctx.db
    .select({ key: schema.alertReminders.key })
    .from(schema.alertReminders)
    .where(and(like(schema.alertReminders.key, `${prefix}%`), free()))
    .orderBy(asc(schema.alertReminders.toldAt), asc(schema.alertReminders.key))
    .limit(OWED_PER_TICK);
  for (const { key } of owed) {
    const at = ctx.now();
    // Claimed by updating, never inserting: one another tick just delivered is gone and stays gone.
    const claimed = await ctx.db.update(schema.alertReminders).set({ toldAt: at }).where(and(eq(schema.alertReminders.key, key), free())).returning({ key: schema.alertReminders.key });
    if (!claimed.length) continue;
    const [depositId, ...rest] = key.slice(prefix.length).split(':');
    const paymentId = rest.join(':');
    // The first failure ends it: an email outage must not hold the tick up once per alert.
    if (!(await sendOwed(ctx, log, key, at, { severity: 'critical', code: 'DEPOSIT_PAID_TWICE', message: 'A second payment arrived for one deposit; refunded', data: { depositId, paymentId, refunded: true } }))) return;
  }
}

/**
 * Refund a payment we won't credit, once: a payment already in deposit_refunds is not sent again
 * (a webhook retry), and every refund or void sent is recorded there with the processor's id.
 * Alerts unless `quietIfRefunded` and the refund went through. A refunded second payment's alert is
 * owed until delivered (retryPaidTwiceAlerts), whoever refunded it: the webhook, the watch or ops.
 */
export async function refundOrAlert(
  ctx: CoreContext,
  payments: PaymentsProvider,
  log: FastifyBaseLogger,
  p: { paymentId: string; depositId: string; code: string; message: string; quietIfRefunded: boolean },
): Promise<void> {
  let refunded = false;
  let repeat = false;
  /** When this run claimed the owed alert; null when another run is sending it. */
  let owedAt: Date | null = null;
  const owedKey = p.code === 'DEPOSIT_PAID_TWICE' && !p.quietIfRefunded ? paidTwiceKey(payments.name, p) : null;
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
      // Before the refund is recorded: from then on every retry is quiet, so a run that stops in between must leave the alert owed.
      if (owedKey) {
        const at = ctx.now();
        if (await reminderDue(ctx.db, owedKey, at, SENDING_MS, (err) => log.error({ err, paymentId: p.paymentId, depositId: p.depositId }, 'could not record the deposit-paid-twice alert as still to tell; sending it anyway'))) owedAt = at;
      }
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
  const alert: Alert = {
    severity: 'critical',
    code: p.code,
    message: `${p.message}; ${refunded ? 'refunded' : `REFUND FAILED: refund it in the ${payments.name} dashboard`}`,
    data: { depositId: p.depositId, paymentId: p.paymentId, refunded },
  };
  if (refunded && owedKey) {
    if (owedAt) await sendOwed(ctx, log, owedKey, owedAt, alert);
    return;
  }
  await ctx.alerts.send(alert);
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
