/**
 * Board games and puzzles: each one's own playing pieces, set out as a small scene of our own.
 * Shapes and colours by eye from what is known of the pieces; no artwork, letters, numbers or characters.
 */
import { Euler, Quaternion, Vector3 } from 'three';
import { blob, box as softBox, cap, cut, cyl, hull, place, ring, rounded, star, tube, turn } from '../kit.mjs';

const RAD = Math.PI / 180;
/** A box. Thin ones have a plain edge: there are hundreds here, and a round corner on each would be ten times as heavy. */
const box = ([w, h, d, r = 0.02], c, at, o) => {
  const thin = Math.min(w, h, d);
  return thin >= 0.06 ? softBox([w, h, d, r], c, at, o) : cut([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], d, c, at, { e: Math.min(r, thin * 0.3), ...o });
};
const UP = [-90, 0, 0];
const turnOf = ([x, y, z]) => new Quaternion().setFromEuler(new Euler(x * RAD, y * RAD, z * RAD));
/** Turns a list of parts as one about the origin, then moves it. Not for mirrored parts. */
const as = (parts, at = [0, 0, 0], r = [0, 0, 0]) => {
  const all = turnOf(r);
  return parts.map((q) => {
    const e = new Euler().setFromQuaternion(all.clone().multiply(turnOf(q.r ?? [0, 0, 0])));
    const p = new Vector3(...(q.at ?? [0, 0, 0])).applyQuaternion(all);
    return { ...q, at: [p.x + at[0], p.y + at[1], p.z + at[2]], r: [e.x / RAD, e.y / RAD, e.z / RAD] };
  });
};
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
const round = (r, n = 24, [x, y] = [0, 0]) => Array.from({ length: n }, (_, i) => [+(x + r * Math.cos((i * 2 * Math.PI) / n)).toFixed(4), +(y + r * Math.sin((i * 2 * Math.PI) / n)).toFixed(4)]);
const rect = (w, h, r = 0) => rounded([[-w / 2, -h / 2, r], [w / 2, -h / 2, r], [w / 2, h / 2, r], [-w / 2, h / 2, r]]);
/** Few points for a card's corner: there are many cards. */
const soft = (w, h, r) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b], i) => [0, 1, 2, 3].map((k) => { const t = (180 + i * 90 + k * 30) * RAD; return [+(a * (w / 2 - r) + r * Math.cos(t)).toFixed(4), +(b * (h / 2 - r) + r * Math.sin(t)).toFixed(4)]; }));
const both = (half) => [...half, ...half.slice().reverse().filter(([x]) => x > 0.0001).map(([x, y]) => [-x, y])];
/** Lying flat: an outline seen from above (its y is away from the viewer), standing on `at`. */
const lay = (p, d, c, [x, y, z], o = {}) => cut(p, d, c, [x, y + d / 2, z], { e: 0.006, r: UP, ...o });
const disc = (r, h, c, at, o) => lay(round(r), h, c, at, o);
const pebble = (r, h, c, at, o) => lay(round(r, 12), h, c, at, { e: h / 2.2, f: 'gloss', ...o });
const ball = (r, c, at, o) => cap([r, 0.001], c, at, o);

/** A winding band from x0 to x1, seen from above; `f` gives how near it is to the viewer. */
const ribbon = (f, x0, x1, w, n = 26) => { const at = (i, s) => { const x = x0 + ((x1 - x0) * i) / (n - 1); return [+x.toFixed(4), +(s * w - f(x)).toFixed(4)]; }; return [...Array.from({ length: n }, (_, i) => at(i, -1)), ...Array.from({ length: n }, (_, i) => at(n - 1 - i, 1))]; };

/** A playing card, facing the viewer, its middle at the origin: a border, a face, and what is on it. */
const card = (w, h, edge, face, on = [], back = edge) => [
  cut(soft(w, h, w * 0.09), 0.014, edge, [0, 0, 0], { e: 0.003, f: 'satin' }),
  ...(face ? [cut(soft(w * 0.87, h * 0.91, w * 0.06), 0.006, face, [0, 0, 0.008], { e: 0.001 })] : []),
  ...(back !== edge ? [cut(soft(w * 0.87, h * 0.91, w * 0.06), 0.006, back, [0, 0, -0.008], { e: 0.001 })] : []),
  ...on.map((q) => ({ ...q, at: [q.at[0], q.at[1], q.at[2] + 0.014] })),
];
/** Leaning back on a strut of its own; `at` is the foot of its front. */
const propped = (parts, h, at, lean = 16, yaw = 0, wood = '6b4a30') => {
  const a = lean * RAD, up = h * 0.62;
  const foot = [[0, 0], [-h * 0.42, 0], [-Math.sin(a) * up, Math.cos(a) * up]];
  return as([...as(parts.map((q) => ({ ...q, at: [q.at[0], q.at[1] + h / 2, q.at[2]] })), [0, 0, 0], [-lean, 0, 0]), cut(foot.map(([z, y]) => [z - 0.012, y]), 0.05, wood, [0, 0, 0], { r: [0, -90, 0], e: 0.004, f: 'matte' })], at, [0, yaw, 0]);
};
const flat = (parts, at, yaw = 0) => as(as(parts, [0, 0.008, 0], UP), at, [0, yaw, 0]);
const pile = (w, h, n, c, at, yaw = 0, top) => flat([...many(n, (i) => cut(soft(w, h, w * 0.09), 0.013, i % 2 ? 'cfd2d8' : c, [((i * 7) % 3 - 1) * 0.004, 0, i * 0.014], { e: 0.003 })), ...as(top ?? card(w, h, c), [0, 0, n * 0.014])], at, yaw);

const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]] };
/** A die standing on `at`: what is on top and in front; its other sides follow. */
const die = (s, c, pip, [top, front, side], at, yaw = 0, o = { f: 'gloss' }) => {
  const face = (n, r) => as(PIPS[n].map(([a, b]) => cut(round(s * 0.095, 10), 0.012, pip, [a * s * 0.26, b * s * 0.26, s / 2], { e: 0.003 })), [0, 0, 0], r);
  return as([box([s, s, s, s * 0.14], c, [0, 0, 0], o), ...face(front, [0, 0, 0]), ...face(7 - front, [0, 180, 0]), ...face(side, [0, 90, 0]), ...face(7 - side, [0, -90, 0]), ...face(top, [-90, 0, 0]), ...face(7 - top, [90, 0, 0])], [at[0], at[1] + s / 2, at[2]], [0, yaw, 0]);
};

const MEEPLE = both([[0, 1], [0.12, 0.97], [0.18, 0.86], [0.15, 0.73], [0.22, 0.67], [0.44, 0.58], [0.5, 0.48], [0.44, 0.39], [0.25, 0.37], [0.3, 0.24], [0.43, 0.05], [0.38, 0], [0.14, 0], [0, 0.15]]);
const scaled = (p, k) => p.map(([x, y]) => [+(x * k).toFixed(4), +(y * k).toFixed(4)]);
const meeple = (h, c, at, yaw = 0) => as([cut(scaled(MEEPLE, h), h * 0.3, c, [0, 0, 0], { o: 1, e: h * 0.05, f: 'satin' })], at, [0, yaw, 0]);
/** Small flat wooden animals. */
const HARE = [[-0.3, 0], [0.34, 0], [0.36, 0.08], [0.24, 0.14], [0.28, 0.34], [0.2, 0.52], [0.34, 0.6], [0.36, 0.72], [0.24, 0.8], [0.2, 1.08], [0.12, 1.12], [0.08, 0.84], [0.02, 1.1], [-0.06, 1.1], [-0.02, 0.76], [-0.02, 0.58], [-0.24, 0.42], [-0.34, 0.24], [-0.42, 0.2], [-0.42, 0.1]];
const TORTOISE = [[-0.42, 0], [-0.26, 0], [-0.22, 0.1], [0.16, 0.1], [0.2, 0], [0.36, 0], [0.38, 0.16], [0.5, 0.26], [0.64, 0.3], [0.66, 0.44], [0.54, 0.52], [0.42, 0.44], [0.34, 0.36], [0.2, 0.54], [-0.04, 0.62], [-0.28, 0.5], [-0.44, 0.26], [-0.54, 0.14]];
const SQUIRREL = [[-0.12, 0], [0.32, 0], [0.34, 0.08], [0.24, 0.14], [0.3, 0.34], [0.2, 0.52], [0.36, 0.62], [0.34, 0.74], [0.22, 0.84], [0.16, 0.94], [0.1, 0.84], [0, 0.72], [-0.02, 0.5], [-0.1, 0.34], [-0.16, 0.56], [-0.14, 0.8], [-0.28, 0.94], [-0.44, 0.84], [-0.48, 0.56], [-0.4, 0.24]];
const SKUNK = [[-0.3, 0], [-0.12, 0], [-0.08, 0.1], [0.16, 0.1], [0.2, 0], [0.36, 0], [0.38, 0.14], [0.56, 0.1], [0.66, 0.16], [0.6, 0.27], [0.46, 0.38], [0.38, 0.44], [0.3, 0.38], [0.08, 0.42], [-0.1, 0.42], [-0.06, 0.6], [0.06, 0.74], [0.04, 0.92], [-0.14, 1.0], [-0.36, 0.94], [-0.5, 0.74], [-0.5, 0.44], [-0.4, 0.22]];
const HEDGEHOG = [[-0.36, 0], [0.3, 0], [0.34, 0.1], [0.52, 0.16], [0.42, 0.28], [0.3, 0.36], [0.22, 0.52], [0.08, 0.5], [0, 0.6], [-0.12, 0.52], [-0.24, 0.54], [-0.3, 0.4], [-0.42, 0.34], [-0.4, 0.2], [-0.48, 0.12]];
const animal = (p, h, c, at, yaw = 0) => as([cut(scaled(p, h), h * 0.3, c, [0, 0, 0], { o: 1, e: h * 0.045, f: 'satin' })], at, [0, yaw, 0]);

/** The travel case of a small puzzle: a tray with its hinged clear lid standing open behind. */
const caseOf = (w, d, c, floor) => {
  const h = 0.13, lid = 0.1, W = w + 0.16, L = d + 0.16;
  return {
    parts: [
      lay(rect(W, L, 0.09), h - 0.03, c, [0, 0, 0], { e: 0.02, f: 'satin' }),
      cut(rect(W, L, 0.09), 0.06, c, [0, h - 0.03, 0], { r: UP, e: 0.012, f: 'satin', h: [rect(w + 0.03, d + 0.03, 0.04)] }),
      lay(rect(w + 0.05, d + 0.05, 0.03), 0.012, floor, [0, h - 0.034, 0], { e: 0.002, f: 'matte' }),
      box([0.3, 0.05, 0.05, 0.02], c, [0, h - 0.03, -L / 2 - 0.02]),
      ...as([
        cut(rect(W, L, 0.09), 0.02, 'dfe8f2', [0, L / 2, 0], { f: 'clear', e: 0.004 }),
        cut(rect(W, L, 0.09), lid, 'eef4fb', [0, L / 2, 0.05], { f: 'clear', e: 0.004, h: [rect(W - 0.05, L - 0.05, 0.07)] }),
        cut(rect(W + 0.01, L + 0.01, 0.09), 0.02, 'c9d3df', [0, L / 2, lid + 0.005], { e: 0.006, f: 'satin', h: [rect(W - 0.06, L - 0.06, 0.07)] }),
      ], [0, h + 0.02, -L / 2 - 0.02], [-14, 0, 0]),
    ],
    y: h - 0.022,
  };
};
/** Reads pieces off a small map: every letter a piece. */
const cellsOf = (map) => map.flatMap((row, j) => [...row].map((k, i) => ({ k, i, j }))).filter(({ k }) => k !== '.' && k !== ' ');
const linksOf = (map) => cellsOf(map).flatMap(({ k, i, j }) => [[1, 0], [0, 1]].filter(([a, b]) => map[j + b]?.[i + a] === k).map(([a, b]) => ({ k, i: i + a / 2, j: j + b / 2, a, b })));

/* ---------- puzzles ---------- */

const FIT = { A: 'e23b35', B: 'f5c927', C: '2f7fd6', D: '3fb24d', E: 'f0862c', F: '8a4cc0', G: '35bfd0', H: 'f27fb2', I: '9ccb3b', J: '2b4fb0' };
const balls = (map, s, colours, at = [0, 0, 0]) => [
  ...cellsOf(map).map(({ k, i, j }) => ball(s * 0.47, colours[k], [at[0] + i * s, at[1], at[2] + j * s], { f: 'gloss' })),
  ...linksOf(map).map(({ k, i, j, a }) => box([a ? s * 0.6 : s * 0.42, s * 0.42, a ? s * 0.42 : s * 0.6, 0.02], colours[k], [at[0] + i * s, at[1], at[2] + j * s], { f: 'gloss' })),
];
function iqFit() {
  const s = 0.16, w = 1.6, d = 0.8;
  const tray = caseOf(w, d, '2c3f8f', '1b2659');
  const at = [-w / 2 + s / 2, tray.y + 0.055, -d / 2 + s / 2];
  const map = ['AAAABCCCCD', 'ABBBBCEEED', 'FFFGGGE..D', 'F.F.G...DD', '..........'];
  // A loose piece: a bar with holes along it, one ball on one side of it and two on the next.
  const loose = (c, n, one, two) => [
    cut(rect(n * s - 0.012, s * 0.86, s * 0.4).map(([a, b]) => [a + ((n - 1) * s) / 2, b]), s * 0.74, c, [0, 0, 0], { e: 0.02, f: 'gloss', h: Array.from({ length: n }, (_, i) => round(s * 0.2, 16, [i * s, 0])) }),
    ...one.map((i) => ball(s * 0.47, c, [i * s, s * 0.8, 0], { f: 'gloss' })), ...two.map((i) => ball(s * 0.47, c, [i * s, 0, s * 0.74], { f: 'gloss' })),
  ];
  return {
    parts: [
      ...tray.parts,
      ...many(50, (i) => cellsOf(map).some((q) => q.i === i % 10 && q.j === Math.floor(i / 10)) ? [] : [cut(round(s * 0.36, 16), 0.008, '0f1636', [at[0] + (i % 10) * s, tray.y + 0.006, at[2] + Math.floor(i / 10) * s], { r: UP, e: 0.002 })]),
      ...balls(map, s, FIT, at),
      ...as(loose(FIT.H, 4, [0], [1, 3]), [-0.78, 0.075, 0.68], [0, 12, 0]),
      ...as(loose(FIT.I, 3, [2], [0, 1]), [-0.1, 0.075, 0.72], [0, -8, 0]),
      ...as(loose(FIT.J, 4, [1], [0, 2]), [0.4, 0.075, 0.66], [0, 10, 0]),
    ],
    view: [-0.5, 0.55],
  };
}

function iqTwins() {
  const s = 0.17, w = 1.62, d = 0.86;
  const tray = caseOf(w, d, 'eceef2', '3a3f4b');
  // Flat links with a hole in each: twins of one colour, the second made to lie on the slant.
  const piece = (spots, c, at, yaw = 0) => as([
    ...spots.map(([i, j]) => cut(round(s * 0.47, 20), 0.075, c, [i * s, 0, j * s], { r: UP, e: 0.014, f: 'gloss', h: [round(s * 0.2, 14)] })),
    ...spots.slice(1).map(([i, j], n) => { const [a, b] = spots[n]; return box([i === a ? s * 0.5 : s * 0.34, 0.06, i === a ? s * 0.34 : s * 0.5, 0.01], c, [((i + a) / 2) * s, 0, ((j + b) / 2) * s], { f: 'gloss' }); }),
  ], at, [0, yaw, 0]);
  const y = tray.y + 0.045, q = s * Math.SQRT1_2;
  const pegs = (spots, at, yaw) => as(spots.map(([i, j]) => cyl([0.024, 0.028, 0.09, 0.01], 'dfe3ea', [i * s, 0.012, j * s], { f: 'satin' })), at, [0, yaw, 0]);
  const L = [[0, 0], [1, 0], [2, 0], [2, 1]], I = [[0, 0], [1, 0], [2, 0]], Z = [[0, 0], [1, 0], [1, 1], [2, 1]], V = [[0, 0], [0, 1], [1, 1]], S = [[0, 1], [0, 0], [1, 0], [2, 0]];
  const on = (spots, c, at, yaw = 0) => [...piece(spots, c, at, yaw), ...pegs(spots, at, yaw)];
  const x = -w / 2 + s / 2 + 0.01, z = -d / 2 + s / 2 + 0.01;
  return {
    parts: [
      ...tray.parts,
      ...on(L, 'e5413b', [x, y, z]), ...on(V, '3f9be0', [x, y, z + s]), ...on(Z, 'f6c52c', [x + s * 0.02, y, z + s * 3]),
      ...pegs([[1, 1], [2, 2], [1, 2], [3, 3], [3, 0], [3, 1]], [x, y - 0.03, z], 0),
      ...on(L, 'e5413b', [0.02, y, -0.1], 45), ...on(I, '49b75a', [0.18, y, 0.17], 45),
      ...on(Z, 'f6c52c', [0.62, y, -0.32], -45),
      ...pegs([[0, 0], [1, 0], [2, 0], [2, -1]], [0.42, y - 0.03, 0.17 + q * 0.4], 45),
      ...piece(V, '3f9be0', [-0.6, 0.04, 0.68], 45), ...piece(I, '49b75a', [-0.24, 0.04, 0.7], 0), ...piece(S, 'a35bc9', [0.28, 0.04, 0.64], 0), ...as(piece(S, 'a35bc9', [0, 0, 0]), [0.86, 0.04, 0.72], [0, 45, 0]),
    ],
    view: [-0.5, 0.6],
  };
}

function iqCircuit() {
  const s = 0.2, w = 1.6, d = 0.8;
  const tray = caseOf(w, d, '24303f', '39475a');
  const map = ['AAABBCCC', 'ADDDBBCE', 'FFFDGG.E', '.FHHHG.E'];
  const tint = { A: '2f6fd0', B: '7a4bb8', C: '2aa7a0', D: 'd8433f', E: '4aa84c', F: 'e2792c', G: 'c8468f', H: '3d57b8' };
  // One line over all of them, closed on itself where the pieces are laid.
  const way = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [4, 1], [5, 1], [5, 2], [5, 3], [4, 3], [3, 3], [2, 3], [2, 2], [1, 2], [0, 2], [0, 1]];
  const more = [[5, 0], [6, 0], [7, 0], [7, 1], [7, 2], [7, 3]];
  const x = -w / 2 + s / 2, z = -d / 2 + s / 2, y = tray.y + 0.04;
  const tile = (m, colours, at) => [
    ...cellsOf(m).map(({ k, i, j }) => box([s * 0.965, 0.07, s * 0.965, 0.018], colours[k], [at[0] + i * s, at[1], at[2] + j * s], { f: 'gloss' })),
    ...linksOf(m).map(({ k, i, j, a }) => box([a ? s * 0.5 : s * 0.9, 0.064, a ? s * 0.9 : s * 0.5, 0.004], colours[k], [at[0] + i * s, at[1], at[2] + j * s], { f: 'gloss' })),
  ];
  const wire = (spots, at, closed) => [
    ...spots.slice(closed ? 0 : 1).map((p, n) => { const o = closed ? spots[(n + 1) % spots.length] : spots[n]; return box([Math.abs(p[0] - o[0]) * s + 0.036, 0.016, Math.abs(p[1] - o[1]) * s + 0.036, 0.007], 'ffd83a', [at[0] + ((p[0] + o[0]) / 2) * s, at[1] + 0.037, at[2] + ((p[1] + o[1]) / 2) * s], { f: 'glow' }); }),
    ...(closed ? [] : [spots[0], spots.at(-1)].map(([i, j]) => cut(round(0.045, 16), 0.02, 'ffd83a', [at[0] + i * s, at[1] + 0.038, at[2] + j * s], { r: UP, e: 0.004, f: 'glow' }))),
  ];
  const loose = (m, c, spots, at, yaw) => as([...tile(m, { X: c }, [0, 0, 0]), ...wire(spots, [0, 0, 0])], at, [0, yaw, 0]);
  return {
    parts: [
      ...tray.parts, ...tile(map, tint, [x, y, z]), ...wire(way, [x, y, z], true), ...wire(more, [x, y, z]),
      ...[[6, 2], [6, 3], [0, 3]].map(([i, j]) => cut(round(0.036, 14), 0.01, 'ffd83a', [x + i * s, tray.y + 0.008, z + j * s], { r: UP, e: 0.002, f: 'glow' })),
      ...loose(['XXX', '..X'], '1f9ed8', [[0, 0], [1, 0], [2, 0], [2, 1]], [-0.62, 0.036, 0.66], 14), ...loose(['XX', '.X'], 'e0a32a', [[0, 0], [1, 0], [1, 1]], [0.28, 0.036, 0.66], -16),
    ],
    view: [-0.45, 0.62],
  };
}

