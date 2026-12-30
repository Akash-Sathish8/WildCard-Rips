/** Colamco: ASUS, Logitech, MSI and SteelSeries. Measured on the shop's photos; no picture is used, no lettering, no logos. */
import { box, cut, cyl, FACE, hull, rounded, tube } from '../kit.mjs';
import { g305, under } from './central-a.mjs';
import { orb } from './central-b.mjs';
import { apexFull, apexTkl, board, crown, cushion, ear, fullKeys, HEAD, lead, moves, OUT, oval, over as band, swing, U, wire } from './mc-audio-keys.mjs';
import { cord, flank, FLAT, flatMat, form, g203, over, port, press, ringOf, roll, rolled, seam, skates, slab, strip, topAt, VIEW, wheel } from './mc-mice-pads.mjs';
import { aerox3 } from './steel-stoneage.mjs';

const { cos, sin, PI } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/* ---------- Mice. ---------- */
/** Strix Impact III: the palm meets both buttons in a bent line, one side of it lower; a wide strip holds a red wheel. */
function impact({ c, side, line, slot, key, cable }) {
  const B = form({ L: 1.2, w: [[-1, 0.27], [-0.4, 0.31], [0.1, 0.308], [0.6, 0.302], [1, 0.27]], t: [[-1, 0.21], [-0.35, 0.392], [0, 0.386], [0.55, 0.29], [1, 0.19]], n: [[-1, 2.4], [0, 3], [1, 3.5]], tail: 2.1, nose: 4.6, end: [0.13, 0.12] });
  // The lid: a second skin a hair above the shell, a little narrower, so that the sides show their own colour.
  const T = B.map(([z, a, f, t, n, m]) => [z * 0.975, a * 0.945, f + 0.3 * (t - f), t + 0.011, n + 1.6, m]);
  return {
    parts: [
      hull(B, side, { f: 'satin' }), hull(T, c, { f: 'satin' }), under(B, side),
      strip(T, { z: [0.17, 0.592], w: 0.057, up: 0.003, e: 16 }, slot, { f: 'satin' }), strip(T, { z: [0.25, 0.462], w: 0.041, up: 0.006, e: 8 }, '101114', { f: 'matte' }),
      wheel(0.228, 0.356, 0.11, 0.062, 'f0523c', { j: 0 }), ...[-1, 1].map((s) => ({ ...cyl([0.092, 0.092, 0.006, 0.002], '2a2b30', [0.034 * s, 0.228, 0.356], { r: OUT }), j: 0 })),
      ...[1, -1].map((s) => seam(T, [[s * 0.058, s > 0 ? 0.165 : 0.21], [s * 0.058, 0.4], [s * 0.057, 0.585]], line, 0.006)), seam(T, [[-0.058, 0.21], [0, 0.192], [0.058, 0.165]], line, 0.006),
      seam(T, [[0.058, 0.165], [0.15, 0.115], [0.24, 0.05], [0.284, 0.012]], line, 0.006), seam(T, [[-0.058, 0.21], [-0.15, 0.165], [-0.24, 0.11], [-0.284, 0.078]], line, 0.006),
      flank(B, 1, { z: [0.03, 0.22], y: [0.215, 0.195], h: 0.021, out: 0.016, e: 9 }, key, { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.19, 0.012], y: [0.215, 0.217], h: 0.021, out: 0.016, e: 9 }, key, { f: 'satin', j: 2 }),
      ...(cable ? cord(cable, '26282d', { y: 0.115, z: 0.59 }) : port(0.598, 0.105)), ...skates('dfe1e6', 0.38, -0.4),
    ],
    joints: [roll(0.228, 0.356), press(1), press(1)], view: VIEW,
  };
}
/** G305 X: smooth all over, a lit panel with one round button behind the wheel. */
function g305x({ c, line, key, tyre, panel }) {
  const B = form({ L: 1.166, w: [[-1, 0.3], [-0.4, 0.312], [0.25, 0.298], [0.75, 0.29], [1, 0.25]], t: [[-1, 0.21], [-0.35, 0.384], [0, 0.378], [0.55, 0.285], [1, 0.18]], n: [[-1, 2.3], [0, 2.8], [1, 3.6]], tail: 2.2, nose: 4, end: [0.13, 0.12] });
  return {
    parts: [
      hull(B, c, { f: 'satin' }), under(B, line), strip(B, { z: [-0.085, 0.45], w: 0.058, up: 0.002, e: 9 }, c, { f: 'satin' }), strip(B, { z: [-0.068, 0.19], w: 0.044, up: 0.005, e: 9 }, panel, { f: 'satin' }), strip(B, { z: [-0.068, 0.09], w: 0.044, up: 0.0065, e: 9 }, '35c3e8', { f: 'glow' }),
      // Fine ribs across the panel, and its button.
      ...[-0.036, -0.022, 0.022, 0.036].map((x) => seam(B, [[x, -0.03], [x, 0.17]].map(([a, z]) => [a, z]), panel, 0.004, { f: 'satin' })).map((q) => ({ ...q, at: [0, 0.007, 0] })), box([0.056, 0.03, 0.09, 0.014], c, [0, topAt(B, 0, 0.075) + 0.012, 0.075], { r: [8, 0, 0], f: 'satin' }),
      strip(B, { z: [0.19, 0.44], w: 0.044, up: 0.005, e: 7 }, '101114', { f: 'matte' }), wheel(0.232, 0.315, 0.114, 0.062, tyre, { j: 0 }), seam(B, [[0, 0.545], [0, 0.45]], line, 0.007),
      over(B, 1, [[0.06, 0.03], [0.15, 0.045], [0.25, 0.09]], [[0.265, 0.17], [0.22, 0.36], [0.165, 0.5]], line, 0.007, { m: 1 }),
      seam(B, [[-0.165, 0.5], [-0.09, 0.535], [0, 0.545], [0.09, 0.535], [0.165, 0.5]], line, 0.007),
      flank(B, 1, { z: [0.045, 0.235], y: [0.236, 0.205], h: 0.022, out: 0.016 }, key, { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.17, 0.03], y: [0.232, 0.238], h: 0.022, out: 0.016 }, key, { f: 'satin', j: 2 }), ...port(0.588, 0.105), ...skates('dfe1e6', 0.36, -0.38),
    ],
    joints: [roll(0.232, 0.315), press(1), press(1)], view: VIEW,
  };
}
/** Aerox 3 without its cable: a socket at the nose. */
function snow() {
  const m = aerox3(), front = (q) => (q.s === 'tube' ? Math.max(...q.p.flat(2).filter((v) => typeof v === 'number'), 0) : 0);
  const kept = m.parts.filter((q) => !(q.at?.[2] >= 0.62) && !(q.f === 'rubber' && front(q) > 0.66));
  return { ...m, parts: [...kept, ...port(0.602, 0.1)] };
}

