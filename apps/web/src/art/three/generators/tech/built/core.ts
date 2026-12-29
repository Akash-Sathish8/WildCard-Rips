/** OWNER: art. Tech items assembled from parts in real centimetres, with the photo's own camera beside them. */
import * as T from 'three';
import type { Item, StageHost } from '../../../stage';
import { Motion } from '../kit';
import { disposeObject } from '../../../dispose';

export type Form = Record<string, number | number[]>;
/** Where the photo was taken from: turn, height and lean in radians, distance in picture heights. */
export interface Shot { yaw: number; pitch: number; roll: number; far: number; high: number; x: number; y: number; aspect: number; pose?: 'photo' }
/** What the parts builder needs of an item, whatever its family. */
export interface Fitted { id: string; title: string; skin?: { file: string; width: number; height: number }; built?: unknown }
export type P2 = [number, number];
export type P3 = [number, number, number];

export interface Look { rough?: number; metal?: number; glow?: number; print?: number; map?: T.Texture; bump?: T.Texture; bumpScale?: number; opacity?: number; coat?: number; tol?: number; double?: boolean; emit?: number; graze?: number; through?: boolean }

const PRINTED = /* glsl */ `
  uniform sampler2D inkMap, inkDepth; uniform float inkTol; varying vec4 vStock; varying float vFacing, vRear;`;
const TONE = /* glsl */ `
  vec3 unTone(vec3 c) { vec3 o = clamp((c - 0.68) / 0.32, 0.0, 0.9); return min(c, 0.68) + 0.32 * o / (1.0 - o); }`;

/** A material that shows the colour it is given in the studio's light, and takes the photo's print. */
export function look(color: number | string, o: Look = {}) {
  const m = new T.MeshPhysicalMaterial({
    color, roughness: o.rough ?? 0.5, metalness: o.metal ?? 0, envMapIntensity: 0.55,
    specularIntensity: o.metal ? 1 : 0.3, clearcoat: o.coat ?? 0, clearcoatRoughness: 0.12, map: o.map ?? null,
    bumpMap: o.bump ?? null, bumpScale: o.bumpScale ?? 1, side: o.double ? T.DoubleSide : T.FrontSide,
  });
  if (o.opacity !== undefined) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
  m.userData.print = o.opacity !== undefined && !o.through ? 0 : o.print ?? 0.85;
  if (o.through) m.depthWrite = true;
  m.userData.tol = o.tol ?? 0.15;
  const glow = o.emit ? 0.95 : o.glow ?? 0.75, graze = o.graze ?? 0.36;
  m.onBeforeCompile = (s) => {
    const ink = m.userData.ink as { map: T.Texture; depth: T.Texture; twin: boolean } | undefined;
    s.uniforms.bodyGlow = { value: glow };
    s.uniforms.sheen = { value: o.metal ?? 0 };
    if (ink) {
      s.uniforms.inkMap = { value: ink.map };
      s.uniforms.inkDepth = { value: ink.depth };
      s.uniforms.inkTol = { value: m.userData.tol };
      s.vertexShader = 'attribute vec4 stock; attribute float facing, rear; varying vec4 vStock; varying float vFacing, vRear;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvStock = stock; vFacing = facing; vRear = rear;');
    }
    s.fragmentShader = `uniform float bodyGlow, sheen; ${TONE} ${ink ? PRINTED : ''}\n` + s.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      vec3 upN = normalize(normal);
      float form = 0.66 + 0.45 * max(dot(upN, normalize(vec3(-0.4, 0.6, 0.7))), 0.0);
      if (sheen > 0.3) {
        vec3 bounce = reflect(-normalize(vViewPosition), upN);
        form = mix(form, 0.55 + 0.5 * smoothstep(-0.6, 0.7, bounce.y) + 0.35 * pow(max(dot(bounce, normalize(vec3(-0.5, 0.5, 0.7))), 0.0), 8.0), sheen);
      }
      form = mix(form, 1.0, ${(o.emit ?? 0).toFixed(2)});
      outgoingLight = mix(outgoingLight, unTone(min(diffuseColor.rgb * form, vec3(0.96))), bodyGlow);
      ${ink ? `
      vec2 at = vStock.xy / vStock.w * 0.5 + 0.5;
      vec4 ink = texture2D(inkMap, ${ink.twin ? 'vec2(clamp(at.x, 0.002, 0.998) * 0.5 + 0.5 * step(0.5, vRear), at.y)' : 'at'});
      float seenW = smoothstep(${(graze * .28).toFixed(3)}, ${graze.toFixed(3)}, vFacing) * smoothstep(0.55, 0.95, ink.a) * (1.0 - smoothstep(inkTol * 0.6, inkTol, vStock.w - texture2D(inkDepth, at).r)) * ${(m.userData.print as number).toFixed(3)};
      if (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) seenW = 0.0;
      ${o.through ? 'diffuseColor.a = mix(diffuseColor.a, 1.0, smoothstep(0.0, 0.5, seenW));' : ''}
      outgoingLight = mix(outgoingLight, unTone(ink.rgb * ${o.emit ? '1.0' : '(0.9 + 0.1 * form)'}), seenW);` : ''}
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `built ${m.userData.ink ? 'ink' + m.userData.print + (m.userData.ink as { twin: boolean }).twin : 'plain'} ${graze} ${o.emit ?? 0} ${o.through ? 1 : 0}`;
  return m;
}