const cog = (r, n, tooth = 0.045) => Array.from({ length: n * 4 }, (_, i) => { const a = ((Math.floor(i / 4) + [0, 0.26, 0.5, 0.76][i % 4]) * 2 * Math.PI) / n, q = i % 4 === 1 || i % 4 === 2 ? r : r - tooth; return [+(q * Math.cos(a)).toFixed(4), +(q * Math.sin(a)).toFixed(4)]; });
function iqGears() {
  const w = 1.5, d = 0.86;
  const tray = caseOf(w, d, 'e9ecf1', '5a6272');
  const y = tray.y, s = 0.2;
  const wheel = (x) => [cut(cog(0.3, 18), 0.05, '39404e', [x, y + 0.065, 0.02], { r: UP, e: 0.008, f: 'satin' }), cut(round(0.21, 28), 0.02, 'f2b632', [x, y + 0.095, 0.02], { r: UP, e: 0.006, f: 'gloss' }), cut(round(0.05, 16), 0.05, '39404e', [x, y + 0.105, 0.02], { r: UP, e: 0.01 }), box([0.05, 0.03, 0.13, 0.012], 'fff2cf', [x, y + 0.1, -0.1])];
  // A piece: a flat arm, with its gears (one or two) turning on it.
  const arm = (spots, gears, c, at, yaw = 0) => as([
    ...spots.map(([i, j]) => cut(round(s * 0.46, 20), 0.045, c, [i * s, 0.022, j * s], { r: UP, e: 0.008, f: 'gloss' })),
    ...spots.slice(1).map(([i, j], n) => { const [a, b] = spots[n]; return box([i === a ? s * 0.6 : s, 0.042, i === a ? s : s * 0.6, 0.008], c, [((i + a) / 2) * s, 0.021, ((j + b) / 2) * s], { f: 'gloss' }); }),
    ...gears.flatMap(([i, j, t = 0]) => [cut(cog(0.118, 8, 0.036), 0.05, c, [i * s, 0.072, j * s], { r: [-90, 0, t], e: 0.008, f: 'gloss' }), cut(round(0.034, 14), 0.024, 'ffffff', [i * s, 0.102, j * s], { r: UP, e: 0.006 })]),
  ], at, [0, yaw, 0]);
  const g = [-0.3, y + 0.004, -0.3];
  return {
    parts: [
      ...tray.parts, ...wheel(-0.66), ...wheel(0.66),
      ...arm([[0, 0], [0, 1], [1, 1]], [[0, 1, 10]], 'e5413b', g), ...arm([[1, 0], [2, 0], [3, 0]], [[1, 0, 0], [3, 0, 14]], '3b82dc', g), ...arm([[2, 1], [3, 1], [3, 2]], [[2, 1, 18], [3, 2, 0]], '43b356', g),
      ...arm([[0, 2], [0, 3], [1, 3]], [[0, 2, 20], [1, 3, 8]], 'f18b2d', g), ...arm([[1, 2], [2, 2]], [[1, 2, 0]], '9a56c4', g),
      cut(round(0.035, 14), 0.02, 'c4cad4', [0.1, y + 0.01, 0.3], { r: UP, e: 0.004 }), cut(round(0.035, 14), 0.02, 'c4cad4', [0.3, y + 0.01, 0.3], { r: UP, e: 0.004 }),
      ...arm([[0, 0], [1, 0], [2, 0]], [[0, 0, 0], [2, 0, 12]], 'f4cb33', [-0.6, 0, 0.72], 10), ...arm([[0, 0], [1, 0], [1, 1]], [[1, 0, 6]], '35bfd0', [0.26, 0, 0.66], -14),
    ],
    view: [-0.45, 0.62],
  };
}

function trickLock() {
  const gold = 'b98a3c', dark = '7a5522', y = 0.5;
  const front = [[-0.47, 0.36, 0.1], [-0.5, -0.12, 0.2], [-0.3, -0.5, 0.12], [0.3, -0.5, 0.12], [0.5, -0.12, 0.2], [0.47, 0.36, 0.1]];
  const plate = front.map(([a, b, r]) => [a * 0.82, b * 0.82, r * 0.82]);
  const rim = (z) => cut(rounded(front.map(([a, b, r]) => [a * 0.96, b * 0.96, r])), 0.02, 'd9ad5a', [0, y, z], { e: 0.006, f: 'metal', h: [rounded(plate)] });
  const key = [
    ring([0.15, 0.036], gold, [0, 0.62, 0], { f: 'metal' }), ring([0.055, 0.022], gold, [0, 0.41, 0], { f: 'metal' }),
    cyl([0.034, 0.034, 0.52, 0.01], gold, [0, 0.14, 0], { f: 'metal' }), cyl([0.052, 0.052, 0.04, 0.012], gold, [0, 0.35, 0], { f: 'metal' }), cyl([0.052, 0.052, 0.03, 0.01], gold, [0, 0.29, 0], { f: 'metal' }),
    cut([[0, 0], [0.17, 0], [0.17, 0.07], [0.12, 0.07], [0.12, 0.11], [0.17, 0.11], [0.17, 0.2], [0, 0.2]], 0.04, gold, [0.02, -0.1, 0], { e: 0.006, f: 'metal' }),
  ];
  return {
    parts: [
      cut(rounded(front), 0.3, gold, [0, y, 0], { e: 0.035, f: 'metal' }), rim(0.152), rim(-0.152),
      { ...tube([[-0.27, 0.56, 0], [-0.27, 1.02, 0], [-0.2, 1.22, 0], [0, 1.31, 0], [0.2, 1.22, 0], [0.27, 1.02, 0], [0.27, 0.56, 0]], [0.062, 0.062], 'c3c8d0', { f: 'metal' }), j: 0 },
      cyl([0.1, 0.11, 0.05, 0.015], dark, [-0.27, 0.865, 0], { f: 'metal', m: 1 }),
      cut(round(0.15, 32), 0.03, dark, [0, y - 0.02, 0.158], { e: 0.008, f: 'metal' }), ring([0.15, 0.014], 'e6c27a', [0, y - 0.02, 0.168], { f: 'metal' }),
      cut([...round(0.045, 16).slice(-3), ...round(0.045, 16).slice(0, 12), [-0.034, -0.11], [0.034, -0.11]], 0.012, '0c0a08', [0, y, 0.178], { e: 0.002, f: 'matte' }),
      ...[[-0.33, 0.22], [0.33, 0.22], [-0.33, -0.12], [0.33, -0.12]].flatMap(([a, b]) => [0.15, -0.15].map((z) => ball(0.026, 'e6c27a', [a, y + b, z], { f: 'metal' }))),
      ...as(key, [0.5, 0.036, 0.62], [-90, 0, 62]),
    ],
    joints: [{ label: 'Open the lock', to: [0, 0.2, 0] }],
    view: [-0.4, 0.32],
  };
}

function reverso() {
  // A clear square board standing on edge, soft pieces plugged through it from both sides.
  const s = 0.23, n = 5, y0 = 0.17, W = n * s + 0.12;
  const at = (i, j) => [(i - 2) * s, y0 + s * 0.4 + (4 - j) * s];
  const front = ['AAA..', 'A.CC.', '...C.', '...CF', '..FFF'], back = ['...DD', '.E..D', 'EEB.D', 'EBB..', 'BB...'];
  const tint = { A: '46b749', B: 'f08a2c', C: '2f86dc', D: 'e6413f', E: 'f3c92e', F: '9654c6' };
  const side = (map, z) => [
    ...cellsOf(map).flatMap(({ k, i, j }) => [cut(round(s * 0.44, 20), 0.07, tint[k], [...at(i, j), z * 0.062], { e: 0.022, f: 'rubber' }), cut(round(s * 0.24, 16), 0.09, tint[k], [...at(i, j), -z * 0.035], { e: 0.02, f: 'rubber' })]),
    ...linksOf(map).map(({ k, i, j, a }) => box([a ? s * 0.6 : s * 0.62, a ? s * 0.62 : s * 0.6, 0.066, 0.02], tint[k], [...at(i, j), z * 0.062], { f: 'rubber' })),
  ];
  const used = new Set([...cellsOf(front), ...cellsOf(back)].map(({ i, j }) => `${i}${j}`));
  return {
    parts: [
      cut(rect(W, W, 0.1).map(([a, b]) => [a, b + y0 + s * 0.4 + 2 * s]), 0.05, 'cfe2f4', [0, 0, 0], { f: 'clear', e: 0.008 }),
      cut(rect(W + 0.05, W + 0.05, 0.12), 0.08, 'dbe9f6', [0, y0 + s * 2.4, 0], { f: 'gloss', e: 0.014, h: [rect(W - 0.03, W - 0.03, 0.08)] }),
      ...many(25, (k) => { const i = k % 5, j = Math.floor(k / 5); return used.has(`${i}${j}`) ? [] : [cut(round(s * 0.31, 18), 0.056, 'eaf3fb', [...at(i, j), 0], { e: 0.006, f: 'satin', h: [round(s * 0.24, 18)] })]; }),
      ...side(front, 1), ...side(back, -1),
    ],
    view: [-0.5, 0.12],
  };
}

const PLANKS = ['c99558', 'd3a267'];
function romanBox() {
  const wood = 'b9804a', dark = '6d4322', pale = 'dcb27c', H = 0.62;
  const slab = (x, z, w, d, c) => [box([w, 0.05, d, 0.012], c, [x, H + 0.075, z], { f: 'satin' }), cut(round(0.035, 14), 0.014, dark, [x, H + 0.102, z], { r: UP, e: 0.003 })];
  return {
    parts: [
      box([1.24, H, 1.24, 0.03], wood, [0, H / 2, 0], { f: 'satin' }),
      box([1.3, 0.07, 1.3, 0.02], dark, [0, 0.05, 0], { f: 'satin' }),
      cut(rect(1.3, 1.3, 0.03), 0.12, dark, [0, H + 0.04, 0], { r: UP, e: 0.012, f: 'satin', h: [rect(1.08, 1.08, 0.02)] }),
      box([1.1, 0.03, 1.1, 0.004], '8a5a30', [0, H + 0.03, 0], { f: 'matte' }),
      // The tiles that slide about the dial, one place left empty.
      ...slab(-0.36, -0.36, 0.33, 0.33, pale), ...slab(0, -0.36, 0.33, 0.33, wood), ...slab(0.36, -0.36, 0.33, 0.33, pale), ...slab(-0.36, 0, 0.33, 0.33, wood), ...slab(0.36, 0, 0.33, 0.33, wood), ...slab(-0.36, 0.36, 0.33, 0.33, pale), ...slab(0.36, 0.36, 0.33, 0.33, pale),
      ...[cut(round(0.165, 32), 0.08, dark, [0, H + 0.085, 0], { r: UP, e: 0.014, f: 'satin' }), ring([0.13, 0.012], 'd6a64a', [0, H + 0.126, 0], { r: UP, f: 'metal' }), box([0.05, 0.06, 0.24, 0.016], pale, [0, H + 0.145, 0], { f: 'satin' })].map((q) => ({ ...q, j: 0 })),
      // The slot for a card or a note, in its front.
      box([0.72, 0.075, 0.02, 0.008], pale, [0, 0.33, 0.622], { f: 'satin' }), box([0.62, 0.026, 0.02, 0.004], '120b06', [0, 0.33, 0.628], { f: 'matte' }),
      ...[1, -1].flatMap((a) => [1, -1].map((b) => box([0.1, H - 0.02, 0.1, 0.014], dark, [a * 0.585, H / 2, b * 0.585], { f: 'satin' }))),
      ...[-0.62, 0.62].map((x) => box([0.02, 0.3, 0.8, 0.008], pale, [x, 0.33, 0], { f: 'satin' })), box([0.8, 0.3, 0.02, 0.008], pale, [0, 0.33, -0.622], { f: 'satin' }),
    ],
    joints: [{ label: 'Turn the dial', at: [0, H, 0], axis: [0, 1, 0], by: 90 }],
    view: [-0.5, 0.5],
  };
}

function sushiCheckers() {
  const s = 0.17, h = 0.14, red = [[0, 0], [2, 0], [4, 0], [6, 0], [1, 1], [3, 1], [5, 1], [7, 1], [0, 2], [4, 2], [3, 3]], pale = [[1, 7], [3, 7], [5, 7], [7, 7], [0, 6], [2, 6], [4, 6], [6, 6], [1, 5], [5, 5], [6, 4]];
  const at = ([i, j]) => [(i - 3.5) * s, h + 0.012, (j - 3.5) * s];
  // A checker like a slice of roll: a dark wrap, rice, and its filling.
  const roll = (p, fill, heart) => { const [x, y, z] = at(p); return [disc(0.07, 0.045, '24382c', [x, y, z], { e: 0.008 }), disc(0.057, 0.012, 'f6f1e4', [x, y + 0.04, z], { e: 0.003 }), lay(heart, 0.012, fill, [x, y + 0.048, z], { e: 0.003 })]; };
  const dish = (x) => turn([[0, 0], [0.11, 0, 0.01], [0.17, 0.05, 0.01], [0.155, 0.055, 0.006], [0.1, 0.02, 0.01], [0, 0.02]], '2f3440', [x, 0, 0.98], { f: 'gloss' });
  const stick = (x, z, c) => [hull([[-0.55, 0.02, 0, 0.034, 3, x], [0.1, 0.016, 0.004, 0.034, 3, x], [0.55, 0.008, 0.01, 0.026, 2.4, x]], c, { at: [0, 0, z], f: 'gloss' })];
  return {
    parts: [
      box([1.6, h, 1.6, 0.03], 'd9ab68', [0, h / 2, 0], { f: 'satin' }), box([1.61, 0.012, 1.58, 0.004], '8a6132', [0, h * 0.5, 0]),
      lay(rect(1.4, 1.4, 0.01), 0.012, 'ecc98d', [0, h - 0.004, 0], { e: 0.002, f: 'satin' }),
      ...many(64, (k) => { const i = k % 8, j = Math.floor(k / 8); return (i + j) % 2 ? [] : [lay(soft(s - 0.004, s - 0.004, 0.006), 0.008, '8a5a2e', [(i - 3.5) * s, h + 0.004, (j - 3.5) * s], { e: 0.001, f: 'satin' })]; }),
      ...red.flatMap((p) => roll(p, 'f2785a', round(0.028, 12))), ...pale.flatMap((p) => roll(p, '6db04b', star(0.034, 0.02, 4))),
      dish(-0.5), dish(-0.08), disc(0.1, 0.006, '3a1a10', [-0.5, 0.018, 0.98], { f: 'gloss' }), disc(0.1, 0.006, '3a1a10', [-0.08, 0.018, 0.98], { f: 'gloss' }),
      ...as([...stick(0, 0, 'a5322b'), ...stick(0.07, 0, 'a5322b')], [0.5, 0, 0.94], [0, 96, 0]), ...as([...stick(0, 0, '2b2320'), ...stick(0.07, 0, '2b2320')], [0.5, 0, 1.12], [0, 88, 0]),
      // The rolling mat, half rolled up.
      ...many(16, (i) => cyl([0.017, 0.017, 0.94, 0.004], i % 2 ? 'cfae6b' : 'dcc083', [0.86 + i * 0.034, 0.018, 0], { r: [90, 0, 0] })),
      ...many(22, (i) => { const a = (-90 + i * 19) * RAD, r = 0.105 - i * 0.0018; return [cyl([0.017, 0.017, 0.94, 0.004], i % 2 ? 'cfae6b' : 'dcc083', [1.404 + r * Math.cos(a), 0.123 + r * Math.sin(a), 0], { r: [90, 0, 0] })]; }),
      ...[-0.28, 0.28].map((z) => box([0.54, 0.008, 0.014, 0.003], 'f4efe2', [1.12, 0.037, z])),
    ],
    view: [-0.35, 0.65],
  };
}

function mancala() {
  const h = 0.16, L = 2.3, W = 0.72;
  const stones = ['3f8fc4', '5fae6a', 'c4553f', 'e0b04a', '8c5fb0', 'e9ecf0', '4b5563', 'd98aa0'];
  const pits = many(12, (i) => [[[-0.7, -0.43, -0.16, 0.16, 0.43, 0.7][i % 6], i < 6 ? -0.165 : 0.165]]);
  const count = [4, 4, 2, 5, 0, 4, 3, 4, 5, 4, 1, 4];
  const holes = [...pits.map((p) => round(0.112, 24, p)), ...[-0.98, 0.98].map((x) => rect(0.2, 0.52, 0.1).map(([a, b]) => [a + x, b]))].map((l) => l.map(([a, b]) => [a, b]));
  const half = (sx) => {
    const mine = holes.filter((l) => Math.sign(l.reduce((t, [a]) => t + a, 0)) === sx);
    const o = rounded(sx > 0 ? [[0.004, -W / 2, 0.01], [L / 2, -W / 2, 0.12], [L / 2, W / 2, 0.12], [0.004, W / 2, 0.01]] : [[-L / 2, -W / 2, 0.12], [-0.004, -W / 2, 0.01], [-0.004, W / 2, 0.01], [-L / 2, W / 2, 0.12]]);
    return [cut(o, 0.1, PLANKS[1], [0, h - 0.05, 0], { r: UP, e: 0.014, f: 'satin', h: mine }), cut(o, h - 0.09, PLANKS[0], [0, (h - 0.09) / 2, 0], { r: UP, e: 0.012, f: 'satin' })];
  };
  const drop = (cx, cz, n, first, spread) => many(n, (i) => { const a = i * 2.4 + first, r = n === 1 ? 0 : spread * (0.55 + 0.45 * ((i * 5) % 3) / 2); return [pebble(0.043 + (i % 3) * 0.004, 0.05, stones[(i * 3 + first) % 8], [cx + r * Math.cos(a), h - 0.09 + (i > 3 ? 0.04 : 0), cz + r * Math.sin(a)], { f: 'gloss' })]; });
  return {
    parts: [
      ...half(-1), ...half(1),
      // The grain of the bamboo's strips.
      ...[-0.33, 0, 0.33].flatMap((z) => [-1, 1].map((s) => box([0.8, 0.004, 0.006, 0.001], 'b98346', [s * 0.42, h + 0.001, z]))),
      ...pits.flatMap(([x, z], i) => [cut(round(0.108, 24), 0.006, 'a4713a', [x, h - 0.086, z], { r: UP, e: 0.001, f: 'satin' }), ...drop(x, z, count[i], i, 0.055)]),
      ...many(9, (i) => pebble(0.046, 0.05, stones[(i * 3) % 8], [0.95 + (i % 2) * 0.075, h - 0.09 + (i > 7 ? 0.045 : 0), -0.18 + Math.floor(i / 2) * 0.09])), ...many(6, (i) => pebble(0.046, 0.05, stones[(i * 5 + 1) % 8], [-1.02 + (i % 2) * 0.075, h - 0.09, -0.12 + Math.floor(i / 2) * 0.1])),
      ...[-0.2, 0.2].map((z) => box([0.12, 0.05, 0.03, 0.008], 'c9a24a', [0, h - 0.02, z * 1.86], { f: 'metal' })),
      ...[[-0.2, 0.52, 0], [-0.06, 0.56, 4], [0.1, 0.5, 2]].map(([x, z, c]) => pebble(0.05, 0.055, stones[c], [x, 0, z])),
    ],
    view: [-0.4, 0.75],
  };
}

