/**
 * Demo accounts: a login name and password (no email, no code) that goes straight in, skips
 * onboarding, the Terms prompt and the region checks, and never runs out of money. "Locked": the
 * money is play money (ledger `system:demo_funding`), so nothing can leave the platform. No
 * shipping, withdrawals, deposits, payout or ID setup, wallet linking or account deletion.
 *
 * Made and reset with `ops demo:add <name> <password>`; removed with `ops user:block <email> <reason>`.
 * The account is a user row with the per-user flag `demo_account` on; its email is
 * `<name>@demo.ripwildcard.com` (the domain has no mailbox, and nothing is ever sent to it).
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { hash as hashPassword, verify as verifyPassword } from '@node-rs/argon2';
import { schema, type DbOrTx } from '@rip/db';
import {
  DEMO_ACCOUNT_FLAG,
  DomainError,
  ensureUserCashAccount,
  getUserCashBalance,
  inTransaction,
  isDemoAccount,
  lockUserCash,
  postDemoFunding,
  systemAccountCode,
  writeAudit,
  type Actor,
  type CoreContext,
  type GeoContext,
} from '@rip/core';
import { openSession, PASSWORD_MIN, type SessionMeta, type UserRow } from './auth';
import { TERMS_VERSION } from './terms';

export const DEMO_FLAG = DEMO_ACCOUNT_FLAG;
export const DEMO_EMAIL_DOMAIN = 'demo.ripwildcard.com';
/** The balance is topped back up to this whenever it is below it. */
export const DEMO_BALANCE_CENTS = 1_000_000n; // $10,000
/** The state a demo account plays from, whatever its IP says. */
export const DEMO_HOME_REGION = 'NC';
export const DEMO_GEO: GeoContext = { ipRegion: `US-${DEMO_HOME_REGION}`, addressRegion: `US-${DEMO_HOME_REGION}` };

const LOGIN_RE = /^[a-z0-9_.-]{3,40}$/;

export function normalizeDemoLogin(raw: string): string {
  const login = raw.trim().toLowerCase();
  if (!LOGIN_RE.test(login)) throw new DomainError('VALIDATION', 'Use 3 to 40 letters, numbers, _ . or -', { field: 'login' });
  return login;
}

export const demoEmail = (login: string) => `${normalizeDemoLogin(login)}@${DEMO_EMAIL_DOMAIN}`;

export const isDemoUser = (db: DbOrTx, userId: string): Promise<boolean> => isDemoAccount(db, userId);

/** Refused for demo accounts: what would move real money or real bottles, or end the account. */
export function demoLocked(): DomainError {
  return new DomainError('FORBIDDEN', "This is a demo account: shipping, withdrawals, deposits and account changes are off.", { demo: true });
}

async function ensureDemoFundingAccount(db: DbOrTx): Promise<void> {
  await db
    .insert(schema.ledgerAccounts)
    .values({ code: systemAccountCode('demo_funding'), kind: 'demo_funding', type: 'equity' })
    .onConflictDoNothing({ target: schema.ledgerAccounts.code });
}

/** Top the balance back up to DEMO_BALANCE_CENTS if it is below it. Only call for demo users. */
export async function topUpDemo(ctx: CoreContext, userId: string): Promise<void> {
  // Read first, outside a transaction: most calls find the balance full and skip the write entirely.
  if ((await getUserCashBalance(ctx.db, userId)) >= DEMO_BALANCE_CENTS) return;
  await inTransaction(ctx.db, async (tx) => {
    await ensureDemoFundingAccount(tx);
    const cash = await lockUserCash(tx, userId);
    const short = DEMO_BALANCE_CENTS - cash.available;
    if (short > 0n) await postDemoFunding(tx, { userId, amount: short, seq: randomUUID() });
  });
}

/** Keep the account past every sign-up step, whatever changed since it was made. */
const onboardedFields = (now: Date) => ({
  homeRegion: DEMO_HOME_REGION,
  termsAcceptedAt: now,
  termsVersion: TERMS_VERSION,
  onboardedAt: now,
});

/**
 * Sign in with a demo login (not an email). Null when the login isn't a demo account, so the
 * caller answers as it would for any other bad email. A wrong password says so straight away.
 */
export async function signInDemo(
  ctx: CoreContext,
  rawLogin: string,
  password: string,
  meta: SessionMeta,
): Promise<{ token: string; user: UserRow } | null> {
  let email: string;
  try {
    email = demoEmail(rawLogin);
  } catch {
    return null;
  }
  const [user] = await ctx.db.select().from(schema.users).where(eq(schema.users.email, email));
  if (!user || user.deletedAt || !user.passwordHash || !(await isDemoUser(ctx.db, user.id))) return null;
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new DomainError('WRONG_PASSWORD', 'Wrong password. Try again.', { field: 'password' });
  }
  const now = ctx.now();
  const signedIn = await inTransaction(ctx.db, async (tx) => {
    const needsRefresh = user.termsVersion !== TERMS_VERSION || !user.onboardedAt || user.homeRegion !== DEMO_HOME_REGION;
    const [fresh] = needsRefresh
      ? await tx.update(schema.users).set(onboardedFields(now)).where(eq(schema.users.id, user.id)).returning()
      : [user];
    const token = await openSession(tx, user.id, now, meta);
    return { token, user: fresh! };
  });
  await topUpDemo(ctx, user.id);
  return signedIn;
}

