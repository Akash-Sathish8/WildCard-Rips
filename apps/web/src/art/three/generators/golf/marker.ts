import * as THREE from 'three';
import type { Item, StageHost } from '../../stage';
import { foldingFork } from './fork';
import { lathe, profile } from '../turned';
import { printFaces, type Fitted } from './finish';

/** The marker lifts off its seat before being brought alongside the handle. */
export function marker(host: StageHost, item: Fitted, group: THREE.Group, material: THREE.Material, width: number, height: number, depth: number, dispose: () => void): Item {
  const radius = item.model.fork!.disc * height;
  const cy = height - width * 0.49;
  const z = depth / 2;
  const metal = new THREE.MeshStandardMaterial({ color: 0x64646a, metalness: 0.72, roughness: 0.4 });
  const blade = item.model.fork!.pivot ? foldingFork(host, item, group, material, metal, width, height, depth) : null;
  const socket = new THREE.Mesh(lathe(profile([[0, z], [radius + 0.005, z], [radius + 0.005, z + 0.006, 0.002], [radius, z + 0.006], [radius, z + 0.002], [0, z + 0.002]])), metal);
  socket.rotation.x = Math.PI / 2;
  socket.position.y = cy;
  group.add(socket);
  const g = lathe(profile([[0, 0], [radius - 0.001, 0, 0.003], [radius - 0.001, 0.014, 0.003], [0, 0.014]]));
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) g.attributes.uv!.setXY(i, 0.5 + p.getX(i) / width, 1 - (cy + p.getY(i)) / height);
  g.setAttribute('seen', g.attributes.uv!);
  printFaces(g, (_, nz) => nz > 0.1);
  const disc = new THREE.Mesh(g, [material, metal]);
  disc.name = 'marker';
  group.add(disc);
  const path = (t: number) => new THREE.Vector3(width * 1.05 * THREE.MathUtils.smoothstep(t, 0.14, 1), cy, z + 0.002 + width * 0.48 * THREE.MathUtils.smoothstep(t, 0, 0.52));
  let t = 0, speed = 0, goal = 0, held = false;
  const aim = (next: number) => {
    goal = next;
    if (host.reduced) { t = next; speed = 0; }
    host.changed();
  };
  return {
    name: 'fork', group, frame: { width: width * 1.18, height }, small: [disc],
    middle: () => path(t).x / 2, room: () => 1 - 0.32 * t - 0.25 * Math.sin(blade?.angle() ?? 0),
    sync() { disc.position.copy(path(t)); blade?.sync(); },
    step(dt) {
      blade?.step(dt);
      speed += ((goal - t) * 360 - speed * 36) * dt;
      t = THREE.MathUtils.clamp(t + speed * dt, 0, 1);
      if (Math.abs(goal - t) < 0.0005 && Math.abs(speed) < 0.005) { t = goal; speed = 0; }
    },
    busy: () => !!blade?.busy() || held || t !== goal || speed !== 0,
    grab(hit) {
      if (hit.object !== disc) return blade?.grab(hit) ?? null;
      held = true;
      const start = t;
      const follow = host.follow(path, t, 0, 1);
      return { move: (_, dx, dy) => aim(follow(dx, dy)), end(tap) { held = false; aim(tap ? Number(start < 0.5) : Number(goal > 0.5)); } };
    },
    nudge() { }, hint: () => '', actions: () => [...(blade ? [{ id: 'fork', label: 'Fold tool' }] : []), { id: 'marker', label: goal ? 'Replace marker' : 'Lift marker' }],
    act(id, down) { if (id === 'fork' && down) blade?.toggle(); if (id === 'marker' && down) aim(Number(goal < 0.5)); },
    state: () => ({ marker: t, angle: blade?.angle() ?? 0 }), dispose,
  };
}
