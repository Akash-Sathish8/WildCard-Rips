import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Item } from '../../stage';
import { plate } from '../leather';
import { finish, printFaces, type Fitted } from './finish';

export function watch(item: Fitted): Item {
  const { model, view } = item;
  const { top, bottom, edge, keys } = model.watch!;
  const { material, dispose } = finish(item);
  const group = new THREE.Group();
  const [x, y, r, b] = view.box;
  const h = model.heightCm.value / 10, w = h * (r - x) / (b - y), d = model.depthCm.value / 10;
  const cx = (edge - 1) * w / 2, caseWidth = w * edge, thickness = 0.12;
  const back = d / 2 - thickness;
  const shell = new THREE.MeshStandardMaterial({ color: 0x35363c, metalness: 0.45, roughness: 0.38 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x101012, roughness: 0.74, envMapIntensity: 0.3 });
  const a = caseWidth / 2, cy = h * (1 - (top + bottom) / 2), half = h * (bottom - top) / 2;
  const radius = caseWidth * 0.23;
  const outline: [number, number][] = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j <= 12; j++) {
    const t = (i + j / 12) * Math.PI / 2;
    outline.push([cx + (i === 0 || i === 3 ? 1 : -1) * (a - radius) + Math.cos(t) * radius, cy + (i < 2 ? 1 : -1) * (half - radius) + Math.sin(t) * radius]);
  }
  const bezel = plate(outline, d / 2, thickness, (u, v) => [u / w + 0.5, 1 - v / h]);
  printFaces(bezel, (_, nz) => nz > 0.6);
  group.add(new THREE.Mesh(bezel, [material, shell]));

  // Closed band section in the depth/height plane, attached at both lugs.
  const band = new THREE.Shape();
  const strap = w * 0.48, gauge = 0.024;
  const anchor = back + 0.05;
  const high = cy + half + 0.027, low = cy - half - 0.027;
  band.moveTo(-anchor, high);
  band.bezierCurveTo(-anchor, h, -0.04, h, 0, h);
  band.bezierCurveTo(d * 0.68, h, d * 0.68, 0, 0, 0);
  band.bezierCurveTo(-0.04, 0, -anchor, 0, -anchor, low);
  band.lineTo(-anchor + gauge, low);
  band.bezierCurveTo(-anchor + gauge, gauge, -0.04, gauge, 0, gauge);
  band.bezierCurveTo(d * 0.62, gauge, d * 0.62, h - gauge, 0, h - gauge);
  band.bezierCurveTo(-0.04, h - gauge, -anchor + gauge, h - gauge, -anchor + gauge, high);
  band.closePath();
  const loop = new THREE.ExtrudeGeometry(band, { depth: strap, steps: 12, bevelEnabled: false, curveSegments: 24 });
  loop.rotateY(Math.PI / 2).translate(cx - strap / 2, 0, 0);
  // The upper arc of the band rolls off towards its two outside edges.
  const p = loop.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const u = (p.getX(i) - cx) / (strap / 2);
    p.setY(i, y - h * 0.066 * u * u * THREE.MathUtils.smoothstep(y, high, h));
  }
  loop.computeVertexNormals();
  group.add(new THREE.Mesh(loop, rubber));
  for (const sign of [-1, 1]) {
    const bridge = new THREE.Mesh(new RoundedBoxGeometry(strap, 0.027, gauge, 2, 0.003), rubber);
    bridge.position.set(cx, cy + sign * (half + 0.0135), anchor - gauge / 2);
    group.add(bridge);
    for (const side of [-1, 1]) {
      const lug = new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.042, 0.064, 2, 0.009), shell);
      lug.position.set(cx + side * (strap / 2 + 0.016), cy + sign * (half + 0.021), anchor - gauge / 2);
      group.add(lug);
    }
  }

  // Rubber keys compress against the case. A short tap still has travel.
  const travel = (1 - edge) * w * 0.9;
  const pushers = keys.map(([start, end]) => {
    const key = new THREE.Mesh(new RoundedBoxGeometry(travel, h * (end - start), 0.049, 2, 0.005), rubber);
    key.position.set(cx + a + travel / 2, h * (1 - (start + end) / 2), back + thickness / 2);
    group.add(key);
    return { key, t: 0, v: 0, held: false };
  });
  return {
    name: 'watch', group, frame: { width: Math.hypot(w, d), height: h }, small: pushers.map(p => p.key),
    step(dt) {
      for (const p of pushers) {
        p.v += ((Number(p.held) - p.t) * 2100 - 87 * p.v) * dt;
        p.t = THREE.MathUtils.clamp(p.t + dt * p.v, 0, 1);
        if (Math.abs(p.v) < 0.008 && Math.abs(p.t - Number(p.held)) < 0.001) { p.t = Number(p.held); p.v = 0; }
      }
    },
    sync() {
      for (const { key, t } of pushers) {
        key.scale.x = 1 - 0.48 * t;
        key.position.x = cx + a + travel * key.scale.x / 2;
      }
    },
    grab(hit) {
      const p = pushers.find(p => p.key === hit.object);
      if (!p) return null;
      p.held = true;
      return { end(tap) { p.held = false; if (tap && p.t < 0.3) p.v = 40; } };
    },
    busy: () => pushers.some(p => p.t !== Number(p.held) || p.v !== 0),
    nudge() { }, hint: () => '', actions: () => [], act() { }, state: () => ({ keys: pushers.map(p => p.t) }), dispose,
  };
}
