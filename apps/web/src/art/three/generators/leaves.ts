/** OWNER: art. Flat leather goods built from cut plates: each plate has its own traced outline (holes too), its own
 *  thickness and rounded edges. The photo lies on the faces it saw, a leather picture on every other face.
 *  A folding one opens by hand on its left spine; cards of a metal case slide up. Fitted units, y up, z to the viewer. */
import * as THREE from 'three';
import { creased } from '../crease';
import type { WalletItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';
import { loopsOf } from './shape';

export interface Plate {
  path: string;
  /** Its front face, and how thick it is. */
  z: number;
  deep: number;
  round?: number;
  /** The front face wears the photo. */
  photo?: boolean;
  /** One plain colour instead of the leather picture. */
  color?: string;
  metal?: number;
  rough?: number;
  clear?: number;
  on?: 'cover' | 'cards';
}
export interface Leaves {
  plates: Plate[];
  /** The fold: middle of the spine, its radius, foot and top. */
  spine?: { x: number; z: number; r: number; foot: number; top: number };
  /** Card pockets inside both leaves. */
  inside?: { box: [number, number, number, number]; count: number; color: string; cover: number; back?: number; /** How much lighter the edge of a pocket is, and then without shine. */ lip?: number };
  /** How far the cards come out of their case. */
  slide?: number;
  open?: number;
  /** A flat holder: each card has a slot of its own and comes out alone, as far as `slide`. */
  pull?: boolean;
}
export type Leaved = WalletItem & { leaves: Leaves; skin: { file: string; back: string } };

const OPEN = 2.55;

/** A plate with rounded edges; faces towards the viewer come first (group 0), all others after (group 1). */
export function plateOf(path: string, z: number, deep: number, round: number, frame: { left: number; width: number; flat?: boolean }): THREE.BufferGeometry {
  const loops = loopsOf(path).map((l) => l.map(([x, y]) => new THREE.Vector2(x, y)));
  const outer = loops.filter((l) => !THREE.ShapeUtils.isClockWise(l)), holes = loops.filter((l) => THREE.ShapeUtils.isClockWise(l));
  const inside = (p: THREE.Vector2, l: THREE.Vector2[]) => l.reduce((on, a, i) => { const b = l[(i + 1) % l.length]!; return a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x ? !on : on; }, false);
  const shapes = outer.map((l) => { const s = new THREE.Shape(l); s.holes = holes.filter((h) => inside(h[0]!, l)).map((h) => new THREE.Path(h)); return s; });
  const r = Math.min(round, deep / 2 - 1);
  const raw = new THREE.ExtrudeGeometry(shapes, { depth: deep - 2 * r, bevelEnabled: r > 0, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 4, curveSegments: 1 });
  raw.translate(0, 0, z - deep + r);
  const g = creased(raw, 0.7);
  if (g !== raw) raw.dispose();
  const p = g.attributes.position!, n = g.attributes.normal!;
  const pos: number[][] = [[], []], nor: number[][] = [[], []], uv: number[][] = [[], []];
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    const face = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const to = face.z > 0.25 ? 0 : 1;
    for (const j of [i, i + 1, i + 2]) {
      const [x, y, q] = [p.getX(j), p.getY(j), p.getZ(j)];
      pos[to]!.push(x, y, q);
      nor[to]!.push(n.getX(j), n.getY(j), n.getZ(j));
      // Side walls run the leather on round the edge.
      const [u, v] = frame.flat || to === 0 || face.z < -0.25 ? [x, y] : Math.abs(face.x) > Math.abs(face.y) ? [x + Math.sign(face.x) * (q - z), y] : [x, y + Math.sign(face.y) * (q - z)];
      uv[to]!.push((u - frame.left) / frame.width, v / 4000);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos.flat(), 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor.flat(), 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2));
  out.addGroup(0, pos[0]!.length / 3, 0);
  out.addGroup(pos[0]!.length / 3, pos[1]!.length / 3, 1);
  g.dispose();
  return out;
}

/** A picture shown mostly by its own light, so it keeps the photo's colour. */
export function printed(map: THREE.Texture, over: THREE.MeshPhysicalMaterialParameters = {}): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ map, color: 0x383838, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.8, roughness: 0.6, specularIntensity: 0.25, envMapIntensity: 0.4, ...over });
}

async function imageOf(name: string): Promise<HTMLImageElement> {
  if (!/^[\w-]+\.skin\.webp$/.test(name)) throw new Error('Invalid item skin');
  const image = new Image();
  image.src = '/three-items/' + name;
  await image.decode();
  return image;
}

/** An item's pictures. All are in before any becomes a texture: when one fails there is nothing to let go of. */
export async function picturesOf(...names: string[]): Promise<THREE.Texture[]> {
  return (await Promise.all(names.map(imageOf))).map(textureOf);
}

function textureOf(image: HTMLImageElement): THREE.Texture {
  const t = new THREE.Texture(image);
  Object.assign(t, { colorSpace: THREE.SRGBColorSpace, anisotropy: 4, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, needsUpdate: true });
  return t;
}

