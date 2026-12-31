/** Micro Center: mice, mouse pads, a keypad and a bungee. Proportions and colours by eye from the makers' pages; no picture is used. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, hull, ring, rounded, tube, turn } from '../kit.mjs';
import { mat } from './gear.mjs';

const { abs, cos, sin, PI, min, max } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const mix = (a, b, t) => a + (b - a) * t;

/** A part's twin on the other side, as a part of its own. */
const twin = ({ m: _m, ...q }) => {
  const o = { ...q, at: [-(q.at?.[0] ?? 0), q.at?.[1] ?? 0, q.at?.[2] ?? 0], ...(q.r ? { r: [q.r[0], -q.r[1], -q.r[2]] } : {}) };
  if (q.s === 'tube') o.p = q.p.map(([x, y, z]) => [-x, y, z]);
  if (q.s === 'cut') Object.assign(o, { p: q.p.map(([x, y]) => [-x, y]).reverse() }, q.h ? { h: q.h.map((l) => l.map(([x, y]) => [-x, y]).reverse()) } : {});
  if (q.s === 'hull') o.p = q.p.map(([z, a, f, t, n, x = 0]) => [z, a, f, t, n, -x]);
  return o;
};
/** Turns a whole group by `r` (degrees), then moves it. */
const pose = (parts, r, [x, y, z] = [0, 0, 0]) => {
  const turnOf = (d = [0, 0, 0]) => new Quaternion().setFromEuler(new Euler(...d.map((v) => v / deg)));
  const all = turnOf(r);
  return parts.flatMap((q) => (q.m ? [{ ...q, m: undefined }, twin(q)] : [q])).map(({ m: _m, ...q }) => {
    const p = new Vector3(...(q.at ?? [0, 0, 0])).applyQuaternion(all);
    const e = new Euler().setFromQuaternion(all.clone().multiply(turnOf(q.r)));
    return { ...q, at: [p.x + x, p.y + y, p.z + z], r: [e.x * deg, e.y * deg, e.z * deg] };
  });
};


/* ---------- A hull's own skin, so that seams, wheels and buttons lie on it. ---------- */
const sect = (rows, z) => {
  const get = (t) => {
    const i = min(rows.length - 2, Math.floor(t)), f = t - i;
    return range(6, (k) => {
      const v = (n) => rows[min(rows.length - 1, max(0, n))][k] ?? 0;
      const [a, b, c, d] = [v(i - 1), v(i), v(i + 1), v(i + 2)];
      return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    });
  };
  let [lo, hi] = [0, rows.length - 1];
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (get(m)[0] < z) lo = m; else hi = m; }
  return get((lo + hi) / 2);
};
const arch = (d, n) => max(0, 1 - min(1, abs(d)) ** n) ** (1 / n);
const topAt = (rows, x, z) => { const [, a, f, t, n, m] = sect(rows, z); return (f + t) / 2 + ((t - f) / 2) * arch((x - m) / a, n); };
const sideAt = (rows, s, y, z) => { const [, a, f, t, n, m] = sect(rows, z); return m + s * a * arch((y - (f + t) / 2) / ((t - f) / 2), n); };
const dense = (pts, k = 4) => pts.flatMap((p, i) => (i ? range(k, (j) => p.map((v, q) => mix(pts[i - 1][q], v, (j + 1) / k))) : [p]));
/** The dark line between two shells, over the top through [x, z]. */
const seam = (rows, pts, c = '08080a', t = 0.006, o) => tube(dense(pts).map(([x, z]) => [x, topAt(rows, x, z) - t * 0.45, z]), [t, t], c, { f: 'matte', ...o });
/** One line from the top over the edge and down a side: [x, z] on top, then [y, z] on the side. */
const over = (rows, s, top, side, c, t = 0.006, o) => {
  const [x, z] = top.at(-1), end = [topAt(rows, x, z), z];
  const down = dense([end, ...side]).slice(2).map(([y, q]) => [s * (abs(sideAt(rows, s, y, q)) - t * 0.45), y, q]);
  return tube([...dense(top).map(([a, q]) => [a * s, topAt(rows, a * s, q) - t * 0.45, q]), ...down], [t, t], c, { f: 'matte', ...o });
};
/** A long piece let into the top. */
const strip = (rows, { x = 0, z: [a, b], w, up = 0.006, deep = 0.06, n = 4, e = 8 }, c, o) => hull(range(19, (i) => {
  const u = (1 - cos((PI * i) / 18)) / 2, z = mix(a, b, u), top = topAt(rows, x, z) + up;
  return [z, max(w * 0.12, w * arch(2 * u - 1, e)), top - deep, top, n, x];
}), c, o);
/** A button on a side: `y` its height at each end. */
const flank = (rows, s, { z: [a, b], y: [p, q], h, out = 0.012, deep = 0.06, e = 7 }, c, o) => hull(range(9, (i) => {
  const u = (1 - cos((PI * i) / 8)) / 2, z = mix(a, b, u), y = mix(p, q, u), k = max(0.15, arch(2 * u - 1, e));
  return [z, deep / 2, y - h * k, y + h * k, 4, sideAt(rows, s, y, z) + s * (out - deep / 2)];
}), c, o);
/** A mouse's wheel: a ribbed tyre on its axle. */
const wheel = (y, z, r, w, c, o = {}) => ({ ...cut(range(48, (i) => { const a = (i * PI) / 24, k = r * (i % 2 ? 0.95 : 1); return [k * cos(a), k * sin(a)]; }), w, c, [0, y, z], { r: [0, 90, 0], e: w * 0.16, f: 'rubber' }), ...o });
const feet = (c, spots) => spots.map(([x, z, w, d]) => box([w, 0.022, d, 0.006], c, [x, 0.007, z], { f: 'satin' }));
const roll = (y, z) => ({ label: 'Roll the wheel', at: [0, y, z], axis: [1, 0, 0], by: 150 });
const press = (s) => ({ label: 'Click', to: [-0.012 * s, 0, 0], press: 1 });

/** A curve through [u, value] points. */
const curve = (pts) => (u) => {
  if (typeof pts === 'number') return pts;
  const i = max(0, min(pts.length - 2, pts.findIndex(([a]) => a > u) - 1 + (u >= pts.at(-1)[0] ? pts.length : 0)));
  const [[a, p], [b, q]] = [pts[i], pts[i + 1]], h = b - a, t = min(1, max(0, (u - a) / h));
  const rise = (k) => { const [l, r] = [pts[max(0, k - 1)], pts[min(pts.length - 1, k + 1)]]; return (r[1] - l[1]) / (r[0] - l[0]); };
  return p + t * t * (3 - 2 * t) * (q - p) + h * (t * (1 - t) ** 2 * rise(i) - t * t * (1 - t) * rise(i + 1));
};
/**
 * A mouse's shell from its outlines. `u` runs from the tail (-1) to the nose (1). `w`: half its width; `t`: its top; `m`: its middle;
 * `n`: how square across; `tail`, `nose`: how blunt each end is from above; `end`: how high the ends close.
 */
const form = ({ L, w, t, m = 0, n = 2.7, foot = 0, tail = 2.3, nose = 7, end: [ta, no] = [0.11, 0.1], N = 18 }) => {
  const [W, H, M, S] = [w, t, m, n].map(curve);
  return range(N + 1, (i) => {
    const u = -cos((PI * i) / N), p = u < 0 ? tail : nose, k = max(0.05, arch(u, p)), v = max(0.1, arch(u, p + 1.6)), y = u < 0 ? ta : no;
    return [(u * L) / 2, W(u) * k, mix(y - 0.01, foot, v), mix(y + 0.01, H(u), v), S(u), M(u)];
  });
};
/** A flat piece laid on the skin through [x, z] on the top, or [y, z] on side `s`; `out` of it by a hair. */
const lay = (rows, pts, c, { s = 0, out = 0.004, d = 0.03, e = 0.002, flush = 1, ...o } = {}) => {
  const at = ([a, z], g = 0) => (s ? new Vector3(sideAt(rows, s, a, z) + s * g, a, z) : new Vector3(a, topAt(rows, a, z) + g, z));
  const mid = [0, 1].map((k) => pts.reduce((q, p) => q + p[k], 0) / pts.length), h = 0.02;
  const P = at(mid), A = at([mid[0] + h, mid[1]]).sub(at([mid[0] - h, mid[1]])).normalize(), B = at([mid[0], mid[1] + h]).sub(at([mid[0], mid[1] - h])).normalize();
  const N = A.clone().cross(B).normalize();
  if (N.dot(s ? new Vector3(s, 0, 0) : new Vector3(0, 1, 0)) < 0) N.negate();
  const X = B.clone().cross(N).normalize(), r = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(X, B, N));
  // On a tight curve a flat piece would lift at its corners.
  if (pts.some((p) => abs(at(p).sub(P).dot(N)) > flush)) return null;
  const flat = pts.map((p) => { const v = at(p).sub(P); return [v.dot(X), v.dot(B)]; });
  const area = flat.reduce((q, [x, y], i) => { const [a, b] = flat[(i + 1) % flat.length]; return q + x * b - a * y; }, 0);
  return cut(area < 0 ? flat.reverse() : flat, d, c, P.addScaledVector(N, out - d / 2).toArray(), { r: [r.x * deg, r.y * deg, r.z * deg], e, f: 'satin', ...o });
};
/** Lights along the skin: [x, z] on the top, one colour after the other. */
const lights = (points, hues, t, o) => { const q = dense(points, 6), n = hues.length; return hues.map((c, i) => tube(q.slice(Math.floor((i * (q.length - 1)) / n), Math.floor(((i + 1) * (q.length - 1)) / n) + 1), [t, t], c, { f: 'glow', ...o })); };
const onTop = (rows, up = 0) => ([x, z]) => [x, topAt(rows, x, z) + up, z];
const onSide = (rows, s, out = 0) => ([y, z]) => [sideAt(rows, s, y, z) + s * out, y, z];
const RAINBOW = ['f0503c', 'f58a2e', 'f7c12c', 'b9e04a', '4fd08a', '35bfe6', '4f7cf0', '8a5ae6', 'd050d0'];
/** The cable: a sleeve at the nose, then a loop on the desk to the side `s`. */
const cord = (c, tip, { y = 0.09, z = 0.58, s = -1, r = 0.018 } = {}) => [
  tube([[0, y, z - 0.03], [0, y - 0.004, z + 0.11]], [0.036, 0.025], tip, { f: 'rubber' }),
  tube([[0, y - 0.003, z + 0.08], [0, y - 0.03, z + 0.2], [s * 0.05, 0.03, z + 0.33], [s * 0.24, r + 0.002, z + 0.41], [s * 0.46, r + 0.002, z + 0.33], [s * 0.56, r + 0.002, z + 0.14]], [r, r], c, { f: 'rubber' }),
];
const port = (z, y = 0.09, c = '7d828b') => [box([0.13, 0.055, 0.05, 0.022], '0a0a0c', [0, y, z - 0.018], { f: 'matte' }), box([0.085, 0.024, 0.02, 0.01], c, [0, y, z + 0.004], { f: 'metal' })];
const skates = (c, F = 0.4, B = -0.44) => feet(c, [[0, F - 0.04, 0.2, 0.05], [0, B + 0.12, 0.14, 0.06]]);
const VIEW = [-0.75, 0.62];

/* ---------- The mice, each on its own shell. ---------- */
/** Four buttons and no thumb keys: the same from both sides, a rainbow round its foot. */
function m54() {
  const B = form({ L: 1.15, w: [[-1, 0.3], [-0.5, 0.313], [0.05, 0.278], [0.6, 0.296], [1, 0.28]], t: [[-1, 0.2], [-0.35, 0.404], [0.1, 0.385], [0.6, 0.29], [1, 0.19]], n: 2.9, foot: 0.055, tail: 2.6, nose: 5, end: [0.14, 0.12] });
  const F = B.map(([z, a, , , , m]) => [z, a - 0.012, 0, 0.085, 5, m]), c = '2a2c31', line = '08080a';
  const [z0, z1] = [F[0][0], F.at(-1)[0]], foot = [[0, z0 - 0.002], ...range(23, (i) => { const [z, w] = sect(F, mix(z0, z1, (1 - cos((PI * (i + 1)) / 24)) / 2)); return [w + 0.003, z]; }), [0, z1 + 0.002]];
  return {
    parts: [
      hull(B, c, { f: 'satin' }), hull(F, '15161a', { f: 'matte' }),
      // One unbroken line of light round the foot, tail to nose on each side.
      ...[-1, 1].flatMap((s) => lights(foot.map(([a, z]) => [s * a, 0.043, z]), ['8a5ae6', '4f7cf0', '35bfe6', '4fd08a', 'b9e04a', 'f7c12c', 'f58a2e', 'f0503c'], 0.013)),
      strip(B, { z: [-0.12, 0.555], w: 0.062, up: 0.005, e: 9 }, '0c0d0f', { f: 'gloss' }),
      strip(B, { z: [0.16, 0.42], w: 0.044, up: 0.0085 }, '030304', { f: 'matte' }),
      wheel(0.238, 0.29, 0.112, 0.056, '3a3c42', { j: 0 }), ...[-1, 1].map((s) => ({ ...ring([0.106, 0.007], '35bfe6', [0.031 * s, 0.238, 0.29], { r: [0, 90, 0], f: 'glow' }), j: 0 })),
      strip(B, { z: [0.0, 0.11], w: 0.036, up: 0.022, e: 5 }, '3d3f45', { f: 'gloss' }),
      over(B, 1, [[0.064, -0.1], [0.17, -0.12], [0.255, -0.06]], [[0.27, 0.1], [0.2, 0.3], [0.15, 0.46]], line, 0.0065, { m: 1 }),
      // A ribbed hold on each side.
      ...range(5, (i) => flank(B, 1, { z: [-0.24 + i * 0.075, -0.2 + i * 0.075], y: [0.17, 0.165], h: 0.05 - abs(i - 2) * 0.006, out: 0.008, e: 4 }, '17181b', { f: 'rubber', m: 1 })),
      ...cord('1d1e22', '26282d', { y: 0.12, z: 0.56 }), ...skates('d9dbe0', 0.36, -0.36),
    ],
    joints: [roll(0.238, 0.29)], view: VIEW,
  };
}

