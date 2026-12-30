/** Tabletop, first half: deck boxes, a binder, sleeves, dice, and games shown by their own pieces. By eye from the products; no lettering, no art copied. */
import { Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, ring, rounded, star, tube as line, turn } from '../kit.mjs';

/** A tube with a place of its own, like every other shape, so that groups can be moved. */
const tube = (p, t, c, o) => line(p, t, c, { at: [0, 0, 0], ...o });
const RAD = Math.PI / 180;
const quat = ([x, y, z] = [0, 0, 0]) => new Quaternion().setFromEuler(new Euler(x * RAD, y * RAD, z * RAD));
const degrees = (q) => { const e = new Euler().setFromQuaternion(q); return [e.x, e.y, e.z].map((v) => +(v / RAD).toFixed(2)); };
/** Turns (r) then moves (at) a group of parts as one, keeping each part's own turn. */
const pose = (parts, at, r = [0, 0, 0]) => {
  const q = quat(r);
  return parts.flatMap((p) => (p.m ? [{ ...p, m: undefined }, flip(p)] : [p])).map((p) => {
    const v = new Vector3(...(p.at ?? [0, 0, 0])).applyQuaternion(q);
    return { ...p, at: [v.x + at[0], v.y + at[1], v.z + at[2]].map((n) => +n.toFixed(4)), r: degrees(q.clone().multiply(quat(p.r))) };
  });
};
/** The same part on the other side: only for shapes that are their own mirror image, and for tubes and outlines. */
const flip = (p) => ({ ...p, m: undefined, at: [-(p.at?.[0] ?? 0), p.at?.[1] ?? 0, p.at?.[2] ?? 0], r: p.r && [p.r[0], -p.r[1], -p.r[2]], ...(['tube', 'cut'].includes(p.s) ? { p: p.p.map(([x, ...o]) => [-x, ...o]) } : {}) });
const j = (n, parts) => parts.map((p) => ({ ...p, j: n }));
const rect = (w, h, r) => rounded([[-w / 2, -h / 2, r], [w / 2, -h / 2, r], [w / 2, h / 2, r], [-w / 2, h / 2, r]]);
const oval = (a, b, n = 20) => Array.from({ length: n }, (_, i) => [+(a * Math.cos((i * 2 * Math.PI) / n)).toFixed(4), +(b * Math.sin((i * 2 * Math.PI) / n)).toFixed(4)]);
const DOWN = [-90, 0, 0];

/** A card facing +z: its back colour is its edge, `face` its front, `on` what lies on it (local, z from 0.012). */
const T = 0.014, UP = 0.013;
const card = (w, h, back, face, on = [], edge = 0.03) => [
  cut(rect(w, h, 0.035), T, back, [0, 0, 0], { e: 0.003 }),
  cut(rect(w - edge * 2, h - edge * 2, 0.02), 0.008, face, [0, 0, 0.0075], { e: 0.001 }),
  ...on,
];
/** A flat mark on a card. */
const flat = (p, c, x = 0, y = 0, o = {}) => cut(p, 0.008, c, [x, y, UP], { e: 0.001, ...o });
const dot = (r, c, x = 0, y = 0, z = UP, o = {}) => cut(oval(r, r, r < 0.04 ? 12 : 26), 0.008, c, [x, y, z], { e: 0.001, ...o });
/** A soft-edged round of card or sweet, far lighter to draw than a blob: for shapes used by the dozen. */
const pad = (a, b, d, c, x = 0, y = 0, z = 0, o = {}) => cut(oval(a, b, 16), d, c, [x, y, z], { e: d * 0.42, ...o });
/** A flat picture drawn k times as large, no thicker. */
const grow = (parts, k) => parts.map((p) => ({ ...p, at: [(p.at?.[0] ?? 0) * k, (p.at?.[1] ?? 0) * k, p.at?.[2] ?? 0], ...(p.s === 'cut' ? { p: p.p.map((q) => q.map((v) => +(v * k).toFixed(4))) } : p.s === 'tube' ? { p: p.p.map(([x, y, z]) => [x * k, y * k, z]), t: p.t.map((v) => v * k) } : { p: p.p.map((v, i) => (i < 2 ? v * k : v)) }) }));
const bar = (w, h, c, x = 0, y = 0, z = UP, o = {}) => box([w, h, 0.008, 0.003], c, [x, y, z], o);
const stroke = (p, t, c, o = {}) => tube(p.map(([x, y]) => [x, y, UP]), [t, t], c, { w: 0.35, ...o });
/** A squared pile of cards lying down, a few of them a little askew. */
const pile = (w, d, h, side, back, at, yaw = 0) => pose([
  box([w, h, d, 0.012], side, [0, h / 2, 0], { f: 'matte' }),
  ...[0.25, 0.5, 0.75].map((k) => box([w + 0.004, 0.004, d + 0.004, 0.001], 'b9b2a4', [0, h * k, 0], { f: 'matte' })),
  cut(rect(w, d, 0.035), T, back, [0, h + T / 2, 0], { r: DOWN, e: 0.003 }),
], at, [0, yaw, 0]);
/** A plain box standing on its foot, lid and base meeting low down. */
const carton = (w, h, d, c, side, at, yaw = 0, on = []) => pose([
  box([w, h, d, 0.012], c, [0, h / 2, 0], { f: 'satin' }),
  box([0.006, h - 0.03, d - 0.03, 0.002], side, [-w / 2, h / 2, 0]),
  box([w - 0.03, h - 0.03, 0.006, 0.002], side, [0, h / 2, -d / 2]),
  ...on.map(({ at: [x, y, z] = [0, 0, 0], ...p }) => ({ ...p, at: [x, y, z + d / 2 - 0.007] })),
], at, [0, yaw, 0]);

/* Deck boxes */

/** A Satin box: a tall plastic box with cut corners, its lid pulled straight off, an oval clasp on the seam. */
const satin = ({ w, d, h, seam, tray, c, f = 'satin', line = '15161a', clasp = 'b9bdc6', inner = '1b1c20', on = () => [] }) => {
  const k = 0.07, o = [[-w / 2 + k, -d / 2], [w / 2 - k, -d / 2], [w / 2, -d / 2 + k], [w / 2, d / 2 - k], [w / 2 - k, d / 2], [-w / 2 + k, d / 2], [-w / 2, d / 2 - k], [-w / 2, -d / 2 + k]];
  const slab = (a, b, e, col = c, s = 1, fin = f) => cut(o.map(([x, z]) => [x * s, z * s]), b - a, col, [0, (a + b) / 2, 0], { r: DOWN, e, f: fin });
  const g = 0.006;
  const lid = [slab(seam + g, h - 0.041, 0.003), slab(h - 0.084, h, 0.04), slab(seam - 0.0, seam + 0.03, 0.002, line, 0.985, 'matte')];
  return {
    parts: [
      ...(tray ? [slab(0, 0.0462, 0.022), slab(0.023, tray - g, 0.003), slab(tray - 0.03, tray + 0.03, 0.002, line, 0.985, 'matte'), slab(tray + g, seam - g, 0.004)] : [slab(0, 0.0462, 0.022), slab(0.023, seam - g, 0.003)]),
      // Inside: the collar the lid grips, and the deck standing in it.
      box([w - 0.1, 0.12, d - 0.1, 0.03], inner, [0, seam + 0.02, 0], { f: 'satin' }),
      box([w - 0.17, h - seam - 0.12, d - 0.2, 0.012], 'efece4', [0, seam + (h - seam) / 2 - 0.08, 0], { f: 'matte' }),
      ...[-0.18, -0.06, 0.06, 0.18].map((z) => box([w - 0.164, h - seam - 0.116, 0.006, 0.002], 'a9a396', [0, seam + (h - seam) / 2 - 0.08, z], { f: 'matte' })),
      ...j(0, lid),
      ...on(w, h, d, seam, 0),
      // The clasp: a blank oval.
      ...j(0, [cut(oval(0.19, 0.085), 0.05, clasp, [0, seam, d / 2 + 0.012], { e: 0.018, f: 'metal' }), cut(oval(0.15, 0.055), 0.03, clasp, [0, seam, d / 2 + 0.027], { e: 0.006, f: 'metal' })]),
    ],
    joints: [{ label: 'Lift the lid', to: [0, 0.62, 0] }],
  };
};
const CUBE = { w: 0.82, d: 0.76, h: 1.04, seam: 0.42 }, TOWER = { w: 0.85, d: 0.78, h: 1.32, seam: 0.66, tray: 0.17 };

/** Something laid on each of the four sides, and moved with the lid where it is above the seam. */
const sides = (w, d, on) => [[0, d / 2, 0, w], [w / 2, 0, 90, d], [0, -d / 2, 180, w], [-w / 2, 0, 270, d]].flatMap(([x, z, yaw, wide], i) => pose(on(i, wide), [x, 0, z], [0, yaw, 0]));

/* Dice */

const PHI = (1 + Math.sqrt(5)) / 2;
const ups = (l) => l.flatMap(([x, y, z]) => [1, -1].flatMap((a) => [1, -1].flatMap((b) => [1, -1].map((c) => [x * a, y * b, z * c])))).filter((p, i, all) => all.findIndex((q) => q.every((v, k) => Math.abs(v - p[k]) < 1e-6)) === i);
const round3 = ([x, y, z]) => [[x, y, z], [y, z, x], [z, x, y]];
const corners = {
  4: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]],
  6: ups([[1, 1, 1]]),
  8: ups([[1, 0, 0], [0, 1, 0], [0, 0, 1]]),
  10: [[0, 1.05, 0], [0, -1.05, 0], ...Array.from({ length: 10 }, (_, i) => [Math.cos((i * Math.PI) / 5), (i % 2 ? 1 : -1) * 0.1108, Math.sin((i * Math.PI) / 5)])],
  12: ups([[1, 1, 1], ...round3([0, 1 / PHI, PHI])]),
  20: ups(round3([0, 1, PHI])),
};
/** The faces of a solid from its corners: each with its middle, its way out and its outline seen from outside. */
const faces = (pts) => {
  const v = pts.map((p) => new Vector3(...p)), out = [];
  for (let a = 0; a < v.length; a++) for (let b = a + 1; b < v.length; b++) for (let c = b + 1; c < v.length; c++) {
    const n = v[b].clone().sub(v[a]).cross(v[c].clone().sub(v[a])).normalize();
    if (n.dot(v[a]) < 0) n.negate();
    const far = n.dot(v[a]);
    if (far < 1e-6 || v.some((p) => n.dot(p) > far + 1e-3) || out.some((f) => f.n.dot(n) > 0.9999)) continue;
    const on = v.filter((p) => n.dot(p) > far - 1e-3);
    out.push({ n, on, mid: on.reduce((s, p) => s.add(p), new Vector3()).divideScalar(on.length) });
  }
  return out;
};
/**
 * A die of `n` sides, `R` from its middle to a corner, resting on a face at `at`. Every side is its own
 * plate: `skin(i)` gives its colour and finish; `patch` a second, smaller plate worn into it.
 */
const die = (n, R, at, spin, { skin, patch, core }) => {
  const long = Math.max(...corners[n].map((p) => Math.hypot(...p)));
  const f = faces(corners[n].map((p) => p.map((x) => (x * R) / long)));
  const q0 = new Quaternion().setFromUnitVectors(f[0].n, new Vector3(0, -1, 0));
  const low = f[0].n.dot(f[0].mid);
  const parts = f.flatMap(({ n: way, on, mid }, i) => {
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), way), back = q.clone().invert();
    const flatten = on.map((p) => p.clone().sub(mid).applyQuaternion(back)).map((p) => [p.x, p.y]).sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    const sized = (k) => flatten.map((p) => p.map((x) => +(x * k).toFixed(4)));
    const blunt = (l) => rounded(l.map(([x, y]) => [x, y, R * (n === 4 ? 0.12 : 0.05)]));
    const d = 0.05 * R + 0.012, put = (deep) => mid.clone().addScaledVector(way, -deep).toArray();
    const [c, fin] = skin(i);
    return [
      cut(blunt(sized(n === 4 ? 0.965 : 0.985)), d, c, put(d / 2), { r: degrees(q), e: 0.012, f: fin }),
      ...(patch && i ? [cut(sized(0.62), 0.008, patch, put(-0.001), { r: degrees(q), e: 0.003, f: 'matte' })] : []),
    ];
  });
  return pose(pose([...parts, ...(core ? core(low) : [])], [0, low, 0], degrees(q0)), at, [0, spin, 0]);
};
/** The seven dice of a set, stood about: [sides, size, x, z, turn]. */
const SEVEN = [[20, 0.32, 0, 0.06, 12], [12, 0.3, -0.6, -0.12, 30], [6, 0.31, 0.6, -0.1, 24], [10, 0.29, -0.34, 0.56, 8], [8, 0.29, 0.3, 0.58, 40], [4, 0.33, 0, -0.56, 70], [10, 0.29, 0.86, 0.42, 50]];
const seven = (look) => SEVEN.flatMap(([n, R, x, z, t], i) => die(n, R, [x, 0, z], t, look(i, n)));
/** The same seven in three stacks, resting face on face: [sides, size, x, z, turn, what it stands on]. */
const flatTall = (n, R) => { const l = Math.max(...corners[n].map((p) => Math.hypot(...p))), f = faces(corners[n].map((p) => p.map((x) => (x * R) / l))); return 2 * f[0].n.dot(f[0].mid); };
const stacked = (look) => [[[10, 0.33, 20], [10, 0.33, 66]], [[12, 0.32, 10], [8, 0.36, 34], [4, 0.36, 8]], [[6, 0.34, 28], [20, 0.33, 12]]].flatMap((pillar, c) => { let y = 0; return pillar.flatMap(([n, R, t], i) => { const made = die(n, R, [(c - 1) * 0.72, y, c === 1 ? -0.1 : 0.06], t, look(c * 3 + i, n)); y += flatTall(n, R); return made; }); });

/* Games */

/** A card leaning back on what stands behind it, its foot on the table. */
const lean = (parts, w, h, x, z, t = 14, roll = 0, yaw = 0) => {
  const a = Math.abs(roll) * RAD, up = ((h / 2) * Math.cos(a) + (w / 2) * Math.sin(a)) * Math.cos(t * RAD) + 0.006;
  return pose(pose(parts, [0, up, 0], [-t, 0, roll]), [x, 0, z], [0, yaw, 0]);
};
/** A card lying on the table (or `lift` above it, on another). */
const lie = (parts, x, z, spin = 0, lift = 0) => pose(parts, [x, T / 2 + lift, z], [-90, 0, spin]);
const W = 0.63, H = 0.88;

/* Go Cuckoo!: the tin, its two-coloured sticks for a nest, eggs, and the bird that goes on last. */
const cuckoo = () => {
  const ends = ['e2574c', 'f2b632', '3f9f6b', '3a7fc4', 'e98aa8'];
  const stick = (a, b, i) => {
    const m = (t) => a.map((v, k) => v + (b[k] - v) * t);
    return [tube([a, b], [0.021, 0.021], 'e3c793', { f: 'matte' }), tube([m(-0.004), m(0.14)], [0.0235, 0.0235], ends[i % 5]), tube([m(0.86), m(1.004)], [0.0235, 0.0235], ends[(i * 2 + 1) % 5])];
  };
  const top = 1.3, standing = Array.from({ length: 9 }, (_, i) => { const a = i * 0.7 + 0.2; return stick([Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.2], [Math.cos(a) * 0.27, 1.52 + (i % 3) * 0.06, Math.sin(a) * 0.27], i); });
  const lying = [[-0.62, 0.02, 0.58, 0.14], [-0.5, -0.32, 0.55, 0.3], [-0.3, 0.55, 0.22, -0.58], [0.38, 0.5, -0.18, -0.6], [-0.6, 0.24, 0.6, -0.16]].map(([a, b, c, d], i) => stick([a, top + 0.03 + i * 0.03, b], [c, top + 0.05 + i * 0.03, d], i + 2));
  const egg = (x, y, z, r) => blob([0.088, 0.115, 0.088, 2, 0.82, 0.82], 'f7f3e8', [x, y, z], { r: [0, 0, r], f: 'satin' });
  return { parts: [
    turn([[0, 0], [0.32, 0, 0.01], [0.32, 1.3, 0.008], [0.3, 1.3, 0.004], [0.3, 0.06], [0, 0.06]], '24617f', [0, 0, 0], { f: 'satin' }),
    ring([0.32, 0.012], 'c9ced6', [0, 0.012, 0], { r: [90, 0, 0], f: 'metal' }), ring([0.31, 0.014], 'c9ced6', [0, 1.3, 0], { r: [90, 0, 0], f: 'metal' }),
    // Round the tin: a woven blue bowl, twigs over it and pale sky above.
    turn([[0.324, 0.74], [0.324, 1.26, 0.002], [0.316, 1.26], [0.316, 0.74]], 'f0c3a6', [0, 0, 0]),
    ...Array.from({ length: 16 }, (_, i) => { const a = i * 22.5, s = Math.sin(a * RAD), c = Math.cos(a * RAD); return box([0.03, 0.3, 0.012, 0.005], ['7a4a2b', 'd98a3c', '4b2f22'][i % 3], [s * 0.32, 0.7 + (i % 3) * 0.03, c * 0.32], { r: degrees(quat([0, a, 0]).multiply(quat([0, 0, i % 2 ? 32 : -38]))) }); }),
    ...[0, 60, 120, 180, 240, 300].map((a) => blob([0.055, 0.075, 0.014], 'f5efe2', [Math.sin(a * RAD) * 0.32, 0.5, Math.cos(a * RAD) * 0.32], { r: [0, a, 0] })),
    ...standing.flat(), ...lying.flat(),
    egg(-0.2, top + 0.22, 0.12, 62), egg(0.22, top + 0.22, 0.1, -70), egg(0.02, top + 0.21, 0.27, 84),
    // The bird, on the nest.
    ...pose([
      blob([0.17, 0.2, 0.15, 2.2, 0.9, 0.9], 'e0507e', [0, 0.2, 0]), blob([0.13, 0.13, 0.12], 'e0507e', [0, 0.45, 0.03]),
      blob([0.03, 0.035, 0.015], 'ffffff', [0.055, 0.49, 0.135], { m: 1 }), blob([0.014, 0.018, 0.01], '15161a', [0.055, 0.49, 0.148], { m: 1, f: 'gloss' }),
      tube([[0, 0.44, 0.12], [0, 0.43, 0.22], [0, 0.41, 0.31]], [0.036, 0.008], '3f74b8'),
      ...[-22, 0, 22].map((a) => tube([[0, 0.56, 0], [Math.sin(a * RAD) * 0.07, 0.64, -0.01], [Math.sin(a * RAD) * 0.16, 0.7, -0.03]], [0.024, 0.01], 'b8305c')),
      blob([0.045, 0.13, 0.1, 2.2], '8a3a8e', [0.165, 0.22, -0.01], { m: 1, r: [18, 0, 12] }),
      ...[-16, 0, 16].map((a) => tube([[0, 0.12, -0.1], [Math.sin(a * RAD) * 0.14, 0.18, -0.24], [Math.sin(a * RAD) * 0.24, 0.27, -0.36]], [0.04, 0.02], a ? '8a3a8e' : 'b8305c', { w: 0.8 })),
    ], [0, top + 0.17, -0.04]),
    // Two eggs and a stick still to be played.
    egg(0.62, 0.088, 0.3, 90), egg(0.5, 0.088, 0.52, 80), ...stick([-0.75, 0.024, 0.32], [0.18, 0.024, 0.72], 3),
  ], view: [-0.5, 0.24] };
};

/* Tapple: the wheel of twenty letter tabs round a big timer button. */
const tapple = () => {
  const round = (n, r, y, f, from = 0) => Array.from({ length: n }, (_, i) => { const a = from + (i * 360) / n; return pose(f(i), [Math.sin(a * RAD) * r, y, Math.cos(a * RAD) * r], [0, a, 0]); }).flat();
  const key = [[-0.082, -0.1], [0.082, -0.1], [0.098, 0.1], [-0.098, 0.1]].map(([x, z]) => [x, -z, 0.02]);
  return { parts: [
    cyl([0.96, 1.0, 0.1, 0.03], '1c6fb5', [0, 0.05, 0], { f: 'satin' }), cyl([0.7, 0.86, 0.09, 0.03], '2a8ad4', [0, 0.135, 0], { f: 'gloss' }),
    cyl([0.6, 0.6, 0.02, 0.006], '26282d', [0, 0.182, 0], { f: 'satin' }),
    // Blue bridges over the dark ring, then the hub.
    ...round(5, 0.46, 0.19, () => [box([0.2, 0.06, 0.28, 0.02], '2a8ad4', [0, 0, 0], { f: 'gloss' })]), ...round(5, 0.46, 0.19, () => [box([0.1, 0.05, 0.12, 0.015], '4a4d55', [0, 0, 0], { f: 'gloss' })], 36),
    cyl([0.32, 0.37, 0.09, 0.02], '1c6fb5', [0, 0.21, 0], { f: 'gloss' }),
    // The tabs, grey-black; one is tapped down.
    ...round(20, 0.98, 0.115, (i) => [
      cut(rounded(key.map(([x, y]) => [x * 1.24, y * 1.35, 0.03])), 0.06, i === 3 ? '24262b' : '3b3e45', [0, i === 3 ? -0.03 : 0.0, 0], { r: degrees(quat([i === 3 ? 14 : 8, 0, 0]).multiply(quat(DOWN))), e: 0.014, f: 'satin' }),
    ]),
    // The button and the hand shape pressed in it.
    ...j(0, [cyl([0.23, 0.25, 0.12, 0.03], 'eceef2', [0, 0.29, 0], { f: 'gloss' }),
      ...pose([blob([0.07, 0.012, 0.065, 2.4], 'cfd3da', [0, 0, 0.02]), ...[-24, -8, 8, 24].map((a) => tube([[Math.sin(a * RAD) * 0.05, 0, -0.02], [Math.sin(a * RAD) * 0.15, 0, -0.02 - Math.cos(a * RAD) * 0.11]], [0.018, 0.015], 'cfd3da')), tube([[-0.05, 0, 0.04], [-0.12, 0, 0.0]], [0.02, 0.015], 'cfd3da')], [0, 0.35, 0])]),
    // Category cards beside it.
    ...[['2f63d0', '7fc1ee', -0.36, 1.42, 14], ['7fc1ee', '26282d', 0.1, 1.46, -3], ['9aa0ac', '2f63d0', 0.56, 1.36, -20]].flatMap(([a, b, x, z, r]) => lie(card(0.5, 0.56, 'c3c8d2', '26282d', [flat(rounded([[-0.22, 0.02], [0.22, 0.02], [0.22, 0.25, 0.08], [-0.22, 0.25, 0.08]]), a), flat(rounded([[-0.22, -0.25, 0.08], [0.22, -0.25, 0.08], [0.22, -0.02], [-0.22, -0.02]]), b), flat(star(0.07, 0.034), 'ffffff', 0, 0.135, { at: [0, 0.135, 0.019] }), dot(0.052, 'f2c230', 0, -0.135, 0.019)], 0.02), x, z, r)),
  ], joints: [{ label: 'Hit the timer', to: [0, -0.05, 0], press: 1 }], view: [-0.4, 0.62] };
};

