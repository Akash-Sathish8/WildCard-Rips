/** Two-handled pads from Stone Age Gamer: Retro Fighters, Old Skool, XYAB, Armor3. Outlines and places measured on product photos 700 wide; no picture is used, no lettering, and only what is in the box. */
import { blob, box, cut, cyl, ring, tube } from '../kit.mjs';
import { brawler, circle, clipped, cross, dense, disc, even, facing, flat, F, gem, GRAY, handle, height, hill, inset, lead, leans, lighter, oblong, plug64, pose, range, recolour, screw, seam, shells, stick, trigger, USB, wing } from './retro-fighters.mjs';

const g = (id) => `g-stoneagegamer-${id}`;
const { cos, sin, PI } = Math;
const z = F, dark = '15161a';
/** From a photo's pixels to the model: `foot` is the lowest point, `cx` the middle, `k` the size of a pixel. */
const from = (foot, cx = 350, k = 0.0027) => (x, y) => [+((x - cx) * k).toFixed(4), +((foot - y) * k).toFixed(4)];
/** Shell, handles and the line round them. */
function shell(P, half, up, { c, back, line, edge, D = 0.34, W, e = 0.1, clear }) {
  const o = even(half.map(([x, y]) => P(x, y))), grip = handle(o, P(0, up)[1], { D, W }), l = dense(o);
  // See-through: a darker body inside, two skins round it.
  if (clear) return { o, grip, line: l, parts: [cut(inset(l, 0.045), F * 1.6, clear, [0, 0, -0.02], { e: e * 0.75, f: 'satin' }), handle(o, P(0, up)[1], { D, W, thin: 0.03 }).make(clear, 'satin'), ...shells(o, { c, back: c, grip, e, f: 'clear' }), cut(inset(l, 0.008), F * 1.95, c, [0, 0, -0.012], { e: e * 0.95, f: 'clear' }), cut(inset(l, -0.003), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'satin' }), ...screw(grip.back(2), dark, edge)] };
  return { o, grip, line: l, parts: [...shells(o, { c, back, grip, e }), cut(inset(l, -0.003), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'matte' }), flat(l, e, c, z - 0.0022), ...screw(grip.back(2), dark, edge)] };
}
/** The four shapes on a PlayStation pad's keys, in thin lines. `t`: the size of one. */
const shapes = (at, r, h, [up, right, down, left], rim, t = 0.026) => {
  const top = z + h + 0.007, line = (pts, c, [x, y]) => tube(pts.map(([a, b]) => [x + a * t, y + b * t, top]), [0.0042, 0.0042], c, { f: 'satin' }), [n, e, s, w] = at;
  return [
    ...at.flatMap((p) => gem(p, r, '1d1e22', rim, { h })), line([[-1, -0.75], [1, -0.75], [0, 1.05], [-1, -0.75]], up, n), ring([t, 0.0042], right, [...e, top]),
    line([[-0.9, -0.9], [0.9, 0.9]], down, s), line([[-0.9, 0.9], [0.9, -0.9]], down, s), line([[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85], [-0.85, -0.85]], left, w),
  ];
};
/** A small house: the home key's sign, as a raised shape. */
const home = ([x, y], h, c, t = 0.028) => cut([[-0.7, -0.9], [0.7, -0.9], [0.7, 0.05], [1.05, 0.05], [0, 1], [-1.05, 0.05], [-0.7, 0.05]].map((p) => p.map((v) => v * t)), 0.006, c, [x, y, z + h], { e: 0.002, f: 'satin' });
const tri = (t) => [[-0.8, -0.9], [1, 0], [-0.8, 0.9]].map((p) => p.map((v) => v * t));
const socket = (y) => box([0.11, 0.02, 0.045, 0.02], '08090b', [0, y - 0.004, -0.05]);
const lamps = (P, x, y, step, c) => range(4, (i) => box([0.014, 0.014, 0.012, 0.004], i ? dark : c, [...P(x, y + i * step), z + 0.001], { f: i ? 'matte' : 'glow' }));

