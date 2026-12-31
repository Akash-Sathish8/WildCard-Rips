/** OWNER: art. Ornaments built from parts: bows, ribbons, petals, charms, legs, rings, fuzz. Each piece is
 * its own small shape with its own plain material; no photo print on them.
 * JSON: "ornaments": [Piece], and "drop": ["cap","collar",...] to take generator meshes away.
 * Coordinates are fitted units: x from the middle, y 0 (foot) to 4000 (top), z towards the viewer. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ThreeItem } from '../../../../scripts/three-fit/schema';
import { grainedLeather } from '../materials';
import type { Item, StageHost } from '../stage';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { creased } from '../crease';
import { FEW, thin } from './thin';
import { loopsOf, spanAt } from './shape';
import { picturesOf, plateOf, printed } from './leaves';

type V = [number, number, number];
interface Base { color: string; rough?: number; metal?: number; clear?: number; on?: 'cap'; glow?: number;
  /** 0..1: how much of the catalog photo (item.shot) this piece wears where it faces the front. `rear` shows the same picture behind: openwork, never lettering. */
  photo?: number; rear?: boolean; fade?: [number, number] }
export type Piece = Base & (
  | { type: 'ribbon'; path: V[]; width: number; thick?: number; face?: V; closed?: boolean }
  | { type: 'tube'; path: V[]; r: number; end?: number; closed?: boolean }
  /** A twisted cord in one piece: `lobes` strands (0: a plain round bead or moulding) making `turns` along the path. under: colour of what looks down. */
  | { type: 'cord'; path: V[]; r: number; lobes?: number; turns?: number; closed?: boolean; steps?: number; sides?: number; under?: string; /** Colour in the furrows between the strands. */ crease?: string }
  | { type: 'ball'; at: V; r: number; size?: V; fuzz?: number; turn?: V }
  | { type: 'ring'; at: V; r: number; tube: number; turn?: V }
  | { type: 'petals'; at: V; count: number; length: number; width: number; cup?: number; turn?: V; start?: number }
  | { type: 'lathe'; at: V; rows: [r: number, y: number][]; squash?: number; ribs?: number; turn?: V; sides?: number }
  | { type: 'box'; at: V; size: V; turn?: V; corner?: number }
  /** A bar with rounded corners seen from above and softened edges. */
  | { type: 'bar'; at: V; size: V; corner: number; bevel: number; turn?: V }
  /** Balls in a row: a bead chain. */
  | { type: 'beads'; path: V[]; r: number; count: number }
  /** A full, rounded body from its own outline: round in section wherever it is slim. loops: flat [x,y,...], the first the outside, then holes.
   * lie: points the middle surface passes through. tilt: it leans, dx and dy units of depth per unit from (x, y). deep: 1 = round. most: greatest half depth. */
  | { type: 'puff'; loops: number[][]; z?: number; lie?: V[]; tilt?: [x: number, y: number, dx: number, dy: number]; deep?: number; most?: number; fine?: number; turn?: V }
  /** A sheet of some thickness cut to an outline, with holes. bow: how it bends back towards its sides. */
  | { type: 'gem'; points: V[] }
  | { type: 'plate'; loops: number[][]; z?: number; depth: number; bevel?: number; bow?: number; turn?: V }
  /** A closed body along x (a glass bow): rows [x, foot, top, half depth]. folds: furrows running right round, deepest at the end `pinch` names (-1: its right end, 1: its left, 0: even); sink: how deep, as a share. */
  | { type: 'loft'; rows: [x: number, foot: number, top: number, half: number][]; folds?: number; sink?: number; pinch?: number }
  | { type: 'star'; at: V; r: number; inner?: number; points?: number; depth: number; turn?: V }
  /** Openwork: a flat piece cut to a traced outline with its holes, the photo's metal on both faces. */
  | { type: 'plate'; path: string; z: number; deep: number; round?: number; /** A bow: each half swells away from the middle and comes back at its end. */ loop?: { at: number; start: number; left: number; right: number; out: number }; /** Rounded like a cord or tassel, this thick at most. */ puff?: number; /** Set in clear glass: seen whole through whatever else stands in there. */ over?: boolean }
  /** The photo's own print on a flat face, front only: a patch of the item's skin. */
  | { type: 'decal'; at: V; size: [w: number, h: number]; ink?: string }
);
/** The photo for `photo` pieces: <id>-parts.skin.webp, box as in skin. */
interface Print { file: string; box: [number, number, number, number] }
export type Ornamented = ThreeItem & { ornaments?: Piece[]; drop?: string[]; shot?: Print;
  /** A wallet photographed open (wallet.camera): its leather wears the photo where it faced the camera, and keeps it as it folds.
   * flare: the lens saw the near edge of the front leaf a little taller, by this share.
   * The front leaf takes <id>.skin.webp, the rest `shot`; both frame the whole photo. */
  wear?: { color: string; fade?: [number, number]; flare?: number } };