/* ---------- On the ears. ---------- */
/** G325: a broad smooth hoop with a deep cloth pad in it; a bright coil joins each end of the pad to its cup. */
function g325({ c, hub, cloth, coil, dark }) {
  const y = 0.5, cup = oval(0.385, 0.455, 2.25);
  const spring = tube(range(49, (i) => { const a = (i * PI) / 7; return [0.52 + (i / 48) * 0.15, 0.985 + 0.036 * cos(a) + (i / 48) * 0.03, 0.036 * sin(a)]; }), [0.0135, 0.0135], coil, { m: 1, f: 'gloss' });
  return { parts: [
    ...cushion(0.375, 0.445, 2.2, cloth, [0.44, y], { d: 0.25, f: 'cloth', rim: 0.17, inner: dark }), ear(cup, 0.1, hub, [0.59, y], { e: 0.03, f: 'satin' }), ear(cup.map(([a, b]) => [a * 0.9, b * 0.9]), 0.08, c, [0.645, y], { e: 0.036, f: 'satin' }),
    // The arm runs down the outside to a round joint.
    band({ rx: 0.79, top: 1.8, y0: 0.98, foot: 0.52, th: 0.05, d: 0.2, n: 2.08, e: 0.02 }, c, { f: 'satin' }), cyl([0.13, 0.13, 0.09, 0.03], c, [0.735, 0.5, 0], { r: OUT, m: 1, f: 'satin' }), ...range(3, (i) => cyl([0.15 + i * 0.022, 0.15 + i * 0.022, 0.006, 0.002], i % 2 ? c : dark, [0.691 - i * 0.003, 0.5, 0], { r: OUT, m: 1, f: 'satin' })),
    crown({ rx: 0.755, top: 1.765, y0: 1.0, th: 0.17, d: 0.3, n: 2.08, from: 9, to: 171, e: 0.07 }, cloth, { f: 'cloth' }), crown({ rx: 0.772, top: 1.782, y0: 1.0, th: 0.04, d: 0.31, n: 2.08, from: 8, to: 172, e: 0.015 }, c, { f: 'satin' }), spring,
    box([0.045, 0.13, 0.03, 0.012], dark, [0.6, 0.3, -0.325], { r: [-28, 0, 0], f: 'satin' }), ...range(2, (i) => cyl([0.02, 0.02, 0.02, 0.005], dark, [0.6, 0.45 + i * 0.09, -0.383], { r: FACE })), box([0.04, 0.012, 0.09, 0.004], dark, [0.6, 0.058, 0.07], {}),
  ], view: HEAD };
}
/** Maestro 300: a grey hoop, cloth within; thick soft-square hubs with a bright line; a flat boom, bent once. */
function maestro() {
  const y = 0.5, c = '34363c', hub = oval(0.33, 0.335, 2.9), k = (s) => hub.map(([a, b]) => [a * s, b * s]);
  return { parts: [
    ...cushion(0.38, 0.45, 2.3, '222327', [0.43, y], { d: 0.2, f: 'cloth', rim: 0.17 }), ear(oval(0.39, 0.46, 2.3), 0.1, '2a2b30', [0.555, y], { e: 0.045, f: 'satin' }), ear(k(0.98), 0.14, c, [0.65, y], { e: 0.02, f: 'satin' }), ear(k(0.7), 0.012, 'c9ccd3', [0.722, y], { e: 0.003, f: 'metal' }), ear(k(0.665), 0.016, '1f2024', [0.724, y], { e: 0.004, f: 'gloss' }),
    cyl([0.052, 0.056, 0.13, 0.01], c, [0.665, 0.87, 0], { m: 1, f: 'satin' }), cyl([0.04, 0.04, 0.2, 0.006], '17181b', [0.665, 1.0, 0], { m: 1, f: 'gloss' }),
    band({ rx: 0.755, top: 1.83, y0: 1.24, foot: 1.07, th: 0.035, d: 0.26, n: 2.15, e: 0.014 }, '565a62', { f: 'satin' }), band({ rx: 0.727, top: 1.802, y0: 1.24, foot: 1.07, th: 0.12, d: 0.24, n: 2.15, e: 0.03 }, '1c1d21', { f: 'satin' }), crown({ rx: 0.725, top: 1.8, y0: 1.24, th: 0.135, d: 0.25, n: 2.15, from: 16, to: 164, e: 0.045 }, '26272c', { f: 'cloth' }),
    ...moves([box([0.026, 0.07, 0.26, 0.01], c, [0.69, 0.15, 0.27], { r: [38, 0, 0], f: 'satin' }), box([0.026, 0.075, 0.62, 0.01], c, [0.672, 0.065, 0.66], { r: [-2, -3, 0], f: 'satin' }), box([0.028, 0.076, 0.17, 0.01], '26272c', [0.65, 0.079, 1.05], { r: [-2, -3, 0], f: 'satin' })]),
    ...lead(0.6, 0.09, '202125'),
  ], joints: [swing([0.69, 0.23, 0.17], -100)], view: HEAD };
}

