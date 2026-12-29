/**
 * OWNER: art. YSL Libre: a square glass block with one chip cut out of its front right edge (two flat
 * facets that meet in a crease), the gold monogram bent round its front left edge, a braided collar and
 * a slanted square cap. One shape for the family; `item.chisel` holds the measures of a bottle, in
 * fitted units (1/4000 of the height; x right, y up, z to the viewer), and the camera of its photo,
 * which colours the faces it shows. Hidden faces take the colours of the face opposite.
 */
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PerfumeItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';
import { AIM, Closure } from './closure';
import { content } from './content';
import { fillTexture } from './seen';
import { UNITS } from './shape';
import { Slosh } from './slosh';
import { lathe, profile } from './turned';

export interface Chisel {
  /** Half width, half depth, height of the glass, radius of its edges. */
  glass: [a: number, d: number, top: number, edge: number];
  /** Where the chip starts and ends on the edge, the fork of the monogram on the front, the crease on the side: height, depth. */
  notch: { from: number; to: number; fork: [x: number, y: number]; crease: [y: number, depth: number] };
  /** Half width, foot, and the heights of the corners: front left, back left, back right, front right. */
  cap: [half: number, foot: number, corners: [number, number, number, number]];
  collar: [r: number, foot: number, top: number];
  /** The monogram: size against the 90 ml, height of the lower screw, thickness. */
  logo: [scale: number, low: number, thick: number];
  /** Walls at the side and front, floor, ceiling, level. */
  cavity: [side: number, front: number, foot: number, top: number, level: number];
  shot: { yaw: number; pitch: number; roll: number; far: number; scale: number; x: number; y: number; w: number; h: number };
  gold: string;
  liquid: [number, string][];
}
type Fitted = PerfumeItem & { chisel: Chisel };
type P3 = [number, number, number];

export async function chiselledOf(item: Fitted, address = `/three-items/${item.id}.json`): Promise<(host: StageHost) => Item> {
  const image = new Image();
  image.src = new URL(`${item.id}.skin.webp`, new URL(address, location.href)).href;
  await image.decode();
  return (host) => chiselled(host, item, image);
}

/** The monogram laid flat, u from the front left edge (left side below 0) and height above the lower screw: pairs of edge points. */
const BARS: [P: [number, number], Q: [number, number]][][] = [
  [[[6, 754], [6, 642]], [[773, 612], [706, 500]], [[1536, 837], [1536, 730]]],
  [[[773, 612], [706, 500]], [[815, 504], [728, 484]], [[1536, 30], [1536, -85]]],
  [[[-851, 797], [-781, 647]], [[-91, 592], [-101, 467]], [[0, 582], [0, 467]], [[60, 579], [60, 464]], [[700, 440], [700, 300]]],
  [[[-781, 647], [-851, 797]], [[-701, -63], [-861, -3]]],
];
const S: P3[] = [
  [-290, 1017, 70], [-345, 972, 90], [-400, 902, 95], [-440, 802, 100], [-465, 692, 100], [-462, 572, 105], [-425, 467, 110], [-340, 382, 110], [-230, 332, 110], [-110, 310, 105],
  [0, 310, 105], [70, 317, 105], [150, 347, 108], [230, 407, 110], [310, 492, 110], [370, 572, 112], [440, 677, 112], [530, 767, 108], [625, 814, 102], [720, 824, 97], [830, 797, 92],
  [920, 727, 86], [990, 632, 78], [1040, 522, 72], [1050, 412, 70], [1030, 302, 72], [980, 202, 82], [925, 122, 110],
];
const SCREWS: [number, number][] = [[1470, 773], [1472, 0], [-791, 30], [-335, 987]];

