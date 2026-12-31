/** Central Computers, first batch: Xbox pads, Logitech, ASUS and NZXT mice, mats, headsets. Measured on the shop's photos; no picture is used, no lettering, no logos. */
import { blob, box, cut, cyl, FACE, hull, ring, rounded, tube, turn } from '../kit.mjs';
import { cross, disc, even, four, lean, oblong, stick, xboxPad } from './indie-a.mjs';
import { crown, cushion, ear, g321, HEAD, lead, moves, OUT, over as band, swing } from './mc-audio-keys.mjs';
import controllers from './mc-controllers.mjs';
import { cord, flank, flatMat, form, g203, g403, over, press, print, roll, rolled, seam, skates, stroke, strip, topAt, VIEW, wheel } from './mc-mice-pads.mjs';

const { cos, sin, PI } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const FLAT = [-0.4, 0.88];

/* ---------- Pads. ---------- */
/** The small Xbox pad: a flat bar with short feet, a rim round its face, everything of the large one closer together. */
function nano() {
  const F = 0.13, z = F, c = 'f1f2f4', line = 'a9adb5', key = 'e4e6ea';
  const half = [[0, 0.72], [0.3, 0.725], [0.52, 0.72], [0.64, 0.69], [0.7, 0.62], [0.735, 0.48], [0.76, 0.3], [0.765, 0.14], [0.735, 0.03], [0.67, 0], [0.59, 0.02], [0.53, 0.055], [0.44, 0.07], [0, 0.07]];
  const rim = rounded([[-0.63, 0.11, 0.09], [0.63, 0.11, 0.09], [0.63, 0.66, 0.1], [-0.63, 0.66, 0.1]]);
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.06, f: 'satin' }), blob([0.09, 0.22, 0.1, 2.4], c, [0.66, 0.24, -0.09], { r: [0, 0, 6], m: 1 }), tube([...rim, rim[0]].map(([x, y]) => [x, y, z + 0.001]), [0.004, 0.004], line, { f: 'satin' }),
      ...stick(-0.46, 0.47, z, { r: 0.082, tall: 0.09, c: '34363c', j: 0 }), ...stick(0.2, 0.27, z, { r: 0.082, tall: 0.09, c: '34363c', j: 1 }),
      turn([[0, 0], [0.132, 0, 0.01], [0.138, 0.028, 0.012], [0.07, 0.014], [0, 0.01]], '1b1c20', [-0.22, 0.27, z], { r: FACE, f: 'gloss' }), ...cross(-0.22, 0.27, z + 0.03, 0.226, 0.074, 0.036, '3a3c43', { f: 'gloss' }),
      ...four(0.44, 0.46, z + 0.016, 0.046, 0.096, '191a1e', 0.045), ...four(0.44, 0.46, z + 0.041, 0.022, 0.096, ['f0b429', 'e24a3c', '58b548', '3c86e0'], 0.007, { f: 'satin' }),
      disc(0, 0.575, z + 0.004, 0.064, 0.022, '202227'), ring([0.066, 0.006], line, [0, 0.575, z + 0.006], { f: 'metal' }), ...[-0.125, 0.125].map((x) => disc(x, 0.465, z + 0.004, 0.034, 0.022, key, { f: 'satin' })), ...[-0.125, 0.125].map((x) => ring([0.035, 0.004], line, [x, 0.465, z + 0.004])), cut(oblong(0.085, 0.036, 0.017), 0.02, key, [0, 0.415, z + 0.004], { e: 0.006 }),
      ...range(3, (i) => box([0.03, 0.005, 0.006, 0.002], '6d717a', [0.125, 0.476 - i * 0.011, z + 0.016])), box([0.022, 0.018, 0.006, 0.002], '6d717a', [-0.125, 0.465, z + 0.016]),
      // Shoulders and triggers, white like the rest; a socket.
      tube([[0.2, 0.725, -0.01], [0.42, 0.73, -0.02], [0.57, 0.705, -0.03]], [0.034, 0.028], 'dfe1e6', { m: 1, f: 'satin' }), box([0.24, 0.15, 0.14, 0.05], 'dfe1e6', [0.43, 0.65, -0.15], { r: [16, 0, -6], m: 1 }), box([0.1, 0.016, 0.042, 0.014], '0c0d0f', [0, 0.72, -0.02]),
      cut(oblong(0.6, 0.3, 0.06), 0.02, 'e6e8ec', [0, 0.4, -F - 0.002], { e: 0.007 }), ...[-0.5, 0.5].map((x) => cyl([0.02, 0.02, 0.012, 0.003], '8b8f98', [x, 0.2, -F], { r: FACE, f: 'metal' })),
    ],
    joints: [lean(-0.46, 0.47, z), lean(0.2, 0.27, z, 'Tilt the right stick')], view: [-0.4, 0.2],
  };
}
/** Pulsar's little desk pad: a dial, a dark screen, two round keys and three tall caps, on a cable. */
function xpad() {
  const c = 'dedcd4', clear = 'eceae4', dark = '1b1c20', cap = 'e6e4dc', W = 1.3, D = 1.12, y = 0.3, flat = { r: [-90, 0, 0] };
  const caps = (x, j) => [hull([[0, 0.185, -0.17, 0.17, 7], [0.12, 0.178, -0.165, 0.165, 7], [0.2, 0.15, -0.14, 0.13, 6], [0.215, 0.13, -0.12, 0.11, 6]], cap, { r: [-90, 0, 0], at: [x, y - 0.01, 0.31], f: 'satin', j })];
  return {
    parts: [
      cut(oblong(W, D, 0.1), 0.18, c, [0, 0.13, 0], { ...flat, e: 0.03, f: 'satin' }), cut(oblong(W, D, 0.1), 0.1, clear, [0, 0.25, 0], { ...flat, e: 0.025, f: 'clear' }), cut(oblong(W - 0.07, D - 0.07, 0.08), 0.1, c, [0, 0.247, 0], { ...flat, e: 0.02, f: 'satin' }),
      cut(oblong(1.17, 0.4, 0.03), 0.02, dark, [0, y - 0.003, 0.31], { ...flat, e: 0.005, f: 'matte' }), ...caps(-0.385, 0), ...caps(0, 1), ...caps(0.385, 2),
      ...range(3, (i) => range(i + 1, (k) => cyl([0.01, 0.01, 0.006, 0.002], '7d8089', [-0.49 + i * 0.385 + k * 0.032, y + 0.203, 0.22]))).flat(),
      { ...cyl([0.19, 0.195, 0.2, 0.03], cap, [-0.38, y + 0.1, -0.16], { f: 'satin' }), j: 3 }, { ...cyl([0.022, 0.022, 0.008, 0.003], '9a9da6', [-0.38, y + 0.2, -0.29]), j: 3 },
      cut(oblong(0.52, 0.34, 0.03), 0.02, '34363c', [0.1, y, -0.16], { ...flat, e: 0.005, f: 'satin' }), cut(oblong(0.47, 0.29, 0.015), 0.012, '08090b', [0.1, y + 0.01, -0.16], { ...flat, e: 0.003, f: 'gloss' }), box([0.2, 0.004, 0.022, 0.001], '58d6f0', [0.02, y + 0.017, -0.2], { f: 'glow' }), box([0.12, 0.004, 0.016, 0.001], 'a9adb5', [-0.02, y + 0.017, -0.12], { f: 'glow' }),
      ...[-0.25, -0.07].flatMap((z) => [cyl([0.072, 0.074, 0.05, 0.012], cap, [0.5, y + 0.02, z], { f: 'satin' }), ring([0.076, 0.005], '8b8e96', [0.5, y + 0.002, z], { r: FACE })]),
      tube([[0, 0.17, -D / 2 + 0.02], [0, 0.16, -D / 2 - 0.12], [0.12, 0.05, -D / 2 - 0.26], [0.4, 0.026, -D / 2 - 0.3], [0.72, 0.026, -D / 2 - 0.16]], [0.026, 0.024], 'e4e2da', { f: 'rubber' }), ...[[-0.5, -0.42], [0.5, -0.42], [-0.5, 0.42], [0.5, 0.42]].map(([x, z]) => cyl([0.07, 0.07, 0.04, 0.008], '6d717a', [x, 0.02, z], { f: 'rubber' })),
    ],
    joints: [{ label: 'Press a key', to: [0, -0.05, 0], press: 1 }, { label: 'Press a key', to: [0, -0.05, 0], press: 1 }, { label: 'Press a key', to: [0, -0.05, 0], press: 1 }, { label: 'Turn the dial', at: [-0.38, 0.4, -0.16], axis: [0, 1, 0], by: 140 }], view: [-0.45, 0.72],
  };
}

