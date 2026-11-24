/**
 * Open the API's database from the environment: a local SQLite file (development), or the working
 * copy of Cloudflare D1 (production; see @rip/db for how commits reach D1).
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { gatewayTransport, openLocal, openReplicated, type DbHandle } from '@rip/db';
import type { Env } from './env';

export async function openDatabase(env: Env, opts: { onFatal: (err: Error) => void; log?: (msg: string) => void }): Promise<DbHandle> {
  mkdirSync(dirname(env.DB_FILE), { recursive: true });
  if (env.DB_MODE === 'local') return openLocal({ file: env.DB_FILE, persist: true, onFatal: opts.onFatal });
  return openReplicated({
    file: env.DB_FILE,
    transport: gatewayTransport(env.D1_GATEWAY_URL, env.D1_GATEWAY_SECRET!),
    versionTs: env.DEPLOY_VERSION_TS,
    onFatal: opts.onFatal,
    log: opts.log,
  });
}
