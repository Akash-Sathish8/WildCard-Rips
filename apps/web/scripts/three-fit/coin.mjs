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

// Front crop in the source, dimensions in units of the long edge.
const bars = [
  ['Freedom', [6, 5, 628, 320], 1, .517, .07, .077],
  ['Canadian Mint', [306, 6, 326, 577], .574, 1, .066, .085],
  ['JM Bullion', [159, 159, 321, 322], 1, 1, .166, .068],
  ['Monarch', [18, 16, 601, 401], 1, .68, .13, .178, { cast: true }],
  ['Loki', [6, 0, 353, 632], .576, 1, .054, .08],
  ['Beast', [319, 314, 407, 407], 1, 1, .135, .14, { diamond: true }],
  ['Chunky', [12, 18, 250, 603], .427, 1, .094, .205, { cast: true }],
  ['Vortex', [8, 6, 326, 617], .53, 1, .031, .078],
  ['1 oz SilverTowne', [8, 7, 355, 625], .58, 1, .12, .058],
  ['10 oz SilverTowne', [7, 7, 310, 626], .506, 1, .066, .078],
];

async function fitBar({ src, crop, diamond, reverse, title }) {
  const photo = new Image();
  photo.src = src;
  await photo.decode();
  const [x, y, w, h] = crop;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#bebebe';
  ctx.fillRect(0, 0, w, h);
  if (reverse) {
    // Only the first four columns of the repeating maple pattern are clear.
    for (let i = 0; i < 5; i++) ctx.drawImage(photo, 70, 27, 65, 567, i * w / 5, 0, w / 5 + 1, h);
  } else if (diamond) {
    ctx.translate(w / 2, h / 2);
    ctx.rotate(Math.PI / 4);
    ctx.drawImage(photo, -x, -y);
  } else {
    if (title.includes('Loki')) {
      // Continue the branches through the missing upper corner.
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(photo, 8, 6, 89, 328, 0, 0, 89, 328);
      ctx.restore();
    }
    ctx.drawImage(photo, x, y, w, h, 0, 0, w, h);
  }
  return canvas.toDataURL('image/webp', .91).split(',')[1];
}

