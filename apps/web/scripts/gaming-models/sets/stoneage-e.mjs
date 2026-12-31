/** Stone Age Gamer: three pocket handhelds, two boxed games, three arcade controllers, grips and a keyboard. Shapes and colours by eye from the shop's photos; no picture is used, no lettering, no logos. */
import { blob, box, cut, cyl, FACE, ring, tube, turn } from '../kit.mjs';
import gear from './estarland-gear.mjs';
import { BH, burst, BW, cartColeco, carton, famicom, oblong, pose, sheet } from './stoneage-c.mjs';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/* ---------- A handheld to stand on its foot, face to +z. 1 = 100 mm. ---------- */
const W = 0.82, H = 1.26, D = 0.22;
const outline = (d = 0) => { const w = W / 2 - d, top = H - d, r = 0.085 - d * 0.5, foot = 0.17 - d; return [[-w, d + foot], ...range(7, (i) => { const a = Math.PI + (i + 1) * (Math.PI / 16); return [-w + foot + foot * Math.cos(a), d + foot + foot * Math.sin(a)]; }), [-w + foot, d], [w - foot, d], ...range(7, (i) => { const a = 1.5 * Math.PI + (i + 1) * (Math.PI / 16); return [w - foot + foot * Math.cos(a), d + foot + foot * Math.sin(a)]; }), [w, d + foot], ...range(6, (i) => { const a = (i / 5) * (Math.PI / 2); return [w - r + r * Math.cos(a), top - r + r * Math.sin(a)]; }), ...range(6, (i) => { const a = Math.PI / 2 + (i / 5) * (Math.PI / 2); return [-w + r + r * Math.cos(a), top - r + r * Math.sin(a)]; })]; };
/** On the glass: a plain game of blocks. */
const blocks = (z) => [
  box([0.54, 0.41, 0.004, 0.001], '14264a', [0, 0.97, z], { f: 'glow' }), ...range(18, (i) => box([0.074, 0.026, 0.004, 0.001], ['ff6a5c', 'ffc94a', '58d68a'][Math.floor(i / 6)], [-0.215 + (i % 6) * 0.086, 1.12 - Math.floor(i / 6) * 0.04, z + 0.004], { f: 'glow' })),
  box([0.13, 0.02, 0.004, 0.001], 'eef3ff', [0.06, 0.805, z + 0.004], { f: 'glow' }), cyl([0.013, 0.013, 0.004, 0.001], 'ffffff', [-0.04, 0.9, z + 0.004], { r: FACE, f: 'glow' }),
];
function superPocket({ shell, face, keys, behind = keys }) {
  const z = D / 2, key = (x, y, r) => [cyl([r * 1.16, r * 1.16, 0.006, 0.002], '1b1d22', [x, y, z + 0.008], { r: FACE }), cyl([r, r * 1.03, 0.045, 0.012], keys, [x, y, z + 0.024], { r: FACE, f: 'satin' })];
  const parts = [
    cut(outline(), D, shell, [0, 0, 0], { e: 0.045, f: 'satin' }), cut(outline(0.036), 0.014, face, [0, 0, z + 0.002], { e: 0.004, f: 'satin' }),
    cut(oblong(0.7, 0.51, 0.035, [0, 0.955]), 0.012, '15171c', [0, 0, z + 0.01], { e: 0.003, f: 'gloss' }), ...blocks(z + 0.018),
    // The cross in its round dish; four buttons; the small ones and the slots of the speaker.
    cyl([0.125, 0.128, 0.022, 0.006], keys, [-0.2, 0.5, z + 0.016], { r: FACE, f: 'satin' }), box([0.21, 0.068, 0.045, 0.012], keys, [-0.2, 0.5, z + 0.04], { f: 'satin' }), box([0.068, 0.21, 0.045, 0.012], keys, [-0.2, 0.5, z + 0.04], { f: 'satin' }), ring([0.129, 0.005], '1b1d22', [-0.2, 0.5, z + 0.01]),
    ...[[0, 1], [1, 0], [0, -1], [-1, 0]].flatMap(([a, b]) => key(0.2 + a * 0.09, 0.5 + b * 0.09, 0.041)), box([0.075, 0.046, 0.03, 0.012], keys, [0, 0.62, z + 0.018], { f: 'satin' }), ...key(-0.155, 0.225, 0.03), ...key(0.155, 0.225, 0.03),
    ...range(3, (i) => box([0.13, 0.013, 0.006, 0.003], '101216', [0, 0.255 - i * 0.03, z + 0.009])),
    // Behind: the cartridge in its slot, four shoulder buttons, the holes of the speaker, two screws.
    cut(oblong(0.6, 0.3, 0.03, [0, 1.09]), 0.026, shell, [0, 0, -z - 0.008], { e: 0.008, f: 'satin' }), box([0.2, 0.045, 0.01, 0.02], shell, [0, 1.14, -z - 0.022], { f: 'gloss' }), box([0.62, 0.008, 0.006, 0.002], '3a3d45', [0, 0.935, -z - 0.001]),
    box([0.15, 0.09, 0.09, 0.03], behind, [0.15, 0.78, -z - 0.022], { m: 1, f: 'satin' }), box([0.1, 0.09, 0.075, 0.03], behind, [0.295, 0.78, -z - 0.014], { m: 1, f: 'satin' }),
    ...range(3, (j) => range(8, (i) => box([0.03, 0.014, 0.006, 0.005], '17191e', [-0.157 + i * 0.045, 0.64 - j * 0.035, -z - 0.001]))).flat(), cyl([0.02, 0.02, 0.008, 0.002], '3a3d45', [0.27, 0.2, -z - 0.001], { r: FACE, m: 1 }),
    // At the sides: volume and air. Below: the socket.
    box([0.03, 0.12, 0.06, 0.012], behind, [W / 2 + 0.004, 1.0, -0.03], { f: 'satin' }), ...range(4, (i) => box([0.006, 0.014, 0.06, 0.003], '17191e', [-W / 2 - 0.001, 1.06 - i * 0.03, 0])), box([0.1, 0.012, 0.04, 0.005], '2a2c32', [0, -0.002, 0]),
  ];
  return { parts: pose(parts, [-7, 0, 0], [0, 0.012, 0]), view: [-0.42, 0.12] };
}

