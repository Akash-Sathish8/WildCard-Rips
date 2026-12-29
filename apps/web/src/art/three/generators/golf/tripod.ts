import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Item, StageHost } from '../../stage';
import { printFaces, type Fitted } from './finish';

export function tripod(host: StageHost, item: Fitted, group: THREE.Group, frame: Item['frame'], material: THREE.Material, dispose: () => void): Item {
  const { height: h, width: w } = frame;
  const { join, axis, slope, radius, rear } = item.model.stand!;
  const r = radius * h;
  const head = h * (1 - join);
  const pivot = head - r * 0.84;
  const startX = axis * h - (pivot - h * 0.32) * slope;
  const open = Math.atan(slope);
  const corner = r * 0.72;
  const length = (pivot - corner - (r - corner) * Math.sin(open)) / Math.cos(open) + corner;
  const lengthBack = (pivot - corner - (r * 0.75 - corner) * Math.sin(open)) / Math.cos(open) + corner;
  const rubber = new THREE.MeshStandardMaterial({ color: 0x222328, roughness: 0.8, envMapIntensity: 0.3 });
  const joint = new THREE.MeshStandardMaterial({ color: 0x191a1b, roughness: 0.45 });
  const hub = new THREE.Mesh(new RoundedBoxGeometry(2 * (startX + r * 0.86), head - pivot, h * 0.25, 2, 0.01), joint);
  hub.position.y = (head + pivot) / 2;
  group.add(hub);
  const legs = [-1, 0, 1].map(side => {
    const leg = new THREE.Group();
    leg.position.set(side * startX, pivot, side ? h * 0.062 : -h * 0.076);
    const wide = side ? r * 2 : rear * h;
    const thick = side ? r * 1.9 : r * 1.5;
    const extent = side ? length : lengthBack;
    const g = new RoundedBoxGeometry(wide, extent, thick, 4, corner).translate(0, -extent / 2, 0);
    const positions = g.attributes.position!;
    const v = new THREE.Vector3();
    const rotation = new THREE.Euler(side ? 0 : open, 0, side * open);
    for (let i = 0; i < positions.count; i++) {
      v.fromBufferAttribute(positions, i).applyEuler(rotation).add(leg.position);
      g.attributes.uv!.setXY(i, 0.5 + v.x / w, 1 - v.y / h);
    }
    g.setAttribute('seen', g.attributes.uv!);
    printFaces(g, (_, nz) => nz > 0.15);
    const shaft = new THREE.Mesh(g, [material, rubber]);
    leg.add(shaft);
    group.add(leg);
    return { leg, side, angle: open, goal: open, speed: 0, drag: false };
  });
  function set(i: number, value: number) {
    const q = legs[i]!;
    q.goal = value;
    if (host.reduced) { q.angle = value; q.speed = 0; }
    host.changed();
  }
  function toggle(i: number) { set(i, legs[i]!.goal > open / 2 ? 0 : open); }
  return {
    name: 'tripod', group, frame,
    step(dt) {
      for (const q of legs) {
        q.speed += ((q.goal - q.angle) * 240 - q.speed * 30) * dt;
        q.angle = THREE.MathUtils.clamp(q.angle + q.speed * dt, 0, open);
        if (Math.abs(q.angle - q.goal) < 0.0005 && Math.abs(q.speed) < 0.004) { q.angle = q.goal; q.speed = 0; }
      }
    },
    sync() {
      let lowest = 0;
      for (const { leg, side, angle } of legs) {
        leg.rotation.set(side ? 0 : angle, 0, angle * side);
        const lower = ((side ? length : lengthBack) - corner) * Math.cos(angle) + corner;
        lowest = Math.max(lowest, lower + ((side ? r : r * 0.75) - corner) * Math.sin(angle) - pivot);
      }
      group.position.y = lowest;
    },
    grab(hit) {
      const i = legs.findIndex(q => q.leg === hit.object.parent);
      if (i < 0) return null;
      const q = legs[i]!;
      q.drag = true;
      const from = q.angle;
      const at = (a: number) => new THREE.Vector3(length * Math.sin(a) * q.side, -length * Math.cos(a), q.side ? 0 : -length * Math.sin(a)).add(q.leg.position).add(group.position);
      const follow = host.follow(at, from, 0, open);
      return {
        move: (_, dx, dy) => set(i, follow(dx, dy)),
        end(tap) { q.drag = false; set(i, tap ? (from > open / 2 ? 0 : open) : (q.goal > open / 2 ? open : 0)); },
      };
    },
    busy: () => legs.some(q => q.drag || q.angle !== q.goal || q.speed !== 0),
    nudge() { }, hint: () => '', actions: () => legs.map((_, i) => ({ label: 'Fold leg', id: String(i) })),
    act(id, down) { if (down && legs[Number(id)]) toggle(Number(id)); },
    state: () => ({ angles: legs.map(q => q.angle) }), dispose,
  };
}