/* Autumn: cream cards of red maple leaves and round yellow ones. */
const maple = (k) => [[0, 1], [0.16, 0.6], [0.34, 0.72], [0.3, 0.32], [0.8, 0.5], [0.7, 0.22], [0.95, 0.05], [0.45, -0.22], [0.5, -0.42], [0.06, -0.36], [0.05, -0.85], [-0.05, -0.85], [-0.06, -0.36], [-0.5, -0.42], [-0.45, -0.22], [-0.95, 0.05], [-0.7, 0.22], [-0.8, 0.5], [-0.3, 0.32], [-0.34, 0.72], [-0.16, 0.6]].map(([x, y]) => [+(x * k).toFixed(4), +(y * k).toFixed(4)]);
const autumn = () => {
  const leaf = (red, x, y, i) => (red
    ? [flat(maple(0.1), i % 2 ? 'd8481c' : 'e2662a', x, y, { r: [0, 0, i * 47] })]
    : [flat(oval(0.045, 0.062, 12), i % 2 ? 'e3a82c' : 'f0c352', x - 0.045, y - 0.01, { r: [0, 0, 24] }), flat(oval(0.045, 0.062, 12), 'eab53c', x + 0.045, y + 0.012, { r: [0, 0, -30] })]);
  const face = (red) => card(W, H, 'd98a6a', 'f7efdd', [0, 1, 2, 3, 4, 5].flatMap((i) => leaf(red(i), i % 2 ? 0.14 : -0.14, 0.27 - Math.floor(i / 2) * 0.27, i)), 0.022);
  return { parts: [
    ...carton(1.0, 1.42, 0.3, 'cdbfe0', '26305e', [-0.32, 0, -0.42], 0, [box([1.0, 0.5, 0.02, 0.006], 'e3b94c', [0, 0.25, 0]), cut(maple(0.3), 0.04, 'd8481c', [0.05, 0.86, 0.01], { e: 0.012, r: [0, 0, -14] })]),
    ...lean(face((i) => i !== 1), W, H, -0.5, 0.06, 18, 4), ...lean(face((i) => i % 3 === 0), W, H, 0.24, 0.0, 14, -5),
    ...lie(face((i) => i > 3), 0.3, 0.72, -12), ...lie(card(W, H, 'c97a5a', 'e09a78', [flat(maple(0.13), 'c4603c')], 0.02), -0.48, 0.76, 9),
    // Real leaves blown across.
    cut(maple(0.17), 0.018, 'd8481c', [0.78, 0.012, 0.3], { r: [-90, 0, 30], e: 0.006 }), cut(maple(0.13), 0.018, 'e98a30', [-0.95, 0.012, 0.5], { r: [-90, 0, 80], e: 0.006 }),
  ], view: [-0.4, 0.42] };
};

/* Flash 10: a rising row of split two-colour cards, and the storm card. */
const bolt = (k) => [[0.1, 1], [-0.55, -0.12], [-0.08, -0.12], [-0.3, -1], [0.55, 0.22], [0.08, 0.22], [0.42, 1]].map(([x, y]) => [+(x * k).toFixed(4), +(y * k).toFixed(4)]);
const flash = () => {
  const two = (a, b, line) => card(W, H, 'f4f1ea', a, [cut([[-W / 2 + 0.03, -H / 2 + 0.03], [W / 2 - 0.03, -H / 2 + 0.03], [W / 2 - 0.03, 0.05], [-W / 2 + 0.03, -0.05]], 0.008, b, [0, 0, 0.0105], { e: 0.001 }),
    stroke([[-0.24, 0.36], [-0.02, 0.12], [0.24, 0.3]], 0.006, line), stroke([[-0.22, -0.3], [0.05, -0.14], [0.2, -0.38]], 0.006, line), flat(bolt(0.055), 'ffffff', -0.2, 0.34), flat(bolt(0.055), 'ffffff', 0.2, -0.34, { r: [0, 0, 180] })], 0.022);
  const tri = (k) => [[0, k], [k * 0.98, -k * 0.7], [-k * 0.98, -k * 0.7]];
  const storm = card(W, H, 'f4f1ea', 'f59a2e', [flat(tri(0.24), 'fff0a6', 0, 0.02), cut(tri(0.17), 0.008, '16416b', [0, 0.02, 0.017], { e: 0.001 }), cut(bolt(0.13), 0.02, 'fff0a6', [0, 0.02, 0.026], { e: 0.004, f: 'glow' })], 0.022);
  const row = [['2bb3ab', 'e4117c', '9fe5df'], ['e8274f', '14596a', 'ff9db0'], ['7a3f94', 'ee6aa4', 'c99adb'], ['f2b52c', '7a3f94', 'ffe39a'], ['3f7fd0', 'f2703a', 'a9cdf6']];
  return { parts: [
    ...carton(1.0, 1.42, 0.24, 'f59a2e', '16416b', [-0.05, 0, -0.62], 0, [box([1.0, 0.71, 0.02, 0.006], '16416b', [0, 0.355, 0]), cut(tri(0.2), 0.03, 'fff0a6', [0, 1.12, 0.004], { e: 0.008 }), cut(bolt(0.13), 0.03, '16416b', [0, 1.1, 0.018], { e: 0.006 }), cut(tri(0.2), 0.03, 'fff0a6', [0, 0.3, 0.012], { e: 0.008, r: [0, 0, 180] }), cut(bolt(0.13), 0.03, '16416b', [0, 0.32, 0.026], { e: 0.006 })]),
    // The row laid out in front, each card a little over the last.
    ...row.flatMap(([a, b, l], i) => lie(two(a, b, l), -0.86 + i * 0.43, 0.42 - (i % 2) * 0.05, 0, i * 0.017)),
    ...lean(storm, W, H, 0.74, -0.32, 16, -6), ...lean(two('e8274f', '14596a', 'ff9db0'), W, H, -0.78, -0.3, 16, 7),
    box([0.2, H * 0.94, 0.14, 0.01], 'efeae0', [0.74, 0.42, -0.52]), box([0.2, H * 0.94, 0.14, 0.01], 'efeae0', [-0.78, 0.42, -0.5]),
  ], view: [-0.35, 0.5] };
};

/* Match!: black-edged cards in five colours, each with its own pattern, a torn black band across. */
const match = () => {
  const inside = (f) => [-1, 0, 1].flatMap((r) => [-1, 0, 1].map((c) => [c * 0.17, r * 0.29])).filter((_, i) => i !== 4).flatMap(f);
  const looks = {
    red: ['c8202a', ([x, y], i) => [bar(0.13, 0.07, '8f141d', x, y + (i % 2) * 0.03, UP, { r: [0, 0, 12] })]],
    pink: ['d92e8c', ([x, y]) => [flat(star(0.062, 0.027), 'f58ac0', x, y)]],
    blue: ['2f55b8', ([, y], i) => (i % 3 === 0 ? [stroke([[-0.24, y], [-0.12, y + 0.05], [0, y], [0.12, y - 0.05], [0.24, y]], 0.012, '5b84e0')] : [])],
    green: ['189046', (_, i) => (i < 5 ? [bar(0.36, 0.028, '3fc06e', [-0.06, 0.06, 0, -0.06, 0.06][i], [-0.36, -0.27, 0.36, 0.27, 0.19][i], UP, { r: [0, 0, 16] })] : [])],
    yellow: ['f3b01c', (_, i) => (i < 6 ? [stroke([[Math.cos(i * 1.05) * 0.09, Math.sin(i * 1.05) * 0.09], [Math.cos(i * 1.05 + 0.3) * 0.17, Math.sin(i * 1.05 + 0.3) * 0.17], [Math.cos(i * 1.05 + 0.75) * 0.235, Math.sin(i * 1.05 + 0.75) * 0.235]], 0.014, 'fcd873')] : [])],
  };
  const one = (k, n) => card(W, H, '26272c', looks[k][0], [...inside(looks[k][1]), cut([[-0.29, -0.12], [0.29, 0.02], [0.29, 0.13], [0.12, 0.11], [-0.05, 0.05], [-0.29, 0.02]], 0.012, '26272c', [0, -0.005, 0.02], { e: 0.002 }),
    // As many white dots on the band as the card counts.
    ...Array.from({ length: n }, (_, i) => dot(0.032, 'ffffff', (i - (n - 1) / 2) * 0.1, (i - (n - 1) / 2) * 0.024, 0.027))], 0.045);
  const fan = ['green', 'yellow', 'red', 'blue', 'pink'];
  return { parts: [
    ...carton(1.0, 1.42, 0.3, 'f6a91e', '26305e', [0, 0, -0.5], 0, [cut(oval(0.45, 0.3, 28), 0.024, 'd92e8c', [0, 0.52, 0], { e: 0.006 }), cut(oval(0.42, 0.27, 28), 0.03, '26272c', [0, 0.52, 0.004], { e: 0.006 }), ...[-0.24, 0, 0.24].map((x, i) => box([0.13, 0.19, 0.03, 0.02], ['5b84e0', 'ffffff', 'd92e8c'][i], [x, 0.52, 0.02], { r: [0, 0, -8 + i * 8] })),
      ...[-2, -1, 0, 1, 2].map((i) => box([0.16, 0.24, 0.014, 0.02], looks[fan[i + 2]][0], [i * 0.15, 1.08 - Math.abs(i) * 0.035, 0.014 + i * 0.006], { r: [0, 0, -i * 13] }))]),
    // A fanned hand laid out in front.
    ...fan.flatMap((k, i) => { const a = (i - 2) * 19; return lie(one(k, [1, 2, 3, 3, 4][i]), Math.sin(a * RAD) * 1.15, 1.5 - Math.cos(a * RAD) * 1.15, -a, i * 0.02); }),
  ], view: [-0.3, 0.55] };
};

/* Deep Dreams: cards in bands of pattern, a little bed riding each path. */
const dreams = () => {
  const bands = { g: '4fae86', w: 'dfdfe2', y: 'cfa040', p: 'd8659f', b: '4a8fc2' };
  const bed = (x, y, r, s) => pose([box([0.17, 0.05, 0.03, 0.01], 'd9793f', [0, 0, 0.022]), box([0.02, 0.1, 0.034, 0.006], '7a4526', [-0.09, 0.015, 0.022]), box([0.02, 0.07, 0.034, 0.006], '7a4526', [0.09, 0, 0.022]), box([0.045, 0.034, 0.034, 0.012], 'ffffff', [-0.058, 0.038, 0.022]), ...s], [x, y, 0], [0, 0, r]);
  const sun = [cut(star(0.07, 0.045, 9), 0.012, 'f7c93a', [0, 0.085, 0.018], { e: 0.002 })], moon = [cut([[0.02, 0.05], [-0.03, 0.03], [-0.045, -0.01], [-0.02, -0.045], [0.03, -0.05], [-0.005, -0.02], [-0.008, 0.02]], 0.012, 'fff3b8', [0.02, 0.09, 0.018], { o: 1, e: 0.002 })];
  const one = (s, path, beds) => card(W, H, 'f4f2f0', bands[s[1]], [
    ...[0, 2, 3].map((i) => box([W - 0.06, 0.205, 0.008, 0.002], bands[s[i]], [0, 0.3075 - i * 0.205, 0.0105])),
    ...[0, 1, 2, 3].map((i) => stroke([[-0.26, 0.29 - i * 0.205], [-0.13, 0.33 - i * 0.205], [0, 0.28 - i * 0.205], [0.13, 0.33 - i * 0.205], [0.26, 0.29 - i * 0.205]], 0.0045, s[i] === 'w' ? 'b9b9c0' : 'f4f2f0')),
    ...path.map((p) => tube(p.map(([x, y]) => [x, y, 0.02]), [0.02, 0.02], 'ffffff', { w: 0.3 })), ...path.map((p) => cut([[-0.03, 0.045], [0.045, 0], [-0.03, -0.045]], 0.012, '26272c', [p.at(-1)[0], p.at(-1)[1], 0.02], { e: 0.002 })), ...beds.flat()], 0.022);
  const up = [[-0.24, -0.1], [-0.08, -0.08], [0.06, 0.1], [0.24, 0.13]], down = [[-0.24, 0.12], [-0.06, 0.08], [0.08, -0.12], [0.24, -0.14]];
  return { parts: [
    ...carton(1.0, 1.42, 0.3, 'e6cfae', '26305e', [-0.1, 0, -0.5], 0, [box([1.0, 0.42, 0.02, 0.006], 'b07a48', [0, 0.21, 0]), box([0.6, 0.2, 0.05, 0.03], 'd9793f', [0, 1.0, 0.01]), box([0.05, 0.36, 0.06, 0.02], '7a4526', [-0.32, 1.02, 0.01]), box([0.05, 0.26, 0.06, 0.02], '7a4526', [0.32, 0.97, 0.01]), box([0.17, 0.11, 0.06, 0.04], 'ffffff', [-0.19, 1.14, 0.01])]),
    ...pile(W, H, 0.24, 'f4f2f0', '8a7fc0', [-0.94, 0, -0.1], 16),
    ...lean(one('gbww', [up], [bed(0.02, 0.09, 24, moon)]), W, H, -0.2, 0.02, 16, 4), ...lean(one('wywp', [down], [bed(-0.02, 0.05, -30, sun)]), W, H, 0.44, -0.02, 16, -6),
    ...lie(one('wbyw', [up, down], [bed(0.04, 0.09, 24, sun)]), -0.42, 0.74, 10), ...lie(one('gwwp', [down], [bed(-0.06, 0.06, -28, moon)]), 0.36, 0.74, -8),
  ], view: [-0.35, 0.45] };
};

/* Koinobori: posts built of sky cards with carp streamers flying from them. */
const carp = (c, d, x, y, k = 1) => {
  const b = [[-0.24, 0.045], [-0.12, 0.07], [0.04, 0.06], [0.16, 0.03], [0.27, 0.075], [0.22, 0], [0.27, -0.075], [0.16, -0.03], [0.04, -0.055], [-0.12, -0.065], [-0.24, -0.045]].map((p) => p.map((v) => +(v * k).toFixed(4)));
  return [cut(b, 0.03, c, [x, y, 0.022], { e: 0.011 }), dot(0.03 * k, 'ffffff', x - 0.16 * k, y + 0.012, 0.038), dot(0.015 * k, '17181c', x - 0.165 * k, y + 0.012, 0.043), ...[-0.06, 0.02, 0.1].map((q) => box([0.012, 0.07 * k, 0.008, 0.003], d, [x + q * k, y, 0.036], { r: [0, 0, 14] }))];
};
const koinobori = () => {
  const C = { purple: ['8f2f78', 'd98fc4'], green: ['2f9a5c', 'a6e0ae'], orange: ['f0862c', 'ffd08a'], black: ['34363d', 'a5a8b0'], lime: ['a8cc48', 'eef5b4'], pink: ['ee8f9c', 'ffd9d6'] };
  const w = 0.88, h = 0.62;
  const sky = (list) => card(w, h, 'f2f6f8', '5fb4e4', [
    flat([[-0.3, -0.05], [-0.2, 0.03], [-0.05, 0.05], [0.08, 0.0], [0.2, 0.02], [0.3, -0.05]], 'e4f3fb', 0.06, -0.2), flat([[-0.16, -0.03], [-0.04, 0.03], [0.1, 0.02], [0.18, -0.03]], 'e4f3fb', 0.14, 0.24),
    box([0.022, h - 0.044, 0.012, 0.003], 'b06a3a', [-0.38, 0, 0.012]), ...list.flatMap((k, i) => carp(...C[k], 0.03, (i - (list.length - 1) / 2) * -0.185, 1))], 0.022);
  const flag = (k) => card(w, h, 'f2f6f8', 'e8b98c', [flat(rect(0.72, 0.36, 0.03), 'efe7d6', 0.0, 0.04), flat([[-0.12, 0.2], [0.12, 0.2], [0.12, -0.14], [-0.06, -0.14]], 'e2573c', 0.24, 0.04, { at: [0.24, 0.04, 0.0185] }), box([0.022, h - 0.044, 0.012, 0.003], 'b06a3a', [-0.38, 0, 0.012]), bar(0.8, 0.06, '8aa84c', 0, -0.25), ...carp(...C[k], -0.06, 0.05, 1.05)], 0.022);
  const post = (x, z, list, base, t) => {
    const cards = [flag(base), ...list.map(sky)], n = cards.length;
    const all = cards.flatMap((c, i) => c.map((p) => ({ ...p, at: [p.at[0], p.at[1] + h / 2 + i * (h + 0.004), p.at[2]] })));
    return pose(all, [x, 0.006, z], [-t, 0, 0]).concat(pose([box([0.5, n * h * 0.98, 0.03, 0.01], '9a6a42', [0, (n * h) / 2, -0.022], { f: 'matte' }), ], [x, 0.004, z], [-t, 0, 0]), tube([[x, 0.02, z - n * h * 0.45], [x, n * h * 0.66, z - n * h * 0.66 * Math.tan(t * RAD) - 0.03]], [0.02, 0.02], '7a5232', { f: 'matte' }));
  };
  return { parts: [
    ...post(-0.48, 0, [['green', 'orange'], ['purple', 'black', 'orange'], ['lime', 'green']], 'orange', 10),
    ...post(0.48, 0, [['pink', 'purple'], ['black', 'lime']], 'purple', 10),
    ...[[-0.86, 0.72, 12], [-0.72, 0.78, 40], [0.9, 0.7, 25], [-0.79, 0.62, 60]].map(([x, z, r]) => box([0.1, 0.1, 0.1, 0.01], '5aa5dc', [x, 0.05, z], { r: [0, r, 0] })),
    ...lie(sky(['orange']), 0.08, 0.56, -8),
  ], view: [-0.42, 0.24] };
};

/* Tinco: parchment cards with ink animals, the medallion in five shards, tower cards with a clip. */
const sector = (r, R, a, b, n = 8) => { const arc = (q, s, e) => Array.from({ length: n + 1 }, (_, i) => { const t = (s + ((e - s) * i) / n) * RAD; return [+(q * Math.cos(t)).toFixed(4), +(q * Math.sin(t)).toFixed(4)]; }); return [...arc(R, a, b), ...arc(r, b, a)]; };
const tinco = () => {
  const paper = 'e6d6b0', red = 'b8442e', ink = '2b2723';
  const frame = [bar(0.5, 0.012, red, 0, 0.375), bar(0.5, 0.012, red, 0, -0.375), bar(0.012, 0.75, red, 0.25, 0), bar(0.012, 0.75, red, -0.25, 0), ...[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([a, b]) => bar(0.075, 0.075, red, a * 0.215, b * 0.34))];
  const beast = {
    snake: [stroke([[0.16, 0.24], [0.02, 0.27], [-0.14, 0.16], [-0.1, 0.0], [0.08, 0.0], [0.15, -0.12], [0.04, -0.24], [-0.14, -0.2]], 0.036, '4c7486'), stroke([[0.15, 0.245], [0.02, 0.272], [-0.13, 0.165], [-0.095, 0.005], [0.075, 0.005], [0.145, -0.12]], 0.012, '9ec0c0', { at: [0, 0, 0.011] }), dot(0.05, '4c7486', 0.17, 0.235, 0.02), dot(0.014, 'e8b84a', 0.18, 0.245, 0.028)],
    tiger: [blob([0.12, 0.17, 0.02, 2.4], 'd99a45', [0, -0.12, 0.014]), stroke([[0.1, -0.22], [0.19, -0.14], [0.17, 0.02], [0.21, 0.08]], 0.02, 'd99a45'), ...[-0.075, 0.075].map((x) => blob([0.045, 0.045, 0.016], 'd99a45', [x, 0.25, 0.016])), blob([0.125, 0.115, 0.024], 'd99a45', [0, 0.16, 0.022]), blob([0.055, 0.04, 0.018], 'f3e6c8', [0, 0.115, 0.036]), ...[-0.045, 0.045].map((x) => dot(0.014, ink, x, 0.18, 0.045)), dot(0.014, ink, 0, 0.135, 0.054),
      ...[-0.05, 0, 0.05].map((x) => bar(0.014, 0.05, ink, x, 0.245, 0.04)), ...[-1, 1].flatMap((k) => [0.16, 0.12].map((y) => bar(0.05, 0.012, ink, k * 0.095, y, 0.038, { r: [0, 0, k * 14] }))), ...[-0.03, -0.1, -0.17, -0.24].flatMap((y) => [-1, 1].map((k) => bar(0.075, 0.018, ink, k * 0.062, y, 0.033, { r: [0, 0, k * 18] })))],
    crane: [cut([[0, -0.24], [0.06, -0.06], [0.21, 0.1], [0.19, 0.27], [0.06, 0.1], [0, 0.02], [-0.06, 0.1], [-0.19, 0.27], [-0.21, 0.1], [-0.06, -0.06]], 0.014, 'f6f1e4', [0, 0, 0.018], { e: 0.004 }), ...[0.09, 0.14, 0.19].flatMap((x) => [stroke([[x, 0.08 + x * 0.3], [x, 0.14 + x * 0.55]], 0.009, ink, { at: [0, 0, 0.01], m: 1 })]), stroke([[0, -0.02], [0.03, 0.14], [-0.02, 0.24]], 0.016, ink), dot(0.024, red, -0.02, 0.25, 0.02)],
    mantis: [stroke([[0, -0.28], [0.02, -0.08], [-0.02, 0.12]], 0.034, '6f8f3c'), cut([[-0.07, 0.1], [0.05, 0.1], [-0.01, 0.2]], 0.016, '6f8f3c', [0, 0, 0.018], { e: 0.004, r: [0, 0, 180], at: [-0.02, 0.32, 0.018] }), stroke([[0, 0.06], [0.14, 0.16], [0.09, 0.0], [0.17, -0.06]], 0.018, '55702c'), stroke([[-0.02, 0.06], [-0.16, 0.14], [-0.12, -0.02], [-0.19, -0.08]], 0.018, '55702c')],
  };
  const one = (k) => card(W, H, 'cdb98c', paper, [...frame, ...beast[k]], 0.02);
  const tower = (clip, y) => [...card(W * 0.5, H, 'cdb98c', paper, [...[-3, -2, -1, 0, 1, 2, 3].map((i) => bar(0.1, 0.014, red, 0, i * 0.11)), bar(0.012, 0.72, red, 0.1, 0)], 0.02), box([0.13, 0.075, 0.05, 0.014], clip, [-0.14, y, 0], { f: 'gloss' })];
  const shard = (i) => {
    const a = 90 + i * 72 - 33, mid = (90 + i * 72) * RAD, c = ['b4583a', 'a3664a', 'bb6b45', '9c5236', 'ad6040'][i];
    return pose([cut(sector(0.13, 0.46, a, a + 66), 0.05, c, [0, 0, 0], { e: 0.014, f: 'satin' }), cut(sector(0.4, 0.43, a + 6, a + 60), 0.012, '6b3524', [0, 0, 0.027], { e: 0.002 }), cut(sector(0.17, 0.2, a + 12, a + 54, 5), 0.012, '6b3524', [0, 0, 0.027], { e: 0.002 }),
      ring([0.06, 0.012], '6b3524', [Math.cos(mid) * 0.3, Math.sin(mid) * 0.3, 0.025]), dot(0.024, 'd98b5c', Math.cos(mid) * 0.3, Math.sin(mid) * 0.3, 0.027)], [Math.cos(mid) * 0.04, Math.sin(mid) * 0.04, 0]);
  };
  return { parts: [
    ...carton(1.0, 1.42, 0.3, 'd8c49a', '26305e', [0, 0, -0.55], 0, [cyl([0.37, 0.37, 0.02, 0.004], 'b8442e', [0, 0.94, 0], { r: FACE }), ring([0.3, 0.014], 'd8c49a', [0, 0.94, 0.012]), ring([0.2, 0.014], 'd8c49a', [0, 0.94, 0.012]), ...[0, 90].map((r) => box([0.03, 0.6, 0.016, 0.004], 'd8c49a', [0, 0.94, 0.008], { r: [0, 0, r] }))]),
    ...lean(one('tiger'), W, H, -0.56, -0.05, 16, 5), ...lean(one('snake'), W, H, 0.1, -0.05, 16, -3), ...lie(one('crane'), -0.86, 0.72, 12), ...lie(tower('3a86c8', 0.11), 0.62, 0.6, -4), ...lie(tower('d8433a', -0.22), 0.98, 0.52, -10),
    // The medallion, propped on a card, its shards a hair apart.
    ...pose([0, 1, 2, 3, 4].flatMap(shard), [-0.02, 0.15, 0.62], [-74, 0, 0]), box([0.4, 0.1, 0.3, 0.02], 'cdb98c', [-0.02, 0.05, 0.5]),
    ...lean(one('mantis'), W, H, 0.74, -0.2, 20, -10), box([0.5, 0.7, 0.16, 0.012], 'efe6cf', [0.76, 0.35, -0.5]),
  ], view: [-0.3, 0.5] };
};

