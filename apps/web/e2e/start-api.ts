/**
 * Playwright's first web server (see playwright.config.ts): a fresh database, then the API.
 *
 *   1. create the e2e database if it's missing,
 *   2. reset it with the migration tooling (`pnpm --filter @rip/db migrate:test`: drop everything,
 *      re-apply every migration; refuses names without "test"),
 *   3. seed the catalog, packs and the admin (`pnpm --filter @rip/api seed`),
 *   4. run the API (`pnpm --filter @rip/api start`) until Playwright stops it.
 *
 * Steps 1-3 run here, not in a globalSetup, because Playwright starts web servers before
 * globalSetup: the API must not come up on yesterday's database. Output goes to
 * test-results/e2e-api.log; failures are printed too.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_ENV, DATABASE_URL } from './env';

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const logPath = resolve(webDir, 'test-results/e2e-api.log');
mkdirSync(dirname(logPath), { recursive: true });
const log = createWriteStream(logPath);
const env = { ...process.env, ...API_ENV, TEST_DATABASE_URL: DATABASE_URL };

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

// 1. The database (psql with the URL of the server's maintenance database).
const dbName = new URL(DATABASE_URL).pathname.slice(1);
const admin = new URL(DATABASE_URL);
admin.pathname = '/postgres';
const exists = spawnSync('psql', [admin.toString(), '-Atc', `select 1 from pg_database where datname = '${dbName}'`], { encoding: 'utf8' });
if (exists.status !== 0) {
  process.stderr.write(`[e2e] can't reach Postgres at ${admin.host}: ${exists.stderr}\n`);
  process.exit(1);
}
if (exists.stdout.trim() !== '1') step(`createdb ${dbName}`, 'psql', [admin.toString(), '-c', `create database "${dbName}"`]);

// 2-3. Reset and seed.
step('migrate:test', 'pnpm', ['--silent', '--filter', '@rip/db', 'migrate:test']);
step('seed', 'pnpm', ['--silent', '--filter', '@rip/api', 'seed']);

// 4. The API, in the foreground of this process.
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
