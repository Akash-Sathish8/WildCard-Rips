/** Colamco, for the desk: speakers, webcams, headsets and keyboards. By eye from the shop's pages; no picture is used, no lettering, no logos. */
import { blob, box, cap, cut, cyl, FACE, ring, rounded, tube, turn } from '../kit.mjs';
import { pebbles } from './central-b.mjs';
import gear from './gear.mjs';
import { disc, oblong, pose } from './indie-a.mjs';
import desk, { board, crown, cushion, ear, fullKeys, HEAD, lead, moves, OUT, over, swing, U, wire } from './mc-audio-keys.mjs';
import razer from './razer-a.mjs';

const { cos, PI, sin } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/* ---------- Speakers. ---------- */
/** A driver let into a front at `y`: its ring, a dished cone and a dome. */
const driver = (y, z, r, { rim, cone, dome, f = 'satin' }) => [
  ring([r, r * 0.13], rim, [0, y, z], { f }), turn([[0, 0.012], [r * 0.45, 0.014], [r * 0.9, 0.034], [r * 0.93, 0]], cone, [0, y, z - 0.012], { r: FACE, f: 'satin' }), blob([r * 0.36, r * 0.36, 0.045], dome, [0, y, z + 0.008], { f: 'satin' }),
];
const link = (x, z, c) => tube([[-x, 0.14, z], [-x + 0.1, 0.03, z - 0.24], [0, 0.03, z - 0.34], [x - 0.1, 0.03, z - 0.24], [x, 0.14, z]], [0.022, 0.022], c, { f: 'rubber' });

/** Two plain boxes with round corners; a slot for the bass at the foot, a knob on the right one. */
function z150() {
  const c = '2b2d31', W = 0.84, H = 1.52, D = 0.76, z = D / 2;
  const one = (x, by, knob) => pose([
    cut(oblong(W, H, 0.15, [0, H / 2]), D, c, [0, 0, 0], { e: 0.045, f: 'satin' }),
    ...driver(H - 0.4, z + 0.004, 0.24, { rim: '202226', cone: '15161a', dome: '34363c' }),
    cut(oblong(0.6, 0.2, 0.07, [0, 0.22]), 0.02, '08090b', [0, 0, z], { e: 0.006, f: 'matte' }), cut(oblong(0.66, 0.26, 0.09, [0, 0.22]), 0.022, '3a3c42', [0, 0, z + 0.001], { h: [oblong(0.6, 0.2, 0.07, [0, 0.22])], e: 0.008, f: 'satin' }),
    ...(knob ? [...moves([cyl([0.115, 0.125, 0.12, 0.018], '1d1e22', [0, 0.54, z + 0.06], { r: FACE, f: 'satin' }), box([0.012, 0.05, 0.01, 0.003], '9a9ea8', [0, 0.6, z + 0.122])]), disc(0, 0.715, z + 0.004, 0.013, 0.01, '5ad86a', { f: 'glow' }), ...[-0.25, 0.25].map((k) => disc(k, 0.6, z + 0.003, 0.034, 0.012, '08090b'))] : []),
  ], [-3, by, 0], [x, 0.02, 0]);
  return { parts: [...one(-0.62, 10), ...one(0.62, -10, true), link(0.62, -z, '141519')], joints: [{ label: 'Turn the volume', at: [0.55, 0.56, 0.4], axis: [-0.17, 0.05, 0.98], by: 200 }], view: [-0.35, 0.12] };
}

/** Tall and lean, two cones each, propped from behind on a bent leg. */
function z207() {
  const c = '26292d', W = 0.82, H = 2.36, D = 0.5, z = D / 2;
  const one = (x, by, knob) => pose([
    ...pose([
      cut(oblong(W, H, 0.13, [0, H / 2]), D, c, [0, 0, 0], { e: 0.05, f: 'satin' }),
      ...[H - 0.48, H - 1.28].flatMap((y) => driver(y, z + 0.004, 0.27, { rim: '3a3e44', cone: '121317', dome: '2f3238' })),
      ...(knob ? [...moves([cyl([0.12, 0.13, 0.13, 0.018], '17181b', [0.02, 0.4, z + 0.065], { r: FACE, f: 'satin' }), box([0.012, 0.05, 0.01, 0.003], '9a9ea8', [0.02, 0.465, z + 0.132])]), disc(0.02, 0.6, z + 0.003, 0.012, 0.01, '5ad86a', { f: 'glow' }), disc(-0.23, 0.42, z + 0.003, 0.03, 0.012, '08090b')] : []),
    ], [-14, 0, 0], [0, 0.07, 0.12]),
    // The leg: a flat hoop from the back down to the desk.
    tube([[-0.3, 1.0, -0.36], [-0.32, 0.5, -0.56], [-0.32, 0.05, -0.76], [-0.2, 0.035, -0.8], [0.2, 0.035, -0.8], [0.32, 0.05, -0.76], [0.32, 0.5, -0.56], [0.3, 1.0, -0.36]], [0.04, 0.04], '3a3e44', { f: 'satin' }),
  ], [0, by, 0], [x, 0, 0]);
  return { parts: [...one(-0.68, 12), ...one(0.68, -12, true), link(0.68, -0.5, '141519')], joints: [{ label: 'Turn the volume', at: [0.62, 0.45, 0.28], axis: [-0.2, 0.24, 0.95], by: 200 }], view: [-0.42, 0.14] };
}

