/** HYTE's headset, desk pad and lit desk mat. By eye from the maker's pages; no picture is used. 1 = 100 mm. */
import { box, cap, cut, cyl, rounded, tube } from '../kit.mjs';
import { crown, cushion, ear, HEAD, moves, OUT, oval, over, swing } from './mc-audio-keys.mjs';

const { cos, PI, sin } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sheet = (a, b, r) => rounded([[-a, -b, r], [a, -b, r], [a, b, r], [-a, b, r]]);
const FLAT = [90, 0, 0];

/** Pale grey all over; a bright steel arm comes down the back half of each shell. */
function hg10() {
  const y = 0.5, c = 'd9dadd', steel = 'aeb2ba';
  // The arm: a half moon just outside the shell's rim, from over the top down to the middle of its back.
  const arc = (r, a, b) => range(25, (i) => { const t = ((a + ((b - a) * i) / 24) * PI) / 180; return [cos(t) * 0.4 * r, sin(t) * 0.5 * r]; });
  return {
    parts: [
      ...cushion(0.39, 0.49, 2.2, 'cfd0d4', [0.45, y], { d: 0.2, rim: 0.17, inner: '9c9ea5' }),
      ear(oval(0.4, 0.5, 2.2), 0.13, c, [0.59, y], { e: 0.045, f: 'satin' }),
      ear(oval(0.355, 0.455, 2.2), 0.12, 'e2e3e6', [0.67, y], { e: 0.055, f: 'satin' }),
      ear([...arc(1.06, 84, 190), ...arc(0.94, 84, 190).reverse()], 0.085, steel, [0.64, y], { e: 0.01, f: 'metal' }),
      // The hinge block over it, and the arm's foot in the band.
      box([0.13, 0.2, 0.2, 0.04], c, [0.655, 1.09, 0], { m: 1, f: 'satin' }),
      cyl([0.05, 0.05, 0.08, 0.01], steel, [0.65, 0.99, 0], { m: 1, f: 'metal' }),
      over({ rx: 0.7, top: 1.72, y0: 1.2, foot: 1.12, th: 0.05, d: 0.2, n: 2.1 }, c, { f: 'satin' }),
      crown({ rx: 0.715, top: 1.74, y0: 1.2, th: 0.1, d: 0.26, n: 2.1, from: 22, to: 158, e: 0.022 }, 'd2d3d7', { f: 'soft' }),
      // The wheel and the button at the back edge.
      cyl([0.05, 0.05, 0.05, 0.008], 'b9bbc1', [0.6, 0.23, -0.31], { r: OUT, f: 'satin' }),
      cyl([0.035, 0.035, 0.03, 0.008], 'c3c5ca', [-0.6, 0.27, -0.34], { r: [60, 0, 0], f: 'satin' }),
      cyl([0.035, 0.04, 0.05, 0.01], 'b9bbc1', [0.63, 0.2, 0.24], { r: OUT }),
      ...moves([
        tube([[0.65, 0.2, 0.24], [0.68, 0.15, 0.42], [0.62, 0.12, 0.66], [0.48, 0.13, 0.82]], [0.02, 0.017], '8f929a', { f: 'rubber' }),
        cap([0.04, 0.09], '5a5d65', [0.44, 0.135, 0.86], { r: [0, 35, 90], f: 'soft' }),
      ]),
    ],
    joints: [swing([0.65, 0.2, 0.24])], view: HEAD,
  };
}

