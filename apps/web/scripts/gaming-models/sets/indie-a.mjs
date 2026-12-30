/**
 * Two independent shops: controllers, racing wheels, machines for old games, and games.
 * By eye and from written descriptions; no picture is used. Game scenes are our own: no characters, no copied art.
 * Hardware: 1 = 100 mm.
 */
import { Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cap, cut, cyl, FACE, game, hull, place, ring, rounded, star, tube, turn } from '../kit.mjs';

const { cos, sin, PI, min } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const many = (n, f) => range(n, f).flat();

/** A part's twin on the other side, as a part of its own. */
const twin = ({ m: _m, ...q }) => {
  const o = { ...q, at: [-(q.at?.[0] ?? 0), q.at?.[1] ?? 0, q.at?.[2] ?? 0], ...(q.r ? { r: [q.r[0], -q.r[1], -q.r[2]] } : {}) };
  if (q.s === 'tube') o.p = q.p.map(([x, y, z]) => [-x, y, z]);
  if (q.s === 'hull') o.p = q.p.map(([z, a, f, t, n, x = 0]) => [z, a, f, t, n, -x]);
  if (q.s === 'cut') Object.assign(o, { p: q.p.map(([x, y]) => [-x, y]).reverse() }, q.h ? { h: q.h.map((l) => l.map(([x, y]) => [-x, y]).reverse()) } : {});
  return o;
};
const quat = (d = [0, 0, 0]) => new Quaternion().setFromEuler(new Euler(...d.map((v) => v / deg)));
/** Scales a whole group, turns it by `r` (degrees), then moves it. */
const pose = (parts, r, [x, y, z] = [0, 0, 0], k = 1) => {
  const all = quat(r);
  return place(parts, [0, 0, 0], k).flatMap((q) => (q.m ? [{ ...q, m: undefined }, twin(q)] : [q])).map(({ m: _m, ...q }) => {
    const p = new Vector3(...(q.at ?? [0, 0, 0])).applyQuaternion(all);
    const e = new Euler().setFromQuaternion(all.clone().multiply(quat(q.r)));
    return { ...q, at: [p.x + x, p.y + y, p.z + z], r: [e.x * deg, e.y * deg, e.z * deg] };
  });
};
const joined = (parts, j) => parts.map((q) => ({ ...q, j }));
/** An outline drawn from the side ([z, y]), as long as `w` along x. */
const side = (pts, w, c, at = [0, 0, 0], o) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], ...o });
/** An outline drawn from above ([x, z]), `h` high. */
const plan = (pts, h, c, at = [0, 0, 0], o) => cut(pts.map(([x, z]) => [x, -z]), h, c, at, { r: [-90, 0, 0], ...o });
/** A body from cross-sections at heights: [y, half width, front, back, how square, middle]. */
const rise = (rows, c, o) => hull(rows.map(([y, a, front, back, n = 5, x = 0]) => [y, a, -front, -back, n, x]), c, { r: [-90, 0, 0], ...o });
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
const round = (r, n = 20, [x, y] = [0, 0], from = 0) => range(n, (i) => [x + r * cos((i / n) * 2 * PI + from), y + r * sin((i / n) * 2 * PI + from)]);
const even = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
const disc = (x, y, z, r, h, c, o) => cyl([r, r * 1.03, h, min(0.012, h / 3)], c, [x, y, z], { r: FACE, f: 'gloss', ...o });
const four = (x, y, z, r, gap, c, h = 0.05, o) => [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b], i) => disc(x + a * gap, y + b * gap, z, r, h, Array.isArray(c) ? c[i] : c, o));
const cross = (x, y, z, size, w, h, c, o) => [box([size, w, h, 0.014], c, [x, y, z], { f: 'satin', ...o }), box([w, size, h, 0.014], c, [x, y, z], { f: 'satin', ...o })];
const stick = (x, y, z, { r = 0.105, well = '0e0f11', collar = '1b1c20', post = '1b1c20', c = '303238', j, tall = 0.09, rim } = {}) => [
  cyl([r * 1.28, r * 1.34, 0.024, 0.008], collar, [x, y, z + 0.004], { r: FACE, f: 'satin' }),
  cyl([r * 1.06, r * 1.06, 0.01, 0.003], well, [x, y, z + 0.018], { r: FACE, f: 'matte' }),
  ...(rim ? [ring([r * 1.24, 0.014], rim, [x, y, z + 0.014], { f: 'metal' })] : []),
  { ...cyl([r * 0.52, r * 0.62, tall, 0.01], post, [x, y, z + tall / 2], { r: FACE }), j },
  { ...turn([[0, 0], [r * 0.86, 0, 0.012], [r * 0.93, 0.03, 0.012], [r * 0.72, 0.034, 0.008], [r * 0.56, 0.022], [0, 0.018]], c, [x, y, z + tall], { r: FACE, f: 'rubber' }), j },
];
const lean = (x, y, z, label = 'Tilt the stick') => ({ label, at: [x, y, z], axis: [1, -0.5, 0], by: 16, press: 1 });
const flatDisc = (x, y, z, r, h, c, o) => cyl([r, r * 1.04, h, min(0.014, h / 3)], c, [x, y, z], { f: 'gloss', ...o });

/* ---------- Pads that stand on their grips. ---------- */
/** PlayStation: two low sticks, a wide touchpad, a dark heart between two wings. */
function dualSense({ shell, heart, pad, keys, trim, f = 'satin' }) {
  const F = 0.17, z = F;
  const half = [[0, 1.0], [0.36, 1.01], [0.52, 1.05], [0.66, 1.02], [0.75, 0.88], [0.79, 0.64], [0.81, 0.36], [0.79, 0.1], [0.71, 0.0], [0.61, 0.04], [0.51, 0.22], [0.41, 0.345], [0.28, 0.385], [0, 0.385]];
  const inner = [[0, 0.64], [0.2, 0.64], [0.34, 0.635], [0.43, 0.56], [0.455, 0.42], [0.525, 0.25], [0.575, 0.13], [0.565, 0.1], [0.495, 0.225], [0.405, 0.335], [0.28, 0.375], [0, 0.375]];
  return {
    parts: [
      cut(even(half), F * 2, shell, [0, 0, 0], { o: 1, e: 0.066, f }), blob([0.125, 0.36, 0.16, 2.3, 1.3, 1.2], shell, [0.675, 0.41, -0.1], { r: [0, 0, 9], m: 1, f }),
      cut(even(inner), 0.05, heart, [0, 0, z - 0.012], { o: 1, e: 0.018, f: 'gloss' }), cut(even([[0, 0.98], [0.5, 1.02], [0.7, 0.96], [0.74, 0.7], [0.74, 0.3], [0.68, 0.1], [0.58, 0.16], [0.4, 0.42], [0, 0.44]]), 0.05, heart, [0, 0, -F - 0.004], { o: 1, e: 0.018, f: 'satin' }),
      // The touchpad between its two lines of light.
      cut(rounded([[-0.27, 0.665, 0.06], [0.27, 0.665, 0.06], [0.335, 1.0, 0.03], [-0.335, 1.0, 0.03]]), 0.04, pad, [0, 0, z - 0.004], { e: 0.012, f }),
      tube([[0.293, 0.69, z + 0.002], [0.354, 0.985, z - 0.008]], [0.01, 0.01], '58a8ff', { m: 1, f: 'glow' }),
      ...stick(-0.275, 0.49, z + 0.012, { j: 0, rim: trim }), ...stick(0.275, 0.49, z + 0.012, { j: 1, rim: trim }),
      ...[[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b], i) => cut(rounded([[-0.043, 0.045, 0.012], [-0.043, -0.012, 0.012], [0, -0.052], [0.043, -0.012, 0.012], [0.043, 0.045, 0.012]]), 0.04, keys, [-0.555 + a * 0.085, 0.76 + b * 0.085, z + 0.004], { r: [0, 0, -90 * i], e: 0.01, f: 'gloss' })),
      ...four(0.555, 0.76, z + 0.012, 0.047, 0.108, keys, 0.05),
      ...[-1, 1].map((s) => cut(oblong(0.032, 0.085, 0.015), 0.03, keys, [s * 0.405, 0.935, z], { e: 0.006, r: [0, 0, s * -10] })),
      ...many(3, (row) => range(6 - (row % 2), (i) => disc((i - (5 - (row % 2)) / 2) * 0.03, 0.622 - row * 0.02, z + 0.014, 0.006, 0.006, '08090b', { f: 'matte' }))),
      cut(oblong(0.09, 0.055, 0.026), 0.03, '6a6d75', [0, 0.535, z + 0.018], { e: 0.006 }), box([0.075, 0.018, 0.02, 0.008], '7b7f88', [0, 0.43, z + 0.014]),
      tube([[0.42, 1.035, -0.03], [0.55, 1.045, -0.03], [0.68, 0.985, -0.03]], [0.042, 0.036], keys, { m: 1, f: 'gloss' }), box([0.22, 0.24, 0.16, 0.07], heart, [0.555, 0.95, -0.2], { r: [16, 0, -8], m: 1, f: 'gloss' }),
      box([0.12, 0.02, 0.05, 0.01], '0c0d0f', [0, 1.0, -0.02]), disc(0, 0.4, -F - 0.02, 0.018, 0.02, '08090b'), ...[[0.62, 0.86], [0.66, 0.2]].map(([x, y]) => disc(x, y, -F - 0.03, 0.018, 0.012, '6a6d75', { m: 1, f: 'metal' })),
    ],
    joints: [lean(-0.275, 0.49, z), lean(0.275, 0.49, z, 'Tilt the right stick')], view: [-0.42, 0.2],
  };
}

/** Xbox: the left stick high, the right low, a dish with a cross, colours on the buttons. */
function xboxPad({ c, dpad, dish, bumper, back, thumb, letters = ['f0b429', 'e24a3c', '58b548', '3c86e0'], key = '2a2b30' }) {
  const F = 0.17, z = F, st = thumb ? { c: thumb } : {};
  const half = [[0, 0.98], [0.24, 0.99], [0.44, 1.0], [0.58, 0.94], [0.67, 0.78], [0.735, 0.5], [0.765, 0.2], [0.73, 0.03], [0.63, 0.0], [0.53, 0.11], [0.43, 0.27], [0.3, 0.345], [0, 0.35]];
  return {
    parts: [
      cut(even(half), F * 1.7, c, [0, 0, 0.026], { o: 1, e: 0.068, f: 'satin' }), cut(even(half.map(([x, y]) => [x * 0.984, 0.5 + (y - 0.5) * 0.978])), F * 1.5, back, [0, 0, -0.045], { o: 1, e: 0.068, f: 'satin' }), blob([0.12, 0.34, 0.16, 2.3, 1.35, 1.25], back, [0.635, 0.4, -0.1], { r: [0, 0, 10], m: 1 }),
      ...stick(-0.4, 0.72, z, { tall: 0.1, j: 0, ...st }), ...stick(0.2, 0.47, z, { tall: 0.1, j: 1, ...st }),
      turn([[0, 0], [0.13, 0, 0.01], [0.138, 0.03, 0.012], [0.07, 0.016], [0, 0.01]], dish, [-0.2, 0.47, z], { r: FACE, f: 'gloss' }), ...cross(-0.2, 0.47, z + 0.032, 0.225, 0.075, 0.04, dpad, { f: 'gloss' }),
      ...four(0.4, 0.72, z + 0.018, 0.052, 0.112, '191a1e', 0.055), ...four(0.4, 0.72, z + 0.047, 0.026, 0.112, letters, 0.008, { f: 'satin' }),
      // The round button at the top, the small ones under it.
      disc(0, 0.86, z - 0.004, 0.072, 0.03, 'f4f6f8', { f: 'glow' }), ring([0.077, 0.009], '8a8e97', [0, 0.86, z + 0.004], { f: 'metal' }), ...[-0.11, 0.11].map((x) => disc(x, 0.71, z + 0.004, 0.032, 0.026, key)), cut(oblong(0.075, 0.04, 0.019), 0.026, key, [0, 0.64, z + 0.004], { e: 0.006, f: 'gloss' }),
      tube([[0.17, 1.0, -0.02], [0.4, 1.01, -0.03], [0.54, 0.965, -0.045], [0.64, 0.84, -0.06]], [0.048, 0.036], bumper, { m: 1, f: 'gloss' }), box([0.24, 0.24, 0.18, 0.07], bumper, [0.44, 0.9, -0.21], { r: [18, 0, -12], m: 1, f: 'satin' }), box([0.12, 0.02, 0.05, 0.01], '0c0d0f', [0, 0.985, -0.02]),
      // The battery's door behind, small bumps on the grips.
      cut(oblong(0.56, 0.34, 0.06), 0.03, back, [0, 0.66, -F - 0.002], { e: 0.01 }), box([0.13, 0.02, 0.02, 0.008], '55585f', [0, 0.79, -F - 0.014]),
      ...many(4, (i) => [-1, 0, 1].map((k) => blob([0.011, 0.011, 0.008], bumper, [0.65 + k * 0.035 + i * 0.006, 0.5 - i * 0.07, -0.288 + i * 0.006 + Math.abs(k) * 0.006], { m: 1 }))),
    ],
    joints: [lean(-0.4, 0.72, z), lean(0.2, 0.47, z, 'Tilt the right stick')], view: [-0.42, 0.2],
  };
}

/** Nintendo's second Pro pad: broad and round-shouldered, pale rings round the sticks, one more square key. */
function pro2() {
  const F = 0.17, z = F, c = '2b2d33', key = '3b3e46', pale = 'a9adb7';
  const half = [[0, 1.02], [0.34, 1.03], [0.56, 1.03], [0.72, 0.96], [0.82, 0.77], [0.885, 0.48], [0.905, 0.2], [0.86, 0.03], [0.76, 0.0], [0.65, 0.08], [0.55, 0.23], [0.42, 0.32], [0.24, 0.345], [0, 0.35]];
  const face = [[0, 0.93], [0.34, 0.95], [0.56, 0.955], [0.68, 0.9], [0.76, 0.75], [0.815, 0.48], [0.83, 0.22], [0.79, 0.09], [0.7, 0.13], [0.6, 0.28], [0.45, 0.385], [0.24, 0.41], [0, 0.415]];
  const flat = (x, y, w, h, r = 0.012) => cut(oblong(w, h, r), 0.026, key, [x, y, z + 0.02], { e: 0.006, f: 'gloss' });
  return {
    parts: [
      cut(even(half), F * 2, '3d4048', [0, 0, 0], { o: 1, e: 0.075, f: 'satin' }), blob([0.12, 0.36, 0.17, 2.3, 1.35, 1.2], '3d4048', [0.75, 0.42, -0.1], { r: [0, 0, 8], m: 1 }),
      cut(even(face), 0.05, c, [0, 0, z - 0.012], { o: 1, e: 0.02, f: 'satin' }),
      ...stick(-0.5, 0.72, z + 0.012, { rim: pale, c: '3a3d45', tall: 0.1, j: 0 }), ...stick(0.31, 0.49, z + 0.012, { rim: pale, c: '3a3d45', tall: 0.1, j: 1 }),
      disc(-0.31, 0.49, z + 0.014, 0.135, 0.008, '1d1e22'), ...cross(-0.31, 0.49, z + 0.034, 0.235, 0.082, 0.045, '4a4d57', { f: 'gloss' }), ...four(0.5, 0.72, z + 0.03, 0.062, 0.122, '4a4d57', 0.05),
      // Minus, plus, the square one, the round one with its ring; the new square key under it.
      box([0.075, 0.022, 0.026, 0.008], pale, [-0.24, 0.835, z + 0.018]), ...cross(0.24, 0.835, z + 0.018, 0.075, 0.022, 0.026, pale), flat(-0.13, 0.7, 0.06, 0.06), disc(0.13, 0.7, z + 0.02, 0.036, 0.026, key), ring([0.04, 0.007], pale, [0.13, 0.7, z + 0.026], { f: 'metal' }), flat(0.105, 0.585, 0.06, 0.06),
      ...range(4, (i) => box([0.018, 0.01, 0.01, 0.003], i ? '3b5a48' : '8dff9a', [-0.045 + i * 0.03, 0.445, z + 0.016], { f: 'glow' })),
      tube([[0.3, 1.02, -0.02], [0.52, 1.035, -0.03], [0.7, 0.95, -0.04]], [0.05, 0.04], '24262b', { m: 1, f: 'gloss' }), box([0.28, 0.22, 0.17, 0.07], '24262b', [0.52, 0.93, -0.2], { r: [16, 0, -10], m: 1, f: 'gloss' }), box([0.12, 0.02, 0.05, 0.01], pale, [0, 1.0, -0.02], { f: 'metal' }),
      // Behind: two more keys on the grips, a seam; a plug for headphones at the foot.
      cut(oblong(0.1, 0.18, 0.045), 0.05, '565a64', [0.6, 0.55, -F - 0.012], { m: 1, r: [0, 0, 8], e: 0.014, f: 'gloss' }), cut(oblong(0.62, 0.3, 0.08), 0.02, c, [0, 0.72, -F - 0.004], { e: 0.007 }), cyl([0.03, 0.03, 0.03, 0.006], pale, [0, 0.345, 0], { f: 'metal' }), ...[[0.4, 0.84], [0.34, 0.45]].map(([x, y]) => disc(x, y, -F - 0.001, 0.02, 0.012, pale, { m: 1, f: 'metal' })),
    ],
    joints: [lean(-0.5, 0.72, z), lean(0.31, 0.49, z, 'Tilt the right stick')], view: [-0.42, 0.2],
  };
}

/** For fighting games: six buttons in two rows, a stick in an eight-sided gate, a dial for the thumb, two spares. */
function octa() {
  const F = 0.17, z = F, c = '34363d', key = '4b4e58', edge = '7d828d';
  const half = [[0, 1.0], [0.36, 1.02], [0.6, 1.0], [0.74, 0.9], [0.83, 0.68], [0.9, 0.36], [0.92, 0.1], [0.84, -0.02], [0.73, 0.0], [0.62, 0.17], [0.5, 0.3], [0.34, 0.35], [0, 0.36]];
  const spare = (x, zz, r, plus) => [flatDisc(x, 0.03, zz, r, 0.05, key), ring([r * 0.96, 0.012], edge, [x, 0.052, zz], { r: FACE, f: 'metal' }), ...(plus ? [box([r * 1.7, 0.05, r * 0.52, 0.02], '5b5f6a', [x, 0.075, zz], { r: [0, 20, 0] }), box([r * 0.52, 0.05, r * 1.7, 0.02], '5b5f6a', [x, 0.075, zz], { r: [0, 20, 0] })] : [turn([[0, 0], [r * 0.8, 0.03, 0.02], [r * 0.4, 0.01], [0, 0.006]], '5b5f6a', [x, 0.05, zz])])];
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0.02, 0], { o: 1, e: 0.07, f: 'satin' }), blob([0.13, 0.36, 0.17, 2.3, 1.3, 1.2], '2a2c32', [0.75, 0.38, -0.1], { r: [0, 0, 9], m: 1, f: 'rubber' }),
      // Lines where the grips are joined on.
      tube([[0.42, 0.36, z - 0.002], [0.62, 0.52, z + 0.001], [0.84, 0.6, z - 0.045]], [0.008, 0.008], edge, { m: 1 }),
      cut(rounded([[-0.26, 0.74, 0.03], [0.26, 0.74, 0.03], [0.26, 1.0, 0.03], [-0.26, 1.0, 0.03]]), 0.03, '202127', [0, 0, z - 0.002], { e: 0.008 }), ...range(5, (i) => box([0.48, 0.006, 0.006, 0.002], '3f424b', [0, 0.79 + i * 0.043, z + 0.014])),
      cyl([0.165, 0.17, 0.02, 0.006], '1b1c20', [-0.53, 0.76, z + 0.004], { r: FACE }), ring([0.16, 0.012], edge, [-0.53, 0.76, z + 0.014], { f: 'metal' }), disc(-0.53, 0.76, z + 0.024, 0.14, 0.03, key), ...cross(-0.53, 0.76, z + 0.042, 0.25, 0.08, 0.03, '5b5f6a', { f: 'gloss' }),
      // The gate: two steps with eight sides.
      cut(round(0.2, 8, [0, 0], PI / 8), 0.03, '22242a', [-0.25, 0.51, z + 0.006], { e: 0.008, f: 'gloss' }), cut(round(0.185, 8, [0, 0], PI / 8), 0.02, edge, [-0.25, 0.51, z + 0.018], { e: 0.004, f: 'metal', h: [round(0.155, 8, [0, 0], PI / 8)] }), ...stick(-0.25, 0.51, z + 0.02, { r: 0.1, tall: 0.1, j: 0 }),
      disc(0.21, 0.5, z + 0.012, 0.09, 0.03, '1b1c20'), disc(0.21, 0.5, z + 0.03, 0.07, 0.03, key, { f: 'rubber' }),
      // Six buttons, the outer pair a little higher.
      ...[[0.4, 0.7], [0.535, 0.735], [0.67, 0.76], [0.43, 0.84], [0.56, 0.87], [0.69, 0.9]].flatMap(([x, y], i) => [disc(x, y, z + 0.02, 0.06, 0.05, i % 3 === 2 ? '5b5f6a' : key), ring([0.05, 0.006], edge, [x, y, z + 0.045], { f: 'metal' })]),
      cut([[-0.06, 0.03], [0.06, 0.03], [0.03, -0.03], [-0.03, -0.03]], 0.03, edge, [0, 0.66, z + 0.006], { e: 0.006 }), ...range(3, (i) => box([0.014, 0.014, 0.01, 0.004], i ? '3f5fae' : '7aa8ff', [0, 0.56 - i * 0.045, z + 0.002], { f: 'glow' })), ...[-0.05, 0.05].map((x) => box([0.08, 0.024, 0.02, 0.008], edge, [x, 0.41, z - 0.004])),
      tube([[0.4, 1.03, -0.02], [0.58, 1.025, -0.03], [0.74, 0.92, -0.04]], [0.05, 0.04], '4b4e58', { m: 1, f: 'gloss' }), box([0.28, 0.22, 0.16, 0.05], '4b4e58', [0.55, 0.93, -0.2], { r: [14, 0, -10], m: 1, f: 'gloss' }), box([0.12, 0.02, 0.05, 0.01], edge, [0, 1.025, -0.02]),
      cut(oblong(0.1, 0.2, 0.03), 0.04, edge, [0.46, 0.62, -F - 0.012], { m: 1, r: [0, 0, 12], e: 0.012, f: 'gloss' }), cut(oblong(0.5, 0.36, 0.05), 0.02, '26282e', [0, 0.74, -F - 0.004], { e: 0.007 }),
      ...spare(-0.2, 0.34, 0.145, 1), ...spare(0.19, 0.38, 0.145),
    ],
    joints: [lean(-0.25, 0.51, z)], view: [-0.4, 0.24],
  };
}

