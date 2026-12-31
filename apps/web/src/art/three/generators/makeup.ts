/**
 * OWNER: art. Makeup put together from turned and flat parts, measured in the pixels of its picture: a bottle, a
 * compact standing open, a gift box with everything that is in it. Each part takes its own stretch of the skin; the
 * lights on a round part stay where the eye sees them and only its lettering turns; no back repeats the lettering.
 */
import * as T from 'three';
import type { Item, StageHost } from '../stage';
import { disposeObject } from '../dispose';
import { creased, rings, rrect, type P2, type P3 } from './tech/built/core';

/** A picture: where it is in the skin, and the stretch of the photo it shows (left, top, width, height). */
type Picture = [number, number, number, number, number, number, number, number];
interface Finish {
  pic?: string;
  /** The same stretch without its lettering: what a round part shows all the way round, and any part at the back. */
  clean?: string;
  /** What the picture doesn't show: the sides and the back. Absent: the picture's own edge runs on. */
  side?: string;
  back?: string;
  /** Flat ends, top and foot, of a turned part. */
  ends?: [string | null, string | null];
  gloss?: number;
  /** See-through: how much of it is left where the eye looks straight on. */
  clear?: number;
}
export interface MakeupPart extends Finish {
  n?: string;
  /** Turned about an upright line: height, left, right, depth over width, squareness (0 round, 1 square corners), slant of the ring. */
  rows?: [number, number, number, number?, number?, number?][];
  /** Or flat: its outline, the depth, how far its edges are rounded (front, back). */
  outline?: number[];
  box?: [number, number, number, number, number];
  deep?: number;
  edge?: [number, number];
  /** Or soft, like a cushion: how square its swell is. */
  puff?: number;
  /** A section with corners (across, toward the viewer, both -1 to 1), in place of the round one. A row's squareness then says how far its front corners stand out. */
  section?: number[];
  /** A cord or strap along a line: its points (across, down, toward), and half its width and depth. */
  cord?: number[];
  thick?: [number, number];
  /** A round part whose picture turns with it: what is inside it is seen, not only light. */
  still?: boolean;
  /** Where the middle of a turned part, or the front of a flat one, stands toward the viewer. */
  z?: number;
  /** Turned about a point: across, down, toward the viewer, then the angles (x, y, z). The picture lies on it as it stands after. */
  pose?: [number, number, number, number, number, number];
  /** The picture lies on it as it was before the turn. */
  own?: boolean;
  /** A box: the picture of a wall, by the way it looks (left, right, top, foot, back). */
  walls?: Partial<Record<'l' | 'r' | 't' | 'f' | 'b', string>>;
}
export interface MakeupItem {
  v: 1; id: string; title: string; category: 'makeup'; brand: string;
  skin: { file: string; width: number; height: number };
  parted: { size: [number, number]; pics: Record<string, Picture>; parts: MakeupPart[]; view?: [number, number]; tall?: number;
    /** Where the eye stood for the pictures: what it looked at (across, down, toward), and how far off it was. */
    lens?: [number, number, number, number] };
}

