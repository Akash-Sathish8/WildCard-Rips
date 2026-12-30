/** Razer and PowerA. Shapes and colours by eye from the makers' and reviewers' pages; no picture is used. */
import { Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cap, cut, cyl, FACE, hull, ring, rounded, tube, turn } from '../kit.mjs';

const { abs, atan, cos, sin, PI, max, min, sign } = Math;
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
/** Lights along the skin: [x, z] on the top, one colour after the other. */
const lights = (points, hues, t, o) => { const q = dense(points, 6), n = hues.length; return hues.map((c, i) => tube(q.slice(Math.floor((i * (q.length - 1)) / n), Math.floor(((i + 1) * (q.length - 1)) / n) + 1), [t, t], c, { f: 'glow', ...o })); };
/** The cable: a sleeve at the nose, then a loop on the desk to the side `s`. */
const cord = (c, tip, { y = 0.09, z = 0.58, s = -1, r = 0.018 } = {}) => [
  tube([[0, y, z - 0.03], [0, y - 0.004, z + 0.11]], [0.036, 0.025], tip, { f: 'rubber' }),
  tube([[0, y - 0.003, z + 0.08], [0, y - 0.03, z + 0.2], [s * 0.05, 0.03, z + 0.33], [s * 0.24, r + 0.002, z + 0.41], [s * 0.46, r + 0.002, z + 0.33], [s * 0.56, r + 0.002, z + 0.14]], [r, r], c, { f: 'rubber' }),
];
const skates = (c, F = 0.4, B = -0.44) => feet(c, [[0, F - 0.04, 0.2, 0.05], [0, B + 0.12, 0.14, 0.06]]);
const VIEW = [-0.75, 0.62];


/* ---------- Mats, flat or partly rolled up. ---------- */
const upright = (q) => ({ ...q, r: [-90, 0, 0] });
const slab = (X, Z, r) => rounded([[-X, -Z, r], [X, -Z, r], [X, Z, r], [-X, Z, r]]);
const sum = (l) => l.reduce((a, b) => a + b, 0);
const ringOf = (line, y, t, hues, o) => { const p = line.concat([line[0]]), long = p.map((q, i) => (i ? Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0)), all = sum(long); let at = 0; const marks = long.map((l) => (at += l) / all);
  const point = (u) => { const i = max(1, marks.findIndex((m) => m >= u - 1e-9)), k = (u - marks[i - 1]) / (marks[i] - marks[i - 1] || 1); return [mix(p[i - 1][0], p[i][0], k), y, -mix(p[i - 1][1], p[i][1], k)]; };
  return hues.map((c, i) => { const [a, b] = [i / hues.length, (i + 1) / hues.length]; return tube([point(a), ...p.map(([x, z], k) => [marks[k], [x, y, -z]]).filter(([m]) => m > a + 0.002 && m < b - 0.002).map(([, v]) => v), point(b)], [t, t], c, { f: 'glow', ...o }); }); };
const rolled = ({ w, d, t, r = 0.1, turns = 1.4, R = 0.4, side = -1, top = '2a2c31', base = '17181b', art, wide = 0.05 }) => {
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
  if (side > 0) return [...parts.map(twin), ...(art ? art([-free + wide, -end - 0.02, -Z + wide, Z - wide], t + 0.004) : [])];
  return [...parts, ...(art ? art([end + 0.02, free - wide, -Z + wide, Z - wide], t + 0.004) : [])];
};

/* ---------- Headsets. The wearer's left ear, with the microphone, is at +x. ---------- */
const r4 = (v) => +v.toFixed(4);
/** A soft oval: half sizes, how square. */
const egg = (a, b, n = 2, k = 44) => range(k, (i) => { const t = (i * 2 * PI) / k, q = (v) => sign(v) * abs(v) ** (2 / n); return [r4(a * q(cos(t))), r4(b * q(sin(t)))]; });
/** A box with round corners, seen from the front. */
const soft = (a, b, r) => rounded([[-a, -b, r], [a, -b, r], [a, b, r], [-a, b, r]]);

const OUT = [0, 0, -90];
/** An outline drawn as [towards the face, up], with its depth along x; on both ears. */
const ear = (pts, d, c, [x, y, z = 0], { h, ...o } = {}) => {
  const f = (l) => l.map(([a, b]) => [-a, b]).reverse();
  return cut(f(pts), d, c, [x, y, z], { r: [0, 90, 0], m: 1, ...(h ? { h: h.map(f) } : {}), ...o });
};
/** An ear cushion with its opening, and the dark cloth inside. */
const cushion = (a, b, n, c, [x, y], { d = 0.17, rim = 0.16, f = 'soft', inner = '0c0d0f' } = {}) => [
  ear(egg(a, b, n), d, c, [x, y], { h: [egg(a - rim, b - rim, n)], e: min(d * 0.44, rim * 0.46), f }),
  ear(egg(a - rim + 0.05, b - rim + 0.05, n), 0.03, inner, [x + d * 0.36, y], { e: 0.008, f: 'rubber' }),
];
/** A band over the head: how wide, how high, where its legs begin and end, how thick and how deep. */
const band = ({ rx, top, y0, foot, th, d, n = 2.1, e = 0.02, z = 0 }, c, o) => {
  const line = (a, b) => [[a, foot], ...range(33, (i) => { const t = (i * PI) / 32, q = (v) => sign(v) * abs(v) ** (2 / n); return [r4(a * q(cos(t))), r4(y0 + (b - y0) * q(sin(t)))]; }), [-a, foot]];
  return cut([...line(rx, top), ...line(rx - th, top - th).reverse()], d, c, [0, 0, z], { e, ...o });
};
/** Only the top of such a band, between two angles: a cushion under it. */
const crown = ({ rx, top, y0, th, d, n = 2.1, e = 0.03, from = 25, to = 155 }, c, o) => {
  const line = (a, b) => range(29, (i) => { const t = ((from + ((to - from) * i) / 28) * PI) / 180, q = (v) => sign(v) * abs(v) ** (2 / n); return [r4(a * q(cos(t))), r4(y0 + (b - y0) * q(sin(t)))]; });
  return cut([...line(rx, top), ...line(rx - th, top - th).reverse()], d, c, [0, 0, 0], { e, ...o });
};
const lead = (x, y, c, z = 0, t = 0.018) => [
  tube([[x, y + 0.05, z], [x + 0.005, y - 0.03, z - 0.02]], [0.032, 0.024], c, { f: 'rubber' }),
  tube([[x, y, z], [x + 0.03, 0.03, z - 0.1], [x - 0.04, 0.02, -0.46], [0.25, 0.02, -0.62], [-0.15, 0.02, -0.56], [-0.42, 0.02, -0.4]], [t, t], c, { f: 'rubber' }),
];
const swing = (at, by = -100) => ({ label: 'Swing the microphone', at, axis: [1, 0, 0], by });
const HEAD = [-0.55, 0.14];
const moves = (parts, j = 0) => parts.map((q) => ({ ...q, j }));

/* ---------- Keyboards. 1 = 100 mm. ---------- */
const U = 0.1905;
/** Places [width in keys, …] from `x` (in keys); a negative width is a gap. Gives [x, z, w, d, row], all in keys. */
const row = (list, x, z, r) => list.flatMap((w, i) => (w < 0 ? [] : [[x + sum(list.slice(0, i).map(abs)) + w / 2, z + 0.5, w, 1, r]]));
const ones = (n) => range(n, () => 1);
const MAIN = [[...ones(13), 2], [1.5, ...ones(12), 1.5], [1.75, ...ones(11), 2.25], [2.25, ...ones(10), 2.75], [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25]];
const FKEYS = [1, -1, ...ones(4), -0.5, ...ones(4), -0.5, ...ones(4)];
const rowsOf = (list, x, z, r = 0) => list.flatMap((l, i) => row(l, x, z + i, r + i));
const tkl = (gap, sys = true) => [
  ...row(FKEYS, 0, 0, 0), ...(sys ? row(ones(3), 15.25, 0, 0) : []), ...rowsOf(MAIN, 0, 1 + gap, 1),
  ...rowsOf([ones(3), ones(3)], 15.25, 1 + gap, 1), ...row([1], 16.25, 4 + gap, 4), ...row(ones(3), 15.25, 5 + gap, 5),
];

/** Blocks alike on both sides of one line are kept once: the model is moved so that this line is its middle. */
function paired(parts) {
  const look = (q) => JSON.stringify([q.p, q.c, q.f, q.r, q.at[1], q.at[2]]);
  const boxes = parts.filter((q) => q.s === 'box' && !q.m && q.j === undefined && !q.r?.[1] && !q.r?.[2]);
  const alike = Map.groupBy(boxes, look);
  const pairs = (x0) => {
    const kept = new Set(), gone = new Set();
    for (const group of alike.values())
      for (const q of group) {
        if (q.at[0] - x0 < 0.01) continue;
        const twin = group.find((o) => !gone.has(o) && abs(o.at[0] + q.at[0] - 2 * x0) < 0.0015);
        if (twin) { kept.add(q); gone.add(twin); }
      }
    return { x0, kept, gone };
  };
  const { x0, kept, gone } = range(161, (i) => pairs(((i - 40) * U) / 8 + (boxes[0].at[0] % (U / 8)))).reduce((a, b) => (b.gone.size > a.gone.size ? b : a));
  return parts.filter((q) => !gone.has(q)).map((q) => ({ ...q, at: [r4(q.at[0] - x0), q.at[1], q.at[2]], ...(kept.has(q) ? { m: 1 } : {}) }));
}
/**
 * A keyboard: its keys (in keys, from the top left one), the margins round them, its slope and height at the front.
 * `add(on)` gives what else is on it: `on(z)` is the deck's height there; x and z in 100 mm from the keys' corner.
 */
function board({ keys, left = 0.09, right = 0.09, back = 0.09, front = 0.09, slope = 0.08, low = 0.16, body, bodyF = 'satin', e = 0.03, cap: cp = {}, glow = [], add = () => [], view = [-0.42, 0.74] }) {
  const across = max(...keys.map(([x, , w]) => x + w / 2)) * U, deep = max(...keys.map(([, z, , d]) => z + d / 2)) * U;
  const a = -back, b = deep + front, W = across + left + right, mid = (across + right - left) / 2, tilt = (atan(slope) * 180) / PI;
  const on = (z) => low + slope * (b - z);
  const { c = '2b2d32', h = 0.11, side = 0.03, f = 'satin', up = 0.03, r = 0.024 } = cp;
  const colour = typeof c === 'function' ? c : () => c;
  const parts = [
    // Along x: a wedge, higher at the back.
    cut([[-b, 0], [-a, 0], [-a, on(a)], [-b, on(b)]], W, body, [mid, 0, 0], { r: [0, 90, 0], e, f: bodyF }),
    ...glow.flatMap(({ x: [p, q], z: [m, n], hues }) => hues.map((k, i) => box([(((q - p) * U) / hues.length) + 0.001, 0.02, (n - m) * U, 0.003], k, [(p + ((q - p) * (i + 0.5)) / hues.length) * U, on(((m + n) / 2) * U) + 0.004, ((m + n) / 2) * U], { r: [tilt, 0, 0], f: 'glow' }))),
    ...keys.map((k, i) => box([r4(k[2] * U - side), h, r4(k[3] * U - side), r], colour(k, i), [k[0] * U, r4(on(k[1] * U) + up + h / 2), k[1] * U], { r: [r4(tilt), 0, 0], f })),
    ...add(on, { across, deep, W, mid, tilt, a, b }),
  ];
  return { parts: paired(parts), view };
}
const wire = (x, y, z, c = '2a2b30') => tube([[0, 0, 0.03], [0, -0.01, -0.14], [0.06, 0.03 - y, -0.3], [0.32, 0.024 - y, -0.42], [0.7, 0.024 - y, -0.36]], [0.024, 0.02], c, { at: [x, y, z], f: 'rubber' });
const KEYGLOW = ['f0473a', 'f7822b', 'f5c62c', '9bdc3c', '3fd06a', '2fcfc0', '35a4f0', '4a68f0', '8a52ea', 'd446cf'];
const pip = (c, x, y, z, w = 0.025, f = 'glow') => box([w, 0.012, 0.025, 0.004], c, [x, y, z], { f });

