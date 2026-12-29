/**
 * Which items are good enough to be 3D: their real render's numbers, its faults, and a reader's look at it.
 *   node --experimental-strip-types scripts/three-fit/passes.mjs <renders dir> [answers.json]
 * Reads <dir>/_scores.json (score.mjs --renders) and <dir>/_faults.json (render.mjs); answers.json holds what the
 * reader of the contact sheets said ({ id: { name, look, fault, packaged } }) and is kept in _reviews.json with the
 * size of the art it was said about: art that changed has to be read again. Writes three-items/_passes.json.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { quantile } from './lib/image.mjs';
import { OUT } from './lib/items.mjs';

const [dir, answers] = process.argv.slice(2);
const read = (f, or) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : or);
const lines = (list) => `[\n${list.map((v) => JSON.stringify(v)).join(',\n')}\n]\n`;
const reviews = read(`${OUT}_reviews.json`, {});
const item = (id) => read(`${OUT}${id}.json`);
const sizeOf = (i) => i.art.reduce((n, p) => n + p.path.length, 0);
for (const [id, a] of Object.entries(read(answers ?? '', {}))) reviews[id] = { of: sizeOf(item(id)), ...a };
writeFileSync(`${OUT}_reviews.json`, `{\n${Object.keys(reviews).sort().map((id) => `${JSON.stringify(id)}: ${JSON.stringify(reviews[id])}`).join(',\n')}\n}\n`);
const drawn = new Map(read(`${dir}/_faults.json`).map((f) => [f.id, f]));
const why = {};
const passes = [];
const unread = [];
const kinds = {};
for (const s of read(`${dir}/_scores.json`)) {
  const f = drawn.get(s.id);
  if (!f?.kind) continue;
  const i = item(s.id);
  const r = reviews[s.id]?.of === sizeOf(i) ? reviews[s.id] : null;
  const k = (kinds[f.kind] ??= { drawn: 0, numbers: 0, passed: [] });
  k.drawn++;
  let no = null;
  /** Lettering just under the bar on this GPU, that a person enlarged and read in full. */
  const read = r?.readUpClose && s.outline >= 0.97 && s.color <= 9 && s.label >= 0.6;
  if (s.verdict !== 'pass' && !read) no = s.outline < 0.97 ? 'outline' : s.color > 9 ? 'color' : s.label !== null && s.label < 0.65 ? 'lettering' : (s.risk[0] ?? 'other');
  else if (f.faults.length) no = 'fault';
  else {
    k.numbers++;
    if (!r) [no] = ['not read yet', unread.push(s.id)];
    else if (r.packaged) no = 'box in the photo';
    else if (!['ok', 'none'].includes(r.name)) no = 'name not readable';
    else if (r.look === 'bad') no = 'looks wrong';
  }
  if (no) why[no] = (why[no] ?? 0) + 1;
  else {
    passes.push({ id: s.id, title: i.title, kind: f.kind, look: r.look });
    k.passed.push(s);
  }
}
writeFileSync(`${OUT}_passes.json`, lines(passes));
writeFileSync(`${dir}/unread.txt`, unread.join('\n'));
const q = (v, p) => quantile(v, p).toFixed(3);
for (const [name, k] of Object.entries(kinds)) console.log(`${name}: drawn ${k.drawn}, numbers ${k.numbers}, pass ${k.passed.length}`, k.passed.length ? `outline ${q(k.passed.map((s) => s.outline), 0.5)}/${q(k.passed.map((s) => s.outline), 0.1)} color ${q(k.passed.map((s) => s.color), 0.5)}/${q(k.passed.map((s) => s.color), 0.9)}` : '');
console.log(`${passes.length} passes; kept as photos: ${JSON.stringify(why)}`);
