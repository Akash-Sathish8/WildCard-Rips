import { z } from 'zod';

/** Who checks IDs before the first withdrawal (kyc.ts). */
export const KYC_PROVIDERS = ['manual', 'whop', 'fake'] as const;
export type KycProviderName = (typeof KYC_PROVIDERS)[number];

/** An env var that may be absent or left empty in the file. */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  WORKER_PREVIEW: z.literal('true').optional(),
  /** Which deployment this is (apps/api/deploy/wrangler.jsonc). Unset: a local, soak or preview copy. */
  ENVIRONMENT: optional(z.enum(['production', 'staging'])),
  /** Staging only, and required there: the host DATABASE_URL must name (assertStaging). */
  STAGING_DATABASE_HOST: optional(z.string()),
  /**
   * `true` on staging: an account's right password signs it in without the emailed 6-digit code.
   * Anywhere else it does nothing (skipsEmailCode). Any text is accepted, so a stray one in
   * production is ignored instead of stopping the API.
   */
  DISABLE_NEW_DEVICE_EMAIL_CODE: z.string().optional(),
  PREVIEW_BUILD: z.string().optional(),
  /** Postgres. Production: the provider's pooled connection string (sslmode=require). */
  DATABASE_URL: z.string().url().default('postgres://localhost:5432/rip_dev'),
  /** Connections this process keeps (Neon's pooler multiplexes them onto the server). */
  DB_POOL_MAX: z.coerce.number().int().min(2, 'a price command needs a second connection for its lock').default(40),
  /** Some hosts set PORT; loadEnv copies it here when API_PORT is unset. */
  API_PORT: z.coerce.number().int().default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  SEED_ENCRYPTION_KEY: z.string().min(1),
  /**
   * `whop` takes cards, Apple Pay and Google Pay through Whop's checkout (whop.ts). `none` keeps Add
   * funds closed ("opens soon"). `fake` settles deposits instantly (dev/test only).
   */
  PAYMENTS_PROVIDER: z.enum(['fake', 'whop', 'none']).default('fake'),
  /** `sandbox` (sandbox-api.whop.com) or `production`. The API key and account must belong to the same one. */
  WHOP_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  /** Account API key (Dashboard > Developer > API keys). A secret. */
  WHOP_API_KEY: optional(z.string().min(8)),
  /** Our Whop business, `biz_…`: deposits are paid to it, withdrawals are paid out of it. */
  WHOP_ACCOUNT_ID: optional(z.string().regex(/^biz_[A-Za-z0-9]+$/, 'WHOP_ACCOUNT_ID must look like biz_…')),
  /**
   * The webhook's signing secret(s) (`ws_…`), comma-separated while one rotates. Unset:
   * /webhooks/whop answers 404. Keep it set while Whop deposits or payouts are still in flight.
   */
  WHOP_WEBHOOK_SECRET: optional(z.string().min(8)),
  /** Where Whop's checkout sends the iOS app back (the app registers the `wildcardrips` scheme). */
  WHOP_RETURN_URL: z.string().url().default('wildcardrips://wallet/return'),
  /** The same for the web app (requests with `X-Rip-Client: web`): an https page that picks the deposit back up. */
  WHOP_RETURN_URL_WEB: optional(z.string().url()),
  /** Where players send bank details when payouts are manual, and the support address in emails. */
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
  /** Our pace for every call to Resend (its limit is 10 a second per team, all keys together). Raise both together. */
  RESEND_PER_SECOND: z.coerce.number().positive().default(8),
  /** Sender on a domain verified in Resend, e.g. `WildCard <login@wildcard.example.com>`. */
  EMAIL_FROM: optional(z.string().min(3)),
  /**
   * App Review can't read a mailbox, so one account gets a fixed sign-in code instead of an
   * emailed one. Its password is still required. Both or neither.
   */
  REVIEW_ACCOUNT_EMAIL: optional(z.string().email()),
  REVIEW_ACCOUNT_CODE: optional(z.string().regex(/^\d{6}$/, 'REVIEW_ACCOUNT_CODE must be 6 digits')),
  /**
   * Shared secret the API Worker's cron sends to POST /internal/jobs/tick (header X-Job-Secret).
   * Unset: the route answers 404 and no scheduled jobs run in this process.
   */
  JOB_SECRET: optional(z.string().min(32, 'JOB_SECRET must be at least 32 characters')),
  /** Enables POST /ops/run (the ops CLI against production). Unset: no such route. */
  OPS_SECRET: optional(z.string().min(32, 'OPS_SECRET must be at least 32 characters')),
  /**
   * Where the daily reprice gets prices: `csv:<https url>` (our feed format, see
   * packages/core/src/pricing/feed.ts) or `sku:<https url>` (a supplier's SKU-keyed file, see
   * pricing/skuFeed.ts), optionally `<category>=` first. Unset: the daily run only rebalances odds
   * on current prices, and alerts.
   */
  PRICE_FEED: optional(
    z
      .string()
      .regex(/^((?:[a-z0-9+_-]+=)?(?:csv|sku):https:\/\/[^\s,]+)(\s*,\s*(?:[a-z0-9+_-]+=)?(?:csv|sku):https:\/\/[^\s,]+)*$/, 'PRICE_FEED must look like csv:https://... or sku:https://... (comma-separated; optionally <category>=...)'),
  ),
  /** Spot prices for Gold & Silver: gold-api.com (no key), or off (harvest values; tests, offline). */
  SPOT_PRICES: z.enum(['gold-api', 'off']).default('gold-api'),
  /** The hour (UTC) after which the daily reprice runs; it retries every tick until it succeeds. */
  /** Replaces every per-network sign-in limit (signin-limits.ts). Unset in production; the soak deployment raises it (one load-test machine). */
  EMAIL_AUTH_PER_IP: z.coerce.number().int().positive().optional(),
  /** pino log level. Production: warn (failures and slow requests only; metrics print once a minute). */
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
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
   * e.g. `https://ripwildcard.com`. Unset: http://localhost:5173 outside production, none in production.
   */
  WEB_ORIGINS: optional(z.string()),
  /** Invite-only launch: only emails in the `invites` table can create an account. */
  INVITE_ONLY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * Cash withdrawals. Off by default; the app shows
   * the Withdraw section as closed while this is false.
   */
  WITHDRAWALS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * Withdrawals to a bank linked by signing in (Plaid), saved on the player's own Whop
   * sub-account (PAYOUTS_PROVIDER whop only). Needs the Whop key's payout:transfer_funds and
   * payout:transfer:read. Off: the typed-in bank only.
   */
  PAYOUT_LINKING: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * How withdrawals are paid (payouts.ts). `whop`: to the player's bank, saved at Whop, paid out of
   * our Whop balance as soon as it's requested (same WHOP_* settings). `manual`: ops send a bank
   * transfer and record it (`ops wd:pay`). `fake`: dev/test.
   */
  PAYOUTS_PROVIDER: z.enum(['fake', 'whop', 'manual']).default('fake'),
  /**
   * Who checks IDs before the first withdrawal (kyc.ts): `whop` is Whop's hosted ID check (same
   * WHOP_* settings; the API key needs sub-accounts and identity read/write, the webhook
   * identity_profile.updated), `manual` alerts ops to check the ID by email, `fake` verifies
   * everyone (dev/test). Unset: `fake` with fake payouts, otherwise `manual`.
   */
  KYC_PROVIDER: optional(z.enum(KYC_PROVIDERS)),
  /** Where warning/critical alerts (reports, shipments, withdrawals) are emailed. Needs Resend. */
  ALERT_EMAIL: optional(z.string().email()),
  /** A phone's email-to-text address (e.g. <number>@vtext.com): critical alerts and money warnings as texts. A secret: it is someone's phone. */
  ALERT_SMS_EMAIL: optional(z.string().email()),
});

