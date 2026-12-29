/** OWNER: art. Fewer triangles where a fine grid says nothing a coarse one does not. Every point stays where it
 *  was, with its own normal; only points that lie on the line between their neighbours go. No cracks: two
 *  triangles on either side of an edge always keep or drop its middle together. */
import type * as THREE from 'three';
import { BufferAttribute } from 'three';

const TILE = 4;
/** Below this many triangles a piece is left as it was made; several like pieces share it. */
export const FEW = 24000;
/** How far a dropped point may lie from what replaces it: fitted units (a quarter of a phone pixel), normal, photo. */
const OFF = 2, LEAN = 0.1, SEEN = 0.004;

export interface Grid {
  across: number;
  down: number;
  /** The last column meets the first. */
  wrap?: boolean;
  /** One surface, or a front and a back that share a rim: the vertex at each place, and whether it turns clockwise (across to the right, down upwards). */
  sheets: { at: ArrayLike<number>; flip?: boolean }[];
  /** Where each cell's own triangles lie in the index: [from, to] by row and column. */
  cells: Int32Array;
}

type Half = [ax: number, ay: number, bx: number, by: number, cx: number, cy: number];
/** The halves of a tile, coarse to fine: a to b the long side, c the corner. */
const LEVELS: Half[][] = [[[0, 0, TILE, TILE, TILE, 0], [TILE, TILE, 0, 0, 0, TILE]]];
const halves = ([ax, ay, bx, by, cx, cy]: Half): [Half, Half] => {
  const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
  return [[cx, cy, ax, ay, x, y], [bx, by, cx, cy, x, y]];
};
while (LEVELS.length < 4) LEVELS.push(LEVELS.at(-1)!.flatMap(halves));
const LEAVES = LEVELS.at(-1)!.flatMap(halves);

