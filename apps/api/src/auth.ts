import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { schema, type Db, type DbOrTx } from '@rip/db';
import {
  DomainError,
  isDomainError,
  encryptSecret,
  ensureUserCashAccount,
  forfeitHoldings,
  clearClosedAccountDetails,
  type DeletionExpectation,
  inTransaction,
  inTransactionOrDryRun,
  isRegionListed,
  loadComplianceSnapshot,
  normalizeRegion,
  writeAudit,
  type Actor,
  type CoreContext,
} from '@rip/core';
import { hash as hashPassword, verify as verifyPassword } from '@node-rs/argon2';
import type { VerifiedIdentity } from './identity';
import { TERMS_VERSION } from './terms';

export type UserRow = typeof schema.users.$inferSelect;
export type AddressRow = typeof schema.addresses.$inferSelect;

export const CODE_TTL_MS = 10 * 60_000;
const MAX_CODES_PER_WINDOW = 5;
/** The most codes of one kind an email is ever sent per window, counting the ones past five (see `budgetSpent`). */
const MAX_CODES_HARD = 2 * MAX_CODES_PER_WINDOW;
const CODE_WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
/**
 * Wrong guesses for one email across every code (sign-in and reset) in a rolling day that tell the
 * team someone may be guessing. Nothing is locked (decided 2026-12-17): anyone who knows an email
 * could lock its player out.
 */
export const CODE_FAILURES_ALERT = 20;
/**
 * Wrong sign-in code guesses for one email in a rolling day past which its sign-in codes stop working while the
 * email has no password (an Apple or Google account, or no account yet). Anyone can have those
 * codes sent, and one guessed signs in, so five tries a code at five or ten codes per 15 minutes
 * was about a 1% chance a day. This is not a lockout: the player's ways in that a guesser can't use
 * stay open (their password, Apple, Google), and so does Forgot password, whose codes are 8 digits.
 * A start past this emails the player that instead of a code (`codes_paused`).
 */
export const OPEN_CODE_FAILURES_PER_DAY = 10;
const FAILURE_WINDOW_MS = 24 * 60 * 60_000;
/**
 * Kept in a login code's pendingPasswordHash when the password typed with it was wrong. Never an
 * argon2 hash (those start with `$argon2`), so it can't be mistaken for one.
 */
const WRONG_PASSWORD = '!wrong-password';
/** The pending password of a start answered with the `codes_paused` email instead of a code. */
const CODES_PAUSED = '!codes-paused';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
/** A session in use is pushed out to a full SESSION_TTL_MS again, at most once in this long (one write a day, not one a request). */
export const SESSION_RENEW_AFTER_MS = 24 * 60 * 60_000;
/** However much it is used, a session ends this long after its sign-in. */
export const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60_000;
/** NIST 800-63B: at least 8 characters, no composition rules. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashCode(secret: string, email: string, code: string): string {
  return createHmac('sha256', secret).update(`${email}:${code}`).digest('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function addressDto(a: AddressRow) {
  return {
    recipientName: a.recipientName,
    line1: a.line1,
    line2: a.line2,
    city: a.city,
    region: a.region,
    postalCode: a.postalCode,
    country: a.country,
    verified: a.verifiedAt !== null,
  };
}

export function userDto(u: UserRow, address: AddressRow | null) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    role: u.role,
    kycStatus: u.kycStatus,
    legalName: u.legalFirstName && u.legalLastName ? { first: u.legalFirstName, last: u.legalLastName } : null,
    dateOfBirth: u.claimedDateOfBirth,
    address: address ? addressDto(address) : null,
    homeRegion: u.homeRegion,
    termsAcceptedAt: u.termsAcceptedAt?.toISOString() ?? null,
    // False once the Terms change after the user accepted them: the apps ask again.
    termsCurrent: u.termsVersion === TERMS_VERSION,
    username: u.username,
    collectionPublic: u.collectionPublic,
    onboardedAt: u.onboardedAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
  };
}

export async function addressFor(db: DbOrTx, userId: string): Promise<AddressRow | null> {
  const [row] = await db.select().from(schema.addresses).where(eq(schema.addresses.userId, userId));
  return row ?? null;
}

/** The user as the API returns it, with their address. */
export async function loadUserDto(db: DbOrTx, user: UserRow) {
  return userDto(user, await addressFor(db, user.id));
}

export interface SessionMeta {
  region: string | null;
  userAgent: string | null;
  ip: string | null;
}

/** Who may create an account. */
export interface SignupPolicy {
  /** Invite-only launch: new accounts need an (unrevoked) row in `invites`. */
  inviteOnly: boolean;
}

const OPEN_SIGNUP: SignupPolicy = { inviteOnly: false };

/** Said (and emailed) to an uninvited sign-up. Needs no website form: the attempt itself is the request. */
export const INVITE_ONLY_MESSAGE = "Wildcard is invite-only for now. You're on the list, and we'll email you when it's your turn.";

const inviteRequired = () => new DomainError('INVITE_REQUIRED', INVITE_ONLY_MESSAGE);

/** A closed account must not go back on the waiting list when its invite is removed. */
export function openInviteRequest() {
  const a = schema.auditLog;
  return and(eq(a.action, 'invite.requested'), eq(a.entityType, 'invite'),
    sql`NOT EXISTS (SELECT 1 FROM audit_log closed WHERE closed.entity_type = 'invite_request' AND closed.entity_id = ${a.id}::text AND closed.action = 'invite.closed')`);
}

/**
 * An uninvited email tried to sign up while invite-only: note it once (audit `invite.requested`),
 * so `ops invite:requests` lists who is waiting and `ops invite:add` lets them in.
 */
