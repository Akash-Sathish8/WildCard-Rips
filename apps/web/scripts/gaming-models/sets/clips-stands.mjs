/** Phone clips, stands and small gear from 8BitDo, PowerA and Stone Age Gamer. By eye from product photos; no picture is used. */
import { CatmullRomCurve3, Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cut, cyl, FACE, ring, rounded, star, tube, turn, hull } from '../kit.mjs';

const { cos, sin, PI, min } = Math;
const deg = 180 / PI;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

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
/** An outline drawn from above ([x, z]), `h` high. */
const plan = (pts, d, c, at = [0, 0, 0], { h, ...o } = {}) => cut(pts.map(([x, z]) => [x, -z]), d, c, at, { r: [-90, 0, 0], ...(h ? { h: h.map((l) => l.map(([x, z]) => [x, -z])) } : {}), ...o });
const oblong = (w, h, r, [x, y] = [0, 0]) => rounded([[x - w / 2, y - h / 2, r], [x + w / 2, y - h / 2, r], [x + w / 2, y + h / 2, r], [x - w / 2, y + h / 2, r]]);
const round = (r, n = 20, [x, y] = [0, 0]) => range(n, (i) => [x + r * cos((i / n) * 2 * PI), y + r * sin((i / n) * 2 * PI)]);
/** A band bent along a line drawn from the side: its outline, `a` thick at the start and `b` at the end. */
const bent = (line, a, b = a, n = 40) => {
  const curve = new CatmullRomCurve3(line.map(([z, y]) => new Vector3(z, y, 0)), false, 'centripetal');
  const at = range(n + 1, (i) => { const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n), k = (a + ((b - a) * i) / n) / 2; return [[p.x - t.y * k, p.y + t.x * k], [p.x + t.y * k, p.y - t.x * k]]; });
  return [...at.map((q) => q[0]), ...at.map((q) => q[1]).reverse()];
};
const X = [0, 0, 90];