/* ---------- Keyboards. ---------- */
/** Forge GK100: a stepped, many-cornered plate round lit keys, a raised shield at the middle of its back. */
const gk100 = () => board({
  keys: fullKeys(0.3), body: '1f2024', low: 0.15, slope: 0.08, back: 0.05, front: 0.05, left: 0.03, right: 0.03, e: 0.02, cap: { c: '2a2b30', side: 0.03, h: 0.11, f: 'satin' },
  glow: [{ x: [0, 15], z: [0, 6.3], hues: ['2fbf5a', '2fd04a', '5ad83a', 'e8c02c', 'f0702c', 'e83a9a', 'd040d8', 'a040e8'] }, { x: [15.25, 18.25], z: [0, 6.3], hues: ['5a48f0'] }, { x: [18.5, 22.5], z: [1.3, 6.3], hues: ['4050f0', '3a5cf0'] }],
  add: (on, { mid, tilt }) => {
    const plate = (pts, z0, c, d, up, o) => cut(pts, d, c, [mid, on(z0) - d / 2 + up, z0], { r: [-90 + tilt, 0, 0], e: 0.012, f: 'satin', ...o });
    const half = (l) => [...l, ...l.map(([x, z]) => [-x, z]).reverse()].map(([x, z]) => [x, -z]);
    const X = 2.27;
    return [
      // Outlines as [out, forwards] from the middle: the plate, then the lower step in front.
      plate(half([[0.52, -0.93], [0.75, -0.83], [2.0, -0.83], [X - 0.07, -0.7], [X - 0.07, -0.5], [X - 0.14, -0.4], [X - 0.14, 0.25], [X, 0.45], [X, 0.78], [X - 0.12, 0.88], [0.9, 0.88], [0.75, 0.96], [0.4, 0.96]]), 0.6, '2b2c31', 0.1, -0.012),
      plate(half([[X - 0.2, 0.3], [X - 0.12, 0.92], [X - 0.32, 1.03], [0.7, 1.03], [0.55, 1.09], [0.3, 1.09]]), 0.6, '1b1c20', 0.07, -0.065),
      plate(half([[0.36, -1.0], [0.46, -0.93], [0.42, -0.79], [0.3, -0.75]]), 0.6, '34353b', 0.1, 0.055, { f: 'gloss' }),
      // Lights along both ends, ribs at the back corners, three lamps in a dark window.
      ...[-1, 1].map((s) => box([0.02, 0.03, 0.55, 0.006], s < 0 ? '2fbf5a' : '3a5cf0', [mid + s * (X - 0.135), on(0.53) - 0.05, 0.53], { r: [tilt, 0, 0], f: 'glow' })),
      ...[-1, 1].flatMap((s) => range(7, (i) => box([0.018, 0.012, 0.09, 0.004], '3a3b42', [mid + s * (1.35 + i * 0.1), on(-0.17), -0.17], { r: [tilt, 0, 0] }))),
      box([3.7 * U, 0.02, 0.1, 0.006], '101114', [20.5 * U, on(0.5 * U), 0.5 * U], { r: [tilt, 0, 0], f: 'gloss' }), ...range(3, (i) => box([0.018, 0.01, 0.018, 0.003], '5a7cf5', [(19.2 + i * 1.3) * U, on(0.5 * U) + 0.011, 0.5 * U], { f: 'glow' })),
      wire(mid + 0.5, 0.16, -0.24),
    ];
  },
});