/** Square towers; a gold cone in a dished oval with bright corners, and the keys on the right one. */
function t60() {
  const c = '222327', W = 0.94, H = 1.98, D = 1.16, z = D / 2, gold = 'b49a72';
  const one = (x, by, keys) => pose([
    box([W, H, D, 0.035], c, [0, H / 2 + 0.07, 0], { f: 'satin' }), box([W - 0.12, 0.09, D - 0.14, 0.02], '121317', [0, 0.045, 0], { f: 'rubber' }),
    ...[-1, 1].map((s) => box([0.03, H - 0.05, 0.03, 0.01], '6a6d75', [s * (W / 2 - 0.012), H / 2 + 0.07, z - 0.008], { f: 'metal' })),
    ...[-1, 1].map((s) => cut([[-0.05, -0.4], [0.05, -0.4], [0.05, 0.4], [-0.05, 0.4], [0.0, 0.2], [0.0, -0.2]].map(([a, b]) => [a * s, b])[s > 0 ? 'slice' : 'toReversed'](), 0.025, 'c9ccd4', [s * 0.39, H - 0.46, z + 0.004], { e: 0.006, f: 'metal' })),
    ring([0.345, 0.03], '101114', [0, H - 0.46, z + 0.004], { f: 'gloss' }), ring([0.29, 0.034], '1b1c20', [0, H - 0.46, z + 0.006], { f: 'rubber' }),
    turn([[0, 0.006], [0.12, 0.008], [0.25, 0.034], [0.265, 0]], gold, [0, H - 0.46, z - 0.002], { r: FACE, f: 'metal' }), blob([0.115, 0.115, 0.05], 'd8c09a', [0, H - 0.46, z + 0.01], { f: 'metal' }),
    ...(keys ? [...moves([cyl([0.115, 0.125, 0.13, 0.016], '17181b', [0, 0.72, z + 0.06], { r: FACE, f: 'gloss' }), box([0.012, 0.05, 0.01, 0.003], 'c9ccd4', [0, 0.78, z + 0.127])]), ...[-0.22, 0, 0.22].flatMap((k) => [disc(k, 0.4, z + 0.006, 0.06, 0.02, '101114'), ring([0.062, 0.006], '6a6d75', [k, 0.4, z + 0.006], { f: 'metal' })]), disc(0, 0.52, z + 0.002, 0.011, 0.01, 'f2f5fa', { f: 'glow' })] : []),
  ], [0, by, 0], [x, 0, 0]);
  return { parts: [...one(-0.7, 12), ...one(0.7, -12, true), link(0.7, -z, '141519')], joints: [{ label: 'Turn the volume', at: [0.58, 0.72, 0.6], axis: [-0.21, 0, 0.98], by: 200 }], view: [-0.42, 0.16] };
}

