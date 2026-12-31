/** PowerA's printed pads and headsets, and one boxed shooter. Prints drawn by eye from the maker's photos as raised shapes; no picture is used, no lettering, no logos. */
import { box, cut, cyl, FACE, place, ring, rounded, tube } from '../kit.mjs';
import { dice, hoop, ls10, pose, wireless } from './powera-b.mjs';
import { NIGHT, ops, plain } from './powera-c.mjs';
import { BD, BH, BW, burst, carton, clipped, flat, oblong, rise, sheet } from './stoneage-c.mjs';
import { advantage, dense, inset, LETTERS, lighter, standard, within } from './xbox-retro-pads.mjs';

const { cos, sin, PI } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const r4 = (v) => +v.toFixed(4);
const F = 0.17, E = F * 0.5;

/* ---------- Prints on the pad's face. Places are read off the photos, 560 wide. ---------- */
const spot = (P) => ([x, y]) => P(500 + (x - 280) * 1.887, 258 + (y - 150) * 1.793);
/** A stroke along a line, `w` wide at the middle, thinner at its ends; only the runs on the flat of the face. */
const stroke = (flatFace, line, w, c, z, { taper = 1, f = 'satin' } = {}) => {
  const runs = line.reduce((all, p) => { if (within(flatFace, p)) all.at(-1).push(p); else if (all.at(-1).length) all.push([]); return all; }, [[]]).filter((l) => l.length > 1);
  return runs.map((l) => {
    const n = l.length, wide = (i) => (w / 2) * (taper ? Math.max(0.16, 1 - taper * (i / (n - 1))) : 1);
    const off = (s) => l.map(([x, y], i) => { const [a, b] = [l[Math.max(0, i - 1)], l[Math.min(n - 1, i + 1)]], [u, v] = [b[0] - a[0], b[1] - a[1]], d = Math.hypot(u, v) || 1; return [r4(x - (v / d) * wide(i) * s), r4(y + (u / d) * wide(i) * s)]; });
    return cut([...off(1), ...off(-1).reverse()], 0.006, c, [0, 0, z], { e: 0.001, f });
  });
};
/** Points put in between, so that a stroke stops close to the edge of the face. */
const finer = (pts, k = 6) => pts.flatMap((p, i) => (i ? range(k, (j) => p.map((v, q) => pts[i - 1][q] + ((v - pts[i - 1][q]) * (j + 1)) / k)) : [p]));
/** The shell in changing colours: `tint` gives one for a place. Upright slips on the flat of the face, short round lengths along its edge and side. */
const dress = (o, tint, n = 36) => {
  const line = inset(dense(o), E), m = line.length, slips = range(n, (i) => { const a = -0.84 + (i * 1.68) / n, w = 1.68 / n + 0.004, c = tint(a + w / 2); return c && cut(clipped(line, [[a, -0.1], [a + w, -0.1], [a + w, 1.3], [a, 1.3]]), 0.005, c, [0, 0, F + 0.001], { e: 0, f: 'satin' }); }).filter((q) => q && q.p.length > 2);
  const edge = range(Math.ceil(m / 3), (i) => { const l = range(5, (k) => line[(i * 3 + k) % m]), c = tint(l[1][0], l[1][1]); return c ? [F - E, 0.048, 0.012].map((z) => tube(l.map((p) => [...p, z]), [E + 0.003, E + 0.003], c, { f: 'satin' })) : []; }).flat();
  return [...slips, ...edge];
};

