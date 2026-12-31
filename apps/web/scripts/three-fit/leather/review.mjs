/**
 * Photo beside model (front, three-quarter, back, and pulled or opened), as sheets to look at.
 *   node --experimental-strip-types scripts/three-fit/leather/review.mjs <photo dir> <out.png> [--front] <id …>
 */
/* global window, document */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const WEB = fileURLToPath(new URL('../../../', import.meta.url));
const args = process.argv.slice(2);
const front = args.includes('--front');
const [dir, out, ...ids] = args.filter((a) => a !== '--front');
const server = await createServer({ root: WEB, logLevel: 'error', cacheDir: 'node_modules/.vite-leather', server: { port: 5391, strictPort: false, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
page.on('pageerror', (e) => console.log('ERROR', e.message));
await page.goto(`${server.resolvedUrls.local[0]}three-items/blank.html`);
await page.evaluate(async () => {
  const { Stage } = await import('/src/art/three/stage.ts');
  const { makerOf } = await import('/src/art/three/generators/catalog.ts');
  const canvas = Object.assign(document.createElement('canvas'), { style: 'position:fixed;left:0;top:0;width:640px;height:640px' });
  document.body.append(canvas);
  const stage = new Stage(canvas, true, () => {}, () => {}, { opened: true });
  window.views = async (id, list) => {
    const make = await makerOf(await (await fetch(`/three-items/${id}.json`)).json());
    if (!make) throw new Error('no generator');
    stage.show(make);
    await stage.item.ready;
    const pics = [];
    const { shape } = stage;
    const seen = stage.item.view ?? { yaw: 0, pitch: 0 };
    for (const [i, [turn, tilt, act]] of list.entries()) {
      const [yaw, pitch] = i ? [turn, tilt] : [seen.yaw, seen.pitch];
      stage.face(yaw, pitch);
      const flat = !i;
      Object.assign(canvas.style, flat ? { width: `${640 * Math.min(1, shape)}px`, height: `${640 / Math.max(1, shape)}px` } : { width: '640px', height: '640px' });
      stage.standIn(flat ? { x: 0, y: 0, w: 1, h: 1 } : shape > 1 ? { x: 0.07, y: 0.5 - 0.43 / shape, w: 0.86, h: 0.86 / shape } : { x: 0.5 - 0.43 * shape, y: 0.07, w: 0.86 * shape, h: 0.86 });
      if (act) for (const a of stage.item.actions()) stage.item.act(a.id, true);
      stage.item.sync();
      stage.draw();
      pics.push(canvas.toDataURL('image/png'));
    }
    return pics;
  };
});
const rows = [];
for (const id of ids) {
  const p = `data:image/webp;base64,${readFileSync(`${dir}/${id}.webp`).toString('base64')}`;
  try {
    rows.push([id, p, ...(await page.evaluate(([id, l]) => window.views(id, l), [id, front ? [[0, 0]] : [[0, 0], [-0.75, 0.3], [2.5, 0.25], [0.35, 0.5, true]]]))]);
  } catch (e) { console.log('FAULT', id, e.message.slice(0, 400)); }
}
const n = front ? 330 : 380;
await page.setViewportSize({ width: front ? 1980 : 1900, height: 600 });
await page.setContent(`<body style="margin:0;background:#d8d8d8;font:11px sans-serif;width:${front ? 1980 : 1900}px">${rows.map(([id, ...p]) => `<div style="display:inline-block;margin:0"><div>${id}</div>${p.map((s) => `<img src="${s}" style="width:${front ? n / 2 * 2 : n}px;height:${front ? 290 : 330}px;object-fit:contain">`).join('')}</div>`).join('')}`);
await page.waitForTimeout(300);
await page.locator('body').screenshot({ path: out });
await browser.close();
await server.close();
