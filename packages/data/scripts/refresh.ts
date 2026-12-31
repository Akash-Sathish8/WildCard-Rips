/**
 * The dashboard's database as a local file, to look at with `pnpm --filter @rip/data-app dev`:
 *
 *   pnpm --filter @rip/data refresh -- --sample         made-up data
 *   pnpm --filter @rip/data refresh -- --live           the real numbers, read-only (DATA_PG_URL and
 *                                                       PLAYER_KEY_SECRET in the environment)
 *   --out <file>   default .data/serving.sqlite
 *   --at <time>    for --sample: the moment it is "now"
 *
 * Production doesn't use this: the data Worker refreshes itself (apps/data/worker/index.ts).
 */
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { openServing } from '../src/local';
import { atOneMoment } from '../src/pg';
import { status } from '../src/queries';
import { refresh } from '../src/refresh';
import { sample, sampleVisits } from '../src/sample';
import { exportAll } from '../src/source';

const args = process.argv.slice(2);
const value = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const live = args.includes('--live');
if (live === args.includes('--sample')) throw new Error('Pass --sample or --live');
const out = resolve(value('--out') ?? '.data/serving.sqlite');
const now = value('--at') ? Date.parse(value('--at')!) : Date.now();

mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });
const db = openServing(out);
const read = async () => {
  if (!live) return sample({ now });
  const { DATA_PG_URL: url, PLAYER_KEY_SECRET: secret } = process.env;
  if (!url || !secret) throw new Error('--live needs DATA_PG_URL and PLAYER_KEY_SECRET');
  return atOneMoment(url, (source) => exportAll(source, secret));
};
await refresh(db, read, { now: () => now, source: live ? 'live' : 'sample' });
if (!live) await db.batch(sampleVisits(now));
for (const c of (await status(db))!.checks) process.stdout.write(`${c.ok ? 'ok  ' : 'BAD '} ${c.about}: ${c.detail}\n`);
process.stdout.write(`${out}\n`);
db.close();