/* ---------- Controllers. Standing, face to +z. ---------- */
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
const usbA = (x, y, z, c = '3a7de0') => [box([0.14, 0.062, 0.02, 0.006], '0a0b0d', [x, y, z]), box([0.115, 0.022, 0.024, 0.003], c, [x, y + 0.008, z])];
const usbC = (x, y, z) => [box([0.095, 0.036, 0.02, 0.017], '0a0b0d', [x, y, z]), box([0.062, 0.01, 0.024, 0.004], '9ba0a8', [x, y, z])];
const hdmi = (x, y, z) => [cut([[-0.075, 0.028], [0.075, 0.028], [0.075, -0.008], [0.055, -0.028], [-0.055, -0.028], [-0.075, -0.008]], 0.02, '0a0b0d', [x, y, z], { e: 0.003 }), box([0.1, 0.012, 0.024, 0.003], '9ba0a8', [x, y + 0.004, z])];
const lan = (x, y, z) => [box([0.15, 0.125, 0.02, 0.008], '0a0b0d', [x, y, z]), ...range(5, (i) => box([0.009, 0.03, 0.022, 0.002], 'd9b45a', [x - 0.036 + i * 0.018, y + 0.036, z])), box([0.03, 0.02, 0.022, 0.004], '7dea6e', [x + 0.05, y - 0.045, z], { f: 'glow' })];
const side = (pts, w, c, at = [0, 0, 0], o) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], ...o });

/* ---------- The mice. ---------- */
const LINE = '050506', SHELL = '303238', KEY = '4b4e56', LIME = '44e02e';
/** Colours one after the other round a mouse's foot, tail to nose on each side. */
const underglow = (F, y, hues, t) => {
  const [z0, z1] = [F[0][0], F.at(-1)[0]], way = [[0, z0 - 0.002], ...range(23, (i) => { const [z, w, , , , m] = sect(F, mix(z0, z1, (1 - cos((PI * (i + 1)) / 24)) / 2)); return [w + 0.003, z, m]; }), [0, z1 + 0.002]];
  return [-1, 1].flatMap((s) => lights(way.map(([a, z, m = 0]) => [m + s * a, y, z]), hues, t));
};
const rim = (y, z, r, c, t = 0.008, gap = 0.031) => [-1, 1].map((s) => ({ ...ring([r, t], c, [gap * s, y, z], { r: [0, 90, 0], f: 'glow' }), j: 0 }));

/** The thumb's shelf, the heavy wheel, the trigger ahead of the two thumb keys, a rainbow all round the foot. */
function basilisk() {
  const B = form({ L: 1.3, w: [[-1, 0.31], [-0.45, 0.335], [0.1, 0.3], [0.6, 0.318], [1, 0.3]], m: [[-1, -0.02], [0, -0.012], [1, 0]], t: [[-1, 0.24], [-0.36, 0.43], [0.05, 0.4], [0.6, 0.28], [1, 0.18]], n: [[-1, 2.4], [0, 2.7], [1, 3.4]], foot: 0.05, tail: 2.3, nose: 5, end: [0.13, 0.11] });
  const F = B.map(([z, a, , , , m]) => [z, a - 0.012, 0, 0.08, 5, m]);
  const shelf = [[-0.47, 0.03, 0.03, 0.07, 2.4, 0.25], [-0.42, 0.1, 0, 0.12, 2.5, 0.26], [-0.28, 0.17, 0, 0.145, 2.6, 0.285], [-0.08, 0.19, 0, 0.125, 2.6, 0.295], [0.1, 0.16, 0, 0.115, 2.6, 0.275], [0.21, 0.09, 0, 0.1, 2.5, 0.25], [0.26, 0.03, 0.03, 0.07, 2.4, 0.24]];
  return {
    parts: [
      hull(B, SHELL, { f: 'satin' }), hull(F, '15161a', { f: 'matte' }), hull(shelf, '3a3d44', { f: 'rubber' }), ...underglow(F, 0.04, ['8a5ae6', '4f7cf0', '35bfe6', '44e02e', 'd8e02e', 'f7a02c', 'f0503c'], 0.013),
      // The same light runs on round the shelf's edge.
      ...lights(shelf.map(([z, a, , , , m]) => [m + a + 0.003, 0.05, z]), ['4f7cf0', '35bfe6', '44e02e', 'd8e02e'], 0.012),
      strip(B, { z: [-0.1, 0.63], w: 0.064, up: 0.005, e: 12 }, '0e0f12', { f: 'gloss' }), strip(B, { z: [0.2, 0.5], w: 0.048, up: 0.0085 }, '030304', { f: 'matte' }),
      wheel(0.262, 0.355, 0.128, 0.062, '6a6e77', { j: 0, f: 'metal' }), ...rim(0.262, 0.355, 0.1, LIME, 0.009, 0.033),
      strip(B, { z: [0.07, 0.165], w: 0.034, up: 0.02, e: 5 }, KEY, { f: 'gloss' }), strip(B, { z: [-0.05, 0.045], w: 0.034, up: 0.018, e: 5 }, KEY, { f: 'gloss' }),
      over(B, 1, [[0.066, -0.09], [0.17, -0.1], [0.26, -0.03]], [[0.285, 0.12], [0.22, 0.34], [0.15, 0.52]], LINE, 0.007), over(B, -1, [[0.066, -0.09], [0.17, -0.12], [0.28, -0.06]], [[0.27, 0.1], [0.21, 0.32], [0.15, 0.52]], LINE, 0.007),
      flank(B, 1, { z: [0.04, 0.22], y: [0.285, 0.25], h: 0.026, out: 0.022, e: 4 }, KEY, { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.2, 0.025], y: [0.292, 0.288], h: 0.028, out: 0.022, e: 4 }, KEY, { f: 'gloss', j: 2 }),
      // The trigger: a long blade, forward of the keys and lower.
      flank(B, 1, { z: [0.19, 0.4], y: [0.19, 0.155], h: 0.03, out: 0.045, deep: 0.08, e: 3 }, '5c606a', { f: 'gloss' }),
      ...cord('26282d', '34363c', { y: 0.12, z: 0.635 }), ...skates('eceef2', 0.42, -0.44),
    ],
    joints: [roll(0.262, 0.355), press(1), press(1)], view: VIEW,
  };
}

/** The same from both sides: low nose, a waist, its hump far back; two separate button plates, no light, no cable. */
function viper() {
  const B = form({ L: 1.271, w: [[-1, 0.27], [-0.5, 0.318], [0.08, 0.27], [0.62, 0.3], [1, 0.3]], t: [[-1, 0.2], [-0.32, 0.4], [0.05, 0.372], [0.6, 0.25], [1, 0.15]], n: [[-1, 2.3], [0, 2.7], [1, 3.6]], tail: 2.1, nose: 6.5, end: [0.11, 0.09] });
  return {
    parts: [
      hull(B, '363940', { f: 'matte' }), hull(B.map(([z, a, , , , m]) => [z * 0.95, a * 0.88, 0, 0.06, 5, m]), '141518', { f: 'satin' }),
      strip(B, { z: [0.12, 0.632], w: 0.046, up: 0.004, e: 14 }, '101114', { f: 'gloss' }), strip(B, { z: [0.2, 0.48], w: 0.038, up: 0.0075, e: 6 }, '030304', { f: 'matte' }),
      wheel(0.228, 0.345, 0.115, 0.058, '555962', { j: 0 }), blob([0.012, 0.006, 0.012], LIME, [0, topAt(B, 0, 0.15) + 0.005, 0.15], { f: 'glow' }),
      // Each button's back edge runs straight across, then turns forward along the side.
      over(B, 1, [[0, 0.08], [0.12, 0.075], [0.215, 0.08]], [[0.275, 0.13], [0.225, 0.3], [0.16, 0.56]], LINE, 0.0085, { m: 1 }),
      flank(B, 1, { z: [0.03, 0.2], y: [0.235, 0.215], h: 0.022, out: 0.018, e: 5 }, '60646e', { f: 'satin', j: 1 }), flank(B, 1, { z: [-0.17, 0.015], y: [0.245, 0.238], h: 0.024, out: 0.018, e: 5 }, '60646e', { f: 'satin', j: 2 }),
      // The hatch over its battery: a fine line across the palm.
      over(B, 1, [[0, -0.13], [0.12, -0.14], [0.2, -0.19]], [[0.25, -0.27], [0.19, -0.42]], '17181b', 0.004, { m: 1 }),
      ...skates('eceef2', 0.46, -0.44), cyl([0.06, 0.06, 0.012, 0.004], '4b4e56', [0, 0.001, 0]),
    ],
    joints: [roll(0.228, 0.345), press(1), press(1)], view: VIEW,
  };
}

