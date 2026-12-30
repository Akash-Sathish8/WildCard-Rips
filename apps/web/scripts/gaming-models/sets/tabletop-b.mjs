/** Tabletop: trays, towers, dice, and games told by their own pieces set out on a table. No lettering, no box art. */
import { CatmullRomCurve3, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, place, ring, rounded, star, tube, turn } from '../kit.mjs';

const M = {};
export default M;
const RAD = Math.PI / 180;
/** The same shape for far fewer triangles: small discs, balls and thin-edged boxes become outlines with depth, which the page draws lightly. */
const spin = (r = [0, 0, 0], by) => {
  const e = new Euler().setFromQuaternion(new Quaternion().setFromEuler(new Euler(...r.map((v) => v * RAD))).multiply(new Quaternion().setFromEuler(new Euler(...by.map((v) => v * RAD)))));
  return [e.x, e.y, e.z].map((n) => +(n / RAD).toFixed(2));
};
const roundOf = (a, b, n) => Array.from({ length: n }, (_, i) => [+(a * Math.cos((i * 2 * Math.PI) / n)).toFixed(4), +(b * Math.sin((i * 2 * Math.PI) / n)).toFixed(4)]);
const light = (q) => {
  const as = (p, d, e, by) => ({ ...q, s: 'cut', p, d, e: Math.min(e, d / 2.1), r: spin(q.r, by), o: undefined });
  if (q.s === 'cyl' && Math.abs(q.p[0] - q.p[1]) < 1e-4 && q.p[0] < 0.4) return as(roundOf(q.p[0], q.p[0], Math.round(Math.min(44, 12 + q.p[0] * 130))), q.p[2], Math.min(q.p[3] ?? 0.01, q.p[0] / 2), [-90, 0, 0]);
  if (q.s === 'ring' && !q.p[2] && q.p[0] < 0.24) {
    const [R, t] = q.p, n = Math.round(14 + R * 90);
    return { ...as(roundOf(R + t, R + t, n), t * 2, t * 0.95, [0, 0, 0]), h: [roundOf(R - t, R - t, n)] };
  }
  if (q.s === 'box' && (q.p[3] ?? 0.02) <= 0.02) {
    const [w, h, d, r = 0.02] = q.p, least = Math.min(w, h, d), sq = (a, b) => [[-a / 2, -b / 2], [a / 2, -b / 2], [a / 2, b / 2], [-a / 2, b / 2]];
    return least === d ? as(sq(w, h), d, r, [0, 0, 0]) : least === h ? as(sq(w, d), h, r, [-90, 0, 0]) : as(sq(d, h), w, r, [0, 90, 0]);
  }
  if (q.s === 'blob' && (q.p[3] ?? 2) === 2 && !q.p[4] && Math.max(...q.p.slice(0, 3)) < 0.06) {
    const [x, y, z] = q.p, least = Math.min(x, y, z);
    return least === z ? as(roundOf(x, y, 14), z * 2, z, [0, 0, 0]) : least === y ? as(roundOf(x, z, 14), y * 2, y, [-90, 0, 0]) : as(roundOf(z, y, 14), x * 2, x, [0, 90, 0]);
  }
  if (q.s === 'cut' && q.o && !q.h) {
    const xs = q.p.map((v) => v[0]), ys = q.p.map((v) => v[1]);
    if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 0.36)
      return { ...q, o: undefined, p: new CatmullRomCurve3(q.p.map(([x, y]) => new Vector3(x, y, 0)), true, 'centripetal').getPoints(q.p.length * 3).slice(0, -1).map((v) => [+v.x.toFixed(4), +v.y.toFixed(4)]) };
  }
  return q;
};
const add = (key, parts, o = {}) => { M[`g-miniaturemarket-${key}`] = { parts: parts.flat(9).map(light), view: [-0.5, 0.5], ...o }; };

// ------------------------------------------------------------------ moving groups of parts
const FLAT = [-90, 0, 0];
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat(9);
const flip = (q) => {
  if (!q.m) return [q];
  const { m: _, ...a } = q, [x, y, z] = a.at ?? [0, 0, 0], [p, t, r] = a.r ?? [0, 0, 0];
  const b = { ...a, at: [-x, y, z], r: [p, -t, -r] };
  if (a.s === 'tube') b.p = a.p.map(([i, j, k]) => [-i, j, k]);
  if (a.s === 'cut') b.p = a.p.map(([i, j]) => [-i, j]).reverse();
  return [a, b];
};
/** Turns, scales and moves parts as one, their own turns kept. */
const grp = (parts, at = [0, 0, 0], r = [0, 0, 0], k = 1, j) => {
  const turnBy = new Quaternion().setFromEuler(new Euler(...r.map((v) => v * RAD)));
  return parts.flat(9).flatMap(flip).map((q) => ({ ...place([{ ...q, at: [0, 0, 0] }], [0, 0, 0], k)[0], at: (q.at ?? [0, 0, 0]).map((n) => n * k) })).map((q) => {
    const v = new Vector3(...q.at).applyQuaternion(turnBy).add(new Vector3(...at));
    const e = new Euler().setFromQuaternion(turnBy.clone().multiply(new Quaternion().setFromEuler(new Euler(...(q.r ?? [0, 0, 0]).map((n) => n * RAD)))));
    return { ...q, at: [v.x, v.y, v.z], r: [e.x, e.y, e.z].map((n) => +(n / RAD).toFixed(2)), ...(j === undefined ? {} : { j }) };
  });
};
/** Made upright facing you, laid on its back on the table. */
const lay = (parts, [x, y, z], yaw = 0, k = 1) => grp(parts, [x, y, z], [-90, 0, yaw], k);
/** Made upright and centred, `h` high, leaning back `tilt` degrees on its lower edge. */
const lean = (parts, h, at, tilt = 14, yaw = 0, k = 1) => grp(grp(grp(parts, [0, h / 2, 0]), [0, 0.006, 0], [-tilt, 0, 0]), at, [0, yaw, 0], k);

// ------------------------------------------------------------------ cards, boxes, dice, tokens
const rr = (w, h, r) => rounded([[-w / 2, -h / 2, r], [w / 2, -h / 2, r], [w / 2, h / 2, r], [-w / 2, h / 2, r]]).filter((_, i) => r === 0 || i % 9 % 2 === 0);
const plate = (w, h, d, c, at, o = {}) => cut(rr(w, h, o.k ?? 0.03), d, c, at, { e: Math.min(0.003, d / 3), f: 'satin', ...o, k: undefined });
/** A card, its face to +z: rim, face, back, and what is on the face (z from 0). */
const card = (face, art = [], { w = 0.44, h = 0.64, rim = 'f6f1e6', back = '39414f', m = 0.022, r = 0.035 } = {}) => [
  cut(rr(w, h, r), 0.012, rim, [0, 0, 0], { e: 0.003 }),
  cut(rr(w - m * 2, h - m * 2, r * 0.6), 0.008, face, [0, 0, 0.0065], { e: 0.001 }),
  cut(rr(w - m * 2, h - m * 2, r * 0.6), 0.008, back, [0, 0, -0.0065], { e: 0.001 }),
  ...grp(art, [0, 0, 0.0145]),
];
/** A pile of cards, backs up. */
const deck = (w, d, t, back, [x, y, z], yaw = 0, rim = 'f1ebde') => grp([box([w, t, d, 0.012], rim, [0, t / 2, 0], { f: 'matte' }), plate(w - 0.045, d - 0.045, 0.008, back, [0, t + 0.0015, 0], { r: FLAT })], [x, y, z], [0, yaw, 0]);
/** The box with its lid off. */
const tray = (w, d, h, c, inside, [x, y, z] = [0, 0, 0], yaw = 0, t = 0.035) => grp([
  box([w, 0.03, d, 0.01], c, [0, 0.015, 0]), box([w - t * 2 + 0.004, 0.02, d - t * 2 + 0.004, 0.004], inside, [0, 0.036, 0], { f: 'matte' }),
  ...[-1, 1].map((s) => box([w, h, t, 0.012], c, [0, h / 2, s * (d / 2 - t / 2)])), ...[-1, 1].map((s) => box([t, h, d - t, 0.012], c, [s * (w / 2 - t / 2), h / 2, 0])),
], [x, y, z], [0, yaw, 0]);
/** The lid stood on edge: a shallow box with its outside to you. */
const lid = (w, h, d, c, at, tilt = 0, yaw = 0, trim) => lean([box([w, h, d, 0.018], c, [0, 0, 0]), ...(trim ? trim.map((q) => grp([q], [0, 0, d / 2])) : [])].flat(), h, at, tilt, yaw);
const PIPS = { 0: [], 1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, 1], [1, 1], [-1, -1], [1, -1]], 5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]], 6: [[-1, 1], [-1, 0], [-1, -1], [1, 1], [1, 0], [1, -1]] };
const pips = (n, c, s = 0.2) => PIPS[n].map(([x, y]) => cyl([s * 0.09, s * 0.09, 0.012, 0.003], c, [x * s * 0.26, y * s * 0.26, 0], { r: FACE }));
/** A die standing on its foot. `faces`: front, right, top, back, left. */
const die = (s, c, faces, at, yaw = 0, f = 'gloss') => grp([box([s, s, s, s * 0.14], c, [0, s / 2, 0], { f }), ...[[0, 0, 0], [0, 90, 0], [-90, 0, 0], [0, 180, 0], [0, -90, 0]].flatMap((r, i) => (faces[i] ? grp(grp(faces[i], [0, 0, s / 2]), [0, s / 2, 0], r) : []))], at, [0, yaw, 0]);
const d6 = (s, c, dot, n, at, yaw, f) => die(s, c, n.map((v) => pips(v, dot, s)), at, yaw, f);
const disc = (r, t, c, at, o = {}) => cyl([r, r, t, Math.min(0.006, t / 3)], c, [at[0], at[1] + t / 2, at[2]], o);
const dot = (r, c, x, y, z = 0, d = 0.012, f = 'satin') => cyl([r, r, d, 0.003], c, [x, y, z], { r: FACE, f });
const MEEPLE = [[-0.5, 0], [-0.12, 0], [0, 0.22], [0.12, 0], [0.5, 0], [0.3, 0.42], [0.55, 0.52], [0.52, 0.68], [0.2, 0.7], [0.22, 0.88], [0.12, 1], [-0.12, 1], [-0.22, 0.88], [-0.2, 0.7], [-0.52, 0.68], [-0.55, 0.52], [-0.3, 0.42]];
const scale = (pts, k, l = k) => pts.map(([x, y]) => [+(x * k).toFixed(4), +(y * l).toFixed(4)]);
const meeple = (c, k, at, yaw = 0, d = 0.07) => grp([cut(scale(MEEPLE, k), d * (k / 0.22), c, [0, 0, 0], { e: 0.01 })], at, [0, yaw, 0]);
const ngon = (n, r, a = 0) => Array.from({ length: n }, (_, i) => [+(r * Math.cos((a + (i * 360) / n) * RAD)).toFixed(4), +(r * Math.sin((a + (i * 360) / n) * RAD)).toFixed(4)]);
const oval = (a, b, n = 10) => ngon(n, 1).map(([x, y]) => [x * a, y * b]);

/** A solid with flat faces from its corners: one plate to a face, standing on the face named by `foot`. */
const solid = (corners, c, size, at, { f = 'gloss', foot = 0, yaw = 0, art, tint } = {}) => {
  const V = corners.map((v) => new Vector3(...v)), top = Math.max(...V.map((v) => v.length()));
  V.forEach((v) => v.multiplyScalar(size / top));
  const faces = [];
  for (let a = 0; a < V.length; a++) for (let b = a + 1; b < V.length; b++) for (let k = b + 1; k < V.length; k++) {
    const n = V[b].clone().sub(V[a]).cross(V[k].clone().sub(V[a])).normalize();
    if (n.dot(V[a]) < 0) n.negate();
    const h = n.dot(V[a]);
    if (n.length() < 0.5 || V.some((v) => n.dot(v) > h + 1e-3 * size) || faces.some((q) => q.n.dot(n) > 0.999)) continue;
    faces.push({ n, h, v: V.filter((v) => n.dot(v) > h - 3e-3 * size) });
  }
  const sit = new Quaternion().setFromUnitVectors(faces[foot].n, new Vector3(0, -1, 0)), d = size * 0.07;
  const parts = faces.flatMap(({ n, h, v }, i) => {
    const u = v[0].clone().sub(n.clone().multiplyScalar(h)).normalize(), w = n.clone().cross(u);
    const flat = v.map((p) => [p.dot(u), p.dot(w)]).sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0])).map((p) => p.map((k) => +k.toFixed(4)));
    const e = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(u, w, n));
    const r = [e.x, e.y, e.z].map((k) => k / RAD);
    return [
      cut(flat, d, tint?.(i, faces.length) ?? c, n.clone().multiplyScalar(h - d / 2).toArray(), { r, e: size * 0.022, f }),
      // Pictures: made upright on +z, turned so that their top is at the face's first corner; none underneath.
      ...(art && n.dot(faces[foot].n) < 0.45 ? grp(grp(art(i, size), [0, 0, 0], [0, 0, -90]), n.clone().multiplyScalar(h).toArray(), r) : []),
    ];
  });
  const e = new Euler().setFromQuaternion(sit);
  return grp(grp(parts, [0, faces[foot].h, 0], [e.x, e.y, e.z].map((k) => k / RAD)), at, [0, yaw, 0]);
};
const G = (1 + Math.sqrt(5)) / 2, S2 = [-1, 1];
const D4 = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], D8 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const D20 = S2.flatMap((a) => S2.flatMap((b) => [[0, a, b * G], [a, b * G, 0], [b * G, 0, a]]));
const D12 = [...S2.flatMap((a) => S2.flatMap((b) => S2.map((c) => [a, b, c]))), ...S2.flatMap((a) => S2.flatMap((b) => [[0, a / G, b * G], [a / G, b * G, 0], [b * G, 0, a / G]]))];
const D10 = [[0, 1.05, 0], [0, -1.05, 0], ...Array.from({ length: 10 }, (_, i) => [Math.cos(i * 36 * RAD), (i % 2 ? 1 : -1) * 0.1109, Math.sin(i * 36 * RAD)])];

// ------------------------------------------------------------------ jigsaw
const TAB = [[0, 0], [0.41, 0], [0.43, 0.06], [0.37, 0.13], [0.4, 0.22], [0.5, 0.25], [0.6, 0.22], [0.63, 0.13], [0.57, 0.06], [0.59, 0]];
const side = (a, b, s) => (s ? TAB : TAB.slice(0, 1)).map(([t, u]) => [+(a[0] + (b[0] - a[0]) * t + (b[1] - a[1]) * u * s).toFixed(3), +(a[1] + (b[1] - a[1]) * t - (b[0] - a[0]) * u * s).toFixed(3)]);
const sign = (i, j, k) => ((i * 7 + j * 13 + k * 5 + i * j) % 3 ? 1 : -1);
/** One piece of a grid: which way each side bulges is shared with its neighbour. */
const pieceOf = (i, j, cols, rows, w, h) => [
  ...side([-w / 2, -h / 2], [w / 2, -h / 2], j === 0 ? 0 : sign(i, j, 0)), ...side([w / 2, -h / 2], [w / 2, h / 2], i === cols - 1 ? 0 : sign(i + 1, j, 1)),
  ...side([w / 2, h / 2], [-w / 2, h / 2], j === rows - 1 ? 0 : -sign(i, j + 1, 0)), ...side([-w / 2, h / 2], [-w / 2, -h / 2], i === 0 ? 0 : -sign(i, j, 1)),
];
/** `tint(i, j)`: the colour of a piece, or nothing where it isn't laid yet. j counts away from you. */
const jigsaw = (cols, rows, w, h, tint, [x, y, z], t = 0.028) => many(cols, (i) => many(rows, (j) => {
  const c = tint(i, j);
  return c ? [cut(pieceOf(i, j, cols, rows, w, h), t, c, [x + (i - (cols - 1) / 2) * w, y + t / 2, z - (j - (rows - 1) / 2) * h], { r: FLAT, e: 0.006 })] : [];
}));
const loose = (i, j, w, h, c, [x, y, z], yaw, t = 0.028, tip = 0) => cut(pieceOf(i, j, 9, 9, w, h), t, c, [x, y + t / 2, z], { r: [-90 + tip, 0, yaw], e: 0.006 });

// ------------------------------------------------------------------ small reliefs for cards, facing +z, about 0.3 across
const lemon = (r, c = 'f7c62f', pale = 'fdf0b0') => [dot(r, c, 0, 0, 0, 0.03), dot(r * 0.88, pale, 0, 0, 0.012, 0.02), cut(star(r * 0.8, r * 0.3, 8), 0.02, c, [0, 0, 0.02], { e: 0.004, f: 'gloss' })];
const strawberry = (k) => grp([
  cut([[0, -0.5], [0.3, -0.2], [0.42, 0.15], [0.25, 0.36], [0, 0.32], [-0.25, 0.36], [-0.42, 0.15], [-0.3, -0.2]], 0.16, 'e23b34', [0, 0, 0.06], { o: 1, e: 0.07, f: 'gloss' }),
  cut(star(0.3, 0.1, 5), 0.05, '4fa53c', [0, 0.36, 0.13], { e: 0.01 }), ...[[-0.2, 0.08], [0.02, 0.12], [0.22, 0.06], [-0.1, -0.12], [0.12, -0.14], [0, -0.32]].map(([x, y]) => box([0.035, 0.06, 0.02, 0.009], 'ffe08a', [x, y, 0.142])),
], [0, 0, 0], [0, 0, 0], k);
const leaf = (l, w, c, at, turnBy = 0, o = {}) => cut([[0, 0], [w / 2, l * 0.35], [w * 0.36, l * 0.75], [0, l], [-w * 0.36, l * 0.75], [-w / 2, l * 0.35]], 0.018, c, at, { o: 1, e: 0.006, r: [0, 0, turnBy], f: 'matte', ...o });
const berries = (r, c, spots) => spots.flatMap(([x, y, z = 0]) => [blob([r, r, r * 0.7], c, [x, y, z + r * 0.3], { f: 'satin' }), cut(star(r * 0.42, r * 0.2, 5), 0.01, '1f2f63', [x + r * 0.1, y + r * 0.12, z + r * 0.97], { e: 0.002 })]);
const mushroom = (k, cap = '8a5a3c') => grp([
  cut([[-0.13, -0.42], [0.13, -0.42], [0.1, -0.1], [0.12, 0.05], [-0.12, 0.05], [-0.1, -0.1]], 0.1, 'f3e6d0', [0, 0, 0.03], { o: 1, e: 0.03 }),
  cut([[-0.46, 0], [-0.3, -0.05], [0, -0.03], [0.3, -0.05], [0.46, 0], [0.38, 0.24], [0.16, 0.4], [-0.16, 0.4], [-0.38, 0.24]], 0.16, cap, [0, 0.02, 0.05], { o: 1, e: 0.06, f: 'satin' }),
], [0, 0, 0], [0, 0, 0], k);

// ------------------------------------------------------------------ Salad Master: food cards round a green salad box
add('wwbg008', [
  tray(1.12, 0.62, 0.3, 'cfe5cf', 'a9cfa8', [0, 0, -0.24]),
  // The salad pack is a drawn carton: a green rim and the cards it holds.
  box([1.18, 0.03, 0.05, 0.014], '8fc59b', [0, 0.3, 0.055], { f: 'gloss' }), box([1.18, 0.03, 0.05, 0.014], '8fc59b', [0, 0.3, -0.535], { f: 'gloss' }), box([0.05, 0.03, 0.62, 0.014], '8fc59b', [0.565, 0.3, -0.24], { m: 1, f: 'gloss' }),
  many(6, (i) => lean(card(['f3f7e6', '3f8f4a', 'f7e9c8'][i % 3], [], { back: '3f8f4a' }), 0.64, [-0.24 + (i % 2) * 0.03, 0.05, -0.42 + i * 0.045], 6, 0)),
  lean(card('9cc96a', lemon(0.15), { back: '3f8f4a' }), 0.64, [-0.7, 0, 0.36], 16, 24),
  lean(card('bfe3a0', [grp(strawberry(0.36), [0, 0, 0])], { back: '3f8f4a' }), 0.64, [-0.16, 0, 0.36], 14, 6),
  lean(card('f0b98a', [grp(mushroom(0.38), [0, 0, 0])], { back: '3f8f4a' }), 0.64, [0.36, 0, 0.36], 14, -8),
  lay(card('f2d27a', berries(0.06, '4467c4', [[-0.07, 0.06], [0.06, 0.08], [0, -0.03, 0.02], [-0.1, -0.09], [0.1, -0.06]]), { back: '3f8f4a' }), [0.78, 0.007, 0.62], -22),
  lay(card('f0a07a', [cut([[-0.17, 0.12], [-0.08, 0.16], [0.06, 0.09], [0.13, -0.04], [0.16, -0.2], [0.05, -0.12], [-0.06, 0.0], [-0.16, 0.05]], 0.06, '2f6b3c', [0, 0, 0.02], { o: 1, e: 0.025, f: 'gloss' }), cut([[-0.12, 0.07], [0.0, 0.03], [0.08, -0.05], [0.12, -0.16], [0.04, -0.09], [-0.05, 0.02]], 0.05, 'f4a92c', [-0.015, -0.03, 0.035], { o: 1, e: 0.02 })], { back: '3f8f4a' }), [-0.34, 0.007, 0.86], 12),
  deck(0.44, 0.64, 0.12, '3f8f4a', [0.22, 0, 0.94], 14),
]);

// ------------------------------------------------------------------ Midnight Brunch: monsters bidding for a horrid table
const NIGHT = { rim: '1b1d24', back: '7d2a22' };
const ghost = (k) => grp([cut([[-0.3, -0.4], [-0.18, -0.32], [-0.06, -0.42], [0.06, -0.33], [0.18, -0.42], [0.3, -0.34], [0.32, 0.05], [0.24, 0.32], [0, 0.44], [-0.24, 0.32], [-0.32, 0.05]], 0.12, 'eef4ea', [0, 0, 0.05], { o: 1, e: 0.05 }), blob([0.055, 0.075, 0.02], '15171c', [0.11, 0.12, 0.11], { m: 1 }), blob([0.07, 0.05, 0.02], '15171c', [0, -0.05, 0.11])], [0, 0, 0], [0, 0, 0], k);
const skull = (k, c = 'f0ead8', hole = '15171c') => grp([cut([[-0.18, -0.36], [0.18, -0.36], [0.2, -0.16], [0.34, -0.02], [0.36, 0.2], [0.2, 0.42], [-0.2, 0.42], [-0.36, 0.2], [-0.34, -0.02], [-0.2, -0.16]], 0.14, c, [0, 0, 0.05], { o: 1, e: 0.06 }), blob([0.095, 0.1, 0.03], hole, [0.155, 0.08, 0.115], { m: 1 }), cut([[-0.05, -0.05], [0.05, -0.05], [0, 0.06]], 0.02, hole, [0, -0.08, 0.118]), ...[-0.1, 0, 0.1].map((x) => box([0.016, 0.13, 0.02, 0.006], hole, [x, -0.27, 0.115]))], [0, 0, 0], [0, 0, 0], k);
const bat = (k, c = '2a2338') => grp([cut([[0, 0.12], [0.07, 0.2], [0.09, 0.08], [0.3, 0.24], [0.5, 0.06], [0.36, 0.04], [0.28, -0.08], [0.16, -0.02], [0, -0.18], [-0.16, -0.02], [-0.28, -0.08], [-0.36, 0.04], [-0.5, 0.06], [-0.3, 0.24], [-0.09, 0.08], [-0.07, 0.2]], 0.06, c, [0, 0, 0.02], { e: 0.015 }), dot(0.02, 'ffd34a', -0.035, 0.05, 0.052), dot(0.02, 'ffd34a', 0.035, 0.05, 0.052)], [0, 0, 0], [0, 0, 0], k);
const pumpkin = [...[-0.075, 0.075].map((x) => cut(oval(0.085, 0.105, 10), 0.05, 'ec7a22', [x, -0.02, 0.01], { o: 1, e: 0.02 })), cut(oval(0.08, 0.115, 10), 0.06, 'f28b2c', [0, -0.02, 0.018], { o: 1, e: 0.024 }), cut([[-0.018, 0], [0.018, 0], [0.034, 0.07], [0.004, 0.06]], 0.03, '6f8f3c', [0, 0.09, 0.01], { e: 0.006 }), cut([[-0.025, -0.018], [0.025, -0.018], [0, 0.024]], 0.012, 'ffe27a', [0.055, 0.012, 0.047], { m: 1, f: 'glow', e: 0.002 }), cut([[-0.08, 0.02], [-0.03, 0], [0.03, 0], [0.08, 0.02], [0.04, -0.03], [-0.04, -0.03]], 0.012, 'ffe27a', [0, -0.055, 0.05], { f: 'glow', e: 0.002 })];
add('gu554', [
  tray(0.62, 1.0, 0.22, '22332f', '3f7d6c', [-0.72, 0, -0.1], 12), deck(0.44, 0.64, 0.1, '7d2a22', [-0.74, 0.045, -0.14], 12, '1b1d24'),
  // The dining table: a row of food cards to bid for.
  lay(card('5fa58a', [cut(oval(0.17, 0.11, 12), 0.03, 'd9dde2', [0, -0.02, 0.01], { o: 1, e: 0.01, f: 'metal' }), blob([0.1, 0.06, 0.05], 'a9d14a', [0, 0.0, 0.04], { f: 'gloss' }), tube([[-0.07, 0.03, 0.06], [-0.1, 0.12, 0.05], [-0.04, 0.17, 0.04]], [0.014, 0.008], 'e58fb0')], NIGHT), [-0.1, 0.007, 0.52], 4),
  lay(card('5fa58a', [tube([[-0.12, -0.1, 0.03], [0, 0, 0.03], [0.12, 0.1, 0.03]], [0.022, 0.022], 'f0ead8'), blob([0.035, 0.035, 0.03], 'f0ead8', [-0.14, -0.08, 0.03]), blob([0.035, 0.035, 0.03], 'f0ead8', [-0.1, -0.13, 0.03]), blob([0.035, 0.035, 0.03], 'f0ead8', [0.14, 0.08, 0.03]), blob([0.035, 0.035, 0.03], 'f0ead8', [0.1, 0.13, 0.03]), blob([0.07, 0.06, 0.05], 'b5483a', [0, 0, 0.03])], NIGHT), [0.42, 0.007, 0.5], -3),
  // Monsters played.
  lean(card('2f6f63', [grp(ghost(0.42), [0, 0, 0])], NIGHT), 0.64, [-0.06, 0, -0.06], 12, 10), lean(card('5a3d7a', [grp(skull(0.4), [0, 0, 0])], NIGHT), 0.64, [0.42, 0, -0.1], 12, -4), lean(card('c8622a', [grp(bat(0.36), [0, 0.02, 0])], NIGHT), 0.64, [0.88, 0, 0.0], 12, -22),
  // What holds them up: the next cards, still a pile.
  deck(0.64, 0.44, 0.3, '7d2a22', [0.4, 0, -0.42], 0, '1b1d24'), deck(0.44, 0.44, 0.3, '7d2a22', [0.86, 0, -0.33], -14, '1b1d24'), deck(0.44, 0.44, 0.3, '7d2a22', [-0.1, 0, -0.38], 8, '1b1d24'),
  lay(card('6a4a8a', pumpkin, NIGHT), [0.95, 0.007, 0.54], -14),
]);

// ------------------------------------------------------------------ two big square jigsaws from one maker
const partly = (cols, rows, w, paint, gone) => jigsaw(cols, rows, w, w, (i, j) => (gone(i, j) ? null : paint(i, j)), [0, 0, 0.14]);
{
  // Copper towers on a green plain under a violet dusk, orange in the clouds.
  const paint = (i, j) => {
    const x = i - 3.5, top = [[2, 2, 3, 5, 6, 4, 3, 2][i]][0];
    if (j < 2) return ['4c7a2e', '6f9a35', '2f5a34', '5a8c30'][(i * 3 + j) % 4];
    if (j < top) return ['b06a52', '8f4b45', 'c98560'][(i + j * 2) % 3];
    if (j < 4) return Math.abs(x) > 2 ? '4a5f8c' : '5b6fa3';
    return j === 7 ? ['f0a04c', 'e8b765', '6f63a8', '8a72b8', 'f0a04c', 'f3bd68', '7a68b0', '5f5aa0'][i] : ['6a62a8', '7d6fb8', '5868a8'][(i + j) % 3];
  };
  const gone = (i, j) => (i > 5 && j > 5) || (i === 5 && j === 7) || (i === 7 && j === 4) || (i === 7 && j === 5);
  add('hpp-scr-010', [
    partly(8, 8, 0.17, paint, gone),
    loose(7, 7, 0.17, 0.17, '5f5aa0', [0.62, 0, -0.62], 28), loose(6, 7, 0.17, 0.17, 'f0a04c', [0.86, 0, -0.42], -36), loose(6, 6, 0.17, 0.17, '7d6fb8', [0.84, 0, -0.1], 64), loose(5, 7, 0.17, 0.17, 'f3bd68', [0.38, 0, -0.72], 14), loose(3, 4, 0.17, 0.17, 'c98560', [0.9, 0, 0.22], 110), loose(4, 2, 0.17, 0.17, '6f9a35', [0.92, 0, 0.5], 12),
    // The box, stood behind, its base open and full of pieces.
    tray(0.9, 0.6, 0.2, '3d4f86', 'f2efe8', [-0.42, 0, -1.02], 6), many(9, (i) => loose(i % 4, 3 + (i % 3), 0.17, 0.17, ['b06a52', '6f9a35', '6a62a8', 'f0a04c', '4a5f8c'][i % 5], [-0.7 + (i % 5) * 0.14, 0.05 + (i % 3) * 0.03, -1.12 + (i % 2) * 0.17 - (i % 5) * 0.012], i * 47, 0.028, (i % 3) * 7)),
  ], { view: [-0.35, 0.85] });
}
{
  // Broken blue arches, a dead tree, and light like water running down from it.
  const paint = (i, j) => {
    const glow = [[1, 1, 1, 1, 0, 1, 1], [1, 0, 1, 1, 1, 1, 0], [0, 0, 1, 0, 1, 0, 0]];
    if (j < 3) return glow[j][i] ? ['2fe0b0', '63f0c8', '1fb99a'][(i + j) % 3] : '12525c';
    const arch = i === 0 || i === 6 || (j === 6 && i > 0 && i < 6 && i !== 3) || i === 1 || i === 5;
    if (i === 3 && j < 5) return '3a2f4c';
    if (j < 6 && i > 1 && i < 5) return ['4a63d8', '6a7ff0', '3b4fc0'][(i + j) % 3];
    return arch && j < 7 ? ['2a3566', '34427a', '222b56'][(i * 2 + j) % 3] : ['3f57c4', '7f9cf4', '2f45a8'][(i + j) % 3];
  };
  const gone = (i, j) => j === 7 ? i < 3 || i === 6 : (j === 6 && i < 2) || (i === 0 && j === 5) || (i === 6 && j === 0);
  add('hpp-scr-007', [
    jigsaw(7, 8, 0.18, 0.155, (i, j) => (gone(i, j) ? null : paint(i, j)), [0.1, 0, 0.05]),
    [[0, 7, '3f57c4', -0.78, -0.62, 22], [1, 7, '7f9cf4', -0.5, -0.76, -30], [2, 7, '2f45a8', -0.2, -0.8, 60], [0, 6, '34427a', -0.86, -0.3, 100], [1, 6, '2a3566', -0.8, 0.02, 14], [0, 5, '222b56', -0.86, 0.32, -50], [6, 0, '63f0c8', 0.92, 0.6, 24], [6, 7, '7f9cf4', 0.96, -0.52, -20]].map(([i, j, c, x, z, a]) => loose(i, j, 0.18, 0.155, c, [x, 0, z], a)),
    // Pieces sorted by colour in the lid.
    tray(0.62, 0.86, 0.16, '27346f', 'f2efe8', [1.28, 0, 0.1], -8), many(10, (i) => loose(i % 5, 2 + (i % 4), 0.18, 0.155, i < 6 ? ['2fe0b0', '1fb99a', '63f0c8'][i % 3] : ['3b4fc0', '6a7ff0'][i % 2], [1.13 + (i % 3) * 0.15, 0.05 + (i % 2) * 0.03, -0.18 + Math.floor(i / 3) * 0.18], i * 53, 0.028, (i % 3) * 6)),
  ], { view: [0.35, 0.85] });
}

