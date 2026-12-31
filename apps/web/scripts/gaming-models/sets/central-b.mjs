/** Central Computers, second batch: desk speakers, soundbars, a microphone, keyboards and cloth mats. Measured on the shop's photos; no picture is used, no lettering, no logos. */
import { blob, box, cut, cyl, ring, rounded, tube, turn } from '../kit.mjs';
import { board, seventyFive, sixtyFive } from './mc-audio-keys.mjs';
import { flatMat } from './mc-mice-pads.mjs';

const { cos, sin, PI, sqrt } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const RAINBOW = ['f0473a', 'f7822b', 'f5c62c', '9bdc3c', '3fd06a', '2fcfc0', '35a4f0', '4a68f0', '8a52ea', 'd446cf'];

/* ---------- Creative's Pebbles: balls with a face cut across them at 45 degrees. 1 = 100 mm. ---------- */
const T = PI / 4, R = 0.6, H = 0.43, LEAN = { r: [45, 0, 0] };
/** A point on the face of the ball at `cx`: `u` to the right, `v` up the slope, `d` out of it. */
const onFace = (cx, u, v, d = 0) => [cx + u, R + (H + d) * cos(T) + v * sin(T), (H + d) * sin(T) - v * cos(T)];
function ball(cx, { c, face, faceF = 'satin', foot, knob, control, glow, dots, side }) {
  const rf = sqrt(R * R - H * H), at = [cx, R, 0];
  const parts = [
    turn([[0, -R], ...range(23, (i) => { const a = -PI / 2 + ((i + 1) / 23) * (Math.asin(H / R) + PI / 2); return [R * cos(a), R * sin(a)]; }), [rf - 0.012, H + 0.006], [rf - 0.03, H]], c, at, { ...LEAN, f: 'satin' }),
    // The face dips towards the cone; a rubber ring, the copper cone and its dome.
    turn([[rf - 0.02, H + 0.004], [0.31, H - 0.006, 0.01], [0.275, H - 0.05]], face, at, { ...LEAN, f: faceF }), turn([[0.285, H - 0.05], [0.265, H - 0.012, 0.012], [0.222, H - 0.02, 0.012], [0.205, H - 0.07]], '17181b', at, { ...LEAN, f: 'rubber' }),
    turn([[0.212, H - 0.05], [0.16, H - 0.07], [0.08, H - 0.055], [0, H - 0.05]], 'cf9470', at, { ...LEAN, f: 'metal' }), cyl([0.33, 0.35, 0.06, 0.012], foot, [cx, 0.03, 0], { f: 'rubber' }),
  ];
  if (glow) parts.push(cyl([0.352, 0.36, 0.035, 0.01], glow, [cx, 0.035, 0], { f: 'glow' }));
  if (control) {
    parts.push({ ...cyl([0.05, 0.062, 0.12, 0.02], knob, onFace(cx, 0, -0.345, 0.05), { ...LEAN, f: 'satin' }), j: 0 }, { ...box([0.008, 0.006, 0.035, 0.002], 'c9ccd4', onFace(cx, 0, -0.325, 0.112), LEAN), j: 0 });
    parts.push(blob([0.011, 0.011, 0.011], '46b4f0', onFace(cx, -0.11, -0.318, 0.003), { f: 'glow' }), cyl([0.024, 0.024, 0.012, 0.003], knob, onFace(cx, 0.115, -0.315, 0.004), { ...LEAN, f: 'satin' }));
  }
  // Points of light that climb the outer side in slanted rows.
  if (dots) {
    const s = Math.sign(cx);
    for (let i = 0; i < 9; i++) for (let k = 0; k < 13; k++) {
      const el = -0.62 + i * 0.105, az = 0.38 + k * 0.095 + (i % 2) * 0.047, p = [s * cos(el) * sin(az), sin(el), cos(el) * cos(az)];
      if (p[1] * cos(T) + p[2] * sin(T) > H / R - 0.05 || k > 5 + i) continue;
      parts.push(blob([0.0135, 0.0135, 0.0135], '2f7df0', [cx + p[0] * (R - 0.004), R + p[1] * (R - 0.004), p[2] * (R - 0.004)], { f: 'glow' }));
    }
  }
  // The round plate that moves with the bass, on the outer side.
  if (side) parts.push(cyl([0.25, 0.26, 0.06, 0.014], '17181b', [cx + Math.sign(cx) * (R - 0.06), R, -0.02], { r: [0, 0, 90], f: 'rubber' }), cyl([0.19, 0.19, 0.02, 0.006], '3a3c42', [cx + Math.sign(cx) * (R - 0.022), R, -0.02], { r: [0, 0, 90], f: 'metal' }));
  return parts;
}
const pebbles = (o) => ({
  parts: [
    ...ball(-0.72, o), ...ball(0.72, { ...o, control: true }),
    tube([[-0.66, 0.16, -0.38], [-0.5, 0.04, -0.62], [0, 0.026, -0.72], [0.5, 0.04, -0.62], [0.66, 0.16, -0.38]], [0.022, 0.022], o.wire, { f: 'rubber' }), tube([[0.84, 0.16, -0.38], [0.98, 0.04, -0.6], [1.3, 0.026, -0.62]], [0.022, 0.02], o.wire, { f: 'rubber' }),
  ],
  joints: [{ label: 'Turn the volume', at: onFace(0.72, 0, -0.345), axis: [0, cos(T), sin(T)], by: 200 }], view: [-0.32, 0.2],
});

