/**
 * A sent withdrawal, followed to the bank.
 *
 * `paid` on a withdrawal means the money left us: the provider accepted the payout. A bank transfer
 * then takes days, and can still fail or come back. Until 2026-12-12 nothing followed it: the app
 * said "Paid" the moment the payout was accepted, ops heard only that it was requested, and a
 * payout that bounced reached us only if the provider's webhook did. A partner waiting on a
 * transfer sent on a Friday night had no way to tell "on its way" from "never sent".
 *
 * Now the provider's own record of each payout is kept on the withdrawal (where it is, when it is
 * expected, when it arrived), from two sources that share `applyPayoutState`:
 *  - the provider's payout webhooks (whop-webhook.ts), and
 *  - the jobs tick, which asks the provider about every payout still on its way, and keeps asking
 *    after it arrives (a bank can send a transfer back): twice a day for a week, daily until
 *    WATCH_DAILY_UNTIL_MS, weekly after that. A webhook that never comes changes nothing.
 *
 * A payout that bounces puts the money back in the player's balance and tells ops. One that arrives
 * tells ops. One past its expected day, or in a state this code doesn't know, tells ops.
 *
 * A payout from the player's own Whop sub-account (whop_own) that bounces leaves the money in that
 * sub-account, not in ours: it is transferred back first (the provider's `reclaim`), and only then
 * is the player's balance refunded. Until it is back, nothing is refunded and ops hear about it.
 */