export async function recordInviteRequest(db: DbOrTx, email: string, source: 'email' | 'apple' | 'google'): Promise<void> {
  const [seen] = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(openInviteRequest(), eq(schema.auditLog.entityId, email)))
    .limit(1);
  if (seen) return;
  await writeAudit(db, { actor: { type: 'system', name: 'signup' }, action: 'invite.requested', entityType: 'invite', entityId: email, after: { source } });
}

/** Whether this (normalized) email holds a live invite. */
export async function hasInvite(db: DbOrTx, email: string): Promise<boolean> {
  const [row] = await db
    .select({ email: schema.invites.email })
    .from(schema.invites)
    .where(and(eq(schema.invites.email, email), isNull(schema.invites.revokedAt)));
  return Boolean(row);
}

/**
 * A creator's tag as it is stored: lower-cased, 1 to 64 of a-z, 0-9, `.`, `_` and `-`, starting
 * with a letter or digit. Anything else is no creator: a bad tag never fails a sign-up.
 */
export function creatorTag(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const tag = raw.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(tag) ? tag : null;
}

/**
 * Create a user, refusing sign-ups from blocked regions (purchases re-check on every request)
 * and, while invite-only, from emails without an invite.
 */
async function createUser(
  tx: DbOrTx,
  values: { email: string; displayName?: string | null; passwordHash?: string | null; creator?: unknown },
  region: string | null,
  policy: SignupPolicy,
): Promise<UserRow> {
  if (policy.inviteOnly) {
    if (!(await hasInvite(tx, values.email))) throw inviteRequired();
    await tx.update(schema.invites).set({ acceptedAt: sql`now()` }).where(and(eq(schema.invites.email, values.email), isNull(schema.invites.acceptedAt)));
  }
  if (region) {
    const snap = await loadComplianceSnapshot(tx);
    if (isRegionListed(snap.blockedRegions, region)) {
      throw new DomainError('REGION_BLOCKED', 'Sign-ups are not available in your region', { region });
    }
  }
  const [user] = await tx
    .insert(schema.users)
    .values({ email: values.email, displayName: values.displayName ?? null, passwordHash: values.passwordHash ?? null, signupRegion: region, signupCreator: creatorTag(values.creator) })
    .returning();
  return user!;
}

export async function openSession(tx: DbOrTx, userId: string, now: Date, meta: SessionMeta): Promise<string> {
  const [u] = await tx.select({ blockedAt: schema.users.blockedAt }).from(schema.users).where(eq(schema.users.id, userId));
  if (u?.blockedAt) throw new DomainError('ACCOUNT_BLOCKED', 'This account has been blocked. Contact support@ripwildcard.com.');
  await ensureUserCashAccount(tx, userId);
  const token = randomBytes(32).toString('base64url');
  await tx.insert(schema.sessions).values({
    tokenHash: hashToken(token),
    userId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
    userAgent: meta.userAgent,
    ip: meta.ip,
  });
  return token;
}

