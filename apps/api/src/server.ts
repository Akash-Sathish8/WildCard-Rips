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
  SendPacer,
} from './providers';
import { fakePayouts, manualPayouts, retryWithdrawalPayouts } from './payouts';
import { dbPayoutMethodStore, whopConfigFromEnv, whopErrorAlerts, whopPayments, whopPayouts } from './whop';
import { kycProviderFor } from './kyc';
import { buildRegistry } from './registry';
import { runDbVerifyTick, runMaintenanceTick, runTick } from './jobs';
import { buyFrom } from './buy-from';
import { loadCatalogs, productKeysBySku, supplierSkus } from './catalog';
import { checkWebhookCoverage } from './deposit-credit';
import { declineWatch } from './decline-watch';
import { creditMissedDeposits } from './deposit-watch';
import { applyMissedReversals } from './reversal-watch';
import { watchSentPayouts } from './payout-watch';
import { watchShipments } from './shipment-watch';
import { openDatabase, verifyLedger } from './database';
import { defaultOpsActorEmail } from './ops/commands';
import { opsRunner } from './ops/run';
import { RequestMetrics, startMetricsLog, trafficAlerts } from './metrics';
import { runtimeOf } from '@rip/db';

const env = loadEnv();
// One pace for everything this process sends through Resend: sign-in codes, notices and alerts.
const resendPacer = new SendPacer(env.RESEND_PER_SECOND);
function alertSink() {
  return env.ALERT_EMAIL ? emailAlerts(env.RESEND_API_KEY!, env.EMAIL_FROM!, env.ALERT_EMAIL, fetch, Date.now, { smsTo: env.ALERT_SMS_EMAIL, pacer: resendPacer }) : consoleAlerts;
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
      skus ??= loadCatalogs(ctx.registry).then(supplierSkus);
      return buyFrom(item, await skus.catch(() => new Map<string, string>()));
    };
  })(),
};

// Whatever a caller makes of a call Whop refuses (declined, retry later), ops hear what Whop said.
if (whop) whop.onError = whopErrorAlerts(ctx.alerts);

// Whop stays wired while its keys are set, so webhooks for its deposits still work if Add funds is closed.
const paymentProviders = whop ? [whopPayments(whop)] : [];
const activePayments =
  env.PAYMENTS_PROVIDER === 'fake' ? fakePayments : env.PAYMENTS_PROVIDER === 'none' ? noPayments : paymentProviders.find((p) => p.name === env.PAYMENTS_PROVIDER)!;
const payouts =
  env.PAYOUTS_PROVIDER === 'whop' ? whopPayouts(whop!, dbPayoutMethodStore(ctx)) : env.PAYOUTS_PROVIDER === 'manual' ? manualPayouts({ supportEmail: env.SUPPORT_EMAIL! }) : fakePayouts;

const email = env.EMAIL_PROVIDER === 'resend' ? resendEmailSender(env.RESEND_API_KEY!, env.EMAIL_FROM!, fetch, 1_000, resendPacer) : consoleEmailSender((m) => app.log.info(m));

const metrics = new RequestMetrics();
startMetricsLog(metrics, () => runtimeOf(db).takeStats(), 60_000, trafficAlerts(ctx.alerts));

// The one admin OPS_SECRET acts as (/ops/run): set here, on the API, never taken from a request.
const opsActor = defaultOpsActorEmail();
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
  email,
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
  whopAccountId: whop?.accountId,
  withdrawalsEnabled: env.WITHDRAWALS_ENABLED,
  payoutLinking: env.PAYOUT_LINKING,
  payouts,
  kyc: kycProviderFor(env.KYC_PROVIDER, { alerts: ctx.alerts, whop, ctx }),
  ops: env.OPS_SECRET ? { secret: env.OPS_SECRET, actor: opsActor, run: opsRunner(env, ctx, email, { actor: opsActor }) } : undefined,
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
          await step('pricing', () => runTick(ctx, { priceFeed: env.PRICE_FEED, repriceHourUtc: env.REPRICE_HOUR_UTC, keysBySku: async () => productKeysBySku(await loadCatalogs(ctx.registry)) }));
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
      }
    : undefined,
});

/**
 * One part of the jobs tick. Its failure doesn't stop the rest, and is logged; failing three ticks
 * running (15 minutes) tells ops, and again hourly while it keeps failing. These parts are what
 * notice money that hasn't moved: one quietly failing would leave that unnoticed too.
 */
const stepFailures = new Map<string, number>();
const watchDeclines = declineWatch();
async function step(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    stepFailures.delete(name);
  } catch (err) {
    const n = (stepFailures.get(name) ?? 0) + 1;
    stepFailures.set(name, n);
    app.log.error({ err, step: name, failures: n }, 'job tick step failed');
    if (n === 3 || (n > 3 && (n - 3) % 12 === 0)) {
      const message = err instanceof Error ? err.message : String(err);
      await Promise.resolve(ctx.alerts.send({ severity: 'critical', code: 'JOBS_FAILING', message: `The jobs tick's ${name} has failed ${n} times in a row (every 5 minutes): ${message.slice(0, 300)}`, data: { step: name, failures: n } })).catch(() => undefined);
    }
  }
}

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
