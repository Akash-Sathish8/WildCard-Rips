import { readFileSync } from 'node:fs';
import { browser, out } from './io.mjs';
import { PHOTOS } from '../lib/items.mjs';
const reviewed = process.argv.includes('--review');
const scores = JSON.parse(readFileSync(out + (reviewed ? 'review.json' : '_scores.json')));
const requested = process.argv.slice(2).filter(a => a !== '--review').map(Number);
const rank = j => (1 - j.outline) * 10 + j.color / 15 + 1 - (j.label ?? 1);
const pass = j => j.verdict === 'pass' && !j.faults.length && (!reviewed || j.accepted);
const items = scores.filter(j => j.verdict && (!requested.length || requested.includes(j.i))).sort((a, b) => Number(pass(b)) - Number(pass(a)) || rank(b) - rank(a));
const b = await browser(), page = await b.newPage();
const img = (path) => '<img src="data:image/' + path.split('.').pop() + ';base64,' + readFileSync(path).toString('base64') + '">';
const cols = requested.length ? 3 : 4, width = requested.length ? 620 : 460, height = requested.length ? 528 : 345;
for (let i = 0; i < items.length; i += 20) {
  const list = items.slice(i, i + 20);
  await page.setViewportSize({ width: width * cols, height: height * Math.ceil(list.length / cols) });
  const cells = list.map(j => {
    const f = out + j.id;
    const src = [PHOTOS + j.id + '.webp', f + '.png', f + '-side.webp', f + '-open.webp'];
    return '<section><div>' + src.map(img).join('') + '</div><strong>' + j.i + ' ' + (reviewed && !j.accepted ? 'photo' : j.verdict) + '</strong> ' + j.outline + ' · ΔE ' + j.color + ' · label ' + (j.label ?? '–') + '</section>';
  });
  await page.setContent('<style>body{margin:0;background:#e5e7eb;display:grid;grid-template-columns:repeat(' + cols + ',1fr);font:14px sans-serif;text-align:center}section{height:' + (height - 1) + 'px;border-bottom:1px solid #bbb}div{display:flex;align-items:center;justify-content:space-evenly;height:' + (height - 27) + 'px}img{max-width:' + (width / 4 - 5) + 'px;max-height:97%}</style>' + cells.join(''));
  await page.screenshot({ path: out + (requested.length ? 'sample' : 'sheet-' + (i / 20 + 1)) + '.png' });
}
await b.close();
