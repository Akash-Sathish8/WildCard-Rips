/** Controllers, mice, keyboards, pads and other gear. Proportions and colours by eye from the makers' pages; no picture is used. */
import { Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, hull, ring, rounded, star, tube, turn } from '../kit.mjs';

const { abs, cos, sin, PI, min, max, sign } = Math;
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

/* ---------- Mice. Nose to +z, so the thumb's side is +x. 1 = 100 mm. ---------- */
const SMALL = [
  [-0.594, 0.012, 0.14, 0.152, 2], [-0.583, 0.09, 0.115, 0.178, 2], [-0.55, 0.17, 0.06, 0.235, 2.2], [-0.48, 0.235, 0.015, 0.295, 2.4], [-0.35, 0.29, 0, 0.352, 2.6], [-0.18, 0.31, 0, 0.382, 2.8],
  [0, 0.306, 0, 0.374, 3], [0.18, 0.292, 0, 0.332, 3.2], [0.34, 0.27, 0, 0.274, 3.4], [0.47, 0.25, 0.012, 0.217, 3.6], [0.535, 0.17, 0.05, 0.185, 3.4], [0.578, 0.07, 0.085, 0.165, 3], [0.59, 0.012, 0.115, 0.14, 2.4],
];
const cable = (c, tip, y = 0.1, z = 0.56) => [
  tube([[0, y, z], [0, y - 0.01, z + 0.12]], [0.03, 0.022], tip, { f: 'rubber' }),
  tube([[0, y - 0.005, z + 0.08], [0, y - 0.03, z + 0.2], [-0.05, 0.03, z + 0.34], [-0.24, 0.022, z + 0.42], [-0.46, 0.022, z + 0.34], [-0.56, 0.022, z + 0.16]], [0.018, 0.018], c, { f: 'rubber' }),
];

function g203() {
  const B = SMALL, c = 'a3abdd', line = '6d74ab', dark = '3a1c52';
  // The strip of light: from the thumb round the tail and back.
  const way = [[0.262, 0.0], [0.262, -0.12], [0.25, -0.26], [0.225, -0.4], [0.19, -0.5]];
  const right = way.map(([y, z]) => [sideAt(B, 1, y, z), y, z]);
  const back = [[0.13, 0.168, -0.562], [0, 0.155, -0.586], [-0.13, 0.168, -0.562]];
  const round = [...right, ...back, ...right.map(([x, y, z]) => [-x, y, z]).reverse()];
  const hues = ['f0503c', 'f58a2e', 'f7c12c', 'efe13a', 'b9e04a', '6fd672', '48cfa8', '46b6e6', '5b86ea', '8a6ae0', 'c45fd0', 'f0503c'];
  return {
    parts: [
      hull(B, c, { f: 'satin' }),
      strip(B, { z: [-0.02, 0.575], w: 0.05, up: 0.007 }, dark, { f: 'gloss' }),
      strip(B, { z: [0.16, 0.42], w: 0.034, up: 0.0095 }, '140a1e', { f: 'matte' }),
      wheel(0.222, 0.29, 0.112, 0.05, '4d2a69', { j: 0 }),
      strip(B, { z: [0.015, 0.12], w: 0.03, up: 0.024 }, '54307a', { f: 'gloss' }),
      over(B, 1, [[0.045, 0.15], [0.16, 0.12], [0.285, 0.055]], [[0.268, 0.2], [0.21, 0.36], [0.17, 0.47]], line, 0.006, { m: 1 }),
      flank(B, 1, { z: [0.045, 0.235], y: [0.236, 0.205], h: 0.022, out: 0.014 }, 'aab2e2', { f: 'satin', j: 1 }),
      flank(B, 1, { z: [-0.17, 0.03], y: [0.232, 0.238], h: 0.022, out: 0.014 }, 'aab2e2', { f: 'satin', j: 2 }),
      ...range(round.length - 1, (i) => tube([round[i], [0, 1, 2].map((k) => mix(round[i][k], round[i + 1][k], 0.5)), round[i + 1]], [0.013, 0.013], hues[i], { f: 'glow' })),
      ...cable('eef0f4', 'dfe2ea', 0.105),
      ...feet('f4f5f8', [[0.09, 0.3, 0.1, 0.05], [-0.09, 0.3, 0.1, 0.05], [0.1, -0.3, 0.05, 0.12], [-0.1, -0.3, 0.05, 0.12]]),
    ],
    joints: [roll(0.222, 0.29), press(1), press(1)],
    view: [-0.75, 0.62],
  };
}

function g305() {
  const B = SMALL.map(([z, a, f, t, n]) => [z, a, f, t + (z < -0.2 ? 0.008 : 0), n]), c = 'f1f3f6', line = '9aa0a8';
  return {
    parts: [
      hull(B, c, { f: 'satin' }),
      strip(B, { z: [-0.03, 0.578], w: 0.05, up: 0.007 }, '141518', { f: 'gloss' }),
      strip(B, { z: [0.15, 0.42], w: 0.036, up: 0.0095 }, '050506', { f: 'matte' }),
      wheel(0.222, 0.29, 0.116, 0.054, '232428', { j: 0 }),
      strip(B, { z: [0.0, 0.1], w: 0.028, up: 0.022, e: 3 }, '2c2e33', { f: 'gloss' }),
      blob([0.009, 0.006, 0.009], '34c3f2', [0, topAt(B, 0, 0.125) + 0.009, 0.125], { f: 'glow' }),
      over(B, 1, [[0.045, 0.14], [0.16, 0.11], [0.285, 0.045]], [[0.268, 0.2], [0.21, 0.36], [0.17, 0.47]], line, 0.0065, { m: 1 }),
      flank(B, 1, { z: [0.05, 0.235], y: [0.236, 0.21], h: 0.024, out: 0.017 }, 'fafbfc', { f: 'gloss', j: 1 }),
      flank(B, 1, { z: [-0.16, 0.032], y: [0.23, 0.238], h: 0.024, out: 0.017 }, 'fafbfc', { f: 'gloss', j: 2 }),
      ...feet('17181b', [[0.09, 0.3, 0.1, 0.05], [-0.09, 0.3, 0.1, 0.05], [0.1, -0.3, 0.05, 0.12], [-0.1, -0.3, 0.05, 0.12]]),
    ],
    joints: [roll(0.222, 0.29), press(1), press(1)],
    view: [-0.75, 0.62],
  };
}

function g305xs() {
  // Lower at the nose, its buttons stop short of the body below them.
  const B = SMALL.map(([z, a, f, t, n]) => [z, a, f, t, n]), c = '1f2023', line = '050506';
  return {
    parts: [
      hull(B, c, { f: 'matte' }),
      seam(B, [[0, 0.44], [0, 0.55]], line, 0.007),
      strip(B, { z: [-0.03, 0.465], w: 0.064, up: 0.006, e: 5 }, '0c0d0f', { f: 'satin' }),
      strip(B, { z: [-0.008, 0.15], w: 0.044, up: 0.012, e: 5 }, '35c9ee', { f: 'glow' }),
      strip(B, { z: [0.1, 0.19], w: 0.0445, up: 0.0135, e: 5 }, '6f7a80', { f: 'satin' }),
      wheel(0.232, 0.31, 0.108, 0.056, '141517', { j: 0 }),
      strip(B, { z: [0.105, 0.172], w: 0.024, up: 0.026, e: 3 }, '17181b', { f: 'satin' }),
      over(B, 1, [[0.066, 0.13], [0.16, 0.1], [0.285, 0.02]], [[0.255, 0.2], [0.19, 0.36], [0.145, 0.5]], line, 0.006, { m: 1 }),
      flank(B, 1, { z: [0.045, 0.21], y: [0.232, 0.208], h: 0.023, out: 0.015 }, '2a2b2f', { f: 'satin', j: 1 }),
      flank(B, 1, { z: [-0.15, 0.03], y: [0.232, 0.234], h: 0.023, out: 0.015 }, '2a2b2f', { f: 'satin', j: 2 }),
      // Its charging port, in the nose.
      box([0.13, 0.05, 0.05, 0.02], '0a0a0b', [0, 0.095, 0.56], { f: 'matte' }), box([0.08, 0.022, 0.02, 0.009], '6b6e74', [0, 0.095, 0.581], { f: 'metal' }),
      ...feet('e9ebee', [[0, 0.34, 0.24, 0.05], [0, -0.33, 0.24, 0.07]]),
    ],
    joints: [roll(0.232, 0.31), press(1), press(1)],
    view: [-0.75, 0.62],
  };
}

function g305x() {
  const B = SMALL.map(([z, a, f, t, n]) => [z, a, f, t, n]), c = 'efaabb', line = 'a8566b', rose = 'd1506c';
  return {
    parts: [
      hull(B, c, { f: 'satin' }),
      // A channel in the same pink, drawn by its two lines.
      strip(B, { z: [-0.05, 0.575], w: 0.05, up: 0.004 }, 'eaa0b3', { f: 'satin' }),
      seam(B, [[0.049, 0.56], [0.05, 0.3], [0.05, 0.03], [0.034, -0.035], [0, -0.052]], line, 0.0055, { m: 1 }),
      strip(B, { z: [0.17, 0.44], w: 0.036, up: 0.0075 }, '7e2c40', { f: 'matte' }),
      wheel(0.222, 0.305, 0.112, 0.056, rose, { j: 0 }),
      strip(B, { z: [0.06, 0.135], w: 0.026, up: 0.024, e: 3.4 }, rose, { f: 'gloss' }),
      blob([0.008, 0.006, 0.008], '56d6e8', [0, topAt(B, 0, 0.02) + 0.005, 0.02], { f: 'glow' }),
      over(B, 1, [[0.05, 0.13], [0.16, 0.1], [0.285, 0.035]], [[0.268, 0.2], [0.21, 0.36], [0.17, 0.47]], line, 0.0055, { m: 1 }),
      flank(B, 1, { z: [0.045, 0.23], y: [0.234, 0.206], h: 0.023, out: 0.015 }, 'f4b4c4', { f: 'satin', j: 1 }),
      flank(B, 1, { z: [-0.16, 0.028], y: [0.23, 0.236], h: 0.023, out: 0.015 }, 'f4b4c4', { f: 'satin', j: 2 }),
      ...feet('f8e9ed', [[0.09, 0.3, 0.1, 0.05], [-0.09, 0.3, 0.1, 0.05], [0.1, -0.3, 0.05, 0.12], [-0.1, -0.3, 0.05, 0.12]]),
    ],
    joints: [roll(0.222, 0.305), press(1), press(1)],
    view: [-0.75, 0.62],
  };
}

function g309() {
  const white = 'f2f3f5', smoke = '8d9196';
  // The main shell, high at the palm, and the smoky chassis it sits on.
  const B = [
    [-0.61, 0.03, 0.06, 0.08, 2.6], [-0.596, 0.12, 0.05, 0.1, 2.6], [-0.56, 0.19, 0.05, 0.155, 2.6], [-0.46, 0.255, 0.05, 0.245, 2.6], [-0.32, 0.3, 0.03, 0.33, 2.7], [-0.16, 0.318, 0.015, 0.378, 2.8], [-0.06, 0.318, 0.01, 0.386, 3],
    [0.02, 0.314, 0.01, 0.34, 3.2], [0.12, 0.305, 0.015, 0.29, 3.4], [0.3, 0.262, 0.05, 0.215, 3.4], [0.45, 0.215, 0.09, 0.155, 3.4], [0.52, 0.13, 0.1, 0.14, 3.2],
  ];
  const P = [
    [-0.055, 0.07, 0.27, 0.335, 3.4], [-0.03, 0.17, 0.25, 0.345, 3.6], [0.03, 0.245, 0.22, 0.345, 3.8], [0.15, 0.27, 0.19, 0.32, 3.8], [0.32, 0.268, 0.14, 0.265, 3.8], [0.46, 0.248, 0.1, 0.212, 3.8], [0.55, 0.14, 0.11, 0.176, 3.6], [0.6, 0.025, 0.125, 0.155, 3],
  ];
  return {
    parts: [
      hull([[-0.606, 0.05, 0.03, 0.07, 3], [-0.594, 0.13, 0.015, 0.085, 3.4], [-0.54, 0.205, 0, 0.09, 3.6], [-0.36, 0.276, 0, 0.09, 4], [0, 0.3, 0, 0.09, 4], [0.3, 0.27, 0, 0.17, 4], [0.47, 0.236, 0.012, 0.165, 4], [0.555, 0.13, 0.045, 0.15, 3.6], [0.588, 0.04, 0.08, 0.14, 3]], smoke, { f: 'gloss' }),
      hull(B, white, { f: 'satin' }),
      // The dark gap, then the plate with both buttons.
      hull(P.map(([z, a, f, t, n]) => [z < 0.02 ? z - 0.022 : z, a + 0.012, f, t - 0.026, n]), '55595e', { f: 'gloss' }),
      hull(P, 'f7f8fa', { f: 'satin' }),
      seam(P, [[0, -0.035], [0, 0.2], [0, 0.4], [0, 0.585]], '5d6167', 0.005),
      strip(P, { z: [0.215, 0.44], w: 0.046, up: 0.005, e: 4.5 }, '1b1c1f', { f: 'matte' }),
      wheel(0.212, 0.325, 0.1, 0.056, 'b9bdc4', { j: 0 }),
      strip(P, { z: [0.03, 0.165], w: 0.037, up: 0.006, e: 3 }, '2a2c30', { f: 'matte' }),
      strip(P, { z: [0.038, 0.157], w: 0.03, up: 0.013, e: 3 }, 'fafbfc', { f: 'gloss' }),
      blob([0.008, 0.008, 0.008], '58d977', [0, 0.352, -0.066], { f: 'glow' }),
      // The palm lifts off along these lines.
      seam(B, [[0.15, -0.1], [0.215, -0.24], [0.235, -0.4], [0.215, -0.5], [0.17, -0.57]], 'a9adb3', 0.0045, { m: 1 }),
      // Two thumb buttons in one dark outline.
      flank(B, 1, { z: [-0.165, 0.225], y: [0.236, 0.186], h: 0.036, out: 0.007 }, '1b1c1f', { f: 'matte' }),
      flank(B, 1, { z: [0.045, 0.214], y: [0.213, 0.189], h: 0.026, out: 0.02 }, 'fafbfc', { f: 'satin', j: 1 }),
      flank(B, 1, { z: [-0.154, 0.035], y: [0.232, 0.212], h: 0.026, out: 0.02 }, 'fafbfc', { f: 'satin', j: 2 }),
      ...feet('eceef1', [[0, 0.3, 0.2, 0.05], [0, -0.4, 0.2, 0.05]]), cyl([0.17, 0.17, 0.012, 0.004], '6d7177', [0, 0.001, -0.24]),
    ],
    joints: [roll(0.212, 0.325), press(1), press(1)],
    view: [-0.75, 0.62],
  };
}

