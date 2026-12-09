// Port of ShelfLayoutTests (apps/ios/RipTests/RipTests.swift).
import { describe, expect, it } from 'vitest';
import { itemScale, MAX_SCALE, MINIMUM_SHELVES, perShelfFor, placesOf, ShelfMetrics, shelfCount, shelves, spanOf } from './shelfLayout';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('ShelfLayout', () => {
  it('items stand as tall as their category says, within what the shelf fits', () => {
    expect(itemScale(0.5)).toBe(0.5);
    expect(itemScale(3)).toBe(MAX_SCALE);
    expect(itemScale(0)).toBe(0.1);
    expect(itemScale(null)).toBeLessThan(1);
  });

  it('a collection fills shelves of four in order', () => {
    expect(shelves([])).toEqual([]);
    expect(shelves(range(3)).map((s) => s.length)).toEqual([3]);
    expect(shelves(range(4)).map((s) => s.length)).toEqual([4]);
    expect(shelves(range(5)).map((s) => s.length)).toEqual([4, 1]);
    expect(shelves(range(24)).map((s) => s.length)).toEqual([4, 4, 4, 4, 4, 4]);
    expect(shelves(range(23)).flat()).toEqual(range(23));
  });

  it('a new bottle moves nothing already on a shelf', () => {
    const few = shelves(range(6));
    const more = shelves(range(19));
    few.forEach((bottles, shelf) => expect(more[shelf]!.slice(0, bottles.length)).toEqual(bottles));
  });

  it('the wall always shows shelves', () => {
    expect(shelfCount(0)).toBe(MINIMUM_SHELVES);
    expect(shelfCount(5)).toBe(MINIMUM_SHELVES);
    expect(shelfCount(12)).toBe(3);
    expect(shelfCount(13)).toBe(4);
    expect(shelfCount(24)).toBe(6);
    expect(shelfCount(13, 8)).toBe(3);
  });

  it('holds 4 on phones and 6 to 8 on wide screens', () => {
    expect(perShelfFor(402)).toBe(4);
    expect(perShelfFor(768)).toBe(6);
    expect(perShelfFor(1024)).toBe(8);
    expect(perShelfFor(1440)).toBe(10);
  });

  it('the shelves scale with their width', () => {
    const cases: [number, number][] = [
      [320, 4],
      [402, 4],
      [440, 4],
      [720, 6],
      [1072, 8],
    ];
    for (const [width, per] of cases) {
      const m = new ShelfMetrics(width, per);
      expect(m.base).toBeGreaterThan(m.bay);
      expect(m.base).toBeLessThan(m.bay + m.topDepth);
      expect(m.rowHeight).toBeCloseTo(m.bay + m.topDepth + m.edge);
      let previousRight = 0;
      for (let place = 0; place < per; place++) {
        // The largest size, the worst case, in every place.
        const scale = MAX_SCALE;
        const c = m.center(place, scale);
        const left = c.x - m.bottleWidth(scale) / 2;
        const right = c.x + m.bottleWidth(scale) / 2;
        // On the board, clear of its neighbour, and under the shelf above.
        expect(left).toBeGreaterThanOrEqual(m.inset);
        expect(right).toBeLessThanOrEqual(m.inset + m.shelfWidth);
        expect(left).toBeGreaterThanOrEqual(previousRight);
        expect(c.y - m.height(scale) / 2).toBeGreaterThan(0);
        expect(Math.abs(c.y + m.height(scale) / 2 - m.base)).toBeLessThan(0.001);
        previousRight = right;
      }
    }
  });
});

describe('ShelfLayout with wide items', () => {
  const wide = (id: number) => ({ id, aspect: 1.3 });
  const tall = (id: number) => ({ id, aspect: 0.4 });
  const span = (x: { aspect: number }) => spanOf(x.aspect);

  it('a wide item takes two places; one that does not fit starts the next shelf', () => {
    const rows = shelves([tall(1), wide(2), tall(3), wide(4)], 4, span);
    expect(rows.map((r) => r.map((x) => x.id))).toEqual([[1, 2, 3], [4]]);
    expect(placesOf(rows[0]!, span)).toEqual([0, 1, 3]);
  });

  it('adding an item never moves the ones already shelved', () => {
    const items = [wide(1), tall(2), wide(3), tall(4), tall(5), wide(6)];
    const before = shelves(items.slice(0, 4), 4, span);
    const after = shelves(items, 4, span);
    before.forEach((row, i) => expect(after[i]!.slice(0, row.length)).toEqual(row));
  });

  it('a wide item fills its two places instead of shrinking to a bottle slot', () => {
    const m = new ShelfMetrics(402);
    expect(m.bottleWidth(0.85, 1.3, 2)).toBeGreaterThan(m.bottleWidth(0.85, 1.3, 1));
    expect(m.bottleWidth(0.85)).toBe(m.bottleWidth(0.85, null, 1));
    expect(m.center(1, 0.85, 2).x - m.center(1, 0.85).x).toBeCloseTo(m.slotWidth / 2);
  });
});