/** The receiver for a PlayStation's pad port, lying down: a ribbed block and its wide dark mouth. */
const ps2Plug = (at, turn) => pose([box([0.34, 0.11, 0.3, 0.03], '2b2d32', [0, 0.055, 0], { f: 'satin' }), ...range(5, (i) => box([0.05, 0.012, 0.018, 0.004], '4d5059', [0.135, 0.11, -0.1 + i * 0.045], { m: 1 })), box([0.29, 0.085, 0.13, 0.012], '3a3c43', [0, 0.055, 0.2], { f: 'gloss' }), box([0.25, 0.045, 0.01, 0.003], '08090b', [0, 0.055, 0.262]), blob([0.012, 0.005, 0.01], 'ff5a3a', [0, 0.112, 0.11], { f: 'glow' })], [0, turn, 0], at);
/** Defender, for the PlayStation: the cross high at the left, two low sticks, a white house in the middle. */
function defender({ c = '35373d', edge = '5b5e67', line = dark, clear, board } = {}) {
  const P = from(562), key = '484b53';
  const half = [[350, 183], [430, 183], [470, 180], [505, 183], [534, 196], [560, 219], [578, 260], [592, 310], [604, 355], [612, 400], [618, 445], [620, 480], [617, 515], [606, 544], [588, 559], [566, 562], [545, 555], [525, 534], [508, 500], [492, 466], [478, 446], [462, 439], [410, 438], [350, 438]];
  const { parts, o, line: l } = shell(P, half, 215, { c, back: '2e3035', line, edge, clear }), high = height(o), S = [P(273, 358), P(432, 358)];
  return {
    parts: [
      ...parts, ...(board ? [cut(clipped(inset(l, 0.075), [P(0, 322), P(700, 322), P(700, 100), P(0, 100)]), 0.012, board, [0, 0, z - 0.022], { e: 0.003, f: 'satin' }), ...[-1, 1].map((s) => cut(oblong(0.17, 0.15, 0.02), 0.012, board, [s * 0.57, P(0, 455)[1], z - 0.022], { r: [0, 0, s * 26], e: 0.003, f: 'satin' })), ...ps2Plug([-0.18, 0, 0.32], 14), ...USB([0, -26, 0], [0.24, 0, 0.3], '2b2d32', '5b5e67')] : []), ...cross(P(187, 275), z, 0.262, 0.092, { well: dark, c: key, mid: '6d717b' }),
      ...shapes([P(512, 238), P(549, 275), P(512, 312), P(475, 275)], 0.05, 0.05, ['2f9e62', 'c0479a', '3f7fd0', 'b98ab8'], '0c0d0f'),
      ...S.flatMap((at, j) => [hill(at, 0.132, 0.106, c, 0.045), disc(at, z + 0.012, 0.106, 0.012, dark, { f: 'matte' }), ...stick(at, z + 0.01, 0.094, { post: '26282d', c: '45484f', dish: '383a41', rim: '777b85' }, j, 0.1)]),
      ...[270, 432].flatMap((x) => gem(P(x, 226), 0.036, key, line, { h: 0.03, f: 'satin' })), cut(oblong(0.074, 0.05, 0.01), 0.034, key, [...P(308, 262), z + 0.008], { e: 0.01, f: 'satin' }), cut(tri(0.044), 0.034, key, [...P(393, 263), z + 0.008], { e: 0.008, f: 'satin' }),
      ...gem(P(350, 307), 0.047, '1d1e22', '0c0d0f', { h: 0.036 }), home(P(350, 307), 0.043, 'f1f2f4'), ...lamps(P, 350, 344, 13, 'ff4a4a'),
      seam(P, high, [[487, 438], [498, 420], [470, 413], [350, 412]], line, 0.0035),
      wing(P, [[452, 184], [454, 175], [480, 173], [520, 182], [548, 200], [562, 222], [548, 220], [522, 200], [490, 190]], 0.15, '3f4249', -0.05), tube([[458, 175], [482, 174], [519, 183], [546, 201]].map(([x, y]) => [...P(x, y), 0.022]), [0.008, 0.008], edge, { m: 1 }), ...trigger([0.4, P(0, 218)[1], -0.21], '3f4249', 0.26, -14, 0.9), socket(P(0, 183)[1]),
    ],
    joints: leans(...S.map((s) => [s, z + 0.01])), view: [-0.35, 0.16],
  };
}

/** BattlerGC Pro: a white stick in an eight-sided gate, a yellow one below, the great green key with its two beans. */
function battler() {
  const P = from(565), c = '3b3f9c', line = '23265f', edge = '6a70d8', W = 'e9eaee', rim = '2a2d70', S = P(210, 268), C = P(415, 350), A = P(495, 268), gate = (r) => circle(r, 8, PI / 8);
  const half = [[350, 192], [430, 192], [475, 195], [520, 204], [555, 221], [580, 252], [596, 300], [607, 350], [614, 400], [618, 450], [619, 490], [615, 525], [602, 552], [580, 565], [560, 562], [542, 547], [524, 520], [505, 485], [490, 456], [475, 439], [458, 431], [430, 428], [415, 431], [390, 424], [350, 420]];
  const { parts, o } = shell(P, half, 222, { c, back: '33378c', line, edge }), high = height(o);
  const bean = (a, b) => { const at = range(6, (i) => { const q = ((a + ((b - a) * i) / 5) * PI) / 180; return [A[0] + 0.137 * cos(q), A[1] + 0.137 * sin(q)]; }); return [tube(at.map((p) => [...p, z + 0.006]), [0.05, 0.05], rim, { f: 'matte', w: 1 }), tube(at.map((p) => [...p, z + 0.026]), [0.041, 0.041], W, { f: 'gloss' })]; };
  const thumb = (at, wide, wall, cap, dish, lip, j) => [hill(at, 0.142, 0.118, c, 0.05), cut(gate(wide), 0.05, wall, [...at, z + 0.03], { e: 0.012, f: 'satin' }), cut(gate(wide * 0.8), 0.01, dark, [...at, z + 0.054], { e: 0.003, f: 'matte' }), ...stick(at, z + 0.03, wide * 0.74, { post: wall, c: cap, dish, rim: lip }, j, 0.1)];
  return {
    parts: [
      ...parts, seam(P, high, [[350, 201], [440, 201], [500, 207], [540, 222], [562, 250], [567, 290], [556, 335], [530, 380], [500, 412], [477, 438]], line, 0.0045),
      ...thumb(S, 0.112, 'c9cbd2', 'e2e3e7', 'f1f2f4', 'b3b6bf', 0), ...thumb(C, 0.112, 'dc9a16', 'ffc22e', 'ffd052', 'c98a10', 1),
      disc(P(282, 350), z + 0.002, 0.128, 0.012, '34388c'), ...cross(P(282, 350), z + 0.004, 0.228, 0.078, { well: rim, c: W, mid: 'b9bcc6' }),
      ...gem(A, 0.069, '2ccfa0', '14705a', { h: 0.062 }), ...gem(P(446, 293), 0.047, 'e0383e', '7d181c', { h: 0.05 }), ...bean(78, 134), ...bean(-14, 36),
      ...[296, 401].flatMap((x) => [...gem(P(x, 260), 0.028, W, rim, { h: 0.03 }), box([0.026, 0.005, 0.005, 0.002], '8b8f99', [...P(x, 260), z + 0.036])]), box([0.005, 0.026, 0.005, 0.002], '8b8f99', [...P(401, 260), z + 0.036]), ...gem(P(349, 278), 0.04, W, rim, { h: 0.034 }), home(P(349, 278), 0.04, 'a9acb6', 0.02), ...lamps(P, 349, 318, 12.4, 'ffe27a'),
      wing(P, [[462, 197], [464, 187], [490, 187], [528, 196], [551, 210], [561, 226], [545, 224], [522, 208], [490, 200]], 0.15, '5b60ee', -0.05), tube([[468, 188], [491, 188], [527, 197], [549, 211]].map(([x, y]) => [...P(x, y), 0.022]), [0.008, 0.008], '8b90ff', { m: 1 }), ...trigger([0.4, P(0, 226)[1], -0.21], 'd3d5dc', 0.26, -14, 0.92), socket(P(0, 192)[1]),
      // Behind: a pale plate and two paddles.
      cut(oblong(0.42, 0.18, 0.03), 0.02, 'b9bcc6', [0, P(0, 280)[1], -0.192], { e: 0.006, f: 'satin' }), cut(oblong(0.1, 0.16, 0.035), 0.05, 'b9bcc6', [0.36, P(0, 352)[1], -0.27], { m: 1, r: [0, 0, -24], e: 0.015, f: 'satin' }),
    ],
    joints: leans([S, z + 0.03], [C, z + 0.03]), view: [-0.35, 0.16],
  };
}