type Make = (host: StageHost) => Item;

export async function withOrnaments(item: Ornamented, make: Make | null): Promise<Make | null> {
  if (!make || (!item.ornaments && !item.drop)) return make;
  let print: HTMLImageElement | undefined;
  const pieces = (item as { pieces?: string }).pieces;
  const cut = pieces ? (await picturesOf(pieces))[0] : undefined;
  if ((item as { skin?: { file: string; box: number[] } }).skin && (item.wear || item.ornaments?.some((p) => p.type === 'decal'))) {
    const url = new URL((item as unknown as { skin: { file: string } }).skin.file, new URL('/three-items/', location.href));
    if (url.origin !== location.origin) throw new Error('Invalid item skin');
    print = new Image();
    print.src = url.href;
    await print.decode();
  }
  let photo: HTMLImageElement | undefined;
  if (item.shot) {
    if (item.shot.file !== item.id + '-parts.skin.webp') throw new Error('Invalid item print');
    photo = new Image();
    photo.src = new URL(item.shot.file, new URL('/three-items/', location.href)).href;
    await photo.decode();
  }
  return (host) => {
    const model = make(host);
    if (item.wear && print && photo) wear(model, item.wear, print, photo);
    put(model, item, print, photo, cut);
    return model;
  };
}

/** Baked once in the pose of the photo, so the picture stays on the leather while it bends and turns. */
function wear(model: Item, spec: NonNullable<Ornamented['wear']>, front: HTMLImageElement, rest: HTMLImageElement): void {
  model.sync();
  const root = model.group;
  root.updateWorldMatrix(true, true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => void (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.name !== 'letters' && meshes.push(o)));
  // As strong as in the photo while it stands as photographed, gone when the leaves lie together or flat: they are equally tall.
  const cover = root.getObjectByName('cover');
  if (spec.flare && cover) {
    const leaf = meshes.filter((m) => m.parent === cover).map((m) => m.geometry.attributes.position as THREE.BufferAttribute);
    const own = leaf.map((at) => Float32Array.from(at.array));
    const wide = Math.max(...own.flatMap((p) => [p.filter((_, i) => i % 3 === 0).reduce((q, x) => Math.max(q, x), 0)]));
    const rest = cover.rotation.y;
    let now = NaN;
    const bend = () => {
      const away = Math.abs(Math.atan2(Math.sin(cover.rotation.y - rest), Math.cos(cover.rotation.y - rest)));
      const share = spec.flare! * Math.max(0, 1 - away / 0.9);
      if (share === now) return;
      now = share;
      leaf.forEach((at, q) => {
        for (let i = 0; i < at.count; i++) at.setY(i, own[q]![i * 3 + 1]! * (1 + (share * Math.max(0, own[q]![i * 3]!)) / wide));
        at.needsUpdate = true;
      });
    };
    bend();
    const sync = model.sync.bind(model);
    model.sync = () => {
      sync();
      bend();
    };
  }
  const box = new THREE.Box3();
  for (const m of meshes) box.expandByObject(m, true);
  const size = box.getSize(new THREE.Vector3());
  const [a, b] = spec.fade ?? [0.05, 0.3];
  const made: (THREE.Texture | THREE.Material)[] = [];
  // The lining of the fold is seen from within: its faces turn that way.
  const bends = meshes.filter((m) => (m.geometry.attributes.position as THREE.BufferAttribute).usage === THREE.DynamicDrawUsage);
  if (bends[1]?.geometry.index) bends[1].geometry.index.array.reverse();
  // The outer skin of a leaf is one sheet: closed from within too, both faces, where a slit along its rim shows it.
  for (const m of meshes) {
    const index = m.geometry.index;
    if (!index || bends.includes(m)) continue;
    const own = Array.from(index.array);
    m.geometry.setIndex([...own, ...own.slice().reverse()]);
  }
  const leather = [front, rest].map((image) => {
    const map = Object.assign(new THREE.Texture(image), { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: 4, needsUpdate: true });
    const m = grainedLeather(new THREE.Color(spec.color).getHex(), 0.6);
    Object.assign(m, { side: THREE.DoubleSide, specularIntensity: 0.08, envMapIntensity: 0.12, sheen: 0, clearcoat: 0 });
    m.normalScale.multiplyScalar(0.5);
    m.onBeforeCompile = (s) => {
      s.uniforms.worn = { value: map };
      s.vertexShader = 'attribute vec3 wornAt; varying vec3 vWorn;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorn = wornAt;');
      s.fragmentShader = 'uniform sampler2D worn; varying vec3 vWorn;\n' + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 wornPigment = texture2D(worn, clamp(vWorn.xy, 0.002, 0.998)).rgb + 0.0006;
          float wearing = smoothstep(${a.toFixed(3)}, ${b.toFixed(3)}, vWorn.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, wornPigment * 0.12, wearing);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(diffuseColor.rgb * 0.5, wornPigment * 0.84, wearing);');
    };
    m.customProgramCacheKey = () => `worn ${a} ${b}`;
    made.push(map, m);
    return m;
  });
  const p = new THREE.Vector3(), n = new THREE.Vector3(), turn = new THREE.Matrix3();
  for (const m of meshes) {
    const at = m.geometry.attributes.position!, normal = m.geometry.attributes.normal!, out = new Float32Array(at.count * 3);
    turn.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld);
      n.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      out.set([(p.x - box.min.x) / size.x, (box.max.y - p.y) / size.y, n.z], i * 3);
    }
    m.geometry.setAttribute('wornAt', new THREE.BufferAttribute(out, 3));
    let covers = !m.parent || (m.geometry.attributes.position as THREE.BufferAttribute).usage === THREE.DynamicDrawUsage;
    m.traverseAncestors((o) => void (covers ||= o.name === 'cover'));
    m.material = leather[covers ? 0 : 1]!;
  }
  // It stands on its lowest corner, framed as it was photographed.
  root.position.x -= (box.min.x + box.max.x) / 2;
  root.position.y -= box.min.y;
  root.position.z -= (box.min.z + box.max.z) / 2;
  Object.assign(model.frame, { width: size.x + 0.12, height: size.y });
  const dispose = model.dispose?.bind(model);
  model.dispose = () => {
    for (const x of made) x.dispose();
    dispose?.();
  };
}

