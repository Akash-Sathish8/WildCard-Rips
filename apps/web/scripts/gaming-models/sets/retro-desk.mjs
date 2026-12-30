/** For the desk, from Stone Age Gamer: a cartridge stand, a number pad and a headset. By eye from product photos; no picture is used, no lettering, and only what is in the box. */
import { blob, box, cut, cyl, ring, rounded, tube } from '../kit.mjs';
import { lead, oblong, pose, range } from './estarland-gear.mjs';

const g = (id) => `g-stoneagegamer-${id}`;
const { cos, sin, PI } = Math;
const plan = (pts, h, c, at, o) => cut(pts.map(([x, z]) => [x, -z]), h, c, at, { r: [-90, 0, 0], ...o });

/** Humble Bazooka's stand for one Virtual Boy cartridge: a low sloping block with a slot, two shoulders rising behind it. Empty. */
function cartStand() {
  const c = 'f5dc2a', lo = 'd9bf14', W = 2.0;
  /** An outline from the side ([z, y]), `w` along x. */
  const side = (pts, w, at) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], e: 0.012, f: 'satin' });
  return {
    parts: [
      side([[-0.32, 0], [0.4, 0], [0.4, 0.05], [0.2, 0.4], [0.09, 0.4], [0.09, 0.12], [-0.32, 0.12]], W, [0, 0, 0]),
      // The back wall, low in the middle and higher at both ends; the ends of the slot.
      cut([[-W / 2, 0], [W / 2, 0], [W / 2, 0.5], [0.58, 0.5], [0.46, 0.38], [-0.46, 0.38], [-0.58, 0.5], [-W / 2, 0.5]], 0.13, c, [0, 0, -0.255], { e: 0.012, f: 'satin' }), ...[-1, 1].map((s) => box([0.07, 0.4, 0.5, 0.012], c, [s * (W / 2 - 0.035), 0.2, -0.07], { f: 'satin' })),
      box([W - 0.16, 0.012, 0.25, 0.004], lo, [0, 0.124, -0.06], { f: 'matte' }), ...range(5, (i) => box([W + 0.002, 0.004, 0.006, 0.001], lo, [0, 0.12 + i * 0.056, 0.362 - i * 0.032], { f: 'matte' })),
    ],
    view: [-0.5, 0.42],
  };
}