import type { FastifyBaseLogger } from 'fastify';
import { and, asc, eq, gt, inArray, isNull, isNotNull, like, lt, lte, ne, notExists, or, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { closedAccountForfeitKey, formatUsd, inTransaction, openSend, rejectWithdrawal, reversePaidWithdrawal, triedUnsaved, type Actor, type CoreContext, type ReturnedTo, type Tx, type WithdrawalRow } from '@rip/core';
import { WHOP_BOUNCED_STATUSES } from './whop';
import { bankSentBackCommand, endsSend, isUnresolved, mismatch, mismatchByHand, paidByHand, moneyInSubAccount, PayoutWaiting, recordReturned, Superseded, transferHooks, WHOP_PAYOUT_METHODS, type PayoutPhase, type PayoutState, type PayoutsProvider } from './payouts';
import { firstSeenAt, forgetReminders, ONCE_MS, reminderDue, SENDING_MS, sendAlertSafely, sendReminderAlert } from './reminders';
import { recordedStatus } from './provider-said';

/** payout_status for a reference the provider doesn't know as its own (a transfer ops recorded by hand): never asked about again. */
const UNTRACKED = 'untracked';

/** A payout sent this recently is asked about on every tick: the provider gives its arrival date within minutes. */
const FRESH_MS = 60 * 60_000;
/** After that, hourly: a bank transfer's state changes over days. */
const ON_ITS_WAY_EVERY_MS = 60 * 60_000;
/** After it arrives it is watched this long, this often: a bank can still send it back. */
const WATCH_AFTER_ARRIVAL_MS = 7 * 24 * 60 * 60_000;
const ARRIVED_EVERY_MS = 12 * 60 * 60_000;
/**
 * Past that week it is still asked about, for as long as the withdrawal is `paid`. Until 2026-12-27
 * it never was: a payout the bank sent back on day 8 or later, whose webhook didn't reach us, stayed
 * "paid" and the player's money was never put back. Daily while a bank return is still likely (ACH
 * allows 60 days for some; this leaves room), then weekly.
 */
const WATCH_DAILY_UNTIL_MS = 90 * 24 * 60 * 60_000;
const LONG_ARRIVED_EVERY_MS = 24 * 60 * 60_000;
const OLD_ARRIVED_EVERY_MS = 7 * 24 * 60 * 60_000;
/** Payouts asked about per tick, in each group (the longest unasked first). */
const PER_TICK = 50;
/** The long-arrived have their own share of a tick, so a backlog of them never delays a payout on its way (nor the reverse). */
const LONG_ARRIVED_PER_TICK = 25;
/**
 * A payout the provider couldn't answer for is left out of the next ticks for this long (kept in
 * Postgres, reminders.ts). The longest unasked go first, and a failed lookup doesn't count as asked:
 * without this, a tick's worth of payouts that can't be read would be asked again on every tick and
 * nothing behind them ever would.
 */
const UNREAD_RETRY_MS = 15 * 60_000;
const UNREAD_PREFIX = 'withdrawal_payout_unread:';
const unreadKey = (withdrawalId: string) => `${UNREAD_PREFIX}${withdrawalId}`;
/** The bounce was announced (once, though the webhook, two containers' ticks and ops can all get there). */
const returnedToldKey = (withdrawalId: string) => `withdrawal_returned_told:${withdrawalId}`;

/**
 * Late: past the end of the provider's arrival window (Whop gives a first day and a last, e.g. Dec 15
 * to Dec 19 for a bank transfer), the earliest it ever gave (payoutDueAt). Given only a day, a day past it; never dated, this long after sending.
 * Until 2026-12-16 a day past the window's first day counted, and ops heard "late" about payouts on time.
 */
const LATE_AFTER_EXPECTED_MS = 24 * 60 * 60_000;
const LATE_UNDATED_MS = 7 * 24 * 60 * 60_000;
/** Told again daily while it stays late; which were told is kept in Postgres (reminders.ts), so a restart doesn't repeat it. */
const LATE_REMIND_EVERY_MS = 24 * 60 * 60_000;
const lateKey = (withdrawalId: string) => `withdrawal_late:${withdrawalId}`;
/**
 * Everything else ops were told is kept in Postgres too (before 2026-12-20 it was in memory, so a
 * restart or a second container repeated it, or forgot it was waiting):
 *  - a payout naming the wrong withdrawal, and each status nobody knows (by its hash: the row keeps `unlisted`): once each;
 *  - a bounced payout whose money isn't back from the sub-account: when it was first seen on its
 *    way back (quiet RETURN_WAIT_QUIET_MS), then every RETURN_STUCK_EVERY_MS;
 *  - payouts that can't be read: since when (ops hear after WATCH_FAILING_AFTER_MS), then hourly.
 */
const mismatchKey = (withdrawalId: string, reference: string) => `withdrawal_payout_mismatch:${withdrawalId}:${reference}`;
const unknownStatusKey = (withdrawalId: string, status: string) => `withdrawal_payout_status_unknown:${withdrawalId}:${status}`;
const RETURNED_RETRY_PREFIX = 'withdrawal_returned_retry:';
/** Says where the money went too: by the time a retry sends, the player may have spent it and deleted the account. */
const returnedRetryKey = (withdrawalId: string, to: ReturnedTo) => `${RETURNED_RETRY_PREFIX}${withdrawalId}:${to}`;
/** A bounced payout whose money isn't back from the sub-account yet tells ops again this often. */
const RETURN_STUCK_EVERY_MS = 6 * 60 * 60_000;
const paidByHandBackKey = (withdrawalId: string) => `withdrawal_paid_by_hand_back:${withdrawalId}`;
const returnStuckKey = (withdrawalId: string) => `withdrawal_return_stuck:${withdrawalId}`;
/** When a bounced payout's money was first seen still on its way back (a transfer back processing): quiet this long. */
const RETURN_WAIT_QUIET_MS = 2 * 60 * 60_000;
const returnWaitingKey = (withdrawalId: string) => `withdrawal_return_waiting:${withdrawalId}`;
/**
 * A read failing for good (an answer we can't parse) would otherwise only be logged, and bounces
 * and late payouts would go unseen: failing ten minutes running (three ticks) ops hear it, then
 * hourly while it lasts. A tick that reads them all starts the clock again.
 */
const WATCH_FAILING_AFTER_MS = 10 * 60_000;
const WATCH_FAILING_EVERY_MS = 60 * 60_000;
const WATCH_FAILING_SINCE_KEY = 'payout_watch_failing_since';
const WATCH_FAILING_TOLD_KEY = 'payout_watch_failing';

const day = (d: Date): string => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' });

const actorFor = (provider: string): Actor => ({ type: 'system', name: provider });

/** `arrived`: recorded as arrived by this call; `unchanged`: it had arrived already. */
export type PayoutOutcome = PayoutPhase | 'ignored' | 'unchanged';

/**
 * The arrival days to write: only what this answer gives, worked out in the database, so an answer
 * without them never undoes what another one (a webhook) wrote meanwhile.
 *  - The window shown: a day left out stays as it was, unless it no longer fits the new one (a new
 *    first day after the old last one).
 *  - The earliest days ever given are kept beside it: a new estimate never makes a late payout on time.
 */
function arrivalDays(state: PayoutState) {
  if (!state.expectedAt && !state.expectedBy) return {};
  const w = schema.withdrawals;
  const [from, by] = [state.expectedAt, state.expectedBy].map((d) => sql`${d?.toISOString() ?? null}::timestamptz`);
  return {
    payoutExpectedAt: state.expectedAt ?? sql`CASE WHEN ${w.payoutExpectedAt} <= ${by} THEN ${w.payoutExpectedAt} END`,
    payoutExpectedBy: state.expectedBy && !(state.expectedAt && state.expectedBy < state.expectedAt) ? state.expectedBy : sql`CASE WHEN ${w.payoutExpectedBy} >= ${from} THEN ${w.payoutExpectedBy} END`,
    // LEAST passes over nulls. The days shown until now count too: all an older row has.
    payoutPromisedAt: sql`LEAST(${w.payoutPromisedAt}, ${w.payoutExpectedAt}, ${from})`,
    payoutPromisedBy: sql`LEAST(${w.payoutPromisedBy}, ${w.payoutExpectedBy}, ${by})`,
  };
}

type Promised = Pick<WithdrawalRow, 'payoutPromisedAt' | 'payoutPromisedBy' | 'payoutExpectedAt' | 'payoutExpectedBy' | 'payoutDelayed' | 'decidedAt' | 'createdAt'>;

/** When a sent payout should have arrived: the earliest last day the provider ever gave, else a day past the earliest first day, else a week after sending. */
function payoutDueAt(w: Promised): Date {
  const earliest = (...days: (Date | null)[]) => Math.min(...days.map((d) => d?.getTime() ?? Infinity));
  const by = earliest(w.payoutPromisedBy, w.payoutExpectedBy);
  if (by < Infinity) return new Date(by);
  const from = earliest(w.payoutPromisedAt, w.payoutExpectedAt);
  return new Date(from < Infinity ? from + LATE_AFTER_EXPECTED_MS : (w.decidedAt ?? w.createdAt).getTime() + LATE_UNDATED_MS);
}

/** Late, for ops and the player alike (for a payout still on its way). */
export const payoutLate = (w: Promised, now: Date): boolean => w.payoutDelayed === true || now > payoutDueAt(w);

/**
 * A payout for a withdrawal still `requested`: the send's answer was lost, and this is the first word
 * of what became of it. Its id is kept on the withdrawal, so the next try settles that payout and
 * sends none. One that came back and may be an older send's says nothing of the open one. Returns the
 * withdrawal as it is now.
 */
async function claimNamedPayout(ctx: CoreContext, w: WithdrawalRow, state: PayoutState): Promise<WithdrawalRow> {
  if (w.status !== 'requested' || w.reference) return w;
  // As it is now, not as it was read: the sender may have sent another since.
  return inTransaction(ctx.db, async (tx) => {
    const [now] = await tx.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id)).for('update');
    if (!now || now.status !== 'requested' || now.reference) return now ?? w;
    const open = openSend(now.payoutSend);
    if (state.phase === 'bounced' && (triedUnsaved(now) || (open && !endsSend(open, state.createdAt)))) return now;
    await tx.update(schema.withdrawals).set({ reference: state.reference }).where(eq(schema.withdrawals.id, w.id));
    return { ...now, reference: state.reference };
  });
}

