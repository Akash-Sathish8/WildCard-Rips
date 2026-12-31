/**
 * Card cases, wallets and pouches (apps/web/three-items-leather) from their photos and the measures in specs.mjs.
 *   node --experimental-strip-types scripts/three-fit/leather/fit.mjs <photo dir> <list.json> [id or number …]
 * The list: [{ id, title }]. Writes <id>.json and its pictures; _passes.json is written by hand, once each was looked at.
 */
/* global document, Image */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { encodePng } from '../lib/image.mjs';
import { build } from './build.mjs';
import { shot } from './kit.mjs';
import { SPECS } from './specs.mjs';

const OUT = fileURLToPath(new URL('../../../three-items-leather/', import.meta.url));
const [dir, list, ...only] = process.argv.slice(2);
const items = JSON.parse(readFileSync(list, 'utf8'));
const browser = await chromium.launch();
const page = await browser.newPage();
const webp = async (img, q) => Buffer.from(await page.evaluate(async ([png, q]) => {
  const i = new Image();
  i.src = 'data:image/png;base64,' + png;
  await i.decode();
  const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height });
  c.getContext('2d').drawImage(i, 0, 0);
  return c.toDataURL('image/webp', q).split(',')[1];
}, [encodePng(img).toString('base64'), q]), 'base64');
for (const [n, { id, title }] of items.entries()) {
  const key = id.replace(/^(bags|wallets)-/, '');
  if (!SPECS[key] || (only.length && !only.includes(id) && !only.includes(String(n)))) continue;
  const { json, pictures } = build({ id, title }, shot(`${dir}/${id}.webp`), SPECS[key]);
  const text = JSON.stringify(json);
  if (/NaN|Infinity/.test(text)) throw new Error(`${id}: a shape has no size`);
  const sizes = [];
  for (const [name, img] of Object.entries(pictures)) { const b = await webp(img, name.includes('-back') ? 0.72 : 0.86); writeFileSync(OUT + name, b); sizes.push(Math.round(b.length / 1024)); }
  writeFileSync(`${OUT}${id}.json`, text);
  console.log(n, id, `${(text.length / 1024).toFixed(1)} KB`, sizes.join('+'), 'KB');
}
await browser.close();