function g502x() {
  const B = [
    [-0.655, 0.12, 0.07, 0.15, 2.4, -0.04], [-0.6, 0.22, 0.03, 0.235, 2.6, -0.04], [-0.46, 0.29, 0, 0.33, 2.8, -0.04], [-0.26, 0.315, 0, 0.398, 3, -0.03], [-0.05, 0.325, 0, 0.408, 3, -0.02],
    [0.16, 0.315, 0, 0.365, 3.2, -0.01], [0.36, 0.29, 0, 0.29, 3.4, -0.01], [0.52, 0.262, 0.015, 0.215, 3.6, -0.015], [0.61, 0.17, 0.04, 0.165, 3.4, -0.01], [0.65, 0.09, 0.06, 0.14, 3, 0],
  ];
  const c = '1d1e21', line = '040405', gl = '34363b';
  const cup = [[-0.685, 0.02, 0.09, 0.115, 2.2, -0.04], [-0.67, 0.13, 0.05, 0.15, 2.4, -0.04], [-0.62, 0.23, 0.02, 0.24, 2.6, -0.04], [-0.48, 0.302, 0, 0.34, 2.8, -0.04], [-0.33, 0.322, 0.02, 0.392, 3, -0.035], [-0.29, 0.31, 0.04, 0.392, 3, -0.03]];
  return {
    parts: [
      hull(B, c, { f: 'satin' }),
      // The cup at the back: a shell of its own with a lip.
      hull(cup, '25262a', { f: 'satin' }),
      seam(B, [[0.25, -0.24], [0.12, -0.285], [-0.05, -0.3], [-0.2, -0.29], [-0.3, -0.25]], '34363a', 0.016),
      // The spine: wheel, two buttons behind it, a green light at the nose.
      seam(B, [[0.055, 0.635], [0.06, 0.4], [0.062, 0.1], [0.055, 0.0], [-0.055, 0.0], [-0.062, 0.1], [-0.06, 0.4], [-0.05, 0.635]], line, 0.006),
      strip(B, { z: [0.205, 0.46], w: 0.045, up: 0.0055, e: 6 }, '08080a', { f: 'matte' }),
      wheel(0.252, 0.335, 0.112, 0.062, '3b3d42', { j: 0 }),
      strip(B, { z: [0.01, 0.19], w: 0.04, up: 0.005, e: 9 }, '0a0a0c', { f: 'matte' }),
      strip(B, { z: [0.105, 0.182], w: 0.032, up: 0.022, e: 6 }, '4a4c52', { f: 'gloss' }), strip(B, { z: [0.018, 0.095], w: 0.032, up: 0.022, e: 6 }, '4a4c52', { f: 'gloss' }),
      box([0.034, 0.012, 0.012, 0.004], '4be06a', [0.012, topAt(B, 0, 0.545) + 0.003, 0.545], { f: 'glow', r: [22, 0, 0] }),
      // The buttons' back edges, not quite level.
      seam(B, [[0.062, 0.06], [0.17, 0.04], [0.295, 0.0]], line, 0.006), over(B, -1, [[0.062, 0.1], [0.18, 0.09], [0.295, 0.12]], [[0.22, 0.32], [0.16, 0.5], [0.13, 0.6]], line),
      seam(B, [[0.215, 0.555], [0.235, 0.4], [0.245, 0.15], [0.245, 0.0]], line, 0.006),
      // Thumb's side: two long buttons by the index finger, two under the thumb, one ahead of it.
      flank(B, 1, { z: [0.3, 0.56], y: [0.222, 0.158], h: 0.024, out: 0.02 }, gl, { f: 'gloss' }), flank(B, 1, { z: [0.03, 0.285], y: [0.275, 0.226], h: 0.026, out: 0.02 }, gl, { f: 'gloss' }),
      flank(B, 1, { z: [-0.235, 0.0], y: [0.238, 0.222], h: 0.03, out: 0.03 }, '3c3e44', { f: 'gloss', j: 1 }), flank(B, 1, { z: [0.012, 0.18], y: [0.215, 0.185], h: 0.028, out: 0.03 }, '3c3e44', { f: 'gloss', j: 2 }),
      flank(B, 1, { z: [0.13, 0.255], y: [0.142, 0.118], h: 0.034, out: 0.05, deep: 0.09, e: 5 }, '46484e', { f: 'gloss' }),
      // The wing the thumb rests on, ribbed.
      hull([[-0.5, 0.05, 0, 0.1, 2.4, 0.16], [-0.4, 0.17, 0, 0.17, 2.4, 0.16], [-0.28, 0.255, 0, 0.21, 2.3, 0.16], [-0.12, 0.29, 0, 0.18, 2.3, 0.16], [0.04, 0.285, 0, 0.135, 2.4, 0.155], [0.13, 0.25, 0, 0.11, 2.5, 0.15], [0.17, 0.17, 0, 0.09, 2.6, 0.14], [0.18, 0.1, 0.01, 0.07, 2.6, 0.14]], '17181a', { f: 'rubber' }),
      ...cable('17181a', '232428', 0.095, 0.62),
      ...feet('eceef0', [[-0.01, 0.32, 0.24, 0.1], [-0.03, -0.36, 0.26, 0.14]]),
    ],
    joints: [roll(0.252, 0.335), press(1), press(1)],
    view: [-0.8, 0.6],
  };
}

function g703() {
  // Made for the right hand: fuller behind, a waist, wide shoulders, higher on the thumb's side.
  const B = [
    [-0.633, 0.015, 0.075, 0.09, 2.2], [-0.62, 0.11, 0.045, 0.125, 2.3], [-0.58, 0.2, 0.02, 0.2, 2.4], [-0.47, 0.29, 0, 0.31, 2.5], [-0.3, 0.337, 0, 0.402, 2.6, 0.004], [-0.1, 0.33, 0, 0.43, 2.7, 0.008], [0.08, 0.31, 0, 0.402, 2.9, 0.008],
    [0.25, 0.31, 0, 0.332, 3.1, 0.004], [0.4, 0.322, 0, 0.258, 3.3], [0.51, 0.29, 0.02, 0.205, 3.4], [0.575, 0.22, 0.05, 0.172, 3.2], [0.605, 0.13, 0.075, 0.152, 3], [0.615, 0.03, 0.1, 0.13, 2.6],
  ];
  const line = '040405';
  return {
    parts: [
      hull(B, '1b1c1f', { f: 'matte' }),
      // The open channel at the nose and the bridge down to the button behind the wheel.
      strip(B, { z: [0.05, 0.612], w: 0.058, up: 0.004, e: 12 }, '08080a', { f: 'gloss' }),
      wheel(0.238, 0.36, 0.118, 0.066, '2a2b2f', { j: 0 }),
      { ...ring([0.1175, 0.005], '48b9f2', [0, 0.238, 0.36], { r: [0, 90, 0], f: 'glow' }), j: 0 },
      strip(B, { z: [0.09, 0.215], w: 0.034, up: 0.03, e: 3 }, '3a3c41', { f: 'gloss' }),
      strip(B, { z: [0.47, 0.6], w: 0.046, up: 0.01, e: 8 }, '26272b', { f: 'satin' }),
      over(B, 1, [[0.06, 0.6], [0.06, 0.35], [0.055, 0.1], [0.12, 0.06], [0.22, 0.075], [0.285, 0.11]], [[0.26, 0.3], [0.2, 0.45], [0.16, 0.56]], line), over(B, -1, [[0.06, 0.6], [0.06, 0.35], [0.055, 0.1], [0.12, 0.06], [0.22, 0.075], [0.285, 0.11]], [[0.26, 0.3], [0.2, 0.45], [0.16, 0.56]], line),
      // Glossy flanks; on the thumb's side two buttons in an almond.
      flank(B, 1, { z: [-0.2, 0.3], y: [0.262, 0.2], h: 0.05, out: 0.008, e: 2.4 }, '050506', { f: 'gloss' }),
      flank(B, 1, { z: [0.055, 0.27], y: [0.235, 0.21], h: 0.031, out: 0.026, e: 3 }, '3a3c42', { f: 'gloss', j: 1 }), flank(B, 1, { z: [-0.17, 0.04], y: [0.262, 0.24], h: 0.031, out: 0.026, e: 3 }, '3a3c42', { f: 'gloss', j: 2 }),
      // A rubber hold along each side below.
      flank(B, 1, { z: [-0.42, 0.42], y: [0.11, 0.1], h: 0.06, out: 0.006, e: 4 }, '111214', { f: 'rubber', m: 1 }),
      box([0.075, 0.036, 0.03, 0.012], '3c3e43', [0, 0.1, 0.606], { f: 'metal' }),
      ...feet('17181b', [[0, 0.36, 0.26, 0.05], [0, -0.4, 0.26, 0.05]]), cyl([0.17, 0.17, 0.012, 0.004], '26282c', [0, 0.001, -0.22]),
    ],
    joints: [roll(0.238, 0.36), press(1), press(1)],
    view: [-0.75, 0.6],
  };
}

const mice = {
  'g-logitech-910-005851': g203(), 'g-logitech-910-005289': g305(), 'g-logitech-910-007737': g305xs(), 'g-logitech-910-007915': g305x(),
  'g-logitech-910-007205': g309(), 'g-logitech-910-006136': g502x(), 'g-logitech-910-005638': g703(),
};

/* ---------- Keyboards. 1 = 100 mm; a key's pitch is 19.05 mm. The rows run away from the viewer. ---------- */
const U = 0.1905;
const sum = (list) => list.reduce((a, b) => a + b, 0);
/** Places [width in keys, …] from `x`; a negative width is a gap. */
const row = (list, x, z) => list.flatMap((w, i) => (w < 0 ? [] : [[x + (sum(list.slice(0, i).map(abs)) + w / 2) * U, z, w, 1]]));
const MAIN = [
  [1, ...range(12, () => 1), 2], [1.5, ...range(12, () => 1), 1.5], [1.75, ...range(11, () => 1), 2.25], [2.25, ...range(10, () => 1), 2.75], [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25],
];
const FKEYS = [1, -1, 1, 1, 1, 1, -0.5, 1, 1, 1, 1, -0.5, 1, 1, 1, 1];
/** Every key's middle, size in keys, and which row it is in (0 is the top one). `gap`: between the F row and the rest. */
function layout({ x, z, gap, fn, nav, pad }) {
  const main = z + (1 + gap) * U, nx = x + 15.25 * U, px = x + 18.5 * U;
  return [
    ...row(FKEYS, x, z).map((k) => [...k, 0]), ...(fn ? row([1, 1, 1], nx, z).map((k) => [...k, 0]) : []),
    ...MAIN.flatMap((r, i) => row(r, x, main + i * U).map((k) => [...k, i + 1])),
    ...(nav ? [[0, 1], [1, 2]].flatMap(([i, n]) => row([1, 1, 1], nx, main + i * U).map((k) => [...k, n])) : []),
    ...row([-1, 1], nx, main + 3 * U).map((k) => [...k, 4]), ...row([1, 1, 1], nx, main + 4 * U).map((k) => [...k, 5]),
    ...(pad ? [
      ...row([1, 1, 1, 1], px, main).map((k) => [...k, 1]), ...[1, 2, 3].flatMap((i) => row([1, 1, 1], px, main + i * U).map((k) => [...k, i + 1])), ...row([2, 1], px, main + 4 * U).map((k) => [...k, 5]),
      [px + 3.5 * U, main + 1.5 * U, 1, 2, 2.5], [px + 3.5 * U, main + 3.5 * U, 1, 2, 4.5],
    ] : []),
  ];
}
/** The caps: each its own block, leaning as its row does. */
const caps = (keys, { y, h, lean, c, f = 'satin', side = 0.024 }) => keys.map(([x, z, w, d, r]) => box([w * U - side, h, d * U - side, 0.02], c, [x, y[Math.round(r)], z], { r: [lean[Math.round(r)], 0, 0], f }));
const cord = (x, y, z, c = '141517') => [
  tube([[x, y, z], [x, y - 0.005, z - 0.13]], [0.036, 0.026], c, { f: 'rubber' }),
  tube([[x, y, z - 0.1], [x + 0.01, y - 0.03, z - 0.26], [x + 0.12, 0.025, z - 0.44], [x + 0.42, 0.025, z - 0.52], [x + 0.75, 0.025, z - 0.45]], [0.021, 0.021], c, { f: 'rubber' }),
];

function g213() {
  // One long slope from the back edge to the end of its built-in palm rest.
  const x0 = -2.15, z0 = -0.72, keys = layout({ x: x0, z: z0, gap: 0.3, fn: true, nav: true, pad: true });
  const slab = (pts, d, c, at, o) => cut(pts, d, c, at, { r: [0, 90, 0], ...o });
  const zones = [['2f7df0', 4.6], ['7a45e0', 4.4], ['e0408a', 4.6], ['f0a52e', 4.4], ['3ccf6a', 4.6]];
  const wide = 22.6 / sum(zones.map(([, w]) => w));
  let at = x0 - 0.02;
  const top = [
    ...caps(keys, { y: [0.325, 0.31, 0.3, 0.295, 0.293, 0.293], h: 0.085, lean: [4, 3, 1, 0, -2, -4], c: '1b1c1f', side: 0.03 }),
    // Light in five zones between the keys.
    ...zones.map(([c, w]) => { const l = w * wide * U; at += l; return box([l, 0.02, 1.27, 0.004], c, [at - l / 2, 0.245, z0 + 0.53], { f: 'glow' }); }),
    // Black where there are no keys.
    ...[[1.5, 0, 0.92, 1.1], [6.25, 0, 0.42, 1.1], [10.75, 0, 0.42, 1.1], [16.75, 3.3, 3.05, 1.02], [15.7, 4.3, 1.02, 1.0], [17.8, 4.3, 1.02, 1.0], [15.13, 2.5, 0.16, 6.6], [18.37, 2.5, 0.16, 6.6], [11.25, 0.68, 22.6, 0.2]].map(([x, z, w, d]) => box([w * U, 0.05, d * U, 0.01], '131416', [x0 + x * U, 0.245, z0 + z * U], { f: 'matte' })),
    ...[0.32, 0.52, 0.71, 0.9].map((x) => box([0.03, 0.012, 0.03, 0.005], 'eef2f6', [x, 0.292, -0.93], { f: 'glow' })),
    // Game mode, lights, mute, volume; then four keys for music.
    ...[1.14, 1.52, 1.97].map((x) => cyl([0.045, 0.05, 0.03, 0.008], '2c2d31', [x, 0.297, -0.93], { f: 'gloss' })),
    box([0.3, 0.03, 0.09, 0.03], '2c2d31', [2.12 - 0.02 + 0.02, 0.297, -0.93], { f: 'gloss' }),
    ...range(4, (i) => box([0.155, 0.034, 0.1, 0.045], '26272b', [x0 + (19 + i) * U, 0.297, z0], { f: 'gloss' })),
  ];
  return {
    parts: [
      // Its side is a long wedge; the rest falls away to the front.
      slab([[1.03, 0.19], [-0.46, 0.21], [-1.09, 0.03], [-1.09, 0.0], [0.95, 0.0], [1.06, 0.08]], 4.52, '141517', [0, 0.05, 0], { e: 0.03, f: 'satin' }),
      box([4.5, 0.08, 0.17, 0.02], '17181b', [0, 0.245, -0.94], { f: 'satin' }),
      box([0.06, 0.08, 1.5, 0.02], '17181b', [-2.225, 0.245, -0.2], { f: 'satin' }), box([0.06, 0.08, 1.5, 0.02], '17181b', [2.225, 0.245, -0.2], { f: 'satin' }),
      box([4.5, 0.05, 0.07, 0.02], '1c1d20', [0, 0.25, 0.555], { f: 'satin' }),
      slab([[-0.56, 0.0], [-0.56, 0.035], [-1.06, -0.115], [-1.06, -0.15]], 4.44, '202125', [0, 0.236, 0], { e: 0.012, f: 'matte' }),
      ...top.map((q) => q),
      ...cord(1.1, 0.16, -1.05),
      ...[-1.7, 1.7].map((x) => box([0.42, 0.06, 0.1, 0.02], '0d0e10', [x, 0.03, -0.9])),
    ],
    view: [-0.42, 0.72],
  };
}

