/**
 * Card-testing controls on failed card attempts (review #25). These count declines only: they never
 * cap how much anyone deposits or spends.
 * - The client only ever sees "Card declined."; the processor's reason is logged and kept here.
 * - 3 declines on one deposit close it (a new deposit starts fresh).
 * - 5 declines for one user in 24 hours: no more card attempts that day, a payments hold, and ops
 *   get a critical alert.
 */
import type { FastifyBaseLogger } from 'fastify';
import { and, eq, gt, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { DomainError, failDeposit, placeHold, inTransaction, type CoreContext } from '@rip/core';

export const DECLINES_PER_DEPOSIT = 3;
export const DECLINES_PER_DAY = 5;
const DAY_MS = 86_400_000;
export const CARD_DECLINED = 'Card declined.';
export const TOO_MANY_DECLINES_REASON = 'too many declined cards';

async function declinesToday(ctx: CoreContext, userId: string): Promise<number> {
  const since = new Date(ctx.now().getTime() - DAY_MS);
  const [row] = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.paymentDeclines)
    .where(and(eq(schema.paymentDeclines.userId, userId), gt(schema.paymentDeclines.createdAt, since)));
  return row?.n ?? 0;
}

/** Before charging a card: refuse once the user hit the daily decline cap. */
export async function assertCardAttemptsLeft(ctx: CoreContext, userId: string): Promise<void> {
  if ((await declinesToday(ctx, userId)) >= DECLINES_PER_DAY) {
    throw new DomainError('RATE_LIMITED', 'Too many declined cards today. Try again tomorrow.');
  }
}

/**
 * A charge was declined: record it, apply the caps, and return the error for the client (generic
 * text; whether the deposit is now closed).
 */
export async function recordDecline(
  ctx: CoreContext,
  log: FastifyBaseLogger,
  p: { userId: string; depositId: string; provider: string; reason: string },
): Promise<DomainError> {
  log.warn({ depositId: p.depositId, userId: p.userId, provider: p.provider, reason: p.reason }, 'card declined');
  await ctx.db.insert(schema.paymentDeclines).values({
    userId: p.userId,
    depositId: p.depositId,
    provider: p.provider,
    reason: p.reason.slice(0, 500),
    createdAt: ctx.now(),
  });
  const [onDeposit] = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.paymentDeclines)
    .where(eq(schema.paymentDeclines.depositId, p.depositId));
  const depositClosed = (onDeposit?.n ?? 0) >= DECLINES_PER_DEPOSIT;
  if (depositClosed) await failDeposit(ctx, p.depositId, TOO_MANY_DECLINES_REASON);

  const today = await declinesToday(ctx, p.userId);
  if (today >= DECLINES_PER_DAY) {
    const held = await inTransaction(ctx.db, (tx) =>
      placeHold(tx, { type: 'system', name: 'card-declines' }, p.userId, `card declines: ${today} in 24 hours`, ctx.now()),
    );
    if (held) {
      await ctx.alerts.send({
        severity: 'critical',
        code: 'CARD_TESTING_SUSPECTED',
        message: `${today} declined cards in 24 hours from one user. Card attempts stop for the day and the user is on a payments hold; check them, then \`ops user:release\` if it is fine.`,
        data: { userId: p.userId, depositId: p.depositId, declines: today },
      });
    }
  }
  return new DomainError('PAYMENT_DECLINED', CARD_DECLINED, { depositId: p.depositId, depositClosed });
}
