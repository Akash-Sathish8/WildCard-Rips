/**
 * OWNER: art. A thing whose shape was made from its photo (perfumes in odd shapes) or built as a
 * solid from its outline (metal card cases, flat wallets): each part a real material, the photo on
 * what the photo saw (skin.ts lays it on), a plain matching colour everywhere else. The cap lifts
 * off and the nozzle sprays as on every bottle (closure.ts); cards slide in their case.
 * Units in the data are those of the fitted item: 1/4000 of its height.
 */
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import type { ThreeItem } from '../../../../scripts/three-fit/schema';
import { grainedLeather } from '../materials';
import type { Item, StageHost } from '../stage';
import { Closure } from './closure';

type Packed = string | number | Uint8Array;
export interface MeshPart {
  name: 'cap' | 'glass' | 'liquid' | 'cards' | 'back';
  mat: 'lacquer' | 'satin' | 'metal' | 'brushed' | 'leather' | 'glass' | 'frost' | 'liquid';
  /** Int16 positions, uint8 sRGB colours, uint16 triangles: base64 as the fitting scripts write them, a
   * length once three-merge.mjs has moved them to `mesh.bin`, and the bytes once that is read (loadParts). */
  p: Packed;
  u?: Packed;
  c: Packed;
  i: Packed;
}
export interface MeshSpec {
  parts: MeshPart[];
  /** <id>.mesh.bin: every part's p, i, u and c in turn, each begun on an even byte. */
  bin?: string;
  /** Where the cap sits: x, y, the cap's half width and z. Absent: a dab bottle, or nothing to spray. */
  mouth?: [number, number, number, number];
  neck?: [number, number, number, number];
  /** Height the neck stands on, where the cap is cut aslant. Absent: the cap's lowest point. */
  seat?: number;
  nozzle?: 'gold' | 'silver' | 'black';
  /** A clear bottle: one body of glass and liquid all round, only print and cap taken from the photo. */
  clear?: boolean;
  /** That bottle's photo with the print lifted out, wrapped the same way round every side. */
  paint?: string;
  /** A bifold: 'cap' is the front leaf, hinged on its left edge. */
  fold?: boolean;
  /** A bifold photographed standing open: the front leaf is built swung out by this many radians and closes by hand. */
  ajar?: number;
  /** The photo's slant on that leaf (rise per unit across); it straightens as the leaf closes. */
  shear?: number;
  /** A second leaf like the first, this far behind it (a money clip). */
  twin?: number;
  /** What joins them: a round pin [x, y, radius]. */
  pin?: [number, number, number];
  /** Its pattern runs round the back leaf too. */
  wrap?: boolean;
  /** How much of the front leaf's height stands above its own fold (notes peeking out). */
  trim?: number;
  /** A lining that is not the outside's colour. */
  lining?: string;
  /** `paint` names <id>-back.skin.webp; skin.ts decodes it into here before the item is built. */
  painted?: HTMLImageElement;
  /** A row of stitches round the back, in this colour. */
  stitch?: string;
  /** How far the cards go down into their case. */
  slide?: number;
  /** Other pieces (ornaments.ts) reach further than this solid: frame the whole photo. */
  tall?: boolean;
}
export type MeshItem = ThreeItem & { mesh: MeshSpec };

const bytes = (s: Packed) => {
  if (typeof s === 'number') throw new Error('Item mesh not loaded');
  return typeof s === 'string' ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) : s;
};

/** Reads the parts from their file into the item. Once an item. */
export async function loadParts(item: MeshItem): Promise<void> {
  const { bin, parts } = item.mesh;
  if (typeof parts[0]?.p !== 'number') return;
  if (bin !== item.id + '.mesh.bin') throw new Error('Invalid item mesh');
  const answer = await fetch(`/three-items/${bin}`);
  if (!answer.ok) throw new Error('Missing item mesh');
  const all = await answer.arrayBuffer();
  let at = 0;
  for (const part of parts)
    for (const key of ['p', 'i', 'u', 'c'] as const) {
      const n = part[key];
      if (typeof n !== 'number') continue;
      part[key] = new Uint8Array(all.slice(at, at + n));
      at += n + (n % 2);
    }
  if (at !== all.byteLength) throw new Error('Invalid item mesh');
}