function g413(tkl) {
  const W = tkl ? 3.55 : 4.355, x0 = -W / 2 + 0.065, z0 = -0.51, keys = layout({ x: x0, z: z0, gap: 0.12, fn: !tkl, nav: true, pad: !tkl });
  const logo = W / 2;
  const deck = [
    // A slim black tray with a brushed plate on it; the keys stand clear of the plate, lit white from below.
    box([W, 0.15, 1.27, 0.045], '131416', [0, 0.115, 0], { f: 'matte' }),
    box([W - 0.012, 0.024, 1.258, 0.01], '26282c', [0, 0.196, 0], { f: 'metal' }),
    ...range(6, (i) => {
      const z = z0 + (i ? (i + 0.12) * U : 0), runs = [[0.4, 14.2], ...(i < 3 && (i || !tkl) ? [[15.6, 2.3]] : i === 5 ? [[15.6, 2.3]] : []), ...(i && !tkl ? [[18.8, 3.4]] : [])];
      return runs.map(([a, w]) => box([w * U, 0.012, 0.03, 0.004], 'b4bfce', [x0 + (a + w / 2) * U, 0.21, z], { f: 'glow' }));
    }).flat(),
    ...caps(keys, { y: [0.315, 0.308, 0.295, 0.29, 0.294, 0.302], h: 0.12, lean: [9, 6, 2, 0, -4, -7], c: tkl ? '232529' : '26282c', side: tkl ? 0.03 : 0.026 }),
    ...(tkl ? [0, 1] : [0, 1, 2]).map((i) => box([0.075, 0.01, 0.014, 0.004], i ? '4a4d53' : 'f2f5fa', [logo - (tkl ? 0.42 : 0.7) + i * 0.12, 0.212, z0 - 0.01], { f: i ? 'satin' : 'glow' })),
  ];
  return {
    parts: [
      ...pose(deck, [5.5, 0, 0], [0, 0.055, 0]),
      ...(tkl ? [-1.35, 1.35] : [-1.75, 1.75]).flatMap((x) => [box([0.4, 0.14, 0.12, 0.02], '0d0e10', [x, 0.07, -0.5]), box([0.4, 0.05, 0.08, 0.015], '0d0e10', [x, 0.025, 0.55])]),
      ...cord(tkl ? 1.12 : 1.35, 0.19, -0.6),
    ],
    view: [-0.42, 0.72],
  };
}

/* ---------- Mouse pads. 1 = 100 mm, their true thickness, one corner lifting. ---------- */
/** A mat: `w` by `d`, `t` thick, round corners `r`; its near right corner curls up from `L` in, to `rise`. */
export function mat({ w, d, t, r, L, rise, power = 2.1, top = '26272e', base = '17181b', skin = 0.35, f = 'cloth', flip }) {
  const [X, Z] = [w / 2, d / 2];
  const s = L * Math.SQRT1_2, diag = [X - L / 2, Z - L / 2];
  // Seen from above, y of the outline is -z.
  const flat = rounded([[-X, -Z, r], [X - L, -Z], [X, -Z + L], [X, Z, r], [-X, Z, r]]);
  const under = t * (1 - skin), over = t * skin;
  // The corner, along its own diagonal: as wide as what is left of it, rising more and more.
  const tip = s - r * (Math.SQRT2 - 1);
  // In the round tip the width follows the arc.
  const c = s - r * Math.SQRT2, bend = c + r * Math.SQRT1_2;
  const along = [...range(13, (i) => -0.004 + (i / 12) * (bend + 0.004)), ...range(6, (i) => c + r * sin(PI / 4 + ((i + 1) / 6) * (PI / 4)))];
  const rows = (lo, hi) => along.map((z) => {
    const u = max(0, z / tip), a = z > bend ? max(0, r * r - (z - c) ** 2) ** 0.5 : s - z;
    const y = rise * u ** power, slope = (rise * power * u ** (power - 1)) / tip, k = min(1.9, (1 + slope * slope) ** 0.5);
    return [z, max(0.012, a), y + lo * k, y + hi * k, 14];
  });
  const lift = (lo, hi, c, o) => ({ ...hull(rows(lo, hi), c, o), at: [diag[0], 0, diag[1]], r: [0, 45, 0] });
  const all = [
    { ...cut(flat, under, base, [0, under / 2, 0], { e: under * 0.3, f: 'rubber' }), r: [-90, 0, 0] },
    { ...cut(flat, over + 0.002, top, [0, under + over / 2, 0], { e: over * 0.45, f }), r: [-90, 0, 0] },
    lift(0, under, base, { f: 'rubber' }), lift(under - 0.001, t, top, { f }),
  ];
  return flip ? pose(all.map(twin), [0, 0, 0]) : all;
}
/** The long one, its left end still rolled up. */
function longMat() {
  const [X, Z, t] = [4.5, 2.0, 0.034], from = -2.9, R = 0.4;
  const coil = (a, b) => {
    const at = (k, i) => { const g = (i / 70) * 2.9 * PI, q = R - (g / (2 * PI)) * 0.062; return [from - (q - k) * sin(g), R - (q - k) * cos(g)]; };
    return [...range(71, (i) => at(a, i)), ...range(71, (i) => at(b, 70 - i))];
  };
  const flat = rounded([[from - 0.02, -Z], [X, -Z, 0.12], [X, Z, 0.12], [from - 0.02, Z]]);
  return [
    { ...cut(flat, 0.022, '0b0b0d', [0, 0.011, 0], { e: 0.006, f: 'rubber' }), r: [-90, 0, 0] }, { ...cut(flat, 0.014, '26272e', [0, 0.027, 0], { e: 0.005, f: 'cloth' }), r: [-90, 0, 0] },
    cut(coil(0, 0.022), 2 * Z, '17181b', [0, 0, 0], { e: 0.003, f: 'rubber' }), cut(coil(0.02, t), 2 * Z - 0.004, '26272e', [0, 0, 0], { e: 0.003, f: 'cloth' }),
  ];
}
/** Six millimetres of foam, its edge stitched all round below the surface, and a cloth tag at the side. */
function proMat() {
  const parts = mat({ w: 4.6, d: 4.0, t: 0.064, r: 0.24, L: 1.6, rise: 0.5, top: '272724', base: '17181b', skin: 0.3, flip: 1 });
  const thread = (a, b, side) => { const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05); return range(2 * n, (i) => { const u = i / (2 * n), k = i % 2 ? 0.014 : 0.004; return [mix(a[0], b[0], u) + side[0] * k, mix(a[1], b[1], u) + side[1] * k]; }); };
  const [X, Z] = [2.3, 2.0];
  const hem = [...thread([-X + 0.24, Z], [X - 0.24, Z], [0, 1]), ...thread([X, Z - 0.24], [X, -Z + 0.24], [1, 0]), ...thread([X - 0.24, -Z], [-X + 1.6, -Z], [0, -1]), [-X + 1.6, 0], [-X + 1.2, 0], ...thread([-X, -Z + 1.6], [-X, Z - 0.24], [-1, 0])];
  return [...parts, { ...cut(hem, 0.03, '4a4a45', [0, 0.027, 0], { e: 0.005, f: 'matte' }), r: [-90, 0, 0] }, box([0.17, 0.022, 0.2, 0.008], '08080a', [2.35, 0.036, -1.35], { f: 'satin' }), box([0.05, 0.024, 0.05, 0.01], 'c9ccd2', [2.385, 0.037, -1.35], { f: 'satin' })];
}
const FLAT = [-0.4, 0.88];
const pads = {
  // 340 by 280 by 1 mm: the thin one, its corner turning up furthest.
  'g-logitech-943-000783': { parts: mat({ w: 3.4, d: 2.8, t: 0.018, r: 0.12, L: 1.6, rise: 0.75, power: 2.3, flip: 1 }), view: FLAT },
  // 340 by 280 by 3 mm, hard: a smooth sheet on a rubber foot, hardly bending.
  'g-logitech-943-000790': { parts: mat({ w: 3.4, d: 2.8, t: 0.036, r: 0.14, L: 1.1, rise: 0.1, power: 1.8, top: '1b1c21', base: '08080a', skin: 0.45, f: 'satin', flip: 1 }), view: FLAT },
  'g-logitech-943-000797': { parts: mat({ w: 4.6, d: 4.0, t: 0.034, r: 0.1, L: 1.7, rise: 0.55, flip: 1 }), view: FLAT },
  'g-logitech-943-000804': { parts: mat({ w: 4.6, d: 4.0, t: 0.055, r: 0.13, L: 2.1, rise: 1.05, power: 2.4, skin: 0.25 }), view: FLAT },
  'g-logitech-943-000776': { parts: longMat(), view: [-0.4, 0.8] },
  'g-logitech-943-001617': { parts: proMat(), view: FLAT },
};
const keyboards = { 'g-logitech-920-008083': g213(), 'g-logitech-920-010433': g413(false), 'g-logitech-920-010442': g413(true) };


/* ---------- Controllers. Standing, face to +z. ---------- */
/** From where a thing is on its maker's front view (x right, y down) to the model. */
const front = (cx, foot, k) => (x, y) => [(x - cx) * k, (foot - y) * k];
/** Both halves of an even outline, given its right half from the top middle to the bottom middle. */
const even = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
const disc = (x, y, z, r, h, c, o) => cyl([r, r * 1.03, h, min(0.012, h / 3)], c, [x, y, z], { r: FACE, f: 'gloss', ...o });
const four = (x, y, z, r, gap, c, h = 0.05, o) => [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([a, b], i) => disc(x + a * gap, y + b * gap, z, r, h, Array.isArray(c) ? c[i] : c, o));
const cross = (x, y, z, size, w, h, c, o) => [box([size, w, h, 0.014], c, [x, y, z], { f: 'gloss', ...o }), box([w, size, h, 0.014], c, [x, y, z], { f: 'gloss', ...o })];
/** The fuller back of a handle: an egg, wide end up, leaning out by `tilt`. */
const palm = (x, y, z, half, wide, tilt, c, o) => blob([wide * 0.72, half, wide * 0.8, 2.3, 1.35, 1.3], c, [x, y, z], { r: [0, 0, tilt], m: 1, f: 'satin', ...o });
/** A thumb stick: its well, a collar, the post and a dished cap. `j`: the joint it leans with. */
const stick = (x, y, z, { r = 0.1, well = '0e0f11', collar, post = '131416', c = '232427', j, tall = 0.075, f = 'rubber' }) => [
  cyl([r * 1.28, r * 1.34, 0.024, 0.008], collar ?? well, [x, y, z + 0.004], { r: FACE, f: 'satin' }),
  cyl([r * 1.06, r * 1.06, 0.01, 0.003], well, [x, y, z + 0.018], { r: FACE, f: 'matte' }),
  { ...cyl([r * 0.52, r * 0.62, tall, 0.01], post, [x, y, z + tall / 2], { r: FACE }), j },
  { ...turn([[0, 0], [r * 0.86, 0, 0.012], [r * 0.93, 0.03, 0.012], [r * 0.72, 0.034, 0.008], [r * 0.56, 0.022], [0, 0.018]], c, [x, y, z + tall], { r: FACE, f }), j },
];
const lean = (x, y, z, label = 'Tilt the stick') => ({ label, at: [x, y, z], axis: [1, -0.5, 0], by: 16, press: 1 });