const inkless = (o: T.Object3D) => !(o instanceof T.Mesh) || !(o.material as T.Material).userData.print || o.userData.plain;

/** Lays the photo on everything its camera sees; what stands behind something else keeps its own colour. */
export function printPhoto(root: T.Object3D, image: HTMLImageElement | HTMLCanvasElement, lens: T.PerspectiveCamera, textures: T.Texture[], twin = false) {
  root.updateMatrixWorld(true);
  const view = new T.Matrix4().multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse);
  // A twin print carries two pictures side by side: the photo, and the same without its lettering for the back.
  const w = twin ? image.width / 2 : image.width, h = image.height;
  const near = new Float32Array(w * h).fill(1e6);
  const v = new T.Vector3(), n = new T.Vector3(), c = new T.Vector4();
  const own = new T.Matrix4().copy(root.matrixWorld).invert();
  const mats = new Set<T.Material>();
  root.traverse((o) => {
    if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || ((o.material as T.Material).transparent && !(o.material as T.Material).userData.print)) return;
    const g = o.geometry as T.BufferGeometry, p = g.attributes.position!, q = g.attributes.normal!;
    const m = own.clone().multiply(o.matrixWorld), nm = new T.Matrix3().getNormalMatrix(m);
    const stock = new Float32Array(p.count * 4), facing = new Float32Array(p.count), rear = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      n.fromBufferAttribute(q, i).applyMatrix3(nm).normalize();
      if (twin && v.z < 0) { v.z = -v.z; n.z = -n.z; rear[i] = 1; }
      c.set(v.x, v.y, v.z, 1).applyMatrix4(view).toArray(stock, i * 4);
      facing[i] = n.dot(v.sub(lens.position).normalize().negate());
    }
    if (!inkless(o)) {
      g.setAttribute('stock', new T.BufferAttribute(stock, 4));
      g.setAttribute('facing', new T.BufferAttribute(facing, 1));
      g.setAttribute('rear', new T.BufferAttribute(rear, 1));
      mats.add(o.material as T.Material);
    }
    const index = g.index, count = index?.count ?? p.count;
    for (let i = 0; i < count; i += 3) {
      const s = [0, 1, 2].map((j) => 4 * (index ? index.getX(i + j) : i + j));
      const [x, y, d] = [s.map((a) => (stock[a]! / stock[a + 3]! * 0.5 + 0.5) * w), s.map((a) => (stock[a + 1]! / stock[a + 3]! * 0.5 + 0.5) * h), s.map((a) => 1 / stock[a + 3]!)];
      const det = (x[1]! - x[0]!) * (y[2]! - y[0]!) - (x[2]! - x[0]!) * (y[1]! - y[0]!);
      if (Math.abs(det) < 1e-7) continue;
      for (let b = Math.max(0, Math.floor(Math.min(...y))); b < Math.min(h, Math.ceil(Math.max(...y)) + 1); b++) for (let a = Math.max(0, Math.floor(Math.min(...x))); a < Math.min(w, Math.ceil(Math.max(...x)) + 1); a++) {
        const px = a + 0.5 - x[0]!, py = b + 0.5 - y[0]!;
        const e = (px * (y[2]! - y[0]!) - py * (x[2]! - x[0]!)) / det, f = ((x[1]! - x[0]!) * py - (y[1]! - y[0]!) * px) / det;
        if (e < 0 || f < 0 || e + f > 1) continue;
        const z = 1 / (d[0]! * (1 - e - f) + d[1]! * e + d[2]! * f);
        if (z < near[b * w + a]!) near[b * w + a] = z;
      }
    }
  });
  // Next to an edge the nearer part wins, so its picture does not run onto what is behind it.
  const depth = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let z = near[y * w + x]!;
    // userData.skirt below 0: the margin goes the other way, for things of one colour, where it would show as a plain hairline.
    if (root.userData.skirt < 0) for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const X = x + a, Y = y + b, q = X >= 0 && Y >= 0 && X < w && Y < h ? near[Y * w + X]! : 1e9;
      if (q < 1e8 && q > z) z = q;
    } else for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const X = x + a, Y = y + b;
      if (X >= 0 && Y >= 0 && X < w && Y < h) z = Math.min(z, near[Y * w + X]!);
    }
    depth[y * w + x] = z;
  }
  // A wider margin for parts whose edges stand far in front of what is behind them (userData.skirt, in pixels).
  for (let pass = 1; pass < (Number(root.userData.skirt) || 1); pass++) {
    const last = depth.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; depth[i] = Math.min(last[i]!, last[i - 1]!, last[i + 1]!, last[i - w]!, last[i + w]!); }
  }
  // userData.hoop [columns]: a ring, row by row, that something in front partly hides in the photo. The hidden stretch
  // carries on with the picture seen beside it, mirrored, and turns plain where the two ends meet.
  root.traverse((o) => {
    const N = o.userData.hoop as number | undefined, g = (o as T.Mesh).geometry;
    if (!N || !g?.attributes.stock) return;
    const stock = g.attributes.stock as T.BufferAttribute, facing = g.attributes.facing as T.BufferAttribute, S = Float32Array.from(stock.array), F = Float32Array.from(facing.array), rows = Math.floor(stock.count / N);
    const seen = (i: number) => {
      const d = S[i * 4 + 3]!, x = Math.floor((S[i * 4]! / d * .5 + .5) * w), y = Math.floor((S[i * 4 + 1]! / d * .5 + .5) * h);
      return x >= 0 && y >= 0 && x < w && y < h && d - near[y * w + x]! < 1;
    };
    const ends: ([number, number] | null)[] = Array.from({ length: rows }, (_, r) => {
      let best: [number, number] | null = null;
      if (Math.max(...F.subarray(r * N, r * N + N)) < .1) return null;
      for (let c = 0; c < N; c++) if (seen(r * N + c) && !seen(r * N + (c + N - 1) % N)) { let n = 1; while (n < N && seen(r * N + (c + n) % N)) n++; if (!best || n > best[1]) best = [c, n]; }
      return best && best[1] > 12 ? [(best[0] + 2) % N, best[1] - 4] : null;
    });
    for (let r = 0; r < rows; r++) {
      const e = ends[r];
      if (!e) continue;
      const [from, n] = e, gap = N - n;
      for (let k = 0; k < gap; k++) {
        const i = r * N + (from + n + k) % N, tail = k < gap / 2, off = tail ? k + 1 : gap - k, c = tail ? n - 1 - off : off, q = r * N + (from + Math.min(n - 1, Math.max(0, c))) % N;
        for (let a = 0; a < 4; a++) stock.array[i * 4 + a] = S[q * 4 + a]!;
        facing.array[i] = F[q]! * (1 - T.MathUtils.smoothstep(off, gap / 2 - 12, gap / 2 - 2));
      }
    }
  });
  const dt = new T.DataTexture(depth, w, h, T.RedFormat, T.FloatType);
  const map = new T.Texture(image);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = dt.needsUpdate = true;
  textures.push(map, dt);
  for (const m of mats) { m.userData.ink = { map, depth: dt, twin }; m.needsUpdate = true; }
}

