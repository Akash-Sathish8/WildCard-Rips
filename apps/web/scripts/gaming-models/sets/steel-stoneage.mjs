/**
 * SteelSeries mice, pads, headset and earbuds; Stone Age Gamer's controllers and printed stands.
 * Shapes and colours by eye from the two shops' own photos; no picture is used.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, hull, ring, rounded, tube, turn } from '../kit.mjs';
import { mat } from './gear.mjs';
import microAudio from './mc-audio-keys.mjs';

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
/** One line from the top over the edge and down a side: [x, z] on top, then [y, z] on the side. */
const over = (rows, s, top, side, c, t = 0.006, o) => {
  const [x, z] = top.at(-1), end = [topAt(rows, x, z), z];
  const down = dense([end, ...side]).slice(2).map(([y, q]) => [s * (abs(sideAt(rows, s, y, q)) - t * 0.45), y, q]);
  return tube([...dense(top).map(([a, q]) => [a * s, topAt(rows, a * s, q) - t * 0.45, q]), ...down], [t, t], c, { f: 'matte', ...o });
};
/** A long piece let into the top. */
const strip = (rows, { x = 0, z: [a, b], w, up = 0.006, deep = 0.06, n = 4, e = 8 }, c, o) => hull(range(11, (i) => {
  const u = (1 - cos((PI * i) / 10)) / 2, z = mix(a, b, u), top = topAt(rows, x, z) + up;
  return [z, max(w * 0.12, w * arch(2 * u - 1, e)), top - deep, top, n, x];
}), c, o);
/** A button on a side: `y` its height at each end. */
const flank = (rows, s, { z: [a, b], y: [p, q], h, out = 0.012, deep = 0.06, e = 7 }, c, o) => hull(range(7, (i) => {
  const u = (1 - cos((PI * i) / 6)) / 2, z = mix(a, b, u), y = mix(p, q, u), k = max(0.15, arch(2 * u - 1, e));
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
const onTop = (rows, up = 0) => ([x, z]) => [x, topAt(rows, x, z) + up, z];
const onSide = (rows, s, out = 0) => ([y, z]) => [sideAt(rows, s, y, z) + s * out, y, z];
/** The cable: a sleeve at the nose, then a loop on the desk to the side `s`. */
const cord = (c, tip, { y = 0.09, z = 0.58, s = -1, r = 0.018 } = {}) => [
  tube([[0, y, z - 0.03], [0, y - 0.004, z + 0.11]], [0.036, 0.025], tip, { f: 'rubber' }),
  tube([[0, y - 0.003, z + 0.08], [0, y - 0.03, z + 0.2], [s * 0.05, 0.03, z + 0.33], [s * 0.24, r + 0.002, z + 0.41], [s * 0.46, r + 0.002, z + 0.33], [s * 0.56, r + 0.002, z + 0.14]], [r, r], c, { f: 'rubber' }),
];
const skates = (c, F = 0.4, B = -0.44) => feet(c, [[0, F - 0.04, 0.2, 0.05], [0, B + 0.12, 0.14, 0.06]]);
const FLAT = [-0.4, 0.88];
const upright = (q) => ({ ...q, r: [-90, 0, 0] });
const slab = (X, Z, r) => rounded([[-X, -Z, r], [X, -Z, r], [X, Z, r], [-X, Z, r]]);
/** Thread over an edge: an outline with a small stitch every `step`. */
const stitched = (pts, open, step = 0.09, deep = 0.012) => pts.flatMap((p, i) => {
  if (open && i === pts.length - 1) return [p];
  const q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.round(l / step);
  return n < 2 ? [p] : range(n * 2, (k) => { const u = k / (n * 2), o = k % 2 ? deep : 0; return [mix(p[0], q[0], u) + ((q[1] - p[1]) / l) * o, mix(p[1], q[1], u) - ((q[0] - p[0]) / l) * o]; });
});
/** A smooth line through points. */
const flow = (pts, k = 8) => { const v = (i) => pts[max(0, min(pts.length - 1, i))]; return pts.flatMap((p, i) => (i === pts.length - 1 ? [p] : range(k, (j) => { const f = j / k; return p.map((b, q) => { const [a, c, d] = [v(i - 1)[q], v(i + 1)[q], v(i + 2)[q]]; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }); }))); };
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


/* ---------- Ways to build the rest. ---------- */
/** An outline drawn from the side ([z, y]), as long as `w` along x. */
const side = (pts, w, c, at = [0, 0, 0], o = {}) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], ...o });
/** An outline drawn from above ([x, z]), `h` high. */
const plan = (pts, d, c, at = [0, 0, 0], { h, ...o } = {}) => { const f = (l) => l.map(([x, z]) => [x, -z]), p = f(pts); return cut(area(p) < 0 ? p.reverse() : p, d, c, at, { r: [-90, 0, 0], ...(h ? { h: h.map(f) } : {}), ...o }); };
const area = (p) => p.reduce((q, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return q + x * b - a * y; }, 0) / 2;
/** A flat plate through corners in space, its outer face on them (they run anticlockwise seen from outside). */
const panel = (pts, d, c, o) => {
  const v = pts.map((p) => new Vector3(...p)), mid = v.reduce((a, b) => a.clone().add(b), new Vector3()).divideScalar(v.length);
  const X = v[1].clone().sub(v[0]).normalize(), N = X.clone().cross(v.at(-1).clone().sub(v[0])).normalize(), Y = N.clone().cross(X);
  const r = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(X, Y, N));
  return cut(v.map((p) => { const q = p.clone().sub(mid); return [q.dot(X), q.dot(Y)]; }), d, c, mid.addScaledVector(N, -d / 2).toArray(), { r: [r.x * deg, r.y * deg, r.z * deg], e: 0.004, f: 'satin', ...o });
};
/** Another edition of a model that is already made: its parts in this one's colours. */
const recolour = (parts, map) => parts.map((q) => ({ ...q, c: map[q.c] ?? q.c }));

/* ---------- SteelSeries mice. ---------- */
/** The Rival 3 Gen 2: a peaked nose, two ridges down its buttons, a thin line of light all round its foot. */
function rival3(black, { colours, wire: led = true, lamp = '7a4fc8', foot = ['ff9ad0', 'ee6be6', 'b86cf5', '7a7cf5', '53a4f2', '4fd9e6'], ridges = true } = {}) {
  const G = { L: 1.206, w: [[-1, 0.29], [-0.5, 0.334], [0.1, 0.298], [0.6, 0.306], [1, 0.3]], n: [[-1, 2.4], [0, 2.7], [1, 3]], tail: 2.3, nose: 2.7 };
  const B = form({ ...G, t: [[-1, 0.2], [-0.4, 0.378], [0, 0.368], [0.55, 0.268], [1, 0.15]], foot: 0.04, end: [0.072, 0.085] }), F = form({ ...G, t: 0.085, n: 4.5, end: [0.045, 0.045] }).map(([z, a, f, t, n, m]) => [z * 0.985, a * 0.965, f, t, n, m]);
  const [c, line, key, tyre, wire, sleeve, ridge] = colours ?? (black ? ['2b2d32', '08080a', '4d5058', '565a62', '2a2b30', '3a3d44', '3a3d44'] : ['f4f5f7', 'a3a8b0', '9a9fa8', '80858e', 'eef0f3', 'dfe2e7', 'ffffff']);
  return {
    parts: [
      hull(B, c, { f: 'satin' }), ...foot.map((q, i) => hull(range(4, (k) => sect(F, mix(F.at(-1)[0], F[0][0], (i + k / 3) / foot.length))).reverse(), q, { f: led ? 'glow' : 'satin' })),
      ...(ridges ? [-1, 1] : []).map((s) => tube([[0.075, 0.53], [0.088, 0.4], [0.1, 0.26], [0.115, 0.1]].map(([x, z]) => [s * x, topAt(B, s * x, z) - 0.006, z]), [0.016, 0.008], ridge, { f: 'satin' })),
      strip(B, { z: [0.3, 0.52], w: 0.05, up: 0.005, e: 4 }, lamp, { f: lamp === '08080a' ? 'matte' : 'glow' }), wheel(0.2, 0.405, 0.108, 0.06, tyre, { j: 0 }),
      strip(B, { z: [0.09, 0.3], w: 0.013, up: 0.003, e: 9 }, line, { f: 'gloss' }), strip(B, { z: [0.1, 0.205], w: 0.024, up: 0.014, e: 6 }, key, { f: 'gloss' }),
      over(B, 1, [[0, 0.076], [0.1, 0.09], [0.235, 0.1]], [[0.27, 0.12], [0.225, 0.3], [0.19, 0.45]], line, 0.0065, { m: 1 }),
      flank(B, 1, { z: [0.02, 0.2], y: [0.228, 0.205], h: 0.017, out: 0.011, e: 6 }, key, { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.16, 0.012], y: [0.24, 0.229], h: 0.021, out: 0.011, e: 6 }, key, { f: 'satin', j: 2 }),
      // The braided cable's collar has three steps.
      ...(led ? [...cord(wire, sleeve, { y: 0.11, z: 0.58 }), ...[0.63, 0.665, 0.7].map((z) => cyl([0.034, 0.034, 0.018, 0.005], sleeve, [0, 0.107, z], { r: FACE, f: 'rubber' }))] : []), ...skates(black ? 'd9dbe0' : 'ffffff', 0.36, -0.36),
    ],
    joints: [roll(0.2, 0.405), press(1), press(1)], view: [-0.75, 0.62],
  };
}

