/**
 * Where the end-to-end run lives: its own database, API and web dev server, on ports nothing
 * else in this repo uses (4000/5173 are the everyday dev servers).
 * Override with E2E_API_PORT, E2E_WEB_PORT or E2E_DATABASE_URL.
 */
export const API_PORT = Number(process.env.E2E_API_PORT ?? 4200);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5190);
export const API_URL = `http://localhost:${API_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

/** What the run's files in test-results/ are named after. */
export const OUT = process.env.E2E_OUT ?? 'e2e';

/**
 * The run's Postgres database: dropped, recreated and migrated every run (e2e/start-api.ts), so
 * it must be named rip_test* (packages/db/src/testing.ts refuses anything else). PGUSER and
 * PGPASSWORD fill in the credentials when the URL has none (CI sets them).
 */
export const DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgres://localhost:5432/rip_test_e2e';

/** The region the web app sends as X-Dev-Region (the API runs with GEOIP_PROVIDER=header). */
export const DEV_REGION = 'US-NC';

/**
 * The API's environment, complete, so a developer's .env (loaded by the API's scripts for
 * anything not set here) can't change what the run tests.
 */
export const API_ENV: Record<string, string> = {
  NODE_ENV: 'development',
  DATABASE_URL,
  API_PORT: String(API_PORT),
  API_HOST: '127.0.0.1',
  // Test-only secrets: this database is thrown away after the run.
  SESSION_SECRET: 'e2e-session-secret-not-for-anything-real-0123456789',
  SEED_ENCRYPTION_KEY: 'ZTJlLXNlZWQta2V5LTMyLWJ5dGVzLWxvbmctMDEyMzQ=',
  INVITE_ONLY: 'true',
  // Gold & Silver at their harvest values: no network in the run.
  SPOT_PRICES: 'off',
  WEB_ORIGINS: WEB_URL,
  WHOP_RETURN_URL_WEB: `${WEB_URL}/wallet/return`,
  GEOIP_PROVIDER: 'header',
  EMAIL_PROVIDER: 'console',
  PAYMENTS_PROVIDER: 'fake',
  PAYOUTS_PROVIDER: 'fake',
  // On, as in production; the fake ID check passes at once and fake payouts wait for ops.
  WITHDRAWALS_ENABLED: 'true',
  // Bottle photos from the e2e web server (its dev-only /dev-img route), as in production.
  IMAGE_BASE_URL: `${WEB_URL}/dev-img/bottles`,
  // The seeded admin; the ops CLI acts as it.
  OPS_ACTOR_EMAIL: 'admin@rip.local',
  REVIEW_ACCOUNT_EMAIL: '',
  REVIEW_ACCOUNT_CODE: '',
  ALERT_EMAIL: '',
};
