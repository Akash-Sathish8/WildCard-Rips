import { describe, expect, it } from 'vitest';
import type { OddsRow } from '../src/api/types';
import { mostLikely } from '../src/features/packs/likely';

const pool = (...rows: [cents: number, weight: number][]) => rows.map(([v, weight]) => ({ weight, item: { fmvCents: String(v) } as OddsRow['item'] }));

describe('Most likely, from the published odds', () => {
  it('is the tightest range with most of the pulls, not the average and not the top', () => {
    expect(mostLikely(pool([1_100, 40], [1_400, 36], [2_500, 20], [90_000, 4]))).toMatchObject({ range: '$11 to $14', share: '76.0%' });
  });
  it('says the low end when that is where most pulls are', () => {
    expect(mostLikely(pool([500, 70], [25_000, 20], [90_000, 10]))).toMatchObject({ range: '$5', share: '70.0%' });
  });
  it('counts everything inside the range as written, and only that', () => {
    // $11.50 to $13.20 is written $11 to $14: the $13.90 item is inside it, the $14.10 one is not.
    expect(mostLikely(pool([1_150, 40], [1_320, 30], [1_390, 5], [1_410, 25]))).toMatchObject({ range: '$13 to $15', share: '60.0%' });
    expect(mostLikely(pool([1_150, 60], [1_320, 30], [1_410, 10]))).toMatchObject({ range: '$11 to $12', share: '60.0%' });
  });
  it('ignores what cannot be pulled, and never rounds a share up', () => {
    expect(mostLikely(pool([1_000, 2], [5_000, 1], [99_900, 0]))).toMatchObject({ range: '$10', share: '66.6%' });
    expect(mostLikely([])).toBeNull();
  });
});
