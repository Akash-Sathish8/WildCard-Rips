import * as T from 'three';
import { loopsOf } from '../shape';
import { finish } from './finish';
import type { Hex } from '../../../../../scripts/three-fit/schema';
type Loop = T.Vector2[];
const tau = 2 * Math.PI;

export function outline(w: number, h: number, r: number, cy: number, cx = 0, taper = 0): Loop {
  r = Math.max(.00001, Math.min(w * .49999, h * .49999, r));
  const n = r > .2 * Math.min(w, h) ? 14 : 5;
  const pts: Loop = [];
  for (let j = 0; j < 4; j++)
    for (let i = 0; i <= n; i++) {
      const a = (j + i / n) * tau / 4;
      const x = (j === 0 || j === 3 ? 1 : -1) * (w / 2 - r) + Math.cos(a) * r;
      const y = (j < 2 ? 1 : -1) * (h / 2 - r) + Math.sin(a) * r;
      pts.push(new T.Vector2(cx + x * (1 - 2 * taper * (y / h + .5) / w), cy + y));
    }
  return pts;
}

function mesh(g: T.BufferGeometry, m: T.Material, name: string, parent: T.Group) {
  const obj = new T.Mesh(g, m);
  obj.name = name;
  parent.add(obj);
  return obj;
}

// A sealed moulding, including the walls and bottom of each pan recess.
// Separate vertices keep the table flat while the bevel catches light.
export function mould(parent: T.Group, name: string, loop: Loop, back: number, front: number, m: T.Material, holes: Loop[] = [], bevel = .002) {
  const g = new T.BufferGeometry(), pos: number[] = [], index: number[] = [];
  const layer = (p: Loop, z: number) => {
    const start = pos.length / 3;
    for (const a of p)
      pos.push(a.x, a.y, z);
    return start;
  };
  const wall = (a: Loop, z: number, b: Loop, t: number, inward = false) => {
    const u = layer(a, z), v = layer(b, t);
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      if (inward)
        index.push(u + i, v + j, u + j, u + i, v + i, v + j);
      else
        index.push(u + i, u + j, v + j, u + i, v + j, v + i);
    }
  };
  const face = (p: Loop, z: number, reverse = false, cuts: Loop[] = []) => {
    const start = layer(p, z);
    cuts.forEach(q => layer(q, z));
    for (const tri of T.ShapeUtils.triangulateShape(p, cuts)) {
      if (reverse)
        tri.reverse();
      for (const i of tri)
        index.push(start + i);
    }
  };
  const size = new T.Box2().setFromPoints(loop);
  const mid = size.getCenter(new T.Vector2());
  const b = Math.min(bevel, (front - back) * .28);
  const top = loop.map(p => new T.Vector2(p.x + (mid.x - p.x) * 2 * b / (size.max.x - size.min.x), p.y + (mid.y - p.y) * 2 * b / (size.max.y - size.min.y)));
  face(top, back, true);
  wall(top, back, loop, back + b);
  wall(loop, back + b, loop, front - b);
  wall(loop, front - b, top, front);
  face(top, front, false, holes);
  for (const q of holes) {
    wall(q, back + (front - back) * .16, q, front, true);
    face(q, back + (front - back) * .16);
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return mesh(g, m, name, parent);
}

// Trace loops, including counters in the type, tessellated once. No atlas.
export function print(parent: T.Group, path: string, color: Hex, k: number, z: number) {
  const loops = loopsOf(path).filter(p => p.length >= 3).map(p => p.map(([x, y]) => new T.Vector2(x * k, y * k)));
  const inside = (a: T.Vector2, p: Loop) => {
    let test = false;
    for (let i = 0; i < p.length; i++) {
      const b = p[i]!, c = p[(i + 1) % p.length]!;
      if ((b.y > a.y) !== (c.y > a.y) && a.x < (c.x - b.x) * (a.y - b.y) / (c.y - b.y) + b.x)
        test = !test;
    }
    return test;
  };
  const pos: number[] = [], indices: number[] = [];
  loops.sort((a, b) => Math.abs(T.ShapeUtils.area(b)) - Math.abs(T.ShapeUtils.area(a)));
  const parents = loops.map((p, i) => loops.slice(0, i).reverse().find(q => inside(p[0]!, q)));
  loops.forEach((p, i) => {
    let depth = 0;
    for (let q = parents[i]; q; q = parents[loops.indexOf(q)])
      depth++;
    if (depth % 2)
      return;
    const holes = loops.filter((_, j) => parents[j] === p);
    const start = pos.length / 3;
    for (const a of [p, ...holes])
      for (const v of a)
        pos.push(v.x, v.y, z);
    for (const tri of T.ShapeUtils.triangulateShape(p, holes))
      for (const j of tri)
        indices.push(start + j);
  });
  if (!indices.length)
    return;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  mesh(g, finish(color, .01), 'letters', parent);
}
