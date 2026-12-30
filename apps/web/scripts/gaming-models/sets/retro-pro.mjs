/** Retro Fighters' Brawler64 Pro, 4Layer's Forever Pak 64 and Anker's Nano 3, from Stone Age Gamer. Measured on product photos 700 wide; no picture is used, no lettering. */
import { box, cut, cyl, FACE, ring, rounded, tube } from '../kit.mjs';
import { circle, cross, dense, even, facing, flat, F, gem, handle, height, hill, inset, leans, lighter, oblong, range, screw, seam, shells, stick, trigger, wing } from './retro-fighters.mjs';

const g = (id) => `g-stoneagegamer-${id}`;
const { cos, sin, PI } = Math;
const z = F, dark = '15161a';

/** A see-through body with a solid plate on its face, held by magnets; a high stick, yellow keys in a cross. */
function brawlerPro({ skin, deep, rib, plate, lip, line, bump, bumpHi, cap }) {
  const P = (x, y) => [+((x - 350) * 0.0031).toFixed(4), +((513 - y) * 0.0031).toFixed(4)], S = P(210, 281), D = P(275, 353), C = P(492, 283);
  const half = [[350, 190], [430, 190], [470, 192], [510, 202], [540, 220], [560, 250], [572, 290], [580, 340], [588, 390], [592, 430], [591, 465], [582, 493], [565, 509], [542, 513], [518, 504], [498, 482], [480, 455], [462, 436], [440, 428], [400, 425], [350, 425]];
  const face = [[350, 232], [388, 231], [410, 223], [428, 208], [452, 202], [490, 203], [525, 213], [548, 233], [560, 263], [562, 300], [552, 345], [530, 377], [495, 396], [440, 402], [350, 403]];
  const o = even(half.map(([x, y]) => P(x, y))), l = dense(o), grip = handle(o, P(0, 225)[1], { D: 0.36, W: 0.44 }), high = height(o), f = dense(even(face.map(([x, y]) => P(x, y)))), top = z + 0.02;
  return {
    parts: [
      // Inside: a darker body and the hollow handles; round them two clear skins.
      cut(inset(l, 0.05), F * 1.6, deep, [0, 0, -0.02], { e: 0.07, f: 'satin' }), handle(o, P(0, 225)[1], { D: 0.36, W: 0.44, thin: 0.035 }).make(deep, 'satin'),
      ...shells(o, { c: skin, back: skin, grip, f: 'clear' }), cut(inset(l, 0.008), F * 1.95, skin, [0, 0, -0.012], { e: 0.095, f: 'clear' }), cut(inset(l, -0.003), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'satin' }),
      // Motors that show through the handles, and the screws below them.
      box([0.2, 0.13, 0.02, 0.02], rib, [P(518, 0)[0], P(0, 422)[1], z - 0.012], { m: 1, r: [0, 0, 24], f: 'satin' }), cyl([0.034, 0.034, 0.02, 0.005], dark, [...P(547, 473), z - 0.012], { ...facing, m: 1 }), cyl([0.02, 0.02, 0.012, 0.003], 'c9ccd4', [...P(547, 473), z + 0.001], { ...facing, m: 1, f: 'metal' }),
      ...screw(grip.back(2), dark, bumpHi),
      // The plate.
      cut(inset(f, -0.008), 0.02, line, [0, 0, z + 0.002], { e: 0.005, f: 'matte' }), cut(f, 0.034, plate, [0, 0, z + 0.004], { e: 0.012, f: 'satin' }), flat(f, 0.012, plate, z + 0.0195), tube([...f.filter((_, i) => i % 3 === 0), f[0]].map(([x, y]) => [x, y, z + 0.017]), [0.004, 0.004], lip, { f: 'satin' }),
      hill(S, 0.158, 0.118, plate, 0.075), cut(circle(0.116, 8, PI / 8), 0.03, '2b2d32', [...S, z + 0.06], { e: 0.008, f: 'satin' }), ...stick(S, z + 0.05, 0.098, cap, 0, 0.09),
      ...cross(D, top, 0.236, 0.078, { well: dark, c: '777a83', mid: '3f4249' }),
      cut(oblong(0.16, 0.16, 0.05), 0.014, dark, [...C, top], { r: [0, 0, 45], e: 0.004, f: 'matte' }), ...[[0, 1], [1, 0], [0, -1], [-1, 0]].flatMap(([a, b]) => gem([C[0] + a * 0.1, C[1] + b * 0.1], 0.048, 'f9d23a', dark, { z: top, h: 0.05 })),
      ...gem(P(419, 239), 0.037, 'e8443f', dark, { z: top, h: 0.04 }), ...gem(P(422, 326), 0.061, '2ba852', dark, { z: top, h: 0.054 }), ...gem(P(459, 356), 0.061, '3a69c4', dark, { z: top, h: 0.054 }),
      ...[[279, 239], [313, 280], [387, 280]].flatMap(([x, y]) => gem(P(x, y), 0.034, '6d7079', dark, { z: top, h: 0.034, f: 'satin' })), ...range(4, (i) => box([0.018, 0.013, 0.008, 0.003], i ? dark : '7dea6e', [...P(350, 340 + i * 10), top + 0.002], { f: i ? 'matte' : 'glow' })),
      seam(P, high, [[440, 197], [505, 207], [538, 226], [556, 254]], line, 0.0035),
      wing(P, [[426, 192], [434, 181], [470, 183], [510, 192], [530, 206], [536, 222], [520, 212], [490, 199], [450, 195]], 0.17, bump, -0.05), tube([[438, 182], [470, 184], [509, 193], [528, 206]].map(([x, y]) => [...P(x, y), 0.032]), [0.008, 0.008], bumpHi, { m: 1 }), ...trigger([0.42, P(0, 224)[1], -0.22], bump, 0.27, -13, 0.92),
      box([0.13, 0.02, 0.05, 0.02], '08090b', [0, P(0, 190)[1] - 0.004, -0.04]),
      // Two grip keys behind.
      cut(oblong(0.1, 0.2, 0.04), 0.05, bump, [0.5, P(0, 375)[1], -0.345], { m: 1, r: [0, 0, -16], e: 0.016, f: 'satin' }),
    ],
    joints: leans([S, z + 0.05]), view: [-0.32, 0.16],
  };
}

