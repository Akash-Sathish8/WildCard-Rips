import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  DomainError,
  isDomainError,
  assertIdempotencyKey,
  decryptSecret,
  enabledCategoriesFor,
  ACCOUNT_DELETED_REASON,
  failDeposit,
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
  settleDeposit,
  startDeposit,
  vaultPull,
  shipQuote,
  requestShipment,
  listShipments,
  withdrawalLimits,
  requestWithdrawal,
  listWithdrawals,
  setKycStatus,
  type GeoContext,
  type ShipmentRow,
  type WithdrawalRow,
} from '@rip/core';
import type { AppDeps } from './app';
import {
  PASSWORD_MAX,
  bearerToken,
  deleteAccount,
  endAppleAccess,
  loadUserDto,
  normalizeEmail,
  revokeSession,
  saveAppleRefreshToken,
  signInWithIdentity,
  startEmailLogin,
  verifyEmailLogin,
  type UserRow,
} from './auth';
import { POSTAL_CODE_RE, US_STATES, addressRegionFor, completeOnboarding, requireProfile, saveEligibility, updateAddress, updateProfile } from './profile';
import { REPORT_REASONS, publicCollection, reportUser, setCollectionVisibility, setUsername } from './community';
import { fakeIdVerification, verifyStripeSignature } from './providers';

const CentsString = z.string().regex(/^\d{1,15}$/, 'Expected integer cents as a string');
const Uuid = z.string().uuid();
const IdParams = z.object({ id: Uuid });