/** One email's codes are counted and written one request at a time, so a burst can't overshoot a budget. */
async function lockCodeBudget(tx: DbOrTx, email: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`auth-code:${email}`}, 0))`);
}

/** This email's codes of one purpose written in the last 15 minutes. */
function recentCodes(tx: DbOrTx, email: string, purpose: 'login' | 'password_reset', now: Date) {
  return tx
    .select({
      pendingPasswordHash: schema.emailLoginCodes.pendingPasswordHash,
      attempts: schema.emailLoginCodes.attempts,
      consumedAt: schema.emailLoginCodes.consumedAt,
      expiresAt: schema.emailLoginCodes.expiresAt,
    })
    .from(schema.emailLoginCodes)
    .where(
      and(
        eq(schema.emailLoginCodes.email, email),
        eq(schema.emailLoginCodes.purpose, purpose),
        gt(schema.emailLoginCodes.createdAt, new Date(now.getTime() - CODE_WINDOW_MS)),
      ),
    )
    .orderBy(desc(schema.emailLoginCodes.createdAt), desc(schema.emailLoginCodes.id));
}

/**
 * Whether one kind of code (newest first) has used up its window. Five, and then a new one only
 * when none of them can be entered any more (used, expired, or the newest out of tries: anyone
 * can guess wrong at an email's code), up to ten. So wrong guesses or extra asks by a stranger
 * never leave the owner without a code that works, and the email still gets at most ten.
 */
function budgetSpent(kind: Array<{ attempts: number; consumedAt: Date | null; expiresAt: Date }>, now: Date): boolean {
  if (kind.length < MAX_CODES_PER_WINDOW) return false;
  if (kind.length >= MAX_CODES_HARD) return true;
  const newest = kind.find((r) => r.consumedAt === null && r.expiresAt.getTime() > now.getTime());
  return newest !== undefined && newest.attempts < MAX_ATTEMPTS;
}

/**
 * Wrong code guesses for this email in the last day, across all its codes and purposes. Every
 * guess spends an attempt, and each right one ends its sign-in's (or reset's) codes at one moment:
 * one right guess per purpose and end time. (Counting every ended code instead let the codes an
 * entry ended without a guess hand back tries.)
 */
async function recentCodeFailures(db: DbOrTx, email: string, now: Date, purpose?: 'login'): Promise<number> {
  const c = schema.emailLoginCodes;
  const [row] = await db
    .select({
      failures: sql<number>`greatest(coalesce(sum(${c.attempts}), 0) - count(distinct (${c.purpose}, ${c.consumedAt})) filter (where ${c.consumedAt} is not null), 0)::int`,
    })
    .from(schema.emailLoginCodes)
    .where(and(eq(c.email, email), gt(c.createdAt, new Date(now.getTime() - FAILURE_WINDOW_MS)), purpose ? eq(c.purpose, purpose) : undefined));
  return row?.failures ?? 0;
}

const newCode = (digits = 6) => randomInt(0, 10 ** digits).toString().padStart(digits, '0');
/** Reset codes are longer than sign-in codes: a reset needs only the email, and it signs in. */
const RESET_CODE_DIGITS = 8;

/**
 * What the email to this address says: the code, "invite-only for now" (no account and no
 * invite), or that its codes are paused for now (`OPEN_CODE_FAILURES_PER_DAY`). The API answers
 * the same every way.
 */
export type EmailLoginOutcome = 'code' | 'invite_only' | 'codes_paused';

export interface EmailLoginStart {
  email: string;
  /** Null when the email's budget for this kind of code is spent: nothing was written, nothing is sent. */
  issued: { code: string; codeId: string; outcome: EmailLoginOutcome } | null;
  /**
   * The email already had five codes in the window, of either kind. From here on the answer must
   * not wait on (or fail with) the email, or its timing would tell a sent code from a dropped one,
   * and so a right password from a wrong one. Depends only on how many were asked for.
   */
  quiet: boolean;
}

/**
 * Email sign-in, step 1. Answers the same way whatever the email and password, so the reply never
 * says whether the email has an account, needs an invite, or the password was right. The
 * password is checked here (argon2 runs in every case) but a wrong one is reported only at
 * verify, after the code proves the inbox. A new account chooses its password here; it's saved
 * only once the code is right. An account that exists without a password (Apple or Google) never
 * gets one from here: anyone can ask for its codes, so the code signs it in and the password typed
 * is dropped. It adds one with Forgot password.
 *
 * An email gets five codes per 15 minutes for starts with the right password and, separately,
 * five for starts with a wrong one. Anyone can spend the wrong-password five knowing only the
 * address; only someone with the password can spend the others, so a stranger can't use up the
 * owner's (`budgetSpent`). (An address without a password has just the one budget: nothing tells
 * its owner from a stranger before the code, so its codes also stop for the day after
 * `OPEN_CODE_FAILURES_PER_DAY` wrong guesses.) Past a budget the start is dropped without a word:
 * refusing it would say which kind it was.
 */
export async function startEmailLogin(
  db: Db,
  secret: string,
  rawEmail: string,
  password: string,
  now: Date,
  opts: {
    /** App Review's account only: use this code instead of a random one. */
    fixedCode?: string;
    policy?: SignupPolicy;
  } = {},
): Promise<EmailLoginStart> {
  const email = normalizeEmail(rawEmail);
  // Every account's password has at least this many characters, so this says nothing about the email.
  if (password.length < PASSWORD_MIN) {
    throw new DomainError('VALIDATION', `Password needs at least ${PASSWORD_MIN} characters.`, { field: 'password' });
  }
  const [user] = await db.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.email, email));
  let outcome: EmailLoginOutcome = 'code';
  let pendingPasswordHash: string | null;
  if (user?.passwordHash) {
    pendingPasswordHash = (await verifyPassword(user.passwordHash, password)) ? null : WRONG_PASSWORD;
  } else {
    // Hashed in every case, so the answer takes as long whether or not the email has an account.
    const hashed = await hashPassword(password);
    pendingPasswordHash = user ? null : hashed;
    // No account and no invite: the email says how to get one. The code row is still written
    // (and never sent), so the per-email budget counts this email like any other.
    if (!user && (opts.policy ?? OPEN_SIGNUP).inviteOnly && !(await hasInvite(db, email))) outcome = 'invite_only';
  }

  const code = opts.fixedCode ?? newCode();
  const judgedHash = user?.passwordHash ?? null;
  const { row, quiet, paused } = await inTransaction(db, async (tx) => {
    await lockCodeBudget(tx, email);
    // The password was judged against the hash read above. Hold the account's row while the code
    // is written: a reset that landed in between makes this a wrong password, and one that lands
    // after sees this code and ends it (`finishPasswordReset`).
    const [current] = await tx.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.email, email)).for('share');
    const pending = (current?.passwordHash ?? null) !== judgedHash ? WRONG_PASSWORD : pendingPasswordHash;
    const recent = await recentCodes(tx, email, 'login', now);
    // An email without a password past its day's wrong guesses: a code would not be accepted
    // (`checkCode`), so the email says why and what still works. Written, never sent, like invite-only,
    // already expired so it can't be entered, and its own kind so it never holds back a real code.
    const paused = outcome === 'code' && !current?.passwordHash && (await recentCodeFailures(tx, email, now, 'login')) >= OPEN_CODE_FAILURES_PER_DAY;
    const kindOf = (p: string | null) => (p === CODES_PAUSED || p === WRONG_PASSWORD ? p : null);
    const kind = paused ? CODES_PAUSED : kindOf(pending);
    const sameKind = recent.filter((r) => kindOf(r.pendingPasswordHash) === kind);
    const quiet = recent.length >= MAX_CODES_PER_WINDOW;
    // A wrong password, or a pause, gets a flat five: more would only be more mail a stranger can cause.
    if (kind ? sameKind.length >= MAX_CODES_PER_WINDOW : budgetSpent(sameKind, now)) return { row: null, quiet, paused: false };
    const [inserted] = await tx
      .insert(schema.emailLoginCodes)
      .values({
        email,
        codeHash: hashCode(secret, email, code),
        pendingPasswordHash: paused ? CODES_PAUSED : pending,
        purpose: 'login',
        expiresAt: paused ? now : new Date(now.getTime() + CODE_TTL_MS),
        createdAt: now,
      })
      .returning({ id: schema.emailLoginCodes.id });
    return { row: inserted!, quiet, paused };
  });
  if (!row) return { email, issued: null, quiet };
  if (paused) outcome = 'codes_paused';
  if (outcome === 'invite_only') await recordInviteRequest(db, email, 'email');
  return { email, issued: { code, codeId: row.id, outcome }, quiet };
}

/**
 * Staging only (env.ts skipsEmailCode): sign an account in by its password alone. Null for an
 * unknown email, an account without a password or a wrong one: the caller goes on to the emailed
 * code, which answers the same for all of them.
 */
export async function signInWithPassword(ctx: CoreContext, rawEmail: string, password: string, meta: SessionMeta): Promise<{ token: string; user: UserRow } | null> {
  const email = normalizeEmail(rawEmail);
  const [found] = await ctx.db.select().from(schema.users).where(eq(schema.users.email, email));
  const judged = found?.passwordHash;
  if (!judged || found.deletedAt || !(await verifyPassword(judged, password))) return null;
  return inTransaction(ctx.db, async (tx) => {
    // A password reset that landed since the check above makes this the old password.
    const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, found.id)).for('no key update');
    if (!user || user.deletedAt || user.passwordHash !== judged) return null;
    return { token: await openSession(tx, user.id, ctx.now(), meta), user };
  });
}

type CodeRow = typeof schema.emailLoginCodes.$inferSelect;

const isWrongPasswordCode = (r: Pick<CodeRow, 'pendingPasswordHash'>) => r.pendingPasswordHash === WRONG_PASSWORD;

/**
 * Check a code against the newest two live codes of this purpose for the email: after "Send a new
 * code" the first email often lands too (slow mail, or iOS fills in the first code), and refusing
 * it, and then letting each retype spend the new code's tries, left people sure codes were broken.
 * Each guess spends one attempt of the newest code (atomically, so parallel guesses can't share
 * one): the budget is the same as with one code. Returns the matching row; consume it in the
 * transaction that acts on it with `consumeCode`, which uses up the other live codes too.
 *
 * Sign-in codes asked for with a wrong password are their own pair with their own tries: anyone
 * can have those sent, and they must neither push the owner's code out of the newest two nor
 * hand out fresh tries at it.
 *
 * Sign-in codes for an email without a password sign in whoever asked, so past
 * `OPEN_CODE_FAILURES_PER_DAY` wrong guesses in a day they are refused without spending a try.
 * Counted and spent under the email's lock, so guesses at once can't step past the bound.
 */
async function checkCode(ctx: CoreContext, secret: string, email: string, code: string, purpose: CodeRow['purpose']): Promise<CodeRow> {
  const now = ctx.now();
  const invalid = new DomainError('UNAUTHENTICATED', 'That code is invalid or expired');
  const live = await ctx.db
    .select()
    .from(schema.emailLoginCodes)
    .where(
      and(
        eq(schema.emailLoginCodes.email, email),
        eq(schema.emailLoginCodes.purpose, purpose),
        isNull(schema.emailLoginCodes.consumedAt),
        gt(schema.emailLoginCodes.expiresAt, now),
      ),
    )
    .orderBy(desc(schema.emailLoginCodes.createdAt), desc(schema.emailLoginCodes.id))
    .limit(MAX_CODES_HARD + MAX_CODES_PER_WINDOW);
  const own = live.filter((r) => !isWrongPasswordCode(r)).slice(0, 2);
  const wrongPassword = live.filter(isWrongPasswordCode).slice(0, 2);
  if (own.length === 0 && wrongPassword.length === 0) throw invalid;
  const { candidates, spentNow } = await inTransaction(ctx.db, async (tx) => {
    await lockCodeBudget(tx, email);
    let pairs = [own, wrongPassword];
    if (purpose === 'login' && own.length > 0) {
      const [account] = await tx.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.email, email));
      if (!account?.passwordHash && (await recentCodeFailures(tx, email, now, 'login')) >= OPEN_CODE_FAILURES_PER_DAY) pairs = [wrongPassword];
    }
    const found: CodeRow[] = [];
    let spentCount = 0;
    for (const pair of pairs.filter((p) => p.length > 0)) {
      const spent = await tx
        .update(schema.emailLoginCodes)
        .set({ attempts: sql`${schema.emailLoginCodes.attempts} + 1` })
        .where(and(eq(schema.emailLoginCodes.id, pair[0]!.id), lt(schema.emailLoginCodes.attempts, MAX_ATTEMPTS)))
        .returning({ id: schema.emailLoginCodes.id });
      if (spent.length > 0) {
        spentCount += 1;
        found.push(...pair);
      }
    }
    return { candidates: found, spentNow: spentCount };
  });
  if (candidates.length === 0) throw invalid;
  const b = Buffer.from(hashCode(secret, email, code), 'hex');
  const row = candidates.find((r) => {
    const a = Buffer.from(r.codeHash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  });
  if (!row) {
    // One guess can spend a try of each kind of sign-in code, so the count may step over the mark.
    const failures = await recentCodeFailures(ctx.db, email, now);
    if (failures >= CODE_FAILURES_ALERT && failures - spentNow < CODE_FAILURES_ALERT) {
      // A warning, not critical: anyone can cause it (wrong guesses for addresses they made up), and
      // critical alerts are texted, so a flood of these would use up the hour's texts that money needs.
      const [owner] = await ctx.db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
      await ctx.alerts.send({
        severity: 'warning',
        code: 'AUTH_CODE_GUESSING',
        message: `${CODE_FAILURES_ALERT} wrong codes for one email in a day: someone may be guessing. Nothing is locked; an address without a password gets no working sign-in codes until the day's guesses drop below ${OPEN_CODE_FAILURES_PER_DAY}.`,
        // No account has it: the email, which the alert cuts short.
        data: { ...(owner ? { userId: owner.id } : { email }), purpose },
      });
    }
    throw invalid;
  }
  return row;
}