/* ---------- Racing wheels. ---------- */
/** Two pedals on a wedge with a ribbed heel plate. */
function pedals({ c = '34363d', plate = '4a4d57', wide = 1.9, steel }, j) {
  const pedal = (x, w, h, n) => joined([
    box([0.16, 0.5, 0.07, 0.02], '24262c', [x, 0.56, -0.46], { r: [-24, 0, 0] }),
    ...pose([
      cut(rounded(w > 0.45 ? [[-w / 2, -h / 2, 0.04], [w * 0.3, -h / 2, 0.04], [w / 2, -h * 0.3, 0.04], [w / 2, h / 2, 0.04], [-w / 2, h / 2, 0.04]] : [[-w * 0.36, -h / 2, 0.04], [w * 0.4, -h / 2, 0.04], [w * 0.4, 0.02, 0.03], [w / 2, 0.1, 0.03], [w / 2, h / 2, 0.04], [-w / 2, h / 2, 0.04]]), 0.06, steel ?? plate, [0, 0, 0], { e: 0.016, f: steel ? 'metal' : 'satin' }),
      ...range(4, (i) => box([w * 0.62, 0.018, 0.014, 0.006], '6d717c', [-0.01, -h * 0.26 + i * h * 0.18, 0.032])), ...[-0.33, 0.34].map((y) => disc(0, y * h, 0.03, 0.028, 0.02, '15161a')),
    ], [-24, 0, 0], [x, 0.93, -0.57]),
  ], n);
  return [
    side([[0.85, 0], [0.85, 0.05], [-0.2, 0.2], [-0.3, 0.37], [-0.42, 0.42], [-0.72, 0.42], [-0.86, 0.3], [-0.86, 0]], wide, c, [0, 0, 0], { e: 0.02, f: 'satin' }),
    side([[0.8, 0.07], [-0.17, 0.21], [-0.17, 0.19], [0.8, 0.04]], wide - 0.14, '25272d', [0, 0.004, 0], { e: 0.004 }),
    ...many(3, (k) => range(6, (i) => box([0.2, 0.012, 0.018, 0.004], '6d717c', [(i - 2.5) * wide * 0.15, 0.106 + k * 0.042, 0.62 - k * 0.29], { r: [8, k % 2 ? 24 : -24, 0] }))),
    ...[-0.42, 0.42].map((x) => box([0.34, 0.14, 0.3, 0.04], '24262c', [x, 0.42, -0.52])),
    ...pedal(-0.42, 0.52, 0.56, j), ...pedal(0.42, 0.42, 0.66, j + 1),
  ];
}
const press = (label, x, [px, pz], turnBy) => { const p = new Vector3(x, 0.4, -0.5).applyQuaternion(quat([0, turnBy, 0])); return { label, at: [p.x + px, p.y, p.z + pz], axis: [cos(turnBy / deg), 0, -sin(turnBy / deg)], by: -14, press: 1 }; };
/** The motor's house: a wedge that carries the shaft. */
const house = (c, lid) => [
  side([[0.02, 0], [-1.35, 0], [-1.42, 0.2], [-1.36, 0.95], [-1.05, 1.5], [-0.42, 1.78], [-0.2, 1.7], [-0.1, 0.9]], 1.72, c, [0, 0, 0], { e: 0.06, f: 'satin' }),
  side([[0.1, 0], [-0.55, 0], [-0.55, 0.62], [-0.02, 0.62]], 2.1, c, [0, 0, 0], { e: 0.05, f: 'satin' }),
  side([[-0.5, 1.755], [-1.06, 1.51], [-1.04, 1.45], [-0.5, 1.68]], 1.1, lid, [0, 0.024, 0], { e: 0.01, f: 'gloss' }),
  box([0.7, 0.4, 0.03, 0.04], '1c1d22', [0, 0.6, -1.4], { r: [4, 0, 0] }), ...[-0.18, 0.18].map((x) => box([0.12, 0.09, 0.03, 0.02], '6d717c', [x, 0.6, -1.418], { r: [4, 0, 0] })),
  ...range(5, (i) => box([1.0, 0.03, 0.03, 0.01], '1c1d22', [0, 1.05 + i * 0.07, -1.33 + i * 0.045], { r: [-28, 0, 0] })),
];
const rimAt = (t, x = 1.4, y = 1.36) => { const a = t / deg, s = sin(a), k = cos(a); return [x * Math.sign(s) * Math.abs(s) ** (k < 0 ? 0.86 : 1), k < 0 ? -y * 0.94 * Math.abs(k) ** 0.72 : y * k, 0]; };
const arc = (a, b, n = 9) => range(n, (i) => rimAt(a + ((b - a) * i) / (n - 1)));

/** A round wheel, flat at the foot: shield in the middle, keys on both spokes, a bright fork below. */
function roadWheel({ keys, shield, grip, clamp, pedal, light }) {
  const c = '34363d', bright = 'd5d8df', tilt = 18, at = [0, 1.66, 0.3];
  const wheel = [
    tube(arc(0, 360, 33), [0.125, 0.125], c, { f: 'satin' }),
    // Thicker where the hands go, with a rest for each thumb.
    tube(arc(34, 58, 4), [0.127, 0.17], grip, { m: 1, f: 'rubber' }), tube(arc(58, 100, 5), [0.17, 0.17], grip, { m: 1, f: 'rubber' }), tube(arc(100, 124, 4), [0.17, 0.127], grip, { m: 1, f: 'rubber' }), blob([0.12, 0.27, 0.13], grip, [1.17, 0.46, 0.0], { m: 1, r: [0, 0, 16], f: 'rubber' }),
    tube(arc(-2.4, 2.4, 3), [0.133, 0.133], 'e2313a', { f: 'satin', open: 1 }),
    cut(rounded([[0.2, 0.26], [0.42, 0.36, 0.04], [0.86, 0.34, 0.06], [0.96, 0.12, 0.05], [1.26, -0.06], [1.32, -0.22], [0.9, -0.16, 0.05], [0.2, -0.24]]), 0.16, c, [0, 0, 0], { m: 1, e: 0.035, f: 'satin' }),
    cut([[0.34, -0.17], [0.9, -0.12], [1.3, -0.2], [1.27, -0.27], [0.88, -0.22], [0.34, -0.27]], 0.17, bright, [0, 0, 0.004], { m: 1, e: 0.02, f: 'metal' }),
    cut(rounded([[-0.5, -0.24], [0.5, -0.24], [0.27, -1.2, 0.06], [-0.27, -1.2, 0.06]]), 0.13, bright, [0, 0, 0.02], { h: [rounded([[-0.33, -0.3], [0.33, -0.3], [0.17, -1.0, 0.04], [-0.17, -1.0, 0.04]]).reverse()], e: 0.03, f: 'metal' }),
    // The shield.
    cut(rounded([[-0.43, 0.38, 0.09], [0.43, 0.38, 0.09], [0.47, 0.08, 0.08], [0.31, -0.33, 0.1], [-0.31, -0.33, 0.1], [-0.47, 0.08, 0.08]]), 0.3, '2a2c32', [0, 0, 0.05], { e: 0.05, f: 'satin' }), cut(rounded([[-0.26, 0.25, 0.05], [0.26, 0.25, 0.05], [0.25, 0.03, 0.05], [0.12, -0.12, 0.05], [-0.12, -0.12, 0.05], [-0.25, 0.03, 0.05]]), 0.04, shield, [0, 0, 0.205], { e: 0.014, f: 'metal' }),
    ...(light ? [disc(0, 0.09, 0.226, 0.06, 0.02, 'f4f6f8', { f: 'glow' })] : [tube([[-0.2, 0.2, 0.226], [0, 0.215, 0.226], [0.2, 0.2, 0.226]], [0.008, 0.008], '7fb4ff', { f: 'glow' })]), ...range(4, (i) => box([0.09, 0.04, 0.03, 0.014], '6d717c', [-0.17 + i * 0.113, i % 3 ? -0.23 : -0.2, 0.2], { r: [0, 0, [-28, -8, 8, 28][i]] })),
    // Keys: a cross on the left, four on the right, two pairs above.
    disc(-0.68, 0.1, 0.09, 0.155, 0.03, '1d1e22'), ...cross(-0.68, 0.1, 0.115, 0.24, 0.08, 0.05, '5b5f6a', { f: 'gloss' }), disc(0.68, 0.1, 0.09, 0.165, 0.03, '1d1e22'), ...four(0.68, 0.1, 0.115, 0.048, 0.096, '4b4e58', 0.05), ...(keys ? four(0.68, 0.1, 0.143, 0.028, 0.096, keys, 0.008, { f: 'satin' }) : four(0.68, 0.1, 0.143, 0.03, 0.096, 'c3c8d2', 0.008, { f: 'satin' })),
    ...[-1, 1].flatMap((s) => [0.57, 0.76].map((x) => box([0.16, 0.08, 0.07, 0.025], '5b5f6a', [s * x, 0.315, 0.08], { r: [0, 0, s * -4] }))),
    // Paddles behind the spokes.
    box([0.36, 0.42, 0.04, 0.03], '6d717c', [0.98, 0.1, -0.17], { m: 1, r: [0, 0, -14], f: 'metal' }), box([0.6, 0.12, 0.06, 0.02], '24262c', [0.62, 0.02, -0.15], { m: 1 }), cyl([0.3, 0.36, 0.2, 0.03], '24262c', [0, 0.02, -0.13], { r: FACE }),
  ];
  const n = [0, sin(tilt / deg), cos(tilt / deg)], [px, pz, turnBy] = pedal;
  return {
    parts: [
      ...house(c, '4a4d57'), cyl([0.24, 0.3, 0.6, 0.02], '1d1e22', [0, at[1] - n[1] * 0.42, at[2] - n[2] * 0.42], { r: [90 - tilt, 0, 0] }), ...joined(pose(wheel, [-tilt, 0, 0], at), 0),
      ...clamp, ...pose(pedals({}, 1), [0, turnBy, 0], [px, 0, pz]),
      tube([[0.6 * Math.sign(px), 0.12, -1.38], [1.1 * Math.sign(px), 0.03, -1.62], [px - 0.4 * Math.sign(px), 0.03, pz - 1.35], [px, 0.1, pz - 0.8]], [0.028, 0.028], '4a4d57', { f: 'rubber' }),
    ],
    joints: [{ label: 'Turn the wheel', at, axis: n, by: 90 }, press('Press the brake', -0.42, [px, pz], turnBy), press('Press the accelerator', 0.42, [px, pz], turnBy)],
    view: [-0.34, 0.24],
  };
}
/** The PlayStation one: a screw clamp for a desk under its house. */
const apex = () => ({ ...roadWheel({ grip: '34373f', shield: '9aa0ac', pedal: [-2.5, 0.4, 16], clamp: [box([0.5, 0.1, 0.5, 0.03], '5b5f6a', [0, 0.72, 0.1], { f: 'satin' }), ...[-1, 1].map((s) => box([0.2, 0.62, 0.06, 0.02], '4a4d57', [s * 0.62, 0.31, 0.1])), cap([0.05, 0.3], 'd5d8df', [0, 0.32, 0.12], { f: 'metal' }), cyl([0.13, 0.13, 0.05, 0.02], '5b5f6a', [0, 0.1, 0.12]), box([0.34, 0.06, 0.06, 0.02], 'd5d8df', [0, 0.5, 0.12], { f: 'metal' })] }), view: [0.34, 0.24] });
/** The Xbox one: four colours on the keys, a plain skirt. */
const overdrive = () => roadWheel({ grip: '3b3e46', shield: '6d717c', light: 1, keys: ['f0b429', 'e24a3c', '58b548', '3c86e0'], pedal: [2.4, 0.75, -20], clamp: [box([0.54, 0.5, 0.05, 0.02], '24262c', [0, 0.27, 0.085]), box([2.0, 0.05, 0.03, 0.01], '8f949f', [0, 0.52, 0.055], { f: 'metal' }), ...[-0.75, 0.75].map((x) => cyl([0.05, 0.05, 0.03, 0.01], '8f949f', [x, 0.3, 0.09], { r: FACE, f: 'metal' }))] });

/** Formula: a flat-topped open wheel with two grips, a carbon plate full of dials, and long paddles. */
function formula() {
  const c = '34363d', carbon = '2a2c32', bright = 'd5d8df', tilt = 14, at = [0, 1.5, 0.35];
  const plate = [[0, 0.62], [0.52, 0.62], [0.72, 0.74], [1.02, 0.7], [1.12, 0.5], [0.98, 0.28], [0.9, 0.02], [0.86, -0.3], [0.62, -0.46], [0.5, -0.66], [0, -0.7]];
  const knob = (x, y, r, col) => [cyl([r * 1.2, r * 1.2, 0.03, 0.01], '1d1e22', [x, y, 0.1], { r: FACE }), cyl([r * 0.86, r, 0.1, 0.02], col, [x, y, 0.15], { r: FACE, f: 'satin' }), ...range(8, (i) => box([0.02, 0.03, 0.09, 0.006], '1d1e22', [x - r * 0.95 * sin(i * PI / 4), y + r * 0.95 * cos(i * PI / 4), 0.145], { r: [0, 0, i * 45] })), box([0.018, r * 0.8, 0.012, 0.004], 'f4f6f8', [x, y + r * 0.35, 0.202])];
  const btn = (x, y, col, r = 0.052) => [disc(x, y, 0.115, r, 0.06, col), ring([r * 1.15, 0.01], '8f949f', [x, y, 0.1], { f: 'metal' })];
  const wheel = [
    cut(even(plate), 0.17, carbon, [0, 0, 0], { e: 0.03, f: 'gloss' }), cut(even(plate.map(([x, y]) => [x * 0.94, y * 0.92 + 0.005])), 0.02, '3b3e46', [0, 0, 0.082], { e: 0.006, f: 'satin' }),
    // The grips: from the shoulders round and in again at the foot.
    tube([[0.98, 0.64, 0], [1.2, 0.5, 0.01], [1.3, 0.2, 0.02], [1.29, -0.12, 0.02], [1.2, -0.42, 0.01], [1.0, -0.62, 0]], [0.13, 0.135], '24262c', { m: 1, f: 'rubber' }), blob([0.15, 0.13, 0.14], '24262c', [1.17, 0.3, 0.02], { m: 1, f: 'rubber' }), tube([[1.02, -0.62, 0], [0.8, -0.58, 0], [0.62, -0.5, 0]], [0.12, 0.09], c, { m: 1 }),
    ...[[1.03, -0.61]].map(([x, y]) => cyl([0.035, 0.035, 0.02, 0.006], bright, [x, y, 0.128], { r: FACE, m: 1, f: 'metal' })),
    // A dark glossy panel, a red key at each shoulder, four yellow ones round the middle dial.
    cut(rounded([[-0.26, 0.2, 0.05], [0.26, 0.2, 0.05], [0.34, 0.54, 0.05], [-0.34, 0.54, 0.05]]), 0.05, '6d717c', [0, 0, 0.1], { e: 0.014, f: 'metal' }), disc(0, 0.12, 0.1, 0.02, 0.012, '6aa0ff', { f: 'glow' }), box([0.4, 0.09, 0.05, 0.03], '1b1c21', [0, -0.55, 0.09], { f: 'gloss' }), ...[-0.12, 0, 0.12].map((x) => disc(x, -0.55, 0.118, 0.026, 0.02, '8f949f')),
    ...[-1, 1].flatMap((s) => btn(s * 0.98, 0.58, 'ff3b22', 0.075).map((q) => ({ ...q, at: [q.at[0], q.at[1], q.at[2] + 0.03] }))), ...[-1, 1].flatMap((s) => [0.04, -0.28].flatMap((y) => btn(s * 0.36, y, 'ffd21c', 0.066))),
    disc(-0.62, 0.42, 0.1, 0.15, 0.03, '1d1e22'), ...cross(-0.62, 0.42, 0.125, 0.23, 0.078, 0.05, '7b808c', { f: 'gloss' }), disc(0.62, 0.42, 0.1, 0.16, 0.03, '1d1e22'), ...four(0.62, 0.42, 0.125, 0.046, 0.092, 'aeb3be', 0.05),
    ...knob(0, -0.14, 0.14, '565a65'), ...knob(-0.66, 0.08, 0.085, '565a65'), ...knob(0.66, 0.08, 0.085, '565a65'), ...btn(-0.62, -0.18, '8f949f'), ...btn(0.62, -0.18, '8f949f'), ...btn(-0.82, 0.24, '8f949f', 0.04), ...btn(0.82, 0.24, '8f949f', 0.04),
    // Behind: two pairs of long paddles, and the hub.
    cut(rounded([[0.4, 0.22, 0.03], [1.0, 0.42, 0.08], [1.06, 0.12, 0.08], [0.92, -0.04, 0.05], [0.4, 0.0, 0.03]]), 0.035, 'aeb3be', [0, 0, -0.17], { m: 1, e: 0.01, f: 'metal' }), cut(rounded([[0.36, -0.1, 0.03], [0.82, -0.12, 0.06], [0.84, -0.4, 0.08], [0.36, -0.28, 0.03]]), 0.035, '6d717c', [0, 0, -0.17], { m: 1, e: 0.01, f: 'metal' }), box([0.94, 0.6, 0.16, 0.05], '24262c', [0, -0.02, -0.14]), ...range(6, (i) => box([1.5, 0.014, 0.01, 0.003], '43464f', [0, 0.52 - i * 0.05, -0.087])),
  ];
  const n = [0, sin(tilt / deg), cos(tilt / deg)], [px, pz, turnBy] = [2.25, 0.62, -16];
  const lid = [[-0.86, 0], [0.86, 0], [0.98, 0.35], [0.96, 1.15], [0.62, 1.62], [-0.62, 1.62], [-0.96, 1.15], [-0.98, 0.35]];
  return {
    parts: [
      // A squarer house with cut shoulders.
      cut(lid, 1.3, c, [0, 0, -0.82], { e: 0.07, f: 'satin' }), cut(lid.map(([x, y]) => [x * 0.8, 0.08 + y * 0.84]), 0.2, '24262c', [0, 0, -0.14], { e: 0.05 }), box([0.8, 0.05, 0.5, 0.03], 'aeb3be', [0, 1.62, -0.8], { f: 'metal' }), box([0.56, 0.06, 0.26, 0.03], '1b1c21', [0, 1.63, -0.8]),
      box([1.94, 0.03, 0.9, 0.01], '6d717c', [0, 0.72, -0.82]), cut(round(0.3, 6), 0.03, '1c1d22', [0, 0.62, -1.475], { e: 0.01 }), ...[-0.1, 0.1].map((x) => box([0.1, 0.08, 0.03, 0.02], '8f949f', [x, 0.62, -1.49])), ...range(4, (i) => box([0.9, 0.03, 0.02, 0.01], '1c1d22', [0, 1.06 + i * 0.09, -1.472])), box([0.6, 0.1, 0.8, 0.03], '5b5f6a', [0, 0.05, -0.2]),
      cyl([0.2, 0.26, 0.6, 0.02], '1d1e22', [0, at[1] - n[1] * 0.36, at[2] - n[2] * 0.36], { r: [90 - tilt, 0, 0] }), ...joined(pose(wheel, [-tilt, 0, 0], at), 0),
      ...pose(pedals({ plate: '3b3e46', wide: 1.75 }, 1), [0, turnBy, 0], [px, 0, pz]), tube([[0.5, 0.1, -1.46], [1.0, 0.03, -1.6], [px - 0.45, 0.03, pz - 1.3], [px + 0.1, 0.1, pz - 0.84]], [0.028, 0.028], '4a4d57', { f: 'rubber' }),
    ],
    joints: [{ label: 'Turn the wheel', at, axis: n, by: 90 }, press('Press the brake', -0.42, [px, pz], turnBy), press('Press the accelerator', 0.42, [px, pz], turnBy)],
    view: [-0.34, 0.24],
  };
}

/** Seven gears: a deep tapered box, a bright collar that sweeps up behind, a round knob on a leather boot. */
function shifter() {
  const c = '34363d', bright = 'cfd3db', Y = 1.32;
  const frame = rounded([[-0.8, -0.78], [0.8, -0.78], [0.8, 0.42, 0.22], [0.5, 0.82, 0.18], [-0.5, 0.82, 0.18], [-0.8, 0.42, 0.22]]);
  const sweep = [[-0.45, Y + 0.02], [-0.72, Y + 0.06], [-1.0, Y + 0.3], [-1.22, Y + 0.42], [-1.42, Y + 0.38], [-1.42, Y + 0.28], [-1.22, Y + 0.3], [-1.02, Y + 0.16], [-0.8, Y - 0.12], [-0.45, Y - 0.12]];
  const knob = [cyl([0.045, 0.055, 0.62, 0.01], bright, [0, Y + 0.36, 0], { f: 'metal' }), cyl([0.1, 0.12, 0.08, 0.02], '1d1e22', [0, Y + 0.54, 0]), blob([0.27, 0.27, 0.27], '3b3e46', [0, Y + 0.8, 0], { f: 'gloss' }), ring([0.269, 0.006], '15161a', [0, Y + 0.78, 0], { r: FACE })];
  return {
    parts: [
      rise([[0, 0.42, 0.2, -0.5, 4], [0.05, 0.46, 0.26, -0.54, 4], [0.55, 0.62, 0.55, -0.68, 4.5], [1.0, 0.73, 0.72, -0.75, 5], [1.24, 0.77, 0.8, -0.78, 5.5], [1.27, 0.76, 0.79, -0.77, 5.5]], c, { f: 'satin' }),
      plan(frame, 0.09, bright, [0, Y - 0.03, 0], { h: [rounded([[-0.68, -0.74], [0.68, -0.74], [0.68, 0.36, 0.18], [0.42, 0.7, 0.16], [-0.42, 0.7, 0.16], [-0.68, 0.36, 0.18]]).map(([x, z]) => [x, -z])], e: 0.03, f: 'metal' }),
      side(sweep, 1.36, '2a2c32', [0, 0, 0], { e: 0.03, f: 'satin' }), ...[-1, 1].map((s) => side(sweep.map(([z, y]) => [z, y + 0.02]), 0.13, bright, [s * 0.735, 0, 0], { e: 0.03, f: 'metal' })),
      // The leather boot: four panels, stitched at the corners, creased where it bends.
      plan(rounded([[-0.68, -0.74], [0.68, -0.74], [0.68, 0.36, 0.18], [0.42, 0.7, 0.16], [-0.42, 0.7, 0.16], [-0.68, 0.36, 0.18]]), 0.04, '08090b', [0, Y - 0.05, 0], { e: 0.006, f: 'matte' }), ...joined([rise([[-0.03, 0.62, 5], [0.05, 0.59, 5], [0.12, 0.45, 4.5], [0.17, 0.35, 4], [0.2, 0.355, 4], [0.245, 0.25, 4], [0.27, 0.255, 4], [0.32, 0.17, 3.5], [0.345, 0.175, 3.5], [0.42, 0.11, 3]].map(([h, a, n]) => [Y + h, a, a * 0.96, -a, n]), '3a3d46', { f: 'soft' }), ...[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => tube([[0.05, 0.505], [0.12, 0.383], [0.2, 0.302], [0.27, 0.217], [0.345, 0.146], [0.41, 0.09]].map(([h, d]) => [a * d, Y + h, b * d * (b > 0 ? 0.96 : 1)]), [0.013, 0.01], '8a8e99', { f: 'matte' }))], 0),
      ...[[-0.74, 0.2], [-0.53, 0.68], [0, 0.76], [0.53, 0.68], [0.74, 0.2]].map(([x, z]) => cyl([0.026, 0.026, 0.014, 0.004], '2a2c32', [x, Y + 0.016, z])),
      ...joined(knob, 0), ...range(9, (i) => cyl([0.014, 0.014, 0.012, 0.003], '0c0d0f', [-0.12 + (i % 3) * 0.12, Y + 0.24, -0.93 - Math.floor(i / 3) * 0.03], { r: [40, 0, 0] })),
      // The dial for how heavy it feels, the mode switch, the cable.
      cyl([0.15, 0.16, 0.08, 0.02], '6d717c', [-0.66, 0.72, 0.05], { r: [0, 0, 80], f: 'metal' }), box([0.05, 0.13, 0.3, 0.03], '15161a', [0.67, 0.68, 0.1], { r: [0, 0, -12] }), box([0.06, 0.08, 0.1, 0.02], bright, [0.682, 0.69, 0.16], { r: [0, 0, -12] }), tube([[0.2, 0.3, -0.58], [0.25, 0.2, -0.9], [0.6, 0.03, -1.05], [1.0, 0.03, -0.8]], [0.028, 0.028], '4a4d57', { f: 'rubber' }), box([0.5, 0.3, 0.04, 0.03], '1d1e22', [0, 0.8, -0.74], { r: [6, 0, 0] }),
    ],
    joints: [{ label: 'Change gear', at: [0, Y + 0.05, 0], axis: [1, 0, 0], by: 13 }], view: [-0.5, 0.42],
  };
}