/* Everything Ever: loud single-colour cards, one dark picture each, out of a yellow box. */
const everything = () => {
  const ink = '1f2350';
  const icon = {
    note: [dot(0.055, ink, -0.09, -0.12), dot(0.055, ink, 0.11, -0.08), bar(0.022, 0.26, ink, -0.045, 0.0), bar(0.022, 0.26, ink, 0.155, 0.04), bar(0.22, 0.05, ink, 0.055, 0.14, UP, { r: [0, 0, 11] })],
    bird: [flat([[-0.2, 0.02], [-0.1, 0.1], [0.02, 0.06], [0.12, 0.14], [0.2, 0.1], [0.16, -0.02], [0.06, -0.12], [-0.08, -0.1]], ink, 0, 0, { o: 1 }), dot(0.016, 'ffffff', 0.12, 0.08, 0.018), flat([[0, 0.03], [0.07, 0], [0, -0.03]], 'f2a93b', 0.18, 0.09)],
    man: [dot(0.05, ink, 0, 0.17), bar(0.09, 0.18, ink, 0, 0.02), bar(0.36, 0.035, ink, 0, 0.09), bar(0.035, 0.2, ink, -0.035, -0.15, UP, { r: [0, 0, -10] }), bar(0.035, 0.2, ink, 0.035, -0.15, UP, { r: [0, 0, 10] })],
    book: [flat([[-0.19, 0.1], [-0.02, 0.07], [-0.02, -0.12], [-0.19, -0.09]], ink), flat([[0.19, 0.1], [0.02, 0.07], [0.02, -0.12], [0.19, -0.09]], ink), ...[0.05, 0, -0.05].map((y) => bar(0.1, 0.012, 'ffffff', 0.105, y, 0.018))],
    gem: [flat([[-0.17, 0.05], [-0.09, 0.14], [0.09, 0.14], [0.17, 0.05], [0, -0.17]], ink), bar(0.3, 0.012, 'ffffff', 0, 0.05, 0.018), stroke([[-0.06, 0.05], [0, -0.14], [0.06, 0.05]], 0.006, 'ffffff', { at: [0, 0, 0.005] })],
    pine: [flat(oval(0.1, 0.14), ink, 0, -0.06), ...[-26, 0, 26].map((a) => flat([[-0.03, 0], [0.03, 0], [0, 0.17]], '2c8a4a', Math.sin(-a * RAD) * 0.03, 0.06, { r: [0, 0, a] })), ...[-0.04, 0.04].map((x) => bar(0.012, 0.2, 'f5d13a', x, -0.06, 0.018, { r: [0, 0, 24] }))],
  };
  const one = (c, k) => card(W, H, c, c, grow(icon[k], 1.35), 0.02);
  const hand = [['e8402f', 'note'], ['6cbf3f', 'bird'], ['ee5fa0', 'man'], ['f5872a', 'book'], ['2f9fe0', 'gem'], ['f7d420', 'pine']];
  const cat = [[-0.16, -0.18], [-0.2, 0.06], [-0.14, 0.22], [-0.05, 0.12], [0.06, 0.13], [0.14, 0.24], [0.2, 0.05], [0.1, -0.18]], gem = [[-0.12, 0.06], [-0.06, 0.13], [0.08, 0.13], [0.14, 0.06], [0, -0.12]];
  // Loud shapes over the whole front: [colour, outline, x, y, size].
  const face = [['f5872a', oval(0.17, 0.17), 0.21, 0.34, 1.4], ['6cbf3f', oval(0.11, 0.11), -0.32, 0.24, 1.3], ['ffffff', cat, -0.08, 0.5, 1.45], ['e8402f', oval(0.12, 0.1), 0.27, 0.72, 1.5], ['2f9fe0', gem, -0.26, 0.9, 1.5], ['ee5fa0', star(0.12, 0.07, 6), 0.06, 0.98, 1.6], ['7a4fc0', oval(0.1, 0.1), 0.33, 1.14, 1.2], ['6cbf3f', [[-0.12, -0.09], [0.12, -0.09], [0, 0.12]], -0.13, 1.19, 1.1]].map(([c, p, x, y, k]) => [c, p.map((q) => q.map((v) => v * k)), x, y]);
  return { parts: [
    ...carton(1.0, 1.36, 0.52, 'f7e520', '2f4bb0', [0, 0, -0.62], 0, [
      ...face.flatMap(([c, p, x, y], i) => [cut(p.map(([a, b]) => [a * 1.14, b * 1.14]), 0.02, ink, [x, y, 0.002 + i * 0.006], { e: 0.003 }), cut(p, 0.024, c, [x, y, 0.004 + i * 0.006], { e: 0.003 })]),
      ...[-0.17, 0.0].map((x) => dot(0.034, ink, x, 0.53, 0.031)), flat([[-0.035, 0.02], [0.035, 0.02], [0, -0.025]], 'ee5fa0', -0.085, 0.45, { at: [-0.085, 0.45, 0.031] }),
    ]),
    ...hand.flatMap(([c, k], i) => { const a = (i - 2.5) * 16; return lie(one(c, k), Math.sin(a * RAD) * 1.35, 1.62 - Math.cos(a * RAD) * 1.35, -a, i * 0.02); }),
    ...pile(W, H, 0.2, 'f4f1ea', 'f7e520', [0.86, 0, -0.42], 12), ...lean(one('e8402f', 'note'), W, H, -0.82, -0.3, 18, 6), box([W * 0.92, H * 0.92, 0.2, 0.012], 'f4f1ea', [-0.82, H * 0.46, -0.56]),
  ], view: [-0.3, 0.52] };
};

/* Deadlines: black cards with three headstones each, in growing columns below three piles. */
const deadlines = () => {
  const blue = '9ed0d8', green = '8fd32c', white = 'e6e8ea';
  const stone = (kind, c, k = 1) => ({
    arch: cut(rounded([[-0.09 * k, -0.13 * k], [0.09 * k, -0.13 * k], [0.09 * k, 0.12 * k, 0.09 * k], [-0.09 * k, 0.12 * k, 0.09 * k]]), 0.03 * k, c, [0, 0, 0.02], { e: 0.006 * k }),
    glass: cut([[-0.09, 0.12], [0.09, 0.12], [0.09, 0.08], [0.045, 0.0], [0.09, -0.09], [0.09, -0.13], [-0.09, -0.13], [-0.09, -0.09], [-0.045, 0.0], [-0.09, 0.08]].map((p) => p.map((v) => v * k)), 0.03 * k, c, [0, 0, 0.02], { e: 0.006 * k }),
    tomb: cut(rounded([[-0.1 * k, -0.13 * k], [0.1 * k, -0.13 * k], [0.1 * k, -0.09 * k], [0.075 * k, -0.08 * k], [0.075 * k, 0.07 * k], [0.1 * k, 0.08 * k], [0.1 * k, 0.11 * k], [0, 0.15 * k, 0.08 * k], [-0.1 * k, 0.11 * k], [-0.1 * k, 0.08 * k], [-0.075 * k, 0.07 * k], [-0.075 * k, -0.08 * k], [-0.1 * k, -0.09 * k]]), 0.03 * k, c, [0, 0, 0.02], { e: 0.005 * k }),
  })[kind];
  const at = (p, x, y) => ({ ...p, at: [x, y, p.at[2]] });
  const w = 0.88, h = 0.58, three = card(w, h, '3a3c42', '202227', [at(stone('arch', blue, 1.3), -0.27, 0), at(stone('glass', green, 1.3), 0, 0), at(stone('tomb', white, 1.3), 0.27, 0)], 0.016);
  const head = (c, k) => card(w, 0.4, '3a3c42', c, [at(stone(k, '2a2c31', 0.9), 0, 0)], 0.016);
  const cols = [[blue, 'arch'], [green, 'glass'], [white, 'tomb']];
  return { parts: [
    ...carton(1.02, 1.42, 0.3, '26282d', 'f07a22', [0, 0, -0.96], 0, [at(stone('arch', blue, 1.5), -0.28, 0.98), at(stone('glass', green, 1.5), 0, 0.99), at(stone('tomb', white, 1.5), 0.28, 1.03),
      ...Array.from({ length: 9 }, (_, i) => [box([0.06, 0.02, 0.014, 0.003], i % 2 ? green : 'f2f3f4', [-0.4 + i * 0.1, 1.36, 0.003]), box([0.06, 0.02, 0.014, 0.003], i % 2 ? green : 'f2f3f4', [-0.4 + i * 0.1, 0.06, 0.003])]).flat(), at(stone('glass', green, 0.9), -0.28, 0.58), at(stone('tomb', white, 0.9), 0, 0.58), at(stone('arch', blue, 0.9), 0.28, 0.58)]),
    ...cols.flatMap(([c, k], i) => { const x = (i - 1) * 0.94; return [
      ...pile(w, 0.5, 0.16 + i * 0.03, 'dcdee2', ['3a3c42', 'c9ccd2', 'e6e8ea'][i], [x, 0, -0.5]),
      ...lie(head(c, k), x, -0.02), ...Array.from({ length: [2, 2, 1][i] }, (_, n) => lie(three, x, 0.49 + n * 0.5, 0, 0.018 + (n % 2) * 0.018)).flat(),
    ]; }),
  ], view: [-0.35, 0.6] };
};

/* Icing on the Cake: a mint tray of sixteen places, cake squares, icing on some, toppings. */
const icing = () => {
  const tray = 'a9dcc8', s = 0.4;
  const cakes = { choc: ['5a2f20', '7a452f'], van: ['e8bd7c', 'f6dfae'], car: ['c9682a', 'e89048'], berry: ['ee87b4', 'f9bcd6'] };
  const spot = (c, r) => [(c - 1.5) * s * 1.04, (r - 1.5) * s * 1.04];
  const cake = (c, r, k, iced) => {
    const [x, z] = spot(c, r), [dark, light] = cakes[k];
    return [box([s * 0.94, 0.09, s * 0.94, 0.04], dark, [x, 0.095, z], { f: 'matte' }), ...(iced ? [blob([s * 0.46, 0.035, s * 0.46, 4.5], light, [x, 0.145, z], { f: 'gloss' })] : [[-0.1, -0.08], [0.08, 0.05], [-0.05, 0.11], [0.11, -0.1]].map(([a, b]) => blob([0.018, 0.01, 0.018], light, [x + a, 0.14, z + b], { f: 'matte' })))];
  };
  // Orange icing running down from the lid's edge.
  const drip = [[-0.735, 1.49], ...[1.36, 1.22, 1.33, 1.16, 1.3, 1.24, 1.37, 1.27].flatMap((y, i) => Array.from({ length: 7 }, (_, m) => { const a = Math.PI * (1 + m / 6), r = 0.0919; return [+(-0.735 + r * (2 * i + 1) + r * 0.86 * Math.cos(a)).toFixed(4), +(y + r * 0.86 * Math.sin(a)).toFixed(4)]; }).flatMap((p, m) => (m === 0 ? [[p[0], 1.41], p] : m === 6 ? [p, [p[0], 1.41]] : [p]))), [0.735, 1.49]];
  const top = 0.176, C = (c, r, f) => { const [x, z] = spot(c, r); return f(x, z); };
  return { parts: [
    box([1.76, 0.05, 1.76, 0.02], tray, [0, 0.025, 0], { f: 'satin' }), ...[-1, 0, 1].flatMap((i) => [box([0.02, 0.02, 1.68, 0.006], '86c4ad', [i * s * 1.04, 0.046, 0]), box([1.68, 0.02, 0.02, 0.006], '86c4ad', [0, 0.046, i * s * 1.04])]),
    ...cake(0, 0, 'choc'), ...cake(1, 0, 'van'), ...cake(2, 0, 'car'), ...cake(0, 1, 'choc', 1), ...cake(1, 1, 'car', 1), ...cake(2, 1, 'berry', 1), ...cake(3, 1, 'berry'), ...cake(1, 2, 'van', 1), ...cake(2, 2, 'berry', 1), ...cake(3, 2, 'car'), ...cake(3, 3, 'choc', 1), ...cake(2, 3, 'berry', 1),
    // Toppings: chocolate sticks, flowers, whipped swirls, truffles.
    ...C(1, 1, (x, z) => [-0.06, 0.02, 0.09].map((d) => box([0.24, 0.026, 0.035, 0.01], '5a2f20', [x, top + 0.006, z + d], { r: [0, 24, 0] }))),
    ...C(2, 1, (x, z) => [[-0.07, -0.05, 'f7d75a'], [0.08, 0.07, '9fdcf0']].flatMap(([a, b, c]) => [cut(star(0.07, 0.045, 5), 0.025, c, [x + a, top + 0.006, z + b], { r: DOWN, e: 0.008 }), blob([0.022, 0.016, 0.022], 'ffffff', [x + a, top + 0.022, z + b])])),
    ...C(1, 2, (x, z) => [[-0.08, 0.03, 'c08be0'], [0.08, -0.04, 'f28ab8']].map(([a, b, c]) => turn([[0, 0], [0.075, 0, 0.02], [0.078, 0.03, 0.015], [0.05, 0.05, 0.01], [0.052, 0.07, 0.01], [0.02, 0.1, 0.008], [0, 0.125]], c, [x + a, top - 0.01, z + b]))),
    ...C(3, 3, (x, z) => [[-0.08, -0.07], [0.08, -0.03], [-0.02, 0.09]].map(([a, b]) => blob([0.062, 0.055, 0.062], '6b3a27', [x + a, top + 0.035, z + b], { f: 'gloss' }))),
    // The candle and the strawberry, on their feet.
    ...pose([cyl([0.055, 0.055, 0.4, 0.01], 'bfe8dc', [0, 0.2, 0], { f: 'gloss' }), ...[0.08, 0.18, 0.28].map((y) => ring([0.054, 0.012], '4fb39a', [0, y, 0], { r: [72, 0, 0] })), tube([[0, 0.4, 0], [0, 0.44, 0]], [0.008, 0.008], '3a2a22'), blob([0.034, 0.065, 0.034, 2, 0.4, 0.4], 'f9c23a', [0, 0.5, 0], { f: 'glow' })], ...C(0, 3, (x, z) => [[x - 0.02, 0.05, z]])),
    ...pose([blob([0.1, 0.12, 0.1, 2.2, 1.25, 1.25], 'e2384c', [0, 0.12, 0], { f: 'gloss' }), cut(star(0.1, 0.045, 5), 0.02, '4fa84a', [0, 0.235, 0], { r: DOWN, e: 0.006 }), ...[0, 72, 144, 216, 288].map((a) => blob([0.008, 0.014, 0.006], 'f9e08a', [Math.sin(a * RAD) * 0.108, 0.13, Math.cos(a * RAD) * 0.108], { r: [0, a, 0] }))], ...C(3, 0, (x, z) => [[x, 0.05, z]])),
    // A challenge card on the box, plain cream with an orange crown.
    ...carton(1.5, 1.5, 0.36, 'faf3df', 'f07a22', [0, 0, -1.2], 0, [cut(drip, 0.05, 'f58a3a', [0, 0, 0.012], { e: 0.016, f: 'gloss' }), ...[['ee87b4', -0.5, 0.3], ['a9dcc8', 0.5, 0.88], ['f9c23a', -0.55, 0.84], ['c08be0', 0.55, 0.4], ['4fb39a', 0.3, 1.04], ['e2384c', -0.3, 1.02]].map(([c, x, y], i) => box([0.09, 0.03, 0.014, 0.006], c, [x, y, 0.004], { r: [0, 0, i * 40] })), box([0.42, 0.36, 0.05, 0.03], 'ee87b4', [-0.2, 0.42, 0.012]), box([0.4, 0.36, 0.05, 0.03], 'e07a34', [0.21, 0.42, 0.012]), box([0.36, 0.3, 0.05, 0.03], '5a2f20', [0.02, 0.74, 0.012]), box([0.98, 0.05, 0.05, 0.015], 'a9dcc8', [0, 0.22, 0.012])]),
  ], view: [-0.5, 0.55] };
};

/* Slanguage: a ring of ten score squares, pawns, a coloured die, speech-bubble sheets and markers. */
const slanguage = () => {
  const teal = '16a9b4', sq = ['f2443c', '2f8fd8', 'f7c325', '7a3fa8', '2fae5a', 'e83e92', 'f58a2a', '26346e', '16c0c8', 'c22f5a'];
  const spots = [...[0, 1, 2, 3].map((i) => [i, 0]), [3, 1], ...[3, 2, 1, 0].map((i) => [i, 2]), [0, 1]];
  const pawn = (c, x, z) => pose([turn([[0, 0], [0.055, 0, 0.012], [0.055, 0.02, 0.01], [0.022, 0.08, 0.02], [0.018, 0.13], [0, 0.13]], c, [0, 0, 0], { f: 'gloss' }), blob([0.034, 0.034, 0.034], c, [0, 0.145, 0], { f: 'gloss' })], [x, 0.04, z]);
  const bubble = [[-0.5, 0.05], [-0.42, 0.24], [-0.1, 0.3], [0.25, 0.27], [0.46, 0.12], [0.4, -0.12], [0.18, -0.2], [0.2, -0.42], [0.02, -0.21], [-0.3, -0.2]];
  const marker = (x, z, r, y = 0.045) => pose([cyl([0.036, 0.036, 0.34, 0.012], 'f4f5f7', [0, 0, 0], { r: [0, 0, 90], f: 'gloss' }), cyl([0.042, 0.042, 0.2, 0.012], '2a2c31', [0.22, 0, 0], { r: [0, 0, 90], f: 'gloss' }), cyl([0.037, 0.037, 0.03, 0.01], '2a2c31', [-0.18, 0, 0], { r: [0, 0, 90] }), box([0.16, 0.016, 0.02, 0.005], '3f4249', [0.21, 0.045, 0])], [x, y, z], [0, r, 0]);
  return { parts: [
    ...carton(1.05, 1.42, 0.32, teal, 'f07a22', [-0.3, 0, -0.95], 0, [cut(bubble.map(([x, y]) => [x * 0.92, y * 0.92]), 0.02, '26282d', [0.02, 0.7, 0.002], { e: 0.004 }), cut(bubble.map(([x, y]) => [x * 0.85, y * 0.84]), 0.03, 'ffffff', [0.02, 0.705, 0.004], { e: 0.004 }), ...[['f2443c', -0.24, 0.72, 0.13], ['f7c325', 0.02, 0.76, 0.15], ['2f8fd8', 0.27, 0.72, 0.12]].map(([c, x, y, k], i) => cut(star(k, k * 0.58, 6 + i), 0.02, c, [x, y, 0.016], { e: 0.004 })), ...[['f58a2a', -0.36, 1.27], ['f7e04a', 0.02, 1.3], ['2fae5a', 0.38, 1.28], ['f7e04a', -0.3, 1.1], ['e83e92', 0.3, 1.12], ['f2443c', 0.05, 1.08], ['e83e92', 0.32, 0.22], ['f7e04a', -0.05, 0.14]].map(([c, x, y], i) => cut(star(0.06, 0.03, 4 + (i % 3)), 0.014, c, [x, y, 0.004], { e: 0.002 }))]),
    // The score board.
    box([1.26, 0.03, 0.96, 0.02], teal, [0, 0.015, 0.05]), ...spots.map(([c, r], i) => box([0.28, 0.012, 0.28, 0.02], sq[i], [(c - 1.5) * 0.3, 0.032, 0.05 + (r - 1) * 0.3])),
    cut(star(0.17, 0.11, 9), 0.014, 'f7c325', [0, 0.033, 0.05], { r: DOWN, e: 0.003 }), ...spots.slice(4, 9).map(([c, r], i) => cut(star(0.1, 0.05, 5 + i), 0.01, ['f7e04a', 'ffffff', 'f7e04a', '16c0c8', 'ffffff'][i], [(c - 1.5) * 0.3, 0.039, 0.05 + (r - 1) * 0.3], { r: DOWN, e: 0.002 })),
    ...pawn('f7d02a', -0.42, -0.27), ...pawn('f0742a', -0.14, -0.22), ...pawn('6a3fb0', 0.13, -0.3), ...pawn('f2f3f5', 0.42, 0.02), ...pawn('2fae5a', 0.5, 0.1), ...pawn('26282d', 0.42, -0.26),
    // The die: a colour to each side.
    ...pose([box([0.16, 0.16, 0.16, 0.03], 'ffffff', [0, 0.08, 0], { f: 'gloss' }), ...[[0, 0.08, 0.079, 0, 0, 'e83e92'], [0, 0.159, 0, -90, 0, '2f8fd8'], [0.079, 0.08, 0, 0, 90, 'f7c325'], [-0.079, 0.08, 0, 0, 90, '2fae5a'], [0, 0.08, -0.079, 0, 0, 'f0742a']].map(([x, y, z, a, b, c]) => box([0.115, 0.115, 0.01, 0.004], c, [x, y, z], { r: [a, b, 0] }))], [0.84, 0, -0.1], [0, 24, 0]),
    // Wipe-clean sheets with their pens, and the slang cards.
    ...[[-0.98, 0.3, 24], [0.62, 0.94, -14]].flatMap(([x, z, r], i) => [cut(bubble, 0.014, 'f7f8fa', [x, 0.007, z], { r: [-90, 0, r], e: 0.003, f: 'gloss' }), ...pose([tube([[-0.3, 0.02, 0.016], [-0.2, 0.12, 0.016], [-0.14, -0.04, 0.016], [-0.04, 0.12, 0.016], [0.04, -0.02, 0.016], [0.16, 0.1, 0.016]], [0.008, 0.008], i ? 'e83e92' : '2f8fd8')], [x, 0, z], [-90, 0, r])]),
    ...marker(-0.94, 0.14, 34, 0.056), ...marker(0.7, 0.82, 8, 0.056),
    ...[0, 1, 2].flatMap((i) => lie(card(0.5, 0.36, 'ffffff', teal, i === 2 ? [flat(bubble.map(([x, y]) => [x * 0.36, y * 0.36]), 'ffffff', 0, 0.01), ...['f2443c', 'f7c325', '2f8fd8'].map((c, k) => dot(0.028, c, -0.08 + k * 0.08, 0.025, 0.018))] : [], 0.016), -0.34 + i * 0.03, 0.86 + i * 0.02, -16 + i * 12, i * 0.018)),
  ], view: [-0.4, 0.55] };
};

