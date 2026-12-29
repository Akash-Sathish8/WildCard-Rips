import { mkdirSync, writeFileSync } from 'node:fs';
import { cases } from './catalog.mjs';
import { photo } from './io.mjs';
import { fitCase } from '../lib/cases.mjs';
mkdirSync('three-items-cases', { recursive: true });
const ids = process.argv.slice(2);
for (const item of cases) {
  if (ids.length && !ids.includes(String(item.guess.id)))
    continue;
  const fit = fitCase(photo(item.photo), item, item.reading);
  const json = JSON.stringify(fit);
  if (Buffer.byteLength(json) > 15000)
    throw Error('over budget ' + fit.id);
  writeFileSync('three-items-cases/' + fit.id + '.json', json);
  console.log(item.guess.id, fit.kind, fit.flags.join(','), json.length, fit.tray?.pans.map(p => p[5]).join(' ') ?? '');
}