function chiselled(host: StageHost, item: Fitted, image: HTMLImageElement): Item {
  const c = item.chisel;
  const k = THREE.MathUtils.clamp(item.heightCm ?? 12, 9, 15) / 10 / UNITS;
  const [A, D, T, E] = c.glass;
  const [half, seatAt, corners] = c.cap;
  const group = new THREE.Group();
  const add = <M extends THREE.Object3D>(o: M, name: string, to: THREE.Object3D = group): M => {
    o.name = name;
    to.add(o);
    return o;
  };

  // The photo three times: bare glass for the faces it does not show, the glass without the monogram and tube, and as it is.
  const map = new THREE.Texture(image);
  Object.assign(map, { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: 8, needsUpdate: true });
  const { shot } = c;
  const [sy, cy, sp, cp, sr, cr] = [Math.sin(shot.yaw), Math.cos(shot.yaw), Math.sin(shot.pitch), Math.cos(shot.pitch), Math.sin(shot.roll), Math.cos(shot.roll)];
  /** Where the photo's camera sees a point: across, down, and its distance (the shader divides by it). */
  const seen = ([x0, y0, z0]: P3, panel: number): P3 => {
    // The camera looks at the middle of all of it, the monogram included.
    const [x, y, z] = [x0 + 44, y0 - UNITS / 2, z0 - 44];
    const far = shot.far * UNITS;
    const w = (far - (-sy * cp * x + sp * y + cy * cp * z)) / far;
    const u = x * cy + z * sy;
    const v = sp * sy * x + cp * y - sp * cy * z;
    return [(((u * cr - v * sr) * shot.scale + shot.x * w) / shot.w + panel * w) / 3, (-(u * sr + v * cr) * shot.scale + shot.y * w) / shot.h, w];
  };
  /** Wears the photo. `where` moves a point the camera did not see to one it did. */
  const dress = (g: THREE.BufferGeometry, panel: number | ((n: THREE.Vector3) => number), where: (p: P3, n: THREE.Vector3) => P3 = (p) => p) => {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    const [p, m] = [flat.attributes.position!, flat.attributes.normal!];
    const out = new Float32Array(p.count * 3);
    const n = new THREE.Vector3();
    const [a, b, e] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < p.count; i++) {
      // One rule for the whole triangle, so that no triangle is torn between two faces.
      if (i % 3 === 0) {
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); e.fromBufferAttribute(p, i + 2).sub(a);
        n.crossVectors(b, e).normalize();
        if (!(n.lengthSq() > 0.5)) n.fromBufferAttribute(m, i);
      }
      out.set(seen(where([p.getX(i), p.getY(i), p.getZ(i)], n), typeof panel === 'number' ? panel : panel(n)), i * 3);
    }
    flat.setAttribute('shot', new THREE.BufferAttribute(out, 3));
    flat.scale(k, k, k);
    return flat;
  };
  const wear = (over: THREE.MeshPhysicalMaterialParameters, cover = 0, gloss = false): THREE.MeshPhysicalMaterial => {
    const m = new THREE.MeshPhysicalMaterial({ roughness: 0.3, specularIntensity: 0.3, envMapIntensity: 0.5, ...over });
    m.onBeforeCompile = (s) => {
      s.uniforms.shotMap = { value: map };
      s.vertexShader = 'attribute vec3 shot; varying vec3 vShot; varying vec3 vShone;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\nvShot = shot;${gloss ? `vShone = normalMatrix * vec3(${[-sy * cp, sp, cy * cp].map((v) => v.toFixed(4)).join(', ')});` : ''}`);
      s.fragmentShader = 'uniform sampler2D shotMap; varying vec3 vShot; varying vec3 vShone;\n' + s.fragmentShader
        .replace('#include <map_fragment>', `vec4 ink = texture2D(shotMap, vShot.xy / vShot.z);
          vec3 pigment = ink.rgb * (1.0 - 0.07 * smoothstep(vec3(0.68), vec3(1.0), ink.rgb)) + 0.0006;
          ${gloss ? `// The shine on the slanted top belongs to the angle it was photographed from.
          pigment = mix(vec3(0.012, 0.012, 0.016), pigment, smoothstep(0.94, 0.985, dot(normalize(vViewPosition), normalize(vShone))));` : ''}
          diffuseColor.rgb = pigment * 0.22; ${cover ? `diffuseColor.a = ink.a * ${cover.toFixed(2)};` : ''}`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += pigment * 0.84;');
    };
    m.customProgramCacheKey = () => `chisel ${cover} ${gloss}`;
    return m;
  };

  // The glass.
  const { from, to, fork: [fx, fy], crease: [cyy, deep] } = c.notch;
  const high = (x: number) => fy + ((from - fy) * (x - fx)) / (A - fx);
  const low = (x: number) => fy + ((to - fy) * (x - fx)) / (A - fx);
  const d1 = (x: number, y: number) => (deep * (high(x) - y)) / (from - cyy);
  const d2 = (x: number, y: number) => (deep * (y - low(x))) / (cyy - to);
  /** How deep the chip is at a place on the front. */
  const chip = (x: number, y: number) => Math.max(0, Math.min(d1(x, y), d2(x, y)));
  /** The block, or the same block smaller by its walls. */
  const block = (side: number, wall: number, y0: number, y1: number, r: number, bend: number): THREE.BufferGeometry => {
    const levels = new Set<number>([from, to, fy, cyy]);
    for (let i = 0; i <= 5; i++) { const t = (i / 5) * Math.PI / 2; levels.add(y0 + bend * (1 - Math.cos(t))).add(y1 - bend * (1 - Math.cos(t))); }
    for (let i = 1; i < 24; i++) levels.add(to + ((from - to) * i) / 24);
    const ys = [...levels].filter((y) => y >= y0 && y <= y1).sort((p, q) => p - q);
    const rings = ys.map((y) => {
      const e = Math.min(y - y0, y1 - y, bend);
      const q = bend - Math.sqrt(Math.max(0, bend * bend - (bend - e) ** 2));
      const [a, b] = [A - side - q, D - wall - q];
      const end = a - r;
      const inside = y > to && y < from;
      const xb = inside ? Math.min(end, fx + ((A - fx) * (y - fy)) / ((y >= fy ? from : to) - fy)) : end;
      const [f0, f1] = [d1(0, y) - d2(0, y), d1(1, y) - d2(1, y)];
      const xc = inside && y < fy && y > cyy ? THREE.MathUtils.clamp(-f0 / (f1 - f0), xb, end) : xb;
      const ring: P3[] = [];
      const front = (x: number) => ring.push([x, y, b - chip(x, y)]);
      for (let i = 0; i < 12; i++) front(-a + r + ((xb + a - r) * i) / 12);
      for (let i = 0; i < 6; i++) front(xb + ((xc - xb) * i) / 6);
      for (let i = 0; i < 6; i++) front(xc + ((end - xc) * i) / 6);
      const turn = (x: number, z: number, start: number, z1 = z) => { for (let i = 0; i <= 4; i++) { const t = start - (i / 4) * Math.PI / 2; ring.push([x + r * Math.cos(t), y, z1 + r * Math.sin(t)]); } };
      turn(end, b - r - chip(end, y), Math.PI / 2);
      turn(end, -b + r, 0);
      turn(-end, -b + r, -Math.PI / 2);
      turn(-end, b - r, Math.PI);
      return ring;
    });
    const n = rings[0]!.length;
    const pos: number[] = [];
    const tri = (...p: P3[]) => p.forEach((v) => pos.push(...v));
    for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < n; j++) {
      const [p, q, s, t] = [rings[i]![j]!, rings[i]![(j + 1) % n]!, rings[i + 1]![(j + 1) % n]!, rings[i + 1]![j]!];
      tri(p, q, s); tri(p, s, t);
    }
    const [f, l] = [rings[0]!, rings.at(-1)!];
    for (let j = 0; j < n; j++) { tri([0, y0, 0], f[(j + 1) % n]!, f[j]!); tri([0, y1, 0], l[j]!, l[(j + 1) % n]!); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return toCreasedNormals(g, 0.42);
  };
  const across = (p: P3, n: THREE.Vector3): P3 => {
    const [x, y, z] = p;
    if (n.y > 0.75) return [x, T - 45 - (0.5 - z / D / 2) * 60, D];
    if (n.y < -0.75) return [x, 60 + (0.5 - z / D / 2) * 60, D];
    // Behind and on the right: a plain face without the chip.
    if (n.z < -0.6) return [x, y, D];
    if (n.x > 0.75) return [(-z / D) * A, y, D];
    return p;
  };
  const shell = dress(block(0, 0, 0, T, E, 34), (n) => (n.z < -0.6 || n.x > 0.75 ? 0 : 1), across);
  add(new THREE.Mesh(shell, wear({ side: THREE.BackSide, transparent: true, depthWrite: false }, 0.9)), 'far glass').renderOrder = 1;
  add(new THREE.Mesh(shell, wear({ transparent: true, depthWrite: false, roughness: 0.04, specularIntensity: 0.6, envMapIntensity: 0.22 }, 1)), 'glass').renderOrder = 2;

  // The liquid.
  const [side, wall, floor, ceiling, level] = c.cavity;
  const inner = block(side, wall, floor, ceiling, 70, 90);
  const [ip, uv] = [inner.attributes.position!, new Float32Array(inner.attributes.position!.count * 2)];
  for (let i = 0; i < ip.count; i++) uv.set([THREE.MathUtils.clamp(0.5 + ip.getX(i) / (2 * (A - side)), 0, 1), (T - ip.getY(i)) / T], i * 2);
  inner.setAttribute('seen', new THREE.BufferAttribute(uv, 2));
  inner.scale(k, k, k);
  const drops: THREE.Vector3[] = [];
  for (let i = 1; drops.length < 320 && i < 4000; i++) {
    const [x, y, z] = [(((i * 0.75487767) % 1) * 2 - 1) * (A - side), floor + (ceiling - floor) * ((i * 0.61803399) % 1), (((i * 0.56984029) % 1) * 2 - 1) * (D - wall)];
    if (z < D - wall - chip(x, y)) drops.push(new THREE.Vector3(x, y, z).multiplyScalar(k));
  }
  const slosh = new Slosh(drops, drops.filter((d) => d.y < level * k).length / drops.length);
  const tint = fillTexture({ down: c.liquid, across: Array.from({ length: 9 }, () => [0, 0, 0]) } as never);
  add(new THREE.Mesh(inner, content(slosh.uniforms, {
    seen: tint, round: false, line: (T - level) / T, depth: (D - wall) * k, inset: side / (2 * A), wall: wall * k, floor: floor * k,
    tube: { x: 0, r: 17 * k, from: (floor + 40) * k, to: ceiling * k, bend: new THREE.Vector2(20 * k, 190 * k) },
  })), 'liquid');

  // The monogram: plates on the glass, bent round its edge.
  const [size, screw, thick] = c.logo;
  const metal = wear({ metalness: 0.35, roughness: 0.24, specularIntensity: 0.8, envMapIntensity: 0.55 });
  const plain = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(c.gold), emissive: new THREE.Color(c.gold), emissiveIntensity: 0.3, metalness: 0.85, roughness: 0.26 });
  const lay = (u0: number, y: number, up: number): P3 => {
    const u = Math.min(u0 * size, 2 * A);
    const h = screw + y * size;
    if (u >= E) return [u - A, h, D - 0 + up];
    if (u <= -E) return [-A - up, h, D + u];
    const t = Math.PI - ((u / E + 1) * Math.PI) / 4;
    return [-A + E + (E + up) * Math.cos(t), h, D - E + (E + up) * Math.sin(t)];
  };
  const ribbon = (pairs: [[number, number], [number, number]][], up: number) => {
    const fine: typeof pairs = [];
    for (let i = 0; i + 1 < pairs.length; i++) {
      const [[p, q], [r, s]] = [pairs[i]!, pairs[i + 1]!];
      const near = Math.min(p[0], r[0]) < 60 && Math.max(p[0], r[0]) > -60;
      const n = Math.max(1, Math.ceil(Math.hypot(r[0] - p[0], r[1] - p[1]) / (near ? 14 : 300)));
      for (let j = 0; j < n; j++) fine.push([[p[0] + ((r[0] - p[0]) * j) / n, p[1] + ((r[1] - p[1]) * j) / n], [q[0] + ((s[0] - q[0]) * j) / n, q[1] + ((s[1] - q[1]) * j) / n]]);
    }
    fine.push(pairs.at(-1)!);
    const [face, edge]: [number[], number[]] = [[], []];
    const quad = (to_: number[], a: P3, b: P3, d: P3, e: P3) => [a, b, d, a, d, e].forEach((v) => to_.push(...v));
    const at = fine.map(([p, q]) => [lay(...p, up), lay(...q, up), lay(...q, 0), lay(...p, 0)] as const);
    for (let i = 0; i + 1 < at.length; i++) {
      const [p, q] = [at[i]!, at[i + 1]!];
      quad(face, p[1], q[1], q[0], p[0]);
      quad(edge, p[0], q[0], q[3], p[3]);
      quad(edge, p[2], q[2], q[1], p[1]);
    }
    const [a, z] = [at[0]!, at.at(-1)!];
    quad(edge, a[0], a[3], a[2], a[1]);
    quad(edge, z[1], z[2], z[3], z[0]);
    const make = (pos: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      return toCreasedNormals(g, 0.5);
    };
    add(new THREE.Mesh(dress(make(face), 2), metal), 'monogram');
    add(new THREE.Mesh(make(edge).scale(k, k, k), plain), 'monogram');
  };
  BARS.forEach((b, i) => ribbon(b, thick - [0, 0, 6, 6][i]!));
  const curve = new THREE.CatmullRomCurve3(S.map((p) => new THREE.Vector3(...p)));
  ribbon(Array.from({ length: 111 }, (_, i) => {
    const [p, t] = [curve.getPoint(i / 110), curve.getTangent(i / 110)];
    const l = Math.hypot(t.x, t.y);
    const [nx, ny] = [(-t.y / l) * p.z / 2, (t.x / l) * p.z / 2];
    return [[p.x + nx, p.y + ny], [p.x - nx, p.y - ny]] as [[number, number], [number, number]];
  }), thick - 3);
  for (const [u, y] of SCREWS) {
    const g = new THREE.SphereGeometry(30 * size, 20, 10);
    if (u > 0) g.scale(1, 1, 0.6); else g.scale(0.6, 1, 1);
    g.translate(...lay(u, y, thick));
    add(new THREE.Mesh(dress(g, 2), metal), 'monogram');
  }

  // Neck and collar: seven rows of braid.
  const [ring, foot, brim] = c.collar;
  const turned = (points: [number, number, number?][]) => lathe(profile(points as never), 72);
  add(new THREE.Mesh(turned([[ring * 0.94 * k, (T - 10) * k], [ring * 0.94 * k, (foot + 10) * k]]), wear({ transparent: true, opacity: 0.6, color: 0xffffff })), 'neck');
  const neck = group.children.at(-1) as THREE.Mesh;
  neck.material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.35, envMapIntensity: 0.6 });
  const rows: [number, number][] = [[ring * 0.5, foot]];
  for (let i = 0; i <= 56; i++) rows.push([ring - 11 * Math.abs(Math.cos((i / 56) * 7 * Math.PI)), foot + ((brim - foot) * i) / 56]);
  rows.push([ring * 0.5, brim]);
  const braid = new THREE.LatheGeometry(rows.map(([r, y]) => new THREE.Vector2(r, y)), 72);
  add(new THREE.Mesh(dress(braid, 2, ([x, y, z]) => {
    // Round the back the braid repeats what the camera saw.
    let t = Math.atan2(x, z) + shot.yaw;
    t = Math.atan2(Math.sin(t), Math.cos(t));
    const m = Math.abs(t) > 1.15 ? Math.sign(t) * Math.abs(((Math.abs(t) - 1.15) % 2.3) - 1.15) : t;
    const r = Math.hypot(x, z);
    return [r * Math.sin(m - shot.yaw), y, r * Math.cos(m - shot.yaw)];
  }), metal), 'collar');

  // What sprays.
  const seat = seatAt * k;
  const pump = new THREE.Group();
  const [lip, y0, y1, r0, r1] = [seatAt + 140, seatAt + 175, seatAt + 385, half * 0.76, half * 0.6];
  add(new THREE.Mesh(turned([[r0 * k, (brim - 20) * k], [r0 * k, lip * k, 0.004], [r1 * 0.6 * k, (lip + 4) * k, 0.003], [0.0001, (lip + 4) * k]]), plain), 'neck');
  add(new THREE.Mesh(turned([[0.0001, (lip - 40) * k], [r1 * 0.45 * k, (lip - 40) * k], [r1 * 0.45 * k, (y0 + 10) * k]]), plain), '', pump);
  add(new THREE.Mesh(turned([[0.0001, y0 * k], [r1 * k, y0 * k, 0.002], [r1 * k, y1 * k, 0.006], [r1 * 0.7 * k, (y1 + 3) * k, 0.003], [0.0001, (y1 - 14) * k]]), plain), 'nozzle', pump);
  const [jetY, out] = [((y0 + y1) / 2) * k, r1 * k - 0.001];
  const hole = add(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.012, 20), plain), '', pump);
  hole.position.set(AIM.x * out, jetY, AIM.z * out);
  hole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(AIM.x, 0, AIM.z).normalize());
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.014, 12), new THREE.MeshBasicMaterial({ color: 0x020203 })), '', hole);
  group.add(pump);

  // The cap: a square block, its top slanted; hollow.
  const lid = new THREE.Group();
  const capH = (UNITS - seatAt) * k;
  const middle = seatAt + (UNITS - seatAt) / 2;
  const b = 9;
  // Square, edges rounded by b; the top a single smooth face through the four corners, which are not quite in one plane.
  const [lf, lb, rb, rf] = corners;
  const roof = (x: number, z: number) => {
    const [u, w] = [(x / half + 1) / 2, (z / half + 1) / 2];
    return lb * (1 - u) * (1 - w) + rb * u * (1 - w) + lf * (1 - u) * w + rf * u * w;
  };
  const rim: [number, number][] = [];
  for (const [x, z, t0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) {
    for (let i = 0; i <= 3; i++) { const t = (t0 + i / 3) * Math.PI / 2; rim.push([x * (half - b) + b * Math.cos(t), z * (half - b) + b * Math.sin(t)]); }
    const [dx, dz] = [-Math.sin((t0 + 1) * Math.PI / 2), Math.cos((t0 + 1) * Math.PI / 2)];
    for (let i = 1; i < 8; i++) rim.push([x * (half - b) + b * Math.cos((t0 + 1) * Math.PI / 2) + (dx * 2 * (half - b) * i) / 8, z * (half - b) + b * Math.sin((t0 + 1) * Math.PI / 2) + (dz * 2 * (half - b) * i) / 8]);
  }
  const [sides, slant]: [number[], number[]] = [[], []];
  const hoop = (f: number, y: (x: number, z: number) => number): P3[] => rim.map(([x, z]) => [x * f, y(x * f, z * f), z * f]);
  const skirt = (to_: number[], low_: P3[], up_: P3[]) => low_.forEach((p, i) => { const j = (i + 1) % low_.length; [p, up_[i]!, up_[j]!, p, up_[j]!, low_[j]!].forEach((v) => to_.push(...v)); });
  const inFrom = 1 - b / half;
  const hoops = [hoop(1 - b / half / 2, () => seatAt), hoop(1, () => seatAt + b), hoop(1, (x, z) => roof(x, z) - b), hoop(1 - b / half / 3, (x, z) => roof(x, z) - b / 3), hoop(inFrom, roof)];
  for (let i = 0; i + 1 < hoops.length; i++) skirt(sides, hoops[i]!, hoops[i + 1]!);
  for (let i = 6; i > 0; i--) skirt(slant, hoop((inFrom * i) / 6, roof), hoop((inFrom * (i - 1)) / 6, roof));
  const gloss = { roughness: 0.2, clearcoat: 0.35, clearcoatRoughness: 0.12, specularIntensity: 0.4 };
  const black = wear(gloss);
  const [cx, cy2, cz] = [half * 0.1, roof(0, 0), -half * 0.05];
  for (const [pos, m] of [[sides, black], [slant, wear(gloss, 0, true)]] as const) {
    const flat = new THREE.BufferGeometry();
    flat.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const coat = dress(toCreasedNormals(flat, 0.6), 2, (p, n) => {
      const [x, y, z] = p;
      if (pos === slant) return [cx + x * 0.12, cy2, cz + z * 0.12];
      if (n.x > 0.8) return [-z * 0.9, Math.min(y, corners[3] - 45), half];
      if (n.z < -0.8) return [-half, y, x * 0.9];
      return p;
    });
    coat.translate(0, -middle * k, 0);
    add(new THREE.Mesh(coat, m), 'cap', lid);
  }
  const dark = new THREE.MeshPhysicalMaterial({ color: 0x0c0c10, roughness: 0.5, side: THREE.DoubleSide });
  const bore = half * 0.88;
  const plate = new THREE.Shape([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector2(x! * (half - b), z! * (half - b))));
  plate.holes.push(new THREE.Path().absarc(0, 0, bore, 0, Math.PI * 2, true));
  const under = new THREE.ShapeGeometry(plate, 24).rotateX(Math.PI / 2).translate(0, seatAt - middle, 0).scale(k, k, k);
  add(new THREE.Mesh(under, dark), 'cap edge', lid);
  const depth = y1 + 12 - seatAt;
  add(new THREE.Mesh(new THREE.CylinderGeometry(bore, bore, depth, 48, 1, true).translate(0, seatAt + depth / 2 - middle, 0).scale(k, k, k), Object.assign(dark.clone(), { side: THREE.BackSide })), 'cap inside', lid);
  add(new THREE.Mesh(new THREE.CircleGeometry(bore, 48).rotateX(Math.PI / 2).translate(0, seatAt + depth - middle, 0).scale(k, k, k), dark), 'cap inside', lid);
  group.add(lid);

  const capR = half * 1.3 * k;
  const beside = (A + thick) * k + capR + 0.06;
  const clear = (y1 - seatAt) * k + 0.02;
  const closure = new Closure(host, {
    cap: { group: lid, r: capR, h: capH, seat },
    pump: { group: pump, at: jetY, out, aim: AIM, travel: (y0 - lip) * k * 0.95 },
    walls: [
      [new CANNON.Box(new CANNON.Vec3(A * k * 0.97, (T * k) / 2, D * k * 0.97)), new CANNON.Vec3(0, (T * k) / 2, 0)],
      [new CANNON.Cylinder(0.08, 0.08, Math.max(0.05, seat + clear - T * k), 12), new CANNON.Vec3(0, (T * k + seat + clear) / 2, 0)],
    ],
    clear,
    beside,
    reach: beside + 0.08,
    onSpray: (dt) => (slosh.fill = Math.max(0.3, slosh.fill - 0.012 * dt)),
  });
  group.add(closure.press);
  const width = 2 * A * k + 0.36;
  const back = THREE.MathUtils.clamp((1.2 * width) / (2 * (beside + capR)), 0.6, 0.84);
  return {
    name: 'bottle',
    group,
    frame: { width, height: UNITS * k },
    small: [pump],
    room: () => (closure.cap === 'on' ? 1 : back),
    middle: () => 0,
    step(dt, feel) { slosh.step(dt, feel); closure.step(dt); },
    sync() { closure.sync(); slosh.sync(); },
    busy: () => closure.busy() || slosh.busy(),
    grab: (hit) => closure.grab(hit),
    nudge: () => closure.nudge(),
    hint: () => closure.hint(),
    actions: () => closure.actions(),
    act: (id, down) => closure.act(id, down),
    state: () => ({ ...closure.state(), fill: slosh.fill, surfaceTilt: slosh.tilt }),
    dispose() { closure.dispose(); map.dispose(); tint.dispose(); },
  };
}
