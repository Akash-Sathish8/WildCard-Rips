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
import { coinflowConfigFromEnv, coinflowPayments, coinflowPayouts, fakePayouts } from './coinflow';
import { nmiConfigFromEnv, nmiPayments } from './nmi';
import { manualPayouts } from './manual-payouts';
import { kycProviderFor } from './kyc';
import { buildRegistry } from './registry';
import { runDbVerifyTick, runTick, runUsdcTick } from './jobs';
import { usdcConfigFromEnv, usdcPayments } from './usdc';
import { usdcWatcher, type UsdcWatcher } from './usdc-watcher';
import { httpSolanaRpc, rpcHost } from './solana-rpc';
import { checkWebhookCoverage } from './deposit-credit';
import { openDatabase, verifyDatabase } from './database';
import { opsRunner } from './ops/run';

const env = loadEnv();
function alertSink() {
  return env.ALERT_EMAIL ? emailAlerts(env.RESEND_API_KEY!, env.EMAIL_FROM!, env.ALERT_EMAIL) : consoleAlerts;
}
const coinflow = coinflowConfigFromEnv(env);
const nmi = nmiConfigFromEnv(env);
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
};

// Every processor with keys set, so webhooks for an earlier provider's deposits still work after a switch.
const paymentProviders = [...(nmi ? [nmiPayments(nmi)] : []), ...(coinflow ? [coinflowPayments(coinflow)] : [])];
const activePayments =
  env.PAYMENTS_PROVIDER === 'fake'
    ? fakePayments
    : env.PAYMENTS_PROVIDER === 'none'
      ? noPayments
      : paymentProviders.find((p) => p.name === env.PAYMENTS_PROVIDER)!;

// USDC on Solana into the Altitude account (deposits and/or USDC payouts). The watcher needs the
// app's logger, so it is attached right after the app is built (routes read it per request).
const usdcCfg = usdcConfigFromEnv(env);
const solanaRpc = usdcCfg ? httpSolanaRpc(usdcCfg.rpcUrl) : null;
const usdc = usdcCfg && solanaRpc ? { cfg: usdcCfg, payments: usdcPayments(ctx, usdcCfg), rpc: solanaRpc, watcher: null as UsdcWatcher | null } : null;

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
  // The USDC "provider" is listed too, so a deposit's provider check and refunds find it.
  paymentProviders: [...paymentProviders, ...(usdc ? [usdc.payments] : [])],
  usdc,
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
  ops: env.OPS_SECRET ? { secret: env.OPS_SECRET, run: opsRunner(env, ctx) } : undefined,
  jobs: env.JOB_SECRET
    ? {
        secret: env.JOB_SECRET,
        tick: async () => {
          if (usdc?.watcher) await runUsdcTick(ctx, usdc.watcher).catch((err: unknown) => app.log.error({ err }, 'USDC tick failed'));
          if (verifyDatabase) await runDbVerifyTick(ctx, verifyDatabase).catch((err: unknown) => app.log.error({ err }, 'database check failed'));
          return runTick(ctx, { priceFeed: env.PRICE_FEED, repriceHourUtc: env.REPRICE_HOUR_UTC });
        },
      }
    : undefined,
});

if (usdc) {
  // The watcher reads the account (it records outgoing payouts too) whenever USDC is on.
  usdc.watcher = usdcWatcher({ ctx, rpc: usdc.rpc, payments: usdc.payments, cfg: usdc.cfg, log: app.log });
  usdc.watcher.start();
  app.log.info(
    { owner: usdc.cfg.owner, account: usdc.cfg.account, mint: usdc.cfg.mint, rpc: rpcHost(usdc.cfg.rpcUrl), deposits: usdc.cfg.deposits, payouts: usdc.cfg.payouts },
    'USDC on Solana is on',
  );
}

const shutdown = async () => {
  usdc?.watcher?.stop();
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