const vertex = /* glsl */ `
attribute vec4 spot, cover; attribute vec2 span; attribute vec3 axis;
varying vec4 vSpot, vCover; varying vec2 vSpan; varying vec3 vNow, vHome, vAxis, vEye;
void main() {
  vSpot = spot; vSpan = span; vCover = cover; vHome = normal;
  vNow = normalMatrix * normal; vAxis = normalMatrix * axis;
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  vEye = -at.xyz;
  gl_Position = projectionMatrix * at;
}`;
const fragment = /* glsl */ `
varying vec4 vSpot, vCover; varying vec2 vSpan; varying vec3 vNow, vHome, vAxis, vEye;
uniform sampler2D skin; uniform vec3 side, rear; uniform float gloss, clear; uniform bool pictured, cleaned, turned, sided;
float lamp(vec3 n) { return 0.74 + 0.3 * max(dot(n, normalize(vec3(-0.35, 0.55, 0.75))), 0.0); }
float panel(vec3 n) {
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  return smoothstep(0.25, 0.75, r.y) * (1.0 - smoothstep(0.55, 0.95, abs(r.x + 0.15))) + 0.5 * smoothstep(0.6, 0.9, -r.x) * smoothstep(-0.6, 0.2, r.y);
}
void main() {
  vec3 n = normalize(vNow), o = normalize(vHome), e = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vEye);
  if (!gl_FrontFacing) { n = -n; o = -o; }
  float light = clamp(1.0 + 0.7 * (lamp(n) - lamp(o)), 0.6, 1.15);
  vec3 plain = mix(side, rear, smoothstep(0.6, 0.9, -o.z)) * lamp(n) * 1.03, c;
  if (vCover.a > 1.5) c = texture2D(skin, vSpot.xy).rgb * light + vec3(gloss * 0.6) * max(panel(n) - panel(o), 0.0);
  else if (vCover.a > 0.5) c = vCover.rgb * lamp(n) * 1.03 + vec3(gloss * 0.2) * panel(n);
  else if (!pictured) c = plain + vec3(gloss) * panel(n);
  else {
    vec3 ink = texture2D(skin, vSpot.xy).rgb, bare = texture2D(skin, vSpot.zw).rgb;
    if (turned) {
      vec3 a = normalize(vAxis), h = n - a * dot(n, a);
      float u = dot(h / max(length(h), 0.001), normalize(cross(a, e)));
      c = texture2D(skin, vec2(vSpan.x + clamp(u, -0.97, 0.97) * vSpan.y, vSpot.w)).rgb;
      if (cleaned) c = mix(c, ink, smoothstep(0.05, 0.17, distance(ink, bare)) * smoothstep(0.02, 0.3, vHome.z));
    } else {
      c = mix(bare, ink, smoothstep(-0.02, 0.05, vHome.z)) * light;
      if (sided) c = mix(plain, c, smoothstep(0.03, 0.2, cleaned ? abs(vHome.z) : vHome.z));
    }
    c += vec3(gloss * 0.6) * max(panel(n) - panel(o), 0.0);
  }
  gl_FragColor = vec4(c, clear > 0.0 ? mix(clear, 1.0, 0.75 * pow(1.0 - abs(dot(n, e)), 2.0)) : 1.0);
  #include <colorspace_fragment>
}`;

/** One ring of a turned part, between a circle and a rounded square. */
function ring(a: number, b: number, square: number, section?: number[]): P2[] {
  if (section) {
    const n = section.length / 2, at = (i: number) => [a * (square && Math.abs(section[(i % n) * 2]!) < 1 ? square * Math.sign(section[(i % n) * 2]!) : section[(i % n) * 2]!), b * section[(i % n) * 2 + 1]!] as const;
    return Array.from({ length: n * 6 }, (_, i) => { const [p, q, f] = [at((i / 6) | 0), at(((i / 6) | 0) + 1), (i % 6) / 6]; return [p[0] * (1 - f) + q[0] * f, p[1] * (1 - f) + q[1] * f]; });
  }
  if (!square) return Array.from({ length: 72 }, (_, i) => [a * Math.cos((i / 36) * Math.PI), b * Math.sin((i / 36) * Math.PI)]);
  return rrect(2 * a, 2 * b, Math.min(a, b) * (1 - square), 17);
}

