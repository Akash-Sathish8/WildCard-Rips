/**
 * Container entrypoint: apply pending migrations (under an advisory lock), then start the API.
 * Run as `node --import tsx apps/api/src/main.ts` so node is PID 1 and gets SIGTERM directly
 * (server.ts closes the server and the pool on it).
 */
import { runMigrations } from '@rip/db/migrate';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
await runMigrations(url);
await import('./server');