// ------------------------------------------------------------------ Tiny Epic: seven little puzzles, one long navy box
{
  const seven = [
    ['8fc4e8', 'd8c06a', '5f9a3f', '3f7a34'], ['e07a3a', '8c3f2c', 'f0b04c', '4c6a8c'], ['241f4c', '6a3fa0', 'c04a9a', '2f58b0'], ['f0b35c', 'c9713a', '8a4f2c', 'e8d0a0'],
    ['5fc0e0', '3f9a5c', 'e8d06a', '2f6f8c'], ['3f4a3a', '7fae3c', '8c2f2c', 'b8c4b0'], ['e8a04c', '6f7f94', '3a4250', 'c8d4dc'],
  ];
  const spots = [[-0.93, -0.2, 0], [-0.31, -0.2, 0], [0.31, -0.2, 0], [0.93, -0.2, 0], [-0.62, 0.26, 0], [0, 0.26, 0], [0.62, 0.26, 0]];
  add('glgtepz01', [
    spots.map(([x, z], n) => jigsaw(3, 2, 0.17, 0.17, (i, j) => ((n === 6 && i === 2 && j === 0) || (n === 3 && i === 2) ? null : seven[n][j ? (i % 2 ? 1 : 0) : 2 + (i % 2)]), [x, 0, z], 0.026)),
    loose(2, 0, 0.17, 0.17, seven[6][2], [1.0, 0, 0.36], 30, 0.026), loose(2, 0, 0.17, 0.17, seven[3][2], [1.22, 0, -0.04], -40, 0.026), loose(2, 1, 0.17, 0.17, seven[3][0], [1.26, 0, -0.32], 20, 0.026),
    // The box holds seven little boxes side by side.
    tray(1.86, 0.5, 0.34, '1f3a68', '16284a', [0, 0, -0.72]), ...seven.map((c, n) => box([0.225, 0.42, 0.38, 0.01], n % 2 ? '27457c' : '203a6c', [-0.75 + n * 0.25, 0.255, -0.72], { f: 'satin' })), ...seven.map((c, n) => plate(0.15, 0.2, 0.012, c[[0, 2, 2, 0, 0, 1, 0][n]], [-0.75 + n * 0.25, 0.468, -0.74], { r: FLAT, f: 'gloss' })), ...seven.map((c, n) => plate(0.1, 0.06, 0.008, c[[2, 3, 1, 1, 1, 3, 1][n]], [-0.75 + n * 0.25, 0.476, -0.69], { r: FLAT, f: 'gloss', k: 0.01 })),
    ...[-0.6, 0, 0.6].map((x) => box([0.5, 0.05, 0.01, 0.004], 'd8b45a', [x, 0.17, -0.468], { f: 'metal' })),
  ], { view: [-0.4, 0.7] });
}

// ------------------------------------------------------------------ Elevenses: a spread of morning tea, and sugar for the winner
{
  const TEA = { rim: 'fff6e4', back: 'd98e80' }, china = 'fffdf6', pink = 'e79a92', gold = 'd9a94c';
  const cup = [cut([[-0.13, 0.08], [0.13, 0.08], [0.1, -0.05], [0.04, -0.1], [-0.04, -0.1], [-0.1, -0.05]], 0.07, china, [0, 0, 0.03], { e: 0.025, f: 'gloss' }), ring([0.045, 0.014], china, [0.145, 0.01, 0.03], { f: 'gloss' }), box([0.25, 0.02, 0.03, 0.008], 'a8672e', [0, 0.075, 0.052]), cut(oval(0.18, 0.03, 12), 0.05, pink, [0, -0.115, 0.03], { o: 1, e: 0.012, f: 'gloss' })];
  const pot = [blob([0.13, 0.11, 0.05], pink, [-0.01, -0.02, 0.045], { f: 'gloss' }), tube([[0.09, -0.05, 0.03], [0.16, 0.0, 0.03], [0.18, 0.08, 0.03]], [0.024, 0.014], pink, { f: 'gloss' }), ring([0.055, 0.013], pink, [-0.14, 0.0, 0.03], { f: 'gloss' }), blob([0.06, 0.02, 0.05], china, [-0.01, 0.085, 0.03], { f: 'gloss' }), blob([0.02, 0.02, 0.02], gold, [-0.01, 0.115, 0.03])];
  const cake = [cut([[-0.14, -0.1], [0.14, -0.1], [0.14, 0.06], [-0.14, 0.06]], 0.06, 'f2cf8e', [0, 0, 0.02], { e: 0.01 }), box([0.285, 0.03, 0.066, 0.008], 'e2606a', [0, -0.02, 0.022]), cut([[-0.15, 0.03], [-0.1, 0], [-0.05, 0.03], [0, 0], [0.05, 0.03], [0.1, 0], [0.15, 0.03], [0.14, 0.09], [-0.14, 0.09]], 0.07, china, [0, 0.03, 0.022], { e: 0.012, f: 'gloss' }), blob([0.03, 0.03, 0.03], 'd8323c', [0, 0.145, 0.03], { f: 'gloss' })];
  const sandwich = [cut([[-0.15, -0.1], [0.15, -0.1], [-0.15, 0.14]], 0.03, 'f8e8c4', [0, 0, 0.012]), cut([[-0.16, -0.11], [0.165, -0.11], [-0.16, 0.15]], 0.016, '7fb552', [0, 0, 0.034]), cut([[-0.15, -0.1], [0.15, -0.1], [-0.15, 0.14]], 0.03, 'fdf1d6', [0, 0, 0.056])];
  add('grl-ele-006-603', [
    tray(0.98, 0.66, 0.26, 'fdeccb', 'f4d4b4', [0, 0, -0.5]), deck(0.44, 0.5, 0.12, 'd98e80', [-0.23, 0.045, -0.5]), deck(0.4, 0.5, 0.09, 'e9c7a8', [0.23, 0.045, -0.5]),
    lean(card('eda79a', cup, TEA), 0.64, [-0.52, 0, -0.06], 15, 12), lean(card('a9cbb0', pot, TEA), 0.64, [0, 0, -0.08], 14), lean(card('9fc0dc', cake, TEA), 0.64, [0.52, 0, -0.06], 15, -12),
    lay(card('c9a8d0', sandwich, TEA), [-0.66, 0.007, 0.52], 8),
    // The sugar bowl card, and the cubes.
    lay(card('f7dccd', [dot(0.17, china, 0, 0, 0, 0.012), ring([0.165, 0.01], pink, [0, 0, 0.004])], TEA), [0.12, 0.007, 0.5], -4), many(9, (i) => { const [x, y, z] = [[-0.09, 0, -0.06], [0.01, 0, -0.09], [0.1, 0, -0.03], [-0.07, 0, 0.05], [0.03, 0, 0.02], [0.08, 0, 0.09], [-0.03, 1, -0.02], [0.06, 1, 0.03], [0.01, 2, 0.0]][i]; return box([0.078, 0.078, 0.078, 0.01], i % 2 ? 'fffefa' : 'f4f1ea', [0.12 + x, 0.068 + y * 0.077, 0.5 + z], { r: [0, i * 23, 0], f: 'matte' }); }),
    [[0.52, 0.5, 20], [0.62, 0.42, 50], [0.64, 0.58, 5], [0.78, 0.5, 33]].map(([x, z, a]) => box([0.078, 0.078, 0.078, 0.01], 'fffefa', [x, 0.039, z], { r: [0, a, 0], f: 'matte' })),
  ]);
}

// ------------------------------------------------------------------ Bacon: wavy rashers on turquoise
{
  const DINER = { rim: 'fdf3dc', back: '2fb3b0' };
  const wave = (l, a, n = 24) => Array.from({ length: n + 1 }, (_, i) => [-l / 2 + (l * i) / n, a * Math.sin((i / n) * Math.PI * 3)]);
  /** A rasher lying along x: lean red, a stripe of fat, a dark edge. */
  const rasher = (l, w, a, d = 0.03) => [['c4492f', -0.5, 0.5, 0], ['f7cfae', -0.32, -0.12, 0.006], ['f9dcc0', 0.14, 0.28, 0.006], ['8f2f20', 0.42, 0.5, 0.005]].map(([c, lo, hi, z]) => cut([...wave(l, a).map(([x, y]) => [x, y + lo * w]), ...wave(l, a).reverse().map(([x, y]) => [x, y + hi * w])].map((p) => p.map((v) => +v.toFixed(3))), d + z * 2, c, [0, 0, d / 2], { e: 0.004, f: 'gloss' }));
  const token = (at, yaw) => [...lay(rasher(0.3, 0.09, 0.014, 0.022), [at[0], at[1] + 0.004, at[2]], yaw), ...lay([cut([...wave(0.33, 0.014).map(([x, y]) => [x, y - 0.062]), ...wave(0.33, 0.014).reverse().map(([x, y]) => [x, y + 0.062])].map((q) => q.map((v) => +v.toFixed(3))), 0.018, '35b8b4', [0, 0, 0.009], { e: 0.003 })], at, yaw)];
  add('alpgme-ba', [
    tray(0.86, 0.86, 0.3, '35b8b4', 'fdf3dc', [-0.1, 0, -0.42]), deck(0.42, 0.62, 0.14, 'c4492f', [-0.33, 0.045, -0.42]), deck(0.34, 0.62, 0.1, '2fb3b0', [0.1, 0.045, -0.42]),
    lean(card('8fdcd6', [grp(rasher(0.5, 0.13, 0.03), [-0.02, 0, 0], [0, 0, 62])], DINER), 0.64, [-0.42, 0, 0.12], 15, 10), lean(card('fbe2b4', [grp(rasher(0.36, 0.1, 0.022), [0, 0.12, 0], [0, 0, 12]), grp(rasher(0.36, 0.1, 0.022), [0, -0.11, 0], [0, 0, 12])], DINER), 0.64, [0.12, 0, 0.12], 15, -8),
    // The frying pan card, the arrows that rank who went out, and rashers won.
    lay(card('f7dca0', [cut(star(0.2, 0.15, 14), 0.01, 'fdf0cf', [0, 0, 0], { e: 0.002 }), cyl([0.1, 0.085, 0.03, 0.01], '30323a', [-0.02, -0.06, 0.012], { r: FACE }), cyl([0.082, 0.082, 0.01, 0.002], '4a4d57', [-0.02, -0.06, 0.028], { r: FACE }), tube([[0.07, -0.02, 0.014], [0.17, 0.03, 0.014]], [0.016, 0.02], '30323a'), ...grp(rasher(0.22, 0.07, 0.014, 0.02), [-0.02, 0.1, 0.005], [0, 0, 10]), ...grp(rasher(0.14, 0.05, 0.01, 0.014), [-0.02, -0.06, 0.032], [0, 0, -14])], DINER), [0.62, 0.007, 0.3], -12),
    token([0.55, 0, -0.1], 14), token([0.56, 0.028, -0.1], -12), token([0.55, 0.056, -0.09], 6), token([0.56, 0.084, -0.1], 28), token([0.02, 0, 0.6], 16), token([0.12, 0, 0.84], -12),
    [0, 1, 2].map((i) => grp([cut([[-0.13, 0], [-0.06, 0.08], [-0.06, 0.05], [0.12, 0.05], [0.12, -0.05], [-0.06, -0.05], [-0.06, -0.08]], 0.03, ['e8613c', '35b8b4', 'f2b23c'][i], [0, 0.015, 0], { r: FLAT, e: 0.006 }), box([0.13, 0.012, 0.05, 0.004], 'fdf3dc', [0.04, 0.03, 0])], [-0.42, 0, 0.5 + i * 0.16], [0, 6 - i * 5, 0])),
  ]);
}

// ------------------------------------------------------------------ Lunar: half cards, moon above and night creature below
{
  const DARK = { rim: '3a3d46', back: '4a4e59', w: 0.4, h: 0.4 }, moon = 'eef3f6', eye = (c, x, y, z) => [dot(0.024, '14161c', -x, y, z), dot(0.024, '14161c', x, y, z), dot(0.012, c, -x, y, z + 0.008), dot(0.012, c, x, y, z + 0.008)];
  const phase = (n) => [dot(0.13, '414651', 0, 0, 0, 0.014), n === 4 ? dot(0.125, moon, 0, 0, 0.006, 0.02, 'glow') : cut([...Array.from({ length: 13 }, (_, i) => { const a = (90 - i * 15) * RAD; return [0.125 * Math.cos(a), 0.125 * Math.sin(a)]; }), ...Array.from({ length: 11 }, (_, i) => { const a = (-75 + i * 15) * RAD, k = [0.09, 0.05, 0, -0.07][n]; return [k * Math.cos(a), 0.125 * Math.sin(a)]; })], 0.02, moon, [0, 0, 0.008], { e: 0.002, f: 'glow' })];
  const owl = [...[-1, 1].map((s) => leaf(0.2, 0.1, '1f5fc0', [s * 0.05, -0.05, 0.01], s * -48)), cut([[-0.08, -0.13], [0.08, -0.13], [0.11, 0.0], [0.09, 0.12], [0.05, 0.09], [0, 0.11], [-0.05, 0.09], [-0.09, 0.12], [-0.11, 0.0]], 0.05, '4f9cf0', [0, 0, 0.025], { e: 0.015 }), ...eye('fff2a0', 0.042, 0.045, 0.051), cut([[-0.015, 0.01], [0.015, 0.01], [0, -0.025]], 0.02, 'e6eef4', [0, 0.02, 0.055])];
  const wolf = [cut([[-0.13, 0.14], [-0.05, 0.07], [0.05, 0.07], [0.13, 0.14], [0.12, 0.0], [0.05, -0.08], [0, -0.14], [-0.05, -0.08], [-0.12, 0.0]], 0.05, '3fae5c', [0, 0, 0.02], { e: 0.012 }), cut([[-0.05, 0.0], [0.05, 0.0], [0.03, -0.09], [0, -0.125], [-0.03, -0.09]], 0.02, 'a8e6b0', [0, 0, 0.045], { e: 0.004 }), ...eye('f7ffd0', 0.055, 0.025, 0.05), dot(0.016, '14161c', 0, -0.105, 0.058)];
  const tiger = [dot(0.036, 'f0802c', -0.09, 0.09, 0.0, 0.03), dot(0.036, 'f0802c', 0.09, 0.09, 0.0, 0.03), cut(oval(0.13, 0.125, 12), 0.05, 'f0802c', [0, -0.005, 0.02], { o: 1, e: 0.018 }), ...[-0.035, 0, 0.035].map((x) => cut([[-0.007, 0.03], [0.007, 0.03], [0, -0.03]], 0.012, '2a1c16', [x, 0.085, 0.046], { e: 0.002 })), ...[-1, 1].flatMap((s) => [0, 1].map((k) => cut([[0, -0.007], [0, 0.007], [-0.05, 0]], 0.012, '2a1c16', [s * 0.112, -0.01 - k * 0.04, 0.043], { e: 0.002, r: [0, 0, s > 0 ? 0 : 180] }))), cut(oval(0.05, 0.034), 0.02, 'fbe6c8', [0, -0.055, 0.045], { o: 1, e: 0.006 }), dot(0.015, '2a1c16', 0, -0.03, 0.058), ...eye('fff2a0', 0.05, 0.03, 0.048)];
  const ape = [cut(oval(0.12, 0.125, 12), 0.05, '8a35b8', [0, 0, 0.02], { o: 1, e: 0.018 }), cut(oval(0.075, 0.06, 12), 0.03, 'd69af0', [0, -0.045, 0.045], { o: 1, e: 0.01 }), box([0.17, 0.03, 0.03, 0.012], '5f1f86', [0, 0.065, 0.048]), ...eye('fbd0ff', 0.045, 0.03, 0.05), dot(0.008, '2b1238', -0.014, -0.03, 0.064), dot(0.008, '2b1238', 0.014, -0.03, 0.064)];
  const pair = (n, art, x, yaw) => [lean([...grp(card('1a1c22', phase(n), DARK), [0, 0.202, 0]), ...grp(card('1a1c22', art, DARK), [0, -0.202, 0])], 0.804, [x, 0, Math.abs(x) > 0.5 ? 0.12 : 0.03], 14, yaw)];
  const tile = (x, z, a, white, crescent) => grp([plate(0.17, 0.17, 0.03, white ? 'f2f3f5' : '30333c', [0, 0.015, 0], { r: FLAT }), crescent ? cut([...Array.from({ length: 9 }, (_, i) => { const t = (100 + i * 26) * RAD; return [0.05 * Math.cos(t), 0.05 * Math.sin(t)]; }), ...Array.from({ length: 7 }, (_, i) => { const t = (290 - i * 30) * RAD; return [0.018 + 0.042 * Math.cos(t), 0.042 * Math.sin(t)]; })], 0.012, white ? '30333c' : 'f2f3f5', [0, 0.031, 0], { r: FLAT, e: 0.002 }) : cyl([0.055, 0.055, 0.012, 0.002], white ? '30333c' : 'f2f3f5', [0, 0.031, 0])], [x, 0, z], [0, a, 0]);
  add('alpgme-lu', [
    tray(1.5, 0.7, 0.36, '30333c', '5a3f94', [0, 0, -0.42]), box([1.505, 0.08, 0.01, 0.004], '6b48b0', [0, 0.07, -0.068]), deck(0.4, 0.4, 0.16, '4a4e59', [-0.4, 0.045, -0.45], 0, '3a3d46'), deck(0.4, 0.4, 0.16, 'e9ebee', [0.1, 0.045, -0.45], 0, '3a3d46'),
    pair(1, ape, -0.69, 12), pair(2, owl, -0.23, 0), pair(3, wolf, 0.23, 0), pair(4, tiger, 0.69, -12),
    // The dial that counts tricks: silver, a dark ring, two little gems for markers.
    cyl([0.3, 0.31, 0.03, 0.008], 'b9c3cd', [0.42, 0.015, 0.62], { f: 'metal' }), cyl([0.24, 0.24, 0.012, 0.003], '59606c', [0.42, 0.031, 0.62]), cyl([0.13, 0.13, 0.012, 0.003], 'c9d2da', [0.42, 0.037, 0.62], { f: 'metal' }), many(12, (i) => box([0.008, 0.012, 0.055, 0.002], i > 6 && i < 10 ? 'e07a5c' : '2c3038', [0.42 + 0.27 * Math.cos(i * 30 * RAD), 0.028, 0.62 + 0.27 * Math.sin(i * 30 * RAD)], { r: [0, 90 - i * 30, 0] })), solid(D8, 'e0383c', 0.055, [0.3, 0.038, 0.76]), solid(D8, '35c8b8', 0.055, [0.58, 0.038, 0.52], { yaw: 30 }),
    tile(-0.6, 0.5, 8, true, true), tile(-0.38, 0.56, -10, true, false), tile(-0.56, 0.74, -6, false, true), tile(-0.32, 0.8, 14, false, false),
  ], { view: [-0.35, 0.42] });
}

// ------------------------------------------------------------------ fold-flat trays: soft walls held up by magnets in the pinched corners
/** `rim`: the floor's corners, going round. Outside in colour, inside near-black, a fin of folded cloth at each corner. */
const foldTray = (rim, h, c, inside, t = 20, finOut = 0.24) => {
  rim = [...rim].sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]));
  const n = rim.length, out = h * Math.sin(t * RAD), up = h * Math.cos(t * RAD);
  const grow = (d) => rim.map(([x, z], i) => { const u = (k) => { const [a, b] = [rim[k % n], rim[(k + 1) % n]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; }; const [p, q] = [u(i + n - 1), u(i)], s = 1 + p[0] * q[0] + p[1] * q[1]; return [x + (d * (p[0] + q[0])) / s, z + (d * (p[1] + q[1])) / s]; });
  const top = grow(out);
  return [
    cut(rim.map(([x, z]) => [x, -z]).reverse(), 0.03, c, [0, 0.017, 0], { r: FLAT, e: 0.008, f: 'matte' }), cut(grow(-0.02).map(([x, z]) => [x, -z]).reverse(), 0.02, inside, [0, 0.03, 0], { r: FLAT, e: 0.005, f: 'matte' }), cut(grow(-0.09).map(([x, z]) => [x, -z]).reverse(), 0.012, '2c2e34', [0, 0.037, 0], { r: FLAT, e: 0.003, f: 'matte' }),
    ...rim.flatMap((a, i) => {
      const b = rim[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]), long = Math.hypot(top[(i + 1) % n][0] - top[i][0], top[(i + 1) % n][1] - top[i][1]);
      const nx = (b[1] - a[1]) / len, nz = -(b[0] - a[0]) / len, wide = (k) => [[-len / 2 + k, k], [len / 2 - k, k], [long / 2 - k, h - k], [-long / 2 + k, h - k]];
      const wall = [cut(wide(0), 0.026, c, [0, 0, 0.012], { e: 0.006, f: 'matte' }), cut(wide(0.012), 0.02, inside, [0, 0, -0.008], { e: 0.004, f: 'matte' })];
      // The fin: two layers of the wall, pinched together and pointing out.
      const far = Math.hypot(top[i][0] - a[0], top[i][1] - a[1]), dir = Math.atan2(-(top[i][1] - a[1]), top[i][0] - a[0]) / RAD, tri = [[0, 0.0], [far + finOut, up + 0.05], [far * 0.96, up]];
      const fin = [cut(tri, 0.024, c, [0, 0, 0.014], { e: 0.005, f: 'matte' }), cut(tri, 0.024, c, [0, 0, -0.014], { e: 0.005, f: 'matte' }), tube([[far * 0.98, up + 0.004, 0], [far + finOut * 0.95, up + 0.048, 0]], [0.014, 0.012], inside, { f: 'soft' })];
      return [...grp(grp(wall, [0, 0, 0], [t, 0, 0]), [(a[0] + b[0]) / 2, 0.02, (a[1] + b[1]) / 2], [0, Math.atan2(nx, nz) / RAD, 0]), ...grp(fin, [a[0], 0.02, a[1]], [0, dir, 0])];
    }),
  ];
};
add('ggs60054ml', foldTray([[-0.84, 0.6], [-0.84, -0.6], [0.84, -0.6], [0.84, 0.6]], 0.27, '3fae22', '25272c', 20, 0.24), { view: [-0.55, 0.62] });
add('ggs60061ml', foldTray(ngon(6, 0.95).reverse().map(([x, y]) => [x, y]), 0.24, 'e0489a', '25272c', 24, 0.2), { view: [-0.35, 0.62] });

// ------------------------------------------------------------------ Dark Castle: a keep to drop dice through, a walled court, a turn tracker
{
  const stone = '5b5f68', dark = '43464f', pale = '747984', wood = '6b4a30';
  const bricks = (w, h, seed, row = 0.13) => many(Math.floor(h / row), (j) => many(3, (i) => ((i * 5 + j * 3 + seed) % 4 < 2 ? [box([w * 0.24, row * 0.62, 0.02, 0.008], (i + j + seed) % 3 ? pale : dark, [(-0.32 + i * 0.32 + (j % 2 ? 0.05 : -0.05)) * w, row * (j + 0.6), 0], { f: 'matte' })] : [])));
  const merlons = (n, w, y, z, d = 0.07) => many(n, (i) => box([w / (n * 1.75), 0.12, d, 0.01], pale, [-w / 2 + w / (n * 3.5) + (i * (w - w / (n * 1.75))) / (n - 1), y + 0.055, z], { f: 'matte' }));
  const arch = (w, h) => [[-w / 2, 0], [w / 2, 0], ...Array.from({ length: 9 }, (_, i) => { const a = i * 22.5 * RAD; return [(w / 2) * Math.cos(a), h - w / 2 + (w / 2) * Math.sin(a)]; }), [-w / 2, 0]].slice(0, -1);
  add('r4i44022', [
    // The keep, open on top: four walls.
    cut([[-0.4, 0], [-0.2, 0], ...arch(0.4, 0.44).slice(2).reverse(), [0.2, 0], [0.4, 0], [0.4, 1.34], [-0.4, 1.34]], 0.05, stone, [0, 0, -0.06], { e: 0.006, f: 'matte' }), box([0.8, 1.34, 0.05, 0.008], stone, [0, 0.67, -0.78], { f: 'matte' }), box([0.05, 1.34, 0.7, 0.008], stone, [0.375, 0.67, -0.42], { m: 1, f: 'matte' }),
    box([0.86, 0.07, 0.8, 0.012], dark, [0, 1.3, -0.42], { f: 'matte' }), box([0.62, 0.012, 0.56, 0.004], '17181c', [0, 1.337, -0.42], { f: 'matte' }),
    // The ramps inside, seen from above and through the door.
    cut([[-0.31, 0], [0.31, 0], [0.31, 0.36], [-0.31, 0.36]], 0.02, wood, [0, 0.06, 0.0], { r: [-58, 0, 0], f: 'matte' }), box([0.6, 0.02, 0.36, 0.006], wood, [0, 1.33, -0.54], { r: [18, 0, 0], f: 'matte' }),
    merlons(4, 0.86, 1.33, -0.055), merlons(4, 0.86, 1.33, -0.785), grp(merlons(3, 0.66, 1.33, 0), [0.395, 0, -0.42], [0, 90, 0]), grp(merlons(3, 0.66, 1.33, 0), [-0.395, 0, -0.42], [0, 90, 0]),
    grp(bricks(0.8, 0.8, 1), [0, 0.5, -0.032]), grp(bricks(0.7, 1.2, 2), [0.402, 0.02, -0.42], [0, 90, 0]), grp(bricks(0.7, 1.2, 3), [-0.402, 0.02, -0.42], [0, -90, 0]), grp(bricks(0.8, 1.2, 0), [0, 0.02, -0.808], [0, 180, 0]),
    ...[-0.22, 0.22].map((x) => cut(arch(0.1, 0.24), 0.02, '17181c', [x, 0.74, -0.028], { e: 0.003 })), cut(arch(0.15, 0.3), 0.02, 'f0b04a', [0, 0.84, -0.026], { e: 0.003, f: 'glow' }), box([0.012, 0.29, 0.03, 0.003], dark, [0, 0.98, -0.022]), box([0.15, 0.012, 0.03, 0.003], dark, [0, 0.98, -0.022]),
    // The court that catches the dice.
    box([1.1, 0.04, 0.86, 0.01], dark, [0, 0.02, 0.36], { f: 'matte' }), box([1.0, 0.012, 0.78, 0.004], '62564a', [0, 0.044, 0.36], { f: 'matte' }), box([1.1, 0.2, 0.05, 0.01], stone, [0, 0.1, 0.765], { f: 'matte' }), box([0.05, 0.2, 0.86, 0.01], stone, [0.525, 0.1, 0.36], { m: 1, f: 'matte' }), box([0.12, 0.2, 0.05, 0.01], stone, [0.46, 0.1, -0.05], { m: 1, f: 'matte' }), merlons(6, 1.08, 0.195, 0.765, 0.05), grp(merlons(5, 0.78, 0.195, 0, 0.05), [0.525, 0, 0.33], [0, 90, 0]), grp(merlons(5, 0.78, 0.195, 0, 0.05), [-0.525, 0, 0.33], [0, 90, 0]),
    // The turn tracker: white name plates held on by magnets.
    box([0.36, 0.98, 0.03, 0.008], '2c2e35', [0.78, 0.49, -0.42], { r: [-6, 0, 0], f: 'matte' }), box([0.36, 0.03, 0.3, 0.008], '2c2e35', [0.78, 0.015, -0.42], { f: 'matte' }), many(6, (i) => box([0.3, 0.09, 0.02, 0.006], 'f1efe8', [0.78, 0.17 + i * 0.13, -0.355 - i * 0.0137], { r: [-6, 0, 0], f: 'gloss' })), many(6, (i) => box([0.05, 0.05, 0.02, 0.006], ['d8453a', '3f8fd8', '58b04a', 'e8b23c', '9a5fd0', '5f646e'][i], [0.68, 0.17 + i * 0.13, -0.346 - i * 0.0137], { r: [-6, 0, 0] })),
    d6(0.13, '3a6fd0', 'f6f1e6', [2, 3, 6, 5, 4], [-0.16, 0.05, 0.4], 24), d6(0.13, 'd8453a', 'f6f1e6', [4, 1, 5, 3, 6], [0.2, 0.05, 0.52], -30),
  ], { view: [-0.5, 0.32] });
}

// ------------------------------------------------------------------ card sleeves in deep sea teal, one card sliding in
{
  const sea = '1f7f86', w = 0.66, h = 0.91, face = (c) => [box([w - 0.06, h - 0.05, 0.012, 0.004], c, [0, 0, 0], { f: 'matte' }), plate(w - 0.13, h - 0.12, 0.004, '3a3d44', [0, 0, 0.007], { f: 'matte', e: 0.001 }), plate(w - 0.13, h - 0.12, 0.004, '3a3d44', [0, 0, -0.007], { f: 'matte', e: 0.001 })];
  const back = [plate(w, h, 0.008, sea, [0, 0, 0.012], { k: 0.012, f: 'satin', e: 0.002 }), box([w - 0.03, 0.006, 0.006, 0.002], '56aab0', [0, -h / 2 + 0.018, 0.0165]), box([0.006, h - 0.02, 0.006, 0.002], '56aab0', [w / 2 - 0.015, 0, 0.0165], { m: 1 })];
  add('ugd011418', [
    // The hundred: a block of sleeves on edge.
    box([w, h, 0.3, 0.01], sea, [0, h / 2, -0.44], { f: 'satin' }), many(14, (i) => box([w + 0.004, h + 0.004, 0.006, 0.002], i % 2 ? '3b979d' : '176a71', [0, h / 2 + 0.002, -0.57 + i * 0.02], { f: 'satin' })),
    // One from the front: clear, a card inside, the teal behind it.
    lean([plate(w, h, 0.008, sea, [0, 0, -0.012], { k: 0.012 }), box([w - 0.05, h - 0.04, 0.012, 0.004], 'ebe8df', [0, -0.005, 0], { f: 'matte' }), plate(w - 0.12, h - 0.11, 0.004, 'a9b2ba', [0, -0.005, 0.007], { f: 'matte', e: 0.001 }), cut([[-0.27, -0.3], [-0.12, -0.02], [-0.02, -0.14], [0.12, 0.14], [0.27, -0.2], [0.27, -0.395], [-0.27, -0.395]], 0.006, '59626c', [0, 0, 0.011], { e: 0.001, f: 'matte' }), plate(w, h, 0.005, 'e8f6f6', [0, 0, 0.02], { k: 0.012, f: 'clear', e: 0.001 })], h, [-0.4, 0, 0.0], 12, 9),
    // One from the back, its card half out.
    ...(() => { const at = [0.36, 0, 0.06]; return [lean([...back, plate(w, h, 0.004, 'e8f6f6', [0, 0, -0.012], { k: 0.012, f: 'clear', e: 0.001 })], h, at, 12, -6), lean(grp(face('17181c'), [0, 0.02, 0]), h, at, 12, -6).map((q) => ({ ...q, j: 0 }))]; })(),
  ], { joints: [{ label: 'Slide the card out', to: [0, 0.42, -0.09] }], view: [-0.35, 0.2] });
}

// ------------------------------------------------------------------ London scratch-off: old town below, today's glass towers where it has been scratched
{
  const old = (i, j) => (j > 4 ? ['c9d2d8', 'dfe3e2', 'b9c6d0'][(i + j) % 3] : j === 4 ? ['c8a878', 'a98458', 'd8c090'][(i * 2) % 3] : j === 3 ? ['9a6f42', 'b88a56', '7d5833'][(i + 1) % 3] : j === 2 ? ['d9cfb0', 'c8bf9f'][i % 2] : ['8a5a34', '6f4628', 'a8713f'][(i * 2 + j) % 3]);
  const today = (i, j) => (j > 4 ? ['4fb8e8', '7fd0f2', '38a0d8'][(i + j) % 3] : j === 4 ? ['3f7fb0', '6fc0d8', '5a93c0'][i % 3] : j === 3 ? ['8fb6cc', '4a7f9c', 'b8d4e0'][i % 3] : ['3f9cc8', '58b4d8'][i % 2]);
  const gone = (i, j) => (i < 2 && j === 6) || (i === 0 && j === 5) || (i === 9 && j < 2) || (i === 8 && j === 0);
  add('4d-62032', [
    jigsaw(10, 7, 0.155, 0.155, (i, j) => (gone(i, j) ? null : i > 5 && j > 1 && !(i === 6 && j < 4) ? today(i, j) : old(i, j)), [0, 0, 0]),
    // Rubbed edge: crumbs of the grey top layer.
    many(12, (i) => blob([0.018 + (i % 3) * 0.005, 0.008, 0.014], i % 2 ? '8f9296' : '6f7276', [0.2 + ((i * 37) % 60) / 100, 0.034, -0.42 + ((i * 53) % 62) / 100], { r: [0, i * 40, 0], f: 'matte' })),
    loose(0, 6, 0.155, 0.155, 'dfe3e2', [-0.98, 0, -0.42], 24), loose(1, 6, 0.155, 0.155, 'c9d2d8', [-0.94, 0, -0.14], -40), loose(0, 5, 0.155, 0.155, 'b9c6d0', [-0.98, 0, 0.16], 70), loose(9, 0, 0.155, 0.155, '8a5a34', [0.95, 0, 0.3], 18), loose(8, 0, 0.155, 0.155, 'a8713f', [0.72, 0, 0.72], -24), loose(9, 1, 0.155, 0.155, '6f4628', [1.02, 0, 0.6], 50),
    // The scratch tool, a black card; and the brush.
    grp([plate(0.34, 0.2, 0.014, '2f3138', [0, 0, 0], { r: FLAT, f: 'gloss' }), plate(0.24, 0.03, 0.006, 'e0b23c', [0, 0.008, -0.03], { r: FLAT, f: 'metal', k: 0.01 })], [0.5, 0.05, -0.1], [0, 34, 6]),
    grp([box([0.4, 0.035, 0.06, 0.016], 'd8a45c', [0, 0.05, 0]), box([0.12, 0.05, 0.09, 0.008], 'c9ced8', [0.24, 0.05, 0], { f: 'metal' }), many(5, (i) => box([0.13, 0.04, 0.016, 0.006], i % 2 ? 'efe6d0' : 'd8ccb0', [0.35, 0.045, -0.034 + i * 0.017], { f: 'soft' }))], [-0.35, 0, 0.8], [0, 12, 0]),
    tray(1.1, 0.72, 0.2, 'e9e2cf', '8a5a34', [0, 0, -1.02]), box([1.12, 0.04, 0.02, 0.006], 'c99b3f', [0, 0.17, -0.655], { f: 'metal' }), many(8, (i) => loose(1 + (i % 7), 1 + (i % 5), 0.155, 0.155, ['d9cfb0', '9a6f42', 'dfe3e2', 'c8a878'][i % 4], [-0.42 + (i % 4) * 0.27, 0.05 + (i % 2) * 0.03, -1.14 + Math.floor(i / 4) * 0.2], i * 61)),
  ], { view: [-0.35, 0.82] });
}

