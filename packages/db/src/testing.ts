import postgres from 'postgres';
import { createDb, type DbHandle } from './index';
import { resetDatabase } from './migrate';

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost:5432/rip_test';

export { resetDatabase };

/** Every table except migration bookkeeping, in an order TRUNCATE ... CASCADE accepts. */
export async function truncateAll(url = TEST_DATABASE_URL): Promise<void> {
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const rows = await client<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
    if (rows.length === 0) return;
    const list = rows.map((r) => `"public"."${r.tablename}"`).join(', ');
    await client.unsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
  } finally {
    await client.end({ timeout: 5 });
  }
}

export function createTestDb(opts: { max?: number } = {}): DbHandle {
  return createDb(TEST_DATABASE_URL, opts);
}
