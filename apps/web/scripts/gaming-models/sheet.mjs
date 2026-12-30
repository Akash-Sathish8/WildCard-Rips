/* global window, document */
/** Pictures to judge the models by: front, three-quarter and back. node scripts/gaming-models/sheet.mjs <out dir> [id or set …] */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const WEB = fileURLToPath(new URL('../..', import.meta.url));
const [out, ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const DIR = `${WEB}three-items-gaming/`;
const wanted = (await Promise.all(only.map(async (o) => (o.startsWith('g-') ? [o] : Object.keys((await import(`./sets/${o}.mjs`)).default))))).flat();
const ids = only.length ? wanted.filter((id) => existsSync(`${DIR}${id}.json`)) : JSON.parse(readFileSync(`${DIR}_passes.json`, 'utf8')).map((i) => i.id);
const items = ids.map((id) => ({ id, title: JSON.parse(readFileSync(`${DIR}${id}.json`, 'utf8')).title }));
const server = await createServer({ root: WEB, configFile: `${WEB}vite.config.ts`, logLevel: 'error', server: { port: 0, hmr: false } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (e) => console.log('ERROR', e.message));
await page.goto(`${server.resolvedUrls.local[0]}three-items/blank.html`);
const shots = {};
for (const { id } of items) {
  const got = await page.evaluate(async (id) => {
    const { Stage } = await import('/src/art/three/stage.ts');
    const { makerOf } = await import('/src/art/three/generators/catalog.ts');
    const canvas = (window.sheet ??= document.body.appendChild(Object.assign(document.createElement('canvas'), { style: 'position:fixed;left:0;top:0;width:640px;height:640px' })));
    const stage = (window.stage ??= new Stage(canvas, true, () => {}, () => {}, { opened: true }));
    const make = await makerOf(await (await fetch(`/three-items/${id}.json`)).json());
    const pictures = [];
    for (const [yaw, pitch] of [[0, 0.08], [-0.65, 0.3], [Math.PI, 0.12]]) {
      stage.show((host) => Object.assign(make(host), { view: { yaw, pitch } }));
      stage.standIn({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 });
      stage.draw();
      const c = Object.assign(document.createElement('canvas'), { width: 640, height: 640 });
      const g = c.getContext('2d');
      g.fillStyle = '#eceef1';
      g.fillRect(0, 0, 640, 640);
      g.drawImage(canvas, 0, 0, 640, 640);
      pictures.push(c.toDataURL('image/png'));
    }
    return pictures;
  }, id);
  shots[id] = got;
}
await page.setViewportSize({ width: 1440, height: 1200 });
const sheet = async (name, cells, across) => {
  await page.setContent(`<body style="margin:0;background:#eceef1"><div id="s" style="display:grid;grid-template-columns:repeat(${across},${1440 / across}px)">${cells.map((c) => `<img src="${c}" style="width:100%">`).join('')}</div>`);
  await page.locator('#s').screenshot({ path: `${out}/${name}.png` });
};
for (let i = 0; i < items.length; i += 24) await sheet(`all-${i / 24 + 1}`, items.slice(i, i + 24).map(({ id }) => shots[id][1]), 6);
for (let i = 0; i < items.length; i += 4) await sheet(`views-${i / 4 + 1}`, items.slice(i, i + 4).flatMap(({ id }) => shots[id]), 3);
for (const { id } of items) writeFileSync(`${out}/${id}.png`, Buffer.from(shots[id][1].split(',')[1], 'base64'));
items.forEach(({ id, title }, i) => console.log(`all-${Math.floor(i / 24) + 1} no. ${(i % 24) + 1}, views-${Math.floor(i / 4) + 1} row ${(i % 4) + 1}: ${id} ${title}`));
await browser.close();
await server.close();
