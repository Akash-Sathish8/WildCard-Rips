/** More SteelSeries: mice, black headsets, pads in their true sizes. By eye from the maker's photos; no picture is used, no logos. */
import { box, tube } from '../kit.mjs';
import { mat } from './gear.mjs';
import microAudio from './mc-audio-keys.mjs';
import { aerox3, novaWhite, recolour, rival3, rolled } from './steel-stoneage.mjs';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const FLAT = [-0.4, 0.88];

/* ---------- Mice. ---------- */
/** The open shell in black, its light going from orange at the tail to blue at the buttons. */
const ONYX = { f3f4f6: '303238', e6e8ec: '1d1e22', a3a8b0: '0c0d10', '34363c': '4a4d55', '43d0c8': '4a5cf0', '45b0ee': '8a4cf0', '7a86f5': 'e03cd8', d06cf5: 'ff4a86', e86cf0: 'ff7a3a', '5a62e8': 'f03cb0' };
/** Aerox 5: the same net, its light yellow, green and blue. */
const FIVE = { ...ONYX, '43d0c8': '3a8cf0', '45b0ee': '2fc0d8', '7a86f5': '2fd88a', d06cf5: '6fe04a', e86cf0: 'b8e83a', '5a62e8': '2fd0a0' };
const open = (map, o) => { const m = aerox3(o); return { ...m, parts: recolour(m.parts, map) }; };
/** Wireless: no cable and no light at its foot, which is tinted clear; an amber light by the wheel, and its receiver beside it. */
const free = (c, { line, key, foot, tyre, top }) => {
  const m = rival3(false, { colours: [c, line, key, tyre, c, c, top], wire: false, lamp: 'ff9a4a', foot: [foot] });
  return { ...m, parts: [...m.parts, box([0.15, 0.07, 0.1, 0.014], c, [0.56, 0.036, -0.32], { r: [0, -20, 0], f: 'satin' }), box([0.12, 0.045, 0.14, 0.006], 'c9ccd4', [0.519, 0.036, -0.208], { r: [0, -20, 0], f: 'metal' }), ...[-1, 1].map((s) => box([0.022, 0.004, 0.022, 0.001], '3a3c42', [0.516 + s * 0.028, 0.0595, -0.2 + s * 0.01], { r: [0, -20, 0] }))] };
};

/* ---------- Headsets: the black Nova 1, with the zigzags of its strap in blue or green. ---------- */
const nova = (c, c2) => {
  const N = microAudio['g-microcenter-651281'], strap = novaWhite().parts[8].p;
  // The strap's inner line: the half of its outline nearer the head.
  const half = strap.length / 2, a = strap.slice(0, half), b = strap.slice(half).reverse(), far = (l) => Math.hypot(l[Math.floor(half / 2)][0], l[Math.floor(half / 2)][1] - 0.9), inner = far(a) < far(b) ? a : b, n = inner.length;
  const at = (u) => { const k = u * (n - 1), i = Math.min(n - 2, Math.floor(k)), f = k - i; return inner[i].map((v, q) => v + (inner[i + 1][q] - v) * f); };
  const zig = range(9, (row) => tube(range(29, (i) => { const [x, y] = at(0.06 + (i / 28) * 0.88), z = -0.12 + row * 0.03 + (i % 4 < 2 ? 1 : -1) * 0.013 * (i % 2 ? 1 : 0.4); return [x * 0.996, y - 0.002, Math.max(-0.14, Math.min(0.14, z))]; }), [0.0065, 0.0065], row % 3 ? c : c2, { f: 'matte' }));
  return { ...N, parts: [...N.parts, ...zig, box([0.034, 0.1, 0.03, 0.012], '4a4d55', [0.6, 0.62, -0.385], { r: [22, 0, 0], f: 'satin' }), box([0.01, 0.075, 0.012, 0.004], 'e8503c', [0.583, 0.625, -0.393], { r: [22, 0, 0], f: 'glow' })] };
};

