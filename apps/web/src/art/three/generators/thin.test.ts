import { expect, test } from 'vitest';
import type { BufferGeometry } from 'three';
import { carved, puff } from './carve';
import { loft, round, volume, type Row } from './shape';

const triangles = (g: BufferGeometry) => g.index!.count / 3;
/** Every edge between two faces, each way once: no crack, no hole. Points on the same spot count as one. */
function open(g: BufferGeometry) {
  const p = g.attributes.position!, key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((x) => Math.round(x * 1e6)).join();
  const edges = new Map<string, number>();
  for (let i = 0; i < g.index!.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((q) => key(g.index!.getX(i + q))) as [string, string, string];
    if (a === b || b === c || a === c) continue;
    for (const [x, y] of [[a, b], [b, c], [c, a]] as const) { edges.set(x + '|' + y, (edges.get(x + '|' + y) ?? 0) + 1); edges.set(y + '|' + x, (edges.get(y + '|' + x) ?? 0) - 1); }
  }
  return [...edges.values()].filter((n) => n).length;
}
const row = (y: number, a: number): Row => ({ y, c: 0, a, ...round(a) });
const k = 1.3 / 4000;

test('a moulded bottle keeps its shape with far fewer triangles, and no crack', () => {
  const g = carved([row(0, 1000 * k), row(3000 * k, 1000 * k)], { value: 'emboss', paths: ['M-300 1200l600 0l0 600l-600 0Z'], height: 60, soft: 60 }, k, 3000 * k, 0);
  expect(triangles(g)).toBeLessThan(60000);
  expect(triangles(g)).toBeGreaterThan(2000);
  expect(open(g)).toBe(0);
  const whole = Math.PI * (1000 * k) ** 2 * 3000 * k;
  expect(volume(g) / whole).toBeGreaterThan(0.999);
  expect(volume(g) / whole).toBeLessThan(1.02);
  g.computeBoundingBox();
  expect(g.boundingBox!.max.z / k).toBeCloseTo(1060, 0);
});

test('a rounded piece: both faces look out and meet at the rim', () => {
  const make = (few?: number) => puff('M-1000 0l2000 0l0 2000l-2000 0Z', { depth: 200, soft: 500, step: 16 }, k, { top: 2000, foot: 0 }, few);
  const g = make(), whole = make(Infinity);
  expect(triangles(g)).toBeLessThan(triangles(whole) / 3);
  // Its square corners were never quite closed; no new gap.
  expect(open(g)).toBe(open(whole));
  expect(volume(g)).toBeGreaterThan(0);
});

test('a tall loft, seen from outside and from within', () => {
  const rows = Array.from({ length: 200 }, (_, i) => row(i * 20 * k, (800 + 300 * Math.sin(i / 30)) * k));
  const out = loft(rows, { top: 4000 * k, foot: 0 }, { few: 1 }), within = loft(rows, { top: 4000 * k, foot: 0 }, { inward: true, few: 1 });
  expect(triangles(out)).toBeLessThan(20000);
  expect([open(out), open(within)]).toEqual([0, 0]);
  expect(volume(out)).toBeGreaterThan(0);
  expect(volume(within)).toBeCloseTo(-volume(out), 6);
});