/** Only buttons, no lever: a slim slab, three for the left hand, eight for the right, two for the thumbs. */
function reactor() {
  const c = '363840', keyC = '565a65', edge = '8f949f', Y = 0.27;
  const slab = rounded([[-1.5, -0.98, 0.16], [1.5, -0.98, 0.16], [1.5, 0.5, 0.12], [1.12, 0.96, 0.12], [-1.12, 0.96, 0.12], [-1.5, 0.5, 0.12]]);
  const right = [[0.24, -0.36], [0.5, -0.5], [0.78, -0.5], [1.05, -0.42], [0.28, -0.08], [0.54, -0.22], [0.82, -0.22], [1.09, -0.14]];
  const all = [[-0.98, -0.3], [-0.7, -0.33], [-0.44, -0.2], ...right, [0.32, 0.22]];
  const btn = ([x, z], r, j) => [cyl([r * 1.16, r * 1.18, 0.02, 0.006], '15161a', [x, Y + 0.004, z]), ring([r * 1.14, 0.01], edge, [x, Y + 0.012, z], { r: FACE, f: 'metal' }), { ...turn([[0, 0], [r, 0, 0.012], [r, 0.05, 0.016], [r * 0.6, 0.046], [0, 0.04]], keyC, [x, Y + 0.01, z], { f: 'satin' }), j }];
  const top = pose([
    plan(slab, 0.2, c, [0, 0.16, 0], { e: 0.04, f: 'satin' }), plan(slab.map(([x, z]) => [x * 0.985, z * 0.975]), 0.06, '1d1e22', [0, 0.05, 0], { e: 0.02, f: 'rubber' }),
    // Facets of the top plate.
    plan([[-1.42, 0.5], [-0.9, 0.1], [-0.2, 0.42], [-0.5, 0.88], [-1.1, 0.88]], 0.012, '43464f', [0, Y - 0.006, 0], { e: 0.003 }), plan([[0.62, 0.88], [0.98, 0.18], [1.42, 0.18], [1.42, 0.48], [1.1, 0.88]], 0.012, '43464f', [0, Y - 0.006, 0], { e: 0.003 }), ...range(4, (i) => plan([[0.1 + i * 0.09, 0.88], [0.32 + i * 0.09, 0.52], [0.35 + i * 0.09, 0.52], [0.13 + i * 0.09, 0.88]], 0.01, edge, [0, Y - 0.002, 0], { e: 0.002 })),
    ...all.flatMap((p) => btn(p, 0.115)), ...btn([-0.02, 0.52], 0.15, 0),
    // Along the back: a touchpad, small keys, a switch with a lock.
    box([0.5, 0.02, 0.2, 0.01], '1b1c21', [-0.28, Y + 0.002, -0.8], { f: 'gloss' }), flatDisc(-0.72, Y + 0.008, -0.8, 0.055, 0.03, edge), ...[-0.95, -1.08].flatMap((x) => [-0.84, -0.74].map((z) => box([0.08, 0.02, 0.04, 0.01], '6d717c', [x, Y + 0.004, z]))), flatDisc(-1.24, Y + 0.004, -0.79, 0.03, 0.02, '6aa0ff', { f: 'glow' }), ...[0.62, 0.78, 0.94].map((x) => cap([0.026, 0.06], '6d717c', [x, Y + 0.008, -0.8], { r: FACE })), cap([0.045, 0.08], '6d717c', [1.18, Y + 0.0, -0.8], { r: [0, 0, 90] }),
    // Two slashes of light at the right edge, a vent at the left.
    ...[['5b7bff', 0], ['f4f6f8', 1], ['ff4a4a', 2]].map(([k, i]) => box([0.022, 0.014, 0.17, 0.004], k, [1.31 + i * 0.016, Y + 0.002, -0.5 + i * 0.18], { r: [0, 6, 0], f: 'glow' })), ...range(7, (i) => box([0.08, 0.012, 0.03, 0.004], '15161a', [-1.38, Y, -0.6 + i * 0.09])),
    box([0.22, 0.09, 0.05, 0.02], '15161a', [0, 0.16, -0.98]), box([2.2, 0.05, 1.3, 0.02], '1d1e22', [0, 0.02, 0], { f: 'rubber' }),
  ], [7, 0, 0], [0, 0.1, 0]);
  return { parts: [...top, tube([[0, 0.28, -0.98], [0.02, 0.24, -1.2], [0.3, 0.05, -1.4], [0.8, 0.03, -1.45]], [0.032, 0.028], '6d717c', { f: 'rubber' }), ...[-1, 1].map((s) => box([0.4, 0.26, 0.12, 0.03], '2a2c32', [s * 1.0, 0.13, -0.72], { f: 'rubber' }))], joints: [{ label: 'Press the button', to: [0, -0.03, 0], press: 1 }], view: [-0.3, 0.72] };
}

/** One hand's keyboard: five rows lit from below, a thumb's stick, a long palm rest that bends down. */
function keypad() {
  const c = '34363d', white = 'eef0f5';
  const lit = new Set(['2,1', '1,2', '2,2', '3,2']);
  const board = pose([
    plan(rounded([[-0.86, -0.78, 0.1], [0.62, -0.78, 0.05], [1.0, -0.4, 0.06], [1.08, 0.3, 0.06], [0.7, 0.72, 0.08], [-0.78, 0.66, 0.1]]), 0.24, c, [0, 0.12, 0], { e: 0.04, f: 'satin' }), plan(oblong(1.24, 1.24, 0.05), 0.02, '3f6cff', [-0.12, 0.245, -0.06], { e: 0.004, f: 'glow' }),
    ...many(5, (row) => range(5, (i) => { const wide = !i; return { ...box([wide ? 0.3 : 0.2, 0.13, 0.205, 0.035], lit.has(`${i},${row}`) ? white : '3b3e46', [wide ? -0.6 : -0.6 + 0.05 + i * 0.235, 0.33 + (wide ? 0.03 : 0), -0.53 + row * 0.24], { r: wide ? [0, 0, -8] : [0, 0, 0], f: 'satin' }), ...(row === 1 && i === 2 ? { j: 0 } : {}) }; })), ...many(5, (row) => range(4, (i) => box([0.09, 0.008, 0.02, 0.003], lit.has(`${i + 1},${row}`) ? '5b7bff' : '8fb0ff', [-0.55 + (i + 1) * 0.235, 0.397, -0.55 + row * 0.24], { f: 'glow', ...(row === 1 && i === 1 ? { j: 0 } : {}) }))),
    // The thumb's side: a pale wedge, two round keys, a short stick.
    plan(rounded([[0.62, -0.5, 0.04], [0.92, -0.3, 0.05], [1.0, 0.24, 0.05], [0.66, 0.56, 0.05]]), 0.04, 'b9bdc7', [0, 0.25, 0], { e: 0.012, f: 'metal' }), flatDisc(0.77, 0.28, -0.24, 0.075, 0.05, '1d1e22'), flatDisc(0.83, 0.28, -0.02, 0.085, 0.05, '1d1e22'), ring([0.085, 0.008], '8f949f', [0.83, 0.3, -0.02], { r: FACE, f: 'metal' }),
  ], [9, 0, 0], [0, 0.12, -0.5]);
  return {
    parts: [
      ...board, plan(oblong(1.6, 1.3, 0.1), 0.2, '24262c', [0.02, 0.1, -0.5], { e: 0.03 }),
      // The rest: an arch down from the keys, then a flat with cut corners.
      hull([[0.06, 0.8, 0.02, 0.25, 6, -0.04], [0.2, 0.82, 0.02, 0.4, 5, -0.04], [0.4, 0.84, 0.02, 0.42, 5, -0.05], [0.7, 0.9, 0.02, 0.27, 5, -0.06], [0.95, 0.96, 0.02, 0.17, 6, -0.07]], '2a2c32', { f: 'rubber' }), plan(rounded([[-1.03, 0.8], [0.89, 0.8], [0.98, 1.15, 0.08], [0.62, 1.75, 0.08], [-0.68, 1.75, 0.08], [-1.12, 1.35, 0.08]]), 0.15, '2a2c32', [0, 0.095, 0], { e: 0.04, f: 'rubber' }),
      ...many(5, (i) => range(9, (k) => cyl([0.014, 0.014, 0.01, 0.003], '565a65', [-0.75 + k * 0.17 + (i % 2) * 0.085, 0.173, 1.05 + i * 0.13]))),
      // The hinge between, with its knob; the small stick beside it.
      cyl([0.2, 0.2, 0.2, 0.03], '43464f', [0.82, 0.24, 0.32], { r: [0, 0, 90], f: 'satin' }), cyl([0.09, 0.09, 0.1, 0.02], '8f949f', [0.95, 0.24, 0.32], { r: [0, 0, 90], f: 'metal' }), ...pose(stick(0, 0, 0, { r: 0.09, tall: 0.09, c: '6d717c' }), [-52, 30, 0], [0.92, 0.4, 0.12]),
      tube([[0.3, 0.26, -1.24], [0.36, 0.2, -1.42], [0.7, 0.03, -1.55], [1.1, 0.03, -1.4]], [0.03, 0.028], '4a4d57', { f: 'rubber' }),
    ],
    joints: [{ label: 'Press a key', to: [0, -0.045, 0.007], press: 1 }], view: [-0.5, 0.62],
  };
}

/** A guitar for learning: a dark body with two lobes, a slim neck with strings of its own, a red controller docked in its side. */
function guitar() {
  const c = '47505f', deck = '5d6878', steel = 'e3e6ec', dark = '23272f';
  const body = [[0.4, 1.5], [0.85, 1.72], [1.32, 1.5], [1.5, 1.02], [1.2, 0.6], [1.12, 0.2], [0.86, -0.28], [0.3, -0.52], [-0.45, -0.72], [-1.2, -1.02], [-1.72, -0.86], [-1.76, -0.3], [-1.32, 0.3], [-0.86, 0.72], [-0.7, 1.2], [-0.4, 1.5]];
  const lines = (n, w, y0, y1, z) => range(n, (i) => tube([[(i - (n - 1) / 2) * w, y0, z], [(i - (n - 1) / 2) * w, y1, z]], [0.011, 0.011], steel, { f: 'metal' }));
  const parts = pose([
    cut(body, 0.42, c, [0, 0, 0], { o: 1, e: 0.13, f: 'satin' }), cut(body.map(([x, y]) => [x * 0.86 - 0.01, y * 0.86 + 0.05]), 0.05, '3a424f', [0, 0, -0.215], { o: 1, e: 0.02 }),
    // The raised deck down the middle.
    cut(rounded([[-0.34, 2.0, 0.08], [0.34, 2.0, 0.08], [0.56, 1.5, 0.1], [0.56, -0.1, 0.16], [0.36, -0.36, 0.1], [-0.36, -0.36, 0.1], [-0.56, -0.1, 0.16], [-0.56, 1.5, 0.1]]), 0.2, deck, [0, 0, 0.2], { e: 0.05, f: 'satin' }),
    cut(oblong(0.72, 1.1, 0.06), 0.04, dark, [0, 0.93, 0.305], { e: 0.012 }), ...lines(6, 0.105, 0.44, 1.42, 0.335), ...[0.42, 1.44].map((y) => box([0.64, 0.05, 0.06, 0.02], '8f97a6', [0, y, 0.325], { f: 'metal' })),
    cut(oblong(0.5, 0.2, 0.05), 0.04, dark, [0, 0.12, 0.31], { e: 0.012 }), box([0.1, 0.1, 0.03, 0.03], '6aa0ff', [0, 0.12, 0.33], { f: 'glow' }), ...[-0.16, 0.16].map((x) => disc(x, 0.12, 0.33, 0.034, 0.03, '8f97a6')),
    // The neck: strings above a plain joint, narrow frets, a round end.
    cut(rounded([[-0.27, 1.7], [0.27, 1.7], [0.25, 5.25, 0.2], [-0.25, 5.25, 0.2]]), 0.2, '39414e', [0, 0, 0.16], { e: 0.05, f: 'satin' }), box([0.46, 2.5, 0.03, 0.01], dark, [0, 3.62, 0.265]), ...range(12, (i) => box([0.46, 0.02, 0.04, 0.006], '8f97a6', [0, 2.42 + i * 0.215, 0.266], { f: 'metal' })), ...lines(6, 0.07, 2.36, 4.86, 0.296), box([0.5, 0.06, 0.07, 0.02], 'd5d8df', [0, 4.88, 0.27]), box([0.5, 0.06, 0.07, 0.02], '8f97a6', [0, 2.34, 0.27], { f: 'metal' }),
    // The red controller in its rail on the shoulder.
    ...pose([box([0.12, 1.0, 0.2, 0.03], dark, [0.16, 0, 0]), cut(rounded([[0.13, -0.5], [0.13, 0.5], [-0.17, 0.5, 0.15], [-0.17, -0.5, 0.15]]), 0.17, 'ff5442', [0, 0, 0.02], { e: 0.045, f: 'satin' }), ...stick(-0.02, -0.08, 0.1, { r: 0.075, tall: 0.05 }), ...four(-0.02, 0.2, 0.112, 0.032, 0.062, '1d1e22', 0.03), box([0.04, 0.04, 0.02, 0.008], '1d1e22', [0, -0.32, 0.106])], [0, 0, -10], [-0.86, 1.32, 0.1]),
    ...[[0.95, 1.3], [-1.35, -0.6]].map(([x, y]) => cyl([0.05, 0.07, 0.07, 0.02], steel, [x, y, 0.23], { r: FACE, f: 'metal' })), box([0.7, 1.2, 0.03, 0.04], dark, [0, 0.7, -0.24]), ...range(4, (i) => disc(i % 2 ? 0.28 : -0.28, i < 2 ? 0.2 : 1.2, -0.256, 0.03, 0.012, '8f97a6', { f: 'metal' })),
    // Its pick, held under the strings.
    cut(rounded([[-0.12, 0.1, 0.05], [0.12, 0.1, 0.05], [0, -0.14, 0.05]]), 0.025, 'ffb23e', [0.12, 0.72, 0.362], { r: [0, 0, 14], e: 0.008, f: 'gloss' }),
  ], [-6, 0, -24], [0, 1.14, 0]);
  return { parts, view: [-0.32, 0.12] };
}

/* ---------- Machines for old games. ---------- */
const port7 = (x, y, z, c = '2a2c32', dot = '8f949f') => [box([0.36, 0.13, 0.04, 0.05], c, [x, y, z]), ...range(5, (i) => disc(x - 0.12 + i * 0.06, y, z + 0.02, 0.016, 0.014, dot))];
const port9 = (x, y, z, c = '15161a') => [cut(rounded([[-0.15, 0.06, 0.02], [0.15, 0.06, 0.02], [0.12, -0.06, 0.02], [-0.12, -0.06, 0.02]]), 0.05, c, [x, y, z], { e: 0.01 }), ...range(5, (i) => disc(x - 0.08 + i * 0.04, y + 0.02, z + 0.026, 0.01, 0.01, 'aeb3be'))];
/** A dog-bone pad, lying on its back. */
const bone = ({ c, disc: d, keys, dpad = '2b2d33', face }) => [
  cut(even([[0, 0.14], [0.3, 0.14], [0.44, 0.28], [0.66, 0.33], [0.86, 0.2], [0.93, -0.03], [0.85, -0.25], [0.66, -0.36], [0.46, -0.3], [0.3, -0.17], [0, -0.17]].map(([x, y]) => [x, y * 1.02])), 0.17, c, [0, 0, 0], { o: 1, e: 0.06, f: 'satin' }),
  disc(0.58, -0.02, 0.085, 0.27, 0.014, d, { f: 'satin' }), ...cross(-0.58, -0.02, 0.098, 0.28, 0.092, 0.045, dpad, { f: 'gloss' }), disc(-0.58, -0.02, 0.085, 0.2, 0.01, face ?? d, { f: 'satin' }),
  ...[-1, 1].map((s) => cut(oblong(0.36, 0.14, 0.068), 0.014, face ?? '9a9daa', [0.58 + s * 0.066, -0.02 - s * 0.066, 0.096], { r: [0, 0, 45], e: 0.004 })), ...four(0.58, -0.02, 0.112, 0.056, 0.132, keys, 0.045),
  ...[-0.1, 0.1].map((x) => cut(oblong(0.12, 0.04, 0.019), 0.03, '4a4d57', [x, -0.04, 0.09], { r: [0, 0, 28], e: 0.008 })), tube([[0.4, 0.27, -0.01], [0.62, 0.34, -0.01], [0.82, 0.24, -0.01]], [0.04, 0.034], keys[1], { m: 1, f: 'gloss' }), box([0.5, 0.2, 0.014, 0.02], '6d717c', [0, 0, -0.082]),
];
const lead = (pts, c = '4a4d57') => tube(pts, [0.024, 0.024], c, { f: 'rubber' });

/** Five families of cartridge: a long body, a black slanting deck with four coloured doors, the pad docked behind. */
function retron5({ body, band, deck, frame, flap, pad, keys, dot }) {
  const door = (z, w, i) => [box([1.62, 0.05, 0.36, 0.03], frame, [0, 0.69, z], { r: [5, 0, 0], f: 'satin' }), { ...box([w, 0.03, 0.22, 0.012], flap, [i % 2 ? 0.04 : -0.02, 0.72, z], { r: [12, 0, 0], f: 'satin' }), ...(i === 1 ? { j: 0 } : {}) }, box([w + 0.03, 0.02, 0.03, 0.006], '0c0d0f', [i % 2 ? 0.04 : -0.02, 0.712, z + 0.118], { r: [5, 0, 0] })];
  const handset = [
    cut(rounded([[-0.72, -0.24, 0.1], [0.72, -0.24, 0.1], [0.78, 0.2, 0.12], [0.5, 0.28, 0.1], [-0.5, 0.28, 0.1], [-0.78, 0.2, 0.12]]), 0.16, pad, [0, 0, 0], { e: 0.045, f: 'satin' }), tube([[-0.72, 0.18, -0.06], [-0.5, 0.29, -0.06], [0.5, 0.29, -0.06], [0.72, 0.18, -0.06]], [0.07, 0.07], flap, { f: 'satin' }), box([1.4, 0.4, 0.08, 0.04], flap, [0, 0, -0.08]),
    ...stick(-0.46, 0.0, 0.082, { r: 0.11, collar: body, well: '4a4d57', c: dot, tall: 0.05 }), ...many(2, (r) => range(3, (i) => disc(0.24 + i * 0.13 + r * 0.03, -0.09 + r * 0.14 + i * 0.02, 0.092, 0.044, 0.034, r ? '9a9fac' : keys))), ...[-0.18, -0.05, 0.08].map((x) => disc(x, 0.13, 0.086, 0.028, 0.02, '9a9fac')),
  ];
  return {
    parts: [
      plan(oblong(2.16, 2.94, 0.26), 0.16, band, [0, 0.13, 0], { e: 0.04, f: 'satin' }), plan(oblong(2.12, 2.9, 0.26), 0.4, body, [0, 0.4, 0], { e: 0.07, f: 'satin' }),
      side([[1.22, 0.58], [1.08, 0.66], [-0.72, 0.7], [-0.82, 0.58]], 1.84, deck, [0, 0, 0], { e: 0.03, f: 'gloss' }), ...[[-0.52, 1.36], [-0.1, 1.5], [0.32, 1.2], [0.74, 1.42]].flatMap(([z, w], i) => door(z, w, i)), ...range(5, (i) => disc(0, 0, 0, 0.024, 0.01, i ? dot : '9dffb0', { at: [-0.2 + i * 0.1, 0.665, 1.02], r: [6, 0, 0], f: i ? 'satin' : 'glow' })),
      // Behind the deck: a well with its air slots, the pad standing in it.
      box([1.8, 0.03, 0.46, 0.02], band, [0, 0.6, -1.1]), box([1.86, 0.1, 0.05, 0.02], body, [0, 0.64, -0.86]), box([1.86, 0.1, 0.05, 0.02], body, [0, 0.64, -1.35]), ...pose(handset, [-14, 0, 0], [0, 0.86, -1.1]),
      // A card slot and a key in front; plugs down both sides.
      box([0.5, 0.05, 0.04, 0.012], '15161a', [0.05, 0.43, 1.445]), box([0.4, 0.014, 0.044, 0.004], '57b06a', [0.05, 0.425, 1.446]), box([0.24, 0.1, 0.05, 0.03], flap, [-0.72, 0.44, 1.44]),
      ...[-1, 1].flatMap((s) => pose([...port7(0.55, 0, 0), ...port9(0, 0.02, 0), box([0.2, 0.12, 0.04, 0.02], '15161a', [-0.42, 0.02, 0])], [0, s * 90, 0], [s * 1.056, 0.36, s * 0.0 + 0.3])),
      ...[[-0.5, 0.2, 0.08], [-0.1, 0.12, 0.06], [0.3, 0.12, 0.12]].map(([x, w, h]) => box([w, h, 0.03, 0.01], '15161a', [x, 0.38, -1.446])), ...range(4, (i) => box([1.3, 0.02, 0.02, 0.008], band, [0, 0.47 + i * 0.03, -1.444])), ...[[-0.85, -1.2], [0.85, -1.2], [-0.85, 1.2], [0.85, 1.2]].map(([x, z]) => cyl([0.1, 0.1, 0.06, 0.01], '24262c', [x, 0.03, z])),
    ],
    joints: [{ label: 'Push in a door', at: [0, 0.72, -0.2], axis: [1, 0, 0], by: 34, press: 1 }], view: [-0.55, 0.52],
  };
}

/** Three slots in a stepped wedge, a big dial to choose the machine, six plugs in a row, two small wireless pads. */
function retron3() {
  const teal = '6fd6cf', pink = 'ff8f8a', sun = 'ffd76a', cream = 'fff3d6', slot = '2a3a40';
  const step = (y, z, w, c) => [box([1.96, 0.09, 0.36, 0.035], c, [0, y, z], { r: [7, 0, 0], f: 'satin' }), box([w, 0.02, 0.18, 0.008], slot, [0, y + 0.043, z], { r: [7, 0, 0], f: 'matte' }), box([w - 0.06, 0.022, 0.025, 0.006], 'dfe3e8', [0, y + 0.045, z], { r: [7, 0, 0], f: 'metal' })];
  const pad = (c, k) => [
    cut(even([[0, 0.24], [0.4, 0.26], [0.62, 0.2], [0.7, -0.02], [0.6, -0.3], [0.42, -0.3], [0.28, -0.14], [0, -0.13]]), 0.17, c, [0, 0, 0], { o: 1, e: 0.06, f: 'satin' }), disc(-0.42, 0.03, 0.084, 0.16, 0.012, cream), ...cross(-0.42, 0.03, 0.105, 0.22, 0.075, 0.04, k), ...many(2, (r) => range(3, (i) => disc(0.26 + i * 0.12, -0.04 + r * 0.115 + i * 0.02, 0.1, 0.042, 0.036, r ? sun : k))), ...[-0.07, 0.07].map((x) => cut(oblong(0.09, 0.036, 0.017), 0.024, cream, [x, 0.06, 0.09], { e: 0.006 })), box([0.4, 0.2, 0.014, 0.02], '4fb5af', [0, 0.06, -0.082]),
  ];
  return {
    parts: [
      // Broad and low, round at the nose, narrower behind.
      plan(rounded([[-1.12, -0.92, 0.2], [1.12, -0.92, 0.2], [1.38, 0.5, 0.3], [0.9, 0.98, 0.35], [-0.9, 0.98, 0.35], [-1.38, 0.5, 0.3]]), 0.42, teal, [0, 0.27, 0], { e: 0.1, f: 'satin' }), plan(rounded([[-1.06, -0.86, 0.2], [1.06, -0.86, 0.2], [1.3, 0.46, 0.3], [0.86, 0.92, 0.3], [-0.86, 0.92, 0.3], [-1.3, 0.46, 0.3]]), 0.08, '3f8f8b', [0, 0.05, 0], { e: 0.02 }),
      side([[0.42, 0.44], [0.36, 0.52], [-0.72, 0.68], [-0.82, 0.6], [-0.82, 0.4], [0.4, 0.4]], 2.08, pink, [0, 0, 0], { e: 0.04, f: 'satin' }), ...step(0.655, -0.6, 1.3, sun), ...step(0.605, -0.21, 1.42, cream), ...step(0.555, 0.18, 1.2, sun),
      // The dial in a ring, with its pointer; a key at each side.
      cyl([0.25, 0.28, 0.05, 0.02], cream, [0, 0.49, 0.64]), ...joined([cyl([0.17, 0.19, 0.12, 0.03], pink, [0, 0.55, 0.64], { f: 'gloss' }), box([0.05, 0.05, 0.3, 0.02], 'ffffff', [0, 0.61, 0.64])], 0), ...[-0.62, 0.62].map((x) => box([0.28, 0.07, 0.14, 0.03], x < 0 ? sun : pink, [x, 0.49, 0.62], { f: 'gloss' })), box([0.08, 0.02, 0.03, 0.008], '8dff9a', [0.33, 0.482, 0.76], { f: 'glow' }),
      ...port7(-0.62, 0.27, 0.975, slot), ...port9(-0.24, 0.28, 0.975, slot), ...port9(0.08, 0.28, 0.975, slot), box([0.22, 0.12, 0.04, 0.02], slot, [0.36, 0.27, 0.975]), ...port7(0.7, 0.27, 0.975, slot),
      ...['ffd76a', 'ffffff', 'ff5a5a'].map((c, i) => cyl([0.05, 0.05, 0.06, 0.01], c, [-0.5 + i * 0.16, 0.3, -0.93], { r: FACE })), box([0.2, 0.1, 0.03, 0.01], slot, [0.3, 0.3, -0.92]), box([1.5, 0.04, 0.02, 0.01], '3f8f8b', [0, 0.42, -0.915]),
      ...pose(pad(teal, pink), [-78, 0, 14], [-0.82, 0.115, 1.68]), ...pose(pad(pink, '3f8f8b'), [-78, 0, -12], [0.84, 0.115, 1.66]),
    ],
    joints: [{ label: 'Turn the dial', at: [0, 0.55, 0.64], axis: [0, 1, 0], by: 55 }], view: [-0.42, 0.56],
  };
}

