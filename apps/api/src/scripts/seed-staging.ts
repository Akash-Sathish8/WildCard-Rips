/**
 * Makes staging's member and admin test accounts, or sets their passwords again (STAGING.md).
 *
 *   pnpm --filter @rip/api seed:staging
 *
 * Reads STAGING_MEMBER_EMAIL, STAGING_MEMBER_PASSWORD, STAGING_ADMIN_EMAIL and STAGING_ADMIN_PASSWORD.
 * Refuses unless ENVIRONMENT=staging and DATABASE_URL is on STAGING_DATABASE_HOST (env.ts), and
 * reads no .env file, so a local one can't point it elsewhere.
 */
import { consoleAlerts, parseSeedKey } from '@rip/core';
import { openDatabase } from '../database';
import { loadEnv } from '../env';
import { buildRegistry } from '../registry';
import { seedStagingAccounts, stagingLogins } from '../staging-accounts';

if (process.env.ENVIRONMENT !== 'staging') throw new Error('seed-staging needs ENVIRONMENT=staging');
const env = loadEnv();
const logins = stagingLogins(process.env);
const { db, close } = await openDatabase(env);
try {
  await seedStagingAccounts({ db, registry: buildRegistry(env), seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY), alerts: consoleAlerts, now: () => new Date() }, env, logins);
  console.log(`Ready: ${logins.member.email} (member, $1,000.00) and ${logins.admin.email} (admin). Passwords are the ones in the environment.`);
} finally {
  await close();
}
