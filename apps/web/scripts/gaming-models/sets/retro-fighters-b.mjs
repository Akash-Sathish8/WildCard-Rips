/** Retro Fighters, second batch: JAB and Duelist; two more reuse earlier shapes. All measured on the maker's photos; no picture is used, no lettering. */
import { box, cut, ring, rounded, tube } from '../kit.mjs';
import { retro85 } from './estarland-gear.mjs';
import { circle, cross, dense, disc, even, flat, F, gem, handle, height, hill, inset, lead, leans, lighter, oblong, pose, range, screw, seam, shells, stick, trigger, USB, wing } from './retro-fighters.mjs';
import { brawlerPro, WHITE } from './retro-pro.mjs';

const R = (id) => `g-retrofighters-${id}`;
const { PI } = Math;
const K = 0.0027, z = F, dark = '15161a';
const from = (cx, foot) => (x, y) => [+((x - cx) * K).toFixed(4), +((foot - y) * K).toFixed(4)];
/** A long button lying across, in its ring. */
const bar = ([x, y], w, h, c, up, d = 0.04) => cut(oblong(w, h, h / 2.02), d, c, [x, y, up + d / 2 - 0.006], { e: 0.012, f: 'gloss' });

/** JAB: a grey pad for the first Nintendo with two red keys on a slant, a white field for select and start, two sticks low, red shoulders. */
function jab() {
  const P = from(347, 570), c = 'c3c1c6', back = 'a9a7ad', line = '77757c', hi = 'dddbe0', red = 'd32a34', deep = '7d1219', white = 'f4f4f6', black = '26282d', z1 = z + 0.012;
  const o = even([[347, 178], [430, 178], [465, 175], [500, 177], [532, 187], [555, 205], [580, 245], [603, 303], [619, 362], [630, 420], [634, 470], [631, 512], [621, 543], [602, 562], [576, 570], [553, 565], [537, 550], [527, 525], [515, 490], [502, 464], [484, 447], [458, 445], [410, 449], [347, 450]].map(([x, y]) => P(x, y)));
  const l = dense(o), grip = handle(o, P(0, 215)[1], { D: 0.34 }), high = height(o), D = P(177, 266), L = P(249, 370), S = P(447, 368);
  const thumb = (at, j) => [hill(at, 0.148, 0.108, c, 0.062), ring([0.103, 0.008], red, [...at, z + 0.052], { f: 'gloss' }), disc(at, z + 0.028, 0.1, 0.012, dark, { f: 'matte' }), ...stick(at, z + 0.03, 0.094, { post: black, c: '3a3c43', dish: '2b2d32', rim: '777a83' }, j, 0.1)];
  const red2 = (at) => [disc(at, z + 0.006, 0.064, 0.018, white), ...gem(at, 0.05, red, deep, { z: z1, h: 0.05 })];
  return {
    parts: [
      ...shells(o, { c, back, grip }), flat(l, 0.1, c, z - 0.0022), cut(inset(l, -0.003), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'matte' }),
      seam(P, high, [[604, 306], [566, 346], [522, 396], [482, 448]], line, 0.0045), seam(P, high, [[600, 303], [562, 342], [518, 392], [478, 444]], hi, 0.003),
      // The cross on its round white-edged field.
      disc(D, z + 0.002, 0.158, 0.014, hi), ring([0.156, 0.005], white, [...D, z + 0.009]), cut(rounded([[-0.052, -0.146, 0.02], [0.052, -0.146, 0.02], [0.052, -0.052], [0.146, -0.052, 0.02], [0.146, 0.052, 0.02], [0.052, 0.052], [0.052, 0.146, 0.02], [-0.052, 0.146, 0.02], [-0.052, 0.052], [-0.146, 0.052, 0.02], [-0.146, -0.052, 0.02], [-0.052, -0.052]]), 0.014, white, [...D, z1], { e: 0.004, f: 'satin' }), ...cross(D, z1 + 0.004, 0.262, 0.092, { well: dark, c: black, mid: '5b5e67' }),
      // Turbo and clear above; select and start in one field.
      ...[[272, 222, red, deep], [421, 222, black, dark]].flatMap(([x, y, k, d]) => [disc(P(x, y), z + 0.004, 0.047, 0.016, white), ...gem(P(x, y), 0.036, k, d, { z: z + 0.008, h: 0.036 })]),
      cut(oblong(0.476, 0.116, 0.056), 0.02, white, [...P(347, 279), z + 0.004], { e: 0.006, f: 'gloss' }), cut(oblong(0.45, 0.09, 0.044), 0.008, 'e2e3e7', [...P(347, 279), z + 0.013], { e: 0.002, f: 'satin' }), ...[297, 398].flatMap((x) => [bar(P(x, 279), 0.13, 0.046, black, z + 0.018), box([0.074, 0.008, 0.004, 0.002], '777a83', [...P(x, 275), z + 0.0525])]),
      ...red2(P(489, 247)), ...red2(P(529, 286)), ...thumb(L, 0), ...thumb(S, 1),
      // Red shoulders; the cable out of the top.
      wing(P, [[434, 172], [444, 164], [500, 166], [534, 176], [553, 193], [560, 213], [546, 208], [526, 194], [490, 186], [434, 186]], 0.17, red, -0.05), tube([[446, 165], [500, 167], [533, 177], [551, 194]].map(([x, y]) => [...P(x, y), 0.032]), [0.007, 0.007], 'f0626a', { m: 1 }), ...trigger([0.44, P(0, 215)[1], -0.21], red, 0.25, -14, 0.8),
      ...lead(P(0, 178)[1], '2b2d32', 0.024, [[0.3, 0.42, -0.42], [0.18, 0.2, -0.3], [0.06, 0.1, -0.16]]),
      // The old console's square plug: one corner cut, seven holes.
      ...pose([cut([[-0.13, -0.09], [0.13, -0.09], [0.13, 0.04], [0.07, 0.09], [-0.13, 0.09]], 0.24, '3a3c43', [0, 0, 0], { e: 0.014, f: 'satin' }), cut([[-0.1, -0.066], [0.1, -0.066], [0.1, 0.026], [0.054, 0.066], [-0.1, 0.066]], 0.012, dark, [0, 0, 0.12], { e: 0.003, f: 'matte' }), ...range(7, (i) => disc([-0.066 + (i % 4) * 0.044, i > 3 ? 0.03 : -0.026], 0.127, 0.013, 0.008, 'd9b257', { f: 'metal' })), ...range(3, (i) => box([0.2, 0.012, 0.014, 0.004], '5b5e67', [0, 0.091, -0.04 + i * 0.035]))], [0, -24, 0], [0.04, 0.1, -0.04]),
      ...screw(grip.back(2), dark, line), ...screw([0.3, P(0, 412)[1], -0.189], dark, line),
    ],
    joints: leans([L, z + 0.03], [S, z + 0.03]), view: [-0.34, 0.17],
  };
}