function medora() {
  const night = '3a2350', gold = 'd2a54c', plum = '5b3678';
  // A tall box like a narrow old house front, its windows and door only shapes.
  const arch = (w, h) => [[-w / 2, 0], [w / 2, 0], [w / 2, h * 0.6], [w * 0.3, h * 0.86], [0, h], [-w * 0.3, h * 0.86], [-w / 2, h * 0.6]];
  const win = (x, y, w, h, c = 'f2c25e') => [cut(arch(w + 0.05, h + 0.05), 0.02, gold, [x, y - 0.025, 0.205], { e: 0.005, f: 'metal' }), cut(arch(w, h), 0.02, c, [x, y, 0.212], { e: 0.003, f: c === 'f2c25e' ? 'glow' : 'satin' }), box([0.012, h * 0.85, 0.012, 0.003], night, [x, y + h * 0.43, 0.225]), box([w, 0.012, 0.012, 0.003], night, [x, y + h * 0.42, 0.225])];
  const deck = (on) => card(0.3, 0.44, gold, '2a1a3c', on, plum);
  const moon = cut([...Array.from({ length: 11 }, (_, i) => { const a = (60 + i * 24) * RAD; return [0.09 * Math.cos(a), 0.09 * Math.sin(a)]; }), ...Array.from({ length: 7 }, (_, i) => { const a = (270 - i * 26) * RAD; return [0.045 + 0.078 * Math.cos(a), 0.078 * Math.sin(a)]; })], 0.01, 'f4e3b0', [0, 0, 0], { e: 0.003 });
  const eye = [cut([[-0.1, 0], [-0.05, 0.045], [0, 0.058], [0.05, 0.045], [0.1, 0], [0.05, -0.045], [0, -0.058], [-0.05, -0.045]], 0.01, 'f4e3b0', [0, 0, 0], { e: 0.003, o: 1 }), cut(round(0.034, 16), 0.012, plum, [0, 0, 0.006], { e: 0.003 })];
  const key = [ring([0.045, 0.014], gold, [0, 0.09, 0], { f: 'metal' }), box([0.02, 0.17, 0.016, 0.004], gold, [0, -0.03, 0], { f: 'metal' }), box([0.05, 0.02, 0.016, 0.004], gold, [0.024, -0.1, 0], { f: 'metal' }), box([0.04, 0.02, 0.016, 0.004], gold, [0.02, -0.06, 0], { f: 'metal' })];
  const pencil = (c, x, z, yaw) => as([cyl([0.022, 0.022, 0.44, 0.003], c, [0, 0, 0], { r: [90, 0, 0] }), cyl([0.006, 0.021, 0.07, 0.002], 'e8c79a', [0, 0, 0.255], { r: [90, 0, 0] }), cyl([0.001, 0.008, 0.025, 0.001], c, [0, 0, 0.297], { r: [90, 0, 0] })], [x, 0.024, z], [0, yaw, 0]);
  return {
    parts: [
      box([1.0, 1.36, 0.4, 0.02], night, [0, 0.74, 0], { f: 'satin' }), box([1.12, 0.09, 0.5, 0.02], plum, [0, 0.045, 0]), box([1.1, 0.07, 0.48, 0.02], plum, [0, 1.43, 0]), box([1.06, 0.02, 0.46, 0.006], gold, [0, 1.39, 0], { f: 'metal' }), box([1.06, 0.02, 0.46, 0.006], gold, [0, 0.1, 0], { f: 'metal' }),
      cut([[-0.55, 0], [0.55, 0], [0.4, 0.13], [0.14, 0.17], [0, 0.31], [-0.14, 0.17], [-0.4, 0.13]], 0.36, plum, [0, 1.46, 0], { e: 0.02 }), cut(round(0.06, 20), 0.375, gold, [0, 1.6, 0], { e: 0.006, f: 'metal' }),
      ...[-0.47, 0.47].flatMap((x) => [cyl([0.035, 0.035, 1.27, 0.006], plum, [x, 0.74, 0.2]), cyl([0.035, 0.035, 1.27, 0.006], plum, [x, 0.74, -0.2])]),
      ...win(-0.27, 0.92, 0.2, 0.34), ...win(0.27, 0.92, 0.2, 0.34), ...win(0, 0.94, 0.17, 0.36, '7fb6c9'), ...win(-0.28, 0.28, 0.18, 0.4, '7fb6c9'), ...win(0.28, 0.28, 0.18, 0.4),
      cut(arch(0.29, 0.62), 0.03, gold, [0, 0.12, 0.206], { e: 0.006, f: 'metal' }), cut(arch(0.23, 0.55), 0.03, '7a2f3d', [0, 0.13, 0.214], { e: 0.006 }), ball(0.018, gold, [0.07, 0.36, 0.236], { f: 'metal' }),
      ...[-0.25, 0.25].flatMap((x) => [cut(rect(0.36, 1.0, 0.03), 0.014, plum, [x, 0.74, -0.202], { e: 0.004 }), cut(rect(0.28, 0.92, 0.02), 0.016, night, [x, 0.74, -0.206], { e: 0.004 })]),
      ...propped(deck([moon]), 0.44, [-0.72, 0, 0.42], 18, 24), ...flat(deck(eye), [-0.42, 0, 0.66], 14), ...flat(deck(key), [0, 0, 0.64], -8),
      // The quill, and the pencils.
      ...as([tube([[0, 0, 0], [0.04, 0.2, 0], [0.1, 0.46, 0], [0.22, 0.86, 0]], [0.007, 0.004], 'e8dfc9'), cut([[0.03, 0.22], [0.12, 0.3], [0.2, 0.48], [0.27, 0.7], [0.25, 0.92], [0.17, 0.84], [0.09, 0.64], [0.03, 0.42]], 0.012, 'f1ece0', [0, 0, 0], { o: 1, e: 0.003, f: 'soft' })], [0.7, 0.1, 0.36], [0, -20, -6]),
      turn([[0, 0], [0.12, 0, 0.02], [0.12, 0.08, 0.03], [0.05, 0.12, 0.01], [0.055, 0.15, 0.006], [0, 0.15]], '2b2f45', [0.7, 0, 0.36], { f: 'gloss' }),
      ...pencil('d8433f', 0.38, 0.62, 62), ...pencil('3f8fd0', 0.46, 0.72, 78), ...pencil('e9b93a', 0.4, 0.84, 88),
    ],
    view: [-0.45, 0.2],
  };
}

/* ---------- tiles, landscapes, gems ---------- */

/** Five tiles, each with a pattern of our own in relief, lying on `at`. */
const azulTile = (k, s, [x, y, z], yaw = 0) => {
  const [c, on, shapes] = {
    blue: ['2467ae', '9fd0ee', [star(0.4, 0.2, 4)]], yellow: ['efae35', 'c8452f', [star(0.4, 0.28, 8)]], red: ['cc3c33', 'f0a08c', [[[0.4, 0], [0, 0.4], [-0.4, 0], [0, -0.4]]]],
    black: ['30343c', '58b8b4', [[[-0.36, -0.1], [-0.1, -0.1], [-0.1, -0.36], [0.1, -0.36], [0.1, -0.1], [0.36, -0.1], [0.36, 0.1], [0.1, 0.1], [0.1, 0.36], [-0.1, 0.36], [-0.1, 0.1], [-0.36, 0.1]]]], white: ['eff3f2', '2ea6a6', [star(0.42, 0.13, 6)]],
  }[k];
  return as([box([s, s * 0.32, s, s * 0.06], c, [0, s * 0.16, 0], { f: 'gloss' }), ...shapes.map((p) => lay(scaled(p, s), 0.01, on, [0, s * 0.32 - 0.004, 0], { e: 0.002, f: 'gloss' }))], [x, y, z], [0, yaw, 0]);
};
function azul() {
  const kinds = ['blue', 'yellow', 'red', 'black', 'white'], s = 0.15;
  const display = (x, z, four, yaw) => as([
    disc(0.29, 0.03, 'e9e2d0', [0, 0, 0], { e: 0.008, f: 'satin' }), ring([0.262, 0.01], '2c77b8', [0, 0.03, 0], { r: UP }), lay(star(0.25, 0.17, 8), 0.008, 'cfe0ea', [0, 0.027, 0], { e: 0.002 }),
    ...four.flatMap((k, i) => azulTile(kinds[k], s, [(i % 2 ? 1 : -1) * 0.085, 0.033, (i > 1 ? 1 : -1) * 0.085], (i * 7) % 5 - 2)),
  ], [x, 0, z], [0, yaw, 0]);
  const wall = many(25, (k) => { const i = k % 5, j = Math.floor(k / 5), c = kinds[(i - j + 5) % 5], p = [(i - 2) * 0.19 + 0.33, (2 - j) * 0.19];
    const laid = [0, 1, 5, 6, 7, 12, 13, 18, 20, 24].includes(k);
    return laid ? as(azulTile(c, 0.17, [0, 0, 0]), [...p, 0.02], [90, 0, 0]) : [cut(soft(0.17, 0.17, 0.01), 0.008, { blue: '7d9fc2', yellow: 'e8cf97', red: 'd99b93', black: '8b9099', white: 'd3dedd' }[c], [...p, 0.02], { e: 0.002 })]; });
  // The steps on the left, one place to five, some of them filled.
  const steps = many(5, (j) => many(j + 1, (i) => { const p = [-0.28 - i * 0.19, (2 - j) * 0.19]; return i < [1, 1, 2, 0, 3][j] ? as(azulTile(kinds[[2, 4, 0, 1, 3][j]], 0.17, [0, 0, 0]), [...p, 0.02], [90, 0, 0]) : [cut(soft(0.17, 0.17, 0.01), 0.008, 'b5a78c', [...p, 0.02], { e: 0.002 })]; }));
  return {
    parts: [
      ...propped([cut(rect(2.06, 1.1, 0.04), 0.03, 'e4d8bd', [-0.13, 0, 0], { e: 0.008, f: 'satin' }), cut(rect(1.98, 1.02, 0.02), 0.006, 'd3c4a2', [-0.13, 0, 0.015], { e: 0.001 }), ...wall, ...steps].map((q) => ({ ...q, at: [q.at[0] + 0.13, q.at[1], q.at[2]] })), 1.1, [0, 0, -0.42], 30, 0, '8a6a44'),
      ...display(-0.72, -0.06, [0, 0, 1, 4], 8), ...display(0, 0.02, [2, 3, 3, 0], -12), ...display(0.72, -0.06, [1, 4, 2, 2], 20), ...display(-0.37, 0.56, [3, 1, 0, 4], -6), ...display(0.37, 0.56, [4, 4, 2, 1], 14),
      ...azulTile('blue', s, [0.86, 0, 0.52], 24), ...azulTile('white', s, [-0.88, 0, 0.5], -16), ...azulTile('yellow', s, [0, 0, 0.92], 30),
    ],
    view: [-0.4, 0.5],
  };
}

function carcassonne() {
  const s = 0.58, h = 0.05, stone = 'cdb68c', roof = 'b9502f';
  const tile = (i, j) => [i * (s + 0.006), 0, j * (s + 0.006)];
  const base = many(9, (k) => { const [x, , z] = tile((k % 3) - 1, Math.floor(k / 3) - 1); return [lay(rect(s, s, 0.02), h, (k % 2) ? '7fae45' : '8abb4e', [x, 0, z], { e: 0.006, f: 'matte' })]; });
  const road = (p) => p.slice(1).map((b, i) => { const a = p[i], dx = b[0] - a[0], dz = b[1] - a[1]; return box([Math.hypot(dx, dz) + 0.05, 0.012, 0.075, 0.005], 'efe6d0', [(a[0] + b[0]) / 2, h + 0.002, (a[1] + b[1]) / 2], { r: [0, (-Math.atan2(dz, dx)) / RAD, 0], f: 'matte' }); });
  const tower = (x, z, t = 0.3) => [cyl([0.066, 0.074, t, 0.008], stone, [x, h + t / 2, z], { f: 'matte' }), cyl([0.082, 0.07, 0.035, 0.006], 'b89f74', [x, h + t, z], { f: 'matte' }), cyl([0.002, 0.088, 0.14, 0.002], roof, [x, h + t + 0.085, z], { f: 'matte' })];
  const wall = (x0, z0, x1, z1) => { const l = Math.hypot(x1 - x0, z1 - z0), r = [0, (-Math.atan2(z1 - z0, x1 - x0)) / RAD, 0], n = Math.max(2, Math.round(l / 0.1)); return as([box([l, 0.17, 0.05, 0.006], stone, [0, 0.085, 0], { f: 'matte' }), ...many(n, (i) => box([0.045, 0.045, 0.054, 0.005], stone, [-l / 2 + ((i + 0.5) * l) / n, 0.185, 0], { f: 'matte' }))], [(x0 + x1) / 2, h, (z0 + z1) / 2], r); };
  const house = (x, z, yaw, k = 1, c = roof) => as([box([0.13 * k, 0.09 * k, 0.1 * k, 0.005], 'ead9b4', [0, 0.045 * k, 0], { f: 'matte' }), cut([[-0.062 * k, 0], [0.062 * k, 0], [0, 0.07 * k]], 0.15 * k, c, [0, 0.086 * k, 0], { r: [0, 90, 0], e: 0.003, f: 'matte' })], [x, h, z], [0, yaw, 0]);
  const A = [[-0.86, -0.5], [-0.5, -0.86], [0.12, -0.86], [0.26, -0.6], [0.02, -0.34], [-0.42, -0.24], [-0.7, -0.34]];
  return {
    parts: [
      ...base,
      cut(A.map(([x, z]) => [x, -z]), 0.012, 'b98b56', [0, h + 0.002, 0], { r: UP, e: 0.003, f: 'matte' }),
      ...A.flatMap(([x, z], i) => { const [a, b] = A[(i + 1) % A.length]; return wall(x, z, a, b); }), ...A.flatMap(([x, z], i) => tower(x, z, i % 2 ? 0.27 : 0.33)),
      ...house(-0.5, -0.62, 10), ...house(-0.26, -0.68, 80), ...house(-0.5, -0.42, -20), ...house(-0.05, -0.68, 20), box([0.16, 0.34, 0.16, 0.008], stone, [-0.22, h + 0.17, -0.48], { f: 'matte' }), cut([[-0.1, 0], [0.1, 0], [0, 0.15]], 0.18, roof, [-0.22, h + 0.33, -0.48], { e: 0.004, f: 'matte' }),
      // The road, from the gate to the far side, and the monastery.
      ...road([[-0.4, -0.24], [-0.38, 0.05], [-0.16, 0.26], [0.3, 0.3], [0.58, 0.52], [0.6, 0.86]]), ...road([[-0.16, 0.26], [-0.3, 0.56], [-0.86, 0.6]]),
      ...house(0.6, -0.1, 90, 1.7, '8c3f2c'), box([0.1, 0.32, 0.1, 0.006], 'ead9b4', [0.6, h + 0.16, 0.07], { f: 'matte' }), cyl([0.002, 0.085, 0.15, 0.002], '8c3f2c', [0.6, h + 0.39, 0.07], { f: 'matte' }),
      ...[[0.78, -0.76], [0.6, -0.7], [0.74, -0.58], [-0.78, 0.2], [-0.66, 0.1], [0.1, 0.72]].flatMap(([x, z], i) => [cyl([0.014, 0.018, 0.06], '6b4a2c', [x, h + 0.03, z]), cyl([0.004, 0.066, 0.17, 0.01], i % 2 ? '3f7a38' : '4c8a3f', [x, h + 0.13, z], { f: 'matte' })]),
      ...meeple(0.25, 'd8352f', [-0.38, h + 0.008, 0.06], 18), ...meeple(0.25, '2d68c8', [0.36, h, 0.02], -14), ...meeple(0.25, 'f2c62e', [0.5, h + 0.008, 0.45], 10), ...meeple(0.25, '3d9c48', [-0.5, h + 0.008, 0.6], 4), ...meeple(0.25, '3a3d46', [-0.06, h, 0.52], 24),
      // The next tile, and one waiting with its follower beside it.
      ...as([lay(rect(s, s, 0.02), h, '84b54a', [0, 0, 0], { e: 0.006, f: 'matte' }), box([s, 0.012, 0.075, 0.004], 'efe6d0', [0, h + 0.002, 0])], [1.3, 0, 0.3], [0, 24, 0]), ...meeple(0.25, 'd8352f', [1.3, h + 0.008, 0.3], -10),
    ],
    view: [-0.45, 0.45],
  };
}