/** For the right hand: a tall round hump that leans, a deep waist, and buttons that flare out past the nose. */
function deathadder() {
  const B = form({ L: 1.24, w: [[-1, 0.3], [-0.5, 0.35], [0.05, 0.285], [0.55, 0.325], [1, 0.35]], m: [[-1, -0.04], [-0.4, -0.02], [0.3, 0.012], [1, 0.02]], t: [[-1, 0.27], [-0.4, 0.44], [0, 0.415], [0.55, 0.285], [1, 0.19]], n: [[-1, 2.2], [0, 2.4], [1, 2.9]], tail: 2.3, nose: 5.5, end: [0.13, 0.12] });
  // The two buttons are one shell with the palm; their tips reach over the nose, the left one further.
  const tip = (s, reach) => hull([[0.26, 0.11, 0.17, 0, 3.4], [0.42, 0.13, 0.1, 0, 3.6], [0.55, 0.138, 0.07, 0, 3.8], [reach - 0.03, 0.13, 0.07, 0, 3.4], [reach, 0.1, 0.1, 0, 2.8]].map(([z, a, f, , n], i) => { const x = 0.018 + s * [0.165, 0.18, 0.186, 0.186, 0.182][i]; return [z, a, f, i < 3 ? topAt(B, x, z) + [0.003, 0.012, 0.012][i] : [0.185, 0.145][i - 3], n, x]; }), '383b42', { f: 'satin' });
  return {
    parts: [
      hull(B, '383b42', { f: 'satin' }), tip(1, 0.665), tip(-1, 0.65),
      strip(B, { x: 0.018, z: [0.0, 0.605], w: 0.044, up: 0.004, e: 14 }, '101114', { f: 'gloss' }), strip(B, { x: 0.018, z: [0.2, 0.47], w: 0.038, up: 0.008, e: 6 }, '030304', { f: 'matte' }),
      { ...wheel(0.258, 0.335, 0.12, 0.062, '565a63', { j: 0 }), at: [0.018, 0.258, 0.335] }, strip(B, { x: 0.018, z: [0.06, 0.155], w: 0.024, up: 0.018, e: 5 }, '5c606a', { f: 'gloss' }),
      ...[1, -1].map((s) => seam(B, [[0.018 + s * 0.05, 0.29], [0.018 + s * 0.052, 0.12], [0.018 + s * 0.05, 0.0], [0.018 + s * 0.02, -0.07]], LINE, 0.006)),
      // Ribbed holds, darker and rougher than the shell.
      ...[1, -1].flatMap((s) => range(6, (i) => flank(B, s, { z: [-0.3 + i * 0.075, -0.25 + i * 0.075], y: [0.16, 0.15], h: 0.055 - abs(i - 2.5) * 0.006, out: 0.007, e: 4 }, '1a1b1f', { f: 'rubber' }))),
      flank(B, 1, { z: [0.05, 0.235], y: [0.295, 0.25], h: 0.026, out: 0.024, e: 4 }, '60646e', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.2, 0.035], y: [0.31, 0.3], h: 0.03, out: 0.024, e: 4 }, '60646e', { f: 'gloss', j: 2 }),
      ...skates('eceef2', 0.44, -0.44),
    ],
    joints: [{ ...roll(0.258, 0.335), at: [0.018, 0.258, 0.335] }, press(1), press(1)], view: VIEW,
  };
}

/** Everything the other way round: twelve lit keys for a left hand's thumb, a rest for the ring finger opposite. */
function naga() {
  const B = form({ L: 1.19, w: [[-1, 0.3], [-0.45, 0.33], [0.1, 0.315], [0.6, 0.31], [1, 0.28]], t: [[-1, 0.26], [-0.35, 0.44], [0.05, 0.42], [0.6, 0.3], [1, 0.19]], n: [[-1, 2.6], [0, 3.2], [1, 3.4]], m: [[-1, 0.02], [0, 0.03], [1, 0.01]], tail: 2.4, nose: 4.6, end: [0.14, 0.12] });
  const shelf = [[-0.52, 0.04, 0.03, 0.08, 2.6, -0.17], [-0.46, 0.15, 0, 0.13, 2.8, -0.19], [-0.3, 0.22, 0, 0.16, 3, -0.215], [-0.05, 0.225, 0, 0.17, 3, -0.215], [0.2, 0.19, 0, 0.16, 3, -0.2], [0.36, 0.12, 0, 0.13, 2.8, -0.185], [0.44, 0.04, 0.03, 0.08, 2.6, -0.18]];
  const cells = range(12, (i) => [Math.floor(i / 3), i % 3]);
  const right = [
    hull(B, SHELL, { f: 'satin' }), hull(shelf, '3d4047', { f: 'rubber' }),
    strip(B, { z: [-0.13, 0.565], w: 0.058, up: 0.005, e: 12 }, '0e0f12', { f: 'gloss' }), strip(B, { z: [0.15, 0.43], w: 0.044, up: 0.0085 }, '030304', { f: 'matte' }),
    wheel(0.27, 0.295, 0.12, 0.056, '565a63', { j: 0 }), ...rim(0.27, 0.295, 0.105, LIME),
    ...[0.03, -0.075].map((z) => strip(B, { z: [z - 0.04, z + 0.045], w: 0.034, up: 0.02, e: 6 }, KEY, { f: 'gloss' })),
    seam(B, [[0.06, -0.12], [0.18, -0.11], [0.245, -0.05], [0.262, 0.08], [0.25, 0.3], [0.215, 0.47]], LINE, 0.006), over(B, -1, [[0.06, -0.12], [0.18, -0.11], [0.24, -0.04]], [[0.3, 0.1], [0.24, 0.3], [0.16, 0.46]], LINE, 0.006),
    // The keypad: a panel of light, three rows of four keys standing out of it.
    flank(B, 1, { z: [-0.34, 0.29], y: [0.205, 0.195], h: 0.142, out: 0.006, e: 12 }, '0c0d0f', { f: 'gloss' }), ...range(3, (k) => flank(B, 1, { z: [-0.325, 0.275], y: [0.29 - k * 0.088, 0.28 - k * 0.088], h: 0.04, out: 0.012, e: 12 }, LIME, { f: 'glow' })),
    ...cells.map(([i, k]) => flank(B, 1, { z: [-0.31 + i * 0.146, -0.187 + i * 0.146], y: [0.29 - k * 0.088, 0.288 - k * 0.088], h: 0.032 - (i % 3 ? 0 : 0.002), out: k === 1 ? 0.03 : 0.036, e: 6 }, '3d4047', { f: 'satin', ...(i === 3 && k === 0 ? { j: 1 } : {}) })),
    blob([0.045, 0.01, 0.045], LIME, [0.02, topAt(B, 0.02, -0.38) - 0.001, -0.38], { r: [-28, 0, 0], f: 'glow' }),
    ...cord('26282d', '34363c', { y: 0.12, z: 0.58 }), ...skates('eceef2', 0.4, -0.42),
  ];
  return { parts: right.map(twin), joints: [roll(0.27, 0.295), press(-1)], view: [0.75, 0.55] };
}

/* ---------- Mats. ---------- */
/** A hard sheet: beads all over it, a cut edge that catches the light, not a fold in it. */
const acari = () => {
  const W = 4.2, D = 3.2, t = 0.05;
  return [
    upright(cut(slab(W / 2, D / 2, 0.22), t, '8d929c', [0, t / 2, 0], { e: 0.016, f: 'metal' })), upright(cut(slab(W / 2 - 0.04, D / 2 - 0.04, 0.19), 0.012, '2b2d33', [0, t + 0.002, 0], { e: 0.003, f: 'gloss' })),
    // Beads: each row one toothed strip, every second row moved by half a bead.
    ...range(24, (i) => { const n = 41, p = 0.098, x0 = (-n * p) / 2 + (i % 2 ? p / 2 : 0) - p / 4, r = 0.03, far = i < 2 || i > 21 ? 2 : 0; return upright(cut([...range(n - far * 2, (k) => [[x0 + (k + far) * p, -0.003], [x0 + (k + far) * p + r, -r], [x0 + (k + far) * p + r * 2, -0.003]]).flat(), ...range(n - far * 2, (k) => [[x0 + (n - 1 - far - k) * p + r * 2, 0.003], [x0 + (n - 1 - far - k) * p + r, r], [x0 + (n - 1 - far - k) * p, 0.003]]).flat()], 0.012, '4b4e56', [0, t + 0.01, -1.495 + i * 0.13], { e: 0.004, f: 'gloss' })); }),
    box([0.3, 0.008, 0.045, 0.003], LIME, [1.75, t + 0.012, -1.42], { f: 'satin' }),
  ];
};
/** Light from edge to edge: fifteen zones shine through a smoky sheet, brighter at its rim. */
const firefly = () => {
  const W = 3.6, D = 2.78, wash = (u) => { const q = u * (hues.length - 1), i = min(hues.length - 2, Math.floor(q)), [a, b] = [hues[i], hues[i + 1]].map((h) => h.match(/../g).map((v) => parseInt(v, 16))); return a.map((v, k) => Math.round(mix(v, b[k], q - i) * 0.3 + 14).toString(16).padStart(2, '0')).join(''); };
  const hues = ['f0402c', 'f7822b', 'e8d02c', '6fd63c', '2fd09a', '2f9cf0', '5a5cf0', 'b04ce6', 'f04a9a'], n = 32, X = W - 0.12, Z = D - 0.12;
  return [
    upright(cut(slab(W / 2, D / 2, 0.2), 0.05, '1d1e22', [0, 0.025, 0], { e: 0.012, f: 'satin' })), ...ringOf(slab(W / 2 - 0.005, D / 2 - 0.005, 0.2), 0.045, 0.026, [...hues, 'f0402c', 'f7822b', 'e8d02c']),
    ...range(n, (i) => box([X / n + 0.001, 0.012, i % (n - 1) ? Z : Z - 0.16, 0.001], wash(i / (n - 1)), [-X / 2 + (X / n) * (i + 0.5), 0.052, 0], { f: 'glow' })),
    // The box at the far edge, with a socket for the mouse, and the cable.
    box([0.9, 0.13, 0.26, 0.04], '34363c', [-0.9, 0.075, -D / 2 - 0.08], { f: 'satin' }), box([0.8, 0.012, 0.012, 0.004], '6d727c', [-0.9, 0.142, -D / 2 + 0.02], { f: 'metal' }), ...usbA(-0.72, 0.075, -D / 2 - 0.208, LIME),
    tube([[-1.15, 0.07, -D / 2 - 0.2], [-1.15, 0.06, -D / 2 - 0.4], [-0.9, 0.03, -D / 2 - 0.58], [-0.2, 0.028, -D / 2 - 0.6], [0.5, 0.028, -D / 2 - 0.42]], [0.032, 0.028], '34363c', { f: 'rubber' }),
  ];
};
/** Soft weave, desk-wide; rolled from one end, so its green back shows. */
const gigantus = () => rolled({ w: 9.4, d: 4.1, t: 0.05, r: 0.16, turns: 1.3, R: 0.55, side: -1, top: '34363d', base: '237a1c' });

/* ---------- The keyboard. ---------- */
const blackwidow = () => board({
  keys: tkl(0.35), body: '43464e', bodyF: 'satin', low: 0.17, slope: 0.1, back: 0.14, left: 0.13, right: 0.13, front: 0.13, e: 0.035, cap: { c: '2b2d32', side: 0.04, h: 0.13, up: 0.045 },
  glow: [{ x: [0, 15], z: [0, 1], hues: KEYGLOW }, { x: [0, 15], z: [1.35, 6.35], hues: KEYGLOW }, { x: [15.25, 18.25], z: [0, 1], hues: ['d446cf', 'f0503c'] }, { x: [15.25, 18.25], z: [1.35, 3.35], hues: ['d446cf', 'f0503c'] }, { x: [16.25, 17.25], z: [4.35, 5.35], hues: ['e8489a'] }, { x: [15.25, 18.25], z: [5.35, 6.35], hues: ['d446cf', 'f0503c'] }],
  add: (on, { across, b }) => [...range(3, (i) => pip(i ? 'eef4fa' : LIME, (15.85 + i * 0.9) * U, on(4 * U) + 0.004, 3.85 * U, 0.03)), box([0.5, 0.02, 0.03, 0.006], '7d828c', [across / 2, on(b) - 0.075, b - 0.004], { f: 'metal' }), wire(across / 2, 0.16, -0.14, '34363c')],
});