/** For the right hand: glossy buttons, a line of light down each side that bends to the desk, four keys and a flick key for the thumb. */
function rival5() {
  const B = form({ L: 1.29, w: [[-1, 0.31], [-0.5, 0.345], [0.02, 0.3], [0.55, 0.318], [1, 0.285]], m: [[-1, -0.02], [-0.2, -0.008], [0.5, 0.004], [1, 0.01]], t: [[-1, 0.2], [-0.42, 0.42], [0, 0.405], [0.55, 0.29], [1, 0.18]], n: [[-1, 2.3], [0, 2.7], [1, 3.2]], tail: 2.15, nose: 7, end: [0.08, 0.11] });
  const c = '292b30', line = '060607', edge = '4a4d55';
  const hues = ['35c8f0', '5a7cf5', 'b04cf0', 'f04cc0', 'ff6a8a', 'ff8a3a', 'ffb52e', 'ffcf3a'];
  const way = (s) => { const top = [[0.262, 0.16], [0.25, 0.06], [0.24, -0.04], [0.25, -0.12]].map(([x, z]) => [s * x, z]); const p = [...top.map(onTop(B, 0.002)), ...[[0.3, -0.21], [0.22, -0.275], [0.14, -0.315]].map(onSide(B, s, 0.002))]; return lightsAt(flow(p, 3), hues, 0.013); };
  return {
    parts: [
      hull(B, c, { f: 'satin' }), hull(B.map(([z, a, , , , m]) => [z * 0.95, a * 0.88, 0, 0.06, 5, m]), '141518', { f: 'matte' }),
      // The two glossy buttons, a deep channel between them.
      hull([...[0.17, 0.28, 0.4, 0.5, 0.58].map((z) => sect(B, z)), sect(B, 0.625)].map(([z, a, , t, n, m], i) => [z, a + 0.005, t - 0.17 + i * 0.012, t + 0.007, n + 0.6, m]), '3a3d44', { f: 'gloss' }),
      strip(B, { x: 0.004, z: [0.17, 0.63], w: 0.058, up: 0.0095, e: 16 }, '08080a', { f: 'gloss' }),
      { ...wheel(0.275, 0.36, 0.115, 0.066, '4d5058', { j: 0 }), at: [0.004, 0.275, 0.36] }, ...[-1, 1].map((s) => ({ ...ring([0.1, 0.007], '35c8f0', [0.004 + s * 0.036, 0.275, 0.36], { r: [0, 90, 0], f: 'glow' }), j: 0 })),
      strip(B, { x: 0.002, z: [0.04, 0.165], w: 0.036, up: 0.018, e: 7 }, edge, { f: 'gloss' }),
      over(B, 1, [[0, 0.17], [0.14, 0.165], [0.262, 0.17]], [[0.27, 0.22], [0.2, 0.34], [0.15, 0.5]], line, 0.007), over(B, -1, [[0, 0.17], [0.14, 0.165], [0.258, 0.17]], [[0.27, 0.22], [0.2, 0.34], [0.15, 0.5]], line, 0.007),
      ...way(1), ...way(-1),
      // The thumb's side.
      flank(B, 1, { z: [-0.15, 0.36], y: [0.17, 0.165], h: 0.11, out: 0.005, e: 6 }, '1b1c20', { f: 'rubber' }),
      flank(B, 1, { z: [0.03, 0.2], y: [0.262, 0.238], h: 0.02, out: 0.022, e: 5 }, edge, { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.145, 0.018], y: [0.268, 0.264], h: 0.021, out: 0.022, e: 5 }, edge, { f: 'gloss', j: 2 }),
      flank(B, 1, { z: [-0.13, 0.17], y: [0.212, 0.198], h: 0.017, out: 0.02, e: 5 }, '3a3d44', { f: 'satin' }),
      flank(B, 1, { z: [0.225, 0.36], y: [0.19, 0.178], h: 0.04, out: 0.02, e: 8 }, 'b4b9c2', { f: 'metal' }),
      ...cord('26282d', '34363c', { y: 0.11, z: 0.63 }), ...[0.68, 0.715, 0.75].map((z) => cyl([0.034, 0.034, 0.018, 0.005], '3f4249', [0, 0.106, z], { r: FACE, f: 'rubber' })), ...skates('d9dbe0', 0.42, -0.42),
    ],
    joints: [{ ...roll(0.275, 0.36), at: [0.004, 0.275, 0.36] }, press(1), press(1)], view: [-0.9, 0.5],
  };
}
const lightsAt = (points, hues, t, o) => { const q = dense(points, 2), n = hues.length; return hues.map((c, i) => tube(q.slice(Math.floor((i * (q.length - 1)) / n), Math.floor(((i + 1) * (q.length - 1)) / n) + 1), [t, t], c, { f: 'glow', ...o })); };

