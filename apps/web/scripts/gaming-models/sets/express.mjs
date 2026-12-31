/** Electronic Express: Xbox, PlayStation and Switch 2 pads, two headsets and a pair of wheels. By eye from the shop's pages; no picture is used. */
import { CatmullRomCurve3, Vector3 } from 'three';
import { box, cut, cyl, rounded, tube } from '../kit.mjs';
import { dualSense, pro2, xboxPad } from './indie-a.mjs';
import { crown, ear, HEAD, moves, OUT, over, swing } from './mc-audio-keys.mjs';

const { cos, hypot, max, min, PI, sin } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const circle = (r, k = 56) => range(k, (i) => { const t = (i * 2 * PI) / k; return [r * cos(t), r * sin(t)]; });

/* ---------- Camouflage: ragged patches, each pulled in until it lies on its own flat face. ---------- */
const inside = (pts, x, y) => pts.reduce((hit, [ax, ay], i) => { const [bx, by] = pts[(i + pts.length - 1) % pts.length]; return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !hit : hit; }, false);
const gap = (pts, x, y) => min(...pts.map(([ax, ay], i) => {
  const [bx, by] = pts[(i + 1) % pts.length], dx = bx - ax, dy = by - ay, t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return hypot(x - ax - t * dx, y - ay - t * dy);
}));
const patch = (face, edge, [x, y, w, h], seed, z, c) => {
  const pts = range(22, (i) => {
    const t = (i * 2 * PI) / 22, r = 1 + 0.26 * sin(3 * t + seed) + 0.2 * sin(5 * t + seed * 2.3) + 0.12 * sin(8 * t + seed * 3.1);
    let k = 1;
    while (k > 0.05) { const px = x + w * r * k * cos(t), py = y + h * r * k * sin(t); if (inside(face, px, py) && gap(face, px, py) > edge) return [px, py]; k -= 0.05; }
    return [x, y];
  });
  return cut(pts, 0.006, c, [0, 0, z], { e: 0.001, f: 'matte' });
};

function camo() {
  const pale = '8b8785', mid = '615d5c', dark = '3b3939', z = 0.17;
  const pad = dualSense({ shell: mid, heart: '1b1d24', pad: mid, keys: '26272c' });
  const half = [[0.36, 1.01], [0.52, 1.05], [0.66, 1.02], [0.75, 0.88], [0.79, 0.64], [0.81, 0.36], [0.79, 0.1], [0.71, 0.0], [0.61, 0.04], [0.56, 0.1], [0.45, 0.42], [0.35, 0.64]];
  const plate = [[-0.27, 0.665], [0.27, 0.665], [0.335, 1.0], [-0.335, 1.0]];
  const spots = [[0.46, 0.93, 0.1, 0.05, pale], [0.66, 0.9, 0.07, 0.06, dark], [0.45, 0.7, 0.07, 0.07, dark], [0.69, 0.68, 0.06, 0.09, pale], [0.56, 0.56, 0.09, 0.05, pale], [0.7, 0.47, 0.07, 0.07, dark], [0.6, 0.35, 0.05, 0.07, dark], [0.71, 0.29, 0.05, 0.07, pale], [0.65, 0.17, 0.05, 0.06, pale]];
  pad.parts.push(
    ...[-1, 1].flatMap((s) => spots.map(([x, y, w, h, c], i) => patch(half.map(([a, b]) => [s * a, b]), 0.062, [s * x, y + (s > 0 ? 0 : 0.02), w * 1.15, h * 1.15], i * 1.7 + s, z + 0.001 + i * 0.0006, c))),
    ...[[-0.2, 0.92, 0.09, 0.05, pale], [0.02, 0.86, 0.1, 0.05, dark], [0.2, 0.93, 0.08, 0.04, pale], [-0.17, 0.75, 0.09, 0.05, dark], [0.15, 0.75, 0.1, 0.045, pale]].map(([x, y, w, h, c], i) => patch(plate, 0.018, [x, y, w, h], i * 2.1 + 4, z + 0.0165 + i * 0.0006, c)),
  );
  return pad;
}

