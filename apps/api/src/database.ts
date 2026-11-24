/**
 * Open the API's database from the environment: a local SQLite file (development), or the working
 * copy of Cloudflare D1 (production; see @rip/db for how commits reach D1).
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { gatewayTransport, openLocal, openReplicated, verifyAgainstD1, type DbHandle, type VerifyReport } from '@rip/db';
import type { Env } from './env';

/** Compare the local copy with D1 (null when there is no D1: DB_MODE=local). */
export let verifyDatabase: (() => Promise<VerifyReport>) | null = null;

export async function openDatabase(env: Env, opts: { onFatal: (err: Error) => void; log?: (msg: string) => void }): Promise<DbHandle> {
  mkdirSync(dirname(env.DB_FILE), { recursive: true });
  if (env.DB_MODE === 'local') return openLocal({ file: env.DB_FILE, persist: true, onFatal: opts.onFatal });
  const h = await openReplicated({
    file: env.DB_FILE,
    transport: gatewayTransport(env.D1_GATEWAY_URL, env.D1_GATEWAY_SECRET!),
    versionTs: env.DEPLOY_VERSION_TS,
    onFatal: opts.onFatal,
    log: opts.log,
  });
  verifyDatabase = () => verifyAgainstD1(h.runtime, h.replicator.transport);
  return h;
}
