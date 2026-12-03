import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, eq, sql } from 'drizzle-orm';
import { rawAll, schema } from '@rip/db';
import { DEMO_GEO, demoLocked, isDemoUser, signInDemo, topUpDemo } from './demo';
import {
  DomainError,
  assertIdempotencyKey,
  assertRegionAllows,
  decryptSecret,
  listCategories,
  viewerFeatures,
  VOLATILITIES,
  fairnessStateDto,
  getActiveSeed,
  getPackDetail,
  getPullView,
  getUserCashBalance,
  getVault,
  getWallet,
  listPacks,
  listPulls,
  purchasePack,
  rotateSeed,
  sellBack,
  setClientSeed,
  startDeposit,
  startWalletLink,
  walletLinkChallenge,
  completeWalletLink,
  listLinkedWallets,
  unlinkWallet,
  vaultPull,
  shipQuote,
  requestShipment,
  listShipments,
  withdrawalLimits,
  requestWithdrawal,
  listWithdrawals,
  setKycStatus,
  type GeoContext,
  type ShipmentItem,
  type ShipmentRow,
  type WithdrawalRow,
  assertNoHold,
  deletionPreview,
  writeAudit,
} from '@rip/core';
import type { AppDeps } from './app';
import {
  PASSWORD_MAX,
  addressFor,
  bearerToken,
  deleteAccount,
  endAppleAccess,
  finishPasswordReset,
  loadUserDto,
  normalizeEmail,
  revokeSession,
  saveAppleRefreshToken,
  decodeAppleRefreshToken,
  signInWithIdentity,
  startEmailLogin,
  startPasswordReset,
  verifyEmailLogin,
  type UserRow,
} from './auth';
import { clearSessionCookie, cookieToken, isWebClient, setSessionCookie } from './web-session';
import {
  POSTAL_CODE_RE,
  US_STATES,
  addressLine,
  addressRegionFor,
  completeOnboarding,
  detailsNeededToDeposit,
  missingIdentityDetails,
  movesAddress,
  requireProfile,
  requireCurrentTerms,
  acceptCurrentTerms,
  saveEligibility,
  updateAddress,
  updateProfile,
} from './profile';
import { DEPOSITS_CLOSED_MESSAGE, rateLimitIp } from './providers';
import { REPORT_REASONS, publicCollection, reportUser, setCollectionVisibility, setUsername } from './community';
import { fakePayouts, verifyCoinflowWebhook, type CoinflowEvent } from './coinflow';
import { closeOpenDeposits, handleCoinflowEvent } from './coinflow-webhook';
import { verifyNmiWebhook, type NmiEvent } from './nmi';
import { handleNmiEvent } from './nmi-webhook';
import { creditDepositPayment } from './deposit-credit';
import { assertCardAttemptsLeft, recordDecline } from './card-declines';
import { usdcDto, usdcInstructions } from './usdc';
import { checkPayoutAddress } from './usdc-payouts';
import { fakeKyc } from './kyc';

const CentsString = z.string().regex(/^\d{1,15}$/, 'Expected integer cents as a string');
const Uuid = z.string().uuid();
const IdParams = z.object({ id: Uuid });
/**
 * Deleting the account or moving the shipping address needs a sign-in this recent (a stolen
 * session alone can't wipe balance and collection, or redirect bottles).
 */
export const REAUTH_WINDOW_MS = 10 * 60_000;
/** Password checks (argon2) per email per 15 minutes, from any IP. */
const PASSWORD_CHECKS_PER_EMAIL = 20;

function assertRecentSignIn(req: FastifyRequest, now: Date, message: string): void {
  if (!req.signedInAt || now.getTime() - req.signedInAt.getTime() > REAUTH_WINDOW_MS) {
    throw new DomainError('REAUTH_REQUIRED', message, { windowSeconds: REAUTH_WINDOW_MS / 1000 });
  }
}

function shipmentDto(s: ShipmentRow & { item?: ShipmentItem }) {
  return {
    id: s.id,
    pullId: s.pullId,
    item: s.item ?? null,
    status: s.status,
    feeCents: s.feeCents.toString(),
    address: { recipientName: s.recipientName, line1: s.line1, line2: s.line2, city: s.city, region: s.region, postalCode: s.postalCode },
    carrier: s.carrier,
    trackingNumber: s.trackingNumber,
    createdAt: s.createdAt.toISOString(),
    shippedAt: s.shippedAt?.toISOString() ?? null,
    deliveredAt: s.deliveredAt?.toISOString() ?? null,
  };
}

function withdrawalDto(w: WithdrawalRow) {
  return {
    id: w.id,
    amountCents: w.amountCents.toString(),
    status: w.status,
    payoutMethod: w.payoutMethod === 'usdc_solana' ? 'usdc_solana' : 'bank',
    payoutAddress: w.payoutAddress ?? null,
    // The Solana signature of a USDC payout, so the player can look it up.
    payoutSignature: w.payoutMethod === 'usdc_solana' && w.status === 'paid' ? w.reference : null,
    createdAt: w.createdAt.toISOString(),
    decidedAt: w.decidedAt?.toISOString() ?? null,
  };
}

function requireUser(req: FastifyRequest): UserRow {
  if (!req.user) throw new DomainError('UNAUTHENTICATED', 'Sign in to continue');
  return req.user;
}

function idempotencyKey(req: FastifyRequest): string {
  const raw = req.headers['idempotency-key'];
  const key = Array.isArray(raw) ? raw[0] : raw;
  if (!key) throw new DomainError('VALIDATION', 'Idempotency-Key header is required');
  assertIdempotencyKey(key);
  return key;
}

/**
 * The name to charge: the legal name (collected at the first deposit) by default, and when the card
 * form still shows it, its own first/last split. A different name typed on the card form wins
 * ("Ann Marie Lee" -> Ann Marie / Lee).
 */
export function cardholder(typed: string | undefined, user: Pick<UserRow, 'legalFirstName' | 'legalLastName'>): { firstName: string | null; lastName: string | null } {
  const words = typed?.split(/\s+/).filter(Boolean) ?? [];
  const legal = { firstName: user.legalFirstName, lastName: user.legalLastName };
  if (words.length === 0) return legal;
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  if (legal.firstName && legal.lastName && norm(words.join(' ')) === norm(`${legal.firstName} ${legal.lastName}`)) return legal;
  if (words.length === 1) return { firstName: words[0]!, lastName: null };
  return { firstName: words.slice(0, -1).join(' '), lastName: words[words.length - 1]! };
}

