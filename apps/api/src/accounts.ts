/**
 * Closing an account, and moving one to another email address. Each is one path whoever asks: the
 * player in the app (routes.ts) or an operator for them (ops/commands.ts).
 */
import { and, eq, ne } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import { schema } from '@rip/db';
import {
  assertConfirmed,
  assertNotDemoAccount,
  confirmationCode,
  decryptSecret,
  DomainError,
  openHold,
  inTransactionOrDryRun,
  isUniqueViolation,
  placeHold,
  writeAudit,
  type Actor,
  type CoreContext,
  type DbOrTx,
  type DeletionExpectation,
} from '@rip/core';
import { decodeAppleRefreshToken, deleteAccount, normalizeEmail, removeSignIns, assertPlayersAccount, type DeletedAccount, type OperatorClosing } from './auth';
import { DEMO_EMAIL_DOMAIN } from './demo';
import { closeOpenDeposits } from './deposit-credit';
import type { AppleTokenClient } from './identity';
import { NamePart } from './profile';
import { RENAMED_BANK } from './whop';

interface AppleDeps {
  appleTokens?: AppleTokenClient | null;
  log: Pick<FastifyBaseLogger, 'error'>;
}

/** The change has been made either way; a token Apple wouldn't revoke is an ops follow-up. */
async function revokeAppleTokens(ctx: CoreContext, userId: string, encrypted: string[], deps: AppleDeps): Promise<void> {
  for (const enc of encrypted) {
    try {
      if (!deps.appleTokens) throw new Error('Sign in with Apple key is not configured');
      const refresh = decodeAppleRefreshToken(decryptSecret(enc, ctx.seedKey));
      await deps.appleTokens.revoke(refresh.token, refresh.clientId);
    } catch (err) {
      deps.log.error({ err }, 'Apple token revocation failed');
      await ctx.alerts.send({ severity: 'warning', code: 'APPLE_REVOKE_FAILED', message: 'Could not revoke an Apple token for an account that was closed or moved to another email', data: { userId } });
    }
  }
}

/** Close an account for good: what it holds is given up, its details are cleared, and its open checkouts are closed. */
export async function closeAccount(
  ctx: CoreContext,
  userId: string,
  expect: DeletionExpectation,
  deps: AppleDeps & { operator?: OperatorClosing & Required<Pick<OperatorClosing, 'confirmed'>> },
): Promise<DeletedAccount> {
  const deleted = await deleteAccount(ctx, userId, expect, deps.operator);
  // Close unpaid deposits: a checkout link paid after this is refunded when its webhook arrives.
  await closeOpenDeposits(ctx, userId);
  await revokeAppleTokens(ctx, userId, deleted.appleRefreshTokens, deps);
  return deleted;
}

export interface WaitingToLeave {
  withdrawals: Array<typeof schema.withdrawals.$inferSelect>;
  shipments: Array<{ s: typeof schema.shipments.$inferSelect; item: typeof schema.items.$inferSelect }>;
}

/** An account's withdrawals not paid yet and parcels not sent yet, oldest first. */
export async function waitingToLeave(db: DbOrTx, userId: string): Promise<WaitingToLeave> {
  const { withdrawals: w, shipments: s, items } = schema;
  return {
    withdrawals: await db.select().from(w).where(and(eq(w.userId, userId), eq(w.status, 'requested'))).orderBy(w.createdAt, w.id),
    shipments: await db
      .select({ s, item: items })
      .from(s)
      .innerJoin(items, eq(items.id, s.itemId))
      .where(and(eq(s.userId, userId), eq(s.status, 'requested')))
      .orderBy(s.createdAt, s.id),
  };
}

export interface MovedEmail {
  from: string;
  to: string;
  /** Apple and Google sign-ins that were unlinked. */
  unlinked: Array<'apple' | 'google'>;
  /** Everything the account is on hold for now, this move last. */
  holdReasons: string[];
  /** It was blocked before the move. */
  wasBlocked: boolean;
  /** They have a sub-account at Whop, which still has the old address. */
  atWhop: boolean;
  /** Stays queued while the account is blocked and on hold, and goes ahead once it isn't. */
  waiting: WaitingToLeave;
  /** Names this account, both addresses and everything above: the real run needs it from the dry run. */
  code: string;
}

/**
 * Ops (user:move-email): the player lost the old address, and a person checked who they are
 * (`checked` says how). Whoever holds the new address gets the account, so:
 *  - every other way in goes: sessions, codes, the password, and Apple and Google links. Those were
 *    linked through the old address and would sign in without it (the player links again with a
 *    Google or Apple account on the new address);
 *  - the account is blocked and on hold, so nobody plays with it and no money or parcel leaves
 *    while the old address has time to object. A person unblocks and releases it after;
 *  - staff, demo and App Review accounts are refused;
 *  - an account already on hold or blocked can be moved, but only as the dry run showed it: a hold,
 *    a block, a sign-in link, a withdrawal or a shipment that came since is another code, and refused.
 */