/* ---------- Headsets. ---------- */
/** A cat's ear: a rounded triangle, its frame and what is let into it. `lit`: a line of light inside the frame. */
const cat = ({ w, h, lean, at, frame, fill, lit, f = 'satin' }) => {
  const tri = (k, y0 = 0) => { const q = rounded([[-w * k, y0, 0.05 * k], [w * k, y0, 0.05 * k], [w * 0.22 * k, y0 + h * k, 0.075 * k]]); return q; };
  const parts = [cut(tri(1), 0.12, frame, [0, 0, 0], { e: 0.03, f })];
  for (const s of [1, -1]) {
    if (lit) parts.push(cut(tri(0.79, h * 0.075), 0.02, lit, [0, 0, s * 0.058], { e: 0.004, f: 'glow' }), cut(tri(0.66, h * 0.11), 0.02, '141518', [0, 0, s * 0.064], { e: 0.004, f: 'gloss' }), cut(tri(0.5, h * 0.155), 0.02, lit, [0, 0, s * 0.07], { e: 0.004, f: 'glow' }));
    else parts.push(cut(tri(0.7, h * 0.1), 0.024, fill, [0, 0, s * 0.058], { e: 0.01, f: 'soft' }));
  }
  return pose(parts, [0, 0, lean], at).flatMap((q) => [q, twin(q)]);
};
/** What both Kitty headsets share: round cups, a yoke with a sliding block, a thick band. */
const kittyBody = ({ c, dark, pad, trim }) => {
  const y = 0.48;
  return [
    ...cushion(0.42, 0.44, 2, pad, [0.45, y], { d: 0.21, rim: 0.18 }),
    turn([[0, 0], [0.42, 0, 0.02], [0.43, 0.07, 0.02], [0.4, 0.14, 0.03], [0, 0.15]], c, [0.55, y, 0], { r: OUT, m: 1, f: 'satin' }),
    ear(rounded([[-0.24, 0, 0.06], [0.24, 0, 0.06], [0.1, 0.17, 0.05], [0.085, 0.36, 0.02], [-0.085, 0.36, 0.02], [-0.1, 0.17, 0.05]]), 0.06, c, [0.63, 0.83], { e: 0.02, f: 'satin' }),
    ear(rounded([[-0.155, 0, 0.04], [0.155, 0, 0.04], [0.15, 0.3, 0.04], [-0.15, 0.3, 0.04]]), 0.1, c, [0.665, 1.04], { e: 0.03, f: 'satin' }), ear(soft(0.157, 0.006, 0.005), 0.104, dark, [0.665, 1.2], { e: 0.002, f: 'matte' }),
    band({ rx: 0.71, top: 1.67, y0: 1.24, foot: 1.2, th: 0.07, d: 0.29, n: 2.1 }, c, { f: 'satin', e: 0.03 }), crown({ rx: 0.64, top: 1.6, y0: 1.24, th: 0.09, d: 0.28, n: 2.1, from: 8, to: 172, e: 0.04 }, trim, { f: 'soft' }),
  ];
};
/** Black: tall sharp ears and both cups shine green. */
function kittyV3() {
  const y = 0.48, at = [0.66, 0.24, 0.27], mesh = [0.35, 0.315, 0.28, 0.245];
  return {
    parts: [
      ...kittyBody({ c: '34363c', dark: '0c0d0f', pad: '2b2d32', trim: '26282d' }), ...cat({ w: 0.21, h: 0.46, lean: -24, at: [0.42, 1.55, 0], frame: '34363c', lit: LIME }),
      // The cup's round: light through rings of mesh about a glossy middle.
      cyl([0.365, 0.375, 0.02, 0.006], '1f8f1c', [0.705, y, 0], { r: OUT, m: 1, f: 'glow' }), ...mesh.map((r) => ring([r, 0.0125], '1b1c20', [0.716, y, 0], { r: [0, 90, 0], m: 1, f: 'satin' })), ring([0.385, 0.016], '4b4e56', [0.7, y, 0], { r: [0, 90, 0], m: 1, f: 'gloss' }),
      cyl([0.205, 0.215, 0.034, 0.01], '17181b', [0.716, y, 0], { r: OUT, m: 1, f: 'gloss' }), ring([0.2, 0.012], LIME, [0.732, y, 0], { r: [0, 90, 0], m: 1, f: 'glow' }), cyl([0.075, 0.08, 0.012, 0.004], LIME, [0.737, y, 0], { r: OUT, m: 1, f: 'glow' }),
      cyl([0.055, 0.06, 0.05, 0.012], '1b1c20', at, { r: OUT }),
      ...moves([tube([at, [0.7, 0.16, 0.44], [0.64, 0.12, 0.66], [0.48, 0.14, 0.82]], [0.024, 0.02], '34363c', { f: 'rubber' }), cap([0.045, 0.08], '4b4e56', [0.44, 0.145, 0.85], { r: [0, 40, 90], f: 'satin' })]),
      ...lead(0.6, 0.08, '34363c'),
    ],
    joints: [swing(at, -38)], view: HEAD,
  };
}
/** Pink: shorter, rounder ears with soft white insides; nothing on it lights. */
function kittyV3X() {
  const y = 0.48, at = [0.66, 0.24, 0.27], pink = 'f3a3ba', deep = 'd97d99';
  return {
    parts: [
      ...kittyBody({ c: pink, dark: deep, pad: 'c9ced8', trim: 'c9ced8' }), ...cat({ w: 0.235, h: 0.34, lean: -30, at: [0.45, 1.53, 0], frame: pink, fill: 'fbf4f6' }),
      // A plain dished plate, one groove round it.
      turn([[0, 0], [0.33, 0, 0.01], [0.34, 0.03, 0.015], [0.29, 0.034, 0.01], [0.24, 0.014, 0.01], [0, 0.01]], 'f8bccd', [0.695, y, 0], { r: OUT, m: 1, f: 'satin' }), ring([0.37, 0.008], deep, [0.695, y, 0], { r: [0, 90, 0], m: 1, f: 'matte' }), cyl([0.13, 0.14, 0.02, 0.008], 'fbf4f6', [0.71, y, 0], { r: OUT, m: 1, f: 'gloss' }),
      cyl([0.05, 0.055, 0.05, 0.012], deep, at, { r: OUT }),
      ...moves([tube([at, [0.7, 0.13, 0.42], [0.62, 0.09, 0.62], [0.5, 0.1, 0.74]], [0.02, 0.018], pink, { f: 'rubber' }), blob([0.07, 0.055, 0.055], 'c9ced8', [0.47, 0.105, 0.77], { f: 'soft' })]),
      ...lead(0.6, 0.08, pink),
    ],
    joints: [swing(at, -38)], view: HEAD,
  };
}
/** The light one: big flat-faced cups in a hoop, a slim band, one soft lamp in each cup. */
function krakenV3X() {
  const y = 0.48, at = [0.64, 0.2, 0.22];
  return {
    parts: [
      ...cushion(0.41, 0.45, 2.3, '2f3137', [0.44, y], { d: 0.21, f: 'cloth', rim: 0.17 }), ear(egg(0.42, 0.46, 2.3), 0.1, '3a3d44', [0.58, y], { e: 0.03, f: 'satin' }),
      // The hoop, then a disc with a turned-down edge.
      ear(egg(0.4, 0.44, 2.3), 0.035, '5c606a', [0.64, y], { h: [egg(0.345, 0.385, 2.3)], e: 0.012, f: 'gloss' }), ear(egg(0.33, 0.37, 2.3), 0.05, '26282d', [0.64, y], { e: 0.018, f: 'matte' }), ear(egg(0.12, 0.12), 0.014, LIME, [0.67, y], { e: 0.004, f: 'glow' }), ear(egg(0.085, 0.085), 0.014, '1b1c20', [0.676, y], { e: 0.004, f: 'gloss' }),
      ear(rounded([[-0.11, 0, 0.03], [0.11, 0, 0.03], [0.09, 0.4, 0.04], [-0.09, 0.4, 0.04]]), 0.06, '4b4e56', [0.645, 0.84], { e: 0.02, f: 'satin' }), ...[0, 1, 2, 3].map((i) => ear(soft(0.05, 0.006, 0.005), 0.012, '17181b', [0.679, 1.0 + i * 0.045], { e: 0.002, f: 'matte' })),
      band({ rx: 0.69, top: 1.64, y0: 1.16, foot: 1.08, th: 0.05, d: 0.25, n: 2.3 }, '3a3d44', { f: 'satin', e: 0.02 }), crown({ rx: 0.64, top: 1.59, y0: 1.16, th: 0.075, d: 0.24, n: 2.3, from: 20, to: 160, e: 0.035 }, '26282d', { f: 'cloth' }),
      cyl([0.05, 0.055, 0.06, 0.012], '1b1c20', at, { r: OUT }),
      ...moves([tube([at, [0.68, 0.11, 0.38], [0.6, 0.06, 0.6], [0.44, 0.08, 0.76]], [0.022, 0.02], '3a3d44', { f: 'rubber' }), box([0.12, 0.07, 0.055, 0.026], '5c606a', [0.41, 0.085, 0.785], { r: [0, 38, 0], f: 'satin' })]),
      ...lead(0.58, 0.05, '3a3d44'),
    ],
    joints: [swing(at, -38)], view: HEAD,
  };
}
/** A pilot's headset in pink: tall narrow cups hung from bare wires, a ball of foam on the microphone. */
function blackshark() {
  const y = 0.47, pink = 'f2a0b8', deep = 'd4728f', steel = 'd9dce3', at = [0.63, 0.24, 0.23];
  return {
    parts: [
      ...cushion(0.31, 0.43, 2.2, 'e88fa9', [0.42, y], { d: 0.22, rim: 0.14 }),
      ear(egg(0.3, 0.42, 2.2), 0.15, pink, [0.58, y], { e: 0.055, f: 'satin' }), ear(egg(0.215, 0.33, 2.2), 0.05, 'f8b9ca', [0.665, y], { e: 0.02, f: 'satin' }), ear(egg(0.23, 0.345, 2.2), 0.02, deep, [0.652, y], { e: 0.004, f: 'matte' }),
      // Two wires from the band's end to the cup's front and back.
      ...[1, -1].map((s) => tube([[0.665, 1.2, s * 0.06], [0.68, 1.05, s * 0.075], [0.7, 0.9, s * 0.17], [0.7, 0.72, s * 0.265], [0.665, 0.58, s * 0.292]], [0.016, 0.016], steel, { m: 1, f: 'metal' })), ...[1, -1].map((s) => cyl([0.036, 0.036, 0.07, 0.008], deep, [0.64, 0.57, s * 0.285], { r: OUT, m: 1, f: 'satin' })),
      ear(rounded([[-0.12, 0, 0.03], [0.12, 0, 0.03], [0.13, 0.22, 0.04], [-0.13, 0.22, 0.04]]), 0.085, deep, [0.665, 1.1], { e: 0.02, f: 'satin' }),
      band({ rx: 0.7, top: 1.63, y0: 1.22, foot: 1.2, th: 0.05, d: 0.26, n: 2.2 }, pink, { f: 'satin', e: 0.02 }), crown({ rx: 0.65, top: 1.58, y0: 1.22, th: 0.09, d: 0.25, n: 2.2, from: 8, to: 172, e: 0.042 }, 'e88fa9', { f: 'soft' }),
      cyl([0.075, 0.075, 0.04, 0.01], deep, [0.6, 0.5, -0.31], { r: FACE, f: 'satin' }), cyl([0.045, 0.05, 0.06, 0.012], deep, at, { r: OUT }),
      ...moves([tube([at, [0.68, 0.14, 0.36], [0.62, 0.05, 0.58], [0.46, 0.045, 0.74]], [0.017, 0.016], '7d828c', { f: 'rubber' }), blob([0.105, 0.085, 0.085], '3a3d44', [0.41, 0.085, 0.78], { r: [0, 35, 0], f: 'soft' })]),
      ...lead(0.56, 0.08, pink),
    ],
    joints: [swing(at, -38)], view: HEAD,
  };
}

