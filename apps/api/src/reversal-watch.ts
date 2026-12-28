/**
 * Jobs tick: every refund and chargeback Whop made on a credited deposit must be taken back off it.
 *
 * Whop's refund and dispute webhooks are what take a deposit back (whop-webhook.ts). If one never
 * arrives (the signing key rotated, the route broke, a refund made in Whop's dashboard while the
 * webhook was down), the player keeps money that went back to their card, can play it or withdraw
 * it, and nothing else in the system would notice. The deposit side of this is deposit-watch.ts.
 *
 * So every five minutes Whop's own lists of refunds and disputes (the last seven days) are checked
 * against the ledger. One over ten minutes old on a credited deposit that was never taken back under
 * its id is applied here, through the same applyWhopRefund / applyWhopDispute the webhook uses (the
 * ledger keys each reversal by the refund's or dispute's id: never taken twice, whichever comes
 * first), and ops get a critical alert, because the webhook needs fixing.
 *
 * A Whop list that can't be read throws: whopClient has already told ops what Whop said
 * (whopErrorAlerts), and the jobs tick's step alerts when it keeps failing.
 */
import type { FastifyBaseLogger } from 'fastify';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import { depositReversalKey, formatUsd, type CoreContext, type PaymentReversal, type PaymentsProvider } from '@rip/core';
import { applyWhopDispute, applyWhopRefund, type ReversalOutcome } from './whop-webhook';
import { WEBHOOK_GRACE_MS } from './deposit-watch';
import { forgetReminders, reminderDue, sendAlertSafely, sendReminderAlert } from './reminders';

/** How far back Whop's refunds and disputes are read each tick. */
const LOOKBACK_MS = 7 * 24 * 60 * 60_000;
/**
 * Each missed refund or dispute is acted on once (it outlives the lookback); one that couldn't be
 * applied is tried again on the next tick, and ops are told again this often while it can't.
 */
const HANDLED_MS = 2 * LOOKBACK_MS;
const FAILED_AGAIN_MS = 6 * 60 * 60_000;
const handledKey = (r: PaymentReversal) => `reversal_missed:${r.id}`;
const failedKey = (r: PaymentReversal) => `reversal_failed:${r.id}`;

export interface ReversalWatchResult {
  /** Refunds and chargebacks on our payments in the window. */
  seen: number;
  /** Too recent to judge: the webhook may still be on its way. */
  waiting: number;
  /** On no credited deposit of ours (not a deposit payment, or one we refunded ourselves). */
  notOurs: number;
  /** Already taken back under its id: the normal case. */
  alreadyApplied: number;
  /** Taken back by this run. */
  applied: number;
  /** Found missed, and not taken back by this run (nothing left of the deposit, an error, or told already). */
  unresolved: number;
  /** The refunds and disputes this run found missed. */
  missed: string[];
}

