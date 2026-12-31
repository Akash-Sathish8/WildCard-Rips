/**
 * Draws makeup items beside their photos, to look at: photo, as first seen, small, three-quarter, side, back, from above.
 *   node scripts/three-fit/makeup/sheet.mjs <folder with photos/> <out.png> [--front] [--cols n] <id or number …>
 * --front: only photo, large and small (24 to a sheet). A number is the place in todo-makeup.json.
 */
/* global window, document */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const WEB = fileURLToPath(new URL('../../..', import.meta.url));
const args = process.argv.slice(2);
const flag = (k) => { const i = args.indexOf(k); return i >= 0 && !!args.splice(i, 1); };
const front = flag('--front');
const at = args.indexOf('--cols');
const cols = at >= 0 ? Number(args.splice(at, 2)[1]) : front ? 6 : 1;
const [src, out, ...names] = args;
const todo = JSON.parse(readFileSync(`${src}/todo-makeup.json`, 'utf8'));
const items = names.map((n) => (/^\d+$/.test(n) ? [Number(n), todo[n].id] : [todo.findIndex((t) => t.id === n), n]));
const server = await createServer({ root: WEB, logLevel: 'error', cacheDir: 'node_modules/.vite-makeup', server: { port: 5397, strictPort: false, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('ERROR', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ERR_|Failed to load|GPU stall|ReadPixels/.test(m.text()) && console.log(m.text().slice(0, 900)));
await page.goto(`${server.resolvedUrls.local[0]}three-items/blank.html`);
const VIEWS = front ? [[null, 300], [null, 100]] : [[null, 400], [null, 110], [[-0.6, 0.2], 330], [[1.35, 0.1], 330], [[Math.PI + 0.35, 0.12], 330], [[0.5, 0.95], 330]];
const rows = [];
for (const [n, id] of items) {
  const got = await page.evaluate(async ([id, views]) => {
    const { Stage } = await import('/src/art/three/stage.ts');
    const { makerOf } = await import('/src/art/three/generators/catalog.ts');
    if (!window.stage) {
      window.canvas = Object.assign(document.createElement('canvas'), { style: 'position:fixed;left:0;top:0' });
      document.body.append(window.canvas);
      window.stage = new Stage(window.canvas, true, () => {}, () => {}, { opened: true });
    }
    const { stage, canvas } = window;
    stage.show(await makerOf(await (await fetch(`/three-items/${id}.json`)).json()));
    await stage.item.ready;
    const home = stage.item.view ?? { yaw: stage.yaw, pitch: stage.pitch }, pics = [];
    for (const [v, size] of views) {
      const [yaw, pitch] = v ?? [home.yaw, home.pitch];
      const { item } = stage;
      item.view = { yaw, pitch };
      stage.show(() => item);
      const s = stage.shape, [w, h] = s > 1 ? [size, size / s] : [size * s, size];
      Object.assign(canvas.style, { width: `${Math.round(w) * 2}px`, height: `${Math.round(h) * 2}px` });
      stage.standIn({ x: 0, y: 0, w: 1, h: 1 });
      stage.draw();
      const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(canvas, 0, 0, c.width, c.height);
      pics.push(c.toDataURL('image/png'));
    }
    return pics;
  }, [id, VIEWS]);
  rows.push(`<div style="display:flex;align-items:center;gap:8px;border-bottom:1px solid #aaa;position:relative;min-height:${front ? 310 : 410}px"><b style="position:absolute;left:2px;top:0">${n} ${id.slice(7, front ? 45 : 90)}</b><img style="max-width:${front ? 170 : 400}px;max-height:${front ? 280 : 400}px;margin-top:14px" src="data:image/webp;base64,${readFileSync(`${src}/photos/${id}.webp`).toString('base64')}">${got.map((p, i) => `<img style="margin-top:14px;${front && !i ? 'max-width:200px' : ''}" src="${p}">`).join('')}</div>`);
}
await page.setViewportSize({ width: cols * (front ? 460 : 1900) + 10, height: 500 });
await page.setContent(`<body style="margin:0;background:#ddd;font:11px sans-serif"><div id="s" style="display:grid;grid-template-columns:repeat(${cols},1fr)">${rows.join('')}</div>`);
await page.waitForTimeout(300);
writeFileSync(out, await page.locator('#s').screenshot());
await browser.close();
await server.close();