/** Old Skool's Double-Shock 4, red with black handles: a wide dotted touchpad, a white-blue bar of light, a lead with a USB plug. */
function doubleShock({ ink, wireless } = {}) {
  const P = from(540), c = 'd3122c', line = '7d0a1a', edge = 'f04a5e', k = '232428', S = [P(280, 345), P(420, 345)];
  const half = [[350, 190], [425, 190], [450, 181], [495, 176], [530, 184], [556, 208], [577, 258], [594, 318], [608, 382], [616, 440], [617, 488], [606, 523], [585, 540], [561, 536], [541, 512], [524, 476], [508, 442], [490, 420], [466, 413], [440, 420], [415, 416], [396, 406], [350, 403]];
  const { o, line: l, grip } = shell(P, half, 215, { c, back: 'b30f25', line, edge, D: 0.36 }), high0 = [P(720, 100), P(-20, 100), P(-20, 200), P(215, 452), P(485, 452), P(720, 200)], red = clipped(inset(l, -0.004), high0);
  return {
    parts: [
      // Black through and through; the red lies over it, front and back, down to a slanting line.
      ...shells(o, { c: k, back: k, grip, e: 0.1, f: 'soft' }).slice(0, 2), grip.make('b30f25'), cut(red, F * 1.53, c, [0, 0, F * 0.25], { e: 0.1, f: 'satin' }), cut(red, F * 1.53, 'b30f25', [0, 0, -F * 0.36], { e: 0.1, f: 'satin' }), cut(inset(l, -0.007), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'matte' }), handle(even(half.map(([x, y]) => P(x, y))), P(0, 330)[1], { D: 0.366, thin: -0.004 }).make(k, 'soft'),
      cut(oblong(0.51, 0.27, 0.03), 0.016, ink ?? line, [...P(350, 238), z + 0.002], { e: 0.005, f: ink ? 'glow' : 'satin' }), cut(oblong(0.48, 0.24, 0.025), 0.018, '2b2c31', [...P(350, 238), z + 0.008], { e: 0.006, f: 'satin' }), ...range(50, (i) => cyl([0.0075, 0.0075, 0.005, 0.001], '5b5e67', [-0.198 + (i % 10) * 0.044, P(0, 238)[1] - 0.084 + ((i / 10) | 0) * 0.042, z + 0.018], facing)), // The black one: a lit blue line down each side, where its two plastics meet.
      ...(ink ? [seam(P, height(even(half.map(([x, y]) => P(x, y)))), [[602, 326], [560, 366], [520, 408], [500, 430]], ink, 0.009)] : []), box([0.18, 0.032, 0.012, 0.014], ink ?? 'dcecff', [...P(350, 303), z + 0.004], { f: 'glow' }),
      ...cross(P(205, 250), z, 0.23, 0.08, { well: line, c: k, mid: '6d717b' }), ...shapes([P(495, 211), P(534, 250), P(495, 289), P(456, 250)], 0.05, 0.05, ['2fc7b4', 'e05a3a', '4a8fe0', 'c77fd0'], line),
      ...S.flatMap((at, j) => [hill(at, 0.14, 0.108, c, 0.05), disc(at, z + 0.015, 0.108, 0.012, dark, { f: 'matte' }), ...stick(at, z + 0.012, 0.096, { post: '26282d', c: '33353b', dish: '2b2c31', rim: '62656e' }, j, 0.1)]),
      ...gem(P(350, 350), 0.042, k, line, { h: 0.03 }), home(P(350, 350), 0.037, 'e2d9c4', 0.024), ...[248, 452].flatMap((x) => gem(P(x, 206), 0.026, k, line, { h: 0.026 })), 
      box([0.24, 0.1, 0.17, 0.04], k, [P(492, 0)[0], P(0, 183)[1] + 0.012, -0.05], { m: 1, r: [0, 0, -6], f: 'gloss' }), ...trigger([0.39, P(0, 205)[1], -0.2], k, 0.24, -8, 0.95),
      ...(wireless ? [box([0.11, 0.05, 0.03, 0.016], '08090b', [0, P(0, 190)[1] - 0.002, -0.03])] : [...lead(P(0, 190)[1], k, 0.022, [[0.36, 0.4, -0.42], [0.36, 0.12, -0.3], [0.25, 0.04, -0.12], [0.14, 0.0375, 0.0]]), ...USB([0, -14, 0], [0.1, 0, 0.16], k, '62656e')]), ...screw(grip.back(2), dark, '62656e'),
    ],
    joints: leans(...S.map((s) => [s, z + 0.012])), view: [-0.35, 0.18],
  };
}

