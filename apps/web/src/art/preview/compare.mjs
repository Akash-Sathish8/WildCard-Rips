/* global document -- used inside page.evaluate (runs in the browser) */
// Art parity: screenshot the art preview (index.html?state=…) in WebKit at the iPhone's size
// and scale, crop the region the art occupies, and diff it against the same crop of the iOS
// reference (pixelmatch, same settings as parity/diff.ts).
//
//   node src/art/preview/compare.mjs [case ...]       (from apps/web; dev server on :5181)
//
// Writes ios-/web-/diff-<case>-<theme>.png to $ART_OUT (default: the system temp dir/art-parity).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webkit } from '@playwright/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const WEB = process.env.PARITY_WEB ?? 'http://localhost:5181';
const OUT = process.env.ART_OUT ?? join(tmpdir(), 'art-parity');
const IOS = new URL('../../../parity/out/ios/', import.meta.url);
const S = 3;

/** Box outline (PackArt) in unit coordinates, to count only pixels on the box. */
const BOX = [
  [0, 0.068],
  [0.105, 0],
  [1, 0],
  [1, 0.932],
  [0.895, 1],
  [0, 1],
];

// id: iOS reference, preview query, region [x, y, w, h] in points, optional mask polygon (unit coords in the region).
const mock = JSON.parse(readFileSync(new URL('./mock-items.json', import.meta.url), 'utf8'));

const CASES = {
  pack: { ios: 'pack', query: 'state=pack&sheen=still', rect: [18, 118, 366, 332] },
  'pack-box': { ios: 'pack', query: 'state=pack&sheen=still', rect: [93, 149, 216, 270], mask: BOX },
  // The shelf's middle box sweeps its light every few seconds, and the iOS capture lands at
  // some point of it: try the sweep along its path and keep the best match.
  packs: { ios: 'packs', query: 'state=packs&norotate', rect: [92.46, 230, 217.08, 271.35], mask: BOX, sweep: [1400, 2700, 10] },
  'packs-her': { ios: 'packs-her', query: 'state=packs-her&norotate', rect: [92.46, 230, 217.08, 271.35], mask: BOX, sweep: [1400, 2700, 10] },
  card: { ios: 'collection-item', query: 'state=card', rect: [101, 156, 200, 294.1] },
  // Drawn bottles (no photo): the mock-API captures (parity/states-art.ts). Each theme shows a
  // different bottle; the card's top is per capture (mock-items.json).
  ...Object.fromEntries(
    [7, 8, 9].map((n) => [`drawn-${n}`, { ios: `art-drawn-${n}`, query: `state=card&mock=art-drawn-${n}`, rect: (theme) => [101, mock[`art-drawn-${n}-${theme}`]?.top ?? 156, 200, 294.1] }]),
  ),
  ...JSON.parse(process.env.ART_CASES ?? '{}'),
};

const inside = (poly, x, y) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

const range = (a, b, step) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);

/** Share of pixels pixelmatch marks as different (painted red), counted inside the mask. */
function compare(a, b, mask) {
  const diff = new PNG({ width: a.width, height: a.height });
  pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1, includeAA: false, alpha: 0.25 });
  let n = 0;
  let total = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (mask && !inside(mask, (x + 0.5) / a.width, (y + 0.5) / a.height)) continue;
      total++;
      const i = (y * a.width + x) * 4;
      if (diff.data[i] === 255 && diff.data[i + 1] === 0 && diff.data[i + 2] === 0) n++;
    }
  }
  return { ratio: n / total, diff };
}

function crop(img, [x, y, w, h]) {
  const [X, Y, W, H] = [x, y, w, h].map((v) => Math.round(v * S));
  const out = new PNG({ width: W, height: H });
  PNG.bitblt(img, out, X, Y, W, H, 0, 0);
  return out;
}

mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const browser = await webkit.launch();
for (const theme of ['light', 'dark']) {
  const context = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: S, isMobile: true, hasTouch: true, colorScheme: theme });
  for (const [id, c] of Object.entries(CASES)) {
    if (only.length && !only.some((o) => id === o || id.startsWith(`${o}-`))) continue;
    const page = await context.newPage();
    await page.goto(`${WEB}/src/art/preview/index.html?${c.query}`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(c.settle ?? 1200);
    const ios = PNG.sync.read(readFileSync(new URL(`${c.ios}-${theme}.png`, IOS)));
    const rect = typeof c.rect === 'function' ? c.rect(theme) : c.rect;
    const a = crop(ios, rect);
    const times = c.sweep ? range(...c.sweep) : [null];
    let best = null;
    for (const t of times) {
      if (t !== null) {
        await page.evaluate((ms) => document.getAnimations().forEach((an) => ((an.currentTime = ms), an.pause())), t);
        await page.waitForTimeout(50);
      }
      // Another part's build error can pop Vite's overlay on every open page: not ours, drop it.
      await page.evaluate(() => document.querySelectorAll('vite-error-overlay').forEach((e) => e.remove()));
      const web = PNG.sync.read(await page.screenshot({ animations: t === null ? 'disabled' : 'allow' }));
      const b = crop(web, rect);
      const r = compare(a, b, c.mask);
      if (!best || r.ratio < best.ratio) best = { ...r, b, t };
    }
    await page.close();
    for (const [k, img] of [['ios', a], ['web', best.b], ['diff', best.diff]]) writeFileSync(join(OUT, `${k}-${id}-${theme}.png`), PNG.sync.write(img));
    console.log(`${id.padEnd(12)} ${theme.padEnd(5)} ${(best.ratio * 100).toFixed(2)}%${best.t !== null ? `  (sweep at ${best.t} ms)` : ''}`);
  }
  await context.close();
}
await browser.close();
console.log(`crops in ${OUT}`);
