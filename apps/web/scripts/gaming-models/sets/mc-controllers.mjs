/** Micro Center: a console, controllers, thumbsticks, docks, cases and small gear. By eye from the makers' pages; no picture is used. */
import { Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, ring, rounded, star, tube, turn } from '../kit.mjs';
import { mat } from './gear.mjs';

const { cos, sin, PI, min, hypot } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** A part's twin on the other side, as a part of its own. */
const twin = ({ m: _m, ...q }) => {
  const o = { ...q, at: [-(q.at?.[0] ?? 0), q.at?.[1] ?? 0, q.at?.[2] ?? 0], ...(q.r ? { r: [q.r[0], -q.r[1], -q.r[2]] } : {}) };
  if (q.s === 'tube') o.p = q.p.map(([x, y, z]) => [-x, y, z]);
  if (q.s === 'cut') Object.assign(o, { p: q.p.map(([x, y]) => [-x, y]).reverse() }, q.h ? { h: q.h.map((l) => l.map(([x, y]) => [-x, y]).reverse()) } : {});
  return o;
};
const quat = (d = [0, 0, 0]) => new Quaternion().setFromEuler(new Euler(...d.map((v) => v / deg)));
/** Turns a whole group by `r` (degrees), then moves it. */
const pose = (parts, r, [x, y, z] = [0, 0, 0]) => {
  const all = quat(r);
  return parts.flatMap((q) => (q.m ? [{ ...q, m: undefined }, twin(q)] : [q])).map(({ m: _m, ...q }) => {
    const p = new Vector3(...(q.at ?? [0, 0, 0])).applyQuaternion(all);
    const e = new Euler().setFromQuaternion(all.clone().multiply(quat(q.r)));
    return { ...q, at: [p.x + x, p.y + y, p.z + z], r: [e.x * deg, e.y * deg, e.z * deg] };
  });
};
const joined = (parts, j) => parts.map((q) => ({ ...q, j }));
/** An outline drawn from the side ([z, y]), as long as `w` along x. */
const side = (pts, w, c, at = [0, 0, 0], o) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], ...o });
/** An outline drawn from above ([x, z]), `h` high. */
const plan = (pts, h, c, at = [0, 0, 0], o) => cut(pts.map(([x, z]) => [x, -z]), h, c, at, { r: [-90, 0, 0], ...o });
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
const round = (r, n = 20, [x, y] = [0, 0], from = 0) => range(n, (i) => [x + r * cos((i / n) * 2 * PI + from), y + r * sin((i / n) * 2 * PI + from)]);

/* ---------- What controllers share. Standing, face to +z. ---------- */
const front = (cx, foot, k) => (x, y) => [(x - cx) * k, (foot - y) * k];
const even = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
const disc = (x, y, z, r, h, c, o) => cyl([r, r * 1.03, h, min(0.012, h / 3)], c, [x, y, z], { r: FACE, f: 'gloss', ...o });
const four = (x, y, z, r, gap, c, h = 0.05, o) => [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b], i) => disc(x + a * gap, y + b * gap, z, r, h, Array.isArray(c) ? c[i] : c, o));
const cross = (x, y, z, size, w, h, c, o) => [box([size, w, h, 0.014], c, [x, y, z], { f: 'gloss', ...o }), box([w, size, h, 0.014], c, [x, y, z], { f: 'gloss', ...o })];
const palm = (x, y, z, half, wide, tilt, c, o) => blob([wide * 0.72, half, wide * 0.8, 2.3, 1.35, 1.3], c, [x, y, z], { r: [0, 0, tilt], m: 1, f: 'satin', ...o });
const stick = (x, y, z, { r = 0.1, well = '0e0f11', collar, post = '131416', c = '2b2c31', j, tall = 0.075, f = 'rubber', postF }) => [
  cyl([r * 1.28, r * 1.34, 0.024, 0.008], collar ?? well, [x, y, z + 0.004], { r: FACE, f: 'satin' }),
  cyl([r * 1.06, r * 1.06, 0.01, 0.003], well, [x, y, z + 0.018], { r: FACE, f: 'matte' }),
  { ...cyl([r * 0.52, r * 0.62, tall, 0.01], post, [x, y, z + tall / 2], { r: FACE, ...(postF ? { f: postF } : {}) }), j },
  { ...turn([[0, 0], [r * 0.86, 0, 0.012], [r * 0.93, 0.03, 0.012], [r * 0.72, 0.034, 0.008], [r * 0.56, 0.022], [0, 0.018]], c, [x, y, z + tall], { r: FACE, f }), j },
];
const lean = (x, y, z) => ({ label: 'Tilt the stick', at: [x, y, z], axis: [1, -0.5, 0], by: 16, press: 1 });

/* ---------- The console: tablet, two neon controllers, dock. 1 = 100 mm. ---------- */
function nintendoSwitch() {
  const blue = '12b4e4', red = 'ff4438', key = '26272b', H = 1.02, D = 0.139, tilt = 20;
  const joy = (s, c, j) => {
    const x = s * 1.045, z = D / 2, w = 0.35, left = s < 0;
    const o = rounded(left ? [[w / 2, 0], [w / 2, H], [-w / 2, H, 0.3], [-w / 2, 0, 0.3]] : [[-w / 2, 0], [w / 2, 0, 0.3], [w / 2, H, 0.3], [-w / 2, H]]);
    const [sy, by] = left ? [0.735, 0.47] : [0.47, 0.735], inner = x - s * 0.095;
    return joined([
      cut(o, D, c, [x, 0, 0], { e: 0.045, f: 'satin' }),
      // The rail it slides by, between it and the tablet.
      box([0.02, H * 0.97, 0.085, 0.005], '17181b', [s * 0.8695, H / 2, 0], { f: 'satin' }),
      ...stick(x + s * 0.0, sy, z, { r: 0.082, collar: '1b1c1f', c: '303238', tall: 0.07 }),
      ...four(x, by, z + 0.006, 0.0355, 0.0675, key, 0.034),
      ...(left ? [box([0.062, 0.017, 0.026, 0.006], key, [inner, 0.915, z + 0.002])] : cross(inner, 0.915, z + 0.002, 0.066, 0.019, 0.026, key)),
      ...(left ? [box([0.054, 0.054, 0.026, 0.01], key, [inner + 0.02, 0.255, z + 0.002], { f: 'gloss' }), ring([0.014, 0.0035], '5b5e66', [inner + 0.02, 0.255, z + 0.0155])] : [disc(inner - 0.02 + 0.03, 0.255, z + 0.002, 0.034, 0.026, key), ring([0.036, 0.0055], '7b7f88', [inner + 0.01, 0.255, z + 0.006], { f: 'satin' })]),
      // Shoulder button over the outer corner, trigger behind it, release button and screws on the back.
      tube([[x - s * 0.12, H - 0.003, -0.012], [x + s * 0.01, H - 0.01, -0.012], [x + s * 0.105, H - 0.062, -0.012], [x + s * 0.158, H - 0.165, -0.012]], [0.026, 0.02], '2b2d32', { f: 'gloss' }),
      tube([[x - s * 0.09, H - 0.085, -0.075], [x + s * 0.0, H - 0.095, -0.09], [x + s * 0.09, H - 0.165, -0.08]], [0.062, 0.05], '2b2d32', { f: 'gloss' }),
      disc(x - s * 0.06, 0.79, -z - 0.002, 0.022, 0.016, '1b1c1f'), ...[[-0.11, 0.07], [-0.11, 0.62], [0.07, 0.17]].map(([a, b]) => disc(x + s * a, b, -z, 0.011, 0.008, '3a3c42', { f: 'metal' })),
    ], j);
  };
  const sky = 0.0735, ink = (pts, c, i) => cut(pts, 0.005, c, [0, 0.51, sky + i * 0.0042], { e: 0.001, f: 'glow' });
  const X = 0.685, Y = 0.385;
  const console_ = pose([
    box([1.73, H, D, 0.022], '3b3d43', [0, H / 2, 0], { f: 'satin' }),
    box([1.69, H - 0.04, 0.01, 0.004], '0b0c0f', [0, H / 2, D / 2 + 0.001], { f: 'satin' }),
    // The screen: a morning of our own, islands under a big sun.
    ink([[-X, -Y], [X, -Y], [X, Y], [-X, Y]], '46b4ea', 0),
    ink([[-X, 0.02], [X, 0.02], [X, 0.17], [-X, 0.17]], '8fd8f2', 0.7),
    ink(round(0.125, 28, [0.36, 0.14]), 'ffd95a', 1.2),
    ink([[-X, -0.16], [-X, 0.03], [-0.52, 0.12], [-0.36, 0.05], [-0.2, 0.2], [0.02, 0.02], [0.2, 0.07], [0.42, -0.04], [X, 0.06], [X, -0.16]], '3f9f78', 2),
    ink([[-X, -Y], [-X, -0.1], [-0.4, -0.05], [-0.1, -0.13], [0.25, -0.07], [X, -0.15], [X, -Y]], '1f7fc4', 3),
    ink([[-X, -Y], [-X, -0.15], [-0.45, -0.17], [-0.2, -0.27], [0.1, -Y]], '79cf4f', 4), ink([[X, -Y], [X, -0.22], [0.5, -0.24], [0.28, -0.33], [0.2, -Y]], '5fb944', 4),
    ...[[-0.42, 0.26, 1], [-0.02, 0.29, 0.7]].map(([x, y, k]) => ink([[-0.14, -0.025], [0.14, -0.025], [0.15, 0.01], [0.08, 0.035], [0.03, 0.07], [-0.05, 0.05], [-0.13, 0.02]].map(([a, b]) => [x + a * k, y + b * k]), 'f7fbff', 2.6)),
    // Speakers under the screen's edge, vents and slot on top, the shell behind.
    box([0.09, 0.012, 0.012, 0.004], '34363b', [0.62, 0.052, D / 2 + 0.002], { m: 1 }),
    ...range(7, (i) => box([0.075, 0.012, 0.045, 0.004], '08090b', [-0.27 + i * 0.09, H, -0.012])), box([0.24, 0.012, 0.03, 0.004], '15161a', [0.55, H, 0.0]), cyl([0.022, 0.022, 0.012, 0.004], '6b6f77', [-0.68, H + 0.002, -0.01]), box([0.12, 0.012, 0.035, 0.006], '6b6f77', [-0.52, H + 0.002, -0.01]),
    box([1.66, H - 0.1, 0.012, 0.005], '34363b', [0, H / 2, -D / 2 - 0.001], { f: 'matte' }), ...range(2, (i) => box([0.42, 0.018, 0.014, 0.006], '101114', [-0.1, 0.86 - i * 0.05, -D / 2 - 0.004])), box([0.14, 0.62, 0.012, 0.01], '1b1c20', [0.62, 0.4, -D / 2 - 0.004]),
    ...joy(-1, blue, 0), ...joy(1, red, 1),
  ], [-tilt, 0, 0], [-0.3, 0.024, 0.52]);
  const [c, s] = [cos(tilt / deg), sin(tilt / deg)], up = [0, 1.12 * c, -1.12 * s];
  // The leg behind it, from its hinge to the floor.
  const hinge = [0.7 * c - 0.07 * s, -0.7 * s - 0.07 * c], foot = [0.0, hinge[1] - 0.32], leg = hypot(hinge[0], 0.32);
  const Z = -0.62, dx = 0.5, dock = (w, h, r) => oblong(w, h, r, [0, h / 2]);
  return {
    parts: [
      ...console_,
      box([0.12, leg, 0.02, 0.008], '3b3d43', [0.32, hinge[0] / 2 + 0.022, 0.52 + (hinge[1] + foot[1]) / 2], { r: [Math.atan2(0.32, hinge[0]) * deg, 0, 0] }),
      // The dock: a front wall, a slot, and the thick back with the ports.
      cut(dock(1.73, 1.04, 0.07), 0.1, '3b3d44', [dx, 0, Z + 0.22], { e: 0.03, f: 'satin' }), cut(dock(1.73, 1.04, 0.07), 0.27, '2c2e33', [dx, 0, Z - 0.135], { e: 0.03, f: 'satin' }),
      box([1.71, 0.16, 0.3, 0.01], '17181b', [dx, 0.085, Z + 0.09], { f: 'matte' }), box([0.03, 0.95, 0.2, 0.008], '26282c', [dx - 0.845, 0.48, Z + 0.09]), box([0.03, 0.95, 0.2, 0.008], '26282c', [dx + 0.845, 0.48, Z + 0.09]),
      box([0.12, 0.05, 0.06, 0.012], '9ba0a8', [dx, 0.185, Z + 0.085], { f: 'metal' }), box([0.03, 0.012, 0.012, 0.004], '7dea6e', [dx - 0.74, 0.1, Z + 0.272], { f: 'glow' }),
      box([1.5, 0.018, 0.012, 0.004], '4a4d54', [dx, 0.955, Z + 0.2715]),
      // Two USB ports on its side; behind, the door over the cables and the way out for them.
      ...[0.3, 0.52].map((y) => box([0.012, 0.14, 0.065, 0.006], '08090b', [dx - 0.866, y, Z - 0.135])), ...[0.3, 0.52].map((y) => box([0.014, 0.1, 0.022, 0.004], '3a6fc4', [dx - 0.868, y, Z - 0.125])),
      box([1.36, 0.86, 0.014, 0.006], '34363c', [dx, 0.5, Z - 0.272], { f: 'matte' }), box([0.26, 0.09, 0.03, 0.02], '101114', [dx - 0.5, 0.1, Z - 0.27]), box([0.3, 0.03, 0.02, 0.01], '1b1c20', [dx, 0.88, Z - 0.278]),
    ],
    joints: [{ label: 'Slide off the left controller', to: up }, { label: 'Slide off the right controller', to: up }],
    view: [-0.5, 0.3],
  };
}

