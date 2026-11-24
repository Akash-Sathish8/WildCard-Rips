import { z } from 'zod';
import { ALTITUDE_USDC_ATA, ALTITUDE_USDC_OWNER, USDC_MINT_MAINNET, associatedTokenAddress, isAddress } from '@rip/core';

/** Who checks IDs before the first withdrawal (kyc.ts). */
export const KYC_PROVIDERS = ['coinflow', 'manual', 'fake'] as const;
export type KycProviderName = (typeof KYC_PROVIDERS)[number];

/** An env var that may be absent or left empty in the file. */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /**
   * `local`: a SQLite file only (development, tests). `d1`: the file is a working copy of Cloudflare
   * D1, loaded at boot and written back on every commit through the Worker's D1 gateway
   * (@rip/db). Production must use `d1`.
   */
  DB_MODE: z.enum(['local', 'd1']).default('local'),
  /** The SQLite file. In `d1` mode it is rebuilt from D1 at every boot. */
  DB_FILE: z.string().default('.data/rip.sqlite'),
  /** Where the container reaches the Worker's D1 gateway (intercepted, never public). */
  D1_GATEWAY_URL: z.string().url().default('http://d1.internal'),
  /** Shared with the gateway: requests without it are refused. */
  D1_GATEWAY_SECRET: optional(z.string().min(32)),
  /** The deploy's timestamp (ms), from the Worker: an older deploy can never take D1 back. */
  DEPLOY_VERSION_TS: z.coerce.number().int().nonnegative().default(0),
  /** Hosts like Railway set PORT; loadEnv copies it here when API_PORT is unset. */
  API_PORT: z.coerce.number().int().default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  SEED_ENCRYPTION_KEY: z.string().min(1),
  /** `fake` settles deposits instantly (dev/test). `coinflow` takes cards and Apple Pay through Coinflow's hosted checkout. */
  PAYMENTS_PROVIDER: z.enum(['fake', 'coinflow', 'nmi', 'none']).default('fake'),
  /** NMI gateway origin (`nmi`). A reseller's white-label host works the same. */
  NMI_GATEWAY_URL: z.string().url().default('https://secure.nmi.com'),
  /** NMI private security key (Merchant Portal > Settings > Security Keys). */
  NMI_SECURITY_KEY: optional(z.string().min(8)),
  /** NMI public tokenization key for Collect.js (sent to the browser). */
  NMI_TOKENIZATION_KEY: optional(z.string().min(8)),
  /**
   * NMI webhook signing key (Settings > Webhooks). Unset: /webhooks/nmi answers 404. Keep it (and the
   * NMI keys) set after switching PAYMENTS_PROVIDER away while NMI deposits are still pending; the
   * API alerts at startup (WEBHOOK_KEY_MISSING) if a provider with pending deposits has none.
   */
  NMI_WEBHOOK_SIGNING_KEY: optional(z.string().min(8)),
  /** `sandbox` (api-sandbox.coinflow.cash) or `production`. The API key and merchant must belong to the same one. */
  COINFLOW_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  /** Merchant dashboard > API keys. Sent as-is in the Authorization header. */
  COINFLOW_API_KEY: optional(z.string().min(8)),
  COINFLOW_MERCHANT_ID: optional(z.string().min(1)),
  /** Merchant dashboard > Developers > Webhooks > Webhook Validation Key. */
  COINFLOW_WEBHOOK_KEY: optional(z.string().min(8)),
  /**
   * Where Coinflow sends the user back after checkout, ID verification or bank linking. The app
   * registers the `wildcardrips` scheme. Must be allow-listed in the Coinflow dashboard.
   */
  COINFLOW_RETURN_URL: z.string().url().default('wildcardrips://coinflow/return'),
  /** The same for the web app (requests with `X-Rip-Client: web`): an https page that picks the flow back up. */
  COINFLOW_RETURN_URL_WEB: optional(z.string().url()),
  /** Shown on Coinflow's checkout as the address customers can contact. */
  SUPPORT_EMAIL: optional(z.string().email()),
  /** `header` trusts X-Dev-Region (dev and tests only). `cloudflare` reads Cloudflare's visitor location headers. */
  GEOIP_PROVIDER: z.enum(['header', 'cloudflare']).default('header'),
  /**
   * With GEOIP_PROVIDER=cloudflare: a random string Cloudflare adds to every request as
   * X-Origin-Secret. Requests without it are refused, so nobody can skip Cloudflare.
   */
  ORIGIN_SECRET: optional(z.string().min(32, 'ORIGIN_SECRET must be at least 32 characters')),
  /** `console` logs login codes (dev only). `resend` emails them. */
  EMAIL_PROVIDER: z.enum(['console', 'resend']).default('console'),
  RESEND_API_KEY: optional(z.string().min(1)),
  /** Sender on a domain verified in Resend, e.g. `WildCard <login@wildcard.example.com>`. */
  EMAIL_FROM: optional(z.string().min(3)),
  /**
   * App Review can't read a mailbox, so one account gets a fixed sign-in code instead of an
   * emailed one. Its password is still required. Both or neither.
   */
  REVIEW_ACCOUNT_EMAIL: optional(z.string().email()),
  REVIEW_ACCOUNT_CODE: optional(z.string().regex(/^\d{6}$/, 'REVIEW_ACCOUNT_CODE must be 6 digits')),
  FRAGRANCE_BATCH_VERIFIER: z.enum(['fixture']).default('fixture'),
  /**
   * Shared secret the API Worker's cron sends to POST /internal/jobs/tick (header X-Job-Secret).
   * Unset: the route answers 404 and no scheduled jobs run in this process.
   */
  JOB_SECRET: optional(z.string().min(32, 'JOB_SECRET must be at least 32 characters')),
  /** Enables POST /ops/run (the ops CLI against production). Unset: no such route. */
  OPS_SECRET: optional(z.string().min(32, 'OPS_SECRET must be at least 32 characters')),
  /**
   * Where the daily reprice gets prices: `csv:<https url>` (our feed format, see
   * packages/core/src/pricing/feed.ts). Unset: the daily run only rebalances odds on current prices.
   */
  PRICE_FEED: optional(
    z
      .string()
      .regex(/^((?:[a-z0-9+_-]+=)?csv:https:\/\/[^\s,]+)(\s*,\s*(?:[a-z0-9+_-]+=)?csv:https:\/\/[^\s,]+)*$/, 'PRICE_FEED must look like csv:https://... (comma-separated; optionally <category>=csv:https://...)'),
  ),
  /** Spot prices for Gold & Silver: gold-api.com (no key), or off (harvest values; tests, offline). */
  SPOT_PRICES: z.enum(['gold-api', 'off']).default('gold-api'),
  /** The hour (UTC) after which the daily reprice runs; it retries every tick until it succeeds. */
  REPRICE_HOUR_UTC: z.coerce.number().int().min(0).max(23).default(13),
  /** Sign in with Apple audience: the iOS bundle id. */
  APPLE_BUNDLE_ID: z.string().min(1).default('dev.akash.Rip'),
  /**
   * Sign in with Apple on the web: the Services ID (Developer account > Identifiers > Services IDs)
   * the web app signs in with. Unset: Apple sign-in is iOS only.
   */
  APPLE_WEB_CLIENT_ID: optional(z.string().min(1)),
  /**
   * Sign in with Apple key (Developer account > Keys), used to revoke a user's access when
   * they delete their account. All three or none: team id, key id, and the .p8 contents.
   */
  APPLE_TEAM_ID: optional(z.string().min(1)),
  APPLE_KEY_ID: optional(z.string().min(1)),
  APPLE_PRIVATE_KEY: optional(z.string().min(1)),
  /** Google Sign-In audience: the iOS OAuth client id. Unset turns Google sign-in off. */
  GOOGLE_IOS_CLIENT_ID: optional(z.string().min(1)),
  /**
   * More Google audiences, comma-separated: the web app's OAuth client id. A token is accepted
   * if it was issued to any of these or to GOOGLE_IOS_CLIENT_ID.
   */
  GOOGLE_CLIENT_IDS: optional(z.string().min(1)),
  /**
   * Origins the web app is served from, comma-separated (CORS and the cookie-session CSRF check),
   * e.g. `https://app.ripwildcard.com`. Unset: http://localhost:5173 outside production, none in production.
   */
  WEB_ORIGINS: optional(z.string()),
  /** Invite-only launch: only emails in the `invites` table can create an account. */
  INVITE_ONLY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * Cash withdrawals. Off until counsel and the payment processor sign off; the app shows
   * the Withdraw section as closed while this is false.
   */
  WITHDRAWALS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * ID checks, payout accounts and payouts for withdrawals. `coinflow` uses Coinflow's KYC, its hosted
   * bank/debit-card linking and payouts from the Coinflow balance (same COINFLOW_* settings).
   */
  PAYOUTS_PROVIDER: z.enum(['fake', 'coinflow', 'manual']).default('fake'),
  /**
   * Who checks IDs before the first withdrawal (kyc.ts), apart from who pays out. `coinflow` uses
   * Coinflow's KYC (same COINFLOW_* settings), `manual` alerts ops to check the ID by email, `fake`
   * verifies everyone (dev/test). Unset: the same as PAYOUTS_PROVIDER.
   */
  KYC_PROVIDER: optional(z.enum(KYC_PROVIDERS)),
  /** Where warning/critical alerts (reports, shipments, withdrawals) are emailed. Needs Resend. */
  ALERT_EMAIL: optional(z.string().email()),
  /**
   * USDC on Solana into the Altitude account (usdc.ts): `on` offers it in Add funds, beside the card
   * processor (PAYMENTS_PROVIDER). Needs SOLANA_RPC_URL and USDC_RECEIVE_ADDRESS.
   */
  USDC_DEPOSITS: z.enum(['on', 'off']).default('off').transform((v) => v === 'on'),
  /** Withdrawals can be paid in USDC to an address the player saves (sent by hand from Altitude, checked on-chain). */
  USDC_PAYOUTS: z.enum(['on', 'off']).default('off').transform((v) => v === 'on'),
  /**
   * The wallet players send USDC to. In production it must be the address pinned in code
   * (ALTITUDE_USDC_OWNER in packages/core/src/payments/solana.ts) or the API won't start.
   */
  USDC_RECEIVE_ADDRESS: optional(z.string()),
  /** Development only (devnet tests): another USDC mint. Production always uses Circle's mainnet USDC. */
  USDC_MINT: optional(z.string()),
  /** What Add funds shows: the wallet (`owner`, as Altitude does) or its USDC token account (`ata`). */
  USDC_DISPLAY: z.enum(['owner', 'ata']).default('owner'),
  /** Senders whose USDC is never credited to a player, comma-separated (Coinflow's settlement wallet, our own). */
  USDC_IGNORE_SENDERS: optional(z.string()),
  /**
   * Solana mainnet RPC URL(s), comma-separated, tried in order (a Helius URL carries its API key: a
   * secret). Unset: Solana's keyless public endpoints (PUBLIC_SOLANA_RPCS).
   */
  SOLANA_RPC_URL: optional(z.string().refine((v) => v.split(',').every((u) => URL.canParse(u.trim())), 'SOLANA_RPC_URL: comma-separated URLs')),
});

