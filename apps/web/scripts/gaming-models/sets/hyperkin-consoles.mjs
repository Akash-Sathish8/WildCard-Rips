/**
 * Hyperkin's machines for old games, after what each one really looks like: a square case, ribs behind,
 * one front corner cut on a slant with a badge plate. No lettering, no logos. 1 = 100 mm.
 */
import { box, cap, cut, cyl, FACE, ring, rounded, tube, turn } from '../kit.mjs';
import { cross, disc, even, four, oblong, plan, port7, port9, pose, side, stick } from './indie-a.mjs';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const many = (n, f) => range(n, f).flat();
const R2 = Math.SQRT2, deg = 180 / Math.PI;
const jet = '0d0e10', silver = 'dfe3e8';

/** The slanted corner at the front right: two thin walls and the plate, from `y0` up to `y1`. */
const corner = (W, D, K, y0, y1, c, plate, glow) => {
  const H = y1 - y0, tilt = Math.atan2(K / R2, H), h = H / Math.cos(tilt), x = W / 2, z = D / 2;
  return [
    cut([[x - K, y0], [x - 0.01, y0], [x - K, y1]], 0.03, c, [0, 0, z - 0.016], { e: 0.004, f: 'satin' }),
    side([[z - K, y0], [z - 0.01, y0], [z - K, y1]], 0.03, c, [x - 0.016, 0, 0], { e: 0.004, f: 'satin' }),
    ...pose(pose([
      cut(rounded([[-K / R2, 0, 0.02], [K / R2, 0, 0.02], [0, -h, 0.04]]), 0.03, plate, [0, 0, 0], { e: 0.008, f: 'satin' }),
      ring([K * 0.2, 0.012], glow ?? silver, [0, -h * 0.34, 0.02], { f: glow ? 'glow' : 'metal' }),
    ], [-tilt * deg, 0, 0]), [0, 45, 0], [x - K / 2 - 0.012, y1 - 0.008, z - K / 2 - 0.012]),
  ];
};
/** Seen from above: square, the front right corner off. */
const square = (W, D, K, r = 0.05) => rounded([[-W / 2, D / 2, r], [W / 2 - K, D / 2, 0.02], [W / 2, D / 2 - K, 0.02], [W / 2, -D / 2, r], [-W / 2, -D / 2, r]]);
/** Upright ribs along the back. */
const ribs = (W, D, y0, y1, c, n = 11, o) => range(n, (i) => box([(W - 0.2) / n * 0.62, y1 - y0, 0.07, 0.02], c, [-W / 2 + 0.1 + (i + 0.5) * (W - 0.2) / n, (y0 + y1) / 2, -D / 2 - 0.012], { f: 'satin', ...o }));
const slots = (z, y, list) => list.map(([x, w, h, c = jet]) => box([w, h, 0.04, 0.012], c, [x, y, z]));
const jacks = (x, y, z) => ['f2c230', 'eceef2', 'd6303a'].map((c, i) => cyl([0.05, 0.05, 0.05, 0.01], c, [x + i * 0.14, y, z], { r: FACE })).concat(range(3, (i) => cyl([0.024, 0.024, 0.058, 0.004], jet, [x + i * 0.14, y, z], { r: FACE })));
const feet = (W, D) => [[-1, -1], [1, -1], [-1, 1], [0.55, 1]].map(([a, b]) => cyl([0.09, 0.09, 0.05, 0.01], jet, [a * (W / 2 - 0.2), 0.02, b * (D / 2 - 0.2)]));
/** A round plug with pins, lying at the end of its lead. */
const din = ([x, y, z], turned = 0) => pose([cyl([0.085, 0.1, 0.26, 0.03], '1c1d21', [0, 0, 0], { r: FACE, f: 'rubber' }), cyl([0.07, 0.07, 0.14, 0.01], 'aeb3be', [0, 0, 0.17], { r: FACE, f: 'metal' }), disc(0, 0, 0.236, 0.056, 0.012, jet)], [0, turned, 0], [x, y, z]);
/** A wide flat plug with seven holes. */
const flat7 = ([x, y, z], turned = 0) => pose([box([0.4, 0.17, 0.3, 0.05], '1c1d21', [0, 0, 0], { f: 'satin' }), box([0.2, 0.12, 0.14, 0.03], '1c1d21', [0, 0, -0.2]), ...range(7, (i) => disc(-0.15 + i * 0.05, 0, 0.15, 0.017, 0.012, '8f949f'))], [0, turned, 0], [x, y, z]);