const vec = (p: V) => new THREE.Vector3(...p);
const curveOf = (path: V[], closed = false) => new THREE.CatmullRomCurve3(path.map(vec), closed, 'centripetal');

/** A flat band of some thickness bent along a path; `face` is the way its broad side looks. */
function ribbon(p: Extract<Piece, { type: 'ribbon' }>): THREE.BufferGeometry {
  const curve = curveOf(p.path, p.closed), n = 48;
  const face = vec(p.face ?? [0, 0, 1]).normalize();
  const w = p.width / 2, t = (p.thick ?? p.width * 0.08) / 2;
  const at: number[] = [], index: number[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, c = curve.getPointAt(u), along = curve.getTangentAt(u);
    const side = new THREE.Vector3().crossVectors(face, along).normalize();
    const up = new THREE.Vector3().crossVectors(along, side).normalize();
    for (const [a, b] of [[-w, t], [w, t], [w, t], [w, -t], [w, -t], [-w, -t], [-w, -t], [-w, t]] as const) at.push(...c.clone().addScaledVector(side, a).addScaledVector(up, b).toArray());
  }
  for (let i = 0; i < n; i++)
    for (let f = 0; f < 8; f += 2) {
      const a = i * 8 + f, b = a + 1, c = a + 8, d = c + 1;
      index.push(a, b, d, a, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function tube(p: Extract<Piece, { type: 'tube' }>): THREE.BufferGeometry {
  const curve = curveOf(p.path, p.closed), n = 40, m = 14;
  const g = new THREE.TubeGeometry(curve, n, p.r, m, p.closed);
  const at = g.attributes.position as THREE.BufferAttribute, end = p.end ?? p.r;
  const v = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const c = curve.getPointAt(i / n), k = 1 + (end / p.r - 1) * (i / n);
    for (let j = 0; j <= m; j++) {
      const q = i * (m + 1) + j;
      v.fromBufferAttribute(at, q).sub(c).multiplyScalar(k).add(c);
      at.setXYZ(q, v.x, v.y, v.z);
    }
  }
  if (p.closed) return g;
  const caps = [[curve.getPointAt(0), p.r], [curve.getPointAt(1), end]] as const;
  return join([g, ...caps.map(([c, r]) => new THREE.SphereGeometry(r, m, 10).translate(c.x, c.y, c.z))]);
}

function cord(p: Extract<Piece, { type: 'cord' }>): THREE.BufferGeometry {
  const curve = curveOf(p.path, p.closed), lobes = p.lobes ?? 0, turns = p.turns ?? 0;
  const n = p.steps ?? 96, m = p.sides ?? (lobes ? 24 : 10), frames = curve.computeFrenetFrames(n, p.closed);
  const b = lobes ? p.r * 0.46 : 0, a = p.r - b;
  const own = new THREE.Color(p.color), deep = new THREE.Color(p.crease ?? p.color);
  const furrow = p.crease ? [deep.r / own.r, deep.g / own.g, deep.b / own.b] : [0.6, 0.6, 0.6];
  const at: number[] = [], tint: number[] = [], index: number[] = [];
  for (let i = 0; i <= n; i++) {
    const c = curve.getPointAt(i / n);
    for (let j = 0; j < m; j++) {
      const t = (j / m) * Math.PI * 2;
      let r = a;
      for (let q = 0; q < lobes; q++) {
        const f = t - ((turns * i) / n + q / lobes) * Math.PI * 2, s = a * a - (b * Math.sin(f)) ** 2;
        if (s > 0) r = Math.max(r * (q ? 1 : 0), b * Math.cos(f) + Math.sqrt(s));
      }
      const v = new THREE.Vector3().addScaledVector(frames.normals[i]!, Math.cos(t) * r).addScaledVector(frames.binormals[i]!, Math.sin(t) * r).add(c);
      at.push(v.x, v.y, v.z);
      const w = lobes ? THREE.MathUtils.smoothstep(r / p.r, 0.72, 0.95) : 1;
      tint.push(...furrow.map((x) => x + (1 - x) * w));
      if (i < n) { const k = i * m + j, l = i * m + ((j + 1) % m); index.push(k, l, k + m, l, l + m, k + m); }
    }
  }
  if (!p.closed) for (const i of [0, n]) {
    const c = curve.getPointAt(i / n), k = at.length / 3;
    at.push(c.x, c.y, c.z);
    tint.push(1, 1, 1);
    for (let j = 0; j < m; j++) { const x = i * m + j, y = i * m + ((j + 1) % m); index.push(...(i ? [k, x, y] : [k, y, x])); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  if (p.under) {
    const low = new THREE.Color(p.under), up = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < up.count; i++) { const w = THREE.MathUtils.smoothstep(-up.getY(i), 0.05, 0.8); [low.r / own.r, low.g / own.g, low.b / own.b].forEach((x, q) => { tint[i * 3 + q] = 1 + (x - 1) * w; }); }
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  return g;
}

function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const at: number[] = [], normal: number[] = [], index: number[] = [];
  for (const g of parts) {
    const from = at.length / 3;
    at.push(...(g.attributes.position!.array as Float32Array));
    normal.push(...(g.attributes.normal!.array as Float32Array));
    index.push(...Array.from(g.index!.array, (i) => i + from));
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  out.setIndex(index);
  return out;
}

function ball(p: Extract<Piece, { type: 'ball' }>, many: boolean): THREE.BufferGeometry {
  // One of many: round to within a quarter of a phone pixel, and no finer.
  const n = many ? THREE.MathUtils.clamp(Math.ceil(Math.PI / Math.acos(1 - 1 / Math.max(2, p.r * Math.max(...(p.size ?? [1]))))), 12, 28) : 28;
  const g = new THREE.SphereGeometry(p.r, p.fuzz ? 64 : n, p.fuzz ? 48 : Math.round(n / 1.4));
  const at = g.attributes.position as THREE.BufferAttribute;
  const noise = (i: number) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); };
  if (p.fuzz) for (let i = 0; i < at.count; i++) { const k = 1 + p.fuzz * (noise(i) - 0.5); at.setXYZ(i, at.getX(i) * k, at.getY(i) * k, at.getZ(i) * k); }
  if (p.fuzz) g.computeVertexNormals();
  if (p.size) g.scale(...p.size);
  if (p.turn) g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.turn.map(THREE.MathUtils.degToRad) as V))));
  return g.translate(...p.at);
}