/** KYC_PROVIDER is always set once loaded (it defaults to PAYOUTS_PROVIDER). */
export type Env = Omit<z.infer<typeof EnvSchema>, 'KYC_PROVIDER'> & { KYC_PROVIDER: KycProviderName };

/** A comma-separated setting as a list, blanks dropped. */
export const list = (v: string | undefined): string[] => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Every Google audience the API accepts (iOS + web). */
export const googleAudiences = (env: Env): string[] => [...new Set([...list(env.GOOGLE_IOS_CLIENT_ID), ...list(env.GOOGLE_CLIENT_IDS)])];

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse({ ...source, API_PORT: source.API_PORT || source.PORT || undefined });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${lines}`);
  }
  const env: Env = { ...parsed.data, KYC_PROVIDER: parsed.data.KYC_PROVIDER ?? parsed.data.PAYOUTS_PROVIDER };
  // The web app's dev server (apps/web) unless told otherwise; production must name its origins.
  if (env.NODE_ENV !== 'production') {
    env.WEB_ORIGINS ??= 'http://localhost:5173';
    env.COINFLOW_RETURN_URL_WEB ??= 'http://localhost:5173/wallet/return';
  }
  if (env.NODE_ENV === 'production' && env.DB_MODE !== 'd1') throw new Error('production needs DB_MODE=d1 (a local-only database would lose everything on restart)');
  if (env.DB_MODE === 'd1' && !env.D1_GATEWAY_SECRET) throw new Error('DB_MODE=d1 needs D1_GATEWAY_SECRET');
  if (env.DB_MODE === 'd1' && env.DEPLOY_VERSION_TS === 0 && env.NODE_ENV === 'production') throw new Error('DB_MODE=d1 needs DEPLOY_VERSION_TS in production (set by the Worker)');
  if (env.NODE_ENV === 'production' && env.GEOIP_PROVIDER === 'header') {
    throw new Error('GEOIP_PROVIDER=header trusts a client header and is not allowed in production');
  }
  if (env.GEOIP_PROVIDER === 'cloudflare' && !env.ORIGIN_SECRET) {
    throw new Error('GEOIP_PROVIDER=cloudflare requires ORIGIN_SECRET');
  }
  if (env.NODE_ENV === 'production' && env.PAYMENTS_PROVIDER === 'fake') {
    throw new Error('PAYMENTS_PROVIDER=fake credits deposits without charging anyone and is not allowed in production');
  }
  if (env.NODE_ENV === 'production' && env.EMAIL_PROVIDER === 'console') {
    throw new Error('EMAIL_PROVIDER=console only logs login codes and is not allowed in production');
  }
  if (env.EMAIL_PROVIDER === 'resend' && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
    throw new Error('EMAIL_PROVIDER=resend requires RESEND_API_KEY and EMAIL_FROM');
  }
  if (Boolean(env.REVIEW_ACCOUNT_EMAIL) !== Boolean(env.REVIEW_ACCOUNT_CODE)) {
    throw new Error('REVIEW_ACCOUNT_EMAIL and REVIEW_ACCOUNT_CODE must be set together');
  }
  const appleKey = [env.APPLE_TEAM_ID, env.APPLE_KEY_ID, env.APPLE_PRIVATE_KEY].filter(Boolean).length;
  if (appleKey !== 0 && appleKey !== 3) {
    throw new Error('APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY must be set together');
  }
  if (env.NODE_ENV === 'production' && appleKey === 0) {
    throw new Error('APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY are required in production (account deletion revokes Apple tokens)');
  }
  const usesCoinflow = env.PAYMENTS_PROVIDER === 'coinflow' || env.PAYOUTS_PROVIDER === 'coinflow' || env.KYC_PROVIDER === 'coinflow';
  if (usesCoinflow && (!env.COINFLOW_API_KEY || !env.COINFLOW_MERCHANT_ID || !env.COINFLOW_WEBHOOK_KEY)) {
    throw new Error('Coinflow requires COINFLOW_API_KEY, COINFLOW_MERCHANT_ID and COINFLOW_WEBHOOK_KEY');
  }
  if (env.PAYMENTS_PROVIDER === 'nmi' && (!env.NMI_SECURITY_KEY || !env.NMI_TOKENIZATION_KEY || !env.NMI_WEBHOOK_SIGNING_KEY)) {
    throw new Error('NMI requires NMI_SECURITY_KEY, NMI_TOKENIZATION_KEY and NMI_WEBHOOK_SIGNING_KEY');
  }
  if (env.PAYOUTS_PROVIDER === 'manual' && !env.SUPPORT_EMAIL) {
    throw new Error('PAYOUTS_PROVIDER=manual needs SUPPORT_EMAIL (where users send their bank details)');
  }
  if (env.NODE_ENV === 'production' && env.WITHDRAWALS_ENABLED && env.PAYOUTS_PROVIDER === 'fake') {
    throw new Error('WITHDRAWALS_ENABLED needs a real PAYOUTS_PROVIDER in production');
  }
  if (env.NODE_ENV === 'production' && env.WITHDRAWALS_ENABLED && env.KYC_PROVIDER === 'fake') {
    throw new Error('WITHDRAWALS_ENABLED needs a real KYC_PROVIDER in production (fake verifies everyone)');
  }
  for (const origin of list(env.WEB_ORIGINS)) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new Error(`WEB_ORIGINS: ${origin} is not a URL`);
    }
    if (url.origin !== origin) throw new Error(`WEB_ORIGINS: write ${origin} as ${url.origin} (scheme://host[:port], no path)`);
    if (env.NODE_ENV === 'production' && url.protocol !== 'https:') throw new Error(`WEB_ORIGINS: ${origin} must be https in production`);
  }
  if (list(env.WEB_ORIGINS).length > 0 && env.PAYMENTS_PROVIDER === 'coinflow' && !env.COINFLOW_RETURN_URL_WEB) {
    throw new Error('COINFLOW_RETURN_URL_WEB is required when WEB_ORIGINS lets the web app take payments');
  }
  if (env.NODE_ENV === 'production' && env.COINFLOW_RETURN_URL_WEB && !env.COINFLOW_RETURN_URL_WEB.startsWith('https://')) {
    throw new Error('COINFLOW_RETURN_URL_WEB must be https in production');
  }
  if (env.ALERT_EMAIL && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
    throw new Error('ALERT_EMAIL requires RESEND_API_KEY and EMAIL_FROM');
  }
  checkUsdc(env);
  return env;
}