function shape(part: MeshPart, k: number): THREE.BufferGeometry {
  const at = new Int16Array(bytes(part.p).buffer);
  const srgb = bytes(part.c);
  const color = new Float32Array(srgb.length);
  const c = new THREE.Color();
  for (let i = 0; i < srgb.length; i += 3) c.setRGB(srgb[i]! / 255, srgb[i + 1]! / 255, srgb[i + 2]! / 255, THREE.SRGBColorSpace).toArray(color, i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(at, (v) => v * k), 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(part.i).buffer), 1));
  // Leather grain: one tile is 5 cm.
  const p = g.getAttribute('position');
  g.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from({ length: p.count * 2 }, (_, i) => (i % 2 ? p.getY(i >> 1) : p.getX(i >> 1) + p.getZ(i >> 1)) * 2), 2));
  // Cut faces have their own corners (prep.py), so smooth normals keep those edges and no others.
  g.computeVertexNormals();
  return g;
}

const physical = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ vertexColors: true, ...p });

/** The photo is shown largely by its own light (skin.ts); the plain colour beside it is too, so they meet. */
function even(m: THREE.MeshPhysicalMaterial, glow = 0.42, deep = 0): THREE.MeshPhysicalMaterial {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.55;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(2)} * (1.0 - ${deep.toFixed(2)} * pow(1.0 - abs(normalize(vNormal).z), 2.0));`);
  };
  m.customProgramCacheKey = () => `even ${glow} ${deep}`;
  return m;
}

function material(mat: MeshPart['mat']): THREE.MeshPhysicalMaterial {
  if (mat === 'metal') return physical({ metalness: 1, roughness: 0.2, envMapIntensity: 1 });
  if (mat === 'brushed') return even(physical({ metalness: 0.6, roughness: 0.42 }));
  if (mat === 'leather') return even(Object.assign(grainedLeather(0xffffff), { vertexColors: true }));
  if (mat === 'satin') return even(physical({ roughness: 0.42, specularIntensity: 0.3, envMapIntensity: 0.5 }));
  if (mat === 'liquid') return even(physical({ roughness: 0.04, transparent: true, opacity: 0.74, clearcoat: 0.6, clearcoatRoughness: 0.04, specularIntensity: 1, envMapIntensity: 1.2 }), 0.7);
  return even(physical({ roughness: 0.2, clearcoat: 0.15, clearcoatRoughness: 0.1, specularIntensity: 0.4, envMapIntensity: 0.55 }));
}

export function meshItem(host: StageHost, item: MeshItem): Item {
  const spec = item.mesh;
  const group = new THREE.Group();
  const perfume = item.category === 'fragrances';
  const k = THREE.MathUtils.clamp(item.heightCm ?? (perfume ? 12 : 10), 9, 15) / 10 / 4000;
  const geometries: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, name: string, to: THREE.Object3D = group, order = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.renderOrder = order;
    to.add(mesh);
    return mesh;
  };
  let cap: THREE.Group | null = null;
  let capBox: THREE.Box3 | null = null;
  let cards: THREE.Group | null = null;
  const body = new THREE.Box3();
  let flap: THREE.Group | null = null;
  let backBox: THREE.Box3 | null = null;
  /** The lining of one leaf: three card slots, each a lip of the same leather a shade darker. */
  const inside = (to: THREE.Object3D, part: MeshPart, size: THREE.Vector3, at: THREE.Vector3, face: 1 | -1) => {
    const c = bytes(part.c);
    const tone = spec.lining ? new THREE.Color(spec.lining) : new THREE.Color().setRGB(c[0]! / 255, c[1]! / 255, c[2]! / 255, THREE.SRGBColorSpace);
    for (let i = 0; i < 4; i++) {
      // The first is the whole lining, then the slots, lower ones in front.
      const high = i ? size.y * 0.2 : size.y * 0.9;
      const slot = new THREE.BoxGeometry(size.x * (i ? 0.78 : 0.9), high, 0.002);
      const shade = tone.clone().multiplyScalar(i ? 0.62 + i * 0.1 : 0.55).addScalar(0.006);
      const mesh = add(slot, new THREE.MeshPhysicalMaterial({ color: shade, roughness: 0.7, envMapIntensity: 0.5 }), 'lining', to, 0);
      mesh.position.set(at.x, at.y + (i ? size.y * (0.24 - i * 0.17) : 0), at.z + face * i * 0.0022);
      geometries.push(slot);
      if (!i) continue;
      // The stitched mouth of the slot, light enough to read on black leather.
      const lip = new THREE.BoxGeometry(size.x * 0.78, size.y * 0.016, 0.0022);
      const edge = add(lip, new THREE.MeshPhysicalMaterial({ color: shade.clone().lerp(new THREE.Color(0xffffff), 0.16), roughness: 0.55 }), 'lining', to, 0);
      edge.position.set(at.x, mesh.position.y + high / 2, mesh.position.z + face * 0.0006);
      geometries.push(lip);
    }
  };
  // Glass round a liquid takes on its colour.
  const held = spec.parts.find((p) => p.name === 'liquid');
  const tint = new THREE.Color(0xf3f6f8);
  if (held) {
    const c = bytes(held.c);
    tint.lerp(new THREE.Color().setRGB(c[0]! / 255, c[1]! / 255, c[2]! / 255, THREE.SRGBColorSpace), 0.55);
  }
  let paint: THREE.Texture | null = null;
  if (spec.painted) {
    paint = new THREE.Texture(spec.painted);
    Object.assign(paint, { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: 4, needsUpdate: true });
  }
  for (const part of spec.parts) {
    const g = shape(part, k);
    if (part.u && paint) {
      // Across is baked by prep.py; down is the vertex's own height in the photo.
      const across = bytes(part.u);
      const p = g.getAttribute('position');
      g.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from({ length: p.count * 2 }, (_, i) => (i % 2 ? 1 - p.getY(i >> 1) / (4000 * k) : across[i >> 1]! / 255)), 2));
    }
    geometries.push(g);
    g.computeBoundingBox();
    const box = g.boundingBox!.clone();
    let to: THREE.Object3D = group;
    if (part.name === 'cap' && spec.fold) {
      g.translate(-box.min.x, 0, -box.min.z);
      if (spec.ajar && spec.shear) {
        const at = g.attributes.position as THREE.BufferAttribute;
        const rise = new Float32Array(at.count * 3);
        for (let i = 0; i < at.count; i++) rise[i * 3 + 1] = at.getX(i) * spec.shear;
        g.morphAttributes.position = [new THREE.BufferAttribute(rise, 3)];
        g.morphTargetsRelative = true;
      }
      to = flap = new THREE.Group();
      flap.position.set(box.min.x, 0, box.min.z);
      group.add(flap);
      if (!spec.ajar) inside(flap, part, box.getSize(new THREE.Vector3()).multiply(new THREE.Vector3(1, 1 - (spec.trim ?? 0) * 1.3, 1)), new THREE.Vector3(box.getSize(new THREE.Vector3()).x / 2, (box.min.y + box.max.y) / 2 - (box.max.y - box.min.y) * (spec.trim ?? 0) * 0.65, -0.0015), -1);
    } else if (part.name === 'back') {
      backBox = box;
      const size = box.getSize(new THREE.Vector3());
      if (!spec.ajar) inside(group, part, size, new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.max.z + 0.0015), 1);
    } else if (part.name === 'cap') {
      // The closure moves a group whose own origin is the cap's middle height.
      const mid = (box.min.y + box.max.y) / 2;
      capBox = box.clone();
      g.translate(0, -mid, 0);
      to = cap = new THREE.Group();
      cap.position.y = mid;
      group.add(cap);
    } else if (part.name === 'cards') to = cards = group.add(new THREE.Group()).children.at(-1) as THREE.Group;
    if (spec.fold) body.union(box);
    else if (part.name !== 'cap' && part.name !== 'liquid') body.union(box);
    const painted = <T extends THREE.MeshPhysicalMaterial>(m: T) => Object.assign(m, paint && part.u ? { map: paint, vertexColors: false } : {});
    if (spec.clear && part.mat === 'liquid') {
      add(g, even(painted(physical({ roughness: 0.05, clearcoat: 0.5, clearcoatRoughness: 0.05, specularIntensity: 0.4, envMapIntensity: 0.35, transparent: true, opacity: 0.99 })), 1.05, 0.18), part.name, to, 1);
    } else if (spec.clear && part.mat === 'glass') {
      const skin = (side: THREE.Side, opacity: number) => even(painted(physical({ side, transparent: true, opacity, depthWrite: false, roughness: 0.03, specularIntensity: 1, envMapIntensity: 1.1 })), 1.35);
      add(g, skin(THREE.BackSide, 0.75), 'far glass', to, 0);
      add(g, skin(THREE.FrontSide, 0.07), part.name, to, 2);
    } else if (part.mat === 'glass' || part.mat === 'frost') {
      const frost = part.mat === 'frost';
      const skin = (side: THREE.Side, opacity: number) => physical({ ...(frost ? {} : { vertexColors: false, color: tint }), side, transparent: true, opacity, depthWrite: false, roughness: frost ? 0.45 : 0.03, specularIntensity: 0.8, envMapIntensity: 0.7 });
      add(g, skin(THREE.BackSide, frost ? 0.75 : 0.34), 'far glass', to, 1);
      add(g, skin(THREE.FrontSide, frost ? 0.55 : 0.12), part.name, to, 2);
    // skin.ts knows 'cap' and 'glass'; cards take the name of a part that moves.
    } else if (part.name === 'back') {
      // The plain outside of a bifold shows its grain.
      const leather = material(part.mat) as THREE.MeshPhysicalMaterial;
      leather.normalScale?.multiplyScalar(2.2);
      leather.bumpScale *= 2.2;
      add(g, leather, spec.wrap ? 'base' : part.name, to, 0);
    } else add(g, material(part.mat), part.name === 'cards' ? 'nozzle' : part.name, to, part.name === 'liquid' ? 1 : 0);
  }
  if (spec.twin) {
    for (const mesh of [...group.children]) {
      if (!(mesh instanceof THREE.Mesh) || mesh.name !== 'glass') continue;
      const back = add(mesh.geometry, mesh.material as THREE.Material, 'glass');
      back.position.z = -spec.twin * k;
    }
    body.min.z -= spec.twin * k;
    if (spec.pin) {
      const [x, y, r] = spec.pin.map((v) => v * k) as [number, number, number];
      const peg = new THREE.CylinderGeometry(r, r, spec.twin * k, 40);
      const pin = add(peg, new THREE.MeshPhysicalMaterial({ color: 0xcfcdc9, metalness: 0.9, roughness: 0.35 }), 'pin');
      pin.rotation.x = Math.PI / 2;
      pin.position.set(x, y, (-spec.twin * k) / 2);
      geometries.push(peg);
    }
  }
  const size = body.getSize(new THREE.Vector3());
  if (spec.stitch) {
    // A bifold is stitched round its back leaf, which may be shorter than what peeks out in front.
    const sewn = backBox ?? body;
    const inset = Math.min(size.x, size.y) * 0.055;
    const [l, r, b, t] = [sewn.min.x + inset, sewn.max.x - inset, sewn.min.y + inset, sewn.max.y - inset];
    const thread = new THREE.MeshPhysicalMaterial({ color: spec.stitch, roughness: 0.7 });
    const dash = new THREE.BoxGeometry(1, 1, 1);
    geometries.push(dash);
    for (const [x0, y0, x1, y1] of [[l, b, r, b], [l, t, r, t], [l, b, l, t], [r, b, r, t]] as const) {
      const n = Math.round(Math.hypot(x1 - x0, y1 - y0) / 0.028);
      for (let i = 0; i < n; i++) {
        const at = (i + 0.5) / n;
        const stitch = add(dash, thread, 'stitch');
        stitch.position.set(x0 + (x1 - x0) * at, y0 + (y1 - y0) * at, body.min.z - 0.0005);
        const thick = spec.fold ? 0.006 : 0.004;
        stitch.scale.set(x1 === x0 ? thick : 0.018, x1 === x0 ? 0.018 : thick, 0.002);
      }
    }
  }
  const all = capBox ? body.clone().union(capBox) : body;

  let closure: Closure | null = null;
  if (cap && capBox) {
    const capSize = capBox.getSize(new THREE.Vector3());
    const seat = capBox.min.y;
    const stand = spec.seat ? spec.seat * k : seat;
    const capR = Math.max(Math.abs(capBox.min.x), Math.abs(capBox.max.x), capSize.z / 2);
    const gold = spec.nozzle === 'gold';
    const steel = new THREE.MeshPhysicalMaterial({ color: gold ? 0xc9a45c : spec.nozzle === 'black' ? 0x15161c : 0xd7d9de, roughness: 0.25, metalness: 1 });
    let pump: THREE.Group | null = null;
    let at = 0;
    let out = 0;
    let travel = 0;
    let clear = Math.min(0.12, capSize.y * 0.5);
    if (spec.mouth) {
      // A dab bottle: a short neck with its opening, under the cap.
      const [x, , half, z] = spec.mouth.map((v) => v * k) as [number, number, number, number];
      const r = Math.min(0.06, half * 0.55);
      const tall = Math.min(0.05, capSize.y * 0.3);
      const lip = add(new THREE.CylinderGeometry(r, r * 1.08, tall, 32, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xe9edf0, roughness: 0.05, side: THREE.DoubleSide, transparent: true, opacity: 0.6 }), 'mouth');
      lip.position.set(x, seat + tall / 2, z);
      const rim = add(new THREE.TorusGeometry(r * 0.84, r * 0.17, 10, 32), steel, 'mouth');
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, seat + tall, z);
      const dark = add(new THREE.CircleGeometry(r * 0.7, 32), new THREE.MeshBasicMaterial({ color: 0x14151a }), 'mouth');
      dark.rotation.x = -Math.PI / 2;
      dark.position.set(x, seat + tall - 0.001, z);
      geometries.push(lip.geometry, rim.geometry, dark.geometry);
    }
    if (spec.neck) {
      const [x, , half, z] = spec.neck.map((v) => v * k) as [number, number, number, number];
      const r = Math.min(0.07, half * 0.45);
      const tall = Math.min(0.13, capSize.y * 0.6);
      const stem = tall * 0.3;
      const collar = add(new THREE.CylinderGeometry(r * 1.3, r * 1.3, 0.03, 32), steel, 'neck');
      collar.position.set(x, stand + 0.005, z);
      pump = new THREE.Group();
      group.add(pump);
      const rod = add(new THREE.CylinderGeometry(r * 0.38, r * 0.38, stem + 0.02, 16), steel, '', pump);
      rod.position.set(x, stand + 0.02 + stem / 2, z);
      const head = add(new THREE.CylinderGeometry(r, r, tall * 0.55, 32), steel, 'nozzle', pump);
      at = stand + 0.02 + stem + tall * 0.3;
      head.position.set(x, at, z);
      const hole = add(new THREE.SphereGeometry(0.008, 10, 8), new THREE.MeshBasicMaterial({ color: 0x020203 }), '', pump);
      hole.position.set(x + Math.sin(1.05) * r, at, z + Math.cos(1.05) * r);
      out = r;
      if (spec.parts.some((p) => p.name === 'liquid')) {
        // The dip tube, seen through the glass.
        const foot = body.min.y + size.y * 0.09;
        const tube = add(new THREE.CylinderGeometry(0.008, 0.008, stand - foot, 10), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.15, transparent: true, opacity: 0.45, depthWrite: false }), 'tube', group, 2);
        tube.position.set(x, (stand + foot) / 2, z);
        geometries.push(tube.geometry);
      }
      travel = stem * 0.8;
      clear = Math.min(capSize.y * 0.85, at - stand + tall * 0.3);
      geometries.push(collar.geometry);
    }
    const reach = new CANNON.Vec3(0, size.y / 2, 0);
    const beside = size.x / 2 + capR + 0.06;
    closure = new Closure(host, {
      cap: { group: cap, r: Math.max(capSize.x, capSize.z) / 2, h: capSize.y, seat },
      pump: pump && { group: pump, at, out, travel },
      walls: [[new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2)), reach]],
      clear,
      beside,
      reach: beside + 0.08,
      onSpray: () => {},
    });
    if (spec.neck) closure.press.position.set(spec.neck[0] * k, closure.press.position.y, spec.neck[3] * k);
    group.add(closure.press);
  }

  // Cards go down into the case and come up again.
  const run = (spec.slide ?? 0) * k;
  let down = 0;
  let want = 0;
  let used = false;
  const slide = (to: number) => {
    want = THREE.MathUtils.clamp(to, 0, run);
    used = true;
    if (host.reduced) down = want;
    host.changed();
  };

  let open = 0;
  let toward = 0;
  let opened = false;
  const OPEN = 2.5;
  const swing = (to: number) => {
    toward = THREE.MathUtils.clamp(to, 0, OPEN);
    opened = true;
    if (host.reduced) open = toward;
    host.changed();
  };
  const width = spec.tall ? item.width * k : all.max.x - all.min.x;
  const height = spec.tall ? 4000 * k : all.max.y;
  const own = closure;
  return {
    name: perfume ? 'bottle' : 'wallet',
    group,
    frame: { width: width + (cap ? 0.3 : 0.1), height },
    room: () => (open > 0.1 ? 0.6 : !own || own.cap === 'on' ? 1 : 0.7),
    middle: () => 0,
    step(dt) {
      own?.step(dt);
      down += (want - down) * Math.min(1, dt * 14);
      if (Math.abs(want - down) < 0.0005) down = want;
      open += (toward - open) * Math.min(1, dt * 9);
      if (Math.abs(toward - open) < 0.002) open = toward;
    },
    sync() {
      own?.sync();
      if (cards) cards.position.y = -down;
      if (flap) flap.rotation.y = spec.ajar ? (open / OPEN) * spec.ajar : -open;
      if (flap && spec.shear) flap.traverse((leaf) => { if (leaf instanceof THREE.Mesh && leaf.morphTargetInfluences) leaf.morphTargetInfluences[0] = open / OPEN; });
    },
    busy: () => !!own?.busy() || down !== want || open !== toward,
    grab(hit) {
      if (cards && run && hit.object.parent === cards) {
        const from = want;
        const along = host.follow((t) => new THREE.Vector3(hit.point.x, hit.point.y - t, hit.point.z), from, 0, run);
        return { move: (_, dx, dy) => slide(along(dx, dy)), end: (tap) => void (tap && slide(from > run / 2 ? 0 : run)) };
      }
      if (flap && hit.object.parent === flap) {
        const from = toward;
        const along = host.follow((t) => new THREE.Vector3(hit.point.x + (spec.ajar ? t : -t) * width * 0.4, hit.point.y, hit.point.z), from, 0, OPEN);
        return { move: (_, dx, dy) => swing(along(dx, dy)), end: (tap) => void swing(tap ? (from > OPEN / 2 ? 0 : OPEN) : toward > OPEN / 2 ? OPEN : 0) };
      }
      return own?.grab(hit) ?? null;
    },
    nudge() {
      own?.nudge();
      if (cards && run && !down) {
        down = run * 0.12;
        host.changed();
      }
    },
    hint: () => (flap && !opened ? (spec.ajar ? 'Close the wallet' : 'Open the wallet') : cards && run && !used ? 'Push the cards' : (own?.hint() ?? '')),
    actions: () => (flap ? [{ id: 'fold', label: !toward === !spec.ajar ? 'Open' : 'Close' }] : cards && run ? [{ id: 'cards', label: want ? 'Cards out' : 'Cards in' }] : (own?.actions() ?? [])),
    act(id, held) {
      if (id === 'fold') {
        if (held) swing(toward ? 0 : OPEN);
      } else if (id === 'cards') {
        if (held) slide(want ? 0 : run);
      } else own?.act(id, held);
    },
    state: () => ({ ...own?.state(), cards: down, fold: open }),
    dispose() {
      own?.dispose();
      for (const g of geometries) g.dispose();
    },
  };
}
