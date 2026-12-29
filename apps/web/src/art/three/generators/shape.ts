/**
 * OWNER: art. Solid shapes from a photo's flat outlines: lofts (a cross-section that follows the
 * outline up the item), their front surface, and print laid on it. Fitted lengths are 1/4000 of the
 * item's height; everything here is already in stage units (1 = 10 cm).
 */
import * as THREE from 'three';
import type { Art, Guess, Part } from '../../../../scripts/three-fit/schema';
import { printPath } from './printPath';

import type { Ornament } from './ornament';
import { deepen, type Side } from './carve';
import { thin } from './thin';
import { dress, edgeHeight, reliefEdge, reliefFront, sides, type Relief } from './relief';

export const UNITS = 4000;
type Point = [number, number];
const { clamp, lerp } = THREE.MathUtils;

/** The fitted paths (M, C, l, L, Z) as closed loops. */
export function loopsOf(path: string): Point[][] {
  const loops: Point[][] = [];
  let cur: Point[] = [];
  for (const [, op, body] of printPath(path).matchAll(/([MCLlZ])([^MCLlZ]*)/g)) {
    const v = (body!.match(/-?\d+/g) ?? []).map(Number);
    if (op === 'M') loops.push((cur = [[v[0]!, v[1]!]]));
    else if (op === 'l') for (let i = 0; i + 1 < v.length; i += 2) cur.push([cur.at(-1)![0] + v[i]!, cur.at(-1)![1] + v[i + 1]!]);
    else if (op === 'L') for (let i = 0; i + 1 < v.length; i += 2) cur.push([v[i]!, v[i + 1]!]);
    else if (op === 'C') {
      const a = cur.at(-1)!;
      const at = (q: 0 | 1, t: number) => (1 - t) ** 3 * a[q] + 3 * (1 - t) ** 2 * t * v[q]! + 3 * (1 - t) * t * t * v[2 + q]! + t ** 3 * v[4 + q]!;
      const n = clamp(Math.ceil(Math.hypot(v[4]! - a[0], v[5]! - a[1]) / 25), 3, 32);
      for (let i = 1; i <= n; i++) cur.push([at(0, i / n), at(1, i / n)]);
    }
  }
  return loops;
}