/**
 * Bring a withdrawal in step with the provider's record of its payout. Safe to repeat, from the
 * webhook and the tick at once: the money moves back at most once (reversePaidWithdrawal and
 * rejectWithdrawal each act on one state), and "arrived" is recorded and announced once.
 */
export async function applyPayoutState(
  ctx: CoreContext,
  provider: string,
  w: WithdrawalRow,
  state: PayoutState,
  log: FastifyBaseLogger,
  /** Brings a whop_own withdrawal's money back from the player's sub-account (PayoutsProvider.reclaim). Without it such a bounce is only recorded. */
  opts: {
    reclaim?: PayoutsProvider['reclaim'];
    /** From a webhook, whose event says the account (state.accountId): the one it must be, or null when we can't tell. */
    from?: string | null;
  } = {},
): Promise<PayoutOutcome> {
  const byHand = await paidByHand(ctx, w, state);
  const wrong = byHand ? mismatchByHand(w, state) : mismatch(w, state, opts.from);
  if (!wrong) w = await claimNamedPayout(ctx, w, state);
  // Refunded, and now a payout for it that isn't the one that came back: paid and refunded both.
  const refundedToo = !wrong && (w.status === 'rejected' || w.status === 'returned') && w.reference !== state.reference && state.phase !== 'bounced';
  // A payout that isn't this withdrawal's beyond doubt, or isn't the one recorded for it, says nothing about it.
  if (wrong || refundedToo || (w.reference && w.reference !== state.reference)) {
    log.warn({ withdrawalId: w.id, reference: w.reference, payout: state.reference, payoutWithdrawalId: state.withdrawalId }, 'payout does not belong to this withdrawal; ignored');
    // Two payouts for one withdrawal (one paid by hand, one by the provider) is the player paid
    // twice; a payout naming a withdrawal it isn't recorded for is worth a look either way.
    const mismatchAt = ctx.now();
    const mismatchReminder = mismatchKey(w.id, state.reference);
    if (await reminderDue(ctx.db, mismatchReminder, mismatchAt, ONCE_MS, (err) => log.error({ err, withdrawalId: w.id }, 'could not read the reminder; telling ops anyway'))) {
      await sendReminderAlert(
        ctx.db,
        ctx.alerts,
        [mismatchReminder],
        mismatchAt,
        {
          severity: refundedToo ? 'critical' : 'warning',
          code: 'WITHDRAWAL_PAYOUT_MISMATCH',
          message: refundedToo
            ? `${provider} payout ${state.reference} ("${state.status}") is for withdrawal ${w.id}, which was already refunded to the balance. Nothing was changed. The player may have the money twice: check ${provider} now.`
            : wrong
              ? `${provider} payout ${state.reference} ("${state.status}") was read for withdrawal ${w.id}, but ${wrong}. Nothing was changed: check ${provider}.`
              : `${provider} payout ${state.reference} ("${state.status}") names withdrawal ${w.id}, which is recorded with ${w.reference ? `payout ${w.reference}` : 'no payout'}. Nothing was changed. If both went out, the player was paid twice: check ${provider}.`,
          data: { withdrawalId: w.id, userId: w.userId, payoutId: state.reference, recorded: w.reference, status: state.status },
        },
        (err) => log.error({ err, withdrawalId: w.id }, 'could not send payout mismatch alert'),
      );
    }
    // Asked and answered, though the answer is no use: it takes its turn again like any other.
    await ctx.db.update(schema.withdrawals).set({ payoutCheckedAt: ctx.now() }).where(eq(schema.withdrawals.id, w.id));
    return 'ignored';
  }
  const now = ctx.now();
  const seen = {
    payoutStatus: state.status,
    payoutCheckedAt: now,
    payoutDelayed: state.delayed,
    ...arrivalDays(state),
    ...(state.receiveCents !== null ? { payoutReceiveCents: state.receiveCents } : {}),
  };
  // Of this payout only: never over what another one says.
  const record = () => ctx.db.update(schema.withdrawals).set(seen).where(and(eq(schema.withdrawals.id, w.id), sql`${schema.withdrawals.reference} IS NOT DISTINCT FROM ${w.reference}`));

  if (state.phase === 'bounced') {
    const reason = `${provider} payout ${state.reference} ${state.status}${state.failure ? `: ${state.failure}` : ''}`.slice(0, 500);
    // Only a person says what it was for: only a person refunds it. Told daily until then.
    if (byHand && w.status === 'paid') {
      await record();
      const key = paidByHandBackKey(w.id);
      if (await reminderDue(ctx.db, key, now, LATE_REMIND_EVERY_MS, (err) => log.error({ err, withdrawalId: w.id }, 'could not read the reminder; telling ops anyway'))) {
        await sendReminderAlert(
          ctx.db,
          ctx.alerts,
          [key],
          now,
          {
            severity: 'critical',
            code: 'WITHDRAWAL_PAID_BY_HAND_CAME_BACK',
            message: `Withdrawal ${w.id} for ${formatUsd(w.amountCents)} was paid by hand, and ${reason}. The player has NOT been refunded. Once you have seen the money back at ${provider}: ${bankSentBackCommand(w)}`,
            data: { withdrawalId: w.id, userId: w.userId, payoutId: state.reference, status: state.status },
          },
          (err) => log.error({ err, withdrawalId: w.id }, 'could not send paid-by-hand-came-back alert'),
        );
      }
      return 'ignored';
    }
    // From the player's own sub-account: the money went back there, not to us. Bring it back before
    // any refund, or the player has it twice (in their Whop sub-account and in their balance).
    if ((w.status === 'paid' || w.status === 'requested') && moneyInSubAccount(w)) {
      if (!opts.reclaim) {
        // A webhook: the jobs tick (which can move money) does it.
        await record();
        return 'ignored';
      }
      try {
        // createdAt: the transfer back is looked for since the withdrawal was asked for, however long ago.
        const back = await opts.reclaim({ withdrawalId: w.id, userId: w.userId, source: w.payoutSource!, amount: w.amountCents, createdAt: w.createdAt, ...transferHooks(ctx, w) });
        await recordReturned(ctx, w, back);
        await forgetReminders(ctx.db, [returnStuckKey(w.id), returnWaitingKey(w.id)]).catch((err: unknown) => log.error({ err, withdrawalId: w.id }, 'could not forget the return reminders'));
      } catch (err) {
        if (err instanceof Superseded) {
          log.warn({ withdrawalId: w.id }, 'bounced payout: another worker is bringing the money back');
          return 'ignored';
        }
        await record();
        const onDbError = (e: unknown) => log.error({ err: e, withdrawalId: w.id }, 'could not read the return reminder');
        // On its way back (a transfer back still processing): quiet for a while, then it's stuck.
        if (err instanceof PayoutWaiting) {
          const since = await firstSeenAt(ctx.db, returnWaitingKey(w.id), ctx.now(), onDbError);
          if (ctx.now().getTime() - since.getTime() < RETURN_WAIT_QUIET_MS) {
            log.info({ withdrawalId: w.id, reason: err.message }, 'bounced payout: the money is on its way back from the sub-account');
            return 'ignored';
          }
        }
        const why = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        log.error({ err, withdrawalId: w.id }, 'bounced payout: could not bring the money back from the sub-account; not refunded');
        const stuckAt = ctx.now();
        const stuckReminder = returnStuckKey(w.id);
        if (await reminderDue(ctx.db, stuckReminder, stuckAt, RETURN_STUCK_EVERY_MS, onDbError)) {
          await sendReminderAlert(
            ctx.db,
            ctx.alerts,
            [stuckReminder],
            stuckAt,
            {
              severity: 'critical',
              code: 'WITHDRAWAL_RETURN_STUCK',
              message: `Withdrawal ${w.id} for ${formatUsd(w.amountCents)}: ${provider} payout ${state.reference} came back (${state.status}${state.failure ? `: ${state.failure}` : ''}), and the money could not be moved back from the player's Whop sub-account ${w.payoutSource} (${why}). The player has NOT been refunded; the jobs tick keeps trying. Check the sub-account's balance at ${provider}.`,
              data: { withdrawalId: w.id, userId: w.userId, payoutId: state.reference, source: w.payoutSource, reason: why },
            },
            (e) => log.error({ err: e, withdrawalId: w.id }, 'could not send return-stuck alert'),
          );
        }
        return 'ignored';
      }
    }
    // A send we have no answer to: this payout may be its outcome or an older one's. The next try,
    // which knows this payout now, finds out before anything is refunded.
    if (w.status === 'requested' && isUnresolved(w)) {
      await record();
      return 'ignored';
    }
    // The alert is owed from the moment the money moves: nothing asks about a closed withdrawal again,
    // so a marker written any later is lost with the process, or with the write. If it can't be
    // written the money waits too, and the webhook or the next tick does both.
    const withMoney = async (tx: Tx, to: ReturnedTo) => {
      await tx.insert(schema.alertReminders).values({ key: returnedRetryKey(w.id, to), toldAt: now }).onConflictDoNothing();
      // With it, so an alert told later says what Whop says now and not what it said before.
      await tx.update(schema.withdrawals).set(seen).where(eq(schema.withdrawals.id, w.id));
    };
    const sameReference = (row: WithdrawalRow) => {
      if (row.reference !== w.reference) throw new Error(`withdrawal ${w.id} has another payout on record now: nothing returned`);
    };
    if (w.status === 'paid') await reversePaidWithdrawal(ctx, actorFor(provider), w.id, reason, { withMoney, check: sameReference });
    else if (w.status === 'requested') await rejectWithdrawal(ctx, actorFor(provider), w.id, reason, { withMoney, bounced: state.reference, check: sameReference });
    else {
      // Already returned or rejected (the other source got here first).
      await record();
      return 'ignored';
    }
    await record();
    // The money moved back once whoever got here (reversePaidWithdrawal and rejectWithdrawal lock the
    // withdrawal); only the first to finish says so.
    return (await sendReturnedWithdrawalAlert(ctx, provider, w, { reference: state.reference, status: state.status, failure: state.failure }, log)) === 'ignored' ? 'ignored' : 'bounced';
  }

  // Not recorded as sent yet (the sender is mid-flight, or died before recording it): its id is on the
  // withdrawal now (claimNamedPayout), and the retry tick reads that payout and records it as sent.
  if (w.status !== 'paid') return 'ignored';

  if (state.phase === 'arrived') {
    const [first] = await ctx.db
      .update(schema.withdrawals)
      .set({ ...seen, payoutArrivedAt: now })
      .where(and(eq(schema.withdrawals.id, w.id), eq(schema.withdrawals.status, 'paid'), isNull(schema.withdrawals.payoutArrivedAt)))
      .returning({ id: schema.withdrawals.id });
    if (!first) {
      await record();
      return 'unchanged';
    }
    await forgetReminders(ctx.db, [lateKey(w.id)]);
    await sendAlertSafely(
      ctx.alerts,
      {
        severity: 'info',
        code: 'WITHDRAWAL_ARRIVED',
        message: `Withdrawal ${w.id} for ${formatUsd(w.amountCents)} arrived: ${provider} finished payout ${state.reference}${state.receiveCents !== null ? ` (${formatUsd(state.receiveCents)} to the bank)` : ''}${state.traceCode ? `, bank trace ${state.traceCode}` : ''}`,
        data: { withdrawalId: w.id, userId: w.userId, payoutId: state.reference, traceCode: state.traceCode },
      },
      (err) => log.error({ err, withdrawalId: w.id }, 'could not send withdrawal-arrived alert'),
    );
    return 'arrived';
  }

  await record();
  if (state.phase === 'unknown') {
    const unknownAt = ctx.now();
    const unknownReminder = unknownStatusKey(w.id, state.statusHash ?? state.status);
    if (await reminderDue(ctx.db, unknownReminder, unknownAt, ONCE_MS, (err) => log.error({ err, withdrawalId: w.id }, 'could not read the reminder; telling ops anyway'))) {
      await sendReminderAlert(
        ctx.db,
        ctx.alerts,
        [unknownReminder],
        unknownAt,
        {
          severity: 'warning',
          code: 'WITHDRAWAL_PAYOUT_STATUS_UNKNOWN',
          message: `Withdrawal ${w.id} for ${formatUsd(w.amountCents)}: ${provider} reports payout ${state.reference} as "${state.status}", a status the API doesn't know. Nothing was changed; check it at ${provider}.`,
          data: { withdrawalId: w.id, userId: w.userId, payoutId: state.reference, status: state.status },
        },
        (err) => log.error({ err, withdrawalId: w.id }, 'could not send unknown-payout-status alert'),
      );
    }
  }
  return state.phase;
}