// ------------------------------------------------------------------ Champions!: a knock-out board, votes and pens on yellow
{
  const Y = 'f2dc12', line = (x, y, w, h) => box([w, h, 0.014, 0.003], '2f6fc8', [x, y, 0.004]);
  const bracket = [...[-0.36, -0.12, 0.12, 0.36].flatMap((y) => [-1, 1].map((s) => plate(0.26, 0.15, 0.014, 'fffbe8', [s * 0.52, y, 0.004], { k: 0.02 }))), ...[-0.24, 0.24].flatMap((y) => [-1, 1].flatMap((s) => [line(s * 0.36, y, 0.014, 0.254), line(s * 0.33, y, 0.07, 0.014), plate(0.2, 0.15, 0.014, 'e83e8c', [s * 0.24, y, 0.005], { k: 0.02 })])), plate(0.2, 0.26, 0.02, 'fffbe8', [0, 0, 0.006], { k: 0.03 }), cut(star(0.08, 0.036), 0.016, 'f0a81c', [0, 0, 0.022], { e: 0.003, f: 'metal' })];
  const pen = (c, at, yaw) => grp([cyl([0.026, 0.026, 0.34, 0.006], 'f2dc12', [0, 0.026, 0], { r: [0, 0, 90], f: 'gloss' }), cyl([0.03, 0.03, 0.12, 0.008], c, [-0.2, 0.03, 0], { r: [0, 0, 90], f: 'gloss' }), cyl([0.028, 0.028, 0.03, 0.006], c, [0.17, 0.028, 0], { r: [0, 0, 90], f: 'gloss' })], at, [0, yaw, 0]);
  const VOTE = { rim: 'fffbe8', back: '2f6fc8', w: 0.34, h: 0.34 };
  add('repcha01', [
    box([1.44, 1.02, 0.05, 0.014], Y, [0, 0.52, -0.3], { r: [-14, 0, 0], f: 'satin' }), grp(grp(bracket, [0, 0, 0.03]), [0, 0.52, -0.3], [-14, 0, 0]), cut([[-0.3, 0], [0.3, 0], [0.2, 0.62], [-0.2, 0.62]], 0.04, 'd0bc10', [0, 0.02, -0.56], { r: [16, 0, 0] }),
    // Votes: lightning or star.
    lay(card('e8318a', [ring([0.115, 0.012], 'fffbe8', [0, 0, 0.003]), cut([[0.03, 0.1], [-0.06, -0.015], [-0.005, -0.015], [-0.03, -0.1], [0.06, 0.02], [0.005, 0.02]], 0.02, 'f2dc12', [0, 0, 0.006], { e: 0.004 })], VOTE), [-0.5, 0.007, 0.38], 14), lay(card('2f9fd8', [ring([0.115, 0.012], 'fffbe8', [0, 0, 0.003]), cut(star(0.085, 0.036), 0.02, 'f2dc12', [0, 0, 0.006], { e: 0.004 })], VOTE), [-0.12, 0.007, 0.4], -8), deck(0.34, 0.34, 0.09, 'f2dc12', [0.28, 0, 0.4], 12, 'fffbe8'),
    deck(0.3, 0.44, 0.12, '2f6fc8', [0.72, 0, 0.36], -10, 'fffbe8'), pen('26282e', [-0.3, 0, 0.74], 8), pen('26282e', [0.2, 0, 0.76], -12), pen('26282e', [0.0, 0, 0.92], 4),
  ], { view: [-0.4, 0.35] });
}

// ------------------------------------------------------------------ Bamboo Smash: top, trunk and root cards make one stalk
{
  const W = { w: 0.42, h: 0.42, rim: 'f3f4ee', back: '3f8f3a' };
  const cane = (y, h, c, d = 0.09) => [cut(rr(0.11, h, 0.012), d, c, [0, y, 0.05], { e: 0.03, f: 'gloss' }), cut(rr(0.14, 0.03, 0.012), d + 0.01, c, [0, y + h / 2, 0.055], { e: 0.008, f: 'gloss' })];
  const top = (g, l) => [cane(-0.11, 0.2, g), leaf(0.24, 0.075, l, [0, 0.0, 0.05], 0), leaf(0.22, 0.07, l, [0.02, -0.03, 0.06], -48), leaf(0.22, 0.07, l, [-0.02, -0.03, 0.06], 48)].flat();
  const trunk = (g, l) => [cane(-0.1, 0.2, g), cane(0.105, 0.2, g), leaf(0.15, 0.05, l, [0.06, 0.02, 0.05], -66)].flat();
  const root = (g) => [cane(0.09, 0.22, g), ...[-1, 0, 1].map((s) => tube([[s * 0.02, 0.0, 0.03], [s * 0.07, -0.08, 0.03], [s * 0.15, -0.15, 0.02]], [0.03, 0.01], '9a6b3c', { f: 'matte' })), blob([0.12, 0.03, 0.035], '6b4a2c', [0, -0.02, 0.02], { f: 'matte' })].flat();
  const stalk = (bg, g, l) => [...grp(card(bg, top(g, l), W), [0, 0.424, 0]), ...card(bg, trunk(g, l), W), ...grp(card(bg, root(g), W), [0, -0.424, 0])];
  add('png945', [
    lean(stalk('8fd4e6', '4fae3c', '7fd04c'), 1.27, [-0.5, 0, 0.0], 13, 12), lean(stalk('f0935a', 'c0392c', 'f2b23c'), 1.27, [0, 0, -0.02], 13), lean(grp([...card('b9a5e6', trunk('6f4fc0', 'b98cf0'), W), ...grp(card('b9a5e6', root('6f4fc0'), W), [0, -0.424, 0])], [0, 0.212, 0]), 0.848, [0.5, 0, 0.0], 13, -12),
    // The box behind, white over black, on its long edge.
    box([1.3, 0.42, 0.3, 0.014], 'eceee8', [0, 0.45, -0.42]), box([1.3, 0.24, 0.3, 0.014], '2b2d33', [0, 0.12, -0.42]), box([1.31, 0.016, 0.31, 0.004], '7fb03c', [0, 0.242, -0.42]),
    // An action card: smash.
    lay(card('2b2d33', [cut(star(0.17, 0.09, 9), 0.03, 'f2d23c', [0, 0, 0.01], { e: 0.006, f: 'gloss' }), cut(star(0.1, 0.055, 9), 0.03, 'e2452f', [0, 0, 0.03], { e: 0.006, f: 'gloss' })], W), [0.2, 0.007, 0.52], 16), deck(0.42, 0.42, 0.14, '3f8f3a', [-0.34, 0, 0.56], 8, 'f3f4ee'), grp(cane(0, 0.3, '7fd04c', 0.04), [-0.34, 0.12, 0.56], [-90, 0, 8]),
  ], { view: [-0.4, 0.28] });
}

// ------------------------------------------------------------------ Kilim: carpet dominoes laid edge to edge into one rug
{
  const red = 'b3271e', cream = 'efe0c0', blue = '2f6d9c', ink = '2b2a2c', gold = 'd99a2c';
  const lozenge = (a, b) => [[0, b], [a * 0.35, b * 0.65], [a * 0.35, b * 0.65 - 0.012], [a, 0], [a * 0.35, -b * 0.65], [0, -b], [-a * 0.35, -b * 0.65], [-a, 0], [-a * 0.35, b * 0.65]];
  const step = (k) => [[-1, -3], [1, -3], [1, -2], [2, -2], [2, -1], [3, -1], [3, 1], [2, 1], [2, 2], [1, 2], [1, 3], [-1, 3], [-1, 2], [-2, 2], [-2, 1], [-3, 1], [-3, -1], [-2, -1], [-2, -2], [-1, -2]].map(([x, y]) => [x * k, y * k]);
  const half = [
    [red, () => [cut(step(0.045), 0.012, cream, [0, 0, 0], { e: 0.002, f: 'cloth' }), cut(step(0.026), 0.012, red, [0, 0, 0.007], { e: 0.002, f: 'cloth' })]],
    [blue, () => [cut(lozenge(0.13, 0.14), 0.012, gold, [0, 0, 0], { e: 0.002, f: 'cloth' }), cut(lozenge(0.065, 0.07), 0.012, ink, [0, 0, 0.007], { e: 0.002, f: 'cloth' })]],
    [ink, () => [cut(star(0.14, 0.09, 8), 0.012, red, [0, 0, 0], { e: 0.002, f: 'cloth' }), cut(step(0.02), 0.012, cream, [0, 0, 0.007], { e: 0.002, f: 'cloth' })]],
    [cream, () => [cut(lozenge(0.14, 0.12), 0.012, red, [0, 0, 0], { e: 0.002, f: 'cloth' }), cut(step(0.018), 0.012, blue, [0, 0, 0.007], { e: 0.002, f: 'cloth' })]],
    [gold, () => [cut(step(0.044), 0.012, ink, [0, 0, 0], { e: 0.002, f: 'cloth' }), cut(lozenge(0.06, 0.06), 0.012, cream, [0, 0, 0.007], { e: 0.002, f: 'cloth' })]],
  ];
  const domino = (a, b, at, yaw = 0) => lay([box([0.36, 0.72, 0.034, 0.008], '6b3a24', [0, 0, 0.017], { f: 'matte' }), ...[[a, 0.178], [b, -0.178]].flatMap(([n, y]) => [box([0.345, 0.345, 0.012, 0.003], half[n][0], [0, y, 0.034], { f: 'cloth' }), ...grp(half[n][1](), [0, y, 0.044])])], at, yaw);
  add('jyd-kil-001-709', [
    domino(0, 1, [-0.545, 0, -0.18]), domino(2, 0, [-0.18, 0, -0.18]), domino(1, 3, [0.185, 0, -0.18]), domino(4, 0, [0.0, 0, 0.37], 90), domino(3, 2, [-0.545, 0, 0.55]),
    // One more being laid.
    domino(0, 4, [0.7, 0, 0.04], -16), domino(1, 2, [0.82, 0, 0.7], 74),
    [[-0.2, 0.74, red], [0.0, 0.8, blue], [0.18, 0.72, gold]].map(([x, z, c]) => [disc(0.07, 0.03, cream, [x, 0, z]), disc(0.052, 0.012, c, [x, 0.027, z])]),
    // The cream box with its arch, stood behind.
    box([1.2, 1.0, 0.24, 0.016], 'eee3d0', [0, 0.5, -0.8]), cut([[-0.4, 0], [0.4, 0], [0.4, 0.4], [0.32, 0.5], [0.3, 0.6], [0.18, 0.66], [0.12, 0.76], [0, 0.88], [-0.12, 0.76], [-0.18, 0.66], [-0.3, 0.6], [-0.32, 0.5], [-0.4, 0.4]], 0.02, gold, [0, 0.06, -0.676], { e: 0.005, f: 'metal' }), cut([[-0.36, 0], [0.36, 0], [0.36, 0.38], [0.28, 0.48], [0.26, 0.57], [0.15, 0.63], [0.1, 0.72], [0, 0.82], [-0.1, 0.72], [-0.15, 0.63], [-0.26, 0.57], [-0.28, 0.48], [-0.36, 0.38]], 0.02, red, [0, 0.08, -0.669], { e: 0.004, f: 'cloth' }),
  ], { view: [-0.45, 0.55] });
}

// ------------------------------------------------------------------ 17: overlapping cards of wavy colour, some face down
{
  const [pink, orange, green, sky, red, cream] = ['f29ccc', 'f7921e', '2fae6c', '7accf2', 'f2583c', 'fbf3dc'];
  const O = { rim: cream, back: '2fae6c', m: 0.018 };
  const swell = (lo, hi, c, z) => cut([...Array.from({ length: 13 }, (_, i) => [-0.2 + i / 30, lo + 0.03 * Math.sin(i * 0.5 + lo * 20)]), ...Array.from({ length: 13 }, (_, i) => [0.2 - i / 30, hi + 0.03 * Math.sin((12 - i) * 0.5 + hi * 20)])].map((p) => p.map((v) => +v.toFixed(3))), 0.01, c, [0, 0, z], { e: 0.001 });
  // How much a card is worth: that many beads, no figures.
  const worth = (n) => many(n, (i) => { const across = n > 4 ? 3 : n > 1 ? 2 : 1, rows = Math.ceil(n / across); return dot(0.036, '2b2c30', (i % across - (across - 1) / 2) * 0.105, ((rows - 1) / 2 - Math.floor(i / across)) * 0.11, 0.014, 0.024, 'gloss'); });
  /** A face has two colours: slanting waves of one over the other. */
  const slant = (x, w, c) => cut([...Array.from({ length: 9 }, (_, i) => { const t = i / 8, y = -0.29 + t * 0.58; return [Math.max(-0.19, Math.min(0.19, x + t * 0.3 + 0.03 * Math.sin(t * 7))), y]; }), ...Array.from({ length: 9 }, (_, i) => { const t = 1 - i / 8, y = -0.29 + t * 0.58; return [Math.max(-0.19, Math.min(0.19, x + w + t * 0.3 + 0.03 * Math.sin(t * 7 + 0.8))), y]; })].filter((q, k, l) => !k || Math.hypot(q[0] - l[k - 1][0], q[1] - l[k - 1][1]) > 1e-3).map((q) => q.map((v) => +v.toFixed(3))), 0.01, c, [0, 0, 0], { e: 0.001 });
  const face = (n, a, b) => card(a, [slant(-0.42, 0.1, b), slant(-0.24, 0.09, b), slant(-0.07, 0.1, b), worth(n)].flat(), O);
  const hidden = card(green, [swell(0.06, 0.2, orange, 0), swell(0.2, 0.28, pink, 0.001), swell(-0.2, -0.07, sky, 0)], { ...O, rim: '2b2c30' });
  add('hl7017', [
    // The row grows from left to right, each card over the last.
    [face(4, pink, '3f8fe0'), hidden, face(5, pink, red), face(2, sky, green), hidden, face(3, orange, pink)].map((c, i) => grp(c, [-0.72 + i * 0.27, 0.02 + i * 0.002, 0.34], [-90 + 0, 0, [3, -2, 2, -3, 1, -8][i]]).map((q) => ({ ...q, at: [q.at[0], q.at[1] + i * 0.022, q.at[2]] }))),
    // The box on its long side: bands of colour right round it.
    [[pink, -0.62, 0.34], [orange, -0.28, 0.22], [green, -0.06, 0.36], [sky, 0.3, 0.22], [red, 0.52, 0.12]].map(([c, x, l]) => box([l, 0.56, 0.28, 0.004], c, [x + l / 2, 0.28, -0.42])), ...[-0.28, -0.06, 0.3, 0.52].map((x) => box([0.024, 0.566, 0.286, 0.006], cream, [x, 0.282, -0.42])),
    lean(face(6, orange, sky), 0.64, [-0.38, 0, -0.08], 13, 14), lean(face(1, green, pink), 0.64, [0.38, 0, -0.08], 13, -14),
    // Points won.
    [[0.72, 0.02, 0], [0.86, 0.1, 0], [0.76, 0.04, 1]].map(([x, z, n]) => disc(0.075, 0.03, n ? red : green, [x, n * 0.03, z], { f: 'gloss' })),
  ], { view: [-0.35, 0.42] });
}

// ------------------------------------------------------------------ dnup: a hand that turns upside down, bright pipes on black
{
  const N = { rim: 'fbfaf4', back: '2fae4a', m: 0.014, r: 0.045 };
  const hue = [['ee2f7b', 'f7941e'], ['2f6fe0', '19b89c'], ['8a3fc8', 'ee2f7b'], ['f7c81e', '2fae4a'], ['19b89c', '8a3fc8'], ['f7941e', '2f6fe0']];
  /** Each end has its own value: that many rings of pipe; the other end reads the other way up. */
  const end = (n, c) => [tube([[-0.14, 0.02, 0.012], [-0.14, 0.1, 0.012], [-0.07, 0.145, 0.012], [0, 0.09, 0.012], [0.07, 0.035, 0.012], [0.14, 0.08, 0.012], [0.14, 0.16, 0.012]], [0.032, 0.032], c, { w: 0.6, f: 'gloss' }), ...Array.from({ length: n }, (_, i) => dot(0.024, c, -0.15 + i * 0.062, 0.222, 0.0, 0.024, 'gloss'))];
  const pale = { ee2f7b: 'f4b8d6', f7941e: 'fbd0a4', '2f6fe0': 'b9c4ee', '19b89c': 'a9e2dc', '8a3fc8': 'd2b4e4', f7c81e: 'fbeaa8', '2fae4a': 'd6ecA6'.toLowerCase() };
  const both = (a, b, [c, d]) => card(pale[c], [cut([[-0.2, -0.3], [0.2, -0.3], [0.2, 0.09], [-0.2, -0.09]], 0.008, pale[d], [0, 0, 0], { e: 0.001 }), ...grp(end(a, c), [0, 0.045, 0.004]), ...grp(end(b, d), [0, -0.045, 0.004], [0, 0, 180])], N);
  add('scrvl0101en', [
    // The hand, fanned against the green box.
    [[-26, 1, 5, 0], [-13, 2, 4, 1], [0, 3, 3, 2], [13, 4, 2, 3], [26, 5, 1, 4]].map(([a, p, q, n], i) => lean(grp(grp(both(p, q, hue[n]), [0, 0.5, i * 0.021]), [0, -0.18, 0], [0, 0, -a]), 0, [0, 0, -0.02], 14)),
    box([0.74, 0.34, 0.3, 0.006], '2fae4a', [0, 0.29, -0.42]), box([0.74, 0.16, 0.3, 0.006], '2b2e36', [0, 0.54, -0.42]), box([0.74, 0.12, 0.3, 0.006], '2b2e36', [0, 0.06, -0.42]),
    // A set beaten on the table: one card already turned round.
    lay(both(3, 5, hue[5]), [-0.5, 0.007, 0.52], 10), grp(both(3, 1, hue[1]), [-0.2, 0.03, 0.54], [-90, 0, 184]), grp(both(3, 4, hue[4]), [0.08, 0.052, 0.54], [-90, 0, 172]),
    [[0.52, 0.44, 0], [0.64, 0.56, 0], [0.5, 0.62, 0], [0.55, 0.48, 1]].map(([x, z, n], i) => plate(0.13, 0.13, 0.03, i % 2 ? 'f7f5ee' : '2fae4a', [x, 0.016 + n * 0.031, z], { r: [-90, 0, i * 31], f: 'gloss' })),
  ], { view: [-0.35, 0.42] });
}
// ------------------------------------------------------------------ Flourish: garden cards before a folded cardboard wall
{
  const GARDEN = { rim: 'fbf7ea', back: '5f9a4a' };
  const tulip = (c, x, y, k = 1) => grp([tube([[0, -0.2, 0.01], [0.01, -0.08, 0.015], [0, 0.02, 0.02]], [0.012, 0.012], '4f8f3c'), cut([[-0.06, 0.08], [-0.055, -0.01], [0, -0.05], [0.055, -0.01], [0.06, 0.08], [0.028, 0.045], [0, 0.09], [-0.028, 0.045]], 0.05, c, [0, 0.05, 0.02], { e: 0.018, f: 'satin' }), leaf(0.17, 0.05, '5fa348', [0.0, -0.2, 0.012], -24)], [x, y, 0], [0, 0, 0], k);
  const hydrangea = (c, d, x, y) => [[0, 0], [0.055, 0.03], [-0.055, 0.03], [0, 0.065], [0.04, -0.04], [-0.04, -0.04]].map(([p, q], i) => cut(star(0.05, 0.028, 4), 0.03, i % 2 ? c : d, [x + p, y + q, 0.02 + (i % 3) * 0.008], { r: [0, 0, i * 25], e: 0.008 }));
  const lupin = (c, x, y) => [tube([[x, y - 0.2, 0.01], [x, y + 0.18, 0.015]], [0.01, 0.008], '4f8f3c'), ...Array.from({ length: 6 }, (_, i) => blob([0.052 - i * 0.007, 0.026, 0.022], i % 2 ? c : 'd9a6e8', [x, y - 0.05 + i * 0.043, 0.022]))];
  const wallC = 'b7a68c', stones = many(5, (j) => many(6, (i) => { const x = -0.6 + i * 0.24 + (j % 2 ? 0.08 : -0.03); return Math.abs(x) < 0.26 && j < 4 ? [] : (i * 3 + j) % 5 < 3 ? [box([0.19, 0.1, 0.014, 0.006], (i + j) % 2 ? 'cbbb9f' : '9c8b72', [x, 0.09 + j * 0.15, 0.022], { f: 'matte' })] : []; }));
  const gate = [cut([[-0.76, 0], [-0.17, 0], [-0.17, 0.4], [-0.12, 0.52], [0, 0.58], [0.12, 0.52], [0.17, 0.4], [0.17, 0], [0.76, 0], [0.76, 0.8], [-0.76, 0.8]], 0.03, wallC, [0, 0, 0], { e: 0.005, f: 'matte' }), box([1.56, 0.05, 0.06, 0.01], '8f7f66', [0, 0.81, 0], { f: 'matte' }), ...[-0.12, -0.06, 0, 0.06, 0.12].map((x) => box([0.014, 0.5 - Math.abs(x) * 0.7, 0.014, 0.004], '6f5a34', [x, 0.25 - Math.abs(x) * 0.35, -0.004], { f: 'metal' })), box([0.33, 0.014, 0.014, 0.004], '6f5a34', [0, 0.2, 0.002], { f: 'metal' })];
  const ivy = many(22, (i) => leaf(0.12, 0.09, ['4f9a3c', '6bb44a', '3a7f34'][i % 3], [(i % 2 ? 0.2 : -0.72) + ((i * 37) % 53) / 100, 0.82 - ((i * 7) % 11) / 32, 0.036 + (i % 3) * 0.006], 150 + ((i * 47) % 70)));
  add('st2800', [
    grp([gate, stones, ivy].flat(9), [0, 0, -0.42]), box([0.03, 0.72, 0.34, 0.006], wallC, [0.76, 0.36, -0.26], { m: 1, f: 'matte' }), box([0.05, 0.04, 0.36, 0.008], '8f7f66', [0.76, 0.73, -0.26], { m: 1, f: 'matte' }), box([1.6, 0.012, 0.42, 0.004], '7fb04c', [0, 0.006, -0.22], { f: 'soft' }),
    lay(card('8fc0dc', [tulip('8a3f8f', -0.1, -0.04), tulip('d8455f', 0.1, 0.0), tulip('f0c23c', 0, 0.1, 0.9)], GARDEN), [-0.62, 0.008, 0.42], 10), lay(card('f3d9a4', [hydrangea('5f8fd8', '9cc0f0', -0.06, 0.1), hydrangea('5f8fd8', '9cc0f0', 0.07, -0.06), leaf(0.16, 0.09, '4f8f3c', [0.0, -0.12, 0.008], 60), leaf(0.16, 0.09, '4f8f3c', [0.02, -0.14, 0.008], -70)], GARDEN), [-0.1, 0.008, 0.46], 0), lay(card('cfe3b4', [lupin('a85fc8', -0.08, 0), lupin('7f5fd0', 0.08, -0.03)], GARDEN), [0.42, 0.008, 0.42], -8),
    [['d8455f', 0.72], ['4f7fd0', 0.86]].map(([c, x]) => [disc(0.06, 0.02, c, [x, 0, 0.2]), disc(0.035, 0.012, 'fbf0c8', [x, 0.018, 0.2]), cut([[-0.045, 0], [-0.005, 0], [-0.02, -0.12], [-0.045, -0.09], [-0.07, -0.12]], 0.014, c, [x + 0.025, 0.008, 0.24], { r: FLAT, e: 0.003 })]),
  ], { view: [-0.35, 0.42] });
}

// ------------------------------------------------------------------ Bigfoot: monster trucks over crushed cars in a dirt arena
{
  const wheel = (x, y, z, r, c) => [cyl([r, r, 0.19, 0.05], '26272b', [x, y, z], { r: [0, 0, 90], f: 'rubber' }), cyl([r * 0.5, r * 0.55, 0.2, 0.01], 'd4d8df', [x, y, z], { r: [0, 0, 90], f: 'metal' }), cyl([r * 0.2, r * 0.22, 0.22, 0.01], c, [x, y, z], { r: [0, 0, 90], f: 'gloss' }), ...Array.from({ length: 10 }, (_, i) => { const a = i * 36 * RAD; return box([0.17, 0.03, 0.055, 0.01], '34363b', [x, y + (r - 0.002) * Math.cos(a), z + (r - 0.002) * Math.sin(a)], { r: [i * 36, 0, 0], f: 'rubber' }); })];
  const truck = (c, d, extra = []) => [
    ...[-0.29, 0.29].flatMap((x) => [0.29, -0.29].flatMap((z) => wheel(x, 0.19, z, 0.19, c))),
    cyl([0.03, 0.03, 0.44, 0.006], '8f949e', [0, 0.19, 0.29], { r: [0, 0, 90], f: 'metal' }), cyl([0.03, 0.03, 0.44, 0.006], '8f949e', [0, 0.19, -0.29], { r: [0, 0, 90], f: 'metal' }), box([0.2, 0.05, 0.8, 0.014], '3a3d44', [0, 0.3, 0]), ...[0.29, -0.29].flatMap((z) => [-1, 1].map((s) => tube([[s * 0.13, 0.2, z], [s * 0.08, 0.34, z]], [0.018, 0.018], 'f0c23c', { f: 'gloss' }))),
    // Body: bonnet, cab, bed.
    box([0.4, 0.15, 0.94, 0.03], c, [0, 0.42, 0], { f: 'gloss' }), box([0.38, 0.05, 0.32, 0.02], c, [0, 0.505, 0.3], { f: 'gloss' }), cut([[-0.17, 0], [0.2, 0], [0.1, 0.17], [-0.13, 0.17]], 0.35, c, [0, 0.49, 0.0], { r: [0, -90, 0], e: 0.025, f: 'gloss' }), cut([[-0.13, 0], [0.155, 0], [0.085, 0.12], [-0.1, 0.12]], 0.36, '1f2a38', [0, 0.51, 0.0], { r: [0, -90, 0], e: 0.008, f: 'gloss' }), cut([[-0.14, 0], [0.14, 0], [0.12, 0.13], [-0.12, 0.13]], 0.012, '2c3a4c', [0, 0.51, 0.158], { r: [-31, 0, 0], e: 0.003, f: 'gloss' }),
    box([0.32, 0.02, 0.3, 0.006], '26282e', [0, 0.498, -0.31]), box([0.04, 0.09, 0.32, 0.01], c, [0.18, 0.51, -0.31], { m: 1, f: 'gloss' }), box([0.4, 0.09, 0.03, 0.01], c, [0, 0.51, -0.465], { f: 'gloss' }), tube([[-0.15, 0.5, -0.17], [-0.15, 0.74, -0.18], [0.15, 0.74, -0.18], [0.15, 0.5, -0.17]], [0.016, 0.016], 'd4d8df', { f: 'metal' }), ...[-0.1, -0.035, 0.035, 0.1].map((x) => cyl([0.028, 0.022, 0.03, 0.006], 'fff2b0', [x, 0.775, -0.165], { r: FACE, f: 'glow' })),
    box([0.34, 0.08, 0.02, 0.006], '26282e', [0, 0.43, 0.475]), ...[-0.13, 0.13].map((x) => box([0.06, 0.055, 0.03, 0.008], 'fff2c8', [x, 0.43, 0.475], { f: 'glow' })), box([0.42, 0.05, 0.05, 0.014], 'd4d8df', [0, 0.35, 0.49], { f: 'metal' }), box([0.406, 0.03, 0.8, 0.008], d, [0, 0.405, 0], { f: 'gloss' }), ...extra,
  ];
  /** Flat hazard markers: a cone, a spill, a ramp's arrows. */
  const hazard = (art, x, z, a) => lay([cut(rr(0.26, 0.26, 0.04), 0.022, 'f2c23c', [0, 0, 0], { e: 0.004 }), cut(rr(0.22, 0.22, 0.03), 0.01, '2b2f3a', [0, 0, 0.011], { e: 0.002 }), ...grp(art, [0, 0, 0.019])], [x, 0.071, z], a);
  const cone = [cut([[-0.05, -0.06], [0.05, -0.06], [0.012, 0.075], [-0.012, 0.075]], 0.014, 'f0702c', [0, 0, 0], { e: 0.003 }), box([0.06, 0.022, 0.018, 0.003], 'fbf6ea', [0, -0.002, 0.001]), box([0.14, 0.02, 0.018, 0.003], 'f0702c', [0, -0.065, 0])], spill = [cut([[-0.08, 0], [-0.04, 0.06], [0.03, 0.04], [0.08, 0.05], [0.07, -0.03], [0.02, -0.07], [-0.05, -0.05]], 0.014, '4fb0e0', [0, 0, 0], { o: 1, e: 0.004, f: 'gloss' })], bump = [-0.045, 0.02].map((y) => cut([[-0.07, -0.02], [0, 0.025], [0.07, -0.02], [0.07, 0.015], [0, 0.06], [-0.07, 0.015]], 0.014, 'e8eaf0', [0, y, 0], { e: 0.003 }));
  add('xyz0007', [
    // The arena: dirt squares, a wall of tyres' stripes.
    box([2.3, 0.05, 1.7, 0.014], '3a4a66', [0, 0.025, 0], { f: 'satin' }), box([2.18, 0.016, 1.58, 0.004], 'b98a52', [0, 0.052, 0], { f: 'matte' }), ...[-0.727, -0.363, 0, 0.363, 0.727].map((x) => box([0.012, 0.008, 1.56, 0.002], '8f6636', [x, 0.06, 0], { f: 'matte' })), ...[-0.39, 0, 0.39].map((z) => box([2.16, 0.008, 0.012, 0.002], '8f6636', [0, 0.061, z], { f: 'matte' })),
    hazard(cone, -0.92, 0.12, 8), hazard(spill, 0.2, 0.58, -10), hazard(bump, -0.1, -0.56, 14), hazard(cone, 0.92, 0.2, -20),
    grp(truck('2350b8', 'e8eaf0'), [-0.36, 0.06, 0.12], [0, -32, 0], 0.95),
    grp(truck('3f9a3c', 'f0e23c', [cut([[-0.03, 0], [0.03, 0], [0, -0.09]], 0.02, 'f6f4ea', [-0.12, 0.33, 0.52], { e: 0.004 }), cut([[-0.03, 0], [0.03, 0], [0, -0.09]], 0.02, 'f6f4ea', [0.12, 0.33, 0.52], { e: 0.004 })]), [0.62, 0.06, -0.26], [0, 28, 0], 0.72),
    // Tyre dice and a flag.
    ...[[-0.86, 0.64], [0.84, 0.62]].map(([x, z], i) => grp([cyl([0.13, 0.13, 0.13, 0.03], '2c2d32', [0, 0.065, 0], { f: 'rubber' }), cyl([0.075, 0.075, 0.14, 0.008], ['2350b8', '3f9a3c'][i], [0, 0.065, 0], { f: 'gloss' }), ...many(8, (k) => { const a = k * 45 * RAD; return box([0.045, 0.12, 0.03, 0.008], '3a3c42', [0.128 * Math.cos(a), 0.065, 0.128 * Math.sin(a)], { r: [0, 90 - k * 45, 0], f: 'rubber' }); }), cut(star(0.05, 0.024), 0.01, 'fff6d8', [0, 0.136, 0], { r: FLAT, e: 0.002 })], [x, 0.06, z])),
  ], { view: [-0.55, 0.32] });
}