/** The outermost crossings of a line across the loops: `axis` 1 at height `at`, 0 at a place across. */
export function spanAt(loops: Point[][], at: number, axis: 0 | 1 = 1): Point | null {
  let [lo, hi] = [Infinity, -Infinity];
  const o = (1 - axis) as 0 | 1;
  for (const l of loops)
    for (let i = 0; i < l.length; i++) {
      const p = l[i]!;
      const q = l[(i + 1) % l.length]!;
      if (p[axis] > at === q[axis] > at) continue;
      const x = p[o] + ((q[o] - p[o]) * (at - p[axis])) / (q[axis] - p[axis]);
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
  return hi > lo ? [lo, hi] : null;
}

/** One level of a loft: height, middle, half width and depth, and the corners' two radii. */
export interface Row {
  y: number;
  c: number;
  a: number;
  b: number;
  rx: number;
  rz: number;
  relief?: Relief;
  band?: number;
  ornament?: Ornament;
  /** Turned about its own upright axis (radians). */
  yaw?: number;
  mountX?: number;
  facets?: number;
}

/** Turns a half width into the rest of its cross-section. */
export type Section = (a: number) => Pick<Row, 'b' | 'rx' | 'rz'>;
export const round: Section = (a) => ({ b: a, rx: a, rz: a });

/** The levels of a part, close together wherever its outline turns. `k`: stage units per fitted unit. */
export function rowsOf(part: Pick<Part, 'path' | 'top' | 'foot'> & { thin?: number }, k: number, section: Section): Row[] {
  const loops = loopsOf(part.path);
  const { top, foot } = part;
  const tall = top - foot;
  // The traced line may end just short of the part's own top and foot.
  const [low, high] = loops.flat().reduce(([a, b], [, y]) => [Math.min(a, y), Math.max(b, y)], [Infinity, -Infinity]);
  const inner = Math.min(3, tall / 8);
  const cut = (y: number): Point | null => spanAt(loops, clamp(y, Math.max(foot, low) + inner, Math.min(top, high) - inner));
  const seen = new Map<number, Point>();
  const take = (y: number) => {
    const s = cut(y);
    if (s) seen.set(y, s);
    return s;
  };
  // `step`: levels no closer than this (fitted units), for a curved outline that would take too many.
  const least = (part as { step?: number }).step ?? 8;
  const n = Math.max(4, Math.ceil(tall / Math.max(60, least)));
  const fill = (y0: number, s0: Point | null, y1: number, s1: Point | null) => {
    if (!s0 || !s1 || y1 - y0 < least || Math.max(Math.abs(s0[0] - s1[0]), Math.abs(s0[1] - s1[1])) < 24) return;
    const y = (y0 + y1) / 2;
    const s = take(y);
    fill(y0, s0, y, s);
    fill(y, s, y1, s1);
  };
  let [py, ps] = [foot, take(foot)] as [number, Point | null];
  for (let i = 1; i <= n; i++) {
    const y = foot + (tall * i) / n;
    const s = take(y);
    fill(py, ps, y, s);
    [py, ps] = [y, s];
  }
  const levels = [...seen].sort((p, q) => p[0] - q[0]);
  const rows = (part.thin ? thinned(levels, part.thin) : levels).map(([y, [l, r]]): Row => {
    const a = Math.max(0.0015, ((r - l) / 2) * k);
    return { y: y * k, c: ((l + r) / 2) * k, a, ...section(a) };
  });
  if (rows.length < 2) throw new Error('a part has no outline');
  const { relief: f, ornament, side } = part as { relief?: Relief; ornament?: Ornament; side?: Side };
  /** The outline closes in a pole there, like a ball's: no rounded lip is added. */
  const { pole } = part as { pole?: 'top' | 'foot' };
  const eased = pole ? soften(rows, section).filter((r) => (pole === 'top' ? r.y < rows.at(-1)!.y - 0.008 : r.y > rows[0]!.y + 0.008)) : soften(rows, section);
  if (pole === 'top') eased.push(...rows.filter((r) => r.y > eased.at(-1)!.y + 0.0005));
  if (pole === 'foot') eased.unshift(...rows.filter((r) => r.y < eased[0]!.y - 0.0005));
  const smooth = side ? deepen(eased, side, k) : eased;
  if (ornament) smooth[0]!.ornament = { ...ornament, width: ornament.width * k, ...('height' in ornament && { height: ornament.height * k }) };
  const dressed = f ? dress(smooth, f, (y) => rowAt(smooth, y)) : smooth;
  const { mountX, facets } = part as { mountX?: number; facets?: number };
  if (mountX !== undefined) dressed[0]!.mountX = mountX * k;
  if (facets) {
    // A briolette has discrete tiers. Alternate the phase of the cuts
    // between tiers and split normals along the edges of every facet.
    const tiers = [0, 0.12, 0.31, 0.53, 0.76, 0.93, 1].map((t) => rowAt(dressed, (foot + t * tall) * k));
    for (const r of tiers) r.facets = facets;
    return tiers;
  }
  return dressed;
}

/** Only the levels the outline needs: the rest lie within `slack` fitted units of a straight line between them. */
function thinned(levels: [number, Point][], slack: number): [number, Point][] {
  const [first, last] = [levels[0]!, levels.at(-1)!];
  let [at, worst] = [0, slack];
  for (let i = 1; i < levels.length - 1; i++) {
    const [y, [l, r]] = levels[i]!;
    const t = (y - first[0]) / (last[0] - first[0]);
    const d = Math.max(Math.abs(l - lerp(first[1][0], last[1][0], t)), Math.abs(r - lerp(first[1][1], last[1][1], t)));
    if (d > worst) [at, worst] = [i, d];
  }
  if (!at) return levels.length > 2 ? [first, levels[levels.length >> 1]!, last] : levels;
  return [...thinned(levels.slice(0, at + 1), slack).slice(0, -1), ...thinned(levels.slice(at), slack)];
}

/** Edges are never razor sharp: the first and last levels round off. */
function soften(rows: Row[], section: Section): Row[] {
  const end = (row: Row, dir: 1 | -1): Row[] => {
    const e = Math.min(0.007, row.a * 0.12, (rows.at(-1)!.y - rows[0]!.y) * 0.12);
    return [
      [1, 0],
      [0.3, 0.3],
      [0, 1],
    ].map(([in_, up]) => {
      const a = row.a - in_! * e;
      return { ...row, y: row.y + dir * up! * e, a, ...section(a) };
    });
  };
  const low = end(rows[0]!, 1);
  const high = end(rows.at(-1)!, -1).reverse();
  return [...low, ...rows.filter((r) => r.y > low[2]!.y + 0.001 && r.y < high[0]!.y - 0.001), ...high];
}

/** A smaller copy, `wall` in from the sides, between two heights. */
export function inset(rows: Row[], wall: number, from: number, to: number): Row[] {
  const out: Row[] = [];
  const put = (r: Row) => {
    const a = r.a - wall;
    const b = r.b - wall;
    if (a > 0.012 && b > 0.012) out.push({ ...r, a, b, rx: clamp(r.rx - wall, 0.012, a), rz: clamp(r.rz - wall, 0.012, b) });
  };
  put({ ...rowAt(rows, from), y: from });
  for (const r of rows) if (r.y > from + 0.004 && r.y < to - 0.004) put(r);
  put({ ...rowAt(rows, to), y: to });
  // A rounded floor and shoulder.
  const e = Math.min(0.03, (to - from) * 0.1);
  for (const r of out) {
    const d = Math.min(r.y - from, to - r.y);
    if (d >= e) continue;
    const in_ = (e - Math.sqrt(Math.max(0, e * e - (e - d) ** 2))) * 0.8;
    r.a = Math.max(0.01, r.a - in_);
    r.b = Math.max(0.01, r.b - in_);
    r.rx = Math.min(r.rx, r.a);
    r.rz = Math.min(r.rz, r.b);
  }
  return out;
}

/** The level at a height. */
export function rowAt(rows: Row[], y: number): Row {
  const i = rows.findIndex((r) => r.y >= y);
  if (i === 0) return rows[0]!;
  if (i < 0) return rows.at(-1)!;
  const p = rows[i - 1]!;
  const q = rows[i]!;
  const t = q.y > p.y ? (y - p.y) / (q.y - p.y) : 0;
  const at = (key: 'a' | 'b' | 'c' | 'rx' | 'rz' | 'band') => lerp(p[key]!, q[key]!, t);
  return { ...(p.yaw && { yaw: p.yaw }), ...(p.relief && { relief: p.relief, band: at('band') }), y, c: at('c'), a: at('a'), b: at('b'), rx: at('rx'), rz: at('rz') };
}

/** Points round a cross-section. */
export const AROUND = 80;
function edge(r: Row, j: number): [x: number, z: number, nx: number, nz: number] {
  if (r.yaw) {
    const [x, z, nx, nz] = edge({ ...r, yaw: 0, c: 0 }, j), [c, s] = [Math.cos(r.yaw), Math.sin(r.yaw)];
    return [r.c + x * c + z * s, z * c - x * s, nx * c + nz * s, nz * c - nx * s];
  }
  if (r.relief) return reliefEdge(r, j);
  const per = AROUND / 4;
  const q = Math.floor(j / per) % 4;
  const t = ((q + (j % per) / (per - 1)) * Math.PI) / 2;
  const [cx, cz] = [Math.cos(t), Math.sin(t)];
  const sx = q === 0 || q === 3 ? 1 : -1;
  const sz = q < 2 ? 1 : -1;
  const n = Math.hypot(cx / r.rx, cz / r.rz);
  return [r.c + sx * (r.a - r.rx) + cx * r.rx, sz * (r.b - r.rz) + cz * r.rz, cx / r.rx / n, cz / r.rz / n];
}

/** A closed solid through the levels (low to high). `seen`: the heights the photo's colours start and end at. */
export function loft(rows: Row[], seen: { top: number; foot: number }, ends: { top?: boolean; foot?: boolean; inward?: boolean; /** Drawn with fewer triangles from this many on (thin.ts). Absent: as it is made. */ few?: number; /** One fitted unit: let a small piece have fewer points round it. */ unit?: number } = {}): THREE.BufferGeometry {
  const { top = true, foot = true, inward = false, few } = ends;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const s = inward ? -1 : 1;
  const tri = (a: number, b: number, c: number) => index.push(a, inward ? c : b, inward ? b : c);
  const down = (y: number) => clamp((seen.top - y) / (seen.top - seen.foot), 0, 1);
  const cuts = rows[0]!.facets;
  const per = AROUND / 4;
  // A small piece among others takes only the points its corners need to look round.
  const bow = Math.max(...rows.map((r) => Math.max(r.rx, r.rz))), off = (ends.unit ?? 0) * 1.5;
  const n = off && !cuts && !rows[0]!.relief ? clamp(1 + Math.ceil(Math.PI / 4 / Math.acos(1 - Math.min(0.5, off / bow))), 6, per) : per;
  const spots = n < per ? Array.from({ length: n * 4 }, (_, i) => Math.floor(i / n) * per + Math.round(((i % n) * (per - 1)) / (n - 1))) : undefined;
  const N = spots?.length ?? cuts ?? (rows[0]!.relief ? sides(rows[0]!) : AROUND);
  const point = (r: Row, j: number, i: number) => {
    if (!cuts) return edge(r, spots?.[j] ?? j);
    const t = (j + (i % 2) / 2) * 2 * Math.PI / cuts;
    return [r.c + r.a * Math.cos(t), r.b * Math.sin(t), Math.cos(t), Math.sin(t)] as const;
  };
  rows.forEach((r, i) => {
    const before = rows[Math.max(0, i - 1)]!;
    const after = rows[Math.min(rows.length - 1, i + 1)]!;
    const dy = Math.max(1e-5, after.y - before.y);
    for (let j = 0; j < N; j++) {
      const [x, z, nx, nz] = point(r, j, i);
      const p = edge(before, spots?.[j] ?? j);
      const q = edge(after, spots?.[j] ?? j);
      const lean = -(((q[0] - p[0]) * nx + (q[1] - p[1]) * nz) / dy);
      const l = Math.hypot(1, lean) * s;
      pos.push(x, edgeHeight(r, x), z);
      nor.push(nx / l, lean / l, nz / l);
      uv.push((x - r.c + r.a) / (2 * r.a), down(r.y));
      if (i + 1 < rows.length) {
        const a = i * N + j;
        const b = i * N + ((j + 1) % N);
        if ((cuts && i % 2 === 1) || (r.relief?.value === 'studs' && (j % 2 === 1) === (Math.round(r.band! * 2 * r.relief.n!) % 2 === 1))) {
          tri(a, a + N, b + N);
          tri(a, b + N, b);
        } else {
          tri(a, a + N, b);
          tri(b, a + N, b + N);
        }
      }
    }
  });
  const lid = (r: Row, up: 1 | -1) => {
    const o = pos.length / 3;
    pos.push(r.c, edgeHeight(r, r.c), 0);
    nor.push(0, up * s, 0);
    uv.push(0.5, down(r.y));
    for (let j = 0; j < N; j++) {
      const [x, z] = point(r, j, up > 0 ? rows.length - 1 : 0);
      pos.push(x, edgeHeight(r, x), z);
      nor.push(0, up * s, 0);
      uv.push((x - r.c + r.a) / (2 * r.a), down(r.y));
      const a = o + 1 + j;
      const b = o + 1 + ((j + 1) % N);
      tri(o, up > 0 ? b : a, up > 0 ? a : b);
    }
  };
  if (foot) lid(rows[0]!, -1);
  if (top) lid(rows.at(-1)!, 1);
  let mesh = geometry(pos, nor, uv, index);
  if (few && !cuts && rows[0]!.relief?.value !== 'studs') {
    const cells = new Int32Array(rows.length * N * 2);
    for (let c = 0; c < (rows.length - 1) * N; c++) cells.set([c * 6, c * 6 + 6], c * 2);
    mesh = thin(mesh, { across: N, down: rows.length, wrap: true, sheets: [{ at: Array.from({ length: rows.length * N }, (_, i) => i), flip: !inward }], cells }, Math.abs(seen.top - seen.foot) / UNITS, few);
  }
  if (rows[0]!.mountX !== undefined) mesh.userData.mountX = rows[0]!.mountX;
  if (cuts || rows[0]!.relief?.value === 'studs') {
    const flat = mesh.toNonIndexed();
    flat.computeVertexNormals();
    flat.setIndex(Array.from({ length: index.length }, (_, i) => i));
    mesh.dispose();
    return flat;
  }
  if (rows[0]!.ornament) mesh.userData.ornament = rows[0]!.ornament;
  return mesh;
}

export function geometry(pos: number[], nor: number[], uv: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('seen', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(pos.length ? Array.from({ length: (pos.length / 3) * 2 }, (_, i) => pos[(i >> 1) * 3 + (i & 1)]! * 2) : [], 2));
  g.setIndex(index);
  return g;
}

/** A ring between a loft's foot and the circle inside it (a cap's lower edge). */
export function rim(outer: Row, inner: Row, seen: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  if (outer.relief || outer.facets) {
    // A faceted lip and a circular socket have unrelated vertex counts and start angles.
    // Use their actual boundary vertices so both seams meet, even under the overhang.
    const ring = (r: Row, count: number) => {
      const points: THREE.Vector2[] = [];
      for (let j = 0; j < count; j++) {
        const t = j * 2 * Math.PI / count;
        const [x, z] = r.facets ? [r.c + r.a * Math.cos(t), r.b * Math.sin(t)] : edge(r, j);
        const point = new THREE.Vector2(x, z);
        if (point.distanceToSquared(points.at(-1) ?? point) < 1e-16 && points.length) continue;
        if (points.length && point.distanceToSquared(points[0]!) < 1e-16) continue;
        points.push(point);
        pos.push(x, r.y, z);
      }
      return points;
    };
    const outside = ring(outer, outer.facets ?? sides(outer));
    const hole = ring(inner, AROUND);
    for (const face of THREE.ShapeUtils.triangulateShape(outside, [hole])) index.push(...face);
  } else {
    for (let j = 0; j < AROUND; j++) {
      for (const r of [outer, inner]) {
        const [x, z] = edge(r, j);
        pos.push(x, r.y, z);
      }
      const a = j * 2;
      const b = ((j + 1) % AROUND) * 2;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const n = pos.length / 3;
  return geometry(pos, Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? -1 : 0)), Array.from({ length: n * 2 }, (_, i) => (i % 2 ? seen : 0.5)), index);
}

/** The front of a loft at a point of its face: depth and normal. */
export function front(rows: Row[], x: number, y: number): [z: number, nx: number, nz: number] {
  const r = rowAt(rows, y);
  const u = clamp(x - r.c, -r.a * 0.995, r.a * 0.995);
  if (r.relief) return reliefFront(r, u + r.c);
  const t = clamp((Math.abs(u) - (r.a - r.rx)) / r.rx, 0, 0.995);
  const w = Math.sqrt(1 - t * t);
  const n = Math.hypot(t / r.rx, w / r.rz);
  return [r.b - r.rz + r.rz * w, (Math.sign(u) * t) / r.rx / n, w / r.rz / n];
}

/** Share of a triangle mesh's volume that is the right way out: over 0 when its faces look outwards. */
export function volume(g: THREE.BufferGeometry): number {
  const p = g.attributes.position!;
  const i = g.index!;
  let v = 0;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let q = 0; q < i.count; q += 3) {
    a.fromBufferAttribute(p, i.getX(q));
    b.fromBufferAttribute(p, i.getX(q + 1));
    c.fromBufferAttribute(p, i.getX(q + 2));
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

type PrintLayer = Art & { relief?: Guess<'raised'> & { bevel?: [width: number, light: string, shade: string] } };

/** Panels and lettering drawn sharp, once, from their paths. Null when there are none. */
export function printOf(art: PrintLayer[], k: number): { map: THREE.CanvasTexture; x0: number; y0: number; x1: number; y1: number } | null {
  if (!art.length) return null;
  const layers = art.map((a) => ({ ...a, path: printPath(a.path) }));
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const a of layers)
    for (const l of loopsOf(a.path))
      for (const [x, y] of l) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(y0) || !Number.isFinite(y1) || x1 < x0 || y1 < y0) return null;
  const pad = 14;
  [x0, y0, x1, y1] = [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  const s = Math.min(1, 2048 / Math.max(1, x1 - x0, y1 - y0));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.ceil((x1 - x0) * s)), height: Math.max(1, Math.ceil((y1 - y0) * s)) });
  const g = canvas.getContext('2d')!;
  g.setTransform(s, 0, 0, -s, -x0 * s, y1 * s);
  for (const a of layers) {
    const bevel = a.relief?.bevel;
    if (bevel) {
      const [width, light, shade] = bevel;
      for (const sign of [-1, 1]) {
        g.save();
        g.translate(sign * width * 0.65, -sign * width);
        g.fillStyle = sign < 0 ? light : shade;
        g.fill(new Path2D(a.path));
        g.restore();
      }
    }
    g.fillStyle = a.color;
    g.fill(new Path2D(a.path));
  }
  const map = new THREE.CanvasTexture(canvas);
  // A shallow stamp catches the studio lights along the edges of its
  // raised strokes. Soften the height profile only, keeping the ink sharp.
  if (art.some((a) => a.relief?.value === 'raised')) {
    const height = canvas.cloneNode() as HTMLCanvasElement;
    const relief = height.getContext('2d')!;
    relief.fillStyle = 'black';
    relief.fillRect(0, 0, height.width, height.height);
    relief.setTransform(g.getTransform());
    relief.fillStyle = 'white';
    relief.filter = `blur(${Math.max(1, 5 * s)}px)`;
    for (const a of layers) if (a.relief?.value === 'raised') relief.fill(new Path2D(a.path));
    const bump = new THREE.CanvasTexture(height);
    bump.flipY = false;
    map.userData.bump = bump;
    map.addEventListener('dispose', () => bump.dispose());
  }
  // Raw and weighted by cover: seen.ts turns it into light after the averaging.
  map.premultiplyAlpha = true;
  map.anisotropy = 8;
  // Rows run down from the top, as in the photo's colours.
  map.flipY = false;
  return { map, x0: x0 * k, y0: y0 * k, x1: x1 * k, y1: y1 * k };
}

/** The piece of surface print lies on: `at` gives depth and normal for a point of the face. */
export function sticker(box: { map?: THREE.CanvasTexture; x0: number; y0: number; x1: number; y1: number }, at: (x: number, y: number) => [number, number, number], lift = 0.0016): THREE.BufferGeometry {
  const [nx, ny] = [48, 40];
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const x = lerp(box.x0, box.x1, i / nx);
      const y = lerp(box.y1, box.y0, j / ny);
      const [z, nX, nZ] = at(x, y);
      pos.push(x, y, z + lift);
      nor.push(nX, 0, nZ);
      uv.push(i / nx, j / ny);
      const a = j * (nx + 1) + i;
      if (i < nx && j < ny) index.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
    }
  const surface = geometry(pos, nor, uv, index);
  if (box.map?.userData.bump) surface.setAttribute('uv', surface.getAttribute('seen'));
  return surface;
}
