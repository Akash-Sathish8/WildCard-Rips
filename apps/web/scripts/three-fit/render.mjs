/**
 * Draws fitted items with the real 3D generators, headless, from a running dev server.
 *   node scripts/three-fit/render.mjs <out dir> [--url http://localhost:5390] [--verdict pass] [--list ids.txt] [--calibrate] [id …]
 * Writes <id>.png (front, for score.mjs --renders), side/<id>.webp and open/<id>.webp, and _faults.json for all of them.
 */
/* global window */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { OUT } from './lib/items.mjs';

const args = process.argv.slice(2);
const dir = args.shift();
const opt = (k, takes = true) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : takes ? args.splice(i, 2)[1] : !!args.splice(i, 1);
};
const [url, only, list, calibrate] = [opt('url') ?? 'http://localhost:5390', opt('verdict'), opt('list'), opt('calibrate', false)];
const all = JSON.parse(readFileSync(`${OUT}_scores.json`, 'utf8'));
const ids = args.length ? args : list ? readFileSync(list, 'utf8').split(/\s+/).filter(Boolean) : all.filter((s) => (only ? only.split(',').includes(s.verdict) : s.verdict !== 'photo')).map((s) => s.id);
const t = Date.now();
for (const d of ['side', 'open']) mkdirSync(`${dir}/${d}`, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
  page.on('pageerror', (e) => console.log('ERROR', e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ERR_|Failed to load|GPU stall|ReadPixels/.test(m.text()) && console.log(m.text().slice(0, 900)));
  await page.goto(`${url}/three-items/blank.html`);
  await page.evaluate(async () => {
    window.batch = await import('/src/art/three/generators/batch.ts');
  });
  return page;
};

const pages = await Promise.all(Array.from({ length: ids.length > 40 ? 2 : 1 }, open));
if (calibrate) console.log(JSON.stringify(await pages[0].evaluate(() => window.batch.calibrate())));
const out = [];
let next = 0;
await Promise.all(
  pages.map(async (page) => {
    while (next < ids.length) {
      const some = ids.slice(next, (next += 8));
      const got = await page.evaluate(async (some) => {
        const r = [];
        for (const id of some) r.push(await window.batch.render(id));
        return r;
      }, some);
      for (const { front, side, open: opened, ...rest } of got) {
        if (front) writeFileSync(`${dir}/${rest.id}.png`, Buffer.from(front, 'base64'));
        if (side) writeFileSync(`${dir}/side/${rest.id}.webp`, Buffer.from(side, 'base64'));
        if (opened) writeFileSync(`${dir}/open/${rest.id}.webp`, Buffer.from(opened, 'base64'));
        out.push(rest);
      }
    }
  }),
);
await browser.close();
writeFileSync(`${dir}/_faults.json`, `[\n${out.map((o) => JSON.stringify(o)).join(',\n')}\n]\n`);
const bad = out.filter((o) => o.faults.length);
console.log(`${out.filter((o) => !o.none).length} drawn, ${out.filter((o) => o.none).length} not built, ${bad.length} with faults, ${((Date.now() - t) / 1000).toFixed(1)} s`);
for (const b of bad.slice(0, 8)) console.log(b.id, b.faults.join('; '));
