// One sheet of the weakest passes first, then attempts and photo-only exclusions.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { listItems } from '../lib/items.mjs';
import { apply } from '../lib/view.mjs';
import { foreground } from './crop.mjs';
import { encodePng, decode, quantile } from '../lib/image.mjs';

process.env.PATH += ':' + new URL('.', import.meta.url).pathname;
const out = '../../out';
if (!process.env.THREE_CATALOG) throw Error('Set THREE_CATALOG');
readFileSync(process.env.THREE_CATALOG);
const items = new Map((await listItems(['tech'])).map(i => [i.id, i]));
const rows = JSON.parse(readFileSync(out + '/_scores.json', 'utf8'));
const rank = s => (1 - s.outline) * 10 + s.color / 15 + (1 - (s.label ?? 1));
const passes = rows.filter(r => r.verdict === 'pass').sort((a, b) => rank(b) - rank(a));
const photos = rows.filter(r => r.verdict !== 'pass').sort((a, b) => Number(!!b.outline) - Number(!!a.outline));
const list = [...passes, ...photos];
for (const kind of new Set(list.map(r => r.kind))) {
  const same = r => r.kind === kind;
  const fit = passes.filter(same);
  const values = fit.map(r => r.outline);
  console.log(kind, fit.length, photos.filter(same).length, ...[0.5, 0.1].map(q => quantile(values, q).toFixed(3)));
}
console.log('Total', passes.length, photos.length, ...[.5, .1].map(q => quantile(passes.map(r => r.outline), q)));
console.log('Weakest', passes.slice(0, 5).map(r => r.title));
console.log('Frames', ...['submitMs', 'frameMs'].map(f => [0.5, 0.9].map(q => quantile(passes.map(r => r[f]), q).toFixed(2))));
console.log('Still drawing', passes.filter(r => !r.atRest).map(r => r.title));
const browser = await chromium.launch({ args: ['--single-process', '--no-zygote', '--disable-gpu', '--use-angle=swiftshader'] });
const pic = path => '<img src="data:image/' + (path.endsWith('.png') ? 'png' : 'webp') + ';base64,' + readFileSync(path).toString('base64') + '">';
const page = await browser.newPage({ viewport: { width: 1860, height: 1200 } });
const esc = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
try {
  for (let n = 0; n < list.length; n += 20) {
    const cards = list.slice(n, n + 20).map((r, index) => {
      const ref = items.get(r.id);
      const row = [pic(ref.photo)];
      if (r.outline && r.selection) {
        const main = foreground(ref, decode(ref.photo));
        if (main.selection) row[0] = '<img src="data:image/png;base64,' + encodePng(apply(main, JSON.parse(readFileSync("three-items-tech/" + r.id + ".json")).view)).toString('base64') + '">';
      }
      if (r.outline) row.push(pic(out + '/' + r.id + '.png'), pic(out + '/side/' + r.id + '.webp'), pic(out + '/open/' + r.id + '.webp'));
      const score = r.outline ? 'IoU ' + r.outline.toFixed(3) + '  ·  ΔE ' + r.color.toFixed(2) + '  ·  marks ' + (r.label ?? '—') : '';
      const pass = r.verdict === 'pass';
      return '<article><b>' + (index + n + 1) + '  ' + esc(r.title) + (r.kind === 'tablet' ? ' · repaired outline' : '') + '</b><div>' + row.join('') + '</div><span class="' + (pass ? 'ok' : '') + '">' + (pass ? '3D' : 'PHOTO') + '</span>' + score + ' ' + (r.reason ?? '') + '</article>';
    });
    await page.setContent(`<style>
      body{margin:0;background:#c9cfd7;font:14px system-ui;color:#192339}
      header{padding:14px 22px;background:#212c42;color:#fff;font-size:18px}
      main{display:grid;grid-template-columns:repeat(2,1fr);gap:3px}
      article{padding:9px 15px;background:#e4e8ee}
      div{display:flex;justify-content:center;align-items:center;height:197px;gap:6px}
      img{object-fit:contain;max-width:24%;max-height:190px}
      span{color:#92351c;font-weight:bold;margin-right:20px}.ok{color:#066450}
    </style><header>Tech · ${n / 20 + 1} &nbsp; &nbsp; Photo (foreground isolated where separable) &nbsp; / &nbsp; Matched camera &nbsp; / &nbsp; Three-quarter &nbsp; / &nbsp; Moved or rear &nbsp; &nbsp; · &nbsp; Single photos had no reliable fit</header><main>${cards.join('')}</main>`);
    await page.screenshot({ path: out + '/tech-' + (n / 20 + 1) + '.jpg', fullPage: true, quality: 92 });
  }
} finally { await browser.close(); }