/* ---------- Webcams. ---------- */
const eye = (x, y, z, r, rim) => [ring([r, r * 0.14], rim, [x, y, z], { f: 'satin' }), disc(x, y, z, r * 0.98, 0.02, '08090b'), disc(x, y, z + 0.012, r * 0.5, 0.012, '1c2350'), disc(x - r * 0.18, y + r * 0.2, z + 0.02, r * 0.1, 0.006, 'dfe6ff')];
/** A fat pill with a grey window; the band round it slides over the lens. Below, a leaf with a slot, folded. */
function brio100({ c, band, win, leg, cable, dots }) {
  const y = 1.16, z = 0.17;
  return {
    parts: [
      cut(oblong(1.42, 0.68, 0.335, [0, y]), 0.34, c, [0, 0, 0], { e: 0.07, f: 'satin' }), cut(oblong(1.24, 0.52, 0.255, [0, y]), 0.16, leg, [0, 0, -0.22], { e: 0.07, f: 'satin' }),
      cut(oblong(0.66, 0.31, 0.15, [-0.21, y]), 0.02, win, [0, 0, z + 0.003], { e: 0.006, f: 'satin' }), ...eye(-0.31, y, z + 0.014, 0.125, '1b1c20'),
      cut(oblong(0.03, 0.12, 0.013, [-0.5, y]), 0.012, 'f2f5fa', [0, 0, z + 0.014], { e: 0.003, f: 'glow' }), ...range(9, (i) => disc(-0.03 + (i % 3) * 0.036, y + 0.036 - Math.floor(i / 3) * 0.036, z + 0.014, 0.0095, 0.006, dots, { f: 'matte' })),
      ...moves([
        cyl([0.155, 0.16, 0.035, 0.012], band, [0.33, y, z + 0.022], { r: FACE, f: 'satin' }), box([0.15, 0.74, 0.03, 0.012], band, [0.33, y, z + 0.014], { f: 'satin' }), ...[-1, 1].map((s) => box([0.15, 0.028, 0.3, 0.01], band, [0.33, y + s * 0.355, 0.04], { f: 'satin' })),
      ]),
      cyl([0.055, 0.055, 0.5, 0.012], leg, [-0.12, y - 0.38, -0.14], { r: OUT, f: 'satin' }), box([0.54, 0.05, 0.5, 0.02], leg, [-0.12, y - 0.52, -0.33], { r: [-32, 0, 0], f: 'satin' }), cyl([0.045, 0.045, 0.6, 0.01], band, [-0.12, y - 0.66, -0.54], { r: OUT, f: 'satin' }),
      // The leaf, with its slot at the foot.
      cut(rounded([[-0.26, 0, 0.03], [0.26, 0, 0.03], [0.32, -0.62, 0.09], [-0.32, -0.62, 0.09]]), 0.06, leg, [-0.12, y - 0.64, -0.5], { r: [-26, 0, 0], h: [oblong(0.5, 0.13, 0.05, [0, -0.5])], e: 0.018, f: 'satin' }),
      ...[-0.15, 0.15].map((x) => cyl([0.024, 0.024, 0.02, 0.004], band, [-0.12 + x, y - 0.87, -0.35], { r: [64, 0, 0], f: 'metal' })),
      tube([[0.3, y - 0.05, -0.26], [0.36, y - 0.16, -0.5], [0.42, 0.5, -0.62], [0.5, 0.05, -0.5], [0.85, 0.03, -0.1]], [0.03, 0.028], cable, { f: 'rubber' }),
    ],
    joints: [{ label: 'Close the shutter', to: [-0.64, 0, 0] }], view: [-0.4, 0.14],
  };
}
/** A cone with a flat speckled face, rings round the lens, and a coin above that swings down over it. */
function brio305() {
  const c = '3b3d42', y = 1.12, z = 0.2, R = 0.62;
  return {
    parts: [
      turn([[0, 0.02], [R - 0.03, 0.02], [R, -0.01, 0.02], [R - 0.01, -0.09, 0.03], [0.36, -0.52, 0.12], [0.2, -0.66, 0.04], [0, -0.66]], c, [0, y, z], { r: FACE, f: 'matte' }),
      ...range(26, (i) => { const a = i * 2.4, r = 0.3 + 0.29 * ((i * 0.618) % 1); return disc(r * cos(a), y + r * sin(a), z + 0.02, 0.006, 0.004, '8d929c', { f: 'matte' }); }),
      disc(0, y, z + 0.02, 0.25, 0.012, '26282c', { f: 'satin' }), ...[0.24, 0.205, 0.17, 0.135].map((r) => ring([r, 0.007], '4a4d54', [0, y, z + 0.027], { f: 'satin' })), ...eye(0, y, z + 0.028, 0.085, '101114'),
      cut(oblong(0.11, 0.026, 0.012, [0.37, y]), 0.01, 'f2f5fa', [0, 0, z + 0.024], { e: 0.003, f: 'glow' }), cut(oblong(0.12, 0.03, 0.014, [0, y - 0.4]), 0.01, '0c0d0f', [0, 0, z + 0.022], { e: 0.003, f: 'matte' }),
      ...moves([cyl([0.225, 0.23, 0.035, 0.012], '34363b', [0, y + 0.42, z + 0.045], { r: FACE, f: 'matte' })]),
      box([0.46, 0.2, 0.2, 0.04], '2b2d31', [0, 0.5, -0.02], { f: 'matte' }), box([0.52, 0.06, 0.56, 0.025], c, [0, 0.39, -0.02], { f: 'matte' }), box([0.52, 0.22, 0.06, 0.025], c, [0, 0.29, 0.23], { f: 'matte' }), box([0.48, 0.42, 0.06, 0.025], c, [0, 0.24, -0.27], { r: [-8, 0, 0], f: 'matte' }), box([0.48, 0.05, 0.44, 0.02], c, [0, 0.035, -0.12], { f: 'rubber' }),
      tube([[0, y, -0.44], [0.03, y - 0.05, -0.64], [0.2, 0.5, -0.76], [0.4, 0.04, -0.6], [0.8, 0.03, -0.2]], [0.036, 0.028], '26282c', { f: 'rubber' }),
    ],
    joints: [{ label: 'Close the shutter', to: [0, -0.42, 0] }], view: [-0.45, 0.16],
  };
}
/** A long bar: dotted ends, a glassy middle between two blue lines, and a flap that folds down over the lens. */
function c920s() {
  const y = 1.05, z = 0.25, c = '26272b';
  return {
    parts: [
      cut(rounded([[-0.93, -0.25, 0.1], [-0.5, -0.29, 0.1], [0.5, -0.29, 0.1], [0.93, -0.25, 0.1], [0.93, 0.25, 0.1], [0.5, 0.29, 0.1], [-0.5, 0.29, 0.1], [-0.93, 0.25, 0.1]]), 0.5, c, [0, y, 0], { e: 0.06, f: 'satin' }),
      cut(oblong(1.16, 0.53, 0.05, [0, y]), 0.03, '101114', [0, 0, z + 0.004], { e: 0.01, f: 'gloss' }),
      ...[-1, 1].flatMap((s) => [box([0.02, 0.5, 0.02, 0.006], '2f5cf0', [s * 0.585, y, z + 0.012], { f: 'glow' }), ...range(35, (i) => disc(s * (0.65 + Math.floor(i / 7) * 0.055), y + ((i % 7) - 3) * 0.062, z + 0.001, 0.013, 0.008, '08090b', { f: 'matte' }))]),
      ...[0.2, 0.17, 0.14].map((r) => ring([r, 0.007], '34363c', [0, y, z + 0.02], { f: 'gloss' })), ...eye(0, y, z + 0.022, 0.105, '3a3d44'),
      // The bracket that holds the flap: two bowed arms down the front.
      ...[-1, 1].map((s) => tube([[s * 0.13, y + 0.33, z - 0.02], [s * 0.21, y + 0.24, z + 0.05], [s * 0.25, y, z + 0.055], [s * 0.21, y - 0.24, z + 0.05], [s * 0.13, y - 0.33, z - 0.02]], [0.03, 0.03], '34363c', { f: 'satin' })),
      ...moves([cut(rounded([[-0.13, 0, 0.02], [0.13, 0, 0.02], [0.25, 0.26, 0.12], [0.2, 0.58, 0.04], [-0.2, 0.58, 0.04], [-0.25, 0.26, 0.12]]), 0.045, '1b1c20', [0, y + 0.33, z + 0.04], { r: [14, 0, 0], e: 0.014, f: 'satin' })]),
      box([0.86, 0.13, 0.42, 0.04], '1d1e22', [0, y - 0.35, -0.02], { f: 'satin' }), box([0.86, 0.17, 0.07, 0.025], '2b2d31', [0, y - 0.45, 0.17], { f: 'satin' }),
      box([0.78, 0.5, 0.07, 0.025], '17181b', [0, 0.46, -0.25], { r: [-12, 0, 0], f: 'satin' }), box([0.8, 0.07, 0.52, 0.025], '1d1e22', [0, 0.18, -0.03], { r: [9, 0, 0], f: 'satin' }), box([0.8, 0.3, 0.07, 0.03], '34363c', [0, 0.17, 0.24], { f: 'rubber' }),
      tube([[-0.4, y - 0.05, -0.24], [-0.45, y - 0.2, -0.45], [-0.62, 0.4, -0.55], [-0.7, 0.03, -0.4], [-1.05, 0.03, 0]], [0.028, 0.026], '1b1c20', { f: 'rubber' }),
    ],
    joints: [{ label: 'Close the flap', at: [0, y + 0.33, z + 0.05], axis: [1, 0, 0], by: 164 }], view: [-0.42, 0.12],
  };
}

