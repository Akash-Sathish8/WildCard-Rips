/**
 * Test databases: one Postgres database per test run (TEST_DATABASE_URL, default a local
 * `rip_test` database), created fresh by `resetTestDatabase` (vitest global setup) and emptied by
 * `truncateAll` between tests, as before.
 */
import postgres from 'postgres';
import { migrate, openDb, type DbHandle } from './index';
import type { Runtime } from './runtime';

export function testDatabaseUrl(name = process.env.RIP_TEST_DB ?? 'rip_test'): string {
  const url = process.env.TEST_DATABASE_URL ?? `postgres://localhost:5432/${name}`;
  testDatabaseName(url);
  return url;
}

/** The database a URL opens, if it is a test one. No parameters: the driver takes `?database=` over the path. */
function testDatabaseName(url: string): string {
  const u = new URL(url);
  const name = u.pathname.slice(1);
  if (!/^rip_test[a-z0-9_]*$/.test(name)) throw new Error(`refusing to use ${name}: test databases are named rip_test*`);
  if (name.length > 63) throw new Error(`refusing to use ${name}: Postgres cuts names at 63 characters, so it would open another one`);
  if (u.search) throw new Error(`refusing to use ${name}: a test database URL takes no parameters`);
  return name;
}

/** Drop and recreate the test database, then migrate it. Call once per run (global setup). */
export async function resetTestDatabase(url = testDatabaseUrl()): Promise<void> {
  const u = new URL(url);
  const name = testDatabaseName(url);
  // The same address with another database, so the driver fills in anything left out the same way for both.
  u.pathname = '/postgres';
  const admin = postgres(u.href, { onnotice: () => {} });
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end({ timeout: 5 });
  }
  const h = openDb({ url, max: 2 });
  try {
    await migrate(h.runtime);
  } finally {
    await h.close();
  }
}

const live = new Set<Runtime>();

export function createTestDb(opts: { busyTimeoutMs?: number; max?: number } = {}): DbHandle {
  const h = openDb({ url: testDatabaseUrl(), max: opts.max ?? 10, busyTimeoutMs: opts.busyTimeoutMs ?? 30_000 });
  live.add(h.runtime);
  return {
    ...h,
    close: async () => {
      live.delete(h.runtime);
      await h.close();
    },
  };
}

/** Empty every table (system accounts included, as before; TRUNCATE skips the append-only triggers). */
export async function truncateAll(): Promise<void> {
  const h = live.values().next().value ?? null;
  const sql = h ? h.sql : postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    const tables = await sql<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_migrations'`;
    if (tables.length) await sql.unsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  } finally {
    if (!h) await sql.end({ timeout: 5 });
  }
}
