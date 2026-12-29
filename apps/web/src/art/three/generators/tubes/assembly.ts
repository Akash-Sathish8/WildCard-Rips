/** OWNER: art. Sets, cartons, compacts with a loose lid: solid parts traced from the photo,
 * each printed by projecting the photo from its own camera, plain where it turns away. */
import * as T from 'three';
import { carton, type Block } from './carton';
import { bristles, crate, tuft, type Brush, type Crate, type Tuft } from './fittings';

/** One solid of a set, traced in photo pixels. */
export interface Part {
  name: string; color: string; depth: number; z: number; round: number;
  outline?: number[]; holes?: number[][]; lathe?: number[]; axis?: number; lean?: number[]; crimp?: number;
  /** A turned part with four flat sides, a corner to the front: how sharp, 1 (flat sides) to 2 (round). */
  corner?: number;
  /** A turned part cut off at an angle: how much its top rises from left to right, and over how far down that fades out. */
  rise?: [number, number];
  /** The same squeeze at the foot: a tube that stands on its cap end up, sealed end down. */
  press?: number;
  /** A soft pouch or bag: how far (photo pixels) its front and back swell from the traced outline. */
  puff?: number;
  /** The colours down the part are stated ones: show them plain, not the photo's look. */
  matte?: number;
  /** Colours down the part, top to bottom, for what the photo does not show. */
  bands?: string[]; yaw?: number;
  /** Ellipses (middle and half sizes) hidden in the photo by a part in front. */
  covered?: [number, number, number, number][];
  /** Where it goes when put together: across, down, forward, width and height factors, turn. */
  to?: [number, number, number, number, number, number];
  /** Carries `to` out as a cap goes on: turned over and held above its place first, then straight down this far. */
  down?: number;
  /** Waits this share of the way before it sets off (out from under a lid). */
  late?: number;
  /** Swings out this far to the side on the way of `to`, round what stands between. */
  aside?: number;
  /** How far a moving part swings towards the viewer on its way, in photo pixels; left out, it is the usual swing. 0 keeps it in its plane. */
  hop?: number;
  /** The share of the way in which this part moves, so that one can finish before the next sets off. */
  span?: [number, number];
  /** With `down`: held this far in front of its place first, then straight back onto it. */
  ahead?: number;
  /** Where it stands at first, when that is not where the skin shows it: across, down, forward, turn. */
  seat?: [number, number, number, number];
  /** Parts of one name turn and travel together, about their common middle. */
  rig?: string;
  /** The open neck of a turned part: radius and depth of the hole, and its colour. */
  mouth?: [number, number, string];
  /** The plain material across the part (48 colours, hex run together) from one height to another, where print fills the photo. */
  coat?: [number, number, string][];
  /** Print that runs right round a turned part: its picture in the skin (left edge = behind), its height on the part, its colour. */
  ink?: { from: [number, number, number, number]; at: [number, number]; color: string };
  brush?: Brush; tuft?: Tuft; crate?: Crate; block?: Block;
  /** A turned part cut off at a slant: nothing of it is above the line through these two photo points. */
  slant?: [number, number, number, number];
  /** Cloth without print: its back wears the same photo as its front. */
  both?: number;
  /** A pillow's grid across its longer side (110 when not given), and only its front (1) or back (-1) half. */
  cells?: number; half?: 1 | -1;
}
export interface Solids {
  frame: [number, number]; solids: Part[];
  /** The whole skin, when it holds more than the framed picture. */
  sheet?: [number, number];
  /** It starts closed: moving the loose parts opens it. */
  opens?: boolean;
  /** How the camera steps back for that, under 1. */
  room?: number;
}
import type { Item, StageHost } from '../../stage';
import { disposeObject } from '../../dispose';

const vertex = `
varying vec3 rest; varying vec3 face; varying vec3 seen; varying vec2 at; uniform vec4 frame;
void main() {
  rest = position; face = normal; seen = normalize(normalMatrix * normal);
  // A skin that is just the framed picture, or one that holds more.
  at = frame.z == frame.x && frame.w == frame.y ? vec2(position.x / frame.x + .5, position.y / frame.y)
    : vec2((position.x + .5 * frame.x) / frame.z, 1. - (frame.y - position.y) / frame.w);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const fragment = `