/* ---------- Pads, lying on their backs. ---------- */
const BONE = [[0, 0.24], [0.3, 0.25], [0.44, 0.33], [0.62, 0.36], [0.8, 0.28], [0.92, 0.08], [0.92, -0.12], [0.82, -0.31], [0.64, -0.38], [0.46, -0.33], [0.3, -0.21], [0, -0.2]];
/** Round at both ends, one plain face from edge to edge. */
const scout = ({ rim, face, keys, dpad, pills, clear, back = rim }) => [
  cut(even(BONE.map(([x, y]) => [x * 0.98, y * 0.97])), 0.17, back, [0, 0, 0], { o: 1, e: 0.05, f: 'satin' }), ...(clear ? [cut(even(BONE), 0.2, rim, [0, 0, 0], { o: 1, e: 0.06, f: 'clear' })] : [cut(even(BONE), 0.18, rim, [0, 0, 0], { o: 1, e: 0.06, f: 'satin' })]),
  cut(even(BONE.map(([x, y]) => [x * 0.94, y * 0.88])), 0.02, face, [0, 0, 0.092], { o: 1, e: 0.006, f: 'satin' }),
  ...cross(-0.58, -0.02, 0.118, 0.3, 0.1, 0.05, dpad), disc(-0.58, -0.02, 0.146, 0.035, 0.006, face), ...four(0.57, -0.01, 0.118, 0.062, 0.145, keys, 0.05),
  ...[-0.12, 0.08].map((x) => cut(oblong(0.14, 0.05, 0.024), 0.035, pills, [x, -0.06, 0.11], { r: [0, 0, 42], e: 0.008 })),
  ...range(9, (i) => box([0.03, 0.05, 0.16, 0.01], back, [-0.24 + i * 0.06, 0.245, 0])), tube([[0.4, 0.31, -0.01], [0.62, 0.375, -0.01], [0.82, 0.28, -0.01]], [0.034, 0.03], dpad, { m: 1, f: 'satin' }), tube([[-0.05, 0.22, 0], [-0.05, 0.36, 0], [0.0, 0.42, -0.02], [0.06, 0.36, -0.04], [0.06, 0.24, -0.06]], [0.026, 0.026], jet, { f: 'rubber' }),
];
/** The oblong pad of the first machine: a cross, two small keys, two round ones. */
const brick = ({ rim, face, keys, dpad, line, clear }) => [
  box([1.23, 0.52, 0.14, 0.03], clear ? face : rim, [0, 0, 0], { f: 'satin' }), ...(clear ? [box([1.26, 0.55, 0.16, 0.04], rim, [0, 0, 0], { f: 'clear' })] : []), box([1.12, 0.41, 0.014, 0.01], face, [0, -0.02, 0.078]),
  ...range(3, (i) => box([0.38, 0.03, 0.012, 0.008], line, [-0.01, 0.13 - i * 0.055, 0.086])), ...[-0.1, 0.08].map((x) => cut(oblong(0.12, 0.05, 0.024), 0.03, dpad, [x, -0.12, 0.096], { e: 0.007 })),
  ...cross(-0.38, -0.03, 0.1, 0.25, 0.085, 0.045, dpad), ...[0.28, 0.46].map((x) => disc(x, -0.09, 0.104, 0.064, 0.04, keys)), tube([[-0.05, 0.24, 0], [-0.05, 0.36, 0], [0, 0.41, -0.02], [0.05, 0.36, -0.03], [0.05, 0.24, -0.05]], [0.024, 0.024], jet, { f: 'rubber' }),
];
/** A kidney-shaped pad with six keys. */
const kidney = ({ c = '202226', keys = ['34363d', '4a4d56'], start = '70747e' } = {}) => {
  const half = [[0, 0.32], [0.36, 0.33], [0.64, 0.25], [0.84, 0.05], [0.9, -0.2], [0.82, -0.4], [0.66, -0.45], [0.48, -0.36], [0.32, -0.19], [0, -0.17]];
  return [
    cut(even(half), 0.2, c, [0, 0, 0], { o: 1, e: 0.075, f: 'satin' }), ...range(11, (i) => box([0.035, 0.05, 0.13, 0.012], c, [-0.3 + i * 0.06, 0.33, 0])),
    turn([[0, 0], [0.24, 0, 0.01], [0.24, 0.02, 0.008], [0.2, 0.012], [0, 0.004]], '16171a', [-0.5, 0.0, 0.098], { r: FACE, f: 'satin' }), ...cross(-0.5, 0, 0.122, 0.29, 0.1, 0.045, '2c2e34'),
    cut(oblong(0.13, 0.05, 0.024), 0.03, start, [-0.02, 0.05, 0.106], { e: 0.008 }), ...many(2, (r) => range(3, (i) => disc(0.33 + i * 0.145 + r * -0.03, -0.12 + i * 0.05 + r * 0.17, 0.112, r ? 0.052 : 0.064, 0.045, keys[r]))),
    tube([[0, 0.31, 0], [-0.02, 0.44, 0], [-0.1, 0.5, -0.02], [-0.16, 0.42, -0.05], [-0.18, 0.28, -0.07]], [0.028, 0.028], jet, { f: 'rubber' }),
  ];
};

