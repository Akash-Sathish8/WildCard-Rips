/** eStarland: pads and guitars for old consoles, charging docks, cases, small consoles. Shapes by eye; no picture is used, no lettering. */
import { Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, hull, ring, rounded, tube, turn } from '../kit.mjs';
import microcenter from './mc-controllers.mjs';

const { cos, sin, PI, min, abs } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const many = (n, f) => range(n, f).flat();

/** A part's twin on the other side, as a part of its own. */
const twin = ({ m: _m, ...q }) => {
  const o = { ...q, at: [-(q.at?.[0] ?? 0), q.at?.[1] ?? 0, q.at?.[2] ?? 0], ...(q.r ? { r: [q.r[0], -q.r[1], -q.r[2]] } : {}) };
  if (q.s === 'tube') o.p = q.p.map(([x, y, z]) => [-x, y, z]);
  if (q.s === 'hull') o.p = q.p.map(([z, a, f, t, n, x = 0]) => [z, a, f, t, n, -x]);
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
/** A hull that rises: [height, half width, front, back, how square, middle]. */
const rise = (rows, c, o) => hull(rows.map(([y, a, front, back, n = 5, x = 0]) => [y, a, -front, -back, n, x]), c, { r: [-90, 0, 0], ...o });
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
const round = (r, n = 20, [x, y] = [0, 0], from = 0) => range(n, (i) => [x + r * cos((i / n) * 2 * PI + from), y + r * sin((i / n) * 2 * PI + from)]);
const even = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
const scaled = (pts, k, [cx, cy], ky = k) => pts.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * ky]);
const disc = (x, y, z, r, h, c, o) => cyl([r, r * 1.03, h, min(0.012, h / 3)], c, [x, y, z], { r: FACE, f: 'gloss', ...o });
const four = (x, y, z, r, gap, c, h = 0.05, o) => [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b], i) => disc(x + a * gap, y + b * gap, z, r, h, Array.isArray(c) ? c[i] : c, o));
const cross = (x, y, z, size, w, h, c, o) => [box([size, w, h, 0.014], c, [x, y, z], { f: 'satin', ...o }), box([w, size, h, 0.014], c, [x, y, z], { f: 'satin', ...o })];
const lean = (x, y, z, label = 'Tilt the stick') => ({ label, at: [x, y, z], axis: [1, -0.5, 0], by: 16, press: 1 });
const lead = (pts, c = '4a4d57', t = 0.026) => tube(pts, [t, t], c, { f: 'rubber' });
const plug = (x, y, z, r, c, tip = 'c9ccd4') => pose([box([0.12, 0.2, 0.075, 0.028], c, [0, 0, 0]), box([0.085, 0.09, 0.028, 0.012], tip, [0, 0.14, 0], { f: 'metal' })], r, [x, y, z]);
const usbC = (x, y, z) => [box([0.12, 0.05, 0.02, 0.022], '08090b', [x, y, z]), box([0.075, 0.012, 0.024, 0.004], 'aeb3be', [x, y, z])];
/** The little tongue a device is pushed on to. */
const tongue = (x, y, z, r = [0, 0, 0]) => pose([box([0.2, 0.05, 0.1, 0.02], '5b5f6a', [0, 0, 0]), box([0.1, 0.1, 0.036, 0.014], 'd5d8df', [0, 0.06, 0], { f: 'metal' })], r, [x, y, z]);

/* ---------- Pads for the Nintendo 64. ---------- */
const C = 'f2c02e', A = '2f66d8', B = '22a35f', START = 'e0372f';
/** The console's flat plug: a D with three holes. */
const plug64 = (x, y, z, r, c) => pose([cut(rounded([[-0.13, -0.12, 0.03], [0.13, -0.12, 0.03], [0.13, 0.12, 0.1], [-0.13, 0.12, 0.1]]), 0.13, c, [0, 0, 0], { e: 0.03, f: 'satin' }), box([0.2, 0.1, 0.09, 0.03], 'b9bdc8', [0, -0.15, 0], { f: 'satin' }), ...[-0.05, 0, 0.05].map((a) => cyl([0.014, 0.014, 0.012, 0.003], '17181b', [a, -0.202, 0]))], r, [x, y, z]);
/** A see-through shell: a deep heart, and two clear skins round it. */
const skins = (half, F, shell, deep, core, mid) => [
  ...(core ? [1, -1].map((s) => cut(even(scaled(half, 0.8, mid)), 0.016, core, [0, 0, s * (F * 0.83 + 0.001)], { o: 1, e: 0.004, f: 'satin' })) : []),
  cut(even(scaled(half, 0.955, mid)), F * 1.66, deep, [0, 0, 0], { o: 1, e: 0.07, f: 'satin' }), cut(even(half), F * 2, shell, [0, 0, 0], { o: 1, e: 0.085, f: 'clear' }), cut(even(scaled(half, 0.982, mid)), F * 1.86, shell, [0, 0, 0], { o: 1, e: 0.08, f: 'clear' }),
];
/** What shows through the grips: the round motors, each in its ring. */
const motors = (z, spots, c) => spots.flatMap(([x, y, r]) => [disc(x, y, z, r, 0.014, c, { f: 'satin', m: x ? 1 : undefined }), ring([r * 1.22, 0.007], c, [x, y, z + 0.002], { f: 'satin', m: x ? 1 : undefined }), disc(x, y, z + 0.006, r * 0.3, 0.012, 'c9ccd4', { f: 'metal', m: x ? 1 : undefined })]);

const HALF64 = [[0, 1.897], [0.231, 1.884], [0.34, 1.822], [0.415, 1.72], [0.612, 1.707], [0.802, 1.666], [0.925, 1.51], [0.986, 1.224], [0.993, 0.884], [0.966, 0.578], [0.898, 0.449], [0.816, 0.435], [0.741, 0.53], [0.673, 0.748], [0.585, 0.884], [0.462, 0.904], [0.36, 0.802], [0.272, 0.558], [0.184, 0.238], [0.095, 0.041], [0, 0]];
/** Proto64: the console's own pad again, in see-through plastic: long middle grip, a thin tall stick in an eight-sided well. */
function proto64({ shell, core, deep, edge, pale }) {
  const F = 0.17, z = F, [sx, sy, dx, dy, cx, cy] = [0, 0.85, -0.62, 1.306, 0.655, 1.374];
  return {
    parts: [
      ...skins(HALF64, F, shell, deep, null, [0, 1.15]), ...motors(0.143, [[0, 0.4, 0.075], [0.83, 0.72, 0.066]], core), blob([0.15, 0.55, 0.16, 2.3, 1.35, 1.3], deep, [0, 0.68, -0.1]), blob([0.115, 0.42, 0.13, 2.3, 1.35, 1.3], deep, [0.81, 0.9, -0.11], { r: [0, 0, 3], m: 1 }), blob([0.165, 0.58, 0.18, 2.3, 1.35, 1.3], shell, [0, 0.68, -0.11], { f: 'clear' }), blob([0.13, 0.44, 0.15, 2.3, 1.35, 1.3], shell, [0.81, 0.9, -0.12], { r: [0, 0, 3], m: 1, f: 'clear' }),
      ...[[0.33, 1.6]].map(([x, y]) => disc(x, y, 0.146, 0.022, 0.016, 'c9ccd4', { f: 'metal', m: 1 })),
      // The well, its eight sides, and the stick.
      cyl([0.215, 0.24, 0.07, 0.02], pale, [sx, sy, z], { r: FACE, f: 'satin' }), cut(round(0.165, 8, [0, 0], PI / 8), 0.02, '2b2d33', [sx, sy, z + 0.034], { e: 0.004, f: 'matte' }), ring([0.178, 0.01], edge, [sx, sy, z + 0.036]),
      { ...cyl([0.045, 0.056, 0.2, 0.01], 'c3c7d1', [sx, sy, z + 0.12], { r: FACE }), j: 0 }, { ...turn([[0, 0], [0.09, 0, 0.012], [0.103, 0.03, 0.014], [0.082, 0.044, 0.01], [0.062, 0.03], [0.045, 0.042], [0, 0.038]], 'e3e6ec', [sx, sy, z + 0.215], { r: FACE, f: 'satin' }), j: 0 },
      disc(dx, dy, z + 0.006, 0.225, 0.03, edge, { f: 'satin' }), ...cross(dx, dy, z + 0.04, 0.32, 0.105, 0.07, '3a3c44'), disc(dx, dy, z + 0.077, 0.03, 0.006, '26282e'),
      disc(0, 1.27, z + 0.012, 0.062, 0.06, START), disc(0.36, 1.27, z + 0.014, 0.076, 0.065, B), disc(0.5, 1.11, z + 0.014, 0.076, 0.065, A), disc(cx, cy, z + 0.004, 0.235, 0.02, edge, { f: 'satin' }), ...four(cx, cy, z + 0.036, 0.06, 0.126, C, 0.06),
      // Shoulders, the port in the top ridge, the trigger behind, the well for a memory pack.
      box([0.44, 0.15, 0.2, 0.05], pale, [0.63, 1.665, -0.07], { r: [0, 0, -5], m: 1, f: 'satin' }), box([0.46, 0.1, 0.24, 0.04], pale, [0, 1.86, -0.05], { f: 'satin' }), tube([[0, 1.1, -0.25], [0, 0.95, -0.33], [0, 0.78, -0.29]], [0.085, 0.06], pale, { f: 'satin' }), box([0.52, 0.46, 0.12, 0.04], edge, [0, 1.48, -0.18], { f: 'satin' }), box([0.4, 0.02, 0.09, 0.006], '17181b', [0, 1.712, -0.185]), ...range(5, (i) => box([0.03, 0.3, 0.014, 0.005], pale, [-0.16 + i * 0.08, 1.47, -0.242])),
      ...[[0.7, 1.45], [0.83, 0.74]].map(([x, y]) => disc(x, y, y > 1 ? -0.172 : -0.28, 0.024, 0.02, '9ba0a8', { m: 1, f: 'metal' })),
      box([0.12, 0.12, 0.1, 0.03], '3a3c44', [0, 1.93, -0.05]), lead([[0, 1.97, -0.05], [0.03, 2.1, -0.08], [0.26, 2.2, -0.17], [0.66, 2.12, -0.28], [1.02, 1.92, -0.32], [1.17, 1.64, -0.32]], '4a4d57', 0.03), ...plug64(1.2, 1.46, -0.32, [0, 0, 8], '4a4d57'),
    ],
    joints: [lean(sx, sy, z)], view: [-0.35, 0.16],
  };
}

/** Captain: three grips again, but rounder and shorter in the middle, a broad ribbed stick in a round collar, a lip round the edge. */
const CAPTAIN = [[0, 1.8], [0.26, 1.795], [0.5, 1.78], [0.74, 1.74], [0.93, 1.6], [1.05, 1.33], [1.1, 0.98], [1.09, 0.62], [1.0, 0.4], [0.86, 0.36], [0.75, 0.5], [0.68, 0.72], [0.57, 0.85], [0.44, 0.84], [0.35, 0.7], [0.29, 0.44], [0.23, 0.18], [0.13, 0.03], [0, 0]];
function captain({ shell, core, deep, edge, pale, clear, dpad = '474a54', keys: [start, b, a, c] = [START, B, A, C] }) {
  const F = 0.18, z = F, [sx, sy, dx, dy, cx, cy] = [0, 0.8, -0.67, 1.3, 0.72, 1.36], skin = clear ? { f: 'clear' } : { f: 'satin' };
  return {
    parts: [
      ...(clear ? [...skins(CAPTAIN, F, shell, deep, null, [0, 1.1]), ...motors(0.151, [[0, 0.31, 0.09], [0.9, 0.7, 0.085]], core), blob([0.17, 0.46, 0.15, 2.3, 1.3, 1.25], deep, [0, 0.57, -0.11]), blob([0.13, 0.44, 0.14, 2.3, 1.35, 1.3], deep, [0.9, 0.86, -0.12], { r: [0, 0, 5], m: 1 })] : [cut(even(CAPTAIN), F * 2, shell, [0, 0, 0], { o: 1, e: 0.09, ...skin })]),
      blob([0.19, 0.49, 0.17, 2.3, 1.3, 1.25], shell, [0, 0.57, -0.12], skin), blob([0.15, 0.46, 0.16, 2.3, 1.35, 1.3], shell, [0.9, 0.86, -0.13], { r: [0, 0, 5], m: 1, ...skin }),
      cut(even(scaled(CAPTAIN, 1.004, [0, 0.9])), 0.022, edge, [0, 0, -0.01], { o: 1, e: 0.006, f: 'satin' }),
      // A round collar with an eight-sided gate; the stick is broad, with rings in its cap.
      turn([[0.17, 0], [0.3, 0, 0.02], [0.285, 0.045, 0.02], [0.2, 0.05, 0.01], [0.17, 0.02]], pale, [sx, sy, z - 0.008], { r: FACE, f: 'gloss' }), cut(round(0.205, 8, [0, 0], PI / 8), 0.02, '1b1c20', [sx, sy, z + 0.02], { e: 0.004, f: 'matte' }),
      { ...cyl([0.065, 0.08, 0.12, 0.01], '8b9099', [sx, sy, z + 0.08], { r: FACE }), j: 0 }, { ...turn([[0, 0], [0.13, 0, 0.012], [0.15, 0.025, 0.014], [0.14, 0.05, 0.012], [0.1, 0.042], [0, 0.038]], 'aeb3be', [sx, sy, z + 0.135], { r: FACE, f: 'rubber' }), j: 0 }, ...[0.1, 0.062, 0.026].map((r) => ({ ...ring([r, 0.009], 'c9ccd4', [sx, sy, z + 0.178], { f: 'rubber' }), j: 0 })),
      // The pad sits in a square-shouldered dish; the yellow four stand free on the shell.
      cut(oblong(0.46, 0.46, 0.16), 0.024, edge, [dx, dy, z + 0.002], { e: 0.008, f: 'satin' }), ...cross(dx, dy, z + 0.038, 0.35, 0.12, 0.06, dpad), disc(dx, dy, z + 0.069, 0.036, 0.006, '2b2d33'),
      disc(0, 1.27, z + 0.01, 0.07, 0.05, start), ring([0.078, 0.009], pale, [0, 1.27, z + 0.004]), disc(0.36, 1.23, z + 0.014, 0.086, 0.065, b), disc(0.53, 1.05, z + 0.014, 0.086, 0.065, a), ...four(cx, cy, z + 0.02, 0.068, 0.142, c, 0.07),
      tube([[0.34, 1.79, -0.03], [0.58, 1.77, -0.03], [0.82, 1.69, -0.035], [0.97, 1.53, -0.04]], [0.065, 0.045], pale, { m: 1, f: 'gloss', w: 1.4 }), box([0.36, 0.06, 0.2, 0.024], pale, [0, 1.8, -0.02], { f: 'satin' }),
      // Behind: a bay for a pack with a ribbed door, and the broad trigger.
      cut(oblong(0.62, 0.5, 0.06), 0.11, pale, [0, 1.42, -0.2], { e: 0.03, f: 'satin' }), ...range(4, (i) => box([0.4, 0.024, 0.014, 0.005], edge, [0, 1.3 + i * 0.08, -0.257])), blob([0.14, 0.19, 0.1, 2.6], pale, [0, 0.93, -0.3], { f: 'gloss' }), ...[[0.74, 1.46, -F], [0.93, 0.7, -0.29]].map(([x, y, d]) => disc(x, y, d - 0.002, 0.024, 0.016, '9ba0a8', { m: 1, f: 'metal' })),
      box([0.13, 0.13, 0.1, 0.03], '3a3c44', [0, 1.86, -0.03]), lead([[0, 1.9, -0.03], [-0.03, 2.04, -0.08], [-0.28, 2.13, -0.18], [-0.7, 2.06, -0.3], [-1.08, 1.86, -0.34], [-1.25, 1.58, -0.34]], '4a4d57', 0.03), ...plug64(-1.28, 1.4, -0.34, [0, 0, -8], '4a4d57'),
    ],
    joints: [lean(sx, sy, z)], view: [0.35, 0.16],
  };
}