export function thin(g: THREE.BufferGeometry, grid: Grid, unit: number, few = FEW): THREE.BufferGeometry {
  const index = g.index!.array;
  if (index.length / 3 < few) return g;
  const { across, down, wrap, sheets, cells } = grid;
  const spot = (x: number, y: number) => y * across + (wrap ? x % across : x);
  const [p, n, s] = [g.attributes.position!.array, g.attributes.normal!.array, g.attributes.seen?.array];
  const wide = wrap ? across : across - 1;
  const error = new Float32Array(across * down);
  const whole = (i: number, j: number) => cells[(j * across + i) * 2 + 1]! - cells[(j * across + i) * 2]! === 6 * sheets.length;
  const tiles: [number, number][] = [];
  const tiled = new Uint8Array(across * down);
  for (let j = 0; j + TILE < down; j += TILE)
    for (let i = 0; i + TILE <= wide; i += TILE) {
      let all = true;
      for (let y = 0; y < TILE && all; y++) for (let x = 0; x < TILE; x++) all &&= whole(i + x, j + y);
      if (!all) continue;
      tiles.push([i, j]);
      for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) tiled[(j + y) * across + i + x] = 1;
    }
  // Whatever is not part of a tile stays, with every point it stands on.
  const loose = new Uint8Array(index.length).fill(1);
  tiled.forEach((t, c) => { if (t) loose.fill(0, cells[c * 2]!, cells[c * 2 + 1]!); });
  const held = new Uint8Array(p.length / 3);
  // Kept in the order they were made in, across and then down: clear glass lies over itself in that order.
  const faces = new Int32Array(index.length), ranks = new Int32Array(index.length / 3);
  let count = 0;
  const face = (cell: number, a: number, b: number, c: number, t = count++) => { ranks[t] = cell; faces[t * 3] = a; faces[t * 3 + 1] = b; faces[t * 3 + 2] = c; };
  const last = across * down, cellOf = new Int32Array(index.length / 3).fill(last);
  for (let c = 0; c < last; c++) for (let q = cells[c * 2]!; q < cells[c * 2 + 1]!; q += 3) cellOf[q / 3] = c;
  for (let q = 0; q < index.length; q += 3) {
    if (!loose[q]) continue;
    held[index[q]!] = held[index[q + 1]!] = held[index[q + 2]!] = 1;
    face(cellOf[q / 3]!, index[q]!, index[q + 1]!, index[q + 2]!);
  }
  for (const { at } of sheets) for (let q = 0; q < error.length; q++) if (at[q]! >= 0 && held[at[q]!]) error[q] = Infinity;

  /** How far m lies from the line a to b, 1 = as far as it may. */
  const off = (a: number, b: number, m: number) => {
    let along = 0, long = 0;
    for (let c = 0; c < 3; c++) { const d = p[b * 3 + c]! - p[a * 3 + c]!; along += d * (p[m * 3 + c]! - p[a * 3 + c]!); long += d * d; }
    const t = long ? Math.min(1, Math.max(0, along / long)) : 0.5;
    let far = 0, lean = 0, seen = 0;
    for (let c = 0; c < 3; c++) {
      far += (p[a * 3 + c]! + t * (p[b * 3 + c]! - p[a * 3 + c]!) - p[m * 3 + c]!) ** 2;
      lean += (n[a * 3 + c]! + t * (n[b * 3 + c]! - n[a * 3 + c]!) - n[m * 3 + c]!) ** 2;
    }
    if (s) for (let c = 0; c < 2; c++) seen = Math.max(seen, Math.abs(s[a * 2 + c]! + t * (s[b * 2 + c]! - s[a * 2 + c]!) - s[m * 2 + c]!));
    return Math.max(Math.sqrt(far) / (OFF * unit), Math.sqrt(lean) / LEAN, seen / SEEN);
  };
  /** How far the two middle lines of a cell pass each other, 1 = as far as they may. */
  const bent = (a: number, b: number, c: number, d: number) => {
    let far = 0, lean = 0;
    for (let q = 0; q < 3; q++) {
      far += (p[a * 3 + q]! + p[b * 3 + q]! - p[c * 3 + q]! - p[d * 3 + q]!) ** 2;
      lean += (n[a * 3 + q]! + n[b * 3 + q]! - n[c * 3 + q]! - n[d * 3 + q]!) ** 2;
    }
    return Math.max(Math.sqrt(far) / (2 * OFF * unit), Math.sqrt(lean) / (2 * LEAN));
  };
  // A cell bent across its middle folds along the line it was made with: the other way would saw a sharp ridge into teeth.
  for (const [i, j] of tiles)
    for (const [ax, ay, bx, by, cx, cy] of LEAVES) {
      const a = spot(i + ax, j + ay), b = spot(i + bx, j + by), c = spot(i + cx, j + cy), d = spot(i + ax + bx - cx, j + ay + by - cy);
      const cell = cells[((j + Math.min(ay, by)) * across + i + Math.min(ax, bx)) * 2]!, at = sheets[0]!.at;
      const [u, v, w] = [index[cell], index[cell + 1], index[cell + 2]];
      if ((u === at[a] || v === at[a] || w === at[a]) && (u === at[b] || v === at[b] || w === at[b])) continue;
      for (const { at } of sheets) error[c] = Math.max(error[c]!, bent(at[a]!, at[b]!, at[c]!, at[d]!));
    }
  // Fine to coarse over all tiles at once, so a point's error is never less than that of the points that need it.
  for (let l = LEVELS.length - 1; l >= 0; l--)
    for (const [i, j] of tiles)
      for (const half of LEVELS[l]!) {
        const [ax, ay, bx, by, cx, cy] = half;
        const a = spot(i + ax, j + ay), b = spot(i + bx, j + by), m = spot(i + (ax + bx) / 2, j + (ay + by) / 2);
        let e = error[m]!;
        for (const { at } of sheets) e = Math.max(e, off(at[a]!, at[b]!, at[m]!));
        if (l < LEVELS.length - 1) e = Math.max(e, error[spot(i + (cx + ax) / 2, j + (cy + ay) / 2)]!, error[spot(i + (bx + cx) / 2, j + (by + cy) / 2)]!);
        error[m] = e;
      }
  const put = (i: number, j: number, half: Half, l: number) => {
    const [ax, ay, bx, by, cx, cy] = half;
    if (l < LEVELS.length && error[spot(i + (ax + bx) / 2, j + (ay + by) / 2)]! > 1) {
      for (const h of halves(half)) put(i, j, h, l + 1);
      return;
    }
    if (l === LEVELS.length) {
      const cell = (j + Math.min(ay, by)) * across + i + Math.min(ax, bx), first = halved[cell]!;
      // Both halves of one cell: it stays as it was made.
      if (first) {
        for (let t = 0; t < 2 * sheets.length; t++) {
          const q = cells[cell * 2]! + t * 3;
          face(cell, index[q]!, index[q + 1]!, index[q + 2]!, t < sheets.length ? first - 1 + t : count++);
        }
        return;
      }
      halved[cell] = count + 1;
    }
    const a = spot(i + ax, j + ay), b = spot(i + bx, j + by), c = spot(i + cx, j + cy);
    const cell = (j + Math.floor((ay + by + cy) / 3)) * across + i + Math.floor((ax + bx + cx) / 3);
    for (const { at, flip } of sheets) face(cell, at[a]!, at[flip ? b : c]!, at[flip ? c : b]!);
  };
  const halved = new Int32Array(across * down);
  for (const [i, j] of tiles) for (const half of LEVELS[0]!) put(i, j, half, 0);
  const starts = new Int32Array(last + 2);
  for (let t = 0; t < count; t++) starts[ranks[t]! + 1]!++;
  for (let c = 0; c <= last; c++) starts[c + 1]! += starts[c]!;
  const out: number[] = new Array(count * 3);
  for (let t = 0; t < count; t++) {
    const o = starts[ranks[t]!]!++ * 3;
    for (let q = 0; q < 3; q++) out[o + q] = faces[t * 3 + q]!;
  }

  // Points nothing stands on any more go too.
  const to = new Int32Array(held.length).fill(-1), from: number[] = [];
  for (let i = 0; i < out.length; i++) { const v = out[i]!; if (to[v]! < 0) { to[v] = from.length; from.push(v); } out[i] = to[v]!; }
  for (const [name, a] of Object.entries(g.attributes)) {
    const size = a.itemSize, less = new Float32Array(from.length * size);
    from.forEach((v, i) => { for (let c = 0; c < size; c++) less[i * size + c] = a.array[v * size + c]!; });
    g.setAttribute(name, new BufferAttribute(less, size));
  }
  g.setIndex(out);
  return g;
}
