/** Other colours of Stone Age Gamer products that already have a model: the same shapes, coloured after the store's photos. */
import desk from './retro-desk.mjs';
import frog from './retro-frog.mjs';
import { captain } from './estarland-gear.mjs';
import { brawler, lighter, recolour } from './retro-fighters.mjs';
import pads from './retro-pads.mjs';
import padsB, { admiral, gcPad, legacy16, moon, origin8 } from './retro-pads-b.mjs';
import padsC, { NSO, saturnPro } from './retro-pads-c.mjs';
import clips from './clips-stands.mjs';
import small from './retro-small.mjs';
import smallB from './retro-small-b.mjs';
import steel from './steel-stoneage.mjs';
import xbox from './xbox-retro-pads.mjs';

const g = (id) => `g-stoneagegamer-${id}`;
const all = { ...clips, ...small, ...smallB, ...frog, ...desk, ...steel, ...pads, ...padsB, ...padsC, ...xbox };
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

/** Thin plates as cut shapes, as in the sets these come from. */
const light = (m) => ({ ...m, parts: m.parts.map(lighter) });
const PADS = { h: '3f424b' }, dark = '2b2d33';
/** See-through teal: Retro Fighters' "Blue". */
const TEAL = { clear: 1, litF: 'satin', skin: '1fa3a8', deep: '0c4f55', mid: '11777c', lit: '1a9094', board: '0c4045', chip: '10181a', wire: '2b5f63', glint: '4fc9cc', edge: '3fb5b8', line: '08393d', collar: '14858a', gate: 'd5d8df', gateIn: '4a4d55', post: '7b7f88', cap: '9b9ea3', capHi: 'c9ccd2', pad: NSO.pad, small: '4a4d55', bump: '3f4a4e', bumpHi: '7b8488', well: '08282b', bay: '11666a' };
const PALE = { ...NSO, shell: 'eceef1', back: 'dfe1e5', dish: 'e2e4e8', edge: 'ffffff', line: 'a9acb4', fold: 'ffffff', gate: 'dfe1e5', gateIn: 'b9bcc4', post: 'c9ccd2', cap: 'f1f2f4', capHi: 'ffffff', small: 'dcdee3', bump: 'e2e4e8', bumpHi: 'ffffff', pad: { well: 'a9acb4', c: 'e6e8ec', mid: 'b3b6be' } };
/** The white one is white all over, its keys too. */
const allWhite = (m) => recolour(m, { f7cf34: 'eceef1', a8861a: 'a9acb4', e63a3c: 'eceef1', '8c1a1e': 'a9acb4', '1f9a55': 'eceef1', '0f5a30': 'a9acb4', '2f63d0': 'eceef1', '183a86': 'a9acb4' });

export default {
  [g('sag0cptnpls-red')]: captain({ clear: 1, shell: 'd8222c', deep: '7a1016', core: '4a0a0e', edge: 'a81a22', pale: PADS.h, dpad: 'ff3b38', keys: [dark, 'd9dbe2', 'd9dbe2', dark] }),
  [g('sag0cptnpls-purple')]: captain({ clear: 1, shell: '6a2f9c', deep: '35144f', core: '1f0b30', edge: '4f2276', pale: PADS.h, dpad: '8a4fe0', keys: ['ff5af0', dark, dark, 'ff5af0'] }),
  [g('sag0033116-purple')]: captain({ clear: 1, shell: 'a65fb0', deep: '6b3476', core: '4a2152', edge: '8a4a94', pale: '4a4d57' }),
  [g('sag0033116-turquoise')]: captain({ clear: 1, shell: '1fb0b4', deep: '0f7478', core: '0a4f52', edge: '178f94', pale: '4a4d57' }),
  [g('sag0033602-indigo')]: like('sag0033602', { '2b2c32': '2c3180', '17181b': '1a1d52', c9ccd6: '3a3f96', b9c4e2: 'e2e4ea' }),
  [g('sagorigin8-red')]: origin8({ c: 'c8432f', lo: '94301f', k: dark, keys: '26282d', small: 'c8432f', face: '3a3b40', pad: 'b9bdc8' }),
  [g('sag0033244-purple')]: admiral({ c: 'b48cc4', clear: '8a6499' }),
  [g('sagflcngcw-black')]: gcPad({ c: '3a3c42', deep: '1b1c20', air: 1, stickC: '6b6e78' }),
  [g('rfb64btnso-white')]: light(allWhite(brawler(PALE, { wired: false, alone: true }))), [g('rfb64btnso-blue')]: light(brawler(TEAL, { wired: false, alone: true })),
  [g('sagssproctrl-white')]: light(saturnPro({ c: 'eef0f3', back: 'dfe1e5', edge: 'c3c6cc', line: 'a3a6ae', plate: 'b3b6be', top: '9b9ea6', low: ['2fae5a', 'f2c02e', '3a4cc8'], start: 'd03a78', bump: 'e2e4e8', bump2: 'd3d6dc', rim: 'c3c6cc' })),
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
