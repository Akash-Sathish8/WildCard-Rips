/** OWNER: art. What a set's turned parts lack: brush hairs, a side brush, and a folding carton. Photo pixels, y down. */
import * as T from 'three';

/** Hairs in rings round an upright stem. */
export interface Brush {
  axis: number; z: number;
  /** Height and how far the hairs reach there, top to bottom. */
  rows: number[];
  core: number; rings: number; per: number; thick: number; color: string;
  /** Turns the rings make on their way down (a twisted wire), and how uneven the hairs are, 0 to 1. */
  twist?: number; uneven?: number;
  /** How far the hair ends droop, share of their length. */
  droop?: number;
  /** The twisted wire: radius and its two colours. */
  wire?: [number, string, string];
  /** The photo's own edge, row by row: how far the hairs reach to the left and to the right from this height down. */
  edge?: { top: number; step: number; left: number[]; right: number[] };
}
/** Hairs set in the side of a small plate, all one way. */
export interface Tuft { x: [number, number]; y: [number, number]; z: number; half: number; color: string; count: [number, number]; thick: number; lean?: number }
/** A carton: its size, the pictures of its faces in the skin, what else shows; its lid folds back. */
export interface Crate {
  at: [number, number, number]; size: [number, number, number];
  front: [number, number, number, number]; left: [number, number, number, number];
  color: string; inside: string; lid?: number;
}
interface Made { object: T.Object3D; lid?: (q: number) => void }

