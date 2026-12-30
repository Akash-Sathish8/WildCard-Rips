/** More from Stone Age Gamer: XYAB's Arbiter, Nexus and Premier pads, Old Skool's black and red Dogbone, Numskull's two charging mats, two console stands. Measured on product photos 700 wide; no picture is used, no lettering. */
import { box, cut, cyl, FACE, ring, rounded, tube } from '../kit.mjs';
import { circle, cross, dense, disc, even, F, gem, hill, inset, leans, lighter, oblong, pose, range, recolour, stick, USB, wing } from './retro-fighters.mjs';
import { from, shapes, shell, tri } from './retro-pads-c.mjs';
import { sleeve } from './retro-pads.mjs';
import stoneage from './stoneage-c.mjs';

const g = (id) => `g-stoneagegamer-${id}`;
const { cos, sin, PI } = Math;
const z = F, dark = '15161a';
/** A lead out of the top, over to the right and down to a plug at `end`. */
const over = (y, c, [x, low], t = 0.03) => tube([[0, y - 0.02, -0.02], [0, y + 0.18, -0.02], [0.05, y + 0.34, -0.06], [0.45, y + 0.42, -0.2], [x - 0.45, y + 0.22, -0.32], [x - 0.06, y - 0.25, -0.32], [x, low, -0.28]], [t, t], c, { f: 'rubber' });

/** Arbiter: the Xbox 360's pad with a lead. High left stick, a silver round cross, a silver round key in the middle. */
function arbiter({ c, back, line, edge, small, cap, stickC, air }) {
  const P = from(557, 373, 0.0035), S = [P(166, 216), P(471, 338)], D = P(268, 336), G = P(373, 221);
  const half = [[373, 128], [430, 128], [470, 118], [500, 103], [530, 91], [575, 88], [612, 99], [636, 130], [660, 190], [680, 260], [695, 330], [707, 400], [711, 460], [705, 508], [690, 540], [662, 557], [630, 550], [600, 530], [560, 497], [520, 470], [470, 452], [420, 445], [373, 443]];
  const { parts } = shell(P, half, 170, { c, back, line, edge, D: 0.3, W: 0.5 }), top = P(0, 128)[1];
  return {
    parts: [
      ...parts,
      ...S.flatMap((at, j) => [hill(at, 0.21, 0.165, c, 0.045), disc(at, z + 0.012, 0.165, 0.012, dark, { f: 'matte' }), ...stick(at, z + 0.012, 0.145, stickC, j, 0.1)]),
      hill(D, 0.23, 0.2, c, 0.02), disc(D, z + 0.02, 0.195, 0.03, cap.dish, { f: 'satin' }), ...cross(D, z + 0.03, 0.33, 0.11, { well: cap.line, c: cap.c, mid: cap.line }, { h: 0.045, arrows: false }),
      disc(G, z + 0.01, 0.15, 0.03, cap.line, { f: 'metal' }), ...gem(G, 0.125, 'c9ccd4', cap.line, { h: 0.045 }), ...[[-1, 0], [1, 0]].map(([s]) => box([0.09, 0.055, 0.035, 0.018], small, [G[0] + s * 0.255, G[1], z + 0.01], { f: 'gloss' })),
      ...[[573, 160, 'e8b21a'], [625, 214, 'd8362c'], [573, 268, '7fb52a'], [520, 214, '2f62d8']].flatMap(([x, y, k]) => gem(P(x, y), 0.078, k, line, { h: 0.075 })),
      wing(P, [[500, 104], [512, 92], [545, 86], [585, 87], [617, 97], [633, 122], [618, 118], [585, 106], [540, 106]], 0.16, back, -0.05), ...[1, -1].map((s) => box([0.24, 0.2, 0.22, 0.07], back, [s * 0.7, P(0, 135)[1], -0.27], { r: [18, 0, s * -12], f: 'gloss' })),
      cut(oblong(0.62, 0.42, 0.06), 0.06, back, [0, P(0, 250)[1], -0.19], { e: 0.02, f: 'satin' }),
      // The Vector has no lead: a battery door behind and a socket at the top.
      ...(air ? [box([0.5, 0.3, 0.1, 0.03], back, [0, P(0, 250)[1], -0.21], { f: 'satin' }), box([0.13, 0.02, 0.05, 0.01], '08090b', [0, top - 0.004, -0.03])] : [...sleeve(top - 0.02, '2b2d33'), over(top + 0.12, '2b2d33', [1.62, 0.42]), ...pose([box([0.13, 0.32, 0.1, 0.03], '2b2d33', [0, 0, 0], { f: 'satin' }), ...range(3, (i) => box([0.135, 0.014, 0.105, 0.004], '5b5e67', [0, -0.06 + i * 0.05, 0])), box([0.12, 0.17, 0.045, 0.006], 'c9ccd4', [0, -0.24, 0], { f: 'metal' })], [0, 0, 4], [1.63, 0.26, -0.28])]),
    ],
    joints: leans(...S.map((s) => [s, z + 0.012])), view: [-0.32, 0.18],
  };
}