/* S'mores Galore: crackers, chocolate and marshmallow in the order they are stacked. */
const smores = () => {
  const white = 'fbf8f0';
  const graham = [box([0.27, 0.42, 0.045, 0.02], 'd9a860', [0, -0.03, 0.026], { f: 'matte' }), bar(0.01, 0.4, 'b98440', 0, -0.03, 0.048), bar(0.25, 0.01, 'b98440', 0, -0.03, 0.048), ...[-0.07, 0.07].flatMap((x) => [-0.18, -0.09, 0.03, 0.12].map((y) => dot(0.012, 'a87434', x, y, 0.047)))];
  const marsh = [blob([0.13, 0.13, 0.05, 3.4], 'fffdf6', [0, -0.04, 0.03], { f: 'soft' }), blob([0.12, 0.03, 0.03, 2.6], 'e8b878', [0, 0.066, 0.045], { f: 'soft' })];
  const choc = [box([0.27, 0.38, 0.045, 0.02], '5b3420', [0, -0.03, 0.026], { f: 'gloss' }), ...[-1, 1].flatMap((a) => [-1, 0, 1].map((b) => box([0.1, 0.095, 0.03, 0.014], '744630', [a * 0.062, -0.03 + b * 0.118, 0.046], { f: 'gloss' })))];
  const small = (c) => [dot(0.034, c, -0.2, 0.33)];
  const one = (bg, k, c) => card(W, H, white, bg, [...k, ...small(c)], 0.032);
  const recipe = [...card(H, W, white, '8ccdf0', [bar(0.72, 0.36, '6b4526', 0, 0.02), bar(0.66, 0.3, 'a9dcf6', 0, 0.02, 0.018), ...[-0.24, -0.08, 0.08, 0.24].map((x, i) => box([0.1, 0.13, 0.03, 0.014], ['d9a860', 'fffdf6', '5b3420', 'd9a860'][i], [x, 0.02, 0.03])), ...[-0.24, -0.08, 0.08, 0.24].map((x) => flat([[-0.05, -0.05], [0.05, -0.05], [0, 0.07]], '2f7a55', x, -0.21)), dot(0.07, 'f9d23a', 0.33, 0.21, 0.02)], 0.032)];
    return { parts: [
    ...carton(1.0, 1.4, 0.36, '2f7a55', '6b4526', [-0.12, 0, -0.62], 0, [box([1.0, 0.44, 0.02, 0.006], '5fb4e0', [0, 1.18, 0]), ...[-0.35, -0.12, 0.12, 0.35].map((x, i) => cut([[-0.14, 0], [0.14, 0], [0, 0.36 + (i % 2) * 0.08]], 0.02, '1f5c40', [x, 0.88, 0.004 + i * 0.003], { e: 0.003 }))]),
    // The deck, and the campfire card with its arrow.
    ...pile(W, H, 0.26, 'fbf8f0', '6b4526', [0.86, 0, -0.44], -10),
    ...lie(card(W * 0.8, W * 0.8, 'fbf8f0', '26305e', [...[28, -28].map((r) => box([0.3, 0.05, 0.03, 0.014], '6b4526', [0, -0.12, 0.022], { r: [0, 0, r] })), cut([[-0.1, 0], [-0.07, 0.1], [-0.02, 0.07], [0.0, 0.2], [0.07, 0.09], [0.1, 0.0], [0.05, -0.08], [-0.05, -0.08]], 0.03, 'f2702a', [0, -0.03, 0.026], { o: 1, e: 0.008, f: 'glow' }), cut([[-0.05, 0], [0, 0.1], [0.05, 0.0], [0, -0.05]], 0.03, 'fbd23e', [0, -0.05, 0.034], { o: 1, e: 0.008, f: 'glow' })], 0.024), 0.84, -0.42, -10, 0.274),
    ...lean(recipe, H, W, -0.12, -0.24, 16),
    ...[['e8622a', graham, 'd9a860'], ['f59a26', marsh, 'fffdf6'], ['f7cf1c', choc, '5b3420'], ['e8622a', graham, 'd9a860']].flatMap(([bg, k, c], i) => lie(one(bg, k, c), -0.78 + i * 0.5, 0.52 + (i % 2) * 0.07, 3 - i * 2, i * 0.018)),
  ], view: [-0.35, 0.5] };
};

/* That Old Wallpaper: cards that piece together into a lattice of flowers, suns, leaves and starbursts. */
const wallpaper = () => {
  const paper = 'efe6d2', tan = 'c9b48e', s = 0.62;
  const petal = (n, a, b, r, c) => Array.from({ length: n }, (_, i) => { const t = (i * 360) / n; return flat(oval(a, b, 10), c, Math.cos(t * RAD) * r, Math.sin(t * RAD) * r, { r: [0, 0, t] }); });
  const on = {
    flower: [...petal(8, 0.075, 0.028, 0.085, 'b8262e'), dot(0.026, 'f2c230', 0, 0, 0.02)],
    sun: [flat(star(0.17, 0.09, 12), 'f2b92c'), dot(0.066, 'd9791f', 0, 0, 0.02)],
    leaf: [flat([[-0.17, -0.05], [-0.08, 0.05], [0.02, 0.08], [0.17, 0.05], [0.08, -0.05], [-0.02, -0.08]], '2f8f4e'), ...[-0.07, 0, 0.07].map((x) => bar(0.008, 0.1, 'efe6d2', x, 0, 0.02, { r: [0, 0, -14] })), bar(0.28, 0.008, 'efe6d2', 0, 0, 0.02, { r: [0, 0, 16] })],
    burst: [...[0, 45, 90, 135].map((r) => bar(0.3, 0.012, '27407e', 0, 0, UP, { r: [0, 0, r] })), ...Array.from({ length: 8 }, (_, i) => dot(0.022, '27407e', Math.cos(i * 45 * RAD) * 0.15, Math.sin(i * 45 * RAD) * 0.15)), dot(0.05, '3f6cc0', 0, 0, 0.02)],
  };
  const edge = s / 2 - 0.024;
  const one = (k) => card(s, s, '27407e', paper, [...[45, 135, 225, 315].map((a) => bar(edge * 1.38, 0.02, tan, Math.cos(a * RAD) * edge * 0.7, Math.sin(a * RAD) * edge * 0.7, UP, { r: [0, 0, a + 90] })), ...on[k]], 0.018);
  const grid = [['flower', 'sun', 'leaf'], ['burst', 'leaf', 'flower']];
  return { parts: [
    ...carton(1.12, 1.5, 0.32, paper, '27407e', [0, 0, -0.66], 0, [
      ...[[0, 0.78, 0.5, '27407e'], [0, 0.78, 0.44, 'f2c230'], [0, 0.78, 0.42, '3f6cc0']].map(([x, y, k, c], i) => cut([[-k, 0], [0, -k * 0.72], [k, 0], [0, k * 0.72]], 0.02, c, [x, y, 0.004 + i * 0.005], { e: 0.003 })), ...pose(grow(on.flower, 1.35), [0, 0.78, 0.014]), ...[-0.27, 0.27].flatMap((x) => pose(grow(on.sun, 0.5), [x, 0.78, 0.014])),
      ...[['flower', -0.33, 1.27], ['leaf', 0.33, 1.27], ['burst', -0.33, 0.32], ['sun', 0.33, 0.32]].flatMap(([k, x, y]) => pose(on[k], [x, y, -0.004])),
    ]),
    ...grid.flatMap((r, i) => r.flatMap((k, n) => lie(one(k), (n - 1) * (s + 0.006), 0.02 + i * (s + 0.006)))),
    ...lean(one('sun'), s, s, 0.92, -0.42, 18, 7), box([0.5, 0.52, 0.2, 0.012], 'f4eedd', [0.92, 0.26, -0.62]),
    // Memento tokens.
    ...[[-0.98, -0.42], [-0.86, -0.56], [-1.04, -0.62]].map(([x, z], i) => cyl([0.1, 0.1, 0.03, 0.008], ['f2c230', 'b8262e', '2f8f4e'][i], [x, 0.015 + i * 0.0, z])),
  ], view: [-0.35, 0.58] };
};

/* Risky Mixes: potion cards, some of them deadly, and the ten antidotes. */
const risky = () => {
  const jar = (c, l, kind) => [
    kind === 'round' ? cut([...Array.from({ length: 25 }, (_, i) => { const a = (105 + i * 13.75) * RAD; return [+(0.175 * Math.cos(a)).toFixed(4), +(0.17 * Math.sin(a) - 0.08).toFixed(4)]; }), [0.045, 0.2], [-0.045, 0.2]], 0.034, c, [0, 0, 0.026], { e: 0.012, f: 'gloss' })
      : kind === 'cone' ? cut(rounded([[-0.045, 0.2], [-0.045, 0.06], [-0.19, -0.2, 0.05], [-0.16, -0.25, 0.03], [0.16, -0.25, 0.03], [0.19, -0.2, 0.05], [0.045, 0.06], [0.045, 0.2]]), 0.034, c, [0, 0, 0.026], { e: 0.012, f: 'gloss' })
        : cut(rounded([[-0.05, 0.2], [-0.05, 0.13], [-0.13, 0.08, 0.05], [-0.13, -0.25, 0.04], [0.13, -0.25, 0.04], [0.13, 0.08, 0.05], [0.05, 0.13], [0.05, 0.2]]), 0.034, c, [0, 0, 0.026], { e: 0.012, f: 'gloss' }),
    box([0.075, 0.075, 0.045, 0.014], 'b9824c', [0, 0.23, 0.026], { f: 'matte' }), box([0.12, 0.026, 0.05, 0.01], l, [0, 0.175, 0.028], { f: 'gloss' }), blob([0.014, 0.06, 0.008], 'ffffff', [-0.085, -0.08, 0.046], { r: [0, 0, 12] }),
  ];
  const skull = [blob([0.062, 0.056, 0.02], 'f6f2ea', [0, -0.08, 0.05]), box([0.066, 0.045, 0.026, 0.01], 'f6f2ea', [0, -0.135, 0.048]), dot(0.017, '2b2036', -0.025, -0.08, 0.071), dot(0.017, '2b2036', 0.025, -0.08, 0.071), ...[-0.015, 0.015].map((x) => box([0.006, 0.028, 0.006, 0.002], '2b2036', [x, -0.14, 0.062]))];
  const one = (bg, ...on) => card(W, H, 'e9e4da', bg, [flat(rounded([[-0.28, -0.4], [0.28, -0.4], [0.28, -0.27], [-0.28, -0.27]]), '4a4650'), ...pose(on.flat(), [0, 0, 0])], 0.03);
  return { parts: [
    ...carton(1.5, 1.06, 0.34, '34323a', '26305e', [0, 0, -0.62], 0, [box([1.36, 0.045, 0.05, 0.01], '6a4a2c', [-0.02, 0.375, 0.012], { f: 'matte' }),
      ...[['8a3f9e', 'round', -0.5, 0.66], ['58b47a', 'cone', -0.02, 0.658], ['4fa6c8', 'tall', 0.46, 0.66]].flatMap(([c, k, x, y]) => pose([...jar(c, 'd8d4e4', k), ...(k === 'round' ? skull : [])], [x, y, -0.006]))]),
    ...lie(one('5a3a6c', jar('b04cc6', 'd9a7e6', 'round'), skull), -0.78, 0.36, 12), ...lie(one('2f5d4c', jar('62c47e', 'bdeec4', 'cone')), -0.13, 0.42, 2, 0), ...lie(one('2b4f68', jar('58b4dc', 'bfe6f6', 'tall')), 0.53, 0.38, -9),
    ...lean(one('6a4a2c', jar('e8a43a', 'fbe0a4', 'round')), W, H, 0.98, -0.3, 18, -8), box([0.54, 0.76, 0.2, 0.012], 'e9e4da', [0.98, 0.38, -0.56]),
    // Antidotes: small round tokens with a green cross-drop.
    ...[[-0.5, 1.02, 0], [-0.3, 1.1, 0], [-0.4, 1.06, 0.034], [0.12, 1.06, 0], [0.3, 1.0, 0], [0.24, 1.18, 0]].flatMap(([x, z, y]) => [cyl([0.095, 0.095, 0.032, 0.008], 'f1ead6', [x, 0.016 + y, z]), cut([[0, 0.065], [0.045, -0.01], [0.03, -0.05], [-0.03, -0.05], [-0.045, -0.01]], 0.012, '3fae62', [x, 0.035 + y, z], { r: DOWN, e: 0.003, o: 1 })]),
  ], view: [-0.35, 0.52] };
};

/* 3 Laws of Robotics: blueprint-green cards of robots, androids and thinking machines; laws; keys; tokens. */
const laws = () => {
  const grid = (c) => [-0.2, -0.1, 0, 0.1, 0.2].map((x) => bar(0.006, H - 0.08, c, x, 0, 0.011)).concat([-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3].map((y) => bar(W - 0.08, 0.006, c, 0, y, 0.011)));
  const heads = {
    robot: [box([0.32, 0.26, 0.04, 0.03], 'd9d2c4', [0, 0.02, 0.026]), box([0.34, 0.05, 0.05, 0.02], 'd8392c', [0, 0.15, 0.026]), box([0.22, 0.13, 0.05, 0.016], '23262b', [0, 0.04, 0.028]), ...[-0.05, 0.05].map((x) => box([0.04, 0.05, 0.056, 0.004], 'c9e23c', [x, 0.045, 0.028], { f: 'glow' })), ...[-0.06, 0.0, 0.06].map((x) => box([0.034, 0.03, 0.05, 0.008], 'd8392c', [x, -0.07, 0.026])), tube([[0, 0.17, 0.026], [0, 0.23, 0.026]], [0.01, 0.01], '8b8f98'), blob([0.03, 0.03, 0.02], 'd8392c', [0, 0.25, 0.026], { f: 'gloss' }), box([0.2, 0.07, 0.036, 0.016], '8b8f98', [0, -0.16, 0.02])],
    android: [blob([0.17, 0.19, 0.03], 'f3b62c', [0, 0.05, 0.022], { f: 'gloss' }), blob([0.05, 0.062, 0.016], '1d1f24', [-0.07, 0.06, 0.044], { f: 'gloss' }), blob([0.05, 0.062, 0.016], '1d1f24', [0.07, 0.06, 0.044], { f: 'gloss' }), dot(0.014, 'c9e23c', -0.06, 0.08, 0.062), dot(0.014, 'c9e23c', 0.08, 0.08, 0.062), stroke([[-0.05, -0.06], [0, -0.08], [0.05, -0.06]], 0.008, '7a4c12', { at: [0, 0, 0.036] }), box([0.08, 0.06, 0.03, 0.01], '8b8f98', [0, -0.17, 0.02]), box([0.26, 0.05, 0.03, 0.02], 'f3b62c', [0, -0.21, 0.02])],
    mind: [cut(oval(0.16, 0.24, 24), 0.034, 'f07f2c', [0, 0, 0.022], { e: 0.012, f: 'gloss' }), box([0.2, 0.15, 0.04, 0.016], 'a9c93a', [0, 0.04, 0.026]), tube([[-0.075, 0.03, 0.047], [-0.03, 0.035, 0.047], [-0.005, 0.085, 0.047], [0.025, -0.005, 0.047], [0.045, 0.04, 0.047], [0.078, 0.035, 0.047]], [0.007, 0.007], '33501c'), ...[-0.05, 0, 0.05].map((x) => dot(0.018, 'f7d23a', x, -0.12, 0.044))],
  };
  const face = (k) => card(W, H, '1d2a26', '1f5a48', [...grid('34806a'), ...heads[k]], 0.024);
  const law = card(H, W, '1d2a26', 'e9ede6', [flat([[-0.17, 0.17], [0, 0.22], [0.17, 0.17], [0.16, -0.05], [0.09, -0.17], [0, -0.23], [-0.09, -0.17], [-0.16, -0.05]], 'c8322b'), cut(star(0.1, 0.048), 0.01, 'f3b62c', [0, 0.01, 0.02], { e: 0.002 }), ...[-0.3, 0.3].flatMap((x) => [0.13, 0, -0.13].map((y) => dot(0.036, '1f6b52', x, y)))], 0.024);
  const key = card(W, H, '1d2a26', '26313a', [ring([0.09, 0.028], 'c9e23c', [0, 0.14, 0.022], { f: 'glow' }), box([0.05, 0.34, 0.034, 0.01], 'c9e23c', [0, -0.1, 0.022], { f: 'glow' }), box([0.12, 0.04, 0.034, 0.008], 'c9e23c', [0.06, -0.24, 0.022], { f: 'glow' }), box([0.09, 0.04, 0.034, 0.008], 'c9e23c', [0.045, -0.15, 0.022], { f: 'glow' })], 0.024);
  return { parts: [
    ...carton(1.0, 1.42, 0.34, '1f6b52', '12362c', [0, 0, -0.62], 0, [...[-0.36, -0.12, 0.12, 0.36].map((x, i) => box([0.16, 0.5 + (i % 2) * 0.16, 0.02, 0.008], '17342f', [x, 0.27 + (i % 2) * 0.08, 0.002])), ...[-0.4, -0.32, -0.12, -0.04, 0.14, 0.34].map((x, i) => box([0.02, 0.05, 0.026, 0.004], '6fd8ff', [x, 0.2 + (i % 3) * 0.13, 0.002], { f: 'glow' })),
      ...[-14, 0, 14].map((r, i) => box([0.2, 0.28, 0.02, 0.02], ['8ed0b8', 'c9e8dc', 'ffffff'][i], [-0.24 + i * 0.05, 1.12, 0.004 + i * 0.006], { r: [0, 0, 14 - i * 10] })), cut(star(0.065, 0.031), 0.01, 'c8322b', [-0.14, 1.12, 0.03], { e: 0.002, r: [0, 0, -6] }), ...pose(grow(heads.robot, 0.95), [0.2, 1.1, 0.0])]),
    ...lean(face('android'), W, H, -0.62, -0.18, 16, 5), ...lean(face('robot'), W, H, 0.06, -0.12, 16, -2), ...lean(face('mind'), W, H, 0.74, -0.18, 16, -6), ...[-0.7, 0.72].map((x) => box([0.5, 0.74, 0.18, 0.012], '1d2a26', [x, 0.37, -0.44])),
    ...lie(law, -0.62, 0.56, 8), ...lie(key, 0.22, 0.66, -12),
    // Enforcement tokens and the starter's marker.
    ...[[0.72, 0.42, 0], [0.84, 0.56, 0], [0.76, 0.5, 0.036], [0.64, 0.62, 0]].flatMap(([x, z, y]) => [cut(rounded([[-0.09, -0.05, 0.02], [-0.05, -0.09, 0.02], [0.05, -0.09, 0.02], [0.09, -0.05, 0.02], [0.09, 0.05, 0.02], [0.05, 0.09, 0.02], [-0.05, 0.09, 0.02], [-0.09, 0.05, 0.02]]), 0.034, 'c8322b', [x, 0.017 + y, z], { r: DOWN, e: 0.008 }), dot(0.034, 'f3b62c', x, 0, 0, { at: [x, 0.035 + y, z], r: DOWN })]),
    cyl([0.13, 0.13, 0.04, 0.01], 'f3b62c', [0.86, 0.02, 0.86]), cut(star(0.08, 0.04), 0.016, '1f5a48', [0.86, 0.045, 0.86], { r: DOWN, e: 0.003 }),
  ], view: [-0.35, 0.45] };
};

/* Kitsu: fox-mask cards of two clans, the black wisdom board, two fox pieces, gold power tokens. */
const kitsu = () => {
  const gold = 'c9a24a';
  const mask = (fur, paint, dark) => [
    ...[-1, 1].map((s) => cut([[-0.05 * s, 0], [-0.02 * s, 0.15], [0.045 * s, 0.24], [0.075 * s, 0.1], [0.06 * s, -0.02]], 0.036, fur, [s * 0.1, 0.09, 0.022], { e: 0.012, o: 1 })), ...[-1, 1].map((s) => cut([[-0.012 * s, 0], [0.008 * s, 0.12], [0.036 * s, 0.15], [0.036 * s, 0.03]], 0.012, paint, [s * 0.105, 0.12, 0.042], { e: 0.003 })),
    blob([0.17, 0.16, 0.04, 2.2], fur, [0, 0.03, 0.02]), blob([0.075, 0.15, 0.05, 2.1], fur, [0, -0.09, 0.024]), blob([0.022, 0.017, 0.014], dark, [0, -0.215, 0.05], { f: 'gloss' }),
    ...[-1, 1].flatMap((s) => [cut([[0, 0], [0.05 * s, 0.045], [0.105 * s, 0.06], [0.075 * s, 0.01]], 0.012, dark, [s * 0.035, 0.005, 0.058], { e: 0.003 }), cut([[0, 0], [0.03 * s, 0.05], [0.09 * s, 0.075], [0.05 * s, 0.03]], 0.01, paint, [s * 0.03, 0.06, 0.058], { e: 0.003 }), tube([[s * 0.06, -0.08, 0.058], [s * 0.11, -0.055, 0.044], [s * 0.145, -0.005, 0.034]], [0.011, 0.004], paint, { w: 0.6 })]),
    blob([0.018, 0.04, 0.01], paint, [0, 0.12, 0.054]),
  ];
  const fox = (o) => card(W, H, 'f5f1ea', o ? 'dd5a22' : '2b87c0', [...[0, 1, 2, 3, 4, 5].map((i) => { const a = i * 60 + 30; return tube([[Math.cos(a * RAD) * 0.17, Math.sin(a * RAD) * 0.22, UP], [Math.cos((a + 16) * RAD) * 0.23, Math.sin((a + 16) * RAD) * 0.31, UP], [Math.cos((a + 40) * RAD) * 0.24, Math.sin((a + 40) * RAD) * 0.35, UP]], [0.018, 0.006], o ? 'f49a4e' : '7cc6e8', { w: 0.35 }); }), ...mask('f8f3ec', o ? 'd8341e' : '1f7f96', '1d1c20')], 0.026);
  const back = card(W, H, 'f5f1ea', '26262b', [ring([0.17, 0.012], gold, [0, 0, 0.012], { f: 'metal' }), blob([0.062, 0.05, 0.014], gold, [0, -0.05, 0.012]), ...[-0.075, -0.028, 0.028, 0.075].map((x, i) => blob([0.02, 0.032, 0.012], gold, [x, i % 3 ? 0.06 : 0.025, 0.012]))], 0.026);
  const piece = (c) => [cut([[-0.13, 0], [0.09, 0], [0.09, 0.1], [0.115, 0.2], [0.17, 0.25], [0.13, 0.29], [0.1, 0.37], [0.07, 0.3], [0.03, 0.26], [0.0, 0.16], [-0.07, 0.1], [-0.12, 0.17], [-0.12, 0.28], [-0.19, 0.2], [-0.19, 0.07]], 0.09, c, [0, 0, 0], { e: 0.016, f: 'satin' })];
  const hex = Array.from({ length: 6 }, (_, i) => [+(0.105 * Math.cos(i * 60 * RAD)).toFixed(4), +(0.105 * Math.sin(i * 60 * RAD)).toFixed(4)]);
  const path = Array.from({ length: 13 }, (_, i) => [-0.72 + i * 0.12, 0.12 * Math.sin(i * 0.9)]);
  return { parts: [
    ...carton(1.0, 1.42, 0.3, '2a2a2f', '1b1b1f', [0, 0, -0.98], 0, [...pose(mask('f6ddd0', 'd8341e', '1d1c20'), [-0.27, 0.85, 0.0]).map((p) => p), ...pose(mask('cfe4f2', '1f7f96', '1d1c20'), [0.27, 0.85, 0.0]), ring([0.14, 0.018], gold, [0, 0.38, 0.006], { f: 'metal' }), ring([0.09, 0.01], gold, [0, 0.38, 0.006], { f: 'metal' })]),
    // The board and its winding path.
    box([1.72, 0.03, 0.52, 0.02], '232327', [0, 0.015, -0.42]), box([1.66, 0.008, 0.46, 0.003], '2f2f36', [0, 0.031, -0.42]), tube(path.map(([x, z]) => [x, 0.036, -0.42 + z]), [0.008, 0.008], gold, { f: 'metal' }), ...path.map(([x, z], i) => cyl([0.042, 0.042, 0.012, 0.003], i === 6 ? 'f2efe6' : i % 2 ? '7a4a86' : '8c6fa4', [x, 0.04, -0.42 + z])),
    ...pose(piece('e2502a'), [-0.36, 0.045, -0.42], [0, 20, 0]), ...pose(piece('3a9ad0'), [0.26, 0.045, -0.36], [0, -14, 0]),
    ...lie(fox(true), -0.72, 0.36, 10), ...lie(fox(false), -0.04, 0.4, -3), ...[0, 1, 2].flatMap((i) => lie(back, 0.68 + i * 0.07, 0.38 + i * 0.03, 6 - i * 9, i * 0.016)),
    ...[-0.5, -0.24, 0.02, 0.28, 0.54].flatMap((x, i) => [cut(hex, 0.034, gold, [x, 0.017, 1.0 + (i % 2) * 0.03], { r: DOWN, e: 0.008, f: 'metal' }), [box([0.07, 0.01, 0.05, 0.003], '26262b', [x, 0.036, 1.0]), dot(0.036, 'd8341e', 0, 0), box([0.05, 0.01, 0.07, 0.003], '26262b', [x, 0.036, 1.0]), dot(0.036, '2b87c0', 0, 0), cut(star(0.045, 0.02), 0.01, '26262b', [x, 0.036, 1.0], { r: DOWN, e: 0.002 })][i]].map((p) => (i % 2 && p.d === 0.008 ? { ...p, at: [x, 0.036, 1.03], r: DOWN } : p))),
  ], view: [-0.35, 0.55] };
};