export function photoLens(shot: Shot) {
  const lens = new T.PerspectiveCamera((360 / Math.PI) * Math.atan(0.5 / shot.far), shot.aspect, 0.1, 1e4);
  const { yaw, pitch } = shot;
  const out = new T.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  lens.position.copy(out);
  lens.lookAt(0, 0, 0);
  lens.rotateZ(shot.roll);
  lens.updateMatrixWorld();
  const e = lens.matrixWorld.elements, d = shot.far * shot.high;
  lens.position.set(e[0]! * shot.x + e[4]! * shot.y + out.x * d, e[1]! * shot.x + e[5]! * shot.y + out.y * d, e[2]! * shot.x + e[6]! * shot.y + out.z * d);
  lens.near = d * 0.2;
  lens.far = d * 4;
  lens.updateProjectionMatrix();
  lens.updateMatrixWorld();
  return lens;
}

/**
 * The last fraction of a millimetre: parts marked with userData.warp shift a little across the photo's line of
 * sight so that their outline meets the photo's. One smooth sheet (cubic B-spline) a part, in picture heights.
 */
export function settle(root: T.Object3D, form: Form, shot: Shot) {
  const size = form.warpSize as number[] | undefined;
  if (!size) return;
  const [nx, ny] = size as [number, number], lens = photoLens(shot), inv = lens.matrixWorldInverse, e = lens.matrixWorld.elements;
  root.updateMatrixWorld(true);
  const v = new T.Vector3(), c = new T.Vector3(), back = new T.Matrix4();
  const basis = (t: number, n: number) => {
    const x = Math.min(n - 1.0001, Math.max(0, t * (n - 1))), i = Math.floor(x), u = x - i;
    return [i, [(1 - u) ** 3 / 6, (3 * u ** 3 - 6 * u * u + 4) / 6, (-3 * u ** 3 + 3 * u * u + 3 * u + 1) / 6, u ** 3 / 6]] as const;
  };
  const walk = (o: T.Object3D, key: string | undefined) => {
    key = (o.userData.warp as string | undefined) ?? key;
    const net = key ? form['warp.' + key] as number[] | undefined : undefined;
    if (net && o instanceof T.Mesh && net.some((q) => q)) {
      const p = o.geometry.attributes.position!;
      back.copy(o.matrixWorld).invert();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        c.copy(v).applyMatrix4(inv);
        const w = -c.z, [a, bx] = basis((c.x / w * shot.far) / shot.aspect + .5, nx), [b, by] = basis(c.y / w * shot.far + .5, ny);
        let [dx, dy] = [0, 0];
        for (let q = 0; q < 4; q++) for (let r = 0; r < 4; r++) {
          const j = 2 * (Math.min(ny - 1, Math.max(0, b + r - 1)) * nx + Math.min(nx - 1, Math.max(0, a + q - 1))), m = bx[q]! * by[r]!;
          dx += net[j]! * m; dy += net[j + 1]! * m;
        }
        dx *= w / shot.far; dy *= w / shot.far;
        v.x += e[0]! * dx + e[4]! * dy; v.y += e[1]! * dx + e[5]! * dy; v.z += e[2]! * dx + e[6]! * dy;
        v.applyMatrix4(back);
        p.setXYZ(i, v.x, v.y, v.z);
      }
      p.needsUpdate = true;
    }
    for (const q of o.children) walk(q, key);
  };
  walk(root, undefined);
}