/* ---------- Mice. ---------- */
const under = (B, c) => hull(B.map(([z, a, , , , m]) => [z * 0.86, a * 0.8, 0.004, 0.06, 5, m]), c, { f: 'satin' });
/** The small one without a cable: a bright channel over its nose with the wheel in it, blunt angled front. */
function g305({ c, line, slot, tyre, key, side, low }) {
  const B = form({ L: 1.166, w: [[-1, 0.3], [-0.4, 0.31], [0.25, 0.296], [0.75, 0.29], [1, 0.25]], t: [[-1, 0.21], [-0.35, 0.382], [0, 0.376], [0.55, 0.285], [1, 0.19]], n: [[-1, 2.3], [0, 3], [1, 3.6]], tail: 2.25, nose: 4, end: [0.13, 0.12] });
  return {
    parts: [
      hull(B, c, { f: 'satin' }), under(B, low), strip(B, { z: [-0.05, 0.585], w: 0.052, up: 0.006, e: 14 }, slot, { f: 'gloss' }), strip(B, { z: [0.17, 0.43], w: 0.037, up: 0.0085 }, '101114', { f: 'matte' }),
      wheel(0.228, 0.3, 0.112, 0.056, tyre, { j: 0 }), strip(B, { z: [0.015, 0.105], w: 0.028, up: 0.022, e: 4 }, key, { f: 'gloss' }), blob([0.007, 0.005, 0.007], '58d6f0', [0, topAt(B, 0, -0.015) + 0.007, -0.015], { f: 'glow' }),
      over(B, 1, [[0.054, 0.02], [0.15, 0.05], [0.25, 0.09]], [[0.262, 0.17], [0.215, 0.36], [0.165, 0.5]], line, 0.006, { m: 1 }),
      flank(B, 1, { z: [0.045, 0.235], y: [0.236, 0.205], h: 0.022, out: 0.014 }, side, { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.17, 0.03], y: [0.232, 0.238], h: 0.022, out: 0.014 }, side, { f: 'satin', j: 2 }), ...skates('e3e5e9', 0.36, -0.38),
    ],
    joints: [roll(0.228, 0.3), press(1), press(1)], view: VIEW,
  };
}
/** G309: its two buttons are one shield that stands off the palm; a clear band runs under its edge. */
function g309({ c, line, band: b, tyre, key }) {
  const B = form({ L: 1.2, w: [[-1, 0.29], [-0.4, 0.318], [0.15, 0.296], [0.65, 0.31], [1, 0.27]], t: [[-1, 0.2], [-0.35, 0.392], [0, 0.382], [0.55, 0.29], [1, 0.18]], n: [[-1, 2.3], [0, 2.8], [1, 3.4]], tail: 2.2, nose: 3.4, end: [0.12, 0.12] });
  const arc = (d) => range(13, (i) => { const x = -0.255 + (i / 12) * 0.51; return [x, 0.03 + d + 1.75 * x * x]; });
  return {
    parts: [
      hull(B, c, { f: 'satin' }), under(B, line), ...[0.008, -0.012, -0.032].map((d) => tube(arc(d).map(([x, z]) => [x, topAt(B, x, z) - 0.014, z]), [0.02, 0.02], b, { f: 'gloss' })), seam(B, arc(0.026), line, 0.007), seam(B, arc(-0.05), line, 0.004),
      tube([[0.262, 0.16], [0.264, 0.28], [0.25, 0.39], [0.215, 0.49]].map(([x, z]) => [x, topAt(B, x, z) - 0.003, z]), [0.007, 0.007], line, { m: 1, f: 'matte' }),
      seam(B, [[0, 0.59], [0, 0.43]], line, 0.006), seam(B, [[0, 0.19], [0, 0.05]], line, 0.006), strip(B, { z: [0.19, 0.43], w: 0.046, up: 0.005, e: 5 }, '15161a', { f: 'matte' }), wheel(0.238, 0.31, 0.114, 0.056, tyre, { j: 0 }), ...[-1, 1].map((s) => ({ ...cyl([0.1, 0.1, 0.008, 0.002], b, [0.031 * s, 0.238, 0.31], { r: [0, 0, 90], f: 'metal' }), j: 0 })),
      strip(B, { z: [0.075, 0.17], w: 0.028, up: 0.018, e: 3 }, key, { f: 'gloss' }), blob([0.008, 0.005, 0.008], '7dea6e', [0, topAt(B, 0, 0.012) + 0.013, 0.012], { f: 'glow' }),
      // A line down each side of the palm.
      seam(B, [[0.215, 0.05], [0.2, -0.12], [0.205, -0.3], [0.2, -0.42]], line, 0.0035, { m: 1 }),
      flank(B, 1, { z: [0.05, 0.225], y: [0.238, 0.21], h: 0.024, out: 0.018, e: 5 }, key, { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.17, 0.035], y: [0.242, 0.24], h: 0.025, out: 0.018, e: 5 }, key, { f: 'satin', j: 2 }), ...skates('e3e5e9', 0.4, -0.42),
    ],
    joints: [roll(0.238, 0.31), press(1), press(1)], view: VIEW,
  };
}
/** G502 X: broad and faceted, a ribbed ledge for the thumb, three keys at the side, two more by the left button, a tilting wheel. */
function g502() {
  const c = '2b2d32', dark = '141518', line = '060607', key = '43464e';
  const B = form({ L: 1.312, w: [[-1, 0.27], [-0.4, 0.34], [0.1, 0.31], [0.6, 0.31], [1, 0.25]], m: [[-1, -0.03], [-0.3, -0.03], [0.4, -0.01], [1, 0]], t: [[-1, 0.2], [-0.4, 0.41], [0, 0.4], [0.55, 0.29], [1, 0.17]], n: [[-1, 2.4], [0, 2.8], [1, 3]], tail: 2.6, nose: 2.9, end: [0.13, 0.12] });
  const wing = [[-0.5, 0.05, 0.03, 0.12, 2.4, 0.2], [-0.42, 0.13, 0, 0.17, 2.4, 0.22], [-0.26, 0.19, 0, 0.18, 2.4, 0.25], [-0.06, 0.2, 0, 0.15, 2.4, 0.26], [0.1, 0.15, 0, 0.13, 2.4, 0.25], [0.2, 0.07, 0.02, 0.1, 2.4, 0.24]];
  return {
    parts: [
      hull(B, c, { f: 'satin' }), under(B, dark), hull(wing, '34363c', { f: 'rubber' }),
      ...range(9, (i) => { const z = -0.38 + i * 0.05, k = wing.findIndex((q) => q[0] > z), [p, q] = [wing[k - 1], wing[k]], f = (z - p[0]) / (q[0] - p[0]), [, w, lo, hi, , m] = p.map((v, n) => v + (q[n] - v) * f); return tube(range(7, (n) => { const a = 1.35 - n * 0.2; return [m + w * cos(a) ** (2 / 2.4), (lo + hi) / 2 + ((hi - lo) / 2) * sin(a) ** (2 / 2.4), z]; }), [0.005, 0.005], '15161a', { f: 'rubber' }); }),
      strip(B, { z: [-0.06, 0.6], w: 0.06, up: 0.007, e: 12 }, dark, { f: 'gloss' }), wheel(0.25, 0.345, 0.12, 0.06, '4a4d55', { j: 0 }), ...[-1, 1].map((s) => ({ ...cyl([0.108, 0.108, 0.008, 0.002], '8b8f98', [0.034 * s, 0.25, 0.345], { r: [0, 0, 90], f: 'metal' }), j: 0 })),
      strip(B, { z: [0.115, 0.185], w: 0.034, up: 0.022, e: 4 }, key, { f: 'gloss' }), strip(B, { z: [0.0, 0.085], w: 0.034, up: 0.022, e: 4 }, key, { f: 'gloss' }),
      over(B, 1, [[0.062, 0.02], [0.16, 0.0], [0.27, 0.05]], [[0.285, 0.12], [0.22, 0.34], [0.17, 0.52]], line, 0.0065), over(B, -1, [[0.062, 0.02], [0.17, -0.02], [0.27, 0.03]], [[0.285, 0.1], [0.22, 0.34], [0.17, 0.52]], line, 0.0065),
      // A sharp crease from the back up the palm, a brighter line at its edge.
      seam(B, [[0.25, -0.06], [0.2, -0.22], [0.1, -0.4], [0, -0.5]], line, 0.006), seam(B, [[-0.28, -0.1], [-0.22, -0.3], [-0.1, -0.46]], '565a63', 0.005),
      ...range(2, (i) => strip(B, { x: 0.255 - i * 0.004, z: [0.26 - i * 0.13, 0.375 - i * 0.13], w: 0.02, up: 0.016, e: 5 }, key, { f: 'gloss' })), box([0.012, 0.012, 0.05, 0.003], '7dea6e', [0.2, topAt(B, 0.2, 0.47) + 0.002, 0.47], { f: 'glow' }),
      flank(B, 1, { z: [0.06, 0.22], y: [0.25, 0.225], h: 0.028, out: 0.026, e: 6 }, key, { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.15, 0.045], y: [0.275, 0.252], h: 0.03, out: 0.026, e: 6 }, key, { f: 'gloss', j: 2 }), flank(B, 1, { z: [0.19, 0.31], y: [0.165, 0.15], h: 0.034, out: 0.03, e: 4 }, '565a63', { f: 'gloss' }),
      ...cord('1c1d21', '27292e', { y: 0.12, z: 0.63, r: 0.02 }), ...skates('e3e5e9', 0.42, -0.42),
    ],
    joints: [roll(0.25, 0.345), press(1), press(1)], view: VIEW,
  };
}
/** NZXT's light ones: buttons that end in one line across the middle, a studded wheel, dotted sides. `ergo` leans to the right hand. */
function lift({ ergo }) {
  const c = 'f4f5f7', line = '868b94', side = 'dfe2e7';
  const B = ergo
    ? form({ L: 1.26, w: [[-1, 0.29], [-0.4, 0.33], [0.1, 0.3], [0.6, 0.315], [1, 0.3]], m: [[-1, -0.03], [-0.3, -0.018], [0.4, 0.008], [1, 0.02]], t: [[-1, 0.22], [-0.38, 0.42], [0, 0.405], [0.55, 0.3], [1, 0.2]], n: [[-1, 2.3], [0, 2.5], [1, 3]], tail: 2.2, nose: 5, end: [0.12, 0.12] })
    : form({ L: 1.24, w: [[-1, 0.3], [-0.4, 0.325], [0.1, 0.287], [0.6, 0.315], [1, 0.3]], t: [[-1, 0.2], [-0.38, 0.385], [0, 0.37], [0.55, 0.28], [1, 0.19]], n: [[-1, 2.4], [0, 3], [1, 3.6]], tail: 2.5, nose: 6, end: [0.12, 0.12] });
  const x = ergo ? 0.012 : 0, back = ergo ? [[-0.01, 0.03], [0.14, 0.03], [0.27, 0.08]] : [[0, 0.01], [0.13, 0.02], [0.25, 0.07]];
  const studs = range(12, (i) => [-1, 0, 1].map((k) => { const a = (i * PI) / 6 + (k ? PI / 12 : 0); return { ...blob([0.008, 0.01, 0.01], c, [x + k * 0.017, 0.245 + 0.114 * sin(a), 0.32 + 0.114 * cos(a)]), j: 0 }; })).flat();
  return {
    parts: [
      hull(B, c, { f: 'satin' }), under(B, side), seam(B, [[x, 0.6], [x, 0.45]], line, 0.006), seam(B, [[x, 0.2], [x, 0.03]], line, 0.006), strip(B, { x, z: [0.2, 0.445], w: 0.045, up: 0.005, e: 5 }, '9a9fa8', { f: 'matte' }),
      { ...cyl([0.112, 0.112, 0.056, 0.012], 'e6e8ec', [x, 0.245, 0.32], { r: [0, 0, 90], f: 'rubber' }), j: 0 }, ...studs, strip(B, { x, z: [0.095, 0.17], w: 0.024, up: 0.016, e: 3 }, side, { f: 'satin' }),
      ...[1, -1].map((s) => over(B, s, back, [[0.27, 0.16], [0.22, 0.34], [0.17, 0.52]], line, 0.006)),
      flank(B, 1, { z: [0.045, 0.235], y: [0.25, 0.22], h: 0.024, out: 0.018, e: 5 }, side, { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.17, 0.03], y: [0.262, 0.252], h: 0.025, out: 0.018, e: 5 }, side, { f: 'satin', j: 2 }),
      ...(ergo ? [] : range(4, (r) => range(11, (i) => flank(B, 1, { z: [-0.44 + i * 0.075, -0.425 + i * 0.075], y: [0.09 + r * 0.03, 0.09 + r * 0.03], h: 0.005, out: 0.004, e: 3 }, 'c3c8d0', { m: 1 }))).flat()),
      ...cord('eef0f3', 'dfe2e7', { y: 0.12, z: 0.61, r: 0.023 }), ...skates('c3c8d0', 0.4, -0.42),
    ],
    joints: [{ ...roll(0.245, 0.32), at: [x, 0.245, 0.32] }, press(1), press(1)], view: VIEW,
  };
}
/** TUF M3: waisted, a raised spine down its middle, yellow light along the back of both sides. */
function m3() {
  const B = form({ L: 1.23, w: [[-1, 0.3], [-0.45, 0.33], [0.12, 0.29], [0.6, 0.325], [1, 0.31]], t: [[-1, 0.2], [-0.35, 0.405], [0, 0.39], [0.55, 0.29], [1, 0.19]], n: [[-1, 2.3], [0, 2.7], [1, 3.2]], tail: 2.2, nose: 4.6, end: [0.12, 0.12] }), c = '2d2f34', line = '08080a', Y = 'f2d60e';
  return {
    parts: [
      hull(B, c, { f: 'matte' }), under(B, '141518'), strip(B, { z: [-0.08, 0.6], w: 0.07, up: 0.006, e: 7 }, '26282c', { f: 'satin' }), seam(B, [[0.072, 0.58], [0.074, 0.25], [0.06, 0], [0, -0.085]], line, 0.005, { m: 1 }), strip(B, { z: [0.2, 0.44], w: 0.042, up: 0.009, e: 5 }, '050506', { f: 'matte' }),
      wheel(0.245, 0.32, 0.114, 0.056, '43464e', { j: 0 }), strip(B, { z: [0.06, 0.155], w: 0.026, up: 0.022, e: 4 }, '4a4d55', { f: 'gloss' }),
      over(B, 1, [[0.25, 0.12], [0.262, 0.15]], [[0.262, 0.2], [0.22, 0.36], [0.17, 0.52]], line, 0.006, { m: 1 }),
      ...[1, -1].flatMap((s) => [flank(B, s, { z: [-0.3, -0.15], y: [0.185, 0.225], h: 0.008, out: 0.007, e: 4 }, Y, { f: 'glow' }), flank(B, s, { z: [-0.45, -0.3], y: [0.15, 0.185], h: 0.008, out: 0.007, e: 4 }, Y, { f: 'glow' })]), tube(range(9, (i) => { const a = ((i - 4) / 4) * 0.9; return [0.2 * sin(a), 0.115, -0.52 - 0.09 * cos(a)]; }), [0.01, 0.01], Y, { f: 'glow' }),
      flank(B, 1, { z: [0.05, 0.22], y: [0.245, 0.215], h: 0.025, out: 0.018, e: 5 }, '4a4d55', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.13, 0.035], y: [0.258, 0.248], h: 0.026, out: 0.018, e: 5 }, '4a4d55', { f: 'satin', j: 2 }),
      ...cord('1c1d21', '27292e', { y: 0.12, z: 0.6 }), ...skates('e3e5e9', 0.4, -0.42),
    ],
    joints: [roll(0.245, 0.32), press(1), press(1)], view: VIEW,
  };
}

