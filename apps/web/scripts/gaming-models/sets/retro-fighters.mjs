/** Retro Fighters pads: outlines and places measured on the maker's photos; no picture is used, no lettering, no logos. 1 = 100 mm. */
import { CatmullRomCurve3, Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, hull, ring, rounded, tube, turn } from '../kit.mjs';

const { cos, sin, PI, min, max, sign } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const r4 = (v) => +v.toFixed(4);

/* ---------- Small helpers, as in the other pad sets. ---------- */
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
    const p = new Vector3(...(q.at ?? [0, 0, 0])).applyQuaternion(all), e = new Euler().setFromQuaternion(all.clone().multiply(quat(q.r)));
    return { ...q, at: [p.x + x, p.y + y, p.z + z], r: [e.x * deg, e.y * deg, e.z * deg] };
  });
};
const joined = (parts, j) => parts.map((q) => ({ ...q, j }));
/** An outline drawn from the side ([z, y]), as long as `w` along x. */
const side = (pts, w, c, at, o) => cut(pts.map(([z, y]) => [-z, y]), w, c, at, { r: [0, 90, 0], ...o });
const oblong = (w, h, r) => rounded([[-w / 2, -h / 2, r], [w / 2, -h / 2, r], [w / 2, h / 2, r], [-w / 2, h / 2, r]]);
const circle = (r, n = 24, from = 0) => range(n, (i) => [r4(r * cos((i / n) * 2 * PI + from)), r4(r * sin((i / n) * 2 * PI + from))]);
const even = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
const plus = (size, w, k = 0.02) => { const [a, b] = [size / 2, w / 2]; return rounded([[-b, -a, k], [b, -a, k], [b, -b], [a, -b, k], [a, b, k], [b, b], [b, a, k], [-b, a, k], [-b, b], [-a, b, k], [-a, -b, k], [-b, -b]]); };
/** The smooth line the builder draws through an outline's points (part `cut`, o: 1). */
const dense = (o) => new CatmullRomCurve3(o.map(([x, y]) => new Vector3(x, y, 0)), true, 'centripetal').getPoints(o.length * 4).slice(0, -1).map((p) => [p.x, p.y]);
/** A line pulled inwards by `d`. */
const inset = (l, d) => {
  const n = l.length, way = sign(area(l));
  return l.map(([x, y], i) => { const [a, b] = [l.at(i - 1), l[(i + 1) % n]], [u, v] = [b[0] - a[0], b[1] - a[1]], k = (way * d) / Math.hypot(u, v); return [r4(x - v * k), r4(y + u * k)]; });
};
const area = (l) => l.reduce((a, [x, y], i) => a + x * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * y, 0);
/** What of an outline lies inside a many-sided shape without hollows. */
const clipped = (l, way) => (area(way) < 0 ? [...way].reverse() : way).reduce((left, a, i, poly) => {
  const b = poly[(i + 1) % poly.length], far = ([x, y]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  return left.flatMap((q, k) => { const p = left.at(k - 1), [f, g] = [far(p), far(q)], t = f / (f - g); return [...(f < 0 !== g < 0 ? [[r4(p[0] + (q[0] - p[0]) * t), r4(p[1] + (q[1] - p[1]) * t)]] : []), ...(g >= 0 ? [q] : [])]; });
}, l);
/** Small flat rounds and thin plates as cut shapes: a tenth of the triangles, the same to the eye. */
const lighter = (q) => {
  const { p, ...o } = q, flat = q.r?.[0] === 90 && !q.r[1] && !q.r[2], n = (r) => (r > 0.03 ? 28 : r > 0.0125 ? 18 : 10);
  if (q.s === 'box' && p[2] <= 0.016 && !q.r) { const [a, b] = [p[0] / 2, p[1] / 2].map(r4); return { ...o, s: 'cut', p: [[-a, -b], [a, -b], [a, b], [-a, b]], d: p[2], e: min(p[3] ?? 0.004, p[2] / 2.2) }; }
  if (q.s === 'cyl' && flat && p[1] <= 0.08) return { ...o, s: 'cut', r: undefined, p: circle(p[1], n(p[1])), d: p[2], e: min(p[3] ?? 0.01, p[2] / 2.2, p[1] / 2) };
  if (q.s === 'blob' && !q.r && p[0] === p[1] && p[0] <= 0.02) return { ...o, s: 'cut', p: circle(p[0], n(p[0])), d: p[2] * 2, e: min(p[2] * 0.9, p[0] * 0.8) };
  if (q.s === 'ring' && !q.r && !p[2]) return { ...o, s: 'cut', p: circle(p[0] + p[1], 40), h: [circle(p[0] - p[1], 40)], d: p[1] * 2, e: p[1] * 0.8 };
  return q;
};

/* ---------- What the pads share. Standing, face to +z. The photos are 700 wide, their middle at 350. ---------- */
const F = 0.17, K = 0.0027;
const front = (foot, cx = 350) => (x, y) => [r4((x - cx) * K), r4((foot - y) * K)];
const facing = { r: FACE };
/** A handle: a body as wide as the outline at each height, deepest a little above its middle. `W`: how far in it reaches under the shell. */
function handle(o, top, { D = 0.36, W = 0.42, thin = 0, tail = [0.97, 0.91, 0.82, 0.7, 0.56] }) {
  const line = dense(o), n = 8, foot = min(...line.map(([, y]) => y)) + 0.004;
  const deep = [0.3, 0.56, 0.76, 0.9, 0.98, 1, ...tail], depth = (t) => { const k = min(9, Math.floor(t)); return deep[k] + (deep[k + 1] - deep[k]) * (t - k); };
  const rows = range(n, (i) => {
    const y = foot + (top - foot) * (i / (n - 1)) ** 1.35, t = (i * 10) / (n - 1);
    const xs = line.flatMap(([x, b], k) => { const [p, q] = line[(k + 1) % line.length]; return b > y !== q > y ? [x + ((p - x) * (y - b)) / (q - b)] : []; }).filter((x) => x > 0).sort((a, b) => a - b);
    const out = xs.at(-1) - 0.004 - thin, into = max(xs.length > 1 ? xs[0] + 0.004 + thin : 0, out - W);
    return [r4(y), r4((out - into) / 2), [-0.03, 0.02][i] ?? 0.08 - thin, r4(-D * depth(t) + thin), t < 4 ? 2.3 : 2.1, r4((out + into) / 2)];
  });
  const make = (c, f) => hull(rows.map(([y, a, f1, b, k, x]) => [y, a, -f1, -b, k, x]), c, { r: [-90, 0, 0], m: 1, f });
  // A place on its back, for a screw: how far up from the tip.
  const back = (i) => [rows[i][5], rows[i][0], rows[i][3]];
  return { make, back };
}
/** Front and back shell with their handles. `e`: how round its edge is. */
const shells = (o, { c, back, e = 0.1, grip, f = 'satin' }) => {
  const line = dense(o);
  return [cut(line, F * 1.5, c, [0, 0, F * 0.25], { e, f }), cut(line, F * 1.5, back, [0, 0, -F * 0.36], { e, f }), grip.make(back, f)];
};
const screw = ([x, y, z], c, hi) => [cyl([0.024, 0.024, 0.02, 0.004], c, [x, y, z], { ...facing, m: x ? 1 : undefined, f: 'matte' }), ring([0.026, 0.005], hi, [x, y, z - 0.008], { m: x ? 1 : undefined })];
const disc = ([x, y], z, r, h, c, o) => cyl([r * 0.97, r, h, min(0.014, h / 2.4)], c, [x, y, z], { ...facing, f: 'satin', ...o });
/** A low button in its dark ring, a little domed. */
const gem = (at, r, c, rim, { z = F, h = 0.05, f = 'gloss' } = {}) => [
  disc(at, z + 0.003, r * 1.13, 0.018, rim, { f: 'matte' }),
  turn([[r, 0], [r, h * 0.62], [r * 0.97, h * 0.8], [r * 0.88, h * 0.93], [r * 0.6, h * 0.99], [0, h]], c, [...at, z + 0.004], { ...facing, f }),
];
/** A long button lying across. */
const pill = ([x, y], w, h, c, rim, { z = F, d = 0.036, f = 'gloss' } = {}) => [cut(oblong(w + 0.02, h + 0.02, (h + 0.02) / 2.02), 0.016, rim, [x, y, z + 0.003], { e: 0.005, f: 'matte' }), cut(oblong(w, h, h / 2.02), d, c, [x, y, z + 0.008], { e: 0.012, f })];
/** The soft hill round a control: `R` wide at its foot, `r` at its rim. */
const hill = ([x, y], R, r, c, h = 0.04, o) => turn([[R, 0], [R - (R - r) * 0.22, h * 0.2], [R - (R - r) * 0.5, h * 0.62], [r + 0.017, h * 0.9], [r + 0.008, h], [r, h * 0.94], [r - 0.004, h * 0.4], [0, h * 0.4]], c, [x, y, F - 0.004], { ...facing, f: 'satin', ...o });
/** A stick: post and dished cap, its rim lighter so that it is seen. */
const stick = ([x, y], z, r, { post, c, dish, rim }, j, tall = 0.1) => joined([
  turn([[0, 0], [r * 0.72, 0], [r * 0.62, tall * 0.4], [r * 0.48, tall * 0.8], [r * 0.46, tall]], post, [x, y, z], { ...facing }),
  turn([[0, 0], [r * 0.8, 0], [r * 0.95, 0.01], [r, 0.026], [r * 0.98, 0.04], [r * 0.9, 0.05], [r * 0.76, 0.046], [r * 0.68, 0.038], [0, 0.034]], c, [x, y, z + tall], { ...facing, f: 'rubber' }),
  disc([x, y], z + tall + 0.036, r * 0.66, 0.008, dish, { f: 'rubber' }), ring([r * 0.8, 0.0055], rim, [x, y, z + tall + 0.047], { f: 'rubber' }),
], j);
/** A cross with a dimple in its middle; four small arrows cut in relief. */
const cross = ([x, y], z, size, w, { well, c, mid }, { h = 0.055, arrows = true } = {}) => [
  cut(plus(size + 0.026, w + 0.026), 0.02, well, [x, y, z + 0.004], { e: 0.005, f: 'matte' }), cut(plus(size, w), h, c, [x, y, z + h / 2 + 0.004], { e: 0.015 }), ring([w * 0.24, 0.006], mid, [x, y, z + h + 0.004]),
  ...(arrows ? range(4, (i) => { const a = i * 90, t = size * 0.36; return cut([[-0.017, -0.012], [0.017, -0.012], [0, 0.017]], 0.008, mid, [r4(x - t * sin(a / deg)), r4(y + t * cos(a / deg)), z + h + 0.0045], { e: 0.002, r: [0, 0, a] }); }) : []),
];
const leans = (...at) => at.map(([[x, y], z], i) => ({ label: at.length < 2 ? 'Tilt the stick' : i ? 'Tilt the right stick' : 'Tilt the left stick', at: [x, y, z], axis: [1, -0.5, 0], by: 16, press: 1 }));
/** A trigger seen from the side: flat on top, hooked at its end. */
const trigger = ([x, y, z], c, w = 0.24, turnBy = -14, k = 1) => [1, -1].flatMap((s) => pose([side(rounded([[0.1, -0.1, 0.02], [0.1, 0.09, 0.05], [-0.06, 0.1, 0.05], [-0.17, 0.02, 0.04], [-0.2, -0.12, 0.03], [-0.13, -0.14, 0.03], [-0.07, -0.05, 0.05]]).map(([a, b]) => [a * k, b * k]), w, c, [0, 0, 0], { e: 0.03, f: 'gloss' })], [0, 0, s * turnBy], [s * x, y, z]));
/** The flat of a wide face, as a sheet of its own: the light on it stays even. */
const flat = (line, e, c, z, f = 'satin') => cut(inset(line, e + 0.004), 0.006, c, [0, 0, z], { e: 0, f });
/** How high the face is at a place: flat, then round over its edge. */
const height = (o, e = 0.1, lift = 0) => {
  const l = dense(o);
  return ([x, y]) => {
    const d = min(...l.map(([a, b], i) => { const [p, q] = l[(i + 1) % l.length], [u, v] = [p - a, q - b], t = max(0, min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v))); return Math.hypot(x - a - u * t, y - b - v * t); }));
    return r4(F + lift - (d < e ? e - Math.sqrt(e * e - (e - d) ** 2) : 0));
  };
};
/** A line drawn on the face, through places on the photo. */
const seam = (P, high, pts, c, t = 0.0045, o = { m: 1 }) => {
  const at = new CatmullRomCurve3(pts.map(([x, y]) => new Vector3(...P(x, y), 0)), false, 'centripetal').getPoints(pts.length * 2);
  return tube(at.map(({ x, y }) => [r4(x), r4(y), high([x, y])]), [t, t], c, { f: 'satin', ...o });
};
/** A piece of the face from the photo's points, on both sides. */
const wing = (P, pts, d, c, z, o) => cut(pts.map(([x, y]) => P(x, y)), d, c, [0, 0, z], { o: 1, m: 1, e: 0.03, f: 'gloss', ...o });
/** Out of the top, over, and down behind; `end` is where it goes on. */
const lead = (y, c, t, end) => [
  ...range(4, (i) => cyl([0.05 - i * 0.005, 0.053 - i * 0.005, 0.028, 0.008], c, [0, y + 0.012 + i * 0.034, -0.03], { f: 'rubber' })), cyl([0.028, 0.036, 0.16, 0.006], c, [0, y + 0.07, -0.03], { f: 'rubber' }),
  tube([[0, y + 0.13, -0.03], [0.01, y + 0.24, -0.05], [0.1, y + 0.33, -0.1], [0.22, y + 0.28, -0.2], [0.3, y + 0.06, -0.34], [0.33, 0.72, -0.44], ...end], [t, t], c, { f: 'rubber' }),
];
const USB = (r, at, c, hi) => pose([box([0.17, 0.075, 0.3, 0.024], c, [0, 0.0375, 0]), box([0.12, 0.045, 0.14, 0.006], 'c9ccd4', [0, 0.0375, 0.2], { f: 'metal' }), box([0.024, 0.049, 0.024, 0.003], '3a3c42', [0.028, 0.0375, 0.21], { m: 1 }), ...range(4, (i) => box([0.09, 0.008, 0.012, 0.003], hi, [0, 0.076, 0.03 - i * 0.03])), blob([0.01, 0.004, 0.01], '7dea6e', [0, 0.076, -0.122], { f: 'glow' })], r, at);