/** Two slots: a wide one in front, a curved one in a raised arch behind; a square pad and a dog-bone one. */
function retron2() {
  const c = 'a3a5af', low = '7d808b', lilac = '8f7fd0', deep = '5b43b0', dark = '34363d';
  const square = [
    box([1.24, 0.54, 0.14, 0.03], 'aeb0b9', [0, 0, 0], { f: 'satin' }), box([1.14, 0.4, 0.014, 0.01], '24262c', [0, -0.02, 0.07]), ...range(3, (i) => box([0.36, 0.05, 0.012, 0.01], '8f949f', [-0.02, 0.12 - i * 0.075, 0.077])), box([0.36, 0.1, 0.014, 0.02], 'c3c5cc', [-0.02, -0.13, 0.077]), ...[-0.1, 0.07].map((x) => cut(oblong(0.11, 0.04, 0.019), 0.03, '24262c', [x, -0.13, 0.088], { e: 0.007 })),
    ...cross(-0.4, -0.03, 0.09, 0.24, 0.08, 0.04, '3f424b'), ...[0.27, 0.45].flatMap((x) => [box([0.16, 0.16, 0.014, 0.02], 'c3c5cc', [x, -0.09, 0.077]), disc(x, -0.09, 0.095, 0.058, 0.04, 'd6303a')]), box([0.8, 0.3, 0.012, 0.02], 'a9abb5', [0, 0, -0.072]),
  ];
  return {
    parts: [
      plan(oblong(2.3, 2.0, 0.1), 0.26, low, [0, 0.17, 0], { e: 0.03, f: 'satin' }), plan(oblong(2.26, 1.96, 0.1), 0.18, c, [0, 0.36, 0], { e: 0.05, f: 'satin' }),
      // The arch behind, with the curved slot; the plain slot before it.
      side([[-0.02, 0.42], [-0.08, 0.6], [-0.22, 0.72], [-0.48, 0.77], [-0.74, 0.72], [-0.88, 0.58], [-0.92, 0.42]], 1.72, c, [0, 0, 0], { e: 0.05, f: 'satin' }), ...[-1, 1].map((s) => box([0.16, 0.16, 0.7, 0.03], low, [s * 0.95, 0.48, -0.46])), box([1.38, 0.03, 0.2, 0.012], dark, [0, 0.765, -0.48]), { ...box([1.32, 0.02, 0.09, 0.006], lilac, [0, 0.782, -0.435]), j: 0 }, { ...box([1.32, 0.02, 0.09, 0.006], lilac, [0, 0.782, -0.528]), j: 1 },
      box([1.4, 0.08, 0.34, 0.03], low, [0, 0.46, 0.24]), box([1.22, 0.02, 0.17, 0.01], '15161a', [0, 0.5, 0.24]), box([1.16, 0.022, 0.03, 0.006], 'd9b257', [0, 0.501, 0.24], { f: 'metal' }),
      // Two sliding keys, the switch between machines, the light.
      ...[-0.62, 0.62].flatMap((x) => [box([0.34, 0.03, 0.24, 0.02], low, [x, 0.455, 0.7]), box([0.26, 0.09, 0.13, 0.03], deep, [x, 0.49, 0.69], { f: 'gloss' })]), box([0.26, 0.03, 0.12, 0.02], dark, [0, 0.455, 0.7]), box([0.09, 0.06, 0.1, 0.02], 'eceef2', [-0.05, 0.48, 0.7]), box([0.06, 0.02, 0.03, 0.006], 'ff5145', [0, 0.45, 0.88], { f: 'glow' }),
      ...port7(-0.72, 0.21, 0.995), ...port7(-0.28, 0.21, 0.995), ...[0.26, 0.68].flatMap((x) => [cut([[-0.13, 0.08], [0.13, 0.08], [0.13, -0.08], [-0.05, -0.08], [-0.13, 0]], 0.05, '15161a', [x, 0.21, 0.995], { e: 0.01 }), ...range(6, (i) => disc(x - 0.05 + (i % 3) * 0.06, 0.235 - Math.floor(i / 3) * 0.055, 1.022, 0.013, 0.01, 'd9b257'))]),
      ...[[-0.5, 0.2, 0.08], [0, 0.12, 0.06], [0.45, 0.3, 0.12]].map(([x, w, h]) => box([w, h, 0.03, 0.01], '15161a', [x, 0.2, -0.99])), ...range(5, (i) => box([1.2, 0.02, 0.02, 0.008], '8f949f', [0, 0.5 + i * 0.04, -0.93])),
      ...pose(bone({ c: 'a3a5af', disc: '8b8e99', face: '6d717c', keys: [lilac, deep, deep, lilac] }), [-76, 0, 10], [-0.92, 0.12, 1.82]), ...pose(square, [-76, 0, -12], [0.86, 0.11, 1.8]), lead([[-0.91, 0.12, 1.76], [-0.86, 0.06, 1.42], [-0.76, 0.1, 1.18], [-0.72, 0.21, 1.02]]), lead([[0.84, 0.12, 1.66], [0.8, 0.06, 1.38], [0.7, 0.12, 1.14], [0.68, 0.21, 1.02]]),
    ],
    joints: [{ label: 'Push in the doors', at: [0, 0.782, -0.39], axis: [1, 0, 0], by: 50, press: 1 }, { label: 'Push in the back door', at: [0, 0.782, -0.573], axis: [1, 0, 0], by: -50, press: 1 }], view: [-0.42, 0.54],
  };
}

/** One slot: a small round-shouldered box like a loaf, its door on the crown, two dog-bone pads. */
function supaRetron({ c, low, crown, a, b, face, dpad }) {
  const pad = bone({ c, disc: low, face, keys: [a, b, b, a], dpad });
  return {
    parts: [
      hull([[-0.74, 0.86, 0.08, 0.52, 4.5], [-0.7, 0.9, 0.05, 0.58, 4.5], [-0.2, 0.92, 0.05, 0.68, 4], [0.3, 0.92, 0.05, 0.62, 4], [0.68, 0.9, 0.05, 0.45, 4.5], [0.74, 0.86, 0.08, 0.4, 4.5]], c, { f: 'satin' }), plan(oblong(1.8, 1.46, 0.14), 0.09, low, [0, 0.055, 0], { e: 0.02 }),
      side([[0.24, 0.56], [0.18, 0.71], [-0.12, 0.76], [-0.44, 0.73], [-0.54, 0.56]], 1.5, crown, [0, 0, 0], { e: 0.05, f: 'gloss' }), box([1.34, 0.03, 0.2, 0.01], '15161a', [0, 0.752, -0.14], { r: [-1, 0, 0] }), { ...box([1.3, 0.022, 0.17, 0.008], a, [0, 0.768, -0.14]), j: 0 },
      // Two keys on the slope, a light, a stripe round the nose.
      ...[-0.5, 0.5].map((x) => cut(oblong(0.34, 0.13, 0.06), 0.07, b, [x, 0.585, 0.45], { r: [-66, 0, 0], e: 0.02, f: 'gloss' })), disc(0, 0.575, 0.48, 0.026, 0.02, 'ff5145', { r: [22, 0, 0], f: 'glow' }), ...port7(-0.36, 0.24, 0.745), ...port7(0.36, 0.24, 0.745), box([1.76, 0.02, 0.02, 0.008], a, [0, 0.36, 0.738]),
      ...[[-0.35, 0.2, 0.08], [0, 0.12, 0.06], [0.35, 0.24, 0.1]].map(([x, w, h]) => box([w, h, 0.03, 0.01], '15161a', [x, 0.24, -0.74])), ...range(3, (i) => box([1.0, 0.02, 0.02, 0.008], low, [0, 0.38 + i * 0.045, -0.742])), ...range(5, (i) => box([0.02, 0.18, 0.05, 0.008], low, [0.918, 0.34, -0.3 + i * 0.1], { m: 1 })),
      ...pose(pad, [-76, 0, 12], [-0.96, 0.12, 1.5]), ...pose(pad, [-76, 0, -12], [0.98, 0.12, 1.5]), lead([[-0.95, 0.12, 1.45], [-0.88, 0.06, 1.12], [-0.42, 0.1, 0.92], [-0.36, 0.24, 0.77]]), lead([[0.97, 0.12, 1.45], [0.88, 0.06, 1.12], [0.42, 0.1, 0.92], [0.36, 0.24, 0.77]]),
    ],
    joints: [{ label: 'Push in the door', at: [0, 0.768, -0.225], axis: [1, 0, 0], by: 45, press: 1 }], view: [-0.42, 0.5],
  };
}

/** After the ribbed wedge of 1977: amber, a slot in its step, a row of bright switches, a stick with one red button. */
function retron77() {
  const c = 'd9771f', deep = '8a4312', dark = '2a221e', steel = 'dfe2e8';
  const joy = [
    box([0.74, 0.2, 0.74, 0.08], c, [0, 0.12, 0], { f: 'gloss' }), box([0.66, 0.04, 0.66, 0.02], dark, [0, 0.23, 0]), cut(round(0.24, 8, [0, 0], PI / 8), 0.03, deep, [0, 0.255, 0.04], { r: [-90, 0, 0], e: 0.008 }), cyl([0.11, 0.2, 0.1, 0.03], '1b1614', [0, 0.31, 0.04], { f: 'rubber' }),
    { ...cyl([0.05, 0.062, 0.5, 0.02], '3a322d', [0, 0.56, 0.04], { f: 'rubber' }), j: 1 }, { ...blob([0.085, 0.07, 0.085], '3a322d', [0, 0.82, 0.04], { f: 'rubber' }), j: 1 }, flatDisc(-0.24, 0.27, 0.23, 0.075, 0.06, 'e8322c'), flatDisc(0.24, 0.265, -0.23, 0.07, 0.05, steel, { f: 'metal' }),
  ];
  const tops = [-0.92, -0.72, -0.36, 0.36, 0.72, 0.92];
  return {
    parts: [
      // A flat front part with ribs, and a sloping bank behind it.
      side([[0.88, 0.04], [0.88, 0.22], [-0.1, 0.32], [-0.26, 0.62], [-0.72, 0.68], [-0.86, 0.6], [-0.86, 0.04]], 2.3, c, [0, 0, 0], { e: 0.035, f: 'gloss' }), side([[0.84, 0], [0.84, 0.05], [-0.82, 0.05], [-0.82, 0]], 2.2, dark, [0, 0.01, 0], { e: 0.01 }),
      ...range(15, (i) => box([2.18, 0.03, 0.026, 0.008], deep, [0, 0.238 + i * 0.0062, 0.78 - i * 0.06], { r: [6, 0, 0] })), side([[0.905, 0.05], [0.905, 0.2], [0.87, 0.2], [0.87, 0.05]], 2.26, deep, [0, 0, 0], { e: 0.008, f: 'gloss' }),
      side([[-0.13, 0.33], [-0.27, 0.6], [-0.3, 0.59], [-0.16, 0.32]], 2.2, dark, [0, 0.016, 0.02], { e: 0.006, f: 'gloss' }), box([1.0, 0.03, 0.26, 0.02], dark, [0, 0.67, -0.5], { r: [-7, 0, 0] }), box([0.8, 0.034, 0.14, 0.01], '0c0a09', [0, 0.673, -0.5], { r: [-7, 0, 0] }), box([0.76, 0.036, 0.024, 0.006], 'd9b257', [0, 0.674, -0.5], { r: [-7, 0, 0], f: 'metal' }),
      ...tops.flatMap((x, i) => [cyl([0.05, 0.06, 0.025, 0.006], steel, [x, 0.46, -0.192], { r: [63, 0, 0], f: 'metal' }), { ...cap([0.022, 0.12], steel, [x, 0.5, -0.13], { r: [i ? 48 : 48, 0, 0], f: 'metal' }), ...(i ? {} : { j: 0 }) }]), disc(0, 0.46, -0.196, 0.026, 0.02, 'ffd76a', { r: [27, 0, 0], f: 'glow' }),
      ...port9(-0.7, 0.42, -0.862), ...port9(0.7, 0.42, -0.862), ...[[-0.25, 0.2, 0.08], [0.05, 0.12, 0.06], [0.3, 0.14, 0.05]].map(([x, w, h]) => box([w, h, 0.03, 0.01], '15161a', [x, 0.42, -0.862])),
      // A plain cartridge in the slot.
      box([0.74, 0.52, 0.12, 0.03], '34302e', [0, 0.92, -0.53], { r: [-7, 0, 0] }), box([0.6, 0.3, 0.014, 0.01], 'f0b429', [0, 0.95, -0.468], { r: [-7, 0, 0], f: 'satin' }), ...range(3, (i) => box([0.6, 0.03, 0.016, 0.004], ['e8322c', 'ff8a3d', 'fff3d6'][i], [0, 0.9 + i * 0.05, -0.462 - i * 0.0062], { r: [-7, 0, 0] })), box([0.66, 0.03, 0.124, 0.01], '4a4542', [0, 1.14, -0.557], { r: [-7, 0, 0] }),
      ...pose(joined(joy, undefined).map((q, i) => (i === 4 || i === 5 ? { ...q, j: 1 } : q)), [0, -16, 0], [0.62, 0, 1.52]), lead([[0.72, 0.1, 1.16], [0.95, 0.03, 1.02], [1.4, 0.03, 0.6], [1.42, 0.03, -0.7], [0.95, 0.2, -1.05], [0.7, 0.42, -0.89]], '3a322d'),
    ],
    joints: [{ label: 'Flip the switch', at: [-0.92, 0.46, -0.19], axis: [1, 0, 0], by: -40 }, { label: 'Push the stick', at: [0.62, 0.3, 1.56], axis: [1, 0, -0.4], by: 14, press: 1 }], view: [-0.42, 0.5],
  };
}

