import { describe, expect, it } from 'vitest';
import { buildSurfaceMaps, distanceInside, findBody } from '../src/art/glass/maps';
import { DEFAULT_SLOSH, SLOSH_REST, sloshAfterKick, stepSlosh } from '../src/art/glass/slosh';

/** A test bottle: a wide body (rows 10..39) under a narrow neck (rows 2..9), on a 20×42 canvas. */
function bottle(): { rgba: Uint8ClampedArray; w: number; h: number } {
  const w = 20;
  const h = 42;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const neck = y >= 2 && y <= 9 && x >= 8 && x <= 11;
      const body = y >= 10 && y <= 39 && x >= 2 && x <= 17;
      if (!neck && !body) continue;
      const o = (y * w + x) * 4;
      // Body is amber juice, neck is a grey cap.
      rgba.set(body ? [220, 150, 60, 255] : [90, 90, 90, 255], o);
    }
  }
  return { rgba, w, h };
}

describe('distanceInside', () => {
  it('is zero outside and grows toward the middle', () => {
    const w = 9;
    const h = 9;
    const inside = new Uint8Array(w * h);
    for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) inside[y * w + x] = 1;
    const d = distanceInside(inside, w, h);
    expect(d[0]).toBe(0);
    expect(d[1 * w + 1]).toBeCloseTo(1, 5);
    expect(d[4 * w + 4]).toBeCloseTo(4, 5);
    expect(d[4 * w + 4]!).toBeGreaterThan(d[2 * w + 2]!);
  });
});

describe('findBody', () => {
  it('finds the wide body under the narrow neck', () => {
    const { rgba, w, h } = bottle();
    const inside = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) inside[i] = rgba[i * 4 + 3]! > 0 ? 1 : 0;
    expect(findBody(inside, w, h)).toEqual({ top: 10, bottom: 39 });
  });
});

describe('buildSurfaceMaps', () => {
  const { rgba, w, h } = bottle();
  const maps = buildSurfaceMaps(rgba, w, h);

  it('marks body, cap and outside', () => {
    const at = (x: number, y: number) => maps.regions.slice((y * w + x) * 4, (y * w + x) * 4 + 4);
    expect(at(10, 25)[0]).toBe(255); // body, away from the wall: holds liquid
    expect(at(10, 5)[1]).toBe(255); // neck: cap
    expect(at(10, 5)[0]).toBe(0);
    expect(at(0, 0)[3]).toBe(0); // outside
    expect(maps.bodyTop).toBeCloseTo(10 / 42, 5);
    expect(maps.bodyBottom).toBeCloseTo(40 / 42, 5);
  });

  it('points normals outward at the edges and at the camera in the middle', () => {
    const nx = (x: number, y: number) => maps.normals[(y * w + x) * 4]! / 255 * 2 - 1;
    const nz = (x: number, y: number) => maps.normals[(y * w + x) * 4 + 2]! / 255 * 2 - 1;
    expect(nx(2, 25)).toBeLessThan(-0.2); // left wall faces left
    expect(nx(17, 25)).toBeGreaterThan(0.2); // right wall faces right
    expect(nz(10, 25)).toBeGreaterThan(0.95); // middle faces the camera
  });

  it('takes the juice colour from the body, not the cap', () => {
    expect(maps.tint[0]).toBeCloseTo(220 / 255, 2);
    expect(maps.tint[1]).toBeCloseTo(150 / 255, 2);
    expect(maps.tint[2]).toBeCloseTo(60 / 255, 2);
  });
});

describe('slosh', () => {
  it('settles level with the world under a leaning glass', () => {
    let s = SLOSH_REST;
    for (let i = 0; i < 600; i++) s = stepSlosh(s, 1 / 60, 0.2);
    expect(s.angle).toBeCloseTo(-0.2, 3);
    expect(Math.abs(s.velocity)).toBeLessThan(1e-3);
  });

  it('overshoots before it settles', () => {
    let s = SLOSH_REST;
    let lowest = 0;
    for (let i = 0; i < 120; i++) {
      s = stepSlosh(s, 1 / 60, 0.2);
      lowest = Math.min(lowest, s.angle);
    }
    expect(lowest).toBeLessThan(-0.25);
  });

  it('is the same at 60 Hz and 120 Hz', () => {
    let a = SLOSH_REST;
    let b = SLOSH_REST;
    for (let i = 0; i < 60; i++) a = stepSlosh(a, 1 / 60, 0.15);
    for (let i = 0; i < 120; i++) b = stepSlosh(b, 1 / 120, 0.15);
    expect(a.angle).toBeCloseTo(b.angle, 6);
  });

  it('never tips past its limit', () => {
    let s = SLOSH_REST;
    for (let i = 0; i < 30; i++) s = stepSlosh(s, 1 / 60, 0, i === 0 ? 40 : 0);
    expect(Math.abs(s.angle)).toBeLessThanOrEqual(DEFAULT_SLOSH.limit);
  });

  it('matches the stepped spring after a kick', () => {
    let s = SLOSH_REST;
    for (let i = 0; i < 18; i++) s = stepSlosh(s, 1 / 60, 0, i === 0 ? 1.2 : 0);
    expect(sloshAfterKick(18 / 60, 1.2)).toBeCloseTo(s.angle, 2);
  });
});

describe('liquidVisibility', () => {
  it('shows juice in clear amber glass, not in black or grey bottles', async () => {
    const { liquidVisibility } = await import('../src/art/glass/GlassLayer');
    expect(liquidVisibility([0.86, 0.64, 0.3])).toBeGreaterThan(0.9); // amber juice
    expect(liquidVisibility([0.08, 0.08, 0.09])).toBe(0); // black glass (Creed)
    expect(liquidVisibility([0.1, 0.13, 0.22])).toBe(0); // dark blue glass (Bleu)
    expect(liquidVisibility([0.6, 0.6, 0.6])).toBe(0); // grey/metal
  });
});