function shapeOf(p: MakeupPart, H: number): { g: T.BufferGeometry; mid?: (y: number) => [number, number]; crease: number } {
  const z = p.z ?? 0;
  if (p.rows) {
    const rows = p.rows.map(([y, l, r, d = 1, s = 0, tilt = 0]) => ({ y: H - y, c: (l + r) / 2, a: Math.max((r - l) / 2, 0.02), d, s, tilt })).reverse();
    const list = rows.map((r) => ring(r.a, r.a * r.d, r.s, p.section).map(([x, w]) => [r.c + x, r.y + x * r.tilt, z + w] as P3));
    return {
      g: rings(list), crease: p.section ? 0.45 : 0.62,
      mid: (y) => {
        let i = rows.findIndex((r) => r.y >= y - 1e-4);
        if (i < 0) i = rows.length - 1;
        const b = rows[i]!, a = rows[Math.max(0, i - 1)]!, t = b.y === a.y ? 1 : (y - a.y) / (b.y - a.y);
        return [a.c + (b.c - a.c) * t, a.a + (b.a - a.a) * t];
      },
    };
  }
  if (p.cord) {
    const c = p.cord, m = c.length / 3, [a, b] = p.thick ?? [4, 4], pt = (i: number) => [c[i * 3]!, H - c[i * 3 + 1]!, c[i * 3 + 2]!] as P3;
    return { crease: 1.2, g: rings(Array.from({ length: m }, (_, i) => {
      const o = pt(i), u = pt(Math.max(0, i - 1)), v = pt(Math.min(m - 1, i + 1)), l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1, [nx, ny] = [-(v[1] - u[1]) / l, (v[0] - u[0]) / l];
      return Array.from({ length: 16 }, (_, j) => { const t = (j / 8) * Math.PI; return [o[0] + nx * a * Math.cos(t), o[1] + ny * a * Math.cos(t), o[2] + b * Math.sin(t)] as P3; });
    })) };
  }
  const D = p.deep ?? 10, list: P3[][] = [];
  let shape: (inset: number) => P2[], mx = 0, my = 0, small = 1;
  if (p.box) {
    const [l, t, r, b, round] = p.box, w = r - l, h = b - t;
    [mx, my, small] = [(l + r) / 2, H - (t + b) / 2, Math.min(w, h) / 2];
    shape = (i) => rrect(Math.max(w - 2 * i, 0.02), Math.max(h - 2 * i, 0.02), Math.max(round - i, 0.01), 14).map(([x, y]) => [mx + x, my + y]);
  } else {
    const q = p.outline!, pts: P2[] = Array.from({ length: q.length / 2 }, (_, i) => [q[i * 2]!, H - q[i * 2 + 1]!]);
    mx = pts.reduce((s, v) => s + v[0], 0) / pts.length; my = pts.reduce((s, v) => s + v[1], 0) / pts.length;
    small = Math.min(...pts.map(([x, y]) => Math.hypot(x - mx, y - my)));
    // Drawn in along the outline's own normals while that is little, toward its middle where it is much.
    const n = pts.length, area = pts.reduce((s, v, i) => s + v[0] * pts[(i + 1) % n]![1] - pts[(i + 1) % n]![0] * v[1], 0) > 0 ? 1 : -1;
    const out = pts.map((_, i) => { const a = pts[(i + n - 1) % n]!, b = pts[(i + 1) % n]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(area * (b[1] - a[1])) / l, (-area * (b[0] - a[0])) / l] as P2; });
    shape = p.puff ? (i) => pts.map(([x, y]) => [mx + (x - mx) * (1 - i / small), my + (y - my) * (1 - i / small)]) : (i) => pts.map(([x, y], j) => [x - out[j]![0] * i, y - out[j]![1] * i]);
  }
  const put = (inset: number, d: number) => list.push(shape(inset).map(([x, y]) => [x, y, z + d]));
  if (p.puff) {
    const N = 14;
    for (let i = 0; i <= 2 * N; i++) {
      const s = Math.min(i, 2 * N - i) / N, r = Math.sin((s * Math.PI) / 2);
      put(small * Math.min(r, 0.985), -D / 2 + (i < N ? -1 : 1) * (D / 2) * (1 - (1 - r) ** p.puff) ** (1 / p.puff));
    }
    return { g: rings(list), crease: 1.2 };
  }
  const [f, b] = p.edge ?? [1, 1];
  for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; put(b * (1 - Math.sin(a)), -D + b * (1 - Math.cos(a))); }
  for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; put(f * (1 - Math.cos(a)), -f * (1 - Math.sin(a))); }
  return { g: rings(list), crease: 0.5 };
}

const WALLS = { l: [-1, 0, 0], r: [1, 0, 0], t: [0, 1, 0], f: [0, -1, 0], b: [0, 0, -1] } as const;

