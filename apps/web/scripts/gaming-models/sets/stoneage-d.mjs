/** Stone Age Gamer: 8BitDo's wired pad for Xbox and a boxed falling-block game. Measured on the shop's photos; no picture is used, no lettering, no logos. */
import { blob, box, cut, FACE, ring, tube, turn } from '../kit.mjs';
import { cross, disc, even, four, lean, oblong, stick } from './indie-a.mjs';
import { cartNes } from './retro-boxes.mjs';
import { BD, BH, BW, carton, flat } from './stoneage-c.mjs';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/* ---------- The pad: 1 = 100 mm. ---------- */
/** White and round-shouldered, black sticks on wide pale collars, three small round keys in a row, a cable at the top. */
function ultimate() {
  const z = 0.17, c = 'eef0f3', back = 'e2e5ea', line = 'b3b8c1', key = 'f7f8fa', black = '1d1e22';
  const half = [[0, 1.0], [0.22, 1.0], [0.4, 1.0], [0.54, 0.955], [0.63, 0.83], [0.695, 0.6], [0.735, 0.34], [0.74, 0.14], [0.7, 0.02], [0.62, 0.005], [0.545, 0.1], [0.47, 0.2], [0.37, 0.265], [0.2, 0.285], [0, 0.29]];
  const small = (x, y, w, h) => [cut(oblong(w + 0.012, h + 0.012, h / 2), 0.012, line, [x, y, z + 0.003], { e: 0.003 }), cut(oblong(w, h, h / 2 - 0.002), 0.026, key, [x, y, z + 0.006], { e: 0.006, f: 'satin' })];
  const well = (x, y, r) => turn([[0, 0], [r, 0, 0.01], [r * 0.97, 0.014, 0.008], [r * 0.8, 0.02], [0, 0.02]], c, [x, y, z - 0.002], { r: FACE, f: 'satin' });
  return {
    parts: [
      cut(even(half), 0.29, c, [0, 0, 0.026], { o: 1, e: 0.07, f: 'satin' }), cut(even(half.map(([x, y]) => [x * 0.984, 0.5 + (y - 0.5) * 0.978])), 0.255, back, [0, 0, -0.045], { o: 1, e: 0.068, f: 'satin' }), blob([0.115, 0.34, 0.16, 2.3, 1.35, 1.25], back, [0.61, 0.4, -0.1], { r: [0, 0, 9], m: 1, f: 'satin' }),
      well(-0.4, 0.73, 0.18), well(0.215, 0.455, 0.16), well(-0.22, 0.455, 0.158),
      ...stick(-0.4, 0.73, z + 0.016, { tall: 0.1, collar: black, c: '2b2d32', j: 0 }), ...stick(0.215, 0.455, z + 0.016, { tall: 0.1, collar: black, c: '2b2d32', j: 1 }),
      ...cross(-0.22, 0.455, z + 0.036, 0.262, 0.088, 0.045, '26272c', { f: 'satin' }), disc(-0.22, 0.455, z + 0.058, 0.03, 0.006, '101114'),
      ...[[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b], i) => cut([[-0.018, -0.012], [0.018, -0.012], [0, 0.014]], 0.006, '3f4249', [-0.22 + a * 0.095, 0.455 + b * 0.095, z + 0.06], { r: [0, 0, -90 * i], e: 0.001 })),
      ...four(0.415, 0.725, z + 0.018, 0.053, 0.115, '191a1e', 0.055), ...four(0.415, 0.725, z + 0.047, 0.026, 0.115, ['f0c41a', 'e2323c', '3fae4a', '2f8fe0'], 0.008, { f: 'satin' }),
      // The big round button, its lamp above; a row of three, one key under it, three dots, one more key.
      disc(0, 0.855, z - 0.002, 0.072, 0.03, '15161a'), ring([0.074, 0.006], line, [0, 0.855, z + 0.004], { f: 'metal' }), disc(0, 0.855, z + 0.014, 0.05, 0.008, 'f4f6f8', { f: 'glow' }), disc(0, 0.95, z - 0.01, 0.009, 0.02, '7b7f88'),
      ...[-0.13, 0, 0.13].flatMap((x) => small(x, 0.71, 0.072, 0.072)), ...small(0, 0.592, 0.08, 0.042), ...small(0, 0.32 + 0.09, 0.076, 0.044), ...range(3, (i) => disc(0, 0.525 - i * 0.03, z + 0.002, 0.007, 0.01, black)),
      // Bumpers, triggers, and the cable between them.
      tube([[0.2, 1.005, -0.02], [0.4, 1.012, -0.03], [0.53, 0.97, -0.045], [0.61, 0.85, -0.06]], [0.048, 0.036], 'e6e8ec', { m: 1, f: 'gloss' }), box([0.23, 0.24, 0.18, 0.07], 'dfe2e7', [0.42, 0.91, -0.21], { r: [18, 0, -12], m: 1, f: 'satin' }),
      box([0.09, 0.07, 0.07, 0.016], black, [0, 1.02, -0.02], { f: 'rubber' }), ...range(3, (i) => box([0.06, 0.014, 0.05, 0.006], '2b2d32', [0, 1.07 + i * 0.024, -0.02], { f: 'rubber' })), tube([[0, 1.05, -0.02], [0, 1.24, -0.03], [0.05, 1.38, -0.1], [0.24, 1.42, -0.2], [0.5, 1.3, -0.28], [0.66, 1.08, -0.32]], [0.022, 0.022], black, { f: 'rubber' }),
      // Behind: two paddles, a slide between them, the socket for a headset on the lower edge.
      cut(oblong(0.1, 0.2, 0.045), 0.05, 'd3d7dd', [0.4, 0.5, -0.19], { m: 1, r: [0, 0, 14], e: 0.014, f: 'gloss' }), box([0.15, 0.05, 0.012, 0.005], line, [0, 0.7, -0.176]), box([0.05, 0.036, 0.022, 0.008], black, [0.03, 0.7, -0.182]), ...[[0.5, 0.86], [0.62, 0.16], [0.2, 0.44]].map(([x, y]) => disc(x, y, x > 0.6 ? -0.255 : -0.174, 0.018, 0.012, '8f949d', { m: 1, f: 'metal' })),
      turn([[0.02, 0], [0.034, 0, 0.004], [0.034, 0.012, 0.004], [0.02, 0.012]], '3f4249', [-0.08, 0.29, 0], { r: [180, 0, 0], f: 'metal' }), box([0.05, 0.012, 0.024, 0.006], 'd8323c', [0.08, 0.288, 0]),
    ],
    joints: [lean(-0.4, 0.73, z + 0.016), lean(0.215, 0.455, z + 0.016, 'Tilt the right stick')], view: [-0.42, 0.2],
  };
}

