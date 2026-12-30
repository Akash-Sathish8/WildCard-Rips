/** More pads for old consoles from Stone Age Gamer, in families: half-moon Genesis pads, bars, bricks, two-grip pads, a joystick, a remote. By eye from product photos; no picture is used, no lettering, and only what is in the box. */
import { blob, box, cut, cyl, FACE, ring, rounded, tube, turn } from '../kit.mjs';
import { captain, cross, disc, even, four, lead, oblong, pose, range, round, scaled, scout, skins } from './estarland-gear.mjs';
import { recolour } from './retro-fighters.mjs';
import { plug9, six, sleeve } from './retro-pads.mjs';

const g = (id) => `g-stoneagegamer-${id}`;
const plan = (pts, h, c, at, o) => cut(pts.map(([x, z]) => [x, -z]), h, c, at, { r: [-90, 0, 0], ...o });
const usbA = (at, r, c = '25262b') => pose([box([0.18, 0.28, 0.09, 0.025], c, [0, 0, 0], { f: 'satin' }), box([0.14, 0.18, 0.055, 0.008], 'c9ccd4', [0, -0.21, 0], { f: 'metal' })], r, at);
/** The NES plug: a stepped grip and a mouth with two corners cut away, seven holes in it. */
const plugNes = (at, r, c = '25262b') => pose([box([0.34, 0.22, 0.2, 0.04], c, [0, 0, 0], { f: 'satin' }), box([0.2, 0.14, 0.15, 0.03], c, [0, 0.16, 0], { f: 'satin' }), ...range(3, (i) => box([0.35, 0.02, 0.21, 0.006], '3d3f47', [0, -0.05 + i * 0.05, 0])),
  cut([[-0.14, -0.08], [0.14, -0.08], [0.14, 0.02], [0.08, 0.08], [-0.08, 0.08], [-0.14, 0.02]], 0.14, '2b2d33', [0, -0.17, 0], { r: [-90, 0, 0], e: 0.012, f: 'satin' }), ...[[-0.07, 0.03], [0, 0.03], [0.07, 0.03], [-0.09, -0.03], [-0.03, -0.03], [0.03, -0.03], [0.09, -0.03]].map(([x, z]) => cyl([0.018, 0.018, 0.01, 0.002], '08090b', [x, -0.238, z]))], r, at);
/** The GameCube plug: a grip, then a bright round mouth. */
const plugGc = (at, r, c) => pose([cyl([0.1, 0.085, 0.3, 0.02], c, [0, 0, 0], { f: 'satin' }), box([0.13, 0.26, 0.05, 0.015], c, [0, 0, 0.085], { f: 'satin' }), cyl([0.082, 0.082, 0.12, 0.008], 'b9bdc8', [0, -0.2, 0], { f: 'metal' }), cyl([0.066, 0.066, 0.01, 0.002], '17181b', [0, -0.259, 0])], r, at);
/** A lead out of the top, over and down at the right. `y` is where it leaves the shell. */
const over = (y, c = '25262b', [x, low] = [1.52, 0]) => lead([[0, y - 0.02, 0], [0, y + 0.2, 0], [0.04, y + 0.34, -0.05], [0.42, y + 0.44, -0.2], [x - 0.5, y + 0.26, -0.34], [x - 0.08, y - 0.22, -0.34], [x, low, -0.3]], c, 0.03);
const stick = (x, y, z, { r = 0.13, post = '34363d', c = '8b8f99', collar } = {}, j = 0) => [
  ...(collar ? [turn([[r * 1.25, 0], [r * 1.75, 0, 0.02], [r * 1.65, 0.04, 0.02], [r * 1.3, 0.04, 0.01]], collar, [x, y, z - 0.006], { r: FACE, f: 'satin' })] : []), disc(x, y, z + 0.004, r * 1.3, 0.012, '17181b', { f: 'matte' }),
  { ...cyl([r * 0.5, r * 0.6, 0.12, 0.01], post, [x, y, z + 0.06], { r: FACE }), j }, { ...turn([[0, 0], [r * 0.9, 0, 0.012], [r, 0.025, 0.014], [r * 0.94, 0.05, 0.012], [r * 0.62, 0.04], [0, 0.034]], c, [x, y, z + 0.11], { r: FACE, f: 'rubber' }), j },
];
const lean = (x, y, z, label = 'Tilt the stick') => ({ label, at: [x, y, z], axis: [1, -0.5, 0], by: 16, press: 1 });
/** A bean-shaped key bowed round a big one. */
const bean = ([ax, ay], R, a, b, z, t, c) => tube(range(5, (i) => { const q = ((a + ((b - a) * i) / 4) * Math.PI) / 180; return [ax + R * Math.cos(q), ay + R * Math.sin(q), z]; }), [t, t], c, { f: 'gloss' });