function build(p: MakeupPart, item: MakeupItem, film: T.Texture): T.Mesh {
  const { size: [, H], pics, lens } = item.parted, { width: W, height: S } = item.skin;
  const made = shapeOf(p, H), g = creased(made.g, made.crease), at = g.attributes.position!, n = at.count;
  const spot = new Float32Array(n * 4), span = new Float32Array(n * 2), cover = new Float32Array(n * 4), axis = new Float32Array(n * 3);
  const before = Float32Array.from(at.array);
  const turn = new T.Matrix4();
  if (p.pose) {
    const [x, y, z, a, b, c] = p.pose;
    turn.makeTranslation(x, H - y, z).multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(a, b, c, 'ZYX'))).multiply(new T.Matrix4().makeTranslation(-x, y - H, -z));
    g.applyMatrix4(turn);
  }
  const up = new T.Vector3(0, 1, 0).transformDirection(turn), q = new T.Vector3();
  const pic = p.pic ? pics[p.pic]! : null, clean = p.clean ? pics[p.clean]! : pic;
  const lay = (r: Picture, x: number, y: number) => {
    const u = T.MathUtils.clamp((x - r[4]) / r[6], 0.5 / r[2], 1 - 0.5 / r[2]), v = T.MathUtils.clamp((y - r[5]) / r[7], 0.5 / r[3], 1 - 0.5 / r[3]);
    return [(r[0] + u * r[2]) / W, 1 - (r[1] + v * r[3]) / S] as const;
  };
  const ends = p.ends?.map((c) => (c ? new T.Color(c) : null));
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i < n; i++) { lo = Math.min(lo, before[i * 3 + 1]!); hi = Math.max(hi, before[i * 3 + 1]!); }
  const box = p.walls && [0, 1, 2].map((k) => { let [a, b] = [Infinity, -Infinity]; for (let i = 0; i < n; i++) { a = Math.min(a, before[i * 3 + k]!); b = Math.max(b, before[i * 3 + k]!); } return [a, b - a] as const; });
  const deep = p.rows?.some((v) => (v[4] ?? 0) > 0.5) && !p.section && !p.side ? (y: number) => {
    const v = p.rows!, j = Math.max(1, v.findIndex((q) => H - q[0] <= y + 1e-4)), a = v[j - 1]!, b = v[j]!, t = T.MathUtils.clamp((H - a[0] - y) / (b[0] - a[0] || 1), 0, 1);
    return (a[3] ?? 1) * (1 - t) + (b[3] ?? 1) * t;
  } : null;
  // Which way each triangle looks: its three corners take the same picture.
  const faces = new Float32Array(n * 3), look = new T.Vector3();
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = [0, 3, 6].map((k) => new T.Vector3().fromArray(before, i * 3 + k)) as [T.Vector3, T.Vector3, T.Vector3];
    b.sub(a).cross(c.sub(a)).normalize();
    for (const k of [0, 3, 6]) b.toArray(faces, i * 3 + k);
  }
  for (let i = 0; i < n; i++) {
    const [bx, by] = [before[i * 3]!, before[i * 3 + 1]!];
    up.toArray(axis, i * 3);
    look.fromArray(faces, i * 3);
    const face = ends?.[look.y > 0 ? 0 : 1];
    if (face && Math.abs(look.y) > 0.9 && (look.y > 0 ? hi - by : by - lo) < (hi - lo) * 0.5) {
      cover.set([face.r, face.g, face.b, 1], i * 4);
      continue;
    }
    if (!pic) continue;
    const wall = p.walls && (Object.keys(WALLS) as (keyof typeof WALLS)[]).find((k) => { const w = WALLS[k]; return p.walls![k] && w[0] * look.x + w[1] * look.y + w[2] * look.z > Math.SQRT1_2 - 1e-3; });
    if (wall) {
      const r = pics[p.walls![wall]!]!, [X, Y, Z] = box!, x = (bx - X![0]) / X![1], y = 1 - (by - Y![0]) / Y![1], z = (before[i * 3 + 2]! - Z![0]) / Z![1];
      const [u, v] = wall === 'l' ? [z, y] : wall === 'r' ? [1 - z, y] : wall === 't' ? [x, z] : wall === 'f' ? [x, 1 - z] : [1 - x, y];
      const [a, b] = lay(r, r[4] + u * r[6], r[5] + v * r[7]);
      spot.set([a, b, a, b], i * 4);
      cover[i * 4 + 3] = 2;
      continue;
    }
    // A bottle with flat sides shows the same from there: its glass and what is in it, without the lettering.
    if (deep && Math.abs(look.x) > 0.72) {
      const [c, a] = made.mid!(by), d = deep(by), uv = lay(clean!, c + ((before[i * 3 + 2]! - (p.z ?? 0)) / (a * d)) * a * -Math.sign(look.x), H - by);
      spot.set([...uv, ...uv], i * 4);
      cover[i * 4 + 3] = 2;
      continue;
    }
    q.set(p.own ? bx : at.getX(i), p.own ? by : at.getY(i), 0);
    if (lens && !p.own) {
      const near = lens[3] / (lens[3] + lens[2] - at.getZ(i));
      q.set(lens[0] + (q.x - lens[0]) * near, H - lens[1] + (q.y - H + lens[1]) * near, 0);
    }
    spot.set([...lay(pic, q.x, H - q.y), ...lay(clean!, q.x, H - q.y)], i * 4);
    if (made.mid) {
      const [c, a] = made.mid(by);
      span.set([lay(clean!, c, 0)[0], (a / clean![6]) * (clean![2] / W)], i * 2);
    }
  }
  g.setAttribute('spot', new T.BufferAttribute(spot, 4));
  g.setAttribute('span', new T.BufferAttribute(span, 2));
  g.setAttribute('cover', new T.BufferAttribute(cover, 4));
  g.setAttribute('axis', new T.BufferAttribute(axis, 3));
  const turned = !!p.rows && !p.section && !p.still && !p.rows.some((r) => r[4] || (r[3] ?? 1) !== 1) && (!p.pose || !!p.own);
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    vertexShader: vertex, fragmentShader: fragment, ...(p.clear ? { transparent: true, depthWrite: false } : {}),
    uniforms: {
      skin: { value: film }, side: { value: new T.Color(p.side ?? '#888888') }, rear: { value: new T.Color(p.back ?? p.side ?? '#888888') },
      gloss: { value: p.gloss ?? 0.05 }, clear: { value: p.clear ?? 0 }, pictured: { value: !!pic }, cleaned: { value: !!p.clean }, turned: { value: turned }, sided: { value: !!p.side || !!p.back },
    },
  }));
  mesh.name = p.n ?? 'part';
  if (p.clear) mesh.renderOrder = 2;
  return mesh;
}