/** 8BitDo's number pad, Fami colours: a cream case on a maroon foot, a dial and three round keys, a dark red-lit window, eighteen keys. */
function numpad() {
  const cream = 'eee7dd', red = '7c2630', U = 0.36, x0 = -1.5 * U, z0 = -0.18, deck = 0.3, key = (x, z, w, d, c) => { const at = [x0 + (x + (w - 1) / 2) * U, deck + 0.09, z0 + (z + (d - 1) / 2) * U]; return [box([w * U - 0.03, 0.12, d * U - 0.03, 0.03], c, at, { f: 'satin' }), box([w * U - 0.1, 0.05, d * U - 0.1, 0.022], c, [at[0], at[1] + 0.065, at[2]], { f: 'satin' })]; };
  const parts = [
    plan(oblong(1.86, 3.1, 0.14), 0.14, red, [0, 0.07, 0], { e: 0.02, f: 'satin' }), plan(oblong(1.9, 3.14, 0.15), 0.2, cream, [0, 0.21, 0], { e: 0.05, f: 'satin' }), plan(oblong(1.5, 1.86, 0.04, [0, -0.54]), 0.012, 'a49c94', [0, deck + 0.008, 0], { e: 0.003, f: 'matte' }),
    // The top row.
    plan(oblong(1.5, 0.34, 0.03, [0, 1.24]), 0.012, 'd9d1c7', [0, deck + 0.008, 0], { e: 0.003, f: 'satin' }), cyl([0.13, 0.14, 0.12, 0.02], '26272c', [x0, deck + 0.07, -1.24], { f: 'satin' }), box([0.05, 0.06, 0.25, 0.012], '3a3c44', [x0, deck + 0.15, -1.24], { f: 'satin' }),
    ...[1, 2, 3].flatMap((i) => [box([0.3, 0.05, 0.3, 0.02], cream, [x0 + i * U, deck + 0.03, -1.24], { f: 'satin' }), cyl([0.11, 0.115, 0.06, 0.012], i === 3 ? 'b32636' : '3a3c44', [x0 + i * U, deck + 0.075, -1.24], { f: 'satin' })]), ...[1, 3].map((i) => cyl([0.012, 0.012, 0.008, 0.002], '3a3c44', [x0 + i * U, deck + 0.004, -1.46])),
    // The window: dark, with three lit eights and two red bars.
    box([1.5, 0.03, 0.46, 0.012], '17181b', [0, deck + 0.014, -0.76], { f: 'gloss' }), ...[-0.94, -0.58].map((z) => box([0.8, 0.006, 0.022, 0.002], 'd8262c', [-0.05, deck + 0.031, z], { f: 'glow' })),
    ...range(3, (i) => { const x = 0.26 + i * 0.17; return [[0, -0.075, 1], [0, 0, 1], [0, 0.075, 1], [-0.045, -0.038], [0.045, -0.038], [-0.045, 0.038], [0.045, 0.038]].map(([a, b, flat]) => box(flat ? [0.07, 0.006, 0.014, 0.002] : [0.014, 0.006, 0.055, 0.002], 'ff3a34', [x + a, deck + 0.031, -0.76 + b], { f: 'glow' })); }).flat(),
    ...range(4, (i) => key(i, 0, 1, 1, red)).flat(), ...[1, 2, 3].flatMap((z) => range(3, (x) => key(x, z, 1, 1, 'f6f0e7')).flat()), ...key(0, 4, 2, 1, 'f6f0e7'), ...key(2, 4, 1, 1, 'f6f0e7'), ...key(3, 1, 1, 1, red), ...key(3, 2, 1, 1, red), ...key(3, 3, 1, 2, red),
    ...[[-0.7, -1.3], [0.7, -1.3], [-0.7, 1.3], [0.7, 1.3]].map(([x, z]) => cyl([0.09, 0.09, 0.03, 0.006], '26272c', [x, -0.008, z], { f: 'rubber' })), box([0.18, 0.06, 0.02, 0.024], '17181b', [0, 0.09, -1.55]),
  ];
  return { parts, view: [-0.42, 0.72] };
}

