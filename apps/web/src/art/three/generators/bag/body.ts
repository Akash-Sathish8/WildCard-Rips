/** OWNER: art. The bag's body, and what lies on it: sheets blown up inside their outlines (field.ts). */
import * as T from 'three';
import { areaOf, carryOn, reading, solve, type Area } from './field';
import type { Body, Over, Pt } from './types';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a || 1e-6));
  return t * t * (3 - 2 * t);
};
/** A quarter circle: steep at the edge, level where it is full. */
const bow = (u: number) => Math.sqrt(Math.max(0, 1 - (1 - clamp(u)) ** 2));

/** Between given heights, along a soft curve. */
function byHeight(d: [number, number][]) {
  const p = [...d].sort((a, b) => a[0] - b[0]);
  return (y: number) => {
    if (y <= p[0]![0]) return p[0]![1];
    for (let i = 1; i < p.length; i++) {
      const [y1, b] = p[i]!, [y0, a] = p[i - 1]!;
      if (y > y1) continue;
      const slope = (k: number) => (k <= 0 || k >= p.length - 1 ? 0 : (p[k + 1]![1] - p[k - 1]![1]) / (p[k + 1]![0] - p[k - 1]![0]));
      const w = y1 - y0, t = (y - y0) / w;
      return a + (b - a) * t * t * (3 - 2 * t) + w * t * (1 - t) * (slope(i - 1) * (1 - t) - slope(i) * t);
    }
    return p.at(-1)![1];
  };
}

const far = (x: number, y: number, p: Pt[]) => {
  let best = Infinity;
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1]!, [bx, by] = p[i]!;
    const dx = bx - ax, dy = by - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
};

/** What is pressed into the front at a place, less than 0 inwards. */
function pressed(b: Body, x0: number, x1: number) {
  const { quilt: q, seams = [], folds: f } = b;
  const turn = q ? 1 / (q.a[0] * q.b[1] - q.a[1] * q.b[0]) : 0;
  return (x: number, y: number) => {
    let z = 0;
    if (q && (!q.y || (y > q.y[0] && y < q.y[1]))) {
      const [px, py] = [x - q.at[0], y - q.at[1]];
      const s = (px * q.b[1] - py * q.b[0]) * turn, t = (py * q.a[0] - px * q.a[1]) * turn;
      z += q.deep * (Math.abs(Math.sin(Math.PI * s) * Math.sin(Math.PI * t)) ** 0.42 - 0.85);
    }
    for (const s of seams) z -= s.deep * Math.exp(-far(x, y, s.p) / s.w);
    if (f) z += f.deep * Math.cos(((x - (f.at ?? (x0 + x1) / 2)) / (x1 - x0)) * f.n * 2 * Math.PI) * (1 - smooth(f.y[0], f.y[1], y));
    return z;
  };
}