/* ---------- Half moons for the Genesis. ---------- */
const MOON = [[0, 0.64], [0.35, 0.615], [0.7, 0.49], [1.0, 0.21], [1.18, -0.14], [1.2, -0.43], [1.06, -0.63], [0.82, -0.62], [0.52, -0.43], [0.25, -0.33], [0, -0.31]];
const BIG = [[0, 0.68], [0.4, 0.665], [0.8, 0.52], [1.08, 0.22], [1.21, -0.18], [1.18, -0.54], [1.0, -0.72], [0.79, -0.68], [0.62, -0.44], [0.38, -0.27], [0, -0.24]];
function moon({ half = MOON, c = '2b2c32', f = 'satin', clear, well = '17181b', key = '3a3c44', small = key, pad = key, start = '5b5f6a', startAt = [0, 0.12], mode, shoulder, usb, plate, field, ringed, view = [-0.32, 0.18] }) {
  const F = 0.16, z = F + 0.004, [dx, dy] = [-0.68, 0.0], y = half[0][1];
  return {
    parts: [
      ...(clear ? [...skins(half, F, c, clear[0], clear[1], [0, 0.05]), cut(oblong(0.62, 0.42, 0.06, [0, 0.1]), 0.03, clear[2], [0, 0, 0.09], { e: 0.006, f: 'satin' }), ...[[0.3, 0.46], [0.98, -0.4]].map(([x, v]) => cyl([0.035, 0.035, F * 1.7, 0.006], clear[2], [x, v, 0], { r: FACE, m: 1 }))]
        : [cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.1, f }), cut(even(scaled(half, 1.003, [0, 0], 1.005)), 0.014, '17181b', [0, 0, -0.02], { o: 1, e: 0.003, f: 'satin' })]),
      ...(field ? [cut(field === 'round' ? round(0.44, 32, [0.68, 0.1]) : rounded([[0.27, 0.05, 0.1], [0.5, -0.27, 0.1], [1.0, -0.12, 0.12], [1.06, 0.12, 0.1], [0.84, 0.42, 0.1], [0.42, 0.3, 0.1]]), 0.014, well, [0, 0, z], { e: 0.004, f: 'gloss' })] : []),
      ...(plate ? [cut(rounded([[-0.3, 0.42, 0.03], [0.3, 0.42, 0.03], [0.26, 0.6, 0.03], [-0.26, 0.6, 0.03]]), 0.012, plate, [0, 0, z - 0.012], { e: 0.004, f: 'satin' })] : []),
      turn([[0, 0], [0.26, 0, 0.01], [0.32, 0.03, 0.02], [0.36, 0.015, 0.01], [0.365, -0.03]], well, [dx, dy, z], { r: FACE, f: 'satin' }), ...(ringed ? [ring([0.375, 0.01], '4a4d57', [dx, dy, z + 0.004])] : []),
      ...cross(dx, dy, z + 0.05, 0.44, 0.15, 0.07, pad), disc(dx, dy, z + 0.087, 0.045, 0.006, '1b1c20'),
      box([0.19, 0.075, 0.05, 0.024], '17181b', [...startAt, z], { f: 'satin' }), box([0.16, 0.05, 0.06, 0.022], start, [...startAt, z + 0.015], { f: 'satin' }), ...(mode ? [disc(0, startAt[1] - 0.2, z + 0.012, 0.05, 0.04, key, { f: 'satin' })] : []),
      ...six([[0.42, 0.13], [0.59, 0.27], [0.79, 0.31], [0.54, -0.11], [0.74, 0.02], [0.96, 0.07]], z, [0.075, 0.1], key).map((q, i) => (i < 6 && i % 2 ? { ...q, c: small } : q)),
      ...(shoulder ? [tube([[0.42, 0.59, -0.03], [0.64, 0.5, -0.03], [0.84, 0.36, -0.035]], [0.06, 0.045], shoulder, { m: 1, f: 'satin', w: 1.3 })] : []),
      ...sleeve(y - 0.04), over(y - 0.02), ...(usb ? usbA([1.52, -0.14, -0.3], [0, 0, 4]) : plug9([1.52, -0.26, -0.3], [0, 0, 4], '25262b')),
    ],
    view,
  };
}

/* ---------- Bars with round ends. ---------- */
/** Legacy16: four hollow keys on two slanted bands. With `sticks`, the wireless one: two sticks and a receiver for the console. */
function legacy16({ c, seam, key, pad, dish, band, pill, sticks, foot }) {
  const F = 0.15, z = F + 0.004, H = 1.02, [L, R] = [-0.7, 0.7];
  return {
    parts: [
      cut(oblong(2.42, H, 0.5), F * 2, c, [0, 0, 0], { e: 0.07, f: 'satin' }), cut(oblong(2.43, H + 0.01, 0.505), 0.014, seam, [0, 0, -0.01], { e: 0.003, f: 'satin' }),
      ...[1, -1].map((s) => cut(oblong(0.95, 0.07, 0.03), F * 2 + 0.02, c, [0, s * (H / 2 - 0.02), 0], { e: 0.02, f: 'satin' })), box([0.9, 0.012, 0.012, 0.004], seam, [0, H / 2 - 0.075, z]), box([0.9, 0.012, 0.012, 0.004], seam, [0, -H / 2 + 0.075, z]),
      disc(L, 0.03, z + 0.002, 0.32, 0.014, dish, { f: 'satin' }), ...cross(L, 0.03, z + 0.035, 0.42, 0.15, 0.07, pad), disc(L, 0.03, z + 0.072, 0.045, 0.006, seam),
      ...[1, -1].map((s) => cut(oblong(0.5, 0.22, 0.108), 0.014, band, [R + s * 0.1, 0.03 - s * 0.1, z], { r: [0, 0, 45], e: 0.004, f: 'satin' })),
      ...[[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b]) => turn([[0, 0], [0.09, 0, 0.008], [0.094, 0.055, 0.012], [0.07, 0.058, 0.006], [0, 0.044]], key, [R + a * 0.2, 0.03 + b * 0.2, z + 0.006], { r: FACE, f: 'satin' })),
      ...[-0.15, 0.15].map((x) => box([0.2, 0.066, 0.05, 0.024], pill, [x, sticks ? 0.12 : -0.17, z + 0.012], { f: 'satin' })), ...[-0.3, 0.3].map((x) => disc(x, sticks ? 0.3 : 0.27, z + 0.004, 0.036, 0.014, seam, { f: 'satin' })),
      tube([[0.52, 0.5, -0.04], [0.78, 0.49, -0.04], [1.0, 0.38, -0.04], [1.12, 0.24, -0.04]], [0.07, 0.05], c, { m: 1, f: 'gloss', w: 1.4 }),
      ...(sticks ? [
        ...stick(-0.25, -0.2, z, { c: '4a4d55', collar: '34363d' }, 0), ...stick(0.25, -0.2, z, { c: '4a4d55', collar: '34363d' }, 1), box([0.014, 0.04, 0.012, 0.003], '7dea6e', [0, -0.05, z], { f: 'glow' }),
        // The receiver for the console, stood in front of its corner.
        ...pose([cut(oblong(0.7, 0.5, 0.03), 0.18, foot, [0, 0, 0], { e: 0.02, f: 'satin' }), cut(oblong(0.6, 0.14, 0.05), 0.15, foot, [0, 0.3, 0], { e: 0.02, f: 'satin' }), ...[-0.14, 0.14].map((x) => box([0.025, 0.26, 0.012, 0.004], '4a4d55', [x, 0.02, 0.09])), box([0.28, 0.02, 0.012, 0.004], '4a4d55', [0, -0.12, 0.09]), disc(0.24, -0.18, 0.092, 0.026, 0.012, 'e0372f')], [0, 0, 0], [0, -0.98, 0]),
      ] : [...sleeve(H / 2, '34363d'), over(H / 2 + 0.02, '34363d', [1.6, -0.02]), ...usbA([1.6, -0.16, -0.3], [0, 0, 4], '34363d')]),
    ],
    ...(sticks ? { joints: [lean(-0.25, -0.2, z), lean(0.25, -0.2, z, 'Tilt the right stick')] } : {}), view: [-0.32, 0.2],
  };
}