/* ---------- The machines. ---------- */
/** Black and yellow: a deep bay for a game card at the front left, two round plugs beside it. */
function gx() {
  const c = '202226', lid = '2b2d33', yellow = 'e6e02a', W = 1.9, D = 1.9, K = 0.36, top = 0.56, f = D / 2;
  const bay = rounded([[-W / 2, f, 0.05], [-0.68, f, 0.02], [-0.68, 0.0, 0.1], [0.06, 0.0, 0.12], [0.06, 0.45, 0.12], [0.24, 0.7, 0.05], [0.24, f, 0.02], [W / 2 - K, f, 0.02], [W / 2, f - K, 0.02], [W / 2, -f, 0.05], [-W / 2, -f, 0.05]]);
  const pad = [
    cut(rounded([[-0.72, -0.24, 0.02], [-0.62, -0.34, 0.02], [0.62, -0.34, 0.02], [0.72, -0.24, 0.02], [0.72, 0.32, 0.05], [-0.72, 0.32, 0.05]]), 0.18, c, [0, 0, 0], { e: 0.03, f: 'satin' }), cut(rounded([[-0.65, -0.21, 0.02], [-0.58, -0.28, 0.02], [0.58, -0.28, 0.02], [0.65, -0.21, 0.02], [0.65, 0.22, 0.02], [-0.65, 0.22, 0.02]]), 0.016, lid, [0, 0, 0.09], { e: 0.004 }),
    cut([[-0.34, -0.28], [-0.02, -0.28], [0.32, 0.22], [0.0, 0.22]], 0.008, yellow, [0, 0, 0.1], { e: 0.002, f: 'satin' }), ...range(17, (i) => box([0.035, 0.07, 0.15, 0.012], c, [-0.56 + i * 0.07, 0.325, 0])),
    disc(-0.46, -0.06, 0.102, 0.17, 0.02, '4a4d56', { f: 'satin' }), ...cross(-0.46, -0.06, 0.12, 0.25, 0.085, 0.04, '6d717c'), ...[-0.1, 0.09].map((x) => cut(oblong(0.13, 0.06, 0.028), 0.03, '6d717c', [x, -0.18, 0.112], { e: 0.008 })),
    ...[0.36, 0.55].flatMap((x, i) => [disc(x, -0.15, 0.115, 0.078, 0.045, '6d717c'), box([0.05, 0.1, 0.03, 0.01], '15161a', [x + (i ? 0.02 : -0.02), 0.1, 0.104]), box([0.034, 0.04, 0.04, 0.008], '8f949f', [x + (i ? 0.02 : -0.02), 0.12, 0.108])]), cut([[-0.06, 0.05], [0.06, 0.05], [0, -0.05]], 0.012, 'c22a30', [0.455, 0.1, 0.104], { e: 0.003 }),
    box([0.26, 0.3, 0.22, 0.05], c, [0, 0.26, 0.0], { f: 'satin' }), disc(0, 0.2, 0.112, 0.085, 0.016, lid, { f: 'satin' }), tube([[-0.05, 0.38, 0], [-0.06, 0.5, 0], [0, 0.56, 0], [0.06, 0.5, 0], [0.05, 0.38, 0]], [0.03, 0.03], jet, { f: 'rubber' }),
  ];
  return {
    parts: [
      plan(square(W, D, 0.12), 0.2, c, [0, 0.14, 0], { e: 0.03, f: 'satin' }), plan(bay, 0.36, c, [0, top - 0.18, 0], { e: 0.02, f: 'satin' }), ...corner(W, D, K, 0.2, top, c, '34363d'), ...ribs(W, D, 0.3, top, c, 12), ...feet(W, D),
      // The top: grooves behind, the slanting band, the small mark by the bay.
      ...range(5, (i) => box([W - 0.16, 0.012, 0.02, 0.004], jet, [0, top + 0.001, -0.88 + i * 0.05])), cut([[-0.38, 0.04], [0.16, 0.04], [0.92, 0.62], [0.2, 0.62]], 0.008, yellow, [0, top + 0.002, 0], { r: [-90, 0, 0], e: 0.002, f: 'satin' }), cut([[-0.92, -0.8], [-0.71, -0.8], [-0.71, -0.62], [-0.92, -0.62]], 0.008, yellow, [0, top + 0.002, 0], { r: [-90, 0, 0], e: 0.002, f: 'satin' }), box([0.16, 0.008, 0.05, 0.003], 'c22a30', [0.72, top + 0.002, 0.2]),
      // The bay: a ribbed floor, a low lip, the round cup, the slot at its back.
      ...range(7, (i) => box([0.025, 0.02, 0.5, 0.006], lid, [-0.6 + i * 0.1, 0.245, 0.3])), box([0.92, 0.12, 0.05, 0.015], c, [-0.22, 0.26, f - 0.03]), turn([[0.16, 0], [0.24, 0, 0.01], [0.24, 0.13, 0.015], [0.2, 0.13, 0.015], [0.18, 0.03], [0, 0.03]], lid, [-0.13, 0.23, 0.66], { f: 'satin' }), box([0.62, 0.05, 0.03, 0.008], jet, [-0.31, 0.32, 0.02]), box([0.5, 0.014, 0.036, 0.003], 'd9b257', [-0.31, 0.31, 0.022], { f: 'metal' }),
      box([0.13, 0.09, 0.03, 0.01], jet, [-0.8, 0.38, f]), { ...box([0.05, 0.07, 0.05, 0.012], '4a4d56', [-0.83, 0.38, f + 0.012]), j: 0 },
      ...[0.36, 0.0].map((d) => 0.32 + 0.24 - d * 0.667).flatMap((x) => [disc(x - 0.02, 0.4, f, 0.105, 0.03, '15161a', { f: 'satin' }), ring([0.1, 0.012], '3a3c44', [x - 0.02, 0.4, f + 0.016]), ...range(7, (i) => disc(x - 0.02 + 0.058 * Math.cos(i * 0.8 - 0.8), 0.4 + 0.058 * Math.sin(i * 0.8 - 0.8), f + 0.014, 0.011, 0.012, '8f949f'))]),
      ...[0.3, 0.54].flatMap((x) => [box([0.16, 0.075, 0.03, 0.01], silver, [x, 0.17, f], { f: 'metal' }), box([0.13, 0.045, 0.036, 0.004], jet, [x, 0.17, f])]), ...slots(-f - 0.03, 0.2, [[0.3, 0.2, 0.09], [0.0, 0.11, 0.05], [-0.3, 0.1, 0.05]]),
      ...pose(pad, [-70, 0, -8], [0.5, 0.16, 1.86]), tube([[0.5, 0.2, 1.34], [0.36, 0.05, 1.22], [-0.1, 0.035, 1.16], [-0.6, 0.035, 1.3], [-0.82, 0.05, 1.6], [-0.84, 0.09, 1.8]], [0.03, 0.03], jet, { f: 'rubber' }), ...din([-0.82, 0.1, 1.98], 6),
    ],
    joints: [{ label: 'Flip the switch', to: [0.05, 0, 0] }], view: [-0.42, 0.5],
  };
}

/** Smoky and see-through: two purple doors in a raised plate, four plugs in front. */
function retron2() {
  const smoke = '6a6e7c', core = '2b2d35', deck = '3a3d47', purple = '5a35c8', W = 2.2, D = 2.36, K = 0.44, top = 0.54, f = D / 2;
  const door = (z, j) => [box([1.66, 0.03, 0.2, 0.015], jet, [0, top + 0.066, z]), { ...box([1.58, 0.03, 0.14, 0.01], purple, [0, top + 0.078, z], { f: 'satin' }), j }];
  const nes = (x) => [cut(rounded([[-0.12, 0.09, 0.02], [0.12, 0.09, 0.02], [0.12, -0.03, 0.02], [0.07, -0.09, 0.02], [-0.07, -0.09, 0.02], [-0.12, -0.03, 0.02]]), 0.05, jet, [x, 0.33, f], { e: 0.01 }), ...range(7, (i) => disc(x - 0.055 + (i % 4) * 0.037 + (i > 3 ? 0.018 : 0), 0.365 - Math.floor(i / 4) * 0.055, f + 0.027, 0.011, 0.01, 'c9a24c', { f: 'metal' }))];
  const key = { keys: purple, clear: 1, rim: smoke, dpad: '17181c' };
  return {
    parts: [
      // A ribbed tray, a dark heart, and a clear lid over it.
      plan(square(W, D, 0.14), 0.16, '1c1d21', [0, 0.12, 0], { e: 0.02, f: 'satin' }), ...ribs(W, D, 0.05, 0.2, '1c1d21', 16), ...range(17, (i) => [-1, 1].map((s) => box([0.07, 0.15, 0.085, 0.02], '1c1d21', [s * (W / 2 + 0.01), 0.125, -f + 0.14 + i * 0.13]))).flat(), ...range(12, (i) => box([0.1, 0.13, 0.05, 0.02], '1c1d21', [-W / 2 + 0.2 + i * 0.16, 0.12, f + 0.005])), ...feet(W, D),
      plan(square(W - 0.05, D - 0.05, K), 0.3, core, [0, 0.34, 0], { e: 0.03, f: 'satin' }), plan(square(W, D, K), top - 0.2, smoke, [0, (top + 0.2) / 2, 0], { e: 0.045, f: 'clear' }), plan(square(W - 0.03, D - 0.03, K), top - 0.22, smoke, [0, (top + 0.2) / 2, 0], { e: 0.04, f: 'clear' }), ...ribs(W, D, 0.22, top, deck, 14), ...corner(W, D, K, 0.18, top, core, '9ba0ad', '6fd0ff'),
      box([1.5, 0.012, 0.02, 0.003], '15161a', [0, top - 0.055, 0.42]), box([0.68, 0.014, 1.0, 0.02], '363943', [0, top - 0.054, 0.55]), cut(oblong(0.62, 0.15, 0.07), 0.008, '9ba0ad', [-0.05, top + 0.002, 0.74], { r: [-90, 0, 0], e: 0.002, h: [oblong(0.58, 0.11, 0.05)] }),
      plan(rounded([[-1.0, -1.08, 0.04], [1.0, -1.08, 0.04], [1.0, 0.0, 0.05], [-1.0, 0.0, 0.05]]), 0.08, deck, [0, top + 0.02, 0], { e: 0.025, f: 'gloss' }), ...door(-0.72, 1), ...door(-0.3, 0),
      box([0.36, 0.02, 0.36, 0.02], jet, [-0.78, top - 0.004, 0.24]), box([0.32, 0.07, 0.13, 0.015], purple, [-0.78, top + 0.02, 0.16], { f: 'satin' }), box([0.32, 0.045, 0.14, 0.015], purple, [-0.78, top + 0.012, 0.31], { f: 'satin' }), { ...box([0.36, 0.05, 0.36, 0.015], purple, [0.76, top + 0.012, 0.24], { f: 'satin' }), j: 2 },
      ...port7(-0.82, 0.33, f, '4a4d57', '17181c'), ...nes(-0.42), ...nes(-0.08), ...port7(0.36, 0.33, f, '4a4d57', '17181c'), ...slots(-f - 0.04, 0.34, [[0.4, 0.2, 0.09], [0.1, 0.11, 0.05], [-0.7, 0.1, 0.05]]), ...jacks(-0.5, 0.34, -f - 0.05),
      ...pose(scout({ ...key, face: '363c3e', pills: '17181c', back: core }), [-74, 0, 10], [-0.72, 0.13, 1.7]), ...pose(brick({ ...key, face: '30363a', line: '8a8f9b' }), [-74, 0, -10], [0.86, 0.11, 1.68]),
      tube([[-0.8, 0.14, 1.28], [-0.94, 0.05, 1.25], [-1.4, 0.035, 1.24], [-1.52, 0.04, 1.0], [-1.5, 0.07, 0.8]], [0.028, 0.028], jet, { f: 'rubber' }), ...flat7([-1.46, 0.095, 0.58], 170), tube([[0.82, 0.14, 1.5], [0.96, 0.04, 1.36], [1.4, 0.035, 1.32], [1.5, 0.04, 1.12], [1.48, 0.07, 0.94]], [0.026, 0.026], jet, { f: 'rubber' }), box([0.22, 0.15, 0.28, 0.04], '1c1d21', [1.46, 0.08, 0.78], { f: 'satin' }),
    ],
    joints: [{ label: 'Push in the front door', at: [0, top + 0.078, -0.23], axis: [1, 0, 0], by: 45, press: 1 }, { label: 'Push in the back door', at: [0, top + 0.078, -0.65], axis: [1, 0, 0], by: 45, press: 1 }, { label: 'Press the key', to: [0, -0.03, 0], press: 1 }], view: [-0.42, 0.54],
  };
}

