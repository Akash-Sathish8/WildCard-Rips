import * as T from 'three';
import type { Kit } from './kit';

/** A loose piece next to the item, drawn as its outline in the item's own units (y up, one unit high). */
export interface Beside { path: [number, number][]; depth: number; round: number; z: number; color: string; metal?: number; rough?: number; /** A light piece behind a dark one takes no dark print from it. */ pale?: boolean }

/** A closed slab with rounded front and back rims; every ring has its own place, so the rims shade smoothly. */
export function slabOf({ path, depth, round, z }: Beside) {
  const area = T.ShapeUtils.area(path.map(p => new T.Vector2(...p)));
  const ring = area < 0 ? [...path].reverse() : path, n = ring.length, steps = 6;
  const out = ring.map((p, i) => {
    const a = ring[(i + n - 1) % n]!, b = ring[(i + 1) % n]!;
    const d = new T.Vector2(b[1] - a[1], a[0] - b[0]).normalize();
    return [p, d] as const;
  });
  const rows: [number, number][] = [];
  for (let s = 0; s <= steps; s++) { const a = s / steps * Math.PI / 2; rows.push([round * (1 - Math.sin(a)), depth / 2 - round * (1 - Math.cos(a))]); }
  for (let s = steps; s >= 0; s--) rows.push([rows[s]![0], -rows[s]![1]]);
  const pos: number[] = [], index: number[] = [];
  for (const [inset, h] of rows) for (const [p, d] of out) pos.push(p[0] - d.x * inset, p[1] - d.y * inset, z + h);
  for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + (i + 1) % n;
    index.push(a, a + n, b + n, a, b + n, b);
  }
  const caps = T.ShapeUtils.triangulateShape(ring.map(p => new T.Vector2(...p)), []);
  for (const [a, b, c] of caps as [number, number, number][]) { const e = (rows.length - 1) * n; index.push(a, b, c, e + a, e + c, e + b); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function beside(k: Kit, pieces: Beside[]) {
  for (const piece of pieces) {
    const m = new T.Mesh(slabOf(piece), new T.MeshStandardMaterial({ color: piece.color, roughness: piece.rough ?? 0.5, metalness: piece.metal ?? 0.05, envMapIntensity: 0.5 }));
    m.name = 'beside';
    m.material.userData.pale = piece.pale;
    k.group.add(m);
  }
}