/** Old Skool's digital GameCube pad: a black dog bone, the green key ringed by a red one, two pale beans and a blue one. */
function digitalGc() {
  const half = [[0, 0.42], [0.3, 0.43], [0.6, 0.52], [0.92, 0.49], [1.17, 0.28], [1.24, -0.02], [1.15, -0.32], [0.9, -0.52], [0.62, -0.5], [0.34, -0.35], [0, -0.33]], F = 0.15, z = F + 0.004, c = '2b2c32', A = [0.72, -0.05], pale = 'b9c4e2';
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.09, f: 'satin' }), cut(even(scaled(half, 1.003, [0, 0], 1.006)), 0.014, '17181b', [0, 0, -0.02], { o: 1, e: 0.003 }), ring([0.4, 0.008], '17181b', [A[0], A[1] + 0.02, z]), ring([0.34, 0.008], '17181b', [-0.7, 0, z]),
      ...cross(-0.7, 0, z + 0.035, 0.42, 0.145, 0.075, 'd9dbe2'), disc(-0.7, 0, z + 0.075, 0.045, 0.006, 'b9bcc6'),
      disc(...A, z + 0.04, 0.145, 0.09, '1fa884'), disc(0.42, -0.17, z + 0.03, 0.085, 0.07, 'e0433c'), bean(A, 0.28, 72, 118, z + 0.03, 0.064, pale), bean(A, 0.28, -12, 34, z + 0.03, 0.064, pale), disc(0.36, 0.2, z + 0.026, 0.07, 0.06, '2f55d8'),
      ...[-0.13, 0.09].map((x) => cut(oblong(0.2, 0.066, 0.032), 0.05, '43454e', [x, -0.1, z + 0.012], { r: [0, 0, 32], e: 0.014, f: 'rubber' })),
      tube([[0.42, 0.45, -0.04], [0.68, 0.51, -0.04], [0.94, 0.46, -0.04], [1.1, 0.33, -0.04]], [0.06, 0.045], 'c9ccd6', { m: 1, f: 'gloss', w: 1.4 }),
      ...sleeve(0.4), over(0.42, '25262b', [1.6, 0.02]), ...plugGc([1.6, -0.18, -0.3], [0, 0, 5], '2f3037'),
    ],
    view: [-0.32, 0.2],
  };
}