/** Smoky and see-through too: one broad blue door, three grey keys, two pads. */
function supaRetron() {
  const smoke = '5c606c', core = '24262c', blue = '2f66d0', grey = '80848f', W = 1.78, D = 2.0, K = 0.4, top = 0.52, f = D / 2;
  const pad = scout({ rim: smoke, face: '7b7f8a', keys: blue, dpad: '17181c', pills: '26282e', clear: 1, back: core });
  return {
    parts: [
      plan(square(W, D, 0.12), 0.12, '1c1d21', [0, 0.1, 0], { e: 0.02, f: 'satin' }), plan(square(W - 0.05, D - 0.05, K), 0.34, core, [0, 0.32, 0], { e: 0.03, f: 'satin' }), plan(square(W, D, K), top - 0.14, smoke, [0, (top + 0.14) / 2, 0], { e: 0.045, f: 'clear' }), plan(square(W - 0.03, D - 0.03, K), top - 0.16, smoke, [0, (top + 0.14) / 2, 0], { e: 0.04, f: 'clear' }),
      ...ribs(W, D, 0.12, top + 0.01, '34363e', 11), ...corner(W, D, K, 0.13, top, core, '9ba0ad', '6fd0ff'), ...feet(W, D),
      box([W - 0.14, 0.014, 0.42, 0.01], '34363e', [0, top - 0.02, -0.34]), box([1.5, 0.03, 0.24, 0.01], jet, [0, top - 0.004, -0.34]), { ...box([1.44, 0.03, 0.19, 0.01], blue, [0, top + 0.012, -0.34], { f: 'satin' }), j: 0 },
      // Power, eject, reset.
      box([0.26, 0.03, 0.3, 0.01], jet, [-0.6, top - 0.004, 0.2]), box([0.24, 0.09, 0.12, 0.02], grey, [-0.6, top + 0.03, 0.13], { f: 'satin' }), box([0.24, 0.04, 0.13, 0.015], grey, [-0.6, top + 0.012, 0.26], { f: 'satin' }), box([0.6, 0.03, 0.34, 0.01], jet, [0, top - 0.004, 0.2]), { ...box([0.56, 0.09, 0.3, 0.03], grey, [0, top + 0.03, 0.2], { f: 'satin' }), j: 1 }, box([0.26, 0.06, 0.3, 0.02], grey, [0.58, top + 0.012, 0.2], { f: 'satin' }),
      ...port7(-0.5, 0.3, f, '4a4d57', '17181c'), ...port7(0.02, 0.3, f, '4a4d57', '17181c'), ...slots(-f - 0.04, 0.26, [[0.32, 0.2, 0.09], [0.56, 0.11, 0.05], [-0.55, 0.1, 0.06]]), ...jacks(-0.2, 0.26, -f - 0.05),
      ...pose(pad, [-74, 0, 12], [-0.98, 0.13, 1.66]), ...pose(pad, [-74, 0, -10], [0.98, 0.13, 1.7]), tube([[-1.02, 0.14, 1.24], [-1.14, 0.05, 1.12], [-1.42, 0.035, 1.02], [-1.46, 0.04, 0.8], [-1.4, 0.07, 0.62]], [0.028, 0.028], jet, { f: 'rubber' }), ...flat7([-1.36, 0.095, 0.4], 170), tube([[0.94, 0.14, 1.28], [1.08, 0.05, 1.18], [1.4, 0.035, 1.12], [1.46, 0.04, 0.9], [1.4, 0.07, 0.72]], [0.028, 0.028], jet, { f: 'rubber' }), ...flat7([1.36, 0.095, 0.5], 190),
    ],
    joints: [{ label: 'Push in the door', at: [0, top + 0.012, -0.435], axis: [1, 0, 0], by: 45, press: 1 }, { label: 'Press the bar', to: [0, -0.04, 0], press: 1 }], view: [-0.42, 0.52],
  };
}

