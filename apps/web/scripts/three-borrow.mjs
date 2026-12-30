/**
 * Pictures for a pull request's preview: the skins, meshes and stills that git doesn't keep, copied from
 * the live site, which already serves them all. A model that isn't live yet stays without its picture.
 *   node scripts/three-borrow.mjs https://ripwildcard.com
 * Never for a production build: that one needs every file, checked (scripts/three-assets.mjs pull).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { itemFile, ownFiles, passedItems } from './three-items.mjs';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const AT_ONCE = 32;

/** What the live site has of these items: each file's address there and its place here. */
function wanted(items, stills) {
  return items.flatMap(({ id, folder, own }) => {
    const still = stills[id];
    return [
      ...own.map((f) => ({ id, from: `/three-items/${f}`, to: `${folder}/${f}` })),
      ...(still ? ['', '.s', ...(still.box ? ['.b'] : [])] : []).map((s) => ({ id, still: true, from: `/assets/stills/${id}.${still.hash}${s}.webp`, to: `three-stills/${id}${s}.webp` })),
    ];
  });
}

/** Copies them. An item with a still missing is left out of the index: its tile stays blank, its 3D model still opens. */
export async function borrow(site, items, web = WEB, get = fetch) {
  const ask = async (path) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await get(site + path, { signal: AbortSignal.timeout(20_000) });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`${path}: ${res.status}`);
        // The site may answer an unknown address with its page: that isn't the file.
        if (res.headers.get('content-type')?.startsWith('text/html')) return null;
        return Buffer.from(await res.arrayBuffer());
      } catch (err) {
        if (attempt === 3) throw err;
      }
    }
  };
  const list = await ask('/three-items/_stills.json');
  if (!list) return { got: 0, without: items.length };
  const stills = JSON.parse(list);
  const files = wanted(items, stills).filter((f) => !existsSync(join(web, f.to)));
  const bad = new Set();
  let got = 0;
  const next = files.values();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const f of next) {
      const body = await ask(f.from);
      if (!body) {
        if (f.still) bad.add(f.id);
        continue;
      }
      mkdirSync(dirname(join(web, f.to)), { recursive: true });
      writeFileSync(join(web, f.to), body);
      got++;
    }
  }));
  const index = Object.fromEntries(items.filter(({ id }) => stills[id] && !bad.has(id)).map(({ id }) => [id, stills[id]]));
  mkdirSync(join(web, 'three-stills'), { recursive: true });
  writeFileSync(join(web, 'three-stills/_index.json'), JSON.stringify(index));
  return { got, without: items.length - Object.keys(index).length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = process.argv[2];
  if (!/^https:\/\/[\w.-]+$/.test(site ?? '')) throw new Error('three-borrow.mjs https://<the live site>');
  // A checkout with its own stills must keep them: this would replace their index.
  if (existsSync(join(WEB, 'three-stills/_index.json'))) throw new Error('This checkout already has its stills.');
  const items = passedItems().map(({ id }) => ({ id, folder: dirname(itemFile(`${id}.json`)).split('/').pop(), own: ownFiles(id) }));
  const { got, without } = await borrow(site, items);
  console.log(`${got} files copied from ${site}; ${without} of ${items.length} items are without a picture.`);
}