/* ---------- Bricks. ---------- */
/** Cadet: a pale brick with one corner cut, a black face, two red keys in pale rings, a crimson flash. */
function cadet() {
  const W = 2.4, H = 1.0, F = 0.16, z = F + 0.004, c = 'd3d1cd', lo = 'aeaca8', k = '202126';
  const outline = (d) => rounded([[-W / 2 + 0.24, -H / 2 + d, 0.03], [W / 2 - d, -H / 2 + d, 0.06], [W / 2 - d, H / 2 - d, 0.06], [-W / 2 + d, H / 2 - d, 0.06], [-W / 2 + d, -H / 2 + 0.24, 0.03]]);
  return {
    parts: [
      cut(outline(0), F * 2, c, [0, 0, 0], { e: 0.03, f: 'satin' }), cut(outline(-0.004), 0.014, lo, [0, 0, -0.02], { e: 0.003 }), cut(outline(0.09), 0.014, k, [0, 0, z], { e: 0.004, f: 'satin' }),
      cut([[0.42, 0.4], [1.1, 0.4], [1.1, 0.2], [0.6, 0.2]].reverse(), 0.008, 'a81f45', [0, 0, z + 0.008], { e: 0.002, f: 'satin' }),
      ...cross(-0.72, -0.04, z + 0.008, 0.5, 0.2, 0.012, c), ...cross(-0.72, -0.04, z + 0.035, 0.44, 0.145, 0.07, '34363d'), disc(-0.72, -0.04, z + 0.073, 0.04, 0.006, '1b1c20'),
      ...[-0.17, 0.13].flatMap((x) => [box([0.25, 0.12, 0.02, 0.05], c, [x, -0.14, z + 0.006], { f: 'satin' }), box([0.18, 0.056, 0.04, 0.024], '43454e', [x, -0.14, z + 0.02], { f: 'rubber' })]),
      ...[0.55, 0.88].flatMap((x) => [ring([0.128, 0.018], c, [x, -0.12, z + 0.012]), disc(x, -0.12, z + 0.03, 0.105, 0.06, 'c2264c')]),
      ...sleeve(H / 2 - 0.02), over(H / 2, '25262b', [1.6, 0.0]), ...plugNes([1.6, -0.24, -0.3], [0, 0, 5]),
    ],
    view: [-0.32, 0.2],
  };
}
/** XYAB's Premier: a square grey brick, stripes down the middle of its black face, two red keys in pale squares. */
function premier() {
  const W = 2.44, H = 1.04, F = 0.16, z = F + 0.004, c = 'b9b7b6', k = '202126', bar = '7d7f88';
  return {
    parts: [
      cut(oblong(W, H, 0.025), F * 2, c, [0, 0, 0], { e: 0.02, f: 'satin' }), cut(oblong(W + 0.006, H + 0.006, 0.027), 0.014, '7d7c80', [0, 0, -0.02], { e: 0.003 }), cut(oblong(W - 0.16, H - 0.24, 0.03, [0, -0.05]), 0.014, k, [0, 0, z], { e: 0.004, f: 'satin' }),
      ...[0.26, 0.13].map((y) => box([0.66, 0.09, 0.008, 0.02], bar, [-0.05, y, z + 0.008])), box([0.66, 0.09, 0.008, 0.02], '5b6ea8', [-0.05, 0.0, z + 0.008]), cut(oblong(0.66, 0.2, 0.05), 0.012, 'c9c7c6', [-0.05, -0.2, z + 0.007], { e: 0.003, f: 'satin' }), box([0.66, 0.05, 0.008, 0.015], bar, [-0.05, -0.38, z + 0.008]),
      ...[-0.2, 0.1].map((x) => box([0.17, 0.056, 0.04, 0.024], '34363d', [x, -0.2, z + 0.022], { f: 'rubber' })),
      ...cross(-0.78, -0.08, z + 0.008, 0.5, 0.2, 0.012, 'c9c7c6'), ...cross(-0.78, -0.08, z + 0.035, 0.44, 0.145, 0.07, '34363d'), disc(-0.78, -0.08, z + 0.073, 0.04, 0.006, '1b1c20'),
      ...[0.53, 0.88].flatMap((x) => [box([0.3, 0.3, 0.012, 0.02], 'c9c7c6', [x, -0.2, z + 0.008], { f: 'satin' }), disc(x, -0.2, z + 0.03, 0.11, 0.06, 'e0382f')]),
      ...sleeve(H / 2 - 0.02), over(H / 2, '25262b', [1.62, 0.0]), ...plugNes([1.62, -0.24, -0.3], [0, 0, 5]),
    ],
    view: [-0.32, 0.2],
  };
}
/** Origin8: a soft-cornered brick, two pink keys, small ones above; its two receivers in front. */
function origin8({ c = 'cfcdc6', lo = 'b3b1aa', k = '34363d', keys: pink = 'b8325c', small = 'dedcd6', face, pad = k } = {}) {
  const W = 2.4, H = 1.02, F = 0.15, z = F + 0.004;
  return {
    parts: [
      cut(oblong(W, H, 0.17), F * 2, c, [0, 0, 0], { e: 0.05, f: 'satin' }), cut(oblong(W + 0.008, H + 0.008, 0.172), 0.014, lo, [0, 0, -0.01], { e: 0.003 }), cut(oblong(0.8, 0.07, 0.03), F * 2 + 0.02, c, [0, H / 2 - 0.02, 0], { e: 0.02, f: 'satin' }), ...(face ? [cut(oblong(W - 0.16, H - 0.18, 0.09), 0.012, face, [0, -0.02, z - 0.003], { e: 0.003, f: 'satin' })] : []),
      ...cross(-0.76, -0.02, z + 0.035, 0.46, 0.155, 0.07, pad), disc(-0.76, -0.02, z + 0.073, 0.045, 0.006, '1b1c20'),
      ...[-0.22, 0.14].flatMap((x) => [disc(x, 0.13, z + 0.012, 0.075, 0.04, small, { f: 'satin' }), ring([0.085, 0.008], lo, [x, 0.13, z + 0.002]), box([0.2, 0.08, 0.05, 0.028], k, [x, -0.16, z + 0.014], { f: 'satin' })]),
      ...[0.56, 0.9].flatMap((x) => [ring([0.135, 0.01], lo, [x, -0.13, z + 0.002]), disc(x, -0.13, z + 0.03, 0.12, 0.06, pink), disc(x === 0.56 ? 0.56 : 0.9, 0.17, z + 0.01, 0.05, 0.035, small, { f: 'satin' })]), ...[0.2, 0.12].map((y) => disc(0.73, y, z + 0.002, 0.016, 0.01, '7d7f88')), ...range(3, (i) => box([0.012, 0.05, 0.008, 0.003], '7d7f88', [-0.04 + i * 0.035, -0.38, z])),
      ...[-1, 1].map((s) => box([0.42, 0.06, 0.2, 0.025], lo, [s * 0.82, H / 2 + 0.005, 0], { f: 'satin' })),
      // For the console, and for a USB port.
      ...plugNes([-0.3, -0.88, 0], [0, 0, 180], '34363d'), ...usbA([0.34, -0.94, 0], [0, 0, 180], '34363d'),
    ],
    view: [-0.32, 0.2],
  };
}
/** Old Skool's TurboGrafx pad: a black brick, a half disc raised at the top, two switches over two round keys. */
function pgsTurbo() {
  const W = 2.4, H = 1.0, F = 0.17, z = F + 0.004, c = '2b2c32', lo = '1b1c20', pad = '6b6e78';
  const d8 = (at, r, k = 1) => pose([cyl([0.12 * k, 0.1 * k, 0.34 * k, 0.02], '25262b', [0, 0, 0], { f: 'satin' }), ...range(4, (i) => cyl([0.122 * k, 0.122 * k, 0.02, 0.004], '3d3f47', [0, (-0.06 + i * 0.05) * k, 0])), cyl([0.1 * k, 0.1 * k, 0.12 * k, 0.008], 'b9bdc8', [0, -0.22 * k, 0], { f: 'metal' }), cyl([0.08 * k, 0.08 * k, 0.01, 0.002], '17181b', [0, -0.279 * k, 0]), ...round(0.05 * k, 7).map(([x, q]) => cyl([0.01, 0.01, 0.012, 0.002], 'd5d8df', [x, -0.281 * k, q]))], r, at);
  return {
    parts: [
      cut(rounded([[-W / 2, -H / 2, 0.14], [W / 2, -H / 2, 0.14], [W / 2, H / 2, 0.07], [-W / 2, H / 2, 0.07]]), F * 2, c, [0, 0, 0], { e: 0.035, f: 'satin' }), cut(oblong(0.92, 0.12, 0.05), F * 2 + 0.05, c, [0, H / 2 + 0.01, 0], { e: 0.03, f: 'satin' }),
      cut([[-0.44, 0.5], ...range(17, (i) => { const a = Math.PI + (i / 16) * Math.PI; return [0.44 * Math.cos(a), 0.36 + 0.44 * Math.sin(a)]; }), [0.44, 0.5]], 0.05, c, [0, 0, z + 0.01], { e: 0.02, f: 'satin' }),
      turn([[0, 0], [0.24, 0, 0.01], [0.29, 0.02, 0.02], [0.31, -0.02]], lo, [-0.84, -0.13, z], { r: FACE, f: 'satin' }), disc(-0.84, -0.13, z + 0.02, 0.2, 0.03, pad, { f: 'satin' }), ...cross(-0.84, -0.13, z + 0.045, 0.42, 0.14, 0.05, pad), disc(-0.84, -0.13, z + 0.073, 0.035, 0.006, '4a4d55'),
      cut(oblong(0.62, 0.72, 0.05, [0.83, -0.04]), 0.012, lo, [0, 0, z], { e: 0.003, f: 'satin' }), ...[0.67, 0.99].flatMap((x) => [disc(x, -0.23, z + 0.03, 0.11, 0.06, pad), box([0.06, 0.17, 0.014, 0.01], '08090b', [x, 0.17, z + 0.006]), box([0.05, 0.07, 0.05, 0.01], pad, [x, 0.2, z + 0.02])]), ...range(9, (i) => disc(0.79 + (i % 3) * 0.04, 0.11 + Math.floor(i / 3) * 0.05, z + 0.008, 0.01, 0.01, 'e0372f')), ...[0.67, 0.99].map((x) => box([0.02, 0.07, 0.01, 0.003], 'e8b62f', [x, 0.0, z + 0.006])),
      ...[-0.12, 0.17].map((x) => box([0.18, 0.06, 0.05, 0.024], pad, [x, -0.3, z + 0.012], { f: 'rubber' })),
      ...sleeve(H / 2 + 0.04), over(H / 2 + 0.06, '25262b', [1.62, 0.0]), ...d8([1.62, -0.2, -0.3], [0, 0, 5]),
      // The short lead for a PC Engine, laid in front.
      ...d8([-0.62, -0.92, 0.1], [0, 0, 90], 0.8), lead([[-0.5, -0.92, 0.1], [-0.2, -0.93, 0.12], [0.1, -0.86, 0.14], [0.42, -0.93, 0.12], [0.6, -0.92, 0.1]], '25262b', 0.028), ...d8([0.72, -0.92, 0.1], [0, 0, -90], 0.8).slice(0, 5), cyl([0.09, 0.09, 0.1, 0.01], '2b2d33', [0.9, -0.92, 0.1], { r: [0, 0, 90], f: 'satin' }), cyl([0.065, 0.065, 0.01, 0.002], '08090b', [0.952, -0.92, 0.1], { r: [0, 0, 90] }),
    ],
    view: [-0.32, 0.2],
  };
}