/** Black, with a great round lid and a red arc along its front. */
function mega() {
  const c = '1e2024', lid = '33353c', red = 'b3202c', blue = '1f56b8', W = 1.84, D = 1.84, K = 0.42, top = 0.46, f = D / 2, R = 0.76;
  const arc = (a, b, r0, r1, n = 22) => [...range(n, (i) => a + (b - a) * i / (n - 1)).map((t) => [r1 * Math.cos(t), r1 * Math.sin(t)]), ...range(n, (i) => b + (a - b) * i / (n - 1)).map((t) => [r0 * Math.cos(t), r0 * Math.sin(t)])];
  return {
    parts: [
      plan(square(W, D, 0.12), 0.1, '15161a', [0, 0.09, 0], { e: 0.02, f: 'satin' }), plan(square(W, D, K), top - 0.12, c, [0, (top + 0.12) / 2, 0], { e: 0.035, f: 'satin' }), ...ribs(W, D, 0.12, top, c, 11), ...corner(W, D, K, 0.12, top, c, '15161a', '6fd0ff'), ...feet(W, D),
      turn([[0, 0], [R, 0, 0.01], [R, 0.03, 0.012], [R - 0.05, 0.05, 0.012], [R - 0.12, 0.05, 0.01], [R - 0.15, 0.036], [0, 0.036]], lid, [0, top - 0.005, -0.04], { f: 'satin' }), cut(arc(-2.5, -1.0, R - 0.135, R - 0.045), 0.014, red, [0, top + 0.044, -0.04], { r: [-90, 0, 0], e: 0.003, f: 'satin' }),
      // The slot with its long lip, across the back of the lid.
      box([1.24, 0.07, 0.26, 0.05], c, [0, top + 0.05, -0.36], { f: 'satin' }), box([1.08, 0.02, 0.12, 0.01], '08090a', [0, top + 0.08, -0.36]), { ...box([1.04, 0.012, 0.05, 0.004], '3a3c44', [0, top + 0.088, -0.33]), j: 0 }, { ...box([1.04, 0.012, 0.05, 0.004], '3a3c44', [0, top + 0.088, -0.39]), j: 1 },
      // Reset on top at the left, power below it in front.
      box([0.22, 0.02, 0.2, 0.01], '08090a', [-0.76, top, 0.73]), box([0.18, 0.05, 0.15, 0.02], '34363d', [-0.76, top + 0.015, 0.73], { f: 'satin' }), box([0.26, 0.13, 0.03, 0.015], '08090a', [-0.68, 0.29, f]), { ...box([0.22, 0.095, 0.05, 0.015], blue, [-0.68, 0.29, f + 0.012], { f: 'satin' }), j: 2 }, ...port9(-0.24, 0.28, f, '08090a'), ...port9(0.18, 0.28, f, '08090a'),
      ...slots(-f - 0.04, 0.26, [[0.3, 0.2, 0.09], [0.54, 0.11, 0.05], [-0.5, 0.1, 0.06]]), ...jacks(-0.22, 0.26, -f - 0.05),
      ...pose(kidney(), [-72, 0, 8], [-0.5, 0.17, 1.6]), tube([[-0.68, 0.12, 1.26], [-0.9, 0.04, 1.12], [-1.3, 0.035, 1.02], [-1.38, 0.04, 0.8], [-1.32, 0.07, 0.6]], [0.03, 0.03], jet, { f: 'rubber' }), ...pose([box([0.36, 0.16, 0.34, 0.04], '17181c', [0, 0, 0], { f: 'satin' }), box([0.29, 0.1, 0.06, 0.01], '34363d', [0, 0, 0.18]), ...range(5, (i) => disc(-0.1 + i * 0.05, 0.02, 0.21, 0.012, 0.01, 'aeb3be'))], [0, 170, 0], [-1.28, 0.09, 0.4]),
    ],
    joints: [{ label: 'Push in the front door', at: [0, top + 0.09, -0.305], axis: [1, 0, 0], by: 50, press: 1 }, { label: 'Push in the back door', at: [0, top + 0.09, -0.415], axis: [1, 0, 0], by: -50, press: 1 }, { label: 'Press the power key', to: [0, 0, -0.02], press: 1 }], view: [-0.42, 0.52],
  };
}