/* ---------- Pads. 1 = 100 mm. ---------- */
const DARK = { top: '2b2d32', base: '1b1c20' };
/** 490 by 420, stitched, a coloured tab out of its right side by the far corner. */
const performance = (tab, hi) => ({ parts: [
  ...rolled({ w: 4.9, d: 4.2, t: 0.042, r: 0.16, turns: 0.3, R: 0.6, side: -1, hem: '43464d', top: '2a2c31', base: '1b1c20', wide: 0.05 }),
  box([0.2, 0.014, 0.42, 0.005], tab, [2.5, 0.024, -1.45], { f: 'satin' }), box([0.02, 0.018, 0.34, 0.004], hi, [2.55, 0.024, -1.45], { f: 'matte' }),
], view: [-0.4, 0.8] });
const wide = (tab, hi) => ({ parts: [
  ...rolled({ w: 9, d: 4, t: 0.042, r: 0.14, turns: 0.8, R: 0.42, side: -1, hem: '4a4d54', top: '2a2c31', base: '1b1c20', wide: 0.06 }),
  box([0.2, 0.014, 0.42, 0.005], tab, [4.55, 0.024, -1.4], { f: 'satin' }), box([0.02, 0.018, 0.34, 0.004], hi, [4.6, 0.024, -1.4], { f: 'matte' }),
], view: [-0.4, 0.8] });
const curl = (o) => ({ parts: mat({ L: 1.7, rise: 0.62, power: 2.2, ...o }), view: FLAT });
const roll = (o) => ({ parts: rolled(o), view: [-0.4, 0.8] });

const G = (id) => `g-steelseries-${id}`;
export default {
  [G('62611')]: open(ONYX), [G('62401')]: open(FIVE, { five: true }),
  [G('62690')]: free('43a5c0', { line: '24738b', key: '338ba6', foot: '6fb9cc', tyre: '7a858e', top: '52b4cc' }), [G('62689')]: free('9486c6', { line: '5f5194', key: '7a6cb0', foot: 'b3a9d8', tyre: '8a859e', top: 'a296d0' }),
  [G('62687')]: free('2b2d32', { line: '08080a', key: '4d5058', foot: '3a3d44', tyre: '565a62', top: '3a3d44' }),
  [G('62513')]: rival3(true, { colours: ['26272c', '08080a', '8b8f98', '4d5058', '2a2b30', '3a3d44', '3a3d44'], lamp: '08080a', foot: ['ff8a3a', 'ff5a8a', 'c04cf0', '5a6cf5', '3ab4f0', '3fe0c0'], ridges: false }),
  [G('61611')]: nova('2458b8', '3f86e8'), [G('61616')]: nova('2f8a34', '58c044'),
  [G('63430')]: performance('f03a9c', 'ff9ad0'), [G('63434')]: performance('e8c81e', 'fff08a'),
  [G('63008')]: curl({ w: 4.5, d: 4, t: 0.06, r: 0.24, ...DARK }), [G('67502')]: curl({ w: 4.5, d: 4, t: 0.06, r: 0.24, top: 'cc1a60', base: '202125' }),
  [G('67504')]: roll({ w: 9, d: 4, t: 0.05, r: 0.14, turns: 1.5, R: 0.56, side: 1, top: 'dedfe1', base: '202125' }),
  [G('63429')]: roll({ w: 9, d: 4, t: 0.03, r: 0.16, turns: 1.1, R: 0.46, side: -1, ...DARK }), [G('63843')]: roll({ w: 12.2, d: 5.9, t: 0.035, r: 0.18, turns: 1.6, R: 0.62, side: 1, ...DARK }),
  [G('63462')]: curl({ w: 4.5, d: 4, t: 0.025, r: 0.34, top: '62b0c8', base: '43808f' }),
  // The desk-wide ones: 900 by 400, the same tab. The medium: 320 by 270, 6 mm thick.
  [G('63435')]: wide('e8c81e', 'fff08a'), [G('5707119057035')]: wide('f03a9c', 'ff9ad0'), [G('63432')]: performance('1fa98c', '7fe0c8'),
  [G('63836')]: curl({ w: 3.2, d: 2.7, t: 0.06, r: 0.24, ...DARK }), [G('67503')]: curl({ w: 4.5, d: 4, t: 0.06, r: 0.24, top: 'dedfe1', base: '202125' }), [G('67505')]: roll({ w: 9, d: 4, t: 0.05, r: 0.14, turns: 1.5, R: 0.56, side: 1, top: 'cc1a60', base: '202125' }),
};