/** The pair of small controllers, each with its strap's bar on the inner edge and the cord looping up beside it. */
function joyPair({ h, w, d, bar, body, bars, tint, cord: cordC, ring: ringed, spots, second }) {
  const lift = 0.36, X = 0.17;
  const one = (s, j) => {
    // `s`: 1 is the right one. x runs from the inner edge outward.
    const at = (x) => s * (X + x), k = spots[s < 0 ? 'left' : 'right'], z = d / 2, full = w + bar, y = (v) => lift + h * v;
    const shell = rounded([[bar, 0], [full, 0, w * 0.82], [full, h, w * 0.82], [bar, h]].map(([a, b, r]) => [a, b, r]));
    const face = s < 0 ? twin(cut(shell, d, body[0], [X, lift, 0], { e: d * 0.27, f: 'matte' })) : cut(shell, d, body[1], [X, lift, 0], { e: d * 0.27, f: 'matte' });
    const c = ringed ? tint[s < 0 ? 0 : 1] : undefined, key = ringed ? '303237' : '26272b';
    const [sx, sy] = k.stick, [bx, by] = k.keys;
    const cordTop = lift + h * 0.93, cx = X + full + 0.24;
    return [
      face,
      box([bar + 0.01, h * 0.985, d * 0.78, 0.02], bars[s < 0 ? 0 : 1], [at(bar / 2 + 0.002), lift + h / 2, -d * 0.03], { f: 'satin' }),
      ...(second ? [
        // The bar's thicker ends, its lights, and the dark sockets top and bottom.
        ...[0.05, 0.95].map((v) => box([bar + 0.03, h * 0.075, d * 0.86, 0.022], bars[s < 0 ? 0 : 1], [at(bar / 2), y(v), -d * 0.02], { f: 'satin' })),
        ...range(4, (i) => box([0.008, 0.012, 0.012, 0.003], i ? '3c3f45' : 'a7f07e', [at(-0.003 + bar * 0.4), y(0.42 + i * 0.035), d * 0.37], { f: i ? 'satin' : 'glow' })),
        box([0.012, 0.13, 0.05, 0.005], '1a1b1e', [at(-0.002), y(0.33), -0.02]), box([0.012, 0.13, 0.05, 0.005], '1a1b1e', [at(-0.002), y(0.67), -0.02]),
      ] : [
        // The two buttons on the inner edge, and the lights between.
        ...[0.27, 0.74].map((v) => box([0.05, 0.13, 0.075, 0.016], '1d1e21', [at(-0.012), y(v), 0], { f: 'gloss' })),
        ...range(4, (i) => box([0.012, 0.014, 0.014, 0.004], i ? '6b6e75' : 'b4f080', [at(-0.003), y(0.45 + i * 0.035), 0], { f: i ? 'satin' : 'glow' })),
      ]),
      ...stick(at(sx), y(sy), z, { r: second ? 0.088 : 0.092, collar: c, c: '26272b', j }),
      ...four(at(bx), y(by), z + 0.008, second ? 0.036 : 0.033, second ? 0.066 : 0.064, key, 0.04),
      ...(s < 0 ? [box([0.07, 0.018, 0.03, 0.006], key, [at(k.mark[0]), y(k.mark[1]), z])] : cross(at(k.mark[0]), y(k.mark[1]), z, 0.075, 0.02, 0.03, key)),
      ...(s < 0 ? [box([0.06, 0.06, 0.03, 0.012], key, [at(k.low[0]), y(k.low[1]), z], { f: 'gloss' })] : [disc(at(k.low[0]), y(k.low[1]), z, 0.034, 0.03, key), ...(second ? [box([0.056, 0.056, 0.026, 0.012], key, [at(k.low[0]), y(k.low[1] - 0.1), z], { f: 'gloss' })] : [ring([0.036, 0.006], '55585f', [at(k.low[0]), y(k.low[1]), z + 0.006])])]),
      // The shoulder button over the outer corner, and the trigger behind it.
      tube([[at(bar + 0.06), lift + h - 0.004, -0.01], [at(full - w * 0.4), lift + h - 0.018, -0.01], [at(full - 0.055), lift + h - 0.1, -0.01], [at(full - 0.004), lift + h - 0.25, -0.01]], [0.032, 0.02], '2b2d32', { f: 'gloss' }),
      tube([[at(bar + 0.1), lift + h - 0.07, -d * 0.44], [at(full - w * 0.42), lift + h - 0.08, -d * 0.52], [at(full - 0.09), lift + h - 0.17, -d * 0.48]], [0.06, 0.05], '26282c', { f: 'gloss' }),
      disc(at(bar + w * 0.4), y(0.55), -z - 0.002, 0.03, 0.02, '1c1d20'), disc(at(bar + w * 0.35), y(0.12), -z, 0.016, 0.012, '0c0c0e'), disc(at(bar + w * 0.35), y(0.9), -z, 0.016, 0.012, '0c0c0e'),
      // The strap: out of the bar's end, round, through its lock, and a loop for the hand.
      tube([[at(bar / 2), lift + 0.03, -0.02], [at(bar / 2), lift - 0.07, -0.02]], [0.03, 0.022], '202226'),
      tube([[at(bar / 2 - 0.012), lift - 0.03, -0.02], [at(bar + 0.02), lift - 0.22, -0.02], [at(full * 0.62), 0.03, 0], [s * (cx - 0.1), 0.13, 0.01], [s * (cx - 0.028), lift + 0.15, 0], [s * (cx - 0.05), lift + 0.6 * h, 0], [s * (cx - 0.055), cordTop - 0.05, 0], [s * cx, cordTop + 0.015, 0],
        [s * (cx + 0.055), cordTop - 0.05, 0], [s * (cx + 0.05), lift + 0.6 * h, 0], [s * (cx + 0.028), lift + 0.15, 0], [s * (cx - 0.045), 0.095, 0.03], [at(full * 0.62), -0.012 + 0.03, 0.035], [at(bar + 0.0), lift - 0.24, 0.02], [at(bar / 2 + 0.012), lift - 0.04, -0.015]], [0.0145, 0.0145], cordC, { f: 'rubber' }),
      box([0.12, 0.13, 0.085, 0.03], '202226', [s * cx, lift + 0.2, 0], { f: 'satin' }),
      ...(second ? [box([0.15, 0.045, 0.05, 0.018], '202226', [s * cx, cordTop + 0.01, 0])] : []),
    ];
  };
  const [L, R] = [spots.left.stick, spots.right.stick];
  return {
    parts: [...one(-1, 0), ...one(1, 1)],
    joints: [lean(-(X + L[0]), lift + h * L[1], d / 2), lean(X + R[0], lift + h * R[1], d / 2)],
    view: [-0.3, 0.14],
  };
}
const joyCon = () => joyPair({
  h: 1.2, w: 0.38, d: 0.17, bar: 0.14, body: ['cdb0e6', 'a9e3b6'], bars: ['36383d', '36383d'], cord: '1a1b1e',
  spots: { left: { stick: [0.31, 0.75], keys: [0.31, 0.46], mark: [0.21, 0.9], low: [0.25, 0.26] }, right: { stick: [0.31, 0.47], keys: [0.31, 0.755], mark: [0.21, 0.9], low: [0.25, 0.27] } },
});
const joyCon2 = () => joyPair({
  h: 1.36, w: 0.4, d: 0.18, bar: 0.075, body: ['25272b', '25272b'], bars: ['3eaede', 'f2705a'], tint: ['3eaede', 'f2705a'], cord: '232428', ring: true, second: true,
  spots: { left: { stick: [0.28, 0.74], keys: [0.28, 0.49], mark: [0.16, 0.9], low: [0.2, 0.29] }, right: { stick: [0.26, 0.49], keys: [0.28, 0.735], mark: [0.15, 0.89], low: [0.2, 0.31] } },
});

function chargingGrip() {
  // A dark spine with rails down its sides; behind it, one smoky see-through shell makes both handles.
  const P = front(147, 792, 0.0098), smoke = '6c727a';
  const half = [[147, 690], [185, 689], [208, 697], [221, 722], [228, 758], [226, 782], [214, 790], [201, 784], [192, 765], [183, 738], [174, 722], [147, 719]].map(([x, y]) => P(x, y));
  const inner = [[147, 694], [184, 694], [204, 702], [216, 726], [222, 758], [220, 777], [213, 783], [204, 777], [197, 760], [188, 733], [177, 715], [147, 713]].map(([x, y]) => P(x, y));
  const [w, h] = [0.5, 1.29];
  return {
    parts: [
      box([w, h, 0.2, 0.03], '2a2c30', [0, h / 2, 0.08], { f: 'matte' }),
      box([w - 0.05, h - 0.05, 0.012, 0.005], '303236', [0, h / 2, 0.18], { f: 'satin' }),
      // The rails: a blue thread of colour on the left, a red one on the right, sockets for the controllers.
      box([0.012, h - 0.04, 0.1, 0.004], '2f6f8c', [-w / 2 - 0.002, h / 2, 0.09]), box([0.012, h - 0.04, 0.1, 0.004], '9a4a3e', [w / 2 + 0.002, h / 2, 0.09]),
      box([0.03, h * 0.86, 0.06, 0.01], '0b0c0d', [w / 2, h / 2, 0.09], { m: 1 }), box([0.024, 0.11, 0.045, 0.008], '3c3f45', [w / 2 + 0.012, h * 0.4, 0.09], { m: 1, f: 'metal' }),
      ...range(4, (i) => box([0.014, 0.016, 0.012, 0.004], i ? '4a4d53' : '9be36a', [w / 2 - 0.035, h * 0.52 - i * 0.045, 0.186], { m: 1, f: i ? 'satin' : 'glow' })),
      // The shell, and what shows through it.
      cut(even(half), 0.3, smoke, [0, 0, -0.09], { o: 1, e: 0.13, f: 'clear' }), cut(even(half), 0.26, smoke, [0, 0, -0.09], { o: 1, e: 0.11, f: 'clear' }), cut(even(inner), 0.2, smoke, [0, 0, -0.09], { o: 1, e: 0.08, f: 'clear' }),
      cut([[0.3, 0.86], [0.55, 0.88], [0.66, 0.76], [0.72, 0.5], [0.68, 0.48], [0.61, 0.72], [0.53, 0.81], [0.3, 0.8]], 0.05, '3a3d43', [0, 0, -0.1], { m: 1, f: 'satin' }),
      cyl([0.05, 0.05, 0.2, 0.01], '24262a', [0.655, 0.29, -0.09], { r: FACE, m: 1 }), cyl([0.038, 0.038, 0.2, 0.01], '24262a', [0.46, 0.86, -0.09], { r: FACE, m: 1 }),
      box([0.09, 0.26, 0.08, 0.02], '4a4e55', [0.6, 0.56, -0.1], { r: [0, 0, 16], m: 1 }),
      // The way in for the cable, the block behind, and its two extra buttons.
      box([0.62, 0.34, 0.16, 0.04], '232529', [0, 0.83, -0.08], { f: 'matte' }), box([0.13, 0.03, 0.05, 0.012], '050506', [0, h + 0.002, 0.08]),
      cyl([0.06, 0.06, 0.06, 0.02], '303338', [0.44, 0.7, -0.24], { r: FACE, m: 1 }),
      box([w - 0.06, 0.18, 0.02, 0.008], '35373c', [0, 1.14, -0.022]),
    ],
    view: [-0.35, 0.18],
  };
}

function joyGrip() {
  const P = front(150, 1133, 0.0056);
  const half = [[150, 951], [196, 950], [240, 954], [272, 980], [290, 1035], [294, 1092], [284, 1126], [262, 1133], [238, 1116], [222, 1070], [212, 1030], [196, 1015], [150, 1013]].map(([x, y]) => P(x, y));
  const inset = [[198, 970], [236, 966], [262, 988], [280, 1036], [285, 1086], [276, 1112], [260, 1116], [244, 1102], [230, 1064], [218, 1020], [198, 1008]].map(([x, y]) => P(x, y));
  const [w, h] = [0.515, 1.294];
  return {
    parts: [
      box([w, h, 0.17, 0.022], '33363a', [0, h / 2, 0.09], { f: 'satin' }), box([w - 0.03, 0.02, 0.15, 0.008], '6a6e75', [0, h + 0.002, 0.09], { f: 'metal' }),
      box([w - 0.03, h - 0.06, 0.01, 0.004], '3a3d42', [0, h / 2, 0.175], { f: 'matte' }),
      box([0.03, h * 0.9, 0.055, 0.01], '0b0c0d', [w / 2, h / 2, 0.095], { m: 1 }),
      ...range(4, (i) => box([0.014, 0.018, 0.012, 0.004], '8d9198', [w / 2 - 0.03, h * 0.54 - i * 0.045, 0.18], { m: 1 })),
      // Solid handles, grey outside with black faces, four screws.
      cut(even(half), 0.3, '4a4d52', [0, 0, -0.06], { o: 1, e: 0.13, f: 'satin' }),
      cut(inset, 0.04, '0d0e10', [0, 0, 0.082], { o: 1, e: 0.012, m: 1, f: 'gloss' }),
      ...[[230, 987], [249, 1081]].flatMap(([x, y]) => { const [a, b] = P(x, y); return [cyl([0.028, 0.03, 0.02, 0.006], '6b6f76', [a, b, 0.106], { r: FACE, m: 1, f: 'metal' })]; }),
      palm(0.64, 0.52, -0.13, 0.4, 0.13, 10, '3f4247'),
      box([w * 0.9, 0.3, 0.1, 0.04], '3a3d42', [0, 0.84, -0.19], { f: 'matte' }), box([w - 0.04, h - 0.1, 0.02, 0.006], '2c2e32', [0, h / 2, 0.002]),
    ],
    view: [-0.35, 0.18],
  };
}

function wheels() {
  const one = (c, dark, j) => [
    // The rim: colour outside, soft black inside.
    turn([[0.86, -0.13, 0.05], [0.985, -0.13, 0.06], [1.02, 0, 0.06], [0.985, 0.13, 0.06], [0.86, 0.13, 0.05], [0.86, -0.13]], c, [0, 1.02, 0], { r: FACE, f: 'satin' }),
    turn([[0.75, -0.115, 0.05], [0.885, -0.142, 0.02], [0.885, 0.142, 0.02], [0.75, 0.115, 0.05], [0.725, 0, 0.05], [0.75, -0.115]], '1d1e21', [0, 1.02, 0], { r: FACE, f: 'matte' }),
    cut([[-0.148, 0.84], [-0.148, 0.985], [-0.09, 1.018], [0, 1.03], [0.09, 1.018], [0.148, 0.985], [0.148, 0.84]], 0.05, dark, [0, 1.02, 0], { r: [0, 90, 0], e: 0.004, f: 'matte' }),
    // The bar across, the bed the controller lies in, and its two clips.
    box([1.56, 0.17, 0.3, 0.035], '2c2e33', [0, 1.2, 0.02], { f: 'satin' }), box([0.03, 0.07, 0.012, 0.004], '6b6f76', [-0.62, 1.2, 0.172]), ...cross(0.62, 1.2, 0.172, 0.07, 0.02, 0.012, '6b6f76'),
    box([1.5, 0.42, 0.1, 0.04], '141518', [0, 0.93, -0.08], { f: 'matte' }), box([1.1, 0.012, 0.09, 0.004], c, [0, 1.112, 0.05]),
    box([0.2, 0.03, 0.03, 0.008], '9ba0a8', [0, 1.09, 0.02], { f: 'metal' }),
    cut([[-0.18, -0.24], [0.1, -0.24], [0.2, -0.12], [0.2, 0.2], [0.05, 0.2], [0.05, -0.08], [-0.02, -0.14], [-0.18, -0.14]], 0.18, '26282c', [0.55, 0.93, 0.05], { e: 0.03, m: 1, f: 'satin' }),
    box([0.86, 0.07, 0.2, 0.03], '1f2024', [0, 0.72, -0.02], { f: 'satin' }),
    // Behind: a rounded housing and the two long buttons over it.
    cut(rounded([[-0.62, -0.26, 0.16], [0.62, -0.26, 0.16], [0.78, 0.2, 0.1], [-0.78, 0.2, 0.1]]), 0.2, '232529', [0, 0.98, -0.2], { e: 0.06, f: 'matte' }),
    box([0.7, 0.1, 0.12, 0.03], '303338', [0.4, 1.24, -0.18], { m: 1, f: 'gloss' }), box([0.12, 0.09, 0.14, 0.02], '17181b', [0, 1.23, -0.18]),
  ].flatMap((q) => (q.m ? [{ ...q, m: undefined }, twin(q)] : [q])).map(({ m: _m, ...q }) => ({ ...q, j }));
  const yaw = 24, n = [sin(yaw / deg), 0, cos(yaw / deg)], [a, b] = [[-0.72, 0, 0.5], [0.72, 0, -0.5]];
  const joint = ([x, , z]) => ({ label: 'Steer', at: [x, 1.02, z], axis: n, by: -50 });
  return { parts: [...pose(one('3fb2e4', '0b2a38', 0), [0, yaw, 0], a), ...pose(one('f26a55', '3a140e', 1), [0, yaw, 0], b)], joints: [joint(a), joint(b)], view: [-0.2, 0.14] };
}

const pairs = {
  'g-nintendo-00045496883638': joyCon(), 'g-nintendo-00045496885892': joyCon2(), 'g-nintendo-00045496886028': chargingGrip(), 'g-nintendo-00000001264708': joyGrip(), 'g-nintendo-00045496884802': wheels(),
};


