import { describe, expect, it } from 'vitest';
import type { PullView } from '../src/api/types';
import { categoriesIn, filterPulls, sortPulls } from '../src/lib/collectionSort';

const pull = (id: string, opts: { at: string; fmv: string; rarity: PullView['rarity']; cat?: string }) =>
  ({ id, createdAt: opts.at, rarity: opts.rarity, item: { fmvCents: opts.fmv, categoryId: opts.cat ?? 'fragrances' } }) as unknown as PullView;

const a = pull('a', { at: '2026-12-01T00:00:00Z', fmv: '5000', rarity: 'rare' });
const b = pull('b', { at: '2026-12-03T00:00:00Z', fmv: '1000', rarity: 'common', cat: 'colognes' });
const c = pull('c', { at: '2026-12-02T00:00:00Z', fmv: '9000', rarity: 'rare' });

describe('collection sort', () => {
  it('orders newest first', () => expect(sortPulls([a, b, c], 'recent').map((p) => p.id)).toEqual(['b', 'c', 'a']));
  it('orders by value', () => expect(sortPulls([a, b, c], 'value').map((p) => p.id)).toEqual(['c', 'a', 'b']));
  it('orders by rarity, then value', () => expect(sortPulls([a, b, c], 'rarity').map((p) => p.id)).toEqual(['c', 'a', 'b']));
  it('lists categories in first-seen order', () => expect(categoriesIn([a, b, c])).toEqual(['fragrances', 'colognes']));
  it('filters to a category, and falls back to all for one that is gone', () => {
    expect(filterPulls([a, b, c], 'colognes').map((p) => p.id)).toEqual(['b']);
    expect(filterPulls([a, b, c], 'gone')).toHaveLength(3);
  });
});