/** KYC_PROVIDER is always set once loaded (see its default above). */
export type Env = Omit<z.infer<typeof EnvSchema>, 'KYC_PROVIDER'> & { KYC_PROVIDER: KycProviderName };

/** A comma-separated setting as a list, blanks dropped. */
export const list = (v: string | undefined): string[] => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Every Google audience the API accepts (iOS + web). */
export const googleAudiences = (env: Env): string[] => [...new Set([...list(env.GOOGLE_IOS_CLIENT_ID), ...list(env.GOOGLE_CLIENT_IDS)])];

const LOCAL_DATABASE = /localhost|127\.0\.0\.1/;

/**
 * Whether the `postgres` driver connects to this machine. Reads the URL the way the driver does
 * (its parseUrl and hosts): `?host=` wins, else what follows the last @ before the path.
 */
export function connectsLocally(databaseUrl: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(databaseHost(databaseUrl) ?? '');
}

/** The one host the driver connects to, or null when `?host=` names it. */
function databaseHost(databaseUrl: string): string | null {
  const rest = databaseUrl.slice(databaseUrl.indexOf('://') + 3);
  const end = rest.search(/[/?]/);
  const authority = end === -1 ? rest : rest.slice(0, end);
  if (end !== -1 && new URL(`postgres://x${rest.slice(end)}`).searchParams.has('host')) return null;
  return authority.slice(authority.lastIndexOf('@') + 1).replace(/:\d+$/, '');
}