/** The smallest: a square black box you could hold in one hand, a thin game card in its mouth, bright lines in yellow and orange. */
function retronGx() {
  const c = '34363d', yellow = 'ffc61a', orange = 'ff7a2e';
  return {
    parts: [
      plan(oblong(1.5, 1.44, 0.12), 0.34, c, [0, 0.22, 0], { e: 0.05, f: 'satin' }), plan(oblong(1.42, 1.36, 0.12), 0.06, '1d1e22', [0, 0.04, 0], { e: 0.02 }), plan(oblong(1.52, 1.46, 0.12), 0.03, yellow, [0, 0.16, 0], { e: 0.01, f: 'satin' }),
      // The raised lid, cut away in front round the card; grooves at its back.
      plan(rounded([[-0.68, -0.64, 0.1], [0.68, -0.64, 0.1], [0.68, 0.24, 0.05], [0.4, 0.3, 0.04], [0.36, 0.06, 0.03], [-0.36, 0.06, 0.03], [-0.4, 0.3, 0.04], [-0.68, 0.24, 0.05]]), 0.1, '4a4d57', [0, 0.42, 0], { e: 0.03, f: 'satin' }), ...range(6, (i) => box([1.1, 0.02, 0.03, 0.008], '1d1e22', [0, 0.468, -0.54 + i * 0.07])), box([1.36, 0.012, 0.035, 0.004], orange, [0, 0.47, -0.08]), box([0.72, 0.05, 0.05, 0.01], '08090b', [0, 0.41, 0.07]),
      ...joined([box([0.54, 0.026, 0.86, 0.012], 'f4f6f8', [0, 0.408, 0.4], { f: 'gloss' }), box([0.48, 0.03, 0.5, 0.006], '3c86e0', [0, 0.408, 0.5]), cut(star(0.12, 0.05, 4), 0.01, yellow, [0, 0.426, 0.52], { r: [-90, 0, 0], e: 0.002 }), ...range(3, (i) => box([0.4, 0.03, 0.012, 0.003], 'c3c8d2', [0, 0.409, 0.72 + i * 0.03]))], 0),
      // The sliding key at the left locks the card in.
      box([0.12, 0.03, 0.4, 0.015], '1d1e22', [-0.55, 0.392, 0.48]), { ...box([0.1, 0.07, 0.16, 0.03], yellow, [-0.55, 0.41, 0.56], { f: 'gloss' }), j: 1 }, box([0.12, 0.03, 0.18, 0.02], orange, [0.55, 0.4, 0.52], { f: 'gloss' }), flatDisc(0.55, 0.392, 0.34, 0.022, 0.02, '8dff9a', { f: 'glow' }),
      ...port9(-0.45, 0.255, 0.722), ...port9(0.45, 0.255, 0.722), ...[-0.12, 0.12].map((x) => box([0.15, 0.06, 0.03, 0.01], '08090b', [x, 0.255, 0.716])), ...[-0.12, 0.12].map((x) => box([0.11, 0.016, 0.034, 0.004], 'e8ebf0', [x, 0.262, 0.717])),
      ...[[-0.4, 0.2, 0.07], [0, 0.12, 0.06], [0.35, 0.16, 0.06]].map(([x, w, h]) => box([w, h, 0.03, 0.01], '08090b', [x, 0.27, -0.716])), ...[-1, 1].flatMap((s) => range(5, (i) => box([0.02, 0.1, 0.04, 0.008], '1d1e22', [s * 0.748, 0.29, -0.4 + i * 0.09]))), ...[[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].map(([x, z]) => cyl([0.07, 0.07, 0.04, 0.01], '15161a', [x, 0.02, z])),
    ],
    joints: [{ label: 'Pull out the card', to: [0, 0, 0.5] }, { label: 'Slide the key', to: [0, 0, -0.16] }], view: [-0.5, 0.5],
  };
}

/** The part round a Super Nintendo's slot: a curved grey plate with two sprung doors. */
function doorway() {
  const c = 'a3a5af', low = '7d808b', W = 1.72;
  const shell = [[0.44, 0], [0.42, 0.18], [0.32, 0.28], [0.15, 0.335], [0, 0.35], [-0.15, 0.335], [-0.32, 0.28], [-0.42, 0.18], [-0.44, 0]];
  const inner = shell.map(([z, y]) => [z * 0.9, y - 0.045]).reverse();
  const piece = (w, x) => side([...shell, ...inner], w, c, [x, 0, 0], { e: 0.012, f: 'satin' });
  const strip = (s) => side([[s * 0.44, 0], [s * 0.42, 0.18], [s * 0.32, 0.28], [s * 0.15, 0.335], [s * 0.14, 0.29], [s * 0.29, 0.235], [s * 0.378, 0.135], [s * 0.396, 0]].map(([z, y]) => [z, y]), 1.42, c, [0, 0, 0], { e: 0.01, f: 'satin' });
  const parts = pose([
    piece(0.18, -W / 2 + 0.07), piece(0.18, W / 2 - 0.07), strip(1), strip(-1),
    // A sunk lip round the way in, and the doors in it.
    box([1.44, 0.03, 0.03, 0.01], low, [0, 0.325, 0.15]), box([1.44, 0.03, 0.03, 0.01], low, [0, 0.325, -0.15]), ...[-1, 1].map((s) => box([0.03, 0.06, 0.3, 0.01], low, [s * 0.71, 0.31, 0])),
    { ...box([1.38, 0.022, 0.135, 0.008], '5d606c', [0, 0.31, 0.069]), j: 0 }, { ...box([1.38, 0.022, 0.135, 0.008], '5d606c', [0, 0.31, -0.069]), j: 1 }, ...[0.115, -0.115].map((z, i) => ({ ...cyl([0.014, 0.014, 1.42, 0.004], 'dfe2e8', [0, 0.297, z], { r: [0, 0, 90], f: 'metal' }), j: i })), ...range(3, (i) => ({ ...box([1.2, 0.008, 0.01, 0.002], '8b8e99', [0, 0.323, 0.035 + i * 0.03]), j: 0 })), ...range(3, (i) => ({ ...box([1.2, 0.008, 0.01, 0.002], '8b8e99', [0, 0.323, -0.035 - i * 0.03]), j: 1 })),
    // Ridges at both ends, clips and screw posts below.
    ...[-1, 1].flatMap((s) => range(3, (i) => side(shell.slice(1, -1).map(([z, y]) => [z * 1.01, y + 0.012]).concat(shell.slice(1, -1).reverse().map(([z, y]) => [z * 0.98, y - 0.01])), 0.016, low, [s * (0.75 + i * 0.045), 0, 0], { e: 0.004 }))), ...[-0.6, 0, 0.6].flatMap((x) => [-1, 1].map((s) => box([0.14, 0.12, 0.04, 0.01], low, [x, -0.02, s * 0.41]))), ...[-1, 1].map((s) => cyl([0.05, 0.05, 0.3, 0.01], low, [s * 0.79, 0.12, 0])), 
  ], [38, 0, 0], [0, 0.36, 0]);
  const y = (n, z) => { const p = new Vector3(0, n, z).applyQuaternion(quat([38, 0, 0])); return [0, p.y + 0.36, p.z]; };
  return { parts, joints: [{ label: 'Push in the front door', at: y(0.31, 0.137), axis: [1, 0, 0], by: 62, press: 1 }, { label: 'Push in the back door', at: y(0.31, -0.137), axis: [1, 0, 0], by: -62, press: 1 }], view: [-0.4, 0.3] };
}

/** A case shaped like an old grey cartridge, open like a book: eight little game cards in their beds. */
function cartCase() {
  const c = 'b4b6be', low = '8f929d', W = 1.3, H = 1.44, colours = ['e2453c', '3c86e0', 'f0b429', '58b548', 'a566d8', 'ff8a3d', '2fb8b0', 'f06a9b'];
  const shape = rounded([[-W / 2, 0, 0.03], [W / 2, 0, 0.03], [W / 2, H, 0.05], [-W / 2, H, 0.05]]), at = (i) => [(i % 2 ? 1 : -1) * 0.28 + 0.02, 1.265 - Math.floor(i / 2) * 0.325];
  const lid = [cut(shape, 0.09, c, [0, 0, 0.13], { e: 0.025, f: 'satin' }), cut(rounded([[-0.3, 0.1, 0.02], [0.58, 0.1, 0.02], [0.58, 1.1, 0.02], [-0.3, 1.1, 0.02]]), 0.02, low, [0, 0, 0.176], { e: 0.006 }), ...range(9, (i) => box([0.24, 0.04, 0.03, 0.01], low, [-0.48, 0.2 + i * 0.11, 0.176])), box([1.1, 0.035, 0.03, 0.01], low, [0, 1.24, 0.176]), cut([[-0.09, 0.05], [0.09, 0.05], [0, -0.07]], 0.02, low, [0.14, 0.05 + 1.12, 0.176], { e: 0.004 }), cut(oblong(W - 0.12, H - 0.12, 0.03), 0.02, '6d717c', [0, H / 2, 0.082], { e: 0.004 })];
  return {
    parts: [
      cut(shape, 0.14, c, [0, 0, 0], { e: 0.03, f: 'satin' }), cut(oblong(W - 0.12, H - 0.12, 0.03), 0.02, '3f424b', [0, H / 2, 0.066], { e: 0.004 }),
      ...many(8, (i) => { const [x, y] = at(i); return [cut(oblong(0.36, 0.28, 0.03), 0.02, '23252b', [x, y - 0.03, 0.074], { e: 0.004 }), box([0.3, 0.225, 0.035, 0.025], '4a4d57', [x, y - 0.03, 0.092]), box([0.24, 0.13, 0.012, 0.012], colours[i], [x, y - 0.045, 0.111], { f: 'satin' }), box([0.12, 0.022, 0.014, 0.006], 'aeb3be', [x, y + 0.05, 0.11])]; }),
      ...joined(lid, 0), cyl([0.035, 0.035, H - 0.2, 0.01], low, [-W / 2 - 0.012, H / 2, 0.075]), box([0.05, 0.2, 0.09, 0.02], low, [W / 2 + 0.012, H / 2, 0.02]), ...range(7, (i) => box([0.9, 0.03, 0.014, 0.008], low, [0, 0.35 + i * 0.12, -0.072])),
    ],
  };
}
/** Drawn open: the lid is turned on its hinge before it is shown, and the joint closes it. */
function openCase() {
  const { parts } = cartCase(), by = -118, hinge = [-0.662, 0, 0.075];
  const lid = parts.filter((q) => q.j === 0).map((q) => ({ ...q, at: [q.at[0] - hinge[0], q.at[1], q.at[2] - hinge[2]] }));
  return { parts: [...parts.filter((q) => q.j !== 0), ...joined(pose(lid, [0, by, 0], hinge), 0)], joints: [{ label: 'Close the case', at: hinge, axis: [0, 1, 0], by: -by }], view: [-0.1, 0.24] };
}

/** A kit for the PlayStation 5: a headset, a base that charges two pads, a phone's clip and a long cable. */
function proKit() {
  const white = 'eef0f3', dark = '2a2c32', grey = '6d717c', blue = '58a8ff';
  const cup = (s) => [
    blob([0.17, 0.44, 0.36, 2.6], dark, [s * 0.74, 0.52, 0], { f: 'soft' }), blob([0.15, 0.42, 0.35, 2.8], white, [s * 0.92, 0.52, 0], { f: 'satin' }), cyl([0.22, 0.24, 0.05, 0.015], dark, [s * 1.06, 0.52, 0], { r: [0, 0, 90], f: 'gloss' }), ring([0.225, 0.016], blue, [s * 1.078, 0.52, 0], { r: [0, 90, 0], f: 'glow' }),
    tube([[s * 0.95, 0.5, 0.3], [s * 0.98, 0.98, 0.1], [s * 0.93, 1.2, 0]], [0.035, 0.05], grey, { f: 'metal' }), tube([[s * 0.95, 0.5, -0.3], [s * 0.98, 0.98, -0.1], [s * 0.93, 1.2, 0]], [0.035, 0.05], grey, { f: 'metal' }),
  ];
  const band = range(13, (i) => { const a = (i / 12) * PI; return [0.93 * cos(a), 1.18 + 0.72 * sin(a), 0]; });
  const headset = [...cup(-1), ...cup(1), tube(band, [0.065, 0.065], white, { w: 2.2 }), tube(range(9, (i) => { const a = PI * (0.15 + 0.7 * (i / 8)); return [0.84 * cos(a), 1.18 + 0.63 * sin(a), 0]; }), [0.06, 0.06], dark, { w: 2.4, f: 'soft' }), tube([[-0.93, 0.3, 0.22], [-0.88, 0.2, 0.5], [-0.6, 0.16, 0.74], [-0.36, 0.17, 0.8]], [0.026, 0.02], dark, { f: 'rubber' }), cap([0.05, 0.07], dark, [-0.32, 0.17, 0.81], { r: [0, 10, 90], f: 'soft' })];
  const base = [
    plan(oblong(1.7, 0.86, 0.2), 0.14, white, [0, 0.07, 0], { e: 0.04, f: 'satin' }), plan(oblong(1.5, 0.66, 0.16), 0.05, dark, [0, 0.145, 0], { e: 0.014, f: 'gloss' }),
    // A fin between two beds, each with its small plug and light.
    side([[0.22, 0.14], [0.06, 0.78], [-0.14, 0.84], [-0.3, 0.14]], 0.13, white, [0, 0, 0], { e: 0.04, f: 'satin' }), ...[-1, 1].flatMap((s) => [side([[0.24, 0.15], [0.12, 0.34], [-0.2, 0.42], [-0.3, 0.15]], 0.5, dark, [s * 0.42, 0, 0], { e: 0.03, f: 'satin' }), box([0.1, 0.09, 0.04, 0.014], 'cfd3db', [s * 0.42, 0.42, 0.0], { r: [-14, 0, 0], f: 'metal' }), box([0.34, 0.02, 0.02, 0.008], blue, [s * 0.42, 0.13, 0.425], { f: 'glow' })]),
  ];
  const clip = [cut(rounded([[-0.18, 0, 0.05], [0.18, 0, 0.05], [0.14, 0.26, 0.05], [-0.14, 0.26, 0.05]]), 0.3, dark, [0, 0, 0], { e: 0.03 }), box([0.07, 0.5, 0.07, 0.02], grey, [0, 0.42, -0.05], { r: [-10, 0, 0], f: 'metal' }), ...pose([box([0.84, 0.36, 0.05, 0.03], dark, [0, 0, 0]), box([0.06, 0.4, 0.17, 0.02], grey, [-0.42, 0, 0.05]), box([0.06, 0.4, 0.17, 0.02], grey, [0.42, 0, 0.05]), box([0.6, 0.26, 0.02, 0.02], '43464f', [0, 0, 0.03], { f: 'rubber' })], [-14, 0, 0], [0, 0.76, -0.09])];
  const coil = [...range(4, (i) => ring([0.27 - i * 0.004, 0.03], i % 2 ? '3b3e46' : '4a4d57', [0, 0.035 + i * 0.05, 0], { r: FACE, f: 'cloth' })), box([0.13, 0.26, 0.13, 0.03], blue, [0.27, 0.12, 0], { f: 'soft' }), tube([[-0.2, 0.05, 0.2], [-0.1, 0.035, 0.4], [0.08, 0.035, 0.46]], [0.03, 0.03], '4a4d57', { f: 'cloth' }), box([0.16, 0.06, 0.08, 0.02], white, [0.17, 0.04, 0.47]), box([0.07, 0.03, 0.05, 0.008], 'cfd3db', [0.28, 0.04, 0.475], { f: 'metal' })];
  return { parts: [...pose(headset, [0, 16, 0], [-0.95, 0.05, -0.1]), ...pose(base, [0, -10, 0], [1.05, 0, -0.35]), ...pose(clip, [0, -12, 0], [1.32, 0, 0.62]), ...pose(coil, [0, 0, 0], [0.42, 0, 0.86])], view: [-0.2, 0.3] };
}

/* ---------- Games. Each stands before its case; every place, tool and machine is ours. ---------- */
const RAD = PI / 180;
const matte = { f: 'matte' }, metal = { f: 'metal' }, gloss = { f: 'gloss' }, glow = { f: 'glow' };
const ps5 = (scene) => game({ shell: '2b5fb8', disc: true, scene });
const ps4 = (scene) => game({ shell: '1d4fd0', disc: true, scene });
const xone = (scene) => game({ shell: '3f9f35', disc: true, scene });
const xsx = (scene) => game({ shell: '2a8a45', disc: true, scene });
const nsw = (scene) => game({ shell: 'd8242c', card: 'e23a3f', scene });
const nsw2 = (scene) => game({ shell: 'f0202b', card: 'ff4a50', scene });
const ground = (c, w = 0.68, d = 0.38, h = 0.08) => blob([w, h, d, 3], c, [0, h, 0.12], matte);
const rock = (x, y, z, r, c = '6d6a66', i = 1) => blob([r, r * 0.75, r * 0.85, 3.4], c, [x, y, z], { r: [i * 23, i * 41, i * 9], f: 'matte' });
const tuft = (x, y, z, c = '4f9a3e', k = 1) => [-1, 0, 1].map((i) => tube([[0, 0, 0], [i * 0.018 * k, 0.05 * k, 0], [i * 0.05 * k, 0.09 * k, 0.01]], [0.013 * k, 0.003], c, { at: [x, y, z], ...matte }));
const pine = (x, y, z, h, c = '2f6b45', snow) => [
  cyl([h * 0.045, h * 0.06, h * 0.3, 0.004], '5b4030', [x, y + h * 0.14, z], matte),
  ...many(4, (i) => { const r = h * (0.27 - i * 0.055), a = y + h * (0.2 + i * 0.19); return [turn([[0, 0], [r, 0, 0.01], [r * 0.25, h * 0.24, 0.01], [0, h * 0.29]], c, [x, a, z], matte), ...(snow ? [turn([[0, h * 0.1], [r * 0.72, h * 0.075, 0.008], [r * 0.28, h * 0.235, 0.01], [0, h * 0.305]], 'f3f7fa', [x, a + 0.006, z], matte)] : [])]; }),
];
const crystal = (x, y, z, r, h, c, tilt = [0, 0, 0], f = 'glow') => turn([[0, 0], [r * 0.8, 0], [r, h * 0.68], [0, h]], c, [x, y, z], { r: tilt, f });
const flame = (x, y, z, k = 1) => [turn([[0, 0], [0.045 * k, 0.02 * k, 0.02 * k], [0.032 * k, 0.08 * k, 0.02 * k], [0, 0.17 * k]], 'ff8a2e', [x, y, z], glow), turn([[0, 0], [0.026 * k, 0.02 * k, 0.01 * k], [0, 0.11 * k]], 'ffe27a', [x + 0.006, y + 0.005, z + 0.024 * k], glow)];
/** A round tower with a pointed roof and lit windows. */
const spire = (x, y, z, r, h, wall, roof, light = 'ffc65c') => [cyl([r * 0.94, r, h, 0.006], wall, [x, y + h / 2, z], matte), cyl([r * 1.16, r * 0.98, r * 0.4, 0.006], wall, [x, y + h, z], matte), turn([[0, 0], [r * 1.26, 0, 0.006], [r * 0.45, r * 1.7, 0.02], [0, r * 3.4]], roof, [x, y + h + r * 0.18, z], matte), ...[0.45, 0.78].map((t) => cut(rounded([[-r * 0.17, 0], [r * 0.17, 0], [r * 0.17, r * 0.5], [0, r * 0.75], [-r * 0.17, r * 0.5]]), 0.02, light, [x, y + h * t, z + r * (0.99 - t * 0.05)], { e: 0.004, ...glow }))];

// A base at war on a made world: the land itself curves up behind into a ring.
const ringWar = () => {
  const tank = (c, trim) => [
    ...[-1, 1].map((s) => side(rounded([[-0.2, 0.0, 0.03], [0.2, 0.0, 0.03], [0.24, 0.07, 0.03], [0.12, 0.12, 0.02], [-0.18, 0.12, 0.03], [-0.24, 0.06, 0.02]]), 0.08, '23262b', [s * 0.13, 0, 0], { e: 0.012, f: 'rubber' })), ...[-0.13, 0, 0.13].map((z) => cyl([0.036, 0.036, 0.094, 0.006], '6d737d', [0.13, 0.055, z], { r: [0, 0, 90], m: 1, f: 'metal' })),
    side([[-0.2, 0.09], [0.19, 0.09], [0.26, 0.13], [0.1, 0.18], [-0.18, 0.19]], 0.24, c, [0, 0, 0], { e: 0.02 }), cut(rounded([[-0.1, -0.12, 0.02], [0.1, -0.12, 0.02], [0.08, 0.1, 0.02], [-0.08, 0.1, 0.02]]), 0.07, c, [0, 0.215, -0.02], { r: FACE, e: 0.016 }), box([0.17, 0.014, 0.05, 0.004], trim, [0, 0.253, -0.05]),
    ...[-0.025, 0.025].map((x) => cyl([0.013, 0.015, 0.28, 0.003], '3a3f47', [x, 0.22, 0.2], { r: FACE, f: 'metal' })), box([0.04, 0.03, 0.03, 0.008], '6fd7ff', [0.06, 0.262, 0.05], glow),
  ];
  const ship = [hull([[-0.3, 0.07, -0.05, 0.05, 4], [-0.2, 0.12, -0.07, 0.08, 4], [0.05, 0.11, -0.06, 0.09, 4], [0.22, 0.07, -0.04, 0.05, 3.5], [0.33, 0.02, -0.02, 0.01, 3]], '77836b', { f: 'satin' }), blob([0.055, 0.035, 0.09, 2.4], '27506a', [0, 0.066, 0.15], { r: [18, 0, 0], ...gloss }), cut([[0.08, 0.05], [0.34, -0.02], [0.34, -0.1], [0.08, -0.12]], 0.024, '66715c', [0, 0.01, -0.06], { r: [-90, 0, 0], m: 1, e: 0.008 }), cap([0.05, 0.13], '4c5548', [0.33, 0.01, -0.02], { r: FACE, m: 1 }), cyl([0.036, 0.03, 0.02], '7fdcff', [0.33, 0.01, -0.14], { r: FACE, m: 1, ...glow }), box([0.015, 0.12, 0.1, 0.004], '66715c', [0.09, 0.09, -0.25], { m: 1, r: [-14, 0, -10] })];
  return xone([
    ground('7c8a55', 0.68, 0.38, 0.06),
    // The ring: ground on its inside, grey metal outside.
    ring([0.62, 0.03], '8b93a1', [0, 0.7, -0.17], metal), ring([0.594, 0.02], '69a86e', [0, 0.7, -0.165], matte), ...range(9, (i) => { const a = (20 + i * 17.5) * RAD; return box([0.1, 0.026, 0.05, 0.006], i % 3 ? '4f97c8' : 'e9edf2', [0.582 * cos(a), 0.7 + 0.582 * sin(a), -0.162], { r: [0, 0, 110 + i * 17.5], f: 'satin' }); }),
    // The command post: six sides, a tower with a dish, a table of light.
    cut(round(0.18, 6), 0.07, '6b7580', [-0.36, 0.13, -0.02], { r: FACE, e: 0.014 }), cut(round(0.14, 6), 0.12, '8d97a3', [-0.36, 0.22, -0.02], { r: FACE, e: 0.02 }), ...range(6, (i) => { const a = (i * 60 + 30) * RAD; return box([0.08, 0.03, 0.01, 0.004], '7fdcff', [-0.36 + 0.124 * sin(a), 0.23, -0.02 + 0.124 * cos(a)], { r: [0, i * 60 + 30, 0], ...glow }); }), cyl([0.045, 0.075, 0.32, 0.008], '6b7580', [-0.36, 0.43, -0.02]), turn([[0, 0], [0.05, 0.01], [0.12, 0.06], [0.113, 0.064], [0, 0.02]], 'd5dae1', [-0.36, 0.58, -0.02], { r: [40, 0, 24] }), tube([[-0.36, 0.59, -0.02], [-0.39, 0.65, 0.05]], [0.006, 0.006], 'aeb6c1', metal),
    ...pose(tank('7a8568', 'ffc65c'), [0, -62, 0], [-0.29, 0.115, 0.32], 0.85), ...pose(tank('6b4f9c', '66f0ff'), [0, 62, 0], [0.29, 0.115, 0.32], 0.85),
    // The drop ship on its pad, with light under it.
    cut(round(0.19, 8, [0, 0], PI / 8), 0.05, '59626d', [0.36, 0.13, -0.02], { r: FACE, e: 0.01 }), ring([0.15, 0.007], 'ffc65c', [0.36, 0.158, -0.02], { r: FACE, ...glow }), cyl([0.03, 0.05, 0.3, 0.01], '4b525c', [0.36, 0.3, -0.02]), ...pose(ship, [-6, -17, 0], [0.34, 0.52, 0.03], 0.86), rock(-0.6, 0.12, 0.22, 0.07, '6b6a5c', 2), rock(0.62, 0.12, 0.16, 0.06, '6b6a5c', 3),
  ]);
};

// A hunters' camp on the ice: great ribs in the snow, a blade as tall as a person, meat over the fire.
const iceHunt = () => xone([
  blob([0.68, 0.09, 0.38, 2.8], 'e6eef5', [0, 0.09, 0.12], matte), blob([0.3, 0.05, 0.14, 2.6], 'c5dcec', [0.34, 0.15, -0.04], gloss),
  ...[-0.32, -0.17, -0.02, 0.13].flatMap((x, i) => [-1, 1].map((s) => tube([[x, 0.1, s * 0.12], [x + 0.03, 0.42 + i * 0.05, s * 0.15], [x + 0.08, 0.66 + i * 0.06, s * 0.09], [x + 0.1, 0.72 + i * 0.06, s * 0.025]], [0.034, 0.01], i % 2 ? 'd9cfb8' : 'e6dcc6', { at: [-0.18, 0, 0.01], ...matte }))),
  ...[[-0.56, -0.08, 0.11, 0.5, 9], [0.52, -0.1, 0.13, 0.72, -8], [0.36, -0.14, 0.09, 0.5, 6], [0.62, 0.06, 0.07, 0.32, -14]].map(([x, z, r, h, a]) => crystal(x, 0.12, z, r, h, z < -0.09 ? '8fd0f0' : 'b9e6fa', [0, x * 40, a], 'gloss')),
  // The blade, its edge toothed with frost, stuck in the snow.
  ...pose([cut([[-0.07, 0], [0.09, 0], [0.12, 0.22], [0.1, 0.5], [0.15, 0.72], [0.02, 0.86], [-0.08, 0.7], [-0.06, 0.4]], 0.05, 'a3bbd0', [0, 0, 0], { e: 0.02, f: 'satin' }), cut([[0.09, 0.02], [0.13, 0.12], [0.115, 0.2], [0.15, 0.3], [0.118, 0.38], [0.15, 0.5], [0.1, 0.52], [0.09, 0.2]], 0.03, 'c9f1ff', [0.012, 0, 0], { e: 0.01, ...glow }), box([0.018, 0.5, 0.066, 0.004], '5d7a94', [0.012, 0.33, 0], { f: 'metal' }), box([0.26, 0.05, 0.08, 0.02], '6b4a2e', [0.02, 0.0, 0]), box([0.05, 0.3, 0.06, 0.02], 'a33a2e', [0.02, 0.72, 0.012], { r: [0, 0, -6], f: 'cloth' })], [180, 0, -10], [0.34, 0.9, 0.2]), ...pose([cyl([0.02, 0.024, 0.26, 0.006], '4a3324', [0, 0.13, 0]), ...range(4, (i) => ring([0.024, 0.006], 'c9a86a', [0, 0.05 + i * 0.05, 0], { r: FACE })), blob([0.036, 0.036, 0.036], 'c9a86a', [0, 0.28, 0], metal)], [0, 0, -10], [0.35, 0.9, 0.2]),
  // Fire, spit and a joint of meat.
  ...range(7, (i) => rock(-0.24 + 0.13 * cos(i * 0.9), 0.185, 0.32 + 0.1 * sin(i * 0.9), 0.034, '6b7076', i + 1)), ...[20, 80, 140].map((a) => cap([0.018, 0.13], '5b3c28', [-0.24, 0.195, 0.32], { r: [90, a, 0], ...matte })), ...flame(-0.24, 0.2, 0.32, 1), ...flame(-0.2, 0.19, 0.3, 0.75),
  ...[-0.17, 0.17].flatMap((d) => [tube([[-0.24 + d, 0.16, 0.32], [-0.24 + d, 0.46, 0.32]], [0.014, 0.012], '6b4a2e', matte), tube([[-0.28 + d, 0.52, 0.32], [-0.24 + d, 0.455, 0.32], [-0.2 + d, 0.52, 0.32]], [0.01, 0.01], '6b4a2e', matte)]), cap([0.012, 0.42], 'e8dfcb', [-0.24, 0.475, 0.32], { r: [0, 0, 90], ...matte }), blob([0.11, 0.075, 0.075, 2.3], 'a4532c', [-0.24, 0.475, 0.32], { f: 'gloss' }), ...[-0.045, 0.02].map((x) => ring([0.074, 0.006], '74351a', [-0.24 + x, 0.475, 0.32], { r: [0, 90, 0] })),
  ...pine(-0.58, 0.12, 0.16, 0.42, '3a6f63', 1), ...[[0.12, 0.38], [0.5, 0.36]].map(([x, z]) => blob([0.11, 0.04, 0.07], 'f7fbff', [x, 0.16, z], matte)),
]);

// Lost valley: a stepped temple with a doorway of light, ferns, a hunter's bow, a horned skull.
const lostValley = () => nsw([
  ground('4c5a34', 0.68, 0.38, 0.065),
  ...range(4, (i) => box([0.86 - i * 0.16, 0.11, 0.34 - i * 0.05, 0.014], i % 2 ? '8c8a70' : '9b987c', [0.04, 0.16 + i * 0.105, -0.04], matte)), ...range(6, (i) => box([0.2, 0.03, 0.06, 0.006], 'aaa78a', [0.04, 0.13 + i * 0.05, 0.22 - i * 0.032], matte)),
  ...[-1, 1].map((s) => box([0.08, 0.3, 0.1, 0.012], '7d7a62', [0.04 + s * 0.13, 0.68, -0.05], matte)), box([0.42, 0.09, 0.14, 0.014], '9b987c', [0.04, 0.87, -0.05], matte), box([0.18, 0.29, 0.03, 0.004], '4be0c0', [0.04, 0.68, -0.05], glow), ...range(3, (i) => ring([0.03 + i * 0.022, 0.006], 'd0fff2', [0.04, 0.69, -0.03], glow)), ...[-1, 1].map((s) => cut([[0, 0], [0.09, 0.02], [0.05, 0.05], [0.08, 0.1], [0, 0.07]], 0.05, '7d7a62', [0.04 + s * 0.21, 0.87, -0.05], { ...(s < 0 ? { r: [0, 180, 0] } : {}), e: 0.01, ...matte })),
  // Tree ferns.
  ...[[-0.52, 0.0, 0.5], [0.58, -0.02, 0.66]].flatMap(([x, z, h]) => [tube([[x, 0.1, z], [x + 0.02, h * 0.6, z], [x, 0.1 + h, z]], [0.034, 0.024], '5f4630', matte), ...range(8, (i) => { const a = i * 45 * RAD; return tube([[0, 0, 0], [0.12 * cos(a), 0.06, 0.12 * sin(a)], [0.23 * cos(a), -0.06, 0.2 * sin(a)]], [0.03, 0.004], i % 2 ? '3f8a3c' : '57a348', { at: [x, 0.1 + h, z], ...matte }); })]), ...[[-0.36, 0.4], [0.18, 0.45], [0.56, 0.32], [-0.6, 0.28]].flatMap(([x, z]) => tuft(x, 0.1, z, '5fae45', 1.5)),
  // The skull of something large: a frill, three horns.
  ...pose([hull([[-0.1, 0.1, -0.02, 0.15, 2.6], [0.0, 0.11, -0.03, 0.14, 2.8], [0.12, 0.08, -0.04, 0.09, 2.6], [0.22, 0.045, -0.05, 0.04, 2.4], [0.27, 0.015, -0.05, 0.0, 2]], 'ddd2b4', matte), cut([[-0.05, 0.02], [-0.18, 0.1], [-0.2, 0.22], [-0.12, 0.3], [0, 0.33], [0.12, 0.3], [0.2, 0.22], [0.18, 0.1], [0.05, 0.02]], 0.05, 'd0c39f', [0, 0, -0.08], { r: [-24, 0, 0], o: 1, e: 0.02, ...matte }), tube([[0.06, 0.12, 0.03], [0.1, 0.22, 0.08], [0.1, 0.29, 0.18]], [0.026, 0.004], 'f4ecd6', { m: 1, ...matte }), tube([[0, 0.05, 0.2], [0, 0.12, 0.24]], [0.02, 0.004], 'f4ecd6', matte), blob([0.026, 0.03, 0.03], '2b261e', [0.082, 0.07, 0.07], { m: 1, ...matte })], [0, -28, 0], [-0.3, 0.14, 0.28]),
  // Bow and arrows leaning on the steps.
  ...pose([tube([[0, 0, 0], [0.1, 0.12, 0], [0.11, 0.25, 0], [0.11, 0.33, 0], [0.1, 0.46, 0], [0, 0.58, 0]], [0.016, 0.016], '8b5a2e'), tube([[0.11, 0.24, 0], [0.11, 0.34, 0]], [0.022, 0.022], '34373d'), tube([[0, 0.005, 0], [0, 0.575, 0]], [0.004, 0.004], 'f4ecd6')], [-14, -20, -8], [0.3, 0.13, 0.36]), ...pose([cyl([0.06, 0.05, 0.28, 0.01], '6b3f26', [0, 0.14, 0]), ...[0.05, 0.22].map((y) => ring([0.058, 0.008], 'c9a04f', [0, y, 0], { r: FACE })), ...range(4, (i) => [tube([[0.025 * cos(i * 1.57), 0.2, 0.025 * sin(i * 1.57)], [0.04 * cos(i * 1.57), 0.38, 0.04 * sin(i * 1.57)]], [0.006, 0.006], 'd8c69a'), blob([0.006, 0.035, 0.018], i % 2 ? 'e2452e' : 'f0b429', [0.04 * cos(i * 1.57), 0.37, 0.04 * sin(i * 1.57)])]).flat()], [-10, 0, 14], [0.52, 0.11, 0.26]),
]);

/** A machine of our own: broad, plain, with a single lens. `k` sets its trim. */
const machine = ({ c, limb, trim, lens = '7dffea', head = 'visor', arms = [-8, -8], kneel }) => {
  const leg = (s) => kneel && s > 0
    ? [box([0.12, 0.13, 0.24, 0.03], limb, [0.1, 0.27, 0.09]), box([0.13, 0.26, 0.14, 0.03], c, [0.1, 0.13, 0.19]), box([0.14, 0.06, 0.24, 0.02], trim, [0.1, 0.03, 0.22]), box([0.09, 0.09, 0.04, 0.02], trim, [0.1, 0.27, 0.225])]
    : kneel ? [box([0.12, 0.2, 0.13, 0.03], limb, [-0.1, 0.2, 0.02], { r: [-14, 0, 0] }), box([0.13, 0.13, 0.28, 0.03], c, [-0.1, 0.07, -0.07]), box([0.14, 0.1, 0.09, 0.02], trim, [-0.1, 0.06, -0.21])]
      : [box([0.11, 0.17, 0.12, 0.025], limb, [s * 0.1, 0.33, 0]), box([0.135, 0.25, 0.15, 0.035], c, [s * 0.11, 0.17, 0.01]), box([0.145, 0.06, 0.24, 0.022], trim, [s * 0.115, 0.03, 0.03]), box([0.08, 0.08, 0.03, 0.015], trim, [s * 0.11, 0.27, 0.085])];
  const y = kneel ? -0.15 : 0;
  return [
    ...leg(-1), ...leg(1), box([0.25, 0.1, 0.15, 0.03], limb, [0, 0.43 + y, 0]), cut([[-0.08, 0.05], [0.08, 0.05], [0.04, -0.06], [-0.04, -0.06]], 0.17, trim, [0, 0.42 + y, 0.01], { e: 0.015 }), box([0.2, 0.09, 0.14, 0.02], limb, [0, 0.52 + y, 0]),
    side([[-0.11, 0.56], [0.09, 0.56], [0.17, 0.66], [0.14, 0.77], [-0.11, 0.79]], 0.34, c, [0, y, 0], { e: 0.03 }), cut(rounded([[-0.08, 0.05, 0.01], [0.08, 0.05, 0.01], [0.05, -0.05, 0.01], [-0.05, -0.05, 0.01]]), 0.04, trim, [0, 0.7 + y, 0.155], { e: 0.01, ...gloss }),
    ...(head === 'visor' ? [box([0.13, 0.12, 0.14, 0.035], c, [0, 0.86 + y, 0.02]), box([0.11, 0.03, 0.02, 0.008], lens, [0, 0.87 + y, 0.092], glow), box([0.03, 0.06, 0.14, 0.01], trim, [0, 0.925 + y, 0.01])]
      : head === 'dome' ? [blob([0.085, 0.09, 0.09, 2.4], c, [0, 0.85 + y, 0.02]), cyl([0.034, 0.034, 0.03, 0.006], lens, [0.012, 0.86 + y, 0.1], { r: FACE, ...glow }), ring([0.038, 0.009], trim, [0.012, 0.86 + y, 0.104], metal), tube([[-0.06, 0.92 + y, 0], [-0.08, 1.06 + y, -0.02]], [0.007, 0.004], trim, metal)]
        : [cut([[-0.07, -0.06], [0.07, -0.06], [0.08, 0.03], [0, 0.11], [-0.08, 0.03]], 0.14, c, [0, 0.86 + y, 0.02], { e: 0.02 }), cut([[-0.055, 0.015], [0, -0.01], [0.055, 0.015], [0.05, -0.02], [0, -0.04], [-0.05, -0.02]], 0.02, lens, [0, 0.87 + y, 0.094], { e: 0.004, ...glow }), tube([[0.05, 0.9 + y, 0.02], [0.12, 1.0 + y, -0.02]], [0.018, 0.004], trim, { m: 1, f: 'metal' })]),
    ...[-1, 1].flatMap((s) => pose([box([0.15, 0.15, 0.18, 0.04], c, [0, 0, 0]), box([0.155, 0.03, 0.184, 0.01], trim, [0, -0.045, 0]), box([0.085, 0.15, 0.09, 0.02], limb, [0, -0.13, 0]), ...pose([box([0.115, 0.2, 0.125, 0.03], c, [0, -0.1, 0]), box([0.075, 0.07, 0.08, 0.02], '3a3f48', [0, -0.225, 0.005])], [-38, 0, 0], [0, -0.18, 0])], [arms[s < 0 ? 0 : 1], 0, s * 8], [s * 0.245, 0.73 + y, 0])),
    box([0.24, 0.2, 0.1, 0.03], limb, [0, 0.69 + y, -0.14]), ...[-1, 1].flatMap((s) => [cyl([0.03, 0.045, 0.1, 0.008], trim, [s * 0.07, 0.6 + y, -0.17], metal), cyl([0.034, 0.034, 0.01, 0.002], lens, [s * 0.07, 0.548 + y, -0.17], glow)]),
  ];
};
/** A long ship of war. */
const cruiser = (c, dark, trim, light) => [
  hull([[-0.62, 0.09, -0.06, 0.09, 5], [-0.5, 0.12, -0.08, 0.1, 5], [-0.1, 0.12, -0.08, 0.09, 5], [0.3, 0.075, -0.05, 0.055, 4.5], [0.62, 0.015, -0.015, 0.012, 4]], c, { f: 'satin' }), side([[-0.45, 0.09], [-0.05, 0.085], [-0.14, 0.15], [-0.2, 0.24], [-0.32, 0.24], [-0.38, 0.15]], 0.1, c, [0, 0, 0], { e: 0.015 }), box([0.104, 0.024, 0.09, 0.006], light, [0, 0.2, -0.215], glow),
  ...[-1, 1].flatMap((s) => [box([0.08, 0.12, 0.5, 0.03], dark, [s * 0.17, -0.01, -0.36]), cyl([0.045, 0.034, 0.06, 0.01], '3a3f48', [s * 0.17, -0.01, -0.63], { r: FACE, f: 'metal' }), cyl([0.036, 0.036, 0.012, 0.003], light, [s * 0.17, -0.01, -0.662], { r: FACE, ...glow }), cut([[0.2, -0.05], [0.42, -0.32], [0.42, -0.42], [0.2, -0.44]], 0.02, trim, [0, -0.01, 0], { r: [90, 0, 0], ...(s < 0 ? { r: [90, 0, 180], at: [0, -0.01, 0] } : {}), e: 0.006 })]).filter((q, i) => i % 4 !== 3), cut([[0.2, -0.05], [0.42, -0.3], [0.42, -0.42], [0.2, -0.5]].map(([x, z]) => [x, -z]), 0.022, trim, [0, -0.01, 0], { r: [-90, 0, 0], m: 1, e: 0.007 }),
  ...[0.02, 0.2].flatMap((z) => [cyl([0.04, 0.045, 0.035, 0.008], dark, [0, 0.098 - z * 0.13, z]), ...[-0.014, 0.014].map((x) => cyl([0.008, 0.008, 0.13, 0.002], '3a3f48', [x, 0.112 - z * 0.13, z + 0.08], { r: [88, 0, 0], f: 'metal' }))]), ...range(6, (i) => box([0.008, 0.014, 0.03, 0.003], light, [0.119 - Math.max(0, i - 3) * 0.008, 0.02, -0.3 + i * 0.08], { m: 1, ...glow })), box([0.03, 0.014, 0.3, 0.004], trim, [0, 0.093, -0.02], { r: [3, 0, 0] }),
];

// First of three: another world, an island in the sky with a crystal gate, a machine with a broad sword.
const skyIsland = () => nsw([
  blob([0.6, 0.06, 0.34, 2.4], 'eaf1fb', [0, 0.06, 0.12], { f: 'soft' }), ...[[-0.5, 0.3, 0.17], [0.48, 0.3, 0.19], [0.02, 0.42, 0.14]].map(([x, z, r]) => blob([r, r * 0.45, r * 0.7], 'f7faff', [x, r * 0.45, z], { f: 'soft' })),
  turn([[0, 0], [0.07, 0.02, 0.02], [0.2, 0.14, 0.03], [0.42, 0.28, 0.04], [0.5, 0.34, 0.03], [0, 0.35]], '7b6a5c', [0, 0.05, 0.08], matte), cyl([0.49, 0.5, 0.05, 0.02], '69ad52', [0, 0.4, 0.08], matte), ...[[-0.3, 0.08, 9], [0.27, 0.07, -7]].map(([x, r, a]) => turn([[0, 0], [r, 0.16, 0.02], [r * 1.3, 0.24, 0.02], [0, 0.26]], '8b7968', [x, 0.13, 0.1], { r: [0, 0, a], ...matte })),
  // The gate: standing crystals round a circle of light.
  ...[[-0.37, 0.09, 0.5, 8], [-0.25, 0.06, 0.34, -5], [0.3, 0.07, 0.38, 5], [0.41, 0.09, 0.56, -8]].map(([x, r, h, a]) => crystal(x, 0.41, -0.06, r, h, x < 0 ? 'b07bff' : '7bc4ff', [0, 0, a])), ring([0.31, 0.024], 'e0b75a', [0.02, 0.78, -0.12], metal), ring([0.25, 0.008], 'ffe9a3', [0.02, 0.78, -0.12], glow), ...range(8, (i) => { const a = i * 45 * RAD; return crystal(0.02 + 0.31 * cos(a), 0.76 + 0.31 * sin(a), -0.1, 0.022, 0.05, 'ff7ad0'); }),
  ...pose(machine({ c: 'f0f2f6', limb: '6a7488', trim: '2f6fe0', lens: 'ffe27a', head: 'crest', arms: [-30, -6] }), [0, 14, 0], [0.0, 0.42, 0.18], 0.66),
  // The sword, point down in the turf.
  ...pose([cut([[0, 0], [0.05, 0.06], [0.044, 0.44], [-0.044, 0.44], [-0.05, 0.06]], 0.024, 'dfe7f2', [0, 0, 0], { e: 0.01, f: 'metal' }), box([0.02, 0.34, 0.03, 0.004], '7bc4ff', [0, 0.25, 0], glow), box([0.17, 0.034, 0.05, 0.012], 'e0b75a', [0, 0.455, 0], metal), cyl([0.014, 0.014, 0.1, 0.004], '3a3f48', [0, 0.51, 0]), blob([0.022, 0.022, 0.022], 'ff5f6d', [0, 0.57, 0], gloss)], [-6, 20, 7], [-0.23, 0.38, 0.3], 0.9),
  ...tuft(0.3, 0.42, 0.3, '4f9a3e'), ...tuft(-0.38, 0.42, 0.22, '4f9a3e'), rock(0.36, 0.44, 0.2, 0.05, 'a99c8c', 2),
]);

/** A patch on the planet: most of it is inside, only a thin cap shows. */
const onGlobe = (lon, lat, up, [w, h, d], c, a, o) => {
  const n = new Vector3(sin(lon * RAD) * cos(lat * RAD), sin(lat * RAD), cos(lon * RAD) * cos(lat * RAD)), e = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), n).multiply(quat([0, 0, a])));
  n.multiplyScalar(0.36 + up - d);
  return blob([w, h, d], c, [n.x, 0.4 + n.y, 0.14 + n.z], { r: [e.x * deg, e.y * deg, e.z * deg], ...o });
};