/* ---------- Mats. ---------- */
/** QcK Prism: a hard frame, lit all round, a grey clamp on its left; the board inside it lifts out. */
const frame = () => [
  ...flatMat({ w: 3.57, d: 2.92, t: 0.075, r: 0.36, top: '1d1e22', base: '141518', f: 'satin', skin: 0.4 }), ...flatMat({ w: 3.27, d: 2.62, t: 0.088, r: 0.24, top: '2a2b30', base: '1b1c20' }),
  ...ringOf(slab(1.655, 1.33, 0.26), 0.078, 0.017, ['3fd8a0', '46d04a', 'a8d83a', 'f0a02c', 'f0503c', 'f03c78', 'e048d8', 'a050f0', '5a5cf5', '3a80f5', '2fb4e8', '2fd0d0']),
  cut(rounded([[-1.88, 0.62, 0.04], [-1.66, 0.62, 0.03], [-1.66, 1.12, 0.03], [-1.82, 1.12, 0.05], [-1.92, 0.98, 0.04], [-1.92, 0.72, 0.04]]), 0.12, '6d717a', [0, 0.066, 0], { r: [-90, 0, 0], e: 0.018, f: 'satin' }),
  tube([[-1.84, 0.06, -1.1], [-1.86, 0.05, -1.28], [-1.96, 0.026, -1.5], [-1.8, 0.024, -1.75], [-1.3, 0.024, -1.85]], [0.026, 0.024], '1c1d21', { f: 'rubber' }),
];
/** The same light round a cloth nearly a metre long: 900 by 300. */
const long = () => [
  ...flatMat({ w: 9, d: 3, t: 0.045, r: 0.16, top: '2a2c31', base: '141518' }),
  ...ringOf(slab(4.515, 1.515, 0.17), 0.036, 0.028, ['f07a2c', 'f0582c', 'e8506a', 'd04cd8', '8a5cf0', '5a6cf5', '4a7cf0', '6a5cf7', 'a850e8', 'd84cc0', 'f05a4a', 'f0802c']),
  box([0.62, 0.13, 0.26, 0.04], '1f2024', [-3.9, 0.068, -1.54], { f: 'satin' }), box([0.5, 0.012, 0.16, 0.005], '33363c', [-3.9, 0.134, -1.54], { f: 'gloss' }), cyl([0.045, 0.045, 0.02, 0.006], '6d727b', [-3.75, 0.144, -1.54], { f: 'gloss' }),
  tube([[-3.9, 0.06, -1.64], [-3.9, 0.05, -1.86], [-3.6, 0.026, -2.1], [-2.9, 0.024, -2.14], [-2.2, 0.024, -2.0]], [0.026, 0.024], '1c1d21', { f: 'rubber' }),
];

