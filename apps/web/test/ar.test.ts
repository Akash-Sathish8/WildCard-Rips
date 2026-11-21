import { describe, expect, it } from 'vitest';
import { largestBlob, realHeightM, signedArea2, simplify, traceContour } from '../src/art/ar/contour';

function rect(w: number, h: number, x0: number, y0: number, x1: number, y1: number, into?: Uint8Array) {
  const m = into ?? new Uint8Array(w * h);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) m[y * w + x] = 1;
  return m;
}

describe('largestBlob', () => {
  it('keeps the biggest piece and drops specks', () => {
    const w = 20;
    const h = 20;
    const m = rect(w, h, 2, 2, 12, 15);
    m[19 * w + 19] = 1; // a speck
    const blob = largestBlob(m, w, h);
    expect(blob[19 * w + 19]).toBe(0);
    expect(blob[5 * w + 5]).toBe(1);
  });
});

describe('traceContour', () => {
  it('walks the edge of a rectangle once, clockwise', () => {
    const w = 10;
    const h = 8;
    const poly = traceContour(rect(w, h, 2, 1, 6, 5), w, h);
    // Perimeter pixels of a 5×5 square: 16.
    expect(poly).toHaveLength(16);
    expect(poly[0]).toEqual([2, 1]);
    expect(signedArea2(poly)).toBeGreaterThan(0);
    for (const [x, y] of poly) expect(x === 2 || x === 6 || y === 1 || y === 5).toBe(true);
  });

  it('follows a bottle: a narrow neck on a wide body', () => {
    const w = 24;
    const h = 30;
    const m = rect(w, h, 10, 2, 13, 9);
    rect(w, h, 4, 10, 19, 27, m);
    const poly = traceContour(m, w, h);
    const ys = poly.map((p) => p[1]);
    const xs = poly.map((p) => p[0]);
    expect(Math.min(...ys)).toBe(2);
    expect(Math.max(...ys)).toBe(27);
    expect(Math.min(...xs)).toBe(4);
    expect(Math.max(...xs)).toBe(19);
  });

  it('is empty for an empty mask', () => {
    expect(traceContour(new Uint8Array(16), 4, 4)).toEqual([]);
  });
});

describe('simplify', () => {
  it('reduces a rectangle outline to its corners', () => {
    const w = 10;
    const h = 8;
    const poly = simplify(traceContour(rect(w, h, 2, 1, 6, 5), w, h), 0.5);
    expect(poly).toHaveLength(4);
    expect(poly).toEqual(expect.arrayContaining([[2, 1], [6, 1], [6, 5], [2, 5]]));
  });
});

describe('realHeightM', () => {
  it('is the item’s real height, 13 cm when unknown', () => {
    expect(realHeightM(16)).toBeCloseTo(0.16, 5);
    expect(realHeightM(null)).toBeCloseTo(0.13, 5);
    expect(realHeightM(0)).toBeCloseTo(0.13, 5);
  });
});
