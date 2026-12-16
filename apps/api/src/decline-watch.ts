/**
 * Jobs tick: card payments that never arrive.
 *
 * A card is charged inside Whop's checkout, so a decline never passes through our Whop client (and
 * its refusal alerts): the payment.failed webhook only writes the reason on the deposit, and the
 * player sees Whop's message and leaves. One player's declined card is normal. Many players
 * declined while nobody's payment goes through is not: Whop flagging the account, 3-D Secure
 * failing in an app's browser, a broken checkout. That is money that never moved (CLAUDE.md rule
 * 2), so ops hear it: once, and again every two hours while it lasts.
 */
import { and, gte, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import type { CoreContext } from '@rip/core';

/** How far back each tick looks. */
export const DECLINE_WINDOW_MS = 30 * 60_000;
/** Different players declined in the window, with no deposit paid, before ops hear. */
export const DECLINED_PLAYERS = 5;
const AGAIN_MS = 2 * 60 * 60_000;

export function declineWatch(): (ctx: CoreContext) => Promise<{ declinedPlayers: number; paid: number; alerted: boolean }> {
  let alertedAt = Number.NEGATIVE_INFINITY;
  return async (ctx) => {
    const now = ctx.now().getTime();
    const since = new Date(now - DECLINE_WINDOW_MS);
    const d = schema.deposits;
    const declinedWhere = sql`${d.status} <> 'succeeded' and ${d.failureReason} is not null`;
    const [row] = await ctx.db
      .select({
        declinedPlayers: sql<number>`(count(distinct ${d.userId}) filter (where ${declinedWhere}))::int`,
        paid: sql<number>`(count(*) filter (where ${d.status} = 'succeeded'))::int`,
      })
      .from(d)
      .where(gte(d.updatedAt, since));
    const declinedPlayers = row?.declinedPlayers ?? 0;
    const paid = row?.paid ?? 0;
    if (declinedPlayers < DECLINED_PLAYERS || paid > 0 || now - alertedAt < AGAIN_MS) return { declinedPlayers, paid, alerted: false };
    const reasons = await ctx.db
      .select({ reason: d.failureReason, n: sql<number>`count(*)::int` })
      .from(d)
      .where(and(gte(d.updatedAt, since), declinedWhere))
      .groupBy(d.failureReason)
      .orderBy(sql`count(*) desc`)
      .limit(3);
    alertedAt = now;
    await ctx.alerts.send({
      severity: 'critical',
      code: 'DEPOSITS_DECLINING',
      message: `${declinedPlayers} players had card payments declined in the last 30 minutes and no deposit went through. Check Whop (account status, payments) and try a deposit yourself. Most common: ${reasons.map((r) => `"${(r.reason ?? '').slice(0, 80)}" (${r.n})`).join(', ')}.`,
      data: { declinedPlayers, windowMinutes: DECLINE_WINDOW_MS / 60_000, reasons: reasons.map((r) => ({ reason: (r.reason ?? '').slice(0, 200), n: r.n })) },
    });
    return { declinedPlayers, paid, alerted: true };
  };
}
