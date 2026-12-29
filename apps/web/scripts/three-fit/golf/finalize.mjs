// After reviewing the full sheets, strip failed candidates from the shipped items.
// Keep their original render measurements in out/scores.json.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { verdict } from '../lib/verdict.mjs';

const dir = 'three-items-golf/';
const files = readdirSync(dir).filter(f => f.endsWith('.json'));
const scores = new Map(JSON.parse(readFileSync('../../out/scores.json')).map(row => [row.id, row]));
if (scores.size !== files.length) throw Error('Expected scores for the complete family');
const rejected = [];
for (const file of files) {
  const item = JSON.parse(readFileSync(dir + file));
  const row = scores.get(item.id);
  if (!row || item.title !== row.title) throw Error('Missing result for ' + file);
  if (!item.model) continue;
  if (row.outline == null || row.verdict !== verdict(row, row.risk)) throw Error('Incomplete render for ' + file);
  if (row.verdict === 'pass') continue;
  delete item.model;
  item.flags = row.risk.length ? row.risk : ['render below threshold'];
  rejected.push([file, JSON.stringify(item)]);
}
for (const [file, data] of rejected) writeFileSync(dir + file, data);
console.log(rejected.length, 'candidates returned to photos');
