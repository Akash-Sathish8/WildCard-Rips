/** Small retro gear from Stone Age Gamer: a memory card and two clip-in lights. By eye from product photos; no picture or lettering is used. */
import { blob, box, cut, cyl, FACE, rounded, tube } from '../kit.mjs';

const { cos, sin, PI } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);

/** XYAB's PlayStation memory card, white: a flat upper half with an arrow and two pin holes, a round-cornered grip below with ribs at its sides. Standing, face forward. */
function psCard() {
  const c = 'eef0f3', lo = 'dfe2e7', line = 'c3c8d0', dark = '8d949f', W = 1.24, H = 1.7, D = 0.2;
  const body = rounded([[-W / 2 + 0.03, 0, 0.2], [W / 2 - 0.03, 0, 0.2], [W / 2 - 0.03, 0.86, 0.02], [W / 2, 0.9, 0.02], [W / 2, H, 0.05], [-W / 2, H, 0.05], [-W / 2, 0.9, 0.02], [-W / 2 + 0.03, 0.86, 0.02]]);
  return {
    parts: [
      cut(body, D, c, [0, 0.03, 0], { e: 0.022, f: 'satin' }),
      // The grip's raised face, the seam over it, and the ribs a thumb and finger hold.
      cut(oblong(W - 0.2, 0.72, 0.06, [0, 0.45]), 0.03, lo, [0, 0.03, D / 2 + 0.006], { e: 0.008, f: 'satin' }), box([W - 0.08, 0.014, 0.01, 0.003], line, [0, 0.905, D / 2 + 0.002]),
      ...range(6, (i) => box([0.03, 0.05, D * 0.8, 0.012], lo, [W / 2 - 0.022, 0.32 + i * 0.088, 0], { m: 1, f: 'satin' })),
      // The sunk panel above, the arrow that shows which way it goes in, and the pin holes.
      cut(oblong(W - 0.18, 0.56, 0.03, [0, 1.25]), 0.008, 'f7f8fa', [0, 0.03, D / 2 + 0.002], { e: 0.002, f: 'satin' }),
      cut([[-0.09, 1.585], [0.09, 1.585], [0, 1.65]], 0.012, line, [0, 0.03, D / 2 + 0.002]), cyl([0.026, 0.026, 0.012, 0.003], dark, [W / 2 - 0.1, 1.62, D / 2 + 0.001], { m: 1, r: FACE }),
      // The slot in its top edge, with the contacts inside.
      box([W - 0.3, 0.012, 0.09, 0.004], '4b5058', [0, H + 0.03, 0]), ...range(8, (i) => box([0.06, 0.008, 0.05, 0.002], 'd8b45a', [-0.36 + i * 0.103, H + 0.037, 0], { f: 'metal' })),
      box([W - 0.14, H - 0.24, 0.012, 0.005], lo, [0, 0.03 + H / 2 + 0.04, -D / 2 - 0.004], { f: 'satin' }),
    ],
    view: [-0.45, 0.16],
  };
}

/** Old Skool's Worm Light: a plug, a coiled clear lead that stands and bends, and a pod with the lamp under its nose. */
function wormLight(tint, deep) {
  const turns = 7, R = 0.15, y0 = 0.3, y1 = 1.32, clear = 'dfe3ec';
  const coil = range(turns * 14 + 1, (i) => { const a = (i / 14) * 2 * PI, k = i / (turns * 14); return [-0.5 + R * cos(a), y0 + (y1 - y0) * k, R * sin(a)]; });
  const start = coil[0], end = coil.at(-1);
  return {
    parts: [
      tube(coil, [0.034, 0.034], clear, { f: 'gloss' }),
      // Down to the plug, up to the pod.
      tube([start, [-0.36, 0.19, 0.01], [-0.28, 0.14, 0], [-0.14, 0.12, 0]], [0.034, 0.036], clear, { f: 'gloss' }),
      tube([end, [-0.34, 1.43, 0.01], [-0.1, 1.53, 0], [0.2, 1.63, 0]], [0.034, 0.034], clear, { f: 'gloss' }),
      // The plug: a ribbed sleeve, the grip, and the metal end.
      ...range(5, (i) => cyl([0.062 + i * 0.006, 0.062 + i * 0.006, 0.026, 0.006], tint, [-0.13 + i * 0.04, 0.12, 0], { r: [0, 0, 90], f: 'gloss' })),
      box([0.34, 0.17, 0.15, 0.03], tint, [0.23, 0.12, 0], { f: 'gloss' }), box([0.2, 0.012, 0.09, 0.004], deep, [0.23, 0.206, 0]), box([0.16, 0.13, 0.115, 0.014], 'c3c7cf', [0.46, 0.12, 0], { f: 'metal' }), box([0.012, 0.08, 0.07, 0.003], '2c2f36', [0.541, 0.12, 0]),
      // The pod: a drop of clear colour, a fin along its back, the lamp in a white cup below.
      blob([0.29, 0.135, 0.15, 2.2], tint, [0.42, 1.68, 0], { r: [0, 0, 8], f: 'gloss' }), blob([0.13, 0.06, 0.05, 2.4], deep, [0.4, 1.81, 0], { r: [0, 0, 8], f: 'gloss' }),
      cyl([0.085, 0.07, 0.06, 0.012], 'f2f4f8', [0.52, 1.57, 0], { r: [0, 0, 8], f: 'gloss' }), blob([0.05, 0.035, 0.05], 'fff6d0', [0.525, 1.535, 0], { f: 'glow' }),
    ],
    view: [-0.3, 0.14],
  };
}

export default {
  'g-stoneagegamer-sagps1memxyab-rr-2n': psCard(),
  'g-stoneagegamer-sag0wrmltgba': wormLight('24b67c', '178a5b'),
  'g-stoneagegamer-sag0wrmltgbc': wormLight('2fbf5a', '1b8a3c'),
};