/** XYAB's Eclipse, black, for the PlayStation 3: two round shoulders, four single keys for the pad, two sticks in round cups; its charging lead lies in front. */
function eclipse() {
  const P = from(441, 343, 0.00228), c = '34363c', edge = '5b5e67', line = '101114', key = '474a52', S = [P(243, 212), P(443, 212)], D = P(147, 135), B = P(541, 137);
  const half = [[343, 66], [405, 64], [452, 55], [488, 45], [540, 38], [590, 47], [624, 75], [642, 120], [650, 170], [660, 230], [670, 300], [679, 360], [677, 402], [661, 430], [631, 441], [600, 438], [575, 420], [553, 386], [531, 346], [515, 318], [495, 331], [460, 337], [426, 330], [400, 308], [380, 294], [343, 292]];
  const { parts } = shell(P, half, 70, { c, back: '2e3035', line, edge, D: 0.36, W: 0.36 });
  const ways = [[0, 1], [1, 0], [0, -1], [-1, 0]], arm = [[-0.042, 0.05], [-0.042, -0.02], [0, -0.055], [0.042, -0.02], [0.042, 0.05]].reverse();
  return {
    parts: [
      ...parts, ...[D, B].flatMap((at) => [disc(at, z + 0.002, 0.226, 0.014, c), ring([0.226, 0.005], edge, [...at, z + 0.006])]),
      ...ways.map(([a, b]) => cut(arm, 0.05, key, [D[0] + a * 0.083, D[1] + b * 0.083, z + 0.028], { r: [0, 0, -90 * [0, 1, 2, 3][ways.findIndex(([p, q]) => p === a && q === b)]], e: 0.012, f: 'gloss' })), ring([0.012, 0.004], edge, [...D, z + 0.01]),
      ...shapes([[B[0], B[1] + 0.103], [B[0] + 0.118, B[1]], [B[0], B[1] - 0.103], [B[0] - 0.118, B[1]]], 0.053, 0.05, ['2fae98', 'd0607a', '5f68d8', 'd0607a'], line, 0.028),
      ...S.flatMap((at, j) => [hill(at, 0.17, 0.13, c, 0.05), ring([0.15, 0.005], edge, [...at, z + 0.036]), disc(at, z + 0.012, 0.13, 0.012, dark, { f: 'matte' }), ...stick(at, z + 0.012, 0.108, { post: '26282d', c: '45484f', dish: '3a3c43', rim: '62656e' }, j, 0.11)]),
      cut(oblong(0.076, 0.044, 0.008), 0.03, key, [...P(285, 143), z + 0.008], { e: 0.008, f: 'satin' }), cut(tri(0.042), 0.03, key, [...P(402, 143), z + 0.008], { e: 0.007, f: 'satin' }), ...gem(P(343, 177), 0.047, '1d1e22', edge, { h: 0.034 }), ring([0.026, 0.004], 'e6e8ec', [...P(343, 177), z + 0.039]), box([0.024, 0.016, 0.01, 0.004], 'e6e8ec', [...P(343, 258), z], { f: 'glow' }),
      box([0.22, 0.085, 0.16, 0.035], '3f4249', [P(538, 0)[0], P(0, 38)[1] + 0.02, -0.06], { m: 1, f: 'gloss' }), ...trigger([P(538, 0)[0], P(0, 60)[1], -0.2], '3f4249', 0.22, -4, 0.9),
      // The lead: three flat loops tied in the middle, a big plug and a small one.
      ...range(3, (i) => tube(range(13, (n) => { const a = (n / 12) * 2 * PI; return [0.06 + (0.3 - i * 0.02) * cos(a), 0.022 + i * 0.024, 0.44 + (0.085 - i * 0.012) * sin(a)]; }), [0.013, 0.013], '26282d', { f: 'rubber' })), box([0.028, 0.1, 0.2, 0.012], dark, [0.08, 0.05, 0.44], { f: 'rubber' }),
      tube([[-0.22, 0.03, 0.42], [-0.3, 0.036, 0.4], [-0.36, 0.0375, 0.4]], [0.013, 0.013], '26282d', { f: 'rubber' }), ...pose(USB([0, 0, 0], [0, 0, 0], '2e3035', '5b5e67').filter((q) => q.f !== 'glow'), [0, -90, 0], [-0.5, 0, 0.4]),
      tube([[-0.22, 0.04, 0.48], [-0.3, 0.036, 0.52], [-0.33, 0.034, 0.53]], [0.013, 0.013], '26282d', { f: 'rubber' }), box([0.16, 0.05, 0.08, 0.018], '2e3035', [-0.4, 0.034, 0.53], { f: 'satin' }), box([0.07, 0.026, 0.042, 0.005], 'c9ccd4', [-0.51, 0.034, 0.53], { f: 'metal' }),
    ],
    joints: leans(...S.map((s) => [s, z + 0.012])), view: [-0.3, 0.24],
  };
}

