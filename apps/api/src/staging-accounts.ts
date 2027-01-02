/**
 * Staging's two test accounts, a member with $1,000 of play money and an admin, for whoever tests
 * the site signed in. Logins come from the environment (scripts/seed-staging.ts). Running it again
 * sets the passwords again and signs both out everywhere.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { hash as hashPassword } from '@node-rs/argon2';
import { inTransaction, schema } from '@rip/db';
import { ensureUserCashAccount, startDeposit, writeAudit, type CoreContext } from '@rip/core';
import { normalizeEmail, PASSWORD_MAX } from './auth';
import type { Env } from './env';
import { fakePayments } from './providers';
import { TERMS_VERSION } from './terms';

/** Longer than a player's minimum: staging is on the internet and asks for no code. */
export const STAGING_PASSWORD_MIN = 16;

export interface StagingLogin {
  email: string;
  password: string;
}

/** The two logins from STAGING_{MEMBER,ADMIN}_{EMAIL,PASSWORD}. Errors name the setting, never its value. */
export function stagingLogins(source: NodeJS.ProcessEnv): { member: StagingLogin; admin: StagingLogin } {
  const login = (who: 'MEMBER' | 'ADMIN'): StagingLogin => {
    const email = normalizeEmail(source[`STAGING_${who}_EMAIL`] ?? '');
    const password = source[`STAGING_${who}_PASSWORD`] ?? '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(`STAGING_${who}_EMAIL must be an email address`);
    if (password.length < STAGING_PASSWORD_MIN || password.length > PASSWORD_MAX) {
      throw new Error(`STAGING_${who}_PASSWORD must be ${STAGING_PASSWORD_MIN} to ${PASSWORD_MAX} characters`);
    }
    return { email, password };
  };
  const member = login('MEMBER');
  const admin = login('ADMIN');
  if (member.email === admin.email) throw new Error('STAGING_MEMBER_EMAIL and STAGING_ADMIN_EMAIL must differ');
  if (member.password === admin.password) throw new Error('STAGING_MEMBER_PASSWORD and STAGING_ADMIN_PASSWORD must differ');
  return { member, admin };
}

export async function seedStagingAccounts(ctx: CoreContext, env: Pick<Env, 'ENVIRONMENT' | 'NODE_ENV'>, logins: { member: StagingLogin; admin: StagingLogin }): Promise<void> {
  if (env.ENVIRONMENT !== 'staging' || env.NODE_ENV === 'production') throw new Error('The test accounts are for ENVIRONMENT=staging only');
  const now = ctx.now();
  const upsert = async ({ email, password }: StagingLogin, role: 'user' | 'admin', displayName: string): Promise<string> => {
    const fields = { passwordHash: await hashPassword(password), role, blockedAt: null, homeRegion: 'NC', termsAcceptedAt: now, termsVersion: TERMS_VERSION, onboardedAt: now };
    return inTransaction(ctx.db, async (tx) => {
      const [user] = await tx
        .insert(schema.users)
        .values({ email, displayName, legalFirstName: 'Staging', legalLastName: displayName, claimedDateOfBirth: '1995-06-15', signupRegion: 'US-NC', ...fields })
        .onConflictDoUpdate({ target: schema.users.email, set: fields })
        .returning({ id: schema.users.id });
      const userId = user!.id;
      await ensureUserCashAccount(tx, userId);
      await tx.insert(schema.addresses).values({ userId, line1: '100 E Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' }).onConflictDoNothing();
      await tx.update(schema.sessions).set({ revokedAt: now }).where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt)));
      await writeAudit(tx, { actor: { type: 'system', name: 'seed-staging' }, action: 'staging.account_seeded', entityType: 'user', entityId: userId, after: { role } });
      return userId;
    });
  };
  await upsert(logins.admin, 'admin', 'Admin');
  const member = await upsert(logins.member, 'user', 'Member');
  // The same key each time: one deposit, however often this runs.
  await startDeposit(ctx, fakePayments, {
    userId: member,
    amountCents: 100_000n,
    idempotencyKey: 'seed-staging-member',
    geo: { ipRegion: 'US-NC', addressRegion: null },
    payer: { email: logins.member.email, firstName: 'Staging', lastName: 'Member', address: null, ip: '127.0.0.1' },
  });
}