/* ---------- Whole controllers. ---------- */
function n64() {
  const P = front(250, 340, 0.0068), grey = 'a9adb8', o = (l) => l.map(([x, y]) => P(x, y)), F = 0.17;
  const half = o([[250, 61], [284, 63], [300, 72], [311, 87], [340, 89], [368, 95], [386, 118], [395, 160], [396, 210], [392, 255], [382, 274], [370, 276], [359, 262], [349, 230], [336, 210], [318, 207], [303, 222], [290, 258], [277, 305], [264, 334], [250, 340]]);
  const [sx, sy] = P(250, 215), [dx, dy] = P(159, 148), [cx, cy] = P(349, 138), z = F;
  return {
    parts: [
      cut(even(half), F * 2, grey, [0, 0, 0], { o: 1, e: 0.07, f: 'satin' }),
      // The three grips are fuller than the plate.
      palm(0, 0.68, -0.12, 0.56, 0.21, 0, grey, { m: undefined }), palm(0.81, 0.9, -0.12, 0.43, 0.16, 3, grey),
      blob([0.34, 0.3, 0.15], grey, [0, 1.65, 0.02]), blob([0.36, 0.38, 0.1, 2.2], grey, [dx - 0.01, dy, 0.12]), blob([0.4, 0.4, 0.1, 2.2], grey, [cx - 0.1, cy - 0.03, 0.12]),
      // A bare raised plate where the name would be.
      cut(rounded([[-0.22, -0.055, 0.055], [0.22, -0.055, 0.055], [0.22, 0.055, 0.055], [-0.22, 0.055, 0.055]]), 0.03, '9b9fab', [0, P(0, 94)[1], 0.172], { e: 0.008 }),
      // The eight-sided gate and its stick.
      cyl([0.215, 0.235, 0.06, 0.02], '5b5d64', [sx, sy, z + 0.0], { r: FACE, f: 'satin' }), cut(range(8, (i) => [0.155 * cos((i * PI) / 4 + PI / 8), 0.155 * sin((i * PI) / 4 + PI / 8)]), 0.02, '34363b', [sx, sy, z + 0.03], { e: 0.004, f: 'matte' }),
      { ...cyl([0.05, 0.058, 0.19, 0.01], 'b9bdc9', [sx, sy, z + 0.1], { r: FACE }), j: 0 }, { ...turn([[0, 0], [0.095, 0, 0.012], [0.105, 0.03, 0.014], [0.08, 0.042, 0.01], [0.06, 0.03], [0.045, 0.04], [0, 0.036]], 'c9cdd8', [sx, sy, z + 0.19], { r: FACE, f: 'satin' }), j: 0 },
      disc(dx, dy, z + 0.045, 0.2, 0.02, '9a9eaa', { f: 'satin' }), ...cross(dx, dy, z + 0.075, 0.3, 0.1, 0.07, '55575e', { f: 'satin' }), disc(dx, dy, z + 0.112, 0.03, 0.006, '44464c'),
      ...[[250, 157, 'd8322f', 0.062], [305, 156, '1f8a57', 0.074], [325, 177, '2a55b8', 0.074]].map(([x, y, c, r]) => { const [a, b] = P(x, y); return disc(a, b, z + 0.045, r, 0.09, c); }),
      ...four(cx, cy, z + 0.06, 0.062, 0.123, 'f0bb2b', 0.09),
      // Shoulders, the ridge on top with its port, the trigger behind the middle grip.
      box([0.46, 0.16, 0.2, 0.05], '55575e', [0.63, P(0, 92)[1] - 0.025, -0.08], { r: [0, 0, -5], m: 1, f: 'satin' }),
      box([0.5, 0.12, 0.3, 0.05], '9397a3', [0, P(0, 66)[1] - 0.02, -0.06]), box([0.12, 0.02, 0.05, 0.01], '1b1c1f', [0, P(0, 61)[1] + 0.022, -0.06]), cyl([0.022, 0.022, 0.02, 0.005], '55575e', [0.14, P(0, 61)[1] + 0.022, -0.06]),
      box([0.5, 0.5, 0.12, 0.05], '9397a3', [0, 1.45, -0.19]), tube([[0, 1.1, -0.27], [0, 0.95, -0.33], [0, 0.78, -0.27]], [0.09, 0.065], '55575e', { f: 'satin' }),
      ...[[0.7, 1.45], [0.825, 0.8]].map(([x, y]) => cyl([0.022, 0.022, 0.02, 0.004], '6b6e77', [x, y, y > 1 ? -0.172 : -0.275], { r: FACE, m: 1 })),
    ],
    joints: [lean(sx, sy, z)],
    view: [-0.35, 0.16],
  };
}

function gamecube() {
  const P = front(250, 740, 0.005), o = (l) => l.map(([x, y]) => P(x, y)), c = '4b469c', F = 0.15;
  const half = o([[250, 461], [300, 464], [350, 473], [395, 488], [428, 515], [445, 560], [449, 620], [449, 690], [441, 728], [425, 739], [408, 732], [394, 704], [380, 672], [364, 682], [338, 691], [308, 692], [282, 681], [268, 655], [268, 630], [279, 606], [284, 592], [270, 583], [250, 581]]);
  const at = (x, y) => P(x, y), [sx, sy] = at(130, 560), [cx, cy] = at(314, 643), [dx, dy] = at(182, 643), [ax, ay] = at(366, 560);
  const gate = (x, y, r, col, n = 8) => cut(range(n, (i) => [r * cos((i * 2 * PI) / n + PI / n), r * sin((i * 2 * PI) / n + PI / n)]), 0.03, col, [x, y, F + 0.03], { e: 0.006, f: 'matte' });
  const bean = (pts, [x, y]) => cut(pts.map(([a, b]) => [(a - x) * 0.005, (y - b) * 0.005]), 0.08, 'c9ccd6', [...at(x, y), F + 0.05], { o: 1, e: 0.03, f: 'gloss' });
  return {
    parts: [
      cut(even(half), F * 2, c, [0, 0, 0], { o: 1, e: 0.075, f: 'satin' }),
      palm(0.8, 0.62, -0.11, 0.55, 0.17, 7, c),
      // Raised rounds under the stick and the big button.
      cyl([0.3, 0.36, 0.06, 0.03], c, [sx, sy, F + 0.005], { r: FACE }), cyl([0.33, 0.39, 0.06, 0.03], c, [ax + 0.02, ay + 0.02, F + 0.005], { r: FACE }),
      cyl([0.2, 0.225, 0.04, 0.015], c, [cx, cy, F], { r: FACE }), cyl([0.2, 0.225, 0.04, 0.015], c, [dx, dy, F], { r: FACE }),
      gate(sx, sy, 0.2, '35316f'), { ...cyl([0.09, 0.1, 0.14, 0.01], 'aeb2bd', [sx, sy, F + 0.09], { r: FACE }), j: 0 },
      { ...turn([[0, 0], [0.135, 0, 0.014], [0.15, 0.03, 0.016], [0.12, 0.05, 0.01], [0.105, 0.036], [0.085, 0.036], [0.075, 0.052, 0.006], [0.05, 0.052], [0.042, 0.04], [0, 0.044]], 'd3d6de', [sx, sy, F + 0.14], { r: FACE, f: 'satin' }), j: 0 },
      gate(cx, cy, 0.165, 'c7901c'), { ...cyl([0.05, 0.06, 0.12, 0.01], 'd9a321', [cx, cy, F + 0.08], { r: FACE }), j: 1 }, { ...turn([[0, 0], [0.1, 0, 0.012], [0.11, 0.024, 0.012], [0.08, 0.044, 0.012], [0, 0.05]], 'f2c02f', [cx, cy, F + 0.12], { r: FACE, f: 'gloss' }), j: 1 },
      cyl([0.13, 0.13, 0.02, 0.006], '35316f', [dx, dy, F + 0.018], { r: FACE, f: 'matte' }), ...cross(dx, dy, F + 0.05, 0.23, 0.075, 0.06, 'c9ccd6'),
      disc(ax, ay, F + 0.075, 0.112, 0.09, '35b39a'), disc(...at(323, 582), F + 0.055, 0.07, 0.08, 'd63a35'), disc(...at(250, 559), F + 0.01, 0.036, 0.04, 'd3d6de'),
      bean([[336, 526], [334, 517], [345, 508], [360, 505], [373, 508], [374, 518], [366, 524], [356, 523], [345, 530]], [354, 517]), bean([[400, 533], [408, 529], [417, 536], [420, 550], [418, 566], [409, 571], [402, 564], [404, 550]], [410, 550]),
      // Shoulders: long pale triggers, a blue bar over the right one.
      tube([[0.42, 1.3, -0.12], [0.6, 1.33, -0.16], [0.78, 1.2, -0.15]], [0.11, 0.1], 'c3c7d2', { m: 1, f: 'gloss' }),
      tube([[0.42, 1.355, 0.02], [0.62, 1.325, 0.01], [0.79, 1.225, 0.0]], [0.036, 0.034], '3a46c8', { f: 'gloss' }), tube([[-0.42, 1.345, 0.02], [-0.62, 1.315, 0.01], [-0.79, 1.215, 0.0]], [0.032, 0.03], '3f3a86', { f: 'gloss' }),
      box([0.4, 0.06, 0.14, 0.025], '3f3a86', [0, 1.385, -0.05]), box([0.11, 0.018, 0.04, 0.008], '0e0e14', [0, 1.415, -0.05]),
      ...[[0.62, 1.05], [0.36, 0.42]].map(([x, y]) => cyl([0.024, 0.024, 0.02, 0.004], '1f1d44', [x, y, -F - 0.002], { r: FACE, m: 1 })), box([0.5, 0.24, 0.03, 0.03], '423d8c', [0, 1.1, -F]),
    ],
    joints: [lean(sx, sy, F), lean(cx, cy, F)],
    view: [-0.35, 0.16],
  };
}

function genesis() {
  const k = 2.1 / 478, P = front(750, 740, k), o = (l) => l.map(([x, y]) => P(x, y)), F = 0.14, black = '1b1c1f';
  const half = o([[750, 460], [815, 464], [880, 478], [935, 508], [972, 548], [989, 595], [982, 645], [958, 692], [926, 725], [893, 740], [862, 728], [842, 698], [815, 673], [785, 663], [750, 660]]);
  const [dx, dy] = P(622, 592), tilt = 23;
  const pod = cut(rounded([[-0.4, -0.165, 0.16], [0.4, -0.165, 0.16], [0.4, 0.165, 0.16], [-0.4, 0.165, 0.16]]), 0.04, '08080a', [...P(882, 594), F + 0.008], { r: [0, 0, tilt], e: 0.012, f: 'gloss' });
  return {
    parts: [
      cut(even(half), F * 2, black, [0, 0, 0], { o: 1, e: 0.11, f: 'satin' }),
      palm(0.65, 0.42, -0.09, 0.34, 0.19, 4, black),
      // The round pad in its glossy dish, with four red points.
      turn([[0.2, 0], [0.31, 0, 0.012], [0.305, 0.045, 0.02], [0.215, 0.03, 0.01], [0.2, 0.012], [0.2, 0]], '0a0a0c', [dx, dy, F - 0.012], { r: FACE, f: 'gloss' }), cyl([0.2, 0.2, 0.03, 0.006], '1f2023', [dx, dy, F + 0.002], { r: FACE, f: 'matte' }),
      cyl([0.18, 0.19, 0.035, 0.012], '2a2b2f', [dx, dy, F + 0.025], { r: FACE, f: 'satin' }), ...cross(dx, dy, F + 0.05, 0.3, 0.095, 0.05, '303136', { f: 'satin' }), disc(dx, dy, F + 0.077, 0.024, 0.006, '1b1c1f'),
      ...range(4, (i) => { const a = (i * PI) / 2; return cut([[-0.018, -0.012], [0.018, -0.012], [0, 0.02]], 0.012, 'd8302c', [dx + 0.262 * -sin(a), dy + 0.262 * cos(a), F + 0.032], { r: [0, 0, a * deg], e: 0.002, f: 'satin' }); }),
      pod, ...[[832, 618], [881, 594], [930, 573]].flatMap(([x, y]) => { const [a, b] = P(x, y); return [cyl([0.115, 0.115, 0.03, 0.01], '161719', [a, b, F + 0.024], { r: FACE, f: 'gloss' }), disc(a, b, F + 0.055, 0.097, 0.06, '2a2b2f', { f: 'satin' }), ring([0.034, 0.009], 'd8302c', [a, b, F + 0.0855], { f: 'satin' })]; }),
      cut(rounded([[-0.1, -0.034, 0.034], [0.1, -0.034, 0.034], [0.1, 0.034, 0.034], [-0.1, 0.034, 0.034]]), 0.05, '8d9198', [...P(849, 525), F + 0.012], { r: [0, 0, 26], e: 0.014, f: 'satin' }),
      // The silver badge, left bare.
      cut([[-0.25, -0.036], [0.25, -0.036], [0.265, 0.0], [0.25, 0.03], [0.11, 0.03], [0.07, 0.075], [-0.07, 0.075], [-0.11, 0.03], [-0.25, 0.03], [-0.265, 0]].map(([a, b]) => [a, b * 1.15]), 0.034, 'c3c7cf', [...P(756, 550), F + 0.008], { e: 0.008, f: 'satin' }),
      // The top edge: port, light, sync and mode.
      box([0.12, 0.024, 0.05, 0.01], '050506', [0, P(0, 460)[1] - 0.002, -0.01]), cyl([0.022, 0.022, 0.024, 0.006], '3a3c42', [0.27, P(0, 463)[1] - 0.005, -0.01]), box([0.17, 0.03, 0.06, 0.012], '2b2c31', [0.6, P(0, 484)[1] - 0.015, -0.01], { r: [0, 0, -15] }), box([0.1, 0.03, 0.06, 0.012], '2b2c31', [-0.33, P(0, 465)[1] - 0.008, -0.01], { r: [0, 0, 4] }),
      ...[[0.7, 0.95], [0.64, 0.36]].map(([x, y]) => cyl([0.024, 0.024, 0.016, 0.004], '08080a', [x, y, y > 0.5 ? -F - 0.002 : -0.256], { r: FACE, m: 1 })), box([0.6, 0.3, 0.02, 0.01], '161719', [0, 0.85, -F]),
    ],
    view: [-0.35, 0.2],
  };
}

