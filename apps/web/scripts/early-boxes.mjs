/**
 * Draws the first three packs of the live shelf as small pictures for index.html to carry (vite.config.ts
 * earlyBoxes), so that a visitor sees them with the page's first words instead of after the app. A deploy
 * does this just before it builds (tools/deploy/web.sh). No price and no odds: those only ever come live.
 * If the shelf changes before the next deploy, the page notices (app/earlyBox.ts) and draws the new one.
 *   pnpm --filter @rip/web early-boxes [--api <url>] [--out <file>] [--no-photos: where the stills aren't drawn (CI)]
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const arg = (name, or) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : or);
const api = arg('--api', 'https://api.ripwildcard.com');
const out = arg('--out', `${WEB}early-boxes.json`);
/** Pixels across: the first is what everyone looks at; the next two are smaller, dimmer and up for a second. */
const WIDTHS = [520, 250, 200];
const QUALITY = 0.75;
/** All of them, as they are in the page. More than this and they hold up what they are there to speed up. */
const MAX_KB = 48;

const res = await fetch(`${api}/packs`, { headers: { 'x-dev-region': 'US-NC' }, signal: AbortSignal.timeout(30_000) });
if (!res.ok) throw new Error(`${api}/packs: HTTP ${res.status}`);
const catalog = await res.json();

const server = await createServer({ root: WEB, logLevel: 'error', cacheDir: 'node_modules/.vite-early-boxes', server: { port: 5297, strictPort: false, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`${server.resolvedUrls.local[0]}three-items/blank.html`);
  // The box's type (design/tokens.css) and its drawing.
  await page.evaluate(() => import('/src/design/tokens.css'));
  const boxes = await page.evaluate(async ([catalog, widths, quality, photos]) => (await import('/src/app/bakeBoxes.ts')).bake(catalog, widths, quality, photos), [catalog, WIDTHS, QUALITY, !process.argv.includes('--no-photos')]);
  if (!boxes.length || boxes.some((b) => !b.image.startsWith('data:image/webp;base64,'))) throw new Error('no boxes were drawn');
  const kb = boxes.reduce((n, b) => n + b.image.length, 0) / 1024;
  if (kb > MAX_KB) throw new Error(`the boxes came to ${kb.toFixed(1)} KB, over ${MAX_KB}`);
  writeFileSync(out, JSON.stringify(boxes));
  console.log(`Drawn into the page: ${boxes.map((b) => `${b.name} (${(b.image.length / 1024).toFixed(1)} KB)`).join(', ')}`);
} finally {
  await browser.close();
  await server.close();
}