/** Cupped leaves round a middle, facing +z before `turn`. */
function petals(p: Extract<Piece, { type: 'petals' }>, many = false): THREE.BufferGeometry {
  const leaf = () => {
    const g = new THREE.SphereGeometry(1, many ? 12 : 16, many ? 9 : 12).scale(p.width / 2, p.length / 2, p.width * 0.1).translate(0, p.length / 2, 0);
    const at = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) at.setZ(i, at.getZ(i) + (p.cup ?? 0.2) * p.length * (at.getY(i) / p.length) ** 2 + (at.getX(i) / p.width) ** 2 * p.width * 0.35);
    g.computeVertexNormals();
    return g;
  };
  return join(Array.from({ length: p.count }, (_, i) => leaf().rotateZ(((p.start ?? 0) + i / p.count) * Math.PI * 2)));
}

const pairs = (loop: number[]) => Array.from({ length: loop.length / 2 }, (_, i) => [loop[i * 2]!, loop[i * 2 + 1]!] as [number, number]);
const boxOf = (loops: number[][]) => {
  const at = pairs(loops[0]!), xs = at.map((q) => q[0]), ys = at.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
};
const within = (loops: [number, number][][], x: number, y: number) => {
  let odd = false;
  for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
    const [a, b] = l[i]!, [c, d] = l[j]!;
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) odd = !odd;
  }
  return odd;
};

/** One of many: no finer than this, fitted units (two phone pixels). */
const STEP = 14;