/* ---------- Two grips. ---------- */
/** Admiral: a broad N64 pad on two long grips, stick over cross at the left; its receiver, with a bay for a pack, stands between them. */
function admiral({ c = '2f3037', clear } = {}) {
  const half = [[0, 0.8], [0.4, 0.81], [0.78, 0.7], [1.02, 0.42], [1.1, 0.05], [1.14, -0.42], [1.1, -0.86], [0.99, -1.04], [0.86, -0.94], [0.76, -0.62], [0.62, -0.36], [0.36, -0.26], [0, -0.25]], F = 0.17, z = F + 0.004, [sx, sy] = [-0.66, 0.36], see = { f: clear ? 'clear' : 'satin' };
  return {
    parts: [
      ...(clear ? [...skins(half, F, c, clear, null, [0, 0.2]), blob([0.145, 0.47, 0.145, 2.3, 1.3, 1.25], clear, [0.94, -0.48, -0.1], { m: 1, r: [0, 0, 6], f: 'satin' })] : [cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.09, f: 'satin' })]), cut(even(scaled(half, 1.003, [0, 0], 1.004)), 0.014, clear ?? '17181b', [0, 0, -0.02], { o: 1, e: 0.003 }), blob([0.17, 0.5, 0.17, 2.3, 1.3, 1.25], c, [0.94, -0.48, -0.1], { m: 1, r: [0, 0, 6], ...see }),
      ...range(9, (i) => box([0.05, 0.03, 0.24, 0.01], '43454e', [-0.32 + i * 0.08, 0.8, 0])), tube([[0.44, 0.8, -0.03], [0.7, 0.74, -0.03], [0.92, 0.57, -0.035]], [0.06, 0.045], '43454e', { m: 1, f: 'satin', w: 1.3 }),
      ...stick(sx, sy, z, { r: 0.14, c: 'aeb3be', collar: '43454e', post: '8b9099' }), cut(round(0.2, 8, [0, 0], Math.PI / 8), 0.016, '1b1c20', [sx, sy, z + 0.012], { e: 0.004 }),
      ...cross(-0.34, 0.0, z + 0.03, 0.36, 0.125, 0.06, '6b6e78'), disc(-0.34, 0, z + 0.063, 0.036, 0.006, '43454e'), disc(0.03, 0.36, z + 0.02, 0.078, 0.05, 'e0372f'), disc(0.22, 0.12, z + 0.02, 0.085, 0.06, '22a35f'), disc(0.42, -0.06, z + 0.02, 0.085, 0.06, '2f66d8'), ...four(0.7, 0.3, z + 0.02, 0.07, 0.15, 'f2c02e', 0.06), disc(0.02, -0.15, z + 0.004, 0.018, 0.012, 'cfe4ff', { f: 'glow' }),
      // The receiver.
      ...pose([box([0.44, 0.1, 0.3, 0.02], c, [0, -0.32, 0], { f: 'satin' }), box([0.44, 0.1, 0.3, 0.02], c, [0, 0.3, 0], { f: 'satin' }), box([0.08, 0.7, 0.3, 0.02], c, [0.18, 0, 0], { f: 'satin' }), box([0.06, 0.24, 0.3, 0.02], c, [-0.19, 0.2, 0], { f: 'satin' }), box([0.4, 0.6, 0.05, 0.01], '43454e', [0, 0, -0.12]), box([0.05, 0.5, 0.2, 0.01], '43454e', [0.03, 0, 0]), cyl([0.09, 0.1, 0.2, 0.02], '1b1c20', [0.3, -0.2, 0], { r: [0, 0, 90], f: 'satin' })], [0, -14, 0], [0, -0.78, 0.08]),
    ],
    joints: [lean(sx, sy, z)], view: [-0.32, 0.18],
  };
}
/** A GameCube pad on two long grips. Wired, or (`air`) the silver Falcon. */
function gcPad({ c, deep, cord = '25262b', stickC = 'aeb3be', air }) {
  const half = [[0, 0.52], [0.34, 0.55], [0.72, 0.64], [1.02, 0.5], [1.2, 0.16], [1.26, -0.34], [1.2, -0.84], [1.04, -1.02], [0.88, -0.86], [0.78, -0.5], [0.62, -0.3], [0.34, -0.27], [0, -0.24]], F = 0.18, z = F + 0.004, A = [0.7, 0.2], [sx, sy, cx, cy] = [-0.7, 0.24, 0.36, -0.08], pale = air ? 'd3d6dd' : '9a9da8', yellow = 'f2b92e';
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.1, f: air ? 'gloss' : 'satin' }), cut(even(scaled(half, 1.003, [0, 0], 1.004)), 0.014, deep, [0, 0, -0.03], { o: 1, e: 0.003 }), blob([0.21, 0.52, 0.2, 2.3, 1.3, 1.25], c, [1.03, -0.42, -0.1], { m: 1, r: [0, 0, 6], f: air ? 'gloss' : 'satin' }),
      ring([0.44, 0.01], deep, [0.68, 0.18, z - 0.002]), ring([0.3, 0.01], deep, [sx, sy, z - 0.002]),
      ...stick(sx, sy, z, { r: 0.145, c: stickC, collar: deep, post: '8b9099' }), cut(round(0.2, 8, [0, 0], Math.PI / 8), 0.014, '1b1c20', [sx, sy, z + 0.012], { e: 0.004 }),
      ...cross(-0.36, -0.08, z + 0.03, 0.32, 0.11, 0.06, pale), disc(cx, cy, z + 0.004, 0.17, 0.014, deep, { f: 'satin' }), { ...cyl([0.05, 0.07, 0.1, 0.01], yellow, [cx, cy, z + 0.05], { r: FACE }), j: 1 }, { ...(air ? cut(round(0.13, 6), 0.05, yellow, [cx, cy, z + 0.11], { e: 0.014, f: 'gloss' }) : disc(cx, cy, z + 0.11, 0.12, 0.05, yellow)), j: 1 },
      disc(...A, z + 0.035, 0.135, 0.08, '1fa884'), disc(0.44, 0.13, z + 0.025, 0.075, 0.06, 'd8323c'), bean(A, 0.26, 78, 128, z + 0.028, 0.06, pale), bean(A, 0.26, -14, 34, z + 0.028, 0.06, pale), disc(0, 0.19, z + 0.012, 0.05, 0.035, pale),
      tube([[0.46, 0.6, -0.05], [0.72, 0.66, -0.05], [0.96, 0.55, -0.055]], [0.08, 0.06], air ? 'b9bdc8' : c, { m: 1, f: 'gloss', w: 1.4 }), tube([[0.5, 0.61, 0.07], [0.72, 0.66, 0.07], [0.88, 0.6, 0.06]], [0.045, 0.036], '4a48c0', { f: 'gloss' }),
      ...(air ? [disc(0, 0.37, z + 0.002, 0.03, 0.012, 'f28a2c', { f: 'glow' }), box([0.09, 0.05, 0.02, 0.01], '25262b', [0, -0.08, z])]
        : [...sleeve(0.48, cord), over(0.5, cord, [1.66, 0.0]), ...plugGc([1.66, -0.2, -0.3], [0, 0, 5], cord)]),
    ],
    joints: [lean(sx, sy, z), lean(cx, cy, z, 'Tilt the right stick')], view: [-0.32, 0.18],
  };
}