/** Aerox 5: a rubber rest for the thumb with a sharp brow over it, two long keys, a third below, and a silver key to flick. */
const thumb = (B) => [
  flank(B, 1, { z: [-0.24, 0.4], y: [0.155, 0.15], h: 0.1, out: 0.016, e: 6 }, '2f3137', { f: 'rubber' }), flank(B, 1, { z: [-0.3, 0.42], y: [0.268, 0.208], h: 0.012, out: 0.034, e: 7 }, '3a3d44', { f: 'satin' }),
  flank(B, 1, { z: [0.035, 0.215], y: [0.242, 0.222], h: 0.02, out: 0.034, e: 5 }, '4a4d55', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.16, 0.022], y: [0.254, 0.244], h: 0.021, out: 0.034, e: 5 }, '4a4d55', { f: 'gloss', j: 2 }),
  flank(B, 1, { z: [0.235, 0.385], y: [0.176, 0.164], h: 0.036, out: 0.03, e: 8 }, 'c3c7ce', { f: 'metal' }),
];
/** White and open: the shell sinks under its back and under both buttons, and a net of ribs crosses the hollow at the shell's own height, so that one looks through real openings to the board and the light inside. */
function aerox3({ five = false } = {}) {
  const B = form({ L: 1.206, w: [[-1, 0.31], [-0.5, 0.337], [0.1, 0.292], [0.6, 0.297], [1, 0.26]], t: [[-1, 0.2], [-0.4, 0.378], [0, 0.366], [0.55, 0.268], [1, 0.16]], n: [[-1, 2.5], [0, 3], [1, 3.2]], foot: 0.035, tail: 2.25, nose: 4.6, end: [0.075, 0.09] });
  const F = form({ L: 1.17, w: [[-1, 0.29], [-0.5, 0.318], [0.1, 0.275], [0.6, 0.28], [1, 0.245]], t: 0.058, n: 4.5, tail: 2.25, nose: 4.6, end: [0.034, 0.034] }), c = 'f3f4f6', line = 'a3a8b0', dark = '34363c';
  // How far each opening reaches from the middle, by its place along the mouse: the back, then the two buttons.
  const back = (z) => (z > 0.03 || z < -0.512 ? 0 : 0.262 * arch((z + 0.2) / 0.316, 3.4) * (z > -0.2 ? mix(1, 0.86, (z + 0.2) / 0.23) : 1)), key = (z) => (z < 0.112 || z > 0.35 ? 0 : 0.225 - max(0, z - 0.16) * 0.42);
  // The shell in pieces, each with the old skin: nose, bridge and tail whole, a wall down each side (the superellipse that comes closest to the skin from the opening outwards), and a dark core below.
  const deep = 0.055, whole = (z) => sect(B, z), piece = (zs) => hull(zs.map(whole), c, { f: 'satin' });
  const wall = (z) => {
    const [, a, f, t, n] = whole(z), h = (t - f) / 2, xe = max(0.12, back(z), key(z), z > 0.02 && z < 0.13 ? 0.215 : 0), w = z < -0.44 ? 0.09 : min(a * 0.9, a - xe - 0.004), at = range(12, (i) => mix(a - w, a * 0.999, i / 11));
    let best = [9];
    for (let k = 0.7; k <= 1; k += 0.01) for (let p = 1.6; p <= n + 0.6; p += 0.05) { const miss = max(...at.map((x) => { const d = k * h * arch((x - a + w) / w, p) - h * arch(x / a, n); return d > 0 ? d * 3 : -d; }).slice(0, 11)); if (miss < best[0]) best = [miss, k, p]; }
    return [z, w - 0.0008, (f + t) / 2 - h * best[1], (f + t) / 2 + h * best[1], best[2], a - w];
  };
  const walls = [-0.522, -0.5, -0.46, -0.4, -0.28, -0.12, 0.05, 0.15, 0.26, 0.365].map(wall), core = [-0.54, -0.46, -0.24, 0.05, 0.37].map((z) => { const [, a, f, t, n] = whole(z); return [z, a * 0.86, f + 0.03, t - deep, n + 1.6, 0]; }), sunk = (z) => [z, 0, 0, topAt(core, 0, z), 0, 0];
  const shell = [piece([...B.filter(([z]) => z < -0.52).map(([z]) => z), -0.508, -0.504]), piece([0.032, 0.036, 0.1, 0.104]), piece([0.354, 0.358, 0.45, 0.54, 0.585, B.at(-1)[0]]), hull(walls, c, { f: 'satin', m: 1 }), hull(core, '1f2229', { f: 'matte' }), hull(F.filter((_, i) => i % 3 === 0).map(([z, a, , , n, m]) => [z * 1.005, a * 1.01, 0.05, 0.115, n, m]), 'e6e8ec', { f: 'satin' })];
  // The dark floor of each hollow, and on it the light: lit strips run down both sides and round the tail.
  const floor = (z0, z1, reach, up, col, f) => hull(range(4, (i) => { const z = mix(z0, z1, i / 3), [, , , t] = sunk(z); return [z, max(0.02, reach(z)), t - 0.05, t + up, 7, 0]; }), col, { f });
  const lamp = (a, b, k, col) => [1, -1].map((s) => tube(range(4, (i) => { const z = mix(a, b, i / 3), x = s * back(z) * k; return [x, topAt(core, x, z) + 0.004, z]; }), [0.022, 0.022], col, { f: 'glow', open: 1 }));
  const inside = [
    floor(-0.5, 0.02, (z) => back(z) * 0.97, 0.004, '1f2433', 'matte'), floor(0.125, 0.342, (z) => key(z) * 0.98, 0.004, '1d1f24', 'matte'),
    ...lamp(-0.02, -0.16, 0.72, '43d0c8'), ...lamp(-0.16, -0.28, 0.74, '45b0ee'), ...lamp(-0.28, -0.4, 0.74, '7a86f5'), ...lamp(-0.4, -0.485, 0.66, 'd06cf5'), ...lamp(-0.42, -0.485, 0.2, 'e86cf0'), ...lamp(-0.3, -0.42, 0.24, '5a62e8'),
    // The board down the middle, a few parts on it; the switches under the buttons.
    ...[[-0.24, 0.1, 0.12, '2b4a3c'], [-0.1, 0.16, 0.1, '2b4a3c']].map(([z, w, d, col]) => box([w, 0.02, d, 0.004], col, [0, topAt(core, 0, z) + 0.012, z])), box([0.06, 0.02, 0.05, 0.004], '0c0d10', [0.01, topAt(core, 0, -0.1) + 0.025, -0.1]), ...[-1, 1].map((s) => box([0.06, 0.03, 0.09, 0.006], '3f7a58', [s * 0.14, topAt(core, 0.14, 0.24) + 0.014, 0.24])),
  ];
  // The ribs: two families of slanting lines, each kept to its opening, on the shell's own skin.
  const step = 0.0515, r = 0.0108, rib = (inn, z0, z1) => [1, -1].flatMap((s) => range(41, (i) => {
    const pts = []; let run = []; const d = (i - 20) * step * 2 + 0.03;
    for (let z = z0; z <= z1 + 1e-9; z += 0.01) { const x = s * (z - d); if (inn(x, z)) run.push([x, topAt(B, x, z) - r * 0.8, z]); else { if (run.length > 2) pts.push(run); run = []; } }
    if (run.length > 2) pts.push(run);
    return pts.map((l) => { const k = l.length > 34 ? 3 : 2; return tube(range(k + 1, (j) => l[Math.round((j * (l.length - 1)) / k)]), [r, r], c, { f: 'satin', open: 1 }); });
  }).flat());
  // A round edge to each opening.
  const edge = (reach, z0, z1, x0 = 0) => [1, -1].map((s) => { const l = range(9, (i) => { const z = mix(z0, z1, (1 - cos((PI * i) / 8)) / 2); return [s * max(x0, reach(z)), z]; }), way = [[s * x0, z0], ...l, [s * x0, z1]].filter(([x, z], i, q) => !i || Math.hypot(x - q[i - 1][0], z - q[i - 1][1]) > 0.004); return tube(way.map(([x, z]) => [x, topAt(B, x, z) - 0.009, z]), [0.0135, 0.0135], c, { f: 'satin', open: 1 }); });
  // The same strips, lines and keys as on the other mice, with fewer sections.
  const light = (q) => ({ ...q, p: q.p.filter((_, i, l) => (l.length === 7 ? i !== 2 && i !== 4 : l.length === 11 ? ![2, 4, 6, 8].includes(i) : i % 2 === 0 || i === l.length - 1)) });
  return {
    parts: [
      ...shell, ...inside, ...['b9f0e8', '6fd8f0', '58a8f5', '7a7cf5', 'a86cf0', 'e06be6'].map((q, i) => hull(range(3, (k) => sect(F, mix(F.at(-1)[0], F[0][0], (i + k / 2) / 6))).reverse(), q, { f: 'glow' })),
      ...rib((x, z) => abs(x) < back(z), -0.51, 0.03), ...rib((x, z) => abs(x) < key(z) && abs(x) > 0.07, 0.115, 0.348), ...edge(back, -0.51, 0.028), ...edge(key, 0.114, 0.348, 0.075),
      // The bar between the buttons, with the wheel in its slot.
      light(strip(B, { z: [0.1, 0.385], w: 0.078, up: 0.002, deep: 0.1, e: 16 }, c, { f: 'satin' })),
      light(over(B, 1, [[0, 0.072], [0.12, 0.066], [0.21, 0.07], [0.262, 0.1]], [[0.24, 0.24], [0.19, 0.4], [0.14, 0.52]], line, 0.0065, { m: 1 })),
      light(strip(B, { z: [0.075, 0.56], w: 0.026, up: 0.004, e: 14 }, line, { f: 'satin' })), light(strip(B, { z: [0.2, 0.44], w: 0.05, up: 0.007, e: 5 }, '17181b', { f: 'matte' })), wheel(0.235, 0.315, 0.112, 0.062, '4a4d54', { j: 0 }),
      light(strip(B, { z: [0.075, 0.18], w: 0.024, up: 0.014, e: 6 }, dark, { f: 'gloss' })),
      ...(five ? thumb(B) : [light(flank(B, 1, { z: [0.045, 0.2], y: [0.232, 0.204], h: 0.018, out: 0.012, e: 3 }, dark, { f: 'satin', j: 1 })), light(flank(B, 1, { z: [-0.14, 0.04], y: [0.245, 0.233], h: 0.022, out: 0.012, e: 4 }, dark, { f: 'satin', j: 2 }))]),
      // A flat plug at the nose, then the steps of its collar.
      box([0.12, 0.06, 0.13, 0.024], dark, [0, 0.108, 0.63], { f: 'rubber' }), ...[0.71, 0.745, 0.78].map((z) => cut(range(20, (i) => [0.034 * cos((i * PI) / 10), 0.034 * sin((i * PI) / 10)]), 0.018, '4a4d55', [0, 0.1, z], { e: 0.005, f: 'rubber' })), ...cord('3a3d44', dark, { y: 0.105, z: 0.66 }), ...skates('ffffff', 0.4, -0.4),
    ],
    joints: [roll(0.235, 0.315), press(1), press(1)], view: [-0.75, 0.72],
  };
}

/* ---------- SteelSeries on the ears. ---------- */
/** The white Arctis Nova 1: white shells and band, all its cloth grey; the keys are on the back of the left shell. */
function novaWhite() {
  const N = microAudio['g-microcenter-651281'];
  const parts = recolour(N.parts, { '26272c': '8d9199', '0c0d0f': '5b5f68', '2a2b30': 'eff0f3', 202125: 'd3d6db', '5b5f68': 'b9bdc5', '34363c': 'dfe1e5', 232428: 'e3e5e9', '3a3c42': '9a9ea6', '6c7079': 'c4c8cf', '17181b': 'b4b8bf', '1d1e22': '9a9ea6' });
  // Its cable and jack are grey.
  for (const q of parts.slice(-3)) q.c = '8d9199';
  return {
    ...N,
    parts: [
      ...parts,
      // The band's arm runs down into the shell's face; a line parts it from the plate. Three pins hold the strap.
      box([0.03, 0.12, 0.17, 0.012], 'eff0f3', [0.692, 0.8, 0], { m: 1, f: 'gloss' }), ...[-1, 1].map((k) => box([0.03, 0.115, 0.008, 0.002], '9a9ea6', [0.691, 0.8, k * 0.088], { m: 1 })), box([0.03, 0.008, 0.18, 0.002], '9a9ea6', [0.691, 0.742, 0], { m: 1 }),
      box([0.012, 0.2, 0.17, 0.004], '7d828b', [0.65, 1.15, 0], { m: 1, f: 'satin' }),
      // The volume wheel, and the microphone's key with its red line.
      box([0.034, 0.1, 0.03, 0.012], 'c3c7ce', [0.6, 0.62, -0.385], { r: [22, 0, 0], f: 'satin' }), box([0.01, 0.075, 0.012, 0.004], 'e8503c', [0.583, 0.625, -0.393], { r: [22, 0, 0], f: 'glow' }),
      box([0.03, 0.08, 0.034, 0.012], 'aeb2ba', [0.6, 0.31, -0.392], { r: [-22, 0, 0], f: 'rubber' }),
    ],
  };
}

