import { and, asc, eq, gt, isNotNull, isNull, like, lt, lte, or, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import type { CoreContext } from '@rip/core';
import type { FastifyBaseLogger } from 'fastify';
import { reminderDue, sendReminderAlert } from './reminders';
import type { whopPayments } from './whop';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const REFRESH_WINDOW = 30 * DAY;
const LIMIT = 20;
const ATTEMPT = 'deposit-cost-attempt:';
const MISSING = 'deposit-cost-missing:';

const { deposits, depositCosts, alertReminders } = schema;
const creditedWhop = and(eq(deposits.provider, 'whop'), eq(deposits.status, 'succeeded'));

/** Collect reporting data after the money jobs. Whop's payment read is the only provider call. */
export async function recordDepositCosts(ctx: CoreContext, whop: Pick<ReturnType<typeof whopPayments>, 'paymentCost'>, log: Pick<FastifyBaseLogger, 'error'>): Promise<void> {
  const now = ctx.now();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  // A successful deposit's updatedAt is when it was credited. First reads take priority, with
  // never-attempted deposits first so unreadable payments can't hold up the backfill.
  const due = await ctx.db
    .select({ depositId: deposits.id, paymentId: deposits.providerRef, readAt: depositCosts.readAt })
    .from(deposits)
    .leftJoin(depositCosts, eq(depositCosts.depositId, deposits.id))
    .leftJoin(alertReminders, eq(alertReminders.key, sql`${ATTEMPT} || ${deposits.id}::text`))
    .where(and(
      creditedWhop,
      isNotNull(deposits.providerRef),
      lt(deposits.updatedAt, ago(10 * MINUTE)),
      or(
        and(isNull(depositCosts.depositId), or(isNull(alertReminders.key), lte(alertReminders.toldAt, ago(HOUR)))),
        and(gt(deposits.updatedAt, ago(REFRESH_WINDOW)), lte(depositCosts.readAt, ago(DAY)), or(isNull(alertReminders.key), lte(alertReminders.toldAt, ago(DAY)))),
      ),
    ))
    .orderBy(sql`${depositCosts.readAt} ASC NULLS FIRST`, sql`${alertReminders.toldAt} ASC NULLS FIRST`, asc(deposits.updatedAt), asc(deposits.id))
    .limit(LIMIT);

  for (const { depositId, paymentId, readAt } of due) {
    if (paymentId === null) continue;
    try {
      // Keep the attempt even if Whop refuses or returns unreadable data. The atomic claim also
      // keeps overlapping API processes from making the same read.
      const claimed = await reminderDue(ctx.db, ATTEMPT + depositId, ctx.now(), readAt === null ? HOUR : DAY, (err) => { throw err; });
      if (!claimed) continue;
      const cost = await whop.paymentCost(paymentId);
      const reading = { ...cost, paymentId, readAt: ctx.now() };
      await ctx.db.insert(depositCosts).values({ depositId, ...reading })
        .onConflictDoUpdate({ target: depositCosts.depositId, set: reading });
    } catch (err) {
      // Refused and unanswered calls are also sent to ops by whopErrorAlerts.
      log.error({ err, depositId, paymentId }, 'could not record Whop deposit cost');
    }
  }

  await alertMissingCosts(ctx, log);
  await ctx.db.delete(alertReminders).where(and(like(alertReminders.key, `${ATTEMPT}%`), lt(alertReminders.toldAt, ago(REFRESH_WINDOW))));
}

async function alertMissingCosts(ctx: CoreContext, log: Pick<FastifyBaseLogger, 'error'>): Promise<void> {
  const now = ctx.now();
  const missing = await ctx.db
    .select({ depositId: deposits.id, paymentId: deposits.providerRef })
    .from(deposits)
    .leftJoin(depositCosts, eq(depositCosts.depositId, deposits.id))
    .leftJoin(alertReminders, eq(alertReminders.key, sql`${MISSING} || ${deposits.id}::text`))
    .where(and(creditedWhop, lte(deposits.updatedAt, new Date(now.getTime() - DAY)), isNull(depositCosts.depositId), isNull(alertReminders.key)))
    .orderBy(asc(deposits.updatedAt), asc(deposits.id))
    .limit(LIMIT);
  if (!missing.length) return;

  const claimed = await ctx.db.insert(alertReminders).values(missing.map(({ depositId }) => ({ key: MISSING + depositId, toldAt: now })))
    .onConflictDoNothing({ target: alertReminders.key }).returning({ key: alertReminders.key });
  if (!claimed.length) return;

  const keys = new Set(claimed.map(({ key }) => key));
  const depositsToReport = missing.filter(({ depositId }) => keys.has(MISSING + depositId));
  const listed = depositsToReport.map(({ depositId, paymentId }) => `${depositId} (payment ${paymentId ?? 'unknown'})`).join(', ');
  await sendReminderAlert(ctx.db, ctx.alerts, [...keys], now, {
    severity: 'warning',
    code: 'DEPOSIT_COST_MISSING',
    message: `Whop deposit costs are still missing 24 hours after credit for ${listed}. Check the payments in Whop and the deposit cost job logs (runbook 5.8).`,
    data: { deposits: depositsToReport },
  }, (err) => log.error({ err }, 'could not send missing deposit cost alert'));
}
