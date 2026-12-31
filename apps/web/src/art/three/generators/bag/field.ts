/**
 * OWNER: art. From an outline to a soft surface. The outline is laid on a grid, a sheet is blown up inside it
 * (an equation solved on the grid), and the grid is cut exactly along the outline. Heights are as in the photo: y down.
 */
import type { Pt } from './types';

export interface Area {
  /** Grid: columns, rows, step, first corner. */
  n: number;
  m: number;
  h: number;
  x0: number;
  y0: number;
  /** How far inside the outline each grid point is; less than 0 outside. */
  sd: Float32Array;
  /** Points of the cut sheet, and where they come from: a grid point, or a share of the way between two. */
  at: Pt[];
  from: [number, number, number][];
  tris: number[];
  /** Pairs of points along the outline. */
  edge: [number, number][];
  /** For each point of the cut: the way out from there, and how far the outline is. The cut runs a little inside it. */
  rim: Map<number, { x: number; y: number; far: number }>;
  /** Weights of the four neighbours (left, right, up, down), and of the point itself. */
  near: Float32Array;
  self: Float32Array;
}

/** Its bends are made round, its corners stay, and long straight sides stay straight. */
export function gentle(line: Pt[]): Pt[] {
  const n = line.length;
  const way = line.map((p, i) => {
    const q = line[(i + 1) % n]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6;
    return { x: (q[0] - p[0]) / l, y: (q[1] - p[1]) / l, l };
  });
  return line.flatMap((p, i) => {
    const q = line[(i + 1) % n]!, d = way[i]!, before = way[(i + n - 1) % n]!, after = way[(i + 1) % n]!;
    // At a bend the line runs between the two sides' ways, nearer the longer one's; at a corner each side keeps its own.
    const at = (a: typeof d, b: typeof d) => {
      if (a.x * b.x + a.y * b.y < 0.78) return d;
      const [x, y] = [a.x * a.l + b.x * b.l, a.y * a.l + b.y * b.l], l = Math.hypot(x, y);
      return { x: x / l, y: y / l };
    };
    const [u, v] = [at(before, d), at(d, after)];
    const parts = Math.min(24, Math.max(1, Math.round(d.l / 7)));
    return Array.from({ length: parts }, (_, k): Pt => {
      const t = k / parts, [a, b, c, e] = [t * t * (2 * t - 3) + 1, t * (1 - t) ** 2 * d.l, t * t * (3 - 2 * t), t * t * (t - 1) * d.l];
      return [p[0] * a + u.x * b + q[0] * c + v.x * e, p[1] * a + u.y * b + q[1] * c + v.y * e];
    });
  });
}

/** `inset`: the sheet is cut this far inside the outline; the last bit is rounded off in rings (body.ts). */
export function areaOf(lines: Pt[][], h: number, inset = h * 1.5): Area {
  lines = lines.map(gentle);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of lines[0]!) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  x0 -= h * 1.37;
  y0 -= h * 1.37;
  const n = Math.ceil((x1 - x0) / h) + 3, m = Math.ceil((y1 - y0) / h) + 3;
  const segs = lines.flatMap((l) => l.map((a, i) => [...a, ...l[(i + 1) % l.length]!] as [number, number, number, number]));
  const sd = new Float32Array(n * m);
  for (let j = 0; j < m; j++) {
    const y = y0 + j * h;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * h;
      let best = Infinity, inside = false;
      for (const [ax, ay, bx, by] of segs) {
        const dx = bx - ax, dy = by - ay, px = x - ax, py = y - ay;
        const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
        const q = (px - t * dx) ** 2 + (py - t * dy) ** 2;
        if (q < best) best = q;
        if (ay > y !== by > y && x < ax + ((y - ay) / dy) * dx) inside = !inside;
      }
      // Never on the line itself: no slivers.
      sd[j * n + i] = (inside ? 1 : -1) * Math.max(Math.sqrt(best), h * 0.02);
    }
  }
  // Never on the cut itself either.
  const cut = sd.map((v) => (Math.abs(v - inset) < h * 0.03 ? h * 0.03 : v - inset));
  const at: Pt[] = [], from: [number, number, number][] = [], tris: number[] = [], edge: [number, number][] = [];
  const known = new Map<number, number>();
  const point = (a: number, b: number) => {
    const [p, q] = a < b ? [a, b] : [b, a];
    const key = p * 4 + (p === q ? 0 : q === p + 1 ? 1 : 2);
    let k = known.get(key);
    if (k === undefined) {
      k = at.length;
      known.set(key, k);
      const t = p === q ? 0 : (cut[p]!) / (cut[p]! - cut[q]!);
      const [px, py, qx, qy] = [p % n, Math.floor(p / n), q % n, Math.floor(q / n)];
      at.push([x0 + (px + (qx - px) * t) * h, y0 + (py + (qy - py) * t) * h]);
      from.push([p, q, t]);
    }
    return k;
  };
  for (let j = 0; j < m - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const o = j * n + i;
      // Counter-clockwise as seen in the photo (y down).
      const c = [o, o + n, o + n + 1, o + 1];
      if (!c.some((k) => cut[k]! > 0)) continue;
      const poly: number[] = [];
      let out = -1, first = -1;
      for (let k = 0; k < 4; k++) {
        const a = c[k]!, b = c[(k + 1) % 4]!;
        if (cut[a]! > 0) poly.push(point(a, a));
        if (cut[a]! > 0 !== cut[b]! > 0) {
          const p = point(a, b);
          poly.push(p);
          if (cut[a]! > 0) out = p;
          else if (out >= 0) {
            edge.push([out, p]);
            out = -1;
          }
          else first = p;
        }
      }
      if (out >= 0 && first >= 0) edge.push([out, first]);
      for (let k = 1; k < poly.length - 1; k++) tris.push(poly[0]!, poly[k]!, poly[k + 1]!);
    }
  // The way out: square to the cut on both sides of the point, then on until the outline.
  const rim: Area['rim'] = new Map();
  for (const [p, q] of edge) {
    const [a, b] = [at[p]!, at[q]!], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < h * 1e-3) continue;
    for (const k of [p, q]) {
      const r = rim.get(k) ?? { x: 0, y: 0, far: 0 };
      rim.set(k, { x: r.x - (b[1] - a[1]) / l, y: r.y + (b[0] - a[0]) / l, far: 0 });
    }
  }
  const away = reading({ n, m, h, x0, y0 }, sd);
  for (const [k, r] of rim) {
    const l = Math.hypot(r.x, r.y) || 1, [x, y] = at[k]!;
    [r.x, r.y] = [r.x / l, r.y / l];
    let far = 0;
    for (let i = 0; i < 12; i++) far += Math.max(-0.2 * h, Math.min(h, away(x + r.x * far, y + r.y * far)));
    r.far = Math.min(far, inset * 2.4);
  }
  // Near the outline the step to it is shorter than the grid's: that keeps the edge smooth.
  const near = new Float32Array(n * m * 4), self = new Float32Array(n * m);
  for (let o = 0; o < n * m; o++) {
    if (sd[o]! <= 0) continue;
    const gap = (k: number) => (sd[k]! > 0 ? 1 : Math.max(0.08, sd[o]! / (sd[o]! - sd[k]!)));
    const [l, r, u, d] = [gap(o - 1), gap(o + 1), gap(o - n), gap(o + n)];
    near.set([2 / (l * (l + r)), 2 / (r * (l + r)), 2 / (u * (u + d)), 2 / (d * (u + d))], o * 4);
    self[o] = 2 / (l * r) + 2 / (u * d);
  }
  return { n, m, h, x0, y0, sd, at, from, tris, edge, rim, near, self };
}