/** Black buds held up by their ear loops, as on the maker's picture: one shows its silver face with the boom microphone plugged in, one its soft tip. The leads run down to the splitter, the control and the plug, which lie in front. */
function tusq() {
  const c = '3f4249', soft = '3a3d44', w = '4a4d55', hi = '7d828c', gold = 'd9b45a', rub = { f: 'rubber' };
  // One bud, its face to +z, its tip behind. The lead leaves at the top, the microphone's socket is at the foot.
  const bud = [
    turn([[0, 0], [0.12, 0, 0.02], [0.2, 0.08, 0.05], [0.215, 0.17, 0.03], [0, 0.17]], c, [0, 0, -0.14], { r: FACE, f: 'satin' }), cut(oval2(0.205, 0.225), 0.12, c, [0, 0, 0.06], { e: 0.035, f: 'gloss' }), cut(oval2(0.19, 0.21), 0.02, hi, [0, 0, 0.114], { e: 0.008, f: 'metal' }), cut(oval2(0.158, 0.178), 0.02, 'c3c7ce', [0, 0, 0.121], { e: 0.007, f: 'metal' }),
    cyl([0.085, 0.1, 0.16, 0.012], '34363c', [0, -0.02, -0.18], { r: FACE }), turn([[0.05, 0], [0.09, -0.01, 0.02], [0.165, 0.07, 0.03], [0.17, 0.13, 0.03], [0.1, 0.19, 0.03], [0.05, 0.2]], soft, [0, -0.02, -0.25], { r: [-90, 0, 0], ...rub }), turn([[0.045, 0], [0.09, 0, 0.02], [0.15, 0.09, 0.035], [0.145, 0.16, 0.04], [0.075, 0.23, 0.03], [0.05, 0.235, 0.008], [0.045, 0.2]], '4d5058', [0, -0.02, -0.38], { r: [-90, 0, 0], ...rub }), cyl([0.047, 0.047, 0.02, 0.004], '0c0d10', [0, -0.02, -0.585], { r: FACE }),
    cyl([0.034, 0.05, 0.14, 0.012], '3a3d44', [0, 0.26, 0.02], rub), cyl([0.05, 0.042, 0.08, 0.012], '3a3d44', [0, -0.24, 0.03], rub),
  ];
  const on = ([r, at], p) => new Vector3(...p).applyEuler(new Euler(...r.map((v) => v / deg))).add(new Vector3(...at)).toArray();
  const A = [[0, -14, 24], [0.42, 0.98, 0.0]], B = [[8, 142, -10], [-0.5, 0.8, 0.02]], top = [0, 0.32, 0.02];
  // An ear loop: up from the bud, over, and down on its outer side to the sleeve.
  const loop = (P, [x, y], sx, foot) => { const [a, b, d] = on(P, top); return [tube([[a, b, d], [a + (x - a) * 0.25, y - 0.08, d], [(a + x) / 2 + 0.01, y, 0], [x - 0.03, y - 0.12, 0], [x + 0.03, y - 0.4, 0], [sx, 0.66, 0.0]], [0.03, 0.026], w, rub), cyl([0.042, 0.042, 0.2, 0.014], hi, [sx - 0.002, 0.58, 0], { f: 'satin' }), tube([[sx, 0.5, 0], ...foot], [0.021, 0.021], w, rub)]; };
  const mike = on(A, [0, -0.28, 0.03]), end = [-0.42, 0.33, 0.24], way = [0, 1, 2].map((k) => end[k] - mike[k]), dir = new Vector3(...way).normalize(), e = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir)), r = [e.x * deg, e.y * deg, e.z * deg], along = (k) => mike.map((v, i) => v + dir.getComponent(i) * k), far = Math.hypot(...way);
  return {
    parts: [
      ...pose(bud, ...A), ...pose(bud, ...B),
      ...loop(A, [0.86, 1.62], 0.9, [[0.88, 0.2, 0.02], [0.74, 0.03, 0.12], [0.42, 0.024, 0.2], [0.1, 0.03, 0.22]]), ...loop(B, [-0.08, 1.38], -0.1, [[-0.13, 0.2, 0.0], [-0.12, 0.05, 0.08], [-0.02, 0.03, 0.16], [0.02, 0.03, 0.2]]),
      // The microphone: a sleeve in the bud's socket, a thin boom, the ribbed head.
      cyl([0.03, 0.044, 0.18, 0.012], hi, along(0.07), { r, f: 'satin' }), tube([along(0.1), along(far * 0.5), along(far)], [0.022, 0.022], w, rub), cyl([0.056, 0.05, 0.2, 0.016], c, along(far + 0.08), { r, f: 'gloss' }), ...[0.03, 0.13].map((k) => cyl([0.058, 0.058, 0.012, 0.004], hi, along(far + k), { r })),
      // Splitter, control and plug.
      box([0.13, 0.055, 0.1, 0.022], hi, [0.03, 0.03, 0.24], { f: 'satin' }), tube([[0.02, 0.026, 0.28], [-0.06, 0.024, 0.4], [-0.3, 0.03, 0.5], [-0.44, 0.045, 0.5]], [0.022, 0.022], w, rub),
      plan(rounded([[-0.19, -0.085, 0.08], [0.19, -0.085, 0.08], [0.19, 0.085, 0.08], [-0.19, 0.085, 0.08]]), 0.09, c, [-0.6, 0.048, 0.5], { e: 0.03, f: 'satin' }), box([0.12, 0.03, 0.035, 0.01], hi, [-0.58, 0.06, 0.588]), cyl([0.012, 0.012, 0.008, 0.002], '08090a', [-0.68, 0.094, 0.5]), ...[-0.81, -0.39].map((x) => cyl([0.034, 0.034, 0.06, 0.01], '3a3d44', [x, 0.045, 0.5], { r: [0, 0, 90], ...rub })),
      tube([[-0.84, 0.045, 0.5], [-0.98, 0.026, 0.56], [-0.92, 0.024, 0.74], [-0.5, 0.024, 0.76], [0.0, 0.024, 0.66], [0.3, 0.034, 0.6]], [0.022, 0.022], w, rub), ...plug([0.4, 0.038, 0.585], 9, gold).map((q) => (q.c === '3f4249' ? { ...q, c: hi } : q)),
    ],
    view: [-0.3, 0.2],
  };
}
/** A round face a little taller than wide. */
const oval2 = (a, b) => range(40, (i) => { const t = (i * PI) / 20, q = (v) => Math.sign(v) * abs(v) ** 0.95; return [a * q(cos(t)), b * q(sin(t))]; });
/** A 3.5 mm plug lying down, its tip to the right, turned by `a`. */
const plug = (at, a, gold) => pose([
  cyl([0.036, 0.036, 0.2, 0.01], '3f4249', [0, 0, 0], { r: [0, 0, 90], f: 'satin' }), cyl([0.018, 0.018, 0.15, 0.003], gold, [0.17, 0, 0], { r: [0, 0, 90], f: 'metal' }), ...[0.13, 0.18].map((x) => cyl([0.0188, 0.0188, 0.008, 0.001], '17181b', [x, 0, 0], { r: [0, 0, 90] })), cyl([0.017, 0.01, 0.035, 0.004], gold, [0.258, 0, 0], { r: [0, 0, 90], f: 'metal' }),
], [0, a, 0], at);