function advantage() {
  const P = front(1308, 1137, 2 / 383), o = (l) => l.map(([x, y]) => P(x, y)), F = 0.17, red = 'e2453c', pink = 'c637b4', z = F;
  const half = o([[1308, 872], [1360, 871], [1410, 872], [1446, 886], [1470, 922], [1484, 985], [1496, 1060], [1497, 1108], [1483, 1134], [1460, 1137], [1437, 1122], [1419, 1096], [1398, 1077], [1368, 1070], [1308, 1069]]);
  const at = (x, y) => P(x, y), [lx, ly] = at(1197, 945), [rx, ry] = at(1360, 998), [bx, by] = at(1411, 940), [dx, dy] = at(1252, 1000);
  // Four friends in low relief: each a head and shoulders of our own.
  const pal = (x, y, k, list) => list.map(([p, c, [a, b, d], f]) => blob(p.map((v, i) => (i < 3 ? v * k : v)), c, [x + a * k, y + b * k, z + 0.02 + d * k], { f: f ?? 'satin' }));
  const skin = 'f3bf94';
  const cap = (c) => [[[0.075, 0.05, 0.04], c, [0, 0.05, 0]], [[0.07, 0.016, 0.05], c, [0.0, 0.022, 0.022]], [[0.017, 0.017, 0.01], 'f7f3ec', [0, 0.058, 0.036]]];
  const face = [[[0.066, 0.062, 0.035], skin, [0, 0, 0]], [[0.02, 0.018, 0.018], 'eda87c', [0, -0.008, 0.036]], [[0.04, 0.012, 0.014], '3a2318', [0, -0.03, 0.03]], [[0.007, 0.013, 0.006], '17181b', [-0.02, 0.01, 0.033]], [[0.007, 0.013, 0.006], '17181b', [0.02, 0.01, 0.033]]];
  const pals = [
    ...pal(...at(1306, 912), 1.25, [
      [[0.115, 0.075, 0.03], 'e06a26', [0, 0.05, -0.01]], [[0.095, 0.075, 0.035], '7fae3a', [0, 0.0, 0]], [[0.075, 0.042, 0.045], 'f0cf8a', [0, -0.034, 0.012]], [[0.024, 0.016, 0.012], 'f9f5ea', [-0.034, 0.018, 0.034]], [[0.024, 0.016, 0.012], 'f9f5ea', [0.034, 0.018, 0.034]],
      [[0.008, 0.01, 0.006], '17181b', [-0.03, 0.016, 0.044]], [[0.008, 0.01, 0.006], '17181b', [0.03, 0.016, 0.044]], [[0.038, 0.011, 0.01], 'd8552a', [-0.034, 0.04, 0.034]], [[0.038, 0.011, 0.01], 'd8552a', [0.034, 0.04, 0.034]], [[0.045, 0.008, 0.008], '6b2a1c', [0, -0.05, 0.054]],
    ]),
    cut([[-0.02, 0], [0.024, 0], [0.034, 0.075]], 0.03, 'f4ead0', [at(1306, 0)[0] + 0.105, at(0, 912)[1] + 0.055, z + 0.02], { e: 0.008 }), cut([[-0.024, 0], [0.02, 0], [-0.034, 0.075]], 0.03, 'f4ead0', [at(1306, 0)[0] - 0.105, at(0, 912)[1] + 0.055, z + 0.02], { e: 0.008 }),
    ...pal(...at(1257, 932), 1.05, [[[0.06, 0.065, 0.026], '2f9a45', [-0.005, -0.095, -0.005]], [[0.042, 0.05, 0.03], '2b4fa8', [0, -0.115, 0]], ...face, ...cap('2f9a45')]),
    ...pal(...at(1354, 934), 1.05, [[[0.095, 0.1, 0.022], 'f4cf4a', [0, -0.012, -0.012]], [[0.075, 0.09, 0.026], 'f08fc0', [0, -0.12, 0]], [[0.062, 0.062, 0.034], 'f8cda8', [0, 0, 0]], [[0.066, 0.03, 0.03], 'f4cf4a', [0, 0.05, 0.012]], [[0.01, 0.016, 0.006], '2a6fc0', [-0.022, 0.004, 0.032]], [[0.01, 0.016, 0.006], '2a6fc0', [0.022, 0.004, 0.032]], [[0.014, 0.006, 0.006], 'd6405a', [0, -0.028, 0.03]]]),
    cut([[-0.045, 0], [0.045, 0], [0.05, 0.05], [0.024, 0.026], [0, 0.056], [-0.024, 0.026], [-0.05, 0.05]], 0.03, 'f0b32a', [at(1354, 0)[0], at(0, 934)[1] + 0.076, z + 0.03], { e: 0.006, f: 'metal' }),
    ...pal(...at(1306, 966), 1.2, [[[0.07, 0.06, 0.03], 'd8302c', [0, -0.08, 0]], [[0.046, 0.045, 0.034], '2b4fa8', [0, -0.095, 0.003]], ...face, ...cap('d8302c')]),
  ];
  const ghost = (pts, x, y, h, r = 0) => cut(pts, 0.016, 'c4365e', [...at(x, y), z - 0.001], { e: 0.003, h, r: [0, 0, r], f: 'satin' });
  const sq = (s) => [[-s, -s], [s, -s], [s, s], [-s, s]];
  return {
    parts: [
      cut(even(half), F * 2, red, [0, 0, 0], { o: 1, e: 0.09, f: 'satin' }),
      palm(0.76, 0.62, -0.13, 0.52, 0.19, 9, 'dd403a'),
      // Faint stars and blocks over the shell.
      ghost(star(0.07, 0.034), 1175, 1000, undefined, 12), ghost(sq(0.05), 1200, 1040, [sq(0.034)], 14), ghost(star(0.06, 0.029), 1430, 1010, undefined, -10), ghost(sq(0.045), 1445, 1060, [sq(0.03)], -18), ghost(star(0.05, 0.024), 1165, 1080, undefined, 30), ghost(sq(0.036), 1245, 888, [sq(0.022)], 8),
      ...pals,
      ...stick(lx, ly, z, { r: 0.125, collar: pink, well: '8f2482', post: 'e0823c', c: pink, tall: 0.12, f: 'satin', j: 0 }), ...stick(rx, ry, z, { r: 0.125, collar: pink, well: '8f2482', post: 'e0823c', c: pink, tall: 0.12, f: 'satin', j: 1 }),
      ...cross(dx, dy, z + 0.03, 0.31, 0.105, 0.08, pink), ...four(bx, by, z + 0.02, 0.066, 0.142, pink, 0.08),
      ...range(5, (i) => box([0.095, 0.05, 0.04, 0.02], pink, [at(1251 + i * 28.5, 0)[0], at(0, 1049)[1] + 0.035, z - 0.002], { f: 'gloss' })),
      // Bumpers and triggers in the same pink.
      tube([[0.34, 1.41, -0.01], [0.52, 1.405, -0.01], [0.69, 1.34, -0.02], [0.8, 1.2, -0.04]], [0.05, 0.036], pink, { m: 1, f: 'gloss' }),
      box([0.36, 0.22, 0.2, 0.07], pink, [0.56, 1.24, -0.2], { r: [18, 0, -14], m: 1, f: 'gloss' }),
      box([0.13, 0.03, 0.05, 0.012], '101012', [0, P(0, 872)[1] - 0.002, -0.03]), ring([0.022, 0.006], 'b32c2a', [0.14, P(0, 872)[1], -0.03], { r: FACE }),
      box([0.5, 0.36, 0.03, 0.012], 'cf3c35', [0, 1.02, -F]), ...[-0.68, 0.68].map((x) => box([0.11, 0.22, 0.05, 0.022], pink, [x, 0.72, -0.3], { f: 'gloss' })), ...[[0.42, 1.06], [0.795, 0.36]].map(([x, y]) => cyl([0.02, 0.02, 0.02, 0.004], '7a1f1c', [x, y, y > 1 ? -F - 0.002 : -0.283], { r: FACE, m: 1 })),
    ],
    joints: [lean(lx, ly, z), lean(rx, ry, z)],
    view: [-0.3, 0.16],
  };
}

function rematch() {
  const P = front(750, 1145, 2 / 340), o = (l) => l.map(([x, y]) => P(x, y)), F = 0.17, mint = '84d8cf', teal = '3fa89c', yel = 'f2d727', z = F;
  const half = o([[750, 909], [800, 906], [845, 908], [876, 922], [896, 956], [908, 1010], [919, 1075], [917, 1118], [900, 1142], [880, 1143], [862, 1124], [846, 1096], [824, 1080], [790, 1075], [750, 1075]]);
  const at = (x, y) => P(x, y), [lx, ly] = at(649, 970), [rx, ry] = at(798, 1020), [dx, dy] = at(697, 1023), [bx, by] = at(844, 973);
  const bits = [[628, 936, 0.026, yel], [607, 975, 0.034, yel], [664, 926, 0.02, teal], [725, 922, 0.024, yel], [770, 930, 0.02, teal], [800, 945, 0.03, yel], [868, 935, 0.055, yel], [880, 960, 0.026, teal], [748, 990, 0.02, yel], [770, 1000, 0.026, teal], [728, 975, 0.018, teal], [886, 990, 0.03, teal], [845, 1012, 0.026, yel], [815, 925, 0.022, teal], [850, 1032, 0.03, teal], [620, 955, 0.018, teal]];
  return {
    parts: [
      cut(even(half), F * 2, mint, [0, 0, 0], { o: 1, e: 0.09, f: 'satin' }),
      palm(0.77, 0.59, -0.13, 0.5, 0.18, 9, mint),
      // The white night of stars, over a teal wave.
      cut(o([[608, 938], [640, 922], [700, 919], [800, 918], [862, 921], [884, 940], [896, 985], [903, 1030], [905, 1062], [880, 1068], [850, 1064], [822, 1058], [790, 1034], [755, 1012], [715, 994], [670, 988], [630, 992], [602, 998], [602, 965]]), 0.12, 'f3f6f5', [0, 0, z - 0.05], { o: 1, e: 0.02, f: 'satin' }),
      cut(o([[600, 994], [630, 990], [672, 986], [716, 992], [757, 1010], [793, 1033], [824, 1057], [806, 1056], [775, 1040], [745, 1022], [710, 1006], [670, 998], [632, 1002], [600, 1006]]), 0.12, teal, [0, 0, z - 0.045], { o: 1, e: 0.012, f: 'satin' }),
      cut(o([[720, 917], [790, 914], [852, 917], [872, 928], [845, 932], [800, 930], [755, 924]]), 0.12, teal, [0, 0, z - 0.045], { o: 1, e: 0.012, f: 'satin' }),
      ...bits.map(([x, y, r, c], i) => cut(star(r, r * 0.48), 0.014, c, [...at(x, y), z + 0.013], { r: [0, 0, i * 17], e: 0.002, f: 'satin' })),
      cut(star(0.2, 0.1), 0.12, yel, [...at(872, 1034), z - 0.036], { r: [0, 0, 14], e: 0.008, f: 'satin' }), cut(star(0.115, 0.057), 0.12, yel, [...at(829, 1054), z - 0.032], { r: [0, 0, -8], e: 0.008, f: 'satin' }),
      ...[[873, 1092, 0.05, yel], [893, 1078, 0.024, 'f3f6f5'], [880, 1118, 0.05, 'dff3f0'], [900, 1105, 0.03, yel]].map(([x, y, r, c], i) => cut(star(r, r * 0.48), 0.08, c, [...at(x, y), z - 0.026 - i * 0.003], { r: [0, 0, i * 20], e: 0.004, f: 'satin' })),
      // A far castle: towers on a floating sill.
      ...[[762, 962, 0.03, 0.2], [748, 975, 0.022, 0.11], [776, 975, 0.022, 0.11], [738, 984, 0.016, 0.07], [786, 984, 0.016, 0.07]].map(([x, , w, h]) => { const [a, b] = at(x, 992); return cut([[-w, 0], [w, 0], [w, h], [w * 1.3, h], [0, h + w * 3.2], [-w * 1.3, h], [-w, h]], 0.02, '5cbcb1', [a, b, z + 0.012], { e: 0.003 }); }),
      cut(o([[728, 991], [796, 991], [788, 999], [768, 1006], [752, 1006], [736, 999]]), 0.022, '4db0a5', [0, 0, z + 0.013], { e: 0.004 }),
      // The princess in low relief: pale gold hair over one eye, silver crown, a long teal gown.
      cut(o([[701, 955], [709, 955], [713, 975], [718, 1005], [732, 1040], [742, 1055], [700, 1060], [664, 1058], [676, 1040], [688, 1008], [696, 975]]), 0.05, '4db7a8', [0, 0, z + 0.014], { o: 1, e: 0.018, f: 'satin' }),
      blob([0.085, 0.1, 0.035], 'efdfae', [...at(702, 938), z + 0.018]), blob([0.055, 0.12, 0.03], 'efdfae', [...at(690, 948), z + 0.014], { r: [0, 0, -14] }), blob([0.056, 0.062, 0.034], 'f8dcc4', [...at(706, 942), z + 0.034]), blob([0.05, 0.055, 0.032], 'f3e5b8', [...at(700, 934), z + 0.044], { r: [0, 0, 28] }),
      blob([0.008, 0.015, 0.006], '3a8fc0', [...at(710, 942), z + 0.067]),
      cut([[-0.036, 0], [0.036, 0], [0.042, 0.05], [0.018, 0.026], [0, 0.06], [-0.018, 0.026], [-0.042, 0.05]], 0.03, 'c9ced8', [...at(702, 923), z + 0.03], { e: 0.006, f: 'metal' }),
      tube([[...at(711, 962), z + 0.035], [...at(724, 972), z + 0.045], [...at(735, 968), z + 0.04]], [0.016, 0.012], 'f8dcc4'), cut(star(0.036, 0.017), 0.02, yel, [...at(739, 961), z + 0.04], { e: 0.004, f: 'gloss' }),
      ...stick(lx, ly, z, { r: 0.12, collar: 'c3cfcd', well: '7f9b98', post: teal, c: '4fb5a8', tall: 0.1, f: 'satin', j: 0 }), ...stick(rx, ry, z, { r: 0.12, collar: 'c3cfcd', well: '7f9b98', post: teal, c: '4fb5a8', tall: 0.1, f: 'satin', j: 1 }),
      box([0.36, 0.13, 0.03, 0.03], '1c4b4a', [dx, dy, z + 0.045]), box([0.13, 0.36, 0.03, 0.03], '1c4b4a', [dx, dy, z + 0.045]), ...cross(dx, dy, z + 0.075, 0.32, 0.1, 0.07, '4fb5a8'),
      ...four(bx, by, z + 0.035, 0.077, 0.168, '5cbcb1', 0.07),
      box([0.07, 0.07, 0.05, 0.014], teal, [...at(678, 930), z + 0.012]), box([0.07, 0.07, 0.05, 0.014], teal, [...at(750, 960), z + 0.012]), disc(...at(795, 955), z + 0.016, 0.045, 0.05, teal), disc(...at(822, 932), z + 0.016, 0.045, 0.05, teal), disc(...at(722, 958), z + 0.016, 0.036, 0.05, teal),
      disc(...at(768, 1051), z + 0.0, 0.034, 0.03, 'f3f6f5'), disc(...at(768, 1051), z + 0.017, 0.014, 0.01, '1c2a2a'),
      // Yellow shoulders and paddles; the stand's recess and screws behind.
      tube([[0.36, 1.405, -0.01], [0.54, 1.39, -0.01], [0.7, 1.32, -0.02], [0.8, 1.2, -0.04]], [0.045, 0.036], yel, { m: 1, f: 'gloss' }), box([0.34, 0.2, 0.2, 0.07], yel, [0.55, 1.22, -0.2], { r: [18, 0, -14], m: 1, f: 'gloss' }),
      box([0.56, 0.42, 0.07, 0.03], '6fc9bf', [0, 1.12, -F - 0.01]), box([0.32, 0.28, 0.02, 0.01], '8fe0d7', [0, 1.13, -F - 0.045]),
      cut(rounded([[-0.09, -0.2, 0.05], [0.07, -0.14, 0.05], [0.1, 0.14, 0.05], [-0.09, 0.2, 0.05]]), 0.07, yel, [0.6, 0.72, -0.225], { m: 1, e: 0.025, f: 'gloss' }),
      ...[[0.42, 1.06, -F - 0.002], [0.81, 0.36, -0.275]].map(([x, y, d]) => cyl([0.024, 0.024, 0.02, 0.004], '1c2a2a', [x, y, d], { r: FACE, m: 1 })), box([0.14, 0.03, 0.05, 0.012], '1c2a2a', [0, P(0, 909)[1] - 0.002, -0.03]),
    ],
    joints: [lean(lx, ly, z), lean(rx, ry, z)],
    view: [-0.3, 0.16],
  };
}
const controllers = {
  'g-nintendo-00045496894948': n64(), 'g-nintendo-00045496884796': gamecube(), 'g-nintendo-00045496883157': genesis(), 'g-nintendo-00617885159619': advantage(), 'g-nintendo-00840454402940': rematch(),
};

