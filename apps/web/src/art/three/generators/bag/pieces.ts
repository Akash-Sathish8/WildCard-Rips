/** OWNER: art. The rest of a bag: straps, chains, rings, plates, balls, strands. Real solids, in the photo's place. */
import * as T from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { At, Ball, Chain, Fringe, Plate, Ring, Strap, Turn } from './types';

const RAD = Math.PI / 180;
export type On = (x: number, y: number) => number;
/** A place in the model: y up. */
const spot = ([x, y, z]: At, on: On, off = 0) => new T.Vector3(x, -y, z ?? on(x, y) + off);

/** Evenly spaced places along a line. */
function along(points: T.Vector3[], step: number, hard = false, closed = false): T.Vector3[] {
  if (points.length === 2 || hard) {
    const path = new T.CurvePath<T.Vector3>();
    const all = closed ? [...points, points[0]!] : points;
    all.slice(1).forEach((p, i) => path.add(new T.LineCurve3(all[i]!, p)));
    if (hard && points.length > 2) {
      // Corners stay corners.
      return all.slice(1).flatMap((p, i) => {
        const a = all[i]!, n = Math.max(1, Math.round(a.distanceTo(p) / step));
        return Array.from({ length: n + (i === all.length - 2 && !closed ? 1 : 0) }, (_, k) => a.clone().lerp(p, k / n));
      });
    }
    return path.getSpacedPoints(Math.max(2, Math.round(path.getLength() / step)));
  }
  const c = new T.CatmullRomCurve3(points, closed, 'centripetal');
  const n = Math.max(8, Math.round(c.getLength() / step));
  const all = c.getSpacedPoints(n);
  return closed ? all.slice(0, -1) : all;
}

/** Directions across the line: `side` in the plane of the photo, `out` towards the viewer. */
function frames(p: T.Vector3[], closed: boolean) {
  const out = new T.Vector3(0, 0, 1);
  return p.map((_, i) => {
    const n = p.length;
    const t = p[closed ? (i + 1) % n : Math.min(i + 1, n - 1)]!.clone().sub(p[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!).normalize();
    // Towards the viewer, as far as the line lets it; carried on where it runs straight at them.
    const f = new T.Vector3(0, 0, 1).addScaledVector(t, -t.z);
    if (f.lengthSq() < 0.05) f.copy(out).addScaledVector(t, -out.dot(t));
    if (f.lengthSq() < 0.05) f.set(0, 1, 0).addScaledVector(t, -t.y);
    f.normalize();
    if (i && f.dot(out) < 0) f.negate();
    out.copy(f);
    return { t, out: f, side: new T.Vector3().crossVectors(f, t).normalize() };
  });
}

export function strapOf(s: Strap, on: On): T.BufferGeometry {
  const closed = !!s.closed;
  const p = along(s.p.map((q) => spot(q, on, s.d / 2)), 5, !!s.hard, closed);
  // On the bag it follows the front between its points as well.
  if (s.on) for (const q of p) q.z = Math.max(q.z, on(q.x, -q.y) + s.d / 2);
  const n = p.length, around = s.round ? 14 : 16;
  const wide = (i: number) => {
    if (typeof s.w === 'number') return s.w;
    const at = (i / (n - 1)) * (s.w.length - 1), k = Math.min(s.w.length - 2, Math.floor(at));
    return s.w[k]! + (s.w[k + 1]! - s.w[k]!) * (at - k);
  };
  const f = frames(p, closed);
  const pos: number[] = [], index: number[] = [];
  const e = s.round ? 1 : 0.36;
  const soft = (v: number) => Math.sign(v) * Math.abs(v) ** e;
  let run = 0;
  p.forEach((q, i) => {
    if (i) run += q.distanceTo(p[i - 1]!);
    const w = wide(i) / 2, d = s.d / 2;
    for (let j = 0; j < around; j++) {
      const a = ((j + 0.5) / around) * Math.PI * 2;
      const rope = s.twist ? 1 + 0.14 * Math.cos(3 * (a + (run / s.twist) * Math.PI * 2)) : 1;
      const [x, z] = [soft(Math.cos(a)) * w * rope, soft(Math.sin(a)) * d * rope];
      pos.push(q.x + f[i]!.side.x * x + f[i]!.out.x * z, q.y + f[i]!.side.y * x + f[i]!.out.y * z, q.z + f[i]!.side.z * x + f[i]!.out.z * z);
    }
  });
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (let j = 0; j < around; j++) {
      const [a, b] = [i * around + j, i * around + ((j + 1) % around)];
      const [c, d] = [((i + 1) % n) * around + j, ((i + 1) % n) * around + ((j + 1) % around)];
      index.push(a, b, d, a, d, c);
    }
  if (!closed)
    for (const end of [0, n - 1]) {
      const q = p[end]!, o = end * around, k = pos.length / 3;
      for (let j = 0; j < around; j++) pos.push(pos[(o + j) * 3]!, pos[(o + j) * 3 + 1]!, pos[(o + j) * 3 + 2]!);
      const swell = f[end]!.t.clone().multiplyScalar((end ? 1 : -1) * Math.min(s.d, wide(end)) * (s.round ? 0.4 : 0.12)).add(q);
      pos.push(swell.x, swell.y, swell.z);
      for (let j = 0; j < around; j++) index.push(k + around, ...(end ? [k + j, k + ((j + 1) % around)] : [k + ((j + 1) % around), k + j]));
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function plateOf(s: Plate, on: On): T.BufferGeometry {
  const e = Math.min(s.e ?? s.t * 0.3, s.t / 2.1);
  const v = ([x, y]: [number, number]) => new T.Vector2(x, -y);
  const shape = new T.Shape(s.line.map(v));
  for (const h of s.holes ?? []) shape.holes.push(new T.Path(h.map(v)));
  const g = new T.ExtrudeGeometry(shape, { depth: s.t - 2 * e, bevelThickness: e, bevelSize: e, bevelOffset: -e, bevelSegments: 3, curveSegments: 1 });
  g.translate(0, 0, e);
  g.computeBoundingBox();
  const c = g.boundingBox!.getCenter(new T.Vector3());
  if (s.r) {
    const turn = new T.Matrix4().makeRotationFromEuler(new T.Euler(...(s.r.map((r) => r * RAD) as [number, number, number])));
    g.translate(-c.x, -c.y, -c.z).applyMatrix4(turn).translate(c.x, c.y, c.z);
  }
  let z = s.z;
  if (z === undefined) {
    // It rests on the highest place under it.
    z = -Infinity;
    for (const [x, y] of s.line) z = Math.max(z, on(x, y));
    z = Math.max(z, on(c.x, -c.y)) - s.t * 0.12;
  }
  return toCreasedNormals(g.translate(0, 0, z), 0.6);
}

const place = (g: T.BufferGeometry, at: T.Vector3, r?: [number, number, number]) => {
  if (r) g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...(r.map((v) => v * RAD) as [number, number, number]))));
  return g.translate(at.x, at.y, at.z);
};

