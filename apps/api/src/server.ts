import { consoleAlerts, parseSeedKey, type CoreContext } from '@rip/core';
import { buildApp } from './app';
import { devCodes, googleAudiences, list, loadEnv, skipsEmailCode } from './env';
import { appleTokensFromEnv, jwtIdentityVerifier } from './identity';
import {
  cloudflareClientIp,
  cloudflareGeoProvider,
  consoleEmailSender,
  emailAlerts,
  fakePayments,
  noPayments,
  headerGeoProvider,
  resendEmailSender,
  resendPacers,
} from './providers';
import { fakePayouts, manualPayouts, retryWithdrawalPayouts } from './payouts';
import { dbPayoutMethodStore, whopConfigFromEnv, whopErrorAlerts, whopPayments, whopPayouts } from './whop';
import { kycProviderFor } from './kyc';
import { buildRegistry } from './registry';
import { createJobStepRunner, pricingSteps, runDbVerifyTick, runMaintenanceTick } from './jobs';
import { buyFrom } from './buy-from';
import { loadCatalogs, lookupCatalogs, productKeysBySku, supplierSkus } from './catalog';
import { checkWebhookCoverage } from './deposit-credit';
import { declineWatch } from './decline-watch';
import { creditMissedDeposits } from './deposit-watch';
import { recordDepositCosts } from './deposit-costs';
import { applyMissedReversals } from './reversal-watch';
import { watchSentPayouts } from './payout-watch';
import { watchShipments } from './shipment-watch';
import { openDatabase, verifyLedger } from './database';
import { defaultOpsActorEmail } from './ops/commands';
import { opsRunner } from './ops/run';
import { AlertHistory, RequestMetrics, startMetricsLog, trackAlerts, trafficAlerts } from './metrics';
import { runtimeOf } from '@rip/db';

const env = loadEnv();
// One pace for everything this process sends through Resend, with a share kept for alerts.
const resendPace = resendPacers(env.RESEND_PER_SECOND);
const alertHistory = new AlertHistory();
function alertSink() {
  const base = env.ALERT_EMAIL ? emailAlerts(env.RESEND_API_KEY!, env.EMAIL_FROM!, env.ALERT_EMAIL, fetch, Date.now, { smsTo: env.ALERT_SMS_EMAIL, pacer: resendPace.alerts }) : consoleAlerts;
  return trackAlerts(base, alertHistory);
}
const whop = whopConfigFromEnv(env);
const { db, close } = await openDatabase(env);

const ctx: CoreContext = {
  db,
  registry: buildRegistry(env),
  seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
  alerts: alertSink(),
  now: () => new Date(),
  // A burst of shelf views (launch traffic, the refetch after every rip) costs one catalog build per 10 s.
  catalogCacheMs: 10_000,
  // The ship email says which store sells the item; the catalogs (fragrance item numbers) load on the first shipment.
  buyFrom: (() => {
    let skus: Promise<Map<string, string>> | null = null;
    return async (item) => {
      skus ??= lookupCatalogs(ctx.registry).then(supplierSkus);
      return buyFrom(item, await skus.catch(() => new Map<string, string>()));
    };
  })(),
};

// Whatever a caller makes of a call Whop refuses (declined, retry later), ops hear what Whop said.
if (whop) whop.onError = whopErrorAlerts(ctx.alerts);

// Whop stays wired while its keys are set, so webhooks for its deposits still work if Add funds is closed.
const whopProvider = whop ? whopPayments(whop) : null;
const paymentProviders = whopProvider ? [whopProvider] : [];
const activePayments =
  env.PAYMENTS_PROVIDER === 'fake' ? fakePayments : env.PAYMENTS_PROVIDER === 'none' ? noPayments : paymentProviders.find((p) => p.name === env.PAYMENTS_PROVIDER)!;
const payouts =
  env.PAYOUTS_PROVIDER === 'whop' ? whopPayouts(whop!, dbPayoutMethodStore(ctx)) : env.PAYOUTS_PROVIDER === 'manual' ? manualPayouts({ supportEmail: env.SUPPORT_EMAIL! }) : fakePayouts;

const email = env.EMAIL_PROVIDER === 'resend' ? resendEmailSender(env.RESEND_API_KEY!, env.EMAIL_FROM!, fetch, 1_000, resendPace.players) : consoleEmailSender((m) => app.log.info(m));

const metrics = new RequestMetrics();
startMetricsLog(metrics, () => runtimeOf(db).takeStats(), 60_000, trafficAlerts(ctx.alerts));