/* ---------- Sound. ---------- */
/** One ball of the pair, looking up at 40 degrees; a driver in front, a flat radiator behind, light under it. */
const ball = (x, yaw, hues, keys) => {
  const R = 0.65, at = (d) => [R * cos(d / deg), R * sin(d / deg)], y = 0.7;
  const head = pose([
    turn([[0, -0.52], [0.39, -0.52, 0.01], ...range(16, (i) => at(-52 + i * 7)), [0.4, 0.515, 0.012], [0.385, 0.48], [0, 0.44]], '34363c', [0, 0, 0], { r: FACE, f: 'satin' }),
    ring([0.4, 0.014], '7d828c', [0, 0, 0.512], { f: 'metal' }), turn([[0, 0.02], [0.3, 0.05], [0.33, 0.085, 0.015], [0.37, 0.05], [0.385, 0.03], [0, 0.0]], '1b1c20', [0, 0, 0.44], { r: FACE, f: 'rubber' }),
    turn([[0, 0.01], [0.1, 0.01], [0.27, 0.07, 0.01], [0.29, 0.062], [0.29, 0.0], [0, 0]], '4b4e56', [0, 0, 0.462], { r: FACE, f: 'satin' }), blob([0.1, 0.1, 0.05], '6a6e78', [0, 0, 0.475], { f: 'gloss' }),
    // Behind: a rim, a trench, and the flat round that moves with the bass.
    ring([0.38, 0.016], '5c606a', [0, 0, -0.522], { f: 'satin' }), cyl([0.35, 0.35, 0.02, 0.005], '0e0f12', [0, 0, -0.524], { r: FACE, f: 'rubber' }), cyl([0.28, 0.29, 0.03, 0.012], '43464e', [0, 0, -0.538], { r: [-90, 0, 0], f: 'satin' }),
  ], [-40, yaw, 0], [x, y, 0]);
  return [
    ...head, turn([[0, 0], [0.34, 0, 0.01], [0.34, 0.03, 0.01], [0.3, 0.13], [0, 0.13]], '1d1e22', [x, 0, 0], { f: 'satin' }),
    ...hues.map((c, i) => { const [a, b] = [i, i + 1].map((k) => (k / hues.length) * 2 * PI); return tube(range(6, (k) => { const q = mix(a, b, k / 5); return [x + 0.338 * cos(q), 0.05, 0.338 * sin(q)]; }), [0.026, 0.026], c, { f: 'glow' }); }),
    ...(keys ? [-1, 0, 1].map((k) => cyl([0.035, 0.038, 0.03, 0.01], '6a6e78', [x + k * 0.1, y + 0.652 - abs(k) * 0.008, -0.03], { r: [0, 0, -k * 9], f: 'gloss' })) : []),
  ];
};
const mako = () => ({ parts: [...ball(-0.84, 12, ['f0503c', 'f7a02c', 'd8e02e', '44e02e', '2fd0c0'], 0), ...ball(0.84, -12, ['2fd0c0', '2f9cf0', '5a5cf0', 'b04ce6', 'f04a9a'], 1), tube([[-0.84, 0.1, -0.3], [-0.7, 0.03, -0.56], [0, 0.026, -0.66], [0.7, 0.03, -0.56], [0.84, 0.1, -0.3]], [0.024, 0.024], '34363c', { f: 'rubber' })], view: [-0.3, 0.3] });

/** White: a pill of a microphone, its upper part net, on a short stem and a wide round foot. */
function seirenX() {
  const w = 'f1f3f6', r = 0.25, y0 = 0.52, mid = y0 + 0.42, top = y0 + 0.98, headAt = (h) => (h < 0.36 ? r : r * Math.sqrt(max(0, 1 - ((h - 0.36) / 0.235) ** 2)));
  return {
    parts: [
      turn([[0, 0], [0.14, 0.005, 0.05], [0.235, 0.09, 0.08], [r, 0.2, 0.02], [r, 0.42, 0.008], [0, 0.42]], w, [0, y0, 0], { f: 'satin' }), turn([[0, 0], ...range(15, (i) => { const h = (i / 14) * 0.56; return [max(0.02, headAt(h) - 0.012), h]; }), [0, 0.565]], '8f95a0', [0, mid, 0], { f: 'satin' }),
      // The net, both ways round, over the rounded top.
      ...[1, -1].flatMap((s) => range(18, (i) => tube(range(9, (k) => { const h = (k / 8) * 0.535, a = (i * PI) / 9 + s * k * 0.13; return [headAt(h) * cos(a), mid + h, headAt(h) * sin(a)].map(r4); }), [0.0075, 0.005], w, { f: 'satin' }))),
      ring([r, 0.01], 'c3c8d1', [0, mid, 0], { r: FACE, f: 'metal' }), blob([0.08, 0.022, 0.08], w, [0, top - 0.02 + 0.022, 0], { f: 'satin' }),
      // In front: the mute key with its lamp, the volume's knob below.
      cyl([0.034, 0.036, 0.03, 0.008], 'd3d7de', [0, y0 + 0.32, r], { r: FACE, f: 'gloss' }), blob([0.012, 0.012, 0.008], LIME, [0, y0 + 0.32, r + 0.016], { f: 'glow' }), cyl([0.052, 0.056, 0.06, 0.012], 'c3c8d1', [0, y0 + 0.2, r + 0.005], { r: FACE, f: 'satin' }), box([0.008, 0.035, 0.01, 0.002], '5c606a', [0, y0 + 0.215, r + 0.035]),
      cyl([0.022, 0.022, 0.02, 0.004], '34363c', [0, y0 + 0.13, -r + 0.004], { r: FACE }), box([0.09, 0.05, 0.03, 0.01], '34363c', [0, y0 + 0.24, -r]), tube([[0, y0 + 0.24, -r], [0, y0 + 0.2, -0.42], [0.1, 0.12, -0.56], [0.36, 0.026, -0.55], [0.62, 0.026, -0.34]], [0.03, 0.024], 'e2e5ea', { f: 'rubber' }),
      cyl([0.06, 0.06, 0.1, 0.012], 'd3d7de', [0, y0 - 0.02, 0], { f: 'satin' }), cyl([0.042, 0.042, 0.42, 0.006], w, [0, 0.28, 0], { f: 'satin' }), cyl([0.062, 0.07, 0.07, 0.012], 'd3d7de', [0, 0.1, 0], { f: 'satin' }),
      turn([[0, 0], [0.45, 0, 0.01], [0.45, 0.04, 0.018], [0.12, 0.075, 0.02], [0, 0.075]], w, [0, 0, 0], { f: 'satin' }), ring([0.445, 0.008], 'b4b9c3', [0, 0.01, 0], { r: FACE }),
    ],
    view: [-0.5, 0.18],
  };
}
/** The big knob: a plastic foot, a knurled wheel, a top of turned metal. */
const pod = () => ({
  parts: [
    turn([[0, 0], [0.37, 0, 0.012], [0.4, 0.05, 0.015], [0.4, 0.17, 0.02], [0.36, 0.185], [0, 0.185]], '34363c', [0, 0, 0], { f: 'satin' }), cyl([0.35, 0.35, 0.02, 0.005], '141518', [0, 0.008, 0], { f: 'rubber' }), cyl([0.365, 0.365, 0.03, 0.004], '08080a', [0, 0.195, 0]),
    ...moves([
      upright(cut(range(144, (i) => { const a = (i * PI) / 72, q = i % 2 ? 0.392 : 0.408; return [q * cos(a), q * sin(a)]; }), 0.23, '43464e', [0, 0.325, 0], { e: 0.012, f: 'metal' })),
      turn([[0, 0], [0.395, 0, 0.004], [0.395, 0.02, 0.01], [0.372, 0.034, 0.006], [0.36, 0.026], [0, 0.026]], '8d929c', [0, 0.43, 0], { f: 'metal' }), ...range(8, (i) => ring([0.05 + i * 0.041, 0.0035], i % 2 ? 'a9aeb8' : '6a6e78', [0, 0.457, 0], { r: FACE, f: 'metal' })), cyl([0.018, 0.018, 0.008, 0.003], LIME, [0, 0.458, 0.3], { f: 'glow' }),
    ]),
    box([0.1, 0.045, 0.02, 0.02], '0a0b0d', [0, 0.1, -0.396]), box([0.066, 0.012, 0.024, 0.004], '9ba0a8', [0, 0.1, -0.397]),
  ],
  joints: [{ label: 'Turn the volume', at: [0, 0.3, 0], axis: [0, 1, 0], by: -120 }], view: [-0.4, 0.5],
});