/** The big one: a wing for the thumb with four keys, two prongs at the nose, a cut-glass window behind. */
function gm98() {
  const c = '2b2d32', dark = '101114', line = '050506', edge = '3a3d44';
  const S = 0.00169, X = (px) => (385 - px) * S, Z = (py) => (1540 - py) * S;
  const row = (py, l, r, t, n = 2.9, foot = 0) => [Z(py), ((r - l) * S) / 2, foot, t, n, (X(l) + X(r)) / 2];
  const B = [
    row(1902, 398, 430, 0.13, 2.4, 0.09), row(1893, 350, 460, 0.18, 2.5, 0.03), row(1860, 296, 512, 0.25, 2.6), row(1790, 250, 562, 0.335, 2.7), row(1700, 216, 594, 0.4), row(1600, 200, 618, 0.425), row(1500, 200, 630, 0.41, 3),
    row(1400, 208, 630, 0.365, 3.1), row(1335, 214, 612, 0.31, 3), row(1290, 212, 588, 0.255, 2.8), row(1250, 224, 566, 0.19, 2.6, 0.01), row(1228, 250, 536, 0.14, 2.5, 0.04), row(1220, 300, 480, 0.11, 2.4, 0.06),
  ];
  const wing = [[Z(1800), 0.03, 0.02, 0.06, 2.4, 0.2], [Z(1770), 0.1, 0, 0.13, 2.4, 0.2], [Z(1680), 0.17, 0, 0.19, 2.4, 0.225], [Z(1560), 0.19, 0, 0.2, 2.4, 0.235], [Z(1450), 0.17, 0, 0.18, 2.4, 0.235], [Z(1405), 0.11, 0, 0.14, 2.4, 0.22], [Z(1385), 0.03, 0.02, 0.07, 2.4, 0.22]];
  // The two buttons run on past the body as prongs.
  const prong = (s) => hull([[-0.02, 0.1, 0.24, 0.0, 3], [0.2, 0.108, 0.2, 0, 3], [0.38, 0.104, 0.13, 0, 3], [0.5, 0.082, 0.1, 0, 3], [0.58, 0.044, 0.12, 0, 3], [0.612, 0.014, 0.14, 0, 3]].map(([z, a, f, , n], i) => {
    const x = s * [0.185, 0.182, 0.176, 0.152, 0.112, 0.083][i]; return [z, a, f, i < 2 ? topAt(B, x, z) + 0.01 : [0.318, 0.27, 0.232, 0.2][i - 2], n, x]; }), c, { f: 'satin' });
  return {
    parts: [
      hull(B, c, { f: 'satin' }), hull(wing, '363940', { f: 'rubber' }), prong(1), prong(-1),
      // The trench with the wheel, its lit rims, and the block with the two step keys.
      strip(B, { z: [0.0, 0.525], w: 0.066, up: 0.008, e: 14 }, dark, { f: 'gloss' }),
      wheel(0.27, 0.36, 0.115, 0.05, '34363c', { j: 0 }), ...[-1, 1].map((s) => ({ ...cyl([0.108, 0.108, 0.01, 0.003], '7fe3f5', [0.032 * s, 0.27, 0.36], { r: [0, 0, 90], f: 'glow' }), j: 0 })),
      strip(B, { x: -0.012, z: [0.105, 0.19], w: 0.04, up: 0.026, e: 9 }, '3f424a', { f: 'gloss' }), strip(B, { x: -0.012, z: [0.015, 0.1], w: 0.04, up: 0.026, e: 9 }, '3f424a', { f: 'gloss' }),
      ...[1, -1].map((s) => lay(B, [[-0.03, s > 0 ? 0.134 : 0.07], [-0.012, s > 0 ? 0.16 : 0.044], [0.006, s > 0 ? 0.134 : 0.07]], 'e9ebef', { out: 0.031, d: 0.01 })),
      ...range(4, (i) => lay(B, [[0.058, 0.196 - i * 0.052], [0.076, 0.196 - i * 0.052], [0.076, 0.156 - i * 0.052], [0.058, 0.156 - i * 0.052]], 'ff3b3f', { out: 0.014, f: 'glow' })),
      // The window: two dark facets under a slanting edge.
      ...range(9, (i) => { const [p, q] = [i, i + 1].map((k) => 0.262 - k * 0.0575), hi = (x) => -0.1 - (x - 0.262) * 0.236, lo = (x) => max(-0.225, -0.118 - (0.262 - x) * 0.26); return lay(B, [[p, hi(p)], [q, hi(q)], [q, lo(q)], [p, lo(p)]], ['0b0c0e', '0b0c0e', '101114', '101114', '17181b', '1d1f23', '4d5058', '454850', '3d4047'][i], { out: 0.005, d: 0.04, e: 0.001, f: 'gloss' }); }),
      seam(B, [[0.285, -0.095], [0.1, -0.055], [-0.08, -0.012], [-0.27, 0.032]], line, 0.008), seam(B, [[0.27, -0.125], [0.02, -0.19], [-0.14, -0.232], [-0.25, -0.232]], line, 0.008),
      seam(B, [[-0.27, 0.035], [-0.285, 0.25], [-0.27, 0.44], [-0.26, 0.52]], line, 0.007), seam(B, [[-0.22, -0.24], [-0.17, -0.42], [-0.06, -0.56]], line, 0.006),
      // The sniper key by the nose, four keys along the wing.
      strip(B, { x: 0.262, z: [0.335, 0.49], w: 0.022, up: 0.018, e: 5 }, edge, { f: 'gloss' }),
      ...range(4, (i) => flank(B, 1, { z: [0.105 - i * 0.082, 0.17 - i * 0.082], y: [0.245, 0.225], h: 0.034, out: 0.03, e: 5 }, '474a52', { f: 'gloss', j: i < 1 ? 1 : i < 2 ? 2 : undefined })),
      ...port(0.522, 0.12), ...skates('d9dbe0', 0.36, -0.34),
    ].map((q) => (q.j === undefined ? (({ j: _j, ...r }) => r)(q) : q)),
    joints: [roll(0.27, 0.36), press(1), press(1)], view: VIEW,
  };
}

/** The small classic: a low egg with the light running round its tail. */
function g203({ c = '2b2d31', line = '08080a', slot = '0b0b0d', tyre = '34363b', key = '3f4147', side = '42454c', cable = '1b1c1f', tip = '24262a' } = {}) {
  const B = form({ L: 1.166, w: [[-1, 0.3], [-0.4, 0.31], [0.3, 0.292], [1, 0.262]], t: [[-1, 0.21], [-0.35, 0.38], [0, 0.374], [0.55, 0.28], [1, 0.19]], n: [[-1, 2.3], [0, 3], [1, 3.6]], tail: 2.25, nose: 5, end: [0.15, 0.13] });
  const way = [[0.268, 0.03], [0.262, -0.12], [0.25, -0.26], [0.235, -0.35], [0.216, -0.43], [0.196, -0.49], [0.182, -0.53], [0.172, -0.557], [0.166, -0.573]].map(onSide(B, 1));
  return {
    parts: [
      hull(B, c, { f: 'satin' }),
      strip(B, { z: [-0.03, 0.565], w: 0.05, up: 0.006 }, slot, { f: 'gloss' }), strip(B, { z: [0.16, 0.42], w: 0.034, up: 0.0085 }, '020203', { f: 'matte' }),
      wheel(0.222, 0.29, 0.112, 0.05, tyre, { j: 0 }), strip(B, { z: [0.015, 0.12], w: 0.03, up: 0.024 }, key, { f: 'gloss' }),
      over(B, 1, [[0.05, 0.15], [0.16, 0.12], [0.27, 0.055]], [[0.262, 0.2], [0.21, 0.36], [0.17, 0.47]], line, 0.006, { m: 1 }),
      flank(B, 1, { z: [0.045, 0.235], y: [0.236, 0.205], h: 0.022, out: 0.014 }, side, { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.17, 0.03], y: [0.232, 0.238], h: 0.022, out: 0.014 }, side, { f: 'satin', j: 2 }),
      ...lights([...way, [0, 0.16, B[0][0] + 0.002], ...way.map(([x, y, z]) => [-x, y, z]).reverse()], ['4f7cf0', '35bfe6', '4fd08a', 'b9e04a', 'f7c12c', 'f58a2e', 'f0503c', 'd050d0', '8a5ae6', '4f7cf0'], 0.012),
      ...cord(cable, tip, { y: 0.12, z: 0.575, s: -1 }),
      ...feet('d9dbe0', [[0.09, 0.3, 0.1, 0.05], [-0.09, 0.3, 0.1, 0.05], [0.06, -0.24, 0.05, 0.12], [-0.06, -0.24, 0.05, 0.12]]),
    ],
    joints: [roll(0.222, 0.29), press(1), press(1)], view: VIEW,
  };
}

const RIVAL = { L: 1.206, w: [[-1, 0.3], [-0.45, 0.334], [0.1, 0.298], [0.6, 0.302], [1, 0.27]], t: [[-1, 0.2], [-0.4, 0.375], [0, 0.366], [0.55, 0.27], [1, 0.15]], n: [[-1, 2.4], [0, 2.7], [1, 3]] };
/** White above, clear and lit all round below; a cable. */
function rival3() {
  const B = form({ ...RIVAL, foot: 0.06, tail: 2.3, nose: 4, end: [0.14, 0.11] }), F = form({ ...RIVAL, t: 0.12, n: 4.5, tail: 2.3, nose: 4, end: [0.06, 0.06] }).map(([z, a, f, t, n, m]) => [z * 0.985, a * 0.965, f, t, n, m]);
  const c = 'f4f5f7', line = 'a3a8b0', silver = 'a9aeb6';
  return {
    parts: [
      hull(B, c, { f: 'satin' }),
      ...['ff7ac0', 'e06be6', 'a86cf0', '7a86f5', '53b4f2', '4fd9e6'].map((q, i) => hull(range(7, (k) => sect(F, mix(F.at(-1)[0], F[0][0], (i + k / 6) / 6))).reverse(), q, { f: 'glow' })),
      seam(B, [[0, 0.57], [0, 0.42]], line, 0.006), seam(B, [[0, 0.17], [0, 0.02]], line, 0.006),
      strip(B, { z: [0.175, 0.425], w: 0.05, up: 0.005, e: 4 }, '6b4fa8', { f: 'matte' }), wheel(0.225, 0.3, 0.112, 0.06, '8d929b', { j: 0 }),
      strip(B, { z: [0.02, 0.13], w: 0.024, up: 0.016, e: 6 }, silver, { f: 'satin' }),
      over(B, 1, [[0, 0.0], [0.12, 0.012], [0.22, 0.05], [0.27, 0.075]], [[0.245, 0.2], [0.19, 0.38], [0.14, 0.52]], line, 0.006, { m: 1 }),
      flank(B, 1, { z: [0.05, 0.2], y: [0.226, 0.206], h: 0.021, out: 0.012, e: 6 }, silver, { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.18, 0.04], y: [0.236, 0.228], h: 0.024, out: 0.012, e: 6 }, silver, { f: 'satin', j: 2 }),
      ...cord('eef0f3', 'dfe2e7', { y: 0.12, z: 0.58 }), ...skates('ffffff', 0.36, -0.36),
    ],
    joints: [roll(0.225, 0.3), press(1), press(1)], view: VIEW,
  };
}
/** No cable and no light below: an open channel at the nose with the lit wheel in it. */
function rival3w() {
  const B = form({ ...RIVAL, w: [[-1, 0.3], [-0.45, 0.332], [0.1, 0.302], [0.6, 0.31], [1, 0.285]], t: [[-1, 0.2], [-0.35, 0.382], [0, 0.375], [0.55, 0.285], [1, 0.175]], tail: 2.4, nose: 4.4, end: [0.1, 0.1] });
  const c = 'eef0f2', line = '9a9fa7';
  return {
    parts: [
      hull(B, c, { f: 'matte' }), hull(B.map(([z, a, , , , m]) => [z * 0.94, a * 0.86, 0, 0.06, 5, m]), 'c3c7ce', { f: 'satin' }),
      strip(B, { z: [0.05, 0.575], w: 0.056, up: 0.004, e: 12 }, '3a3d44', { f: 'satin' }), strip(B, { z: [0.45, 0.592], w: 0.046, up: 0.008, e: 8 }, 'dcdfe4', { f: 'satin' }),
      wheel(0.236, 0.33, 0.112, 0.05, '4a4d54', { j: 0 }), ...[-1, 1].map((s) => ({ ...ring([0.103, 0.009], 'ff9a3c', [0.029 * s, 0.236, 0.33], { r: [0, 90, 0], f: 'glow' }), j: 0 })),
      strip(B, { z: [0.085, 0.185], w: 0.026, up: 0.018, e: 6 }, 'c7cbd2', { f: 'gloss' }), blob([0.008, 0.006, 0.008], '5fe08a', [0, topAt(B, 0, 0.02) + 0.003, 0.02], { f: 'glow' }),
      // The buttons' back edges climb to the channel's end.
      over(B, 1, [[0.058, 0.58], [0.06, 0.3], [0.06, 0.06], [0.14, 0.03], [0.24, 0.075], [0.285, 0.1]], [[0.24, 0.22], [0.185, 0.4], [0.14, 0.52]], line, 0.006, { m: 1 }),
      seam(B, [[0, 0.03], [0, -0.03], [0.0, -0.1]], line, 0.004),
      flank(B, 1, { z: [0.03, 0.215], y: [0.226, 0.2], h: 0.022, out: 0.016, e: 4 }, 'bfc4cc', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.21, 0.018], y: [0.24, 0.228], h: 0.024, out: 0.016, e: 4 }, 'bfc4cc', { f: 'satin', j: 2 }),
      ...skates('6d727a', 0.38, -0.4), cyl([0.16, 0.16, 0.012, 0.004], 'b1b5bc', [0, 0.001, -0.15]),
    ],
    joints: [roll(0.236, 0.33), press(1), press(1)], view: VIEW,
  };
}

