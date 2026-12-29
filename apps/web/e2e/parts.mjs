/**
 * The whole e2e suite in independent parts, each on its own ports and database, a few at a time:
 *   node e2e/parts.mjs [part …]          e.g. node e2e/parts.mjs webkit-phone-2
 * Parts: every project in two halves, and `budget`, which measures the machine and so runs alone, last.
 * PARTS_AT_ONCE (2) and E2E_WORKERS (2) a part; PARTS_PORT (4500) is the first port.
 * Out: test-results/part-<part>.log, traces in test-results/part-<part>/, and a line a part here.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const HALVES = 2;
const PORT = Number(process.env.PARTS_PORT ?? 4500);
const parts = ['chromium-phone', 'chromium-desktop', 'webkit-phone', 'webkit-desktop']
  .flatMap((project) => Array.from({ length: HALVES }, (_, i) => ({ name: `${project}-${i + 1}`, args: [`--project=${project}`, `--shard=${i + 1}/${HALVES}`, '--grep-invert=budget\\.spec'] })))
  .concat({ name: 'budget', args: ['e2e/budget.spec.ts', '--project=chromium-phone'], alone: true })
  .map((p, i) => ({ ...p, i }));
const named = process.argv.slice(2);
const unknown = named.filter((n) => !parts.some((p) => p.name === n));
if (unknown.length) throw new Error(`No part ${unknown.join(', ')}: ${parts.map((p) => p.name).join(' ')}`);

mkdirSync(`${WEB}test-results`, { recursive: true });
const run = ({ name, args, i, alone }) =>
  new Promise((done) => {
    const from = Date.now();
    const log = `${WEB}test-results/part-${name}.log`;
    const out = createWriteStream(log);
    const env = {
      ...process.env,
      E2E_OUT: `part-${name}`,
      E2E_API_PORT: String(PORT + 2 * i),
      E2E_WEB_PORT: String(PORT + 2 * i + 1),
      E2E_DATABASE_URL: `postgres://localhost:55432/rip_test_part_${name.replaceAll('-', '_')}`,
      // The budgets were set without it.
      E2E_GPU: alone || process.platform !== 'darwin' ? '0' : '1',
      E2E_WORKERS: alone ? '1' : (process.env.E2E_WORKERS ?? '2'),
    };
    const child = spawn('pnpm', ['exec', 'playwright', 'test', ...args], { cwd: WEB, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    child.on('close', (code) =>
      out.end(() => {
        const counts = readFileSync(log, 'utf8').match(/^ {2}\d+ (passed|failed|flaky|skipped|did not run)/gm)?.map((l) => l.trim());
        console.log(`${name}: ${counts?.join(', ') ?? `ended with ${code}`} in ${((Date.now() - from) / 60_000).toFixed(1)} min`);
        done(code === 0);
      }),
    );
  });

const chosen = parts.filter((p) => !named.length || named.includes(p.name));
const queue = chosen.filter((p) => !p.alone);
const good = [];
await Promise.all(
  Array.from({ length: Number(process.env.PARTS_AT_ONCE ?? 2) }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) good.push(await run(p));
  }),
);
for (const p of chosen.filter((c) => c.alone)) good.push(await run(p));
process.exit(good.every(Boolean) ? 0 : 1);