const id = (k) => `g-colamco-${k}`;
export default {
  [id('p518')]: impact({ c: '26272b', side: '1f2024', line: '08080a', slot: '2d2e33', key: '303237', cable: '1b1c1f' }),
  [id('p520rogstriximpactiiiwrls')]: impact({ c: '2a2b2f', side: '222327', line: '08080a', slot: '34353a', key: '34363b' }),
  [id('p520rogstriximpactiiiwlwh')]: impact({ c: 'eceef1', side: 'b4b9c0', line: '4a4d55', slot: 'b0b5bc', key: 'a9aeb6' }),
  [id('910-007737')]: g305x({ c: '26272b', line: '08080a', key: '34363b', tyre: '3a3b40', panel: '4a4c52' }), [id('910-007745')]: g305x({ c: 'd6d6d3', line: '33353a', key: 'c6c6c3', tyre: '85878c', panel: 'b4b6b9' }),
  [id('910-005792')]: g203({ c: '1f5fc4', line: '0f2f68', slot: '15897f', tyre: '1fa79a', key: '23b0a2', side: '2a6cd2', cable: '26282d', tip: '2b2d32' }),
  [id('910-005289')]: g305({ c: 'e2e4e7', line: '7d828b', slot: '17181b', tyre: '34363b', key: '303237', side: 'd4d7dc', low: '9a9fa8' }),
  [id('62603')]: snow(),
  [id('981-001522')]: g325({ c: '26272b', hub: '2f3035', cloth: '2b2c30', coil: '5a45d8', dark: '101114' }), [id('981-001529')]: g325({ c: 'd9dadc', hub: 'c9cacd', cloth: 'a9abaf', coil: '1fa88a', dark: '6d7078' }),
  [id('maestro300')]: maestro(),
  [id('988-000556')]: orb({ c: 'd3d4d6', cloth: 'a9abaf', neck: 'c4c6ca', foot: '8d9199', plug: 'c4c6ca', cable: 'c9cbcf' }),
  [id('forgegk100')]: gk100(), [id('64795')]: apexFull(),
  [id('64819')]: apexTkl({ body: 'd6d8dd', cap: 'e2e4e8', key: 'c3c6cc', cable: 'c3c6cc' }), [id('64933')]: apexTkl({ body: '3a9db5', cap: '63b8cc', key: '2f8aa0', cable: '3f7f90' }), [id('64940')]: apexTkl({ body: '8f7fc8', cap: 'a99bdb', key: '7868b0', cable: '6a5c98' }),
  [id('943-000776')]: { parts: rolled({ w: 9, d: 4, t: 0.034, r: 0.1, turns: 0.68, R: 0.62, side: 1, top: '27282c', base: '1b1c20' }), view: [-0.4, 0.8] },
  [id('63825')]: { parts: frame(), view: FLAT }, [id('63826')]: { parts: long(), view: [-0.4, 0.75] },
};