export async function applyMissedReversals(ctx: CoreContext, payments: PaymentsProvider, log: FastifyBaseLogger): Promise<ReversalWatchResult> {
  const result: ReversalWatchResult = { seen: 0, waiting: 0, notOurs: 0, alreadyApplied: 0, applied: 0, unresolved: 0, missed: [] };
  // Only Whop's refunds and disputes go through these appliers.
  if (!payments.reversals || payments.name !== 'whop') return result;
  const now = ctx.now();
  const all = await payments.reversals(new Date(now.getTime() - LOOKBACK_MS));
  result.seen = all.length;
  const due = all.filter((r) => now.getTime() - r.createdAt.getTime() >= WEBHOOK_GRACE_MS);
  result.waiting = all.length - due.length;
  if (!due.length) return result;

  // Credited deposits paid with these payments, and which reversals the ledger already has.
  const deposits = await ctx.db
    .select({ id: schema.deposits.id, providerRef: schema.deposits.providerRef, amountCents: schema.deposits.amountCents, userId: schema.deposits.userId })
    .from(schema.deposits)
    .where(and(eq(schema.deposits.provider, payments.name), eq(schema.deposits.status, 'succeeded'), inArray(schema.deposits.providerRef, [...new Set(due.map((r) => r.paymentId))])));
  const byPayment = new Map(deposits.map((d) => [d.providerRef!, d]));
  const keys = due.flatMap((r) => {
    const dep = byPayment.get(r.paymentId);
    return dep ? [depositReversalKey(dep.id, r.id)] : [];
  });
  const done = new Set(
    keys.length
      ? (await ctx.db.select({ key: schema.ledgerTransactions.idempotencyKey }).from(schema.ledgerTransactions).where(inArray(schema.ledgerTransactions.idempotencyKey, keys))).map((t) => t.key)
      : [],
  );

  for (const r of due) {
    const dep = byPayment.get(r.paymentId);
    if (!dep) {
      result.notOurs++;
      continue;
    }
    if (done.has(depositReversalKey(dep.id, r.id))) {
      result.alreadyApplied++;
      continue;
    }
    result.missed.push(r.id);
    // Acted on once: a refund on a deposit a chargeback already took back in full leaves no ledger
    // entry to find next time (the appliers tell ops about that, once).
    if (!(await reminderDue(ctx.db, handledKey(r), now, HANDLED_MS, (err) => log.error({ err, reversalId: r.id }, 'could not read the missed-reversal reminder; acting on it anyway')))) {
      result.unresolved++;
      continue;
    }
    const what = r.kind === 'refund' ? 'refund' : 'chargeback';
    const minutes = Math.round((now.getTime() - r.createdAt.getTime()) / 60_000);
    const data = { kind: r.kind, reversalId: r.id, paymentId: r.paymentId, depositId: dep.id, userId: dep.userId, depositCents: dep.amountCents.toString(), amountCents: r.amountCents?.toString() ?? null, createdAt: r.createdAt.toISOString() };
    let applied: ReversalOutcome;
    try {
      applied =
        r.kind === 'refund'
          ? await applyWhopRefund(ctx, payments, log, { refundId: r.id, paymentId: r.paymentId, amountCents: r.amountCents })
          : await applyWhopDispute(ctx, payments, { disputeId: r.id, paymentId: r.paymentId, amountCents: r.amountCents });
    } catch (err) {
      result.unresolved++;
      // Tried again next tick; ops hear now, and every six hours while it keeps failing.
      await forgetReminders(ctx.db, [handledKey(r)], now).catch(() => undefined);
      log.error({ err, reversalId: r.id, depositId: dep.id }, 'could not take back a deposit Whop refunded or charged back');
      if (await reminderDue(ctx.db, failedKey(r), now, FAILED_AGAIN_MS, (e) => log.error({ err: e }, 'could not read the reminder'))) {
        await sendReminderAlert(
          ctx.db,
          ctx.alerts,
          [failedKey(r)],
          now,
          {
            severity: 'critical',
            code: 'DEPOSIT_REVERSAL_NOT_APPLIED',
            message: `Whop made a ${what} (${r.id}${r.amountCents === null ? '' : `, ${formatUsd(r.amountCents)}`}) on a ${formatUsd(dep.amountCents)} deposit ${minutes} minutes ago, its webhook never came, and taking it back here failed: ${(err instanceof Error ? err.message : String(err)).slice(0, 300)}. The player still has that money: hold them (ops user:hold) and look.`,
            data,
          },
          (alertErr) => log.error({ err: alertErr, reversalId: r.id, depositId: dep.id }, 'could not send reversal-not-applied alert'),
        );
      }
      continue;
    }
    await forgetReminders(ctx.db, [failedKey(r)]).catch(() => undefined);
    if (applied.outcome !== 'reversed' || !applied.reversal) {
      // Replayed (the webhook got there meanwhile) or nothing left to take: the appliers said what was needed.
      result.unresolved += applied.outcome === 'replayed' ? 0 : 1;
      if (applied.outcome === 'replayed') result.alreadyApplied++;
      continue;
    }
    result.applied++;
    const rev = applied.reversal;
    await sendAlertSafely(
      ctx.alerts,
      {
        severity: 'critical',
        code: 'DEPOSIT_REVERSED_WITHOUT_WEBHOOK',
        message: `Whop made a ${what} (${r.id}) on a ${formatUsd(dep.amountCents)} deposit ${minutes} minutes ago and its webhook never came. It is taken back now (from Whop's own ${r.kind === 'refund' ? 'refund' : 'dispute'} list): ${formatUsd(rev.amountCents)}, ${formatUsd(rev.fromCashCents)} from the balance${rev.owedCents > 0n ? `, ${formatUsd(rev.owedCents)} still owed` : ''}, and the player is on hold. The webhook is not arriving: check its deliveries and signing key in the Whop dashboard.`,
        data: { ...data, reversedCents: rev.amountCents.toString(), fromCashCents: rev.fromCashCents.toString(), owedCents: rev.owedCents.toString() },
      },
      (alertErr) => log.error({ err: alertErr, reversalId: r.id, depositId: dep.id }, 'could not send reversal-without-webhook alert'),
    );
  }
  return result;
}