export async function registerRoutes(root: FastifyInstance, deps: AppDeps): Promise<void> {
  const app = root.withTypeProvider<ZodTypeProvider>();
  const { ctx } = deps;
  // Spec §8: both the IP region and the address region must be allowed.
  const geoOf = async (req: FastifyRequest): Promise<GeoContext> =>
    req.user && (await isDemoUser(ctx.db, req.user.id))
      ? DEMO_GEO
      : {
          ipRegion: deps.geo.regionFor(req),
          addressRegion: req.user ? await addressRegionFor(ctx.db, req.user.id) : null,
        };
  /** Demo accounts (src/demo.ts): their balance never runs out. */
  const demoTopUp = async (req: FastifyRequest) => {
    if (req.user && (await isDemoUser(ctx.db, req.user.id))) {
      await topUpDemo(ctx, req.user.id);
      return true;
    }
    return false;
  };
  // What demo accounts can't do: anything that moves real money or real bottles, or ends the account.
  const DEMO_LOCKED_ROUTES = new Set([
    'DELETE /me',
    'POST /pulls/:id/ship',
    'POST /wallet/withdrawals',
    'POST /me/identity/session',
    'PUT /me/payout-destination',
    'POST /me/payout-account/link',
    'POST /wallet/linked-wallets/start',
    'DELETE /wallet/linked-wallets/:address',
    'POST /wallet/deposit',
    'POST /wallet/deposits/:id/pay',
    'POST /wallet/deposits/:id/check',
    'POST /wallet/usdc/check',
  ]);
  // preValidation: refused before the body is even checked.
  app.addHook('preValidation', async (req) => {
    if (!req.user || !DEMO_LOCKED_ROUTES.has(`${req.method} ${req.routeOptions.url}`)) return;
    if (await isDemoUser(ctx.db, req.user.id)) throw demoLocked();
  });
  const clientIp = deps.clientIp ?? ((req: FastifyRequest) => req.ip);
  // What rate limits count against: the IP, with IPv6 cut to its /64.
  const limitIp = (req: FastifyRequest) => rateLimitIp(clientIp(req));
  const payouts = deps.payouts ?? fakePayouts;
  const kyc = deps.kyc ?? fakeKyc;
  // One IP cycling through many addresses: bounds emails sent, argon2 work and code guesses.
  // In-memory, so per instance; move to Redis if the API ever runs more than one.
  const emailAuthPerIp = deps.emailAuthPerIp ?? 30;
  const ipLimit = (name: string) => {
    const limiter = app.createRateLimit({ max: emailAuthPerIp, timeWindow: '15 minutes', keyGenerator: (req) => `${name}|${limitIp(req)}` });
    return async (req: FastifyRequest) => {
      const result = await limiter(req);
      if (!result.isAllowed && result.isExceeded) throw new DomainError('RATE_LIMITED', 'Too many tries. Try again in a few minutes.');
    };
  };
  const startPerIp = ipLimit('email-start');
  const verifyPerIp = ipLimit('email-verify');
  const resetStartPerIp = ipLimit('reset-start');
  const resetFinishPerIp = ipLimit('reset-finish');
  const socialPerIp = ipLimit('social');
  // Password checks for one email from many IPs: a cap on the email alone.
  const passwordLimiter = app.createRateLimit({
    max: PASSWORD_CHECKS_PER_EMAIL,
    timeWindow: '15 minutes',
    keyGenerator: (req) => `password|${normalizeEmail((req.body as { email: string }).email)}`,
  });
  const passwordChecksPerEmail = async (req: FastifyRequest) => {
    const result = await passwordLimiter(req);
    if (!result.isAllowed && result.isExceeded) throw new DomainError('RATE_LIMITED', 'Too many tries. Try again in a few minutes.');
  };
  // Charging card tokens: a cap per signed-in user, so the card form can't be used to test stolen cards.
  const payLimiter = app.createRateLimit({ max: 10, timeWindow: '15 minutes', keyGenerator: (req) => `deposit-pay|${req.user?.id ?? limitIp(req)}` });
  const payPerUser = async (req: FastifyRequest) => {
    const result = await payLimiter(req);
    if (!result.isAllowed && result.isExceeded) throw new DomainError('RATE_LIMITED', 'Too many card attempts. Try again in a few minutes.');
  };
  const reportPerIp = ipLimit('report');
  const sessionMeta = (req: FastifyRequest) => ({ region: deps.geo.regionFor(req), userAgent: req.headers['user-agent'] ?? null, ip: clientIp(req) });
  const signup = deps.signup ?? { inviteOnly: false };
  const web = deps.web ?? { secure: true, origins: [] };
  const clientKind = (req: FastifyRequest) => (isWebClient(req) ? ('web' as const) : ('app' as const));

  /**
   * A new session: the iOS app gets the token in the body (it keeps it in the Keychain); the web
   * app gets it only as an httpOnly cookie, never readable by page script.
   */
  const issueSession = async (req: FastifyRequest, reply: FastifyReply, token: string, user: UserRow) => {
    const userDto = await loadUserDto(ctx.db, user);
    if (isWebClient(req)) {
      setSessionCookie(reply, web, token);
      return { user: userDto };
    }
    return { token, user: userDto };
  };

  app.get('/health', async () => ({ ok: true }));

  // For uptime checks: also proves the database answers.
  app.get('/health/ready', async (_req, reply) => {
    try {
      await rawAll(ctx.db, sql`select 1`);
      return { ok: true };
    } catch {
      return reply.status(503).send({ ok: false });
    }
  });

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------

  app.post(
    '/auth/email/start',
    {
      // `email` is an email address, or a demo account's login name (src/demo.ts).
      schema: { body: z.object({ email: z.string().trim().min(1).max(254), password: z.string().min(1).max(PASSWORD_MAX) }) },
      // Password guesses: 10 per address per IP per 15 minutes (@fastify/rate-limit).
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '15 minutes',
          hook: 'preHandler',
          keyGenerator: (req: FastifyRequest) => `${limitIp(req)}|${normalizeEmail((req.body as { email: string }).email)}`,
        },
      },
    },
    async (req, reply) => {
      await startPerIp(req);
      await passwordChecksPerEmail(req);
      if (!req.body.email.includes('@')) {
        // A demo login signs in here and now: no code, no onboarding.
        const demo = await signInDemo(ctx, req.body.email, req.body.password, sessionMeta(req));
        if (!demo) throw new DomainError('VALIDATION', 'Enter a valid email address.', { field: 'email' });
        return { ok: true, ...(await issueSession(req, reply, demo.token, demo.user)) };
      }
      if (!z.string().email().safeParse(req.body.email).success) {
        throw new DomainError('VALIDATION', 'Enter a valid email address.', { field: 'email' });
      }
      // App Review's account gets its fixed code and no email; the password check is the same.
      const review = deps.reviewAccount;
      const fixedCode = review && normalizeEmail(req.body.email) === normalizeEmail(review.email) ? review.code : undefined;
      const { email, code, outcome } = await startEmailLogin(ctx.db, deps.sessionSecret, req.body.email, req.body.password, ctx.now(), {
        fixedCode,
        policy: signup,
      });
      // The same answer whatever the email: whether it has an account, needs an invite, or the
      // password was right is for its inbox (and the verify step) to know.
      if (!fixedCode) {
        if (outcome === 'code') await deps.email.sendLoginCode(email, code);
        else await deps.email.sendNotice?.(email, { kind: outcome === 'invite_only' ? 'invite_only' : 'codes_paused' });
      }
      return deps.exposeDevCodes && outcome === 'code' ? { ok: true, devCode: code } : { ok: true };
    },
  );

  app.post(
    '/auth/email/verify',
    { schema: { body: z.object({ email: z.string().email().max(254), code: z.string().regex(/^\d{6}$/) }) } },
    async (req, reply) => {
      await verifyPerIp(req);
      const { token, user } = await verifyEmailLogin(
        ctx,
        deps.sessionSecret,
        { email: req.body.email, code: req.body.code, ...sessionMeta(req) },
        signup,
      );
      return issueSession(req, reply, token, user);
    },
  );

  // Forgot password. Step 1 answers the same whether or not the account exists.
  app.post('/auth/password/reset/start', { schema: { body: z.object({ email: z.string().email().max(254) }) } }, async (req) => {
    await resetStartPerIp(req);
    const reset = await startPasswordReset(ctx.db, deps.sessionSecret, req.body.email, ctx.now());
    if (reset.outcome === 'code') await deps.email.sendPasswordResetCode?.(reset.email, reset.code);
    else if (reset.outcome === 'locked') await deps.email.sendNotice?.(reset.email, { kind: 'codes_paused' });
    return deps.exposeDevCodes && reset.outcome === 'code' ? { ok: true, devCode: reset.code } : { ok: true };
  });

  app.post(
    '/auth/password/reset/finish',
    {
      schema: {
        // Reset codes are 8 digits.
        body: z.object({ email: z.string().email().max(254), code: z.string().regex(/^\d{8}$/), newPassword: z.string().min(1).max(PASSWORD_MAX) }),
      },
    },
    async (req, reply) => {
      await resetFinishPerIp(req);
      const { token, user } = await finishPasswordReset(ctx, deps.sessionSecret, { ...req.body, ...sessionMeta(req) });
      return issueSession(req, reply, token, user);
    },
  );

  const NamePart = z.string().trim().min(1).max(60);

  app.post(
    '/auth/apple',
    {
      schema: {
        body: z.object({
          identityToken: z.string().min(1).max(8192),
          rawNonce: z.string().min(16).max(128),
          firstName: NamePart.optional(),
          lastName: NamePart.optional(),
          authorizationCode: z.string().min(1).max(2048).optional(),
          /** Web only: the redirect URI the sign-in was started with (Apple's code exchange checks it). */
          redirectUri: z.string().url().max(512).optional(),
        }),
      },
    },
    async (req, reply) => {
      await socialPerIp(req);
      const identity = await deps.identity.verifyApple(req.body.identityToken, req.body.rawNonce);
      const displayName = [req.body.firstName, req.body.lastName].filter(Boolean).join(' ') || null;
      const { token, user } = await signInWithIdentity(ctx, identity, { ...sessionMeta(req), displayName }, signup);
      // Keep a refresh token so access can be revoked at Apple if the account is deleted.
      // Sign-in itself doesn't depend on it, so a failure here is logged, not returned.
      if (req.body.authorizationCode && deps.appleTokens) {
        try {
          // The web's Services ID needs its own client id (and redirect URI) for the exchange.
          const client = deps.appleWebClientId && identity.clientId === deps.appleWebClientId ? identity.clientId : undefined;
          const token = await deps.appleTokens.exchangeCode(req.body.authorizationCode, client ? { clientId: client, redirectUri: req.body.redirectUri } : undefined);
          await saveAppleRefreshToken(ctx, identity.subject, { token, clientId: client });
        } catch (err) {
          req.log.warn({ err }, 'Apple authorization code exchange failed');
        }
      }
      return issueSession(req, reply, token, user);
    },
  );

  // Apple's server-to-server notifications (set the URL on the App ID's Sign in with Apple settings).
  app.post('/auth/apple/notifications', { schema: { body: z.object({ payload: z.string().min(1).max(16384) }) } }, async (req) => {
    const event = await deps.identity.verifyAppleNotification(req.body.payload);
    if (event && (event.type === 'consent-revoked' || event.type === 'account-delete')) await endAppleAccess(ctx, event.subject);
    return { ok: true };
  });

  const RawNonce = z.string().min(16).max(128);

  app.post('/auth/google', { schema: { body: z.object({ idToken: z.string().min(1).max(8192), rawNonce: RawNonce }) } }, async (req, reply) => {
    await socialPerIp(req);
    const identity = await deps.identity.verifyGoogle(req.body.idToken, req.body.rawNonce);
    const displayName = [identity.givenName, identity.familyName].filter(Boolean).join(' ') || null;
    const { token, user } = await signInWithIdentity(ctx, identity, { ...sessionMeta(req), displayName }, signup);
    return issueSession(req, reply, token, user);
  });

  app.post('/auth/logout', async (req, reply) => {
    const token = bearerToken(req) ?? cookieToken(req, web);
    if (token) await revokeSession(ctx.db, token, ctx.now());
    if (isWebClient(req)) clearSessionCookie(reply, web);
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const user = requireUser(req);
    await demoTopUp(req);
    const [balance, seed] = await Promise.all([getUserCashBalance(ctx.db, user.id), getActiveSeed(ctx, user.id)]);
    return { user: await loadUserDto(ctx.db, user), balanceCents: balance.toString(), fairness: fairnessStateDto(seed) };
  });

  // What deleting the account would give up, for the confirmation. The app sends balanceCents and
  // items back with DELETE /me; the server refuses (BALANCE_CHANGED) if either changed meanwhile.
  app.get('/me/deletion', async (req) => {
    const user = requireUser(req);
    const p = await deletionPreview(ctx.db, user.id);
    return {
      balanceCents: p.balanceCents.toString(),
      withdrawableCents: p.withdrawableCents.toString(),
      items: p.items,
      shippingItems: p.shippingItems,
      pendingWithdrawals: p.pendingWithdrawals.map((w) => ({ id: w.id, amountCents: w.amountCents.toString() })),
      withdrawalsEnabled: deps.withdrawalsEnabled === true,
    };
  });

  const DeleteMeBody = z.object({ expectedBalanceCents: CentsString.optional(), expectedItems: z.number().int().min(0).optional() }).nullish();
  app.delete('/me', { schema: { body: DeleteMeBody } }, async (req, reply) => {
    const user = requireUser(req);
    assertRecentSignIn(req, ctx.now(), 'For your security, sign in again, then delete your account.');
    // Forfeit exactly what the user confirmed. An app too old to say only deletes an empty account.
    const deleted = await deleteAccount(ctx, user.id, {
      expectedBalanceCents: BigInt(req.body?.expectedBalanceCents ?? '0'),
      expectedItems: req.body?.expectedItems ?? 0,
      withdrawalsEnabled: deps.withdrawalsEnabled === true,
    });
    if (isWebClient(req)) clearSessionCookie(reply, web);
    // Close unpaid deposits: a checkout link paid after this is refunded when its webhook arrives.
    await closeOpenDeposits(ctx, user.id);
    // The account is gone either way; a token Apple wouldn't revoke is an ops follow-up.
    for (const enc of deleted.appleRefreshTokens) {
      try {
        if (!deps.appleTokens) throw new Error('Sign in with Apple key is not configured');
        const refresh = decodeAppleRefreshToken(decryptSecret(enc, ctx.seedKey));
        await deps.appleTokens.revoke(refresh.token, refresh.clientId);
      } catch (err) {
        req.log.error({ err }, 'Apple token revocation failed');
        await ctx.alerts.send({ severity: 'warning', code: 'APPLE_REVOKE_FAILED', message: 'Could not revoke an Apple token for a deleted account', data: { userId: user.id } });
      }
    }
    return { ok: true, forfeitedCents: deleted.forfeitedCents.toString(), forfeitedItems: deleted.forfeitedItems };
  });

  // -------------------------------------------------------------------------
  // Onboarding: state + 18+ / Terms. Legal name and birthday (KYC) and the street
  // address (shipping) are collected later, when they're needed.
  // -------------------------------------------------------------------------

  app.put(
    '/me/eligibility',
    {
      schema: {
        body: z.object({
          region: z.string().trim().toUpperCase().refine((r) => (US_STATES as readonly string[]).includes(r), 'Choose a US state'),
          acceptTerms: z.boolean(),
        }),
      },
    },
    async (req) => {
      const user = await saveEligibility(ctx, requireUser(req), req.body);
      return { user: await loadUserDto(ctx.db, user) };
    },
  );

  app.put(
    '/me/profile',
    {
      schema: {
        body: z.object({
          legalFirstName: NamePart,
          legalLastName: NamePart,
          dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
        }),
      },
    },
    async (req) => {
      const user = await updateProfile(ctx, requireUser(req), req.body);
      return { user: await loadUserDto(ctx.db, user) };
    },
  );

  app.put(
    '/me/address',
    {
      schema: {
        body: z.object({
          line1: z.string().trim().min(1).max(100),
          line2: z.string().trim().max(100).nullish(),
          city: z.string().trim().min(1).max(60),
          region: z.string().trim().toUpperCase().refine((r) => (US_STATES as readonly string[]).includes(r), 'Choose a US state'),
          postalCode: z.string().trim().regex(POSTAL_CODE_RE, 'Enter a 5-digit ZIP'),
          recipientName: z.string().trim().min(2).max(80).nullish(),
        }),
      },
    },
    async (req) => {
      const user = requireUser(req);
      // Replacing a saved address with another place needs a recent sign-in, and the account's
      // inbox hears about it. The first address (sign-up, shipping, withdraw details) doesn't.
      const moving = movesAddress(await addressFor(ctx.db, user.id), req.body);
      if (moving) assertRecentSignIn(req, ctx.now(), 'For your security, sign in again, then change your address.');
      const saved = await updateAddress(ctx, user, req.body);
      if (moving) {
        try {
          await deps.email.sendNotice?.(user.email, { kind: 'address_changed', address: addressLine(saved) });
        } catch (err) {
          req.log.error({ err }, 'address change notice failed');
        }
      }
      return { user: await loadUserDto(ctx.db, user) };
    },
  );

  // The Terms changed since the user last accepted them (user.termsCurrent false): accept again.
  app.post('/me/terms', async (req) => {
    const user = await acceptCurrentTerms(ctx, requireUser(req));
    return { user: await loadUserDto(ctx.db, user) };
  });

  app.post('/me/onboarding/complete', async (req) => {
    const user = await completeOnboarding(ctx, requireUser(req));
    return { user: await loadUserDto(ctx.db, user) };
  });

  // -------------------------------------------------------------------------
  // Usernames and public collections
  // -------------------------------------------------------------------------

  app.put('/me/username', { schema: { body: z.object({ username: z.string().max(40) }) } }, async (req) => {
    const user = await setUsername(ctx, requireUser(req), req.body.username);
    return { user: await loadUserDto(ctx.db, user) };
  });

  app.put('/me/collection/visibility', { schema: { body: z.object({ public: z.boolean() }) } }, async (req) => {
    const user = await setCollectionVisibility(ctx, requireUser(req), req.body.public);
    return { user: await loadUserDto(ctx.db, user) };
  });

  const UsernameParams = z.object({ username: z.string().min(1).max(40) });

  app.get('/users/:username/collection', { schema: { params: UsernameParams } }, async (req) => {
    requireUser(req);
    return publicCollection(ctx, req.params.username);
  });

  app.post(
    '/users/:username/report',
    { schema: { params: UsernameParams, body: z.object({ reason: z.enum(REPORT_REASONS), note: z.string().trim().max(500).optional() }) } },
    async (req) => {
      await reportPerIp(req);
      await reportUser(ctx, requireUser(req), req.params.username, req.body.reason, req.body.note);
      return { ok: true };
    },
  );

  // -------------------------------------------------------------------------
  // Catalog
  // -------------------------------------------------------------------------

  // Each category's manifest (noun, shelves, art kind): everything the apps need to show it.
  app.get('/categories', async (req) => ({ categories: await listCategories(ctx, deps.geo.regionFor(req), req.user?.id ?? null) }));

  app.get('/packs', { schema: { querystring: z.object({ category: z.string().max(32).optional() }) } }, async (req) => {
    const region = deps.geo.regionFor(req);
    const userId = req.user?.id ?? null;
    const [packs, categories, features] = await Promise.all([
      listPacks(ctx, { categoryId: req.query.category, region, userId }),
      listCategories(ctx, region, userId),
      viewerFeatures(ctx, region, userId),
    ]);
    // The manifests ride along so the Packs screen builds its shelves from one request.
    return { packs, categories, features };
  });

  app.get('/packs/:id', { schema: { params: IdParams } }, async (req) =>
    getPackDetail(ctx, req.params.id, req.user?.id ?? null, { region: deps.geo.regionFor(req) }),
  );

  app.post(
    '/packs/:id/purchase',
    { schema: { params: IdParams, body: z.object({ expectedPriceCents: CentsString.optional(), volatility: z.enum(VOLATILITIES).optional(), expectedOddsVersion: z.string().regex(/^[0-9a-f]{64}$/).optional() }) } },
    async (req) => {
      const user = requireUser(req);
      if (!(await demoTopUp(req))) {
        await requireProfile(ctx.db, user);
        requireCurrentTerms(user);
      }
      const { pullId, replayed } = await purchasePack(ctx, {
        userId: user.id,
        packId: req.params.id,
        idempotencyKey: idempotencyKey(req),
        geo: await geoOf(req),
        expectedPriceCents: req.body.expectedPriceCents === undefined ? undefined : BigInt(req.body.expectedPriceCents),
        volatility: req.body.volatility,
        expectedOddsVersion: req.body.expectedOddsVersion,
      });
      const [pull, balance] = await Promise.all([getPullView(ctx, pullId, user.id), getUserCashBalance(ctx.db, user.id)]);
      return { pull, balanceCents: balance.toString(), replayed };
    },
  );

  // -------------------------------------------------------------------------
  // Pulls and vault
  // -------------------------------------------------------------------------

  // `include=pool` adds each pull's pool snapshot (~25 KB each) for verifying many pulls at once.
  const IncludePool = z.enum(['pool']).optional();

  app.get(
    '/pulls',
    { schema: { querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), include: IncludePool }) } },
    async (req) => {
      const user = requireUser(req);
      return { pulls: await listPulls(ctx, user.id, req.query.limit, { includePool: req.query.include === 'pool' }) };
    },
  );

  app.get('/pulls/:id', { schema: { params: IdParams } }, async (req) => getPullView(ctx, req.params.id, requireUser(req).id));

  app.post(
    '/pulls/:id/sell',
    { schema: { params: IdParams, body: z.object({ expectedOfferCents: CentsString.optional() }) } },
    async (req) => {
      const user = requireUser(req);
      const { soldForCents } = await sellBack(ctx, {
        userId: user.id,
        pullId: req.params.id,
        idempotencyKey: idempotencyKey(req),
        geo: await geoOf(req),
        expectedOfferCents: req.body.expectedOfferCents === undefined ? undefined : BigInt(req.body.expectedOfferCents),
      });
      const [pull, balance] = await Promise.all([getPullView(ctx, req.params.id, user.id), getUserCashBalance(ctx.db, user.id)]);
      return { pull, balanceCents: balance.toString(), soldForCents };
    },
  );

  app.post('/pulls/:id/vault', { schema: { params: IdParams } }, async (req) => {
    const user = requireUser(req);
    await vaultPull(ctx, user.id, req.params.id);
    return { pull: await getPullView(ctx, req.params.id, user.id) };
  });

  app.get('/vault', { schema: { querystring: z.object({ include: IncludePool }) } }, async (req) =>
    getVault(ctx, requireUser(req).id, { includePool: req.query.include === 'pool' }),
  );

  // -------------------------------------------------------------------------
  // Shipping
  // -------------------------------------------------------------------------

  app.get('/pulls/:id/ship-quote', { schema: { params: IdParams } }, async (req) => {
    const q = await shipQuote(ctx, requireUser(req).id, req.params.id);
    return { quote: { ...q, valueCents: q.valueCents.toString(), feeCents: q.feeCents.toString() } };
  });

  app.post(
    '/pulls/:id/ship',
    { schema: { params: IdParams, body: z.object({ expectedFeeCents: CentsString.optional() }) } },
    async (req) => {
      const user = requireUser(req);
      await requireProfile(ctx.db, user);
      const { shipment } = await requestShipment(ctx, {
        userId: user.id,
        pullId: req.params.id,
        idempotencyKey: idempotencyKey(req),
        geo: await geoOf(req),
        expectedFeeCents: req.body.expectedFeeCents === undefined ? undefined : BigInt(req.body.expectedFeeCents),
      });
      const [pull, balance] = await Promise.all([getPullView(ctx, req.params.id, user.id), getUserCashBalance(ctx.db, user.id)]);
      return {
        shipment: shipmentDto({ ...shipment, item: { title: pull.item.title, imageUrl: pull.item.imageUrl } }),
        pull,
        balanceCents: balance.toString(),
      };
    },
  );

  app.get('/shipments', async (req) => ({ shipments: (await listShipments(ctx, requireUser(req).id)).map(shipmentDto) }));

  // -------------------------------------------------------------------------
  // Wallet
  // -------------------------------------------------------------------------

  const usdc = deps.usdc ?? null;
  const usdcDeposits = usdc?.cfg.deposits ? usdc : null;
  const depositMethods = (): Array<'usdc' | 'card'> => [...(usdcDeposits ? (['usdc'] as const) : []), ...(deps.payments.name !== 'none' ? (['card'] as const) : [])];
  const payoutMethods = (): Array<'usdc_solana' | 'bank'> => [...(usdc?.cfg.payouts ? (['usdc_solana'] as const) : []), 'bank'];
  async function payoutDestination(userId: string): Promise<{ method: 'usdc_solana'; address: string } | { method: 'bank' }> {
    const [row] = await ctx.db.select().from(schema.payoutDestinations).where(eq(schema.payoutDestinations.userId, userId));
    // A saved USDC address only counts while USDC payouts are on.
    if (row?.method === 'usdc_solana' && row.address && usdc?.cfg.payouts) return { method: 'usdc_solana', address: row.address };
    return { method: 'bank' };
  }
  const payoutDestinationDto = async (userId: string) => {
    const d = await payoutDestination(userId);
    return d.method === 'usdc_solana' ? { method: d.method, address: d.address } : { method: d.method, address: null };
  };
  const depositDto = (d: typeof schema.deposits.$inferSelect) => ({
    id: d.id,
    status: d.status,
    amountCents: d.amountCents.toString(),
    method: d.provider === 'usdc' ? 'usdc' : 'card',
    // What to send, while a USDC deposit waits for its transfer (so a reopened screen can show it again).
    usdc: d.provider === 'usdc' && d.status === 'pending' && usdc ? usdcDto(usdcInstructions(usdc.cfg, d.amountCents, d.expiresAt ?? d.createdAt)) : null,
  });

  app.get('/wallet', async (req) => {
    const user = requireUser(req);
    await demoTopUp(req);
    const [wallet, limits, withdrawals] = await Promise.all([
      getWallet(ctx, user.id),
      withdrawalLimits(ctx.db, user.id),
      listWithdrawals(ctx.db, user.id),
    ]);
    return {
      ...wallet,
      withdrawableCents: limits.withdrawableCents.toString(),
      unplayedCents: limits.unplayedCents.toString(),
      kycStatus: limits.kycStatus,
      withdrawalsEnabled: deps.withdrawalsEnabled === true,
      // False while there's no way to pay (no card processor, no USDC): Add funds says it opens soon.
      depositsEnabled: depositMethods().length > 0,
      // How Add funds can be paid, in the order to offer them: 'usdc' (send USDC on Solana) and/or 'card'.
      depositMethods: depositMethods(),
      // Where withdrawals can go: 'bank' always; 'usdc_solana' when USDC payouts are on.
      payoutMethods: payoutMethods(),
      payoutDestination: await payoutDestinationDto(user.id),
      // Wallets the player linked (signed for): USDC sent from them is credited at any amount.
      walletLinking: usdcDeposits !== null,
      // Where USDC goes (the same address every deposit shows): for sending from a linked wallet.
      usdcReceive: usdcDeposits ? { network: 'solana', token: 'USDC', mint: usdcDeposits.cfg.mint, address: usdcDeposits.cfg.display === 'ata' ? usdcDeposits.cfg.account : usdcDeposits.cfg.owner } : null,
      linkedWallets: usdcDeposits ? (await listLinkedWallets(ctx, user.id)).map((w) => ({ address: w.address, linkedAt: w.createdAt.toISOString() })) : [],
      // How withdrawals are paid: 'manual' means ops send a bank transfer.
      payoutMode: payouts.name,
      // Who checks IDs: 'coinflow' asks for the SSN's last four, 'manual' means ops check it by email.
      kycMode: kyc.name,
      withdrawals: withdrawals.slice(0, 20).map(withdrawalDto),
    };
  });

  app.post('/wallet/withdrawals', { schema: { body: z.object({ amountCents: CentsString }) } }, async (req) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', "Withdrawals aren't open yet");
    await requireProfile(ctx.db, user);
    if (user.kycStatus === 'verified' && !(await payouts.payoutAccount(user.id))) {
      throw new DomainError('PAYOUT_ACCOUNT_REQUIRED', 'Link a bank account or debit card first');
    }
    const { withdrawal } = await requestWithdrawal(ctx, {
      userId: user.id,
      amountCents: BigInt(req.body.amountCents),
      idempotencyKey: idempotencyKey(req),
      geo: await geoOf(req),
      payout: await payoutDestination(user.id),
    });
    return { withdrawal: withdrawalDto(withdrawal), balanceCents: (await getUserCashBalance(ctx.db, user.id)).toString() };
  });

  // ID check before the first withdrawal. The first call needs the SSN's last four; later calls
  // re-check and hand back the verification page if the user still has to finish it.
  app.post('/me/identity/session', { schema: { body: z.object({ ssnLast4: z.string().regex(/^\d{4}$/).optional() }).nullish() } }, async (req) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', "Withdrawals aren't open yet");
    await requireProfile(ctx.db, user);
    if (user.kycStatus === 'verified') return { status: 'verified', verificationUrl: null };
    // An operator's rejection stands: asking again doesn't reopen the review.
    if (user.kycStatus === 'rejected' && kyc.rejectionIsFinal) return { status: 'rejected', verificationUrl: null };
    const address = await addressFor(ctx.db, user.id);
    // The first deposit asks for these; older accounts are asked here, and the app calls again.
    const missing = missingIdentityDetails(user, address);
    if (!address || !user.legalFirstName || !user.legalLastName || !user.claimedDateOfBirth) {
      throw new DomainError('IDENTITY_DETAILS_REQUIRED', 'Add your legal name, birthday and address first.', { missing });
    }
    const result = await kyc.start({
      userId: user.id,
      email: user.email,
      firstName: user.legalFirstName,
      lastName: user.legalLastName,
      dateOfBirth: user.claimedDateOfBirth,
      address: { line1: address.line1, city: address.city, region: address.region, postalCode: address.postalCode, country: address.country },
      ssnLast4: req.body?.ssnLast4 ?? null,
      client: clientKind(req),
    });
    await setKycStatus(ctx, user.id, result.status, `identity:${kyc.name}`);
    return { status: result.status, verificationUrl: result.url };
  });

  // Where withdrawals go: a bank account or debit card linked on Coinflow's hosted page.
  app.get('/me/payout-account', async (req) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled || user.kycStatus !== 'verified') return { account: null };
    const account = await payouts.payoutAccount(user.id);
    return { account: account ? { label: account.label } : null };
  });

  // Where withdrawals go when USDC payouts are on: USDC to a Solana address the player owns, or a
  // bank transfer (details by email). Changing it needs a recent sign-in, and the player is emailed.
  app.put(
    '/me/payout-destination',
    {
      schema: {
        body: z.discriminatedUnion('method', [
          z.object({ method: z.literal('usdc_solana'), address: z.string().trim().min(32).max(44) }),
          z.object({ method: z.literal('bank') }),
        ]),
      },
    },
    async (req) => {
      const user = requireUser(req);
      if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', "Withdrawals aren't open yet");
      await requireProfile(ctx.db, user);
      assertRecentSignIn(req, ctx.now(), 'Sign in again to change where withdrawals go.');
      const body = req.body;
      if (body.method === 'usdc_solana') {
        if (!usdc?.cfg.payouts) throw new DomainError('FEATURE_DISABLED', "USDC withdrawals aren't open yet");
        await checkPayoutAddress(usdc.rpc, usdc.cfg, body.address);
      }
      const values = { userId: user.id, method: body.method, address: body.method === 'usdc_solana' ? body.address : null, updatedAt: ctx.now() };
      const [before] = await ctx.db.select().from(schema.payoutDestinations).where(eq(schema.payoutDestinations.userId, user.id));
      await ctx.db
        .insert(schema.payoutDestinations)
        .values(values)
        .onConflictDoUpdate({ target: schema.payoutDestinations.userId, set: { method: values.method, address: values.address, updatedAt: values.updatedAt } });
      const changed = !before || before.method !== values.method || before.address !== values.address;
      if (changed) {
        await writeAudit(ctx.db, {
          actor: { type: 'user', userId: user.id },
          action: 'payout_destination.changed',
          entityType: 'user',
          entityId: user.id,
          before: before ? { method: before.method, address: before.address } : null,
          after: { method: values.method, address: values.address },
        });
        await deps.email
          .sendNotice?.(user.email, { kind: 'payout_destination_changed', destination: values.method === 'usdc_solana' ? `USDC on Solana to ${values.address}` : 'a bank transfer' })
          ?.catch((err: unknown) => req.log.error({ err }, 'payout destination notice failed'));
      }
      return { payoutDestination: await payoutDestinationDto(user.id) };
    },
  );

  app.post('/me/payout-account/link', async (req) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', "Withdrawals aren't open yet");
    if (user.kycStatus !== 'verified') throw new DomainError('KYC_REQUIRED', 'Verify your ID first', { kycStatus: user.kycStatus });
    return { url: await payouts.payoutAccountLinkUrl(user.id, clientKind(req)) };
  });

  // Link a self-custody wallet (Phantom, Solflare, …) by signing a message with it; after that, USDC
  // sent from it is credited at any amount (see packages/core/src/payments/linked-wallets.ts).
  // 1. Signed in: a single-use code and the page that asks the wallet to sign (opened in place on
  //    the web, or inside the wallet app's browser from the iOS app).
  const linkRules = () => {
    const cfg = usdcDeposits!.cfg;
    const site = web.origins[0] ? new URL(web.origins[0]).host : 'app.ripwildcard.com';
    return { site, refuse: new Set([cfg.owner, cfg.account, ...cfg.ignoreSenders]) };
  };
  const linkPerIp = ipLimit('wallet-link');
  app.post('/wallet/linked-wallets/start', async (req) => {
    const user = requireUser(req);
    if (!usdcDeposits) throw new DomainError('FEATURE_DISABLED', DEPOSITS_CLOSED_MESSAGE);
    await requireProfile(ctx.db, user);
    requireCurrentTerms(user);
    await assertNoHold(ctx.db, user.id, 'self');
    await assertRegionAllows(ctx, await geoOf(req), { feature: 'deposits' });
    const missing = await detailsNeededToDeposit(ctx.db, user, await addressFor(ctx.db, user.id));
    if (missing.length > 0) throw new DomainError('IDENTITY_DETAILS_REQUIRED', 'Add your legal name, birthday and address first.', { missing });
    const { token, expiresAt } = await startWalletLink(ctx, user.id);
    const origin = web.origins[0] ?? 'https://app.ripwildcard.com';
    // The code rides in the fragment: never sent to a server, so never in a log.
    return { token, expiresAt: expiresAt.toISOString(), url: `${origin}/link-wallet#t=${token}` };
  });
  // 2. The page (no session needed: the code is the authority) names the wallet, gets the message.
  app.post(
    '/wallet/link/challenge',
    { schema: { body: z.object({ token: z.string().min(20).max(100), address: z.string().trim().min(32).max(44) }) } },
    async (req) => {
      await linkPerIp(req);
      if (!usdcDeposits) throw new DomainError('FEATURE_DISABLED', DEPOSITS_CLOSED_MESSAGE);
      return walletLinkChallenge(ctx, linkRules(), req.body.token, req.body.address);
    },
  );
  // 3. The wallet's signature of that message: links the wallet.
  app.post(
    '/wallet/link/complete',
    { schema: { body: z.object({ token: z.string().min(20).max(100), signature: z.string().min(80).max(100) }) } },
    async (req) => {
      await linkPerIp(req);
      if (!usdcDeposits) throw new DomainError('FEATURE_DISABLED', DEPOSITS_CLOSED_MESSAGE);
      const w = await completeWalletLink(ctx, linkRules(), req.body.token, req.body.signature);
      return { address: w.address, linkedAt: w.createdAt.toISOString() };
    },
  );
  app.delete('/wallet/linked-wallets/:address', { schema: { params: z.object({ address: z.string().min(32).max(44) }) } }, async (req) => {
    const user = requireUser(req);
    await unlinkWallet(ctx, user.id, req.params.address);
    return { ok: true };
  });

  app.post('/wallet/deposit', { schema: { body: z.object({ amountCents: CentsString, method: z.enum(['card', 'usdc']).optional() }) } }, async (req) => {
    const user = requireUser(req);
    // Older clients send no method: they only know cards.
    const method = req.body.method ?? 'card';
    const provider = method === 'usdc' ? usdcDeposits?.payments : deps.payments.name === 'none' ? null : deps.payments;
    if (!provider) throw new DomainError('FEATURE_DISABLED', DEPOSITS_CLOSED_MESSAGE);
    await requireProfile(ctx.db, user);
    requireCurrentTerms(user);
    // Card-field processors (NMI) need a client that can show the card fields. Older app builds
    // can't, and would wait on a deposit nobody can pay, so they are told to use the web.
    if (provider.chargeToken && clientKind(req) === 'app' && req.headers['x-rip-card-form'] !== '1') {
      throw new DomainError('CARD_FORM_UNSUPPORTED', 'Add funds on the web for now.');
    }
    await assertNoHold(ctx.db, user.id, 'self');
    const address = await addressFor(ctx.db, user.id);
    // The first deposit collects the legal name, birthday and home address, before any deposit
    // exists: the card is charged in that name, and the ID check uses them later. A blocked
    // region is told so first, rather than asked for details it can't use.
    const missing = await detailsNeededToDeposit(ctx.db, user, address);
    if (missing.length > 0) {
      await assertRegionAllows(ctx, await geoOf(req), { feature: 'deposits' });
      throw new DomainError('IDENTITY_DETAILS_REQUIRED', 'Add your legal name, birthday and address first.', { missing });
    }
    const res = await startDeposit(ctx, provider, {
      userId: user.id,
      amountCents: BigInt(req.body.amountCents),
      idempotencyKey: idempotencyKey(req),
      geo: await geoOf(req),
      payer: {
        email: user.email,
        firstName: user.legalFirstName,
        lastName: user.legalLastName,
        address: address ? { line1: address.line1, city: address.city, region: address.region, postalCode: address.postalCode, country: address.country } : null,
        ip: clientIp(req),
      },
      client: clientKind(req),
    });
    if (provider.uniqueAmounts) usdcDeposits?.watcher?.kick();
    return {
      deposit: depositDto(res.deposit),
      checkoutUrl: res.checkoutUrl,
      cardForm: res.cardForm,
      usdc: usdcDto(res.usdc),
      balanceCents: res.balanceCents.toString(),
    };
  });

  // Card-field processors (NMI): the page's card fields made a single-use token; charge it for this
  // deposit and credit the balance from the answer. A decline leaves the deposit open for another card.
  app.post(
    '/wallet/deposits/:id/pay',
    {
      schema: {
        params: IdParams,
        body: z.object({
          paymentToken: z.string().min(8).max(512),
          // Typed beside the card fields, for the processor's address check. Older clients send neither.
          cardholderName: z.string().trim().min(2).max(80).optional(),
          billingZip: z.string().trim().regex(POSTAL_CODE_RE, 'Enter a 5-digit ZIP').optional(),
        }),
      },
    },
    async (req) => {
      const user = requireUser(req);
      await payPerUser(req);
      await assertNoHold(ctx.db, user.id, 'self');
      await assertCardAttemptsLeft(ctx, user.id);
      const charge = deps.payments.chargeToken?.bind(deps.payments);
      if (!charge) throw new DomainError('INVALID_STATE', 'This deposit is paid on a hosted checkout');
      const [dep] = await ctx.db
        .select()
        .from(schema.deposits)
        .where(and(eq(schema.deposits.id, req.params.id), eq(schema.deposits.userId, user.id)));
      if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
      const balance = async () => (await getUserCashBalance(ctx.db, user.id)).toString();
      const dto = (d: typeof dep) => ({ id: d.id, status: d.status, amountCents: d.amountCents.toString() });
      if (dep.status === 'succeeded') return { deposit: dto(dep), balanceCents: await balance() };
      if (dep.status === 'failed' || dep.provider !== deps.payments.name) throw new DomainError('INVALID_STATE', 'This deposit is closed. Start a new one.');
      await assertRegionAllows(ctx, await geoOf(req), { feature: 'deposits' });
      const address = await addressFor(ctx.db, user.id);
      const result = await charge({
        depositId: dep.id,
        userId: user.id,
        amount: dep.amountCents,
        token: req.body.paymentToken,
        payer: {
          email: user.email,
          ...cardholder(req.body.cardholderName, user),
          address: address ? { line1: address.line1, city: address.city, region: address.region, postalCode: address.postalCode, country: address.country } : null,
          billingZip: req.body.billingZip ?? null,
          ip: clientIp(req),
        },
      });
      if (!result.approved) {
        // The processor's reason stays server-side (it tells a card tester which cards are live).
        await ctx.db
          .update(schema.deposits)
          .set({ failureReason: result.reason.slice(0, 500), updatedAt: ctx.now() })
          .where(and(eq(schema.deposits.id, dep.id), eq(schema.deposits.status, 'pending')));
        throw await recordDecline(ctx, req.log, { userId: user.id, depositId: dep.id, provider: dep.provider, reason: result.reason });
      }
      const row = await creditDepositPayment(ctx, deps.payments, req.log, { depositId: dep.id, paymentId: result.paymentId, amountCents: result.amountCents, currency: 'USD' });
      return { deposit: dto(row ?? dep), balanceCents: await balance() };
    },
  );

  // The app checks here after paying, until the webhook has credited the deposit.
  app.get('/wallet/deposits/:id', { schema: { params: IdParams } }, async (req) => {
    const user = requireUser(req);
    const [dep] = await ctx.db
      .select()
      .from(schema.deposits)
      .where(and(eq(schema.deposits.id, req.params.id), eq(schema.deposits.userId, user.id)));
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    return {
      deposit: depositDto(dep),
      balanceCents: (await getUserCashBalance(ctx.db, user.id)).toString(),
    };
  });

  // "I've sent it": look at the chain now instead of on the next scheduled pass. One look per
  // player every few seconds; the answer is the deposit as it stands after the look.
  const lastCheck = new Map<string, number>();
  app.post('/wallet/deposits/:id/check', { schema: { params: IdParams } }, async (req) => {
    const user = requireUser(req);
    const [dep] = await ctx.db
      .select()
      .from(schema.deposits)
      .where(and(eq(schema.deposits.id, req.params.id), eq(schema.deposits.userId, user.id)));
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    const watcher = usdcDeposits?.watcher;
    const now = Date.now();
    if (dep.provider === 'usdc' && dep.status === 'pending' && watcher && now - (lastCheck.get(user.id) ?? 0) > 5_000) {
      lastCheck.set(user.id, now);
      if (lastCheck.size > 10_000) lastCheck.clear();
      await Promise.race([watcher.pass().catch(() => null), new Promise((r) => setTimeout(r, 8_000))]);
    }
    const [fresh] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, dep.id));
    return { deposit: depositDto(fresh!), balanceCents: (await getUserCashBalance(ctx.db, user.id)).toString() };
  });

  // "I've sent it" from a linked wallet (no deposit to name): read the chain now, answer the balance.
  app.post('/wallet/usdc/check', async (req) => {
    const user = requireUser(req);
    const watcher = usdcDeposits?.watcher;
    const now = Date.now();
    if (watcher && now - (lastCheck.get(user.id) ?? 0) > 5_000) {
      lastCheck.set(user.id, now);
      if (lastCheck.size > 10_000) lastCheck.clear();
      await Promise.race([watcher.pass().catch(() => null), new Promise((r) => setTimeout(r, 8_000))]);
    }
    return { balanceCents: (await getUserCashBalance(ctx.db, user.id)).toString() };
  });

  // Whether the USDC watcher is keeping up (no secrets: for the launch script and uptime checks).
  app.get('/health/usdc', async () => (usdcDeposits?.watcher ? await usdcDeposits.watcher.status() : { enabled: false }));

  // -------------------------------------------------------------------------
  // Fairness
  // -------------------------------------------------------------------------

  app.post('/fairness/client-seed', { schema: { body: z.object({ clientSeed: z.string() }) } }, async (req) =>
    fairnessStateDto(await setClientSeed(ctx, requireUser(req).id, req.body.clientSeed)),
  );

  app.post('/fairness/rotate', async (req) => {
    const { revealed, next } = await rotateSeed(ctx, requireUser(req).id);
    return {
      revealed: { serverSeed: revealed.serverSeed, serverSeedHash: revealed.serverSeedHash, clientSeed: revealed.clientSeed, noncesUsed: revealed.noncesUsed },
      next: fairnessStateDto(next),
    };
  });

  // -------------------------------------------------------------------------
  // Webhooks
  // -------------------------------------------------------------------------

  // Each processor's webhook works with that processor even after PAYMENTS_PROVIDER moved on, so its
  // late payments are still credited or refunded.
  const providerNamed = (name: string) => deps.paymentProviders?.find((x) => x.name === name) ?? deps.payments;

  app.post('/webhooks/nmi', async (req, reply) => {
    if (!deps.nmiWebhookKey) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'NMI is not configured', details: {} } });
    const raw = req.headers['webhook-signature'];
    if (!verifyNmiWebhook(req.rawBody ?? '', Array.isArray(raw) ? raw[0] : raw, deps.nmiWebhookKey)) {
      return reply.status(401).send({ error: { code: 'UNAUTHENTICATED', message: 'Bad webhook signature', details: {} } });
    }
    await handleNmiEvent(ctx, providerNamed('nmi'), req.body as NmiEvent, req.log);
    return { received: true };
  });

  app.post('/webhooks/coinflow', async (req, reply) => {
    if (!deps.coinflowWebhookKey) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Coinflow is not configured', details: {} } });
    const h = (name: string) => {
      const v = req.headers[name];
      return Array.isArray(v) ? v[0] : v;
    };
    if (!verifyCoinflowWebhook(req.rawBody ?? '', { signature: h('coinflow-signature'), authorization: h('authorization') }, deps.coinflowWebhookKey)) {
      return reply.status(401).send({ error: { code: 'UNAUTHENTICATED', message: 'Bad webhook signature', details: {} } });
    }
    await handleCoinflowEvent(ctx, providerNamed('coinflow'), req.body as CoinflowEvent, req.log);
    return { received: true };
  });
}