// Second: a fleet over a blue planet, the flagship leading.
const fleet = () => nsw([
  cyl([0.4, 0.46, 0.05, 0.016], '20242f', [0, 0.025, 0.12]), ring([0.4, 0.008], '5b8bff', [0, 0.052, 0.12], { r: FACE, ...glow }),
  // The planet, its land and clouds a hair above the sea, a belt of stones close round it.
  blob([0.36, 0.36, 0.36], '2f72c4', [0, 0.4, 0.14], { f: 'satin' }),
  ...[[-38, 18, 0.25, 0.2, 20], [-20, -2, 0.18, 0.24, -20], [-52, -12, 0.2, 0.18, 0], [34, 30, 0.24, 0.18, -30], [22, -26, 0.18, 0.24, 15], [48, 6, 0.2, 0.22, 0]].map(([lon, lat, w, h, a]) => onGlobe(lon, lat, 0.008, [w, h, 0.22], '58a863', a, matte)), ...[[-8, 34, 0.24, 0.1, 12], [10, 6, 0.25, 0.09, -10], [-30, -32, 0.24, 0.1, 8], [44, -6, 0.22, 0.08, -14], [-58, 24, 0.22, 0.09, 6]].map(([lon, lat, w, h, a]) => onGlobe(lon, lat, 0.016, [w, h, 0.2], 'f4f9ff', a, { f: 'soft' })),
  ring([0.405, 0.009], 'aab4d2', [0, 0.4, 0.14], { r: [-76, 0, 0], f: 'metal' }), ...range(9, (i) => { const a = (-20 + i * 27.5) * RAD; return rock(0.405 * cos(a), 0.4 - 0.405 * sin(a) * cos(76 * RAD), 0.14 + 0.405 * sin(a) * sin(76 * RAD), 0.026 + (i % 3) * 0.009, 'a3a6b8', i); }),
  tube([[0, 0.74, 0.12], [0.02, 0.94, 0.1]], [0.02, 0.014], '7f8bb0', metal), ...pose(cruiser('e8ebf2', '3f4c6e', 'd8432f', '7fdcff'), [-8, 62, 4], [0.02, 0.97, 0.1], 0.98),
  tube([[-0.24, 0.6, 0.26], [-0.44, 0.7, 0.32]], [0.012, 0.009], '7f8bb0', metal), ...pose(cruiser('7f9a72', '3b4a3c', 'e0b75a', 'ffd77a'), [-6, 62, 0], [-0.46, 0.71, 0.32], 0.42), tube([[0.25, 0.58, 0.3], [0.46, 0.65, 0.36]], [0.012, 0.009], '7f8bb0', metal), ...pose(cruiser('b9a3e0', '4b3a70', 'f0f2f6', 'ff9ad8'), [-6, 62, 0], [0.48, 0.66, 0.36], 0.42),
]);

// Third: a launch deck at night, a machine down on one knee waiting for its rails to light.
const launchDeck = () => ps5([
  box([1.36, 0.08, 0.74, 0.02], '39414f', [0, 0.04, 0.12]), ...[-0.2, 0.2].map((x) => box([0.07, 0.03, 0.72, 0.008], '8d97a8', [x, 0.09, 0.13], metal)), ...many(6, (i) => [-0.29, 0.29].map((x) => box([0.026, 0.016, 0.05, 0.005], '6bf0ff', [x, 0.083, -0.14 + i * 0.12], glow))), ...range(8, (i) => box([0.06, 0.012, 0.03, 0.003], i % 2 ? 'f0b429' : '1d2129', [-0.21 + i * 0.06, 0.081, 0.475])),
  // The gantry: two towers, a bridge, arms that hold it.
  ...[-1, 1].flatMap((s) => [box([0.12, 1.0, 0.14, 0.014], '566176', [s * 0.52, 0.58, -0.08]), ...range(5, (i) => box([0.13, 0.02, 0.15, 0.004], 'f0b429', [s * 0.52, 0.2 + i * 0.2, -0.08])), box([0.05, 0.86, 0.012, 0.004], '2b313d', [s * 0.52, 0.58, -0.006]), tube([[s * 0.47, 0.62, -0.02], [s * 0.36, 0.6, 0.02], [s * 0.27, 0.56, 0.05]], [0.026, 0.02], '9aa4b5', metal), box([0.07, 0.1, 0.09, 0.02], 'f0b429', [s * 0.265, 0.55, 0.05]), blob([0.03, 0.03, 0.03], 'ff5145', [s * 0.52, 1.11, -0.08], glow)]), box([1.16, 0.12, 0.16, 0.014], '566176', [0, 1.02, -0.08]), ...range(7, (i) => box([0.09, 0.03, 0.014, 0.004], i % 3 ? 'fff3c4' : '6bf0ff', [-0.36 + i * 0.12, 1.02, 0.004], glow)), ...range(5, (i) => tube([[-0.44 + i * 0.22, 0.96, -0.08], [-0.33 + i * 0.22, 0.86, -0.08], [-0.22 + i * 0.22, 0.96, -0.08]], [0.01, 0.01], '9aa4b5', metal)).slice(0, 4),
  ...pose(machine({ c: 'c8432e', limb: '3f4656', trim: 'f2ead8', lens: '8dff9a', head: 'dome', arms: [-24, -36], kneel: 1 }), [0, -12, 0], [0, 0.1, 0.14], 0.98),
  // A long rifle on the deck, crates, a cart.
  ...pose([box([0.06, 0.07, 0.3, 0.014], '59637a', [0, 0.035, 0]), cyl([0.018, 0.02, 0.3, 0.004], '2b313d', [0, 0.045, 0.28], { r: FACE, f: 'metal' }), box([0.03, 0.05, 0.12, 0.01], 'f0b429', [0, 0.09, -0.02]), box([0.04, 0.06, 0.12, 0.01], '2b313d', [0, 0.02, -0.18])], [0, 70, 0], [0.36, 0.083, 0.33], 0.72), box([0.15, 0.13, 0.13, 0.012], '6f7d58', [-0.53, 0.145, 0.33], { r: [0, 14, 0] }), box([0.1, 0.09, 0.09, 0.01], 'b9803c', [-0.51, 0.255, 0.33], { r: [0, -10, 0] }),
]);

// A tiny square world: tiles, block trees, a stone tablet, a well of light.
const tileWorld = () => {
  const s = 0.13, at = (i, k, y = 0) => [(i - 4) * s, y, (k - 2) * s + 0.12];
  const high = [[2, 2, 2, 1, 1, 1, 2, 3, 3], [2, 1, 1, 1, 0, 1, 1, 2, 3], [1, 1, 1, 0, 0, 1, 1, 1, 2], [1, 1, 1, 1, 0, 1, 1, 1, 1], [1, 1, 1, 1, 0, 1, 1, 1, 1]];
  const top = (i, k) => 0.05 + high[k][i] * 0.08;
  const block = (i, k, parts) => pose(parts, [0, 0, 0], at(i, k, top(i, k)));
  const tree = [box([0.05, 0.1, 0.05, 0.004], '8a5a38', [0, 0.05, 0], matte), box([0.19, 0.1, 0.19, 0.008], '2f9a56', [0, 0.14, 0], matte), box([0.14, 0.09, 0.14, 0.008], '4cbf6a', [0, 0.23, 0], matte), box([0.07, 0.06, 0.07, 0.006], '7be08a', [0, 0.3, 0], matte)];
  return nsw([
    ...many(5, (k) => range(9, (i) => { const h = top(i, k), water = !high[k][i]; return box([s - 0.004, h, s - 0.004, 0.006], water ? '3aa0e8' : high[k][i] > 1 ? '8c86a8' : '8a6547', at(i, k, h / 2), water ? gloss : matte); })), ...many(5, (k) => range(9, (i) => (high[k][i] ? box([s, 0.024, s, 0.006], high[k][i] > 2 ? 'f1f3fa' : high[k][i] > 1 ? 'b3aecb' : (i + k) % 2 ? '8ad152' : '7cc447', at(i, k, top(i, k) + 0.004), matte) : null))).filter(Boolean),
    ...block(0, 2, tree), ...block(1, 0, tree), ...block(6, 1, tree), ...block(8, 3, tree),
    // The bridge, the tablet with its three marks, a chest, a sword on a plinth.
    box([0.16, 0.026, 0.12, 0.004], 'c98f54', at(4, 3, 0.145), matte), ...range(3, (i) => box([0.01, 0.03, 0.124, 0.002], '8a5a38', [(i - 1) * 0.05, 0.146, 0.25], matte)),
    ...block(4, 0, [box([0.34, 0.5, 0.09, 0.012], '5d5880', [0, 0.27, 0], matte), box([0.4, 0.06, 0.13, 0.01], '7b75a3', [0, 0.05, 0], matte), box([0.4, 0.06, 0.13, 0.01], '7b75a3', [0, 0.54, 0], matte), ...[0, 1, 2].map((i) => box([0.07, 0.07, 0.02, 0.004], ['ff6f8f', '6fe0ff', 'ffe06f'][i], [0, 0.43 - i * 0.11, 0.05], glow)), box([0.02, 0.36, 0.02, 0.004], '3f3a60', [0.11, 0.31, 0.042], { m: 1, ...matte })]),
    ...block(2, 3, [box([0.12, 0.06, 0.09, 0.008], 'b5682f', [0, 0.045, 0]), box([0.124, 0.04, 0.094, 0.008], 'd9843f', [0, 0.095, 0]), box([0.024, 0.04, 0.012, 0.003], 'ffe06f', [0, 0.075, 0.05], metal), box([0.014, 0.1, 0.1, 0.003], 'ffd057', [0.045, 0.066, 0], { m: 1, f: 'metal' })]),
    ...block(6, 3, [box([0.12, 0.05, 0.12, 0.006], 'cfc9e4', [0, 0.035, 0], matte), box([0.03, 0.22, 0.022, 0.002], 'f3f7ff', [0, 0.17, 0], metal), box([0.11, 0.026, 0.026, 0.003], 'ffd057', [0, 0.29, 0], metal), box([0.024, 0.07, 0.022, 0.002], '3f6fd8', [0, 0.335, 0])]), ...block(7, 0, [crystal(0, 0, 0, 0.05, 0.22, '7be0ff'), crystal(0.05, 0, 0.03, 0.03, 0.13, 'b0f0ff')]), ...[[3, 4], [5, 2], [1, 4]].flatMap(([i, k]) => block(i, k, [box([0.02, 0.05, 0.02, 0.002], '3f9a48', [0, 0.03, 0], matte), box([0.05, 0.03, 0.05, 0.004], i === 5 ? 'ffe06f' : 'ff8fb0', [0, 0.065, 0], matte)])),
  ].flat());
};

// A model builder's bench: frames of unbuilt parts, cutters, one squat machine half done.
const kitBench = () => {
  const frame = (c, bits) => [...[[-0.26, 0], [0.26, 0]].map(([x]) => box([0.022, 0.62, 0.022, 0.006], c, [x, 0.31, 0])), ...[0.011, 0.31, 0.61].map((y) => box([0.54, 0.022, 0.022, 0.006], c, [0, y, 0])), ...bits.flatMap(([x, y, w, h, q]) => [box([w, h, 0.045, 0.012], c, [x, y, 0]), box([w * 0.5, h * 0.5, 0.054, 0.006], c, [x, y, 0]), q ? box([0.01, Math.abs((y > 0.31 ? 0.61 : 0.011) - y), 0.012, 0.003], c, [x, (y + (y > 0.31 ? 0.61 : 0.011)) / 2, 0]) : box([0.26 - Math.abs(x), 0.01, 0.012, 0.003], c, [(x + Math.sign(x) * 0.26) / 2, y, 0])])];
  return nsw([
    box([1.36, 0.05, 0.76, 0.014], 'a87447', [0, 0.025, 0.12], matte), box([0.98, 0.016, 0.62, 0.006], '2f7a5c', [0, 0.058, 0.14], { f: 'rubber' }), ...range(7, (i) => box([0.003, 0.004, 0.6, 0.001], '7fc4a4', [-0.42 + i * 0.14, 0.068, 0.14])), ...range(4, (i) => box([0.96, 0.004, 0.003, 0.001], '7fc4a4', [0, 0.068, -0.07 + i * 0.14])),
    ...pose(frame('3f7de0', [[-0.16, 0.46, 0.12, 0.16], [0.15, 0.47, 0.14, 0.1], [-0.15, 0.16, 0.13, 0.12], [0.13, 0.15, 0.1, 0.18], [0, 0.46, 0.07, 0.07, 1]]), [-14, 12, 0], [-0.37, 0.06, -0.06]), ...pose(frame('f2f3f6', [[-0.15, 0.46, 0.14, 0.14], [0.14, 0.45, 0.1, 0.18], [-0.13, 0.15, 0.1, 0.17], [0.15, 0.16, 0.13, 0.1], [0, 0.14, 0.08, 0.06, 1]]), [-14, -14, 0], [0.39, 0.06, -0.08]),
    // Squat, large-headed, one arm still to come.
    cyl([0.17, 0.19, 0.05, 0.012], '2b2f38', [0.0, 0.09, 0.2]), ...pose([
      ...[-1, 1].flatMap((s) => [box([0.12, 0.05, 0.19, 0.02], 'f0b429', [s * 0.075, 0.025, 0.02]), box([0.11, 0.12, 0.13, 0.03], 'f2f3f6', [s * 0.075, 0.1, 0])]), box([0.2, 0.07, 0.13, 0.02], '6a7488', [0, 0.18, 0]), box([0.27, 0.16, 0.18, 0.04], '3f7de0', [0, 0.28, 0]), ...[-1, 1].map((s) => box([0.07, 0.05, 0.02, 0.008], 'f0b429', [s * 0.07, 0.31, 0.092])), blob([0.17, 0.14, 0.155, 3], 'f2f3f6', [0, 0.49, 0.01]), box([0.25, 0.055, 0.05, 0.02], '1b2230', [0, 0.475, 0.146], gloss), box([0.05, 0.035, 0.03, 0.01], '8dff9a', [0.05, 0.475, 0.166], glow), box([0.05, 0.1, 0.26, 0.018], '3f7de0', [0, 0.61, -0.01]), box([0.05, 0.12, 0.12, 0.02], '6a7488', [0.175, 0.49, 0], { m: 1 }),
      box([0.12, 0.12, 0.14, 0.03], 'f2f3f6', [0.205, 0.31, 0]), box([0.09, 0.14, 0.1, 0.02], '3f7de0', [0.215, 0.19, 0.03]), box([0.06, 0.05, 0.07, 0.015], '6a7488', [0.215, 0.11, 0.035]), cyl([0.03, 0.03, 0.07, 0.006], '6a7488', [-0.16, 0.31, 0], { r: [0, 0, 90] }), blob([0.032, 0.032, 0.032], '6a7488', [-0.2, 0.31, 0]),
    ], [0, -16, 0], [0.0, 0.115, 0.2]),
    // The missing arm, a shield, a blade of light, cutters.
    ...pose([box([0.12, 0.12, 0.14, 0.03], 'f2f3f6', [0, 0.06, 0]), box([0.09, 0.1, 0.15, 0.02], '3f7de0', [0, 0.05, 0.14])], [0, 40, 0], [-0.3, 0.066, 0.3]), ...pose([cut(rounded([[-0.09, 0.13, 0.02], [0.09, 0.13, 0.02], [0.09, -0.04, 0.02], [0, -0.16, 0.02], [-0.09, -0.04, 0.02]]), 0.03, 'd8432f', [0, 0, 0], { e: 0.01 }), box([0.03, 0.2, 0.036, 0.006], 'f0b429', [0, 0.01, 0])], [-82, 0, 30], [0.42, 0.095, 0.2]), cap([0.014, 0.3], 'ff9ad8', [0.22, 0.082, 0.42], { r: [0, 0, 90], ...glow }), cap([0.018, 0.08], 'eceef2', [0.42, 0.084, 0.42], { r: [0, 0, 90] }),
    ...pose([-1, 1].flatMap((s) => [tube([[s * 0.012, 0.014, 0], [s * 0.05, 0.014, 0.1], [s * 0.035, 0.014, 0.22]], [0.018, 0.016], 'e8453c', gloss), cut([[0, 0], [s * 0.03, 0.01], [s * 0.012, 0.09], [0, 0.1]], 0.02, 'c9ced8', [0, 0.014, 0], { r: [-90, 0, 0], e: 0.004, f: 'metal' })]).concat([cyl([0.018, 0.018, 0.034, 0.004], '8d95a3', [0, 0.016, 0], metal)]), [0, 66, 0], [-0.5, 0.055, 0.42]), cyl([0.045, 0.045, 0.09, 0.01], 'dfe6ee', [0.58, 0.095, 0.34], { f: 'gloss' }), cyl([0.03, 0.03, 0.03, 0.006], '1b2230', [0.58, 0.155, 0.34]),
  ]);
};

