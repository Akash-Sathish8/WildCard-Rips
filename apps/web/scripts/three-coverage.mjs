/**
 * Lists the items that have no 3D model; fails if there are any.
 *   pnpm --filter @rip/web three:coverage --live     every item in every pack on sale, on the real site: its model is
 *                                                    listed and every file of it is served (description, skins, mesh, stills)
 *   pnpm --filter @rip/web three:coverage --live --all    every item with a model here, on sale or not: run it before
 *                                                    switching a hidden category on (2026-12-31: Gaming was on before
 *                                                    the site had its models)
 *   pnpm --filter @rip/web three:coverage --shelf    what is on sale, against the models a production build from here ships
 *   pnpm --filter @rip/web three:coverage <catalog.json>
 * The catalog: a list of { title, category, image } (image: the item's photo address, which names it).
 * Needs nothing installed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { passedItems, shippedItems } from './three-items.mjs';

const API = process.env.COVERAGE_API ?? 'https://api.ripwildcard.com';
const SITE = process.env.COVERAGE_SITE ?? 'https://ripwildcard.com';
const TRIES = 5;
const AT_ONCE = 24;

const file = process.argv[2];
if (!file) {
  console.error('Usage: three:coverage --live [--all] | --shelf | <catalog.json>');
  process.exit(2);
}
const idOf = (image) => (image ?? '').split('/').pop().split('.')[0];

/** A file's bytes, or why not. A missing one can be answered with the app's page and a 200: `type` tells. */
async function get(url, type) {
  for (let n = 1; ; n++) {
    let why;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      const bytes = Buffer.from(await r.arrayBuffer());
      const got = r.headers.get('content-type') ?? '';
      if (r.ok && type.test(got) && bytes.length) return { bytes };
      why = r.ok ? `${bytes.length} bytes of ${got || 'no type'}` : `HTTP ${r.status}`;
    } catch (e) {
      why = String(e.cause?.code ?? e.message);
    }
    if (n === TRIES) return { why };
    await new Promise((r) => setTimeout(r, 500 * n));
  }
}
async function json(url) {
  const { bytes, why } = await get(url, /json/);
  if (why) throw new Error(`${url}: ${why}`);
  return JSON.parse(bytes);
}
/** Each of `list`, a few at a time. */
async function each(list, work) {
  const left = [...list];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (left.length) await work(left.shift());
  }));
}

/** Everything anyone can pull now, by its model's name. No odds are looked at: listed is enough. */
async function shelf() {
  const { packs } = await json(`${API}/packs`);
  if (!packs.length) throw new Error('No packs on sale: nothing was checked');
  const items = new Map();
  await each(packs, async (pack) => {
    const { odds, poolSize } = await json(`${API}/packs/${pack.id}`);
    if (!odds.length || odds.length !== poolSize) throw new Error(`${pack.slug}: ${odds.length} of its ${poolSize} items are listed`);
    for (const { item } of odds) items.set(idOf(item.imageUrl) || item.id, { title: item.title, category: item.categoryId, image: item.imageUrl });
  });
  console.log(`${packs.length} packs on sale, ${items.size} different items.`);
  return [...items.values()];
}

/** What of an item's model the site doesn't serve. */
async function unserved(id, still) {
  const faults = [];
  const want = async (path, type) => {
    const { bytes, why } = await get(`${SITE}${path}`, type);
    if (why) faults.push(`${path}: ${why}`);
    return bytes;
  };
  const described = await want(`/three-items/${id}.json`, /json/);
  const own = new Set([...(described?.toString() ?? '').matchAll(/"([\w-]+(?:\.\w+)?\.(?:skin\.webp|rear\.webp|mesh\.bin))"/g)].map((m) => m[1]));
  for (const f of own) await want(`/three-items/${f}`, f.endsWith('.webp') ? /image\/webp/ : /octet-stream/);
  if (!still) faults.push('it has no still');
  else for (const s of ['', '.s', ...(still.box ? ['.b'] : [])]) await want(`/assets/stills/${id}.${still.hash}${s}.webp`, /image\/webp/);
  return faults;
}

const live = file === '--live';
const shelved = file === '--shelf';
const all = live && process.argv.includes('--all');
const have = new Set((live ? await json(`${SITE}/three-items/_passes.json`) : shelved ? shippedItems(true) : passedItems()).map((i) => i.id));
// INIT_CWD: where pnpm was called from.
const items = all ? passedItems().map(({ id, title }) => ({ title, category: id.split('-')[0], image: id })) : live || shelved ? await shelf() : JSON.parse(readFileSync(resolve(process.env.INIT_CWD ?? '.', file), 'utf8'));
const missing = items.filter((i) => !have.has(idOf(i.image)));
for (const i of missing) console.log(`${i.category}\t${idOf(i.image) || '(no photo address)'}\t${i.title}`);
const by = Object.entries(Object.groupBy(missing, (i) => i.category)).map(([c, l]) => `${c} ${l.length}`);
console.log(`${items.length - missing.length} of ${items.length} items have a 3D model${missing.length ? `; missing: ${by.join(', ')}` : ''}.`);

let broken = 0;
if (live) {
  const stills = await json(`${SITE}/three-items/_stills.json`);
  await each(items.filter((i) => have.has(idOf(i.image))), async (i) => {
    const faults = await unserved(idOf(i.image), stills[idOf(i.image)]);
    if (!faults.length) return;
    broken++;
    console.log(`BROKEN\t${i.category}\t${i.title}\n${faults.map((f) => `  ${f}`).join('\n')}`);
  });
  console.log(broken ? `${broken} models are listed but not all there.` : 'Every file of every one of them is served.');
}
process.exit(missing.length || broken ? 1 : 0);