/** Clear amber: grooves over the front of the lid, a dark blue band with bright dashes round the slot, a square stick. */
function seventySeven() {
  const amber = 'f0501a', deep = 'b8330c', navy = '232a5c', teal = '2fb9d0', W = 1.86, D = 2.0, K = 0.42, top = 0.52, f = D / 2;
  // Dashes by a fixed rule, never two on one spot.
  const dashes = (w, d, n, keep) => range(n, (i) => [((i * 0.618) % 1 - 0.5) * w, ((i * 0.377 + 0.13) % 1 - 0.5) * d, 0.05 + ((i * 7) % 5) * 0.022]).filter(([x, z]) => keep(x, z));
  const stickBox = [
    box([0.79, 0.2, 0.89, 0.04], deep, [0, 0.12, 0], { f: 'satin' }), box([0.82, 0.24, 0.92, 0.05], amber, [0, 0.13, 0], { f: 'clear' }), box([0.8, 0.22, 0.9, 0.05], amber, [0, 0.13, 0], { f: 'clear' }), box([0.76, 0.02, 0.86, 0.03], navy, [0, 0.252, 0], { f: 'satin' }),
    ...dashes(0.68, 0.78, 46, (x, z) => Math.hypot(x, z - 0.06) > 0.36).map(([x, z, w]) => box([w, 0.008, 0.024, 0.002], teal, [x, 0.264, z])), ...[-0.28, 0.28].map((x) => cyl([0.075, 0.08, 0.05, 0.015], teal, [x, 0.28, -0.33], { f: 'gloss' })),
    ...range(5, (i) => cyl([0.31 - i * 0.045, 0.33 - i * 0.045, 0.035, 0.012], '1a1b1e', [0, 0.275 + i * 0.028, 0.06], { f: 'rubber' })), { ...cyl([0.085, 0.075, 0.56, 0.03], '1a1b1e', [0, 0.66, 0.06], { f: 'rubber' }), j: 1 }, { ...cyl([0.095, 0.095, 0.04, 0.012], '1a1b1e', [0, 0.92, 0.06], { f: 'rubber' }), j: 1 },
  ];
  return {
    parts: [
      plan(square(W - 0.05, D - 0.05, K), 0.4, deep, [0, 0.29, 0], { e: 0.03, f: 'satin' }), plan(square(W, D, K), top - 0.06, amber, [0, (top + 0.06) / 2, 0], { e: 0.045, f: 'clear' }), plan(square(W - 0.03, D - 0.03, K), top - 0.08, amber, [0, (top + 0.06) / 2, 0], { e: 0.04, f: 'clear' }), plan(square(W - 0.02, D - 0.02, 0.14), 0.05, deep, [0, 0.05, 0], { e: 0.012, f: 'satin' }), ...ribs(W, D, 0.08, top, amber, 10), ...corner(W, D, K, 0.08, top, amber, '2a2c33', silver), ...feet(W, D),
      ...range(12, (i) => box([W - 0.12 - Math.max(0, i - 6) * 0.085, 0.03, 0.05, 0.012], amber, [-Math.max(0, i - 6) * 0.042, top + 0.004, -0.16 + i * 0.088], { f: 'satin' })),
      // The dark band, its dashes, the slot.
      box([W - 0.06, 0.02, 0.66, 0.02], navy, [0, top + 0.004, -0.58], { f: 'satin' }), ...dashes(1.68, 0.58, 90, (x, z) => Math.abs(x) > 0.62 || Math.abs(z) > 0.17).map(([x, z, w]) => box([w, 0.008, 0.024, 0.002], teal, [x, top + 0.016, z - 0.58])), cut(oblong(1.16, 0.28, 0.08), 0.03, amber, [0, top + 0.012, -0.58], { r: [-90, 0, 0], e: 0.01, h: [oblong(1.02, 0.17, 0.05)], f: 'satin' }), box([1.02, 0.014, 0.17, 0.004], '1a0f0c', [0, top + 0.01, -0.58]), box([0.86, 0.02, 0.026, 0.004], 'd9b257', [0, top + 0.012, -0.58], { f: 'metal' }),
      // In front: four square keys, a steel switch, two rocking keys.
      box([0.44, 0.34, 0.03, 0.02], '1a0f0c', [-0.62, 0.29, f]), ...many(2, (r) => range(2, (i) => box([0.18, 0.13, 0.05, 0.015], 'f1f2f4', [-0.72 + i * 0.2, 0.215 + r * 0.15, f + 0.014], { f: 'satin' }))), cyl([0.055, 0.055, 0.03, 0.008], silver, [-0.22, 0.29, f], { r: FACE, f: 'metal' }), { ...cap([0.022, 0.1], silver, [-0.22, 0.33, f + 0.07], { r: [58, 0, 0], f: 'metal' }), j: 0 },
      ...[0.04, 0.34].flatMap((x) => [box([0.2, 0.26, 0.03, 0.012], '1a0f0c', [x, 0.29, f]), box([0.17, 0.09, 0.06, 0.012], 'f1f2f4', [x, 0.35, f + 0.012], { r: [-14, 0, 0], f: 'satin' })]),
      ...slots(-f - 0.04, 0.26, [[0.36, 0.2, 0.09], [0.6, 0.11, 0.05], [-0.5, 0.18, 0.05]]), ...[0.12, -0.06, -0.24].map((x) => cyl([0.045, 0.045, 0.06, 0.01], 'eceef2', [x, 0.26, -f - 0.05], { r: FACE })), ...port9(0, 0, 0, '1a0f0c').map((q) => pose([q], [0, 90, 0], [W / 2, 0.28, -0.1])[0]),
      ...pose(stickBox, [0, -14, 0], [0.62, 0, 1.68]), tube([[0.9, 0.12, 1.32], [1.1, 0.05, 1.22], [1.6, 0.035, 1.5], [1.7, 0.035, 1.95], [1.5, 0.06, 2.2]], [0.028, 0.028], jet, { f: 'rubber' }), box([0.2, 0.14, 0.32, 0.04], '17181c', [1.44, 0.08, 2.34], { r: [0, -30, 0], f: 'satin' }),
    ],
    joints: [{ label: 'Flip the switch', at: [-0.22, 0.29, f], axis: [1, 0, 0], by: 50 }, { label: 'Push the stick', at: [0.62, 0.3, 1.74], axis: [1, 0, -0.4], by: 13, press: 1 }], view: [-0.4, 0.5],
  };
}

