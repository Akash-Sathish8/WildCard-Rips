/** Other colours of Stone Age Gamer products that already have a model: the same shapes, coloured after the store's photos. */
import desk from './retro-desk.mjs';
import frog from './retro-frog.mjs';
import { recolour } from './retro-fighters.mjs';
import pads from './retro-pads.mjs';
import { gcPad, legacy16, moon } from './retro-pads-b.mjs';
import padsC from './retro-pads-c.mjs';
import clips from './clips-stands.mjs';
import small from './retro-small.mjs';
import smallB from './retro-small-b.mjs';
import steel from './steel-stoneage.mjs';
import xbox from './xbox-retro-pads.mjs';

const g = (id) => `g-stoneagegamer-${id}`;
const all = { ...clips, ...small, ...smallB, ...frog, ...desk, ...steel, ...pads, ...padsC, ...xbox };
/** The model of `id` with the colours in `to` swapped. */
const like = (id, to) => recolour(all[g(id)], to);
/** The model of `id` with every colour put through `f` ([r, g, b] to the same, or nothing to keep it). */
const through = (id, f) => {
  const m = all[g(id)];
  return { ...m, parts: m.parts.map((q) => { const v = f([0, 2, 4].map((i) => parseInt(q.c.slice(i, i + 2), 16)), q); return v ? { ...q, c: v.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('') } : q; }) };
};
const boy = (c, line) => like('sag034643', { f5dc2a: c, d9bf14: line });
const boxed = (c, line) => like('sag034642-ub-2', { f2dc12: c, cdb70a: line });
/** The Xbox pad's greens as another colour; its round jewel and the A key stay green. */
const warden = (to) => through('sag013500', (v, { c }) => (v[1] - v[2] > 14 && v[1] >= v[0] && !['a4dc3c', '3fae3c'].includes(c) ? to(v) : undefined));

export default {
  [g('sag034643-red')]: boy('e2262e', 'b3161d'), [g('sag034643-blue')]: boy('2f8fe6', '1c6cb8'),
  [g('sag034642-red')]: boxed('e2262e', 'b3161d'), [g('sag034642-black')]: boxed('2f3037', '1b1c20'),
  [g('sag034497-black')]: like('sag034497-uc-3r', { e9eaeb: '2f3037', c9ccd0: '1d1e22', '3a3c42': '0c0d0f' }),
  [g('sag0335961-black')]: like('sag0335961', { '3fe03a': '2f3037', '2fbf30': '1d1e22' }),
  [g('sag035959-red')]: like('sag035959', { '2f3037': 'e8343c', '1b1c20': 'b01c24', '3a3c44': 'f2555c' }),
  [g('sag0wrmltgba-clear')]: like('sag0wrmltgba', { '24b67c': 'e6e4ee', '178a5b': 'b9b7c6' }), [g('sag0wrmltgba-purple')]: like('sag0wrmltgba', { '24b67c': '8d62b8', '178a5b': '64418a' }),
  [g('sag0wrmltgbc-clear')]: like('sag0wrmltgbc', { '2fbf5a': 'e6e4ee', '1b8a3c': 'b9b7c6' }),
  [g('sagsggn6-space')]: like('sagsggn6', { '1fc98a': '5b6462', '0c6b4a': '1d2422', '128a5e': '2a3331', '0a4f38': '0f5a44' }),
  [g('sag00312sg-blue')]: moon({ c: '2f8ff0', clear: ['0f5fae', '1583c8', '0d7f9e'], field: 'moon', well: '14365e', small: '5b5f6a' }),
  [g('sag00312sg-red')]: moon({ c: 'f03038', clear: ['a3121a', 'c41d25', '6e0b11'], field: 'moon', well: '5a0c12', small: '5b5f6a' }),
  // Dark plastic to white; the metal, the lamp and the holes stay.
  [g('sag0wiicproxyab-white')]: through('sag0wiicproxyab', (v, { c, f }) => (f === 'metal' || c === '08090b' || c === '4aa8ff' ? undefined : v.map(() => 250 - ((v[0] + v[1] + v[2]) / 3) * 0.55))),
  [g('sag00375usb-black')]: legacy16({ c: '2b2a2d', seam: '4a4950', key: 'a9abb3', pad: '6b6d75', dish: '3f3e43', band: '3a393e', pill: '85878f' }),
  [g('saglegacygc-black')]: like('saglegacygc', { '4b46a8': '2f3036', '37338a': '1d1e22', '6a5fe0': '5b5e68' }),
  [g('sag012017-orange')]: gcPad({ c: 'f58a1f', deep: 'b85e0c' }), [g('sag012017-red')]: gcPad({ c: 'dc2c36', deep: '4a3fc0' }),
  [g('sag013500-blue')]: warden(([r, gr, b]) => [b * 0.6, r * 0.42, gr * 1.02]), [g('sag013500-black')]: warden(([, gr]) => [gr * 0.42, gr * 0.43, gr * 0.47]),
};