/* ---------- Controllers. ---------- */
function genesis6() {
  // The six-button pad: smaller, rounder, two arcs of buttons, a round pad.
  const c = '2b2d32', F = 0.13, z = F, dx = -0.6, dy = 0.68;
  const half = [[0, 1.12], [0.3, 1.13], [0.62, 1.1], [0.88, 0.96], [1.03, 0.7], [1.02, 0.4], [0.9, 0.12], [0.72, 0.03], [0.54, 0.13], [0.38, 0.3], [0.2, 0.37], [0, 0.38]];
  const big = [[0.36, 0.52], [0.585, 0.62], [0.82, 0.68]], small = [[0.3, 0.76], [0.49, 0.85], [0.7, 0.905]];
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.1, f: 'satin' }), palm(0.74, 0.38, -0.07, 0.3, 0.17, 6, c),
      // The glossy dish and its floating pad.
      turn([[0.2, 0], [0.33, 0, 0.012], [0.325, 0.045, 0.02], [0.225, 0.03, 0.01], [0.21, 0.012], [0.2, 0]], '15161a', [dx, dy, z - 0.012], { r: FACE, f: 'gloss' }), disc(dx, dy, z + 0.004, 0.215, 0.03, '1b1c20', { f: 'matte' }),
      turn([[0, 0], [0.19, 0, 0.01], [0.195, 0.03, 0.015], [0.1, 0.018], [0, 0.014]], '33353b', [dx, dy, z + 0.022], { r: FACE, f: 'satin' }), ...cross(dx, dy, z + 0.052, 0.33, 0.1, 0.045, '3a3c43', { f: 'satin' }), disc(dx, dy, z + 0.076, 0.03, 0.006, '24262a'),
      // The raised glossy field under the buttons.
      cut([[0.2, 0.42], [0.4, 0.37], [0.7, 0.48], [0.96, 0.6], [0.97, 0.8], [0.84, 0.99], [0.6, 1.0], [0.34, 0.9], [0.18, 0.78], [0.16, 0.58]], 0.04, '15161a', [0, 0, z + 0.004], { o: 1, e: 0.012, f: 'gloss' }),
      ...big.flatMap(([x, y]) => [disc(x, y, z + 0.055, 0.1, 0.07, '3a3c43', { f: 'satin' }), ring([0.1, 0.007], '4a4d55', [x, y, z + 0.03])]), ...small.map(([x, y]) => disc(x, y, z + 0.045, 0.063, 0.06, '8b9099', { f: 'satin' })),
      // Start, mode, a bare plate where the name would be.
      box([0.17, 0.05, 0.04, 0.022], '8b9099', [-0.08, 0.62, z + 0.006], { r: [0, 0, 24] }), box([0.12, 0.04, 0.04, 0.018], '8b9099', [-0.08, 0.78, z + 0.006], { r: [0, 0, 24] }),
      cut(oblong(0.46, 0.09, 0.045), 0.02, 'b9bdc5', [-0.02, 0.98, z + 0.001], { e: 0.005, f: 'satin' }),
      tube([[0.42, 1.13, -0.04], [0.62, 1.105, -0.04], [0.8, 1.02, -0.045]], [0.05, 0.042], '3a3c43', { m: 1, f: 'gloss' }),
      cut(even(half.map(([x, y]) => [x * 1.003, y * 1.0 + (y > 0.6 ? 0.003 : -0.003)])), 0.012, '101114', [0, 0, 0.0], { o: 1, e: 0.003, f: 'matte' }),
      tube([[0, 1.1, -0.02], [0, 1.24, -0.02]], [0.045, 0.028], '2b2d32', { f: 'rubber' }), tube([[0, 1.2, -0.02], [0.02, 1.36, -0.08], [0.2, 1.42, -0.2], [0.5, 1.3, -0.3], [0.86, 1.18, -0.34], [1.08, 0.94, -0.34]], [0.022, 0.022], '2f3136', { f: 'rubber' }), box([0.09, 0.17, 0.06, 0.018], '2f3136', [1.1, 0.84, -0.34], { r: [0, 0, 8] }), box([0.07, 0.11, 0.03, 0.006], 'b9bdc5', [1.12, 0.715, -0.34], { r: [0, 0, 8], f: 'metal' }),
      ...[[0.62, 0.92, -z - 0.002], [0.3, 0.52, -z - 0.002]].map(([x, y, d]) => cyl([0.022, 0.022, 0.016, 0.004], '0c0d0f', [x, y, d], { r: FACE, m: 1 })), box([0.56, 0.26, 0.018, 0.01], '1b1c20', [0, 0.78, -z]),
    ],
    view: [-0.35, 0.2],
  };
}

function ultimate2c() {
  const P = front(721, 932, 0.0067), c = 'cdbdf0', deep = '8f70cf', F = 0.17, z = F, o = (l) => l.map(([x, y]) => P(x, y));
  const half = o([[721, 739], [765, 735], [805, 736], [833, 749], [848, 775], [856, 815], [863, 860], [864, 896], [854, 921], [836, 931], [816, 920], [797, 888], [777, 873], [721, 871]]);
  const [lx, ly] = P(633, 787), [rx, ry] = P(762, 835), [dx, dy] = P(679, 835), [bx, by] = P(808, 787), light = 'ddd0f7';
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.09, f: 'satin' }), palm(0.79, 0.46, -0.08, 0.42, 0.18, 6, c),
      ...stick(lx, ly, z, { r: 0.112, collar: light, well: '6f55a8', post: 'c9ccd4', postF: 'metal', c: deep, f: 'satin', tall: 0.1, j: 0 }), ...stick(rx, ry, z, { r: 0.112, collar: light, well: '6f55a8', post: 'c9ccd4', postF: 'metal', c: deep, f: 'satin', tall: 0.1, j: 1 }),
      disc(dx, dy, z + 0.002, 0.2, 0.014, 'c0aeea', { f: 'satin' }), ...cross(dx, dy, z + 0.02, 0.34, 0.12, 0.03, '4b3a78', { f: 'matte' }), ...cross(dx, dy, z + 0.05, 0.31, 0.092, 0.06, deep, { f: 'satin' }), disc(dx, dy, z + 0.081, 0.028, 0.006, '7d5fc0'),
      ...four(bx, by, z + 0.03, 0.068, 0.142, deep, 0.07),
      disc(...P(721, 761), z + 0.008, 0.052, 0.024, '3a3644'), ring([0.052, 0.008], 'eef0f4', [...P(721, 761), z + 0.018]), ...[[681, 761], [760, 761], [700, 783], [741, 783]].map(([x, y]) => disc(...P(x, y), z + 0.008, 0.043, 0.026, light, { f: 'satin' })), blob([0.008, 0.008, 0.006], 'ffffff', [...P(721, 783), z + 0.004], { f: 'glow' }),
      // Bumpers over the shoulders, small extra buttons inside them, triggers behind.
      tube([[0.36, 1.31, -0.04], [0.52, 1.305, -0.05], [0.68, 1.25, -0.06], [0.79, 1.13, -0.07]], [0.052, 0.036], light, { m: 1, f: 'gloss' }), box([0.13, 0.07, 0.08, 0.03], light, [0.36, 1.27, -0.14], { m: 1, f: 'gloss' }),
      box([0.28, 0.26, 0.2, 0.08], light, [0.58, 1.13, -0.22], { r: [18, 0, -12], m: 1, f: 'gloss' }),
      // Its cable, straight out of the top.
      box([0.1, 0.16, 0.085, 0.03], 'b9a4e8', [0, 1.36, -0.02]), tube([[0, 1.42, -0.02], [0, 1.52, -0.03], [-0.1, 1.61, -0.08], [-0.34, 1.6, -0.18], [-0.66, 1.46, -0.27], [-0.88, 1.27, -0.3], [-0.95, 1.15, -0.3]], [0.028, 0.024], c, { f: 'rubber' }), box([0.08, 0.16, 0.055, 0.016], 'b9a4e8', [-0.985, 1.1, -0.3], { r: [0, 0, -24] }), box([0.065, 0.1, 0.03, 0.005], 'c9ccd4', [-1.04, 0.985, -0.3], { r: [0, 0, -24], f: 'metal' }),
      box([0.6, 0.3, 0.02, 0.01], 'c0aeea', [0, 0.86, -F]), ...[[0.42, 0.98, -F - 0.002], [0.82, 0.24, -0.265]].map(([x, y, d]) => cyl([0.022, 0.022, 0.016, 0.004], '7d5fc0', [x, y, d], { r: FACE, m: 1 })),
    ],
    joints: [lean(lx, ly, z), lean(rx, ry, z)],
    view: [-0.35, 0.18],
  };
}

function zero2() {
  const P = front(719, 547, 0.00483), teal = '37c9c5', white = 'f2f4f5', F = 0.115, z = F, H = 0.97;
  const pill = range(56, (i) => { const a = (i / 56) * 2 * PI, k = cos(a) >= 0 ? 1 : -1; return [k * 0.515 + 0.485 * cos(a), H / 2 + 0.485 * sin(a)]; });
  const [dx, dy] = P(611, 446), [bx, by] = P(827, 447);
  return {
    parts: [
      cut(pill, F * 2, teal, [0, 0, 0], { e: 0.06, f: 'gloss' }), cut(pill.map(([x, y]) => [x * 0.93, H / 2 + (y - H / 2) * 0.86]), 0.14, '25aeac', [0, 0, -0.13], { e: 0.065, f: 'gloss' }),
      cut(pill.map(([x, y]) => [x * 1.003, H / 2 + (y - H / 2) * 1.006]), 0.012, '1c8d8c', [0, 0, -0.03], { e: 0.003, f: 'matte' }),
      // Big white pad in a dark cut, four white buttons, two paler ones between.
      ...cross(dx, dy, z + 0.004, 0.585, 0.215, 0.012, '12605f', { f: 'matte' }), ...cross(dx, dy, z + 0.035, 0.55, 0.18, 0.08, white, { f: 'satin' }), disc(dx, dy, z + 0.076, 0.06, 0.006, 'dfe3e6', { f: 'satin' }),
      ...range(4, (i) => { const a = (i * PI) / 2; return cut([[-0.034, -0.022], [0.034, -0.022], [0, 0.034]], 0.008, 'cfd5d9', [dx - 0.19 * sin(a), dy + 0.19 * cos(a), z + 0.077], { r: [0, 0, a * deg], e: 0.002 }); }),
      ...four(bx, by, z + 0.03, 0.1, 0.208, white, 0.07, { f: 'satin' }), ...four(bx, by, z + 0.002, 0.113, 0.208, '12605f', 0.012, { f: 'matte' }), ...[697, 742].map((x) => disc(...P(x, 494), z + 0.018, 0.078, 0.045, 'dcebec', { f: 'satin' })),
      // Shoulders: white, along the top's curve. A slot for the strap at the side, a light in the lower edge.
      tube([[0.24, H + 0.004, -0.02], [0.46, H + 0.004, -0.02], [0.68, 0.94, -0.02], [0.85, 0.83, -0.02]], [0.036, 0.022], white, { m: 1, f: 'gloss', w: 1.5 }),
      box([0.16, 0.03, 0.07, 0.012], '8d9298', [0, H - 0.002, -0.01], { f: 'metal' }), box([0.1, 0.02, 0.03, 0.01], '0f1a1a', [0, H + 0.006, -0.01]), box([0.2, 0.014, 0.022, 0.006], 'eaf6f6', [0, 0.0, 0.03], { f: 'glow' }), box([0.03, 0.1, 0.03, 0.01], '0f3a3a', [-0.992, 0.42, -0.0]),
      box([0.5, 0.022, 0.012, 0.005], '1c8d8c', [0, 0.485, -0.2]), ...[[-0.62, 0.7], [0.62, 0.7], [-0.62, 0.27], [0.62, 0.27]].map(([x, y]) => disc(x, y, -0.199, 0.02, 0.01, '14706f')),
    ],
    view: [-0.35, 0.2],
  };
}

function lite2() {
  const P = front(719, 211, 0.0053), pink = 'f3a6bd', white = 'f7f4f5', edge = 'd8809c', F = 0.105, z = F, H = 1.07;
  const o = oblong(2, H, 0.36, [0, H / 2]);
  const [lx, ly] = P(600, 86), [rx, ry] = P(778, 145), [dx, dy] = P(660, 145), [bx, by] = P(839, 86);
  const small = (x, y) => [disc(...P(x, y), z + 0.012, 0.05, 0.03, white, { f: 'satin' }), ring([0.057, 0.006], edge, [...P(x, y), z + 0.004])];
  return {
    parts: [
      cut(o, F * 2, pink, [0, 0, 0], { e: 0.07, f: 'satin' }), cut(oblong(2.006, H + 0.006, 0.36, [0, H / 2]), 0.012, edge, [0, 0, -0.02], { e: 0.003, f: 'matte' }),
      ...stick(lx, ly, z, { r: 0.12, collar: 'e892ac', well: 'b8627e', post: 'e7e3e5', c: white, tall: 0.1, f: 'satin', j: 0 }), ...stick(rx, ry, z, { r: 0.12, collar: 'e892ac', well: 'b8627e', post: 'e7e3e5', c: white, tall: 0.1, f: 'satin', j: 1 }),
      ...cross(dx, dy, z + 0.004, 0.345, 0.13, 0.012, '8c4a60', { f: 'matte' }), ...cross(dx, dy, z + 0.03, 0.32, 0.105, 0.07, white, { f: 'satin' }), ...four(bx, by, z + 0.025, 0.062, 0.128, white, 0.06, { f: 'satin' }),
      ...small(599, 170), ...small(840, 170),
      // Minus and plus: rings in the shell's own pink; the switch between them.
      ...[660, 779].flatMap((x) => { const [a, b] = P(x, 51); return [disc(a, b, z + 0.006, 0.056, 0.02, 'f0b2c5', { f: 'satin' }), ring([0.06, 0.006], edge, [a, b, z + 0.004])]; }), box([0.06, 0.012, 0.01, 0.003], edge, [...P(660, 51), z + 0.018]), ...cross(...P(779, 51), z + 0.018, 0.06, 0.012, 0.01, edge),
      box([0.12, 0.07, 0.014, 0.034], '5a3040', [...P(719, 51), z + 0.003]), disc(...P(714, 51), z + 0.012, 0.026, 0.02, white),
      // White shoulders and the deeper triggers; two humps behind to hold it by.
      tube([[0.45, H - 0.006, 0.03], [0.68, H - 0.012, 0.03], [0.87, H - 0.1, 0.03], [0.965, H - 0.24, 0.03]], [0.038, 0.026], white, { m: 1, f: 'gloss' }), box([0.36, 0.22, 0.17, 0.07], white, [0.7, H - 0.12, -0.17], { r: [0, 0, -14], m: 1, f: 'gloss' }),
      blob([0.26, 0.44, 0.15, 2.8], pink, [0.7, 0.45, -0.13], { m: 1 }), box([0.16, 0.02, 0.07, 0.01], '8d9298', [0, H - 0.001, -0.01], { f: 'metal' }), disc(0.2, H - 0.0, -0.01, 0.026, 0.02, white, { r: [0, 0, 0] }),
      ...range(4, (i) => box([0.018, 0.014, 0.018, 0.004], i ? 'a35a74' : 'a8f0b0', [-0.09 + i * 0.06, 0.001, 0.0], { f: i ? 'satin' : 'glow' })), ...[[0.32, 0.85], [0.32, 0.2]].map(([x, y]) => disc(x, y, -F - 0.002, 0.02, 0.012, 'a35a74', { m: 1 })),
    ],
    joints: [lean(lx, ly, z), lean(rx, ry, z)],
    view: [-0.35, 0.2],
  };
}

