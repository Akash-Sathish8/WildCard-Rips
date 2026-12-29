/**
 * OWNER: art. Golf bundles and gear built from plain solids (item.model.kit): boxes, cut plates, turned parts, balls, tubes and
 * bent sheets, each standing where the solved camera of the photo saw it. A face turned to that camera wears the photo,
 * projected; every other face wears the piece's own colour. Any units, y up, z to the viewer.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { creased } from '../../crease';
import { disposeObject } from '../../dispose';
import type { GolfItem } from '../../../../../scripts/three-fit/schema-golf';
import type { Item } from '../../stage';
import { paint } from '../seen';
import { skinBodies, skinImage } from './skin';

type Rect = [number, number, number, number];
type Side = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';
type V3 = [number, number, number];
type Solid =
  | { t: 'box'; size: V3; r?: number; /** Small fittings: no extra cuts. */ coarse?: boolean }
  | { t: 'plate'; path: number[][]; deep: number; /** Bent metal: how far its front and its back stand out at each height, lowest first. */ bend?: [number, number, number][]; r?: number; /** Flat to the camera: no extra cuts. */ coarse?: boolean; /** Rounded like a cushion or a rod instead of flat with a small edge. */ puff?: boolean }
  | { t: 'lathe'; pts: [number, number][]; seg?: number }
  | { t: 'ball'; r: number; dimples?: number; /** Its own print all round: two round pictures, the half that faced the camera and the half behind, by angle from the middle. */ globe?: [Rect, Rect]; /** Its outline as photographed: reach by angle from +x, anticlockwise. */ outline?: number[]; /** Places where an outer layer is gone: outlines over x and y, and how far down the next layer lies. */ cuts?: { path: number[]; to: number }[] }
  | { t: 'shell'; /** How finely it is cut into triangles. */ fine?: number; /** The plain colour of its cut edge, which then never wears the photo. */ edge?: string; /** How rounded the outer corner of its cut edge looks: 0 sharp, 1 round. */ rolled?: number; /** The inside of a layer: one bare face at `r`, seen from within. */ lining?: boolean; /** One layer of a cut-open ball. */ r: number; /** How far down its cut edge goes. */ inner: number; dimples?: number; /** Soft contact shadow along edges: plane, how dark, how wide, and another plane past which it is. */ shade?: number[][]; /** Openings: where a direction from the middle lies beyond every plane [x, y, z, reach] of one of them. */ open: [number, number, number, number][][] }
  | { t: 'tube'; pts: V3[]; r: number }
  | { t: 'sheet'; n: number; pts: number[]; deep: number }
  /** A strap: a smooth line through y, z points, as wide as `w` says at each of them (half widths over x), with rounded edges. */
  | { t: 'band'; line: [number, number][]; w: number[]; deep: number; cuts?: number }
  /** A housing swept along +x. Each ring: its top point (x, y), its bottom point (x, y), half its width and its corner radius; `rim` rounds both ends. */
  | { t: 'loft'; rings: [number, number, number, number, number, number][]; rim: number; /** Fewer cuts, for a long camera. */ coarse?: boolean; /** An open front: how far its inside goes back, and how thick its wall is. */ mouth?: [number, number] }
  /** Any closed body worked out beforehand, kept in the kit's `file`: `part` is where it starts (bytes), its corner points (16-bit, times `unit`) and its triangles; edges sharper than `crease` stay sharp. */
  | { t: 'mesh'; part: [start: number, points: number, triangles: number]; unit: number; crease?: number };
export type Piece = Solid & {
  name?: string;
  at?: V3;
  /** Quaternion. */
  q?: [number, number, number, number];
  /** Which part of the skin (pixels) shows which part of the photo (pixels); faces turned further away than `face` stay plain. */
  photo?: { rect: Rect; crop: Rect; face?: number; back?: boolean };
  /** A picture of its own for the faces that look the other way: planar over the piece's own x and y. */
  rear?: Rect;
  /** The rear picture also covers top, bottom and ends: everything the photo does not. */
  wrap?: boolean;
  /** Boxes: a straightened picture for each side that has one, named by where it looks. */
  faces?: Partial<Record<Side, Rect>>;
  color: string;
  metal?: number;
  rough?: number;
  clear?: number;
  /** Netting and film: the picture's own alpha. */
  sheer?: number;
};
export interface Kit {
  camera: { eye: V3; q: [number, number, number, number]; f: number; size: [number, number]; /** Middle of the lens, photo pixels. */ c: [number, number] };
  pieces: Piece[];
  /** The bodies of its `mesh` pieces, one after the other: <id>.mesh.bin beside the item. */
  file?: string;
}
export const kitOf = (item: GolfItem) => (item.model as unknown as { kit?: Kit } | undefined)?.kit;

function swap<T extends THREE.BufferGeometry>(from: THREE.BufferGeometry, to: T): T {
  if (to !== from) from.dispose();
  return to;
}
function crease(g: THREE.BufferGeometry, angle: number): THREE.BufferGeometry {
  return swap(g, creased(g, angle));
}

