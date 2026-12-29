/**
 * OWNER: art. Any perfume bottle from its fitted description (three-items/<id>.json): a loft that
 * keeps the photo's outline exactly and takes its depth from the footprint (round, oval or
 * rectangular), clear glass with liquid and a dip tube or a solid finish, the traced print, and the
 * shared cap, nozzle and spray. 1 unit = 10 cm.
 */
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import type { Art, Part, PerfumeItem } from '../../../../scripts/three-fit/schema';
import { clearBase, lacquer, steel } from '../materials';
import type { Item, StageHost } from '../stage';
import { carved, cutLines, puff, type Carve, type Puff, type Side } from './carve';
import { chamber, innerRows } from './cavity';
import { AIM, Closure } from './closure';
import { content } from './content';
import { colorAt, fillTexture, labOf, type Look, paint } from './seen';
import { front, inset, loft, loopsOf, printOf, rim, round, rowAt, type Row, rowsOf, type Section, sticker, UNITS } from './shape';
import { mount } from './settings';
import { studdedBottle, type Studs } from './studs';
import { surface } from './surface';
import { setJewelry, type Setting } from './setting';
import { dipped, mirror, type Dip, type Studio } from './studio';
import { tassels, type Trim } from './tassel';
import { Slosh } from './slosh';
import { FEW } from './thin';
import { lathe, profile } from './turned';

const { clamp } = THREE.MathUtils;

/** What each finish throws back from the front in the studio's light (batch.ts measures it). */
export const LIGHT = {
  satin: { lit: 0.82, shine: 0.01 },
  lacquer: { lit: 0.86, shine: 0.002 },
  // A mirror: the front of a flat one sees the dark room, a round one the lamps.
  metal: { lit: 0.42, shine: 0 },
  glass: { lit: 0.83, shine: 0.002 },
};

const satin = () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.23, metalness: 0, clearcoat: 0.085, clearcoatRoughness: 0.1, specularIntensity: 0.32, envMapIntensity: 0.5 });
const metal = () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.24, metalness: 1 });
const sheet = () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, metalness: 0, specularIntensity: 0.75, envMapIntensity: 0.42 });
export const print = () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, specularIntensity: 0.35, envMapIntensity: 0.55 });
export const FINISHES = { satin, metal, glass: sheet };

/** Millilitres from the shop's title. */
const sizeOf = (title: string) => Number(/([\d.]+)\s*ml/i.exec(title)?.[1] ?? 100);

/** Long, broken reflections under the neck can share the same ink as the name.
 * Only drop a cluster of horizontal streaks, keeping upright letters and their counters. */
export function clearShoulder(art: Art, body: Part): Art {
  if (art.kind !== 'ink' || labOf(art.color)[0] > 45) return art;
  const height = body.top - body.foot;
  const high = body.top - height * 0.19;
  const paths = art.path.match(/M[^M]+/g) ?? [];
  const marks = loopsOf(art.path).map((loop) => {
    const x = loop.map(([u]) => u);
    const y = loop.map(([, v]) => v);
    const w = Math.max(...x) - Math.min(...x);
    const h = Math.max(...y) - Math.min(...y);
    return { w, h, low: Math.min(...y), streak: Math.min(...y) > high && w > 3.5 * h };
  });
  // A few small glints can be shorter. Preserve dense facets and tall strokes.
  const neck = marks.filter((m) => m.low > body.top - height * 0.12);
  const small = neck.length <= 12 && neck.every((m) => m.h < body.width * 0.04) && neck.filter((m) => m.streak && m.w > body.width * 0.05).length >= 3;
  if (!small && marks.filter((m) => m.streak && m.w > body.width * 0.1).length < 3) return art;
  const limit = Math.min(...marks.filter((m) => m.streak).map((m) => m.low));
  const path = paths.filter((_, i) => {
    const m = marks[i]!;
    if (small && m.low > body.top - height * 0.12) return false;
    return m.low < limit || (!m.streak && m.h > body.width * 0.018);
  }).join('');
  return { ...art, path };
}

interface Mould {
  value: 'bear' | 'torso' | 'dress';
  face?: string;
  limbs?: string;
  small?: boolean;
}

/** The head lifts with the stopper. Paws and feet are moulded into the
 * reservoir, with a shallower relief on the miniature. */
