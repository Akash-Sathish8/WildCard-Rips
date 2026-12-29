/** One smooth solid body from its outline: full where it is wide, round at every edge, closed at the back. */
import * as T from 'three';
import { smooth, type P2 } from './core';

/** Right half of an outline (x >= 0, from the top middle round to the bottom middle), mirrored and eased. */
export const mirrored = (half: number[], count = 160): P2[] => {
  const right: number[][] = []; for (let i = 0; i < half.length; i += 2) right.push([half[i]!, half[i + 1]!]);
  return smooth([...right, ...right.slice(1, -1).reverse().map(([x, y]) => [-x!, y!])], count, true) as P2[];
};
export const pairs = (list: number[]): P2[] => Array.from({ length: list.length / 2 }, (_, i) => [list[i * 2]!, list[i * 2 + 1]!]);

export interface Mould { geometry: T.BufferGeometry; front(x: number, y: number): number; back(x: number, y: number): number }

/**
 * `soft` is how far from the edge the body reaches its full depth. `lift` moves the middle sheet, `front` and
 * `back` give the depths there. The rise follows a stretched membrane, so there are no creases along the middle.
 */
export function mould(edge: P2[], o: { step: number; soft: number; front: (x: number, y: number) => number; back: (x: number, y: number) => number; lift?: (x: number, y: number) => number; holes?: P2[][]; round?: number }): Mould {
  const X = edge.map((p) => p[0]), Y = edge.map((p) => p[1]), s = o.step, x0 = Math.min(...X) - s * 1.5, y0 = Math.min(...Y) - s * 1.5;
  const w = Math.ceil((Math.max(...X) - x0) / s) + 2, h = Math.ceil((Math.max(...Y) - y0) / s) + 2, lift = o.lift ?? (() => 0), pow = o.round ?? .5;
  const loops = [edge, ...(o.holes ?? [])];
  const px = new Float64Array(w * h), py = new Float64Array(w * h), ins = new Uint8Array(w * h), u = new Float64Array(w * h), rim = new Uint8Array(w * h), nx = new Float64Array(w * h), ny = new Float64Array(w * h), far = new Float64Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, x = x0 + i * s, y = y0 + j * s; let c = false, best = 1e9, bx = x, by = y;
    for (const loop of loops) for (let a = 0, b = loop.length - 1; a < loop.length; b = a++) {
      const [ax, ay] = loop[a]!, [cx, cy] = loop[b]!;
      if (ay > y !== cy > y && x < ((cx - ax) * (y - ay)) / (cy - ay) + ax) c = !c;
      const dx = cx - ax, dy = cy - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), qx = ax + dx * t, qy = ay + dy * t, d = (qx - x) ** 2 + (qy - y) ** 2;
      if (d < best) { best = d; bx = qx; by = qy; }
    }
    px[k] = x; py[k] = y; ins[k] = c ? 1 : 0; nx[k] = bx; ny[k] = by; far[k] = Math.sqrt(best);
    // Grid points close to the outline move onto it, so the edge is the outline itself.
    if (Math.sqrt(best) < s * .5) { px[k] = bx; py[k] = by; rim[k] = 1; ins[k] = 1; }
  }
  const k2 = (o.soft / s) ** 2 / 2;
  for (let n = 0; n < 160; n++) for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
    const k = j * w + i; if (!ins[k] || rim[k]) continue;
    const next = (1 + k2 * (u[k - 1]! + u[k + 1]! + u[k - w]! + u[k + w]!)) / (1 + 4 * k2);
    u[k] = u[k]! + 1.6 * (next - u[k]!);
  }
  const rise = (v: number) => { const c = Math.min(1, Math.max(0, v)); return (c * (2 - c)) ** pow; };
  // Close to the edge the grid is too coarse: there the sheet falls evenly to nothing at the outline itself.
  const raw = (g: Float64Array, x: number, y: number) => { const a = Math.max(0, Math.min(w - 2, (x - x0) / s)), b = Math.max(0, Math.min(h - 2, (y - y0) / s)), i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j, k = j * w + i; return (g[k]! * (1 - p) + g[k + 1]! * p) * (1 - q) + (g[k + w]! * (1 - p) + g[k + w + 1]! * p) * q; };
  { const deep = s * 3, old = u.slice(); for (let k = 0; k < w * h; k++) if (ins[k] && !rim[k] && far[k]! < deep) { const d = far[k]!, ux = (px[k]! - nx[k]!) / d, uy = (py[k]! - ny[k]!) / d; const v = raw(old, nx[k]! + ux * deep, ny[k]! + uy * deep) * d / deep, m = Math.max(0, d / deep - .6) / .4; u[k] = v * (1 - m) + old[k]! * m; } }
  const at = (x: number, y: number) => { const a = Math.max(0, Math.min(w - 2, (x - x0) / s)), b = Math.max(0, Math.min(h - 2, (y - y0) / s)), i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j, k = j * w + i; return rise((u[k]! * (1 - p) + u[k + 1]! * p) * (1 - q) + (u[k + w]! * (1 - p) + u[k + w + 1]! * p) * q); };
  const pos: number[] = [], idx: number[] = [], F = new Int32Array(w * h).fill(-1), B = new Int32Array(w * h).fill(-1);
  for (let k = 0; k < w * h; k++) if (ins[k]) {
    const x = px[k]!, y = py[k]!, r = rim[k] ? 0 : rise(u[k]!), m = lift(x, y);
    F[k] = pos.length / 3; pos.push(x, y, m + o.front(x, y) * r);
    if (rim[k]) { B[k] = pos.length / 3; pos.push(x, y, m); } else { B[k] = pos.length / 3; pos.push(x, y, m - o.back(x, y) * r); }
  }
  const within = (x: number, y: number) => { let q = false; for (const loop of loops) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) if (loop[i]![1] > y !== loop[j]![1] > y && x < ((loop[j]![0] - loop[i]![0]) * (y - loop[i]![1])) / (loop[j]![1] - loop[i]![1]) + loop[i]![0]) q = !q; return q; };
  // Where the outline runs between two grid points a new pair of points is set on it.
  type Pt = { x: number; y: number; f: number; b: number; rim: boolean };
  const seen = new Map<number, Pt>(), pt = (k: number): Pt => ({ x: px[k]!, y: py[k]!, f: F[k]!, b: B[k]!, rim: !!rim[k] }), pairsOf: Pt[] = [];
  const cut = (a: number, b: number) => {
    const key = a * w * h + b; let q = seen.get(key);
    if (!q) {
      let [lo, hi] = [0, 1];
      for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (within(px[a]! + (px[b]! - px[a]!) * m, py[a]! + (py[b]! - py[a]!) * m)) lo = m; else hi = m; }
      const x = px[a]! + (px[b]! - px[a]!) * lo, y = py[a]! + (py[b]! - py[a]!) * lo, z = lift(x, y), f = pos.length / 3;
      pos.push(x, y, z, x, y, z); q = { x, y, f, b: f + 1, rim: true }; seen.set(key, q); pairsOf.push(q);
    }
    return q;
  };
  const tri = (...k: [number, number, number]) => {
    const ring: Pt[] = [];
    k.forEach((a, i) => { const b = k[(i + 1) % 3]!; if (ins[a]) ring.push(pt(a)); if (ins[a] && !ins[b] && !rim[a]) ring.push(cut(a, b)); if (!ins[a] && ins[b] && !rim[b]) ring.push(cut(b, a)); });
    for (let i = 1; i < ring.length - 1; i++) {
      const [a, b, c] = [ring[0]!, ring[i]!, ring[i + 1]!];
      if ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y) < 1e-9) continue;
      if (a.rim && b.rim && c.rim && !within((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3)) continue;
      idx.push(a.f, b.f, c.f, a.b, c.b, b.b);
    }
  };
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const a = j * w + i, b = a + 1, c = a + w + 1, d = a + w;
    if (Math.hypot(px[a]! - px[c]!, py[a]! - py[c]!) <= Math.hypot(px[b]! - px[d]!, py[b]! - py[d]!)) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  { const N = g.attributes.normal!; for (let k = 0; k < w * h; k++) if (rim[k] && F[k]! >= 0) pairsOf.push(pt(k)); for (const { f: a, b } of pairsOf) { const v = new T.Vector3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); } }
  // Even shading: every point takes its slope from the points around it on the same sheet.
  { const N = g.attributes.normal!, acc = new Float32Array(N.array.length); for (let pass = 0; pass < 2; pass++) { acc.set(N.array as Float32Array); for (let i = 0; i < idx.length; i += 3) for (let q = 0; q < 3; q++) for (let e = 0; e < 3; e++) acc[idx[i + q]! * 3 + e]! += (N.array as Float32Array)[idx[i + (q + 1) % 3]! * 3 + e]! * .5; (N.array as Float32Array).set(acc); g.normalizeNormals(); } }
  return { geometry: g, front: (x, y) => lift(x, y) + o.front(x, y) * at(x, y), back: (x, y) => lift(x, y) - o.back(x, y) * at(x, y) };
}