// Daybreak over an old quarter: a round-shouldered car, a corner café under its awning, lamps still lit.
const daybreak = () => {
  const car = (c, roof) => [
    hull([[-0.38, 0.1, 0.07, 0.17, 3], [-0.32, 0.15, 0.05, 0.22, 3.4], [-0.05, 0.16, 0.04, 0.23, 4], [0.22, 0.125, 0.05, 0.22, 3.2], [0.36, 0.09, 0.07, 0.19, 3]], c, gloss), hull([[-0.24, 0.08, 0.2, 0.24, 3], [-0.18, 0.12, 0.2, 0.34, 3.4], [-0.02, 0.125, 0.2, 0.355, 3.6], [0.08, 0.11, 0.2, 0.31, 3.2], [0.12, 0.09, 0.2, 0.24, 3]], '1d2c3a', gloss), hull([[-0.2, 0.1, 0.3, 0.345, 3], [-0.1, 0.122, 0.31, 0.364, 3.4], [0.03, 0.116, 0.305, 0.356, 3.2], [0.07, 0.1, 0.3, 0.325, 3]], roof, gloss), ...[-0.075, 0.11].map((z) => box([0.254, 0.13, 0.018, 0.004], roof, [0, 0.27 - (z > 0 ? 0.02 : 0), z - (z > 0 ? 0.03 : 0)], z > 0 ? { r: [-22, 0, 0] } : {})),
    ...[0.24, -0.23].flatMap((z) => [cyl([0.072, 0.072, 0.05, 0.016], '1a1b1f', [0.15, 0.072, z], { r: [0, 0, 90], m: 1, f: 'rubber' }), cyl([0.042, 0.046, 0.058, 0.006], 'dfe3ea', [0.15, 0.072, z], { r: [0, 0, 90], m: 1, f: 'metal' }), blob([0.05, 0.07, 0.11, 2.6], c, [0.145, 0.125, z], { m: 1, ...gloss })]),
    cut(rounded([[-0.045, 0, 0.02], [0.045, 0, 0.02], [0.05, 0.12, 0.03], [-0.05, 0.12, 0.03]]), 0.03, 'dfe3ea', [0, 0.075, 0.365], { e: 0.008, f: 'metal' }), ...range(4, (i) => box([0.006, 0.1, 0.012, 0.002], '3a3f48', [-0.024 + i * 0.016, 0.135, 0.381])), cyl([0.034, 0.03, 0.04, 0.01], 'dfe3ea', [0.095, 0.165, 0.345], { r: FACE, m: 1, f: 'metal' }), cyl([0.027, 0.027, 0.01, 0.003], 'fff1b8', [0.095, 0.165, 0.367], { r: FACE, m: 1, ...glow }), box([0.24, 0.026, 0.06, 0.01], 'dfe3ea', [0, 0.085, 0.366], metal), box([0.26, 0.026, 0.05, 0.01], 'dfe3ea', [0, 0.09, -0.376], metal), blob([0.018, 0.02, 0.012], 'ff4438', [0.09, 0.15, -0.374], { m: 1, ...glow }),
  ];
  return ps5([
    box([1.36, 0.05, 0.76, 0.014], '5b5a66', [0, 0.025, 0.12], matte), box([1.36, 0.035, 0.3, 0.01], 'b3a89c', [0, 0.065, -0.1], matte), ...many(3, (k) => range(9, (i) => box([0.12, 0.01, 0.09, 0.006], (i + k) % 3 ? '6d6c7a' : '787786', [-0.58 + i * 0.145 + (k % 2) * 0.03, 0.05, 0.14 + k * 0.13], matte))),
    // The sun coming up between the roofs.
    cyl([0.2, 0.2, 0.02, 0.004], 'ffd27a', [0.16, 0.94, -0.2], { r: FACE, ...glow }),
    // Corner building, with floors, a mansard and the café below.
    box([0.56, 0.78, 0.22, 0.012], 'e6d3b4', [-0.32, 0.47, -0.1], matte), side([[-0.13, 0], [0.13, 0], [0.07, 0.2], [-0.07, 0.2]], 0.6, '4d5a78', [-0.32, 0.86, -0.1], { e: 0.01, ...matte }), ...[0.47, 0.86].map((y) => box([0.6, 0.03, 0.26, 0.008], 'f7ecd6', [-0.32, y, -0.1], matte)), ...many(3, (i) => [box([0.1, 0.18, 0.016, 0.006], 'f7ecd6', [-0.5 + i * 0.18, 0.66, 0.012], matte), box([0.075, 0.15, 0.02, 0.004], i === 1 ? 'ffe2a0' : '5f8fae', [-0.5 + i * 0.18, 0.66, 0.014], i === 1 ? glow : gloss), box([0.11, 0.012, 0.05, 0.003], '2b2f38', [-0.5 + i * 0.18, 0.585, 0.03])]), ...[-0.42, -0.22].map((x) => box([0.09, 0.11, 0.04, 0.008], 'ffe2a0', [x, 0.95, 0.0], { r: [-14, 0, 0], ...glow })),
    box([0.5, 0.26, 0.02, 0.006], '7a3b2e', [-0.32, 0.24, 0.012]), box([0.2, 0.18, 0.024, 0.004], 'ffe2a0', [-0.43, 0.26, 0.014], glow), box([0.1, 0.23, 0.026, 0.004], '3f8f86', [-0.16, 0.225, 0.014]), ...range(7, (i) => box([0.078, 0.016, 0.17, 0.004], i % 2 ? 'fbf4e4' : '2f9a8c', [-0.55 + i * 0.077, 0.4, 0.085], { r: [26, 0, 0], ...matte })), cyl([0.055, 0.055, 0.012, 0.004], 'fbf4e4', [-0.56, 0.2, 0.12]), cyl([0.008, 0.008, 0.12, 0.002], '2b2f38', [-0.56, 0.14, 0.12]), cyl([0.016, 0.013, 0.024, 0.004], 'ffffff', [-0.56, 0.217, 0.12]),
    // A clock tower across the way.
    box([0.24, 0.86, 0.2, 0.01], 'c79a7a', [0.5, 0.51, -0.1], matte), box([0.28, 0.03, 0.24, 0.008], 'f0dcc0', [0.5, 0.74, -0.1], matte), cyl([0.08, 0.08, 0.02, 0.006], 'fff7e2', [0.5, 0.85, 0.006], { r: FACE, ...glow }), ring([0.082, 0.01], '8a6a3c', [0.5, 0.85, 0.012], metal), box([0.01, 0.06, 0.008, 0.002], '2b2f38', [0.5, 0.875, 0.022]), box([0.045, 0.01, 0.008, 0.002], '2b2f38', [0.518, 0.85, 0.022]), cut([[-0.14, 0], [0.14, 0], [0, 0.26]], 0.22, '4d5a78', [0.5, 0.94, -0.1], { e: 0.01, ...matte }), ...[0.3, 0.52].map((y) => box([0.09, 0.13, 0.02, 0.004], '5f8fae', [0.5, y, 0.004], gloss)),
    ...[0.12].flatMap((x) => [cyl([0.014, 0.022, 0.5, 0.004], '2b3038', [x, 0.33, 0.03]), cyl([0.04, 0.026, 0.09, 0.006], 'ffe9ad', [x, 0.62, 0.03], glow), turn([[0, 0], [0.05, 0, 0.004], [0, 0.05]], '2b3038', [x, 0.665, 0.03])]),
    ...pose(car('35507e', 'f3ead6'), [0, -62, 0], [0.16, 0.055, 0.31]),
  ]);
};

// The count's keep under a red moon: spires on a crag, a coiled whip, candles, bats on the wind.
const nightKeep = () => {
  const bat = (x, y, z, k, a) => pose([blob([0.022, 0.03, 0.02], '4a3a68', [0, 0, 0]), cut([[0.01, 0.02], [0.07, 0.055], [0.15, 0.03], [0.12, 0.0], [0.09, 0.01], [0.06, -0.025], [0.035, -0.005], [0.01, -0.02]], 0.012, '5d4a80', [0, 0, 0], { m: 1, e: 0.004 }), cut([[0, 0], [0.012, 0], [0.012, 0.022]], 0.01, '4a3a68', [0.003, 0.024, 0], { m: 1, e: 0.002 })], [0, 0, a], [x, y, z], k);
  const candle = (x, y, z, h) => [cyl([0.022, 0.025, h, 0.005], 'f1e8d8', [x, y + h / 2, z]), ...flame(x, y + h, z, 0.42)];
  return ps4([
    ground('3b3552', 0.68, 0.38, 0.06), cyl([0.33, 0.33, 0.03, 0.008], 'e8574a', [0.1, 0.98, -0.2], { r: FACE, ...glow }), ...[[0.0, 1.06, 0.05], [0.22, 0.9, 0.07], [0.24, 1.12, 0.035]].map(([x, y, r]) => cyl([r, r, 0.008, 0.002], 'c93f3a', [x, y, -0.182], { r: FACE, ...glow })),
    // The crag and the way up.
    turn([[0, 0], [0.42, 0, 0.03], [0.34, 0.16, 0.05], [0.26, 0.34, 0.04], [0, 0.36]], '57506e', [0, 0.08, -0.02], matte), ...[[-0.3, 0.2, 0.12, 2], [0.32, 0.18, 0.13, 3], [0.2, 0.3, 0.09, 1], [-0.2, 0.33, 0.08, 4]].map(([x, y, r, i]) => rock(x, y, 0.04, r, '625b7b', i)), ...range(8, (i) => { const y = 0.12 + i * 0.043, x = 0.01 + 0.07 * sin(i * 0.8), e = y < 0.24 ? 0.42 - (y - 0.08) * 0.5 : 0.34 - (y - 0.24) * 0.45; return box([0.17, 0.05, 0.13, 0.006], i % 2 ? '9a93b4' : '8d86a6', [x, y, e - 0.045], { r: [0, 14 * sin(i * 0.8), 0], ...matte }); }), box([0.15, 0.03, 0.2, 0.006], '8d86a6', [0, 0.438, 0.14], matte),
    box([0.34, 0.26, 0.18, 0.01], '8b84a8', [0, 0.54, -0.03], matte), ...range(5, (i) => box([0.045, 0.045, 0.19, 0.005], '8b84a8', [-0.14 + i * 0.07, 0.69, -0.03], matte)), cut([[-0.06, 0], [0.06, 0], [0.06, 0.1], [0, 0.17], [-0.06, 0.1]], 0.03, '2b2440', [0, 0.42, 0.056], { e: 0.006 }), ...[-0.028, 0, 0.028].map((x) => box([0.006, 0.13, 0.008, 0.002], 'c9a04f', [x, 0.485, 0.076], metal)), cyl([0.035, 0.035, 0.02, 0.004], 'ff9c4a', [0, 0.63, 0.062], { r: FACE, ...glow }),
    ...spire(-0.21, 0.36, -0.02, 0.075, 0.42, '9a93b6', '3a4a86'), ...spire(0.21, 0.34, -0.02, 0.07, 0.34, '9a93b6', '3a4a86'), ...spire(0.02, 0.62, -0.09, 0.085, 0.3, '9a93b6', '3a4a86'),
    // Each bat on a wire from a roof.
    ...[[[-0.21, 0.92, -0.02], [-0.32, 0.99, 0], [-0.42, 0.98, -0.004]], [[-0.21, 1.03, -0.02], [-0.24, 1.12, -0.05], [-0.24, 1.2, -0.062]], [[0.21, 0.82, -0.02], [0.34, 0.83, 0.03], [0.46, 0.76, 0.056]]].map((p) => tube(p, [0.005, 0.004], '8d86a6', metal)), ...bat(-0.42, 0.98, 0.0, 1.2, 14), ...bat(-0.24, 1.2, -0.06, 0.9, -8), ...bat(0.46, 0.76, 0.06, 1.1, -14),
    // On the ground: the whip, a cross-shaped blade, a candlestick, a broken fence and a headstone.
    ...range(3, (i) => ring([0.12 - i * 0.026, 0.015 - i * 0.002], '9b5f34', [-0.4, 0.135 + i * 0.012, 0.36], { r: [90, 0, 0] })), tube([[-0.4, 0.135, 0.48], [-0.28, 0.14, 0.47], [-0.2, 0.16, 0.42]], [0.016, 0.024], '6b3c20'), ring([0.022, 0.007], 'e0b75a', [-0.27, 0.142, 0.466], { r: [0, 80, 0], f: 'metal' }), tube([[-0.36, 0.15, 0.33], [-0.4, 0.17, 0.36], [-0.44, 0.16, 0.38]], [0.01, 0.004], '9b5f34'),
    tube([[0.42, 0.12, 0.36], [0.42, 0.34, 0.36]], [0.016, 0.014], 'd9ac4f', metal), cyl([0.05, 0.07, 0.03, 0.008], 'd9ac4f', [0.42, 0.13, 0.36], metal), tube([[0.31, 0.36, 0.36], [0.34, 0.29, 0.36], [0.42, 0.27, 0.36], [0.5, 0.29, 0.36], [0.53, 0.36, 0.36]], [0.012, 0.012], 'd9ac4f', metal), ...candle(0.42, 0.34, 0.36, 0.1), ...candle(0.31, 0.36, 0.36, 0.07), ...candle(0.53, 0.36, 0.36, 0.07),
    cut(rounded([[-0.07, 0], [0.07, 0], [0.07, 0.2, 0.06], [-0.07, 0.2, 0.06]]), 0.045, '7f789a', [-0.56, 0.1, 0.16], { r: [0, 18, 6], e: 0.01, ...matte }), ...range(4, (i) => [box([0.014, 0.2 - (i % 3) * 0.03, 0.014, 0.003], '2b2737', [0.5 + i * 0.045, 0.2, 0.14 + i * 0.01]), turn([[0, 0], [0.013, 0], [0, 0.035]], '2b2737', [0.5 + i * 0.045, 0.3 - (i % 3) * 0.015, 0.14 + i * 0.01])]).flat(), box([0.17, 0.014, 0.012, 0.003], '2b2737', [0.567, 0.22, 0.155]),
  ]);
};

// Writer and wood: an old typewriter on a stump, a torch cutting the dark, tall trunks and a cabin's one lit window.
const darkWood = () => {
  const trunk = (x, z, h, r, a = 0) => [cyl([r * 0.6, r, h, 0.01], '4a4550', [x, 0.08 + h / 2, z], { r: [0, 0, a], ...matte }), ...range(3, (i) => tube([[0, 0, 0], [(i % 2 ? 1 : -1) * 0.07, 0.03, 0.02], [(i % 2 ? 1 : -1) * 0.13, 0.09, 0.03]], [0.012, 0.003], '4a4550', { at: [x, h * (0.45 + i * 0.16), z], ...matte }))];
  return xsx([
    ground('2d3b3d', 0.68, 0.38, 0.055), blob([0.23, 0.02, 0.11], '35566b', [0.36, 0.105, 0.31], gloss),
    ...trunk(-0.56, -0.04, 1.02, 0.055, 2), ...trunk(-0.36, -0.12, 1.16, 0.045, -1), ...trunk(0.6, -0.08, 1.1, 0.055, -2), ...pine(-0.18, 0.08, -0.12, 0.74, '2f5a52'), ...pine(0.44, 0.08, -0.12, 0.66, '2f5a52'),
    // The cabin, far back.
    box([0.3, 0.2, 0.16, 0.008], '6b4a3a', [0.18, 0.2, -0.02], matte), ...range(4, (i) => box([0.306, 0.008, 0.166, 0.002], '4b3228', [0.18, 0.14 + i * 0.045, -0.02], matte)), cut([[-0.19, 0], [0.19, 0], [0, 0.16]], 0.2, '3a3038', [0.18, 0.295, -0.02], { e: 0.008, ...matte }), box([0.08, 0.08, 0.014, 0.003], 'ffb84a', [0.12, 0.21, 0.064], glow), box([0.006, 0.08, 0.018, 0.001], '3a2a24', [0.12, 0.21, 0.064]), box([0.07, 0.13, 0.014, 0.003], '3a2a24', [0.25, 0.17, 0.064]),
    // A stump with its rings, the typewriter on it.
    turn([[0, 0], [0.36, 0, 0.01], [0.27, 0.07, 0.03], [0.265, 0.2, 0.012], [0, 0.2]], '6b5040', [-0.16, 0.08, 0.24], matte), cyl([0.255, 0.255, 0.012, 0.004], 'c9a67c', [-0.16, 0.282, 0.24], matte), ...[0.21, 0.15].map((r) => ring([r, 0.004], '9b7650', [-0.16, 0.288, 0.24], { r: FACE, ...matte })),
    ...pose([
      side([[0.19, 0], [0.19, 0.03], [0.02, 0.11], [-0.0, 0.16], [-0.13, 0.17], [-0.15, 0]], 0.36, '3f6b68', [0, 0, 0], { e: 0.018, f: 'gloss' }), ...many(3, (k) => range(8, (i) => cyl([0.0145, 0.0145, 0.014, 0.004], 'f3ead6', [-0.137 + i * 0.037 + k * 0.006, 0.056 + k * 0.021, 0.153 - k * 0.043], { r: [25, 0, 0] }))), box([0.2, 0.012, 0.02, 0.005], 'f3ead6', [0, 0.04, 0.186]),
      cyl([0.034, 0.034, 0.42, 0.006], '1d2126', [0, 0.195, -0.07], { r: [0, 0, 90], f: 'rubber' }), cyl([0.042, 0.042, 0.03, 0.008], 'c9ced8', [0.222, 0.195, -0.07], { r: [0, 0, 90], m: 1, f: 'metal' }), tube([[-0.2, 0.2, -0.05], [-0.25, 0.23, -0.0]], [0.008, 0.008], 'c9ced8', metal), box([0.25, 0.25, 0.006, 0.002], 'fbf8ef', [0, 0.33, -0.1], { r: [-10, 0, 0], ...matte }), ...range(6, (i) => box([i === 5 ? 0.09 : 0.18, 0.006, 0.004, 0.001], '6d6a70', [i === 5 ? -0.045 : 0, 0.41 - i * 0.028, -0.108 + i * 0.005], { r: [-10, 0, 0] })), blob([0.045, 0.02, 0.03], '1d2126', [0, 0.17, -0.0]),
    ], [0, 18, 0], [-0.16, 0.288, 0.22], 1.05),
    // The torch, lit, its beam a long pale cone; loose pages; a flask of coffee.
    ...pose([cyl([0.03, 0.03, 0.2, 0.006], 'd9a72c', [0, 0, -0.1], { r: FACE }), ...range(3, (i) => ring([0.031, 0.004], '8a6414', [0, 0, -0.15 + i * 0.035])), cyl([0.052, 0.032, 0.07, 0.008], 'd9a72c', [0, 0, 0.03], { r: FACE }), cyl([0.045, 0.045, 0.012, 0.003], 'fffbe0', [0, 0, 0.066], { r: FACE, ...glow }), turn([[0, 0], [0.045, 0], [0.13, 0.42], [0, 0.42]], 'fff2b0', [0, 0, 0.07], { r: FACE, f: 'clear' })], [-4, 64, 0], [0.12, 0.15, 0.42]),
    box([0.15, 0.005, 0.2, 0.001], 'fbf8ef', [-0.52, 0.125, 0.32], { r: [0, 28, 0], ...matte }), box([0.15, 0.005, 0.2, 0.001], 'efeadc', [-0.46, 0.132, 0.36], { r: [0, -14, 0], ...matte }), ...range(4, (i) => box([0.1, 0.004, 0.005, 0.001], '6d6a70', [-0.46 + 0.0, 0.136, 0.3 + i * 0.034], { r: [0, -14, 0] })), cyl([0.045, 0.045, 0.19, 0.012], 'b8342c', [0.2, 0.2, 0.2], gloss), cyl([0.036, 0.042, 0.06, 0.01], 'd5d8df', [0.2, 0.32, 0.2], metal), ring([0.046, 0.005], 'd5d8df', [0.2, 0.13, 0.2], { r: FACE, f: 'metal' }),
  ]);
};

// Market day: two stalls under striped cloth, crates of the harvest, a windmill turning behind.
const bazaar = () => {
  const stall = (a, b, goods) => [
    ...[-1, 1].flatMap((s) => [box([0.022, 0.52, 0.022, 0.005], '9b6a3c', [s * 0.21, 0.26, 0.1], matte), box([0.022, 0.6, 0.022, 0.005], '9b6a3c', [s * 0.21, 0.3, -0.1], matte)]), box([0.46, 0.14, 0.24, 0.01], 'c08a52', [0, 0.1, 0], matte), box([0.5, 0.024, 0.28, 0.006], 'dca468', [0, 0.18, 0], matte), ...[-0.12, 0, 0.12].map((x) => box([0.008, 0.13, 0.244, 0.002], '9b6a3c', [x, 0.1, 0], matte)),
    ...range(7, (i) => box([0.074, 0.016, 0.33, 0.004], i % 2 ? 'fdf6e6' : a, [-0.216 + i * 0.072, 0.565, 0.02], { r: [18, 0, 0], ...matte })), ...range(7, (i) => cyl([0.036, 0.036, 0.014, 0.003], i % 2 ? 'fdf6e6' : a, [-0.216 + i * 0.072, 0.505, 0.178], { r: FACE, ...matte })),
    ...[-0.14, 0, 0.14].flatMap((x, i) => [box([0.12, 0.06, 0.16, 0.006], b, [x, 0.215, 0.02], { r: [12, 0, 0], ...matte }), ...range(6, (k) => { const q = goods[i], px = x - 0.03 + (k % 2) * 0.06, pz = -0.03 + Math.floor(k / 2) * 0.05; return blob(q[1], q[0], [px, 0.262 - Math.floor(k / 2) * 0.01, pz], q[2] ?? {}); })]),
  ];
  const o = [0.029, 0.027, 0.027];
  return nsw2([
    ground('86bf5c', 0.68, 0.38, 0.05), cut(rounded([[-0.62, -0.32, 0.1], [0.62, -0.32, 0.1], [0.62, 0.12, 0.1], [-0.62, 0.12, 0.1]]), 0.02, 'd9c49a', [0, 0.098, 0.16], { r: [-90, 0, 0], e: 0.006, ...matte }),
    // The mill.
    cyl([0.13, 0.2, 0.94, 0.01], 'f3e6cc', [0, 0.56, -0.06], matte), ...[0.42, 0.72].map((y) => ring([0.209 - y * 0.0745, 0.01], 'c98f54', [0, y, -0.06], { r: FACE, ...matte })), turn([[0, 0], [0.17, 0, 0.01], [0.06, 0.15, 0.03], [0, 0.18]], 'c9523c', [0, 1.02, -0.06], matte), cut(rounded([[-0.05, 0], [0.05, 0], [0.05, 0.15, 0.045], [-0.05, 0.15, 0.045]]), 0.03, '7c5230', [0, 0.1, 0.13], { e: 0.006 }), box([0.07, 0.07, 0.02, 0.006], '6fb7cf', [0, 0.58, 0.1], gloss),
    cyl([0.03, 0.03, 0.16, 0.008], '7c5230', [0, 1.04, 0.12], { r: FACE }),
    ...joined([cyl([0.045, 0.045, 0.04, 0.01], 'e0b75a', [0, 1.04, 0.2], { r: FACE, f: 'metal' }), ...many(4, (i) => { const a = i * 90 + 24; return pose([box([0.022, 0.34, 0.016, 0.004], '9b6a3c', [0, 0.17, 0], matte), box([0.1, 0.24, 0.01, 0.003], 'fdf6e6', [0.05, 0.21, 0.002], { f: 'cloth' }), ...range(4, (k) => box([0.104, 0.007, 0.016, 0.002], '9b6a3c', [0.05, 0.11 + k * 0.066, 0.002], matte))], [0, 0, a], [0, 1.04, 0.2]); })], 1),
    ...pose(stall('e2553f', 'b57c48', [['f0402e', o], ['f79a2e', o], ['8f5fc4', [0.024, 0.036, 0.024]]]), [0, 16, 0], [-0.4, 0.1, 0.18]), ...pose(stall('2f9a8c', 'b57c48', [['ffd34a', [0.036, 0.022, 0.024]], ['7cc447', [0.033, 0.03, 0.033]], ['f7f1e2', o]]), [0, -16, 0], [0.4, 0.1, 0.18]),
    // Between them: a barrow of pumpkins, a basket, a churn; flags above.
    cyl([0.07, 0.055, 0.09, 0.008], 'b57c48', [0.09, 0.15, 0.42], matte), ...range(5, (i) => blob([0.03, 0.028, 0.03], i % 2 ? 'f0402e' : '8ad152', [0.09 + 0.035 * cos(i * 1.26), 0.2, 0.42 + 0.035 * sin(i * 1.26)], gloss)), ...[[-0.09, 0.41, 0.075], [-0.2, 0.45, 0.05]].flatMap(([x, z, r]) => [...range(6, (i) => blob([r * 0.55, r * 0.75, r * 0.55], 'f2852e', [x + r * 0.5 * cos(i * 1.05), 0.1 + r * 0.72, z + r * 0.5 * sin(i * 1.05)])), tube([[x, 0.1 + r * 1.35, z], [x + 0.012, 0.1 + r * 1.85, z]], [0.012, 0.008], '4f8a3a')]), turn([[0, 0], [0.05, 0, 0.006], [0.055, 0.12, 0.02], [0.03, 0.16, 0.01], [0.036, 0.19], [0, 0.19]], 'cfd6df', [0.24, 0.1, 0.4], metal),
    ...[-1, 1].map((s) => tube([[s * 0.62, 0.1, 0.06], [s * 0.62, 0.86, 0.06]], [0.014, 0.01], '9b6a3c', matte)), ...[-1, 1].flatMap((s) => [tube([[s * 0.62, 0.84, 0.06], [s * 0.38, 0.76, 0.02], [s * 0.15, 0.78, -0.02]], [0.005, 0.005], 'fdf6e6'), ...range(4, (i) => cut([[-0.036, 0], [0.036, 0], [0, -0.07]], 0.008, ['ffd34a', 'e2553f', '2f9a8c', 'f08aa8'][i], [s * (0.56 - i * 0.1), 0.806 - Math.min(i, 2) * 0.02, 0.05 - i * 0.017], { e: 0.002, ...matte }))]),
  ]);
};
const withMill = () => { const g = bazaar(); return { ...g, joints: [...g.joints, { label: 'Turn the sails', at: [0, 1.04, 0.44], axis: [0, 0, 1], by: 270 }] }; };