/* ---------- 8BitDo's phone clips. 1 = 65 mm. Shown from the aluminium back, as the maker shows them; the phone goes behind. ---------- */
const BLACK = '33353b', DEEP = '202227', EDGE = '474a52', STEEL = '8b8c9c';
/** The part all three share: the phone's holder on its hinge, the upper jaw drawn out along a slide. Hinge at `at`. */
function holder({ W, tall, lean, at, knob = 0.105 }) {
  const jaw = (y, up) => {
    const w = W / 2 + 0.01, z0 = -0.19, z1 = up ? -0.62 : -0.7, k = 0.15;
    const o = rounded([[-w, z0, 0.05], [-w, z1, 0.07], [-w + k, z1, 0.05], [-w + k + 0.03, -0.38, 0.08], [w - k - 0.03, -0.38, 0.08], [w - k, z1, 0.05], [w, z1, 0.07], [w, z0, 0.05]]);
    const s = up ? -1 : 1;
    // Two prongs, each with its rubber step and tooth towards the phone.
    return [plan(o, 0.1, BLACK, [0, y, 0], { e: 0.02, f: 'satin' }), box([0.12, 0.07, 0.07, 0.015], DEEP, [W / 2 - 0.07, y + s * 0.07, z1 + 0.05], { m: 1, f: 'rubber' }), box([0.12, 0.03, 0.2, 0.012], DEEP, [W / 2 - 0.07, y + s * 0.055, z1 + 0.16], { m: 1, f: 'rubber' })];
  };
  const top = tall + 0.12;
  const local = [
    // The aluminium column with its round edges, and the dark slide in its open side.
    plan(oblong(W, 0.17, 0.06, [0, -0.28]), tall, STEEL, [0, 0.1 + tall / 2, 0], { e: 0.006, f: 'satin' }), box([W * 0.72, tall - 0.06, 0.02, 0.006], '62636f', [0, 0.1 + tall / 2, -0.368], { f: 'satin' }),
    ...jaw(-0.1, false),
    // The block under it, reaching to the hinge at both sides.
    box([W, 0.25, 0.17, 0.03], BLACK, [0, -0.01, -0.28]), side(rounded([[-0.36, -0.13, 0.02], [-0.02, -0.105, 0.09], [0.1, -0.03, 0.09], [0.09, 0.09, 0.09], [-0.04, 0.115, 0.05], [-0.36, 0.13, 0.02]]), 0.085, BLACK, [W / 2 - 0.0425, 0, 0], { m: 1, e: 0.018 }),
    cyl([0.092, 0.092, W - 0.18, 0.012], EDGE, [0, 0, 0], { r: X }),
    ...[W / 2 + 0.085].flatMap((x) => [cut(star(knob, knob * 0.93, 30), 0.13, 'c2c3cc', [x, 0, 0], { r: [0, 90, 0], m: 1, e: 0.01, f: 'metal' }), cyl([knob * 0.8, knob * 0.8, 0.012, 0.004], '8d8e9b', [x + 0.066, 0, 0], { r: X, m: 1, f: 'metal' }), cyl([0.07, 0.07, 0.05, 0.01], DEEP, [x - 0.075, 0, 0], { r: X, m: 1 })]),
    ...joined([...jaw(top, true), box([W * 0.62, tall - 0.08, 0.05, 0.01], DEEP, [0, top - tall / 2, -0.36], { f: 'satin' })], 0),
  ];
  const up = new Vector3(0, 0.3, 0).applyQuaternion(quat([lean, 0, 0]));
  return { parts: pose(local, [lean, 0, 0], at), joints: [{ label: 'Stretch the clip', to: [0, up.y, up.z] }] };
}
/** For Pro 2 and Pro 3: a deep cradle in one bend, a square window behind, a waisted plate to a small barred lip. */
function clipPro() {
  const W = 0.72, H = [0, 1.17, 0.46], rail = (W - 0.1) / 2 + 0.01;
  const back = [[0.46, 1.17], [0.54, 1.02], [0.6, 0.86], [0.7, 0.76], [0.72, 0.6], [0.715, 0.36], [0.66, 0.19]];
  const { parts, joints } = holder({ W, tall: 0.95, lean: 6, at: H });
  return { parts: [
    ...parts,
    side(bent(back, 0.15, 0.13), 0.1, BLACK, [rail, 0, 0], { m: 1, e: 0.018 }),
    // Between the rails: the sunk panel, the ledge over the window, the hook that holds the pad's top.
    side(bent([[0.43, 1.12], [0.5, 0.98], [0.555, 0.83]], 0.05), W - 0.16, DEEP), side(rounded([[0.42, 0.75, 0.03], [0.42, 0.68, 0.02], [0.52, 0.7, 0.03], [0.72, 0.71, 0.03], [0.72, 0.8, 0.03], [0.6, 0.84, 0.03], [0.5, 0.79, 0.03]]), W - 0.06, BLACK, [0, 0, 0], { e: 0.015 }),
    side(bent([[0.735, 0.42], [0.72, 0.28], [0.64, 0.13], [0.48, 0.05], [0.3, 0.035]], 0.1, 0.06), W - 0.02, BLACK, [0, 0, 0], { e: 0.018 }), box([W - 0.2, 0.035, 0.1, 0.012], EDGE, [0, 0.455, 0.715]), box([0.05, 0.05, 0.05, 0.012], DEEP, [rail, 0.44, 0.63], { m: 1 }),
    plan(rounded([[-0.35, 0.36], [0.35, 0.36], [0.35, -0.16, 0.05], [0.2, -0.3, 0.12], [0.19, -0.46], [-0.19, -0.46], [-0.2, -0.3, 0.12], [-0.35, -0.16, 0.05]]), 0.055, BLACK, [0, 0.0375, 0], { e: 0.012, h: [oblong(0.2, 0.05, 0.024, [0, -0.05])] }),
    side(bent([[-0.42, 0.036], [-0.52, 0.06], [-0.62, 0.17], [-0.68, 0.31], [-0.74, 0.36]], 0.05, 0.04), 0.36, BLACK, [0, 0, 0], { e: 0.012 }),
    // The lip: two posts and a bar, with a gap between.
    box([0.09, 0.045, 0.15, 0.014], BLACK, [0.17, 0.37, -0.79], { m: 1 }), box([0.43, 0.05, 0.045, 0.014], EDGE, [0, 0.38, -0.86]), box([0.05, 0.05, 0.04, 0.012], DEEP, [0.17, 0.4, -0.75], { m: 1 }),
  ], joints, view: [-0.6, 0.24] };
}
/** For the flatter SN30 Pro: shorter and wider at the shoulders, a six-sided window frame, a plate that narrows to its lip. */
function clipSn30() {
  const W = 0.78, H = [0, 1.0, 0.36];
  const { parts, joints } = holder({ W, tall: 0.86, lean: 8, at: H, knob: 0.115 });
  const frame = rounded([[-0.34, 0.14, 0.04], [0.34, 0.14, 0.04], [0.47, 0.34, 0.05], [0.47, 0.6, 0.05], [0.38, 0.7, 0.03], [-0.38, 0.7, 0.03], [-0.47, 0.6, 0.05], [-0.47, 0.34, 0.05]]);
  const hole = rounded([[-0.27, 0.27, 0.05], [0.27, 0.27, 0.05], [0.35, 0.38, 0.05], [0.35, 0.53, 0.05], [0.3, 0.59, 0.04], [-0.3, 0.59, 0.04], [-0.35, 0.53, 0.05], [-0.35, 0.38, 0.05]]);
  return { parts: [
    ...parts,
    cut(frame, 0.12, BLACK, [0, 0, 0.5], { e: 0.02, h: [hole] }), box([0.62, 0.02, 0.1, 0.008], EDGE, [0, 0.262, 0.5]),
    side(bent([[0.36, 1.0], [0.42, 0.86], [0.49, 0.66]], 0.14, 0.13), 0.09, BLACK, [0.335, 0, 0], { m: 1, e: 0.018 }), side(bent([[0.33, 0.97], [0.37, 0.85], [0.44, 0.66]], 0.05), 0.62, DEEP),
    box([0.7, 0.07, 0.2, 0.02], BLACK, [0, 0.665, 0.38]), box([0.7, 0.04, 0.04, 0.012], DEEP, [0, 0.625, 0.3]),
    side(bent([[0.5, 0.24], [0.48, 0.13], [0.38, 0.05], [0.24, 0.035]], 0.11, 0.06), 0.7, BLACK, [0, 0, 0], { e: 0.018 }),
    plan(rounded([[-0.35, 0.3], [0.35, 0.3], [0.33, 0.1, 0.1], [0.14, -0.3, 0.12], [0.14, -0.4], [-0.14, -0.4], [-0.14, -0.3, 0.12], [-0.33, 0.1, 0.1]]), 0.055, BLACK, [0, 0.0375, 0], { e: 0.012 }),
    side(bent([[-0.36, 0.036], [-0.44, 0.06], [-0.5, 0.16], [-0.53, 0.29], [-0.6, 0.34]], 0.05, 0.04), 0.28, BLACK, [0, 0, 0], { e: 0.012 }),
    plan(oblong(0.4, 0.14, 0.03, [0, -0.63]), 0.045, BLACK, [0, 0.345, 0], { e: 0.012, h: [oblong(0.24, 0.05, 0.015, [0, -0.62])] }), box([0.06, 0.05, 0.03, 0.01], EDGE, [0.15, 0.37, -0.68], { m: 1 }),
  ], joints, view: [-0.6, 0.24] };
}
/** For Ultimate 2: all round corners: a pill window behind, a closed sunk panel above it, and a ring at the front. */
function clipUltimate() {
  const W = 0.74, H = [0, 1.2, 0.34];
  const { parts, joints } = holder({ W, tall: 0.92, lean: 9, at: H, knob: 0.11 });
  return { parts: [
    ...parts,
    // The neck: a solid slab with a square sunk into it.
    ...pose([cut(oblong(0.62, 0.42, 0.03), 0.17, BLACK, [0, 0, 0], { e: 0.02, h: [oblong(0.44, 0.29, 0.02, [0, -0.01])] }), box([0.5, 0.34, 0.09, 0.01], '292b30', [0, 0, -0.03], { f: 'matte' })], [-16, 0, 0], [0, 0.97, 0.4]),
    // The pill round the port, the shoulder it hangs from, and the two short legs down to the plate.
    cut(oblong(0.9, 0.42, 0.19, [0, 0.53]), 0.14, BLACK, [0, 0, 0.55], { e: 0.03, h: [oblong(0.6, 0.18, 0.088, [0, 0.52])] }), cut(oblong(0.68, 0.24, 0.1, [0, 0.52]), 0.03, EDGE, [0, 0, 0.5], { h: [oblong(0.6, 0.18, 0.088, [0, 0.52])] }),
    side(bent([[0.42, 0.79], [0.52, 0.77], [0.58, 0.68]], 0.1, 0.08), 0.66, BLACK, [0, 0, 0], { e: 0.02 }), box([0.6, 0.06, 0.16, 0.02], BLACK, [0, 0.765, 0.33]), box([0.6, 0.05, 0.04, 0.012], DEEP, [0, 0.725, 0.27]),
    side(bent([[0.56, 0.36], [0.55, 0.22], [0.46, 0.09], [0.3, 0.045], [0.2, 0.04]], 0.12, 0.06), 0.12, BLACK, [0.27, 0, 0], { m: 1, e: 0.018 }), side(bent([[0.5, 0.34], [0.49, 0.22], [0.41, 0.1], [0.3, 0.045], [0.2, 0.04]], 0.05), 0.5, DEEP),
    plan([[-0.33, 0.28], [0.33, 0.28], [0.29, -0.44], [-0.29, -0.44]], 0.06, BLACK, [0, 0.04, 0], { e: 0.014 }), cyl([0.05, 0.05, 0.012, 0.004], DEEP, [0, 0.069, -0.12]),
    side(bent([[-0.36, 0.04], [-0.48, 0.05], [-0.57, 0.1], [-0.62, 0.17]], 0.06), 0.56, BLACK, [0, 0, 0], { e: 0.014 }),
    ...pose([cut(oblong(0.56, 0.46, 0.13), 0.07, BLACK, [0, 0, 0], { e: 0.018, h: [oblong(0.4, 0.31, 0.07, [0, 0.01])] }), box([0.22, 0.035, 0.06, 0.012], EDGE, [0, 0.195, 0.045])], [-14, 0, 0], [0, 0.35, -0.655]),
  ], joints, view: [-0.6, 0.24] };
}