/** RAGE's XP14: black ear cups with a red line behind the cushions, a padded band lined in red, a short microphone, a lead with its remote. The lead that splits in two lies in front. */
function headset() {
  const c = '26272c', hi = '3a3c44', red = 'd8262c';
  const band = (r, y, from = 0.06) => range(13, (i) => { const a = PI * (from + (1 - 2 * from) * (i / 12)); return [r * cos(a), y + r * 0.94 * sin(a), 0]; });
  const cup = (s) => pose([
    blob([0.36, 0.44, 0.13, 2.6], '1b1c20', [0, 0, -0.17], { f: 'soft' }), ring([0.36, 0.028], red, [0, 0, -0.06], { f: 'satin' }), cut(rounded([[-0.3, -0.36, 0.16], [0.3, -0.36, 0.16], [0.36, 0.1, 0.12], [0.22, 0.46, 0.12], [-0.22, 0.46, 0.12], [-0.36, 0.1, 0.12]]), 0.18, c, [0, 0, 0.05], { e: 0.05, f: 'gloss' }),
    cut(oblong(0.26, 0.42, 0.06), 0.03, hi, [0, -0.02, 0.148], { e: 0.01, f: 'satin' }), ...range(3, (i) => box([0.16, 0.022, 0.014, 0.004], '17181b', [0, 0.3 + i * 0.045, 0.143])),
    // The arm up to the band.
    box([0.24, 0.44, 0.1, 0.04], c, [0, 0.6, 0.02], { f: 'gloss' }),
  ], [0, s * 90, 0], [s * 0.78, 0.5, 0]);
  return {
    parts: [
      ...cup(1), ...cup(-1), tube(band(0.84, 1.18), [0.075, 0.075], c, { w: 2.2, f: 'satin' }), tube(band(0.775, 1.18, 0.16), [0.055, 0.055], '1b1c20', { w: 2.4, f: 'soft' }), ...[-0.13, 0.13].map((z) => tube(band(0.79, 1.18, 0.14).map(([x, y]) => [x, y, z]), [0.014, 0.014], red, { f: 'satin' })),
      tube([[0.9, 0.3, 0.08], [0.92, 0.2, 0.34], [0.84, 0.13, 0.62], [0.66, 0.1, 0.84]], [0.05, 0.045], c, { f: 'satin' }), blob([0.17, 0.06, 0.06, 2.6], '1b1c20', [0.58, 0.1, 0.9], { r: [0, 38, 0], f: 'satin' }), cyl([0.1, 0.1, 0.1, 0.02], hi, [0.92, 0.32, 0.05], { r: [0, 0, 90], f: 'satin' }),
      lead([[0.78, 0.1, -0.02], [0.82, -0.12, 0.02], [1.1, -0.32, 0.1], [1.35, -0.1, 0.12], [1.4, 0.3, 0.1]], c, 0.024), box([0.11, 0.36, 0.08, 0.03], hi, [1.4, 0.48, 0.1], { f: 'satin' }), box([0.03, 0.12, 0.09, 0.01], red, [1.4, 0.5, 0.105]), lead([[1.4, 0.66, 0.1], [1.42, 0.9, 0.08], [1.5, 1.1, 0.06]], c, 0.024),
      cyl([0.045, 0.035, 0.2, 0.01], c, [1.52, 1.2, 0.06], { r: [0, 0, -10], f: 'satin' }), cyl([0.022, 0.022, 0.2, 0.008], 'e0b04a', [1.555, 1.39, 0.06], { r: [0, 0, -10], f: 'metal' }),
      // One socket, two plugs.
      ...pose([cyl([0.05, 0.05, 0.2, 0.01], c, [-0.62, 0, 0], { r: [0, 0, 90], f: 'satin' }), lead([[-0.52, 0, 0], [-0.2, 0.02, 0], [0.0, 0, 0]], c, 0.024), box([0.12, 0.07, 0.08, 0.02], hi, [0.02, 0, 0]), ...[-1, 1].flatMap((s) => [lead([[0.06, s * 0.02, 0], [0.25, s * 0.14, 0], [0.48, s * 0.12, 0]], c, 0.02), cyl([0.04, 0.034, 0.16, 0.01], s < 0 ? c : hi, [0.55, s * 0.12, 0], { r: [0, 0, 90], f: 'satin' }), cyl([0.02, 0.02, 0.16, 0.006], 'e0b04a', [0.7, s * 0.12, 0], { r: [0, 0, 90], f: 'metal' })])], [0, 0, 0], [-0.1, -0.42, 0.3]),
    ],
    view: [-0.5, 0.14],
  };
}

