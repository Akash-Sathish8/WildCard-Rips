/** PowerA: controllers, clips, docks, hubs, cases and headsets. By eye from the maker's product photos; no picture is used. */
import { CatmullRomCurve3, Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cap, cut, cyl, FACE, hull, ring, rounded, star, tube, turn } from '../kit.mjs';

const { abs, cos, sin, PI, min, sign } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const many = (n, f) => range(n, f).flat();
const r4 = (v) => +v.toFixed(4);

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
const side = (pts, w, c, at = [0, 0, 0], { h, ...o } = {}) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], ...(h ? { h: h.map((l) => l.map(([z, y]) => [-z, y])) } : {}), ...o });
/** An outline drawn from above ([x, z]), `t` high. */
const plan = (pts, t, c, at = [0, 0, 0], { h, ...o } = {}) => cut(pts.map(([x, z]) => [x, -z]), t, c, at, { r: [-90, 0, 0], ...(h ? { h: h.map((l) => l.map(([x, z]) => [x, -z])) } : {}), ...o });
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
const round = (r, n = 20, [x, y] = [0, 0]) => range(n, (i) => [x + r * cos((i / n) * 2 * PI), y + r * sin((i / n) * 2 * PI)]);
/** A soft oval: half sizes, how square. */
const oval = (a, b, n = 2, k = 44) => range(k, (i) => { const t = (i * 2 * PI) / k, q = (v) => sign(v) * abs(v) ** (2 / n); return [r4(a * q(cos(t))), r4(b * q(sin(t)))]; });
/** A band bent along a line drawn from the side: its outline, `a` thick at the start and `b` at the end. */
const bent = (line, a, b = a, n = 36) => {
  const curve = new CatmullRomCurve3(line.map(([z, y]) => new Vector3(z, y, 0)), false, 'centripetal');
  const at = range(n + 1, (i) => { const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n), k = (a + ((b - a) * i) / n) / 2; return [[p.x - t.y * k, p.y + t.x * k], [p.x + t.y * k, p.y - t.x * k]]; });
  return [...at.map((q) => q[0]), ...at.map((q) => q[1]).reverse()];
};
const X = [0, 0, 90], OUT = [0, 0, -90];
/** The same scatter every time. */
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const usbA = (x, y, z, r, c = '34363d', tip = 'c9ccd4') => pose([box([0.13, 0.22, 0.08, 0.022], c, [0, 0, 0]), box([0.105, 0.13, 0.042, 0.006], tip, [0, 0.165, 0], { f: 'metal' }), box([0.022, 0.022, 0.046, 0.003], '3a3c42', [0.024, 0.18, 0], { m: 1 })], r, [x, y, z]);
const usbC = (x, y, z) => [box([0.12, 0.05, 0.02, 0.022], '08090b', [x, y, z]), box([0.075, 0.012, 0.024, 0.004], 'aeb3be', [x, y, z])];

/* ---------- Controllers. Standing, face to +z; outlines measured on the maker's front view. 1 = 100 mm. ---------- */
const front = (cx, foot, k) => (x, y) => [r4((x - cx) * k), r4((foot - y) * k)];
const even = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
const disc = (x, y, z, r, h, c, o) => cyl([r, r * 1.03, h, min(0.012, h / 3)], c, [x, y, z], { r: FACE, f: 'gloss', ...o });
const four = ([x, y], z, r, gap, c, h = 0.05, o) => [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b]) => disc(x + a * gap, y + b * gap, z, r, h, c, o));
const plus = (size, w) => { const [a, b] = [size / 2, w / 2]; return rounded([[-b, -a, 0.012], [b, -a, 0.012], [b, -b], [a, -b, 0.012], [a, b, 0.012], [b, b], [b, a, 0.012], [-b, a, 0.012], [-b, b], [-a, b, 0.012], [-a, -b, 0.012], [-b, -b]]); };
const cross = ([x, y], z, size, w, c, { well, rim, glow } = {}) => [
  ...(glow ? [cut(plus(size + 0.06, w + 0.06), 0.02, glow, [x, y, z + 0.004], { e: 0.006, f: 'glow' })] : []), cut(plus(size + 0.022, w + 0.022), 0.026, well, [x, y, z + 0.005], { e: 0.006, f: 'matte' }), cut(plus(size, w), 0.06, c, [x, y, z + 0.034], { e: 0.014, f: 'satin' }), disc(x, y, z + 0.064, w * 0.24, 0.006, rim, { f: 'satin' }),
];
const stick = ([x, y], z, { r, collar, well, post, c, top, j, tall = 0.1, glow }) => [
  cyl([r * 1.3, r * 1.36, 0.03, 0.01], collar, [x, y, z + 0.004], { r: FACE, f: 'satin' }), ...(glow ? [ring([r * 1.26, 0.017], glow, [x, y, z + 0.018], { f: 'glow' })] : []),
  cyl([r * 1.1, r * 1.1, 0.012, 0.003], well, [x, y, z + 0.02], { r: FACE, f: 'matte' }),
  ...joined([cyl([r * 0.52, r * 0.64, tall, 0.01], post, [x, y, z + tall / 2], { r: FACE }), turn([[0, 0], [r * 0.9, 0, 0.014], [r, 0.04, 0.014], [r * 0.82, 0.05, 0.01], [r * 0.7, 0.036], [0, 0.03]], c, [x, y, z + tall], { r: FACE, f: 'rubber' }), cyl([r * 0.7, r * 0.7, 0.012, 0.004], top, [x, y, z + tall + 0.034], { r: FACE, f: 'rubber' })], j),
];
const leans = (...at) => at.map(([[x, y], z], i) => ({ label: i ? 'Tilt the right stick' : 'Tilt the left stick', at: [x, y, z], axis: [1, -0.5, 0], by: 16, press: 1 }));
/** Two shells that meet at z = 0: the front one with soft edges, the back one with full handles; screws in their wells. */
const shells = (o, { F, c, back, grip, screws, well }) => [
  cut(o, F * 1.5, c, [0, 0, F * 0.25], { o: 1, e: F * 0.5, f: 'satin' }), cut(o.map(([x, y]) => [x * 0.996, y * 0.997 + 0.003]), F * 1.5, back, [0, 0, -F * 0.36], { o: 1, e: F * 0.6, f: 'satin' }),
  blob(grip.p, back, grip.at, { r: grip.r, m: 1, f: 'satin' }), ...screws.flatMap(([x, y, z]) => [cyl([0.026, 0.026, 0.02, 0.004], well, [x, y, z], { r: FACE, f: 'matte', ...(x ? { m: 1 } : {}) }), ring([0.027, 0.005], grip.edge, [x, y, z - 0.008], { f: 'satin', ...(x ? { m: 1 } : {}) })]),
];
/** The bumper along each shoulder and the trigger behind it. */
const shoulders = (way, trig, c, hi) => [tube(way, [0.052, 0.04], hi, { m: 1, f: 'gloss' }), blob([0.15, 0.11, 0.12, 2.8], c, trig, { r: [24, 0, -16], m: 1, f: 'gloss' })];