/* ---------- Headsets. ---------- */
/** Light: each arm of the band broadens into a leaf over a small round shell; the microphone is a flat stalk. */
function hs230() {
  const y = 0.42, c = '232428', at = [0.7, y - 0.13, 0.02];
  return {
    parts: [
      ...cushion(0.34, 0.34, 2, '26272b', [0.45, y], { d: 0.2, rim: 0.19 }), turn([[0, 0], [0.33, 0, 0.02], [0.34, 0.06, 0.02], [0.27, 0.13, 0.02], [0, 0.135]], '1b1c20', [0.53, y, 0], { r: OUT, m: 1, f: 'gloss' }),
      ear(rounded([[-0.15, -0.24, 0.08], [0.15, -0.24, 0.08], [0.1, 0.35, 0.1], [0.07, 0.92, 0.02], [-0.07, 0.92, 0.02], [-0.1, 0.35, 0.1]]), 0.05, c, [0.675, y], { e: 0.018, f: 'satin' }), box([0.012, 0.2, 0.014, 0.004], '8d929c', [0.704, y + 0.68, 0], { m: 1, f: 'metal' }),
      over({ rx: 0.69, top: 1.82, y0: 1.24, foot: 1.12, th: 0.045, d: 0.15, n: 2.1 }, c, { f: 'satin' }), crown({ rx: 0.65, top: 1.78, y0: 1.24, th: 0.035, d: 0.14, n: 2.1, from: 30, to: 150 }, '34363c', { f: 'soft' }),
      ...moves([
        cyl([0.085, 0.09, 0.07, 0.015], '303238', at, { r: OUT, f: 'satin' }), tube([[0.72, at[1], 0.06], [0.72, at[1] - 0.05, 0.32], [0.66, at[1] - 0.11, 0.62], [0.55, at[1] - 0.12, 0.86]], [0.034, 0.026], '2b2d31', { f: 'satin' }),
        box([0.075, 0.075, 0.24, 0.02], '1b1c20', [0.49, at[1] - 0.12, 0.96], { r: [0, -30, 0], f: 'satin' }),
      ]),
      ...lead(0.62, 0.1, '17181b'),
    ],
    joints: [swing(at)], view: HEAD,
  };
}
/** Broad silver shells in black hoops under a thick padded band; a ball of foam on a bent wire. */
function sb45() {
  const y = 0.55, c = '1b1c20', silver = 'c3c6cd', at = [0.74, y - 0.24, 0.12];
  return {
    parts: [
      ...cushion(0.46, 0.53, 2.1, '1d1e22', [0.43, y], { d: 0.25, rim: 0.2 }),
      turn([[0, 0], [0.45, 0, 0.02], [0.46, 0.06, 0.03], [0.36, 0.17, 0.08], [0, 0.2]], silver, [0.53, y, 0], { r: OUT, m: 1, f: 'metal' }), ring([0.45, 0.022], c, [0.565, y, 0], { r: [0, 90, 0], m: 1, f: 'satin' }),
      // The hoop: an arch that takes the shell from above.
      ear([...range(17, (i) => { const a = (i * PI) / 16; return [0.5 * cos(a), 0.06 + 0.5 * sin(a)]; }), ...range(17, (i) => { const a = PI - (i * PI) / 16; return [0.38 * cos(a), 0.06 + 0.37 * sin(a)]; })], 0.1, c, [0.66, y], { e: 0.025, f: 'gloss' }),
      box([0.1, 0.42, 0.34, 0.035], c, [0.69, y + 0.7, 0], { m: 1, f: 'gloss' }),
      over({ rx: 0.75, top: 2.06, y0: 1.42, foot: 1.3, th: 0.1, d: 0.36, n: 2.2, e: 0.04 }, '232428', { f: 'soft' }), crown({ rx: 0.66, top: 1.97, y0: 1.42, th: 0.07, d: 0.32, n: 2.2, from: 14, to: 166 }, '141519', { f: 'soft' }),
      ...moves([
        cyl([0.09, 0.1, 0.08, 0.02], silver, at, { r: OUT, f: 'metal' }), box([0.05, 0.075, 0.34, 0.02], 'dfe1e6', [0.78, at[1], at[2] + 0.12], { f: 'metal' }),
        tube([[0.78, at[1], at[2] + 0.28], [0.78, at[1] - 0.03, 0.62], [0.7, at[1] - 0.05, 0.9], [0.56, at[1] - 0.02, 1.08]], [0.022, 0.02], '26272b', { f: 'rubber' }), blob([0.095, 0.095, 0.11], '101114', [0.5, at[1], 1.14], { f: 'cloth' }),
      ]),
      ...lead(0.6, 0.05, '17181b'), cap([0.034, 0.12], '2b2d31', [0.605, 0.06, 0], { f: 'rubber' }),
    ],
    joints: [swing(at)], view: HEAD,
  };
}

