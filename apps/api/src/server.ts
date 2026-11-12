import { consoleAlerts, parseSeedKey, type CoreContext } from '@rip/core';
import { createDb } from '@rip/db';
import { buildApp } from './app';
import { loadEnv } from './env';
import { appleTokenClient, jwtIdentityVerifier } from './identity';
import {
  cloudflareClientIp,
  cloudflareGeoProvider,
  consoleEmailSender,
  emailAlerts,
  fakeIdVerification,
  fakePayments,
  headerGeoProvider,
  resendEmailSender,
  stripeIdVerification,
  stripePayments,
} from './providers';
import { buildRegistry } from './registry';

const env = loadEnv();
// A rush on one pack queues buyers on row locks; time out rather than starve /me and sign-in of connections.
const { db, close } = createDb(env.DATABASE_URL, { max: 20, lockTimeoutMs: 5_000, statementTimeoutMs: 15_000 });

const ctx: CoreContext = {
  db,
  registry: buildRegistry(env),
  seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
  alerts: env.ALERT_EMAIL ? emailAlerts(env.RESEND_API_KEY!, env.EMAIL_FROM!, env.ALERT_EMAIL) : consoleAlerts,
  now: () => new Date(),
};

const app = await buildApp({
  ctx,
  geo: env.GEOIP_PROVIDER === 'cloudflare' ? cloudflareGeoProvider(env.ORIGIN_SECRET!) : headerGeoProvider,
  originSecret: env.GEOIP_PROVIDER === 'cloudflare' ? env.ORIGIN_SECRET : undefined,
  clientIp: env.GEOIP_PROVIDER === 'cloudflare' ? cloudflareClientIp : undefined,
  reviewAccount: env.REVIEW_ACCOUNT_EMAIL && env.REVIEW_ACCOUNT_CODE ? { email: env.REVIEW_ACCOUNT_EMAIL, code: env.REVIEW_ACCOUNT_CODE } : null,
  payments: env.PAYMENTS_PROVIDER === 'stripe' ? stripePayments(env.STRIPE_SECRET_KEY!, env.STRIPE_PUBLISHABLE_KEY!) : fakePayments,
  email: env.EMAIL_PROVIDER === 'resend' ? resendEmailSender(env.RESEND_API_KEY!, env.EMAIL_FROM!) : consoleEmailSender((m) => app.log.info(m)),
  identity: jwtIdentityVerifier({ appleAudience: env.APPLE_BUNDLE_ID, googleAudience: env.GOOGLE_IOS_CLIENT_ID ?? null }),
  appleTokens:
    env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY
      ? appleTokenClient({ clientId: env.APPLE_BUNDLE_ID, teamId: env.APPLE_TEAM_ID, keyId: env.APPLE_KEY_ID, privateKey: env.APPLE_PRIVATE_KEY })
      : null,
  sessionSecret: env.SESSION_SECRET,
  exposeDevCodes: env.NODE_ENV !== 'production' && env.EMAIL_PROVIDER === 'console',
  stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
  withdrawalsEnabled: env.WITHDRAWALS_ENABLED,
  idVerification: env.IDENTITY_PROVIDER === 'stripe' ? stripeIdVerification(env.STRIPE_SECRET_KEY!) : fakeIdVerification,
});

const shutdown = async () => {
  await app.close();
  await close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: env.API_PORT, host: env.API_HOST });