/** Armor3's NuRival, charcoal, for the Switch: every key in a ring of coloured light, a line of light down each handle. */
function nurival() {
  const P = from(562), c = '3a3d45', edge = '62656e', line = dark, key = '2b2d33', L = P(203, 262), R = P(420, 352), D = P(282, 352), B = P(500, 262);
  const half = [[350, 186], [420, 185], [470, 182], [510, 186], [540, 201], [563, 228], [580, 268], [594, 315], [605, 360], [613, 405], [619, 450], [620, 485], [616, 518], [604, 545], [586, 560], [566, 562], [546, 555], [526, 533], [508, 498], [492, 464], [476, 444], [458, 437], [410, 436], [350, 436]];
  const { parts, o } = shell(P, half, 218, { c, back: '303238', line, edge }), high = height(o), glow = (p) => ({ ...p, f: 'glow' });
  /** The line of light: down the outer side of a handle, round its tip. `s`: which side. */
  const strip = (s, colours) => { const pts = [[556, 232], [574, 290], [588, 345], [598, 400], [604, 450], [604, 490], [597, 522], [582, 541], [565, 544], [548, 534]]; return colours.map((k, i) => tube(pts.slice(i * 3, i * 3 + 4).map(([x, y]) => { const p = P(x, y); return [s * p[0], p[1], high(p) + 0.001]; }), [0.0085, 0.0085], k, { f: 'glow' })); };
  const thumb = (at, light, j) => [hill(at, 0.14, 0.112, c, 0.05), glow(ring([0.106, 0.009], light, [...at, z + 0.042])), disc(at, z + 0.014, 0.1, 0.012, dark, { f: 'matte' }), ...stick(at, z + 0.012, 0.088, { post: '1b1c20', c: '45484f', dish: '383a41', rim: '777b85' }, j, 0.13)];
  return {
    parts: [
      ...parts, ...thumb(L, 'c04bff', 0), ...thumb(R, '4be36a', 1), glow(cut([[-0.064, -0.14], [0.064, -0.14], [0.064, -0.064], [0.14, -0.064], [0.14, 0.064], [0.064, 0.064], [0.064, 0.14], [-0.064, 0.14], [-0.064, 0.064], [-0.14, 0.064], [-0.14, -0.064], [-0.064, -0.064]], 0.02, '2fd8f0', [...D, z + 0.002], { e: 0.004 })), ...cross(D, z + 0.006, 0.226, 0.074, { well: dark, c: key, mid: '777b85' }),
      ...[[0, 1], [1, 0], [0, -1], [-1, 0]].flatMap(([a, b]) => { const at = [B[0] + a * 0.106, B[1] + b * 0.106]; return [glow(ring([0.056, 0.008], a < 0 ? 'b6e83a' : 'ffe13a', [...at, z + 0.006])), ...gem(at, 0.047, key, dark, { h: 0.052 })]; }),
      ...[[292, 222], [408, 222], [306, 262], [394, 262]].flatMap(([x, y]) => gem(P(x, y), 0.027, key, line, { h: 0.028, f: 'satin' })), ...gem(P(350, 304), 0.038, key, line, { h: 0.032 }), home(P(350, 304), 0.038, '9ba0a8', 0.018), box([0.018, 0.018, 0.01, 0.006], '5ad0ff', [...P(350, 392), z + 0.001], { f: 'glow' }),
      // A raised plate between the shoulders; light under the middle.
      cut([P(296, 188), P(404, 188), P(412, 206), P(288, 206)].reverse(), 0.012, '44474f', [0, 0, z - 0.002], { e: 0.004, f: 'satin' }), tube([[-0.29, P(0, 436)[1] + 0.02, 0.13], [0, P(0, 436)[1] + 0.022, 0.13], [0.29, P(0, 436)[1] + 0.02, 0.13]], [0.0085, 0.0085], '35e0c0', { f: 'glow' }),
      ...strip(1, ['ffd83a', 'ff8a2e', 'ff3a3a']), ...strip(-1, ['7a5bff', 'b34bff', 'f03ae0']),
      wing(P, [[452, 185], [456, 175], [484, 173], [522, 183], [550, 203], [565, 228], [548, 222], [522, 202], [490, 191]], 0.15, '2b2d33', -0.05), tube([[460, 175], [485, 174], [521, 184], [548, 204]].map(([x, y]) => [...P(x, y), 0.022]), [0.008, 0.008], edge, { m: 1 }), ...trigger([0.4, P(0, 220)[1], -0.21], '2b2d33', 0.27, -14, 0.95), socket(P(0, 186)[1]),
      cut(oblong(0.2, 0.06, 0.028), 0.05, '26282d', [0.3, P(0, 372)[1], -0.2], { m: 1, r: [0, 0, 18], e: 0.015, f: 'satin' }),
    ],
    joints: leans([L, z + 0.012], [R, z + 0.012]), view: [-0.35, 0.16],
  };
}