async function consumeCode(tx: DbOrTx, row: CodeRow, now: Date): Promise<void> {
  const consumed = await tx
    .update(schema.emailLoginCodes)
    .set({ consumedAt: now })
    .where(and(eq(schema.emailLoginCodes.id, row.id), isNull(schema.emailLoginCodes.consumedAt)))
    .returning({ id: schema.emailLoginCodes.id });
  if (consumed.length === 0) throw new DomainError('UNAUTHENTICATED', 'That code is invalid or expired');
  // The other codes sent for the same sign-in (or reset) are done with too.
  await tx
    .update(schema.emailLoginCodes)
    .set({ consumedAt: now })
    .where(and(eq(schema.emailLoginCodes.email, row.email), eq(schema.emailLoginCodes.purpose, row.purpose), isNull(schema.emailLoginCodes.consumedAt)));
}

/**
 * Check a code and open a session. New users are created here; signup is
 * refused from blocked regions (purchases re-check on every request).
 */
export async function verifyEmailLogin(
  ctx: CoreContext,
  secret: string,
  input: { email: string; code: string; password?: string; creator?: unknown; region: string | null; userAgent: string | null; ip: string | null },
  policy: SignupPolicy = OPEN_SIGNUP,
): Promise<{ token: string; user: UserRow }> {
  const email = normalizeEmail(input.email);
  const now = ctx.now();
  const row = await checkCode(ctx, secret, email, input.code, 'login');
  if (row.pendingPasswordHash === WRONG_PASSWORD) {
    // The code proved the inbox, so now it's safe to say the password was wrong. The code is
    // used up: trying another password sends a new one. Codes asked for with the right password
    // stand: this one may be a stranger's doing, and the owner's own is still in their inbox.
    await ctx.db
      .update(schema.emailLoginCodes)
      .set({ consumedAt: now })
      .where(
        and(
          eq(schema.emailLoginCodes.email, email),
          eq(schema.emailLoginCodes.purpose, 'login'),
          eq(schema.emailLoginCodes.pendingPasswordHash, WRONG_PASSWORD),
          isNull(schema.emailLoginCodes.consumedAt),
        ),
      );
    throw new DomainError('WRONG_PASSWORD', 'Wrong password. Try again.', { field: 'password' });
  }

  // A code for an email with no account yet carries the password its asker typed, and anyone
  // can ask. It is saved only when the person entering the code types the same one: the inbox's
  // owner may be entering a code a stranger asked for. `null`: no password came with the code (an
  // app from before this), so the code signs in and no password is saved.
  const typed =
    row.pendingPasswordHash === null || input.password === undefined ? null : await verifyPassword(row.pendingPasswordHash, input.password);

  const region = normalizeRegion(input.region);
  const opened = await inTransaction(ctx.db, async (tx) => {
    // The account's row first, then the code: a password reset takes them in the same order and
    // ends every sign-in code, so this either finishes before the reset (which then revokes the
    // session opened here) or finds its code already ended.
    let [user] = await tx.select().from(schema.users).where(eq(schema.users.email, email)).for('no key update');
    await consumeCode(tx, row, now);

    // The code would create this account with its asker's password, and it was entered with another
    // one. Its codes are ended (committed), so typing the password again is sent a new code.
    if (!user && typed === false) return null;
    // An account that exists never gets a password from a sign-in code, whoever asked for it:
    // that is Forgot password's to do.
    if (!user) user = await createUser(tx, { email, passwordHash: typed ? row.pendingPasswordHash : null, creator: input.creator }, region, policy);
    const token = await openSession(tx, user!.id, now, input);
    return { token, user: user! };
  });
  if (!opened) {
    throw new DomainError('WRONG_PASSWORD', 'That code was sent for a different password. Type your password again for a new code.', {
      field: 'password',
    });
  }
  return opened;
}

