/** Streaming stick set: the carton with its lid, the remote, and the stick with its plug, each a part of its own. */
import * as T from 'three';
import { box, look, rrect, slab, turned, type Maker, type P2 } from './core';

export function firetv(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = 2;
  const own = { print: .97, tol: .16, graze: .35 }, bare = { print: 0 };
  const card = look(c.card!, { rough: .9, ...own }), band = look(c.band!, { rough: .7, ...own }), grey = look(c.grey!, { rough: .5, ...own }), key = look(c.key!, { rough: .45, ...own }), metal = look('#c9cacc', { metal: .6, rough: .3, ...own }), black = look('#0c0d0e', { rough: .7, ...bare }), inner = look('#b08a58', { rough: .95, ...bare });
  const [x0, x1, y0, y1, D, z, by] = k.a('box') as number[] as [number, number, number, number, number, number, number], W = x1 - x0, H = y1 - y0, wall = .035, cx = (x0 + x1) / 2;
  const at = (w: number, h: number, d: number, m: T.Material, x: number, y: number, dz: number, p: T.Object3D = g) => k.add(box(w, h, d, .012, .008), m, p, [x, y, dz]);
  // Four walls and a floor; the band runs round the top of all four.
  const lower = H - by;
  for (const [y, h, m] of [[y0 + lower / 2, lower, card], [y1 - by / 2, by, band]] as const) {
    at(W, h, wall, m, cx, y, z - wall / 2); at(W, h, wall, m, cx, y, z - D + wall / 2);
    for (const s of [-1, 1]) at(wall, h, D - 2 * wall + .004, m, cx + s * (W / 2 - wall / 2), y, z - D / 2);
  }
  at(W - .02, wall, D - .02, card, cx, y0 + wall / 2, z - D / 2);
  at(W - 2 * wall, H - .5, .02, inner, cx, (y0 + y1) / 2 - .2, z - wall - .012); at(W - 2 * wall, .02, D - .1, inner, cx, y1 - .55, z - D / 2);
  const lid = new T.Group(); lid.position.set(cx, y1, z - D + .02); g.add(lid);
  at(W - .02, wall, D - .03, band, 0, -wall / 2 + .004, D / 2 - .02, lid); at(W - .16, .34, .02, band, 0, -.19, D - .075, lid);
  k.joint(lid, 'Open the box', (t) => { lid.rotation.x = -1.95 * t; });
  k.mark('boxTL', x0, y1, z); k.mark('boxBR', x1, y0, z);

  // Remote.
  const [rx, ry, rw, rh, rd, rz] = k.a('remote') as [number, number, number, number, number, number], R = new T.Group(); R.position.set(rx, ry, rz); g.add(R);
  const u = rw / 1.22, face = (i: number): P2[] => { const b = rrect(rw - 2 * i, rh - 2 * i, .16 * u - i * .5, 8); return b.map(([x, y]) => [x, y > 0 ? y - .06 * u * (x / (rw / 2)) ** 2 : y] as P2); };
  k.add(slab(face, rd, .035, .1, 4), grey, R, [0, 0, -rd / 2], .5);
  const top = rh / 2, press = (x: number, y: number, s: (i: number) => P2[], up: number) => { const q = new T.Group(); q.position.set(x * u, top - y * u, 0); R.add(q); k.add(slab(s, .08, .018, 0, 2), key, q, [0, 0, up - .04]); k.joint(q, 'Press a button', (t) => { q.position.z = -.02 * t; }, true, 6); };
  const pill = (w: number, h: number) => (i: number) => rrect((w - 2 * i) * u, (h - 2 * i) * u, (h / 2 - i) * u, 6), disc = (r: number) => pill(2 * r, 2 * r);
  press(-.39, .27, disc(.09), .02); press(0, .55, disc(.125), .025);
  k.add(turned([[.47, -.02], [.47, .015], [.44, .035], [.31, .012], [.29, -.005], [.285, .012], [0, .02]].map(([a, b]) => [a! * u, b!] as P2), 56), key, R, [0, top - 1.25 * u, 0], .5);
  k.mark('wheel', 0, top - 1.25 * u, .02, R); k.mark('mic', 0, top - .55 * u, .02, R); k.mark('remTop', 0, top, 0, R);
  for (const x of [-.355, 0, .355]) for (const y of [1.965, 2.32]) press(x, y, disc(.13), .025);
  for (const x of [-.355, .355]) press(x, 2.68, disc(.13), .025);
  press(0, 2.84, (i) => rrect((.26 - 2 * i) * u, (.62 - 2 * i) * u, (.13 - i) * u, 6), .025);
  for (const x of [-.26, .26]) for (const y of [3.345, 3.63]) press(x, y, pill(.46, .19), .02);
  // Back of the remote: the battery door and its thumb grip.
  const rear = new T.Group(); rear.rotation.y = Math.PI; rear.position.z = -rd; R.add(rear);
  k.add(slab((i) => rrect(rw * .84 - 2 * i, rh * .62 - 2 * i, .12 - i, 6), .03, .012, 0, 2), look(c.grey!, { rough: .55, ...bare }), rear, [0, -rh * .13, .012]);
  for (let i = 0; i < 4; i++) k.add(box(rw * .3, .025, .02, .01, .006), black, rear, [0, rh * .1 - i * .055, .028]);

  // Stick: rounded bar, plug on its right end.
  const [sx, sy, sz, yaw, pitch, roll, L, h, d] = k.a('stick') as [number, number, number, number, number, number, number, number, number], S = new T.Group(); S.position.set(sx, sy, sz); S.rotation.set(pitch, yaw, roll, 'ZYX'); g.add(S);
  k.add(slab((i) => rrect(L - 2 * i, h - 2 * i, .07 - i * .4, 6), d, .05, .05, 4), grey, S, [0, 0, 0], .5);
  k.add(box(.05, h * .82, d * .7, .02, .01), key, S, [L / 2 + .015, 0, 0]);
  const [pl, ph] = k.a('plug') as P2, plug = new T.Group(); plug.position.set(L / 2 + .03, 0, 0); plug.rotation.y = Math.PI / 2; S.add(plug);
  const mouth = (i: number): P2[] => [[-d * .3, ph / 2], [-d * .3, -ph / 2], [d * .18, -ph / 2], [d * .3, -ph / 2 + .12], [d * .3, ph / 2 - .12], [d * .18, ph / 2]].map(([x, y]) => [x! * (1 - i / d), y! * (1 - i / ph)] as P2);
  k.add(slab(mouth, pl, .012, 0, 2), metal, plug, [0, 0, pl / 2], .5); k.add(slab((i) => mouth(i + .035), .02, .002, 0, 1), black, plug, [0, 0, pl], .5); k.add(box(d * .3, ph * .7, .02, .01, .004), look('#26282a', { rough: .6, ...bare }), plug, [0, 0, pl + .008]);
  for (const [n, x, y] of [['tl', -1, 1], ['bl', -1, -1], ['tr', 1, 1], ['br', 1, -1]] as const) k.mark(n, x * L / 2, y * h / 2, d / 2, S);
  k.mark('plugT', L / 2 + .03 + pl, ph / 2, d * .2, S); k.mark('plugB', L / 2 + .03 + pl, -ph / 2, d * .2, S);
}
