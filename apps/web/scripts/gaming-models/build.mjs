/**
 * Writes three-items-gaming/*.json from the models in sets/: node scripts/gaming-models/build.mjs [set …]
 * Each set's default export is { <the id it was modelled under>: model }; keys.json gives that product's key in
 * the catalog (absent: the id is the key). With a set named, only its items are written;
 * without, everything is, with the list (_passes.json), and what isn't in the catalog any more is removed.
 */
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const OUT = at('../../three-items-gaming/');
const { products } = JSON.parse(readFileSync(at('../../../../packages/categories/gaming/data/catalog.json'), 'utf8'));
/** Not built yet (waiting.json). */
const waiting = new Set(JSON.parse(readFileSync(at('waiting.json'), 'utf8')));
const keys = JSON.parse(readFileSync(at('keys.json'), 'utf8'));
const only = process.argv.slice(2);
/** Products found but not in the catalog yet: a set can be built and looked at, a full build leaves them out. */
if (only.length) for (const [id, product] of Object.entries(JSON.parse(readFileSync(at('candidates.json'), 'utf8')))) products[id] ??= { product };
const tidy = (_, v) => (typeof v === 'number' ? +v.toFixed(4) : v);
const done = new Map();
for (const file of readdirSync(at('sets/')).filter((f) => f.endsWith('.mjs') && (!only.length || only.includes(f.slice(0, -4)))).sort()) {
  for (const [made, gaming] of Object.entries((await import(`./sets/${file}`)).default)) {
    const id = keys[made] ?? made;
    if (!products[id]) { console.log(`not in the catalog, left out: ${id} (${file})`); continue; }
    if (waiting.has(id) && !only.length) continue;
    if (done.has(id)) throw new Error(`${id} is in ${done.get(id).file} and ${file}`);
    if (JSON.stringify(gaming).includes('null')) throw new Error(`${id}: a number is missing (null or NaN)`);
    done.set(id, { file, title: products[id].product });
    writeFileSync(`${OUT}${id}.json`, `${JSON.stringify({ v: 1, id, category: 'gaming', title: products[id].product, gaming }, tidy)}\n`);
  }
}
if (!only.length) {
  for (const f of readdirSync(OUT)) if (f.endsWith('.json') && f !== '_passes.json' && !done.has(f.slice(0, -5))) rmSync(OUT + f);
  writeFileSync(`${OUT}_passes.json`, `${JSON.stringify([...done].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, { title }]) => ({ id, title })), null, 1)}\n`);
  const missing = Object.keys(products).filter((id) => !done.has(id) && !waiting.has(id));
  console.log(`${done.size} of ${Object.keys(products).length} gaming products have a model, ${waiting.size} are held${missing.length ? `; missing: ${missing.join(' ')}` : ''}`);
} else console.log(`${done.size} models written`);