/** Nexus: the first PlayStation's two-stick pad, grey, four coloured signs in thin lines. */
function nexus() {
  const P = from(548, 384, 0.0034), c = '9b9b9d', hi = 'a9a9ab', line = '6b6b6f', key = '4a4c52', S = [P(276, 380), P(492, 380)], D = P(163, 276), K = P(605, 276), top = P(0, 186)[1];
  const half = [[384, 186], [440, 183], [500, 175], [545, 165], [595, 163], [640, 175], [680, 200], [703, 240], [711, 290], [711, 380], [709, 450], [700, 500], [680, 535], [650, 548], [620, 540], [592, 510], [565, 470], [540, 446], [510, 453], [480, 455], [450, 446], [425, 426], [408, 409], [384, 407]];
  const { parts } = shell(P, half, 200, { c, back: '8d8d90', line, edge: hi, D: 0.36, W: 0.42 });
  const plate = (at, r, h) => [cut(circle(r, 48), 0.03, hi, [...at, z + h], { e: 0.012, f: 'satin' }), ring([r, 0.005], line, [...at, z + h - 0.008])];
  const arm = (a) => { const o = rounded([[-0.05, 0.04, 0.012], [0, 0.01], [0.05, 0.04, 0.012], [0.05, 0.135, 0.014], [-0.05, 0.135, 0.014]]); return cut(o, 0.05, key, [...D, z + 0.045], { r: [0, 0, a], e: 0.012, f: 'satin' }); };
  const well = (at) => cut(rounded([[-0.09, -0.24], [0.09, -0.24], [0.09, -0.09], [0.24, -0.09], [0.24, 0.09], [0.09, 0.09], [0.09, 0.24], [-0.09, 0.24], [-0.09, 0.09], [-0.24, 0.09], [-0.24, -0.09], [-0.09, -0.09]]), 0.01, c, [...at, z + 0.026], { e: 0.003, f: 'satin' });
  return {
    parts: [
      ...parts, ...plate(D, 0.31, 0.01), ...plate(K, 0.31, 0.01), well(D), well(K), ...[0, 90, 180, 270].map(arm),
      ...shapes([[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b]) => [K[0] + a * 0.175, K[1] + b * 0.175]), 0.068, 0.062, ['2fc0a0', 'e06a72', '5b86e8', 'e08a9a'], line, 0.034).map((q) => (q.c === '1d1e22' ? { ...q, c: '45474d' } : q)),
      ...S.flatMap((at, j) => [...plate(at, 0.225, 0.012), disc(at, z + 0.03, 0.17, 0.012, dark, { f: 'matte' }), ...stick(at, z + 0.03, 0.145, { post: '26282d', c: '45484f', dish: '3a3c43', rim: '777b85' }, j, 0.1)]),
      box([0.1, 0.05, 0.04, 0.008], key, [...P(319, 277), z + 0.012], { f: 'rubber' }), cut(tri(0.055), 0.04, key, [...P(450, 277), z + 0.012], { e: 0.008, f: 'rubber' }), ...gem(P(384, 319), 0.07, '6b6d74', line, { h: 0.03, f: 'satin' }),
      wing(P, [[525, 170], [535, 148], [560, 134], [595, 130], [625, 137], [640, 152], [648, 180], [600, 168]], 0.2, '8f8f92', -0.07), wing(P, [[535, 172], [545, 150], [565, 140], [595, 137], [622, 143], [635, 157], [640, 180], [600, 168]], 0.16, '85858a', -0.27),
      ...sleeve(top - 0.02, '8d8d90'), over(top + 0.12, '8d8d90', [1.62, 0.5]), ...pose([box([0.36, 0.22, 0.13, 0.03], 'b9b9bb', [0, 0, 0], { f: 'satin' }), ...range(5, (i) => box([0.014, 0.12, 0.012, 0.004], '8d8d90', [-0.1 + i * 0.05, 0, 0.066])), box([0.32, 0.12, 0.11, 0.012], 'c9c9cb', [0, -0.16, 0], { f: 'satin' }), box([0.28, 0.012, 0.07, 0.004], '08090b', [0, -0.217, 0])], [0, 0, 4], [1.63, 0.36, -0.28]),
    ],
    joints: leans(...S.map((s) => [s, z + 0.03])), view: [-0.32, 0.18],
  };
}