function bear(mould: Mould, k: number, parent: THREE.Group, middle?: number) {
  const head = middle !== undefined;
  const small = !!mould.small;
  const color = new THREE.Color(head ? mould.face : mould.limbs);
  const dark = color.r < 0.04;
  const enamel = (light: number) => new THREE.MeshPhysicalMaterial({
    color: color.clone().multiplyScalar(light * 0.34),
    emissive: color.clone().multiplyScalar(light * 0.68),
    specularIntensity: dark ? 0.22 : 0.55, roughness: dark ? 0.18 : 0.33, envMapIntensity: 0.36,
  });
  const common = enamel(1);
  const recess = enamel(dark ? 0.45 : 0.78);
  const sphere = new THREE.SphereGeometry(1, 24, 16);
  const ring = new THREE.TorusGeometry(1, 0.12, 8, 32);
  const part = (x: number, y: number, z: number, w: number, h: number, d: number, inset = false, rim = false) => {
    const mesh = new THREE.Mesh(rim ? ring : sphere, inset ? recess : common);
    mesh.position.set(k * x, k * y - (middle ?? 0), k * z);
    mesh.scale.set(k * w, k * h, k * d);
    parent.add(mesh);
    return mesh;
  };
  if (head) {
    const center = small ? 3090 : 3130;
    for (const s of [-1, 1]) {
      const ear = small ? 3385 : 3455;
      part(s * 708, ear, 0, 252, 277, 167);
      part(s * 708, ear, 116, 174, 196, 69, true);
      part(s * 708, ear, 132, 192, 215, 176, false, true);
      part(s * 269, center + 113, 577, 74, 85, 54, true);
    }
    part(0, center - 215, 540, 488, 313, 252);
    part(0, center - 96, 774, 150, 98, 72, true);
    part(0, center - 325, 767, 14, 158, 17, true);
  } else {
    for (const s of [-1, 1]) {
      const x = small ? 436 : 568;
      const spread = small ? 0.82 : 1;
      part(s * x, 383, 403, 437 * spread, 383, 329);
      part(s * x, 385, 660, 304 * spread, 308, 92, true);
      part(s * x, 385, 689, 317 * spread, 320, 289, false, true);
      part(s * (small ? 616 : 738), small ? 1410 : 1510, small ? 151 : 226, 337 * spread, small ? 345 : 486, 357).rotation.z = -s * 0.24;
      part(s * (small ? 497 : 582), small ? 1220 : 1290, 500, 430 * spread, 295, 217).rotation.z = s * 0.42;
      for (const y of small ? [1160, 1300] : [1230, 1370]) part(s * (small ? 307 : 350), y, 668, 111, 16, 16, true).rotation.z = s * 0.32;
    }
  }
}

/** Sculpt the front and back independently, leaving the measured outline
 * unchanged. The cavity receives the same displacement as the outer glass. */
