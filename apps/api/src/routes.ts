import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  DomainError,
  assertIdempotencyKey,
  enabledCategoriesFor,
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
  type GeoContext,
} from '@rip/core';
import type { AppDeps } from './app';
import { bearerToken, revokeSession, startEmailLogin, userDto, verifyEmailLogin, type UserRow } from './auth';
import { verifyStripeSignature } from './providers';

const CentsString = z.string().regex(/^\d{1,15}$/, 'Expected integer cents as a string');
const Uuid = z.string().uuid();
const IdParams = z.object({ id: Uuid });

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
  const geoOf = (req: FastifyRequest): GeoContext => ({ ipRegion: deps.geo.regionFor(req), addressRegion: null });

  app.get('/health', async () => ({ ok: true }));

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------

  app.post('/auth/email/start', { schema: { body: z.object({ email: z.string().email().max(254) }) } }, async (req) => {
    const { email, code } = await startEmailLogin(ctx.db, deps.sessionSecret, req.body.email, ctx.now());
    await deps.email.sendLoginCode(email, code);
    return deps.exposeDevCodes ? { ok: true, devCode: code } : { ok: true };
  });

  app.post(
    '/auth/email/verify',
    { schema: { body: z.object({ email: z.string().email().max(254), code: z.string().regex(/^\d{6}$/) }) } },
    async (req) => {
      const { token, user } = await verifyEmailLogin(ctx, deps.sessionSecret, {
        email: req.body.email,
        code: req.body.code,
        region: deps.geo.regionFor(req),
        userAgent: req.headers['user-agent'] ?? null,
        ip: req.ip,
      });
      return { token, user: userDto(user) };
    },
  );

  app.post('/auth/logout', async (req) => {
    const token = bearerToken(req);
    if (token) await revokeSession(ctx.db, token, ctx.now());
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const user = requireUser(req);
    const [balance, seed] = await Promise.all([getUserCashBalance(ctx.db, user.id), getActiveSeed(ctx, user.id)]);
    return { user: userDto(user), balanceCents: balance.toString(), fairness: fairnessStateDto(seed) };
  });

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
      const { pullId, replayed } = await purchasePack(ctx, {
        userId: user.id,
        packId: req.params.id,
        idempotencyKey: idempotencyKey(req),
        geo: geoOf(req),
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
        geo: geoOf(req),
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
  // Wallet
  // -------------------------------------------------------------------------

  app.get('/wallet', async (req) => getWallet(ctx, requireUser(req).id));

  app.post('/wallet/deposit', { schema: { body: z.object({ amountCents: CentsString }) } }, async (req) => {
    const user = requireUser(req);
    const res = await startDeposit(ctx, deps.payments, {
      userId: user.id,
      amountCents: BigInt(req.body.amountCents),
      idempotencyKey: idempotencyKey(req),
      geo: geoOf(req),
    });
    return {
      deposit: { id: res.deposit.id, status: res.deposit.status, amountCents: res.deposit.amountCents.toString() },
      clientSecret: res.clientSecret,
      balanceCents: res.balanceCents.toString(),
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
    const event = req.body as { type?: string; data?: { object?: { id?: string } } };
    if (event.type === 'payment_intent.succeeded' && event.data?.object?.id) {
      const [dep] = await ctx.db.select({ id: schema.deposits.id }).from(schema.deposits).where(eq(schema.deposits.providerRef, event.data.object.id));
      if (dep) await settleDeposit(ctx, dep.id);
    }
    return { received: true };
  });
}