/**
 * The payout was just accepted: keep what the provider said about it and tell ops it went out.
 * (Ops used to hear only WITHDRAWAL_REQUESTED, which reads the same whether or not money moved.)
 */
export async function recordPayoutSent(ctx: CoreContext, provider: string, w: WithdrawalRow, reference: string, state: PayoutState | undefined, log: FastifyBaseLogger): Promise<void> {
  const [paid] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id));
  if (state && paid) await applyPayoutState(ctx, provider, paid, state, log);
  const [after] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id));
  if (after?.status !== 'paid') return;
  const expected = after.payoutExpectedAt ? `expected in the bank ${day(after.payoutExpectedAt)}` : 'the arrival date follows within minutes (ops wd:list paid)';
  await sendAlertSafely(
    ctx.alerts,
    {
      severity: 'info',
      code: 'WITHDRAWAL_SENT',
      message: `Withdrawal ${w.id} for ${formatUsd(w.amountCents)} was sent: ${provider} payout ${reference}${state?.receiveCents != null ? `, ${formatUsd(state.receiveCents)} to the bank` : ''}, ${expected}`,
      data: { withdrawalId: w.id, userId: w.userId, payoutId: reference, status: state?.status ?? null, expectedAt: after.payoutExpectedAt?.toISOString() ?? null },
    },
    (err) => log.error({ err, withdrawalId: w.id }, 'could not send withdrawal-sent alert'),
  );
}

