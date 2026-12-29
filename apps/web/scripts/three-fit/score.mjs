/**
 * Scores fitted items against their photos and gives each a verdict: pass, fix or photo.
 *   node --experimental-strip-types scripts/three-fit/score.mjs [--renders <dir of id.png|webp>] [id …]
 * Without --renders it scores the flat redraw. Results go to three-items/_scores.json (renders: <dir>/_scores.json).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isMainThread, parentPort } from 'node:worker_threads';
import { compare } from './lib/compare.mjs';
import { draw } from './lib/draw.mjs';
import { decode, quantile } from './lib/image.mjs';
import { OUT, PHOTOS } from './lib/items.mjs';
import { pool } from './lib/pool.mjs';
import { risks, verdict } from './lib/verdict.mjs';
import { apply, PAD } from './lib/view.mjs';

if (!isMainThread)
  parentPort.on('message', ({ id, render }) => {
    const item = JSON.parse(readFileSync(`${OUT}${id}.json`, 'utf8'));
    const photo = apply(decode(`${PHOTOS}${id}.webp`), item.view, PAD);
    const s = compare(photo, render ? decode(render) : draw(item, photo.w, photo.h));
    const risk = risks(item, s, !!render);
    parentPort.postMessage({ id, category: item.category, ...s, risk, verdict: verdict(s, risk) });
  });
else {
  const t = Date.now();
  const args = process.argv.slice(2);
  const at = args.indexOf('--renders');
  const dir = at >= 0 ? args.splice(at, 2)[1] : null;
  const ids = readdirSync(OUT).filter((f) => f.endsWith('.json') && f[0] !== '_').map((f) => f.slice(0, -5)).filter((id) => !args.length || args.includes(id));
  const jobs = ids.map((id) => ({ id, render: dir && ['png', 'webp'].map((x) => `${dir}/${id}.${x}`).find(existsSync) })).filter((j) => !dir || j.render);
  const all = await pool(new URL(import.meta.url), jobs);
  writeFileSync(`${dir ?? OUT}/_scores.json`, `[\n${all.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
  for (const c of new Set(all.map((s) => s.category))) {
    const s = all.filter((q) => q.category === c);
    const n = (v) => s.filter((q) => q.verdict === v).length;
    const pair = (v, low) => `${quantile(v, 0.5).toFixed(3)}/${quantile(v, low).toFixed(3)}`;
    const why = {};
    for (const q of s) for (const r of q.risk) why[r] = (why[r] ?? 0) + 1;
    console.log(`${c}: ${s.length} | pass ${n('pass')} fix ${n('fix')} photo ${n('photo')} | median/worst tenth: outline ${pair(s.map((q) => q.outline), 0.1)} color ${pair(s.map((q) => q.color), 0.9)} label ${pair(s.filter((q) => q.label !== null).map((q) => q.label), 0.1)} (${s.filter((q) => q.label === null).length} bare)`);
    console.log(`  below the bar: outline ${s.filter((q) => q.outline < 0.97).length}, color ${s.filter((q) => q.color > 9).length}, label ${s.filter((q) => q.label !== null && q.label < 0.65).length}, risks ${JSON.stringify(why)}`);
  }
  console.log(`${((Date.now() - t) / 1000).toFixed(1)} s`);
}