async function fit({ src, title, metal, ounce }) {
  const photo = new Image();
  photo.src = src;
  await photo.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 640;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const field = ctx.createLinearGradient(0, 0, 640, 640);
  field.addColorStop(0, '#bcbcbc');
  field.addColorStop(.54, '#e8e8e8');
  field.addColorStop(1, '#cacaca');
  ctx.fillStyle = field;
  ctx.fillRect(0, 0, 640, 640);
  const k = photo.height / 640;
  const stamp = (text, x, y, size, rotation = 0) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.font = 'bold ' + size + 'px Times';
    ctx.textAlign = 'center';
    const gold = metal === 'gold';
    for (const [dy, ink] of [[2, gold ? '#50320d' : '#343434'], [-1, gold ? '#fff4bc' : '#fff'], [0, gold ? '#be9142' : '#999']]) {
      ctx.fillStyle = ink;
      ctx.fillText(text, 0, dy);
    }
    ctx.restore();
  };
  const legend = (text, radius, size, start, span, bottom = false) => {
    for (let i = 0; i < text.length; i++) {
      const a = start + span * (i / (text.length - 1) - .5);
      stamp(text[i], 320 + radius * Math.sin(a), 320 + (bottom ? 1 : -1) * radius * Math.cos(a), size, bottom ? -a : a);
    }
  };
  if (title.includes('Gold Buffalo')) {
    // Extend the braid and neck over the dealer label.
    ctx.drawImage(photo, 19, 19, 601, 601, 0, 0, 640, 640);
    const strip = ctx.getImageData(0, 0, 640, 640);
    const pixels = strip.data;
    for (let y = 462; y < 622; y++) {
      for (let x = 60; x < 310; x++) {
        const fade = Math.min(1, (y - 462) / 23, (622 - y) / 21, (310 - x) / 22);
        const u = x - Math.round(7 * Math.sin((y - 478) / 41) - .12 * (y - 478));
        const v = 435 + Math.round(46 * Math.abs(Math.sin((y - 411) / 42)));
        for (let c = 0; c < 3; c++) {
          const i = (640 * y + x) * 4 + c;
          pixels[i] += (pixels[(640 * v + u) * 4 + c] - pixels[i]) * fade;
        }
      }
    }
    ctx.putImageData(strip, 0, 0);
  } else if (title.includes('Krugerrand')) {
    const sun = ctx.createRadialGradient(220, 150, 36, 320, 320, 410);
    sun.addColorStop(0, '#ffe69d');
    sun.addColorStop(1, '#aa742f');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, 640, 640);
    ctx.drawImage(photo, 82, 116, 438, 381);
    legend('KRUGERRAND', 256, 49, 0, 2.15);
    legend('FYNGOUD  1 OZ  FINE GOLD', 292, 30, 0, 2.54, true);

  } else if (title.includes('Sunshine')) {
    ctx.drawImage(photo, 69, 33, 471, 578);
    legend('LIBERTY', 277, 36, .93, .73);
  } else if (title.includes('Saint-Gaudens')) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(320, 320, 280, 0, Math.PI * 2);
    ctx.clip();
    for (let i = -10; i <= 10; i++) {
      ctx.save();
      ctx.translate(320, 555);
      ctx.rotate(i * .103);
      ctx.fillStyle = '#888';
      ctx.fillRect(0, -368, 3, 368);
      ctx.fillStyle = '#fff';
      ctx.fillRect(3, -368, 3, 368);
      ctx.restore();
    }
    ctx.restore();
    legend('★'.repeat(50), 298, 17, 0, 1.96 * Math.PI);
    // The olive branch and hand were lost in the cutout.
    ctx.fillStyle = '#cbcbcb';
    ctx.strokeStyle = '#656565';
    ctx.lineWidth = 2;
    const relief = (x, y, rx, ry, a) => {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
    };
    relief(489, 215, 3, 50, .29);
    for (let i = 0; i < 4; i++) {
      relief(488 + i * 4, 204 - i * 13, 5, 15, -.5);
      relief(506 + i * 4, 209 - i * 13, 5, 15, 1);
    }
    relief(476, 222, 19, 8, .1);
    for (let i = 0; i < 4; i++) relief(480 + i * 4, 224, 3, 7, .3);
    legend('LIBERTY', 254, 47, 0, 1.2);
    ctx.drawImage(photo, 162, 88, 310, 494);
  } else if (title.includes('Stacker')) {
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
  if (ounce && title.includes('Britannia')) {
    // The full ounce cutouts only have the figure. Use the matching fractional die for the field.
    ctx.beginPath();
    ctx.arc(320, 320, 304, -1.901, -1.29);
    ctx.arc(320, 320, 256, -1.29, -1.901, true);
    ctx.fillStyle = metal === 'gold' ? '#f2da9c' : '#dcdcdc';
    ctx.fill();
    legend('1 oz', 265, 39, -.025, .31);
  }
  // The cutout stops at Liberty's dress. Strike the missing end of the legend.
  if (title.includes('American Silver Eagle')) {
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
    const ounce = product.fineOzMilli === 1000;
    const source = ounce && title.includes('Britannia') ? id.replace('-1-oz-', '-1-10-oz-') : id;
    const src = 'data:image/webp;base64,' + readFileSync(join(photos, source + '.webp')).toString('base64');
    const skin = id + '.skin.webp';
    const write = (file, bytes) => writeFileSync(join(dir, file), Buffer.from(bytes, 'base64'));
    const item = { id, title, category, metal, skin };
    if (product.form === 'bar') {
      const [, crop, width, height, radius, depth, options] = bars.find(([name]) => title.includes(name));
      item.depth = depth;
      item.bar = { width, height, radius, ...options };
      write(skin, await page.evaluate(fitBar, { src, crop, title, diamond: options?.diamond }));
      if (title.includes('Canadian Mint')) {
        item.rear = id + '.rear.skin.webp';
        write(item.rear, await page.evaluate(fitBar, { src, crop, reverse: true }));
      }
    } else {
      Object.assign(item, disc(title, product));
      write(skin, await page.evaluate(fit, { src, title, metal, ounce }));
    }
    writeFileSync(join(dir, id + '.json'), JSON.stringify(item, null, 2) + '\n');
  }
} finally {
  await browser.close();
}