/**
 * Forgot password, step 1: an 8-digit reset code. Only accounts that can sign in are emailed one,
 * but a code row is written either way (so the per-email budget behaves the same) and the caller
 * answers the same, so the endpoint doesn't reveal who has an account. `outcome` is null when
 * there's nobody to email.
 *
 * Asking needs only the address, so anyone can spend its five codes per 15 minutes. Past five
 * the ask is dropped without a word while a reset code can still be entered (it is in the
 * owner's inbox, and the newest two work); see `budgetSpent`. Null when dropped.
 */
export async function startPasswordReset(
  db: Db,
  secret: string,
  rawEmail: string,
  now: Date,
): Promise<{ email: string; code: string; codeId: string; outcome: 'code' | null } | null> {
  const email = normalizeEmail(rawEmail);
  const [user] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.email, email), isNull(schema.users.deletedAt), isNull(schema.users.blockedAt)));
  const outcome = user ? 'code' : null;
  const code = newCode(RESET_CODE_DIGITS);
  const row = await inTransaction(db, async (tx) => {
    await lockCodeBudget(tx, email);
    const recent = await recentCodes(tx, email, 'password_reset', now);
    if (budgetSpent(recent, now)) return null;
    const [inserted] = await tx
      .insert(schema.emailLoginCodes)
      .values({
        email,
        codeHash: hashCode(secret, email, code),
        purpose: 'password_reset',
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
        createdAt: now,
      })
      .returning({ id: schema.emailLoginCodes.id });
    return inserted!;
  });
  return row ? { email, code, codeId: row.id, outcome } : null;
}

/**
 * Send a code just written, or take it back if it never went: a code the email service refused
 * (busy, rate limited) reached nobody, so it must not count toward the address's budget (five
 * taps on "Send" during an email outage would otherwise lock the player out once it recovers).
 */
export async function sendOrWithdrawCode(db: Db, codeId: string, send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch (err) {
    if ((err as { code?: string }).code === 'EMAIL_UNAVAILABLE') await db.delete(schema.emailLoginCodes).where(eq(schema.emailLoginCodes.id, codeId));
    throw err;
  }
}

/**
 * Forgot password, step 2: the code proves the inbox, so set the new password, end every
 * other session and every sign-in code still out (a thief with the old password is out), and
 * sign this device in.
 */
