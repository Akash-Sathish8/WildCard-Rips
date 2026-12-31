/** Pads and wireless receivers for old consoles, from Stone Age Gamer. By eye from product photos; no picture is used, no lettering, and only what is in the box. */
import { box, cut, cyl, FACE, ring, rounded, tube, turn } from '../kit.mjs';
import { captain, cross, disc, even, lead, oblong, plug, pose, range, skins } from './estarland-gear.mjs';

const g = (id) => `g-stoneagegamer-${id}`;
/** The nine-hole plug on a Genesis lead: a stepped grip, then a D-shaped mouth. */
const plug9 = (at, r, c) => pose([
  box([0.42, 0.26, 0.17, 0.04], c, [0, 0, 0], { f: 'satin' }), box([0.3, 0.16, 0.13, 0.03], c, [0, 0.17, 0], { f: 'satin' }), ...range(3, (i) => box([0.34, 0.02, 0.182, 0.006], '3d3f47', [0, -0.06 + i * 0.06, 0], { f: 'satin' })),
  box([0.36, 0.12, 0.12, 0.03], '2b2d33', [0, -0.17, 0], { f: 'satin' }), ...range(9, (i) => cyl([0.013, 0.013, 0.01, 0.002], '08090b', [i < 5 ? -0.12 + i * 0.06 : -0.09 + (i - 5) * 0.06, -0.226, i < 5 ? 0.025 : -0.025])),
], r, at);
/** The ribbed sleeve where a lead leaves the shell. */
const sleeve = (y, c = '2b2d33') => [cyl([0.045, 0.06, 0.2, 0.012], c, [0, y + 0.08, 0], { f: 'rubber' }), ...range(4, (i) => cyl([0.06, 0.06, 0.018, 0.006], c, [0, y + 0.03 + i * 0.042, 0], { f: 'rubber' }))];
/** Six keys in two bowed rows: three small ones over three large ones. */
const six = (at, z, [r1, r2], c) => [...at.slice(0, 3).map((p) => [p, r1]), ...at.slice(3).map((p) => [p, r2])].flatMap(([[x, y], r]) => [disc(x, y, z, r + 0.018, 0.014, '17181b', { f: 'satin' }), disc(x, y, z + 0.035, r, 0.07, c, { f: 'satin' })]);

/** GN6: a see-through half moon, a round dish for the cross, a long key in the middle. */
function gn6() {
  const half = [[0, 0.66], [0.35, 0.625], [0.7, 0.48], [1.0, 0.2], [1.18, -0.15], [1.2, -0.45], [1.06, -0.65], [0.82, -0.63], [0.52, -0.43], [0.25, -0.33], [0, -0.31]], F = 0.16, z = F + 0.004, dark = '25262b', [dx, dy] = [-0.68, 0.0];
  return {
    parts: [
      ...skins(half, F, '1fc98a', '0c6b4a', '128a5e', [0, 0.05]),
      // The board and the screw posts that show through.
      cut(oblong(0.7, 0.42, 0.06, [0, 0.12]), 0.03, '0a4f38', [0, 0, 0.09], { e: 0.006, f: 'satin' }), ...[[0.3, 0.46], [0.98, -0.42], [0.36, -0.28]].map(([x, y]) => cyl([0.035, 0.035, F * 1.7, 0.006], '0a4f38', [x, y, 0], { r: FACE, m: 1 })),
      turn([[0, 0], [0.26, 0, 0.01], [0.32, 0.03, 0.02], [0.345, 0.015, 0.01], [0.35, -0.03]], dark, [dx, dy, z], { r: FACE, f: 'satin' }), ...cross(dx, dy, z + 0.05, 0.42, 0.14, 0.07, '34363d'), disc(dx, dy, z + 0.087, 0.045, 0.006, '1b1c20'),
      box([0.2, 0.075, 0.06, 0.028], dark, [0, 0.1, z + 0.02], { f: 'satin' }),
      ...six([[0.42, 0.14], [0.58, 0.28], [0.77, 0.32], [0.55, -0.1], [0.74, 0.03], [0.95, 0.08]], z, [0.075, 0.1], '3a3c44'),
      // A shoulder key at each side.
      tube([[0.42, 0.61, -0.03], [0.64, 0.52, -0.03], [0.84, 0.38, -0.035]], [0.06, 0.045], dark, { m: 1, f: 'satin', w: 1.3 }),
      ...sleeve(0.62), lead([[0, 0.74, 0], [0, 0.86, 0], [-0.04, 1.0, -0.06], [-0.3, 1.08, -0.2], [-0.85, 0.85, -0.34], [-1.35, 0.3, -0.34], [-1.5, -0.15, -0.3]], dark, 0.03), ...plug9([-1.5, -0.42, -0.3], [0, 0, -4], dark),
    ],
    view: [0.32, 0.18],
  };
}

