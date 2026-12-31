import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { packModels, readModels } from '../src/art/modelIndex';
import { comesBoxed, FAMILIES, itemFile, namedStills, OFF_BY_DEFAULT, passedItems, shippedItems } from '../scripts/three-items.mjs';

const categoryOf = (id: string) => (JSON.parse(readFileSync(itemFile(`${id}.json`)!, 'utf8')) as { category?: string }).category;

it('a production build has no 3D item of a category that is off by default; every other build has them all', () => {
  const all = passedItems();
  const hidden = all.filter((i) => OFF_BY_DEFAULT.includes(categoryOf(i.id) ?? ''));
  for (const category of OFF_BY_DEFAULT) expect(hidden.some((i) => categoryOf(i.id) === category), category).toBe(true);
  expect(shippedItems(true)).toEqual(all.filter((i) => !hidden.includes(i)));
  expect(shippedItems(false)).toEqual(all);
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

it('a production build knows no model of a category that is off, even one whose short key is another item\'s', () => {
  const shipped = shippedItems(true);
  const { families } = namedStills({}, shipped);
  const modelOf = readModels(packModels(shipped.map(({ id }) => ({ id, hash: 'aB3' })), families));
  const off = passedItems().filter((i) => !shipped.includes(i) && !shipped.some((s) => s.id === i.id));
  expect(off.length).toBeGreaterThan(0);
  expect(off.filter(({ id }) => modelOf(id))).toEqual([]);
  expect(shipped.filter(({ id }) => !modelOf(id))).toEqual([]);
});