export function ringOf(s: Ring, on: On): T.BufferGeometry {
  const n = 40, e = s.sq ?? 1;
  const soft = (v: number) => Math.sign(v) * Math.abs(v) ** e;
  const p = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return new T.Vector3(soft(Math.cos(a)) * s.p[0], soft(Math.sin(a)) * s.p[1], 0);
  });
  const c = new T.CatmullRomCurve3(p, true, 'catmullrom', 0.5);
  return place(new T.TubeGeometry(c, 56, s.wire / 2, 10, true), spot(s.at, on, s.wire / 2), s.r);
}

export function turnOf(s: Turn, on: On): T.BufferGeometry {
  return place(toCreasedNormals(new T.LatheGeometry(s.p.map(([r, y]) => new T.Vector2(Math.max(0, r), y)), 36), 0.7), spot(s.at, on), s.r);
}

export function ballsOf(s: Ball, on: On): T.InstancedMesh {
  const g = s.cut ? new T.ConeGeometry(Math.SQRT2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0).rotateX(Math.PI / 2).toNonIndexed() : new T.SphereGeometry(1, s.at.length > 60 ? 12 : 28, s.at.length > 60 ? 8 : 20);
  if (s.cut) g.computeVertexNormals();
  const m = new T.InstancedMesh(g, undefined, s.at.length);
  const one = new T.Matrix4();
  s.at.forEach((at, i) => m.setMatrixAt(i, one.makeScale(s.r, s.r, s.r * (s.flat ?? 1)).setPosition(spot(at, on))));
  return m;
}

export function chainOf(s: Chain, on: On): T.InstancedMesh {
  const [long, wide, wire] = s.link;
  const r = wire / 2, a = Math.max(0.01, wide / 2 - r), half = Math.max(0, long / 2 - r - a);
  // A link: two half rings joined by straight sides, lying along x.
  const p: T.Vector3[] = [];
  for (let i = 0; i <= 8; i++) p.push(new T.Vector3(half + a * Math.sin((i / 8) * Math.PI), a * Math.cos((i / 8) * Math.PI), 0));
  for (let i = 0; i <= 8; i++) p.push(new T.Vector3(-half - a * Math.sin((i / 8) * Math.PI), -a * Math.cos((i / 8) * Math.PI), 0));
  const g = new T.TubeGeometry(new T.CatmullRomCurve3(p, true, 'centripetal'), 26, r, 7, true);
  const pitch = long - wire * 2.05;
  const line = along(s.p.map((q) => spot(q, on, wide / 2)), pitch);
  if (s.on) for (const q of line) q.z = Math.max(q.z, on(q.x, -q.y) + wide * 0.4);
  const f = frames(line, false);
  const m = new T.InstancedMesh(g, undefined, line.length);
  line.forEach((q, i) => {
    const { t, side, out } = f[i]!;
    // Each link stands across the one before.
    const u = i % 2 ? side.clone().add(out).normalize() : side.clone().sub(out).normalize();
    m.setMatrixAt(i, new T.Matrix4().makeBasis(t, u, new T.Vector3().crossVectors(t, u)).setPosition(q));
  });
  return m;
}

export function fringeOf(s: Fringe, on: On): T.BufferGeometry {
  const line = along(s.p.map((q) => spot(q, on, s.w / 2)), 4);
  const roll = (i: number, k: number) => {
    const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const strands = Array.from({ length: s.n }, (_, i) => {
    const u = (i + 0.5) / s.n, at = line[Math.round(u * (line.length - 1))]!;
    const lengths = typeof s.long === 'number' ? [s.long, s.long] : s.long;
    const q = u * (lengths.length - 1), k = Math.min(lengths.length - 2, Math.floor(q));
    const long = (lengths[k]! + (lengths[k + 1]! - lengths[k]!) * (q - k)) * (0.8 + 0.2 * roll(i, 1));
    const [sx, sz] = [(roll(i, 2) - 0.5) * 0.12, (roll(i, 3) - 0.5) * 0.16];
    const p = [0, 0.3, 0.65, 1].map((t) => new T.Vector3(at.x + sx * long * t * t + Math.sin(i + t * 5) * s.w * 0.6 * t, at.y - long * t, at.z + sz * long * t * t));
    return new T.TubeGeometry(new T.CatmullRomCurve3(p), 7, s.w / 2, 5);
  });
  return mergeGeometries(strands);
}