/** The half depth h solves lap(h*h) = -2 with h = 0 on the outline: a limb comes out round. */
function puff(p: Extract<Piece, { type: 'puff' }>, few: number, many = false): THREE.BufferGeometry {
  const loops = p.loops.map(pairs), [x0, y0, x1, y1] = boxOf(p.loops);
  const s = Math.max(Math.max(x1 - x0, y1 - y0) / (p.fine ?? 80), many ? STEP : 0), W = Math.ceil((x1 - x0) / s) + 3, H = Math.ceil((y1 - y0) / s) + 3;
  const X = (i: number) => x0 + (i - 1) * s, Y = (j: number) => y0 + (j - 1) * s;
  const inside = new Uint8Array(W * H), u = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) inside[j * W + i] = +within(loops, X(i), Y(j));
  // Where the outline cuts a step between two nodes, so the rim comes out even.
  const cuts: number[] = [], cutAt = new Int32Array(W * H).fill(-1);
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const q = j * W + i;
    if (!inside[q] || inside[q - 1]! + inside[q + 1]! + inside[q - W]! + inside[q + W]! === 4) continue;
    cutAt[q] = cuts.length;
    cuts.push(...[[-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => {
      if (inside[q + a! + b! * W]) return 0;
      let [lo, hi] = [0, 1];
      for (let t = 0; t < 6; t++) { const m = (lo + hi) / 2; if (within(loops, X(i + a! * m), Y(j + b! * m))) lo = m; else hi = m; }
      return Math.max(0.12, (lo + hi) / 2);
    }));
  }
  for (let n = 0; n < 260; n++) for (let j = 1; j < H - 1; j++) for (let i = 1 + ((j + n) % 2); i < W - 1; i += 2) {
    const q = j * W + i;
    const cut = cutAt[q]!;
    if (cut >= 0) {
      let sum = 2 * s * s, all = 4;
      for (let c = 0; c < 4; c++) { const w = cuts[cut + c]!; if (w) all += (1 - w) / w; else sum += u[c === 0 ? q - 1 : c === 1 ? q + 1 : c === 2 ? q - W : q + W]!; }
      u[q] = sum / all;
    } else if (inside[q]) u[q] = u[q]! + 1.86 * ((u[q - 1]! + u[q + 1]! + u[q - W]! + u[q + W]! + 2 * s * s) / 4 - u[q]!);
  }
  const lie = p.lie, [tx, ty, dx, dy] = p.tilt ?? [0, 0, 0, 0];
  const middle = (x: number, y: number) => {
    const base = (p.z ?? 0) + dx * (x - tx) + dy * (y - ty);
    if (!lie) return base;
    let sum = 0, all = 0;
    for (const [a, b, c] of lie) { const w = 1 / ((x - a) ** 2 + (y - b) ** 2 + s * s) ** 1.5; sum += w * c; all += w; }
    return base + sum / all;
  };
  // Nodes just outside are drawn in to the outline.
  const near = (x: number, y: number) => {
    let best = Infinity, bx = x, by = y;
    for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
      const [a, b] = l[i]!, [c, d] = l[j]!, e = c - a, f = d - b;
      const t = THREE.MathUtils.clamp(((x - a) * e + (y - b) * f) / (e * e + f * f || 1), 0, 1), qx = a + t * e, qy = b + t * f, g = (x - qx) ** 2 + (y - qy) ** 2;
      if (g < best) [best, bx, by] = [g, qx, qy];
    }
    return [bx, by] as const;
  };
  const at: number[] = [], index: number[] = [], front = new Int32Array(W * H).fill(-1), back = new Int32Array(W * H).fill(-1);
  const node = (q: number) => {
    if (front[q]! >= 0) return;
    const i = q % W, j = (q - i) / W;
    if (inside[q]) {
      const x = X(i), y = Y(j), m = middle(x, y);
      let h = Math.sqrt(Math.max(0, u[q]!)) * (p.deep ?? 1);
      if (p.most) h = p.most * Math.tanh(h / p.most);
      front[q] = at.length / 3; at.push(x, y, m + h);
      back[q] = at.length / 3; at.push(x, y, m - h);
    } else {
      const [x, y] = near(X(i), Y(j));
      front[q] = back[q] = at.length / 3; at.push(x, y, middle(x, y));
    }
  };
  const face = (a: number, b: number, c: number) => {
    const n = inside[a]! + inside[b]! + inside[c]!;
    if (!n) return;
    for (const q of [a, b, c]) node(q);
    index.push(front[a]!, front[b]!, front[c]!, back[a]!, back[c]!, back[b]!);
  };
  const cells = new Int32Array(W * H * 2);
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    cells[a * 2] = index.length;
    if ((i + j) % 2) { face(a, b, d); face(a, d, c); } else { face(a, b, c); face(b, d, c); }
    cells[a * 2 + 1] = index.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return thin(g, { across: W, down: H, sheets: [{ at: front }, { at: back, flip: true }], cells }, 1, few);
}

