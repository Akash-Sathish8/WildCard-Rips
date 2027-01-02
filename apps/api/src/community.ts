import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { DomainError, enabledCategoriesFor, getVault, inTransaction, isDemoAccount, isUniqueViolation, writeAudit, type CoreContext } from '@rip/core';
import type { UserRow } from './auth';

/** 3 to 20 of a-z, 0-9, "_" and ".", with no dot at either end and no two dots in a row. */
export const USERNAME_RE = /^(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9_.]{3,20}$/;

/** Names that could pass for staff or the app itself. Matched after dots and underscores are removed, with and without digits read as letters. */
const RESERVED = [
  'admin', 'administrator', 'root', 'support', 'help', 'staff', 'mod', 'moderator', 'official', 'team',
  'wildcard', 'wildcardrips', 'rip', 'rips', 'system', 'security', 'billing', 'payments', 'apple', 'google',
  'null', 'undefined', 'me', 'you', 'everyone', 'anonymous', 'deleted', 'test', 'owner', 'ceo', 'founder',
];

/** A short, basic block list; App Review wants UGC filtered and reportable (guideline 1.2). */
const BLOCKED_ANYWHERE = [
  'fuck', 'shit', 'cunt', 'bitch', 'pussy', 'whore', 'slut', 'nigger', 'nigga', 'faggot', 'retard', 'nazi', 'hitler',
  'kike', 'tranny', 'chink', 'porn', 'penis', 'vagina', 'rapist',
];
/** Only blocked as the whole name, since they hide inside ordinary words ("grape", "spicy", "analyst"). */
const BLOCKED_EXACT = ['dick', 'cock', 'cum', 'anal', 'sex', 'rape', 'spic', 'fag', 'ass', 'tits', 'nude', 'nudes'];

/** Lower-case and check a requested username. Throws a VALIDATION or USERNAME_NOT_ALLOWED error. */
export function normalizeUsername(raw: string): string {
  const name = raw.trim().replace(/^@/, '').toLowerCase();
  if (!USERNAME_RE.test(name)) {
    throw new DomainError('VALIDATION', 'Use 3 to 20 letters, numbers, _ or .', { field: 'username' });
  }
  const squashed = name.replace(/[._]/g, '');
  const leet = squashed.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');
  if (RESERVED.includes(squashed) || RESERVED.includes(leet) || BLOCKED_EXACT.includes(leet) || BLOCKED_ANYWHERE.some((w) => squashed.includes(w) || leet.includes(w))) {
    throw new DomainError('USERNAME_NOT_ALLOWED', 'That username isn’t available.', { field: 'username' });
  }
  return name;
}

/** The player's row as it is now, held until the transaction ends: a choice and a removal by ops wait for each other. */
export async function lockUser(tx: Tx, id: string): Promise<UserRow> {
  const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, id)).for('update');
  if (!row || row.deletedAt) throw new DomainError('NOT_FOUND', 'No such account.');
  return row;
}

/** `user` is the row `lockUser` returned in this transaction. */
export async function setUsername(tx: Tx, user: UserRow, raw: string): Promise<UserRow> {
  const username = normalizeUsername(raw);
  if (user.username === username) return user;
  try {
    const [row] = await tx.update(schema.users).set({ username }).where(eq(schema.users.id, user.id)).returning();
    await writeAudit(tx, {
      actor: { type: 'user', userId: user.id },
      action: 'username.set',
      entityType: 'user',
      entityId: user.id,
      before: { username: user.username },
      after: { username },
    });
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) throw new DomainError('USERNAME_TAKEN', 'That username is taken.', { field: 'username' });
    throw err;
  }
}

