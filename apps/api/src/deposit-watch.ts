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
 *
 * A wallet charge that never got an answer and that Whop's list doesn't settle either is told to ops once.
 */
import type { FastifyBaseLogger } from 'fastify';
import { and, asc, eq, inArray, like, lte, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { formatUsd, reopenDeposit, writeAudit, type Actor, type Alert, type Cents, type CoreContext, type PaidPayment, type PaymentsProvider } from '@rip/core';
import { REFUNDED_BEFORE_CREDIT, creditDepositPayment, paidAmount, refundRestOfClosed, refundsBeforeCredit, retryPaidTwiceAlerts, sendOwed } from './deposit-credit';
import type { DeliverableAlertSink } from './providers';
import { ONCE_MS, SENDING_MS, forgetReminders, reminderDue, remindersDue, sendAlertSafely, sendReminderAlert } from './reminders';
import { recordedReason } from './provider-said';

/** How far back Whop's payments are checked each tick. */
const LOOKBACK_MS = 48 * 60 * 60_000;
/** The webhook's time to arrive first (Whop retries a failed delivery within minutes). */
export const WEBHOOK_GRACE_MS = 10 * 60_000;
/** A payment that still can't be credited is raised again this often. */
const AGAIN_MS = 6 * 60 * 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Which missed payments were acted on, kept in Postgres (reminders.ts): a restart neither repeats nor forgets them. */
const missedKey = (paymentId: string) => `deposit_missed:${paymentId}`;
/** A wallet charge open this long won't settle by itself: its webhook and this watch have both had their time. */
export const CHARGE_STUCK_MS = 30 * 60_000;
/** Told together, this many a tick (oldest first), so an outage is a few emails and not one a player. */
const STUCK_PER_TICK = 20;
const STUCK_PREFIX = 'charge_stuck:';
/** A credit that threw is tried again next tick; ops hear of it this often, not every tick. */
const failedKey = (paymentId: string) => `deposit_credit_failed:${paymentId}`;

/** Credited here with ops still to be told: once credited nothing else brings that alert back, so it is kept until delivered. */
const CREDITED_PREFIX = 'deposit_credited_untold:';
const creditedKey = (paymentId: string) => CREDITED_PREFIX + paymentId;

/** A refunded payment the watch has looked at: again in six hours, not every tick. */
const refundedKey = (paymentId: string) => `deposit_refunded_away:${paymentId}`;

/**
 * Given back in full (the deposit is the price before tax, so a refund of the whole charge is at
 * least it): nothing is left to credit. One refunded in part still has money the player paid.
 */
const refundedInFull = (p: PaidPayment) => p.refundedCents !== null && p.amountCents !== null && p.refundedCents > 0n && p.refundedCents >= p.amountCents;

export interface DepositWatchResult {
  /** Payments the processor took for a deposit in the window (not refunded in full). */
  seen: number;
  /** Paid too recently to judge: the webhook may still be on its way. */
  waiting: number;
  /** Their deposit is credited: the normal case. */
  alreadyCredited: number;
  /** For a deposit this database never made (another environment's). */
  unknown: number;
  /** Credited by this run. */
  credited: number;
  /** Paid, not credited, and not creditable here: ops must look. */
  unresolved: number;
  /** The payments this run found paid and not credited (credited or not). */
  missed: string[];
}

/**
 * Payments refunded up to the deposit's amount ("in full" by the deposit, which is the price
 * before tax: the charge can be more) whose paid webhook may never have come. What the webhook
 * would do is done here:
 *  - deposit still open: closed and ops told, through the webhook's own path;
 *  - deposit closed, or credited by another payment: what is left of the charge is refunded.
 * A deposit this payment credited is the reversal watch's. Each payment is looked at every six
 * hours (a wrong-amount payment already refunded must not alert every tick), sooner after a throw.
 */
async function settleRefundedAway(ctx: CoreContext, payments: PaymentsProvider, log: FastifyBaseLogger, refundedAway: PaidPayment[], paidFor: Set<string>): Promise<void> {
  if (refundedAway.length === 0) return;
  const deposits = await ctx.db
    .select({ id: schema.deposits.id, status: schema.deposits.status, amountCents: schema.deposits.amountCents, userId: schema.deposits.userId, providerRef: schema.deposits.providerRef })
    .from(schema.deposits)
    .where(inArray(schema.deposits.id, [...new Set(refundedAway.map((p) => p.depositId!))]));
  const byId = new Map(deposits.map((d) => [d.id, d]));
  for (const p of refundedAway) {
    const dep = byId.get(p.depositId!);
    if (!dep || (dep.status === 'succeeded' && dep.providerRef === p.paymentId)) continue;
    // An open deposit another payment still stands for: that one credits it, and this one is settled after.
    if (dep.status === 'pending' && paidFor.has(dep.id)) continue;
    const askedAt = ctx.now();
    if (!(await reminderDue(ctx.db, refundedKey(p.paymentId), askedAt, AGAIN_MS, (err) => log.error({ err, paymentId: p.paymentId }, 'could not read the refunded-payment reminder; acting on it anyway')))) continue;
    try {
      if (dep.status === 'pending') await creditDepositPayment(ctx, payments, log, { depositId: dep.id, chargeId: p.chargeId, paymentId: p.paymentId, amountCents: p.amountCents, currency: p.currency, settlesAt: p.settlesAt ?? null });
      else await refundRestOfClosed(ctx, payments, log, dep, p.paymentId, p.refundedCents);
      await forgetReminders(ctx.db, [failedKey(p.paymentId)]).catch(() => undefined);
    } catch (err) {
      // Tried again next tick; ops hear now and every six hours while it keeps failing.
      log.error({ err, depositId: dep.id, paymentId: p.paymentId }, 'could not settle a payment that was refunded');
      await forgetReminders(ctx.db, [refundedKey(p.paymentId)], askedAt).catch(() => undefined);
      const failedAt = ctx.now();
      if (!(await reminderDue(ctx.db, failedKey(p.paymentId), failedAt, AGAIN_MS, (e) => log.error({ err: e, paymentId: p.paymentId }, 'could not read the reminder')))) continue;
      await sendReminderAlert(
        ctx.db,
        ctx.alerts,
        [failedKey(p.paymentId)],
        failedAt,
        {
          severity: 'critical',
          code: 'DEPOSIT_PAID_NOT_CREDITED',
          message: `${payments.name} shows payment ${p.paymentId} refunded${p.refundedCents === null ? '' : ` (${formatUsd(p.refundedCents)})`} and its ${formatUsd(dep.amountCents)} deposit is ${dep.status === 'pending' ? 'still open' : 'not credited to it'}: looking at it failed (${err instanceof Error ? err.message : String(err)}). Nothing is credited. It is tried again; check the payment in the ${payments.name} dashboard.`,
          data: { depositId: dep.id, paymentId: p.paymentId, userId: dep.userId, depositCents: dep.amountCents.toString(), refundedCents: p.refundedCents?.toString() ?? null },
        },
        (alertErr) => log.error({ err: alertErr, depositId: dep.id, paymentId: p.paymentId }, 'could not send deposit-not-credited alert'),
      );
    }
  }
}

/** Wallet charges still open after half an hour, on deposits nobody has paid: ops hear of each once. */
async function tellStuckCharges(ctx: CoreContext, provider: string, log: FastifyBaseLogger): Promise<void> {
  const { depositCharges: c, deposits: d, alertReminders: r } = schema;
  const now = ctx.now();
  const stuck = await ctx.db
    .select({ chargeId: c.id, depositId: c.depositId, createdAt: c.createdAt })
    .from(c)
    .innerJoin(d, eq(d.id, c.depositId))
    .where(
      and(
        inArray(c.status, ['in_flight', 'unknown']),
        lte(c.createdAt, new Date(now.getTime() - CHARGE_STUCK_MS)),
        eq(d.status, 'pending'),
        eq(d.provider, provider),
        sql`NOT EXISTS (SELECT 1 FROM ${r} WHERE ${r.key} = ${STUCK_PREFIX}::text || ${c.id}::text)`,
      ),
    )
    .orderBy(asc(c.createdAt))
    .limit(STUCK_PER_TICK);
  const keys = await remindersDue(ctx.db, stuck.map((s) => STUCK_PREFIX + s.chargeId), now, ONCE_MS, (err) => log.error({ err }, 'could not read the stuck-charge reminders; telling anyway'));
  const charges = stuck
    .filter((s) => keys.includes(STUCK_PREFIX + s.chargeId))
    .map((s) => ({ depositId: s.depositId, chargeId: s.chargeId, minutes: Math.floor((now.getTime() - s.createdAt.getTime()) / 60_000) }));
  if (!charges.length) return;
  await sendReminderAlert(
    ctx.db,
    ctx.alerts,
    keys,
    now,
    {
      severity: 'warning',
      code: 'DEPOSIT_CHARGE_UNSETTLED',
      message: `Apple Pay or Google Pay charges with no answer from ${provider} yet: ${charges.map((s) => `deposit ${s.depositId}, charge ${s.chargeId}, ${s.minutes} minutes old`).join('; ')}. Look each deposit up in the ${provider} dashboard (its id is in the payment's metadata). Paid in the last 48 hours: \`ops deposit:check\`. Older: \`ops deposit:credit <pay_…>\`. No payment, or a failed one: nothing was taken, nothing to do. Each is told once.`,
      data: { charges },
    },
    (err) => log.error({ err }, 'could not send the stuck-charge alert'),
  );
}

/** `dryRun`: look and report only; nothing is credited and nobody is alerted (`ops deposit:check --dry-run`). */
export async function creditMissedDeposits(ctx: CoreContext, payments: PaymentsProvider, log: FastifyBaseLogger, opts: { dryRun?: boolean } = {}): Promise<DepositWatchResult> {
  try {
    return await checkPaidDeposits(ctx, payments, log, opts);
  } finally {
    // After the money, and whether or not the processor answered: the payment may be off its list by now.
    if (!opts.dryRun) {
      await retryPaidTwiceAlerts(ctx, payments.name, log).catch((err: unknown) => log.error({ err }, 'could not retry the deposit-paid-twice alerts'));
      await tellStuckCharges(ctx, payments.name, log).catch((err: unknown) => log.error({ err }, 'could not look for stuck wallet charges'));
    }
  }
}

async function checkPaidDeposits(ctx: CoreContext, payments: PaymentsProvider, log: FastifyBaseLogger, opts: { dryRun?: boolean }): Promise<DepositWatchResult> {
  const result: DepositWatchResult = { seen: 0, waiting: 0, alreadyCredited: 0, unknown: 0, credited: 0, unresolved: 0, missed: [] };
  if (!payments.paidPayments) return result;
  const now = ctx.now().getTime();

  const named = (await payments.paidPayments(new Date(now - LOOKBACK_MS))).filter((p) => p.depositId && UUID_RE.test(p.depositId));
  const forDeposits = named.filter((p) => !refundedInFull(p));
  result.seen = forDeposits.length;
  const paidFor = new Set(forDeposits.map((p) => p.depositId!));
  if (!opts.dryRun) await settleRefundedAway(ctx, payments, log, named.filter((p) => refundedInFull(p) && now - p.paidAt.getTime() >= WEBHOOK_GRACE_MS), paidFor);
  const paid = forDeposits.filter((p) => now - p.paidAt.getTime() >= WEBHOOK_GRACE_MS);
  result.waiting = forDeposits.length - paid.length;
  if (paid.length === 0) return result;
  const deposits = await ctx.db
    .select({ id: schema.deposits.id, status: schema.deposits.status, amountCents: schema.deposits.amountCents, userId: schema.deposits.userId, failureReason: schema.deposits.failureReason, providerRef: schema.deposits.providerRef })
    .from(schema.deposits)
    .where(inArray(schema.deposits.id, [...new Set(paid.map((p) => p.depositId!))]));
  const byId = new Map(deposits.map((d) => [d.id, d]));
  const r = schema.alertReminders;
  const free = () => lte(r.toldAt, new Date(ctx.now().getTime() - SENDING_MS));
  // Payments credited by an earlier tick whose alert never went out: almost always none.
  const untold = opts.dryRun
    ? new Set<string>()
    : new Set(
        await ctx.db.select({ key: r.key }).from(r).where(and(like(r.key, `${CREDITED_PREFIX}%`), free())).then(
          (rows) => rows.map((x) => x.key),
          (err: unknown) => (log.error({ err }, 'could not read the credited-deposit alerts still to tell'), []),
        ),
      );
  const creditedAlert = (p: PaidPayment, dep: (typeof deposits)[number]): Alert => ({
    severity: 'critical',
    code: 'DEPOSIT_CREDITED_WITHOUT_WEBHOOK',
    message: `A ${formatUsd(dep.amountCents)} deposit was paid ${minutesSince(p)} minutes ago and ${payments.name}'s webhook never credited it. It is credited now (from ${payments.name}'s own payment list), so the player has the money, but the webhook is not arriving: check its deliveries and signing key in the ${payments.name} dashboard.`,
    data: dataOf(p, dep),
  });
  const minutesSince = (p: PaidPayment) => Math.round((now - p.paidAt.getTime()) / 60_000);
  const dataOf = (p: PaidPayment, dep: (typeof deposits)[number]) => ({ depositId: dep.id, paymentId: p.paymentId, userId: dep.userId, depositCents: dep.amountCents.toString(), paidCents: p.amountCents?.toString() ?? null, paidAt: p.paidAt.toISOString() });

  for (const p of paid) {
    const dep = byId.get(p.depositId!);
    if (!dep) {
      result.unknown++;
      continue;
    }
    if (dep.status === 'succeeded' && dep.providerRef === p.paymentId) {
      result.alreadyCredited++;
      if (untold.has(creditedKey(p.paymentId))) {
        const at = ctx.now();
        // Claimed by updating, so two ticks at once tell it once. After one failure the rest wait for the next tick.
        const claimed = await ctx.db.update(r).set({ toldAt: at }).where(and(eq(r.key, creditedKey(p.paymentId)), free())).returning({ key: r.key }).catch((err: unknown) => {
          log.error({ err, paymentId: p.paymentId }, 'could not claim the credited-deposit alert still to tell; the next tick tries again');
          return [];
        });
        if (claimed.length && !(await sendOwed(ctx, log, creditedKey(p.paymentId), at, creditedAlert(p, dep)))) untold.clear();
      }
      continue;
    }
    result.missed.push(p.paymentId);
    if (opts.dryRun) {
      result.unresolved++;
      continue;
    }
    const askedAt = ctx.now();
    if (!(await reminderDue(ctx.db, missedKey(p.paymentId), askedAt, AGAIN_MS, (err) => log.error({ err, paymentId: p.paymentId }, 'could not read the missed-payment reminder; acting on it anyway')))) {
      result.unresolved++;
      continue;
    }
    const data = dataOf(p, dep);
    const minutes = minutesSince(p);

    if (dep.status === 'pending') {
      let credited = false;
      let threw = false;
      const wrongAmount = paidAmount(p, dep) === 'different';
      const noAmount = paidAmount(p, dep) === 'missing';
      let why = wrongAmount
        ? "the amount or currency isn't the deposit's, so it never will be"
        : noAmount
          ? `${payments.name} gave no ${p.amountCents === null ? 'amount' : 'currency'} for it yet`
          : 'it could not be credited (see the alert before this one, if any)';
      try {
        if (!noAmount) credited = (await creditDepositPayment(ctx, payments, log, { depositId: dep.id, chargeId: p.chargeId, paymentId: p.paymentId, amountCents: p.amountCents, currency: p.currency, settlesAt: p.settlesAt ?? null }))?.status === 'succeeded';
      } catch (err) {
        threw = true;
        why = `crediting it failed (${err instanceof Error ? err.message : String(err)})`;
        log.error({ err, depositId: dep.id, paymentId: p.paymentId }, 'could not credit a paid deposit the webhook missed');
      }
      if (credited) {
        await forgetReminders(ctx.db, [failedKey(p.paymentId)]).catch(() => undefined);
        result.credited++;
        const at = ctx.now();
        await reminderDue(ctx.db, creditedKey(p.paymentId), at, SENDING_MS, (err) => log.error({ err, paymentId: p.paymentId }, 'could not record the credited-deposit alert as still to tell; sending it anyway'));
        await sendOwed(ctx, log, creditedKey(p.paymentId), at, creditedAlert(p, dep));
        continue;
      }
      result.unresolved++;
      let alertReminderKey = missedKey(p.paymentId);
      let alertReminderAt = askedAt;
      if (threw || noAmount) {
        // Whop didn't answer, gave no amount, or its refunds don't add up yet: the next tick tries again (as the
        // reversal watch does), and ops hear now and every six hours while it keeps failing.
        await forgetReminders(ctx.db, [missedKey(p.paymentId)], askedAt).catch(() => undefined);
        alertReminderKey = failedKey(p.paymentId);
        alertReminderAt = ctx.now();
        if (!(await reminderDue(ctx.db, alertReminderKey, alertReminderAt, AGAIN_MS, (err) => log.error({ err, paymentId: p.paymentId }, 'could not read the reminder')))) continue;
      }
      await sendReminderAlert(
        ctx.db,
        ctx.alerts,
        [alertReminderKey],
        alertReminderAt,
        {
          severity: 'critical',
          code: 'DEPOSIT_PAID_NOT_CREDITED',
          message: `A player paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${minutes} minutes ago for a ${formatUsd(dep.amountCents)} deposit that is still not credited: ${why}. ${
            wrongAmount
              ? `Refund it in the ${payments.name} dashboard (payment ${p.paymentId}) and tell the player`
              : `${noAmount ? 'It is checked again every 5 minutes. ' : threw ? 'It is tried again every 5 minutes. ' : ''}\`ops deposit:credit ${p.paymentId}\` credits it now or says why not; if it can't, refund it in the ${payments.name} dashboard`
          }.`,
          data,
        },
        (alertErr) => log.error({ err: alertErr, depositId: dep.id, paymentId: p.paymentId }, 'could not send deposit-not-credited alert'),
      );
      continue;
    }

    if (dep.status === 'succeeded') {
      // Credited with another payment, and this one still stands: the player paid twice for one
      // deposit and its webhook never came (it would have refunded it). The same path refunds it now
      // and tells ops (DEPOSIT_PAID_TWICE). Before 2026-12-13 this counted as "already credited".
      result.unresolved++;
      if (paidAmount(p, dep) === 'missing') {
        // Refunded by the path below once its amount is there: asked again next tick, told every six hours.
        await forgetReminders(ctx.db, [missedKey(p.paymentId)], askedAt).catch(() => undefined);
        const at = ctx.now();
        if (!(await reminderDue(ctx.db, failedKey(p.paymentId), at, AGAIN_MS, (err) => log.error({ err, paymentId: p.paymentId }, 'could not read the reminder')))) continue;
        await sendReminderAlert(
          ctx.db,
          ctx.alerts,
          [failedKey(p.paymentId)],
          at,
          {
            severity: 'critical',
            code: 'DEPOSIT_PAID_TWICE',
            message: `A player paid twice for one ${formatUsd(dep.amountCents)} deposit (${payments.name} payment ${p.paymentId}, ${minutes} minutes ago), and ${payments.name} gave no ${p.amountCents === null ? 'amount' : 'currency'} for the second yet. It is checked again every 5 minutes and refunded once that is there. If this alert comes again, look at the payment in the ${payments.name} dashboard.`,
            data,
          },
          (alertErr) => log.error({ err: alertErr, depositId: dep.id, paymentId: p.paymentId }, 'could not send deposit-paid-twice alert'),
        );
        continue;
      }
      let alertFailed = false;
      const sendDelivered = async (alert: Alert) => {
        const ok = await sendAlertSafely(ctx.alerts, alert, (alertErr) => log.error({ err: alertErr, depositId: dep.id, paymentId: p.paymentId }, 'could not send deposit-paid-twice alert'));
        // Once refunded, the alert is owed on its own (retryPaidTwiceAlerts): the payment needs no second look.
        if (!ok && alert.data?.refunded !== true) alertFailed = true;
        return ok;
      };
      const alerts: DeliverableAlertSink = { sendDelivered, send: async (alert) => void (await sendDelivered(alert)) };
      const trackedCtx: CoreContext = { ...ctx, alerts };
      await creditDepositPayment(trackedCtx, payments, log, { depositId: dep.id, chargeId: p.chargeId, paymentId: p.paymentId, amountCents: p.amountCents, currency: p.currency, settlesAt: p.settlesAt ?? null }).catch(async (err: unknown) => {
        log.error({ err, depositId: dep.id, paymentId: p.paymentId }, 'could not refund a second payment for a credited deposit');
        await sendReminderAlert(
          ctx.db,
          ctx.alerts,
          [missedKey(p.paymentId)],
          askedAt,
          {
            severity: 'critical',
            code: 'DEPOSIT_PAID_TWICE',
            message: `A player paid twice for one ${formatUsd(dep.amountCents)} deposit (${payments.name} payment ${p.paymentId}, ${minutes} minutes ago) and refunding the second failed: ${err instanceof Error ? err.message : String(err)}. Refund it in the ${payments.name} dashboard.`,
            data,
          },
          (alertErr) => log.error({ err: alertErr, depositId: dep.id, paymentId: p.paymentId }, 'could not send deposit-paid-twice alert'),
        );
      });
      if (alertFailed) await forgetReminders(ctx.db, [missedKey(p.paymentId)], askedAt).catch(() => undefined);
      continue;
    }

    // Closed (expired, the account deleted, a failed try) with a payment that still stands.
    result.unresolved++;
    await sendReminderAlert(
      ctx.db,
      ctx.alerts,
      [missedKey(p.paymentId)],
      askedAt,
      {
        severity: 'critical',
        code: 'DEPOSIT_PAID_NOT_CREDITED',
        message: p.refunded && dep.failureReason === REFUNDED_BEFORE_CREDIT && dep.providerRef === p.paymentId
          ? `A player paid ${formatUsd(dep.amountCents)} ${minutes} minutes ago for a deposit that was closed as refunded, but ${payments.name} shows only ${p.refundedCents === null ? 'part' : formatUsd(p.refundedCents)} of the payment refunded: the rest is theirs and is not credited. Run \`ops deposit:credit ${p.paymentId}\` to credit what is left, or refund the rest in the ${payments.name} dashboard.`
          : p.refunded
            ? `A player paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${minutes} minutes ago for a deposit that was closed${dep.failureReason ? ` (${recordedReason(dep.failureReason)})` : ''}, and only ${p.refundedCents === null ? 'part' : formatUsd(p.refundedCents)} of the payment has been refunded. Refund the rest of the charge, tax included, in the ${payments.name} dashboard (payment ${p.paymentId}), or credit the player by hand.`
            : `A player paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${minutes} minutes ago for a deposit that was closed${dep.failureReason ? ` (${recordedReason(dep.failureReason)})` : ''}, and the payment has not been refunded. Refund it in the ${payments.name} dashboard (payment ${p.paymentId}), or credit the player by hand.`,
        data,
      },
      (alertErr) => log.error({ err: alertErr, depositId: dep.id, paymentId: p.paymentId }, 'could not send closed-deposit alert'),
    );
  }
  return result;
}

/**
 * ops deposit:credit <payment id>: one payment the processor took, credited by hand whatever its
 * age (the watch above looks back 48 hours). Through the same creditDepositPayment as the webhook
 * and the watch (same amount check, credited once however often it runs). A deposit closed
 * uncredited (expired, a failed try, or closed as refunded when only part was) is opened again
 * first, unless the account was deleted or we refunded that payment ourselves. A payment refunded
 * in part is credited what is left of it. Throws, in words, whenever it won't credit.
 */
export async function creditPaymentByHand(
  ctx: CoreContext,
  payments: PaymentsProvider,
  log: FastifyBaseLogger,
  actor: Actor,
  paymentId: string,
): Promise<{ outcome: 'credited' | 'already'; depositId: string; userId: string; amountCents: Cents; /** What refunds before the credit took back off it (their part of the price before tax): the balance got the rest. */ refundedCents: Cents }> {
  if (!payments.paidPayment) throw new Error(`${payments.name} can't look up one payment`);
  const p = await payments.paidPayment(paymentId);
  if (!p) throw new Error(`${payments.name} doesn't show ${paymentId} as paid on our account: nothing to credit`);
  if (!p.depositId || !UUID_RE.test(p.depositId)) throw new Error(`${paymentId} names no deposit of ours: refund it in ${payments.name} instead`);
  const [dep] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, p.depositId));
  if (!dep) throw new Error(`${paymentId} is for deposit ${p.depositId}, which is not in this database`);
  const done = { depositId: dep.id, userId: dep.userId, amountCents: dep.amountCents, refundedCents: 0n };
  if (dep.status === 'succeeded') {
    if (dep.providerRef === paymentId) return { outcome: 'already', ...done };
    throw new Error(`Deposit ${dep.id} was credited with another payment (${dep.providerRef}): ${paymentId} is a second payment for it. Refund it in ${payments.name}.`);
  }
  const amount = paidAmount(p, dep);
  if (amount === 'missing') throw new Error(`${payments.name} gives no ${p.amountCents === null ? 'amount' : 'currency'} for ${paymentId} yet: not credited. Run this again in a few minutes, and look at the payment in ${payments.name} if it stays that way.`);
  // Checked before a closed deposit is opened again: a wrong amount is never credited, and opening it would be for nothing.
  if (amount === 'different') {
    throw new Error(`${paymentId} paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${p.currency} for a ${formatUsd(dep.amountCents)} deposit: not credited. Refund it in ${payments.name}.`);
  }
  // Refunded in full: nothing to credit. In part: what is left is credited (creditDepositPayment
  // takes each refund back off the deposit). Unclear: throws, before a closed deposit is opened.
  const before = await refundsBeforeCredit(payments, dep, paymentId);
  if (before.kind === 'full') throw new Error(`${payments.name} shows ${paymentId} refunded in full (${formatUsd(before.refundedCents)}): not credited`);
  if (dep.status === 'failed') {
    const [ours] = await ctx.db
      .select({ id: schema.depositRefunds.id })
      .from(schema.depositRefunds)
      .where(and(eq(schema.depositRefunds.provider, payments.name), eq(schema.depositRefunds.paymentRef, paymentId)))
      .limit(1);
    if (ours) throw new Error(`We already refunded ${paymentId} (deposit ${dep.id} was closed${dep.failureReason ? `: ${recordedReason(dep.failureReason)}` : ''}): not credited`);
    await reopenDeposit(ctx, actor, dep.id, paymentId, `ops deposit:credit ${paymentId}`);
  }
  const settled = await creditDepositPayment(ctx, payments, log, { depositId: dep.id, chargeId: p.chargeId, paymentId, amountCents: p.amountCents, currency: p.currency, settlesAt: p.settlesAt ?? null });
  if (settled?.status !== 'succeeded' || settled.providerRef !== paymentId) {
    throw new Error(`Not credited: deposit ${dep.id} is ${settled?.status ?? 'missing'}${settled?.failureReason ? ` (${recordedReason(settled.failureReason)})` : ''}. See the alert emails.`);
  }
  await writeAudit(ctx.db, { actor, action: 'deposit.credited_by_hand', entityType: 'deposit', entityId: dep.id, after: { paymentId } });
  return { outcome: 'credited', ...done, refundedCents: before.kind === 'partial' ? before.refundedCents : 0n };
}
