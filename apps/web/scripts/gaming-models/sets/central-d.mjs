/** Central Computers, fourth batch: large cloth mats, a hard mat and a webcam. By eye from the shop's photos; no picture is used, no lettering, no logos. */
import { artisan, threads } from './central-a.mjs';
import { brio305 } from './colamco-c.mjs';
import gear from './gear.mjs';
import { rolled } from './mc-mice-pads.mjs';

const id = (k) => `g-centralcomputer-${k}`, XXL = { w: 5, d: 4.9 };
export default {
  [id('fx-k83-sf-xxl-b')]: artisan({ ...XXL, top: '2b2a27', hem: '181715', turns: 0.8, weave: (room, y) => [...threads('393834', 20, 3)(room, y), ...threads('393834', 20, -3)(room, y)] }),
  [id('fx-zr-sf-xxl-d')]: artisan({ ...XXL, top: 'e07c34', hem: 'f07a10', weave: threads('e6853e', 34, 0) }),
  [id('943-000790')]: gear['g-logitech-943-000790'],
  [id('956-000148')]: { parts: rolled({ w: 7, d: 3, t: 0.03, r: 0.16, turns: 0.7, R: 0.42, side: 1, top: '7f90cf', base: '1f2024', hem: '6a5fb4' }), view: [-0.4, 0.8] },
  [id('960-001497')]: brio305(),
};