/* Memo Mission: a square of hidden pictures, mission cards, open spell books, potions and cut crystals. */
const memo = () => {
  const s = 0.36, back = '2b6b52';
  const tile = (bg, on) => [box([s, s, 0.03, 0.012], 'e8dcc0', [0, 0, 0]), ...(on ? [box([s - 0.03, s - 0.03, 0.01, 0.004], bg, [0, 0, 0.013]), ...on.map((p) => ({ ...p, at: [p.at[0], p.at[1], (p.at[2] ?? 0) + 0.008] }))] : [box([s - 0.03, s - 0.03, 0.01, 0.004], back, [0, 0, 0.013]), cut(star(0.1, 0.05, 6), 0.01, 'f0cf5a', [0, 0, 0.02], { e: 0.002 }), dot(0.03, back, 0, 0, 0.026)])];
  const on = {
    moon: [cut([[0.03, 0.11], [-0.06, 0.08], [-0.1, 0], [-0.06, -0.08], [0.03, -0.11], [-0.02, -0.04], [-0.02, 0.04]], 0.012, 'fbe48a', [0.01, 0, UP], { o: 1, e: 0.003 }), dot(0.012, 'ffffff', 0.08, 0.06), dot(0.01, 'ffffff', 0.09, -0.05)],
    shroom: [box([0.05, 0.1, 0.012, 0.01], 'f4ead2', [0, -0.05, UP]), cut([[-0.12, 0], [-0.08, 0.08], [0, 0.11], [0.08, 0.08], [0.12, 0]], 0.014, 'd8392c', [0, 0, 0.016], { e: 0.004 }), ...[[-0.05, 0.04], [0.04, 0.06], [0.06, 0.02]].map(([x, y]) => dot(0.015, 'ffffff', x, y, 0.024))],
    castle: [box([0.2, 0.12, 0.012, 0.004], 'b9b2c4', [0, -0.05, UP]), ...[-0.08, 0.08].map((x) => box([0.055, 0.17, 0.014, 0.004], 'a49cb2', [x, -0.02, 0.015])), ...[-0.08, 0.08].map((x) => cut([[-0.04, 0], [0.04, 0], [0, 0.07]], 0.014, 'c43a52', [x, 0.065, 0.016], { e: 0.003 })), box([0.045, 0.06, 0.012, 0.012], '4a3340', [0, -0.08, 0.019])],
    egg: [cut(oval(0.075, 0.1), 0.02, '6cbf6a', [0, 0, 0.016], { e: 0.008, f: 'gloss' }), ...[[-0.02, 0.03], [0.03, -0.01], [-0.02, -0.05]].map(([x, y]) => dot(0.016, 'f2d04a', x, y, 0.028))],
  };
  const T4 = [['', 'moon', ''], ['shroom', '', ''], ['', '', 'castle']];
  const bg = { moon: '2f4a8c', shroom: '7cba58', castle: 'f0a86a', egg: '6a4a92' };
  const open = (c, x, z, r) => pose([box([0.62, 0.03, 0.4, 0.01], c, [0, 0.015, 0]), ...[-1, 1].flatMap((k) => [box([0.27, 0.05, 0.35, 0.02], 'f7efd8', [k * 0.143, 0.045, 0], { r: [0, 0, k * 4], f: 'matte' }), ...[-0.09, -0.03, 0.03].map((d) => box([0.19, 0.006, 0.012, 0.002], 'b7a57e', [k * 0.143, 0.071 + 0.0, d], { r: [0, 0, k * 4] }))]), box([0.03, 0.044, 0.38, 0.01], c, [0, 0.03, 0])], [x, 0, z], [0, r, 0]);
  const gem = (c, x, z, k, r) => blob([0.055 * k, 0.085 * k, 0.055 * k, 1], c, [x, 0.052 * k, z], { r: [58, r, 20], f: 'gloss' });
  const potion = (c, x, z) => [turn([[0, 0], [0.05, 0, 0.015], [0.066, 0.05, 0.03], [0.05, 0.1, 0.025], [0.02, 0.125, 0.008], [0.02, 0.165, 0.004], [0.028, 0.17, 0.004], [0, 0.175]], c, [x, 0, z], { f: 'gloss' }), cyl([0.018, 0.016, 0.03, 0.004], 'b9824c', [x, 0.185, z])];
  return { parts: [
    ...carton(1.5, 1.5, 0.34, '1f5140', '8a2430', [0, 0, -1.02], 0, [
      cut([[-0.5, 0.42], [-0.2, 0.6], [0, 0.55], [0.2, 0.6], [0.5, 0.42], [0.5, 0.36], [-0.5, 0.36]], 0.03, 'f7efd8', [0, 0.02, 0], { e: 0.006 }), box([1.0, 0.05, 0.04, 0.01], '8a2430', [0, 0.36, 0]),
      // A red witch's hat over the book.
      cut([[-0.4, 0], [-0.17, 0.06], [-0.06, 0.4], [0.1, 0.5], [0.19, 0.44], [0.09, 0.38], [0.16, 0.07], [0.4, 0.02], [0.2, -0.05], [-0.2, -0.06]], 0.05, 'c8303a', [0, 0.83, 0.006], { e: 0.014 }), box([0.32, 0.06, 0.06, 0.014], 'f0cf5a', [0.0, 0.92, 0.006]), ...[[-0.45, 0.72, 'e2503a'], [0.45, 0.7, '4a9ad8'], [0.5, 1.2, 'f0cf5a'], [-0.5, 1.2, '7cba58']].map(([x, y, c], i) => cut(i < 2 ? [[0, 0.11], [0.06, 0.03], [0.04, -0.09], [-0.04, -0.09], [-0.06, 0.03]] : star(0.07, 0.03), 0.03, c, [x, y, 0], { e: 0.008, f: 'gloss' }))]),
    ...T4.flatMap((r, i) => r.flatMap((k, n) => pose(tile(bg[k], k ? on[k] : null), [(n - 1) * (s + 0.04) - 0.36, 0.017, (i - 1) * (s + 0.04) - 0.16], [-90, 0, 0]))),
    // A mission: the pictures to find, in order.
    ...pose([...card(1.0, 0.42, 'c8a86a', 'f7efd8', ['shroom', 'moon', 'castle'].flatMap((k, i) => [box([0.29, 0.29, 0.01, 0.01], bg[k], [(i - 1) * 0.31, 0, 0.012]), ...on[k].map((p) => ({ ...p, at: [p.at[0] + (i - 1) * 0.31, p.at[1], p.at[2] + 0.006] }))]), 0.02)], [-0.36, 0.008, 0.72], [-90, 0, 0]),
    ...open('8a2430', 0.72, -0.34, -14), ...open('2f4a8c', 0.76, 0.26, 8),
    ...potion('e2503a', 0.5, 0.66), ...potion('6a4ab2', 0.68, 0.72), ...potion('3fae62', 0.86, 0.66),
    ...[['e2503a', 0.36, 0.92, 1, 10], ['4a9ad8', 0.5, 0.98, 1.15, 60], ['f0b62c', 0.64, 0.92, 1, 100], ['5fc06a', 0.77, 1.0, 1.1, 30], ['e2503a', 0.9, 0.92, 1, 80], ['4a9ad8', 0.24, 1.02, 0.95, 140]].map((g) => gem(...g)),
  ], view: [-0.4, 0.55] };
};

/* Undo: large story cards face down in the order of a life, one turned over; time markers; magnifiers. */
const undo = ({ box: boxed, side, back, glow, scene, when, front }) => {
  const w = 0.72, h = 1.02;
  const hidden = card(w, h, 'e8e2d4', back, [ring([0.19, 0.012], glow, [0, 0.06, 0.012]), ...Array.from({ length: 12 }, (_, i) => bar(0.012, i % 3 ? 0.03 : 0.055, glow, Math.sin(i * 30 * RAD) * 0.245, 0.06 + Math.cos(i * 30 * RAD) * 0.245, UP, { r: [0, 0, -i * 30] })), bar(0.014, 0.14, glow, 0, 0.13), bar(0.014, 0.1, glow, -0.036, 0.09, UP, { r: [0, 0, 52] }), cut([[0.06, 0], [-0.03, 0.055], [-0.03, -0.055]], 0.01, glow, [-0.14, 0.2, UP], { e: 0.002, r: [0, 0, 200] }), ...[-0.1, 0, 0.1].map((x) => dot(0.022, glow, x, -0.34))], 0.026);
  const lens = (x, z, r, y = 0) => pose([ring([0.085, 0.016], 'c9a24a', [0, 0.02, 0], { r: [90, 0, 0], f: 'metal' }), cyl([0.08, 0.08, 0.012, 0.003], 'bfe3f0', [0, 0.018, 0], { f: 'gloss' }), tube([[0, 0.02, 0.1], [0, 0.02, 0.24]], [0.02, 0.024], '5a3626')], [x, y, z], [0, r, 0]);
  const time = (x, z, y = 0) => [cyl([0.1, 0.1, 0.034, 0.008], back, [x, 0.017 + y, z]), ring([0.07, 0.009], glow, [x, 0.036 + y, z], { r: [90, 0, 0] }), box([0.012, 0.01, 0.055, 0.003], glow, [x, 0.037 + y, z - 0.024]), box([0.04, 0.01, 0.012, 0.003], glow, [x + 0.016, 0.037 + y, z])];
  return { parts: [
    ...carton(1.0, 1.42, 0.34, boxed, side, [front.x, 0, -0.72], 0, front.on),
    ...when(hidden, card(w, h, 'e8e2d4', scene.sky, scene.on, 0.026), lens, time, w, h),
  ], view: [-0.38, 0.5] };
};
const petals = (k) => [0, 72, 144, 216, 288].map((a) => [Math.sin(a * RAD) * k, Math.cos(a * RAD) * k, a]);
const bloom = (x, y, k, z = 0.024, c = 'f6a9c0') => [...petals(0.045 * k).map(([a, b, r]) => cut(oval(0.028 * k, 0.04 * k, 10), 0.012, c, [x + a, y + b, z], { r: [0, 0, -r], e: 0.003 })), dot(0.018 * k, 'c43a62', x, y, z + 0.007)];
const undoCherry = () => undo({
  box: '8f3140', side: '26305e', back: '2a2f5c', glow: 'f2cf62',
  front: { x: -0.1, on: [
    ...[-0.34, 0, 0.34].map((x) => box([0.03, 0.56, 0.02, 0.006], '5a1f2e', [x, 1.14, 0.0])), box([1.0, 0.03, 0.022, 0.006], '5a1f2e', [0, 0.86, 0]), box([1.0, 0.03, 0.022, 0.006], '5a1f2e', [0, 1.14, 0]),
    // The cherry twig across it.
    tube([[-0.46, 0.2, 0.02], [-0.15, 0.36, 0.03], [0.1, 0.42, 0.03], [0.4, 0.66, 0.02]], [0.03, 0.012], '3d2320'), tube([[-0.05, 0.39, 0.03], [0.05, 0.55, 0.03], [0.02, 0.7, 0.02]], [0.016, 0.008], '3d2320'), ...[[-0.2, 0.42, 1.5], [0.12, 0.36, 1.7], [0.3, 0.66, 1.5], [0.02, 0.72, 1.4], [0.38, 0.5, 1.1], [-0.36, 0.33, 1.2]].flatMap(([x, y, k]) => bloom(x, y, k, 0.036))] },
  scene: { sky: 'f0b98c', on: [dot(0.13, 'f7e6c4', 0.12, 0.26), flat([[-0.32, 0], [-0.1, 0.17], [0.02, 0.09], [0.16, 0.2], [0.32, 0]], '8a6a9a', 0, -0.06), bar(0.66, 0.4, 'b8546a', 0, -0.27), stroke([[-0.3, 0.4], [-0.1, 0.22], [0.05, 0.16], [0.2, 0.02]], 0.014, '4a2a26'), ...[[-0.2, 0.32, 1.2], [-0.04, 0.17, 1.3], [0.14, 0.06, 1.1], [-0.24, 0.12, 0.9]].flatMap(([x, y, k]) => bloom(x, y, k)),
    // A wine glass, tipped over.
    ...pose([cut([[-0.05, 0.13], [0.05, 0.13], [0.06, 0.05], [0.012, -0.01], [0.012, -0.1], [0.05, -0.12], [-0.05, -0.12], [-0.012, -0.1], [-0.012, -0.01], [-0.06, 0.05]], 0.016, 'f6eee6', [0, 0, 0.02], { e: 0.004, f: 'gloss' }), dot(0.036, '8f1f36', 0, 0.065, 0.03)], [0.02, -0.29, 0], [0, 0, 72])] },
  when: (hidden, turned, lens, time, w, h) => [
    ...[0, 1, 2, 3].flatMap((i) => lie(hidden, -0.86 + i * 0.36, 0.34 - i * 0.02, 0, i * 0.017)), ...lie(turned, 0.92, 0.42, -6, 0),
    ...lean(hidden, w, h, 0.8, -0.44, 16, -5), box([0.56, 0.86, 0.12, 0.012], 'e8e2d4', [0.8, 0.43, -0.63]),
    ...time(-0.86, 1.02), ...time(-0.6, 1.06), ...time(-0.72, 1.04, 0.036), ...lens(-0.16, 1.0, 40), ...lens(0.3, 1.04, -24),
    // Fallen petals.
    ...[[0.1, 1.1], [-0.36, 1.12], [0.52, 1.12], [0.02, 0.96]].map(([x, z], i) => cut(oval(0.035, 0.05, 10), 0.01, 'f6a9c0', [x, 0.006, z], { r: [-90, 0, i * 50], e: 0.003 })),
  ],
});
const undoCurse = () => undo({
  box: 'c98a2c', side: '26305e', back: '1f3f3c', glow: 'f5c94e',
  front: { x: 0.1, on: [
    // The hotel's front seen from the street, falling away; every light is on.
    cut([[-0.5, 0], [0.5, 0], [0.5, 0.3], [-0.5, 0.52]], 0.02, '26524a', [0, 0, 0.0], { e: 0.003 }), ...[0, 1, 2, 3].flatMap((r) => [0, 1, 2].map((c) => box([0.2, 0.1, 0.03, 0.01], (r + c) % 4 ? 'ffdf7a' : '7a4a1c', [-0.28 + c * 0.28, 0.66 + r * 0.2 - c * 0.05, 0.0], { r: [0, 0, -12], f: (r + c) % 4 ? 'glow' : 'satin' }))),
    ...[-0.3, 0, 0.3].map((x, i) => box([0.2, 0.035, 0.026, 0.006], 'f5c94e', [x + 0.05, 0.2 - i * 0.03, 0.0], { r: [0, 0, -12] }))] },
  scene: { sky: '1b2148', on: [...[[-0.24, 0.42], [0.1, 0.44], [0.25, 0.33], [-0.08, 0.36], [0.27, 0.16]].map(([x, y]) => flat(star(0.022, 0.009, 4), 'fff3c0', x, y)), box([0.4, 0.74, 0.014, 0.004], '5c4a52', [-0.06, -0.11, 0.013]), box([0.46, 0.04, 0.024, 0.006], '8c6f5c', [-0.06, 0.27, 0.014]),
    ...[0, 1, 2, 3, 4, 5].flatMap((r) => [-1, 0, 1].map((c) => box([0.07, 0.065, 0.012, 0.004], (r * 2 + c) % 3 ? 'ffd564' : '2f2a40', [-0.06 + c * 0.115, 0.19 - r * 0.105, 0.022], { f: (r * 2 + c) % 3 ? 'glow' : 'satin' }))), box([0.12, 0.09, 0.02, 0.006], 'c8322b', [-0.06, -0.43, 0.02])] },
  when: (hidden, turned, lens, time, w, h) => [
    // Upright this time: the turned card stands against the box, the rest fan out below.
    ...lean(turned, w, h, -0.62, -0.42, 16, 4), box([0.4, 0.86, 0.12, 0.012], 'e8e2d4', [-0.74, 0.43, -0.64]),
    ...[0, 1, 2, 3].flatMap((i) => { const a = (i - 1.5) * 17; return lie(hidden, Math.sin(a * RAD) * 1.7 + 0.1, 1.98 - Math.cos(a * RAD) * 1.6, -a, i * 0.018); }),
    ...time(0.84, -0.3), ...time(0.98, -0.12), ...time(0.76, -0.1), ...lens(-1.08, 0.0, 40), ...lens(0.44, -0.24, 60),
    // A lock of fair hair, tied.
    ...[-0.02, 0, 0.02].map((d, i) => tube([[0.96 + d, 0.03, 0.1], [1.06 + d, 0.034, 0.2 - i * 0.012], [1.03, 0.03, 0.32 + d * 2], [1.14 + d * 2, 0.026, 0.44]], [0.02, 0.006], ['e8cf86', 'f3e0a4', 'dcbf70'][i])), ring([0.03, 0.01], '2f4fb0', [1.0, 0.034, 0.145], { r: [0, 40, 0] }),
  ],
});

/* Will Get Won't Get: the long board, seven tokens standing in their holders, topic cards. */
const willget = () => {
  const mint = '58c0b4', coral = 'f0745c', green = '6cbf4a', honey = 'f2c25a', night = '3a3560';
  const order = [1, 0, 0, 1, 1, 0, 1], feet = [coral, honey, honey, green, mint, night, coral];
  const blot = (r, n) => Array.from({ length: n * 2 }, (_, i) => { const a = (i * Math.PI) / n, k = i % 2 ? r * 0.72 : r; return [+(k * Math.cos(a)).toFixed(4), +(k * Math.sin(a)).toFixed(4)]; });
  const topic = card(0.62, 0.86, 'f4f4f2', 'fdfdfb', [[coral, -0.14, 0.27], [honey, 0.13, 0.3], [green, 0.0, 0.1], ['4a8fc2', -0.17, -0.06], [mint, 0.17, -0.04], [night, 0.03, -0.24], ['f4e27a', -0.17, -0.31]].map(([c, x, y], i) => flat(blot(0.09, 6 + (i % 3)), c, x, y)), 0.012);
  return { parts: [
    ...carton(1.05, 1.45, 0.34, 'fbfbf8', 'f0745c', [-0.35, 0, -0.62], 0, [
      // A yes and a no, large.
      cut(blot(0.29, 9), 0.03, green, [-0.12, 1.02, 0.003], { e: 0.006 }), tube([[-0.24, 1.02, 0.024], [-0.15, 0.93, 0.024], [0.02, 1.13, 0.024]], [0.03, 0.03], 'ffffff', { w: 0.6 }), cut(blot(0.25, 9), 0.03, coral, [0.18, 0.62, 0.008], { e: 0.006 }), ...[45, -45].map((r) => box([0.27, 0.055, 0.03, 0.02], 'ffffff', [0.18, 0.62, 0.028], { r: [0, 0, r] })),
      ...[[-0.4, 1.3, mint], [0.38, 1.3, coral], [0.42, 0.95, honey], [-0.42, 0.78, green], [0.4, 0.3, mint], [-0.38, 0.28, coral], [0.05, 0.2, honey]].map(([x, y, c], i) => cut(blot(0.055, 5 + (i % 3)), 0.012, c, [x, y, 0.003], { e: 0.002 }))]),
    box([2.3, 0.028, 0.5, 0.014], 'fbfbf8', [0, 0.014, 0.1]),
    ...order.flatMap((will, i) => { const x = (i - 3) * 0.31, c = will ? green : coral; return [
      cut(blot(0.15, 8), 0.01, feet[i], [x, 0.031, 0.17], { r: DOWN, e: 0.002 }), box([0.14, 0.07, 0.1, 0.012], '8b9099', [x, 0.062, 0.1], { f: 'gloss' }), box([0.15, 0.02, 0.12, 0.006], '5a5e66', [x, 0.034, 0.1]),
      ...pose([box([0.27, 0.36, 0.03, 0.02], c, [0, 0.18, 0]), box([0.22, 0.15, 0.036, 0.02], will ? '9bdc7a' : 'f9a792', [0, 0.23, 0]),
        ...(will ? [tube([[-0.055, 0.23, 0.019], [-0.015, 0.19, 0.019], [0.06, 0.275, 0.019]], [0.014, 0.014], 'ffffff'), tube([[0.055, 0.23, -0.019], [0.015, 0.19, -0.019], [-0.06, 0.275, -0.019]], [0.014, 0.014], 'ffffff')] : [45, -45].map((r) => box([0.13, 0.026, 0.046, 0.008], 'ffffff', [0, 0.23, 0], { r: [0, 0, r] })))], [x, 0.07, 0.1], [-7, 0, 0]),
    ]; }),
    ...lie(topic, 0.1, 0.92, 8), ...lie(topic, 0.44, 0.82, -10, 0.018), ...pile(0.62, 0.86, 0.22, 'f4f4f2', 'f0745c', [-0.62, 0, 0.92], 10),
  ], view: [-0.4, 0.5] };
};

