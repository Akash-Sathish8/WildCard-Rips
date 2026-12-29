/** Earbuds with their case: base with two sockets, hinged lid with two bowls, a metal hinge, and one bud shape for both sides. x right, y up from the base's rim, z to the viewer. */
import * as T from 'three';
import { box, creased, look, rings, rrect, slab, smooth, turned, type Maker, type P2, type P3 } from './core';

/** A plate in x and y with holes, from z = 0 back to z = -d. */
function pierced(edge: P2[], holes: P2[][], d: number, ease: number) {
  const s = new T.Shape(edge.map(([x, y]) => new T.Vector2(x, y))); for (const h of holes) s.holes.push(new T.Path(h.map(([x, y]) => new T.Vector2(x, y))));
  const g = new T.ExtrudeGeometry(s, { depth: d - 2 * ease, bevelEnabled: true, bevelThickness: ease, bevelSize: ease, bevelOffset: -ease, bevelSegments: 3, curveSegments: 1 });
  g.translate(0, 0, ease - d); g.deleteAttribute('uv'); return g;
}
/** The hollow behind a hole: its outline drawn together as it goes back. */
const bowl = (edge: P2[], depth: number) => { const cx = edge.reduce((a, p) => a + p[0], 0) / edge.length, cy = edge.reduce((a, p) => a + p[1], 0) / edge.length; return rings([1, .98, .93, .84, .7, .5, .25, .02].map((q) => { const z = -depth * Math.sqrt(1 - q * q) - .03; return edge.map(([x, y]) => [cx + (x - cx) * q * 1.01, cy + (y - cy) * q * 1.01, z] as P3); })); };