/** Black shells in a white frame that grows into the arms; the accent runs up them and along the microphone. */
function a20(tint) {
  const y = 0.5, dark = '17181b', white = 'f1f2f4';
  const shape = (k, d = 0) => rounded([[-0.4 * k, -0.4 * k, 0.12], [0.4 * k, -0.4 * k, 0.12], [0.43 * k, 0.16 * k, 0.08], [0.14 * k, 0.5 * k + d, 0.06], [-0.14 * k, 0.5 * k + d, 0.06], [-0.43 * k, 0.16 * k, 0.08]]);
  const slab = (w, a, b, r = 0.01) => rounded([[-w, a, r], [w, a, r], [w, b, r], [-w, b, r]]);
  const mic = [0.8, y - 0.05, 0], out = [[0, 0, 0], [0.02, -0.05, 0.34], [-0.03, -0.1, 0.66], [-0.17, -0.13, 0.92]].map((p) => p.map((v, i) => v + mic[i]));
  const arm = new CatmullRomCurve3(out.map((p) => new Vector3(...p)), false, 'centripetal');
  return {
    parts: [
      ear(shape(0.94), 0.2, '1b1c1f', [0.46, y], { h: [shape(0.58)], e: 0.06, f: 'soft' }), ear(shape(0.64), 0.03, tint, [0.5, y], { e: 0.006, f: 'cloth' }),
      ear(shape(0.95), 0.12, '303237', [0.585, y], { e: 0.02, f: 'satin' }),
      ear(shape(1.04, 0.1), 0.13, white, [0.665, y], { h: [shape(0.86)], e: 0.025, f: 'satin' }),
      ear(shape(0.87), 0.12, dark, [0.665, y], { e: 0.03, f: 'satin' }), ear(slab(0.27, -0.29, 0.25, 0.07), 0.05, '202126', [0.73, y], { e: 0.015, f: 'gloss' }),
      // The arm, its stripe, and the stripe's end on the shell.
      ear(slab(0.135, 0.98, 1.6, 0.02), 0.07, white, [0.7, 0], { e: 0.015, f: 'satin' }), ear(slab(0.025, 1.08, 1.52), 0.02, tint, [0.732, 0], { e: 0.004, f: 'gloss' }), ear(slab(0.022, 0.8, 0.93), 0.02, tint, [0.732, 0], { e: 0.004, f: 'gloss' }),
      box([0.05, 0.3, 0.16, 0.015], '26272c', [0.645, 1.14, 0], { m: 1, f: 'satin' }),
      over({ rx: 0.68, top: 1.84, y0: 1.4, foot: 1.24, th: 0.06, d: 0.3, n: 2.3 }, dark, { f: 'satin' }),
      crown({ rx: 0.625, top: 1.785, y0: 1.4, th: 0.06, d: 0.27, n: 2.3, from: 25, to: 155 }, '222327', { f: 'soft' }),
      // The coloured flash on the other shell.
      ear([[-0.13, 0.13], [0.07, 0.13], [0.13, -0.17], [-0.07, -0.17]], 0.014, tint, [-0.757, y], { m: 0, e: 0.003, f: 'satin' }),
      ...moves([
        cyl([0.07, 0.075, 0.07, 0.015], '26272c', [0.775, y - 0.05, 0], { r: OUT, f: 'satin' }),
        tube(out, [0.045, 0.034], '202126', { f: 'satin' }),
        ...range(5, (i) => tube([0, 0.5, 1].map((k) => { const t = 0.2 + i * 0.12 + k * 0.07, q = arm.getPoint(t); return [q.x + 0.04 - t * 0.011, q.y, q.z]; }), [0.011, 0.011], tint, { f: 'gloss' })),
        box([0.075, 0.09, 0.18, 0.03], tint === '1f8fe8' ? white : '2a2b30', [0.6, y - 0.18, 0.96], { r: [6, -42, 0], f: 'satin' }),
      ]),
    ],
    joints: [swing(mic)], view: HEAD,
  };
}

