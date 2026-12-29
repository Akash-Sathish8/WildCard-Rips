import { creased } from '../../crease';
import { putter } from './putter';
import { meshItem } from './mesh';
import { fitted as solids } from './fitted';
import { bag } from './bag';
import { optics } from './optics';
import * as THREE from 'three';
import type { GolfItem, GolfShape } from '../../../../../scripts/three-fit/schema-golf';
import type { Item, StageHost } from '../../stage';
import { loft, loopsOf, round, rowsOf, type Row, UNITS } from '../shape';
import { board } from './board';
import { kit, kitOf } from './kit';
import { carton } from './carton';
import { finish, printFaces, type Fitted } from './finish';
import { marker } from './marker';
import { tripod } from './tripod';
import { club } from './club';
import { instrument } from './instrument';
import { Assembly } from './solid';
import { watch } from './watch';

export function kindOf(item: GolfItem): GolfShape | null {
  return (item.category === 'golf' || kitOf(item)) && !item.flags.length ? item.model?.shape ?? null : null;
}

export function generatorFor(item: GolfItem): ((host: StageHost) => Item) | null {
  if (!kindOf(item) || !item.model) return null;
  if (kitOf(item)) return () => kit(item);
  const fitted = { ...item, model: item.model };
  if (fitted.model.mesh) return () => meshItem(fitted.id, fitted.model.mesh!, fitted.model.back.value);
  if (fitted.model.shape === 'fitted') return host => solids(fitted, host);
  if (fitted.model.equipment) return host => {
    const a = new Assembly(fitted);
    if (['driver','wedge'].includes(fitted.model.shape)) club(a);
    else if(fitted.model.shape==='optics') optics(a);
    else if(fitted.model.shape==='bag') bag(a);
    else if(fitted.model.shape==='putter') putter(a);
    else instrument(a);
    return a.build(host);
  };
  return host => fitted.model.camera ? carton(host, fitted) : fitted.model.shape === 'watch' ? watch(fitted) : device(host, fitted);
}

function pierced(path: string, height: number, depth: number, width: number, sockets?: Fitted['model']['sockets']) {
  const [outer, ...inner] = loopsOf(path).map(loop => loop.map(([x, y]) =>
    new THREE.Vector2(x, y).multiplyScalar(height / UNITS)));
  const shape = new THREE.Shape(outer);
  shape.holes = inner.map(l => new THREE.Path(l));
  for (const [x, y, rx, ry] of sockets ?? []) {
    const recess = new THREE.Path();
    recess.absellipse((x - 0.5) * width, (1 - y) * height, rx * width, ry * height, 0, 2 * Math.PI, false, 0);
    shape.holes.push(recess);
  }
  const bevel = Math.min(0.004, depth * 0.028);
  return new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel, bevelSegments: 3, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel,
  }).translate(0, 0, bevel - depth / 2);
}

/** One outline all the way through, its edges rounded to `r`: for housings the row-by-row loft leaves pointed at the ends. */
function slab(path: string, height: number, depth: number, r: number) {
  const shape = new THREE.Shape(loopsOf(path)[0]!.map(([x, y]) => new THREE.Vector2(x, y).multiplyScalar(height / UNITS)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * r, bevelSegments: 7, bevelThickness: r, bevelSize: r, bevelOffset: -r }).translate(0, 0, r - depth / 2);
  const out = creased(g, 0.7);
  if (out !== g) g.dispose();
  return out;
}

/** Short rigid ferrule and lanyard. The narrower tabs loop front-to-back. */
function hanger(group: THREE.Group, y: number, length: number, tab: boolean) {
  const material = new THREE.MeshStandardMaterial({ color: tab ? 0xd2d2d3 : 0x252528, roughness: 0.55 });
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(length * (tab ? 0.24 : 0.16), length * (tab ? 0.35 : 0.18), length * 0.48, 32), material);
  stem.position.y = y + length * 0.24;
  group.add(stem);
  const radius = length * (tab ? 0.16 : 0.048);
  const curve = new THREE.CatmullRomCurve3([[-0.07, 0.48], [-0.13, 0.79], [0, 0.95], [0.13, 0.79], [0.07, 0.48]]
    .map(([x, t]) => new THREE.Vector3(x! * length, t! * length, 0)));
  if (tab) {
    const tabWidth = length * 0.44;
    const strap = new THREE.Mesh(new THREE.TorusGeometry(length * 0.28, radius * 0.52, 10, 32), material);
    strap.rotation.y = Math.PI / 2;
    strap.scale.z = tabWidth / (radius * 1.04);
    strap.position.y = y + length * 0.7;
    group.add(strap);
  } else {
    const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, radius, 10), material);
    cord.position.y = y;
    group.add(cord);
  }
}

