/** A slim carry bag lying down: a soft tube with an open mouth, a flat zipped base, a big side pocket, a padded shoulder strap and a carry handle. x runs from the mouth (-) to the base (+), z faces the pocket. */
import * as T from 'three';
import { look, rings, rrect, smooth, sweep, type Maker, type P2, type P3 } from './core';

export function carrybag(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = Number(c.skirt ?? 2);
  const own = { print: .95, tol: Number(c.tol ?? 3), graze: Number(c.graze ?? .26) }, bare = { print: 0 };
  const cloth = look(c.cloth!, { rough: .9, ...own }), black = look(c.black!, { rough: .8, ...own }), pad = look(c.pad ?? c.cloth!, { rough: .9, ...own, graze: .3 }), lining = look('#0b0b0c', { rough: .95, ...bare });
  const L = k.n('len'), X = (u: number) => (u - .5) * L;
  // Tube: height, depth and squareness at the mouth, the middle and the base.
  const [h0, h1, h2, d0, d1, d2, sq] = k.a('tube') as [number, number, number, number, number, number, number];
  const mix = (a: number, b: number, e: number, u: number) => u < .5 ? a + (b - a) * (1 - (1 - 2 * u) ** 2) : b + (e - b) * (2 * u - 1) ** 2;
  const N = 72, oval = (x: number, h: number, d: number, pow: number, dy = 0, dz = 0): P3[] => Array.from({ length: N }, (_, i) => { const a = i / N * 2 * Math.PI, C = Math.cos(a), S = Math.sin(a), e = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / pow); return [x, dy + h / 2 * e(S), dz + d / 2 * e(C)]; });
  const at = (u: number, grow = 0) => oval(X(u), mix(h0, h1, h2, u) + grow, mix(d0, d1, d2, u) + grow, sq);
  // Stretches of cloth and black webbing, each a full ring round the tube.
  const cuts = k.a('bands');
  const run = (a: number, b: number, m: T.Material, grow: number) => { const n = Math.max(3, Math.ceil((b - a) * 40)), rows = Array.from({ length: n + 1 }, (_, i) => at(a + (b - a) * i / n, grow)); k.add(rings([at(a, -.3), ...rows, at(b, -.3)], { cap: false }), m, g, [0, 0, 0], .5); };
  let from = 0;
  for (let i = 0; i < cuts.length; i += 2) { run(from, cuts[i]!, cloth, 0); run(cuts[i]!, cuts[i + 1]!, black, .16); from = cuts[i + 1]!; }
  if (from < 1) run(from, 1, cloth, 0);
  // `rail`: black webbing sewn along the top: from, to, and the angles (degrees up from the pocket side) between which it lies.
  if (k.f.rail) {
    const [a, b, p, q] = k.a('rail') as [number, number, number, number], n = 40, arc = (u: number, grow: number) => { const H = mix(h0, h1, h2, u) + grow, D = mix(d0, d1, d2, u) + grow; return Array.from({ length: 9 }, (_, i) => { const t = (p + (q - p) * i / 8) * Math.PI / 180; return [X(u), H / 2 * Math.sin(t) ** (2 / sq), D / 2 * Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** (2 / sq)] as P3; }); };
    k.add(rings(Array.from({ length: n + 1 }, (_, i) => { const u = a + (b - a) * i / n; return [...arc(u, .24), ...arc(u, -.3).reverse()]; })), black, g, [0, 0, 0], .5);
  }
  // Mouth: a rolled collar round a deep dark opening.
  const [lip, roll, deep] = k.a('mouth') as P3, top = (x: number, grow: number) => oval(X(0) + x, h0 + grow, d0 + grow, sq);
  k.add(rings([top(.2, -.2), top(.1, roll), top(-lip * .8, roll), top(-lip, roll * .4), top(-lip, -roll * .8), top(-lip * .8, -roll * 1.6), top(0, -roll * 1.8), top(.3, -roll * 1.8)], { cap: false }), black, g, [0, 0, 0], .6);
  const inside = (x: number) => oval(X(0) + x, mix(h0, h1, h2, x / L) - roll * 2.2, mix(d0, d1, d2, x / L) - roll * 2.2, sq);
  k.add(rings([top(-lip * .5, -roll * 1.7), ...[.1, .3, .5, .75, 1].map((q) => inside(deep * q))], { cap: false }), lining, g, [0, 0, 0], .5).material.side = T.DoubleSide;
  k.add(rings([inside(deep), inside(deep + .2)]), lining, g, [0, 0, 0], .5);
  // Base: a flat panel with a round, piped edge.
  const [out, soft, bow] = k.a('base') as P3, end = (x: number, grow: number) => oval(X(1) + x, h2 + grow, d2 + grow, sq + .8);
  k.add(rings([end(-.4, 0), end(0, .3), end(out * .5, .35), ...[0, .25, .5, .75, 1].map((q) => { const a = q * Math.PI / 2; return end(out - soft + soft * Math.sin(a), .35 - 2 * soft * (1 - Math.cos(a))); }), end(out + bow * .6, -h2 * .45), end(out + bow, -h2 * .99)]), black, g, [0, 0, 0], .6);
  // Pocket: a deep pouch on the side, its two ends rounded over.
  const [u0, u1, py, ph, pz, r, tip] = k.a('pocket') as [number, number, number, number, number, number, number], slopes = k.a('slope') as P2, rows: P3[][] = [];
  // Its back follows the tube's side, just inside the cloth, so it never shows in the mouth.
  const skin = (u: number, y: number) => { const v = Math.min(1, Math.max(0, u)), f = Math.min(1, Math.abs(y) / (mix(h0, h1, h2, v) / 2)); return mix(d0, d1, d2, v) / 2 * (1 - f ** sq) ** (1 / sq) - .35; };
  const pouch = (u: number, inset: number) => { const D = pz; const line = rrect(D - inset, ph - 2 * inset, Math.max(.3, r - inset * .5), 9), [a, b] = [line[19]!, line[20]!]; line.splice(20, 0, ...Array.from({ length: 11 }, (_, i) => [a[0], a[1] + (b[1] - a[1]) * (i + 1) / 12] as P2)); return line.map(([q, y]) => { const z = (D - inset) / 2 + q, deep0 = skin(u, py + y), back = skin(u + (deep0 * slopes[0] + y * slopes[1]) / L, py + y), t = z / D; return [X(u) + z * slopes[0] + y * slopes[1], py + y, t < .3 ? Math.max(back, t < .02 ? back : z) : Math.max(z, back + .02)] as P3; }); };
  const span = tip / L;
  for (const q of [0, .3, .6, .85, 1]) rows.push(pouch(u0 + span * (1 - Math.cos(q * Math.PI / 2)), tip * (1 - Math.sin(q * Math.PI / 2))));
  for (const q of [.2, .4, .6, .8]) rows.push(pouch(u0 + span + (u1 - u0 - 2 * span) * q, 0));
  for (const q of [1, .85, .6, .3, 0]) rows.push(pouch(u1 - span * (1 - Math.cos(q * Math.PI / 2)), tip * (1 - Math.sin(q * Math.PI / 2))));
  const pouchCloth = look(c.cloth!, { rough: .9, ...own, graze: Number(c.pouchGraze ?? .1) });
  // Both ends close down on to the tube, not across it.
  const shut = (row: P3[]) => row.map(([x, y]) => [x, y, skin(x / L + .5, y)] as P3);
  k.add(rings([shut(rows[0]!), ...rows, shut(rows.at(-1)!)], { cap: false }), pouchCloth, g, [0, 0, 0], .6);
  // Straps: flat ribbons through points on or above the tube.
  for (const [name, m] of [['strap', pad], ['handle', black]] as const) if (k.f[name]) {
    const [w, th, ...p] = k.a(name) as [number, number, ...number[]], pts: number[][] = []; for (let i = 0; i < p.length; i += 3) pts.push(p.slice(i, i + 3));
    const line = smooth(pts, Math.max(12, pts.length * 9)) as P3[];
    const wide = name === 'strap', n = line.length - 1, part = (a: number, b: number, size: number, stuff: T.Material, thin = 1, drop = 0) => { const i0 = Math.round(a * n), piece = line.slice(i0, Math.round(b * n) + 1); k.add(sweep(piece, (_, t) => { const e = wide && size === 1 ? Math.min(1, .84 + 2 * Math.min(t, 1 - t)) : size; return rrect(w * e, th * e * thin, th * e * thin * .48, 5).map(([x, y]) => [x, y + drop * th] as P2); }, [0, 0, 1]), stuff, g, [0, 0, 0], .7); };
    // The padded strap ends in narrower black webbing.
    if (wide) { part(0, .1, .84, black); part(.07, .8, 1, m, .7, -.15); part(0, 1, .9, black, .5, .25); part(.78, 1, .84, black); } else part(0, 1, 1, m);
  }
  const e = cuts.length - 4, z = (u: number) => mix(d0, d1, d2, u) / 2, y = (u: number) => mix(h0, h1, h2, u) / 2;
  k.mark('endT', X(1) + out, h2 / 2, 0); k.mark('endB', X(1) + out, -h2 / 2, 0); k.mark('endR', X(1) + out, 0, -d2 / 2); k.mark('endL', X(1) + out, 0, d2 / 2); k.mark('end', X(1) + out, 0, 0);
  k.mark('bandF', X((cuts[e]! + cuts[e + 1]!) / 2), 0, z(cuts[e]!)); k.mark('bandB', X((cuts[e]! + cuts[e + 1]!) / 2), -y(.6), 0); k.mark('bootF', X(cuts[e + 2]!), 0, z(1)); k.mark('mouthT', X(0) - lip, h0 / 2, 0); k.mark('mouthL', X(0) - lip, 0, 0);
  for (const [n, u] of [['0', u0], ['1', u1]] as const) for (const [m, s] of [['t', 1], ['b', -1]] as const) { const p = pouch(u, 0); const q = p.reduce((b, v) => v[2] + s * v[1] > b[2] + s * b[1] ? v : b); k.mark('p' + n + m, ...q); }
}