export async function finishPasswordReset(
  ctx: CoreContext,
  secret: string,
  input: SessionMeta & { email: string; code: string; newPassword: string },
): Promise<{ token: string; user: UserRow }> {
  const email = normalizeEmail(input.email);
  if (input.newPassword.length < PASSWORD_MIN) {
    throw new DomainError('VALIDATION', `Password needs at least ${PASSWORD_MIN} characters.`, { field: 'password' });
  }
  const now = ctx.now();
  const row = await checkCode(ctx, secret, email, input.code, 'password_reset');
  const passwordHash = await hashPassword(input.newPassword);
  return inTransaction(ctx.db, async (tx) => {
    // The account's row is locked first (sign-in takes the same lock), so everything below sees
    // every sign-in that got in ahead of this reset.
    const [user] = await tx
      .update(schema.users)
      .set({ passwordHash })
      .where(and(eq(schema.users.email, email), isNull(schema.users.deletedAt)))
      .returning();
    if (!user) throw new DomainError('UNAUTHENTICATED', 'That code is invalid or expired');
    await consumeCode(tx, row, now);
    // Sign-in codes issued under the old password are done with too.
    await tx
      .update(schema.emailLoginCodes)
      .set({ consumedAt: now })
      .where(and(eq(schema.emailLoginCodes.email, email), eq(schema.emailLoginCodes.purpose, 'login'), isNull(schema.emailLoginCodes.consumedAt)));
    await tx.update(schema.sessions).set({ revokedAt: now }).where(and(eq(schema.sessions.userId, user.id), isNull(schema.sessions.revokedAt)));
    await writeAudit(tx, { actor: { type: 'user', userId: user.id }, action: 'auth.password_reset', entityType: 'user', entityId: user.id, after: {} });
    const token = await openSession(tx, user.id, now, input);
    return { token, user };
  });
}

/**
 * An ID token signs in once. Recorded in the transaction that opens the session, so the token
 * is used only if the sign-in succeeds, and of two requests with one token exactly one gets a session.
 */
async function useIdentityToken(tx: DbOrTx, identity: VerifiedIdentity): Promise<void> {
  const used = await tx
    .insert(schema.usedIdentityTokens)
    .values({ provider: identity.provider, tokenHash: identity.assertion.tokenHash, expiresAt: identity.assertion.expiresAt })
    .onConflictDoNothing()
    .returning({ tokenHash: schema.usedIdentityTokens.tokenHash });
  if (used.length === 0) throw new DomainError('UNAUTHENTICATED', 'Couldn’t verify that sign-in. Try again.');
}

/** Used tokens are kept a day past their expiry (the verifier allows seconds of clock drift), then dropped. */
async function forgetExpiredIdentityTokens(db: Db): Promise<void> {
  await db.delete(schema.usedIdentityTokens).where(lt(schema.usedIdentityTokens.expiresAt, sql`now() - interval '1 day'`));
}

/**
 * Sign in with a verified Apple or Google identity. A known identity signs in
 * its user; otherwise a verified email links to the existing account with that
 * email (only when the provider is the authority for the address); otherwise a
 * new account is created.
 */
export async function signInWithIdentity(
  ctx: CoreContext,
  identity: VerifiedIdentity,
  input: SessionMeta & { displayName?: string | null; creator?: unknown },
  policy: SignupPolicy = OPEN_SIGNUP,
): Promise<{ token: string; user: UserRow }> {
  const now = ctx.now();
  const region = normalizeRegion(input.region);
  try {
    const signedIn = await signInWithIdentityTx(ctx, identity, input, policy, now, region);
    // Housekeeping only: the sign-in has already succeeded.
    await forgetExpiredIdentityTokens(ctx.db).catch(() => undefined);
    return signedIn;
  } catch (err) {
    // Outside the rolled-back transaction: an uninvited Apple/Google sign-up is a request too.
    if (isDomainError(err, 'INVITE_REQUIRED') && identity.email) await recordInviteRequest(ctx.db, normalizeEmail(identity.email), identity.provider);
    throw err;
  }
}

function signInWithIdentityTx(
  ctx: CoreContext,
  identity: VerifiedIdentity,
  input: SessionMeta & { displayName?: string | null; creator?: unknown },
  policy: SignupPolicy,
  now: Date,
  region: string | null,
): Promise<{ token: string; user: UserRow }> {
  return inTransaction(ctx.db, async (tx) => {
    // First, so a second request with the same token waits here for this one: if this sign-in
    // commits, the other finds the token used; if it rolls back, the token is still unused.
    await useIdentityToken(tx, identity);
    const linkedUser = () =>
      tx
        .select({ userId: schema.authIdentities.userId })
        .from(schema.authIdentities)
        .where(and(eq(schema.authIdentities.provider, identity.provider), eq(schema.authIdentities.subject, identity.subject)));
    let user: UserRow | undefined;
    const [link] = await linkedUser();
    if (link) {
      // The account's row first, then the link again: ops moving the account to another email
      // (accounts.ts) takes the row in the same order, removes the link and ends every session, so
      // this either finishes before that (its session is ended too) or finds the link gone.
      const [locked] = await tx.select().from(schema.users).where(eq(schema.users.id, link.userId)).for('no key update');
      if ((await linkedUser()).length > 0) user = locked;
    }

    if (!user) {
      if (!identity.email) throw new DomainError('VALIDATION', 'No email was shared. Try another option.');
      if (!identity.emailVerified) throw new DomainError('UNAUTHENTICATED', 'Verify that email with your provider first.');
      [user] = await tx.select().from(schema.users).where(eq(schema.users.email, identity.email)).for('no key update');
      // Joining an existing account needs a provider that actually controls the address.
      if (user && !identity.emailAuthoritative) {
        throw new DomainError('UNAUTHENTICATED', 'That email already has an account. Sign in the way you did before.');
      }
      if (!user) user = await createUser(tx, { email: identity.email, displayName: input.displayName, creator: input.creator }, region, policy);
      await tx.insert(schema.authIdentities).values({
        userId: user.id,
        provider: identity.provider,
        subject: identity.subject,
        email: identity.email,
      });
    }

    const token = await openSession(tx, user.id, now, input);
    return { token, user };
  });
}

