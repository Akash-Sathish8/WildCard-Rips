/* global document, Image */
// From apps/web: node scripts/three-fit/lego/accessories.mjs <photos> <catalog.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

// Measured in the cutout: centre, ring radius, width across both feet, belt, neck and crown from the foot.
const models = {
  'batman-key-chain': ['batman-keyring-854235', 'cape', 123, 71, 94, 100, 178, 267],
  'green-baseplate': ['green-baseplate-11023', 'plate'],
  'grogu-key-chain': ['grogu-keyring-854187', 'child', 105, 96, 63, 36, 78, 137],
  'harry-potter-key-chain': ['harry-potter-keyring-854114', 'wizard', 96, 49, 79, 46, 101, 161],
  'lego-gold-2x4-stud-key-chain': ['lego-gold-brick-keyring-850808', 'goldBrick', 92, 83, 110, 0, 0, 224],
  'lego-gold-minifigure-key-chain': ['lego-gold-minifigure-key-chain-850807', 'gold', 85, 76, 94, 103, 182, 259],
  'lego-red-brick-key-chain': ['lego-red-brick-keyring-850154', 'redBrick', 128, 80, 117, 0, 0, 233],
  'miles-morales-key-chain': ['miles-morales-keyring-854153', 'hood', 91, 74, 92, 101, 182, 273],
  'salt-and-pepper-set': ['salt-and-pepper-set-850705', 'shakers'],
  'sonic-the-hedgehog-key-chain': ['sonic-the-hedgehog-keyring-854239', 'spikes', 90, 71, 88, 96, 174, 277],
  'stormtrooper-key-chain': ['stormtrooper-keyring-853946', 'helmet', 80, 76, 94, 96, 174, 270],
};
const [dir, catalog] = process.argv.slice(2);
const list = JSON.parse(readFileSync(catalog));
const out = 'three-items-lego/';
for (const [name, [product, style, cx, ring, width, belt, neck, crown]] of Object.entries(models)) {
  const id = 'lego-lego-' + name;
  const { title } = list.find((x) => x.id === id);
  const file = id + '.skin.webp';
  let data = readFileSync(dir + '/' + id + '.webp');
  if (style === 'wizard') {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const png = await page.evaluate(async (bytes) => {
        const img = new Image();
        img.src = 'data:image/webp;base64,' + bytes;
        await img.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: 195, height: 406 });
        const g = canvas.getContext('2d');
        g.drawImage(img, 0, 330, 195, 310, 0, 96, 195, 310);
        const chrome = g.createLinearGradient(36, 0, 146, 98);
        ['#333', '#bbb', '#777', '#eee', '#454545'].forEach((color, i) => chrome.addColorStop(i / 4, color));
        g.strokeStyle = chrome;
        g.lineWidth = 10;
        g.beginPath();
        g.arc(96, 54, 49, 0, Math.PI * 2);
        g.stroke();
        return canvas.toDataURL('image/webp', 0.96).split(',')[1];
      }, data.toString('base64'));
      data = Buffer.from(png, 'base64');
    } finally {
      await browser.close();
    }
  }
  const mm = style === 'plate' ? [265, 265, 10] : style === 'shakers' ? [115, 89, 61] : [65, 126, 30];
  const item = {
    v: 1,
    category: 'lego',
    id,
    title,
    set: Number(product.split('-').at(-1)),
    kind: 'Accessory',
    angles: [0, 0],
    guesses: ['Carton dimensions and layout, unseen surfaces and hardware are estimates.'],
    credits: [],
    product: 'https://www.lego.com/en-us/product/' + product,
    box: { mm },
    skin: { file, placement: 'carton front', projection: 'front orthographic' },
    accessory: { style, cx, ring, width, belt, neck, crown },
  };
  writeFileSync(out + file, data);
  writeFileSync(out + id + '.json', JSON.stringify(item));
}