/* ---------- Two boxed games. The front of the box is z = 0. ---------- */
/** Blocks joined square to square, drawn as one thick shape. */
const joinedBlocks = (cells, q, c, at, r) => pose(cells.map(([x, y]) => box([q, q, q, 0.006], c, [x * q, y * q, 0], { f: 'satin' })), r, at);
const L = [[0, 0], [1, 0], [2, 0], [2, 1]], S4 = [[0, 0], [1, 0], [1, 1], [2, 1]], T = [[0, 0], [1, 0], [2, 0], [1, 1]], I = [[0, 0], [1, 0], [2, 0], [3, 0]];
function bombBlast() {
  const w = BW / 2 - 0.008, sky = ['1f2f8a', '2740a0', '3558b8'];
  const bomb = pose([blob([0.15, 0.15, 0.13], '17181c', [0, 0, 0], { f: 'gloss' }), cyl([0.045, 0.05, 0.06, 0.01], '34373f', [0, 0.155, 0], { f: 'metal' }), turn([[0, 0], [0.013, 0], [0.013, 0.09], [0, 0.09]], 'd9b27a', [0, 0.18, 0]), cut([[0.05, 0], [0.013, 0.013], [0, 0.06], [-0.013, 0.013], [-0.05, 0], [-0.013, -0.013], [0, -0.05], [0.013, -0.013]], 0.02, 'ffb02e', [0, 0.29, 0], { e: 0.004, f: 'glow' })], [0, 0, -14], [-0.12, 1.2, 0.17]);
  return {
    parts: [
      ...carton('1c2a78', '5068c8'), ...sky.map((c, i) => box([BW - 0.014, 0.34, 0.008, 0.002], c, [0, BH - 0.178 - i * 0.34, 0.003], { f: 'matte' })),
      // The floor of coloured fields, to the horizon.
      ...[['9a4fb4', [[-w, 0.008], [-0.18, 0.008], [0.06, 0.4], [-w, 0.4]]], ['e2484e', [[-0.18, 0.008], [w, 0.008], [w, 0.4], [0.06, 0.4]]], ['f0913c', [[-w, 0.4], [-0.3, 0.4], [-0.2, 0.72], [-w, 0.72]]], ['58b84a', [[-0.3, 0.4], [0.24, 0.4], [0.2, 0.72], [-0.2, 0.72]]], ['f4d85a', [[0.24, 0.4], [w, 0.4], [w, 0.72], [0.2, 0.72]]]].map(([c, p]) => sheet(p, 0.012, c, 0.006)),
      ...burst([0, 1.2], 0.03, 0.56, 'ff5a2c', 15), ...burst([0, 1.2], 0.055, 0.46, 'ffe23a', 15), ...bomb,
      ...joinedBlocks(L, 0.1, '3aa2dc', [0.2, 1.42, 0.14], [18, 24, 20]), ...joinedBlocks(I, 0.095, '4fb4e6', [-0.56, 0.98, 0.13], [10, 20, -48]), ...joinedBlocks(S4, 0.125, 'a550bc', [-0.46, 0.2, 0.13], [-20, 24, 8]), ...joinedBlocks(T, 0.09, '4fbf55', [0.2, 0.62, 0.12], [-14, -26, 12]), ...joinedBlocks(S4, 0.085, 'e8484a', [0.26, 0.24, 0.11], [-16, 20, -12]),
      ...cartColeco([1.02, 0, 0.12], -16),
    ],
    view: [-0.34, 0.14],
  };
}
/** The game as it stood in the arcades: a wooden cabinet on a black cover with a grey edge. */
function hustle() {
  const wood = 'a87440', dark = '16171b', Zc = 0.2, stripes = ['c62f2a', 'ef7a2c', 'f6c83c'];
  // Its side, seen from the side: [z, y].
  const side = [[-0.17, 0], [0.13, 0], [0.13, 0.5], [0.2, 0.56], [0.2, 0.61], [0.07, 0.68], [0.03, 0.98], [0.14, 1.04], [0.14, 1.2], [-0.17, 1.2]];
  const panel = (x, d, c) => cut(side.map(([z, y]) => [-z, y]), d, c, [x, 0, 0], { r: [0, 90, 0], e: 0.004, f: 'satin' });
  const cabinet = [
    panel(-0.235, 0.03, wood), panel(0.235, 0.03, wood), cut(side.map(([z, y]) => [-(z > 0 ? z - 0.012 : z + 0.012), y]), 0.44, dark, [0, 0, 0], { r: [0, 90, 0], e: 0.003, f: 'satin' }),
    // The lit sign, the glass with its frames of colour, and a snake of light in it.
    box([0.42, 0.12, 0.016, 0.004], 'ffdf9a', [0, 1.12, 0.137], { f: 'glow' }), box([0.4, 0.022, 0.01, 0.002], 'c62f2a', [0, 1.09, 0.147], { f: 'glow' }), box([0.4, 0.022, 0.01, 0.002], 'ef7a2c', [0, 1.15, 0.147], { f: 'glow' }),
    ...pose([...stripes.map((c, i) => cut(oblong(0.42 - i * 0.03, 0.28 - i * 0.03, 0.05 - i * 0.008), 0.012, c, [0, 0, i * 0.005], { e: 0.002, f: 'satin' })), cut(oblong(0.32, 0.18, 0.026), 0.012, '06090b', [0, 0, 0.017], { e: 0.002, f: 'gloss' }), ...[[-0.06, 0.04, 0.09, 0.012], [-0.021, 0.01, 0.012, 0.072], [0.012, -0.02, 0.066, 0.012], [0.085, 0.04, 0.05, 0.026], [-0.09, -0.045, 0.05, 0.026]].map(([x, y, w, h], i) => box([w, h, 0.006, 0.001], i < 3 ? '4fe0c8' : 'ff7a5a', [x, y, 0.026], { f: 'glow' }))], [-7, 0, 0], [0, 0.835, 0.056]),
    // Controls, coin door, bands of colour round it.
    ...[-1, 1].flatMap((s) => [[0, 0.028], [0.034, 0], [0, -0.028], [-0.034, 0]].map(([a, b]) => cyl([0.011, 0.012, 0.018, 0.004], 'f3eee2', [s * 0.13 + a, 0.632 - b * 0.4, 0.15 + b], { r: [28, 0, 0], f: 'gloss' }))), ...stripes.map((c, i) => cut(oblong(0.4 - i * 0.036, 0.38 - i * 0.036, 0.05 - i * 0.008, [0, 0.29]), 0.01, c, [0, 0, 0.126 + i * 0.005], { e: 0.002, f: 'satin' })), cut(oblong(0.28, 0.26, 0.02, [0, 0.29]), 0.014, '26282e', [0, 0, 0.142], { e: 0.003, f: 'metal' }), ...[-1, 1].flatMap((s) => [box([0.05, 0.06, 0.01, 0.003], '8d929c', [s * 0.06, 0.34, 0.151], { f: 'metal' }), box([0.012, 0.03, 0.006, 0.001], '0c0d10', [s * 0.06, 0.34, 0.158])]),
  ];
  return {
    parts: [
      ...carton('b9bbc0', 'd6d8dc'), cut(oblong(BW - 0.12, BH - 0.12, 0.008, [0, BH / 2]), 0.01, 'eef0f3', [0, 0, 0.003], { e: 0.002, f: 'satin' }), cut(oblong(BW - 0.15, BH - 0.15, 0.006, [0, BH / 2]), 0.01, '0d0e11', [0, 0, 0.008], { e: 0.002, f: 'satin' }),
      ...pose(cabinet, [0, -20, 0], [0.22, 0.2, Zc]), ...stripes.map((c, i) => box([0.92 - i * 0.12, 0.05, 0.012, 0.005], c, [0, 1.6 - i * 0.06, 0.018], { f: 'satin' })), ...burst([-0.33, 0.36], 0.05, 0.27, 'ffe23a', 14),
      ...cartColeco([1.02, 0, 0.12], -16),
    ],
    view: [-0.34, 0.14],
  };
}