/* ---------- Brawler64: two handles, a tall eight-sided gate for the stick, four yellow buttons in a round dish, two larger ones on a slant. ---------- */
const BRAWLER = [[350, 178], [430, 177], [500, 180], [532, 186], [552, 204], [567, 230], [586, 270], [602, 310], [615, 350], [624, 390], [630, 430], [632, 470], [632, 500], [627, 530], [617, 552], [600, 566], [577, 571], [555, 567], [538, 555], [524, 530], [510, 490], [503, 468], [494, 449], [478, 437], [455, 432], [410, 435], [350, 436]];
const N64 = { y: 'f7cf34', start: 'e63a3c', b: '1f9a55', a: '2f63d0' };
/** The console's flat plug, standing: a D with three holes. */
const plug64 = (c, hi, at, r = [0, 0, 0], k = 1) => pose([cut(rounded([[-0.09, -0.05, 0.02], [0.09, -0.05, 0.02], [0.09, 0.03, 0.06], [-0.09, 0.03, 0.06]].map((p) => p.map((v) => v * k))), 0.12, c, [0, 0, 0], { e: 0.012, r: [-90, 0, 0] }), ...[-0.045, 0, 0.045].map((x) => cyl([0.014, 0.014, 0.01, 0.002], '08090b', [x * k, 0.061, 0])), box([0.19 * k, 0.014, 0.014, 0.004], hi, [0, 0.03, 0.052 * k])], r, at);
/** The receiver: a block with a lid and a ribbed band, an arch cut in its foot, the plug in a round neck. Empty behind, where a memory pack goes. */
function receiver(c, at, r) {
  const arch = range(9, (i) => { const a = PI - (i / 8) * PI; return [0.02 + 0.095 * cos(a), 0.12 * sin(a)]; });
  const block = [[-0.2, 0], ...arch, [0.2, 0], [0.2, 0.225], [-0.2, 0.225]], lid = rounded([[-0.207, 0.23, 0.01], [0.207, 0.23, 0.01], [0.207, 0.33, 0.025], [-0.207, 0.33, 0.025]]);
  const f = c.clear ? 'clear' : 'satin';
  return pose([
    ...(c.clear ? [...(c.hollow ? [cut(block, 0.12, c.skin, [0, 0, 0], { e: 0.01, f }), box([0.3, 0.1, 0.014, 0.004], c.mid, [0, 0.17, -0.03])] : [cut(block.map(([x, y]) => [x * 0.93, y * 0.95 + 0.004]), 0.1, c.mid, [0, 0, 0], { e: 0.01 })]), box([0.36, 0.075, 0.1, 0.01], c.deep, [0, 0.28, 0]), cut(block, 0.15, c.skin, [0, 0, 0], { e: 0.014, f }), cut(lid, 0.164, c.skin, [0, 0, 0], { e: 0.016, f }), cyl([0.062, 0.066, 0.13, 0.01], c.mid, [-0.04, 0.38, 0]), cyl([0.074, 0.08, 0.14, 0.014], c.skin, [-0.04, 0.385, 0], { f })] : [cut(block, 0.15, c.shell, [0, 0, 0], { e: 0.014 }), cut(lid, 0.164, c.shell, [0, 0, 0], { e: 0.016 }), cyl([0.074, 0.08, 0.14, 0.014], c.shell, [-0.04, 0.385, 0])]),
    box([0.385, 0.008, 0.156, 0.003], c.line, [0, 0.227, 0]), ...range(13, (i) => cut([[-0.002, -0.018], [0.015, -0.018], [0.002, 0.018], [-0.015, 0.018]], 0.006, c.edge, [-0.168 + i * 0.028, 0.268, 0.083], { e: 0.002 })),
    ...plug64('26282d', '5b5e67', [-0.04, 0.5, 0], [0, 0, 0], 0.62), box([0.3, 0.13, 0.01, 0.01], c.line, [0, 0.165, -0.076]),
  ], r, at);
}
function brawler(c, { wired, alone }) {
  const P = front(571), o = even(BRAWLER.map(([x, y]) => P(x, y))), z = F, S = P(187, 250), D = P(260, 354), C = P(508, 262);
  const grip = handle(o, P(0, 210)[1], { D: 0.33 }), inner = handle(o, P(0, 215)[1], { D: 0.33, thin: 0.018 }), high0 = height(o);
  // The face ends in a slanting step on each side; the handle begins there.
  const fold = [[595, 306], [560, 345], [516, 396], [487, 440]], high = [P(700, 100), P(0, 100), P(0, 188), P(219, 446), P(481, 446), P(700, 188)];
  const line = dense(o);
  const body = c.clear
    ? (() => {
        const l = inset(line, 0.02), low = [P(700, 200), P(486, 462), P(430, 760), P(760, 760)], board = [P(700, 176), P(481, 434), P(219, 434), P(0, 176), P(0, 100), P(700, 100)];
        return [
          // Inside: the board across the middle, and the empty handles that let the light through.
          cut(clipped(l, high), F * 1.74, c.deep, [0, 0, -0.018], { e: 0.07 }), ...(c.hollow
            ? [// Empty handles: only skins, one inside the other, a post for the screw and a rib.
              inner.make(c.skin, 'clear'), ...[0.03, 0.055].map((k) => cut(clipped(inset(line, k), low), F * 1.7 - k, c.skin, [0, 0, -0.02], { m: 1, e: 0.07, f: 'clear' })),
              cyl([0.03, 0.036, 0.26, 0.006], c.mid, [grip.back(2)[0], grip.back(2)[1], -0.1], { ...facing, m: 1 }), cyl([0.014, 0.014, 0.27, 0.003], 'b9bdc8', [grip.back(2)[0], grip.back(2)[1], -0.1], { ...facing, m: 1, f: 'metal' }), box([0.012, 0.3, 0.2, 0.004], c.mid, [P(556, 0)[0], P(0, 452)[1], -0.08], { m: 1, r: [0, 0, 14] })]
            : [cut(clipped(l, [P(700, 178), P(476, 446), P(430, 760), P(760, 760)]), F * 1.72, c.mid, [0, 0, -0.02], { m: 1, e: 0.075 }), inner.make(c.mid), cut(clipped(inset(line, 0.085), low), 0.016, c.lit, [0, 0, F * 0.755], { m: 1, e: 0.007, f: c.litF })]),
          cut(clipped(clipped(inset(line, 0.085), [P(570, 226), P(130, 226), P(130, 418), P(570, 418)]), board), 0.012, c.board, [0, 0, F * 0.765], { e: 0.003 }),
          ...[[318, 236, 0.07, 0.05], [398, 246, 0.1, 0.06], [310, 318, 0.05, 0.05], [378, 396, 0.12, 0.05], [436, 392, 0.05, 0.06], [330, 404, 0.05, 0.04], [440, 236, 0.05, 0.05]].map(([x, y, w, h]) => box([w, h, 0.016, 0.004], c.chip, [...P(x, y), F * 0.79])),
          tube([[405, 330], [388, 352], [396, 376], [430, 384], [470, 392]].map(([x, y]) => [...P(x, y), F * 0.83]), [0.008, 0.008], c.wire, { f: 'rubber' }), tube([[232, 292], [290, 262], [312, 278], [318, 300]].map(([x, y]) => [...P(x, y), F * 0.83]), [0.008, 0.008], c.wire, { f: 'rubber' }),
          ...shells(o, { c: c.skin, back: c.skin, grip, f: 'clear' }), cut(inset(line, 0.008), F * 1.95, c.skin, [0, 0, -0.012], { e: 0.095, f: 'clear' }),
          // The seam catches the light, as clear plastic does along its edge.
          cut(inset(line, -0.004).filter((_, i) => i % 2), 0.014, c.glint, [0, 0, 0.012], { e: 0.005, h: [inset(line, 0.008).filter((_, i) => i % 2)], f: c.litF }),
        ];
      })()
    : [...shells(o, { c: c.shell, back: c.back, grip }), flat(line, 0.1, c.shell, F - 0.0022), cut(inset(line, -0.003), 0.01, c.line, [0, 0, 0.012], { e: 0.003, f: 'matte' })];
  const gate = circle(0.128, 8, PI / 8), T = wired ? 'v2' : 'air';
  return {
    parts: [
      ...body, seam(P, high0, fold, c.fold ?? c.edge, 0.006), seam(P, high0, fold.map(([x, y]) => [x - 5, y - 4]), c.line, 0.004),
      // Stick: a high collar, an eight-sided gate, a round-headed cap.
      hill(S, 0.156, 0.126, c.clear ? c.collar : c.shell, 0.075), cut(gate, 0.03, c.gate, [...S, z + 0.056], { e: 0.01, f: 'gloss' }), cut(gate.map((p) => p.map((v) => v * 0.84)), 0.012, c.gateIn, [...S, z + 0.068], { e: 0.003, f: 'matte' }),
      ...joined([cyl([0.05, 0.06, 0.1, 0.008], c.post, [...S, z + 0.1], facing), turn([[0, 0], [0.078, 0], [0.09, 0.012], [0.095, 0.03], [0.09, 0.05], [0.072, 0.066], [0.042, 0.074], [0, 0.076]], c.cap, [...S, z + 0.13], { ...facing, f: 'rubber' }), ring([0.078, 0.005], c.capHi, [...S, z + 0.19], { f: 'rubber' })], 0),
      disc(D, z + 0.002, 0.152, 0.012, c.clear ? c.board : c.dish), ring([0.15, 0.006], c.edge, [...D, z + 0.006]), ...cross(D, z + 0.006, 0.262, 0.094, c.pad),
      disc(C, z + 0.002, 0.122, 0.012, c.clear ? c.board : c.dish), ring([0.12, 0.005], c.edge, [...C, z + 0.006]), ...[[0, 1], [1, 0], [0, -1], [-1, 0]].flatMap(([a, b]) => gem([C[0] + a * 0.105, C[1] + b * 0.105], 0.054, N64.y, 'a8861a', { h: 0.058 })),
      ...gem(P(350, 292), 0.059, N64.start, '8c1a1e'), ...gem(P(429, 327), 0.062, N64.b, '0f5a30', { h: 0.058 }), ...gem(P(475, 355), 0.062, N64.a, '183a86', { h: 0.058 }), ...[[279, 217], [422, 217]].flatMap(([x, y]) => gem(P(x, y), 0.032, c.small, c.line, { h: 0.034 })),
      // The two bumpers and the triggers behind them.
      wing(P, [[440, 167], [490, 166], [532, 172], [556, 192], [568, 224], [556, 226], [536, 196], [440, 192]], 0.15, c.bump, -0.05), tube([[446, 168], [492, 167], [531, 173], [553, 192]].map(([x, y]) => [...P(x, y), 0.02]), [0.009, 0.009], c.bumpHi, { m: 1 }), ...trigger([0.44, P(0, 214)[1], -0.21], c.bump, 0.27, -14, 0.9),
      ...screw(grip.back(2), c.well, c.edge), ...screw([0.2, P(0, 412)[1], -0.19], c.well, c.edge),
      ...(T === 'v2'
        ? [// Its bay for a rumble or memory pack behind, open at the top; the cable and its clear plug.
          cut(oblong(0.52, 0.5, 0.05), 0.1, c.bay, [0, P(0, 292)[1], -0.225], { e: 0.03 }), box([0.42, 0.012, 0.062, 0.004], '08090b', [0, P(0, 292)[1] + 0.247, -0.225]), ...range(5, (i) => box([0.3, 0.018, 0.014, 0.005], c.edge, [0, P(0, 330)[1] + i * 0.045, -0.277])),
          ...lead(P(0, 178)[1], '474a52', 0.025, [[0.3, 0.42, -0.42], [0.2, 0.22, -0.3], [0.12, 0.15, -0.16]]),
          ...pose([box([0.13, 0.13, 0.11, 0.03], c.mid, [0, 0, 0]), box([0.21, 0.17, 0.15, 0.045], c.mid, [0, 0.12, 0]), box([0.24, 0.2, 0.18, 0.05], c.skin, [0, 0.12, 0], { f: 'clear' }), box([0.15, 0.13, 0.13, 0.035], c.skin, [0, -0.01, 0], { f: 'clear' }), ...plug64('b9bdc8', 'e6e8ee', [0, 0.25, 0])], [0, -16, 88], [0.04, 0.12, -0.1])]
        : [// A lamp under the red button and a socket to charge it; its receiver stands beside it.
          box([0.034, 0.05, 0.012, 0.008], '17181b', [...P(350, 374), z + 0.002]), box([0.016, 0.03, 0.012, 0.005], '7dea6e', [...P(350, 374), z + 0.006], { f: 'glow' }), box([0.15, 0.02, 0.07, 0.024], '08090b', [0, P(0, 178)[1] - 0.004, -0.03]), ...(alone ? [] : receiver(c, [-0.9, 0, 0.2], [0, 16, 0]))]),
    ],
    joints: leans([S, z + 0.06]), view: [-0.35, 0.16],
  };
}

