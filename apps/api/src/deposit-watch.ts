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
import { and, asc, eq, inArray, like, lte } from 'drizzle-orm';
import { schema } from '@rip/db';
import { formatUsd, reopenDeposit, writeAudit, type Actor, type Alert, type Cents, type CoreContext, type PaidPayment, type PaymentsProvider } from '@rip/core';
import { REFUNDED_BEFORE_CREDIT, creditDepositPayment, refundRestOfClosed, refundsBeforeCredit } from './deposit-credit';
import { forgetReminders, reminderDue, SENDING_MS, sendAlertSafely, sendReminderAlert } from './reminders';

/** How far back Whop's payments are checked each tick. */
const LOOKBACK_MS = 48 * 60 * 60_000;
/** The webhook's time to arrive first (Whop retries a failed delivery within minutes). */
export const WEBHOOK_GRACE_MS = 10 * 60_000;
/** A payment that still can't be credited is raised again this often. */
const AGAIN_MS = 6 * 60 * 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Which missed payments were acted on, kept in Postgres (reminders.ts): a restart neither repeats nor forgets them. */
const missedKey = (paymentId: string) => `deposit_missed:${paymentId}`;
/** A credit that threw is tried again next tick; ops hear of it this often, not every tick. */
const failedKey = (paymentId: string) => `deposit_credit_failed:${paymentId}`;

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
      if (dep.status === 'pending') await creditDepositPayment(ctx, payments, log, { depositId: dep.id, paymentId: p.paymentId, amountCents: p.amountCents, currency: p.currency, settlesAt: p.settlesAt ?? null });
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

/**
 * A second payment that was refunded, with ops still to be told. Nothing else brings that alert
 * back: the refund is recorded, so the payment is quiet from then on. The row is there from before
 * the send until it is delivered. Its told_at is the claim of whoever is sending; FREE when nobody is.
 */
const paidTwicePrefix = (provider: string) => `deposit_paid_twice_retry:${provider}:`;
const FREE = new Date(0);
/** Owed alerts retried per tick. */
const OWED_PER_TICK = 10;

/** Send an owed alert claimed at `at`: forgotten once delivered, free for the next tick when not. Never throws. */
async function sendOwed(ctx: CoreContext, log: FastifyBaseLogger, key: string, at: Date, alert: Alert): Promise<boolean> {
  const delivered = await sendAlertSafely(ctx.alerts, alert, (err) => log.error({ err, ...alert.data }, 'could not send deposit-paid-twice alert'));
  const settle = delivered
    ? forgetReminders(ctx.db, [key], at)
    : ctx.db.insert(schema.alertReminders).values({ key, toldAt: FREE }).onConflictDoUpdate({ target: schema.alertReminders.key, set: { toldAt: FREE }, setWhere: eq(schema.alertReminders.toldAt, at) });
  await settle.catch((err: unknown) => log.error({ err, ...alert.data }, 'could not update the deposit-paid-twice alert still to tell'));
  return delivered;
}