/** The licensed Saturn pad, black: broad wings, a sunken round dish with a cross in one piece, a small lens-shaped key, two keys at the shoulders. */
function saturn({ plate = true } = {}) {
  const half = [[0, 0.58], [0.28, 0.6], [0.58, 0.67], [0.86, 0.6], [1.1, 0.32], [1.2, -0.08], [1.18, -0.4], [1.02, -0.6], [0.82, -0.55], [0.56, -0.33], [0.28, -0.22], [0, -0.19]], F = 0.17, z = F + 0.004, c = '2c2d33', key = '3b3d45', [dx, dy] = [-0.66, 0.08];
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.1, f: 'satin' }), cut(even(half.map(([x, y]) => [x * 1.004, 0.05 + (y - 0.05) * 1.006])), 0.018, '17181b', [0, 0, -0.02], { o: 1, e: 0.004, f: 'satin' }),
      // A plate a shade glossier across the middle, up to the lead.
      ...(plate ? [cut(rounded([[-0.27, 0.22, 0.06], [0.27, 0.22, 0.06], [0.32, 0.5, 0.06], [-0.32, 0.5, 0.06]]), 0.012, '1f2025', [0, 0, z], { e: 0.004, f: 'gloss' })] : []),
      turn([[0, -0.01], [0.27, -0.01, 0.01], [0.33, 0.02, 0.02], [0.37, 0.022, 0.01], [0.385, -0.02]], '1f2025', [dx, dy, z], { r: FACE, f: 'satin' }),
      turn([[0, 0.028], [0.12, 0.03], [0.25, 0.05, 0.01], [0.27, 0.03, 0.01], [0.27, 0]], '2f3037', [dx, dy, z], { r: FACE, f: 'satin' }), ...cross(dx, dy, z + 0.05, 0.5, 0.16, 0.06, key), disc(dx, dy, z + 0.083, 0.04, 0.008, '1b1c20'),
      cut(rounded([[-0.15, 0, 0.02], [-0.06, 0.05, 0.05], [0.06, 0.05, 0.05], [0.15, 0, 0.02], [0.06, -0.05, 0.05], [-0.06, -0.05, 0.05]]), 0.05, key, [0, 0.02, z + 0.012], { e: 0.012, f: 'satin' }),
      ...six([[0.4, 0.2], [0.57, 0.34], [0.77, 0.38], [0.48, -0.07], [0.7, 0.07], [0.94, 0.13]], z, [0.077, 0.108], key),
      tube([[0.36, 0.61, -0.04], [0.6, 0.65, -0.04], [0.84, 0.59, -0.05], [1.02, 0.42, -0.06]], [0.075, 0.055], '43454e', { m: 1, f: 'gloss', w: 1.4 }),
      ...sleeve(0.56), lead([[0, 0.66, 0], [0, 0.8, 0], [0.04, 1.0, -0.04], [0.4, 1.16, -0.2], [0.98, 0.98, -0.36], [1.42, 0.45, -0.36], [1.52, -0.05, -0.32]], '25262b', 0.03),
      // Its flat, wide plug.
      ...pose([box([0.4, 0.3, 0.12, 0.035], '25262b', [0, 0, 0], { f: 'satin' }), ...range(4, (i) => box([0.3, 0.02, 0.132, 0.006], '3d3f47', [0, 0.07 - i * 0.05, 0])), box([0.32, 0.14, 0.075, 0.015], '34363d', [0, -0.2, 0]), box([0.26, 0.012, 0.03, 0.004], '08090b', [0, -0.27, 0])], [0, 0, 5], [1.5, -0.24, -0.32]),
    ],
    view: [-0.32, 0.18],
  };
}