/** Collects the parts of one item. In a fitting run (fast) nothing is drawn, only the shape is made. */
export class Maker {
  group = new T.Group();
  textures: T.Texture[] = [];
  joints: Motion[] = [];
  small: T.Object3D[] = [];
  marks: Record<string, T.Vector3> = {};
  sheet?: HTMLImageElement;
  constructor(readonly host: StageHost | null, readonly fit: Fitted, readonly f: Form, readonly fast = false) { }
  n(name: string): number { const v = this.f[name]; if (typeof v !== 'number') throw Error('no ' + name); return v; }
  a(name: string): number[] { const v = this.f[name]; if (!Array.isArray(v)) throw Error('no list ' + name); return v; }
  mark(name: string, x: number, y: number, z: number, parent: T.Object3D = this.group) { parent.updateWorldMatrix(true, false); this.marks[name] = parent.localToWorld(new T.Vector3(x, y, z)); }
  add(g: T.BufferGeometry, m: T.Material, parent: T.Object3D = this.group, at: P3 = [0, 0, 0], crease = 0.6) {
    const final = this.fast || !crease ? g : creased(g, crease);
    if (final !== g) g.dispose();
    const mesh = new T.Mesh(final, m);
    mesh.position.set(...at);
    parent.add(mesh);
    return mesh;
  }
  canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, data = false) {
    if (this.fast) return undefined;
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    draw(c.getContext('2d')!, w, h);
    const t = new T.CanvasTexture(c);
    if (!data) t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    this.textures.push(t);
    return t;
  }
  joint(part: T.Object3D, label: string, pose: (t: number) => void, press = false, weight = 14) {
    if (this.host) this.joints.push(new Motion(this.host, part, label, pose, weight, press));
    if (press) this.small.push(part);
  }
  item(shot: Shot, size = 2): Item {
    const { group, joints, textures, fit, small } = this;
    const lens = photoLens(shot);
    joints.forEach((j) => j.pose(0));
    const rig = new T.Group();
    rig.name = 'rig';
    if (shot.pose === 'photo') rig.quaternion.copy(lens.quaternion).invert();
    else rig.rotation.y = -shot.yaw;
    group.name = 'body';
    rig.add(group);
    const outer = new T.Group().add(rig);
    const box = new T.Box3().setFromObject(rig, true), s = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
    rig.position.set(-mid.x, -box.min.y, -mid.z);
    // How much room it needs is measured along its own sides, not along the photo's slant: a long item seen at an angle would come out too small.
    const turned = rig.quaternion.clone(); if (shot.pose !== 'photo') rig.quaternion.identity();
    const own = new T.Box3().setFromObject(rig, true).getSize(new T.Vector3()), reach = Math.min(Math.hypot(s.x, s.z), Math.hypot(own.x, own.z));
    rig.quaternion.copy(turned);
    const scale = size / Math.max(s.y * 1.1, reach);
    outer.scale.setScalar(scale);
    return {
      name: fit.title, group: outer, small, frame: { width: scale * reach, height: scale * s.y },
      sync: () => joints.forEach((j) => j.pose(j.t)), step: (dt) => joints.forEach((j) => j.step(dt)),
      busy: () => joints.some((j) => j.held !== null || j.t !== j.goal || j.speed !== 0),
      grab: (hit) => { for (const j of joints) { const g = j.grab(hit); if (g) return g; } return null; },
      nudge: () => { if (joints[0] && !this.host?.reduced) joints[0].speed = 4; },
      hint: () => joints.some((j) => j.used) ? '' : joints[0]?.label ?? '',
      actions: () => joints.flatMap((j, i) => j.press ? [] : [{ id: String(i), label: j.label }]),
      act: (id, down) => { const j = joints[Number(id)]; if (j && down) j.set(1 - j.goal); },
      state: () => ({ travel: joints.map((j) => j.t) }),
      dispose: () => { textures.forEach((t) => t.dispose()); disposeObject(outer); },
    };
  }
}