/** Brawler64 Pro: two grips. The stick high at the left, the cross under it, six round buttons at the right, a face in two plates. */
function brawler({ shell, core, deep, plate, edge }) {
  const F = 0.17, z = F + 0.012, half = [[0, 1.2], [0.3, 1.215], [0.58, 1.26], [0.84, 1.2], [1.02, 0.98], [1.13, 0.62], [1.18, 0.26], [1.12, 0.03], [0.97, 0.0], [0.83, 0.15], [0.68, 0.34], [0.48, 0.42], [0.24, 0.43], [0, 0.43]];
  const face = [[0.014, 1.13], [0.3, 1.145], [0.56, 1.185], [0.78, 1.13], [0.94, 0.94], [1.03, 0.64], [0.97, 0.42], [0.78, 0.38], [0.6, 0.47], [0.44, 0.5], [0.2, 0.5], [0.014, 0.5]];
  const [lx, ly, dx, dy, bx, by] = [-0.63, 0.9, -0.33, 0.64, 0.72, 0.92];
  return {
    parts: [
      ...skins(half, F, shell, deep, null, [0, 0.7]), ...motors(0.143, [[1.0, 0.24, 0.075]], core), blob([0.14, 0.47, 0.15, 2.3, 1.35, 1.3], deep, [0.93, 0.5, -0.09], { r: [0, 0, 10], m: 1 }), blob([0.155, 0.5, 0.17, 2.3, 1.35, 1.3], shell, [0.93, 0.5, -0.1], { r: [0, 0, 10], m: 1, f: 'clear' }),
      cut(face, 0.034, plate, [0, 0, F - 0.006], { e: 0.012, f: 'gloss', m: 1 }), box([0.02, 0.62, 0.012, 0.004], '17181b', [0, 0.82, F - 0.006]),
      // Stick: a notched gate under a dished cap.
      cyl([0.18, 0.19, 0.03, 0.01], edge, [lx, ly, z + 0.004], { r: FACE, f: 'satin' }), cut(round(0.14, 8, [0, 0], PI / 8), 0.014, '0e0f11', [lx, ly, z + 0.018], { e: 0.003, f: 'matte' }), { ...cyl([0.055, 0.066, 0.1, 0.01], 'aeb3be', [lx, ly, z + 0.06], { r: FACE, f: 'metal' }), j: 0 }, { ...turn([[0, 0], [0.115, 0, 0.012], [0.128, 0.03, 0.014], [0.105, 0.042, 0.008], [0.082, 0.026], [0, 0.022]], '474a54', [lx, ly, z + 0.108], { r: FACE, f: 'rubber' }), j: 0 },
      disc(dx, dy, z + 0.004, 0.165, 0.018, edge, { f: 'satin' }), ...cross(dx, dy, z + 0.03, 0.27, 0.09, 0.055, '4a4d57'), disc(dx, dy, z + 0.058, 0.026, 0.006, '2b2d33'),
      // The yellow four, and the two larger ones inward and lower.
      ...four(bx, by, z + 0.02, 0.055, 0.115, C, 0.05), disc(0.44, 0.76, z + 0.022, 0.072, 0.055, B), disc(0.58, 0.61, z + 0.022, 0.072, 0.055, A), disc(0, 0.88, z + 0.008, 0.055, 0.04, START), ring([0.064, 0.008], edge, [0, 0.88, z + 0.006]), ...[-0.12, 0.12].map((x) => cut(oblong(0.09, 0.04, 0.019), 0.03, '4a4d57', [x, 1.04, z + 0.002], { e: 0.007 })), ...range(4, (i) => blob([0.01, 0.01, 0.007], i ? '6d717c' : '7dea6e', [-0.054 + i * 0.036, 0.62, z + 0.006], { f: i ? 'satin' : 'glow' })),
      // Two bumpers, two triggers, two keys behind with ribs to hold by.
      tube([[0.3, 1.23, -0.03], [0.55, 1.275, -0.035], [0.79, 1.225, -0.045], [0.95, 1.07, -0.055]], [0.055, 0.04], '4a4d57', { m: 1, f: 'gloss' }), box([0.32, 0.26, 0.2, 0.08], '4a4d57', [0.66, 1.1, -0.22], { r: [18, 0, -14], m: 1, f: 'gloss' }), cut(oblong(0.12, 0.24, 0.05), 0.05, '4a4d57', [0.55, 0.68, -F - 0.01], { m: 1, e: 0.015 }), ...range(5, (i) => box([0.2, 0.016, 0.014, 0.005], edge, [0.92 + i * 0.014, 0.6 - i * 0.07, -0.292], { m: 1, r: [0, 0, 10] })), box([0.14, 0.03, 0.06, 0.02], '08090b', [0, 1.2, -0.03]),
      ...range(4, (i) => box([0.44 - i * 0.05, 0.022, 0.016, 0.007], edge, [0, 0.94 - i * 0.06, -F - 0.002])), ...[[0.36, 1.06], [0.36, 0.52]].map(([x, y]) => disc(x, y, -F - 0.002, 0.022, 0.014, '9ba0a8', { m: 1, f: 'metal' })),
    ],
    joints: [lean(lx, ly, z)], view: [-0.35, 0.18],
  };
}

/* ---------- Scout: the dog bone for the Super Nintendo, on a cable. ---------- */
function scout({ c, seam, field, well, channel, keys, hollow, pills, dpad, lip, cord }) {
  const F = 0.1, z = F, [L, R, Y] = [-0.62, 0.62, 0.47];
  const half = [[0, 0.84], [0.3, 0.86], [0.6, 0.94], [0.85, 0.88], [1.04, 0.66], [1.07, 0.4], [0.96, 0.14], [0.74, 0.0], [0.5, 0.02], [0.3, 0.12], [0, 0.13]];
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.075, f: 'satin' }), cut(even(scaled(half, 1.003, [0, Y], 1.006)), 0.012, seam, [0, 0, -0.01], { o: 1, e: 0.003, f: 'matte' }),
      disc(L, Y, z + 0.002, 0.33, 0.02, well, { f: 'satin' }), ...cross(L, Y, z + 0.012, 0.43, 0.16, 0.012, seam, { f: 'matte' }), ...cross(L, Y, z + 0.035, 0.4, 0.13, 0.06, dpad), disc(L, Y, z + 0.066, 0.045, 0.006, seam, { f: 'satin' }),
      disc(R, Y, z + 0.002, 0.385, 0.02, field, { f: 'satin' }), ...[1, -1].map((s) => cut(oblong(0.52, 0.215, 0.105), 0.016, channel, [R + s * 0.095, Y - s * 0.095, z + 0.012], { r: [0, 0, 45], e: 0.004, f: 'satin' })),
      // Two hollow buttons, two domed ones.
      ...[[0, 1], [-1, 0]].map(([a, b], i) => turn([[0, 0], [0.082, 0, 0.008], [0.084, 0.05, 0.012], [0.065, 0.05, 0.006], [0, 0.034]], hollow[i], [R + a * 0.19, Y + b * 0.19, z + 0.012], { r: FACE, f: 'satin' })), ...[[1, 0], [0, -1]].map(([a, b], i) => blob([0.084, 0.084, 0.05, 2.4], keys[i], [R + a * 0.19, Y + b * 0.19, z + 0.02], { f: 'satin' })),
      ...[-0.1, 0.09].map((x) => cut(oblong(0.18, 0.062, 0.03), 0.045, pills, [x, 0.42, z + 0.01], { r: [0, 0, 38], e: 0.014, f: 'rubber' })),
      tube([[0.3, 0.865, -0.01], [0.55, 0.935, -0.01], [0.8, 0.905, -0.01], [0.95, 0.79, -0.01]], [0.042, 0.034], lip, { m: 1, f: 'gloss' }), blob([0.3, 0.3, 0.07, 2.4], c, [0.68, 0.44, -0.08], { m: 1 }), ...[[0.32, 0.74], [0.32, 0.24], [0.92, 0.5]].map(([x, y]) => disc(x, y, x > 0.9 ? -0.115 : -F - 0.002, 0.02, 0.012, seam, { m: 1 })), ...range(3, (i) => box([0.3, 0.018, 0.012, 0.005], seam, [0, 0.43 + i * 0.05, -F - 0.001])),
      // Its cable and the long plug with a flat end.
      box([0.1, 0.12, 0.09, 0.028], cord, [0, 0.88, 0]), lead([[0, 0.92, 0], [0.02, 1.04, -0.03], [0.22, 1.13, -0.12], [0.6, 1.12, -0.24], [0.98, 0.98, -0.3], [1.16, 0.76, -0.3], [1.19, 0.6, -0.3]], cord), ...pose([cut(rounded([[-0.075, -0.19, 0.03], [0.075, -0.19, 0.03], [0.075, 0.12, 0.05], [-0.075, 0.12, 0.05]]), 0.12, cord, [0, 0, 0], { e: 0.03, f: 'satin' }), ...range(3, (i) => box([0.12, 0.014, 0.13, 0.004], seam, [0, 0.05 - i * 0.05, 0])), box([0.12, 0.06, 0.09, 0.02], '9ba0a8', [0, -0.2, 0])], [0, 0, 4], [1.2, 0.46, -0.3]),
    ],
    view: [-0.35, 0.22],
  };
}