/** Low and even on both sides, its two buttons one plate with round corners. */
function pulsar() {
  const B = form({ L: 1.204, w: [[-1, 0.29], [-0.45, 0.315], [0.12, 0.277], [0.6, 0.3], [1, 0.287]], t: [[-1, 0.22], [-0.42, 0.38], [0.05, 0.36], [0.6, 0.265], [1, 0.19]], n: 2.6, tail: 2.2, nose: 5, end: [0.12, 0.11] });
  const c = 'fbfcfd', line = '8f949c';
  return {
    parts: [
      hull(B, c, { f: 'matte' }), hull(B.map(([z, a, , , , m]) => [z * 0.94, a * 0.86, 0, 0.06, 5, m]), 'c9cdd4', { f: 'matte' }),
      seam(B, [[0, 0.57], [0, 0.435]], '4a4d53', 0.007), seam(B, [[0, 0.185], [0, 0.05]], '4a4d53', 0.007),
      strip(B, { z: [0.185, 0.435], w: 0.043, up: 0.0045, e: 4 }, '1a1b1e', { f: 'matte' }), wheel(0.228, 0.31, 0.112, 0.056, '26282c', { j: 0 }),
      over(B, 1, [[0, 0.045], [0.13, 0.045], [0.222, 0.052], [0.258, 0.085]], [[0.248, 0.2], [0.2, 0.38], [0.16, 0.53]], line, 0.0065, { m: 1 }),
      tube(dense([[0, 0.592], [0.12, 0.582], [0.2, 0.555]]).map(([x, z]) => [x, 0.108, z - 0.004]), [0.005, 0.005], line, { m: 1, f: 'matte' }),
      flank(B, 1, { z: [0.035, 0.2], y: [0.226, 0.2], h: 0.024, out: 0.016, e: 5 }, 'e4e7eb', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.165, 0.022], y: [0.235, 0.228], h: 0.024, out: 0.016, e: 5 }, 'e4e7eb', { f: 'satin', j: 2 }),
      ...cord('f2f3f5', 'd6dae0', { y: 0.09, z: 0.585, r: 0.022 }), ...skates('ffffff', 0.4, -0.42), cyl([0.09, 0.09, 0.012, 0.004], 'aeb3bb', [0, 0.001, 0]),
    ],
    joints: [roll(0.228, 0.31), press(1), press(1)], view: VIEW,
  };
}

/** For the right hand: tall behind, leaning, the left button reaching further than the right. */
function sc900() {
  const B = form({ L: 1.254, w: [[-1, 0.31], [-0.45, 0.336], [0.1, 0.3], [0.6, 0.322], [1, 0.3]], m: [[-1, -0.035], [-0.3, -0.012], [0.4, 0.01], [1, 0.02]], t: [[-1, 0.24], [-0.38, 0.436], [0.0, 0.42], [0.55, 0.3], [1, 0.19]], n: [[-1, 2.3], [0, 2.5], [1, 3]], tail: 2.3, nose: 4.6, end: [0.12, 0.1] });
  const c = '2d2f34', line = '08080a';
  return {
    parts: [
      hull(B, c, { f: 'matte' }), hull(B.map(([z, a, , , , m]) => [z * 0.94, a * 0.86, 0, 0.06, 5, m]), '141518', { f: 'satin' }),
      strip(B, { x: 0.012, z: [-0.03, 0.6], w: 0.05, up: 0.004, e: 14 }, '17181b', { f: 'gloss' }), strip(B, { x: 0.012, z: [0.2, 0.46], w: 0.04, up: 0.0075, e: 6 }, '030304', { f: 'matte' }),
      { ...wheel(0.255, 0.33, 0.118, 0.06, '41444b', { j: 0 }), at: [0.012, 0.255, 0.33] },
      strip(B, { x: 0.012, z: [0.06, 0.16], w: 0.026, up: 0.02, e: 4 }, '4a4d55', { f: 'gloss' }), blob([0.011, 0.006, 0.011], '58d6f0', [0.012, topAt(B, 0.012, 0.01) + 0.005, 0.01], { f: 'glow' }),
      over(B, 1, [[0.064, 0.6], [0.064, 0.3], [0.064, 0.02], [0.16, 0.0], [0.27, 0.03]], [[0.29, 0.14], [0.22, 0.36], [0.17, 0.54]], line, 0.0065), over(B, -1, [[0.04, 0.6], [0.04, 0.3], [0.04, -0.02], [0.14, -0.03], [0.26, 0.02]], [[0.27, 0.14], [0.21, 0.36], [0.16, 0.54]], line, 0.0065),
      flank(B, 1, { z: [0.045, 0.25], y: [0.272, 0.232], h: 0.024, out: 0.022, e: 4 }, '4c5058', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.18, 0.03], y: [0.29, 0.276], h: 0.027, out: 0.022, e: 4 }, '4c5058', { f: 'gloss', j: 2 }),
      ...port(0.622, 0.1), ...skates('e3e5e9', 0.42, -0.44),
    ],
    joints: [{ ...roll(0.255, 0.33), at: [0.012, 0.255, 0.33] }, press(1), press(1)], view: VIEW,
  };
}

const GLOW = ['ffb02e', 'ff8a3a', 'ff63a8', 'f05ae8', 'c25cf5', '8a5ef7', '5a62f7'];
/** Even on both sides: a bright bridge between the buttons and the palm, its ends running down both flanks to the tail. */
function o3() {
  const B = form({ L: 1.262, w: [[-1, 0.29], [-0.45, 0.322], [0.02, 0.29], [0.55, 0.318], [1, 0.3]], t: [[-1, 0.2], [-0.4, 0.39], [0, 0.372], [0.5, 0.28], [1, 0.17]], n: 2.7, foot: 0.05, tail: 2.2, nose: 4.6, end: [0.11, 0.1] });
  const F = B.map(([z, a, , , , m]) => [z * 0.975, a * 0.9, 0, 0.09, 5, m]), c = '26282c', line = '060607';
  // The bridge is the slice of the shell between its two curved edges, wider at the sides.
  const edge = (z0, s) => [[-0.27, z0 + s * 0.045], [-0.2, z0 + s * 0.012], [-0.1, z0], [0, z0], [0.1, z0], [0.2, z0 + s * 0.012], [0.27, z0 + s * 0.045]];
  const run = (s) => [[0.285, 0.01], [0.24, -0.12], [0.19, -0.28], [0.135, -0.42], [0.11, -0.5]].map(onSide(B, s, -0.008));
  return {
    parts: [
      hull(B, c, { f: 'matte' }), hull(F, '2c2838', { f: 'gloss' }),
      ...GLOW.map((q, i) => { const [a, b] = [0.262 - i * 0.0749, 0.262 - (i + 1) * 0.0749], near = (x) => 0.012 + 0.05 * (abs(x) / 0.262) ** 3; return lay(B, [[a, 0.055 + near(a)], [b, 0.055 + near(b)], [b, 0.035 - near(b)], [a, 0.035 - near(a)]], q, { out: 0.006, d: 0.05, e: 0.001, f: 'glow' }); }),
      seam(B, edge(0.072, 1), line, 0.008), seam(B, edge(0.02, -1), line, 0.008),
      tube(run(1), [0.016, 0.009], 'ffc02e', { f: 'glow' }), tube(run(-1), [0.016, 0.009], '4f6cf7', { f: 'glow' }),
      seam(B, [[0, 0.6], [0, 0.43]], line, 0.007), seam(B, [[0, 0.2], [0, 0.075]], line, 0.007),
      strip(B, { z: [0.2, 0.43], w: 0.046, up: 0.005, e: 6 }, '060608', { f: 'matte' }), wheel(0.242, 0.315, 0.112, 0.058, '3b3e45', { j: 0 }), ...[-1, 1].map((s) => ({ ...ring([0.096, 0.006], '6a5cf7', [0.031 * s, 0.242, 0.315], { r: [0, 90, 0], f: 'glow' }), j: 0 })),
      strip(B, { z: [0.105, 0.18], w: 0.022, up: 0.02, e: 4 }, '4a4d55', { f: 'gloss' }),
      over(B, 1, [[0.262, 0.12], [0.285, 0.14]], [[0.225, 0.3], [0.18, 0.44], [0.14, 0.56]], line, 0.007, { m: 1 }),
      flank(B, 1, { z: [0.05, 0.185], y: [0.215, 0.2], h: 0.024, out: 0.02, e: 6 }, '4c5058', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.13, 0.038], y: [0.208, 0.213], h: 0.026, out: 0.02, e: 6 }, '4c5058', { f: 'gloss', j: 2 }),
      ...cord('1d1e22', '2a2c31', { y: 0.1, z: 0.61 }), ...skates('eef0f3', 0.42, -0.42),
    ],
    joints: [roll(0.242, 0.315), press(1), press(1)], view: VIEW,
  };
}
/** For the right hand: higher and leaning, its bridge cut on a slant and running down one flank only. */
function d3() {
  const B = form({ L: 1.28, w: [[-1, 0.3], [-0.45, 0.335], [0.05, 0.3], [0.55, 0.325], [1, 0.3]], m: [[-1, -0.05], [-0.3, -0.02], [0.4, 0.015], [1, 0.03]], t: [[-1, 0.22], [-0.35, 0.425], [0, 0.405], [0.5, 0.3], [1, 0.18]], n: [[-1, 2.3], [0, 2.45], [1, 3]], foot: 0.045, tail: 2.2, nose: 4.2, end: [0.12, 0.1] });
  const c = '26282c', line = '060607', at = (x) => 0.03 + x * 0.24 + 0.1 * x * x, F = B.map(([z, a, , , , m]) => [z * 0.975, a * 0.89, 0, 0.085, 5, m]);
  return {
    parts: [
      hull(B, c, { f: 'matte' }), hull(F, '20302a', { f: 'gloss' }),
      ...GLOW.map((q, i) => { const [a, b] = [0.285 - i * 0.0814, 0.285 - (i + 1) * 0.0814], near = (x) => 0.022 + 0.03 * max(0, -x / 0.285) ** 2; return lay(B, [[a, at(a) + near(a)], [b, at(b) + near(b)], [b, at(b) - near(b)], [a, at(a) - near(a)]], q, { out: 0.006, d: 0.05, e: 0.001, f: 'glow' }); }),
      seam(B, range(9, (i) => { const x = 0.29 - i * 0.0725; return [x, at(x) + 0.028 + 0.03 * max(0, -x / 0.285) ** 2]; }), line, 0.008), seam(B, range(9, (i) => { const x = 0.29 - i * 0.0725; return [x, at(x) - 0.028 - 0.03 * max(0, -x / 0.285) ** 2]; }), line, 0.008),
      tube([[0.27, -0.07], [0.225, -0.2], [0.18, -0.34], [0.14, -0.46]].map(onSide(B, -1, -0.008)), [0.017, 0.008], '4f6cf7', { f: 'glow' }),
      seam(B, [[0.025, 0.61], [0.022, 0.44]], line, 0.007), seam(B, [[0.018, 0.21], [0.012, 0.07]], line, 0.007),
      strip(B, { x: 0.02, z: [0.21, 0.44], w: 0.046, up: 0.005, e: 6 }, '060608', { f: 'matte' }), { ...wheel(0.258, 0.325, 0.116, 0.06, '3b3e45', { j: 0 }), at: [0.02, 0.258, 0.325] },
      strip(B, { x: 0.017, z: [0.1, 0.18], w: 0.024, up: 0.022, e: 3 }, '4a4d55', { f: 'gloss' }),
      over(B, 1, [[0.27, 0.17], [0.3, 0.19]], [[0.25, 0.32], [0.2, 0.46], [0.15, 0.57]], line, 0.007), over(B, -1, [[0.25, 0.09], [0.275, 0.12]], [[0.235, 0.3], [0.19, 0.46], [0.15, 0.57]], line, 0.007),
      flank(B, 1, { z: [0.03, 0.235], y: [0.262, 0.226], h: 0.025, out: 0.026, e: 7 }, '4c5058', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.17, 0.016], y: [0.27, 0.263], h: 0.027, out: 0.026, e: 7 }, '4c5058', { f: 'gloss', j: 2 }),
      ...cord('1d1e22', '2a2c31', { y: 0.1, z: 0.62, s: -1 }), ...skates('eef0f3', 0.42, -0.42),
    ],
    joints: [{ ...roll(0.258, 0.325), at: [0.02, 0.258, 0.325] }, press(1), press(1)], view: VIEW,
  };
}

/** Grey-black, a deep open slot from the wheel out through the nose, knurled thumb keys. */
function m916() {
  const B = form({ L: 1.208, w: [[-1, 0.3], [-0.45, 0.32], [0.1, 0.286], [0.6, 0.315], [1, 0.27]], t: [[-1, 0.2], [-0.4, 0.38], [0, 0.366], [0.55, 0.27], [1, 0.16]], n: 2.7, tail: 2.3, nose: 3.4, end: [0.1, 0.1] }), c = '3b3e44', line = '0a0a0c';
  // The buttons' plate stands a little over the nose.
  const plate = hull(range(13, (i) => { const u = i / 12, z = mix(0.035, 0.612, 1 - (1 - u) ** 1.6), q = sect(B, min(z, 0.57)), t = q[3] - max(0, z - 0.57) * 0.6; return [z, (q[1] + 0.004) * (i > 11 ? 0.8 : i > 10 ? 0.96 : 1), t - 0.17 + u * 0.1, t + 0.009, 3, 0]; }), c, { f: 'satin' });
  return {
    parts: [
      hull(B, c, { f: 'satin' }), hull(B.map(([z, a, , , , m]) => [z * 0.94, a * 0.86, 0, 0.06, 5, m]), '141518', { f: 'gloss' }), plate,
      strip(B, { z: [0.18, 0.606], w: 0.046, up: 0.0135, e: 16 }, '0a0b0d', { f: 'gloss' }), wheel(0.24, 0.335, 0.116, 0.056, '1c1d21', { j: 0 }),
      ...[-1, 1].map((s) => ({ ...cyl([0.09, 0.09, 0.006, 0.002], '565a62', [0.03 * s, 0.24, 0.335], { r: [0, 0, 90], f: 'metal' }), j: 0 })),
      over(B, 1, [[0, 0.024], [0.14, 0.024], [0.25, 0.03]], [[0.262, 0.12], [0.215, 0.32], [0.16, 0.5]], line, 0.0065, { m: 1 }),
      // The rough half and the smooth half of each key.
      flank(B, 1, { z: [0.05, 0.225], y: [0.222, 0.202], h: 0.026, out: 0.018, e: 7 }, '50545c', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.155, 0.036], y: [0.232, 0.224], h: 0.028, out: 0.018, e: 7 }, '50545c', { f: 'satin', j: 2 }),
      ...range(9, (i) => { const k = i < 4 ? 1 : 2, z = i < 4 ? 0.09 + i * 0.032 : -0.115 + (i - 4) * 0.032; return { ...flank(B, 1, { z: [z - 0.005, z + 0.009], y: [0.217 - z * 0.03, 0.217 - z * 0.03], h: 0.02, out: 0.023, e: 9 }, '24262a', { f: 'matte' }), j: k }; }),
      box([0.092, 0.05, 0.03, 0.01], '08080a', [0, 0.128, 0.6], { f: 'gloss' }), ...port(0.602, 0.078), ...skates('f0f1f4', 0.4, -0.42), cyl([0.08, 0.08, 0.012, 0.004], '08080a', [0, 0.001, 0]),
    ],
    joints: [roll(0.24, 0.335), press(1), press(1)], view: VIEW,
  };
}