export function bearerToken(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h) return null;
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(h);
  return m?.[1] ?? null;
}

export interface SessionUser {
  user: UserRow;
  /** When this session was opened (sign-in time), for actions that need a recent sign-in. */
  signedInAt: Date;
  /** This request pushed the session's expiry out. */
  renewed: boolean;
}

/**
 * The signed-in user for a token, or null. A session used after SESSION_RENEW_AFTER_MS of its
 * last extension gets a full SESSION_TTL_MS from now (never past SESSION_MAX_AGE_MS from sign-in);
 * `renewed` tells the caller to send the browser its cookie again. Sign-in time never moves, so
 * actions that need a recent sign-in still do.
 */
export async function sessionForToken(db: Db, token: string, now: Date): Promise<SessionUser | null> {
  const tokenHash = hashToken(token);
  const [row] = await db
    .select({ user: schema.users, signedInAt: schema.sessions.createdAt, expiresAt: schema.sessions.expiresAt })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(
      and(
        eq(schema.sessions.tokenHash, tokenHash),
        isNull(schema.sessions.revokedAt),
        gt(schema.sessions.expiresAt, now),
        isNull(schema.users.deletedAt),
        isNull(schema.users.blockedAt),
      ),
    );
  if (!row) return null;
  const maxAt = row.signedInAt.getTime() + SESSION_MAX_AGE_MS;
  const expiresAt = new Date(Math.min(now.getTime() + SESSION_TTL_MS, maxAt));
  const gain = expiresAt.getTime() - row.expiresAt.getTime();
  let renewed = false;
  // The last extension, up to the 90-day end, may be shorter than a day: it happens once.
  if (gain >= SESSION_RENEW_AFTER_MS || (gain > 0 && expiresAt.getTime() === maxAt)) {
    // Only a session still live and not already pushed further: a logout or a parallel request wins.
    const updated = await db
      .update(schema.sessions)
      .set({ expiresAt, lastSeenAt: now })
      .where(and(eq(schema.sessions.tokenHash, tokenHash), isNull(schema.sessions.revokedAt), gt(schema.sessions.expiresAt, now), lt(schema.sessions.expiresAt, expiresAt)))
      .returning({ id: schema.sessions.id });
    renewed = updated.length > 0;
  }
  return { user: row.user, signedInAt: row.signedInAt, renewed };
}

export async function revokeSession(db: Db, token: string, now: Date): Promise<void> {
  await db.update(schema.sessions).set({ revokedAt: now }).where(eq(schema.sessions.tokenHash, hashToken(token)));
}

// ---------------------------------------------------------------------------
// Sign in with Apple upkeep
// ---------------------------------------------------------------------------

/**
 * A stored Apple refresh token and the client it was issued to (revoking needs the same one).
 * Older rows hold the bare token: those came from the iOS app (`clientId` undefined).
 */
export interface AppleRefreshToken {
  token: string;
  clientId?: string;
}

export function encodeAppleRefreshToken(t: AppleRefreshToken): string {
  return t.clientId ? JSON.stringify({ c: t.clientId, t: t.token }) : t.token;
}

export function decodeAppleRefreshToken(stored: string): AppleRefreshToken {
  if (!stored.startsWith('{')) return { token: stored };
  const { c, t } = JSON.parse(stored) as { c?: unknown; t?: unknown };
  if (typeof t !== 'string') throw new Error('Unreadable Apple refresh token');
  return typeof c === 'string' ? { token: t, clientId: c } : { token: t };
}

/** Keep the Apple refresh token (encrypted) so it can be revoked if the account is deleted. */
export async function saveAppleRefreshToken(ctx: CoreContext, subject: string, refresh: AppleRefreshToken): Promise<void> {
  await ctx.db
    .update(schema.authIdentities)
    .set({ refreshTokenEnc: encryptSecret(encodeAppleRefreshToken(refresh), ctx.seedKey) })
    .where(and(eq(schema.authIdentities.provider, 'apple'), eq(schema.authIdentities.subject, subject)));
}

/**
 * The user stopped sharing their Apple ID with the app (or deleted the Apple ID):
 * end their sessions and drop the now-dead refresh token. The link itself stays, so
 * signing in with the same Apple ID again reaches the same account.
 */
export async function endAppleAccess(ctx: CoreContext, subject: string): Promise<void> {
  const now = ctx.now();
  await inTransaction(ctx.db, async (tx) => {
    const [identity] = await tx
      .update(schema.authIdentities)
      .set({ refreshTokenEnc: null })
      .where(and(eq(schema.authIdentities.provider, 'apple'), eq(schema.authIdentities.subject, subject)))
      .returning({ userId: schema.authIdentities.userId });
    if (!identity) return;
    await tx.update(schema.sessions).set({ revokedAt: now }).where(and(eq(schema.sessions.userId, identity.userId), isNull(schema.sessions.revokedAt)));
  });
}

// ---------------------------------------------------------------------------
// Account deletion
// ---------------------------------------------------------------------------

/**
 * Remove every way into the account: Apple and Google links, sessions, wallet-link codes, and what
 * its email address was sent or invited to. Used when the account closes and when it moves to
 * another address; call it with the user's row locked. Returns the encrypted Apple tokens to revoke
 * at Apple once this has committed.
 */