/** LegacyGC, indigo: a flat bar with round ends; the green key with a red one and two beans about it. */
function legacyGc() {
  const F = 0.15, z = F + 0.004, c = '4b46a8', deep = '37338a', pale = 'd9dbe2', [ax, ay] = [0.72, -0.06], H = 1.02;
  /** A bean-shaped key bowed round the big one, from `a` to `b` degrees. */
  const bean = (a, b) => { const p = range(5, (i) => { const t = ((a + ((b - a) * i) / 4) * Math.PI) / 180; return [ax + 0.265 * Math.cos(t), ay + 0.265 * Math.sin(t), z + 0.03]; }); return tube(p, [0.062, 0.062], pale, { f: 'gloss' }); };
  return {
    parts: [
      cut(oblong(2.42, H, 0.5), F * 2, c, [0, 0, 0], { e: 0.07, f: 'satin' }), cut(oblong(2.43, H + 0.01, 0.505), 0.014, deep, [0, 0, -0.01], { e: 0.003, f: 'satin' }),
      // The raised middle at the top and the foot, and the rings about the cross and the keys.
      cut(oblong(0.95, 0.07, 0.03), F * 2 + 0.02, deep, [0, H / 2 - 0.02, 0], { e: 0.02, f: 'satin' }), cut(oblong(0.95, 0.07, 0.03), F * 2 + 0.02, deep, [0, -H / 2 + 0.02, 0], { e: 0.02, f: 'satin' }),
      ring([0.3, 0.008], deep, [-0.68, 0, z]), ring([0.38, 0.008], deep, [ax, ay + 0.03, z]),
      ...cross(-0.68, 0, z + 0.035, 0.42, 0.14, 0.075, pale), disc(-0.68, 0, z + 0.075, 0.045, 0.006, 'b9bcc6'),
      disc(ax, ay, z + 0.04, 0.135, 0.09, '3fd3ab'), disc(0.44, -0.2, z + 0.03, 0.082, 0.07, 'e0433c'), bean(76, 122), bean(-12, 34),
      ...[-0.15, 0.15].map((x) => box([0.2, 0.066, 0.05, 0.024], pale, [x, -0.2, z + 0.015], { f: 'gloss' })), ...[-0.3, 0.3].map((x) => disc(x, 0.24, z + 0.004, 0.04, 0.016, deep, { f: 'satin' })),
      // Long pale shoulder keys, and the two small ones by the lead.
      tube([[0.52, 0.5, -0.04], [0.78, 0.49, -0.04], [1.0, 0.38, -0.04], [1.12, 0.24, -0.04]], [0.07, 0.05], pale, { m: 1, f: 'gloss', w: 1.4 }), box([0.17, 0.07, 0.13, 0.025], '6a5fe0', [0.27, H / 2 + 0.01, -0.03], { m: 1, f: 'gloss' }),
      ...sleeve(H / 2, '34363d'), lead([[0, 0.62, 0], [0, 0.76, 0], [0.04, 0.92, -0.05], [0.45, 1.02, -0.22], [1.05, 0.84, -0.36], [1.5, 0.35, -0.36], [1.58, -0.1, -0.32]], '34363d', 0.03),
      // The console's plug: an indigo grip, a bright round mouth with a flat side.
      ...pose([cyl([0.1, 0.085, 0.3, 0.02], c, [0, 0, 0], { f: 'satin' }), box([0.13, 0.26, 0.05, 0.015], c, [0, 0, 0.085], { f: 'satin' }), cyl([0.082, 0.082, 0.12, 0.008], 'b9bdc8', [0, -0.2, 0], { f: 'metal' }), cyl([0.066, 0.066, 0.01, 0.002], '17181b', [0, -0.259, 0])], [0, 0, 6], [1.56, -0.28, -0.32]),
    ],
    view: [-0.32, 0.18],
  };
}

/** The short USB lead that comes with a receiver, looped on the floor beside it. */
const usbLead = (x, y, c = '25262b') => [
  ...plug(x, y + 0.62, 0, [0, 0, 0], c), lead([[x, y + 0.53, 0], [x, y + 0.2, 0], [x + 0.12, y - 0.35, 0.02], [x + 0.42, y - 0.62, 0.03], [x + 0.68, y - 0.35, 0.02], [x + 0.6, y + 0.05, 0], [x + 0.55, y + 0.3, 0]], c, 0.028),
  ...pose([box([0.18, 0.26, 0.09, 0.025], c, [0, 0, 0], { f: 'satin' }), box([0.14, 0.17, 0.055, 0.008], 'c9ccd4', [0, 0.2, 0], { f: 'metal' })], [0, 0, 6], [x + 0.54, y + 0.42, 0]),
];