/* Food Fight Frenzy: big dice with a food to each side, and tiles of animals about to be hit. */
const foods = {
  berries: [[-0.05, -0.03], [0.05, -0.04], [0, 0.05]].map(([x, y]) => pad(0.048, 0.048, 0.034, '3f5fc4', x, y, 0.008, { f: 'gloss' })),
  pizza: [cut([[-0.1, 0.07], [0.1, 0.07], [0, -0.12]], 0.02, 'f7c948', [0, 0, 0.008], { e: 0.006 }), box([0.22, 0.035, 0.03, 0.014], 'c67a34', [0, 0.08, 0.01]), ...[[-0.03, 0.03], [0.04, 0.02], [0, -0.04]].map(([x, y]) => dot(0.02, 'd23a2a', x, y, 0.019))],
  banana: [tube([[-0.1, 0.05, 0.008], [-0.05, -0.03, 0.012], [0.04, -0.05, 0.012], [0.11, 0.02, 0.008]], [0.026, 0.022], 'f8d532'), box([0.026, 0.026, 0.026, 0.008], '6b4a1c', [0.118, 0.033, 0.009])],
  cookie: [cut(oval(0.098, 0.098, 26), 0.018, '3a2a28', [0, 0, 0.007], { e: 0.006 }), cut(oval(0.078, 0.078, 26), 0.008, '5b4440', [0, 0, 0.015], { e: 0.002 }), cut(oval(0.06, 0.06, 24), 0.008, '3a2a28', [0, 0, 0.018], { e: 0.002 }), dot(0.03, '5b4440', 0, 0, 0.021)],
  broccoli: [box([0.045, 0.1, 0.022, 0.014], '9ccc5a', [0, -0.05, 0.008]), ...[[-0.055, 0.02], [0.055, 0.02], [0, 0.06], [0, 0.01]].map(([x, y]) => pad(0.05, 0.045, 0.036, '3f9a3c', x, y, 0.01, { f: 'matte' }))],
  ketchup: [cut(rounded([[-0.045, -0.11, 0.015], [0.045, -0.11, 0.015], [0.05, 0.02, 0.03], [0.015, 0.06], [0.012, 0.11], [-0.012, 0.11], [-0.015, 0.06], [-0.05, 0.02, 0.03]]), 0.024, 'dc3226', [0, 0, 0.009], { e: 0.007, f: 'gloss' }), box([0.034, 0.034, 0.03, 0.008], 'f6f2ea', [0, 0.115, 0.009])],
};
const cube = (s, faces, at, yaw, c = 'fbfbf8', r = 0.05) => pose([box([s, s, s, r], c, [0, s / 2, 0], { f: 'gloss' }),
  ...[[[0, 0, 0], [0, s / 2, s / 2]], [[-90, 0, 0], [0, s, 0]], [[0, 90, 0], [s / 2, s / 2, 0]], [[0, -90, 0], [-s / 2, s / 2, 0]], [[0, 180, 0], [0, s / 2, -s / 2]]].flatMap(([rot, p], i) => (faces[i] ? pose(faces[i], p, rot) : []))], at, [0, yaw, 0]);
const foodfight = () => {
  const F = [foods.pizza, foods.berries, foods.banana, foods.cookie, foods.broccoli, foods.ketchup];
  const d = (k, x, z, yaw, y = 0) => cube(0.34, [F[k % 6], F[(k + 1) % 6], F[(k + 2) % 6], null, F[(k + 3) % 6]], [x, y, z], yaw);
  const eye = (x, y) => [dot(0.034, 'ffffff', x, y, 0.036), dot(0.016, '17181c', x + 0.004, y - 0.004, 0.042)];
  const tile = (bg, on) => [cut(rect(0.56, 0.56, 0.05), 0.036, 'f4efe2', [0, 0, 0], { e: 0.006 }), cut(rect(0.5, 0.5, 0.04), 0.01, bg, [0, 0, 0.019], { e: 0.002 }), ...on.map((p) => ({ ...p, at: [p.at[0], p.at[1], p.at[2] + 0.004] }))];
  const jay = [blob([0.15, 0.15, 0.02], '3f8fe0', [-0.03, -0.02, 0.026]), cut([[-0.08, 0], [0.02, 0.02], [-0.06, 0.14]], 0.02, '2c62b4', [-0.05, 0.1, 0.028], { e: 0.004 }), blob([0.09, 0.08, 0.018], 'f4f6fa', [-0.01, -0.05, 0.034]), ...eye(-0.05, 0.04), ...eye(0.04, 0.04), cut([[0, 0.03], [0.09, -0.005], [0, -0.035]], 0.022, '26282d', [0.02, -0.03, 0.05], { e: 0.004 }), ...foods.pizza.map((p) => ({ ...p, at: [p.at[0] + 0.15, p.at[1] - 0.12, p.at[2] + 0.034] }))];
  const monkey = [blob([0.14, 0.14, 0.02], '8a5530', [-0.03, 0.02, 0.026]), ...[-0.17, 0.11].map((x) => blob([0.045, 0.045, 0.014], 'e0a878', [x, 0.03, 0.026])), blob([0.105, 0.07, 0.016], 'f0c49a', [-0.03, -0.03, 0.036]), blob([0.09, 0.05, 0.016], 'f0c49a', [-0.03, 0.05, 0.034]), ...eye(-0.065, 0.05), ...eye(0.01, 0.05), tube([[-0.08, -0.04, 0.052], [-0.03, -0.062, 0.054], [0.02, -0.04, 0.052]], [0.008, 0.008], '7a3a22'), ...foods.banana.map((p) => ({ ...p, at: [(p.at?.[0] ?? 0) + 0.13, (p.at?.[1] ?? 0) - 0.15, (p.at?.[2] ?? 0) + 0.034] }))];
  return { parts: [
    ...carton(1.0, 1.5, 0.5, '8a2f9e', '3a3aa8', [-0.1, 0, -0.68], 0, [cut(star(0.47, 0.34, 12), 0.02, 'f7932c', [0, 0.8, 0.0], { e: 0.004 }), cut(star(0.33, 0.23, 12), 0.026, 'c8262e', [0, 0.8, 0.004], { e: 0.004 }),
      ...pose(grow(foods.pizza, 1.9), [0, 0.82, 0.02], [0, 0, 20]), ...pose(grow(foods.cookie, 1.25), [-0.33, 1.33, 0.004]), ...pose(grow(foods.banana, 1.3), [0.0, 1.38, 0.004], [0, 0, -8]), ...pose(grow(foods.ketchup, 1.35), [0.35, 1.3, 0.004], [0, 0, -20]), ...pose(foods.berries, [-0.36, 0.3, 0.0]), ...pose(foods.broccoli, [0.36, 0.34, 0.0])]),
    ...d(0, -0.72, 0.2, 14), ...d(2, -0.3, 0.42, -18), ...d(4, 0.14, 0.18, 24), ...d(1, 0.56, 0.36, -8), ...d(3, -0.5, 0.3, 40, 0.34), ...d(5, 0.36, 0.26, 6, 0.34), ...d(2, 0.86, -0.2, 32), ...d(5, 0.94, 0.62, 16),
    ...pose(tile('f7cf4a', jay), [-0.7, 0.018, 0.94], [-90, 0, 10]), ...pose(tile('7fd0c4', monkey), [-0.02, 0.018, 0.96], [-90, 0, -8]), ...pose(tile('f08fb0', jay), [0.6, 0.018, 1.0], [-90, 0, 14]),
  ], view: [-0.4, 0.42] };
};

/* Hey Hey Relay: the track, six standing racers in clear feet, six dice, challenge cards. */
const relay = () => {
  const eye = (x, y, r = 0.024) => [dot(r, 'ffffff', x, y, 0.022), dot(r * 0.5, '17181c', x, y, 0.028)];
  const ears = (c, l, w, x, y, tilt = 0) => [-1, 1].map((s) => blob([w, l, 0.014], c, [s * x, y, 0], { r: [0, 0, -s * tilt] }));
  const racer = (c, on, x, z, r = 0) => pose([box([0.17, 0.035, 0.11, 0.012], 'dfe5ee', [0, 0.018, 0], { f: 'gloss' }), blob([0.1, 0.13, 0.016, 2.4], c, [0, 0.16, 0]), blob([0.11, 0.1, 0.018, 2.3], c, [0, 0.35, 0]), tube([[-0.08, 0.2, 0.004], [-0.17, 0.28, 0.004]], [0.026, 0.022], c, { w: 0.6 }), tube([[0.08, 0.2, 0.004], [0.17, 0.15, 0.004]], [0.026, 0.022], c, { w: 0.6 }), ...on], [x, 0.04, z], [0, r, 0]);
  const cat = [...[-1, 1].map((s) => cut([[-0.045, 0], [0.045, 0], [s * 0.03, 0.09]], 0.026, 'd8303c', [s * 0.062, 0.41, 0], { e: 0.006 })), box([0.2, 0.065, 0.044, 0.02], '26282d', [0, 0.36, 0]), ...[-0.04, 0.04].map((x) => box([0.036, 0.018, 0.052, 0.006], 'ffffff', [x, 0.36, 0]))];
  const robo = [box([0.22, 0.18, 0.05, 0.02], '4f9fd4', [0, 0.35, 0]), box([0.15, 0.09, 0.06, 0.012], '1f3a58', [0, 0.36, 0]), ...[-0.035, 0.035].map((x) => box([0.026, 0.034, 0.066, 0.004], '9bf0ff', [x, 0.365, 0], { f: 'glow' })), ...[-0.13, 0.13].map((x) => box([0.045, 0.11, 0.04, 0.012], '2f6f9e', [x, 0.36, 0]))];
  const penguin = [blob([0.07, 0.1, 0.02], 'ffffff', [0, 0.15, 0.006]), blob([0.075, 0.06, 0.02], 'ffffff', [0, 0.335, 0.008]), ...eye(-0.032, 0.36), ...eye(0.032, 0.36), cut([[-0.03, 0.01], [0.03, 0.01], [0, -0.035]], 0.02, 'f2a02c', [0, 0.325, 0.028], { e: 0.004 }), box([0.3, 0.026, 0.05, 0.012], '9a5f30', [0, 0.435, 0]), blob([0.08, 0.065, 0.026, 3], '9a5f30', [0, 0.475, 0])];
  const fairy = [...ears('c58be0', 0.045, 0.03, 0.08, 0.44), ...eye(-0.04, 0.37), ...eye(0.04, 0.37), blob([0.045, 0.03, 0.014], 'e9b8f2', [0, 0.315, 0.018]), ...[-1, 1].map((s) => blob([0.06, 0.11, 0.008], 'f7c8ee', [s * 0.14, 0.25, -0.018], { r: [0, 0, -s * 40] })), cut([[-0.018, 0], [0.018, 0], [0, 0.1]], 0.024, 'f7d14a', [0, 0.44, 0], { e: 0.005 })];
  const frog = [...[-1, 1].flatMap((s) => [blob([0.036, 0.036, 0.018], '6fbf3a', [s * 0.065, 0.43, 0]), ...(s < 0 ? eye(-0.065, 0.435) : [box([0.05, 0.045, 0.044, 0.01], '26282d', [0.065, 0.43, 0])])]), tube([[-0.07, 0.32, 0.018], [0, 0.295, 0.02], [0.07, 0.32, 0.018]], [0.009, 0.009], '2d5a1c'), cut([[-0.15, 0], [-0.09, 0.07], [0, 0.11], [0.09, 0.07], [0.15, 0]], 0.036, '26282d', [0, 0.45, 0], { e: 0.008 }), dot(0.022, 'ffffff', 0, 0.495, 0.02)];
  const rabbit = [...ears('f7d02c', 0.12, 0.034, 0.05, 0.52, 10), ...ears('f49ab0', 0.08, 0.016, 0.05, 0.52, 10).map((p) => ({ ...p, at: [p.at[0], p.at[1], 0.006] })), ...eye(-0.04, 0.37), ...eye(0.04, 0.37), dot(0.014, 'e2506a', 0, 0.335, 0.022), box([0.17, 0.12, 0.05, 0.02], 'd8303c', [0, 0.17, 0])];
  const spots = Array.from({ length: 18 }, (_, i) => { const t = i / 17; return [-0.98 + t * 1.96, 0.34 * Math.sin(t * Math.PI * 2.1)]; });
  const tint = ['f2443c', 'f7c92c', '3fa9e0', '6cbf3f', 'c58be0'];
  const pip = (n, c) => [[], [[0, 0]], [[-1, 1], [1, -1]], [[-1, 1], [0, 0], [1, -1]]][n].map(([a, b]) => dot(0.022, c, a * 0.04, b * 0.04, 0.001));
  return { parts: [
    ...carton(1.36, 1.36, 0.36, 'f9a12c', '6fc0e0', [0, 0, -0.86], 0, [
      // The race over the whole front: a winding path of coloured rounds, up to the chequered line.
      box([1.34, 0.2, 0.02, 0.006], 'ffffff', [0, 1.24, 0]), ...Array.from({ length: 24 }, (_, i) => i).filter((i) => (i + Math.floor(i / 12)) % 2).map((i) => cut(rect(0.11, 0.095, 0.004), 0.01, '26282d', [-0.6105 + (i % 12) * 0.111, i < 12 ? 1.289 : 1.191, 0.009], { e: 0.001 })),
      ...[[-0.45, 0.62], [-0.22, 0.6], [0, 0.62], [0.22, 0.6], [0.44, 0.65], [0.5, 0.83], [0.32, 0.96], [0.1, 0.92], [-0.12, 0.96], [-0.34, 0.92]].map(([x, y], i) => cut(oval(0.085, 0.072, 22), 0.024, ['f2443c', 'fbe04a', '3fa9e0', '6cbf3f', 'c58be0'][i % 5], [x, y, 0.002], { e: 0.006 })),
      ...[['6cbf3f', -0.56, 0.8], ['f49ab0', 0.57, 1.04], ['3fa9e0', -0.2, 0.3], ['d8303c', 0.56, 0.36], ['c58be0', 0.52, 0.16], ['fbe04a', -0.5, 0.18]].map(([c, x, y], i) => cut(star(0.08, 0.045, 4 + (i % 4)), 0.02, c, [x, y, 0.0], { e: 0.004 }))]),
    box([2.3, 0.03, 0.96, 0.02], 'f7dca0', [0, 0.015, -0.06]), ...spots.map(([x, z], i) => cut(oval(0.062, 0.062, 22), 0.012, i === 0 ? '26282d' : i === 17 ? 'ffffff' : tint[i % 5], [x, 0.034, -0.06 + z], { r: DOWN, e: 0.003 })),
    // The finish line's chequers.
    ...Array.from({ length: 10 }, (_, i) => cut(rect(0.045, 0.045, 0.002), 0.01, i % 2 ? '26282d' : 'ffffff', [1.08, 0.034, -0.27 + i * 0.045], { r: DOWN, e: 0.001 })),
    ...racer('d8303c', cat, -0.84, -0.3, 12), ...racer('4f9fd4', robo, -0.5, 0.12, -6), ...racer('2f343d', penguin, -0.12, 0.16, 8), ...racer('c58be0', fairy, 0.2, -0.3, -8), ...racer('6fbf3a', frog, 0.52, 0.06, 6), ...racer('f7d02c', rabbit, 0.88, 0.14, -10),
    ...[[-0.72, 0.62, 14], [-0.5, 0.72, -20], [-0.3, 0.6, 34], [-0.12, 0.76, 8]].flatMap(([x, z, r], i) => cube(0.16, [pip(1 + (i % 3), 'ffffff'), pip(3 - (i % 3), 'ffffff'), pip(2, 'ffffff')], [x, 0, z], r, tint[i], 0.03)),
    ...lie(card(0.46, 0.64, 'ffffff', 'f9a12c', [flat(star(0.15, 0.085, 7), 'd8303c', 0, 0), ...tint.slice(0, 4).map((c, i) => dot(0.034, i ? c : 'ffffff', i % 2 ? 0.14 : -0.14, i < 2 ? 0.23 : -0.23))], 0.024), 0.4, 0.74, -12), ...pile(0.46, 0.64, 0.14, 'fbf6ea', 'd8303c', [0.9, 0, 0.76], 8),
  ], view: [-0.4, 0.48] };
};

/* One More?: the talking game master, a white cross with four big coloured buttons. */
const onemore = () => {
  const R = 0.62, arms = [[0, -1, 'e0482c', 'Press red'], [1, 0, '2fa4d8', 'Press blue'], [0, 1, 'd8ac26', 'Press yellow'], [-1, 0, '7a3f86', 'Press purple']];
  const shell = 'eef0f3';
  // The outline: four lobes joined by waists.
  const o = Array.from({ length: 72 }, (_, i) => { const a = i * 5 * RAD, k = Math.abs(Math.cos(2 * a)); const r = 0.5 + 0.56 * k ** 1.15; return [+(r * Math.cos(a)).toFixed(4), +(r * Math.sin(a)).toFixed(4)]; });
  return { parts: [
    cut(o.map(([x, y]) => [x * 0.985, y * 0.985]), 0.12, 'c3c8d0', [0, 0.07, 0], { r: DOWN, o: 1, e: 0.03 }), cut(o, 0.12, shell, [0, 0.16, 0], { r: DOWN, o: 1, e: 0.05, f: 'gloss' }),
    ...arms.flatMap(([x, z, c], i) => [cyl([0.4, 0.41, 0.12, 0.035], shell, [x * R, 0.2, z * R], { f: 'gloss' }), cyl([0.35, 0.35, 0.02, 0.004], '3a3d44', [x * R, 0.257, z * R]), { ...turn([[0, 0], [0.335, 0, 0.01], [0.335, 0.05, 0.03], [0.2, 0.095, 0.08], [0, 0.105]], c, [x * R, 0.25, z * R], { f: 'gloss' }), j: i }]),
    // The hub: an orange ring with studs, a pale key split by a zigzag.
    cyl([0.3, 0.32, 0.12, 0.03], 'e8902c', [0, 0.24, 0], { f: 'gloss' }), ...Array.from({ length: 12 }, (_, i) => cyl([0.018, 0.018, 0.02, 0.006], 'b5641a', [Math.cos(i * 30 * RAD) * 0.262, 0.302, Math.sin(i * 30 * RAD) * 0.262])),
    { ...cyl([0.215, 0.22, 0.05, 0.016], 'e6e8ec', [0, 0.31, 0], { f: 'gloss' }), j: 4 }, { ...tube([[-0.1, 0.338, 0.17], [-0.015, 0.338, 0.05], [0.015, 0.338, -0.05], [0.1, 0.338, -0.17]].map(([x, y, z]) => [x, y, z]), [0.01, 0.01], '9aa0aa'), j: 4 },
    // Where the voice comes out.
    ...[45, 135, 225, 315].map((a) => cyl([0.02, 0.02, 0.014, 0.004], '6a707a', [Math.cos(a * RAD) * 0.4, 0.22, Math.sin(a * RAD) * 0.4])),
  ], joints: [...arms.map(([, , , label]) => ({ label, to: [0, -0.035, 0], press: 1 })), { label: 'Press the middle key', to: [0, -0.02, 0], press: 1 }], view: [-0.35, 0.75] };
};

/* Turbo Trivia: a red frame, four turbine buttons at the corners, a black fan round the red master key. */
const turbo = () => {
  const at = [[-1, -1, '2f9fe4', 'Hit blue'], [1, -1, 'f0802a', 'Hit orange'], [-1, 1, 'f5cf22', 'Hit yellow'], [1, 1, '45b93c', 'Hit green']], R = 0.56;
  const o = Array.from({ length: 72 }, (_, i) => { const a = i * 5 * RAD, k = Math.abs(Math.sin(2 * a)); const r = 0.62 + 0.5 * k ** 1.4; return [+(r * Math.cos(a)).toFixed(4), +(r * Math.sin(a)).toFixed(4)]; });
  const blades = (x, z, y, r0, r1, n, c, drop) => Array.from({ length: n }, (_, i) => { const a = (i * 360 / n) * RAD, b = a + 0.34; return tube([[x + Math.cos(a) * r0, y, z + Math.sin(a) * r0], [x + Math.cos(b) * r1, y - drop, z + Math.sin(b) * r1]], [0.014, 0.024], c, { f: 'gloss' }); });
  return { parts: [
    cut(o.map(([x, y]) => [x * 0.98, y * 0.98]), 0.12, '26282d', [0, 0.07, 0], { r: DOWN, o: 1, e: 0.03 }), cut(o, 0.13, 'c4242a', [0, 0.17, 0], { r: DOWN, o: 1, e: 0.05, f: 'gloss' }),
    ...at.flatMap(([a, b, c], i) => { const x = a * R, z = b * R; return [cyl([0.37, 0.39, 0.1, 0.03], 'a81c24', [x, 0.22, z], { f: 'gloss' }), ...[turn([[0, 0], [0.315, 0, 0.01], [0.315, 0.03, 0.02], [0.1, 0.12, 0.03], [0, 0.125]], c, [x, 0.26, z], { f: 'gloss' }), ...blades(x, z, 0.375, 0.1, 0.285, 14, c, 0.072), blob([0.075, 0.045, 0.075], c, [x, 0.39, z], { f: 'gloss' })].map((p) => ({ ...p, j: i }))]; }),
    cyl([0.36, 0.4, 0.1, 0.03], '2a2c31', [0, 0.26, 0], { f: 'satin' }), ...blades(0, 0, 0.315, 0.24, 0.375, 20, '4a4d55', 0.02),
    ...[cyl([0.215, 0.225, 0.09, 0.03], 'e0262c', [0, 0.335, 0], { f: 'gloss' }), ...[45, 135, 225, 315].map((a) => tube([[Math.cos(a * RAD) * 0.08, 0.381, Math.sin(a * RAD) * 0.08], [Math.cos(a * RAD) * 0.17, 0.379, Math.sin(a * RAD) * 0.17]], [0.012, 0.018], 'a81c24', { f: 'gloss' }))].map((p) => ({ ...p, j: 4 })),
    // Speaker slots on the front.
    ...[-0.08, -0.04, 0, 0.04, 0.08].map((x) => box([0.016, 0.05, 0.02, 0.006], '26282d', [x, 0.17, 0.612])),
  ], joints: [...at.map(([, , , label]) => ({ label, to: [0, -0.03, 0], press: 1 })), { label: 'Hit the master key', to: [0, -0.025, 0], press: 1 }], view: [-0.35, 0.72] };
};

