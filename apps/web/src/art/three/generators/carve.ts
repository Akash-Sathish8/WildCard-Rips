/** OWNER: art. Cut and moulded glass, and measured depth, for bottles the plain loft cannot follow.
 *  "side" on a part: how deep it is at each height, seen from the side. "carve" on a body: flat cut
 *  facets (a convex hull of given corners) or moulded dimples round a turned bottle. Lengths are fitted
 *  units (1/4000 of the item's height); x from the middle, z towards the viewer. */
import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { loopsOf, rowAt, type Row } from './shape';
import { FEW, thin } from './thin';

export interface Side { shape: 'round' | 'oval' | 'box'; at: [y: number, half: number][]; corner?: number; /** A box standing turned: its front looks this many degrees to the right. */ yaw?: number }
export type Carve =
  | { value: 'hull'; points: [number, number, number][]; line?: string; strength?: number; solid?: boolean }
  | { value: 'gem'; count: number; rings: [y: number, radius: number, phase: number][]; line?: string; strength?: number }
  | { value: 'emboss'; paths: string[]; height: number; soft: number; foot?: [x: number, y: number][]; crown?: [x: number, y: number][] }
  | { value: 'dimples'; fine?: number; rings: [y: number, half: number, count: number, depth: number, phase: number, wide?: number][] };

const at = (points: [number, number][], y: number) => {
  let i = 0;
  while (i + 2 < points.length && points[i + 1]![0] < y) i++;
  const [p, q] = [points[i]!, points[i + 1] ?? points[i]!];
  return THREE.MathUtils.lerp(p[1], q[1], q[0] > p[0] ? THREE.MathUtils.clamp((y - p[0]) / (q[0] - p[0]), 0, 1) : 0);
};

/** Gives the levels their own depth. The rounded first and last levels stay rounded. */
export function deepen(rows: Row[], side: Side, k: number): Row[] {
  const n = rows.length;
  return rows.map((r, i) => {
    const edge = i < 3 ? rows[2]! : i > n - 4 ? rows[n - 3]! : r;
    const b = Math.max(0.0015, at(side.at, r.y / k) * k - Math.max(0, edge.a - r.a));
    if (side.yaw && side.shape === 'box') {
      // The outline is the turned box's; its own half width follows from it.
      const t = THREE.MathUtils.degToRad(side.yaw), [c, s] = [Math.cos(t), Math.sin(t)];
      const q = Math.min((side.corner ?? 120) * k, b);
      const a = Math.max(0.002, (r.a - b * s + q * (c + s - 1)) / c), round = Math.min(q, a);
      return { ...r, a, b, rx: round, rz: round, yaw: t };
    }
    const corner = Math.min(r.a, b, (side.corner ?? 120) * k);
    return side.shape === 'box' ? { ...r, b, rx: corner, rz: corner } : { ...r, b, rx: r.a, rz: b };
  });
}

const seen = (g: THREE.BufferGeometry, rows: Row[], top: number, foot: number) => {
  const p = g.attributes.position!;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const r = rowAt(rows, p.getY(i));
    uv[i * 2] = THREE.MathUtils.clamp((p.getX(i) - r.c + r.a) / (2 * r.a), 0, 1);
    uv[i * 2 + 1] = THREE.MathUtils.clamp((top - p.getY(i)) / (top - foot), 0, 1);
  }
  g.setAttribute('seen', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2));
  if (!g.index) g.setIndex(Array.from({ length: p.count }, (_, i) => i));
  return g;
};

