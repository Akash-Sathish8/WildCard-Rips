/** Hyperkin's ten-game storage stands, two in each pack: smoke-clear trays, shown empty as they come. By eye from the maker's photos; no picture is used. */
import { box } from '../kit.mjs';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const SMOKE = '4a5356', RIM = '6d777a', FLOOR = '353c3f';
/** One tray `W` across and `L` long: four walls, a floor, and nine ribs that part its ten slots. */
function tray(W, L, [x, y, z]) {
  const H = 0.36, t = 0.028, o = { f: 'clear' }, step = (L - t) / 10;
  return [
    box([W, 0.03, L, 0.008], FLOOR, [x, y + 0.015, z], o),
    ...[-1, 1].flatMap((s) => [
      box([t, H - 0.03, L, 0.008], SMOKE, [x + s * (W / 2 - t / 2), y + 0.03 + (H - 0.03) / 2, z], o), box([t + 0.004, 0.012, L + 0.002, 0.004], RIM, [x + s * (W / 2 - t / 2), y + H, z], { f: 'gloss' }),
      box([W - 2 * t, H - 0.03, t, 0.008], SMOKE, [x, y + 0.03 + (H - 0.03) / 2, z + s * (L / 2 - t / 2)], o), box([W - 2 * t, 0.012, t + 0.004, 0.004], RIM, [x, y + H, z + s * (L / 2 - t / 2)], { f: 'gloss' }),
    ]),
    // Each rib is low across the middle and rises to the rim at both walls, where it holds a cartridge's edges.
    ...range(9, (i) => z - L / 2 + t / 2 + (i + 1) * step).flatMap((at) => [
      box([W - 2 * t, 0.13, 0.016, 0.004], SMOKE, [x, y + 0.095, at], o), box([W - 2 * t, 0.008, 0.018, 0.003], RIM, [x, y + 0.163, at], { f: 'gloss' }),
      ...[-1, 1].flatMap((s) => [box([0.12, H - 0.05, 0.016, 0.004], SMOKE, [x + s * (W / 2 - t - 0.06), y + 0.03 + (H - 0.05) / 2, at], o), box([0.12, 0.008, 0.018, 0.003], RIM, [x + s * (W / 2 - t - 0.06), y + H - 0.018, at], { f: 'gloss' })]),
    ]),
  ];
}
/** The pair, one stood partly on the other. */
const pair = (W, L) => ({ parts: [...tray(W, L, [0.24, 0, 0.32]), ...tray(W, L, [-0.24, 0.375, -0.32])], view: [-0.6, 0.62] });

export default {
  'g-stoneagegamer-sagsnes10stand-ll-bck3': pair(1.36, 1.95),
  'g-stoneagegamer-sagn64stand10-mm-bck3': pair(1.16, 1.86),
};