/** XYAB's Classic Controller for the Wii, black: one glossy oval face over two slim handles, sticks in eight-sided gates, a lead with the Wii's flat plug. */
function classic() {
  const P = from(539, 321, 0.0031), c = '232529', edge = '4d5059', line = '08090b', key = '3a3c43', S = [P(249, 354), P(391, 354)], gate = (r) => circle(r, 8, PI / 8), B = P(452, 291);
  const half = [[321, 222], [360, 219], [400, 214], [440, 212], [474, 218], [502, 234], [522, 260], [534, 295], [539, 345], [542, 400], [542, 450], [540, 498], [533, 528], [518, 539], [502, 535], [489, 514], [476, 476], [465, 441], [456, 415], [400, 409], [321, 412]];
  const face = [[321, 230], [400, 222], [440, 220], [472, 226], [500, 246], [518, 278], [522, 310], [512, 346], [488, 376], [450, 392], [400, 397], [321, 397]];
  const { parts } = shell(P, half, 240, { c, back: '1d1e22', line, edge, D: 0.3, W: 0.3, e: 0.08 }), plate = even(face.map(([x, y]) => P(x, y)));
  return {
    parts: [
      ...parts, cut(dense(plate), 0.016, '2b2d32', [0, 0, z + 0.002], { e: 0.006, f: 'gloss' }), ...cross(P(188, 291), z + 0.009, 0.2, 0.066, { well: line, c: key, mid: '777b85' }),
      ...[[0, 1], [1, 0], [0, -1], [-1, 0]].flatMap(([a, b]) => gem([B[0] + a * 0.123, B[1] + b * 0.094], 0.045, '474a52', line, { z: z + 0.009, h: 0.045 })), ...[289, 320, 351].flatMap((x, i) => [...gem(P(x, 290), 0.026, key, line, { z: z + 0.009, h: 0.024 }), ...(i === 1 ? [ring([0.012, 0.003], '4aa8ff', [...P(x, 290), z + 0.038], { f: 'glow' })] : [])]),
      ...S.flatMap((at, j) => [cut(gate(0.124), 0.03, '17181b', [...at, z + 0.014], { e: 0.008, f: 'gloss' }), ...stick(at, z + 0.02, 0.094, { post: '1b1c20', c: '45484f', dish: '383a41', rim: '6d717b' }, j, 0.09)]),
      tube([[395, 212], [440, 209], [476, 215], [503, 232]].map(([x, y]) => [...P(x, y), -0.03]), [0.05, 0.04], '34363c', { m: 1, f: 'gloss', w: 1.4 }),
      ...lead(P(0, 220)[1], '26282d', 0.021, [[0.36, 0.4, -0.42], [0.34, 0.12, -0.3], [0.22, 0.05, -0.12], [0.12, 0.05, 0.02]]),
      ...pose([box([0.18, 0.1, 0.2, 0.03], '2b2d32', [0, 0.05, 0], { f: 'satin' }), box([0.03, 0.05, 0.09, 0.012], '3a3c43', [0.1, 0.05, 0.02], { m: 1 }), box([0.12, 0.06, 0.13, 0.008], 'c9ccd4', [0, 0.05, 0.16], { f: 'metal' }), box([0.08, 0.026, 0.01, 0.003], '08090b', [0, 0.05, 0.222]), ...[-0.05, 0.05].map((x) => cyl([0.012, 0.012, 0.01, 0.003], '9ba0a8', [x, 0.1, 0.03], { f: 'metal' }))], [0, -14, 0], [0.1, 0, 0.12]),
    ],
    joints: leans(...S.map((s) => [s, z + 0.02])), view: [-0.35, 0.2],
  };
}

