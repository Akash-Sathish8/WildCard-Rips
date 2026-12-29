/** Where the 3D items are: one folder a family, together one list. A JSON file and a line in its folder's _passes.json is all an item needs. */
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
export const passedItems = () => ITEM_DIRS.flatMap((d) => JSON.parse(readFileSync(`${d}_passes.json`, 'utf8')));