/** A memory pak for the N64's pad: a thumb scoop, four screws and a plate in front; behind, a raised panel and a slot with gold contacts. Standing. */
function pak({ c, lo, hi, line, clear }) {
  const W = 1.5, H = 1.18, D = 0.3, y = H / 2, f = clear ? 'clear' : 'satin', at = [0, y, 0], front = D / 2;
  const body = rounded([[-W / 2 + 0.05, -y, 0.02], [W / 2 - 0.05, -y, 0.02], [W / 2, -y + 0.06, 0.02], [W / 2 - 0.02, y, 0.03], [-W / 2 + 0.02, y, 0.03], [-W / 2, -y + 0.06, 0.02]]);
  const bowl = (r, k = 0.86) => [[-r, 0], ...range(15, (i) => { const a = PI + ((i + 0.5) / 15) * PI; return [r * cos(a), r * k * sin(a)]; }), [r, 0]];
  const pins = (n, w, h, yy, zz) => range(n, (i) => box([w, h, 0.01, 0.002], 'e0b84e', [(i - (n - 1) / 2) * 0.043, yy, zz], { f: 'metal' }));
  return {
    parts: [
      ...(clear
        ? [// The green board and its contacts show through a clear shell.
          cut(body.map(([a, b]) => [a * 0.95, b * 0.94]), D - 0.09, clear, at, { e: 0.03, f: 'satin' }), box([W - 0.24, 0.012, D - 0.08, 0.004], line, [0, 0.36, 0], { f: 'satin' }), box([0.92, 0.72, 0.012, 0.004], line, [0, 0.76, -D / 2 + 0.042], { f: 'satin' }), ...[-1, 1].flatMap((s) => [box([0.012, 0.9, 0.012, 0.003], line, [s * 0.62, 0.62, D / 2 - 0.043]), ring([0.075, 0.009], line, [s * 0.58, 0.86, -D / 2 + 0.04]), ring([0.075, 0.009], line, [s * 0.58, 0.24, -D / 2 + 0.04])]),
          cut(body, D, c, at, { e: 0.035, f })]
        : [cut(body, D, c, at, { e: 0.035, f })]),
      // The scoop: a raised rim round a sunken bowl.
      cut(bowl(0.44), 0.05, c, [0, H - 0.012, front - 0.012], { e: 0.014, f }), cut(bowl(0.37), 0.012, lo, [0, H - 0.03, front + 0.012], { e: 0.004, f: 'satin' }), tube(bowl(0.4).slice(1, -1).map(([a, b]) => [a, H - 0.02 + b, front + 0.016]), [0.011, 0.011], hi, { f: 'satin' }),
      // Screws in their wells.
      ...[[0.57, 0.89], [0.57, 0.23]].flatMap(([a, b]) => [cyl([0.075, 0.075, 0.012, 0.004], line, [a, b, front + 0.001], { r: FACE, m: 1, f: 'matte' }), cyl([0.054, 0.054, 0.02, 0.008], 'd3d6dd', [a, b, front + 0.006], { r: FACE, m: 1, f: 'metal' }), box([0.062, 0.014, 0.006, 0.002], '3a3c43', [a, b, front + 0.016], { m: 1, r: [0, 0, 30] }), box([0.014, 0.062, 0.006, 0.002], '3a3c43', [a, b, front + 0.016], { m: 1, r: [0, 0, 30] })]),
      // The plate, blank: a grey field, a fine frame and a line across.
      cut(oblong(0.8, 0.45, 0.035), 0.012, '8b8d92', [0, 0.41, front + 0.003], { e: 0.003, f: 'satin' }), ...[[0.52, 0.17, 0.495], [0.7, 0.1, 0.315]].map(([w, h, b]) => cut(oblong(w, h, 0.03), 0.006, 'dfe1e6', [0, b, front + 0.0095], { h: [oblong(w - 0.022, h - 0.022, 0.024)], e: 0.001, f: 'satin' })),
      // Behind: the panel, two posts at the sides, the slot.
      cut(oblong(0.94, 0.76, 0.03), 0.02, clear ? lo : hi, [0, 0.76, -front - 0.004], { e: 0.007, f: clear ? 'clear' : 'satin' }), box([0.56, 0.1, 0.012, 0.004], dark, [0, 0.235, -front - 0.001], { f: 'matte' }), ...pins(12, 0.022, 0.07, 0.235, -front - 0.006), box([0.56, 0.1, 0.014, 0.01], hi, [0, 0.1, -front - 0.002], { f }),
      ...(clear ? pins(12, 0.022, 0.1, 0.1, -D / 2 + 0.04) : []), box([W - 0.5, 0.012, 0.13, 0.004], '08090b', [0, 0.003, 0]), ...range(12, (i) => box([0.022, 0.012, 0.05, 0.002], 'e0b84e', [(i - 5.5) * 0.072, -0.001, 0], { f: 'metal' })),
    ],
    view: [-0.4, 0.2],
  };
}