/* ---------- Stone Age Gamer: Hyperkin's two controllers. ---------- */
/** Half black, half wood: a thumb-stick, one round key, the ribbed dial let into its left end; its cable leaves from the top. */
function ranger() {
  const P = (x, y) => [(x - 751) / 165, (195 - y) / 165 + 0.47], o = (l) => l.map(([x, y, r = 0]) => [...P(x, y), r / 165]);
  const flowed = (l) => rounded(o(l)), z = 0.15, black = '2d2f34', rib = '3f4249', grain = 'b5692a';
  const top = [[830, 129], [780, 132], [720, 132], [670, 129]], foot = [[670, 259], [720, 256], [780, 256], [830, 259]];
  const body = flowed([[590, 118, 18], [590, 270, 18], ...foot, [908, 271, 16], [912, 195], [909, 118, 14], ...top]);
  const face = (l, d, c, at, more) => cut(area(l) < 0 ? [...l].reverse() : l, d, c, [0, 0, at], more);
  const wood = flowed([[783, 134], [772, 165], [772, 205], [741, 255], [780, 254], [830, 257], [904, 267, 14], [908, 195], [905, 122, 12], [830, 131]]);
  const dial = [0, 1].map((k) => k);
  const [dx, dy] = P(606, 194), [sx, sy] = P(690, 192), [bx, by] = P(828, 193), [cx, cy] = P(763, 192);
  return {
    parts: [
      cut(area(body) < 0 ? body.reverse() : body, 0.24, black, [0, 0, z - 0.12], { e: 0.035, f: 'satin' }), face(wood, 0.03, 'dc9142', z + 0.004, { e: 0.006, f: 'satin' }),
      // The grain runs along the wood.
      ...[[806, 142, 903, 134], [786, 153, 906, 149], [780, 167, 907, 165], [782, 180, 803, 178], [853, 180, 908, 181], [775, 210, 803, 210], [853, 208, 908, 199], [768, 224, 907, 216], [757, 238, 906, 233], [748, 249, 904, 249]].map(([a, b, c, d], i) => { const p = [P(a, b), P((a + c) / 2, (b + d) / 2 + (i % 2 ? 2.4 : -2.4)), P(c > 860 ? c - 7 : c, d)]; return tube(p.map(([u, v]) => [u, v, z + 0.0165]), [0.0045, 0.0045], grain, { f: 'satin' }); }),
      // Cut facets on the black half, and the grips' ribs above and below.
      ...[[[598, 124], [668, 134], [640, 158]], [[598, 264], [640, 226], [668, 255]]].map((l) => face(flowed(l), 0.02, '3a3d44', z + 0.001, { e: 0.003, f: 'satin' })), ...[[700, 134, 732, 158, 768, 134], [700, 253, 732, 228, 760, 253]].map(([a, b, c, d, e, f]) => face(flowed([[a, b], [c, d], [e, f]]), 0.02, '363940', z + 0.001, { e: 0.003, f: 'satin' })),
      ...[[127, -1], [260, 1]].flatMap(([y]) => [box([0.86, 0.05, 0.2, 0.016], '1d1e22', [P(750, 0)[0], P(0, y + (y > 200 ? -1 : 2))[1], z - 0.12], { f: 'rubber' }), ...range(15, (i) => box([0.022, 0.066, 0.215, 0.006], rib, [P(684 + i * 9.4, 0)[0], P(0, y + (y > 200 ? -1 : 2))[1], z - 0.12], { f: 'rubber' }))]),
      // The dial, on an upright axle: it shows at the end and through the face.
      face(flowed([[596, 156, 6], [626, 162, 8], [626, 226, 8], [596, 232, 6]]), 0.02, '101114', z + 0.001, { e: 0.003, f: 'matte' }),
      { ...plan(range(72, (i) => { const a = (i / 72) * 2 * PI, r = i % 2 ? 0.155 : 0.167; return [r * cos(a), r * sin(a)]; }), 0.4, '3f4249', [dx, dy, z - 0.09], { e: 0.02, f: 'rubber' }), j: 1 }, ...dial.map((k) => ({ ...cyl([0.12, 0.12, 0.012, 0.004], '5b5f68', [dx, dy + (k ? 0.203 : -0.203), z - 0.09], { f: 'satin' }), j: 1 })),
      // The stick in its round well, a six-sided dip in its cap.
      turn([[0, 0], [0.245, 0, 0.01], [0.235, 0.035, 0.014], [0.2, 0.035, 0.01], [0.16, 0.012], [0, 0.012]], '3a3d44', [sx, sy, z], { r: FACE, f: 'satin' }),
      ...[cyl([0.075, 0.09, 0.12, 0.01], '1d1e22', [sx, sy, z + 0.07], { r: FACE }), turn([[0, 0], [0.1, 0, 0.01], [0.165, 0.03, 0.014], [0.165, 0.055, 0.014], [0.12, 0.075, 0.01], [0, 0.07]], '34373d', [sx, sy, z + 0.12], { r: FACE, f: 'rubber' }), cyl([0.085, 0.105, 0.022, 0.006], '4a4d55', [sx, sy, z + 0.195], { r: FACE, f: 'satin' })].map((q) => ({ ...q, j: 0 })),
      cyl([0.13, 0.135, 0.03, 0.008], '3a3d44', [cx, cy, z + 0.014], { r: FACE, f: 'satin' }), ring([0.112, 0.006], '565a62', [cx, cy, z + 0.029], { f: 'satin' }),
      cyl([0.155, 0.16, 0.022, 0.008], '101114', [bx, by, z + 0.02], { r: FACE, f: 'satin' }), { ...cyl([0.12, 0.128, 0.05, 0.016], '3a3d44', [bx, by, z + 0.045], { r: FACE, f: 'gloss' }), j: 2 },
      // Behind, a deep round hold for each hand.
      ...[-1, 1].map((s) => blob([0.27, 0.36, 0.2, 2.8], '26282d', [s * 0.66 - 0.01, 0.47, -0.1], { f: 'rubber' })), box([0.66, 0.5, 0.02, 0.01], '34363c', [0, 0.47, -0.092]), ...[[-0.24, 0.3], [0.24, 0.3], [-0.24, 0.64], [0.24, 0.64]].map(([x, y]) => cyl([0.02, 0.02, 0.012, 0.003], '0a0a0c', [x, y, -0.103], { r: FACE })),
      box([0.05, 0.03, 0.05, 0.008], '8d929b', [0.06, P(0, 259)[1] - 0.028, 0.03]),
      // The cable: up, over and down behind, round the left end, to its nine-pin plug.
      tube([[-0.16, 0.8, 0], [-0.17, 0.96, -0.02], [-0.1, 1.04, -0.08], [-0.03, 0.92, -0.2], [-0.12, 0.5, -0.42], [-0.5, 0.12, -0.5], [-1.0, 0.04, -0.36], [-1.3, 0.035, 0.0], [-1.2, 0.035, 0.34], [-0.98, 0.05, 0.5]], [0.034, 0.034], '2a2c31', { f: 'rubber' }),
      ...pose([tube([[-0.16, 0, 0], [0.02, 0, 0]], [0.045, 0.06], '34363c', { f: 'rubber' }), cut(rounded([[0, -0.07, 0.02], [0.1, -0.13, 0.02], [0.3, -0.13, 0.02], [0.3, 0.13, 0.02], [0.1, 0.13, 0.02], [0, 0.07, 0.02]]), 0.13, '34373d', [0, 0, 0], { r: [-90, 0, 0], e: 0.02, f: 'satin' }), box([0.08, 0.1, 0.21, 0.016], '26282d', [0.33, 0, 0]), ...range(9, (i) => box([0.012, 0.018, 0.018, 0.004], '060607', [0.371, i < 5 ? 0.02 : -0.02, (i < 5 ? i - 2 : i - 6.5) * 0.036]))], [0, -28, 0], [-0.9, 0.068, 0.54]),
    ],
    joints: [{ label: 'Tilt the stick', at: [sx, sy, z + 0.02], axis: [1, 0.5, 0], by: 15, press: 1 }, { label: 'Turn the dial', at: [dx, dy, z - 0.09], axis: [0, 1, 0], by: 140 }, { label: 'Press the button', to: [0, 0, -0.022], press: 1 }],
    view: [-0.35, 0.22],
  };
}