/** Production's Whop business (apps/api/deploy/wrangler.jsonc). Staging never runs on it. */
const PRODUCTION_WHOP_ACCOUNT = 'biz_nBo93Zj6DK3APi';

/** Staging runs on its own database, with test payments and no real email, or it doesn't start. */
function assertStaging(env: Env): void {
  const refuse = (why: string): never => {
    throw new Error(`ENVIRONMENT=staging ${why}`);
  };
  if (env.NODE_ENV === 'production') refuse('cannot run with NODE_ENV=production');
  if (env.WHOP_ENV !== 'sandbox') refuse('needs WHOP_ENV=sandbox');
  if (env.WHOP_ACCOUNT_ID === PRODUCTION_WHOP_ACCOUNT) refuse("cannot use production's WHOP_ACCOUNT_ID");
  if (env.EMAIL_PROVIDER !== 'console' || env.RESEND_API_KEY || env.ALERT_EMAIL || env.ALERT_SMS_EMAIL) {
    refuse('sends no email: EMAIL_PROVIDER=console, without RESEND_API_KEY, ALERT_EMAIL or ALERT_SMS_EMAIL');
  }
  if (!env.STAGING_DATABASE_HOST) refuse('needs STAGING_DATABASE_HOST (the staging branch\'s host)');
  if (databaseHost(env.DATABASE_URL) !== env.STAGING_DATABASE_HOST) refuse('needs a DATABASE_URL on STAGING_DATABASE_HOST');
}

/**
 * Whether an account's right password signs it in without the emailed code. Staging only: the flag
 * is ignored unless ENVIRONMENT says staging, NODE_ENV isn't production and no real email is sent.
 */
export function skipsEmailCode(env: Pick<Env, 'ENVIRONMENT' | 'NODE_ENV' | 'EMAIL_PROVIDER' | 'DISABLE_NEW_DEVICE_EMAIL_CODE'>): boolean {
  return env.DISABLE_NEW_DEVICE_EMAIL_CODE === 'true' && env.ENVIRONMENT === 'staging' && env.NODE_ENV !== 'production' && env.EMAIL_PROVIDER === 'console';
}