const twig = (at, yaw, k = 1) => as([tube([[-0.12 * k, 0.018, 0], [0, 0.022, 0.008], [0.12 * k, 0.018, -0.006]], [0.018 * k, 0.014 * k], '8a5c35', { f: 'matte' }), tube([[0.02 * k, 0.02, 0], [0.07 * k, 0.024, 0.05 * k]], [0.011 * k, 0.007 * k], '8a5c35', { f: 'matte' })], at, [0, yaw, 0]);
const resin = (at, yaw) => as([cut([[-0.05, -0.02], [-0.01, -0.055], [0.05, -0.03], [0.055, 0.02], [0.01, 0.05], [-0.045, 0.03]], 0.055, 'f0a02a', [0, 0.028, 0], { r: UP, e: 0.02, f: 'gloss' })], at, [0, yaw, 0]);
const berry = ([x, y, z]) => [ball(0.04, '7b3fa8', [x, y + 0.04, z], { f: 'gloss' })];
function everdell() {
  const bark = '8a6038', leaf = ['6f9c3c', '86b04a', '5d8a38', 'c5a23c'];
  const lobes = [[0, 1.78, 0, 0.34, 0], [-0.36, 1.62, 0.02, 0.27, 1], [0.36, 1.64, -0.02, 0.28, 2], [-0.16, 1.62, 0.26, 0.24, 2], [0.2, 1.58, 0.26, 0.23, 1], [-0.12, 1.6, -0.27, 0.26, 1], [0.22, 1.58, -0.26, 0.24, 0], [-0.58, 1.44, 0.04, 0.17, 0], [0.6, 1.46, 0.02, 0.17, 3], [-0.06, 1.96, 0.06, 0.22, 1]];
  const shelf = (y, r, x = 0) => [disc(r, 0.04, 'b98850', [x, y, 0], { e: 0.01 }), disc(r - 0.05, 0.008, 'd9b67e', [x, y + 0.036, 0], { e: 0.002 })];
  const story = (c, on, at, yaw) => flat(card(0.2, 0.29, 'efe3c6', c, [cut(on, 0.008, 'f7eed8', [0, 0.03, 0], { e: 0.002 })]), at, yaw);
  return {
    parts: [
      // The clearing: a round-cornered board with its river and paths.
      lay(rounded([[-1.1, -0.72, 0.3], [1.1, -0.72, 0.3], [1.1, 0.62, 0.3], [-1.1, 0.62, 0.3]]), 0.05, '7a5a38', [0, 0, 0], { e: 0.012 }), lay(rounded([[-1.05, -0.67, 0.28], [1.05, -0.67, 0.28], [1.05, 0.57, 0.28], [-1.05, 0.57, 0.28]]), 0.01, '8fae58', [0, 0.046, 0], { e: 0.002, f: 'matte' }),
      lay(ribbon((x) => 0.24 + 0.08 * Math.sin(x * 4.2), -1.04, 1.04, 0.055), 0.012, '5aa9c6', [0, 0.053, 0], { e: 0.003, f: 'gloss' }),
      // The great tree at its back.
      ...as([
        tube([[0, 0.02, 0], [-0.02, 0.5, 0], [0.02, 0.95, 0], [0, 1.5, 0]], [0.19, 0.12], bark, { f: 'matte', open: 1 }),
        ...[[-0.36, 0.14], [0.36, 0.12], [-0.2, 0.32], [0.22, 0.33], [0, -0.32]].map(([x, z]) => tube([[x * 0.2, 0.3, z * 0.2], [x * 0.6, 0.1, z * 0.6], [x, 0.03, z]], [0.1, 0.04], bark, { f: 'matte' })),
        ...[[-0.52, 1.36, 0.02], [0.54, 1.38, 0], [-0.14, 1.5, 0.22], [0.18, 1.48, 0.2], [0, 1.5, -0.24]].map((p) => tube([[0, 1.0, 0], [p[0] * 0.55, 1.16, p[2] * 0.5], p], [0.085, 0.045], bark, { f: 'matte' })),
        ...shelf(0.56, 0.4), ...shelf(0.98, 0.34), blob([0.09, 0.13, 0.03, 2.4], '4b3018', [0, 0.32, 0.175]), blob([0.066, 0.1, 0.02, 2.4], 'f4c763', [0, 0.32, 0.198], { f: 'glow' }),
        ...lobes.map(([x, y, z, r, c]) => blob([r, r * 0.8, r, 2.2], leaf[c], [x, y, z], { f: 'soft' })),
        ...story('c0633f', star(0.06, 0.03, 5), [-0.2, 0.606, 0.2], 14), ...story('4f86a8', round(0.05, 14), [0.2, 0.606, 0.2], -14), ...story('8a5aa0', [[0, 0.06], [0.05, -0.04], [-0.05, -0.04]], [0.1, 1.024, 0.18], 6),
      ], [0, 0.05, -0.44]),
      ...many(4, (i) => flat(card(0.24, 0.35, 'f1e6cb', ['c96f3a', '5a8f4e', '4a7fae', 'a4568c'][i], [cut([[[-0.07, -0.05], [0.07, -0.05], [0.07, 0.03], [0, 0.09], [-0.07, 0.03]], star(0.07, 0.04, 8), [[0, 0.08], [0.07, 0], [0, -0.08], [-0.07, 0]], round(0.06, 6)][i], 0.008, 'f6ecd4', [0, 0.03, 0], { e: 0.002 })]), [[-0.82, 0.056, -0.12], [-0.54, 0.056, -0.1], [0.56, 0.056, -0.1], [0.84, 0.056, -0.12]][i], 0)),
      ...animal(SQUIRREL, 0.24, 'c8572e', [-0.62, 0.055, 0.44], 8), ...animal(HEDGEHOG, 0.26, '9a6b3f', [-0.22, 0.055, 0.46], -6), ...animal(TORTOISE, 0.26, '3f8f7c', [0.2, 0.055, 0.5], 10), ...animal(HARE, 0.2, 'eee6d6', [0.58, 0.055, 0.46], -8),
      ...twig([-0.95, 0, 0.78], 12), ...twig([-0.9, 0, 0.86], -8), ...twig([-0.92, 0.034, 0.82], 60), ...resin([-0.42, 0, 0.78], 0), ...resin([-0.3, 0, 0.84], 60), ...resin([-0.32, 0, 0.72], 130),
      ...[[0.18, 0, 0.78], [0.26, 0, 0.8], [0.21, 0, 0.86], [0.216, 0.062, 0.81]].flatMap(berry), pebble(0.06, 0.06, 'a3a9b0', [0.72, 0, 0.78], { f: 'matte' }), pebble(0.052, 0.055, 'bcc1c7', [0.84, 0, 0.82], { f: 'matte' }), pebble(0.05, 0.05, '8e949c', [0.76, 0, 0.88], { f: 'matte' }),
    ],
    view: [-0.4, 0.28],
  };
}

const GEM = { ruby: ['c52f35', 'ee5b5b', round(0.5, 8)], emerald: ['1f8f55', '4fd08a', [[-0.32, -0.5], [0.32, -0.5], [0.46, -0.34], [0.46, 0.34], [0.32, 0.5], [-0.32, 0.5], [-0.46, 0.34], [-0.46, -0.34]]], sapphire: ['2456b4', '5f97ee', [[0, 0.54], [0.4, 0.2], [0.4, -0.2], [0, -0.54], [-0.4, -0.2], [-0.4, 0.2]]], diamond: ['d5dbe2', 'ffffff', [[-0.3, 0.4], [0.3, 0.4], [0.54, 0.14], [0, -0.52], [-0.54, 0.14]]], onyx: ['3a3431', '7c706a', [[-0.44, -0.44], [0.44, -0.44], [0.44, 0.44], [-0.44, 0.44]]], gold: ['d59d22', 'ffd75e', star(0.54, 0.36, 8)] };
const gem = (k, r, at, o) => { const [, c, p] = GEM[k]; return cut(scaled(p, r * 2), r * 0.6, c, at, { e: r * 0.28, f: 'gloss', ...o }); };
/** A heavy chip lying down: a coloured rim with pale blocks, a pale middle, its gem. */
const chip = (k, y, top, turned = 0) => [
  disc(0.2, 0.05, GEM[k][0], [0, y, 0], { e: 0.01, f: 'gloss' }),
  ...many(6, (i) => box([0.05, 0.04, 0.066, 0.006], k === 'diamond' ? '8f9aa8' : 'efe9db', [0.17 * Math.cos((i * 60 + turned) * RAD), y + 0.026, 0.17 * Math.sin((i * 60 + turned) * RAD)], { r: [0, 90 - i * 60 - turned, 0], f: 'gloss' })),
  ...(top ? [disc(0.128, 0.012, 'e9e1cf', [0, y + 0.046, 0], { e: 0.003 }), gem(k, 0.075, [0, y + 0.062, 0], { r: UP })] : []),
];
function splendor() {
  const stack = (k, x, z, n) => as(many(n, (i) => chip(k, i * 0.052, i === n - 1, i * 17)), [x, 0, z]);
  const mine = (c, k, cost) => card(0.4, 0.56, 'efe7d3', c, [gem(k, 0.06, [0.11, 0.19, 0.01]), cut([[-0.14, -0.07], [0.14, -0.07], [0.14, 0], [0.09, 0.06], [0.03, 0.0], [-0.02, 0.09], [-0.09, 0.02], [-0.14, 0.05]], 0.008, 'e8d6ad', [0, 0.02, 0], { e: 0.002 }), ...cost.map((q, i) => cut(round(0.027, 16), 0.01, GEM[q][0], [-0.13 + i * 0.07, -0.19, 0], { e: 0.003, f: 'gloss' }))], '5b2f6e');
  return {
    parts: [
      ...propped(mine('4b7a58', 'emerald', ['onyx', 'ruby']), 0.56, [-0.72, 0, -0.3], 20, 14), ...propped(mine('a4553c', 'ruby', ['diamond', 'emerald', 'sapphire']), 0.56, [-0.24, 0, -0.42], 20, 5), ...propped(mine('4a6aa6', 'sapphire', ['ruby', 'gold']), 0.56, [0.24, 0, -0.42], 20, -5), ...propped(mine('8c7a5a', 'diamond', ['sapphire', 'onyx', 'emerald']), 0.56, [0.72, 0, -0.3], 20, -14),
      ...stack('ruby', -0.7, 0.12, 5), ...stack('emerald', -0.23, 0.02, 7), ...stack('sapphire', 0.24, 0.02, 4), ...stack('diamond', 0.7, 0.12, 6), ...stack('onyx', -0.42, 0.52, 3), ...stack('gold', 0.44, 0.52, 4),
      // One stands on its edge against the gold.
      ...as(as(chip('ruby', -0.025, true, 10), [0, 0, 0], [90, 0, 0]), [0.02, 0.2, 0.62], [-14, 0, 0]), ...as([box([0.1, 0.1, 0.12, 0.01], '6b4a30', [0, 0.05, 0])], [0.02, 0, 0.5]),
    ],
    view: [-0.4, 0.38],
  };
}

function skull() {
  const bone = 'f3ead6';
  const face = [
    cut(both([[0, 0.17], [0.09, 0.155], [0.155, 0.09], [0.16, 0.0], [0.115, -0.06], [0.1, -0.15], [0, -0.165]]), 0.03, bone, [0, 0.015, 0.02], { o: 1, e: 0.012, f: 'satin' }),
    ...[-1, 1].flatMap((s) => [cut(Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8, r = 0.042 + 0.007 * Math.cos(a * 8); return [r * Math.cos(a), r * Math.sin(a)]; }), 0.012, '8f2438', [s * 0.066, 0.03, 0.036], { e: 0.003 }), cut(round(0.026, 14), 0.012, '17141c', [s * 0.066, 0.03, 0.041], { e: 0.003 }), cut(round(0.014, 10), 0.01, 'e0a63a', [s * 0.1, -0.05, 0.035], { e: 0.002 })]),
    cut([[0, 0.035], [0.02, -0.01], [-0.02, -0.01]], 0.012, '17141c', [0, -0.045, 0.036], { e: 0.002 }), ...many(5, (i) => box([0.006, 0.045, 0.012, 0.002], '5b4a45', [(i - 2) * 0.027, -0.107, 0.034])), box([0.13, 0.006, 0.012, 0.002], '5b4a45', [0, -0.107, 0.034]),
    cut(scaled(star(0.045, 0.025, 6), 1), 0.01, '2f8f9c', [0, 0.115, 0.034], { e: 0.002 }), ...[-1, 1].map((s) => cut([[0, 0.03], [0.014, 0], [0, -0.03], [-0.014, 0]], 0.01, 'c8452f', [s * 0.055, 0.118, 0.033], { e: 0.002, r: [0, 0, s * 40] })),
  ];
  const petals = (r, n, c, z, turnBy = 0) => many(n, (i) => cut([[0, 0], [r * 0.42, r * 0.4], [r * 0.4, r * 0.85], [0, r], [-r * 0.4, r * 0.85], [-r * 0.42, r * 0.4]], 0.014, c, [0, 0, z], { o: 1, e: 0.005, r: [0, 0, turnBy + (i * 360) / n] }));
  const rose = (a, b, heart) => [...many(3, (i) => cut([[0, 0.1], [0.05, 0.17], [0, 0.235], [-0.05, 0.17]], 0.01, '4d8a4a', [0, 0, 0.018], { o: 1, e: 0.003, r: [0, 0, 60 + i * 120] })), ...petals(0.17, 6, a, 0.022), ...petals(0.12, 5, b, 0.032, 20), ...petals(0.07, 4, a, 0.042, 10), cut(round(0.024, 12), 0.012, heart, [0, 0, 0.052], { e: 0.004 })];
  const coaster = (c, ringOf, on) => [cut(round(0.29, 40), 0.03, c, [0, 0, 0], { e: 0.008, f: 'matte' }), ring([0.262, 0.007], ringOf, [0, 0, 0.015]), ring([0.262, 0.007], ringOf, [0, 0, -0.015]), ...many(12, (i) => cut([[0, 0.02], [0.012, 0], [0, -0.02], [-0.012, 0]], 0.008, ringOf, [0.236 * Math.cos(i * 30 * RAD), 0.236 * Math.sin(i * 30 * RAD), 0.016], { e: 0.002, r: [0, 0, i * 30 - 90] })), cut(star(0.13, 0.07, 8), 0.008, ringOf, [0, 0, -0.016], { e: 0.002 }), ...on];
  const set = (c, tint, n, x, z, top) => [lay(rect(0.62, 0.62, 0.08), 0.02, tint, [x, 0, z], { f: 'cloth' }), ...many(n, (i) => disc(0.28, 0.03, i % 2 ? tint : c, [x + ((i * 3) % 2) * 0.008, 0.02 + i * 0.031, z], { e: 0.007, f: 'matte' })), ...as(top, [x, 0.035 + n * 0.031, z], UP)];
  return {
    parts: [
      ...set('7a2036', 'b13a4d', 3, -0.68, 0, coaster('7a2036', 'e0a63a', rose('e25563', 'f4929a', 'f4cf5e'))), ...set('1f5c6a', '3b8c9a', 2, 0, 0.12, coaster('1f5c6a', 'bfe0d6', rose('ef8f3a', 'f8bd68', '7a2036'))), ...set('56347a', '7f58a8', 3, 0.68, 0, coaster('56347a', 'e4c25c', rose('d874b4', 'f0a9d2', 'f4cf5e'))),
      ...propped(coaster('33303c', 'e0a63a', face), 0.58, [-0.3, 0, -0.42], 16, 6), ...propped(coaster('2f6a46', 'e9d9a4', rose('d8402f', 'f0735a', 'f4cf5e')), 0.58, [0.36, 0, -0.42], 16, -8),
    ],
    view: [-0.35, 0.42],
  };
}

function seaSalt() {
  const w = 0.44, h = 0.62;
  const fold = (p, c, z = 0, d = 0.012) => cut(p, d, c, [0, 0, z], { e: 0.002, f: 'matte' });
  const boat = (a, b, dk) => [fold([[-0.15, -0.02], [0.15, -0.02], [0.08, -0.12], [-0.08, -0.12]], a), fold([[-0.15, -0.02], [0, -0.02], [-0.02, -0.12], [-0.08, -0.12]], b, 0.006), fold([[-0.09, -0.02], [0.09, -0.02], [0, 0.13]], dk, -0.002), fold([[0, -0.02], [0.09, -0.02], [0, 0.13]], a, 0.004)];
  const fish = (a, b, dk) => [fold([[0.16, 0], [0.02, 0.1], [-0.08, 0], [0.02, -0.1]], a), fold([[0.16, 0], [0.02, 0.1], [0.02, 0]], b, 0.006), fold([[-0.06, 0], [-0.16, 0.09], [-0.12, 0], [-0.16, -0.09]], dk, -0.002), fold([[0.0, 0.0], [-0.06, -0.12], [0.05, -0.07]], dk, 0.008), cut(round(0.011, 10), 0.01, '20303c', [0.09, 0.016, 0.01], { e: 0.002 })];
  const crab = (a, b, dk) => [fold([[-0.09, 0.04], [0.09, 0.04], [0.12, -0.02], [0.05, -0.1], [-0.05, -0.1], [-0.12, -0.02]], a), fold([[-0.09, 0.04], [0.09, 0.04], [0, -0.05]], b, 0.006), ...[-1, 1].flatMap((s) => [fold([[s * 0.09, 0.03], [s * 0.17, 0.08], [s * 0.15, 0.17], [s * 0.12, 0.1], [s * 0.07, 0.15]], dk, -0.003), fold([[s * 0.1, -0.02], [s * 0.18, -0.06], [s * 0.16, -0.1], [s * 0.08, -0.06]], dk, -0.004)])];
  const mine = (c, on) => card(w, h, 'f4f1ea', c, on, '2f7f9c');
  // Folded paper, standing: a boat you could float.
  const paperBoat = (k, a, b) => {
    const side = (s) => cut([[-0.5, 0.3], [0, 0.2], [0.5, 0.3], [0.26, 0], [-0.26, 0]], 0.012, s > 0 ? a : b, [0, 0, s * 0.07], { e: 0.003, f: 'matte', r: [s * 22, 0, 0] });
    return place([side(1), side(-1), box([0.5, 0.014, 0.15, 0.004], b, [0, 0.008, 0], { f: 'matte' }), cut([[-0.22, 0.02], [0.22, 0.02], [0, 0.56]], 0.05, a, [0, 0, 0], { e: 0.008, f: 'matte' }), cut([[0, 0.03], [0.21, 0.03], [0, 0.55]], 0.056, b, [0, 0, 0], { e: 0.003, f: 'matte' })], [0, 0, 0], k);
  };
  const paperCrab = [
    cut([[-0.3, 0.02], [-0.16, 0.2], [0.16, 0.2], [0.3, 0.02], [0.14, -0.16], [-0.14, -0.16]], 0.05, 'e2503e', [0, 0.15, 0], { r: [-68, 0, 0], e: 0.008, f: 'matte' }), cut([[-0.17, 0.18], [0.17, 0.18], [0, -0.13]], 0.02, 'f47c63', [0, 0.182, 0.012], { r: [-68, 0, 0], e: 0.004, f: 'matte' }),
    ...[-1, 1].flatMap((s) => [cut([[0, 0], [s * 0.17, 0.09], [s * 0.2, 0.28], [s * 0.12, 0.17], [s * 0.04, 0.26], [s * 0.05, 0.12]], 0.02, 'c93c30', [s * 0.24, 0.13, 0.08], { e: 0.004, f: 'matte' }), ...[-0.08, 0.02, 0.11].map((z) => cut([[0, 0.02], [s * 0.17, 0.05], [s * 0.24, -0.13], [s * 0.14, 0.0]], 0.018, 'c93c30', [s * 0.2, 0.13, z - 0.03], { e: 0.004, f: 'matte' })), cut([[-0.02, 0], [0.02, 0], [0, 0.07]], 0.02, '20303c', [s * 0.06, 0.2, 0.09], { e: 0.003 })]),
  ];
  return {
    parts: [
      ...propped(mine('8fd0dc', boat('f7f4ec', 'dcd6c6', 'cfc8b6')), h, [-0.72, 0, -0.36], 16, 14), ...propped(mine('f2c84f', crab('e2503e', 'f47c63', 'c93c30')), h, [-0.24, 0, -0.46], 16, 5), ...propped(mine('3f8fc0', fish('f39a3d', 'f8bf74', 'd97a24')), h, [0.24, 0, -0.46], 16, -5), ...propped(mine('ee9fb0', [...many(5, (i) => fold([[0, -0.1], [-0.16 + i * 0.064, 0.02 + Math.sin((i + 0.5) * 0.63) * 0.09], [-0.096 + i * 0.064, 0.02 + Math.sin((i + 0.5) * 0.63) * 0.09]], i % 2 ? 'fbf3e6' : 'e7d3bd', i * 0.001)), fold([[-0.05, -0.13], [0.05, -0.13], [0.03, -0.08], [-0.03, -0.08]], 'e7d3bd', 0.006)]), h, [0.72, 0, -0.36], 16, -14),
      ...pile(w, h, 6, '2f7f9c', [0.62, 0, 0.36], -12, card(w, h, 'f4f1ea', '2f7f9c', [cut(Array.from({ length: 20 }, (_, i) => i < 10 ? [-0.16 + i * 0.0355, 0.03 * Math.sin(i * 1.4)] : [-0.16 + (19 - i) * 0.0355, 0.03 * Math.sin((19 - i) * 1.4) - 0.035]), 0.008, 'cfe9ee', [0, 0, 0], { e: 0.002 })])),
      ...as(paperBoat(0.72, 'fbf8f1', 'd9d3c4'), [-0.5, 0, 0.3], [0, 16, 0]), ...as(paperCrab, [0.06, 0, 0.42], [0, -10, 0]),
    ],
    view: [-0.35, 0.35],
  };
}

