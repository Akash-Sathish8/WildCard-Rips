/**
 * OWNER: art. Gaming items, built only from the shapes and colours in their JSON: no photos, skins,
 * lettering or logos. The JSON is written by scripts/gaming-models/build.mjs, where each product is
 * modelled. Authored in any unit; shown standing on y = 0 at a comfortable size.
 */
import * as T from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Item, StageHost } from '../stage';
import { Motion } from './tech/kit';
import { lathe, profile } from './turned';

type V3 = [number, number, number];
export type Finish = 'matte' | 'satin' | 'gloss' | 'metal' | 'soft' | 'plush' | 'cloth' | 'rubber' | 'glow' | 'clear';
type Shape =
  /** Half sizes, how square (2 a ball, 4 a soft box), how much narrower the top is than the foot (x, z). */
  | { s: 'blob'; p: [rx: number, ry: number, rz: number, n?: number, tx?: number, tz?: number] }
  | { s: 'box'; p: [w: number, h: number, d: number, r?: number] }
  | { s: 'cyl'; p: [top: number, foot: number, h: number, corner?: number] }
  | { s: 'cap'; p: [r: number, length: number] }
  | { s: 'ring'; p: [across: number, thick: number, arc?: number] }
  /** Turned on a lathe: [radius, height, corner]. */
  | { s: 'turn'; p: [number, number, number?][] }
  /** An outline with depth. `r`: its edge; `o`: a smooth curve through the points; `h`: holes. */
  | { s: 'cut'; p: [number, number][]; d: number; e?: number; o?: 1; h?: [number, number][][] }
  /** A smooth line through points, `t` thick at its start and end; `w` flattens it; `open`: no round ends. */
  | { s: 'tube'; p: V3[]; t: [number, number]; w?: number; open?: 1 }
  /** A hull along z through cross-sections: [z, half width, foot, top, how square, middle]. */
  | { s: 'hull'; p: [z: number, a: number, foot: number, top: number, n: number, x?: number][] };
export type GamingPart = Shape & { at?: V3; r?: V3; c: string; f?: Finish; /** Also on the other side (x). */ m?: 1; /** The joint it moves with. */ j?: number };
/** A part that moves: turns `by` degrees round `axis` through `at`, or slides `to`. `press`: springs back. */
export interface GamingJoint { label: string; at?: V3; axis?: V3; by?: number; to?: V3; press?: 1 }
export interface GamingItem { v: 1; id: string; category: 'gaming'; title: string; gaming: { parts: GamingPart[]; joints?: GamingJoint[]; view?: [yaw: number, pitch: number] } }

const signed = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;

function blob([rx, ry, rz, n = 2, tx = 1, tz = 1]: [number, number, number, number?, number?, number?]) {
  const g = new T.SphereGeometry(1, 48, 32);
  const p = g.attributes.position!;
  const v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const long = (Math.abs(v.x) ** n + Math.abs(v.y) ** n + Math.abs(v.z) ** n) ** (-1 / n);
    v.multiplyScalar(long);
    const up = (v.y + 1) / 2;
    p.setXYZ(i, v.x * rx * T.MathUtils.lerp(1, tx, up), v.y * ry, v.z * rz * T.MathUtils.lerp(1, tz, up));
  }
  g.computeVertexNormals();
  // The seam of the sphere has two normals: they are made one.
  const q = g.attributes.normal!;
  for (let row = 0; row <= 32; row++) {
    const a = row * 49, b = a + 48;
    const m = new T.Vector3().fromBufferAttribute(q, a).add(new T.Vector3().fromBufferAttribute(q, b)).normalize();
    q.setXYZ(a, m.x, m.y, m.z);
    q.setXYZ(b, m.x, m.y, m.z);
  }
  return g;
}

const line = (points: [number, number][], smooth?: 1) => {
  const at = points.map(([x, y]) => new T.Vector2(x, y));
  if (!smooth) return at;
  return new T.CatmullRomCurve3(at.map((p) => new T.Vector3(p.x, p.y, 0)), true, 'centripetal').getPoints(at.length * 7).slice(0, -1).map((p) => new T.Vector2(p.x, p.y));
};

function cut(part: Extract<Shape, { s: 'cut' }>) {
  const e = Math.min(part.e ?? 0.01, part.d / 2.1);
  const shape = new T.Shape(line(part.p, part.o));
  for (const h of part.h ?? []) shape.holes.push(new T.Path(line(h, part.o)));
  const g = new T.ExtrudeGeometry(shape, { depth: part.d - 2 * e, bevelThickness: e, bevelSize: e, bevelOffset: -e, bevelSegments: 5, curveSegments: 6 });
  // The rounded edge is smooth; the corners of the outline stay sharp.
  return toCreasedNormals(g.translate(0, 0, e - part.d / 2), 0.62);
}