const chance = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const hairPaint = () => new T.ShaderMaterial({
  vertexShader: 'attribute vec3 tone; varying vec3 shade; varying vec3 seen; void main() { shade = tone; seen = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'varying vec3 shade; varying vec3 seen; void main() { vec3 n = normalize(seen); float gleam = pow(max(dot(n, normalize(vec3(-.45, .5, .75))), 0.), 6.); gl_FragColor = vec4(shade * (.72 + .38 * max(n.z, 0.)) + .09 * gleam, 1.);\n#include <colorspace_fragment>\n}',
});

/** Thin pointed prisms: foot, end, thickness; darker at the foot. */
function hairs(list: [T.Vector3, T.Vector3, number, number][], color: string) {
  const spot: number[] = [], out: number[] = [], tone: number[] = [], base = new T.Color(color);
  const along = new T.Vector3(), side = new T.Vector3(), up = new T.Vector3(), a = new T.Vector3(), n = new T.Vector3();
  for (const [foot, end, thick, light] of list) {
    along.subVectors(end, foot).normalize();
    side.crossVectors(along, Math.abs(along.y) > .9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0)).normalize();
    up.crossVectors(side, along);
    const rim = [0, 1, 2].map(i => { const q = i * 2.0944 + .5; return new T.Vector3().addScaledVector(side, Math.cos(q)).addScaledVector(up, Math.sin(q)); });
    for (let i = 0; i < 3; i++) {
      const p = rim[i]!, q = rim[(i + 1) % 3]!;
      n.addVectors(p, q).normalize();
      // Blunt ends: two faces to each side.
      const four = [a.copy(foot).addScaledVector(p, thick).clone(), a.copy(foot).addScaledVector(q, thick).clone(), a.copy(end).addScaledVector(q, thick * .55).clone(), a.copy(end).addScaledVector(p, thick * .55).clone()];
      const normal = new T.Vector3().subVectors(four[1]!, four[0]!).cross(new T.Vector3().subVectors(four[2]!, four[0]!));
      const order = normal.dot(n) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const j of order) { const v = four[j]!; spot.push(v.x, v.y, v.z); out.push(n.x, n.y, n.z); const s = light * (j < 2 ? .7 : 1); tone.push(base.r * s, base.g * s, base.b * s); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(spot, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(out, 3));
  g.setAttribute('tone', new T.Float32BufferAttribute(tone, 3));
  return new T.Mesh(g, hairPaint());
}

export function bristles(b: Brush, vw: number, vh: number, k: number): Made {
  const next = chance(7), list: [T.Vector3, T.Vector3, number, number][] = [];
  const n = b.rows.length / 2, top = b.rows[0]!, foot = b.rows[2 * n - 2]!, cx = (b.axis - vw / 2) * k, cz = b.z * k, uneven = b.uneven ?? .08;
  const reach = (y: number) => { let i = 0; while (i < n - 2 && b.rows[2 * i + 2]! < y) i++; const f = T.MathUtils.clamp((y - b.rows[2 * i]!) / Math.max(1e-6, b.rows[2 * i + 2]! - b.rows[2 * i]!), 0, 1); return b.rows[2 * i + 1]! + f * (b.rows[2 * i + 3]! - b.rows[2 * i + 1]!); };
  if (b.edge) {
    // Every row has hairs to each side, so the outline follows the photo; the rest fan out between them.
    const { top: y0, step, left, right } = b.edge;
    left.forEach((l, row) => {
      const r = right[row]!, h = (vh - y0 - (row + .5) * step) * k;
      for (let i = 0; i < b.per; i++) {
        const q = i < 4 ? (i % 2 ? 1 : -1) * (Math.PI / 2 + (i > 1 ? .12 : 0)) : 2 * Math.PI * next(), side = Math.sin(q), far = Math.abs(side) > .5 ? (side < 0 ? l : r) : (l + r) / 2;
        if (far <= b.core) continue;
        const dir = new T.Vector3(side, 0, Math.cos(q)), long = far * (i < 4 ? 1 : 1 - uneven * next());
        list.push([new T.Vector3(cx, h, cz).addScaledVector(dir, b.core * .8 * k), new T.Vector3(cx, h, cz).addScaledVector(dir, long * k), b.thick * k, .6 + .8 * next()]);
      }
    });
  }
  const total = b.edge ? 0 : b.rings * b.per, spin = b.twist ?? 0;
  for (let i = 0; i < total; i++) {
    const ring = Math.floor(i / b.per), part = (i % b.per) / b.per;
    // Twisted wire carries one long screw of hairs; moulded ones stand in level rings.
    const y = spin ? top + (foot - top) * (i + next() * .6) / total : top + (foot - top) * (ring + .5) / b.rings;
    const q = spin ? 2 * Math.PI * (spin * (i / total) + (i % 2) * .5 + (next() - .5) * .22) : 2 * Math.PI * (part + (ring % 2) * .5 / b.per);
    const r = Math.max(b.core * 1.05, reach(y) * (1 - uneven * next())), h = (vh - y) * k, drop = (b.droop ?? 0) * r * (spin ? (next() * 2 - .7) : 1);
    const dir = new T.Vector3(Math.sin(q), 0, Math.cos(q));
    list.push([new T.Vector3(cx, h, cz).addScaledVector(dir, b.core * .8 * k), new T.Vector3(cx, h - drop * k, cz).addScaledVector(dir, r * k), b.thick * k, .75 + .5 * next()]);
  }
  const group = new T.Group();
  group.add(hairs(list, b.color));
  if (b.wire) {
    const [r, one, two] = b.wire, long = (foot - top) * k, stem = new T.CylinderGeometry(r * k, r * k, long, 18, 110), p = stem.attributes.position!, colors = [new T.Color(one), new T.Color(two)], tone: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const c = colors[Math.sin(Math.atan2(p.getX(i), p.getZ(i)) * 2 + p.getY(i) / long * Math.PI * 2 * Math.abs(spin || 8)) > 0 ? 0 : 1]!;
      tone.push(c.r, c.g, c.b);
    }
    stem.setAttribute('tone', new T.Float32BufferAttribute(tone, 3));
    stem.translate(cx, (vh - (top + foot) / 2) * k, cz);
    group.add(new T.Mesh(stem, hairPaint()));
  }
  return { object: group };
}

export function tuft(b: Tuft, vw: number, vh: number, k: number): Made {
  const next = chance(11), list: [T.Vector3, T.Vector3, number, number][] = [], [rows, cols] = b.count;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const y = b.y[0] + (b.y[1] - b.y[0]) * (i + .5 + (next() - .5) * .6) / rows, z = b.z + b.half * ((j + .5) / cols * 2 - 1) + (next() - .5) * b.half / cols;
    const from = new T.Vector3((b.x[0] - vw / 2) * k, (vh - y) * k, z * k), to = new T.Vector3((b.x[1] - next() * 2.4 - vw / 2) * k, (vh - y - (b.lean ?? 0) + (next() - .5) * 2) * k, z * k);
    list.push([from, to, b.thick * k, .7 + .6 * next()]);
  }
  return { object: hairs(list, b.color) };
}

