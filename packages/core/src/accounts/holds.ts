/**
 * Payments holds and blocks. A hold stops money and bottles leaving: no withdrawal request or
 * payout, no shipment request or dispatch, no card charge. Play (rips, sell-backs) goes on.
 * A refund or chargeback of a credited deposit, repeated card declines, `ops user:hold` and
 * `ops user:block` set it; only `ops user:release` lifts it.
 */
import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, type Actor, type CoreContext, type DbOrTx, type Tx } from '../context';
import { DomainError } from '../errors';

export interface HoldState {
  blockedAt: Date | null;
  paymentsHoldAt: Date | null;
  holdReason: string | null;
  deletedAt: Date | null;
}

export async function holdStateOf(db: DbOrTx, userId: string): Promise<HoldState | null> {
  const [u] = await db
    .select({
      blockedAt: schema.users.blockedAt,
      paymentsHoldAt: schema.users.paymentsHoldAt,
      holdReason: schema.users.holdReason,
      deletedAt: schema.users.deletedAt,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  return u ?? null;
}

/** "BLOCKED", "HOLD" or "" for ops listings. */
export const holdLabel = (s: Pick<HoldState, 'blockedAt' | 'paymentsHoldAt'>): string => (s.blockedAt ? 'BLOCKED' : s.paymentsHoldAt ? 'HOLD' : '');

/**
 * Refuse when the owner is blocked or on hold. `self` words it for the user asking; `ops` for an
 * operator about to pay or ship (and says how to release).
 */
export async function assertNoHold(db: DbOrTx, userId: string, who: 'self' | 'ops'): Promise<void> {
  const s = await holdStateOf(db, userId);
  if (!s) throw new DomainError('NOT_FOUND', 'User not found');
  if (s.blockedAt) {
    throw new DomainError('ACCOUNT_BLOCKED', who === 'self' ? 'This account is blocked. Contact support.' : 'The owner is blocked. Nothing leaves until ops unblock and release them.', {
      userId,
    });
  }
  if (s.paymentsHoldAt) {
    throw new DomainError(
      'PAYMENTS_HOLD',
      who === 'self' ? 'Your account is on hold. Contact support.' : `The owner is on hold (${s.holdReason ?? 'no reason given'}). Run ops user:release first.`,
      { userId, ...(who === 'ops' ? { holdReason: s.holdReason } : {}) },
    );
  }
}

export interface OpenHold {
  /** Every reason since the last release, oldest first. Empty when the user isn't on hold. */
  reasons: { at: Date; reason: string }[];
  /** Names exactly these reasons: another one, or a later hold, has another code. Null when not on hold. */
  code: string | null;
}

/** The current hold, with every reason it stands for (`users.hold_reason` keeps only the first). */
export async function openHold(db: DbOrTx, userId: string): Promise<OpenHold> {
  const s = await holdStateOf(db, userId);
  if (!s?.paymentsHoldAt) return { reasons: [], code: null };
  const all = await db
    .select({ id: schema.auditLog.id, action: schema.auditLog.action, reason: schema.auditLog.reason, after: schema.auditLog.after, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, 'user'), eq(schema.auditLog.entityId, userId), inArray(schema.auditLog.action, ['user.payments_hold', 'user.payments_released'])))
    .orderBy(asc(schema.auditLog.id));
  const rows = all.slice(all.map((r) => r.action).lastIndexOf('user.payments_released') + 1);
  const reasons = rows.map((r) => ({ id: String(r.id), at: r.at, reason: r.reason ?? 'no reason given' }));
  // The hold itself has no audit row (the first row only added to it, or there is none): the user's row has its reason.
  if (!rows[0] || (rows[0].after as { added?: boolean } | null)?.added) {
    reasons.unshift({ id: `held:${s.paymentsHoldAt.getTime()}`, at: s.paymentsHoldAt, reason: s.holdReason ?? 'no reason given' });
  }
  const code = createHash('sha256').update(reasons.map((r) => r.id).join(',')).digest('hex').slice(0, 8);
  return { reasons: reasons.map(({ at, reason }) => ({ at, reason })), code };
}

/**
 * Put a user on hold inside the caller's transaction. Keeps an earlier hold (and its reason), and
 * records this reason too (`openHold`). Returns true if newly held.
 */
export async function placeHold(tx: Tx, actor: Actor, userId: string, reason: string, now: Date): Promise<boolean> {
  // The row's lock, held already or not: a release running now either sees this reason or comes before it.
  await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('no key update');
  const held = await tx
    .update(schema.users)
    .set({ paymentsHoldAt: now, holdReason: reason.slice(0, 500) })
    .where(and(eq(schema.users.id, userId), isNull(schema.users.paymentsHoldAt)))
    .returning({ id: schema.users.id });
  await writeAudit(tx, { actor, action: 'user.payments_hold', entityType: 'user', entityId: userId, reason, ...(held.length ? {} : { after: { added: true } }) });
  return held.length > 0;
}

export async function holdUser(ctx: CoreContext, actor: Actor, userId: string, reason: string): Promise<boolean> {
  return inTransaction(ctx.db, (tx) => placeHold(tx, actor, userId, reason, ctx.now()));
}

/**
 * Lift a hold, for every reason it was placed. A blocked user stays blocked. Returns false if there
 * was no hold. `code`: the hold the caller checked (`openHold`); refused, listing the reasons, when
 * it isn't the one there now. An operator's release always passes it, null when they gave none.
 */
export async function releaseHold(ctx: CoreContext, actor: Actor, userId: string, opts: { code?: string | null } = {}): Promise<boolean> {
  return inTransaction(ctx.db, async (tx) => {
    const [before] = await tx
      .select({ at: schema.users.paymentsHoldAt, reason: schema.users.holdReason })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .for('update');
    if (!before?.at) return false;
    const open = await openHold(tx, userId);
    if (opts.code !== undefined && open.code !== opts.code) {
      const list = open.reasons.map((r) => `  ${r.at.toISOString().slice(0, 10)}  ${r.reason}`).join('\n');
      throw new DomainError('INVALID_STATE', `${opts.code ? `Code ${opts.code} is for another hold: this one changed since. ` : ''}Releasing lifts every reason, ${open.reasons.length} now:\n${list}\nCheck each one, then release with this hold's code: ${open.code}`);
    }
    await tx.update(schema.users).set({ paymentsHoldAt: null, holdReason: null }).where(eq(schema.users.id, userId));
    await writeAudit(tx, { actor, action: 'user.payments_released', entityType: 'user', entityId: userId, before: { holdReason: before.reason, reasons: open.reasons.map((r) => r.reason) } });
    return true;
  });
}

/**
 * Block a user: no sign-in, collection hidden, sessions ended, and a payments hold, all in one
 * transaction. Their requested withdrawals and shipments stay in the queues, held: payouts and
 * dispatch refuse a blocked owner until ops unblock and release them (or reject/cancel them).
 */
export async function blockUser(
  ctx: CoreContext,
  actor: Actor,
  userId: string,
  reason: string,
): Promise<{ heldWithdrawals: number; heldShipments: number }> {
  return inTransaction(ctx.db, async (tx) => {
    const now = ctx.now();
    await tx.update(schema.users).set({ blockedAt: now, collectionPublic: false }).where(eq(schema.users.id, userId));
    await placeHold(tx, actor, userId, `blocked: ${reason}`, now);
    await tx
      .update(schema.sessions)
      .set({ revokedAt: now })
      .where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt)));
    const [w] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.withdrawals)
      .where(and(eq(schema.withdrawals.userId, userId), eq(schema.withdrawals.status, 'requested')));
    const [s] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.shipments)
      .where(and(eq(schema.shipments.userId, userId), eq(schema.shipments.status, 'requested')));
    const held = { heldWithdrawals: w?.n ?? 0, heldShipments: s?.n ?? 0 };
    await writeAudit(tx, { actor, action: 'ops.user_blocked', entityType: 'user', entityId: userId, reason, after: held });
    return held;
  });
}