function solid(p: Piece, bodies?: ArrayBuffer): THREE.BufferGeometry {
  if (p.t === 'box') {
    const [w, h, d] = p.size;
    if (p.coarse) return new RoundedBoxGeometry(w, h, d, 2, p.r ?? 0.001);
    if (p.r) {
      const box = new RoundedBoxGeometry(w, h, d, 4, p.r);
      return swap(box, new TessellateModifier(Math.max(w, h, d) / 12, 7).modify(box));
    }
    const box = new THREE.BoxGeometry(w, h, d, 14, 14, 14);
    return swap(box, box.toNonIndexed());
  }
  if (p.t === 'plate') {
    const [outer, ...holes] = p.path.map((l) => Array.from({ length: l.length / 2 }, (_, i) => new THREE.Vector2(l[2 * i]!, l[2 * i + 1]!)));
    const shape = new THREE.Shape(outer);
    shape.holes = holes.map((h) => new THREE.Path(h));
    if (p.puff) return cushion(shape, p.path, p.deep);
    const r = Math.min(p.r ?? 0.003, p.deep * 0.49);
    const g = new THREE.ExtrudeGeometry(shape, { depth: p.deep - 2 * r, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 4 }).translate(0, 0, r - p.deep / 2);
    if (p.bend) return bend(g, p.bend, r);
    if (p.coarse) return crease(g.index ? swap(g, g.toNonIndexed()) : g, 0.6);
    g.computeBoundingBox();
    const s = g.boundingBox!.getSize(new THREE.Vector3());
    return crease(swap(g, new TessellateModifier(Math.max(s.x, s.y) / 14, 8).modify(g)), 0.6);
  }
  if (p.t === 'lathe') return crease(new THREE.LatheGeometry(p.pts.map(([r, y]) => new THREE.Vector2(r, y)), p.seg ?? 72), p.seg && p.seg < 13 ? 0.2 : 0.7);
  if (p.t === 'shell') return shell(p);
  if (p.t === 'ball') {
    const g = new THREE.IcosahedronGeometry(p.r, p.dimples ? (p.r > 0.2 ? 50 : 30) : 24);
    if (p.dimples) dimple(g, p.r, p.dimples);
    if (p.cuts || p.outline) carve(g, p);
    g.computeVertexNormals();
    return crease(g, 0.9);
  }
  if (p.t === 'tube') {
    const c = p.pts.length > 2 ? new THREE.CatmullRomCurve3(p.pts.map((v) => new THREE.Vector3(...v)), false, 'centripetal') : new THREE.LineCurve3(new THREE.Vector3(...p.pts[0]!), new THREE.Vector3(...p.pts[1]!));
    const rawBody = new THREE.TubeGeometry(c, p.pts.length > 2 ? p.pts.length * 6 : 16, p.r, 14);
    const body = swap(rawBody, rawBody.toNonIndexed());
    const ends = [0, 1].map((t) => {
      const rawEnd = new THREE.SphereGeometry(p.r, 14, 8);
      const g = swap(rawEnd, rawEnd.toNonIndexed());
      const v = c.getPoint(t);
      return g.translate(v.x, v.y, v.z);
    });
    return join([body, ...ends]);
  }
  if (p.t === 'mesh') {
    const raw = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0)).buffer;
    const inline = p as unknown as { v?: string; f?: string };
    let v: Int16Array, f: Uint16Array;
    if (inline.v && inline.f) {
      v = new Int16Array(raw(inline.v));
      f = new Uint16Array(raw(inline.f));
    } else {
      if (!bodies) throw Error('Await loadGolfItem before showing a kit with meshes');
      const [start, points, triangles] = p.part;
      v = new Int16Array(bodies, start, points * 3);
      f = new Uint16Array(bodies, start + points * 6, triangles * 3);
    }
    const at = new Float32Array(f.length * 3);
    f.forEach((i, k) => { for (let c = 0; c < 3; c++) at[3 * k + c] = v[3 * i + c]! * p.unit; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(f.length * 2).fill(0.5), 2));
    return crease(g, p.crease ?? 0.6);
  }
  if (p.t === 'band') return band(p.line, p.w, p.deep, p.cuts);
  if (p.t === 'loft') return loft(p.rings, p.rim, p.coarse, p.mouth);
  return sheet(p.pts, p.n, p.deep);
}

