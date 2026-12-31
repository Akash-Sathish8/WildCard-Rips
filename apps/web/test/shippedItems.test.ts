import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { packModels, readModels } from '../src/art/modelIndex';
import { comesBoxed, FAMILIES, itemFile, HELD_BACK, namedStills, passedItems, shippedItems } from '../scripts/three-items.mjs';

const categoryOf = (id: string) => (JSON.parse(readFileSync(itemFile(`${id}.json`)!, 'utf8')) as { category?: string }).category;

it('a production build has no 3D item of a category held back; every other build has them all', () => {
  const all = passedItems();
  const hidden = all.filter((i) => categoryOf(i.id) === 'gaming');
  expect(hidden.length).toBeGreaterThan(0);
  expect(shippedItems(true, ['gaming'])).toEqual(all.filter((i) => !hidden.includes(i)));
  expect(shippedItems(false, ['gaming'])).toEqual(all);
});

it('the live site knows the model of every Gaming prize, all with one hash for their stills', () => {
  expect(HELD_BACK).not.toContain('gaming');
  const shipped = shippedItems(true);
  const drawn = Object.fromEntries(shipped.map(({ id }) => [id, { hash: 'aB3' }]));
  const { families } = namedStills(drawn, shipped);
  const modelOf = readModels(packModels(shipped.filter(({ id }) => !id.startsWith(FAMILIES.gaming!)).map(({ id }) => ({ id, hash: 'aB3' })), families));
  const { products } = JSON.parse(readFileSync(new URL('../../../packages/categories/gaming/data/catalog.json', import.meta.url), 'utf8')) as { products: Record<string, unknown> };
  const ids = new Set(shipped.map(({ id }) => id));
  expect(Object.keys(products).filter((key) => !ids.has(key) || modelOf(key)?.hash !== families[0]!.hash)).toEqual([]);
});

it("a family's names are its category's alone, none in a box of its own", () => {
  for (const [category, prefix] of Object.entries(FAMILIES)) {
    for (const { id } of passedItems()) expect(id.startsWith(prefix), id).toBe(categoryOf(id) === category);
    expect(passedItems().filter(({ id }) => id.startsWith(prefix) && comesBoxed(id))).toEqual([]);
  }
});

it("a family's stills share one hash, a new one when any of them changes", () => {
  const items = [{ id: 'g-a' }, { id: 'g-b' }, { id: 'cup' }];
  const drawn = { 'g-a': { hash: 'aaa' }, 'g-b': { hash: 'bbb' }, cup: { hash: 'ccc' } };
  const { named, families } = namedStills(drawn, items);
  expect(families).toEqual([{ prefix: 'g-', hash: named['g-a']!.hash }]);
  expect(families[0]!.hash).toMatch(/^[a-z0-9]{6}$/);
  expect(named['g-b']).toEqual(named['g-a']);
  expect(named.cup).toEqual({ hash: 'ccc' });
  expect(namedStills({ ...drawn, 'g-b': { hash: 'new' } }, items).families[0]!.hash).not.toBe(families[0]!.hash);
  expect(namedStills(drawn, [{ id: 'cup' }])).toEqual({ named: drawn, families: [{ prefix: 'g-', hash: '' }] });
});

it('a production build knows no model of a category held back, even one whose short key is another item\'s', () => {
  const shipped = shippedItems(true, ['gaming']);
  const { families } = namedStills({}, shipped);
  const modelOf = readModels(packModels(shipped.map(({ id }) => ({ id, hash: 'aB3' })), families));
  const off = passedItems().filter((i) => !shipped.includes(i) && !shipped.some((s) => s.id === i.id));
  expect(off.length).toBeGreaterThan(0);
  expect(off.filter(({ id }) => modelOf(id))).toEqual([]);
  expect(shipped.filter(({ id }) => !modelOf(id))).toEqual([]);
});