/** Micro and Zero 2: a round bar that grips the phone's sides, and two shallow trays that hook on to it, one for each pad. */
function clipMicro() {
  const C = '34363c', IN = '1f2125', RIM = '41444c';
  const tray = (o, inner, [w, h], ears) => [
    cut(o, 0.03, C, [0, 0, -0.06], { e: 0.008 }), cut(inner, 0.012, IN, [0, 0, -0.042], { e: 0.003, f: 'matte' }), cut(o, 0.15, RIM, [0, 0, 0.01], { e: 0.01, h: [inner] }),
    // Its catches at the sides and top; the hinge along its foot.
    box([0.035, 0.12, 0.1, 0.01], EDGE, [w / 2 + 0.004, 0.04, 0.045], { m: 1 }), ...ears.map(([x, y, r]) => box([0.13, 0.035, 0.1, 0.01], EDGE, [x, y, 0.045], { r: [0, 0, r] })),
    box([0.58, 0.09, 0.09, 0.02], C, [0, -h / 2 - 0.02, -0.02]), box([0.2, 0.05, 0.1, 0.012], EDGE, [0, -h / 2 - 0.04, -0.018]), cyl([0.024, 0.024, 0.62, 0.006], '6b6e77', [0, -h / 2 - 0.05, -0.02], { r: X, f: 'metal' }),
  ];
  const pill = (k) => oblong(1.02 - k, 0.53 - k, 0.264 - k / 2), brick = (k) => oblong(0.99 - k, 0.55 - k, 0.17 - k / 2);
  const bar = [
    // A middle and two sliding ends, each with a jaw behind it.
    cyl([0.11, 0.11, 0.8, 0.012], C, [0, 0, 0], { r: X }), cyl([0.06, 0.06, 0.95, 0.01], 'a3a4b2', [0, 0, 0], { r: X, f: 'metal' }), box([0.58, 0.05, 0.1, 0.012], C, [0, 0.11, -0.03]), box([0.72, 0.012, 0.012, 0.004], EDGE, [0, 0.0, 0.109]),
    cyl([0.114, 0.114, 0.14, 0.014], '3b3d44', [-0.475, 0, 0], { r: X }), box([0.05, 0.17, 0.2, 0.018], C, [-0.518, -0.01, -0.13]), box([0.02, 0.12, 0.09, 0.008], DEEP, [-0.488, -0.01, -0.17], { f: 'rubber' }),
    ...joined([cyl([0.055, 0.055, 0.4, 0.008], 'a3a4b2', [0.3, 0, 0], { r: X, f: 'metal' }), cyl([0.114, 0.114, 0.14, 0.014], '3b3d44', [0.475, 0, 0], { r: X }), box([0.05, 0.17, 0.2, 0.018], C, [0.518, -0.01, -0.13]), box([0.02, 0.12, 0.09, 0.008], DEEP, [0.488, -0.01, -0.17], { f: 'rubber' })], 0),
  ];
  const yaw = -14;
  return {
    parts: [
      ...pose([...pose(bar, [0, 0, 0], [0, 0.115, 0]), ...pose(tray(brick(0), brick(0.085), [0.99, 0.55], [[-0.17, 0.275, 0], [0.17, 0.275, 0]]), [-20, 0, 0], [0, 0.55, -0.16])], [0, yaw, 0], [0.6, 0, 0.1]),
      ...pose(tray(pill(0), pill(0.085), [1.02, 0.53], [[0, 0.265, 0], [-0.36, -0.2, -38], [0.36, -0.2, 38]]), [-20, 12, 0], [-0.6, 0.35, -0.02]),
    ],
    joints: [{ label: 'Stretch the bar', to: [0.13 * cos(yaw / deg), 0, -0.13 * sin(yaw / deg)] }], view: [-0.3, 0.32],
  };
}