/** Duelist: an indigo pad, the great green button with four round it, a yellow eight-sided stick, five small keys in a V, white shoulders. */
function duelist() {
  const P = from(350, 568), c = '3c2cb4', back = '3022a0', line = '1c1270', hi = '6a5ce0', W = 'c3c2c0', rim = '15104a', L = P(206, 277), S = P(434, 384), D = P(271, 384);
  const o = even([[350, 214], [414, 214], [424, 200], [436, 192], [470, 183], [502, 182], [530, 190], [553, 212], [573, 250], [594, 308], [612, 368], [624, 428], [631, 480], [626, 520], [611, 550], [588, 566], [562, 566], [539, 555], [522, 534], [508, 500], [494, 470], [477, 449], [448, 443], [400, 445], [350, 445]].map(([x, y]) => P(x, y)));
  const l = dense(o), grip = handle(o, P(0, 222)[1], { D: 0.34 }), high = height(o), oct = (r) => circle(r, 8, PI / 8);
  const thumb = (at, j, k, r) => [hill(at, r * 1.62, r * 1.18, c, 0.05), disc(at, z + 0.02, r * 1.16, 0.012, rim, { f: 'matte' }), cut(oct(r * 1.1), 0.022, k.gate, [...at, z + 0.034], { e: 0.006, f: 'satin' }), ...stick(at, z + 0.03, r, k, j, 0.07), cut(oct(r * 1.03), 0.018, k.c, [...at, z + 0.116], { e: 0.006, f: 'satin', j }), ...[0.76, 0.5, 0.26].map((q) => ring([r * q, 0.0045], k.rim, [...at, z + 0.126], { j }))];
  const small = (x, y, sign) => [...gem(P(x, y), 0.03, W, rim, { h: 0.03, f: 'satin' }), ...sign.map(([w, h]) => box([w, h, 0.006, 0.002], '6d6c72', [...P(x, y), z + 0.035]))];
  return {
    parts: [
      ...shells(o, { c, back, grip }), flat(l, 0.1, c, z - 0.0022), cut(inset(l, -0.003), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'matte' }),
      seam(P, high, [[594, 309], [556, 350], [516, 396], [474, 446]], hi, 0.004), seam(P, high, [[597, 313], [560, 354], [520, 400], [478, 449]], line, 0.0035),
      ...thumb(L, 0, { post: '8b8a90', c: 'b5b4b2', dish: 'c9c8c6', rim: '8b8a90', gate: 'a5a4a4' }, 0.092), ...thumb(S, 1, { post: 'b98a10', c: 'f0c01c', dish: 'f7d23a', rim: 'b98a10', gate: 'd9a814' }, 0.1),
      disc(D, z + 0.002, 0.136, 0.012, c), ring([0.135, 0.005], hi, [...D, z + 0.006]), ...cross(D, z + 0.006, 0.226, 0.074, { well: dark, c: W, mid: '7d7c82' }),
      ...gem(P(541, 276), 0.071, '35d8c8', rim, { h: 0.062 }), ...[[512, 230, 0.044, '27a9e6'], [484, 266, 0.044, W], [455, 303, 0.044, W], [499, 322, 0.052, 'd8262c']].flatMap(([x, y, r, k]) => gem(P(x, y), r, k, rim, { h: 0.05 })),
      ...small(303, 267, [[0.028, 0.007]]), ...small(402, 267, [[0.028, 0.007], [0.007, 0.028]]), ...small(324, 295, []), ...small(380, 295, []), ...small(352, 323, []), ring([0.012, 0.004], '6d6c72', [...P(324, 295), z + 0.034]), cut([[-0.014, 0], [0.014, 0], [0, 0.016]], 0.006, '6d6c72', [...P(380, 295), z + 0.035], { e: 0.002 }), box([0.014, 0.012, 0.006, 0.002], '6d6c72', [...P(380, 299), z + 0.035]),
      ...range(4, (i) => box([0.014, 0.012, 0.012, 0.004], i ? line : '7dea6e', [...P(331 + i * 12.6, 434), z - 0.004], { f: i ? 'matte' : 'glow' })), box([0.33, 0.012, 0.012, 0.004], hi, [0, P(0, 222)[1], z - 0.01], { f: 'satin' }),
      // White shoulders and triggers; the socket between.
      wing(P, [[430, 188], [440, 175], [474, 171], [510, 177], [534, 189], [552, 207], [540, 204], [516, 192], [476, 188], [440, 196]], 0.17, 'e3e2e0', -0.05), tube([[442, 176], [474, 172], [509, 178], [533, 190]].map(([x, y]) => [...P(x, y), 0.032]), [0.007, 0.007], 'ffffff', { m: 1 }), ...trigger([0.41, P(0, 216)[1], -0.21], 'd6d5d3', 0.26, -14, 0.92), box([0.12, 0.02, 0.05, 0.02], '08090b', [0, P(0, 214)[1] - 0.004, -0.03]),
      ...screw(grip.back(2), line, hi), ...screw([0.2, P(0, 402)[1], -0.189], line, hi),
      // Its cable, lying in a loop before it, a plug at each end.
      tube([[-0.14, 0.035, 0.42], [-0.3, 0.03, 0.4], [-0.36, 0.03, 0.26], [-0.2, 0.03, 0.17], [0.02, 0.03, 0.2], [0.16, 0.035, 0.24], [0.26, 0.035, 0.24]], [0.018, 0.018], '26282d', { f: 'rubber' }), ...USB([0, 90, 0], [-0.02, 0, 0.42], '26282d', '4a4c52').filter((q) => q.f !== 'glow'), box([0.14, 0.05, 0.08, 0.02], '26282d', [0.32, 0.035, 0.24]), box([0.08, 0.03, 0.058, 0.014], 'c9ccd4', [0.42, 0.035, 0.24], { f: 'metal' }),
    ],
    joints: leans([L, z + 0.03], [S, z + 0.03]), view: [-0.34, 0.17],
  };
}

const MODELS = {
  [R('jab')]: jab(), [R('duelistswpcbl')]: duelist(), [R('retro85')]: retro85(),
  [R('bra64propur')]: brawlerPro({ skin: 'a184d8', deep: '5f4596', rib: '3a2a5c', plate: '6f5a9a', lip: 'a894cc', line: '34264f', bump: '77757c', bumpHi: 'a3a1aa', cap: WHITE }),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
