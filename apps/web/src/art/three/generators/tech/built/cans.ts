/** Over-ear headphones: two like cups (disc with its neck, dark gap, housing, knitted pad), a band from neck to neck and a head cushion under it. x from ear to ear, y up. */
import * as T from 'three';
import { box, look, slab, smooth, sweep, turned, type Maker, type P2, type P3 } from './core';
import { sheet } from './gospeaker';

/** Closed loops of points, one after the other, with a picture tiled over them in centimetres. */
function loft(rows: P2[][], z: number[], tile: number) {
  const len = [0]; rows[0]!.forEach((p, i, l) => { const q = l[(i + 1) % l.length]!; len.push(len[i]! + Math.hypot(q[0] - p[0], q[1] - p[1])); });
  const n = Math.max(1, Math.round(len.at(-1)! / tile)), deep = [0]; rows.forEach((r, i) => { if (i) deep.push(deep[i - 1]! + Math.hypot(r[0]![0] - rows[i - 1]![0]![0], r[0]![1] - rows[i - 1]![0]![1], z[i]! - z[i - 1]!)); });
  return sheet(rows.map((r, i) => [...r, r[0]!].map(([x, y]) => [x, y, z[i]!] as P3)), (i, j) => [len[j]! / len.at(-1)! * n, deep[i]! / tile]);
}
const oval = (w: number, h: number, n: number): P2[] => Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), q = 2 / 2.25; return [w / 2 * Math.sign(c) * Math.abs(c) ** q, h / 2 * Math.sign(s) * Math.abs(s) ** q]; });
/** A closed outline moved inwards. */
const inward = (l: P2[], d: number): P2[] => l.map((p, i) => { const a = l[(i + l.length - 1) % l.length]!, b = l[(i + 1) % l.length]!, dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1; return [p[0] - dy / m * d, p[1] + dx / m * d]; });