/* ---------- 8BitDo's other things. ---------- */
const disc = (x, y, z, r, h, c, o) => cyl([r, r * 1.03, h, min(0.012, h / 3)], c, [x, y, z], { r: FACE, f: 'gloss', ...o });
/** Ultimate 2C, wired, in mint: green sticks and buttons, small extra bumpers, a cable that plugs in at the top. */
function mint2c() {
  const P = (x, y) => [(x - 184) * 0.00545, (353 - y) * 0.00545], c = 'c3e5cc', light = 'd6f0dc', line = '8fbd9d', deep = '5b8c71', F = 0.17, z = F;
  const half = [[184, 97], [235, 98], [290, 101], [326, 113], [344, 148], [354, 195], [364, 258], [368, 306], [361, 338], [337, 353], [311, 337], [288, 292], [262, 277], [184, 275]].map(([x, y]) => P(x, y));
  const stick = (px, py, j) => { const [x, y] = P(px, py); return [
    turn([[0.12, 0], [0.165, 0, 0.012], [0.15, 0.03, 0.012], [0.125, 0.034, 0.008], [0.12, 0]], light, [x, y, z - 0.004], { r: FACE }), disc(x, y, z + 0.006, 0.122, 0.012, '4c6d5a', { f: 'matte' }),
    ...joined([cyl([0.06, 0.07, 0.1, 0.01], 'c9d2cc', [x, y, z + 0.05], { r: FACE, f: 'metal' }), turn([[0, 0], [0.105, 0, 0.012], [0.116, 0.034, 0.014], [0.095, 0.042, 0.01], [0.075, 0.03], [0, 0.026]], deep, [x, y, z + 0.095], { r: FACE, f: 'rubber' }), ring([0.086, 0.004], '7fae93', [x, y, z + 0.137])], j),
  ]; };
  const [dx, dy] = P(131, 229), arm = (l, w) => rounded([[-w, -l, 0.012], [w, -l, 0.012], [w, -w], [l, -w, 0.012], [l, w, 0.012], [w, w], [w, l, 0.012], [-w, l, 0.012], [-w, w], [-l, w, 0.012], [-l, -w, 0.012], [-w, -w]]);
  const lean = (px, py) => ({ label: 'Tilt the stick', at: [...P(px, py), z], axis: [1, -0.5, 0], by: 16, press: 1 });
  return {
    parts: [
      cut([...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])], F * 2, c, [0, 0, 0], { o: 1, e: 0.075, f: 'satin' }), blob([0.135, 0.45, 0.15, 2.3, 1.35, 1.3], c, [0.825, 0.5, -0.115], { r: [0, 0, 7], m: 1 }),
      ...stick(72, 165, 0), ...stick(238, 229, 1),
      disc(dx, dy, z + 0.002, 0.225, 0.012, 'b4dabf', { f: 'satin' }), cut(arm(0.186, 0.068), 0.02, '20352a', [dx, dy, z + 0.012], { e: 0.005, f: 'matte' }), cut(arm(0.17, 0.052), 0.07, deep, [dx, dy, z + 0.04], { e: 0.014, f: 'gloss' }),
      ...range(4, (i) => { const a = (i * PI) / 2; return cut([[-0.028, -0.02], [0.028, -0.02], [0, 0.026]], 0.008, '7fae93', [dx - 0.115 * sin(a), dy + 0.115 * cos(a), z + 0.076], { r: [0, 0, a * deg], e: 0.002 }); }),
      ...[[294, 140], [320, 167], [294, 195], [267, 167]].flatMap(([x, y]) => [disc(...P(x, y), z + 0.03, 0.072, 0.07, deep), ring([0.076, 0.006], line, [...P(x, y), z + 0.002])]),
      ...[[134, 135], [234, 135], [157, 163], [209, 163]].flatMap(([x, y]) => [disc(...P(x, y), z + 0.006, 0.048, 0.024, light, { f: 'satin' }), ring([0.05, 0.005], line, [...P(x, y), z + 0.002])]), disc(...P(184, 134), z + 0.006, 0.07, 0.022, light, { f: 'satin' }), ring([0.074, 0.007], 'f3fbf5', [...P(184, 134), z + 0.006], { f: 'glow' }), blob([0.009, 0.009, 0.006], '3e6650', [...P(184, 163), z + 0.002]),
      // Bumpers over the shoulders, small extra ones inside them, triggers behind.
      tube([[0.38, 1.385, -0.03], [0.56, 1.385, -0.04], [0.74, 1.33, -0.05], [0.86, 1.2, -0.06]], [0.058, 0.036], light, { m: 1 }), box([0.13, 0.07, 0.1, 0.03], light, [0.33, 1.36, -0.14], { m: 1 }), blob([0.15, 0.2, 0.14, 3.2, 0.9, 0.8], light, [0.62, 1.2, -0.25], { r: [18, 0, -14], m: 1 }),
      box([0.2, 0.03, 0.09, 0.025], '6f9c80', [0, 1.392, 0.0]), ...[[0.4, 1.0, -F - 0.001], [0.4, 0.62, -F - 0.001], [0.84, 0.32, -0.284]].map((q) => cyl([0.022, 0.022, 0.016, 0.004], deep, q, { r: FACE, m: 1 })),
      // The cable: its plug in the port, round behind, the USB end hanging at the side.
      box([0.1, 0.15, 0.075, 0.03], light, [0, 1.485, 0]), tube([[0, 1.54, 0], [0, 1.6, 0]], [0.036, 0.028], light, { f: 'rubber' }), tube([[0, 1.58, 0], [0, 1.68, -0.02], [0.14, 1.76, -0.08], [0.42, 1.72, -0.2], [0.78, 1.54, -0.32], [1.02, 1.3, -0.36], [1.09, 1.08, -0.36]], [0.022, 0.022], c, { f: 'rubber' }),
      box([0.1, 0.2, 0.06, 0.018], light, [1.1, 0.99, -0.36], { r: [0, 0, 4] }), box([0.078, 0.12, 0.034, 0.005], 'c9d2d6', [1.11, 0.84, -0.36], { r: [0, 0, 4], f: 'metal' }),
    ],
    joints: [lean(72, 165), lean(238, 229)], view: [-0.32, 0.2],
  };
}
/** Four arrow keys in two layers: a clear coloured shell over a solid heart that carries the arrow. Each one presses. */
function arrowKeys() {
  const cap = (rows, c, f) => hull(rows.map(([y, a, n]) => [y, a, -a, a, n]), c, { r: [-90, 0, 0], f });
  const key = (x, z, c, heart, pale, way, j) => joined(pose([
    cap([[0.05, 0.45, 7], [0.12, 0.446, 7], [0.3, 0.385, 6], [0.48, 0.325, 5.5], [0.55, 0.305, 5], [0.575, 0.27, 5]], c, 'clear'),
    cap([[0.05, 0.455, 7], [0.075, 0.455, 7], [0.1, 0.452, 7]], c, 'gloss'),
    cap([[0.05, 0.425, 6.5], [0.15, 0.41, 6.5], [0.3, 0.36, 6], [0.46, 0.3, 5.5], [0.505, 0.275, 5]], heart, 'gloss'),
    plan(rounded([[0, -0.16, 0.02], [0.155, 0.0, 0.02], [0.07, 0.0], [0.07, 0.14, 0.015], [-0.07, 0.14, 0.015], [-0.07, 0.0], [-0.155, 0.0, 0.02]]), 0.03, pale, [0, 0.515, 0], { e: 0.008, f: 'satin' }),
  ], [0, way, 0], [x, 0, z]), j);
  return {
    parts: [...key(0, -0.5, 'ffb52e', 'f59a0c', 'ffe2a0', 0, 0), ...key(-0.98, 0.48, '3f8dff', '1763e0', 'a9cdff', 90, 1), ...key(0, 0.48, '8fd04a', '4f9d26', 'd2f0a8', 180, 2), ...key(0.98, 0.48, 'ff5a48', 'e02416', 'ffb9ae', -90, 3)],
    joints: ['up', 'left', 'down', 'right'].map((w) => ({ label: `Press ${w}`, to: [0, -0.05, 0], press: 1 })), view: [-0.35, 0.72],
  };
}
/** A long low cushion, 360 by 75 by 20 mm: a row of pads and buttons along it. */
function wristRest() {
  const grey = '96979b', dark = '2f3035', red = 'c9322e', rows = (k, top) => [[-0.385, 1.77, 0.03, top - 0.05], [-0.37, 1.785, 0.012, top - 0.02], [-0.33, 1.8, 0, top], [-0.1, 1.8, 0, top], [0.1, 1.8, 0, top - 0.004], [0.28, 1.8, 0, top - 0.025], [0.36, 1.785, 0.012, top - 0.06], [0.385, 1.77, 0.03, top - 0.09]].map(([z, a, f, t]) => [z, a * k, f, t, 14]);
  const y = 0.2, arrow = (x, a) => plan([[0, -0.075], [0.075, 0.005], [0.032, 0.005], [0.032, 0.075], [-0.032, 0.075], [-0.032, 0.005], [-0.075, 0.005]], 0.012, dark, [x, y + 0.001, -0.06], { r: [-90, 0, a], e: 0.003, f: 'matte' });
  return {
    parts: [
      hull(rows(1, 0.2), grey, { f: 'soft' }), plan(oblong(3.56, 0.7, 0.05), 0.03, '2b2d32', [0, 0.012, 0], { f: 'rubber' }),
      // Up, up, down, down, left, right, left, right, then two round buttons, on the flat of its back.
      ...[0, 0, 180, 180, 90, -90, 90, -90].map((a, i) => arrow(-1.0 + i * 0.22, a)), ...[0, 1].map((i) => cyl([0.075, 0.078, 0.014, 0.004], red, [0.8 + i * 0.22, y + 0.002, -0.06], { f: 'satin' })),
      ...[-1.42, 1.42].map((x) => plan(oblong(0.3, 0.05, 0.02), 0.01, dark, [x, y + 0.001, -0.06], { e: 0.003, f: 'matte' })),
      ...[-0.27, 0.27].flatMap((z) => [-1.6, 1.6].map((x) => cyl([0.05, 0.05, 0.014, 0.004], '17181b', [x, -0.004, z], { f: 'rubber' }))),
    ],
    view: [-0.35, 0.62],
  };
}
/** Four soft caps, two green and two purple, each with its own map of rings and moons, raised on black. */
function thumbCaps() {
  const G = '35c878', V = '9a5fd6', K = '1b1c21';
  // [x, y, size, ring?, other colour?, dot: 1 its own, 2 the other colour]
  const maps = {
    a: { orbit: [[0.4, 0, 0], [0.72, -0.05, 0.02]], moons: [[-0.35, 0.38, 0.3, 1, 1, 2], [0.21, 0.63, 0.16, 1, 0, 1], [0.54, 0.45, 0.1], [0.38, 0.11, 0.15, 0, 0, 2], [0.73, 0.03, 0.08], [0.63, -0.3, 0.16, 1, 0, 1], [0.15, -0.58, 0.24, 1, 0, 2], [-0.35, -0.52, 0.12], [-0.67, -0.07, 0.1], [0.05, -0.11, 0.06, 0, 1]] },
    b: { orbit: [[0.4, 0, 0], [0.7, 0, 0]], moons: [[0.47, 0.38, 0.23, 1, 0, 2], [0, 0.68, 0.15, 1, 0, 1], [-0.28, 0.31, 0.15, 1, 0, 2], [-0.37, 0.62, 0.07], [-0.64, 0.31, 0.09], [-0.68, -0.07, 0.15, 1, 0, 1], [-0.22, -0.47, 0.3, 1, 1, 2], [0.34, -0.6, 0.09], [0.62, -0.13, 0.13], [0.06, 0.08, 0.06, 0, 1]] },
  };
  const cap = (own, other, { orbit, moons }) => {
    const R = 0.5, H = 0.2, n = (r) => (r > 0.3 ? 40 : r > 0.12 ? 22 : 14), lay = { r: [-90, 0, 0], e: 0.004, f: 'rubber' };
    const flat = (r, x, y, z, c, h = 0.03) => cut(round(r * R, n(r)), h, c, [x * R, z, -y * R], lay), hoop = (r, t, x, y, z, c) => cut(round((r + t) * R, n(r)), t * R * 2, c, [x * R, z, -y * R], { ...lay, h: [round((r - t) * R, n(r))] });
    return [
      // An open cup: skirt, rolled foot, and the hollow the stick goes into.
      turn([[0.36, 0.05], [0.4, 0, 0.012], [0.46, 0, 0.012], [0.5, 0.09, 0.03], [0.5, H - 0.03, 0.03], [0.455, H, 0.015], [0.43, H - 0.03, 0.008], [0, H - 0.03], [0, 0.11], [0.36, 0.11], [0.36, 0.05]], own, [0, 0, 0], { f: 'rubber' }), cyl([0.355, 0.355, 0.01, 0.003], K, [0, 0.103, 0], { f: 'rubber' }), flat(0.87, 0, 0, H - 0.028, K, 0.012),
      ...orbit.map(([r, x, y]) => hoop(r, 0.024, x, y, H - 0.018, own)),
      ...moons.flatMap(([x, y, r, open, swap, dot]) => { const c = swap ? other : own, d = dot === 2 ? (swap ? own : other) : own; return open ? [flat(r, x, y, H - 0.008, K), hoop(r * 0.86, 0.045, x, y, H + 0.004, c), flat(r * 0.42, x, y, H + 0.002, dot === 2 && !swap ? other : d)] : [flat(r, x, y, H - 0.004, c), ...(dot ? [flat(r * 0.5, x, y, H + 0.006, d)] : [])]; }),
    ];
  };
  const stand = (parts, tilt, yaw, x, z) => { const q = quat([tilt, 0, 0]), y = min(...[[0.46, 0], [0.5, 0.05], [0.5, 0.2]].flatMap(([r, h]) => range(24, (i) => new Vector3(r * cos((i * PI) / 12), h, r * sin((i * PI) / 12)).applyQuaternion(q).y))); return pose(pose(parts, [tilt, 0, 0], [0, -y, 0]), [0, yaw, 0], [x, 0, z]); };
  const green = cap(G, V, maps.a), purple = cap(V, G, maps.b);
  return { parts: [...stand(green, 72, 10, -0.56, -0.3), ...stand(purple, 72, -10, 0.56, -0.3), ...pose(purple, [0, 40, 0], [-0.6, 0, 0.62]), ...pose(green, [0, -30, 0], [0.6, 0, 0.62])], view: [-0.2, 0.46] };
}