export async function moveAccountEmail(
  ctx: CoreContext,
  actor: Actor,
  input: { userId: string; from: string; to: string; checked: string; /** Addresses with their own way in (App Review's fixed code). */ reserved: string[] },
  deps: AppleDeps & { dryRun?: boolean; /** From the dry run. */ code?: string },
): Promise<MovedEmail> {
  const to = normalizeEmail(input.to);
  if (!z.string().email().max(254).safeParse(to).success) throw new DomainError('VALIDATION', `"${input.to}" is not an email address`);
  const reserved = input.reserved.map(normalizeEmail);
  if (reserved.includes(to) || to.endsWith(`@${DEMO_EMAIL_DOMAIN}`) || to.endsWith('.invalid')) {
    throw new DomainError('VALIDATION', 'That is one of our own addresses, not a player\'s');
  }
  const inUse = () => new DomainError('INVALID_STATE', `${to} already belongs to an account. Nothing was changed.`);
  const { moved, appleRefreshTokens } = await inTransactionOrDryRun(ctx.db, deps.dryRun === true, async (tx) => {
    const now = ctx.now();
    // The row first, as every sign-in takes it: one in progress finishes before this (and is ended
    // below) or starts over after it, when the old address no longer leads here.
    const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, input.userId)).for('update');
    if (!user || user.deletedAt) throw new DomainError('NOT_FOUND', 'No such account.');
    if (user.email !== input.from) throw new DomainError('INVALID_STATE', `This account's email just became ${user.email}. Nothing was changed.`);
    if (to === user.email) throw new DomainError('VALIDATION', `The account already uses ${to}`);
    assertPlayersAccount(user, reserved);
    await assertNotDemoAccount(tx, user.id);
    const [taken] = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, to));
    // An Apple or Google account with that address that signs in to someone else's account.
    const [linkedElsewhere] = await tx
      .select({ id: schema.authIdentities.id })
      .from(schema.authIdentities)
      .where(and(eq(schema.authIdentities.email, to), ne(schema.authIdentities.userId, user.id)));
    if (taken || linkedElsewhere) throw inUse();

    const links = await tx
      .select({ id: schema.authIdentities.id, provider: schema.authIdentities.provider })
      .from(schema.authIdentities)
      .where(eq(schema.authIdentities.userId, user.id))
      .orderBy(schema.authIdentities.id);
    const waiting = await waitingToLeave(tx, user.id);
    const queued = [waiting.withdrawals.map((w) => w.id), waiting.shipments.map(({ s }) => s.id)];
    const code = confirmationCode('move-email', user.id, user.email, to, links, (await openHold(tx, user.id)).code, user.blockedAt, user.whopAccountId, queued);
    if (!deps.dryRun) assertConfirmed(deps.code, code, 'account');
    const appleRefreshTokens = await removeSignIns(tx, user);
    await tx.update(schema.users).set({ email: to, passwordHash: null, blockedAt: user.blockedAt ?? now }).where(eq(schema.users.id, user.id));
    await placeHold(tx, actor, user.id, 'moved to a new email', now);
    const unlinked = links.map((l) => l.provider);
    await writeAudit(tx, {
      actor,
      action: 'ops.email_moved',
      entityType: 'user',
      entityId: user.id,
      before: { email: user.email },
      after: { email: to, unlinked },
      reason: input.checked,
    });
    const moved: MovedEmail = { from: user.email, to, unlinked, holdReasons: (await openHold(tx, user.id)).reasons.map((r) => r.reason), wasBlocked: user.blockedAt !== null, atWhop: user.whopAccountId !== null, waiting, code };
    return { moved, appleRefreshTokens };
  }).catch((err: unknown) => {
    // Someone signed up with the new address while this ran.
    if (isUniqueViolation(err)) throw inUse();
    throw err;
  });
  if (deps.dryRun) return moved;
  await revokeAppleTokens(ctx, input.userId, appleRefreshTokens, deps);
  // The whole team hears of every move, so an unexpected one is noticed.
  await ctx.alerts.send({
    severity: 'warning',
    code: 'ACCOUNT_EMAIL_MOVED',
    message: `An account was moved from ${moved.from} to ${moved.to}. Identity check: ${input.checked}. It is blocked and on hold: if the old address objects, or this wasn't expected, keep it that way and look.`,
    data: { userId: input.userId },
  });
  return moved;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/['’]/g, '').toLowerCase();
const wordsOf = (text: string) => plain(text).split(/[^\p{L}]+/u).filter(Boolean);
/** Whether `text` has any part of these names in it as a word (not a lone initial), or a whole name run together. */
export function mentionsName(text: string, names: string[]): boolean {
  const said = new Set([...wordsOf(text), ...wordsOf(text.replace(/['’]/g, ' '))]);
  const parts = names.flatMap((n) => [...wordsOf(n), ...wordsOf(n.replace(/['’]/g, ' '))]).filter((w) => !/^[a-z]$/.test(w));
  return parts.some((w) => said.has(w)) || names.some((n) => wordsOf(n).length > 1 && wordsOf(text).join('').includes(wordsOf(n).join('')));
}

/**
 * Ops (user:legal-name): a verified name is wrong, and a person compared it with the name on the ID
 * Whop checked (`checked` says how). Players can't change a verified name themselves: banks are saved
 * under it. A typed-in bank saved before was given to Whop under the old name, so it stops being where
 * withdrawals go: the player saves it again, and waits 48 hours. (One linked with Plaid has no name of ours.)
 * Not for an account blocked or on hold: that is settled first. The names stay out of the audit log and the alert.
 */
export async function correctLegalName(
  ctx: CoreContext,
  actor: Actor,
  input: { userId: string; first: string; last: string; checked: string; reserved: string[] },
  deps: { dryRun?: boolean; /** From the dry run. */ code?: string },
): Promise<{ email: string; from: string; to: string; first: string; last: string; /** The typed-in bank they have to save again. */ bank: string | null; code: string }> {
  const [first, last] = [NamePart.safeParse(input.first), NamePart.safeParse(input.last)];
  if (!first.success || !last.success) throw new DomainError('VALIDATION', 'Give the first and the last name as on the ID: letters only, 60 at most each.');
  const corrected = await inTransactionOrDryRun(ctx.db, deps.dryRun === true, async (tx) => {
    const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, input.userId)).for('update');
    if (!user || user.deletedAt) throw new DomainError('NOT_FOUND', 'No such account.');
    assertPlayersAccount(user, input.reserved);
    await assertNotDemoAccount(tx, user.id);
    if (user.kycStatus !== 'verified') throw new DomainError('INVALID_STATE', "Their ID isn't verified, so the name isn't locked. Nothing was done.");
    if (user.blockedAt || user.paymentsHoldAt) throw new DomainError('INVALID_STATE', 'The account is blocked or on hold: settle that first. Nothing was done.');
    const w = schema.withdrawals;
    const [waiting] = await tx.select({ id: w.id }).from(w).where(and(eq(w.userId, user.id), eq(w.status, 'requested'), eq(w.payoutMethod, 'whop_bank'))).limit(1);
    if (waiting) throw new DomainError('INVALID_STATE', `Withdrawal ${waiting.id} is waiting to go to the bank saved under the old name: let it go out, or wd:reject it, first. Nothing was done.`);
    const [from, to] = [`${user.legalFirstName ?? ''} ${user.legalLastName ?? ''}`.trim(), `${first.data} ${last.data}`];
    if (user.legalFirstName === first.data && user.legalLastName === last.data) throw new DomainError('VALIDATION', `The name is already ${to}`);
    const code = confirmationCode('legal-name', user.id, user.legalFirstName, user.legalLastName, first.data, last.data, user.kycReference);
    if (!deps.dryRun) assertConfirmed(deps.code, code, 'account');
    if (mentionsName(input.checked, [from, to])) throw new DomainError('VALIDATION', 'Leave names out of how you checked: it is kept, and emailed to the team. Nothing was done.');
    const saved = user.payoutProviderAccountId?.startsWith('potk_') ? user.payoutProviderAccountId : null;
    await tx
      .update(schema.users)
      .set({ legalFirstName: first.data, legalLastName: last.data, ...(saved ? { payoutProviderAccountId: `${RENAMED_BANK}${saved}` } : {}) })
      .where(eq(schema.users.id, user.id));
    await writeAudit(tx, { actor, action: 'ops.legal_name_corrected', entityType: 'user', entityId: user.id, reason: input.checked });
    return { email: user.email, from, to, first: first.data, last: last.data, bank: saved ? saved.split('|').slice(1).join('|') || 'Bank' : null, code };
  });
  if (!deps.dryRun) {
    await ctx.alerts.send({
      severity: 'warning',
      code: 'ACCOUNT_NAME_CORRECTED',
      message: `The verified name on account ${input.userId} was corrected. Identity check: ${input.checked}. If this wasn't expected, hold the account (user:hold) and look.`,
      data: { userId: input.userId },
    });
  }
  return corrected;
}
