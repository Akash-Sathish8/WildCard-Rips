/** Retro Frog's console stands, from Stone Age Gamer. By eye from the maker's photos; no picture is used, and only what is in the box is shown. */
import { cut, cyl, box, rounded } from '../kit.mjs';

const { cos, sin, PI } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** An outline drawn from the side ([z, y]), as long as `w` along x. */
const side = (pts, w, c, at, o = {}) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], ...o });
/** An outline drawn from above ([x, z]), `d` high. */
const plan = (pts, d, c, at, { h, ...o } = {}) => cut(pts.map(([x, z]) => [x, -z]), d, c, at, { r: [-90, 0, 0], ...(h ? { h: h.map((l) => l.map(([x, z]) => [x, -z])) } : {}), ...o });
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
const round = (r, n = 40) => range(n, (i) => [r * cos((i / n) * 2 * PI), r * sin((i / n) * 2 * PI)]);

/** PlayStation 2, original size, Digital Blue: a plate with a pill cut through it, and two walls that swell out into it: a low hump in front, a dip, a tall point behind. */
function ps2Stand() {
  const c = '1f9be6', lo = '1a86c9', D = 1.5, wx = 0.335;
  const wall = rounded([[-D / 2 + 0.03, 0.03], [D / 2 - 0.05, 0.03], [D / 2 - 0.05, 0.44, 0.07], [D / 2 - 0.22, 0.44, 0.08], [D / 2 - 0.33, 0.27, 0.09], [-0.3, 0.27, 0.16], [-0.56, 0.72, 0.03], [-D / 2 + 0.03, 0.72, 0.03]]);
  // The swell outside each wall, a quarter circle in section, up to just under the dip.
  const R = 0.2, swell = [[0, 0], [R, 0], ...range(10, (i) => { const a = (i / 9) * (PI / 2); return [R - R * sin(a), R - R * cos(a)]; })];
  return {
    parts: [
      plan(oblong(1.12, D, 0.07), 0.065, c, [0, 0.0425, 0], { e: 0.012, f: 'satin', h: [oblong(0.4, 1.0, 0.19, [0, -0.02])] }),
      side(wall, 0.055, c, [wx, 0.02, 0], { m: 1, e: 0.01, f: 'satin' }),
      ...[1, -1].map((s) => cut(swell.map(([a, b]) => [s * a, b]), D - 0.1, c, [s * (wx + 0.022), 0.07, 0], { e: 0.004, f: 'satin' })),
      // The step inside each wall that the console's edge sits against.
      box([0.02, 0.05, D - 0.16, 0.006], lo, [wx - 0.034, 0.095, 0], { m: 1, f: 'satin' }),
      ...[-0.46, 0.46].flatMap((x) => [-0.63, 0.63].map((z) => cyl([0.05, 0.055, 0.02, 0.005], '3a3c42', [x, 0.004, z], { f: 'rubber' }))),
    ],
    view: [-0.62, 0.55],
  };
}

/** RetroTINK 5X Pro, Galaxy Black: a plate, a deep cup with one round end, the remote's box joined to its front, a cable saddle behind; its strap lies beside it. */
function tinkStand() {
  const c = '2f3138', hi = '3b3d46', deep = '17181c', L = 1.12, W = 0.46;
  const cup = (g) => { const h = W / 2 + g; return [[-L / 2 - g, -h], [L / 2 - W / 2, -h], ...range(17, (i) => { const a = -PI / 2 + ((i + 1) / 18) * PI; return [L / 2 - W / 2 + h * cos(a), h * sin(a)]; }), [L / 2 - W / 2, h], [-L / 2 - g, h]]; };
  const at = [0, 0, -0.06], put = (y) => [at[0], y, at[2]];
  const remote = (g) => oblong(0.5 + 2 * g, 0.22 + 2 * g, 0.03, [0, 0]);
  const rz = at[2] + W / 2 + 0.05 + 0.14;
  return {
    parts: [
      plan(oblong(1.5, 1.0, 0.09), 0.06, c, [0, 0.05, 0.02], { e: 0.014, f: 'satin' }),
      plan(cup(0.05), 0.3, c, put(0.22), { e: 0.008, f: 'satin', h: [cup(0)] }), plan(cup(-0.005), 0.012, deep, put(0.086), { f: 'matte' }),
      // The cup's foot spreads into the plate.
      ...range(6, (i) => { const a = ((i + 0.5) / 6) * (PI / 2); return plan(cup(0.05 + 0.075 * (1 - sin(a))), 0.0145, i % 2 ? c : hi, put(0.086 + 0.075 * (1 - cos(a))), { f: 'satin', h: [cup(0.01)] }); }),
      plan(remote(0.035), 0.32, c, [0.02, 0.23, rz], { e: 0.008, f: 'satin', h: [remote(0)] }), plan(remote(-0.004), 0.012, deep, [0.02, 0.086, rz], { f: 'matte' }),
      ...[-0.13, 0, 0.13].map((x) => box([0.018, 0.27, 0.02, 0.006], hi, [0.02 + x, 0.23, rz - 0.103], { f: 'satin' })),
      // The saddle for the cable: a low bridge on two feet.
      box([0.05, 0.05, 0.06, 0.012], c, [0.12, 0.1, -0.44], { m: 1, f: 'satin' }), box([0.3, 0.025, 0.06, 0.01], hi, [0, 0.135, -0.44], { f: 'satin' }),
      // The strap, curled on its edge.
      plan(round(0.2), 0.12, '1d1e22', [1.02, 0.08, 0.26], { e: 0.003, f: 'cloth', h: [round(0.186)] }), box([0.09, 0.112, 0.012, 0.004], '34363d', [1.02, 0.08, 0.468], { f: 'cloth' }),
      ...[-0.62, 0.62].flatMap((x) => [-0.36, 0.4].map((z) => cyl([0.05, 0.055, 0.02, 0.005], '3a3c42', [x, 0.01, z], { f: 'rubber' }))),
    ],
    view: [0.5, 0.55],
  };
}

export default { 'g-stoneagegamer-sag034466': ps2Stand(), 'g-stoneagegamer-sag034468': tinkStand() };