/* ---------- PowerA. ---------- */
/** A flat red case for twelve game cards, 100 by 90 by 18 mm, open like a book; the raised round plate on its cover is left plain. */
function cardCase() {
  const red = 'c8202b', deep = '9c1620', K = '1d1e22', H = 0.9, open = 24;
  const slot = (x, y) => rounded([[x - 0.105, y - 0.15, 0.02], [x + 0.105, y - 0.15, 0.02], [x + 0.105, y + 0.12, 0.02], [x + 0.07, y + 0.155, 0.02], [x - 0.07, y + 0.155, 0.02], [x - 0.105, y + 0.12, 0.02]]);
  const leaf = (s) => {
    const cx = s * 0.54, spots = [-0.29, 0, 0.29].flatMap((x) => [0.245, 0.655].map((y) => [cx + x, y]));
    return [
      // The shell with its slanted border, the lining with a bed for each card, and a smaller bed for a memory card in each.
      cut(rounded([[cx - 0.5, 0, 0.025], [cx + 0.5, 0, 0.025], [cx + 0.5, H, 0.025], [cx - 0.5, H, 0.025]]), 0.07, red, [0, 0, -0.045], { e: 0.022, f: 'satin' }), cut(oblong(0.84, 0.86, 0.02, [cx + s * 0.02, H / 2]), 0.02, red, [0, 0, -0.084], { e: 0.008, f: 'satin' }),
      cut(oblong(0.94, 0.84, 0.03, [cx, H / 2]), 0.014, '111215', [0, 0, -0.008], { e: 0.003, f: 'matte' }), cut(oblong(0.94, 0.84, 0.03, [cx, H / 2]), 0.026, '2f3037', [0, 0, 0.008], { e: 0.004, f: 'matte', h: spots.map(([x, y]) => slot(x, y)) }),
      ...spots.flatMap(([x, y]) => [cut(oblong(0.085, 0.115, 0.012, [x, y - 0.01]), 0.01, K, [0, 0, 0.003], { e: 0.003, h: [oblong(0.062, 0.09, 0.008, [x, y - 0.01])] }), cyl([0.022, 0.022, 0.012, 0.004], '3b3c43', [x, y + 0.095, 0.002], { r: FACE })]),
      ...[0.012, H - 0.012].map((y) => box([0.98, 0.022, 0.05, 0.006], deep, [cx, y, -0.008])), ...[0.052, 1.028].map((x) => box([0.022, H - 0.01, 0.05, 0.006], deep, [s * x, H / 2, -0.008])),
    ];
  };
  const cover = [
    ...leaf(-1), cyl([0.335, 0.34, 0.03, 0.01], 'f1f1ef', [-0.56, H / 2, -0.104], { r: FACE, f: 'satin' }), ring([0.342, 0.008], deep, [-0.56, H / 2, -0.093]),
    box([0.05, 0.3, 0.1, 0.014], red, [-1.055, H / 2, 0.012], { f: 'gloss' }), box([0.03, 0.22, 0.02, 0.006], deep, [-1.04, H / 2, 0.062]),
  ];
  return {
    parts: [...joined(pose(cover, [0, open, 0]), 0), ...pose([...leaf(1), box([0.03, 0.32, 0.05, 0.008], deep, [1.045, H / 2, -0.03])], [0, -open, 0]), cyl([0.034, 0.034, H - 0.08, 0.008], deep, [0, H / 2, -0.02]), ...[0.16, 0.45, 0.74].map((y) => cyl([0.041, 0.041, 0.14, 0.008], red, [0, y, -0.02]))],
    joints: [{ label: 'Close the case', at: [0, 0, 0], axis: [0, 1, 0], by: 180 - 2 * open - 3 }], view: [-0.2, 0.2],
  };
}
/** One white dock, and what comes with it: battery, two doors, cable. 1 = 32 mm. */
function chargeStand() {
  const W = 'e6e9eb', S = 'c3c8cd', foot = [[-1.3, 0], [-0.86, 0], [-0.76, 0.07], [0.76, 0.07], [0.86, 0], [1.24, 0]];
  const wall = rounded([...foot, [1.42, 0.16, 0.06], [1.5, 0.48, 0.08], [1.34, 0.86, 0.08], [0.62, 0.98, 0.05], [0.5, 0.9, 0.05], [-0.2, 1.02, 0.1], [-0.5, 1.3, 0.1], [-0.72, 1.68, 0.08], [-1.16, 1.86, 0.06], [-1.42, 1.62, 0.08], [-1.62, 0.95, 0.1], [-1.46, 0.3, 0.1]]);
  const core = rounded([...foot, [1.4, 0.16, 0.06], [1.48, 0.44, 0.06], [1.2, 0.72], [-0.3, 0.95, 0.08], [-0.62, 1.2, 0.05], [-0.86, 1.62, 0.05], [-1.16, 1.8, 0.05], [-1.42, 1.6, 0.08], [-1.62, 0.95, 0.1], [-1.46, 0.3, 0.1]]);
  const pill = rounded([[-0.98, 0.3, 0.2], [0.86, 0.26, 0.17], [0.76, 0.56, 0.16], [-0.7, 0.8, 0.22]]), saddle = -8.7;
  // A flank: it leans in towards the top, with the edge of its opening set in.
  const flank = pose([side(wall, 0.36, W, [0, 0, 0], { e: 0.06, f: 'satin', h: [pill] }), side(pill.map(([z, y]) => [-0.03 + (z + 0.03) * 1.035, 0.48 + (y - 0.48) * 1.08]), 0.02, S, [0.172, 0, 0], { e: 0.006, h: [pill] })], [0, 0, 9], [0.74, 0.02, 0]);
  const seat = (x, y, z) => pose([box([0.82, 0.03, 1.1, 0.012], 'f4f6f7', [0, 0, 0], { f: 'gloss' }), box([0.88, 0.02, 1.16, 0.008], S, [0, -0.004, 0]), box([0.34, 0.03, 0.26, 0.02], S, [0, 0.012, -0.22]), ...range(3, (i) => tube([[-0.09 + i * 0.09, 0.0, -0.22], [-0.09 + i * 0.09, 0.09, -0.25], [-0.09 + i * 0.09, 0.09, -0.17]], [0.016, 0.014], 'd9a93f', { f: 'metal' }))], [-saddle, 0, 0], [x, y, z]);
  const door = [cut(oblong(0.82, 0.62, 0.06), 0.045, W, [0, 0, 0], { e: 0.012, f: 'satin', h: [oblong(0.2, 0.2, 0.02)] }), cut(oblong(0.5, 0.42, 0.04), 0.03, 'fbfcfc', [0, 0, 0.026], { e: 0.008, h: [oblong(0.2, 0.2, 0.02)] }), box([0.8, 0.05, 0.14, 0.016], W, [0, -0.3, -0.05]), box([0.14, 0.12, 0.03, 0.012], S, [0, 0.35, -0.01]), box([0.07, 0.05, 0.05, 0.01], S, [0.3, 0.33, -0.01], { m: 1 })];
  return {
    parts: [
      ...pose([
...flank, ...flank.map(twin), side(core, 1.3, W, [0, 0, 0], { e: 0.03, f: 'satin', h: [pill] }),
        // The front plate, narrower at its top, with the light in it; the dish in the high back.
        ...pose([cut(rounded([[-0.56, -0.5], [0.56, -0.5], [0.52, 0.02, 0.05], [0.27, 0.5, 0.07], [-0.27, 0.5, 0.07], [-0.52, 0.02, 0.05]]), 0.16, W, [0, 0, 0], { e: 0.05, f: 'satin' }), box([0.14, 0.065, 0.02, 0.009], '6b7076', [0, -0.08, 0.078]), box([0.09, 0.035, 0.022, 0.008], 'ffb02e', [0, -0.08, 0.082], { f: 'glow' })], [-14, 0, 0], [0, 0.86, 1.36]),
        ...pose([box([0.66, 0.4, 0.03, 0.012], S, [0, 0, 0]), box([0.58, 0.32, 0.03, 0.012], 'f4f6f7', [0, 0, 0.004])], [-30, 0, 0], [0, 1.41, -0.735]), ...seat(0, 0.835, 0.4),
        box([0.2, 0.14, 0.12, 0.03], S, [0, 0.4, -1.53]), ...[-1.05, 1.05].map((z) => box([1.4, 0.03, 0.3, 0.012], '9aa0a6', [0, 0.004, z], { f: 'rubber' })),
      ], [0, 0, 0], [0.35, 0.012, -0.4]),
      // The cable out of its back, coiled on the floor, to the plug.
      tube([[0.35, 0.41, -1.94], [0.35, 0.3, -2.2], [0.75, 0.05, -2.3], [1.5, 0.04, -1.9], [1.9, 0.04, -1.1], [1.9, 0.04, -0.3], [1.65, 0.04, 0.5]], [0.04, 0.04], W, { f: 'rubber' }), ...[[0.0, 0.42, 0.04], [0.05, 0.37, 0.1], [-0.03, 0.4, 0.155]].map(([d, r, y]) => ring([r, 0.037], W, [1.62 + d, y, 0.93 + d], { r: FACE, f: 'rubber' })), ring([0.09, 0.02], 'f8f9fa', [1.23, 0.1, 0.94]),
      tube([[1.6, 0.17, 0.53], [1.5, 0.1, 0.44], [1.42, 0.08, 0.7], [1.48, 0.08, 1.5]], [0.037, 0.037], W, { f: 'rubber' }), ...pose([box([0.22, 0.12, 0.42, 0.035], W, [0, 0, 0]), box([0.17, 0.065, 0.26, 0.008], 'c5cad1', [0, 0, 0.32], { f: 'metal' }), box([0.12, 0.012, 0.02, 0.003], '3a3c42', [0, 0.005, 0.446])], [0, 6, 0], [1.5, 0.075, 1.68]),
      ...pose([box([0.9, 0.3, 0.6, 0.13], '2f3137', [0, 0.15, 0], { f: 'satin' }), box([0.5, 0.03, 0.34, 0.012], '3d3f47', [0, 0.3, 0]), box([0.26, 0.02, 0.18, 0.008], '17181b', [0, 0.316, 0]), ...range(4, (i) => box([0.03, 0.014, 0.13, 0.004], 'd9b45a', [-0.084 + i * 0.056, 0.324, 0], { f: 'metal' }))], [0, 28, 0], [-1.35, 0, 0.35]),
      ...pose(door, [-90, 0, 24], [-1.2, 0.13, 1.2]), ...pose(door, [-90, 0, 24], [-0.3, 0.13, 1.6]),
    ],
    view: [-0.5, 0.42],
  };
}