function tower(item: Fitted, h: number, material: THREE.Material, shell: THREE.Material) {
  const { yaw, pitch, roll, focal, scale, x, y, width, radius, rim, depth, topVisible, aspect } = item.model.prism!;
  const rows: Row[] = [];
  function level(v: number, inset: number) {
    const a = h * (width / 2 - inset), r = h * (radius - inset);
    rows.push({ y: v * h, c: 0, a, b: h * (depth / 2 - inset), rx: r, rz: r });
  }
  for (let j = 0; j <= 6; j++) {
    const angle = j * Math.PI / 12;
    level(rim * (1 - Math.cos(angle)), rim * (1 - Math.sin(angle)));
  }
  for (let j = 1; j < 20; j++)level(rim + (1 - 2 * rim) * j / 20, 0);
  for (let j = 6; j >= 0; j--) {
    const angle = j * Math.PI / 12;
    level(1 - rim * (1 - Math.cos(angle)), rim * (1 - Math.sin(angle)));
  }
  const g = loft(rows, { top: h, foot: 0 });
  const p = g.attributes.position!, uv = g.attributes.uv!;
  const view = new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, yaw, roll, 'YXZ')).invert();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).divideScalar(h);
    if (!topVisible && v.x <= -width / 2 + radius + 1e-6 && v.z >= depth / 2 - radius - 1e-6) {
      const dx = v.x + width / 2 - radius, dz = v.z - depth / 2 + radius;
      const ratio = 1 - (radius - 0.016) / Math.hypot(dx, dz);
      v.x += 0.016 - radius + dx * (ratio - 1);
      v.z -= 0.016 - radius - dz * (ratio - 1);
      p.setX(i, v.x * h);
      p.setZ(i, v.z * h);
    }
    v.y -= 0.5;
    v.applyQuaternion(view);
    const k = focal / (focal / scale - v.z);
    uv.setXY(i, 0.5 + (x + v.x * k) / aspect, 0.5 - y - v.y * k);
  }
  g.setAttribute('seen', uv);
  printFaces(g, (nx, nz, ny) => (topVisible && ny > 0.7) || (Math.abs(ny) < 0.71 && nx < 0.29 && nz > -0.29));
  return new THREE.Mesh(g, [material, shell]);
}

// Discard redundant rings on long straight walls. Keep the end bevels
// and bound the change at either silhouette by a fraction of a millimetre.
function simplifyRows(rows: Row[], tolerance: number): Row[] {
  if (rows.length < 8) return rows;
  const keep = new Set([0, 1, 2, rows.length - 3, rows.length - 2, rows.length - 1]);
  const split = (lo: number, hi: number) => {
    const a = rows[lo]!, b = rows[hi]!;
    let worst = tolerance, pivot = -1;
    for (let i = lo + 1; i < hi; i++) {
      const p = rows[i]!;
      const t = (p.y - a.y) / (b.y - a.y);
      const delta = (key: 'c' | 'a' | 'b' | 'rx' | 'rz') => Math.abs(p[key] - THREE.MathUtils.lerp(a[key], b[key], t));
      const error = Math.max(delta('c') + delta('a'), delta('b'), delta('rx'), delta('rz'));
      if (error > worst) { worst = error; pivot = i; }
    }
    if (pivot < 0) return;
    keep.add(pivot);
    split(lo, pivot);
    split(pivot, hi);
  };
  split(2, rows.length - 3);
  return rows.filter((_, i) => keep.has(i));
}

