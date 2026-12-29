/** OWNER: art. Turned parts: a profile with round corners, spun about the middle. */
import * as THREE from 'three';

const v2 = (x: number, y: number) => new THREE.Vector2(x, y);

/** A profile with round corners: [radius, height, corner size]. */
export function profile(points: [r: number, y: number, corner?: number][]): THREE.Vector2[] {
  const path = new THREE.Path();
  points.forEach(([r, y, c = 0], i) => {
    const p = v2(r, y);
    const a = points[i - 1];
    const b = points[i + 1];
    if (!a || !b || !c) return void (i ? path.lineTo(r, y) : path.moveTo(r, y));
    const from = p.clone().add(v2(a[0], a[1]).sub(p).setLength(c));
    const to = p.clone().add(v2(b[0], b[1]).sub(p).setLength(c));
    path.lineTo(from.x, from.y);
    path.quadraticCurveTo(p.x, p.y, to.x, to.y);
  });
  const out: THREE.Vector2[] = [];
  for (const p of path.getPoints(7)) if (!out.length || out.at(-1)!.distanceTo(p) > 1e-4) out.push(p);
  return out;
}

export const lathe = (points: THREE.Vector2[], segments = 72) => new THREE.LatheGeometry(points, segments);