/** The one you hold: clear dark red, a grey screen on a black plate, gold rounds under black keys. */
function supaBoy() {
  const red = 'b0182c', heart = '4a0a14', gold = 'd6b878', ink = '1b1c20', F = 0.16;
  const half = [[0, 1.14], [0.9, 1.14], [1.16, 1.06], [1.36, 0.86], [1.44, 0.58], [1.38, 0.3], [1.22, 0.1], [0.98, 0.01], [0.76, 0.02], [0.6, 0.1], [0.5, 0.13], [0, 0.13]];
  const small = (k) => half.map(([x, y]) => [x * k, 0.58 + (y - 0.58) * (k - 0.02)]);
  return {
    parts: [
      cut(even(small(0.98)), F * 1.75, heart, [0, 0, 0], { o: 1, e: 0.06, f: 'satin' }), cut(even(half), F * 2, red, [0, 0, 0], { o: 1, e: 0.08, f: 'clear' }), cut(even(small(0.992)), F * 1.92, red, [0, 0, 0], { o: 1, e: 0.075, f: 'clear' }), tube([[0.66, 1.13, -0.02], [0.98, 1.13, -0.02], [1.22, 1.02, -0.02], [1.38, 0.82, -0.02]], [0.045, 0.04], ink, { m: 1, f: 'gloss' }),
      // The plate with the screen, right across the middle.
      cut(rounded([[-0.66, 0.16, 0.03], [0.66, 0.16, 0.03], [0.66, 1.11, 0.03], [-0.66, 1.11, 0.03]]), 0.03, '24262b', [0, 0, F], { e: 0.008, f: 'satin' }), box([1.14, 0.7, 0.014, 0.02], '8b9094', [0, 0.65, F + 0.018], { f: 'gloss' }), box([1.08, 0.64, 0.008, 0.01], '777c80', [0, 0.65, F + 0.026], { f: 'gloss' }),
      ...[-1, 1].map((s) => cut(oblong(0.15, 0.26, 0.07), 0.02, 'b3266e', [s * 0.79, 0.78, F - 0.02], { e: 0.006, f: 'satin' })),
      disc(-1.06, 0.62, F, 0.24, 0.03, gold, { f: 'satin' }), ...cross(-1.06, 0.62, F + 0.034, 0.32, 0.11, 0.055, ink), disc(1.06, 0.62, F, 0.27, 0.03, gold, { f: 'satin' }),
      ...[-1, 1].map((s) => cut(oblong(0.4, 0.15, 0.074), 0.014, '34363d', [1.06 + s * 0.078, 0.62 - s * 0.078, F + 0.018], { r: [0, 0, 45], e: 0.004 })), ...four(1.06, 0.62, F + 0.036, 0.064, 0.155, ink, 0.05), ...[-0.96, -0.82].map((x) => cut(oblong(0.14, 0.05, 0.024), 0.04, ink, [x, 0.98, F], { r: [0, 0, 48], e: 0.01 })),
      // Two plugs for full-size pads on the face, one at each foot.
      ...[-1, 1].flatMap((s) => [box([0.5, 0.15, 0.05, 0.06], '3a3c44', [s * 0.92, 0.19, F - 0.004], { f: 'satin' }), box([0.42, 0.09, 0.054, 0.035], jet, [s * 0.92, 0.19, F]), ...range(7, (i) => disc(s * 0.92 - 0.15 + i * 0.046 + (i > 3 ? 0.026 : 0), 0.19, F + 0.026, 0.016, 0.01, '8f949f'))]),
      // Behind: the slot along the top, open and empty, and the battery's lid.
      cut(rounded([[-0.74, 0.62, 0.06], [0.74, 0.62, 0.06], [0.7, 1.22, 0.05], [-0.7, 1.22, 0.05]]), 0.05, ink, [0, 0, -0.32], { e: 0.015, f: 'satin' }), cut(rounded([[-0.74, 0.62, 0.06], [0.74, 0.62, 0.06], [0.7, 1.19, 0.05], [-0.7, 1.19, 0.05]]), 0.05, ink, [0, 0, -0.14], { e: 0.015, f: 'satin' }), ...[-1, 1].map((s) => box([0.07, 0.54, 0.2, 0.02], ink, [s * 0.69, 0.9, -0.23], { f: 'satin' })), box([1.44, 0.3, 0.2, 0.03], ink, [0, 0.72, -0.23], { f: 'satin' }), box([1.1, 0.02, 0.05, 0.004], 'd9b257', [0, 0.89, -0.23], { f: 'metal' }),
      box([0.8, 0.26, 0.05, 0.02], heart, [0, 0.36, -F], { f: 'satin' }), ...range(4, (i) => box([0.6, 0.016, 0.014, 0.004], jet, [0, 0.72 + i * 0.07, -0.348])), ...range(3, (i) => box([0.12, 0.03, 0.05, 0.01], ink, [-0.3 + i * 0.3, 1.145, 0.02])),
    ], view: [-0.36, 0.16],
  };
}

/** Five slots under one black glossy hood, sea green and magenta; a square cordless pad and a corded one. */
function retron5() {
  const sea = '1fb8b0', pink = 'd6248c', hood = '15161a', W = 2.2, D = 2.24, top = 0.58, f = D / 2, line = [-0.66, -0.36, -0.08, 0.2, 0.46];
  const wide = [
    cut(rounded([[-0.66, -0.22, 0.12], [-0.3, -0.3, 0.1], [0.3, -0.3, 0.1], [0.66, -0.22, 0.12], [0.68, 0.26, 0.1], [-0.68, 0.26, 0.1]]), 0.2, sea, [0, 0, 0], { e: 0.055, f: 'satin' }), ...stick(-0.4, 0.02, 0.1, { r: 0.13, collar: pink, well: '8d1660', c: pink, post: hood, tall: 0.07 }),
    ...many(2, (r) => range(3, (i) => disc(0.12 + i * 0.15 + r * 0.04, -0.08 + r * 0.14 + i * 0.03, 0.112, 0.055, 0.04, pink))), ...[-0.14, 0, 0.14].map((x) => cut(oblong(0.1, 0.045, 0.02), 0.03, pink, [x, 0.2, 0.108], { e: 0.007 })), box([0.9, 0.3, 0.014, 0.03], hood, [0, 0, -0.1]),
  ];
  return {
    parts: [
      plan(oblong(W, D, 0.24), 0.16, hood, [0, 0.13, 0], { e: 0.03, f: 'gloss' }), plan(oblong(W, D, 0.24), top - 0.19, sea, [0, (top + 0.19) / 2, 0], { e: 0.05, f: 'satin' }), ...[-1, 1].flatMap((s) => [-1, 1].map((t) => cyl([0.1, 0.1, 0.06, 0.01], hood, [s * 0.86, 0.03, t * 0.88]))),
      // The hood, sloping on all four sides.
      plan(rounded([[-0.98, -0.94, 0.14], [0.98, -0.94, 0.14], [0.98, 0.98, 0.14], [-0.98, 0.98, 0.14]]), 0.05, hood, [0, top + 0.01, 0], { e: 0.012, f: 'gloss' }), side([[0.94, top], [0.68, top + 0.15], [-0.74, top + 0.15], [-0.9, top]], 1.72, hood, [0, 0, 0], { e: 0.02, f: 'gloss' }), cut([[-0.95, top], [0.95, top], [0.78, top + 0.15], [-0.78, top + 0.15]], 1.4, hood, [0, 0, -0.03], { e: 0.02, f: 'gloss' }),
      ...line.flatMap((z, i) => { const w = [1.36, 1.46, 1.3, 1.4, 1.2][i]; return [box([w + 0.06, 0.012, 0.13, 0.006], '08090a', [0, top + 0.156, z]), { ...box([w, 0.02, 0.07, 0.006], pink, [0, top + 0.16, z - 0.01], { f: 'satin' }), ...(i === 4 ? { j: 0 } : {}) }]; }), ...range(5, (i) => box([0.07, 0.012, 0.05, 0.01], 'c9ccd4', [0.1 + i * 0.12, top + 0.075, 0.83], { r: [30, 0, 0] })),
      { ...box([0.26, 0.12, 0.05, 0.02], pink, [-0.72, 0.42, f + 0.004], { f: 'satin' }), j: 1 }, ...range(4, (i) => box([0.24, 0.012, 0.012, 0.004], '158a84', [-0.72, 0.31 - i * 0.03, f - 0.002])), box([0.58, 0.1, 0.03, 0.01], hood, [0.42, 0.45, f]), box([0.3, 0.034, 0.036, 0.004], '3a3c44', [0.5, 0.45, f]),
      ...pose([box([0.3, 0.2, 0.03, 0.04], hood, [-0.62, 0, 0]), box([0.34, 0.2, 0.03, 0.04], hood, [0, 0, 0]), box([0.3, 0.2, 0.03, 0.04], hood, [0.6, 0, 0]), ...port9(0, 0, 0.004, '08090a'), ...port7(0.6, 0, 0.004, '08090a')], [0, -90, 0], [-W / 2, 0.38, 0.1]), ...pose([box([0.3, 0.2, 0.03, 0.04], hood, [-0.6, 0, 0]), box([0.34, 0.2, 0.03, 0.04], hood, [0, 0, 0]), ...port9(0, 0, 0.004, '08090a'), ...port7(-0.6, 0, 0.004, '08090a')], [0, 90, 0], [W / 2, 0.38, 0.1]),
      box([1.3, 0.3, 0.06, 0.05], '23a39c', [0, 0.4, -f], { f: 'satin' }), ...slots(-f - 0.03, 0.38, [[0.42, 0.24, 0.05], [0.1, 0.16, 0.08], [-0.26, 0.1, 0.06], [-0.44, 0.12, 0.12]]), cyl([0.04, 0.04, 0.03, 0.01], '8fe0da', [-0.08, 0.38, -f - 0.03], { r: FACE }),
      ...pose(wide, [-72, 0, 8], [-0.82, 0.15, 1.66]), ...pose(scout({ rim: sea, face: '27c2ba', keys: pink, dpad: '3a3c44', pills: '3a3c44' }), [-74, 0, -8], [0.86, 0.13, 1.76]), tube([[0.82, 0.14, 1.34], [1.0, 0.05, 1.24], [1.5, 0.035, 1.2], [1.64, 0.04, 0.96], [1.58, 0.07, 0.76]], [0.028, 0.028], jet, { f: 'rubber' }), ...flat7([1.53, 0.095, 0.54], 190),
    ],
    joints: [{ label: 'Push in a door', at: [0, top + 0.16, 0.415], axis: [1, 0, 0], by: 45, press: 1 }, { label: 'Press the power key', to: [0, 0, -0.02], press: 1 }], view: [-0.42, 0.5],
  };
}