/** Arc Lightning: a white bolt from grip to grip, blue light round it, small forks running off. */
const bolt = ({ P, o }) => {
  const at = spot(P), face = inset(dense(o), E + 0.006), S = (l) => finer(l.map(at));
  const main = [[62, 306], [95, 300], [128, 310], [150, 300], [172, 284], [198, 282], [218, 264], [240, 262], [262, 274], [284, 278], [310, 268], [328, 252], [352, 252], [374, 266], [388, 290], [412, 312], [438, 308], [462, 316], [498, 304]];
  const forks = [[[98, 292], [106, 262], [98, 240], [112, 214]], [[122, 306], [146, 330], [150, 352], [178, 368]], [[104, 312], [110, 344], [102, 362], [122, 388]], [[180, 282], [196, 250], [188, 232], [212, 208], [220, 184]], [[214, 266], [228, 238], [246, 226]], [[86, 316], [76, 350], [82, 376]], [[398, 302], [392, 334], [366, 352], [358, 372]], [[430, 312], [428, 344], [414, 360]], [[462, 314], [466, 346], [476, 366], [472, 390]], [[444, 304], [456, 270], [446, 246], [462, 214]], [[366, 260], [360, 226], [342, 212], [332, 194]], [[480, 304], [486, 270], [478, 240]], [[250, 268], [262, 292], [284, 300]], [[300, 272], [306, 290], [324, 298]]];
  const face0 = inset(dense(o), E);
  return [
    ...dress(o, (x, y) => (y === undefined ? undefined : [[0.06, 'd8f3ff'], [0.13, '5fb4f4'], [0.22, '2a6ad0']].find(([k]) => Math.abs(y - 0.605) < k)?.[1])),
    ...[-1, 1].flatMap((s) => [[0.25, 0.25, '2a6ad0'], [0.18, 0.15, '5fb4f4'], [0.11, 0.075, 'd8f3ff']].map(([w, h, c], i) => cut(clipped(face0, range(9, (k) => { const a = (k / 8 - 0.5) * PI; return [s * (0.62 - w * cos(a)), 0.605 + h * sin(a)]; }).concat([[s * 1.1, 0.605 + h], [s * 1.1, 0.605 - h]])), 0.004, c, [0, 0, F + 0.0006 * (i + 1)], { e: 0, f: 'satin' }))),
    ...[...forks.map((l) => [l, 0.034]), [main, 0]].flatMap(([l, w]) => (w ? stroke(face, S(l), w, '2f7fe0', F + 0.002) : stroke(face, S(l), 0.07, '2f7fe0', F + 0.002, { taper: 0 }))),
    ...forks.flatMap((l) => stroke(face, S(l), 0.015, 'dff6ff', F + 0.008, { f: 'glow' })), ...stroke(face, S(main), 0.032, 'f2fbff', F + 0.009, { taper: 0, f: 'glow' }),
  ];
};
/** Arctic Ice: pale blue cracks from the right shoulder down under the right stick. */
const cracks = ({ P, o }) => {
  const at = spot(P), face = inset(dense(o), E + 0.006), S = (l) => finer(l.map(at)), c = '86e8f2';
  const wide = [[[446, 206], [430, 228], [404, 240], [384, 256], [370, 268], [360, 284]], [[300, 340], [280, 352], [262, 350], [252, 336]]];
  const thin = [[[410, 238], [390, 216], [368, 208], [344, 218], [328, 206]], [[368, 208], [360, 190]], [[430, 228], [452, 250], [470, 256], [478, 280]], [[452, 250], [444, 276], [456, 296]], [[384, 256], [400, 284], [424, 296], [448, 290]], [[400, 284], [390, 310], [396, 334], [380, 350]], [[424, 296], [436, 316]], [[360, 284], [372, 312], [366, 338], [346, 352]], [[372, 312], [390, 310]], [[352, 262], [326, 256], [306, 266], [290, 284], [296, 306]], [[306, 266], [298, 244]], [[290, 284], [268, 290], [262, 308], [274, 324], [262, 350]], [[262, 308], [244, 304]], [[252, 336], [232, 330], [218, 340], [208, 336]], [[252, 336], [246, 316]], [[280, 352], [290, 362], [306, 362]], [[366, 338], [386, 358]], [[422, 192], [430, 208], [446, 206]]];
  return [...wide.flatMap((l) => stroke(face, S(l), 0.05, c, F + 0.002, { taper: 0.5 })), ...thin.flatMap((l) => stroke(face, S(l), 0.021, c, F + 0.003, { taper: 0.6 }))];
};
/** Warrior's Nirvana: two plum branches, black ink and red blossom, and two swallows. */
const blossom = ({ P, o }) => {
  const at = spot(P), face = inset(dense(o), E + 0.008), S = (l) => finer(l.map(at)), ink = '26242a', next = dice(41);
  const boughs = [[[70, 446], [84, 412], [78, 386], [96, 356], [92, 330], [116, 304], [142, 288], [176, 280], [214, 266], [262, 264]], [[486, 384], [462, 366], [430, 350], [398, 346], [366, 360], [330, 376], [284, 382]]];
  const twigs = [[[92, 330], [80, 300], [62, 282]], [[96, 356], [116, 348], [136, 346]], [[84, 412], [106, 402], [128, 406]], [[142, 288], [132, 262], [116, 240]], [[176, 280], [190, 252], [208, 222], [214, 178]], [[190, 252], [172, 200], [152, 172]], [[116, 304], [104, 278], [106, 262]], [[430, 350], [440, 316], [432, 292], [402, 272]], [[440, 316], [468, 300], [476, 268], [452, 226], [446, 196]], [[398, 346], [412, 324], [404, 304]], [[330, 376], [310, 350], [296, 318], [306, 282], [312, 252]], [[462, 366], [480, 344], [506, 332]], [[468, 300], [492, 310], [510, 300]]];
  const flowers = [[70, 300, 9], [62, 320, 7], [84, 318, 8], [76, 282, 7], [100, 262, 10], [112, 246, 7], [68, 354, 8], [58, 372, 7], [82, 370, 9], [96, 384, 7], [72, 398, 9], [104, 404, 7], [126, 404, 7], [136, 346, 6], [64, 420, 8], [190, 208, 9], [204, 190, 8], [212, 222, 10], [186, 188, 7], [234, 226, 9], [226, 246, 7], [196, 256, 9], [180, 266, 7], [136, 300, 7], [116, 288, 6], [300, 352, 9], [322, 360, 11], [336, 376, 8], [306, 372, 8], [290, 304, 7], [300, 288, 7], [314, 268, 7], [350, 354, 7], [418, 312, 10], [432, 326, 8], [410, 326, 7], [426, 296, 7], [452, 340, 6], [472, 316, 8], [494, 334, 9], [508, 322, 7], [488, 352, 7], [470, 244, 8], [478, 262, 7], [452, 214, 7], [464, 280, 6], [404, 240, 7]];
  const petals = (r, a) => range(25, (i) => { const t = (i / 25) * 2 * PI, k = r * (0.72 + 0.28 * Math.abs(cos(2.5 * t))); return [r4(k * cos(t + a)), r4(k * sin(t + a))]; });
  const bird = (x, y, k, turnBy, belly) => pose([cut([[-0.5, 0.02], [-0.2, 0.09], [0.1, 0.1], [0.34, 0.06], [0.46, 0], [0.34, -0.05], [0.05, -0.08], [-0.2, -0.04], [-0.62, -0.14], [-0.4, -0.02], [-0.7, 0.04]].map(([a, b]) => [a * k, b * k]), 0.006, ink, [0, 0, 0], { e: 0.001 }), cut([[0, 0.06], [-0.1, 0.4], [-0.34, 0.72], [0.02, 0.56], [0.2, 0.26], [0.2, 0.06]].map(([a, b]) => [a * k, b * k]), 0.006, belly ? '6d6a70' : ink, [0, 0, 0.001], { e: 0.001 }), cut([[0.02, -0.04], [-0.02, -0.3], [-0.18, -0.52], [0.12, -0.32], [0.2, -0.04]].map(([a, b]) => [a * k, b * k]), 0.006, ink, [0, 0, 0.001], { e: 0.001 })], [0, 0, turnBy], [...at([x, y]), F + 0.004]);
  return [
    ...boughs.flatMap((l) => stroke(face, S(l), 0.05, ink, F + 0.002, { taper: 0.75 })), ...twigs.flatMap((l) => stroke(face, S(l), 0.02, ink, F + 0.002, { taper: 0.7 })),
    ...flowers.filter(([x, y]) => within(inset(face, 0.012), at([x, y]))).flatMap(([x, y, r]) => { const q = at([x, y]), k = r * 0.0041; return [cut(petals(k, next() * 2), 0.006, next() > 0.28 ? 'd8283a' : 'ec6a78', [...q, F + 0.006], { e: 0.001 }), cut(oblong(k * 0.5, k * 0.5, k * 0.2), 0.004, 'f8d9c4', [...q, F + 0.01], { e: 0.001 })]; }),
    ...bird(364, 210, 0.16, 38, true), ...bird(162, 356, 0.075, -8, false),
  ];
};
/** Moonlit Palms: glossy black fronds on matt black. */
const palms = ({ P, o }) => {
  const at = spot(P), face = inset(dense(o), E + 0.006), c = '101114';
  const leaves = [[60, 262, 0.46, 0, -112], [60, 446, 0.56, 0, -30], [318, 262, 0.42, 0, 66], [356, 214, 0.34, 0, -62], [350, 408, 0.5, 0, -52], [470, 262, 0.42, 0, 172], [506, 456, 0.42, 0, 30]];
  const blade = (l) => range(8, (i) => { const y = l * (0.08 + i * 0.11), a = l * 0.27 * sin(PI * (0.36 + i * 0.075)); return [1, -1].map((s) => [[0, y], [s * a * 0.55, y + l * 0.14], [s * a, y + l * 0.32]]); }).flat();
  return leaves.flatMap(([x, y, l, , a]) => { const [px, py] = at([x, y]), put = ([u, v]) => [px + u * cos(a / deg) - v * sin(a / deg), py + u * sin(a / deg) + v * cos(a / deg)]; return [[[0, 0], [0, l * 0.5], [0, l]], ...blade(l)].flatMap((line) => stroke(face, finer(line, 3).map(put), 0.036, c, F + 0.002, { taper: 0.92, f: 'gloss' })); });
};
/** Blue Sparkle: fine glitter over a deep pearl blue, violet towards the grips. */
const glitter = ({ o }) => {
  const next = dice(77), face = inset(dense(o), E + 0.01), out = [];
  while (out.length < 170) { const p = [(next() - 0.5) * 1.5, next() * 1.02]; if (within(face, p)) out.push(p); }
  return [...dress(o, (x) => { const k = Math.min(1, Math.max(0, (Math.abs(x) - 0.2) / 0.5)); return mixed(['35309a', '3f2f98', '52298a'], k * 0.999); }), ...out.map(([x, y], i) => cut([[-0.0048, 0], [0, -0.0048], [0.0048, 0], [0, 0.0048]], 0.003, ['7f7cf0', '5f8cf0', 'a07cf0'][i % 3], [r4(x), r4(y), F + 0.004], { e: 0.0005, f: 'metal' }))];
};
/** Beach Vibes: pink, sand and sea, one running into the next across the face. */
const mixed = (stops, t) => { const i = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1))), f = t * (stops.length - 1) - i, h = (s, k) => parseInt(s.slice(k, k + 2), 16); return [0, 2, 4].map((k) => Math.round(h(stops[i], k) + (h(stops[i + 1], k) - h(stops[i], k)) * f).toString(16).padStart(2, '0')).join(''); };
const SHORE = ['f58cc0', 'f3b3bc', 'f0dcb8', 'a8dcc4', '5fcfc8', '4cc4cc'];
const shore = ({ o }) => dress(o, (x, y = 0.6) => mixed(SHORE, Math.min(0.999, Math.max(0, (x + 0.8 + (y - 0.6) * 0.1) / 1.55))), 44);

