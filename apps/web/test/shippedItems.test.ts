import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { itemFile, OFF_BY_DEFAULT, passedItems, shippedItems } from '../scripts/three-items.mjs';

const categoryOf = (id: string) => (JSON.parse(readFileSync(itemFile(`${id}.json`)!, 'utf8')) as { category?: string }).category;

it('a production build has no 3D item of a category that is off by default; every other build has them all', () => {
  const all = passedItems();
  const hidden = all.filter((i) => OFF_BY_DEFAULT.includes(categoryOf(i.id) ?? ''));
  for (const category of OFF_BY_DEFAULT) expect(hidden.some((i) => categoryOf(i.id) === category), category).toBe(true);
  expect(shippedItems(true)).toEqual(all.filter((i) => !hidden.includes(i)));
  expect(shippedItems(false)).toEqual(all);
});