/** 900 by 400: midnight blue, with a headset, a keyboard and a mouse drawn on it in yellow lines. */
function dp900() {
  const gold = 'e8b93a', top = 0.042, w = 0.012;
  const line = (pts) => tube(pts.map(([x, z]) => [x, top, z]), [w, w], gold, { f: 'matte' });
  const frame = (x, z, a, b, r, t = 0.022) => cut(sheet(a, b, r), 0.006, gold, [x, top, z], { r: FLAT, h: [sheet(a - t, b - t, Math.max(0.005, r - t))], e: 0.001, f: 'matte' });
  const keys = [range(15, () => 1), [1.5, ...range(12, () => 1), 1.5], [1.75, ...range(11, () => 1), 2.25], [2.25, ...range(10, () => 1), 1.75, 1], [1.25, 1.25, 1.25, 6.25, 1, 1, 1, 1, 1]];
  const pitch = 0.143;
  return {
    parts: [
      cut(sheet(4.5, 2, 0.16), 0.036, '1c2c5c', [0, 0.02, 0], { r: FLAT, e: 0.006, f: 'cloth' }),
      cut(sheet(4.51, 2.01, 0.17), 0.012, '101a38', [0, 0.008, 0], { r: FLAT, e: 0.003, f: 'rubber' }),
      frame(0, -0.17, 1.17, 0.42, 0.05),
      ...keys.flatMap((row, z) => { let x = -row.reduce((s, k) => s + k, 0) / 2; return row.map((k) => { const at = x + k / 2; x += k; return box([k * pitch - 0.035, 0.006, pitch - 0.035, 0.002], gold, [at * pitch, top, -0.17 + (z - 2) * pitch], { f: 'matte' }); }); }),
      // The headset, on the left; the mouse, on the right.
      line(range(21, (i) => { const t = PI + (i * PI) / 20; return [-3.1 + 0.3 * cos(t), -0.2 + 0.36 * sin(t)]; })),
      frame(-3.38, -0.08, 0.075, 0.17, 0.06), frame(-2.82, -0.08, 0.075, 0.17, 0.06),
      line([[-2.82, 0.09], [-2.86, 0.18], [-3.02, 0.22]]),
      frame(2.95, -0.24, 0.18, 0.27, 0.15), line([[2.95, -0.5], [2.95, -0.36]]), frame(2.95, -0.31, 0.03, 0.06, 0.02, 0.012),
    ],
    view: [-0.3, 0.9],
  };
}

/** 900 by 370, 5 mm: black cloth in a band of light, its cable box on the far left corner. */
function cnvs() {
  const hues = ['f04a3a', 'f7922b', 'f5d02c', '8fdc3c', '3fd0a0', '35a4f0', '5a5cf0', 'c046e8'];
  const edge = (() => {
    const a = 4.5, b = 1.85, r = 0.2, n = 8, out = [];
    for (const [x, z, s] of [[a - r, -b + r, -90], [a - r, b - r, 0], [-a + r, b - r, 90], [-a + r, -b + r, 180]])
      for (let i = 0; i <= n; i += 1) { const t = ((s + (i * 90) / n) * PI) / 180; out.push([x + r * cos(t), 0.028, z + r * sin(t)]); }
    out.push(out[0]);
    // Even steps along the line, so every colour gets the same length.
    const far = [0]; out.slice(1).forEach((p, i) => far.push(far[i] + Math.hypot(p[0] - out[i][0], p[2] - out[i][2])));
    return (u) => { const d = u * far.at(-1), i = Math.max(1, far.findIndex((v) => v >= d - 1e-9)), k = (d - far[i - 1]) / (far[i] - far[i - 1] || 1); return out[i].map((v, q) => out[i - 1][q] + (v - out[i - 1][q]) * k); };
  })();
  const N = 16;
  return {
    parts: [
      cut(sheet(4.46, 1.81, 0.18), 0.05, '26272c', [0, 0.027, 0], { r: FLAT, e: 0.006, f: 'cloth' }),
      ...range(N, (i) => tube(range(9, (k) => edge((i + k / 8) / N)), [0.028, 0.028], hues[i % 8], { f: 'glow' })),
      box([0.34, 0.11, 0.8, 0.05], '1a1b1f', [-4.38, 0.075, -1.5], { f: 'satin' }),
      box([0.02, 0.01, 0.5, 0.004], '3a3c42', [-4.28, 0.131, -1.5], { f: 'gloss' }),
      tube([[-4.4, 0.07, -1.88], [-4.4, 0.05, -2.1], [-4.1, 0.03, -2.4], [-3.5, 0.03, -2.45], [-2.9, 0.03, -2.65]], [0.024, 0.024], '34363c', { f: 'rubber' }),
    ],
    view: [-0.35, 0.8],
  };
}

export default { 'g-hyte-hs-hyte-001': hg10(), 'g-hyte-mou-hyte-001-bk': dp900(), 'g-hyte-mat-hyte-cnvs-b': cnvs() };
