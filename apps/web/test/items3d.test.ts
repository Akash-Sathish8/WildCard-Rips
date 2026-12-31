import groups from '../src/features/three/joker.json';
import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { forSite, itemFile, ownFiles, passedItems } from '../scripts/three-items.mjs';

vi.mock('virtual:models', async () => {
  const { packModels } = await import('../src/art/modelIndex');
  return { default: packModels([{ id: 'a-perfume-100', hash: 'Ab12' }, { id: 'lego-a-set', hash: 'Cd34', box: true }, { id: 'wildcard-gift', hash: 'Ef56' }]) };
});
const { packModels, readModels } = await import('../src/art/modelIndex');
const { frontOf, modelOf, stillOf } = await import('../src/art/items3d');

const SRC = new URL('../src/', import.meta.url).pathname;
const code = globSync('**/*.{ts,tsx,css}', { cwd: SRC }).map((f) => ({ f, text: readFileSync(SRC + f, 'utf8') }));
const files = (has: RegExp, not: RegExp) => code.filter(({ f, text }) => !not.test(f) && has.test(text)).map(({ f }) => f);

describe('items are seen as their 3D models only', () => {
  it("nothing but art/items3d.ts reads an item's photo", () => {
    expect(files(/imageUrl/, /^(art\/items3d\.ts|api\/types\.ts)$/)).toEqual([]);
    expect(files(/img\.ripwildcard\.com|dev-img|\/bottles\//, /^$/)).toEqual([]);
  });

  it("an item's own files are the skins and meshes its JSON names, and nothing else", () => {
    const json = JSON.stringify({ id: 'a-b', photo: 'a-b.webp', skin: { file: 'a-b.skin.webp', back: 'a-b-back.skin.webp' }, scan: { file: 'a-b.mesh.bin' }, built: { skin: 'a-b.set.skin.webp' }, other: '../a-b.skin.webp' });
    expect(ownFiles('a-b', json)).toEqual(['a-b-back.skin.webp', 'a-b.mesh.bin', 'a-b.set.skin.webp', 'a-b.skin.webp']);
  });
  it('the only picture of a product is the skin of its model', () => {
    const paths = code.filter(({ f }) => f.startsWith('art/three/')).flatMap(({ text }) => text.match(/[^\s'"`]*\.(webp|png|jpe?g)\b/g) ?? []);
    expect(paths.filter((p) => !p.replaceAll('\\', '').endsWith('.skin.webp') && !p.startsWith('/img/brand/'))).toEqual([]);
  });

  it('an address names its model; an item without one is the gift box', () => {
    const item = { imageUrl: 'https://img.example/bottles/dev/a-perfume-100.0123456789.webp' };
    expect(modelOf(item)).toBe('a-perfume-100');
    expect(stillOf(item)).toBe('/assets/stills/a-perfume-100.Ab12.webp');
    expect(stillOf(item, 'small')).toBe('/assets/stills/a-perfume-100.Ab12.s.webp');
    expect(stillOf(item, 'boxed')).toBe(stillOf(item));
    for (const none of [null, undefined]) expect(stillOf(none)).toBeNull();
    for (const other of [{ imageUrl: null }, { imageUrl: 'https://img.example/dev/other.0123456789.webp' }]) {
      expect(modelOf(other)).toBeNull();
      expect(stillOf(other)).toBe('/assets/stills/wildcard-gift.Ef56.webp');
    }
    expect(passedItems().some(({ id }) => id === 'wildcard-gift')).toBe(true);
    expect(frontOf([{ imageUrl: null }, item])).toBe(item);
  });

  it('a LEGO set comes out of a rip in its box, and is out of it everywhere else', () => {
    const set = { imageUrl: 'https://img.example/dev/lego-a-set.0123456789.webp' };
    expect(stillOf(set, 'boxed')).toBe('/assets/stills/lego-a-set.Cd34.b.webp');
    expect(stillOf(set)).toBe('/assets/stills/lego-a-set.Cd34.webp');
  });

  it('the list in the first download finds every model, in a fraction of its names', () => {
    const all = passedItems().map((i, n) => ({ id: i.id, hash: n.toString(36).toUpperCase(), box: n % 7 === 0 }));
    const packed = packModels(all);
    const find = readModels(packed);
    expect(all.filter((m) => { const got = find(m.id); return got?.hash !== m.hash || got.box !== m.box; })).toEqual([]);
    expect(find('no-such-model')).toBeNull();
    expect(packed.length).toBeLessThanOrEqual(all.length * 9 + 200);
    expect(() => packModels([all[0]!, all[0]!])).toThrow(/twice/);
  });

  it('a category where everything has a model is one line, whatever it holds', () => {
    const find = readModels(packModels([{ id: 'golf-ball', hash: 'Ab12' }, { id: 'lego-a-set', hash: 'Cd34', box: true }], [{ prefix: 'g-', hash: 'ef5678' }]));
    expect(find('g-hori-stick')).toEqual({ hash: 'ef5678', box: false });
    expect(find('golf-ball')).toEqual({ hash: 'Ab12', box: false });
    expect(find('lego-a-set')).toEqual({ hash: 'Cd34', box: true });
    expect(readModels(packModels([]))('g-hori-stick')).toBeNull();
  });

  it('a list with one model, or far between, is read the same', () => {
    for (const n of [1, 2, 3, 40]) {
      const few = Array.from({ length: n }, (_, i) => ({ id: `model-${n}-${i}`, hash: i % 2 ? 'a' : 'Zz9000', box: i % 3 === 0 }));
      const find = readModels(packModels(few));
      expect(few.map((m) => ({ id: m.id, ...find(m.id) }))).toEqual(few);
      expect(find('no-such-model')).toBeNull();
    }
    expect(readModels(packModels([]))('model')).toBeNull();
  });

  it('the Joker gallery contains all new models and only renderable items', () => {
    expect(groups.map(g => [g.label, g.items.length])).toEqual([['Colognes', 11], ['Perfumes', 13], ['Golf', 12]]);
    const ids = groups.flatMap((group) => group.items.map((item) => item.id));
    const models = new Set(passedItems().map((item) => item.id));
    const additions = JSON.parse(readFileSync(new URL('../three-items-joker/_passes.json', import.meta.url), 'utf8')) as { id: string }[];
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !models.has(id))).toEqual([]);
    expect(additions.filter(({ id }) => !ids.includes(id))).toEqual([]);
  });

  it('every shape has a size, and the site carries no working notes or links', () => {
    const files = passedItems().map(({ id }) => ({ id, json: readFileSync(itemFile(`${id}.json`)!, 'utf8') }));
    expect(files.filter(({ json }) => /NaN|Infinity/.test(json)).map((f) => f.id)).toEqual([]);
    const shipped = files.map(({ id, json }) => ({ id, was: json, json: forSite(json) }));
    expect(shipped.filter(({ json }) => /https?:|\w\.(com|net|org|co)\b|photos[\w-]*\/|"(guess|farGuess|notes?|photo(Note|Fix)|references?|repairs?|cutout|omissions|selection|source)":|"(from|by)":"[^"]* |"guesses":\{[^}]*"[^"]* [^"]*"/i.test(json)).map((f) => f.id)).toEqual([]);
    // Nothing that is drawn went with them.
    expect(shipped.filter(({ id, was, json }) => ownFiles(id, json).join() !== ownFiles(id, was).join()).map((f) => f.id)).toEqual([]);
  }, 60_000); // It reads all of them.

  // What anyone can own: a product with a picture has a model.
  it('every product in the catalog has a model', () => {
    const { images } = JSON.parse(readFileSync(new URL('../../../docs/bottle-images.json', import.meta.url), 'utf8')) as { images: Record<string, unknown> };
    const have = new Set(passedItems().map((i) => i.id));
    const ids = new Set(JSON.stringify(images).match(/[\w-]+(?=\.[0-9a-f]{10}\.webp)/g));
    expect(ids.size).toBeGreaterThan(1500);
    expect([...ids].filter((id) => !have.has(id))).toEqual([]);
  });

  it('a bottle cut from its own measures names its skin, so that it ships', () => {
    const cut = passedItems().filter(({ id }) => 'chisel' in JSON.parse(readFileSync(itemFile(`${id}.json`)!, 'utf8')));
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.filter(({ id }) => !ownFiles(id).includes(`${id}.skin.webp`))).toEqual([]);
  });

  it('every item that passed has its file, once', () => {
    const ids = passedItems().map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !itemFile(`${id}.json`))).toEqual([]);
  });

  it('How it works shows items that have a model', () => {
    const loop = code.find(({ f }) => f.endsWith('VaultLoop.tsx'))!.text;
    const ids = [...loop.matchAll(/^ {2}round\('([\w-]+)'/gm)].map((m) => m[1]);
    expect(ids).toHaveLength(3);
    const passed = new Set(passedItems().map((i) => i.id));
    expect(ids.filter((id) => !passed.has(id!))).toEqual([]);
  });
});