// ------------------------------------------------------------------ Go Gecko Go!: animal blocks, small on big, swimming under two bridges
{
  // Seen from above, for the tops of the blocks.
  const CROC = [[0, 0.5], [0.09, 0.42], [0.12, 0.22], [0.3, 0.26], [0.32, 0.18], [0.16, 0.1], [0.17, -0.06], [0.32, -0.12], [0.3, -0.2], [0.13, -0.16], [0.05, -0.36], [0.16, -0.5], [-0.02, -0.42], [-0.13, -0.16], [-0.3, -0.2], [-0.32, -0.12], [-0.17, -0.06], [-0.16, 0.1], [-0.32, 0.18], [-0.3, 0.26], [-0.12, 0.22], [-0.09, 0.42]];
  const TURTLE = [[0, 0.5], [0.1, 0.42], [0.08, 0.32], [0.24, 0.24], [0.4, 0.34], [0.42, 0.22], [0.32, 0.12], [0.33, -0.1], [0.4, -0.26], [0.28, -0.3], [0.16, -0.32], [0, -0.44], [-0.16, -0.32], [-0.28, -0.3], [-0.4, -0.26], [-0.33, -0.1], [-0.32, 0.12], [-0.42, 0.22], [-0.4, 0.34], [-0.24, 0.24], [-0.08, 0.32], [-0.1, 0.42]];
  const FROG = [[0.12, 0.4], [0.24, 0.42], [0.22, 0.26], [0.34, 0.3], [0.42, 0.42], [0.46, 0.2], [0.24, 0.08], [0.24, -0.06], [0.44, 0.02], [0.4, -0.34], [0.5, -0.44], [0.24, -0.4], [0.16, -0.28], [-0.16, -0.28], [-0.24, -0.4], [-0.5, -0.44], [-0.4, -0.34], [-0.44, 0.02], [-0.24, -0.06], [-0.24, 0.08], [-0.46, 0.2], [-0.42, 0.42], [-0.34, 0.3], [-0.22, 0.26], [-0.24, 0.42], [-0.12, 0.4]];
  const GECKO = [[0, 0.5], [0.12, 0.42], [0.08, 0.24], [0.26, 0.34], [0.38, 0.24], [0.12, 0.14], [0.1, -0.08], [0.3, -0.12], [0.34, -0.24], [0.08, -0.18], [0.1, -0.34], [0.26, -0.38], [0.24, -0.48], [0.04, -0.46], [-0.02, -0.18], [-0.26, -0.26], [-0.3, -0.12], [-0.1, -0.06], [-0.12, 0.12], [-0.36, 0.2], [-0.28, 0.32], [-0.08, 0.24], [-0.12, 0.42]];
  // What it is sets the colour and the size: crocodile, turtle, frog, gecko.
  const KIND = [['d8302c', 0.37, 0.1, CROC], ['2f74cc', 0.32, 0.09, TURTLE], ['4fae34', 0.27, 0.09, FROG], ['f5cc24', 0.22, 0.08, GECKO]];
  const stack = (x, z, list, yaw = 0) => { let y = 0.075; return list.map((n) => { const [c, k, t, o] = KIND[n], at = y; y += t + 0.0; return grp([box([k, t, k, 0.016], c, [0, t / 2, 0], { f: 'gloss' }), cut(scale(o, k * 0.78), 0.014, '23252b', [0, t + 0.003, 0], { r: [-90, 0, -90], e: 0.003 })], [x, at, z], [0, yaw + n * 3 - 4, 0]); }); };
  const lanes = [-0.6, -0.2, 0.2, 0.6], pad = (x, z, i) => [box([0.37, 0.016, 0.33, 0.005], '4fc0d4', [x, 0.06, z], { f: 'gloss' }), cut(i % 3 === 2 ? oval(0.11, 0.085) : [[0, 0.13], [0.09, 0.06], [0.1, -0.05], [0.02, -0.12], [0, -0.03], [-0.03, -0.12], [-0.1, -0.05], [-0.09, 0.06]], 0.012, i % 3 === 2 ? 'b8b48a' : '3f9a3c', [x, 0.072, z], { r: [-90, 0, i * 37], o: 1, e: 0.004 })];
  const bridge = (x, wood, dark) => [box([0.06, 0.24, 1.86, 0.014], wood, [x, 0.44, 0], { f: 'satin' }), box([0.066, 0.03, 1.87, 0.006], dark, [x, 0.5, 0]), box([0.066, 0.02, 1.87, 0.006], dark, [x, 0.38, 0]), ...[-1, 1].map((s) => cut([[-0.15, 0], [0.15, 0], [0.12, 0.3], [0.07, 0.42], [-0.07, 0.42], [-0.12, 0.3]], 0.12, 'f0782c', [x, 0.05, s * 0.87], { e: 0.014, f: 'gloss' }))];
  add('zoch601105129', [
    box([3.3, 0.05, 2.0, 0.014], '5fa83c', [0, 0.025, 0], { f: 'satin' }), box([3.2, 0.012, 1.66, 0.004], '2f6f9c', [0, 0.047, 0], { f: 'gloss' }), ...[-0.4, 0, 0.4].map((z) => box([3.18, 0.012, 0.05, 0.004], 'a4c458', [0, 0.055, z], { f: 'matte' })),
    lanes.flatMap((z, k) => [[-1.3, -0.9, 0.9, 1.3], [-1.3, -0.5, 0.5, 1.3], [-0.9, -0.1, 0.5, 0.9], [-1.3, -0.5, 0.1, 1.3]][k].map((x, i) => pad(x, z, i + k * 2))),
    bridge(-0.72, '4a3a2c', 'a8763c'), bridge(0.72, 'c08a44', '6b4a26'),
    stack(0.34, 0.6, [0, 1, 2, 3], 4), stack(-0.1, 0.2, [0, 1], -6), stack(1.12, 0.2, [2], 8), stack(-0.42, 0.2, [3], 14), stack(0.28, -0.2, [0, 2, 3], 0), stack(-1.08, -0.2, [1], 10), stack(-0.2, -0.6, [0], 5), stack(0.42, -0.6, [1, 2], -5), stack(1.06, -0.6, [3], 0),
    // Dice with a colour on each face.
    [[-1.2, 1.2, 14, ['d8302c', '4fae34', '2f74cc', 'f5cc24', '4fae34']], [-0.94, 1.32, -20, ['2f74cc', 'f5cc24', 'd8302c', '4fae34', '2f74cc']], [-0.7, 1.18, 36, ['4fae34', 'd8302c', 'f5cc24', '2f74cc', 'd8302c']]].map(([x, z, a, c]) => die(0.16, 'fbfaf5', c.map((q) => [dot(0.045, q, 0, 0, 0, 0.012, 'gloss')]), [x, 0, z], a)),
  ], { view: [-0.5, 0.52] });
}

// ------------------------------------------------------------------ Aspens: gold blocks on stems against green wedges, on a hex meadow
{
  const PINE = [[-0.085, 0], [0.085, 0], [0, 0.24]], R = 0.17;
  const tree = (kind, x, y, z, a, n) => (kind ? grp([box([0.095, 0.17, 0.095, 0.01], ['f2b21c', 'ee9a1c', 'e8642c'][n % 3], [0, 0.125, 0], { f: 'satin' }), box([0.055, 0.06, 0.055, 0.004], ['d8980f', 'cf7f10', 'c04c1c'][n % 3], [0, 0.03, 0])], [x, y, z], [0, a, 0]) : [cut(PINE, 0.085, ['2fa84c', '1f8f6c', '2a7f88'][n % 3], [x, y, z], { e: 0.008, r: [0, a, 0], f: 'satin' })]);
  const fields = [];
  for (let r = -3; r <= 3; r++) for (let q = -3; q <= 3; q++) if (Math.abs(q + r) <= 3) fields.push([q, r]);
  const at = (q, r) => [R * Math.sqrt(3) * (q + r / 2), R * 1.5 * r];
  const lakes = [[3, -3], [-3, 3], [3, 0], [-3, 0]], green = ['7c8f34', '8fa03c', '6b8534', '9a983a'];
  const wood = [[-3, 1, 1, 3], [-2, 0, 1, 2], [-2, 1, 1, 1], [-1, -1, 1, 1], [-3, 2, 1, 2], [-1, 1, 1, 1], [-2, 3, 1, 2], [0, 1, 1, 1], [2, 0, 0, 3], [2, -1, 0, 2], [1, 0, 0, 1], [3, -1, 0, 2], [2, -3, 0, 2], [1, -2, 0, 1], [1, 1, 0, 2], [0, -2, 0, 1], [1, 2, 0, 1], [-1, -2, 1, 2]];
  add('lvgaspseen01', [
    cut(ngon(6, 1.24, 0), 0.03, '2b3524', [0, 0.015, 0], { r: FLAT, e: 0.008, f: 'satin' }),
    fields.map(([q, r], i) => { const [x, z] = at(q, r), lake = lakes.some(([a, b]) => a === q && b === r), sun = !q && !r; return cut(ngon(6, R * 0.93, 30), 0.036, lake ? '2f74c8' : sun ? 'e0a834' : green[(i * 3 + r + 6) % 4], [x, 0.036, z], { r: FLAT, e: 0.006, f: lake ? 'gloss' : 'matte' }); }),
    // In the middle a compass star for the wind.
    cut(star(0.24, 0.07, 6), 0.012, '8f3f1c', [0, 0.058, 0], { r: FLAT, e: 0.003 }), cut(ngon(6, 0.075, 30), 0.014, 'f7d23c', [0, 0.062, 0], { r: FLAT, e: 0.003, f: 'gloss' }),
    wood.map(([q, r, k, n], j) => { const [x, z] = at(q, r); return [[0, 0.055], [-0.07, -0.045], [0.075, -0.05]].slice(0, n).map(([a, b], i) => tree(k, x + (n > 1 ? a : 0), 0.054, z + (n > 1 ? b : 0), [-14, 20, -30][i], i + j)); }),
    // Sun die and wind die.
    die(0.17, 'f7d23c', many(5, () => []).concat([0, 1, 2, 3, 4]).map(() => [cut(star(0.06, 0.038, 8), 0.012, 'e8642c', [0, 0, 0], { e: 0.003 })]), [-1.2, 0, 0.72], 24), die(0.17, '3f7fc8', many(5, () => []).concat([0, 1, 2, 3, 4]).map(() => [cut([[0, 0.055], [0.04, 0], [0.014, 0], [0.014, -0.05], [-0.014, -0.05], [-0.014, 0], [-0.04, 0]], 0.012, 'f3f8fb', [0, 0, 0], { e: 0.002 })]), [-0.98, 0, 0.92], -16),
    // A cloth bag, open, its aspens spilling.
    grp([turn([[0, 0], [0.16, 0, 0.03], [0.21, 0.12, 0.05], [0.16, 0.26, 0.03], [0.19, 0.33, 0.01], [0.17, 0.33, 0.005], [0.13, 0.25, 0.02], [0, 0.2]], 'efe3c8', [0, 0, 0], { f: 'soft' }), ring([0.155, 0.014], 'e0a02c', [0, 0.26, 0], { r: FACE })], [1.2, 0.19, -0.82], [70, -35, 0]), [[1.06, -0.5, 80], [1.28, -0.42, 20], [1.16, -0.28, -30]].map(([x, z, a], i) => box([0.095, 0.095, 0.17, 0.01], ['f2b21c', 'ee9a1c', 'e8642c'][i], [x, 0.048, z], { r: [0, a, 0] })),
  ], { view: [-0.4, 0.55] });
}

// ------------------------------------------------------------------ Suna Valo: farm cards in their columns, bots, ships, barrels, crates and cubes
{
  const FARM = { w: 0.3, h: 0.44, rim: 'f4e8cc', back: '8f5a34', m: 0.016 };
  const wheat = [-0.06, 0, 0.06].flatMap((x, i) => [tube([[x, -0.13, 0.008], [x * 1.2, 0.05, 0.01]], [0.008, 0.007], 'b98a2c'), ...[0, 1, 2].flatMap((k) => [-1, 1].map((s) => leaf(0.055, 0.03, i % 2 ? 'f2c23c' : 'e0a82c', [x * 1.2, 0.01 + k * 0.04, 0.014], s * 32, { o: undefined })))]);
  const sheep = [cut(oval(0.09, 0.062, 9), 0.05, 'f8f5ec', [0, 0, 0.02], { o: 1, e: 0.02, f: 'soft' }), cut(oval(0.035, 0.04), 0.05, '3a3a40', [0.095, 0.02, 0.026], { o: 1, e: 0.014 }), ...[-0.05, 0.04].map((x) => box([0.018, 0.06, 0.03, 0.005], '3a3a40', [x, -0.075, 0.012]))];
  const eggs = [[-0.05, -0.02], [0.05, -0.03], [0, 0.03]].map(([x, y], i) => blob([0.04, 0.052, 0.03], ['fbf3e2', 'e8c8a0', 'f2dcc0'][i], [x, y, 0.025])).concat([cut([[-0.13, -0.02], [0.13, -0.02], [0.09, -0.1], [-0.09, -0.1]], 0.05, '9a6b3a', [0, 0, 0.03], { e: 0.012, f: 'matte' })]);
  const mill = [cut([[-0.045, -0.12], [0.045, -0.12], [0.03, 0.04], [-0.03, 0.04]], 0.05, 'f6efe0', [0, 0, 0.02], { e: 0.01 }), cut([[-0.045, 0.03], [0.045, 0.03], [0, 0.09]], 0.056, 'd8622c', [0, 0, 0.02], { e: 0.01 }), ...[45, 135].map((a) => box([0.24, 0.032, 0.012, 0.003], '8a4f2c', [0, 0.04, 0.056 + (a > 90 ? 0.008 : 0)], { r: [0, 0, a] }))];
  const barrel = (c, at) => grp([turn([[0, 0], [0.05, 0, 0.006], [0.066, 0.06, 0.03], [0.05, 0.12, 0.006], [0, 0.12]], c, [0, 0, 0], { f: 'satin' })], at), crate = (c, at, a) => box([0.13, 0.09, 0.09, 0.01], c, [at[0], at[1] + 0.045, at[2]], { r: [0, a, 0], f: 'satin' });
  const ship = (c, at, a) => grp([cut([[-0.14, 0.07], [-0.09, 0], [0.09, 0], [0.14, 0.07], [0.05, 0.07], [0.04, 0.25], [-0.07, 0.11], [-0.07, 0.07]], 0.07, c, [0, 0, 0], { e: 0.008 })], at, [0, a, 0]);
  const gear = (c, at) => cut(Array.from({ length: 32 }, (_, i) => { const a = (i * 11.25 + 5.6) * RAD, r = i % 4 < 2 ? 0.095 : 0.072; return [+(r * Math.cos(a)).toFixed(4), +(r * Math.sin(a)).toFixed(4)]; }), 0.04, c, [at[0], at[1] + 0.02, at[2]], { r: FLAT, e: 0.006, h: [ngon(12, 0.03)] });
  const IVORY = 'f4f2ec', INK = '30323a';
  add('csgsv01', [
    // The long sky-blue board with its cards along both sides.
    box([1.9, 0.03, 0.46, 0.012], '3f8fc8', [0, 0.015, -0.6]), box([1.84, 0.01, 0.4, 0.003], '6fb8e6', [0, 0.032, -0.6], { f: 'matte' }), cut([[-0.92, -0.2], [0.92, -0.2], [0.92, -0.06], [0.5, -0.1], [0.1, -0.03], [-0.4, -0.1], [-0.92, -0.04]], 0.01, 'e6bd55', [0, 0.038, -0.6], { r: FLAT, e: 0.002, f: 'matte' }),
    [[-0.62, 0.1, 0.11], [-0.52, 0.12, 0.08], [0.02, 0.12, 0.1], [0.12, 0.1, 0.07], [0.66, 0.11, 0.1]].map(([x, z, r]) => cut(oval(r, r * 0.45, 9), 0.01, 'f4fafd', [x, 0.04, -0.6 - z], { r: FLAT, o: 1, e: 0.002 })), many(3, (i) => plate(0.16, 0.12, 0.012, ['f2e6c8', 'd9dde2', 'f0a04c'][i], [-0.5 + i * 0.22, 0.043, -0.55], { r: FLAT })), many(2, (i) => plate(0.3, 0.05, 0.012, 'dfe6ea', [0.62, 0.043, -0.62 + i * 0.09], { r: FLAT, k: 0.02 })),
    many(5, (i) => lay(card(['8fd0ee', 'f0cf7a', '8fd0ee', 'f0a878', '8fd0ee'][i], i % 2 ? grp(mill, [0, 0, 0], [0, 0, 0], 0.7) : [cut(oval(0.07, 0.035, 9), 0.014, 'f4fafd', [0.02, 0.07, 0], { o: 1, e: 0.004 }), cut([[-0.11, -0.12], [0.11, -0.12], [0.11, -0.04], [0, 0], [-0.11, -0.05]], 0.012, ['8fb84c', 'e6bd55', '7fa83c'][i / 2], [0, 0, 0], { e: 0.003 })], { ...FARM, w: 0.3, h: 0.3 }), [-0.72 + i * 0.36, 0.007, -1.0], 0)),
    ship(IVORY, [-0.74, 0.038, -0.62], 14), ship(INK, [0.34, 0.044, -0.6], -12), gear(IVORY, [0.12, 0.036, -0.66]),
    // Two-layer farm in front with its columns.
    box([1.7, 0.03, 0.72, 0.012], '7a5a34', [0, 0.015, 0.14], { f: 'matte' }), many(5, (i) => box([0.32, 0.016, 0.62, 0.006], ['c98f4c', 'a8b45c', '8fb0c0', 'c98f4c', 'a8b45c'][i], [-0.66 + i * 0.33, 0.034, 0.14], { f: 'matte' })),
    [['f0cf7a', wheat], ['8fc06a', sheep], ['9cc4d8', eggs], ['f0a878', mill]].map(([c, art], i) => lay(card(c, art, FARM), [-0.66 + i * 0.33, 0.05, 0.12], 0)), many(3, (i) => cut(ngon(6, 0.05), 0.012, 'f2c23c', [0.66, 0.046, -0.04 + i * 0.15], { r: FLAT, e: 0.003 })),
    // Each player's wood: white for one, black for the other.
    crate(INK, [-0.76, 0, 0.7], 12), crate(INK, [-0.6, 0, 0.76], -20), barrel(INK, [-0.42, 0, 0.72]), barrel(INK, [-0.28, 0, 0.78]), gear(INK, [-0.1, 0, 0.68]),
    crate(IVORY, [0.12, 0, 0.7], -8), barrel(IVORY, [0.28, 0, 0.76]), barrel(IVORY, [0.42, 0, 0.68]),
    many(12, (i) => box([0.06, 0.06, 0.06, 0.006], ['f2c23c', '4f9a4a', '3f86c8', '7a4f30'][i % 4], [0.6 + (i % 4) * 0.085, 0.03, 0.62 + Math.floor(i / 4) * 0.09], { r: [0, i * 21, 0] })),
  ], { view: [-0.35, 0.5] });
}

// ------------------------------------------------------------------ Mage Noir: black spell cards, four kinds of mana, two twenty-sided dice
{
  const NOIR = { rim: '3b3f48', back: '4a4f5a' };
  const blade = (c, art) => [cut([[-0.14, 0.22], [0, 0.29], [0.14, 0.22], [0.14, -0.22], [0, -0.29], [-0.14, -0.22]], 0.014, 'dfe3e8', [0, 0, 0], { e: 0.003, f: 'satin' }), cut([[-0.125, 0.213], [0, 0.272], [0.125, 0.213], [0.125, -0.213], [0, -0.272], [-0.125, -0.213]], 0.014, '1d1f26', [0, 0, 0.006], { e: 0.003, f: 'satin' }), cut([[-0.115, -0.07], [-0.05, -0.1], [0.03, -0.06], [0.115, -0.09], [0.115, -0.206], [0, -0.258], [-0.115, -0.206]], 0.012, c, [0, 0, 0.013], { e: 0.002, f: 'glow' }), ...grp(art, [0, 0.07, 0.016])];
  const flame = [cut([[0, -0.1], [0.07, -0.06], [0.075, 0.02], [0.035, 0.0], [0.03, 0.09], [-0.03, 0.04], [-0.05, -0.01], [-0.075, 0.02], [-0.07, -0.06]], 0.024, 'f0442c', [0, 0, 0], { o: 1, e: 0.006, f: 'glow' })];
  const drop = [cut([[0, 0.1], [0.06, 0.0], [0.055, -0.06], [0, -0.09], [-0.055, -0.06], [-0.06, 0.0]], 0.024, '38a8ec', [0, 0, 0], { o: 1, e: 0.006, f: 'glow' })];
  const sprig = [leaf(0.18, 0.12, '3fc45a', [-0.03, -0.09, 0], -14, { f: 'glow' }), tube([[-0.05, -0.12, 0.012], [0.0, 0.03, 0.014]], [0.006, 0.004], '1c6a30')];
  const wind = [[0.05, 0.05, 0.1], [0.01, 0.055, 0.075], [-0.03, 0.03, 0.05]].map(([y, r, x]) => tube([[-0.08, y - 0.03, 0.006], [0, y - 0.03, 0.006], [x, y - 0.01, 0.006], [x, y + r * 0.6, 0.006], [x - 0.04, y + r * 0.5, 0.006]], [0.01, 0.007], 'f4f7fa', { f: 'glow' }));
  const mana = [['38a8ec', drop], ['3fc45a', sprig], ['f0442c', flame], ['e8ecf0', wind]];
  add('dblmn001', [
    mana.map(([c, art], i) => lean(card('14161b', blade(c, art), NOIR), 0.64, [-0.72 + i * 0.48, 0, [0.02, -0.04, -0.04, 0.02][i]], 14, [10, 4, -4, -10][i])),
    // The black box behind, its pale edges.
    box([1.3, 0.42, 0.42, 0.012], '2b2e36', [0, 0.21, -0.42]), box([1.31, 0.02, 0.43, 0.006], 'c9ced6', [0, 0.3, -0.42]), deck(0.44, 0.34, 0.1, '4a4f5a', [-0.3, 0.42, -0.42], 0, '3b3f48'), deck(0.44, 0.34, 0.07, '4a4f5a', [0.3, 0.42, -0.42], 0, '3b3f48'),
    solid(D20, '23262e', 0.16, [-0.24, 0, 0.5], { yaw: 20, tint: (i) => ['2c303a', '383d49', '454b58'][i % 3] }), solid(D20, '23262e', 0.16, [0.2, 0, 0.46], { yaw: 50, tint: (i) => ['383d49', '2c303a', '454b58'][i % 3] }),
    // Round tokens, brown and green, and the mana spent.
    [['6f4a30', 'b98a5c', -0.8, 0.44, 0], ['6f4a30', 'b98a5c', -0.79, 0.45, 1], ['6f4a30', 'b98a5c', -0.62, 0.56, 0], ['2f7a45', '8fd08a', 0.58, 0.44, 0], ['2f7a45', '8fd08a', 0.59, 0.43, 1], ['2f7a45', '8fd08a', 0.74, 0.56, 0]].map(([c, d, x, z, k]) => [disc(0.09, 0.035, c, [x, k * 0.036, z]), disc(0.055, 0.008, d, [x, k * 0.036 + 0.034, z])]), mana.map(([c], i) => disc(0.045, 0.02, c, [-0.12 + i * 0.13 - 0.04, 0, 0.72], { f: 'glow' })),
  ], { view: [-0.3, 0.38] });
}