function shipmentDto(s: ShipmentRow) {
  return {
    id: s.id,
    pullId: s.pullId,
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

export async function registerRoutes(root: FastifyInstance, deps: AppDeps): Promise<void> {
  const app = root.withTypeProvider<ZodTypeProvider>();
  const { ctx } = deps;
  // Spec §8: both the IP region and the address region must be allowed.
  const geoOf = async (req: FastifyRequest): Promise<GeoContext> => ({
    ipRegion: deps.geo.regionFor(req),
    addressRegion: req.user ? await addressRegionFor(ctx.db, req.user.id) : null,
  });
  const clientIp = deps.clientIp ?? ((req: FastifyRequest) => req.ip);
  // One IP cycling through many addresses: bounds emails sent, argon2 work and code guesses.
  // In-memory, so per instance; move to Redis if the API ever runs more than one.
  const emailAuthPerIp = deps.emailAuthPerIp ?? 30;
  const ipLimit = (name: string) => {
    const limiter = app.createRateLimit({ max: emailAuthPerIp, timeWindow: '15 minutes', keyGenerator: (req) => `${name}|${clientIp(req)}` });
    return async (req: FastifyRequest) => {
      const result = await limiter(req);
      if (!result.isAllowed && result.isExceeded) throw new DomainError('RATE_LIMITED', 'Too many tries. Try again in a few minutes.');
    };
  };
  const startPerIp = ipLimit('email-start');
  const verifyPerIp = ipLimit('email-verify');
  const sessionMeta = (req: FastifyRequest) => ({ region: deps.geo.regionFor(req), userAgent: req.headers['user-agent'] ?? null, ip: clientIp(req) });

  app.get('/health', async () => ({ ok: true }));

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------

  app.post(
    '/auth/email/start',
    {
      schema: { body: z.object({ email: z.string().email().max(254), password: z.string().min(1).max(PASSWORD_MAX) }) },
      // Password guesses: 10 per address per IP per 15 minutes (@fastify/rate-limit).
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '15 minutes',
          hook: 'preHandler',
          keyGenerator: (req: FastifyRequest) => `${clientIp(req)}|${normalizeEmail((req.body as { email: string }).email)}`,
        },
      },
    },
    async (req) => {
      await startPerIp(req);
      // App Review's account gets its fixed code and no email; the password check is the same.
      const review = deps.reviewAccount;
      const fixedCode = review && normalizeEmail(req.body.email) === normalizeEmail(review.email) ? review.code : undefined;
      const { email, code, newAccount } = await startEmailLogin(ctx.db, deps.sessionSecret, req.body.email, req.body.password, ctx.now(), fixedCode);
      if (!fixedCode) await deps.email.sendLoginCode(email, code);
      return deps.exposeDevCodes ? { ok: true, newAccount, devCode: code } : { ok: true, newAccount };
    },
  );

  app.post(
    '/auth/email/verify',
    { schema: { body: z.object({ email: z.string().email().max(254), code: z.string().regex(/^\d{6}$/) }) } },
    async (req) => {
      await verifyPerIp(req);
      const { token, user } = await verifyEmailLogin(ctx, deps.sessionSecret, {
        email: req.body.email,
        code: req.body.code,
        ...sessionMeta(req),
      });
      return { token, user: await loadUserDto(ctx.db, user) };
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
        }),
      },
    },
    async (req) => {
      const identity = await deps.identity.verifyApple(req.body.identityToken, req.body.rawNonce);
      const displayName = [req.body.firstName, req.body.lastName].filter(Boolean).join(' ') || null;
      const { token, user } = await signInWithIdentity(ctx, identity, { ...sessionMeta(req), displayName });
      // Keep a refresh token so access can be revoked at Apple if the account is deleted.
      // Sign-in itself doesn't depend on it, so a failure here is logged, not returned.
      if (req.body.authorizationCode && deps.appleTokens) {
        try {
          await saveAppleRefreshToken(ctx, identity.subject, await deps.appleTokens.exchangeCode(req.body.authorizationCode));
        } catch (err) {
          req.log.warn({ err }, 'Apple authorization code exchange failed');
        }
      }
      return { token, user: await loadUserDto(ctx.db, user) };
    },
  );

  // Apple's server-to-server notifications (set the URL on the App ID's Sign in with Apple settings).
  app.post('/auth/apple/notifications', { schema: { body: z.object({ payload: z.string().min(1).max(16384) }) } }, async (req) => {
    const event = await deps.identity.verifyAppleNotification(req.body.payload);
    if (event && (event.type === 'consent-revoked' || event.type === 'account-delete')) await endAppleAccess(ctx, event.subject);
    return { ok: true };
  });

  const RawNonce = z.string().min(16).max(128);

  app.post('/auth/google', { schema: { body: z.object({ idToken: z.string().min(1).max(8192), rawNonce: RawNonce }) } }, async (req) => {
    const identity = await deps.identity.verifyGoogle(req.body.idToken, req.body.rawNonce);
    const displayName = [identity.givenName, identity.familyName].filter(Boolean).join(' ') || null;
    const { token, user } = await signInWithIdentity(ctx, identity, { ...sessionMeta(req), displayName });
    return { token, user: await loadUserDto(ctx.db, user) };
  });

  app.post('/auth/logout', async (req) => {
    const token = bearerToken(req);
    if (token) await revokeSession(ctx.db, token, ctx.now());
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const user = requireUser(req);
    const [balance, seed] = await Promise.all([getUserCashBalance(ctx.db, user.id), getActiveSeed(ctx, user.id)]);
    return { user: await loadUserDto(ctx.db, user), balanceCents: balance.toString(), fairness: fairnessStateDto(seed) };
  });

  app.delete('/me', async (req) => {
    const user = requireUser(req);
    const deleted = await deleteAccount(ctx, user.id);
    // Stop card payments still open. One already paid is refunded when its webhook arrives.
    const open = await ctx.db
      .select({ id: schema.deposits.id, providerRef: schema.deposits.providerRef })
      .from(schema.deposits)
      .where(and(eq(schema.deposits.userId, user.id), eq(schema.deposits.status, 'pending'), eq(schema.deposits.provider, deps.payments.name)));
    for (const d of open) {
      if (!d.providerRef || !deps.payments.cancelPayment) continue;
      try {
        await deps.payments.cancelPayment(d.providerRef);
        await failDeposit(ctx, d.id, ACCOUNT_DELETED_REASON);
      } catch (err) {
        req.log.warn({ err, depositId: d.id }, 'could not cancel an open payment for a deleted account');
      }
    }
    // The account is gone either way; a token Apple wouldn't revoke is an ops follow-up.
    for (const enc of deleted.appleRefreshTokens) {
      try {
        if (!deps.appleTokens) throw new Error('Sign in with Apple key is not configured');
        await deps.appleTokens.revoke(decryptSecret(enc, ctx.seedKey));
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
      await updateAddress(ctx, user, req.body);
      return { user: await loadUserDto(ctx.db, user) };
    },
  );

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
      await reportUser(ctx, requireUser(req), req.params.username, req.body.reason, req.body.note);
      return { ok: true };
    },
  );

  // -------------------------------------------------------------------------
  // Catalog
  // -------------------------------------------------------------------------

  app.get('/categories', async (req) => {
    const cats = await enabledCategoriesFor(ctx, deps.geo.regionFor(req));
    return { categories: cats.map((c) => ({ id: c.id, displayName: c.displayName })) };
  });

  app.get('/packs', { schema: { querystring: z.object({ category: z.string().max(32).optional() }) } }, async (req) => {
    const packs = await listPacks(ctx, { categoryId: req.query.category, region: deps.geo.regionFor(req) });
    return { packs };
  });

  app.get('/packs/:id', { schema: { params: IdParams } }, async (req) => getPackDetail(ctx, req.params.id, req.user?.id ?? null));

  app.post(
    '/packs/:id/purchase',
    { schema: { params: IdParams, body: z.object({ expectedPriceCents: CentsString.optional() }) } },
    async (req) => {
      const user = requireUser(req);
      await requireProfile(ctx.db, user);
      const { pullId, replayed } = await purchasePack(ctx, {
        userId: user.id,
        packId: req.params.id,
        idempotencyKey: idempotencyKey(req),
        geo: await geoOf(req),
        expectedPriceCents: req.body.expectedPriceCents === undefined ? undefined : BigInt(req.body.expectedPriceCents),
      });
      const [pull, balance] = await Promise.all([getPullView(ctx, pullId, user.id), getUserCashBalance(ctx.db, user.id)]);
      return { pull, balanceCents: balance.toString(), replayed };
    },
  );

  // -------------------------------------------------------------------------
  // Pulls and vault
  // -------------------------------------------------------------------------

  app.get('/pulls', { schema: { querystring: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) }) } }, async (req) => {
    const user = requireUser(req);
    return { pulls: await listPulls(ctx, user.id, req.query.limit) };
  });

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

  app.get('/vault', async (req) => getVault(ctx, requireUser(req).id));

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
      return { shipment: shipmentDto(shipment), pull, balanceCents: balance.toString() };
    },
  );

  app.get('/shipments', async (req) => ({ shipments: (await listShipments(ctx, requireUser(req).id)).map(shipmentDto) }));

  // -------------------------------------------------------------------------
  // Wallet
  // -------------------------------------------------------------------------

  app.get('/wallet', async (req) => {
    const user = requireUser(req);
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
      withdrawals: withdrawals.slice(0, 20).map(withdrawalDto),
    };
  });

  app.post('/wallet/withdrawals', { schema: { body: z.object({ amountCents: CentsString }) } }, async (req) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', "Withdrawals aren't open yet");
    await requireProfile(ctx.db, user);
    const { withdrawal } = await requestWithdrawal(ctx, {
      userId: user.id,
      amountCents: BigInt(req.body.amountCents),
      idempotencyKey: idempotencyKey(req),
      geo: await geoOf(req),
    });
    return { withdrawal: withdrawalDto(withdrawal), balanceCents: (await getUserCashBalance(ctx.db, user.id)).toString() };
  });

  // ID check before the first withdrawal.
  app.post('/me/identity/session', async (req) => {
    const user = requireUser(req);
    if (!deps.withdrawalsEnabled) throw new DomainError('FEATURE_DISABLED', "Withdrawals aren't open yet");
    await requireProfile(ctx.db, user);
    if (user.kycStatus === 'verified') return { status: 'verified', verificationSessionId: null, ephemeralKeySecret: null };
    const provider = deps.idVerification ?? fakeIdVerification;
    const started = await provider.start({ userId: user.id });
    await setKycStatus(ctx, user.id, started.verified ? 'verified' : 'pending', `identity:${provider.name}`);
    return {
      status: started.verified ? 'verified' : 'pending',
      verificationSessionId: started.verified ? null : started.sessionId,
      ephemeralKeySecret: started.ephemeralKeySecret,
    };
  });

  app.post('/wallet/deposit', { schema: { body: z.object({ amountCents: CentsString }) } }, async (req) => {
    const user = requireUser(req);
    await requireProfile(ctx.db, user);
    const res = await startDeposit(ctx, deps.payments, {
      userId: user.id,
      amountCents: BigInt(req.body.amountCents),
      idempotencyKey: idempotencyKey(req),
      geo: await geoOf(req),
    });
    return {
      deposit: { id: res.deposit.id, status: res.deposit.status, amountCents: res.deposit.amountCents.toString() },
      clientSecret: res.clientSecret,
      publishableKey: res.clientSecret ? (deps.payments.publishableKey ?? null) : null,
      balanceCents: res.balanceCents.toString(),
    };
  });

  // The app checks here after paying, until the webhook has credited the deposit.
  app.get('/wallet/deposits/:id', { schema: { params: IdParams } }, async (req) => {
    const user = requireUser(req);
    const [dep] = await ctx.db
      .select()
      .from(schema.deposits)
      .where(and(eq(schema.deposits.id, req.params.id), eq(schema.deposits.userId, user.id)));
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    return {
      deposit: { id: dep.id, status: dep.status, amountCents: dep.amountCents.toString() },
      balanceCents: (await getUserCashBalance(ctx.db, user.id)).toString(),
    };
  });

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

  app.post('/webhooks/stripe', async (req, reply) => {
    if (!deps.stripeWebhookSecret) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Stripe is not configured', details: {} } });
    const sig = req.headers['stripe-signature'];
    if (!verifyStripeSignature(req.rawBody ?? '', Array.isArray(sig) ? sig[0] : sig, deps.stripeWebhookSecret)) {
      return reply.status(400).send({ error: { code: 'VALIDATION', message: 'Bad signature', details: {} } });
    }
    const event = req.body as {
      type?: string;
      data?: { object?: { id?: string; amount_received?: number; currency?: string; last_payment_error?: { message?: string }; cancellation_reason?: string | null } };
    };
    // Stripe Identity: the ID check before the first withdrawal.
    if (event.type?.startsWith('identity.verification_session.')) {
      const session = event.data?.object as { id?: string; metadata?: { userId?: string } } | undefined;
      const userId = session?.metadata?.userId;
      if (!userId || !Uuid.safeParse(userId).success) return { received: true };
      const status =
        event.type === 'identity.verification_session.verified'
          ? 'verified'
          : event.type === 'identity.verification_session.requires_input' || event.type === 'identity.verification_session.canceled'
            ? 'rejected'
            : event.type === 'identity.verification_session.processing'
              ? 'pending'
              : null;
      if (status) await setKycStatus(ctx, userId, status, 'identity:stripe').catch((err: unknown) => {
        if (!isDomainError(err, 'NOT_FOUND')) throw err;
      });
      return { received: true };
    }
    const intent = event.data?.object;
    if (!intent?.id || !event.type?.startsWith('payment_intent.')) return { received: true };
    const [dep] = await ctx.db
      .select({ id: schema.deposits.id, amountCents: schema.deposits.amountCents })
      .from(schema.deposits)
      .where(eq(schema.deposits.providerRef, intent.id));
    if (!dep) return { received: true };

    if (event.type === 'payment_intent.succeeded') {
      // Credit exactly what was asked for, in dollars, or nothing.
      const received = typeof intent.amount_received === 'number' ? BigInt(intent.amount_received) : null;
      if (intent.currency !== 'usd' || received !== dep.amountCents) {
        await ctx.alerts.send({
          severity: 'critical',
          code: 'DEPOSIT_AMOUNT_MISMATCH',
          message: 'Stripe reported a different amount or currency than the deposit; not credited',
          data: { depositId: dep.id, paymentIntent: intent.id, expectedCents: dep.amountCents.toString(), receivedCents: received?.toString() ?? null, currency: intent.currency ?? null },
        });
        return { received: true };
      }
      const settled = await settleDeposit(ctx, dep.id).catch(async (err: unknown) => {
        if (!isDomainError(err) || err.code !== 'INVALID_STATE') throw err;
        const [row] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, dep.id));
        return row!;
      });
      if (settled.status === 'failed') {
        // Paid after the account was deleted (or after we closed the deposit): give the money back.
        const forDeleted = settled.failureReason === ACCOUNT_DELETED_REASON;
        try {
          if (!deps.payments.refundPayment) throw new Error(`${deps.payments.name} cannot refund`);
          await deps.payments.refundPayment(intent.id, dep.id);
          if (forDeleted) return { received: true };
        } catch (err) {
          req.log.error({ err }, 'refund of an uncredited deposit failed');
        }
        await ctx.alerts.send({
          severity: 'critical',
          code: forDeleted ? 'DEPOSIT_REFUND_FAILED' : 'DEPOSIT_SUCCEEDED_AFTER_FAILED',
          message: 'A payment succeeded for a deposit that will not be credited; check the refund in Stripe',
          data: { depositId: dep.id, paymentIntent: intent.id, reason: settled.failureReason },
        });
      }
    } else if (event.type === 'payment_intent.payment_failed') {
      // A declined attempt is not the end: the user can retry on the same intent and it can still succeed.
      // Keep the deposit pending and note why the attempt failed.
      await ctx.db
        .update(schema.deposits)
        .set({ failureReason: intent.last_payment_error?.message ?? 'payment attempt failed', updatedAt: ctx.now() })
        .where(and(eq(schema.deposits.id, dep.id), eq(schema.deposits.status, 'pending')));
    } else if (event.type === 'payment_intent.canceled') {
      // Canceled is final for a PaymentIntent.
      await failDeposit(ctx, dep.id, `canceled: ${intent.cancellation_reason ?? 'unknown'}`);
    }
    return { received: true };
  });
}