/** A value on every grid point: `edge` on the outline, pulled inside towards 1 within about `reach` (Infinity: only stretched between its edges). */
export function solve(a: Area, reach: number, edge: (k: number) => number, start = 0): Float32Array {
  const { n, m, sd, near, self } = a;
  const u = new Float32Array(n * m);
  const inside: number[] = [];
  for (let o = 0; o < n * m; o++) {
    if (sd[o]! > 0) {
      inside.push(o);
      u[o] = start;
    }
    else if (sd[o]! > -a.h * 1.5) u[o] = edge(o);
  }
  const free = !Number.isFinite(reach);
  const k = free ? 1 : (reach / a.h) ** 2, one = free ? 0 : 1;
  const rounds = Math.ceil(Math.min(260, 40 + 3 * Math.min(reach / a.h, Math.max(n, m))));
  const w = 2 / (1 + Math.PI / Math.min(Math.max(n, m) * 0.7, free ? 1e9 : 8 + 3 * (reach / a.h)));
  for (let i = 0; i < rounds; i++)
    for (const o of inside) {
      const q = o * 4;
      const sum = near[q]! * u[o - 1]! + near[q + 1]! * u[o + 1]! + near[q + 2]! * u[o - n]! + near[q + 3]! * u[o + n]!;
      u[o]! += w * ((one + k * sum) / (one + k * self[o]!) - u[o]!);
    }
  return u;
}

/** Values just outside the outline, carried on from inside: so that what lies on the edge has something under it. */
export function carryOn(a: Area, z: Float32Array, rings = 14): void {
  const { n, m, sd } = a;
  const done = Uint8Array.from(sd, (v) => (v > 0 ? 1 : 0));
  for (let r = 0; r < rings; r++) {
    const next: [number, number][] = [];
    for (let j = 1; j < m - 1; j++)
      for (let i = 1; i < n - 1; i++) {
        const o = j * n + i;
        if (done[o]) continue;
        let sum = 0, c = 0;
        for (const k of [o - 1, o + 1, o - n, o + n]) if (done[k]) {
          sum += z[k]!;
          c++;
        }
        if (c) next.push([o, sum / c]);
      }
    for (const [o, v] of next) {
      z[o] = v;
      done[o] = 1;
    }
  }
}

/** The value at any place on the sheet. */
export function reading(a: Pick<Area, 'n' | 'm' | 'h' | 'x0' | 'y0'>, z: Float32Array): (x: number, y: number) => number {
  return (x, y) => {
    const u = Math.min(a.n - 1.001, Math.max(0, (x - a.x0) / a.h)), v = Math.min(a.m - 1.001, Math.max(0, (y - a.y0) / a.h));
    const i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, o = j * a.n + i;
    return (z[o]! * (1 - s) + z[o + 1]! * s) * (1 - t) + (z[o + a.n]! * (1 - s) + z[o + a.n + 1]! * s) * t;
  };
}