/* ---------- Guitars. 1 = 100 mm. Drawn upright, then leant over. ---------- */
const FRETS = ['33b552', 'e33a34', 'f5c62f', '2f7fe6', 'f28a2c'];
const standing = (parts, by = -40) => {
  const q = quat([-5, 0, by]), all = pose(parts, [-5, 0, by]), low = min(...parts.filter((p) => p.body).flatMap((p) => p.p.map(([x, y]) => new Vector3(x, y, 0).applyQuaternion(q).y)));
  return all.map(({ body: _b, ...p }) => ({ ...p, at: [p.at[0], p.at[1] - low, p.at[2]] }));
};
const HYPER = [[0.27, 1.12], [0.42, 1.0], [0.58, 1.12], [0.76, 1.4], [0.98, 1.46], [1.06, 1.2], [0.95, 0.8], [0.84, 0.4], [0.93, -0.02], [1.16, -0.46], [1.2, -0.98], [0.92, -1.42], [0.36, -1.58], [-0.3, -1.56], [-0.92, -1.36], [-1.22, -0.9], [-1.18, -0.36], [-0.94, 0.08], [-0.86, 0.5], [-0.98, 0.98], [-1.12, 1.48], [-1.02, 1.78], [-0.78, 1.7], [-0.56, 1.28], [-0.4, 1.08], [-0.27, 1.12]];
/** The two "Hyper" guitars: a horned body, a neck that comes off, five coloured keys at its top, a bar to strum, a bar to bend. */
function hyper({ c, rim, guard, metal = 'c9ccd4', neck, wii, pick = '34363d' }) {
  const Z = 0.17;
  // With the pad for the other console comes a plug for its radio: it lies by the body.
  const stub = wii ? [] : pose([box([0.2, 0.42, 0.09, 0.03], '474a54', [0, 0, 0], { f: 'satin' }), box([0.13, 0.17, 0.05, 0.008], 'd5d8df', [0, 0.28, 0], { f: 'metal' }), box([0.03, 0.03, 0.012, 0.01], '58a8ff', [0, -0.12, 0.046], { f: 'glow' })], [-90, 0, -50], [-1.1, 0.05, 0.7]);
  return { extra: stub, parts: standing([
    { ...cut(HYPER, 0.34, c, [0, 0, 0], { o: 1, e: 0.075, f: 'gloss' }), body: 1 }, cut(scaled(HYPER, 1.004, [0, 0]), 0.05, rim, [0, 0, 0], { o: 1, e: 0.016, f: 'satin' }),
    // The guard: it follows the lower horn and sweeps under the strum bar.
    cut([[-0.34, 0.98], [0.34, 0.92], [0.6, 0.98], [0.78, 1.22], [0.92, 1.2], [0.86, 0.86], [0.7, 0.42], [0.78, 0.0], [0.98, -0.44], [0.98, -0.88], [0.68, -0.98], [0.4, -0.7], [0.0, -0.62], [-0.4, -0.5], [-0.62, -0.1], [-0.6, 0.4], [-0.52, 0.8]], 0.03, guard, [0, 0, Z + 0.008], { o: 1, e: 0.01, f: 'gloss' }), ...[[-0.44, 0.84], [0.82, 1.1], [0.88, -0.82], [-0.5, -0.36], [0.66, 0.2]].map(([x, y]) => disc(x, y, Z + 0.026, 0.024, 0.012, metal, { f: 'metal' })),
    // Two pickups drawn in relief, the strum bar between its end plates, the bridge.
    ...[0.66, 0.3].flatMap((y) => [cut(oblong(0.62, 0.2, 0.05), 0.05, pick, [-0.02, y, Z + 0.03], { e: 0.014, f: 'satin' }), ...range(6, (i) => disc(-0.245 + i * 0.09, y, Z + 0.057, 0.02, 0.012, metal, { f: 'metal' }))]),
    cut(oblong(0.74, 0.3, 0.07), 0.04, wii && pick !== '34363d' ? '5b5f6a' : '26282e', [0, -0.2, Z + 0.026], { e: 0.012, f: 'satin' }), { ...box([0.52, 0.1, 0.13, 0.04], metal, [0, -0.2, Z + 0.09], { f: 'metal' }), j: 0 },
    cut(oblong(0.66, 0.2, 0.05), 0.07, metal, [0, -0.86, Z + 0.03], { e: 0.02, f: 'metal' }), ...range(6, (i) => box([0.06, 0.12, 0.03, 0.01], '8f949f', [-0.225 + i * 0.09, -0.86, Z + 0.07], { f: 'metal' })),
    // The whammy bar: out of the bridge, up, and across to a white tip.
    { ...tube([[0.3, -0.88, Z + 0.07], [0.36, -0.88, Z + 0.17], [0.5, -0.72, Z + 0.22], [0.72, -0.4, Z + 0.22], [0.84, -0.18, Z + 0.21]], [0.03, 0.026], metal, { f: 'metal' }), j: 1 }, { ...tube([[0.84, -0.18, Z + 0.21], [0.93, -0.02, Z + 0.205]], [0.044, 0.04], 'f1f2f5', { f: 'gloss' }), j: 1 },
    ...(wii
      ? [// The bay for the console's own remote, empty: a long trough with its short lead.
        cut(oblong(0.4, 1.02, 0.07), 0.05, rim, [-0.72, -0.78, Z + 0.01], { r: [0, 0, 28], e: 0.016, f: 'satin' }), cut(oblong(0.32, 0.92, 0.05), 0.02, '17181b', [-0.72, -0.78, Z + 0.032], { r: [0, 0, 28], e: 0.005, f: 'matte' }), ...pose([box([0.16, 0.1, 0.05, 0.02], 'eceef2', [0, -0.36, 0.01], { f: 'satin' }), lead([[0, -0.3, 0.01], [0.05, -0.2, 0.015], [-0.03, -0.1, 0.015], [0.0, 0.0, 0.01]], 'c9ccd4', 0.018), ...[-1, 1].map((s) => box([0.02, 0.6, 0.02, 0.006], '4a4d57', [s * 0.12, 0.06, 0.002]))], [0, 0, 28], [-0.72, -0.78, Z + 0.045]),
        ...[0, 1].map((i) => disc(0.42 + i * 0.17, -1.2, Z + 0.012, 0.05, 0.05, i ? metal : '4a4d57'))]
      : [// Its own keys instead: a cross, two small ones, one round and lit.
        disc(-0.72, -0.76, Z + 0.004, 0.24, 0.03, rim, { f: 'satin' }), ...cross(-0.72, -0.76, Z + 0.036, 0.32, 0.105, 0.05, '5b5f6a'), disc(0.1, -1.24, Z + 0.012, 0.075, 0.04, '34363d'), ring([0.076, 0.011], '58a8ff', [0.1, -1.24, Z + 0.028], { f: 'glow' }), ...[-0.14, 0.34].map((x) => cut(oblong(0.13, 0.055, 0.026), 0.04, '5b5f6a', [x, -1.24, Z + 0.012], { e: 0.01 }))]),
    // Neck, joint, frets, keys.
    cut(rounded([[-0.25, 0.8], [0.25, 0.8], [0.225, 4.4], [-0.225, 4.4]]), 0.17, neck, [0, 0, Z + 0.02], { e: 0.04, f: 'satin' }), box([0.47, 0.03, 0.18, 0.006], metal, [0, 1.36, Z + 0.024], { f: 'metal' }), cut(rounded([[-0.2, 1.42], [0.2, 1.42], [0.185, 4.36], [-0.185, 4.36]]), 0.02, '34363d', [0, 0, Z + 0.108], { e: 0.006, f: 'satin' }), ...range(9, (i) => box([0.4, 0.018, 0.02, 0.006], '9ba0a8', [0, 1.62 + i * 0.145, Z + 0.115], { f: 'metal' })), ...[1.98, 2.27, 2.56].map((y) => disc(0, y - 0.075, Z + 0.118, 0.028, 0.01, 'e3e6ec', { f: 'satin' })),
    ...FRETS.map((k, i) => box([0.36, 0.2, 0.09, 0.032], k, [0, 4.18 - i * 0.27, Z + 0.135], { f: 'gloss' })), box([0.44, 0.05, 0.07, 0.014], 'e3e6ec', [0, 4.42, Z + 0.09]),
    // The head: three pegs a side.
    cut([[0.21, 4.4], [0.29, 4.62], [0.33, 4.95], [0.35, 5.25], [0.26, 5.38], [0.1, 5.36], [0, 5.31], [-0.1, 5.36], [-0.26, 5.38], [-0.35, 5.25], [-0.33, 4.95], [-0.29, 4.62], [-0.21, 4.4]], 0.13, c, [0, 0, Z - 0.03], { o: 1, e: 0.03, f: 'gloss' }), ...many(3, (i) => [-1, 1].flatMap((s) => [disc(s * 0.19, 4.72 + i * 0.23, Z + 0.04, 0.036, 0.05, metal, { f: 'metal' }), box([0.12, 0.09, 0.05, 0.02], metal, [s * 0.4, 4.72 + i * 0.23, Z - 0.04], { f: 'metal' }), cyl([0.018, 0.018, 0.12, 0.004], metal, [s * 0.32, 4.72 + i * 0.23, Z - 0.04], { r: [0, 0, 90], f: 'metal' })])),
    // Strap pins, and behind: the neck's plate, the battery door.
    cyl([0.05, 0.035, 0.09, 0.012], metal, [0, -1.61, 0], { f: 'metal' }), disc(-0.95, 1.62, -0.2, 0.05, 0.07, metal, { f: 'metal' }), cut(oblong(0.46, 0.62, 0.05), 0.03, metal, [0, 1.0, -Z - 0.006], { e: 0.01, f: 'metal' }), cut(oblong(0.7, 0.46, 0.05), 0.026, rim, [0, -0.55, -Z - 0.004], { e: 0.008, f: 'satin' }), box([0.16, 0.05, 0.03, 0.012], '9ba0a8', [0, -0.37, -Z - 0.018]), ...[[-0.15, 0.78], [0.15, 0.78], [-0.15, 1.22], [0.15, 1.22]].map(([x, y]) => disc(x, y, -Z - 0.024, 0.03, 0.012, '6d717c', { f: 'metal' })),
  ]) };
}
/** The joints of a guitar lie where its leant bar and lever do: taken from the parts. */
const played = (model, axisBy = -40) => {
  const extra = model.extra ?? [];
  const at = (j) => model.parts.find((p) => p.j === j);
  const bar = at(0).at, lever = at(1), p0 = new Vector3(...lever.p[0]).applyQuaternion(quat(lever.r));
  const a = quat([-5, 0, axisBy]), along = new Vector3(1, 0, 0).applyQuaternion(a);
  return { parts: [...model.parts, ...extra], joints: [{ label: 'Strum', at: bar, axis: [along.x, along.y, along.z], by: 14, press: 1 }, { label: 'Bend the note', at: [p0.x + lever.at[0], p0.y + lever.at[1], p0.z + lever.at[2]], axis: [along.x, along.y, along.z], by: 16, press: 1 }], view: [-0.3, 0.12] };
};

const TELE = [[0.27, 1.3], [0.36, 1.06], [0.54, 1.02], [0.74, 1.24], [0.94, 1.34], [1.09, 1.18], [1.07, 0.84], [0.97, 0.46], [0.96, 0.06], [1.1, -0.38], [1.26, -0.86], [1.16, -1.34], [0.76, -1.68], [0.2, -1.8], [-0.3, -1.79], [-0.84, -1.62], [-1.2, -1.24], [-1.25, -0.76], [-1.09, -0.28], [-0.96, 0.14], [-0.96, 0.52], [-1.05, 0.86], [-1.02, 1.14], [-0.82, 1.33], [-0.52, 1.38], [-0.27, 1.34]];
function telecaster() {
  const Z = 0.18, silver = 'a4a9b4', black = '2b2d33', chrome = 'dfe3ea', maple = 'd9ab68';
  const frets = (y, tall) => FRETS.map((k, i) => box([0.38, tall, 0.08, 0.026], k, [0, y - i * (tall + 0.05), Z + 0.135], { f: 'gloss' }));
  return played({ parts: standing([
    { ...cut(TELE, 0.36, silver, [0, 0, 0], { o: 1, e: 0.05, f: 'gloss' }), body: 1 }, cut(scaled(TELE, 1.004, [0, -0.1]), 0.03, 'eef0f4', [0, 0, 0.1], { o: 1, e: 0.01, f: 'gloss' }), cut(scaled(TELE, 1.004, [0, -0.1]), 0.03, 'eef0f4', [0, 0, -0.1], { o: 1, e: 0.01, f: 'gloss' }),
    // The black guard with its long shoulder; the slanted plate at the bridge; the straight silver plate with two knobs and a switch.
    cut([[-0.32, 1.24], [0.33, 1.0], [0.52, 0.92], [0.76, 1.06], [0.9, 1.08], [0.92, 0.9], [0.78, 0.5], [0.72, 0.1], [0.62, -0.3], [0.44, -0.4], [-0.44, -0.4], [-0.7, -0.24], [-0.74, 0.1], [-0.74, 0.5], [-0.84, 0.86], [-0.78, 1.1], [-0.54, 1.2]], 0.026, black, [0, 0, Z + 0.008], { o: 1, e: 0.008, f: 'gloss' }), ...[[-0.7, 1.04], [0.82, 0.98], [0.66, 0.0], [-0.62, -0.2], [-0.66, 0.42]].map(([x, y]) => disc(x, y, Z + 0.024, 0.022, 0.01, chrome, { f: 'metal' })),
    cut(oblong(0.6, 0.17, 0.08), 0.06, chrome, [0, 0.72, Z + 0.03], { e: 0.02, f: 'metal' }), cut(oblong(0.7, 0.74, 0.04), 0.03, chrome, [0, -0.84, Z + 0.012], { e: 0.008, f: 'gloss' }), box([0.62, 0.15, 0.05, 0.03], '34363d', [0, -0.66, Z + 0.036], { r: [0, 0, 14] }), ...range(6, (i) => disc(-0.23 + i * 0.092, -0.717 + i * 0.023, Z + 0.064, 0.02, 0.01, chrome, { f: 'metal' })), ...range(3, (i) => cyl([0.05, 0.05, 0.2, 0.01], 'b9bdc5', [-0.22 + i * 0.22, -1.0, Z + 0.05], { r: [0, 0, 90], f: 'metal' })),
    cut(oblong(0.7, 0.24, 0.06), 0.03, '17181b', [0, -0.12, Z + 0.024], { e: 0.008, f: 'matte' }), { ...box([0.54, 0.1, 0.12, 0.035], 'eceef2', [0, -0.12, Z + 0.08], { f: 'gloss' }), j: 0 }, disc(0.0, -0.32, Z + 0.03, 0.045, 0.03, '58a8ff', { f: 'glow' }),
    cut(oblong(0.26, 1.0, 0.128), 0.034, chrome, [0.82, -0.72, Z + 0.012], { r: [0, 0, 12], e: 0.01, f: 'gloss' }), ...[[0.8, -0.63], [0.86, -0.93]].flatMap(([x, y]) => [cyl([0.085, 0.09, 0.13, 0.014], chrome, [x, y, Z + 0.09], { r: FACE, f: 'metal' }), ...range(3, (i) => ring([0.089, 0.005], '7b7f88', [x, y, Z + 0.06 + i * 0.03]))]), tube([[0.745, -0.36, Z + 0.02], [0.755, -0.4, Z + 0.13]], [0.022, 0.034], black, { f: 'gloss' }), ...[[0.72, -0.27], [0.92, -1.16]].map(([x, y]) => disc(x, y, Z + 0.032, 0.022, 0.01, '9ba0a8', { f: 'metal' })),
    { ...tube([[0.28, -1.06, Z + 0.06], [0.34, -1.02, Z + 0.17], [0.44, -0.84, Z + 0.22], [0.52, -0.5, Z + 0.22], [0.56, -0.2, Z + 0.21]], [0.028, 0.024], chrome, { f: 'metal' }), j: 1 }, { ...tube([[0.56, -0.2, Z + 0.21], [0.58, -0.04, Z + 0.205]], [0.04, 0.036], black, { f: 'gloss' }), j: 1 },
    // The neck folds at its joint; five keys high, five low, a cross between.
    cut(rounded([[-0.26, 0.92], [0.26, 0.92], [0.23, 4.5], [-0.23, 4.5]]), 0.17, maple, [0, 0, Z + 0.02], { e: 0.04, f: 'satin' }), cut(rounded([[-0.215, 0.98], [0.215, 0.98], [0.2, 4.44], [-0.2, 4.44]]), 0.02, black, [0, 0, Z + 0.107], { e: 0.006, f: 'satin' }), ...[1.62, 1.68].map((y) => box([0.5, 0.02, 0.185, 0.005], '6d717c', [0, y, Z + 0.022], { f: 'metal' })), ...frets(4.26, 0.2), ...frets(2.38, 0.11), disc(0, 2.76, Z + 0.12, 0.15, 0.02, '4a4d57', { f: 'satin' }), ...cross(0, 2.76, Z + 0.14, 0.23, 0.075, 0.04, 'dfe3ea'),
    box([0.45, 0.05, 0.07, 0.014], 'f4f1e6', [0, 4.52, Z + 0.09]),
    // The head: all six pegs on one side, a scroll at the end.
    cut([[0.21, 4.5], [0.26, 4.72], [0.2, 4.95], [0.16, 5.3], [0.2, 5.6], [0.1, 5.82], [-0.12, 5.84], [-0.22, 5.68], [-0.3, 5.5], [-0.34, 5.1], [-0.36, 4.78], [-0.23, 4.5]], 0.11, maple, [0, 0, Z - 0.02], { o: 1, e: 0.025, f: 'satin' }), ...many(6, (i) => { const y = 4.74 + i * 0.165, x = -0.2 + i * 0.012; return [disc(x, y, Z + 0.05, 0.03, 0.06, chrome, { f: 'metal' }), cyl([0.015, 0.015, 0.16, 0.004], chrome, [x - 0.17, y, Z - 0.03], { r: [0, 0, 90], f: 'metal' }), box([0.1, 0.08, 0.045, 0.02], chrome, [x - 0.27, y, Z - 0.03], { f: 'metal' })]; }),
    cyl([0.05, 0.035, 0.09, 0.012], chrome, [0, -1.84, 0], { f: 'metal' }), disc(-0.84, 1.16, -0.21, 0.05, 0.07, chrome, { f: 'metal' }), cut(oblong(0.48, 0.6, 0.03), 0.03, chrome, [0, 1.12, -Z - 0.006], { e: 0.008, f: 'metal' }), ...[[-0.16, 0.92], [0.16, 0.92], [-0.16, 1.32], [0.16, 1.32]].map(([x, y]) => disc(x, y, -Z - 0.024, 0.03, 0.012, '6d717c', { f: 'metal' })), cut(oblong(0.9, 1.0, 0.08), 0.03, '6d717c', [0, -0.5, -Z - 0.004], { e: 0.01, f: 'satin' }), ...[-0.3, 0.3].map((x) => box([0.05, 0.9, 0.02, 0.006], '34363d', [x, -0.5, -Z - 0.022])), box([0.2, 0.06, 0.03, 0.012], '34363d', [0, -0.12, -Z - 0.02]),
  ]) });
}

