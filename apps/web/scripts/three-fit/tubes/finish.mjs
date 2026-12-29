import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { quantile } from '../lib/image.mjs';
import { verdict } from '../lib/verdict.mjs';
import { dest, out } from './io.mjs';
import { outlineOf } from './verify.mjs';

// Supply only the sheet numbers that survived visual inspection. Never promote a
// rejected render. Keep the numeric verdict alongside the human decision.
const selected = new Set(process.argv.slice(2).map(Number));
const scores = JSON.parse(readFileSync(out + '_scores.json'));
if (!selected.size) throw Error('Missing reviewed sheet numbers');
const publish = [];
for (const j of scores) {
  j.accepted = selected.delete(j.i);
  if (!j.accepted) continue;
  if (!j.build || j.faults.length || j.verdict !== 'pass' || verdict(j, j.risk) !== 'pass') throw Error(j.id);
  if (!outlineOf(j).clearsOutline) throw Error('Unrounded overlap below 97% for ' + j.id);
  const data = readFileSync(out + j.id + '.json');
  const item = JSON.parse(data);
  if (data.length > 15000 || data.length !== j.bytes || j.id !== item.id || item.flags.length || item.parts.length !== 2) throw Error(j.id);
  publish.push({ id: j.id, kind: j.kind, title: j.title, category: item.category, data });
}
if (selected.size) throw Error('Unknown sheet number');
mkdirSync(dest, { recursive: true });
for (const p of publish) writeFileSync(dest + p.id + '.json', p.data);
writeFileSync(dest + '_passes.json', JSON.stringify(publish, ['id', 'kind', 'title', 'category'], 2));
writeFileSync(out + 'review.json', JSON.stringify(scores, null, 2));
for (const kind of [...new Set(scores.map(j => j.kind)), 'total']) {
  const rows = scores.filter(j => kind === 'total' || j.kind === kind);
  const accepted = rows.filter(j => j.accepted);
  const summary = list => list.length ? [.5, .1].map(q => quantile(list.map(j => j.outline), q).toFixed(3)).join('/') : '–';
  console.log(kind, accepted.length, rows.length - accepted.length, summary(accepted), summary(rows.filter(j => j.build)));
}