/* The two ornament tins. */
/** A round tin standing on its edge, domed both sides, a ribbon at the top; `on` is laid on its front. */
const tin = (rim, face, band, ribbon, on, at, yaw) => pose([
  cyl([0.62, 0.62, 0.34, 0.03], rim, [0, 0.62, 0], { r: FACE, f: 'gloss' }), cyl([0.632, 0.632, 0.1, 0.02], band, [0, 0.62, 0], { r: FACE, f: 'gloss' }),
  ...[0, 180].map((r) => turn([[0.62, 0.14], [0.62, 0.17, 0.01], [0.57, 0.208, 0.03], [0.3, 0.216, 0.1], [0, 0.217]], rim, [0, 0.62, 0], { r: degrees(quat([0, r, 0]).multiply(quat(FACE))), f: 'gloss' })),
  ...[0, 180].flatMap((r) => pose([cyl([0.5, 0.54, 0.02, 0.004], face, [0, 0, 0.226], { r: FACE, f: 'gloss' }), ...(r ? [] : on)], [0, 0.62, 0], [0, r, 0])),
  cyl([0.03, 0.03, 0.03, 0.006], 'c9ced6', [0, 1.245, 0], { f: 'metal' }),
  tube([[0, 1.25, 0], [-0.09, 1.38, 0.01], [-0.11, 1.56, 0.0], [0, 1.66, -0.01], [0.11, 1.56, 0], [0.09, 1.38, -0.01], [0, 1.25, 0]], [0.045, 0.045], ribbon, { w: 0.18, f: 'gloss' }),
], at, [0, yaw, 0]);
const disc = (r, c, on, x, z, y = 0, wood = 'e8dcc6', h = 0.07) => [cyl([r, r, h, 0.01], wood, [x, h / 2 + y, z], { f: 'matte' }), cyl([r * 0.985, r * 0.985, 0.012, 0.003], c, [x, h + y, z]), ...pose(on, [x, h + 0.004 + y, z], [-90, 0, 0])];
const wear = {
  hat: (c, d) => [cut([[-0.09, -0.02], [-0.07, 0.06], [0, 0.1], [0.07, 0.06], [0.09, -0.02]], 0.02, c, [0, 0, 0.008], { o: 1, e: 0.006 }), box([0.2, 0.05, 0.024, 0.012], d, [0, -0.045, 0.008]), blob([0.028, 0.028, 0.016], 'f7d14a', [0, 0.11, 0.01])],
  mitten: (c, d) => [cut([[-0.055, -0.06], [0.05, -0.06], [0.055, 0.02], [0.1, 0.05], [0.09, 0.085], [0.05, 0.07], [0.03, 0.1], [-0.04, 0.1], [-0.065, 0.03]], 0.02, c, [0, 0, 0.008], { o: 1, e: 0.006 }), box([0.13, 0.04, 0.024, 0.012], d, [-0.003, -0.08, 0.008])],
  boot: (c, d) => [cut([[-0.06, 0.09], [0.03, 0.09], [0.03, -0.02], [0.1, -0.05], [0.1, -0.09], [-0.06, -0.09]], 0.022, c, [0, 0, 0.008], { e: 0.006 }), box([0.115, 0.03, 0.026, 0.01], d, [-0.015, 0.085, 0.008])],
  scarf: (c, d) => [box([0.18, 0.05, 0.02, 0.016], c, [0, 0.04, 0.008]), box([0.06, 0.13, 0.022, 0.012], c, [0.04, -0.04, 0.009]), ...[0.02, -0.04].map((y) => box([0.062, 0.02, 0.026, 0.004], d, [0.04, y, 0.009]))],
};
const snowday = () => {
  const big = (k, sky, hat, scarf, x, z) => disc(0.3, sky, [...wear.hat(hat, 'ffffff').map((p) => ({ ...p, ...(p.s === 'cut' ? { p: p.p.map((q) => q.map((v) => v * 1.7)) } : { p: p.p.map((v, i) => (i < 2 ? v * 1.7 : v)) }), at: [p.at[0], p.at[1] * 1.7 + 0.05, p.at[2]] })), box([0.4, 0.08, 0.024, 0.03], scarf, [0, -0.12, 0.008]), box([0.08, 0.13, 0.026, 0.014], scarf, [0.1, -0.18, 0.009])], x, z, 0, sky, 0.09);
  return { parts: [
    ...tin('eef3f8', '7cc4ea', 'a8693a', 'f0c82c', [
      cyl([0.12, 0.12, 0.02, 0.004], 'fbe7a0', [-0.2, 0.24, 0.232], { r: FACE }), cut([[-0.49, -0.02], [-0.25, 0.1], [0, 0.0], [0.25, 0.12], [0.49, 0.0], [0.4, -0.3], [0.15, -0.48], [-0.15, -0.48], [-0.4, -0.3]], 0.024, 'f4f8fb', [0, -0.02, 0.234], { o: 1, e: 0.006 }),
      ...[[-0.3, 0.12, 1], [0.32, 0.12, 1.2], [0.18, 0.1, 0.8]].flatMap(([x, y, k]) => [0, 0.08].map((d) => cut([[-0.08 * k, 0], [0.08 * k, 0], [0, 0.15 * k]], 0.02, '2f7a5c', [x, y + d * k, 0.246], { e: 0.004 }))),
      // A snowman, and the round studs pressed into the lid.
      blob([0.12, 0.11, 0.03], 'ffffff', [0.0, -0.22, 0.25]), blob([0.085, 0.08, 0.03], 'ffffff', [0.0, -0.06, 0.25]), box([0.13, 0.035, 0.04, 0.012], 'd8433a', [0, -0.125, 0.262]), box([0.11, 0.07, 0.04, 0.01], '5a6470', [0, 0.03, 0.25]), box([0.17, 0.018, 0.044, 0.006], '5a6470', [0, 0.0, 0.25]), ...[-0.028, 0.028].map((x) => blob([0.01, 0.012, 0.008], '17181c', [x, -0.05, 0.281])), tube([[0, -0.07, 0.275], [0.045, -0.078, 0.29]], [0.012, 0.004], 'f28a2c'),
      ...[[-0.32, -0.12], [0.3, -0.16], [-0.16, -0.36], [0.2, -0.36], [0.02, 0.36], [0.4, 0.06]].map(([x, y]) => blob([0.045, 0.045, 0.022], 'ffffff', [x, y, 0.238], { f: 'gloss' })),
    ], [-0.3, 0, -0.35], 8),
    ...big('a', '5fb4d0', 'c8303a', 'e6e04a', -0.62, 0.42), ...big('b', 'e02f8e', 'b08050', '8a3428', 0.52, 0.12),
    ...disc(0.13, '8fcbe6', wear.hat('c8303a', 'f4b8c4'), -0.18, 0.3), ...disc(0.13, '8fcbe6', wear.mitten('c8303a', 'ffffff'), -0.12, 0.6), ...disc(0.13, '8fcbe6', wear.boot('c8303a', 'ffffff'), -0.4, 0.8),
    ...disc(0.13, 'e02f8e', wear.mitten('7a3a26', 'f4ead8'), 0.94, 0.34), ...disc(0.13, 'e02f8e', wear.scarf('b06a3a', '5a2418'), 0.78, 0.6),
    // Snowballs to flick, one of them yellow.
    ...[[0.2, 0.56, '9cc8ee', 'eef6fc'], [0.42, 0.74, '9cc8ee', 'eef6fc'], [0.12, 0.86, 'c99a1c', 'f7dc4a']].flatMap(([x, z, a, b]) => [cyl([0.1, 0.1, 0.08, 0.012], b === 'f7dc4a' ? 'e8c21c' : 'e8dcc6', [x, 0.04, z], { f: 'matte' }), cyl([0.098, 0.098, 0.012, 0.003], a, [x, 0.08, z]), blob([0.075, 0.012, 0.075], b, [x + 0.008, 0.085, z + 0.008])]),
  ], view: [-0.35, 0.36] };
};
const wrapbattle = () => {
  const icon = {
    brush: [box([0.026, 0.1, 0.012, 0.006], '4a7f96', [0.03, 0.04, 0], { r: [0, 0, -40] }), blob([0.028, 0.04, 0.01], '4fb0e0', [-0.03, -0.035, 0], { r: [0, 0, -40] })],
    saw: [cut([[-0.02, 0.03], [0.1, 0.04], [0.1, 0.01], [0.075, -0.012], [0.055, 0.004], [0.035, -0.02], [0.015, -0.004], [-0.02, -0.03]], 0.012, 'f08a98', [0, 0, 0], { e: 0.002 }), ring([0.03, 0.014], 'e2384c', [-0.045, -0.005, 0])],
    gift: [box([0.12, 0.12, 0.012, 0.006], '3f8f4c', [0, -0.01, 0]), box([0.026, 0.12, 0.018, 0.004], 'b8323a', [0, -0.01, 0]), box([0.13, 0.024, 0.018, 0.004], 'b8323a', [0, 0.02, 0]), ...[-0.025, 0.025].map((x) => ring([0.018, 0.008], 'b8323a', [x, 0.066, 0.002]))],
    hammer: [box([0.024, 0.13, 0.012, 0.006], '4c9a34', [0.01, -0.02, 0], { r: [0, 0, 40] }), box([0.09, 0.036, 0.016, 0.008], 'aab2ba', [-0.03, 0.045, 0], { r: [0, 0, 40] })],
    spool: [box([0.075, 0.08, 0.014, 0.01], 'f2b52c', [0, 0, 0]), ...[-0.05, 0.05].map((y) => box([0.11, 0.024, 0.018, 0.01], 'c9782c', [0, y, 0]))],
  };
  const I = Object.values(icon), die6 = (k, x, z, r, y = 0) => cube(0.28, [I[k % 5], I[(k + 1) % 5], I[(k + 2) % 5], I[(k + 3) % 5], I[(k + 4) % 5]].map((l) => l.map((p) => ({ ...p, at: [p.at[0], p.at[1], p.at[2] + 0.004] }))), [x, y, z], r, 'f6f2f0', 0.045);
  const oct = (k) => [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((a) => [+(k * Math.cos(a * RAD)).toFixed(4), +(k * Math.sin(a * RAD)).toFixed(4)]);
  const gift = [cut(oct(0.42), T, 'e9e2cf', [0, 0, 0], { e: 0.003 }), cut(oct(0.4), 0.008, 'f6e6a8', [0, 0, 0.0075], { e: 0.001 }), ...[24, -66].map((r) => bar(0.72, 0.034, 'd97a4a', 0, 0.03, UP, { r: [0, 0, r] })),
    ...[-1, 1].map((s) => tube([[0, 0.04, 0.022], [s * 0.13, 0.17, 0.022], [s * 0.19, 0.08, 0.022], [0, 0.03, 0.022]], [0.015, 0.015], 'e2a04a', { w: 0.6 })), pad(0.1, 0.1, 0.03, '1f7a54', 0.01, -0.14, 0.022, { f: 'gloss' }), flat(star(0.05, 0.022), 'f2c43a', 0.01, -0.14, { at: [0.01, -0.14, 0.038] }),
    ...[[-0.27, 0.16], [0.27, -0.16], [-0.2, -0.24], [0.22, 0.26]].flatMap(([x, y]) => [flat(oval(0.022, 0.05, 8), '3f8f4c', x, y, { r: [0, 0, 40] }), dot(0.018, 'c8303a', x + 0.045, y + 0.02), dot(0.018, 'c8303a', x + 0.02, y + 0.05)])];
  const bench = [cut(oct(0.42), T, 'e9e2cf', [0, 0, 0], { e: 0.003 }), cut(oct(0.4), 0.008, 'a85a34', [0, 0, 0.0075], { e: 0.001 }), ...[-0.18, 0, 0.18].map((y) => bar(0.68, 0.008, '8a4526', 0, y)), box([0.24, 0.13, 0.04, 0.02], 'e889a8', [0.0, -0.04, 0.026]), box([0.24, 0.12, 0.03, 0.02], 'd8678e', [0.0, 0.09, 0.022]), ring([0.02, 0.006], 'f2c43a', [0, 0.09, 0.042], { f: 'metal' }), box([0.03, 0.04, 0.046, 0.006], 'f2c43a', [0, -0.02, 0.026], { f: 'metal' })];
  const flake = (x, y, k) => [0, 60, 120].map((r) => box([0.1 * k, 0.012, 0.012, 0.003], 'f2c43a', [x, y, 0.236], { r: [0, 0, r] }));
  const torn = Array.from({ length: 22 }, (_, i) => { const a = i * 16.36 * RAD, k = i % 2 ? 0.36 : 0.455 + (i % 3) * 0.015; return [+(k * Math.cos(a)).toFixed(4), +(k * Math.sin(a)).toFixed(4)]; });
  return { parts: [
    ...tin('c8202c', 'c8202c', '5f9a3c', '1f9a4a', [cut(torn, 0.02, 'fbfaf6', [0, 0, 0.236], { e: 0.004 }), cyl([0.33, 0.33, 0.024, 0.004], 'b58a48', [0, 0, 0.24], { r: FACE }), ...[[-0.4, 0.27, 1], [0.41, 0.24, 1], [0.0, -0.485, 0.8]].flatMap((f) => flake(...f)),
      // A wrapped present in the tear.
      box([0.34, 0.3, 0.07, 0.02], '2f8f4c', [0, -0.06, 0.262]), box([0.07, 0.3, 0.08, 0.012], 'f2c43a', [0, -0.06, 0.262]), box([0.36, 0.06, 0.08, 0.012], 'f2c43a', [0, 0.0, 0.262]), ...[-1, 1].map((s) => tube([[0, 0.1, 0.27], [s * 0.1, 0.2, 0.27], [s * 0.15, 0.13, 0.27], [0, 0.1, 0.27]], [0.02, 0.02], 'f2c43a', { w: 0.6 }))], [-0.32, 0, -0.4], 8),
    ...die6(0, 0.44, 0.06, 18), ...die6(1, 0.86, 0.12, -24), ...die6(3, 0.62, 0.1, 34, 0.28), ...die6(2, 0.62, 0.5, 6),
    ...lie(gift, -0.76, 0.52, 14), ...lie(bench, 0.0, 0.68, -8), ...lie(gift, -0.46, 1.2, -20),
  ], view: [-0.35, 0.4] };
};

/* Accessories by Ultra PRO */

/**
 * An Alcove box: a tray open at the top with a thumb notch in two walls, inside a cover of three panels
 * hinged along the foot: up one side, over the top, down the other. The end panel faces +z.
 */
const TH = 0.034;
const tray = ({ w, h, d, c, f, lining, stitch }) => {
  const n = 0.13, deep = h * 0.42, wall = (x) => {
    const o = [[-d / 2 + 0.02, 0], [d / 2 - 0.02, 0], [d / 2 - 0.02, h], [n, h], ...Array.from({ length: 9 }, (_, i) => [n * Math.cos(i * 22.5 * RAD), h - deep - n * Math.sin(i * 22.5 * RAD)]), [-n, h], [-d / 2 + 0.02, h]];
    return [cut(o, TH, c, [x, 0, 0], { r: [0, 90, 0], e: 0, f }), cut(o.map(([a, b]) => [a * 0.985, b * 0.985 + 0.004]), 0.01, lining, [x - Math.sign(x) * (TH / 2 + 0.002), 0, 0], { r: [0, 90, 0], e: 0, f: 'cloth' })];
  };
  const end = (z) => [box([w - 0.02, h, TH, 0.012], c, [0, h / 2, z], { f }), box([w - 0.06, h - 0.03, 0.01, 0.003], lining, [0, h / 2, z - Math.sign(z) * (TH / 2 + 0.002)], { f: 'cloth' }), ...line4(w - 0.09, h - 0.07, stitch, [0, h / 2, z + Math.sign(z) * (TH / 2 + 0.001)])];
  return [
    box([w, TH, d - 0.03, 0.01], c, [0, TH / 2, 0], { f }), box([w - 0.06, 0.01, d - 0.08, 0.003], lining, [0, TH + 0.002, 0], { f: 'cloth' }), ...wall(w / 2 - TH / 2), ...wall(-w / 2 + TH / 2), ...end(d / 2 - 0.03), ...end(-d / 2 + 0.03),
    // The deck inside.
    box([w - 0.16, h * 0.86, d * 0.72, 0.012], 'efece4', [0, TH + h * 0.43, 0], { f: 'matte' }), ...[-0.24, -0.12, 0, 0.12, 0.24].map((k) => box([0.006, h * 0.864, d * 0.722, 0.002], 'b3ad9f', [k * w, TH + h * 0.432, 0], { f: 'matte' })),
  ];
};
/** Four thin sewn lines round a panel facing z. */
const line4 = (w, h, c, [x, y, z]) => [[0, h / 2, w, 0.008], [0, -h / 2, w, 0.008], [w / 2, 0, 0.008, h], [-w / 2, 0, 0.008, h]].map(([a, b, p, q]) => box([p, q, 0.006, 0.002], c, [x + a, y + b, z], { f: 'matte' }));
/** A panel of the cover from one point to the next (x, y), its lining on the left of that way. */
const flap = ([x0, y0], [x1, y1], d, c, f, lining, stitch) => {
  const L = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0) / RAD;
  return pose([box([L + 0.012, TH, d, 0.014], c, [0, TH / 2 + 0.004, 0], { f }), box([L - 0.03, 0.012, d - 0.04, 0.004], lining, [0, 0.001, 0], { f: 'cloth' }), ...line4(L - 0.06, d - 0.06, stitch, [0, 0, TH + 0.004]).map((p) => ({ ...p, at: [p.at[0], TH + 0.004, p.at[1]], p: [p.p[0], 0.006, p.p[1], 0.002] }))], [(x0 + x1) / 2, (y0 + y1) / 2, 0], [0, 0, a]);
};
const alcove = (o) => {
  const { w, h, d, c, f = 'satin', lining = '1b1c20', stitch, how = 'shut', extra = () => [] } = o, a = w / 2 + 0.004, H1 = h + 0.006;
  const base = tray(o), F = (p, q) => flap(p, q, d, c, f, lining, stitch);
  if (how === 'shut') return {
    parts: [...base, ...F([-a, 0], [-a, H1]), ...j(0, [
      // Over the top and down the far side, in one bent piece.
      cut(rounded([[-a - TH, H1], [a, H1], [a, 0.002], [a + TH, 0.002], [a + TH, H1 + TH, 0.055], [-a - TH, H1 + TH, 0.028]]), d, c, [0, 0, 0], { e: 0.008, f }),
      ...[1, -1].flatMap((s) => [box([w - 0.06, 0.006, 0.008, 0.002], stitch, [0, H1 + TH + 0.001, s * (d / 2 - 0.045)]), box([0.006, h - 0.1, 0.008, 0.002], stitch, [a + TH + 0.001, h / 2, s * (d / 2 - 0.045)])]), box([0.006, 0.008, d - 0.09, 0.002], stitch, [a + TH + 0.001, 0.05, 0]), box([0.012, h - 0.05, d - 0.05, 0.004], lining, [a + 0.0, h / 2, 0], { f: 'cloth' }), ...extra(a + TH, H1 + TH)])],
    joints: [{ label: 'Open the lid', at: [-a - TH / 2, H1, 0], axis: [0, 0, 1], by: 128 }], view: [-0.62, 0.3],
  };
  // Thrown right open: over the back wall, down to the table and out along it, the lining up.
  if (how === 'flat') { const out = Math.sqrt(w * w - (H1 - TH) ** 2), x = -a - TH - out; return { parts: [...base, ...F([-a, 0], [-a, H1]), ...F([-a - TH, H1 + TH], [x, TH + 0.008]), ...F([x - 0.01, TH + 0.008], [x - h, TH + 0.008])], view: [-0.62, 0.4] }; }
  // Half open, the way a hand leaves it: the cover leans out, its last panel resting on the far wall.
  const { lean: A, rise: B } = o, p1 = [-a - h * Math.sin(A * RAD), h * Math.cos(A * RAD)], p2 = [p1[0] + w * Math.cos(B * RAD), p1[1] + w * Math.sin(B * RAD)], to = [a - 0.01, H1 + 0.004], k = h / Math.hypot(to[0] - p2[0], to[1] - p2[1]);
  return { parts: [...base, ...F([-a, 0.004], p1), ...F(p1, p2), ...F(p2, [p2[0] + (to[0] - p2[0]) * k, p2[1] + (to[1] - p2[1]) * k])], view: [-0.62, 0.28] };
};
const FLIP = { w: 0.9, h: 1.14, d: 1.0 }, EDGE = { w: 0.98, h: 0.86, d: 1.1 };