/* ---------- BrawlerGen: round fields for the pad and for six buttons, the stick low by the pad, blue shoulders, two plugs on one cable. ---------- */
function brawlerGen({ usb, pills } = {}) {
  const P = front(565), c = '9aa28a', back = '8a927b', edge = 'bcc4ac', line = '646b56', BL = '3f4ff2', z = F, D = P(190, 270), S = P(250, 370), R = P(503, 303), dark = '15161a';
  const o = even([[350, 175], [430, 175], [482, 178], [528, 186], [556, 203], [574, 222], [590, 251], [605, 290], [618, 330], [629, 370], [636, 410], [639, 450], [640, 480], [638, 510], [631, 532], [614, 551], [592, 562], [568, 565], [549, 559], [534, 543], [522, 516], [511, 482], [500, 458], [480, 441], [455, 436], [410, 438], [350, 439]].map(([x, y]) => P(x, y)));
  const grip = handle(o, P(0, 212)[1], { D: 0.34 }), L = dense(o);
  /** A flat-topped rise with a soft edge and a fine line round it. */
  const field = (at, r, h) => [turn([[r + 0.014, 0], [r + 0.006, h * 0.5], [r - 0.008, h * 0.9], [r - 0.024, h], [0, h]], c, [...at, z - 0.004], facing), ring([r + 0.012, 0.0045], line, [...at, z])];
  const sega = [box([0.2, 0.13, 0.11, 0.02], '33353b', [0, 0, 0]), box([0.13, 0.115, 0.095, 0.016], '3f4249', [-0.12, 0, 0]), side(rounded([[-0.05, -0.05, 0.012], [0.05, -0.05, 0.012], [0.04, 0.05, 0.012], [-0.04, 0.05, 0.012]]), 0.08, 'c9ccd4', [-0.21, 0, 0], { e: 0.006, f: 'metal' }), ...range(4, (i) => box([0.018, 0.09 - i * 0.012, 0.085 - i * 0.01, 0.01], '44474f', [0.115 + i * 0.026, 0, 0])), box([0.12, 0.008, 0.07, 0.003], '5b5e67', [0, 0.066, 0])];
  const saturn = [box([0.17, 0.19, 0.12, 0.022], '3a3c43', [0, 0, 0]), box([0.12, 0.15, 0.075, 0.008], '7b7f88', [-0.13, 0, 0], { f: 'metal' }), box([0.02, 0.11, 0.045, 0.004], '08090b', [-0.186, 0, 0]), blob([0.1, 0.075, 0.055, 2.6], '44474f', [0.13, 0, 0]), ...range(3, (i) => box([0.018, 0.075 - i * 0.012, 0.075 - i * 0.012, 0.01], '44474f', [0.232 + i * 0.026, 0, 0])), ...range(6, (i) => box([0.02, 0.012, 0.006, 0.002], '6d717b', [-0.03 + (i % 2) * 0.06, -0.05 + ((i / 2) | 0) * 0.05, 0.061]))];
  return {
    parts: [
      ...shells(o, { c, back, grip }), cut(inset(L, -0.003), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'matte' }),
      ...field(D, 0.226, 0.032), ...field(R, 0.262, 0.032), hill(S, 0.156, 0.108, c, 0.062), ring([0.158, 0.0045], line, [...S, z]),
      // The pad: a disc with a cross standing out of it, in a black well.
      disc(D, z + 0.03, 0.158, 0.012, dark, { f: 'matte' }), disc(D, z + 0.045, 0.145, 0.04, '3f4148'), cut(plus(0.276, 0.1), 0.036, '565961', [...D, z + 0.072], { e: 0.014 }), disc(D, z + 0.09, 0.024, 0.008, dark, { f: 'matte' }), ring([0.026, 0.005], '7b7f88', [...D, z + 0.091]), ...[45, 135, 225, 315].map((a) => cut([[-0.012, -0.009], [0.012, -0.009], [0, 0.013]], 0.006, '9ba0a8', [r4(D[0] + 0.098 * cos(a / deg)), r4(D[1] + 0.098 * sin(a / deg)), z + 0.067], { e: 0.002, r: [0, 0, a - 90] })),
      disc(S, z + 0.028, 0.106, 0.012, dark, { f: 'matte' }), ...stick(S, z + 0.02, 0.094, { post: '2b2d32', c: '484b53', dish: '3d4047', rim: '6d717b' }, 0, 0.12),
      ...[[443, 287], [492, 269], [543, 254]].flatMap(([x, y]) => gem(P(x, y), 0.049, '93a4cc', '55586a', { z: z + 0.026, h: 0.05 })), ...[[459, 340], [513, 320], [567, 304]].flatMap(([x, y]) => [...gem(P(x, y), 0.067, '44464d', '1b1c20', { z: z + 0.026, h: 0.056 }), ring([0.056, 0.004], '62656e', [...P(x, y), z + 0.083])]),
      ...[317, 384].flatMap((x) => [...pill(P(x, 224), 0.114, 0.046, pills ?? BL, '23265c'), cut(oblong(0.074, 0.013, 0.006), 0.006, '8b95ff', [...P(x, 221), z + 0.0275], { e: 0.002 })]),
      // Blue shoulders, deep as the pad is; a flat top between them.
      wing(P, [[434, 166], [500, 167], [545, 174], [568, 200], [578, 222], [566, 216], [544, 196], [500, 187], [434, 186]], 0.2, BL, -0.05), tube([[438, 167], [500, 168], [543, 175], [565, 200]].map(([x, y]) => [...P(x, y), 0.044]), [0.008, 0.008], '8b95ff', { m: 1 }),
      ...screw(grip.back(2), dark, edge), ...screw([0.3, P(0, 228)[1], -0.189], dark, edge), ...screw([0.3, P(0, 412)[1], -0.189], dark, edge),
      // One cable that parts in two: the older console's plug, and the wider one of the later. Or a single USB plug.
      ...(usb ? [...lead(P(0, 175)[1], '26282d', 0.021, [[0.34, 0.3, -0.42], [0.3, 0.08, -0.3], [0.16, 0.05, -0.12], [0.03, 0.05, 0.0]]), ...USB([0, -62, 0], [-0.1, 0.012, 0.06], '26282d', '4a4d55')] : [...lead(P(0, 175)[1], '43464d', 0.023, [[0.36, 0.5, -0.45], [0.4, 0.33, -0.43]]), blob([0.034, 0.06, 0.034, 2.6], '43464d', [0.402, 0.31, -0.43]), tube([[0.4, 0.29, -0.43], [0.4, 0.24, -0.4], [0.32, 0.235, -0.32], [0.2, 0.24, -0.26]], [0.017, 0.017], '43464d', { f: 'rubber' }), tube([[0.405, 0.29, -0.43], [0.44, 0.16, -0.38], [0.38, 0.09, -0.22], [0.26, 0.095, -0.1]], [0.017, 0.017], '43464d', { f: 'rubber' }),
      ...pose(sega, [0, 6, 0], [0.0, 0.25, -0.24]), ...pose(saturn, [0, 12, 0], [-0.02, 0.096, -0.02])]),
    ],
    joints: leans([S, z + 0.02]), view: [-0.35, 0.16],
  };
}