/** Premier: the Super Nintendo's pad with four colours of keys on two pale slanted bands. */
function premier() {
  const P = from(313, 350, 0.0037), c = 'd3d3d6', line = 'a3a3aa', D = P(163, 182), K = P(540, 182), T = 0.14, top = P(0, 40)[1];
  const half = [[350, 40], [470, 40], [540, 38], [590, 47], [630, 72], [660, 115], [672, 165], [668, 215], [648, 260], [610, 295], [560, 312], [510, 308], [470, 286], [440, 281], [350, 281]], o = dense(even(half.map(([x, y]) => P(x, y))));
  const zt = T + 0.004;
  return {
    parts: [
      cut(o, T * 2, c, [0, 0, 0], { e: 0.075, f: 'satin' }), cut(inset(o, -0.003), 0.012, line, [0, 0, -0.01], { e: 0.003, f: 'matte' }), cut(inset(o, 0.06), 0.02, 'bfbfc4', [0, 0, -T + 0.004], { e: 0, f: 'matte' }),
      cut(circle(0.29, 48), 0.014, 'dcdcdf', [...D, zt], { e: 0.005, f: 'satin' }), ring([0.29, 0.005], line, [...D, zt + 0.002]), ...cross(D, zt + 0.004, 0.43, 0.145, { well: line, c: '26282d', mid: '5b5e67' }, { h: 0.06 }),
      cut(circle(0.445, 56), 0.016, '4a4c58', [...K, zt], { e: 0.005, f: 'satin' }), ...[1, -1].map((s) => cut(oblong(0.52, 0.215, 0.106), 0.02, 'c9c9ce', [K[0] - s * 0.115 * 0.79, K[1] + s * 0.09, zt + 0.006], { r: [0, 0, 38], e: 0.006, f: 'satin' })),
      ...[[540, 135, '2f5fd0'], [604, 182, 'e0404e'], [540, 232, 'f0dc96'], [478, 182, '2fc0c0']].flatMap(([x, y, k]) => gem(P(x, y), 0.092, k, '8d8d95', { z: zt + 0.008, h: 0.06 })),
      ...[[292, 202], [363, 202]].map(([x, y]) => cut(oblong(0.22, 0.07, 0.034), 0.045, '9a9aa0', [...P(x, y), zt + 0.01], { r: [0, 0, 38], e: 0.014, f: 'rubber' })),
      tube([[475, 38], [540, 35], [585, 42], [612, 58]].map(([x, y]) => [...P(x, y), -0.02]), [0.05, 0.04], '2b2d32', { m: 1, f: 'satin', w: 1.6 }),
      ...sleeve(top - 0.04, 'b9b9be'), over(top + 0.1, '26282d', [1.62, 0.34]), ...pose([box([0.42, 0.3, 0.17, 0.02], '8f929c', [0, 0, 0], { f: 'satin' }), box([0.13, 0.14, 0.12, 0.02], '8f929c', [0, 0.2, 0], { f: 'satin' }), box([0.36, 0.1, 0.14, 0.01], 'a3a6b0', [0, -0.19, 0], { f: 'satin' }), ...[-1, 1].map((s) => cyl([0.018, 0.018, 0.01, 0.003], dark, [s * 0.15, 0.06, 0.086], { r: FACE })), ...range(7, (i) => cyl([0.013, 0.013, 0.01, 0.002], '08090b', [-0.135 + i * 0.045, -0.241, 0]))], [0, 0, 3], [1.63, 0.1, -0.28]),
    ],
    view: [-0.32, 0.18],
  };
}