/* ---------- Cameras, bags and the rest. ---------- */
/** A ribbon standing on its edge along a path seen from above, `tall` high. */
const ribbon = (way, thick, tall, c, y, o) => {
  const n = way.length, side = way.map((_, i) => { const [a, b] = [way[max(0, i - 1)], way[min(n - 1, i + 1)]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(-(b[1] - a[1]) / l) * (thick / 2), ((b[0] - a[0]) / l) * (thick / 2)]; });
  const edge = [...way.map(([x, z], i) => [x + side[i][0], -(z + side[i][1])]), ...way.map(([x, z], i) => [x - side[i][0], -(z - side[i][1])]).reverse()];
  return cut(edge, tall, c, [0, y, 0], { r: [-90, 0, 0], e: thick * 0.3, ...o });
};
const smooth = (pts, k = 6) => { const v = (i) => pts[min(pts.length - 1, max(0, i))]; return pts.flatMap((p, i) => (i === pts.length - 1 ? [p] : range(k, (j) => { const f = j / k; return p.map((_, q) => { const [a, b, c, d] = [v(i - 1)[q], v(i)[q], v(i + 1)[q], v(i + 2)[q]]; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }); }))); };

function camera() {
  // A short barrel on a thin post and a round foot, looking a little down; its cable runs down the back.
  const c = '2a2c2f', H = 2.42, tilt = 6;
  const head = pose([
    cyl([0.335, 0.335, 0.56, 0.07], c, [0, 0, -0.02], { r: FACE, f: 'matte' }), ring([0.312, 0.026], '3b3d41', [0, 0, 0.255], { f: 'satin' }),
    cyl([0.3, 0.3, 0.03, 0.01], '08090b', [0, 0, 0.265], { r: FACE, f: 'gloss' }), ring([0.1, 0.012], '2b2d31', [0, 0, 0.283], { f: 'satin' }), ring([0.07, 0.008], '3c3f45', [0, 0, 0.285], { f: 'satin' }),
    blob([0.055, 0.055, 0.022], '10131c', [0, 0, 0.283], { f: 'gloss' }), blob([0.014, 0.014, 0.006], '5b6f9a', [-0.016, 0.018, 0.302], { f: 'gloss' }), blob([0.013, 0.013, 0.006], 'd8e84a', [-0.2, 0.03, 0.283], { f: 'glow' }),
    // The privacy ring's grip, and the seam behind it.
    ring([0.334, 0.006], '141518', [0, 0, 0.1], { f: 'matte' }), box([0.12, 0.02, 0.1, 0.008], '3b3d41', [0, 0.337, 0.17]), cyl([0.27, 0.27, 0.02, 0.008], '222427', [0, 0, -0.302], { r: FACE, f: 'matte' }),
  ], [tilt, 0, 0], [0, H, 0]).map((q) => ({ ...q, j: 0 }));
  return {
    parts: [
      ...head,
      turn([[0, 0], [0.54, 0, 0.02], [0.54, 0.06, 0.025], [0.06, 0.085, 0.01], [0, 0.085]], c, [0, 0, 0], { f: 'matte' }), cyl([0.51, 0.51, 0.012, 0.004], '0d0e0f', [0, 0.002, 0], { f: 'rubber' }),
      cyl([0.058, 0.062, 2.06, 0.01], '303236', [0, 1.1, 0], { f: 'satin' }), cyl([0.085, 0.07, 0.12, 0.02], c, [0, 2.09, 0]),
      // Plug, cable, and the clip that holds it to the post.
      box([0.1, 0.2, 0.1, 0.03], '1b1c1f', [0.0, 2.03, -0.17]), ...range(4, (i) => cyl([0.044, 0.044, 0.018, 0.006], '1b1c1f', [0, 1.9 - i * 0.032, -0.17])),
      tube([[0, 2.0, -0.17], [0, 1.6, -0.13], [0, 0.95, -0.125], [0, 0.5, -0.13], [0.05, 0.22, -0.26], [0.3, 0.1, -0.52], [0.72, 0.045, -0.62], [1.15, 0.036, -0.45], [1.35, 0.036, -0.1]], [0.034, 0.034], '232428', { f: 'rubber' }),
      box([0.15, 0.13, 0.25, 0.03], '1f2023', [0, 0.62, -0.06]), box([0.1, 0.045, 0.2, 0.018], '1b1c1f', [1.365, 0.04, 0.02], { r: [0, -12, 0] }), box([0.055, 0.022, 0.1, 0.01], 'b9bdc5', [1.392, 0.04, 0.14], { r: [0, -12, 0], f: 'metal' }),
    ],
    joints: [{ label: 'Tilt the camera', at: [0, H, 0], axis: [1, 0, 0], by: 26 }],
    view: [-0.5, 0.16],
  };
}

function piranha() {
  // A square green pipe; a bending stem with two leaves; a red head, white-lipped, the lens in its mouth.
  const green = '2f9a4c', dark = '237a3c', red = 'd63a30', white = 'f6f4ef', H = [0.0, 2.45, 0.24], R = 0.42;
  const dome = (r, c, o) => turn([[0, r], ...range(9, (i) => { const a = ((i + 1) * PI) / 20; return [r * sin(a), r * cos(a)]; }), [r, 0], [r - 0.06, 0], ...range(8, (i) => { const a = (PI / 2) * (1 - (i + 1) / 8); return [(r - 0.06) * sin(a), (r - 0.06) * cos(a)]; })], c, [0, 0, 0], o);
  const spot = (yaw, up, r, s = 1) => { const [a, b] = [yaw / deg, up / deg], q = R - 0.008, e = new Euler().setFromQuaternion(new Quaternion().setFromEuler(new Euler(-s * b, a, 0, 'YXZ'))); return blob([r, r, 0.022], white, [q * sin(a) * cos(b), s * q * sin(b), q * cos(a) * cos(b)], { r: [e.x * deg, e.y * deg, e.z * deg], f: 'satin' }); };
  // A lip runs round the front of each jaw and thins out toward the hinge.
  const lip = (y) => tube(range(15, (i) => { const a = (-90 + (i / 14) * 180) / deg; return [(R + 0.012) * sin(a), y, (R + 0.012) * cos(a)]; }), [0.074, 0.074], white, { f: 'satin' });
  const tooth = (yaw, s) => { const a = yaw / deg; return cyl(s > 0 ? [0.05, 0.004, 0.15, 0.003] : [0.004, 0.05, 0.15, 0.003], white, [(R - 0.01) * sin(a), s * -0.1, (R - 0.01) * cos(a)], { f: 'satin' }); };
  const jaw = (s, spots, teeth) => [s > 0 ? dome(R, red, { f: 'satin' }) : { ...dome(R - 0.008, red, { f: 'satin' }), r: [180, 0, 0] }, ...spots.map((p) => spot(...p, s)), lip(0), ...teeth.map((t) => tooth(t, s))];
  const upper = pose(jaw(1, [[0, 34, 0.1], [-62, 30, 0.085], [62, 30, 0.085], [0, 84, 0.1], [142, 62, 0.075], [-142, 62, 0.075]], [-62, -22, 22, 62]), [-44, 0, 0], H).map((q) => ({ ...q, j: 0 }));
  const lower = pose(jaw(-1, [[0, 42, 0.09], [-60, 36, 0.08], [60, 36, 0.08], [180, 86, 0.09]], [-70, -40, 0, 40, 70]), [32, 0, 0], H).map((q) => ({ ...q, j: 1 }));
  const leaf = [[0, -0.02], [0.14, 0.09], [0.24, 0.12], [0.28, 0.2], [0.38, 0.15], [0.46, 0.2], [0.54, 0.11], [0.68, 0.08], [0.6, -0.02], [0.58, -0.12], [0.46, -0.1], [0.38, -0.18], [0.28, -0.11], [0.14, -0.1]];
  const vein = leaf.map(([x, y]) => [0.06 + x * 0.78, y * 0.62]);
  const leaves = (s) => pose([cut(leaf, 0.04, green, [0, 0, 0], { e: 0.012 }), cut(vein, 0.05, '8cc94f', [0, 0, 0.004], { e: 0.008 }), tube([[0.02, 0, 0.034], [0.6, 0, 0.034]], [0.012, 0.005], green)].map((q) => (s < 0 ? twin(q) : q)), [-72, 0, s * 13], [s * 0.05, 1.27, 0.03]);
  const ring4 = (w, r) => rounded([[-w, -w, r], [w, -w, r], [w, w, r], [-w, w, r]]);
  return {
    parts: [
      { ...cut(ring4(0.44, 0.14), 0.84, green, [0, 0.42, 0], { e: 0.02, f: 'satin' }), r: [-90, 0, 0] },
      { ...cut(ring4(0.55, 0.17), 0.33, '35a453', [0, 0.95, 0], { e: 0.035, f: 'satin', h: [ring4(0.42, 0.11)] }), r: [-90, 0, 0] },
      { ...cut(ring4(0.43, 0.1), 0.04, '1d2420', [0, 1.0, 0], { e: 0.01, f: 'matte' }), r: [-90, 0, 0] },
      // The foot swings out to clip on a console: its line, and the cable behind.
      { ...cut(ring4(0.4435, 0.14), 0.014, dark, [0, 0.17, 0], { e: 0.003 }), r: [-90, 0, 0] }, box([0.014, 0.17, 0.885, 0.004], dark, [0.24, 0.085, 0.001]),
      tube([[0.1, 0.42, -0.4], [0.12, 0.42, -0.62], [0.32, 0.36, -0.86], [0.7, 0.22, -0.95], [0.95, 0.07, -0.85], [1.05, 0.036, -0.6]], [0.034, 0.034], '1f2023', { f: 'rubber' }), cyl([0.06, 0.06, 0.12, 0.02], '1f2023', [0.1, 0.42, -0.47], { r: FACE }),
      cyl([0.085, 0.1, 0.3, 0.02], dark, [0, 1.13, 0]), cyl([0.11, 0.11, 0.07, 0.02], green, [0, 1.27, 0]),
      tube([[0, 1.2, 0], [0, 1.5, -0.06], [0, 1.85, -0.2], [0, 2.15, -0.3], [0, 2.36, -0.25], [0, 2.44, -0.1]], [0.062, 0.062], '37a044', { f: 'satin' }),
      ...leaves(1), ...leaves(-1),
      ...lower, ...upper,
      // The mouth, and the camera in the middle of it.
      blob([R - 0.05, R - 0.05, R - 0.05], 'c9402f', H, { f: 'matte' }), cyl([0.1, 0.12, 0.08, 0.02], '8e2a20', [H[0], H[1], H[2] + R - 0.05], { r: FACE, f: 'satin' }), cyl([0.075, 0.075, 0.03, 0.008], '0b0c0f', [H[0], H[1], H[2] + R - 0.005], { r: FACE, f: 'gloss' }), blob([0.034, 0.034, 0.016], '27324a', [H[0], H[1], H[2] + R + 0.012], { f: 'gloss' }),
    ],
    joints: [{ label: 'Close the mouth', at: H, axis: [1, 0, 0], by: 32 }, { label: 'Close the mouth', at: H, axis: [1, 0, 0], by: -20 }],
    view: [-0.5, 0.14],
  };
}

function pouch() {
  const pink = 'f49ab0', foot = 'd8388a', B = [1.12, 0.66, 0.3, 3.2], y0 = 0.68;
  // How far out the plush is at (x, y).
  const skin = (x, y) => B[2] * max(0, 1 - abs(x / B[0]) ** B[3] - abs((y - y0) / B[1]) ** B[3]) ** (1 / B[3]);
  const on = (x, y, d = 0) => [x, y, skin(x, y) + d];
  return {
    parts: [
      blob([...B, 0.985], pink, [0, y0, 0], { f: 'plush' }),
      // Short arms up at the corners, big feet below.
      blob([0.23, 0.21, 0.17], pink, [0.98, 1.2, 0.03], { r: [0, 0, -35], m: 1, f: 'plush' }),
      blob([0.31, 0.31, 0.17, 2.2], foot, [0.76, 0.33, 0.2], { r: [0, 14, -18], m: 1, f: 'plush' }),
      // Eyes sewn on: dark, white above, blue below. Cheeks and a small mouth, full of air.
      ...[1, -1].flatMap((s) => { const x = s * 0.125; return [blob([0.072, 0.158, 0.02], '3a1530', on(x, 0.99, 0.0), { f: 'satin', r: [-4, 0, 0] }), blob([0.05, 0.075, 0.014], 'f8f8fa', on(x, 1.055, 0.013), { r: [-6, 0, 0] }), blob([0.052, 0.06, 0.014], '7fb6e2', on(x, 0.9, 0.013), { r: [-2, 0, 0] })]; }),
      blob([0.115, 0.058, 0.018], 'e2538d', on(0.37, 0.93, -0.002), { m: 1, f: 'soft', r: [0, 5, 0] }),
      tube([on(-0.075, 0.8, 0.004), on(-0.045, 0.775, 0.004), on(0, 0.79, 0.004), on(0.045, 0.775, 0.004), on(0.075, 0.8, 0.004)], [0.011, 0.011], '4a1836'), ...[-1, 1].map((s) => tube([on(s * 0.077, 0.825, 0.004), on(s * 0.077, 0.775, 0.004)], [0.01, 0.01], '4a1836')),
      // The zip runs over the top and down both sides; a yellow star hangs from its pull.
      tube([[-1.05, 0.3, -0.09], [-1.115, 0.7, -0.09], [-1.02, 1.17, -0.09], [-0.6, 1.33, -0.09], [0, 1.345, -0.09], [0.6, 1.33, -0.09], [1.02, 1.17, -0.09], [1.115, 0.7, -0.09], [1.05, 0.3, -0.09]], [0.022, 0.022], 'f8c4cf', { f: 'satin' }),
      box([0.05, 0.09, 0.05, 0.012], 'b9bdc5', [1.14, 0.74, -0.09], { f: 'metal' }), tube([[1.15, 0.7, -0.09], [1.18, 0.64, -0.07]], [0.012, 0.012], 'b9bdc5', { f: 'metal' }), cut(star(0.13, 0.075), 0.07, 'f2d93a', [1.2, 0.55, -0.05], { e: 0.03, r: [0, 25, 10], f: 'plush' }),
      box([0.016, 0.07, 0.05, 0.004], '4b4fa0', [1.115, 0.42, -0.02], { r: [0, 0, -4] }),
    ],
    view: [-0.3, 0.14],
  };
}

