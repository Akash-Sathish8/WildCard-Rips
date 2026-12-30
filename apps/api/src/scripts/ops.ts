/**
 * Ops CLI: `pnpm --filter @rip/api ops <command> [args...]`. Commands are in src/ops/commands.ts
 * (run with no command to list them).
 *
 * Production: set OPS_URL (https://api.ripwildcard.com) and OPS_SECRET. The command runs in the
 * API; files named in the arguments are sent along. The audit log names the admin the API's own
 * OPS_ACTOR_EMAIL is set to (default admin@rip.local): the secret is shared, so the caller doesn't
 * choose, and the API refuses a request that names anyone else.
 * Development: with no OPS_URL the command runs here against DATABASE_URL, as OPS_ACTOR_EMAIL.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { consoleAlerts, parseSeedKey, type CoreContext } from '@rip/core';
import { openDatabase } from '../database';
import { loadEnv } from '../env';
import { buildRegistry } from '../registry';
import { saveFactIds } from '../ops/catalog-facts';
import { makeOps, OPS_FILE_SLOTS, resolveOpsFileArgs } from '../ops/commands';

const [cmd, ...rest] = process.argv.slice(2);
const url = process.env.OPS_URL;

if (url) {
  const secret = process.env.OPS_SECRET;
  if (!secret) throw new Error('OPS_URL needs OPS_SECRET');
  const run = async (args: string[], files: Record<string, string>) => {
    const res = await fetch(`${url.replace(/\/$/, '')}/ops/run`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-ops-secret': secret },
      body: JSON.stringify({ command: cmd ?? '', args, files }),
    });
    if (res.status === 404) throw new Error(`${url} has no ops route (OPS_SECRET wrong, or not set on the API)`);
    const body = (await res.json()) as { ok: boolean; output: string; error?: string };
    return { ...body, error: body.error ?? `HTTP ${res.status}` };
  };
  if (cmd === 'catalog:facts' && !rest.length) {
    const plan = await run(['--dry-run', '--ids'], {});
    if (!plan.ok) throw new Error(plan.error);
    rest.push('--apply', await saveFactIds(plan.output, console.log));
  }
  const files: Record<string, string> = {};
  if (cmd && OPS_FILE_SLOTS[cmd]) {
    for (const slot of resolveOpsFileArgs(cmd, rest)) {
      if (!existsSync(slot.name) || !statSync(slot.name).isFile()) {
        throw new Error(`File not found: ${slot.name}`);
      }
      files[slot.name] = readFileSync(slot.name, 'utf8');
    }
  }
  const body = await run(rest, files);
  if (body.output) console.log(body.output);
  if (!body.ok) {
    console.error(body.error);
    process.exitCode = 1;
  }
} else {
  const env = loadEnv();
  const { db, close } = await openDatabase(env);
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