// Shapes ------------------------------------------------------------------------------------------

/** Rings of points joined into one closed skin, facing outwards. `cap` closes the two ends. */
export function rings(list: P3[][], { cap = true, loop = false }: { cap?: boolean; loop?: boolean } = {}) {
  const n = list[0]!.length, p: number[] = [], ix: number[] = [];
  for (const r of list) for (const q of r) p.push(...q);
  const L = list.length;
  for (let i = 0; i < (loop ? L : L - 1); i++) for (let j = 0; j < n; j++) {
    const a = i * n + j, b = i * n + (j + 1) % n, c = ((i + 1) % L) * n + j, d = ((i + 1) % L) * n + (j + 1) % n;
    ix.push(a, b, c, b, d, c);
  }
  if (cap && !loop) for (const [k, flip] of [[0, false], [L - 1, true]] as const) {
    const r = list[k]!, at = p.length / 3;
    p.push(...[0, 1, 2].map((q) => r.reduce((s, v) => s + v[q]!, 0) / n));
    for (let j = 0; j < n; j++) { const a = k * n + j, b = k * n + (j + 1) % n; if (flip) ix.push(at, a, b); else ix.push(at, b, a); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setIndex(ix);
  return outward(g);
}

/** Turns the faces outwards when a skin was wound the other way. */
export function outward(g: T.BufferGeometry) {
  const p = g.attributes.position!, ix = g.index!;
  let vol = 0;
  for (let i = 0; i < ix.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => ix.getX(i + j)) as P3;
    vol += p.getX(a) * (p.getY(b) * p.getZ(c) - p.getZ(b) * p.getY(c)) - p.getY(a) * (p.getX(b) * p.getZ(c) - p.getZ(b) * p.getX(c)) + p.getZ(a) * (p.getX(b) * p.getY(c) - p.getY(b) * p.getX(c));
  }
  if (vol < 0) for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
  g.computeVertexNormals();
  return g;
}

/** A rounded rectangle; `pow` over 2 squares the corners the way Apple does. */
export function rrect(w: number, h: number, r: number, steps = 8, pow = 2): P2[] {
  const out: P2[] = [];
  r = Math.min(r, w / 2, h / 2);
  for (let i = 0; i < 4; i++) for (let j = 0; j <= steps; j++) {
    const a = (i + j / steps) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    const e = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / pow);
    out.push([(i === 0 || i === 3 ? 1 : -1) * (w / 2 - r) + r * e(c), (i < 2 ? 1 : -1) * (h / 2 - r) + r * e(s)]);
  }
  return out;
}