/** The way out of the outline at a grid point. */
function outward(a: Area, k: number): [number, number] {
  const { n, sd } = a;
  const x = (sd[k - 1] ?? 0) - (sd[k + 1] ?? 0), y = (sd[k - n] ?? 0) - (sd[k + n] ?? 0);
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

export interface Made {
  geometry: T.BufferGeometry;
  /** How far forward the front is. */
  front: (x: number, y: number) => number;
  behind: (x: number, y: number) => number;
  /** The front edge all the way round, for piping. */
  edge?: T.Vector3[][];
}

function meshOf(pos: number[], index: number[]): T.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function bodyOf(b: Body): Made {
  const xs = b.line.map((p) => p[0]), ys = b.line.map((p) => p[1]);
  const [x0, x1, top, foot] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const a = areaOf([b.line, ...(b.holes ?? [])], Math.max(x1 - x0, foot - top) / 118);
  const { n } = a;
  const depth = byHeight(b.d);
  const yOf = (k: number) => a.y0 + Math.floor(k / n) * a.h, xOf = (k: number) => a.x0 + (k % n) * a.h;
  const [atFoot, atSide, atTop] = b.rim;
  const wall = (k: number) => {
    const [x, y] = outward(a, k);
    const [f, s, t] = [Math.max(0, y) ** 2, x * x, Math.max(0, -y) ** 2];
    return (depth(yOf(k)) * (f * atFoot + s * atSide + t * atTop)) / (f + s + t || 1);
  };
  const base = solve(a, Infinity, wall, depth((top + foot) / 2) * atSide);
  const lift = solve(a, b.soft, () => 0);
  let most = 0;
  for (const v of lift) most = Math.max(most, v);
  const press = pressed(b, x0, x1);
  const out = (y: number) => (b.zones ?? []).reduce((v, [from, to, , t = 0]) => Math.max(v, t * smooth(from - a.h, from + a.h * 0.4, y) * (1 - smooth(to - a.h * 0.4, to + a.h, y))), 0);
  const shape = (x: number, y: number, g: number, up: number) => g + (depth(y) - g) * up + press(x, y) * up + out(y);
  const z = new Float32Array(a.sd.length);
  for (let k = 0; k < z.length; k++) if (a.sd[k]! > 0) z[k] = shape(xOf(k), yOf(k), base[k]!, bow(lift[k]! / most));
  const pos: number[] = [];
  const mid = b.z ?? 0;
  const count = a.at.length;
  const between = (f: Float32Array, i: number) => f[a.from[i]![0]]! * (1 - a.from[i]![2]) + f[a.from[i]![1]]! * a.from[i]![2];
  const heights = a.at.map(([x, y], i) => (a.from[i]![0] === a.from[i]![1] ? z[a.from[i]![0]]! : shape(x, y, between(base, i), bow(between(lift, i) / most))));
  a.at.forEach(([x, y], i) => pos.push(x, -y, mid + heights[i]!));
  a.at.forEach(([x, y], i) => pos.push(x, -y, mid - heights[i]!));
  const index = [...a.tris];
  for (let i = 0; i < a.tris.length; i += 3) index.push(a.tris[i]! + count, a.tris[i + 2]! + count, a.tris[i + 1]! + count);
  // From the cut to the outline: rounded off, closer together towards the edge.
  const RINGS = [0.7, 0.42, 0.2, 0.06, 0];
  const rim = new Map<number, { x: number; y: number; z: number; px: number; py: number }>();
  const rounded = new Map<number, number[]>();
  const round = (i: number) => {
    let c = rounded.get(i);
    if (!c) {
      const r = a.rim.get(i)!, [x, y] = a.at[i]!;
      const [g, u] = [between(base, i), between(lift, i) / most];
      const ring = RINGS.map((v) => {
        const [px, py] = [x + r.x * r.far * (1 - v), y + r.y * r.far * (1 - v)];
        const top = r.y < -0.6 && b.folds ? press(px, py) * (1 - bow(u * v)) : 0;
        return [px, py, Math.max(0.3, shape(px, py, g, bow(u * v)) + top)] as const;
      });
      const last = ring.at(-1)!;
      rim.set(i, { x: r.x, y: r.y, z: last[2], px: last[0], py: last[1] });
      c = [1, -1].flatMap((s) => ring.map(([px, py, pz]) => (pos.push(px, -py, mid + s * pz), pos.length / 3 - 1)));
      rounded.set(i, c);
    }
    return c;
  };
  const join = (l: number[], r: number[]) => l.slice(1).forEach((_, k) => index.push(l[k]!, r[k]!, r[k + 1]!, l[k]!, r[k + 1]!, l[k + 1]!));
  // The wall between: folded in at the sides, a lip where it is open.
  const COLUMNS = [0.9, 0.45, 0, -0.45, -0.9];
  // The mouth: where the edge looks up, and the dips and folds between.
  const open = (r: { y: number; px: number; py: number }) => r.y < -0.55 || (r.y < 0.3 && r.py < top + (foot - top) * 0.2 && Math.abs(r.px - (x0 + x1) / 2) < (x1 - x0) * 0.36);
  const columns = new Map<number, number[]>();
  const column = (i: number) => {
    let c = columns.get(i);
    if (!c) {
      const r = rim.get(i)!;
      if (b.mouth && open(r))
        c = [1, -1].flatMap((s) => [[0.5, 1.2], [3.2, 1.2], [4, -2], [4, -30]].map(([into, up]) => (pos.push(r.px, -r.py + up!, mid + s * Math.max(0.2, r.z - into!)), pos.length / 3 - 1)));
      else {
        const fold = (b.tuck ?? 0) * r.x * r.x * (1 - smooth(top, foot, r.py));
        c = COLUMNS.map((s) => {
          const by = out(r.py) - fold * (1 - Math.abs(s)) ** 0.8;
          return pos.push(r.px + r.x * by, -(r.py + r.y * by), mid + r.z * s), pos.length / 3 - 1;
        });
      }
      columns.set(i, c);
    }
    return c;
  };
  const N = RINGS.length;
  for (const [o, i] of a.edge) {
    const [p, q] = [round(i), round(o)];
    join([i, ...p.slice(0, N)], [o, ...q.slice(0, N)]);
    join([o + count, ...q.slice(N)], [i + count, ...p.slice(N)]);
    const [l, r] = [column(i), column(o)];
    if (l.length === 8 && r.length === 8) {
      join([p[N - 1]!, ...l.slice(0, 4)], [q[N - 1]!, ...r.slice(0, 4)]);
      join([q[2 * N - 1]!, ...r.slice(4)], [p[2 * N - 1]!, ...l.slice(4)]);
    } else if (l.length === 5 && r.length === 5) join([p[N - 1]!, ...l, p[2 * N - 1]!], [q[N - 1]!, ...r, q[2 * N - 1]!]);
  }
  carryOn(a, z);
  const front = reading(a, z);
  const next = new Map(a.edge);
  const edge: T.Vector3[][] = [];
  while (b.piping && next.size) {
    const loop: T.Vector3[] = [];
    for (let k = next.keys().next().value!; next.has(k); ) {
      const to = next.get(k)!, r = rim.get(k)!, last = loop.at(-1), p = new T.Vector3(r.px, -r.py, r.z);
      if (!last || last.distanceTo(p) > 4) loop.push(p);
      next.delete(k);
      k = to;
    }
    if (loop.length > 8) edge.push(loop);
  }
  return { geometry: meshOf(pos, index), front: (x, y) => mid + front(x, y), behind: (x, y) => mid - front(x, y), edge };
}

export function overOf(o: Over, body: Made, over = 0): Made {
  const xs = o.line.map((p) => p[0]), ys = o.line.map((p) => p[1]);
  const [top, foot] = [Math.min(...ys), Math.max(...ys)];
  const size = Math.max(Math.max(...xs) - Math.min(...xs), foot - top);
  const a = areaOf([o.line, ...(o.holes ?? [])], Math.max(size / 100, 2));
  const u = solve(a, o.soft ?? o.t * 0.8, () => 0);
  let most = 0;
  for (const v of u) most = Math.max(most, v);
  const [l0, l1] = o.lift ?? [0, 0];
  const under = (x: number, y: number) => body.front(x, y) + over + l0 + (l1 - l0) * clamp((y - top) / (foot - top)) ** 1.5;
  const z = new Float32Array(a.sd.length);
  for (let k = 0; k < z.length; k++) if (a.sd[k]! > 0) z[k] = under(a.x0 + (k % a.n) * a.h, a.y0 + Math.floor(k / a.n) * a.h) + o.t * (0.35 + 0.65 * bow(u[k]! / most));
  const pos: number[] = [];
  const count = a.at.length;
  const share = (i: number) => (u[a.from[i]![0]]! * (1 - a.from[i]![2]) + u[a.from[i]![1]]! * a.from[i]![2]) / most;
  const height = (x: number, y: number, v: number) => under(x, y) + o.t * (0.35 + 0.65 * bow(v));
  a.at.forEach(([x, y], i) => pos.push(x, -y, height(x, y, share(i))));
  a.at.forEach(([x, y]) => pos.push(x, -y, under(x, y) - Math.min(1.5, o.t * 0.4)));
  const index = [...a.tris];
  for (let i = 0; i < a.tris.length; i += 3) index.push(a.tris[i]! + count, a.tris[i + 2]! + count, a.tris[i + 1]! + count);
  // Its edge is rounded off and goes down to the body.
  const rounded = new Map<number, number[]>();
  const round = (i: number) => {
    let c = rounded.get(i);
    if (!c) {
      const r = a.rim.get(i)!, [x, y] = a.at[i]!;
      c = [...[0.6, 0.3, 0.1, 0].map((v) => [v, share(i) * v]), [0, -1]].map(([v, h]) => {
        const [px, py] = [x + r.x * r.far * (1 - v!), y + r.y * r.far * (1 - v!)];
        return pos.push(px, -py, h! < 0 ? under(px, py) - Math.min(1.5, o.t * 0.4) : height(px, py, h!)), pos.length / 3 - 1;
      });
      rounded.set(i, c);
    }
    return c;
  };
  for (const [p, q] of a.edge) {
    const [l, r] = [[q, ...round(q), q + count], [p, ...round(p), p + count]];
    l.slice(1).forEach((_, k) => index.push(l[k]!, r[k]!, r[k + 1]!, l[k]!, r[k + 1]!, l[k + 1]!));
  }
  carryOn(a, z);
  return { geometry: meshOf(pos, index), front: reading(a, z), behind: body.behind };
}