/** A small repeatable source of chance. */
const chance = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Pressed carbon all over: flakes of grey in black, with golden keys. */
function yunzii() {
  const B = form({ L: 1.215, w: [[-1, 0.29], [-0.45, 0.318], [0.08, 0.283], [0.6, 0.31], [1, 0.265]], t: [[-1, 0.2], [-0.38, 0.394], [0, 0.38], [0.55, 0.275], [1, 0.165]], n: 2.6, tail: 2.25, nose: 3.2, end: [0.1, 0.1] }), c = '2b2d31', line = '050506', gold = 'e0b430';
  // Spread evenly, and each cut down until it lies flush on the curve.
  const r = chance(23), flakes = range(60, (i) => {
    const s = i > 41 ? (i % 2 ? 1 : -1) : 0, u = (0.5 + i * 0.7549) % 1, v = (0.5 + i * 0.5698) % 1;
    const z = s ? -0.42 + u * 0.88 : -0.5 + u * 0.98, a = s ? 0.1 + v * 0.16 : (v * 2 - 1) * (z < -0.34 ? 0.17 : 0.235), long = 1.1 + r() * 0.5, way = r() * PI;
    if (!s && abs(a) < 0.09 && z > 0.0) return null;
    const rim = range(8, (k) => { const q = (k / 8) * 2 * PI, l = 0.75 + r() * 0.45, [x, y] = [l * long * cos(q), l * sin(q)]; return [x * cos(way) - y * sin(way), x * sin(way) + y * cos(way)]; });
    for (const R of [0.034, 0.028, 0.022, 0.017]) {
      const chip = lay(B, rim.map(([x, y]) => [a + x * R, z + y * R]), ['474a51', '3c3f45', '585c64', '1a1b1e'][i % 4], { s, out: 0.004, d: 0.024, e: 0.001, flush: 0.005 });
      if (chip) return chip;
    }
    return null;
  }).filter(Boolean).slice(0, 38);
  return {
    parts: [
      hull(B, c, { f: 'satin' }), ...flakes,
      strip(B, { z: [0.44, 0.6], w: 0.05, up: 0.006, e: 10 }, '1b1c20', { f: 'gloss' }), strip(B, { z: [0.185, 0.445], w: 0.046, up: 0.0065, e: 7 }, '050506', { f: 'matte' }),
      wheel(0.244, 0.32, 0.114, 0.044, '1f2024', { j: 0 }), ...[-1, 1].map((s) => ({ ...cyl([0.106, 0.106, 0.01, 0.004], gold, [0.028 * s, 0.244, 0.32], { r: [0, 0, 90], f: 'metal' }), j: 0 })),
      seam(B, [[0, 0.185], [0, 0.03]], line, 0.008), over(B, 1, [[0, 0.02], [0.13, 0.02], [0.245, 0.03]], [[0.265, 0.1], [0.22, 0.3], [0.165, 0.5]], line, 0.008, { m: 1 }), seam(B, [[0.052, 0.59], [0.052, 0.44]], line, 0.007, { m: 1 }),
      flank(B, 1, { z: [0.045, 0.21], y: [0.226, 0.206], h: 0.024, out: 0.022, e: 6 }, gold, { f: 'metal', j: 1 }), flank(B, 1, { z: [-0.155, 0.03], y: [0.236, 0.228], h: 0.026, out: 0.022, e: 6 }, gold, { f: 'metal', j: 2 }),
      ...port(0.605, 0.085, gold), ...skates('e9ebef', 0.4, -0.42),
    ],
    joints: [roll(0.244, 0.32), press(1), press(1)], view: VIEW,
  };
}

/** White, with a spine that narrows from the nose to the palm, in its lit stand. */
function a950() {
  const B = form({ L: 1.23, w: [[-1, 0.29], [-0.45, 0.32], [0.08, 0.284], [0.55, 0.31], [1, 0.262]], t: [[-1, 0.21], [-0.4, 0.39], [0, 0.376], [0.55, 0.28], [1, 0.17]], n: 2.7, tail: 2.3, nose: 3, end: [0.1, 0.1] }), c = 'f3f4f6', line = '8d929b';
  const spine = [[-0.03, 0.03], [0.1, 0.04], [0.3, 0.054], [0.5, 0.062], [0.607, 0.055]];
  const mouse = [
    hull(B, c, { f: 'satin' }),
    hull(spine.map(([z, a]) => { const t = topAt(B, 0, z) + 0.006; return [z, a, t - 0.07, t, 5]; }), 'dfe2e7', { f: 'gloss' }), strip(B, { z: [0.21, 0.46], w: 0.042, up: 0.009, e: 6 }, '17181b', { f: 'matte' }),
    wheel(0.246, 0.335, 0.116, 0.05, '2a2c31', { j: 0 }), ...[-1, 1].map((s) => ({ ...cyl([0.104, 0.104, 0.008, 0.003], 'c9cdd4', [0.029 * s, 0.246, 0.335], { r: [0, 0, 90], f: 'metal' }), j: 0 })),
    box([0.04, 0.012, 0.05, 0.005], '55e08a', [0, topAt(B, 0, 0.09) + 0.006, 0.09], { r: [14, 0, 0], f: 'glow' }),
    seam(B, spine.slice(0, 4).map(([z, a]) => [a + 0.004, z]), line, 0.006, { m: 1 }), over(B, 1, [[0, -0.034], [0.05, -0.03], [0.15, 0.0], [0.255, 0.03]], [[0.268, 0.1], [0.225, 0.3], [0.17, 0.5]], line, 0.006, { m: 1 }),
    flank(B, 1, { z: [0.045, 0.215], y: [0.232, 0.208], h: 0.025, out: 0.022, e: 5 }, 'd3d7dd', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.165, 0.03], y: [0.244, 0.234], h: 0.027, out: 0.022, e: 5 }, 'd3d7dd', { f: 'gloss', j: 2 }),
    ...skates('8d929b', 0.42, -0.42), ...port(0.612, 0.085),
  ];
  // The stand: a long wedge, seen from the side, with a light along each foot.
  const tilt = -24, wedge = rounded([[-0.62, 0, 0.03], [0.5, 0, 0.03], [0.4, 0.5, 0.05], [-0.42, 0.13, 0.05]]);
  const y = (z, up = 0) => 0.315 + up + z * Math.tan(24 / deg);
  return {
    parts: [
      ...pose(mouse, [tilt, 0, 0], [0, y(0), 0.02]),
      cut(wedge.map(([x, q]) => [-x, q]).reverse(), 0.34, 'c9cdd5', [0, 0, 0], { r: [0, 90, 0], e: 0.03, f: 'satin' }),
      box([0.4, 0.05, 1.16, 0.02], '9ba1ab', [0, 0.025, -0.055]),
      ...RAINBOW.map((q, i) => box([0.408, 0.016, 0.116, 0.006], q, [0, 0.045, -0.52 + i * 0.116], { f: 'glow' })),
      tube([[0, 0.06, 0.46], [0, 0.05, 0.62], [-0.1, 0.022, 0.76], [-0.34, 0.02, 0.8], [-0.6, 0.02, 0.68]], [0.02, 0.018], 'd5d8de', { f: 'rubber' }),
    ],
    joints: [{ label: 'Roll the wheel', at: pose([box([1, 1, 1], '000000', [0, 0.246, 0.335])], [tilt, 0, 0], [0, y(0), 0.02])[0].at, axis: [1, 0, 0], by: 150 }, press(1), press(1)],
    view: [-0.8, 0.32],
  };
}

/** Full and wide in the shoulders, glossy flanks, rubber holds, a lit wheel; and a cable. */
function g403({ wireless } = {}) {
  const B = form({ L: 1.24, w: [[-1, 0.31], [-0.45, 0.338], [0.12, 0.306], [0.62, 0.33], [1, 0.31]], t: [[-1, 0.23], [-0.32, 0.43], [0.1, 0.4], [0.6, 0.275], [1, 0.185]], m: [[-1, 0], [-0.2, 0.008], [1, 0]], n: [[-1, 2.3], [0, 2.7], [1, 3.3]], tail: 2.3, nose: 3.8, end: [0.1, 0.12] }), c = '2c2e33', line = '070708';
  const edge = [[0.062, 0.59], [0.062, 0.35], [0.058, 0.09], [0.12, 0.05], [0.22, 0.065], [0.285, 0.1]], side = [[0.265, 0.28], [0.205, 0.44], [0.165, 0.55]];
  return {
    parts: [
      hull(B, c, { f: 'matte' }), strip(B, { z: [0.05, 0.6], w: 0.058, up: 0.004, e: 12 }, '0b0b0d', { f: 'gloss' }),
      wheel(0.246, 0.35, 0.12, 0.05, '2a2c31', { j: 0 }), ...[-1, 1].map((s) => ({ ...cyl([0.11, 0.11, 0.012, 0.004], '48c4f5', [0.032 * s, 0.246, 0.35], { r: [0, 0, 90], f: 'glow' }), j: 0 })),
      strip(B, { z: [0.105, 0.205], w: 0.032, up: 0.026, e: 3 }, '4a4d54', { f: 'gloss' }), ...range(3, (i) => blob([0.007, 0.005, 0.007], '48c4f5', [0, topAt(B, 0, 0.082 - i * 0.022) + 0.004, 0.082 - i * 0.022], { f: 'glow' })),
      over(B, 1, edge, side, line, 0.0065), over(B, -1, edge, side, line, 0.0065),
      flank(B, 1, { z: [-0.21, 0.3], y: [0.268, 0.205], h: 0.052, out: 0.008, e: 2.4 }, '08080a', { f: 'gloss' }),
      flank(B, 1, { z: [0.055, 0.27], y: [0.24, 0.214], h: 0.031, out: 0.026, e: 3 }, '4a4d55', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.175, 0.04], y: [0.267, 0.245], h: 0.031, out: 0.026, e: 3 }, '4a4d55', { f: 'gloss', j: 2 }),
      flank(B, 1, { z: [-0.44, 0.42], y: [0.115, 0.1], h: 0.062, out: 0.007, e: 4 }, '141518', { f: 'rubber', m: 1 }),
      // Fine ribs in the rubber.
      ...range(6, (i) => flank(B, 1, { z: [-0.32 + i * 0.1, -0.305 + i * 0.1], y: [0.112, 0.112], h: 0.045, out: 0.011, e: 6 }, '3a3d43', { f: 'rubber', m: 1 })),
      ...(wireless ? [...port(0.6, 0.1), cyl([0.13, 0.13, 0.014, 0.004], '3a3d43', [0, 0.002, -0.1])] : cord('1c1d21', '27292e', { y: 0.115, z: 0.6, r: 0.021 })), ...skates('e3e5e9', 0.4, -0.42),
    ],
    joints: [roll(0.246, 0.35), press(1), press(1)], view: VIEW,
  };
}

/** Black, plain and tall, held nose up on a small lit stand. */
function m998() {
  const B = form({ L: 1.24, w: [[-1, 0.31], [-0.4, 0.34], [0.12, 0.306], [0.6, 0.325], [1, 0.3]], m: [[-1, -0.03], [0, 0], [1, 0.015]], t: [[-1, 0.22], [-0.3, 0.43], [0.05, 0.41], [0.55, 0.295], [1, 0.17]], n: [[-1, 2.3], [0, 2.5], [1, 3]], tail: 2.25, nose: 4.2, end: [0.12, 0.1] }), c = '2b2d32', line = '070708', tilt = -30, up = 0.6, back = -0.02;
  const mouse = [
    hull(B, c, { f: 'matte' }), hull(B.map(([z, a, , , , m]) => [z * 0.94, a * 0.86, 0, 0.06, 5, m]), '101114', { f: 'gloss' }),
    strip(B, { z: [0.06, 0.6], w: 0.055, up: 0.004, e: 12 }, '141518', { f: 'gloss' }), wheel(0.262, 0.34, 0.114, 0.058, '3d4047', { j: 0 }), strip(B, { z: [0.1, 0.2], w: 0.028, up: 0.02, e: 6 }, '4a4d55', { f: 'gloss' }),
    over(B, 1, [[0.06, 0.59], [0.06, 0.3], [0.056, 0.05], [0.15, 0.02], [0.28, 0.06]], [[0.285, 0.14], [0.225, 0.34], [0.17, 0.52]], line, 0.0065), over(B, -1, [[0.06, 0.59], [0.06, 0.3], [0.056, 0.05], [0.15, 0.02], [0.27, 0.06]], [[0.275, 0.14], [0.215, 0.34], [0.165, 0.52]], line, 0.0065),
    flank(B, 1, { z: [0.05, 0.235], y: [0.262, 0.23], h: 0.027, out: 0.024, e: 5 }, '474a52', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.17, 0.034], y: [0.28, 0.265], h: 0.029, out: 0.024, e: 5 }, '474a52', { f: 'satin', j: 2 }),
    // Ridges on the forward key.
    ...range(5, (i) => ({ ...flank(B, 1, { z: [0.075 + i * 0.03, 0.087 + i * 0.03], y: [0.255 - i * 0.005, 0.255 - i * 0.005], h: 0.02, out: 0.029, e: 8 }, '24262a', { f: 'matte' }), j: 1 })),
    ...skates('e3e5e9', 0.42, -0.42), ...port(0.61, 0.09),
  ];
  // Eight-sided foot, wider below; its front leans back.
  const foot = (h, w, d, y, c, o) => ({ ...cut([[-w, -d + 0.1], [-w + 0.1, -d], [w - 0.1, -d], [w, -d + 0.1], [w, d - 0.14], [w - 0.14, d], [-w + 0.14, d], [-w, d - 0.14]], h, c, [0, y, 0], o), r: [-90, 0, 0] });
  return {
    parts: [
      ...pose(mouse, [tilt, 0, 0], [0, up, back]),
      foot(0.07, 0.31, 0.36, 0.035, '17181b', { e: 0.01 }), foot(0.2, 0.28, 0.33, 0.15, '2b2d32', { e: 0.07, f: 'satin' }), foot(0.08, 0.17, 0.2, 0.28, '34373d', { e: 0.02, f: 'satin' }),
      ...['ff7a2e', 'ffc02e', 'ff4fa0', 'c050f5'].map((q, i) => { const [a, b] = [i - 2, i - 1].map((k) => k * 0.158), far = (x) => 0.367 - max(0, abs(x) - 0.2) * 1.05; return { ...cut([[a, -far(a)], ...(i === 0 || i === 3 ? [[a < -0.2 ? -0.2 : 0.2, -0.367]] : []), [b, -far(b)], [b, far(b)], ...(i === 0 || i === 3 ? [[a < -0.2 ? -0.2 : 0.2, 0.367]] : []), [a, far(a)]], 0.018, q, [0, 0.07, 0], { e: 0.003, f: 'glow' }), r: [-90, 0, 0] }; }),
      // The neck, and the plate the mouse holds on to.
      ...pose([box([0.2, 0.18, 0.14, 0.03], '1b1c20', [0, -0.11, -0.05]), box([0.26, 0.03, 0.3, 0.012], '3a3d44', [0, -0.012, -0.05]), ...[-1, 0, 1].map((s) => cyl([0.012, 0.012, 0.012, 0.004], 'e0b430', [s * 0.05, -0.02, 0.13], { f: 'metal' }))], [tilt, 0, 0], [0, up, back]),
      cyl([0.09, 0.13, 0.22, 0.02], '1b1c20', [0, 0.39, 0.01]),
      tube([[0, 0.09, 0.32], [0, 0.07, 0.48], [0.1, 0.024, 0.62], [0.34, 0.02, 0.68], [0.6, 0.02, 0.58]], [0.022, 0.018], '1c1d21', { f: 'rubber' }),
    ],
    joints: [{ label: 'Roll the wheel', at: pose([box([1, 1, 1], '000000', [0, 0.262, 0.34])], [tilt, 0, 0], [0, up, back])[0].at, axis: [1, 0, 0], by: 150 }, press(1), press(1)],
    view: [-0.8, 0.28],
  };
}

