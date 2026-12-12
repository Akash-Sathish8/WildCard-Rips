import { defineConfig } from 'drizzle-kit';

// Postgres (the API's database). The SQLite/D1 history (2026-11-24 to 12-11) is in sqlite-archive/,
// the earlier Postgres history in pg-archive/.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './migrations',
  strict: true,
});