/* ---------- BladeGC: a flat-topped face, the white cross high, both sticks low in eight-sided gates, a great green button with two beans round it. ---------- */
function blade() {
  const P = front(564), c = 'ffba34', back = 'f5a61e', line = 'b87410', edge = 'ffd06a', W = 'f1f1ee', rim = 'b9791a', z = F, D = P(203, 280), L = P(279, 362), R = P(421, 362), A = P(499, 275);
  const o = even([[350, 199], [430, 199], [480, 200], [515, 203], [541, 212], [561, 229], [576, 252], [590, 290], [599, 330], [606, 370], [611, 410], [613, 450], [613, 482], [611, 510], [605, 534], [594, 553], [577, 563], [560, 563], [546, 554], [533, 534], [520, 508], [508, 484], [496, 463], [482, 444], [464, 431], [440, 427], [417, 429], [392, 423], [350, 420]].map(([x, y]) => P(x, y)));
  const grip = handle(o, P(0, 215)[1], { D: 0.33 }), base = dense(o), high0 = height(o, 0.085);
  const plate = [[562, 236], [566, 262], [558, 298], [535, 328], [511, 356], [496, 390], [489, 424], [487, 442]];
  /** A bean round the green button: from one angle to another. */
  const bean = (from, to, rm, t) => { const at = (a, r) => [r4(r * cos(a / deg)), r4(r * sin(a / deg))], cap = (a, s) => range(5, (i) => { const b = (a + s + (i + 1) * 30) / deg, [x, y] = at(a, rm); return [r4(x + t * cos(b)), r4(y + t * sin(b))]; }); return [...range(7, (i) => at(from + ((to - from) * i) / 6, rm + t)), ...cap(to, 0), ...range(7, (i) => at(to - ((to - from) * i) / 6, rm - t)), ...cap(from, 180)]; };
  const beans = [[83, 138], [-19, 38]].flatMap(([a, b]) => [cut(bean(a, b, 0.128, 0.047), 0.018, rim, [...A, z + 0.013], { e: 0.005, f: 'matte' }), cut(bean(a, b, 0.128, 0.039), 0.06, W, [...A, z + 0.034], { e: 0.02, f: 'gloss' })]);
  const thumb = (at, j) => [
    turn([[0.125, 0], [0.12, 0.03], [0.112, 0.05], [0, 0.05]], c, [...at, z - 0.004], facing), cut(circle(0.108, 8, PI / 8), 0.02, edge, [...at, z + 0.05], { e: 0.006 }), cut(circle(0.09, 8, PI / 8), 0.01, '7a4a08', [...at, z + 0.058], { e: 0.003, f: 'matte' }),
    ...stick(at, z + 0.05, 0.084, { post: 'dcdcd8', c: W, dish: 'e2e2de', rim: 'c3c3be' }, j, 0.1),
  ];
  const small = (x, y, r) => gem(P(x, y), r, W, rim, { h: 0.034 });
  return {
    parts: [
      ...shells(o, { c, back, grip, e: 0.085 }), cut(inset(base, -0.003), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'matte' }), flat(base, 0.085, c, z - 0.0022), seam(P, high0, plate, line, 0.005), seam(P, high0, [[138, 236], [152, 222], [176, 213], [220, 209], [350, 208], [480, 209], [524, 213], [548, 222], [562, 236]], line, 0.005, {}),
      ...cross(D, z, 0.232, 0.084, { well: rim, c: W, mid: 'c3c3be' }), ...thumb(L, 0), ...thumb(R, 1),
      turn([[0.158, 0], [0.152, 0.014], [0.14, 0.018], [0, 0.018]], 'ffbf48', [...P(503, 276), z - 0.004], facing), ...gem(A, 0.068, '1fc795', '0f6e52', { z: z + 0.012, h: 0.064 }), ...gem(P(451, 298), 0.046, 'e2383a', '86181c', { z: z + 0.004, h: 0.05 }), ...beans,
      ...small(276, 229, 0.03), ...small(424, 229, 0.03), ...small(310, 262, 0.03), ...small(350, 303, 0.041), cut(oblong(0.076, 0.076, 0.012), 0.016, rim, [...P(387, 262), z + 0.003], { e: 0.005, f: 'matte' }), cut(oblong(0.06, 0.06, 0.01), 0.036, W, [...P(387, 262), z + 0.01], { e: 0.01, f: 'gloss' }),
      // Small raised signs, as on the caps: a dash, a plus, a ring.
      box([0.028, 0.006, 0.006, 0.002], 'a9a9a4', [...P(276, 229), z + 0.039]), box([0.028, 0.006, 0.006, 0.002], 'a9a9a4', [...P(424, 229), z + 0.039]), box([0.006, 0.028, 0.006, 0.002], 'a9a9a4', [...P(424, 229), z + 0.039]), ring([0.017, 0.003], 'a9a9a4', [...P(387, 262), z + 0.029]),
      ...range(4, (i) => box([0.014, 0.012, 0.012, 0.004], i ? '6b430c' : '7dea6e', [...P(331 + i * 12.6, 412), z - 0.003], { f: i ? 'matte' : 'glow' })),
      // The two slim bumpers, brighter than the shell; the long triggers.
      wing(P, [[470, 194], [506, 195], [540, 205], [558, 222], [570, 242], [556, 236], [540, 220], [506, 210], [470, 208]], 0.13, 'ffcf3f', -0.05, { e: 0.022 }), ...trigger([0.41, P(0, 236)[1], -0.21], 'ffc23a', 0.26, -14, 0.95), box([0.12, 0.02, 0.05, 0.02], '17181b', [0, P(0, 199)[1] - 0.004, -0.03]),
      ...screw(grip.back(2), '7a4a08', edge), ...screw([0.2, P(0, 245)[1], -0.189], '7a4a08', edge), ...screw([0.2, P(0, 402)[1], -0.189], '7a4a08', edge),
      // Its two receivers: one for the old console with its round plug, one for USB.
      ...pose([box([0.24, 0.15, 0.2, 0.034], '43464d', [0, 0.075, 0]), ...range(4, (i) => box([0.15, 0.008, 0.012, 0.003], '5b5e67', [0, 0.151, 0.05 - i * 0.03])), cyl([0.062, 0.066, 0.1, 0.012], '5b5e67', [0, 0.078, 0.14], facing), cyl([0.052, 0.052, 0.06, 0.006], 'c9ccd4', [0, 0.078, 0.2], { ...facing, f: 'metal' }), cyl([0.042, 0.042, 0.01, 0.002], '17181b', [0, 0.078, 0.228], { ...facing, f: 'matte' }), box([0.05, 0.02, 0.05, 0.004], '17181b', [0, 0.046, 0.21]), blob([0.01, 0.006, 0.01], 'ff9a3a', [0.07, 0.155, -0.05], { f: 'glow' })], [0, -22, 0], [-0.12, 0, 0.26]), ...USB([0, 30, 0], [0.2, 0, 0.26], '43464d', '5b5e67'),
    ],
    joints: leans([L, z + 0.05], [R, z + 0.05]), view: [-0.35, 0.18],
  };
}