/* ---------- Mats. 1 = 100 mm. ---------- */
/** Artisan's: Japanese cloth with a stitched hem in its own colour; one end rolled as it comes in its tube. */
const artisan = ({ top, hem, base = '26282d', turns = 0.95, weave, w = 4.9, d = 4.2 }) => ({ parts: rolled({ w, d, t: 0.045, r: 0.22, turns, R: 0.36, side: -1, top, base, hem, wide: 0.06, art: weave ? (room, y) => weave(room, y) : undefined }), view: FLAT });
/** Fine threads: `n` lines across, `lean` slanting. */
const threads = (c, n, lean, w = 0.012) => (room, y) => range(n, (i) => { const x = -3.4 + (i * 6.8) / n; return print([[x, -2.3], [x + w, -2.3], [x + w + lean, 2.3], [x + lean, 2.3]], c, y - 0.003, room); }).flat();
const waves = (c) => (room, y) => range(9, (i) => print(stroke([[-2.6, -1.8 + i * 0.45], [-1.2, -1.7 + i * 0.45], [0, -1.82 + i * 0.45], [1.2, -1.7 + i * 0.45], [2.6, -1.8 + i * 0.45]], [[0, 0.014], [1, 0.014]]), c, y - 0.003, room)).flat();
/** ROG Sheath, the red one: sparks of red thread flying off from the middle. */
const sheathRed = () => rolled({ w: 9, d: 4.4, t: 0.034, r: 0.14, turns: 1.2, R: 0.36, side: -1, hem: '1b1c20', top: '26272c', base: 'a01c26', art: (room, y) => range(74, (i) => {
  const h = (k) => { const v = sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); }, a = h(1) * 2 * PI, r = 0.2 + h(2) ** 0.7 * 1.5, x = 1.0 + r * 1.55 * cos(a), v = r * sin(a), l = 0.16 + 0.34 * h(3), w = 0.016 + 0.03 * (1.7 - r) * h(4), t = 0.25 + 0.3 * h(5);
  return print([[x - l, v - l * t], [x, v - l * t * 0.4 - w], [x + l, v + l * t], [x, v - l * t * 0.4 + w]], r < 0.8 ? 'e0303a' : r < 1.3 ? 'a82430' : '6b1c26', y, room);
}).flat() });
/** Aim Lab: a great pale-edged A of shadow, a ruler of ticks at the foot, mint hem. */
const aimLab = () => { const y = 0.044; return [
  ...flatMat({ w: 5.08, d: 4.2, t: 0.04, r: 0.16, top: '26282c', base: '15161a', hem: '6fbcae', wide: 0.04 }), ...print([[-1.75, -1.7], [1.75, -1.7], [0.2, 2.02], [-0.2, 2.02]], '1b1c20', y), ...print([[-0.62, -1.7], [0.62, -1.7], [0, -0.5]], '3a3d43', y + 0.003),
  ...range(47, (i) => box([0.018, 0.006, i % 5 ? 0.16 : 0.3, 0.001], i % 5 ? '7d828b' : 'c3c8d0', [-2.3 + i * 0.1, y, 1.86 - (i % 5 ? 0 : 0.03)], { f: 'matte' })),
]; };
/** Superglide 3: a sheet of pale frosted glass on a white foot, its edge ground and bright. */
const glass = () => { const W = 4.9, D = 4.2, up = { r: [-90, 0, 0] }, line = oblong(W, D, 0.12); return [
  cut(oblong(W - 0.06, D - 0.06, 0.1), 0.02, 'f1f4f3', [0, 0.012, 0], { ...up, e: 0.005, f: 'rubber' }), cut(line, 0.045, 'a8d8cc', [0, 0.043, 0], { ...up, e: 0.012, f: 'gloss' }), cut(oblong(W - 0.04, D - 0.04, 0.11), 0.004, 'b4ded3', [0, 0.066, 0], { ...up, e: 0.001, f: 'satin' }),
  tube([...line, line[0]].map(([x, z]) => [x, 0.05, z]), [0.009, 0.009], '9fd3c6', { f: 'gloss' }),
]; };