/** The outer glass. `rows` keep the photo's outline. */
export function carved(rows: Row[], c: Carve, k: number, top: number, foot: number): THREE.BufferGeometry {
  if (c.value === 'hull') return seen(new ConvexGeometry(c.points.map((p) => new THREE.Vector3(...p).multiplyScalar(k))), rows, top, foot);
  if (c.value === 'gem') {
    // Flat facets between rings of corners; the outline may curve in as well as out.
    const n = c.count;
    const at = ([y, radius, phase]: [number, number, number], j: number) => {
      const t = ((j + phase) / n) * Math.PI * 2;
      return [radius * Math.cos(t) * k, y * k, radius * Math.sin(t) * k];
    };
    const tri: number[] = [];
    c.rings.forEach((ring, i) => {
      const next = c.rings[i + 1];
      for (let j = 0; j < n; j++) {
        const [a, b] = [at(ring, j), at(ring, j + 1)];
        if (i === 0) tri.push(...a, ...b, 0, ring[0] * k, 0);
        if (!next) { tri.push(...b, ...a, 0, ring[0] * k, 0); continue; }
        const shift = Math.round(ring[2] - next[2] + (next[2] > ring[2] ? 0 : 0.01));
        const [d, e] = [at(next, j + shift), at(next, j + 1 + shift)];
        if (next[2] === ring[2]) tri.push(...a, ...d, ...b, ...b, ...d, ...e);
        else if (next[2] > ring[2]) tri.push(...a, ...d, ...b, ...b, ...d, ...e);
        else tri.push(...a, ...d, ...e, ...a, ...e, ...b);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
    g.computeVertexNormals();
    return seen(g, rows, top, foot);
  }
  // Raised drawings, given by their outlines as seen from the front, on the front and the back alike.
  const drawn = c.value === 'emboss' ? c.paths.flatMap((p) => loopsOf(p)) : [];
  const raise = (x: number, y: number) => {
    if (c.value !== 'emboss') return 0;
    let best = Infinity, inside = false;
    for (const l of drawn)
      for (let i = 0; i < l.length; i++) {
        const [a, b] = [l[i]!, l[(i + 1) % l.length]!];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * dx) / dy) inside = !inside;
        const t = THREE.MathUtils.clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        best = Math.min(best, Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y));
      }
    if (!inside) return 0;
    const t = Math.min(1, best / c.soft);
    return c.height * k * Math.sqrt(1 - (1 - t) ** 2);
  };
  const [N, M] = c.value === 'emboss' ? [420, 260] : [c.fine ?? 192, 150];
  const low = rows[0]!.y, high = rows.at(-1)!.y;
  const pos: number[] = [], index: number[] = [], cells = new Int32Array(N * (M + 1) * 2);
  for (let i = 0; i <= M; i++) {
    const r = rowAt(rows, THREE.MathUtils.lerp(low, high, i / M));
    for (let j = 0; j < N; j++) {
      const t = (j / N) * Math.PI * 2;
      let cut = 0;
      for (const [y, half, count, depth, phase, wide = 0.86] of c.value === 'emboss' ? [] : c.rings) {
        const v = (r.y / k - y) / half;
        if (Math.abs(v) >= 1) continue;
        const u = ((((t / (Math.PI * 2)) * count + phase) % 1 + 1) % 1 - 0.5) * 2 / wide;
        const q = 1 - u * u - v * v;
        if (q > 0) cut = Math.max(cut, depth * k * Math.min(1, q * 1.5) ** 0.8);
      }
      if (drawn.length) cut = -raise((r.c + r.a * Math.sin(t)) / k, r.y / k) * Math.min(1, Math.abs(Math.cos(t)) * 3);
      pos.push(r.c + (r.a - cut) * Math.sin(t), r.y, (r.b - cut) * Math.cos(t));
      // An arched foot or a dipped shoulder: the outline a row by row loft cannot follow.
      if (c.value === 'emboss' && (c.foot || c.crown)) {
        const [x, o] = [pos.at(-3)! / k, pos.length - 2];
        if (c.foot) pos[o] = Math.max(pos[o]!, at(c.foot, x) * k);
        if (c.crown) pos[o] = Math.min(pos[o]!, at(c.crown, x) * k);
      }
      if (i < M) { const a = i * N + j, b = i * N + ((j + 1) % N); cells.set([index.length, index.length + 6], a * 2); index.push(a, b, a + N, b, b + N, a + N); }
    }
  }
  for (const [ring, y, up] of [[0, low, false], [M, high, true]] as const) {
    const o = pos.length / 3;
    pos.push(0, c.value !== 'emboss' ? y : up ? Math.min(y, c.crown ? at(c.crown, 0) * k : y) : Math.max(y, c.foot ? at(c.foot, 0) * k : y), 0);
    for (let j = 0; j < N; j++) { const a = ring * N + j, b = ring * N + ((j + 1) % N); index.push(o, up ? a : b, up ? b : a); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return thin(seen(g, rows, top, foot), { across: N, down: M + 1, wrap: true, sheets: [{ at: Array.from({ length: N * (M + 1) }, (_, i) => i) }], cells }, k);
}

/** The bright cut edges between facets. */
export function cutLines(g: THREE.BufferGeometry, color: string, strength = 0.5): THREE.LineSegments {
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(g, 6), new THREE.LineBasicMaterial({ color, transparent: true, opacity: strength, depthWrite: false }));
  lines.name = 'cut';
  // A line is not something to hold: it would catch every finger near the bottle.
  lines.raycast = () => {};
  lines.renderOrder = 3;
  return lines;
}

/** A piece blown up from its flat outline: thick in the middle, closed at the edge. `depth` half its
 *  thickness, `soft` how far in from the edge it reaches that, `bumps` [x, y, rx, ry, height] on both faces,
 *  `bend` how far its ends fall back at x = 1000 from `at` (a bow round a neck), `lean` how far it comes forward per 1000 below y, `flat` a plain back. */
export interface Puff { depth: number; soft: number; step?: number; bumps?: [number, number, number, number, number][]; bend?: number; at?: number; lean?: [y: number, per: number]; flat?: boolean }

export function puff(path: string, f: Puff, k: number, p: { top: number; foot: number }, few = FEW): THREE.BufferGeometry {
  const loops = loopsOf(path);
  const all = loops.flat();
  const [x0, x1] = [Math.min(...all.map((q) => q[0])), Math.max(...all.map((q) => q[0]))];
  const [y0, y1] = [Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[1]))];
  const step = f.step ?? Math.max(12, Math.max(x1 - x0, y1 - y0) / 80);
  const [nx, ny] = [Math.ceil((x1 - x0) / step) + 1, Math.ceil((y1 - y0) / step) + 1];
  const near = (x: number, y: number) => {
    let best = Infinity, bx = x, by = y, inside = false;
    for (const l of loops)
      for (let i = 0; i < l.length; i++) {
        const [a, b] = [l[i]!, l[(i + 1) % l.length]!];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * dx) / dy) inside = !inside;
        const t = THREE.MathUtils.clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const d = Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
        if (d < best) [best, bx, by] = [d, a[0] + t * dx, a[1] + t * dy];
      }
    return { inside, d: best, x: bx, y: by };
  };
  const pos: number[] = [], uv: number[] = [], index: number[] = [], cells = new Int32Array((nx + 1) * (ny + 1) * 2);
  const id = new Map<number, number>();
  const spots = Array.from({ length: (nx + 1) * (ny + 1) }, (_, i) => near(x0 + (i % (nx + 1)) * step, y0 + Math.floor(i / (nx + 1)) * step));
  const put = (i: number) => {
    const had = id.get(i);
    if (had !== undefined) return had;
    const s = spots[i]!;
    const x = s.inside ? x0 + (i % (nx + 1)) * step : s.x, y = s.inside ? y0 + Math.floor(i / (nx + 1)) * step : s.y;
    const t = s.inside ? Math.min(1, s.d / f.soft) : 0;
    let h = f.depth * Math.sqrt(1 - (1 - t) ** 2);
    for (const [bx, by, rx, ry, up] of f.bumps ?? []) h += up * Math.exp(-(((x - bx) / rx) ** 2) - ((y - by) / ry) ** 2) * t;
    const z = -(f.bend ?? 0) * ((x - (f.at ?? 0)) / 1000) ** 2 + (f.lean ? ((f.lean[0] - y) / 1000) * f.lean[1] : 0);
    const o = pos.length / 3;
    pos.push(x * k, y * k, (z + h) * k, x * k, y * k, (z - (f.flat ? 0 : h)) * k);
    const u = (x - x0) / (x1 - x0), v = THREE.MathUtils.clamp((p.top - y) / (p.top - p.foot), 0, 1);
    uv.push(u, v, u, v);
    id.set(i, o);
    return o;
  };
  const face = (a: number, b: number, c: number) => { index.push(a, b, c, a + 1, c + 1, b + 1); };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = [j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i];
      const n = c.filter((q) => spots[q]!.inside).length;
      if (n < 2) continue;
      const [q, r, s, t] = c.map(put) as [number, number, number, number];
      cells.set([index.length, index.length + 12], c[0]! * 2);
      face(q, r, s);
      face(q, s, t);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('seen', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const at = Int32Array.from(spots, (_, i) => id.get(i) ?? -1);
  return thin(g, { across: nx + 1, down: ny + 1, sheets: [{ at }, { at: at.map((v) => (v < 0 ? v : v + 1)), flip: true }], cells }, k, few);
}
