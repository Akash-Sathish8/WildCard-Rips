/**
 * OWNER: art. The outline of a bottle cutout, as a polygon, for extruding into a 3D bottle (AR).
 *
 * - largestBlob: the biggest connected piece of the silhouette (stray specks of alpha ignored)
 * - traceContour: its outer edge, clockwise, by Moore-neighbour tracing
 * - simplify: Ramer–Douglas–Peucker, so a 256-pixel outline becomes a few hundred points
 *
 * Pure functions on plain arrays (tested in test/ar.test.ts).
 */

export type Point = [number, number];

/** The largest 8-connected component of `inside` (1 = silhouette), as its own mask. */
export function largestBlob(inside: Uint8Array, w: number, h: number): Uint8Array {
  const label = new Int32Array(w * h);
  let best = 0;
  let bestSize = 0;
  let next = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!inside[i] || label[i]) continue;
    next++;
    let size = 0;
    stack.push(i);
    label[i] = next;
    while (stack.length) {
      const p = stack.pop()!;
      size++;
      const x = p % w;
      const y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (inside[q] && !label[q]) {
            label[q] = next;
            stack.push(q);
          }
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      best = next;
    }
  }
  const out = new Uint8Array(w * h);
  if (best) for (let i = 0; i < w * h; i++) out[i] = label[i] === best ? 1 : 0;
  return out;
}

/** Clockwise from west, the 8 neighbours (x, y offsets, y down). */
const DIRS: Point[] = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];

/**
 * The outer boundary of a single blob, clockwise (in image coordinates, y down), as pixel
 * centres. Empty if the mask is empty.
 */
export function traceContour(mask: Uint8Array, w: number, h: number): Point[] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  // Start: the first pixel in raster order (top row, leftmost): its west neighbour is outside.
  let start = -1;
  for (let i = 0; i < w * h; i++) {
    if (mask[i]) {
      start = i;
      break;
    }
  }
  if (start < 0) return [];
  const sx = start % w;
  const sy = (start - sx) / w;
  const out: Point[] = [[sx, sy]];
  let x = sx;
  let y = sy;
  let from = 0; // we came from the west
  for (let guard = 0; guard < w * h * 4; guard++) {
    let found = false;
    // Search clockwise starting just after the direction we came from.
    for (let k = 1; k <= 8; k++) {
      const d = (from + k) % 8;
      const nx = x + DIRS[d]![0];
      const ny = y + DIRS[d]![1];
      if (at(nx, ny)) {
        x = nx;
        y = ny;
        // Next search starts from the neighbour before this one (backtrack), i.e. the
        // direction pointing back to where we were, rotated.
        from = (d + 4 + 1) % 8;
        found = true;
        break;
      }
    }
    if (!found) break; // a single pixel
    if (x === sx && y === sy) break;
    out.push([x, y]);
  }
  return out;
}

function perpendicular(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
}

/** Ramer–Douglas–Peucker on an open polyline. */
function rdp(pts: Point[], eps: number): Point[] {
  if (pts.length < 3) return pts.slice();
  let far = 0;
  let index = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpendicular(pts[i]!, pts[0]!, pts[pts.length - 1]!);
    if (d > far) {
      far = d;
      index = i;
    }
  }
  if (far <= eps) return [pts[0]!, pts[pts.length - 1]!];
  const left = rdp(pts.slice(0, index + 1), eps);
  const right = rdp(pts.slice(index), eps);
  return left.slice(0, -1).concat(right);
}

/** Simplifies a closed polygon (split at its farthest point so both halves keep their detail). */
export function simplify(poly: Point[], eps: number): Point[] {
  if (poly.length < 4) return poly.slice();
  let far = 0;
  let index = 0;
  for (let i = 1; i < poly.length; i++) {
    const d = Math.hypot(poly[i]![0] - poly[0]![0], poly[i]![1] - poly[0]![1]);
    if (d > far) {
      far = d;
      index = i;
    }
  }
  const a = rdp(poly.slice(0, index + 1), eps);
  const b = rdp(poly.slice(index).concat([poly[0]!]), eps);
  return a.slice(0, -1).concat(b.slice(0, -1));
}

/** Twice the signed area: > 0 is clockwise in image coordinates (y down). */
export function signedArea2(poly: Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i]!;
    const [x1, y1] = poly[(i + 1) % poly.length]!;
    s += x0 * y1 - x1 * y0;
  }
  return s;
}

/** An item's real height (metres), for life-size AR: its category's `display.heightCm`, else 13 cm. */
export function realHeightM(heightCm: number | null): number {
  return heightCm !== null && heightCm > 0 ? heightCm / 100 : 0.13;
}
