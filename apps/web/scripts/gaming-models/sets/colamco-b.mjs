/** Colamco, second part: Microsoft, Logitech, MSI and SteelSeries. By eye from the shop's photos; no picture is used, no lettering, no logos. */
import { blob, box, cut, cyl, hull, place, ring, tube } from '../kit.mjs';
import { under } from './central-a.mjs';
import colamco from './colamco-a.mjs';
import { cross, disc, even, four, lean, oblong, stick, xboxPad } from './indie-a.mjs';
import microAudio, { apexTkl, board, fullKeys, U, wire } from './mc-audio-keys.mjs';
import { cord, flank, form, lay, over, port, press, roll, seam, skates, strip, VIEW, wheel } from './mc-mice-pads.mjs';
import { novaWhite, recolour } from './steel-stoneage.mjs';

const { cos, sin, PI } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/* ---------- Pads. ---------- */
/** Force GC300: black, a wedge from the bumpers down to the middle, six-sided small keys, a round well for the cross, a green lamp. */
function force() {
  const z = 0.17, c = '2b2c31', dark = '1b1c20', line = '08080a';
  const half = [[0, 0.93], [0.22, 0.95], [0.42, 0.99], [0.58, 0.95], [0.69, 0.8], [0.755, 0.52], [0.785, 0.24], [0.765, 0.05], [0.67, 0], [0.57, 0.05], [0.46, 0.21], [0.33, 0.3], [0, 0.305]];
  const hex = (x, y, w, h) => [cut([[-w, 0], [-w * 0.6, h], [w * 0.6, h], [w, 0], [w * 0.6, -h], [-w * 0.6, -h]], 0.03, dark, [x, y, z + 0.008], { e: 0.006, f: 'gloss' }), box([w * 0.7, 0.008, 0.006, 0.002], 'a9adb5', [x, y, z + 0.026])];
  return {
    parts: [
      cut(even(half), 0.3, c, [0, 0, 0.02], { o: 1, e: 0.07, f: 'satin' }), cut(even(half.map(([x, y]) => [x * 0.985, 0.48 + (y - 0.48) * 0.98])), 0.26, dark, [0, 0, -0.05], { o: 1, e: 0.07, f: 'satin' }), blob([0.125, 0.34, 0.17, 2.3, 1.3, 1.2], c, [0.645, 0.34, -0.08], { r: [0, 0, 10], m: 1, f: 'satin' }),
      // The wedge, glossier than the rest, and the shield at its top.
      cut([[-0.24, 0.915], [0.24, 0.915], [0, 0.63]], 0.016, dark, [0, 0, z + 0.003], { e: 0.005, f: 'gloss' }), cut([[-0.05, 0.87], [0, 0.885], [0.05, 0.87], [0.045, 0.79], [0, 0.75], [-0.045, 0.79]], 0.026, '8b8f98', [0, 0, z + 0.008], { e: 0.006, f: 'metal' }), cut([[-0.034, 0.86], [0, 0.87], [0.034, 0.86], [0.03, 0.797], [0, 0.768], [-0.03, 0.797]], 0.028, '17181b', [0, 0, z + 0.01], { e: 0.004, f: 'gloss' }),
      tube([[0.24, 0.9, z + 0.002], [0.05, 0.68, z + 0.002]], [0.005, 0.005], line, { m: 1 }), tube([[0.05, 0.555, z + 0.001], [0.24, 0.36, z + 0.001]], [0.005, 0.005], line, { m: 1 }), tube([[0.36, 0.47, z + 0.001], [0.55, 0.52, z + 0.001], [0.7, 0.525, z - 0.03]], [0.005, 0.005], line, { m: 1 }),
      ...stick(-0.44, 0.71, z, { r: 0.112, tall: 0.1, c: '26272c', j: 0 }), ...stick(0.195, 0.455, z, { r: 0.112, tall: 0.1, c: '26272c', j: 1 }),
      ring([0.128, 0.012], '34363c', [-0.21, 0.45, z + 0.004], { f: 'satin' }), disc(-0.21, 0.45, z + 0.002, 0.122, 0.012, '0e0f11', { f: 'matte' }), ...cross(-0.21, 0.45, z + 0.03, 0.2, 0.068, 0.045, '2b2d32', { f: 'gloss' }),
      ...four(0.45, 0.715, z + 0.018, 0.054, 0.106, '101114', 0.05), ...four(0.45, 0.715, z + 0.045, 0.026, 0.106, ['e8c81e', 'dc2f36', '3fae48', '2f86d8'], 0.008, { f: 'satin' }),
      ...hex(-0.165, 0.79, 0.056, 0.03), ...hex(0.165, 0.79, 0.056, 0.03), ...hex(0, 0.69, 0.05, 0.028), box([0.045, 0.02, 0.012, 0.006], '3fe06a', [0, 0.335, z + 0.004], { f: 'glow' }),
      // Bumpers and triggers, the socket between them; two paddles, a plate and the screws behind.
      tube([[0.16, 0.955, -0.02], [0.4, 0.995, -0.03], [0.55, 0.96, -0.045], [0.66, 0.84, -0.06]], [0.05, 0.036], '1f2024', { m: 1, f: 'gloss' }), box([0.23, 0.22, 0.18, 0.07], '1f2024', [0.44, 0.9, -0.2], { r: [18, 0, -10], m: 1, f: 'satin' }), box([0.1, 0.03, 0.045, 0.014], '6d717a', [0, 0.945, 0], { f: 'metal' }),
      cut(oblong(0.5, 0.4, 0.05), 0.02, '232428', [0, 0.62, -0.184], { e: 0.007 }), box([0.1, 0.19, 0.05, 0.02], '3a3c43', [0.36, 0.4, -0.2], { r: [0, 0, 16], m: 1, f: 'satin' }), box([0.08, 0.03, 0.02, 0.008], '4a4d55', [0, 0.36, -0.185]),
    ],
    joints: [lean(-0.44, 0.71, z), lean(0.195, 0.455, z, 'Tilt the right stick')], view: [-0.4, 0.2],
  };
}