/** Anker's Nano 3, black: a soft small block, a USB-C mouth in its face, two flat prongs that fold into their slots. Lying, mouth to the front. */
function nano() {
  const c = '2b2d32', hi = '4a4d55', W = 0.96, L = 1.24, sq = (w, r) => oblong(w, w, r), y = W / 2;
  return {
    parts: [
      cut(sq(W, 0.24), L, c, [0, y, 0], { e: 0.05, f: 'satin' }), cut(sq(W - 0.12, 0.2), 0.012, '1d1e22', [0, y, L / 2 + 0.001], { e: 0.004, f: 'gloss' }),
      cut(oblong(0.34, 0.13, 0.064), 0.014, hi, [0, y, L / 2 + 0.006], { e: 0.004, f: 'metal' }), cut(oblong(0.3, 0.09, 0.044), 0.014, '08090b', [0, y, L / 2 + 0.009], { e: 0.003, f: 'matte' }), box([0.2, 0.022, 0.012, 0.003], hi, [0, y, L / 2 + 0.013]),
      cut(sq(W + 0.004, 0.24), 0.01, hi, [0, y, L / 2 - 0.1], { e: 0.003, f: 'satin' }),
      // The hinge block, its two slots, and the prongs standing out behind.
      box([0.34, 0.6, 0.02, 0.008], '1d1e22', [0, y + 0.13, -L / 2 - 0.003], { f: 'satin' }), box([0.075, 0.66, 0.022, 0.006], '08090b', [0.21, y + 0.1, -L / 2 - 0.004], { m: 1, f: 'matte' }), box([0.075, 0.02, 0.4, 0.006], '08090b', [0.21, W - 0.0085, -L / 2 + 0.2], { m: 1, f: 'matte' }),
      cut(rounded([[-0.09, 0, 0.01], [0.09, 0, 0.01], [0.09, 0.62, 0.05], [-0.09, 0.62, 0.05]]), 0.034, 'd3d6dd', [0.21, y + 0.12, -L / 2 + 0.03], { m: 1, r: [-90, 90, 0], h: [circle(0.032, 14).map(([a, b]) => [a, b + 0.51])], e: 0.006, f: 'metal' }),
    ],
    view: [2.5, 0.42],
  };
}

const WHITE = { post: 'b9bbc2', c: 'eceae8', dish: 'dcdad8', rim: 'ffffff' };
const MODELS = {
  [g('sagankradptr-aa-5d')]: nano(),
  [g('brawler64pro-smoke')]: brawlerPro({ skin: '6b6e76', deep: '3a3c43', rib: '26282d', plate: '4a4c52', lip: '777a83', line: '1d1e22', bump: '8b8e96', bumpHi: 'b3b6bf', cap: WHITE }),
  [g('brawler64pro-red')]: brawlerPro({ skin: 'e0303a', deep: 'a01620', rib: '6b0d14', plate: 'd63a48', lip: 'f27a84', line: '6b0d14', bump: '8b8e96', bumpHi: 'b3b6bf', cap: WHITE }),
  [g('sagfrvrpk64-blue')]: pak({ c: '2fa0cc', lo: '1673a0', hi: '7ccbe8', line: '0d4a68', clear: '1583ac' }),
  [g('sagfrvrpk64-green')]: pak({ c: '2fc04a', lo: '138a2c', hi: '86e696', line: '0b4f1a', clear: '16932f' }),
  [g('sagfrvrpk64-purple')]: pak({ c: '9a80c8', lo: '6a5296', hi: 'cbb8ec', line: '3a2a5c', clear: '6d559c' }),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
export { brawlerPro, WHITE };