/* ---------- Stone Age Gamer: printed stands, empty. ---------- */
/** Trogg Tech: a thin foot, its back corners round, and two posts that lean back 10 degrees for the cartridge to rest on. */
function troggStand({ w, d, post: [pw, ph, pt], inset, corner, back, sill }) {
  const c = '34363c', line = '43464e', t = 0.05, zp = d / 2 - back;
  const foot = rounded([[-w / 2, d / 2, 0.02], [w / 2, d / 2, 0.02], [w / 2, -d / 2, corner], [-w / 2, -d / 2, corner]].reverse());
  const x = w / 2 - inset - pw / 2, lean = -10;
  return {
    parts: [
      plan(foot, t, c, [0, t / 2, 0], { e: 0.01, f: 'satin' }), ...[0.35, 0.68].map((k) => plan(foot.map(([a, b]) => [a * 1.002, b * 1.002]), 0.004, line, [0, t * k, 0], { e: 0.001 })),
      ...[-x, x].flatMap((px) => pose([
        // A post: rounded at the top, the layers it was printed in, and the fillet at its foot.
        side(rounded([[pt / 2, -0.03], [pt / 2, ph, 0.02], [-pt / 2, ph, pt * 0.55], [-pt / 2, -0.03]]), pw, c, [0, 0, 0], { e: 0.012 }), ...range(Math.floor(ph / 0.035), (i) => box([pw - 0.026, 0.004, pt + 0.0035, 0.001], line, [0, 0.03 + i * 0.033, 0])).slice(0, -1),
        side([[-pt / 2 + 0.01, 0.05], [-pt / 2 - 0.05, 0.0], [-pt / 2 - 0.05, -0.02], [-pt / 2 + 0.01, -0.02]], pw - 0.01, c, [0, 0, 0], { e: 0.004 }),
      ], [lean, 0, 0], [px, t, zp])),
      ...sill,
    ],
    view: [-0.55, 0.36],
  };
}
/** Retro Frog: a trough with a low front and a high leaning back, sloped down behind to the floor; four rubber feet under it. */
function pocketStand() {
  const c = 'e9eaeb', s = 'c9ccd0', W = 1.0;
  return {
    parts: [
      side(rounded([[0.27, 0.02, 0.01], [0.27, 0.19, 0.015], [0.225, 0.19, 0.012], [0.205, 0.075, 0.01], [-0.01, 0.05, 0.01], [-0.085, 0.47, 0.012], [-0.125, 0.47, 0.012], [-0.17, 0.3, 0.12], [-0.29, 0.02, 0.01]]), W, c, [0, 0, 0], { e: 0.008, f: 'satin' }),
      // Low cheeks close the trough's ends.
      side([[0.262, 0.021], [0.262, 0.186], [0.12, 0.186], [0.02, 0.2], [-0.05, 0.26], [-0.1, 0.021]], 0.035, c, [W / 2 - 0.0165, 0, 0], { m: 1, e: 0.007, f: 'satin' }), box([W - 0.09, 0.008, 0.19, 0.003], s, [0, 0.068, 0.1], { r: [6.6, 0, 0] }),
      ...[0.06, 0.1, 0.14].map((y) => box([W - 0.02, 0.003, 0.004, 0.001], s, [0, y, 0.269])), ...[-0.4, 0.4].flatMap((x) => [-0.21, 0.19].map((z) => cyl([0.045, 0.05, 0.024, 0.006], '3a3c42', [x, 0.012, z], { f: 'rubber' }))),
    ],
    view: [-0.5, 0.34],
  };
}
/** Humble Bazooka: a long foot with two walls, both swept down in a curve at one end, for the drive to stand between. */
function odeStand() {
  const c = '34363c', L = 1.6, wall = [...rounded([[-L / 2 + 0.02, 0.02], [L / 2 - 0.02, 0.02], [L / 2 - 0.02, 0.44, 0.08], [-0.32, 0.44]]), ...range(12, (i) => { const a = ((i + 1) / 12) * (PI / 2); return [-0.32 - 0.46 * sin(a), 0.44 - 0.36 * (1 - cos(a))]; })];
  const flare = range(7, (i) => { const a = (i / 6) * (PI / 2); return [0.1 - 0.1 * sin(a), 0.1 - 0.1 * cos(a)]; });
  const skirt = [[0, 0], [0.1, 0], ...flare];
  return {
    parts: [
      plan(oblong(L, 0.62, 0.05), 0.05, c, [0, 0.025, 0], { e: 0.012, f: 'satin' }), cut(wall, 0.05, c, [0, 0, 0.19], { e: 0.012, f: 'satin' }), cut(wall, 0.05, c, [0, 0, -0.19], { e: 0.012, f: 'satin' }),
      // The walls run out into the foot on their outer sides.
      ...[1, -1].map((s) => cut(skirt.map(([a, b]) => [-s * a, b]), L - 0.08, c, [0, 0.045, s * 0.212], { r: [0, 90, 0], e: 0.004, f: 'satin' })), box([L - 0.06, 0.012, 0.32, 0.004], '292b30', [0, 0.052, 0], { f: 'matte' }), ...[-0.11, 0.11].map((z) => box([L - 0.1, 0.008, 0.012, 0.003], '43464e', [0, 0.059, z])),
    ],
    view: [-0.6, 0.42],
  };
}
/** BackTrack: the grey cartridge, and before it a scene of our own: a glowing tank in a base on the Moon, the Earth above. */
function backTrack() {
  const grey = '6d6f86', dark = '4c4e62', moon = 'a9acb6', green = '2f9a57', y0 = 0.1, W = 1.74, H = 1.06;
  const shell = rounded([[-W / 2 + 0.03, 0, 0.03], [W / 2 - 0.03, 0, 0.03], [W / 2 - 0.03, 0.82, 0.02], [W / 2, 0.86, 0.02], [W / 2, H, 0.09], [-W / 2, H, 0.09], [-W / 2, 0.86, 0.02], [-W / 2 + 0.03, 0.82, 0.02]]);
  const bolts = (r, y, n) => range(n, (i) => { const a = (i / n) * 2 * PI; return cut(round(0.02, 8), 0.03, 'dfe8c0', [r * cos(a), y, r * sin(a)], { r: [0, 90 - a * deg, 0], e: 0.008, f: 'metal' }); });
  return {
    parts: [
      cut(shell, 0.2, grey, [0, y0, -0.3], { e: 0.03, f: 'satin' }), ...range(3, (i) => box([1.3, 0.02, 0.02, 0.006], dark, [0, y0 + 0.93 + i * 0.035, -0.2])),
      // Where its picture would be: night, stars, the Earth, and ridges in relief.
      cut(oblong(1.5, 0.76, 0.05, [0, 0.47]), 0.02, '12142a', [0, y0, -0.198], { e: 0.006, f: 'satin' }), ...[[-0.6, 0.74], [-0.42, 0.6], [-0.2, 0.76], [0.12, 0.7], [0.64, 0.76], [0.66, 0.44], [-0.66, 0.5], [-0.05, 0.56]].map(([x, y], i) => cut(star(0.022 + (i % 3) * 0.007, 0.008, 4), 0.012, 'f4f6ff', [x, y0 + y, -0.184], { e: 0.003, f: 'glow' })),
      blob([0.15, 0.15, 0.06], '2f74d0', [0.42, y0 + 0.62, -0.18], { f: 'satin' }), blob([0.07, 0.045, 0.02], '4fae5c', [0.39, y0 + 0.66, -0.127], { r: [0, 0, 24] }), blob([0.05, 0.035, 0.02], '4fae5c', [0.47, y0 + 0.56, -0.128], { r: [0, 0, -30] }), blob([0.07, 0.014, 0.012], 'f2f7ff', [0.4, y0 + 0.585, -0.12], { r: [0, 0, 12] }),
      cut([[-0.74, 0.1], [0.74, 0.1], [0.74, 0.22], [0.52, 0.32], [0.34, 0.24], [0.1, 0.36], [-0.14, 0.26], [-0.4, 0.42], [-0.6, 0.3], [-0.74, 0.34]], 0.03, '6f7380', [0, y0, -0.18], { e: 0.01, f: 'matte' }),
      // Behind: a screw, grip lines and the edge with its contacts.
      disc(0, y0 + 0.62, -0.402, 0.05, 0.012, '2b2c38', { r: [-90, 0, 0] }), disc(0, y0 + 0.62, -0.408, 0.032, 0.012, 'b9bdc5', { r: [-90, 0, 0], f: 'metal' }), ...range(4, (i) => box([1.2, 0.018, 0.014, 0.005], dark, [0, y0 + 0.26 + i * 0.05, -0.401])), box([1.36, 0.02, 0.1, 0.004], '2f7a4c', [0, y0 - 0.004, -0.3]),
      // The Moon's ground, with craters.
      cyl([0.98, 1.02, 0.1, 0.03], moon, [0, 0.05, 0.12], { f: 'matte' }), ...[[-0.62, 0.42, 0.12], [-0.28, 0.76, 0.09], [0.66, 0.34, 0.1], [0.42, 0.78, 0.07], [-0.78, 0.08, 0.06]].flatMap(([x, z, r]) => [ring([r, 0.022], 'bfc2cb', [x, 0.1, z], { r: FACE, f: 'matte' }), cyl([r * 0.9, r * 0.9, 0.01, 0.003], '7d808b', [x, 0.102, z], { f: 'matte' })]), ...[[-0.5, 0.7, 0.05], [0.8, 0.0, 0.07], [0.68, 0.62, 0.04]].map(([x, z, r]) => blob([r, r * 0.7, r * 0.9, 2.6], '8f929d', [x, 0.12, z], { f: 'matte' })),
      // The tank: green collars, yellow light, nothing inside but bubbles.
      ...pose([cyl([0.25, 0.28, 0.14, 0.03], green, [0, 0.07, 0], { f: 'gloss' }), cyl([0.215, 0.23, 0.05, 0.012], 'e4f0d0', [0, 0.16, 0], { f: 'metal' }), cyl([0.185, 0.185, 0.6, 0.01], 'ffc21f', [0, 0.47, 0], { f: 'glow' }), cyl([0.215, 0.215, 0.62, 0.01], 'ffe58a', [0, 0.47, 0], { f: 'clear' }), ...[[-0.09, 0.35], [0.06, 0.47], [-0.03, 0.6], [0.1, 0.66]].map(([x, y]) => blob([0.022, 0.022, 0.015], 'fff3b8', [x, y, 0.17], { f: 'glow' })), cyl([0.23, 0.215, 0.05, 0.012], 'e4f0d0', [0, 0.79, 0], { f: 'metal' }), cyl([0.24, 0.26, 0.13, 0.03], green, [0, 0.87, 0], { f: 'gloss' }), cyl([0.13, 0.17, 0.06, 0.02], '237544', [0, 0.955, 0], { f: 'gloss' }), ...bolts(0.272, 0.07, 10), ...bolts(0.253, 0.87, 10)], [0, 0, 0], [-0.16, 0.1, 0.22]),
      tube([[0.1, 0.17, 0.26], [0.24, 0.14, 0.36], [0.36, 0.15, 0.3], [0.42, 0.2, 0.2]], [0.026, 0.026], '3a3c48', { f: 'rubber' }),
      // Its desk: a slanted panel with lights and a lever.
      box([0.32, 0.24, 0.2, 0.03], '59607a', [0.48, 0.21, 0.12], { f: 'satin' }), ...pose([box([0.34, 0.2, 0.04, 0.012], '39405a', [0, 0, 0]), ...['ff4a3a', 'ffd23f', '43d977'].map((c, i) => blob([0.025, 0.025, 0.016], c, [-0.1 + i * 0.075, 0.045, 0.022], { f: 'glow' })), box([0.2, 0.04, 0.012, 0.005], '5fd0ff', [-0.03, -0.04, 0.022], { f: 'glow' }), cyl([0.012, 0.012, 0.1, 0.004], 'd5d9e2', [0.125, 0, 0.06], { r: FACE, f: 'metal' }), blob([0.024, 0.024, 0.024], 'ff4a3a', [0.125, 0, 0.115], { f: 'gloss' })], [-48, 0, 0], [0.48, 0.37, 0.17]),
    ],
    view: [-0.3, 0.2],
  };
}

