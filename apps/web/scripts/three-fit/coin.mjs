/* global document, Image */
/** node scripts/three-fit/coin.mjs <todo.json> <photos> [id …] */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { OUT } from './lib/items.mjs';

const [list, photos, ...ids] = process.argv.slice(2);
const dir = join(OUT, '../three-items-gold');
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();

const products = JSON.parse(readFileSync(new URL('../../../../packages/categories/gold/data/catalog.json', import.meta.url))).products;

function disc(title, { fineOzMilli, metal }) {
  const depth = { 100: .08, 250: .076, 500: .078, 1000: .077 }[fineOzMilli];
  if (title.includes('American Silver Eagle')) return { depth: .074, reeds: 200 };
  if (title.includes('American Gold Eagle')) return { depth: { 100: .075, 250: .083, 500: .08, 1000: .088 }[fineOzMilli], reeds: fineOzMilli === 1000 ? 184 : 136 };
  if (title.includes('Kookaburra')) return { depth: .084, reeds: 180 };
  if (title.includes('Stacker')) return { depth: .115, reeds: 0 };
  if (title.includes('Philharmonic')) return { depth: .075, reeds: 0 };
  if (title.includes('Maple Leaf')) return { depth: metal === 'silver' ? .083 : .089, reeds: 160 };
  return { depth, reeds: fineOzMilli >= 500 ? 176 : 120 };
}

async function fit({ src, title, metal }) {
  const photo = new Image();
  photo.src = src;
  await photo.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 640;
  const ctx = canvas.getContext('2d');
  const field = ctx.createLinearGradient(0, 0, 640, 640);
  field.addColorStop(0, '#bcbcbc');
  field.addColorStop(.54, '#e8e8e8');
  field.addColorStop(1, '#cacaca');
  ctx.fillStyle = field;
  ctx.fillRect(0, 0, 640, 640);
  const k = photo.height / 640;
  if (title.includes('Stacker')) {
    for (let i = 0; i < 120; i++) {
      ctx.beginPath();
      ctx.moveTo(320, 320);
      ctx.arc(320, 320, 325, i * Math.PI / 60, (i + .5) * Math.PI / 60);
      ctx.fillStyle = '#353033';
      ctx.fill();
    }
    ctx.drawImage(photo, 30, 3, 559, 631, 0, 0, 640, 640);
  } else {
    // The face is an ellipse. Leave the photographed rim and edge behind.
    if (metal === 'gold') {
      ctx.fillStyle = '#e3bb68';
      ctx.fillRect(0, 0, 640, 640);
    }
    ctx.drawImage(photo, 38 * k, 15 * k, 542 * k, 609 * k, 0, 0, 640, 640);
  }
  // The cutout stops at Liberty's dress. Strike the missing end of the legend.
  if (title.includes('American Silver Eagle')) {
    const stamp = (text, x, y, size, rotation = 0) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rotation);
      ctx.font = 'bold ' + size + 'px Times';
      ctx.textAlign = 'center';
      for (const [dy, ink] of [[2, '#343434'], [-1, '#fff'], [0, '#999']]) {
        ctx.fillStyle = ink;
        ctx.fillText(text, 0, dy);
      }
      ctx.restore();
    };
    stamp('T', 568, 211, 54, 1.15);
    stamp('Y', 588, 364, 54, 1.74);
    stamp('IN GOD', 515, 348, 19);
    stamp('WE TRUST', 518, 371, 19);
  }
  return canvas.toDataURL('image/webp', .91).split(',')[1];
}

try {
  for (const { id, category, title } of JSON.parse(readFileSync(list))) {
    if (ids.length && !ids.includes(id)) continue;
    const product = products[id];
    const { metal } = product;
    const src = 'data:image/webp;base64,' + readFileSync(join(photos, id + '.webp')).toString('base64');
    const skin = id + '.skin.webp';
    const bytes = await page.evaluate(fit, { src, title, metal });
    const item = { id, category, metal, skin, ...disc(title, product) };
    writeFileSync(join(dir, skin), Buffer.from(bytes, 'base64'));
    writeFileSync(join(dir, id + '.json'), JSON.stringify(item, null, 2) + '\n');
  }
} finally {
  await browser.close();
}