/* ---------- Flight. 1 = 100 mm. ---------- */
/** Three throttles on an arched box, clamped to a desk's edge: black, blue and red knobs, three rockers below. */
function quadrant() {
  const c = '26272c', dark = '15161a', C = [0.3, -0.36], R = 1.2;
  const arc = (r, a) => [C[1] + r * cos((a * PI) / 180), C[0] + r * sin((a * PI) / 180)];
  // From the side, [forwards, up]; cut along x.
  const side = (r, inset) => [[-0.72 + inset, 0], [0.82 - inset, 0], [0.86 - inset, 0.42], ...range(17, (i) => arc(r, 8 + i * 6.2)), [-0.72 + inset, C[0] + r * 0.93]];
  const prof = (pts, w, k, x) => cut(pts.map(([z, y]) => [-z, y]), w, k, [x, 0.36, 0], { r: [0, 90, 0], e: 0.025, f: 'satin' });
  const lever = (x, a, knob, j) => {
    const [z, y] = arc(R + 0.2, a), [kz, ky] = arc(R + 0.44, a), tilt = 90 - a, on = (q) => (j === undefined ? q : { ...q, j });
    return [on(box([0.05, 0.5, 0.13, 0.014], '1f2024', [x, y + 0.36, z], { r: [tilt, 0, 0], f: 'satin' })), ...knob([x, ky + 0.36, kz], tilt).map(on)];
  };
  const round = (at, t) => [cyl([0.14, 0.14, 0.2, 0.03], '1b1c20', at, { r: [t, 0, 90], f: 'satin' }), cyl([0.1, 0.1, 0.21, 0.01], '34363c', at, { r: [t, 0, 90], f: 'gloss' })];
  const block = (at, t) => [box([0.22, 0.2, 0.24, 0.02], '1f74d8', at, { r: [t, 0, 0], f: 'satin' }), box([0.23, 0.07, 0.25, 0.012], '1558ac', at, { r: [t, 0, 0], f: 'satin' })];
  const gear = (at, t) => [cyl([0.13, 0.13, 0.2, 0.02], 'e8322c', at, { r: [t, 0, 90], f: 'satin' }), ...range(3, (i) => box([0.2, 0.3, 0.09, 0.014], 'e8322c', at, { r: [t + i * 60, 0, 0], f: 'satin' }))];
  const slots = [-0.3, 0, 0.3];
  return {
    parts: [
      prof(side(R, 0.02), 1.02, c, 0), ...[-1, 1].map((s) => prof(side(R - 0.05, 0.06), 0.05, '303238', s * 0.52)), ...[-1, 1].map((s) => cyl([0.42, 0.42, 0.012, 0.004], '34363c', [s * 0.548, 0.36 + C[0] + 0.12, C[1] + 0.22], { r: [0, 0, 90], f: 'satin' })),
      // A slot under each lever, ticks beside it, red ones near the end.
      ...slots.map((x) => tube(range(13, (i) => { const [z, y] = arc(R + 0.003, 20 + i * 6.6); return [x, y + 0.36, z]; }), [0.018, 0.018], '060607', { f: 'matte' })),
      ...slots.flatMap((x) => [22, 34, 46, 58, 70, 82, 94].map((a, i) => { const [z, y] = arc(R + 0.004, a); return box([0.06, 0.008, 0.012, 0.002], i ? 'a9adb5' : 'e8322c', [x + 0.09, y + 0.36, z], { r: [90 - a, 0, 0], f: 'satin' }); })),
      ...lever(-0.3, 78, round), ...lever(0, 78, block, 0), ...lever(0.3, 78, gear),
      // Three rockers low on the front.
      ...slots.flatMap((x) => [box([0.19, 0.32, 0.03, 0.012], dark, [x, 0.6, 0.845], { r: [-5, 0, 0], f: 'gloss' }), box([0.1, 0.21, 0.05, 0.02], '3a3c43', [x, 0.6, 0.855], { r: [3, 0, 0], f: 'satin' }), box([0.05, 0.01, 0.01, 0.002], 'dfe2e7', [x, 0.665, 0.882])]),
      // The clamp behind: a plate that lies on the desk, a jaw below, a screw with a star knob.
      box([0.9, 0.09, 0.8, 0.02], c, [0, 1.62, -1.04], { f: 'satin' }), box([0.7, 0.02, 0.5, 0.01], dark, [0, 1.668, -1.1], { f: 'rubber' }), box([0.8, 1.2, 0.1, 0.02], c, [0, 1.04, -0.74], { f: 'satin' }), box([0.56, 0.14, 0.66, 0.03], c, [0, 0.72, -1.02], { f: 'satin' }),
      cyl([0.05, 0.05, 0.86, 0.008], '8b8f98', [0, 0.66, -1.12], { f: 'metal' }), cyl([0.17, 0.19, 0.06, 0.015], dark, [0, 1.1, -1.12], { f: 'rubber' }), cyl([0.09, 0.09, 0.13, 0.02], dark, [0, 0.2, -1.12], { f: 'satin' }), ...range(3, (i) => box([0.4, 0.1, 0.1, 0.035], dark, [0, 0.2, -1.12], { r: [0, i * 60, 0], f: 'satin' })),
    ],
    joints: [{ label: 'Push the throttle', at: [0, 0.36 + C[0], C[1]], axis: [1, 0, 0], by: 46 }], view: [-0.62, 0.3],
  };
}