/** The front's soft hills take the colour of the face under them. */
const hills = (m, shell, [l, r]) => ({ ...m, parts: m.parts.map((q) => (q.s === 'turn' && q.c === shell && q.at[2] < F ? { ...q, c: q.at[0] < 0 ? l : r, at: [q.at[0], q.at[1], q.at[2] + 0.009] } : q)) });
const wiredPad = (c, print) => standard(c, { more: (at) => [...print(at), ...advantage(c)()] });
const ARC = { ...plain('1b3d86', '2b2d32', '4a4d55', '15161a', '3a3d44', { cable: '34363c', crown: '24262b', crownHi: '3b3e45', trigger: '2b2d32', small: '24262b', rim: '101114', collar: '1d1e22', well: '0e0f11', post: '1b1c1f', stick: '34363b', cap: '3f4248', grip: '4e515a', cross: '26282d', crossRim: '0f1012', crossMid: '3a3d43', face: '1d1e22', lock: '6d717b', tint: LETTERS }) };
const ICE = plain('f1f3f6', 'e4e7ec', 'c9cdd4', 'b9bec7', 'fafbfc', { cable: 'eceef1', crown: 'e6e9ed', crownHi: 'f4f5f7', trigger: 'dfe2e7', guide: '3a3d44', guideRim: 'c3c8d0', collar: 'd3d7dd', well: 'c3c8d0', post: 'd9dce2', face: 'eceef2', small: 'e6e9ed', rim: 'a9afb9', lock: 'd3d7dd' });
const PLUM = plain('efe0c4', 'e9ebee', 'c3c8d0', '9aa0aa', 'fbf6ea', { cable: '2b2d32', crown: '1f2024', crownHi: '383b42', trigger: '2b2d32', guide: '24262b', guideRim: 'e9ebee', lamp: '4a4d55', small: 'f4f5f8', rim: 'b9b3a4', collar: 'd4222f', well: 'c01c2a', post: '26282d', stick: '26282d', cap: '34363c', grip: '4a4d55', cross: 'f4f5f8', crossRim: 'a59c88', crossMid: 'fafbfc', face: '1d1e22', lock: '26282d', paddle: 'd8243a' });
const PALM = plain('34373b', 'f23f92', 'ff7ab4', '15161a', '3f4248', { cable: '2b2d32', crown: '1b1c20', crownHi: '34363c', trigger: '24262b', small: '1b1c20', rim: '0e0f11', collar: 'f2509a', well: 'f2662a', post: 'f28a2a', stick: 'c04ab8', cap: 'b03fae', grip: 'd06acb', cross: '17181b', crossRim: '0a0b0d', crossMid: '2b2d32', face: 'b23bb0', lock: '15161a', paddle: '5a4fc0', tint: ['f2b04a'] });
const SPARK = { ...ARC, shell: '35309a', tint: ['3f8cf0'], paddle: '2f6fe8', lock: '2f6fe8' };
const SLATE = { ...NIGHT, cable: undefined, shell: '767d86', back: 'aeb4bb', edge: 'c9ced5', crown: '2b2d32', trigger: '2f3136', guide: 'f0f1f5', guideRim: '3a3d44', lamp: '4a4d55', collar: '7fd89a', well: '5fc07e', small: '34363b', rim: '3a3e45', tint: ['c9d63a'] };
const SAND = plain('d8dcc0', 'e6e0f0', 'c9c0dc', '8f86a8', 'cbb4ea', { crown: 'b99be0', crownHi: 'cdb4ee', trigger: 'b99be0', guide: '24413f', guideRim: 'f0f2f4', small: '3fae98', rim: '7fb8b0', collar: 'f0604e', well: 'd84a3c', post: 'f0705e', stick: 'c4a6e8', cap: 'b795e0', grip: 'd6c2f2', cross: '3fae98', crossRim: '2a7f70', crossMid: '57c4ae', face: 'c6b0ea' });
/** Four keys and lock slides behind, as on the pads without a lead. */
const keyed = (c, print, to) => { const back = (at) => ops(false)(at).map((q) => ({ ...q, c: to[q.c] ?? q.c })); return standard(c, { more: (at) => [...print(at), ...back(at)] }); };