function ultimate2() {
  const P = front(1176, 1385, 0.0048), c = '2b2d32', F = 0.18, z = F, o = (l) => l.map(([x, y]) => P(x, y)), cyan = '2fb4ff';
  const half = o([[1176, 1090], [1240, 1085], [1300, 1090], [1340, 1118], [1362, 1180], [1378, 1255], [1385, 1315], [1374, 1355], [1348, 1370], [1318, 1346], [1290, 1300], [1250, 1277], [1176, 1274]]);
  const [lx, ly] = P(1057, 1138), [rx, ry] = P(1240, 1197), [dx, dy] = P(1121, 1199), [bx, by] = P(1295, 1139);
  const halo = (x, y) => ring([0.142, 0.012], cyan, [x, y, z + 0.01], { f: 'glow' });
  const plate = o([[1080, 1262], [1272, 1262], [1290, 1272], [1306, 1296], [1332, 1360], [1326, 1378], [1026, 1378], [1020, 1360], [1046, 1296], [1062, 1272]]);
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.095, f: 'satin' }), palm(0.82, 0.54, -0.09, 0.44, 0.18, 6, c),
      ...stick(lx, ly, z, { r: 0.108, c: '34363c', tall: 0.11, j: 0 }), ...stick(rx, ry, z, { r: 0.108, c: '34363c', tall: 0.11, j: 1 }), halo(lx, ly), halo(rx, ry),
      disc(dx, dy, z + 0.002, 0.21, 0.014, '232529', { f: 'satin' }), ...cross(dx, dy, z + 0.04, 0.33, 0.1, 0.07, '3d3f46'), disc(dx, dy, z + 0.076, 0.03, 0.006, '232529'),
      // Dark buttons, each with a dot of its own colour.
      ...four(bx, by, z + 0.03, 0.064, 0.138, '15161a', 0.07), ...four(bx, by, z + 0.067, 0.024, 0.138, ['f2b62c', 'e8453c', '46b84a', '3a8fe8'], 0.008, { f: 'satin' }),
      disc(...P(1174, 1111), z + 0.006, 0.05, 0.022, '1b1c20'), ring([0.05, 0.009], 'eef4fa', [...P(1174, 1111), z + 0.016], { f: 'glow' }), ...[[1120, 1110], [1229, 1110], [1147, 1133], [1204, 1135]].map(([x, y]) => disc(...P(x, y), z + 0.006, 0.042, 0.024, '3d3f46')), box([0.09, 0.045, 0.024, 0.02], '3d3f46', [...P(1177, 1166), z + 0.006]), ...range(3, (i) => blob([0.007, 0.007, 0.005], 'd8dde4', [...P(1177, 1191 + i * 8), z + 0.004], { f: 'glow' })),
      tube([[0.38, 1.435, -0.03], [0.55, 1.42, -0.04], [0.71, 1.35, -0.05], [0.82, 1.2, -0.06]], [0.052, 0.036], '3d3f46', { m: 1, f: 'gloss' }), box([0.3, 0.26, 0.2, 0.08], '3d3f46', [0.6, 1.24, -0.22], { r: [18, 0, -12], m: 1, f: 'gloss' }), cut(oblong(0.1, 0.2, 0.045), 0.05, '3d3f46', [0.5, 0.78, -F - 0.01], { m: 1, e: 0.015 }),
      // The charging dock it stands in: a sloping front plate, a deep foot.
      cut(plate, 0.09, '34363c', [0, 0, z + 0.075], { e: 0.03, f: 'satin' }), plan(oblong(1.6, 0.76, 0.2, [0, -0.02]), 0.13, '26282c', [0, 0.065, 0], { e: 0.03, f: 'satin' }), box([1.05, 0.46, 0.3, 0.06], '26282c', [0, 0.27, 0.03]), box([0.8, 0.5, 0.1, 0.05], '303238', [0, 0.3, -0.24]), box([0.13, 0.05, 0.02, 0.018], '0c0d0f', [0, 0.07, -0.36]), box([0.07, 0.012, 0.012, 0.004], 'eef4fa', [0, 0.05, 0.302], { f: 'glow' }),
    ],
    joints: [lean(lx, ly, z), lean(rx, ry, z)],
    view: [-0.35, 0.18],
  };
}

function t7pro() {
  const F = 0.17, z = F, skin = '4fe07a', deep = '1f7f3f';
  const half = [[0, 1.2], [0.3, 1.24], [0.55, 1.23], [0.76, 1.12], [0.88, 0.86], [0.97, 0.46], [1.0, 0.16], [0.92, 0.0], [0.79, 0.04], [0.66, 0.28], [0.52, 0.43], [0.3, 0.48], [0, 0.48]];
  const inset = half.map(([x, y]) => [x * 0.962, 0.66 + (y - 0.66) * 0.945]), [lx, ly, rx, ry, dx, dy, bx, by] = [-0.58, 0.9, 0.29, 0.66, -0.28, 0.66, 0.59, 0.9];
  return {
    parts: [
      // A see-through green shell; through it the frame, a board, the motors and their white light.
      cut(even(inset), F * 1.7, deep, [0, 0, 0], { o: 1, e: 0.09, f: 'satin' }), cut(even(half), F * 2, skin, [0, 0, 0], { o: 1, e: 0.12, f: 'clear' }), cut(even(half.map(([x, y]) => [x * 0.985, 0.66 + (y - 0.66) * 0.978])), F * 1.88, skin, [0, 0, 0], { o: 1, e: 0.11, f: 'clear' }),
      cut(even([[0, 1.05], [0.4, 1.08], [0.72, 0.98], [0.78, 0.8], [0.6, 0.62], [0.3, 0.54], [0, 0.54]]), 0.02, '2fa556', [0, 0, 0.143], { o: 1, e: 0.004, f: 'satin' }), cyl([0.1, 0.1, 0.02, 0.006], '8ff0ac', [0.8, 0.36, 0.146], { r: FACE, m: 1, f: 'glow' }), ...range(4, (i) => box([0.05, 0.022, 0.016, 0.004], 'd9ffe4', [-0.12 + i * 0.08, 0.545, 0.15], { f: 'glow' })), ...[[0.74, 0.62], [0.42, 0.52]].map(([x, y]) => cyl([0.024, 0.024, 0.02, 0.004], 'b9bdc5', [x, y, 0.147], { r: FACE, m: 1, f: 'metal' })),
      ...stick(lx, ly, z, { r: 0.115, collar: '26282c', c: '34363c', tall: 0.1, j: 0 }), ...stick(rx, ry, z, { r: 0.115, collar: '26282c', c: '34363c', tall: 0.1, j: 1 }),
      turn([[0, 0], [0.17, 0, 0.012], [0.175, 0.03, 0.015], [0.09, 0.016], [0, 0.012]], '26282c', [dx, dy, z], { r: FACE, f: 'gloss' }), ...cross(dx, dy, z + 0.035, 0.31, 0.09, 0.045, '34363c'),
      ...four(bx, by, z + 0.03, 0.064, 0.135, '1b1c20', 0.07), ...four(bx, by, z + 0.067, 0.022, 0.135, ['f2c42c', 'e8453c', '58d070', '3a8fe8'], 0.008, { f: 'satin' }),
      disc(0, 1.06, z + 0.0, 0.075, 0.04, 'eef0f3', { f: 'satin' }), ring([0.078, 0.008], '26282c', [0, 1.06, z + 0.016]), ...[-0.13, 0.13].map((x) => disc(x, 0.9, z + 0.002, 0.036, 0.03, '26282c')), box([0.075, 0.035, 0.03, 0.014], '26282c', [0, 0.82, z + 0.002]),
      tube([[0.3, 1.255, -0.03], [0.5, 1.25, -0.04], [0.68, 1.18, -0.05], [0.8, 1.05, -0.06]], [0.054, 0.038], '2f3136', { m: 1, f: 'gloss' }), box([0.29, 0.26, 0.2, 0.08], '2f3136', [0.57, 1.06, -0.22], { r: [18, 0, -14], m: 1, f: 'gloss' }), box([0.4, 0.06, 0.12, 0.03], '2f3136', [0, 1.205, -0.03], { f: 'gloss' }),
      // Two back buttons, textured grips, the green cable.
      cut(oblong(0.11, 0.24, 0.05), 0.05, '2f3136', [0.5, 0.64, -F - 0.012], { m: 1, e: 0.016 }), box([0.13, 0.12, 0.075, 0.025], '26282c', [0, 1.27, -0.03]), tube([[0, 1.32, -0.03], [0.02, 1.42, -0.06], [0.2, 1.5, -0.16], [0.52, 1.44, -0.26], [0.86, 1.28, -0.3], [1.03, 1.1, -0.3], [1.068, 0.99, -0.3]], [0.028, 0.025], '35b45e', { f: 'rubber' }), box([0.08, 0.16, 0.055, 0.016], '26282c', [1.09, 0.93, -0.3], { r: [0, 0, 18] }), box([0.065, 0.1, 0.03, 0.005], 'c9ccd4', [1.127, 0.815, -0.3], { r: [0, 0, 18], f: 'metal' }),
    ],
    joints: [lean(lx, ly, z), lean(rx, ry, z)],
    view: [-0.35, 0.18],
  };
}

function scout() {
  // Dog-bone pad in pale grey: a round pad on a darker field, four buttons on another, two slanting pills.
  const c = 'd3d3da', field = 'a5a4b4', F = 0.1, z = F, [L, R, Y] = [-0.62, 0.62, 0.47];
  const half = [[0, 0.84], [0.3, 0.86], [0.6, 0.94], [0.85, 0.88], [1.04, 0.66], [1.07, 0.4], [0.96, 0.14], [0.74, 0.0], [0.5, 0.02], [0.3, 0.12], [0, 0.13]];
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.075, f: 'satin' }), cut(even(half.map(([x, y]) => [x * 1.003, Y + (y - Y) * 1.006])), 0.012, '7d7c8c', [0, 0, -0.01], { o: 1, e: 0.003, f: 'matte' }),
      disc(L, Y, z + 0.002, 0.33, 0.02, 'c4c4cd', { f: 'satin' }), ...cross(L, Y, z + 0.012, 0.43, 0.16, 0.012, '8b8a99', { f: 'matte' }), ...cross(L, Y, z + 0.035, 0.4, 0.13, 0.06, '3f4048', { f: 'satin' }), disc(L, Y, z + 0.066, 0.045, 0.006, '34353c', { f: 'satin' }),
      disc(R, Y, z + 0.002, 0.385, 0.02, field, { f: 'satin' }),
      // The two pale channels the pairs of buttons lie in.
      ...[1, -1].map((s) => cut(oblong(0.52, 0.215, 0.105), 0.016, 'c4c4cd', [R + s * 0.095, Y - s * 0.095, z + 0.012], { r: [0, 0, 45], e: 0.004, f: 'satin' })),
      // Two hollow lilac buttons, two domed purple ones.
      ...[[0, 1], [-1, 0]].flatMap(([a, b]) => [turn([[0, 0], [0.082, 0, 0.008], [0.084, 0.05, 0.012], [0.065, 0.05, 0.006], [0, 0.034]], 'b3a4dc', [R + a * 0.19, Y + b * 0.19, z + 0.012], { r: FACE, f: 'satin' })]), ...[[1, 0], [0, -1]].map(([a, b]) => blob([0.084, 0.084, 0.05, 2.4], '6a4fb8', [R + a * 0.19, Y + b * 0.19, z + 0.02], { f: 'satin' })),
      ...[-0.1, 0.09].map((x) => cut(oblong(0.18, 0.062, 0.03), 0.045, '5d5c6b', [x, 0.42, z + 0.01], { r: [0, 0, 38], e: 0.014, f: 'rubber' })), ...range(3, (i) => blob([0.009, 0.009, 0.006], i ? '8b8a99' : '6ab8ff', [-0.05 + i * 0.05, 0.22, z + 0.003], { f: i ? 'satin' : 'glow' })), cut(oblong(0.42, 0.07, 0.03), 0.012, 'bdbdc7', [0, 0.7, z + 0.002], { e: 0.003 }),
      tube([[0.3, 0.865, -0.01], [0.55, 0.935, -0.01], [0.8, 0.905, -0.01], [0.95, 0.79, -0.01]], [0.04, 0.034], 'a5a4b4', { m: 1, f: 'gloss' }), box([0.15, 0.024, 0.06, 0.012], '3f4048', [0, 0.84, -0.01]), blob([0.3, 0.3, 0.07, 2.4], 'cbcbd3', [0.68, 0.44, -0.08], { m: 1 }), ...[[0.32, 0.74], [0.32, 0.24]].map(([x, y]) => disc(x, y, -F - 0.002, 0.02, 0.012, '5d5c6b', { m: 1 })), box([0.4, 0.2, 0.012, 0.006], 'bdbdc7', [0, 0.48, -F - 0.001]),
    ],
    view: [-0.35, 0.22],
  };
}