/* ---------- D6: one soft bean, low and broad, a great round pad, six buttons in two slanting rows, a three-cornered start. No stick. ---------- */
function six(c) {
  const P = front(566), z = F, D = P(191, 352);
  const o = even([[350, 230], [395, 226], [435, 220], [475, 217], [515, 221], [548, 231], [577, 247], [604, 272], [623, 305], [637, 340], [646, 376], [651, 412], [653, 450], [651, 485], [643, 512], [626, 534], [602, 551], [577, 562], [556, 565], [536, 560], [514, 546], [490, 529], [462, 512], [428, 497], [390, 488], [350, 485]].map(([x, y]) => P(x, y)));
  const grip = handle(o, P(0, 330)[1], { D: 0.31, W: 0.4, tail: [0.96, 0.87, 0.74, 0.58, 0.42] }), line = dense(o), e = 0.12;
  // The handles' own skin: a smooth shape a hair outside the shell, from a slanting line to the side and the foot.
  const [a, b] = [P(634, 318), P(512, 546)], across = (y) => line.flatMap(([x, q], i) => { const [u, v] = line[(i + 1) % line.length]; return q > y !== v > y ? [x + ((u - x) * (y - q)) / (v - q)] : []; }).filter((x) => x > 0).sort((c1, c2) => c1 - c2);
  const rise = height(o, e), foot = min(...line.map(([, y]) => y));
  // Two shapes: one follows the round outer edge, the other fills its flat inner half up to the line.
  const skin = [[1, 0.004, 3.4], [0.62, 0.0036, 14]].map(([part, lift, square]) => hull(range(9, (i) => {
    const y = foot + 0.003 + (a[1] - 0.006 - foot) * (i / 8) ** 1.5, xs = across(y), into = max(xs.length > 1 ? xs[0] - 0.004 : 0, b[0] + ((a[0] - b[0]) * (y - b[1])) / (a[1] - b[1])), w = (xs.at(-1) + 0.004 - into) * part;
    return [r4(y), r4(w / 2), r4(-rise([into + w * (part < 1 ? 0.5 : 0.4), y]) - lift), 0.12, square, r4(into + w / 2)];
  }), c.skin, { r: [-90, 0, 0], m: 1 }));
  const curve = [[631, 324], [604, 374], [573, 432], [543, 488], [517, 537]], high0 = height(o, e, 0.004);
  const tri = rounded([[-0.075, -0.06, 0.026], [0.075, -0.06, 0.026], [0, 0.07, 0.03]]);
  return {
    parts: [
      ...shells(o, { c: c.shell, back: c.back, grip, e }).slice(0, 2), grip.make(c.skin), flat(line, e, c.shell, z - 0.0022), flat(line, e, c.back, -F * 1.11 + 0.0022), ...skin, seam(P, high0, curve, c.line, 0.005), cut(inset(line, -0.005), 0.01, c.rim, [0, 0, -0.015], { e: 0.003, f: 'matte' }),
      // The pad in its wide shallow ring.
      turn([[0.244, 0], [0.236, 0.01], [0.228, 0.012], [0.19, 0.014], [0.178, 0.008], [0, 0.008]], c.shell, [...D, z - 0.002], facing), ring([0.24, 0.005], c.edge, [...D, z + 0.002]), disc(D, z + 0.01, 0.18, 0.014, c.well, { f: 'matte' }),
      ...joined([disc(D, z + 0.035, 0.158, 0.046, c.pad), cut(plus(0.306, 0.108, 0.026), 0.044, c.cross, [...D, z + 0.066], { e: 0.018 }), disc(D, z + 0.088, 0.028, 0.008, c.pad, { f: 'matte' }), ring([0.03, 0.005], c.edge, [...D, z + 0.089]), ...[45, 135, 225, 315].map((a) => cut([[-0.013, -0.01], [0.013, -0.01], [0, 0.015]], 0.006, c.mark, [r4(D[0] + 0.108 * cos(a / deg)), r4(D[1] + 0.108 * sin(a / deg)), z + 0.06], { e: 0.002, r: [0, 0, a - 90] }))], 0),
      ...[[411, 351, 'ecc842'], [470, 314, '4fc27c'], [537, 291, c.key], [442, 412, 'e05252'], [502, 377, '4a92e4'], [569, 353, c.key]].flatMap(([x, y, k]) => gem(P(x, y), 0.075, k, c.line, { h: 0.052, f: 'satin' })),
      ...[293, 407].flatMap((x) => [...gem(P(x, 276), 0.034, c.key, c.edge, { h: 0.03, f: 'satin' }), box([0.032, 0.007, 0.006, 0.002], c.mark, [...P(x, 276), z + 0.035])]), box([0.007, 0.032, 0.006, 0.002], c.mark, [...P(407, 276), z + 0.035]),
      ...range(4, (i) => cut(oblong(0.026, 0.013, 0.006), 0.012, i ? c.lamp : 'ffa23a', [...P(350, 337 + i * 12.6), z + 0.002], { e: 0.003, f: i ? 'satin' : 'glow' })), cut(tri.map(([x, y]) => [x * 1.12, y * 1.12]), 0.016, c.line, [...P(350, 418), z + 0.003], { e: 0.004, f: 'matte' }), cut(tri, 0.042, c.key, [...P(350, 418), z + 0.01], { e: 0.013 }),
      // Shoulders that rise at the inner end, with fine studs behind; two small keys and the socket in the dip.
      wing(P, [[446, 222], [456, 208], [468, 198], [486, 195], [512, 197], [538, 207], [560, 222], [572, 238], [560, 248], [520, 236], [476, 230]], 0.2, c.bump, -0.05, { e: 0.045, f: 'satin' }), tube([[466, 200], [486, 197], [512, 199], [537, 209], [557, 223]].map(([x, y]) => [...P(x, y), 0.02]), [0.008, 0.008], c.edge, { m: 1 }),
      wing(P, [[474, 226], [478, 213], [492, 207], [514, 208], [538, 219], [556, 235], [555, 252], [524, 250], [488, 240]], 0.2, c.bump, -0.19, { e: 0.05, f: 'satin' }), ...range(24, (i) => { const [a, b] = [(i / 6) | 0, i % 6], [x, y] = P(488 + b * 9, 216 + b * 4 + a * 6); return cut([[-0.007, 0], [0, -0.007], [0.007, 0], [0, 0.007]], 0.012, c.edge, [x, y, -0.29], { m: 1, e: 0.003, f: 'rubber' }); }),
      cut(oblong(0.07, 0.03, 0.014), 0.05, c.key, [...P(403, 225), -0.06], { m: 1, r: [0, 0, 8], e: 0.01 }), box([0.11, 0.02, 0.045, 0.02], '08090b', [0, P(0, 230)[1] - 0.004, -0.06]),
    ],
    joints: [{ label: 'Press the pad', at: [...D, z + 0.03], axis: [1, -0.6, 0], by: 5, press: 1 }], view: [-0.35, 0.18],
  };
}