/** Enhanced Wireless: matt black, a bright metal cross, two keys behind. */
const night = () => {
  const m = wireless({ c: '37363a', back: '302f33', edge: '55545a', cap: '4a4a50', ring: '3b3b40', cross: 'd9dce2', button: '404046', post: '1b1c1f', deep: '131417' });
  const five = rounded([[-0.05, 0.085, 0.012], [-0.05, -0.02, 0.02], [0, -0.085, 0.02], [0.055, -0.05, 0.014], [0.05, 0.055, 0.02]]);
  return { ...m, parts: [...m.parts.map((q) => (q.c === 'd9dce2' ? { ...q, f: 'metal' } : q)), cut(five.map(([x, y]) => [x * 1.12, y * 1.1]), 0.05, '26262a', [0.37, 0.5, -0.196], { m: 1, e: 0.01, f: 'satin' }), cut(five, 0.05, '46464c', [0.37, 0.5, -0.216], { m: 1, e: 0.014, f: 'gloss' }), cut(oblong(0.1, 0.06, 0.028), 0.03, '46464c', [0, 0.45, -0.19], { e: 0.01, f: 'gloss' })] };
};

/* ---------- Headsets. ---------- */
/** Lines laid on the cloth of the band: each point is [degrees round, across]. */
const onBand = (line, w, c, up = 0) => {
  const pts = line.flatMap((p, i) => (i ? range(4, (j) => p.map((v, q) => line[i - 1][q] + ((v - line[i - 1][q]) * (j + 1)) / 4)) : [p]));
  return tube(pts.map(([t, z]) => { const [[x, y]] = hoop({ rx: 0.751 + up, top: 1.721 + up, y0: 1.12 }, t, t + 1, 2); return [x, y, z]; }), [w, w], c, { f: 'cloth' });
};
const both = (l) => [l, l.map(([t, z]) => [180 - t, z])];
const FROST = [[[14, -0.12], [24, -0.04], [32, -0.08], [44, 0.02], [58, -0.03]], [[24, -0.04], [28, 0.08], [38, 0.13]], [[32, -0.08], [38, -0.15]], [[44, 0.02], [50, 0.11], [62, 0.14]], [[14, 0.06], [28, 0.08]], [[58, -0.03], [68, 0.05]], [[58, -0.03], [66, -0.12]]];
const iceSet = () => ls10({ c: 'f0f1f3', hi: 'd8dbe0', pad: 'd9d5cb', inner: 'c4c1b8', under: 'd3cfc5', wire: '9adfe8', disc: 'f8f9fa', knurl: 'e2e4e8', tip: 'b0aca2', seam: 'c4c7cc', fork: 'e6e8ec', slots: '9b9ea4', more: FROST.flatMap(both).map((l) => onBand(l, 0.007, '8fe2ee')) });
const aquaSet = () => {
  const swell = (z, k, h) => range(15, (i) => [14 + i * 4.4, z + h * sin(i * 0.9 + k)]);
  return ls10({ c: '2b4da6', hi: '3f63bc', pad: '1fb4cc', inner: '148a9f', under: '1da8c0', wire: 'dfe6f2', disc: '3156b0', knurl: '2a4a9c', tip: '1fb4cc', band: '3a8fe0', seam: '244488', fork: '3f63bc', slots: '16285a', more: [[-0.13, 0, 0.016, '9be0f2'], [-0.075, 1.4, 0.02, 'eaf8fc'], [-0.02, 2.4, 0.018, '2b4da6'], [0.035, 3.4, 0.022, '9be0f2'], [0.09, 0.8, 0.018, 'eaf8fc'], [0.14, 2, 0.01, '2b4da6']].flatMap(([z, k, h, c]) => both(swell(z, k, h)).map((l) => onBand(l, 0.012, c))) });
};
const sunrise = () => ls10({ c: '6f94e0', hi: '5f84d4', pad: '7f9ae4', inner: '4f9ab8', under: '4f9ab8', wire: '3fc4b0', tag: 'e0a02a', disc: '7a9ce6', knurl: '6a8edc', tip: 'e0a02a', band: '7a9ade', seam: '5a7cc8', fork: '86a6ec', slots: '3a5698', leaves: ['e8862e', 'e0506a'], wired: false });
const sunset = () => ls10({ c: '33353a', hi: '4a4d55', pad: '2b2c31', inner: 'a8408e', under: 'a8408e', wire: '3fc4b0', tag: '6a2f5c', disc: '383a40', knurl: '43464d', tip: '8a2f70', band: '2b2c31', seam: '4a4d55', fork: '3f4249', slots: '17181b', leaves: ['e08a3a', '6a2470'], wired: false });