// ------------------------------------------------------------------ Picture Show: a lit screen, shapes on sticks behind it, and their shadow
{
  const Y = 'f2b01c', SH = '6f727c', posts = (x) => [turn([[0, 0], [0.13, 0, 0.012], [0.12, 0.04, 0.012], [0.03, 0.07], [0.026, 0.2]], Y, [x, 0, 0], { f: 'gloss' }), cyl([0.024, 0.024, 0.86, 0.006], Y, [x, 0.62, 0], { f: 'gloss' }), blob([0.045, 0.045, 0.045], 'e8762c', [x, 1.08, 0], { f: 'gloss' })];
  /** Four round heads on a flat foot. */
  const CLOUD = (k) => { const arc = (x, y, r, a, b) => Array.from({ length: 6 }, (_, i) => { const t = (a + ((b - a) * i) / 5) * RAD; return [+((x + r * Math.cos(t)) * k).toFixed(4), +((y + r * Math.sin(t)) * k).toFixed(4)]; }); return [...arc(0.15, 0, 0.06, -90, 70), ...arc(0.06, 0.06, 0.075, 10, 120), ...arc(-0.06, 0.04, 0.065, 50, 150), ...arc(-0.15, -0.005, 0.055, 100, 270)]; };
  const shadow = (o, x, y, at = {}) => cut(o, 0.006, SH, [x, y, 0.012], { e: 0.001, f: 'matte', ...at });
  add('asmpic01en', [
    posts(-0.66), posts(0.66), box([1.3, 0.74, 0.012, 0.005], 'fff6da', [0, 0.62, 0], { f: 'glow' }), box([1.34, 0.045, 0.045, 0.012], 'e8762c', [0, 1.0, 0], { f: 'gloss' }), box([1.34, 0.045, 0.045, 0.012], 'e8762c', [0, 0.24, 0], { f: 'gloss' }),
    // A shadow made of plain shapes: somebody running from a cloud.
    shadow(oval(0.06, 0.065, 9), -0.16, 0.85, { o: 1 }), shadow(rr(0.15, 0.24, 0.05), -0.2, 0.67, { r: [0, 0, -14] }), shadow(rr(0.06, 0.24, 0.028), -0.28, 0.47, { r: [0, 0, -34] }), shadow(rr(0.06, 0.24, 0.028), -0.14, 0.46, { r: [0, 0, 28] }), shadow(rr(0.05, 0.2, 0.024), -0.32, 0.71, { r: [0, 0, 52] }), shadow(rr(0.05, 0.2, 0.024), -0.06, 0.72, { r: [0, 0, 60] }), shadow(CLOUD(1), 0.32, 0.8),
    // Behind: the shapes themselves on two sticks, and the lamp.
    grp([tube([[0, 0, 0], [0.02, 0.86, 0]], [0.016, 0.013], 'e9d3a4'), cut(rr(0.15, 0.22, 0.05), 0.022, '2f7fd0', [0.02, 0.84, 0.03], { e: 0.005 }), cut(oval(0.06, 0.06, 9), 0.022, 'e2493a', [0.04, 1.0, 0.03], { o: 1, e: 0.005 }), dot(0.02, 'c9ced8', 0.02, 0.86, -0.014, 0.016, 'metal')], [-0.3, 0.016, -0.62], [33, 0, 0]),
    grp([tube([[0, 0, 0], [-0.02, 0.88, 0]], [0.016, 0.013], 'e9d3a4'), cut(CLOUD(0.85), 0.022, '4fae4a', [-0.02, 0.88, 0.026], { e: 0.005 }), dot(0.02, 'c9ced8', -0.02, 0.88, -0.014, 0.016, 'metal')], [0.36, 0.016, -0.62], [33, 0, 0]),
    grp([turn([[0, 0], [0.13, 0, 0.01], [0.12, 0.04, 0.01], [0.03, 0.06], [0.03, 0.26]], '3a3d46', [0, 0, 0]), cyl([0.13, 0.09, 0.22, 0.02], '3a3d46', [0, 0.32, 0], { r: [80, 0, 0] }), cyl([0.115, 0.115, 0.02, 0.004], 'fff0a8', [0, 0.338, 0.106], { r: [80, 0, 0], f: 'glow' }), ring([0.128, 0.012], Y, [0, 0.338, 0.106], { r: [-10, 0, 0], f: 'gloss' })], [0, 0, -1.0]),
    // Shapes not in use, by the screen.
    [[-0.52, 0.36, 'f7d23c', oval(0.08, 0.08), 1], [-0.28, 0.46, 'e2493a', [[-0.09, -0.07], [0.09, -0.07], [0, 0.09]]], [-0.02, 0.38, '2f7fd0', rr(0.22, 0.06, 0.028)], [0.22, 0.46, '4fae4a', star(0.09, 0.042)], [0.48, 0.36, '9a5fd0', [[-0.09, 0], [-0.05, -0.05], [0.05, -0.05], [0.09, 0], [0.06, 0.06], [0, 0.02], [-0.06, 0.06]], 1]].map(([x, z, c, o, smooth], i) => [cut(o, 0.024, c, [x, 0.013, z], { r: [-90, 0, i * 24], e: 0.005, f: 'gloss', ...(smooth ? { o: 1 } : {}) }), disc(0.018, 0.008, 'c9ced8', [x, 0.024, z], { f: 'metal' })]),
  ], { view: [-0.4, 0.26] });
}
// ------------------------------------------------------------------ dice sets and the box to keep them in
/** Eight flat faces in one shape, lying on one of them. */
const octa = (c, size, at, yaw = 0, f = 'gloss') => { const e = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(1, 1, 1).normalize(), new Vector3(0, -1, 0))); return grp([blob([size, size, size, 1], c, [0, size / Math.sqrt(3), 0], { r: [e.x, e.y, e.z].map((k) => k / RAD), f })], at, [0, yaw, 0]); };
{
  // The wizard's tin: round-cornered, purple, foam inside; its lid rests on its edge. Clear plum dice and solid violet ones.
  const plum = '7a1f7c', violet = '7b62d6', tin = '8f4f96', shell = (d, k) => cut(rr(1.16 + k, 1.62 + k, 0.13), d, tin, [0, 0, 0], { e: 0.014, f: 'metal' });
  const glassy = (i) => ['8f2a92', '6a1a74', 'a83aa6'][i % 3], solidly = (i) => ['7b62d6', '6d54c8', '8a72e2'][i % 3];
  const y = 0.05;
  add('bgr007005', [
    grp([cut(rr(1.2, 1.66, 0.14), 0.04, tin, [0, 0, 0.02], { e: 0.012, f: 'metal' }), cut(rr(1.2, 1.66, 0.14), 0.17, tin, [0, 0, 0.1], { e: 0.012, f: 'metal', h: [rr(1.12, 1.58, 0.11)] }), cut(rr(1.13, 1.59, 0.11), 0.09, '2b2c31', [0, 0, 0.085], { e: 0.006, f: 'soft', h: [rr(0.94, 1.38, 0.1)] }), cut(rr(0.95, 1.39, 0.1), 0.012, '37383e', [0, 0, 0.045], { e: 0.003, f: 'soft' }), cut(rr(1.215, 1.675, 0.145), 0.02, 'b884bc', [0, 0, 0.182], { e: 0.006, f: 'metal', h: [rr(1.12, 1.58, 0.11)] })], [0.42, 0, 0], [-90, 0, 0]),
    // Its lid, tilted on the rim: a night sky in silver, no picture.
    grp([shell(0.07, 0.06), cut(rr(1.02, 1.48, 0.08), 0.014, '2e2140', [0, 0, 0.036], { e: 0.003, f: 'satin' }), cut(rr(1.06, 1.52, 0.1), 0.012, 'd8c2dc', [0, 0, 0.036], { e: 0.003, f: 'metal', h: [rr(1.0, 1.46, 0.08)] }), cut([...Array.from({ length: 13 }, (_, i) => { const a = (60 + i * 20) * RAD; return [0.26 * Math.cos(a), 0.26 * Math.sin(a)]; }), ...Array.from({ length: 11 }, (_, i) => { const a = (292 - i * 22.4) * RAD; return [0.1 + 0.215 * Math.cos(a), 0.215 * Math.sin(a)]; })].map((p) => p.map((v) => +v.toFixed(3))), 0.02, 'd8c2dc', [0.02, 0.3, 0.046], { e: 0.004, f: 'metal' }), ...[[0.22, 0.36, 0.06], [-0.32, 0.56, 0.04], [0.34, 0.6, 0.035], [-0.3, 0.02, 0.035], [0.34, 0.02, 0.045]].map(([x, v, k]) => cut(star(k, k * 0.35, 4), 0.02, 'f0e4f4', [x, v, 0.046], { e: 0.003, f: 'metal' })), tube([[-0.34, -0.6, 0.05], [0.1, 0.0, 0.05]], [0.024, 0.018], 'b884bc', { f: 'metal' }), blob([0.07, 0.07, 0.05], 'e3a8ea', [0.13, 0.04, 0.06], { f: 'glow' }), cut([[-0.42, -0.62], [0.42, -0.62], [0.42, -0.52], [-0.42, -0.52]], 0.02, 'b884bc', [0, 0, 0.044], { e: 0.004, f: 'metal' })], [-0.72, 0.135, 0.02], [-90, 9, 6]),
    // One of each, clear.
    solid(D20, plum, 0.1, [0.12, y, -0.5], { tint: glassy, yaw: 12 }), solid(D12, plum, 0.095, [0.42, y, -0.5], { tint: glassy }), solid(D10, plum, 0.095, [0.7, y, -0.46], { tint: glassy, yaw: 40 }), solid(D10, plum, 0.095, [0.68, y, -0.18], { tint: (i) => glassy(i + 1), yaw: 100 }), octa('a83aa6', 0.1, [0.4, y, -0.2], 25), solid(D4, plum, 0.11, [0.12, y, -0.18], { tint: glassy, yaw: 30 }), box([0.13, 0.13, 0.13, 0.014], '8f2a92', [0.56, y + 0.065, 0.02], { r: [0, 25, 0], f: 'gloss' }),
    // For missiles and fireballs, solid.
    [[0.1, 0.16, 10], [0.34, 0.22, 70], [0.14, 0.44, 35]].map(([x, z, a]) => solid(D4, violet, 0.11, [x, y, z], { tint: solidly, yaw: a, f: 'satin' })), [[0.36, 0.0, 12], [0.6, 0.26, 40], [0.4, 0.48, -18]].map(([x, z, a]) => box([0.13, 0.13, 0.13, 0.012], violet, [x, y + 0.065, z], { r: [0, a, 0], f: 'satin' })), [[0.74, 0.14, 0], [0.7, 0.5, 50], [0.2, 0.62, 80]].map(([x, z, a]) => octa(violet, 0.1, [x, y, z], a, 'satin')),
  ], { view: [-0.35, 0.8] });
}
{
  // White dice with little dishes on their faces.
  const W = 'f7f5f1', part = (o, c, x, y, d = 0.01, z = 0, more = {}) => cut(o, d, c, [x, y, z], { e: 0.002, f: 'satin', ...more });
  const k = 0.3;
  const sushi = (s) => [part(oval(0.23 * s, 0.17 * s, 10), 'fbf8ef', 0, -0.06 * s, 0.014), part(oval(0.24 * s, 0.12 * s, 10), 'f07a2c', 0, 0.02 * s, 0.026)];
  const taiyaki = (s) => [part([[-0.3, 0.12], [-0.17, 0.03], [0.02, 0.15], [0.24, 0.06], [0.28, 0], [0.24, -0.08], [0.02, -0.15], [-0.17, -0.04], [-0.3, -0.13]].map(([x, y]) => [x * s, y * s]), 'e09a32', 0, 0, 0.018)];
  const onigiri = (s) => [part(rounded([[-0.2 * s, -0.15 * s, 0.06 * s], [0.2 * s, -0.15 * s, 0.06 * s], [0, 0.2 * s, 0.07 * s]]), 'e6dfcf', 0, 0, 0.016), part(rr(0.15 * s, 0.13 * s, 0.01), '22362c', 0, -0.09 * s, 0.026)];
  const shrimp = (s) => [part([[-0.2, -0.16], [0.02, -0.18], [0.2, -0.05], [0.18, 0.14], [0.06, 0.2], [0.09, 0.06], [0.02, -0.04], [-0.18, -0.06]].map(([x, y]) => [x * s, y * s]), 'eda23c', 0, 0, 0.018, 0, { o: 1 }), part([[0, 0], [0.12, 0.05], [0.08, -0.04], [0.12, -0.1]].map(([x, y]) => [x * s, y * s]), 'd8432c', 0.06 * s, 0.24 * s, 0.018)];
  const purin = (s) => [part([[-0.19, -0.15], [0.19, -0.15], [0.12, 0.1], [-0.12, 0.1]].map(([x, y]) => [x * s, y * s]), 'f6cf62', 0, 0, 0.016), part([[-0.15, 0.03], [0.15, 0.03], [0.12, 0.13], [-0.12, 0.13]].map(([x, y]) => [x * s, y * s]), '8a4420', 0, 0, 0.026)];
  const ramen = (s) => [part(oval(0.36 * s, 0.36 * s, 14), '2b2a30', 0, 0, 0.014), part(oval(0.3 * s, 0.3 * s, 14), 'e8a040', 0, 0, 0.024), part(oval(0.1 * s, 0.12 * s), 'fbf6ea', 0.11 * s, 0.09 * s, 0.034), part(oval(0.05 * s, 0.06 * s), 'f7932c', 0.11 * s, 0.09 * s, 0.042), part(rr(0.16 * s, 0.16 * s, 0.01), '23402f', -0.13 * s, 0.1 * s, 0.034), part(oval(0.1 * s, 0.07 * s), 'd98a76', -0.05 * s, -0.14 * s, 0.034)];
  const dango = [[-0.115, 'e8456c'], [0, 'f8f3e2'], [0.115, '9ac23c']].map(([x, c]) => blob([0.055, 0.055, 0.03], c, [x, 0, 0.012], { f: 'gloss' }));
  /** The four-sided one is a crystal: a square bar with a point at each end. */
  const crystal = [cut([[-0.24, 0], [-0.13, 0.11], [0.13, 0.11], [0.24, 0], [0.13, -0.11], [-0.13, -0.11]], 0.2, W, [0, 0.1, 0], { r: FLAT, e: 0.012, f: 'gloss' }), tube([[-0.19, 0.203, 0], [0.19, 0.203, 0]], [0.007, 0.007], 'c99a5a'), ...grp(dango, [0, 0.2, 0], FLAT), ...grp(dango, [0, 0.1, 0.112], [0, 0, 0], 0.9)];
  const pic = (f, m = 1) => (i, size) => f(size * m);
  add('bot001004', [
    solid(D20, W, 0.3, [0, 0, 0.04], { art: pic(sushi, 1.05), yaw: 24 }), solid(D12, W, 0.23, [-0.56, 0, -0.32], { art: pic(taiyaki, 1.25), yaw: 10 }),
    die(0.38, W, [ramen(k + 0.12), ramen(k + 0.12), ramen(k + 0.12), ramen(k + 0.12), ramen(k + 0.12)], [0.3, 0, -0.56], 28),
    solid(D10, W, 0.24, [0.72, 0, -0.12], { art: pic(shrimp, 1.25), yaw: 60 }), solid(D8, W, 0.25, [-0.66, 0, 0.26], { art: pic(onigiri, 1.25), yaw: 34 }), solid(D10, W, 0.24, [-0.16, 0, 0.58], { art: pic(purin, 1.4), yaw: 15 }), grp(crystal, [0.56, 0, 0.42], [0, 22, 0]),
  ], { view: [-0.3, 0.55] });
}
// ------------------------------------------------------------------ Monopoly, Shark Week: a deep blue board, metal pieces from the sea
{
  const lead = 'c3c9d2', groups = [['7a4a2c', 2], ['8fd3f0', 3], ['d8529a', 3], ['ee8a2c', 3], ['dc3a34', 3], ['f2d23c', 3], ['2f9e54', 3], ['1f4f9c', 2]];
  const bars = groups.flatMap(([c, n]) => Array.from({ length: n }, () => c)), H = 0.8;
  // Eleven to a side, five or six of them streets; the gaps are the other squares.
  const slots = [[1, 3, 6, 8, 9], [1, 3, 4, 6, 8, 9], [1, 3, 4, 6, 7, 9], [1, 2, 4, 7, 9]].flatMap((l, sd) => l.map((q) => [sd, q]));
  const FIN = [[-0.13, 0], [0.13, 0], [0.09, 0.06], [0.07, 0.15], [0.09, 0.24], [0.01, 0.2], [-0.06, 0.12]];
  const shark = [cut([[-0.42, 0.02], [-0.3, 0.09], [-0.06, 0.12], [0.02, 0.22], [0.07, 0.11], [0.3, 0.05], [0.42, 0.02], [0.54, 0.14], [0.5, 0.0], [0.53, -0.1], [0.41, -0.02], [0.2, -0.05], [0.02, -0.08], [-0.02, -0.18], [-0.1, -0.08], [-0.3, -0.06], [-0.4, -0.02]], 0.03, '7f98ac', [0, 0, 0.005], { e: 0.01 }), cut([[-0.38, -0.01], [-0.1, -0.03], [0.2, -0.03], [0.02, -0.072], [-0.1, -0.072], [-0.3, -0.055]], 0.012, 'e8eff2', [0, 0, 0.018], { e: 0.003 }), dot(0.014, '14202c', -0.29, 0.035, 0.022)];
  add('usomn042677', [
    box([1.86, 0.045, 1.86, 0.012], '123a66', [0, 0.022, 0]), box([1.82, 0.012, 1.82, 0.004], 'cfe6ee', [0, 0.045, 0], { f: 'matte' }), box([1.36, 0.016, 1.36, 0.004], '1f6fa8', [0, 0.047, 0], { f: 'satin' }), box([0.012, 0.016, 1.86, 0.002], '123a66', [0.0, 0.0225, 0]),
    many(4, (sd) => grp([...many(10, (q) => (q ? [box([0.008, 0.008, 0.225, 0.002], '123a66', [-0.68 + (q - 0) * 0.151 - 0.0, 0.0515, 0.795])] : [box([0.008, 0.008, 0.225, 0.002], '123a66', [-0.68, 0.0515, 0.795])]))], [0, 0, 0], [0, sd * 90, 0])),
    slots.map(([sd, q], i) => grp([box([0.138, 0.012, 0.055, 0.003], bars[i], [0.68 - (q - 0.5) * 0.151, 0.052, 0.71], { f: 'gloss' })], [0, 0, 0], [0, -sd * 90, 0])),
    many(4, (i) => { const [a, b] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][i]; return cut([[[-0.07, 0], [0.02, -0.06], [0.02, -0.02], [0.08, -0.02], [0.08, 0.02], [0.02, 0.02], [0.02, 0.06]], star(0.075, 0.035, 6), ngon(12, 0.07), oval(0.04, 0.085)][i], 0.012, ['dc3a34', '2f9e54', 'ee8a2c', '1f6fa8'][i], [a * H, 0.052, b * H], { r: FLAT, e: 0.003 }); }),
    lay(shark, [-0.05, 0.056, -0.1], 24, 1.15),
    // Pieces: fin, boat, buoy, starfish, diver.
    grp([cut(FIN, 0.05, lead, [0, 0.02, 0], { e: 0.016, f: 'metal' }), cut(oval(0.17, 0.06, 12), 0.03, lead, [0, 0.015, 0], { r: FLAT, o: 1, e: 0.01, f: 'metal' })], [0.45, 0.05, 0.62], [0, 20, 0]),
    grp([cut([[-0.18, 0.09], [-0.13, 0], [0.13, 0], [0.2, 0.11]], 0.11, lead, [0, 0, 0], { e: 0.02, f: 'metal' }), box([0.15, 0.09, 0.08, 0.012], lead, [-0.02, 0.13, 0], { f: 'metal' }), box([0.07, 0.05, 0.06, 0.01], lead, [0.0, 0.195, 0], { f: 'metal' }), cyl([0.008, 0.008, 0.13, 0.002], lead, [-0.05, 0.25, 0], { f: 'metal' }), tube([[-0.09, 0.1, 0], [-0.13, 0.22, 0], [-0.19, 0.2, 0]], [0.01, 0.007], lead, { f: 'metal' })], [0.02, 0.056, 0.42], [0, -18, 0]),
    grp([turn([[0, 0], [0.09, 0, 0.012], [0.1, 0.035, 0.012], [0.085, 0.07, 0.01], [0.045, 0.08], [0.028, 0.2], [0.04, 0.205, 0.004], [0.04, 0.225, 0.004], [0, 0.225]], lead, [0, 0, 0], { f: 'metal' }), blob([0.028, 0.036, 0.028], lead, [0, 0.25, 0], { f: 'metal' })], [0.42, 0.056, -0.3]),
    cut(star(0.12, 0.05), 0.045, lead, [-0.42, 0.076, 0.34], { r: [-90, 0, 14], e: 0.018, f: 'metal' }),
    grp([cyl([0.075, 0.08, 0.025, 0.006], lead, [0, 0.012, 0], { f: 'metal' }), box([0.075, 0.12, 0.05, 0.02], lead, [0, 0.14, 0], { f: 'metal' }), blob([0.036, 0.042, 0.038], lead, [0, 0.235, 0], { f: 'metal' }), box([0.05, 0.025, 0.02, 0.008], '6f7a88', [0, 0.24, 0.03], { f: 'metal' }), box([0.05, 0.12, 0.035, 0.016], '9aa3b0', [0, 0.16, -0.038], { f: 'metal' }), ...[-1, 1].flatMap((s) => [tube([[s * 0.02, 0.1, 0], [s * 0.03, 0.03, 0.005]], [0.018, 0.015], lead, { f: 'metal' }), box([0.035, 0.012, 0.08, 0.005], lead, [s * 0.032, 0.03, 0.03], { f: 'metal' }), tube([[s * 0.035, 0.185, 0], [s * 0.075, 0.13, 0.02], [s * 0.05, 0.1, 0.045]], [0.014, 0.011], lead, { f: 'metal' })])], [-0.62, 0.056, -0.42], [0, 24, 0]),
    // Camera tags and satellite tags, and money by the tooth.
    [[-0.3, 0.66, 0], [-0.17, 0.66, 0], [0.62, -0.02, 0], [0.62, -0.17, 0]].map(([x, z]) => grp([box([0.06, 0.045, 0.045, 0.008], '2fae5c', [0, 0.022, 0], { f: 'gloss' }), cyl([0.014, 0.014, 0.02, 0.003], '1c6a38', [0, 0.024, 0.027], { r: FACE })], [x, 0.056, z])), grp([box([0.09, 0.06, 0.06, 0.008], 'dc3a34', [0, 0.03, 0], { f: 'gloss' }), cyl([0.006, 0.006, 0.09, 0.002], 'dc3a34', [0.03, 0.1, 0])], [-0.67, 0.056, 0.2]),
    d6(0.13, 'f7f6f1', '14202c', [3, 5, 2, 1, 6], [-0.08, 0.056, -0.5], 24), d6(0.13, 'f7f6f1', '14202c', [6, 2, 4, 5, 3], [0.14, 0.056, -0.44], -14),
    [['f2d23c', 0], ['8fd3f0', 1], ['ee8a2c', 2]].map(([c, i]) => [box([0.3, 0.03 + i * 0.012, 0.46, 0.006], 'f1ede0', [1.18, 0.02, -0.5 + i * 0.5], { r: [0, 6 - i * 5, 0], f: 'matte' }), plate(0.26, 0.42, 0.006, c, [1.18, 0.037 + i * 0.006, -0.5 + i * 0.5], { r: [-90, 0, 6 - i * 5] }), cut([[-0.08, 0.08], [0.08, 0.08], [0.05, 0.0], [0, -0.1], [-0.05, 0.0]], 0.02, 'fbfaf4', [1.18, 0.046 + i * 0.006, -0.5 + i * 0.5], { r: [-90, 0, 6 - i * 5], e: 0.006, f: 'gloss' })]),
  ], { view: [-0.45, 0.6] });
}

// ------------------------------------------------------------------ Gulo Gulo: a wooden bowl of coloured eggs, the thin pole of the alarm, a path of round tiles
{
  const eggC = ['2f62d8', '4fae3c', 'e23a34', 'f5d02c', '7a4fc8'];
  // A low, long animal from the side, thick enough to stand.
  const GULO = [[-0.2, 0], [-0.13, 0], [-0.115, 0.045], [0.03, 0.045], [0.04, 0], [0.11, 0], [0.115, 0.055], [0.165, 0.055], [0.205, 0.075], [0.205, 0.105], [0.175, 0.13], [0.15, 0.155], [0.1, 0.155], [0.06, 0.142], [-0.03, 0.172], [-0.13, 0.162], [-0.19, 0.115], [-0.26, 0.135], [-0.32, 0.11], [-0.33, 0.07], [-0.27, 0.05], [-0.2, 0.06]];
  const gulo = (c, x, z, yaw) => grp([cut(GULO, 0.12, c, [0, 0, 0], { e: 0.034, f: 'satin' }), blob([0.018, 0.022, 0.014], c, [0.115, 0.162, 0.036]), blob([0.018, 0.022, 0.014], c, [0.115, 0.162, -0.036]), ...S2.map((k) => dot(0.008, c === '3a3c42' ? 'f0f0f0' : '22232a', 0.158, 0.112, k * 0.056, 0.016))], [x, 0, z], [0, yaw, 0], 1.05);
  const eggs = Array.from({ length: 15 }, (_, i) => { const out = i < 9, r = out ? 0.23 : i < 14 ? 0.115 : 0, a = i * (out ? 40 : 72) * RAD, big = 0.072 + (i % 3) * 0.006; return blob([big, big * 1.12, big], eggC[(i * 2 + (out ? 0 : 1)) % 5], [r * Math.cos(a), out ? 0.33 : i < 14 ? 0.39 : 0.44, r * Math.sin(a)], { r: [i * 20, 0, i * 33], f: 'gloss' }); });
  /** A round tile with a small bite out of its edge. */
  const bitten = (r) => [...Array.from({ length: 23 }, (_, i) => { const a = (106 + i * 14.9) * RAD; return [+(r * Math.cos(a)).toFixed(4), +(r * Math.sin(a)).toFixed(4)]; }), [r * 0.16, r * 0.84], [-r * 0.04, r * 0.76], [-r * 0.2, r * 0.82]];
  const tile = (c, x, y, z, a) => [cut(bitten(0.19), 0.034, 'aeb2b8', [x, y + 0.017, z], { r: [-90, 0, a], e: 0.005 }), cut(bitten(0.178), 0.01, c, [x, y + 0.036, z], { r: [-90, 0, a], e: 0.002, f: 'satin' })];
  const path = [[-0.22, -0.52], [0.2, -0.6], [0.62, -0.58], [0.98, -0.4], [1.12, -0.04], [0.92, 0.28], [0.52, 0.36], [0.14, 0.24], [-0.24, 0.3], [-0.6, 0.44]];
  const N = [-0.78, -0.42];
  add('pangulocore', [
    turn([[0, 0], [0.31, 0, 0.025], [0.35, 0.34, 0.014], [0.315, 0.34, 0.01], [0.3, 0.24], [0, 0.24]], 'ead6a2', [N[0], 0, N[1]], { f: 'satin' }), ...[0.09, 0.2].map((y) => ring([0.317 + y * 0.115, 0.006], 'cdb078', [N[0], y, N[1]], { r: FACE })), cyl([0.29, 0.29, 0.06, 0.01], '8a7348', [N[0], 0.255, N[1]], { f: 'matte' }), grp(eggs, [N[0], 0, N[1]]),
    // The alarm: a thin pole through the eggs with one orange egg on its end.
    ...[tube([[N[0] + 0.05, 0.3, N[1]], [N[0] + 0.14, 0.75, N[1]], [N[0] + 0.24, 1.16, N[1]]], [0.011, 0.009], 'ecd9a0'), blob([0.06, 0.08, 0.06], 'f0822c', [N[0] + 0.253, 1.215, N[1]], { r: [0, 0, -13], f: 'gloss' })].map((q) => ({ ...q, j: 0 })),
    path.map(([x, z], i) => [tile(i === 4 ? '3f9a3c' : i === 7 ? 'd8488a' : '1f5a86', x, 0, z, i * 67), i === 4 || i === 7 ? [] : [[-0.06, 0.03, 20], [0.05, -0.05, -15]].map(([a, b, t]) => box([0.12, 0.012, 0.012, 0.003], '3f86b4', [x + a, 0.041, z + b], { r: [0, t + i * 30, 0] }))]),
    // Tiles turned up, in piles: one colour of egg to each.
    many(3, (i) => tile(['2fa8b4', '2fa8b4', '2fa8b4'][i], 0.92, i * 0.041, 0.82, i * 9)), many(2, (i) => tile('7a4fc8', 0.48, i * 0.041, 0.86, i * 12 + 40)), many(2, (i) => tile('efe2bc', 0.06, i * 0.041, 0.8, i * 10 - 20)),
    [['f0408a', -1.14, 0.6, 4], ['f5dc3c', -0.4, 1.02, 6], ['e8c890', -0.4, 0.76, 4], ['3a3c42', -1.14, 0.86, 6]].map(([c, x, z, a]) => gulo(c, x, z, a)), grp(gulo('2f4fc8', 0, 0, 0), [0.14, 0.041, 0.24], [0, 160, 0]), grp(gulo('8a6fd8', 0, 0, 0), [0.62, 0.041, -0.58], [0, -10, 0]),
  ], { joints: [{ label: 'Trip the alarm', at: [N[0] + 0.05, 0.3, N[1]], axis: [0, 0, 1], by: -58 }], view: [-0.3, 0.55] });
}

// ------------------------------------------------------------------ Number Drop: falling blocks, four dice and the one that gives the shape
{
  const P = 'e8308a', T = '27b4c4', cells = { T: [[-1, 0], [0, 0], [1, 0], [0, 1]], L: [[0, 0], [0, 1], [0, 2], [1, 0]], I: [[0, 0], [0, 1], [0, 2], [0, 3]], O: [[0, 0], [1, 0], [0, 1], [1, 1]], S: [[-1, 0], [0, 0], [0, 1], [1, 1]] };
  const block = (kind, c, x, y, z, k = 0.13, r = [0, 0, 0]) => grp(cells[kind].map(([a, b]) => box([k * 0.97, k * 0.97, 0.05, 0.012], c, [a * k, b * k, 0], { f: 'gloss' })), [x, y, z], r);
  const K = 0.115, gx = (i) => (i - 3) * K, gy = (j) => 0.1 + (j + 0.5) * K, mini = (kind, c, s) => cells[kind].map(([a, b]) => box([s, s, 0.014, 0.003], c, [(a - (kind === 'I' || kind === 'L' ? 0.5 : kind === 'O' ? 0.5 : 0)) * s * 1.08 + (kind === 'I' ? s * 0.5 : 0), (b - (kind === 'L' ? 1 : kind === 'I' ? 1.5 : 0.5)) * s * 1.08, 0]));
  const written = [[0, 0, P], [1, 0, P], [2, 0, P], [1, 1, P], [3, 0, T], [4, 0, T], [3, 1, T], [4, 1, T], [5, 0, P], [5, 1, P], [5, 2, P], [5, 3, P], [6, 0, T], [0, 1, T], [0, 2, T], [0, 3, T]];
  add('aeg7133', [
    // A score sheet stood up: a well with its blocks landed, one still on its way.
    lean([box([1.0, 1.42, 0.05, 0.01], 'e9edf2', [0, 0, 0], { f: 'matte' }), box([0.96, 1.38, 0.012, 0.004], 'fbfcfd', [0, 0, 0.026], { f: 'matte' }), box([1.0, 0.07, 0.056, 0.01], T, [0, 0.69, 0], { f: 'satin' }), ...grp([...many(8, (i) => box([0.008, 1.16, 0.008, 0.002], '8fd4dc', [(i - 3.5) * K, 0.68, 0.034])), ...many(11, (j) => box([0.81, 0.008, 0.008, 0.002], j === 10 ? P : '8fd4dc', [0, 0.1 + j * K, 0.034])), ...written.map(([i, j, c]) => box([K * 0.9, K * 0.9, 0.03, 0.01], c, [gx(i), gy(j), 0.042], { f: 'gloss' })), ...cells.T.map(([a, b]) => box([K * 0.9, K * 0.9, 0.03, 0.01], P, [gx(2 + a), gy(7 - b), 0.042], { f: 'gloss' }))], [0, -0.71, 0])], 1.42, [0, 0, -0.12], 16),
    cut([[-0.3, 0], [0.3, 0], [0.22, 0.6], [-0.22, 0.6]], 0.03, 'd4dae2', [0, 0.02, -0.72], { r: [24, 0, 0] }),
    // Block tiles waiting their turn.
    block('L', T, -0.86, 0.066, 0.1), block('S', P, 0.86, 0.066, 0.06), block('O', T, 0.72, 0.026, 0.62, 0.13, [-90, 0, 20]), block('I', P, -0.92, 0.026, 0.72, 0.13, [-90, 0, -30]),
    // Dice.
    ...[[-0.5, 0.46, 18, [3, 5, 1, 2, 4]], [-0.22, 0.58, -20, [4, 2, 6, 5, 3]], [0.08, 0.48, 34, [2, 6, 3, 4, 1]], [0.36, 0.6, 6, [6, 1, 5, 3, 2]]].map(([x, z, a, n], i) => d6(0.17, i % 2 ? T : P, 'ffffff', n, [x, 0, z], a)), die(0.2, 'fbfcfd', [mini('T', P, 0.042), mini('L', T, 0.042), mini('S', P, 0.042), mini('I', T, 0.036), mini('O', T, 0.05)], [0.06, 0, 0.84], 24),
  ], { view: [-0.35, 0.26] });
}

// ------------------------------------------------------------------ Spooky Tower: a leaning clock tower to drop dice through, ghosts in the houses
{
  const night = '4b4f8c', slate = '34386a', plumW = '6d4f96', gold = 'f2b84a', beam = '2b2750';
  const win = (x, y, z, w = 0.1, h = 0.15) => [box([w + 0.03, h + 0.03, 0.02, 0.006], beam, [x, y, z]), box([w, h, 0.02, 0.004], gold, [x, y, z + 0.006], { f: 'glow' }), box([0.01, h, 0.012, 0.002], beam, [x, y, z + 0.018]), box([w, 0.01, 0.012, 0.002], beam, [x, y, z + 0.018])];
  const house = (c, roof) => [box([0.3, 0.3, 0.008, 0.002], c, [0, -0.06, 0.004]), cut([[-0.19, 0], [0.19, 0], [0.03, 0.2], [-0.05, 0.18]], 0.016, roof, [0, 0.08, 0.006], { e: 0.003 }), ...[[-0.07, -0.02], [0.07, -0.08]].map(([x, y]) => box([0.07, 0.1, 0.014, 0.003], gold, [x, y, 0.008], { f: 'glow' }))];
  const H = { w: 0.44, h: 0.58, rim: 'dfe6f2', back: '4b3f86' };
  add('rpsto0101', [
    // The tower: hollow, a door for the dice below, clock faces under a steep roof.
    cut([[-0.29, 0], [-0.16, 0], [-0.16, 0.26], [-0.08, 0.34], [0.08, 0.34], [0.16, 0.26], [0.16, 0], [0.29, 0], [0.24, 0.98], [-0.24, 0.98]], 0.04, night, [0, 0, -0.06], { e: 0.006 }), cut([[-0.29, 0], [0.29, 0], [0.24, 0.98], [-0.24, 0.98]], 0.04, night, [0, 0, -0.6], { e: 0.006 }), cut([[-0.27, 0], [0.27, 0], [0.25, 0.98], [-0.25, 0.98]], 0.04, slate, [0.25, 0, -0.33], { r: [0, 90, 2.9], e: 0.006, m: 1 }),
    box([0.5, 0.04, 0.5, 0.006], beam, [0, 0.42, -0.33]), cut([[-0.15, 0], [0.15, 0], [0.15, 0.42], [-0.15, 0.42]], 0.02, '8a6a4a', [0, 0.02, 0.06], { r: [-52, 0, 0] }), ...[[-0.268, 0.06], [0.268, 0.06]].map(([x]) => box([0.035, 0.98, 0.05, 0.008], beam, [x * 0.99, 0.49, -0.045], { r: [0, 0, x > 0 ? 2.9 : -2.9] })), ...win(-0.1, 0.64, -0.036), ...win(0.1, 0.64, -0.036),
    box([0.72, 0.06, 0.72, 0.012], beam, [0, 1.0, -0.33]), box([0.6, 0.4, 0.6, 0.012], '4a5fa0', [0, 1.22, -0.33]), ...[[0, 0], [0, 90], [0, 180], [0, -90]].map(([, a]) => grp([cyl([0.165, 0.165, 0.03, 0.006], beam, [0, 0, 0.3], { r: FACE }), cyl([0.142, 0.142, 0.03, 0.004], 'ffe39a', [0, 0, 0.308], { r: FACE, f: 'glow' }), box([0.014, 0.11, 0.012, 0.003], beam, [0, 0.045, 0.327]), box([0.014, 0.075, 0.012, 0.003], beam, [0.026, 0.02, 0.327], { r: [0, 0, -52] }), dot(0.016, beam, 0, 0, 0.328)], [0, 1.22, -0.33], [0, a, 0])), box([0.74, 0.05, 0.74, 0.012], beam, [0, 1.43, -0.33]),
    // The roof, in two steps, and its iron point.
    cut([[-0.36, 0], [0.36, 0], [0.22, 0.24], [-0.22, 0.24]], 0.72, plumW, [0, 1.45, -0.33], { e: 0.02 }), cut([[-0.23, 0], [0.23, 0], [0.05, 0.3], [-0.05, 0.3]], 0.44, slate, [0, 1.68, -0.33], { e: 0.02 }), tube([[0, 1.96, -0.33], [0, 2.2, -0.33]], [0.02, 0.006], beam), tube([[-0.2, 1.92, -0.33], [-0.27, 2.03, -0.33], [-0.2, 2.09, -0.33], [-0.15, 2.03, -0.33]], [0.014, 0.008], beam, { m: 1 }), tube([[-0.05, 1.96, -0.33], [-0.2, 1.92, -0.33]], [0.014, 0.014], beam, { m: 1 }),
    // The tray, and dice just out of the door.
    box([1.0, 0.04, 0.66, 0.012], beam, [0, 0.02, 0.3]), box([0.92, 0.012, 0.6, 0.004], '6d6fae', [0, 0.042, 0.3], { f: 'matte' }), box([1.0, 0.1, 0.04, 0.01], slate, [0, 0.05, 0.62]), box([0.04, 0.1, 0.66, 0.01], slate, [0.48, 0.05, 0.3], { m: 1 }),
    d6(0.14, 'eef6fa', '4b3f86', [2, 4, 5, 3, 1], [-0.12, 0.048, 0.34], 22), d6(0.14, '8f6fd0', 'ffffff', [3, 1, 6, 2, 5], [0.14, 0.048, 0.44], -28),

    // Houses to photograph; the ghosts found in them.
    lay(card('5f86b8', house('6a5a94', '34386a'), H), [-0.86, 0.008, 0.36], 12), lay(card('7a6ab0', house('4a6f9c', '5a3f7a'), H), [0.86, 0.008, 0.36], -10), lay(card('4a5c9c', ghost(0.42), H), [-0.86, 0.008, -0.3], 6), lay(card('3f7f86', ghost(0.36), H), [0.86, 0.008, -0.3], -6), lay(card('6d4f96', ghost(0.42), H), [-0.3, 0.008, 1.0], 9),
    [[0.5, 0.86, 0], [0.62, 0.82, 1], [0.58, 0.95, 2]].map(([x, z, i]) => cut([[0, 0], [0.09 * Math.cos((i * 120 + 0) * RAD), 0.09 * Math.sin((i * 120) * RAD)], [0.11 * Math.cos((i * 120 + 60) * RAD), 0.11 * Math.sin((i * 120 + 60) * RAD)], [0.09 * Math.cos((i * 120 + 120) * RAD), 0.09 * Math.sin((i * 120 + 120) * RAD)]].map((p) => p.map((v) => +v.toFixed(4))), 0.025, '38c0b0', [x, 0.013, z], { r: FLAT, e: 0.005, f: 'gloss' })),
  ], { view: [-0.45, 0.24] });
}
// ------------------------------------------------------------------ Mori: skull and flowers for suits, black dice, a mat in four colours
{
  const M4 = { rim: 'fbfaf5', back: '8fbfa6' };
  const bloom = (c, mid, r, x, y, n = 7, z = 0) => [cut(star(r, r * 0.62, n), 0.03, c, [x, y, z + 0.012], { o: 1, e: 0.01 }), dot(r * 0.36, mid, x, y, z + 0.024, 0.02)];
  const leaves = (c, spots) => spots.map(([x, y, a]) => leaf(0.12, 0.06, c, [x, y, 0.004], a));
  const suits = [
    ['e3a896', [leaves('3f7a3c', [[-0.1, -0.08, 120], [0.1, -0.08, -120]]), grp(skull(0.3, 'f2e6cf', '3a2420'), [0, 0.03, 0.004]), bloom('c8202c', '7a0f18', 0.075, -0.1, -0.12), bloom('e2462f', '7a0f18', 0.065, 0.1, -0.12), bloom('d8303a', '7a0f18', 0.055, 0.1, 0.16)].flat()],
    ['b3aee6', [leaves('3f7a3c', [[-0.08, 0.1, 40], [0.1, -0.1, -130]]), bloom('5a35b0', 'f2d24a', 0.1, -0.05, 0.06, 6), bloom('3f4fc8', 'f2d24a', 0.08, 0.08, -0.04, 6), bloom('8a4fd0', 'f2d24a', 0.075, -0.05, -0.13, 6)].flat()],
    ['a9cfe0', [leaves('4f8a34', [[-0.08, 0.1, 50], [0.1, -0.12, -120]]), bloom('f5a81c', '4a2c18', 0.115, 0.03, 0.08, 13), bloom('f7bc2c', '4a2c18', 0.09, -0.07, -0.09, 13), bloom('ee7a2c', '4a2c18', 0.05, 0.1, -0.12, 9)].flat()],
    ['7fb886', [leaves('4f9a4a', [[-0.1, 0.08, 60], [0.075, 0.0, -80], [-0.04, -0.12, 160]]), bloom('fdfcf4', 'f2d25a', 0.11, 0.0, 0.08, 9), bloom('f6f4e6', 'f2d25a', 0.085, 0.07, -0.08, 9), bloom('fdfcf4', 'f2d25a', 0.065, -0.09, -0.1, 7)].flat()],
  ];
  const tints = ['d8323c', '8a4fd0', 'f0b02c', '5fae4a'];
  /** A black die: a ring of its season's colour on each face. */
  const seed = (c, at, yaw) => die(0.17, '33353d', many(5, () => []).concat([0, 1, 2, 3, 4]).map(() => [ring([0.045, 0.01], c, [0, 0, 0.001], { f: 'gloss' }), dot(0.02, c, 0, 0, 0.0, 0.012, 'gloss')]), at, yaw);
  add('alpgme-mo', [
    suits.map(([c, art], i) => lean(card(c, art, M4), 0.64, [-0.75 + i * 0.5, 0, [0.07, 0.01, 0.01, 0.07][i]], 14, [10, 3, -3, -10][i])),
    tray(1.4, 0.6, 0.34, '3f7a4a', 'c8286f', [0, 0, -0.42]), box([1.405, 0.07, 0.01, 0.004], 'c8286f', [0, 0.06, -0.118]), deck(0.5, 0.42, 0.2, '8fbfa6', [-0.32, 0.045, -0.42], 0, 'fbfaf5'), deck(0.5, 0.42, 0.12, '3a322c', [0.3, 0.045, -0.42], 0, 'fbfaf5'),
    // The mat: a quarter for each season, black in the middle.
    [['5fae4a', -1, -1], ['8a4fd0', 1, -1], ['e0a82c', -1, 1], ['d8424a', 1, 1]].map(([c, a, b]) => box([0.36, 0.02, 0.3, 0.004], c, [-0.46 + a * 0.18, 0.01, 0.56 + b * 0.15], { f: 'matte' })), cyl([0.17, 0.17, 0.012, 0.002], '2b2c33', [-0.46, 0.022, 0.56], { f: 'matte' }), tube([[-0.54, 0.03, 0.6], [-0.46, 0.03, 0.56], [-0.37, 0.03, 0.53]], [0.008, 0.004], 'c98a4c'), tube([[-0.51, 0.03, 0.5], [-0.46, 0.03, 0.56], [-0.41, 0.03, 0.63]], [0.008, 0.004], 'c98a4c'),
    seed(tints[0], [-0.72, 0.02, 0.76], 10), seed(tints[1], [-0.18, 0.02, 0.38], -14), [[0.1, 0.48, 0, 8], [0.31, 0.46, 1, -12], [0.52, 0.5, 2, 20], [0.12, 0.7, 3, -20], [0.33, 0.69, 2, 6], [0.55, 0.72, 0, 34]].map(([x, z, t, a]) => seed(tints[t], [x, 0, z], a)), seed(tints[3], [0.21, 0.17, 0.57], 16), seed(tints[1], [0.43, 0.17, 0.6], -8),
    grp([cyl([0.028, 0.028, 0.36, 0.006], '2f3138', [0, 0.03, 0], { r: [0, 0, 90], f: 'gloss' }), cyl([0.032, 0.032, 0.14, 0.008], 'e9ebee', [-0.14, 0.032, 0], { r: [0, 0, 90], f: 'gloss' })], [0.84, 0, 0.58], [0, 74, 0]),
  ], { view: [-0.35, 0.4] });
}