/* ---------- Sound Blaster soundbars. ---------- */
/** `W` long; its section is a block with a slanted front. A knob in the right end, light under the front edge. */
function bar({ W, D, Y, c, trim, knob, holes, remote }) {
  const y0 = 0.09, sec = rounded([[-D / 2, y0, 0.05], [D / 2, y0, 0.05], [D / 2, y0 + Y * 0.66, 0.06], [D * 0.3, y0 + Y, 0.06], [-D * 0.3, y0 + Y, 0.08]]), X = { r: [0, 90, 0] }, END = { r: [0, 0, 90] }, lean = Math.atan((D * 0.2) / Y), deg = (-lean * 180) / PI;
  const front = (q, d = 0) => [y0 + Y * q + d * sin(lean), D / 2 - D * 0.2 * q + d * cos(lean)], kx = W / 2 + 0.05, ky = y0 + Y * 0.47;
  const parts = [
    cut(sec, W - 0.08, c, [0, 0, 0], { ...X, e: 0.012, f: 'satin' }), ...[-1, 1].map((s) => cut(sec.map(([z, y]) => [z * 1.015, y0 + Y / 2 + (y - y0 - Y / 2) * 1.02]), 0.06, trim, [s * (W / 2 - 0.02), 0, 0], { ...X, e: 0.018, f: 'satin' })),
    // The grille: rows of slots, or ribs of cloth where the front is black.
    ...(holes
      ? range(11, (i) => range(Math.floor((W - 0.3) / 0.075), (k) => { const [y, z] = front(0.14 + i * 0.07, 0.001); return box([0.036, 0.012, 0.004, 0.001], holes, [-W / 2 + 0.17 + k * 0.075 + (i % 2) * 0.037, y, z], { r: [deg, 0, 0], f: 'matte' }); })).flat()
      : range(15, (i) => { const [y, z] = front(0.12 + i * 0.053, 0.001); return box([W - 0.2, 0.008, 0.005, 0.001], '34363c', [0, y, z], { r: [deg, 0, 0], f: 'matte' }); })),
    ...RAINBOW.map((k, i) => box([(W - 0.24) / 10 + 0.001, 0.022, 0.04, 0.006], k, [((i - 4.5) * (W - 0.24)) / 10, y0 - 0.006, D / 2 - 0.05], { f: 'glow' })),
    ...[-0.36, 0.36].map((k) => box([0.16, 0.1, D * 0.7, 0.02], '1b1c20', [k * W, 0.05, -0.02], { f: 'rubber' })),
    ring([Y * 0.36, 0.012], '17181b', [W / 2 + 0.012, ky, 0.02], { r: [0, 90, 0] }), { ...cyl([Y * 0.25, Y * 0.27, 0.1, 0.02], knob, [kx, ky, 0.02], { ...END, f: 'satin' }), j: 0 }, ...range(20, (i) => { const a = (i / 20) * 2 * PI; return { ...box([0.06, 0.012, 0.012, 0.003], trim, [kx - 0.005, ky + Y * 0.262 * cos(a), 0.02 + Y * 0.262 * sin(a)], { r: [(a * 180) / PI, 0, 0] }), j: 0 }; }),
    { ...box([0.006, 0.09, 0.014, 0.002], 'c9ccd4', [kx + 0.052, ky + Y * 0.12, 0.02]), j: 0 }, cyl([0.032, 0.032, 0.012, 0.003], '0c0d0f', [W / 2 + 0.012, y0 + 0.11, D * 0.36], { ...END, f: 'gloss' }),
    ...range(3, (i) => box([0.12, 0.05, 0.012, 0.004], '0c0d0f', [-0.3 + i * 0.24, y0 + Y * 0.3, -D / 2 - 0.004])), tube([[0.6, y0 + Y * 0.3, -D / 2], [0.64, 0.1, -D / 2 - 0.2], [0.95, 0.025, -D / 2 - 0.32], [1.4, 0.025, -D / 2 - 0.22]], [0.022, 0.02], '1b1c20', { f: 'rubber' }),
  ];
  // The control that comes with the long one, laid in front.
  if (remote) parts.push(cut(rounded([[-0.2, -0.75, 0.06], [0.2, -0.75, 0.06], [0.2, 0.75, 0.06], [-0.2, 0.75, 0.06]]), 0.1, '202227', [-1.0, 0.055, 1.05], { r: [-90, 0, 68], e: 0.025, f: 'satin' }), ...range(5, (i) => range(3, (k) => { const u = -0.11 + k * 0.11, v = -0.5 + i * 0.2, a = (68 * PI) / 180; return cyl([0.035, 0.037, 0.02, 0.006], i === 4 && k === 1 ? 'c23a3a' : '4a4d55', [-1.0 + u * cos(a) - v * sin(a), 0.112, 1.05 - u * sin(a) - v * cos(a)], { f: 'rubber' }); })).flat());
  return { parts, joints: [{ label: 'Turn the volume', at: [kx, ky, 0.02], axis: [1, 0, 0], by: 180 }], view: [-0.42, 0.2] };
}