/** A square foot in two layers, two far corners cut away; a stick of six sides in a stepped boot; dots from blue to red; two teal keys. */
function trooper() {
  const c = '2f3136', H = 0.76, cutBy = 0.5, low = 0.5, S = 1, teal = '46c2ba';
  // The layers under a cut corner step back inside its sloping plate.
  const deck = (k) => { const g = cutBy * k; return rounded([[-S, S, 0.06], [S, S, 0.06], [S, -S + g, 0.02], [S - g, -S, 0.02], [-S + g, -S, 0.02], [-S, -S + g, 0.02]]); };
  const slope = (s) => { const p = [[s * S, H - 0.002, -S + cutBy], [s * (S - cutBy), H - 0.002, -S], [s * S, low - 0.004, -S]]; const out = (l, flip, k) => panel(flip ? [l[1], l[0], l[2]] : l, k, c, { e: 0.002 });
    // The slope, and the two upright sides under it.
    return [out(p, s > 0, 0.03), out([[s * S, low, -S + cutBy], p[0], p[2]], s > 0, 0.02), out([p[1], [s * (S - cutBy), low, -S], p[2]], s > 0, 0.02)]; };
  const heat = (r) => (r < 0.72 ? '4fb4f0' : r < 0.82 ? '6f9fd8' : r < 0.93 ? 'a08aa0' : r < 1.05 ? 'c86a62' : 'e8503c');
  const hex = (r) => range(6, (i) => [r * cos((i * PI) / 3), r * sin((i * PI) / 3)]);
  const step = 0.105, dots = range(20, (i) => range(20, (k) => [(k - 9.5 + (i % 2 ? 0.25 : -0.25)) * step, (i - 9.5) * step])).flat().filter(([x, z]) => { const r = Math.hypot(x, z); return r > 0.63 && abs(x) < 0.94 && z > -0.94 && z < 0.76 && abs(x) - z < 1.44 && Math.hypot(abs(x) - 0.72, z - 0.72) > 0.27 && r < 1.2; });
  const onSlope = range(4, (i) => range(5, (k) => [i, k])).flat().filter(([i, k]) => k < 4 - i).map(([i, k]) => { const v = 0.12 + i * 0.2, u = (k - (3 - i) / 2) * 0.13; return [v, u]; });
  // Drawn with its keys in front, then turned round: the player faces the two cut corners.
  return {
    parts: pose([
      plan(rounded([[-0.965, -0.965, 0.05], [0.965, -0.965, 0.05], [0.965, 0.965, 0.05], [-0.965, 0.965, 0.05]]), 0.32, '292b30', [0, 0.18, 0], { e: 0.02, f: 'satin' }), plan(deck(0.12), low - 0.33, c, [0, 0.33 + (low - 0.33) / 2, 0], { e: 0.012, f: 'satin' }),
      plan(deck(0.98), H - low + 0.004, c, [0, low + (H - low) / 2 - 0.002, 0], { e: 0.006, f: 'satin' }), ...slope(1), ...slope(-1),
      ...dots.map(([x, z]) => plan(hex(0.034), 0.01, heat(Math.hypot(x, z)), [x, H + 0.001, z], { e: 0.002, f: 'gloss' })),
      ...[1, -1].flatMap((s) => onSlope.map(([v, u]) => { const q = 1 - v, m = S - cutBy / 2 + (cutBy / 2) * v; return { ...cyl([0.032, 0.032, 0.012, 0.002], v < 0.2 ? 'c86a62' : 'e8503c', [s * (m + u * Math.SQRT1_2), mix(low, H, q) + 0.003, -(m - u * Math.SQRT1_2)], { f: 'gloss' }), ...tilt(s, H - low, cutBy * Math.SQRT1_2) }; })),
      // The boot, five steps, and the stick.
      turn([[0, 0], [0.56, 0, 0.01], [0.56, 0.03, 0.012], [0.48, 0.035], [0.47, 0.075, 0.012], [0.4, 0.08], [0.39, 0.115, 0.012], [0.32, 0.12], [0.31, 0.155, 0.012], [0.25, 0.16], [0.24, 0.195, 0.012], [0, 0.2]], '3a3d44', [0, H - 0.002, 0], { f: 'rubber' }),
      ...[turn([[0, 0], [0.2, 0, 0.02], [0.19, 0.05, 0.02], [0, 0.06]], '26282d', [0, H + 0.19, 0], { f: 'rubber' }), plan(hex(0.185), 1.2, '363940', [0, H + 0.83, 0], { e: 0.025, f: 'satin' }), ...range(6, (i) => { const a = (i + 0.5) * (PI / 3), r = 0.1605; return box([0.012, 1.08, 0.075, 0.004], '4a4d55', [r * cos(a), H + 0.82, r * sin(a)], { r: [0, -a * deg, 0], f: 'satin' }); }), cyl([0.025, 0.025, 0.01, 0.003], '17181b', [0, H + 1.431, 0])].map((q) => ({ ...q, j: 0 })),
      ...[-1, 1].flatMap((s) => [ring([0.182, 0.012], '17181b', [s * 0.75, H + 0.002, 0.75], { r: FACE }), { ...cyl([0.158, 0.168, 0.09, 0.024], teal, [s * 0.75, H + 0.035, 0.75], { f: 'satin' }), j: s < 0 ? 1 : 2 }]),
      // Ribs over the edge between the keys, two slots below, the cable out of the middle.
      ...range(13, (i) => box([0.062, 0.13, 0.05, 0.014], '3f4249', [(i - 6) * 0.083, H - 0.055, S - 0.004], { f: 'satin' })), ...[-1, 1].map((s) => box([0.4, 0.13, 0.05, 0.012], '08080a', [s * 0.62, 0.2, 0.955])), ...[-1, 1].map((s) => box([0.38, 0.05, 0.05, 0.012], '3f4249', [s * 0.62, 0.155, 0.965])),
      box([0.17, 0.17, 0.08, 0.02], '17181b', [0, 0.18, 0.965]), tube([[0, 0.17, 0.96], [0, 0.15, 1.16], [-0.12, 0.05, 1.42], [-0.5, 0.036, 1.56], [-0.98, 0.036, 1.42], [-1.3, 0.036, 1.1], [-1.42, 0.045, 0.72]], [0.036, 0.034], '34363c', { f: 'rubber' }),
      box([0.16, 0.09, 0.3, 0.02], '3a3d44', [-1.42, 0.05, 0.56], { f: 'satin' }), box([0.12, 0.05, 0.17, 0.006], 'c3c8d0', [-1.42, 0.05, 0.34], { f: 'metal' }), box([0.1, 0.022, 0.01, 0.002], '2f3136', [-1.42, 0.042, 0.254]), ...[-1, 1].map((s) => [-0.8, 0.8].map((z) => cyl([0.08, 0.08, 0.02, 0.006], '17181b', [s * 0.8, 0.01, z]))).flat(),
      // Two long keys on the player's side.
      ...[-1, 1].map((s) => cut(rounded([[-0.19, -0.065, 0.06], [0.19, -0.065, 0.06], [0.19, 0.065, 0.06], [-0.19, 0.065, 0.06]]), 0.05, '4a4d55', [s * 0.36, 0.18, -0.975], { e: 0.014, f: 'satin' })),
    ], [0, 180, 0]),
    joints: [{ label: 'Tilt the stick', at: [0, H + 0.1, 0], axis: [1, 0, 0.4], by: 13, press: 1 }, { label: 'Press the button', to: [0, -0.035, 0], press: 1 }, { label: 'Press the button', to: [0, -0.035, 0], press: 1 }],
    view: [-0.6, 0.55],
  };
}
/** Turned to lie on a corner's slope that falls `h` over `run`, towards (s, -1). */
const tilt = (s, h, run) => { const n = new Vector3(s * h * Math.SQRT1_2, run, -h * Math.SQRT1_2).normalize(), e = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n)); return { r: [e.x * deg, e.y * deg, e.z * deg] }; };

/* ---------- Stone Age Gamer: printed covers and stands, all empty. ---------- */
/** Yellow: a sloped front with a slot for the cartridge, a trough for the box, a high back that leans and narrows. */
function boyStand() {
  const c = 'f2dc12', s = 'cdb70a', W = 1.5, x = W / 2;
  const back = [[-0.235, 0.05], [-0.42, 0.98], [-0.36, 0.98], [-0.165, 0.05]];
  return {
    parts: [
      plan(rounded([[-x, 0.4, 0.03], [x, 0.4, 0.03], [x, -0.3, 0.03], [-x, -0.3, 0.03]]), 0.07, c, [0, 0.035, 0], { e: 0.01, f: 'satin' }),
      // The front: an outer wall that slopes, an inner one, ends and two bridges between them.
      side([[0.42, 0.0], [0.335, 0.3], [0.285, 0.3], [0.285, 0.02]], W - 0.01, c, [0, 0, 0], { e: 0.01, f: 'satin' }), side([[0.2, 0.02], [0.2, 0.3], [0.15, 0.3], [0.13, 0.02]], W - 0.01, c, [0, 0, 0], { e: 0.01, f: 'satin' }),
      ...[-1, 1].map((k) => side([[0.4, 0.02], [0.33, 0.299], [0.155, 0.299], [0.14, 0.02]], 0.16, c, [k * (x - 0.086), 0, 0], { e: 0.008, f: 'satin' })), ...[-0.32, 0.32].map((k) => box([0.05, 0.22, 0.12, 0.006], c, [k, 0.18, 0.243], { f: 'satin' })), box([W - 0.3, 0.02, 0.1, 0.004], s, [0, 0.13, 0.243]),
      // The back, a trapezium leaning away; its foot runs out into the trough.
      panel([[-x + 0.005, 0.05, -0.14], [x - 0.005, 0.05, -0.14], [x - 0.13, 1.0, -0.34], [-x + 0.13, 1.0, -0.34]], 0.075, c, { e: 0.016 }), side([[0.14, 0.05], [0.02, 0.066], [-0.08, 0.1], [-0.145, 0.17], [-0.19, 0.16], [-0.19, 0.05]], W - 0.05, c, [0, 0, 0], { e: 0.002, f: 'satin' }),
      side([[back[0][0], 0.05], [-0.23, 0.2], [-0.285, 0.06]], W - 0.05, c, [0, 0, 0], { e: 0.004, f: 'satin' }),
      // The printed layers show as fine lines.
      ...[0.1, 0.155, 0.21, 0.265].map((y) => box([W - 0.04, 0.004, 0.006, 0.001], s, [0, y, 0.416 - (y - 0.02) * 0.286])),
    ],
    view: [0.5, 0.42],
  };
}

