import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';
import { PHOTOS } from '../lib/items.mjs';

const root = '../../out/';
const all = JSON.parse(readFileSync(root + 'scores.json'));
const rank = s => (1 - s.outline) * 10 + s.color / 15 + (1 - (s.label ?? 1));
const items = all.filter(s => s.outline != null).sort((a, b) => (b.verdict === 'pass') - (a.verdict === 'pass') || rank(b) - rank(a));
const image = (file, type = 'webp') => '<img src="data:image/' + type + ';base64,' + readFileSync(file).toString('base64') + '">';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1620, height: 300 } });
for (let start = 0; start < items.length; start += 20) {
  const cells = items.slice(start, start + 20).map((s, i) => {
    const file = s.id + '.webp';
    return '<section><div>' + image(PHOTOS + file) + image(root + s.id + '.png', 'png') + image(root + 'side/' + file) + '</div><b>' + (i + 1 + start) + ' ' + s.verdict + ' · ' + s.outline + ' / ' + s.color.toFixed(2) + ' / ' + (s.label ?? '–') + '</b> ' + s.title + '</section>';
  });
  await page.setContent('<style>body{margin:0;display:grid;grid-template-columns:1fr 1fr;gap:3px;font:14px Arial}section{background:#dfe3e9;text-align:center;height:264px}div{display:flex;justify-content:center;align-items:center;height:238px;gap:6px}img{max-width:253px;max-height:227px}</style>' + cells.join(''));
  await page.screenshot({ path: root + 'sheet-' + (1 + start / 20) + '.jpg', type: 'jpeg', quality: 92, fullPage: true });
}
// The shared batch renderer toggles the first physical part before its last view.
const moving = items.filter(s => s.verdict === 'pass' && ['carton', 'fork', 'tripod'].includes(JSON.parse(readFileSync('three-items-golf/' + s.id + '.json')).model.shape));
await page.setViewportSize({ width: 1200, height: 300 });
await page.setContent('<style>body{margin:0;display:grid;grid-template-columns:1fr 1fr;gap:4px;text-align:center;font:15px Arial}section{background:#dfe3e9;padding:8px}div{display:flex;align-items:center;justify-content:center;gap:10px;height:250px}img{max-height:236px;max-width:282px}</style>' + moving.map(s => '<section><div>' + image(root + 'side/' + s.id + '.webp') + image(root + 'open/' + s.id + '.webp') + '</div>' + s.title + '</section>').join(''));
await page.screenshot({ path: root + 'motion.jpg', type: 'jpeg', quality: 92, fullPage: true });
const passes = items.filter(s => s.verdict === 'pass');
await page.setViewportSize({ width: 1440, height: 300 });
await page.setContent('<style>body{margin:0;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;font:13px Arial}section{text-align:center;background:#dfe3e9}div{display:flex;justify-content:center;align-items:center;gap:4px;height:198px}img{max-width:175px;max-height:194px}</style>' + passes.map((s, i) => '<section><div>' + image(root + 'side/' + s.id + '-other.webp') + image(root + 'side/' + s.id + '.webp') + '</div>' + (i + 1) + ' ' + s.title + '</section>').join(''));
await page.screenshot({ path: root + 'sides.jpg', type: 'jpeg', quality: 95, fullPage: true });
await browser.close();