/* ---------- Hunter 360: broad white shell, grey sticks set crosswise, a grey cross in a shallow dish, an oval middle button, four lamps in a column. ---------- */
function hunter() {
  const P = front(570, 345), c = 'eceef1', back = 'd3d6dc', edge = 'b9bdc6', line = 'a5a9b2', G = '9b9da2', z = F, L = P(179, 292), R = P(422, 385), D = P(259, 392), dark = '24262b';
  const o = even([[345, 211], [385, 211], [425, 209], [460, 206], [498, 207], [530, 212], [552, 226], [571, 250], [584, 285], [596, 325], [606, 360], [614, 400], [620, 440], [624, 478], [625, 505], [620, 532], [609, 553], [590, 565], [562, 570], [542, 564], [521, 548], [502, 528], [484, 506], [464, 489], [438, 479], [405, 475], [345, 474]].map(([x, y]) => P(x, y)));
  const grip = handle(o, P(0, 222)[1], { D: 0.37 }), L2 = dense(o), white = 'dfe2e7';
  const thumb = (at, j) => [ring([0.128, 0.006], edge, [...at, z]), turn([[0.126, 0], [0.12, 0.018], [0.112, 0.012], [0, 0.012]], c, [...at, z - 0.002], facing), disc(at, z + 0.006, 0.112, 0.014, '55585f', { f: 'matte' }), ...stick(at, z + 0.012, 0.108, { post: '7b7e85', c: G, dish: 'b3b5ba', rim: 'c9cbd0' }, j, 0.1)];
  return {
    parts: [
      ...shells(o, { c, back, grip, e: 0.1 }), cut(inset(L2, -0.003), 0.01, line, [0, 0, -0.02], { e: 0.003, f: 'matte' }), flat(L2, 0.1, c, z - 0.0022), flat(L2, 0.1, back, -F * 1.11 + 0.0022), ...thumb(L, 0), ...thumb(R, 1),
      turn([[0.176, 0], [0.168, 0.016], [0.158, 0.018], [0.142, 0.006], [0, 0.006]], c, [...D, z - 0.002], facing), ring([0.168, 0.0045], 'd3d6dc', [...D, z + 0.015]), ...cross(D, z + 0.004, 0.248, 0.096, { well: dark, c: 'a9abb0', mid: '7b7e85' }),
      ...[[509, 252, 'f2bd1a'], [550, 295, 'dc2f45'], [509, 338, '7db32e'], [466, 295, '2f7fd6']].flatMap(([x, y, k]) => gem(P(x, y), 0.052, k, '2b2d32', { h: 0.06 })),
      ...[286, 403].flatMap((x) => pill(P(x, 292), 0.096, 0.05, 'f6f7f9', '6d717b')), cut(circle(0.083, 36).map(([x, y]) => [x, y * 0.67]), 0.014, '7b7f88', [...P(345, 322), z + 0.003], { e: 0.005 }), blob([0.074, 0.049, 0.03], 'f6f7f9', [...P(345, 322), z + 0.008], { f: 'gloss' }),
      ...range(4, (i) => cut(oblong(0.034, 0.015, 0.007), 0.014, i ? '3a3d44' : 'd8f03a', [...P(345, 393 + i * 11.4), z + 0.002], { e: 0.004, f: i ? 'satin' : 'glow' })),
      // Bumpers that stand above a sunk middle; broad triggers; the socket and two small keys between them.
      wing(P, [[436, 214], [440, 201], [462, 192], [496, 192], [528, 201], [554, 221], [574, 248], [566, 256], [540, 232], [500, 216]], 0.19, white, -0.055, { e: 0.04 }), tube([[444, 201], [466, 193], [496, 193], [527, 202], [552, 221]].map(([x, y]) => [...P(x, y), 0.026]), [0.0075, 0.0075], 'fbfcfd', { m: 1 }), box([0.008, 0.05, 0.19, 0.002], line, [P(431, 0)[0], P(0, 216)[1], -0.055], { m: 1 }),
      blob([0.135, 0.088, 0.12, 2.3], 'e6e8ec', [...P(499, 231), -0.235], { r: [0, 0, -20], m: 1, f: 'gloss' }), blob([0.143, 0.096, 0.07, 2.3], line, [...P(499, 231), -0.18], { r: [0, 0, -20], m: 1 }), ...[302, 388].map((x) => cut(oblong(0.05, 0.02, 0.009), 0.04, 'c3c7ce', [...P(x, 210), -0.05], { e: 0.007 })), box([0.11, 0.018, 0.045, 0.02], '17181b', [0, P(0, 211)[1] - 0.003, -0.05]),
      // Behind: screws in dark wells.
      ...screw(grip.back(2), dark, edge), ...screw([0.155, P(0, 241)[1], -0.189], dark, edge), ...screw([0, P(0, 430)[1], -0.189], dark, edge), ...screw(grip.back(6), dark, edge),
      ...USB([0, -32, 0], [0, 0, 0.34], 'e6e8ec', 'c3c7ce'),
    ],
    joints: leans([L, z + 0.012], [R, z + 0.012]), view: [-0.35, 0.16],
  };
}