/* ---------- Stands and docks. ---------- */
/** A thin round plate, a slim post with one line of light up its front, a broad saddle across the top. */
function baseV3() {
  const H = 2.55, hues = ['2fd0c0', '2f9cf0', '5a5cf0', '8a52ea', 'b04ce6', 'd446cf', 'f04a9a', 'f0503c', 'f7822b', 'f7c12c', 'b9e02e', '44e02e'];
  const post = pose([
    box([0.17, H, 0.12, 0.03], '3a3d44', [0, H / 2, 0], { f: 'satin' }), box([0.05, H - 0.24, 0.01, 0.004], '08080a', [0, H / 2 + 0.02, 0.06], { f: 'gloss' }), ...hues.map((c, i) => box([0.034, (H - 0.32) / 12 + 0.001, 0.014, 0.003], c, [0, 0.2 + ((H - 0.32) / 12) * (i + 0.5), 0.063], { f: 'glow' })),
    ...[0.36, 0.56].flatMap((y) => [box([0.075, 0.15, 0.014, 0.006], '8d929c', [0, y, -0.06], { f: 'metal' }), box([0.055, 0.125, 0.018, 0.004], '08080a', [0, y, -0.061]), box([0.02, 0.11, 0.022, 0.003], LIME, [-0.008, y, -0.061])]),
    tube([[0, 0.14, -0.05], [0, 0.13, -0.24], [0.08, 0.05, -0.45], [0.36, 0.03 - 0.0, -0.8]], [0.034, 0.03], '34363c', { f: 'rubber' }),
    // The neck opens out into the saddle, which dips at both ends.
    cut(rounded([[-0.085, -0.22], [0.085, -0.22], [0.1, -0.08, 0.05], [0.2, 0.02], [-0.2, 0.02], [-0.1, -0.08, 0.05]]), 0.13, '3a3d44', [0, H + 0.12, 0], { e: 0.02, f: 'satin' }),
    cut([...range(17, (i) => { const x = -0.6 + i * 0.075; return [x, 0.12 - 0.62 * x * x]; }).reverse(), ...range(17, (i) => { const x = -0.6 + i * 0.075; return [x * 0.985, 0.02 - 0.52 * x * x - (abs(x) > 0.55 ? 0.0 : 0)]; })], 0.4, '484b53', [0, H + 0.12, 0.0], { e: 0.035, f: 'rubber' }),
  ], [-3, 0, 0], [0, 0.03, 0.02]);
  return { parts: [turn([[0, 0], [0.75, 0, 0.008], [0.75, 0.045, 0.014], [0, 0.05]], '3a3d44', [0, 0, 0], { f: 'satin' }), ring([0.744, 0.007], '7d828c', [0, 0.042, 0], { r: FACE, f: 'metal' }), ...post], view: [-0.45, 0.2] };
}
/** The older one: light round a thick foot with the sockets in it, a flat ribbon of metal bent forward to a hook. */
function baseV2() {
  const hues = ['f0503c', 'f7a02c', 'd8e02e', '44e02e', '2fd0c0', '2f9cf0', '8a52ea', 'd446cf'], R = 0.62;
  // The ribbon from the side: up, leaning back, then over the front and down a little.
  const way = [[-0.2, 0.14], [-0.22, 0.8], [-0.24, 1.6], [-0.26, 2.3], [-0.24, 2.52], [-0.14, 2.66], [0.02, 2.71], [0.2, 2.7], [0.34, 2.74], [0.4, 2.82]], w = 0.055;
  const curveOf = way.flatMap((p, i) => (i === way.length - 1 ? [p] : range(4, (j) => { const v = (n) => way[max(0, min(way.length - 1, n))], f = j / 4; return [0, 1].map((q) => { const [a, b, c, d] = [v(i - 1)[q], v(i)[q], v(i + 1)[q], v(i + 2)[q]]; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }); })));
  const edge = (k) => curveOf.map(([z, y], i) => { const [a, b] = [curveOf[max(0, i - 1)], curveOf[min(curveOf.length - 1, i + 1)]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [z - ((b[1] - a[1]) / l) * k, y + ((b[0] - a[0]) / l) * k]; });
  const wide = (from, a, b, W, c, f) => side([...edge(a).slice(from), ...edge(b).slice(from).reverse()], W, c, [0, 0, 0], { e: 0.012, f });
  const on = (a, y, parts) => pose(parts, [0, a, 0], [R * sin(a / deg), y, R * cos(a / deg)]);
  return {
    parts: [
      turn([[0, 0], [R - 0.05, 0, 0.01], [R - 0.03, 0.04], [0, 0.04]], '141518', [0, 0, 0], { f: 'rubber' }), ...hues.map((c, i) => { const [a, b] = [i, i + 1].map((k) => (k / 8) * 2 * PI + PI / 8); return tube(range(7, (k) => { const q = mix(a, b, k / 6); return [(R - 0.012) * cos(q), 0.045, (R - 0.012) * sin(q)]; }), [0.026, 0.026], c, { f: 'glow' }); }),
      turn([[0, 0.05], [R, 0.05, 0.01], [R, 0.185, 0.03], [0, 0.2]], '43464e', [0, 0, 0], { f: 'satin' }), ring([R - 0.035, 0.006], '8d929c', [0, 0.187, 0], { r: FACE, f: 'metal' }),
      ...on(-38, 0.12, [box([0.17, 0.075, 0.02, 0.006], '08080a', [0, 0, 0]), box([0.13, 0.024, 0.026, 0.003], LIME, [0, 0.01, 0])]), ...on(38, 0.12, [box([0.17, 0.075, 0.02, 0.006], '08080a', [0, 0, 0]), box([0.13, 0.024, 0.026, 0.003], LIME, [0, 0.01, 0])]), ...on(0, 0.12, [ring([0.032, 0.008], '8d929c', [0, 0, 0.004], { f: 'metal' }), cyl([0.026, 0.026, 0.014, 0.003], '08080a', [0, 0, 0.002], { r: FACE })]),
      wide(0, -w / 2, w / 2, 0.3, '565a63', 'satin'), wide(20, w / 2 - 0.004, w / 2 + 0.028, 0.34, '34363c', 'rubber'),
      tube([[0, 0.12, -R + 0.02], [0, 0.1, -R - 0.16], [0.14, 0.03, -R - 0.32], [0.55, 0.028, -R - 0.2]], [0.034, 0.03], '34363c', { f: 'rubber' }),
    ],
    view: [-0.6, 0.22],
  };
}
/** A low block with a ribbed trench for the handheld, a back that folds up, light along its front foot. */
function handheldDock() {
  const W = 1.42, c = '3a3d44', hues = ['f0503c', 'f7a02c', 'd8e02e', '44e02e', '2fd0c0', '2f9cf0', '8a52ea', 'd446cf'];
  const back = pose([box([0.96, 0.98, 0.05, 0.022], '484b53', [0, 0.49, 0], { f: 'satin' }), box([0.86, 0.5, 0.012, 0.005], '34363c', [0, 0.62, 0.024], { f: 'rubber' }), box([0.9, 0.012, 0.054, 0.004], '7d828c', [0, 0.965, 0], { f: 'metal' })], [-17, 0, 0], [0, 0.14, -0.1]);
  return {
    parts: [
      side(rounded([[-0.5, 0.02, 0.03], [0.46, 0.02, 0.02], [0.46, 0.36, 0.025], [0.375, 0.36, 0.02], [0.335, 0.13, 0.02], [-0.06, 0.13, 0.01], [-0.06, 0.3, 0.01], [-0.17, 0.3, 0.01], [-0.17, 0.31, 0.005], [-0.5, 0.31, 0.03]]), W, c, [0, 0, 0], { e: 0.016, f: 'satin' }), box([W - 0.1, 0.03, 0.86, 0.01], '141518', [0, 0.013, -0.02], { f: 'rubber' }),
      ...range(9, (i) => box([W - 0.12, 0.022, 0.018, 0.005], '1b1c20', [0, 0.138, -0.03 + i * 0.041], { f: 'rubber' })), box([W - 0.06, 0.006, 0.03, 0.002], '6a6e78', [0, 0.361, 0.418], { f: 'metal' }),
      ...hues.map((k, i) => box([(W - 0.08) / 8 + 0.001, 0.028, 0.024, 0.004], k, [-(W - 0.08) / 2 + ((W - 0.08) / 8) * (i + 0.5), 0.04, 0.46], { f: 'glow' })),
      ...moves(back), cyl([0.028, 0.028, 1.0, 0.006], '6a6e78', [0, 0.15, -0.1], { r: [0, 0, 90], f: 'metal' }),
      ...lan(-0.52, 0.16, -0.5), ...hdmi(-0.3, 0.16, -0.5), ...[-0.08, 0.1, 0.28].flatMap((x) => usbA(x, 0.16, -0.5, LIME)), ...usbC(0.45, 0.16, -0.5),
      // Its own short lead for the handheld.
      tube([[0.58, 0.2, -0.48], [0.62, 0.2, -0.66], [0.72, 0.34, -0.76], [0.8, 0.62, -0.64], [0.76, 0.86, -0.46]], [0.026, 0.024], '43464e', { f: 'rubber' }), ...pose([box([0.12, 0.18, 0.06, 0.024], '5c606a', [0, 0.06, 0], { f: 'satin' }), box([0.07, 0.07, 0.024, 0.01], 'c9ccd4', [0, 0.18, 0], { f: 'metal' })], [20, 0, 12], [0.755, 0.87, -0.45]),
    ],
    joints: [{ label: 'Fold the back down', at: [0, 0.14, -0.1], axis: [1, 0, 0], by: 76 }], view: [-0.55, 0.38],
  };
}
/** A round drum cut on a slant: a charging puck lies in its face, a second one beside it, light all round the foot. */
function mouseDockV2() {
  const R = 0.42, hues = ['f0503c', 'f7a02c', 'd8e02e', '44e02e', '2fd0c0', '2f9cf0', '8a52ea', 'd446cf'], lo = 0.17, hi = 0.52, slant = atan((hi - lo) / (2 * R)) * deg;
  const face = (g) => [0, (hi + lo) / 2 + g, 0], disk = range(21, (i) => -R * cos((PI * i) / 20));
  const puck = [cyl([0.2, 0.205, 0.05, 0.014], '5c606a', [0, 0.025, 0], { f: 'satin' }), cyl([0.165, 0.165, 0.01, 0.003], '1b1c20', [0, 0.052, 0], { f: 'gloss' }), ...[-0.045, 0.045].map((x) => cyl([0.02, 0.02, 0.012, 0.004], 'e0b85a', [x, 0.057, 0], { f: 'metal' })), ring([0.178, 0.005], '8d929c', [0, 0.05, 0], { r: FACE, f: 'metal' })];
  return {
    parts: [
      cyl([R - 0.02, R - 0.02, 0.05, 0.01], '141518', [0, 0.025, 0], { f: 'rubber' }), ...hues.map((c, i) => { const [a, b] = [i, i + 1].map((k) => (k / 8) * 2 * PI); return tube(range(7, (k) => { const q = mix(a, b, k / 6); return [(R - 0.006) * cos(q), 0.06, (R - 0.006) * sin(q)]; }), [0.03, 0.03], c, { f: 'glow' }); }),
      hull(disk.map((z) => [z, max(0.02, Math.sqrt(max(0, R * R - z * z))), 0.08, mix(lo, hi, (R - z) / (2 * R)), 14]), '3a3d44', { f: 'satin' }),
      ...pose([ring([0.265, 0.012], '7d828c', [0, 0.004, 0], { r: FACE, f: 'metal' }), cyl([0.26, 0.26, 0.012, 0.003], '141518', [0, 0.004, 0], { f: 'rubber' }), ...puck.map((q) => ({ ...q, at: [q.at[0], q.at[1] + 0.006, q.at[2]] }))], [slant, 0, 0], face(0)),
      ...pose(puck, [0, 25, 0], [0.72, 0, 0.22]), box([0.12, 0.06, 0.03, 0.02], '08080a', [0, 0.16, -R + 0.006]), tube([[0, 0.16, -R], [0, 0.13, -R - 0.18], [-0.14, 0.03, -R - 0.32], [-0.52, 0.028, -R - 0.2]], [0.032, 0.028], '34363c', { f: 'rubber' }),
    ],
    view: [-0.5, 0.45],
  };
}
/** The small older one: a narrow wedge, two gold pins on its steep face, one band of light at its foot. */
function mouseDock() {
  const hues = ['44e02e', '2fd0c0', '2f9cf0', '8a52ea', 'd446cf', 'f0503c', 'f7a02c', 'd8e02e'], w = 0.23, d = 0.35, line = (g) => rounded([[-w - g, -d - g, 0.14], [w + g, -d - g, 0.14], [w + g, d + g, 0.14], [-w - g, d + g, 0.14]]);
  const slope = pose([
    box([0.34, 0.02, 0.36, 0.009], '1b1c20', [0, 0, 0], { f: 'rubber' }), ...[-0.055, 0.055].map((x) => cyl([0.024, 0.024, 0.016, 0.005], 'e0b85a', [x, 0.014, -0.02], { f: 'metal' })), box([0.2, 0.012, 0.085, 0.02], '0a0b0d', [0, 0.008, -0.02], { f: 'gloss' }),
  ], [43, 0, 0], [0, 0.312, 0.073]);
  return {
    parts: [
      upright(cut(line(0.02), 0.04, '141518', [0, 0.02, 0], { e: 0.01, f: 'rubber' })), ...ringOf(line(0.02), 0.058, 0.017, hues), upright(cut(line(0.014), 0.05, '484b53', [0, 0.095, 0], { e: 0.014, f: 'satin' })),
      side(rounded([[-0.31, 0.1], [0.27, 0.1], [0.25, 0.13, 0.02], [-0.12, 0.475, 0.05], [-0.26, 0.44, 0.06]]), 0.4, '3a3d44', [0, 0, 0], { e: 0.035, f: 'satin' }), ...slope,
      box([0.12, 0.055, 0.03, 0.01], '08080a', [0, 0.1, -d - 0.004]), tube([[0, 0.1, -d], [0, 0.08, -d - 0.14], [0.1, 0.026, -d - 0.24], [0.4, 0.024, -d - 0.12]], [0.026, 0.022], '34363c', { f: 'rubber' }),
    ],
    view: [-0.55, 0.35],
  };
}
/** Grained cover standing as a tent: the keyboard's bed in front, the back panel, and the flap that props it. */
function folio() {
  const W = 3.12, c = '3a3d44', slab2 = (a, b, t, w, k, o) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l * t / 2, (b[0] - a[0]) / l * t / 2]; return side([[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], w, k, [0, 0, 0], { e: t * 0.35, ...o }); };
  const foot = [0.02, 0.045], tip = [-0.52, 1.12], at = (u, g = 0) => { const l = Math.hypot(tip[0] - foot[0], tip[1] - foot[1]); return [mix(foot[0], tip[0], u) + ((tip[1] - foot[1]) / l) * g, mix(foot[1], tip[1], u) - ((tip[0] - foot[0]) / l) * g]; };
  return {
    parts: [
      slab2([0.0, 0.03], [1.28, 0.03], 0.05, W, c, { f: 'soft' }), slab2([0.08, 0.062], [1.22, 0.062], 0.02, W - 0.12, '565a64', { f: 'cloth' }), slab2(foot, tip, 0.05, W, c, { f: 'soft' }), slab2(at(0.09, 0.034), at(0.95, 0.034), 0.02, W - 0.12, '565a64', { f: 'cloth' }),
      // A ledge at the fold keeps the tablet from sliding, a raised lip runs along the bed's front.
      slab2([0.1, 0.09], [0.19, 0.09], 0.07, W - 0.3, '26282d', { f: 'rubber' }), slab2([1.18, 0.08], [1.24, 0.08], 0.04, W - 0.12, '26282d', { f: 'rubber' }),
      slab2(at(0.8, -0.045), [-1.02, 0.035], 0.045, W, c, { f: 'soft' }), slab2(at(0.995, -0.036), at(0.8, -0.036), 0.03, W, '484b53', { f: 'soft' }), tube([[-1.25, 0.813, -0.523], [1.25, 0.813, -0.523]], [0.011, 0.011], '8d929c', { f: 'metal' }),
      tube([[-W / 2 + 0.05, 0.06, 1.262], [W / 2 - 0.05, 0.06, 1.262]], [0.007, 0.007], '8d929c', { f: 'satin' }), ...[-1, 1].map((s) => tube([[s * (W / 2 - 0.035), 0.059, 0.1], [s * (W / 2 - 0.035), 0.059, 1.24]], [0.007, 0.007], '8d929c', { f: 'satin' })),
      ...[-1.1, 1.1].map((x) => box([0.28, 0.01, 0.05, 0.004], '8d929c', [x, 0.075, 1.12], { f: 'metal' })),
    ],
    view: [-0.6, 0.4],
  };
}