function tube({ p, t, w = 1 }: Extract<Shape, { s: 'tube' }>) {
  const curve = new T.CatmullRomCurve3(p.map((v) => new T.Vector3(...v)), false, 'centripetal');
  const along = Math.max(12, p.length * 8), round = 14;
  const g = new T.TubeGeometry(curve, along, 1, round);
  const at = g.attributes.position!;
  const v = new T.Vector3(), c = new T.Vector3();
  for (let i = 0; i <= along; i++) {
    curve.getPointAt(i / along, c);
    const r = T.MathUtils.lerp(t[0], t[1], i / along);
    for (let j = 0; j <= round; j++) {
      const k = i * (round + 1) + j;
      v.fromBufferAttribute(at, k).sub(c).multiplyScalar(r);
      v.z *= w;
      v.add(c);
      at.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

function hull(rows: Extract<Shape, { s: 'hull' }>['p']) {
  const round = 56, along = (rows.length - 1) * 8;
  const at = (k: number, t: number) => {
    const i = Math.min(rows.length - 2, Math.floor(t)), f = t - i;
    const v = (n: number) => rows[Math.min(rows.length - 1, Math.max(0, n))]![k] ?? 0;
    const [a, b, c, d] = [v(i - 1), v(i), v(i + 1), v(i + 2)];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  };
  const pos: number[] = [], index: number[] = [];
  for (let i = 0; i <= along; i++) {
    const t = (i / along) * (rows.length - 1);
    const [z, a, foot, top, n, x] = [0, 1, 2, 3, 4, 5].map((k) => at(k, t)) as [number, number, number, number, number, number];
    for (let j = 0; j < round; j++) {
      const q = (j / round) * Math.PI * 2;
      pos.push(x + a * signed(Math.cos(q), 2 / n), (foot + top) / 2 + ((top - foot) / 2) * signed(Math.sin(q), 2 / n), z);
    }
  }
  for (let i = 0; i < along; i++)
    for (let j = 0; j < round; j++) {
      const [a, b] = [i * round + j, i * round + ((j + 1) % round)];
      index.push(a, b, a + round, b, b + round, a + round);
    }
  for (const [ring, flip] of [[0, true], [along, false]] as const) {
    const mid = pos.length / 3, o = ring * round;
    pos.push((pos[o * 3]! + pos[(o + round / 2) * 3]!) / 2, (pos[(o + round / 4) * 3 + 1]! + pos[(o + (3 * round) / 4) * 3 + 1]!) / 2, pos[o * 3 + 2]!);
    for (let j = 0; j < round; j++) index.push(mid, ...(flip ? [o + ((j + 1) % round), o + j] : [o + j, o + ((j + 1) % round)]));
  }
  const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The round ends of a tube. */
function ends({ p, t, w = 1 }: Extract<Shape, { s: 'tube' }>) {
  return [0, 1].filter((i) => t[i]! > 0.004).map((i) => new T.SphereGeometry(t[i]!, 16, 12).scale(1, 1, w).translate(...(i ? p.at(-1)! : p[0]!)));
}

export function shapesOf(part: Shape): T.BufferGeometry[] {
  switch (part.s) {
    case 'blob': return [blob(part.p)];
    case 'box': {
      const [w, h, d, r = 0.02] = part.p;
      return [new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.01, h / 2.01, d / 2.01))];
    }
    case 'cyl': {
      const [top, foot, h, corner = 0.01] = part.p;
      return [lathe(profile([[0, -h / 2], [foot, -h / 2, Math.min(corner, foot / 2, h / 2.1)], [top, h / 2, Math.min(corner, Math.max(top, 0.001) / 2, h / 2.1)], [0, h / 2]]), 56)];
    }
    case 'cap': return [new T.CapsuleGeometry(part.p[0], part.p[1], 10, 28)];
    case 'ring': return [new T.TorusGeometry(part.p[0], part.p[1], 16, 64, ((part.p[2] ?? 360) * Math.PI) / 180)];
    case 'turn': return [lathe(profile(part.p as [number, number, number?][]), 64)];
    case 'cut': return [cut(part)];
    case 'tube': return part.open ? [tube(part)] : [tube(part), ...ends(part)];
    case 'hull': return [hull(part.p)];
  }
}

/** Short pile: fine tufts, the same every time. Made once and shared. */
let pile: T.DataTexture | undefined;
function tufts() {
  if (pile) return pile;
  const n = 128, data = new Uint8Array(n * n * 4).fill(255), high = new Float32Array(n * n);
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1500; i++) {
    const x = next() * n, y = next() * n, r = 2 + next() * 2.2, h = 0.5 + next() * 0.5;
    for (let b = -4; b <= 4; b++)
      for (let a = -4; a <= 4; a++) {
        const [u, v] = [Math.floor(x) + a, Math.floor(y) + b], far = Math.hypot(u - x, v - y) / r;
        const k = ((v + n) % n) * n + ((u + n) % n);
        if (far < 1) high[k] = Math.max(high[k]!, h * (1 - far * far));
      }
  }
  high.forEach((h, i) => data.fill(Math.round(h * 255), i * 4, i * 4 + 3));
  pile = new T.DataTexture(data, n, n);
  pile.wrapS = pile.wrapT = T.RepeatWrapping;
  pile.repeat.set(7, 4);
  pile.magFilter = T.LinearFilter;
  pile.minFilter = T.LinearMipmapLinearFilter;
  pile.generateMipmaps = true;
  pile.anisotropy = 8;
  pile.needsUpdate = true;
  return pile;
}

/** A fine plain weave: threads over and under by turns. Made once and shared. */
let weave: T.DataTexture | undefined;
function threads() {
  if (weave) return weave;
  const n = 128, thread = 8, data = new Uint8Array(n * n * 4).fill(255);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const over = (Math.floor(x / thread) + Math.floor(y / thread)) % 2;
      const [along, across] = over ? [x, y] : [y, x];
      const h = Math.sin(((along % thread) + 0.5) / thread * Math.PI) * 0.4 + Math.sin(((across % thread) + 0.5) / thread * Math.PI) * 0.6;
      const i = (y * n + x) * 4;
      data.fill(Math.round(h * 255), i, i + 3);
    }
  weave = new T.DataTexture(data, n, n);
  weave.wrapS = weave.wrapT = T.RepeatWrapping;
  weave.repeat.set(5, 5);
  weave.magFilter = T.LinearFilter;
  weave.minFilter = T.LinearMipmapLinearFilter;
  weave.generateMipmaps = true;
  weave.anisotropy = 8;
  weave.needsUpdate = true;
  return weave;
}