/* ---------- A joystick, a remote, a memory card. ---------- */
/** Trooper for the 2600: a brown box, a maroon top with striped corners, a boot of rings, a six-sided stick, two round keys at the back. */
function trooper() {
  const c = '3a2c28', top = '5a1d1c', S = 0.95, H = 0.5, hex = (r) => range(6, (i) => [r * Math.cos((i * Math.PI) / 3), r * Math.sin((i * Math.PI) / 3)]);
  const stripes = (s) => ['e8622c', 'd8323c', 'd8323c', '56b8a4'].map((k, i) => { const u = 0.98 - i * 0.12; return plan([[s * (S - 0.12), s * (u - 0.23)], [s * (S - 0.12), s * (u - 0.31)], [s * (u - 0.31), s * (S - 0.12)], [s * (u - 0.23), s * (S - 0.12)]], 0.008, k, [0, H + 0.014, 0], { e: 0.001, f: 'satin' }); });
  return {
    parts: [
      plan(rounded([[-S, -S, 0.09], [S, -S, 0.09], [S, S, 0.09], [-S, S, 0.09]]), H, c, [0, H / 2, 0], { e: 0.04, f: 'satin' }), plan(rounded([[-S + 0.1, -S + 0.34, 0.05], [-S + 0.34, -S + 0.1, 0.05], [S - 0.34, -S + 0.1, 0.05], [S - 0.1, -S + 0.34, 0.05], [S - 0.1, S - 0.1, 0.05], [-S + 0.1, S - 0.1, 0.05]]), 0.014, top, [0, H + 0.004, 0], { e: 0.004, f: 'satin' }),
      ...stripes(1).slice(0, 4), ...stripes(1).map((q) => ({ ...q, p: q.p.map(([x, y]) => [-x, y]).reverse() })),
      turn([[0, 0], [0.56, 0, 0.01], [0.56, 0.03, 0.012], [0.48, 0.035], [0.47, 0.075, 0.012], [0.4, 0.08], [0.39, 0.115, 0.012], [0.32, 0.12], [0.31, 0.155, 0.012], [0.25, 0.16], [0.24, 0.195, 0.012], [0, 0.2]], '33262a', [0, H + 0.01, 0], { f: 'rubber' }),
      { ...plan(hex(0.17), 1.05, '4a3834', [0, H + 0.72, 0], { e: 0.03, f: 'satin' }), j: 0 }, { ...cyl([0.03, 0.03, 0.012, 0.004], '2a1f1c', [0, H + 1.248, 0]), j: 0 },
      ...[-1, 1].flatMap((s) => [ring([0.155, 0.014], '231a18', [s * 0.7, H + 0.012, -0.7], { r: FACE }), { ...cyl([0.13, 0.14, 0.09, 0.024], '3a2c28', [s * 0.7, H + 0.045, -0.7], { f: 'satin' }) }]),
      ...range(11, (i) => box([0.04, 0.12, 0.04, 0.01], '4a3834', [(i - 5) * 0.075, H - 0.07, -S], { f: 'satin' })),
      lead([[0.3, 0.3, -S + 0.02], [0.4, 0.26, -1.15], [0.8, 0.08, -1.35], [1.3, 0.036, -1.1], [1.5, 0.036, -0.5], [1.46, 0.05, 0.02]], '25262b', 0.034), ...plug9([1.45, 0.09, 0.26], [-90, 0, 4], '25262b'),
    ],
    joints: [{ label: 'Push the stick', at: [0, H + 0.15, 0], axis: [1, 0, -0.6], by: 12, press: 1 }], view: [-0.42, 0.42],
  };
}
/** Old Skool's remote and its nunchuk with a blue grip, side by side. */
function remote() {
  const c = 'eef0f3', lo = 'c9ccd4', W = 0.46, H = 1.95, D = 0.36, z = D / 2 + 0.004, x0 = -0.62;
  const r = [
    box([W, H, D, 0.06], c, [0, 0, 0], { f: 'gloss' }), box([W + 0.004, 0.01, D + 0.004, 0.004], lo, [0, -0.5, 0]), disc(-0.14, 0.88, z, 0.034, 0.014, 'f0b9b4'), ...cross(0, 0.67, z + 0.012, 0.27, 0.095, 0.045, c), ...cross(0, 0.67, z - 0.002, 0.3, 0.12, 0.012, lo),
    disc(0, 0.35, z + 0.02, 0.098, 0.05, 'dfe8f2', { f: 'clear' }), disc(0, 0.35, z + 0.004, 0.09, 0.02, 'b9c4d6'), ...[-0.14, 0, 0.14].map((x) => disc(x, 0.12, z + 0.006, 0.042, 0.024, x ? c : 'cfe4f7')), ...[-0.14, 0, 0.14].map((x) => ring([0.047, 0.006], lo, [x, 0.12, z])),
    ...range(5, (i) => range(5, (k) => [k, i])).flat().filter(([k, i]) => (k + i) % 2 === 0 || i === 2).map(([k, i]) => disc((k - 2) * 0.04, -0.12 - i * 0.036, z - 0.002, 0.01, 0.01, '7d828d', { f: 'matte' })), ...[-0.42, -0.58].flatMap((y) => [disc(0, y, z + 0.01, 0.056, 0.034, c), ring([0.062, 0.006], lo, [0, y, z])]), ...range(4, (i) => box([0.026, 0.026, 0.008, 0.003], '4a8fe8', [-0.105 + i * 0.07, -0.78, z], { f: 'satin' })),
    // The trigger behind.
    blob([0.13, 0.2, 0.09, 2.4], lo, [0, 0.42, -D / 2 - 0.02], { f: 'gloss' }), box([0.2, 0.12, 0.1, 0.02], lo, [0, -H / 2 - 0.03, 0]),
  ];
  const n = [
    cut(rounded([[-0.17, 0.66, 0.12], [-0.3, 0.3, 0.16], [-0.29, -0.1, 0.1], [-0.2, -0.66, 0.12], [0.15, -0.66, 0.12], [0.26, -0.1, 0.16], [0.28, 0.4, 0.14], [0.18, 0.72, 0.14]]), 0.44, c, [0, 0, 0], { e: 0.09, f: 'gloss' }), cut(rounded([[-0.18, 0.4, 0.1], [-0.2, -0.06, 0.1], [-0.08, -0.5, 0.06], [0.07, -0.5, 0.06], [0.14, -0.04, 0.1], [0.14, 0.4, 0.08]]), 0.02, '1f8fd8', [0, 0, 0.222], { e: 0.008, f: 'rubber' }),
    { ...cyl([0.05, 0.07, 0.12, 0.01], lo, [0.0, 0.76, 0.02]), j: 0 }, { ...turn([[0, 0], [0.12, 0, 0.012], [0.14, 0.025, 0.014], [0.13, 0.05, 0.012], [0.08, 0.04], [0, 0.034]], 'dfe2e8', [0, 0.81, 0.02], { f: 'rubber' }), j: 0 }, cyl([0.16, 0.17, 0.04, 0.012], lo, [0, 0.7, 0.02], { f: 'satin' }),
    ...[0.52, 0.34].map((y) => box([0.16, 0.12, 0.06, 0.03], lo, [0, y, -0.225], { f: 'gloss' })), cyl([0.05, 0.035, 0.18, 0.01], c, [-0.03, -0.72, 0], { f: 'rubber' }),
  ];
  return {
    parts: [...pose(r, [0, 0, 6], [x0, 0, 0]), ...n.map((q) => ({ ...q, at: [q.at[0] + 0.5, q.at[1] + 0.12, q.at[2]] })), lead([[0.47, -0.66, 0], [0.46, -0.86, 0.02], [0.7, -1.02, 0.04], [0.98, -0.8, 0.03], [1.0, -0.4, 0.02], [0.97, -0.12, 0]], 'dfe2e8', 0.028), box([0.22, 0.22, 0.13, 0.03], c, [0.97, 0.02, 0], { f: 'satin' }), box([0.16, 0.12, 0.09, 0.015], lo, [0.97, 0.17, 0], { f: 'satin' })],
    joints: [lean(0.5, 0.86, 0.02)], view: [-0.3, 0.16],
  };
}
/** TTX's memory card: a white card with round shoulders, one long step near the foot, its green contacts showing. */
function card() {
  const c = 'f3f4f6', lo = 'd3d6dd', W = 1.2, H = 1.5, T = 0.17, shape = rounded([[-W / 2, 0, 0.04], [W / 2, 0, 0.04], [W / 2, H, 0.24], [-W / 2, H, 0.24]]);
  return {
    parts: [
      cut(shape, T, c, [0, 0, 0], { e: 0.03, f: 'satin' }), cut(shape.map(([x, y]) => [x * 1.003, y]), 0.01, lo, [0, 0, 0], { e: 0.002 }), cut(oblong(W - 0.18, H - 0.52, 0.08, [0, H / 2 + 0.08]), 0.01, 'fbfcfd', [0, 0, T / 2 + 0.001], { e: 0.003, f: 'satin' }), cut(oblong(0.6, 0.2, 0.05, [0, H - 0.26]), 0.01, lo, [0, 0, T / 2 + 0.005], { e: 0.003, f: 'satin' }),
      box([W - 0.24, 0.03, 0.03, 0.01], lo, [0, 0.21, T / 2 - 0.004]), ...range(5, (i) => box([0.5, 0.018, 0.014, 0.006], lo, [0, 0.4 + i * 0.07, -T / 2 - 0.002])),
      // The open foot: a green board with its contacts.
      box([W - 0.26, 0.02, T - 0.06, 0.006], '17181b', [0, 0.0, 0]), box([W - 0.3, 0.05, 0.03, 0.004], '1f8a4c', [0, -0.012, -0.01]), ...range(12, (i) => box([0.04, 0.052, 0.012, 0.002], 'e0b04a', [-0.385 + i * 0.07, -0.014, 0.01], { f: 'metal' })), ...[-0.33, 0.33].map((x) => box([0.04, 0.16, 0.014, 0.006], lo, [x, 0.09, T / 2 - 0.002])),
    ],
    view: [-0.45, -0.24],
  };
}