/* ---------- The game. ---------- */
const WINE = '7a2026', DEEP = '4a1216', SILVER = 'd3d6dc';
/** A silver scroll for a corner: two curls and a leaf. `a`, `b`: which way it opens. */
const scroll = ([x, y], a, b, z, k = 1) => {
  const at = ([u, v]) => [x + u * a * k, y + v * b * k, z];
  const curl = (n, r, [u, v], from, way) => range(n, (i) => { const t = i / (n - 1), q = from + way * t * 5.2, s = r * (1 - t * 0.72); return at([u + s * Math.cos(q), v + s * Math.sin(q)]); });
  return [
    tube(curl(16, 0.06, [0.12, 0.07], 3.4, -1), [0.009 * k, 0.005 * k], SILVER, { f: 'metal' }), tube(curl(16, 0.06, [0.07, 0.12], 4.4, 1), [0.009 * k, 0.005 * k], SILVER, { f: 'metal' }),
    tube([[0.02, 0.3], [0.035, 0.22], [0.02, 0.12], [0.02, 0.02], [0.12, 0.02], [0.22, 0.035], [0.3, 0.02]].map(at), [0.007 * k, 0.007 * k], SILVER, { f: 'metal' }),
    ...[[0.24, 0.07], [0.07, 0.24]].map((p) => blob([0.022 * k, 0.014 * k, 0.006], SILVER, at(p), { r: [0, 0, a * b * 40], f: 'metal' })),
  ];
};
/** Falling blocks: `rows` of cells, a letter for each colour, a dot for none. */
const TINT = { s: SILVER, o: 'e8902c', t: '2f9aa8', r: 'd8323c' };
const blocks = (rows, [x, y], u, z) => rows.flatMap((row, r) => [...row].flatMap((k, i) => (TINT[k] ? [box([u * 0.92, u * 0.92, u * 0.5, u * 0.12], TINT[k], [x + (i - (row.length - 1) / 2) * u, y - r * u, z], { f: 'gloss' })] : [])));
const corners = (w, h, z, k, [x, y] = [0, 0]) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => scroll([x + a * w, y + b * h], -a, -b, z, k));

