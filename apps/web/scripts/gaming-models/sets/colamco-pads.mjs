/** Colamco: Logitech's two pads for the PC. Measured on the shop's photos; no picture is used, no lettering, no logos. 1 = 100 mm. */
import { blob, box, cut, cyl, FACE, ring, tube, turn } from '../kit.mjs';
import { cross, disc, even, four, lean, oblong, stick } from './indie-a.mjs';

function logi({ c, hub, dark, line, lamp, wired }) {
  const z = 0.15, S = [0.232, 0.336], face = { r: FACE };
  const half = [[0, 0.82], [0.17, 0.822], [0.28, 0.9], [0.4, 0.945], [0.56, 0.94], [0.68, 0.86], [0.75, 0.7], [0.785, 0.5], [0.8, 0.28], [0.765, 0.1], [0.65, 0], [0.53, 0.04], [0.43, 0.18], [0.3, 0.262], [0, 0.272]];
  const under = half.map(([x, y]) => [x * 0.985, 0.46 + (y - 0.46) * 0.985]);
  return {
    parts: [
      cut(even(half), 0.2, c, [0, 0, z - 0.1], { o: 1, e: 0.05, f: 'satin' }), cut(even(under), 0.2, dark, [0, 0, -0.1], { o: 1, e: 0.055, f: 'satin' }),
      // The grips: dark rubber that climbs over the outer edge, deep at the back.
      blob([0.135, 0.36, 0.18, 2.3, 1.3, 1.2], dark, [0.64, 0.34, -0.1], { r: [0, 0, 10], m: 1, f: 'rubber' }), blob([0.05, 0.3, 0.16, 2.4], dark, [0.768, 0.3, 0], { r: [0, 0, 4], m: 1, f: 'rubber' }),
      // The raised round decks of the cross and the four buttons, and the collars of the sticks.
      ...[-0.45, 0.457].map((x) => cyl([0.205, 0.225, 0.03, 0.012], hub, [x, 0.6, z + 0.006], { ...face, f: 'satin' })), ...[-1, 1].map((s) => cyl([0.17, 0.186, 0.13, 0.024], hub, [s * S[0], S[1], z + 0.02], { ...face, f: 'satin' })),
      turn([[0.158, 0.02], [0.15, 0.026, 0.004], [0.13, 0.004], [0, 0]], '101114', [-0.45, 0.6, z + 0.01], { ...face, f: 'gloss' }), ...cross(-0.45, 0.6, z + 0.036, 0.25, 0.085, 0.045, '1f2024', { f: 'gloss' }),
      ...four(0.457, 0.594, z + 0.026, 0.056, 0.115, '141518', 0.02), ...four(0.457, 0.594, z + 0.042, 0.049, 0.115, ['e08a1c', 'd02a30', '4f9a34', '2a48c0'], 0.04, { f: 'gloss' }),
      ...stick(-S[0], S[1], z + 0.078, { r: 0.108, tall: 0.1, collar: '141518', c: '2b2d32', j: 0 }), ...stick(S[0], S[1], z + 0.078, { r: 0.108, tall: 0.1, collar: '141518', c: '2b2d32', j: 1 }),
      // The middle: an oval plate, small dark keys round it, a lamp.
      cut(oblong(0.175, 0.14, 0.06), 0.014, hub, [0, 0.657, z + 0.004], { e: 0.005, f: 'satin' }), ring([0.074, 0.004], line, [0, 0.657, z + 0.01]),
      ...[[-0.165, 0.71], [0.165, 0.71], [-0.137, 0.575], ...(wired ? [] : [[0.137, 0.575]])].flatMap(([x, y]) => [cut(oblong(0.088, 0.06, 0.02), 0.012, line, [x, y, z + 0.002], { e: 0.004 }), cut(oblong(0.072, 0.045, 0.016), 0.03, '1b1c20', [x, y, z + 0.008], { e: 0.008, f: 'gloss' })]),
      disc(-0.06, 0.558, z + 0.002, 0.009, 0.008, lamp, { f: 'glow' }),
      // Bumpers and triggers on the dark front edge.
      box([0.2, 0.09, 0.11, 0.03], '2b2d32', [0.47, 0.935, -0.04], { r: [10, 0, -6], m: 1, f: 'satin' }), box([0.19, 0.12, 0.17, 0.045], '1b1c20', [0.47, 0.905, -0.18], { r: [26, 0, -6], m: 1, f: 'satin' }),
      ...[[0, 0.42], [0.62, 0.72], [0.66, 0.16]].map(([x, y]) => cyl([0.02, 0.02, 0.012, 0.003], '565a63', [x, y, x > 0.6 && y < 0.3 ? -0.265 : -0.2], { ...face, m: x ? 1 : undefined, f: 'metal' })),
      ...(wired
        ? [cyl([0.036, 0.042, 0.09, 0.01], '202227', [0, 0.84, 0.0], { f: 'rubber' }), tube([[0, 0.86, 0], [0, 0.98, -0.02], [0.08, 1.08, -0.08], [0.3, 1.06, -0.16], [0.5, 1.1, -0.2]], [0.024, 0.022], '202227', { f: 'rubber' })]
        : [cut(oblong(0.16, 0.06, 0.028), 0.02, '101114', [0, 0.8, -0.11], { r: [-90, 0, 0], e: 0.004 }), cyl([0.022, 0.022, 0.03, 0.006], '6d717a', [0.03, 0.815, -0.11], { f: 'satin' }), box([0.13, 0.21, 0.06, 0.014], '1b1c20', [1.0, 0.11, 0.02], { f: 'gloss' }), box([0.12, 0.14, 0.046, 0.004], 'c9ccd4', [1.0, 0.28, 0.02], { f: 'metal' })]),
    ],
    joints: [lean(-S[0], S[1], z + 0.078, 'Tilt the left stick'), lean(S[0], S[1], z + 0.078, 'Tilt the right stick')], view: [-0.38, 0.24],
  };
}
export default {
  'g-colamco-940-000110': logi({ c: '2f3a54', hub: '36425e', dark: '1d1e22', line: '1b2438', lamp: '6fd04a', wired: true }),
  'g-colamco-940-000117': logi({ c: '9da1a9', hub: 'a9adb4', dark: '26282d', line: '6d717a', lamp: '6fd04a' }),
};