const SLATE = '46545c', GROOVE = '222a2f', RISE = '4d5c65';
/** A charging lead tied in a flat bundle, a plug at each end, lying in front of the mat. */
const bundle = (y, d) => {
  const loop = (a, b, k) => tube(range(29, (i) => { const t = (i / 28) * 2 * PI; return [a * cos(t) + 0.03 * k, y + 0.03 + 0.022 * (k + 1), d + b * sin(t) * (1 - 0.35 * cos(t) ** 2 * 0) * (0.55 + 0.45 * cos(t) ** 2)]; }), [0.022, 0.022], '1d2125', { f: 'rubber' });
  return [loop(0.42, 0.15, 0), loop(0.39, 0.12, 1), loop(0.44, 0.13, 2), tube(range(13, (i) => [0, y + 0.06 + 0.055 * sin((i / 12) * 2 * PI), d + 0.1 * cos((i / 12) * 2 * PI)]), [0.018, 0.018], '15161a', { f: 'rubber' }), ...USB([0, 62, 0], [-0.62, y, d + 0.02], '1d2125', '4a4d55')];
};
/** What both mats share: a thin rubber slab in a pad's shape with its keys as low rings. */
const slab = (half) => { const o = dense(even(half)); return [cut(o, 0.15, SLATE, [0, 0, 0], { e: 0.035, f: 'rubber' }), cut(inset(o, -0.004), 0.05, '2b343a', [0, 0, -0.045], { e: 0.01, f: 'rubber' })]; };
const T = 0.079;
const groove = (at, r, t = 0.008) => ring([r, t], GROOVE, [...at, T - 0.002], { f: 'matte' });
const button = (at, r) => [groove(at, r + 0.018), disc(at, T, r, 0.016, RISE, { f: 'rubber' }), groove([at[0], at[1]], r * 0.72, 0.005)];
const pad4 = ([x, y], s) => [cut([[-0.09, -0.3], [0.09, -0.3], [0.09, -0.09], [0.3, -0.09], [0.3, 0.09], [0.09, 0.09], [0.09, 0.3], [-0.09, 0.3], [-0.09, 0.09], [-0.3, 0.09], [-0.3, -0.09], [-0.09, -0.09]].map((p) => p.map((v) => v * s)), 0.018, GROOVE, [x, y, T], { e: 0.004, f: 'matte' }), cut([[-0.08, -0.29], [0.08, -0.29], [0.08, -0.08], [0.29, -0.08], [0.29, 0.08], [0.08, 0.08], [0.08, 0.29], [-0.08, 0.29], [-0.08, 0.08], [-0.29, 0.08], [-0.29, -0.08], [-0.08, -0.08]].map((p) => p.map((v) => v * s)), 0.03, RISE, [x, y, T], { e: 0.008, f: 'rubber' }), disc([x, y], T + 0.013, 0.05 * s * 1.4, 0.01, GROOVE, { f: 'matte' })];
/** Numskull's Mega Drive mat: the round pad in two rings, three keys on a slanted field, a white bar. */
function megaMat() {
  const half = [[0, 0.68], [0.4, 0.665], [0.8, 0.54], [1.08, 0.26], [1.21, -0.14], [1.19, -0.5], [1.03, -0.7], [0.81, -0.69], [0.63, -0.46], [0.38, -0.28], [0, -0.24]], D = [-0.68, 0.06], a = -10;
  return {
    parts: [
      ...slab(half), groove(D, 0.4), groove(D, 0.3), ...pad4(D, 0.8), ...range(8, (i) => cyl([0.012, 0.012, 0.008, 0.002], 'e6e8ee', [D[0] + 0.35 * cos((i * PI) / 4 + 0.4), D[1] + 0.35 * sin((i * PI) / 4 + 0.4), T], { r: FACE })),
      ...pose([cut(oblong(0.82, 0.32, 0.15), 0.008, GROOVE, [0, 0, 0], { h: [oblong(0.8, 0.3, 0.14)], e: 0.002, f: 'matte' })], [0, 0, a + 22], [0.73, 0.03, T]), ...[[0.49, -0.02], [0.73, 0.03], [0.97, 0.08]].flatMap((p) => button(p, 0.095)),
      cut(oblong(0.27, 0.1, 0.048), 0.01, GROOVE, [0.5, 0.36, T], { r: [0, 0, 8], e: 0.003, f: 'matte' }), cut(oblong(0.21, 0.042, 0.02), 0.018, 'f1f2f4', [0.5, 0.36, T], { r: [0, 0, 8], e: 0.005, f: 'satin' }),
      ...bundle(-0.72, 0.5),
    ],
    view: [-0.3, 0.32],
  };
}
/** Numskull's Saturn mat: two humps at the top, a pale line round the face, six keys in a round field. */
function saturnMat() {
  const P = from(222, 350, 0.0066), D = P(262, 206), K = P(432, 214), line = 'aab4ba';
  const half = [[350, 137], [380, 135], [405, 129], [430, 126], [452, 133], [475, 155], [495, 190], [506, 225], [510, 260], [508, 285], [495, 302], [475, 309], [455, 304], [430, 288], [395, 281], [350, 279]].map(([x, y]) => P(x, y));
  const face = dense(even([[350, 150], [400, 147], [440, 151], [470, 173], [489, 205], [496, 240], [490, 272], [472, 283], [448, 278], [420, 268], [350, 264]].map(([x, y]) => P(x, y))));
  return {
    parts: [
      ...slab(half), tube([...face.filter((_, i) => i % 2 === 0), face[0]].map(([x, y]) => [x, y, T]), [0.007, 0.007], line, { f: 'satin' }), groove(D, 0.27), ...pad4(D, 0.72), groove(K, 0.32, 0.006),
      ...[[401, 199], [424, 186], [449, 177]].flatMap(([x, y]) => button(P(x, y), 0.056)), ...[[409, 230], [435, 216], [463, 205]].flatMap(([x, y]) => button(P(x, y), 0.074)), ...pose([cut(oblong(0.2, 0.1, 0.048), 0.012, GROOVE, [0, 0, 0], { e: 0.003, f: 'matte' }), cut(oblong(0.16, 0.07, 0.033), 0.022, RISE, [0, 0, 0], { e: 0.006, f: 'rubber' })], [0, 0, 0], [...P(350, 222), T]),
      cut(oblong(0.34, 0.13, 0.04), 0.008, GROOVE, [...P(350, 170), T], { h: [oblong(0.32, 0.11, 0.034)], e: 0.002, f: 'matte' }), ...bundle(P(0, 309)[1] - 0.02, 0.5),
    ],
    view: [-0.3, 0.32],
  };
}

