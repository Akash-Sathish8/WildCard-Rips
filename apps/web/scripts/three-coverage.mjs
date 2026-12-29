/**
 * Lists the items on sale that have no 3D model; fails if there are any.
 *   pnpm --filter @rip/web three:coverage <catalog.json>
 * The catalog: a list of { title, category, image } (image: the item's photo address, which names it).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { passedItems } from './three-items.mjs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: three:coverage <catalog.json>');
  process.exit(2);
}
const have = new Set(passedItems().map((i) => i.id));
// INIT_CWD: where pnpm was called from.
const items = JSON.parse(readFileSync(resolve(process.env.INIT_CWD ?? '.', file), 'utf8'));
const idOf = (image) => (image ?? '').split('/').pop().split('.')[0];
const missing = items.filter((i) => !have.has(idOf(i.image)));
for (const i of missing) console.log(`${i.category}\t${idOf(i.image) || '(no photo address)'}\t${i.title}`);
const by = Object.entries(Object.groupBy(missing, (i) => i.category)).map(([c, l]) => `${c} ${l.length}`);
console.log(`${items.length - missing.length} of ${items.length} items have a 3D model${missing.length ? `; missing: ${by.join(', ')}` : ''}.`);
process.exit(missing.length ? 1 : 0);
