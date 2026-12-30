/**
 * Lists the items on the live site that have no 3D model; fails if there are any.
 *   pnpm --filter @rip/web three:live [https://api.ripwildcard.com]
 */
import { passedItems } from './three-items.mjs';

const API = process.argv[2] ?? 'https://api.ripwildcard.com';
const get = async (path) => {
  const r = await fetch(API + path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
const have = new Set(passedItems().map((i) => i.id));
const idOf = (url) => (url ?? '').split('/').pop().split('.')[0];
const { packs } = await get('/packs');
const seen = new Set();
const missing = new Map();
for (const p of packs) {
  const { odds } = await get(`/packs/${p.id}`).then((d) => d.pack ?? d);
  if (!odds?.length) throw new Error(`${p.slug}: no items listed`);
  for (const { item } of odds) {
    const id = idOf(item.imageUrl);
    seen.add(id || item.title);
    if (!have.has(id)) missing.set(id || item.title, `${p.slug}\t${id || '(no address)'}\t${item.title}`);
  }
}
for (const line of missing.values()) console.log(line);
console.log(`${packs.length} packs, ${seen.size} items: ${missing.size ? `${missing.size} without a 3D model` : 'every one has a 3D model'}.`);
process.exit(missing.size ? 1 : 0);