/** A contour given thickness along z (front at z = d/2), its edges rounded by `r` front and back. */
export function slab(shape: (inset: number) => P2[], d: number, front: number, back = front, steps = 4) {
  const list: P3[][] = [];
  const at = (inset: number, z: number) => list.push(shape(inset).map(([x, y]) => [x, y, z]));
  for (let i = 0; i <= (back ? steps : 0); i++) { const a = (i / steps) * Math.PI / 2; at(back * (1 - Math.sin(a)), -d / 2 + back * (1 - Math.cos(a))); }
  for (let i = 0; i <= (front ? steps : 0); i++) { const a = (i / steps) * Math.PI / 2; at(front * (1 - Math.cos(a)), d / 2 - front * (1 - Math.sin(a))); }
  return rings(list);
}
export const box = (w: number, h: number, d: number, r: number, edge: number, back = edge, steps = 6, pow = 2) => slab((i) => rrect(w - 2 * i, h - 2 * i, Math.max(r - i, 0.0005), steps, pow), d, edge, back);

/** Smooth curve through points. */
export function smooth(points: number[][], count: number, closed = false): number[][] {
  const n = points.length, k = points[0]!.length;
  return Array.from({ length: count }, (_, i) => {
    const t = closed ? (i / count) * n : (i / (count - 1)) * (n - 1);
    const a = Math.min(Math.floor(t), closed ? n - 1 : n - 2), u = t - a;
    const q = (j: number) => points[closed ? ((a + j) % n + n) % n : Math.min(n - 1, Math.max(0, a + j))]!;
    return Array.from({ length: k }, (_, c) => {
      const [p0, p1, p2, p3] = [q(-1)[c]!, q(0)[c]!, q(1)[c]!, q(2)[c]!];
      return p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
    });
  });
}