/** The Great Wave as low relief in a w by h panel: cream sky, the far mountain, the great claw of the sea, boats. */
const wave = (w, h, z = 0) => {
  const P = (l) => l.map(([x, y]) => [+(x * w).toFixed(4), +(y * h).toFixed(4)]), at = (n) => [0, 0, z + n];
  const deep = '1f3f73', mid = '3f74ae', pale = '9cc3da', foam = 'f3efe2';
  const crest = [[-0.5, 0.1], [-0.42, 0.3], [-0.28, 0.42], [-0.1, 0.4], [0.02, 0.27], [0.03, 0.13], [-0.03, 0.2], [-0.09, 0.14], [-0.13, 0.22], [-0.2, 0.17], [-0.24, 0.04], [-0.2, -0.12], [-0.05, -0.24], [0.14, -0.28], [0.1, -0.5], [-0.5, -0.5]];
  return [
    cut(P([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]), 0.012, 'e8d9b8', at(0), { e: 0.001 }), cut(P([[-0.5, 0.2], [0.5, 0.12], [0.5, -0.3], [-0.5, -0.3]]), 0.012, 'd3c7ac', at(0.004), { e: 0.001 }),
    cut(P([[0.02, -0.18], [0.17, -0.02], [0.21, -0.02], [0.38, -0.18]]), 0.014, '4a6a92', at(0.008), { e: 0.002 }), cut(P([[0.115, -0.08], [0.17, -0.02], [0.21, -0.02], [0.27, -0.08], [0.22, -0.065], [0.19, -0.09], [0.16, -0.06]]), 0.014, foam, at(0.013), { e: 0.002 }),
    // The swell on the right and the trough.
    cut(P([[-0.1, -0.3], [0.1, -0.28], [0.28, -0.16], [0.4, -0.08], [0.5, -0.06], [0.5, -0.5], [-0.1, -0.5]]), 0.018, mid, at(0.014), { e: 0.004 }), cut(P([[0.2, -0.24], [0.36, -0.12], [0.5, -0.1], [0.5, -0.18], [0.36, -0.2], [0.24, -0.3]]), 0.016, pale, at(0.022), { e: 0.003 }), cut(P([[0.02, -0.5], [0.1, -0.36], [0.3, -0.32], [0.5, -0.34], [0.5, -0.5]]), 0.018, deep, at(0.022), { e: 0.004 }),
    // A fishing boat across the trough.
    cut(P([[0.06, -0.27], [0.18, -0.33], [0.36, -0.31], [0.46, -0.23], [0.34, -0.28], [0.18, -0.29]]), 0.018, 'd9b06a', at(0.034), { e: 0.004 }),
    // The great wave.
    cut(P(crest), 0.034, deep, at(0.026), { e: 0.008 }),
    ...[[[-0.44, -0.02], [-0.38, 0.2], [-0.26, 0.32], [-0.12, 0.31]], [[-0.4, -0.16], [-0.34, 0.08], [-0.27, 0.2], [-0.2, 0.24]], [[-0.36, -0.36], [-0.3, -0.12], [-0.27, 0.04]], [[-0.27, -0.44], [-0.2, -0.28], [-0.06, -0.33], [0.06, -0.36]]].map((l, i) => tube(P(l).map(([x, y]) => [x, y, z + 0.043]), [0.016, 0.009], i % 2 ? pale : mid, { w: 0.5 })),
    // Foam along the crest, breaking into claws.
    tube(P([[-0.455, 0.12], [-0.415, 0.31], [-0.28, 0.43], [-0.1, 0.41], [0.02, 0.29], [0.04, 0.15]]).map(([x, y]) => [x, y, z + 0.042]), [0.018, 0.026], foam, { w: 0.6, f: 'matte' }),
    ...[[0.045, 0.13, -78], [0.0, 0.2, -110], [-0.05, 0.17, -96], [-0.1, 0.17, -112], [-0.15, 0.21, -100], [-0.2, 0.19, -120], [0.07, 0.22, -40], [0.06, 0.3, -12]].map(([x, y, r]) => cut([[-0.02, 0.016], [0.02, 0.018], [0.062, 0.0], [0.03, -0.004], [0.04, -0.022], [0.0, -0.014], [-0.02, -0.016]], 0.018, foam, [x * w, y * h, z + 0.046], { r: [0, 0, r], e: 0.004 })),
    ...[[0.12, 0.2], [0.09, 0.08], [0.14, 0.32], [0.17, 0.12], [0.05, 0.03], [-0.02, 0.05]].map(([x, y]) => cyl([0.009, 0.009, 0.012, 0.002], foam, [x * w, y * h, z + 0.012], { r: FACE })),
  ];
};
const waveBox = () => {
  const s = alcove({ ...EDGE, c: '24487c', lining: '1b1c20', stitch: '15294a', extra: (x) => pose(wave(EDGE.d - 0.13, EDGE.h - 0.12), [x + 0.004, EDGE.h / 2 + 0.012, 0], [0, 90, 0]) });
  // Turned so that the picture faces front; the end panels carry a cream sky and the sea.
  const swell = (wide, y, k, turn) => [...Array.from({ length: 25 }, (_, i) => { const x = i / 24 - 0.5; return [+(x * wide).toFixed(4), +(y + k * Math.sin(x * 9 + turn) + k * 0.5 * Math.sin(x * 17 + turn * 2)).toFixed(4)]; }), [wide / 2, 0.06], [-wide / 2, 0.06]].reverse();
  const sea = (wide) => [box([wide, EDGE.h - 0.14, 0.008, 0.002], 'e8d9b8', [0, EDGE.h / 2, 0]), ...[[0.5, 0.075, 0, '3f74ae'], [0.42, 0.06, 1.1, 'f3efe2'], [0.395, 0.06, 1.1, '24487c'], [0.27, 0.04, 2.6, '9cc3da'], [0.25, 0.04, 2.6, '1f3f73']].map(([y, k, t, c], i) => cut(swell(wide, y, k, t), 0.01, c, [0, 0, 0.002 + i * 0.004], { e: 0.002 }))];
  const ends = [...[1, -1].flatMap((k) => pose(sea(EDGE.w - 0.14), [0, 0, k * (EDGE.d / 2 - 0.03 + TH / 2 + 0.002)], [0, k > 0 ? 0 : 180, 0])), ...pose(sea(EDGE.d - 0.13), [-EDGE.w / 2 - 0.004 - TH - 0.006, 0, 0], [0, -90, 0])];
  const [lid] = s.joints;
  return { parts: pose([...s.parts, ...ends], [0, 0, 0], [0, -90, 0]), joints: [{ ...lid, at: [0, lid.at[1], lid.at[0]], axis: [-1, 0, 0] }], view: [-0.5, 0.24] };
};
/** A picture for a plain playing card: evening hills under a sun. */
const view = (w, h, z, y = 0) => {
  const P = (l) => l.map(([a, b]) => [+(a * w).toFixed(4), +(b * h).toFixed(4)]);
  return [cut(rect(w, h, 0.02), 0.006, '5f8fc4', [0, y, z], { e: 0.001 }), cut(oval(w * 0.15, w * 0.15, 24), 0.006, 'f7c93a', [w * 0.14, y + h * 0.17, z + 0.002], { e: 0.001 }), cut(P([[-0.5, -0.02], [-0.24, 0.12], [0.02, -0.04], [0.24, 0.06], [0.5, -0.06], [0.5, -0.46], [-0.5, -0.46]]), 0.006, '4f9a78', [0, y, z + 0.004], { e: 0.001 }), cut(P([[-0.5, -0.22], [-0.1, -0.14], [0.2, -0.24], [0.5, -0.16], [0.5, -0.47], [-0.5, -0.47]]), 0.006, '2f6f58', [0, y, z + 0.006], { e: 0.001 })];
};
const waveSleeves = () => {
  const w = 0.68, h = 0.94;
  // The back carries the picture; the front is a clear pocket, open at the top.
  const back = [cut(rect(w, h, 0.02), 0.012, '24487c', [0, 0, 0], { e: 0.002, f: 'gloss' }), ...wave(w - 0.03, h - 0.03, 0.006)];
  const front = [cut(rect(w, h, 0.02), 0.012, '2f5588', [0, 0, -0.012], { e: 0.002 }), cut(rect(w - 0.05, h - 0.06, 0.03), 0.012, 'f2ecdc', [0, 0.02, 0.0], { e: 0.002 }), ...view(w - 0.12, h - 0.14, 0.006, 0.02), cut(rect(w, h - 0.03, 0.02), 0.014, 'dfeaf5', [0, -0.012, 0.016], { e: 0.002, f: 'clear' })];
  return { parts: [
    ...pose([box([w, 0.36, h, 0.012], '24487c', [0, 0.18, 0], { f: 'gloss' }), ...[0.06, 0.12, 0.18, 0.24, 0.3].map((y) => box([w + 0.004, 0.005, h + 0.004, 0.001], 'a9c4dc', [0, y, 0]))], [0, 0, -0.5], [0, 0, 0]), ...lie(back, 0.0, -0.5, 0, 0.36),
    ...pose([box([w * 0.94, 0.66, 0.24, 0.012], '24487c', [0, 0.33, 0], { f: 'gloss' }), ...[-0.08, -0.03, 0.03, 0.08].map((z) => box([w * 0.94 + 0.004, 0.664, 0.005, 0.001], 'a9c4dc', [0, 0.33, z]))], [-0.76, 0, -0.32]), ...lean(back, w, h, -0.76, 0.02, 17),
    ...lean(front, w, h, 0.0, 0.18, 14), ...lie(back, 0.78, 0.0, -10), ...lie(back, 0.86, 0.3, -24, 0.052),
  ], view: [-0.3, 0.36] };
};

/** The Eclipse binder: a coloured frame round a black woven panel, an elastic strap, side-loading pages. */
const binder = () => {
  const y = 'f7e02c', w = 1.02, h = 1.72, t = 0.24, cover = (z, s) => [
    cut(rect(w, h, 0.05), 0.05, y, [0, h / 2, z], { e: 0.012, f: 'satin' }), cut(rect(w - 0.3, h - 0.34, 0.03), 0.012, '2a2c31', [0.03, h / 2, z + s * 0.025], { e: 0.003, f: 'cloth' }), ...line4(w - 0.27, h - 0.31, 'cdb51a', [0.03, h / 2, z + s * 0.0255]),
  ];
  const pocket = (py) => [box([0.7, 0.72, 0.008, 0.01], '3a3d44', [0.05, py, 0.0]), box([0.58, 0.68, 0.01, 0.02], py > 0.9 ? '5f8fc4' : 'c46a5a', [0.05, py, 0.005]), box([0.48, 0.28, 0.01, 0.01], 'efe7d2', [0.05, py + 0.13, 0.009]), box([0.48, 0.2, 0.01, 0.01], 'e2d4b0', [0.05, py - 0.18, 0.009]), box([0.7, 0.72, 0.012, 0.004], 'dfeaf5', [0.05, py, 0.017], { f: 'clear' })];
  return {
    parts: [
      ...cover(-t / 2, -1), box([0.05, h, t + 0.04, 0.022], y, [-w / 2 + 0.018, h / 2, 0], { f: 'satin' }),
      // The page block.
      box([w - 0.07, h - 0.1, t - 0.08, 0.01], '33363d', [-0.015, h / 2, -0.005], { f: 'satin' }), ...[-0.06, -0.03, 0, 0.03].map((z) => box([w - 0.064, h - 0.094, 0.006, 0.002], '6a6f79', [-0.015, h / 2, z])), ...pose([...pocket(0.42 * h - 0.28), ...pocket(0.42 * h + 0.5)], [0, 0.0, t / 2 - 0.044]),
      ...j(0, cover(t / 2, 1)),
      // The strap, held at the back.
      ...j(1, [box([0.05, h + 0.02, 0.012, 0.004], '2a2c31', [w / 2 - 0.09, h / 2, t / 2 + 0.036], { f: 'cloth' }), ...[0, 1].map((k) => box([0.05, 0.012, t + 0.09, 0.004], '2a2c31', [w / 2 - 0.09, k ? h + 0.006 : 0.0, -0.004], { f: 'cloth' })), box([0.05, h + 0.02, 0.012, 0.004], '2a2c31', [w / 2 - 0.09, h / 2, -t / 2 - 0.036], { f: 'cloth' })]),
    ],
    joints: [{ label: 'Open the cover', at: [-w / 2, 0, t / 2], axis: [0, 1, 0], by: -128 }, { label: 'Slip off the strap', to: [0.22, 0, 0] }], view: [-0.5, 0.2],
  };
};

/** The outlines, with their holes, of where a field is above zero inside a w by h panel centred on x, y: marching squares. */
const islands = (field, w, h, x0, y0, step = 0.026) => {
  const [nx, ny] = [Math.max(2, Math.round(w / step)), Math.max(2, Math.round(h / step))];
  // One more ring of points, lying on the edge but always outside, closes every outline along the edge.
  const at = (i, j) => [x0 - w / 2 + (Math.min(nx, Math.max(0, i)) * w) / nx, y0 - h / 2 + (Math.min(ny, Math.max(0, j)) * h) / ny];
  const value = (i, j) => (i < 0 || j < 0 || i > nx || j > ny ? -1e3 : field(...at(i, j)) || 1e-6);
  const next = new Map(), place = new Map();
  for (let i = -1; i <= nx; i++) for (let j = -1; j <= ny; j++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = c.map((p) => value(...p)), outs = [], ins = [];
    for (let e = 0; e < 4; e++) {
      const [a, b, p, q] = [v[e], v[(e + 1) % 4], c[e], c[(e + 1) % 4]];
      if (a > 0 === b > 0) continue;
      const key = [p, q].map(String).sort().join('|'), t = a / (a - b), [m, n] = [at(...p), at(...q)];
      place.set(key, [m[0] + (n[0] - m[0]) * t, m[1] + (n[1] - m[1]) * t]);
      (a > 0 ? outs : ins).push([e, key]);
    }
    // The inside is on the left: from where the edge walk leaves it to where it last came in.
    for (const [e, key] of outs) next.set(key, ins.sort((p, q) => ((e - p[0] + 4) % 4) - ((e - q[0] + 4) % 4))[0][1]);
  }
  const loops = [];
  while (next.size) { const loop = []; let k = next.keys().next().value; while (next.has(k)) { const n = next.get(k); next.delete(k); loop.push(place.get(k)); k = n; } loops.push(loop.map((p) => p.map((n) => +n.toFixed(3))).filter((p, i, l) => { const q = l[(i + 1) % l.length]; return p[0] !== q[0] || p[1] !== q[1]; })); }
  const area = (l) => l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
  const inside = ([x, y], l) => l.reduce((r, p, i) => { const q = l[(i + 1) % l.length]; return p[1] > y !== q[1] > y && x < ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]) + p[0] ? !r : r; }, false);
  const big = loops.filter((l) => l.length > 2 && Math.abs(area(l)) > 0.0012), sign = Math.sign(big.reduce((a, l) => (Math.abs(area(l)) > Math.abs(a) ? area(l) : a), 0));
  return big.filter((l) => area(l) * sign > 0).map((l) => ({ p: l, h: big.filter((o) => area(o) * sign < 0 && inside(o[0], l)) }));
};
/** Marble: one drifting pattern wrapped round the whole box, corners too: two depths of cloud and a dark vein. */
const marbled = (box0, c, tints) => satin({ ...box0, c, line: '26272c', on: (w, h, d, seam) => {
  const round = 2 * (w + d), turnOf = (u) => (u / round) * 2 * Math.PI;
  const drift = (u, y) => {
    const a = turnOf(u), p = a + 0.5 * Math.sin(y * 5.5 + Math.sin(2 * a)), q = y * 8.5 + 1.5 * Math.sin(p + 0.6) + 0.9 * Math.sin(2 * p - y * 3.7);
    return Math.sin(q + 1.2 * Math.sin(3 * p + y * 2.9)) + 0.45 * Math.sin(4 * p + y * 6.1 + 1.6 * Math.sin(q * 0.6)) + 0.2 * Math.sin(9 * p - y * 13 + q);
  };
  const thick = (u, y, k) => 0.17 + 0.13 * Math.sin(2 * turnOf(u) + y * 4 + k);
  const layers = [(u, y) => drift(u, y) - 0.25, (u, y) => 0.12 + thick(u, y, 2) - Math.abs(drift(u, y) - 0.95), (u, y) => thick(u, y, 0) - Math.abs(drift(u, y) - 0.42)];
  const panel = (wide, high, y, u, flat = false) => layers.flatMap((l, k) => islands((x, v) => l(flat ? u + x + v * 0.8 : u + x, flat ? h + v * 0.7 : v), wide, high, 0, y).map((o) => cut(o.p, 0.004, tints[k], [0, 0, k * 0.0018], { e: 0, f: 'satin', ...(o.h.length ? { h: o.h } : {}) })));
  const up = h - seam - 0.052, at = seam + 0.008 + up / 2, floor = box0.tray ? box0.tray + 0.014 : 0.025, low = seam - 0.009 - floor;
  const bands = (wide, u) => [...j(0, panel(wide, up, at, u)), ...panel(wide, low, floor + low / 2, u), ...(box0.tray ? panel(wide, box0.tray - 0.035, 0.025 + (box0.tray - 0.035) / 2, u) : [])];
  const starts = [0, (w + d) / 2, w + d, (w + d) * 1.5];
  return [
    ...sides(w, d, (i, wide) => bands(wide - 0.142, starts[i])),
    ...[[1, 1, 45], [1, -1, 135], [-1, -1, 225], [-1, 1, 315]].flatMap(([a, b, r], i) => pose(bands(0.096, starts[i] + (i % 2 ? d : w) / 2), [a * (w / 2 - 0.035), 0, b * (d / 2 - 0.035)], [0, r, 0])),
    ...j(0, pose(panel(w - 0.16, d - 0.16, 0, 0, true), [0, h, 0], [-90, 0, 0])),
  ];
} });
/** Glitter: a bright sheet under a dark one pricked full of small holes, the same every time. */
const glitter = () => {
  let seed = 11;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sheet = (w, h, x, y, n) => {
    const holes = Array.from({ length: n }, () => { const k = 0.0045 + next() ** 2 * 0.0085, a = next() * 6.28, [u, v] = [(next() - 0.5) * (w - 0.03), (next() - 0.5) * (h - 0.03)]; return [0, 1, 2, 3].map((i) => [+(u + k * Math.cos(a + i * 1.571)).toFixed(4), +(v + k * Math.sin(a + i * 1.571)).toFixed(4)]); });
    return [cut(rect(w, h, 0), 0.004, 'e6ebf6', [x, y, -0.0005], { e: 0.0004, f: 'glow' }), cut(rect(w - 0.001, h - 0.001, 0), 0.003, '26272d', [x, y, 0.003], { e: 0, h: holes, f: 'gloss' })];
  };
  return satin({ ...CUBE, c: '26272d', f: 'gloss', line: '0f1013', on: (w, h, d, seam) => {
    const up = h - seam - 0.052, at = seam + 0.008 + up / 2, low = seam - 0.034;
    return [
      ...sides(w, d, (i, wide) => [...j(0, sheet(wide - 0.142, up, 0, at, 95)), ...sheet(wide - 0.142, low, 0, 0.025 + low / 2, 62)]),
      ...[[1, 1, 45], [1, -1, 135], [-1, -1, 225], [-1, 1, 315]].flatMap(([a, b, r]) => pose([...j(0, sheet(0.096, up, 0, at, 13)), ...sheet(0.096, low, 0, 0.025 + low / 2, 8)], [a * (w / 2 - 0.035), 0, b * (d / 2 - 0.035)], [0, r, 0])),
      ...j(0, pose(sheet(w - 0.2, d - 0.2, 0, 0, 85), [0, h, 0], [-90, 0, 0])),
    ];
  } });
};
/** The rainbow finish: a bright coat whose colour runs from foot to lid. */
const rainbow = () => {
  const s = satin({ ...TOWER, c: 'ffffff', line: '2a2440' }), { w, d, h, seam, tray: low } = TOWER, stops = ['e8325a', 'f2703a', 'f7c02c', '9fd23a', '2fbf7a', '22b4d8', '3a6ae0', '7a3fd0', 'c83ab4'];
  const mix = (t) => { const k = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1), i = Math.floor(k), f = k - i, v = (c, n) => parseInt(c.slice(n, n + 2), 16); return [0, 2, 4].map((n) => Math.round(v(stops[i], n) * (1 - f) + v(stops[i + 1], n) * f).toString(16).padStart(2, '0')).join(''); };
  const k = 0.07, o = [[-w / 2 + k, -d / 2], [w / 2 - k, -d / 2], [w / 2, -d / 2 + k], [w / 2, d / 2 - k], [w / 2 - k, d / 2], [-w / 2 + k, d / 2], [-w / 2, d / 2 - k], [-w / 2, -d / 2 + k]];
  const slab = (a, b, e, c) => cut(o, b - a, c, [0, (a + b) / 2, 0], { r: DOWN, e, f: 'gloss' }), g = 0.006;
  const run = (a, b, n) => Array.from({ length: n }, (_, i) => { const p = a + ((b - a) * i) / n, q = a + ((b - a) * (i + 1)) / n; return slab(p, q, 0, mix((p + q) / 2 / h)); });
  const keep = s.parts.filter((p) => p.c !== 'ffffff');
  return { ...s, parts: [...keep, slab(0, 0.0462, 0.022, mix(0.01)), ...run(0.024, low - g, 7), ...run(low + g, seam - g, 11), ...j(0, [...run(seam + g, h - 0.042, 18), slab(h - 0.084, h, 0.04, mix(1))])] };
};
/** Patchcraft: soft loop panels for patches, and the card pocket fixed to one. */
const patchcraft = () => alcove({ ...FLIP, c: '2e3036', f: 'cloth', lining: '4a4d55', stitch: '6a6e78', extra: (x, y) => [
  box([0.02, FLIP.h - 0.2, FLIP.d - 0.18, 0.02], '3b3e46', [x + 0.004, FLIP.h / 2, 0], { f: 'plush' }), box([FLIP.w - 0.16, 0.02, FLIP.d - 0.18, 0.02], '3b3e46', [0, y + 0.004, 0], { f: 'plush' }),
  // The pocket: a sewn black frame with a clear window and a card in it.
  ...pose([cut(rect(0.62, 0.84, 0.04), 0.03, '24262b', [0, 0, 0], { e: 0.008, f: 'satin' }), ...line4(0.57, 0.79, '7a7f8a', [0, 0, 0.015]), box([0.46, 0.66, 0.012, 0.02], 'd9c79c', [0, 0.0, 0.014]), ...view(0.4, 0.6, 0.019), box([0.5, 0.7, 0.014, 0.01], 'dfeaf5', [0, 0, 0.026], { f: 'clear' })], [x + 0.026, FLIP.h / 2, 0], [0, 90, 0]),
] });

export default {
  'g-ultrapro-074427155933': satin({ ...CUBE, c: '5b2d91', line: '2a1248' }),
  'g-ultrapro-074427157333': satin({ ...TOWER, c: '6f7278', line: '2c2e32' }),
  'g-ultrapro-074427163532': marbled(CUBE, 'f1f1ef', ['c4c6ca', '7c8087', '2f3136']),
  'g-ultrapro-074427163471': marbled(TOWER, '2b2c31', ['55585f', '9a9da4', 'eeefef']),
  'g-ultrapro-074427158866': glitter(),
  'g-ultrapro-074427158545': satin({ ...CUBE, c: '0f8f58', f: 'gloss', line: '06402a', clasp: 'd3d7de' }),
  'g-ultrapro-074427153373': rainbow(),
  'g-ultrapro-074427153717': binder(),
  'g-ultrapro-074427159283': alcove({ ...FLIP, c: '34363c', lining: '565a63', stitch: '7d828e' }),
  'g-ultrapro-074427166403': patchcraft(),
  'g-ultrapro-074427159337': alcove({ ...FLIP, c: '1f47a8', f: 'soft', lining: '55606c', stitch: '132c6e', how: 'ajar', lean: 27, rise: 50 }),
  'g-ultrapro-074427159306': alcove({ ...EDGE, c: 'b3202c', f: 'soft', lining: 'd9c4a0', stitch: '7a121c', how: 'ajar', lean: 25, rise: 40 }),
  'g-ultrapro-074427164935': alcove({ ...EDGE, c: 'a9bf8a', lining: '2a2c30', stitch: '7d9162', how: 'flat' }),
  'g-ultrapro-074427166014': waveBox(),
  'g-ultrapro-074427166038': waveSleeves(),
  'g-ultrapro-074427112370': willget(),
  'g-ultrapro-074427112363': foodfight(),
  'g-ultrapro-074427112349': relay(),
  'g-ultrapro-074427103064': onemore(),
  'g-ultrapro-074427103118': turbo(),
  'g-miniaturemarket-gar-wrapbat': wrapbattle(),
  'g-miniaturemarket-gar-snowday': snowday(),
  'g-miniaturemarket-devcuckoo': cuckoo(),
  'g-miniaturemarket-usotl097000': tapple(),
  'g-miniaturemarket-devautumn': autumn(),
  'g-miniaturemarket-devflash10': flash(),
  'g-miniaturemarket-devmatch': match(),
  'g-miniaturemarket-devdeepdreams': dreams(),
  'g-miniaturemarket-devkoinobori': koinobori(),
  'g-miniaturemarket-devtinco': tinco(),
  'g-miniaturemarket-fggee': everything(),
  'g-miniaturemarket-fxm00188': deadlines(),
  'g-miniaturemarket-fxm20015': icing(),
  'g-miniaturemarket-fxm50005': slanguage(),
  'g-miniaturemarket-ggd-smgl': smores(),
  'g-miniaturemarket-aeg7114': wallpaper(),
  'g-miniaturemarket-devriskymixes': risky(),
  'g-miniaturemarket-fgg3lr01': laws(),
  'g-miniaturemarket-lkyksu-p01-en': kitsu(),
  'g-miniaturemarket-peg66029g': memo(),
  'g-miniaturemarket-peg18170e': undoCherry(),
  'g-miniaturemarket-peg18172e': undoCurse(),
  // Clear resin with a pink and a green cloud in each die.
  'g-miniaturemarket-gps-tq11-6': { parts: seven((i) => ({
    skin: (k) => [['f07cc0', 'f6d9ea', 'b4e08a'][(k + i) % 3], 'clear'],
    // Three soft clouds of colour, one running into the next.
    core: (r) => [['f03ca8', 0.44, -0.26, 0.12], ['86d63c', 0.4, 0.28, -0.1], [i % 2 ? '86d63c' : 'f03ca8', 0.26, 0.1, 0.32]].flatMap(([c, k, x, y], n) => { const a = i * 1.1, at = [r * x * Math.cos(a), r * y, r * x * Math.sin(a) + (n - 1) * r * 0.08]; return [[0.92, 'soft'], [1.45, 'clear']].map(([m, fin]) => blob([r * k * m, r * k * m * 0.66, r * k * m * 0.84], c, at, { r: [8, i * 40, n % 2 ? -24 : 20], f: fin })); }),
  })), view: [-0.5, 0.5] },
  // Green resin worn dark towards the middle of every side.
  'g-miniaturemarket-gps-sg7-5': { parts: stacked(() => ({ skin: () => ['1f9e78', 'satin'], patch: '14463a' })), view: [-0.4, 0.22] },
};