varying vec3 rest; varying vec3 face; varying vec3 seen; varying vec2 at;
uniform sampler2D stock; uniform sampler2D band; uniform vec2 range; uniform vec4 covered[3];
uniform vec4 ring; uniform vec4 inkFrom; uniform vec4 inkTone; // round print: axis x, z, top, height; where in the skin; colour and whether
uniform float both; uniform vec3 wrap; // whether the band carries the photo's own look, and the part's middle and half width
void main() {
  vec3 n = normalize(seen);
  float down = clamp((range.x - at.y) / range.y, 0., 1.);
  vec3 plain;
  if (wrap.x > .5) {
    // The photo's look with its print taken off: read across by the way the surface faces the eye on a
    // round part, so a highlight stays put as it turns; across the outline on a boxy one.
    float across = wrap.x > 1.5 ? .8 * clamp((rest.x - wrap.y) / wrap.z, -1., 1.) : n.x;
    plain = texture2D(band, vec2(.5 + .47 * clamp(across, -1., 1.), down)).rgb;
  } else {
    vec3 pigment = texture2D(band, vec2(.5, down)).rgb;
    float light = .6 + .48 * max(dot(n, normalize(vec3(-.35, .55, .75))), 0.);
    plain = pigment * light + vec3(.14) * pow(max(dot(n, normalize(vec3(-.45, .35, .82))), 0.), 36.);
  }
  vec4 dye = texture2D(stock, at);
  float weight = (both > .5 ? smoothstep(.03, .2, abs(normalize(face).z)) : smoothstep(.12, wrap.x > .5 ? .55 : .34, normalize(face).z)) * smoothstep(.3, .85, dye.a);
  for (int i = 0; i < 3; i++) if (covered[i].z > 0.) {
    vec2 d = (at - covered[i].xy) / covered[i].zw;
    weight *= smoothstep(.97, 1.01, length(d));
  }
  if (inkTone.w > .5) {
    float down = (ring.z - rest.y) / ring.w;
    if (down > 0. && down < 1.) {
      float round = atan(rest.x - ring.x, rest.z - ring.y) / 6.2831853 + .5;
      float ink = textureLod(stock, vec2(inkFrom.x + round * inkFrom.z, inkFrom.y - down * inkFrom.w), .4).g;
      plain = mix(plain, inkTone.rgb * (.35 + .65 * plain / max(plain.r, max(plain.g, plain.b))), smoothstep(.12, .88, ink));
    }
    weight = 0.;
  }
  gl_FragColor = vec4(mix(plain, dye.rgb, weight), 1.);
  #include <colorspace_fragment>
}`;

const ACROSS = 48;
type Pixels = { data: Uint8ClampedArray; width: number; height: number };
const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]!;

/** A part's own look with the lettering removed, `ACROSS` columns by rows from its top to its foot.
 * Highlights and reflections run down a whole stretch of a part; print does not, so the middle value of
 * each column over the stretch keeps the one and drops the other. */
function look(photo: Pixels, top: number, tall: number, span: (y: number) => [number, number] | null) {
  const rows = Math.max(2, Math.min(160, Math.round(tall)));
  const grid: (number[] | null)[][] = [];
  for (let j = 0; j < rows; j++) {
    const y = top + tall * (j + .5) / rows, s = span(y);
    const line: (number[] | null)[] = [];
    for (let i = 0; i < ACROSS; i++) {
      let found: number[] | null = null;
      if (s) {
        const x = Math.round(s[0] + s[1] * (i / (ACROSS - 1) * 1.88 - .94));
        const o = (Math.min(photo.height - 1, Math.max(0, Math.floor(y))) * photo.width + Math.min(photo.width - 1, Math.max(0, x))) * 4;
        if (photo.data[o + 3]! > 200) found = [photo.data[o]!, photo.data[o + 1]!, photo.data[o + 2]!];
      }
      line.push(found);
    }
    grid.push(line);
  }
  // The tone of each row, read beside the middle where there is rarely any print.
  const side = Array.from({ length: ACROSS }, (_, i) => i).filter(i => { const u = Math.abs(i / (ACROSS - 1) * 2 - 1); return u > .45 && u < .85; });
  const tone = grid.map(line => {
    const found = side.map(i => line[i]).filter((c): c is number[] => !!c);
    const any = found.length ? found : line.filter((c): c is number[] => !!c);
    return any.length ? [0, 1, 2].map(k => middle(any.map(c => c[k]!))) : null;
  });
  for (let j = 0; j < rows; j++) tone[j] ??= tone[j - 1] ?? tone.find(t => t) ?? [136, 136, 136];
  const even = tone.map((_, j) => [0, 1, 2].map(k => middle(tone.slice(Math.max(0, j - 2), j + 3).map(t => t![k]!))));
  // Where one material ends and the next begins.
  const starts = [0];
  for (let j = 2; j < rows - 2; j++) {
    if (j - starts.at(-1)! >= Math.max(4, rows * .07) && Math.hypot(...[0, 1, 2].map(k => even[j + 1]![k]! - even[j - 2]![k]!)) > 48) starts.push(j);
  }
  starts.push(rows);
  const data = new Uint8Array(ACROSS * rows * 4);
  for (let r = 0; r + 1 < starts.length; r++) {
    const from = starts[r]!, to = starts[r + 1]!;
    const base = [0, 1, 2].map(k => middle(even.slice(from, to).map(t => t[k]!)));
    const profile = Array.from({ length: ACROSS }, (_, i) => {
      const found = grid.slice(from, to).map(line => line[i]).filter((c): c is number[] => !!c);
      return found.length ? [0, 1, 2].map(k => middle(found.map(c => c[k]!)) - base[k]!) : [0, 0, 0];
    });
    const soft = profile.map((_, i) => [0, 1, 2].map(k => (profile[Math.max(0, i - 1)]![k]! + 2 * profile[i]![k]! + profile[Math.min(ACROSS - 1, i + 1)]![k]!) / 4));
    // The tone follows a slow fade down the stretch but not the rows of print.
    const reach = Math.max(3, Math.round(rows * .09));
    for (let j = from; j < to; j++) for (let i = 0; i < ACROSS; i++) {
      const fade = [0, 1, 2].map(k => middle(even.slice(Math.max(from, j - reach), Math.min(to, j + reach + 1)).map(t => t[k]!)));
      data.set([0, 1, 2].map(k => Math.min(255, Math.max(0, Math.round(fade[k]! + soft[i]![k]!)))).concat(255), (j * ACROSS + i) * 4);
    }
  }
  return { data, rows };
}

/** Across a part at one height of the photo: its middle and half width in photo pixels. */
function spanner(part: Part): (y: number) => [number, number] | null {
  const line = part.lathe, outline = part.outline;
  return y => {
    if (line) {
      const n = line.length / 2;
      let i = 0;
      while (i < n - 2 && line[2 * i + 2]! < y) i++;
      const f = Math.min(1, Math.max(0, (y - line[2 * i]!) / Math.max(1e-6, line[2 * i + 2]! - line[2 * i]!)));
      const half = line[2 * i + 1]! + f * (line[2 * i + 3]! - line[2 * i + 1]!);
      const lean = part.lean ? part.lean[i]! + f * (part.lean[i + 1]! - part.lean[i]!) : 0;
      return [part.axis! + lean, half];
    }
    const cuts: number[] = [];
    for (let i = 0, j = outline!.length - 2; i < outline!.length; j = i, i += 2) {
      const x0 = outline![i]!, y0 = outline![i + 1]!, x1 = outline![j]!, y1 = outline![j + 1]!;
      if ((y0 > y) !== (y1 > y)) cuts.push(x0 + (y - y0) / (y1 - y0) * (x1 - x0));
    }
    if (cuts.length < 2) return null;
    const left = Math.min(...cuts), right = Math.max(...cuts);
    return [(left + right) / 2, (right - left) / 2];
  };
}

/** A cushion inside traced loops (the first its outline, the rest holes): a fine grid whose edge lies on
 * the loops and whose front and back round out to `puff` over about that distance in from the edge. */
export function pillow(loops: number[][], puff: number, vw: number, vh: number, k: number, cells = 110, half = 0) {
  const xs = loops[0]!.filter((_, i) => !(i % 2)), ys = loops[0]!.filter((_, i) => i % 2);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), cell = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) / cells;
  const cols = Math.ceil((Math.max(...xs) - x0) / cell) + 3, rows = Math.ceil((Math.max(...ys) - y0) / cell) + 3;
  const inside: boolean[] = [], spot: [number, number][] = [], high: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = x0 + (i - 1) * cell, y = y0 + (j - 1) * cell;
    let odd = false, near = Infinity, nx = x, ny = y;
    for (const loop of loops) for (let a = 0, b = loop.length - 2; a < loop.length; b = a, a += 2) {
      const ax = loop[a]!, ay = loop[a + 1]!, bx = loop[b]!, by = loop[b + 1]!;
      if ((ay > y) !== (by > y) && x < ax + (y - ay) / (by - ay) * (bx - ax)) odd = !odd;
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
      const px = ax + t * (bx - ax), py = ay + t * (by - ay), d = Math.hypot(x - px, y - py);
      if (d < near) [near, nx, ny] = [d, px, py];
    }
    inside.push(odd);
    // A point just outside is drawn in to the edge, so the silhouette follows the trace and not the grid.
    spot.push(odd || near > cell * 1.5 ? [x, y] : [nx, ny]);
    const s = 1 - Math.min(near / puff, 1);
    high.push(odd ? puff * Math.sqrt(1 - s * s) : 0);
  }
  const n = cols * rows, position: number[] = [], index: number[] = [];
  for (const side of [1, -1]) for (let q = 0; q < n; q++) position.push((spot[q]![0] - vw / 2) * k, (vh - spot[q]![1]) * k, side * high[q]! * k);
  for (let j = 0; j + 1 < rows; j++) for (let i = 0; i + 1 < cols; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    for (const [p, q, r] of [[a, c, b], [b, c, d]] as const) if (inside[p] || inside[q] || inside[r]) { if (half >= 0) index.push(p, q, r); if (half <= 0) index.push(n + p, n + r, n + q); }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export function assemble(host: StageHost, item: Solids, image?: HTMLImageElement): Item {
  const [vw, vh] = item.frame, [sw, sh] = item.sheet ?? item.frame;
  const k = Math.min(1.25 / vh, 1.15 / vw);
  const group = new T.Group();
  const film = image ? new T.Texture(image) : new T.Texture();
  if (image) {
    film.colorSpace = T.SRGBColorSpace;
    film.anisotropy = 4;
    film.needsUpdate = true;
  }
  const at = (x: number, y: number) => new T.Vector2((x - vw / 2) * k, (vh - y) * k);
  const moving: { part: Part; pivot: T.Group }[] = [], rigs = new Map<string, { pivot: T.Group; inner: T.Group; box: T.Box3; part: Part }>(), lids: ((q: number) => void)[] = [];
  const tints: T.DataTexture[] = [];
  let photo: Pixels | null = null;
  if (image) {
    const sheet = document.createElement('canvas');
    sheet.width = sw; sheet.height = sh;
    const pen = sheet.getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(image, 0, 0, sw, sh);
    photo = pen.getImageData(0, 0, sw, sh);
  }
  const textures = { frame: { value: new T.Vector4(vw * k, vh * k, sw * k, sh * k) }, stock: { value: film } };
  const place = (part: Part, object: T.Object3D) => {
    const box = new T.Box3().setFromObject(object, true), old = part.rig ? rigs.get(part.rig) : undefined;
    if (old) {
      old.box.union(box);
      old.inner.add(object);
      if (part.to) old.part = part;
      return;
    }
    const pivot = new T.Group(), inner = new T.Group();
    inner.add(object);
    pivot.add(inner);
    group.add(pivot);
    rigs.set(part.rig ?? 'part ' + rigs.size, { pivot, inner, box, part });
  };
  for (const part of item.solids) {
    if (part.block) {
      const made = carton(part.block, vw, vh, k, film, [sw, sh]);
      made.object.name = part.name;
      tints.push(made.tint);
      place(part, made.object);
      continue;
    }
    if (part.brush || part.tuft || part.crate) {
      const made = part.crate ? crate(part.crate, vw, vh, k, film, [sw, sh]) : part.brush ? bristles(part.brush, vw, vh, k) : tuft(part.tuft!, vw, vh, k);
      made.object.name = part.name;
      if (made.lid) lids.push(made.lid);
      place(part, made.object);
      continue;
    }
    const ys = (part.lathe ?? part.outline!).filter((_, i) => i % 2 === (part.lathe ? 0 : 1));
    const top = Math.min(...ys), tall = Math.max(1, Math.max(...ys) - top);
    // A part with one stated colour is plain; the rest carry the photo's look round to the back.
    const shown = part.bands?.length && photo && !part.matte ? look(photo, top, tall, spanner(part)) : null;
    if (shown) for (const [from, to, tones] of part.coat ?? []) for (let j = 0; j < shown.rows; j++) {
      const y = top + tall * (j + .5) / shown.rows;
      if (y >= from && y <= to) for (let i = 0; i < ACROSS; i++) for (let c = 0; c < 3; c++) shown.data[(j * ACROSS + i) * 4 + c] = parseInt(tones.slice(i * 6 + c * 2, i * 6 + c * 2 + 2), 16);
    }
    const colours = part.bands?.length ? part.bands : [part.color];
    const data = shown?.data ?? new Uint8Array(colours.flatMap(c => [1, 3, 5].map(j => parseInt(c.slice(j, j + 2), 16)).concat(255)));
    const tint = new T.DataTexture(data, shown ? ACROSS : 1, shown?.rows ?? colours.length);
    tint.colorSpace = T.SRGBColorSpace;
    tint.magFilter = tint.minFilter = T.LinearFilter;
    tint.needsUpdate = true;
    tints.push(tint);
    const xs = part.outline?.filter((_, i) => i % 2 === 0) ?? [0];
    const half = Math.max(1, (Math.max(...xs) - Math.min(...xs)) / 2) * k;
    const cx = at((Math.max(...xs) + Math.min(...xs)) / 2, 0).x;
    const paint = new T.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, side: T.DoubleSide, uniforms: {
      ...textures, both: { value: part.both ? 1 : 0 }, band: { value: tint }, wrap: { value: new T.Vector3(shown ? (part.lathe ? 1 : 2) : 0, cx, half) }, range: { value: new T.Vector2(1 - top / sh, tall / sh) },
      ring: { value: part.ink ? new T.Vector4(at(part.axis!, 0).x, part.z * k, (vh - part.ink.at[0]) * k, (part.ink.at[1] - part.ink.at[0]) * k) : new T.Vector4(0, 0, 0, 0) },
      inkFrom: { value: part.ink ? new T.Vector4(part.ink.from[0] / sw, 1 - part.ink.from[1] / sh, (part.ink.from[2] - part.ink.from[0]) / sw, (part.ink.from[3] - part.ink.from[1]) / sh) : new T.Vector4(0, 0, 0, 0) },
      inkTone: { value: part.ink ? new T.Vector4(...[1, 3, 5].map(i => new T.Color().setRGB(parseInt(part.ink!.color.slice(i, i + 2), 16) / 255, 0, 0, T.SRGBColorSpace).r), 1) : new T.Vector4(0, 0, 0, 0) },
      covered: { value: [0, 1, 2].map(i => {
        const c = part.covered?.[i];
        return c ? new T.Vector4(c[0] / sw, 1 - c[1] / sh, c[2] / sw, c[3] / sh) : new T.Vector4(0, 0, 0, 0);
      }) },
    } });
    const depth = part.depth * k;
    let geometry: T.BufferGeometry;
    if (part.lathe) {
      // Rows of height and half width about one upright axis.
      const rows: T.Vector2[] = [];
      for (let i = 0; i < part.lathe.length; i += 2) rows.push(new T.Vector2(part.lathe[i + 1]! * k, (vh - part.lathe[i]!) * k));
      rows.sort((a, b) => a.y - b.y);
      geometry = new T.LatheGeometry([new T.Vector2(.0001, rows[0]!.y), ...rows, new T.Vector2(part.mouth ? part.mouth[0] * k : .0001, rows.at(-1)!.y)], 40);
      const wide = Math.max(...rows.map(r => r.x));
      geometry.scale(1, 1, Math.min(1, depth / (2 * wide)));
      if (part.lean) {
        // A pencil that leans in the photo: each ring keeps its own middle.
        const at = geometry.getAttribute('position'), ring = rows.length + 2;
        for (let i = 0; i < at.count; i++) {
          const j = Math.min(Math.max(i % ring - 1, 0), rows.length - 1);
          at.setX(i, at.getX(i) + part.lean[rows.length - 1 - j]! * k);
        }
      }
      if (part.crimp) {
        // A squeeze tube is pressed flat at its sealed end: that share of the height, from the top.
        const spot = geometry.getAttribute('position'), top = rows.at(-1)!.y, long = (top - rows[0]!.y) * part.crimp;
        for (let i = 0; i < spot.count; i++) {
          const t = Math.max(0, 1 - (top - spot.getY(i)) / long);
          spot.setZ(i, spot.getZ(i) * (1 - .9 * t * t));
        }
        geometry.computeVertexNormals();
      }
      if (part.press) {
        const spot = geometry.getAttribute('position'), foot = rows[0]!.y, long = (rows.at(-1)!.y - foot) * part.press;
        for (let i = 0; i < spot.count; i++) {
          const t = Math.max(0, 1 - (spot.getY(i) - foot) / long);
          spot.setZ(i, spot.getZ(i) * (1 - .9 * t * t));
        }
        geometry.computeVertexNormals();
      }
      if (part.corner || part.rise) {
        const spot = geometry.getAttribute('position'), top = rows.at(-1)!.y;
        for (let i = 0; i < spot.count; i++) {
          const x = spot.getX(i), y = spot.getY(i), z = spot.getZ(i), r = Math.hypot(x, z);
          if (part.corner && r > 1e-6) {
            const f = Math.pow(Math.pow(Math.abs(x / r), part.corner) + Math.pow(Math.abs(z / r), part.corner), -1 / part.corner);
            spot.setX(i, x * f); spot.setZ(i, z * f);
          }
          if (part.rise) spot.setY(i, y + part.rise[0] / 2 * (spot.getX(i) / wide) * k * Math.max(0, 1 - (top - y) / (part.rise[1] * k)));
        }
        geometry.computeVertexNormals();
      }
      if (part.slant) {
        const [x0, y0, x1, y1] = part.slant, spot = geometry.getAttribute('position'), mid = part.axis!;
        for (let i = 0; i < spot.count; i++) {
          const x = spot.getX(i) / k + mid, most = (vh - (y0 + (x - x0) / (x1 - x0) * (y1 - y0))) * k;
          if (spot.getY(i) > most) spot.setY(i, most);
        }
        geometry = geometry.toNonIndexed();
        geometry.computeVertexNormals();
      }
      geometry.translate(at(part.axis!, 0).x, 0, part.z * k);
    }
    else if (part.puff) {
      geometry = pillow([part.outline!, ...(part.holes ?? [])], part.puff, vw, vh, k, part.cells, part.half);
      geometry.translate(0, 0, part.z * k);
    }
    else {
      const points: T.Vector2[] = [];
      for (let i = 0; i < part.outline!.length; i += 2) points.push(at(part.outline![i]!, part.outline![i + 1]!));
      const bevel = Math.min(part.round * k, depth * .45);
      const shape = new T.Shape(points);
      for (const gap of part.holes ?? []) {
        const loop: T.Vector2[] = [];
        for (let i = 0; i < gap.length; i += 2) loop.push(at(gap[i]!, gap[i + 1]!));
        shape.holes.push(new T.Path(loop));
      }
      geometry = new T.ExtrudeGeometry(shape, { depth: Math.max(.0005, depth - 2 * bevel), bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 1 });
      geometry.translate(0, 0, part.z * k - depth / 2 + bevel);
      if (part.yaw) {
        const middle = points.reduce((n, p) => n + p.x, 0) / points.length;
        geometry.translate(-middle, 0, -part.z * k + depth / 2);
        geometry.rotateY(part.yaw);
        geometry.translate(middle, 0, part.z * k - depth / 2);
      }
    }
    const mesh = new T.Mesh(geometry, paint);
    mesh.name = part.name;
    if (part.mouth) {
      const [r, deep, color] = part.mouth, lip = (vh - top) * k;
      const well = new T.LatheGeometry([new T.Vector2(r * k, lip), new T.Vector2(r * k, lip - deep * k), new T.Vector2(.0001, lip - deep * k)], 32);
      well.translate(at(part.axis!, 0).x, 0, part.z * k);
      mesh.add(new T.Mesh(well, new T.MeshBasicMaterial({ color, toneMapped: false })));
    }
    place(part, mesh);
  }
  for (const { pivot, inner, box, part } of rigs.values()) {
    const centre = box.getCenter(new T.Vector3()), [dx, dy, dz, turn] = part.seat ?? [0, 0, 0, 0];
    inner.position.copy(centre).negate();
    pivot.position.copy(centre).add(new T.Vector3(dx * k, -dy * k, dz * k));
    pivot.rotation.z = turn;
    if (part.to) moving.push({ part, pivot });
  }
  // The photographed pose is where it starts; a tap puts the loose parts on.
  let t = 0, goal = 0, speed = 0, held: number | null = null, used = false;
  const home = moving.map(m => m.pivot.position.clone());
  const pose = (way: number) => { lids.forEach(lid => lid(way)); moving.forEach(({ part, pivot }, i) => {
    let q = part.span ? T.MathUtils.clamp((way - part.span[0]) / (part.span[1] - part.span[0]), 0, 1) : way;
    const [dx, dy, dz, sx, sy, turn] = part.to!;
    if (part.down !== undefined) {
      // Over and above first, then in.
      const over = T.MathUtils.smoothstep(q, 0, .62), drop = 1 - T.MathUtils.smoothstep(q, .58, 1), wait = T.MathUtils.smoothstep(over, 0, .8);
      pivot.position.set(home[i]!.x + dx * k * over + (part.aside ? part.aside * k * Math.sin(Math.PI * over) : 0), home[i]!.y - dy * k * over + part.down * k * drop * wait, home[i]!.z + dz * k * over + (part.ahead ?? 0) * k * drop * wait + Math.sin(Math.PI * over) * (part.hop === undefined ? .3 : part.hop * k));
      pivot.scale.set(1 + (sx - 1) * over, 1 + (sy - 1) * over, 1);
      pivot.rotation.z = (part.seat?.[3] ?? 0) + turn * over;
      return;
    }
    if (part.span) q = T.MathUtils.smoothstep(q, 0, 1);
    if (part.late) q = T.MathUtils.smoothstep(q, part.late, 1);
    pivot.position.set(home[i]!.x + dx * k * q + (part.aside ? part.aside * k * Math.sin(Math.PI * q) : 0), home[i]!.y - dy * k * q, home[i]!.z + dz * k * q + (item.opens ? 0 : Math.sin(Math.PI * q) * (part.hop === undefined ? .22 : part.hop * k)));
    pivot.scale.set(1 + (sx - 1) * q, 1 + (sy - 1) * q, 1);
    pivot.rotation.z = (part.seat?.[3] ?? 0) + turn * q;
  }); };
  const rest = moving.length > 0 || lids.length > 0, shut = () => (goal > .5) !== !!item.opens;
  const settle = (to: number) => {
    goal = to;
    used = true;
    if (host.reduced) { t = to; speed = 0; pose(t); }
    host.changed();
  };
  const toggle = () => { if (rest) settle(goal > .5 ? 0 : 1); };
  return {
    name: 'set', group, frame: { width: vw * k, height: vh * k },
    step(dt) {
      const aim = held ?? goal;
      speed += ((aim - t) * 60 - speed * 13) * dt;
      t = T.MathUtils.clamp(t + speed * dt, 0, 1);
      if ((t === 0 && speed < 0) || (t === 1 && speed > 0)) speed = 0;
      if (Math.abs(aim - t) < .0004 && Math.abs(speed) < .005) { t = aim; speed = 0; }
    },
    sync: () => pose(t),
    busy: () => held !== null || speed !== 0 || t !== goal,
    grab(hit) {
      const found = moving.find(m => !!m.pivot.getObjectById(hit.object.id)) ?? (lids.length ? true : null);
      if (!found) return null;
      const start = t;
      return {
        move(_ray, dx, dy) {
          if (held === null && Math.hypot(dx, dy) < 4) return;
          held = T.MathUtils.clamp(start + (start < .5 ? 1 : -1) * Math.hypot(dx, dy) / 200, 0, 1);
          if (host.reduced) { t = held; pose(t); }
        },
        end(tap) {
          const last = held;
          held = null;
          if (tap) toggle();
          else if (last !== null) settle(last > .5 ? 1 : 0);
        },
      };
    },
    ...(item.room ? { room: () => 1 + (item.room! - 1) * (item.opens ? t : Math.sin(Math.PI * t)) } : {}),
    nudge() { if (rest && !host.reduced) speed = t > .5 ? -.6 : .6; },
    hint: () => used || !rest ? '' : item.opens ? 'Open it' : 'Close it',
    actions: () => rest ? [{ id: 'open', label: shut() ? 'Open' : 'Close' }] : [],
    act(id, down) {
      if (!down || !rest) return;
      if (id === 'open' || id === 'tap') toggle();
      if (id === 'close') settle(item.opens ? 0 : 1);
      if (id === 'stop') settle(0);
    },
    state: () => ({ open: !shut(), travel: t, solids: true }),
    dispose: () => { film.dispose(); tints.forEach(t => t.dispose()); disposeObject(group); },
  };
}