function bag() {
  // A low boxy bag: teal sides with stamped stars, a white zip band over the top, pale green ends.
  const teal = '45c4c9', deep = '2b9fae', white = 'eef1f0', green = '9ddcc0', [w, h, d] = [1.1, 0.96, 0.4];
  const side = rounded([[-w, 0, 0.09], [w, 0, 0.09], [w - 0.02, h, 0.24], [-w + 0.02, h, 0.24]]);
  const stamps = range(5, (r) => range(9, (k) => [-0.86 + k * 0.215 + (r % 2) * 0.05, 0.16 + r * 0.155, (k + r) % 2])).flat().filter(([x, y]) => abs(x) < 0.95 && !(x > 0.42 && y < 0.5));
  const grip = (z) => [
    tube([[-0.42, h - 0.1, z], [-0.41, h + 0.18, z * 0.96], [-0.28, h + 0.46, z * 0.86], [0, h + 0.56, z * 0.82], [0.28, h + 0.46, z * 0.86], [0.41, h + 0.18, z * 0.96], [0.42, h - 0.1, z]], [0.05, 0.05], '3dbcc4', { f: 'satin' }),
    ...[-0.42, 0.42].flatMap((x) => [box([0.13, 0.2, 0.05, 0.018], white, [x, h - 0.1, z + sign(z) * 0.012]), ring([0.055, 0.013], 'b9bdc5', [x, h + 0.02, z], { f: 'metal' })]),
  ];
  const strap = smooth([[-1.16, 0.3], [-1.5, 0.42], [-1.52, 0.75], [-1.15, 0.98], [-0.6, 1.1], [0.1, 1.16], [0.75, 1.1], [1.32, 0.9], [1.62, 0.5], [1.5, 0.1], [1.22, -0.08]]);
  const tall = 0.2;
  const flower = [18, 26, 34, 42].map((i) => { const [a, b] = [strap[i - 1], strap[i + 1]], [x, z] = strap[i], yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * deg, n = [-(b[1] - a[1]), b[0] - a[0]], l = Math.hypot(...n); return cut(star(0.06, 0.032), 0.014, 'eccb3c', [x + (n[0] / l) * 0.026, tall / 2 + 0.02, z + (n[1] / l) * 0.026], { r: [0, yaw, 0], e: 0.003 }); });
  return {
    parts: [
      cut(side, d * 2 - 0.02, green, [0, 0.02, 0], { e: 0.05, f: 'satin' }),
      cut(side, 0.06, teal, [0, 0.02, d - 0.012], { e: 0.025, f: 'satin' }), cut(side, 0.06, teal, [0, 0.02, -d + 0.012], { e: 0.025, f: 'satin' }),
      // The white band: over the top and part way down each end; the zip along its middle.
      cut([...smooth([[-w - 0.02, 0.52], [-w - 0.015, 0.74], [-w + 0.05, 0.93], [-w + 0.22, h + 0.035], [0, h + 0.04], [w - 0.22, h + 0.035], [w - 0.05, 0.93], [w + 0.015, 0.74], [w + 0.02, 0.52]]), [w - 0.1, 0.52], [w - 0.2, 0.8], [-w + 0.2, 0.8], [-w + 0.1, 0.52]], d * 2 - 0.08, white, [0, 0.02, 0], { e: 0.02, f: 'satin' }),
      tube(smooth([[-w - 0.022, 0.62], [-w - 0.012, 0.76], [-w + 0.055, 0.95], [-w + 0.22, h + 0.06], [0, h + 0.064], [w - 0.22, h + 0.06], [w - 0.055, 0.95], [w + 0.012, 0.76], [w + 0.022, 0.62]], 2).map(([x, y]) => [x, y, 0]), [0.024, 0.024], '5d8f7c', { f: 'satin' }),
      ...stamps.map(([x, y, k], i) => (k ? cut(star(0.046, 0.023), 0.014, deep, [x, y, d + 0.02], { e: 0.003, r: [0, 0, (i * 23) % 40] }) : ring([0.034, 0.007], '34abb8', [x, y, d + 0.018]))),
      ...range(4, (q) => range(7, (k) => [-0.78 + k * 0.24 + (q % 2) * 0.12, 0.17 + q * 0.19])).flat().map(([x, y], i) => cut(star(0.05, 0.025), 0.014, deep, [x, y, -d - 0.02], { e: 0.003, r: [0, 0, (i * 23) % 40] })),
      // A little star with a face-like glow of its own in the corner: the bag's big stamp.
      cut(star(0.17, 0.095), 0.024, '37aebb', [0.7, 0.3, d + 0.022], { o: 1, e: 0.008, r: [0, 0, 10] }), ...[-0.03, 0.03].map((x) => blob([0.01, 0.026, 0.008], '1f7f8e', [0.7 + x, 0.315, d + 0.036])),
      ...grip(d + 0.03), ...grip(-d - 0.03),
      // Zip pulls at one end, a ring and clip at each.
      tube([[w + 0.02, 0.66, 0.02], [w + 0.05, 0.56, 0.05]], [0.014, 0.014], 'b9bdc5', { f: 'metal' }), cut(star(0.07, 0.04), 0.03, 'c9cdd4', [w + 0.07, 0.48, 0.06], { r: [0, 70, 0], e: 0.008, f: 'metal' }),
      ...[1, -1].flatMap((s) => [box([0.05, 0.12, 0.1, 0.015], white, [s * (w + 0.01), 0.78, s > 0 ? -0.2 : 0.2]), ring([0.05, 0.012], 'b9bdc5', [s * (w + 0.05), 0.7, s > 0 ? -0.2 : 0.2], { r: [0, 90, 0], f: 'metal' })]),
      tube([[-w - 0.05, 0.66, 0.2], [-w - 0.08, 0.5, 0.24], [-w - 0.09, 0.4, 0.28]], [0.022, 0.028], 'b9bdc5', { f: 'metal' }), tube([[w + 0.05, 0.66, -0.2], [w + 0.09, 0.45, -0.16], [w + 0.12, 0.24, -0.1]], [0.022, 0.028], 'b9bdc5', { f: 'metal' }),
      box([0.05, 0.24, 0.16, 0.015], white, [-w - 0.1, 0.3, 0.3], { r: [10, 0, 0] }), box([0.05, 0.2, 0.16, 0.015], white, [w + 0.13, 0.2, -0.09]),
      // The long strap, lying round the front on its edge.
      ribbon(strap, 0.03, tall, '4cc3dc', tall / 2, { f: 'satin' }), ...flower,
      box([0.05, tall + 0.05, 0.07, 0.012], 'b9bdc5', [-1.36, tall / 2 + 0.02, 0.87], { r: [0, -30, 0], f: 'metal' }), box([0.05, tall + 0.05, 0.07, 0.012], 'b9bdc5', [1.53, tall / 2 + 0.02, 0.68], { r: [0, 58, 0], f: 'metal' }),
    ],
    view: [-0.35, 0.24],
  };
}

function card() {
  // 15 by 11 mm, standing on its long edge; the ridge to pull it by at the left, gold contacts behind.
  const red = 'd42c28', o = [
    [-1.5, 0.1], [-1.47, 0.03], [-1.4, 0], [-0.44, 0], [-0.36, 0.11], [-0.12, 0.11], [-0.1, 0.0], [0.18, 0], [0.46, 0.27], [1.4, 0.27], [1.47, 0.3], [1.5, 0.37], [1.5, 2.1], [1.47, 2.17], [1.4, 2.2], [-1.4, 2.2], [-1.47, 2.17], [-1.5, 2.1],
  ];
  const curve = range(13, (i) => { const y = 0.03 + (i / 12) * 2.14; return [-1.235 + 0.075 * (1 - ((y - 1.1) / 1.1) ** 2), y]; });
  return {
    parts: [
      cut(o, 0.17, red, [0, 0, 0], { e: 0.03, f: 'satin' }),
      // The thicker end, and the pale line that bounds it.
      cut([[-1.47, 0.07], [-1.4, 0.03], ...curve, [-1.4, 2.17], [-1.47, 2.13]], 0.06, 'dc3630', [0, 0, 0.075], { e: 0.025, f: 'satin' }),
      cut([...curve.map(([x, y]) => [x - 0.004, y]), ...curve.map(([x, y]) => [x + 0.045, y]).reverse()], 0.03, 'f2c4c0', [0, 0, 0.082], { e: 0.004, f: 'satin' }),
      // A bare white round where its mark is.
      cyl([0.4, 0.4, 0.02, 0.006], 'f7f5f2', [0.17, 1.1, 0.09], { r: FACE, f: 'satin' }),
      // The back: black, two rows of contacts.
      cut(o.map(([x, y]) => [x * 0.975, 0.03 + y * 0.973]), 0.02, '17181b', [0, 0, -0.084], { e: 0.005, f: 'satin' }),
      ...range(8, (i) => box([0.36, 0.15, 0.014, 0.02], 'd9b45a', [1.2, 0.52 + i * 0.208, -0.096], { f: 'gloss' })), ...range(8, (i) => box([0.2, 0.13, 0.014, 0.02], 'd9b45a', [0.68, 0.6 + i * 0.19, -0.096], { f: 'gloss' })),
    ],
    view: [-0.35, 0.12],
  };
}

function virtualBoy() {
  // A red visor on a two-legged stand, black below and behind; the eyepiece looks back.
  const red = 'b32232', black = '1c1d20', Y = 1.96, o = (l) => l.map(([x, y]) => [x, y]);
  const shell = (k) => even([[0, 0.74], [0.8 * k, 0.74], [0.86 * k, 0.7], [0.97 * k, 0.3], [0.96 * k, 0.24], [0.42 * k, 0.24], [0.2 * k, 0.34], [0, 0.4]]);
  return {
    parts: [
      // The red front, its cheeks drawn back, and the raised brow on top.
      cut(o(shell(1)), 0.62, red, [0, Y, 0.2], { e: 0.075, f: 'gloss' }), cut(o(shell(0.9)).map(([x, y]) => [x, y * 0.93 + 0.03]), 0.3, red, [0, Y, 0.42], { e: 0.07, f: 'gloss' }),
      cut([[-0.5, 0.7], [0.5, 0.7], [0.42, 0.79], [-0.42, 0.79]], 0.5, red, [0, Y, 0.16], { e: 0.03, f: 'gloss' }), box([0.36, 0.05, 0.24, 0.02], '9a9ea6', [0, Y + 0.8, 0.2], { f: 'metal' }), box([0.16, 0.05, 0.1, 0.016], '2b2c31', [0, Y + 0.822, 0.2]), box([0.2, 0.02, 0.06, 0.008], black, [0.3, Y + 0.795, 0.2], { m: 1 }),
      // The seam under the brow line, vents and a dial at each cheek.
      cyl([0.07, 0.07, 0.07, 0.015], '2b2c31', [0.985, Y + 0.33, 0.12], { r: [0, 0, 90], m: 1, f: 'rubber' }),
      // The black chin, with its notch.
      cut(o(even([[0, 0.38], [0.2, 0.32], [0.42, 0.25], [0.985, 0.27], [0.985, 0.17], [0.88, 0.1], [0.6, 0.0], [0.26, -0.03], [0, -0.03]])), 0.66, black, [0, Y, 0.17], { e: 0.03, f: 'satin' }),
      cut(o(even([[0, 0.0], [0.4, 0.0], [0.34, -0.12], [0, -0.12]])), 0.4, '232428', [0, Y, 0.14], { e: 0.02 }), ...range(7, (i) => box([0.024, 0.06, 0.02, 0.005], '0b0b0d', [-0.21 + i * 0.07, Y - 0.06, 0.344])),
      // The back half and its rubber eyeshade.
      cut(o(even([[0, 0.72], [0.8, 0.7], [0.95, 0.4], [0.93, 0.16], [0.6, 0.02], [0, 0.02]])), 0.3, black, [0, Y, -0.2], { e: 0.05, f: 'matte' }), box([0.12, 0.3, 0.3, 0.03], '2b2c31', [0.94, Y + 0.36, -0.16], { m: 1, f: 'satin' }),
      cut(rounded([[-0.8, 0.12, 0.2], [-0.2, 0.06, 0.05], [0, 0.17, 0.1], [0.2, 0.06, 0.05], [0.8, 0.12, 0.2], [0.86, 0.66, 0.22], [-0.86, 0.66, 0.22]]), 0.4, '141518', [0, Y, -0.5], { e: 0.03, f: 'rubber', h: [rounded([[-0.68, 0.2, 0.14], [-0.16, 0.16, 0.05], [0, 0.26, 0.08], [0.16, 0.16, 0.05], [0.68, 0.2, 0.14], [0.73, 0.58, 0.16], [-0.73, 0.58, 0.16]])] }),
      box([1.4, 0.44, 0.02, 0.01], '08080a', [0, Y + 0.38, -0.36], { f: 'matte' }), box([0.48, 0.2, 0.02, 0.012], '6e1a22', [0.32, Y + 0.4, -0.375], { m: 1, f: 'gloss' }), box([0.05, 0.3, 0.06, 0.012], '141518', [0, Y + 0.38, -0.39]),
      // The clamp with its two screws, down to the head of the stand.
      box([0.38, 0.14, 0.32, 0.03], '232428', [0, Y - 0.17, 0.08]), box([0.2, 0.2, 0.2, 0.03], black, [0, Y - 0.29, 0.08]), cyl([0.055, 0.055, 0.36, 0.01], '2b2c31', [0, Y - 0.31, 0.08], { r: [0, 0, 90] }), cyl([0.1, 0.1, 0.09, 0.02], '26272b', [-0.24, Y - 0.31, 0.08], { r: [0, 0, 90], f: 'rubber' }), cyl([0.07, 0.07, 0.06, 0.02], '26272b', [0.22, Y - 0.31, 0.08], { r: [0, 0, 90], f: 'rubber' }),
      cyl([0.05, 0.05, 0.22, 0.01], '3a3c42', [0, Y - 0.46, 0.08], { f: 'metal' }), cut([[-0.13, -0.09], [0.13, -0.09], [0.16, 0.0], [0.1, 0.1], [-0.1, 0.1], [-0.16, 0.0]], 0.2, black, [0, 1.36, 0.08], { e: 0.03 }),
      // Two thin legs, thicker below the knee, each on a long foot with a round end.
      tube([[0.07, 1.32, 0.08], [0.4, 0.94, 0.08]], [0.026, 0.026], '2b2c31', { m: 1, f: 'metal' }), tube([[0.36, 0.98, 0.08], [0.6, 0.68, 0.08], [0.84, 0.32, 0.08]], [0.045, 0.062], black, { m: 1 }),
      tube([[0.82, 0.36, 0.08], [0.9, 0.18, -0.12], [0.86, 0.06, -0.36]], [0.05, 0.036], black, { m: 1 }), tube([[0.82, 0.36, 0.08], [0.82, 0.18, 0.3], [0.68, 0.07, 0.6]], [0.05, 0.036], black, { m: 1 }), tube([[0.86, 0.055, -0.36], [0.68, 0.055, 0.6]], [0.026, 0.026], black, { m: 1 }),
      blob([0.066, 0.066, 0.066], '26272b', [0.67, 0.066, 0.63], { m: 1, f: 'rubber' }), blob([0.056, 0.056, 0.056], '26272b', [0.865, 0.056, -0.38], { m: 1, f: 'rubber' }),
    ],
    view: [-0.4, 0.14],
  };
}

const rest = {
  'g-nintendo-00045496885946': camera(), 'g-nintendo-00810050913423': piranha(), 'g-nintendo-00810050914376': pouch(), 'g-nintendo-00617885166013': bag(), 'g-nintendo-00198957108983': card(), 'g-nintendo-00045496884758': virtualBoy(),
};

export default { ...mice, ...keyboards, ...pads, ...pairs, ...controllers, ...rest };
