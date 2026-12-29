import { describe, expect, it } from 'vitest';
import { flutes, lidSeam } from './perfume.mjs';
import { rowSpans, sideView, walletRoll } from './view.mjs';

const w = 200;
const h = 150;
const plane = (sample) => Float32Array.from({ length: w * h * 3 }, (_, i) => i % 3 ? 0 : sample((i / 3) % w, Math.floor(i / (w * 3))));
const spans = rowSpans(new Uint8Array(w * h).fill(1), w, h);

describe('shape evidence', () => {
  it('recovers the sign and projection of a vertical crease but ignores short print', () => {
    for (const side of [-1, 1]) {
      const data = plane((x) => (x < 100 + side * 60 ? 12 : 38));
      const solution = sideView(data, spans, w, 0, h, 0.5);
      expect(solution.yaw).toBeCloseTo(-side * Math.atan(0.5), 1);
    }
    expect(sideView(plane((x, y) => x < 40 && y > 60 && y < 90 ? 60 : 0), spans, w, 0, h, 0.5)).toBeNull();
  });

  it('measures rib pitch and rejects a single specular band', () => {
    expect(flutes(plane((x) => 50 + 20 * Math.cos(Math.PI * x / 6)), spans, w, 0, h).ribs).toBe(52);
    expect(flutes(plane((x) => x > 20 && x < 50 ? 80 : 40), spans, w, 0, h).ribs).toBe(0);
  });

  it('uses a coherent flush seam and rejects isolated strokes', () => {
    expect(lidSeam(plane((_, y) => y < 47 ? 20 : 26), spans, w, 0, h)).toBe(46);
    expect(lidSeam(plane((x, y) => x < 50 && y < 47 ? 80 : 12), spans, w, 0, h)).toBeNull();
  });

  it('recovers a rotated rectangular wallet, declining a circular mask', () => {
    const mask = (test) => Uint8Array.from({ length: w * h }, (_, i) => +test(i % w - 100, Math.floor(i / w) - 75));
    const c = Math.cos(0.4);
    const s = Math.sin(0.4);
    const rectangle = mask((x, y) => Math.abs(c * x + s * y) < 75 && Math.abs(c * y - s * x) < 40);
    expect(Math.abs(walletRoll(rectangle, w, h) - 0.4 * 180 / Math.PI)).toBeLessThan(0.5);
    expect(walletRoll(mask((x, y) => x * x + y * y < 2500), w, h)).toBeNull();
  });
});
