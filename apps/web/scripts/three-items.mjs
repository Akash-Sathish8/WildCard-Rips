/** Where the 3D items are: one folder a family, together one list. A JSON file and a line in its folder's _passes.json is all an item needs. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('..', import.meta.url));
export const ITEM_DIRS = readdirSync(WEB)
  .filter((d) => /^three-items(-\w+)*$/.test(d) && existsSync(`${WEB}${d}/_passes.json`))
  .sort()
  .map((d) => `${WEB}${d}/`);

/** An item's file: `<id>.json`, or one of its own files below. */
export const itemFile = (name) => ITEM_DIRS.map((d) => d + name).find((f) => existsSync(f));

/** The skins and meshes an item's JSON names (`<id>….skin.webp`, `<id>….mesh.bin`): beside it, not in git. */
export function ownFiles(id, json = readFileSync(itemFile(`${id}.json`), 'utf8')) {
  const found = new Set();
  JSON.parse(json, (_, v) => {
    if (typeof v === 'string' && v.startsWith(id) && OWN_FILE.test(v)) found.add(v);
    return v;
  });
  return [...found].sort();
}
export const OWN_FILE = /^[\w-]+(\.\w+)?\.(?:skin\.webp|rear\.webp|mesh\.bin)$/;

/** Comes in a box of its own, that is swiped away: it has a still in it too. */
export const comesBoxed = (id) => JSON.parse(readFileSync(itemFile(`${id}.json`), 'utf8')).category === 'lego';

/** @returns {{ id: string, title: string }[]} Every item that passed as a real render. */
export const passedItems = () => listed(ITEM_DIRS);
const listed = (dirs) => dirs.flatMap((d) => JSON.parse(readFileSync(`${d}_passes.json`, 'utf8')));

/**
 * Categories off by default in code (`defaultEnabled: false`; apps/api/test/categories.test.ts keeps the two
 * the same), each with its items in three-items-<category>. The live site carries nothing of them.
 */
export const OFF_BY_DEFAULT = ['gaming'];
/**
 * Categories whose every item has a model (their tests see to it), by how all their models' names start.
 * The first download has one line for each (src/art/modelIndex.ts), not one for every item.
 */
export const FAMILIES = { gaming: 'g-' };
/** What each still is called: its own hash, or its family's, which changes when any still in it does. `drawn`: three-stills/_index.json. */
export function namedStills(drawn, items) {
  const named = { ...drawn };
  const families = [];
  for (const prefix of Object.values(FAMILIES)) {
    const ids = items.map((i) => i.id).filter((id) => id.startsWith(prefix)).sort();
    if (!ids.length) continue;
    const hash = createHash('sha256').update(JSON.stringify(ids.map((id) => [id, drawn[id]?.hash]))).digest('hex').slice(0, 6);
    for (const id of ids) if (drawn[id]) named[id] = { ...drawn[id], hash };
    families.push({ prefix, hash });
  }
  return { named, families };
}

/** The items a build carries: all that passed, less those categories' in production. */
export const shippedItems = (production) => listed(ITEM_DIRS.filter((d) => !production || !OFF_BY_DEFAULT.some((c) => d.endsWith(`/three-items-${c}/`))));