/* ---------- Controllers. ---------- */
/** Folds to a palm's size: two square pods with one round side, on arms that turn about a disc behind. */
function prio() {
  const c = '34363c', half = [0.78, 1.36], H = 0.98, y = H / 2, z = 0.12, pod2 = (s, g = 0) => { const [i, o] = [s * (half[0] + g), s * (half[1] - g)], p = [[i, g, 0.03], [o, g, 0.3], [o, H - g, 0.3], [i, H - g, 0.03]]; return rounded(s > 0 ? p : p.reverse()); };
  const [lx, rx, up, low] = [-1.08, 1.08, 0.7, 0.3];
  return {
    parts: [
      ...[1, -1].flatMap((s) => [cut(pod2(s), 0.2, c, [0, 0, 0.02], { e: 0.035, f: 'satin' }), cut(pod2(s, 0.002), 0.05, '4b4e56', [0, 0, z + 0.012], { h: [pod2(s, 0.055).reverse()], e: 0.012, f: 'satin' }), cut(pod2(s, 0.05), 0.012, '1f2024', [0, 0, z + 0.002], { e: 0.003, f: 'matte' })]),
      ...stick(lx, low, z, { r: 0.115, c: '565a63', collar: '6a6e78', tall: 0.06, j: 0 }), ...stick(rx, low, z, { r: 0.115, c: '565a63', collar: '6a6e78', tall: 0.06, j: 1 }), ...cross(lx, up, z + 0.028, 0.3, 0.1, 0.05, '5c606a'), ...four(rx, up, z + 0.025, 0.056, 0.115, '6a6e78', 0.05),
      ...[[-0.86, 0.17], [-0.86, 0.42], [0.86, 0.17], [0.86, 0.88]].map(([x, v]) => disc(x, v, z + 0.014, 0.026, 0.022, '8d929c')), ...[-1, 1].map((s) => box([0.09, 0.03, 0.02, 0.008], '0a0b0d', [s * 1.29, 0.5, z + 0.036])),
      // Clamps for the phone, and the plug in the right one.
      box([0.05, 0.8, 0.1, 0.02], '17181b', [0.765, y, 0.06], { m: 1, f: 'rubber' }), box([0.08, 0.1, 0.035, 0.014], 'c9ccd4', [0.72, y, 0.06], { f: 'metal' }),
      ...[1, -1].flatMap((s) => [box([0.34, 0.075, 0.13, 0.03], '5c606a', [s * 1.08, H + 0.004, 0.02], { r: [0, 0, -s * 4], f: 'gloss' }), box([0.3, 0.17, 0.1, 0.035], '484b53', [s * 1.08, H - 0.075, -0.115], { f: 'gloss' })]),
      // Behind the phone: two arms, one over the other, the rubber strap, the spun disc they turn on.
      cut(rounded([[-0.86, 0.12, 0.04], [0.2, 0.2, 0.18], [0.2, 0.78, 0.18], [-0.86, 0.86, 0.04]]), 0.06, '43464e', [0, 0, -0.06], { e: 0.015, f: 'satin' }), cut(rounded([[-0.2, 0.2, 0.18], [0.86, 0.12, 0.04], [0.86, 0.86, 0.04], [-0.2, 0.78, 0.18]]), 0.06, '34363c', [0, 0, -0.125], { e: 0.015, f: 'satin' }),
      box([0.76, 0.3, 0.03, 0.012], '1b1c20', [0.42, y, -0.165], { f: 'rubber' }), box([0.72, 0.3, 0.02, 0.008], '1b1c20', [-0.42, y, -0.025], { f: 'rubber' }),
      turn([[0, 0], [0.17, 0, 0.005], [0.17, 0.04, 0.012], [0.15, 0.048], [0, 0.044]], '8d929c', [0, y, -0.165], { r: [-90, 0, 0], f: 'metal' }), ...[0.12, 0.085, 0.05].map((r) => ring([r, 0.004], '565a63', [0, y, -0.213], { f: 'metal' })), cyl([0.15, 0.15, 0.02, 0.006], '6a6e78', [0, y, -0.02], { r: FACE, f: 'metal' }),
    ],
    joints: [lean(lx, low, z), lean(rx, low, z)], view: [-0.4, 0.25],
  };
}
/** Two deep grips that swell towards the hand, held together by one stretching back. */
function kishi() {
  const H = 1.02, y = H / 2, z = 0.17, c = '34363c', grip = (s, g = 0) => { const p = [[0.8 + g, 0.02 + g, 0.05], [1.2, 0.0 + g, 0.12], [1.42 - g, 0.18 + g * 0.5, 0.12], [1.37 - g, 0.6, 0.18], [1.36 - g, H - g, 0.2], [0.8 + g, H - g, 0.05]].map(([x, v, r]) => [x * s, v, r]); return rounded(s > 0 ? p : p.reverse()); };
  const [lx, rx, hi, lo] = [-1.06, 1.06, 0.76, 0.37];
  return {
    parts: [
      ...[1, -1].flatMap((s) => [cut(grip(s), 0.34, c, [0, 0, 0], { e: 0.09, f: 'satin' }), cut(grip(s, 0.06), 0.012, '26282d', [0, 0, z + 0.002], { e: 0.003, f: 'gloss' }), blob([0.17, 0.36, 0.15, 2.6], '2b2d32', [s * 1.18, 0.44, -0.14], { f: 'rubber' })]),
      ...stick(lx, hi, z, { r: 0.12, c: '565a63', collar: '5c606a', tall: 0.08, j: 0 }), ...stick(rx, lo, z, { r: 0.12, c: '565a63', collar: '5c606a', tall: 0.08, j: 1 }), disc(lx, lo, z + 0.012, 0.165, 0.012, '17181b', { f: 'satin' }), ...cross(lx, lo, z + 0.038, 0.28, 0.092, 0.05, '5c606a'), ...four(rx, hi, z + 0.03, 0.06, 0.125, '6a6e78', 0.06),
      ...[[-0.88, 0.56], [0.88, 0.56], [0.88, 0.16], [-0.88, 0.16]].map(([x, v]) => disc(x, v, z + 0.012, 0.03, 0.026, '7d828c')), blob([0.011, 0.011, 0.006], LIME, [0.99, 0.12, z + 0.01], { f: 'glow' }),
      ...[1, -1].flatMap((s) => [box([0.44, 0.075, 0.13, 0.035], '5c606a', [s * 1.06, H + 0.012, 0.03], { f: 'gloss' }), box([0.38, 0.2, 0.17, 0.06], '4b4e56', [s * 1.06, H - 0.06, -0.17], { r: [14, 0, 0], f: 'gloss' })]),
      // Slots that take the phone's ends, the plug in the right one, its passed-on socket below.
      box([0.06, H - 0.08, 0.05, 0.015], '4b4e56', [0.785, y, 0.135], { m: 1, f: 'rubber' }), box([0.05, H - 0.1, 0.2, 0.012], '101114', [0.795, y, 0.0], { m: 1, f: 'rubber' }), box([0.09, 0.09, 0.034, 0.013], 'c9ccd4', [0.735, y, 0.03], { f: 'metal' }), ...pose(usbC(0, 0, 0), [90, 0, 0], [1.05, 0.0, 0.02]),
      // The back: a plate at each side, ribbed bands between them that stretch.
      box([0.34, 0.66, 0.07, 0.03], '43464e', [0.64, y, -0.12], { m: 1, f: 'satin' }), box([0.62, 0.56, 0.085, 0.035], '34363c', [0, y, -0.12], { f: 'satin' }), ...range(3, (i) => box([0.3, 0.12, 0.04, 0.014], '1f2024', [0.4, y - 0.18 + i * 0.18, -0.115], { m: 1, f: 'rubber' })), ...range(5, (i) => box([0.44, 0.02, 0.014, 0.005], '6a6e78', [0, y - 0.16 + i * 0.08, -0.166], { f: 'satin' })), box([0.5, 0.44, 0.02, 0.008], '26282d', [0, y, -0.074], { f: 'rubber' }),
    ],
    joints: [lean(lx, hi, z), lean(rx, lo, z)], view: [-0.4, 0.25],
  };
}
/** Broad shoulders and short full grips; a faceted dish for a pad, six keys on its back, a braided cable. */
function wolverine() {
  const F = 0.18, z = F, c = '34363c', half = [[0, 1.2], [0.24, 1.22], [0.5, 1.24], [0.72, 1.17], [0.86, 0.96], [0.95, 0.62], [1.0, 0.26], [0.95, 0.03], [0.8, -0.0], [0.66, 0.16], [0.52, 0.34], [0.3, 0.42], [0, 0.42]];
  const [lx, ly, rx, ry, dx, dy, bx, by] = [-0.55, 0.92, 0.29, 0.63, -0.29, 0.63, 0.57, 0.92];
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.1, f: 'satin' }), palm(0.8, 0.4, -0.08, 0.46, 0.2, 8, '26282d', { f: 'rubber' }),
      ...stick(lx, ly, z, { r: 0.12, c: '5c606a', collar: 'a9aeb8', well: '17181b', tall: 0.1, j: 0 }), ...stick(rx, ry, z, { r: 0.12, c: '5c606a', collar: 'a9aeb8', well: '17181b', tall: 0.1, j: 1 }),
      // The pad: a dish in eight facets with the cross raised on it.
      cyl([0.19, 0.2, 0.02, 0.006], '0c0d0f', [dx, dy, z + 0.004], { r: FACE }), turn([[0, 0], [0.165, 0, 0.004], [0.172, 0.05, 0.01], [0.07, 0.028], [0, 0.024]], '5c606a', [dx, dy, z + 0.01], { r: FACE, f: 'gloss' }), ...cross(dx, dy, z + 0.042, 0.3, 0.074, 0.04, '7d828c'), disc(dx, dy, z + 0.063, 0.024, 0.006, '34363c'),
      ...four(bx, by, z + 0.03, 0.064, 0.137, '141518', 0.07), ...four(bx, by, z + 0.068, 0.026, 0.137, 'c9ced8', 0.008, { f: 'satin' }),
      disc(0, 1.05, z + 0.006, 0.078, 0.028, '141518'), disc(0, 1.05, z + 0.022, 0.056, 0.008, 'eef4fa', { f: 'glow' }), ...[-0.18, 0.18].map((x) => disc(x, 0.92, z + 0.006, 0.036, 0.028, '7d828c')), ...[0.74, 0.64].map((v) => box([0.085, 0.045, 0.026, 0.018], '7d828c', [0, v, z + 0.008], { f: 'gloss' })),
      tube([[0.26, 1.245, -0.02], [0.46, 1.262, -0.03], [0.66, 1.21, -0.05], [0.8, 1.06, -0.06]], [0.056, 0.04], '565a63', { m: 1, f: 'gloss' }), box([0.29, 0.27, 0.21, 0.08], '4b4e56', [0.55, 1.1, -0.22], { r: [18, 0, -12], m: 1, f: 'gloss' }), box([0.4, 0.05, 0.12, 0.02], '26282d', [0, 1.205, -0.02], { f: 'gloss' }),
      // Behind: four long keys and the travel switches under the triggers.
      box([0.62, 0.42, 0.03, 0.012], '26282d', [0, 0.78, -F - 0.004], { f: 'satin' }), ...[[0.2, 0.86, -10], [0.24, 0.66, -10]].map(([x, v, a]) => box([0.2, 0.13, 0.055, 0.025], '6a6e78', [x + 0.2, v, -F - 0.02], { r: [0, 0, a], m: 1, f: 'gloss' })), box([0.07, 0.028, 0.03, 0.01], LIME, [0.56, 0.99, -F - 0.012], { m: 1, f: 'satin' }),
      box([0.14, 0.12, 0.085, 0.025], '4b4e56', [0, 1.27, -0.02]), tube([[0, 1.32, -0.02], [0, 1.46, -0.05], [-0.16, 1.56, -0.14], [-0.5, 1.52, -0.26], [-0.86, 1.34, -0.32], [-1.06, 1.12, -0.32]], [0.03, 0.026], '43464e', { f: 'cloth' }), box([0.09, 0.17, 0.06, 0.018], '5c606a', [-1.1, 1.05, -0.32], { r: [0, 0, -26] }), box([0.065, 0.1, 0.03, 0.006], 'c9ccd4', [-1.16, 0.93, -0.32], { r: [0, 0, -26], f: 'metal' }),
    ],
    joints: [lean(lx, ly, z), lean(rx, ry, z)], view: [-0.35, 0.2],
  };
}
/** All white, keys too: sloping shoulders, long smooth grips, a battery door on its back. */
function powera() {
  const F = 0.17, z = F, c = 'eceef1', key = 'fafbfc', line = 'b9bec7', half = [[0, 1.27], [0.3, 1.29], [0.56, 1.25], [0.75, 1.12], [0.86, 0.86], [0.95, 0.5], [1.0, 0.18], [0.94, -0.01], [0.8, -0.0], [0.67, 0.2], [0.54, 0.42], [0.36, 0.5], [0, 0.5]];
  const [lx, ly, rx, ry, dx, dy, bx, by] = [-0.55, 0.98, 0.28, 0.7, -0.28, 0.7, 0.56, 0.98], st = { r: 0.112, c: key, collar: 'c9cdd5', well: '8d929c', post: 'dfe2e7', tall: 0.11, f: 'satin' };
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.075, f: 'satin' }), palm(0.795, 0.45, -0.08, 0.37, 0.18, 8, 'dfe2e7', { f: 'matte' }),
      ...stick(lx, ly, z, { ...st, j: 0 }), ...stick(rx, ry, z, { ...st, j: 1 }), ...cross(dx, dy, z + 0.004, 0.36, 0.135, 0.012, line, { f: 'matte' }), ...cross(dx, dy, z + 0.035, 0.33, 0.108, 0.07, key, { f: 'satin' }), ...four(bx, by, z + 0.004, 0.073, 0.142, line, 0.012, { f: 'matte' }), ...four(bx, by, z + 0.03, 0.064, 0.142, key, 0.07, { f: 'satin' }),
      // Plus and minus, home, capture, and the round square of the chat key.
      box([0.075, 0.026, 0.024, 0.008], '9aa0ab', [-0.26, 1.06, z + 0.006]), ...cross(0.26, 1.06, z + 0.006, 0.075, 0.026, 0.024, '9aa0ab'), box([0.07, 0.07, 0.026, 0.016], 'd3d7de', [-0.15, 0.94, z + 0.006], { f: 'satin' }), disc(0.15, 0.94, z + 0.006, 0.042, 0.026, 'd3d7de'), ring([0.047, 0.005], '9aa0ab', [0.15, 0.94, z + 0.006]), box([0.075, 0.075, 0.03, 0.024], 'd3d7de', [0.0, 0.62, z + 0.006], { f: 'gloss' }), ring([0.02, 0.005], '6a6e78', [0, 0.62, z + 0.022]),
      ...range(4, (i) => box([0.026, 0.02, 0.026, 0.005], i ? '9aa0ab' : 'b6e83a', [-0.075 + i * 0.05, 0.508, z - 0.06], { r: [40, 0, 0], f: i ? 'satin' : 'glow' })),
      tube([[0.3, 1.305, -0.03], [0.5, 1.285, -0.04], [0.68, 1.2, -0.05], [0.8, 1.04, -0.06]], [0.054, 0.038], key, { m: 1, f: 'gloss' }), tube([[0.28, 1.27, 0.02], [0.5, 1.25, 0.018], [0.68, 1.16, 0.005], [0.8, 1.0, -0.005]], [0.007, 0.007], line, { m: 1, f: 'matte' }), box([0.31, 0.27, 0.2, 0.08], key, [0.56, 1.13, -0.22], { r: [18, 0, -12], m: 1, f: 'gloss' }),
      box([0.62, 0.4, 0.022, 0.03], 'd3d7de', [0, 0.86, -F - 0.004], { f: 'satin' }), box([0.57, 0.35, 0.022, 0.02], 'eceef1', [0, 0.86, -F - 0.01], { f: 'satin' }), box([0.16, 0.05, 0.02, 0.01], '9aa0ab', [0, 1.0, -F - 0.014], { f: 'satin' }), ...[[0.42, 1.0], [0.42, 0.68]].map(([x, v]) => cyl([0.024, 0.024, 0.014, 0.004], '7d828c', [x, v, -F - 0.002], { r: FACE, m: 1 })), disc(0.09, 1.268, -0.05, 0.022, 0.03, 'b9bec7', { r: [0, 0, 0] }),
    ],
    joints: [lean(lx, ly, z), lean(rx, ry, z)], view: [-0.35, 0.2],
  };
}