/** Yeti Orb: a cloth ball with a smooth band over it, on a post with three round legs. */
function orb({ c = '1d1e22', cloth = '2f3136', neck = '2b2d31', foot = '3a3c42', plug = '26282d', cable = '202227' } = {}) {
  const Ry = 0.44, y = 1.5, band = { r: [58, 0, -24] };
  const zone = (from, to, r) => range(13, (i) => { const a = from + ((to - from) * i) / 12; return [r * cos(a), r * sin(a)]; });
  return {
    parts: [
      turn([[0, -Ry], ...zone(-1.5, 1.5, Ry), [0, Ry]], cloth, [0, y, 0], { f: 'cloth' }), turn([[Ry - 0.01, 0.02 * Ry], ...zone(0.05, 0.62, Ry + 0.009), [(Ry - 0.012) * cos(0.64), (Ry - 0.012) * sin(0.64)]], c, [0, y, 0], { ...band, f: 'satin' }),
      blob([0.02, 0.02, 0.012], '58d6f0', [0.03, y + 0.05, Ry + 0.004], { f: 'glow' }),
      cyl([0.1, 0.1, 0.62, 0.012], c, [0, 0.83, 0], { f: 'satin' }), cyl([0.115, 0.115, 0.06, 0.012], neck, [0, 1.05, 0], { f: 'satin' }), blob([0.12, 0.11, 0.12], c, [0, 0.52, 0], { f: 'satin' }),
      ...range(3, (i) => { const a = (i * 2 * PI) / 3 + PI / 2; return tube([[0, 0.52, 0], [0.3 * cos(a), 0.31, 0.3 * sin(a)], [0.58 * cos(a), 0.1, 0.58 * sin(a)]], [0.095, 0.092], c, { f: 'satin' }); }), ...range(3, (i) => { const a = (i * 2 * PI) / 3 + PI / 2; return blob([0.055, 0.02, 0.055], foot, [0.57 * cos(a), 0.018, 0.57 * sin(a)], { f: 'rubber' }); }),
      box([0.08, 0.13, 0.055, 0.015], plug, [-0.07, y - Ry - 0.02, -0.16], { r: [18, 0, 0] }), tube([[-0.07, y - Ry - 0.07, -0.18], [-0.3, 0.8, -0.36], [-0.34, 0.3, -0.42], [-0.1, 0.05, -0.5], [0.4, 0.026, -0.5], [0.85, 0.026, -0.3]], [0.024, 0.022], cable, { f: 'rubber' }),
    ],
    view: [-0.42, 0.14],
  };
}

