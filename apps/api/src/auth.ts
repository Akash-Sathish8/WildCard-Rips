import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { schema, type Db } from '@rip/db';
import { DomainError, ensureUserCashAccount, inTransaction, isRegionListed, loadComplianceSnapshot, normalizeRegion, type CoreContext } from '@rip/core';

export type UserRow = typeof schema.users.$inferSelect;

const CODE_TTL_MS = 10 * 60_000;
const MAX_CODES_PER_WINDOW = 5;
const CODE_WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashCode(secret: string, email: string, code: string): string {
  return createHmac('sha256', secret).update(`${email}:${code}`).digest('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function userDto(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    role: u.role,
    kycStatus: u.kycStatus,
    createdAt: u.createdAt.toISOString(),
  };
}

/** Issue a 6-digit code. Rate limited per email. Returns the code so the caller can send it. */
export async function startEmailLogin(db: Db, secret: string, rawEmail: string, now: Date): Promise<{ email: string; code: string }> {
  const email = normalizeEmail(rawEmail);
  const recent = await db
    .select({ id: schema.emailLoginCodes.id })
    .from(schema.emailLoginCodes)
    .where(and(eq(schema.emailLoginCodes.email, email), gt(schema.emailLoginCodes.createdAt, new Date(now.getTime() - CODE_WINDOW_MS))));
  if (recent.length >= MAX_CODES_PER_WINDOW) {
    throw new DomainError('RATE_LIMITED', 'Too many codes requested. Try again in a few minutes.');
  }
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  await db.insert(schema.emailLoginCodes).values({
    email,
    codeHash: hashCode(secret, email, code),
    expiresAt: new Date(now.getTime() + CODE_TTL_MS),
    createdAt: now,
  });
  return { email, code };
}

/**
 * Check a code and open a session. New users are created here; signup is
 * refused from blocked regions (purchases re-check on every request).
 */
export async function verifyEmailLogin(
  ctx: CoreContext,
  secret: string,
  input: { email: string; code: string; region: string | null; userAgent: string | null; ip: string | null },
): Promise<{ token: string; user: UserRow }> {
  const email = normalizeEmail(input.email);
  const now = ctx.now();
  const [row] = await ctx.db
    .select()
    .from(schema.emailLoginCodes)
    .where(and(eq(schema.emailLoginCodes.email, email), isNull(schema.emailLoginCodes.consumedAt), gt(schema.emailLoginCodes.expiresAt, now)))
    .orderBy(desc(schema.emailLoginCodes.createdAt))
    .limit(1);
  const invalid = new DomainError('UNAUTHENTICATED', 'That code is invalid or expired');
  if (!row || row.attempts >= MAX_ATTEMPTS) throw invalid;
  const a = Buffer.from(row.codeHash, 'hex');
  const b = Buffer.from(hashCode(secret, email, input.code), 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await ctx.db
      .update(schema.emailLoginCodes)
      .set({ attempts: row.attempts + 1 })
      .where(eq(schema.emailLoginCodes.id, row.id));
    throw invalid;
  }

  const region = normalizeRegion(input.region);
  return inTransaction(ctx.db, async (tx) => {
    const consumed = await tx
      .update(schema.emailLoginCodes)
      .set({ consumedAt: now })
      .where(and(eq(schema.emailLoginCodes.id, row.id), isNull(schema.emailLoginCodes.consumedAt)))
      .returning({ id: schema.emailLoginCodes.id });
    if (consumed.length === 0) throw invalid;

    let [user] = await tx.select().from(schema.users).where(eq(schema.users.email, email));
    if (!user) {
      if (region) {
        const snap = await loadComplianceSnapshot(tx);
        if (isRegionListed(snap.blockedRegions, region)) {
          throw new DomainError('REGION_BLOCKED', 'Sign-ups are not available in your region', { region });
        }
      }
      [user] = await tx.insert(schema.users).values({ email, signupRegion: region }).returning();
    }
    await ensureUserCashAccount(tx, user!.id);
    const token = randomBytes(32).toString('base64url');
    await tx.insert(schema.sessions).values({
      tokenHash: hashToken(token),
      userId: user!.id,
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
      userAgent: input.userAgent,
      ip: input.ip,
    });
    return { token, user: user! };
  });
}

export function bearerToken(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h) return null;
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(h);
  return m?.[1] ?? null;
}

export async function userForToken(db: Db, token: string, now: Date): Promise<UserRow | null> {
  const [row] = await db
    .select({ user: schema.users })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.tokenHash, hashToken(token)), isNull(schema.sessions.revokedAt), gt(schema.sessions.expiresAt, now)));
  return row?.user ?? null;
}

export async function revokeSession(db: Db, token: string, now: Date): Promise<void> {
  await db.update(schema.sessions).set({ revokedAt: now }).where(eq(schema.sessions.tokenHash, hashToken(token)));
}