/* ---------- Thumbsticks: a dished rubber cap on a clip with four claws. 1 = 28 mm across. ---------- */
const CAP = 0.3, DISH = CAP - 0.05;
const flat = (pts, d, c, y, turnBy = 0, o) => cut(pts, d, c, [0, y, 0], { r: [-90, 0, turnBy], e: d * 0.35, f: 'rubber', ...o });
const arcOf = (r1, r2, a, b, n = 7) => [...range(n, (i) => { const t = (a + ((b - a) * i) / (n - 1)) / deg; return [r2 * cos(t), r2 * sin(t)]; }), ...range(n, (i) => { const t = (b - ((b - a) * i) / (n - 1)) / deg; return [r1 * cos(t), r1 * sin(t)]; })];
/** `rise`: low, mid or high. The clip is made for a wide round stick (PlayStation) or a smaller one with a steep rim (Xbox). */
function freek({ top, base, rise = 'mid', pad = 'ps', baseF = 'satin', face }) {
  const legs = pad === 'ps' ? { span: 46, h: 0.2, lip: 0 } : { span: 27, h: 0.27, lip: 1 }, y0 = legs.h, high = rise === 'high';
  const y1 = y0 + (high ? 0.42 : rise === 'low' ? 0.05 : 0.13), H = rise === 'low' ? CAP - 0.06 : CAP, drop = CAP - H;
  const claw = (i) => { const m = 45 + i * 90; return [plan(arcOf(0.395, 0.468, m - legs.span / 2, m + legs.span / 2), y0 + 0.03, base, [0, (y0 + 0.03) / 2, 0], { e: 0.012, f: baseF }), ...(legs.lip ? [plan(arcOf(0.33, 0.43, m - legs.span / 2, m + legs.span / 2), 0.045, base, [0, 0.0235, 0], { e: 0.01, f: baseF })] : [])]; };
  const foot = high ? [[0, y0], [0.44, y0, 0.02], [0.475, y0 + 0.05, 0.03], [0.46, y0 + 0.16, 0.05], [0.29, y0 + 0.21, 0.04], [0.265, y0 + 0.3, 0.03], [0.32, y1 + 0.02], [0, y1 + 0.02]] : [[0, y0], [0.45, y0, 0.02], [0.485, y0 + 0.03, 0.02], [0.485, y1 + 0.02], [0, y1 + 0.02]];
  const R = rise === 'low' ? 0.53 : 0.5;
  return {
    low: [[0.468, 0], [R, y1 + 0.06], [0.485, y0 + 0.03]],
    parts: [
      ...range(4, claw).flat(), turn(foot, base, [0, 0, 0], { f: baseF }), ...(baseF === 'clear' ? [cyl([0.43, 0.41, 0.09, 0.02], '26282c', [0, y1 - 0.04, 0], { f: 'soft' })] : [cyl([0.36, 0.36, 0.03, 0.008], '17181b', [0, y0 - 0.008, 0], { f: 'soft' })]), ring([0.3, 0.035], '2b2d32', [0, (baseF === 'clear' ? y1 - 0.08 : y0 - 0.02), 0], { r: FACE, f: 'soft' }),
      turn([[0, 0], [R - 0.045, 0, 0.02], [R, 0.05, 0.035], [R, H - 0.1, 0.05], [R - 0.05, H, 0.035], [0.41, H - 0.004], [0.2, H - 0.045], [0, H - 0.05]], top, [0, y1, 0], { f: 'rubber' }),
      ...face(y1 + DISH - drop),
    ],
  };
}
/** Leans a cap or stick over by `tilt`, turned `yaw` to the side, its lowest point on the floor. */
const tip = ({ parts, low }, tilt, yaw, x, z) => {
  const q = quat([tilt, 0, 0]), y = min(...low.flatMap(([r, h]) => range(24, (i) => new Vector3(r * cos((i * PI) / 12), h, r * sin((i * PI) / 12)).applyQuaternion(q).y)));
  return pose(pose(parts, [tilt, 0, 0], [0, -y, 0]), [0, yaw, 0], [x, 0, z]);
};
/** One stands, one leans on it, showing its top. `s`: -1 has the leaning one at the left. */
const duo = (a, b, { gap = 0.53, tilt = 58, yaw = 20, s = 1 } = {}) => ({ parts: [...pose(a.parts, [0, 0, 0], [-gap * s, 0, -0.06]), ...tip(b, tilt, yaw * s, (gap - 0.05) * s, 0.1)], view: [-0.25 * s, 0.42] });
const XBOX = { s: -1 };

const faces = {
  // A burst in facets: a round middle, eight petals, a toothed ring.
  galaxy: (c, light) => (y) => [
    cyl([0.075, 0.09, 0.03, 0.01], light, [0, y + 0.01, 0], { f: 'satin' }), ...range(8, (i) => flat([[0, 0.095], [0.052, 0.2], [0, 0.285], [-0.052, 0.2]], 0.034, i % 2 ? light : c, y + 0.018, i * 45, { f: 'satin', e: 0.015 })),
    ...range(8, (i) => flat([[0, 0.17], [0.03, 0.255], [0, 0.3], [-0.03, 0.255]], 0.026, c, y + 0.018, i * 45 + 22.5, { f: 'satin', e: 0.01 })), flat(star(0.425, 0.345, 16), 0.04, light, y + 0.034, 0, { f: 'satin', e: 0.014, h: [star(0.315, 0.265, 16)] }),
  ],
  // Long curved cuts winding in to the middle: a disc with the grooves left out, over a darker ground.
  spiral: (c, ground) => (y) => {
    const blade = (i) => { const a0 = (i / 18) * 2 * PI, arm = (off) => range(13, (k) => { const u = k / 12, r = 0.075 + u * 0.325, a = a0 + u * u * 0.95 + (off * (0.35 + u * 0.65)) / r; return [r * cos(a), r * sin(a)]; }); return [...arm(0.011), ...arm(-0.011).reverse()]; };
    return [cyl([0.4, 0.4, 0.014, 0.004], ground, [0, y + 0.0385, 0], { f: 'rubber' }), flat(round(0.43, 48), 0.036, c, y + 0.036, 0, { e: 0.008, h: range(18, blade) }), cyl([0.03, 0.03, 0.012, 0.004], ground, [0, y + 0.053, 0])];
  },
  // A lattice of petals: diamonds between two families of curves, growing outward.
  lotus: (c, ground) => (y) => {
    const n = 24, rs = [0.115, 0.17, 0.232, 0.3, 0.366, 0.42], at = (r, a) => [r * cos(a), r * sin(a)], w = (2 * PI) / n;
    const holes = range(4, (k) => range(n, (i) => { const a = (i + (k % 2) / 2) * w, [r0, r1, r2] = [rs[k], rs[k + 1], rs[k + 2]], s = 0.66, m = r1; return [at(m + (r0 - m) * s, a), at(m, a + (w / 2) * s), at(m + (r2 - m) * s, a), at(m, a - (w / 2) * s)]; })).flat();
    return [cyl([0.41, 0.41, 0.014, 0.004], ground, [0, y + 0.0385, 0], { f: 'rubber' }), flat(round(0.44, 48), 0.034, c, y + 0.036, 0, { e: 0.006, h: holes })];
  },
  // Broken bolts running in from the rim.
  bolts: (c, light) => (y) => [
    ...range(9, (i) => flat([[-0.028, 0.4], [0.03, 0.405], [0.008, 0.29], [0.05, 0.285], [-0.004, 0.1], [0.004, 0.225], [-0.042, 0.235]], 0.034, i % 3 ? light : c, y + 0.022, i * 40, { e: 0.01 })), flat(star(0.085, 0.045, 7), 0.03, light, y + 0.014, 0, { e: 0.01 }), ring([0.42, 0.014], light, [0, y + 0.048, 0], { r: FACE, f: 'rubber' }),
  ],
  // A tread: three rings of chevrons cut through to a darker ground.
  tread: (c, ground) => (y) => {
    const chevron = (r, a) => [[-0.042, r - 0.03], [0, r + 0.01], [0.042, r - 0.03], [0.042, r + 0.006], [0, r + 0.046], [-0.042, r + 0.006]].map(([x, z]) => [x * cos(a) - z * sin(a), x * sin(a) + z * cos(a)]);
    return [cyl([0.41, 0.41, 0.014, 0.004], ground, [0, y + 0.0385, 0], { f: 'rubber' }), flat(round(0.44, 48), 0.034, c, y + 0.036, 0, { e: 0.006, h: [[0.355, 18], [0.25, 12], [0.145, 7]].flatMap(([r, n], k) => range(n, (i) => chevron(r, ((i + (k % 2) / 2) * 2 * PI) / n))) }), cyl([0.045, 0.05, 0.02, 0.008], ground, [0, y + 0.054, 0], { f: 'rubber' })];
  },
  // A ball's panels: a five-sided patch in the middle, five more cut by the rim, seams between.
  ball: (c, patch) => (y) => {
    const five = (r, x = 0, z = 0, f = 0) => round(r, 5, [x, z], PI / 2 + f), seam = (a, b) => { const [dx, dz] = [b[0] - a[0], b[1] - a[1]], l = hypot(dx, dz), n = [(-dz / l) * 0.011, (dx / l) * 0.011]; return [[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]]; };
    const spot = (r, a) => [r * cos(a), r * sin(a)], out = range(5, (i) => PI / 2 + (i * 2 * PI) / 5), lift = 0.024;
    return [flat(five(0.125), 0.034, patch, y + 0.018), ...out.flatMap((a) => [
      flat(seam(spot(0.11, a), spot(0.25, a)), 0.026, patch, y + lift - 0.004), flat(seam(spot(0.245, a), spot(0.3, a + 0.6)), 0.026, patch, y + lift), flat(seam(spot(0.245, a), spot(0.3, a - 0.6)), 0.026, patch, y + lift),
      flat([spot(0.29, a + PI / 5), spot(0.35, a + PI / 5 + 0.27), spot(0.415, a + PI / 5 + 0.2), spot(0.425, a + PI / 5), spot(0.415, a + PI / 5 - 0.2), spot(0.35, a + PI / 5 - 0.27)], 0.034, patch, y + 0.03),
    ])];
  },
  // A palm bending over a little island, fruit all round the rim.
  palm: (c, dark) => (y) => [
    ...range(12, (i) => { const a = (i / 12) * 2 * PI; return blob([0.045, 0.026, 0.034], dark, [0.385 * cos(a), y + 0.042, 0.385 * sin(a)], { r: [0, -a * deg, 0], f: 'rubber' }); }),
    flat([[-0.02, -0.29], [0.035, -0.29], [0.03, -0.12], [0.02, 0.04], [-0.016, 0.04], [-0.01, -0.12]], 0.04, dark, y + 0.024, 0, { e: 0.01 }), flat([[-0.17, -0.3], [0.18, -0.3], [0.1, -0.255], [0, -0.24], [-0.1, -0.255]], 0.036, dark, y + 0.026, 0, { e: 0.01 }),
    // Fronds: each droops along its length, with teeth on its lower side.
    ...[[82, 0.2, 0.2], [38, 0.27, 0.9], [2, 0.29, 1.3], [-38, 0.22, 1.1], [108, 0.22, 0.6], [146, 0.28, 0.9], [180, 0.29, 1.3], [218, 0.22, 1.1]].map(([a, l, k]) => {
      const spine = (u) => [l * u, -k * (l * u) ** 2], n = 6, up = range(7, (i) => { const u = i / 6, [x, z] = spine(u); return [x, z + 0.022 * sin(PI * min(1, u * 0.85 + 0.12))]; }), low = range(n * 2, (i) => { const u = 1 - (i + 0.6) / (n * 2 + 0.4), [x, z] = spine(u); return [x + (i % 2 ? 0 : 0.012), z - (i % 2 ? 0.01 : 0.05 * sin(PI * min(1, u * 0.8 + 0.15)))]; });
      return cut([...up, ...low].map(([x, z]) => (a > 90 ? [x, -z] : [x, z])), 0.036, dark, [0.002, y + 0.036, -0.045], { r: [-90, 0, a], e: 0.008, f: 'rubber' });
    }),
    ...[[-0.03, -0.03], [0.034, -0.026]].map(([x, z]) => blob([0.026, 0.02, 0.026], c, [x, y + 0.052, z], { f: 'rubber' })),
  ],
};
const black = { top: '2b2d32', base: '26282c' };
const galaxyBlack = (rise, pad) => freek({ ...black, rise, pad, face: faces.galaxy('303238', '43464e') });
const inferno = (rise, pad) => freek({ top: 'e02a2a', base: 'eceef1', rise, pad, baseF: 'gloss', face: faces.spiral('e63030', '8f1218') });
const frenzy = (rise, pad) => freek({ top: '7a3fd0', base: '26282c', rise, pad, face: faces.bolts('5a27a8', 'a274ee') });
const clutch = (pad) => freek({ top: 'eef0f2', base: '26282c', rise: 'low', pad, face: faces.tread('f4f5f7', '4a4d55') });
const lotus = (pad) => freek({ top: '35d6d0', base: 'aebcc6', rise: 'mid', pad, baseF: 'clear', face: faces.lotus('3fe0da', '1a9a98') });
const PINK = 'f06ab0', TEAL = '4fc6c8';

/* ---------- Thumb grips: soft caps that stretch over a stick. ---------- */
const dots = [...range(12, (i) => round(0.03, 8, [0.3 * cos((i * PI) / 6), 0.3 * sin((i * PI) / 6)])), ...range(8, (i) => round(0.024, 8, [0.19 * cos((i * PI) / 4 + 0.2), 0.19 * sin((i * PI) / 4 + 0.2)]))];
const grip = (c, ground, holes, extra = []) => ({
  low: [[0.38, 0], [0.42, 0.06], [0.42, 0.14]],
  parts: [
    turn([[0.29, 0, 0.01], [0.38, 0, 0.02], [0.42, 0.06, 0.04], [0.42, 0.15, 0.05], [0.37, 0.215, 0.03], [0.34, 0.2], [0, 0.19], [0, 0.15], [0.33, 0.15, 0.02], [0.33, 0.05, 0.02], [0.29, 0]], c, [0, 0, 0], { f: 'rubber' }),
    cyl([0.345, 0.345, 0.012, 0.004], ground, [0, 0.2, 0], { f: 'rubber' }), flat(round(0.355, 44), 0.026, c, 0.214, 0, { e: 0.006, h: holes }), ...extra,
  ],
});
/** Pairs: one lies flat, its twin leans on it. */
const pairsOf = (list) => list.flatMap(([g, x, z]) => [...pose(g.parts, [0, 0, 0], [x - 0.12, 0, z - 0.3]), ...tip(g, 52, 8, x + 0.1, z + 0.36)]);
const grips8 = () => {
  const g = (c, d) => grip(c, d, dots, [flat(round(0.075, 24), 0.016, d, 0.224, 0, { e: 0.004, h: [round(0.055, 24)] })]);
  return { parts: pairsOf([[g('2f86e8', '1a56a8'), -0.5, -0.72], [g('34363c', '17181b'), 0.5, -0.72], [g('1fc4b4', '0f8378'), -0.5, 0.72], [g('b4b8bf', '7d828a'), 0.5, 0.72]]), view: [-0.3, 0.55] };
};
const gripsGalaxy = () => {
  const night = [[0, 0, 0.1], [0.2, 0.1, 0.05], [-0.18, 0.15, 0.06], [0.06, 0.25, 0.045], [-0.05, -0.24, 0.06], [0.2, -0.15, 0.055], [-0.25, -0.06, 0.045], [-0.1, 0.29, 0.024], [0.29, -0.02, 0.024], [-0.2, -0.22, 0.026], [0.13, -0.27, 0.022], [0.22, 0.22, 0.024]].map(([x, y, r], i) => star(r, r * 0.4, r > 0.04 ? 4 : 5).map(([a, b]) => { const t = i * 0.5; return [x + a * cos(t) - b * sin(t), y + a * sin(t) + b * cos(t)]; }));
  const g = (c, d) => grip(c, d, night);
  return { parts: pairsOf([[g('e8463e', '6e1424'), -0.5, 0], [g('2f8fe6', '16296e'), 0.5, 0]]), view: [-0.3, 0.5] };
};