/** Retro Frog's stand for the first Xbox: an open frame between two flaring sides of fins. Empty: no console. */
function xboxStand(c, lo) {
  const L = 1.5, N = 13, wall = (s) => [
    cut([[-L / 2, 0], [L / 2, 0], [L * 0.33, 0.62], [-L * 0.33, 0.62]], 0.05, c, [s * 0.42, 0, 0], { r: [0, 90, 0], e: 0.012, f: 'satin' }),
    ...range(N, (i) => { const at = -L / 2 + 0.05 + (i * (L - 0.1)) / (N - 1), h = Math.min(0.62, ((L / 2 - Math.abs(at)) / (L * 0.17)) * 0.62), k = Math.max(0.12, h); return cut([[0, 0], [0.42, 0], [0.4, 0.07], [0.42 - 0.34 * (k / 0.62), k], [0, k]].map(([x, y]) => [s * x, y]).slice()[s > 0 ? 'slice' : 'reverse'](), 0.055, c, [s * 0.42, 0, at], { e: 0.012, f: 'satin' }); }),
    box([0.36, 0.05, L - 0.04, 0.012], lo, [s * 0.6, 0.026, 0], { f: 'satin' }),
  ];
  const hole = (y) => oblong(0.6, 0.52, 0.03).map(([x, v]) => [x, v + y]);
  return { parts: [cut(oblong(0.86, L, 0.03), 0.07, c, [0, 0.036, 0], { r: [-90, 0, 0], h: [hole(0.34), hole(-0.34)], e: 0.012, f: 'satin' }), ...[1, -1].flatMap(wall)], view: [-0.6, 0.5] };
}