/** Scout without its cable, and the receiver that comes with it. */
const airScout = () => {
  const cord = '7a7b7c', m = scout({ c: 'eceef2', seam: '9a9ba6', field: '8b8c98', well: '8b8c98', channel: 'b5b6c0', dpad: '2f3037', hollow: ['c3b6ea', 'c3b6ea'], keys: ['b0a2e0', 'b0a2e0'], pills: '2f3037', lip: 'dfe2e8', cord });
  const kept = m.parts.filter((q) => q.c !== cord), tail = m.parts.slice(m.parts.findIndex((q) => q.c === cord));
  return { ...m, parts: [...kept.filter((q) => !tail.includes(q)), box([0.05, 0.02, 0.03, 0.006], '4a8fe8', [0, 0.852, 0.03], { f: 'glow' }),
    ...pose([box([0.52, 0.3, 0.2, 0.03], 'eceef2', [0, 0, 0], { f: 'satin' }), cut(rounded([[-0.24, -0.075, 0.02], [0.24, -0.075, 0.07], [0.24, 0.075, 0.07], [-0.24, 0.075, 0.02]]), 0.16, '25262b', [0, -0.2, 0], { r: [-90, 0, 0], e: 0.012, f: 'satin' }), ...range(7, (i) => cyl([0.02, 0.02, 0.012, 0.003], '08090b', [-0.18 + i * 0.06, -0.281, 0]))], [0, 0, 0], [0, -0.2, 0.1])] };
};

