/** More PowerA: pads, headsets and two cases. Outlines and places measured on the maker's photos; no picture is used, no lettering, no logos. */
import { blob, box, cut, cyl, FACE, ring, rounded, tube } from '../kit.mjs';
import { cross, dice, even, front, hoop, joined, leans, ls10, oblong, plus, pose, shells, shoulders, side, stick, usbA, zipped } from './powera-b.mjs';
import { advantage, BLACK, dense, gem, inset, LETTERS, lighter, standard, within } from './xbox-retro-pads.mjs';

const { cos, sin, PI } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const r4 = (v) => +v.toFixed(4);
const F = 0.17;

/* ---------- Xbox pads: the shell of the ones before, in other colours. ---------- */
const plain = (shell, back, edge, deep, hi, o) => ({ shell, back, edge, crown: back, crownHi: edge, trigger: deep, guideRim: deep, guide: 'f0f1f5', lamp: 'e6e8ec', small: shell, rim: deep, collar: back, well: deep, post: back, stick: shell, cap: hi, grip: edge, cross: shell, crossRim: deep, crossMid: hi, face: back, ...o });
const VIOLET = plain('7a63c8', '6a55b2', '9a86dc', '40307c', '8a74d6', { cable: 'e4e5ea', face: '53429c', tint: ['e6e2f6'] });
const RED = plain('e4203c', 'd01a34', 'f45a6e', '86101f', 'f03c55', { cable: '34363c', guideRim: '15161a', tint: LETTERS });
const WAVE = plain('26468c', '1f3b78', '4468b0', '12244e', '34589e', { cable: '3a3f48', face: '1b3468', lock: '2fd0d0', paddle: '2fd0d0', tint: ['5fa8e8'] });
/** Blue Wave: a teal sea over the right side, its crest curling round the buttons, its foam torn into fingers by the stick; darker lines run through it. */
const waves = ({ P, o }) => {
  const sea = [[716, 338], [765, 338], [808, 362], [836, 412], [858, 485], [880, 565], [900, 650], [906, 712], [896, 752], [874, 742], [862, 706], [842, 722], [824, 690], [800, 704], [784, 664], [758, 678], [744, 640], [716, 660], [704, 628], [716, 590], [712, 545], [690, 508], [664, 512], [650, 484], [628, 492], [630, 452], [612, 446], [628, 408], [622, 384], [652, 372], [676, 350]].map((q) => P(...q));
  const flat = inset(dense(o), F * 0.5 + 0.004), body = dense(sea).map(([x, y]) => { let v = x; while (!within(flat, [v, y])) v -= 0.004; return [v, y]; }), [kx, ky] = P(738, 446), keys = [[738, 384], [800, 446], [738, 508], [676, 446]].map((q) => P(...q)), room = inset(body, 0.012);
  const open = ([x, y]) => within(room, [x, y]) && keys.every(([a, b]) => Math.hypot(x - a, y - b) > 0.074);
  const lines = [
    ...range(5, (i) => range(110, (k) => { const a = (k * 3.3 * PI) / 180, r = 0.05 + i * 0.036 + 0.006 * sin(a * 3 + i); return [kx + r * cos(a), ky + r * sin(a)]; })),
    ...range(13, (i) => range(80, (k) => { const t = k / 79; return [0.27 + t * 0.5, 0.67 - i * 0.036 - t * 0.12 + 0.022 * sin(t * 13 + i * 0.7)]; })),
  ];
  // Each unbroken run becomes one flat ribbon, thin at its ends.
  const runs = lines.flatMap((l) => l.reduce((all, p) => { if (open(p)) all.at(-1).push(p); else if (all.at(-1).length) all.push([]); return all; }, [[]])).filter((l) => l.length > 7);
  return [cut(body, 0.008, '1f9fb4', [0, 0, F + 0.001], { e: 0.002, f: 'satin' }), ...runs.map((l) => {
    const n = l.length, w = (i) => 0.0062 * sin((PI * (i + 0.6)) / (n + 0.2)) ** 0.5, off = (s) => l.map(([x, y], i) => { const [a, b] = [l[Math.max(0, i - 1)], l[Math.min(n - 1, i + 1)]], [u, v] = [b[0] - a[0], b[1] - a[1]], d = Math.hypot(u, v); return [r4(x - (v / d) * w(i) * s), r4(y + (u / d) * w(i) * s)]; });
    return cut([...off(1), ...off(-1).reverse()], 0.008, '1f4a92', [0, 0, F + 0.004], { e: 0.002, f: 'satin' });
  })];
};
/** Light round every control and along the seam: left stick, right stick, D-pad, buttons, seam. */
const lights = ([l, r, d, b, s]) => ({ P, o }) => [
  ...[[P(266, 430), l], [P(614, 573), r]].map(([at, c]) => ring([0.118, 0.0125], c, [...at, F + 0.04], { f: 'glow' })),
  cut(plus(0.31, 0.158), 0.022, d, [...P(379, 584), F + 0.004], { e: 0.007, f: 'glow' }),
  ...[[738, 384], [800, 446], [738, 508], [676, 446]].map((q) => ring([0.0585, 0.009], b, [...P(...q), F + 0.016], { f: 'glow' })),
  cut(o.map(([x, y]) => [r4(x * 1.007), r4(0.55 + (y - 0.55) * 1.01)]), 0.02, s, [0, 0, 0.02], { o: 1, e: 0.007, f: 'glow' }),
];
const NIGHT = { ...BLACK, shell: '34373c', back: '2d3035', crown: '2b2d32', trigger: '34363b' };
/** OPS: no lead. Four square buttons under the fingers, lock slides by the triggers, studs on the handles; v3 has its charge contacts there. */
const OPS = { ...NIGHT, cable: undefined, guide: '3a3d44', guideRim: '5b6067', lamp: '34373c', lock: '8a8e97', tint: ['c9ccd4'] };
const ops = (v3) => (at) => {
  const B = front(359, 567, 0.00272), z = -F - 0.012, K = '16171a', hi = '565a62', pad = rounded([[-0.062, -0.07, 0.018], [0.07, -0.075, 0.018], [0.06, 0.07, 0.018], [-0.055, 0.075, 0.018]]);
  const studs = advantage(OPS)().filter((q) => q.f === 'rubber');
  const keys = [[502, 353, -14, -0.225], [505, 416, 12, -0.232]].flatMap(([x, y, t, d]) => [cut(pad.map(([a, b]) => [a * 1.14, b * 1.12]), 0.06, K, [...B(x, y), d + 0.012], { r: [0, 0, t], m: 1, e: 0.012, f: 'satin' }), cut(pad, 0.06, '3a3d44', [...B(x, y), d], { r: [0, 0, t], m: 1, e: 0.018, f: 'gloss' }), cut(pad.map(([a, b]) => [a * 0.7, b * 0.7]), 0.012, '4a4e56', [...B(x, y), d - 0.028], { r: [0, 0, t], m: 1, e: 0.004, f: 'matte' })]);
  const slides = [cut(oblong(0.115, 0.045, 0.021), 0.02, K, [...B(446, 289), z - 0.004], { m: 1, e: 0.005, f: 'matte' }), blob([0.02, 0.02, 0.02], hi, [...B(446, 287), z - 0.014], { m: 1, f: 'gloss' })];
  const plate = cut(oblong(v3 ? 0.38 : 0.47, v3 ? 0.16 : 0.2, 0.02), 0.012, v3 ? '1f2125' : '3f4248', [...B(359, v3 ? 332 : 383), z], { e: 0.004, f: 'gloss' });
  return [
    ...studs, ...keys, ...slides, plate,
    ...(v3 ? [...range(4, (i) => cyl([0.012, 0.012, 0.012, 0.003], 'd9b45a', [-0.048 + i * 0.032, B(0, 377)[1], z], { r: FACE, f: 'metal' })), ...[401, 430].map((y) => box([0.1, 0.05, 0.03, 0.012], '3a3d44', [...B(359, y), z], { f: 'gloss' })), ...lights(['ff4fa3', '38c8ff', '38a8ff', 'c86bff', '4f9bff'])(at)]
      : [cut(oblong(0.1, 0.055, 0.026), 0.03, hi, [...B(359, 284), z], { e: 0.01, f: 'gloss' }), box([0.1, 0.036, 0.02, 0.016], K, [...B(359, 434), z]), box([0.044, 0.03, 0.03, 0.008], hi, [B(366, 0)[0], B(0, 434)[1], z - 0.004])]),
    // The charge socket at the top.
    box([0.11, 0.02, 0.045, 0.02], '08090b', [0, 1.066, -0.05]),
  ];
};