/** Metal of even width bent over its length: every point keeps its place across, front and back move out by height, the rounded edges with them. */
function bend(g: THREE.BufferGeometry, line: [number, number, number][], r: number) {
  const flat = crease(g.index ? swap(g, g.toNonIndexed()) : g, 0.7);
  flat.computeBoundingBox();
  const size = flat.boundingBox!.getSize(new THREE.Vector3()), p = flat.attributes.position!, m = flat.attributes.normal!;
  type Corner = { at: THREE.Vector3; n: THREE.Vector3 };
  // Every triangle is cut at every height of the line, so neighbours always share their corners.
  let list: Corner[][] = [];
  for (let i = 0; i < p.count; i += 3) list.push([0, 1, 2].map((k) => ({ at: new THREE.Vector3().fromBufferAttribute(p, i + k), n: new THREE.Vector3().fromBufferAttribute(m, i + k) })));
  for (const [y] of line) {
    const next: Corner[][] = [];
    for (const t of list) {
      if (!t.some((v) => v.at.y > y + 1e-6) || !t.some((v) => v.at.y < y - 1e-6)) { next.push(t); continue; }
      const parts: [Corner[], Corner[]] = [[], []];
      for (let k = 0; k < 3; k++) {
        const a = t[k]!, b = t[(k + 1) % 3]!, da = a.at.y - y, db = b.at.y - y;
        if (da >= -1e-6) parts[0].push(a);
        if (da <= 1e-6) parts[1].push(a);
        if ((da > 1e-6 && db < -1e-6) || (da < -1e-6 && db > 1e-6)) {
          // The same end first, whichever triangle asks.
          const [lo, hi] = da < db ? [a, b] : [b, a], f = (y - lo.at.y) / (hi.at.y - lo.at.y), cut = { at: lo.at.clone().lerp(hi.at, f), n: lo.n.clone().lerp(hi.n, f).normalize() };
          cut.at.y = y;
          parts[0].push(cut);
          parts[1].push(cut);
        }
      }
      for (const l of parts) for (let k = 2; k < l.length; k++) next.push([l[0]!, l[k - 1]!, l[k]!]);
    }
    list = next;
  }
  // How steeply front and back run at each height, for the light.
  const steep = line.map((_, k) => { const a = line[Math.max(0, k - 1)]!, b = line[Math.min(line.length - 1, k + 1)]!; return [(b[1] - a[1]) / (b[0] - a[0]), (b[2] - a[2]) / (b[0] - a[0])] as const; });
  const mix = THREE.MathUtils.lerp, at: number[] = [], normal: number[] = [];
  for (const { at: v, n } of list.flat()) {
    let k = 1;
    while (k < line.length - 1 && line[k]![0] < v.y) k++;
    const a = line[k - 1]!, b = line[k]!, t = THREE.MathUtils.clamp((v.y - a[0]) / (b[0] - a[0]), 0, 1), f = THREE.MathUtils.clamp(v.z / (size.z - 2 * r) + 0.5, 0, 1);
    at.push(v.x, v.y, v.z + mix(mix(a[2], b[2], t), mix(a[1], b[1], t), f));
    const slope = mix(mix(steep[k - 1]![1], steep[k]![1], t), mix(steep[k - 1]![0], steep[k]![0], t), f), l = Math.hypot(n.x, n.y - n.z * slope, n.z);
    normal.push(n.x / l, (n.y - n.z * slope) / l, n.z / l);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((at.length / 3) * 2), 2));
  return out;
}

/** Rounded-rectangle rings joined along the length, with rounded ends and flat caps. */
function band(line: [number, number][], w: number[], deep: number, cuts = 96) {
  const curve = new THREE.CatmullRomCurve3(line.map(([y, z]) => new THREE.Vector3(0, y, z)), false, 'centripetal'), last = line.length - 1;
  const h = deep / 2, r = h * 0.6, rows: THREE.Vector3[][] = [];
  // The section: flat on both sides, round at both edges.
  const half = (a: number): [number, number][] => [[-0.6, h], [-0.2, h], [0.2, h], [0.6, h], ...[0, 1, 2, 3, 4].map((k) => { const q = (k / 4) * (Math.PI / 2); return [a - r + r * Math.sin(q), h - r + r * Math.cos(q)] as [number, number]; })].map(([x, y], i) => (i < 4 ? [x! * a, y!] : [x!, y!]));
  for (let i = 0; i <= cuts; i++) {
    const t = i / cuts, at = curve.getPoint(t), go = curve.getTangent(t), up = new THREE.Vector3(0, go.z, -go.y), k = Math.min(last - 1, Math.floor(t * last)), a = THREE.MathUtils.lerp(w[k] ?? w[0]!, w[k + 1] ?? w[w.length - 1]!, t * last - k);
    const top = half(a), all = [...top, ...top.map(([x, y]) => [-x, -y] as [number, number])];
    rows.push(all.map(([x, y]) => new THREE.Vector3(x, 0, 0).add(at).addScaledVector(up, y)));
  }
  const N = rows[0]!.length, cap = (l: THREE.Vector3[]) => { const c = l.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(N); return l.map(() => c.clone()); };
  rows.unshift(cap(rows[0]!)); rows.push(cap(rows[rows.length - 1]!));
  const at: number[] = [], index: number[] = [];
  for (const l of rows) for (const v of l) at.push(v.x, v.y, v.z);
  for (let j = 1; j < rows.length; j++) for (let i = 0; i < N; i++) { const a = (j - 1) * N + i, b = (j - 1) * N + (i + 1) % N; index.push(a, b, a + N, b, b + N, a + N); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((at.length / 3) * 2), 2));
  g.setIndex(index);
  return crease(swap(g, g.toNonIndexed()), 0.9);
}