/** Sweeps a section along a path. `side` is the section's x; its y is square to the path. */
export function sweep(path: P3[], section: (i: number, t: number) => P2[], side: P3 | ((i: number) => P3) = [1, 0, 0], loop = false) {
  const n = path.length;
  const list = path.map((p, i) => {
    const a = path[loop ? (i + n - 1) % n : Math.max(0, i - 1)]!, b = path[loop ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
    const t = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const s = new T.Vector3(...(typeof side === 'function' ? side(i) : side));
    s.addScaledVector(t, -s.dot(t)).normalize();
    const u = new T.Vector3().crossVectors(t, s);
    return section(i, i / (n - 1)).map(([x, y]) => [p[0] + s.x * x + u.x * y, p[1] + s.y * x + u.y * y, p[2] + s.z * x + u.z * y] as P3);
  });
  return rings(list, { loop });
}
export const ringOf = (r: number, n = 12): P2[] => Array.from({ length: n }, (_, i) => [r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)]);
export const cyl = (r: number, d: number, n = 40, edge = 0.02) => slab((i) => ringOf(r - i, n), d, Math.min(edge, d * 0.45), Math.min(edge, d * 0.45), 2);
/** A turned part around z: pairs of radius and z. */
export const turned = (rows: P2[], n = 48) => rings(rows.map(([r, z]) => ringOf(Math.max(r, 1e-4), n).map(([x, y]) => [x, y, z] as P3)));
/** A flat ring around z. */
export const hoop = (R: number, r: number, n = 48, m = 10) => new T.TorusGeometry(R, r, m, n);

/** Sharp where faces meet at more than `limit`; elsewhere smooth, the larger face leading. */
export function creased(source: T.BufferGeometry, limit: number) {
  const g = source.index ? source.toNonIndexed() : source, p = g.attributes.position!, n = p.count;
  if (g !== source) source.dispose();
  const normals = new Float32Array(n * 3), faces = new Float32Array(n), at = new Map<string, number[]>(), cos = Math.cos(limit);
  const [a, b, c] = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    b.cross(c);
    const area = b.length();
    if (area) b.divideScalar(area);
    for (let j = 0; j < 3; j++) {
      b.toArray(normals, (i + j) * 3);
      faces[i + j] = area;
      const key = [0, 1, 2].map((q) => Math.round(p.array[(i + j) * 3 + q]! * 5e3)).join();
      const list = at.get(key);
      if (list) list.push(i + j); else at.set(key, [i + j]);
    }
  }
  const out = new Float32Array(n * 3);
  for (const list of at.values()) for (const i of list) {
    const x = normals[i * 3]!, y = normals[i * 3 + 1]!, z = normals[i * 3 + 2]!;
    let [X, Y, Z] = [0, 0, 0];
    for (const j of list) {
      const u = normals[j * 3]!, v = normals[j * 3 + 1]!, w = normals[j * 3 + 2]!;
      if (u * x + v * y + w * z < cos) continue;
      const s = faces[j]!; X += u * s; Y += v * s; Z += w * s;
    }
    const l = Math.hypot(X, Y, Z) || 1;
    out[i * 3] = X / l; out[i * 3 + 1] = Y / l; out[i * 3 + 2] = Z / l;
  }
  g.setAttribute('normal', new T.BufferAttribute(out, 3));
  return g;
}