/* ---------- Switch 2 pads. ---------- */
/** Advantage Wireless: black, lit round its controls and along its foot. */
function wirelessTwo() {
  const P = front(348, 548, 0.00285), z = F, c = '35373c', o = (l) => l.map(([x, y]) => P(x, y)), K = '15161a', hi = '4a4d55';
  const half = o([[348, 168], [440, 169], [495, 177], [535, 195], [560, 230], [580, 290], [600, 370], [614, 430], [620, 490], [612, 528], [592, 544], [565, 548], [542, 541], [526, 519], [512, 487], [490, 455], [462, 437], [425, 432], [348, 431]]);
  const L = P(193, 265), R = P(425, 350), D = P(268, 351), G = { l: 'ff3f8e', r: 'd04bff', d: 'a45cff', b: '7d5cff', s: '3f7dff' }, line = even(half);
  return {
    parts: [
      ...shells(line, { F, c, back: '2d2f34', well: '0d0e10', grip: { p: [0.135, 0.42, 0.17, 2.3, 1.12, 1.2], at: [0.6, 0.42, -0.155], r: [0, 0, 11], edge: '5b5e67' }, screws: [[0.63, 0.14, -0.29], [0.3, 0.42, -0.194], [0.3, 0.95, -0.194]] }),
      cut(line.map(([x, y]) => [r4(x * 1.007), r4(0.54 + (y - 0.54) * 1.01)]), 0.02, G.s, [0, 0, 0.02], { o: 1, e: 0.007, f: 'glow' }),
      ...stick(L, z, { r: 0.098, collar: '222429', well: K, post: '26282d', c: '3c3f46', top: hi, glow: G.l, j: 0 }), ...stick(R, z, { r: 0.098, collar: '222429', well: K, post: '26282d', c: '3c3f46', top: hi, glow: G.r, j: 1 }),
      ...cross(D, z, 0.25, 0.09, '2f3136', { well: K, rim: hi, glow: G.d }),
      ...[[498, 225], [537, 265], [498, 305], [459, 265]].flatMap(([x, y]) => [...gem(P(x, y), 0.052, '34363c', K), ring([0.0605, 0.0085], G.b, [...P(x, y), z + 0.014], { f: 'glow' })]),
      ...[[242, 201], [277, 237], [420, 237], [455, 201], [348, 391]].map(([x, y]) => box([0.054, 0.054, 0.024, 0.012], hi, [...P(x, y), z + 0.008], { f: 'gloss' })),
      ...shoulders([[0.27, 1.1, -0.04], [0.42, 1.065, -0.06], [0.54, 0.99, -0.08], [0.61, 0.89, -0.09]], [0.45, 0.94, -0.2], '2f3136', '43464d'),
      // Two buttons on its back; the charge socket on top.
      ...[-1, 1].map((s) => cut(oblong(0.1, 0.17, 0.035), 0.05, '43464d', [s * 0.385, 0.5, -0.215], { r: [0, 0, s * -10], e: 0.016, f: 'gloss' })), box([0.12, 0.02, 0.05, 0.02], '08090b', [0, 1.084, -0.05]),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}
/** Advantage Wired with lights: milk white all over, five small keys in a row along its foot. Off, as it is in the box. */
function wiredTwo() {
  const P = front(346.5, 572, 0.00285), z = F, c = 'eef0f4', K = 'b3b7bf', key = 'f7f8fa', o = (l) => l.map(([x, y]) => P(x, y));
  const half = o([[346.5, 209], [440, 210], [500, 219], [535, 238], [560, 275], [582, 340], [600, 415], [609, 480], [609, 525], [597, 555], [575, 570], [548, 572], [527, 560], [513, 530], [498, 505], [470, 483], [430, 474], [346.5, 473]]);
  const L = P(195, 310), R = P(421, 390), D = P(269, 391), st = { r: 0.095, collar: 'd9dce2', well: K, post: 'dfe2e7', c: 'eceef1', top: 'dfe1e6' };
  return {
    parts: [
      ...shells(even(half), { F, c, back: 'e2e5ea', well: '6d717b', grip: { p: [0.135, 0.42, 0.17, 2.3, 1.12, 1.2], at: [0.585, 0.42, -0.155], r: [0, 0, 11], edge: 'c3c7ce' }, screws: [[0.61, 0.14, -0.29], [0.3, 0.42, -0.194], [0.3, 0.92, -0.194]] }),
      ...stick(L, z, { ...st, j: 0 }), ...stick(R, z, { ...st, j: 1 }), ...cross(D, z, 0.24, 0.086, key, { well: '8b8f98', rim: 'dfe2e7' }),
      ...[[493, 270], [532, 308], [493, 347], [454, 308]].flatMap(([x, y]) => gem(P(x, y), 0.05, key, K)),
      ...range(5, (i) => { const at = P(268 + i * 39.5, 458); return [cut(oblong(0.088, 0.052, 0.018), 0.014, K, [...at, z + 0.003], { e: 0.004 }), cut(oblong(0.076, 0.04, 0.013), 0.024, key, [...at, z + 0.008], { e: 0.007, f: 'gloss' })]; }).flat(),
      ...shoulders([[0.27, 1.065, -0.04], [0.42, 1.035, -0.06], [0.54, 0.965, -0.08], [0.61, 0.87, -0.09]], [0.45, 0.92, -0.2], 'dfe2e7', 'f4f5f7'),
      ...[-1, 1].map((s) => cut(oblong(0.1, 0.17, 0.035), 0.05, 'f4f5f7', [s * 0.375, 0.5, -0.215], { r: [0, 0, s * -10], e: 0.016, f: 'gloss' })),
      // Its lead: a square plug in the top, ribs, over and down behind.
      box([0.12, 0.15, 0.08, 0.02], 'e6e8ec', [0, 1.1, -0.03]), ...range(4, (i) => cyl([0.036 - i * 0.002, 0.037 - i * 0.002, 0.018, 0.006], 'd9dce2', [-0.004 * i, 1.19 + i * 0.026, -0.03], { f: 'rubber' })),
      tube([[-0.01, 1.2, -0.03], [-0.03, 1.33, -0.035], [-0.12, 1.4, -0.06], [-0.23, 1.33, -0.13], [-0.32, 1.12, -0.26], [-0.34, 0.8, -0.37], [-0.28, 0.46, -0.4], [-0.1, 0.24, -0.36], [0.06, 0.18, -0.3]], [0.024, 0.024], 'eceef1', { f: 'rubber' }), ...usbA(0.16, 0.185, -0.28, [0, -20, -86], 'e6e8ec'),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}

/* ---------- Headsets. ---------- */
/** Flames on the cloth of the band, licking up from each end. */
const flames = () => {
  const next = dice(17), tongue = (l, w, s) => [[-w * 0.5, 0], [w * 0.5, 0], [w * 0.62, l * 0.25], [w * 0.2 + s * 0.012, l * 0.52], [w * 0.34 + s * 0.03, l * 0.72], [s * 0.045, l], [s * 0.012 - w * 0.1, l * 0.7], [-w * 0.35, l * 0.45], [-w * 0.62, l * 0.22]];
  return [-1, 1].flatMap((way) => range(3, (row) => range(4, (k) => {
    const t = 12 + row * 12 + next() * 4, z = -0.13 + k * 0.087 + (row % 2) * 0.02, [[x, y]] = hoop({ rx: 0.754, top: 1.724, y0: 1.12 }, t, t + 1, 2), q = (t * PI) / 180, n = Math.atan2(sin(q) / 0.604, cos(q) / 0.754) * deg, s = k % 2 ? 1 : -1;
    const lick = pose([cut(tongue(0.17, 0.066, s), 0.008, 'f08a24', [0, -0.085, 0], { e: 0.002, f: 'matte' }), cut(tongue(0.1, 0.034, s), 0.008, 'f7c64a', [0, -0.075, 0.0025], { e: 0.002, f: 'matte' })], [0, 90, 0]);
    return pose(lick, [0, 0, n], [x, y, z]).map((p) => (way > 0 ? p : { ...p, at: [-p.at[0], p.at[1], p.at[2]], r: [p.r[0], -p.r[1], -p.r[2]] }));
  }).flat()).flat());
};

/* ---------- Cases. ---------- */
/** What holds a zip and its pulls, on the left end of the top edge. */
const pulls = (x, y, c) => [box([0.12, 0.05, 0.08, 0.014], '6d717b', [x, y, 0], { r: [0, 0, 16], f: 'metal' }), ring([0.034, 0.009], '7d828c', [x - 0.075, y - 0.005, 0], { r: [90, 0, 0], f: 'metal' }), box([0.24, 0.026, 0.05, 0.01], c, [x - 0.2, y - 0.045, 0.02], { r: [0, 0, 18], f: 'rubber' })];
/** Protection Case for Switch 2: ribbed black cloth, blue-grey piping, a corded grip on a rubber bar; inside a flap of card pockets and a net. */
function caseTwo() {
  const [w, h, d] = [2.92, 1.38, 0.17], o = (g) => oblong(w + g * 2, h + g * 2, 0.42 + g, [0, h / 2]), K = '26282c';
  const { back, lid } = zipped({ o, d, skin: '45484d', wall: 0.05, band: '2b2d32', lining: '24262b', dome: 0.09 });
  const weave = (s) => range(41, (i) => range(17, (k) => { const x = -1.3 + i * 0.065 + (k % 2) * 0.0325, y = 0.1 + k * 0.074; return within(o(-0.09), [x, y]) ? [cut([[-0.02, 0], [0, -0.009], [0.02, 0], [0, 0.009]], 0.004, '4e5258', [r4(x), r4(y), s * (d + 0.0695)], { e: 0.001, f: 'matte' })] : []; }).flat()).flat();
  return {
    parts: [
      ...back, ...weave(-1), ...[-1, 1].map((s) => cut(o(0.018), 0.014, s > 0 ? '7f9fb0' : '6d717b', [0, 0, s * 0.045], { h: [o(-0.03)], e: 0.005, f: 'satin' })),
      box([1.9, 0.62, 0.03, 0.016], '303238', [0, 0.62, -0.02], { f: 'cloth' }), ...range(5, (i) => box([0.32, 0.24, 0.02, 0.01], '43464e', [-0.72 + i * 0.36, 0.72, 0.004], { f: 'soft' })), ...range(5, (i) => box([0.32, 0.24, 0.02, 0.01], '3a3d44', [-0.72 + i * 0.36, 0.46, 0.004], { f: 'soft' })), box([0.18, 0.13, 0.03, 0.012], '4a4d55', [0, 0.28, -0.01], { f: 'rubber' }),
      ...joined([...lid, ...weave(1), box([w - 0.5, 0.02, 0.012, 0.004], '4a4d55', [0, 0.62, d - 0.045], { f: 'rubber' })], 0),
      // The bar the grip stands on, the cord, and the ribbed sleeve round it.
      side(rounded([[-0.12, h - 0.01, 0.01], [0.12, h - 0.01, 0.01], [0.1, h + 0.05, 0.02], [-0.1, h + 0.05, 0.02]]), 1.48, K, [0, 0, 0], { e: 0.012, f: 'rubber' }), ...[-1, 1].map((s) => box([0.09, 0.07, 0.15, 0.02], '34363c', [s * 0.7, h + 0.05, 0], { f: 'rubber' })),
      tube([[-0.71, h + 0.06, 0], [-0.66, h + 0.13, 0], [-0.46, h + 0.23, 0], [-0.2, h + 0.25, 0], [0.2, h + 0.25, 0], [0.46, h + 0.23, 0], [0.66, h + 0.13, 0], [0.71, h + 0.06, 0]], [0.026, 0.026], '43464d', { f: 'cloth' }), box([0.9, 0.09, 0.11, 0.03], '3a3d43', [0, h + 0.25, 0], { f: 'rubber' }), ...range(15, (i) => box([0.022, 0.02, 0.114, 0.006], '26282c', [-0.4 + i * 0.057, h + 0.206, 0], { f: 'rubber' })),
      ...pulls(-0.96, h + 0.035, '4a4d55'),
    ],
    joints: [{ label: 'Open the case', at: [0, h, 0], axis: [-1, 0, 0], by: 72 }], view: [-0.4, 0.2],
  };
}
/** Case for the PlayStation Portal: a smooth black shell with a raised slope-sided panel, navy sides, a soft strap; cut-outs for the handles inside. */
function portalCase() {
  const [w, h, d] = [3.2, 1.45, 0.2], o = (g) => oblong(w + g * 2, h + g * 2, 0.4 + g, [0, h / 2]), N = '2f344c', P = front(352, 516, 0.00516);
  const { back, lid } = zipped({ o, d, skin: '37383d', wall: 0.06, band: N, lining: '2b3046', f: 'satin', dome: 0.08, bandF: 'cloth' });
  const panel = (g) => rounded([[P(97 - g, 0)[0], P(0, 497 + g)[1], 0.09], [P(610 + g, 0)[0], P(0, 497 + g)[1], 0.09], [P(522 + g, 0)[0], P(0, 252 - g)[1], 0.12], [P(190 - g, 0)[0], P(0, 252 - g)[1], 0.12]]);
  const face = (s) => [cut(panel(0), 0.07, '3f4046', [0, 0, s * (d + 0.06)], { e: 0.032, f: 'satin' }), cut(panel(-14), 0.012, '3a3b40', [0, 0, s * (d + 0.093)], { e: 0.004, f: 'satin' })];
  const well = (x) => cut(oblong(0.34, 0.74, 0.16), 0.03, '1f2336', [x, 0.7, -0.06], { e: 0.008, f: 'soft' });
  return {
    parts: [
      ...back, ...face(-1), well(-1.2), well(1.2), box([1.5, 0.95, 0.06, 0.03], '3a405c', [0, 0.72, -0.05], { f: 'cloth' }), ...[-1, 1].map((s) => box([0.1, 0.5, 0.03, 0.012], '454b69', [s * 1.2, 0.7, -0.03], { r: [0, 0, 90], f: 'cloth' })),
      ...joined([...lid, ...face(1), box([1.3, 0.9, 0.03, 0.014], '343a54', [0, 0.72, d - 0.05], { f: 'cloth' })], 0),
      side(rounded([[-0.13, h - 0.01, 0.01], [0.13, h - 0.01, 0.01], [0.11, h + 0.035, 0.015], [-0.11, h + 0.035, 0.015]]), 1.86, N, [0, 0, 0], { e: 0.01, f: 'cloth' }),
      tube([[-0.72, h + 0.03, 0], [-0.55, h + 0.14, 0], [-0.28, h + 0.28, 0], [0, h + 0.32, 0], [0.28, h + 0.28, 0], [0.55, h + 0.14, 0], [0.72, h + 0.03, 0]], [0.02, 0.02], '34363c', { w: 6, f: 'cloth' }), ...[-1, 1].map((s) => box([0.1, 0.03, 0.24, 0.01], '3a405c', [s * 0.71, h + 0.04, 0], { f: 'cloth' })),
      ...pulls(-1.1, h + 0.035, '4a4f68'),
      // The flap over the hole for the charging lead, in its foot.
      box([0.17, 0.04, 0.13, 0.02], '454b69', [0, -0.012, 0], { f: 'rubber' }),
    ],
    joints: [{ label: 'Open the case', at: [0, h, 0], axis: [-1, 0, 0], by: 72 }], view: [-0.4, 0.2],
  };
}

const P = (id) => `g-powera-${id}`;
const MODELS = {
  [P('xbgp0379-01')]: standard(VIOLET), [P('1519366-01')]: standard(RED),
  [P('xbgp0520-01')]: standard(WAVE, { more: (at) => [...waves(at), ...advantage(WAVE)()] }),
  [P('xbgp0140-02')]: standard({ ...NIGHT, cable: '464950', lock: '8a8e97', tint: ['eceef2'] }, { more: (at) => [...lights(['e04bff', '38a0ff', '4f8bff', 'e04bd0', '8a6bff'])(at), ...advantage({ ...NIGHT, lock: '8a8e97' })()] }),
  [P('pcgp0381-01')]: standard(OPS, { more: ops(false) }), [P('pcgp0382-01')]: standard(OPS, { more: ops(true) }),
  [P('nsgp0632-01')]: wirelessTwo(), [P('nsgp0524-01')]: wiredTwo(),
  [P('cphs0626-01')]: ls10({ c: '33353a', hi: '4a4d55', pad: 'f56f94', inner: '8a5cc8', under: '7a3f9c', wire: 'f0962e', disc: '383a40', knurl: '43464d', tip: 'f0567e', seam: 'c0489c', band: '2f3136', fork: '4a4d55', slots: '17181b', leaves: ['f0762e', 'c8427c'] }),
  [P('xbhs0540-01')]: ls10({ c: 'ee3a52', hi: 'd42c44', pad: '9c1838', inner: '7a1230', under: 'a81c3c', wire: 'c8283e', disc: 'f0405a', knurl: 'd83048', tip: 'b01c34', band: 'b0283a', seam: '7a1230', fork: 'f4667a', slots: '7a1230', more: flames() }),
  [P('pshs0510-01')]: ls10({ c: '36383d', hi: '4f525b', pad: '313338', inner: '232428', under: '2d2f34', wire: '43464e', tag: '1f56c8', disc: '3e4047', knurl: '4a4d55', tip: '26272c', band: '303237', fork: '4a4d55', slots: '17181b', wired: false }),
  [P('pshs0511-01')]: ls10({ c: 'eceef1', hi: 'cfd3d9', pad: '34363c', inner: '26272c', under: '34363c', wire: 'e4e6ea', tag: '1f56c8', disc: 'f4f5f7', knurl: 'dcdfe4', tip: '34363c', seam: '6d717b', fork: 'dfe2e7', slots: '8b8f98', wired: false }),
  [P('nscs0552-01')]: caseTwo(), [P('pscs0534-01')]: portalCase(),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
export { lights, NIGHT, ops, plain, wiredTwo, caseTwo, portalCase };