/** Retro-Bit's Tribute64 in clear orange: a broad eight-sided face over two long slim handles, a white stick, the yellow four, two grey keys on top; a receiver for each kind of port. */
function tribute() {
  const P = from(695, 351, 0.0031), skin = 'ff9238', deep = 'd9742a', line = '9a4a12', edge = 'ffc08a', board = '8f6a30', S = P(222, 356), D = P(288, 438), C = P(474, 359), gate = (r) => circle(r, 8, PI / 8);
  const half = [[351, 270], [400, 272], [450, 280], [498, 300], [533, 335], [554, 380], [567, 430], [580, 482], [590, 540], [594, 592], [590, 634], [578, 668], [560, 689], [542, 690], [526, 670], [512, 634], [500, 594], [488, 562], [468, 548], [440, 547], [400, 551], [351, 552]];
  const { parts } = shell(P, half, 300, { c: skin, line, edge, clear: deep, D: 0.3, W: 0.34, e: 0.06 });
  parts.push(cut(oblong(0.32, 0.12, 0.05), 0.24, deep, [0, P(0, 272)[1], 0], { e: 0.03, f: 'satin' }));
  const face = [[351, 290], [440, 292], [490, 312], [524, 346], [542, 392], [540, 442], [512, 482], [456, 512], [420, 528], [351, 528]];
  return {
    parts: [
      ...parts, cut(dense(even(face.map(([x, y]) => P(x, y)))), 0.012, board, [0, 0, z - 0.024], { e: 0.003, f: 'satin' }), ...[[300, 400, 0.12, 0.07], [330, 490, 0.16, 0.06], [420, 470, 0.09, 0.09], [370, 390, 0.07, 0.05]].map(([x, y, w, h]) => box([w, h, 0.014, 0.004], '5c4420', [...P(x, y), z - 0.012])),
      tube(range(41, (i) => { const f = dense(even(face.map(([x, y]) => P(x, y)))), q = f[Math.round((i / 40) * f.length) % f.length]; return [q[0], q[1], z + 0.001]; }), [0.0045, 0.0045], line, { f: 'satin' }),
      hill(S, 0.19, 0.142, skin, 0.05), cut(gate(0.14), 0.04, 'd3d6dd', [...S, z + 0.03], { e: 0.01, f: 'satin' }), cut(gate(0.115), 0.012, '5b5e67', [...S, z + 0.05], { e: 0.003, f: 'matte' }), ...stick(S, z + 0.03, 0.108, { post: 'd3d6dd', c: 'f1f2f4', dish: 'e2e4e9', rim: 'c3c6cf' }, 0, 0.12),
      ring([0.15, 0.005], line, [...D, z + 0.002]), ...cross(D, z, 0.24, 0.078, { well: line, c: '9b9ea8', mid: '6d717b' }),
      ...gem(P(351, 333), 0.056, 'e8413c', line, { h: 0.05 }), ...gem(P(392, 386), 0.063, '2fae5a', line, { h: 0.055 }), ...gem(P(433, 422), 0.063, '6a72ea', line, { h: 0.055 }), ...[[0, 1], [1, 0], [0, -1], [-1, 0]].flatMap(([a, b]) => gem([C[0] + a * 0.1, C[1] + b * 0.086], 0.049, 'ffd22e', line, { h: 0.05 })),
      ...[333, 370].map((x) => cut(oblong(0.1, 0.044, 0.018), 0.04, '9b9ea8', [...P(x, 299), z + 0.006], { e: 0.01, f: 'satin' })), ...range(4, (i) => box([0.03, 0.016, 0.016, 0.004], i ? '5c3410' : 'e8ff5a', [...P(322 + i * 19, 544), z * 0.75], { f: i ? 'matte' : 'glow' })),
      box([0.36, 0.1, 0.2, 0.045], 'ffa257', [P(478, 0)[0], P(0, 292)[1], -0.09], { m: 1, r: [0, 0, -16], f: 'gloss' }), ...trigger([P(470, 0)[0], P(0, 318)[1], -0.2], 'ffa257', 0.26, -10, 0.85), socket(P(0, 252)[1]),
      // For the console: a tall clear block with its plug on top; for USB: a black stick.
      ...pose([box([0.34, 0.36, 0.13, 0.05], deep, [0, 0.19, 0], { f: 'satin' }), box([0.38, 0.38, 0.16, 0.055], skin, [0, 0.19, 0], { f: 'clear' }), box([0.22, 0.02, 0.05, 0.008], '08090b', [0, 0.375, 0]), ...plug64('2b2d32', '5b5e67', [0, 0.44, 0], [0, 0, 0], 0.7)], [0, 14, 0], [-0.26, 0, 0.5]), ...USB([0, -20, 0], [0.22, 0, 0.46], '232529', '43464e'),
    ],
    joints: leans([S, z + 0.03]), view: [-0.32, 0.18],
  };
}

/** Retro-Bit's Saturn Pro, black: the Saturn's bowed pad with two small sticks on a plate low in the middle; its two receivers in front. */
function saturnPro({ c = '34363c', back = '2b2d32', edge = '5b5e67', line = '0e0f11', key = '4a4d55', plate = '3f4249', top: high = '5b5e67', low = [key, key, key], start = '5b5e67', bump = '43464e', bump2 = '3a3c43', rim = dark } = {}) {
  const P = from(309, 350, 0.0049), D = P(264, 207), S = [P(319, 254), P(381, 254)];
  const half = [[350, 137], [380, 135], [405, 129], [430, 126], [452, 133], [475, 155], [495, 190], [506, 225], [510, 260], [508, 285], [495, 302], [475, 309], [455, 304], [430, 288], [395, 281], [350, 279]];
  const face = [[350, 150], [400, 147], [440, 151], [470, 173], [489, 205], [496, 240], [490, 272], [472, 287], [448, 280], [420, 270], [350, 266]];
  const { parts } = shell(P, half, 195, { c, back, line, edge, D: 0.26, W: 0.38 }), oval = (a, b) => range(28, (i) => [a * cos((i / 28) * 2 * PI), b * sin((i / 28) * 2 * PI)]);
  return {
    parts: [
      ...parts, tube([...dense(even(face.map(([x, y]) => P(x, y)))), P(350, 150)].filter((_, i) => i % 2 === 0).map(([x, y]) => [x, y, z + 0.001]), [0.005, 0.005], edge, { f: 'satin' }),
      hill(D, 0.2, 0.17, c, 0.03), disc(D, z + 0.006, 0.166, 0.012, dark, { f: 'matte' }), disc(D, z + 0.024, 0.15, 0.036, '3a3c43'), cut([[-0.045, -0.13], [0.045, -0.13], [0.045, -0.045], [0.13, -0.045], [0.13, 0.045], [0.045, 0.045], [0.045, 0.13], [-0.045, 0.13], [-0.045, 0.045], [-0.13, 0.045], [-0.13, -0.045], [-0.045, -0.045]], 0.034, key, [...D, z + 0.05], { e: 0.012, f: 'satin' }), ring([0.026, 0.005], '7b7f88', [...D, z + 0.068]),
      ...[[405, 200], [429, 184], [456, 174]].flatMap(([x, y]) => gem(P(x, y), 0.044, high, rim, { h: 0.045 })), ...[[415, 234], [443, 215], [477, 202]].flatMap(([x, y], i) => gem(P(x, y), 0.058, low[i], rim, { h: 0.052 })),
      cut([P(304, 231), P(396, 231), P(411, 277), P(289, 277)].reverse(), 0.02, plate, [0, 0, z + 0.004], { e: 0.007, f: 'satin' }), ...S.flatMap((at, j) => [disc(at, z + 0.016, 0.096, 0.012, dark, { f: 'matte' }), ...stick(at, z + 0.014, 0.082, { post: '26282d', c: '4a4d55', dish: '3a3c43', rim: '7b7f88' }, j, 0.075)]),
      cut(oval(0.085, 0.038), 0.016, rim, [...P(350, 217), z + 0.003], { e: 0.005 }), cut(oval(0.07, 0.026), 0.032, start, [...P(350, 217), z + 0.01], { e: 0.01, f: 'gloss' }), ...[333, 367].flatMap((x) => gem(P(x, 193), 0.023, key, line, { h: 0.024 })),
      tube([[405, 131], [430, 128], [451, 135], [471, 152]].map(([x, y]) => [...P(x, y), -0.02]), [0.055, 0.045], bump, { m: 1, f: 'gloss', w: 1.2 }), tube([[408, 137], [430, 134], [450, 141], [467, 156]].map(([x, y]) => [...P(x, y), -0.15]), [0.06, 0.05], bump2, { m: 1, f: 'gloss' }), socket(P(0, 137)[1]),
      ...pose([box([0.28, 0.1, 0.22, 0.03], '3a3c43', [0, 0.05, 0]), box([0.22, 0.07, 0.14, 0.01], 'c9ccd4', [0, 0.05, 0.16], { f: 'metal' }), box([0.18, 0.034, 0.145, 0.004], dark, [0, 0.05, 0.162], { f: 'matte' })], [0, -22, 0], [-0.24, 0, 0.44]), ...USB([0, 24, 0], [0.24, 0, 0.42], '3a3c43', '5b5e67'),
    ],
    joints: leans(...S.map((s) => [s, z + 0.014])), view: [-0.32, 0.24],
  };
}

