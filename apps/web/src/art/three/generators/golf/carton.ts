import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Item, StageHost } from '../../stage';
import { dozen } from './dozen';
import { finish, printFaces, type Fitted } from './finish';

const { clamp, smoothstep } = THREE.MathUtils;

export function carton(host: StageHost, item: Fitted): Item {
  const group = new THREE.Group(), lid = new THREE.Group();
  group.add(lid);
  const { model } = item;
  const { yaw, width, depth } = model.camera!;
  const [sheet, , ridge] = model.atlas!;
  const h = model.heightCm.value / 10, d = depth * h, w = width * h;
  const sign = Math.sign(yaw);
  const frame = { width: Math.hypot(w, d), height: h };
  const { material, dispose } = finish(item);
  const stock = new THREE.MeshStandardMaterial({ color: model.back.value, roughness: 0.54 });
  // Each exterior plane gets its own flat coordinates in the wrapper.
  function wrap(g: THREE.BufferGeometry) {
    const p = g.attributes.position!, normal = g.attributes.normal!, uv = g.attributes.uv!;
    for (let i = 0; i < p.count; i++) {
      const side = normal.getX(i) * sign > normal.getZ(i);
      const arc = side ? sign * (d / 2 - p.getZ(i)) : p.getX(i) - sign * w / 2;
      uv.setXY(i, (ridge + arc * model.atlas![1] / h) / sheet, 1 - p.getY(i) / h);
    }
    g.setAttribute('seen', uv);
    printFaces(g, (nx, nz) => nz > 0.55 || nx * sign > 0.55);
  }
  if (model.shape === 'receiver') {
    const body = new RoundedBoxGeometry(w, h, d, 6, d * 0.115).translate(0, h / 2, 0);
    wrap(body);
    group.add(new THREE.Mesh(body, [material, stock]));
    return {
      name: 'receiver', group, frame, dispose, step() { }, sync() { }, busy: () => false, grab: () => null,
      nudge() { }, hint: () => '', actions: () => [], act() { }, state: () => ({})
    };
  }
  const lining = new THREE.MeshStandardMaterial({ color: 0xe2dfd5, roughness: 0.75 });
  const sleeve = new THREE.MeshStandardMaterial({ color: model.base, roughness: 0.42 });
  const wall = model.dozen ? 0.005 : 0.008;
  function panel(parent: THREE.Group, x: number, y: number, z: number, a: number, b: number, c: number, mat: THREE.Material, printed = false) {
    const g = new THREE.BoxGeometry(a, b, c);
    g.translate(x, y, z);
    if (printed) wrap(g);
    parent.add(new THREE.Mesh(g, printed ? [material, mat] : mat));
  }
  const lip = d * 0.995;
  // Opt-in: real sleeves and balls inside, print outside only and on the far side too (its wrapper repeats the near side).
  const full = model.dozen;
  function outside(mesh: THREE.Mesh, s: number) {
    const g = mesh.geometry, p = g.attributes.position!, uv = g.attributes.uv!;
    if (s !== sign) for (let i = 0; i < p.count; i++) uv.setX(i, (ridge + sign * (d / 2 + p.getZ(i)) * model.atlas![1] / h) / sheet);
    printFaces(g, nx => nx * s > 0.55);
    mesh.material = [material, stock, lining];
    const inner = g.groups[1]!, idx = g.getIndex()!, n = g.attributes.normal!, out: number[] = [], into: number[] = [];
    for (let i = inner.start; i < inner.start + inner.count; i++) (n.getX(idx.getX(i)) * s < -0.55 ? into : out).push(idx.getX(i));
    g.setIndex([...Array.from({ length: inner.start }, (_, i) => idx.getX(i)), ...out, ...into]);
    g.clearGroups(); g.addGroup(0, inner.start, 0); g.addGroup(inner.start, out.length, 1); g.addGroup(inner.start + out.length, into.length, 2);
  }
  panel(lid, 0, h / 2, (d - wall) / 2, w, h, wall, lining, true);
  for (const s of [-1, 1]) {
    panel(lid, s * (w - wall) / 2, h / 2, (d - lip - wall) / 2, wall, h, lip - wall, stock, true);
    if (full) outside(lid.children[lid.children.length - 1] as THREE.Mesh, s);
    panel(lid, 0, h / 2 + s * (h - wall) / 2, (d - lip - wall) / 2, w - 2 * wall, wall, lip - wall, stock);
  }
  const inset = wall * 1.35;
  const a = w - 2 * inset, b = h - 2 * inset, c = d - 3 * wall;
  panel(group, 0, h / 2, (-d + wall) / 2, a, b, wall, stock);
  for (const s of [-1, 1]) {
    panel(group, s * (a - wall) / 2, h / 2, -wall / 2, wall, b, c, full ? stock : lining);
    panel(group, 0, h / 2 + s * (b - wall) / 2, -wall / 2, a - 2 * wall, wall, c, full ? stock : lining);
  }
  const pitch = (a - 2 * wall) / 4;
  const inside = full && dozen(group, full, { wide: a - 2 * wall, low: h / 2 - b / 2 + wall, high: h / 2 + b / 2 - wall, front: -wall / 2 + c / 2, back: (-d + wall) / 2 + wall / 2 });
  if (!full) for (let i = 0; i < 4; i++) panel(group, (i - 1.5) * pitch, h / 2, -wall / 2, pitch - 0.004, b - 2 * wall, c, sleeve);

  // Lift clear of the tray before moving the lid aside.
  const path = (t: number) => full ? new THREE.Vector3(sign * w * 1.06 * smoothstep(t, 0.3, 0.8), 0, d * 1.12 * (smoothstep(t, 0, 0.3) - smoothstep(t, 0.8, 1))) : new THREE.Vector3(sign * w * 1.06 * smoothstep(t, 0.4, 1), 0, d * 1.12 * smoothstep(t, 0, 0.4));
  let t = 0, velocity = 0, target = 0, held = false;
  const aim = (v: number) => {
    target = v;
    if (host.reduced) { t = v; velocity = 0; }
    host.changed();
  };
  const toggle = () => aim(target > 0.5 ? 0 : 1);
  return {
    name: 'carton', group, frame,
    room: () => 1 - 0.47 * smoothstep(t, 0.25, 0.95), middle: () => path(t).applyQuaternion(group.quaternion).x / 2,
    step(dt) {
      velocity += ((target - t) * 270 - velocity * 31) * dt;
      t = clamp(t + velocity * dt, 0, 1);
      if (Math.abs(target - t) < 0.0005 && Math.abs(velocity) < 0.005) { t = target; velocity = 0; }
    },
    sync: () => lid.position.copy(path(t)),
    busy: () => held || t !== target || velocity !== 0,
    grab(hit) {
      if (hit.object.parent !== lid) return null;
      held = true;
      const start = t;
      const follow = host.follow(q => path(q).applyQuaternion(group.quaternion), t, 0, 1);
      return {
        move: (_, dx, dy) => { target = follow(dx, dy); },
        end(tap) { held = false; aim(tap ? Number(start < 0.5) : Number(target > 0.5)); },
      };
    },
    nudge() { }, hint: () => '', actions: () => [{ id: 'lid', label: target ? 'Close box' : 'Open box' }],
    act(id, down) { if (id === 'lid' && down) toggle(); },
    state: () => ({ lid: t }), dispose: () => { inside?.dispose(); dispose(); },
  };
}
