/** Xbox-style and retro-style pads, two charging stations, a slim case. Outlines and places measured on the makers' photos; no picture is used, no lettering, no logos. */
import { recolour } from './retro-fighters.mjs';
import { CatmullRomCurve3, Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, ring, rounded, star, tube, turn } from '../kit.mjs';

const { abs, cos, sin, PI, min, sign } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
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
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
/** A soft oval: half sizes, how square. */
const oval = (a, b, n = 2, k = 44) => range(k, (i) => { const t = (i * 2 * PI) / k, q = (v) => sign(v) * abs(v) ** (2 / n); return [r4(a * q(cos(t))), r4(b * q(sin(t)))]; });
/** The same scatter every time. */
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const usbA = (x, y, z, r, c = '34363d', tip = 'c9ccd4') => pose([box([0.13, 0.22, 0.08, 0.022], c, [0, 0, 0]), box([0.105, 0.13, 0.042, 0.006], tip, [0, 0.165, 0], { f: 'metal' }), box([0.022, 0.022, 0.046, 0.003], '3a3c42', [0.024, 0.18, 0], { m: 1 })], r, [x, y, z]);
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
function zipped({ o, d, skin, wall, band, lining, f = 'cloth', dome = 0.07, bandF = 'rubber' }) {
  const half = (s) => [
    cut(o(0), d, band, [0, 0, (s * d) / 2], { h: [o(-wall)], e: 0.01, f: bandF }), cut(o(-0.012), dome, skin, [0, 0, s * (d + dome * 0.28)], { e: dome * 0.48, f }), cut(o(-wall + 0.004), 0.02, lining, [0, 0, s * (d - 0.02)], { e: 0.004, f: 'soft' }),
    cut(o(0.01), 0.022, '1a1b1f', [0, 0, s * 0.013], { h: [o(-wall)], e: 0.005, f: 'matte' }), cut(o(0.012), 0.018, '4a4d55', [0, 0, s * (d * 0.62)], { h: [o(-wall * 0.5)], e: 0.006, f: 'satin' }),
  ];
  return { back: half(-1), lid: half(1) };
}