/** Its picture first: building is one step. */
export async function makeupItem(item: MakeupItem): Promise<(host: StageHost) => Item> {
  if (item.skin.file !== item.id + '.skin.webp') throw Error('Unexpected skin name');
  const image = new Image();
  image.src = new URL(item.skin.file, new URL(`/three-items/${item.id}.json`, location.href)).href;
  await image.decode();
  return () => {
    const film = new T.Texture(image), group = new T.Group(), all = new T.Group(), { parts, view, tall } = item.parted;
    film.colorSpace = T.SRGBColorSpace;
    film.anisotropy = 8;
    film.needsUpdate = true;
    for (const p of parts) all.add(build(p, item, film));
    const box = new T.Box3().setFromObject(all, true), s = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
    const k = Math.min((tall ?? 1.4) / s.y, 1.3 / s.x);
    all.scale.setScalar(k);
    all.position.set(-mid.x * k, -box.min.y * k, -mid.z * k);
    group.add(all);
    return {
      name: 'makeup', group, frame: { width: s.x * k, height: s.y * k }, view: { yaw: view?.[0] ?? 0, pitch: view?.[1] ?? 0 },
      step() {}, sync() {}, busy: () => false, grab: () => null, nudge() {}, hint: () => '', actions: () => [], act() {}, state: () => ({}),
      dispose() { film.dispose(); disposeObject(group); },
    };
  };
}
