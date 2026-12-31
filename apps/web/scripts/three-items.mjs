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

/** Notes for whoever fits the item (how it was made, what was guessed, what it was compared with) and links to where: nothing draws them, so the site doesn't carry them. A tube's `guesses` are measures, and are drawn. */
const NOTES = /^(guess|notes?|photoNote|photoFix|(sideR|r)eferences?|repairs|source|ageSource)$/;
export const forSite = (json) => JSON.stringify(JSON.parse(json, (key, v) => (NOTES.test(key) || (key === 'guesses' && (Array.isArray(v) || typeof v === 'string')) || (typeof v === 'string' && /^https?:/.test(v)) ? undefined : v)));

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
/** The items a build carries: all that passed, less those categories' in production. */
export const shippedItems = (production) => listed(ITEM_DIRS.filter((d) => !production || !OFF_BY_DEFAULT.some((c) => d.endsWith(`/three-items-${c}/`))));