// The one admin OPS_SECRET acts as (/ops/run): set here, on the API, never taken from a request.
const opsActor = defaultOpsActorEmail();
const app = await buildApp({
  ctx,
  releaseSha: process.env.RELEASE_SHA,
  previewBuild: env.WORKER_PREVIEW ? env.PREVIEW_BUILD : undefined,
  logLevel: env.LOG_LEVEL,
  emailAuthPerIp: env.EMAIL_AUTH_PER_IP,
  metrics,
  geo: env.GEOIP_PROVIDER === 'cloudflare' ? cloudflareGeoProvider(env.ORIGIN_SECRET!) : headerGeoProvider,
  originSecret: env.GEOIP_PROVIDER === 'cloudflare' ? env.ORIGIN_SECRET : undefined,
  clientIp: env.GEOIP_PROVIDER === 'cloudflare' ? cloudflareClientIp : undefined,
  reviewAccount: env.REVIEW_ACCOUNT_EMAIL && env.REVIEW_ACCOUNT_CODE ? { email: env.REVIEW_ACCOUNT_EMAIL, code: env.REVIEW_ACCOUNT_CODE } : null,
  web: { origins: list(env.WEB_ORIGINS), secure: env.NODE_ENV === 'production' || env.WORKER_PREVIEW === 'true' || env.ENVIRONMENT === 'staging' },
  signup: { inviteOnly: env.INVITE_ONLY },
  devRegionHeader: env.GEOIP_PROVIDER === 'header',
  payments: activePayments,
  paymentProviders,
  email,
  identity: jwtIdentityVerifier({
    appleAudiences: [env.APPLE_BUNDLE_ID, ...(env.APPLE_WEB_CLIENT_ID ? [env.APPLE_WEB_CLIENT_ID] : [])],
    googleAudiences: googleAudiences(env),
  }),
  appleTokens: appleTokensFromEnv(env),
  appleWebClientId: env.APPLE_WEB_CLIENT_ID,
  sessionSecret: env.SESSION_SECRET,
  exposeDevCodes: devCodes(env),
  skipEmailCode: skipsEmailCode(env),
  whopWebhookSecrets: list(env.WHOP_WEBHOOK_SECRET),
  whopAccountId: whop?.accountId,
  withdrawalsEnabled: env.WITHDRAWALS_ENABLED,
  payoutLinking: env.PAYOUT_LINKING,
  payouts,
  kyc: kycProviderFor(env.KYC_PROVIDER, { alerts: ctx.alerts, whop, ctx }),
  ops: env.OPS_SECRET ? { secret: env.OPS_SECRET, actor: opsActor, run: opsRunner(env, ctx, email, { actor: opsActor, metrics, alertHistory }) } : undefined,
  jobs: env.JOB_SECRET
    ? {
        secret: env.JOB_SECRET,
        tick: async () => {
          // A payment Whop took whose webhook never came: credited here, and ops told (deposit-watch.ts).
          for (const provider of paymentProviders) await step(`paid-deposit check (${provider.name})`, () => creditMissedDeposits(ctx, provider, app.log));
          // A refund or chargeback Whop made whose webhook never came: taken back here, and ops told (reversal-watch.ts).
          for (const provider of paymentProviders) await step(`refund and dispute check (${provider.name})`, () => applyMissedReversals(ctx, provider, app.log));
          // Many players' cards declined and nobody's paid: the money never arrives (decline-watch.ts).
          await step('declined-deposit check', () => watchDeclines(ctx));
          // Shipments nobody has sent: ops hear after a day, then daily (shipment-watch.ts).
          await step('waiting-shipment check', () => watchShipments(ctx, app.log));
          await step('ledger check', () => runDbVerifyTick(ctx, () => verifyLedger(db)));
          await step('maintenance', () => runMaintenanceTick(ctx, env.REPRICE_HOUR_UTC));
          // Prices, pausing and resuming packs: failing quietly would leave packs off sale.
          await pricingSteps(step, ctx, { priceFeed: env.PRICE_FEED, repriceHourUtc: env.REPRICE_HOUR_UTC, keysBySku: async () => productKeysBySku(await loadCatalogs(ctx.registry)) });
        },
        lanes: {
          // Beside the tick, never in it: a slow or stuck payout provider, or a long backlog, used to
          // hold the ledger check behind it and make the next ticks skip the money watches too.
          payouts: async () => {
            await step('withdrawal payouts', () => retryWithdrawalPayouts(ctx, payouts, app.log));
            // Sent withdrawals, followed to the bank: arrival dates, arrivals, bounces, late ones (payout-watch.ts).
            await step('sent-payout check', () => watchSentPayouts(ctx, payouts, app.log));
          },
        },
        after: whopProvider ? {
          name: 'deposit-costs',
          run: () => step('deposit costs', () => recordDepositCosts(ctx, whopProvider, app.log)),
        } : undefined,
      }
    : undefined,
});

const watchDeclines = declineWatch();
const step = createJobStepRunner(ctx.alerts, app.log);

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