function dushlan() {
  return {
    parts: [
      ...carton(WINE, 'a03a40'), flat([[-BW / 2 + 0.006, 0.006], [BW / 2 - 0.006, 0.006], [BW / 2 - 0.006, BH - 0.006], [-BW / 2 + 0.006, BH - 0.006]], WINE, 0.003, 'matte'),
      // Woven like cloth: fine lines across; darker bands at the head and foot, each with a row of stitches.
      ...range(24, (i) => box([BW - 0.02, 0.004, 0.004, 0.001], '8c2c32', [0, 0.18 + i * 0.061, 0.005], { f: 'matte' })), ...[0.075, BH - 0.075].map((y) => box([BW - 0.012, 0.13, 0.008, 0.002], DEEP, [0, y, 0.004], { f: 'matte' })),
      ...[0.155, BH - 0.155].flatMap((y) => range(30, (i) => box([0.018, 0.03, 0.012, 0.003], SILVER, [-0.58 + i * 0.04, y, 0.007], { f: 'satin' }))), ...corners(0.62, 0.84, 0.014, 0.9, [0, BH / 2]),
      // Pieces drop on to a broken stack inside a thin silver frame.
      cut(oblong(0.86, 0.86, 0.02, [0, BH / 2]), 0.014, SILVER, [0, 0, 0.008], { h: [oblong(0.83, 0.83, 0.012, [0, BH / 2])], e: 0.003, f: 'metal' }), box([0.83, 0.83, 0.006, 0.002], '2a0b0e', [0, BH / 2, 0.006], { f: 'matte' }),
      ...blocks(['....tt......', '...tt.......', '............', '..........s.', '.oo.....sss.', '............', '............', 'rr....o.....', 'rr.tt.ooo..s', 'ssott.rr.sss', 'sooo.rrttsoo', 'ssss.oottoos'], [0, BH / 2 + 0.355], 0.0645, 0.022),
      // Along its side: the same wine red, two silver bands.
      ...[0.2, BH - 0.2].flatMap((y) => [-1, 1].map((s) => box([0.006, 0.014, BD - 0.05, 0.002], SILVER, [s * (BW / 2 + 0.001), y, -BD / 2], { f: 'metal' }))),
      // The white cartridge, its label in the same dress; the booklet lies in front of the box.
      ...cartNes('eceef1', 'c9ccd3', [WINE, [...corners(0.28, 0.46, 0.008, 0.55), ...blocks(['..t..', '.ttt.', 'oo.ss', 'oosso'], [0, 0.1], 0.07, 0.014)]], [1.36, 0, 0], -16),
      box([1.0, 0.016, 0.76, 0.003], 'eceef1', [0.1, 0.01, 0.62], { r: [0, 12, 0], f: 'matte' }), box([1.01, 0.006, 0.77, 0.002], WINE, [0.1, 0.021, 0.62], { r: [0, 12, 0], f: 'satin' }), box([0.92, 0.004, 0.68, 0.002], SILVER, [0.1, 0.0235, 0.62], { r: [0, 12, 0], f: 'metal' }), box([0.9, 0.006, 0.66, 0.002], WINE, [0.1, 0.0245, 0.62], { r: [0, 12, 0], f: 'satin' }),
      ...['s', 'o', 't', 's'].map((k, i) => box([0.07, 0.02, 0.07, 0.008], TINT[k], [0.1 + (i - 1.5) * 0.0734, 0.034, 0.62 - (i - 1.5) * 0.0156], { r: [0, 12, 0], f: 'gloss' })),
    ], view: [-0.34, 0.2],
  };
}

export default { 'g-stoneagegamer-sagxultwrdwhte-ll-3i': ultimate(), 'g-stoneagegamer-sag0033014': dushlan() };