/** PowerA's plain wired controller: one shape in every colour. */
function wired({ c, back, edge, cap: top, ring: rim, cross: dp, button, small, cable, post, deep, well, bumper = back, lip = edge }) {
  const P = front(240, 423, 0.00405), F = 0.17, z = F, o = (l) => l.map(([x, y]) => P(x, y));
  const half = o([[240, 158], [288, 157], [305, 156], [324, 145], [358, 146], [381, 163], [395, 196], [413, 270], [425, 345], [426, 385], [413, 412], [389, 422], [369, 411], [352, 385], [341, 358], [328, 336], [305, 327], [240, 326]]);
  const L = P(136, 212), R = P(293, 267);
  return {
    parts: [
      ...shells(even(half), { F, c, back, well: '0d0e10', grip: { p: [0.135, 0.44, 0.17, 2.3, 1.12, 1.2], at: [0.57, 0.47, -0.16], r: [0, 0, 11], edge }, screws: [[0.62, 0.16, -0.303], [0, 0.47, -0.194]] }),
      ...stick(L, z, { r: 0.102, collar: rim, well, post, c: rim, top, j: 0 }), ...stick(R, z, { r: 0.102, collar: rim, well, post, c: rim, top, j: 1 }), ...cross(P(196, 272), z, 0.24, 0.086, dp, { well: deep, rim: top }),
      ...four(P(349, 217), z + 0.018, 0.052, 0.111, button, 0.05), ...[[197, 185], [284, 185], [261, 217]].map(([x, y]) => disc(...P(x, y), z + 0.01, 0.034, 0.026, small)), box([0.062, 0.062, 0.026, 0.01], small, [...P(220, 217), z + 0.01], { f: 'gloss' }),
      ...shoulders([[0.27, 1.105, -0.03], [0.4, 1.12, -0.05], [0.5, 1.09, -0.07], [0.59, 0.99, -0.08]], [0.45, 0.99, -0.2], bumper, lip),
      // The lead leaves the top, loops over to the left and hangs behind to its plug.
      box([0.075, 0.09, 0.075, 0.018], cable, [0, 1.11, -0.02]), cyl([0.022, 0.03, 0.08, 0.008], cable, [0, 1.18, -0.02], { f: 'rubber' }),
      tube([[0, 1.2, -0.02], [0.0, 1.36, -0.03], [-0.09, 1.47, -0.06], [-0.22, 1.42, -0.12], [-0.31, 1.22, -0.24], [-0.34, 0.9, -0.36], [-0.3, 0.5, -0.4], [-0.1, 0.24, -0.36], [0.06, 0.18, -0.3]], [0.023, 0.023], cable, { f: 'rubber' }), ...usbA(0.16, 0.185, -0.28, [0, -20, -86], cable),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}

/** Spectra Enhanced: a flat black face with a thread of light round its edge, and lit rings round every control. */
function spectra({ glow = [], lead: led = true } = {}) {
  const P = front(240, 881, 0.00355), F = 0.165, z = F, o = (l) => l.map(([x, y]) => P(x, y)), G = 'b45cff', K = '2f3437', [gl = G, gr = G, gd = G, gb = G, gs = G] = glow;
  const half = o([[240, 571], [300, 573], [346, 581], [379, 597], [401, 616], [420, 655], [441, 722], [453, 782], [455, 822], [448, 855], [432, 874], [412, 879], [395, 868], [378, 835], [364, 803], [352, 780], [338, 770], [305, 767], [240, 767]]);
  const face = even(half), L = P(122, 638), R = P(299, 699);
  return {
    parts: [
      ...shells(face, { F, c: K, back: '34383d', well: '0d0e10', grip: { p: [0.135, 0.43, 0.17, 2.3, 1.12, 1.2], at: [0.58, 0.45, -0.155], r: [0, 0, 11], edge: '5b606a' }, screws: [[0.63, 0.15, -0.296], [0, 0.48, -0.188]] }),
      cut(face.map(([x, y]) => [x * 1.006, 0.55 + (y - 0.55) * 1.008]), 0.022, gs, [0, 0, 0.012], { o: 1, e: 0.008, f: 'glow' }),
      ...stick(L, z, { r: 0.098, collar: '1b1d21', well: '17131f', post: '26282d', c: '3c3f46', top: '4a4d55', glow: gl, j: 0 }), ...stick(R, z, { r: 0.098, collar: '1b1d21', well: '17131f', post: '26282d', c: '3c3f46', top: '4a4d55', glow: gr, j: 1 }),
      ...cross(P(190, 703), z, 0.235, 0.08, '2c2f35', { well: '17181b', rim: '4a4d55', glow: gd }),
      ...four(P(362, 645), z + 0.02, 0.047, 0.105, '3d3547', 0.052), ...[[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b]) => { const [x, y] = P(362, 645); return ring([0.054, 0.0115], gb, [x + a * 0.105, y + b * 0.105, z + 0.008], { f: 'glow' }); }),
      ...[[193, 608], [288, 608], [263, 641]].map(([x, y]) => disc(...P(x, y), z + 0.01, 0.031, 0.024, '464a52')), box([0.056, 0.056, 0.024, 0.008], '464a52', [...P(218, 641), z + 0.01], { f: 'gloss' }), blob([0.011, 0.011, 0.008], 'ffffff', [...P(240, 642), z + 0.004], { f: 'glow' }),
      ...shoulders([[0.27, 1.1, -0.04], [0.42, 1.075, -0.06], [0.54, 1.0, -0.08], [0.61, 0.91, -0.09]], [0.45, 0.95, -0.2], '34383d', '4a4e56'),
      // A braided lead with a ribbed collar; without one, the charge socket.
      ...(led ? [
      box([0.085, 0.07, 0.085, 0.018], '3a3d44', [0, 1.13, -0.02]), ...range(3, (i) => cyl([0.031 - i * 0.002, 0.033 - i * 0.002, 0.018, 0.005], '4a4d55', [0, 1.175 + i * 0.024, -0.02], { f: 'rubber' })),
      tube([[0, 1.18, -0.02], [0, 1.36, -0.03], [0.1, 1.45, -0.07], [0.24, 1.36, -0.14], [0.33, 1.14, -0.26], [0.34, 0.82, -0.36], [0.28, 0.46, -0.4], [0.1, 0.24, -0.36], [-0.04, 0.18, -0.3]], [0.024, 0.024], '4a4d55', { f: 'cloth' }), ...usbA(-0.14, 0.185, -0.28, [0, 20, 86], '3a3d44'),
      ] : [box([0.12, 0.02, 0.05, 0.02], '08090b', [0, 1.1, -0.05])]),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}

/** The wireless pad: rounder shoulders, a soft mound under each stick, a socket on top in place of a lead. */
function wireless({ c, back, edge, cap: top, ring: rim, cross: dp, button, post, deep }) {
  const P = front(240, 870, 0.00378), F = 0.168, z = F, o = (l) => l.map(([x, y]) => P(x, y));
  const half = o([[240, 579], [300, 580], [345, 587], [380, 603], [404, 625], [420, 665], [432, 715], [441, 775], [442, 820], [433, 852], [416, 866], [398, 868], [382, 859], [368, 835], [355, 805], [342, 781], [325, 771], [240, 770]]);
  const L = P(128, 640), R = P(294, 698), mound = ([x, y]) => turn([[0, 0], [0.176, 0, 0.004], [0.15, 0.022, 0.02], [0.122, 0.046, 0.014], [0.104, 0.05, 0.006], [0.1, 0.03], [0, 0.03]], c, [x, y, z - 0.008], { r: FACE, f: 'satin' });
  return {
    parts: [
      ...shells(even(half), { F, c, back, well: '0d0e10', grip: { p: [0.14, 0.46, 0.17, 2.3, 1.12, 1.2], at: [0.6, 0.47, -0.16], r: [0, 0, 10], edge }, screws: [[0.655, 0.15, -0.302], [0.27, 0.5, -0.192]] }), cut(oblong(0.6, 0.42, 0.04, [0, 0.8]), 0.014, edge, [0, 0, -0.189], { e: 0.004, h: [oblong(0.584, 0.404, 0.035, [0, 0.8])] }), box([0.2, 0.075, 0.03, 0.012], deep, [0, 1.0, -0.186], { f: 'matte' }), box([0.14, 0.03, 0.03, 0.008], edge, [0, 1.0, -0.192]), mound(L), mound(R),
      ...stick(L, z + 0.024, { r: 0.092, collar: deep, well: deep, post, c: rim, top, j: 0 }).slice(1), ...stick(R, z + 0.024, { r: 0.092, collar: deep, well: deep, post, c: rim, top, j: 1 }).slice(1), ...cross(P(193, 711), z, 0.236, 0.082, dp, { well: deep, rim: top }),
      ...four(P(356, 652), z + 0.018, 0.052, 0.109, button, 0.05), ...[[194, 620], [285, 620], [262, 651]].map(([x, y]) => disc(...P(x, y), z + 0.01, 0.034, 0.026, button)), box([0.066, 0.066, 0.026, 0.01], button, [...P(219, 651), z + 0.01], { f: 'gloss' }),
      ...shoulders([[0.28, 1.115, -0.04], [0.42, 1.09, -0.06], [0.54, 1.02, -0.08], [0.62, 0.93, -0.09]], [0.46, 0.96, -0.2], back, edge),
      // Along its foot: four charge lights and the pairing button; the socket on top.
      ...range(4, (i) => box([0.018, 0.012, 0.012, 0.004], i < 3 ? 'f2f4f8' : '5b606a', [-0.05 + i * 0.033, 0.373, 0.03], { f: i < 3 ? 'glow' : 'satin' })), box([0.24, 0.02, 0.06, 0.008], edge, [0, 0.376, -0.03]), box([0.12, 0.02, 0.05, 0.02], '08090b', [0, 1.098, -0.05]), box([0.17, 0.02, 0.09, 0.02], edge, [0, 1.093, -0.05]),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}

/* ---------- Joy-Con dock. 1 = 100 mm. ---------- */
/** A block of a foot, and a post with a deep channel at each flank: two rails in each, and the lead out of the back. */
function joyDock() {
  const c = '3a3b42', hi = '4a4b54', K = '15161a', rail = '24262b';
  return {
    parts: [
      box([1.0, 0.31, 0.62, 0.055], c, [0, 0.155, 0]), plan(oblong(0.9, 0.52, 0.05), 0.014, K, [0, 0.003, 0], { e: 0.003, f: 'rubber' }),
      // The post: a face before and behind, a narrower core between them.
      ...[1, -1].flatMap((s) => [box([0.32, 1.04, 0.09, 0.03], c, [0, 0.81, s * 0.245], { f: 'satin' })]),
      box([0.15, 1.0, 0.44, 0.01], K, [0, 0.8, 0], { f: 'matte' }), box([0.3, 0.05, 0.5, 0.02], c, [0, 1.3, 0]), box([0.31, 0.05, 0.5, 0.012], c, [0, 0.33, 0]),
      // Four rails, each with its contacts at the foot.
      ...[-0.105, 0.105].flatMap((z) => [box([0.05, 0.86, 0.1, 0.012], rail, [0.09, 0.79, z], { m: 1, f: 'gloss' }), box([0.02, 0.8, 0.045, 0.006], '6d717b', [0.112, 0.8, z], { m: 1, f: 'metal' }), box([0.012, 0.05, 0.03, 0.004], 'd9b45a', [0.123, 0.44, z], { m: 1, f: 'metal' })]), box([0.05, 0.94, 0.014, 0.004], hi, [0.12, 0.8, 0], { m: 1 }),
      // A light for each on the roof.
      ...[-0.13, 0.13].map((z) => box([0.1, 0.026, 0.13, 0.01], '565963', [0.065, 1.33, z], { m: 1, f: 'gloss' })), ...[-0.13, 0.13].map((z) => box([0.05, 0.014, 0.022, 0.005], z > 0 ? '6fe07a' : 'ff9d3b', [0.065, 1.343, z + 0.035], { m: 1, f: 'glow' })),
      tube([[-0.1, 0.14, -0.3], [-0.12, 0.15, -0.42], [-0.4, 0.2, -0.56], [-0.7, 0.16, -0.46], [-0.86, 0.06, -0.24]], [0.022, 0.022], '4a4b54', { f: 'rubber' }), ...usbA(-0.92, 0.052, -0.08, [90, 0, 14], c),
    ],
    view: [-0.62, 0.24],
  };
}

/* ---------- MOGA phone clips, shown empty. 1 = 50 mm. ---------- */
const CLIP = '383a41', HI = '4b4e57', LOW = '232529';
/** A ribbed knob on the right of a barrel, a cap on its left. Along x. */
const knuckle = (w, [y, z], r = 0.13) => [
  cyl([r, r, w, 0.015], CLIP, [0, y, z], { r: X }), cut(star(r * 1.18, r * 1.06, 24), 0.17, HI, [w / 2 + 0.07, y, z], { r: [0, 90, 0], e: 0.012, f: 'satin' }), cyl([r * 0.86, r * 0.86, 0.02, 0.006], CLIP, [w / 2 + 0.16, y, z], { r: X }), cyl([0.026, 0.026, 0.03, 0.005], '121316', [w / 2 + 0.16, y, z], { r: X }), cyl([r * 1.02, r * 1.02, 0.06, 0.015], HI, [-w / 2 - 0.02, y, z], { r: X }),
];
/** The phone's holder, its hinge at the foot of its back: a tray, two stepped prongs below and two on the sprung jaw above. */
function cradle({ w = 0.58, h = 1.3, reach = 0.34, lean, at, wide }) {
  const prong = (up) => {
    const s = up ? -1 : 1, y = up ? h : 0, l = reach;
    return side([[-0.02, y - s * 0.03], [l, y - s * 0.0], [l + 0.05, y + s * 0.09], [l, y + s * 0.15], [l - 0.05, y + s * 0.09], [l - 0.09, y + s * 0.1], [l - 0.12, y + s * 0.07], [l - 0.17, y + s * 0.09], [l - 0.21, y + s * 0.06], [0.06, y + s * 0.16], [-0.02, y + s * 0.16]].slice()[up ? 'reverse' : 'slice'](), 0.1, HI, [w / 2 - 0.05, 0, 0.05], { m: 1, e: 0.012, f: 'satin' });
  };
  const teeth = (up) => range(4, (i) => box([0.075, 0.03, 0.026, 0.006], LOW, [w / 2 - 0.05, (up ? h : 0) + (up ? -1 : 1) * 0.1, 0.13 + i * 0.05], { m: 1, f: 'rubber' }));
  const local = [
    box([w, h - 0.02, 0.1, 0.02], CLIP, [0, h / 2, 0]), box([w - 0.1, h - 0.14, 0.03, 0.01], '2c2e34', [0, h / 2, 0.052], { f: 'matte' }), box([w - 0.14, h - 0.18, 0.024, 0.008], '41444c', [0, h / 2, 0.06], { f: 'matte' }),
    box([w + 0.02, 0.09, 0.15, 0.02], CLIP, [0, 0.0, 0.02]), prong(false), ...teeth(false),
    // Behind: the slide's channel and the bracket that takes the hinge.
    box([w * 0.5, h * 0.7, 0.04, 0.012], HI, [0, h * 0.58, -0.055], { f: 'satin' }), box([w * 0.36, h * 0.64, 0.02, 0.006], LOW, [0, h * 0.58, -0.078], { f: 'matte' }), box([w * 0.72, 0.3, 0.12, 0.03], CLIP, [0, 0.12, -0.08]),
    ...joined([box([w + 0.02, 0.09, 0.15, 0.02], CLIP, [0, h, 0.02]), prong(true), ...teeth(true), box([w * 0.3, h * 0.5, 0.024, 0.006], CLIP, [0, h * 0.72, -0.083])], 0), ...(wide ? [box([w - 0.08, 0.06, 0.06, 0.012], CLIP, [0, h - 0.04, 0.11]), box([w - 0.08, 0.06, 0.06, 0.012], CLIP, [0, 0.04, 0.11])] : []),
  ];
  const up = new Vector3(0, 0.26, 0).applyQuaternion(quat([lean, 0, 0]));
  return { parts: pose(local, [lean, 0, 0], at), joints: [{ label: 'Stretch the clip', to: [0, up.y, up.z] }] };
}
/** The arm between the two knuckles, given as [y, z]. */
const arm = (a, b, w) => [side(bent([[a[1], a[0]], [(a[1] + b[1]) / 2, (a[0] + b[0]) / 2 + 0.01], [b[1], b[0]]], 0.17), w, CLIP, [0, 0, 0], { e: 0.02, f: 'satin' }), side(bent([[a[1], a[0]], [(a[1] + b[1]) / 2, (a[0] + b[0]) / 2 + 0.01], [b[1], b[0]]], 0.1), w + 0.02, LOW, [0, 0, 0], { e: 0.004 })];
/** The shelf at the head of the strap, its corners cut, with an ear at each side up to the knuckle. */
const shelf = (y, z, top, tz, W) => [
  plan([[-W / 2 - 0.04, z - 0.12], [W / 2 + 0.04, z - 0.12], [W / 2 + 0.04, z + 0.12], [W / 2 - 0.06, z + 0.24], [-W / 2 + 0.06, z + 0.24], [-W / 2 - 0.04, z + 0.12]], 0.09, HI, [0, y, 0], { e: 0.018, f: 'satin' }), side(rounded([[z - 0.08, y], [z + 0.14, y], [tz + 0.11, top + 0.02, 0.06], [tz + 0.04, top + 0.12, 0.08], [tz - 0.08, top + 0.1, 0.08], [tz - 0.11, top, 0.05]]), 0.08, CLIP, [0.19, 0, 0], { m: 1, e: 0.016 }),
];
/** Clip 2.0: an open band under the pad, turned up into a lip before and a windowed strap behind. */
function clip2() {
  const W = 0.62, A = [1.72, -0.5], B = [1.14, 0.06], line = [[0.66, 0.5], [0.67, 0.3], [0.58, 0.12], [0.4, 0.06], [0, 0.055], [-0.4, 0.075], [-0.6, 0.2], [-0.69, 0.5], [-0.69, 0.9], [-0.66, 1.28], [-0.56, 1.36]];
  const { parts, joints } = cradle({ lean: -20, at: [0, B[0] - 0.02, B[1] + 0.13] });
  return {
    parts: [
      ...parts,
      side(bent(line, 0.12, 0.12, 60), 0.12, CLIP, [W / 2 - 0.06, 0, 0], { m: 1, e: 0.025, f: 'satin' }), side(bent(line.slice(0, 6), 0.07), W - 0.1, CLIP, [0, 0, 0], { e: 0.012 }), side(bent([[-0.4, 0.075], [-0.58, 0.18], [-0.67, 0.42]], 0.07), W - 0.1, CLIP, [0, 0, 0], { e: 0.012 }),
      box([W - 0.2, 0.012, 0.42, 0.005], '5a5d66', [0, 0.096, 0.18], { f: 'matte' }), box([W - 0.2, 0.012, 0.36, 0.005], LOW, [0, 0.104, -0.24], { f: 'matte' }),
      // Two bars across the strap; its inner steps, that catch the pad.
      box([W - 0.1, 0.09, 0.07, 0.015], HI, [0, 0.82, -0.69]), box([W - 0.1, 0.12, 0.08, 0.015], CLIP, [0, 1.28, -0.65]), box([0.1, 0.08, 0.1, 0.015], HI, [W / 2 - 0.07, 0.56, -0.61], { m: 1 }), box([0.1, 0.08, 0.1, 0.015], HI, [W / 2 - 0.07, 1.05, -0.61], { m: 1 }),
      // The lip: a raised frame round a sunk plate, a rolled edge on top.
      box([W + 0.02, 0.24, 0.1, 0.025], CLIP, [0, 0.42, 0.68], { r: [-4, 0, 0] }), box([W - 0.08, 0.07, 0.14, 0.022], HI, [0, 0.555, 0.655]),
      ...shelf(1.4, -0.52, A[0], A[1], W), ...knuckle(0.44, A), ...arm(A, B, 0.26), ...knuckle(0.44, B),
    ],
    joints, view: [-0.55, 0.22],
  };
}
/** Play and Charge: the same holder over a deep block of a battery, a charging port and light on its front. */
function clipCharge() {
  const W = 0.64, A = [2.28, -0.46], B = [2.42, -0.02];
  const { parts, joints } = cradle({ lean: -18, at: [0, B[0] + 0.02, B[1] + 0.14] });
  const body = rounded([[0.6, 0.98, 0.03], [0.68, 0.86, 0.05], [0.58, 0.02, 0.08], [0.4, 0, 0.04], [-0.44, 0.0, 0.12], [-0.64, 0.3, 0.1], [-0.72, 0.9, 0.05], [-0.62, 0.9, 0.03], [-0.52, 0.66, 0.08], [-0.36, 0.6, 0.05], [0.36, 0.56, 0.06], [0.5, 0.66, 0.08], [0.52, 0.98, 0.03]]);
  const panel = rounded([[0.46, 0.5, 0.06], [0.44, 0.1, 0.06], [-0.38, 0.1, 0.1], [-0.56, 0.36, 0.1], [-0.58, 0.58, 0.06]]);
  return {
    parts: [
      ...parts, side(body, W, CLIP, [0, 0, 0], { e: 0.04, f: 'satin' }), side(panel, 0.012, HI, [W / 2, 0, 0], { m: 1, e: 0.004, f: 'satin' }), side(panel.map(([z, y]) => [-0.06 + (z + 0.06) * 0.965, 0.32 + (y - 0.32) * 0.93]), 0.014, CLIP, [W / 2 + 0.002, 0, 0], { m: 1, e: 0.004, f: 'satin' }),
      box([W - 0.16, 0.014, 0.66, 0.006], LOW, [0, 0.585, 0], { r: [-2, 0, 0], f: 'matte' }), ...[-0.1, 0.1].map((x) => cyl([0.04, 0.04, 0.016, 0.005], 'd9b45a', [x, 0.6, -0.12], { f: 'metal' })),
      // On the front: the plate of the lip, the light and the port.
      box([W + 0.01, 0.07, 0.16, 0.022], HI, [0, 0.975, 0.6]), cyl([0.022, 0.022, 0.016, 0.004], '7dea6e', [0, 0.5, 0.642], { r: FACE, f: 'glow' }), box([0.2, 0.09, 0.02, 0.03], '7b7f88', [0, 0.38, 0.628], { r: [7, 0, 0] }), box([0.12, 0.04, 0.022, 0.018], '0b0c0e', [0, 0.38, 0.633], { r: [7, 0, 0] }),
      // The strap behind: two rails, two windows.
      side(bent([[-0.67, 0.84], [-0.72, 1.2], [-0.71, 1.62], [-0.64, 1.86]], 0.12), 0.12, CLIP, [W / 2 - 0.06, 0, 0], { m: 1, e: 0.025, f: 'satin' }), box([W - 0.1, 0.3, 0.07, 0.015], CLIP, [0, 1.24, -0.71]), box([W - 0.14, 0.03, 0.03, 0.01], HI, [0, 1.3, -0.665]), box([W - 0.1, 0.1, 0.08, 0.015], CLIP, [0, 1.84, -0.65]), box([W - 0.1, 0.1, 0.09, 0.015], CLIP, [0, 0.88, -0.66]), box([0.1, 0.08, 0.1, 0.015], HI, [W / 2 - 0.07, 1.46, -0.63], { m: 1 }),
      ...shelf(1.92, -0.5, A[0], A[1], W), ...knuckle(0.44, A), ...arm(A, B, 0.26), ...knuckle(0.44, B),
    ],
    joints, view: [-0.55, 0.2],
  };
}
/** For the two PlayStation pads: a cage that goes round the pad, its collar round the touchpad; the second pad's cage beside it. */
function clipPs() {
  // The collar lies tilted, higher behind.
  const collar = (w, d, y, tilt, z) => pose([cut(oblong(w, d, 0.1), 0.09, CLIP, [0, 0, 0], { r: [-90, 0, 0], e: 0.02, f: 'satin', h: [oblong(w - 0.16, d - 0.16, 0.06)] }), cut(oblong(w - 0.12, d - 0.12, 0.08), 0.03, HI, [0, 0.052, 0], { r: [-90, 0, 0], e: 0.008, f: 'satin', h: [oblong(w - 0.17, d - 0.17, 0.06)] })], [tilt, 0, 0], [0, y, z]);
  const tray = (w, d, k) => [plan(rounded([[-w * 0.38, d / 2, 0.08], [w * 0.38, d / 2, 0.08], [w / 2, -d / 2, 0.12], [-w / 2, -d / 2, 0.12]]), 0.2, CLIP, [0, 0.1, 0], { e: 0.05, f: 'satin' }), plan(rounded([[-w * 0.3, d / 2 - 0.12, 0.05], [w * 0.3, d / 2 - 0.12, 0.05], [w * 0.41, -d / 2 + 0.1, 0.08], [-w * 0.41, -d / 2 + 0.1, 0.08]]), 0.014, k, [0, 0.204, 0], { e: 0.004, f: 'matte' })];
  const A = [1.62, -0.6], B = [1.86, -0.24];
  const { parts, joints } = cradle({ w: 0.64, lean: -14, at: [0, B[0] + 0.02, B[1] + 0.14], wide: 1 });
  const wing = rounded([[0.0, 0.98, 0.04], [-0.4, 1.12, 0.06], [-0.78, 1.0, 0.06], [-0.86, 0.72, 0.1], [-0.72, 0.36, 0.12], [-0.5, 0.18, 0.05], [-0.3, 0.2, 0.05], [-0.14, 0.5, 0.1]]);
  const main = [
    ...parts, ...tray(0.92, 1.1, LOW), ...collar(1.42, 0.66, 1.0, 10, -0.3),
    // The lip with its ribs, a window under it, the wishbone up to the collar.
    side(rounded([[0.54, 0.04, 0.05], [0.64, 0.2, 0.06], [0.66, 0.46, 0.03], [0.54, 0.46, 0.03], [0.5, 0.2, 0.05], [0.4, 0.16]]), 0.72, CLIP, [0, 0, 0], { e: 0.02, f: 'satin' }), box([0.8, 0.1, 0.26, 0.03], CLIP, [0, 0.49, 0.56]), ...range(3, (i) => box([0.7, 0.014, 0.024, 0.006], HI, [0, 0.543, 0.49 + i * 0.06])),
    tube([[0.3, 0.5, 0.5], [0.28, 0.68, 0.36], [0.36, 0.84, 0.2], [0.54, 0.95, 0.0]], [0.075, 0.07], CLIP, { m: 1, f: 'satin' }), tube([[0.12, 0.5, 0.52], [0.17, 0.72, 0.32], [0.18, 0.9, 0.06]], [0.05, 0.05], CLIP, { m: 1, f: 'satin' }),
    // A wing down each side behind, lined with felt.
    side(wing, 0.07, CLIP, [0.66, 0, 0], { m: 1, e: 0.02, f: 'satin', h: [oblong(0.2, 0.1, 0.045, [-0.6, 0.97])] }), side(rounded([[-0.14, 0.84, 0.05], [-0.72, 0.84, 0.05], [-0.72, 0.56, 0.1], [-0.52, 0.32, 0.08], [-0.34, 0.36, 0.08]]), 0.02, '5a5d66', [0.62, 0, 0], { m: 1, e: 0.006, f: 'cloth' }), side(rounded([[-0.14, 0.84, 0.05], [-0.72, 0.84, 0.05], [-0.72, 0.56, 0.1], [-0.52, 0.32, 0.08], [-0.34, 0.36, 0.08]]), 0.014, HI, [0.696, 0, 0], { m: 1, e: 0.004 }),
    box([1.3, 0.1, 0.09, 0.02], CLIP, [0, 0.24, -0.5]), cyl([0.05, 0.05, 1.4, 0.01], HI, [0, 0.2, -0.54], { r: X }), box([1.3, 0.09, 0.07, 0.02], CLIP, [0, 0.62, -0.76]),
    side(rounded([[-0.76, 0.56, 0.02], [-0.6, 0.56, 0.02], [-0.5, 1.62, 0.06], [-0.6, 1.74, 0.08], [-0.7, 1.62, 0.06]]), 0.08, CLIP, [0.19, 0, 0], { m: 1, e: 0.016 }),
    ...knuckle(0.44, A), ...arm(A, B, 0.26), ...knuckle(0.44, B),
  ];
  const ear = (x, hole) => [cut(rounded([[-0.11, 0.86], [0.11, 0.86], [0.11, 1.42, 0.11], [-0.11, 1.42, 0.11]]), 0.07, CLIP, [x, 0, -0.42], { r: [0, 90, 0], e: 0.016, f: 'satin', h: [round(hole, 16, [0, 1.3])] })];
  const spare = [
    ...tray(0.86, 0.86, LOW), ...collar(1.16, 0.56, 0.84, 8, -0.12),
    // Its back is one curved sheet with an opening each side; the lip has a round window.
    side(bent([[-0.38, 0.86], [-0.56, 0.7], [-0.6, 0.46], [-0.5, 0.24], [-0.36, 0.12]], 0.07), 1.06, CLIP, [0, 0, 0], { e: 0.02, f: 'satin' }), side(bent([[0.12, 0.8], [-0.2, 0.74], [-0.48, 0.5], [-0.42, 0.2]], 0.12, 0.09), 0.07, HI, [0.53, 0, 0], { m: 1, e: 0.018, f: 'satin' }),
    side(rounded([[0.42, 0.02, 0.05], [0.52, 0.2, 0.06], [0.54, 0.46, 0.03], [0.43, 0.46, 0.03], [0.39, 0.2, 0.05], [0.3, 0.16]]), 0.66, CLIP, [0, 0, 0], { e: 0.02, f: 'satin' }), box([0.72, 0.09, 0.2, 0.03], CLIP, [0, 0.49, 0.46]), ...range(2, (i) => box([0.62, 0.014, 0.024, 0.006], HI, [0, 0.538, 0.43 + i * 0.06])),
    side(bent([[0.42, 0.5], [0.32, 0.66], [0.14, 0.79]], 0.08), 0.17, CLIP, [0.29, 0, 0], { m: 1, e: 0.018, f: 'satin' }), box([0.12, 0.2, 0.06, 0.02], HI, [0.24, 0.3, -0.34], { m: 1 }), ...ear(-0.23, 0.07), ...ear(0.23, 0.035), box([0.6, 0.09, 0.09, 0.02], CLIP, [0, 0.88, -0.4]),
  ];
  return { parts: [...pose(main, [0, 0, 0], [-0.62, 0, 0]), ...pose(spare, [0, 14, 0], [0.92, 0, 0.12])], joints, view: [-0.5, 0.26] };
}

/* ---------- Cases. 1 = 100 mm. ---------- */
/**
 * A zip case standing on its edge, its hinge along the top: back half behind z = 0, lid before it.
 * `o(g)`: its outline, `g` bigger. The skin is a shallow dome on each half; a zip runs between them.
 */
function zipped({ o, d, skin, wall, band, lining, f = 'cloth', dome = 0.07, bandF = 'rubber' }) {
  const half = (s) => [
    cut(o(0), d, band, [0, 0, (s * d) / 2], { h: [o(-wall)], e: 0.01, f: bandF }), cut(o(-0.012), dome, skin, [0, 0, s * (d + dome * 0.28)], { e: dome * 0.48, f }), cut(o(-wall + 0.004), 0.02, lining, [0, 0, s * (d - 0.02)], { e: 0.004, f: 'soft' }),
    cut(o(0.01), 0.022, '1a1b1f', [0, 0, s * 0.013], { h: [o(-wall)], e: 0.005, f: 'matte' }), cut(o(0.012), 0.018, '4a4d55', [0, 0, s * (d * 0.62)], { h: [o(-wall * 0.5)], e: 0.006, f: 'satin' }),
  ];
  return { back: half(-1), lid: half(1) };
}
/** Slim case: heathered cloth on both faces, a strip of it folded over the top as the hinge, black zip, a long pull at the right. */
function slim({ c, light, dark, puller, metal }) {
  const [w, h, d] = [2.66, 1.26, 0.13], o = (g) => oblong(w + g * 2, h + g * 2, 0.27 + g, [0, h / 2]), next = dice(c === 'b9b7b3' ? 77 : 41);
  const { back, lid } = zipped({ o, d, skin: c, wall: 0.05, band: '2b2d32', lining: '24262b' });
  // The heather: short threads, lighter and darker, along the weave.
  const threads = (s) => range(150, (i) => { const x = (next() - 0.5) * (w - 0.4), y = h / 2 + (next() - 0.5) * (h - 0.12), l = 0.03 + next() * 0.11, a = 0.0035; return cut([[-l, -a], [l, -a], [l, a], [-l, a]], 0.004, i % 2 ? light : dark, [x, y, s * (d + 0.0555)], { e: 0.001, f: 'matte' }); });
  const inside = [
    // A flap of card pockets on the back half, and the strap that holds the console.
    ...pose([box([2.0, 0.62, 0.03, 0.012], '303238', [0, 0.31, 0], { f: 'cloth' }), ...range(5, (i) => box([0.3, 0.26, 0.02, 0.01], '43464e', [-0.76 + i * 0.38, 0.4, 0.02], { f: 'soft' }))], [0, 0, 0], [0, 0.32, -0.035]), box([0.16, 0.05, 0.02, 0.006], '5b5e67', [0.86, 0.24, -0.06], { m: 1, f: 'cloth' }),
  ];
  return {
    parts: [
      ...back, ...threads(-1), ...inside, ...joined([...lid, ...threads(1)], 0), side(rounded([[-d - 0.05, h - 0.05, 0.02], [d + 0.05, h - 0.05, 0.02], [d + 0.045, h + 0.022, 0.03], [-d - 0.045, h + 0.022, 0.03]]), 1.62, c, [0, 0, 0], { e: 0.012, f: 'cloth' }),
      // The slider and its pull.
      box([0.05, 0.1, 0.07, 0.014], metal, [w / 2 + 0.02, 0.98, 0], { f: 'metal' }), ring([0.035, 0.01], metal, [w / 2 + 0.05, 0.92, 0], { r: [0, 90, 0], f: 'metal' }), cap([0.032, 0.2], puller, [w / 2 + 0.05, 0.76, 0], { f: 'rubber' }),
    ],
    joints: [{ label: 'Open the case', at: [0, h, 0], axis: [-1, 0, 0], by: 72 }], view: [-0.4, 0.2],
  };
}

/* ---------- LucidSound headsets, worn facing +z; the wearer's left ear, with the microphone, is at +x. 1 = 100 mm. ---------- */
/** An outline drawn as [towards the face, up], with its depth along x; on both ears. */
const ear = (pts, d, c, [x, y, z = 0], { h, ...o } = {}) => {
  const f = (l) => l.map(([a, b]) => [-a, b]).reverse();
  return cut(f(pts), d, c, [x, y, z], { r: [0, 90, 0], m: 1, ...(h ? { h: h.map(f) } : {}), ...o });
};
/** Places on a band over the head, between two angles: how wide, how high, where its curve starts. */
const hoop = ({ rx, top, y0, n = 2.1 }, from, to, k = 29) => range(k, (i) => { const t = ((from + ((to - from) * i) / (k - 1)) * PI) / 180, q = (v) => sign(v) * abs(v) ** (2 / n); return [r4(rx * q(cos(t))), r4(y0 + (top - y0) * q(sin(t)))]; });
const strap = ({ rx, top, y0, n, th, d, from = 0, to = 180, foot, e = 0.02 }, c, o) => {
  const out = hoop({ rx, top, y0, n }, from, to), inn = hoop({ rx: rx - th, top: top - th, y0, n }, from, to).reverse();
  return cut(foot ? [[rx, foot], ...out, [-rx, foot], [-rx + th, foot], ...inn, [rx - th, foot]] : [...out, ...inn], d, c, [0, 0, 0], { e, ...o });
};
/** A palm leaf, its foot at the origin: long narrow blades off a stem. */
const frond = (l, w) => {
  const half = many(5, (i) => { const y = l * (0.08 + i * 0.17), a = w * sin(PI * (0.34 + i * 0.11)); return [[0.008, y], [a * 0.55, y + l * 0.07], [a, y + l * 0.23], [a * 0.5, y + l * 0.19], [0.01, y + l * 0.13]]; });
  return [[0.006, 0], ...half, [0, l], ...half.map(([x, y]) => [-x, y]).reverse(), [-0.006, 0]];
};
const coil = (a, b, r, turns, t, c) => tube(range(turns * 8 + 1, (i) => { const k = i / (turns * 8), q = k * turns * 2 * PI; return [r4(a[0] + (b[0] - a[0]) * k + r * cos(q) * 0.5), r4(a[1] + (b[1] - a[1]) * k + r * cos(q) * 0.5), r4(a[2] + (b[2] - a[2]) * k + r * sin(q))]; }), [t, t], c, { m: 1, f: 'rubber' });
const lead = (x, y, c, dark) => [
  cyl([0.034, 0.024, 0.13, 0.01], c, [x, y - 0.04, 0], { f: 'rubber' }),
  tube([[x, y - 0.08, 0], [x + 0.03, 0.03, -0.1], [x - 0.04, 0.022, -0.46], [0.25, 0.022, -0.62], [-0.15, 0.022, -0.56], [-0.42, 0.022, -0.4]], [0.019, 0.019], c, { f: 'rubber' }), cyl([0.034, 0.03, 0.17, 0.01], c, [-0.49, 0.036, -0.355], { r: [90, 0, 57], f: 'satin' }), cyl([0.017, 0.02, 0.13, 0.005], dark, [-0.61, 0.036, -0.277], { r: [90, 0, 57], f: 'metal' }),
];
/** LS10, first and second build: an oval cup that narrows in facets to a turned disc, hung from a tear-shaped fork. */
function ls10({ c, hi, pad, inner, under, wire, tag = wire, disc: face, knurl = hi, tip, leaves, band = c, seam = hi, fork = hi, slots = '23252a', wired: led = true, more = [] }) {
  const y = 0.52, x = 0.5, H = { rx: 0.75, top: 1.72, y0: 1.12 }, U = { rx: 0.695, top: 1.665, y0: 1.12 };
  const at = [0.63, 0.22, 0.27];
  // Leaves laid on the inside of the band, and on the cloth over each speaker.
  const laid = (t, l, w, col, spin, z) => { const [[px, py]] = hoop({ rx: 0.649, top: 1.619, y0: 1.12 }, t, t + 1, 2), q = (t * PI) / 180, n = Math.atan2(sin(q) / 0.5, cos(q) / 0.65) * deg; return pose(pose(pose([cut(frond(l, w), 0.01, col, [0, -l / 2, 0], { e: 0.002, f: 'matte' })], [0, 0, spin]), [90, 0, 0]), [0, 0, n - 90], [px, py, z]); };
  return {
    parts: [
      ear(oval(0.375, 0.44, 2.2), 0.22, pad, [x - 0.06, y], { h: [oval(0.2, 0.26, 2.2)], e: 0.085, f: 'cloth' }), ear(oval(0.25, 0.31, 2.2), 0.03, inner, [x + 0.0, y], { e: 0.006, f: 'cloth' }),
      hull([[0, 0.385, -0.45, 0.45, 2.3], [0.03, 0.4, -0.465, 0.465, 2.3], [0.1, 0.4, -0.465, 0.465, 2.3], [0.13, 0.385, -0.45, 0.45, 2.3], [0.235, 0.3, -0.35, 0.33, 2.15], [0.245, 0.27, -0.32, 0.3, 2.1]], c, { at: [x + 0.03, y, 0], r: [0, 90, 0], m: 1, f: 'satin' }),
      cyl([0.262, 0.27, 0.07, 0.012], knurl, [x + 0.29, y - 0.02, 0], { r: OUT, m: 1 }), cut(star(0.268, 0.262, 60), 0.045, knurl, [x + 0.292, y - 0.02, 0], { r: [0, 90, 0], m: 1, e: 0.004 }), cyl([0.236, 0.242, 0.03, 0.01], face, [x + 0.318, y - 0.02, 0], { r: OUT, m: 1, f: 'satin' }), ring([0.24, 0.007], hi, [x + 0.326, y - 0.02, 0], { r: [0, 90, 0], m: 1 }), 
      // The fork: wide at the band, down to a neck on the cup, with a sunk drop in it.
      ear(rounded([[-0.17, 1.16, 0.02], [-0.16, 1.02, 0.1], [-0.05, 0.86, 0.06], [-0.045, 0.74, 0.02], [0.045, 0.74, 0.02], [0.05, 0.86, 0.06], [0.16, 1.02, 0.1], [0.17, 1.16, 0.02]]), 0.075, c, [0.735, 0], { e: 0.022, f: 'satin' }), ear(rounded([[-0.115, 1.12, 0.03], [-0.1, 1.02, 0.05], [0, 0.88, 0.03], [0.1, 1.02, 0.05], [0.115, 1.12, 0.03]]), 0.014, fork, [0.773, 0], { e: 0.005, f: 'matte' }),
      strap({ ...H, th: 0.05, d: 0.37, foot: 1.08 }, band, { f: 'cloth' }), strap({ ...U, th: 0.045, d: 0.31, from: 2, to: 178, e: 0.016 }, under, { f: 'cloth' }), ...[1.1, 1.13].map((v) => box([0.012, 0.007, 0.34, 0.003], seam, [0.752, v, 0], { m: 1, f: 'matte' })), box([0.03, 0.07, 0.2, 0.012], tag, [0.648, 1.13, 0.0], { m: 1, f: 'satin' }),
      ...(leaves ? [...range(16, (i) => laid(14 + i * 10.1, 0.2, 0.075, leaves[i % 2], [-60, 35, 100, 160][i % 4], [0.07, -0.07, 0.0][i % 3])).flat(), ...[[-0.04, -0.22, -8, 0], [0.12, -0.16, 20, 1], [0.05, 0.0, -20, 0], [-0.13, 0.0, 14, 1]].map(([a, b, r, k]) => { const [q] = pose(pose([cut(frond(0.24, 0.1), 0.01, leaves[k], [0, 0, 0], { e: 0.002, f: 'matte' })], [0, 0, r]), [0, -90, 0], [x - 0.017 - (1 - k) * 0.006, y + b, a]); return { ...q, m: 1 }; })] : []),
      coil([0.655, 1.09, 0.03], [0.585, 0.95, 0.03], 0.036, 3, 0.012, wire),
      ...range(3, (i) => box([0.03, 0.014, 0.02, 0.004], slots, [x + 0.09, y + 0.448 - i * 0.012, 0.1 + i * 0.035], { r: [18, 0, 0], m: 1 })), ear(rounded([[0.0, 0, 0.02], [0.022, 0, 0.01], [0.03, 0.42, 0.01], [0.004, 0.42, 0.02]]), 0.05, hi, [x + 0.14, y - 0.21, 0.365], { e: 0.01 }),
      cyl([0.07, 0.07, 0.07, 0.015], c, at, { r: OUT }),
      ...joined([tube([at, [0.63, 0.16, 0.4], [0.56, 0.09, 0.62], [0.42, 0.06, 0.8], [0.3, 0.06, 0.87]], [0.038, 0.03], c, { f: 'satin' }), box([0.13, 0.066, 0.046, 0.016], c, [0.26, 0.06, 0.885], { r: [0, 24, 0] }), box([0.1, 0.044, 0.014, 0.006], tip, [0.252, 0.06, 0.864], { r: [0, 24, 0], f: 'cloth' })], 0),
      ...(led ? lead(0.6, 0.09, wire === c ? c : hi, 'd2d5dc') : [box([0.05, 0.02, 0.1, 0.02], '08090b', [x + 0.1, y - 0.45, -0.05], { m: 1 })]), ...more,
    ],
    joints: [{ label: 'Swing the microphone', at, axis: [1, 0, 0], by: -112 }], view: [-0.55, 0.14],
  };
}

/* ---------- Meta Quest. 1 = 100 mm. ---------- */
/** A stack of cross-sections by height: [y, half width, front, back, how square]. */
const rise = (rows, c, o) => hull(rows.map(([y, a, f, b, n = 5, x = 0]) => [y, a, -f, -b, n, x]), c, { r: [-90, 0, 0], ...o });
/** A belt lying in its loop, a bound felt pad at each hip and on it a white cup, slit down its outer side, its rim falling in two wings to the slit. The controllers are not in the box. */
function hipClip() {
  const K = '34363d', hi = '4a4d56', W = 'eef0f3', y = 0.8, A = 0.98, B = 0.74, H = 0.6;
  const band = (g) => oval(A + g, B + g, 2.3, 60);
  // The cup: `wide` at a height (0 foot, 1 rim), `slit` how far the opening reaches round to each side there.
  const wide = (v) => 0.6 + 0.4 * sin(min(1, v * 1.15 + 0.08) * PI / 2), slit = (v) => (v < 0.5 ? 9 : 9 + 62 * ((v - 0.5) / 0.5) ** 1.7) / deg;
  const at = (q, v, g = 0) => [r4((0.2 * wide(v) + g) * cos(q)), r4((0.25 * wide(v) + g) * sin(q))];
  const level = range(23, (i) => (i / 22) ** 1.15);
  const wall = level.slice(1).map((v, i) => {
    const u = level[i], q = slit((u + v) / 2), turnBy = (k) => q + ((2 * PI - 2 * q) * k) / 28, l = [...range(29, (k) => at(turnBy(k), (u + v) / 2)), ...range(29, (k) => at(turnBy(28 - k), (u + v) / 2, -0.032))];
    return plan(l.reverse(), (v - u) * H, W, [0, ((u + v) / 2) * H, 0], { e: 0, f: 'satin' });
  });
  const lip = [1, -1].map((s) => tube([[0, 9], [0.12, 9], [0.3, 9], [0.48, 9], [0.6, 12], [0.7, 20], [0.8, 33], [0.9, 50], [0.97, 66], [1, 84], [1, 110], [1, 135], [1, 160], [1, 180]].map(([v, a]) => { const [x, z] = at((s * a) / deg, v, -0.016); return [x, v * H, z]; }), [0.022, 0.022], W, { f: 'satin' }));
  const cup = [
    ...wall, ...lip, plan(oval(0.12, 0.15), 0.03, W, [0, 0.012, 0], { e: 0.01, f: 'satin' }),
    // The groove down its inner wall, the eye for the wrist strap, the block that holds it to the pad.
    box([0.012, 0.42, 0.07, 0.006], 'c4c8ce', [-0.158, 0.36, 0], { f: 'satin' }), cut(oblong(0.09, 0.15, 0.035), 0.05, W, [-0.02, 0.5, -0.28], { r: [0, 90, 0], e: 0.012, f: 'satin', h: [oblong(0.045, 0.095, 0.02)] }),
    box([0.15, 0.2, 0.2, 0.025], W, [-0.25, 0.4, 0], { f: 'satin' }), box([0.03, 0.26, 0.26, 0.02], 'c4c8ce', [-0.3, 0.4, 0], { f: 'satin' }),
  ];
  const pad = (g) => rounded([[-0.29 - g, 0.4 - g, 0.15], [0.29 + g, 0.4 - g, 0.15], [0.25 + g, 1.2 + g, 0.15], [-0.25 - g, 1.2 + g, 0.15]]);
  const hip = [
    side(pad(0), 0.06, '3d4047', [A + 0.055, 0, 0], { e: 0.02, f: 'cloth' }), side(pad(0.012), 0.082, hi, [A + 0.055, 0, 0], { e: 0.034, f: 'cloth', h: [pad(-0.05)] }), side(pad(-0.062), 0.066, '6d717b', [A + 0.055, 0, 0], { e: 0.002, f: 'matte', h: [pad(-0.069)] }),
    // The plastic bridge over the belt, two screws in it.
    box([0.045, 0.56, 0.17, 0.018], '5b5f69', [A - 0.05, y, 0], { f: 'satin' }), ...[0.7, 0.9].map((v) => cyl([0.024, 0.024, 0.012, 0.004], '15161a', [A - 0.074, v, 0], { r: X })), ...pose(cup, [0, 0, -4], [A + 0.4, 0.38, 0]),
  ];
  return {
    parts: [
      plan(band(0.018), 0.38, K, [0, y, 0], { e: 0.008, f: 'cloth', h: [band(-0.018)] }), ...[-0.17, 0.17].map((v) => plan(band(0.022), 0.014, hi, [0, y + v, 0], { e: 0.004, f: 'cloth', h: [band(-0.022)] })), ...hip, ...hip.map(twin),
      // The buckle: a smooth plate with a bevelled edge, its catch beside it with two slots; then the slider and the doubled strap.
      box([0.44, 0.45, 0.1, 0.035], '43464e', [0.02, y, B + 0.03], { f: 'satin' }), box([0.36, 0.37, 0.02, 0.009], hi, [0.02, y, B + 0.077], { f: 'satin' }), box([0.17, 0.4, 0.08, 0.02], '565962', [0.33, y, B + 0.018], { r: [0, 3, 0], f: 'satin' }), ...[-0.09, 0.09].map((v) => box([0.09, 0.06, 0.02, 0.008], '15161a', [0.335, y + v, B + 0.053], { r: [0, 3, 0], f: 'matte' })),
      box([0.08, 0.46, 0.08, 0.02], '565962', [-0.52, y, B - 0.04], { r: [0, -12, 0], f: 'satin' }), box([0.32, 0.36, 0.022, 0.008], '43464e', [-0.34, y, B + 0.006], { r: [0, -5, 0], f: 'cloth' }), box([0.08, 0.46, 0.08, 0.02], '565962', [-0.42, y, 0.018 - B], { r: [0, 9, 0], f: 'satin' }),
    ],
    view: [-0.5, 0.3],
  };
}
/** The bag's tray lying flat, its headset end to the left, its middle at 0 and its long front edge at z 0. */
function tray() {
  const K = '34373d', deep = '17181b', mid = '3b3e45', hi = '565a63', L = 1.72, D = 1.12, H = 0.27, o = (g) => oblong(L - g, D - g, 0.24 - g / 2, [0, -D / 2]), z = -D / 2, at = (l, x, y) => l.map(([a, b]) => [a + x, b + y]);
  const cups = [-0.76, -0.36].map((v) => at(oval(0.19, 0.15, 2.2, 28), 0.3, v)), bed = rounded([[-0.77, -0.99, 0.18], [-0.1, -0.99, 0.12], [-0.02, -0.72, 0.1], [-0.02, -0.4, 0.1], [-0.1, -0.13, 0.12], [-0.77, -0.13, 0.18]]);
  const floor = [bed, ...cups, rounded([[0.02, -0.64, 0.03], [0.2, -0.64, 0.03], [0.2, -0.48, 0.03], [0.02, -0.48, 0.03]]).map(([a, b]) => [a + 0.02, b])];
  return [
    plan(o(0), H, K, [0, H / 2, 0], { e: 0.05, f: 'cloth', h: [o(0.12)] }), plan(o(0.04), 0.05, K, [0, 0.03, 0], { e: 0.02, f: 'cloth' }), plan(o(0.1), 0.02, deep, [0, 0.062, 0], { e: 0.004, f: 'soft' }), plan(o(-0.02), 0.055, hi, [0, H - 0.005, 0], { e: 0.024, f: 'cloth', h: [o(0.1)] }),
    // The moulded floor, its hollows cut through to the dark below.
    plan(o(0.11), 0.11, mid, [0, 0.12, 0], { e: 0.03, f: 'soft', h: floor }), hull([[-0.82, 0.05, 0.06, 0.1, 2.4, -0.4], [-0.74, 0.2, 0.05, 0.15, 2.6, -0.4], [-0.56, 0.23, 0.05, 0.2, 2.6, -0.4], [-0.38, 0.2, 0.05, 0.15, 2.6, -0.4], [-0.3, 0.05, 0.06, 0.1, 2.4, -0.4]], mid, { f: 'soft' }), blob([0.09, 0.06, 0.3, 3], mid, [-0.71, 0.1, z]),
    ...[[0.06, -0.72], [0.06, -0.4], [0.28, -0.56], [0.16, -0.56]].slice(0, 3).map(([x, y]) => cyl([0.03, 0.034, 0.08, 0.012], hi, [x, 0.2, y], { f: 'rubber' })),
    tube([[-0.2, 0.2, -D + 0.07], [-0.24, 0.27, -0.9], [-0.27, 0.31, z], [-0.24, 0.27, -0.22], [-0.2, 0.2, -0.07]].map(([x, y, w]) => [x, y, w]), [0.012, 0.012], hi, { f: 'cloth' }), plan(range(26, (i) => { const t = i < 13 ? i / 12 : (25 - i) / 12, b = sin(t * PI) * 0.07; return [-0.2 - b + (i < 13 ? 0 : 0.13), -0.07 - t * (D - 0.14)]; }), 0.02, '4a4d55', [0, 0.275, 0], { e: 0.006, f: 'cloth' }),
    // The pocket: an open net between two bindings.
    ...[0.4, 0.74].map((x) => box([0.045, 0.03, D - 0.12, 0.01], hi, [x, 0.262, z], { f: 'cloth' })), plan(rounded([[0.41, -D + 0.07], [0.73, -D + 0.07], [0.73, -0.07], [0.41, -0.07]]), 0.012, '7b7f88', [0, 0.256, 0], { e: 0.003, f: 'clear' }), ...range(5, (i) => box([0.006, 0.008, D - 0.14, 0.002], '5b5f69', [0.46 + i * 0.055, 0.26, z], { f: 'matte' })), ...range(15, (i) => box([0.31, 0.008, 0.006, 0.002], '5b5f69', [0.57, 0.26, -0.1 - i * 0.066], { f: 'matte' })),
  ];
}
/** A barrel-shaped bag with a flap over its front, a shoulder strap with a padded sleeve, and the tray it holds. */
function questBag() {
  const c = '3f4147', K = '2a2b30', hi = '565962';
  const body = [[0, 0.8, 0.36, -0.36, 6], [0.05, 0.86, 0.42, -0.42, 6], [0.35, 0.98, 0.47, -0.45, 6], [0.7, 1.02, 0.47, -0.46, 6], [1.05, 0.96, 0.4, -0.44, 6], [1.32, 0.86, 0.26, -0.36, 5], [1.4, 0.8, 0.12, -0.24, 4]];
  const at = (s) => (t) => { const i = Math.max(0, body.findIndex((q) => q[0] >= t) - 1), [a, b] = [body[i], body[i + 1]], k = (t - a[0]) / (b[0] - a[0]), v = (n) => a[n] + (b[n] - a[n]) * k; return [s * v(1), t, v(2), v(3)]; };
  const edge = (s, z, t) => tube([0.04, 0.2, 0.45, 0.7, 0.95, 1.15, 1.3, 1.385].map((v) => { const [x, y, f, b] = at(s)(v); return [x * 0.965, y, z > 0 ? f * 0.96 : b * 0.96]; }), [t, t], K, { f: 'cloth' });
  const flap = [[0.66, 0.8, 0.475, 0.2, 6], [0.7, 0.92, 0.5, 0.1, 6], [0.78, 0.985, 0.505, 0, 6], [1.05, 0.965, 0.435, -0.2, 6], [1.32, 0.868, 0.29, -0.34, 5], [1.42, 0.8, 0.14, -0.26, 4]];
  const lip = [[-0.955, 1.05, 0.4], [-0.985, 0.86, 0.46], [-0.94, 0.73, 0.49], [-0.76, 0.665, 0.5], [0, 0.655, 0.503], [0.76, 0.665, 0.5], [0.94, 0.73, 0.49], [0.985, 0.86, 0.46], [0.955, 1.05, 0.4]];
  return {
    parts: [
      ...pose([
        rise(body, c, { f: 'soft' }), rise(flap, '474a51', { f: 'soft' }), ...[1, -1].flatMap((s) => [edge(s, 1, 0.022), edge(s, -1, 0.022)]), tube(lip, [0.024, 0.024], K, { f: 'cloth' }), tube([[-0.8, 1.415, 0.02], [0, 1.418, 0.02], [0.8, 1.415, 0.02]], [0.012, 0.012], K, { f: 'cloth' }),
        // Behind: a zipped pocket of open mesh.
        cut(rounded([[-0.86, 0.12, 0.1], [0.86, 0.12, 0.1], [0.92, 0.95, 0.05], [-0.92, 0.95, 0.05]]), 0.05, '4b4e56', [0, 0, -0.448], { e: 0.02, f: 'cloth' }), box([1.7, 0.06, 0.05, 0.015], K, [0, 1.0, -0.44], { f: 'cloth' }), box([1.5, 0.014, 0.02, 0.004], '7b7f88', [0, 1.0, -0.47], { f: 'metal' }), box([0.2, 0.05, 0.03, 0.014], hi, [0.62, 1.0, -0.482]),
        ...[1, -1].flatMap((s) => [box([0.05, 0.22, 0.2, 0.015], K, [s * 0.98, 1.02, -0.03], { f: 'cloth' }), ring([0.085, 0.015], '9ba0a8', [s * 1.03, 1.17, -0.03], { r: [0, 0, 0], f: 'metal' }), box([0.07, 0.16, 0.1, 0.02], '6d717b', [s * 1.09, 1.3, -0.03], { r: [0, 0, -s * 20], f: 'metal' })]),
        tube([[-1.1, 1.32, -0.03], [-1.24, 1.62, -0.03], [-1.0, 1.98, -0.03], [-0.5, 2.1, -0.03], [0, 2.12, -0.03], [0.5, 2.1, -0.03], [1.0, 1.98, -0.03], [1.24, 1.62, -0.03], [1.1, 1.32, -0.03]], [0.022, 0.022], '3a3c43', { w: 5, f: 'cloth' }), tube([[-0.52, 2.115, -0.03], [-0.2, 2.135, -0.03], [0.2, 2.135, -0.03], [0.52, 2.115, -0.03]], [0.045, 0.045], '5b5e67', { w: 3.3, f: 'cloth' }), box([0.06, 0.08, 0.27, 0.015], '6d717b', [0.82, 2.05, -0.03], { r: [0, 0, -20] }),
      ], [0, 0, 0], [0.42, 0, -0.35]),
      // The tray, leaning on the bag so that its inside is seen: a shell with a ribbed binding; a deep bed with a hump for the headset and a strap over it; two wells and four pegs for the controllers; a mesh pocket across its end.
      ...pose(tray(), [36, 4, 0], [-0.74, 0.03, 1.14]),
    ],
    view: [-0.42, 0.28],
  };
}
/** The charging station, empty: a white boat with raised ends, a dark saddle in its middle and a dark berth at each end. */
function questStation() {
  const W = 'eef0f3', K = '24262c', hi = '43464f', P = front(240, 852, 0.0058), o = (l) => l.map(([x, y]) => P(x, y));
  const half = o([[240, 824], [270, 823], [310, 812], [345, 792], [385, 780], [430, 794], [456, 812], [454, 826], [402, 834], [390, 848], [360, 852], [306, 852], [292, 842], [240, 841]]);
  const top = o([[240, 819], [270, 818], [308, 806], [343, 786], [368, 780], [368, 800], [240, 836]]);
  const berth = pose([rise([[0, 0.1, 0.12, -0.12, 3], [0.05, 0.16, 0.19, -0.19, 3], [0.16, 0.2, 0.24, -0.24, 3]], K, { f: 'satin' }), ring([0.19, 0.02], hi, [0, 0.16, 0], { r: FACE }), cyl([0.17, 0.12, 0.02, 0.005], '0c0d10', [0, 0.166, 0], { f: 'matte' }), box([0.05, 0.05, 0.14, 0.012], 'd9b45a', [0, 0.18, 0], { f: 'metal' })], [-12, 0, -24], [1.02, 0.33, 0.02]);
  return {
    parts: [
      cut(even(half), 1.0, W, [0, 0, 0], { e: 0.05, f: 'gloss' }), cut(even(top), 0.8, K, [0, 0.0, -0.04], { e: 0.03, f: 'rubber' }), ...berth, ...berth.map(twin),
      // The saddle's back rest and the tongue that meets the headset's port.
      side(rounded([[-0.3, 0.12], [-0.02, 0.12], [-0.14, 0.4, 0.05], [-0.24, 0.46, 0.05], [-0.34, 0.4, 0.05]]), 0.9, K, [0, 0, -0.1], { e: 0.03, f: 'satin' }), box([0.42, 0.06, 0.18, 0.025], hi, [0, 0.215, 0.28]), box([0.6, 0.016, 0.3, 0.006], hi, [0, 0.197, 0.02], { f: 'matte' }), pose([box([0.09, 0.14, 0.08, 0.02], hi, [0, 0, 0]), box([0.05, 0.1, 0.03, 0.01], 'c9ccd4', [0, 0.09, 0], { f: 'metal' })], [0, 0, 12], [0.66, 0.42, -0.16]),
      ...range(3, (i) => box([0.085, 0.018, 0.014, 0.006], 'ff9d2b', [-0.105 + i * 0.105, 0.115, 0.5], { f: 'glow' })), ...usbC(0, 0.12, -0.502), plan(oblong(0.3, 0.7, 0.05, [0.52, 0]), 0.014, K, [0, 0.004, 0], { m: 1, f: 'rubber' }),
    ].flat(),
    view: [-0.42, 0.36],
  };
}

/* ---------- Screen films. 1 = 60 mm. ---------- */
/** A film standing on its long edge, leaning back; a bright line round it so that it is seen. */
const film = (w, h, r, at, yaw, { tint = 'b9c2cf', hole = [] } = {}) => pose([cut(oblong(w, h, r, [0, h / 2]), 0.016, tint, [0, 0, 0], { e: 0.004, f: 'clear', h: hole }), cut(oblong(w, h, r, [0, h / 2]), 0.012, 'cfd8e4', [0, 0, 0], { e: 0.003, f: 'gloss', h: [oblong(w - 0.03, h - 0.03, r, [0, h / 2])] })], [-11, yaw, 0], at);
/** A cloth that lies in soft waves, its corners cut to a point. */
const cloth = (w, d, c, r, at) => pose([hull(range(12, (i) => { const t = i / 11, z = (t - 0.5) * d; return [z, w / 2 - (i % 11 ? 0 : 0.02), 0.026 * (1 + sin(t * 8)), 0.024 + 0.026 * (1 + sin(t * 8)), 9, 0.03 * sin(t * 5)]; }), c, { f: 'cloth' })], [0, r, 0], at);
function films() {
  return {
    parts: [
      ...film(2.72, 1.52, 0.05, [-0.42, 0.01, -0.75], 0), ...film(2.5, 1.36, 0.03, [0.0, 0.01, -0.3], 0), ...film(2.06, 1.14, 0.03, [0.42, 0.01, 0.12], 0),
      ...cloth(1.9, 1.5, 'e0342e', 12, [-0.5, 0, 1.12]), ...pose([box([0.62, 0.02, 0.42, 0.008], 'f4f5f7', [0, 0, 0], { f: 'satin' })], [0, -14, 0], [0.62, 0.1, 1.3]).map((q) => ({ ...q, at: [q.at[0] + 0.25, 0.011, q.at[2]] })),
    ],
    view: [-0.5, 0.3],
  };
}

/* ---------- USB hubs. 1 = 50 mm. ---------- */
const socket = (x, y, z, r = [0, 0, 0], tongue = '9aa0ab', w = 0.26) => pose([box([w, 0.11, 0.02, 0.006], 'aab0bb', [0, 0, 0], { f: 'metal' }), box([w - 0.026, 0.085, 0.024, 0.004], '08090b', [0, 0, 0.001], { f: 'matte' }), box([w - 0.07, 0.03, 0.028, 0.004], tongue, [0, 0.014, 0.002])], r, [x, y, z]);
/** For the Switch: long, its ends cut at a slant with red slots in them, a red line under its front. */
function hubSwitch() {
  const c = '303238', hi = '43464e', red = 'e23a30', H = 0.4, D = 0.92, way = [[-1, 0.03], [1, 0.03], [0.72, H], [-0.72, H]];
  const end = pose([box([0.4, 0.02, 0.74, 0.005], '1d1e22', [0, 0, 0], { f: 'matte' }), ...range(11, (i) => box([0.34, 0.03, 0.026, 0.006], red, [0, 0.002, -0.3 + i * 0.06], { f: 'satin' })), ...range(12, (i) => box([0.36, 0.036, 0.03, 0.006], c, [0, 0.004, -0.33 + i * 0.06]))], [0, 0, -52.9], [0.862, 0.217, 0]);
  return {
    parts: [
      cut(rounded(way.map(([x, y], i) => [x, y, i < 2 ? 0.02 : 0.05])), D, c, [0, 0, 0], { e: 0.035, f: 'satin' }), cut([[-0.985, 0.004], [0.985, 0.004], [0.965, 0.05], [-0.965, 0.05]], D + 0.018, red, [0, 0, 0], { e: 0.012, f: 'gloss' }), ...end, ...end.map(twin),
      plan(oblong(1.02, 0.56, 0.07), 0.016, c, [0, H + 0.003, -0.02], { e: 0.006, f: 'satin' }), cut(oblong(1.42, 0.22, 0.05, [0.06, 0.225]), 0.014, '26282d', [0, 0, D / 2], { e: 0.004, f: 'matte' }), ...range(4, (i) => socket(-0.43 + i * 0.335, 0.225, D / 2 + 0.008)).flat(), cut([[-0.79, 0.15], [-0.745, 0.15], [-0.745, 0.31], [-0.755, 0.31], [-0.79, 0.265]], 0.02, 'cdb8ff', [0, 0, D / 2 + 0.004], { e: 0.004, f: 'glow' }),
      // The lead out of its back, round to the plug.
      box([0.17, 0.12, 0.16, 0.04], c, [-0.3, 0.2, -D / 2 - 0.05]), tube([[-0.3, 0.2, -0.54], [-0.32, 0.18, -0.74], [-0.6, 0.05, -0.98], [-1.1, 0.04, -0.92], [-1.42, 0.04, -0.5], [-1.46, 0.04, -0.1]], [0.04, 0.034], hi, { f: 'rubber' }), ...pose([box([0.2, 0.3, 0.11, 0.03], hi, [0, 0, 0]), box([0.16, 0.18, 0.06, 0.006], 'c9ccd4', [0, 0.23, 0], { f: 'metal' }), box([0.03, 0.03, 0.064, 0.003], '3a3c42', [0.036, 0.25, 0], { m: 1 })], [90, 0, 0], [-1.46, 0.06, 0.06]), plan(oblong(1.6, 0.7, 0.05), 0.012, '15161a', [0, 0.002, 0], { f: 'rubber' }),
    ],
    view: [-0.5, 0.42],
  };
}

/* ---------- More for the Switch. 1 = 100 mm. ---------- */
/** A soft line through a few points. */
const smooth = (pts, n = 36) => new CatmullRomCurve3(pts.map(([x, y]) => new Vector3(x, y, 0)), false, 'centripetal').getPoints(n).map((p) => [r4(p.x), r4(p.y)]);
/** Joy-Con 2 comfort grip, empty: a post with a rail at each side, a tray round its foot that swells into two handles. */
function joyGrip() {
  const c = '35373d', hi = '4a4d55', K = '1b1c20', P = front(243, 377, 0.0048), o = (l) => l.map(([x, y]) => P(x, y));
  const half = [[243, 375], [346, 376], [380, 379], [399, 366], [403, 330], [394, 280], [380, 232], [371, 206], [364, 200]];
  const inn = o([[355, 199], [355, 318], [351, 338], [338, 351], [318, 355], [243, 355]]), out = smooth(o(half)), flip = (l) => l.map(([x, y]) => [-x, y]);
  const wall = [...out, ...inn, ...flip(inn).reverse().slice(1), ...flip(out).reverse().slice(0, -1)];
  const [w, top] = [0.245, P(0, 110)[1]];
  return {
    parts: [
      // The tray: its floor, its wall, the shine of the cradle inside.
      cut([...out, ...flip(out).reverse().slice(0, -1)], 0.1, c, [0, 0, -0.1], { e: 0.04, f: 'satin' }), cut(wall, 0.27, c, [0, 0, 0.03], { e: 0.05, f: 'satin' }), cut([...o([[243, 352], [336, 350], [352, 334], [353, 206]]), ...flip(o([[336, 350], [352, 334], [353, 206]])).reverse()], 0.02, '292b30', [0, 0, -0.045], { e: 0.004, f: 'gloss' }),
      ...[[0.47, 0.66], [0.47, 0.2]].map(([x, y]) => cyl([0.02, 0.02, 0.014, 0.004], '0c0d0f', [x, y, -0.032], { r: FACE, m: 1 })), tube(o([[354, 215], [354, 318], [349, 338], [336, 350], [318, 354], [300, 354]]).map(([x, y]) => [x, y, 0.158]), [0.008, 0.008], hi, { m: 1, f: 'gloss' }),
      // The post, the rails with their contacts, two release catches on its head.
      box([w * 2, top, 0.26, 0.022], c, [0, top / 2 + 0.004, 0.04], { f: 'satin' }), box([w * 2 - 0.03, top - 0.03, 0.02, 0.006], '3c3e45', [0, top / 2 + 0.004, 0.166], { f: 'matte' }), box([0.02, top - 0.2, 0.15, 0.006], K, [w + 0.002, top / 2 + 0.06, 0.05], { m: 1, f: 'gloss' }), box([0.03, 0.5, 0.05, 0.008], '6d717b', [w + 0.01, 0.75, 0.05], { m: 1, f: 'metal' }), ...[0.42, 1.12].map((y) => box([0.03, 0.09, 0.09, 0.01], hi, [w + 0.012, y, 0.05], { m: 1, f: 'gloss' })), box([0.12, 0.024, 0.09, 0.01], hi, [0.12, top + 0.01, 0.03], { m: 1 }),
      // The handles behind, with rows of dots to hold.
      blob([0.2, 0.42, 0.18, 2.5, 0.72, 0.62], c, [0.5, 0.41, -0.19], { r: [0, 0, 9], m: 1, f: 'satin' }), ...many(7, (i) => range(5, (k) => { const u = (k - 2) * 0.3 + (i % 2) * 0.15, v = (i - 3) * 0.21, s = 1 - 0.13 * (v + 1), z = (1 - Math.min(0.96, abs(u) ** 2.5 + abs(v) ** 2.5)) ** 0.4; return cut(round(0.013, 8), 0.02, hi, [0.5 - v * 0.066 + u * 0.2 * s, 0.41 + v * 0.42, -0.19 - 0.18 * (1 - 0.19 * (v + 1)) * z], { m: 1, e: 0.006, f: 'satin' }); })), ...[[0.12, 0.13], [0.12, 1.1]].map(([x, y]) => cyl([0.025, 0.025, 0.014, 0.004], '0c0d0f', [x, y, y > 1 ? -0.093 : -0.152], { r: FACE, m: 1 })),
    ],
    view: [-0.4, 0.2],
  };
}
/** Travel Pro: a hard black shell in broad ridges, a coral band and a blue one with the zip between, a flecked cord. */
function travelPro() {
  const [w, h, d] = [2.62, 1.26, 0.15], o = (g) => oblong(w + g * 2, h + g * 2, 0.22 + g, [0, h / 2]), c = '2f3036', coral = 'ff5a45', blue = '1f9fc8', n = 6, step = (h - 0.12) / n;
  const face = (s) => [
    cut(o(-0.02), 0.12, c, [0, 0, s * (d + 0.02)], { e: 0.055, f: 'satin' }),
    ...range(n, (i) => { const y = 0.06 + step * (i + 0.5), edge = i === 0 || i === n - 1, l = edge ? w - 0.3 : w - 0.13; return box([l, step - 0.035, 0.06, 0.028], '3a3b42', [0, y, s * (d + 0.085)], { f: 'gloss' }); }),
    cut(o(0.012), 0.055, s > 0 ? coral : blue, [0, 0, s * 0.075], { h: [o(-0.05)], e: 0.02, f: 'satin' }), cut(o(-0.004), d, c, [0, 0, (s * d) / 2], { h: [o(-0.05)], e: 0.01, f: 'rubber' }), cut(o(0.006), 0.03, '1a1b1f', [0, 0, s * 0.02], { h: [o(-0.05)], e: 0.006, f: 'matte' }), cut(o(-0.046), 0.02, '24262b', [0, 0, s * (d - 0.02)], { e: 0.004, f: 'soft' }),
  ];
  const way = [[-0.86, h + 0.03, 0], [-1.15, h + 0.09, 0.02], [-1.42, h - 0.06, 0.04], [-1.56, h - 0.45, 0.05], [-1.6, h - 0.85, 0.05], [-1.54, h - 1.02, 0.05], [-1.46, h - 0.9, 0.04], [-1.44, h - 0.5, 0.03], [-1.36, h - 0.1, 0], [-1.1, h + 0.045, -0.03], [-0.86, h + 0.02, -0.03]];
  const curve = new CatmullRomCurve3(way.map((v) => new Vector3(...v)), false, 'centripetal');
  const inside = [cut(oblong(2.36, 0.98, 0.2, [0, h / 2]), 0.02, '303238', [0, 0, -0.1], { e: 0.005, f: 'soft' }), ...range(5, (i) => box([0.32, 0.36, 0.024, 0.014], '43464e', [-0.8 + i * 0.4, 0.74, -0.085], { f: 'soft' }))];
  return {
    parts: [
      ...face(-1), ...inside, ...joined(face(1), 0), box([1.7, 0.05, 0.16, 0.018], '26272c', [0.0, h + 0.008, 0], { f: 'cloth' }), tube([[-0.5, h + 0.03, 0], [-0.2, h + 0.1, 0], [0.3, h + 0.1, 0], [0.62, h + 0.03, 0]], [0.018, 0.018], '43464e', { w: 3.4, f: 'cloth' }),
      tube(way, [0.032, 0.032], '26272c', { f: 'cloth' }), ...range(44, (i) => { const p = curve.getPointAt((i + 0.5) / 44), q = curve.getTangentAt((i + 0.5) / 44), a = i % 2 ? 0.7 : -0.7; return cut(oval(0.018, 0.03, 2, 10), 0.022, i % 4 < 2 ? coral : '35b4dc', [p.x + 0.016 * a, p.y, p.z + (i % 3 ? 0.026 : -0.026)], { r: [0, 0, Math.atan2(q.y, q.x) * deg + 90 + a * 40], f: 'satin' }); }),
      box([0.08, 0.05, 0.08, 0.014], 'b9bdc5', [0.96, h + 0.03, 0], { f: 'metal' }), box([0.34, 0.036, 0.09, 0.016], coral, [1.1, h + 0.065, 0.02], { r: [0, 0, -4], f: 'rubber' }), box([0.34, 0.036, 0.09, 0.016], blue, [1.1, h + 0.065, -0.05], { r: [0, 0, -4], f: 'rubber' }),
    ],
    joints: [{ label: 'Open the case', at: [0, 0, 0], axis: [1, 0, 0], by: 76 }], view: [-0.42, 0.22],
  };
}
/** Crossbody: a tall slate bag, a slanted zip across its front pocket, white swivel hooks on the strap, a red loop on top. */
function crossbody() {
  const c = '46525a', hi = '55636c', K = '2b3338', white = 'eceef0', red = 'e5232e', H = 2.62;
  const flatStrap = (way, w = 5) => tube(way, [0.018, 0.018], hi, { w, f: 'cloth' });
  // A swivel hook: two open links on a post.
  const hook = (at, r) => pose([...[0.09, -0.09].map((y) => cut(oblong(0.27, 0.13, 0.055, [0, y]), 0.045, white, [0, 0, 0], { e: 0.018, f: 'gloss', h: [oblong(0.19, 0.055, 0.025, [0, y])] })), cyl([0.035, 0.035, 0.1, 0.01], 'c4c8ce', [0, 0, 0], { f: 'metal' })], r, at);
  const puller = (at, r) => pose([box([0.05, 0.07, 0.05, 0.012], '7b858c', [0, 0.02, 0], { f: 'metal' }), ring([0.03, 0.008], '7b858c', [0, -0.04, 0.012], { f: 'metal' }), box([0.095, 0.44, 0.022, 0.008], hi, [0, -0.28, 0.012], { f: 'cloth' }), ...range(5, (i) => box([0.045, 0.034, 0.012, 0.004], red, [0, -0.17 - i * 0.05, 0.024], { r: [0, 0, 12], f: 'satin' }))], r, at);
  const pocket = (g) => oblong(1.24 + g, 2.36 + g, 0.17 + g / 2, [0, 1.24]);
  return {
    parts: [
      cut(rounded([[-0.62, 0.02, 0.18], [0.62, 0.02, 0.18], [0.69, 1.3, 0.6], [0.6, H, 0.34], [-0.6, H, 0.34], [-0.69, 1.3, 0.6]]), 0.44, c, [0, 0, -0.1], { e: 0.1, f: 'cloth' }), cut(rounded([[-0.635, 0.01, 0.18], [0.635, 0.01, 0.18], [0.705, 1.3, 0.6], [0.615, H + 0.01, 0.34], [-0.615, H + 0.01, 0.34], [-0.705, 1.3, 0.6]]), 0.03, hi, [0, 0, -0.18], { e: 0.012, f: 'cloth' }),
      // The front pocket with its piping, and the main zip round it.
      cut(pocket(0), 0.26, c, [0, 0, 0.2], { e: 0.07, f: 'cloth' }), cut(pocket(0.02), 0.03, hi, [0, 0, 0.27], { e: 0.013, f: 'satin' }), cut(pocket(0.03), 0.02, K, [0, 0, 0.13], { e: 0.006, f: 'matte' }),
      ...pose([box([1.17, 0.17, 0.02, 0.007], hi, [0, 0, 0], { f: 'cloth' }), box([1.16, 0.034, 0.02, 0.005], K, [0, 0, 0.009], { f: 'matte' }), box([1.15, 0.012, 0.02, 0.004], '7b858c', [0, 0, 0.013], { f: 'metal' }), ...[-0.075, 0.075].map((y) => box([1.16, 0.007, 0.014, 0.003], K, [0, y, 0.006], { f: 'matte' }))], [0, 0, -10], [0, 1.72, 0.33]), ...puller([-0.53, 1.8, 0.35], [0, 0, 0]), ...puller([0.7, 1.52, 0.02], [0, 80, 4]),
      // The red loop on the head, the stub of a strap at the right, the two loops at the left.
      side(rounded([[-0.03, H - 0.04], [0.03, H - 0.04], [0.035, H + 0.13, 0.03], [-0.035, H + 0.13, 0.03]]), 0.26, red, [0, 0, -0.1], { e: 0.01, f: 'cloth' }), box([0.2, 0.36, 0.04, 0.012], hi, [0.68, H - 0.06, -0.12], { r: [0, 0, -40], f: 'cloth' }),
      flatStrap([[-0.6, H - 0.2, -0.12], [-0.78, H - 0.16, -0.12], [-0.92, H - 0.34, -0.1], [-0.96, H - 0.56, -0.08]]), ...hook([-0.97, H - 0.68, -0.08], [0, 90, 0]),
      flatStrap([[-0.97, H - 0.8, -0.08], [-1.02, 1.1, -0.06], [-1.04, 0.4, -0.04], [-1.0, 0.08, -0.04], [-0.86, 0.03, -0.06], [-0.74, 0.12, -0.1], [-0.6, 0.24, -0.14]]), box([0.05, 0.12, 0.26, 0.014], K, [-1.03, 0.75, -0.05], { f: 'satin' }),
      ...hook([0.0, 0.3, -0.36], [0, 0, 90]), box([0.14, 0.2, 0.05, 0.012], hi, [0.18, 0.3, -0.33], { f: 'cloth' }), box([0.5, 0.19, 0.036, 0.012], hi, [-0.36, 0.3, -0.34], { f: 'cloth' }),
    ],
    view: [-0.4, 0.16],
  };
}

/* ---------- Sound for the second Switch. ---------- */
/** Earbuds, held up on their leads: a soft oblong housing, a red tip behind it, a red sleeve on the lead. 1 = 15 mm. */
function earbuds() {
  const c = '35373d', hi = '555861', red = 'ee3f34', cord = '484b53';
  const bud = (s, y) => {
    const x = s * 0.82, lean = s * -7;
    return [
      ...pose([
        cut(oval(0.38, 0.285, 2.5), 0.16, c, [0, 0, 0.08], { e: 0.05, f: 'satin' }), cut(oval(0.386, 0.291, 2.5), 0.07, hi, [0, 0, 0.05], { e: 0.012, f: 'cloth' }), hull([[-0.24, 0.14, -0.13, 0.13, 2.1, -s * 0.09], [-0.2, 0.22, -0.19, 0.19, 2.2, -s * 0.07], [-0.08, 0.32, -0.25, 0.25, 2.4, -s * 0.02], [0.03, 0.37, -0.28, 0.28, 2.5]], c, { f: 'gloss' }),
        ...pose([cyl([0.15, 0.17, 0.2, 0.02], c, [0, 0.12, 0], { f: 'satin' }), cyl([0.155, 0.155, 0.03, 0.008], red, [0, 0.2, 0]), turn([[0.1, 0.18], [0.235, 0.2, 0.03], [0.25, 0.3, 0.06], [0.2, 0.46, 0.08], [0.09, 0.52, 0.02], [0.06, 0.4]], red, [0, 0, 0], { f: 'rubber' }), cyl([0.07, 0.07, 0.02, 0.004], '15161a', [0, 0.47, 0])], [-58, 0, s * 52], [-s * 0.14, -0.06, -0.14]),
        cyl([0.115, 0.085, 0.16, 0.02], c, [s * 0.03, -0.31, 0], { f: 'satin' }), cyl([0.08, 0.055, 0.42, 0.012], red, [s * 0.03, -0.58, 0], { f: 'rubber' }),
      ], [0, 0, lean], [x, y, 0]),
      tube([[x - s * 0.06, y - 0.78, 0], [x - s * 0.12, y - 1.1, 0.0], [x - s * 0.2, 0.22, -0.06], [x - s * 0.26, 0.05, -0.28], [s * 0.1, 0.04, -0.62], [s * 0.02, 0.04, -0.8]], [0.032, 0.032], cord, { f: 'rubber' }),
    ];
  };
  return {
    parts: [
      ...bud(-1, 1.68), ...bud(1, 1.4),
      // The remote on one lead, the splitter, a loose loop, the plug bent at a right angle.
      box([0.1, 0.3, 0.08, 0.03], c, [0.655, 0.42, -0.02], { r: [0, 0, -9], f: 'satin' }), box([0.05, 0.07, 0.02, 0.008], hi, [0.655, 0.42, 0.034], { r: [0, 0, -9] }),
      box([0.13, 0.07, 0.24, 0.028], c, [0, 0.045, -0.9], { f: 'satin' }), tube([[0, 0.04, -1.0], [0.1, 0.04, -1.2], [0.6, 0.04, -1.22], [0.9, 0.04, -0.8], [0.86, 0.04, -0.2], [0.4, 0.05, 0.18], [-0.3, 0.05, 0.3], [-0.8, 0.05, 0.34]], [0.036, 0.036], cord, { f: 'rubber' }),
      ...pose([box([0.3, 0.12, 0.14, 0.05], red, [0, 0, 0], { f: 'rubber' }), cyl([0.05, 0.055, 0.34, 0.01], 'c9ccd4', [-0.1, 0, 0.22], { r: FACE, f: 'metal' }), ...[0.18, 0.28].map((z) => ring([0.053, 0.006], '17181b', [-0.1, 0, z], { f: 'matte' }))], [0, 0, 0], [-0.92, 0.07, 0.34]),
      // The two spare pairs of tips, on the floor.
      ...[[0.62, 0.62, 0.78], [1.0, 0.5, 0.78], [-0.36, 0.78, 1.08], [0.14, 0.84, 1.08]].map(([x, z, k]) => turn([[0.1 * k, 0], [0.2 * k, 0.02, 0.02], [0.21 * k, 0.1 * k, 0.05], [0.16 * k, 0.24 * k, 0.06], [0.07 * k, 0.29 * k, 0.02], [0.05 * k, 0.16 * k]], red, [x, 0.0, z], { f: 'rubber' })),
    ],
    view: [-0.3, 0.2],
  };
}
/** The stereo headset: broad square cups, a red line behind each cushion, a cranked arm, red stitching, a lead from both cups. */
function headset2() {
  const c = '3a3d43', K = '2f3137', hi = '565a63', red = 'e5392f', y = 0.52, x = 0.5, at = [0.62, 0.14, 0.26];
  const cup = (g) => oval(0.4 + g, 0.44 + g, 2.9, 52).map(([a, b]) => [r4(a * (1 + 0.32 * min(0, b)) + 0.05 * b), b]);
  const H = { rx: 0.72, top: 1.7, y0: 1.18 };
  return {
    parts: [
      ear(cup(-0.01), 0.23, K, [x - 0.07, y], { h: [cup(-0.19)], e: 0.078, f: 'cloth' }), ear(cup(-0.13), 0.03, '1c1d21', [x, y], { e: 0.006, f: 'cloth' }), ear(cup(0.006), 0.022, red, [x + 0.05, y], { e: 0.009, f: 'satin' }),
      ear(cup(0.0), 0.2, c, [x + 0.14, y], { e: 0.095, f: 'gloss' }),
      // The arm: flat, out of the cup, in and up again to the band.
      ...[1, -1].map((s) => cut([[0.725, 0.76], [0.725, 0.98], [0.655, 1.09], [0.655, 1.24], [0.715, 1.24], [0.715, 1.11], [0.785, 1.0], [0.785, 0.76]].map(([a, b]) => [s * a, b]), 0.24, c, [0, 0, 0], { e: 0.014, f: 'satin' })), box([0.05, 0.12, 0.3, 0.016], '1c1d21', [0.74, 0.8, 0], { m: 1, f: 'matte' }), cyl([0.022, 0.022, 0.012, 0.003], hi, [0.65, 1.14, 0], { r: X, m: 1, f: 'metal' }),
      strap({ ...H, th: 0.09, d: 0.34, foot: 1.16, e: 0.032 }, K, { f: 'cloth' }), strap({ rx: 0.635, top: 1.615, y0: 1.18, th: 0.03, d: 0.28, from: 8, to: 172, e: 0.012 }, c, { f: 'cloth' }), ...range(9, (i) => box([0.008, 0.008, 0.024, 0.002], red, [0.723, 1.19, -0.132 + i * 0.033], { m: 1, f: 'satin' })), ...range(8, (i) => box([0.008, 0.008, 0.024, 0.002], red, [0.625, 1.19, -0.115 + i * 0.033], { m: 1, f: 'satin' })),
      // Behind the left cup: volume and mute, in red.
      box([0.06, 0.13, 0.03, 0.012], red, [x + 0.13, 0.55, -0.387], { r: [-6, 0, 0], f: 'satin' }), cyl([0.03, 0.03, 0.03, 0.008], red, [x + 0.13, 0.36, -0.36], { r: [76, 0, 0], f: 'satin' }),
      cyl([0.05, 0.05, 0.06, 0.012], c, at, { r: OUT }), ...joined([tube([at, [0.63, 0.08, 0.42], [0.55, 0.03, 0.66], [0.4, 0.03, 0.84], [0.22, 0.05, 0.93]], [0.022, 0.018], hi, { f: 'satin' }), cap([0.042, 0.07], '43464e', [0.17, 0.057, 0.945], { r: [0, 14, 84], f: 'satin' }), ring([0.043, 0.006], hi, [0.21, 0.053, 0.935], { r: [0, 90, 0] })], 0),
      // A red sleeve under each cup, then the two leads that meet behind.
      cyl([0.034, 0.024, 0.13, 0.01], red, [0.58, 0.07, -0.05], { m: 1, f: 'rubber' }), tube([[0.58, 0.02, -0.05], [0.56, 0.02, -0.3], [0.3, 0.02, -0.52], [0.02, 0.02, -0.6]], [0.016, 0.016], hi, { m: 1, f: 'rubber' }), box([0.08, 0.04, 0.12, 0.016], c, [0, 0.022, -0.64]), tube([[0, 0.02, -0.68], [0.04, 0.02, -0.82], [0.3, 0.02, -0.84], [0.52, 0.02, -0.74]], [0.019, 0.019], hi, { f: 'rubber' }), cyl([0.032, 0.026, 0.15, 0.01], red, [0.57, 0.034, -0.7], { r: [90, 0, 60], f: 'satin' }), cyl([0.017, 0.019, 0.12, 0.005], 'd2d5dc', [0.68, 0.034, -0.637], { r: [90, 0, 60], f: 'metal' }),
    ].flat(),
    joints: [{ label: 'Swing the microphone', at, axis: [1, 0, 0], by: -112 }], view: [-0.55, 0.14],
  };
}

/** For the PlayStation 5 and the Xbox, one body: white, or black with green in its slots: chamfered along its foot, a pocket round each port, a light at both ends of the row, and two leads. */
function hub5({ c, s, top, slot, glint, under, lamps: [data, power] }) {
  const K = '34363d', hi = '4a4d55', H = 0.44, D = 0.96;
  const row = rounded([[-0.9, 0, 0.02], [0.9, 0, 0.02], [1.02, 0.09, 0.03], [0.74, H, 0.07], [-0.74, H, 0.07], [-1.02, 0.09, 0.03]]);
  const end = pose([box([0.34, 0.02, 0.76, 0.006], slot, [0, 0, 0], { f: 'matte' }), ...(glint ? range(11, (i) => box([0.32, 0.026, 0.01, 0.003], glint, [0, 0.004, -0.336 + i * 0.0655], { f: 'satin' })) : []), ...range(12, (i) => box([0.36, 0.034, 0.034, 0.008], c, [0, 0.004, -0.36 + i * 0.0655])), ...[-0.168, 0.168].map((x) => box([0.03, 0.036, 0.76, 0.008], c, [x, 0.004, 0]))], [0, 0, -51.3], [0.888, 0.262, 0]);
  const led = (x, k, col) => cut([[x - 0.02 * k, 0.17], [x + 0.03 * k, 0.17], [x + 0.03 * k, 0.33], [x + 0.015 * k, 0.33], [x - 0.02 * k, 0.28]][k < 0 ? 'reverse' : 'slice'](), 0.02, col, [0, 0, D / 2 + 0.004], { e: 0.004, f: 'glow' });
  return {
    parts: [
      cut(row, D, c, [0, 0, 0], { e: 0.05, f: 'satin' }), ...end, ...end.map(twin), plan(oblong(1.0, 0.6, 0.07), 0.018, top, [0, H + 0.003, -0.02], { e: 0.007, f: 'satin' }), box([1.7, 0.012, 0.012, 0.004], s, [0, 0.09, D / 2]),
      ...range(4, (i) => { const x = -0.51 + i * 0.34; return [box([0.29, 0.16, 0.016, 0.007], s, [x, 0.245, D / 2 + 0.002], { f: 'satin' }), ...socket(x, 0.245, D / 2 + 0.012, [0, 0, 0], '2f8fd8', 0.24)]; }).flat(), led(-0.76, 1, data), led(0.76, -1, power), ...(under ? [box([1.76, 0.014, D - 0.04, 0.005], under, [0, 0.0, 0], { f: 'satin' }), box([1.7, 0.01, 0.01, 0.003], under, [0, 0.022, D / 2 - 0.012], { f: 'glow' })] : []),
      // The console's lead at the left behind, the power lead at the right with its ribbed collar.
      box([0.17, 0.11, 0.2, 0.04], K, [-0.32, 0.23, -D / 2 - 0.08]), tube([[-0.32, 0.23, -0.6], [-0.34, 0.18, -0.8], [-0.62, 0.05, -1.02], [-1.12, 0.045, -0.96], [-1.42, 0.045, -0.5], [-1.46, 0.045, -0.1]], [0.042, 0.036], hi, { f: 'rubber' }), ...pose([box([0.2, 0.3, 0.11, 0.03], K, [0, 0, 0]), box([0.16, 0.18, 0.06, 0.006], 'c9ccd4', [0, 0.23, 0], { f: 'metal' }), box([0.12, 0.02, 0.064, 0.003], '2f8fd8', [0, 0.235, 0])], [90, 0, 0], [-1.46, 0.06, 0.06]),
      cyl([0.055, 0.06, 0.2, 0.012], K, [0.45, 0.2, -D / 2 - 0.08], { r: [90, 0, 0] }), ...range(3, (i) => ring([0.05, 0.012], hi, [0.45, 0.2, -0.57 - i * 0.04])), tube([[0.45, 0.2, -0.64], [0.5, 0.14, -0.84], [0.8, 0.04, -1.02], [1.24, 0.035, -0.9], [1.4, 0.035, -0.56]], [0.03, 0.03], hi, { f: 'rubber' }), ...pose([cyl([0.05, 0.055, 0.2, 0.012], K, [0, 0, 0]), cyl([0.032, 0.032, 0.14, 0.006], 'c9ccd4', [0, 0.16, 0], { f: 'metal' })], [90, 0, 4], [1.41, 0.056, -0.42]), plan(oblong(1.6, 0.74, 0.05), 0.012, K, [0, 0.002, 0], { f: 'rubber' }),
    ],
    view: [-0.5, 0.42],
  };
}
/** The Portal's kit: two films eight inches across with a thumb notch in each short side, standing one behind the other, a blue cloth and the blue card to smooth them down. */
function portalFilms() {
  const w = 1.49, h = 0.86, bite = (s) => range(13, (i) => { const q = (-90 + i * 15) / deg; return [s * (w + 0.03 - 0.16 * cos(q)), s * 0.16 * sin(q)]; });
  const o = [[-w + 0.05, -h], [-w + 0.15, -h], [w - 0.15, -h], [w - 0.05, -h], [w, -h + 0.05], [w, -h + 0.15], [w, -0.26], ...bite(1), [w, 0.26], [w, h - 0.15], [w, h - 0.05], [w - 0.05, h], [w - 0.15, h], [-w + 0.15, h], [-w + 0.05, h], [-w, h - 0.05], [-w, h - 0.15], [-w, 0.26], ...bite(-1), [-w, -0.26], [-w, -h + 0.15], [-w, -h + 0.05]];
  const sheet = (at, r) => pose([plan(o, 0.016, 'c3cddb', [0, 0.008, 0], { e: 0.003, f: 'clear' }), tube([...o, o[0]].map(([x, z]) => [x, 0.01, -z]), [0.01, 0.01], 'dfe6ef', { f: 'gloss' })], r, at);
  return {
    parts: [
      ...sheet([-0.2, 0.86, -0.5], [78, 0, 0]), ...sheet([0.2, 0.86, 0.0], [78, 0, 0]),
      ...cloth(1.2, 1.05, '2f55c8', -12, [-0.62, 0, 1.0]), ...pose([box([0.62, 0.02, 0.36, 0.008], '3a63dc', [0, 0, 0], { f: 'satin' })], [0, 16, 0], [0.62, 0.011, 1.05]),
    ],
    view: [-0.5, 0.3],
  };
}

/* ---------- PlayStation cases. 1 = 100 mm. ---------- */
/** An outline pulled in by `g` towards its middle. */
const shrunk = (o, g, [w, h, cy]) => o.map(([x, y]) => [r4(x * (1 - g / w)), r4(cy + (y - cy) * (1 - g / h))]);
/** Storage case for the VR2: narrow shoulders over broad hips; its front is deep below and falls away in a soft scoop to the grip, two zips on its head. */
function vrCase() {
  const c = '3a3c43', K = '212227', hi = '5b5e67', tape = 'a3a49e';
  const body = [[0, 0.62, 0.36, -0.34, 4], [0.05, 0.76, 0.5, -0.43, 4], [0.2, 0.93, 0.63, -0.51, 3.6], [0.5, 1.08, 0.72, -0.56, 3.2], [0.85, 1.17, 0.76, -0.57, 3], [1.08, 1.18, 0.74, -0.57, 2.9], [1.26, 1.175, 0.65, -0.57, 2.9], [1.45, 1.14, 0.51, -0.56, 3], [1.65, 1.075, 0.42, -0.55, 3.1], [1.85, 1.0, 0.37, -0.53, 3.2], [2.1, 0.91, 0.33, -0.49, 3.5], [2.3, 0.82, 0.29, -0.43, 3.8], [2.44, 0.71, 0.22, -0.35, 4], [2.52, 0.5, 0.15, -0.24, 4]];
  const half = smooth([[0, 2.53], [0.42, 2.53], [0.71, 2.45], [0.88, 2.2], [1.02, 1.82], [1.16, 1.42], [1.19, 1.0], [1.1, 0.57], [0.94, 0.21], [0.72, 0.03], [0.4, 0], [0, 0]], 26), o = even(half), g = (v) => shrunk(o, v, [1.18, 1.26, 1.26]);
  return {
    parts: [
      rise(body, c, { f: 'soft' }),
      // The zip all round, between two welts.
      cut(g(-0.012), 0.05, K, [0, 0, 0], { e: 0.01, f: 'matte' }), ...[1, -1].map((s) => cut(g(-0.022), 0.05, hi, [0, 0, s * 0.055], { e: 0.022, f: 'satin' })),
      // The grip on two grey tapes.
      tube([[-0.4, 2.52, -0.22], [-0.385, 2.68, -0.22], [-0.27, 2.77, -0.22], [0, 2.81, -0.22], [0.27, 2.77, -0.22], [0.385, 2.68, -0.22], [0.4, 2.52, -0.22]], [0.022, 0.022], tape, { w: 4.4, f: 'cloth' }), tube([[-0.29, 2.77, -0.22], [0, 2.815, -0.22], [0.29, 2.77, -0.22]], [0.046, 0.046], '3a3c43', { w: 2.6, f: 'rubber' }), box([0.12, 0.05, 0.2, 0.012], tape, [0.44, 2.5, -0.22], { r: [0, 0, -14], m: 1, f: 'cloth' }),
      box([0.09, 0.06, 0.1, 0.015], '9ba0a8', [0.08, 2.56, 0.03], { m: 1, f: 'metal' }), box([0.075, 0.25, 0.035, 0.014], K, [0.09, 2.45, 0.215], { m: 1, r: [-32, 0, 0], f: 'rubber' }), box([0.078, 0.04, 0.041, 0.008], hi, [0.09, 2.375, 0.262], { m: 1, r: [-32, 0, 0], f: 'rubber' }),
    ],
    view: [-0.45, 0.18],
  };
}
/** Case for a DualSense: a white shell like a rounded trapeze, black zip between the halves, a loop of ribbon and a long pull at its shoulder. */
function padCase() {
  const W = 'eceef2', K = '2a2b30', hi = '4d5058', P = front(234, 848, 0.0056);
  const half = smooth([[234, 598], [290, 599], [330, 608], [356, 634], [374, 682], [391, 740], [398, 785], [388, 816], [360, 834], [310, 844], [234, 847]].map(([x, y]) => P(x, y)), 26), o = even(half), g = (v) => shrunk(o, v, [0.92, 0.7, 0.68]);
  const shell = (s) => [cut(g(0.035), 0.42, W, [0, 0, s * 0.26], { e: 0.17, f: 'gloss' }), cut(g(0), 0.06, K, [0, 0, s * 0.05], { e: 0.02, f: 'cloth' }), cut(g(0.045), 0.02, '2f3137', [0, 0, s * 0.012], { e: 0.004, f: 'soft' })];
  const inside = [cut(g(0.12), 0.02, '3a3c43', [0, 0, 0.0], { e: 0.005, f: 'soft' }), tube([[-0.5, 0.5, 0.014], [0, 0.56, 0.03], [0.5, 0.5, 0.014]], [0.012, 0.012], hi, { f: 'cloth' })];
  return {
    parts: [
      ...shell(-1), ...inside, ...joined(shell(1), 0), box([0.8, 0.03, 0.15, 0.012], K, [-0.12, 1.4, 0], { f: 'cloth' }), box([0.02, 0.034, 0.156, 0.005], hi, [0.29, 1.4, 0], { f: 'cloth' }),
      tube([[0.44, 1.385, -0.02], [0.66, 1.46, -0.02], [0.92, 1.52, -0.02], [1.16, 1.48, -0.02], [1.28, 1.34, -0.02], [1.24, 1.2, -0.02], [1.06, 1.14, -0.02], [0.84, 1.18, -0.02], [0.66, 1.26, -0.02], [0.52, 1.35, -0.02]], [0.018, 0.018], hi, { w: 4.2, f: 'cloth' }), box([0.12, 0.05, 0.17, 0.015], K, [0.47, 1.38, -0.02], { r: [0, 0, 12], f: 'rubber' }),
      box([0.09, 0.06, 0.08, 0.014], '9ba0a8', [0.7, 1.205, 0.03], { r: [0, 0, -52], f: 'metal' }), ring([0.034, 0.009], '9ba0a8', [0.76, 1.17, 0.07], { f: 'metal' }), box([0.34, 0.05, 0.026, 0.012], K, [0.91, 1.07, 0.08], { r: [0, 0, -36], f: 'rubber' }), box([0.3, 0.012, 0.03, 0.004], hi, [0.91, 1.07, 0.082], { r: [0, 0, -36], f: 'rubber' }),
    ],
    joints: [{ label: 'Open the case', at: [0, 0.02, 0], axis: [1, 0, 0], by: 72 }], view: [-0.4, 0.18],
  };
}

/* ---------- PlayStation Portal stand. 1 = 100 mm. ---------- */
/** A white base on a dark foot with a line of light between, a ribbed channel behind its front lip, and a black fin sweeping up to a hooked head with the charging ledge. Its magnetic plug and its cable lie by it. Empty. */
function portalStand() {
  const W = 'eef0f3', K = '34363d', hi = '4d5058', low = '24262b', foot = (g) => rounded([[-0.44 - g, -0.62 - g, 0.2], [0.44 + g, -0.62 - g, 0.2], [0.84 + g, -0.08, 0.34], [0.88 + g, 0.55 + g, 0.07], [-0.88 - g, 0.55 + g, 0.07], [-0.84 - g, -0.08, 0.34]]);
  // The light goes round the whole foot, one length for each colour.
  const glow = ['d02468', 'c93a9a', 'b85ad8', '9a6cf2', '6a78f6', '4a90f6', '4fb0f4', '62c8f2'], edge = foot(0.004);
  const colour = (x) => glow[min(7, Math.max(0, Math.floor(((x + 0.88) / 1.76) * 8)))];
  const lit = [...edge, edge[0]].flatMap((p, i) => { if (!i) return [p]; const q = edge[i - 1], k = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 0.1); return range(k, (j) => [q[0] + ((p[0] - q[0]) * (j + 1)) / k, q[1] + ((p[1] - q[1]) * (j + 1)) / k]); }), runs = [[lit[0]]];
  lit.slice(1).forEach((p) => { const run = runs.at(-1), q = run.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.02) return; run.push(p); if (colour(p[0]) !== colour(q[0])) runs.push([p]); });
  const lights = runs.filter((l) => l.length > 1).map((l) => tube(l.map(([x, z]) => [x, 0.158, z]), [0.017, 0.017], colour((l[0][0] + l.at(-1)[0]) / 2), { f: 'glow', open: 1 }));
  // The fin, from its foot up: half its width, its front, its back.
  const fin = [[0.32, 0.7, 0.1, -0.56], [0.4, 0.62, 0.075, -0.53], [0.5, 0.49, 0.04, -0.46], [0.62, 0.37, 0.0, -0.39], [0.76, 0.275, -0.05, -0.33], [0.9, 0.22, -0.095, -0.3], [1.04, 0.195, -0.145, -0.29], [1.16, 0.19, -0.185, -0.29]];
  const lean = (Math.atan2(0.285, 0.84) * deg), face = [...fin.map(([y, a]) => [a + 0.012, (y - 0.32) / cos(lean / deg)]), ...fin.map(([y, a]) => [-a - 0.012, (y - 0.32) / cos(lean / deg)]).reverse()];
  return {
    parts: [
      plan(foot(-0.02), 0.12, '3f4249', [0, 0.088, 0], { e: 0.03, f: 'satin' }), ...[[-0.6, 0.36], [0.6, 0.36], [0, -0.42]].map(([x, z]) => cyl([0.12, 0.11, 0.035, 0.008], low, [x, 0.0175, z], { f: 'rubber' })), plan(foot(-0.006), 0.04, 'd9ddf4', [0, 0.158, 0], { e: 0.008 }), ...lights, plan(foot(0), 0.16, W, [0, 0.252, 0], { e: 0.045, f: 'gloss' }),
      // The lip in front; the raised shelf that slopes up to the fin; the channel between, open at both ends, with its ribs.
      ...pose([cut(rounded([[-0.875, 0, 0.03], [0.875, 0, 0.03], [0.84, 0.31, 0.13], [-0.84, 0.31, 0.13]]), 0.13, W, [0, 0, 0], { e: 0.035, f: 'gloss' })], [-4, 0, 0], [0, 0.185, 0.48]),
      ...pose([plan(rounded([[-0.83, 0.27, 0.02], [-0.81, -0.06, 0.12], [-0.62, -0.32, 0.12], [0.62, -0.32, 0.12], [0.81, -0.06, 0.12], [0.83, 0.27, 0.02]]), 0.12, W, [0, 0, 0], { e: 0.03, f: 'gloss' })], [5, 0, 0], [0, 0.34, 0]),
      side(rounded([[0.25, 0.24, 0.02], [0.44, 0.24, 0.02], [0.44, 0.4, 0.01], [0.41, 0.4, 0.01], [0.4, 0.29, 0.02], [0.29, 0.29, 0.02], [0.275, 0.4, 0.01], [0.25, 0.4, 0.01]]), 1.735, low, [0, 0, 0], { e: 0.008, f: 'satin' }), ...range(9, (i) => box([0.045, 0.07, 0.15, 0.012], hi, [-0.72 + i * 0.18, 0.31, 0.345], { f: 'satin' })),
      // The fin and the crisp plate of its front.
      rise(fin.map(([y, a, f, b]) => [y, a, f - 0.03, b, 2.9]), K, { f: 'satin' }), ...pose([cut(face, 0.07, '3d4047', [0, 0, -0.03], { e: 0.022, f: 'satin' })], [-lean, 0, 0], [0, 0.32, 0.1]),
      // Its head: a rest, a hook over it with a short arm at each side, and the ledge with five gold pins in an oval well.
      side(rounded([[-0.2, 0.68], [0.17, 0.86, 0.03], [0.255, 1.0, 0.02], [0.215, 1.03, 0.012], [0.03, 0.965, 0.02], [-0.06, 1.2, 0.02], [-0.22, 1.2, 0.04]]), 0.32, K, [0, 0, 0], { e: 0.016, f: 'satin' }),
      side(rounded([[-0.3, 1.12, 0.03], [-0.07, 1.16, 0.02], [0.0, 1.17, 0.02], [0.015, 1.235, 0.025], [-0.12, 1.275, 0.05], [-0.31, 1.24, 0.04]]), 0.46, '43464e', [0, 0, 0], { e: 0.018, f: 'satin' }), box([0.25, 0.2, 0.014, 0.006], low, [0, 1.075, 0.004], { r: [-21, 0, 0], f: 'satin' }),
      ...pose([plan(oblong(0.24, 0.1, 0.048), 0.02, hi, [0, 0, 0], { e: 0.006, f: 'gloss' }), plan(oblong(0.2, 0.066, 0.032), 0.024, '0a0b0d', [0, 0.001, 0], { e: 0.004, f: 'matte' }), ...range(5, (i) => cyl([0.011, 0.011, 0.03, 0.004], 'dcb45c', [-0.068 + i * 0.034, 0.008, 0], { f: 'metal' }))], [-19, 0, 0], [0, 1.004, 0.122]),
      // The small magnetic plug, and the cable from its back.
      ...pose([box([0.26, 0.1, 0.07, 0.034], hi, [0, 0.05, 0], { f: 'satin' }), box([0.26, 0.05, 0.02, 0.01], 'c9a45c', [0, 0.05, -0.036], { f: 'metal' }), box([0.13, 0.05, 0.1, 0.022], 'd5d8df', [0, 0.05, 0.075], { f: 'metal' }), box([0.1, 0.022, 0.012, 0.008], '15161a', [0, 0.05, 0.122], { f: 'matte' })], [0, 24, 0], [-0.62, 0, 0.92]),
      box([0.15, 0.08, 0.14, 0.03], K, [0, 0.2, -0.66]), tube([[0, 0.2, -0.7], [0.05, 0.17, -0.84], [0.35, 0.04, -0.94], [0.8, 0.03, -0.78], [1.08, 0.03, -0.38], [1.12, 0.03, 0.05]], [0.026, 0.026], hi, { f: 'rubber' }), ...pose([box([0.12, 0.2, 0.065, 0.026], hi, [0, 0, 0]), box([0.08, 0.09, 0.028, 0.012], 'c9ccd4', [0, 0.14, 0], { f: 'metal' })], [90, 0, -3], [1.125, 0.035, 0.14]),
    ],
    view: [-0.45, 0.34],
  };
}

const P = (id) => `g-powera-${id}`;
const WIRED = { black: { c: '34363b', back: '2e3034', edge: '55585f', cap: '484b52', ring: '3b3e44', cross: '43464d', button: '4a4d54', small: '4a4d54', cable: '43464d', post: '1b1c1f', deep: '15161a', well: '15161a' }, white: { c: 'f1f3f7', back: 'c3c9c7', edge: 'e4e8e8', cap: '7d827f', ring: 'a2a6a3', cross: '8a8f8c', button: 'fafbfd', small: 'fafbfd', cable: 'e2e2de', post: '6b706e', deep: '4d5150', well: 'c9cdd0' }, grape: { c: '9a2a97', back: '8c2489', edge: 'b850b4', cap: '3a3c42', ring: '2f3136', cross: '2f3137', button: 'ab3ca7', small: 'ab3ca7', cable: '3f4249', post: 'c060bc', deep: '6b1a69', well: '8a2087', bumper: '2f3137', lip: '43464e' } };
export default {
  [P('1501406-02')]: joyDock(), [P('1510925-01')]: spectra(), [P('1511370-02')]: wired(WIRED.black), [P('1517033-03')]: wired(WIRED.white),
  [P('1515667-01')]: clipPs(), [P('1519066-01')]: clip2(), [P('1526790-01')]: clipCharge(),
  [P('1522651-01')]: slim({ c: '56585c', light: '74767a', dark: '414347', puller: '6b6e75', metal: '8b8f98' }), [P('1522652-01')]: slim({ c: 'b9b7b3', light: 'cfcdc9', dark: 'a19e99', puller: '3a3c42', metal: 'd9dce2' }),
  [P('cphs0625-01')]: ls10({ c: '6cc4ea', hi: '58aed8', pad: '8f86e0', inner: '6f78d8', under: '6f78d8', wire: 'e23a54', disc: '74caee', tip: 'e23a54', seam: '4a86d8', leaves: ['e23a54', 'd9c7bd'] }),
  [P('mqac0322-01')]: hipClip(), [P('mqcs0319-01')]: questBag(), [P('mqpw0320-01')]: questStation(), [P('nsac0006-01')]: films(), [P('nsac0245-01')]: hubSwitch(),
  [P('nsac0555-01')]: joyGrip(), [P('nscs0051-01')]: travelPro(), [P('nscs0152-01')]: crossbody(),
  [P('nsgp0143-01')]: wired(WIRED.grape), [P('nsgp0456-01')]: wireless({ c: '303339', back: '2c2e34', edge: '555961', cap: '484b52', ring: '3f4249', cross: '3f4249', button: '484b53', post: '1b1c1f', deep: '131417' }),
  [P('nshs0531-01')]: earbuds(), [P('nshs0581-01')]: headset2(), [P('psac0388-01')]: hub5({ c: 'eceef1', s: 'c3c7ce', top: 'f6f7f9', slot: '4a4d55', lamps: ['c3b1ff', '3f9bf0'] }), [P('psac0356-01')]: portalFilms(),
  [P('pscs0240-01')]: vrCase(), [P('pscs0500-01')]: padCase(),
  [P('pshs0468-01')]: ls10({ c: 'eceef1', hi: 'cfd3d9', pad: '34363c', inner: '26272c', under: '34363c', wire: 'e4e6ea', tag: '1f56c8', disc: 'f4f5f7', knurl: 'dcdfe4', tip: '34363c', seam: '6d717b', fork: 'dfe2e7', slots: '8b9099' }),
  [P('pshs0482-01')]: ls10({ c: '383a40', hi: '53565f', pad: '313338', inner: '232428', under: '2d2f34', wire: '43464e', tag: '1f56c8', disc: '3e4047', knurl: '4a4d55', tip: '26272c', band: '34363c', fork: '4a4d55', slots: '17181b' }),
  [P('xbac0220-01')]: hub5({ c: '33353b', s: '4a4d55', top: '383a41', slot: '17181b', glint: '3fae4c', under: '3fae4c', lamps: ['d6ccff', '43e08a'] }),
  [P('pspw0358-01')]: portalStand(),
  [P('xbhs0465-01')]: ls10({ c: '1a78e0', hi: '1565c4', pad: '1668d0', inner: '0d4aa4', under: '1460c0', wire: '0f55b4', disc: '1f80ea', knurl: '1668cc', tip: '0d3f8a', seam: '0d4aa4', fork: '3f97f2', slots: '0a326e' }),
  [P('xbhs0466-01')]: ls10({ c: 'f0f1f3', hi: 'd8dbe0', pad: 'b9bbbe', inner: 'a2a7aa', under: 'b0b3b7', wire: '9b9ea4', disc: 'f8f9fa', knurl: 'e2e4e8', tip: '8b8f96', seam: 'c4c7cc', fork: 'e6e8ec', slots: '9b9ea4' }),
};
export { ls10, wireless, zipped, shells, stick, cross, disc, leans, shoulders, plus, oblong, even, front, side, pose, joined, hoop, frond, usbA, dice, spectra, bent, oval, ear, strap, coil, rise, plan, round, cloth };