/* ---------- Docks and stands. 1 = 100 mm. None holds what it charges: that isn't in the box. ---------- */
/** PS5, two pads: a long black tray, a saddle at each side of a post, a line of light along the front. */
function twinStation() {
  const c = '34363d', hi = '4a4d57', saddle = (x) => [
    // The curved back the pad leans on, the shelf its grips straddle, the tongue in the middle.
    side([[-0.3, 0.12], [0.16, 0.12], [0.18, 0.34], [0.05, 0.4], [-0.05, 0.5], [-0.12, 0.68], [-0.2, 0.78], [-0.3, 0.76]], 0.7, c, [x, 0, 0], { e: 0.035, f: 'satin' }), ...[-0.22, -0.11, 0, 0.11, 0.22].map((a) => tube([[x + a, 0.42, 0.052], [x + a, 0.52, -0.045], [x + a, 0.68, -0.105], [x + a, 0.765, -0.17]], [0.016, 0.016], hi, { f: 'rubber' })), ...tongue(x, 0.4, 0.085, [-14, 0, 0]), ...[-1, 1].map((s) => side([[0.18, 0.13], [0.46, 0.13], [0.44, 0.2], [0.2, 0.33]], 0.1, hi, [x + s * 0.26, 0, 0], { e: 0.02, f: 'satin' })),
  ];
  return { parts: [
    plan(oblong(2.5, 1.1, 0.42), 0.13, c, [0, 0.075, 0], { e: 0.035, f: 'satin' }), plan(oblong(2.36, 0.96, 0.36), 0.02, hi, [0, 0.142, 0], { e: 0.006, f: 'gloss' }), plan(oblong(2.3, 0.9, 0.34), 0.016, '17181b', [0, 0.008, 0], { e: 0.004, f: 'rubber' }), ...saddle(-0.68), ...saddle(0.68),
    cut(rounded([[-0.15, 0.12], [0.15, 0.12], [0.11, 0.62, 0.09], [-0.11, 0.62, 0.09]]), 0.5, hi, [0, 0, -0.06], { e: 0.03, f: 'gloss' }), box([0.03, 0.34, 0.012, 0.005], '58a8ff', [0, 0.36, 0.193], { f: 'glow' }), box([1.3, 0.018, 0.02, 0.008], '58a8ff', [0, 0.075, 0.547], { f: 'glow' }), ...usbC(0, 0.08, -0.55), box([1.7, 0.02, 0.02, 0.008], hi, [0, 0.1, -0.546]),
  ], view: [-0.45, 0.34] };
}
/** GigaBlast, PS5: a black core between two tall white wings, a shelf with a tongue on each side. */
function gigaBlast() {
  const white = 'eceef2', dark = '26282e', wing = [[0.08, 0.05, 0.5, -0.5, 5, 0.15], [0.3, 0.055, 0.47, -0.47, 5, 0.14], [0.8, 0.05, 0.4, -0.42, 5, 0.12], [1.2, 0.045, 0.36, -0.4, 5, 0.15], [1.42, 0.03, 0.3, -0.36, 5, 0.21], [1.47, 0.012, 0.22, -0.28, 5, 0.235]];
  const shelf = (s) => [
    plan(rounded([[s * 0.12, 0.42, 0.03], [s * 0.12, -0.4, 0.03], [s * 1.02, -0.34, 0.24], [s * 1.02, 0.42, 0.24]]), 0.16, white, [0, 0.1, 0], { e: 0.05, f: 'gloss' }), plan(oblong(0.62, 0.42, 0.14), 0.02, dark, [s * 0.6, 0.182, 0.04], { e: 0.006, f: 'rubber' }),
    // A fin the pad hangs on, tongue up.
    side([[-0.26, 0.17], [0.14, 0.17], [0.12, 0.3], [0.02, 0.4], [-0.06, 0.62], [-0.16, 0.74], [-0.24, 0.7]], 0.46, white, [s * 0.6, 0, 0], { e: 0.035, f: 'gloss' }), ...[-0.13, 0, 0.13].map((a) => tube([[s * 0.6 + a, 0.42, 0.018], [s * 0.6 + a, 0.6, -0.045], [s * 0.6 + a, 0.71, -0.13]], [0.018, 0.018], dark, { f: 'rubber' })), ...tongue(s * 0.6, 0.355, 0.08, [-16, 0, 0]), ...range(3, (i) => box([0.06, 0.012, 0.012, 0.004], i < 2 ? '58a8ff' : '9ba0a8', [s * (0.52 + i * 0.08), 0.12, 0.422], { f: i < 2 ? 'glow' : 'satin' })),
  ];
  return { parts: [
    rise([[0.04, 0.13, 0.44, -0.44, 5], [0.7, 0.1, 0.37, -0.39, 5], [1.2, 0.11, 0.32, -0.36, 5], [1.36, 0.15, 0.28, -0.33, 5]], dark, { f: 'gloss' }), rise(wing, white, { f: 'gloss' }), rise(wing.map((r) => [...r.slice(0, 5), -r[5]]), white, { f: 'gloss' }),
    ...[-1, 1].flatMap(shelf), box([0.02, 0.8, 0.012, 0.005], '58a8ff', [0, 0.72, 0.385], { r: [-7, 0, 0], f: 'glow' }), box([0.36, 0.05, 0.86, 0.02], dark, [0, 0.03, 0]), ...usbC(0, 0.16, -0.44), ...range(5, (i) => box([0.12, 0.018, 0.016, 0.006], '4a4d57', [0, 0.5 + i * 0.07, -0.405])),
  ], view: [-0.5, 0.28] };
}
/** The Tandem, Xbox One: cut like a stone, all flat faces; two sloping seats with contacts back to back with a ridge. */
function tandem() {
  const c = '3a3c44', hi = '4d505a', low = '2b2d33', flat = { e: 0.006, f: 'satin' };
  const seat = (s) => [
    ...pose([
      cut([[-0.36, -0.36], [0.3, -0.42], [0.42, -0.12], [0.36, 0.34], [0.08, 0.44], [-0.34, 0.36], [-0.44, 0.02]].map(([x, y]) => [s * x, y]), 0.12, hi, [0, 0, 0], flat), cut([[-0.26, -0.26], [0.22, -0.3], [0.31, -0.08], [0.26, 0.24], [0.05, 0.32], [-0.24, 0.26], [-0.32, 0.01]].map(([x, y]) => [s * x, y]), 0.03, '17181b', [0, 0, 0.066], { e: 0.004, f: 'matte' }),
      // The hump that fills a pad's battery bay, with two gold contacts.
      cut([[-0.2, -0.15], [0.2, -0.15], [0.24, 0], [0.16, 0.17], [-0.16, 0.17], [-0.24, 0]], 0.12, c, [0, 0, 0.13], { e: 0.03, f: 'satin' }), ...[-0.08, 0.08].map((x) => box([0.05, 0.1, 0.02, 0.006], 'e0b95a', [x, -0.02, 0.194], { f: 'metal' })),
    ], [-38, s * 10, 0], [s * 0.56, 0.42, 0.06]),
    cut([[-0.02, 0.0], [1.06, 0.0], [1.14, 0.12], [0.92, 0.34], [0.5, 0.4], [-0.02, 0.62]].map(([x, y]) => [s * x, y]), 0.5, c, [0, 0, -0.2], flat), cut([[-0.02, 0.0], [1.08, 0.0], [0.98, 0.14], [0.52, 0.2], [-0.02, 0.16]].map(([x, y]) => [s * x, y]), 0.5, low, [0, 0, 0.28], flat),
    box([0.12, 0.02, 0.02, 0.006], s < 0 ? '7dea6e' : 'f0a53a', [s * 0.56, 0.08, 0.532], { f: 'glow' }),
  ];
  return { parts: [
    ...[-1, 1].flatMap(seat),
    // The ridge between the seats: a tall cut crystal.
    cut([[-0.17, 0.0], [0.17, 0.0], [0.22, 0.36], [0.06, 0.94], [-0.1, 0.88], [-0.22, 0.4]], 0.44, c, [0, 0, -0.1], { e: 0.09, f: 'satin' }), cut([[-0.09, 0.1], [0.07, 0.08], [0.11, 0.38], [0.02, 0.74], [-0.1, 0.42]], 0.03, hi, [0, 0, 0.13], { e: 0.01, f: 'gloss' }),
    plan([[-1.02, 0.44], [1.02, 0.44], [1.0, -0.38], [-1.0, -0.38]], 0.016, '17181b', [0, 0.004, 0], { e: 0.004, f: 'rubber' }), box([0.12, 0.05, 0.02, 0.008], '08090b', [0, 0.14, -0.452]), ...[-0.3, 0.3].flatMap((x) => [box([0.16, 0.075, 0.02, 0.008], '08090b', [x, 0.14, -0.452]), box([0.12, 0.022, 0.024, 0.004], 'dfe3ea', [x, 0.15, -0.453])]),
  ], view: [-0.4, 0.36] };
}
/** PowerArc, the PlayStation Portal: one white sheet that bends from the foot up into an arch, a trough across it. */
function powerArc() {
  const white = 'eceef2', dark = '2b2d33';
  const back = [[-0.74, 0], ...range(29, (i) => { const a = PI - (i * PI) / 28; return [0.74 * cos(a), 0.5 + 0.42 * sin(a)]; }), [0.74, 0]], gap = [[-0.44, 0.1], ...range(29, (i) => { const a = PI - (i * PI) / 28; return [0.44 * cos(a), 0.38 + 0.26 * sin(a)]; }), [0.44, 0.1]];
  return { parts: [
    ...pose([cut(back, 0.09, white, [0, 0, 0], { h: [gap], e: 0.03, f: 'gloss' }), cut(scaled(back, 0.86, [0, 0.45]), 0.02, dark, [0, 0, 0.044], { h: [scaled(gap, 1.12, [0, 0.36])], e: 0.006, f: 'rubber' }), cut(scaled(back, 0.92, [0, 0.45]), 0.02, 'b9bdc8', [0, 0, -0.044], { h: [scaled(gap, 1.06, [0, 0.36])], e: 0.006, f: 'rubber' })], [-17, 0, 0], [0, 0.16, -0.08]),
    plan([...range(29, (i) => { const a = (i * PI) / 28; return [0.95 * cos(a), 0.06 + 0.46 * sin(a)]; }), ...rounded([[-0.95, -0.5, 0.2], [0.95, -0.5, 0.2]].concat([[0.95, 0, 0], [-0.95, 0, 0]])).slice(0, 18)], 0.11, white, [0, 0.06, 0], { e: 0.035, f: 'gloss' }),
    // The trough: a low lip before, soft ground, the tongue in the middle.
    side(rounded([[-0.14, 0.1], [0.27, 0.1], [0.3, 0.27, 0.03], [0.225, 0.27, 0.03], [0.17, 0.18, 0.02], [0.02, 0.18, 0.02], [-0.04, 0.34, 0.03], [-0.14, 0.34, 0.03]]), 1.56, white, [0, 0, 0], { e: 0.025, f: 'gloss' }), box([1.44, 0.014, 0.13, 0.005], dark, [0, 0.185, 0.095], { f: 'rubber' }), ...tongue(0, 0.2, 0.09, [-14, 0, 0]),
    tube(range(9, (i) => { const a = PI * (0.18 + (i * 0.64) / 8); return [0.93 * cos(a), 0.062, 0.06 + 0.462 * sin(a)]; }), [0.012, 0.012], '58a8ff', { f: 'glow' }), ...usbC(0, 0.065, -0.502), plan(oblong(1.4, 0.6, 0.2), 0.014, dark, [0, 0.005, 0], { e: 0.003, f: 'rubber' }), box([1.0, 0.18, 0.06, 0.02], white, [0, 0.19, -0.16], { f: 'gloss' }),
  ], view: [-0.45, 0.3] };
}
/** Power Cradle, two Joy-Con 2: low and wide, two deep berths side by side leaning back. */
function powerCradle() {
  const c = '34363d', hi = '4a4d57', dark = '17181b', cyan = '35c3ea', coral = 'ff6a55';
  const berth = (s, lit) => pose([
    // A trough with high cheeks, open above: the metal pins and magnets on its floor.
    cut(rounded([[-0.27, 0, 0.05], [0.27, 0, 0.05], [0.27, 0.86, 0.12], [-0.27, 0.86, 0.12]]), 0.1, c, [0, 0, -0.09], { e: 0.03, f: 'satin' }), ...[-1, 1].map((q) => side(rounded([[-0.12, 0], [0.24, 0], [0.24, 0.3, 0.09], [0.06, 0.62, 0.12], [-0.04, 0.84, 0.05], [-0.12, 0.84, 0.03]]), 0.075, hi, [q * 0.235, 0, 0], { e: 0.025, f: 'satin' })), box([0.4, 0.74, 0.02, 0.008], dark, [0, 0.42, -0.034], { f: 'rubber' }),
    box([0.42, 0.07, 0.3, 0.02], dark, [0, 0.05, 0.09]), box([0.05, 0.44, 0.05, 0.016], '9ba0a8', [0, 0.42, -0.01], { f: 'metal' }), ...range(5, (i) => box([0.026, 0.026, 0.012, 0.004], 'e0b95a', [0, 0.3 + i * 0.06, 0.018], { f: 'metal' })), ...[0.68, 0.18].map((y) => box([0.11, 0.05, 0.04, 0.014], 'c9ccd4', [0, y, -0.012], { f: 'metal' })), box([0.02, 0.5, 0.012, 0.004], s < 0 ? cyan : coral, [s * 0.13, 0.42, -0.022], { f: 'glow' }),
  ], [-22, 0, 0], [s * 0.325, 0.14, 0.06]).concat([box([0.1, 0.02, 0.014, 0.006], lit, [s * 0.325, 0.12, 0.452], { f: 'glow' })]);
  return { parts: [
    side(rounded([[0.45, 0, 0.03], [0.45, 0.17, 0.05], [0.3, 0.25, 0.08], [-0.24, 0.36, 0.08], [-0.42, 0.3, 0.08], [-0.46, 0, 0.03]]), 1.5, c, [0, 0, 0], { e: 0.045, f: 'satin' }), ...berth(-1, '7dea6e'), ...berth(1, 'f0a53a'),
    plan(oblong(1.36, 0.78, 0.06), 0.016, dark, [0, 0.005, 0], { e: 0.004, f: 'rubber' }), ...usbC(0, 0.15, -0.452), box([1.1, 0.02, 0.02, 0.008], hi, [0, 0.24, -0.44]),
  ], view: [-0.42, 0.34] };
}
/** Power Spire, four Joy-Con 2: a slim post on a round foot, a berth down each of its four sides. */
function powerSpire() {
  const c = '34363d', hi = '4d505a', dark = '17181b';
  const berth = (i) => pose([
    cut(oblong(0.25, 1.06, 0.07, [0, 0.88]), 0.05, hi, [0, 0, 0.2], { e: 0.016, f: 'satin' }), box([0.13, 0.9, 0.02, 0.008], dark, [0, 0.88, 0.226], { f: 'matte' }), box([0.05, 0.56, 0.05, 0.016], 'aeb3be', [0, 0.92, 0.246], { f: 'metal' }), ...range(5, (k) => box([0.026, 0.026, 0.012, 0.004], 'e0b95a', [0, 0.8 + k * 0.06, 0.273], { f: 'metal' })), ...[0.52, 1.28].map((y) => box([0.11, 0.06, 0.04, 0.014], 'c9ccd4', [0, y, 0.236], { f: 'metal' })),
    // A ledge under each, and its own light on the foot.
    side([[0.16, 0.2], [0.42, 0.2], [0.44, 0.25], [0.3, 0.33], [0.16, 0.36]], 0.25, c, [0, 0, 0], { e: 0.02, f: 'satin' }), box([0.09, 0.02, 0.014, 0.006], i % 2 ? '7dea6e' : '58d8ff', [0, 0.122, 0.545], { f: 'glow' }),
  ], [0, i * 90, 0]);
  return { parts: [
    turn([[0, 0], [0.55, 0, 0.02], [0.565, 0.06, 0.03], [0.54, 0.16, 0.04], [0.3, 0.215, 0.04], [0, 0.22]], c, [0, 0, 0], { f: 'satin' }), ring([0.555, 0.009], hi, [0, 0.085, 0], { r: FACE, f: 'metal' }), rise([[0.18, 0.2, 0.2, -0.2, 7], [0.8, 0.185, 0.185, -0.185, 7], [1.46, 0.185, 0.185, -0.185, 7], [1.55, 0.175, 0.175, -0.175, 7], [1.58, 0.15, 0.15, -0.15, 6]], c, { f: 'satin' }), plan(oblong(0.24, 0.24, 0.05), 0.02, hi, [0, 1.584, 0], { e: 0.006, f: 'gloss' }), ...many(4, berth), ...pose(usbC(0, 0.06, -0.558), [0, 45, 0]),
    cyl([0.5, 0.5, 0.014, 0.004], dark, [0, 0.005, 0], { f: 'rubber' }),
  ], view: [-0.7, 0.26] };
}
/** Nyko's base for the first Switch: the tablet stands in the middle, a rail at each end for a controller. */
function nykoBase() {
  const c = '34363d', hi = '4a4d57', dark = '17181b';
  return { parts: [
    plan(rounded([[-1.36, -0.36, 0.14], [1.36, -0.36, 0.14], [1.36, 0.3, 0.14], [0.96, 0.44, 0.1], [-0.96, 0.44, 0.1], [-1.36, 0.3, 0.14]]), 0.16, c, [0, 0.09, 0], { e: 0.04, f: 'satin' }), plan(oblong(2.5, 0.6, 0.12), 0.016, dark, [0, 0.008, 0], { e: 0.004, f: 'rubber' }),
    // The trough and the leaning back.
    side(rounded([[-0.3, 0.14], [0.34, 0.14], [0.34, 0.29, 0.04], [0.24, 0.29, 0.03], [0.17, 0.2, 0.02], [0.0, 0.2, 0.02], [-0.18, 0.78, 0.04], [-0.27, 0.78, 0.04]]), 1.56, c, [0, 0, 0], { e: 0.03, f: 'satin' }), ...pose([box([1.36, 0.42, 0.016, 0.006], dark, [0, 0, 0], { f: 'rubber' }), ...range(3, (i) => box([1.1, 0.024, 0.02, 0.008], hi, [0, -0.1 + i * 0.1, 0.004], { f: 'rubber' }))], [-17.3, 0, 0], [0, 0.5, -0.08]), box([1.48, 0.012, 0.14, 0.004], dark, [0, 0.203, 0.088], { f: 'rubber' }), ...tongue(0, 0.215, 0.085, [-10, 0, 0]),
    // End posts: each a steel rail with its stop, standing up.
    ...[-1, 1].flatMap((s) => pose([box([0.2, 0.98, 0.2, 0.05], c, [0, 0.49, 0], { f: 'satin' }), box([0.03, 0.88, 0.12, 0.008], hi, [s * 0.108, 0.5, 0]), box([0.03, 0.86, 0.07, 0.006], 'c9ccd4', [s * 0.13, 0.52, 0], { f: 'metal' }), box([0.022, 0.86, 0.11, 0.006], 'e3e6ec', [s * 0.152, 0.52, 0], { f: 'metal' }), box([0.07, 0.04, 0.14, 0.01], dark, [s * 0.13, 0.09, 0]), ...range(4, (i) => box([0.012, 0.04, 0.012, 0.003], 'e0b95a', [s * 0.166, 0.16, -0.027 + i * 0.018], { f: 'metal' })), box([0.09, 0.016, 0.012, 0.005], s < 0 ? '7dea6e' : 'f0a53a', [0, 0.86, 0.104], { f: 'glow' })], [-10, 0, 0], [s * 1.02, 0.12, -0.02])),
    box([1.2, 0.5, 0.02, 0.02], hi, [0, 0.42, -0.296]), ...range(4, (i) => box([0.8, 0.026, 0.014, 0.008], dark, [0, 0.32 + i * 0.07, -0.31])), ...usbC(0.4, 0.1, -0.362), plan(oblong(0.3, 0.02, 0.008), 0.02, 'e3e6ec', [0, 0.1, 0.442], { e: 0.004, f: 'glow' }),
  ], view: [-0.42, 0.28] };
}