export interface PayoutWatchReport {
  asked: number;
  arrived: number;
  bounced: number;
  late: number;
  failed: number;
}

/**
 * Jobs tick: ask the provider about every sent withdrawal still on its way (and those that arrived,
 * less and less often), bring each in step, and tell ops about any that is late. Whop's own refusal or
 * silence on a lookup is reported by whopClient (whopErrorAlerts); here it only means "ask again".
 */
export async function watchSentPayouts(ctx: CoreContext, payouts: PayoutsProvider, log: FastifyBaseLogger, opts: { all?: boolean } = {}): Promise<PayoutWatchReport> {
  const report: PayoutWatchReport = { asked: 0, arrived: 0, bounced: 0, late: 0, failed: 0 };
  if (!payouts.payoutState) return report;
  const now = ctx.now();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const sent = and(eq(schema.withdrawals.status, 'paid'), inArray(schema.withdrawals.payoutMethod, [...WHOP_PAYOUT_METHODS]), isNotNull(schema.withdrawals.reference));
  const tracked = or(isNull(schema.withdrawals.payoutStatus), ne(schema.withdrawals.payoutStatus, UNTRACKED));
  const due = (everyMs: number) => (opts.all ? undefined : or(isNull(schema.withdrawals.payoutCheckedAt), lt(schema.withdrawals.payoutCheckedAt, ago(everyMs))));
  // Not one the provider couldn't answer for in the last UNREAD_RETRY_MS (ops wd:check asks anyway).
  const readable = opts.all
    ? undefined
    : notExists(
        ctx.db
          .select({ one: sql`1` })
          .from(schema.alertReminders)
          .where(and(eq(schema.alertReminders.key, sql`${UNREAD_PREFIX} || ${schema.withdrawals.id}::text`), gt(schema.alertReminders.toldAt, ago(UNREAD_RETRY_MS)))),
      );

  const onTheirWay = await ctx.db
    .select()
    .from(schema.withdrawals)
    // Sent within the hour: every tick. Older: hourly.
    .where(and(sent, tracked, isNull(schema.withdrawals.payoutArrivedAt), opts.all ? undefined : or(isNull(schema.withdrawals.payoutCheckedAt), gt(schema.withdrawals.decidedAt, ago(FRESH_MS)), lt(schema.withdrawals.payoutCheckedAt, ago(ON_ITS_WAY_EVERY_MS))), readable))
    .orderBy(sql`${schema.withdrawals.payoutCheckedAt} ASC NULLS FIRST`)
    .limit(PER_TICK);
  const arrived = await ctx.db
    .select()
    .from(schema.withdrawals)
    .where(and(sent, tracked, gt(schema.withdrawals.payoutArrivedAt, ago(WATCH_AFTER_ARRIVAL_MS)), due(ARRIVED_EVERY_MS), readable))
    .orderBy(asc(schema.withdrawals.payoutCheckedAt))
    .limit(PER_TICK);
  // Arrived more than a week ago: still asked about, the longest unasked first, a bounded share per tick.
  const longArrived = await ctx.db
    .select()
    .from(schema.withdrawals)
    .where(
      and(
        sent,
        tracked,
        lte(schema.withdrawals.payoutArrivedAt, ago(WATCH_AFTER_ARRIVAL_MS)),
        opts.all
          ? undefined
          : or(
              isNull(schema.withdrawals.payoutCheckedAt),
              and(gt(schema.withdrawals.payoutArrivedAt, ago(WATCH_DAILY_UNTIL_MS)), lt(schema.withdrawals.payoutCheckedAt, ago(LONG_ARRIVED_EVERY_MS))),
              lt(schema.withdrawals.payoutCheckedAt, ago(OLD_ARRIVED_EVERY_MS)),
            ),
        readable,
      ),
    )
    .orderBy(sql`${schema.withdrawals.payoutCheckedAt} ASC NULLS FIRST`, asc(schema.withdrawals.id))
    .limit(LONG_ARRIVED_PER_TICK);

  // A bounce a webhook recorded (a webhook can't move money back) whatever its age: one that came
  // back more than 7 days after arriving was never asked about again, so the player's money sat in
  // their sub-account with the withdrawal still "paid" and nobody told.
  const seenIds = new Set([...onTheirWay, ...arrived, ...longArrived].map((w) => w.id));
  const bouncedSeen = (
    await ctx.db
      .select()
      .from(schema.withdrawals)
      // The status as recorded: Whop's word, then its sub-status in brackets ("reversed (…)").
      .where(and(sent, inArray(sql`split_part(${schema.withdrawals.payoutStatus}, ' ', 1)`, WHOP_BOUNCED_STATUSES), due(FRESH_MS / 4), readable))
      .orderBy(asc(schema.withdrawals.payoutCheckedAt))
      .limit(PER_TICK)
  ).filter((w) => !seenIds.has(w.id));

  const late: { w: WithdrawalRow; state: PayoutState }[] = [];
  const read: string[] = [];
  for (const w of [...onTheirWay, ...arrived, ...longArrived, ...bouncedSeen]) {
    try {
      const state = await payouts.payoutState(w.reference!);
      report.asked++;
      if (!state) {
        await ctx.db.update(schema.withdrawals).set({ payoutStatus: UNTRACKED, payoutCheckedAt: now }).where(eq(schema.withdrawals.id, w.id));
        read.push(unreadKey(w.id));
        continue;
      }
      const outcome = await applyPayoutState(ctx, payouts.name, w, state, log, { reclaim: payouts.reclaim?.bind(payouts) });
      if (outcome === 'bounced') report.bounced++;
      if (outcome === 'arrived') report.arrived++;
      if (outcome === 'on_its_way' || outcome === 'unknown') {
        // As recorded now: this answer's days, and a webhook's.
        const [current] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id));
        if (current && payoutLate(current, now)) late.push({ w: current, state });
      }
      // Read and brought in step (not one whose settlement threw: that one waits like an unread one).
      read.push(unreadKey(w.id));
    } catch (err) {
      report.failed++;
      log.error({ err, withdrawalId: w.id, reference: w.reference }, 'could not read the payout from the provider; asked again soon, after the others waiting');
      // Marked (everyMs 0: always): left out until UNREAD_RETRY_MS has passed, so the ones behind it are asked.
      // From when it failed, not when the run began: a run of slow ones outlasts that wait, and would only ever ask the same ones.
      await reminderDue(ctx.db, unreadKey(w.id), ctx.now(), 0, (e) => log.error({ err: e, withdrawalId: w.id }, 'could not mark the payout as unread'));
    }
  }
  report.late = late.length;
  await forgetReminders(ctx.db, read).catch((err: unknown) => log.error({ err }, 'could not forget the unread payouts'));
  // Those left out of this tick because they couldn't be read on an earlier one still can't be, as far as anyone knows.
  let waiting = 0;
  if (!opts.all) {
    const [unread] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.alertReminders)
      .where(and(like(schema.alertReminders.key, `${UNREAD_PREFIX}%`), gt(schema.alertReminders.toldAt, ago(UNREAD_RETRY_MS))));
    waiting = Math.max(0, (unread?.n ?? 0) - report.failed);
  }
  await tellOpsWatchFailing(ctx, payouts.name, { ...report, failed: report.failed + waiting }, log).catch((err: unknown) => log.error({ err }, 'could not tell ops the payout watch is failing'));
  await tellOpsAboutLatePayouts(ctx, payouts.name, late, log).catch((err: unknown) => log.error({ err }, 'could not tell ops about late payouts'));
  await retryPendingReturnAlerts(ctx, payouts.name, log).catch((err: unknown) => log.error({ err }, 'could not retry pending returned-withdrawal alerts'));
  return report;
}