/* ---------- Colours. ---------- */
const PAD = { well: '15161a', c: '3f4249', mid: '7b7f88' };
const GREEN = { clear: 1, litF: 'glow', skin: '86ff2e', deep: '3fae1c', mid: '62cc18', lit: 'c4ea12', board: '34a01e', chip: '2a7a18', wire: '257014', glint: 'b8ff4a', edge: 'a4f23c', line: '2c7a16', collar: '78dc22', gate: 'dff2c8', gateIn: '9cb08a', post: '8b9088', cap: 'a3aaa6', capHi: 'd3d9d4', pad: PAD, small: '3a3d43', bump: '383b41', bumpHi: '6d717b', well: '1d5210', bay: '46b01e' };
const SMOKE = { clear: 1, hollow: 1, litF: 'satin', skin: '8f8b78', deep: '353f36', mid: '5a574b', lit: '7e7a69', board: '24452f', chip: '15181a', wire: 'a8702e', glint: '96927f', edge: '8f8b7a', line: '2b2d2a', collar: '66645a', gate: 'd5d8df', gateIn: '4a4d55', post: '7b7f88', cap: '8d9094', capHi: 'c3c6cc', pad: PAD, small: '43464d', bump: '4a4b4c', bumpHi: '7b7c7c', well: '15161a', bay: '55564c' };
const GRAY = { shell: 'a3a3a8', back: '919197', dish: '97979c', edge: 'c3c3c8', line: '6a6a70', fold: 'b0b0b6', gate: '8b8b90', gateIn: '55555a', post: '55555a', cap: '6b6b6c', capHi: '97979a', pad: PAD, small: '5a5b60', bump: '66676d', bumpHi: '97989e', well: '2b2d32', bay: '919197' };
const BLACK = { rim: '6d717b', shell: '393b41', back: '34363c', skin: '2e3035', edge: '666a73', line: '15161a', well: '0c0d0f', pad: '484b52', cross: '5d6068', mark: '9ba0a8', key: '565961', lamp: '5b5e67', bump: '3f4248' };
const WHITE = { rim: '9ba0a8', shell: 'f1f2f4', back: 'dfe1e5', skin: 'b9bbbf', edge: 'c3c6cc', line: '8f9299', well: '4a4d55', pad: 'b3b5b9', cross: 'cfd0d3', mark: '7b7e85', key: 'c6c7ca', lamp: '3f4248', bump: 'e2e4e8' };

