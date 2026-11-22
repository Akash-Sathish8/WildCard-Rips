/**
 * Invite-only launch: who may create an account. The ops CLI adds and revokes invites;
 * sign-up checks them (auth.ts `createUser`) while INVITE_ONLY is on.
 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { schema, type DbOrTx } from '@rip/db';
import { inTransaction, writeAudit, type Actor, type CoreContext } from '@rip/core';
import { normalizeEmail } from './auth';

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/**
 * Every email address in a file, whatever its shape: one per line, a CSV export, or the
 * waitlist's KV key listing (`wrangler kv key list` prints JSON with `"name": "email:<addr>"`).
 * Lower-cased, de-duplicated, in first-seen order.
 */
export function parseEmails(text: string): string[] {
  const seen = new Set<string>();
  for (const match of text.matchAll(EMAIL_RE)) seen.add(normalizeEmail(match[0]));
  return [...seen];
}

export interface InviteResult {
  added: string[];
  /** Already invited (and not revoked). */
  existing: string[];
  /** Revoked before: invited again. */
  restored: string[];
}

/** Invite these emails. Idempotent: already-invited emails are left as they are. */
export async function addInvites(ctx: CoreContext, actor: Actor, invitedBy: string, rawEmails: string[]): Promise<InviteResult> {
  const emails = [...new Set(rawEmails.map(normalizeEmail))];
  const result: InviteResult = { added: [], existing: [], restored: [] };
  if (emails.length === 0) return result;
  return inTransaction(ctx.db, async (tx) => {
    const rows = await tx.select().from(schema.invites).where(inArray(schema.invites.email, emails));
    const known = new Map(rows.map((r) => [r.email, r]));
    for (const email of emails) {
      const row = known.get(email);
      if (!row) {
        await tx.insert(schema.invites).values({ email, invitedBy, createdAt: ctx.now() });
        result.added.push(email);
      } else if (row.revokedAt) {
        await tx.update(schema.invites).set({ revokedAt: null, invitedBy }).where(eq(schema.invites.email, email));
        result.restored.push(email);
      } else {
        result.existing.push(email);
      }
    }
    if (result.added.length + result.restored.length > 0) {
      await writeAudit(tx, {
        actor,
        action: 'invites.added',
        entityType: 'invite',
        entityId: invitedBy,
        after: { added: [...result.added], restored: [...result.restored] },
      });
    }
    return result;
  });
}

/** Take an invite back. An account already created with it stays. */
export async function revokeInvite(ctx: CoreContext, actor: Actor, rawEmail: string): Promise<boolean> {
  const email = normalizeEmail(rawEmail);
  return inTransaction(ctx.db, async (tx) => {
    const updated = await tx
      .update(schema.invites)
      .set({ revokedAt: ctx.now() })
      .where(and(eq(schema.invites.email, email), isNull(schema.invites.revokedAt)))
      .returning({ email: schema.invites.email });
    if (updated.length === 0) return false;
    await writeAudit(tx, { actor, action: 'invites.revoked', entityType: 'invite', entityId: email });
    return true;
  });
}

/** Uninvited emails that tried to sign up (auth.ts `recordInviteRequest`), oldest first, without a live invite yet. */
export async function listInviteRequests(db: DbOrTx): Promise<{ email: string; source: string; requestedAt: Date }[]> {
  const rows = await db
    .select({ email: schema.auditLog.entityId, after: schema.auditLog.after, createdAt: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, 'invite.requested'), eq(schema.auditLog.entityType, 'invite')))
    .orderBy(schema.auditLog.createdAt);
  if (rows.length === 0) return [];
  const invited = await db
    .select({ email: schema.invites.email })
    .from(schema.invites)
    .where(and(inArray(schema.invites.email, rows.map((r) => r.email)), isNull(schema.invites.revokedAt)));
  const live = new Set(invited.map((r) => r.email));
  return rows
    .filter((r) => !live.has(r.email))
    .map((r) => ({ email: r.email, source: (r.after as { source?: string } | null)?.source ?? 'email', requestedAt: r.createdAt }));
}

export async function listInvites(db: DbOrTx, filter: 'pending' | 'accepted' | 'revoked' | 'all' = 'all') {
  const rows = await db.select().from(schema.invites).orderBy(desc(schema.invites.createdAt));
  return rows.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'revoked') return r.revokedAt !== null;
    if (r.revokedAt) return false;
    return filter === 'accepted' ? r.acceptedAt !== null : r.acceptedAt === null;
  });
}