// ------------------------------------------------------------------ Change My Mind: a debate card, a teal deck, a heap of round votes
{
  const teal = '14708c', votes = ['5a2f9c', '6fb82c', 'e23a4c', 'f2a42c', '3fb0e0'];
  const vote = (c, x, y, z, tip = 0) => [cyl([0.12, 0.12, 0.026, 0.008], c, [x, y + 0.014, z], { r: [tip, 0, tip * 0.6], f: 'gloss' })];
  /** A card's face: a teal head with a broken edge, five lines to put in order. */
  const topic = [cut([[-0.2, 0.3], [0.2, 0.3], [0.2, 0.17], [0.12, 0.19], [0.06, 0.155], [-0.03, 0.185], [-0.11, 0.15], [-0.2, 0.18]], 0.01, teal, [0, 0, 0], { e: 0.001 }), box([0.24, 0.024, 0.01, 0.004], 'f4f7f8', [0, 0.25, 0.006]), ...votes.flatMap((c, i) => [dot(0.022, c, -0.15, 0.1 - i * 0.085, 0.002, 0.014), box([[0.24, 0.17, 0.22, 0.14, 0.2][i], 0.018, 0.01, 0.004], '6a7078', [-0.1 + [0.24, 0.17, 0.22, 0.14, 0.2][i] / 2, 0.1 - i * 0.085, 0])])];
  const DB = { rim: 'ffffff', back: teal };
  add('cmm200', [
    // The box: teal, a stripe for each colour of vote.
    box([0.92, 0.94, 0.36, 0.012], teal, [-0.12, 0.47, -0.42]), votes.map((c, i) => box([0.9, 0.05, 0.02, 0.006], c, [-0.12, 0.72 - i * 0.1, -0.238], { f: 'gloss' })),
    deck(0.64, 0.46, 0.2, teal, [-0.38, 0, 0.32], -8, 'ffffff'), grp(card('fdfdfb', topic, DB), [-0.46, 0.222, 0.3], [-90, 0, 14]), lean(card('fdfdfb', topic, DB), 0.64, [0.62, 0, -0.18], 14, -16), box([0.3, 0.4, 0.2, 0.01], teal, [0.62, 0.2, -0.42], { r: [0, -16, 0] }),
    // Votes, letters left out.
    [[0.2, 0, 0.24, 0], [0.42, 0, 0.3, 1], [0.64, 0, 0.26, 2], [0.12, 0, 0.5, 3], [0.36, 0, 0.54, 4], [0.6, 0, 0.5, 0], [0.82, 0, 0.44, 1], [0.24, 0, 0.76, 2], [0.5, 0, 0.78, 3], [0.74, 0, 0.7, 4]].map(([x, y, z, c]) => vote(votes[c], x, y, z)), [[0.31, 0.4, 3], [0.53, 0.41, 4], [0.48, 0.64, 1], [0.24, 0.62, 0], [0.7, 0.58, 2]].map(([x, z, c]) => vote(votes[c], x, 0.027, z)), vote(votes[0], 0.42, 0.054, 0.5), vote(votes[2], -0.12, 0, 0.74), vote(votes[3], -0.34, 0, 0.72),
  ], { view: [-0.4, 0.4] });
}

// ------------------------------------------------------------------ Kingyo: a pond of round goldfish cards about a cloth dice bowl
{
  const FISH = [[-0.5, 0.0], [-0.34, 0.16], [-0.05, 0.22], [0.2, 0.08], [0.32, 0.06], [0.56, 0.26], [0.5, 0.04], [0.6, -0.18], [0.32, -0.05], [0.18, -0.09], [-0.06, -0.18], [-0.34, -0.13]];
  const fc = ['e8452c', '3f7fd0', 'f0b42c', '7a4fc0'], water = ['bfe6ee', 'a8dbe8', 'cdeef2'];
  const fish = (c, x, y, z, a, k = 0.13) => cut(scale(FISH, k), 0.022, c, [x, y, z], { r: [-90, 0, a], o: 1, e: 0.008, f: 'gloss' });
  const pond = Array.from({ length: 15 }, (_, i) => { const a = i * 24 + 8, R = 0.86 + (i % 2) * 0.06, x = R * Math.cos(a * RAD), z = R * Math.sin(a * RAD) * 0.86, y = (i % 2) * 0.017 + (i === 14 ? 0.034 : 0); return [cyl([0.215, 0.215, 0.016, 0.003], water[i % 3], [x, y + 0.008, z]), ring([0.206, 0.006], 'f4fbfb', [x, y + 0.015, z], { r: FACE }), fish(fc[i % 4], x - 0.05, y + 0.027, z - 0.06, i * 50, 0.19), fish(fc[(i + 1 + (i % 3)) % 4], x + 0.055, y + 0.027, z + 0.065, i * 50 + 140, 0.17)]; });
  const bowl = (c, x, z, a) => [disc(0.27, 0.016, 'f4fbfb', [x, 0, z]), disc(0.255, 0.012, c, [x, 0.01, z], { f: 'gloss' }), disc(0.215, 0.012, '8fd3e6', [x, 0.016, z], { f: 'gloss' }), ...[0.17, 0.12].map((r) => ring([r, 0.005], 'dff4f8', [x, 0.03, z], { r: FACE })), fish('fdf6ec', x, 0.038, z, a, 0.13)];
  const cube = (c, d, at, a) => die(0.13, 'fdfcf6', [c, d, c, d, d].map((q) => [cut(rr(0.09, 0.09, 0.016), 0.01, q, [0, 0, 0], { e: 0.002 }), dot(0.024, 'fdfcf6', 0, 0, 0.003)]), at, a);
  add('jyd-kgy-001-714', [
    pond,
    // The dice bowl: a square of blue cloth, its corners pinched up round a green floor.
    foldTray([[-0.26, 0.26], [-0.26, -0.26], [0.26, -0.26], [0.26, 0.26]], 0.13, '6fc0d8', '9fd8e6', 16, 0.08), cyl([0.2, 0.2, 0.012, 0.003], '4f9a5c', [0, 0.05, 0]),
    cube(fc[0], fc[1], [-0.1, 0.057, 0.06], 14), cube(fc[2], fc[3], [0.08, 0.057, 0.1], -22), cube(fc[1], fc[2], [-0.07, 0.057, -0.11], 40), cube('f07a2c', fc[0], [0.11, 0.057, -0.08], 8), cube(fc[3], 'f07a2c', [0.0, 0.187, 0.0], 30),
    bowl('e8402f', -1.04, 0.86, 30), bowl('e86aa0', -1.04, -0.86, -40), bowl('3f8fd0', 1.06, -0.84, 120), bowl('f0a82c', 1.06, 0.86, 200),
  ], { view: [-0.35, 0.75] });
}
// ------------------------------------------------------------------ Topic_: cut-corner cards, four slanting bands of things, and fruit
{
  const [blue, orange, green, yellow, pink] = ['2f95dc', 'f59a24', '4fae34', 'f5d42c', 'ee6aa0'], C = 0.06, w = 0.5, h = 0.76;
  const shape = (k) => [[-w / 2 + k, h / 2 - C - k * 0.4], [-w / 2 + C + k * 0.4, h / 2 - k], [w / 2 - C - k * 0.4, h / 2 - k], [w / 2 - k, h / 2 - C - k * 0.4], [w / 2 - k, -h / 2 + C + k * 0.4], [w / 2 - C - k * 0.4, -h / 2 + k], [-w / 2 + C + k * 0.4, -h / 2 + k], [-w / 2 + k, -h / 2 + C + k * 0.4]].reverse();
  const slab = (art) => [cut(shape(0), 0.014, 'fdfdf9', [0, 0, 0], { e: 0.003 }), cut(shape(0.012), 0.008, '232c50', [0, 0, -0.0075], { e: 0.001 }), ...grp(art.flat(9), [0, 0, 0.012])];
  const band = (i, c) => { const y = 0.36 - i * 0.18, a = i % 2 ? 0.014 : -0.014; return cut([[-0.15, y - 0.17 - a], [i === 3 ? 0.19 : 0.238, y - 0.17 + a], [0.238, y + a * 0.4 - (i === 0 ? 0.05 : 0)], [i === 0 ? 0.19 : 0.238, y - a], [-0.15, y + a]], 0.01, c, [0, 0, 0], { e: 0.001 }); };
  const things = {
    guitar: [cut([[-0.1, -0.03], [-0.05, -0.05], [-0.01, -0.03], [0.03, -0.035], [0.04, 0], [0.03, 0.035], [-0.01, 0.03], [-0.05, 0.05], [-0.1, 0.03]], 0.03, 'a8521c', [0, 0, 0], { o: 1, e: 0.008 }), box([0.1, 0.014, 0.024, 0.003], '5f2f14', [0.08, 0, 0.002]), dot(0.012, '3a1c0c', -0.01, 0, 0.016)],
    whale: [cut([[-0.12, 0], [-0.08, 0.04], [0, 0.045], [0.07, 0.015], [0.1, 0.05], [0.13, 0.04], [0.09, 0], [0.03, -0.03], [-0.06, -0.035]], 0.03, 'c25a14', [0, 0, 0], { o: 1, e: 0.008 })],
    car: [cut([[-0.11, -0.03], [0.11, -0.03], [0.11, 0.0], [0.06, 0.01], [0.04, 0.045], [-0.05, 0.045], [-0.07, 0.01], [-0.11, 0.005]], 0.03, '1f6a24', [0, 0, 0], { e: 0.006 }), dot(0.022, '14381a', -0.06, -0.035, 0.008, 0.026), dot(0.022, '14381a', 0.06, -0.035, 0.008, 0.026)],
    tv: [box([0.12, 0.09, 0.03, 0.01], 'b98a10', [0, 0, 0]), box([0.075, 0.062, 0.012, 0.006], 'fdf0a0', [-0.014, 0, 0.016]), dot(0.009, '6a4c08', 0.044, 0.018, 0.016), dot(0.009, '6a4c08', 0.044, -0.012, 0.016)],
    tent: [cut([[-0.09, -0.05], [0.09, -0.05], [0, 0.055]], 0.03, 'c8601a', [0, 0, 0], { e: 0.006 }), cut([[-0.025, -0.05], [0.03, -0.05], [0, 0.02]], 0.012, '6a2c0a', [0, 0, 0.016], { e: 0.002 })],
    vase: [cut([[-0.03, -0.055], [0.03, -0.055], [0.055, 0], [0.025, 0.035], [0.035, 0.055], [-0.035, 0.055], [-0.025, 0.035], [-0.055, 0]], 0.03, 'a81e58', [0, 0, 0], { o: 1, e: 0.009 }), box([0.085, 0.01, 0.034, 0.003], 'f7b0cc', [0, 0.005, 0.001])],
    twig: [leaf(0.1, 0.05, '1f6a24', [-0.02, -0.045, 0.004], 30), leaf(0.1, 0.05, '2a7a2c', [-0.01, -0.04, 0.006], -30), leaf(0.08, 0.04, '1f6a24', [0.02, -0.05, 0.004], -78)],
    rings: [ring([0.032, 0.008], '9a5a0c', [-0.022, 0, 0.004], { f: 'metal' }), ring([0.032, 0.008], '9a5a0c', [0.022, 0.006, 0.008], { f: 'metal' })],
    moon: [cut([...Array.from({ length: 9 }, (_, i) => { const t = (60 + i * 30) * RAD; return [0.055 * Math.cos(t), 0.055 * Math.sin(t)]; }), ...Array.from({ length: 7 }, (_, i) => { const t = (280 - i * 33) * RAD; return [0.02 + 0.045 * Math.cos(t), 0.045 * Math.sin(t)]; })].map((p) => p.map((v) => +v.toFixed(3))), 0.024, 'e4f3fd', [0, 0, 0], { e: 0.004 })],
  };
  const topics = (list) => slab(list.map(([c, name], i) => [band(i, c), dot(0.028, ['e8303c', yellow, blue, pink][i], -0.2, 0.27 - i * 0.18, 0, 0.02, 'gloss'), grp(things[name], [0.045, 0.275 - i * 0.18, 0.012])]));
  const base = (c) => cut([[-0.236, -0.31], [-0.19, -0.366], [0.19, -0.366], [0.236, -0.31], [0.236, -0.13], [0.1, -0.17], [0, -0.14], [-0.12, -0.19], [-0.236, -0.15]], 0.01, c, [0, 0, 0], { e: 0.001 });
  const kiwi = slab([base('4fae34'), dot(0.17, '8a6a34', 0.02, -0.02, 0.0, 0.03), dot(0.155, '8fd034', 0.02, -0.02, 0.014, 0.02), dot(0.06, 'f3f7cf', 0.02, -0.02, 0.022, 0.012), many(12, (i) => box([0.026, 0.012, 0.012, 0.005], '1f2414', [0.02 + 0.09 * Math.cos(i * 30 * RAD), -0.02 + 0.09 * Math.sin(i * 30 * RAD), 0.024], { r: [0, 0, i * 30] }))]);
  const berry = slab([base('ee6aa0'), [[0, 0.1], [-0.07, 0.07], [0.07, 0.07], [-0.1, 0.0], [0, 0.02], [0.1, 0.0], [-0.06, -0.06], [0.05, -0.06], [0, -0.13]].map(([x, y]) => blob([0.058, 0.055, 0.045], (x * 100) % 2 ? 'dc2a68' : 'c81e5a', [x, y - 0.02, 0.014], { f: 'gloss' })), cut(star(0.1, 0.035, 5), 0.02, '4f9a34', [0, 0.14, 0.03], { e: 0.005 })]);
  const blueb = slab([base('2f95dc'), berries(0.13, '2f6fc8', [[0.03, -0.03]]), berries(0.075, '3f84dc', [[-0.12, 0.06, 0.0]]), leaf(0.16, 0.09, '5fb034', [0.04, 0.08, 0.004], -30)]);
  add('lumsdo08', [
    lean(topics([[blue, 'moon'], [orange, 'whale'], [green, 'car'], [yellow, 'tv']]), h, [-0.62, 0, 0.0], 14, 12), lean(topics([[orange, 'tent'], [pink, 'vase'], [green, 'twig'], [yellow, 'guitar']]), h, [0, 0, -0.03], 14), lean(topics([[pink, 'vase'], [blue, 'moon'], [orange, 'rings'], [green, 'car']]), h, [0.62, 0, 0.0], 14, -12),
    box([1.4, 0.5, 0.36, 0.012], '26315a', [0, 0.25, -0.38]), box([1.41, 0.02, 0.37, 0.004], 'f5a81c', [0, 0.05, -0.38]),
    lay(kiwi, [-0.6, 0.008, 0.62], 12), lay(berry, [0, 0.008, 0.62], -3), lay(blueb, [0.6, 0.008, 0.6], -12),
  ], { view: [-0.35, 0.42] });
}

// ------------------------------------------------------------------ Ta-Da!: dice shaken from cups, spells to fill with their signs
{
  const cream = 'fbf3dc', ink = '26283a', cups = ['d8322c', '2f8fd0', '3fa84c'], SPELL = { rim: cream, back: 'd8322c' };
  const crescent = [...Array.from({ length: 9 }, (_, i) => { const t = (60 + i * 30) * RAD; return [0.45 * Math.cos(t), 0.45 * Math.sin(t)]; }), ...Array.from({ length: 7 }, (_, i) => { const t = (285 - i * 35) * RAD; return [0.14 + 0.37 * Math.cos(t), 0.37 * Math.sin(t)]; })];
  const hat = [[-0.5, -0.4], [0.5, -0.4], [0.5, -0.3], [0.26, -0.28], [0.06, 0.2], [0.16, 0.42], [-0.04, 0.38], [-0.26, -0.28], [-0.5, -0.3]], bolt = [[0.1, 0.5], [-0.3, -0.05], [-0.02, -0.05], [-0.15, -0.5], [0.3, 0.08], [0.03, 0.08]], drop = [[0, 0.5], [0.3, 0.02], [0.26, -0.32], [0, -0.46], [-0.26, -0.32], [-0.3, 0.02]];
  const SIGN = [[star(0.5, 0.21), 'f2a01c'], [crescent, '2f8fd0'], [hat, '2b2d48'], [bolt, 'd8322c'], [drop, '3fa84c']];
  const sign = (n, k, x = 0, y = 0, z = 0) => cut(scale(SIGN[n][0], k), 0.012, SIGN[n][1], [x, y, z], { e: 0.002, f: 'gloss', ...(n === 4 ? { o: 1 } : {}) });
  const cube = (n, at, a) => die(0.15, 'fdf8ea', [0, 1, 2, 3, 4].map((q) => [sign((q + n) % 5, 0.11)]), at, a);
  const cup = (c, at, r) => grp([turn([[0, 0], [0.15, 0, 0.012], [0.165, 0.04, 0.01], [0.2, 0.42, 0.012], [0.185, 0.42, 0.006], [0.15, 0.05], [0, 0.05]], c, [0, 0, 0], { f: 'satin' }), ring([0.193, 0.012], 'f2c03c', [0, 0.415, 0], { r: FACE, f: 'gloss' }), ...many(5, (i) => grp([cut(i % 2 ? scale(crescent, 0.11) : star(0.055, 0.024), 0.02, 'f7d86a', [0, 0.21, 0.183], { r: [5, 0, 0], e: 0.004, f: 'gloss' })], [0, 0, 0], [0, i * 72, 0]))], at, r);
  const spell = (c, pic, need) => card(c, [cut(rr(0.36, 0.34, 0.03), 0.008, cream, [0, 0.1, 0], { e: 0.001 }), ...pic, ...need.map((n, i) => plate(0.1, 0.1, 0.01, cream, [(i - (need.length - 1) / 2) * 0.115, -0.2, 0], { k: 0.015 })), ...need.map((n, i) => sign(n, 0.075, (i - (need.length - 1) / 2) * 0.115, -0.2, 0.01))], SPELL);
  const rabbit = [cut(scale(hat, 0.01), 0.001, ink, [0, 0.1, 0], { e: 0.0004 }), box([0.13, 0.11, 0.03, 0.006], ink, [0, 0.02, 0.012]), box([0.2, 0.018, 0.036, 0.006], ink, [0, 0.076, 0.012]), blob([0.045, 0.045, 0.02], 'f4f1ec', [0, 0.115, 0.012]), leaf(0.09, 0.03, 'f4f1ec', [-0.015, 0.145, 0.01], 12), leaf(0.09, 0.03, 'f4f1ec', [0.015, 0.145, 0.01], -12)].slice(1);
  const burst = [cut(star(0.14, 0.06, 8), 0.02, 'f2882c', [0, 0.1, 0.006], { e: 0.004 }), cut(star(0.085, 0.04, 8), 0.02, 'f7d23c', [0, 0.1, 0.018], { e: 0.004 })];
  const wand = [tube([[-0.1, 0.01, 0.012], [0.07, 0.15, 0.012]], [0.012, 0.009], ink), tube([[0.05, 0.133, 0.012], [0.085, 0.163, 0.012]], [0.013, 0.012], 'f7f4ea'), cut(star(0.045, 0.02), 0.014, 'f2a01c', [0.12, 0.2, 0.01], { e: 0.003 }), cut(star(0.03, 0.013), 0.014, '2f8fd0', [0.03, 0.22, 0.01], { e: 0.003 })];
  add('cmntad001', [
    tray(1.3, 0.62, 0.36, 'd8322c', 'f2c03c', [0, 0, -0.5]), deck(0.44, 0.5, 0.2, 'd8322c', [-0.36, 0.045, -0.5], 0, cream), deck(0.44, 0.5, 0.12, '2f8fd0', [0.12, 0.045, -0.5], 0, cream),
    lean(spell('8a4fd0', rabbit, [2, 0, 1]), 0.64, [-0.56, 0, -0.04], 14, 10), lean(spell('2f8fd0', burst, [3, 3, 0]), 0.64, [0, 0, -0.07], 14), lean(spell('3fa84c', wand, [0, 4, 1]), 0.64, [0.56, 0, -0.04], 14, -10),
    // Cups: one tipped over, its dice running out; two upright.
    cup(cups[0], [-0.72, 0.2, 0.56], [0, 20, -87]), cup(cups[1], [0.86, 0, 0.34], [0, 0, 0]), cup(cups[2], [0.62, 0.0, 0.7], [0, 30, 0]),
    [[-0.12, 0.38, 14, 0], [0.08, 0.5, -20, 1], [-0.1, 0.66, 40, 2], [0.16, 0.76, 8, 3], [0.24, 0.34, 32, 4], [0.32, 0.56, -8, 2]].map(([x, z, a, n]) => cube(n, [x, 0, z], a)), cube(1, [0.0, 0.15, 0.55], 26),
  ], { view: [-0.35, 0.38] });
}

// ------------------------------------------------------------------ Intarsia: wooden ornaments fitted together on a parquet floor
{
  /** Eight soft lobes, the outline every ornament shares: each ring's hole is the next one's edge. */
  const lobes = (r, deep = 0.1, a = 0) => Array.from({ length: 32 }, (_, i) => { const t = (i * 11.25 + a) * RAD, k = r * (1 + deep * Math.cos((i * 11.25) * 8 * RAD)); return [+(k * Math.cos(t)).toFixed(4), +(k * Math.sin(t)).toFixed(4)]; });
  const C = { o: 'e8784a', y: 'efc25a', v: '9a86cc', b: '7a4a30', g: '2f7a64', light: 'f0b48a' };
  const flat = (c, x, z) => [cut(lobes(0.142), 0.01, C[c], [x, 0.039, z], { r: FLAT, e: 0.002, f: 'matte' }), cut(lobes(0.09), 0.01, 'b9805a', [x, 0.044, z], { r: FLAT, e: 0.002, f: 'matte' }), cut(lobes(0.045), 0.01, 'f6dcb0', [x, 0.049, z], { r: FLAT, e: 0.002, f: 'matte' })];
  const big = (c, x, y, z) => cut(lobes(0.14), 0.07, C[c], [x, y + 0.035, z], { r: FLAT, e: 0.006, h: [lobes(0.094)] }), middle = (x, y, z) => cut(lobes(0.09), 0.07, C.b, [x, y + 0.035, z], { r: FLAT, e: 0.006, h: [lobes(0.052)] }), heart = (x, y, z) => cut(lobes(0.048), 0.07, C.light, [x, y + 0.035, z], { r: FLAT, e: 0.006 });
  const cross = (x, y, z, a = 0) => cut([0, 90, 180, 270].flatMap((t) => [[0.034, -45], [0.095, -12], [0.095, 12]].map(([r, d]) => [+(r * Math.cos((t + d) * RAD)).toFixed(4), +(r * Math.sin((t + d) * RAD)).toFixed(4)])), 0.07, '5a3524', [x, y + 0.035, z], { r: [-90, 0, a], e: 0.005 });
  const P = 0.32, grid = ['oyvb', 'vboy', 'ygbo', 'bovy'], done = { '0,0': 3, '1,0': 3, '1,1': 2, '2,1': 3, '2,2': 1, '0,1': 3, '3,2': 2 }, at = (i) => (i - 1.5) * P;
  add('peg57821', [
    // The floor: a green border of leaves round sixteen ornaments.
    box([1.6, 0.03, 1.6, 0.01], '2f7a4c', [0, 0.015, 0]), [45, 135, 225, 315].map((a) => cut(oval(0.12, 0.05, 8), 0.014, '7fb84c', [1.0 * Math.cos(a * RAD), 0.032, 1.0 * Math.sin(a * RAD)], { r: [-90, 0, a + 90], o: 1, e: 0.003 })), many(4, (k) => many(5, (i) => box([0.06, 0.01, 0.06, 0.002], i % 2 ? 'e8784a' : 'c98a4c', [(k % 2 ? 0.745 * (k - 2) : (i - 2) * 0.26), 0.031, (k % 2 ? (i - 2) * 0.26 : 0.745 * (k - 1))], { r: [0, 45, 0] }))), box([1.36, 0.012, 1.36, 0.003], 'a86f48', [0, 0.032, 0], { f: 'matte' }),
    grid.flatMap((row, j) => [...row].map((c, i) => { const n = done[`${i},${j}`] ?? 0, x = at(i), z = at(j); return n ? [n < 3 ? flat(c, x, z) : [], big(c, x, 0.037, z), n > 1 ? middle(x, 0.037, z) : [], n > 2 ? heart(x, 0.037, z) : []] : flat(c, x, z); })),
    [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => cross(at(i) + P / 2, 0.038, at(j) + P / 2)),
    // The scoring wheel, and the pieces waiting.
    grp([disc(0.36, 0.026, '8a5a34', [0, 0, 0]), disc(0.335, 0.01, 'f0c878', [0, 0.02, 0]), many(12, (i) => { const a = i * 30; return box([0.05, 0.01, 0.06, 0.003], [C.o, C.g, C.v][i % 3], [0.29 * Math.cos(a * RAD), 0.032, 0.29 * Math.sin(a * RAD)], { r: [0, -a, 0] }); }), cut(lobes(0.22), 0.01, C.b, [0, 0.034, 0], { r: FLAT, e: 0.002 }), cut(lobes(0.15), 0.01, C.y, [0, 0.039, 0], { r: FLAT, e: 0.002 }), cut(lobes(0.08), 0.01, C.o, [0, 0.044, 0], { r: FLAT, e: 0.002 })], [1.22, 0, -0.42]),
    [['v', 1.0, 0.12], ['g', 1.36, 0.14], ['y', 1.02, 0.48], ['o', 1.38, 0.5]].map(([c, x, z]) => [big(c, x, 0, z), big(c, x, 0.071, z)]), middle(1.2, 0, 0.3), middle(1.2, 0, 0.66), middle(1.2, 0.071, 0.66), heart(1.04, 0, 0.76), heart(1.16, 0, 0.84), cross(1.38, 0, 0.8, 20), many(5, (i) => box([0.06, 0.06, 0.06, 0.006], 'f4f2ec', [-0.98 + (i % 2) * 0.1, 0.03, -0.5 + i * 0.13], { r: [0, i * 25, 0] })),
    // Tile cards in the five colours along the front.
    ['o', 'y', 'g', 'v', 'b'].map((c, i) => lay(card(C[c], [cut(lobes(0.09), 0.01, 'f6dcb0', [0, 0, 0], { e: 0.002 }), cut(lobes(0.05), 0.01, i === 4 ? C.o : C.b, [0, 0, 0.005], { e: 0.002 })], { w: 0.26, h: 0.34, back: '7a4a30' }), [-0.64 + i * 0.32, 0.007, 1.02], 0)),
  ], { view: [-0.4, 0.72] });
}

// ------------------------------------------------------------------ Ganesha: gems on a hexagon altar and a great round mandala, elephants for players
{
  const gem = ['d8202c', '2f62d8', '1f9a4c', 'f2c01c', '8a2fc0'];
  const stone = (c, x, y, z, a = 0, k = 0.06) => [octa(c, k * 1.15, [x, y, z], a)];
  const ELE = [[-0.5, 0], [-0.3, 0], [-0.26, 0.22], [0.0, 0.22], [0.04, 0], [0.22, 0], [0.24, 0.26], [0.34, 0.22], [0.42, 0.04], [0.54, 0.02], [0.52, 0.12], [0.5, 0.36], [0.46, 0.56], [0.3, 0.72], [0.08, 0.68], [-0.2, 0.64], [-0.42, 0.54], [-0.52, 0.3]];
  const ele = (c, at, yaw) => grp([cut(scale(ELE, 0.22), 0.075, c, [0, 0, 0], { o: 1, e: 0.014, f: 'gloss' }), dot(0.036, c, 0.045, 0.1, 0.038, 0.014)], at, [0, yaw, 0]);
  const leafRing = (n, r, l, w, c, y, a0 = 0) => many(n, (i) => cut([[0, 0], [w / 2, l * 0.45], [0, l], [-w / 2, l * 0.45]], 0.01, c, [r * Math.sin((a0 + (i * 360) / n) * RAD), y, -r * Math.cos((a0 + (i * 360) / n) * RAD)], { r: [-90, 0, -(a0 + (i * 360) / n)], o: 1, e: 0.002 }));
  const M0 = [0.32, 0.05];
  add('cga01001', [
    // The mandala inside the scoring ring.
    grp([cyl([0.92, 0.92, 0.024, 0.006], '1f5f7c', [0, 0.012, 0]), cyl([0.77, 0.77, 0.012, 0.003], '24285a', [0, 0.027, 0]), leafRing(12, 0.5, 0.25, 0.2, 'b9c2ea', 0.036, 15), cyl([0.56, 0.56, 0.012, 0.003], '3a3f86', [0, 0.041, 0]), leafRing(12, 0.32, 0.22, 0.15, 'dfe4f8', 0.05), cyl([0.34, 0.34, 0.012, 0.003], '24285a', [0, 0.055, 0]), leafRing(8, 0.06, 0.26, 0.15, 'c9b8ec', 0.064), cyl([0.09, 0.09, 0.014, 0.003], 'f2c86a', [0, 0.069, 0]), many(12, (i) => { const a = (i * 30 + 15) * RAD; return disc(0.034, 0.012, gem[i % 5], [0.47 * Math.sin(a), 0.046, -0.47 * Math.cos(a)]); }), many(12, (i) => { const a = i * 30 * RAD; return disc(0.036, 0.012, gem[(i * 2 + 1) % 5], [0.66 * Math.sin(a), 0.032, -0.66 * Math.cos(a)]); }), [[0, 0.47, 15], [1, 0.47, 75], [3, 0.47, 165], [2, 0.66, 210], [4, 0.66, 300], [0, 0.66, 30]].map(([c, r, a]) => stone(gem[c], r * Math.sin(a * RAD), 0.058, -r * Math.cos(a * RAD), a)), ele('d8302c', [0.7, 0.024, 0.48], 40), ele('2f74cc', [0.4, 0.024, 0.74], 20), ele('f08a24', [-0.1, 0.024, 0.84], -10), ele('2f9a4c', [-0.8, 0.024, 0.24], -60)], [M0[0], 0, M0[1]]),
    // The altar: hexagons, a gem to each.
    grp([cut(ngon(6, 0.52, 0), 0.026, '7a1f3c', [0, 0.013, 0], { r: FLAT, e: 0.006 }), cut(ngon(6, 0.48, 0), 0.01, 'f0b84c', [0, 0.026, 0], { r: FLAT, e: 0.002 }), ...[[0, 0], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]].flatMap(([q, r], i) => { const x = 0.15 * Math.sqrt(3) * (q + r / 2) * 0.98, z = 0.15 * 1.5 * r * 0.98; return [cut(ngon(6, 0.14, 30), 0.012, ['3fb0a8', 'e8705c', 'fbead0'][i % 3], [x, 0.032, z], { r: FLAT, e: 0.003 }), ...stone(gem[(i * 3) % 5], x, 0.038, z, i * 20, 0.066)]; })], [-1.12, 0, -0.32]),
    // Destiny tile with its treasury, and the navy bag of gems.
    grp([plate(0.5, 0.34, 0.024, 'f7e3bc', [0, 0.012, 0], { r: FLAT }), plate(0.46, 0.05, 0.01, 'e0762c', [0, 0.026, -0.12], { r: FLAT, k: 0.01 }), stone(gem[1], -0.14, 0.024, 0.03, 10), stone(gem[1], 0.0, 0.024, 0.05, 40), stone(gem[3], 0.14, 0.024, 0.02, 70)], [-1.06, 0, 0.46], [0, 12, 0]),
    grp([blob([0.27, 0.15, 0.22, 2.4, 0.62, 0.62], '34457f', [0, 0.15, 0], { f: 'cloth' }), turn([[0, 0], [0.1, 0], [0.09, 0.05, 0.02], [0.17, 0.12, 0.01], [0.13, 0.12, 0.004], [0, 0.07]], '3a4c8a', [0, 0.27, 0], { f: 'cloth' }), ring([0.1, 0.016], 'f0b84c', [0, 0.315, 0], { r: FACE }), tube([[0.1, 0.315, 0.03], [0.19, 0.22, 0.14], [0.22, 0.02, 0.26], [0.3, 0.012, 0.3]], [0.011, 0.011], 'f0b84c')], [-0.72, 0, -0.84]), [[-0.42, -0.86, 0], [-0.36, -0.72, 2], [-0.98, -0.88, 4], [-0.5, 0.62, 3], [-0.56, 0.76, 0], [-0.42, 0.8, 1]].map(([x, z, c], i) => stone(gem[c], x, 0, z, i * 33)),
  ], { view: [-0.35, 0.68] });
}