/** The same model in another colour: `to` maps old colours to new ones. */
const recolour = (m, to) => ({ ...m, parts: m.parts.map((q) => (to[q.c] ? { ...q, c: to[q.c] } : q)) });
export { brawler, circle, clipped, cross, dense, disc, even, facing, flat, F, gem, GRAY, handle, height, hill, inset, lead, leans, lighter, oblong, pill, pose, plug64, range, recolour, screw, seam, shells, stick, trigger, USB, wing };

/** The USB BrawlerGen, all black: glossy fields, grey caps. */
const COAL = { '9aa28a': '303238', '8a927b': '2a2c31', bcc4ac: '5d6068', '646b56': '121316', '3f4ff2': '24262b', '23265c': '121316', '8b95ff': '4a4d55', '93a4cc': '6d717b', '55586a': '1b1c20', '44464d': '4a4d55' };

const R = (id) => `g-retrofighters-${id}`;
const MODELS = {
  [R('brawlergensegr')]: brawlerGen(), 'g-videogamesnewyork-a-bgen-bpms': recolour(brawlerGen({ usb: true, pills: '5d6068' }), COAL),
  [R('brawler64clregv2')]: brawler(GREEN, { wired: true }), [R('brawler64wxg')]: brawler(GREEN, { wired: false }), [R('brawler64wsm')]: brawler(SMOKE, { wired: false }), [R('brawler64wgr')]: brawler(GRAY, { wired: false }),
  [R('bladegcor')]: blade(), [R('d6dreawrlsbk')]: six(BLACK), [R('d6dreawrlswt')]: six(WHITE), [R('huntr360wlwt')]: hunter(),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
