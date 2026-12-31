/** Pads from Videogames New York, measured on the shop's photo; no picture is used, no lettering, no logos. 1 = 100 mm. */
import { box, cut, ring, tube } from '../kit.mjs';
import { proto64 } from './estarland-gear.mjs';
import { dense, disc, F, flat, gem, inset, lighter, oblong, pill, pose, range, recolour, screw, stick } from './retro-fighters.mjs';
import { saturn } from './retro-pads.mjs';
import { doubleShock } from './retro-pads-c.mjs';

const deg = 180 / Math.PI, r4 = (v) => +v.toFixed(4);
/** The photo shows the pad on a slant: turned level, its middle at x 0, its lowest point at 0. */
const level = (x, y) => { const a = 37 / deg, [u, v] = [x - 195, y - 185], k = 0.0040; return [r4((u * Math.cos(a) - v * Math.sin(a)) * k), r4((-u * Math.sin(a) - v * Math.cos(a)) * k + 0.42)]; };

/** The small arcade pad: a waisted bean, a short ball of a stick in a marked dish, four bright buttons in an arc, two slim ones between. */
function neoMini() {
  const P = level, S = P(97, 228), z = F, c = '2c2e33', dark = '141518', edge = '5d6068';
  const line = dense([[55, 152], [85, 128], [118, 105], [150, 78], [178, 55], [210, 36], [245, 27], [285, 30], [318, 42], [343, 65], [357, 95], [358, 128], [343, 158], [315, 178], [283, 197], [262, 218], [250, 245], [233, 275], [205, 302], [170, 320], [130, 327], [90, 320], [55, 300], [30, 270], [20, 235], [25, 200], [38, 172]].map(([x, y]) => P(x, y)));
  const top = P(118, 105), marks = range(8, (i) => { const a = i * 45 + 4, big = i % 2 === 0; const s = big ? 0.026 : 0.017; return cut([[-s, -s * 0.7], [s, -s * 0.7], [0, s]], 0.006, 'aeb2ba', [r4(S[0] + 0.228 * Math.cos(a / deg)), r4(S[1] + 0.228 * Math.sin(a / deg)), z + 0.012], { e: 0.002, r: [0, 0, a - 90] }); });
  return {
    parts: [
      cut(line, 0.2, c, [0, 0, F - 0.1], { e: 0.085, f: 'satin' }), cut(line, 0.2, '3a3950', [0, 0, F - 0.225], { e: 0.085, f: 'satin' }), cut(inset(line, -0.003), 0.012, dark, [0, 0, F - 0.16], { e: 0.003, f: 'matte' }), flat(line, 0.085, c, z - 0.0022),
      disc(S, z + 0.004, 0.275, 0.014, '202226', { f: 'satin' }), ring([0.277, 0.005], edge, [...S, z + 0.006]), ...marks, disc(S, z + 0.012, 0.165, 0.014, dark, { f: 'matte' }), ring([0.166, 0.006], '43464d', [...S, z + 0.018]),
      ...stick(S, z + 0.012, 0.12, { post: '1b1c20', c: '34363c', dish: '2b2d32', rim: '6d717b' }, 0, 0.1),
      ...[[212, 118, 'e2262c', '7c1216'], [258, 145, 'ffd21f', '96780a'], [232, 60, '5fcf2e', '2c6b12'], [288, 92, '1f9be0', '0d4f78']].flatMap(([x, y, a, b]) => gem(P(x, y), 0.083, a, b, { h: 0.062 })),
      ...[[178, 158], [206, 196]].flatMap(([x, y]) => pill([0, 0], 0.142, 0.05, '9ba0a8', dark).map((q) => ({ ...q, at: [P(x, y)[0], P(x, y)[1], q.at[2]], r: [0, 0, 22] }))),
      // Its thin cable leaves the top edge and comes round to its plug.
      box([0.09, 0.05, 0.07, 0.016], dark, [top[0], top[1] + 0.012, 0.03]), tube([[top[0], top[1] + 0.02, 0.03], [top[0] - 0.01, top[1] + 0.14, 0.02], [top[0] - 0.1, top[1] + 0.2, -0.05], [top[0] - 0.2, top[1] + 0.08, -0.18], [top[0] - 0.18, 0.4, -0.3], [-0.2, 0.09, -0.32], [0.0, 0.045, -0.3], [0.12, 0.045, -0.2]], [0.019, 0.019], '26282d', { f: 'rubber' }),
      // A slim oval plug.
      ...pose([box([0.12, 0.07, 0.22, 0.024], '26282d', [0, 0.035, 0]), ...range(3, (i) => box([0.07, 0.006, 0.012, 0.003], '4a4d55', [0, 0.071, 0.03 - i * 0.03])), cut(oblong(0.09, 0.034, 0.0165), 0.09, 'c9ccd4', [0, 0.035, 0.15], { e: 0.004, f: 'metal' }), cut(oblong(0.07, 0.018, 0.0085), 0.004, '17181b', [0, 0.035, 0.1955], { e: 0.001, f: 'matte' })], [0, 40, 0], [0.2, 0.008, -0.12]),
      ...[[60, 200], [330, 90], [140, 290], [230, 60]].flatMap(([x, y]) => screw([...P(x, y), F - 0.322], '0b0c0e', '5b5e67').map((q) => ({ ...q, m: undefined }))),
    ],
    joints: [{ label: 'Tilt the stick', at: [...S, z + 0.02], axis: [1, -0.5, 0], by: 16, press: 1 }], view: [-0.3, 0.2],
  };
}
const light = (m) => ({ ...m, parts: m.parts.map(lighter) });
/** Old Skool's black pad for the PlayStation 4: the red one's shape, in two blacks with lit blue lines. */
const BLACK = { d3122c: '34363c', b30f25: '2b2d32', '7d0a1a': '121316', f04a5e: '5b5e67' };
const shock = (wireless) => light(recolour(doubleShock({ ink: '2f6bff', wireless }), BLACK));
export default {
  'g-videogamesnewyork-ng-sys-conb': light(neoMini()),
  'g-videogamesnewyork-osn64ctr': proto64({ solid: 1, shell: '8f9195', deep: '85878b', core: '55585f', edge: '7f8186', pale: '85878b' }),
  'g-videogamesnewyork-os-7128': saturn({ plate: false }),
  'g-videogamesnewyork-double-shock-4-wired': shock(false),
  'g-videogamesnewyork-double-shock-4-wireless': shock(true),
};