/* ---------- Keyboards. ---------- */
/** G413 SE: a thin brushed top with small round corners, tall keys that taper, white light between them, no wheel. */
const g413 = (keys, lamps) => board({
  keys, body: '1f2024', low: 0.13, slope: 0.085, back: 0.1, front: 0.09, left: 0.1, right: 0.1, e: 0.03, cap: { c: '26272c', side: 0.05, h: 0.15, up: 0.045, r: 0.03, f: 'satin' },
  glow: [{ x: [0, 15], z: [0, 6.3], hues: ['454952'] }, { x: [15.25, 18.25], z: [1.3, 3.3], hues: ['454952'] }, { x: [15.25, 18.25], z: [5.3, 6.3], hues: ['454952'] }, ...(lamps ? [{ x: [18.5, 22.5], z: [1.3, 6.3], hues: ['454952'] }] : [])],
  add: (on, { mid, W, tilt, a, b }) => [
    // The brushed plate, and fine lines along it at the back.
    box([W - 0.03, 0.012, b - a - 0.03, 0.005], '34363b', [mid, on((a + b) / 2) + 0.002, (a + b) / 2], { r: [tilt, 0, 0], f: 'metal' }), ...range(3, (i) => box([0.028, 0.01, 0.028, 0.004], i ? '565a63' : 'f2f5fa', [((lamps ? 19 : 15.7) + i * 0.6) * U, on(0.42 * U) + 0.01, 0.42 * U], { f: 'glow' })),
    wire(mid + W * 0.31, 0.13, a - 0.03),
  ],
});
const tklKeys = fullKeys(0.3).filter(([x, z]) => x < 18.4 && !(x > 15.1 && z < 1));
const fullOnes = fullKeys(0.3);