export function materialOf(c: string, f: Finish = 'satin'): T.Material {
  const color = new T.Color('#' + c);
  const dark = Math.max(color.r, color.g, color.b) < 0.05;
  const make = (o: T.MeshPhysicalMaterialParameters) => new T.MeshPhysicalMaterial({ color, side: T.DoubleSide, ...o });
  switch (f) {
    case 'matte': return make({ roughness: 0.78, envMapIntensity: dark ? 0.35 : 0.55, specularIntensity: 0.3 });
    case 'satin': return make({ roughness: 0.45, envMapIntensity: dark ? 0.45 : 0.6, specularIntensity: dark ? 0.35 : 0.6 });
    case 'gloss': return make({ roughness: 0.24, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.7 });
    case 'metal': return make({ roughness: 0.27, metalness: 0.88 });
    case 'soft': return make({ roughness: 1, sheen: 0.7, sheenRoughness: 0.6, sheenColor: color.clone().lerp(new T.Color(0xffffff), 0.4), envMapIntensity: 0.55, specularIntensity: 0.1 });
    case 'plush': return make({ roughness: 1, sheen: 1, sheenRoughness: 0.5, sheenColor: color.clone().lerp(new T.Color(0xffffff), 0.35), envMapIntensity: 0.5, specularIntensity: 0.05, bumpMap: tufts(), bumpScale: 1.1 });
    // No sheen and next to no reflection: near-black cloth stays near-black seen from low down.
    case 'cloth': return make({ roughness: 1, envMapIntensity: 0.3, specularIntensity: 0.04, bumpMap: threads(), bumpScale: 0.8 });
    case 'rubber': return make({ roughness: 0.92, envMapIntensity: 0.3, specularIntensity: 0.15 });
    case 'glow': return make({ roughness: 0.5, emissive: color, emissiveIntensity: 0.55 });
    case 'clear': return make({ roughness: 0.08, transparent: true, opacity: 0.2, clearcoat: 1, depthWrite: false });
  }
}

const RAD = Math.PI / 180;

/** Only what every shape has, in the same form, so that shapes can be joined. */
function plain(g: T.BufferGeometry) {
  const flat = g.index ? g.toNonIndexed() : g;
  if (!flat.getAttribute('uv')) flat.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(flat.getAttribute('position').count * 2), 2));
  for (const name of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv'].includes(name)) flat.deleteAttribute(name);
  flat.clearGroups();
  return flat;
}