function theGame() {
  const w = 0.42, h = 0.62, arrow = [[-0.045, -0.13], [0.045, -0.13], [0.045, 0.02], [0.12, 0.02], [0, 0.15], [-0.12, 0.02], [-0.045, 0.02]];
  // A plain skull, the mark of the deck: only its shape.
  const bone = (c, on, k = 1) => [cut(scaled(both([[0, 0.17], [0.09, 0.155], [0.15, 0.08], [0.14, -0.02], [0.085, -0.06], [0.08, -0.14], [0, -0.15]]), k), 0.012, c, [0, 0.01, 0], { o: 1, e: 0.004 }), ...[-1, 1].map((s) => cut(round(0.036 * k, 14), 0.01, on, [s * 0.06 * k, 0.03 * k, 0.006], { e: 0.002 })), cut([[0, 0.03 * k], [0.018 * k, -0.01 * k], [-0.018 * k, -0.01 * k]], 0.01, on, [0, -0.035 * k, 0.006], { e: 0.002 }), ...[-1, 0, 1].map((s) => box([0.007 * k, 0.05 * k, 0.01, 0.002], on, [s * 0.036 * k, -0.105 * k, 0.005]))];
  const start = (up) => card(w, h, 'c9ccd2', up ? '8f2a26' : '27506e', [cut(arrow.map(([a, b]) => [a, up ? b : -b]), 0.012, 'f4ead2', [0, 0, 0], { e: 0.003 })], '2a2b33');
  // Each row grows towards the viewer; the colour climbs or falls with it.
  const heat = ['5b6472', '76704f', 'a07a35', 'c8702b', 'd24a2c'];
  const row = (x, up, n) => [...flat(start(up), [x, 0.01, -0.5]), ...many(n, (i) => as(flat(card(w, h, 'd9dbe0', heat[up ? i + 1 : 4 - i], [...bone('efe4c8', heat[up ? i + 1 : 4 - i], 0.62), ...[1, -1].map((s) => cut([[0, 0.03], [0.026, 0], [0, -0.03], [-0.026, 0]], 0.008, 'f4ead2', [s * 0.14, s * 0.22, 0], { e: 0.002 }))], '2a2b33'), [x + ((i * 7) % 3 - 1) * 0.012, 0.03 + i * 0.022, -0.24 + i * 0.25], ((i * 5) % 3 - 1) * 2)))];
  return {
    parts: [
      ...row(-0.72, true, 3), ...row(-0.24, true, 2), ...row(0.24, false, 3), ...row(0.72, false, 2),
      ...propped(card(w, h, 'c9ccd2', '30313b', [...bone('efe4c8', '30313b'), ...[1, -1].map((s) => cut(arrow.map(([a, b]) => [a * 0.42, b * 0.42 * s]), 0.01, s > 0 ? 'd24a2c' : '4d86ac', [s * 0.13, s * 0.22, 0], { e: 0.002 }))], '8f2a26'), h, [0, 0, -0.98], 16, 0),
      ...pile(w, h, 14, '2a2b33', [0.62, 0, -1.0], -10, card(w, h, 'c9ccd2', '30313b', bone('d24a2c', '30313b'))), ...pile(w, h, 9, '2a2b33', [-0.62, 0, -1.0], 8, card(w, h, 'c9ccd2', '30313b', bone('d24a2c', '30313b'))),
    ],
    view: [-0.35, 0.6],
  };
}

/** A single-seater of the sixties, nose towards +z. */
const racer = (c, stripe, at, yaw, k = 0.66) => {
  const wheel = (x, z, r, w) => [cut(round(r, 20), w, '2a2b30', [x, r, z], { r: [0, 90, 0], e: 0.012, f: 'rubber' }), cut(round(r * 0.52, 14), w + 0.012, 'c8ccd3', [x, r, z], { r: [0, 90, 0], e: 0.004, f: 'metal' })];
  return as(place([
    hull([[-0.42, 0.055, 0.06, 0.15, 2.4], [-0.34, 0.09, 0.05, 0.2, 2.5], [-0.1, 0.105, 0.045, 0.2, 2.5], [0.14, 0.095, 0.045, 0.17, 2.4], [0.34, 0.062, 0.055, 0.135, 2.2], [0.44, 0.03, 0.07, 0.115, 2]], c, { f: 'gloss' }),
    cut([[-0.028, -0.02], [0.028, -0.02], [0.014, 0.25], [-0.014, 0.25]], 0.012, stripe, [0, 0.168, 0.17], { r: [-81, 0, 0], e: 0.002, f: 'gloss' }),
    blob([0.066, 0.02, 0.105], '202228', [0, 0.196, -0.08]), blob([0.047, 0.05, 0.05], stripe, [0, 0.235, -0.1], { f: 'gloss' }), blob([0.034, 0.022, 0.02], '202228', [0, 0.235, -0.062], { f: 'gloss' }),
    cut([[-0.066, 0], [0.066, 0], [0.044, 0.06], [-0.044, 0.06]], 0.01, 'c9dcea', [0, 0.18, 0.02], { r: [-20, 0, 0], e: 0.003, f: 'gloss' }),
    ...[-0.028, 0.028].map((x) => cyl([0.013, 0.013, 0.2, 0.004], 'c8ccd3', [x, 0.15, -0.44], { r: [90, 0, 0], f: 'metal' })),
    box([0.42, 0.02, 0.025, 0.006], '8d929b', [0, 0.1, 0.27], { f: 'metal' }), box([0.4, 0.022, 0.03, 0.006], '8d929b', [0, 0.1, -0.28], { f: 'metal' }),
    ...[-1, 1].flatMap((s) => [...wheel(s * 0.19, 0.27, 0.085, 0.075), ...wheel(s * 0.195, -0.28, 0.1, 0.1)]),
  ], [0, 0, 0], k), at, [0, yaw, 0]);
};
function heat() {
  // The board: a bend of road, its places marked across, kerbs on the inside.
  const R = 0.98, cz = 0.62, p = (r, a) => [r * Math.sin(a * RAD), cz - r * Math.cos(a * RAD)];
  const band = (r0, r1, a0, a1, n = 26) => [...Array.from({ length: n }, (_, i) => p(r1, a0 + ((a1 - a0) * i) / (n - 1))), ...Array.from({ length: n }, (_, i) => p(r0, a1 - ((a1 - a0) * i) / (n - 1)))].map(([x, z]) => [+x.toFixed(4), +(-z).toFixed(4)]);
  const spot = (r, a, y = 0.066) => { const [x, z] = p(r, a); return [x, y, z]; };
  return {
    parts: [
      lay(rounded([[-1.42, -0.86, 0.06], [1.42, -0.86, 0.06], [1.42, 0.86, 0.06], [-1.42, 0.86, 0.06]]), 0.045, '6d9a4a', [0, 0, 0], { e: 0.01, f: 'matte' }),
      lay(band(R - 0.28, R + 0.28, -104, 104), 0.012, 'f3eee0', [0, 0.042, 0], { e: 0.002, f: 'matte' }), lay(band(R - 0.255, R + 0.255, -104, 104), 0.014, '565b65', [0, 0.046, 0], { e: 0.002, f: 'matte' }),
      ...many(9, (i) => { const a = -92 + i * 23, [x, y, z] = spot(R, a, 0.063); return box([0.5, 0.008, 0.014, 0.002], i === 5 ? 'ffd23c' : 'c9cdd4', [x, y, z], { r: [0, 90 - a, 0] }); }),
      ...many(17, (i) => { const a = -88 + i * 11, [x, y, z] = spot(R, a, 0.062); return i % 2 ? [] : [box([0.012, 0.006, 0.09, 0.002], 'e9ebee', [x, y, z], { r: [0, 90 - a, 0] })]; }),
      ...many(14, (i) => { const a = -45 + i * 7, [x, y, z] = spot(R - 0.3, a, 0.06); return box([0.055, 0.03, 0.083, 0.006], i % 2 ? 'f6f3ea' : 'd3372f', [x, y, z], { r: [0, 90 - a + 0, 0] }); }),
      ...racer('d5322c', 'f6f3ea', spot(R + 0.12, 52), -128 + 180 - 0), ...racer('2c63c4', 'f3d13c', spot(R - 0.13, 24), 66 - 0), ...racer('2f9048', 'f6f3ea', spot(R + 0.13, 3), 87), ...racer('f0c02d', '2b2d33', spot(R - 0.12, -26), 116), ...racer('4a4e58', 'e0702c', spot(R + 0.12, -50), 140), ...racer('d9dde3', 'd5322c', spot(R - 0.12, -76), 166),
      // On the infield: a row of trees, a stand, and the heat cards of one hand.
      ...[[-0.26, 0.42], [0, 0.34], [0.26, 0.42]].flatMap(([x, z]) => [cyl([0.016, 0.02, 0.08], '6b4a2c', [x, 0.08, z]), blob([0.085, 0.1, 0.085], '3f7a3c', [x, 0.2, z], { f: 'soft' })]),
      ...many(4, (i) => flat(card(0.22, 0.32, 'f3eee0', 'b72f28', [cut([[-0.05, -0.08], [0.05, -0.08], [0.066, -0.01], [0.034, 0.06], [0.018, 0.02], [-0.012, 0.105], [-0.04, 0.02], [-0.066, -0.01]], 0.008, 'f6a02d', [0, 0, 0], { o: 1, e: 0.002 })]), [-0.21 + i * 0.14, 0.046 + i * 0.008, 0.7 - (i % 3 ? 0.02 : 0)], 9 - i * 6)),
      ...[-0.7, 0.72].map((s) => box([0.3, 0.02, 0.18, 0.006], '5d8740', [s * 1.76, 0.05, -0.7], { f: 'matte' })),
    ],
    view: [-0.35, 0.5],
  };
}

/** A building brick: nx by nz studs, `t` plates high, its low corner at x, y, z in studs and plates. */
const brick = (nx, nz, t, c, [x, y, z], bare = []) => {
  const u = 0.1, v = 0.04;
  return [
    box([nx * u - 0.003, t * v - 0.001, nz * u - 0.003, 0.005], c, [(x + nx / 2) * u, (y + t / 2) * v, (z + nz / 2) * u], { f: 'gloss' }),
    ...many(nx * nz, (i) => { const a = i % nx, b = Math.floor(i / nx); return bare === true || bare.some(([p, q]) => p === a && q === b) ? [] : [cut(round(0.03, 12), 0.022, c, [(x + a + 0.5) * u, (y + t) * v + 0.008, (z + b + 0.5) * u], { r: UP, e: 0.003, f: 'gloss' })]; }),
  ];
};
function monkeyPalace() {
  const sand = 'e3c27a', stone = 'b9a27a', pink = 'e58aa0', teal = '2fa59b', gold = 'f0b429', u = 0.1, v = 0.04;
  // An arch four studs long: two feet and the span, its underside round.
  const arch = (c, x, y, z, long) => { const n = 4, h = 3 * v * 1.0; const o = [[0, 0], [u, 0], ...many(7, (i) => { const a = (180 - i * 30) * RAD; return [[2 * u + u * Math.cos(a), h * 0.72 * Math.sin(a)]]; }), [4 * u, 0], [4 * u, h], [0, h]].filter((p, i, l) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 0.002); return [cut(o, u - 0.004, c, long ? [x * u, y * v, (z + 0.5) * u] : [(x + 0.5) * u, y * v, (z + n) * u], { r: long ? [0, 0, 0] : [0, 90, 0], e: 0.004, f: 'gloss' }), ...many(4, (i) => cut(round(0.03, 12), 0.022, c, [(long ? x + i + 0.5 : x + 0.5) * u, (y + 3) * v + 0.008, (long ? z + 0.5 : z + i + 0.5) * u], { r: UP, e: 0.003, f: 'gloss' }))]; };
  const post = (c, x, y, z, n) => many(n, (i) => [cyl([0.044, 0.044, 0.114, 0.006], c, [(x + 0.5) * u, (y + i * 3 + 1.5) * v, (z + 0.5) * u], { f: 'gloss' })]).concat(cut(round(0.03, 12), 0.022, c, [(x + 0.5) * u, (y + n * 3) * v + 0.006, (z + 0.5) * u], { r: UP, e: 0.003, f: 'gloss' }));
  const covered = (i, j) => (j >= 4 && j <= 5 && i >= 2 && i <= 13) || (i >= 12 && i <= 13 && j >= 2 && j <= 5);
  // A stair that climbs: every step one brick higher, on pillars and arches.
  return {
    parts: [
      box([1.6, 0.03, 1.0, 0.012], '3f9a4a', [0.8, -0.015, 0.5], { f: 'gloss' }),
      ...many(16 * 10, (k) => { const i = k % 16, j = Math.floor(k / 16); return covered(i, j) || (i + j * 3) % 2 ? [] : [cut(round(0.03, 12), 0.022, '3f9a4a', [(i + 0.5) * u, 0.008, (j + 0.5) * u], { r: UP, e: 0.003, f: 'gloss' })]; }),
      ...brick(2, 2, 3, sand, [2, 0, 4]), ...brick(2, 2, 3, stone, [4, 0, 4], true), ...brick(2, 2, 3, sand, [4, 3, 4]),
      ...post(pink, 6, 0, 4, 2), ...post(pink, 6, 0, 5, 2), ...post(pink, 7, 0, 4, 2), ...post(pink, 7, 0, 5, 2), ...brick(2, 2, 3, sand, [6, 6, 4]),
      ...arch(teal, 8, 6, 4, true), ...arch(teal, 8, 6, 5, true), ...post(stone, 8, 0, 4, 2), ...post(stone, 8, 0, 5, 2), ...post(stone, 11, 0, 4, 2), ...post(stone, 11, 0, 5, 2),
      ...brick(2, 2, 3, sand, [8, 9, 4]), ...brick(2, 2, 3, stone, [10, 9, 4], true), ...brick(2, 2, 3, sand, [10, 12, 4]),
      ...post(pink, 12, 0, 4, 5), ...post(pink, 13, 0, 4, 5), ...post(pink, 12, 0, 5, 5), ...post(pink, 13, 0, 5, 5), ...brick(2, 2, 3, sand, [12, 15, 4]),
      ...arch(teal, 12, 15, 0, false), ...arch(teal, 13, 15, 0, false), ...post(stone, 12, 0, 0, 5), ...post(stone, 13, 0, 0, 5), ...brick(2, 2, 3, sand, [12, 18, 2]), ...brick(2, 2, 3, stone, [12, 18, 0], true), ...brick(2, 2, 3, sand, [12, 21, 0]),
      // The golden top, and leaves about the palace.
      cyl([0.07, 0.09, 0.08, 0.01], gold, [1.3, 24 * v + 0.045, 0.1], { f: 'gloss' }), ball(0.075, gold, [1.3, 24 * v + 0.13, 0.1], { f: 'gloss' }), cyl([0.004, 0.03, 0.1, 0.004], gold, [1.3, 24 * v + 0.235, 0.1], { f: 'gloss' }),
      ...[[0.45, 0.15], [0.95, 0.78], [0.25, 0.8], [1.45, 0.75]].flatMap(([x, z], i) => [cyl([0.03, 0.034, 0.12, 0.004], '7a4d2a', [x, 0.06, z], { f: 'gloss' }), ...many(5, (n) => as(as([cut([[0, -0.01], [0.045, 0.05], [0.04, 0.12], [0, 0.18], [-0.04, 0.12], [-0.045, 0.05]], 0.02, i % 2 ? '58b34c' : '2f8f45', [0, 0, 0], { e: 0.004, f: 'gloss' })], [0, 0, 0], [68, 0, 0]), [x, 0.12, z], [0, n * 72 + i * 20, 0]))]),
      ...brick(2, 2, 3, sand, [1, 0, 11]), ...brick(1, 1, 3, pink, [4, 0, 11.4]), ...brick(1, 1, 3, stone, [5.6, 0, 11]), ...arch(teal, 8, 0, 11, true),
      // Banana points.
      ...[0, 14, 28].map((r, i) => tube([[-0.09, 0.03, 0], [-0.03, 0.0, 0.03], [0.04, 0.0, 0.035], [0.11, 0.035, 0.0]], [0.024, 0.014], 'ffd83a', { at: [1.38, 0.03, 1.12 + i * 0.05], r: [0, r, 0], f: 'gloss' })),
    ],
    view: [-0.5, 0.3],
  };
}

function qwirkle() {
  const col = { r: 'e33a32', o: 'f28a2a', y: 'f6d23a', g: '43b24a', b: '3c8ee0', p: '9a56cc' };
  const clover = Array.from({ length: 32 }, (_, i) => { const a = (i * Math.PI) / 16, r = 0.062 + 0.034 * Math.abs(Math.cos(2 * a)) ** 0.6; return [r * Math.cos(a), r * Math.sin(a)]; });
  const forms = { c: round(0.078, 24), s: rect(0.142, 0.142), d: [[0, 0.1], [0.1, 0], [0, -0.1], [-0.1, 0]], l: clover, x: star(0.108, 0.036, 4), t: star(0.1, 0.064, 8) };
  const s = 0.255, t = 0.11;
  // A black wooden block; its shape lies on its face (+z).
  const tile = (c, f) => [box([s - 0.008, s - 0.008, t, 0.022], '34363d', [0, 0, 0], { f: 'satin' }), cut(forms[f], 0.012, col[c], [0, 0, t / 2 + 0.002], { e: 0.002, f: 'satin' })];
  const down = (c, f, i, j) => as(tile(c, f), [i * s, t / 2, j * s], UP);
  const up = (c, f, x, z, yaw = 0) => as(tile(c, f), [x, s / 2 - 0.004, z], [0, yaw, 0]);
  return {
    parts: [
      ...down('r', 'c', -3, 0), ...down('r', 's', -2, 0), ...down('r', 't', -1, 0), ...down('r', 'l', 0, 0), ...down('r', 'd', 1, 0),
      ...down('b', 't', -1, -1), ...down('g', 't', -1, 1), ...down('y', 't', -1, 2), ...down('g', 'x', 0, 1), ...down('g', 'c', 1, 1), ...down('g', 'l', -2, 1),
      ...down('o', 'd', 1, -1), ...down('p', 'd', 1, -2), ...down('o', 'x', 2, -1), ...down('o', 'c', 3, -1), ...down('p', 'l', 2, -2), ...down('b', 's', -2, -1), ...down('y', 's', 0, 2),
      // A hand standing on its edges, as it is held in play.
      ...['oc', 'yx', 'gs', 'bl', 'pt', 'rd'].flatMap(([c, f], i) => up(c, f, -0.68 + i * 0.275, 0.92, (i % 3 - 1) * 4)),
      ...as(tile('b', 'x'), [0.92, 0.16, 0.42], [-38, -20, 0]), ...as(tile('p', 'c'), [0.92, t / 2, 0.28], [-90, 0, 24]),
    ],
    view: [-0.4, 0.5],
  };
}

function ringer() {
  const w = 0.4, h = 0.57, tint = ['e2453c', 'f29a2e', 'f4cf3a', '45b35a', '3a8ede'];
  // Rows of marks, one more on each card of the run; the die on a ring at the middle.
  const run = (n) => PIPS[n + 1].map(([a, b]) => cut(round(0.043, 16), 0.01, 'fbf7ec', [a * 0.085, b * 0.105 + 0.075, 0], { e: 0.003, f: 'gloss' }));
  const bell = [ring([0.1, 0.022], 'f6c838', [0, 0, 0], { f: 'gloss' }), cut(star(0.06, 0.03, 5), 0.012, 'fbf7ec', [0, 0, 0], { e: 0.003 })];
  return {
    parts: [
      ...tint.flatMap((c, i) => as(card(w, h, 'fbf7ec', c, run(i), '28335e'), [Math.sin((i - 2) * 17 * RAD) * 1.12, 0.4 + Math.cos((i - 2) * 17 * RAD) * 1.12 - 1.0, -0.34 + i * 0.03], [-12, 0, -(i - 2) * 17])),
      // The holder of the hand: a low grooved block.
      cut(rounded([[-0.84, 0, 0.02], [0.84, 0, 0.02], [0.78, 0.15, 0.05], [0.4, 0.23, 0.05], [-0.4, 0.23, 0.05], [-0.78, 0.15, 0.05]]), 0.3, '28335e', [0, 0, -0.26], { e: 0.015, f: 'satin' }),
      disc(0.27, 0.03, '28335e', [0, 0, 0.28], { e: 0.01 }), ring([0.235, 0.022], 'f6c838', [0, 0.034, 0.28], { r: UP, f: 'gloss' }), ...die(0.21, 'fbf7ec', 'e2453c', [5, 3, 1], [0, 0.028, 0.28], 24),
      ...pile(w, h, 16, '28335e', [-0.66, 0, 0.36], 14, card(w, h, 'fbf7ec', '28335e', bell)), ...pile(w, h, 4, 'fbf7ec', [0.66, 0, 0.36], -12, card(w, h, 'fbf7ec', '3a8ede', run(2))),
    ],
    view: [-0.35, 0.35],
  };
}