function loft(rings: number[][], rim: number, coarse = false, mouth?: [number, number]) {
  const N = coarse ? 44 : 72, K = coarse ? 20 : 34, last = rings.length - 1, rows: THREE.Vector3[][] = [];
  const mid = rings.map((r) => (r[0]! + r[2]!) / 2), length = mid[last]! - mid[0]!;
  const row = (t: number, inset: number) => {
    const x = mid[0]! + t * length;
    let i = 0;
    while (i < last - 1 && mid[i + 1]! < x) i++;
    const f = THREE.MathUtils.clamp((x - mid[i]!) / (mid[i + 1]! - mid[i]!), 0, 1);
    const [tx, ty, bx, by, w, c] = rings[i]!.map((v, k) => THREE.MathUtils.lerp(v, rings[i + 1]![k]!, f)) as [number, number, number, number, number, number];
    const up = new THREE.Vector2(tx - bx, ty - by), h = up.length() / 2 - inset, a = w - inset, r = Math.max(0.0005, Math.min(c - inset, a, h));
    up.normalize();
    // Even steps round the section.
    const line = 2 * (a - r), side = 2 * (h - r), arc = (Math.PI / 2) * r, all = 2 * (line + side) + 4 * arc, out: THREE.Vector3[] = [];
    for (let k = 0; k < N; k++) {
      let d = (k / N) * all, u = 0, v = 0;
      const legs: [number, (d: number) => [number, number]][] = [
        [side, (q) => [a, -h + r + q]], [arc, (q) => [a - r + r * Math.cos(q / r), h - r + r * Math.sin(q / r)]],
        [line, (q) => [a - r - q, h]], [arc, (q) => [-a + r - r * Math.sin(q / r), h - r + r * Math.cos(q / r)]],
        [side, (q) => [-a, h - r - q]], [arc, (q) => [-a + r - r * Math.cos(q / r), -h + r - r * Math.sin(q / r)]],
        [line, (q) => [-a + r + q, -h]], [arc, (q) => [a - r + r * Math.sin(q / r), -h + r - r * Math.cos(q / r)]],
      ];
      for (const [n, at] of legs) { if (d <= n) { [u, v] = at(d); break; } d -= n; }
      out.push(new THREE.Vector3((tx + bx) / 2 + up.x * v, (ty + by) / 2 + up.y * v, u));
    }
    return out;
  };
  for (let j = 0; j <= 6; j++) { const a = (j / 6) * (Math.PI / 2); rows.push(row((rim * (1 - Math.cos(a))) / length, rim * (1 - Math.sin(a)))); }
  for (let j = 1; j < K; j++) rows.push(row((rim + (length - 2 * rim) * (j / K)) / length, 0));
  for (let j = 6; j >= 0; j--) { const a = (j / 6) * (Math.PI / 2); rows.push(row(1 - (rim * (1 - Math.cos(a))) / length, rim * (1 - Math.sin(a)))); }
  const cap = (r: THREE.Vector3[], f: number) => { const c = r.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(N); return r.map((v) => v.clone().lerp(c, f)); };
  const first = rows[0]!, end = rows[rows.length - 1]!;
  if (mouth) {
    // The wall turns in and runs back to a floor.
    const [deep, wall] = mouth, x0 = mid[0]!, floor = row(0, rim + wall).map((v) => v.clone().setX(v.x + deep));
    rows.unshift(...[0.999, 0.5].map((f) => cap(floor, f)), floor, row(0, rim + wall).map((v) => v.setX(x0 + wall * 0.5)), row(0, rim + wall * 0.5));
  } else rows.unshift(...[0.999, 0.75, 0.5, 0.25].map((f) => cap(first, f)));
  rows.push(...[0.25, 0.5, 0.75, 0.999].map((f) => cap(end, f)));
  const at: number[] = [], uv: number[] = [], index: number[] = [];
  for (const r of rows) for (const v of r) { at.push(v.x, v.y, v.z); uv.push(0, 0); }
  for (let j = 1; j < rows.length; j++) for (let i = 0; i < N; i++) {
    const a = (j - 1) * N + i, b = (j - 1) * N + (i + 1) % N;
    index.push(a, a + N, b, b, a + N, b + N);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

const within = (l: number[], x: number, y: number) => {
  let on = false;
  for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) if (l[i + 1]! > y !== l[j + 1]! > y && x < ((l[j]! - l[i]!) * (y - l[i + 1]!)) / (l[j + 1]! - l[i + 1]!) + l[i]!) on = !on;
  return on;
};

/** Distance from a point to a closed outline. */
function edge(o: number[], x: number, y: number) {
  let best = Infinity;
  for (let i = 0, n = o.length; i < n; i += 2) {
    const ax = o[i]!, ay = o[i + 1]!, dx = o[(i + 2) % n]! - ax, dy = o[(i + 3) % n]! - ay;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

function carve(g: THREE.BufferGeometry, p: Extract<Solid, { t: 'ball' }>) {
  const at = g.attributes.position!, o = p.outline;
  for (let i = 0; i < at.count; i++) {
    let [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    if (o) {
      const t = ((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * o.length, k = Math.floor(t);
      const reach = THREE.MathUtils.lerp(o[k % o.length]!, o[(k + 1) % o.length]!, t - k) / p.r, s = Math.hypot(x, y) / p.r;
      // The measured outline holds at the rim; towards the poles it is a plain ball again.
      const f = THREE.MathUtils.lerp(1, reach, Math.min(1, s * 1.6));
      x *= f; y *= f;
    }
    if (z > 0) for (const c of p.cuts ?? []) if (within(c.path, x, y)) {
      // Down to the next layer over a short slope, so the edge stays clean between the triangles.
      const d = Math.min(1, edge(c.path, x, y) / (0.09 * p.r));
      z *= 1 - (1 - c.to) * 0.7 * Math.min(1, z / (0.6 * p.r)) * d * d * (3 - 2 * d);
      break;
    }
    at.setXYZ(i, x, y, z);
  }
}

/** A cut shape with a round edge all the way round: a rod where it is as narrow as it is thick, a cushion where it is wide. */
function cushion(shape: THREE.Shape, loops: number[][], deep: number) {
  const h = deep / 2;
  const rawShape = new THREE.ShapeGeometry(shape);
  const nonIndexed = swap(rawShape, rawShape.toNonIndexed());
  const front = swap(nonIndexed, new TessellateModifier(h * 0.8, 9).modify(nonIndexed));
  const at = front.attributes.position!;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i);
    let near = 1e9;
    for (const l of loops) for (let j = 0, k = l.length - 2; j < l.length; k = j, j += 2) {
      const [ax, ay, bx, by] = [l[k]!, l[k + 1]!, l[j]!, l[j + 1]!], dx = bx - ax, dy = by - ay;
      const s = THREE.MathUtils.clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      near = Math.min(near, (x - ax - s * dx) ** 2 + (y - ay - s * dy) ** 2);
    }
    const d = Math.min(1, Math.sqrt(near) / h);
    at.setZ(i, h * Math.sqrt(1 - (1 - d) ** 2));
  }
  const back = front.clone(), q = back.attributes.position!;
  for (let i = 0; i < q.count; i += 3) for (const [k, j] of [[0, 0], [1, 2], [2, 1]] as const) q.setXYZ(i + k, at.getX(i + j), at.getY(i + j), -at.getZ(i + j));
  return crease(join([front, back]), 1.2);
}

/** A hollow ball with clean openings and flat, square-cut edges as thick as the layer is. */
function shell(p: Extract<Solid, { t: 'shell' }>) {
  const cups = p.dimples ? spread(p.dimples) : [], wide = 1.72 / Math.sqrt(p.dimples ?? 1);
  const reach = (d: THREE.Vector3) => {
    const near = nearest(cups, d, wide);
    const t = Math.min(1, Math.sqrt(near) / wide);
    return cups.length ? p.r * (1 - 0.006 * (1 - t * t)) : p.r;
  };
  type Tri = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const past = (d: THREE.Vector3, [x, y, z, c]: [number, number, number, number]) => d.x * x + d.y * y + d.z * z - c;
  /** The part of a list of triangles on one side of a plane. */
  const side = (list: Tri[], plane: [number, number, number, number], sign: 1 | -1) => {
    const out: Tri[] = [];
    for (const tri of list) {
      const poly: THREE.Vector3[] = [];
      for (let i = 0; i < 3; i++) {
        const [a, b] = [tri[i]!, tri[(i + 1) % 3]!], [s, t] = [past(a, plane) * sign, past(b, plane) * sign];
        if (s >= 0) poly.push(a);
        if (s >= 0 !== t >= 0) poly.push(a.clone().lerp(b, s / (s - t)));
      }
      for (let i = 2; i < poly.length; i++) out.push([poly[0]!, poly[i - 1]!, poly[i]!]);
    }
    return out;
  };
  const ball = new THREE.IcosahedronGeometry(1, p.fine ?? (p.dimples ? 44 : 26)).attributes.position!;
  let keep: Tri[] = [];
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(ball, i);
  for (let i = 0; i < ball.count; i += 3) keep.push([at(i), at(i + 1), at(i + 2)]);
  for (const hole of p.open) {
    const next: Tri[] = [];
    let rest = keep;
    for (const plane of hole) { next.push(...side(rest, plane, -1)); rest = side(rest, plane, 1); }
    keep = next;
  }
  const pos: number[] = [], nor: number[] = [], inward = p.lining ? -1 : 1;
  const v = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3(), up = new THREE.Vector3();
  for (const tri of keep) for (const q of p.lining ? [tri[0], tri[2], tri[1]] : tri) {
    const d = q.clone().normalize(), r = reach(d);
    pos.push(d.x * r, d.y * r, d.z * r);
    // The way the cups tilt the surface.
    e.set(Math.abs(d.y) < 0.9 ? 0 : 1, Math.abs(d.y) < 0.9 ? 1 : 0, 0).cross(d).normalize(); up.copy(d).cross(e);
    n.copy(d);
    if (cups.length) for (const w of [e, up]) n.addScaledVector(w, -2.5 * (reach(v.copy(d).addScaledVector(w, 0.012).normalize()) - r) / (0.012 * r));
    n.normalize().multiplyScalar(inward); nor.push(n.x, n.y, n.z);
  }
  // The cut edges.
  const skin = pos.length / 3;
  if (!p.lining) p.open.forEach((hole, h) => hole.forEach((plane, k) => {
    const out = new THREE.Vector3(plane[0], plane[1], plane[2]).normalize(), c = plane[3], s = Math.sqrt(Math.max(0, 1 - c * c));
    e.set(0, 1, 0); if (Math.abs(out.y) > 0.9) e.set(1, 0, 0);
    const u = e.clone().cross(out).normalize(), w = out.clone().cross(u);
    const dir = (a: number) => new THREE.Vector3().addScaledVector(out, c).addScaledVector(u, s * Math.cos(a)).addScaledVector(w, s * Math.sin(a));
    const edge = (a: number) => { const d = dir(a); return hole.every((q, i) => i === k || past(d, q) > 0) && p.open.every((o, i) => { // two openings along one cut share its wall: the first draws it
      if (i === h) return true;
      const shared = o.some((q) => String(q) === String(plane));
      return (shared && i > h) || !o.every((q) => String(q) === String(plane) || past(d, q) > 0);
    }); };
    const N = 480, T = (2 * Math.PI) / N;
    for (let i = 0; i < N; i++) {
      let [a, b] = [i * T, (i + 1) * T];
      const [x, y] = [edge(a), edge(b)];
      if (!x && !y) continue;
      if (x !== y) { let [lo, hi] = [a, b]; for (let j = 0; j < 14; j++) { const m = (lo + hi) / 2; if (edge(m) === x) lo = m; else hi = m; } if (x) b = lo; else a = hi; }
      const [d0, d1] = [dir(a), dir(b)], [r0, r1] = [reach(d0), reach(d1)];
      const q = [d0.clone().multiplyScalar(r0), d1.clone().multiplyScalar(r1), d1.clone().multiplyScalar(p.inner), d0.clone().multiplyScalar(p.inner)];
      v.subVectors(q[1]!, q[0]!).cross(e.subVectors(q[3]!, q[0]!));
      for (const j of v.dot(out) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
        pos.push(q[j]!.x, q[j]!.y, q[j]!.z);
        n.copy(out); if (p.rolled && j < 2) n.addScaledVector(j ? d1 : d0, p.rolled).normalize();
        nor.push(n.x, n.y, n.z);
      }
    }
  }));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0.5), 2));
  g.userData.skin = skin;
  return g;
}

const spread = (count: number) => Array.from({ length: count }, (_, i) => {
  const y = 1 - (2 * i + 1) / count, a = i * Math.PI * (3 - Math.sqrt(5)), s = Math.sqrt(1 - y * y);
  return new THREE.Vector3(Math.cos(a) * s, y, Math.sin(a) * s);
});

/** Shallow round cups, spread evenly. */
function dimple(g: THREE.BufferGeometry, r: number, count: number) {
  const at = spread(count);
  const wide = 1.72 / Math.sqrt(count), p = g.attributes.position!, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const near = nearest(at, v, wide);
    const t = Math.min(1, Math.sqrt(near) / wide);
    v.multiplyScalar(r * (1 - 0.02 * (1 - t * t)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
}

function join(list: THREE.BufferGeometry[]) {
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) {
    const all = list.map((q) => q.attributes[k]!.array as Float32Array);
    const o = new Float32Array(all.reduce((s, a) => s + a.length, 0));
    let i = 0;
    for (const a of all) { o.set(a, i); i += a.length; }
    g.setAttribute(k, new THREE.BufferAttribute(o, k === 'uv' ? 2 : 3));
  }
  for (const q of list) q.dispose();
  return g;
}

/** A sheet through a grid of points (rows from the top, n across), as thick as it really is. */
function sheet(flat: number[], n: number, deep: number) {
  const m = flat.length / 3 / n;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
  const uv: number[] = [], index: number[] = [];
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) uv.push(i / (n - 1), j / (m - 1));
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i;
    index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  g.setIndex(index);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const back = g.clone();
  const p = back.attributes.position!, q = back.attributes.normal!;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) - q.getX(i) * deep, p.getY(i) - q.getY(i) * deep, p.getZ(i) - q.getZ(i) * deep);
  back.setIndex(index.flatMap((_, i) => (i % 3 ? [] : [index[i]!, index[i + 2]!, index[i + 1]!])));
  back.computeVertexNormals();
  const rim: number[] = [], ring: number[] = [];
  for (let i = 0; i < n - 1; i++) ring.push(i);
  for (let j = 0; j < m - 1; j++) ring.push(j * n + n - 1);
  for (let i = n - 1; i > 0; i--) ring.push((m - 1) * n + i);
  for (let j = m - 1; j > 0; j--) ring.push(j * n);
  const f = g.attributes.position!, v = new THREE.Vector3();
  const put = (o: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => { v.fromBufferAttribute(o as THREE.BufferAttribute, i); rim.push(v.x, v.y, v.z); };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    put(f, a); put(f, b); put(p, a); put(f, b); put(p, b); put(p, a);
  });
  const edge = new THREE.BufferGeometry();
  edge.setAttribute('position', new THREE.Float32BufferAttribute(rim, 3));
  edge.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((rim.length / 3) * 2).fill(0.5), 2));
  edge.computeVertexNormals();
  return join([g.toNonIndexed(), back.toNonIndexed(), edge]);
}