/**
 * Who gets a sign-in or reset code back in the response instead of by email. Never production or
 * a real email provider. A copy on a local database: everyone (dev, e2e). A deployed test copy
 * (soak) is on the internet, so only a request carrying its OPS_SECRET (the load scripts), and
 * nobody when it has none.
 */
export function devCodes(env: Pick<Env, 'NODE_ENV' | 'EMAIL_PROVIDER' | 'DATABASE_URL' | 'OPS_SECRET'>): boolean | { secret: string } {
  if (env.NODE_ENV === 'production' || env.EMAIL_PROVIDER !== 'console') return false;
  if (connectsLocally(env.DATABASE_URL)) return true;
  return env.OPS_SECRET ? { secret: env.OPS_SECRET } : false;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse({ ...source, API_PORT: source.API_PORT || source.PORT || undefined });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${lines}`);
  }
  const env: Env = { ...parsed.data, KYC_PROVIDER: parsed.data.KYC_PROVIDER ?? (parsed.data.PAYOUTS_PROVIDER === 'fake' ? 'fake' : 'manual') };
  if (env.ENVIRONMENT === 'staging') assertStaging(env);
  // The web app's dev server (apps/web) unless told otherwise; production must name its origins.
  if (env.NODE_ENV !== 'production') {
    if (env.WHOP_ENV === 'production') throw new Error('Use WHOP_ENV=sandbox outside production');
    // The local load test installs a fetch that handles Resend itself and blocks external calls.
    if ((env.EMAIL_PROVIDER === 'resend' || env.ALERT_EMAIL) && !('localLoadFake' in fetch)) {
      throw new Error('Resend mail and alerts require production');
    }
    env.WEB_ORIGINS ??= 'http://localhost:5173';
    env.WHOP_RETURN_URL_WEB ??= 'http://localhost:5173/wallet/return';
  }
  if (env.NODE_ENV === 'production' && LOCAL_DATABASE.test(env.DATABASE_URL)) throw new Error('production needs DATABASE_URL (the managed Postgres)');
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
  const usesWhop = env.PAYMENTS_PROVIDER === 'whop' || env.PAYOUTS_PROVIDER === 'whop' || env.KYC_PROVIDER === 'whop';
  if (usesWhop && (!env.WHOP_API_KEY || !env.WHOP_ACCOUNT_ID || !env.WHOP_WEBHOOK_SECRET)) {
    throw new Error('Whop requires WHOP_API_KEY, WHOP_ACCOUNT_ID and WHOP_WEBHOOK_SECRET');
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
  if (list(env.WEB_ORIGINS).length > 0 && env.PAYMENTS_PROVIDER === 'whop' && !env.WHOP_RETURN_URL_WEB) {
    throw new Error('WHOP_RETURN_URL_WEB is required when WEB_ORIGINS lets the web app take payments');
  }
  if (env.NODE_ENV === 'production' && env.WHOP_RETURN_URL_WEB && !env.WHOP_RETURN_URL_WEB.startsWith('https://')) {
    throw new Error('WHOP_RETURN_URL_WEB must be https in production');
  }
  if (env.ALERT_EMAIL && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
    throw new Error('ALERT_EMAIL requires RESEND_API_KEY and EMAIL_FROM');
  }
  // Without these the API starts and looks healthy while nothing watches the money: no jobs tick
  // (payout retries, the paid-deposit check, the ledger check) and alerts only in the log.
  if (env.NODE_ENV === 'production' && !env.JOB_SECRET) {
    throw new Error('JOB_SECRET is required in production (the jobs tick: payout retries, the paid-deposit check, the ledger check)');
  }
  if (env.NODE_ENV === 'production' && !env.ALERT_EMAIL) {
    throw new Error('ALERT_EMAIL is required in production (where alerts about money go)');
  }
  if (env.NODE_ENV === 'production' && usesWhop && env.WHOP_ENV !== 'production') {
    throw new Error('WHOP_ENV=production is required in production (sandbox would take no real money)');
  }
  return env;
}