/** Three doors in a row, two broad plugs in front: the case of its HD sister, in sea green and magenta. */
function retron3() {
  const sea = '1fb8b0', pink = 'd6248c', dark = '1c1d21', W = 1.96, D = 2.2, K = 0.42, top = 0.52, f = D / 2;
  return {
    parts: [
      plan(square(W, D, 0.12), 0.12, dark, [0, 0.1, 0], { e: 0.02, f: 'satin' }), plan(square(W, D, K), top - 0.15, sea, [0, (top + 0.15) / 2, 0], { e: 0.04, f: 'satin' }), ...ribs(W, D, 0.15, top + 0.01, sea, 12), ...corner(W, D, K, 0.15, top, sea, dark, silver), ...feet(W, D),
      plan(rounded([[-0.9, -1.0, 0.04], [0.9, -1.0, 0.04], [0.9, 0.16, 0.04], [-0.9, 0.16, 0.04]]), 0.06, dark, [0, top + 0.012, 0], { e: 0.02, f: 'gloss' }),
      ...[-0.78, -0.42, -0.06].flatMap((z, j) => [box([1.52, 0.03, 0.2, 0.012], '08090a', [0, top + 0.036, z]), { ...box([1.44, 0.03, 0.14, 0.01], pink, [0, top + 0.05, z], { f: 'satin' }), j }]),
      // Power and reset, the choice of machine, two broad plugs.
      ...[[-0.72, 0.36], [-0.72, 0.62]].flatMap(([x, z]) => [box([0.26, 0.02, 0.2, 0.01], '08090a', [x, top, z]), box([0.22, 0.07, 0.16, 0.02], dark, [x, top + 0.02, z], { f: 'satin' })]), box([0.3, 0.02, 0.16, 0.01], '08090a', [-0.34, top, 0.62]), { ...box([0.1, 0.06, 0.12, 0.02], pink, [-0.42, top + 0.02, 0.62], { f: 'satin' }), j: 3 },
      ...[-0.56, 0.12].flatMap((x) => [box([0.52, 0.22, 0.04, 0.04], '4a4d57', [x, 0.33, f], { f: 'satin' }), box([0.42, 0.12, 0.05, 0.03], '08090a', [x, 0.33, f + 0.004]), ...range(7, (i) => disc(x - 0.15 + i * 0.046 + (i > 3 ? 0.026 : 0), 0.33, f + 0.03, 0.016, 0.01, '8f949f'))]),
      ...port9(0, 0, 0, '08090a').map((q) => pose([q], [0, 90, 0], [W / 2, 0.32, 0.1])[0]), ...port9(0, 0, 0, '08090a').map((q) => pose([q], [0, 90, 0], [W / 2, 0.32, -0.4])[0]), ...slots(-f - 0.04, 0.3, [[0.5, 0.11, 0.05], [-0.5, 0.12, 0.06]]), ...jacks(-0.14, 0.3, -f - 0.05),
      ...pose(scout({ rim: sea, face: '27c2ba', keys: pink, dpad: '3a3c44', pills: '3a3c44' }), [-74, 0, 12], [-0.96, 0.13, 1.78]), ...pose(kidney({ c: sea, keys: [pink, pink], start: '3a3c44' }), [-72, 0, -10], [1.0, 0.17, 1.8]),
      tube([[-1.0, 0.14, 1.36], [-1.12, 0.05, 1.24], [-1.5, 0.035, 1.12], [-1.54, 0.04, 0.9], [-1.48, 0.07, 0.72]], [0.028, 0.028], jet, { f: 'rubber' }), ...flat7([-1.44, 0.095, 0.5], 170), tube([[0.94, 0.14, 1.36], [1.1, 0.05, 1.24], [1.46, 0.035, 1.14], [1.54, 0.04, 0.92], [1.48, 0.07, 0.72]], [0.028, 0.028], jet, { f: 'rubber' }), box([0.36, 0.16, 0.34, 0.04], '17181c', [1.44, 0.09, 0.5], { r: [0, 10, 0], f: 'satin' }),
    ],
    joints: [...[-0.78, -0.42, -0.06].map((z, i) => ({ label: `Push in door ${i + 1}`, at: [0, top + 0.05, z + 0.07], axis: [1, 0, 0], by: 45, press: 1 })), { label: 'Slide the switch', to: [0.16, 0, 0] }], view: [-0.42, 0.52],
  };
}

const s = (sku) => `g-stoneagegamer-${sku}`;
export default {
  [s('sagretrongxhd')]: gx(),
  [s('sagrtrnhd')]: retron2(),
  [s('sag0megaretron')]: mega(),
  [s('sag0031317o')]: seventySeven(),
  [s('sag008843')]: supaBoy(),
  'g-estarland-63047': supaRetron(),
  'g-estarland-64955': retron5(),
  'g-estarland-77830': retron3(),
};