function ziggurat() {
  const tints = ['c9a566', 'd6b475', 'c49a58', 'dcbd82', 'cba363', 'e6cc95'], h = 0.17, W = (i) => 1.7 - i * 0.27;
  const top = (i) => (i + 1) * h;
  const spots = (i) => { const w = W(i) / 2 - 0.068, n = 6 - i; return i === 5 ? [] : many(n, (k) => { const a = -w + (k * 2 * w) / n; return [[a, w], [w, -a], [-a, -w], [-w, a]]; }); };
  const hero = (c, dark, shape, at, yaw) => as([cut(round(0.06, 18), 0.022, dark, [0, 0.011, 0], { r: UP, e: 0.005 }), cut(scaled(shape, 0.25), 0.03, c, [0, 0.018, 0], { o: 1, e: 0.007, f: 'satin' })], at, [0, yaw, 0]);
  const walker = both([[0, 1], [0.13, 0.96], [0.16, 0.84], [0.1, 0.72], [0.26, 0.64], [0.32, 0.4], [0.26, 0.36], [0.3, 0.06], [0.24, 0], [0, 0]]), hooded = both([[0, 1.02], [0.16, 0.84], [0.17, 0.7], [0.34, 0.5], [0.36, 0.04], [0.28, 0], [0, 0]]);
  const flame = [[0, 0], [0.24, 0.02], [0.36, 0.26], [0.27, 0.52], [0.18, 0.4], [0.1, 0.74], [-0.02, 1], [-0.1, 0.62], [-0.2, 0.44], [-0.3, 0.52], [-0.36, 0.26], [-0.24, 0.02]];
  const fire = (at, yaw = 0) => as([cut(scaled(flame, 0.2), 0.028, 'f0692b', [0, 0, 0], { o: 1, e: 0.006, f: 'glow' }), ...[1, -1].map((s) => cut(scaled(flame, 0.11), 0.012, 'ffd24a', [0, 0.012, s * 0.014], { o: 1, e: 0.003, f: 'glow' }))], at, [0, yaw, 0]);
  const ladder = (x, i, side) => { const z = W(i + 1) / 2 + 0.015; return as([...[-0.04, 0.04].map((a) => box([0.014, h * 1.18, 0.014, 0.004], '7a4a26', [a, h * 0.52, 0])), ...many(4, (k) => box([0.08, 0.012, 0.012, 0.003], '8f5a30', [0, 0.03 + k * 0.045, 0.002]))], side ? [z, top(i), x] : [x, top(i), z], [-7, side ? 90 : 0, 0]); };
  const slide = (x, i) => { const z = W(i + 1) / 2, a = Math.atan2(h, 0.13) / RAD; const l = Math.hypot(h, 0.13); return as([box([0.12, 0.014, l, 0.004], '3aa6b8', [0, 0, 0], { f: 'gloss' }), ...[-0.06, 0.06].map((q) => box([0.014, 0.035, l, 0.004], '2b8494', [q, 0.012, 0], { f: 'gloss' }))], [x, top(i) + h / 2 + 0.008, z + 0.062], [a, 0, 0]); };
  return {
    parts: [
      ...many(6, (i) => [box([W(i), h, W(i), 0.012], tints[i], [0, i * h + h / 2, 0], { f: 'matte' }), box([W(i) + 0.012, 0.022, W(i) + 0.012, 0.006], 'a67c42', [0, top(i) - 0.016, 0], { f: 'matte' })]),
      ...many(5, (i) => spots(i).map(([x, z], k) => cut(soft(0.1, 0.1, 0.02), 0.01, (k + i) % 5 === 0 ? 'd8603a' : (k + i) % 3 === 0 ? '4f9fae' : 'f3e3bb', [x, top(i) + 0.001, z], { r: UP, e: 0.002 }))),
      ...many(4, (i) => [-1, 1].map((s) => box([0.09, 0.1, 0.012, 0.004], '6b4a2a', [s * W(i) * 0.36, i * h + 0.065, W(i) / 2 + 0.002], { f: 'matte' }))), ...many(4, (i) => [-1, 0, 1].map((s) => box([0.09, 0.1, 0.012, 0.004], '6b4a2a', [s * W(i) * 0.3, i * h + 0.065, -W(i) / 2 - 0.002], { f: 'matte' }))),
      ladder(0.1, 0), ladder(-0.2, 1), ladder(0.08, 2), ladder(-0.05, 3), ladder(0.2, 0, true), ladder(-0.12, 2, true),
      slide(-0.5, 0), slide(0.36, 1), slide(-0.26, 2),
      // The top: an open doorway of light, the way out.
      box([0.05, 0.2, 0.09, 0.008], 'b98d50', [-0.075, 6 * h + 0.1, 0]), box([0.05, 0.2, 0.09, 0.008], 'b98d50', [0.075, 6 * h + 0.1, 0]), box([0.25, 0.05, 0.11, 0.008], 'b98d50', [0, 6 * h + 0.22, 0]), box([0.1, 0.19, 0.03, 0.004], 'ffe59a', [0, 6 * h + 0.095, 0], { f: 'glow' }),
    ].flat().concat(
      hero('d8433f', '7e2320', walker, [0.38, h, 0.78], 0), hero('3a7fd0', '1f4678', hooded, [0.27, 2 * h, 0.645], 0), hero('47a95a', '25602f', walker, [-0.36, 3 * h, 0.51], 0), hero('9a5cc6', '553070', hooded, [0.78, h, -0.2], 90),
      fire([-0.66, h + 0.004, 0.78]), fire([-0.02, 2 * h + 0.004, 0.65]), fire([0.26, 4 * h + 0.004, 0.37]), fire([0.645, 2 * h + 0.004, 0.1], 90), fire([-0.3, h + 0.004, -0.78]), fire([0.2, 3 * h + 0.004, -0.51]), fire([-0.78, h + 0.004, 0.2], 90),
    ),
    view: [-0.5, 0.36],
  };
}

function clue() {
  const S = 1.9, h = 0.05, y = h + 0.004, wood = '6a4028';
  // Nine rooms about a hall of little squares, the stair in the middle.
  const rooms = [[-0.68, -0.66, 0.46, 0.44, '8c4a3a'], [0, -0.62, 0.46, 0.5, '4d7a6a'], [0.68, -0.66, 0.46, 0.44, 'b08a4a'], [-0.7, -0.08, 0.42, 0.42, '7a5a8c'], [0.66, -0.06, 0.48, 0.5, 'a8473c'], [-0.7, 0.36, 0.42, 0.26, '4f6fa0'], [-0.68, 0.74, 0.44, 0.3, '5f8f52'], [-0.02, 0.68, 0.52, 0.42, 'c99a4c'], [0.68, 0.7, 0.44, 0.38, '9a6a48']];
  const inside = (x, z) => rooms.some(([a, b, w, d]) => Math.abs(x - a) < w / 2 + 0.03 && Math.abs(z - b) < d / 2 + 0.03) || (Math.abs(x) < 0.22 && Math.abs(z - 0.03) < 0.26);
  const pawn = (c, x, z) => turn([[0, 0], [0.066, 0, 0.012], [0.066, 0.03, 0.012], [0.036, 0.06, 0.02], [0.022, 0.15, 0.02], [0.034, 0.165, 0.004], [0.02, 0.18, 0.004], [0.036, 0.205, 0.02], [0.03, 0.245, 0.02], [0, 0.255]], c, [x, y, z], { f: 'gloss' });
  const pewter = 'b4b9c2', brass = 'cda04a', M = { f: 'metal' };
  const at = (parts, x, z, yaw, k = 1) => as(place(parts, [0, 0, 0], k), [x, y + 0.006, z], [0, yaw, 0]);
  return {
    parts: [
      lay(rect(S, S, 0.04), h, wood, [0, 0, 0], { e: 0.01 }), lay(rect(S - 0.08, S - 0.08, 0.02), 0.006, '3f5a45', [0, h - 0.002, 0], { e: 0.001 }),
      ...many(196, (k) => { const x = (k % 14 - 6.5) * 0.128, z = (Math.floor(k / 14) - 6.5) * 0.128; return inside(x, z) ? [] : [cut(rect(0.118, 0.118), 0.006, 'e8cf8a', [x, y + 0.002, z], { r: UP, e: 0.001 })]; }),
      // Each room: its floor, low walls, a doorway, some furniture seen from above.
      ...rooms.flatMap(([x, z, w, d, c], i) => { const door = z > 0.2 ? -1 : 1; return [box([w, 0.012, d, 0.003], c, [x, y + 0.004, z], { f: 'satin' }), ...[-1, 1].map((s) => box([0.018, 0.06, d + 0.018, 0.004], 'f0e4c8', [x + (s * w) / 2, y + 0.028, z])), box([w, 0.06, 0.018, 0.004], 'f0e4c8', [x, y + 0.028, z - (door * d) / 2]), ...[-1, 1].map((s) => box([w * 0.33, 0.06, 0.018, 0.004], 'f0e4c8', [x + s * w * 0.335, y + 0.028, z + (door * d) / 2])), i % 3 === 1 ? cut(round(0.075, 24), 0.03, 'ddc79a', [x, y + 0.024, z], { r: UP, e: 0.006 }) : box([w * 0.42, 0.034, d * 0.24, 0.008], i % 3 ? '5a3622' : 'ddc79a', [x + (i % 2 ? 0.04 : -0.04), y + 0.026, z - door * d * 0.22])]; }),
      box([0.4, 0.02, 0.48, 0.004], '4a2c1c', [0, y + 0.008, 0.03]), ...many(5, (i) => box([0.3, 0.02 + i * 0.014, 0.07, 0.004], 'c98f56', [0, y + 0.02 + i * 0.007, 0.2 - i * 0.082])),
      pawn('f3c62f', -0.45, 0.46), pawn('d2322d', 0.36, 0.36), pawn('8650b8', -0.42, -0.36), pawn('3aa050', 0.32, -0.3), pawn('f2f2ee', 0.33, 0.86), pawn('3a7bd0', -0.3, 0.14),
      // The six weapons, in metal, one in a room.
      ...at([turn([[0, 0], [0.05, 0, 0.01], [0.045, 0.014, 0.006], [0.014, 0.03, 0.01], [0.018, 0.07, 0.01], [0.011, 0.1, 0.01], [0.034, 0.13, 0.006], [0.02, 0.135, 0.004], [0.018, 0.16, 0.004], [0, 0.16]], brass, [0, 0, 0], M), cyl([0.012, 0.012, 0.07, 0.003], 'f7f1dd', [0, 0.19, 0])], 0.58, 0.04, 0, 1.15),
      ...at([cut([[0, -0.012], [0.11, -0.016], [0.17, 0], [0.11, 0.012], [0, 0.012]], 0.01, pewter, [0, 0.014, 0], { r: UP, e: 0.003, ...M }), box([0.012, 0.018, 0.06, 0.004], brass, [0, 0.014, 0], M), box([0.08, 0.018, 0.02, 0.006], '6b4a30', [-0.044, 0.014, 0])], -0.72, 0.02, 25, 1.2),
      ...at([cyl([0.017, 0.017, 0.2, 0.004], '9aa0aa', [0, 0.018, 0], { r: [0, 0, 90], ...M }), cyl([0.023, 0.023, 0.03, 0.004], '9aa0aa', [0.09, 0.02, 0], { r: [0, 0, 90], ...M })], -0.13, 0.78, -14, 0.95),
      ...at([box([0.12, 0.024, 0.022, 0.006], pewter, [0.05, 0.016, -0.02], M), cyl([0.023, 0.023, 0.045, 0.004], pewter, [-0.012, 0.022, -0.02], { r: [0, 0, 90], ...M }), box([0.03, 0.022, 0.08, 0.008], '6b4a30', [-0.042, 0.016, 0.022], { r: [0, -20, 0] })], 0.7, -0.6, 20, 1.2),
      ...at([ring([0.05, 0.011], 'd9c08c', [0, 0.012, 0], { r: UP }), ring([0.044, 0.011], 'd9c08c', [0.006, 0.03, 0.002], { r: UP }), tube([[0.05, 0.012, 0], [0.09, 0.01, 0.04], [0.13, 0.01, 0.02]], [0.011, 0.009], 'd9c08c')], -0.15, -0.6, 90, 1.05),
      ...at([box([0.15, 0.016, 0.022, 0.005], pewter, [0, 0.014, 0], M), cut([[-0.02, -0.03], [0.02, -0.03], [0.034, 0.0], [0.03, 0.036], [0.01, 0.034], [0.01, 0.006], [-0.01, 0.006], [-0.01, 0.034], [-0.03, 0.036], [-0.034, 0]], 0.018, pewter, [0.09, 0.014, 0], { r: [-90, 0, -90], e: 0.003, ...M })], -0.66, 0.74, 14, 1.15),
      ...die(0.11, 'f6f3ea', '2b2c33', [4, 2, 1], [0.44, y, 0.18], 18), ...flat(card(0.26, 0.38, 'f3ecd9', '7e2b2f', [cut([[-0.05, 0], [0, 0.08], [0.05, 0], [0, -0.08]], 0.008, 'e3b95c', [0, 0, 0], { e: 0.002 })]), [1.16, 0, 0.42], 12), ...flat(card(0.26, 0.38, 'f3ecd9', '7e2b2f', [cut([[-0.05, 0], [0, 0.08], [0.05, 0], [0, -0.08]], 0.008, 'e3b95c', [0, 0, 0], { e: 0.002 })]), [1.2, 0.02, 0.5], -14),
    ],
    view: [-0.4, 0.62],
  };
}

function yahtzee() {
  const red = 'c22a2a';
  return {
    parts: [
      // The cup on its side, its mouth to the dice.
      ...as([turn([[0, 0], [0.27, 0, 0.03], [0.285, 0.05, 0.01], [0.34, 0.74, 0.012], [0.365, 0.76, 0.012], [0.36, 0.81, 0.012], [0.325, 0.81, 0.012], [0.3, 0.74, 0.01], [0.245, 0.05, 0.03], [0, 0.04]], red, [0, 0, 0], { f: 'gloss' }), ring([0.293, 0.012], 'e8574f', [0, 0.13, 0], { r: UP, f: 'gloss' }), ring([0.329, 0.012], 'e8574f', [0, 0.62, 0], { r: UP, f: 'gloss' }), disc(0.24, 0.008, '7a1718', [0, 0.05, 0], { e: 0.002 })], [-0.98, 0.288, -0.5], [0, -30, -84.3]),
      ...die(0.2, 'f8f6ef', '23242a', [6, 5, 4], [0.16, 0, 0.02], 18), ...die(0.2, 'f8f6ef', '23242a', [6, 4, 5], [0.44, 0, 0.24], -24), ...die(0.2, 'f8f6ef', '23242a', [6, 3, 2], [0.02, 0, 0.42], 40), ...die(0.2, 'f8f6ef', '23242a', [6, 5, 3], [0.52, 0, -0.16], 8), ...die(0.2, 'f8f6ef', '23242a', [2, 6, 4], [-0.3, 0, 0.56], -12),
      // The score pad: only its rules and boxes. A pencil on it.
      ...as([box([0.62, 0.04, 0.92, 0.008], 'e6e2d6', [0, 0.02, 0]), box([0.62, 0.012, 0.92, 0.004], 'fbf9f2', [0, 0.044, 0], { f: 'matte' }), box([0.62, 0.05, 0.05, 0.008], red, [0, 0.027, -0.46]), ...many(11, (i) => box([0.54, 0.004, i === 5 ? 0.03 : 0.006, 0.001], i === 5 ? 'd9a0a0' : '8d96a8', [0, 0.052, -0.36 + i * 0.075])), ...[-0.27, -0.06, 0.05, 0.16, 0.27].map((x) => box([0.006, 0.004, 0.756, 0.001], '8d96a8', [x, 0.052, 0.012])), cyl([0.018, 0.018, 0.5, 0.003], 'e9b93a', [0.02, 0.07, 0.18], { r: [90, 0, 24] }), ...as([cyl([0.003, 0.017, 0.06, 0.002], 'e8c79a', [0, 0, 0.28], { r: [90, 0, 0] }), cyl([0.018, 0.018, 0.04, 0.004], 'e08a94', [0, 0, -0.27], { r: [90, 0, 0] })], [0.02, 0.07, 0.18], [0, 0, 0])].map((q) => (q.s === 'cyl' && q.c === 'e9b93a' ? { ...q, r: [90, 0, 0] } : q)), [1.06, 0, 0.12], [0, -14, 0]),
      ...many(6, (i) => cut(round(0.1, 24), 0.022, i % 2 ? 'f0c23a' : 'e0a92a', [0.18 + (i % 2) * 0.006, 0.011 + i * 0.023, 0.76], { r: UP, e: 0.006, f: 'gloss' })), cut(round(0.1, 24), 0.022, 'f0c23a', [0.44, 0.011, 0.72], { r: UP, e: 0.006, f: 'gloss' }), cut(round(0.07, 20), 0.008, 'e0a92a', [0.44, 0.023, 0.72], { r: UP, e: 0.002, f: 'gloss' }), cut(round(0.07, 20), 0.008, 'c98f1c', [0.186, 0.14, 0.76], { r: UP, e: 0.002, f: 'gloss' }),
    ],
    view: [-0.35, 0.42],
  };
}