/** A thin black lid with a pebbled top and a soft edge; below, the collar that goes into the slot. */
function slotCover() {
  const c = '33353b', at = (x, z, r) => rounded([[-x, -z, r], [x, -z, r], [x, z, r], [-x, z, r]]);
  const grit = range(150, (i) => { const u = (i * 0.61803) % 1, v = (i * 0.75488 + 0.31) % 1; return [(u - 0.5) * 2.36, (v - 0.5) * 0.76, 0.014 + ((i * 7) % 5) * 0.0025]; });
  return {
    parts: [
      plan(at(1.25, 0.45, 0.09), 0.1, c, [0, 0.21, 0], { e: 0.03, f: 'matte' }), plan(at(1.262, 0.462, 0.095), 0.014, '4a4d55', [0, 0.195, 0], { e: 0.004, f: 'satin' }), plan(at(1.2, 0.4, 0.06), 0.01, '2d2f34', [0, 0.258, 0], { e: 0.003, f: 'rubber' }),
      ...grit.map(([x, z, r], i) => plan([[-r, -r * 0.7], [r * 0.6, -r], [r, r * 0.5], [-r * 0.4, r]], 0.008, i % 3 ? '3d4047' : '26282d', [x, 0.263, z], { e: 0.002, f: 'matte' })),
      plan(at(1.1, 0.3, 0.05), 0.17, '2a2c31', [0, 0.085, 0], { h: [at(1.04, 0.24, 0.03).reverse()], e: 0.01, f: 'satin' }), ...[0.05, 0.1].map((y) => plan(at(1.103, 0.303, 0.05), 0.004, '43464e', [0, y, 0], { h: [at(1.09, 0.29, 0.04).reverse()], e: 0.001 })),
    ],
    view: [-0.45, 0.72],
  };
}

/** A long thin bar, standing as it does on the console; behind it, hollow, the two plugs that go into the ports. */
function portCover() {
  const c = '33353b', L = 1.6, h = 0.24, line = (g) => rounded([[-L / 2 + 0.06 + g, g, 0.035], [L / 2 - 0.06 - g, g, 0.035], [L / 2 - g, h - g, 0.035], [-L / 2 + g, h - g, 0.035]]);
  const dee = (g) => rounded([[-0.13 + g * 1.3, 0.045 + g, 0.02], [0.13 - g * 1.3, 0.045 + g, 0.02], [0.155 - g * 1.3, h - 0.045 - g, 0.02], [-0.155 + g * 1.3, h - 0.045 - g, 0.02]]);
  return {
    parts: [
      cut(line(0), 0.03, c, [0, 0, 0.055], { e: 0.01, f: 'matte' }), cut(line(0), 0.09, c, [0, 0, 0.003], { e: 0.008, f: 'satin', h: [line(0.028).reverse()] }), cut(line(-0.003), 0.008, '4d5058', [0, 0, 0.036], { e: 0.002, f: 'satin', h: [line(0.02).reverse()] }), box([L - 0.1, h - 0.07, 0.006, 0.002], '1d1e22', [0, h / 2, 0.037], { f: 'matte' }),
      ...[-0.6, 0.6].map((x) => cut(dee(0), 0.15, '3a3d44', [x, 0, -0.035], { e: 0.008, f: 'satin', h: [dee(0.026).reverse()] })),
      // A flat step under its middle, for a finger.
      box([0.42, 0.02, 0.07, 0.006], '3f4249', [0, 0.006, 0.0], { f: 'satin' }), ...range(5, (i) => box([L - 0.17 + i * 0.02, 0.003, 0.004, 0.001], '43464e', [0, 0.05 + i * 0.035, 0.0705])),
    ],
    view: [-0.55, 0.3],
  };
}

/** One bent sheet: a foot with a honeycomb, a round bend behind, a lip in front for the console, a leaning back. */
function switchStand() {
  const c = '3b3d43', dark = '25272b', W = 1.3, t = 0.055;
  // The sheet's middle, from the foot's front edge to the top.
  const way = [[0.62, 0.05], [0.2, 0.17], [-0.2, 0.285], [-0.42, 0.35], [-0.47, 0.41], [-0.43, 0.47], [-0.3, 0.485], [-0.1, 0.47], [0.02, 0.47]];
  const band = (l) => { const p = flow(l), at = (i) => { const [a, b] = [p[max(0, i - 1)], p[min(p.length - 1, i + 1)]], n = Math.hypot(b[0] - a[0], b[1] - a[1]); return [((a[1] - b[1]) / n) * (t / 2), ((b[0] - a[0]) / n) * (t / 2)]; }; return [...p.map(([x, y], i) => [x + at(i)[0], y + at(i)[1]]), ...p.map(([x, y], i) => [x - at(i)[0], y - at(i)[1]]).reverse()]; };
  const cell = (r) => range(6, (i) => [r * cos((i * PI) / 3), r * sin((i * PI) / 3)]);
  const plane = Math.atan2(0.235, 0.82), [fz, fy] = [0.26, 0.153], cells = [[0, 0], [0, 1], [0, -1], [1, 0.5], [1, -0.5], [-1, 0.5], [-1, -0.5], [2, 0], [-2, 0]];
  return { parts: [
    side(band(way), W, c, [0, 0, 0], { e: 0.012, f: 'satin' }), { ...cut(rounded([[-W / 2, 0], [W / 2, 0], [W / 2, 0.92, 0.09], [-W / 2, 0.92, 0.09]]), t, c, [0, 0.44, -0.055], { e: 0.012, f: 'satin' }), r: [-14.5, 0, 0] }, side(rounded([[0.0, 0.445, 0.01], [0.055, 0.445, 0.02], [0.075, 0.565, 0.02], [0.03, 0.57, 0.02]]), W, c, [0, 0, 0], { e: 0.012, f: 'satin' }),
    ...[-1, 1].map((s) => box([0.05, 0.035, 0.05, 0.01], c, [s * 0.36, 0.51, -0.02])), box([0.24, 0.02, 0.09, 0.006], '101114', [0, 0.494, -0.03]),
    // The honeycomb is pressed into the foot.
    ...cells.map(([a, b]) => { const u = a * 0.196, v = b * 0.226, q = cell(0.12); return { ...cut(q, 0.012, dark, [u, fy + 0.03 + v * sin(plane), fz - v * cos(plane)], { h: [cell(0.103).reverse()], e: 0.002, f: 'matte' }), r: [-90 + plane * deg, 0, 0] }; }),
    ...[-1, 1].flatMap((s) => [[0.52, 0.012], [0.4, 0.03]].slice(0, 1).map(([z, y]) => cyl([0.05, 0.05, 0.024, 0.006], '17181b', [s * 0.5, y, z], { f: 'rubber' }))),
  ], view: [-0.5, 0.3] };
}

