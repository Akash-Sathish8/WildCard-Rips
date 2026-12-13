import { describe, expect, it } from 'vitest';
import { fitPhoto } from '../src/art/fit';

describe('a cutout in its box', () => {
  const tile = { w: 40, h: 30 };

  it('fits whole and stands on the bottom edge', () => {
    expect(fitPhoto(tile, { w: 300, h: 600 })).toEqual({ w: 15, h: 30, left: 12.5, top: 0 });
    expect(fitPhoto(tile, { w: 800, h: 300 })).toEqual({ w: 40, h: 15, left: 0, top: 15 });
  });

  it('a minimum width leaves an ordinary bottle alone', () => {
    expect(fitPhoto(tile, { w: 300, h: 600 }, 10)).toEqual(fitPhoto(tile, { w: 300, h: 600 }));
  });

  it('a vial is drawn at the minimum width, from its cap down', () => {
    // 1:8, fitted by height: 3.75 px wide. With the minimum: 10 px wide, 80 tall, top-aligned.
    expect(fitPhoto(tile, { w: 80, h: 640 }).w).toBeCloseTo(3.75);
    expect(fitPhoto(tile, { w: 80, h: 640 }, 10)).toEqual({ w: 10, h: 80, left: 15, top: 0 });
  });

  it('never wider than the box, and nothing for an empty box or image', () => {
    expect(fitPhoto(tile, { w: 80, h: 640 }, 100).w).toBe(40);
    expect(fitPhoto({ w: 0, h: 0 }, { w: 80, h: 640 }, 10)).toEqual({ w: 0, h: 0, left: 0, top: 0 });
    expect(fitPhoto(tile, { w: 0, h: 0 }, 10)).toEqual({ w: 0, h: 0, left: 0, top: 0 });
  });
});
