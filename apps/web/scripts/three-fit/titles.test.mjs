import { expect, it } from 'vitest';
import { named, shownCheck, stillOld, unnamed } from '../three-titles.mjs';

const id = 'makeup-ysl-make-me-blush';
const names = { [id]: 'YSL "Make Me" Blush $& (84)' };

it('knows a title that is only the id', () => {
  for (const t of [undefined, '', ' ', id, 'ysl-make-me-blush']) expect(unnamed(id, t), String(t)).toBe(true);
  for (const t of ['YSL Make Me Blush', 'Dune']) expect(unnamed(id, t), t).toBe(false);
});

it('takes the name from the catalog and leaves the rest of the file as it was', () => {
  for (const [from, to] of [
    [`{"v":1,"id":"${id}","title":"${id}","k":1.0}`, `{"v":1,"id":"${id}","title":${JSON.stringify(names[id])},"k":1.0}`],
    [`{"v":1,"id":"${id}"}`, `{"title":${JSON.stringify(names[id])},"v":1,"id":"${id}"}`],
  ])
    expect(named({ id, json: from, entry: { id } }, names)).toEqual({ json: to, title: names[id] });
});

it('keeps a real title, and never invents one', () => {
  const real = `{"id":"${id}","title":"Blush"}`;
  expect(named({ id, json: real, entry: { id, title: 'Blush' } }, names)).toBeNull();
  expect(named({ id, json: real, entry: { id, title: id } }, names)?.title).toBe('Blush');
  expect(named({ id, json: `{"id":"${id}"}`, entry: { id } }, {})).toBeUndefined();
});

it('finds an accepted item the site would skip, and never counts one that is not accepted', () => {
  const marks = [['a', 'pass'], ['b', 'photo'], ['c', 'photo'], ['d', 'pass']];
  expect(shownCheck(marks, ['a', 'b'])).toEqual({ hidden: ['b: "photo"'], uncounted: ['d'] });
});

it('knows a repaired item from the faulty one it was made after', () => {
  expect(stillOld({ at: 9, version: 'a' }, 10, [])).toBe(true);
  expect(stillOld({ at: 11, version: 'a' }, 10, ['a'])).toBe(true);
  expect(stillOld({ at: 11, version: 'b' }, 10, ['a'])).toBe(false);
});