/** Eight sloping sides round a hollow; a round scoop on each long side for a remote, a notch at each end. */
function tinkStand() {
  const c = '34363c', lit = '3f4249', H = 0.42, X = 1.02, Z = 0.55, [ix, iz] = [0.68, 0.24];
  const eight = (a, b, k) => [[a, b - k], [a, -b + k], [a - k, -b], [-a + k, -b], [-a, -b + k], [-a, b - k], [-a + k, b], [a - k, b]];
  const out = eight(X, Z, 0.3), rim = eight(ix + 0.05, iz + 0.05, 0.16), hole = eight(ix, iz, 0.14), s = 0.27;
  const at = ([x, z], y) => [x, y, z], hue = (i) => [c, '3a3c43', lit, '3a3c43'][i % 4];
  const slope = (i) => { const j = (i + 1) % 8, [a, b, p, q] = [at(out[i], 0.06), at(out[j], 0.06), at(rim[i], H), at(rim[j], H)]; return [a, b, q, p]; };
  const long = (i) => { const [a, b, q, p] = slope(i), t = (u, v, x) => { const k = (x - u[0]) / (v[0] - u[0]); return u.map((n, w) => mix(n, v[w], k)); }, d = Math.sign(b[0] - a[0]) * s; return [[a, t(a, b, -d), t(p, q, -d), p], [t(a, b, d), b, q, t(p, q, d)]]; };
  /** Let into an end's slope, `w` to each side, from `a` of the way up to its rim. */
  const notch = (k, w, a) => { const p = (u, z) => [k * (mix(X, ix + 0.05, u) + 0.004), mix(0.06, H, u) + 0.003, z], l = [p(a, -w), p(a, w), p(0.99, w), p(0.99, -w)]; return [panel(k > 0 ? [l[1], l[0], l[3], l[2]] : l, 0.02, '15161a', { e: 0.002, f: 'matte' }), box([0.05, 0.12, w * 2, 0.004], '15161a', [k * (ix + 0.022), H - 0.055, 0], { f: 'matte' })]; };
  return {
    parts: [
      plan(out, 0.07, c, [0, 0.035, 0], { h: [eight(ix - 0.12, iz - 0.12, 0.08).reverse()], e: 0.008, f: 'satin' }),
      ...range(8, (i) => (i === 2 || i === 6 ? long(i) : [slope(i)]).map((p) => panel(p, 0.05, hue(i), { e: 0.003 }))).flat(),
      plan(rim, 0.34, c, [0, 0.235, 0], { h: [hole.slice().reverse()], e: 0.012, f: 'satin' }), plan(eight(ix + 0.052, iz + 0.052, 0.16), 0.008, '565a62', [0, H - 0.012, 0], { h: [eight(ix + 0.02, iz + 0.02, 0.15).reverse()], e: 0.002 }),
      // The two scoops: cheeks that stand out of the slope, a round wall behind.
      ...[1, -1].flatMap((v) => [...[-1, 1].map((k) => side([[v * 0.28, 0.02], [v * 0.575, 0.02], [v * 0.575, 0.3], [v * 0.52, 0.36], [v * 0.28, 0.4]], 0.035, lit, [k * 0.27, 0, 0], { e: 0.006, f: 'satin' })), box([0.52, 0.03, 0.28, 0.006], '26282d', [0, 0.085, v * 0.42]), plan([[-0.26, v * 0.57], [-0.26, v * 0.53], [0.26, v * 0.53], [0.26, v * 0.57]], 0.12, lit, [0, 0.08, 0], { e: 0.006, f: 'satin' }),
        plan([[-0.255, v * 0.285], [0.255, v * 0.285], ...range(13, (i) => { const a = (i / 12) * PI; return [0.255 * cos(a), v * (0.47 - 0.15 * sin(a))]; })], 0.32, '2b2d32', [0, 0.24, 0], { e: 0.004, f: 'matte' })]),
      // The notches for air and cables, and the ledges the case rests on.
      ...notch(-1, 0.09, 0.45), ...notch(1, 0.045, 0.3), ...[-0.42, 0.42].map((x) => box([0.12, 0.05, 0.04, 0.006], lit, [x, H - 0.05, -iz + 0.012])), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => cyl([0.05, 0.05, 0.03, 0.006], '17181b', [a * 0.66, 0.006, b * 0.4], { f: 'rubber' }))),
    ],
    view: [-0.6, 0.6],
  };
}

/** A square foot that swells outwards, printed layer by layer: a round-bottomed channel right through it, a pocket on each side for the remote. */
function morphStand() {
  const H = 0.48, n = 32, h = H / n, floor = 0.09, u = 0.2;
  const layer = (i) => {
    const y = (i + 0.5) * h, k = (1 - y / H) ** 1.12, X = 0.39 + 0.23 * k, Z = 0.44 + 0.19 * k, r = 0.17 + 0.05 * k, c = '363940', o = { e: h * 0.3, f: 'satin' }, at = [0, y, 0];
    const whole = rounded([[-X, -Z, r], [X, -Z, r], [X, Z, r], [-X, Z, r]]);
    if (y < floor) return [plan(whole, h + 0.001, c, at, o)];
    // The channel's half width at this height, then the pocket's round inner wall.
    const w = y < floor + u ? Math.sqrt(max(0.002, u * u - (floor + u - y) ** 2)) : u, arc = (flip) => range(13, (j) => { const a = ((j - 6) / 6) * (PI / 2) * flip; return [0.47 - 0.17 * cos(a), 0.25 * sin(a)]; });
    const low = y < 0.14, open = X < 0.5;
    const half = low ? [[w, -Z], [X, -Z, r], [X, Z, r], [w, Z]] : null;
    const pts = half ? rounded(half) : open ? [...rounded([[w, -Z], [X, -Z, min(r, X - w - 0.01)], [X, -0.25]]).slice(0, -1), [X, -0.25], ...arc(1), [X, 0.25], ...rounded([[X, 0.25], [X, Z, min(r, X - w - 0.01)], [w, Z]]).slice(1)] : rounded([[w, -Z], [X, -Z, r], [X, Z, r], [w, Z]]);
    const hole = !low && !open ? { h: [[...arc(1), [0.48, 0.25], [0.48, -0.25]]] } : {};
    return [1, -1].map((s) => plan(pts.map(([a, b]) => [a * s, b]), h + 0.001, c, at, { ...o, ...(hole.h ? { h: hole.h.map((l) => l.map(([a, b]) => [a * s, b])) } : {}) }));
  };
  return {
    parts: [
      ...range(n, layer).flat(),
      // Small ribs hold the case; rubber feet.
      ...[-1, 1].flatMap((s) => [-0.3, 0.3].map((z) => box([0.03, 0.17, 0.05, 0.008], '4a4d55', [s * 0.196, 0.37, z], { f: 'satin' }))), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => cyl([0.05, 0.05, 0.024, 0.006], '17181b', [a * 0.46, 0.002, b * 0.44], { f: 'rubber' }))),
    ],
    view: [-0.55, 0.62],
  };
}

/* ---------- SteelSeries pads. 1 = 100 mm, their true sizes and thickness. ---------- */
/** A line of light grey round a dark mat, so that its edge is seen. */
const rim = (X, Z, r, y, c, w = 0.014) => plan(slab(X, Z, r), 0.006, c, [0, y, 0], { h: [slab(X - w, Z - w, r - w).reverse()], e: 0.001, f: 'matte' });
/** Hard and flat, 3 mm: a smooth plate with a shine, its edge cut at a slant, on a rubber foot. */
function qckHard() {
  const [X, Z, r] = [1.6, 1.35, 0.3];
  return [
    plan(slab(X - 0.012, Z - 0.012, r), 0.016, '17181b', [0, 0.008, 0], { e: 0.003, f: 'rubber' }), plan(slab(X, Z, r), 0.034, '2e3036', [0, 0.03, 0], { e: 0.012, f: 'gloss' }), rim(X - 0.012, Z - 0.012, r, 0.0465, '5b5f68', 0.014),
  ];
}
/** 900 by 400, stitched all round, a green tab out of its right side by the far corner. */
const balance = () => [
  ...rolled({ w: 9, d: 4, t: 0.042, r: 0.14, turns: 0.8, R: 0.42, side: -1, hem: '4a4d54', top: '2a2c31', base: '1b1c20', wide: 0.06 }),
  box([0.2, 0.014, 0.42, 0.005], '1fa98c', [4.55, 0.024, -1.4], { f: 'satin' }), box([0.02, 0.018, 0.34, 0.004], '7fe0c8', [4.6, 0.024, -1.4], { f: 'matte' }),
];

const id = (shop, list) => Object.fromEntries(list.map(([n, m]) => [`g-${shop}-${n}`, m]));
export default {
  ...id('steelseries', [
    // 320 by 270 by 2 mm, round corners: its left side turned up.
    ['5707119001779', { parts: rolled({ w: 3.2, d: 2.7, t: 0.022, r: 0.3, turns: 0.3, R: 0.5, side: -1, top: '2b2d32', base: '1b1c20' }), view: [-0.4, 0.8] }],
    // 250 by 210: the smallest, one corner lifting.
    ['5707119001793', { parts: mat({ w: 2.5, d: 2.1, t: 0.022, r: 0.24, L: 1.05, rise: 0.42, power: 2, top: '2b2d32', base: '1b1c20', flip: 1 }), view: FLAT }],
    // 900 by 400 by 4 mm, its corners tight.
    ['5707119026154', { parts: rolled({ w: 9, d: 4, t: 0.05, r: 0.12, turns: 1.5, R: 0.56, side: 1, top: '2b2d32', base: '202125' }), view: [-0.4, 0.8] }],
    ['5707119036719', { parts: qckHard(), view: [-0.45, 0.72] }],
    ['5707119040495', rival5()], ['5707119043212', aerox3()], ['5707119043755', tusq()], ['5707119048002', novaWhite()], ['5707119065559', rival3(true)], ['5707119065573', rival3(false)],
    // The same cloth as the medium one in lavender, its near corner curling.
    ['5707119066341', { parts: mat({ w: 3.2, d: 2.7, t: 0.022, r: 0.3, L: 1.35, rise: 0.5, power: 2.2, top: '9f94dc', base: '6f6a94' }), view: FLAT }],
    ['63433', { parts: balance(), view: [-0.4, 0.8] }],
  ]),
  ...id('stoneagegamer', [
    ['sag0031664-zz-1a', ranger()], ['sag034642-ub-2', boyStand()], ['sag035017', slotCover()], ['sag035029', portCover()], ['sagatri26usb-zz-1f', trooper()], ['sagrfrmorpvs-mm-4g', morphStand()], ['sagrfrswitch-ccc-1b', switchStand()], ['sagrfrtvstd-hb-k6', tinkStand()],
  ]),
};
export { aerox3, novaWhite, recolour, rival3, rolled };