/* ---------- The keyboard. ---------- */
/** Iron grey over a black rest with fine ribs; round keys along the back, and the light runs red to pink. */
const k500 = () => {
  const G = 0.3, hues = ['f0473a', 'f7822b', 'f5c62c', '9bdc3c', '3fd06a', '2fcfa0', '35a4f0'], pads = [[0, 15, hues, 0, 1], [0, 15, hues, 1 + G, 6 + G], [15.25, 18.25, ['4a68f0', '6a5cf0'], 0, 1], [15.25, 18.25, ['4a68f0', '6a5cf0'], 1 + G, 3 + G], [16.25, 17.25, ['6a5cf0'], 4 + G, 5 + G], [15.25, 18.25, ['4a68f0', '6a5cf0'], 5 + G, 6 + G], [18.5, 22.5, ['a24ce6', 'e8489a', 'f04a6a'], 1 + G, 6 + G]];
  return board({
    keys: fullKeys(G), body: '55585f', bodyF: 'satin', low: 0.17, slope: 0.075, back: 0.24, front: 0.07, left: 0.08, right: 0.08, e: 0.03, cap: { c: '26272c', side: 0.045, h: 0.14, up: 0.045, r: 0.028 },
    glow: pads.map(([p, q, h, m, n]) => ({ x: [p, q], z: [m, n], hues: h })),
    add: (on, { mid, W, across, a, b }) => [
      // The rest: a wedge that falls away to the front.
      cut([[-(b + 0.78), 0], [-(b + 0.01), 0], [-(b + 0.01), 0.17], [-(b + 0.5), 0.15], [-(b + 0.78), 0.06]], W, '1b1c20', [mid, 0, 0], { r: [0, 90, 0], e: 0.02, f: 'soft' }), ...range(9, (i) => box([W - 0.14, 0.008, 0.012, 0.003], '303238', [mid, 0.176 - i * 0.0022, b + 0.08 + i * 0.05], { f: 'matte' })),
      ...[0.3, 1.9, 2.8, 3.7, 6.1, 7.0, 7.9, 8.8].map((k) => cyl([0.055, 0.058, 0.04, 0.01], '2b2d32', [k * U, on(-0.13) + 0.012, -0.13], { f: 'satin' })), ...range(3, (i) => box([0.03, 0.01, 0.03, 0.004], i ? '565a63' : 'f2f5fa', [(15.6 + i * 0.7) * U, on(-0.13) + 0.003, -0.13], { f: 'glow' })),
      wire(across * 0.82, 0.14, a - 0.02),
    ],
  });
};