/* ---------- Keyboards. ---------- */
/** Luminkey Magger68: cream caps in a champagne case, five of them clear amber. */
const magger = () => board({
  keys: sixtyFive, body: 'b3a594', bodyF: 'satin', low: 0.17, slope: 0.1, left: 0.06, right: 0.06, back: 0.06, front: 0.06, e: 0.03,
  cap: { h: 0.13, side: 0.018, r: 0.03, c: ([x, z]) => ((z < 1 && x < 1) || (z > 3 && z < 4 && x > 14 && x < 15) || (z > 4 && x > 13) ? 'a2451c' : 'ddd6ca') },
  add: (on, { W, mid, across, b }) => [box([W - 0.1, 0.05, 0.02, 0.008], '8f8171', [mid, 0.03, b - 0.01], { f: 'metal' }), box([0.12, 0.05, 0.03, 0.01], '3a3530', [across * 0.12, 0.17, -0.06]), tube([[across * 0.12, 0.17, -0.06], [across * 0.12, 0.1, -0.24], [across * 0.2, 0.026, -0.36], [across * 0.45, 0.026, -0.34]], [0.024, 0.02], 'd9d0c4', { at: [0, 0, 0], f: 'rubber' })],
});
/** Keychron J1: black, lit blue to green, one yellow key; two small switches at the back. */
const j1 = () => board({
  keys: [...seventyFive, [14.5, 0.5, 1, 1, 0], [15.5, 0.5, 1, 1, 0]], body: '26282c', bodyF: 'satin', low: 0.17, slope: 0.1, left: 0.12, right: 0.12, back: 0.12, front: 0.12, e: 0.06,
  cap: { h: 0.12, side: 0.034, r: 0.024, c: ([x, z]) => (z < 1 && x < 1 ? 'dba51c' : '2d2f35') },
  glow: [{ x: [0, 16], z: [0, 1], hues: ['3a6cf0', '2f8df0', '2fb4e0', '2fcfa8', '35d070', '5ad84a'] }, { x: [0, 16], z: [1.2, 6.2], hues: ['3a6cf0', '2f8df0', '2fb4e0', '2fcfa8', '35d070', '5ad84a'] }],
  add: (on, { across, a }) => [...[0.8, 0.87].map((k) => box([0.09, 0.05, 0.03, 0.01], '4a4d55', [across * k, on(a) - 0.03, a - 0.01])), box([0.1, 0.04, 0.02, 0.01], '0c0d0f', [across * 0.72, on(a) - 0.05, a - 0.004]), tube([[across * 0.72, on(a) - 0.05, a], [across * 0.72, 0.1, a - 0.2], [across * 0.6, 0.026, a - 0.3], [across * 0.36, 0.026, a - 0.26]], [0.024, 0.02], '202227', { at: [0, 0, 0], f: 'rubber' })],
});

const id = (k) => `g-centralcomputer-${k}`;
const cloth = (w, d, t) => ({ parts: flatMat({ w, d, t, r: 0.16, top: '232328', base: '15161a' }), view: [-0.4, 0.88] });
const DARK = { c: '2a2c30', face: '3a3c42', foot: '17181b', knob: '1b1c20', wire: '1b1c20' }, WHITE = { c: 'eef0f3', face: 'e2e4e9', foot: '9a9fa8', knob: 'f4f5f7', wire: 'dfe1e6' };
export default {
  [id('51mf1700aa001')]: pebbles(DARK), [id('51mf1700aa003')]: pebbles({ ...WHITE, face: 'c3c7cf', faceF: 'metal' }), [id('51mf1710aa003')]: pebbles({ ...WHITE, glow: 'dfe8ff' }),
  [id('51mf1725aa000')]: pebbles({ ...DARK, faceF: 'gloss', glow: '8a4cf0', side: true }), [id('51mf1715aa000')]: pebbles({ ...DARK, dots: true }),
  [id('51mf8465aa000')]: bar({ W: 4.09, D: 0.92, Y: 0.62, c: '202227', trim: '2b2d31', knob: '303238' }), [id('51mf8465aa002')]: bar({ W: 4.09, D: 0.92, Y: 0.62, c: 'e8eaee', trim: 'd5d8de', knob: 'c9ccd4', holes: '565a63' }), [id('51mf8470aa000')]: bar({ W: 5.08, D: 1.02, Y: 0.72, c: '1d1e22', trim: '2b2d31', knob: '303238', remote: true }),
  [id('988-000549')]: orb(), [id('magger68-perf-white')]: magger(), [id('kj1-h4')]: j1(), [id('943-000797')]: cloth(4.6, 4, 0.03), [id('943-000783')]: cloth(3.4, 2.8, 0.012),
};

export { orb, pebbles };
