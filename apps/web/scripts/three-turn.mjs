/**
 * Builds every 3D item as the site does and turns it: seen from the front, both sides and the back, is something
 * there each time, and is it a thing and not a flat picture? Fails with the names of those that aren't.
 * Starts its own dev server. Needs a graphics chip (headless Chrome) and the items' files (three:assets).
 *   pnpm --filter @rip/web three:turn [id …]
 */
/* global window, document, OffscreenCanvas */
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { comesBoxed, passedItems } from './three-items.mjs';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const PAGES = Number(process.env.TURN_PAGES ?? 8);
/** One page can't draw them all: its graphics run out (three-stills.mjs). */
const PER_PAGE = 150;
/** Of the view's area, and of the front's width: less is nothing there, or a sheet of paper. */
const LEAST_SEEN = 0.002;
const LEAST_DEEP = 0.01;

const named = process.argv.slice(2);
const todo = passedItems().map((i) => i.id).filter((id) => !named.length || named.includes(id)).flatMap((id) => [{ id, boxed: false }, ...(comesBoxed(id) ? [{ id, boxed: true }] : [])]);
if (!todo.length) throw new Error(`No 3D item is called ${named.join(', ')}`);
const total = todo.length;
const started = Date.now();
const server = await createServer({ root: WEB, logLevel: 'error', cacheDir: 'node_modules/.vite-stills', server: { port: Number(process.env.STILLS_PORT ?? 5294), strictPort: false, hmr: false, watch: null } });
await server.listen();
const url = server.resolvedUrls.local[0];
const faults = [];
const seen = [];

async function worker() {
  const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  let page;
  let errors = [];
  const fresh = async () => {
    await page?.close();
    page = await browser.newPage({ viewport: { width: 400, height: 400 } });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
    await page.goto(`${url}three-items/blank.html`);
    await page.evaluate(async () => {
      const { Stage } = await import('/src/art/three/stage.ts');
      const { makerOf } = await import('/src/art/three/generators/catalog.ts');
      const canvas = Object.assign(document.createElement('canvas'), { style: 'position:fixed;left:0;top:0;width:256px;height:256px' });
      document.body.append(canvas);
      const stage = new Stage(canvas, true, () => {}, () => {}, { opened: true });
      const g = new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true });
      window.turn = async (id, boxed) => {
        const make = await makerOf(await (await fetch(`/three-items/${id}.json`)).json());
        if (!make) return { fault: 'nothing builds it' };
        stage.opened = !boxed;
        stage.show(make);
        await stage.item.ready;
        const { yaw, pitch } = stage;
        const views = [0, 1, 2, 3].map((quarter) => {
          stage.face(yaw + (quarter * Math.PI) / 2, pitch);
          // Moves the camera there now, not in the next frame. Room around it: from the side it can be wider.
          stage.standIn({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
          stage.draw();
          g.clearRect(0, 0, 256, 256);
          g.drawImage(canvas, 0, 0, 256, 256);
          const { data } = g.getImageData(0, 0, 256, 256);
          let [n, left, right] = [0, 256, -1];
          for (let i = 3; i < data.length; i += 4) {
            if (data[i] < 24) continue;
            const x = ((i - 3) / 4) % 256;
            n++;
            left = Math.min(left, x);
            right = Math.max(right, x);
          }
          return { area: n / 65536, width: Math.max(0, right - left + 1) / 256 };
        });
        return stage.renderer.getContext().isContextLost() ? { fault: 'the page lost its graphics' } : { views };
      };
    });
  };
  const look = async ({ id, boxed }) => {
    errors = [];
    const got = await page.evaluate(([id, boxed]) => window.turn(id, boxed).catch((e) => ({ fault: String(e?.stack ?? e).slice(0, 300) })), [id, boxed]);
    if (got.fault || errors.length) return { fault: got.fault ?? errors.join('; ') };
    const [front, a, back, b] = got.views;
    const blank = ['the front', 'one side', 'the back', 'the other side'].filter((_, i) => [front, a, back, b][i].area < LEAST_SEEN);
    const deep = Math.max(a.width, b.width) / front.width;
    if (blank.length) return { deep, fault: `nothing to see from ${blank.join(', ')}` };
    return deep < LEAST_DEEP ? { deep, fault: 'flat: no depth from the side' } : { deep };
  };
  await fresh();
  for (let n = 1, job; (job = todo.shift()); n++) {
    if (n % PER_PAGE === 0) await fresh();
    let got = await look(job);
    // Once more on a new page: graphics that ran out aren't the item's fault.
    if (got.fault) {
      await fresh();
      got = await look(job);
    }
    seen.push({ ...job, ...got });
    if (got.fault) faults.push(`${job.id}${job.boxed ? ' (in its box)' : ''}: ${got.fault}`);
  }
  await browser.close();
}
await Promise.all(Array.from({ length: PAGES }, worker));
await server.close();
if (process.env.TURN_ALL) for (const s of seen.sort((a, b) => a.deep - b.deep)) console.log(s.deep?.toFixed(3), s.id, s.boxed ? 'boxed' : '');
for (const f of faults) console.log('FAULT', f);
console.log(`${total - faults.length} of ${total} models built and turned in ${((Date.now() - started) / 1000).toFixed(0)} s.`);
process.exit(faults.length ? 1 : 0);