/* ---------- Stands, docks, chargers. 1 = 100 mm. ---------- */
const usbA = (x, y, z, c = '3a7de0') => [box([0.14, 0.062, 0.02, 0.006], '0a0b0d', [x, y, z]), box([0.115, 0.022, 0.024, 0.003], c, [x, y + 0.008, z])];
const usbC = (x, y, z) => [box([0.095, 0.036, 0.02, 0.017], '0a0b0d', [x, y, z]), box([0.062, 0.01, 0.024, 0.004], '9ba0a8', [x, y, z])];
const hdmi = (x, y, z) => [cut([[-0.075, 0.028], [0.075, 0.028], [0.075, -0.008], [0.055, -0.028], [-0.055, -0.028], [-0.075, -0.008]], 0.02, '0a0b0d', [x, y, z], { e: 0.003 }), box([0.1, 0.012, 0.024, 0.003], '9ba0a8', [x, y + 0.004, z])];
const lan = (x, y, z) => [box([0.15, 0.125, 0.02, 0.008], '0a0b0d', [x, y, z]), ...range(5, (i) => box([0.009, 0.03, 0.022, 0.002], 'd9b45a', [x - 0.036 + i * 0.018, y + 0.036, z])), box([0.03, 0.02, 0.022, 0.004], '7dea6e', [x + 0.05, y - 0.045, z], { f: 'glow' })];
const plug = (x, y, z, r, c, tipC = 'c9ccd4') => pose([box([0.12, 0.2, 0.075, 0.028], c, [0, 0, 0]), box([0.085, 0.09, 0.028, 0.012], tipC, [0, 0.14, 0], { f: 'metal' })], r, [x, y, z]);

function armorStand() {
  // Only the stand: a faceted foot, a plate leaning back like a breastplate, two short arms to lay a pad on.
  const c = '33353b', hi = '4a4d55', dark = '1b1c20', back = [-20, 0, 0], at = [0, 0.52, -0.16];
  const plate = [[-0.3, -0.46], [0.3, -0.46], [0.44, -0.22], [0.5, 0.16], [0.36, 0.42], [0.16, 0.36], [0, 0.42], [-0.16, 0.36], [-0.36, 0.42], [-0.5, 0.16], [-0.44, -0.22]];
  const inner = plate.map(([x, y]) => [x * 0.76, y * 0.76]);
  return {
    parts: [
      plan([[-0.5, 0.5], [0.5, 0.5], [0.66, 0.3], [0.56, -0.44], [0.4, -0.56], [-0.4, -0.56], [-0.56, -0.44], [-0.66, 0.3]], 0.1, c, [0, 0.055, 0], { e: 0.03, f: 'satin' }), plan([[-0.4, 0.4], [0.4, 0.4], [0.53, 0.25], [0.45, -0.34], [0.32, -0.44], [-0.32, -0.44], [-0.45, -0.34], [-0.53, 0.25]], 0.03, hi, [0, 0.108, 0], { e: 0.01, f: 'matte' }), plan(oblong(1.0, 0.86, 0.1), 0.014, '101114', [0, 0.003, -0.02], { e: 0.004, f: 'rubber' }),
      ...pose([cut(plate, 0.09, c, [0, 0, 0], { e: 0.025, f: 'satin' }), cut(inner, 0.05, dark, [0, 0, 0.04], { e: 0.012, f: 'rubber' }), ...[-1, 1].map((q) => cut([[q * 0.05, -0.24], [q * 0.2, -0.26], [q * 0.27, 0.05], [q * 0.17, 0.2], [q * 0.05, 0.14]], 0.03, hi, [0, 0, 0.064], { e: 0.01, f: 'satin' })), cut(inner, 0.03, hi, [0, 0, -0.05], { e: 0.01, f: 'satin' })], back, at),
      // The arms: out of the plate's foot, up again at their ends, a soft pad on each.
      side([[-0.12, 0.2], [0.2, 0.14], [0.36, 0.2], [0.4, 0.36], [0.33, 0.38], [0.27, 0.27], [-0.1, 0.32]], 0.17, c, [0.27, 0, 0], { e: 0.03, f: 'satin', m: 1 }), box([0.12, 0.02, 0.26, 0.008], dark, [0.27, 0.293, 0.1], { r: [7, 0, 0], m: 1, f: 'rubber' }),
      // Behind: the strut from the foot to the plate.
      side([[-0.02, 0.1], [-0.42, 0.1], [-0.46, 0.18], [-0.33, 0.62], [-0.2, 0.66], [-0.14, 0.3]], 0.26, c, [0, 0, 0], { e: 0.03, f: 'satin' }), ...range(3, (i) => box([0.17, 0.026, 0.03, 0.01], hi, [0, 0.28 + i * 0.09, -0.437 + i * 0.0266], { r: [-16, 0, 0] })),
    ],
    view: [-0.5, 0.25],
  };
}

function chargeBase() {
  // White, with two sloping seats side by side; in each a battery on its two contacts, a light in front.
  const white = 'eef0f3', grey = 'c3c8cf', seat = (x, lit) => [
    ...pose([
      cut(oblong(0.82, 0.78, 0.14), 0.08, 'dfe3e8', [0, 0, -0.01], { e: 0.03, f: 'satin' }), cut(oblong(0.7, 0.66, 0.1), 0.02, '2b2d32', [0, 0, 0.034], { e: 0.006, f: 'matte' }),
      // The battery with its cover: rounded, ridged, two gold contacts.
      cut(oblong(0.6, 0.42, 0.09), 0.17, '3b3d44', [0, 0.04, 0.12], { e: 0.05, f: 'satin' }), ...range(3, (i) => box([0.26, 0.016, 0.014, 0.005], '5b5e67', [0, 0.13 - i * 0.05, 0.206])), ...[-0.12, 0.12].map((a) => box([0.07, 0.034, 0.03, 0.008], 'd9b45a', [a, -0.215, 0.07], { f: 'metal' })), box([0.4, 0.05, 0.12, 0.016], white, [0, -0.31, 0.1], { f: 'gloss' }),
    ], [-53.3, 0, 0], [x, 0.462, 0.182]),
    box([0.16, 0.022, 0.014, 0.007], lit, [x, 0.13, 0.5365], { f: 'glow' }),
  ];
  return {
    parts: [
      side(rounded([[0.53, 0.0, 0.03], [0.53, 0.19, 0.05], [-0.18, 0.72, 0.12], [-0.42, 0.72, 0.1], [-0.52, 0.0, 0.04]]), 2.06, white, [0, 0, 0], { e: 0.05, f: 'gloss' }), side([[0.46, 0.008], [0.46, 0.17], [-0.2, 0.67], [-0.38, 0.67], [-0.46, 0.008]], 2.075, grey, [0, 0, 0], { e: 0.01, f: 'satin' }),
      ...seat(-0.5, '6fe07a'), ...seat(0.5, 'f0a53a'),
      plan(oblong(1.9, 0.86, 0.1), 0.02, '5b5e67', [0, 0.006, 0], { e: 0.005, f: 'rubber' }), ...usbA(0.5, 0.18, -0.505, 'eceef2'), box([0.18, 0.09, 0.05, 0.02], '5b5e67', [-0.5, 0.15, -0.51]), tube([[-0.5, 0.15, -0.52], [-0.5, 0.12, -0.66], [-0.3, 0.035, -0.82], [0.2, 0.03, -0.86], [0.62, 0.03, -0.78]], [0.034, 0.028], '3b3d44', { f: 'rubber' }), ...plug(0.72, 0.045, -0.76, [90, 0, -76], '3b3d44'),
    ],
    view: [-0.45, 0.4],
  };
}

function legionDock() {
  // 160 by 73 by 31 mm: a low lip before, a slot, a wedge behind with six ports, the cable rising from its end.
  const c = '303238', w = 1.6;
  return {
    parts: [
      side(rounded([[0.367, 0, 0.015], [0.367, 0.13, 0.03], [0.29, 0.13, 0.02], [0.23, 0.055], [0.03, 0.055], [-0.06, 0.307, 0.03], [-0.2, 0.307, 0.05], [-0.367, 0.03, 0.02], [-0.367, 0, 0.01]]), w, c, [0, 0, 0], { e: 0.02, f: 'satin' }),
      box([w - 0.14, 0.012, 0.18, 0.004], '15161a', [0, 0.059, 0.13], { f: 'rubber' }), box([w - 0.14, 0.24, 0.012, 0.004], '15161a', [0, 0.18, -0.012], { r: [-19.6, 0, 0], f: 'rubber' }), box([w - 0.2, 0.01, 0.01, 0.003], '565962', [0, 0.1315, 0.33]), box([0.34, 0.03, 0.008, 0.004], '565962', [0, 0.065, 0.3675]),
      plan(oblong(w - 0.1, 0.62, 0.05), 0.014, '101114', [0, 0.002, 0], { e: 0.004, f: 'rubber' }),
      // The sloping back and its ports.
      ...pose([box([1.46, 0.23, 0.012, 0.006], '26282c', [0, 0, 0], { f: 'matte' }), ...usbC(-0.62, 0, 0.004), ...lan(-0.41, 0, 0.004), ...usbC(-0.2, 0, 0.004), ...usbA(0.0, 0, 0.004), ...usbA(0.21, 0, 0.004), ...hdmi(0.42, 0, 0.004)], [31.1, 180, 0], [0, 0.172, -0.2865]),
      tube([[-0.68, 0.17, -0.26], [-0.72, 0.17, -0.38], [-0.9, 0.24, -0.46], [-1.0, 0.5, -0.36], [-0.94, 0.86, -0.22], [-0.76, 1.03, -0.12], [-0.52, 1.04, -0.05]], [0.034, 0.03], '3b3d44', { f: 'rubber' }), ...plug(-0.42, 1.035, -0.03, [0, 0, -88], '3b3d44'),
      tube([[-0.68, 0.17, -0.25], [-0.72, 0.17, -0.38]], [0.05, 0.038], '26282c', { f: 'rubber' }),
    ],
    view: [-0.5, 0.35],
  };
}

function sabrentDock() {
  // 123 by 78 by 30 mm, ribbed plastic: a square block behind, a step, a sharp-edged front rail standing proud.
  const w = 1.23, c = '33353b';
  return {
    parts: [
      box([w, 0.1, 0.78, 0.012], c, [0, 0.05, 0], { f: 'satin' }), side([[-0.39, 0.06], [-0.39, 0.3], [-0.06, 0.3], [-0.01, 0.06]], w, c, [0, 0, 0], { e: 0.012, f: 'satin' }), side([[0.2, 0.06], [0.245, 0.2], [0.39, 0.2], [0.39, 0.06]], w + 0.05, '3b3d44', [0, 0, 0], { e: 0.01, f: 'satin' }), side([[0.36, 0.0], [0.36, 0.19], [0.405, 0.19], [0.405, 0.0]], w + 0.05, '43464e', [0, 0, 0], { e: 0.008, f: 'gloss' }),
      box([w - 0.08, 0.2, 0.014, 0.005], '15161a', [0, 0.19, -0.032], { r: [-12, 0, 0], f: 'rubber' }), box([w - 0.08, 0.012, 0.19, 0.004], '15161a', [0, 0.104, 0.1], { f: 'rubber' }), ...range(7, (i) => box([w - 0.1, 0.008, 0.012, 0.003], '43464e', [0, 0.3015, -0.35 + i * 0.043])),
      ...[-0.45, 0.45].flatMap((x) => [-0.28, 0.28].map((z) => cyl([0.06, 0.06, 0.02, 0.005], '0c0d0f', [x, 0.0, z], { f: 'rubber' }))),
      ...pose([...usbA(-0.44, 0, 0), ...usbA(-0.25, 0, 0), ...usbA(-0.06, 0, 0), ...hdmi(0.13, 0, 0), ...usbC(0.3, 0, 0), ...usbC(0.44, 0, 0)], [0, 180, 0], [0, 0.17, -0.388]),
      tube([[-0.61, 0.2, -0.24], [-0.74, 0.2, -0.24], [-0.9, 0.3, -0.26], [-0.94, 0.56, -0.24], [-0.8, 0.78, -0.18], [-0.56, 0.84, -0.12]], [0.032, 0.026], '26282c', { f: 'rubber' }), ...plug(-0.46, 0.845, -0.1, [0, 0, -88], '26282c'), tube([[-0.6, 0.2, -0.24], [-0.7, 0.2, -0.24]], [0.05, 0.036], '26282c', { f: 'rubber' }),
    ],
    view: [-0.5, 0.35],
  };
}

function inlandDock() {
  // Grey metal bent into a chair: a leaning back rest, a turned-up lip, the black hub under it.
  const metal = '8f959e', w = 1.2;
  return {
    parts: [
      side([[0.44, 0.17], [0.44, 0.27], [0.405, 0.27], [0.405, 0.205], [0.12, 0.205], [-0.13, 0.84], [-0.168, 0.826], [0.095, 0.165]], w, metal, [0, 0, 0], { e: 0.01, f: 'metal' }), side([[0.42, 0], [0.42, 0.17], [-0.42, 0.17], [-0.42, 0]], w - 0.04, '2f3136', [0, 0, 0], { e: 0.02, f: 'satin' }),
      side([[0.09, 0.165], [-0.09, 0.62], [-0.13, 0.605], [-0.36, 0.165]], 0.05, metal, [0.42, 0, 0], { e: 0.01, f: 'metal', m: 1 }),
      ...pose([cut(oblong(0.9, 0.38, 0.05), 0.014, '26282c', [0, 0, 0], { e: 0.004, f: 'rubber' })], [-21.5, 0, 0], [0, 0.55, 0.002]), box([0.9, 0.012, 0.22, 0.004], '26282c', [0, 0.209, 0.27], { f: 'rubber' }), box([0.9, 0.05, 0.012, 0.004], '26282c', [0, 0.24, 0.402], { f: 'rubber' }), box([0.03, 0.014, 0.01, 0.004], '6ab8ff', [0.5, 0.085, 0.421], { f: 'glow' }),
      plan(oblong(1.04, 0.72, 0.05), 0.016, '101114', [0, 0.002, 0], { e: 0.004, f: 'rubber' }), ...pose([...usbA(-0.42, 0, 0), ...usbA(-0.22, 0, 0), ...usbA(-0.02, 0, 0), ...hdmi(0.17, 0, 0), ...lan(0.35, 0, 0), ...usbC(0.5, 0, 0)], [0, 180, 0], [0, 0.085, -0.419]),
      tube([[0.57, 0.09, -0.1], [0.72, 0.09, -0.1], [0.88, 0.2, -0.14], [0.94, 0.54, -0.2], [0.84, 0.86, -0.22], [0.6, 0.97, -0.2]], [0.036, 0.028], '3b3d44', { f: 'rubber' }), ...plug(0.5, 0.975, -0.19, [0, 0, 88], '8f959e'),
    ],
    view: [-0.5, 0.3],
  };
}