function risk() {
  const h = 0.045, y = h + 0.006;
  // The world, by hand and simplified: six lands in their colours, cut by borders.
  const lands = [
    ['e2c33f', [[-1.2, 0.6], [-0.95, 0.68], [-0.62, 0.66], [-0.5, 0.52], [-0.62, 0.36], [-0.74, 0.22], [-0.86, 0.12], [-0.84, 0.02], [-0.96, 0.1], [-1.06, 0.3], [-1.2, 0.46]]], ['e2c33f', [[-0.5, 0.74], [-0.28, 0.76], [-0.3, 0.6], [-0.42, 0.56]]],
    ['d3763a', [[-0.86, -0.02], [-0.68, 0.02], [-0.5, -0.12], [-0.52, -0.3], [-0.66, -0.46], [-0.74, -0.66], [-0.82, -0.62], [-0.82, -0.36], [-0.92, -0.18]]],
    ['4a7fc4', [[-0.2, 0.32], [-0.12, 0.52], [0.0, 0.66], [0.16, 0.64], [0.24, 0.44], [0.16, 0.28], [0.02, 0.24], [-0.08, 0.3]]], ['4a7fc4', [[-0.32, 0.5], [-0.22, 0.52], [-0.22, 0.4], [-0.32, 0.4]]],
    ['a5673a', [[-0.22, 0.2], [0.04, 0.18], [0.2, 0.12], [0.34, -0.06], [0.26, -0.18], [0.22, -0.42], [0.1, -0.54], [0.0, -0.36], [-0.04, -0.12], [-0.22, -0.06], [-0.3, 0.06]]], ['a5673a', [[0.34, -0.3], [0.4, -0.32], [0.36, -0.48], [0.3, -0.44]]],
    ['5a9e50', [[0.2, 0.64], [0.44, 0.72], [0.8, 0.72], [1.14, 0.64], [1.2, 0.52], [1.02, 0.46], [1.0, 0.24], [0.84, 0.12], [0.78, -0.08], [0.7, 0.04], [0.58, -0.08], [0.5, 0.08], [0.36, 0.0], [0.24, 0.14], [0.28, 0.44]]], ['5a9e50', [[1.12, 0.4], [1.18, 0.34], [1.14, 0.2], [1.08, 0.24]]],
    ['8e5fa8', [[0.76, -0.3], [0.9, -0.24], [1.1, -0.26], [1.18, -0.44], [1.06, -0.58], [0.86, -0.54], [0.74, -0.46]]], ['8e5fa8', [[0.76, -0.12], [0.9, -0.1], [0.92, -0.18], [0.78, -0.2]]], ['8e5fa8', [[1.0, -0.08], [1.14, -0.12], [1.16, -0.2], [1.02, -0.18]]],
  ];
  const line = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; return box([Math.hypot(dx, dy), 0.006, 0.012, 0.002], '3b3326', [(a[0] + b[0]) / 2, y + 0.014, -(a[1] + b[1]) / 2], { r: [0, Math.atan2(dy, dx) / RAD, 0] }); };
  // The armies: a one and a three in the old numerals, bars with feet and caps. These are the pieces themselves.
  const army = (n, c, x, z, yaw) => { const w = 0.052 * n, k = { f: 'gloss' }; return as(place([box([w + 0.03, 0.026, 0.05, 0.005], c, [0, 0.013, 0], k), box([w + 0.03, 0.026, 0.05, 0.005], c, [0, 0.147, 0], k), ...many(n, (i) => box([0.026, 0.13, 0.04, 0.004], c, [(i - (n - 1) / 2) * 0.052, 0.08, 0], k))], [0, 0, 0], 1.18), [x, y + 0.008, z], [0, yaw, 0]); };
  const C = { red: 'd8322c', blue: '2f68d0', green: '37a04a', black: '3a3c45', yellow: 'f3cd36', brown: '8a5a34' };
  return {
    parts: [
      lay(rect(2.7, 1.72, 0.03), h, '4b3a2c', [0, 0, 0], { e: 0.008 }), lay(rect(2.6, 1.62, 0.02), 0.008, '9cc3cf', [0, h - 0.002, 0], { e: 0.001, f: 'satin' }), box([0.008, 0.004, 1.62, 0.001], '6f97a5', [0, y + 0.001, 0]), box([2.6, 0.004, 0.008, 0.001], '6f97a5', [0, y + 0.001, 0]),
      ...lands.flatMap(([c, p]) => [lay(p, 0.014, c, [0, y - 0.004, 0], { e: 0.004, f: 'satin' })]),
      ...[[[-0.98, 0.64], [-0.94, 0.14]], [[-1.1, 0.4], [-0.62, 0.4]], [[-0.8, 0.66], [-0.76, 0.42]], [[-0.84, -0.2], [-0.54, -0.2]], [[-0.8, -0.4], [-0.62, -0.38]], [[-0.02, 0.62], [0.02, 0.28]], [[-0.12, 0.44], [0.2, 0.44]], [[-0.2, 0.06], [0.26, 0.04]], [[0.04, 0.16], [0.06, -0.2]], [[0.02, -0.26], [0.22, -0.24]], [[0.48, 0.7], [0.5, 0.12]], [[0.3, 0.36], [0.96, 0.3]], [[0.78, 0.7], [0.74, 0.32]], [[0.96, -0.26], [0.94, -0.54]]].map(([a, b]) => line(a, b)),
      ...army(1, C.red, -1.04, -0.5, 8), ...army(3, C.red, -0.84, -0.32, -10), ...army(1, C.red, -0.86, -0.52, 20), ...army(3, C.yellow, -0.7, 0.14, 6), ...army(1, C.yellow, -0.72, 0.34, -14), ...army(3, C.blue, 0.02, -0.5, -8), ...army(1, C.blue, 0.12, -0.36, 12),
      ...army(3, C.brown, 0.08, -0.04, 10), ...army(1, C.brown, 0.12, 0.34, -10), ...army(3, C.green, 0.62, -0.52, -6), ...army(1, C.green, 0.4, -0.44, 14), ...army(1, C.green, 0.88, -0.46, 0), ...army(3, C.black, 0.68, -0.14, 8), ...army(1, C.black, 0.56, 0.0, -12), ...army(3, C.black, 0.96, 0.42, -6), ...army(1, C.red, -0.06, 0.1, -8),
      ...die(0.15, 'e23434', 'fbf7f0', [6, 4, 2], [-0.3, y, 0.62], 20), ...die(0.15, 'e23434', 'fbf7f0', [5, 3, 1], [-0.08, y, 0.7], -16), ...die(0.15, 'e23434', 'fbf7f0', [3, 6, 2], [-0.24, y, 0.42], 44), ...die(0.15, 'f8f6ef', '23242a', [4, 1, 5], [0.42, y, 0.68], 12), ...die(0.15, 'f8f6ef', '23242a', [2, 3, 6], [0.62, y, 0.62], -28),
    ],
    view: [-0.3, 0.6],
  };
}

function slam() {
  const w = 0.44, h = 0.6, wood = 'e9cf9a';
  // The letters are left out: each card shows only its bare tile.
  const face = (c) => card(w, h, 'f7f3e8', c, [cut(soft(0.3, 0.33, 0.04), 0.022, wood, [0, 0, 0.002], { e: 0.007, f: 'satin' }), cut(soft(0.25, 0.28, 0.03), 0.006, 'f1ddb2', [0, 0, 0.014], { e: 0.001 }), ...[1, -1].map((s) => cut(soft(0.062, 0.068, 0.01), 0.01, wood, [-s * 0.14, s * 0.226, 0], { e: 0.003 }))], '1f3f8c');
  const red = 'c9302f', blue = '2a57b0', green = '2f8a4f', plum = '7b3d96';
  const heap = (x, n, c, yaw) => [...many(n, (i) => flat(face(i === n - 1 ? c : [red, blue, green, plum][(i * 3 + n) % 4]), [x + (((i * 7) % 5) - 2) * 0.012, i * 0.024, (((i * 3) % 5) - 2) * 0.014], i === n - 1 ? yaw : ((i * 11) % 9) - 4))];
  // One card on its way down, held up by the edge of its own heap.
  return {
    parts: [
      ...heap(-0.75, 4, red, 2), ...heap(-0.25, 3, blue, -3), ...heap(0.25, 5, green, 3), ...heap(0.75, 2, red, -2),
      ...as(face(plum), [0.25, 0.22, 0.03], [-66, 0, -9]),
      ...[-2, -1, 0, 1, 2].flatMap((i) => as(face([blue, red, plum, green, red][i + 2]), [Math.sin(i * 13 * RAD) * 1.25, 0.41 + Math.cos(i * 13 * RAD) * 1.25 - 1.25 + 0.03 + Math.abs(i) * 0.05, -0.62 + i * 0.026], [-14, 0, -i * 13])),
      cut(rounded([[-0.8, 0, 0.02], [0.8, 0, 0.02], [0.76, 0.19, 0.03], [-0.76, 0.19, 0.03]]), 0.24, '8a5f38', [0, 0, -0.56], { e: 0.012, f: 'satin' }),
      ...pile(w, h, 10, '1f3f8c', [-0.5, 0, 0.72], 10, card(w, h, 'f7f3e8', '1f3f8c', [cut(soft(0.24, 0.27, 0.03), 0.01, wood, [0, 0, 0], { e: 0.004 }), cut([[0, 0.09], [0.026, 0.02], [0.07, 0.01], [0, -0.1], [-0.07, 0.01], [-0.026, 0.02]], 0.01, red, [0, 0, 0.008], { e: 0.002 })])), ...pile(w, h, 7, '1f3f8c', [0.5, 0, 0.72], -8, face(green)),
    ],
    view: [-0.35, 0.45],
  };
}

function brickLike() {
  const red = 'd8322c', yellow = 'f6cb2e', blue = '2f6fd0', green = '36a34c', white = 'eef0f2', orange = 'f08a2a';
  // The same small build twice, one for the pair at each side; the second still wants its top.
  const build = (all) => [...brick(4, 2, 3, blue, [0, 0, 0]), ...brick(2, 2, 3, red, [0, 3, 0]), ...brick(2, 2, 3, yellow, [2, 3, 0]), ...brick(4, 2, 1, white, [-1, 6, 0]), ...brick(2, 2, 3, green, [2, 7, 0]), ...(all ? [...brick(2, 1, 3, orange, [-1, 7, 0]), ...brick(2, 2, 1, red, [2, 10, 0]), ...brick(1, 1, 3, yellow, [2, 11, 0])] : [])];
  const glass = [disc(0.15, 0.04, orange, [0, 0, 0], { e: 0.01, f: 'gloss' }), disc(0.15, 0.04, orange, [0, 0.48, 0], { e: 0.01, f: 'gloss' }), turn([[0, 0.04], [0.105, 0.04, 0.02], [0.105, 0.17, 0.05], [0.018, 0.26, 0.02], [0.105, 0.35, 0.05], [0.105, 0.48, 0.02], [0, 0.48]], 'dcecf6', [0, 0, 0], { f: 'clear' }), turn([[0, 0.045], [0.092, 0.045, 0.01], [0.088, 0.09, 0.02], [0, 0.17]], 'f2c65a', [0, 0, 0], { f: 'matte' }), turn([[0, 0.265], [0.014, 0.265], [0.07, 0.34, 0.01], [0, 0.34]], 'f2c65a', [0, 0, 0], { f: 'matte' }), ...[0, 120, 240].map((a) => cyl([0.013, 0.013, 0.46, 0.002], orange, [0.13 * Math.cos(a * RAD), 0.26, 0.13 * Math.sin(a * RAD)], { f: 'gloss' }))];
  // The shape to build, as flat blocks on a card.
  const plan = (rows) => card(0.44, 0.6, 'f7f5ee', '3a4a78', rows.map(([x, y, w, h, c]) => box([w * 0.06 - 0.004, h * 0.058 - 0.004, 0.012, 0.003], c, [x * 0.06, y * 0.058, 0.002])), yellow);
  const main = plan([[0, -2.4, 4, 1.4, blue], [-1, -1, 2, 1.4, red], [1, -1, 2, 1.4, yellow], [-1, 0, 4, 0.6, white], [1, 1, 2, 1.4, green], [-2, 1, 2, 1.4, orange], [1, 2, 2, 0.6, red], [0.5, 3, 1, 1.4, yellow]]);
  return {
    parts: [
      ...as(build(true), [-0.86, 0, -0.1], [0, 16, 0]), ...as(build(false), [0.42, 0, 0.0], [0, -16, 0]), ...propped(main, 0.6, [0, 0, -0.42], 16, 0), ...as(glass, [0.02, 0, 0.3]),
      ...as(brick(2, 1, 3, orange, [0, 0, 0]), [0.42, 0, 0.5], [0, 30, 0]), ...as(brick(2, 2, 1, red, [0, 0, 0]), [0.76, 0, 0.42], [0, -12, 0]), ...as(brick(1, 1, 3, yellow, [0, 0, 0]), [0.24, 0, 0.62], [0, 10, 0]),
      ...pile(0.44, 0.6, 8, yellow, [-0.52, 0, 0.62], 10, plan([[0, -1.6, 4, 1.4, green], [-1, 0, 2, 1.4, yellow], [1.5, 0, 1, 1.4, red], [0, 1.2, 4, 0.7, blue]])),
      ...as(brick(4, 2, 3, green, [0, 0, 0]), [-1.12, 0, 0.5], [0, -24, 0]),
    ],
    view: [-0.4, 0.32],
  };
}

function mochi() {
  const w = 0.44, h = 0.66, dome = both([[0, 0.12], [0.09, 0.105], [0.145, 0.045], [0.15, -0.03], [0.11, -0.085], [0, -0.095]]);
  const sweet = { pink: ['f29ab4', 'fbd3de'], green: ['8fc466', 'cfe8b4'], blue: ['7fb9e6', 'd1e8f8'], yellow: ['f3c950', 'fbeab0'], plum: ['a77cc9', 'dfcbee'] };
  // A plain mochi, with its paper and a little dusting; its face is left out.
  const one = (k, n, lift = 0) => card(w, h, 'fdfaf3', sweet[k][0], [cut(soft(0.32, 0.1, 0.045), 0.01, 'fdfaf3', [0, -0.09 + lift, 0], { e: 0.003 }), cut(dome, 0.07, sweet[k][1], [0, 0.02 + lift, 0.03], { o: 1, e: 0.033, f: 'soft' }), ...many(n, (i) => cut(round(0.024, 14), 0.01, 'fdfaf3', [(i - (n - 1) / 2) * 0.062, -0.235, 0], { e: 0.003 })), cut([[0, 0.05], [0.03, 0.02], [0, -0.02], [-0.03, 0.02]], 0.01, '5f9b48', [0, 0.215, 0], { o: 1, e: 0.003 })], 'e8738f');
  const real = (c, x, z, r = 0.15) => [blob([r, r * 0.68, r, 2.3, 0.94, 0.94], c, [x, r * 0.66 + 0.02, z], { f: 'soft' }), cut(Array.from({ length: 24 }, (_, i) => { const a = (i * Math.PI) / 12, q = r * (i % 2 ? 1.18 : 1.1); return [q * Math.cos(a), q * Math.sin(a)]; }), 0.02, 'fdfaf3', [x, 0.012, z], { r: UP, e: 0.004, f: 'matte' })];
  return {
    parts: [
      // A hand of seven stays in its order: pairs side by side.
      ...['pink', 'pink', 'yellow', 'green', 'green', 'blue', 'plum'].flatMap((k, i) => { const a = (i - 3) * 9.5; return as(one(k, [2, 2, 1, 3, 3, 4, 2][i]), [Math.sin(a * RAD) * 1.9, 0.37 + Math.cos(a * RAD) * 1.9 - 1.9 + 0.3, -0.36 + i * 0.024], [-10, 0, -a]); }),
      cut(rounded([[-1.04, 0, 0.03], [1.04, 0, 0.03], [0.98, 0.13, 0.05], [0.44, 0.31, 0.12], [-0.44, 0.31, 0.12], [-0.98, 0.13, 0.05]]), 0.26, 'e8738f', [0, 0, -0.26], { e: 0.02, f: 'satin' }),
      ...flat(one('yellow', 4), [-0.26, 0, 0.42], 4), ...flat(one('blue', 1), [0.26, 0, 0.42], -4), ...pile(w, h, 12, 'e8738f', [-0.86, 0, 0.42], 12, card(w, h, 'fdfaf3', 'e8738f', [cut(dome, 0.05, 'fbd3de', [0, 0, 0.02], { o: 1, e: 0.024, f: 'soft' })])),
      ...real('fbd3de', 0.76, 0.24), ...real('cfe8b4', 0.98, 0.5, 0.13), ...real('fbf4e4', 0.7, 0.58, 0.13),
    ],
    view: [-0.3, 0.35],
  };
}

const HEX = (r, t = 0) => Array.from({ length: 6 }, (_, i) => [+(r * Math.cos((i * 60 + t) * RAD)).toFixed(4), +(r * Math.sin((i * 60 + t) * RAD)).toFixed(4)]);
function harmonies() {
  const c = { w: '3f8fd0', g: '8d949d', b: '8a5a34', l: '4fa045', y: 'f0c33a', r: 'd2432f' }, R = 0.215;
  // The land: five rows of six-sided places; stacks of round wooden discs on them, low to high.
  const lands = [['', 'g', 'ggg', 'gg'], ['y', 'bbl', 'gg', 'w', ''], ['y', 'bl', 'w', 'w', 'br'], ['y', 'l', 'bbl', 'w', ''], ['', 'gr', 'bl', 'w']];
  const at = (j, i) => [(j - 2) * R * 1.53, (i - (lands[j].length - 1) / 2) * R * 1.76];
  const t = 0.075;
  const cube = (x, y, z, k = 'f08a2c') => as([box([0.1, 0.1, 0.1, 0.01], k, [0, 0.05, 0], { f: 'satin' })], [x, y, z], [0, 20, 0]);
  const animalCard = (k, shape, dots) => card(0.42, 0.62, 'f7f1e2', k, [cut(scaled(shape, 0.26), 0.01, 'fbf4e2', [0, 0.02, 0], { o: 1, e: 0.003 }), ...dots.map((q, i) => cut(HEX(0.05), 0.01, c[q], [-0.1 + i * 0.1, -0.2 + (i % 2) * 0.03, 0], { e: 0.003 }))], '3b6f7c');
  return {
    parts: [
      lay(rounded([[-0.98, -0.9, 0.08], [0.98, -0.9, 0.08], [0.98, 0.9, 0.08], [-0.98, 0.9, 0.08]]), 0.04, 'e9dcc0', [0, 0, 0], { e: 0.008, f: 'matte' }),
      ...lands.flatMap((col, j) => col.flatMap((s, i) => { const [x, z] = at(j, i); return [cut(HEX(R * 0.97), 0.01, 'cdbb92', [x, 0.042, z], { r: UP, e: 0.002, f: 'matte' }), cut(HEX(R * 0.88), 0.01, 'f4ebd3', [x, 0.045, z], { r: UP, e: 0.002, f: 'matte' }), ...[...s].map((k, n) => cut(round(0.145, 28), t, c[k], [x, 0.05 + t * (n + 0.5), z], { r: UP, e: 0.014, f: 'satin' }))]; })),
      ...[[0, 2, 1], [1, 1, 3], [2, 1, 2], [3, 3, 1], [4, 2, 2]].flatMap(([j, i, n]) => { const [x, z] = at(j, i); return j === 3 && i === 3 ? cube(x, 0.05 + t * n, z) : cube(x, 0.05 + t * lands[j][i].length, z); }),
      ...propped(animalCard('5a9a86', HARE, ['y', 'l', 'y']), 0.62, [-0.5, 0, -1.02], 16, 8), ...propped(animalCard('c47a4c', TORTOISE.map(([a, b]) => [a, b + 0.1]), ['w', 'g', 'w']), 0.62, [0, 0, -1.06], 16, 0), ...propped(animalCard('6a7fb4', SQUIRREL, ['b', 'l', 'r']), 0.62, [0.5, 0, -1.02], 16, -8),
      // Three to take next.
      ...[['w', 0], ['l', 0.31], ['r', 0.62]].map(([k, z]) => cut(round(0.145, 28), t, c[k], [1.2, t / 2, z - 0.2], { r: UP, e: 0.014, f: 'satin' })), ...cube(1.18, 0, -0.52), ...cube(1.34, 0, -0.44),
    ],
    view: [-0.45, 0.5],
  };
}