function sculptGlass(geometry: THREE.BufferGeometry, k: number, dress: boolean) {
  const p = geometry.getAttribute('position');
  const bell = (u: number, v: number) => Math.exp(-u * u - v * v);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i) / k);
    const y = p.getY(i) / k;
    const z = p.getZ(i) / k;
    const chest = bell((x - 325) / 293, (y - 2400) / (dress ? 350 : 440));
    const waist = bell((x - 165) / 149, (y - 1670) / 570);
    const hip = bell((x - 280) / 298, (y - 650) / 465);
    const groove = bell(x / 75, (y - 620) / 385);
    const delta = z > 0 ? chest * (dress ? 195 : 114) + waist * 38 + hip * 49 - groove * 16 : 84 * groove - 133 * hip - chest * 45;
    p.setZ(i, (z + delta * clamp(Math.abs(z) / 330, 0, 1)) * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function bottle(host: StageHost, item: PerfumeItem): Item {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const add = <T extends THREE.Object3D>(o: T, name = '', to: THREE.Object3D = group): T => {
    o.name = name;
    to.add(o);
    return o;
  };
  // `few`: this item's large pieces are thinned from so many triangles on (thin.ts), not from 24,000.
  const lean = (item as PerfumeItem & { few?: number }).few ?? FEW;
  const part = (kind: Part['kind']) => item.parts.find((p) => p.kind === kind);
  const k = clamp(item.heightCm ?? 12, 9, 15) / 10 / UNITS;
  const tight = lean < FEW ? k : undefined;
  const [body, base, collar, cap] = [part('body')!, part('base'), part('collar'), part('cap')!];
  const mould = (body as Part & { mould?: Mould }).mould;
  const model = (g: THREE.BufferGeometry) => mould && mould.value !== 'bear' ? sculptGlass(g, k, mould.value === 'dress') : g;
  // A photo taken from beside the front: the item stands turned by as many degrees. Solid items only.
  const yaw = THREE.MathUtils.degToRad((item as PerfumeItem & { yaw?: number }).yaw ?? 0);
  const dip = (item as PerfumeItem & { dip?: Dip }).dip;
  const roomOf = (p: Part) => (p as Part & { studio?: Studio }).studio;
  const isRound = item.footprint.value === 'round';
  const clear = item.glass.clear.value;
  /** Miniatures have no pump: a drop on the finger. */
  const roller = (cap as Part & { roller?: string }).roller;
  let ball: THREE.Mesh | undefined;
  const dab = !!roller || sizeOf(item.title) <= 7;

  // Depth: the photo cannot show it. A slab when it is wide, close to square when it is slim.
  const A = (Math.max(body.width, base?.width ?? 0) / 2) * k;
  const slim = clamp(0.42 * (2500 / body.width) ** 1.5, 0.4, 0.95);
  const studs = (item as PerfumeItem & { studs?: Studs }).studs;
  const D = studs ? studs.depth * 10 * k : isRound ? A : A * (item.footprint.value === 'oval' ? Math.max(0.56, slim) : slim);
  // `neck`: the half width the bottle's depth is measured from, when a cap was cut anew and the front must stay as fitted.
  const own = (body as Part & { neck?: number }).neck;
  const neck = own ? own * k : Math.min((Math.min(collar?.width ?? Infinity, cap.width) / 2) * k, A * 0.9);
  const across: Section = (a) => {
    const n = Math.min(neck, D * 0.95);
    const b = a >= neck ? n + ((a - neck) * (D - n)) / (A - neck) : (a * n) / neck;
    if (mould?.value === 'bear') {
      const b = a * 0.56;
      return { b, rx: a * 0.23, rz: b * 0.45 };
    }
    if (mould) return { b: a * 0.7, rx: a, rz: a * 0.7 };
    if (isRound) return round(a);
    if (item.footprint.value === 'oval') return { b, rx: a, rz: b };
    const r = Math.min(a, b, Math.min(A, D) * 0.2 + (A - a) * 0.9);
    return { b, rx: r, rz: r };
  };
  /** Caps and collars are round unless they are wider than the bottle is deep. */
  const small = (p: Part): [Section, boolean] => {
    const a = (p.width / 2) * k;
    const own = (p as Part & { side?: Side }).side;
    if (own) return [round, own.shape === 'round'];
    if (mould?.value === 'bear' && p === cap) return [(w) => ({ b: w * 0.8, rx: w, rz: w * 0.8 }), false];
    if (isRound || (p as Part & { round?: boolean }).round || a <= D * 1.04) return [round, true];
    return [(w) => ({ b: (w / a) * D * 0.94, rx: Math.min(w, D * 0.3), rz: Math.min((w / a) * D * 0.94, D * 0.3) }), false];
  };

  const look = (p: Part, isRound_: boolean, over: Partial<Look> = {}, side = 1): Look => {
    const seen = fillTexture(p.fill, side, clear && p === body);
    textures.push(seen);
    return { seen, round: isRound_, glow: isRound_ ? 0.86 : 0.63, ...LIGHT.lacquer, ...over };
  };
  const plain = (p: Part, isRound_: boolean): THREE.MeshPhysicalMaterial => {
    const m = p.material?.value;
    if (m === 'metal gold' || m === 'metal silver') return paint(metal(), look(p, isRound_, { ...LIGHT.metal, glow: p.kind === 'collar' ? 0.94 : isRound_ ? 0.9 : 0.93 }));
    if (m === 'clear') return paint(sheet(), look(p, isRound_, { ...LIGHT.glass, glow: 0.9, veil: (p as Part & { veil?: number }).veil ?? ('bands' in p.fill ? 0.93 : p.top - p.foot > p.width ? 0.72 : 0.9) }));
    return paint(satin(), look(p, isRound_));
  };
  const finish = (p: Part, round: boolean) => surface(plain(p, round), p, k);
  const solid = (rows: Row[], p: Part, m: THREE.Material, name: string, to: THREE.Object3D = group, few = lean) => {
    const cut = (p as Part & { carve?: Carve }).carve;
    const g = cut ? carved(rows, cut, k, p.top * k, p.foot * k) : loft(rows, { top: p.top * k, foot: p.foot * k }, { few, unit: few < FEW ? k : undefined });
    if ((cut?.value === 'hull' || cut?.value === 'gem') && cut.line) add(cutLines(g, cut.line, cut.strength), 'cut', to);
    if (yaw) g.rotateY(yaw);
    return add(new THREE.Mesh(p === body ? model(g) : g, m), name, to);
  };
  const lettering = (on: Part['kind'], rows: Row[], to: THREE.Object3D, y = 0) => {
    const jewelled: Part & Setting = part(on)!;
    if (jewelled.stones || jewelled.cabochons || jewelled.seal) setJewelry(jewelled, rows, to, k, y, textures);
    const art = item.art.filter((a) => a.on === on);
    const ink = printOf(clear && on === 'body' && !('bands' in body.fill) ? art.map((a) => clearShoulder(a, body)).filter((a) => a.path) : art, k);
    if (!ink) return;
    textures.push(ink.map);
    const g = sticker(ink, (x, h) => front(rows, x, h));
    if (on === 'body') model(g);
    g.translate(0, -y, 0);
    add(new THREE.Mesh(g, paint(print(), { seen: ink.map, glow: 0.4, ...LIGHT.satin })), 'letters', to).renderOrder = 3;
  };

  // The bottle.
  const rows = rowsOf(body, k, across);
  const top = body.top * k;
  const slosh = clear && !studs ? inside() : null;
  if (studs) studdedBottle(group, studs, k * 10, top, cap.foot * k);
  else if (!slosh) {
    solid(rows, body, finish(body, isRound), 'glass');
    if (base) solid(rowsOf(base, k, across), base, finish(base, isRound), 'base');
  }
  if (mould?.value === 'bear') bear(mould, k, group);
  mount(group, body, rows, k);
  // Separate side handles (trophy bottles, flasks): tubes along points in the item's own units.
  // `on: 'cap'`: part of the cap, and leaves with it.
  const rods = (to: THREE.Object3D, on?: string, down = 0) => {
    for (const rod of ((item as { rods?: { pts: number[][]; r: number; color: string; metal?: boolean; on?: string }[] }).rods ?? []).filter((r) => r.on === on)) {
      const path = new THREE.CatmullRomCurve3(rod.pts.map(([x, y, z = 0]) => new THREE.Vector3(x! * k, y! * k - down, z * k)));
      const skin = rod.metal ? metal() : satin();
      skin.color.set(rod.color);
      add(new THREE.Mesh(new THREE.TubeGeometry(path, 40, rod.r * k, 10), skin), 'handle', to);
    }
  };
  rods(group);
  lettering('body', rows, group);
  const trim = (body as Part & { tassels?: Trim }).tassels;
  const fringe = trim && tassels(trim, k, group);

  /** Clear glass: a shell, the liquid in it, and the thick foot. */
  function inside(): Slosh {
    const seen = look(body, isRound, LIGHT.glass);
    const graded = !!seen.seen.userData.banded;
    const foot = body.foot * k;
    const profile = chamber(item);
    const carve = (body as Part & { carve?: Carve }).carve;
    const shell = dipped(carve ? carved(rows, carve, k, top, foot) : model(loft(rows, { top, foot }, { foot: !base, few: lean, unit: tight })), dip, k);
    if ((carve?.value === 'hull' || carve?.value === 'gem') && carve.line) add(cutLines(shell, carve.line, carve.strength), 'cut');
    const border = profile?.glass ? fillTexture({ down: profile.glass, across: body.fill.across.map(() => [0, 0, 0] as [number, number, number]) }) : profile?.rim && fillTexture({ down: [[0, profile.rim]], across: body.fill.across });
    if (border) textures.push(border);
    const skin = (side: THREE.Side, veil: number) => Object.assign(paint(sheet(), { ...seen, seen: border && (side === THREE.BackSide || profile?.glass) ? border : seen.seen, glow: 0.9, veil }), { side });
    add(new THREE.Mesh(shell, skin(THREE.BackSide, 0.96)), 'far glass').renderOrder = 1;
    add(new THREE.Mesh(shell, mirror(surface(skin(THREE.FrontSide, 0.09), body, k), roomOf(body), k, textures)), 'glass').renderOrder = 2;
    // Matching changes in chroma on both sides suggest a broad untinted rim.
    const broad = (body.fill.levels ?? [body.fill.across]).some((strips) =>
      [0, 8].every((i) => Math.hypot(strips[i]![1], strips[i]![2]) > 18),
    );
    const wall = broad ? Math.min(A * 0.135, D * 0.24) : clamp(Math.min(A, D) * 0.08, 0.01, 0.03);
    // A sudden loss of colour above the foot marks the bottom of the liquid
    // even when the fitter has included some solid glass in the body.
    const chroma = body.fill.down.map(([, color]) => Math.hypot(...labOf(color).slice(1)));
    const end = body.fill.down.find(([t], i) => i > 0 && t > 700 && t < 940 && chroma[i - 1]! - chroma[i]! > 16 && chroma.slice(i).every((c) => c < 20));
    const floor = profile ? profile.value[0]![0] * k : end ? top - (top - foot) * end[0] / 1000 : foot + (base ? 0.004 : Math.min(0.05, (top - foot) * 0.05));
    const ceiling = profile ? profile.value.at(-1)![0] * k : top - Math.max(0.012, wall * 0.6);
    const cavity = profile ? innerRows(rows, wall, k, profile) : inset(rows, wall, floor, ceiling);
    if (base) {
      const low = rowsOf(base, k, across);
      // A tall, nearly colourless slab shows the table and the reflected cavity.
      // The rounded-box ray tracer can't follow a curved or tapered foot.
      if (!('bands' in base.fill) && item.footprint.value === 'rectangular' && base.top - base.foot >= 320 && base.fill.down.every(([, color]) => labOf(color)[0] > 70)) {
        const worn = fillTexture(base.fill, 0.5);
        textures.push(worn);
        const corner = Math.min(A, D) * 0.2;
        const tint = colorAt(body.fill, 900);
        solid(low, base, clearBase({ half: [A, D], corner, bottom: 0, floor: foot, wall, tint: tint.getHex(), seen: worn }), 'base');
      } else solid(low, base, paint(sheet(), look(base, isRound, { ...LIGHT.glass, glow: 0.87, heel: !('bands' in base.fill) })), 'base');
    }
    const found = item.glass.liquid;
    const at = found && found.confidence >= 0.35 && found.at * k < ceiling - 0.01 ? found.at * k : floor + (ceiling - floor) * 0.92;
    // Points spread evenly through the cavity.
    const drops: THREE.Vector3[] = [];
    for (let i = 1; drops.length < 320 && i < 4000; i++) {
      const y = floor + (ceiling - floor) * ((i * 0.61803399) % 1);
      const r = rowAt(cavity, y);
      const [x, z] = [(((i * 0.75487767) % 1) * 2 - 1) * A, (((i * 0.56984029) % 1) * 2 - 1) * D];
      const [u, w] = [Math.max(0, Math.abs(x) - r.a + r.rx) / r.rx, Math.max(0, Math.abs(z) - r.b + r.rz) / r.rz];
      if (u * u + w * w < 1) drops.push(new THREE.Vector3(x + r.c, y, z));
    }
    const s = new Slosh(drops, drops.filter((d) => d.y < at).length / drops.length);
    const bend = profile?.bend && new THREE.Vector2(...profile.bend).multiplyScalar(k);
    const tube = { bend, x: rows.at(-1)!.c, r: dab ? 0 : Math.min(0.009, A * 0.06) * (profile?.tube ?? 1), from: floor + 0.012, to: ceiling };
    add(new THREE.Mesh(dipped(model(loft(cavity, { top, foot }, { few: lean, unit: tight })), dip, k), content(s.uniforms, { seen: seen.seen, round: isRound, graded, line: (top - at) / (top - foot), depth: D - wall, inset: wall / (2 * A), wall, floor, tube, tubeColor: profile?.tubeColor, ...(found?.edge && { edge: { ...found.edge, width: found.edge.width * k, bow: found.edge.bow * k, half: A, ...(found.edge.floor && { floor: { ...found.edge.floor, at: found.edge.floor.at * k, bow: found.edge.floor.bow * k } }) } }) })), 'liquid');
    return s;
  }

  // Collar, neck, nozzle and cap.
  const seat = cap.foot * k;
  const [capShape, capRound] = small(cap);
  const capRows = rowsOf(cap, k, capShape);
  const capH = (cap.top - cap.foot) * k;
  const middle = seat + capH / 2;
  // A cap that leans has its nozzle under its middle, not under its lowest corner.
  const stand = (cap as Part & { stand?: [x: number, y: number] }).stand;
  const c = stand ? stand[0] * k : capRows[0]!.c;
  if (collar && !studs) {
    const [shape, r] = small(collar);
    const band = rowsOf(collar, k, shape);
    mount(group, collar, band, k);
    solid(band, collar, finish(collar, r), 'collar');
    lettering('collar', band, group);
  }
  // Pieces with an outline of their own beside the neck: a leaf, a seal, a plate.
  // `puff`: rounded front and back from its flat outline. `piece`: it wears its own picture (skin.ts).
  const extras = (to: THREE.Object3D, on: string | undefined, down = 0) => {
    for (const p of ((item as PerfumeItem & { extras?: (Part & { z?: number; on?: string; puff?: Puff; piece?: boolean })[] }).extras ?? []).filter((e) => e.on === on)) {
      const few = lean / (item as unknown as { extras: Part[] }).extras.length;
      const m = p.puff ? add(new THREE.Mesh(puff(p.path, p.puff, k, p, few), finish(p, false)), 'collar', to) : solid(rowsOf(p, k, round), p, finish(p, false), 'collar', to, few);
      m.position.set((p.z ?? 0) * k * Math.sin(yaw), -down, (p.z ?? 0) * k * Math.cos(yaw));
      m.userData.piece = !!p.piece;
    }
  };
  extras(group, undefined);
  const bare = cap.material?.value === 'none' || !!cap.atomizer?.value;
  const pump = new THREE.Group();
  let shiny: THREE.Material = cap.material?.value === 'metal gold' || collar?.material?.value === 'metal gold' ? Object.assign(steel(), { color: new THREE.Color(0xc9a45c) }) : steel();
  let pumpAt = 0;
  let pumpOut = 0;
  let travel = 0.034;
  let clearAt = 0;
  let capGroup: THREE.Group | null = null;

  // A visible spray opening fixes the direction of both the button and the mist.
  const jet = (cap as Part & { jet?: { y: number; radius: number; color: string } }).jet;
  const aim = jet ? new THREE.Vector3(0, AIM.y, 1).normalize() : AIM;
  const hole = (y: number, out: number) => {
    const radius = jet ? jet.radius * k : 0.016;
    const trim = jet ? lacquer(new THREE.Color(jet.color).getHex()) : shiny;
    const h = add(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.012, 20), trim), '', pump);
    h.position.set(c + aim.x * out, y, aim.z * out);
    h.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(aim.x, 0, aim.z).normalize());
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.014, 12), new THREE.MeshBasicMaterial({ color: 0x020203 })), '', h);
    if (jet) h.children[0]!.scale.setScalar(Math.min(1.45, radius / 0.012));
    [pumpAt, pumpOut] = [y, out];
  };

  if (bare) {
    // No cap: what stands on the neck is the nozzle.
    solid(capRows, cap, finish(cap, capRound), 'nozzle', pump);
    const y = jet ? jet.y * k : seat + capH * 0.72;
    const r = rowAt(capRows, y);
    hole(y, (jet ? r.b : Math.min(r.a, r.b)) - 0.001);
    travel = Math.min(0.034, capH * 0.2);
  } else {
    const g = (capGroup = new THREE.Group());
    const own = capRows.map((r) => ({ ...r, y: r.y - middle }));
    const skin = mirror(finish(cap, capRound), roomOf(cap), k, textures, middle / k);
    const cut = (cap as Part & { carve?: Carve }).carve;
    const block = cut ? carved(capRows, cut, k, cap.top * k, cap.foot * k).translate(0, -middle, 0) : loft(own, { top: capH / 2, foot: -capH / 2 }, { foot: false, few: lean, unit: tight });
    if ((cut?.value === 'hull' || cut?.value === 'gem') && cut.line) add(cutLines(block, cut.line, cut.strength), 'cut', g);
    if (yaw) block.rotateY(yaw);
    add(new THREE.Mesh(dipped(block, dip, k, middle / k), skin), 'cap', g);
    extras(g, 'cap', middle);
    rods(g, 'cap', middle);
    if (mould?.value === 'bear') bear(mould, k, g, middle);
    mount(g, cap, capRows, k, middle);
    lettering('cap', capRows, g, middle);
    // Hollow, so the nozzle fits and it can be seen from under.
    const low = capRows.filter((r) => r.y < seat + capH * 0.8);
    // `bore`: its own hollow, half width, where a slanted outline leaves no straight one.
    const hollowed = (cap as Part & { bore?: number }).bore;
    const bore = hollowed ? hollowed * k : Math.max(0.02, Math.min(...low.map((r) => Math.min(r.a - Math.abs(r.c - c), r.b))) - 0.014);
    const deep = capH * 0.8;
    const hollow = [0, deep].map((y): Row => ({ y: y - capH / 2, c, a: bore, b: bore, rx: bore, rz: bore }));
    const dark = lacquer(colorAt(cap.fill, 900).multiplyScalar(0.35).getHex());
    if (cap.material?.value !== 'clear') {
      add(new THREE.Mesh(loft(hollow, { top: 1, foot: 0 }, { foot: false, inward: true }), dark), 'cap inside', g);
      add(new THREE.Mesh(dipped(rim({ ...own[0]! }, { ...hollow[0]!, y: own[0]!.y }, 1), dip, k, middle / k), skin), 'cap edge', g);
    }
    group.add(g);
    // The neck, then what sprays: both fit in the cap.
    // `pump`: the measured pump of a clear cap, in fitted units, instead of one made to fit.
    const real = (cap as Part & { pump?: { ring: number; lip: number; r: number; from: number; to: number; foot?: number; x?: number; color?: string; silver?: boolean } }).pump;
    // Polished silver that stays silver in a dark room: the bright and dark streaks of a mirror finish are its own.
    if (real?.silver) {
      const strip = streaks();
      textures.push(strip);
      shiny = new THREE.MeshPhysicalMaterial({ map: strip, metalness: 0.25, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.15 });
    } else if (real?.color) shiny = lacquer(new THREE.Color(real.color).getHex());
    const ring = real ? real.ring * k : bore * 0.86;
    const lip = real ? real.lip * k : (stand ? stand[1] * k : seat) + Math.min(0.075, deep * 0.32);
    // Below the seat the fitted collar or glass already covers the neck.
    // Extending the metal core through it creates a dark mirror at the shoulder.
    const from = real?.foot ? real.foot * k : stand ? stand[1] * k : seat;
    if (roller) {
      const r = ring * 0.65;
      const socket = lathe(profile([[0, from], [ring, from], [ring, lip, 0.004], [r * 0.96, lip], [r, lip - 0.3 * r]]));
      add(new THREE.Mesh(socket, lacquer(0xe7e4de)), 'neck').position.x = c;
      ball = add(new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), lacquer(new THREE.Color(roller).getHex())), 'roller');
      ball.position.set(c, lip - 0.29 * r, 0);
      clearAt = lip + r - seat;
    } else if (dab) {
      add(new THREE.Mesh(lathe(profile([[ring * 0.4, from], [ring * 0.86, from], [ring * 0.86, lip, 0.004], [ring * 0.42, lip, 0.004], [ring * 0.4, from]])), shiny), 'neck').position.x = c;
      add(new THREE.Mesh(new THREE.CircleGeometry(ring * 0.42, 32), new THREE.MeshBasicMaterial({ color: 0x08080a })), '').position.set(c, lip - 0.012, 0);
      group.children.at(-1)!.rotation.x = -Math.PI / 2;
      clearAt = lip - seat + 0.02;
    } else {
      add(new THREE.Mesh(lathe(profile([[ring, from], [ring, lip, 0.006], [ring * 0.72, lip + 0.003, 0.004], [0.0001, lip + 0.003]])), shiny), 'neck').position.x = c;
      const r = real ? real.r * k : Math.min(0.084, bore * 0.64);
      const y0 = real ? real.from * k : lip + Math.min(0.034, deep * 0.12);
      const y1 = real ? real.to * k : Math.min(y0 + 0.11, seat + deep - 0.008);
      travel = (y0 - lip) * 0.95;
      add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.38, r * 0.38, y0 - lip + 0.02, 20), shiny), '', pump).position.set(c, (y0 + lip) / 2, 0);
      const e = (y1 - y0) * 0.14;
      const nozzle = add(new THREE.Mesh(lathe(profile([[0.0001, y0], [r, y0, e * 0.5], [r, y1, e], [r * 0.72, y1 + 0.002, e * 0.6], [0.0001, y1 - e * 0.5]])), cap.material?.value === 'black plastic' ? lacquer(0x10131f) : shiny), 'nozzle', pump);
      nozzle.position.x = c;
      hole(y0 + (y1 - y0) * 0.55, r - 0.001);
      clearAt = y1 - seat + 0.02;
    }
  }
  if (!dab) group.add(pump);

  const capR = Math.max(mould?.value === 'bear' ? 960 * k : 0, ...capRows.map((r) => Math.max(r.a + Math.abs(r.c), r.b)));
  const beside = A + capR + 0.06;
  const reach = new CANNON.Vec3(0, top / 2, 0);
  const closure = new Closure(host, {
    cap: capGroup && { group: capGroup, r: capR, h: capH, seat },
    pump: dab ? null : { group: pump, at: pumpAt, out: pumpOut, aim, travel },
    walls: [
      [isRound ? new CANNON.Cylinder(A, A, top, 20) : new CANNON.Box(new CANNON.Vec3(A * 0.97, top / 2, D * 0.97)), reach],
      [new CANNON.Cylinder(0.08, 0.08, Math.max(0.05, seat + clearAt - top), 12), new CANNON.Vec3(0, (top + seat + clearAt) / 2, 0)],
    ],
    clear: clearAt,
    beside,
    reach: beside + 0.08,
    onSpray: (dt) => slosh && (slosh.fill = Math.max(0.3, slosh.fill - 0.012 * dt)),
  });
  closure.press.position.x = c;
  group.add(closure.press);
  const width = 2 * A + 0.36;
  const back = clamp((1.2 * width) / (2 * (beside + capR)), 0.6, 0.84);

  return {
    name: 'bottle',
    group,
    frame: { width, height: UNITS * k },
    small: dab ? [] : [pump],
    room: () => (closure.cap === 'on' || closure.cap === 'none' ? 1 : back),
    middle: () => 0,
    step(dt, feel) {
      slosh?.step(dt, feel);
      fringe?.step(dt, feel);
      closure.step(dt);
    },
    sync() {
      closure.sync();
      slosh?.sync();
    },
    busy: () => closure.busy() || !!slosh?.busy() || !!fringe?.busy(),
    grab(hit) {
      if (ball && hit.object === ball) {
        const sphere = ball;
        const start = sphere.rotation.clone();
        return { move(_, dx, dy) { sphere.rotation.set(start.x + dy / 22, start.y + dx / 22, 0); } };
      }
      return fringe?.grab(hit) ?? closure.grab(hit);
    },
    nudge: () => closure.nudge(),
    hint: () => closure.hint(),
    actions: () => closure.actions(),
    act: (id, down) => closure.act(id, down),
    state: () => ({ ...closure.state(), fill: slosh?.fill ?? null, surfaceTilt: slosh?.tilt ?? 0 }),
    dispose() {
      closure.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

/** Light and dark round a polished metal turning, as a small picture that repeats once round. */
function streaks(): THREE.DataTexture {
  const stops = [0.95, 0.55, 0.98, 1, 0.7, 0.3, 0.8, 0.98, 0.6, 0.9, 1, 0.45, 0.35, 0.85, 1, 0.6], n = 128;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const at = (i / n) * stops.length, j = Math.floor(at), t = at - j, e = t * t * (3 - 2 * t);
    const v = 235 * (stops[j]! * (1 - e) + stops[(j + 1) % stops.length]! * e);
    data.set([v * 0.97, v * 0.98, v, 255], i * 4);
  }
  const map = new THREE.DataTexture(data, n, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