function omniDock() {
  // 100 by 100 by 25 mm: a flat square hub; half its top lifts to hold a console, an orange plug comes out from under it.
  const c = '3b3d44', orange = 'f08a1e', out = oblong(1, 1, 0.13);
  return {
    parts: [
      plan(out, 0.13, '303238', [0, 0.065, 0], { e: 0.02, f: 'satin' }), plan(rounded([[-0.5, -0.5, 0.13], [0.5, -0.5, 0.13], [0.5, 0.02], [-0.5, 0.02]]), 0.16, c, [0, 0.17, 0], { e: 0.02, f: 'satin' }),
      // The well in front: walls, a ribbed floor.
      ...[-1, 1].map((s) => box([0.035, 0.1, 0.36, 0.01], '303238', [s * 0.482, 0.17, 0.19])), cut([[-0.42, 0], [0.42, 0], [0.42, 0.075], [0.2, 0.075], [0.16, 0.035], [-0.16, 0.035], [-0.2, 0.075], [-0.42, 0.075]], 0.04, '303238', [0, 0.115, 0.48], { e: 0.008 }), ...range(6, (i) => box([0.8, 0.014, 0.016, 0.004], '565962', [0, 0.135, 0.07 + i * 0.06])),
      // The paler lid, its hinge at the middle.
      { ...plan(rounded([[-0.455, 0.0], [0.455, 0.0], [0.455, 0.46, 0.09], [0.14, 0.46], [0.11, 0.43], [-0.11, 0.43], [-0.14, 0.46], [-0.455, 0.46, 0.09]]), 0.028, '7b7f88', [0, 0.236, 0.022], { e: 0.007, f: 'satin' }), j: 0 }, cyl([0.016, 0.016, 0.92, 0.004], '5b5e67', [0, 0.23, 0.026], { r: [0, 0, 90], f: 'metal' }),
      // Ports down the left side and behind.
      ...pose([...usbA(-0.17, 0, 0), ...usbA(0.08, 0, 0)], [0, -90, 0], [-0.498, 0.16, -0.27]), ...pose([...hdmi(-0.27, 0, 0), ...lan(-0.06, 0.0, 0), ...usbC(0.13, 0, 0), ...usbC(0.27, 0, 0)], [0, 180, 0], [0, 0.15, -0.499]),
      tube([[-0.47, 0.06, -0.1], [-0.56, 0.06, 0.06], [-0.6, 0.05, 0.3], [-0.62, 0.05, 0.5], [-0.72, 0.05, 0.64]], [0.036, 0.034], '34363c', { f: 'cloth' }), box([0.05, 0.075, 0.28, 0.02], '26282c', [-0.5, 0.062, -0.14]),
      ...pose([box([0.17, 0.1, 0.26, 0.022], orange, [0, 0.055, 0.0], { f: 'satin' }), box([0.075, 0.09, 0.03, 0.012], 'd4d8de', [0, 0.14, 0.05], { f: 'metal' }), cyl([0.045, 0.045, 0.09, 0.01], orange, [0, 0.052, -0.16], { r: FACE }), box([0.12, 0.02, 0.14, 0.008], 'd9761a', [0, 0.106, 0.045])], [0, -38, 0], [-0.83, 0, 0.79]),
      plan(oblong(0.86, 0.86, 0.09), 0.014, '101114', [0, 0.002, 0], { e: 0.004, f: 'rubber' }),
    ],
    joints: [{ label: 'Lift the lid', at: [0, 0.236, 0.022], axis: [1, 0, 0], by: -68 }],
    view: [-0.35, 0.5],
  };
}

function playCharge() {
  // Two battery packs with their doors, and a long cable in a coil.
  const c = '34363c', pack = [
    cut(oblong(0.62, 0.4, 0.05), 0.2, c, [0, 0.2, 0], { e: 0.03, f: 'satin' }), cut(rounded([[-0.4, 0.0, 0.1], [0.4, 0.0, 0.1], [0.36, 0.46, 0.12], [-0.36, 0.46, 0.12]]), 0.06, '43464e', [0, 0, 0.12], { e: 0.025, f: 'matte' }), box([0.14, 0.05, 0.04, 0.012], '26282c', [0, 0.45, 0.115]), ...range(4, (i) => box([0.32, 0.014, 0.012, 0.004], '5b5e67', [0, 0.14 + i * 0.05, 0.151])),
    ...[-0.17, 0.17].map((x) => box([0.08, 0.1, 0.014, 0.006], 'd9b45a', [x, 0.29, -0.1], { f: 'metal' })), box([0.03, 0.014, 0.01, 0.004], '7dea6e', [0.26, 0.4, 0.148], { f: 'glow' }), box([0.44, 0.07, 0.012, 0.004], '26282c', [0, 0.1, -0.1]),
  ];
  return {
    parts: [
      ...pose(pack, [0, 16, 0], [-0.5, 0, -0.1]), ...pose(pack, [0, -14, 0], [0.5, 0, -0.1]),
      ...[0, 0.062, 0.124].map((y, i) => ring([0.4 - i * 0.012, 0.031], '2f3136', [0, 0.034 + y, 0.62], { r: FACE, f: 'rubber' })), box([0.1, 0.2, 0.17, 0.02], '5b5e67', [-0.39, 0.1, 0.62], { f: 'rubber' }),
      tube([[0.36, 0.16, 0.74], [0.5, 0.1, 0.84], [0.68, 0.04, 0.82], [0.8, 0.035, 0.68]], [0.031, 0.031], '2f3136', { f: 'rubber' }), ...plug(0.86, 0.04, 0.57, [-90, 0, -24], '43464e'),
      tube([[-0.2, 0.05, 0.96], [-0.42, 0.036, 1.06], [-0.68, 0.036, 0.98]], [0.031, 0.031], '2f3136', { f: 'rubber' }), ...plug(-0.79, 0.04, 0.92, [-90, 0, 62], '43464e'),
    ],
    view: [-0.3, 0.4],
  };
}

function mogaClip() {
  // A clamp that hugs a pad's middle, an arm with two locking joints, a sprung cradle for a phone.
  const c = '303238', hi = '4a4d55', green = '5fc05a', knob = (y, z) => [cyl([0.085, 0.085, 0.36, 0.015], c, [0, y, z], { r: [0, 0, 90] }), cyl([0.1, 0.1, 0.07, 0.02], hi, [0.2, y, z], { r: [0, 0, 90], m: 1, f: 'rubber' }), ring([0.055, 0.008], '7b7f88', [0.237, y, z], { r: [0, 90, 0], m: 1 })];
  const holder = pose([
    box([0.52, 0.42, 0.07, 0.03], c, [0, 0, 0], { f: 'satin' }), box([0.42, 0.34, 0.014, 0.006], '17181b', [0, 0, 0.038], { f: 'rubber' }), box([0.2, 0.72, 0.05, 0.016], hi, [0, 0.22, -0.02], { f: 'satin' }),
    // Lower and upper jaws.
    side([[-0.03, -0.24], [0.2, -0.26], [0.24, -0.18], [0.19, -0.17], [0.16, -0.2], [-0.03, -0.18]], 0.58, c, [0, 0, 0], { e: 0.012, f: 'satin' }), side([[-0.05, 0.56], [0.2, 0.58], [0.24, 0.5], [0.19, 0.49], [0.16, 0.52], [-0.05, 0.5]], 0.46, c, [0, 0, 0], { e: 0.012, f: 'satin' }), box([0.5, 0.014, 0.14, 0.005], '17181b', [0, -0.184, 0.08], { f: 'rubber' }), box([0.4, 0.014, 0.14, 0.005], '17181b', [0, 0.504, 0.08], { f: 'rubber' }), box([0.12, 0.05, 0.03, 0.012], '7b7f88', [0, 0.36, 0.012]),
  ], [-14, 0, 0], [0, 1.06, 0.16]);
  return {
    parts: [
      // The base: rests on the pad's face and hooks behind it.
      side(rounded([[0.42, 0.0, 0.03], [0.42, 0.09, 0.04], [-0.02, 0.13, 0.05], [-0.1, 0.24, 0.05], [-0.32, 0.24, 0.05], [-0.36, -0.02, 0.02], [-0.25, -0.02, 0.02], [-0.22, 0.1, 0.03], [-0.1, 0.05, 0.03], [0.1, 0.0, 0.03]]), 0.44, c, [0, 0.02, 0], { e: 0.03, f: 'satin' }), box([0.3, 0.012, 0.22, 0.005], hi, [0, 0.135, 0.2], { r: [5, 0, 0], f: 'rubber' }), box([0.36, 0.012, 0.2, 0.004], '17181b', [0, 0.018, 0.28], { f: 'rubber' }), box([0.03, 0.012, 0.13, 0.004], green, [0.17, 0.138, 0.2], { r: [5, 0, 0], m: 1, f: 'satin' }),
      ...knob(0.27, -0.22), tube([[0, 0.27, -0.22], [0, 0.55, -0.17], [0, 0.8, -0.06]], [0.095, 0.085], c, { w: 0.6 }), box([0.07, 0.34, 0.03, 0.012], hi, [0, 0.55, -0.1], { r: [16, 0, 0], f: 'rubber' }), ...joined(knob(0.86, -0.03), 0), ...joined([tube([[0, 0.86, -0.03], [0, 1.0, 0.09]], [0.08, 0.07], c)], 0), ...joined(holder, 0),
    ],
    joints: [{ label: 'Fold the clip', at: [0, 0.86, -0.03], axis: [1, 0, 0], by: 46 }],
    view: [-0.55, 0.2],
  };
}

/* ---------- Cases. 1 = 100 mm. ---------- */
/** A hard shell in two halves on a hinge along its foot, standing up: back half behind z = 0, lid before it. */
function shell({ w, h, d, r, c, f = 'cloth', lining, zip, piping = [], press = [], bed, slots, wall = 0.05 }) {
  const o = (g) => oblong(w + g * 2, h + g * 2, r + g, [0, h / 2]), hoop = (g, t, col, z, fin) => cut(o(g), t, col, [0, 0, z], { h: [o(-wall)], e: t * 0.25, f: fin }), half = (s) => [
    cut(o(0), d, c, [0, 0, (s * d) / 2], { h: [o(-wall)], e: 0.004, f }), cut(o(0), 0.07, c, [0, 0, s * (d + 0.02)], { e: 0.03, f }), hoop(0.012, 0.035, zip, s * 0.02, 'satin'), ...piping.map(([col, z]) => hoop(0.014, 0.02, col, s * z, 'satin')), cut(o(-wall + 0.004), 0.02, lining, [0, 0, s * (d - 0.02)], { e: 0.004, f: 'soft' }),
  ];
  const back = [...half(-1), cut(o(-wall - 0.006), d * 0.6, lining, [0, 0, -d * 0.62], { e: 0.012, f: 'soft', h: bed }), ...press.map(([p, t, col, fin]) => cut(p, t, col ?? c, [0, 0, -d - 0.05], { e: t * 0.4, f: fin ?? f })).slice(0, 1)];
  const lid = [...half(1), ...press.map(([p, t, col, fin]) => cut(p, t, col ?? c, [0, 0, d + 0.05], { e: t * 0.4, f: fin ?? f })), ...slots];
  return { back, lid };
}
const consoleBed = (w, h, y) => [rounded([[-w / 2, y, h * 0.26], [w / 2, y, h * 0.26], [w / 2, y + h, h * 0.26], [-w / 2, y + h, h * 0.26]])];
const strapHandle = (h, c, rib, span = 0.62, rise = 0.28) => [
  tube([[-span, h - 0.02, 0], [-span * 0.86, h + rise * 0.62, 0], [-span * 0.45, h + rise, 0], [0, h + rise * 1.08, 0], [span * 0.45, h + rise, 0], [span * 0.86, h + rise * 0.62, 0], [span, h - 0.02, 0]], [0.05, 0.05], c, { w: 1.7, f: 'rubber' }), ...range(9, (i) => { const u = (i - 4) / 4; return box([0.03, 0.115, 0.19, 0.014], rib, [u * span * 0.62, h + rise * (1.08 - 0.26 * u * u), 0], { r: [0, 0, -u * 20], f: 'rubber' }); }), box([0.2, 0.05, 0.2, 0.02], c, [span, h + 0.012, 0], { m: 1, f: 'rubber' }),
];
const pull = (x, y, z, c) => [box([0.05, 0.06, 0.05, 0.012], 'b9bdc5', [x, y, z], { f: 'metal' }), box([0.13, 0.13, 0.04, 0.018], c, [x - 0.005, y - 0.09, z + 0.02], { r: [0, 0, 10], f: 'rubber' })];
const cardSlots = (n, across, w, y, z, c) => range(n, (i) => { const x = ((i % across) - (across - 1) / 2) * w, v = y + Math.floor(i / across) * 0.34; return [box([0.24, 0.3, 0.03, 0.02], '17181b', [x, v, z]), box([0.205, 0.255, 0.03, 0.018], c[i % c.length], [x, v + 0.01, z - 0.012], { f: 'satin' })]; }).flat();