/* ---------- Mice. ---------- */
/** Clutch GM08: a pointed nose, hard edges, red light in the wheel's slot and along the foot. */
function clutch() {
  const c = '26272b', line = '060607', red = 'f0302c';
  const B = form({ L: 1.2, w: [[-1, 0.27], [-0.45, 0.325], [0.1, 0.275], [0.62, 0.315], [1, 0.16]], t: [[-1, 0.21], [-0.35, 0.39], [0, 0.375], [0.55, 0.275], [1, 0.17]], n: [[-1, 2.4], [0, 3.2], [1, 4]], tail: 2.2, nose: 9, end: [0.13, 0.1] });
  return {
    parts: [
      hull(B, c, { f: 'satin' }), under(B, '1b1c20'), ...[-1, 1].map((s) => flank(B, s, { z: [-0.46, 0.44], y: [0.09, 0.085], h: 0.012, out: 0.005, e: 12 }, red, { f: 'glow' })),
      strip(B, { z: [0.05, 0.57], w: 0.062, up: 0.004, e: 12 }, '141518', { f: 'gloss' }), ...[-1, 1].map((s) => strip(B, { x: s * 0.043, z: [0.16, 0.46], w: 0.006, up: 0.008, e: 8 }, red, { f: 'glow' })), wheel(0.228, 0.3, 0.114, 0.058, '303238', { j: 0 }), strip(B, { z: [0.075, 0.145], w: 0.026, up: 0.018 }, '3f4147', { f: 'gloss' }),
      seam(B, [[-0.27, 0.13], [-0.16, 0.05], [0, -0.06], [0.16, 0.05], [0.27, 0.13]], line, 0.008), ...[-1, 1].map((s) => seam(B, [[s * 0.066, 0.02], [s * 0.066, 0.56]], line, 0.006)),
      // A shield where the maker's mark glows.
      lay(B, [[-0.055, -0.27], [0, -0.255], [0.055, -0.27], [0.05, -0.37], [0, -0.42], [-0.05, -0.37]], red, { out: 0.003, f: 'glow' }),
      // Ribbed rubber on both flanks; two thumb keys.
      ...[-1, 1].flatMap((s) => range(4, (i) => flank(B, s, { z: [-0.3 + i * 0.03, 0.12 + i * 0.03], y: [0.11 + i * 0.026, 0.1 + i * 0.026], h: 0.008, out: 0.007 }, '3a3c42', { f: 'rubber' }))),
      flank(B, 1, { z: [0.05, 0.22], y: [0.238, 0.21], h: 0.02, out: 0.016 }, '3f4147', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.17, 0.035], y: [0.236, 0.24], h: 0.02, out: 0.016 }, '3f4147', { f: 'satin', j: 2 }),
      ...cord('1b1c1f', '2b2d32', { y: 0.11, z: 0.585 }), ...skates('4a4d55'),
    ],
    joints: [roll(0.228, 0.3), press(1), press(1)], view: VIEW,
  };
}
/** Versa 300, and the plain wired one that comes with the Forge GK100: a smooth egg, its buttons parted by a shallow V. */
function versa({ cable, shield = 'e0302c' } = {}) {
  const c = '2b2c30', line = '060607', w = cable ? 0.94 : 1;
  const B = form({ L: 1.24, w: [[-1, 0.29], [-0.4, 0.325], [0.2, 0.298], [0.7, 0.304], [1, 0.27]].map(([u, v]) => [u, v * w]), t: [[-1, 0.21], [-0.35, 0.395], [0, 0.385], [0.55, 0.285], [1, 0.18]], n: [[-1, 2.3], [0, 2.8], [1, 3.4]], tail: 2.2, nose: 4.4, end: [0.13, 0.12] });
  return {
    parts: [
      hull(B, c, { f: 'satin' }), under(B, '1b1c20'),
      strip(B, { z: [0.05, 0.585], w: 0.058, up: 0.003, e: 14 }, '222327', { f: 'satin' }), strip(B, { z: [0.21, 0.46], w: 0.04, up: 0.006, e: 6 }, '0b0b0d', { f: 'matte' }), wheel(0.23, 0.335, 0.114, 0.06, '34363b', { j: 0 }), strip(B, { z: [0.1, 0.18], w: 0.026, up: 0.018 }, '43464d', { f: 'gloss' }),
      over(B, 1, [[0, 0.015], [0.12, 0.075], [0.26, 0.1]], [[0.255, 0.115], [0.2, 0.16]], line, 0.007, { m: 1 }), ...[-1, 1].map((s) => seam(B, [[s * 0.06, 0.06], [s * 0.06, 0.58]], line, 0.006)),
      lay(B, [[-0.055, -0.3], [0, -0.285], [0.055, -0.3], [0.05, -0.4], [0, -0.45], [-0.05, -0.4]], shield, { out: 0.003, f: 'satin' }),
      ...(cable ? [] : [-1, 1].flatMap((s) => range(4, (i) => flank(B, s, { z: [-0.26 + i * 0.02, 0.2 - i * 0.01], y: [0.095 + i * 0.027, 0.09 + i * 0.025], h: 0.008, out: 0.006 }, '3a3c42', { f: 'rubber' })))),
      flank(B, 1, { z: [0.045, 0.235], y: [0.238, 0.208], h: 0.02, out: 0.015 }, '43464d', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.18, 0.03], y: [0.236, 0.24], h: 0.02, out: 0.015 }, '43464d', { f: 'satin', j: 2 }),
      ...(cable ? cord('1b1c1f', '2b2d32', { y: 0.11, z: 0.6 }) : port(0.614, 0.1)), ...skates('dfe1e6'),
    ],
    joints: [roll(0.23, 0.335), press(1), press(1)], view: VIEW,
  };
}
/** The Forge GK100 keyboard with its mouse to the right of it, both on their cables. */
function forgeSet() {
  const k = colamco['g-colamco-forgegk100'], m = versa({ cable: true });
  // The mouse's nose points away from the player, like the keyboard's back.
  const flip = (q) => {
    const { m: both, j: _j, ...o } = q, at = q.at ?? [0, 0, 0], turned = { ...o, at: [-at[0], at[1], -at[2]] };
    if (q.s === 'tube') turned.p = q.p.map(([x, y, z]) => [-x, y, -z]);
    else if (q.s === 'hull') turned.p = q.p.map(([z, a, f, t, n, x = 0]) => [-z, a, f, t, n, -x]).reverse();
    else turned.r = q.r?.[1] === 90 ? q.r : [-(q.r?.[0] ?? 0), q.r?.[1] ?? 0, -(q.r?.[2] ?? 0)];
    return both ? [turned, { ...turned, at: [at[0], at[1], -at[2]], p: turned.p?.[0]?.length === 3 && q.s === 'tube' ? q.p.map(([x, y, z]) => [x, y, -z]) : turned.p }] : [turned];
  };
  return { parts: [...place(k.parts, [-1.8, 0, 0]), ...place(m.parts.flatMap(flip), [2.8, 0, 0.7])], view: [-0.35, 0.82] };
}

