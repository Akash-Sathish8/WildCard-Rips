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
  PAYMENTS_PROVIDER: z.enum(['fake', 'stripe']).default('fake'),
  STRIPE_SECRET_KEY: optional(z.string().regex(/^(sk|rk)_(test|live)_/, 'STRIPE_SECRET_KEY must start with sk_test_, sk_live_, rk_test_ or rk_live_')),
  /** Sent to the app with each payment, so the app always uses the key that matches the secret key's mode. */
  STRIPE_PUBLISHABLE_KEY: optional(z.string().regex(/^pk_(test|live)_/, 'STRIPE_PUBLISHABLE_KEY must start with pk_test_ or pk_live_')),
  STRIPE_WEBHOOK_SECRET: optional(z.string().startsWith('whsec_', 'STRIPE_WEBHOOK_SECRET must start with whsec_')),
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
   * Cash withdrawals. Off until counsel and the payment processor sign off; the app shows
   * the Withdraw section as closed while this is false.
   */
  WITHDRAWALS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** ID checks before the first withdrawal. `stripe` uses Stripe Identity with STRIPE_SECRET_KEY. */
  IDENTITY_PROVIDER: z.enum(['fake', 'stripe']).default('fake'),
  /** Where warning/critical alerts (reports, shipments, withdrawals) are emailed. Needs Resend. */
  ALERT_EMAIL: optional(z.string().email()),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse({ ...source, API_PORT: source.API_PORT || source.PORT || undefined });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${lines}`);
  }
  const env = parsed.data;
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
  if (env.PAYMENTS_PROVIDER === 'stripe') {
    if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PUBLISHABLE_KEY || !env.STRIPE_WEBHOOK_SECRET) {
      throw new Error('PAYMENTS_PROVIDER=stripe requires STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY and STRIPE_WEBHOOK_SECRET');
    }
    const mode = (key: string) => (key.includes('_live_') ? 'live' : 'test');
    if (mode(env.STRIPE_SECRET_KEY) !== mode(env.STRIPE_PUBLISHABLE_KEY)) {
      throw new Error('STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY must both be test keys or both be live keys');
    }
  }
  if (env.IDENTITY_PROVIDER === 'stripe' && !env.STRIPE_SECRET_KEY) {
    throw new Error('IDENTITY_PROVIDER=stripe requires STRIPE_SECRET_KEY');
  }
  if (env.NODE_ENV === 'production' && env.WITHDRAWALS_ENABLED && env.IDENTITY_PROVIDER === 'fake') {
    throw new Error('WITHDRAWALS_ENABLED needs a real IDENTITY_PROVIDER in production');
  }
  if (env.ALERT_EMAIL && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
    throw new Error('ALERT_EMAIL requires RESEND_API_KEY and EMAIL_FROM');
  }
  return env;
}
