/** Ball mark repair tool: a thin metal fork held in a two-part shell with a window, rubber grips on both sides, and a ball marker on a magnet. */
import * as T from 'three';
import { cyl, look, slab, turned, type Maker, type P2 } from './core';

/** A flat outline of any shape, with holes, given thickness from z0 to z1 and a small bevel. */
function plate(edge: P2[], holes: P2[][], z0: number, z1: number, bevel: number) {
  const shape = new T.Shape(edge.map(([x, y]) => new T.Vector2(x, y)));
  for (const h of holes) shape.holes.push(new T.Path(h.map(([x, y]) => new T.Vector2(x, y))));
  const g = new T.ExtrudeGeometry(shape, { depth: z1 - z0 - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 1 });
  g.translate(0, 0, z0 + bevel);
  return g;
}

export function divot(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.skirt = 1;
  const pairs = (name: string) => { const a = k.a(name), o: P2[] = []; for (let i = 0; i < a.length; i += 2) o.push([a[i]!, a[i + 1]!]); return o; };
  const own = { print: .95, tol: .25, graze: .5 }, bare = { print: 0 };
  const metal = look(c.metal!, { metal: .75, rough: .32, ...own }), shell = look(c.shell!, { rough: .45, ...own }), rubber = look(c.rubber!, { rough: .75, ...own }), face = look(c.face!, { rough: .25, coat: .7, ...own }), rim = look(c.metal!, { metal: .8, rough: .25, ...own }), steel = look('#8d8f92', { metal: .8, rough: .35, ...bare }), pit = look('#141416', { rough: .8, ...bare });
  const [half, core, seat] = k.a('thick') as [number, number, number], [mx, my, mr] = k.a('marker') as [number, number, number];
  // Fork: one plate that thins evenly toward the tips, so both faces stay flat.
  const fork = plate(pairs('fork'), [pairs('gap')], -core, core, .05), p = fork.attributes.position!, [from, low, thin] = k.a('taper') as [number, number, number];
  for (let i = 0; i < p.count; i++) { const u = Math.min(1, Math.max(0, (from - p.getY(i)) / (from - low))); p.setZ(i, p.getZ(i) * (1 - (1 - thin) * u)); }
  k.add(fork, metal, g, [0, 0, 0], .5);
  // Shell: back half, and a front half with the marker's round seat in it.
  const round = Array.from({ length: 72 }, (_, i) => { const a = i / 72 * 2 * Math.PI; return [mx + (mr + .025) * Math.cos(a), my + (mr + .025) * Math.sin(a)] as P2; });
  k.add(plate(pairs('shell'), [pairs('window')], -half, seat, .06), shell, g, [0, 0, 0], .5);
  k.add(plate(pairs('shell'), [pairs('window'), round], seat - .004, half, .06), shell, g, [0, 0, 0], .5);
  k.add(cyl(mr + .02, .02, 64, .004), pit, g, [mx, my, seat + .006]);
  k.add(cyl(mr * .45, .05, 40, .012), steel, g, [mx, my, seat + .03]);
  // Marker: a coin with a bright rim, held by the magnet.
  const coin = new T.Group(), deep = half - seat - .06; coin.position.set(mx, my, seat + .058); g.add(coin);
  const mint = (to: T.Group, m: T.Material, mr: number) => {
    k.add(turned([[0, 0], [mr - .02, 0], [mr, .02], [mr, deep + .02], [mr - .02, deep + .035], [mr - .05, deep + .035], [mr - .06, deep + .015], [0, deep + .015]], 72), rim, to, [0, 0, 0], .5);
    k.add(cyl(mr - .058, .02, 64, .004), m, to, [0, 0, deep + .014]);
  };
  mint(coin, face, mr);
  // `spare`: the second marker that lies beside the tool.
  if (k.f.spare) { const [sx, sy, sr] = k.a('spare') as [number, number, number], second = new T.Group(); second.position.set(sx, sy, -deep / 2); g.add(second); mint(second, look(c.spare!, { rough: .25, coat: .7, ...own }), sr); }
  k.joint(coin, 'Take the ball marker off', (t) => { const e = t * t * (3 - 2 * t); coin.position.set(mx + e * mr * 2.3, my + e * .15, seat + .058 + Math.sin(Math.PI * e) * .7 + e * .05); coin.rotation.y = e * .35; });
  // Rubber grips with their studs, the same on the back.
  const pad = pairs('grip'), cx = pad.reduce((s, q) => s + q[0], 0) / pad.length, cy = pad.reduce((s, q) => s + q[1], 0) / pad.length, inset = (i: number) => pad.map(([x, y]) => { const l = Math.hypot(x - cx, y - cy); return [cx + (x - cx) * (1 - i / l), cy + (y - cy) * (1 - i / l)] as P2; });
  for (const s of [1, -1]) {
    const side = new T.Group(); if (s < 0) side.rotation.y = Math.PI; g.add(side);
    const turn = (x: number) => x * s;
    k.add(slab((i) => inset(i).map(([x, y]) => [turn(x), y] as P2), .08, .03, 0, 3), rubber, side, [0, 0, half + .005], .5);
    for (const [x, y] of pairs('studs')) k.add(new T.SphereGeometry(.075, 14, 10), rubber, side, [turn(x), y, half + .02]).scale.z = .8;
  }
}
