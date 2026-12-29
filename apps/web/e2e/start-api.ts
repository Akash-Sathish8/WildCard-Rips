/**
 * Playwright's first web server (see playwright.config.ts): a fresh database, then the API.
 *
 *   1. drop, recreate and migrate the run's Postgres database (DATABASE_URL in e2e/env.ts),
 *   2. seed the catalog, packs and the admin (`pnpm --filter @rip/api seed`),
 *   3. run the API (`pnpm --filter @rip/api start`) until Playwright stops it.
 *
 * Steps 1-2 run here, not in a globalSetup, because Playwright starts web servers before
 * globalSetup: the API must not come up on yesterday's database. Output goes to
 * test-results/e2e-api.log; failures are printed too.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resetTestDatabase } from '@rip/db/testing';
import { API_ENV, DATABASE_URL, OUT } from './env';

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const logPath = resolve(webDir, `test-results/${OUT}-api.log`);
mkdirSync(dirname(logPath), { recursive: true });
const log = createWriteStream(logPath);
const env = { ...process.env, ...API_ENV };

function step(title: string, cmd: string, args: string[]): void {
  log.write(`\n$ ${cmd} ${args.join(' ')}\n`);
  const res = spawnSync(cmd, args, { cwd: webDir, env, encoding: 'utf8' });
  log.write(res.stdout ?? '');
  log.write(res.stderr ?? '');
  if (res.status !== 0) {
    process.stderr.write(`[e2e] ${title} failed:\n${res.stdout ?? ''}${res.stderr ?? ''}${res.error ?? ''}\n`);
    process.exit(1);
  }
}

// 1. A fresh database.
const dbShown = DATABASE_URL.replace(/\/\/[^@/]*@/, '//');
log.write(`\n$ reset ${dbShown}\n`);
try {
  await resetTestDatabase(DATABASE_URL);
} catch (err) {
  process.stderr.write(`[e2e] resetting the database (${dbShown}) failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}

// 2. The catalog, packs and the admin.
step('seed', 'pnpm', ['--silent', '--filter', '@rip/api', 'seed']);

// 3. The API, in the foreground of this process.
log.write('\n$ pnpm --filter @rip/api start\n');
const api: ChildProcess = spawn('pnpm', ['--silent', '--filter', '@rip/api', 'start'], { cwd: webDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
api.stdout!.pipe(log, { end: false });
api.stderr!.pipe(log, { end: false });
api.on('exit', (code, signal) => {
  if (code) process.stderr.write(`[e2e] the API exited with ${code}; see ${logPath}\n`);
  log.end();
  process.exit(code ?? (signal ? 0 : 1));
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => api.kill(sig));