/* ---------- Arcade controllers on a desk: a black metal case under a white plate. 1 = 100 mm; +z is the player's side. ---------- */
const CW = 2.5, CD = 2.0, TOP = 0.5;
const slab = (w, d, h, r, c, y, o) => cut(oblong(w, d, r), h, c, [0, y, 0], { r: [-90, 0, 0], ...o });
const button = (x, z, r, j) => [cyl([r * 1.2, r * 1.26, 0.024, 0.008], '17181b', [x, TOP + 0.01, z], { f: 'gloss' }), { ...turn([[0, 0], [r, 0], [r, 0.03], [r * 0.9, 0.048], [0, 0.056]], '232429', [x, TOP + 0.016, z], { f: 'gloss' }), ...(j === undefined ? {} : { j }) }];
function fightBox({ small, big, sides, extra, joints }) {
  return {
    parts: [
      slab(CW, CD, 0.4, 0.05, '1a1b1f', 0.25, { e: 0.012, f: 'satin' }), slab(CW, CD, 0.05, 0.05, 'f0f1f3', TOP - 0.028, { e: 0.01, f: 'gloss' }),
      ...[-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [cyl([0.036, 0.04, 0.02, 0.008], 'd5d8dd', [x * (CW / 2 - 0.13), TOP + 0.004, z * (CD / 2 - 0.13)], { f: 'metal' }), cyl([0.09, 0.08, 0.05, 0.01], '0f1012', [x * (CW / 2 - 0.2), 0.025, z * (CD / 2 - 0.2)], { f: 'rubber' })])),
      ...small.flatMap(([x, z]) => button(x, z, 0.1)), ...big.flatMap(([x, z], i) => button(x, z, 0.13, i ? undefined : 1)),
      ...(sides ? [-1, 1].map((s) => cyl([0.12, 0.13, 0.05, 0.014], '26282d', [s * (CW / 2 + 0.02), 0.26, 0.3], { r: [0, 0, 90], f: 'gloss' })) : []),
      // The lead, out at the back.
      tube([[0.2, 0.25, -CD / 2], [0.2, 0.2, -CD / 2 - 0.16], [0.5, 0.05, -CD / 2 - 0.3], [1.0, 0.035, -CD / 2 - 0.22], [1.3, 0.035, -CD / 2 - 0.05]], [0.03, 0.03], '1b1c20', { f: 'rubber' }), box([0.24, 0.07, 0.12, 0.02], '26282d', [1.4, 0.038, -CD / 2 + 0.02], { r: [0, -36, 0] }),
      ...extra,
    ],
    joints: [...joints, { label: 'Press a button', to: [0, -0.03, 0], press: 1 }], view: [-0.36, 0.86],
  };
}
/** Six buttons in two rows and two above; a bat-shaped stick. */
const r3 = () => fightBox({
  small: [[-0.12, -0.62], [0.24, -0.62]], big: [[0.2, -0.3], [0.52, -0.44], [0.88, -0.44], [0.2, 0.04], [0.52, -0.1], [0.88, -0.1]],
  extra: [cyl([0.2, 0.21, 0.016, 0.006], '17181b', [-0.62, TOP + 0.006, -0.16], { f: 'gloss' }), { ...cyl([0.045, 0.045, 0.3, 0.008], 'c3c7ce', [-0.62, TOP + 0.15, -0.16], { f: 'metal' }), j: 0 }, { ...turn([[0, 0], [0.07, 0], [0.085, 0.05], [0.13, 0.26], [0.135, 0.36], [0.11, 0.45], [0.06, 0.49], [0, 0.5]], '1b1c20', [-0.62, TOP + 0.24, -0.16], { f: 'gloss' }), j: 0 }],
  joints: [{ label: 'Tilt the stick', at: [-0.62, TOP, -0.16], axis: [1, 0, -0.6], by: 16, press: 1 }],
});
/** Four buttons and a great knob to spin. */
const r5 = () => fightBox({
  small: [[-0.12, -0.6], [0.26, -0.6]], big: [[-0.62, -0.06], [-0.14, -0.06]], sides: 1,
  extra: [cyl([0.13, 0.13, 0.03, 0.006], '9a9fa8', [0.7, TOP + 0.012, -0.2], { f: 'metal' }), { ...cyl([0.21, 0.215, 0.26, 0.02], '1c1d21', [0.7, TOP + 0.16, -0.2], { f: 'satin' }), j: 0 }, ...range(28, (i) => { const a = (i / 28) * 2 * Math.PI; return { ...box([0.012, 0.18, 0.012, 0.003], '34363c', [0.7 + 0.214 * Math.sin(a), TOP + 0.15, -0.2 + 0.214 * Math.cos(a)], { r: [0, (a * 180) / Math.PI, 0] }), j: 0 }; }), { ...box([0.014, 0.006, 0.12, 0.002], 'd9dce2', [0.7, TOP + 0.292, -0.31]), j: 0 }, ...[[0.5, -0.46], [0.92, -0.46], [0.5, 0.16], [0.92, 0.16]].map(([x, z]) => cyl([0.03, 0.034, 0.016, 0.006], 'd5d8dd', [x, TOP + 0.004, z], { f: 'metal' }))],
  joints: [{ label: 'Spin the knob', at: [0.7, TOP, -0.2], axis: [0, 1, 0], by: 200 }],
});
/** Five buttons and a blue ball, lit from below. */
const r6 = () => fightBox({
  small: [[-0.14, -0.62], [0.22, -0.62]], big: [[-0.6, -0.34], [-0.34, -0.12], [-0.24, 0.24]], sides: 1,
  extra: [ring([0.31, 0.04], 'c9c3b4', [0.68, TOP + 0.004, -0.06], { r: FACE, f: 'satin' }), cyl([0.29, 0.29, 0.012, 0.003], '16171b', [0.68, TOP + 0.002, -0.06]), { ...blob([0.27, 0.27, 0.27], '2438c8', [0.68, TOP - 0.06, -0.06], { f: 'gloss' }), j: 0 }, ring([0.272, 0.008], '5f86ff', [0.68, TOP + 0.02, -0.06], { r: FACE, f: 'glow' })],
  joints: [{ label: 'Roll the ball', at: [0.68, TOP - 0.06, -0.06], axis: [1, 0, 0], by: 150 }],
});

const id = (s) => `g-stoneagegamer-${s}`;
export default {
  [id('sag00ecmttsp')]: superPocket({ shell: '2fb487', face: '343c58', keys: '3cc496' }),
  [id('sagevercddataest')]: superPocket({ shell: '2f8be8', face: 'd98a1c', keys: '3f97f0', behind: 'e39a2c' }),
  [id('sagevercdtechnos')]: superPocket({ shell: 'eef0f3', face: '3f8fd6', keys: 'f4f5f7', behind: '3f8fd6' }),
  [id('sag0colbmbblst')]: bombBlast(),
  [id('sag0colecohustle')]: hustle(),
  [id('sag8bdkybnes')]: famicom({ cream: 'dedbd6', white: 'efece7', red: '77778d', deepRed: '2f3035', gold: 'c4c2bd', welled: 'c6c3be', hot: 'd02c3a', pair: 'd02c3a', band: '34353a' }),
  [id('sagftbxr23am')]: r3(),
  [id('sagftbxr5rght')]: r5(),
  [id('sagftbxr6rght')]: r6(),
  [id('sag0jtmouse')]: gear['g-estarland-82336'],
};