/** Old Skool's capture card: a black metal bar with round sides, a USB plug at one end, an HDMI socket at the other. Standing. */
function capture() {
  const c = '26282d', W = 0.86, H = 1.7, T = 0.3, y = H / 2;
  return {
    parts: [
      cut(oblong(W, T, 0.14), H, c, [0, y, 0], { r: [-90, 0, 0], e: 0.012, f: 'satin' }), cut(oblong(W - 0.02, T - 0.02, 0.13), H + 0.012, '34363c', [0, y, 0], { r: [-90, 0, 0], e: 0.004, f: 'satin' }), ...[0.012, H - 0.012].map((h) => cut(oblong(W + 0.006, T + 0.006, 0.143), 0.01, '4a4d55', [0, h, 0], { r: [-90, 0, 0], e: 0.003, f: 'metal' })),
      box([0.38, 0.4, 0.14, 0.012], 'c9ccd4', [0, H + 0.19, 0], { f: 'metal' }), box([0.32, 0.01, 0.05, 0.002], 'f1f2f4', [0, H + 0.387, -0.025]), box([0.32, 0.012, 0.045, 0.002], '08090b', [0, H + 0.387, 0.03]), ...[-0.09, 0.09].map((x) => box([0.075, 0.075, 0.008, 0.004], '43464e', [x, H + 0.25, 0.069])), box([0.006, 0.38, 0.004, 0.001], '9ba0a8', [0, H + 0.19, 0.071]),
      box([0.42, 0.014, 0.15, 0.03], '9ba0a8', [0, 0.0, 0], { f: 'metal' }), box([0.36, 0.016, 0.1, 0.02], '08090b', [0, -0.004, 0]),
    ],
    view: [-0.55, 0.3],
  };
}

const NSO = { ...GRAY, shell: 'b3b3b6', back: 'a0a0a4', dish: 'a7a7ab', edge: 'cfcfd3', line: '77777c', fold: 'bfbfc4', gate: '97979c', bump: '5b5c62' };
export { doubleShock, from, NSO, saturnPro, shapes, shell, tri };
const MODELS = {
  [g('sagdefendbt')]: defender(), [g('sag0btlrgcpro')]: recolour(battler(), { '3b3f9c': '2f3137', '33378c': '282a2f', '23265f': '0e0f11', '6a70d8': '5b5e67', '2a2d70': '0e0f11', '34388c': '26282d' }), [g('sag0dsred-zz-1e')]: doubleShock(), [g('sag0ps3xyab-bb-3h')]: eclipse(), [g('sag0nurival-lll-3d')]: nurival(), [g('sag0wiicproxyab')]: classic(),
  [g('rfb64btnso')]: brawler(NSO, { wired: false, alone: true }), [g('sag00b64wireless')]: brawler(GRAY, { wired: false }), [g('sag034281')]: defender({ c: '3f7bff', edge: '9dbcff', line: '173a9a', clear: '1f4fd0', board: '1a3587' }), [g('sag00-9c1dc091')]: tribute(), [g('sagssproctrl')]: saturnPro(), [g('sag0033231-rf-d5')]: capture(),
  [g('sag00b64v2')]: brawler({ ...GRAY, mid: '7b7c82', skin: 'b9babf' }, { wired: true }),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