/**
 * USDC settings. Production is held to the addresses pinned in code: a changed setting can't send
 * players' money anywhere else, and a typo stops the API instead of losing deposits.
 */
function checkUsdc(env: Env): void {
  for (const sender of list(env.USDC_IGNORE_SENDERS)) {
    if (!isAddress(sender)) throw new Error(`USDC_IGNORE_SENDERS: ${sender} is not a Solana address`);
  }
  if (!env.USDC_DEPOSITS && !env.USDC_PAYOUTS) return;
  if (!env.USDC_RECEIVE_ADDRESS || !isAddress(env.USDC_RECEIVE_ADDRESS)) throw new Error('USDC_DEPOSITS/USDC_PAYOUTS need USDC_RECEIVE_ADDRESS (a Solana address)');
  if (env.USDC_MINT !== undefined && !isAddress(env.USDC_MINT)) throw new Error('USDC_MINT is not a Solana address');
  if (env.NODE_ENV === 'production') {
    if (env.SOLANA_RPC_URL && !env.SOLANA_RPC_URL.split(',').every((u) => u.trim().startsWith('https://'))) throw new Error('SOLANA_RPC_URL must be https in production');
    if (env.USDC_RECEIVE_ADDRESS !== ALTITUDE_USDC_OWNER) {
      throw new Error(`USDC_RECEIVE_ADDRESS must be ${ALTITUDE_USDC_OWNER} (pinned in packages/core/src/payments/solana.ts); it is ${env.USDC_RECEIVE_ADDRESS}`);
    }
    if (env.USDC_MINT !== undefined && env.USDC_MINT !== USDC_MINT_MAINNET) throw new Error('USDC_MINT can only be changed outside production');
    if (associatedTokenAddress(ALTITUDE_USDC_OWNER, USDC_MINT_MAINNET) !== ALTITUDE_USDC_ATA) {
      throw new Error('the pinned USDC token account does not derive from the pinned owner (code is inconsistent)');
    }
    if (list(env.USDC_IGNORE_SENDERS).includes(ALTITUDE_USDC_OWNER)) throw new Error('USDC_IGNORE_SENDERS must not include our own receiving address');
    // Coinflow settles USDC into the same Altitude account players send to. Its settlement wallet
    // must be ignored, or a settlement that happens to equal an open deposit's amount would credit
    // a player.
    if (env.USDC_DEPOSITS && env.PAYMENTS_PROVIDER === 'coinflow' && list(env.USDC_IGNORE_SENDERS).length === 0) {
      throw new Error("PAYMENTS_PROVIDER=coinflow with USDC deposits on needs Coinflow's settlement wallet in USDC_IGNORE_SENDERS (ask Coinflow which address settlements come from)");
    }
  }
}