// A merry underworld in festival dress: red gates over lava, a board of squares, lanterns, a blade far too large.
const demonFestival = () => {
  const gate = () => [...[-1, 1].flatMap((s) => [cyl([0.032, 0.038, 0.62, 0.006], 'd8322a', [s * 0.24, 0.31, 0], { r: [0, 0, s * 2.5] }), cyl([0.048, 0.052, 0.05, 0.008], '26222c', [s * 0.253, 0.025, 0])]), box([0.6, 0.045, 0.05, 0.01], 'd8322a', [0, 0.49, 0]), cut([[-0.42, 0.04], [-0.3, 0.005], [0, -0.01], [0.3, 0.005], [0.42, 0.04], [0.44, 0.1], [0.3, 0.065], [0, 0.05], [-0.3, 0.065], [-0.44, 0.1]], 0.09, 'd8322a', [0, 0.61, 0], { e: 0.01 }), cut([[-0.45, 0.1], [-0.3, 0.063], [0, 0.048], [0.3, 0.063], [0.45, 0.1], [0.46, 0.13], [0.3, 0.095], [0, 0.08], [-0.3, 0.095], [-0.46, 0.13]], 0.11, '26222c', [0, 0.61, 0], { e: 0.01 }), box([0.07, 0.11, 0.045, 0.006], 'f0b429', [0, 0.555, 0.006], metal)];
  const lamp = (x, y, z, r, c) => [turn([[0, -r * 1.2], [r * 0.6, -r * 1.2, 0.006], [r, -r * 0.4, r * 0.4], [r, r * 0.4, r * 0.4], [r * 0.6, r * 1.2, 0.006], [0, r * 1.2]], c, [x, y, z], glow), ...[-1.24, 1.24].map((k) => cyl([r * 0.62, r * 0.62, r * 0.2, 0.003], '26222c', [x, y + r * k, z])), ...[-0.5, 0, 0.5].map((k) => ring([r * (1.01 - Math.abs(k) * 0.1), 0.003], 'b3431f', [x, y + r * k, z], { r: FACE }))];
  return nsw2([
    box([1.34, 0.06, 0.74, 0.02], 'ff6a1e', [0, 0.03, 0.12], glow), ...[[-0.45, 0.4, 0.05], [0.12, 0.44, 0.04], [0.55, 0.38, 0.06], [0.6, 0.0, 0.05]].map(([x, z, r]) => blob([r, 0.016, r * 0.7], 'ffd257', [x, 0.06, z], glow)), ...[[-0.62, 0.2, 0.09], [0.62, 0.24, 0.08], [-0.6, -0.12, 0.11], [0.62, -0.14, 0.12]].map(([x, z, r], i) => rock(x, 0.07, z, r, '43364e', i + 1)),
    // The board: squares at different heights, two of them lit.
    ...many(4, (k) => range(6, (i) => { const h = [[4, 4, 5, 5, 4, 4], [3, 3, 4, 3, 3, 2], [2, 2, 2, 2, 1, 1], [1, 2, 1, 1, 1, 1]][k][i] * 0.055 + 0.07, x = -0.37 + i * 0.148, z = -0.09 + k * 0.148; return [box([0.144, h, 0.144, 0.008], (i + k) % 2 ? '6d5a86' : '7c6898', [x, h / 2, z], matte), box([0.132, 0.012, 0.132, 0.004], k === 2 && i === 2 ? '6fe0ff' : k === 1 && i === 4 ? 'ff7ad0' : (i + k) % 2 ? 'b8a3d0' : 'cbb8e0', [x, h + 0.003, z], (k === 2 && i === 2) || (k === 1 && i === 4) ? glow : matte)]; }).flat()),
    ...pose(gate(), [0, 0, 0], [0.0, 0.297, -0.08], 1.02), ...lamp(-0.18, 0.627, -0.06, 0.05, 'ffb84a'), ...lamp(0.18, 0.627, -0.06, 0.05, 'ffb84a'), ...[-0.18, 0.18].map((x) => tube([[x, 0.69, -0.06], [x, 0.8, -0.07]], [0.004, 0.004], '26222c')),
    // The blade, through a square, twice as tall as anyone needs.
    ...pose([side([[-0.035, 0], [0.03, 0], [0.036, 0.3], [0.06, 0.58], [0.1, 0.76], [0.02, 0.68], [-0.02, 0.5], [-0.034, 0.3]].map(([z, y]) => [z, -y]), 0.022, 'e8edf5', [0, 0, 0], { e: 0.008, f: 'metal' }), cyl([0.075, 0.075, 0.022, 0.006], 'f0b429', [0, 0.012, 0], metal), cyl([0.025, 0.026, 0.26, 0.006], '26222c', [0, 0.15, 0]), ...range(5, (i) => box([0.034, 0.03, 0.034, 0.004], 'f4ecd6', [0, 0.05 + i * 0.05, 0.012], { r: [0, 0, 45] })), cyl([0.03, 0.03, 0.024, 0.006], 'f0b429', [0, 0.288, 0], metal), tube([[0.0, 0.28, 0.03], [0.06, 0.2, 0.06], [0.05, 0.1, 0.07]], [0.01, 0.014], 'd8322a')], [0, 68, 12], [0.42, 0.72, 0.18]),
    // A shrine box spilling coin, a drum, a pink cherry growing in the heat.
    box([0.12, 0.09, 0.1, 0.008], 'c9523c', [-0.37, 0.24, 0.206]), ...range(6, (i) => cyl([0.024, 0.024, 0.01, 0.003], 'ffd257', [-0.37 + 0.03 * cos(i * 2), 0.29 + i * 0.004, 0.206 + 0.025 * sin(i * 2)], { r: [i * 9, 0, i * 7], f: 'metal' })), tube([[-0.5, 0.06, 0.05], [-0.53, 0.4, 0.05], [-0.46, 0.62, 0.05], [-0.5, 0.8, 0.04]], [0.04, 0.02], '5b3f4a', matte), tube([[-0.5, 0.5, 0.05], [-0.62, 0.66, 0.08]], [0.022, 0.012], '5b3f4a', matte), ...[[-0.48, 0.88, 0.04, 0.14], [-0.6, 0.76, 0.09, 0.11], [-0.38, 0.78, 0.08, 0.1], [-0.5, 0.99, 0.0, 0.1]].map(([x, y, z, r], i) => blob([r, r * 0.8, r * 0.8], i % 2 ? 'ff9ec6' : 'ffb6d4', [x, y, z], matte)), cyl([0.06, 0.06, 0.08, 0.01], 'd8322a', [-0.074, 0.194, 0.354], { r: FACE }), ...[-1, 1].map((s) => cyl([0.056, 0.056, 0.01, 0.003], 'f4ecd6', [-0.074, 0.194, 0.354 + s * 0.042], { r: FACE })),
  ]);
};

// Under the north: a cavern of glowing caps, a dark keep, standing stones, a horned hall's axe and shield.
const deepNorth = () => {
  const cap2 = (x, z, h, r, c, y = 0.09) => [tube([[x, y, z], [x + 0.015, y + h * 0.5, z], [x, y + h, z]], [r * 0.24, r * 0.16], 'cfd9e8', matte), turn([[0, r * 0.62], [r * 0.6, r * 0.5, 0.03], [r, 0, 0.012], [r * 0.7, 0.02, 0.01], [0, 0.03]], c, [x, y + h - 0.01, z], glow), ...range(4, (i) => blob([r * 0.12, r * 0.06, r * 0.12], 'e6fbff', [x + r * 0.52 * cos(i * 1.6 + 0.4), y + h + r * 0.45, z + r * 0.52 * sin(i * 1.6 + 0.4)], glow))];
  return ps4([
    ground('38445a', 0.68, 0.38, 0.06),
    // The cavern: walls that lean over, stones hanging from them.
    ...[-1, 1].flatMap((s) => [tube([[s * 0.6, 0.135, -0.08], [s * 0.66, 0.5, -0.1], [s * 0.52, 0.94, -0.12], [s * 0.2, 1.14, -0.13], [0, 1.17, -0.13]], [0.13, 0.08], '46546e', matte), ...[[0.44, 1.0, 0.2], [0.3, 1.07, 0.27], [0.13, 1.1, 0.17]].map(([x, y, h]) => turn([[0, -h], [0.05, 0, 0.01], [0, 0.03]], '5a6a88', [s * x + (s > 0 ? 0.03 : 0), y, -0.09], matte))]),
    // The keep, with its lit door.
    blob([0.34, 0.12, 0.16, 2.8], '50607e', [0.02, 0.16, -0.06], matte), box([0.3, 0.26, 0.15, 0.008], '74819e', [0.02, 0.36, -0.07], matte), ...spire(-0.15, 0.24, -0.05, 0.06, 0.34, '8391ae', '7a2f4a', 'ff6a5c'), ...spire(0.19, 0.24, -0.05, 0.06, 0.28, '8391ae', '7a2f4a', 'ff6a5c'), ...spire(0.02, 0.44, -0.1, 0.07, 0.28, '8391ae', '7a2f4a', 'ff6a5c'), cut([[-0.045, 0], [0.045, 0], [0.045, 0.09], [0, 0.15], [-0.045, 0.09]], 0.02, 'ff6a5c', [0.02, 0.26, 0.008], { e: 0.004, ...glow }),
    ...cap2(-0.5, 0.12, 0.44, 0.15, '4fd6e8'), ...cap2(-0.36, 0.3, 0.2, 0.085, '6fa8ff'), ...cap2(0.55, 0.08, 0.36, 0.13, '6fa8ff'), ...cap2(-0.6, 0.32, 0.13, 0.06, '8ff0d8'), ...cap2(0.62, 0.28, 0.16, 0.065, '4fd6e8'),
    // A round shield with an iron boss leaning on a carved stone, a bearded axe across it.
    cut([[-0.1, 0], [0.1, 0], [0.085, 0.36], [0.02, 0.44], [-0.075, 0.38]], 0.09, '77839a', [0.28, 0.08, 0.24], { r: [0, -12, 0], e: 0.016, ...matte }), ...range(3, (i) => ring([0.028, 0.006], '8ff0ff', [0.27, 0.42 - i * 0.075, 0.292], { r: [0, -12, 0], ...glow })),
    ...pose([cyl([0.16, 0.16, 0.03, 0.008], '8a5a38', [0, 0, 0], { r: FACE, ...matte }), ...[-0.08, 0, 0.08].map((x) => box([0.005, 0.28, 0.034, 0.001], '5b3a24', [x, 0, 0])), ring([0.16, 0.015], 'aeb8c8', [0, 0, 0.004], metal), blob([0.045, 0.045, 0.035], 'cfd8e6', [0, 0, 0.02], metal), ...range(8, (i) => blob([0.01, 0.01, 0.01], 'e8edf5', [0.16 * cos(i * PI / 4), 0.16 * sin(i * PI / 4), 0.018], metal))], [-16, 8, 0], [0.12, 0.26, 0.37]),
    ...pose([tube([[0, 0, 0], [0.01, 0.3, 0], [0, 0.56, 0]], [0.016, 0.014], '6b4a2e'), cut([[0, 0.03], [0.09, 0.075], [0.15, 0.09], [0.165, 0.0], [0.14, -0.1], [0.1, -0.03], [0, -0.03]], 0.03, 'cfd8e6', [0.005, 0.48, 0], { e: 0.012, f: 'metal' }), cut([[0, 0.02], [-0.06, 0.035], [-0.06, -0.035], [0, -0.02]], 0.03, 'cfd8e6', [-0.005, 0.48, 0], { e: 0.01, f: 'metal' }), ...[0.08, 0.14, 0.2].map((y) => ring([0.018, 0.005], 'd9ac4f', [0.004, y, 0], { r: FACE }))], [-14, 0, 24], [-0.02, 0.1, 0.42]),
    // Ice and coals.
    ...[[-0.18, 0.4, 0.04, 0.12, 10], [-0.12, 0.44, 0.03, 0.08, -14], [0.47, 0.4, 0.045, 0.16, -8]].map(([x, z, r, h, a]) => crystal(x, 0.09, z, r, h, 'a8e6ff', [0, 0, a], 'gloss')), rock(0.58, 0.11, 0.42, 0.05, '5a6a88', 2),
  ]);
};

// An alchemist's summer: a great pot of colour in a seaside workshop, a stirring staff, herbs and bright bottles.
const atelier = () => {
  const flask = (x, y, z, c, k = 1) => [turn([[0, 0], [0.045 * k, 0.004, 0.012 * k], [0.05 * k, 0.05 * k, 0.03 * k], [0.016 * k, 0.09 * k, 0.01 * k], [0.016 * k, 0.12 * k], [0, 0.12 * k]], c, [x, y, z], gloss), cyl([0.014 * k, 0.012 * k, 0.03 * k, 0.003], 'b98a58', [x, y + 0.13 * k, z], matte)];
  return ps5([
    ground('ecd9a6', 0.68, 0.38, 0.045), blob([0.34, 0.03, 0.2, 2.6], '45c4dc', [-0.42, 0.075, 0.3], gloss), cut(oblong(0.98, 0.5, 0.04), 0.04, 'b98455', [0.14, 0.1, 0.08], { r: [-90, 0, 0], e: 0.008, ...matte }), ...range(6, (i) => box([0.006, 0.004, 0.49, 0.001], '8a5f3a', [-0.21 + i * 0.14, 0.122, 0.08], matte)),
    // The back wall: shelves, a round window on the sea, a roof of leaves.
    box([0.9, 0.7, 0.05, 0.008], 'f1e3c6', [0.14, 0.47, -0.14], matte), ...[-0.3, 0.58].map((x) => box([0.05, 0.86, 0.08, 0.008], '8a5f3a', [x, 0.53, -0.13], matte)), cyl([0.15, 0.15, 0.02, 0.004], '8fdcf2', [-0.03, 0.62, -0.112], { r: FACE, ...glow }), cut([[-0.14, 0], [-0.05, 0.02], [0.05, -0.01], [0.14, 0], [0.11, -0.09], [0, -0.14], [-0.11, -0.09]], 0.01, '2f9fd0', [-0.03, 0.6, -0.099], { e: 0.002 }), ring([0.155, 0.018], '8a5f3a', [-0.03, 0.62, -0.105], matte), box([0.012, 0.3, 0.014, 0.003], '8a5f3a', [-0.03, 0.62, -0.09], matte),
    ...range(9, (i) => cut([[-0.07, 0.1], [0.07, 0.1], [0.055, -0.08], [0, -0.12], [-0.055, -0.08]], 0.03, i % 2 ? 'd9a84e' : 'e8bd66', [-0.32 + i * 0.115, 0.92, -0.05], { r: [-28, 0, 0], e: 0.008, ...matte })), box([1.06, 0.05, 0.14, 0.012], 'c08f3c', [0.14, 0.98, -0.12], matte),
    ...[0.5, 0.72].map((y) => box([0.32, 0.022, 0.12, 0.005], '8a5f3a', [0.36, y, -0.07], matte)), ...flask(0.26, 0.732, -0.06, 'ff7ab0'), ...flask(0.36, 0.732, -0.06, '6fd7ff', 0.85), ...flask(0.46, 0.732, -0.06, 'b7e35a', 0.95), ...range(5, (i) => box([0.034, 0.13 - (i % 3) * 0.014, 0.09, 0.005], ['c9523c', '2f7f86', 'e0b75a', '6b5aa8', 'c9523c'][i], [0.25 + i * 0.038, 0.575 - (i % 3) * 0.007, -0.065])), blob([0.04, 0.045, 0.04], 'ffcf5a', [0.48, 0.555, -0.06], glow),
    // The pot: broad and round, gold-banded, full of light; the staff across it.
    turn([[0, 0], [0.12, 0.005, 0.03], [0.23, 0.1, 0.07], [0.225, 0.25, 0.04], [0.2, 0.3, 0.01], [0.245, 0.33, 0.01], [0.24, 0.355, 0.008], [0.2, 0.345], [0.185, 0.3], [0, 0.3]], '3f5f8c', [0.08, 0.16, 0.2], gloss), ring([0.232, 0.013], 'e8bd4f', [0.08, 0.35, 0.2], { r: FACE, f: 'metal' }), ring([0.243, 0.012], 'e8bd4f', [0.08, 0.51, 0.2], { r: FACE, f: 'metal' }), ...range(8, (i) => { const a = (i * 45 + 22) * RAD; return cut([[0, 0.034], [0.022, 0], [0, -0.034], [-0.022, 0]], 0.014, 'e8bd4f', [0.08 + 0.236 * sin(a), 0.29, 0.2 + 0.236 * cos(a)], { r: [0, i * 45 + 22, 0], e: 0.004, f: 'metal' }); }),
    cyl([0.198, 0.198, 0.016, 0.004], 'b48cff', [0.08, 0.485, 0.2], glow), ring([0.12, 0.012], 'ff9ad8', [0.08, 0.494, 0.2], { r: FACE, ...glow }), ring([0.06, 0.01], 'fff1b8', [0.08, 0.494, 0.2], { r: FACE, ...glow }), ...[[-0.1, 0.05, 0.03], [0.09, -0.07, 0.024], [0.02, 0.12, 0.02]].map(([x, z, r]) => blob([r, r * 0.8, r], 'e6d4ff', [0.08 + x, 0.5, 0.2 + z], glow)), ...range(3, (i) => { const a = (i * 120 + 90) * RAD; return cyl([0.026, 0.02, 0.09, 0.008], 'e8bd4f', [0.08 + 0.12 * cos(a), 0.15, 0.2 + 0.12 * sin(a)], metal); }),
    tube([[0.06, 0.36, 0.22], [0.2, 0.74, 0.16], [0.26, 0.92, 0.13]], [0.015, 0.013], '9b6a3c', matte), ring([0.05, 0.012], 'e8bd4f', [0.28, 0.985, 0.12], metal), crystal(0.28, 0.94, 0.12, 0.022, 0.09, '7bffd6'),
    // On the sand: a straw hat, a basket of herbs, a palm.
    turn([[0, 0.012], [0.12, 0, 0.004], [0.125, 0.008, 0.003], [0.062, 0.022, 0.006], [0.05, 0.075, 0.02], [0, 0.085]], 'f0d38a', [0.52, 0.1, 0.36], { r: [6, 0, -4], ...matte }), ring([0.058, 0.009], 'e2553f', [0.52, 0.128, 0.36], { r: [96, 0, 0] }), cyl([0.075, 0.058, 0.09, 0.008], 'b98455', [-0.22, 0.13, 0.4], matte), ring([0.074, 0.009], '8a5f3a', [-0.22, 0.175, 0.4], { r: FACE, ...matte }), ...range(6, (i) => tube([[-0.22, 0.15, 0.4], [-0.22 + 0.05 * cos(i), 0.23, 0.4 + 0.04 * sin(i)], [-0.22 + 0.08 * cos(i), 0.27, 0.4 + 0.07 * sin(i)]], [0.012, 0.004], i % 2 ? '5fae45' : '8fce5c', matte)), ...range(3, (i) => blob([0.018, 0.018, 0.018], ['ff7ab0', 'ffe06f', 'b48cff'][i], [-0.22 + 0.05 * cos(i * 2.1), 0.225, 0.42 + 0.04 * sin(i * 2.1)], matte)),
    tube([[-0.52, 0.06, 0.04], [-0.55, 0.42, 0.04], [-0.46, 0.8, 0.03]], [0.042, 0.026], '9a7650', matte), ...range(8, (i) => { const a = i * 45 * RAD; return tube([[0, 0, 0], [0.13 * cos(a), 0.07, 0.11 * sin(a)], [0.27 * cos(a), -0.08, 0.19 * sin(a)]], [0.034, 0.005], i % 2 ? '3f9a48' : '57b657', { at: [-0.46, 0.8, 0.03], ...matte }); }), cut(star(0.05, 0.024), 0.024, 'ff8a5c', [-0.58, 0.115, 0.42], { r: [-86, 0, 12], e: 0.008, ...matte }),
  ]);
};

const beach = { body: '6fd6cf', band: 'ffd76a', deck: 'ff8f8a', frame: 'e8736f', flap: 'fff3d6', pad: '6fd6cf', keys: 'ff8f8a', dot: 'ffd76a' };
const night = { body: '34363d', band: '565a65', deck: '17181c', frame: '24262c', flap: '7b808c', pad: '3b3e46', keys: 'aeb3be', dot: '6d717c' };
export default {
  'g-estarland-47634': retron5(night),
  'g-estarland-51873': doorway(),
  'g-estarland-55951': supaRetron({ c: 'a3a5af', low: '7d808b', crown: '94969f', a: '8f7fd0', b: '5b43b0', face: '8f949f' }),
  'g-estarland-61021': openCase(),
  'g-estarland-63047': supaRetron({ c: '363840', low: '565a65', crown: '43464f', a: '9aa0ac', b: '6d717c', face: '24262c', dpad: '8f949f' }),
  'g-estarland-64955': retron5(beach),
  'g-estarland-64957': retron77(),
  'g-estarland-68099': retron2(),
  'g-estarland-70203': proKit(),
  'g-estarland-77830': retron3(),
  'g-estarland-80839': retronGx(),
  'g-estarland-51788': ringWar(),
  'g-estarland-58906': iceHunt(),
  'g-estarland-59767': lostValley(),
  'g-estarland-59903': skyIsland(),
  'g-estarland-67107': fleet(),
  'g-estarland-67184': tileWorld(),
  'g-estarland-71005': kitBench(),
  'g-estarland-76235': daybreak(),
  'g-estarland-77110': nightKeep(),
  'g-estarland-77749': darkWood(),
  'g-estarland-80848': withMill(),
  'g-estarland-80851': launchDeck(),
  'g-estarland-80927': demonFestival(),
  'g-estarland-80936': deepNorth(),
  'g-estarland-81258': atelier(),
  'g-hori-spf-079u': formula(),
  'g-hori-spf-050u': reactor(),
  'g-hori-nsw-509u': guitar(),
  'g-hori-spf-040u': octa(),
  'g-hori-hpc-042u': shifter(),
  'g-hori-spf-030u': keypad(),
  'g-hori-spf-004u': apex(),
  'g-hori-ab04-001u': overdrive(),
  'g-estarland-62391': dualSense({ shell: 'eceef2', heart: '2a2b30', pad: 'f7f8fa', keys: 'ccd0d9' }),
  'g-estarland-63319': xboxPad({ c: '34363d', dpad: '565a65', dish: '1d1e22', bumper: '43464f', back: '2d2f35' }),
  'g-estarland-63321': xboxPad({ c: 'd8232f', dpad: 'a3141f', dish: '7e1019', bumper: 'b81a26', back: 'eef0f2' }),
  'g-estarland-63322': xboxPad({ c: '1674e0', dpad: '0c4ea8', dish: '0a3c82', bumper: '1160c4', back: 'eef0f2' }),
  'g-estarland-66813': dualSense({ shell: '363840', heart: '1d1e22', pad: '3f424b', keys: '7b808c' }),
  'g-estarland-66814': dualSense({ shell: 'b3182f', heart: '1f2025', pad: 'c21d36', keys: '33353c', f: 'gloss' }),
  'g-estarland-80488': pro2(),
};

export { cross, disc, even, four, lean, oblong, stick, xboxPad };