/* ---------- Arkagis Revolution. ---------- */
/** Our own scene: a yellow craft low over steel towers, two round guns above it, red haze. */
function arkagis() {
  const red = 'c4231f', deep = '7a1416', x0 = -0.44, win = [[x0, 0.02], [BW / 2 - 0.02, 0.02], [BW / 2 - 0.02, BH - 0.02], [x0, BH - 0.02]], yellow = 'e8b21c', dark = '24262c', steel = '8a94a4';
  const beam = (a, b, w, c, z) => { const [u, v] = [b[0] - a[0], b[1] - a[1]], d = Math.hypot(u, v), n = [(-v / d) * w, (u / d) * w]; return sheet(clipped([[a[0] + n[0], a[1] + n[1]], [a[0] - n[0], a[1] - n[1]], [b[0] - n[0] * 0.4, b[1] - n[1] * 0.4], [b[0] + n[0] * 0.4, b[1] + n[1] * 0.4]].reverse(), win), 0.012, c, z, { f: 'glow' }); };
  const craft = pose([
    rise([[-0.34, 0.17, 0.05, -0.02], [-0.2, 0.2, 0.075, -0.02], [0.08, 0.15, 0.085, -0.02], [0.26, 0.09, 0.06, -0.01], [0.38, 0.035, 0.03, 0]], yellow, { f: 'satin' }), rise([[-0.08, 0.05, 0.11, 0], [0.06, 0.06, 0.125, 0], [0.18, 0.03, 0.09, 0]], '1d3a5c', { f: 'gloss' }),
    ...[-1, 1].flatMap((s) => [cut(s > 0 ? [[0.12, -0.3], [0.33, -0.34], [0.35, -0.08], [0.16, 0.14]] : [[-0.12, -0.3], [-0.16, 0.14], [-0.35, -0.08], [-0.33, -0.34]], 0.05, 'c98f12', [0, 0, 0.02], { e: 0.012, f: 'satin' }), box([0.05, 0.36, 0.06, 0.015], dark, [s * 0.34, -0.12, 0.03], { f: 'satin' }), cyl([0.055, 0.065, 0.1, 0.01], dark, [s * 0.1, -0.38, 0.03], { f: 'satin' }), cyl([0.045, 0.02, 0.09, 0.01], 'ff8a2a', [s * 0.1, -0.46, 0.03], { f: 'glow' }), box([0.02, 0.3, 0.02, 0.005], dark, [s * 0.09, -0.12, 0.085])]),
  ], [-14, 14, -42]);
  const gun = (x, y, k) => pose([cyl([0.09 * k, 0.09 * k, 0.05, 0.012], 'b8742a', [0, 0, 0], { r: FACE, f: 'metal' }), ring([0.1 * k, 0.018 * k], steel, [0, 0, 0.01], { f: 'metal' }), cyl([0.045 * k, 0.05 * k, 0.05, 0.01], '3a6ab0', [0, 0, 0.03], { r: FACE, f: 'gloss' }), ...[-1, 1].map((s) => cut([[0.08, -0.03], [0.24, 0.05], [0.2, 0.09], [0.06, 0.05]].map(([a, b]) => [a * k * s, b * k]).slice()[s > 0 ? 'slice' : 'reverse'](), 0.03, 'a0622a', [0, 0, 0], { e: 0.006, f: 'satin' })), box([0.03 * k, 0.16 * k, 0.03, 0.006], steel, [-0.05 * k, -0.12 * k, 0.02], { r: [0, 0, -28], f: 'metal' })], [0, 0, -12], [x, y, 0.09]);
  const tower = (x, y, r, h) => pose([cyl([r, r, h, 0.012], steel, [0, 0, 0], { f: 'metal' }), ...[-0.3, 0, 0.3].map((t) => cyl([r * 1.06, r * 1.06, 0.03, 0.008], '5b6472', [0, t * h, 0], { f: 'metal' })), cyl([r * 0.7, r * 0.7, 0.02, 0.006], '9fd8f0', [0, h / 2, 0], { f: 'glow' })], [18, 0, -34], [x, y, 0.1]);
  // The cartridge of the second console: wide, low, its shoulders rounded, a step at each side of the foot.
  const cart = pose([
    cut(rounded([[-0.5, 0, 0.02], [0.5, 0, 0.02], [0.52, 0.16, 0.02], [0.56, 0.18, 0.02], [0.6, 0.76, 0.14], [-0.6, 0.76, 0.14], [-0.56, 0.18, 0.02], [-0.52, 0.16, 0.02]]), 0.19, '222328', [0, 0, 0], { e: 0.035, f: 'satin' }),
    box([0.98, 0.5, 0.014, 0.02], '15161a', [0, 0.43, 0.092], { f: 'satin' }), box([0.95, 0.47, 0.014, 0.016], red, [0, 0.43, 0.098], { f: 'satin' }), box([0.09, 0.47, 0.016, 0.004], 'f0f1f4', [-0.43, 0.43, 0.1], { f: 'satin' }), cut([[-0.2, -0.1], [0.02, -0.13], [0.2, 0.02], [0.06, 0.05], [-0.1, 0.02]], 0.012, yellow, [0, 0.4, 0.107], { e: 0.003, f: 'satin' }), cyl([0.045, 0.045, 0.012, 0.004], 'b8742a', [0.28, 0.57, 0.106], { r: FACE, f: 'metal' }), box([0.36, 0.01, 0.01, 0.002], 'ffe9a0', [0.12, 0.5, 0.108], { r: [0, 0, 28], f: 'glow' }),
    ...range(5, (i) => box([0.3, 0.012, 0.02, 0.004], '34363c', [0, 0.24 + i * 0.05, -0.092])), box([0.8, 0.016, 0.06, 0.004], 'd9b257', [0, -0.002, 0], { f: 'metal' }),
  ], [0, -14, 0], [1.42, 0, 0.12]);
  return {
    parts: [
      ...carton('1d1e22', '43464d'), flat(win, red, 0.003, 'matte'), sheet(clipped([[x0, 1.0], [0.0, 1.12], [0.63, 0.98], [0.63, 0.02], [x0, 0.02]].reverse(), win), 0.01, 'a81c1c', 0.008), sheet(clipped([[x0, 0.6], [0.1, 0.7], [0.63, 0.52], [0.63, 0.02], [x0, 0.02]].reverse(), win), 0.012, deep, 0.014),
      // The strip down the left, plain white on red; the tab it hangs by.
      box([0.19, BH - 0.04, 0.012, 0.004], 'e02a26', [-0.54, BH / 2, 0.004], { f: 'satin' }), box([0.1, 1.2, 0.012, 0.004], 'f4f5f7', [-0.54, 0.98, 0.01], { f: 'satin' }), ...range(9, (i) => box([0.1, 0.022, 0.014, 0.003], 'e02a26', [-0.54, 0.47 + i * 0.13, 0.012])), ring([0.05, 0.014], 'd9dce2', [-0.54, 0.18, 0.014], { f: 'metal' }),
      cut(oblong(0.62, 0.2, 0.05, [0, BH + 0.07]), 0.03, '3a3d44', [0, 0, -BD / 2], { h: [oblong(0.3, 0.06, 0.028, [0, BH + 0.09])], e: 0.006, f: 'satin' }),
      ...[1.18, 1.3, 1.42].map((y, i) => box([0.42 - i * 0.08, 0.03, 0.014, 0.004], ['e8d23a', 'b8c43a', 'e8d23a'][i], [0.1, y + 0.2, 0.012], { f: 'satin' })),
      beam([0.42, 1.2], [-0.42, 0.34], 0.014, 'fff0b8', 0.05), beam([0.42, 1.2], [0.2, 0.3], 0.01, 'ffd27a', 0.046), beam([-0.12, 1.18], [0.5, 0.42], 0.009, 'ffd27a', 0.048), ...burst([-0.24, 1.3], 0.03, 0.11, 'ff9a2a', 9),
      ...gun(0.4, 1.22, 0.95), ...gun(-0.14, 1.2, 0.62), ...tower(0.4, 0.33, 0.1, 0.36), ...tower(0.16, 0.18, 0.07, 0.22), ...place(craft, [0.03, 0.56, 0.15], 0.82), ...cart,
    ],
    view: [-0.3, 0.16],
  };
}