async function tellOpsWatchFailing(ctx: CoreContext, provider: string, report: PayoutWatchReport, log: FastifyBaseLogger): Promise<void> {
  if (report.failed === 0) {
    await forgetReminders(ctx.db, [WATCH_FAILING_SINCE_KEY, WATCH_FAILING_TOLD_KEY]);
    return;
  }
  const now = ctx.now();
  const onDbError = (err: unknown) => log.error({ err }, 'could not read the payout-watch reminder');
  const since = await firstSeenAt(ctx.db, WATCH_FAILING_SINCE_KEY, now, onDbError);
  const forMs = now.getTime() - since.getTime();
  if (forMs < WATCH_FAILING_AFTER_MS) return;
  if (!(await reminderDue(ctx.db, WATCH_FAILING_TOLD_KEY, now, WATCH_FAILING_EVERY_MS, onDbError))) return;
  const minutes = Math.round(forMs / 60_000);
  await sendReminderAlert(ctx.db, ctx.alerts, [WATCH_FAILING_TOLD_KEY], now, {
    severity: 'warning',
    code: 'WITHDRAWAL_WATCH_FAILING',
    message: `${report.failed} sent payout(s) couldn't be read from ${provider}, for ${minutes} minutes: bounces and late payouts go unseen until this is fixed. See the API log ("could not read the payout").`,
    data: { failed: report.failed, asked: report.asked, failingForMinutes: minutes },
  });
}