/* ---------- Headsets. ---------- */
/** Cooler Master CH351: round deep cups in a metal fork, a full soft band, a bent microphone with a foam tip. */
function ch351() {
  const y = 0.5;
  return { parts: [
    ...cushion(0.41, 0.44, 2.1, '26272c', [0.45, y], { d: 0.23, rim: 0.18 }), cyl([0.36, 0.38, 0.12, 0.03], '26282d', [0.6, y, 0], { r: OUT, m: 1, f: 'satin' }), cyl([0.31, 0.335, 0.05, 0.016], '3a3c42', [0.675, y, 0], { r: OUT, m: 1, f: 'metal' }), cyl([0.27, 0.275, 0.014, 0.005], '303238', [0.702, y, 0], { r: OUT, m: 1, f: 'metal' }),
    // The fork over each cup, its two pivots.
    ...[1, -1].map((s) => tube(range(13, (i) => { const a = (i / 12) * PI; return [s * 0.63, y + 0.02 + 0.42 * sin(a), 0.42 * cos(a)]; }), [0.032, 0.032], '565a63', { f: 'metal' })), ...[0.42, -0.42].map((z) => cyl([0.045, 0.045, 0.06, 0.01], '17181b', [0.63, y, z], { r: OUT, m: 1 })),
    box([0.075, 0.2, 0.2, 0.02], '202227', [0.645, 1.06, 0], { m: 1, f: 'satin' }), box([0.03, 0.2, 0.09, 0.008], '7d828b', [0.64, 0.98, 0], { m: 1, f: 'metal' }), band({ rx: 0.71, top: 1.7, y0: 1.18, foot: 1.12, th: 0.11, d: 0.29, n: 2.15, e: 0.05 }, '2a2b30', { f: 'soft' }), band({ rx: 0.718, top: 1.71, y0: 1.18, foot: 1.12, th: 0.03, d: 0.2, n: 2.15, e: 0.012 }, '34363c', { f: 'satin' }),
    ...range(2, (i) => box([0.03, 0.05, 0.05, 0.01], '45484f', [0.6, y - 0.14 + i * 0.1, -0.375], { f: 'rubber' })), ...moves([tube([[0.6, 0.18, 0.2], [0.62, 0.1, 0.34], [0.58, 0.05, 0.56], [0.44, 0.07, 0.74]], [0.02, 0.018], '1d1e22', { f: 'rubber' }), blob([0.06, 0.055, 0.055], '3a3c42', [0.41, 0.08, 0.78], { f: 'soft' })]), cyl([0.04, 0.04, 0.07, 0.01], '17181b', [0.6, 0.19, 0.2], { r: FACE }),
    // The receiver it comes with.
    box([0.15, 0.055, 0.24, 0.02], '26282d', [-0.25, 0.03, 0.55], { r: [0, 24, 0] }), box([0.12, 0.045, 0.12, 0.004], 'c9ccd4', [-0.177, 0.03, 0.715], { r: [0, 24, 0], f: 'metal' }),
  ], joints: [swing([0.6, 0.18, 0.2])], view: HEAD };
}
/** TUF H1 Wireless: a frame of two thin hoops, a strap that hangs under it, soft-square cups, a long straight microphone, its small USB-C block. */
function h1() {
  const y = 0.5, cup = rounded([[-0.31, -0.33, 0.2], [0.33, -0.36, 0.2], [0.36, 0.3, 0.2], [-0.33, 0.37, 0.2]]);
  return { parts: [
    ...cushion(0.38, 0.43, 2.5, '26272c', [0.44, y], { d: 0.2, f: 'cloth', rim: 0.17 }), ear(cup.map(([a, b]) => [a * 1.08, b * 1.08]), 0.09, '1f2024', [0.58, y], { e: 0.03, f: 'satin' }), ear(cup, 0.09, '303238', [0.65, y], { e: 0.035, f: 'matte' }), ear(cup.map(([a, b]) => [a * 0.8, b * 0.8]), 0.012, '3a3c43', [0.698, y], { e: 0.004, f: 'gloss' }),
    ...[0.13, -0.13].map((z) => band({ rx: 0.73, top: 1.76, y0: 1.1, foot: 0.98, th: 0.045, d: 0.055, n: 2.15, e: 0.015, z }, '2d2f34', { f: 'satin' })), box([0.05, 0.36, 0.34, 0.03], '2d2f34', [0.7, 0.93, 0], { m: 1, f: 'satin' }), box([0.06, 0.2, 0.12, 0.02], '1b1c20', [0.665, 0.8, 0], { m: 1 }),
    crown({ rx: 0.68, top: 1.56, y0: 1.06, th: 0.035, d: 0.27, n: 2.2, from: 3, to: 177, e: 0.012 }, '34363c', { f: 'soft' }), ...range(3, (i) => box([0.012, 0.09, 0.014, 0.003], '565a63', [0.727, 0.98, -0.05 + i * 0.05], { m: 1, r: [20, 0, 0] })),
    ...moves([tube([[0.66, 0.27, 0.24], [0.7, 0.2, 0.42], [0.64, 0.06, 0.92]], [0.013, 0.012], '1b1c20', { f: 'rubber' }), box([0.05, 0.06, 0.13, 0.016], '34363c', [0.63, 0.05, 0.98], { r: [14, -8, 0] })]), cyl([0.03, 0.034, 0.06, 0.01], '17181b', [0.66, 0.27, 0.23], { r: FACE }),
    ...range(3, (i) => box([0.05, i ? 0.05 : 0.09, 0.022, 0.008], '4a4d54', [0.58, 0.36 + i * 0.1, -0.372])), box([0.36, 0.08, 0.17, 0.045], '26282d', [-0.12, 0.04, 0.62], { r: [0, 18, 0] }), box([0.09, 0.034, 0.1, 0.016], 'c9ccd4', [-0.08, 0.04, 0.745], { r: [0, 18, 0], f: 'metal' }),
  ], joints: [swing([0.66, 0.27, 0.24])], view: HEAD };
}
/** G335: one thin loop from cup to cup, split in two rails, and a bright patterned strap across it. */
function g335() {
  const y = 0.5, cup = rounded([[-0.29, 0.38, 0.12], [0.24, 0.42, 0.14], [0.36, 0.02, 0.14], [0.22, -0.4, 0.16], [-0.2, -0.42, 0.16], [-0.35, -0.02, 0.14]]), V = '7a3f94', T = '2f9fd0';
  const strap = (from, to, c, o = {}) => crown({ rx: 0.672, top: 1.55, y0: 1.02, th: 0.026, d: 0.25, n: 2.15, from, to, e: 0.008, ...o }, c, { f: 'cloth' });
  return { parts: [
    ...cushion(0.36, 0.43, 2.4, '2a2b30', [0.44, y], { d: 0.23, f: 'cloth', rim: 0.17 }), ear(cup, 0.1, '26272c', [0.59, y], { e: 0.03, f: 'satin' }), ear(cup.map(([a, b]) => [a * 0.82, b * 0.82]), 0.05, '34363c', [0.648, y], { e: 0.022, f: 'gloss' }),
    ...[0.095, -0.095].map((z) => band({ rx: 0.72, top: 1.72, y0: 1.08, foot: 0.96, th: 0.05, d: 0.06, n: 2.1, e: 0.018, z }, '2d2f34', { f: 'satin' })), box([0.055, 0.42, 0.25, 0.026], '2d2f34', [0.692, 0.86, 0], { m: 1, f: 'satin' }),
    // The strap goes from violet to blue and back, dashes of the other colour in it.
    ...[[4, 34, V], [34, 62, '5a5cb8'], [62, 118, T], [118, 146, '5a5cb8'], [146, 176, V]].map(([a, b, c]) => strap(a, b, c)), ...range(11, (i) => strap(40 + i * 9, 45 + i * 9, i % 2 ? V : '58c8e8', { rx: 0.675, top: 1.553, th: 0.006, d: 0.05 + (i % 3) * 0.05 })), box([0.03, 0.17, 0.24, 0.012], V, [0.665, 1.06, 0], { m: 1, f: 'satin' }), ...[0.03, -0.03].map((q) => box([0.012, 0.022, 0.15, 0.004], '26272c', [0.647, 1.06 + q, 0], { m: 1 })),
    cyl([0.05, 0.055, 0.05, 0.012], '17181b', [0.68, 0.25, 0.16], { r: OUT }), ...moves([box([0.04, 0.055, 0.42, 0.018], '1c1d21', [0.7, 0.18, 0.36], { r: [16, 0, 0] }), box([0.05, 0.065, 0.16, 0.02], '26272c', [0.69, 0.1, 0.6], { r: [16, -10, 0] })]),
    cyl([0.035, 0.035, 0.03, 0.006], '45484f', [0.58, 0.46, -0.355], { r: FACE, f: 'rubber' }), ...lead(0.58, 0.09, '202125'),
  ], joints: [swing([0.7, 0.25, 0.16], -105)], view: HEAD };
}
/** G432: great angular cups standing on steel arms, a blue seam round each, blue cloth within. */
function g432() {
  const y = 0.52, blue = '2a8fdc', cup = rounded([[-0.27, 0.42, 0.1], [0.22, 0.42, 0.1], [0.38, 0.16, 0.1], [0.3, -0.34, 0.12], [0.06, -0.47, 0.12], [-0.24, -0.4, 0.12], [-0.37, 0.05, 0.12]]), k = (s) => cup.map(([a, b]) => [a * s, b * s]);
  return { parts: [
    ...cushion(0.37, 0.45, 2.5, '26272c', [0.43, y], { d: 0.22, rim: 0.16, inner: '2478bc' }), ear(k(1.02), 0.035, blue, [0.555, y], { e: 0.01, f: 'satin' }), ear(k(1), 0.12, '26272c', [0.63, y], { e: 0.04, f: 'satin' }), ear(k(0.72), 0.06, '34363c', [0.695, y - 0.01], { e: 0.024, f: 'gloss' }), ear(k(0.76), 0.02, '101114', [0.69, y - 0.01], { e: 0.006, f: 'matte' }),
    ear(rounded([[-0.17, 0, 0.03], [0.17, 0, 0.03], [0.13, 0.3, 0.05], [-0.13, 0.3, 0.05]]), 0.08, '2a2b30', [0.645, 0.92], { e: 0.02, f: 'gloss' }), box([0.022, 0.24, 0.11, 0.006], 'c3c8d0', [0.645, 1.24, 0], { m: 1, f: 'metal' }), ...range(4, (i) => cyl([0.012, 0.012, 0.008, 0.002], '6d717a', [0.69, 1.0 + (i >> 1) * 0.12, i % 2 ? 0.07 : -0.07], { r: OUT, m: 1, f: 'metal' })),
    band({ rx: 0.715, top: 1.8, y0: 1.36, foot: 1.28, th: 0.1, d: 0.27, n: 2.4, e: 0.04 }, '2a2b30', { f: 'soft' }), band({ rx: 0.73, top: 1.815, y0: 1.36, foot: 1.24, th: 0.035, d: 0.23, n: 2.4, e: 0.014 }, '303238', { f: 'gloss' }),
    cyl([0.06, 0.065, 0.06, 0.014], '17181b', [0.67, 0.22, 0.12], { r: OUT }), ...moves([box([0.045, 0.06, 0.46, 0.02], '1c1d21', [0.7, 0.15, 0.36], { r: [16, 0, 0] }), box([0.05, 0.07, 0.16, 0.02], '2d2f34', [0.69, 0.065, 0.63], { r: [16, -10, 0] })]),
    cyl([0.03, 0.03, 0.05, 0.006], '45484f', [0.62, 0.46, -0.37], { r: FACE, f: 'rubber' }), ...lead(0.58, 0.09, '202125'),
  ], joints: [swing([0.7, 0.22, 0.12], -105)], view: HEAD };
}

