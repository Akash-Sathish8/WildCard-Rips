/** More small gear from Stone Age Gamer: a cartridge case and a controller hanger. By eye from product photos; no picture is used, and nothing that isn't in the box is shown. */
import { box, cut, cyl, rounded } from '../kit.mjs';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
/** An outline drawn from the side ([z, y]), as long as `w` along x. */
const side = (pts, w, c, at, o = {}) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], ...o });

/** The six-in-one case, frosted clear, stood open and empty: two shallow trays on one hinge, three bays in each, a catch in front. */
function dsCase() {
  const W = 1.96, H = 0.76, D = 0.13, wall = 'dfe5ea', pane = 'cfd7de', edge = 'f3f6f8';
  // One half, drawn as a tray whose open face looks along +z; its hinge edge is at y = 0.
  const half = () => {
    const bay = (W - 0.2) / 3;
    return [
      cut(oblong(W, H, 0.07, [0, H / 2]), 0.02, pane, [0, 0, 0.01], { e: 0.004, f: 'clear' }),
      cut(oblong(W, H, 0.07, [0, H / 2]), D, wall, [0, 0, D / 2], { e: 0.008, f: 'clear', h: [oblong(W - 0.07, H - 0.07, 0.045, [0, H / 2])] }),
      cut(oblong(W + 0.012, H + 0.012, 0.075, [0, H / 2]), 0.012, edge, [0, 0, D], { e: 0.003, f: 'satin', h: [oblong(W - 0.05, H - 0.05, 0.05, [0, H / 2])] }),
      // Between the bays; and the little steps that grip each cartridge.
      ...[-0.5, 0.5].map((k) => box([0.03, H - 0.08, D * 0.7, 0.008], wall, [k * (bay + 0.03), H / 2, D * 0.37], { f: 'satin' })),
      ...[-1, 0, 1].flatMap((k) => [box([0.2, 0.03, D * 0.6, 0.008], edge, [k * (bay + 0.03), 0.075, D * 0.36], { f: 'satin' }), box([0.12, 0.05, D * 0.5, 0.01], edge, [k * (bay + 0.03) - 0.1, H - 0.075, D * 0.32], { f: 'satin' }), cyl([0.075, 0.075, 0.008, 0.002], edge, [k * (bay + 0.03) + 0.15, 0.17, 0.024], { r: [90, 0, 0], f: 'satin' })]),
    ];
  };
  /** Turns a half about the hinge, by `a` degrees round x. */
  const lay = (parts, a, [y, z]) => { const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return parts.map((q) => { const [px, py, pz] = q.at; return { ...q, at: [px, py * c - pz * s + y, py * s + pz * c + z], r: [(q.r?.[0] ?? 0) + a, 0, 0] }; }); };
  return {
    parts: [
      // The lower tray lies on its back, open side up, its hinge edge behind.
      ...half().map((q) => ({ ...q, at: [-q.at[0], q.at[2] + 0.01, q.at[1] - 0.36], r: q.r ? [0, 0, 0] : [-90, 0, 180] })),
      ...lay(half(), -14, [0.16, -0.36]),
      ...[-0.6, 0.6].map((x) => cyl([0.028, 0.028, 0.34, 0.006], edge, [x, 0.145, -0.375], { r: [0, 0, 90], f: 'satin' })),
      ...[-0.45, 0.45].map((x) => box([0.16, 0.07, 0.03, 0.008], edge, [x, 0.12, 0.41], { f: 'satin' })),
    ],
    view: [-0.42, 0.42],
  };
}

/** Retro Frog's hanger for the top of an Xbox Series X, neon green: hooks into the grille behind, a plate down the front, a brace out to a shelf with a turned-up lip. */
function hanger() {
  const c = '3fe03a', lo = '2fbf30', W = 0.62;
  return {
    parts: [
      box([W, 1.0, 0.055, 0.014], c, [0, 0.72, 0], { f: 'satin' }), box([W, 0.055, 0.42, 0.014], c, [0, 1.2, -0.19], { f: 'satin' }),
      ...[-0.09, -0.27].flatMap((z) => range(3, (i) => cyl([0.03, 0.036, 0.12, 0.008], lo, [-0.18 + i * 0.18, 1.12, z], { f: 'satin' }))),
      // The X on its face, in relief.
      ...[45, -45].map((a) => box([0.36, 0.05, 0.02, 0.006], lo, [0, 0.95, 0.032], { r: [0, 0, a], f: 'satin' })),
      // The brace: two cheeks and the slope between them, down to the shelf.
      side([[0.02, 0.7], [0.02, 0.24], [0.42, 0.24]], 0.045, c, [W / 2 - 0.0225, 0, 0], { m: 1, e: 0.008, f: 'satin' }), side([[0.02, 0.73], [0.02, 0.67], [0.4, 0.23], [0.45, 0.25]], W - 0.05, c, [0, 0, 0], { e: 0.006, f: 'satin' }),
      side(rounded([[-0.02, 0.2], [0.8, 0.2, 0.03], [0.86, 0.33, 0.02], [0.81, 0.345, 0.015], [0.765, 0.25, 0.03], [-0.02, 0.25]]), W - 0.06, c, [0, 0, 0], { e: 0.008, f: 'satin' }),
    ],
    view: [-0.75, 0.2],
  };
}

export default { 'g-stoneagegamer-sagxyabdscs-ee-2f': dsCase(), 'g-stoneagegamer-sag0335961': hanger() };