function travel2() {
  // For the second console, closed: two pressed panels, a bare red patch, red and white piping, a ribbed handle.
  const [w, h, d] = [2.92, 1.36, 0.26], c = '2b2d33', panel = (s) => rounded([[s * 0.16, 0.2, 0.06], [s * 1.26, 0.2, 0.12], [s * 1.26, h - 0.2, 0.12], [s * 0.16, h - 0.2, 0.06], [s * 0.16, h - 0.42, 0.03], [s * 0.26, h - 0.48, 0.03], [s * 0.26, 0.48, 0.03], [s * 0.16, 0.42, 0.03]]);
  const { back, lid } = shell({ w, h, d, r: 0.24, c, lining: '5b5e67', zip: '1b1c20', piping: [['d8dce2', 0.062], ['e0342e', 0.088]], press: [[oblong(w - 0.3, h - 0.3, 0.16, [0, h / 2]), 0.03, '26282c'], [panel(1), 0.06, '34363d'], [panel(-1), 0.06, '34363d'], [oblong(0.3, 0.34, 0.05, [0, h / 2]), 0.07, 'e0342e', 'rubber'], [oblong(0.25, 0.29, 0.035, [0, h / 2]), 0.082, 'c92620', 'rubber']], bed: consoleBed(2.6, 0.96, 0.2), slots: cardSlots(8, 8, 0.31, h * 0.5, d - 0.055, ['e0342e', 'd8dce2']) });
  return { parts: [...back, ...joined(lid, 0), ...strapHandle(h, '26282c', '43464e'), ...pull(-1.2, h - 0.0, 0.05, 'e0342e')], joints: [{ label: 'Open the case', at: [0, 0, 0], axis: [1, 0, 0], by: 78 }], view: [-0.4, 0.18] };
}
function travel1() {
  // For the first console, lying open: grey lining, the console's place, two little boxes of cards in the lid.
  const [w, h, d] = [2.62, 1.24, 0.27], c = '2b2d33', bed = 2.4;
  const boxes = [-0.6, 0.6].flatMap((x) => [cut(oblong(0.74, 0.62, 0.05, [x, h * 0.55]), 0.09, 'dfe3e8', [0, 0, d - 0.075], { e: 0.02, f: 'clear' }), cut(oblong(0.7, 0.58, 0.04, [x, h * 0.55]), 0.04, 'c4342e', [0, 0, d - 0.06], { e: 0.01, f: 'gloss' }), ...[-0.17, 0.17].flatMap((a) => [-0.14, 0.14].map((b) => box([0.24, 0.2, 0.03, 0.02], '26282c', [x + a, h * 0.55 + b, d - 0.09])))]);
  const { back, lid } = shell({ w, h, d, r: 0.3, c, lining: '6b6f78', zip: '1b1c20', piping: [['b9bdc5', 0.066]], press: [[oblong(w - 0.44, h - 0.44, 0.22, [0, h / 2]), 0.05, '34363d'], [oblong(0.62, 0.3, 0.06, [0, h / 2]), 0.066, 'e0342e', 'rubber'], [oblong(0.56, 0.24, 0.045, [0, h / 2]), 0.076, 'c92620', 'rubber']], bed: consoleBed(2.36, 0.98, 0.13), slots: boxes });
  const open = 104, lay = (l) => pose(pose(l, [-90, 0, 0]), [0, 180, 0], [0, d + 0.08, 0]);
  return {
    parts: [...lay([...back, ...strapHandle(h, '26282c', '43464e', 0.5, 0.24), ...pull(1.0, h, -0.03, 'e0342e'),
      // The console's bed: a paler step, straps of felt.
      cut(consoleBed(2.35, 0.97, 0.135)[0], 0.02, '4a4d55', [0, 0, -d + 0.04], { e: 0.005, f: 'soft' }), box([bed, 0.1, 0.03, 0.012], '34363d', [0, 0.62, -d * 0.36], { f: 'soft' })]), ...joined(lay(pose(lid, [open, 0, 0])), 0)],
    joints: [{ label: 'Close the case', at: [0, d + 0.08, 0], axis: [-1, 0, 0], by: -open }], view: [-0.45, 0.42],
  };
}
function slimCase() {
  // Thin and soft, in dark grey cloth: rubber edge, a loop for the wrist, places for ten cards inside.
  const [w, h, d] = [2.86, 1.3, 0.13], c = '5a5e67';
  const { back, lid } = shell({ w, h, d, r: 0.3, c, lining: '34363d', zip: '26282c', press: [[oblong(w - 0.2, h - 0.2, 0.22, [0, h / 2]), 0.02, '60646e']], bed: consoleBed(2.66, 1.04, 0.13), slots: cardSlots(10, 10, 0.25, h * 0.32, d - 0.05, ['7b7f88', '9ba0a8']), wall: 0.04 });
  return { parts: [...back, ...joined(lid, 0), ...pull(1.06, h, 0.0, '26282c'), box([0.1, 0.1, 0.07, 0.02], '26282c', [-1.45, 0.95, -0.02]), tube([[-1.46, 0.98, -0.02], [-1.62, 0.9, 0], [-1.72, 0.6, 0.03], [-1.68, 0.24, 0.05], [-1.6, 0.16, 0.05], [-1.55, 0.3, 0.03], [-1.56, 0.65, 0.0], [-1.46, 0.92, -0.02]], [0.026, 0.026], '43464e', { w: 1.8, f: 'cloth' })], joints: [{ label: 'Open the case', at: [0, 0, 0], axis: [1, 0, 0], by: 80 }], view: [-0.4, 0.18] };
}

/** Snap-on covers for a handheld: a tray behind the tablet, a sleeve with openings for each controller. */
function covers({ W, H, w, d, back, left, right, f, rim, inside, split = 0.03, low, extra = [] }) {
  const T = W - 2 * w - split * 2, t = 0.045, tray = oblong(T, H, 0.05, [0, H / 2]), hole = oblong(T - t * 2, H - t * 2, 0.03, [0, H / 2]);
  const sleeve = (s, c, j) => {
    const x = s * (W / 2 - w), o = rounded([[0, 0], [w, 0, w * 0.82], [w, H, w * 0.82], [0, H]]).map(([a, b]) => [x + s * a, b]), wall = rounded([[-0.001, t], [w - t, t, w * 0.7], [w - t, H - t, w * 0.7], [-0.001, H - t]]).map(([a, b]) => [x + s * a, b]);
    const [sy, by] = s < 0 ? [0.73, 0.46] : [0.46, 0.73], m = x + s * w * 0.48, face = [round(0.105, 24, [m, sy * H]), round(0.125, 24, [m, by * H]), oblong(0.1, 0.06, 0.02, [x + s * 0.1, 0.9 * H]), oblong(0.1, 0.1, 0.04, [x + s * 0.12, low * H])];
    return joined([
      cut(o, 0.03, c, [0, 0, d / 2], { e: 0.01, f, h: face }), cut(o, 0.03, c, [0, 0, -d / 2], { e: 0.01, f }), cut([...rounded([[0, 0], [w, 0, w * 0.82], [w, H, w * 0.82], [0, H]]), ...rounded([[0, H - t], [w - t, H - t, w * 0.7], [w - t, t, w * 0.7], [0, t]])].map(([a, b]) => [x + s * a, b]), d, c, [0, 0, 0], { e: 0.008, f }),
      ...(rim ? [cut(o, 0.008, rim, [0, 0, d / 2 + 0.013], { e: 0.002, f: 'gloss', h: [o.map(([a, b]) => [a + (m - a) * 0.045, H / 2 + (b - H / 2) * 0.982])] }), cut(o, 0.008, rim, [0, 0, -d / 2 - 0.013], { e: 0.002, f: 'gloss', h: [o.map(([a, b]) => [a + (m - a) * 0.045, H / 2 + (b - H / 2) * 0.982])] }), ...face.slice(0, 2).map((_, i) => ring([i ? 0.129 : 0.109, 0.006], rim, [m, (i ? by : sy) * H, d / 2 + 0.013], { f: 'gloss' }))] : [ring([0.109, 0.007], inside, [m, sy * H, d / 2 + 0.012]), ring([0.129, 0.007], inside, [m, by * H, d / 2 + 0.012]), cut(wall, 0.008, inside, [0, 0, -d / 2 + 0.02], { e: 0.002, f: 'matte' })]),
    ], j);
  };
  return [
    cut(tray, d, back, [0, 0, 0], { e: 0.012, f, h: [hole] }), cut(tray, 0.03, back, [0, 0, -d / 2 + 0.004], { e: 0.01, f, h: [oblong(T * 0.5, 0.12, 0.05, [0, H * 0.84])] }),
    ...(rim ? [1, -1].map((s) => cut(tray, 0.01, rim, [0, 0, s * (d / 2 + 0.003)], { e: 0.002, f: 'gloss', h: [oblong(T - 0.03, H - 0.03, 0.04, [0, H / 2])] })) : []), ...sleeve(-1, left, 0), ...sleeve(1, right, 1), ...extra,
  ];
}
const slideApart = [{ label: 'Take off the left cover', to: [-0.4, 0, 0] }, { label: 'Take off the right cover', to: [0.4, 0, 0] }];
const clearCase = () => ({ parts: covers({ W: 2.78, H: 1.2, w: 0.39, d: 0.2, back: 'cfe0f0', left: 'cfe0f0', right: 'cfe0f0', f: 'clear', rim: 'e6eef6', low: 0.27, extra: [
  // Soft corners, and a leg's opening behind with its own rim.
  ...[-1, 1].flatMap((s) => [0.05, 1.15].map((y) => box([0.12, 0.06, 0.21, 0.02], 'dbe7f2', [s * 0.86, y, 0], { f: 'clear' }))), cut(oblong(1.7, 0.34, 0.06, [0, 0.3]), 0.012, 'e6eef6', [0, 0, -0.118], { e: 0.003, f: 'gloss', h: [oblong(1.66, 0.3, 0.05, [0, 0.3])] }),
] }), joints: slideApart, view: [-0.4, 0.2] });
const thinCase = () => ({ parts: covers({ W: 2.46, H: 1.05, w: 0.36, d: 0.18, back: '3b3d44', left: '1f8fe0', right: 'e2362f', f: 'matte', inside: '15161a', low: 0.25, extra: [
  // The sheet of glass for its screen, leaning in front.
  ...pose([cut(oblong(1.66, 0.94, 0.05, [0, 0.47]), 0.022, 'bfe0f5', [0, 0, 0], { e: 0.005, f: 'clear' }), cut(oblong(1.66, 0.94, 0.05, [0, 0.47]), 0.014, 'dcecf7', [0, 0, 0], { e: 0.003, f: 'gloss', h: [oblong(1.63, 0.91, 0.04, [0, 0.47])] })], [-15, 0, 0], [0.12, 0.004, 0.42]),
] }), joints: slideApart, view: [-0.4, 0.2] });

function swiftGrip() {
  // A frame the console drops into: full handles at both ends, a rail below with five cards in it.
  const c = '303238', soft = '3b3d44', [W, H] = [2.84, 1.2];
  const frame = rounded([[-W / 2, 0.0, 0.3], [W / 2, 0.0, 0.3], [W / 2, H, 0.3], [-W / 2, H, 0.3]]), open = oblong(1.72, 0.66, 0.08, [0, 0.72]);
  return {
    parts: [
      cut(frame, 0.05, c, [0, 0, -0.05], { e: 0.015, f: 'satin', h: [open] }),
      // The edge that grips the console: open over the buttons on top.
      cut(rounded([[-W / 2 - 0.03, -0.03, 0.32], [W / 2 + 0.03, -0.03, 0.32], [W / 2 + 0.03, 0.8], [W / 2 - 0.03, 0.8], [W / 2 - 0.03, 0.03, 0.27], [-W / 2 + 0.03, 0.03, 0.27], [-W / 2 + 0.03, 0.8], [-W / 2 - 0.03, 0.8]]), 0.24, soft, [0, 0, 0.05], { e: 0.02, f: 'satin' }), box([0.34, 0.07, 0.24, 0.02], soft, [0, H - 0.005, 0.05]), box([0.34, 0.05, 0.05, 0.02], soft, [0, H - 0.03, 0.17]), box([1.7, 0.012, 0.012, 0.004], '5b5e67', [0, 0.385, -0.02]),
      // The handles, full behind, with a ridged hold.
      blob([0.27, 0.62, 0.2, 2.6, 0.86, 0.8], soft, [1.17, 0.48, -0.262], { m: 1, f: 'rubber', r: [0, 0, 5] }), ...range(6, (i) => box([0.24, 0.018, 0.02, 0.008], '5b5e67', [1.18, 0.26 + i * 0.085, -0.458 + Math.abs(i - 1.6) ** 2 * 0.0022], { m: 1, f: 'rubber' })),
      box([0.36, 0.7, 0.012, 0.005], '232529', [1.14, 0.56, -0.022], { m: 1, f: 'rubber' }),
      // The rail: a long box behind the foot; its door, and the cards' red tops.
      box([1.72, 0.32, 0.16, 0.04], c, [0, 0.2, -0.14], { f: 'satin' }), ...range(5, (i) => box([0.24, 0.24, 0.04, 0.02], 'e0342e', [-0.62 + i * 0.31, 0.32, -0.13], { f: 'satin' })), ...range(5, (i) => box([0.17, 0.05, 0.046, 0.01], 'a81f1c', [-0.62 + i * 0.31, 0.405, -0.13])), { ...box([1.6, 0.28, 0.03, 0.02], soft, [0, 0.2, -0.228], { f: 'satin' }), j: 0 }, { ...box([0.3, 0.03, 0.02, 0.01], '7b7f88', [0, 0.3, -0.246]), j: 0 },
    ],
    joints: [{ label: 'Open the card door', at: [0, 0.07, -0.228], axis: [1, 0, 0], by: -70 }],
    view: [-0.45, 0.24],
  };
}

/* ---------- Memory cards: 11 by 15 mm. 1 = 6 mm. ---------- */
/** Standing on its foot, the notch at its right, contacts behind at the top. */
const MICRO = [[-0.9, 0.06], [-0.84, 0], [0.84, 0], [0.9, 0.06], [0.9, 1.38], [0.72, 1.56], [0.72, 1.74], [0.79, 1.81], [0.79, 2.42], [0.73, 2.48], [-0.84, 2.48], [-0.9, 2.42]];
const contacts = (n = 8) => [cut(MICRO.map(([x, y]) => [x * 0.965, 1.24 + (y - 1.24) * 0.975]), 0.02, '26282c', [0, 0, -0.066], { e: 0.005, f: 'satin' }), ...range(n, (i) => cut(oblong(0.13, 0.46, 0.03), 0.014, 'dcb65c', [-0.7 + i * 0.187, 2.12 - (i % 3 === 1 ? 0.03 : 0), -0.079], { e: 0.003, f: 'gloss' }))];
const micro = (c, body = c) => [cut(MICRO, 0.12, body, [0, 0, 0], { e: 0.02, f: 'satin' }), box([1.7, 0.13, 0.05, 0.02], c, [0, 0.095, 0.06], { f: 'satin' }), box([1.7, 0.02, 0.012, 0.004], '17181b', [0, 0.18, 0.06])];
const band = (y0, y1, c, o) => cut(rounded([[-0.86, y0, 0.03], [0.86, y0, 0.03], [y1 > 1.5 ? 0.68 : 0.86, y1, 0.03], [-0.86, y1, 0.03]]), 0.016, c, [0, 0, 0.0625], { e: 0.004, f: 'satin', ...o });
const extremePlus = () => ({ parts: [...micro('c42026'), ...contacts(), band(0.24, 1.18, 'd62a2c'),
  // Red below, gold above, parted by a slanting edge.
  cut([[-0.86, 1.02], [0.86, 1.3], [0.86, 1.36], [0.68, 1.54], [0.68, 1.76], [0.75, 1.83], [0.75, 2.4], [0.7, 2.44], [-0.81, 2.44], [-0.86, 2.39]], 0.022, 'dcaa45', [0, 0, 0.0655], { e: 0.005, f: 'satin' }), cut([[-0.86, 0.97], [0.86, 1.25], [0.86, 1.3], [-0.86, 1.02]], 0.026, 'f6efe0', [0, 0, 0.0655], { e: 0.004 })], view: [-0.4, 0.14] });
