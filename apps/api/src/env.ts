import { z } from 'zod';

/** An env var that may be absent or left empty in the file. */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  /** Hosts like Railway set PORT; loadEnv copies it here when API_PORT is unset. */
  API_PORT: z.coerce.number().int().default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  SEED_ENCRYPTION_KEY: z.string().min(1),
  /** `fake` settles deposits instantly (dev/test). `whop` takes cards, Apple Pay and Google Pay through Whop's checkout. */
  PAYMENTS_PROVIDER: z.enum(['fake', 'whop']).default('fake'),
  /** `sandbox` (sandbox-api.whop.com, test cards, no payouts) or `production`. The key and account must belong to the same one. */
  WHOP_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  /** Company API key (Whop dashboard > Developer). Sent as a Bearer token. */
  WHOP_API_KEY: optional(z.string().min(8)),
  /** Our business account, `biz_…`: deposits are paid to it, withdrawals are funded from it. */
  WHOP_ACCOUNT_ID: optional(z.string().regex(/^biz_[A-Za-z0-9]+$/, 'WHOP_ACCOUNT_ID must look like biz_…')),
  /**
   * Webhook signing secrets (`ws_…`), comma-separated: one endpoint receives our account's events
   * (payments, refunds, disputes), another our subaccounts' (ID checks, payouts), each with its own secret.
   */
  WHOP_WEBHOOK_SECRETS: optional(z.string().min(8)),
  /** The web app's return page (3-D Secure and Whop's hosted ID check and payout portal come back here). */
  WHOP_RETURN_URL_WEB: optional(z.string().url()),
  /** Support address (alerts and docs). */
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
  /** Sign in with Apple audience: the iOS bundle id. */
  APPLE_BUNDLE_ID: z.string().min(1).default('dev.akash.Rip'),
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
   * ID checks, payout accounts and payouts for withdrawals. `whop` gives each withdrawing user a Whop
   * subaccount (Whop's ID check, its hosted payout portal) and pays them from our Whop balance (same WHOP_* settings).
   */
  PAYOUTS_PROVIDER: z.enum(['fake', 'whop']).default('fake'),
  /** Where warning/critical alerts (reports, shipments, withdrawals) are emailed. Needs Resend. */
  ALERT_EMAIL: optional(z.string().email()),
});

export type Env = z.infer<typeof EnvSchema>;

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
  const env = parsed.data;
  // The web app's dev server (apps/web) unless told otherwise; production must name its origins.
  if (env.NODE_ENV !== 'production') {
    env.WEB_ORIGINS ??= 'http://localhost:5173';
    env.WHOP_RETURN_URL_WEB ??= 'http://localhost:5173/wallet/return';
  }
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
  const usesWhop = env.PAYMENTS_PROVIDER === 'whop' || env.PAYOUTS_PROVIDER === 'whop';
  if (usesWhop && (!env.WHOP_API_KEY || !env.WHOP_ACCOUNT_ID || !env.WHOP_WEBHOOK_SECRETS || !env.WHOP_RETURN_URL_WEB)) {
    throw new Error('Whop requires WHOP_API_KEY, WHOP_ACCOUNT_ID, WHOP_WEBHOOK_SECRETS and WHOP_RETURN_URL_WEB');
  }
  if (env.NODE_ENV === 'production' && env.WITHDRAWALS_ENABLED && env.PAYOUTS_PROVIDER === 'fake') {
    throw new Error('WITHDRAWALS_ENABLED needs a real PAYOUTS_PROVIDER in production');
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
  if (env.NODE_ENV === 'production' && env.WHOP_RETURN_URL_WEB && !env.WHOP_RETURN_URL_WEB.startsWith('https://')) {
    throw new Error('WHOP_RETURN_URL_WEB must be https in production');
  }
  if (env.ALERT_EMAIL && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
    throw new Error('ALERT_EMAIL requires RESEND_API_KEY and EMAIL_FROM');
  }
  return env;
}
