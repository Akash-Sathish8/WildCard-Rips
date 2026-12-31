/** Stone Age Gamer: retro pads, a joystick, a memory card, a keyboard and three boxed games. Shapes and colours by eye from the shop's photos; no picture is used, no lettering, no logos. */
import { CatmullRomCurve3, Euler, Quaternion, Vector3 } from 'three';
import { box, cut, cyl, FACE, hull, place, ring, rounded, star, tube, turn } from '../kit.mjs';

const { cos, sin, PI, min, hypot, sign } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const r4 = (v) => +v.toFixed(4);

/* ---------- Small helpers, as in the other sets. ---------- */
/** A part's twin on the other side, as a part of its own. */
const twin = ({ m: _m, ...q }) => {
  const o = { ...q, at: [-(q.at?.[0] ?? 0), q.at?.[1] ?? 0, q.at?.[2] ?? 0], ...(q.r ? { r: [q.r[0], -q.r[1], -q.r[2]] } : {}) };
  if (q.s === 'tube') o.p = q.p.map(([x, y, z]) => [-x, y, z]);
  if (q.s === 'hull') o.p = q.p.map(([z, a, f, t, n, x = 0]) => [z, a, f, t, n, -x]);
  if (q.s === 'cut') Object.assign(o, { p: q.p.map(([x, y]) => [-x, y]).reverse() }, q.h ? { h: q.h.map((l) => l.map(([x, y]) => [-x, y]).reverse()) } : {});
  return o;
};
const quat = (d = [0, 0, 0]) => new Quaternion().setFromEuler(new Euler(...d.map((v) => v / deg)));
/** Turns a whole group by `r` (degrees), then moves it. */
export const pose = (parts, r, [x, y, z] = [0, 0, 0]) => {
  const all = quat(r);
  return parts.flatMap((q) => (q.m ? [{ ...q, m: undefined }, twin(q)] : [q])).map(({ m: _m, ...q }) => {
    const p = new Vector3(...(q.at ?? [0, 0, 0])).applyQuaternion(all), e = new Euler().setFromQuaternion(all.clone().multiply(quat(q.r)));
    return { ...q, at: [p.x + x, p.y + y, p.z + z], r: [e.x * deg, e.y * deg, e.z * deg] };
  });
};
const joined = (parts, j) => parts.map((q) => ({ ...q, j }));
/** An outline seen from above ([x, z]), as high as `h`. */
const plan = (pts, h, c, at, { h: holes, ...o } = {}) => cut(pts.map(([x, z]) => [x, -z]), h, c, at, { r: [-90, 0, 0], ...(holes ? { h: holes.map((l) => l.map(([x, z]) => [x, -z])) } : {}), ...o });
/** A body that stands: [height, half width, front, back, squareness, middle]. */
export const rise = (rows, c, o) => hull(rows.map(([y, a, front, back, n = 3, x = 0]) => [y, a, -front, -back, n, x]), c, { r: [-90, 0, 0], ...o });
export const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
const circle = (r, n = 28, [x, y] = [0, 0], from = 0) => range(n, (i) => [r4(x + r * cos((i / n) * 2 * PI + from)), r4(y + r * sin((i / n) * 2 * PI + from))]);
const even = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
const plus = (size, w, k = 0.016) => { const [a, b] = [size / 2, w / 2]; return rounded([[-b, -a, k], [b, -a, k], [b, -b], [a, -b, k], [a, b, k], [b, b], [b, a, k], [-b, a, k], [-b, b], [-a, b, k], [-a, -b, k], [-b, -b]]); };
/** The smooth line through an outline's points. */
const dense = (o) => new CatmullRomCurve3(o.map(([x, y]) => new Vector3(x, y, 0)), true, 'centripetal').getPoints(o.length * 5).slice(0, -1).map((p) => [r4(p.x), r4(p.y)]);
const area = (l) => l.reduce((a, [x, y], i) => a + x * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * y, 0);
/** A line pulled inwards by `d`. */
const inset = (l, d) => l.map(([x, y], i) => { const [a, b] = [l.at(i - 1), l[(i + 1) % l.length]], [u, v] = [b[0] - a[0], b[1] - a[1]], k = (sign(area(l)) * d) / hypot(u, v); return [r4(x - v * k), r4(y + u * k)]; });
/** What of an outline lies inside a many-sided shape without hollows. */
export const clipped = (l, way) => (area(way) < 0 ? [...way].reverse() : way).reduce((left, a, i, poly) => {
  const b = poly[(i + 1) % poly.length], far = ([x, y]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  return left.flatMap((q, k) => { const p = left.at(k - 1), [f, g] = [far(p), far(q)], t = f / (f - g); return [...(f < 0 !== g < 0 ? [[r4(p[0] + (q[0] - p[0]) * t), r4(p[1] + (q[1] - p[1]) * t)]] : []), ...(g >= 0 ? [q] : [])]; });
}, l);
/** Outline points turned by `a` degrees, then moved. */
const swung = (pts, a, [x, y]) => pts.map(([u, v]) => [r4(x + u * cos(a / deg) - v * sin(a / deg)), r4(y + u * sin(a / deg) + v * cos(a / deg))]);
/** The flat of a wide face, as a sheet of its own: the light on it stays even. */
export const flat = (line, c, z, f = 'satin') => cut(line, 0.004, c, [0, 0, z], { e: 0, f });
const facing = { r: FACE };
const press = (label, by) => ({ label, to: [0, 0, -by], press: 1 });

/* ---------- The pads. Standing, face to +z. 1 = 72 mm. ---------- */
/** A round button in its ring: `dish` for a hollow top. */
const button = ([x, y], z, r, c, rim, { h = 0.05, dish, j } = {}) => [
  cyl([r * 1.13, r * 1.17, 0.014, 0.004], rim, [x, y, z + 0.004], { ...facing, f: 'matte' }),
  turn(dish ? [[0, 0], [r, 0], [r, h * 0.8], [r * 0.93, h], [r * 0.8, h], [r * 0.5, h * 0.82], [0, h * 0.74]] : [[0, 0], [r, 0], [r, h * 0.62], [r * 0.95, h * 0.84], [r * 0.75, h * 0.96], [0, h]], c, [x, y, z + 0.004], { ...facing, f: 'gloss', ...(j === undefined ? {} : { j }) }),
];
/** A cross with a dimple and four small arrows cut in relief. */
const cross = ([x, y], z, size, w, { well, c, mid }, h = 0.06) => [
  cut(plus(size + 0.03, w + 0.03), 0.014, well, [x, y, z + 0.004], { e: 0.004, f: 'matte' }), cut(plus(size, w), h, c, [x, y, z + h / 2 + 0.004], { e: 0.014, f: 'gloss' }), ring([w * 0.22, 0.006], mid, [x, y, z + h + 0.004]),
  ...range(4, (i) => { const a = i * 90, t = size * 0.35; return cut([[-0.02, -0.013], [0.02, -0.013], [0, 0.02]], 0.008, mid, [r4(x - t * sin(a / deg)), r4(y + t * cos(a / deg)), z + h + 0.005], { e: 0.002, r: [0, 0, a] }); }),
];
const capsule = ([x, y], z, w, h, a, c, rim) => [cut(oblong(w + 0.026, h + 0.026, (h + 0.026) / 2.02), 0.012, rim, [x, y, z + 0.004], { e: 0.004, r: [0, 0, a], f: 'matte' }), cut(oblong(w, h, h / 2.02), 0.05, c, [x, y, z + 0.022], { e: 0.014, r: [0, 0, a], f: 'satin' })];
const screws = (spots, z, c, hi) => spots.flatMap(([x, y]) => [cyl([0.026, 0.026, 0.012, 0.003], c, [x, y, z - 0.002], { ...facing, m: x ? 1 : undefined, f: 'matte' }), ring([0.028, 0.005], hi, [x, y, z - 0.005], { m: x ? 1 : undefined })]);
/** Its cable: out of the top, over, down behind and round to a plug standing beside it (`s`: on which side). */
const lead = (top, s, c, [px, py, pz]) => [
  ...range(3, (i) => cyl([0.042 - i * 0.005, 0.045 - i * 0.005, 0.03, 0.008], c, [0, top + 0.012 + i * 0.034, 0], { f: 'rubber' })),
  tube([[0, top, 0], [0, top + 0.16, -0.01], [0.05 * s, top + 0.24, -0.1], [0.2 * s, top + 0.16, -0.24], [0.42 * s, 0.62, -0.36], [0.76 * s, 0.24, -0.46], [1.06 * s, 0.1, -0.44], [px + 0.02 * s, 0.075, pz - 0.5], [px, py, pz - 0.2]], [0.024, 0.024], c, { f: 'rubber' }),
];
/** The older console's plug, lying, its seven holes to the front: a block with one corner cut off. */
const plugNes = (c, hi, at, turnBy) => pose([
  cut(rounded([[-0.15, 0, 0.02], [0.15, 0, 0.02], [0.15, 0.13, 0.02], [0.08, 0.2, 0.02], [-0.15, 0.2, 0.02]]), 0.24, c, [0, 0, 0], { e: 0.02 }), cut(rounded([[-0.125, 0.022, 0.012], [0.125, 0.022, 0.012], [0.125, 0.122, 0.012], [0.07, 0.178, 0.012], [-0.125, 0.178, 0.012]]), 0.13, hi, [0, 0, 0.16], { e: 0.01 }),
  ...[[-0.075, 0.13], [-0.015, 0.13], [0.045, 0.13], [-0.075, 0.07], [-0.025, 0.07], [0.025, 0.07], [0.075, 0.07]].map(([x, y]) => cut(circle(0.017, 12), 0.008, '08090b', [x, y, 0.226], { e: 0.002, f: 'matte' })),
  ...range(4, (i) => box([0.2, 0.01, 0.014, 0.004], hi, [-0.02, 0.202, 0.05 - i * 0.036])), box([0.12, 0.11, 0.1, 0.03], c, [0, 0.1, -0.14]),
], [0, turnBy, 0], at);
/** The later console's: wide, round at one end, three holes and four. */
const plugSnes = (c, hi, at, turnBy) => pose([
  box([0.56, 0.2, 0.26, 0.05], c, [0, 0.1, 0]), cut(rounded([[-0.24, 0.022, 0.02], [0.18, 0.022, 0.05], [0.24, 0.09, 0.05], [0.18, 0.168, 0.05], [-0.24, 0.168, 0.02]]), 0.16, hi, [0, 0, 0.17], { e: 0.012 }), box([0.009, 0.12, 0.006, 0.002], '08090b', [-0.053, 0.095, 0.251]),
  ...range(7, (i) => [cut(circle(0.024, 16), 0.008, '7b7f88', [-0.19 + i * 0.054 + (i > 2 ? 0.026 : 0), 0.095, 0.25], { e: 0.002 }), cut(circle(0.016, 14), 0.008, '08090b', [-0.19 + i * 0.054 + (i > 2 ? 0.026 : 0), 0.095, 0.254], { e: 0.002, f: 'matte' })]).flat(),
  ...[0.05, -0.02].map((z) => box([0.36, 0.01, 0.016, 0.004], hi, [0, 0.202, z])), box([0.16, 0.12, 0.12, 0.035], c, [0, 0.1, -0.16]),
], [0, turnBy, 0], at);

/** The two dogbones share their idea, not their form: [outline, places] are each one's own. */
function dogbone({ half, D, field, sel, B, A, band: [bandW, bandAt], thick: F, seamZ, c, back, pale, line, pad, small, face, faceRim, dish, cable, plug, s, plugAt, plugTurn, holes }) {
  const o = dense(even(half)), top = half[0][1], z = F, slant = Math.atan2(A[1] - B[1], A[0] - B[0]) * deg;
  // The ledge round A and B: from a round end below B up to the pad's right edge.
  const long = 1.4, ledge = swung(rounded([[-bandW * 0.62, -bandW / 2, bandW / 2.02], [long, -bandW / 2], [long, bandW / 2], [-bandW * 0.62, bandW / 2, bandW / 2.02]]), slant, bandAt);
  return {
    parts: [
      cut(o, F + seamZ, c, [0, 0, (F - seamZ) / 2], { e: 0.055, f: 'satin' }), cut(o, F * 2 - 0.07, back, [0, 0, -0.035], { e: 0.075, f: 'satin' }), cut(inset(o, -0.003), 0.01, line, [0, 0, -seamZ], { e: 0.003, f: 'matte' }), flat(inset(o, 0.06), c, F - 0.0015),
      turn([[0, 0], [field + 0.012, 0], [field, 0.01], [field - 0.02, 0.014], [0, 0.014]], pale, [...D, z - 0.003], { ...facing, f: 'satin' }), ...cross(D, z + 0.011, pad.size, pad.w, pad),
      cut(clipped(inset(o, 0.06), ledge), 0.018, pale, [0, 0, z + 0.006], { e: 0.007, f: 'satin' }),
      ...sel.flatMap((q) => capsule(q, z, small.w, small.h, small.a, small.c, line)),
      ...button(B, z + 0.018, face.r, face.c, faceRim, { dish, h: 0.06, j: 0 }), ...button(A, z + 0.018, face.r, face.c, faceRim, { dish, h: 0.06, j: 1 }),
      // Behind: screws, ribs for the fingers.
      flat(inset(o, 0.08), back, -F + 0.0005), ...screws(holes, -F, '55575e', line), ...range(4, (i) => box([0.34, 0.012, 0.012, 0.004], line, [0, top * 0.5 - 0.07 + i * 0.045, -F - 0.004])),
      ...lead(top, s, cable, [plugAt[0], 0.1, plugAt[2]]), ...plugNes(...plug, plugAt, plugTurn),
    ],
    joints: [press('Press the left button', 0.025), press('Press the right button', 0.025)], view: [-0.35 * s, 0.18],
  };
}
/** Tomee: deep, two great round ends and a narrow waist; white, black cross, red buttons with hollow tops. */
const tomee = () => dogbone({
  half: [[0, 0.83], [0.13, 0.83], [0.24, 0.848], [0.35, 0.9], [0.47, 0.948], [0.59, 0.958], [0.74, 0.92], [0.88, 0.815], [0.97, 0.66], [1.0, 0.48], [0.97, 0.3], [0.88, 0.145], [0.74, 0.038], [0.59, 0], [0.46, 0.012], [0.34, 0.06], [0.23, 0.108], [0.12, 0.125], [0, 0.125]],
  D: [-0.56, 0.48], field: 0.29, sel: [[-0.105, 0.44], [0.125, 0.44]], B: [0.43, 0.4], A: [0.68, 0.545], band: [0.34, [0.43, 0.4]], thick: 0.19, seamZ: 0.055,
  c: 'e9e8e8', back: 'f6f6f8', pale: 'f3f2f3', line: 'b9b6b0', pad: { size: 0.36, w: 0.125, well: '9b9a9c', c: '2f343c', mid: '6a727e' }, small: { w: 0.17, h: 0.052, a: 34, c: '2f343c' },
  face: { r: 0.088, c: 'c81e3c' }, faceRim: 'b9b4b6', dish: 1, cable: '3c3f47', plug: ['4a4d56', '63676f'], s: 1, plugAt: [1.2, 0, 0.12], plugTurn: 18, holes: [[0.6, 0.72], [0.6, 0.22], [0, 0.66]],
});
/** Old Skool: longer and thinner, a broad waist, all pale grey; a grey cross, violet-blue buttons with flat tops. */
const oldSkool = () => dogbone({
  half: [[0, 0.752], [0.16, 0.752], [0.28, 0.768], [0.4, 0.812], [0.5, 0.846], [0.6, 0.862], [0.73, 0.845], [0.86, 0.78], [0.955, 0.675], [1.0, 0.545], [1.0, 0.41], [0.97, 0.275], [0.895, 0.145], [0.78, 0.05], [0.65, 0.006], [0.53, 0], [0.42, 0.03], [0.32, 0.07], [0.2, 0.094], [0, 0.094]],
  D: [-0.585, 0.43], field: 0.25, sel: [[-0.125, 0.385], [0.105, 0.385]], B: [0.44, 0.372], A: [0.695, 0.482], band: [0.29, [0.44, 0.372]], thick: 0.15, seamZ: 0.02,
  c: 'b3b2c2', back: 'a5a4b5', pale: 'c0bfcd', line: '828191', pad: { size: 0.36, w: 0.13, well: '4c4b57', c: '737280', mid: '4a4954' }, small: { w: 0.155, h: 0.056, a: 32, c: '6f6e7b' },
  face: { r: 0.089, c: '3a419c' }, faceRim: '787786', dish: 0, cable: '33353d', plug: ['3f424a', '5b5f68'], s: -1, plugAt: [-1.2, 0, 0.12], plugTurn: -18, holes: [[0.62, 0.66], [0.62, 0.2], [0.3, 0.43]],
});

/** ClassicPad: straight along the top, a dark face set in a pale rim, long shoulder buttons, two blues. */
function classicPad() {
  const F = 0.15, z = F + 0.004, c = 'a8abac', rim = 'b6b9ba', plate = '64676d', line = '777a7c', black = '26282d';
  const half = [[0, 0.92], [0.3, 0.92], [0.5, 0.918], [0.68, 0.892], [0.84, 0.806], [0.95, 0.67], [1.0, 0.48], [0.97, 0.29], [0.87, 0.13], [0.72, 0.03], [0.56, 0], [0.43, 0.018], [0.33, 0.068], [0.23, 0.104], [0.1, 0.112], [0, 0.112]];
  const o = dense(even(half)), D = [-0.56, 0.475], C = [0.57, 0.475];
  const at = (a, b) => [C[0] + a * 0.155, C[1] + b * 0.155];
  return {
    parts: [
      cut(o, F * 2 - 0.04, c, [0, 0, 0.02], { e: 0.05, f: 'satin' }), cut(o, F * 1.4, c, [0, 0, -F * 0.42], { e: 0.07, f: 'satin' }), cut(inset(o, -0.003), 0.01, line, [0, 0, -0.03], { e: 0.003, f: 'matte' }), cut(inset(o, 0.06), 0.014, plate, [0, 0, F], { e: 0.004, f: 'matte' }), flat(inset(o, 0.066), plate, F + 0.0065, 'matte'), flat(inset(o, 0.075), c, -F * 1.12 + 0.0005),
      cut(plus(0.42, 0.19, 0.03), 0.014, rim, [...D, z + 0.004], { e: 0.004 }), ...cross(D, z + 0.008, 0.34, 0.116, { well: '3a3c42', c: black, mid: '5f636c' }),
      // Select and start, in one pale surround.
      cut(oblong(0.43, 0.1, 0.049), 0.014, rim, [0.015, 0.475, z + 0.004], { e: 0.004 }), ...[-0.095, 0.125].map((x) => cut(oblong(0.165, 0.058, 0.028), 0.05, black, [x, 0.475, z + 0.022], { e: 0.014, f: 'gloss' })),
      ...[[0, 1, '62b8f2'], [1, 0, '2b3cb0'], [0, -1, '2b3cb0'], [-1, 0, '62b8f2']].flatMap(([a, b, k], i) => button(at(a, b), z + 0.002, 0.083, k, rim, { h: 0.062, j: i ? undefined : 0 })),
      // Shoulders: long, proud of the top edge, following its round.
      ...[1, -1].map((s) => ({ ...tube([[0.3, 0.915, 0], [0.46, 0.925, 0], [0.62, 0.905, 0], [0.76, 0.853, 0]].map(([x, y]) => [x * s, y, -0.02]), [0.046, 0.046], rim, { w: 1.6 }), j: s > 0 ? 1 : 2 })),
      // Behind: five deep holes for the screws, as in the photo.
      ...screws([[0.4, 0.76], [0.8, 0.4], [0, 0.22]], -F * 1.12, '3f4247', line),
      ...lead(0.92, -1, '3a3c43', [-1.26, 0.1, 0.12]), ...plugSnes('34363d', '4a4d56', [-1.26, 0, 0.12], -14),
    ],
    joints: [press('Press the top button', 0.025), { label: 'Press the right shoulder', to: [0, -0.022, 0], press: 1 }, { label: 'Press the left shoulder', to: [0, -0.022, 0], press: 1 }], view: [0.35, 0.2],
  };
}

/* ---------- The joystick. 1 = 50 mm. ---------- */
function joystick() {
  const top = '3a3c42', low = '2f3136', edge = '5a5e67', dark = '1b1c20', H = 0.66, S = 0.9, B = [-0.62, -0.62], R = 0.68;
  const slab = (s, r) => oblong(s * 2, s * 2, r);
  // A disc with a tongue that runs out under the red button.
  const collar = [...range(33, (i) => { const a = (225 + 30 + (i / 32) * 300) / deg; return [R * cos(a), R * sin(a)]; }), ...range(9, (i) => { const a = (225 - 62 + (i / 8) * 124) / deg; return [B[0] + 0.19 * cos(a), B[1] + 0.19 * sin(a)]; })];
  const hex = (r) => circle(r, 6, [0, 0], PI / 6);
  return {
    parts: [
      plan(slab(S - 0.035, 0.1), 0.2, low, [0, 0.1, 0], { e: 0.02, f: 'satin' }), plan(slab(S - 0.004, 0.11), 0.34, low, [0, 0.31, 0], { e: 0.02, f: 'satin' }), plan(slab(S, 0.11), 0.17, top, [0, H - 0.085, 0], { e: 0.05, f: 'satin' }), plan(slab(S + 0.001, 0.112), 0.012, dark, [0, H - 0.172, 0], { e: 0.003, f: 'matte' }),
      // The flat of the lid.
      plan(slab(S - 0.055, 0.08), 0.004, top, [0, H - 0.0005, 0], { e: 0, f: 'satin' }),
      // Its upper edge catches the light.
      plan(slab(S - 0.022, 0.1), 0.01, edge, [0, H - 0.011, 0], { h: [slab(S - 0.04, 0.09)], e: 0.003, f: 'satin' }),
      plan(collar, 0.024, '2b2d32', [0, H + 0.004, 0], { e: 0.006, f: 'satin' }), ring([R - 0.02, 0.008], edge, [0, H + 0.014, 0], facing), ring([R - 0.13, 0.009], edge, [0, H + 0.014, 0], facing),
      ...range(28, (i) => { const a = i * (360 / 28) + 6.4; return box([0.085, 0.012, 0.03, 0.004], '6a6e78', [r4((R - 0.075) * cos(a / deg)), H + 0.018, r4(-(R - 0.075) * sin(a / deg))], { r: [0, a + 90, 0] }); }),
      // The rubber boot, ring on ring.
      cyl([0.5, 0.52, 0.02, 0.006], dark, [0, H + 0.014, 0], { f: 'rubber' }), ...range(4, (i) => ring([0.47 - i * 0.085, 0.034], '43464d', [0, H + 0.035 + i * 0.038, 0], { r: FACE, f: 'satin' })), turn([[0, 0], [0.5, 0], [0.24, 0.14], [0, 0.14]], dark, [0, H + 0.01, 0], { f: 'rubber' }),
      ...joined([
        turn([[0, 0], [0.225, 0], [0.215, 0.04], [0.16, 0.1], [0, 0.1]], '3f4249', [0, H + 0.13, 0]), plan(hex(0.178), 1.2, '3f4249', [0, H + 0.76, 0], { e: 0.02, f: 'satin' }),
        // Light along its six edges.
        ...hex(0.172).map(([x, z]) => cyl([0.009, 0.009, 1.15, 0.003], '6d717b', [x, H + 0.76, z])),
      ], 0),
      ring([0.137, 0.01], '17181b', [B[0], H + 0.018, B[1]], facing), { ...turn([[0, 0], [0.125, 0], [0.125, 0.06], [0.115, 0.078], [0.09, 0.08], [0.06, 0.068], [0, 0.062]], 'e24a26', [B[0], H + 0.012, B[1]], { f: 'gloss' }), j: 1 },
      ...[[-0.68, -0.68], [0.68, -0.68], [-0.68, 0.68], [0.68, 0.68]].map(([x, z]) => cyl([0.08, 0.08, 0.02, 0.005], '6a6e78', [x, 0.002, z], { f: 'rubber' })),
      // The notch at the foot behind, the cable, and the plug with its nine holes.
      box([0.3, 0.16, 0.05, 0.02], '101114', [0.5, 0.1, -S + 0.03]), tube([[0.5, 0.08, -0.84], [0.52, 0.07, -1.06], [0.76, 0.06, -1.24], [1.08, 0.055, -1.1], [1.26, 0.055, -0.6], [1.28, 0.055, -0.1], [1.27, 0.075, 0.3], [1.25, 0.1, 0.56]], [0.036, 0.036], '4a4d56', { f: 'rubber' }),
      ...pose([
        ...range(3, (i) => cyl([0.055, 0.055, 0.03, 0.008], '43464d', [0, 0.1, -0.29 + i * 0.045], facing)), plan(rounded([[-0.08, -0.17, 0.02], [0.08, -0.17, 0.02], [0.19, -0.03, 0.03], [0.19, 0.17, 0.02], [-0.19, 0.17, 0.02], [-0.19, -0.03, 0.03]]), 0.2, '3f4249', [0, 0.1, 0], { e: 0.03, f: 'satin' }),
        ...range(4, (i) => box([0.2, 0.012, 0.02, 0.005], '6a6e78', [0, 0.202, 0.1 - i * 0.045])), cut(rounded([[-0.155, 0.155, 0.02], [-0.13, 0.045, 0.02], [0.13, 0.045, 0.02], [0.155, 0.155, 0.02]]), 0.14, '5b5f68', [0, 0, 0.22], { e: 0.01 }),
        ...range(9, (i) => cut(circle(0.0115, 12), 0.008, '08090b', [(i < 5 ? -0.1 + i * 0.05 : -0.075 + (i - 5) * 0.05), i < 5 ? 0.125 : 0.077, 0.291], { e: 0.002, f: 'matte' })),
      ], [0, 10, 0], [1.29, 0, 0.8]),
    ],
    joints: [{ label: 'Tilt the stick', at: [0, H + 0.08, 0], axis: [1, 0, -0.6], by: 15, press: 1 }, { label: 'Press the button', to: [0, -0.035, 0], press: 1 }], view: [0.42, 0.5],
  };
}

/* ---------- The memory card. 1 = 40 mm. It stands on its round end, contacts up. ---------- */
function memoryCard() {
  const c = 'f1f0f6', side = 'e4e3ec', line = 'aeacba', H = 1.24, T = 0.19;
  const shape = rounded([[-0.5, 0, 0.24], [0.5, 0, 0.24], [0.5, H, 0.05], [-0.5, H, 0.05]]), thumb = [0, 0.29], pit = circle(0.25, 40, thumb);
  const face = (z) => cut(shape, 0.05, c, [0, 0, z], { e: 0.014, f: 'satin' });
  return {
    parts: pose([
      // The front has a round hollow for the thumb; the pit's floor lies behind it.
      cut(shape, 0.05, c, [0, 0, T / 2 - 0.025], { h: [pit], e: 0.014, f: 'satin' }), turn([[0, -0.01], [0.254, -0.01], ...range(12, (i) => { const q = ((12 - i) / 12) * 0.254; return [r4(q), r4(0.02 * (q / 0.254) ** 2)]; }), [0, 0]], 'e9e8f1', [...thumb, T / 2 - 0.022], { ...facing, f: 'satin' }), cut(inset(shape, 0.017), 0.004, c, [0, 0, T / 2 - 0.0005], { h: [pit], e: 0, f: 'satin' }), flat(inset(shape, 0.017), c, -T / 2 + 0.0005), ring([0.25, 0.005], 'c9c7d3', [...thumb, T / 2 - 0.003]),
      face(-T / 2 + 0.025), cut(clipped(inset(shape, 0.006), [[-1, -1], [1, -1], [1, H - 0.17], [-1, H - 0.17]]), T - 0.06, side, [0, 0, 0], { e: 0.004 }), box([0.13, 0.2, T - 0.04, 0.01], side, [0.428, H - 0.103, 0], { m: 1 }),
      cut(inset(shape, -0.002), 0.008, line, [0, 0, 0], { h: [inset(shape, 0.02)], e: 0.002, f: 'matte' }),
      // The slot: a green board with its gold contacts, seen from above.
      box([0.7, 0.17, 0.03, 0.004], '1f7a4a', [0, H - 0.1, -0.038], { f: 'satin' }), ...range(8, (i) => box([0.05, 0.13, 0.012, 0.003], 'e0b04a', [-0.29 + i * 0.083, H - 0.082, -0.02], { f: 'metal' })), 
      // Which way in: a flat arrow; ribs behind.
      cut([[-0.11, -0.025], [0.11, -0.025], [0, 0.03]], 0.01, 'c9c7d3', [0, H - 0.1, T / 2 + 0.001], { e: 0.003 }),
      ...range(6, (i) => box([0.5, 0.018, 0.014, 0.006], 'd0cedb', [0, 0.22 + i * 0.05, -T / 2 - 0.002])),
    ], [0, 0, 0]),
    view: [-0.45, 0.6],
  };
}

/* ---------- The keyboard. 1 = 100 mm; a key's pitch is 19.05 mm. Built flat, then set on its feet. ---------- */
const U = 0.1905;
const sum = (l) => l.reduce((a, b) => a + b, 0);
/** Keys in a row from `x`; a negative width is a gap. */
const row = (list, x, z) => list.flatMap((w, i) => (w < 0 ? [] : [[x + sum(list.slice(0, i).map(Math.abs)) + w / 2, z + 0.5, w]]));
const ones = (n) => range(n, () => 1);
export function famicom({ cream = 'e9e1d1', white = 'f1ebdd', red = '762029', deepRed = '5c1820', gold = 'd9b476', welled = 'd3ccbe', hot = red, pair = '2f3035', band = red } = {}) {
  const black = '2f3035', T = 0.17, y = T + 0.01;
  const W = 19.8 * U, D = 8.87 * U, x0 = -W / 2 + 0.75 * U, z0 = -D / 2, X = (k) => x0 + k * U, Z = (k) => z0 + k * U;
  const F = 1.8, M = 3.12, dark = (k) => (k ? red : white);
  const keys = [
    ...row([1, -1, ...ones(4), -0.5, ...ones(4), -0.5, ...ones(4)], 0, F).map((k, i) => [...k, i ? white : hot]), ...row(ones(3), 15.3, F).map((k) => [...k, red]),
    ...[[...ones(13), 2], [1.5, ...ones(12), 1.5], [1.75, ...ones(11), 2.25], [2.25, ...ones(10), 2.75]].flatMap((l, r) => row(l, 0, M + r).map((k, i) => [...k, dark((i === 0 && r) || (i === l.length - 1 && r !== 1))])),
    ...row([1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25], 0, M + 4).map((k, i) => [...k, i === 3 ? white : i === 5 || i === 6 ? pair : red]),
    ...[0, 1].flatMap((r) => row(ones(3), 15.3, M + r).map((k) => [...k, red])), ...row([1], 16.3, M + 3).map((k) => [...k, black]), ...row(ones(3), 15.3, M + 4).map((k) => [...k, black]),
  ];
  const cap = ([k, z, w, c]) => box([r4(w * U - 0.018), 0.125, U - 0.018, 0.03], c, [r4(X(k)), y + 0.075, r4(Z(z))], { f: 'satin' });
  const well = (a, b, p, q) => plan(oblong((b - a) * U + 0.05, (q - p) * U + 0.05, 0.03), 0.012, welled, [X((a + b) / 2), y - 0.003, Z((p + q) / 2)], { e: 0.004, f: 'matte' });
  const knob = (k, a) => [cyl([0.083, 0.088, 0.1, 0.014], black, [X(k), y + 0.05, Z(1.08)], { f: 'satin' }), box([0.022, 0.016, 0.12, 0.005], white, [X(k) - 0.02 * sin(a / deg), y + 0.1, Z(1.08) - 0.02 * cos(a / deg)], { r: [0, a, 0] })];
  const deck = [
    plan(oblong(W - 0.02, D - 0.02, 0.11), 0.12, deepRed, [0, 0.06, 0], { e: 0.03, f: 'satin' }), plan(oblong(W, D, 0.12), T - 0.04, cream, [0, 0.045 + (T - 0.04) / 2, 0], { e: 0.035, f: 'satin' }),
    well(0, 1, F, F + 1), well(2, 6, F, F + 1), well(6.5, 10.5, F, F + 1), well(11, 15, F, F + 1), well(15.3, 18.3, F, F + 1), well(0, 15, M, M + 5), well(15.3, 18.3, M, M + 2), well(15.3, 18.3, M + 4, M + 5), well(16.3, 17.3, M + 3, M + 4),
    ...keys.map(cap),
    // Above the keys: two dials, three round buttons, the dark red band with its gold line, the lamp.
    ...knob(0.35, 0), ...knob(1.42, 0), ...[2.5, 3.56, 4.62].map((k) => cyl([0.066, 0.07, 0.05, 0.012], black, [X(k), y + 0.024, Z(1.08)], { f: 'satin' })),
    plan(oblong(13.3 * U, 0.98 * U, 0.01), 0.014, band, [X(11.85), y, Z(1.1)], { e: 0.004, f: 'satin' }), box([6.6 * U, 0.008, 0.012, 0.003], gold, [X(8.6), y + 0.008, Z(1.42)], { f: 'metal' }),
    plan(oblong(0.98 * U, 0.088, 0.043), 0.02, black, [X(17.8), y + 0.012, Z(1.08)], { e: 0.006 }), cyl([0.031, 0.031, 0.02, 0.008], 'ff3b30', [X(18.08), y + 0.028, Z(1.08)], { f: 'glow' }),
    // Behind: the socket.
    box([0.12, 0.045, 0.02, 0.02], '17181b', [0.3, 0.055, -D / 2 + 0.008]), ...[-1, 1].map((s) => box([0.42, 0.026, 0.07, 0.01], black, [s * 1.4, -0.006, D / 2 - 0.14], { f: 'rubber' })),
  ];
  const a = 5, lift = (D / 2) * sin(a / deg) + 0.006;
  // The two great buttons on their own small block, a dark band between them; its lead and plug.
  const twins = [
    plan(oblong(1.5, 0.7, 0.03), 0.16, cream, [0, 0.09, 0], { e: 0.022, f: 'satin' }), plan(oblong(1.46, 0.66, 0.03), 0.03, black, [0, 0.012, 0], { e: 0.006 }), box([0.1, 0.17, 0.706, 0.012], black, [0, 0.092, 0], { f: 'satin' }),
    ...[-1, 1].flatMap((s, i) => [ring([0.292, 0.012], black, [s * 0.4, 0.172, 0], { r: FACE, f: 'satin' }), { ...turn([[0, 0], [0.283, 0], [0.283, 0.06], [0.27, 0.082], [0.24, 0.09], [0, 0.082]], hot, [s * 0.4, 0.17, 0], { f: 'satin' }), j: i }, cyl([0.034, 0.034, 0.01, 0.003], black, [s * 0.4 + 0.29, 0.171, 0.285])]),
    ...range(3, (i) => cyl([0.03 - i * 0.003, 0.032 - i * 0.003, 0.03, 0.008], '43464d', [0, 0.09, -0.365 - i * 0.034], facing)),
  ];
  const zPad = D / 2 + 0.62;
  return {
    parts: [
      ...pose(deck, [a, 0, 0], [0, lift, 0]), // The foot of the case: a wedge in dark red, and behind in it the four sockets for big buttons.
      cut([[-D / 2 + 0.05, 0], [D / 2 - 0.04, 0], [D / 2 - 0.04, 0.02 + D * sin(a / deg)], [-D / 2 + 0.05, 0.02]], W - 0.09, deepRed, [0, 0, 0], { r: [0, 90, 0], e: 0.012, f: 'satin' }), ...range(4, (i) => cyl([0.03, 0.03, 0.02, 0.004], '101114', [0.95 + i * 0.13, 0.09, -D / 2 + 0.034], { ...facing, f: 'matte' })),
      ...pose(twins, [0, 0, 0], [0, 0, zPad]),
      tube([[0, 0.09, zPad - 0.42], [0.06, 0.05, zPad - 0.5], [0.4, 0.028, zPad - 0.52], [0.86, 0.028, zPad - 0.44], [1.08, 0.028, zPad - 0.14], [1.24, 0.03, zPad + 0.06]], [0.02, 0.02], '43464d', { f: 'rubber' }), ...pose([cyl([0.032, 0.036, 0.16, 0.01], '43464d', [0, 0.036, 0], facing), cyl([0.016, 0.016, 0.13, 0.006], 'd9b257', [0, 0.036, 0.14], { ...facing, f: 'metal' })], [0, 40, 0], [1.29, 0, zPad + 0.12]),
    ],
    joints: [{ label: 'Press the left big button', to: [0, -0.04, 0], press: 1 }, { label: 'Press the right big button', to: [0, -0.04, 0], press: 1 }], view: [-0.36, 0.78],
  };
}

/* ---------- Boxed games. The front of the box is z = 0; its cover is built up on it. 1 = about 100 mm. ---------- */
export const BW = 1.3, BH = 1.76, BD = 0.26;
export const carton = (c, edge) => [box([BW, BH, BD, 0.012], c, [0, BH / 2, -BD / 2], { f: 'satin' }), ...[1, -1].map((s) => box([0.008, BH - 0.03, 0.008, 0.002], edge, [s * (BW / 2 - 0.004), BH / 2, 0])), box([BW - 0.05, 0.006, 0.01, 0.002], edge, [0, BH + 0.001, -0.03]), box([BW - 0.05, 0.008, 0.008, 0.002], edge, [0, BH - 0.004, -BD]), box([BW - 0.05, 0.01, 0.006, 0.002], edge, [0, 0.05, -BD - 0.001])];
/** The window of the second maker's boxes: three frames, one in another. */
const WIN = { w: 1.04, h: 1.32, y: 0.94 };
const frames = (list) => list.map(([c, out, z], i) => { const inner = i < list.length - 1 ? list[i + 1][1] - 0.004 : 0, k = (d) => oblong(WIN.w + d * 2, WIN.h + d * 2, 0.05 + d, [0, WIN.y]); return cut(k(out), 0.03, c, [0, 0, z], { h: [k(inner)], e: 0.006, f: 'satin' }); });
const inWindow = (d = 0) => [[-WIN.w / 2 - d, WIN.y - WIN.h / 2 - d], [WIN.w / 2 + d, WIN.y - WIN.h / 2 - d], [WIN.w / 2 + d, WIN.y + WIN.h / 2 + d], [-WIN.w / 2 - d, WIN.y + WIN.h / 2 + d]];
export const sheet = (pts, d, c, z, o) => cut(pts, d, c, [0, 0, z], { e: min(0.006, d / 3), f: 'matte', ...o });
/** Its cartridge: grips at both sides below the middle, a wider foot. */
const cartIntv = (at, turnBy) => pose([
  cut(rounded([[-0.3, 0.1], [0.3, 0.1], [0.3, 0.8, 0.02], [-0.3, 0.8, 0.02]]), 0.15, '3a3c43', [0, 0, 0], { e: 0.014, f: 'satin' }), rise([[0, 0.33, 0.1, -0.1, 12], [0.1, 0.33, 0.1, -0.1, 12], [0.15, 0.3, 0.076, -0.076, 12]], '3a3c43', { f: 'satin' }),
  ...[1, -1].flatMap((z) => range(5, (i) => box([0.17, 0.024, 0.018, 0.006], '5b5f69', [0.215, 0.18 + i * 0.043, z * 0.076], { m: 1 }))), ...[1, -1].map((z) => box([0.56, 0.01, 0.01, 0.003], '5b5f69', [0, 0.785, z * 0.072])), box([0.5, 0.016, 0.06, 0.004], '08090b', [0, 0.798, 0]), ...range(10, (i) => box([0.028, 0.012, 0.03, 0.002], 'd9b257', [-0.2 + i * 0.0445, 0.804, 0], { f: 'metal' })),
], [0, turnBy, 0], at);
/** The other console's: shoulders with fine teeth at the top, a step above the smooth foot. */
export const cartColeco = (at, turnBy) => pose([
  cut(rounded([[-0.31, 0, 0.012], [0.31, 0, 0.012], [0.31, 0.6], [0.345, 0.64], [0.345, 0.84, 0.03], [-0.345, 0.84, 0.03], [-0.345, 0.64], [-0.31, 0.6]]), 0.17, '3f4148', [0, 0, 0], { e: 0.014, f: 'satin' }),
  ...range(5, (i) => box([0.022, 0.022, 0.15, 0.006], '5b5f69', [0.35, 0.665 + i * 0.036, 0], { m: 1 })), ...[1, -1].flatMap((z) => [box([0.62, 0.014, 0.014, 0.004], '6a6e78', [0, 0.2, z * 0.085]), flat(oblong(0.58, 0.56, 0.01, [0, 0.5]), '3f4148', z * 0.0845), ...range(3, (i) => box([0.3, 0.012, 0.012, 0.004], '5b5f69', [0, 0.06 + i * 0.04, z * 0.085]))]),
], [0, turnBy, 0], at);

/** A rocket, nose up, as long as 1 before `k`. */
const rocket = (k, turns, at) => {
  const red = 'd8263a', deep = '9c1428', body = [[0, 0.1], [0.075, 0.1], [0.115, 0.22], [0.135, 0.42], [0.128, 0.6], [0.1, 0.78], [0.055, 0.92], [0.016, 1], [0, 1.0]].map(([r, y]) => [r * k, y * k]);
  const shine = (a) => tube([[0.132, 0.4], [0.131, 0.56], [0.106, 0.76], [0.06, 0.915]].map(([r, y]) => [r * k * sin(a), y * k, r * k * cos(a)]), [0.009 * k, 0.005 * k], 'ffd9dc', { f: 'gloss' });
  const fin = [[0.06, 0.26], [0.15, 0.2], [0.25, 0.02], [0.24, -0.1], [0.18, -0.02], [0.07, 0.08]].map((p) => p.map((v) => v * k));
  return pose([
    turn(body, red, [0, 0, 0], { f: 'gloss' }), turn([[0.1, 0.2], [0.126, 0.24], [0.138, 0.36], [0.122, 0.37], [0.1, 0.2]].map(([r, y]) => [r * k, y * k]), 'c9ccd4', [0, 0, 0], { f: 'metal' }), turn([[0, 0], [0.085, 0], [0.06, 0.12], [0, 0.12]].map(([r, y]) => [r * k, y * k]), '34363d', [0, 0, 0]),
    ...[-0.5, 0.1, 0.7].map(shine), ...range(4, (i) => cut(fin, 0.03 * k, i % 2 ? deep : red, [0, 0, 0], { e: 0.008 * k, f: 'gloss', r: [0, i * 90 + 30, 0] })), ...range(2, (i) => cyl([0.03 * k, 0.045 * k, 0.24 * k, 0.01 * k], deep, [(i ? 1 : -1) * 0.15 * k, 0.24 * k, 0.05 * k], { f: 'gloss' })),
  ], turns, at);
};
export const burst = ([x, y], z, r, tint = 'ffe23a', n = 13) => [sheet(range(n * 2, (i) => { const a = (i * PI) / n + 0.2, q = r * (i % 2 ? 0.42 : 0.82 + 0.18 * sin(i * 2.4)); return [r4(x + q * cos(a)), r4(y + q * sin(a))]; }), 0.024, tint, z, { f: 'glow' }), sheet(star(r * 0.46, r * 0.26, 9).map(([a, b]) => [a + x, b + y]), 0.024, 'fffbe6', z + 0.018, { f: 'glow' })];

function astro() {
  const sky = ['3a4fa8', '3f5fb6', '4274c2', '418ccd', '3fa4d6', '42bcdf', '55cfe4'], lo = WIN.y - WIN.h / 2, S = [0.2, 1.43, 0.26];
  const trail = (pts, t = 0.011) => tube(pts, [t, t * 0.6], 'ffe93a', { f: 'glow' });
  const port = (a) => { const x = 0.31 * sin(a / deg), z = 0.31 * cos(a / deg); return pose([cyl([0.06, 0.064, 0.05, 0.01], '1b1c20', [0, 0, 0], facing), turn([[0, 0], [0.046, 0], [0.04, 0.02], [0, 0.032]], 'ff8a2e', [0, 0, 0.022], { ...facing, f: 'gloss' })], [18, a, 0], [x, -0.012, z]); };
  const saucer = pose([
    turn([[0, -0.085], [0.2, -0.085], [0.27, -0.06], [0.37, -0.005], [0.385, 0.012], [0.36, 0.035], [0.22, 0.075], [0, 0.085]], 'd8263a', [0, 0, 0], { f: 'gloss' }), turn([[0, 0], [0.235, 0], [0.225, -0.02], [0, -0.03]], '17181b', [0, -0.074, 0]), ...[0.2, 0.145, 0.09].map((r) => ring([r, 0.011], '7fe3ee', [0, -0.102, 0], { r: FACE, f: 'glow' })), cyl([0.045, 0.045, 0.03, 0.008], '7fe3ee', [0, -0.108, 0], { f: 'glow' }),
    ring([0.384, 0.012], '17181b', [0, 0.012, 0], facing), ...[-58, -6, 48].flatMap(port), ...range(9, (i) => { const a = -36 + i * 9 + (i > 4 ? 8 : 0); return box([0.024, 0.02, 0.02, 0.004], 'ffe23a', [0.366 * sin(a / deg), 0.034, 0.366 * cos(a / deg)], { r: [0, a, 0], f: 'glow' }); }),
    turn([[0, 0], [0.15, 0], [0.12, 0.06], [0.05, 0.09], [0, 0.092]], 'b81c30', [0, 0.075, 0], { f: 'gloss' }), ...[0, 120, 240].map((a) => tube([[0.3 * sin(a / deg), 0.04, 0.3 * cos(a / deg)], [0.42 * sin(a / deg), -0.07, 0.42 * cos(a / deg)]], [0.018, 0.004], '2b2d33')),
  ], [-30, 0, 0]);
  return {
    parts: [
      ...carton('4b3a9c', '6f5fc4'), ...frames([['df2436', 0.062, 0.012], ['f6f3f4', 0.036, 0.016], ['b8469e', 0.022, 0.02]]),
      ...sky.map((c, i) => box([WIN.w + 0.02, 0.175, 0.012, 0.002], c, [0, WIN.y + WIN.h / 2 - 0.075 - i * 0.172, 0.004], { f: 'matte' })),
      // The ground: far peaks, orange earth, a wrecked machine on the left, a ridge on the right.
      sheet([[-0.2, lo], [-0.16, 0.5], [-0.05, 0.66], [-0.02, 0.56], [0.06, 0.6], [0.12, 0.53], [0.26, 0.55], [0.4, 0.5], [0.52, 0.52], [0.52, lo]], 0.03, '4a2130', 0.02), sheet([[-0.52, lo], [-0.52, 0.42], [-0.2, 0.43], [0.06, 0.48], [0.3, 0.44], [0.52, 0.46], [0.52, lo]], 0.05, 'd2612c', 0.035), sheet([[-0.1, lo], [0.05, 0.36], [0.25, 0.34], [0.45, 0.38], [0.52, 0.36], [0.52, lo]], 0.05, 'a8431f', 0.055), sheet([[0.24, lo], [0.32, 0.38], [0.42, 0.44], [0.48, 0.54], [0.52, 0.56], [0.52, lo]], 0.06, '5e2050', 0.075),
      ...pose([box([0.4, 0.12, 0.12, 0.014], '6e2456', [0, 0, 0]), box([0.3, 0.11, 0.12, 0.014], '84306a', [-0.03, 0.11, 0]), box([0.2, 0.1, 0.1, 0.012], '6e2456', [-0.06, 0.21, 0]), ...range(5, (i) => cyl([0.045, 0.045, 0.05, 0.01], '3e1634', [-0.16 + i * 0.08, -0.07, 0.05], facing)), tube([[0.05, 0.12, 0.03], [0.2, 0.22, 0.05], [0.31, 0.3, 0.06]], [0.022, 0.014], '84306a'), tube([[0.06, 0.2, 0], [0.14, 0.3, 0.02], [0.19, 0.37, 0.02]], [0.014, 0.008], '6e2456'), box([0.14, 0.02, 0.13, 0.005], 'a8488a', [-0.02, 0.172, 0])], [0, 0, 14], [-0.29, 0.48, 0.09]),
      ...burst([-0.42, 0.76], 0.05, 0.17), ...burst([-0.1, 0.375], 0.1, 0.15), ...burst([0.4, 0.6], 0.12, 0.17),
      ...pose(saucer, [0, 0, -24], S),
      trail([[0.1, 1.36, 0.22], [-0.1, 1.38, 0.13], [-0.34, 1.36, 0.1]]), trail([[0.02, 1.5, 0.14], [-0.28, 1.54, 0.08], [-0.5, 1.56, 0.05]]), trail([[-0.02, 1.36, 0.16], [-0.24, 1.26, 0.09], [-0.25, 1.0, 0.07], [-0.36, 0.86, 0.06]]), trail([[0.24, 1.3, 0.26], [0.29, 1.1, 0.12], [0.31, 0.98, 0.12]]), trail([[0.4, 1.32, 0.18], [0.46, 1.1, 0.1], [0.39, 0.86, 0.09], [0.4, 0.66, 0.1]]), trail([[0.08, 1.3, 0.2], [-0.02, 0.9, 0.08], [-0.1, 0.42, 0.1]], 0.008), trail([[-0.4, 1.42, 0.06], [-0.47, 1.2, 0.05], [-0.44, 1.12, 0.06]]),
      // Three rockets: one across the top, one coming down on the left, the great one in front.
      ...rocket(0.42, [0, 0, 94], [-0.13, 1.38, 0.1]), ...rocket(0.46, [0, 0, 200], [-0.46, 1.18, 0.11]), ...rocket(0.6, [12, 0, 164], [0.22, 0.99, 0.17]),
      ...cartIntv([0.98, 0, 0.12], -16),
    ],
    view: [-0.34, 0.14],
  };
}

function mancala() {
  const wood = 'e6bf8c', tilt = 36, C = [-0.045, 0.97], put = (pts) => swung(pts, tilt, C), bw = 0.62, X = 0.155, r = 0.106;
  // Along the board: v runs up it; the great cup is at its foot.
  const outline = clipped(put(rounded([[-bw / 2, -0.665, 0.09], [bw / 2, -0.665, 0.09], [bw / 2, 1.2], [-bw / 2, 1.2]])), inWindow(0.006));
  const cups = [[-X, -0.14], [X, -0.14], [-X, 0.112], [X, 0.112], [-X, 0.364], [X, 0.364]];
  const store = put(oblong(0.5, 0.28, 0.13, [0, -0.475])), holes = [...cups.map((q) => circle(r, 32, put([q])[0])), store];
  const blue = '2438b8', sea = '4f93b8', ice = 'd3e6ee', ruby = 'd8402a';
  const stone = (u, v, c, z = 0.052, q = 0.046) => { const [x, y] = put([[u, v]])[0]; return turn([[0, 0], [q * 0.7, 0.001], [q, 0.016], [q * 0.82, 0.033], [q * 0.4, 0.043], [0, 0.045]], c, [x, y, z], { ...facing, f: 'gloss' }); };
  const cell = 0.21;
  return {
    parts: [
      ...carton('8c8f22', 'b2b545'), ...frames([['1f9a4a', 0.062, 0.012], ['f7f7ee', 0.036, 0.016], ['f7e81e', 0.024, 0.02]]),
      // The woven mat: bands over and under by turns.
      box([WIN.w + 0.02, WIN.h + 0.02, 0.01, 0.002], '4a2208', [0, WIN.y, 0.003], { f: 'matte' }),
      ...range(5, (i) => range(7, (j) => { const [x, y] = [-0.42 + i * cell, WIN.y - 0.63 + j * cell], a = (i + j) % 2, w = cell / 3; return range(3, (k) => { const d = (k - 1) * w, l = cell / 2 - 0.003, [p, q] = [w / 2 - 0.004, a ? 0 : 1], at = q ? [x + d, y] : [x, y + d], tile = clipped(q ? [[at[0] - p, y - l], [at[0] + p, y - l], [at[0] + p, y + l], [at[0] - p, y + l]] : [[x - l, at[1] - p], [x + l, at[1] - p], [x + l, at[1] + p], [x - l, at[1] + p]], inWindow(0.008)); return tile.length < 3 ? [] : [sheet(tile, 0.018, (a ? ['c87828', 'b96a20', 'c27224'] : ['9a541c', '8a4816', '94501a'])[k], k === 1 ? 0.018 : 0.015, { e: 0.006, f: 'satin' })]; }); })).flat(3),
      cut(outline, 0.1, wood, [0, 0, 0.075], { h: holes, e: 0.012, f: 'satin' }), cut(inset(outline, 0.014), 0.004, wood, [0, 0, 0.1235], { h: holes, e: 0, f: 'satin' }), sheet(inset(outline, 0.01), 0.02, 'c08e58', 0.038),
      ...holes.map((h) => sheet(inset(h, -0.004), 0.012, 'c9965e', 0.048, { e: 0.003 })), ...cups.map((q) => ring([r + 0.001, 0.006], 'f3d6ab', [...put([q])[0], 0.125])),
      // The stones: a few in each cup, a heap in the great one.
      stone(-X, -0.14, sea), stone(X - 0.045, -0.115, blue), stone(X + 0.045, -0.125, ice), stone(X - 0.015, -0.19, sea), stone(-X + 0.01, 0.12, blue), stone(X - 0.035, 0.125, sea), stone(X + 0.045, 0.09, sea), stone(-X - 0.035, 0.385, ruby), stone(-X + 0.045, 0.39, ruby), stone(-X + 0.01, 0.31, sea), stone(X - 0.02, 0.38, blue), stone(X + 0.045, 0.33, ice),
      ...[[-0.18, -0.5, blue], [-0.13, -0.42, ruby], [-0.12, -0.57, blue], [-0.04, -0.46, blue], [-0.03, -0.58, sea], [0.05, -0.41, ice], [0.05, -0.53, blue], [0.13, -0.46, sea], [0.13, -0.58, blue], [0.19, -0.52, ice]].map(([u, v, c]) => stone(u, v + 0.025, c)), ...[[-0.08, -0.5, blue], [0.0, -0.52, ruby], [0.09, -0.49, blue]].map(([u, v, c]) => stone(u, v + 0.025, c, 0.092)),
      ...cartIntv([0.98, 0, 0.12], -16),
    ],
    view: [-0.34, 0.14],
  };
}

/** The red fighter from above: nose up, +z to the viewer. */
function fighter() {
  const red = 'e0472a', deep = 'a82c1c', dark = '17181b', steel = '4f8ea6', gold = 'd9b06a';
  const pod = [box([0.15, 0.34, 0.15, 0.03], red, [0.235, -0.06, 0.02], { f: 'satin' }), cut(circle(0.066, 6), 0.03, dark, [0.235, 0.112, 0.02], { r: FACE, e: 0.004, f: 'matte' }), cut(circle(0.078, 6), 0.02, deep, [0.235, 0.106, 0.02], { r: FACE, h: [circle(0.062, 6)], e: 0.003 }), ...[-0.16, -0.05, 0.05].map((y) => box([0.154, 0.008, 0.154, 0.003], deep, [0.235, y, 0.02])), box([0.05, 0.1, 0.02, 0.006], deep, [0.235, 0, 0.098])];
  const wing = cut([[0.28, 0.02], [0.4, -0.06], [0.66, -0.34], [0.66, -0.44], [0.5, -0.42], [0.28, -0.26]], 0.035, red, [0, 0, 0], { e: 0.01, f: 'satin' });
  return [
    rise([[-0.36, 0.1, 0.1, -0.07], [-0.1, 0.115, 0.13, -0.08], [0.14, 0.095, 0.11, -0.07], [0.4, 0.055, 0.055, -0.045], [0.6, 0.026, 0.024, -0.02], [0.68, 0.008, 0.006, -0.006]], red, { f: 'satin' }), box([0.05, 0.3, 0.03, 0.01], deep, [0, -0.2, 0.115]),
    // The canopy, gold in its white frame.
    rise([[0.02, 0.03, 0.12, 0.08], [0.08, 0.066, 0.158, 0.06], [0.18, 0.068, 0.158, 0.05], [0.3, 0.044, 0.105, 0.03], [0.35, 0.02, 0.07, 0.03]], '4a4022', { f: 'gloss' }), ...[-0.4, 0.4].map((a) => tube([[0.03 * a, 0.03, 0.125], [0.1 * a, 0.09, 0.16], [0.1 * a, 0.18, 0.16], [0.07 * a, 0.3, 0.108]], [0.006, 0.006], 'ffe9a0', { f: 'gloss' })), ...[1, -1].map((s) => tube([[0.03 * s, 0.015, 0.11], [0.072 * s, 0.09, 0.105], [0.073 * s, 0.19, 0.1], [0.047 * s, 0.31, 0.068], [0, 0.36, 0.06]], [0.011, 0.009], 'eef0f4')), tube([[-0.073, 0.12, 0.1], [-0.045, 0.12, 0.148], [0, 0.12, 0.166], [0.045, 0.12, 0.148], [0.073, 0.12, 0.1]], [0.008, 0.008], 'eef0f4'),
    // Two long blades beside the nose; the blue trunk behind.
    ...[1, -1].map((s) => rise([[-0.02, 0.05, 0.035, -0.035, 3, 0.15 * s], [0.2, 0.05, 0.034, -0.034, 3, 0.17 * s], [0.45, 0.034, 0.024, -0.024, 3, 0.165 * s], [0.64, 0.014, 0.012, -0.012, 3, 0.135 * s], [0.7, 0.004, 0.004, -0.004, 3, 0.12 * s]], red, { f: 'satin' })), ...[1, -1].map((s) => tube([[0.15 * s, 0.05, 0.036], [0.17 * s, 0.25, 0.034], [0.158 * s, 0.5, 0.022]], [0.006, 0.004], deep)), box([0.3, 0.12, 0.08, 0.02], steel, [0, 0.02, -0.02]),
    ...pod.map((q) => ({ ...q, m: 1 })), { ...wing, m: 1 }, tube([[0.4, -0.12, 0.02], [0.63, -0.37, 0.02]], [0.007, 0.007], deep, { m: 1 }), cyl([0.017, 0.02, 0.28, 0.004], gold, [0.67, -0.34, 0], { m: 1, f: 'metal' }),
    // Engines, fins.
    ...[1, -1].flatMap((s) => [cyl([0.075, 0.09, 0.26, 0.02], steel, [s * 0.11, -0.4, 0.02], { f: 'metal' }), cyl([0.092, 0.092, 0.06, 0.012], gold, [s * 0.11, -0.3, 0.02], { f: 'metal' }), cyl([0.07, 0.075, 0.03, 0.006], 'fff2a8', [s * 0.11, -0.53, 0.02], { f: 'glow' })]), cut([[-0.3, 0], [0.02, 0], [-0.2, 0.2], [-0.32, 0.22]], 0.026, red, [0.2, 0, 0.08], { r: [90, 0, 0].map((v, i) => (i === 0 ? v : i === 1 ? 65 : 90)), e: 0.006, m: 1, f: 'satin' }),
  ];
}
function spaceAcer() {
  const rect = [[-BW / 2 + 0.006, 0.006], [BW / 2 - 0.006, 0.006], [BW / 2 - 0.006, BH - 0.006], [-BW / 2 + 0.006, BH - 0.006]], sky = ['1a1850', '1f1e5e', '26266e', '2d2f80', '363a92', '4046a4'];
  const cloud = ([x, y], r, c, z, k, f = 'matte') => { const l = clipped(range(44, (i) => { const a = (i / 44) * 2 * PI, q = r * ((i % 2 ? 0.66 : 0.86) + 0.1 * sin(a * 3 + k) + 0.09 * sin(a * 7 + k * 2.3)); return [r4(x + q * cos(a)), r4(y + q * sin(a) * 0.8)]; }), rect); return sheet(l, 0.024, c, z, { f }); };
  const seeded = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const A = 128, K = 0.86, at = [-0.03, 0.64, 0.19], ship = pose(pose(place(fighter(), [0, 0, 0], K), [0, 12, 0]), [0, 0, A], at);
  const gun = (s) => pose(pose([box([0.01, 0.01, 0.01], 'ffffff', [0.67 * s * K, -0.19 * K, 0])], [0, 12, 0]), [0, 0, A], at)[0].at;
  const shot = (s, l) => { const [x, y, z] = gun(s), end = [x - l * sin(A / deg), y + l * cos(A / deg), 0.05]; return [tube([[x, y, z], [(x + end[0]) / 2, (y + end[1]) / 2, (z + end[2]) / 2], end], [0.009, 0.006], 'f1f53a', { f: 'glow' }), cut(star(0.075, 0.022, 8), 0.02, 'fff04a', [x, y, z], { e: 0.004, f: 'glow' })]; };
  return {
    parts: [
      ...carton('1d1b52', '4a4fae'), ...sky.map((c, i) => box([BW - 0.012, 0.296, 0.008, 0.002], c, [0, BH - 0.152 - i * 0.2912, 0.003], { f: 'matte' })),
      // Fire across the top and down the right; the bright way the ship has come.
      cloud([0.42, 1.52], 0.46, 'b3203a', 0.012, 1), cloud([-0.12, 1.66], 0.38, 'b3203a', 0.014, 3), cloud([0.44, 1.54], 0.37, 'f05a28', 0.026, 2, 'glow'), cloud([-0.1, 1.68], 0.29, 'f05a28', 0.028, 5, 'glow'), cloud([0.46, 1.58], 0.27, 'ffc531', 0.04, 4, 'glow'), cloud([-0.08, 1.7], 0.19, 'ffc531', 0.042, 1.6, 'glow'), cloud([0.5, 1.6], 0.15, 'fff3b0', 0.054, 2.6, 'glow'),
      sheet(clipped([[0.2, 0.86], [0.34, 0.7], [0.8, 1.2], [0.7, 1.5]], rect), 0.02, 'f0744a', 0.058, { f: 'glow' }), sheet(clipped([[0.22, 0.82], [0.32, 0.74], [0.8, 1.26], [0.74, 1.42]], rect), 0.02, 'ffe05a', 0.07, { f: 'glow' }),
      ...burst([0.43, 0.94], 0.1, 0.2, 'ff9a2a', 9),
      // Stars and red wreckage.
      ...range(34, (i) => { const [x, y] = [-0.6 + seeded() * 1.2, 0.08 + seeded() * 1.3], q = 0.005 + seeded() * 0.006; return i % 3 ? cut([[-q * 1.6, -q], [q * 1.8, -q * 0.6], [q * 0.3, q * 1.9]], 0.016, i % 2 ? '8a2436' : 'c23a34', [r4(x), r4(y), 0.014], { e: 0.003, f: 'matte' }) : cut(star(q * 1.5, q * 0.7, 4), 0.01, 'f4f7ff', [r4(x), r4(y), 0.012], { e: 0.002, f: 'glow' }); }),
      // The black corner below, its yellow edge.
      sheet([[0.04, 0.008], [BW / 2 - 0.006, 0.008], [BW / 2 - 0.006, 0.4]], 0.02, '17181b', 0.016), sheet([[0.01, 0.008], [0.04, 0.008], [BW / 2 - 0.006, 0.4], [BW / 2 - 0.006, 0.42]], 0.024, 'f5e63a', 0.018, { f: 'glow' }),
      ...ship, ...shot(1, 0.5), ...shot(-1, 0.3),
      ...cartColeco([1.0, 0, 0.12], -16),
    ],
    view: [-0.34, 0.14],
  };
}

const id = (s) => `g-stoneagegamer-${s}`;
export default {
  [id('sag0128mbgc-hb-a5')]: memoryCard(),
  [id('sag02600stick-jj-2mb')]: joystick(),
  [id('sag0clpadsnes-jj-2ma')]: classicPad(),
  [id('sag0colspacr')]: spaceAcer(),
  [id('sag8bdkybfc-ii-2b')]: famicom(),
  [id('sagintastrnvdr')]: astro(),
  [id('sagintvmncla')]: mancala(),
  [id('sagnesdogb-ff-5c')]: tomee(),
  [id('sagnesdogbg-ggg-2b')]: oldSkool(),
};