export function crate(b: Crate, vw: number, vh: number, k: number, film: T.Texture, sheet: [number, number]): Made {
  const [w, h, d] = b.size.map(v => v * k) as [number, number, number], group = new T.Group();
  const paint = (rect: number[] | null, color: string) => new T.ShaderMaterial({
    uniforms: { stock: { value: film }, rect: { value: rect ? new T.Vector4(rect[0]! / sheet[0], 1 - rect[3]! / sheet[1], (rect[2]! - rect[0]!) / sheet[0], (rect[3]! - rect[1]!) / sheet[1]) : new T.Vector4() }, flat_: { value: new T.Color(color) } },
    vertexShader: 'varying vec2 at; varying vec3 seen; void main() { at = uv; seen = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D stock; uniform vec4 rect; uniform vec3 flat_; varying vec2 at; varying vec3 seen;
void main() { vec3 n = normalize(seen); float light = .8 + .22 * max(dot(n, normalize(vec3(.1, .45, .85))), 0.);
  vec3 c = rect.z > 0. ? texture2D(stock, rect.xy + at * rect.zw).rgb : flat_ * light; gl_FragColor = vec4(c, 1.);
  #include <colorspace_fragment>
}` });
  const face = (wide: number, tall: number, m: T.Material, x: number, y: number, z: number, rx: number, ry: number) => {
    const f = new T.Mesh(new T.PlaneGeometry(wide, tall), m); f.position.set(x, y, z); f.rotation.set(rx, ry, 0); group.add(f); return f;
  };
  const board = paint(null, b.color), lining = paint(null, b.inside), H = Math.PI / 2, i = 5 * k;
  face(w, h, paint(b.front, b.color), 0, h / 2, d / 2, 0, 0);
  face(d, h, paint(b.left, b.color), -w / 2, h / 2, 0, 0, -H);
  face(d, h, board, w / 2, h / 2, 0, 0, H);
  face(w, h, board, 0, h / 2, -d / 2, 0, Math.PI);
  face(w, d, board, 0, 0, 0, H, 0);
  if (b.lid) {
    face(w, h, lining, 0, h / 2, d / 2 - i, 0, Math.PI);
    face(d, h, lining, -w / 2 + i, h / 2, 0, 0, H);
    face(d, h, lining, w / 2 - i, h / 2, 0, 0, -H);
    face(w, h, lining, 0, h / 2, -d / 2 + i, 0, 0);
    face(w, d, lining, 0, i, 0, -H, 0);
  }
  const hinge = new T.Group(), leaf = new T.Mesh(new T.BoxGeometry(w, i, d), board), tuck = new T.Mesh(new T.BoxGeometry(w - 4 * i, d * .22, i * .8), board);
  leaf.position.set(0, -i / 2, d / 2);
  tuck.position.set(0, -d * .11, d - 2 * i);
  hinge.position.set(0, h, -d / 2);
  hinge.add(leaf, tuck);
  group.add(hinge);
  group.position.set((b.at[0] - vw / 2) * k, (vh - b.at[1]) * k, b.at[2] * k);
  return { object: group, ...(b.lid ? { lid: (q: number) => void (hinge.rotation.x = -b.lid! * T.MathUtils.smoothstep(q, 0, .5)) } : {}) };
}
