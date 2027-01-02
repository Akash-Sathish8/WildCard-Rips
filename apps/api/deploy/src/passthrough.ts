/** Settings passed from the Worker's vars and secrets into the container's environment. */
export const PASSTHROUGH = [
  'NODE_ENV',
  'WORKER_PREVIEW',
  'ENVIRONMENT',
  // Staging only (env.ts): ignored, or refused, anywhere else.
  'STAGING_DATABASE_HOST',
  'DISABLE_NEW_DEVICE_EMAIL_CODE',
  'DATABASE_URL',
  'DB_POOL_MAX',
  'OPS_SECRET',
  // The one admin OPS_SECRET acts as in the audit log (/ops/run). Unset: admin@rip.local.
  'OPS_ACTOR_EMAIL',
  'SESSION_SECRET',
  'SEED_ENCRYPTION_KEY',
  'GEOIP_PROVIDER',
  'ORIGIN_SECRET',
  'WEB_ORIGINS',
  'INVITE_ONLY',
  'EMAIL_PROVIDER',
  'RESEND_API_KEY',
  'RESEND_PER_SECOND',
  'EMAIL_FROM',
  'ALERT_EMAIL',
  // A phone's email-to-text address (a wrangler secret, never in git): critical alerts as texts.
  'ALERT_SMS_EMAIL',
  'SUPPORT_EMAIL',
  'PAYMENTS_PROVIDER',
  'PAYOUTS_PROVIDER',
  'WITHDRAWALS_ENABLED',
  'PAYOUT_LINKING',
  'WHOP_ENV',
  'WHOP_API_KEY',
  'WHOP_ACCOUNT_ID',
  'WHOP_WEBHOOK_SECRET',
  'WHOP_RETURN_URL',
  'WHOP_RETURN_URL_WEB',
  'APPLE_BUNDLE_ID',
  'APPLE_TEAM_ID',
  'APPLE_KEY_ID',
  'APPLE_PRIVATE_KEY',
  'GOOGLE_IOS_CLIENT_ID',
  'GOOGLE_CLIENT_IDS',
  'REVIEW_ACCOUNT_EMAIL',
  'REVIEW_ACCOUNT_CODE',
  'JOB_SECRET',
  'PRICE_FEED',
  'REPRICE_HOUR_UTC',
  'SPOT_PRICES',
  'KYC_PROVIDER',
  'APPLE_WEB_CLIENT_ID',
  'LOG_LEVEL',
  'EMAIL_AUTH_PER_IP',
] as const;

const sizes = ['lite', 'basic', 'standard-1', 'standard-2', 'standard-3', 'standard-4'] as const;

/** Check runtime overrides too. Only a missing setting gets the default. */
export function instanceType(value: (typeof sizes)[number] = 'standard-1') {
  if (!sizes.includes(value)) throw new Error(`Invalid INSTANCE_TYPE "${value}". Expected one of ${sizes.join(', ')}.`);
  return value;
}