/* ---------- Headsets. ---------- */
/** Arctis Nova 1 in black, its strap grey. */
function novaBlack() {
  const N = microAudio['g-microcenter-651281'], strap = novaWhite().parts[8].p;
  return { ...N, parts: [...N.parts, tube([...strap.slice(4, strap.length / 2 - 4)].map(([x, y]) => [x, y, 0.13]), [0.007, 0.007], '6d717a', { f: 'matte' }), tube([...strap.slice(4, strap.length / 2 - 4)].map(([x, y]) => [x, y, -0.13]), [0.007, 0.007], '6d717a', { f: 'matte' }), box([0.034, 0.1, 0.03, 0.012], '4a4d55', [0.6, 0.62, -0.385], { r: [22, 0, 0], f: 'satin' })] };
}

const id = (k) => `g-colamco-${k}`;
export default {
  [id('ep2-29919')]: xboxPad({ c: 'eff1f4', dpad: '2b2d32', dish: '101114', bumper: 'dfe2e7', back: 'e6e8ec', key: 'd9dce2' }),
  [id('forcegc300w')]: force(), [id('945-000032')]: quadrant(),
  [id('920-010433')]: g413(fullOnes, true), [id('920-010442')]: g413(tklKeys, false),
  [id('clutchgm08')]: clutch(), [id('versa300w')]: versa(), [id('forgegk100c')]: forgeSet(),
  [id('64831')]: apexTkl(), [id('61606')]: novaBlack(), [id('61612')]: { ...novaWhite(), parts: recolour(novaWhite().parts, {}) },
};
