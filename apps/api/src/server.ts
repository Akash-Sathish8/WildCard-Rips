import { consoleAlerts, parseSeedKey, type CoreContext } from '@rip/core';
import { createDb } from '@rip/db';
import { buildApp } from './app';
import { googleAudiences, list, loadEnv } from './env';
import { appleTokenClient, jwtIdentityVerifier } from './identity';
import {
  cloudflareClientIp,
  cloudflareGeoProvider,
  consoleEmailSender,
  emailAlerts,
  fakePayments,
  noPayments,
  headerGeoProvider,
  resendEmailSender,
} from './providers';
import { coinflowConfigFromEnv, coinflowPayments, coinflowPayouts, fakePayouts } from './coinflow';
import { nmiConfigFromEnv, nmiPayments } from './nmi';
import { manualPayouts } from './manual-payouts';
import { kycProviderFor } from './kyc';
import { buildRegistry } from './registry';
import { runTick } from './jobs';
import { checkWebhookCoverage } from './deposit-credit';

const env = loadEnv();
const coinflow = coinflowConfigFromEnv(env);
const nmi = nmiConfigFromEnv(env);
// A rush on one pack queues buyers on row locks; time out rather than starve /me and sign-in of connections.
const { db, close } = createDb(env.DATABASE_URL, { max: 20, lockTimeoutMs: 5_000, statementTimeoutMs: 15_000 });

const ctx: CoreContext = {
  db,
  registry: buildRegistry(env),
  seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
  alerts: env.ALERT_EMAIL ? emailAlerts(env.RESEND_API_KEY!, env.EMAIL_FROM!, env.ALERT_EMAIL) : consoleAlerts,
  now: () => new Date(),
};

// Every processor with keys set, so webhooks for an earlier provider's deposits still work after a switch.
const paymentProviders = [...(nmi ? [nmiPayments(nmi)] : []), ...(coinflow ? [coinflowPayments(coinflow)] : [])];
const activePayments =
  env.PAYMENTS_PROVIDER === 'fake'
    ? fakePayments
    : env.PAYMENTS_PROVIDER === 'none'
      ? noPayments
      : paymentProviders.find((p) => p.name === env.PAYMENTS_PROVIDER)!;

const app = await buildApp({
  ctx,
  geo: env.GEOIP_PROVIDER === 'cloudflare' ? cloudflareGeoProvider(env.ORIGIN_SECRET!) : headerGeoProvider,
  originSecret: env.GEOIP_PROVIDER === 'cloudflare' ? env.ORIGIN_SECRET : undefined,
  clientIp: env.GEOIP_PROVIDER === 'cloudflare' ? cloudflareClientIp : undefined,
  reviewAccount: env.REVIEW_ACCOUNT_EMAIL && env.REVIEW_ACCOUNT_CODE ? { email: env.REVIEW_ACCOUNT_EMAIL, code: env.REVIEW_ACCOUNT_CODE } : null,
  web: { origins: list(env.WEB_ORIGINS), secure: env.NODE_ENV === 'production' },
  signup: { inviteOnly: env.INVITE_ONLY },
  devRegionHeader: env.GEOIP_PROVIDER === 'header',
  payments: activePayments,
  paymentProviders,
  email: env.EMAIL_PROVIDER === 'resend' ? resendEmailSender(env.RESEND_API_KEY!, env.EMAIL_FROM!) : consoleEmailSender((m) => app.log.info(m)),
  identity: jwtIdentityVerifier({
    appleAudiences: [env.APPLE_BUNDLE_ID, ...(env.APPLE_WEB_CLIENT_ID ? [env.APPLE_WEB_CLIENT_ID] : [])],
    googleAudiences: googleAudiences(env),
  }),
  appleTokens:
    env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY
      ? appleTokenClient({ clientId: env.APPLE_BUNDLE_ID, teamId: env.APPLE_TEAM_ID, keyId: env.APPLE_KEY_ID, privateKey: env.APPLE_PRIVATE_KEY })
      : null,
  appleWebClientId: env.APPLE_WEB_CLIENT_ID,
  sessionSecret: env.SESSION_SECRET,
  exposeDevCodes: env.NODE_ENV !== 'production' && env.EMAIL_PROVIDER === 'console',
  coinflowWebhookKey: env.COINFLOW_WEBHOOK_KEY,
  nmiWebhookKey: env.NMI_WEBHOOK_SIGNING_KEY,
  withdrawalsEnabled: env.WITHDRAWALS_ENABLED,
  payouts:
    env.PAYOUTS_PROVIDER === 'coinflow'
      ? coinflowPayouts(coinflow!)
      : env.PAYOUTS_PROVIDER === 'manual'
        ? manualPayouts({ supportEmail: env.SUPPORT_EMAIL! })
        : fakePayouts,
  kyc: kycProviderFor(env.KYC_PROVIDER, { coinflow, alerts: ctx.alerts }),
  jobs: env.JOB_SECRET
    ? { secret: env.JOB_SECRET, tick: () => runTick(ctx, { priceFeed: env.PRICE_FEED, repriceHourUtc: env.REPRICE_HOUR_UTC }) }
    : undefined,
});

const shutdown = async () => {
  await app.close();
  await close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (env.NODE_ENV === 'production' && coinflow?.env === 'sandbox') app.log.warn('Coinflow is in SANDBOX: no real cards are charged');

// Pending deposits with a processor whose webhook is off would never be credited: tell ops.
void checkWebhookCoverage(ctx, { nmi: Boolean(env.NMI_WEBHOOK_SIGNING_KEY), coinflow: Boolean(env.COINFLOW_WEBHOOK_KEY) }).catch((err: unknown) =>
  app.log.error({ err }, 'webhook coverage check failed'),
);

await app.listen({ port: env.API_PORT, host: env.API_HOST });