const id = (sku) => `g-colamco-${sku}`;
const DARK = { face: '3a3c42', foot: '17181b', knob: '1b1c20', wire: '1b1c20' };
export default {
  [id('51mf1710aa000')]: pebbles({ ...DARK, c: '18271f', glow: 'dfe8ff' }), [id('51mf1695aa000')]: pebbles({ ...DARK, c: '26282c', face: '303238', side: true }), [id('51mf1705aa000')]: t60(), [id('980-000802')]: z150(), [id('980-001294')]: z207(),
  [id('73vf088000000')]: desk['g-microcenter-657282'], [id('73vf090000000')]: desk['g-microcenter-657177'],
  [id('960-001616')]: brio100({ c: 'f1f2f5', band: 'd3d6dc', win: 'c3c7ce', leg: 'dfe1e6', cable: 'e6e8ec', dots: '6a6e77' }), [id('960-001579')]: brio100({ c: '34363b', band: '26282c', win: '17181b', leg: '1f2024', cable: '1b1c20', dots: '6a6e77' }),
  [id('960-001414')]: brio305(), [id('960-001257')]: c920s(), [id('51ef1110aa000')]: hs230(), [id('195752')]: sb45(), [id('gy40t26478')]: k500(), [id('920-008083')]: gear['g-logitech-920-008083'],
  'g-electronicexpress-214458': razer['g-razer-razer-firefly-v2-pro'],
};

export { brio305 };