/** Xbox: one white battery with its door, and the cable that fills it. */
function chargeKit() {
  const white = 'e9ebef', pale = 'c9ccd4';
  const door = [
    cut(rounded([[-0.46, 0.0, 0.12], [0.46, 0.0, 0.12], [0.4, 0.54, 0.14], [-0.4, 0.54, 0.14]]), 0.09, white, [0, 0, 0], { e: 0.035, f: 'satin' }), box([0.18, 0.05, 0.05, 0.014], pale, [0, 0.53, -0.01]), ...many(4, (j) => range(11 - (j % 2), (i) => disc(-0.25 + i * 0.05 + (j % 2) * 0.025, 0.12 + j * 0.05, 0.046, 0.01, 0.008, pale, { f: 'matte' }))), ...[-0.24, 0.24].map((x) => box([0.09, 0.05, 0.05, 0.014], pale, [x, 0.03, -0.045])), ...range(4, (i) => box([0.5, 0.02, 0.02, 0.006], pale, [0, 0.15 + i * 0.08, -0.044])),
  ];
  const cell = [cut(oblong(0.66, 0.44, 0.06), 0.18, white, [0, 0, 0], { e: 0.035, f: 'satin' }), ...[-0.2, 0.2].map((x) => box([0.09, 0.1, 0.014, 0.006], 'e0b95a', [x, 0.1, 0.09], { f: 'metal' }))];
  return { parts: [
    ...pose(door, [-14, 14, 0], [-0.44, 0.02, -0.16]), ...pose(cell, [-24, -14, 0], [0.5, 0.245, -0.14]),
    // The cable: a flat coil held by a band, both ends out.
    ...range(4, (i) => ring([0.43 - (i % 2) * 0.062, 0.03], white, [0.02, 0.032 + Math.floor(i / 2) * 0.058, 0.62], { r: FACE, f: 'rubber' })), box([0.18, 0.15, 0.12, 0.02], '9ba0a8', [-0.38, 0.075, 0.62], { f: 'rubber' }), lead([[0.36, 0.1, 0.78], [0.5, 0.05, 0.9], [0.72, 0.034, 0.9], [0.9, 0.034, 0.74]], white, 0.03), ...plug(0.97, 0.04, 0.64, [-90, 0, -32], pale), lead([[-0.2, 0.08, 0.98], [-0.46, 0.034, 1.08], [-0.72, 0.034, 1.0]], white, 0.03), ...plug(-0.84, 0.045, 0.95, [-90, 0, 66], pale),
  ], view: [-0.3, 0.42] };
}