/* ---------- What the pads share. Standing, face to +z. 1 = 100 mm. ---------- */
/** The smooth line the builder draws through an outline's points (part `cut`, o: 1). */
const dense = (o) => new CatmullRomCurve3(o.map(([x, y]) => new Vector3(x, y, 0)), true, 'centripetal').getPoints(o.length * 7).slice(0, -1).map((p) => [p.x, p.y]);
/** A line pulled inwards by `d`. */
const inset = (l, d) => {
  const n = l.length, way = sign(l.reduce((a, [x, y], i) => a + x * l[(i + 1) % n][1] - l[(i + 1) % n][0] * y, 0));
  return l.map(([x, y], i) => { const [a, b] = [l.at(i - 1), l[(i + 1) % n]], [u, v] = [b[0] - a[0], b[1] - a[1]], k = (way * d) / Math.hypot(u, v); return [r4(x - v * k), r4(y + u * k)]; });
};
const within = (poly, [x, y]) => poly.reduce((on, [a, b], i) => { const [c, d] = poly.at(i - 1); return (b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a ? !on : on; }, false);
/** What of an outline lies inside a four-sided shape whose corners run anticlockwise. */
const clipped = (l, poly) => poly.reduce((left, a, i) => {
  const b = poly[(i + 1) % poly.length], far = ([x, y]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  return left.flatMap((q, k) => { const p = left.at(k - 1), [f, g] = [far(p), far(q)], t = f / (f - g); return [...(f < 0 !== g < 0 ? [[r4(p[0] + (q[0] - p[0]) * t), r4(p[1] + (q[1] - p[1]) * t)]] : []), ...(g >= 0 ? [q] : [])]; });
}, l);
const F = 0.17;
/** A low dome, round seen from the front. */
const dome = ([x, y], r, h, c, z) => turn([[r, 0], [r * 0.995, h * 0.4], [r * 0.95, h * 0.6], [r * 0.82, h * 0.79], [r * 0.6, h * 0.92], [r * 0.32, h * 0.985], [0, h]], c, [x, y, z], { r: FACE, f: 'gloss' });
/** A round button in its dark ring, domed. */
const gem = ([x, y], r, c, rim, z = F) => [cyl([r * 1.16, r * 1.2, 0.024, 0.006], rim, [x, y, z + 0.004], { r: FACE, f: 'satin' }), dome([x, y], r, 0.056, c, z + 0.004)];
/** A long button lying across. */
const pill = ([x, y], w, h, c, rim, z = F) => [cut(oblong(w + 0.018, h + 0.018, (h + 0.018) / 2.02), 0.02, rim, [x, y, z + 0.003], { e: 0.005 }), cut(oblong(w, h, h / 2.02), 0.032, c, [x, y, z + 0.008], { e: 0.01, f: 'gloss' })];
/** The soft hill round a control: `R` wide at its foot, `r` at its rim. */
const hill = ([x, y], R, r, c, h = 0.05) => turn([[R, 0], [R - (R - r) * 0.22, h * 0.14], [R - (R - r) * 0.42, h * 0.4], [r + 0.017, h * 0.8], [r + 0.012, h * 0.95], [r + 0.006, h], [r, h * 0.95], [r - 0.004, h * 0.5], [0, h * 0.5]], c, [x, y, F - 0.008], { r: FACE, f: 'satin' });
/** A stick with a wide dished cap, four small dots on it, in a hill of its own. */
const dishStick = (at, { r, R, hillC, well, post, c, dots, j, h = 0.05 }) => {
  const [x, y] = at, z = F + h * 0.4;
  return [hill(at, R, r * 1.24, hillC, h), cyl([r * 1.16, r * 1.16, 0.01, 0.003], well, [x, y, z], { r: FACE, f: 'matte' }), ...joined([
    turn([[0, 0], [r * 0.86, 0], [r * 0.82, 0.018], [r * 0.7, 0.04], [r * 0.57, 0.066], [r * 0.5, 0.12]], post, [x, y, z], { r: FACE, f: 'satin' }),
    turn([[0, 0], [r * 0.76, 0], [r * 0.9, 0.01], [r, 0.028], [r * 0.99, 0.042], [r * 0.93, 0.05], [r * 0.8, 0.046], [r * 0.5, 0.039], [0, 0.036]], c, [x, y, z + 0.11], { r: FACE, f: 'rubber' }),
    ...[[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b]) => blob([0.0065, 0.0065, 0.006], dots, [x + a * r * 0.56, y + b * r * 0.56, z + 0.153])),
  ], j)];
};
/** A round D-pad: a disc with a cross standing out of it. */
const roundPad = (at, r, { hillC, well, c, hi, R = r * 1.32, h = 0.04 }) => [
  hill(at, R, r * 1.08, hillC, h), cyl([r * 1.02, r * 1.02, 0.012, 0.003], well, [...at, F + h * 0.4], { r: FACE, f: 'matte' }), cyl([r * 0.97, r, 0.05, 0.014], c, [...at, F + h * 0.4 + 0.02], { r: FACE, f: 'satin' }),
  cut(plus(r * 1.86, r * 0.66), 0.03, hi, [...at, F + h * 0.4 + 0.05], { e: 0.013, f: 'satin' }),
];
/** Out of the top, over, and down behind to the plug: `to` is the side it falls on. */
const lead = (y, c, to = -1, boot) => [
  ...(boot ?? [box([0.12, 0.05, 0.09, 0.02], c, [0, y + 0.01, -0.03], { f: 'rubber' }), cyl([0.026, 0.05, 0.12, 0.01], c, [0, y + 0.075, -0.03], { f: 'rubber' })]),
  tube([[0, y + 0.1, -0.03], [0.01 * to, y + 0.24, -0.04], [0.11 * to, y + 0.34, -0.07], [0.24 * to, y + 0.28, -0.14], [0.32 * to, y + 0.08, -0.27], [0.34 * to, 0.76, -0.38], [0.28 * to, 0.44, -0.4], [0.1 * to, 0.22, -0.36], [-0.06 * to, 0.17, -0.3]], [0.023, 0.023], c, { f: 'rubber' }),
];
const plug = (c, to = -1) => usbA(-0.16 * to, 0.175, -0.28, [0, 20 * to, 86 * to], c);

/* ---------- PowerA for Xbox: a glossy crown of bumpers over a plain shell; three small buttons under the round one. ---------- */
/** A trigger seen from the side: flat on top, hooked at its end. */
const trigger = ([x, y, z], c, w = 0.19, turnBy = -13) => [1, -1].flatMap((s) => pose([side(rounded([[0.1, -0.1, 0.02], [0.1, 0.09, 0.05], [-0.06, 0.1, 0.05], [-0.17, 0.02, 0.04], [-0.2, -0.12, 0.03], [-0.13, -0.14, 0.03], [-0.07, -0.05, 0.05]]), w, c, [0, 0, 0], { e: 0.03, f: 'gloss' })], [0, 0, s * turnBy], [s * x, y, z]));
/** Its shell, crown and outline from a photo's points. */
function crowned(P, half, crown, split, c) {
  const o = even(half.map(([x, y]) => P(x, y))), cr = even(crown.map(([x, y]) => P(x, y)));
  const top = P(0, crown[0][1])[1], [sx] = P(split, 0), foot = P(0, half.at(-1)[1])[1];
  return { o, top, parts: [
    ...shells(o, { F, c: c.shell, back: c.back, well: '0d0e10', grip: { p: [0.135, 0.42, 0.17, 2.3, 1.12, 1.2], at: [0.575, 0.46, -0.16], r: [0, 0, 12], edge: c.edge }, screws: [[0.655, 0.13, -0.29], [0.27, 0.86, -0.194], [0.52, 0.8, -0.25], [0.28, 0.37, -0.194]] }),
    cut(cr, 0.2, c.crown, [0, 0, -0.03], { o: 1, e: 0.03, f: 'gloss' }), cut(inset(dense(cr), -0.004), 0.018, c.crownHi, [0, 0, 0.035], { e: 0.006, f: 'gloss' }),
    box([0.008, 0.07, 0.212, 0.002], '0a0b0d', [sx, top - 0.028, -0.03], { m: 1, f: 'matte' }),
    ...trigger([0.47, top - 0.085, -0.17], c.trigger),
    // The headset socket in its foot.
    box([0.13, 0.03, 0.12, 0.014], c.back, [0, foot, 0]), cyl([0.03, 0.03, 0.01, 0.003], '0a0b0d', [0, foot - 0.016, 0], { f: 'matte' }),
  ] };
}
/** Round button, its lamp, and the three small ones. */
const centre = (P, [x, y], [lx, ly], small, r, c) => [
  cyl([r * 1.14, r * 1.18, 0.024, 0.006], c.guideRim, [...P(x, y), F + 0.004], { r: FACE, f: 'gloss' }), dome(P(x, y), r, 0.044, c.guide, F + 0.004), blob([0.0085, 0.0085, 0.008], c.lamp, [...P(lx, ly), F + 0.002], { f: 'glow' }),
  ...small.flatMap(([a, b]) => gem(P(a, b), 0.029, c.small, c.rim)),
];
const HALF = [[500, 283], [640, 284], [720, 292], [780, 312], [815, 335], [850, 385], [878, 470], [905, 550], [928, 640], [944, 710], [949, 780], [942, 830], [918, 866], [880, 882], [838, 876], [805, 850], [775, 800], [745, 755], [712, 722], [672, 711], [600, 709], [500, 708]];
const CROWN = [[500, 258], [690, 258], [745, 265], [788, 283], [815, 312], [826, 344], [800, 380], [700, 400], [500, 400]];
function standard(c, { more = () => [] } = {}) {
  const P = front(500, 882, 0.0017), L = P(266, 430), R = P(614, 573), { o, top, parts } = crowned(P, HALF, CROWN, 612, c), z = F;
  const st = { r: 0.09, collar: c.collar, well: c.well, post: c.post, c: c.stick, top: c.cap };
  return {
    parts: [
      ...parts, hill(L, 0.158, 0.13, c.shell, 0.046), hill(R, 0.158, 0.13, c.shell, 0.046), ...stick(L, z + 0.01, { ...st, j: 0 }), ...stick(R, z + 0.01, { ...st, j: 1 }), ...[L, R].flatMap((at, j) => joined([ring([0.083, 0.008], c.grip, [...at, z + 0.146], { f: 'rubber' })], j)),
      ...cross(P(379, 584), z, 0.235, 0.084, c.cross, { well: c.crossRim, rim: c.crossMid ?? c.cross }), ...centre(P, [500, 358], [500, 417], [[432, 435], [565, 435], [498, 470]], 0.05, c),
      ...[[738, 384], [800, 446], [738, 508], [676, 446]].flatMap((q, i) => [...gem(P(...q), 0.05, c.face, c.rim), ...(c.tint ? [cyl([0.017, 0.017, 0.008, 0.003], c.tint[i % c.tint.length], [...P(...q), z + 0.0605], { r: FACE, f: 'gloss' })] : [])]),
      ...(c.cable ? [...lead(top, c.cable), ...plug(c.cable)] : []), ...more({ P, o }),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}
/** Advantage: two five-sided buttons on its back, a three-way lock by each trigger in its curved slot, a middle button, and fine studs on the grips. */
const advantage = (c) => () => {
  const [rx, ry, rz, n, tx, tz] = [0.135, 0.42, 0.17, 2.3, 1.12, 1.2], studs = range(12, (i) => range(6, (k) => [(k - 2.5 + (i % 2) / 2) * 0.039, -0.27 + i * 0.045])).flat().flatMap(([x, y]) => {
    const up = (y / ry + 1) / 2, wide = rx * (1 + (tx - 1) * up), left = 1 - (abs(x) / wide) ** n - (abs(y) / ry) ** n;
    return left < 0.35 ? [] : [cut([[-0.008, 0], [0, -0.008], [0.008, 0], [0, 0.008]], 0.012, c.edge, [r4(x), r4(y), r4(-rz * (1 + (tz - 1) * up) * left ** (1 / n))], { e: 0.003, f: 'rubber' })];
  });
  const five = rounded([[-0.05, 0.09, 0.012], [-0.05, -0.02, 0.02], [0.0, -0.09, 0.02], [0.055, -0.05, 0.014], [0.05, 0.06, 0.02]]), grip = pose(studs, [0, 0, 12], [0.575, 0.46, -0.16]);
  const slot = [tube(range(7, (i) => { const a = ((48 + i * 14) * PI) / 180; return [r4(0.245 + 0.1 * cos(a)), r4(0.68 + 0.1 * sin(a)), -0.19]; }), [0.021, 0.021], '0e0f12', { f: 'matte' }), blob([0.017, 0.017, 0.026], c.lock, [0.309, 0.757, -0.198], { f: 'gloss' })];
  const button = [cut(five, 0.05, c.paddle ?? c.crown, [0.375, 0.47, -0.225], { e: 0.014, f: 'gloss' }), cut(five.map(([x, y]) => [x * 0.72, y * 0.72]), 0.012, c.paddle ?? c.crownHi, [0.375, 0.47, -0.248], { e: 0.004, f: 'gloss' }), cut(five.map(([x, y]) => [x * 1.12, y * 1.1]), 0.06, c.back, [0.375, 0.47, -0.2], { e: 0.01, f: 'satin' })];
  return [...grip, ...grip.map(twin), ...slot, ...slot.map(twin), ...button, ...button.map(twin), cut(oblong(0.1, 0.075, 0.034), 0.03, c.crownHi, [0, 0.785, -0.192], { e: 0.01, f: 'gloss' })];
};
/** Celestial Purple: a dusky band across the right side, running over the rounded edge in one piece, with stars in it and dust along its sides. */
const comet = (c) => ({ P, o }) => {
  const next = dice(23), line = dense(o), e = F * 0.5, W = (x, y) => P(500 + (x - 502) * 1.141, 283 + (y - 295) * 1.115);
  const [a, b, d, f] = [W(700, 200), W(395, 720), W(610, 720), W(890, 400)];
  // One piece with the shell's own rounded edge, a hair outside it. Along its two long sides that rounding dips under the shell, so it is drawn wider by as much.
  const side = (p, q, k) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [((q[1] - p[1]) / l) * k, (-(q[0] - p[0]) / l) * k]; return [p, q].map(([x, y]) => [x + n[0], y + n[1]]); };
  const [a2, b2] = side(a, b, 0.045), [d2, f2] = side(d, f, 0.05), piece = clipped(inset(line, -0.003), [a2, b2, d2, f2]);
  const flat = inset(line, e + 0.02), far = [P(266, 430), P(614, 573), P(379, 584)], open = (q, r) => within(flat, q) && far.every(([x, y]) => Math.hypot(q[0] - x, q[1] - y) > 0.17 + r);
  const dust = (p, q, out) => range(38, () => { const t = next(), k = next() ** 2 * 0.09, r = 0.003 + next() * 0.009; return [[p[0] + (q[0] - p[0]) * t + out * k, p[1] + (q[1] - p[1]) * t + k * -out * 0.4], r]; }).filter(([v, r]) => open(v, r)).map(([v, r]) => cyl([r, r, 0.008, 0.002], c.band, [...v, F + 0.003], { r: FACE }));
  const spark = (x, y, r, n = 5, k = 0.42, col = c.star) => cut(star(r, r * k, n), 0.01, col, [...W(x, y), F + 0.0085], { e: 0.002, f: 'satin' });
  return [
    cut(piece, F * 1.5, c.band, [0, 0, F * 0.25 + 0.005], { e, f: 'satin' }), ...dust(a, b, -1), ...dust(d, f, 1),
    spark(705, 535, 0.052, 4, 0.2), spark(705, 535, 0.026, 8, 0.3), spark(511, 598, 0.026), spark(577, 604, 0.02), spark(606, 422, 0.022), spark(660, 612, 0.016), spark(688, 318, 0.018), spark(640, 585, 0.012, 4, 0.3), spark(660, 470, 0.012, 4, 0.3),
    spark(438, 625, 0.018, 5, 0.42, c.band),
  ];
};
/** Symmetric: the D-pad high on the left, both sticks low and level. */
function symmetric(c) {
  const P = front(495, 818, 0.00189), z = F, L = P(368, 530), R = P(622, 530);
  const half = [[495, 303], [640, 303], [705, 308], [755, 325], [790, 352], [822, 405], [850, 480], [876, 565], [895, 650], [904, 725], [900, 775], [880, 808], [840, 818], [800, 808], [772, 780], [745, 735], [715, 690], [690, 667], [650, 654], [495, 652]];
  const { top, parts } = crowned(P, half, [[495, 285], [670, 286], [730, 294], [772, 316], [798, 356], [775, 385], [670, 400], [495, 400]], 617, c), st = { r: 0.082, collar: c.collar, well: c.well, post: c.post, c: c.stick, top: c.cap };
  return {
    parts: [
      ...parts, hill(L, 0.146, 0.119, c.shell, 0.044), hill(R, 0.146, 0.119, c.shell, 0.044), ...stick(L, z + 0.008, { ...st, j: 0 }), ...stick(R, z + 0.008, { ...st, j: 1 }), ...[L, R].flatMap((at, j) => joined([ring([0.076, 0.008], c.grip, [...at, z + 0.144], { f: 'rubber' })], j)),
      ...cross(P(275, 425), z, 0.22, 0.08, c.cross, { well: c.crossRim, rim: c.crossMid }), ...centre(P, [495, 357], [495, 405], [[439, 418], [552, 418], [495, 447]], 0.05, c), ...four(P(724, 425), z + 0.018, 0.049, 0.101, c.face, 0.05), ...[[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b]) => { const [x, y] = P(724, 425); return ring([0.05, 0.006], c.rim, [x + a * 0.101, y + b * 0.101, z + 0.002]); }),
      ...lead(top, c.cable, 1), ...plug(c.cable, 1),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}

/* ---------- Pads after older ones. ---------- */
const COLOURS = { y: 'e8a01e', x: '3557c4', b: 'd8262a', a: '86b51f' };
/** DuchesS: peaked shoulders, a great round boss in the middle, buttons in a dark round plate. Black. */
function duchess() {
  const P = front(500, 910, 0.00175), z = F, c = '35373c', K = '131417', hi = '5b5e67', L = P(218, 455), R = P(635, 620), D = P(362, 620);
  const half = [[500, 277], [560, 272], [615, 258], [664, 243], [705, 248], [770, 270], [830, 300], [853, 332], [880, 400], [905, 490], [924, 590], [935, 690], [931, 780], [915, 850], [888, 892], [850, 910], [803, 897], [765, 865], [738, 820], [722, 772], [690, 752], [610, 741], [500, 736]];
  const o = even(half.map(([x, y]) => P(x, y)));
  const seam = (l) => tube(l.map(([x, y]) => [...P(x, y), z + 0.001]), [0.005, 0.005], hi, { m: 1, f: 'satin' });
  return {
    parts: [
      ...shells(o, { F, c, back: '2e3035', well: '0a0b0d', grip: { p: [0.15, 0.36, 0.2, 2.3, 1.1, 1.15], at: [0.6, 0.4, -0.15], r: [0, 0, 9], edge: hi }, screws: [[0.62, 0.2, -0.345], [0.3, 0.85, -0.196], [0, 0.42, -0.194]] }),
      seam([[850, 372], [790, 330], [712, 300], [662, 345], [612, 385], [585, 392]]), ...trigger([0.47, 1.005, -0.17], '3b3d43', 0.22, -18), tube([[0.33, 1.135, -0.03], [0.46, 1.105, -0.03], [0.585, 1.045, -0.03]], [0.026, 0.02], '4a4d55', { m: 1, f: 'gloss' }),
      // The boss: a trench, a rim, a dished black face. Its emblem is left off.
      ring([0.186, 0.008], hi, [...P(500, 445), z], { f: 'satin' }), cyl([0.172, 0.176, 0.03, 0.01], '1d1e22', [...P(500, 445), z + 0.006], { r: FACE, f: 'gloss' }), ring([0.166, 0.006], '6d717b', [...P(500, 445), z + 0.02], { f: 'gloss' }), blob([0.15, 0.15, 0.022], '24262b', [...P(500, 445), z + 0.018], { f: 'gloss' }),
      ...pill(P(502, 332), 0.055, 0.024, 'f6f8fb', K), ...dishStick(L, { r: 0.108, R: 0.172, hillC: c, well: K, post: '26282d', c: '43464d', dots: hi, j: 0 }), ...dishStick(R, { r: 0.108, R: 0.172, hillC: c, well: K, post: '26282d', c: '43464d', dots: hi, j: 1 }), ...roundPad(D, 0.136, { hillC: c, well: K, c: '303238', hi: '464950', R: 0.176 }),
      cyl([0.157, 0.16, 0.014, 0.004], '1b1c20', [...P(771, 457), z + 0.002], { r: FACE, f: 'gloss' }), ring([0.157, 0.004], '4a4d55', [...P(771, 457), z + 0.006]), ...[[771, 380, 'y'], [847, 457, 'b'], [768, 533, 'a'], [695, 457, 'x']].flatMap(([x, y, k]) => gem(P(x, y), 0.054, COLOURS[k], K, z + 0.006)),
      ...gem(P(846, 590), 0.044, '2b2d32', '4a4d55'), ...gem(P(771, 646), 0.041, 'c9cdd4', '1b1c20'), ...gem(P(140, 556), 0.036, '3b3e45', '15161a'), ...gem(P(190, 616), 0.036, '3b3e45', '15161a'), ...pill(P(502, 579), 0.082, 0.042, '3b3e45', '15161a'),
      ...lead(1.1, '464950', 1, [box([0.085, 0.13, 0.07, 0.016], '3b3d43', [0, 1.155, -0.03]), ...range(4, (i) => cyl([0.033 - i * 0.0015, 0.034 - i * 0.0015, 0.014, 0.004], '4a4d55', [0, 1.235 + i * 0.022, -0.03], { f: 'rubber' }))]).map((q) => (q.s === 'tube' ? { ...q, p: q.p.map(([x, y, w], i) => [x, y + (i < 4 ? 0.1 : i < 5 ? 0.04 : 0), w]) } : q)), ...plug('3b3d43', 1), cyl([0.026, 0.026, 0.02, 0.004], '0a0b0d', [0, 0.303, 0.02], { f: 'matte' }),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}
/** Warden S: clear green, so that its inside shows: skins of clear plastic over a dark board, two motors, screw posts, ribs and wires, with lime light in the handles. A lime oval on its brow, long handles, the old console's plug. */
function warden() {
  const P = front(500, 900, 0.00172), z = F, K = '16181a', hi = '4a4f52', L = P(262, 395), R = P(612, 575), D = P(382, 575);
  const half = [[500, 268], [545, 262], [590, 240], [630, 215], [680, 208], [740, 220], [790, 250], [822, 300], [842, 370], [866, 460], [892, 560], [914, 660], [926, 750], [920, 825], [897, 875], [858, 900], [812, 893], [772, 855], [742, 795], [718, 725], [690, 680], [640, 655], [570, 643], [500, 640]];
  const o = even(half.map(([x, y]) => P(x, y))), line = dense(o).filter((_, i) => i % 3 === 0), dark = '16210f', lime = '8fd838', rim = 'b4f25a';
  // The skins: each clear layer lets a little less through, so the plastic has a depth of its own.
  const skin = (g, d, at, e, c) => cut(inset(line, g), d, c, [0, 0, at], { e, f: 'clear' });
  const handle = (k, c) => blob([0.14 * k, 0.42 * k, 0.2 * k, 2.3, 1.1, 1.15], c, [0.585, 0.44, -0.15], { r: [0, 0, 11], m: 1, f: 'clear' });
  const skins = [skin(0, F * 1.5, F * 0.25, F * 0.5, lime), skin(0.012, F * 1.36, F * 0.24, F * 0.45, lime), skin(0.004, F * 1.5, -F * 0.36, F * 0.6, lime), handle(1, rim), handle(0.985, rim), handle(0.93, lime)];
  // Lit from within: a lime core in each handle; behind the board the light is dimmer.
  const grip = clipped(inset(line, 0.05), [P(1000, 1000), P(1000, 560), P(640, 640), P(640, 1000)]), low = clipped(inset(line, 0.045), [P(0, 652), P(1000, 652), P(1000, 0), P(0, 0)]);
  const board = clipped(inset(line, 0.1), [P(170, 640), P(830, 640), P(830, 200), P(170, 200)]);
  const post = (x, y) => { const [a, b] = P(x, y); return [1, -1].flatMap((s) => [cyl([0.036, 0.04, 0.12, 0.008], '3c5a1e', [a, b, s * 0.07 + (s < 0 ? -0.03 : 0)], { r: FACE }), cyl([0.017, 0.017, 0.012, 0.003], 'c4ccd2', [a, b, s > 0 ? 0.134 : -0.164], { r: FACE, f: 'metal' })]); };
  const motor = (s) => pose([cyl([0.088, 0.088, 0.17, 0.012], '23271f', [0, 0, 0], { r: [0, 0, 90], f: 'satin' }), ...[-0.055, 0.055].map((x) => cyl([0.094, 0.094, 0.022, 0.004], '8d959c', [x, 0, 0], { r: [0, 0, 90], f: 'metal' })), box([0.24, 0.03, 0.22, 0.008], dark, [0, -0.095, 0]), box([0.24, 0.03, 0.22, 0.008], dark, [0, 0.095, 0])], [0, 0, s * 9], [s * 0.565, 0.55, -0.02]);
  const wire = (l, c) => tube(l.map(([x, y, w]) => [...P(x, y), w]), [0.009, 0.009], c, { f: 'rubber' });
  return {
    parts: [
      cut(low, 0.03, '3f6a1c', [0, 0, -0.03], { e: 0.01, f: 'satin' }), cut(board, 0.03, dark, [0, 0, 0.03], { e: 0.006, f: 'satin' }), cut(board.map(([x, y]) => [x * 0.9, y * 0.86 + 0.12]), 0.03, '1a2614', [0, 0, -0.082], { e: 0.006, f: 'satin' }),
      cut(grip, 0.06, '78c824', [0, 0, -0.03], { e: 0.02, f: 'glow' }), cut(grip.map(([x, y]) => [-x, y]).reverse(), 0.06, '78c824', [0, 0, -0.03], { e: 0.02, f: 'glow' }), blob([0.075, 0.27, 0.1, 2.2], '78c824', [0.605, 0.31, -0.16], { r: [0, 0, 11], m: 1, f: 'glow' }),
      ...motor(1), ...motor(-1), ...[[660, 262], [340, 262], [868, 812], [132, 812], [500, 606]].flatMap(([x, y]) => post(x, y)),
      // Ribs of the frame, chips and sockets on both faces of the board, wires to the motors.
      ...[[640, 300, 40], [360, 300, -40], [850, 720, -12], [150, 720, 12]].map(([x, y, a]) => box([0.012, 0.16, 0.2, 0.003], '3c5a1e', [...P(x, y), -0.02], { r: [0, 0, a] })),
      ...[[575, 480, 0.09, 0.06], [440, 500, 0.06, 0.05], [600, 320, 0.05, 0.08], [400, 330, 0.07, 0.05]].flatMap(([x, y, w, h]) => [box([w, h, 0.03, 0.005], '0d0f10', [...P(x, y), 0.055]), box([w * 1.3, h, 0.03, 0.005], '0d0f10', [...P(1000 - x, y + 20), -0.108])]), ...range(5, (i) => box([0.016, 0.05, 0.02, 0.003], 'c9b05a', [-0.08 + i * 0.04, 0.72, -0.102], { f: 'metal' })),
      wire([[560, 520, 0.06], [680, 640, 0.075], [780, 640, 0.09], [826, 600, 0.07]], 'c8402e'), wire([[545, 520, 0.06], [670, 655, 0.07], [775, 660, 0.09], [822, 620, 0.07]], '15171a'), wire([[440, 520, 0.06], [320, 640, 0.075], [220, 640, 0.09], [174, 600, 0.07]], 'c8402e'), wire([[600, 500, -0.1], [700, 560, -0.13], [780, 600, -0.13], [826, 610, -0.1]], 'c8402e'), wire([[400, 500, -0.1], [300, 560, -0.13], [220, 600, -0.13], [174, 610, -0.1]], '15171a'),
      ...skins,
      // The seam all round catches the light, as clear plastic does along its edge.
      cut(inset(line, -0.005), 0.014, 'a8e650', [0, 0, 0.0], { e: 0.005, f: 'glow', h: [inset(line, 0.006)] }),
      // The jewel. Its emblem is left off.
      cut(oval(0.145, 0.128), 0.03, '33521a', [...P(500, 395), z + 0.004], { e: 0.01, f: 'gloss' }), blob([0.13, 0.113, 0.045], 'a4dc3c', [...P(500, 395), z + 0.012], { f: 'gloss' }),
      ...dishStick(L, { r: 0.09, R: 0.142, hillC: '35502a', well: K, post: '1d1f22', c: '34373b', dots: hi, j: 0 }), ...dishStick(R, { r: 0.09, R: 0.142, hillC: '35502a', well: K, post: '1d1f22', c: '34373b', dots: hi, j: 1 }), ...roundPad(D, 0.118, { hillC: '35502a', well: K, c: '2a2d30', hi: '41454a', R: 0.15 }),
      ...[[738, 322, 'e8862a'], [806, 390, 'd8262a'], [738, 458, '3fae3c'], [670, 390, '4a86d8']].flatMap(([x, y, c]) => gem(P(x, y), 0.048, c, '2a4018')),
      ...gem(P(806, 520), 0.036, '26282c', '33521a'), ...gem(P(738, 578), 0.036, 'b9c2b4', '33521a'), ...gem(P(192, 520), 0.028, '34373b', '33521a'), ...gem(P(236, 590), 0.028, '34373b', '33521a'),
      ...trigger([0.44, 1.03, -0.17], '6fb026', 0.2, -16),
      // Its lead, and the wide plug with a metal shroud.
      ...lead(1.085, '34373b'), ...range(4, (i) => cyl([0.03, 0.03, 0.016, 0.004], '464b4f', [0.03 + i * 0.026, 0.172, -0.308 + i * 0.008], { r: [0, 0, 90], f: 'rubber' })),
      ...pose([box([0.19, 0.19, 0.12, 0.022], '34373b', [0, 0, 0]), box([0.15, 0.1, 0.1, 0.016], '2b2e32', [0, 0.13, 0]), cut(oblong(0.12, 0.13, 0.012, [0, 0]), 0.064, 'b4b9c2', [0, 0.22, 0], { e: 0.008, f: 'metal' }), box([0.096, 0.02, 0.04, 0.004], '0a0b0d', [0, 0.28, 0], { f: 'matte' })], [0, -20, -86], [0.21, 0.172, -0.27]),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}
/** Xenon: a dip between two humps, wide low handles joined by one long arch, grey sticks on white hills. */
function xenon() {
  const P = front(511, 900, 0.00184), z = F, W = 'f0f1f4', G = '7b7f86', K = '1b1c20', L = P(263, 459), R = P(633, 607), D = P(384, 608);
  const half = [[511, 367], [570, 362], [620, 346], [665, 323], [705, 314], [755, 317], [803, 332], [829, 356], [848, 392], [872, 460], [896, 545], [914, 635], [926, 735], [926, 806], [914, 858], [886, 890], [848, 900], [810, 886], [778, 850], [750, 812], [700, 775], [650, 752], [590, 740], [511, 738]];
  const o = even(half.map(([x, y]) => P(x, y)));
  return {
    parts: [
      ...shells(o, { F, c: W, back: 'dcdfe4', well: '6d717b', grip: { p: [0.15, 0.37, 0.18, 2.3, 1.08, 1.15], at: [0.57, 0.38, -0.15], r: [0, 0, 12], edge: 'c3c7ce' }, screws: [[0.63, 0.12, -0.3], [0.48, 0.7, -0.292], [0.2, 0.86, -0.194], [0, 0.44, -0.194]] }),
      // Two ridges and the socket's housing down the back; the shoulders and the narrow triggers.
      tube([[0.3, 0.98, -0.13], [0.27, 0.8, -0.17], [0.25, 0.6, -0.175], [0.27, 0.44, -0.15]], [0.05, 0.04], 'dcdfe4', { m: 1 }), blob([0.1, 0.17, 0.09, 2.4], 'e6e8ec', [0, 0.85, -0.15]), blob([0.17, 0.08, 0.11, 3], 'f6f7f9', [0.42, 0.995, -0.08], { r: [0, 0, -9], m: 1, f: 'gloss' }), box([0.09, 0.24, 0.13, 0.035], 'f6f7f9', [0.43, 1.0, -0.24], { r: [30, 0, 0], m: 1, f: 'gloss' }),
      ...dishStick(L, { r: 0.1, R: 0.158, hillC: W, well: K, post: '6d7178', c: G, dots: 'a5a9b0', j: 0, h: 0.07 }), ...dishStick(R, { r: 0.1, R: 0.158, hillC: W, well: K, post: '6d7178', c: G, dots: 'a5a9b0', j: 1, h: 0.07 }), ...roundPad(D, 0.132, { hillC: W, well: K, c: '70747b', hi: '868a92', R: 0.17, h: 0.055 }),
      // The round button, silver in a ring of four faint lights. Its emblem is left off.
      cyl([0.086, 0.09, 0.024, 0.006], 'c3c7ce', [...P(513, 470), z + 0.002], { r: FACE, f: 'gloss' }), ...range(4, (i) => ({ ...ring([0.08, 0.006, 76], i ? 'b9c2cf' : '8fd62e', [...P(513, 470), z + 0.014], { f: i ? 'satin' : 'glow' }), r: [0, 0, 97 + i * 90] })), dome(P(513, 470), 0.072, 0.044, 'dfe3e8', z + 0.004),
      ...pill(P(513, 410), 0.05, 0.01, K, 'd5d8df'), ...pill(P(420, 470), 0.082, 0.064, K, 'c9ccd4'), ...pill(P(605, 470), 0.082, 0.064, K, 'c9ccd4'), ...pill(P(512, 553), 0.082, 0.052, K, 'c9ccd4'),
      ...[[755, 399, 'y'], [821, 464, 'b'], [757, 529, 'a'], [691, 464, 'x']].flatMap(([x, y, k]) => gem(P(x, y), 0.05, COLOURS[k], K)),
      ...lead(0.975, 'e6e8ec', -1, [box([0.09, 0.055, 0.08, 0.014], 'd5d8df', [0, 1.0, -0.03]), ...range(4, (i) => cyl([0.032 - i * 0.001, 0.033 - i * 0.001, 0.014, 0.004], 'cfd3d9', [0, 1.037 + i * 0.021, -0.03], { f: 'rubber' }))]), ...plug('d5d8df'), box([0.14, 0.02, 0.06, 0.008], 'a5a9b0', [0, 0.3, 0]),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.16],
  };
}
/** StrikerDC: one stick high on the left, a big cross in a round dish, a three-cornered start button, four lamps in a column. No lead. */
function striker() {
  const P = front(498, 822, 0.00173), z = F, C = 'd6d5d3', S = 'bdbcb9', L = P(260, 342), D = P(362, 485), tri = rounded([[-0.058, -0.046, 0.016], [0.058, -0.046, 0.016], [0, 0.056, 0.02]]);
  const half = [[498, 213], [600, 211], [648, 203], [690, 200], [740, 209], [792, 232], [832, 268], [857, 312], [881, 372], [906, 452], [925, 540], [937, 635], [940, 725], [927, 780], [901, 811], [862, 822], [824, 811], [795, 775], [765, 726], [731, 667], [703, 620], [672, 601], [620, 595], [498, 594]];
  const o = even(half.map(([x, y]) => P(x, y)));
  return {
    parts: [
      ...shells(o, { F, c: C, back: 'b2b1af', well: '3a3a3c', grip: { p: [0.14, 0.4, 0.17, 2.3, 1.12, 1.2], at: [0.575, 0.45, -0.155], r: [0, 0, 13], edge: '959492' }, screws: [[0.625, 0.14, -0.3], [0.17, 0.96, -0.194]] }),
      tube([[230, 262], [330, 240], [498, 234], [666, 240], [766, 262]].map(([x, y]) => [...P(x, y), z - 0.002]), [0.0055, 0.0055], 'b2b1af'),
      ...trigger([0.47, 0.96, -0.17], 'c4c3c0', 0.24, -20), tube([[0.3, 1.075, -0.07], [0.42, 1.06, -0.08], [0.54, 0.985, -0.09]], [0.036, 0.028], S, { m: 1, f: 'gloss' }),
      hill(L, 0.17, 0.144, C, 0.05), ...stick(L, z + 0.014, { r: 0.1, collar: S, well: '5b5956', post: S, c: 'c3c2bf', top: 'dedddb', j: 0 }), ring([0.142, 0.012], 'c3c2bf', [...D, z - 0.002]), cyl([0.134, 0.134, 0.01, 0.004], 'cbcac7', [...D, z], { r: FACE }), ...cross(D, z + 0.002, 0.262, 0.092, 'dad9d7', { well: '5b5956', rim: 'c3c2bf' }),
      ...[[399, 301], [596, 301]].flatMap(([x, y]) => pill([0, 0], 0.092, 0.046, 'c3c2bf', '8c8b89', 0).map((q) => ({ ...q, at: [...P(x, y), z + q.at[2]], r: [0, 0, 90] }))),
      cut(tri.map(([x, y]) => [x * 1.13, y * 1.13]), 0.016, '8c8b89', [...P(498, 415), z + 0.002], { e: 0.004 }), cut(tri, 0.04, 'c9c8c5', [...P(498, 415), z + 0.01], { e: 0.012, f: 'satin' }), ...range(4, (i) => blob([0.0085, 0.0085, 0.008], i ? '55534f' : 'ff8a2a', [...P(498, 469 + i * 18.5), z + 0.002], { f: i ? 'satin' : 'glow' })),
      ...[[748, 300, '6cc9a4'], [807, 357, '3a74c4'], [751, 412, 'dc4a48'], [692, 354, 'f0cd3c']].flatMap(([x, y, c]) => gem(P(x, y), 0.052, c, '999896')), box([0.12, 0.02, 0.05, 0.02], '26272b', [0, 1.053, -0.04]), box([0.17, 0.016, 0.08, 0.02], S, [0, 1.05, -0.04]),
    ],
    joints: leans([L, z]), view: [-0.35, 0.16],
  };
}
/** Saturn-style pad: a low bean with a raised face, a round D-pad in its dish, three small buttons over three large on a slant. Its two receivers stand before it. */
function saturn() {
  const P = front(592, 903, 0.00201), z = 0.13, c = '34363c', K = '101114', hi = '565962', D = P(394, 668), T = 0.13;
  const half = [[592, 513], [640, 509], [690, 497], [738, 488], [790, 488], [838, 508], [879, 546], [914, 600], [940, 662], [957, 730], [963, 792], [954, 848], [930, 886], [893, 903], [850, 896], [810, 872], [768, 844], [712, 815], [652, 801], [592, 797]];
  const face = [[592, 536], [690, 533], [770, 540], [835, 566], [890, 612], [921, 672], [929, 735], [915, 790], [880, 830], [830, 850], [775, 822], [712, 792], [652, 779], [592, 775]];
  const o = even(half.map(([x, y]) => P(x, y))), f = even(face.map(([x, y]) => P(x, y)));
  const key = ([x, y], r) => [cyl([r * 1.17, r * 1.2, 0.02, 0.005], K, [x, y, z + 0.006], { r: FACE, f: 'matte' }), ring([r * 1.15, 0.005], hi, [x, y, z + 0.012]), cyl([r * 0.93, r, 0.06, 0.018], '44474f', [x, y, z + 0.03], { r: FACE, f: 'gloss' }), blob([r * 0.7, r * 0.7, 0.008], '4e515a', [x, y, z + 0.058], { f: 'gloss' })];
  const metal = 'c9ccd4';
  return {
    parts: [
      cut(o, T * 1.5, c, [0, 0, T * 0.2], { o: 1, e: 0.07, f: 'satin' }), cut(o.map(([x, y]) => [x * 0.997, y * 0.997 + 0.001]), T * 1.5, '2e3035', [0, 0, -T * 0.4], { o: 1, e: 0.085, f: 'satin' }), blob([0.17, 0.25, 0.14, 2.3], '2e3035', [0.56, 0.27, -0.09], { r: [0, 0, 18], m: 1 }),
      cut(f, 0.03, '3a3c43', [0, 0, z - 0.012], { o: 1, e: 0.01, f: 'satin' }), tube([...f, f[0]].map(([x, y]) => [x, y, z - 0.002]), [0.0045, 0.0045], hi),
      // The D-pad: a wide dish, a disc in it, a cross and a small knob on the disc.
      hill(D, 0.206, 0.174, c, 0.034), cyl([0.168, 0.168, 0.012, 0.003], K, [...D, z + 0.004], { r: FACE, f: 'matte' }), cyl([0.142, 0.152, 0.04, 0.012], '3a3c43', [...D, z + 0.024], { r: FACE, f: 'satin' }), cut(plus(0.27, 0.094), 0.036, '4a4d55', [...D, z + 0.05], { e: 0.014, f: 'satin' }), ring([0.026, 0.005], '6d717b', [...D, z + 0.068]), blob([0.019, 0.019, 0.014], '5b5e67', [...D, z + 0.068], { f: 'gloss' }),
      ...[[698, 678], [760, 635], [827, 608]].flatMap(([x, y]) => key(P(x, y), 0.05)), ...[[723, 760], [796, 712], [877, 681]].flatMap(([x, y]) => key(P(x, y), 0.067)),
      cut(oval(0.078, 0.036), 0.02, K, [...P(590, 758), z + 0.004], { e: 0.005 }), cut(oval(0.064, 0.025), 0.034, '4e515a', [...P(590, 758), z + 0.012], { e: 0.01, f: 'gloss' }), ...[[547, 678], [632, 678]].flatMap(([x, y]) => gem(P(x, y), 0.021, '4e515a', K, z)), blob([0.009, 0.009, 0.008], 'ff5a3a', [...P(590, 700), z + 0.004], { f: 'glow' }),
      // Shoulder buttons; screws and the seam behind.
      tube([[0.2, 0.83, -0.05], [0.36, 0.855, -0.05], [0.5, 0.8, -0.06], [0.6, 0.71, -0.07]], [0.045, 0.034], '464950', { m: 1, f: 'gloss' }), box([0.11, 0.018, 0.05, 0.02], '08090b', [0, 0.786, -0.02]), ...[[0.56, 0.2, -0.231], [-0.56, 0.2, -0.231], [0.3, 0.66, -0.15], [-0.3, 0.66, -0.15], [0, 0.34, -0.15]].flatMap(([x, y, w]) => [cyl([0.024, 0.024, 0.02, 0.004], '0a0b0d', [x, y, w], { r: FACE, f: 'matte' }), ring([0.025, 0.005], hi, [x, y, w - 0.006])]),
      // The two receivers: one for the old console with its wide plug, one for USB.
      ...pose([box([0.3, 0.1, 0.24, 0.03], '3a3c43', [0, 0.05, 0]), box([0.24, 0.07, 0.15, 0.01], metal, [0, 0.05, 0.17], { f: 'metal' }), box([0.2, 0.034, 0.156, 0.004], '15161a', [0, 0.05, 0.172], { f: 'matte' }), cyl([0.032, 0.034, 0.014, 0.004], '7b7f86', [0, 0.103, -0.03], { f: 'gloss' }), blob([0.01, 0.006, 0.01], 'ff5a3a', [0.08, 0.101, -0.03], { f: 'glow' })], [0, -24, 0], [-0.3, 0, 0.5]),
      ...pose([box([0.17, 0.075, 0.26, 0.022], '3a3c43', [0, 0.0375, 0]), box([0.12, 0.045, 0.14, 0.006], metal, [0, 0.0375, 0.18], { f: 'metal' }), box([0.024, 0.049, 0.024, 0.003], '3a3c42', [0.028, 0.0375, 0.19], { m: 1 }), blob([0.01, 0.006, 0.01], 'ff5a3a', [0, 0.076, -0.06], { f: 'glow' })], [0, 26, 0], [0.32, 0, 0.5]),
    ],
    view: [-0.35, 0.24],
  };
}

/* ---------- Duo charging station. 1 = 100 mm. The base, its wall plug, two batteries, four doors; the controllers are not in the box. ---------- */
function duo(c) {
  const W = 0.84;
  const way = [[1.24, 0], [1.46, 0.46], [1.38, 0.6], [0.72, 0.68], [0.6, 0.74], [0.44, 1.02], [0.36, 1.07], [0.06, 1.12], [-0.02, 1.07], [-0.1, 0.62], [-0.16, 0.58], [-0.76, 0.68], [-0.88, 0.74], [-1.04, 1.02], [-1.12, 1.07], [-1.42, 1.12], [-1.5, 1.07], [-1.44, 0.12], [-1.38, 0], [-1.0, 0], [-0.9, 0.09], [0.7, 0.09], [0.8, 0]];
  const curve = rounded(way.map(([z, y]) => [z, y, 0.03]));
  const holes = [rounded([[0.86, 0.2, 0.03], [0.06, 0.2, 0.04], [0.02, 0.5, 0.05], [0.3, 0.5, 0.06]]), rounded([[-0.6, 0.2, 0.03], [-1.28, 0.2, 0.04], [-1.32, 0.5, 0.05], [-1.06, 0.5, 0.06]])];
  /** A seat: the tray, the raised pad for the battery with three gold pins, the hollow in the block above it. */
  const seat = (z) => pose([
    box([0.6, 0.03, 0.62, 0.014], c.tray, [0, 0.0, -0.02], { f: 'satin' }), box([0.44, 0.045, 0.42, 0.016], c.c, [0, 0.008, -0.04], { f: 'satin' }), box([0.2, 0.012, 0.13, 0.005], '15161a', [0, 0.031, -0.07], { f: 'matte' }), ...range(3, (i) => cyl([0.014, 0.016, 0.05, 0.005], 'dcb45c', [-0.05 + i * 0.05, 0.045, -0.07], { f: 'metal' })), box([0.07, 0.03, 0.1, 0.012], c.hi, [0.24, 0.022, 0.14], { m: 1 }),
  ], [7, 0, 0], [0, 0.655, z]).concat(pose([box([0.5, 0.24, 0.03, 0.012], c.tray, [0, 0, 0], { f: 'satin' }), box([0.3, 0.1, 0.05, 0.016], c.c, [0, 0.05, 0.0], { f: 'satin' }), box([0.09, 0.05, 0.06, 0.01], c.hi, [0.15, -0.05, 0.004], { m: 1 })], [-30, 0, 0], [0, 0.89, z - 0.53]));
  const fin = (z, y) => pose([cut(rounded([[-0.25, 0, 0.02], [0.25, 0, 0.02], [0.15, 0.36, 0.04], [-0.15, 0.36, 0.04]]), 0.06, c.c, [0, 0, 0], { e: 0.02, f: 'satin' }), cut(rounded([[-0.2, 0.02], [0.2, 0.02], [0.13, 0.31, 0.03], [-0.13, 0.31, 0.03]]), 0.012, c.hi, [0, 0, -0.029], { e: 0.004, f: 'satin' })], [-14, 0, 0], [0, y, z]);
  const base = [
    side(curve, W, c.c, [0, 0, 0], { e: 0.035, f: 'satin', h: holes }), box([0.1, 0.05, 0.2, 0.012], '15161a', [0.3, 0.004, 1.06], { m: 1, f: 'rubber' }), ...seat(1.08), ...seat(-0.4), ...fin(1.425, 0.5),
    ...[-1, 1].map((s) => pose([box([0.052, 0.026, 0.014, 0.006], c.lamp, [s * 0.042, 0.1, 0.034], { f: 'glow' })], [-14, 0, 0], [0, 0.5, 1.425])).flat(),
    // Bright lines along both edges, so that the steps are seen.
    ...[1, -1].flatMap((s) => { const l = inset(curve, 0.012).filter(([z, y], i) => i % 2 === 0 && y > 0.44 && z < 1.47); return [tube(l.map(([z, y]) => [s * (W / 2 - 0.011), y, z]), [0.008, 0.008], c.edge, { f: 'satin' })]; }), box([0.14, 0.07, 0.02, 0.02], '08090b', [0, 0.3, -1.462]),
  ];
  const battery = (r, at) => pose([box([0.52, 0.16, 0.27, 0.05], '303238', [0, 0.08, 0], { f: 'satin' }), box([0.2, 0.03, 0.16, 0.01], '464950', [0, 0.165, 0]), box([0.06, 0.012, 0.05, 0.004], 'dcb45c', [0, 0.181, 0], { f: 'metal' }), box([0.055, 0.06, 0.014, 0.004], 'e2e5ea', [0.19, 0.07, 0.134], { m: 1, f: 'metal' }), box([0.5, 0.012, 0.276, 0.004], '565962', [0, 0.09, 0])], r, at);
  /** A door: a bent plate, a raised middle with a window for the contacts, a tongue on its edge. `old`: the earlier pad's, straighter and longer. */
  const door = (r, at, old) => {
    const w = old ? 0.72 : 0.66, bow = old ? [[-0.2, 0.05], [-0.14, 0.11], [0.0, 0.125], [0.22, 0.04]] : [[-0.2, 0.0], [-0.17, 0.09], [-0.04, 0.13], [0.22, 0.05]];
    const l = new CatmullRomCurve3(bow.map(([z, y]) => new Vector3(z, y, 0)), false, 'centripetal').getPoints(16).map((p) => [r4(p.x), r4(p.y)]);
    const plate = (k, up) => { const m = k ? l.slice(5, 14) : l; return [...m.map(([z, y]) => [z, y + up]), ...m.map(([z, y]) => [z, y + up - 0.035]).reverse()]; };
    return pose([side(plate(0, 0), w, c.door, [0, 0, 0], { e: 0.01, f: 'satin' }), side(plate(1, 0.018), old ? 0.3 : 0.26, c.hi, [0, 0, 0], { e: 0.008, f: 'satin' }), pose([box([0.11, 0.016, 0.07, 0.006], '0c0d10', [0, 0, 0], { f: 'matte' })], [8, 0, 0], [0, 0.138, 0.0]), box([0.09, 0.03, 0.07, 0.01], c.door, [0, 0.022, 0.235])].flat(), r, at);
  };
  const coil = tube(range(25, (i) => { const a = (i / 24) * 2 * PI * 4, r = 0.17 + 0.03 * sin(i * 1.7); return [1.82 + r * cos(a), 0.03 + i * 0.0075, 0.2 + r * 0.8 * sin(a)]; }), [0.02, 0.02], c.wire, { f: 'rubber' });
  const wall = pose([box([0.5, 0.42, 0.42, 0.03], c.c, [0, 0.21, 0], { f: 'satin' }), box([0.51, 0.014, 0.43, 0.005], c.edge, [0, 0.33, 0]), box([0.34, 0.03, 0.26, 0.012], c.hi, [0, 0.425, 0]), box([0.018, 0.24, 0.085, 0.006], 'd5d8df', [0.065, 0.54, 0], { m: 1, f: 'metal' })], [0, 22, 0], [1.62, 0, -0.42]);
  return {
    parts: [
      ...pose(base, [0, -50, 0], [0, 0, 0]), ...wall, coil, tube([[1.82, 0.2, 0.05], [1.79, 0.19, -0.05], [1.74, 0.15, -0.16], [1.7, 0.12, -0.24]], [0.02, 0.02], c.wire, { f: 'rubber' }),
      ...battery([0, 40, 0], [-0.36, 0, 1.33]), ...battery([0, 34, 0], [0.02, 0, 1.78]), ...door([0, 40, 0], [0.26, 0.0, 0.84], 1), ...door([0, 40, 0], [0.88, 0.0, 0.32], 1), ...door([0, 40, 0], [0.62, 0.0, 1.32]), ...door([0, 40, 0], [1.22, 0.0, 0.82]),
    ],
    view: [0.1, 0.42],
  };
}

/* ---------- Slim case for the Switch 2. 1 = 100 mm. ---------- */
/** Slate tweed over a black band, red stitches all round, a low black grip along its head, a long pull at its side. The emblem is left off. */
function slim2() {
  const [w, h, d] = [2.92, 1.36, 0.13], o = (g) => oblong(w + g * 2, h + g * 2, 0.4 + g, [0, h / 2]), next = dice(59), skin = '5d646b', K = '24262b';
  const { back, lid } = zipped({ o, d, skin, wall: 0.05, band: '2b2d32', lining: '2a2c31' });
  const weave = (s) => range(240, (i) => { const x = (next() - 0.5) * (w - 0.5), y = h / 2 + (next() - 0.5) * (h - 0.16), l = 0.012 + next() * 0.045, a = 0.003, up = i % 3 === 0; const q = up ? [[-a, -l * 0.6], [a, -l * 0.6], [a, l * 0.6], [-a, l * 0.6]] : [[-l, -a], [l, -a], [l, a], [-l, a]]; return cut(q, 0.004, i % 2 ? '737b83' : '4c5259', [r4(x), r4(y), s * (d + 0.0555)], { e: 0.001, f: 'matte' }); });
  // Stitches: short red dashes along the zip's edge, all the way round but under the grip.
  const line = o(0.014), stitches = (s) => {
    const at = [...line, line[0]], out = []; let left = 0;
    for (let i = 1; i < at.length; i++) { const [a, b] = [at[i - 1], at[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = left; t < l; t += 0.055) { const x = a[0] + ((b[0] - a[0]) * t) / l, y = a[1] + ((b[1] - a[1]) * t) / l; if (!(y > h - 0.05 && abs(x) < 0.95)) out.push(cut([[-0.017, -0.006], [0.017, -0.006], [0.017, 0.006], [-0.017, 0.006]], 0.012, 'e2392f', [r4(x), r4(y), s * 0.036], { e: 0.003, r: [0, 0, (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / PI], f: 'matte' })); left = t + 0.055 - l; } if (l < 0.0001) left = 0; left = max0(left); }
    return out;
  };
  const inside = [cut(o(-0.07), 0.02, '33363c', [0, 0, -0.05], { e: 0.005, f: 'soft' }), box([2.3, 0.7, 0.03, 0.012], '3a3d44', [0, 0.62, -0.03], { f: 'cloth' }), ...range(5, (i) => box([0.34, 0.26, 0.02, 0.01], '4d5058', [-0.84 + i * 0.42, 0.72, -0.008], { f: 'soft' }))];
  return {
    parts: [
      ...back, ...weave(-1), ...stitches(-1), ...inside, ...joined([...lid, ...weave(1), ...stitches(1)], 0),
      side(rounded([[-d - 0.02, h - 0.02, 0.02], [d + 0.02, h - 0.02, 0.02], [d + 0.02, h + 0.026, 0.03], [-d - 0.02, h + 0.026, 0.03]]), 1.9, K, [0, 0, 0], { e: 0.012, f: 'cloth' }), tube([[-0.86, h + 0.02, 0], [-0.7, h + 0.05, 0], [0, h + 0.062, 0], [0.7, h + 0.05, 0], [0.86, h + 0.02, 0]], [0.026, 0.026], '34363c', { w: 3.4, f: 'rubber' }), box([0.012, 0.056, 0.31, 0.004], 'e2392f', [0.9, h + 0.002, 0], { m: 1, f: 'matte' }),
      box([0.05, 0.11, 0.075, 0.014], '4d5058', [w / 2 + 0.024, 0.98, 0], { f: 'metal' }), ring([0.036, 0.01], '6d717b', [w / 2 + 0.052, 0.91, 0], { r: [0, 90, 0], f: 'metal' }), box([0.03, 0.32, 0.09, 0.014], '3f4249', [w / 2 + 0.055, 0.73, 0], { r: [0, 0, 3], f: 'rubber' }), box([0.034, 0.22, 0.05, 0.01], '565962', [w / 2 + 0.056, 0.72, 0], { r: [0, 0, 3], f: 'rubber' }),
    ],
    joints: [{ label: 'Open the case', at: [0, h, 0], axis: [-1, 0, 0], by: 72 }], view: [-0.4, 0.2],
  };
}
const max0 = (v) => (v > 0 ? v : 0);

/** Small flat rounds, dots and thin rings as cut shapes: a tenth of the triangles, the same to the eye. */
const circle = (r, n) => range(n, (i) => [r4(r * cos((i / n) * 2 * PI)), r4(r * sin((i / n) * 2 * PI))]);
const lighter = (q) => {
  const { p, ...o } = q, flat = q.r?.[0] === 90 && !q.r[1] && !q.r[2], n = (r) => (r > 0.03 ? 24 : r > 0.0125 ? 18 : 8);
  if (q.s === 'cyl' && flat && p[1] <= 0.066) return { ...o, s: 'cut', r: undefined, p: circle(p[1], n(p[1])), d: p[2], e: min(p[3] ?? 0.01, p[2] / 2.2, p[1] / 2) };
  if (q.s === 'blob' && !q.r && p[0] === p[1] && p[0] <= 0.02) return { ...o, s: 'cut', p: circle(p[0], n(p[0])), d: p[2] * 2, e: min(p[2] * 0.9, p[0] * 0.8) };
  if (q.s === 'ring' && !q.r && !p[2] && p[0] <= 0.09) return { ...o, s: 'cut', p: circle(p[0] + p[1], 26), h: [circle(p[0] - p[1], 26)], d: p[1] * 2, e: p[1] * 0.8 };
  return q;
};
const A = (id) => `g-powera-${id}`, G = (id) => `g-stoneagegamer-${id}`;
const LETTERS = ['e8d02a', 'e03a3a', '2fae4c', '2f9fd8'];
const BLACK = { shell: '3a3f44', back: '2f3337', edge: '5b6067', crown: '282a2e', crownHi: '565a62', trigger: '34363b', guideRim: '15161a', guide: 'eceef2', lamp: '5b5e67', small: '2a2c30', rim: '15161a', collar: '24262a', well: '131417', post: '1b1c1f', stick: '464950', cap: '4e515a', grip: '5b5e67', cross: '2f3136', crossRim: '5b5f66', crossMid: '43464d', face: '232529', tint: LETTERS, cable: '464950' };
const WHITE = { shell: 'f1f2f5', back: 'd9dce1', edge: 'b9bdc4', crown: 'cfd0cf', crownHi: 'e9e9e8', trigger: 'dcdddc', guideRim: '26282c', guide: 'f4f5f8', lamp: '5b5e67', small: 'd0d1cd', rim: '9a9c9a', collar: '8b8d8c', well: '3a3c40', post: '2b2d31', stick: '3f4247', cap: '2f3136', grip: '565a60', cross: 'f6f7f9', crossRim: '55585f', crossMid: 'e4e6ea', face: 'd3d5d0', tint: LETTERS, cable: 'eceded' };
const RED = { shell: 'e0203c', back: 'c81a34', edge: 'f04a5e', crown: 'a00f22', crownHi: 'c4283a', trigger: 'b0142a', guideRim: '26282c', guide: 'f4f5f8', lamp: '4a0a14', small: 'a51024', rim: '7a0a18', collar: 'b0142a', well: '7a0a18', post: 'c81a34', stick: 'ea2743', cap: 'f03450', grip: 'ff5a6e', cross: 'a00f22', crossRim: '5a0812', crossMid: 'b41a2e', face: 'a81226', cable: '3b3e44', lock: 'e0203c' };
const PURPLE = { shell: '7c3a94', back: '6a2f80', edge: '9a58b2', crown: '5c2472', crownHi: '8646a0', trigger: '652a7c', guideRim: '5c2472', guide: 'f0eaf6', lamp: '2a1036', small: '4c1c62', rim: '34124a', collar: '3a1650', well: '1c0c28', post: '2f9cf0', stick: '6a2f82', cap: '743690', grip: '8c4ca6', cross: '451a5c', crossRim: '260c36', crossMid: '5a2674', face: '38144e', tint: ['4fc0f2'], cable: '3b3e44', lock: 'c05ad8', band: '4a3350', star: 'a45cc0' };
const BLUE = { shell: '1273cf', back: '1067bb', edge: '3a92e4', crown: '2b2d32', crownHi: '53565f', trigger: '303238', guideRim: '15161a', guide: '2b2d32', lamp: '0a2f5c', small: '2b2d32', rim: '101114', collar: '1d1e22', well: '0b3f78', post: '1a7ee0', stick: '34363b', cap: '3f4248', grip: '4e515a', cross: '2b2d32', crossRim: '0f1012', crossMid: '3f4248', face: '2b2d32', cable: '43464d' };
const MODELS = {
  [A('1519265-03')]: standard(BLACK), [A('1519365-02r')]: standard(WHITE),
  [A('1522767-02')]: duo({ c: '383b40', hi: '4d5057', tray: '26282d', edge: '676b74', door: '43464d', wire: '43464d', lamp: 'ff9a2e' }), [A('1524375-01')]: duo({ c: 'eceef2', hi: 'dcdfe5', tray: 'cdd1d8', edge: 'f8f9fb', door: 'e8eaee', wire: 'dfe2e7', lamp: 'ffa030' }),
  [A('nscs0528-01')]: slim2(), [A('xbgp0166-01')]: standard(RED, { more: advantage(RED) }), [A('xbgp0440-01')]: symmetric(BLUE), [A('xbgp0522-01')]: standard(PURPLE, { more: (o) => [...comet(PURPLE)(o), ...advantage(PURPLE)()] }),
  [G('sag0031637')]: saturn(), [G('sag013500')]: warden(), [G('sag035054')]: striker(), [G('sag0dutchess-bxshlf')]: duchess(), [G('sagxenon-zz-1b')]: recolour(xenon(), { f0f1f4: '2f3137', dcdfe4: '26282d', e6e8ec: '26282d', f6f7f9: '3a3c43', c3c7ce: '5b5e67', c9ccd4: '43464e', d5d8df: '3a3c43', cfd3d9: '34363c', '7b7f86': '3a3c43', '6d7178': '26282d', '70747b': '34363c', '868a92': '4a4d55', a5a9b0: '5b5e67', '6d717b': '15161a' }),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
export { standard, advantage, dense, inset, within, lighter, LETTERS, BLACK, gem, hill, pill, roundPad, trigger };