/** Small and light, a glossy blade of a spine let in between flat plates, the sensitivity key ahead of the wheel. */
function akko() {
  const B = form({ L: 1.176, w: [[-1, 0.285], [-0.45, 0.305], [0.12, 0.27], [0.6, 0.296], [1, 0.28]], t: [[-1, 0.2], [-0.42, 0.37], [0, 0.352], [0.55, 0.262], [1, 0.18]], n: [[-1, 2.4], [0, 2.8], [1, 3.4]], tail: 2.3, nose: 5.4, end: [0.1, 0.1] }), c = '33363c', line = '0a0a0c';
  return {
    parts: [
      hull(B, c, { f: 'matte' }), hull(B.map(([z, a, , , , m]) => [z * 0.94, a * 0.86, 0, 0.06, 5, m]), '17181b', { f: 'matte' }),
      // Broad at the nose, drawn out to a point on the palm.
      hull([[-0.09, 0.012], [0.02, 0.034], [0.18, 0.056], [0.4, 0.062], [0.545, 0.058], [0.572, 0.04]].map(([z, a]) => { const t = topAt(B, 0, z) + 0.006; return [z, a, t - 0.07, t, 5]; }), '0b0c10', { f: 'gloss' }),
      strip(B, { z: [0.17, 0.41], w: 0.042, up: 0.009, e: 7 }, '020203', { f: 'matte' }), wheel(0.226, 0.29, 0.11, 0.054, '474a52', { j: 0 }),
      strip(B, { z: [0.435, 0.525], w: 0.03, up: 0.016, e: 2.6 }, '5a5e67', { f: 'gloss' }), blob([0.012, 0.006, 0.012], '4fa8f5', [0, topAt(B, 0, 0.1) + 0.008, 0.1], { f: 'glow' }),
      over(B, 1, [[0.03, 0.0], [0.06, -0.022], [0.14, -0.028], [0.215, -0.02], [0.245, 0.02]], [[0.245, 0.12], [0.2, 0.34], [0.155, 0.53]], line, 0.007, { m: 1 }), seam(B, [[0.066, 0.56], [0.066, 0.36], [0.06, 0.17], [0.036, 0.01]], line, 0.006, { m: 1 }),
      flank(B, 1, { z: [0.03, 0.175], y: [0.214, 0.198], h: 0.021, out: 0.018, e: 8 }, '555963', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.15, 0.018], y: [0.224, 0.216], h: 0.023, out: 0.018, e: 8 }, '555963', { f: 'satin', j: 2 }),
      ...port(0.585, 0.09), ...skates('f0f1f4', 0.4, -0.4),
    ],
    joints: [roll(0.226, 0.29), press(1), press(1)], view: VIEW,
  };
}

/** A skeleton: a closed nose, then ribs over a dark core you can see into. */
function m997() {
  const B = form({ L: 1.26, w: [[-1, 0.3], [-0.45, 0.322], [0.05, 0.288], [0.55, 0.32], [1, 0.29]], t: [[-1, 0.21], [-0.4, 0.395], [0, 0.38], [0.55, 0.28], [1, 0.17]], n: 2.6, tail: 2.3, nose: 4, end: [0.11, 0.1] }), c = '35383e', line = '0a0a0c', cut0 = 0.045;
  const near = (rows, from, to, n = 10) => range(n, (i) => sect(rows, mix(from, to, (1 - cos((PI * i) / (n - 1))) / 2)));
  const core = near(B, B[0][0] + 0.03, cut0 - 0.02).map(([z, a, , t, n, m]) => [z, a - 0.05, 0.02, t - 0.065, n, m]);
  const rib = (a, b, t = 0.026) => tube(dense([a, b], 5).map(([x, z]) => { const [px, py, pz] = onTop(B, -0.021)([x, z]); return [px, py, pz]; }), [t, t], c, { f: 'satin', w: 1.35 });
  // Holes in the buttons, as drawn from above on the right half.
  const holes = [[[0.06, 0.19], [0.06, 0.09], [0.125, 0.12], [0.12, 0.16]], [[0.05, 0.065], [0.115, 0.09], [0.145, 0.06]], [[0.165, 0.2], [0.165, 0.14], [0.21, 0.11], [0.22, 0.2], [0.195, 0.235]], [[0.17, 0.115], [0.21, 0.085], [0.215, 0.06], [0.17, 0.055]]];
  return {
    parts: [
      // The nose half, cut off square; the foot rail and the tail's lip hold the ribs.
      hull([...near(B, cut0, B.at(-1)[0], 12)], c, { f: 'satin' }), hull(core, '0c0d10', { f: 'matte' }),
      hull(near(B, B[0][0], cut0, 12).map(([z, a, , , , m]) => [z * 0.985, a * 0.88, 0, 0.11, 5, m]), c, { f: 'satin' }),
      hull(near(B, B[0][0], -0.47, 7), c, { f: 'satin' }),
      // Inside: a board and its battery.
      box([0.3, 0.02, 0.34, 0.006], '1d5a3c', [0, 0.32, -0.16], { r: [4, 0, 0] }), box([0.17, 0.05, 0.22, 0.015], '8f959f', [0, 0.325, -0.2], { r: [4, 0, 0], f: 'metal' }),
      tube(range(13, (i) => onTop(B, -0.018)([mix(-0.262, 0.262, i / 12), 0.025])), [0.022, 0.022], c, { f: 'satin' }),
      tube(range(9, (i) => onTop(B, -0.019)([0, mix(-0.5, 0.02, i / 8)])), [0.022, 0.022], c, { f: 'satin', w: 1.2 }),
      ...[1, -1].flatMap((s) => [
        [[0, -0.05], [0.15, 0.015]], [[0, -0.06], [0.23, -0.2]], [[0.115, -0.13], [0.235, -0.05]], [[0, -0.17], [0.215, -0.305]], [[0, -0.275], [0.185, -0.405]], [[0, -0.375], [0.14, -0.485]],
      ].map(([a, b]) => rib([a[0] * s, a[1]], [b[0] * s, b[1]]))),
      // The shoulders the ribs end on, and the struts down to the foot.
      ...[1, -1].map((s) => tube([[0.24, 0.03], [0.238, -0.1], [0.225, -0.22], [0.205, -0.34], [0.17, -0.44], [0.12, -0.51]].map(([x, z]) => onTop(B, -0.022)([x * s, z])), [0.028, 0.028], c, { f: 'satin' })),
      ...[1, -1].flatMap((s) => [[-0.02, 0.02], [-0.2, -0.14], [-0.3, -0.36], [-0.42, -0.4]].map(([p, q]) => tube([onTop(B, -0.014)([(p < -0.35 ? 0.18 : p < -0.25 ? 0.21 : 0.232) * s, p]), ...[[0.2, mix(p, q, 0.55)], [0.085, q]].map(onSide(B, s, -0.014))], [0.026, 0.032], c, { f: 'satin' }))),
      ...holes.flatMap((h) => [1, -1].map((s) => lay(B, h.map(([x, z]) => [x * s, z]), '050507', { out: 0.0045, f: 'matte' }))),
      seam(B, [[0, 0.2], [0, 0.06]], line, 0.006),
      strip(B, { z: [0.2, 0.615], w: 0.048, up: 0.004, e: 14 }, '1a1b1f', { f: 'gloss' }), wheel(0.256, 0.32, 0.114, 0.06, '4a4d55', { j: 0 }),
      ...[0, 1, 2].map((i) => flank(B, 1, { z: [0.36 + i * 0.05, 0.385 + i * 0.05], y: [0.12, 0.12], h: 0.035, out: 0.006, e: 6 }, '050507', { f: 'matte', m: 1 })),
      flank(B, 1, { z: [0.05, 0.2], y: [0.226, 0.206], h: 0.023, out: 0.018, e: 6 }, '565a63', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.13, 0.036], y: [0.236, 0.228], h: 0.024, out: 0.018, deep: 0.05, e: 6 }, '565a63', { f: 'satin', j: 2 }),
      ...skates('e9ebef', 0.42, -0.44),
    ],
    joints: [roll(0.256, 0.32), press(1), press(1)], view: [-0.75, 0.75],
  };
}

/** Red running to black at the tail, where a thin rainbow shines from below. */
function aulaV9() {
  const B = form({ L: 1.185, w: [[-1, 0.28], [-0.45, 0.301], [0.1, 0.268], [0.6, 0.29], [1, 0.262]], t: [[-1, 0.2], [-0.42, 0.377], [0, 0.36], [0.55, 0.265], [1, 0.165]], n: 2.6, foot: 0.035, tail: 2.2, nose: 3.6, end: [0.1, 0.1] }), line = '3a0508';
  const back = B[0][0], mixed = (u) => [[0x34, 0xc8], [0x09, 0x1e], [0x0d, 0x29]].map(([p, q]) => Math.round(mix(p, q, u)).toString(16).padStart(2, '0')).join('');
  const under = (z) => { const [, a, f, t, n, m] = sect(B, z); return [z, a - 0.003, f + 0.003, t - 0.003, n, m]; };
  const at = [back, ...range(13, (i) => -0.545 + i * 0.045)], foot = [-0.24, -0.34, -0.42, -0.49, -0.54, -0.572].map((z) => [abs(sideAt(B, 1, 0.075, z)) + 0.002, 0.068, z]);
  const tail = [...foot, [0, 0.068, back - 0.002], ...foot.map(([x, y, z]) => [-x, y, z]).reverse()];
  return {
    parts: [
      ...range(13, (i) => hull([...(i ? [under(at[i] - 0.03), ...range(3, (k) => sect(B, mix(at[i], at[i + 1], k / 2)))] : range(6, (k) => sect(B, mix(at[1], back, cos((k / 5) * PI / 2))))), under(at[i + 1] + 0.03)], mixed(i / 13), { f: 'satin' })),
      hull([under(at[13] - 0.03), ...range(13, (k) => sect(B, mix(at[13], B.at(-1)[0], sin((k / 12) * PI / 2))))], 'c81e29', { f: 'satin' }),
      hull(B.map(([z, a, , , , m]) => [z * 0.98, a * 0.86, 0, 0.06, 5, m]), '101114', { f: 'satin' }), ...lights(tail, ['f0503c', 'f7c12c', '4fd08a', '35bfe6', '4f7cf0', 'd050d0'], 0.013),
      seam(B, [[0, 0.56], [0, 0.42]], line, 0.006), seam(B, [[0, 0.18], [0, 0.03]], line, 0.006),
      strip(B, { z: [0.17, 0.43], w: 0.048, up: 0.005, e: 5 }, '0b0b0d', { f: 'gloss' }), wheel(0.23, 0.305, 0.112, 0.06, '2b2d32', { j: 0 }), strip(B, { z: [0.45, 0.525], w: 0.022, up: 0.012, e: 4 }, '1b1c20', { f: 'gloss' }),
      over(B, 1, [[0, 0.022], [0.13, 0.022], [0.235, 0.032]], [[0.25, 0.1], [0.205, 0.3], [0.155, 0.49]], line, 0.0065, { m: 1 }),
      flank(B, 1, { z: [0.04, 0.2], y: [0.216, 0.197], h: 0.024, out: 0.02, e: 4 }, '1f2024', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.155, 0.026], y: [0.226, 0.218], h: 0.025, out: 0.02, e: 4 }, '1f2024', { f: 'gloss', j: 2 }),
      ...port(0.59, 0.085), ...skates('e9ebef', 0.4, -0.4),
    ],
    joints: [roll(0.23, 0.305), press(1), press(1)], view: VIEW,
  };
}
const mice = {
  'g-microcenter-621376': m54(), 'g-microcenter-620470': gm98(), 'g-microcenter-624629': g203(), 'g-microcenter-694707': rival3(), 'g-microcenter-701912': pulsar(), 'g-microcenter-708901': sc900(),
  'g-microcenter-702305': o3(), 'g-microcenter-702307': d3(), 'g-microcenter-706323': m916(), 'g-microcenter-710779': yunzii(), 'g-microcenter-711731': a950(), 'g-microcenter-608589': g403(),
  'g-microcenter-694761': rival3w(), 'g-microcenter-706322': m998(), 'g-microcenter-710095': akko(), 'g-microcenter-710928': m997(), 'g-microcenter-713827': aulaV9(),
};