/** One email for every sent payout past its day: when a new one joins the list, and daily while any is on it. */
async function tellOpsAboutLatePayouts(
  ctx: CoreContext,
  provider: string,
  late: { w: WithdrawalRow; state: PayoutState }[],
  log: { error: (obj: object, msg: string) => void },
): Promise<void> {
  if (!late.length) return;
  const now = ctx.now();
  const told: string[] = [];
  for (const { w } of late) {
    if (await reminderDue(ctx.db, lateKey(w.id), now, LATE_REMIND_EVERY_MS, (err) => log.error({ err, withdrawalId: w.id }, 'could not read the late-payout reminder; telling ops anyway'))) told.push(lateKey(w.id));
  }
  if (!told.length) return;
  const line = ({ w, state }: (typeof late)[number]) => {
    const { payoutExpectedAt: expectedAt, payoutExpectedBy: expectedBy } = w;
    const window = expectedBy ? `expected ${expectedAt ? `${day(expectedAt)} to ` : 'by '}${day(expectedBy)}` : expectedAt ? `expected ${day(expectedAt)}` : `sent ${day(w.decidedAt ?? w.createdAt)} with no arrival date`;
    // Whop moved the days since: say what it promised first, or the ones above look on time.
    const due = payoutDueAt(w);
    const when = (expectedBy ?? expectedAt ?? due) > due ? `${window}, first due by ${day(due)}` : window;
    return `${w.id} (${formatUsd(w.amountCents)}, ${provider} payout ${state.reference}, "${state.status}"${state.delayed ? `, ${provider} says delayed` : ''}): ${when}${state.traceCode ? `, bank trace ${state.traceCode}` : ''}`;
  };
  await sendReminderAlert(ctx.db, ctx.alerts, told, now, {
    severity: 'warning',
    code: 'WITHDRAWALS_LATE',
    message: late.length === 1 ? `A sent withdrawal has not arrived: ${line(late[0]!)}. Check it at ${provider}.` : `${late.length} sent withdrawals have not arrived. ${late.map(line).join('. ')}. Check them at ${provider}.`,
    data: { withdrawals: late.map(({ w, state }) => ({ withdrawalId: w.id, userId: w.userId, payoutId: state.reference, status: state.status, expectedAt: w.payoutExpectedAt?.toISOString() ?? null, expectedBy: w.payoutExpectedBy?.toISOString() ?? null, dueAt: payoutDueAt(w).toISOString(), traceCode: state.traceCode })) },
  });
}

/**
 * Where a returned withdrawal's money went, as saved with it (applyPayoutState). Closed by ops or the
 * sender instead, or marked before markers said where, the ledger tells. Never whether the account is
 * deleted now.
 */