// ------------------------------------------------------------------ The Druids of Edora: round clearings in a night forest, dice, standing stones, dolmens
{
  const stoneC = 'd8c6a4', path = 'd9b06a', tints = ['7fb0b0', 'f0c44c', 'c8483c', '7a5a9c'], G2 = '1f6a4c';
  const spots = [[-0.86, -0.42], [-0.06, -0.52], [0.76, -0.4], [-0.44, 0.22], [0.36, 0.22], [1.08, 0.3], [-1.12, 0.3]];
  const roads = [[0, 1], [1, 2], [0, 3], [1, 3], [1, 4], [2, 4], [3, 4], [4, 5], [2, 5], [0, 6], [6, 3]];
  const menhir = (x, y, z, a = 0, k = 1) => cut([[-0.045, 0], [0.045, 0], [0.034, 0.2], [0.008, 0.26], [-0.024, 0.23]].map(([p, q]) => [p * k, q * k]), 0.06 * k, stoneC, [x, y, z], { r: [0, a, 0], e: 0.014, f: 'matte' });
  const dolmen = (c, x, z, a) => grp([box([0.05, 0.11, 0.08, 0.014], c, [-0.075, 0.055, 0], { f: 'satin' }), box([0.05, 0.11, 0.08, 0.014], c, [0.075, 0.055, 0], { f: 'satin' }), box([0.27, 0.045, 0.1, 0.016], c, [0, 0.13, 0], { f: 'satin' })], [x, 0.082, z], [0, a, 0]);
  const firs = [[-0.46, -0.24], [0.36, -0.14], [-1.3, -0.12], [-0.8, 0.1], [0.72, 0.06], [1.24, -0.16], [0.0, 0.52], [-0.1, -0.1], [0.72, 0.56], [-0.8, 0.56], [-0.46, -0.66], [0.36, -0.68]];
  add('rvn24686', [
    box([2.8, 0.05, 1.6, 0.012], '23403a', [0, 0.025, 0]), box([2.72, 0.012, 1.52, 0.004], '16302c', [0, 0.05, 0], { f: 'matte' }),
    roads.map(([a, b]) => { const [p, q] = [spots[a], spots[b]], l = Math.hypot(q[0] - p[0], q[1] - p[1]); return box([l, 0.014, 0.06, 0.004], path, [(p[0] + q[0]) / 2, 0.06, (p[1] + q[1]) / 2], { r: [0, -Math.atan2(q[1] - p[1], q[0] - p[0]) / RAD, 0], f: 'matte' }); }),
    spots.map(([x, z]) => [cyl([0.27, 0.27, 0.02, 0.005], '9fb26a', [x, 0.066, z], { f: 'matte' }), cyl([0.235, 0.235, 0.012, 0.003], G2, [x, 0.076, z], { f: 'matte' })]),
    // Treetops, printed flat between the clearings.
    firs.map(([x, z], i) => [[0, 0, 0.085], [0.07, 0.04, 0.06], [-0.05, 0.06, 0.055]].map(([a, b, r], k) => cut(star(r, r * 0.8, 9), 0.012, ['2f7f58', '256a5c', '3a8f4c'][(i + k) % 3], [x + a, 0.058 + k * 0.004, z + b], { r: FLAT, e: 0.002, f: 'matte' }))),
    // One die in each colour placed in the clearings; stones raised, dolmens built.
    ...[[0, -0.09, 0.02, 0, 2], [0, 0.1, 0.05, 1, 5], [2, -0.06, 0.04, 2, 4], [2, 0.12, -0.05, 3, 3], [3, 0.02, 0.05, 1, 6], [4, -0.08, 0.06, 2, 1], [5, 0.0, 0.04, 0, 5], [6, 0.02, 0.06, 3, 2]].map(([s0, a, b, c, n], i) => d6(0.15, tints[c], '20222a', [n, (n % 6) + 1, 7 - n, 3, 5], [spots[s0][0] + a, 0.082, spots[s0][1] + b], i * 31 - 20)),
    menhir(-0.86, 0.082, -0.6, 14), menhir(0.66, 0.082, -0.58, -20), menhir(0.52, 0.082, 0.12, 30), menhir(-0.28, 0.082, 0.1, -12), menhir(-1.28, 0.082, 0.24, 8), menhir(0.5, 0.082, 0.36, 0, 0.8), dolmen('d8702c', -0.06, -0.5, 12), dolmen('c8483c', 1.08, 0.12, -8),
    // A golden player board with its row of stones, and dice in hand.
    box([1.5, 0.03, 0.46, 0.012], 'e0a83c', [-0.36, 0.015, 1.12], { f: 'satin' }), box([1.42, 0.01, 0.38, 0.003], 'f0c25c', [-0.36, 0.031, 1.12], { f: 'matte' }), many(6, (i) => plate(0.09, 0.16, 0.01, G2, [-0.98 + i * 0.14, 0.038, 1.06], { r: FLAT })), many(4, (i) => menhir(-0.98 + i * 0.14, 0.042, 1.02, i * 9, 0.8)), cyl([0.15, 0.15, 0.012, 0.003], '8a5a2c', [0.14, 0.038, 1.12], { f: 'matte' }), many(4, (i) => { const a = (45 + i * 90) * RAD; return box([0.085, 0.014, 0.085, 0.003], ['c8483c', '7a5a9c', 'f0c44c', '7fb0b0'][i], [0.14 + 0.07 * Math.cos(a), 0.048, 1.12 + 0.07 * Math.sin(a)]); }),
    d6(0.15, tints[1], '20222a', [4, 5, 3, 2, 6], [0.62, 0, 1.06], 18), d6(0.15, tints[1], '20222a', [1, 3, 6, 2, 4], [0.84, 0, 1.16], -24), d6(0.15, tints[1], '20222a', [5, 6, 1, 4, 3], [1.06, 0, 1.04], 40),
  ], { view: [-0.45, 0.55] });
}

// ------------------------------------------------------------------ Sweet Mess: ingredients in bowls, thick chips, and the cakes they make
{
  const ING = ['5a321e', 'e23a4c', 'f0a83c', 'fbf4e2', '8f5fd0', '5fae4a', 'f29ac0'];
  const chip = (c, x, y, z) => [cyl([0.1, 0.1, 0.035, 0.008], c, [x, y + 0.018, z], { f: 'gloss' }), cyl([0.066, 0.066, 0.01, 0.002], c === 'fbf4e2' ? 'e6d3a8' : 'fdf6e8', [x, y + 0.036, z])];
  const heap = (c, x, z, n) => many(n, (i) => cyl([0.1, 0.1, 0.034, 0.008], i % 2 ? c : c === 'fbf4e2' ? 'e6d3a8' : c, [x + (i % 2) * 0.006, i * 0.034 + 0.017, z], { f: 'gloss' })).concat([cyl([0.066, 0.066, 0.01, 0.002], c === 'fbf4e2' ? 'e6d3a8' : 'fdf6e8', [x, n * 0.034 + 0.002, z])]);
  /** A round bowl tile, flat, with the chips that wait on it. */
  const bowl = (rim, x, z, cs) => grp([disc(0.27, 0.022, rim, [0, 0, 0]), disc(0.225, 0.01, 'fffaf0', [0, 0.018, 0]), disc(0.2, 0.01, 'e9dcc4', [0, 0.022, 0]), ...cs.flatMap((c, i) => chip(ING[c], [-0.09, 0.09, 0][i], 0.032, [-0.05, -0.05, 0.1][i]))], [x, 0, z]);
  const flatCake = [cut(rr(0.26, 0.022, 0.008), 0.03, 'fdf6ee', [0, -0.1, 0], { e: 0.006 }), box([0.2, 0.06, 0.05, 0.012], 'c98a4c', [0, -0.06, 0.005]), box([0.21, 0.024, 0.056, 0.01], 'fbf0dc', [0, -0.02, 0.005]), box([0.2, 0.055, 0.05, 0.012], 'c98a4c', [0, 0.018, 0.005]), cut([[-0.105, 0.03], [-0.08, -0.02], [-0.05, 0.01], [-0.01, -0.03], [0.03, 0.01], [0.07, -0.02], [0.105, 0.03], [0.1, 0.06], [-0.1, 0.06]], 0.064, '5a321e', [0, 0.025, 0.005], { e: 0.01, f: 'gloss' }), blob([0.028, 0.028, 0.028], 'e23a4c', [0, 0.108, 0.02], { f: 'gloss' })];
  const donut = [ring([0.075, 0.042], 'd99a54', [0, 0, 0.02]), ring([0.075, 0.038], 'f07aa8', [0, 0, 0.032], { f: 'gloss' }), ...many(6, (i) => box([0.026, 0.009, 0.009, 0.003], ING[(i * 2) % 7], [0.075 * Math.cos(i * 60 * RAD), 0.075 * Math.sin(i * 60 * RAD), 0.071], { r: [0, 0, i * 47] }))];
  const cup = [cut([[-0.07, -0.1], [0.07, -0.1], [0.1, 0.02], [-0.1, 0.02]], 0.06, '27a6a0', [0, 0, 0.022], { e: 0.012 }), cut([[-0.12, 0.02], [0.12, 0.02], [0.1, 0.08], [0.05, 0.12], [0.0, 0.17], [-0.05, 0.12], [-0.1, 0.08]], 0.08, 'fbf0f4', [0, 0, 0.028], { o: 1, e: 0.03 }), blob([0.028, 0.028, 0.028], 'e23a4c', [0, 0.17, 0.04], { f: 'gloss' })];
  const RECIPE = { rim: 'fffaf0', back: 'e85a8a', w: 0.4, h: 0.56 }, recipe = (c, art, need) => card(c, [...grp(art, [0, 0.07, 0]), box([0.34, 0.1, 0.008, 0.003], 'fffaf0', [0, -0.18, 0]), ...need.map((n, i) => dot(0.034, ING[n], (i - 1) * 0.1, -0.18, 0.004, 0.014, 'gloss'))], RECIPE);
  add('lkyfgcsm100-dlx', [
    box([2.5, 0.04, 1.5, 0.014], '2a9a94', [0, 0.02, 0]), box([2.42, 0.012, 1.42, 0.004], 'e6b878', [0, 0.042, 0], { f: 'matte' }), ...[-0.35, 0, 0.35].map((z) => box([2.4, 0.006, 0.01, 0.002], 'b98548', [0, 0.05, z])),
    grp([bowl('27a6a0', -0.88, 0.36, [0, 1, 3]), bowl('f0a83c', -0.3, 0.4, [2, 6, 4]), bowl('e85a8a', 0.28, 0.4, [5, 3, 0])], [0, 0.048, 0]),
    // The chip tray: seven heaps.
    grp([box([1.32, 0.05, 0.3, 0.014], 'fdf6ee', [0, 0.025, 0], { f: 'gloss' }), box([1.32, 0.1, 0.03, 0.01], 'fdf6ee', [0, 0.05, -0.135], { f: 'gloss' }), ...many(6, (i) => grp(heap(ING[i], 0, 0, 3 + ((i * 2) % 3)), [-0.52 + i * 0.208, 0.05, 0.01]))], [0.48, 0.048, -0.5]),
    lay(recipe('8fd0e6', donut, [2, 6, 3]), [0.9, 0.056, 0.28], -8), lay(recipe('f7d27a', cup, [1, 3, 0]), [-0.42, 0.056, -0.38], 4), lay(recipe('c9e6b0', flatCake, [0, 3, 1]), [-0.92, 0.056, -0.36], -5), [[1.0, 0.86], [0.8, 0.9], [0.9, 1.02]].map(([x, z]) => [disc(0.075, 0.03, 'f2b83c', [x, 0, z], { f: 'gloss' }), disc(0.052, 0.008, 'ffd870', [x, 0.027, z], { f: 'gloss' })]),
  ], { view: [-0.4, 0.5] });
}

// ------------------------------------------------------------------ Dice vault: two oak halves on magnets, foam inside, a pencil slot and a round place for a figure
{
  const oak = 'c0935c', grain = '9a6f3e', foam = '2c3546', w = 1.92, d = 0.94, h = 0.2;
  const arc = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => { const a = (from + ((to - from) * i) / n) * RAD; return [+(0.265 * Math.cos(a)).toFixed(4), +(0.265 * Math.sin(a) - 0.1).toFixed(4)]; });
  const left = [...rounded([[-0.88, 0.2, 0.05], [-0.88, -0.4, 0.05], [-0.13, -0.4, 0.02]]).filter((_, i) => i % 2 === 0), ...arc(-107, -253, 14), [-0.13, 0.2]], right = left.map(([x, y]) => [-x, y]).reverse();
  const slot = [...rounded([[-0.88, 0.39, 0.04], [-0.88, 0.285, 0.04]]).filter((_, i) => i % 2 === 0), [-0.16, 0.285], [-0.05, 0.235], [0.05, 0.235], [0.16, 0.285], ...rounded([[0.88, 0.285, 0.04], [0.88, 0.39, 0.04]]).filter((_, i) => i % 2 === 0)];
  const half = (holes, z, j) => grp([
    cut(rr(w, d, 0.05), 0.04, oak, [0, 0, 0.024], { e: 0.01 }), cut(rr(w, d, 0.05), h - 0.034, oak, [0, 0, 0.034 + (h - 0.034) / 2], { e: 0.008, h: holes }), box([w - 0.1, d - 0.1, 0.03, 0.004], foam, [0, 0, 0.056], { f: 'cloth' }),
    ...[-1, 1].flatMap((x) => [-1, 1].map((y) => cyl([0.017, 0.017, 0.014, 0.003], 'e4e7ec', [x * (w / 2 - 0.043), y * (d / 2 - 0.036), h - 0.002], { r: FACE, f: 'metal' }))),
    // Long grain on the sides, a fine cut line round the outside.
    ...[[0.05, 1.3, -0.2], [0.09, 0.9, 0.4], [0.13, 1.5, 0.1], [0.165, 0.7, -0.5]].flatMap(([y, l, x]) => [-1, 1].map((s) => box([l, 0.008, 0.005, 0.002], grain, [x, s * (d / 2 + 0.001), y]))), ...[0.07, 0.14].flatMap((y) => [-1, 1].map((s) => box([0.008, 0.6, 0.008, 0.002], grain, [s * (w / 2 + 0.001), 0.04, y], { r: [0, 90, 0] }))),
    ...[-1, 1].flatMap((s) => [box([w - 0.16, 0.012, 0.01, 0.002], '8a5f34', [0, s * (d / 2 - 0.07), 0.004]), box([0.012, d - 0.152, 0.01, 0.002], '8a5f34', [s * (w / 2 - 0.08), 0, 0.004])]),
  ], [0, 0, z], [-90, 0, 0], 1, j);
  const open = rounded([[-0.88, -0.4, 0.06], [0.88, -0.4, 0.06], [0.88, 0.4, 0.06], [-0.88, 0.4, 0.06]]).filter((_, i) => i % 2 === 0);
  add('sdz2100-01', [half([slot, left, right, ngon(32, 0.195).map(([x, y]) => [x, y - 0.1])], 0.48), half([open], -0.48, 0)], { joints: [{ label: 'Close the vault', at: [0, h + 0.002, 0], axis: [1, 0, 0], by: 180 }], view: [-0.4, 0.75] });
}

// ------------------------------------------------------------------ Everstone: caravans on a valley board, influence tracks, a market of old relics
{
  const wood = '5a3c2a', col = ['f0922c', '2fa0b4', 'c23a8a', '2f3138'];
  /** A covered wagon on two big wheels, sawn from thick board. */
  const wagon = (c, x, z, a) => grp([cut([[-0.13, 0.05], [0.13, 0.05], [0.13, 0.13], [0.115, 0.15], [0.15, 0.17], [0.13, 0.22], [0.07, 0.25], [-0.02, 0.255], [-0.02, 0.29], [-0.06, 0.29], [-0.06, 0.25], [-0.13, 0.22], [-0.15, 0.17], [-0.115, 0.15], [-0.13, 0.13]], 0.07, c, [0, 0, 0], { e: 0.007 }), ...[-0.085, 0.085].flatMap((q) => [cyl([0.055, 0.055, 0.09, 0.006], c, [q, 0.055, 0], { r: FACE }), dot(0.02, 'f6ead0', q, 0.055, 0, 0.1)]), box([0.07, 0.05, 0.08, 0.004], 'f6ead0', [0.03, 0.115, 0]), box([0.24, 0.012, 0.08, 0.003], 'f6ead0', [0, 0.16, 0])], [x, 0.05, z], [0, a, 0]);
  const bell = [cut([[-0.09, -0.06], [0.09, -0.06], [0.06, -0.02], [0.05, 0.05], [0, 0.09], [-0.05, 0.05], [-0.06, -0.02]], 0.04, 'f0c04c', [0, 0.06, 0.008], { e: 0.012, f: 'metal' }), dot(0.022, 'b8862c', 0, -0.015, 0.008, 0.03)];
  const lamp = [box([0.09, 0.02, 0.04, 0.006], '8a5a34', [0, -0.02, 0.008]), cut(oval(0.05, 0.065, 9), 0.04, 'ffd87a', [0, 0.05, 0.008], { o: 1, e: 0.014, f: 'glow' }), box([0.08, 0.018, 0.044, 0.006], '8a5a34', [0, 0.118, 0.008]), ring([0.026, 0.007], '8a5a34', [0, 0.148, 0.008])];
  const chest = [box([0.18, 0.09, 0.04, 0.008], '4f7f4a', [0, 0.02, 0.008]), cut([[-0.095, 0], [0.095, 0], [0.08, 0.05], [-0.08, 0.05]], 0.046, '6a9c5a', [0, 0.068, 0.008], { e: 0.008 }), box([0.03, 0.045, 0.054, 0.005], 'f0c04c', [0, 0.06, 0.008], { f: 'metal' })];
  const orb = [dot(0.06, '5a8ce0', 0, 0.06, 0.008, 0.04, 'gloss'), dot(0.022, 'c8def8', -0.018, 0.08, 0.03, 0.008), cut([[-0.07, -0.05], [0.07, -0.05], [0.045, 0.02], [-0.045, 0.02]], 0.044, 'c8482f', [0, 0, 0.008], { e: 0.008 })];
  const relic = (c, art, seats) => card('d9b98a', [cut([[-0.198, -0.29], [0.198, -0.29], [0.198, -0.1], [-0.198, -0.1]], 0.01, c, [0, 0, 0], { e: 0.002 }), box([0.05, 0.4, 0.01, 0.003], c, [-0.16, 0.08, 0.002]), ...grp(art, [0.03, 0.06, 0], [0, 0, 0], 1.25), box([0.26, 0.05, 0.01, 0.004], 'fbf0d6', [0.03, -0.055, 0.003]), ...many(seats, (i) => dot(0.042, '3a2a20', (i - (seats - 1) / 2) * 0.11, -0.195, 0.004))], { rim: '3a2a20', back: '7a4a30' });
  const T0 = -0.72;
  add('mdp100', [
    box([1.9, 0.04, 1.44, 0.012], wood, [0, 0.02, -0.2]), box([1.82, 0.012, 1.2, 0.003], '8fb648', [0, 0.042, -0.28], { f: 'matte' }), cut([[-0.42, 0.6], [-0.3, 0.6], [-0.26, 0.2], [-0.36, -0.15], [-0.2, -0.6], [-0.36, -0.6], [-0.5, -0.15], [-0.4, 0.2]], 0.01, '4fa8cc', [0, 0.047, -0.28], { r: FLAT, e: 0.002, f: 'gloss' }),
    // Paths between the stops, hills and treetops, all printed.
    [[0.1, -0.62, 0.5, 14], [0.42, -0.36, 0.52, -40], [0.1, -0.12, 0.6, 18], [0.6, -0.1, 0.44, -8], [0.0, -0.38, 0.4, 70]].map(([x, z, l, a]) => box([l, 0.01, 0.05, 0.003], 'dccb8a', [x, 0.05, z], { r: [0, a, 0], f: 'matte' })), [[-0.12, -0.7], [0.34, -0.66], [0.74, -0.68], [0.8, -0.3], [-0.12, 0.12], [0.36, 0.14], [0.22, -0.36]].map(([x, z], i) => [cut(star(0.1, 0.082, 9), 0.01, ['3f7f3c', '4f933f', '2f6f3c'][i % 3], [x, 0.05, z], { r: FLAT, e: 0.002, f: 'matte' }), cut(star(0.07, 0.057, 9), 0.01, ['5aa04a', '3f7f3c', '4f933f'][i % 3], [x + 0.07, 0.054, z + 0.04], { r: FLAT, e: 0.002, f: 'matte' })]),
    plate(0.24, 0.3, 0.014, 'e0803c', [0.2, 0.052, -0.42], { r: FLAT }), plate(0.17, 0.05, 0.01, 'fbe6bc', [0.2, 0.061, -0.48], { r: FLAT, k: 0.01 }), many(3, (i) => disc(0.022, 0.01, col[i], [0.14 + i * 0.06, 0.057, -0.37])), plate(0.46, 0.26, 0.014, '4a3226', [0.62, 0.052, 0.12], { r: FLAT }), plate(0.36, 0.05, 0.01, 'c9a878', [0.62, 0.061, 0.08], { r: FLAT, k: 0.01 }), box([1.0, 0.012, 0.13, 0.004], '4a3226', [0.2, 0.05, -0.8]), many(6, (i) => disc(0.03, 0.01, 'e6d3a8', [-0.18 + i * 0.15, 0.055, -0.8])),
    // Three influence tracks at the left with the players' discs.
    many(3, (k) => [box([0.12, 0.012, 1.0, 0.003], ['b8683c', '4f8fb4', '8a8f98'][k], [T0 + (k - 1) * 0.14, 0.05, -0.24], { f: 'matte' }), many(6, (i) => box([0.1, 0.008, 0.01, 0.002], 'f2e6c8', [T0 + (k - 1) * 0.14, 0.057, -0.64 + i * 0.16]))]), [[0, 0.02, 0], [0, -0.3, 3], [1, 0.16, 1], [1, -0.14, 2], [1, -0.46, 0], [2, 0.2, 3], [2, -0.14, 1]].map(([k, z, c]) => [disc(0.045, 0.028, col[c], [T0 + (k - 1) * 0.14, 0.055, z]), disc(0.026, 0.006, 'f6ead0', [T0 + (k - 1) * 0.14, 0.081, z])]),
    [[0.02, -0.6, 0, 12], [0.7, -0.52, 2, -16], [0.08, 0.02, 1, 16], [0.38, 0.0, 3, -10]].map(([x, z, c, a]) => wagon(col[c], x, z, a)), [[-0.78, 0.4, 4, 10], [-0.6, 0.44, 5, -20], [-0.7, 0.4, 2, 30]].map(([x, z, n, a], i) => d6(0.12, '2f3138', 'f4f2ec', [n, 7 - n, 3 + (i % 2), 2, 5], [x, i === 2 ? 0.16 : 0.04, z], a)),
    // The market: relic cards along the foot of the board; gems to mend them.
    [['3f9a52', orb, 0], ['8a5a34', lamp, 3], ['c23a30', chest, 2], ['6f4aa0', bell, 2]].map(([c, art, n], i) => lay(relic(c, art, n), [-0.72 + i * 0.48, 0.007, 0.92], [3, -2, 2, -3][i])), [['e23a4c', 1.1, 0.7], ['f2c23c', 1.24, 0.78], ['3f7fe0', 1.12, 0.88], ['4fc05a', 1.26, 0.98], ['f0ece2', 1.1, 1.04]].map(([c, x, z], i) => solid(D8, c, 0.065, [x, 0, z], { yaw: i * 40 })),
    deck(0.44, 0.64, 0.14, '4a4f7a', [1.22, 0, 0.1], 4),
  ], { view: [-0.35, 0.65] });
}

// ------------------------------------------------------------------ Bayou Bash: a mud track through swamp water, three beasts racing, barrels, gold carrots, green fans
{
  const mud = 'a87a48', edge = '5f7f34', line = 'dcb87c', bend = (r, a0, a1, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + ((a1 - a0) * i) / n) * RAD; return [+(r * Math.cos(a)).toFixed(4), +(r * Math.sin(a)).toFixed(4)]; });
  const curve = (x, z, a) => { const sector = (p, q, h, c, y) => cut([...bend(q, 1, 89), ...bend(p, 89, 1)], h, c, [x, y, z], { r: [-90, 0, a], e: Math.min(0.006, h / 3), f: 'matte' }); return [sector(0.2, 0.72, 0.03, edge, 0.015), sector(0.24, 0.68, 0.012, mud, 0.033), ...[0.385, 0.535].map((r) => sector(r - 0.007, r + 0.007, 0.008, line, 0.041))]; };
  const straight = (x, z, l) => [box([l - 0.01, 0.03, 0.52, 0.008], edge, [x, 0.015, z], { f: 'matte' }), box([l - 0.01, 0.012, 0.44, 0.003], mud, [x, 0.033, z], { f: 'matte' }), ...[-0.075, 0.075].map((k) => box([l - 0.01, 0.008, 0.014, 0.002], line, [x, 0.041, z + k], { f: 'matte' }))];
  const base = (c) => [disc(0.12, 0.022, c, [0, 0, 0])];
  const legs = (c, y, w, l) => [l, -l].flatMap((z) => [-1, 1].map((s) => cyl([0.02, 0.018, y, 0.004], c, [s * w, y / 2 + 0.016, z])));
  // Each beast: our own plain shapes, looking down the track (+x after the turn).
  const hare = [base('8a4fd0'), legs('e6e2da', 0.07, 0.05, 0.06), blob([0.078, 0.075, 0.12], 'f4f1ea', [0, 0.13, -0.01]), blob([0.066, 0.062, 0.062], 'f7f5f0', [0, 0.2, 0.11]), ...[-1, 1].map((s) => cut(oval(0.022, 0.085, 8), 0.02, 'f4f1ea', [s * 0.045, 0.315, 0.08], { o: 1, e: 0.007, r: [-14, 0, -s * 14] })), ...[-1, 1].map((s) => dot(0.01, 'd8306a', s * 0.028, 0.215, 0.166, 0.02)), blob([0.014, 0.01, 0.012], 'e87a9a', [0, 0.193, 0.172]), box([0.024, 0.024, 0.01, 0.002], 'fffdf6', [0, 0.166, 0.162]), blob([0.034, 0.034, 0.034], 'fffdf8', [0, 0.15, -0.13])].flat(9);
  const boar = [base('e8702c'), legs('5f3a30', 0.07, 0.055, 0.08), blob([0.088, 0.085, 0.14], '9a5f52', [0, 0.14, -0.01]), blob([0.065, 0.065, 0.075], '9a5f52', [0, 0.16, 0.13]), cyl([0.034, 0.04, 0.06, 0.01], 'c98a7a', [0, 0.145, 0.205], { r: FACE }), ...[-1, 1].flatMap((s) => [tube([[s * 0.036, 0.13, 0.18], [s * 0.06, 0.14, 0.21], [s * 0.058, 0.18, 0.22]], [0.011, 0.005], 'f6efdc'), cut([[-0.022, 0], [0.022, 0], [0, 0.05]], 0.016, '7a463c', [s * 0.045, 0.21, 0.11], { e: 0.004 }), dot(0.009, '1f1a1a', s * 0.032, 0.185, 0.19, 0.016)]), cut([[-0.13, 0], [0.1, 0], [0.08, 0.05], [0.04, 0.03], [0, 0.055], [-0.04, 0.03], [-0.08, 0.045]], 0.02, '4a2c28', [0, 0.205, 0], { r: [0, -90, 0], e: 0.004 })].flat(9);
  const bird = [base('2f9ac0'), ...[-1, 1].flatMap((s) => [tube([[s * 0.03, 0.02, 0.0], [s * 0.034, 0.08, -0.02], [s * 0.03, 0.14, 0.0]], [0.011, 0.014], 'f0b03c')]), blob([0.07, 0.075, 0.105], 'c8303a', [0, 0.19, -0.01]), tube([[0, 0.21, 0.05], [0, 0.29, 0.09], [0, 0.35, 0.09]], [0.042, 0.03], 'c8303a'), blob([0.042, 0.042, 0.05], 'd8424a', [0, 0.365, 0.1]), cyl([0.002, 0.02, 0.09, 0.001], 'f2c23c', [0, 0.355, 0.185], { r: [94, 0, 0] }), cut([[-0.05, 0], [0.04, 0], [0.05, 0.05], [0.015, 0.03], [0, 0.065], [-0.02, 0.03], [-0.05, 0.05]], 0.016, 'f2c23c', [0, 0.395, 0.09], { r: [0, -90, 0], e: 0.004 }), ...[-1, 1].map((s) => dot(0.009, 'fffbe8', s * 0.022, 0.378, 0.14, 0.02)), ...[-1, 1].map((s) => cut(oval(0.075, 0.036, 8), 0.018, '8f1f2c', [s * 0.068, 0.195, -0.02], { r: [0, 90, 0], o: 1, e: 0.006 })), ...[-24, 0, 24].map((a) => cut([[-0.018, 0], [0.018, 0], [0.026, 0.11], [0, 0.14], [-0.026, 0.11]], 0.012, a ? '8f1f2c' : '2f7a8c', [0, 0.21, -0.09], { r: [-48, 0, a], e: 0.003 }))].flat(9);
  const keg = (x, z) => [turn([[0, 0], [0.05, 0, 0.006], [0.066, 0.07, 0.03], [0.05, 0.14, 0.006], [0, 0.14]], '9a5f2c', [x, 0.036, z]), ...[0.035, 0.105].map((y) => ring([0.058, 0.006], '6a7078', [x, 0.036 + y, z], { r: FACE, f: 'metal' }))];
  const carrot = (x, z, a) => grp([cut([[0, -0.1], [0.03, -0.02], [0.038, 0.05], [-0.038, 0.05], [-0.03, -0.02]], 0.026, 'f7b52a', [0, 0, 0], { e: 0.007, f: 'gloss' }), cut([[-0.012, 0], [0.012, 0], [0.036, 0.06], [0.01, 0.045], [0, 0.075], [-0.01, 0.045], [-0.036, 0.06]], 0.022, '7fb83c', [0, 0.046, 0], { e: 0.004 })], [x, 0.014, z], [-90, 0, a]);
  add('wyr11501', [
    straight(-0.3, 0.46, 0.5), straight(0.2, 0.46, 0.5), straight(-0.3, -0.46, 0.5), straight(0.2, -0.46, 0.5), curve(0.45, 0, 0), curve(0.45, 0, -90), curve(-0.55, 0, 90), curve(-0.55, 0, 180),
    // The line where it starts and ends.
    many(12, (i) => box([0.05, 0.008, 0.07, 0.001], (i + Math.floor(i / 6)) % 2 ? 'f4f1ea' : '2b2c32', [-0.44 + Math.floor(i / 6) * 0.052, 0.043, 0.285 + (i % 6) * 0.07])),
    grp(hare, [0.36, 0.039, 0.6], [0, 90, 0], 1.15), grp(boar, [0.06, 0.039, 0.32], [0, 90, 0], 1.15), grp(bird, [-0.16, 0.039, 0.6], [0, 90, 0], 1.05), keg(0.0, -0.32), keg(0.14, -0.46), keg(-0.3, -0.6), keg(0.98, 0.04), keg(-1.0, 0.1),
    grp(skull(0.2), [0.42, 0.04, -0.6], [-90, 0, 20]), grp(skull(0.2), [-0.98, 0.04, -0.12], [-90, 0, -30]), carrot(-0.6, 0.98, 30), carrot(-0.44, 1.02, -20), carrot(-0.28, 0.96, 60),
    // The crowd in the middle and at the side.
    many(9, (i) => meeple(['8fc63c', '6fae34', 'a8d84c'][i % 3], 0.12, [-0.4 + (i % 5) * 0.17, 0, (i > 4 ? 0.1 : -0.06) + (i % 2) * 0.03], (i * 37) % 50 - 25)), many(4, (i) => meeple(['8fc63c', '6fae34'][i % 2], 0.12, [0.62 + i * 0.15, 0, 0.96 + (i % 2) * 0.07], i * 20 - 30)),
    [['7fc63c', '1f3a1c', 3, 0.02, 20], ['7fc63c', '1f3a1c', 5, 0.2, -15], ['f0822c', 'fff6e6', 2, 0.38, 30]].map(([c, dc, n, x, a]) => d6(0.13, c, dc, [n, 7 - n, (n % 6) + 1, 2, 4], [x, 0, 0.98], a)),
    // The box: bright lime with a blue swamp inside.
    tray(1.1, 0.42, 0.26, '9fd02c', '2f9ac0', [-0.05, 0, -1.02]), many(3, (i) => deck(0.3, 0.32, 0.12, ['2f9ac0', 'e8702c', '8a4fd0'][i], [-0.4 + i * 0.34, 0.046, -1.02])),
  ], { view: [-0.4, 0.5] });
}