export async function removeSignIns(tx: DbOrTx, user: Pick<UserRow, 'id' | 'email'>): Promise<string[]> {
  const identities = await tx
    .delete(schema.authIdentities)
    .where(eq(schema.authIdentities.userId, user.id))
    .returning({ provider: schema.authIdentities.provider, refreshTokenEnc: schema.authIdentities.refreshTokenEnc });
  await tx.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
  await tx.delete(schema.walletLinkRequests).where(eq(schema.walletLinkRequests.userId, user.id));
  await tx.delete(schema.emailLoginCodes).where(eq(schema.emailLoginCodes.email, user.email));
  await tx.delete(schema.invites).where(eq(schema.invites.email, user.email));
  const requests = await tx.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(openInviteRequest(), eq(schema.auditLog.entityId, user.email)));
  for (const request of requests) {
    await writeAudit(tx, { actor: { type: 'system', name: 'signup' }, action: 'invite.closed', entityType: 'invite_request', entityId: request.id.toString() });
  }
  return identities.flatMap((i) => (i.provider === 'apple' && i.refreshTokenEnc ? [i.refreshTokenEnc] : []));
}

/** Ops never close or move our own accounts: staff, or an address with its own way in (`reserved`: App Review's fixed code). Call it with the user's row locked. */
export function assertPlayersAccount(user: Pick<UserRow, 'email' | 'role'>, reserved: string[]): void {
  if (user.role === 'admin') throw new DomainError('FORBIDDEN', "This is a staff account: it can't be closed or moved. Nothing was done.");
  if (reserved.map(normalizeEmail).includes(user.email)) throw new DomainError('FORBIDDEN', "This is App Review's account: it can't be closed or moved. Nothing was done.");
}

/** An operator closing an account at the player's request. */
export interface OperatorClosing {
  /** Addresses that are ours (`assertPlayersAccount`). */
  reserved: string[];
  /** Who, why, and the code of the dry run they checked. Left out, this is that dry run: every check, nothing saved or sent. */
  confirmed?: { actor: Actor; reason: string; code: string };
}

export interface DeletedAccount {
  /** It was closed before this call: nothing was done. */
  alreadyClosed: boolean;
  forfeitedCents: bigint;
  forfeitedItems: number;
  /** Of those, waiting to ship: canceled. */
  shipmentsCanceled: number;
  /** The address it had. */
  email: string;
  /** What an operator's real run must bring back from the dry run. */
  code: string;
  /** Encrypted Apple refresh tokens to revoke at Apple once the deletion has committed. */
  appleRefreshTokens: string[];
}

/**
 * Close the account and remove sign-in and profile data. Keep the user ID for
 * financial and audit records. The balance and items must match the confirmation.
 */
export async function deleteAccount(
  ctx: CoreContext,
  userId: string,
  expect: DeletionExpectation = {},
  /** Default: the player closes it themselves. */
  operator?: OperatorClosing,
): Promise<DeletedAccount> {
  const now = ctx.now();
  const by = operator?.confirmed;
  const dryRun = operator !== undefined && !by;
  const { deleted, canceledShipments } = await inTransactionOrDryRun(ctx.db, dryRun, async (tx) => {
    // Locks the user's row, and refuses an account blocked or on hold.
    const forfeited = await forfeitHoldings(tx, userId, now, by ? { ...expect, code: by.code } : expect);
    const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, userId)).for('update');
    if (!user) throw new DomainError('NOT_FOUND', 'Account not found');
    if (operator) assertPlayersAccount(user, operator.reserved);
    const given = { forfeitedCents: forfeited.cents, forfeitedItems: forfeited.items, shipmentsCanceled: forfeited.shipmentsCanceled, email: user.email, code: forfeited.code };
    if (user.deletedAt) return { deleted: { alreadyClosed: true, ...given, appleRefreshTokens: [] }, canceledShipments: [] };
    const appleRefreshTokens = await removeSignIns(tx, user);
    await tx.delete(schema.addresses).where(eq(schema.addresses.userId, userId));
    // A wallet linked to a deleted account must not keep claiming transfers (and can link elsewhere).
    await tx.delete(schema.linkedWallets).where(eq(schema.linkedWallets.userId, userId));
    await tx.delete(schema.wantedProducts).where(eq(schema.wantedProducts.userId, userId));
    await tx
      .update(schema.users)
      .set({
        email: `deleted+${userId}@deleted.invalid`,
        displayName: null,
        legalFirstName: null,
        legalLastName: null,
        claimedDateOfBirth: null,
        dateOfBirth: null,
        passwordHash: null,
        homeRegion: null,
        username: null,
        collectionPublic: false,
        deletedAt: now,
      })
      .where(eq(schema.users.id, userId));
    await clearClosedAccountDetails(tx, userId);
    await writeAudit(tx, {
      actor: by?.actor ?? { type: 'user', userId },
      action: 'account.deleted',
      entityType: 'user',
      entityId: userId,
      reason: by?.reason,
      after: { forfeitedCents: forfeited.cents, forfeitedItems: forfeited.items },
    });
    return {
      deleted: { alreadyClosed: false, ...given, appleRefreshTokens },
      canceledShipments: forfeited.canceledShipments,
    };
  });
  if (dryRun) return deleted;
  // The team may already have bought or packed the bottle: a canceled shipment is never silent.
  for (const s of canceledShipments) {
    await ctx.alerts.send({
      severity: 'warning',
      code: 'SHIPMENT_CANCELLED_BY_DELETION',
      message: `Shipment ${s.shipmentId} (${s.itemTitle}, item ${s.itemId}) was canceled: the player deleted their account. Don't send it; if it was already bought or sent, sort it out by hand. The bottle is back in inventory.`,
      data: { shipmentId: s.shipmentId, itemId: s.itemId, itemTitle: s.itemTitle, userId },
    });
  }
  return deleted;
}