/* ---------- Cases and grips. 1 = 100 mm. ---------- */
/** A hard shell in two halves on a hinge along its foot, standing up. */
function shellCase({ w, h, d, r, c, f = 'cloth', lining, zip, press = [], bed = [], lid: inLid = [], wall = 0.05 }) {
  const o = (g) => oblong(w + g * 2, h + g * 2, r + g, [0, h / 2]);
  const half = (s) => [cut(o(0), d, c, [0, 0, (s * d) / 2], { h: [o(-wall)], e: 0.004, f }), cut(o(0), 0.07, c, [0, 0, s * (d + 0.02)], { e: 0.03, f }), cut(o(0.012), 0.032, zip, [0, 0, s * 0.02], { h: [o(-wall)], e: 0.008, f: 'satin' }), cut(o(-wall + 0.004), 0.02, lining, [0, 0, s * (d - 0.02)], { e: 0.004, f: 'soft' })];
  const relief = (s) => press.map(([p, t, col, fin]) => cut(p, t, col ?? c, [0, 0, s * (d + 0.05)], { e: t * 0.4, f: fin ?? f }));
  return { back: [...half(-1), ...relief(-1).slice(0, 1), cut(o(-wall - 0.006), d * 0.6, lining, [0, 0, -d * 0.62], { e: 0.012, f: 'soft', h: bed })], lid: [...half(1), ...relief(1), ...inLid] };
}
const puller = (x, y, z, c) => [box([0.05, 0.06, 0.05, 0.012], 'c9ccd4', [x, y, z], { f: 'metal' }), box([0.08, 0.16, 0.03, 0.016], c, [x, y - 0.09, z + 0.035], { r: [0, 0, 8], f: 'rubber' })];
const cards = (n, w, y, z, c, tab) => many(n, (i) => { const x = (i - (n - 1) / 2) * w; return [box([0.25, 0.3, 0.03, 0.02], c, [x, y, z], { f: 'soft' }), box([0.21, 0.05, 0.034, 0.012], tab, [x, y - 0.11, z - 0.004], { f: 'soft' })]; });
/** Elite Shell, Switch Lite: a small hard case, ridges fanning over its lid, a soft handle on top. */
function eliteShell() {
  const [w, h, d] = [2.3, 1.12, 0.2], c = '34363d';
  const facet = (s) => rounded([[s * 0.98, 0.16, 0.08], [s * 0.98, h - 0.16, 0.08], [s * 0.42, h - 0.16, 0.05], [s * 0.2, h / 2, 0.06], [s * 0.42, 0.16, 0.05]].slice());
  const { back, lid } = shellCase({ w, h, d, r: 0.24, c, f: 'matte', lining: '5b5f6a', zip: '6d717c', press: [[oblong(w - 0.2, h - 0.2, 0.17, [0, h / 2]), 0.03, '3d4049'], [facet(1), 0.06, '474a54'], [facet(-1), 0.06, '474a54']], bed: [oblong(2.08, 0.9, 0.12, [0, h / 2])], lid: cards(8, 0.26, h * 0.62, d - 0.055, '34363d', '8f949f') });
  const handle = [tube([[-0.36, h - 0.01, 0], [-0.31, h + 0.13, 0], [-0.15, h + 0.2, 0], [0.15, h + 0.2, 0], [0.31, h + 0.13, 0], [0.36, h - 0.01, 0]], [0.036, 0.036], '4d505a', { w: 1.9, f: 'rubber' }), ...[-0.36, 0.36].map((x) => box([0.13, 0.04, 0.17, 0.014], '6d717c', [x, h + 0.014, 0]))];
  return { parts: [...back, ...joined([...lid, ...many(4, (i) => [-1, 1].map((s) => box([0.4 - i * 0.03, 0.018, 0.014, 0.006], '6d717c', [s * 0.72, 0.36 + i * 0.13, d + 0.083], { f: 'satin' })))], 0), ...handle, ...puller(0.86, h + 0.0, 0.03, '6d717c')], joints: [{ label: 'Open the case', at: [0, 0, 0], axis: [1, 0, 0], by: 80 }], view: [-0.4, 0.18] };
}
/** EVA case, Switch 2: larger, moulded, lying open: a bed with a strap, a flap of net, a row of cards. */
function evaCase() {
  const [w, h, d] = [2.92, 1.36, 0.22], c = '3a3c44', open = 108;
  const net = [cut(rounded([[-1.2, 0.12, 0.08], [1.2, 0.12, 0.08], [1.2, 0.74, 0.03], [-1.2, 0.74, 0.03]]), 0.03, '2b2d33', [0, 0, d - 0.07], { e: 0.008, f: 'soft', h: many(3, (j) => range(17, (i) => oblong(0.1, 0.13, 0.03, [-1.05 + i * 0.131, 0.25 + j * 0.17]))) }), box([2.4, 0.05, 0.045, 0.016], '7b7f88', [0, 0.75, d - 0.08], { f: 'soft' })];
  const { back, lid } = shellCase({ w, h, d, r: 0.34, c, lining: '6d717c', zip: '26282e', press: [[oblong(w - 0.36, h - 0.36, 0.22, [0, h / 2]), 0.05, '474a54'], [oblong(w - 0.9, h - 0.74, 0.12, [0, h / 2]), 0.075, '3d4049']], bed: [oblong(2.66, 1.1, 0.26, [0, h / 2])], lid: [...net, ...cards(8, 0.29, 1.05, d - 0.055, '34363d', '9ba0a8')] });
  const lay = (l) => pose(pose(l, [-90, 0, 0]), [0, 180, 0], [0, d + 0.08, 0]);
  const loop = [box([0.1, 0.12, 0.09, 0.02], '26282e', [w / 2 + 0.02, 0.98, -0.05]), tube([[w / 2 + 0.03, 1.0, -0.05], [w / 2 + 0.2, 1.02, -0.12], [w / 2 + 0.3, 0.8, -0.2], [w / 2 + 0.25, 0.44, -0.24], [w / 2 + 0.14, 0.44, -0.23], [w / 2 + 0.14, 0.76, -0.17], [w / 2 + 0.04, 0.95, -0.06]], [0.024, 0.024], '5b5f6a', { w: 1.8, f: 'cloth' })];
  return { parts: [...lay([...back, cut(oblong(2.64, 1.08, 0.25, [0, h / 2]), 0.02, '4d505a', [0, 0, -d + 0.03], { e: 0.005, f: 'soft' }), box([0.16, 1.14, 0.03, 0.012], '34363d', [-0.5, h / 2, -d * 0.36], { f: 'soft' }), box([0.2, 0.26, 0.04, 0.016], '26282e', [-0.5, h / 2 + 0.2, -d * 0.36 + 0.012], { f: 'soft' }), ...puller(1.0, h, -0.03, '7b7f88'), ...loop]), ...joined(lay(pose(lid, [open, 0, 0])), 0)], joints: [{ label: 'Close the case', at: [0, d + 0.08, 0], axis: [-1, 0, 0], by: -open }], view: [-0.42, 0.44] };
}
/** Bubble Case, Switch Lite: a fat blue foam surround, swollen at the corners, open over the face, a leg behind. */
function bubbleCase() {
  const c = '2f8fe8', deep = '1f6cc0', [W, H, D] = [2.36, 1.17, 0.34], o = (g, r) => oblong(W + g * 2, H + g * 2, r, [0, H / 2]);
  // The outline itself swells at the four corners.
  const bumper = (g) => { const [x, y, a, b, q, s] = [W / 2 + g, H / 2 + g, W / 2 - 0.42, H / 2 - 0.36, 0.055, 0.05]; return rounded([[-x, -y, 0.24], [-a - s, -y, 0.04], [-a, -y + q, 0.04], [a, -y + q, 0.04], [a + s, -y, 0.04], [x, -y, 0.24], [x, -b - s, 0.04], [x - q, -b, 0.04], [x - q, b, 0.04], [x, b + s, 0.04], [x, y, 0.24], [a + s, y, 0.04], [a, y - q, 0.04], [-a, y - q, 0.04], [-a - s, y, 0.04], [-x, y, 0.24], [-x, b + s, 0.04], [-x + q, b, 0.04], [-x + q, -b, 0.04], [-x, -b - s, 0.04]]).map(([m, n]) => [m, n + H / 2]); };
  return { parts: [
    cut(bumper(0), D, c, [0, 0, 0], { h: [o(-0.18, 0.12)], e: 0.035, f: 'matte' }), cut(bumper(0.022), D * 0.42, '4ba5f5', [0, 0, 0], { h: [o(-0.1, 0.2)], e: 0.03, f: 'matte' }), cut(o(-0.06, 0.24), 0.09, c, [0, 0, -D / 2 + 0.03], { e: 0.03, f: 'matte' }), cut(o(-0.16, 0.13), 0.02, deep, [0, 0, -D / 2 + 0.082], { e: 0.005, f: 'matte' }),
    // Small bubbles on the corners.
    ...[0.17, H - 0.17].map((y) => ring([0.075, 0.018], '4ba5f5', [W / 2 - 0.135, y, -D / 2 - 0.004], { m: 1, f: 'matte' })), ...[0.15, H - 0.15].flatMap((y) => range(3, (i) => blob([0.03, 0.03, 0.02], '4ba5f5', [W / 2 - 0.09 - i * 0.11, y > 0.5 ? H - 0.088 : 0.088, D / 2 - 0.002], { m: 1, f: 'matte' }))),
    // Ways in for the shoulder keys, vents and the port; a lip round the face.
    ...[-1, 1].map((s) => box([0.24, 0.05, 0.13, 0.02], '123f78', [s * 0.58, H - 0.05, 0])), box([0.5, 0.04, 0.1, 0.02], '123f78', [0, H - 0.044, 0]), box([0.24, 0.05, 0.1, 0.02], '123f78', [0, 0.05, 0]), cut(o(-0.145, 0.14), 0.03, deep, [0, 0, D / 2 - 0.018], { h: [o(-0.19, 0.1)], e: 0.01, f: 'matte' }),
    // Inside, where the console's back lies: ribs.
    ...range(5, (i) => box([0.03, 0.56, 0.02, 0.008], c, [-0.6 + i * 0.3, H / 2, -D / 2 + 0.094], { f: 'matte' })),
    // Behind: rows of bubbles, and the leg let into them.
    ...many(2, (j) => range(7, (i) => (abs(i - 3) < 1.5 ? null : blob([0.1, 0.1, 0.045], c, [-0.81 + i * 0.27, 0.42 + j * 0.34, -D / 2 - 0.014], { f: 'matte' }))).filter(Boolean)), box([0.62, 0.74, 0.02, 0.01], deep, [0, 0.52, -D / 2 - 0.016], { f: 'matte' }), { ...cut(rounded([[-0.26, 0.2, 0.05], [0.26, 0.2, 0.05], [0.22, 0.84, 0.06], [-0.22, 0.84, 0.06]]), 0.05, '4ba5f5', [0, 0, -D / 2 - 0.042], { e: 0.015, f: 'satin' }), j: 0 }, cyl([0.03, 0.03, 0.56, 0.008], deep, [0, 0.84, -D / 2 - 0.036], { r: [0, 0, 90] }),
  ], joints: [{ label: 'Fold out the stand', at: [0, 0.84, -D / 2 - 0.04], axis: [1, 0, 0], by: 42 }], view: [-0.42, 0.22] };
}
/** Joy-Track: for each Joy-Con 2 a sled to stand it on edge in, with a hump for the palm and a wing for the thumb. */
function joyTrack() {
  const c = '3a3c44', hi = '4d505a', dark = '17181b';
  const one = (accent) => [
    // The sled, glossy feet below.
    plan([[-0.36, 0.5], [-0.2, 0.62], [0.1, 0.64], [0.34, 0.5], [0.42, 0.1], [0.44, -0.34], [0.3, -0.62], [0.0, -0.7], [-0.3, -0.6], [-0.42, -0.3], [-0.4, 0.1]], 0.07, hi, [0, 0.045, 0], { o: 1, e: 0.02, f: 'satin' }), ...[0.48, -0.52].map((z) => box([0.36, 0.014, 0.08, 0.006], 'c9ccd4', [0, 0.008, z])),
    // One shell, like a mouse's, split by the slot: a broad palm's side, a lower side for the thumb, joined behind.
    hull([[-0.66, 0.05, 0.05, 0.16, 2.6, 0.16], [-0.58, 0.16, 0.05, 0.3, 2.8, 0.2], [-0.36, 0.2, 0.05, 0.42, 3, 0.25], [-0.05, 0.19, 0.05, 0.42, 3, 0.255], [0.26, 0.165, 0.05, 0.33, 3, 0.235], [0.5, 0.12, 0.05, 0.22, 2.8, 0.19], [0.6, 0.05, 0.05, 0.14, 2.6, 0.17]], c, { f: 'satin' }),
    hull([[-0.62, 0.05, 0.05, 0.16, 2.8, -0.2], [-0.4, 0.11, 0.05, 0.36, 3, -0.23], [-0.05, 0.105, 0.05, 0.35, 3, -0.24], [0.3, 0.09, 0.05, 0.27, 3, -0.22], [0.54, 0.05, 0.05, 0.15, 2.8, -0.17]], c, { f: 'satin' }), blob([0.33, 0.16, 0.16, 2.8], c, [0.02, 0.2, -0.5], { f: 'satin' }),
    hull([[-0.42, 0.04, 0.05, 0.09, 2.6, -0.36], [-0.2, 0.12, 0.05, 0.12, 2.8, -0.4], [0.1, 0.12, 0.05, 0.11, 2.8, -0.4], [0.34, 0.04, 0.05, 0.09, 2.6, -0.33]], hi, { f: 'rubber' }),
    // The slot between them; the tongue that snaps into the rail; the window for the sensor.
    box([0.24, 0.03, 1.1, 0.01], dark, [-0.03, 0.09, 0.02], { f: 'matte' }), box([0.05, 0.05, 0.8, 0.014], accent, [-0.03, 0.12, 0.04], { f: 'satin' }), ...[-0.28, 0.36].map((z) => box([0.12, 0.05, 0.07, 0.014], 'c9ccd4', [-0.03, 0.125, z], { f: 'metal' })),
    ...range(4, (i) => box([0.012, 0.024, 0.22, 0.005], '6d717c', [0.441 - (i > 2 ? 0.012 : 0), 0.15 + i * 0.05, -0.16], { f: 'rubber' })),
  ];
  return { parts: [...pose(one('ff6a55'), [0, -14, 0], [0.58, 0, 0.05]), ...pose(one('35c3ea').flatMap((q) => [twin(q)]), [0, 14, 0], [-0.58, 0, 0.05])], view: [-0.25, 0.5] };
}
/** Retro85: eight little grey cartridges, each to hold one game, in a clear box; one is out. */
function retro85() {
  const c = '9699a4', low = '6d717c', W = 0.5, H = 0.55;
  // Bars, drawn as plain cut pieces: there are over a hundred of them.
  const bar = (w, h, d, at) => cut([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], d, low, at, { e: 0.004 });
  const cart = [
    cut(rounded([[-0.2, 0, 0.01], [0.2, 0, 0.01], [0.2, 0.06], [W / 2, 0.06, 0.012], [W / 2, H, 0.02], [-W / 2, H, 0.02], [-W / 2, 0.06, 0.012], [-0.2, 0.06]]), 0.12, c, [0, 0, 0], { e: 0.014, f: 'satin' }),
    // Ridges down the left, a step at the top, an arrow at the foot, the slot below.
    ...range(8, (i) => bar(0.13, 0.022, 0.018, [-0.165, 0.14 + i * 0.05, 0.061])), ...[0.02, 0.075, 0.13, 0.185].map((x) => bar(0.026, 0.05, 0.018, [x, 0.49, 0.061])), cut([[-0.035, 0.02], [0.035, 0.02], [0, -0.03]], 0.014, low, [0.08, 0.115, 0.062], { e: 0.003 }), box([0.3, 0.02, 0.05, 0.006], '17181b', [0, 0.003, 0]), ...range(5, (i) => bar(0.36, 0.018, 0.012, [0, 0.18 + i * 0.07, -0.061])),
  ];
  const at = (i) => [-0.87 + (i % 4) * 0.58, 0.12 + Math.floor(i / 4) * 0.64], BW = 2.42, BH = 1.4, rim = (z, t = 0.02) => cut(oblong(BW, BH, 0.09, [0, BH / 2]), t, 'dfe9f2', [0, 0, z], { h: [oblong(BW - 0.05, BH - 0.05, 0.07, [0, BH / 2])], e: 0.005, f: 'gloss' });
  const boxed = [
    ...many(8, (i) => (i === 3 ? [] : pose(cart, [0, 0, 0], [...at(i), 0]))), cut(oblong(BW, BH, 0.09, [0, BH / 2]), 0.03, 'cfe0f0', [0, 0, 0.13], { e: 0.008, f: 'clear' }), cut(oblong(BW, BH, 0.09, [0, BH / 2]), 0.03, 'cfe0f0', [0, 0, -0.13], { e: 0.008, f: 'clear' }), cut(oblong(BW, BH, 0.09, [0, BH / 2]), 0.26, 'cfe0f0', [0, 0, 0], { h: [oblong(BW - 0.06, BH - 0.06, 0.07, [0, BH / 2])], e: 0.005, f: 'clear' }), rim(0.14), rim(-0.14), rim(0.005, 0.014),
    // Ledges the cartridges stand on, a clasp, two hinges.
    ...[0.1, 0.74].map((y) => box([BW - 0.08, 0.022, 0.2, 0.006], 'aebfce', [0, y, 0], { f: 'satin' })), box([0.3, 0.1, 0.05, 0.02], 'dfe9f2', [0, BH - 0.02, 0.14], { f: 'gloss' }), ...[-0.7, 0.7].map((x) => cyl([0.03, 0.03, 0.3, 0.008], 'dfe9f2', [x, 0.0, -0.13], { r: [0, 0, 90], f: 'gloss' })),
  ];
  return { parts: [...pose(boxed, [-10, 0, 0], [0, 0.04, 0]), ...pose(cart, [-8, -16, 0], [0.86, 0.01, 0.52])], view: [-0.35, 0.22] };
}

