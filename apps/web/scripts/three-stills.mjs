/**
 * Draws the still of every 3D item that passed (three-items*\/_passes.json): what the app shows of an
 * item wherever it isn't live. Starts its own dev server. Needs a graphics chip (headless Chrome).
 *   pnpm --filter @rip/web three:stills [--all] [id …]
 * Only what changed is drawn again: a new or edited item, or everything after a change to src/art/three.
 * Out: three-stills/<id>.webp, <id>.s.webp (lists), <id>.b.webp (a LEGO set in its box) and _index.json (id → a hash of the picture). Not in git.
 */
/* global window */
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { comesBoxed, itemFile, ownFiles, passedItems } from './three-items.mjs';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const OUT = `${WEB}three-stills/`;
/** The longer side, pixels: large, and small for lists. */
const SIZES = [640, 160];
const args = process.argv.slice(2);
const all = args.includes('--all');
const named = args.includes('--joker')
  ? JSON.parse(readFileSync(WEB + 'src/features/three/joker.json', 'utf8')).flatMap(group => group.items.map(({ id }) => id))
  : args.includes('--gaming')
    ? JSON.parse(readFileSync(WEB + 'three-items-gaming/_passes.json', 'utf8')).map(({ id }) => id)
    : args.filter((a) => !a.startsWith('--'));

const hash = (...parts) => {
  const h = createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest('base64url').replace(/[-_]/g, '').slice(0, 6);
};
const code = hash(JSON.stringify(SIZES), ...globSync('src/art/three/**/*.ts', { cwd: WEB }).filter((f) => !/\.test\.ts$|batch\.ts$/.test(f)).sort().map((f) => readFileSync(WEB + f)));
const passed = passedItems();
mkdirSync(OUT, { recursive: true });
const before = existsSync(`${OUT}_index.json`) ? JSON.parse(readFileSync(`${OUT}_index.json`, 'utf8')) : {};
const source = (id) => hash(code, readFileSync(itemFile(`${id}.json`)), ...ownFiles(id).map((f) => (itemFile(f) ? readFileSync(itemFile(f)) : f)));
const files = (id, box) => ['', '.s', ...(box ? ['.b'] : [])].map((s) => `${OUT}${id}${s}.webp`);
const index = {};
/** Drawn before, and another picture now. */
const changed = [];
const todo = [];
for (const { id } of passed) {
  const from = source(id);
  const kept = before[id];
  if (kept && kept.bytes.every((n) => n > 0) && files(id, kept.box).every((f) => existsSync(f))) index[id] = kept;
  if (all || named.includes(id) || (!named.length && !(index[id]?.from === from))) todo.push({ id, from });
}
for (const id of Object.keys(before)) if (!passed.some((p) => p.id === id)) for (const f of files(id, true)) rmSync(f, { force: true });

const t = Date.now();
const faults = [];
if (todo.length) {
  const server = await createServer({ root: WEB, logLevel: 'error', cacheDir: 'node_modules/.vite-stills', server: { port: Number(process.env.STILLS_PORT ?? 5293), strictPort: false, hmr: false, watch: null } });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  // One page can't draw them all: after some 700 it hands back empty pictures. So a new one now and then.
  let page, drawn = 0;
  const fresh = async () => {
    await page?.close();
    page = await browser.newPage({ viewport: { width: 1400, height: 1400 } });
    page.on('pageerror', (e) => console.log('ERROR', e.message));
    await page.goto(`${url}three-items/blank.html`);
    await page.evaluate(async () => {
      window.stills = await import('/src/art/three/generators/stills.ts');
    });
  };
  for (const { id, from } of todo) {
    if (drawn++ % 200 === 0) await fresh();
    const box = comesBoxed(id);
    const draw = (sizes, boxed) => page.evaluate(([id, sizes, boxed]) => window.stills.still(id, sizes, boxed), [id, sizes, boxed]);
    const both = async () => [await draw(SIZES, false), ...(box ? [await draw(SIZES.slice(0, 1), true)] : [])];
    let got = await both();
    if (got.some((g) => g.fault)) {
      await fresh();
      got = await both();
    }
    const fault = got.find((g) => g.fault);
    if (fault) {
      faults.push(`${id}: ${fault.fault}`);
      continue;
    }
    const bytes = got.flatMap((g) => g.pictures).map((p) => Buffer.from(p, 'base64'));
    files(id, box).forEach((f, i) => writeFileSync(f, bytes[i]));
    if (before[id] && before[id].hash !== hash(...bytes)) changed.push(id);
    index[id] = { hash: hash(...bytes), from, ...(box && { box }), bytes: bytes.map((b) => b.length) };
  }
  await browser.close();
  await server.close();
}
writeFileSync(`${OUT}_index.json`, `${JSON.stringify(index, null, 1)}\n`);
const kb = (i) => Math.round(Object.values(index).reduce((sum, e) => sum + e.bytes[i], 0) / 1024);
console.log(`${todo.length - faults.length} drawn in ${((Date.now() - t) / 1000).toFixed(1)} s; ${Object.keys(index).length} of ${passed.length} stills, ${kb(0)} KB large, ${kb(1)} KB small`);
if (changed.length) console.log(`${changed.length} look different than before: ${changed.join(' ')}`);
for (const f of faults) console.log('FAULT', f);
process.exit(faults.length ? 1 : 0);