/** Tell ops of refunded second payments whose alert never went out. Only tells: no payment is looked at or refunded again. */
async function retryPaidTwiceAlerts(ctx: CoreContext, provider: string, log: FastifyBaseLogger): Promise<void> {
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

/** `dryRun`: look and report only; nothing is credited and nobody is alerted (`ops deposit:check --dry-run`). */
export async function creditMissedDeposits(ctx: CoreContext, payments: PaymentsProvider, log: FastifyBaseLogger, opts: { dryRun?: boolean } = {}): Promise<DepositWatchResult> {
  try {
    return await checkPaidDeposits(ctx, payments, log, opts);
  } finally {
    // After the money, and whether or not the processor answered: the payment may be off its list by now.
    if (!opts.dryRun) await retryPaidTwiceAlerts(ctx, payments.name, log).catch((err: unknown) => log.error({ err }, 'could not retry the deposit-paid-twice alerts'));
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

  for (const p of paid) {
    const dep = byId.get(p.depositId!);
    if (!dep) {
      result.unknown++;
      continue;
    }
    if (dep.status === 'succeeded' && dep.providerRef === p.paymentId) {
      result.alreadyCredited++;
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
    const data = { depositId: dep.id, paymentId: p.paymentId, userId: dep.userId, depositCents: dep.amountCents.toString(), paidCents: p.amountCents?.toString() ?? null, paidAt: p.paidAt.toISOString() };
    const minutes = Math.round((now - p.paidAt.getTime()) / 60_000);

    if (dep.status === 'pending') {
      let credited = false;
      let threw = false;
      let why = 'it could not be credited (see the alert before this one, if any)';
      try {
        credited = (await creditDepositPayment(ctx, payments, log, { depositId: dep.id, paymentId: p.paymentId, amountCents: p.amountCents, currency: p.currency, settlesAt: p.settlesAt ?? null }))?.status === 'succeeded';
      } catch (err) {
        threw = true;
        why = `crediting it failed (${err instanceof Error ? err.message : String(err)})`;
        log.error({ err, depositId: dep.id, paymentId: p.paymentId }, 'could not credit a paid deposit the webhook missed');
      }
      if (credited) {
        await forgetReminders(ctx.db, [failedKey(p.paymentId)]).catch(() => undefined);
        result.credited++;
        await sendAlertSafely(
          ctx.alerts,
          {
            severity: 'critical',
            code: 'DEPOSIT_CREDITED_WITHOUT_WEBHOOK',
            message: `A ${formatUsd(dep.amountCents)} deposit was paid ${minutes} minutes ago and ${payments.name}'s webhook never credited it. It is credited now (from ${payments.name}'s own payment list), so the player has the money, but the webhook is not arriving: check its deliveries and signing key in the ${payments.name} dashboard.`,
            data,
          },
          (alertErr) => log.error({ err: alertErr, depositId: dep.id, paymentId: p.paymentId }, 'could not send missed-deposit credited alert'),
        );
        continue;
      }
      result.unresolved++;
      let alertReminderKey = missedKey(p.paymentId);
      let alertReminderAt = askedAt;
      if (threw) {
        // Whop didn't answer, or its refunds don't add up yet: the next tick tries again (as the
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
          message: `A player paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${minutes} minutes ago for a ${formatUsd(dep.amountCents)} deposit that is still not credited: ${why}. Credit or refund it by hand (${payments.name} payment ${p.paymentId}).`,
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
      let alertFailed = false;
      const trackedCtx: CoreContext = {
        ...ctx,
        alerts: {
          send: async (alert) => {
            if (alert.code === 'DEPOSIT_PAID_TWICE' && alert.data?.refunded === true) {
              const key = `${paidTwicePrefix(payments.name)}${dep.id}:${p.paymentId}`;
              const at = ctx.now();
              if (await reminderDue(ctx.db, key, at, SENDING_MS, (err) => log.error({ err, depositId: dep.id, paymentId: p.paymentId }, 'could not record the deposit-paid-twice alert as still to tell; sending it anyway'))) await sendOwed(ctx, log, key, at, alert);
              return;
            }
            const ok = await sendAlertSafely(ctx.alerts, alert, (alertErr) => log.error({ err: alertErr, depositId: dep.id, paymentId: p.paymentId }, 'could not send deposit-paid-twice alert'));
            if (!ok) alertFailed = true;
          },
        },
      };
      await creditDepositPayment(trackedCtx, payments, log, { depositId: dep.id, paymentId: p.paymentId, amountCents: p.amountCents, currency: p.currency, settlesAt: p.settlesAt ?? null }).catch(async (err: unknown) => {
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
            ? `A player paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${minutes} minutes ago for a deposit that was closed${dep.failureReason ? ` (${dep.failureReason})` : ''}, and only ${p.refundedCents === null ? 'part' : formatUsd(p.refundedCents)} of the payment has been refunded. Refund the rest of the charge, tax included, in the ${payments.name} dashboard (payment ${p.paymentId}), or credit the player by hand.`
            : `A player paid ${p.amountCents === null ? 'an unknown amount' : formatUsd(p.amountCents)} ${minutes} minutes ago for a deposit that was closed${dep.failureReason ? ` (${dep.failureReason})` : ''}, and the payment has not been refunded. Refund it in the ${payments.name} dashboard (payment ${p.paymentId}), or credit the player by hand.`,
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
): Promise<{ outcome: 'credited' | 'already'; depositId: string; userId: string; amountCents: Cents; /** Refunded before the credit and taken back off it: the balance got the rest. */ refundedCents: Cents }> {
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
  // Checked before a closed deposit is opened again: a wrong amount is never credited, and opening it would be for nothing.
  if (p.currency.toUpperCase() !== 'USD' || p.amountCents !== dep.amountCents) {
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
    if (ours) throw new Error(`We already refunded ${paymentId} (deposit ${dep.id} was closed${dep.failureReason ? `: ${dep.failureReason}` : ''}): not credited`);
    await reopenDeposit(ctx, actor, dep.id, paymentId, `ops deposit:credit ${paymentId}`);
  }
  const settled = await creditDepositPayment(ctx, payments, log, { depositId: dep.id, paymentId, amountCents: p.amountCents, currency: p.currency, settlesAt: p.settlesAt ?? null });
  if (settled?.status !== 'succeeded' || settled.providerRef !== paymentId) {
    throw new Error(`Not credited: deposit ${dep.id} is ${settled?.status ?? 'missing'}${settled?.failureReason ? ` (${settled.failureReason})` : ''}. See the alert emails.`);
  }
  await writeAudit(ctx.db, { actor, action: 'deposit.credited_by_hand', entityType: 'deposit', entityId: dep.id, after: { paymentId } });
  return { outcome: 'credited', ...done, refundedCents: before.kind === 'partial' ? before.refundedCents : 0n };
}