/** Two small wheels: a coloured tyre, a dark rim, and across it the tray a Joy-Con 2 sits in. */
function wheels() {
  const one = (x, c, j) => {
    const at = (dx, dy, z) => [x + dx, 0.66 + dy, z], dark = '2b2c31', deep = '1b1c20';
    return moves([
      cut(circle(0.62), 0.17, c, at(0, 0, 0), { h: [circle(0.56)], e: 0.026, f: 'satin' }),
      cut(circle(0.585), 0.2, dark, at(0, 0, 0), { h: [circle(0.465)], e: 0.055, f: 'satin' }),
      box([0.05, 0.03, 0.09, 0.008], deep, at(0, 0.612, 0)),
      // The tray with its raised lip, a bright pin at each end.
      box([1.0, 0.19, 0.12, 0.02], '33353b', at(0, 0.13, 0.02), { f: 'satin' }), box([0.9, 0.05, 0.03, 0.01], '44474f', at(0, 0.185, 0.085), { f: 'satin' }), box([0.86, 0.06, 0.02, 0.008], deep, at(0, 0.1, 0.075)),
      ...[-1, 1].map((s) => box([0.035, 0.035, 0.02, 0.008], 'a9adb7', at(s * 0.4, 0.1, 0.082), { f: 'metal' })),
      // Under it a cup for each thumb and the plate between them.
      ...[-1, 1].flatMap((s) => {
        const wing = rounded([[s * 0.5, 0.06, 0.03], [s * 0.15, 0.06, 0.02], [s * 0.15, -0.15, 0.04], [s * 0.3, -0.19, 0.06], [s * 0.47, -0.08, 0.06]]);
        const dip = rounded([[s * 0.43, 0.02, 0.04], [s * 0.2, 0.02, 0.03], [s * 0.2, -0.09, 0.04], [s * 0.3, -0.13, 0.05], [s * 0.41, -0.06, 0.04]]);
        return [cut(s > 0 ? wing.reverse() : wing, 0.1, dark, at(0, 0, -0.02), { e: 0.02, f: 'satin' }), cut(s > 0 ? dip.reverse() : dip, 0.012, deep, at(0, 0, 0.034), { e: 0.003, f: 'gloss' })];
      }),
      box([0.34, 0.2, 0.08, 0.02], '3a3c43', at(0, -0.04, -0.03), { f: 'satin' }), box([0.24, 0.04, 0.05, 0.012], deep, at(0, -0.15, -0.02)),
    ], j);
  };
  return {
    parts: [...one(-0.68, '55b4dc', 0), ...one(0.68, 'f0654a', 1)],
    joints: [[-0.68, 'Turn the blue wheel'], [0.68, 'Turn the red wheel']].map(([x, label]) => ({ label, at: [x, 0.66, 0], axis: [0, 0, 1], by: -60 })),
    view: [-0.35, 0.15],
  };
}

const id = (sku) => `g-electronicexpress-${sku}`;
export default {
  [id('193137')]: xboxPad({ c: '1c57c4', dpad: '2a2b30', dish: '101114', bumper: '26272c', back: 'eef0f2', thumb: '184ba8', letters: Array(4).fill('eef0f2'), key: '1748a2' }),
  [id('570518')]: xboxPad({ c: '35c23a', dpad: '2a2b30', dish: '101114', bumper: '26272c', back: 'eef0f2', thumb: '2aa530', letters: Array(4).fill('5fe064'), key: '249a2a' }),
  [id('193109')]: dualSense({ shell: 'eceef2', heart: '2a2b30', pad: 'f7f8fa', keys: 'ccd0d9' }),
  [id('203166')]: dualSense({ shell: '4a2fb0', heart: '1d1e24', pad: '5236bd', keys: '3d2696' }),
  [id('571420')]: dualSense({ shell: '15968f', heart: '12343f', pad: '6fc77c', keys: '0f5560', f: 'gloss' }),
  [id('206683')]: camo(),
  [id('568490')]: pro2(),
  [id('211258')]: a20('1f8fe8'),
  [id('211259')]: a20('4fcf1c'),
  [id('568492')]: wheels(),
};