/** Humble Bazooka's stand for the Analogue Duo: a deep tray with a wavy front, a tall wall and a short one to hold the console, a rest for a pad behind. Empty. */
function duoStand(c, lo, hi) {
  const W = 2.3, D = 0.86, H = 0.46, y = H / 2 + 0.05;
  const wave = range(57, (i) => { const t = i / 56; return [-W / 2 + 0.34 + t * (W - 0.4), -D / 2 - 0.035 + 0.035 * cos(t * 9 * 2 * PI)]; });
  const body = [[-W / 2, -D / 2 + 0.02], [-W / 2 + 0.05, -D / 2 - 0.05], [-W / 2 + 0.27, -D / 2 - 0.05], ...wave, [W / 2, -D / 2 + 0.05], [W / 2, D / 2 - 0.03], [W / 2 - 0.03, D / 2], [-W / 2 + 0.03, D / 2], [-W / 2, D / 2 - 0.03]], slot = oblong(W - 0.42, 0.36, 0.02).map(([x, v]) => [x + 0.02, v + 0.02]);
  return {
    parts: [
      cut(body, H, c, [0, y, 0], { r: [-90, 0, 0], h: [slot], e: 0.014, f: 'satin' }), cut(body.map(([x, v]) => [x * 1.015, v * 1.04]), 0.06, lo, [0, 0.03, 0], { r: [-90, 0, 0], e: 0.014, f: 'satin' }), cut(oblong(1.5, 0.3, 0.12), 0.05, lo, [0.1, 0.027, D / 2 + 0.06], { r: [-90, 0, 0], e: 0.014, f: 'satin' }),
      box([W - 0.5, 0.012, 0.34, 0.004], dark, [0.02, 0.09, -0.02], { f: 'matte' }),
      cut(rounded([[-0.96, 0, 0.01], [0.98, 0, 0.01], [0.98, 0.62, 0.03], [-0.96, 0.62, 0.03]]), 0.05, c, [0.02, 0.24, -0.2], { e: 0.01, f: 'satin' }), box([0.05, 0.62, 0.1, 0.012], c, [0.985, 0.55, -0.16], { f: 'satin' }), cut(rounded([[-0.24, 0, 0.01], [0.24, 0, 0.01], [0.24, 0.5, 0.03], [-0.24, 0.5, 0.03]]), 0.045, c, [0.86, 0.24, 0.19], { e: 0.01, f: 'satin' }),
      // The mount behind: two horns and a shelf for the pad.
      box([W - 0.5, 0.07, 0.24, 0.02], c, [0.02, 0.09, -D / 2 - 0.1], { f: 'satin' }), ...[-1, 1].map((s) => cut(oblong(0.24, 0.26, 0.08), 0.42, c, [s * (W / 2 - 0.13), 0.24, -D / 2 - 0.09], { r: [-90, 0, 0], e: 0.03, f: 'satin' })),
      // A thin mountain line cut in its end, and the seam of the end piece.
      ...[1, -1].map((s) => tube([[-0.3, 0.16], [-0.2, 0.3], [-0.12, 0.2], [-0.02, 0.34], [0.08, 0.2], [0.16, 0.3], [0.28, 0.16]].map(([q, v]) => [s * (W / 2 + 0.001), v + 0.03, q]), [0.008, 0.008], hi, { f: 'satin' })), box([0.008, 0.01, D - 0.02, 0.002], lo, [-W / 2 + 0.31, y + H / 2 + 0.001, 0]),
    ],
    view: [-0.6, 0.42],
  };
}