/** A hull has no place for a pattern: cloth is laid on it from above. */
function clothed(g: T.BufferGeometry) {
  const p = g.getAttribute('position');
  return g.setAttribute('uv', new T.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getZ(i)]).flat(), 2));
}

/** A mirrored shape is inside out: each triangle is turned round. */
function turned(g: T.BufferGeometry) {
  for (const a of Object.values(g.attributes)) {
    const n = a.itemSize, v = a.array;
    for (let i = 0; i < a.count; i += 3)
      for (let k = 0; k < n; k++) [v[(i + 1) * n + k], v[(i + 2) * n + k]] = [v[(i + 2) * n + k]!, v[(i + 1) * n + k]!];
  }
  return g;
}

export function makeGaming(host: StageHost, item: GamingItem): Item {
  const group = new T.Group(), model = new T.Group();
  group.add(model);
  const { parts, joints = [], view } = item.gaming;
  const looks = new Map<string, T.Material>();
  // Each joint turns about its own point: an outer group stands there, an inner one brings the parts back.
  const moving = joints.map((j) => {
    const outer = new T.Group(), inner = new T.Group();
    outer.position.set(...(j.at ?? [0, 0, 0]));
    inner.position.copy(outer.position).negate();
    outer.add(inner);
    model.add(outer);
    return { outer, inner, home: outer.position.clone() };
  });
  // Parts that look the same and move together are one mesh: a print of 300 shapes is a few draws.
  const same = new Map<string, { look: T.Material; parent: T.Object3D; shapes: T.BufferGeometry[] }>();
  const mirror = new T.Matrix4().makeScale(-1, 1, 1), place = new T.Matrix4();
  for (const part of parts) {
    const key = part.c + (part.f ?? '');
    const look = looks.get(key) ?? materialOf(part.c, part.f);
    looks.set(key, look);
    const group = same.get(`${key} ${part.j ?? ''}`) ?? { look, parent: part.j === undefined ? model : moving[part.j]!.inner, shapes: [] };
    same.set(`${key} ${part.j ?? ''}`, group);
    const [rx, ry, rz] = part.r ?? [0, 0, 0];
    place.compose(new T.Vector3(...(part.at ?? [0, 0, 0])), new T.Quaternion().setFromEuler(new T.Euler(rx * RAD, ry * RAD, rz * RAD)), new T.Vector3(1, 1, 1));
    for (const made of shapesOf(part)) {
      const shape = plain(part.s === 'hull' && part.f === 'cloth' ? clothed(made) : made).applyMatrix4(place);
      group.shapes.push(shape);
      if (part.m) group.shapes.push(turned(shape.clone().applyMatrix4(mirror)));
    }
  }
  for (const { look, parent, shapes } of same.values()) {
    parent.add(new T.Mesh(mergeGeometries(shapes), look));
    for (const s of shapes) s.dispose();
  }
  const box = new T.Box3().setFromObject(model, true);
  const size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
  const k = 1 / Math.max(size.y, Math.hypot(size.x, size.z) / 1.55);
  model.position.set(-mid.x, -box.min.y, -mid.z);
  group.scale.setScalar(k);

  const motions = joints.map((j, i) => {
    const { outer, home } = moving[i]!;
    const axis = new T.Vector3(...(j.axis ?? [1, 0, 0])).normalize();
    const to = new T.Vector3(...(j.to ?? [0, 0, 0]));
    return new Motion(host, outer, j.label, (t) => {
      outer.position.copy(home).addScaledVector(to, t);
      outer.quaternion.setFromAxisAngle(axis, (j.by ?? 0) * RAD * t);
    }, 12, !!j.press);
  });
  const sync = () => motions.forEach((m) => m.pose(m.t));
  sync();
  return {
    name: item.title,
    group,
    frame: { width: Math.hypot(size.x, size.z) * k * 1.04, height: size.y * k },
    ...(view ? { view: { yaw: view[0], pitch: view[1] } } : {}),
    sync,
    step: (dt) => motions.forEach((m) => m.step(dt)),
    busy: () => motions.some((m) => m.held !== null || m.t !== m.goal || m.speed !== 0),
    grab: (hit) => {
      for (const m of motions) {
        const g = m.grab(hit);
        if (g) return g;
      }
      return null;
    },
    nudge: () => {
      if (motions[0] && !host.reduced) motions[0].speed = 3;
    },
    hint: () => (motions.some((m) => m.used) ? '' : motions[0]?.label ?? ''),
    actions: () => motions.flatMap((m, i) => (m.press ? [] : [{ id: String(i), label: m.label }])),
    act: (id, down) => {
      const m = motions[Number(id)];
      if (m && down) m.set(1 - m.goal);
    },
    state: () => ({ travel: motions.map((m) => m.t) }),
  };
}