function outdoors() {
  // Two in blaze orange: one shows its face, a ridge of hills in low relief, the other its back.
  const c = 'f5761a', face = [...micro(c), ...contacts(), cut([[-0.86, 0.24], [0.86, 0.24], [0.86, 0.72], [0.5, 1.02], [0.24, 0.8], [-0.12, 1.24], [-0.5, 0.82], [-0.86, 1.04]], 0.018, 'd95a0c', [0, 0, 0.0625], { e: 0.004 }), cut([[-0.86, 0.24], [0.86, 0.24], [0.86, 0.5], [0.4, 0.66], [-0.1, 0.5], [-0.5, 0.62], [-0.86, 0.52]], 0.018, '3b3d44', [0, 0, 0.0665], { e: 0.004 })];
  return { parts: [...pose(face, [-8, 14, 0], [-0.62, 0.02, 0.2]), ...pose(face, [8, 196, 0], [0.92, 0.02, -0.34])], view: [-0.2, 0.16] };
}
function t7card() {
  // Lying on its long side: deep blue, a ridge at the left to pull it by, a white back.
  const o = MICRO.map(([x, y]) => [y - 1.24, 0.9 - x]).map(([x, y]) => [-x, 1.8 - y]).map(([x, y]) => [-x, y]), blue = '1f4fb4';
  return {
    parts: [
      cut(o, 0.08, blue, [0, 0, 0.022], { e: 0.02, f: 'satin' }), cut(o, 0.05, 'eef0f3', [0, 0, -0.036], { e: 0.014, f: 'satin' }), box([0.16, 1.7, 0.05, 0.022], '2a5cc6', [-1.14, 0.9, 0.062], { f: 'satin' }), box([0.018, 1.7, 0.012, 0.004], '122f74', [-1.045, 0.9, 0.063]),
      // Two quiet stripes in place of the print.
      box([0.03, 1.4, 0.01, 0.004], '4f86ee', [-0.9, 0.9, 0.063]), cut([[0.3, 0.2], [0.55, 0.2], [-0.1, 1.6], [-0.35, 1.6]], 0.012, '2a5cc6', [0, 0, 0.063], { e: 0.003 }), cut([[0.66, 0.2], [0.74, 0.2], [0.09, 1.6], [0.01, 1.6]], 0.012, '4f86ee', [0, 0, 0.063], { e: 0.003 }),
      ...range(8, (i) => cut(oblong(0.46, 0.13, 0.03), 0.014, 'dcb65c', [0.88, 0.2 + i * 0.187, -0.064], { e: 0.003, f: 'gloss' })),
    ],
    view: [-0.35, 0.12],
  };
}

/* ---------- A colour puzzle, a tool roll. ---------- */
function chromaCube() {
  // Three rows of notched rails, one behind and above the other; twelve cubes stand in them on their edges.
  const wood = 'dcb27a', edge = 'b98750', s = 0.4, half = s * Math.SQRT1_2, pitch = 0.66, X = 1.44, colours = ['d9322e', 'f0802a', 'f6cf35', '7cc242', '2f8f4a', '35b8b0', '58b4ea', '2b57b8', '7a49b0', 'ee7fb0', '7b4a2c', 'f1ede4'];
  const rail = (y) => [[-X, 0], [X, 0], [X, y], ...range(4, (i) => { const x = (1.5 - i) * pitch; return [[x + half * 0.8, y], [x, y - half * 0.8], [x - half * 0.8, y]]; }).flat(), [-X, y]];
  return {
    parts: [
      plan(oblong(X * 2, 1.98, 0.05), 0.08, wood, [0, 0.04, 0], { e: 0.012, f: 'satin' }), plan(oblong(X * 2 + 0.006, 1.986, 0.05), 0.02, edge, [0, 0.04, 0], { e: 0.004, f: 'matte' }),
      ...[0, 1, 2].flatMap((r) => { const y = 0.46 + r * 0.2, z = 0.6 - r * 0.6; return [...[-0.13, 0.13].flatMap((q) => [cut(rail(y), 0.07, wood, [0, 0.07, z + q], { e: 0.008, f: 'satin' }), cut(rail(y).map(([a, b]) => [a * 1.002, b + 0.003]), 0.026, edge, [0, 0.07, z + q], { e: 0.002, f: 'matte' })]), ...range(4, (i) => box([s, s, s, 0.025], colours[r * 4 + i], [(i - 1.5) * pitch, 0.07 + y - half * 0.8 + half * 1.0 + 0.004, z], { r: [0, 0, 45], f: 'satin' }))]; }),
      // The ends, tongued into the foot, and the cards in their slot at the back.
      side([[0.9, 0.0], [0.9, 0.42], [0.3, 0.62], [-0.3, 0.82], [-0.94, 1.0], [-0.94, 0]], 0.07, wood, [X, 0.0, 0], { m: 1, e: 0.01, f: 'satin' }), ...[-0.6, 0, 0.6].map((z) => box([0.076, 0.1, 0.16, 0.006], edge, [X, 0.05, z], { m: 1, f: 'matte' })),
      box([1.5, 0.78, 0.09, 0.02], 'f3efe6', [0, 0.5, -0.905], { f: 'matte' }), box([1.46, 0.8, 0.02, 0.01], '2f8fd0', [0, 0.51, -0.952], { f: 'satin' }), box([2.8, 0.34, 0.05, 0.012], wood, [0, 0.22, -0.985]),
    ],
    view: [-0.45, 0.42],
  };
}

function toolkit() {
  // The roll stands open in three folds; tools in its pockets, the case of bits in front with the driver.
  const cloth = '2f3136', dark = '26282c', seam = '4a4d55', blue = '2f7fe0', steel = 'c3c8cf', H = 1.36;
  const sheet = (w) => [cut(oblong(w, H, 0.04, [0, H / 2]), 0.05, cloth, [0, 0, 0], { e: 0.012, f: 'cloth' }), box([w - 0.03, 0.03, 0.062, 0.008], seam, [0, H - 0.015, 0], { f: 'matte' }), box([w - 0.03, 0.03, 0.062, 0.008], seam, [0, 0.016, 0], { f: 'matte' })];
  const pocket = (x, w, h, y = 0.05) => [box([w, h, 0.07, 0.02], dark, [x, y + h / 2, 0.05], { f: 'cloth' }), box([w, 0.022, 0.076, 0.006], seam, [x, y + h, 0.05], { f: 'matte' })];
  const middle = [
    ...sheet(1.7), ...pocket(-0.46, 0.68, 0.52), cut(oblong(0.52, 0.4, 0.04), 0.02, '9fb4cc', [-0.46, 0.68, 0.05], { e: 0.005, f: 'gloss' }), ...range(5, (i) => pocket(0.05 + i * 0.165, 0.155, 0.6)).flat(),
    // A brush, an opening tool, a steel and a black spudger, bent tweezers.
    box([0.1, 0.46, 0.05, 0.02], blue, [0.05, 0.84, 0.05], { f: 'satin' }), ...range(3, (i) => box([0.024, 0.12, 0.04, 0.008], '15161a', [0.018 + i * 0.032, 1.11, 0.05], { f: 'matte' })), box([0.09, 0.26, 0.03, 0.012], blue, [0.215, 0.76, 0.05], { f: 'satin' }), box([0.028, 0.4, 0.024, 0.008], '43464e', [0.38, 0.78, 0.05]), box([0.07, 0.24, 0.018, 0.012], steel, [0.38, 1.05, 0.05], { f: 'metal' }), cyl([0.012, 0.03, 0.46, 0.006], '43464e', [0.545, 0.86, 0.05]), ...[-1, 1].map((s) => tube([[0.71 + s * 0.026, 0.62, 0.05], [0.71 + s * 0.022, 0.92, 0.05], [0.74 + s * 0.006, 1.08, 0.05], [0.79, 1.18, 0.05]], [0.02, 0.007], '565962', { f: 'metal' })),
    // The flap over the top with its picks.
    ...pose([box([0.94, 0.52, 0.04, 0.02], cloth, [0, 0.26, 0], { f: 'cloth' }), box([0.9, 0.018, 0.05, 0.005], seam, [0, 0.5, 0], { f: 'matte' }), ...[[-0.14, 0.32, 8, dark], [0.12, 0.33, -14, dark]].map(([x, y, a, c]) => box([0.24, 0.24, 0.03, 0.012], c, [x, y, 0.026], { r: [0, 0, a], f: 'cloth' })), ...[[-0.07, 0.2, 170], [0.05, 0.19, 196]].map(([x, y, a], i) => cut(rounded([[-0.13, -0.09, 0.05], [0.13, -0.09, 0.05], [0, 0.14, 0.04]]), 0.014, i ? '4f98f0' : blue, [x, y, 0.048 + i * 0.012], { r: [0, 0, a], e: 0.004, f: 'gloss' }))], [-8, 0, 0], [0.36, H - 0.03, 0]),
  ];
  const left = [...sheet(0.8), ...pocket(0, 0.68, 0.44), box([0.5, 0.52, 0.1, 0.03], '34363d', [0, 0.72, 0.08], { f: 'satin' }), box([0.5, 0.26, 0.04, 0.02], '34363d', [0, 1.26, 0.06], { f: 'satin' }), ...range(6, (i) => cyl([i ? 0.017 : 0.034, 0.02, 0.26, 0.008], i % 2 ? 'eef0f3' : i ? steel : 'f4f5f7', [-0.18 + i * 0.074, 1.05 - (i % 3) * 0.03, 0.08], { f: i % 2 ? 'satin' : 'metal' }))];
  const right = [...sheet(0.86), box([0.6, 1.02, 0.12, 0.03], dark, [0, 0.62, 0.07], { f: 'cloth' }), box([0.6, 0.06, 0.14, 0.02], seam, [0, 1.13, 0.07], { f: 'matte' })];
  // Three folds, edge to edge.
  const fold = (w, a, s) => [s * (0.85 + (w / 2) * cos(a / deg)), 0, (w / 2) * sin(a / deg)];
  const bits = pose([
    box([0.74, 0.13, 1.16, 0.05], '34363d', [0, 0.065, 0], { f: 'satin' }), box([0.66, 0.02, 1.08, 0.03], dark, [0, 0.135, 0], { f: 'matte' }), ...range(4, (r) => range(4, (k) => cyl([0.017, 0.028, 0.17 + ((r + k) % 3) * 0.02, 0.006], steel, [-0.26 + k * 0.095, 0.225, -0.4 + r * 0.25], { f: 'metal' }))).flat(), 
    cyl([0.055, 0.062, 0.78, 0.015], '15161a', [0.2, 0.18, 0.08], { r: [90, 0, 0], f: 'rubber' }), ...range(5, (i) => ring([0.06, 0.006], seam, [0.2, 0.18, -0.12 + i * 0.05])), cyl([0.066, 0.066, 0.13, 0.02], blue, [0.2, 0.18, -0.38], { r: [90, 0, 0], f: 'satin' }), cyl([0.03, 0.03, 0.05, 0.008], steel, [0.2, 0.18, 0.49], { r: [90, 0, 0], f: 'metal' }), ...[-0.31, 0.31].flatMap((x) => [-0.52, 0.52].map((z) => cyl([0.03, 0.03, 0.012, 0.004], 'eef0f3', [x, 0.146, z]))),
  ], [0, -24, 0], [0.5, 0.0, 0.92]);
  return { parts: [...middle, ...pose(left, [0, 48, 0], fold(0.8, 48, -1)), ...pose(right, [0, -44, 0], fold(0.86, 44, 1)), ...bits], view: [-0.2, 0.36] };
}

const g = (id) => `g-microcenter-${id}`;
export default {
  [g(674400)]: nintendoSwitch(),
  [g(659554)]: armorStand(), [g(606369)]: genesis6(), [g(692398)]: ultimate2c(), [g(703058)]: zero2(),
  // 360 by 275 by 3 mm, one pale grey, its corner lifting, a small white tab at the back edge.
  [g(634961)]: { parts: [...mat({ w: 3.6, d: 2.75, t: 0.034, r: 0.13, L: 1.3, rise: 0.42, top: '9b9fa7', base: '6b6f78', flip: 1 }), box([0.26, 0.012, 0.1, 0.004], 'f2f4f6', [1.1, 0.036, -1.31], { f: 'satin' })], view: [-0.4, 0.88] },
  [g(711066)]: gripsGalaxy(), [g(697395)]: clearCase(), [g(663960)]: thinCase(), [g(697667)]: swiftGrip(), [g(504274)]: travel1(), [g(695301)]: travel2(), [g(696094)]: slimCase(), [g(679554)]: chromaCube(),
  [g(696493)]: grips8(), [g(696492)]: duo(lotus('ps'), lotus('ps')), [g(696495)]: duo(galaxyBlack('mid', 'ps'), galaxyBlack('high', 'ps')),
  [g(700949)]: duo(frenzy('mid', 'ps'), frenzy('high', 'ps')), [g(700953)]: duo(inferno('mid', 'ps'), inferno('high', 'ps')), [g(711068)]: duo(clutch('ps'), clutch('ps')),
  [g(711144)]: duo(freek({ top: PINK, base: '3f7fe0', face: faces.ball(PINK, '3f7fe0') }), freek({ top: '3f7fe0', base: PINK, face: faces.ball('3f7fe0', PINK) })),
  [g(711100)]: duo(freek({ top: TEAL, base: PINK, face: faces.palm(TEAL, '2f9fa4') }), freek({ top: PINK, base: TEAL, face: faces.palm(PINK, 'c43f86') })),
  [g(629540)]: mogaClip(), [g(696496)]: duo(clutch('xbox'), clutch('xbox'), { tilt: 70, yaw: 14, s: -1 }),
  [g(700935)]: duo(galaxyBlack('high', 'xbox'), galaxyBlack('mid', 'xbox'), XBOX), [g(700952)]: duo(frenzy('high', 'xbox'), frenzy('mid', 'xbox'), XBOX), [g(700999)]: duo(inferno('high', 'xbox'), inferno('mid', 'xbox'), XBOX), [g(701001)]: duo(lotus('xbox'), lotus('xbox'), { tilt: 70, yaw: 14, s: -1 }),
  [g(670031)]: playCharge(), [g(708625)]: inlandDock(), [g(664042)]: sabrentDock(), [g(606100)]: scout(), [g(703060)]: lite2(), [g(703061)]: ultimate2(), [g(714329)]: t7pro(),
  [g(712522)]: extremePlus(), [g(675324)]: outdoors(), [g(708995)]: t7card(), [g(714032)]: toolkit(), [g(663966)]: chargeBase(), [g(699011)]: legionDock(), [g(699144)]: omniDock(),
};