/* ---------- Mouse pads. 1 = 100 mm, their true sizes. ---------- */
const FLAT = [-0.4, 0.88];
const upright = (q) => ({ ...q, r: [-90, 0, 0] });
/** Only what is inside [left, right, near, far] of an outline. */
const within = (pts, [l, r, b, t]) => [[0, l, 1], [0, r, -1], [1, b, 1], [1, t, -1]].reduce((poly, [k, at, s]) => poly.flatMap((p, i) => {
  const q = poly[(i + 1) % poly.length], [a, c] = [(p[k] - at) * s, (q[k] - at) * s], mid = () => { const u = a / (a - c); return [mix(p[0], q[0], u), mix(p[1], q[1], u)]; };
  return a >= 0 ? (c >= 0 ? [p] : [p, mid()]) : c >= 0 ? [mid()] : [];
}), pts);
const area = (p) => p.reduce((q, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return q + x * b - a * y; }, 0) / 2;
const flow = (pts, k = 8) => { const v = (i) => pts[max(0, min(pts.length - 1, i))]; return pts.flatMap((p, i) => (i === pts.length - 1 ? [p] : range(k, (j) => { const f = j / k; return p.map((b, q) => { const [a, c, d] = [v(i - 1)[q], v(i + 1)[q], v(i + 2)[q]]; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }); }))); };
/** A brush stroke along a way, `w` wide from its start to its end, round at both. */
const stroke = (way, w) => {
  const p = flow(way), n = p.length - 1, half = (i) => curve(w)(i / n) / 2;
  const dir = (i) => { const [a, b] = [p[max(0, i - 1)], p[min(n, i + 1)]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const side = (s) => p.map(([x, y], i) => { const [a, b] = dir(i); return [x - b * half(i) * s, y + a * half(i) * s]; });
  const cap = (i, from) => { const [a, b] = dir(i), q = Math.atan2(b, a) + from; return range(11, (k) => { const v = q - ((k + 1) * PI) / 12; return [p[i][0] + cos(v) * half(i), p[i][1] + sin(v) * half(i)]; }); };
  return [...side(1), ...cap(n, PI / 2), ...side(-1).reverse(), ...cap(0, -PI / 2)];
};
/** A print on the cloth: outlines as seen from above, `y` its height, kept inside `room`. */
const print = (pts, c, y, room, f = 'cloth') => { const q = room ? within(pts, room) : pts; return q.length < 3 || abs(area(q)) < 0.002 ? [] : [upright(cut(area(q) < 0 ? [...q].reverse() : q, 0.006, c, [0, y - 0.001, 0], { e: 0.001, f }))]; };
const oval = ([x, y], a, b = a, turnBy = 0, n = 24) => range(n, (i) => { const q = (i / n) * 2 * PI, [p, o] = [a * cos(q), b * sin(q)]; return [x + p * cos(turnBy) - o * sin(turnBy), y + p * sin(turnBy) + o * cos(turnBy)]; });
const slab = (X, Z, r) => rounded([[-X, -Z, r], [X, -Z, r], [X, Z, r], [-X, Z, r]]);
/** Thread over an edge: an outline with a small stitch every `step`. */
const stitched = (pts, open, step = 0.09, deep = 0.012) => pts.flatMap((p, i) => {
  if (open && i === pts.length - 1) return [p];
  const q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.round(l / step);
  return n < 2 ? [p] : range(n * 2, (k) => { const u = k / (n * 2), o = k % 2 ? deep : 0; return [mix(p[0], q[0], u) + ((q[1] - p[1]) / l) * o, mix(p[1], q[1], u) - ((q[0] - p[0]) / l) * o]; });
});
/** A mat lying flat. */
const flatMat = ({ w, d, t, r, top = '2a2c31', base = '17181b', skin = 0.35, f = 'cloth', hem, wide = 0.05 }) => {
  const [X, Z] = [w / 2, d / 2], under = t * (1 - skin), over = t * skin, line = slab(X, Z, r);
  return [
    upright(cut(line, under, base, [0, under / 2, 0], { e: under * 0.3, f: 'rubber' })), upright(cut(line, over + 0.002, top, [0, under + over / 2, 0], { e: over * 0.45, f })),
    ...(hem ? [upright(cut(stitched(slab(X + 0.008, Z + 0.008, r)), t + 0.004, hem, [0, t / 2 + 0.004, 0], { e: 0.006, f: 'matte', h: [slab(X - wide, Z - wide, max(0.03, r - wide)).reverse()] }))] : []),
  ];
};
/**
 * A long mat, one end rolled up. `w`: its whole length; `turns`: of the roll; `R`: the roll's size; `side`: the end that is rolled (-1 left).
 * `art(room)`: its print, kept to what lies flat.
 */
const rolled = ({ w, d, t, r = 0.1, turns = 1.4, R = 0.4, side = -1, top = '2a2c31', base = '17181b', hem, art, wide = 0.05 }) => {
  const Z = d / 2, gap = max(t * 1.75, 0.05), n = Math.round(turns * 28), all = turns * 2 * PI, used = R * all - (gap * all * all) / (4 * PI);
  const free = w / 2, end = -w / 2 + used, under = t * 0.65;
  const coil = (a, b) => {
    const at = (k, i) => { const g = (i / n) * all, q = R - (g / (2 * PI)) * gap; return [end - (q - k) * sin(g), R - (q - k) * cos(g)]; };
    return [...range(n + 1, (i) => at(a, i)), ...range(n + 1, (i) => at(b, n - i))];
  };
  const line = rounded([[end - 0.02, -Z], [free, -Z, r], [free, Z, r], [end - 0.02, Z]]);
  const ribbon = (a, b, deep, z, c, f) => cut(coil(a, b), deep, c, [0, 0, z], { e: 0.003, f });
  const parts = [
    upright(cut(line, under, base, [0, under / 2, 0], { e: under * 0.3, f: 'rubber' })), upright(cut(line, t - under + 0.002, top, [0, (t + under) / 2, 0], { e: 0.004, f: 'cloth' })),
    ribbon(0, under, d, 0, base, 'rubber'), ribbon(under - 0.002, t, d - 0.006, 0, top, 'cloth'),
  ];
  if (hem) {
    const [o, i] = [0.008, wide];
    parts.push(upright(cut([...stitched(rounded([[end, -Z - o], [free + o, -Z - o, r], [free + o, Z + o, r], [end, Z + o]]), 1), ...rounded([[end, Z - i], [free - i, Z - i, max(0.03, r - i)], [free - i, -Z + i, max(0.03, r - i)], [end, -Z + i]])], t + 0.004, hem, [0, t / 2 + 0.004, 0], { e: 0.005, f: 'matte' })));
    for (const s of [-1, 1]) parts.push(ribbon(-0.004, t + 0.004, i, s * (Z + o - i / 2), hem, 'matte'));
  }
  if (side > 0) return [...parts.map(twin), ...(art ? art([-free + wide, -end - 0.02, -Z + wide, Z - wide], t + 0.004) : [])];
  return [...parts, ...(art ? art([end + 0.02, free - wide, -Z + wide, Z - wide], t + 0.004) : [])];
};

/** Fine steel-blue rubber dots, a thin mat: the smallest of the plain ones. */
const dm06 = () => [...mat({ w: 2.6, d: 2.1, t: 0.03, r: 0.16, L: 0.95, rise: 0.42, power: 2, top: '2c2d32', base: '1b1c20', flip: 1 })];

/** Black and grey: slanted fields, and a ring with cross lines where the mouse is held. */
const aim = () => rolled({ w: 8, d: 4, t: 0.034, r: 0.12, turns: 1.2, R: 0.36, side: -1, hem: '4a4d54', top: '2a2c31', art: (room, y) => [
  ...print([[-1.4, -2.2], [0.1, -2.2], [1.9, 2.2], [0.4, 2.2]], '3f4249', y, room), ...print([[0.3, -2.2], [0.55, -2.2], [2.35, 2.2], [2.1, 2.2]], '565a62', y, room), ...print([[-2.3, -2.2], [-1.75, -2.2], [0.05, 2.2], [-0.5, 2.2]], '34373d', y, room),
  ...[[2.45, 0.95, '6d727b'], [2.45, 0.5, '565a62']].map(([x, q, c]) => ({ ...ring([q, 0.012], c, [x, y - 0.008, 0], { r: [90, 0, 0], f: 'matte' }) })),
  ...[[2.45, 1.35, 0.018, 0.5], [2.45, -1.35, 0.018, 0.5], [1.12, 0, 0.5, 0.018], [3.6, 0, 0.3, 0.018]].map(([x, z, a, b]) => box([a, 0.008, b, 0.003], '6d727b', [x, y, z], { f: 'matte' })),
] });

/** The small one for the road: worn olive plates between dark lanes, under a heavy hem. */
function tuf() {
  const room = [-1.7, 1.7, -1.2, 1.2], y = 0.026, lean = (x, w, a, b) => [[x + a * 0.62, a], [x + w + a * 0.62, a], [x + w + b * 0.62, b], [x + b * 0.62, b]];
  return [
    ...flatMat({ w: 3.6, d: 2.6, t: 0.022, r: 0.2, hem: '1c1d21', top: '2a2b2e', wide: 0.09 }),
    ...[[-2.35, 0.75, -1.3, 1.3, '484b45'], [-1.42, 0.62, -0.15, 1.3, '53564f'], [-1.42, 0.62, -1.3, -0.32, '3e403c'], [-0.62, 0.95, -1.3, 0.42, '484b45'], [-0.62, 0.95, 0.6, 1.3, '3e403c'], [0.5, 0.5, -0.5, 1.3, '53564f'], [0.5, 0.5, -1.3, -0.68, '42453f'], [1.18, 1.3, 0.1, 1.3, '42453f'], [1.18, 1.3, -1.3, -0.08, '484b45']].flatMap(([x, w, a, b, c]) => print(lean(x, w, a, b), c, y, room)),
    // The honeycomb weave shows on the plates as rows of fine ribs.
    ...range(7, (i) => print(lean(-2.3 + i * 0.1, 0.018, -1.25, 1.25), '62665d', y + 0.004, room)).flat(), ...range(8, (i) => print(lean(-0.55 + i * 0.11, 0.018, -1.25, 0.38), '62665d', y + 0.004, room)).flat(),
  ];
}

/** Four millimetres, camouflage in stone greys, folded over to show the dotted rubber. */
function camo() {
  const [X, Z, t] = [2.4, 2.0, 0.044], r = chance(5), fold = 0.75, R = 0.13, room = [-X + 0.05, fold, -Z + 0.05, Z - 0.05], line = rounded([[-X, -Z, 0.16], [fold, -Z], [fold, Z], [-X, Z, 0.16]]);
  const patch = ([x, y], s) => { const n = 13, k = range(n, () => 0.5 + r() * 0.75), q = r() * PI, long = 1 + r() * 0.7, p = range(n, (i) => { const v = (i / n) * 2 * PI, l = s * k[i]; const [a, b] = [l * long * cos(v), l * sin(v)]; return [x + a * cos(q) - b * sin(q), y + a * sin(q) + b * cos(q)]; });
    // The corners taken off, once.
    return p.flatMap((v, i) => { const w = p[(i + 1) % n]; return [[mix(v[0], w[0], 0.27), mix(v[1], w[1], 0.27)], [mix(v[0], w[0], 0.73), mix(v[1], w[1], 0.73)]]; }); };
  const spread = (c, n, s, y, off) => range(n, (i) => print(patch([-X + (((i + off) * 0.618) % 1) * (X + fold), -Z + ((i + 0.5) / n) * 2 * Z], s * (0.75 + r() * 0.5)), c, y, room)).flat();
  const bend = (a, b, c, f, deep, z = 0) => cut([...range(17, (i) => { const g = (i / 16) * PI; return [fold + (R + t - a) * sin(g), R + t - (R + t - a) * cos(g)]; }), ...range(17, (i) => { const g = PI - (i / 16) * PI; return [fold + (R + t - b) * sin(g), R + t - (R + t - b) * cos(g)]; })], deep, c, [0, 0, z], { e: 0.004, f });
  // The flap: what is left beyond the fold, upside down.
  const reach = X - fold - R * PI, far = fold - reach, high = 2 * R + 2 * t, flap = rounded([[far, -Z, 0.16], [fold + 0.01, -Z], [fold + 0.01, Z], [far, Z, 0.16]]);
  return [
    upright(cut(line, 0.028, '17181b', [0, 0.014, 0], { e: 0.008, f: 'rubber' })), upright(cut(line, 0.018, '7f838b', [0, 0.035, 0], { e: 0.004, f: 'cloth' })),
    ...spread('5a5e68', 11, 0.42, t + 0.004, 0.2), ...spread('b9b9b4', 10, 0.36, t + 0.008, 3.4), ...spread('3b3e48', 11, 0.27, t + 0.012, 7.1), ...spread('d3d2cb', 7, 0.15, t + 0.016, 1.7),
    bend(0, 0.028, '1d1e22', 'rubber', 2 * Z), bend(0.027, t, '7f838b', 'cloth', 2 * Z - 0.006), ...[-1, 1].map((v) => bend(-0.006, t + 0.006, '26282d', 'matte', 0.06, v * (Z - 0.02))),
    upright(cut(flap, 0.028, '1d1e22', [0, high - 0.014, 0], { e: 0.008, f: 'rubber' })), upright(cut(flap, 0.018, '7f838b', [0, high - 0.035, 0], { e: 0.004, f: 'cloth' })),
    // The black edge, all round.
    upright(cut([[fold, -Z - 0.01], [fold, -Z + 0.05], ...rounded([[fold, -Z + 0.05], [-X + 0.05, -Z + 0.05, 0.11], [-X + 0.05, Z - 0.05, 0.11], [fold, Z - 0.05]]).slice(1, -1), [fold, Z - 0.05], [fold, Z + 0.01], ...rounded([[fold, Z + 0.01], [-X - 0.01, Z + 0.01, 0.16], [-X - 0.01, -Z - 0.01, 0.16], [fold, -Z - 0.01]]).slice(1, -1)], t + 0.018, '26282d', [0, (t + 0.018) / 2, 0], { e: 0.006, f: 'matte' })),
    upright(cut([[fold, -Z - 0.01], [fold, -Z + 0.05], ...rounded([[fold, -Z + 0.05], [far + 0.05, -Z + 0.05, 0.11], [far + 0.05, Z - 0.05, 0.11], [fold, Z - 0.05]]).slice(1, -1), [fold, Z - 0.05], [fold, Z + 0.01], ...rounded([[fold, Z + 0.01], [far - 0.01, Z + 0.01, 0.16], [far - 0.01, -Z - 0.01, 0.16], [fold, -Z - 0.01]]).slice(1, -1)], t + 0.012, '3a3d44', [0, high - t / 2, 0], { e: 0.006, f: 'matte' })),
    // Rows of raised dots in the rubber.
    ...range(12, (i) => box([reach - 0.16, 0.008, 0.02, 0.004], '34373d', [far + reach / 2, high + 0.002, -1.76 + i * 0.32], { f: 'rubber' })),
  ];
}

/** Currents in five blues, no stitched edge; its right end still rolled. */
function ocean() {
  const [navy, blue, sky, cyan, pale] = ['0f4fae', '1670d8', '2f9bea', '1fc0f2', '9be4ee'];
  const nested = (way, list) => (room, y) => list.flatMap(([w, c], i) => print(stroke(way, w.map(([u, v]) => [u, v])), c, y + i * 0.004, room));
  const eye = [[-2.0, -0.95], [-1.35, -1.0], [-0.6, -0.45], [0.35, 0.5], [1.5, 1.05], [2.7, 1.15]];
  return rolled({ w: 9.15, d: 4.6, t: 0.032, r: 0.14, turns: 0.95, R: 0.36, side: 1, top: blue, base: '1b1c20', wide: 0.012, art: (room, y) => [
    ...nested([[-5, 1.85], [-3.9, 1.7], [-3.1, 1.15], [-3.15, 0.4], [-3.9, 0.02], [-5, 0.05]], [[[[0, 0.72], [1, 0.8]], navy], [[[0, 0.34], [1, 0.4]], pale]])(room, y),
    ...nested([[-5, -1.35], [-4.2, -1.3], [-3.7, -1.9], [-3.6, -2.8]], [[[[0, 0.9], [1, 1.0]], sky], [[[0, 0.55], [1, 0.6]], pale], [[[0, 0.22], [1, 0.26]], cyan]])(room, y),
    ...nested([[-2.6, 2.9], [-2.0, 1.6], [-0.9, 1.35], [0.1, 1.75], [0.7, 2.9]], [[[[0, 0.66], [1, 0.66]], cyan], [[[0, 0.3], [1, 0.3]], pale]])(room, y),
    ...nested([[-3.4, -2.9], [-1.5, -2.45], [0.6, -1.5], [2.1, -0.65], [4.6, -0.25]], [[[[0, 0.62], [1, 0.9]], pale], [[[0, 0.3], [1, 0.46]], cyan]])(room, y),
    ...nested([[0.8, -2.9], [2.0, -1.85], [4.6, -1.4]], [[[[0, 0.62], [1, 0.62]], navy], [[[0, 0.3], [1, 0.3]], sky]])(room, y),
    ...nested(eye, [[[[0, 2.1], [0.45, 1.75], [1, 1.35]], navy], [[[0, 1.65], [0.45, 1.3], [1, 0.95]], blue], [[[0, 1.25], [0.45, 0.92], [1, 0.62]], cyan], [[[0, 0.85], [0.45, 0.58], [1, 0.36]], navy], [[[0, 0.48], [0.45, 0.32], [1, 0.16]], pale]])(room, y + 0.008),
  ] });
}

/** Woven waves of grey that close up towards the right; a thin mark down its left. */
const sheath = () => rolled({ w: 9, d: 4, t: 0.034, r: 0.14, turns: 1.1, R: 0.34, side: -1, hem: '3a3d44', top: '2a2c33', art: (room, y) => [
  ...range(17, (i) => print(stroke([[-0.9 + i * 0.17, -2.2], [0.1 + i * 0.2, -1.0], [0.3 + i * 0.235, 0.1], [1.2 + i * 0.22, 1.1], [1.7 + i * 0.24, 2.2]], [[0, 0.018], [0.5, 0.018 + i * 0.0045], [1, 0.02 + i * 0.002]]), i % 3 ? '50545e' : '6a6f7b', y, room)).flat(),
] });

/** Black going to deep red in slanted threads, thickest at the right. */
const scabbard = () => rolled({ w: 9, d: 4, t: 0.034, r: 0.14, turns: 1.3, R: 0.4, side: -1, hem: '17181b', top: '27262b', art: (room, y) => [
  ...print([[0.0, -2.1], [5, -2.1], [5, 2.1], [2.3, 2.1]], '3b1a20', y, room), ...print([[1.5, -2.1], [5, -2.1], [5, 2.1], [3.8, 2.1]], '521a22', y + 0.004, room),
  ...range(26, (i) => { const x = -0.9 + i * 0.2, w = 0.02 + i * 0.0026; return print([[x, -2.1], [x + w, -2.1], [x + 2.3 + w, 2.1], [x + 2.3, 2.1]], i < 8 ? '5a1c24' : i < 16 ? '86202b' : 'b02634', y + 0.008, room); }).flat(),
] });

/** Night woods: ribbons of lime, teal and violet over indigo, leaves in front, stars above. */
function spellbound() {
  const leaf = ([x, y], l, way, c) => [c, [[0, 0], [l * 0.3, l * 0.17], [l * 0.65, l * 0.16], [l, 0], [l * 0.65, -l * 0.16], [l * 0.3, -l * 0.17]].map(([a, b]) => [x + a * cos(way) - b * sin(way), y + a * sin(way) + b * cos(way)])];
  const spray = (at, l, c, n = 5, from = 0.5, to = 2.6) => range(n, (i) => leaf(at, l * (0.8 + 0.2 * sin((PI * i) / (n - 1))), mix(from, to, i / (n - 1)), c));
  const twinkle = ([x, y], q) => range(10, (i) => { const v = PI / 2 + (i * PI) / 5, l = i % 2 ? q * 0.4 : q; return [x + l * cos(v), y + l * sin(v)]; });
  return rolled({ w: 9, d: 4, t: 0.044, r: 0.14, turns: 1.0, R: 0.36, side: 1, hem: '101114', top: '2b2a66', art: (room, y) => [
    ...[
      [[[-5, 1.0], [-3.4, 1.35], [-2.2, 0.85], [-1.0, 1.3], [0.2, 1.7], [1.6, 1.3], [3.2, 1.6], [5, 1.2]], [[0, 0.5], [0.5, 0.85], [1, 0.5]], '1f8f9c'], [[[-5, 0.35], [-3.6, 0.55], [-2.4, 0.2], [-1.2, 0.65], [0, 0.95], [1.2, 0.5], [2.6, 0.85], [5, 0.3]], [[0, 0.3], [0.45, 0.6], [1, 0.35]], 'c9d43a'],
      [[[-5, -0.5], [-3.2, -0.35], [-1.6, -0.75], [0.2, -0.2], [1.8, -0.55], [3.2, -0.1], [5, -0.6]], [[0, 0.8], [0.5, 1.0], [1, 0.8]], '7a4fc0'], [[[-5, -0.62], [-3.2, -0.5], [-1.6, -0.9], [0.2, -0.36], [1.8, -0.7], [3.2, -0.25], [5, -0.7]], [[0, 0.3], [0.5, 0.42], [1, 0.3]], 'a884e0'],
      [[[-5, -1.7], [-3.0, -1.35], [-1.4, -1.85], [0.4, -1.45], [2.0, -1.8], [5, -1.4]], [[0, 0.9], [0.5, 1.0], [1, 0.9]], '1d1a4a'],
    ].flatMap(([way, w, c], i) => print(stroke(way, w), c, y + i * 0.004, room)),
    ...[...spray([-3.7, -1.9], 1.15, '2b9a8a'), ...spray([-1.7, -2.0], 0.95, '3f7fd8', 4), ...spray([0.5, -1.95], 1.2, 'e8712f', 5), ...spray([2.0, -1.95], 0.9, '2b9a8a', 4), ...spray([-2.9, 2.0], 0.75, '3f9fe0', 4, -2.5, -0.7), ...spray([0.9, 2.0], 0.7, 'd2407f', 4, -2.5, -0.7)].flatMap(([c, p]) => print(p, c, y + 0.02, room)),
    ...[[-4.0, 1.55, 0.16], [-1.9, 1.62, 0.12], [-0.3, 0.15, 0.13], [1.9, 1.75, 0.15], [-2.6, -0.35, 0.1]].flatMap(([a, b, q]) => print(twinkle([a, b], q), 'ffe9b0', y + 0.024, room, 'matte')),
    ...[[-3.2, -0.05, 0.08], [-0.9, 1.45, 0.07], [0.9, 0.2, 0.09], [1.5, 1.0, 0.06], [-1.4, -0.35, 0.06]].flatMap(([a, b, q]) => print(oval([a, b], q, q * 0.85, 0, 14), 'e8447f', y + 0.024, room)),
  ] });
}

/** A line of light round an outline, its colour changing on the way. */
const ringOf = (line, y, t, hues, o) => { const p = line.concat([line[0]]), long = p.map((q, i) => (i ? Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0)), all = sum(long); let at = 0; const marks = long.map((l) => (at += l) / all);
  const point = (u) => { const i = max(1, marks.findIndex((m) => m >= u - 1e-9)), k = (u - marks[i - 1]) / (marks[i] - marks[i - 1] || 1); return [mix(p[i - 1][0], p[i][0], k), y, -mix(p[i - 1][1], p[i][1], k)]; };
  return hues.map((c, i) => { const [a, b] = [i / hues.length, (i + 1) / hues.length]; return tube([point(a), ...p.map(([x, z], k) => [marks[k], [x, y, -z]]).filter(([m]) => m > a + 0.002 && m < b - 0.002).map(([, v]) => v), point(b)], [t, t], c, { f: 'glow', ...o }); }); };
const sum = (l) => l.reduce((a, b) => a + b, 0);

/** Soft cloth with a clear cord of light round it, two colours; its control box sits on the far edge. */
const prism = () => [
  ...flatMat({ w: 3.2, d: 2.7, t: 0.04, r: 0.14, top: '2a2c31', base: '141518' }),
  ...ringOf(slab(1.615, 1.365, 0.15), 0.034, 0.026, ['ff5a2e', 'ff5a2e', 'ff7a2e', 'c94fe0', '6a5cf7', '4f7cf0', '4f7cf0', '6a5cf7', 'c94fe0', 'ff7a2e']),
  box([0.62, 0.13, 0.26, 0.04], '1f2024', [-1.1, 0.066, -1.4], { f: 'satin' }), box([0.5, 0.012, 0.16, 0.005], '33363c', [-1.1, 0.132, -1.4], { f: 'gloss' }), cyl([0.045, 0.045, 0.02, 0.006], '6d727b', [-0.95, 0.142, -1.4], { f: 'gloss' }),
  tube([[-1.1, 0.06, -1.5], [-1.1, 0.05, -1.72], [-0.9, 0.024, -1.92], [-0.4, 0.022, -1.96], [0.1, 0.022, -1.85]], [0.024, 0.022], '1c1d21', { f: 'rubber' }),
];
/** A hard, finely grained plate, thin as a coin, lit on every side; a clip for the mouse's cable at the top. */
const firefly = () => [
  ...flatMat({ w: 3.55, d: 2.55, t: 0.032, r: 0.2, top: '25272c', base: '101114', f: 'satin', skin: 0.3 }),
  ...ringOf(slab(1.785, 1.285, 0.21), 0.017, 0.018, ['ff7a1e', 'ff4a2e', 'ff3b5a', 'd050d0', '8a5ae6', '4f7cf0', '35bfe6', '3fe08a', '44d62c', '8fe02e', 'e8e02e', 'ffb52e']),
  // The grain: fine lines pressed in.
  ...range(16, (i) => box([3.3, 0.005, 0.008, 0.002], '34373d', [0, 0.0335, -1.1 + i * 0.147], { f: 'matte' })),
  upright(cut(rounded([[-0.42, 1.12, 0.05], [0.42, 1.12, 0.05], [0.34, 1.48, 0.06], [-0.34, 1.48, 0.06]]), 0.1, '1a1b1f', [0, 0.066, 0], { e: 0.02, f: 'satin' })),
  box([0.3, 0.05, 0.12, 0.02], '34373d', [0.1, 0.12, -1.32], { f: 'rubber' }), box([0.05, 0.06, 0.13, 0.01], '08080a', [0.1, 0.13, -1.32]),
  tube([[-0.2, 0.06, -1.45], [-0.2, 0.05, -1.66], [0, 0.026, -1.86], [0.5, 0.024, -1.92], [1.1, 0.024, -1.8]], [0.026, 0.024], '1c1d21', { f: 'rubber' }),
];
/** Close, stiff cloth with a low hem all round and a pink tag out of its right side. */
const performance = () => [
  ...flatMat({ w: 4.5, d: 4, t: 0.04, r: 0.14, hem: '43464d', top: '292b30', wide: 0.06 }),
  box([0.2, 0.014, 0.26, 0.005], 'f0288a', [2.3, 0.024, -1.35], { f: 'satin' }), box([0.02, 0.016, 0.2, 0.004], 'ff7ab8', [2.37, 0.024, -1.35], { f: 'matte' }),
];
/** Four thick millimetres with a smooth turned edge; one side curling, as it comes out of its tube. */
const sony = () => rolled({ w: 4.8, d: 4, t: 0.044, r: 0.2, turns: 0.62, R: 0.4, side: 1, hem: '1c1d21', top: '31343a', base: '101114', wide: 0.04 });
/** Leathery, not cloth: a tight grain, stitched all round, a black tab with green thread at its far corner. */
const strider = () => [
  ...rolled({ w: 9.4, d: 4.1, t: 0.034, r: 0.24, turns: 1.6, R: 0.46, side: -1, hem: '3f4248', top: '282a2f', base: '1b1d1f' }).map((q) => (q.f === 'cloth' ? { ...q, f: 'satin' } : q)),
  box([0.1, 0.012, 0.52, 0.005], '0a0a0c', [4.62, 0.043, -1.35], { f: 'satin' }), ...range(5, (i) => box([0.045, 0.012, 0.05, 0.004], '44d62c', [4.62, 0.046, -1.53 + i * 0.09], { f: 'satin' })),
];

/** A cushion for the wrist: a low pillow in smooth cloth, a red seam round it, on a rubber foot. */
function wristRest() {
  const line = (g) => slab(1.14 - g, 0.44 - g, 0.12 - g * 0.5);
  return [
    upright(cut(line(0.015), 0.05, '101114', [0, 0.025, 0], { e: 0.012, f: 'rubber' })), upright(cut(line(0), 0.13, '26282d', [0, 0.1, 0], { e: 0.03, f: 'cloth' })),
    blob([1.115, 0.09, 0.415, 6], '2d2f35', [0, 0.14, 0], { f: 'cloth' }),
    ...ringOf(line(-0.006), 0.168, 0.011, ['e0202c', 'e0202c'], { f: 'satin' }), ...ringOf(line(-0.004), 0.052, 0.008, ['8c1620', '8c1620'], { f: 'satin' }),
  ];
}

/** One hand's keypad, seen from above in the maker's order: keys away from you, palm towards you, thumb on the right. */
function tartarus() {
  const S = 1 / 330, P = (x, y) => [(x - 1090) * S, (y - 790) * S], hues = ['f0503c', 'f5b52c', '6fd63c', '35bfe6', 'a050f0'];
  const plate = (pts, h, c, y, o) => { const q = pts.map(([x, v]) => { const [a, b] = P(x, v); return [a, -b]; }); return upright(cut(area(q) < 0 ? q.reverse() : q, h, c, [0, y, 0], o)); };
  const soft = (pts) => rounded(pts.map(([x, y, r]) => [x, y, r]));
  const cols = [[962, 566, 5], [1022, 543, 3], [1080, 536, 2], [1139, 530, 1], [1201, 526, 1]], keys = cols.flatMap(([x, y, lean], i) => range(i === 4 ? 3 : 4, (k) => [x + k * lean * 1.6, y + k * 54.5, lean, i, k]));
  const at = (x, y, h) => { const [a, b] = P(x, y); return [a, h, b]; };
  return {
    parts: [
      // The deck in two layers, and the light between the keys: a strip for each column.
      plate(soft([[905, 515, 14], [1238, 484, 14], [1246, 770, 10], [1180, 800, 20], [985, 830, 20], [938, 772, 12]]), 0.14, '24262b', 0.09, { e: 0.03, f: 'satin' }), plate(soft([[914, 522, 12], [1232, 492, 12], [1240, 764, 10], [1170, 796, 18], [988, 822, 18], [945, 768, 10]]), 0.06, '2f3237', 0.185, { e: 0.02, f: 'satin' }),
      ...cols.map(([x, y, lean], i) => { const n = i === 4 ? 3 : 4, e = n * 54.5 - 27, q = lean * 1.6 * n; return plate([[x - 30, y - 30], [x + 30, y - 32], [x + 30 + q, y + e], [x - 30 + q, y + e + 2]], 0.02, hues[i], 0.214, { e: 0.003, f: 'glow' }); }),
      ...keys.map(([x, y, lean, , k]) => ({ ...box([0.147, 0.1, 0.143, 0.022], '34373d', at(x, y, 0.27), { f: 'satin' }), r: [4 - k * 3, lean, 0], ...(x > 1190 && k === 0 ? { j: 0 } : {}) })),
      ...keys.map(([x, y, lean, i, k]) => ({ ...box([0.045, 0.006, 0.012, 0.002], hues[i], at(x, y - 12, 0.3215), { f: 'glow' }), r: [4 - k * 3, lean, 0], ...(x > 1190 && k === 0 ? { j: 0 } : {}) })),
      // The wheel in the last key's place, on edge between two lit cheeks.
      plate(soft([[1184, 688, 16], [1224, 685, 16], [1226, 762, 16], [1188, 764, 16]]), 0.03, '0b0b0d', 0.222, { e: 0.006, f: 'gloss' }), ...[-1, 1].map((s) => ({ ...cyl([0.092, 0.092, 0.008, 0.003], 'a050f0', [at(1205, 725, 0)[0] + s * 0.034, 0.25, at(1205, 725, 0)[2]], { r: [0, 0, 90], f: 'glow' }), j: 1 })),
      { ...wheel(0.25, at(0, 725, 0)[2], 0.1, 0.055, '4a4d55', { j: 1 }), at: at(1205, 725, 0.25) },
      // The palm rest: a high saddle, then the soft pad it runs into.
      hull([[0.02, 0.06, 0.02, 0.16, 2.6, 0.06], [0.05, 0.24, 0.01, 0.24, 2.8, 0.05], [0.16, 0.36, 0, 0.36, 2.8, 0.03], [0.34, 0.41, 0, 0.4, 2.8, 0.01], [0.52, 0.44, 0, 0.34, 3, -0.01], [0.7, 0.455, 0, 0.25, 3.2, -0.02], [0.84, 0.43, 0, 0.21, 3.2, -0.02], [0.92, 0.34, 0.01, 0.16, 3, -0.02], [0.945, 0.2, 0.03, 0.1, 2.6, -0.02]], '26282d', { f: 'satin' }),
      hull([[0.46, 0.1, 0.2, 0.33, 3, -0.01], [0.49, 0.36, 0.18, 0.38, 3.4, -0.01], [0.56, 0.42, 0.14, 0.36, 3.4, -0.015], [0.7, 0.44, 0.1, 0.285, 3.4, -0.02], [0.82, 0.41, 0.08, 0.24, 3.4, -0.02], [0.88, 0.3, 0.08, 0.2, 3, -0.02], [0.9, 0.12, 0.09, 0.15, 2.6, -0.02]], '34373d', { f: 'rubber' }),
      // The thumb's side: a leaning block, a stick in eight directions, a round key, the long key below.
      plate(soft([[1252, 590, 12], [1282, 588, 12], [1326, 630, 14], [1340, 700, 20], [1334, 790, 24], [1290, 834, 24], [1252, 800, 14]]), 0.24, '26282d', 0.13, { e: 0.05, f: 'satin' }), plate([[1236, 700], [1262, 690], [1262, 800], [1236, 800]], 0.12, '1a1b1f', 0.08, { e: 0.02 }),
      ...[[1293, 656, 'ff8a2e'], [1293, 677, '4fd04a'], [1293, 698, '35a8e6']].map(([x, y, c]) => box([0.028, 0.01, 0.016, 0.004], c, at(x, y, 0.252), { r: [0, 20, 0], f: 'glow' })),
      cyl([0.052, 0.058, 0.05, 0.016], '4d515a', at(1275, 754, 0.268), { f: 'satin' }), cyl([0.115, 0.12, 0.03, 0.01], '101114', at(1306, 802, 0.255)),
      ...range(8, (i) => { const [a, h, b] = at(1306, 802, 0.29), q = (i * PI) / 4; return { ...box([0.05, 0.036, 0.05, 0.012], '3d4047', [a + cos(q) * 0.078, h, b + sin(q) * 0.078], { r: [0, -q * deg, 0], f: 'satin' }), j: 2 }; }), { ...cyl([0.07, 0.076, 0.09, 0.026], '565a63', at(1306, 802, 0.315), { f: 'rubber' }), j: 2 },
      { ...plate(soft([[1244, 878, 8], [1318, 832, 10], [1360, 872, 10], [1284, 938, 10]]), 0.1, '2d2f35', 0.12, { e: 0.02, f: 'satin' }), j: 3 }, plate(soft([[1240, 878, 8], [1318, 828, 10], [1365, 872, 10], [1284, 944, 10]]), 0.016, 'a050f0', 0.066, { e: 0.004, f: 'glow' }), plate([[1230, 800], [1316, 800], [1312, 880], [1236, 900]], 0.09, '26282d', 0.05, { e: 0.01 }),
      plate([[980, 790], [1225, 790], [1215, 850], [1000, 850]], 0.1, '1a1b1f', 0.055, { e: 0.02 }),
      tube([at(1277, 600, 0.12), at(1277, 540, 0.07), at(1277, 480, 0.03), at(1250, 420, 0.026), at(1120, 392, 0.026), at(1000, 410, 0.026)], [0.03, 0.024], '1c1d21', { f: 'rubber' }),
    ],
    joints: [{ label: 'Press the key', to: [0, -0.035, 0], press: 1 }, { label: 'Roll the wheel', at: at(1205, 725, 0.25), axis: [1, 0, 0], by: 150 }, { label: 'Tilt the stick', at: at(1306, 802, 0.27), axis: [1, 0, -0.4], by: 12, press: 1 }, { label: 'Press the thumb key', to: [0, -0.03, 0], press: 1 }],
    view: [-0.35, 0.78],
  };
}

/** The cable's stand: a heavy round foot over a rainbow, two springs, and the catch they carry. */
function bungee() {
  const spring = (x) => { const n = 26; return { ...turn([[0, -0.33], ...range(n * 2 + 1, (i) => [i % 2 ? 0.03 : 0.022, -0.33 + (i / (n * 2)) * 0.66]), [0, 0.33]], '9ba0aa', [x, 0.75, 0], { f: 'metal' }), r: [0, 0, x > 0 ? -2 : 2] }; };
  const glow = ['f0503c', 'f58a2e', 'f7c12c', '6fd63c', '35d68a', '35bfe6', '4f7cf0', '8a5ae6', 'd050d0', 'f0509a'];
  // The catch from the front: a block with a keyhole in its top for the cable.
  const head = [[-0.14, -0.12], [0.14, -0.12], [0.155, 0.08], [0.12, 0.12], [0.02, 0.12], [0.022, 0.085], [0.036, 0.062], [0.032, 0.036], [0, 0.022], [-0.032, 0.036], [-0.036, 0.062], [-0.022, 0.085], [-0.02, 0.12], [-0.12, 0.12], [-0.155, 0.08]];
  return {
    parts: [
      turn([[0, 0], [0.43, 0, 0.01], [0.43, 0.04, 0.01], [0, 0.04]], '101114', [0, 0, 0], { f: 'rubber' }),
      ...glow.map((c, i) => { const [a, b] = [i, i + 1].map((k) => (k / glow.length) * 2 * PI - PI / 2); return tube(range(7, (k) => { const q = mix(a, b, k / 6); return [cos(q) * 0.445, 0.05, -sin(q) * 0.445]; }), [0.02, 0.02], c, { f: 'glow' }); }),
      turn([[0, 0.06], [0.462, 0.06, 0.012], [0.462, 0.17, 0.028], [0.42, 0.188, 0.01], [0, 0.192]], '2d3036', [0, 0, 0], { f: 'satin' }), ring([0.4, 0.004], '4a4d55', [0, 0.19, 0], { r: FACE, f: 'satin' }),
      box([0.13, 0.26, 0.17, 0.03], '2d3036', [0, 0.31, 0], { f: 'satin' }), box([0.2, 0.1, 0.13, 0.025], '34373d', [0, 0.43, 0], { f: 'satin' }), box([0.02, 0.2, 0.18, 0.008], '17181b', [0, 0.32, 0]),
      ...[spring(0.066), spring(-0.066)].map((q) => ({ ...q, j: 0 })),
      { ...cut(head, 0.17, '363940', [0, 1.17, 0], { e: 0.022, f: 'rubber' }), j: 0 }, { ...box([0.23, 0.05, 0.13, 0.018], '22242a', [0, 1.045, 0], { f: 'satin' }), j: 0 },
    ],
    joints: [{ label: 'Bend the springs', at: [0, 0.45, 0], axis: [1, 0, 0], by: 16, press: 1 }],
    view: [-0.5, 0.22],
  };
}

const pads = {
  'g-microcenter-705879': { parts: dm06(), view: FLAT },
  // 320 by 270 by 2 mm, cut edges: thin enough to curl up high.
  'g-microcenter-263778': { parts: mat({ w: 3.2, d: 2.7, t: 0.022, r: 0.1, L: 1.5, rise: 0.7, power: 2.4, top: '2a2c31', flip: 1 }), view: FLAT },
  // 320 by 300, nearly square.
  'g-microcenter-712483': { parts: mat({ w: 3.2, d: 3.0, t: 0.024, r: 0.06, L: 1.0, rise: 0.4, power: 1.9, top: '2d2e31', base: '222326' }), view: FLAT },
  'g-microcenter-665475': { parts: aim(), view: FLAT },
  // 450 by 400: the same cloth, half unrolled.
  'g-microcenter-712484': { parts: rolled({ w: 4.5, d: 4, t: 0.024, r: 0.06, turns: 1.25, R: 0.27, side: 1, top: '2d2e31', base: '222326' }), view: [-0.4, 0.8] },
  'g-microcenter-648893': { parts: tuf(), view: FLAT },
  // 450 by 400 by 2 mm: its whole left side turned up.
  'g-microcenter-263779': { parts: rolled({ w: 4.5, d: 4, t: 0.022, r: 0.1, turns: 0.33, R: 0.6, side: -1, top: '2a2c31' }), view: [-0.4, 0.8] },
  // Six millimetres: a slab, it hardly bends.
  'g-microcenter-617669': { parts: mat({ w: 3.2, d: 2.7, t: 0.066, r: 0.11, L: 1.2, rise: 0.26, power: 1.8, top: '2a2c31', base: '1f2024', skin: 0.22, flip: 1 }), view: [-0.4, 0.7] },
  // 930 by 300: long and narrow, for the keyboard as well.
  'g-microcenter-712485': { parts: rolled({ w: 9.3, d: 3, t: 0.024, r: 0.06, turns: 2.1, R: 0.33, side: 1, top: '2d2e31', base: '222326' }), view: [-0.4, 0.8] },
  'g-microcenter-680504': { parts: wristRest(), view: [-0.45, 0.5] },
  // 900 by 400 by 4 mm.
  'g-microcenter-470109': { parts: rolled({ w: 9, d: 4, t: 0.046, r: 0.12, turns: 1.4, R: 0.58, side: -1, top: '2a2c31', base: '1f2024' }), view: [-0.4, 0.8] },
  'g-microcenter-701668': { parts: sony(), view: [0.4, 0.8] },
  'g-microcenter-714046': { parts: camo(), view: FLAT },
  'g-microcenter-691970': { parts: performance(), view: FLAT },
  'g-microcenter-693642': { parts: ocean(), view: FLAT },
  'g-microcenter-702433': { parts: sheath(), view: FLAT },
  'g-microcenter-607187': { parts: prism(), view: [-0.4, 0.75] },
  'g-microcenter-620585': { parts: firefly(), view: [-0.4, 0.75] },
  'g-microcenter-640853': { parts: strider(), view: [-0.4, 0.8] },
  'g-microcenter-699747': { parts: scabbard(), view: FLAT },
  'g-microcenter-704917': { parts: spellbound(), view: FLAT },
};
export default { ...mice, ...pads, 'g-microcenter-501774': tartarus(), 'g-microcenter-631397': bungee() };

export { cord, feet, flank, FLAT, flatMat, form, g203, g403, lay, lights, onSide, over, port, press, print, ringOf, roll, rolled, seam, skates, slab, stroke, strip, topAt, VIEW, wheel };