function piles() {
  const w = 0.4, h = 0.54;
  const shirt = both([[0, 0.12], [0.045, 0.14], [0.1, 0.12], [0.17, 0.04], [0.125, 0.0], [0.09, 0.03], [0.09, -0.14], [0, -0.14]]), pants = both([[0, 0.14], [0.085, 0.14], [0.1, -0.15], [0.025, -0.15], [0, 0.05]]), dress = both([[0, 0.09], [0.03, 0.09], [0.045, 0.15], [0.065, 0.15], [0.06, 0.04], [0.045, 0.0], [0.13, -0.15], [0, -0.15]]);
  const swim = both([[0, 0.04], [0.035, 0.07], [0.05, 0.15], [0.07, 0.15], [0.075, 0.04], [0.06, -0.01], [0.085, -0.08], [0.03, -0.14], [0, -0.145]]), sock = [[-0.05, 0.15], [0.05, 0.15], [0.05, 0.0], [0.12, -0.06], [0.11, -0.12], [0.02, -0.13], [-0.05, -0.05]], hat = both([[0, 0.12], [0.07, 0.1], [0.1, -0.02], [0.17, -0.05], [0.17, -0.08], [0, -0.09]]);
  const wear = {
    shirt: ['3a8ed8', 'ffe06a', shirt, [box([0.17, 0.022, 0.012, 0.002], 'ffffff', [0, -0.02, 0.004]), box([0.17, 0.022, 0.012, 0.002], 'ffffff', [0, -0.08, 0.004])]], pants: ['f2b13a', '33569c', pants, [box([0.16, 0.022, 0.012, 0.003], 'e6d7b0', [0, 0.128, 0.004])]],
    dress: ['5fc0a0', 'e0528a', dress, [box([0.084, 0.02, 0.012, 0.003], 'ffe9f0', [0, 0.0, 0.004])]], swim: ['f3d44a', '2fa8b8', swim, [...[[-0.03, 0.0], [0.03, -0.03], [0, -0.08]].map(([x, y]) => cut(round(0.013, 10), 0.012, 'ffffff', [x, y, 0.004], { e: 0.002 }))]],
    sock: ['e86f5a', 'f7f3e8', sock, [box([0.1, 0.02, 0.012, 0.003], 'd23f4e', [0, 0.115, 0.004]), box([0.1, 0.02, 0.012, 0.003], 'd23f4e', [0, 0.07, 0.004])]], hat: ['8a6fd0', 'f4a03c', hat, [box([0.19, 0.03, 0.012, 0.003], '7a3f2a', [0, -0.022, 0.004])]],
  };
  const one = (k) => { const [back, c, p, on] = wear[k]; return card(w, h, 'fbf8f0', back, [cut(p, 0.014, c, [0, 0, 0], { e: 0.004, f: 'soft' }), ...on], '3a3f5c'); };
  const heap = (k, x, z, yaw, n = 4, rest = k) => many(n, (i) => as(flat(one(i === n - 1 ? k : i === n - 2 ? rest : k), [0, 0, 0]), [x + (((i * 7) % 5) - 2) * 0.022, i * 0.03, z + (((i * 3) % 5) - 2) * 0.02], [0, yaw + (((i * 5) % 7) - 3) * 4, 0]));
  const folded = (cs, x, z) => cs.flatMap((c, i) => [box([0.36 - i * 0.012, 0.062, 0.28, 0.028], c, [x + ((i % 2) * 2 - 1) * 0.008, 0.031 + i * 0.06, z], { f: 'cloth' }), box([0.36 - i * 0.012, 0.004, 0.012, 0.001], 'ffffff', [x + ((i % 2) * 2 - 1) * 0.008, 0.031 + i * 0.06, z + 0.139])]);
  return {
    parts: [
      // Six heaps, some already of one kind, and the four in the middle that all may take from.
      ...heap('shirt', -0.96, -0.42, 6), ...heap('pants', -0.96, 0.42, -8, 4, 'sock'), ...heap('dress', 0.96, -0.42, -5), ...heap('swim', 0.96, 0.42, 8, 4, 'hat'), ...heap('sock', -0.32, 0.78, 4), ...heap('hat', 0.32, 0.78, -6),
      ...flat(one('swim'), [-0.24, 0, -0.3], 3), ...flat(one('sock'), [0.24, 0, -0.3], -3), ...flat(one('shirt'), [-0.24, 0, 0.27], -2), ...flat(one('dress'), [0.24, 0, 0.27], 2),
      ...propped(one('hat'), h, [-0.5, 0, -0.76], 14, 6), ...propped(one('pants'), h, [0.5, 0, -0.76], 14, -6), ...folded(['3a8ed8', 'e0528a', 'f4a03c', '2fa8b8', 'f7f3e8'], 0, -0.86),
    ],
    view: [-0.35, 0.52],
  };
}

function everdellDuo() {
  const y = 0.056;
  const river = many(9, (i) => { const x = -0.92 + i * 0.23, z = 0.06 + Math.sin(i * 0.8) * 0.13; return as([cut(soft(0.22, 0.2, 0.03), 0.022, i % 2 ? '4fa3c4' : '66b5cf', [0, 0.011, 0], { r: UP, e: 0.005, f: 'gloss' }), [twig([0, 0.02, 0], 20, 0.6), as([pebble(0.034, 0.03, 'b4bac1', [0, 0.022, 0], { f: 'matte' })]), resin([0, 0.016, 0], 40), berry([0, 0.018, 0])][i % 4].map((q) => q)].flat(), [x, y, z], [0, Math.cos(i * 0.8) * -20, 0]); });
  // Sun and moon stand on their own feet: they mark whose turn it is.
  const stand = (c) => [box([0.2, 0.04, 0.12, 0.01], c, [0, 0.02, 0])];
  const sun = [...stand('b9762c'), cut(star(0.3, 0.215, 14), 0.035, 'f6b52e', [0, 0.32, 0], { e: 0.008, f: 'gloss' }), cut(round(0.17, 28), 0.05, 'ffd95c', [0, 0.32, 0], { e: 0.01, f: 'gloss' })];
  const crescent = [...Array.from({ length: 15 }, (_, i) => { const a = (48 + i * 19) * RAD; return [0.26 * Math.cos(a), 0.26 * Math.sin(a)]; }), ...Array.from({ length: 9 }, (_, i) => { const a = (296 - i * 29) * RAD; return [0.1 + 0.205 * Math.cos(a), 0.205 * Math.sin(a)]; })];
  const moon = [...stand('4a5a94'), cut(crescent, 0.04, 'dfe6f6', [0, 0.29, 0], { e: 0.01, f: 'gloss' }), cut(star(0.05, 0.022, 5), 0.03, 'f4e3a4', [0.1, 0.3, 0], { e: 0.004, f: 'gloss' }), box([0.02, 0.24, 0.018, 0.004], 'aab6d8', [0.1, 0.15, 0])];
  const scene = (c, on) => card(0.3, 0.43, 'f3ead2', c, on, '37506a');
  const house = (a, b) => [cut([[-0.08, -0.08], [0.08, -0.08], [0.08, 0.02], [-0.08, 0.02]], 0.01, a, [0, 0, 0], { e: 0.002 }), cut([[-0.11, 0.02], [0.11, 0.02], [0, 0.12]], 0.012, b, [0, 0, 0], { e: 0.003 }), cut(round(0.026, 12), 0.012, '5a3a24', [0, -0.045, 0.004], { e: 0.002 })];
  const mush = (a, b) => [box([0.05, 0.11, 0.012, 0.006], b, [0, -0.05, 0]), cut(both([[0, 0.1], [0.07, 0.08], [0.115, 0.01], [0.1, -0.005], [0, -0.005]]), 0.014, a, [0, 0, 0.002], { o: 1, e: 0.004 }), ...[[-0.05, 0.03], [0.04, 0.045]].map(([x, z]) => cut(round(0.015, 10), 0.016, 'fbf4e2', [x, z, 0.004], { e: 0.002 }))];
  const leaf = (a) => [cut([[0, -0.11], [0.07, -0.02], [0.05, 0.07], [0, 0.12], [-0.05, 0.07], [-0.07, -0.02]], 0.012, a, [0, 0, 0], { o: 1, e: 0.004 }), box([0.008, 0.2, 0.016, 0.002], 'f3ead2', [0, -0.01, 0])];
  return {
    parts: [
      lay(rounded([[-1.12, -0.62, 0.1], [1.12, -0.62, 0.1], [1.12, 0.62, 0.1], [-1.12, 0.62, 0.1]]), 0.05, '37506a', [0, 0, 0], { e: 0.012 }), lay(rounded([[-1.07, -0.57, 0.08], [1.07, -0.57, 0.08], [1.07, 0.57, 0.08], [-1.07, 0.57, 0.08]]), 0.01, '7fa65a', [0, 0.046, 0], { e: 0.002, f: 'matte' }),
      ...river,
      ...flat(scene('c9764a', house('f0dcb0', '8c3f2c')), [-0.78, y, -0.3], 0), ...flat(scene('6f8fb8', mush('d2493c', 'f3ead2')), [-0.44, y, -0.3], 0), ...flat(scene('8a6fa8', leaf('8fc05c')), [-0.1, y, -0.3], 0), ...flat(scene('5a9a78', house('e6c98a', '4a6a8c')), [0.24, y, -0.3], 0),
      ...as(sun, [-0.62, 0, -0.84], [0, 10, 0]), ...as(moon, [0.62, 0, -0.84], [0, -10, 0]),
      // A season marks the corner; its wood workers wait along the bank.
      cut(round(0.17, 28), 0.03, 'e59ab0', [0.78, y + 0.012, -0.3], { r: UP, e: 0.006 }), ...many(5, (i) => cut([[0, 0], [0.04, 0.05], [0.025, 0.11], [0, 0.095], [-0.025, 0.11], [-0.04, 0.05]], 0.01, 'fdeef2', [0.78, y + 0.03, -0.3], { r: [-90, 0, i * 72], o: 1, e: 0.003 })),
      ...animal(HARE, 0.24, 'e8dcc4', [-0.82, y, 0.42], 10), ...animal(HARE, 0.24, 'e8dcc4', [-0.55, y, 0.46], -6), ...animal(TORTOISE, 0.27, '5b8f5a', [0.6, y, 0.44], 8), ...animal(TORTOISE, 0.27, '5b8f5a', [0.88, y, 0.36], -14), ...animal(SKUNK, 0.27, '4a4c58', [0.02, y, 0.46], 4), ...[1, -1].map((q) => tube([[0.1, y + 0.095, 0.46 + q * 0.041], [0.02, y + 0.098, 0.46 + q * 0.041], [-0.07, y + 0.13, 0.46 + q * 0.041], [-0.07, y + 0.19, 0.46 + q * 0.041], [-0.03, y + 0.23, 0.46 + q * 0.041]], [0.011, 0.017], 'f3f3ee', { w: 0.5 })),
      ...die(0.12, 'f3ead2', '37506a', [3, 5, 1], [0.24, 0, 0.8], 24), ...resin([-0.4, 0, 0.8], 10), ...resin([-0.27, 0, 0.84], 80), ...berry([-0.08, 0, 0.8]), ...berry([0.0, 0, 0.86]), ...twig([-0.72, 0, 0.8], -12),
    ],
    view: [-0.35, 0.35],
  };
}

function ticket() {
  const y = 0.056, C = { blue: '2b63c8', red: 'd2332c', green: '2f9a45', yellow: 'f2c72f', black: '3b3d46' };
  // The plastic wagon: long body, bowed roof, windows, a truck at each end.
  const wagon = (c, [x, h, z], yaw) => as([box([0.3, 0.07, 0.092, 0.01], c, [0, 0.067, 0], { f: 'gloss' }), cut([[-0.053, 0.098], [0.053, 0.098], [0.053, 0.11], [0.04, 0.122], [0.02, 0.129], [0, 0.131], [-0.02, 0.129], [-0.04, 0.122], [-0.053, 0.11]], 0.318, c, [0, 0, 0], { r: [0, 90, 0], e: 0.005, f: 'gloss' }), box([0.2, 0.024, 0.042, 0.008], c, [0, 0.133, 0], { f: 'gloss' }), ...[-0.1, 0.1].map((a) => box([0.075, 0.034, 0.08, 0.008], c, [a, 0.018, 0], { f: 'gloss' })), ...[-1, 1].flatMap((s) => [-0.105, -0.035, 0.035, 0.105].map((a) => box([0.036, 0.034, 0.008, 0.003], '1f2128', [a, 0.074, s * 0.046])))], [x, h, z], [0, yaw, 0]);
  const city = { a: [-1.06, -0.42], b: [-0.42, -0.52], c: [0.3, -0.5], d: [1.04, -0.3], e: [-0.98, 0.3], f: [-0.2, 0.1], g: [0.52, 0.16], h: [1.02, 0.46], i: [-0.4, 0.58], j: [0.36, 0.6] };
  const route = (a, b, n, c, filled) => { const [p, q] = [city[a], city[b]], yaw = -Math.atan2(q[1] - p[1], q[0] - p[0]) / RAD, l = Math.hypot(q[0] - p[0], q[1] - p[1]); return many(n, (i) => { const t = 0.5 + ((i - (n - 1) / 2) * 0.315) / l, x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t; return [box([0.292, 0.01, 0.112, 0.004], '3b352c', [x, y, z], { r: [0, yaw, 0] }), box([0.276, 0.01, 0.096, 0.004], c, [x, y + 0.003, z], { r: [0, yaw, 0] }), ...(filled ? wagon(C[filled], [x, y + 0.008, z], yaw) : [])]; }); };
  const land = [[-1.24, 0.5], [-1.1, 0.68], [-0.6, 0.7], [-0.2, 0.62], [0.1, 0.7], [0.5, 0.62], [0.86, 0.7], [1.2, 0.56], [1.26, 0.2], [1.12, -0.1], [1.2, -0.46], [1.0, -0.66], [0.6, -0.62], [0.3, -0.74], [-0.1, -0.68], [-0.5, -0.74], [-0.9, -0.6], [-1.16, -0.4], [-1.22, 0]];
  const waggonCard = (c, back) => card(0.56, 0.37, 'f3ead2', back, [box([0.36, 0.09, 0.02, 0.01], c, [0, 0.0, 0.004], { f: 'gloss' }), box([0.38, 0.024, 0.022, 0.008], c, [0, 0.055, 0.004], { f: 'gloss' }), ...[-0.12, -0.04, 0.04, 0.12].map((x) => box([0.045, 0.036, 0.026, 0.004], 'f3ead2', [x, 0.006, 0.004])), ...[-0.13, -0.08, 0.08, 0.13].map((x) => cut(round(0.022, 12), 0.018, '2b2c33', [x, -0.056, 0.002], { e: 0.003 })), box([0.44, 0.01, 0.012, 0.003], '5a4a38', [0, -0.084, 0])], '7a4a2c');
  return {
    parts: [
      lay(rect(2.72, 1.66, 0.04), 0.045, '6b4a30', [0, 0, 0], { e: 0.01 }), lay(rect(2.62, 1.56, 0.02), 0.008, 'a9c9cc', [0, 0.042, 0], { e: 0.001 }), lay(land, 0.008, 'e8d8ae', [0, 0.046, 0], { o: 1, e: 0.002, f: 'matte' }),
      ...route('a', 'b', 2, 'c9c3b4', 'red'), ...route('b', 'c', 2, 'e07a2c', 'red'), ...route('c', 'd', 2, 'b45aa0'), ...route('a', 'e', 2, 'f0ede4'), ...route('e', 'f', 2, '4d7fc8', 'blue'), ...route('f', 'g', 2, 'c9c3b4', 'blue'), ...route('g', 'd', 2, 'c94438', 'yellow'), ...route('g', 'h', 1, '4d9a50', 'yellow'), ...route('i', 'j', 2, 'e9c53f', 'green'), ...route('j', 'h', 2, 'c9c3b4', 'green'), ...route('f', 'c', 2, '55565e', 'black'), ...route('e', 'i', 2, '55565e'),
      ...Object.values(city).flatMap(([x, z]) => [cut(round(0.055, 20), 0.02, '7a3b22', [x, y + 0.006, z], { r: UP, e: 0.005 }), cut(round(0.038, 16), 0.012, 'f0a03c', [x, y + 0.018, z], { r: UP, e: 0.004, f: 'gloss' })]),
      ...propped(waggonCard('d2332c', 'e8b49a'), 0.37, [-0.66, 0, -1.0], 14, 6), ...propped(waggonCard('2b63c8', 'a9c4e6'), 0.37, [0, 0, -1.02], 14, 0), ...propped(waggonCard('2f9a45', 'b4d8a8'), 0.37, [0.66, 0, -1.0], 14, -6),
      ...wagon(C.red, [-0.5, 0, 0.98], 12), ...wagon(C.black, [-0.1, 0, 1.0], -8), ...wagon(C.yellow, [0.3, 0, 0.97], 16),
    ],
    view: [-0.4, 0.45],
  };
}

function levelTen() {
  // Five worlds, a row each; every card is one level and all climb to the right. Its hero is left out.
  const w = 0.2, h = 0.28, sx = 0.215, sy = 0.3;
  const worlds = [['63b8ea', '58a840', 'f6e27a'], ['f0b24a', 'c9762f', 'fbe6b0'], ['7b62c8', '3f3578', 'c9f0ff'], ['e4634e', '7a2a34', 'ffc44a'], ['4fc0b4', 'e9f4f6', 'ffffff']];
  const filled = [10, 7, 8, 5, 6];
  const one = ([sky, ground, spark], n, row) => {
    const low = -0.09, step = Math.min(n, 7) * 0.012;
    return [cut(soft(w, h, 0.018), 0.012, 'fbf8ef', [0, 0, 0], { e: 0.003 }), box([w - 0.024, h - 0.024, 0.008, 0.003], sky, [0, 0, 0.005]), box([w - 0.024, 0.05, 0.008, 0.002], ground, [0, low - 0.012, 0.009]), box([0.05, 0.02, 0.01, 0.002], ground, [-0.045, low + 0.045, 0.009]), box([0.05, 0.02, 0.01, 0.002], ground, [0.012, low + 0.055 + step, 0.009]), box([0.05, 0.02, 0.01, 0.002], ground, [0.052, low + 0.09 + step * 1.2, 0.009]), row % 2 ? cut(round(0.016, 10), 0.01, spark, [-0.04, 0.09, 0.009], { e: 0.002 }) : cut(star(0.022, 0.011, 5), 0.01, spark, [-0.04, 0.09, 0.009], { e: 0.002 })];
  };
  // The card that starts a row over: a plain turning arrow.
  const reset = [cut(soft(w, h, 0.018), 0.012, 'fbf8ef', [0, 0, 0], { e: 0.003 }), box([w - 0.024, h - 0.024, 0.008, 0.003], '2d3142', [0, 0, 0.005]), ring([0.045, 0.01], 'ffd23c', [0, 0, 0.012], { r: [0, 0, 40] }), cut([[0, 0.03], [0.026, -0.016], [-0.026, -0.016]], 0.014, 'ffd23c', [0.045, 0.03, 0.012], { e: 0.002, r: [0, 0, 24] })];
  const cards = many(5, (j) => many(10, (i) => { const at = [(i - 4.5) * sx, (2 - j) * sy, 0.02]; const isReset = [[5, 9], [3], [6], [2], [4]][j].includes(i); return i >= filled[j] ? [cut(soft(w * 0.92, h * 0.92, 0.018), 0.006, '4a5170', [at[0], at[1], 0.013], { e: 0.001 })] : (isReset ? reset : one(worlds[j], i, j)).map((q) => ({ ...q, at: q.at.map((v, k) => v + at[k]) })); }));
  return {
    parts: [
      ...propped([cut(rect(2.26, 1.6, 0.05), 0.03, '363c56', [0, 0, 0], { e: 0.008, f: 'matte' }), ...cards], 1.6, [0, 0, -0.3], 34, 0, '363c56'),
      ...many(4, (i) => as(place(i === 1 ? reset : one(worlds[(i * 2 + 1) % 5], i * 2, i), [0, 0, 0], 1.35), [-0.48 + i * 0.32, 0.014 + i * 0.002, 0.34], [-90, 0, 6 - i * 4])),
    ],
    view: [-0.3, 0.25],
  };
}

const G = (n) => `g-microcenter-${n}`;
export default {
  [G(649953)]: iqFit(), [G(664931)]: iqTwins(), [G(665024)]: iqCircuit(), [G(670930)]: trickLock(), [G(677215)]: iqGears(), [G(683154)]: reverso(), [G(683192)]: romanBox(),
  [G(694777)]: sushiCheckers(), [G(694869)]: mancala(), [G(694873)]: medora(),
  [G(698293)]: azul(), [G(698294)]: carcassonne(), [G(698295)]: everdell(), [G(698296)]: splendor(), [G(698299)]: skull(), [G(698301)]: seaSalt(), [G(698302)]: theGame(), [G(698303)]: heat(), [G(698305)]: monkeyPalace(),
  [G(698314)]: qwirkle(), [G(698319)]: ringer(), [G(698320)]: ziggurat(), [G(698332)]: clue(), [G(698333)]: yahtzee(), [G(698338)]: risk(), [G(698341)]: slam(),
  [G(703561)]: brickLike(), [G(703565)]: mochi(), [G(703567)]: harmonies(), [G(703568)]: piles(), [G(703569)]: everdellDuo(), [G(713946)]: ticket(), [G(720131)]: levelTen(),
};
