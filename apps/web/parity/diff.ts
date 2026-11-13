/**
 * Diff every iOS/web pair and write parity/out/report.html (side by side, diff heatmap, overlay
 * slider) plus report.json. The status bar strip is cropped from both (the web has none).
 *
 *   npx tsx parity/diff.ts [stateId ...]     exits 1 if any compared state is over its budget
 *
 * With state ids, only those are compared and the report is written as report-<first id>.html,
 * so parallel runs on different screens don't overwrite each other.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { DEVICE, STATES, THEMES } from './states';

const OUT = fileURLToPath(new URL('./out/', import.meta.url));
/** The status bar (time, island, battery): everything above the safe area. */
const CROP_TOP = DEVICE.safeTop * DEVICE.scale;

function load(path: string): PNG {
  return PNG.sync.read(readFileSync(path));
}

function crop(img: PNG, top: number): PNG {
  const out = new PNG({ width: img.width, height: img.height - top });
  PNG.bitblt(img, out, 0, top, img.width, img.height - top, 0, 0);
  return out;
}

interface Row {
  id: string;
  theme: string;
  ratio: number | null;
  budget: number;
  pass: boolean;
  note?: string;
}

const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const tag = only.length ? `-${only[0]}` : '';
const rows: Row[] = [];
for (const state of STATES.filter((s) => only.length === 0 || only.includes(s.id))) {
  for (const theme of THEMES) {
    const name = `${state.id}-${theme}`;
    const iosPath = `${OUT}ios/${name}.png`;
    const webPath = `${OUT}web/${name}.png`;
    const budget = state.budget ?? 0.005;
    if (!existsSync(iosPath) || !existsSync(webPath)) {
      rows.push({ id: state.id, theme, ratio: null, budget, pass: false, note: 'missing capture' });
      continue;
    }
    const ios = crop(load(iosPath), CROP_TOP);
    const web = crop(load(webPath), CROP_TOP);
    if (ios.width !== web.width || ios.height !== web.height) {
      rows.push({ id: state.id, theme, ratio: null, budget, pass: false, note: `size ${ios.width}x${ios.height} vs ${web.width}x${web.height}` });
      continue;
    }
    // Regions that differ by decision: copy iOS into the web image there, so they count as equal.
    for (const r of state.ignore ?? []) {
      const x0 = Math.max(0, Math.round(r.x * DEVICE.scale));
      const y0 = Math.max(0, Math.round(r.y * DEVICE.scale) - CROP_TOP);
      const x1 = Math.min(ios.width, Math.round((r.x + r.w) * DEVICE.scale));
      const y1 = Math.min(ios.height, Math.round((r.y + r.h) * DEVICE.scale) - CROP_TOP);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * ios.width + x) * 4;
          for (let c = 0; c < 4; c++) web.data[i + c] = ios.data[i + c]!;
        }
      }
    }
    const diff = new PNG({ width: ios.width, height: ios.height });
    const changed = pixelmatch(ios.data, web.data, diff.data, ios.width, ios.height, { threshold: 0.1, includeAA: false, alpha: 0.25 });
    writeFileSync(`${OUT}diff-${name}.png`, PNG.sync.write(diff));
    writeFileSync(`${OUT}ios-${name}.png`, PNG.sync.write(ios));
    writeFileSync(`${OUT}web-${name}.png`, PNG.sync.write(web));
    const ratio = changed / (ios.width * ios.height);
    rows.push({ id: state.id, theme, ratio, budget, pass: ratio <= budget });
  }
}

const pct = (r: number | null) => (r === null ? '—' : `${(r * 100).toFixed(2)}%`);
const html = `<!doctype html><meta charset="utf-8"><title>Parity report</title>
<style>
body{font:14px -apple-system,system-ui,sans-serif;margin:24px;background:#111;color:#eee}
table{border-collapse:collapse;margin-bottom:32px}td,th{padding:4px 12px;text-align:left}
.pass{color:#3dd68c}.fail{color:#ff6b6b}
section{margin:40px 0}.row{display:flex;gap:12px;align-items:flex-start}
.row img{width:268px;border:1px solid #333}
.overlay{position:relative;width:268px}.overlay img{position:absolute;top:0;left:0}
.overlay .top{opacity:.5}
</style>
<h1>iOS ↔ web parity</h1>
<p>${rows.filter((r) => r.pass).length} of ${rows.length} pass. Status bar cropped. Budget is the share of pixels allowed to differ (antialiasing ignored).</p>
<table><tr><th>State</th><th>Theme</th><th>Different</th><th>Budget</th><th></th></tr>
${rows.map((r) => `<tr><td><a href="#${r.id}-${r.theme}">${r.id}</a></td><td>${r.theme}</td><td>${pct(r.ratio)}</td><td>${pct(r.budget)}</td><td class="${r.pass ? 'pass' : 'fail'}">${r.pass ? 'pass' : r.note ?? 'fail'}</td></tr>`).join('')}
</table>
${rows
  .filter((r) => r.ratio !== null)
  .map(
    (r) => `<section id="${r.id}-${r.theme}"><h2>${r.id} · ${r.theme} · ${pct(r.ratio)}</h2><div class="row">
<figure><figcaption>iOS</figcaption><img src="ios-${r.id}-${r.theme}.png"></figure>
<figure><figcaption>Web</figcaption><img src="web-${r.id}-${r.theme}.png"></figure>
<figure><figcaption>Diff</figcaption><img src="diff-${r.id}-${r.theme}.png"></figure>
<figure><figcaption>Overlay (web at 50%)</figcaption><div class="overlay"><img src="ios-${r.id}-${r.theme}.png"><img class="top" src="web-${r.id}-${r.theme}.png"></div></figure>
</div></section>`,
  )
  .join('')}`;
writeFileSync(`${OUT}report${tag}.html`, html);
writeFileSync(`${OUT}report${tag}.json`, JSON.stringify(rows, null, 2));
for (const r of rows) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${`${r.id}-${r.theme}`.padEnd(28)} ${pct(r.ratio).padStart(8)} ${r.note ?? ''}`);
console.log(`report: ${OUT}report${tag}.html`);
process.exitCode = rows.every((r) => r.pass) ? 0 : 1;