const id = (k) => `g-centralcomputer-${k}`;
const BLACK = '2b2d31';
export default {
  [id('ep2-69808')]: nano(), [id('80ej')]: controllers['g-microcenter-703058'], [id('plxpm101')]: xpad(),
  'g-colamco-ep2-29929': xboxPad({ c: '34363d', dpad: '565a65', dish: '1d1e22', bumper: '43464f', back: '2d2f35' }),
  [id('ep2-29935')]: xboxPad({ c: 'dc1c1c', dpad: '3a3c43', dish: '15161a', bumper: '2d2f35', back: 'eef0f2', thumb: 'b01418', letters: Array(4).fill('ff4a44'), key: 'b81a1a' }),
  [id('ep2-29911')]: xboxPad({ c: 'e8318a', dpad: '3a3c43', dish: '15161a', bumper: '2d2f35', back: 'eef0f2', thumb: 'c42472', letters: Array(4).fill('ff6cb0'), key: 'c42472' }),
  [id('910-005790')]: g203(), [id('910-005851')]: g203({ c: '8f94cc', line: '4d4580', slot: '3a2460', tyre: '5a3f8c', key: '5a3f8c', side: '7d82bc', cable: 'eceaf4', tip: 'dcd8ec' }),
  [id('910-005280')]: g305({ c: BLACK, line: '08080a', slot: '15161a', tyre: '3a3c42', key: '8b8f98', side: '4a4d55', low: '141518' }), [id('910-006012')]: g305({ c: '1f74c8', line: '0c3a70', slot: '2cb8b4', tyre: '1f8f90', key: '4fd6cf', side: '1a62ac', low: '155090' }),
  [id('910-005630')]: g403(), [id('910-005638')]: g403({ wireless: true }),
  [id('910-007205')]: g309({ c: 'f2f3f5', line: '6d727b', band: 'b3b8c0', tyre: '9a9fa8', key: 'dfe2e7' }), [id('910-007197')]: g309({ c: BLACK, line: '08080a', band: '565a63', tyre: '4a4d55', key: '3f4147' }),
  [id('910-006136')]: g502(), [id('ms-001nw-02')]: lift({ ergo: true }), [id('ms-001nw-04')]: lift({}), [id('p309-tuf-m3-gen-ii')]: m3(),
  [id('fx-zr-xs-xl-b')]: artisan({ top: '3a3f42', hem: '26282b', weave: threads('3e4346', 34, 0) }), [id('fx-zr-sf-xl-d')]: artisan({ top: 'e07c34', hem: 'f07a10', weave: threads('e6853e', 34, 0) }),
  [id('fx-hi-sf-xl-n')]: artisan({ top: '2c3580', hem: '1f2766', turns: 1.1, weave: waves('313a86') }), [id('fx-hi-sf-xl-r')]: artisan({ top: 'c81e40', hem: 'a81430', turns: 1.1, weave: waves('ce2444') }), [id('fx-hi-md-xl-b')]: artisan({ top: '2b2a33', hem: '1b1a20', turns: 1.1, weave: waves('393844') }),
  [id('fx-t99-md-xl-b')]: artisan({ top: '1f1d1c', hem: '141312', turns: 1.25, weave: threads('2f2c2a', 26, 1.6, 0.02) }), [id('fx-k83-sf-xl-b')]: artisan({ top: '2b2a27', hem: '181715', turns: 0.8, weave: (room, y) => [...threads('393834', 20, 3)(room, y), ...threads('393834', 20, -3)(room, y)] }),
  [id('nc16-rog-hone-ace')]: { parts: aimLab(), view: FLAT }, [id('rog-sheath')]: { parts: sheathRed(), view: FLAT }, [id('sgpxlw3s')]: { parts: glass(), view: FLAT },
  [id('ch351')]: ch351(), [id('981-001562')]: g321(), [id('tufgamingh1wl')]: h1(), [id('981-000977')]: g335(), [id('981-000769')]: g432(),
};

export { artisan, g305, threads, under };