const P = (id) => `g-powera-${id}`;
const quiet = { '3a3d44': '34363b', '4a4e56': '43464d', '3f4248': '2f3136', '565a62': '8fe0a6', '16171a': '2b2d32' };
const lilac = { '3a3d44': '3fae98', '4a4e56': '57c4ae', '3f4248': 'ddd6ea', '565a62': 'f0604e', '16171a': 'c9c0dc' };
const MODELS = {
  [P('xbgp0169-01')]: wiredPad(ARC, bolt), [P('xbgp0519-01')]: wiredPad(ICE, cracks), [P('xbgp0180-01')]: wiredPad(PLUM, blossom), [P('xbgp0567-01')]: wiredPad(PALM, palms), [P('xbgp0472-02')]: wiredPad(SPARK, glitter),
  [P('xbgp0589-01')]: keyed(SLATE, () => [], quiet), [P('xbgp0566-01')]: hills(keyed(SAND, shore, lilac), SAND.shell, ['f2c6ba', '7fd4c6']), [P('1509988-04')]: night(),
  [P('xbhs0539-01')]: iceSet(), [P('xbhs0541-01')]: aquaSet(), [P('cphs0638-01')]: sunrise(), [P('cphs0637-01')]: sunset(),
  'g-stoneagegamer-sag00arkgen': arkagis(),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
