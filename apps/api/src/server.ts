import { consoleAlerts, parseSeedKey, type CoreContext } from '@rip/core';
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
import { fakePayouts, manualPayouts, retryWithdrawalPayouts } from './payouts';
import { dbPayoutMethodStore, whopConfigFromEnv, whopPayments, whopPayouts } from './whop';
import { kycProviderFor } from './kyc';
import { buildRegistry } from './registry';
import { runDbVerifyTick, runMaintenanceTick, runTick } from './jobs';
import { checkWebhookCoverage } from './deposit-credit';
import { openDatabase, verifyDatabase } from './database';
import { opsRunner } from './ops/run';
import { RequestMetrics, startMetricsLog } from './metrics';
import { backupToR2 } from './backup';
import { runtimeOf } from '@rip/db';

const env = loadEnv();
function alertSink() {
  return env.ALERT_EMAIL ? emailAlerts(env.RESEND_API_KEY!, env.EMAIL_FROM!, env.ALERT_EMAIL) : consoleAlerts;
}
const whop = whopConfigFromEnv(env);
// The database can stop trusting its local copy (D1 refused a commit, another deploy took over, D1
// unreachable): stop, so the container restarts and reloads from D1. Nothing is served meanwhile.
const { db, close } = await openDatabase(env, {
  onFatal: (err) => {
    console.error(`[db] FATAL, restarting: ${err.message}`);
    void Promise.resolve(alertSink().send({ severity: 'critical', code: 'DB_RESTART', message: `The API stopped to reload its database from D1: ${err.message}` })).finally(() =>
      setTimeout(() => process.exit(1), 500),
    );
  },
});

const ctx: CoreContext = {
  db,
  registry: buildRegistry(env),
  seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
  alerts: alertSink(),
  now: () => new Date(),
  // A burst of shelf views (launch traffic, the refetch after every rip) costs one catalog build per 10 s.
  catalogCacheMs: 10_000,
};

// Whop stays wired while its keys are set, so webhooks for its deposits still work if Add funds is closed.
const paymentProviders = whop ? [whopPayments(whop)] : [];
const activePayments =
  env.PAYMENTS_PROVIDER === 'fake' ? fakePayments : env.PAYMENTS_PROVIDER === 'none' ? noPayments : paymentProviders.find((p) => p.name === env.PAYMENTS_PROVIDER)!;
const payouts =
  env.PAYOUTS_PROVIDER === 'whop' ? whopPayouts(whop!, dbPayoutMethodStore(ctx)) : env.PAYOUTS_PROVIDER === 'manual' ? manualPayouts({ supportEmail: env.SUPPORT_EMAIL! }) : fakePayouts;

const metrics = new RequestMetrics();
startMetricsLog(metrics, () => runtimeOf(db).takeStats());

const app = await buildApp({
  ctx,
  logLevel: env.LOG_LEVEL,
  emailAuthPerIp: env.EMAIL_AUTH_PER_IP,
  metrics,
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
  whopWebhookSecrets: list(env.WHOP_WEBHOOK_SECRET),
  withdrawalsEnabled: env.WITHDRAWALS_ENABLED,
  payouts,
  kyc: kycProviderFor(env.KYC_PROVIDER, { alerts: ctx.alerts, whop, ctx }),
  ops: env.OPS_SECRET ? { secret: env.OPS_SECRET, run: opsRunner(env, ctx) } : undefined,
  jobs: env.JOB_SECRET
    ? {
        secret: env.JOB_SECRET,
        tick: async () => {
          await retryWithdrawalPayouts(ctx, payouts, app.log).catch((err: unknown) => app.log.error({ err }, 'payout retry failed'));
          if (verifyDatabase) await runDbVerifyTick(ctx, verifyDatabase).catch((err: unknown) => app.log.error({ err }, 'database check failed'));
          const backup = env.BACKUP_URL && env.D1_GATEWAY_SECRET ? () => backupToR2(runtimeOf(db), { url: env.BACKUP_URL!, secret: env.D1_GATEWAY_SECRET!, now: ctx.now() }) : undefined;
          await runMaintenanceTick(ctx, env.REPRICE_HOUR_UTC, backup).catch((err: unknown) => app.log.error({ err }, 'maintenance failed'));
          return runTick(ctx, { priceFeed: env.PRICE_FEED, repriceHourUtc: env.REPRICE_HOUR_UTC });
        },
      }
    : undefined,
});

const shutdown = async () => {
  await app.close();
  await close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (env.NODE_ENV === 'production' && whop?.env === 'sandbox') app.log.warn('Whop is in SANDBOX: no real cards are charged');

// Pending deposits with a processor whose webhook is off would never be credited: tell ops.
void checkWebhookCoverage(ctx, { whop: Boolean(env.WHOP_WEBHOOK_SECRET) }).catch((err: unknown) =>
  app.log.error({ err }, 'webhook coverage check failed'),
);

await app.listen({ port: env.API_PORT, host: env.API_HOST });