/** 8BitDo for the NES: a ribbed block with a chamfered seven-hole plug on top. */
function nesReceiver() {
  const c = '25262b', lo = '17181b', D = 0.5, w = 1.06;
  return {
    parts: [
      cut(rounded([[-w / 2, -0.75, 0.04], [w / 2, -0.75, 0.04], [w / 2, 0.42, 0.03], [w / 2 - 0.06, 0.48, 0.02], [-w / 2 + 0.06, 0.48, 0.02], [-w / 2, 0.42, 0.03]]), D, c, [0, 0, 0], { e: 0.025, f: 'gloss' }),
      // The plug, with two corners cut away in front, and its seven holes.
      cut([[-0.32, -0.19], [0.32, -0.19], [0.32, 0.05], [0.18, 0.19], [-0.18, 0.19], [-0.32, 0.05]], 0.42, c, [0, 0.68, 0], { r: [-90, 0, 0], e: 0.02, f: 'gloss' }),
      ...[[-0.18, 0.06], [0, 0.06], [0.18, 0.06], [-0.2, -0.07], [-0.07, -0.07], [0.07, -0.07], [0.2, -0.07]].map(([x, z]) => cyl([0.042, 0.042, 0.012, 0.004], '08090b', [x, 0.887, z])),
      // Front: a sunk plate, two square pits, eight bars. Ribs down both sides.
      cut(oblong(0.6, 0.14, 0.02), 0.012, lo, [0, 0.29, D / 2], { e: 0.003, f: 'satin' }), ...[-0.25, 0.25].map((x) => box([0.09, 0.09, 0.016, 0.006], lo, [x, 0.08, D / 2])),
      ...range(8, (i) => box([0.66, 0.026, 0.03, 0.01], '34363d', [0, -0.06 - i * 0.078, D / 2], { f: 'gloss' })), ...range(8, (i) => box([0.05, 0.05, D * 0.7, 0.012], c, [w / 2 + 0.01, 0.36 - i * 0.092, 0], { m: 1, f: 'gloss' })),
      // The foot: a socket and a red key.
      box([0.2, 0.014, 0.09, 0.005], '08090b', [-0.2, -0.752, 0]), cyl([0.05, 0.05, 0.03, 0.008], 'e0372f', [0.16, -0.757, 0], { f: 'gloss' }),
      ...usbLead(0.86, -0.13),
    ],
    view: [0.42, 0.2],
  };
}

/** 8BitDo for the Genesis: a smooth slab, a blue-lit arc by the nine-hole plug, a socket in its side. */
function genesisReceiver() {
  const c = '34363d', lo = '25262b', D = 0.42, w = 1.0, arc = (r, a, b) => range(11, (i) => { const t = ((a + ((b - a) * i) / 10) * Math.PI) / 180; return [r * Math.cos(t), 0.66 + r * Math.sin(t), D / 2]; });
  return {
    parts: [
      cut(oblong(w, 1.6, 0.05, [0, -0.14]), D, c, [0, 0, 0], { e: 0.03, f: 'satin' }), cut(oblong(w + 0.006, 1.606, 0.05, [0, -0.14]), 0.012, lo, [0, 0, -0.06], { e: 0.003 }),
      cut([[-0.33, -0.1], [-0.27, 0.1], [0.27, 0.1], [0.33, -0.1]].map(([x, z]) => [x, z * 1.45]).reverse(), 0.36, lo, [0, 0.8, 0], { r: [-90, 0, 0], e: 0.02, f: 'satin' }),
      ...range(9, (i) => cyl([0.03, 0.03, 0.012, 0.004], '08090b', [i < 5 ? -0.2 + i * 0.1 : -0.15 + (i - 5) * 0.1, 0.977, i < 5 ? -0.055 : 0.055])),
      tube(arc(0.32, 190, 350), [0.012, 0.012], lo, { f: 'satin' }), tube(arc(0.27, 235, 305), [0.016, 0.016], '6a5fe0', { f: 'glow' }),
      box([0.02, 0.2, 0.09, 0.008], '08090b', [w / 2, 0.2, 0]), box([0.012, 0.13, 0.04, 0.004], 'aeb3be', [w / 2 + 0.004, 0.2, 0]),
      box([0.24, 0.035, 0.13, 0.015], '5a50d0', [0.2, -0.945, 0], { f: 'gloss' }),
      ...usbLead(0.84, -0.2),
    ],
    view: [0.42, 0.2],
  };
}

export default {
  [g('sagsggn6')]: gn6(), [g('sag0031471')]: saturn(), [g('saglegacygc')]: legacyGc(), [g('sag015008-ff-2c')]: nesReceiver(), [g('sag0031657-hb-i6')]: genesisReceiver(),
  // Captain+ in see-through green: yellow cross, green keys, dark collar and shoulders.
  [g('sag0cptnpls-zz-1c')]: captain({ clear: 1, shell: 'a3cf2a', deep: '5f7f16', core: '3f5a10', edge: '7fa31f', pale: '3f424b', dpad: 'f0ea6a', keys: ['6be03a', '2b2d33', '2b2d33', '6be03a'] }),
};

export { plug9, saturn, six, sleeve };