async function returnedTo(ctx: CoreContext, w: Pick<WithdrawalRow, 'id' | 'userId'>): Promise<ReturnedTo> {
  const revenueKey = returnedRetryKey(w.id, 'revenue');
  const [saved] = await ctx.db
    .select({ key: schema.alertReminders.key })
    .from(schema.alertReminders)
    .where(inArray(schema.alertReminders.key, [revenueKey, returnedRetryKey(w.id, 'balance')]));
  if (saved) return saved.key === revenueKey ? 'revenue' : 'balance';
  const [forfeited] = await ctx.db
    .select({ id: schema.ledgerTransactions.id })
    .from(schema.ledgerTransactions)
    .where(eq(schema.ledgerTransactions.idempotencyKey, closedAccountForfeitKey(w.userId, w.id)));
  return forfeited ? 'revenue' : 'balance';
}

/**
 * Tell ops a withdrawal came back. The retry marker (written with the money, applyPayoutState) is
 * removed only by the sender that delivered, so watchSentPayouts retries it whatever stops this one.
 * `againMs`: how old another sender's claim must be before this one may send.
 */
async function sendReturnedWithdrawalAlert(
  ctx: CoreContext,
  provider: string,
  w: Pick<WithdrawalRow, 'id' | 'userId' | 'amountCents'>,
  info: { reference: string; status: string; failure: string | null },
  log: FastifyBaseLogger,
  againMs = ONCE_MS,
): Promise<'delivered' | 'failed' | 'ignored'> {
  const returnedAt = ctx.now();
  const returnedReminder = returnedToldKey(w.id);
  // Told already, or being told right now by another tick whose send may still fail: the marker is its to remove.
  if (!(await reminderDue(ctx.db, returnedReminder, returnedAt, againMs, (err) => log.error({ err, withdrawalId: w.id }, 'could not read the reminder; telling ops anyway')))) return 'ignored';
  // A deleted account's money isn't credited back (nobody can use it): it was booked to revenue.
  // Deletion waits for payouts on their way, so this is one that came back after arriving.
  const to = await returnedTo(ctx, w);
  const delivered = to === 'revenue'
    ? await sendReminderAlert(
        ctx.db,
        ctx.alerts,
        [returnedReminder],
        returnedAt,
        {
          severity: 'critical',
          code: 'WITHDRAWAL_RETURNED_TO_REVENUE',
          message: `Withdrawal ${w.id} for ${formatUsd(w.amountCents)} came back (${provider} payout ${info.reference}, ${info.status}${info.failure ? `: ${info.failure}` : ''}), but the player deleted their account: the money was booked to revenue. It is still theirs: find them through the payout at ${provider} and pay it back by hand.`,
          data: { withdrawalId: w.id, userId: w.userId, payoutId: info.reference, status: info.status, failure: info.failure },
        },
        (err) => log.error({ err, withdrawalId: w.id }, 'could not send withdrawal-returned-to-revenue alert'),
      )
    : await sendReminderAlert(
        ctx.db,
        ctx.alerts,
        [returnedReminder],
        returnedAt,
        {
          severity: 'warning',
          code: 'WITHDRAWAL_RETURNED',
          message: `Withdrawal ${w.id} for ${formatUsd(w.amountCents)} did not reach the bank (${info.status}${info.failure ? `: ${info.failure}` : ''}); the money is back in the player's balance`,
          data: { withdrawalId: w.id, userId: w.userId, payoutId: info.reference, status: info.status, failure: info.failure },
        },
        (err) => log.error({ err, withdrawalId: w.id }, 'could not send withdrawal-returned alert'),
      );
  if (delivered) {
    await forgetReminders(ctx.db, [returnedRetryKey(w.id, to), `${RETURNED_RETRY_PREFIX}${w.id}`]).catch(() => undefined);
    return 'delivered';
  }
  return 'failed';
}

/** Retry any return alerts still to tell after the withdrawal had already closed (the send failed, or its sender died). */
async function retryPendingReturnAlerts(ctx: CoreContext, provider: string, log: FastifyBaseLogger): Promise<void> {
  const pending = await ctx.db
    .select({ key: schema.alertReminders.key })
    .from(schema.alertReminders)
    .where(like(schema.alertReminders.key, `${RETURNED_RETRY_PREFIX}%`))
    .orderBy(asc(schema.alertReminders.toldAt), asc(schema.alertReminders.key))
    .limit(10);
  for (const row of pending) {
    const withdrawalId = row.key.slice(RETURNED_RETRY_PREFIX.length).split(':')[0]!;
    const [w] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, withdrawalId));
    if (!w) {
      await forgetReminders(ctx.db, [row.key]).catch(() => undefined);
      continue;
    }
    const res = await sendReturnedWithdrawalAlert(
      ctx,
      provider,
      w,
      { reference: w.reference ?? 'unknown', status: w.payoutStatus ? recordedStatus(w.payoutStatus) : w.status, failure: null },
      log,
      SENDING_MS,
    );
    // Stop on the first delivery failure so an email outage does not stall the tick with serial timeouts. It goes
    // to the back of the line: one that is refused every time must not keep the others from being told.
    if (res === 'failed') {
      await ctx.db.update(schema.alertReminders).set({ toldAt: ctx.now() }).where(eq(schema.alertReminders.key, row.key)).catch((err: unknown) => log.error({ err, withdrawalId }, 'could not move a return alert back in line'));
      break;
    }
  }
}

/** Tests: forget what ops were told about the watch itself (per-withdrawal reminders are per withdrawal). */
export async function resetPayoutWatch(db: CoreContext['db']): Promise<void> {
  await forgetReminders(db, [WATCH_FAILING_SINCE_KEY, WATCH_FAILING_TOLD_KEY]);
}
