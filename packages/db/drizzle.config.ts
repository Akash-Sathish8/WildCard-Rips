import { defineConfig } from 'drizzle-kit';

// SQLite (the API's local working copy and Cloudflare D1). The Postgres history is in pg-archive/.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/schema.ts',
  out: './migrations',
  strict: true,
});