export async function leavesOf(item: Leaved): Promise<(host: StageHost) => Item> {
  const [photo, leather] = await picturesOf(item.skin.file, item.skin.back);
  return leavesWith(item, photo!, leather!);
}

/** With its two pictures already here: the item lets go of them. */
export const leavesWith = (item: Leaved, photo: THREE.Texture, leather: THREE.Texture) => (host: StageHost): Item => build(host, item, photo, leather);

function build(host: StageHost, item: Leaved, photo: THREE.Texture, leather: THREE.Texture): Item {
  const spec = item.leaves;
  const k = THREE.MathUtils.clamp(item.heightCm ?? 10, 5, 13) / 10 / 4000;
  const group = new THREE.Group(), cover = new THREE.Group(), cards = new THREE.Group();
  const made: { dispose(): void }[] = [photo, leather];
  const keep = <T extends { dispose(): void }>(x: T) => (made.push(x), x);
  const front = keep(printed(photo)), back = keep(printed(leather));
  const hinge = spec.spine;
  const axis = new THREE.Vector3(hinge?.x ?? 0, 0, hinge?.z ?? 0);
  cover.name = 'cover';
  cover.position.copy(axis).multiplyScalar(k);
  group.add(cover, cards);
  const add = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], on?: Plate['on'], name = 'plate') => {
    if (on === 'cover') g.translate(-axis.x, -axis.y, -axis.z);
    g.scale(k, k, k);
    const mesh = new THREE.Mesh(keep(g), m);
    mesh.name = name;
    (on === 'cover' ? cover : on === 'cards' ? cards : group).add(mesh);
    return mesh;
  };
  const plain = (color: string, p: { metal?: number; rough?: number; clear?: number } = {}) =>
    keep(new THREE.MeshPhysicalMaterial({ color, roughness: p.rough ?? 0.6, metalness: p.metal ?? 0, emissive: color, emissiveIntensity: p.metal ? 0.12 : 0.3, envMapIntensity: p.metal ? 0.9 : 0.5, ...(p.clear !== undefined && { transparent: true, opacity: p.clear, depthWrite: false }) }));
  for (const p of spec.plates) {
    const own = p.color ? plain(p.color, p) : back;
    add(plateOf(p.path, p.z, p.deep, p.round ?? 30, item), [p.photo ? front : own, own], p.on);
  }
  if (hinge) {
    // The rolled spine turns with the cover about its own middle, so both leaves always meet it.
    const g = new THREE.CylinderGeometry(hinge.r, hinge.r, hinge.top - hinge.foot, 40, 12).translate(hinge.x, (hinge.top + hinge.foot) / 2, hinge.z);
    const p = g.attributes.position!, uv = g.attributes.uv as THREE.BufferAttribute;
    const i = g.index!, first: number[] = [], rest: number[] = [];
    for (let q = 0; q < i.count; q += 3) {
      const t = [i.getX(q), i.getX(q + 1), i.getX(q + 2)];
      (t.reduce((s, v) => s + p.getZ(v), 0) / 3 > hinge.z + hinge.r * 0.05 ? first : rest).push(...t);
    }
    for (let q = 0; q < p.count; q++) uv.setXY(q, (p.getX(q) - item.left) / item.width, p.getY(q) / 4000);
    g.setIndex([...first, ...rest]);
    g.clearGroups();
    g.addGroup(0, first.length, 0);
    g.addGroup(first.length, rest.length, 1);
    add(g, [front, back], 'cover', 'spine');
  }
  if (spec.inside) {
    const { box: [x0, y0, x1, y1], count, color, cover: cz, back: bz } = spec.inside;
    const tone = new THREE.Color(color);
    const lined = plain(color), dark = plain('#' + tone.clone().multiplyScalar(0.72).getHexString()), lip = plain('#' + tone.clone().lerp(new THREE.Color(0xffffff), spec.inside.lip ?? 0.14).getHexString(), spec.inside.lip === undefined ? {} : { rough: 0.95 });
    const rect = (a: number, b: number, c: number, d: number) => `M${a} ${b}l${c - a} 0 0 ${d - b} ${a - c} 0Z`;
    for (const [z, face, on] of [[cz, -1, 'cover'], [bz, 1, undefined]] as const) {
      if (z === undefined) continue;
      for (let n = 0; n <= count; n++) {
        const top = n ? y1 - (y1 - y0) * (0.12 + n * 0.15) : y1;
        const inset = n ? 40 : 0;
        const at = z + face * n * 9;
        const put = (path: string, m: THREE.Material, q: number, deep: number) => add(plateOf(path, face > 0 ? q + deep : q, deep, 3, item), [m, m], on, 'lining');
        put(rect(x0 + inset, y0 + inset, x1 - inset, top), n % 2 ? dark : lined, at, 9);
        if (n) put(rect(x0 + inset, top - 26, x1 - inset, top), lip, at + face * 4, 9);
      }
    }
  }
  const lone = spec.pull ? cards.children.map((c, i) => ({ c, top: spec.plates.filter((p) => p.on === 'cards')[i]!, out: 0, want: 0 })) : [];
  let last = lone[0];
  const pull = (n: (typeof lone)[number], v: number) => {
    last = n;
    n.want = THREE.MathUtils.clamp(v, 0, spec.slide ?? 0);
    used = true;
    if (host.reduced) n.out = n.want;
    host.changed();
  };
  const lipOf = (p: Plate) => Math.max(...loopsOf(p.path).flat().map(([, y]) => y));
  let open = 0, toward = 0, out = 0, want = 0, used = false;
  const wide = spec.open ?? OPEN;
  const slide = spec.slide ?? 0;
  const set = (o: number, s: number) => {
    toward = THREE.MathUtils.clamp(o, 0, wide);
    want = THREE.MathUtils.clamp(s, 0, slide);
    used = true;
    if (host.reduced) [open, out] = [toward, want];
    host.changed();
  };
  const isIn = (o: THREE.Object3D | null, g: THREE.Object3D): boolean => !!o && (o === g || isIn(o.parent, g));
  const width = item.width * k;
  return {
    name: 'wallet',
    group,
    frame: { width: width + 0.2, height: 4000 * k },
    room: () => (open > 0.1 ? 0.6 : 1 - (out / Math.max(1, slide)) * 0.2),
    middle: () => -Math.sin(Math.min(open, Math.PI / 2)) * width * 0.35,
    step(dt) {
      open += (toward - open) * Math.min(1, dt * 9);
      if (Math.abs(toward - open) < 0.002) open = toward;
      out += (want - out) * Math.min(1, dt * 12);
      if (Math.abs(want - out) < 1) out = want;
      for (const n of lone) n.out = Math.abs(n.want - n.out) < 1 ? n.want : n.out + (n.want - n.out) * Math.min(1, dt * 12);
    },
    sync() {
      cover.rotation.y = -open;
      // Each card a little less far than the one behind it, as the lever fans them.
      if (spec.pull) for (const n of lone) n.c.position.y = n.out * k;
      else cards.children.forEach((c, i) => (c.position.y = out * k * (1 - i * 0.17)));
    },
    busy: () => open !== toward || out !== want || lone.some((n) => n.out !== n.want),
    grab(hit) {
      if (spec.pull && lone.length) {
        // A finger on the leather means the card in the pocket under it: the nearest mouth above.
        const y = group.worldToLocal(hit.point.clone()).y / k;
        const own = lone.find((n) => isIn(hit.object, n.c)) ?? [...lone].sort((a, b) => lipOf(a.top) - lipOf(b.top)).find((n) => lipOf(n.top) > y) ?? lone[0]!;
        const from = own.want;
        const along = host.follow((t) => new THREE.Vector3(hit.point.x, hit.point.y + t * k, hit.point.z), from, 0, slide);
        return { move: (_, dx, dy) => pull(own, along(dx, dy)), end: (tap) => pull(own, tap ? (from > slide / 2 ? 0 : slide) : own.want > slide * 0.35 ? own.want : 0) };
      }
      if (slide && (isIn(hit.object, cards) || !hinge)) {
        const from = want;
        const along = host.follow((t) => new THREE.Vector3(hit.point.x, hit.point.y + t * k, hit.point.z), from, 0, slide);
        return { move: (_, dx, dy) => set(toward, along(dx, dy)), end: (tap) => set(toward, tap ? (from > slide / 2 ? 0 : slide) : want > slide / 2 ? slide : 0) };
      }
      if (hinge && isIn(hit.object, cover)) {
        const from = toward;
        const along = host.follow((t) => new THREE.Vector3(hit.point.x - t * width * 0.4, hit.point.y, hit.point.z), from, 0, wide);
        return { move: (_, dx, dy) => set(along(dx, dy), want), end: (tap) => set(tap ? (from > wide / 2 ? 0 : wide) : toward > wide / 2 ? wide : 0, want) };
      }
      return null;
    },
    nudge() {
      if (!hinge || open) return;
      open = 0.12;
      host.changed();
    },
    hint: () => (used ? '' : spec.pull ? 'Pull a card' : hinge ? 'Open the wallet' : slide ? 'Slide the cards' : ''),
    actions: () => spec.pull && last ? [{ id: 'card', label: last.want ? 'Card in' : 'Card out' }] : [...(hinge ? [{ id: 'fold', label: toward ? 'Close' : 'Open' }] : []), ...(slide ? [{ id: 'cards', label: want ? 'Cards in' : 'Cards out' }] : [])],
    act(id, down) {
      if (!down) return;
      if (id === 'card' && last) pull(last, last.want ? 0 : slide);
      else if (id === 'fold') set(toward ? 0 : wide, want);
      else if (id === 'cards') set(toward, want ? 0 : slide);
    },
    state: () => ({ fold: open, cards: last ? last.out : out }),
    dispose() {
      for (const x of made) x.dispose();
    },
  };
}