export function cans(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = 2;
  const own = { print: .96, tol: .35, graze: .58 }, bare = { print: 0 };
  const weave = k.canvas(64, 64, (d) => { d.fillStyle = '#141314'; d.fillRect(0, 0, 64, 64); for (let i = 0; i < 2; i++) for (let j = -1; j < 3; j++) { d.fillStyle = j % 2 ? '#3a3738' : '#423f40'; d.beginPath(); d.ellipse(i * 32 + 16, j * 32 + 16 + i * 16, 12.5, 9, .35, 0, 7); d.fill(); } });
  if (weave) { weave.wrapS = weave.wrapT = T.RepeatWrapping; weave.anisotropy = 8; }
  const shell = look(c.shell!, { rough: .5, ...own }), house = look(c.house!, { rough: .45, ...own }), knit = look(weave ? '#ffffff' : c.knit!, { rough: .95, ...own, double: true, ...(weave ? { map: weave } : {}) }), deep = look(weave ? '#6a6768' : '#151414', { rough: 1, ...bare, double: true, ...(weave ? { map: weave } : {}) }), black = look('#030303', { rough: 1, ...bare, double: true }), seam = look('#161617', { rough: .7, ...bare }), mark = look('#8f8f8e', { rough: .5, ...bare }), rail = look(c.band!, { rough: .5, ...own });
  const [R, thick] = k.a('disc') as P2, [pw, ph, py] = k.a('pad') as P3, neck = R + 1.6, m = k.fast ? 40 : 72;
  const half: P2[] = [...Array.from({ length: 13 }, (_, i) => { const a = (-90 + i * 12) * Math.PI / 180; return [R * Math.cos(a), R * Math.sin(a)] as P2; }), [R * .36, R * 1.0], [.82, R * 1.13], [.64, R + .85], [.52, neck - .4], [.26, neck]];
  const line = smooth(half, k.fast ? 28 : 48) as P2[], face = [...line, ...line.slice(1).reverse().map(([x, y]) => [-x, y] as P2)];
  const ends: T.Vector3[] = [];
  for (const s of [1, -1]) {
    const [X, Y, turn, tilt, roll] = k.a(s > 0 ? 'near' : 'far') as [number, number, number, number, number], cup = new T.Group(), swing = new T.Group();
    cup.position.set(s * X, Y, 0); cup.rotation.set(roll, s * (Math.PI / 2 + turn), 0, 'YXZ'); const hold = new T.Group(); hold.rotation.z = s * tilt; g.add(hold); hold.add(cup); cup.add(swing);
    // Disc and neck in one piece, a fine seam round its face.
    const plate = slab((i) => inward(face, i), thick, .42, .25, 6), pp = plate.attributes.position!; // the neck thins to the band
    for (let i = 0; i < pp.count; i++) { const f = Math.min(1, Math.max(0, (pp.getY(i) - R * .92) / (neck - R * .92 - .3))); pp.setZ(i, thick / 2 - (thick / 2 - pp.getZ(i)) * (1 - (1 - .66 / thick) * f * f * (3 - 2 * f))); }
    k.add(plate, shell, swing, [0, 0, -thick / 2], .5);
    if (s < 0) k.add(turned([[R * .845, -.03], [R * .845, .012], [R * .835, .012], [R * .835, -.03]], 80), seam, swing, [0, 0, 0], .5);
    if (s < 0) { // the letter on the side the photo does not show
      k.add(turned([[.72, -.12], [.72, .05], [.45, .05], [.45, -.12]], 48), mark, swing, [0, -.25, 0], .5);
      k.add(box(.27, 1.55, .12, .04, .008), mark, swing, [-.5, .55, -.01], .5).rotation.z = -.1;
    }
    k.mark(s > 0 ? 'discN' : 'discF', 0, 0, 0, swing); k.mark(s > 0 ? 'neckN' : 'neckF', 0, R + 1, -.33, swing);
    // Dark gap, then the housing that widens to the pad.
    const at = (i: number) => oval(pw - 2 * i, ph - 2 * i, m).map(([x, y]) => [x, y + py] as P2), z0 = -thick;
    k.add(turned([[R - .5, z0 - .55], [R - .5, z0 + .1]], 56), black, swing, [0, 0, 0], 0);
    k.add(loft([at(2.2), at(1.3), at(.7), at(.28), at(.08), at(0), at(0), at(.12)].reverse(), [z0 - .3, z0 - .38, z0 - .55, z0 - .85, z0 - 1.2, z0 - 1.55, z0 - 1.85, z0 - 1.95].reverse(), 1), house, swing, [0, 0, 0], 0);
    // Pad: a soft ring round a deep opening.
    const q = z0 - 1.9, prof: P2[] = smooth([[.06, 0], [-.03, -.35], [-.02, -.9], [.14, -1.45], [.5, -1.85], [1.0, -1.98], [1.5, -1.8], [1.82, -1.35], [1.92, -.7], [1.92, .1]], k.fast ? 14 : 26) as P2[];
    // The photo prints on the outside only; its black opening would smear over the inner wall.
    const crest = Math.round((prof.length - 1) * .62);
    for (const [part, mat] of [[prof.slice(0, crest + 1), knit], [prof.slice(crest), deep]] as [P2[], T.Material][]) k.add(loft(part.map(([i]) => at(i)).reverse(), part.map(([, z]) => q + z).reverse(), .3), mat, swing, [0, 0, 0], 0);
    k.add(slab(() => at(1.85), .1, 0, 0, 1), black, swing, [0, 0, q - .25], .5);
    k.mark(s > 0 ? 'padN' : 'padF', 0, py, q - 1.9, swing);
    cup.updateWorldMatrix(true, true); ends.push(swing.localToWorld(new T.Vector3(0, neck - .75, -.33)));
    k.joint(swing, 'Turn a cup', (t) => { swing.rotation.y = -s * .55 * t; });
  }
  // Band from neck to neck.
  const [top, wide, flat, square] = k.a('band') as [number, number, number, number], [A, B] = ends as [T.Vector3, T.Vector3], mid = A.clone().add(B).multiplyScalar(.5), u = A.clone().sub(B).multiplyScalar(.5), p = 2 / square;
  const on = (t: number, drop: number): P3 => { const co = Math.cos(t), v = mid.clone().addScaledVector(u, Math.sign(co) * Math.abs(co) ** p * (1 - drop / u.length())); v.y += (top - drop) * Math.sin(t) ** p; return [v.x, v.y, v.z]; };
  const ring = (w: number, h: number, n = 16): P2[] => Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI, co = Math.cos(a), si = Math.sin(a); return [w / 2 * Math.sign(co) * Math.abs(co) ** .7, h / 2 * Math.sign(si) * Math.abs(si) ** .7]; });
  const N = k.fast ? 40 : 72;
  k.add(sweep(Array.from({ length: N + 1 }, (_, i) => on(i / N * Math.PI, 0)), (i) => { const e = Math.sin(i / N * Math.PI) ** 1.2; return ring(1.32 + (wide - 1.32) * e, flat + .24 - .24 * e); }, [0, 0, 1]), rail, g, [0, 0, 0], .7);
  // Head cushion.
  const [t0, t1, fat, cw] = k.a('cushion') as [number, number, number, number], M = k.fast ? 24 : 44, cols = k.fast ? 14 : 24, rows: P3[][] = [];
  for (let i = 0; i <= M; i++) {
    const f = (1 - Math.cos(Math.PI * i / M)) / 2, t = t0 + (t1 - t0) * f, e = Math.max(.004, 1 - Math.abs(2 * f - 1) ** 5) ** .5, h = fat * (.12 + .88 * e), drop = .1 + h / 2, a = on(t - .01, drop), b = on(t + .01, drop), o = on(t, drop), d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), side = new T.Vector3(0, 0, 1).addScaledVector(d, -d.z).normalize(), up = new T.Vector3().crossVectors(side, d);
    const r = ring(cw * e, h, cols); rows.push([...r, r[0]!].map(([x, y]) => [o[0] + side.x * x + up.x * y, o[1] + side.y * x + up.y * y, o[2] + side.z * x + up.z * y]));
  }
  k.add(sheet(rows, (i, j) => [j / cols * Math.round(cw * 2 / .3), (1 - Math.cos(Math.PI * i / M)) * 30]), knit, g, [0, 0, 0], 0);
  k.mark('cushN', ...on(t0, fat / 2)); k.mark('cushF', ...on(t1, fat / 2));
}
