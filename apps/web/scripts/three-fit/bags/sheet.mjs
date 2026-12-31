/**
 * Bags beside their photos: photo, front, three-quarter, back. To be looked at.
 *   node scripts/three-fit/bags/sheet.mjs <photo dir> <out.png> [--size 300] [--cols 2] [--views front,left,back,right,top,side,low] <id or part of one …>
 * Starts its own dev server (BAGS_PORT, 5391).
 */
/* global window, document */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { OUT } from './fit.mjs';

const WEB = fileURLToPath(new URL('../../..', import.meta.url));
const VIEWS = { front: [0, 0], left: [0.62, 0.2], right: [-0.62, 0.2], back: [Math.PI - 0.45, 0.16], behind: [Math.PI, 0], side: [Math.PI / 2, 0.05], top: [0.4, 0.95], low: [0.5, -0.5] };
const args = process.argv.slice(2);
const opt = (k, or) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? or : args.splice(i, 2)[1];
};
const [size, cols, views, bg] = [Number(opt('size', 300)), Number(opt('cols', 2)), opt('views', 'front,left,back').split(','), opt('bg', '#cfd1d6')];
const [photos, file, ...want] = args;
const ids = readdirSync(OUT).filter((f) => f.endsWith('.json') && f[0] !== '_').map((f) => f.slice(0, -5)).filter((id) => !want.length || want.some((w) => id.includes(w)));

const server = await createServer({ root: WEB, logLevel: 'error', cacheDir: `node_modules/.vite-bags-${process.env.BAGS_PORT ?? 5391}`, server: { port: Number(process.env.BAGS_PORT ?? 5391), strictPort: false, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (e) => console.log('ERROR', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ERR_|GPU stall|ReadPixels/.test(m.text()) && console.log(m.text().slice(0, 1500)));
await page.goto(`${server.resolvedUrls.local[0]}three-items/blank.html`);
await page.evaluate(async () => {
  const [{ Stage }, { makerOf }] = await Promise.all([import('/src/art/three/stage.ts'), import('/src/art/three/generators/catalog.ts')]);
  const canvas = Object.assign(document.createElement('canvas'), { style: 'position:fixed;left:0;top:0' });
  document.body.append(canvas);
  const stage = new Stage(canvas, true, () => {}, () => {}, { opened: true });
  window.shot = async (id, yaw, pitch, size) => {
    const make = await makerOf(await (await fetch(`/three-items/${id}.json`)).json());
    const t = performance.now();
    stage.show((host) => Object.assign(make(host), { view: { yaw, pitch } }));
    const ms = performance.now() - t;
    const { shape } = stage;
    const [w, h] = shape > 1 ? [size, size / shape] : [size * shape, size];
    Object.assign(canvas.style, { width: `${Math.round(w) * 2}px`, height: `${Math.round(h) * 2}px` });
    stage.standIn({ x: 0, y: 0, w: 1, h: 1 });
    stage.draw();
    return { url: canvas.toDataURL(), ms };
  };
});
const cells = [];
for (const id of ids) {
  const shots = [];
  let ms = 0;
  for (const v of views) {
    const s = await page.evaluate(([id, y, p, size]) => window.shot(id, y, p, size), [id, ...VIEWS[v], size - 16]);
    shots.push(s.url);
    ms = s.ms;
  }
  const photo = `data:image/webp;base64,${readFileSync(`${photos}/${id}.webp`).toString('base64')}`;
  console.log(id, `built in ${ms.toFixed(0)} ms`);
  cells.push(`<section><p>${id.replace('bags-', '')}</p>${[photo, ...shots].map((s) => `<div><img src="${s}"></div>`).join('')}</section>`);
}
await server.close();
const across = Math.min(cols, ids.length);
await page.setViewportSize({ width: across * size * (views.length + 1) + 10, height: 400 });
await page.setContent(`<style>body{margin:0;background:${bg};display:flex;flex-wrap:wrap}section{width:${size * (views.length + 1)}px;display:flex;position:relative}p{position:absolute;margin:2px 4px;font:12px sans-serif;z-index:2;background:#fff9}div{width:${size}px;height:${size}px;display:grid;place-items:center}img{max-width:${size - 16}px;max-height:${size - 16}px;min-width:0}div:first-child img,section div:nth-of-type(1) img{width:auto;height:auto}</style>${cells.join('')}`);
await page.waitForTimeout(300);
await page.screenshot({ path: file, fullPage: true });
await browser.close();
console.log(file);
