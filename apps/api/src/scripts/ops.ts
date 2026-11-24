/**
 * Ops CLI: `pnpm --filter @rip/api ops <command> [args...]`. Commands are in src/ops/commands.ts
 * (run with no command to list them).
 *
 * Production (D1): set OPS_URL (https://api.ripwildcard.com) and OPS_SECRET. The command runs in
 * the API, the only process allowed to write the database; files named in the arguments are sent
 * along. OPS_ACTOR_EMAIL names the admin recorded in the audit log.
 * Development: with no OPS_URL the command runs here against DB_FILE (DB_MODE=local only).
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { consoleAlerts, parseSeedKey, type CoreContext } from '@rip/core';
import { openLocal } from '@rip/db';
import { loadEnv } from '../env';
import { buildRegistry } from '../registry';
import { makeOps } from '../ops/commands';

const [cmd, ...rest] = process.argv.slice(2);
const url = process.env.OPS_URL;

if (url) {
  const secret = process.env.OPS_SECRET;
  if (!secret) throw new Error('OPS_URL needs OPS_SECRET');
  const files: Record<string, string> = {};
  for (const a of rest) if (existsSync(a) && statSync(a).isFile()) files[a] = readFileSync(a, 'utf8');
  const res = await fetch(`${url.replace(/\/$/, '')}/ops/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-ops-secret': secret },
    body: JSON.stringify({ command: cmd ?? '', args: rest, files, actor: process.env.OPS_ACTOR_EMAIL }),
  });
  if (res.status === 404) throw new Error(`${url} has no ops route (OPS_SECRET wrong, or not set on the API)`);
  const body = (await res.json()) as { ok: boolean; output: string; error?: string };
  if (body.output) console.log(body.output);
  if (!body.ok) {
    console.error(body.error ?? `HTTP ${res.status}`);
    process.exitCode = 1;
  }
} else {
  const env = loadEnv();
  if (env.DB_MODE !== 'local') throw new Error('DB_MODE=d1: run ops through the API (set OPS_URL and OPS_SECRET); opening D1 from here would stop the API');
  const { db, close } = openLocal({ file: env.DB_FILE, persist: true });
  const ctx: CoreContext = { db, registry: buildRegistry(env), seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY), alerts: consoleAlerts, now: () => new Date() };
  const commands = makeOps(env, ctx, { out: console.log, err: console.error });
  try {
    const run = cmd ? commands[cmd] : undefined;
    if (!run) {
      console.log(`Commands: ${Object.keys(commands).join(', ')}`);
      process.exitCode = cmd ? 1 : 0;
    } else {
      await run(rest);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await close();
  }
}
