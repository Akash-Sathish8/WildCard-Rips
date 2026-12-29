/** Live perfumes and wallets with a local photo. The public list is fetched once and kept in the temp folder. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const HERE = new URL('..', import.meta.url).pathname;
export const OUT = new URL('../../../three-items/', import.meta.url).pathname;
export const PHOTOS = process.env.THREE_PHOTOS ?? '/Users/akashsathish/Code/wildcard/rip-platform-fixes/apps/ios/Rip/Resources/BottlesDev/';
const CACHE = process.env.THREE_CATALOG ?? join(tmpdir(), 'wildcard-three-catalog.json');
const API = 'https://api.ripwildcard.com';

export async function listItems(categories = ['fragrances', 'wallets']) {
  if (!existsSync(CACHE)) {
    const get = async (p) => {
      const r = await fetch(API + p);
      if (!r.ok) throw new Error(`${p} ${r.status}`);
      return r.json();
    };
    const packs = await get('/packs');
    const all = new Map();
    for (const d of await Promise.all((packs.packs ?? packs).map((p) => get(`/packs/${p.id}`)))) for (const { item: i } of (d.pack ?? d).odds) if (i.imageUrl) all.set(i.imageUrl, { title: i.title, category: i.categoryId, image: i.imageUrl, heightCm: i.display?.heightCm ?? null, facts: Object.fromEntries((i.facts ?? []).map((f) => [f.label, f.value])) });
    writeFileSync(CACHE, JSON.stringify([...all.values()]));
  }
  const seen = new Map();
  for (const i of JSON.parse(readFileSync(CACHE, 'utf8'))) {
    if (!categories.includes(i.category)) continue;
    const id = i.image.split('/').pop().replace(/\.[0-9a-f]{10}\.webp$/, '');
    if (existsSync(`${PHOTOS}${id}.webp`)) seen.set(id, { id, photo: `${PHOTOS}${id}.webp`, ...i });
  }
  return [...seen.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** The same shuffle every time for a given seed. */
export function shuffle(list, seed = 7) {
  const a = [...list];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