/* ---------- Small consoles. ---------- */
const port7 = (x, y, z) => [cut(rounded([[-0.13, -0.09, 0.02], [0.13, -0.09, 0.02], [0.13, 0.03, 0.02], [0.05, 0.09, 0.02], [-0.13, 0.09, 0.02]]), 0.04, '17181b', [x, y, z], { e: 0.008 }), ...range(7, (i) => disc(x - 0.07 + (i % 4) * 0.046 + (i > 3 ? 0.02 : 0), y + (i > 3 ? 0.03 : -0.03), z + 0.022, 0.013, 0.01, 'd9b257', { f: 'metal' }))];
const port9 = (x, y, z) => [cut(rounded([[-0.17, 0.07, 0.03], [0.17, 0.07, 0.03], [0.135, -0.07, 0.03], [-0.135, -0.07, 0.03]]), 0.04, '08090b', [x, y, z], { e: 0.008 }), cut(rounded([[-0.19, 0.09, 0.035], [0.19, 0.09, 0.035], [0.155, -0.09, 0.035], [-0.155, -0.09, 0.035]]), 0.024, '6d717c', [x, y, z - 0.004], { e: 0.006 }), ...range(9, (i) => disc(x - 0.09 + (i < 5 ? i * 0.045 : (i - 5) * 0.045 + 0.0225), y + (i < 5 ? 0.024 : -0.024), z + 0.022, 0.011, 0.01, 'c9ccd4', { f: 'metal' }))];
/** RetroN 1: a small grey block for the first Nintendo's cartridges, dark waist, and its square pad. */
function retron1() {
  const c = 'a6a9b3', low = '787b87', dark = '34363d', red = 'd6303a';
  const pad = [
    cut(oblong(1.3, 0.56, 0.06), 0.15, 'b0b3bc', [0, 0, 0], { e: 0.03, f: 'satin' }), cut(oblong(1.2, 0.42, 0.03), 0.014, '2b2d33', [0, -0.03, 0.075], { e: 0.004, f: 'satin' }), ...[0.09, 0.02].map((y) => box([0.36, 0.045, 0.012, 0.01], '8f949f', [-0.02, y, 0.083])), cut(oblong(0.36, 0.12, 0.03), 0.014, 'c3c5cc', [-0.02, -0.12, 0.083], { e: 0.004 }), ...[-0.11, 0.07].map((x) => cut(oblong(0.12, 0.045, 0.021), 0.03, '2b2d33', [x, -0.12, 0.094], { e: 0.007 })),
    ...cross(-0.42, -0.03, 0.1, 0.27, 0.09, 0.045, '474a54', { f: 'gloss' }), disc(-0.42, -0.03, 0.124, 0.026, 0.006, '2b2d33'), ...[0.29, 0.48].flatMap((x) => [cut(oblong(0.17, 0.17, 0.025), 0.014, 'c3c5cc', [x, -0.08, 0.083], { e: 0.004 }), disc(x, -0.08, 0.1, 0.064, 0.045, red)]), box([0.8, 0.3, 0.012, 0.005], low, [0, 0, -0.076]),
  ];
  return { parts: [
    plan(oblong(1.86, 1.7, 0.12), 0.2, low, [0, 0.14, 0], { e: 0.04, f: 'satin' }), plan(oblong(1.8, 1.64, 0.1), 0.05, dark, [0, 0.26, 0], { e: 0.01, f: 'satin' }), side(rounded([[0.85, 0.28, 0.02], [0.85, 0.36, 0.05], [0.16, 0.5, 0.1], [-0.02, 0.62, 0.06], [-0.72, 0.62, 0.05], [-0.85, 0.5, 0.05], [-0.85, 0.28, 0.02]]), 1.86, c, [0, 0, 0], { e: 0.045, f: 'satin' }),
    // The slot across the raised back, its two doors; ridges on both sides of it.
    plan(oblong(1.42, 0.4, 0.05), 0.03, low, [0, 0.62, -0.38], { e: 0.008, f: 'satin' }), box([1.3, 0.02, 0.26, 0.008], '08090b', [0, 0.636, -0.38], { f: 'matte' }), { ...box([1.26, 0.02, 0.12, 0.006], '5b5f6a', [0, 0.644, -0.315]), j: 0 }, { ...box([1.26, 0.02, 0.12, 0.006], '5b5f6a', [0, 0.644, -0.443]), j: 1 }, ...range(5, (i) => box([0.018, 0.02, 0.5, 0.006], low, [0.78 + i * 0.03, 0.618, -0.38], { m: 1 })),
    // On the slope: power and reset, square and red-lit, and a switch.
    ...pose([cut(oblong(0.8, 0.24, 0.05), 0.02, dark, [-0.38, 0, 0], { e: 0.006, f: 'satin' }), ...[-0.57, -0.2].map((x) => cut(oblong(0.28, 0.14, 0.03), 0.06, 'c3c5cc', [x, 0, 0.022], { e: 0.014, f: 'satin' })), box([0.05, 0.03, 0.02, 0.008], 'ff5145', [0.14, 0, 0.004], { f: 'glow' }), ...range(5, (i) => box([0.44, 0.016, 0.014, 0.005], low, [0.5, -0.08 + i * 0.04, 0.002]))], [-78.5, 0, 0], [0, 0.44, 0.5]),
    ...port7(-0.45, 0.15, 0.84), ...port7(0.45, 0.15, 0.84), box([0.3, 0.02, 0.02, 0.008], c, [0, 0.15, 0.846]),
    // Behind: three round jacks, the power.
    ...['f0c62f', 'eceef2', red].map((k, i) => [disc(-0.5 + i * 0.2, 0.15, -0.852, 0.055, 0.03, k, { f: 'satin' }), disc(-0.5 + i * 0.2, 0.15, -0.87, 0.024, 0.02, '08090b')]).flat(), box([0.16, 0.08, 0.03, 0.012], '08090b', [0.45, 0.15, -0.845]), ...range(5, (i) => box([1.0, 0.018, 0.016, 0.006], low, [0, 0.36 + i * 0.045, -0.85])), ...[-0.7, 0.7].flatMap((x) => [-0.6, 0.6].map((z) => cyl([0.08, 0.08, 0.05, 0.01], '26282e', [x, 0.024, z], { f: 'rubber' }))),
    ...pose(pad, [-76, 0, 9], [0.3, 0.15, 1.5]), lead([[0.3, 0.21, 1.22], [0.18, 0.06, 1.1], [-0.1, 0.04, 1.06], [-0.4, 0.08, 1.0], [-0.45, 0.15, 0.86]]),
  ], joints: [{ label: 'Push in the front door', at: [0, 0.644, -0.255], axis: [1, 0, 0], by: 55, press: 1 }, { label: 'Push in the back door', at: [0, 0.644, -0.503], axis: [1, 0, 0], by: -55, press: 1 }], view: [-0.42, 0.46] };
}
/** Mega RetroN HD: low and black, a great ring on top with the slot across it, and a crescent pad with three buttons. */
function megaRetron() {
  const c = '34363d', low = '26282e', hi = '4d505a', red = 'd8303a';
  const half = [[0, 0.3], [0.3, 0.33], [0.62, 0.3], [0.86, 0.12], [0.9, -0.16], [0.76, -0.4], [0.56, -0.42], [0.38, -0.26], [0.18, -0.18], [0, -0.17]];
  const pad = [
    cut(even(half), 0.19, '3a3c44', [0, 0, 0], { o: 1, e: 0.07, f: 'satin' }), disc(-0.55, 0.0, 0.094, 0.215, 0.02, '17181b'), turn([[0, 0], [0.175, 0, 0.01], [0.18, 0.03, 0.015], [0.09, 0.018], [0, 0.014]], '474a54', [-0.55, 0.0, 0.1], { r: FACE, f: 'satin' }), ...cross(-0.55, 0.0, 0.125, 0.29, 0.095, 0.035, '5b5f6a'),
    cut([[0.24, -0.16], [0.42, -0.15], [0.66, -0.02], [0.78, 0.12], [0.7, 0.22], [0.52, 0.14], [0.34, 0.0], [0.22, -0.06]], 0.02, '17181b', [0, 0, 0.096], { o: 1, e: 0.006, f: 'gloss' }), ...[[0.33, -0.09], [0.5, 0.0], [0.66, 0.11]].map(([x, y]) => disc(x, y, 0.12, 0.07, 0.05, '5b5f6a')), cut(oblong(0.15, 0.05, 0.024), 0.03, red, [0.02, 0.09, 0.096], { r: [0, 0, 24], e: 0.008, f: 'gloss' }), box([0.6, 0.2, 0.014, 0.006], low, [0, 0.08, -0.096]),
  ];
  return { parts: [
    plan(rounded([[-1.16, 0.84, 0.16], [-1.08, -0.84, 0.12], [1.08, -0.84, 0.12], [1.16, 0.84, 0.16]]), 0.16, low, [0, 0.12, 0], { e: 0.04, f: 'satin' }), plan(rounded([[-1.12, 0.8, 0.14], [-1.05, -0.81, 0.1], [1.05, -0.81, 0.1], [1.12, 0.8, 0.14]]), 0.16, c, [0, 0.27, 0], { e: 0.05, f: 'satin' }), plan(rounded([[-1.15, 0.83, 0.15], [-1.075, -0.83, 0.11], [1.075, -0.83, 0.11], [1.15, 0.83, 0.15]]), 0.02, red, [0, 0.195, 0], { e: 0.004, f: 'gloss' }),
    // The ring and its raised disc.
    cyl([0.68, 0.72, 0.08, 0.03], hi, [0, 0.37, -0.12], { f: 'satin' }), cyl([0.6, 0.62, 0.05, 0.016], c, [0, 0.415, -0.12], { f: 'gloss' }), ring([0.645, 0.012], red, [0, 0.413, -0.12], { r: FACE, f: 'gloss' }), plan(oblong(1.04, 0.26, 0.05), 0.04, hi, [0, 0.445, -0.16], { e: 0.012, f: 'satin' }), box([0.94, 0.016, 0.17, 0.006], '08090b', [0, 0.462, -0.16], { f: 'matte' }), { ...box([0.92, 0.02, 0.078, 0.006], '5b5f6a', [0, 0.468, -0.119]), j: 0 }, { ...box([0.92, 0.02, 0.078, 0.006], '5b5f6a', [0, 0.468, -0.201]), j: 1 },
    ...range(4, (i) => tube(range(7, (k) => { const a = PI * (1.62 + (k / 6) * 0.3), r = 0.8 + i * 0.07; return [r * cos(a), 0.352, -0.12 - r * sin(a) * -1]; }).map(([x, y, z]) => [x, y, -0.24 - z]).filter(([x, , z]) => abs(x) < 1.02 && abs(z) < 0.74), [0.012, 0.012], hi, { f: 'satin' })).filter((q) => q.p.length > 2),
    // Before it: a sliding switch, a button, the light.
    box([0.34, 0.03, 0.13, 0.02], '17181b', [-0.72, 0.352, 0.62]), box([0.13, 0.07, 0.09, 0.02], 'dfe3ea', [-0.78, 0.375, 0.62], { f: 'satin' }), cyl([0.075, 0.08, 0.06, 0.016], 'dfe3ea', [0.72, 0.37, 0.62], { f: 'satin' }), ring([0.095, 0.01], '17181b', [0.72, 0.352, 0.62], { r: FACE }), box([0.14, 0.014, 0.03, 0.006], 'ff5145', [0, 0.352, 0.68], { f: 'glow' }),
    ...port9(-0.5, 0.15, 0.85), ...port9(0.5, 0.15, 0.85), cut([[-0.12, 0.045], [0.12, 0.045], [0.12, -0.015], [0.09, -0.045], [-0.09, -0.045], [-0.12, -0.015]], 0.03, '08090b', [-0.3, 0.13, -0.835], { e: 0.004 }), box([0.16, 0.012, 0.034, 0.004], 'c9ccd4', [-0.3, 0.135, -0.837], { f: 'metal' }), box([0.13, 0.055, 0.03, 0.01], '08090b', [0.3, 0.13, -0.835]), ...range(3, (i) => box([1.5, 0.018, 0.016, 0.006], hi, [0, 0.25 + i * 0.035, -0.81])), ...[-0.9, 0.9].flatMap((x) => [-0.62, 0.62].map((z) => cyl([0.08, 0.08, 0.05, 0.01], '17181b', [x, 0.024, z], { f: 'rubber' }))),
    ...pose(pad, [-74, 0, -10], [-0.42, 0.18, 1.5]), lead([[-0.36, 0.26, 1.22], [-0.26, 0.1, 1.08], [-0.2, 0.05, 1.0], [-0.42, 0.08, 0.96], [-0.5, 0.14, 0.9]]),
  ], joints: [{ label: 'Push in the front door', at: [0, 0.468, -0.08], axis: [1, 0, 0], by: 55, press: 1 }, { label: 'Push in the back door', at: [0, 0.468, -0.24], axis: [1, 0, 0], by: -55, press: 1 }], view: [0.42, 0.46] };
}