export function budcase(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = 2;
  const own = { print: .96, tol: .22, graze: .4 }, bare = { print: 0 };
  const shell = look(c.shell!, { rough: .22, coat: .5, ...own }), hollow = look(c.hollow!, { rough: .45, ...bare, double: true }), pit = look('#cfd1d3', { rough: .5, ...bare, double: true }), metal = look(c.metal!, { metal: .6, rough: .3, print: .95, tol: .22, graze: .3 }), steel = look('#c3c5c8', { metal: .6, rough: .28, ...bare }), black = look('#2a2b2d', { rough: .4, print: .9, tol: .2, graze: .2 }), dark = look('#303236', { rough: .6, ...bare }), soft = look(c.tip!, { rough: .5, ...own });
  const [W, D, H, low] = k.a('case') as [number, number, number, number], r = D / 2 - .03, outline = (i: number, j = i) => rrect(W - 2 * i, D - 2 * j, Math.max(.03, r - j), 11);
  const put = (e: T.BufferGeometry, m: T.Material, p: T.Object3D, limit = .5) => { p.add(new T.Mesh(k.fast ? e : creased(e, limit), m)); };
  // Base: standing on its round bottom; a frame uses z as height, so it is laid up on end.
  const up = new T.Group(); up.rotation.x = -Math.PI / 2; g.add(up);
  const bottom: P3[][] = []; for (let i = 0; i <= 11; i++) { const a = i / 11 * Math.PI / 2, q = low * (1 - Math.sin(a)); bottom.push(outline(q, q * .5).map(([x, y]) => [x, y, -H + low * .95 * (1 - Math.cos(a))] as P3)); }
  put(rings([...bottom, outline(0).map(([x, y]) => [x, y, -.5] as P3)]), shell, up, .7);
  const well = (s: number): P2[] => smooth([[.5, -.5], [1.4, -.62], [2.3, -.45], [2.55, .05], [2.2, .5], [1.2, .62], [.5, .4]].map(([x, y]) => [s * x!, y!]), 36, true) as P2[], wells = [well(1), well(-1).reverse()];
  put(pierced(outline(0), [outline(.13)], .52, .03), shell, up);
  put(pierced(outline(.12), wells, .3, .03), hollow, up); up.children.at(-1)!.position.z = -.09;
  for (const w of wells) { const b = new T.Mesh(bowl(w, .8), pit); b.position.z = -.34; up.add(b); }
  k.mark('botL', -W / 2 + low, -H, 0); k.mark('botR', W / 2 - low, -H, 0);
  // Under the case: the charging socket between two rows of small holes.
  const under = new T.Group(); under.position.y = -H; under.rotation.x = Math.PI / 2; g.add(under);
  k.add(box(.95, .36, .04, .18, .01), steel, under, [0, 0, -.008], .5); k.add(box(.86, .27, .05, .13, .01), dark, under, [0, 0, -.006], .5);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.add(turned([[.045, -.03], [.045, .006], [0, .006]], 14), dark, under, [s * (.85 + i * .17), 0, 0], .5);
  // A small eye for a cord in the right-hand side.
  const eye = new T.Group(); eye.position.set(W / 2 - .004, -.95, 0); eye.rotation.y = Math.PI / 2; g.add(eye);
  k.add(box(.62, .26, .06, .13, .02), steel, eye, [0, 0, -.026], .5); k.add(box(.42, .1, .06, .05, .005), dark, eye, [0, 0, -.02], .5);

  // Lid, built as it stands open: its mouth faces the viewer, its hinge is at y = 0.
  const [hz, lean, tall] = k.a('lid') as P3, lid = new T.Group(); lid.position.set(0, 0, hz); lid.rotation.x = lean; g.add(lid);
  const swing = new T.Group(); lid.add(swing);
  const flip = (l: P2[]) => l.map(([x, y]) => [x, y + D / 2] as P2), cap: P3[][] = [], e = Math.min(1, D / 2 - .04);
  for (let i = 0; i <= 11; i++) { const a = i / 11 * Math.PI / 2, q = e * (1 - Math.sin(a)); cap.push(flip(outline(q, q * .6)).map(([x, y]) => [x, y, -tall + e * .9 * (1 - Math.cos(a))] as P3)); }
  put(rings([...cap, flip(outline(0)).map(([x, y]) => [x, y, -.3] as P3)]), shell, swing, .7);
  put(pierced(flip(outline(0)), [flip(outline(.13))], .32, .03), shell, swing);
  const L = k.a('bowl'), half = Array.from({ length: L.length / 2 }, (_, i) => [L[2 * i]!, L[2 * i + 1]!] as P2), one = (s: number) => { const v = smooth(half.map(([x, y]) => [s * x, y]), 44, true) as P2[]; return s > 0 ? v : v.reverse(); };
  put(pierced(flip(outline(.12)), [one(1), one(-1)], .24, .04), shell, swing); swing.children.at(-1)!.position.z = -.05;
  for (const s of [1, -1]) { const b = new T.Mesh(bowl(one(s), .95), hollow); b.position.z = -.22; swing.add(b); }
  k.mark('lidT', 0, D, 0, swing); k.mark('lidL', -W / 2, D / 2, 0, swing); k.mark('lidR', W / 2, D / 2, 0, swing);
  // Hinge: a metal leaf inside the lid, the barrel, and a leaf let into the back of the base.
  const [hw, hh] = k.a('hinge') as P2;
  k.add(box(hw, hh, .06, .08, .015), metal, swing, [0, hh / 2 + .03, .0], .5); k.mark('hinL', -hw / 2, hh + .03, .03, swing); k.mark('hinR', hw / 2, hh + .03, .03, swing);
  const pin = turned([[.05, -hw / 2 + .02], [.085, -hw / 2 + .05], [.085, hw / 2 - .05], [.05, hw / 2 - .02]], 24); pin.rotateY(Math.PI / 2); k.add(pin, metal, g, [0, .0, hz - .0], .5);
  const rear = new T.Group(); rear.position.set(0, -.2, -D / 2); rear.rotation.y = Math.PI; g.add(rear); k.add(box(hw, .36, .04, .06, .012), steel, rear, [0, 0, -.006], .5);
  k.joint(lid, 'Tilt the lid', (t) => { swing.rotation.x = -.32 * t; });

  // Buds. One shape, turned over for the other side.
  const [a, b] = k.a('head') as P2, [ox, oy, tilt, drop] = k.a('axis') as [number, number, number, number], q = k.n('tip'), [sw, sd, sl] = k.a('stem') as P3, places = k.a('buds'), vent = k.a('vent') as P2;
  const dir = new T.Vector3(-Math.sin(tilt) * Math.cos(drop), -Math.sin(drop), Math.cos(tilt) * Math.cos(drop)).normalize();
  for (const s of [1, -1]) {
    const [bx, by, bz] = places.slice(s > 0 ? 0 : 3) as P3, bud = new T.Group(); bud.position.set(bx, by, bz); g.add(bud);
    const d = new T.Vector3(s * dir.x, dir.y, dir.z), h = new T.Group(); h.position.set(s * ox, oy, 0); h.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), d); bud.add(h);
    k.add(turned(Array.from({ length: 21 }, (_, i) => { const t = (i / 20 - .5) * Math.PI; return [b * Math.cos(t), a * Math.sin(t)] as P2; }), 52), shell, h, [0, 0, 0], 0);
    k.add(turned([[.4, .3], [.53, .46], [.59, .64], [.605, .84], [.585, 1.02], [.53, 1.17], [.44, 1.27], [.35, 1.3], [.27, 1.27], [.225, 1.18], [.21, 1.02]].map(([x, z]) => [x! * q, z! * q] as P2), 52), soft, h, [0, 0, 0], 0);
    k.add(turned([[.23 * q, 0], [.2 * q, .02], [0, .03]], 40), look('#6d6f72', { rough: .7, ...bare }), h, [0, 0, 1.08 * q], .5); k.mark(s > 0 ? 'holeR' : 'holeL', 0, 0, 1.1 * q, h);
    // Stem with its rounded foot and the metal contact under it.
    const st = new T.Group(); st.rotation.x = Math.PI / 2; bud.add(st); st.position.y = -sl;
    const low2 = (i: number) => rrect(sw - 2 * i, sd - 2 * i, sd / 2 - .02 - i, 10);
    k.add(slab(low2, sl - .1, .12, .0, 5), shell, st, [0, 0, -(sl - .1) / 2], .6);
    k.add(box(sw * .72, sd * .5, .03, sd * .24, .008), steel, st, [0, 0, .004], .5); k.mark(s > 0 ? 'stemR' : 'stemL', 0, 0, 0, st);
    // Black vent on the shoulder, laid on the surface.
    const inv = h.quaternion.clone().invert(), on = (z: number) => { const v = new T.Vector3(s * vent[0] - s * ox, vent[1] - oy, z).applyQuaternion(inv); return (v.x * v.x + v.y * v.y) / (b * b) + v.z * v.z / (a * a) - 1; };
    let [lo, hi] = [0, 1.4]; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (on(m) < 0) lo = m; else hi = m; }
    const v = new T.Vector3(s * vent[0] - s * ox, vent[1] - oy, lo).applyQuaternion(inv), nn = new T.Vector3(v.x / b / b, v.y / b / b, v.z / a / a).normalize().applyQuaternion(h.quaternion), f = new T.Group();
    f.position.set(s * vent[0], vent[1], lo); f.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), nn); bud.add(f);
    k.add(slab((i) => rrect(.36 - 2 * i, .24 - 2 * i, .118 - i, 8), .06, .015, 0, 2), black, f, [0, 0, -.018], .5).rotation.z = s * .5; k.mark(s > 0 ? 'ventR' : 'ventL', 0, 0, 0, f);
  }
}