function device(host: StageHost, item: Fitted): Item {
  const group = new THREE.Group();
  const { model, view } = item;
  const [x, y, r, b] = view.box;
  const height = model.heightCm.value / 10;
  const width = height * (r - x) / (b - y);
  const depth = model.depthCm.value / 10;
  const { material, seen, dispose } = finish(item);
  if (model.fork?.pivot) return marker(host, item, group, material, width, height, depth, dispose);
  const shell = new THREE.MeshStandardMaterial({ color: model.back.value, roughness: 0.48 });
  const monitor = model.shape === 'monitor';
  const speaker = model.shape === 'speaker';
  const join = item.split.join ?? 0;
  const hole = model.fork || model.outline?.includes('ZM');
  const rows = model.prism || hole || model.sockets ? [] : rowsOf({ path: model.outline!, foot: model.stand ? UNITS * (1 - model.stand.join) : 0, top: UNITS * (1 - join) }, height / UNITS, a => {
    if (speaker) return round(a);
    if (model.shape === 'loop speaker') return { b: Math.min(depth / 2, a), rx: a, rz: Math.min(depth / 2, a) };
    const radius = Math.min(a, depth * (monitor ? 0.19 : 0.22));
    return { b: depth / 2, rx: radius, rz: radius };
  });
  // The ceiling unit has a raked underside. Keep its optical strip upright.
  if (model.shape === 'overhead') for (const row of rows) {
    row.b *= 0.56 + 0.44 * Math.min(1, row.y / (height * 0.46));
    row.rz = Math.min(row.b, row.rz);
  }
  if (join) hanger(group, height * (1 - join), height * join, model.shape === 'badge speaker');
  const layer = model.sockets ? 0.06 : depth;
  let g: THREE.BufferGeometry;
  if (model.prism) {
    group.add(tower(item, height, material, shell));
    return {
      name: 'tower', group, frame: { width: Math.SQRT2 * depth, height }, dispose, step() { }, sync() { }, busy: () => false, grab: () => null,
      nudge() { }, hint: () => '', actions: () => [], act() { }, state: () => ({})
    };
  }
  if (item.skin?.slab) {
    g = slab(model.outline!, height, depth, item.skin.slab * depth);
  } else if (hole || model.sockets) {
    g = pierced(model.outline!, height, layer, width, model.sockets).translate(0, 0, (depth - layer) / 2);
  } else {
    g = loft(simplifyRows(rows, 0.00052 * height), { top: height, foot: 0 });
  }
  if (model.sockets) {
    const block = pierced(model.outline!, height, depth - layer, width).translate(0, 0, -layer / 2);
    printFaces(block, (_, nz) => nz > 0.95);
    group.add(new THREE.Mesh(block, [new THREE.MeshStandardMaterial({ color: 0x101010 }), shell]));
  }
  g.setAttribute('seen', g.attributes.uv!);
  const p = g.attributes.position!;
  if (model.fork) {
    shell.metalness = 0.48;
    shell.color.set(0x696971);
    for (let i = 0; i < p.count; i++) {
      const v = p.getY(i) / height;
      const t = THREE.MathUtils.smoothstep(v, 0, 1 - model.fork.gap + 0.06);
      p.setZ(i, p.getZ(i) * (0.17 + 0.83 * t));
    }
    g.computeVertexNormals();
  }
  for (let i = 0; i < p.count; i++) g.attributes.seen!.setXY(i, 0.5 + p.getX(i) / width, 1 - p.getY(i) / height);
  printFaces(g, (_, nz) => item.skin?.rear || nz > (hole ? 0.25 : 0.1));
  const body = new THREE.Mesh(g, [material, shell]);
  body.name = 'housing';
  group.add(body);
  if (model.shape === 'board') return board(group, body, width, height, depth, seen, dispose);
  if (model.fork) return marker(host, item, group, material, width, height, depth, dispose);
  if (model.stand) return tripod(host, item, group, { width, height }, material, dispose);
  return {
    name: model.shape, group, frame: { width: Math.hypot(width, depth), height },
    step() { }, sync() { }, busy: () => false, grab: () => null, nudge() { },
    hint: () => '', actions: () => [], act() { }, state: () => ({}), dispose,
  };
}