/** On its screen: a meadow of our own, in steps. x and y from -1 to 1. */
const MEADOW = [
  [[[-1, -1], [1, -1], [1, 1], [-1, 1]], '5cc4ee'], [[[0.42, 0.35], [0.42, 0.65], [0.5, 0.65], [0.5, 0.77], [0.7, 0.77], [0.7, 0.65], [0.78, 0.65], [0.78, 0.35]], 'fff0a6'], [[[-0.8, 0.45], [-0.8, 0.58], [-0.68, 0.58], [-0.68, 0.7], [-0.4, 0.7], [-0.4, 0.58], [-0.22, 0.58], [-0.22, 0.45]], 'f7fbff'],
  [[[-1, -1], [-1, 0], [-0.8, 0], [-0.8, 0.2], [-0.55, 0.2], [-0.55, 0.06], [-0.2, 0.06], [-0.2, -0.12], [0.2, -0.12], [0.2, 0.1], [0.6, 0.1], [0.6, -0.04], [1, -0.04], [1, -1]], '3f9f78'], [[[-1, -1], [-1, -0.35], [-0.4, -0.35], [-0.4, -0.5], [0.3, -0.5], [0.3, -0.38], [1, -0.38], [1, -1]], '79cf4f'], [[[-0.1, -1], [-0.1, -0.82], [0.14, -0.82], [0.14, -0.66], [0.42, -0.66], [0.42, -0.5], [0.62, -0.5], [0.62, -0.68], [0.4, -0.84], [0.4, -1]], 'f3d08a'],
];
/** SupaBoy: the dog bone grown round a screen, the slot for a cartridge along its top, two ports in the foot. */
function supaboy({ clear, core, shell, deep, rim, face, dish, channel, keys, dpad, pills, accent, top }) {
  const F = 0.17, z = F, [L, R, Y] = [-0.94, 0.94, 0.62], half = [[0, 0.12], [0.5, 0.1], [0.7, 0.03], [0.96, 0.0], [1.22, 0.1], [1.4, 0.36], [1.43, 0.66], [1.34, 0.95], [1.12, 1.12], [0.84, 1.16], [0.5, 1.12], [0, 1.12]];
  return { parts: [
    ...(clear ? [...skins(half, F, shell, deep, core, [0, 0.6])] : [cut(even(half), F * 2, shell, [0, 0, 0], { o: 1, e: 0.1, f: 'satin' })]), cut(even(scaled(half, 1.003, [0, 0.6], 1.005)), 0.016, rim, [0, 0, -0.01], { o: 1, e: 0.004, f: 'satin' }),
    cut(oblong(1.14, 0.75, 0.07), 0.05, face, [0, Y + 0.06, z - 0.01], { e: 0.014, f: 'gloss' }), ...MEADOW.map(([pts, k], i) => cut(pts.map(([a, b]) => [a * 0.475, b * 0.31]), 0.005, k, [0, Y + 0.05, z + 0.019 + i * 0.004], { e: 0.001, f: 'glow' })), box([0.04, 0.014, 0.012, 0.004], '7dea6e', [0.47, 0.338, z + 0.017], { f: 'glow' }),
    disc(L, Y, z - 0.002, 0.27, 0.03, dish, { f: 'satin' }), ...cross(L, Y, z + 0.03, 0.34, 0.11, 0.055, dpad), disc(L, Y, z + 0.058, 0.035, 0.006, rim), ring([0.272, 0.01], accent, [L, Y, z + 0.008], { f: 'metal' }),
    disc(R, Y, z - 0.002, 0.31, 0.03, dish, { f: 'satin' }), ring([0.312, 0.01], accent, [R, Y, z + 0.008], { f: 'metal' }), ...[-1, 1].map((s) => cut(oblong(0.42, 0.15, 0.074), 0.016, channel, [R + s * 0.075, Y - s * 0.075, z + 0.016], { r: [0, 0, 45], e: 0.004 })), ...four(R, Y, z + 0.035, 0.066, 0.15, keys, 0.05), ...[-0.13, 0.13].map((x) => cut(oblong(0.15, 0.05, 0.024), 0.04, pills, [x, 0.215, z - 0.006], { r: [0, 0, 28], e: 0.01 })),
    ...many(3, (i) => [-1, 1].map((s) => box([0.14, 0.014, 0.014, 0.005], rim, [s * 0.95, 0.225 - i * 0.034, z - 0.002]))), tube([[0.62, 1.15, 0], [0.86, 1.165, 0], [1.1, 1.13, 0], [1.29, 1.0, 0]], [0.05, 0.04], top, { m: 1, f: 'gloss' }),
    // The slot for a cartridge, standing behind the top edge, empty.
    cut(rounded([[-0.72, 0.7, 0.06], [0.72, 0.7, 0.06], [0.68, 1.27, 0.05], [-0.68, 1.27, 0.05]]), 0.05, top, [0, 0, -0.04], { e: 0.015, f: 'satin' }), cut(rounded([[-0.72, 0.5, 0.06], [0.72, 0.5, 0.06], [0.68, 1.27, 0.05], [-0.68, 1.27, 0.05]]), 0.05, top, [0, 0, -0.27], { e: 0.015, f: 'satin' }), ...[-1, 1].map((s) => box([0.07, 0.56, 0.24, 0.02], top, [s * 0.66, 0.98, -0.155], { f: 'satin' })), box([1.28, 0.5, 0.2, 0.01], '0e0f11', [0, 0.95, -0.155], { f: 'matte' }), box([1.0, 0.03, 0.03, 0.008], 'd9b257', [0, 1.2, -0.155], { f: 'metal' }),
    box([1.4, 0.5, 0.14, 0.04], top, [0, 0.4, -0.2], { f: 'satin' }), ...range(5, (i) => box([0.7, 0.018, 0.014, 0.006], rim, [0, 0.62 + i * 0.07, -0.298])), box([0.5, 0.02, 0.016, 0.006], rim, [0, 0.52, -0.272]),
    ...[-0.34, 0.34].flatMap((x) => [cut(oblong(0.4, 0.13, 0.06), 0.03, '17181b', [x, 0.112, 0.02], { r: [90, 0, 0], e: 0.008 }), ...range(7, (i) => cyl([0.014, 0.014, 0.02, 0.004], 'd9b257', [x - 0.13 + i * 0.043, 0.1, 0.02], { f: 'metal' }))]), ...[[1.05, 0.9], [1.05, 0.28]].map(([x, y]) => disc(x, y, -F - 0.002, 0.026, 0.014, '9ba0a8', { m: 1, f: 'metal' })),
  ], view: [-0.36, 0.2] };
}

const g = (id) => `g-estarland-${id}`;
export default {
  [g(60759)]: bubbleCase(), [g(61783)]: eliteShell(), [g(84120)]: evaCase(), [g(78561)]: retro85(), [g(82336)]: joyTrack(),
  // The very same product as at Micro Center.
  [g(81004)]: microcenter['g-microcenter-697667'],
  [g(55952)]: scout({ c: 'd3d3da', seam: '7d7c8c', field: 'a5a4b4', well: 'c4c4cd', channel: 'c4c4cd', dpad: '474a54', hollow: ['b3a4dc', 'b3a4dc'], keys: ['6a4fb8', '6a4fb8'], pills: '5d5c6b', lip: 'a5a4b4', cord: '6d717c' }),
  [g(64962)]: scout({ c: '5fd8d0', seam: '2f9d98', field: 'ff8a7a', well: '4bc4bd', channel: 'ffb3a6', dpad: 'ffd95c', hollow: ['ffe07a', 'ffe07a'], keys: ['ff5f8f', 'ff5f8f'], pills: 'ff8a7a', lip: 'ff8a7a', cord: '4bc4bd' }),
  [g(82408)]: powerCradle(), [g(81006)]: powerSpire(), [g(68551)]: twinStation(), [g(81013)]: gigaBlast(), [g(81010)]: powerArc(), [g(46661)]: tandem(), [g(63290)]: nykoBase(), [g(84179)]: chargeKit(),
  [g(44504)]: proto64({ shell: '8fd8ff', deep: '3f9fd8', core: '2f84bd', edge: '7cc4ea', pale: 'a9dcf5' }), [g(44508)]: proto64({ shell: 'b4b9c6', deep: '4d515e', core: '3b3e49', edge: '6d7280', pale: '868b99' }), [g(44509)]: proto64({ shell: '6dff7a', deep: '22a83a', core: '178a2c', edge: '45cc58', pale: '7ae386' }),
  [g(62622)]: captain({ shell: '3a3c44', deep: '26282e', edge: '5b5f6a', pale: '4d505a', dpad: '868b99' }), [g(62624)]: captain({ clear: 1, shell: 'b8ff5a', deep: '6fb81f', core: '5a9c14', edge: '8fd63a', pale: 'a9e658' }), [g(62625)]: captain({ clear: 1, shell: 'b98aff', deep: '6a3fc0', core: '5530a3', edge: '8a60dc', pale: 'a27fe8' }),
  [g(84237)]: brawler({ shell: 'b07cf5', deep: '5a30a8', core: '45228a', plate: '7646cc', edge: '4b2890' }), [g(84238)]: brawler({ shell: 'a5aab8', deep: '34363d', core: '26282e', plate: '474a54', edge: '26282e' }), [g(84240)]: brawler({ shell: 'ff8a94', deep: 'b01f34', core: '8f1628', plate: 'dc3a50', edge: '8f1a2b' }),
  [g(83125)]: played(hyper({ c: 'eceef2', rim: 'c3c6ce', guard: '34363d', pick: 'c3c6ce', neck: '3d4049', wii: 1 })), [g(84176)]: played(hyper({ c: '34363d', rim: '5b5f6a', guard: 'e3e6ec', neck: '3d4049', wii: 1 })), [g(83123)]: played(hyper({ c: '2f3138', rim: '6d717c', guard: '7b7f8b', neck: '3d4049' })), [g(84226)]: telecaster(),
  [g(64960)]: retron1(), [g(57009)]: megaRetron(),
  [g(84183)]: supaboy({ clear: 1, shell: 'ff5a5f', deep: 'a3141f', core: '7d0d17', rim: '26282e', face: '5b5f6a', dish: '26282e', channel: '3d4049', keys: 'd6303a', dpad: '4d505a', pills: '26282e', accent: 'e0b95a', top: '34363d' }),
  [g(84227)]: supaboy({ shell: 'c3c5cc', rim: '7b7f8b', face: '34363d', dish: 'aaadb8', channel: '8f929d', keys: ['6f9fe0', 'e8757a', 'f0d07a', '7cc49a'], dpad: '4d505a', pills: '5b5f6a', accent: '9a9daa', top: 'a5a8b3' }),
};

export { captain, cross, disc, even, four, lead, oblong, plug, pose, range, retro85, round, scaled, scout, skins };
