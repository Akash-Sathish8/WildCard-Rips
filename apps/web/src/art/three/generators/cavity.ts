import type { Guess, Hex, PerfumeItem } from '../../../../scripts/three-fit/schema';
import { inset, rowAt, type Row } from './shape';

/** [height, half-width] of the inner wall, measured from the front.
 * Depth remains the inset of the outer bottle. */
export interface Cavity extends Guess<[number, number][]> {
  tube?: number;
  /** A dark dip tube, seen through the liquid from every side. */
  tubeColor?: Hex;
  rim?: Hex;
  /** Colours down the thick clear glass round the liquid, front and back alike. */
  glass?: [number, Hex][];
  /** Glass between the liquid and the outside, front to back, in fitted units. */
  wall?: number;
  /** Rounded front to back as well where the front view narrows (power of the narrowing). */
  round?: number;
  /** Horizontal offsets of the quadratic control point and the tube end. */
  bend?: [number, number];
}

export function chamber(item: PerfumeItem): Cavity | undefined {
  return (item.glass as { cavity?: Cavity }).cavity;
}

export function innerRows(rows: Row[], wall: number, k: number, profile: Cavity): Row[] {
  const points = profile.value;
  const bottom = points[0]![0] * k;
  const top = points.at(-1)![0] * k;
  const inside = inset(rows, profile.wall ? profile.wall * k : wall, bottom, top);
  const heights = new Set([...inside.map((r) => r.y), ...points.map(([y]) => y * k)]);
  return [...heights].sort((a, b) => a - b).map((y) => {
    const r = rowAt(inside, y);
    const j = Math.max(1, points.findIndex(([h]) => h * k >= y));
    const [h, left] = points[j - 1]!;
    const [next, right] = points[j]!;
    const a = Math.min(r.a, k * left + (right - left) * (y - h * k) / (next - h));
    const deep = profile.round ? Math.min(1, a / r.a) ** profile.round : 1;
    return { ...r, y, a, b: r.b * deep, rx: Math.min(r.rx, a), rz: r.rz * deep };
  });
}