// ------------------------------------------------------------------ Cult of the Deep: tall ritual cards with dice laid on them, a hooded order, one beast below
{
  const deep = '1f4a5c', gold = 'd8a84c', TAROT = { w: 0.46, h: 0.8, rim: 'd8a84c', back: '173a48', m: 0.018 };
  const arm = (k, m = 1) => [[-0.05, -0.2, 0.034], [m * 0.06, -0.06, 0.028], [m * -0.05, 0.06, 0.02], [m * 0.03, 0.15, 0.014], [m * 0.09, 0.11, 0.009]].map(([x, y]) => [x * k, y * k, 0.014]);
  const kraken = [...[-0.12, 0, 0.12].map((x, i) => tube(arm(1, i % 2 ? -1 : 1).map(([a, b, c]) => [a + x, b + (i === 1 ? 0.05 : -0.02), c]), [0.032, 0.007], ['3f9a8c', '58b8a4', '3f9a8c'][i], { f: 'gloss' })), ...[-0.12, 0, 0.12].flatMap((x, i) => [0, 1].map((k) => dot(0.011, 'c8efe0', x + [-0.02, 0.015][k] * (i % 2 ? -1 : 1), -0.13 + k * 0.05 + (i === 1 ? 0.05 : -0.02), 0.038, 0.012))), cut([[-0.2, -0.05], [-0.12, 0.0], [-0.04, -0.03], [0.05, 0.01], [0.13, -0.03], [0.2, 0], [0.2, -0.08], [-0.2, -0.08]], 0.05, '2f7fa8', [0, -0.14, 0.014], { e: 0.008, f: 'gloss' })];
  const hood = (c) => [cut([[-0.15, -0.2], [0.15, -0.2], [0.1, 0.02], [0.07, 0.13], [0, 0.2], [-0.07, 0.13], [-0.1, 0.02]], 0.06, c, [0, 0, 0.014], { o: 1, e: 0.02, f: 'cloth' }), cut(oval(0.045, 0.065, 9), 0.012, '15181e', [0, 0.07, 0.046], { o: 1, e: 0.003 }), ...[-1, 1].map((s) => dot(0.008, '6fe0f0', s * 0.017, 0.075, 0.053, 0.01, 'glow')), dot(0.022, 'e8c06a', 0, -0.055, 0.046, 0.012, 'metal'), dot(0.012, '6fe0f0', 0, -0.055, 0.053, 0.01, 'glow')];
  const moonlit = [ring([0.12, 0.01], gold, [0, 0.02, 0.006], { f: 'metal' }), ...many(8, (i) => box([0.012, 0.05, 0.012, 0.003], gold, [0.16 * Math.sin(i * 45 * RAD), 0.02 + 0.16 * Math.cos(i * 45 * RAD), 0.004], { r: [0, 0, -i * 45], f: 'metal' })), cut([[-0.085, 0], [0, 0.05], [0.085, 0], [0, -0.05]], 0.02, 'eaf6f4', [0, 0.02, 0.004], { o: 1, e: 0.004 }), dot(0.03, '2fb0c8', 0, 0.02, 0.014, 0.016, 'glow'), dot(0.013, '15181e', 0, 0.02, 0.022, 0.014)];
  const dagger = [cut([[-0.024, 0], [0.024, 0], [0.016, -0.2], [0, -0.25], [-0.016, -0.2]], 0.03, 'd4dae2', [0, 0.04, 0.008], { e: 0.008, f: 'metal' }), box([0.13, 0.024, 0.036, 0.006], gold, [0, 0.05, 0.008], { f: 'metal' }), box([0.03, 0.09, 0.034, 0.006], '7a2030', [0, 0.105, 0.008]), blob([0.024, 0.024, 0.02], 'c8202c', [0, 0.165, 0.008], { f: 'gloss' })];
  // Signs on the dice: a blade, an eye, a drop, a wave.
  const sign4 = [(c) => [cut([[-0.007, 0.045], [0.007, 0.045], [0.012, -0.02], [0, -0.045], [-0.012, -0.02]], 0.01, c, [0, 0, 0], { e: 0.002 }), box([0.044, 0.01, 0.011, 0.002], c, [0, 0.018, 0])], (c) => [cut([[-0.045, 0], [0, 0.026], [0.045, 0], [0, -0.026]], 0.01, c, [0, 0, 0], { e: 0.002 }), dot(0.012, '15181e', 0, 0, 0.003)], (c) => [cut([[0, 0.045], [0.026, 0], [0.02, -0.03], [0, -0.04], [-0.02, -0.03], [-0.026, 0]], 0.01, c, [0, 0, 0], { e: 0.002 })], (c) => [-0.018, 0.014].map((y) => cut([[-0.042, -0.006], [-0.014, 0.012], [0.014, -0.006], [0.042, 0.012], [0.042, 0.0], [0.014, -0.018], [-0.014, 0.0], [-0.042, -0.018]], 0.01, c, [0, y, 0], { e: 0.002 }))];
  const rite = (c, ink, n, at, a) => die(0.15, c, [0, 1, 2, 3, 4].map((i) => sign4[(n + i) % 4](ink)), at, a);
  const ritual = (c, art) => card(c, [...grp(art, [0, 0.1, 0]), box([0.36, 0.2, 0.01, 0.004], '12303c', [0, -0.255, 0]), ...[-0.09, 0.09].map((x) => cut(rr(0.15, 0.15, 0.02), 0.01, gold, [x, -0.255, 0.004], { e: 0.002, h: [rr(0.13, 0.13, 0.015)] }))], TAROT);
  add('baes01001', [
    lean(ritual('5b8494', kraken), 0.8, [-0.74, 0, -0.34], 16, 12), lean(ritual('6a5a8c', moonlit), 0.8, [-0.22, 0, -0.42], 16, 4), lean(ritual('8fa8b0', hood('a82a38')), 0.8, [0.3, 0, -0.42], 16, -4), lean(ritual('a8606a', dagger), 0.8, [0.82, 0, -0.34], 16, -12),
    // An altar board for one cultist: life in red drops, places for five dice.
    plate(1.3, 0.5, 0.03, '20343e', [-0.12, 0.015, 0.34], { r: FLAT }), plate(1.24, 0.44, 0.01, '35606e', [-0.12, 0.032, 0.34], { r: FLAT }), many(5, (i) => cut(rr(0.19, 0.19, 0.02), 0.01, gold, [-0.6 + i * 0.24, 0.038, 0.42], { r: FLAT, e: 0.002, h: [rr(0.166, 0.166, 0.015)] })), many(8, (i) => cut([[0, 0.042], [0.024, 0], [0.018, -0.026], [0, -0.034], [-0.018, -0.026], [-0.024, 0]], 0.02, i < 5 ? 'd8303c' : '6a8f9c', [-0.58 + i * 0.13, 0.044, 0.19], { r: FLAT, e: 0.004, f: 'gloss' })),
    [['26313c', '7fe0ea', 0], ['26313c', '7fe0ea', 1], ['26313c', '7fe0ea', 2]].map(([c, ink, n], i) => rite(c, ink, n, [-0.6 + i * 0.24, 0.036, 0.42], [6, -8, 12][i])), rite('26313c', '7fe0ea', 3, [0.7, 0, 0.3], 24), rite('26313c', '7fe0ea', 1, [0.9, 0, 0.42], -18),
    // The beast's dice in sea green, the ghosts' in white.
    rite('2f9a8c', 'f0fbf6', 3, [0.62, 0, 0.62], -30), rite('2f9a8c', 'f0fbf6', 0, [0.82, 0, 0.7], 14), rite('dfe8ec', '3f5f7c', 1, [-0.28, 0, 0.82], 20), rite('dfe8ec', '3f5f7c', 2, [-0.08, 0, 0.86], -24),
    lay(card('2f3f4c', hood('3a4450'), { ...TAROT, w: 0.4, h: 0.56 }), [-0.72, 0.007, 0.92], 10), deck(0.4, 0.56, 0.16, deep, [1.24, 0, 0.0], -10, gold), deck(0.4, 0.56, 0.1, '6a2430', [1.28, 0, 0.62], 6, gold), [[0.26, 0.84], [0.38, 0.92], [0.3, 0.98]].map(([x, z], i) => disc(0.055, 0.02, i % 2 ? 'c8ced8' : 'e8b850', [x, 0, z], { f: 'gloss' })),
  ], { view: [-0.4, 0.5] });
}

// ------------------------------------------------------------------ Skytear Horde: a castle card against a portal, monsters facing allies in lanes
{
  const horde = '8a2430', ally = '3f6fae', CARD = { rim: '2a2430', w: 0.42, h: 0.6 };
  const wall = [cut([[-0.17, -0.17], [-0.045, -0.17], [-0.045, -0.06], [0, -0.02], [0.045, -0.06], [0.045, -0.17], [0.17, -0.17], [0.17, 0.05], [0.12, 0.05], [0.12, 0.015], [0.07, 0.015], [0.07, 0.05], [0.025, 0.05], [0.025, 0.015], [-0.025, 0.015], [-0.025, 0.05], [-0.07, 0.05], [-0.07, 0.015], [-0.12, 0.015], [-0.12, 0.05], [-0.17, 0.05]], 0.04, 'eee2c6', [0, 0, 0.012], { e: 0.006 }), ...[-1, 1].flatMap((s) => [box([0.075, 0.32, 0.056, 0.008], 'dccba4', [s * 0.15, -0.01, 0.014]), cut([[-0.05, 0], [0.05, 0], [0, 0.085]], 0.05, '6a4a9c', [s * 0.15, 0.15, 0.014], { e: 0.006 }), box([0.02, 0.05, 0.012, 0.003], '4a3a34', [s * 0.15, 0.05, 0.044])]), box([0.085, 0.09, 0.03, 0.006], '6b4226', [0, -0.12, 0.004])];
  const portal = [...[[0.17, '4a2a86'], [0.135, '7a3fd0'], [0.095, 'b06af0'], [0.05, 'f0d0ff']].map(([r, c], i) => cut(star(r, r * 0.84, 10).map(([x, y]) => [x * 0.8, y]), 0.012, c, [0, 0, i * 0.006], { o: 1, e: 0.003, f: 'glow' })), ...many(5, (i) => cut([[-0.02, -0.03], [0.025, -0.02], [0.02, 0.03], [-0.015, 0.035]], 0.024, '5f5a6c', [0.155 * Math.cos((i * 72 + 18) * RAD), 0.185 * Math.sin((i * 72 + 18) * RAD), 0.006], { e: 0.006, r: [0, 0, i * 50] }))];
  const maw = (c, d) => [cut([[-0.14, -0.1], [-0.07, -0.16], [0.07, -0.16], [0.14, -0.1], [0.15, 0.04], [0.1, 0.12], [-0.1, 0.12], [-0.15, 0.04]], 0.06, c, [0, 0, 0.014], { o: 1, e: 0.02 }), ...[-1, 1].flatMap((s) => [tube([[s * 0.09, 0.09, 0.02], [s * 0.17, 0.13, 0.02], [s * 0.15, 0.22, 0.02]], [0.026, 0.006], 'f0e2c0'), cut([[-0.035, 0.0], [0.03, 0.022], [0.026, -0.016]].map(([x, y]) => [s * x, y]).sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0])), 0.012, 'ffd23c', [s * 0.06, 0.03, 0.046], { e: 0.003, f: 'glow' })]), cut([[-0.1, -0.03], [0.1, -0.03], [0.07, -0.11], [-0.07, -0.11]], 0.012, d, [0, 0, 0.044], { e: 0.003 }), ...[-0.066, -0.022, 0.022, 0.066].map((x) => cut([[-0.017, 0], [0, -0.042], [0.017, 0]], 0.012, 'fbf4e0', [x, -0.032, 0.052], { e: 0.003 }))];
  const claws = [-0.08, 0, 0.08].map((x) => cut([[x - 0.02, 0.16], [x + 0.03, 0.13], [x + 0.02, -0.02], [x - 0.05, -0.17], [x - 0.03, -0.02]], 0.024, 'ffb03c', [0, 0, 0.004], { e: 0.006, f: 'glow' }));
  const sword = [cut([[-0.022, 0], [0.022, 0], [0.022, 0.2], [0, 0.25], [-0.022, 0.2]], 0.03, 'e2e7ee', [0, -0.05, 0.01], { e: 0.01, f: 'metal' }), box([0.13, 0.026, 0.036, 0.008], 'f0b83c', [0, -0.05, 0.01], { f: 'metal' }), box([0.028, 0.08, 0.034, 0.008], '6b3a26', [0, -0.1, 0.01])].map((q) => grp([q], [0, -0.01, 0], [0, 0, -32]));
  const shield = [cut([[0, -0.17], [0.12, -0.06], [0.13, 0.12], [0, 0.15], [-0.13, 0.12], [-0.12, -0.06]], 0.05, 'e8ecf2', [0, 0, 0.012], { e: 0.012, f: 'metal' }), cut([[0, -0.13], [0.092, -0.045], [0.1, 0.095], [0, 0.118], [-0.1, 0.095], [-0.092, -0.045]], 0.02, '2f62b8', [0, 0, 0.034], { e: 0.005 }), cut(star(0.06, 0.026, 4), 0.014, 'f0c04c', [0, 0, 0.046], { e: 0.004 })];
  const staff = [tube([[-0.06, -0.19, 0.014], [0.02, 0.05, 0.014]], [0.014, 0.012], '8a5a34'), ring([0.045, 0.012], 'f0b83c', [0.037, 0.105, 0.014], { f: 'metal' }), blob([0.034, 0.034, 0.024], '4fd0e8', [0.037, 0.105, 0.014], { f: 'glow' }), ...[[-0.1, 0.08], [0.12, -0.02], [-0.06, 0.17]].map(([x, y]) => cut(star(0.024, 0.009, 4), 0.012, 'fff0b0', [x, y, 0.004], { e: 0.002, f: 'glow' }))];
  // Every fighter: a coloured foot with its strength and its health.
  const fighter = (c, foot, art) => card(c, [...grp(art, [0, 0.06, 0]), box([0.36, 0.1, 0.01, 0.003], foot, [0, -0.215, 0]), dot(0.036, 'f2c23c', -0.13, -0.215, 0.006, 0.016), dot(0.036, 'd8303c', 0.13, -0.215, 0.006, 0.016)], { ...CARD, back: foot });
  add('stg22-s013-en', [
    lay(card('2f2348', portal, { ...CARD, back: horde }), [-0.78, 0.007, -0.42], 3), lay(card('a8bcd4', wall, { ...CARD, back: ally }), [-0.78, 0.007, 0.42], -3),
    // Three lanes: horde above, alliance below.
    [['c86a4a', maw('5f8f3c', '2a1418')], ['a83a40', claws], ['6a5a86', maw('c8402f', '2a1418')]].map(([c, art], i) => lay(fighter(c, horde, art), [-0.24 + i * 0.48, 0.007, -0.38], [2, -2, 1][i])), [['f0d08a', sword], ['a8d0a0', shield], ['b8a0e0', staff]].map(([c, art], i) => lay(fighter(c, ally, art), [-0.24 + i * 0.48, 0.007, 0.36], [-2, 2, -1][i])),
    deck(0.42, 0.6, 0.24, horde, [1.24, 0, -0.38], -4, '2a2430'), cut(star(0.12, 0.05, 6), 0.014, 'f0b83c', [1.24, 0.251, -0.38], { r: FLAT, e: 0.004 }), deck(0.42, 0.6, 0.2, ally, [1.24, 0, 0.36], 5, '2a2430'), cut(ngon(4, 0.12), 0.014, 'f0e2c0', [1.24, 0.211, 0.36], { r: [-90, 0, 5], e: 0.004 }),
    // Card tokens: hits in red, a few in gold and blue.
    [[-0.3, 0.86, 'd8303c'], [-0.16, 0.92, 'd8303c'], [-0.2, 0.8, 'd8303c'], [0.12, 0.86, 'f0b83c'], [0.26, 0.82, 'f0b83c'], [0.5, 0.88, '3f9ad8'], [0.64, 0.82, '3f9ad8'], [0.36, -0.12, 'd8303c'], [-0.12, 0.6, 'd8303c']].map(([x, z, c], i) => { const y = i > 6 ? 0.026 : 0; return [cut(ngon(c === 'd8303c' ? 6 : 12, 0.06), 0.02, 'f0e6d0', [x, y + 0.01, z], { r: [-90, 0, i * 17], e: 0.004 }), cut(ngon(c === 'd8303c' ? 6 : 12, 0.048), 0.01, c, [x, y + 0.021, z], { r: [-90, 0, i * 17], e: 0.002 })]; }),
    lid(0.9, 0.66, 0.24, '3a2c52', [0.24, 0, -0.98], 0, 0, [box([0.84, 0.05, 0.014, 0.004], 'eee2c6', [0, 0.24, 0]), box([0.84, 0.05, 0.014, 0.004], horde, [0, -0.24, 0])]),
  ], { view: [-0.35, 0.62] });
}

// ------------------------------------------------------------------ Dungeonology: scholars in grey plastic on stone zones, knowledge in cubes, a bag and note boards
{
  const wallC = '6a5a86', floorC = ['a89ac0', '9a8cb4', 'b4a6c8'], grey = 'aab0ba', CUBE = ['3fb46a', 'f0a02c', '3f8fd8', 'd8405a'];
  /** A zone: floor slabs inside walls, with a doorway on each side. */
  const zone = (i, j, more = []) => grp([box([0.5, 0.026, 0.5, 0.006], wallC, [0, 0.013, 0], { f: 'matte' }), ...many(4, (k) => box([0.2, 0.01, 0.2, 0.003], floorC[(i + j + k) % 3], [(k % 2 ? 0.103 : -0.103), 0.029, (k > 1 ? 0.103 : -0.103)], { f: 'matte' })), ...many(4, (k) => box([0.09, 0.01, 0.05, 0.002], 'd8c49a', [0.226 * Math.cos(k * 90 * RAD), 0.029, 0.226 * Math.sin(k * 90 * RAD)], { r: [0, 90 - k * 90, 0], f: 'matte' })), ...more], [(i - 1.5) * 0.51, 0, (j - 1) * 0.51]);
  const pool = [cut(oval(0.12, 0.08, 9), 0.01, '2fc0c8', [0, 0.036, 0], { r: FLAT, o: 1, e: 0.002, f: 'glow' })], rug = [plate(0.26, 0.16, 0.01, 'c8503c', [0, 0.036, 0], { r: FLAT, k: 0.01 }), plate(0.2, 0.1, 0.01, 'f0c06a', [0, 0.041, 0], { r: FLAT, k: 0.01 })], moss = [cut(oval(0.1, 0.13, 8), 0.01, '4fae5a', [0.05, 0.036, -0.03], { r: FLAT, o: 1, e: 0.002, f: 'matte' })];
  // Four scholars, each known by hat and what is carried.
  const scholar = (hat, prop, base) => [disc(0.085, 0.02, base, [0, 0, 0]), turn([[0, 0], [0.066, 0, 0.008], [0.046, 0.12, 0.02], [0.056, 0.17, 0.016], [0.024, 0.2], [0, 0.2]], grey, [0, 0.018, 0]), blob([0.038, 0.042, 0.038], 'c4cad2', [0, 0.245, 0]), ...hat, tube([[-0.05, 0.18, 0], [-0.075, 0.13, 0.02], [-0.05, 0.1, 0.055]], [0.018, 0.014], grey), tube([[0.05, 0.18, 0], [0.08, 0.14, 0.025], [0.07, 0.15, 0.065]], [0.018, 0.014], grey), ...prop];
  const wide = [cyl([0.07, 0.07, 0.01, 0.003], grey, [0, 0.272, 0]), cyl([0.03, 0.04, 0.045, 0.01], grey, [0, 0.295, 0])], cap4 = [cyl([0.036, 0.042, 0.04, 0.012], grey, [0, 0.285, 0]), box([0.05, 0.01, 0.05, 0.004], grey, [0, 0.27, 0.035])], hoodie = [cyl([0.004, 0.05, 0.09, 0.003], grey, [0, 0.305, -0.008])], hair = [blob([0.046, 0.05, 0.034], grey, [0, 0.245, -0.022]), blob([0.022, 0.05, 0.02], grey, [0, 0.2, -0.05])];
  const lantern = [tube([[0.07, 0.15, 0.065], [0.075, 0.2, 0.085]], [0.006, 0.006], grey), box([0.036, 0.05, 0.036, 0.006], grey, [0.076, 0.22, 0.087]), box([0.024, 0.03, 0.042, 0.004], 'd4d9e0', [0.076, 0.22, 0.087])], scroll = [cyl([0.014, 0.014, 0.12, 0.003], 'c4cad2', [0.03, 0.12, 0.075], { r: [0, 0, 78] })], book = [box([0.09, 0.064, 0.02, 0.004], 'c4cad2', [0.01, 0.13, 0.072], { r: [-30, 0, 0] })], stick = [tube([[0.075, 0.02, 0.07], [0.07, 0.32, 0.06]], [0.008, 0.008], grey), blob([0.02, 0.02, 0.02], 'c4cad2', [0.07, 0.335, 0.06])];
  const boss = [disc(0.14, 0.022, '4a4058', [0, 0, 0]), ...[-1, 1].flatMap((s) => [cyl([0.045, 0.05, 0.13, 0.012], '9aa0ac', [s * 0.055, 0.085, 0]), tube([[s * 0.11, 0.3, 0], [s * 0.18, 0.2, 0.03], [s * 0.14, 0.12, 0.08]], [0.044, 0.036], '9aa0ac'), tube([[s * 0.05, 0.42, 0.02], [s * 0.12, 0.45, 0.02], [s * 0.13, 0.52, 0.03]], [0.022, 0.006], 'c4cad2'), dot(0.01, '3a3448', s * 0.026, 0.4, 0.09, 0.02)]), blob([0.13, 0.13, 0.095, 2.4], '9aa0ac', [0, 0.24, 0]), blob([0.07, 0.07, 0.068], 'aab0ba', [0, 0.385, 0.03]), cut([[-0.036, 0], [0.036, 0], [0.028, -0.026], [-0.028, -0.026]], 0.02, '4a4458', [0, 0.366, 0.09], { e: 0.003 }), tube([[0.14, 0.03, 0.09], [0.15, 0.5, 0.1]], [0.014, 0.014], '8a909c'), box([0.13, 0.08, 0.05, 0.01], 'c4cad2', [0.15, 0.47, 0.1])];
  const student = (x, z, a) => grp([disc(0.05, 0.014, '3f3850', [0, 0, 0]), cyl([0.024, 0.042, 0.11, 0.008], '8a80a4', [0, 0.066, 0]), blob([0.028, 0.03, 0.028], '9a90b4', [0, 0.14, 0]), box([0.06, 0.008, 0.06, 0.002], '8a80a4', [0, 0.168, 0], { r: [0, 20, 0] })], [x, 0.034, z], [0, a, 0]);
  const notes = (x, z, a, c) => grp([plate(0.5, 0.36, 0.024, '7a5434', [0, 0.012, 0], { r: FLAT }), plate(0.46, 0.32, 0.01, 'f0e0b8', [0, 0.026, 0], { r: FLAT }), ...many(3, (i) => box([0.4, 0.008, 0.012, 0.002], 'b89a68', [0, 0.032, -0.08 + i * 0.08])), ...many(5, (i) => box([0.055, 0.055, 0.055, 0.006], CUBE[(i + c) % 4], [-0.15 + (i % 3) * 0.13, 0.058, -0.04 + Math.floor(i / 3) * 0.1], { r: [0, i * 9, 0] }))], [x, 0, z], [0, a, 0]);
  add('aredncg01cg', [
    many(4, (i) => many(3, (j) => ((i === 0 && j === 0) || (i === 3 && j === 2) ? [] : zone(i, j, [[], pool, [], rug, moss, []][(i * 2 + j) % 6])))),
    grp(scholar(wide, lantern, 'f0a02c'), [0.24, 0.032, 0.6], [0, 12, 0], 1.15), grp(scholar(cap4, scroll, 'd8405a'), [-0.32, 0.032, 0.5], [0, -10, 0], 1.15), grp(scholar(hoodie, stick, '3fb46a'), [-0.74, 0.032, 0.1], [0, 26, 0], 1.15), grp(scholar(hair, book, '3f8fd8'), [0.3, 0.032, 0.04], [0, -20, 0], 1.15), grp(boss, [0.72, 0.032, -0.48], [0, -16, 0]),
    student(-0.2, -0.56, 10), student(-0.06, -0.44, -20), student(0.86, 0.06, -30), student(-0.24, 0.08, 40),
    many(7, (i) => box([0.055, 0.055, 0.055, 0.006], CUBE[i % 4], [[-0.4, 0.14, 0.86, 0.62, -0.84, 0.36, -0.1][i], 0.061, [-0.4, -0.12, -0.12, 0.14, 0.28, -0.6, 0.66][i]], { r: [0, i * 27, 0] })),
    notes(-0.6, 1.06, 8, 0), notes(0.02, 1.1, -2, 2), notes(0.68, 1.02, -9, 1),
    // The university's bag, tied, with cubes spilling out.
    grp([blob([0.2, 0.13, 0.17, 2.4, 0.6, 0.6], '7a5a9c', [0, 0.13, 0], { f: 'cloth' }), turn([[0, 0], [0.075, 0], [0.068, 0.04, 0.014], [0.12, 0.1, 0.01], [0.09, 0.1, 0.004], [0, 0.06]], '8a6aac', [0, 0.23, 0], { f: 'cloth' }), ring([0.075, 0.012], 'f0c04c', [0, 0.268, 0], { r: FACE })], [-1.0, 0, -0.62]), [[-0.98, -0.36, 0], [-1.1, -0.34, 1], [-1.02, -0.24, 2]].map(([x, z, c], i) => box([0.055, 0.055, 0.055, 0.006], CUBE[c], [x - 0.1, 0.028, z], { r: [0, i * 31, 0] })),
  ], { view: [-0.4, 0.52] });
}

// ------------------------------------------------------------------ Cytress: a dark city of tiles, tubes rising to the floating city in tiers above it
{
  const night = '2a2448', navy = '34306a', pinkC = 'f05aa8', cyan = '4fd8f0', amber = 'f2a83c', crewC = ['4fd8f0', 'f05a6a', 'f2c23c', '7fe07a'];
  /** A district: a hexagon of streets round printed blocks. */
  const block = (x, z, c, k) => grp([cut(ngon(6, 0.32, 30), 0.03, '463c78', [0, 0.015, 0], { r: FLAT, e: 0.005 }), cut(ngon(6, 0.295, 30), 0.01, night, [0, 0.03, 0], { r: FLAT, e: 0.002, f: 'matte' }), ...many(6, (i) => { const a = i * 60 + k * 10; return box([[0.09, 0.07, 0.1][(i + k) % 3], 0.012, [0.07, 0.1, 0.06][(i + k) % 3], 0.003], ['5a4f9c', '483f84', '6f5ab0'][(i + k) % 3], [0.175 * Math.cos(a * RAD), 0.037, 0.175 * Math.sin(a * RAD)], { r: [0, -a, 0] }); }), cut(ngon(6, 0.085, 30), 0.014, c, [0, 0.036, 0], { r: FLAT, e: 0.003, f: 'glow' }), cut(ngon(6, 0.06, 30), 0.012, night, [0, 0.041, 0], { r: FLAT, e: 0.002 })], [x, 0, z]);
  const crew = (c, at, a = 0) => grp([cut([[-0.05, 0], [-0.015, 0], [0, 0.045], [0.015, 0], [0.05, 0], [0.034, 0.09], [0.05, 0.1], [0.044, 0.125], [0.02, 0.125], [0.024, 0.165], [-0.024, 0.165], [-0.02, 0.125], [-0.044, 0.125], [-0.05, 0.1], [-0.034, 0.09]], 0.035, c, [0, 0, 0], { e: 0.006, f: 'gloss' })], at, [0, a, 0]);
  const pipe = (x, z, h, c) => [cyl([0.05, 0.05, h, 0.006], c, [x, 0.03 + h / 2, z], { f: 'clear' }), ...[0.03, h + 0.01].map((y) => ring([0.05, 0.011], c, [x, y + 0.01, z], { r: FACE, f: 'gloss' }))];
  // Each level of the city above: a wide plate on posts, its rim lit.
  const level = (y, r, c, glow) => [cyl([r, r - 0.05, 0.036, 0.008], c, [0, y, 0]), ring([r - 0.004, 0.009], glow, [0, y + 0.012, 0], { r: FACE, f: 'glow' }), cyl([r - 0.05, r - 0.05, 0.01, 0.002], '6f62b8', [0, y + 0.02, 0], { f: 'matte' }), ...many(8, (i) => { const a = i * 45 + 22; return cut(ngon(6, 0.034), 0.012, i % 2 ? pinkC : 'b8aef0', [(r - 0.11) * Math.cos(a * RAD), y + 0.026, (r - 0.11) * Math.sin(a * RAD)], { r: FLAT, e: 0.002, f: 'glow' }); })];
  const H = 0.32 * Math.sqrt(3) + 0.006, spots = [0, 1, 2, 3, 4, 5].map((i) => [H * Math.cos(i * 60 * RAD), H * Math.sin(i * 60 * RAD)]);
  const board = (a, c) => { const x = 1.12 * Math.cos(a * RAD), z = 1.12 * Math.sin(a * RAD); return grp([plate(0.62, 0.3, 0.026, '3a3266', [0, 0.013, 0], { r: FLAT }), plate(0.57, 0.25, 0.01, '4f4690', [0, 0.028, 0], { r: FLAT }), box([0.5, 0.01, 0.03, 0.003], c, [0, 0.035, -0.08], { f: 'glow' }), ...many(4, (i) => plate(0.11, 0.12, 0.01, ['8f84d0', 'a89ae0'][i % 2], [-0.195 + i * 0.13, 0.035, 0.03], { r: FLAT, k: 0.012 }))], [x, 0, z], [0, 90 - a, 0]); };
  add('ggp018', [
    block(0, 0, amber, 0), spots.map(([x, z], i) => block(x, z, [pinkC, cyan, amber, pinkC, cyan, amber][i], i + 1)), board(30, cyan), board(90, pinkC), board(150, amber), board(-90, '7fe07a'),
    // The trunk of the tower and its three tiers.
    cyl([0.12, 0.17, 0.42, 0.012], navy, [0, 0.24, 0]), ...[0.12, 0.22, 0.32].map((y) => ring([0.164 - (y - 0.04) * 0.115, 0.009], pinkC, [0, y, 0], { r: FACE, f: 'glow' })), level(0.46, 0.5, '453c84', pinkC), many(4, (i) => cyl([0.02, 0.02, 0.2, 0.004], 'a89ae0', [0.24 * Math.cos((i * 90 + 45) * RAD), 0.57, 0.24 * Math.sin((i * 90 + 45) * RAD)], { f: 'metal' })), level(0.68, 0.38, '51479a', cyan), many(4, (i) => cyl([0.018, 0.018, 0.17, 0.004], 'a89ae0', [0.14 * Math.cos((i * 90 + 45) * RAD), 0.775, 0.14 * Math.sin((i * 90 + 45) * RAD)], { f: 'metal' })), level(0.87, 0.25, '5f54b0', amber),
    // Tubes up from the streets, crews in and above them.
    [[0.4, 0.2, cyan], [-0.38, 0.24, pinkC], [0.0, -0.44, amber]].map(([x, z, c]) => pipe(x, z, 0.4, c)), crew(crewC[0], [0.4, 0.05, 0.2], 10), crew(crewC[1], [-0.38, 0.05, 0.24], -10), crew(crewC[2], [0.0, 0.05, -0.44]), crew(crewC[1], [0.2, 0.486, 0.36], 20), crew(crewC[3], [-0.24, 0.486, 0.34], -14), crew(crewC[0], [0.04, 0.706, 0.26], 6), crew(crewC[2], [0.0, 0.896, 0.03], -8),
    crew(crewC[0], [0.62, 0.036, 0.06], 30), crew(crewC[1], [-0.62, 0.036, 0.12], -24), crew(crewC[3], [0.3, 0.036, 0.64], 12), crew(crewC[2], [-0.24, 0.036, 0.66], -6), crew(crewC[3], [0.72, 0.036, -0.04], 0),
  ], { view: [-0.4, 0.42] });
}