const g = (id, m) => [`g-razer-${id}`, m];
const FLAT = [-0.4, 0.75];
export default Object.fromEntries([
  g('razer-acari', { parts: acari(), view: FLAT }),
  g('razer-firefly-v2-pro', { parts: firefly(), view: FLAT }),
  g('razer-gigantus-v2', { parts: gigantus(), view: [-0.4, 0.7] }),
  g('rz01-03410100-r3m1', naga()),
  g('rz03-03490200-r3u1', blackwidow()),
  g('rz04-06080100-r3u1', kittyV3()),
  g('rz05-05790100-r3u1', mako()),
  g('rz06-05190100-r3u1', prio()),
  g('rz06-06070100-r3u1', wolverine()),
  g('rz19-02290400-r3m1', seirenX()),
  g('rc21-02310100-r3u1', handheldDock()),
  g('rc21-02360100-r3u1', baseV3()),
  g('rz06-02900100-r3u1', kishi()),
  g('rc21-01510100-r3u1', baseV2()),
  g('rz01-04000100-r3u1', basilisk()),
  g('rz01-04910100-r3u1', viper()),
  g('rz04-03750300-r3u1', krakenV3X()),
  g('rz81-02450100-r3u1', mouseDockV2()),
  g('rz01-04130100-r3u1', deathadder()),
  g('rz04-03240800-r3u1', blackshark()),
  g('rz04-05350100-r3u1', kittyV3X()),
  g('rc21-02420100-r3u1', folio()),
  g('rc30-03050200-r3m1', mouseDock()),
  g('rc30-474c0100-r3u1', pod()),
  ['g-powera-nsgp0608-01', powera()],
]);