/** XYAB's battery for a PS5 pad: a white tapered head with a small lit gauge, and a saddle behind it that the pad rests on. Empty: no pad. */
function saddle() {
  const c = 'f1f2f4', lo = 'd3d6dc', H = 1.5;
  const head = rounded([[-0.27, 0, 0.12], [0.27, 0, 0.12], [0.4, H - 0.1, 0.3], [-0.4, H - 0.1, 0.3]]);
  const arm = [[-0.02, 0.1], [1.5, 0.3], [1.56, 0.36], [1.5, 0.98], ...range(12, (i) => { const f = i / 11; return [1.44 - f * 1.2, 0.98 - 0.2 * sin(f * PI) + 0.12 * f ** 3]; }), [0.1, 1.3], [-0.02, 1.34]];
  return {
    parts: [
      cut(head, 0.24, c, [0, 0.02, 0.6], { e: 0.05, f: 'gloss' }), cut(head.map(([x, y]) => [x * 1.004, y]), 0.012, lo, [0, 0.02, 0.56], { e: 0.003, f: 'satin' }),
      cut(arm.map(([a, b]) => [a, b]), 0.5, c, [0, 0.02, 0.5], { r: [0, 90, 0], e: 0.05, f: 'gloss' }),
      cut(oblong(0.34, 0.25, 0.03), 0.014, '0c0d0f', [0, 0.79, 0.72], { e: 0.004, f: 'gloss' }), ...range(4, (i) => box([0.045, 0.12, 0.008, 0.004], 'f4f7ff', [-0.099 + i * 0.066, 0.79, 0.73], { f: 'glow' })),
      cut(oblong(0.18, 0.09, 0.042), 0.03, lo, [0, 0.5, 0.72], { e: 0.01, f: 'satin' }),
      // The small plug that goes into the pad, and the socket below.
      box([0.13, 0.05, 0.16, 0.02], 'b9bdc8', [0, 1.16, 0.42], { f: 'metal' }), box([0.12, 0.012, 0.05, 0.004], '08090b', [0, 0.018, 0.6]),
    ],
    view: [-0.62, 0.3],
  };
}

const WHITE = { c: 'eceef0', back: '8f9298', line: 'a9acb4', edge: 'c3c6cc', small: 'd3d6dc' }, BLACK = { c: '26272b', back: '1d1e22', line: '0c0d0f', edge: '6d717b', small: '4a4d55' };
const MODELS = {
  [g('sag0vector360-black')]: arbiter({ ...BLACK, air: 1, cap: { c: '34363c', dish: '2b2d32', line: '5b5e67' }, stickC: { post: '26282d', c: '3f4248', dish: '34363c', rim: '777b85' } }),
  [g('sag0vector360-white')]: arbiter({ ...WHITE, back: 'd9dbe0', air: 1, cap: { c: '4a4d55', dish: '3a3c43', line: '6d717b' }, stickC: { post: '34363c', c: '4a4d55', dish: '3f4248', rim: '7b7f88' } }),
  [g('sagps5cbatt-hb-k8')]: saddle(),
  [g('sagxb360abtr-black')]: arbiter({ ...BLACK, cap: { c: 'a3adb0', dish: '86908f', line: '5b6264' }, stickC: { post: '4a4d55', c: '9ba19e', dish: '8b918e', rim: 'c3c8c6' } }),
  [g('sagxb360abtr-white')]: arbiter({ ...WHITE, cap: { c: '9aa4a6', dish: '7f8a8c', line: '5b6264' }, stickC: { post: '34363c', c: '4a4d55', dish: '3f4248', rim: '7b7f88' } }),
  [g('sag0nexusctr-ss-5b')]: nexus(), [g('sag0pmcntsnes-hh-3c')]: premier(),
  [g('sagnesdogbb-zz-1b')]: recolour(stoneage[g('sagnesdogbg-ggg-2b')], { b3b2c2: '2b2c31', a5a4b5: '1d1e22', c0bfcd: '34363c', 828191: '4a4d55', '6f6e7b': '4a4d55', 787786: '5b5e67', 737280: '4a4d55', '3a419c': 'e2402e', '4c4b57': '7d828d', '4a4954': '7d828d' }),
  [g('sagcmtzgen-zz-1a')]: megaMat(), [g('sagcmtzsat-zz-1a')]: saturnMat(),
  [g('sag034967-green')]: xboxStand('5fdc4a', '3fae30'), [g('sag034967-black')]: xboxStand('2f3037', '1d1e22'),
  [g('sag035778-black')]: duoStand('2f3037', '1b1c20', '6d717b'), [g('sag035778-gray')]: duoStand('7d8089', '5b5e67', 'b3b6be'),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