/** Which side of a box a triangle lies on. */
function faceOf(p: THREE.BufferAttribute, i: number): Side {
  const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const n = b.sub(a).cross(c.sub(a)), [x, y, z] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
  return x > y && x > z ? (n.x > 0 ? 'px' : 'nx') : y > z ? (n.y > 0 ? 'py' : 'ny') : n.z > 0 ? 'pz' : 'nz';
}

export function kit(item: GolfItem): Item {
  const { camera, pieces } = kitOf(item)!;
  const skin = item.skin!, image = skinImage(skin), bodies = skinBodies(skin);
  const [W, H] = [skin.width, skin.height];
  // Below the pictures, one small square of every plain colour.
  const colors = [...new Set(pieces.flatMap((p) => (p.t === 'shell' && p.edge ? [p.color, p.edge] : [p.color])))], cell = 8;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H + cell });
  const ctx = canvas.getContext('2d')!;
  if (image) ctx.drawImage(image, 0, 0);
  // Netting: the dark cords stay, the bright studio between them becomes a pale film.
  for (const p of pieces) if (p.sheer !== undefined && p.photo) {
    const [x, y, r, b] = p.photo.rect, px = ctx.getImageData(x, y, r - x, b - y), d = px.data;
    for (let i = 0; i < d.length; i += 4) d[i + 3] = 255 - Math.max(d[i]!, d[i + 1]!, d[i + 2]!) * (1 - p.sheer);
    ctx.putImageData(px, x, y);
  }
  colors.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * cell, H, cell, cell); });
  const seen = new THREE.CanvasTexture(canvas);
  seen.flipY = false;
  seen.anisotropy = 8;
  const trash: { dispose(): void }[] = [seen];
  const made = new Map<string, THREE.Material>();
  const wear = (p: Piece) => {
    const key = [p.metal ?? 0, p.rough ?? 0.5, p.clear ?? 1, p.sheer, p.t === 'ball' && p.color, p.t === 'shell'].join();
    if (!made.has(key)) {
      const shiny = (p.metal ?? 0) > 0;
      const m = paint(new THREE.MeshPhysicalMaterial({ roughness: p.rough ?? 0.5, metalness: p.metal ?? 0, specularIntensity: shiny ? 1 : 0.16, envMapIntensity: shiny ? 0.9 : 0.4 }), { seen, glow: shiny ? 0.35 : p.t === 'ball' ? 0.55 : 0.73, lit: 0.85, shine: 0.002 });
      if (p.clear) Object.assign(m, { transparent: true, opacity: p.clear, depthWrite: false, side: THREE.DoubleSide });
      if (p.sheer !== undefined) Object.assign(m, { transparent: true, depthWrite: false });
      if (p.t === 'ball') {
        // The print fades into the plain cover round the rim.
        const compile = m.onBeforeCompile, name = m.customProgramCacheKey();
        m.onBeforeCompile = (s, r) => {
          compile.call(m, s, r);
          s.uniforms.cover = { value: new THREE.Color(p.color) };
          s.vertexShader = 'attribute float rim; varying float vRim;\n' + s.vertexShader.replace('vSeen = seen;', 'vSeen = seen; vRim = rim;');
          s.fragmentShader = 'uniform vec3 cover; varying float vRim;\n' + s.fragmentShader.replace('vec3 want = unTone(seenAt.rgb);', 'vec3 want = mix(cover, unTone(seenAt.rgb), smoothstep(0.02, 0.3, vRim));');
        };
        m.customProgramCacheKey = () => name + ' ball';
      }
      if (p.t === 'shell') {
        const compile = m.onBeforeCompile, name = m.customProgramCacheKey();
        m.onBeforeCompile = (s, r) => {
          compile.call(m, s, r);
          s.vertexShader = 'attribute float rim; varying float vRim;\n' + s.vertexShader.replace('vSeen = seen;', 'vSeen = seen; vRim = rim;');
          s.fragmentShader = 'varying float vRim;\n' + s.fragmentShader.replace('vec3 want = unTone(seenAt.rgb);', 'vec3 want = unTone(seenAt.rgb) * vRim * vRim;');
        };
        m.customProgramCacheKey = () => name + ' shell';
      }
      made.set(key, m);
    }
    return made.get(key)!;
  };
  const rig = new THREE.Group(), group = new THREE.Group().add(rig);
  const eye = new THREE.Vector3(...camera.eye), turn = new THREE.Quaternion(...camera.q).invert();
  const v3 = () => new THREE.Vector3(), a = v3(), b = v3(), c = v3(), n = v3(), e1 = v3(), e2 = v3();
  for (const p of pieces) {
    const g = solid(p, bodies);
    const qInv = new THREE.Quaternion(...(p.q ?? [0, 0, 0, 1]));
    g.applyQuaternion(qInv);
    const localGeo = (p.rear || p.faces) ? g.clone().applyQuaternion(qInv.clone().invert()) : null;
    const local = localGeo ? (localGeo.attributes.position as THREE.BufferAttribute) : null;
    g.translate(...(p.at ?? [0, 0, 0]));
    const at = g.attributes.position!, uv = new Float32Array(at.count * 2), rim = new Float32Array(p.t === 'ball' ? at.count : 0);
    const swatch = [(colors.indexOf(p.color) + 0.5) * cell / W, (H + cell / 2) / (H + cell)] as const;
    const cutAt = p.t === 'shell' && p.edge ? (g.userData.skin as number) : 0, cutSwatch = [(colors.indexOf(p.t === 'shell' && p.edge ? p.edge : p.color) + 0.5) * cell / W, swatch[1]] as const;
    let box: THREE.Box3 | undefined;
    if (local) box = new THREE.Box3().setFromBufferAttribute(local);
    for (let i = 0; i < at.count; i += 3) {
      a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, i + 1); c.fromBufferAttribute(at, i + 2);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
      e1.copy(eye).sub(a).normalize();
      // A ball's cups and cut layers do not decide what the camera saw; the ball does.
      if (p.t === 'ball') n.subVectors(a, e2.set(...(p.at ?? [0, 0, 0]))).normalize();
      if (p.t === 'ball' && p.globe) {
        const mid = v3().set(...(p.at ?? [0, 0, 0])), axis = eye.clone().sub(mid).normalize(), up = v3().set(0, 1, 0).applyQuaternion(turn.clone().invert());
        up.addScaledVector(axis, -up.dot(axis)).normalize();
        const front = n.dot(axis) >= 0, r = p.globe[front ? 0 : 1];
        if (!front) axis.negate();
        const right = v3().crossVectors(up, axis);
        [a, b, c].forEach((v, k) => {
          v.sub(mid).normalize();
          const far = Math.acos(THREE.MathUtils.clamp(v.dot(axis), -1, 1)) / (Math.PI / 2) / 1.08, x = v.dot(right), y = v.dot(up), l = Math.hypot(x, y) || 1;
          uv.set([(r[0] + (0.5 + (0.5 * far * x) / l) * (r[2] - r[0])) / W, (r[1] + (0.5 - (0.5 * far * y) / l) * (r[3] - r[1])) / (H + cell)], (i + k) * 2);
          rim[i + k] = 1;
        });
        continue;
      }
      const facing = n.dot(e1);
      const side = p.faces && local && box && faceOf(local, i);
      const own = side && p.faces![side];
      if (own && local && box) {
        const s = box.getSize(e2), m = box.min;
        for (let k = 0; k < 3; k++) {
          const x = (local.getX(i + k) - m.x) / s.x, y = 1 - (local.getY(i + k) - m.y) / s.y, z = (local.getZ(i + k) - m.z) / s.z;
          const [u, v] = { pz: [x, y], nz: [1 - x, y], px: [1 - z, y], nx: [z, y], py: [x, z], ny: [x, 1 - z] }[side] as [number, number];
          uv.set([(own[0] + 0.5 + u * (own[2] - own[0] - 1)) / W, (own[1] + 0.5 + v * (own[3] - own[1] - 1)) / (H + cell)], (i + k) * 2);
        }
      } else if (p.photo && (facing > (rim.length ? -0.3 : (p.photo.face ?? 0.12)) || p.photo.back) && !(cutAt && i >= cutAt)) {
        if (rim.length) [a, b, c].forEach((v, k) => { rim[i + k] = e2.set(...(p.at ?? [0, 0, 0])).sub(v).normalize().dot(e1.copy(v).sub(eye).normalize()); });
        const { rect, crop } = p.photo;
        [a, b, c].forEach((v, k) => {
          v.sub(eye).applyQuaternion(turn);
          const x = camera.c[0] - (camera.f * v.x) / v.z, y = camera.c[1] + (camera.f * v.y) / v.z;
          const s = THREE.MathUtils.clamp((x - crop[0]) / (crop[2] - crop[0]), 0.002, 0.998), t = THREE.MathUtils.clamp((y - crop[1]) / (crop[3] - crop[1]), 0.002, 0.998);
          uv.set([(rect[0] + s * (rect[2] - rect[0])) / W, (rect[1] + t * (rect[3] - rect[1])) / (H + cell)], (i + k) * 2);
        });
      } else if (local && p.rear && (p.wrap || facing < 0)) {
        const r = p.rear;
        for (let k = 0; k < 3; k++) {
          const s = (local.getX(i + k) - box!.min.x) / (box!.max.x - box!.min.x), t = (box!.max.y - local.getY(i + k)) / (box!.max.y - box!.min.y);
          uv.set([(r[0] + 1 + (1 - s) * (r[2] - r[0] - 2)) / W, (r[1] + 1 + t * (r[3] - r[1] - 2)) / (H + cell)], (i + k) * 2);
        }
      } else for (let k = 0; k < 3; k++) uv.set(cutAt && i >= cutAt ? cutSwatch : swatch, (i + k) * 2);
    }
    g.setAttribute('seen', new THREE.BufferAttribute(uv, 2));
    if (rim.length) g.setAttribute('rim', new THREE.BufferAttribute(rim, 1));
    if (p.t === 'shell') {
      const dark = new Float32Array(at.count).fill(1), mid = e2.set(...(p.at ?? [0, 0, 0]));
      if (p.shade) for (let i = 0; i < at.count; i++) {
        a.fromBufferAttribute(at, i).sub(mid).normalize();
        for (const [x, y, z, c, k, w, u, v, t, e] of p.shade as [number, number, number, number, number, number, number?, number?, number?, number?][]) {
          const past = u === undefined ? 1 : THREE.MathUtils.smoothstep(a.x * u + a.y * v! + a.z * t! - e!, -0.12, 0.12);
          dark[i]! *= 1 - past * k * Math.exp(-(((a.x * x + a.y * y + a.z * z - c) / w) ** 2));
        }
      }
      g.setAttribute('rim', new THREE.BufferAttribute(dark, 1));
    }
    const mesh = new THREE.Mesh(g, wear(p));
    localGeo?.dispose();
    mesh.name = p.name ?? p.t;
    if (p.sheer !== undefined || p.clear) mesh.renderOrder = 2;
    rig.add(mesh);
  }
  const box = new THREE.Box3().setFromObject(rig), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  rig.position.set(-mid.x, -box.min.y, -mid.z);
  return {
    name: 'kit', group, frame: { width: Math.hypot(size.x, size.z), height: size.y },
    dispose: () => { trash.forEach((t) => t.dispose()); disposeObject(group); }, step() { }, sync() { }, busy: () => false, grab: () => null, nudge() { },
    hint: () => '', actions: () => [], act() { }, state: () => ({}),
  };
}

/** How far, squared, the nearest of `spread`'s points is; 9 with none within `wide` up or down. They go down in even steps, so only those are looked at. */
function nearest(at: THREE.Vector3[], v: THREE.Vector3, wide: number): number {
  const n = at.length, row = (y: number) => ((1 - y) * n - 1) / 2;
  let near = 9;
  for (let i = Math.max(0, Math.floor(row(v.y + wide))), end = Math.min(n - 1, Math.ceil(row(v.y - wide))); i <= end; i++) {
    const c = at[i]!;
    if (Math.abs(c.y - v.y) < wide) near = Math.min(near, c.distanceToSquared(v));
  }
  return near;
}
