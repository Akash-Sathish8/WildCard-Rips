/**
 * One small contact sheet of 20 pairs, photo beside redraw, to look at.
 *   node --experimental-strip-types scripts/three-fit/sheet.mjs <out.jpg> [--worst] [--verdict pass] [--category wallets] [--seed 1] [--renders dir] [--scale 2] [id …]
 * --photos draws the photos alone, 20 to a sheet, numbered. --side adds the render from the side and opened.
 */
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { draw } from './lib/draw.mjs';
import { decode, encodePng } from './lib/image.mjs';
import { OUT, PHOTOS, shuffle } from './lib/items.mjs';
import { apply, PAD } from './lib/view.mjs';

const args = process.argv.slice(2);
const out = args.shift();
const opt = (k, takes = true) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : takes ? args.splice(i, 2)[1] : !!args.splice(i, 1);
};
const [only, category, seed, renders, scale, side, worst, alone] = [opt('verdict'), opt('category'), opt('seed'), opt('renders'), opt('scale'), opt('side', false), opt('worst', false), opt('photos', false)];
let list = JSON.parse(readFileSync(`${renders ?? OUT}/_scores.json`, 'utf8')).filter((s) => (!only || s.verdict === only) && (!category || s.category === category));
const rank = (s) => (1 - s.outline) * 10 + s.color / 15 + (1 - (s.label ?? 1));
if (args.length) list = args.map((id) => list.find((s) => s.id === id)).filter(Boolean);
else list = (worst ? list.sort((a, b) => rank(b) - rank(a)) : shuffle(list, Number(seed ?? 7))).slice(0, 20);
const url = (img) => `data:image/png;base64,${encodePng(img).toString('base64')}`;
const cells = list.map((s, i) => {
  const item = JSON.parse(readFileSync(`${OUT}${s.id}.json`, 'utf8'));
  const photo = apply(decode(`${PHOTOS}${s.id}.webp`), item.view, PAD);
  const file = renders && ['png', 'webp'].map((x) => `${renders}/${s.id}.${x}`).find(existsSync);
  const other = alone ? '' : `<img src="${url(file ? decode(file) : draw(item, photo.w, photo.h))}">`;
  const turned = side ? ['side', 'open'].map((d) => `<img src="data:image/webp;base64,${readFileSync(`${renders}/${d}/${s.id}.webp`).toString('base64')}">`).join('') : '';
  return `<div><p><img src="${url(photo)}">${other}${turned}</p><b>${i + 1}</b>${alone ? '' : ` ${s.verdict} ${Math.round(s.outline * 100)} ${s.color.toFixed(0)} ${s.label === null ? '-' : Math.round(s.label * 100)}`}</div>`;
});
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: side ? 1640 : 1200, height: side ? Math.ceil(list.length / 3) * 258 : 1040 }, deviceScaleFactor: Number(scale ?? 1) });
await page.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(${side ? 3 : 5},1fr);gap:4px;font:13px sans-serif;background:#dfe3ea}div{height:254px;text-align:center}p{margin:0;height:232px;display:flex;gap:6px;justify-content:center;align-items:center}img{max-height:232px;max-width:${alone ? 220 : side ? 128 : 112}px}</style>${cells.join('')}`);
await page.screenshot({ path: out, type: out.endsWith('png') ? 'png' : 'jpeg', ...(out.endsWith('png') ? {} : { quality: 82 }) });
await browser.close();
console.log(list.map((s, i) => `${i + 1} ${s.id}`).join('\n'));