export default {
  'g-8bitdo-82cd03': mint2c(), 'g-8bitdo-87ak': clipMicro(), 'g-8bitdo-87cc02': clipPro(), 'g-8bitdo-87ce': clipUltimate(), 'g-8bitdo-87cf': clipSn30(),
  'g-8bitdo-87gc01': arrowKeys(), 'g-8bitdo-88dc02': wristRest(), 'g-8bitdo-88ga03': thumbCaps(),
  'g-powera-1502970-02': cardCase(), 'g-powera-xbpw0077-01': chargeStand(),
  // 40 mm wide with short broad posts; 100 mm wide with taller ones set in from the ends.
  'g-stoneagegamer-sag00npstand-3d-b4': troggStand({ w: 1.0, d: 0.56, post: [0.2, 0.25, 0.09], inset: 0.02, corner: 0.09, back: 0.2, sill: [] }),
  'g-stoneagegamer-sag034497-uc-3r': pocketStand(), 'g-stoneagegamer-sag034728': odeStand(), 'g-stoneagegamer-saggbabktrk': backTrack(),
  'g-stoneagegamer-sagsnesstand-3d-d1': troggStand({ w: 1.4, d: 0.78, post: [0.24, 0.42, 0.12], inset: 0.03, corner: 0.13, back: 0.27, sill: [] }),
};