export { admiral, gcPad, legacy16, moon, origin8 };
export default {
  [g('sag00312sg')]: moon({ field: 'moon', plate: '202126', small: '5b5f6a' }),
  [g('sag014717-tt-4g')]: moon({ usb: 1, small: '7d828d', start: '6b6e78' }),
  [g('sagospgsgen-ll-4h')]: moon({ f: 'gloss', small: '5b5f6a', start: '5b5f6a', well: '202126' }),
  [g('sag0031470')]: moon({ usb: 1, f: 'gloss', well: '17181b', field: 'round', small: '7d828d', start: '7d828d' }),
  [g('sagbig6usb-tt-3c')]: moon({ half: BIG, usb: 1, c: '2f3036', field: 'moon', ringed: 1, small: '5b5f6a', startAt: [0, 0.02] }),
  [g('sag00375usb')]: legacy16({ c: 'eceef1', seam: 'b9bcc6', key: '9a9da8', pad: '5b5e68', dish: 'd3d6dd', band: 'd9dbe2', pill: '6b6e78' }),
  [g('sag0033775')]: legacy16({ c: 'dfe1e6', seam: 'b3b6c0', key: 'c3c6cf', pad: '5b5e68', dish: 'eceef1', band: 'd3d6dc', pill: '5b5e68', sticks: 1, foot: 'c9ccd4' }),
  [g('sag0033602')]: digitalGc(), [g('sag0031544-mm-2n')]: cadet(), [g('sagnescntrlr-zz-1b')]: premier(), [g('sagorigin8')]: origin8(), [g('sag0031562-zz-1g')]: pgsTurbo(), [g('sag0033244')]: admiral(),
  [g('sag012017-zz-1g')]: gcPad({ c: '2b2c32', deep: '17181b' }), [g('sagflcngcw-zz-1e')]: gcPad({ c: 'b9bdc6', deep: '7d828d', air: 1, stickC: 'd3d6dd' }),
  [g('sag00a26tp-bb-2c')]: trooper(), [g('sagwiimotenun-zz-1h')]: recolour(remote(), { eef0f3: '232529', c9ccd4: '43464e', dfe2e8: '34363c', dfe8f2: '5b5f6a', b9c4d6: '3a3c43', cfe4f7: '3f9be8', '7d828d': '0c0d0f' }), [g('sag013496')]: card(), [g('sag00scoutbt-ddd-1b')]: airScout(),
  [g('sag0033116')]: captain({ shell: '8f9a98', deep: '6f7a78', edge: '6f7a78', pale: '4a4f52' }),
};