/** Evercade's Activision Collection 2: the white cartridge with its rainbow wave, and its black case with a red spine standing behind. */
function evercade() {
  const W = 1.5, H = 1.34, white = 'f1f2f4', lo = 'd3d6dd', [y0, y1] = [0.36, 1.2], half = 0.68, z = 0.105;
  const wave = (x) => 0.1 * Math.sin((x / half) * 2.3 + 2.6);
  const stripe = (k, c) => { const at = range(17, (i) => -half + (i / 16) * 2 * half), y = (x, n) => Math.max(y0, 0.72 - n * 0.075 + wave(x)); return cut([...at.map((x) => [x, y(x, k + 1)]), ...[...at].reverse().map((x) => [x, y(x, k) + 0.001])], 0.008, c, [0, 0, z + 0.006], { e: 0, f: 'satin' }); };
  const cart = [
    cut(rounded([[-W / 2, 0, 0.03], [W / 2, 0, 0.03], [W / 2, H, 0.05], [-W / 2, H, 0.05]]), 0.2, white, [0, 0, 0], { e: 0.02, f: 'satin' }), ...[-1, 1].map((s) => box([0.05, 0.34, 0.206, 0.01], lo, [s * (W / 2 - 0.03), 0.17, 0], { f: 'satin' })),
    cut(oblong(half * 2, y1 - y0, 0.06, [0, (y0 + y1) / 2]), 0.012, '15161a', [0, 0, z - 0.004], { e: 0.003, f: 'satin' }), cut(rounded([[-half, 1.02], [half, 1.02], [half, y1, 0.06], [-half, y1, 0.06]]), 0.01, 'c4183c', [0, 0, z + 0.002], { e: 0, f: 'satin' }),
    ...['e63a34', 'f28a2c', 'f7d53a', '3fa84a', '2f9fe0'].map((c, k) => stripe(k, c)),
    // The contacts under the foot.
    ...range(10, (i) => box([0.07, 0.02, 0.09, 0.003], 'e0b04a', [-0.5 + i * 0.111, -0.003, 0], { f: 'metal' })),
  ];
  return {
    parts: [
      ...pose(cart, [-6, 0, 0], [0.32, 0.02, 0.4]),
      box([1.56, 2.16, 0.28, 0.03], '17181b', [-0.28, 1.08, -0.3], { f: 'gloss' }), box([0.05, 2.12, 0.286, 0.012], 'c4183c', [-1.045, 1.08, -0.3], { f: 'satin' }), box([1.44, 2.02, 0.012, 0.01], '8f1530', [-0.26, 1.08, -0.157], { f: 'gloss' }), box([1.34, 1.52, 0.012, 0.01], '15161a', [-0.26, 0.86, -0.152], { f: 'gloss' }),
    ],
    view: [0.38, 0.14],
  };
}

/** Retro Frog's stand for a Neo Geo CD pad, black: a trough with a wavy lip in front, a high back, a hook behind for the lead. Empty. */
function padStand() {
  const c = '2f3037', hi = '3a3c44', W = 2.0, wave = range(21, (i) => { const x = -W / 2 + (i / 20) * W; return [x, 0.36 + 0.07 * (Math.abs(x) / (W / 2)) ** 2 - 0.05 * Math.cos((x / (W / 2)) * 3.1)]; });
  return {
    parts: [
      box([W, 0.12, 0.62, 0.03], c, [0, 0.06, 0], { f: 'satin' }), cut([[-W / 2, 0.02], [W / 2, 0.02], ...[...wave].reverse()], 0.09, c, [0, 0, 0.265], { e: 0.014, f: 'satin' }), cut(rounded([[-W / 2, 0.02, 0.02], [W / 2, 0.02, 0.02], [W / 2, 0.68, 0.16], [-W / 2, 0.68, 0.16]]), 0.09, c, [0, 0, -0.265], { r: [-5, 0, 0], e: 0.014, f: 'satin' }),
      ...[-1, 1].map((s) => cut([[-0.31, 0.02], [0.31, 0.02], [0.31, 0.42], [-0.31, 0.6]].map(([q, y]) => [-q, y]).reverse(), 0.09, c, [s * (W / 2 - 0.045), 0, 0], { r: [0, -90, 0], e: 0.012, f: 'satin' })),
      // The foot behind, and the ribbed post the lead winds on.
      box([0.62, 0.14, 0.3, 0.05], c, [0, 0.07, -0.44], { f: 'satin' }), box([0.2, 0.52, 0.11, 0.02], hi, [0, 0.38, -0.5], { f: 'satin' }), ...range(4, (i) => box([0.204, 0.012, 0.114, 0.003], '1b1c20', [0, 0.24 + i * 0.1, -0.5])),
    ],
    view: [-0.6, 0.4],
  };
}

export default { [g('sageveractv2')]: evercade(), [g('sag035959')]: padStand(), [g('sag034643')]: cartStand(), [g('sag8bdkypadfc-ii-2b')]: numpad(), [g('sagheadset-ppp-3c')]: headset() };