function plate(p: Extract<Piece, { loops: number[][]; depth: number }>): THREE.BufferGeometry {
  const path = (l: number[]) => pairs(l).map(([x, y]) => new THREE.Vector2(x, y));
  const shape = new THREE.Shape(path(p.loops[0]!));
  shape.holes = p.loops.slice(1).map((l) => new THREE.Path(path(l)));
  const e = p.bevel ?? 0;
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1, p.depth - 2 * e), bevelEnabled: e > 0, bevelThickness: e, bevelSize: e, bevelOffset: -e, bevelSegments: 3, curveSegments: 1 });
  g.translate(0, 0, (p.z ?? 0) - p.depth / 2 + e);
  if (p.bow) {
    const at = g.attributes.position as THREE.BufferAttribute, [x0, , x1] = boxOf(p.loops);
    for (let i = 0; i < at.count; i++) at.setZ(i, at.getZ(i) - p.bow * ((at.getX(i) - (x0 + x1) / 2) / ((x1 - x0) / 2)) ** 2);
    g.computeVertexNormals();
  }
  return g;
}

/** Rings round x through the rows, a flat fan at both ends. Furrows leave the outline seen from the front as it is. */
function loft(p: Extract<Piece, { type: 'loft' }>): THREE.BufferGeometry {
  const n = p.rows.length, m = 96, at: number[] = [], index: number[] = [];
  p.rows.forEach(([x, foot, top, half], i) => {
    const mid = (foot + top) / 2, tall = (top - foot) / 2, u = i / (n - 1);
    const deep = (p.sink ?? 0) * (p.pinch ? (p.pinch < 0 ? u : 1 - u) ** 1.2 : Math.sin(Math.PI * u) ** 0.5);
    for (let j = 0; j < m; j++) {
      const a = (j / m) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 0.8;
      const k = 1 - deep * (0.5 + 0.5 * Math.cos(a * (p.folds ?? 0) + Math.sin(a * 2 + i * 0.12) * 0.6)) * Math.min(1, Math.abs(c) * 2.5);
      at.push(x, mid + Math.sign(s) * Math.abs(s) ** e * tall * (Math.abs(c) < 0.05 ? 1 : k), Math.sign(c) * Math.abs(c) ** e * half * k);
    }
  });
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) {
    const a = i * m + j, b = i * m + ((j + 1) % m), c = a + m, d = b + m;
    index.push(a, d, b, a, c, d);
  }
  for (const i of [0, n - 1]) {
    const [x, foot, top] = p.rows[i]!, q = at.length / 3, o = q + 1;
    at.push(x, (foot + top) / 2, 0);
    for (let j = 0; j < m; j++) at.push(...at.slice((i * m + j) * 3, (i * m + j) * 3 + 3));
    for (let j = 0; j < m; j++) index.push(...(i ? [q, o + ((j + 1) % m), o + j] : [q, o + j, o + ((j + 1) % m)]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Wears the photo in front, its own plain colour elsewhere, with the shading of skin.ts. */
function pictured(m: THREE.MeshPhysicalMaterial, map: THREE.Texture, box: number[], p: Piece, scale: number, pose: THREE.Matrix4) {
  const [a, b] = p.fade ?? [0.12, 0.5];
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { shot: { value: map }, shotBox: { value: new THREE.Vector4(...box).multiplyScalar(scale) }, shotPose: { value: pose }, shotTurn: { value: new THREE.Matrix3().getNormalMatrix(pose) } });
    s.vertexShader = 'uniform mat4 shotPose; uniform mat3 shotTurn; uniform vec4 shotBox; varying vec3 vShot;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec2 sq = ((shotPose * vec4(position, 1.0)).xy - shotBox.xy) / shotBox.zw;
      vShot = vec3(sq.x, 1.0 - sq.y, normalize(shotTurn * normal).z);`);
    s.fragmentShader = 'uniform sampler2D shot; varying vec3 vShot;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 seenShot = texture2D(shot, vShot.xy);
        float worn = ${(p.photo ?? 0).toFixed(2)} * seenShot.a * smoothstep(${a.toFixed(3)}, ${b.toFixed(3)}, ${p.rear ? 'abs(vShot.z)' : 'vShot.z'});
        vec3 shotPigment = seenShot.rgb * (1.0 - 0.07 * smoothstep(vec3(0.68), vec3(1.0), seenShot.rgb)) + 0.0006;
        diffuseColor.rgb = mix(diffuseColor.rgb, shotPigment * 0.22, worn);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - worn;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, shotPigment * 0.84, worn);');
  };
  m.customProgramCacheKey = () => `pictured ${a} ${b} ${p.photo} ${!!p.rear}`;
}

/** Cloth and cord are not boards: the cut piece is divided finely and pushed out to its real depth. */
function swell(p: Extract<Piece, { path: string; deep: number }>, flat: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!p.loop && !p.puff) return flat;
  flat.clearGroups();
  const raw = new TessellateModifier(p.puff ? 45 : 90, 7).modify(flat);
  const g = creased(raw, 0.1);
  if (g !== raw) raw.dispose();
  const at = g.attributes.position as THREE.BufferAttribute, loops = loopsOf(p.path), mid = p.z - p.deep / 2;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i);
    if (p.loop) {
      const { at: c, start, left, right, out } = p.loop;
      const t = THREE.MathUtils.clamp((Math.abs(x - c) - start) / (Math.abs((x < c ? left : right) - c) - start), 0, 1);
      at.setZ(i, z + out * Math.sin(Math.PI * t) ** 0.8 * (1 + 0.12 * Math.sin(y / 70)));
    } else {
      const [l, r] = spanAt(loops, y) ?? [x, x], half = Math.max(1, (r - l) / 2), u = THREE.MathUtils.clamp((x - (l + r) / 2) / half, -1, 1);
      at.setZ(i, mid + (z - mid) * 0.2 + Math.sign(z - mid) * Math.min(half, p.puff!) * Math.sqrt(1 - u * u));
    }
  }
  const smooth = creased(g, 1.1);
  if (smooth !== g) g.dispose();
  flat.dispose();
  return smooth;
}

function geometryOf(p: Piece, few = FEW, many = false): THREE.BufferGeometry {
  if (p.type === 'gem') return new ConvexGeometry(p.points.map(vec));
  if (p.type === 'plate' && 'path' in p) return swell(p, plateOf(p.path, p.z, p.deep, p.round ?? 20, { left: 0, width: 1, flat: true }));
  if (p.type === 'ribbon') return ribbon(p);
  if (p.type === 'tube') return tube(p);
  if (p.type === 'cord') return cord(p);
  if (p.type === 'ball') return ball(p, many);
  if (p.type === 'beads') {
    const c = curveOf(p.path);
    return join(Array.from({ length: p.count }, (_, i) => { const q = c.getPointAt(i / (p.count - 1)); return new THREE.SphereGeometry(p.r, 10, 8).translate(q.x, q.y, q.z); }));
  }
  if (p.type === 'puff' || p.type === 'plate') {
    const g = p.type === 'puff' ? puff(p, few, many) : plate(p);
    if (!p.turn) return g;
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    return g.translate(-c.x, -c.y, -c.z).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.turn.map(THREE.MathUtils.degToRad) as V)))).translate(c.x, c.y, c.z);
  }
  if (p.type === 'loft') return loft(p);
  let g: THREE.BufferGeometry;
  if (p.type === 'decal') return new THREE.PlaneGeometry(...p.size).translate(...p.at);
  if (p.type === 'ring') g = new THREE.TorusGeometry(p.r, p.tube, 18, 64);
  else if (p.type === 'petals') g = petals(p, many);
  else if (p.type === 'bar') {
    const [w, h, d] = p.size, b = p.bevel, x = w / 2 - b, z = d / 2 - b, r = Math.min(p.corner, x, z), s = new THREE.Shape();
    s.moveTo(-x + r, -z).lineTo(x - r, -z).absarc(x - r, -z + r, r, -Math.PI / 2, 0, false).lineTo(x, z - r).absarc(x - r, z - r, r, 0, Math.PI / 2, false);
    s.lineTo(-x + r, z).absarc(-x + r, z - r, r, Math.PI / 2, Math.PI, false).lineTo(-x, -z + r).absarc(-x + r, -z + r, r, Math.PI, Math.PI * 1.5, false);
    const bar = new THREE.ExtrudeGeometry(s, { depth: h - 2 * b, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 12 }).translate(0, 0, b - h / 2).rotateX(-Math.PI / 2);
    g = creased(bar, 0.9);
    if (g !== bar) bar.dispose();
  } else if (p.type === 'box') g = p.corner ? new RoundedBoxGeometry(...p.size, 4, p.corner) : new THREE.BoxGeometry(...p.size);
  else if (p.type === 'star') {
    const n = p.points ?? 5;
    const outline = Array.from({ length: n * 2 }, (_, i) => new THREE.Vector2(0, i % 2 ? p.r * (p.inner ?? 0.5) : p.r).rotateAround(new THREE.Vector2(), (i * Math.PI) / n));
    g = new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth: p.depth, bevelThickness: p.depth * 0.3, bevelSize: p.r * 0.06, bevelSegments: 3 }).translate(0, 0, -p.depth / 2);
  }
  else {
    g = new THREE.LatheGeometry(p.rows.map(([r, y]) => new THREE.Vector2(r, y)), p.sides ?? 64, p.sides ? Math.PI / p.sides : 0);
    if (p.sides) { const flat = g.toNonIndexed(); g.dispose(); g = flat; g.computeVertexNormals(); }
    if (p.ribs) {
      const at = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < at.count; i++) { const k = 1 + 0.035 * Math.cos(Math.atan2(at.getX(i), at.getZ(i)) * p.ribs); at.setXYZ(i, at.getX(i) * k, at.getY(i), at.getZ(i) * k); }
      g.computeVertexNormals();
    }
    g.scale(1, 1, p.squash ?? 1);
  }
  if (p.turn) g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.turn.map(THREE.MathUtils.degToRad) as V))));
  return g.translate(...p.at);
}

/** Pale print on a pale face: only what is darker than the face around it, in one ink. */
function inked(image: HTMLImageElement, ink: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.width, image.height];
  const to = canvas.getContext('2d')!;
  to.drawImage(image, 0, 0);
  const px = to.getImageData(0, 0, image.width, image.height), d = px.data;
  const light = (i: number) => 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!;
  const lights: number[] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 200) lights.push(light(i));
  const face = lights.sort((a, b) => a - b)[lights.length >> 1] ?? 255;
  const colour = new THREE.Color(ink).convertLinearToSRGB();
  const alpha = Array.from({ length: d.length / 4 }, (_, i) => (d[i * 4 + 3]! > 200 ? Math.min(1, Math.max(0, (face - light(i * 4) - 2) / 9)) : 0));
  alpha.forEach((a, i) => d.set([colour.r * 255, colour.g * 255, colour.b * 255, a * 255], i * 4));
  to.putImageData(px, 0, 0);
  return canvas;
}

function put(model: Item, item: Ornamented, print?: HTMLImageElement, photo?: HTMLImageElement, cut?: THREE.Texture): void {
  model.sync();
  const root = model.group;
  root.updateWorldMatrix(true, true);
  const gone: THREE.Object3D[] = [];
  let cap: THREE.Object3D | undefined;
  root.traverse((o) => {
    if (o.name === 'cap') cap = o;
    if (o instanceof THREE.Mesh && (item.drop?.includes(o.name) || item.drop?.includes('*'))) gone.push(o);
  });
  const lid = cap?.parent && cap.parent !== root ? cap.parent : root;
  const scale = model.frame.height / 4000;
  const made: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  const shot = photo && new THREE.Texture(photo);
  if (shot) made.push(Object.assign(shot, { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: 4, needsUpdate: true }));
  const puffs = item.ornaments?.filter((p) => p.type === 'puff').length || 1;
  const many = (item.ornaments?.filter((p) => p.type === 'ball' || p.type === 'puff' || p.type === 'petals').length ?? 0) > 20;
  const meshes = (item.ornaments ?? []).map((p) => {
    const g = geometryOf(p, FEW / puffs, many).scale(scale, scale, scale);
    const m = new THREE.MeshPhysicalMaterial({ color: p.color, roughness: p.rough ?? 0.45, metalness: p.metal ?? 0, side: THREE.DoubleSide, envMapIntensity: p.metal ? 1 : 0.6, emissive: p.color, emissiveIntensity: p.glow ?? (p.metal ? 0.05 : 0.28) });
    if (p.type === 'cord') m.vertexColors = true;
    // A matte thing keeps its own colour: less of it left to the studio light.
    if (p.glow !== undefined) m.color.multiplyScalar(1 - p.glow);
    if (p.clear !== undefined) Object.assign(m, { transparent: true, opacity: p.clear, depthWrite: false });
    made.push(g, m);
    if (p.type === 'decal' && print && (item as { skin?: { file: string; box: number[] } }).skin) {
      const map = new THREE.Texture(p.ink ? inked(print, p.ink) : print);
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
      const patch = (item as unknown as { skin: { box: number[] } }).skin.box, left = patch[0]!, width = patch[2]!;
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.at[0] + (uv.getX(i) - 0.5) * p.size[0] - left) / width, (p.at[1] + (uv.getY(i) - 0.5) * p.size[1]) / 4000);
      Object.assign(m, { map, emissiveMap: map, emissiveIntensity: 0.75, transparent: true, side: THREE.FrontSide });
      m.color.set(0x404040);
      m.emissive.set(0xffffff);
      made.push(map);
    }
    let worn: THREE.Material = m;
    if (p.type === 'plate' && 'path' in p && cut) {
      const box = (item as unknown as { skin: { box: number[] } }).skin.box;
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) - box[0]!) / box[2]!);
      g.clearGroups();
      worn = printed(cut, { metalness: p.metal ?? 0, roughness: p.rough ?? 0.5 });
      if (p.over) Object.assign(worn, { transparent: true, depthTest: false });
      made.push(cut, worn);
    }
    const mesh = new THREE.Mesh(g, worn);
    mesh.name = 'ornament';
    if (p.type === 'plate' && 'path' in p && p.over) mesh.renderOrder = 2;
    const to = p.on === 'cap' ? lid : root;
    // Authored in the item's own space, carried by the cap if it sits on it.
    const into = new THREE.Matrix4().multiplyMatrices(to.matrixWorld.clone().invert(), root.matrixWorld);
    g.applyMatrix4(into);
    if (p.photo && shot) pictured(m, shot, item.shot!.box, p, scale, into.clone().invert());
    return [mesh, to] as const;
  });
  for (const o of gone) o.removeFromParent();
  for (const [mesh, to] of meshes) to.add(mesh);
  const dispose = model.dispose?.bind(model);
  model.dispose = () => {
    for (const x of made) x.dispose();
    dispose?.();
  };
}
