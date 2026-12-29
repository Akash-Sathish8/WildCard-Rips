import * as THREE from 'three';
import type { Item } from '../../stage';

/** Nap direction changes with the stroke, as on a reversible practice mat. */
export function board(group: THREE.Group, body: THREE.Mesh, width: number, height: number, depth: number, texture: THREE.CanvasTexture, dispose: () => void): Item {
  const surface = texture.image as HTMLCanvasElement;
  const draw = surface.getContext('2d')!;
  const w = surface.width, h = surface.height;
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -depth / 2);
  const spot = (v: THREE.Vector3) => new THREE.Vector2((0.5 + v.x / width) * w, (1 - v.y / height) * h);
  const strokes: { a: THREE.Vector2; b: THREE.Vector2; age: number }[] = [];
  const stroke = (a: THREE.Vector2, b: THREE.Vector2) => {
    if (Math.abs(a.y - b.y) < 1) return;
    strokes.push({ a, b, age: 0 });
  };
  return {
    name: 'board', group, frame: { width, height },
    grab(hit) {
      if (hit.object !== body || hit.point.z < depth / 2 - 0.001) return null;
      let last = spot(hit.point);
      if (last.y < h * 0.19 || last.y > h * 0.97 || Math.abs(last.x - w / 2) > 0.37 * w) return null;
      return {
        move(ray) {
          const point = ray.intersectPlane(plane, new THREE.Vector3());
          if (!point) return;
          const next = spot(point);
          stroke(last, next);
          last = next;
        },
        end(tap) { if (tap) stroke(last, new THREE.Vector2(last.x, last.y + 4)); },
      };
    },
    step(dt) {
      if (!strokes.length) return;
      draw.save();
      draw.beginPath();
      draw.rect(w * 0.13, h * 0.19, w * 0.74, h * 0.78);
      draw.clip();
      draw.lineCap = 'round';
      for (const s of strokes) {
        s.age += dt;
        const t = THREE.MathUtils.smoothstep(s.age, 0, 0.085);
        draw.lineWidth = w * (0.04 + 0.27 * t);
        draw.globalAlpha = 0.3 + 0.65 * t;
        draw.strokeStyle = s.b.y > s.a.y ? '#dcebed' : '#439932';
        draw.beginPath();
        draw.moveTo(s.a.x, s.a.y);
        draw.lineTo(s.b.x, s.b.y);
        draw.stroke();
      }
      draw.restore();
      texture.needsUpdate = true;
      while (strokes[0] && strokes[0].age >= 0.085) strokes.shift();
    },
    busy: () => strokes.length > 0, sync() { }, nudge() { }, hint: () => '', actions: () => [], act() { }, state: () => ({}), dispose,
  };
}