/** Make a demo account, or reset its password (and unblock it) if it exists. */
export async function upsertDemoAccount(
  ctx: CoreContext,
  actor: Actor,
  rawLogin: string,
  password: string,
): Promise<{ user: UserRow; created: boolean }> {
  const login = normalizeDemoLogin(rawLogin);
  if (password.length < PASSWORD_MIN) throw new DomainError('VALIDATION', `Password needs at least ${PASSWORD_MIN} characters.`);
  const email = demoEmail(login);
  const passwordHash = await hashPassword(password);
  const now = ctx.now();
  const result = await inTransaction(ctx.db, async (tx) => {
    const [existing] = await tx.select().from(schema.users).where(eq(schema.users.email, email));
    if (existing?.deletedAt) throw new DomainError('VALIDATION', `${login} was a deleted account; pick another name`);
    const [user] = existing
      ? await tx
          .update(schema.users)
          .set({ passwordHash, blockedAt: null, ...onboardedFields(now) })
          .where(eq(schema.users.id, existing.id))
          .returning()
      : await tx
          .insert(schema.users)
          .values({ email, displayName: login, passwordHash, signupRegion: `US-${DEMO_HOME_REGION}`, ...onboardedFields(now) })
          .returning();
    await tx
      .insert(schema.featureFlagUsers)
      .values({ flag: DEMO_FLAG, userId: user!.id, enabled: true })
      .onConflictDoUpdate({ target: [schema.featureFlagUsers.flag, schema.featureFlagUsers.userId], set: { enabled: true, updatedAt: now } });
    await ensureUserCashAccount(tx, user!.id);
    await writeAudit(tx, {
      actor,
      action: existing ? 'ops.demo_account_reset' : 'ops.demo_account_created',
      entityType: 'user',
      entityId: user!.id,
      after: { login },
    });
    return { user: user!, created: !existing };
  });
  await topUpDemo(ctx, result.user.id);
  return result;
}

/**
 * Add `amount` of play money on top of the balance (`ops demo:fund`). The refill only tops up to
 * DEMO_BALANCE_CENTS, so anything above it stays until it is spent. Demo accounts only.
 */
export async function fundDemoAccount(ctx: CoreContext, actor: Actor, rawLogin: string, amount: bigint): Promise<{ user: UserRow; balance: bigint }> {
  if (amount <= 0n) throw new DomainError('VALIDATION', 'The amount must be more than $0.');
  const email = demoEmail(rawLogin);
  const [user] = await ctx.db.select().from(schema.users).where(eq(schema.users.email, email));
  if (!user || user.deletedAt || !(await isDemoUser(ctx.db, user.id))) throw new DomainError('NOT_FOUND', `No demo account ${rawLogin}`);
  await inTransaction(ctx.db, async (tx) => {
    await ensureDemoFundingAccount(tx);
    await lockUserCash(tx, user.id);
    await postDemoFunding(tx, { userId: user.id, amount, seq: randomUUID() });
    await writeAudit(tx, { actor, action: 'ops.demo_funded', entityType: 'user', entityId: user.id, after: { amountCents: amount.toString() } });
  });
  return { user, balance: await getUserCashBalance(ctx.db, user.id) };
}

/** Change a demo account's login (`ops demo:rename`). Balance, collection, username and password stay. */
export async function renameDemoAccount(ctx: CoreContext, actor: Actor, rawFrom: string, rawTo: string): Promise<UserRow> {
  const from = demoEmail(rawFrom);
  const to = demoEmail(rawTo);
  return inTransaction(ctx.db, async (tx) => {
    const [user] = await tx.select().from(schema.users).where(eq(schema.users.email, from));
    if (!user || user.deletedAt || !(await isDemoUser(tx, user.id))) throw new DomainError('NOT_FOUND', `No demo account ${rawFrom}`);
    if (from === to) return user;
    const [taken] = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, to));
    if (taken) throw new DomainError('VALIDATION', `${normalizeDemoLogin(rawTo)} is already an account; pick another name`);
    const [renamed] = await tx
      .update(schema.users)
      .set({ email: to, displayName: normalizeDemoLogin(rawTo) })
      .where(eq(schema.users.id, user.id))
      .returning();
    await writeAudit(tx, { actor, action: 'ops.demo_account_renamed', entityType: 'user', entityId: user.id, before: { login: normalizeDemoLogin(rawFrom) }, after: { login: normalizeDemoLogin(rawTo) } });
    return renamed!;
  });
}
