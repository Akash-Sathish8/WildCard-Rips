/** Central Computers, third batch: 8BitDo's arcade stick for Xbox. Measured on the shop's photos; no picture is used, no lettering, no logos. */
import { blob, box, cut, cyl, ring, rounded, tube } from '../kit.mjs';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const UP = { r: [-90, 0, 0] }, K = 0.00784, TOP = 0.44;
/** A point of the shop's straight picture of its top, in 100 mm. */
const at = (px, py, y) => [(px - 250) * K, y, (py - 263) * K];

function arcade({ c, foot, face, pad, line, knob, dial }) {
  const plate = (w, d, r) => rounded([[-w / 2, -d / 2, r], [w / 2, -d / 2, r], [w / 2, d / 2, r], [-w / 2, d / 2, r]]);
  const rule = (x0, y0, x1, y1) => { const [ax, , az] = at(x0, y0, 0), [bx, , bz] = at(x1, y1, 0); return box([Math.max(Math.abs(bx - ax), 0.009), 0.004, Math.max(Math.abs(bz - az), 0.009), 0.001], line, [(ax + bx) / 2, TOP + 0.001, (az + bz) / 2]); };
  const S = at(134, 264, TOP), out = (p) => ({ ...p, j: 0 });
  return {
    parts: [
      cut(plate(3.04, 2.04, 0.09), 0.3, c, [0, 0.29, 0], { ...UP, e: 0.035, f: 'satin' }), cut(plate(2.92, 1.92, 0.08), 0.12, foot, [0, 0.09, 0], { ...UP, e: 0.03, f: 'satin' }), ...[-1.25, 1.25].flatMap((x) => [-0.78, 0.78].map((z) => cyl([0.1, 0.1, 0.04, 0.01], '3a3c43', [x, 0.02, z], { f: 'rubber' }))),
      box([1.81, 0.004, 0.994, 0.001], pad, [...at(314, 264.5, TOP - 0.001)], { f: 'satin' }),
      // The lines between its panels.
      rule(70, 147, 430, 147), rule(70, 380, 430, 380), rule(70, 147, 70, 380), rule(430, 147, 430, 380), rule(70, 201, 430, 201), rule(70, 328, 430, 328), rule(198, 147, 198, 328), ...[96, 121, 147, 173].map((x) => rule(x, 147, x, 174)), rule(70, 174, 198, 174),
      // The stick: a ring in the deck, its dust plate, shaft and ball.
      ring([0.4, 0.005], line, [S[0], TOP + 0.001, S[2]], { r: [90, 0, 0] }), cyl([0.19, 0.2, 0.03, 0.01], '17181b', [S[0], TOP + 0.015, S[2]], { f: 'rubber' }), out(cyl([0.045, 0.055, 0.34, 0.008], '26282d', [S[0], TOP + 0.18, S[2]], { f: 'satin' })), out(blob([0.175, 0.175, 0.175], knob, [S[0], TOP + 0.46, S[2]], { f: 'gloss' })),
      // Eight large buttons on an arc, two smaller ones above, each in its collar.
      ...[[251, 250], [294, 232], [339, 232], [385, 232], [242, 300], [284, 283], [331, 283], [376, 283]].flatMap(([x, y], i) => { const [a, h, b] = at(x, y, TOP), j = i ? {} : { j: 1 }; return [ring([0.152, 0.018], '0f1012', [a, h + 0.006, b], { r: [90, 0, 0], f: 'gloss' }), { ...cyl([0.125, 0.14, 0.09, 0.022], '2b2d32', [a, h + 0.045, b], { f: 'gloss' }), ...j }]; }),
      ...[[360, 173], [404, 173]].flatMap(([x, y]) => { const [a, h, b] = at(x, y, TOP); return [ring([0.132, 0.016], '0f1012', [a, h + 0.006, b], { r: [90, 0, 0], f: 'gloss' }), cyl([0.108, 0.12, 0.07, 0.02], '2b2d32', [a, h + 0.03, b], { f: 'gloss' })]; }),
      // Four small points of colour where the face buttons are named.
      ...[[234, 231, '3c86e0'], [277, 213, 'e8b423'], [226, 321, '4fb548'], [268, 304, 'd8443a']].map(([x, y, k]) => cyl([0.018, 0.018, 0.005, 0.001], k, at(x, y, TOP + 0.002))),
      // Two selectors, two round keys either side of the middle one, a switch and three pills.
      ...[82, 107].flatMap((x) => { const [a, h, b] = at(x, 160, TOP); return [cyl([0.075, 0.08, 0.04, 0.012], dial, [a, h + 0.02, b], { f: 'satin' }), box([0.035, 0.05, 0.15, 0.012], dial, [a, h + 0.06, b], { r: [0, 40, 0], f: 'satin' }), box([0.008, 0.005, 0.07, 0.001], '4fb548', [a - 0.022, h + 0.087, b - 0.026], { r: [0, 40, 0] })]; }),
      ...[134, 159, 184].map((x, i) => cyl([0.06, 0.064, 0.035, 0.01], i === 1 ? (dial === 'dfe1e6' ? '1b1c20' : 'e6e8ec') : dial, at(x, 161, TOP + 0.017), { f: 'satin' })),
      box([0.13, 0.03, 0.075, 0.03], line, at(85, 187, TOP + 0.004)), box([0.075, 0.05, 0.065, 0.028], dial, at(81, 187, TOP + 0.015)), ...[137, 160, 183].map((x) => box([0.14, 0.04, 0.072, 0.032], dial, at(x, 187, TOP + 0.012), { f: 'satin' })),
      // The back: a socket, a door; the wireless receiver lies beside it.
      box([0.11, 0.045, 0.02, 0.018], '0c0d0f', [-0.2, 0.3, -1.018]), box([0.5, 0.13, 0.008, 0.02], foot, [0.55, 0.28, -1.02]), box([0.1, 0.045, 0.015, 0.01], line, [0.55, 0.28, -1.026]),
      box([0.17, 0.07, 0.26, 0.012], face, [1.72, 0.036, 0.72], { r: [0, 24, 0], f: 'satin' }), box([0.13, 0.05, 0.13, 0.004], 'c9ccd4', [1.79, 0.036, 0.88], { r: [0, 24, 0], f: 'metal' }), ...range(2, (i) => box([0.12, 0.012, 0.03, 0.004], line, [1.69 + i * 0.035, 0.074, 0.66 + i * 0.075], { r: [0, 24, 0] })),
      tube([...plate(3.0, 2.0, 0.09), plate(3.0, 2.0, 0.09)[0]].map(([x, z]) => [x, 0.145, z]), [0.006, 0.006], line, { f: 'satin' }),
    ],
    joints: [{ label: 'Tilt the stick', at: [S[0], TOP, S[2]], axis: [1, 0, -0.6], by: 16 }, { label: 'Press a button', to: [0, -0.03, 0], press: 1 }], view: [-0.42, 0.72],
  };
}
const id = (k) => `g-centralcomputer-${k}`;
export default {
  [id('81ja01d')]: arcade({ c: 'eceef0', foot: 'b9bdc5', face: 'eceef0', pad: 'f1f2f4', line: '8b8f98', knob: '1b1c20', dial: 'dfe1e6' }),
  [id('81ja')]: arcade({ c: '4a4c50', foot: '2b2d31', face: '4a4c50', pad: '34363a', line: '1b1c20', knob: '141518', dial: '5c5f66' }),
};
