import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { schema } from '@rip/db';
import { inTransaction, type CoreContext } from '../context';
import { DomainError } from '../errors';

/**
 * A deposit's wallet charges, each written before the processor is asked. A page that reloaded, or a
 * server that died, mid-charge can still say how it stands:
 *  - in_flight: asked, or the processor is still deciding;
 *  - declined: nothing was taken, and the deposit can be paid again;
 *  - unknown: no clear answer. Settled only by what the processor reports later (its webhook, the
 *    deposit watch), never guessed;
 *  - paid: taken. The webhook credits the deposit.
 */
export type ChargeStatus = (typeof schema.chargeStatus.enumValues)[number];
/** Why nothing was taken: refused by the processor or bank, turned away as too busy, or never sent. */
export type ChargeDecline = 'declined' | 'busy' | 'not_sent';

/** The processor answers well within this (the call gives up at 20 s): later, whoever asked is gone. */
export const CHARGE_ANSWER_MS = 60_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A charge of this deposit that took the money, or may have: nothing else may charge for it. */
export async function hasLiveCharge(db: CoreContext['db'], depositId: string): Promise<boolean> {
  const [live] = await db
    .select({ id: schema.depositCharges.id })
    .from(schema.depositCharges)
    .where(and(eq(schema.depositCharges.depositId, depositId), ne(schema.depositCharges.status, 'declined')))
    .limit(1);
  return live !== undefined;
}

/** Write a charge down before it is sent. Throws, and nothing may be sent, while another may have taken the money. */
export async function beginCharge(ctx: CoreContext, p: { depositId: string; chargeId?: string }): Promise<string> {
  return inTransaction(ctx.db, async (tx) => {
    // One at a time: two sent together are told apart here.
    const [dep] = await tx.select({ status: schema.deposits.status }).from(schema.deposits).where(eq(schema.deposits.id, p.depositId)).for('update');
    if (dep?.status !== 'pending') throw new DomainError('INVALID_STATE', 'This deposit is already settled.');
    if (await hasLiveCharge(tx, p.depositId)) {
      throw new DomainError('PAYMENT_UNCONFIRMED', "We couldn't confirm that payment yet. If it went through, it's added within 10 minutes.");
    }
    const [row] = await tx
      .insert(schema.depositCharges)
      .values({ id: p.chargeId, depositId: p.depositId, createdAt: ctx.now(), updatedAt: ctx.now() })
      .onConflictDoNothing({ target: schema.depositCharges.id })
      .returning({ id: schema.depositCharges.id });
    // A charge already declined, sent again under its own name.
    if (!row) throw new DomainError('VALIDATION', 'That payment was already tried. Try again.');
    return row.id;
  });
}

/**
 * How a charge ended. Safe to repeat and in any order: a late "no answer" or decline never undoes what
 * is known, and paid stands whatever came before. `chargeId` may be the processor's echo of ours:
 * anything else changes nothing.
 */
export async function settleCharge(
  ctx: CoreContext,
  p: { depositId: string; chargeId: string | null | undefined; status: 'declined'; reason: ChargeDecline } | { depositId: string; chargeId: string | null | undefined; status: 'unknown' | 'paid' },
): Promise<void> {
  if (!p.chargeId || !UUID_RE.test(p.chargeId)) return;
  const c = schema.depositCharges;
  await ctx.db
    .update(c)
    .set({ status: p.status, reason: p.status === 'declined' ? p.reason : null, updatedAt: ctx.now() })
    .where(and(eq(c.id, p.chargeId), eq(c.depositId, p.depositId), p.status === 'paid' ? ne(c.status, 'paid') : inArray(c.status, ['in_flight', 'unknown'])));
}

/** The deposit's latest charge, as it stands now. */
export async function latestCharge(ctx: CoreContext, depositId: string): Promise<{ id: string; status: ChargeStatus; reason: string | null } | null> {
  const c = schema.depositCharges;
  const [row] = await ctx.db.select().from(c).where(eq(c.depositId, depositId)).orderBy(desc(c.createdAt)).limit(1);
  if (!row) return null;
  const unanswered = row.status === 'in_flight' && ctx.now().getTime() - row.createdAt.getTime() >= CHARGE_ANSWER_MS;
  return { id: row.id, status: unanswered ? 'unknown' : row.status, reason: row.reason };
}