/** A player's own choice of name. One ops took from them (user:rename, user:clear-username) isn't theirs to take again; ops can give it back. */
export async function chooseUsername(ctx: CoreContext, userId: string, raw: string): Promise<UserRow> {
  const username = normalizeUsername(raw);
  return inTransaction(ctx.db, async (tx) => {
    const user = await lockUser(tx, userId);
    if (user.username === username) return user;
    const [removed] = await tx
      .select({ id: schema.auditLog.id })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.entityType, 'user'),
          eq(schema.auditLog.entityId, user.id),
          inArray(schema.auditLog.action, ['ops.username_renamed', 'ops.username_cleared']),
          sql`${schema.auditLog.before}->>'username' = ${username}`,
        ),
      )
      .limit(1);
    if (removed) throw new DomainError('USERNAME_NOT_ALLOWED', 'That username isn’t available.', { field: 'username' });
    return setUsername(tx, user, username);
  });
}

export async function setCollectionVisibility(ctx: CoreContext, user: UserRow, isPublic: boolean): Promise<UserRow> {
  if (isPublic && !user.username) {
    throw new DomainError('INVALID_STATE', 'Choose a username first.', { field: 'username' });
  }
  const [row] = await ctx.db.update(schema.users).set({ collectionPublic: isPublic }).where(eq(schema.users.id, user.id)).returning();
  return row!;
}

async function findByUsername(ctx: CoreContext, raw: string) {
  const name = raw.trim().replace(/^@/, '').toLowerCase();
  if (!USERNAME_RE.test(name)) return null;
  const [row] = await ctx.db
    .select({ id: schema.users.id, username: schema.users.username, collectionPublic: schema.users.collectionPublic })
    .from(schema.users)
    .where(and(sql`lower(${schema.users.username}) = ${name}`, isNull(schema.users.deletedAt), isNull(schema.users.blockedAt)));
  return row ?? null;
}

/**
 * Someone's collection, if they made it public. Private and unknown look the same (404), so
 * the endpoint can't be used to find out who has an account. Only the bottle, its rarity and
 * the pack it came from are shown: no prices paid, sell-back offers or fairness proofs. Items from a
 * category this viewer can't see (hidden, or off in their region) are left out, and out of the total.
 */
export async function publicCollection(ctx: CoreContext, raw: string, viewer: { userId: string | null; region: string | null }) {
  const owner = await findByUsername(ctx, raw);
  if (!owner?.collectionPublic) throw new DomainError('NOT_FOUND', 'No public collection with that username.');
  const categoryIds = (await enabledCategoriesFor(ctx, viewer.region, viewer.userId)).map((c) => c.id);
  const [vault, demo] = await Promise.all([getVault(ctx, owner.id, { categoryIds }), isDemoAccount(ctx.db, owner.id)]);
  return {
    username: owner.username!,
    // A demo account's shelves are play money: the page says so, so nobody takes them for real wins.
    demo,
    items: vault.items.map((p) => ({ id: p.id, item: p.item, rarity: p.rarity, packName: p.packName })),
    totalValueCents: vault.totalValueCents,
  };
}

export const REPORT_REASONS = ['offensive_username', 'impersonation', 'spam', 'other'] as const;

/** Logged for a person to review (audit row + alert). Reporting yourself or a private profile is refused. */
export async function reportUser(ctx: CoreContext, reporter: UserRow, raw: string, reason: (typeof REPORT_REASONS)[number], note?: string) {
  const target = await findByUsername(ctx, raw);
  if (!target?.collectionPublic) throw new DomainError('NOT_FOUND', 'No public collection with that username.');
  if (target.id === reporter.id) throw new DomainError('INVALID_STATE', 'You can’t report yourself.');
  const reportId = randomUUID().slice(0, 8);
  await writeAudit(ctx.db, {
    actor: { type: 'user', userId: reporter.id },
    action: 'user.reported',
    entityType: 'user',
    entityId: target.id,
    after: { username: target.username, reason, note: note ?? null, reportId },
  });
  await ctx.alerts.send({
    severity: 'warning',
    code: 'USER_REPORTED',
    message: `@${target.username} was reported (${reason}). ${note ? `The note is in \`ops reports\`, under ${reportId}.` : 'No note.'}`,
    data: { targetUserId: target.id, reporterUserId: reporter.id, reason, reportId, noteLength: note?.length ?? 0 },
  });
}


