import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

export const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

/** Any fixed number: the session-level advisory lock every migrator takes first. */
const MIGRATION_LOCK = 724_517_330;

/**
 * Apply pending migrations. Holds a Postgres advisory lock while it runs, so two API instances
 * booting at once (or a deploy overlapping a restart) migrate one after the other instead of racing.
 */
export async function runMigrations(url: string): Promise<void> {
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await client`select pg_advisory_lock(${MIGRATION_LOCK})`;
    try {
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_DIR });
    } finally {
      await client`select pg_advisory_unlock(${MIGRATION_LOCK})`;
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}

/** Drop everything and re-apply all migrations. Refuses to touch non-test databases. */
export async function resetDatabase(url: string): Promise<void> {
  const dbName = new URL(url).pathname.slice(1);
  if (!/test/.test(dbName)) {
    throw new Error(`resetDatabase refuses to run against "${dbName}" (name must contain "test")`);
  }
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await client.unsafe('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  } finally {
    await client.end({ timeout: 5 });
  }
  await runMigrations(url);
}
