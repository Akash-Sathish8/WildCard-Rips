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

async function fit({ src, eagle }) {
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
  ctx.drawImage(photo, 38, 15, 542, 609, 0, 0, 640, 640);
  // The cutout stops at Liberty's dress. Strike the missing end of the legend.
  if (eagle) {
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
    const eagle = title.includes('American Silver Eagle');
    const src = 'data:image/webp;base64,' + readFileSync(join(photos, id + '.webp')).toString('base64');
    const skin = id + '.skin.webp';
    const bytes = await page.evaluate(fit, { src, eagle });
    const item = { id, category, metal: 'silver', skin, depth: eagle ? .074 : .084, reeds: eagle ? 200 : 180 };
    writeFileSync(join(dir, skin), Buffer.from(bytes, 'base64'));
    writeFileSync(join(dir, id + '.json'), JSON.stringify(item, null, 2) + '\n');
  }
} finally {
  await browser.close();
}
