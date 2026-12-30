/** Headsets, earbuds, keyboards, webcams, microphones, stands and lights. By eye from the makers' and reviewers' pages; no picture is used. */
import { Euler, Quaternion, Vector3 } from 'three';
import { blob, box, cap, cut, cyl, FACE, hull, ring, rounded, tube, turn } from '../kit.mjs';

const { abs, atan, cos, sin, PI, max, min, sign } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const mix = (a, b, t) => a + (b - a) * t;
const r4 = (v) => +v.toFixed(4);
/** A soft oval: half sizes, how square. */
const oval = (a, b, n = 2, k = 44) => range(k, (i) => { const t = (i * 2 * PI) / k, q = (v) => sign(v) * abs(v) ** (2 / n); return [r4(a * q(cos(t))), r4(b * q(sin(t)))]; });
/** A box with round corners, seen from the front. */
const soft = (a, b, r) => rounded([[-a, -b, r], [a, -b, r], [a, b, r], [-a, b, r]]);

/* ---------- Headsets. Worn facing +z; the wearer's left ear, with the microphone, is at +x. ---------- */
const OUT = [0, 0, -90];
/** An outline drawn as [towards the face, up], with its depth along x; on both ears. */
const ear = (pts, d, c, [x, y, z = 0], { h, ...o } = {}) => {
  const f = (l) => l.map(([a, b]) => [-a, b]).reverse();
  return cut(f(pts), d, c, [x, y, z], { r: [0, 90, 0], m: 1, ...(h ? { h: h.map(f) } : {}), ...o });
};
/** An ear cushion with its opening, and the dark cloth inside. */
const cushion = (a, b, n, c, [x, y], { d = 0.17, rim = 0.16, f = 'soft', inner = '0c0d0f' } = {}) => [
  ear(oval(a, b, n), d, c, [x, y], { h: [oval(a - rim, b - rim, n)], e: min(d * 0.44, rim * 0.46), f }),
  ear(oval(a - rim + 0.05, b - rim + 0.05, n), 0.03, inner, [x + d * 0.36, y], { e: 0.008, f: 'rubber' }),
];
/** A band over the head: how wide, how high, where its legs begin and end, how thick and how deep. */
const over = ({ rx, top, y0, foot, th, d, n = 2.1, e = 0.02, z = 0 }, c, o) => {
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

function gxh5() {
  const y = 0.47, blue = '2577e8';
  return {
    parts: [
      ...cushion(0.37, 0.4, 2, '25272c', [0.47, y], { d: 0.19 }),
      turn([[0, 0], [0.37, 0, 0.02], [0.4, 0.05, 0.02], [0.38, 0.12, 0.03], [0.3, 0.17, 0.02], [0, 0.17]], '2c2e34', [0.55, y, 0], { r: OUT, m: 1, f: 'satin' }),
      ring([0.315, 0.02], blue, [0.712, y, 0], { r: [0, 90, 0], m: 1, f: 'gloss' }),
      // Three blades of blue on a dark hub.
      cyl([0.25, 0.28, 0.05, 0.015], '1a1b1f', [0.735, y, 0], { r: OUT, m: 1, f: 'gloss' }),
      ...[90, 210, 330].map((a) => ear(rounded([[-0.035, 0.05, 0.01], [0.035, 0.05, 0.01], [0.06, 0.2, 0.02], [-0.06, 0.2, 0.02]]).map(([u, v]) => { const t = (a - 90) * PI / 180; return [r4(u * cos(t) - v * sin(t)), r4(u * sin(t) + v * cos(t))]; }), 0.025, blue, [0.765, y], { e: 0.006, f: 'gloss' })),
      ear(rounded([[-0.1, 0, 0.03], [0.1, 0, 0.03], [0.07, 0.42, 0.03], [-0.07, 0.42, 0.03]]), 0.06, '1d1e22', [0.665, 0.72], { e: 0.015, f: 'satin' }),
      over({ rx: 0.72, top: 1.62, y0: 1.08, foot: 1.0, th: 0.06, d: 0.27 }, '2c2e34', { f: 'satin' }),
      crown({ rx: 0.655, top: 1.558, y0: 1.08, th: 0.075, d: 0.24, from: 12, to: 168 }, blue, { f: 'soft' }),
      ...moves([
        cyl([0.075, 0.075, 0.06, 0.015], '1d1e22', [0.79, y - 0.02, 0.0].map((v, i) => v + [0, -0.14, 0.24][i]), { r: OUT }),
        tube([[0.8, y - 0.16, 0.26], [0.8, y - 0.26, 0.48], [0.68, y - 0.33, 0.72], [0.46, y - 0.35, 0.84]], [0.024, 0.02], '1d1e22', { f: 'rubber' }),
        cap([0.05, 0.09], blue, [0.4, y - 0.35, 0.86], { r: [0, 20, 90], f: 'soft' }),
      ]),
      ...lead(0.6, 0.1, blue),
    ],
    joints: [swing([0.79, y - 0.16, 0.24])], view: HEAD,
  };
}

function jbl() {
  const y = 0.48;
  return {
    parts: [
      ...cushion(0.35, 0.42, 2.2, '2b2c30', [0.47, y], { d: 0.2, inner: 'd8571c' }),
      ear(oval(0.34, 0.41, 2.2), 0.13, '2a2b2f', [0.61, y], { e: 0.05, f: 'matte' }),
      // The raised round of each shell, turned in at its edge.
      turn([[0, 0], [0.3, 0, 0.01], [0.3, 0.05, 0.02], [0.265, 0.075, 0.01], [0.25, 0.05, 0.01], [0.235, 0.05, 0.01], [0.215, 0.085, 0.02], [0, 0.095]], '33353a', [0.655, y - 0.02, 0], { r: OUT, m: 1, f: 'satin' }),
      ear(rounded([[-0.115, 0, 0.03], [0.115, 0, 0.03], [0.095, 0.46, 0.05], [-0.095, 0.46, 0.05]]), 0.05, '232428', [0.655, 0.78], { e: 0.015, f: 'gloss' }),
      ear(rounded([[-0.045, 0, 0.01], [0.045, 0, 0.01], [0.045, 0.2, 0.01], [-0.045, 0.2, 0.01]]), 0.02, '3b3d43', [0.682, 0.9], { e: 0.005, f: 'satin' }),
      over({ rx: 0.715, top: 1.63, y0: 1.12, foot: 1.0, th: 0.055, d: 0.29, n: 2.25 }, '2a2b2f', { f: 'matte', e: 0.024 }),
      crown({ rx: 0.655, top: 1.572, y0: 1.12, th: 0.06, d: 0.25, n: 2.25, from: 28, to: 152 }, '1c1d20', { f: 'soft' }),
      cyl([0.05, 0.055, 0.05, 0.015], '1d1e21', [0.68, 0.2, 0.2], { r: OUT }),
      ...moves([
        tube([[0.7, 0.2, 0.2], [0.72, 0.17, 0.36], [0.66, 0.13, 0.62], [0.5, 0.12, 0.82]], [0.022, 0.018], '1d1e21', { f: 'rubber' }),
        cap([0.042, 0.1], '303237', [0.46, 0.12, 0.86], { r: [0, 40, 90], f: 'soft' }),
      ]),
      cyl([0.075, 0.075, 0.05, 0.01], '17181b', [0.63, y - 0.05, -0.335], { r: FACE, f: 'rubber' }),
      ...lead(0.6, 0.1, '1d1e21'),
    ],
    joints: [swing([0.7, 0.2, 0.2])], view: HEAD,
  };
}

/** One shape for both consoles; the colours, the lining and the microphone's place are each edition's own. */
function recon({ shell, dark, tint, cable, up }) {
  const y = 0.5, slit = [[0.42, 0.02], [0.2, -0.01], [0.02, -0.12], [-0.1, -0.24], [-0.13, -0.335]];
  const cupLine = rounded([[-0.3, 0.38, 0.16], [0.2, 0.43, 0.14], [0.44, 0.1, 0.1], [0.38, -0.2, 0.14], [0.02, -0.46, 0.16], [-0.3, -0.36, 0.16], [-0.38, 0, 0.14]]);
  const mic = [0.79, y + 0.02, 0.34], arm = up ? [[0, 0.02, 0], [0.02, 0.2, 0.03], [0.0, 0.42, 0.13], [-0.06, 0.62, 0.27]] : [[0, 0, 0.02], [0.02, -0.08, 0.2], [-0.06, -0.15, 0.4], [-0.2, -0.17, 0.56]];
  return {
    parts: [
      ...cushion(0.35, 0.41, 2.2, '1f2024', [0.46, y], { d: 0.2 }),
      ear(cupLine.map(([a, b]) => [a * 0.95, b * 0.95]), 0.08, dark, [0.58, y], { e: 0.02, f: 'satin' }),
      ear(cupLine, 0.17, shell, [0.69, y], { e: 0.075, f: 'satin' }),
      tube(slit.map(([z, v], i) => [[0.735, 0.773, 0.775, 0.775, 0.765][i], y + v, z * 0.93]), [0.014, 0.014], '08090a', { m: 1, f: 'matte' }),
      ear([[-0.075, 0.1], [0.075, 0.1], [0, -0.05]], 0.02, dark, [0.776, y + 0.12, -0.02], { e: 0.005, f: 'gloss' }),
      // The arm: a ball at the shell and a flat leg up into the band.
      blob([0.055, 0.08, 0.11], tint, [0.675, 0.94, 0], { m: 1, f: 'satin' }),
      ear(rounded([[-0.085, 0, 0.02], [0.085, 0, 0.02], [0.085, 0.3, 0.02], [-0.085, 0.3, 0.02]]), 0.05, tint, [0.68, 0.94], { e: 0.012, f: 'satin' }),
      over({ rx: 0.735, top: 1.66, y0: 1.2, foot: 1.1, th: 0.045, d: 0.31, n: 2.3 }, shell, { f: 'satin', e: 0.015 }),
      over({ rx: 0.688, top: 1.613, y0: 1.2, foot: 1.12, th: 0.07, d: 0.27, n: 2.3 }, tint, { f: 'soft', e: 0.03 }),
      ...[-1, 0, 1].map((i) => ear(rounded([[-0.075, -0.018, 0.006], [0.055, 0.018 - 0.036, 0.006], [0.075, 0.018, 0.006], [-0.055, 0.018, 0.006]]), 0.014, '08090a', [0.735, 1.2 + i * 0.06], { e: 0.003, f: 'matte' })),
      ...moves([
        cyl([0.075, 0.085, 0.09, 0.02], dark, mic, { r: OUT }),
        { ...tube(arm.map((p) => p.map((v, i) => v + mic[i] + (i === 0 ? 0.03 : 0))), [0.034, 0.028], dark, { f: 'satin' }) },
      ]),
      cyl([0.07, 0.07, 0.03, 0.008], dark, [0.6, y - 0.12, -0.36], { r: FACE, f: 'rubber' }),
      ...lead(0.62, 0.12, cable),
    ],
    joints: [up ? { label: 'Bring the microphone down', at: mic, axis: [1, 0, 0], by: 105 } : swing(mic, -105)], view: HEAD,
  };
}

function nightfall() {
  const y = 0.5, hues = ['e8462c', 'ec5a30', 'dd8038', '9fae45', '58b85a', '35a86a'];
  return {
    parts: [
      ...cushion(0.33, 0.44, 2.5, '27282c', [0.47, y], { d: 0.2, rim: 0.15 }),
      ear(oval(0.34, 0.45, 2.6), 0.07, '1c1d20', [0.585, y], { e: 0.02, f: 'gloss' }),
      ear(oval(0.33, 0.44, 2.6), 0.13, '2e3035', [0.665, y], { e: 0.06, f: 'satin' }),
      // The long bar down each shell, which the band's leg grows out of.
      ear(rounded([[-0.13, -0.3, 0.12], [0.13, -0.3, 0.12], [0.11, 0.42, 0.04], [-0.11, 0.42, 0.04]]), 0.05, '232529', [0.735, y + 0.05], { e: 0.02, f: 'gloss' }),
      ear(rounded([[-0.1, 0, 0.03], [0.1, 0, 0.03], [0.08, 0.36, 0.03], [-0.08, 0.36, 0.03]]), 0.055, '2e3035', [0.725, 0.86], { e: 0.015, f: 'satin' }),
      over({ rx: 0.755, top: 1.68, y0: 1.14, foot: 1.05, th: 0.055, d: 0.2, n: 2.2 }, '2e3035', { f: 'satin' }),
      // The strap hangs free below the band; its cloth fades from red to green.
      ...hues.map((c, i) => crown({ rx: 0.685, top: 1.53, y0: 1.1, th: 0.035, d: 0.27, from: 8 + (164 / 6) * i - 0.4, to: 8 + (164 / 6) * (i + 1) + 0.4, e: 0.01 }, c, { f: 'cloth' })),
      box([0.08, 0.09, 0.24, 0.02], '1c1d20', [0.695, 1.17, 0], { m: 1, f: 'satin' }),
      cyl([0.09, 0.09, 0.07, 0.02], '1c1d20', [0.76, y - 0.14, 0.2], { r: OUT, f: 'gloss' }),
      ...moves([
        tube([[0.78, y - 0.14, 0.24], [0.78, y - 0.24, 0.5], [0.66, y - 0.3, 0.74]], [0.032, 0.026], '1c1d20', { f: 'satin' }),
        box([0.12, 0.085, 0.07, 0.03], '34363c', [0.63, y - 0.31, 0.78], { r: [0, 40, 0], f: 'soft' }),
      ]),
      ...lead(0.62, 0.1, '1c1d20'),
    ],
    joints: [swing([0.77, y - 0.14, 0.22])], view: HEAD,
  };
}

function stinger({ shell, plate, pad, dark, accent, lift }) {
  const y = 0.48, mic = [0.72, 0.3, 0.27];
  const arm = lift ? [[0, 0, 0.02], [0.03, 0.12, 0.2], [0.0, 0.28, 0.4], [-0.08, 0.36, 0.55]] : [[0, 0, 0.02], [0.03, -0.1, 0.22], [-0.05, -0.17, 0.42], [-0.2, -0.18, 0.56]];
  return {
    parts: [
      ...cushion(0.4, 0.43, 2, pad, [0.46, y], { d: 0.2, rim: 0.18 }),
      ear(oval(0.38, 0.41, 2), 0.05, dark, [0.575, y], { e: 0.012, f: 'satin' }),
      // An open half ring holds the shell, whose face is cut flat with a bevel round it.
      turn([[0, 0], [0.385, 0, 0.01], [0.39, 0.06, 0.012], [0.32, 0.12, 0.008], [0, 0.125]], shell, [0.595, y, 0], { r: OUT, m: 1, f: 'satin' }),
      cyl([0.255, 0.265, 0.016, 0.006], plate, [0.724, y, 0], { r: OUT, m: 1, f: 'matte' }),
      ear([...range(17, (i) => { const a = ((25 + i * 8.125) * PI) / 180; return [r4(0.455 * cos(a)), r4(0.46 * sin(a))]; }), ...range(17, (i) => { const a = ((155 - i * 8.125) * PI) / 180; return [r4(0.4 * cos(a)), r4(0.405 * sin(a))]; })], 0.09, shell, [0.63, y], { e: 0.014, f: 'satin' }),
      box([0.05, 0.3, 0.09, 0.012], 'a9adb6', [0.635, 1.02, 0], { m: 1, f: 'metal' }),
      ear(rounded([[-0.09, 0, 0.02], [0.09, 0, 0.02], [0.135, 0.2, 0.03], [-0.135, 0.2, 0.03]]), 0.085, dark, [0.65, 1.1], { e: 0.02, f: 'satin' }),
      over({ rx: 0.7, top: 1.64, y0: 1.2, foot: 1.12, th: 0.06, d: 0.27, n: 2.15 }, shell, { f: 'satin' }),
      crown({ rx: 0.638, top: 1.578, y0: 1.2, th: 0.09, d: 0.25, n: 2.15, from: 14, to: 166, e: 0.04 }, pad, { f: 'soft' }),
      cyl([0.075, 0.085, 0.07, 0.016], dark, mic, { r: OUT }),
      cyl([0.035, 0.035, 0.02, 0.006], accent, [0.764, 0.3, 0.27], { r: OUT, f: 'gloss' }),
      ...moves([
        tube(arm.map((p) => p.map((v, i) => v + mic[i])), [0.03, 0.022], dark, { f: 'rubber' }),
        cap([0.048, 0.08], pad, arm[3].map((v, i) => v + mic[i] + [-0.05, 0, 0.03][i]), { r: [0, 30, 90], f: 'soft' }),
      ]),
      ...lead(0.62, 0.08, accent === 'e0e2e6' ? shell : dark),
    ],
    joints: [swing(mic, lift ? 45 : -90)], view: HEAD,
  };
}

function hs35() {
  const y = 0.5, tear = rounded([[-0.26, 0.41, 0.18], [0.24, 0.43, 0.18], [0.37, 0.05, 0.15], [0.26, -0.43, 0.2], [-0.2, -0.44, 0.2], [-0.37, -0.05, 0.15]]);
  return {
    parts: [
      ...cushion(0.36, 0.44, 2.4, '2a2b30', [0.46, y], { d: 0.21, f: 'cloth', rim: 0.17 }),
      ear(tear, 0.15, '2b2d32', [0.63, y], { e: 0.06, f: 'satin' }),
      ear(tear.map(([a, b]) => [a * 0.72, b * 0.76]), 0.05, '34363c', [0.71, y - 0.01], { e: 0.02, f: 'matte' }),
      // The leg is one with the hoop and forks at the shell; a yellow wire shows at the hinge.
      over({ rx: 0.72, top: 1.67, y0: 1.1, foot: 0.93, th: 0.05, d: 0.17, n: 2.15 }, '2b2d32', { f: 'satin' }),
      ear(rounded([[-0.13, 0, 0.03], [0.13, 0, 0.03], [0.085, 0.28, 0.03], [-0.085, 0.28, 0.03]]), 0.07, '202125', [0.69, 0.84], { e: 0.02, f: 'satin' }),
      tube([[0.62, 0.86, 0.09], [0.6, 0.92, 0.05], [0.6, 0.97, 0]], [0.014, 0.014], 'e3cf2e', { m: 1, f: 'gloss' }),
      // The strap the head rests on hangs under the hoop.
      crown({ rx: 0.66, top: 1.555, y0: 1.12, th: 0.05, d: 0.27, from: 6, to: 174, n: 2.15 }, '222328', { f: 'cloth' }),
      ...[0, 1, 2, 3].map((i) => box([0.012, 0.024, 0.09, 0.004], '08090a', [0.662, 1.14 + i * 0.05, 0], { m: 1, f: 'matte' })),
      cyl([0.07, 0.075, 0.05, 0.014], '202125', [0.71, 0.25, 0.22], { r: OUT }),
      ...moves([
        tube([[0.735, 0.25, 0.22], [0.75, 0.2, 0.42], [0.68, 0.15, 0.64], [0.54, 0.13, 0.78]], [0.026, 0.02], '202125', { f: 'rubber' }),
        box([0.11, 0.06, 0.05, 0.02], '3a3c42', [0.51, 0.13, 0.81], { r: [0, 40, 0], f: 'satin' }),
      ]),
      cyl([0.05, 0.05, 0.03, 0.008], '3a3c42', [0.63, 0.4, -0.35], { r: FACE, f: 'rubber' }),
      ...lead(0.6, 0.1, '202125'),
    ],
    joints: [swing([0.72, 0.25, 0.22])], view: HEAD,
  };
}

/** The three Arctis: a thin arch, a strap under it and round plates. What each has of its own is passed in. */
function nova({ strap, plate, rim, mic, cable, flare }) {
  const y = 0.47, at = [0.67, 0.27, 0.27];
  const arm = { in: [[0, 0, 0], [0.01, -0.02, 0.09]], down: [[0, 0, 0], [0.03, -0.1, 0.2], [-0.03, -0.16, 0.42], [-0.16, -0.15, 0.58]], up: [[0, 0, 0], [0.02, 0.1, 0.24], [0.02, 0.4, 0.36], [0, 0.66, 0.36]] }[mic];
  const tip = arm.at(-1).map((v, i) => v + at[i]);
  return {
    parts: [
      ...cushion(0.38, 0.42, 2.1, '26272c', [0.45, y], { d: 0.2, f: 'cloth', rim: 0.17 }),
      ear(oval(0.385, 0.425, 2.1), 0.12, '2a2b30', [0.6, y], { e: 0.05, f: 'gloss' }),
      cyl([0.3, 0.33, 0.05, 0.02], '202125', [0.67, y, 0], { r: OUT, m: 1, f: 'gloss' }),
      ring([0.292, 0.009], rim, [0.695, y, 0], { r: [0, 90, 0], m: 1, f: 'satin' }),
      cyl([0.255, 0.265, 0.024, 0.008], plate, [0.7, y, 0], { r: OUT, m: 1, f: 'matte' }),
      ear(rounded([[-0.09, 0, 0.03], [0.09, 0, 0.03], [0.07, 0.26, 0.03], [-0.07, 0.26, 0.03]]), 0.05, '232428', [0.655, 0.8], { e: 0.015, f: 'gloss' }),
      over({ rx: 0.7, top: 1.66, y0: 1.14, foot: 0.98, th: 0.045, d: 0.2, n: 2.25, e: 0.018 }, '2a2b30', { f: 'gloss' }),
      crown({ rx: 0.645, top: 1.54, y0: 1.08, th: 0.03, d: 0.25, n: 2.2, from: 4, to: 176, e: 0.012 }, strap, { f: 'cloth' }),
      ...[0, 1, 2].map((i) => cyl([0.02, 0.02, 0.014, 0.004], '6c7079', [0.642, 1.1 + i * 0.05, 0], { r: OUT, m: 1, f: 'metal' })),
      cyl([0.05, 0.055, 0.03, 0.01], '17181b', [0.665, 0.27, 0.27], { r: OUT }),
      ...moves([
        tube(arm.map((p) => p.map((v, i) => v + at[i])), [0.022, 0.018], '1d1e22', { f: 'rubber' }),
        mic === 'in' ? box([0.05, 0.07, 0.05, 0.02], '34363c', tip) : box([0.05, 0.12, 0.09, 0.02], '34363c', tip.map((v, i) => v + (mic === 'up' ? [0, 0.05, 0.01] : [-0.03, 0, 0.02])[i]), { r: mic === 'up' ? [0, 0, 0] : [90, 0, -40] }),
      ]),
      ...(flare ? [cyl([0.055, 0.055, 0.03, 0.008], flare, [0.6, 0.45, -0.37], { r: FACE, f: 'rubber' })] : [cyl([0.055, 0.055, 0.03, 0.008], '3a3c42', [0.6, 0.45, -0.37], { r: FACE, f: 'rubber' })]),
      ...lead(0.6, 0.09, cable),
    ],
    joints: [mic === 'in' ? { label: 'Pull out the microphone', at, to: [0.02, -0.02, 0.2] } : swing(at, mic === 'up' ? 100 : -100)], view: HEAD,
  };
}

function kraken() {
  const y = 0.48;
  return {
    parts: [
      ...cushion(0.42, 0.44, 2, '26272b', [0.45, y], { d: 0.21, rim: 0.19 }),
      turn([[0, 0], [0.42, 0, 0.02], [0.425, 0.07, 0.02], [0.37, 0.13, 0.03], [0, 0.15]], '2a2b2f', [0.55, y, 0], { r: OUT, m: 1, f: 'matte' }),
      // Rings of fine holes round the glossy middle, which glows at its edge.
      ...[0.33, 0.302, 0.274, 0.246].map((r) => ring([r, 0.006], '0b0c0e', [r4(0.55 + 0.13 + 0.02 * (1 - r / 0.37)), y, 0], { r: [0, 90, 0], m: 1, f: 'matte' })),
      cyl([0.2, 0.21, 0.03, 0.01], '0f1012', [0.705, y, 0], { r: OUT, m: 1, f: 'gloss' }),
      ring([0.205, 0.012], '3fdc4c', [0.713, y, 0], { r: [0, 90, 0], m: 1, f: 'glow' }),
      cyl([0.085, 0.09, 0.012, 0.004], '37c545', [0.724, y, 0], { r: OUT, m: 1, f: 'glow' }),
      ear(rounded([[-0.21, 0, 0.05], [0.21, 0, 0.05], [0.075, 0.18, 0.05], [0.065, 0.4, 0.02], [-0.065, 0.4, 0.02], [-0.075, 0.18, 0.05]]), 0.055, '303136', [0.635, 0.82], { e: 0.018, f: 'satin' }),
      ear(rounded([[-0.15, 0, 0.04], [0.15, 0, 0.04], [0.155, 0.26, 0.04], [-0.155, 0.26, 0.04]]), 0.09, '303136', [0.665, 1.08], { e: 0.025, f: 'satin' }),
      over({ rx: 0.7, top: 1.66, y0: 1.24, foot: 1.2, th: 0.06, d: 0.29, n: 2.15 }, '2a2b2f', { f: 'soft', e: 0.028 }),
      crown({ rx: 0.638, top: 1.598, y0: 1.24, th: 0.1, d: 0.29, n: 2.15, from: 10, to: 170, e: 0.045 }, '232428', { f: 'soft' }),
      cyl([0.06, 0.07, 0.06, 0.015], '1b1c1f', [0.65, 0.22, 0.27], { r: OUT }),
      ...moves([
        tube([[0.67, 0.22, 0.27], [0.7, 0.14, 0.44], [0.64, 0.1, 0.68], [0.46, 0.14, 0.86]], [0.024, 0.02], '1b1c1f', { f: 'rubber' }),
        box([0.13, 0.08, 0.06, 0.028], '303136', [0.42, 0.15, 0.89], { r: [0, 35, 0], f: 'satin' }),
        ring([0.03, 0.007], '3fdc4c', [0.45, 0.15, 0.93], { r: [0, 35, 0], f: 'glow' }),
      ]),
      ...lead(0.6, 0.08, '1b1c1f'),
    ],
    joints: [swing([0.67, 0.22, 0.27])], view: HEAD,
  };
}

function hs55() {
  const y = 0.5;
  return {
    parts: [
      ...cushion(0.36, 0.45, 2.6, '202125', [0.45, y], { d: 0.21, rim: 0.17 }),
      ear(oval(0.35, 0.44, 2.7), 0.09, '2a2b30', [0.58, y], { e: 0.03, f: 'satin' }),
      ear(oval(0.3, 0.385, 2.7), 0.09, '34363c', [0.65, y], { e: 0.04, f: 'matte' }),
      ear(oval(0.2, 0.27, 2.6), 0.02, '232428', [0.698, y], { e: 0.006, f: 'gloss' }),
      // Straight flat arms, sliding into a band that is upholstered all over.
      ear(rounded([[-0.075, -0.12, 0.05], [0.075, -0.12, 0.05], [0.075, 0.42, 0.02], [-0.075, 0.42, 0.02]]), 0.04, '3b3e45', [0.655, 0.86], { e: 0.012, f: 'metal' }),
      cyl([0.04, 0.04, 0.02, 0.006], '6c7079', [0.682, 0.8, 0], { r: OUT, m: 1, f: 'metal' }),
      over({ rx: 0.71, top: 1.66, y0: 1.2, foot: 1.16, th: 0.11, d: 0.28, n: 2.3, e: 0.05 }, '26272c', { f: 'soft' }),
      over({ rx: 0.72, top: 1.67, y0: 1.2, foot: 1.12, th: 0.03, d: 0.2, n: 2.3, e: 0.012 }, '34363c', { f: 'satin' }),
      box([0.05, 0.1, 0.03, 0.01], '45484f', [0.58, y + 0.02, -0.352], { f: 'rubber' }),
      cyl([0.08, 0.085, 0.05, 0.014], '202125', [0.665, 0.25, 0.2], { r: OUT }),
      ...moves([
        tube([[0.69, 0.25, 0.24], [0.71, 0.19, 0.46], [0.6, 0.14, 0.7]], [0.03, 0.026], '202125', { f: 'satin' }),
        blob([0.075, 0.05, 0.05], '3a3c42', [0.55, 0.13, 0.76], { r: [0, 40, 0], f: 'soft' }),
      ]),
      ...lead(0.58, 0.09, '202125'),
    ],
    joints: [swing([0.68, 0.25, 0.2])], view: HEAD,
  };
}

function g321() {
  const y = 0.53, plate = rounded([[-0.27, 0.36, 0.08], [0.24, 0.42, 0.1], [0.36, 0.08, 0.08], [0.27, -0.4, 0.12], [-0.16, -0.45, 0.12], [-0.36, -0.1, 0.1]]);
  return {
    parts: [
      ...cushion(0.38, 0.49, 2.3, '35373d', [0.44, y], { d: 0.24, f: 'cloth', rim: 0.17 }),
      ear(plate.map(([a, b]) => [a * 1.0, b * 1.0]), 0.1, '26272b', [0.6, y], { e: 0.03, f: 'satin' }),
      ear(plate.map(([a, b]) => [a * 0.8, b * 0.8]), 0.06, '303237', [0.65, y], { e: 0.028, f: 'gloss' }),
      // One leg from the shell's back edge runs up into a hoop wrapped in cloth; violet marks the inside.
      over({ rx: 0.69, top: 1.7, y0: 1.12, foot: 0.86, th: 0.045, d: 0.13, n: 2.05 }, '34363c', { f: 'satin' }),
      over({ rx: 0.706, top: 1.72, y0: 1.18, foot: 1.14, th: 0.12, d: 0.25, n: 2.05, e: 0.052 }, '35373d', { f: 'cloth' }),
      box([0.03, 0.12, 0.09, 0.01], '8b6cf0', [0.638, 1.06, 0], { m: 1, f: 'satin' }),
      cyl([0.07, 0.075, 0.05, 0.014], '1c1d20', [0.685, 0.3, 0.14], { r: OUT }),
      ...moves([
        box([0.045, 0.06, 0.5, 0.02], '1c1d20', [0.715, 0.225, 0.4], { r: [16, 0, 0], f: 'satin' }),
        box([0.05, 0.05, 0.05, 0.015], '8b6cf0', [0.715, 0.157, 0.64], { r: [16, 0, 0] }),
      ]),
      ...[0, 1, 2].map((i) => box([0.05, i ? 0.035 : 0.08, 0.02, 0.008], '4a4d54', [0.6, 0.4 + i * 0.09, -0.335 + i * 0.002], { r: [0, 0, 0] })),
    ],
    joints: [swing([0.7, 0.3, 0.14], -105)], view: HEAD,
  };
}

/* ---------- Earbuds, laid out on their cable. ---------- */
/** One bud: shell, collar and soft tip, its tip pointing to -x (the right one is the mirror). */
const bud = (x, y, z, { shell, face, tip, trim }) => {
  const IN = [0, 0, 90];
  return [
    turn([[0, -0.1], [0.13, -0.1, 0.03], [0.175, -0.03, 0.03], [0.17, 0.05, 0.03], [0.09, 0.13, 0.03], [0.07, 0.2, 0.01], [0, 0.2]], shell, [x, y, z], { r: IN, m: 1, f: 'satin' }),
    cyl([0.105, 0.115, 0.02, 0.006], face, [x + 0.106, y, z], { r: OUT, m: 1, f: 'gloss' }),
    ring([0.118, 0.009], trim, [x + 0.102, y, z], { r: [0, 90, 0], m: 1, f: 'metal' }),
    turn([[0.075, 0], [0.155, 0.02, 0.012], [0.15, 0.07, 0.03], [0.1, 0.17, 0.04], [0.045, 0.185, 0.01], [0.04, 0.12]], tip, [x - 0.14, y, z], { r: IN, m: 1, f: 'rubber' }),
    cyl([0.034, 0.045, 0.2, 0.012], shell, [x + 0.03, y - 0.13, z - 0.1], { r: [35, 0, 0], m: 1, f: 'rubber' }),
  ];
};
function buds3() {
  const c = '2a2b30', w = '26272b';
  return {
    parts: [
      ...bud(0.42, 0.24, 0.55, { shell: c, face: '3c3e45', tip: '4b4e56', trim: '8d929c' }),
      // Flat cables meet at the splitter, then the control, two loops and a straight plug.
      tube([[0.45, 0.05, 0.4], [0.44, 0.03, 0.2], [0.24, 0.025, 0.02], [0.03, 0.03, -0.12]], [0.019, 0.019], w, { m: 1, f: 'rubber' }),
      box([0.11, 0.05, 0.16, 0.022], '34363c', [0, 0.03, -0.16], { f: 'satin' }),
      box([0.1, 0.055, 0.3, 0.024], '34363c', [0.45, 0.04, 0.12], { f: 'gloss' }), box([0.06, 0.012, 0.07, 0.005], '7d828c', [0.45, 0.071, 0.12]), cyl([0.01, 0.01, 0.01, 0.002], '08090a', [0.45, 0.068, 0.22]),
      tube([[0, 0.025, -0.2], [0.06, 0.025, -0.36], [0.42, 0.025, -0.44], [0.5, 0.025, -0.74], [0.1, 0.03, -0.92], [-0.38, 0.03, -0.78], [-0.42, 0.04, -0.46], [-0.06, 0.06, -0.36], [0.3, 0.075, -0.5], [0.32, 0.07, -0.72], [0, 0.07, -0.82], [-0.34, 0.05, -0.62], [-0.62, 0.03, -0.44], [-0.74, 0.04, -0.2]], [0.022, 0.022], w, { f: 'rubber' }),
      cyl([0.04, 0.032, 0.2, 0.012], '34363c', [-0.765, 0.045, -0.08], { r: FACE, f: 'satin' }),
      cyl([0.022, 0.024, 0.16, 0.006], 'c9ccd4', [-0.765, 0.045, 0.08], { r: FACE, f: 'metal' }), cyl([0.012, 0.022, 0.03, 0.006], 'c9ccd4', [-0.765, 0.045, 0.17], { r: FACE, f: 'metal' }),
      ...[0.03, 0.075].map((z) => ring([0.022, 0.005], '17181b', [-0.765, 0.045, z + 0.02], { f: 'matte' })),
    ],
    view: [-0.4, 0.62],
  };
}
function buds3s() {
  const c = '303238', w = '26272b', Z = -0.42;
  return {
    parts: [
      ...bud(0.34, 0.24, 0.5, { shell: c, face: '17181b', tip: '1e1f23', trim: 'd2392f' }),
      ...[1, -1].map((s) => blob([0.03, 0.09, 0.05], '1e1f23', [s * 0.36, 0.41, 0.46], { r: [-20, 0, 0], f: 'rubber' })),
      // The hard case behind, open at its zip.
      cut(oval(0.62, 0.36, 2.7), 0.17, '2c2e33', [0, 0.085, Z], { r: [90, 0, 0], e: 0.06, f: 'cloth' }),
      cut(oval(0.56, 0.3, 2.7), 0.02, '1a1b1f', [0, 0.17, Z], { r: [90, 0, 0], e: 0.004, f: 'soft' }),
      cut(oval(0.62, 0.36, 2.7), 0.13, '2c2e33', [0, 0.53, Z - 0.42], { r: [-14, 0, 0], e: 0.055, f: 'cloth' }),
      cut(oval(0.54, 0.28, 2.7), 0.02, '1a1b1f', [0, 0.546, Z - 0.353], { r: [-14, 0, 0], e: 0.004, f: 'soft' }),
      box([0.5, 0.1, 0.05, 0.02], '232428', [0, 0.18, Z - 0.35], { f: 'cloth' }),
      ring([0.045, 0.01], 'c03028', [0.66, 0.1, Z + 0.04], { r: [0, 90, 0], f: 'satin' }),
      // The cable coils in the case and comes out to its control and its bent plug.
      ...[0, 1].map((i) => cut(oval(0.4 - i * 0.05, 0.2 - i * 0.03, 2.2), 0.04, w, [0, 0.195 + i * 0.025, Z], { r: [90, 0, 0], h: [oval(0.355 - i * 0.05, 0.155 - i * 0.03, 2.2)], e: 0.018, f: 'rubber' })),
      tube([[0.35, 0.05, 0.36], [0.3, 0.025, 0.2], [0.1, 0.025, 0.12], [0, 0.03, 0.06]], [0.018, 0.018], w, { m: 1, f: 'rubber' }),
      tube([[0, 0.03, 0.08], [-0.02, 0.1, -0.02], [-0.05, 0.22, -0.12], [-0.12, 0.22, -0.25]], [0.02, 0.02], w, { f: 'rubber' }),
      box([0.085, 0.045, 0.12, 0.02], '3a3c43', [0, 0.035, 0.08], { f: 'satin' }),
      tube([[0.25, 0.2, -0.28], [0.52, 0.2, -0.16], [0.72, 0.05, 0.02], [0.8, 0.045, 0.14]], [0.02, 0.02], w, { f: 'rubber' }),
      box([0.12, 0.06, 0.34, 0.028], '3a3c43', [0.8, 0.045, 0.32], { f: 'gloss' }), ...[-0.09, 0, 0.09].map((z, i) => box([0.06, 0.014, 0.055, 0.006], i === 1 ? 'c03028' : '8b9099', [0.8, 0.079, 0.32 + z])),
      tube([[0.8, 0.04, 0.48], [0.78, 0.03, 0.62], [0.6, 0.03, 0.74], [0.34, 0.03, 0.8]], [0.02, 0.02], w, { f: 'rubber' }),
      box([0.2, 0.055, 0.1, 0.022], '3a3c43', [0.24, 0.035, 0.81], { f: 'satin' }), box([0.075, 0.042, 0.12, 0.018], 'c9ccd4', [0.19, 0.035, 0.9], { f: 'metal' }),
    ],
    view: [-0.4, 0.55],
  };
}

/* ---------- Keyboards. 1 = 100 mm; a key's pitch is 19.05 mm. ---------- */
const U = 0.1905;
const sum = (list) => list.reduce((a, b) => a + b, 0);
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
const numpad = (x, z) => [...row(ones(4), x, z, 1), ...rowsOf([ones(3), ones(3), ones(3)], x, z + 1, 2), ...row([2, 1], x, z + 4, 5), [x + 3.5, z + 2, 1, 2, 2], [x + 3.5, z + 4, 1, 2, 4]];
const full = (gap) => [...tkl(gap), ...numpad(18.5, 1 + gap)];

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
const RAINBOW = ['f0473a', 'f7822b', 'f5c62c', '9bdc3c', '3fd06a', '2fcfc0', '35a4f0', '4a68f0', '8a52ea', 'd446cf'];
const flat = (c, x, y, z, r, h, o) => cyl([r, r * 1.05, h, min(0.012, h / 3)], c, [x, y, z], o);
const pip = (c, x, y, z, w = 0.025, f = 'glow') => box([w, 0.012, 0.025, 0.004], c, [x, y, z], { f });

const ornata = () => board({
  // Low, wide keys lit green, and the long rest for the wrists as part of it.
  keys: full(0.25), body: '24262a', low: 0.09, slope: 0.045, back: 0.1, cap: { c: '2d2f35', h: 0.065, side: 0.034, up: 0.02, r: 0.014 },
  glow: [{ x: [0, 15], z: [0, 6.25], hues: ['2fd046'] }, { x: [15.25, 18.25], z: [0, 6.25], hues: ['2fd046'] }, { x: [18.5, 22.5], z: [1.25, 6.25], hues: ['2fd046'] }],
  add: (on, { mid, W, b }) => [
    cut([[-b - 0.72, 0], [-b - 0.01, 0], [-b - 0.01, on(b) + 0.02], [-b - 0.3, on(b) + 0.03], [-b - 0.72, 0.05]], W - 0.02, '2f3137', [mid, 0, 0], { r: [0, 90, 0], e: 0.02, f: 'matte' }),
    box([3 * U, 0.05, 2 * U - 0.01, 0.01], '24262a', [16.75 * U, on(3.75 * U), 3.75 * U]),
    ...[15.72, 17.78].map((x) => box([U * 0.96, 0.05, U, 0.01], '24262a', [x * U, on(4.75 * U), 4.75 * U])),
    ...range(4, (i) => pip(i === 3 ? 'e8483c' : '49e35c', (19.4 + i * 0.75) * U, on(0.4 * U) + 0.004, 0.4 * U)),
    wire(11 * U, 0.1, -0.1),
  ],
});

const seventyFive = [
  ...row([1, -0.25, ...ones(4), -0.25, ...ones(4), -0.25, ...ones(4)], 0, 0, 0),
  ...rowsOf([[...ones(13), 2, 1], [1.5, ...ones(12), 1.5, 1], [1.75, ...ones(11), 2.25, 1], [2.25, ...ones(10), 1.75, 1, 1], [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, -0.5, 1, 1, 1]], 0, 1.2, 1),
];
const gmbk = () => board({
  keys: seventyFive, body: '26272b', bodyF: 'matte', low: 0.17, slope: 0.09, e: 0.04, cap: { c: '2a2c31', side: 0.04, h: 0.12 },
  glow: [{ x: [0, 13.75], z: [0, 1.05], hues: RAINBOW }, { x: [0, 16], z: [1.15, 6.2], hues: RAINBOW }],
  add: (on, { W, mid, b, a, across }) => [
    // The orange plate and the knob beside it; a blade of light down each side.
    box([0.33, 0.03, 0.19, 0.014], 'f29a2e', [14.6 * U, on(0.5 * U) + 0.02, 0.5 * U], { r: [5, 0, 0], f: 'satin' }),
    flat('1d1e22', 15.45 * U, on(0.5 * U) + 0.1, 0.45 * U, 0.1, 0.17, { f: 'rubber' }), flat('34363c', 15.45 * U, on(0.5 * U) + 0.19, 0.45 * U, 0.08, 0.02, { f: 'gloss' }),
    ...[mid - W / 2, mid + W / 2].map((x) => cut([[-b + 0.12, 0.1], [-a - 0.2, 0.17], [-a - 0.12, 0.2], [-b + 0.3, 0.14]], 0.02, 'f3eefc', [x, 0, 0], { r: [0, 90, 0], e: 0.004, f: 'glow' })),
    wire(across / 2, 0.16, -0.08),
  ],
});

const wheelBox = (x, y, z, w) => [
  box([w + 0.05, 0.05, 0.2, 0.02], '141518', [x, y, z], { f: 'gloss' }),
  cyl([0.085, 0.085, w, 0.012], '4a4d54', [x, y - 0.012, z], { r: [0, 0, 90], f: 'rubber' }),
  ...[-0.3, -0.1, 0.1, 0.3].map((i) => box([w * 0.94, 0.01, 0.01, 0.002], '1b1c1f', [x, y - 0.012 + 0.086 * cos(i * 2), z + 0.086 * sin(i * 2)])),
];
const COOL = ['f2a02c', 'e8d23a', '7ddc48', '3fd08a', '2fc4e0', '3f86f0', '6a5cf0', 'b04ce6'];
const apexTkl = ({ body = '2c2e34', cap = '26282d', key = '3a3d44', cable } = {}) => board({
  // Tall keys on a plain deck with square shoulders; a roller and one long button stand over the arrows' block.
  keys: tkl(0.3, false), body, low: 0.15, slope: 0.09, back: 0.12, right: 0.12, left: 0.12, front: 0.12, e: 0.045, cap: { c: cap, side: 0.042, h: 0.12, f: 'matte' },
  glow: [{ x: [0, 15], z: [0, 6.3], hues: COOL.slice(0, 7) }, { x: [15.25, 18.25], z: [1.3, 3.3], hues: ['b04ce6'] }, { x: [15.25, 18.25], z: [5.3, 6.3], hues: ['b04ce6'] }, { x: [16.25, 17.25], z: [4.3, 5.4], hues: ['b04ce6'] }],
  add: (on, { across }) => [
    ...wheelBox(17.3 * U, on(0.3 * U) + 0.02, 0.38 * U, 0.26),
    box([0.24, 0.05, 0.11, 0.03], key, [15.95 * U, on(0.3 * U) + 0.01, 0.4 * U], { f: 'gloss' }), box([0.1, 0.012, 0.018, 0.004], 'f2f5fa', [15.95 * U, on(0.3 * U) + 0.038, 0.4 * U], { f: 'glow' }),
    ...[0, 1, 2].map((i) => pip(i ? '6c7079' : 'f2f5fa', (15.6 + i * 0.4) * U, on(1.1 * U) + 0.004, 1.05 * U, 0.018)),
    wire(across / 2, 0.16, -0.12, cable),
  ],
});
const apexFull = () => board({
  keys: full(0.3), body: '2c2e34', low: 0.13, slope: 0.09, back: 0.16, right: 0.12, left: 0.12, front: 0.1, e: 0.045, cap: { c: '24262b', side: 0.042, h: 0.11 },
  glow: [{ x: [0, 15], z: [0, 6.3], hues: ['f0473a', 'f5a62c', 'd8dc3c', '4fd05a', '2fcfc0', '35a4f0'] }, { x: [15.25, 18.25], z: [0, 6.3], hues: ['5a5cf0'] }, { x: [18.5, 22.5], z: [1.3, 6.3], hues: ['8a52ea', 'd446cf'] }],
  add: (on, { mid, W, b }) => [
    box([3 * U, 0.05, 2 * U - 0.01, 0.01], '2c2e34', [16.75 * U, on(3.8 * U), 3.8 * U]),
    ...[15.72, 17.78].map((x) => box([U * 0.96, 0.05, U, 0.01], '2c2e34', [x * U, on(4.8 * U), 4.8 * U])),
    ...wheelBox(22 * U, on(0) + 0.02, 0.0, 0.2),
    box([0.21, 0.04, 0.1, 0.03], '1d1e22', [22 * U, on(0.85 * U) + 0.01, 0.87 * U], { f: 'gloss' }), box([0.09, 0.012, 0.018, 0.004], 'f2f5fa', [22 * U, on(0.85 * U) + 0.033, 0.87 * U], { f: 'glow' }),
    ...range(2, (i) => pip(i ? '6c7079' : 'f2f5fa', (18.7 + i * 0.65) * U, on(0.8 * U) + 0.004, 0.87 * U, 0.018)),
    // The magnetic rest lies a finger's width in front.
    cut([[-b - 0.78, 0], [-b - 0.03, 0], [-b - 0.03, 0.14], [-b - 0.14, 0.15], [-b - 0.78, 0.07]], W - 0.02, '34363c', [mid, 0, 0], { r: [0, 90, 0], e: 0.03, f: 'rubber' }),
    wire(10 * U, 0.16, -0.16),
  ],
});

const compact96 = [
  ...row([1, -0.8, ...ones(4), -0.45, ...ones(4), -0.45, ...ones(4)], 0, 0, 0), ...row(ones(4), 15.2, 0, 0),
  ...rowsOf([[...ones(13), 2], [1.5, ...ones(12), 1.5], [1.75, ...ones(11), 2.25], [2.25, ...ones(10), 1.75, 1], [1.25, 1.25, 1.25, 6.25, 1, 1, 1, 1, 1]], 0, 1.3, 1),
  ...row(ones(4), 15.2, 1.3, 1), ...rowsOf([ones(3), ones(3), ones(3), ones(3)], 15.2, 2.3, 2), [18.7, 3.3, 1, 2, 2], [18.7, 5.3, 1, 2, 4],
];
const eve = () => board({
  // Everything in one block, and four small keys in the wide edge on the left.
  keys: compact96, left: 0.3, right: 0.12, back: 0.16, front: 0.13, body: '2b2d32', bodyF: 'matte', low: 0.14, slope: 0.075, e: 0.05, cap: { c: '26282d', side: 0.036, h: 0.12 },
  glow: [{ x: [0, 15], z: [0, 6.3], hues: ['e2382e', 'e2382e', 'e2453a'] }, { x: [15.2, 19.2], z: [0, 6.3], hues: ['e2382e'] }],
  add: (on) => [
    ...range(4, (i) => box([0.13, 0.06, 0.12, 0.02], '3d4047', [-0.17, on((2.2 + i * 1.05) * U) + 0.02, (2.2 + i * 1.05) * U], { r: [4.3, 0, 0], f: 'satin' })),
    ...range(3, (i) => pip(i ? '6c7079' : 'f2f5fa', (16.4 + i * 0.8) * U, on(-0.09) + 0.004, -0.09, 0.022)),
    wire(3 * U, 0.16, -0.15),
  ],
});

const sk30 = () => board({
  keys: [...row(ones(3), 0, 0, 0), ...rowsOf([ones(3), ones(3)], 0, 1.2, 1), ...row([1], 1, 4.1, 4), ...row(ones(3), 0, 5.1, 5), ...row(ones(4), 3.3, 1.1, 1), ...rowsOf([ones(3), ones(3), ones(3)], 3.3, 2.1, 2), ...row([2, 1], 3.3, 5.1, 5), [6.8, 3.1, 1, 2, 2], [6.8, 5.1, 1, 2, 4]],
  body: '2b2d32', low: 0.19, slope: 0.1, left: 0.12, right: 0.12, back: 0.12, front: 0.13, e: 0.07,
  cap: { h: 0.15, side: 0.022, r: 0.035, c: (k, i) => (i < 3 || (i > 8 && i < 13) ? 'dfe1e6' : i < 9 || (i > 12 && i < 17) || i > 27 ? '565a63' : '33353b') },
  view: [-0.42, 0.68],
  add: (on, { tilt }) => [
    // Two bars of light, the little screen and the knob.
    ...[0.75, 2.25].map((x) => box([1.35 * U, 0.03, 0.05, 0.02], 'cfe0ff', [x * U, on(3.65 * U) + 0.01, 3.65 * U], { r: [tilt, 0, 0], f: 'glow' })),
    box([2.5 * U, 0.04, 0.9 * U, 0.02], '0b0c10', [4.55 * U, on(0.5 * U) + 0.02, 0.5 * U], { r: [tilt, 0, 0], f: 'gloss' }),
    ring([0.045, 0.007], '45d0f0', [3.95 * U, on(0.5 * U) + 0.042, 0.5 * U], { r: [90 + tilt, 0, 0], f: 'glow' }),
    ...[['5fe08a', 0.32], ['f0a04a', 0.62]].map(([c, z], i) => box([0.13 + i * 0.05, 0.01, 0.022, 0.004], c, [5.05 * U, on(z * U) + 0.043, z * U], { r: [tilt, 0, 0], f: 'glow' })),
    flat('3c3f46', 6.75 * U, on(0.5 * U) + 0.1, 0.5 * U, 0.115, 0.19, { f: 'metal' }), flat('24262b', 6.75 * U, on(0.5 * U) + 0.2, 0.5 * U, 0.09, 0.02, { f: 'satin' }),
    box([0.03, 0.02, 0.05, 0.006], 'dfe1e6', [6.75 * U, on(0.5 * U) + 0.21, 0.36 * U]),
  ],
});

const sixtyFive = rowsOf([[...ones(13), 2, 1], [1.5, ...ones(12), 1.5, 1], [1.75, ...ones(11), 2.25, 1], [2.25, ...ones(10), 1.75, 1, 1], [1.25, 1.25, 1.25, 6.25, 1, 1, 1, 1, 1, 1]], 0, 0, 1);
const k752 = () => board({
  // Coffee, cream and slate keys in a brown case; a ribbon of light along the back, a loop on the left.
  keys: sixtyFive, body: '4a2c24', bodyF: 'satin', low: 0.22, slope: 0.12, back: 0.2, left: 0.1, right: 0.1, e: 0.03,
  cap: {
    h: 0.14, side: 0.018, r: 0.028,
    c: ([x, z, w]) => {
      const n = Math.floor(z);
      if (w > 6 || (n === 0 && x < 1) || (n === 2 && w === 2.25) || (n === 3 && x > 13.9 && x < 15) || (n === 4 && x > 12.9)) return 'e9d9ae';
      return x > 15 || w > 1 || n === 4 ? '5c6068' : '55342a';
    },
  },
  add: (on, { W, mid, a, tilt, across }) => [
    ...RAINBOW.map((c, i) => box([W / 10 + 0.001, 0.035, 0.1, 0.006], c, [mid + ((i - 4.5) * W) / 10, on(a) + 0.005, a + 0.07], { r: [tilt, 0, 0], f: 'glow' })),
    box([0.04, 0.05, 0.62, 0.02], 'b98a4a', [mid - W / 2 - 0.05, on(0.35) - 0.06, 0.38], { f: 'metal' }), ...[0.09, 0.67].map((z) => box([0.09, 0.05, 0.05, 0.015], 'b98a4a', [mid - W / 2 - 0.02, on(0.35) - 0.06, z], { f: 'metal' })),
    wire(across * 0.3, 0.18, a),
  ],
});
const fun60 = () => board({
  // A heavy case of black aluminium with a cord's bar on its left; the light runs from violet to red.
  keys: rowsOf(MAIN, 0, 0, 1), body: '3a3d44', bodyF: 'satin', low: 0.2, slope: 0.11, left: 0.07, right: 0.07, back: 0.07, front: 0.07, e: 0.025, cap: { c: '26272c', side: 0.036, h: 0.13, f: 'matte' },
  glow: [{ x: [0, 15], z: [0, 5], hues: ['6a3cf0', '4a4cf4', '2f7df0', '2fbfe0', '35d06a', '8bdc3c', 'e8d23a', 'f59a2c', 'f0602c', 'ea3a34'] }],
  add: (on, { W, mid, across, tilt }) => [
    box([0.03, 0.05, 0.38, 0.012], 'aeb3bd', [mid - W / 2 - 0.07, on(0.2) - 0.06, 0.2], { f: 'metal' }), ...[0.03, 0.37].map((z) => box([0.1, 0.05, 0.035, 0.01], 'aeb3bd', [mid - W / 2 - 0.035, on(0.2) - 0.06, z], { f: 'metal' })),
    ...[0.2, 0.8].map((k) => cyl([0.05, 0.05, 0.05, 0.01], '17181b', [across * k, 0.005, 0.1], { f: 'rubber' })),
    wire(across * 0.16, 0.2, -0.06), box([0.02, 0.012, 0.35, 0.004], '3c3f46', [mid + W / 2 - 0.02, on(0.5) + 0.004, 0.5], { r: [tilt, 0, 0], f: 'metal' }),
  ],
});

function gk30() {
  const kb = board({
    // White on white, the keys standing clear of the deck; light runs round the front edge in a U.
    keys: full(0.25), body: 'e9ebef', low: 0.12, slope: 0.07, left: 0.14, right: 0.14, back: 0.17, front: 0.16, e: 0.04, cap: { c: 'f6f7f9', side: 0.032, h: 0.12 },
    glow: [{ x: [0, 15], z: [0, 6.25], hues: ['f0689a', 'e88a4a', 'e6cf4a', '6fd672'] }, { x: [15.25, 18.25], z: [0, 6.25], hues: ['46b6e6'] }, { x: [18.5, 22.5], z: [1.25, 6.25], hues: ['8a6ae0'] }],
    add: (on, { mid, W, b, across }) => [
      box([3 * U, 0.05, 2 * U - 0.01, 0.01], 'e9ebef', [16.75 * U, on(3.75 * U), 3.75 * U]),
      ...[15.72, 17.78].map((x) => box([U * 0.96, 0.05, U, 0.01], 'e9ebef', [x * U, on(4.75 * U), 4.75 * U])),
      ...['f0689a', 'e8a84a', '6fd672', '46b6e6', '8a6ae0'].map((c, i) => box([(W - 0.1) / 5 + 0.001, 0.035, 0.03, 0.008], c, [mid + ((i - 2) * (W - 0.1)) / 5, 0.07, b - 0.004], { f: 'glow' })),
      ...[[mid - W / 2, 'f0689a'], [mid + W / 2, '8a6ae0']].map(([x, c]) => box([0.03, 0.035, 0.7, 0.008], c, [x, 0.07, b - 0.38], { f: 'glow' })),
      wire(across * 0.4, 0.16, -0.16, 'd9dce2'),
    ],
  });
  // The mouse: even on both sides, split down the middle, with a line of light round its foot.
  const right = max(...kb.parts.filter((q) => q.s === 'box').map((q) => q.at[0])) + 0.62, z = 0.55;
  const M = [[-0.62, 0.05, 0.03, 0.16, 2.2], [-0.56, 0.2, 0.01, 0.26, 2.4], [-0.38, 0.31, 0, 0.37, 2.7], [-0.1, 0.33, 0, 0.4, 3], [0.2, 0.3, 0, 0.33, 3.2], [0.46, 0.3, 0.01, 0.23, 3.4], [0.58, 0.25, 0.03, 0.17, 3.2], [0.62, 0.12, 0.05, 0.13, 2.6]];
  const at = [right, 0, z], turned = [0, 180, 0];
  return {
    ...kb,
    parts: [
      ...kb.parts,
      hull(M, 'f4f5f8', { at, r: turned, f: 'satin' }),
      hull(M.map(([k, w, , , n]) => [k * 1.012, w * 1.015, 0.03, 0.075, n]), '46b6e6', { at, r: turned, f: 'glow' }),
      tube([[0, 0.402, -0.02], [0, 0.345, 0.2], [0, 0.24, 0.46], [0, 0.17, 0.585]], [0.012, 0.012], '9ea3ad', { at, r: turned, f: 'matte' }),
      tube([[-0.31, 0.24, -0.02], [-0.2, 0.375, -0.03], [0, 0.405, -0.03], [0.2, 0.375, -0.03], [0.31, 0.24, -0.02]], [0.008, 0.008], 'b4b8c1', { at, r: turned, f: 'matte' }),
      { ...cyl([0.1, 0.1, 0.06, 0.015], '3a3d44', [right, 0.27, z - 0.3], { r: [0, 0, 90], f: 'rubber' }), j: 0 },
      box([0.05, 0.03, 0.1, 0.012], 'c9cdd5', [right, 0.375, z - 0.13], { r: [-10, 0, 0], f: 'gloss' }),
      tube([[right, 0.1, z - 0.58], [right + 0.02, 0.05, z - 0.78], [right - 0.1, 0.024, z - 1.0], [right - 0.3, 0.024, z - 1.05]], [0.024, 0.02], 'd9dce2', { f: 'rubber' }),
    ],
    joints: [{ label: 'Roll the wheel', at: [right, 0.27, z - 0.3], axis: [1, 0, 0], by: 150 }],
  };
}

/** Keycaps on their own: a dark top on a milky skirt, in rows as they come, one turned up to show its stem. */
function aura() {
  const rows = rowsOf([[...ones(6), 2], [1.5, ...ones(5), 1.5], [1.75, ...ones(4), 2.25], [2.25, 1, 1, 1, 2.75]], 0, 0, 1).map(([x, z, w]) => [x - 4, z * 1.02 - 2, w]);
  const G = 0.37, skirt = 'd5dae6', top = '2b2d33';
  const caps = rows.flatMap(([x, z, w]) => [
    box([w * G - 0.03, 0.15, G - 0.03, 0.035], skirt, [x * G, 0.075, z * G], { f: 'gloss' }),
    box([w * G - 0.085, 0.09, G - 0.09, 0.03], top, [x * G, 0.17, z * G - 0.006], { r: [0, 0, 0], f: 'satin' }),
  ]);
  const Z = 1.02;
  return {
    parts: paired([
      ...caps,
      // On its back: the hollow skirt and the cross that takes the switch.
      ...[[0.5, 0.02]].flatMap(([x]) => [
        box([0.27, 0.07, 0.27, 0.03], top, [x, 0.035, Z], { f: 'satin' }),
        cut(rounded([[-0.165, -0.165, 0.04], [0.165, -0.165, 0.04], [0.165, 0.165, 0.04], [-0.165, 0.165, 0.04]]), 0.16, skirt, [x, 0.13, Z], { r: [90, 0, 0], e: 0.008, h: [rounded([[-0.13, -0.13, 0.03], [0.13, -0.13, 0.03], [0.13, 0.13, 0.03], [-0.13, 0.13, 0.03]])], f: 'gloss' }),
        cut(oval(0.06, 0.06), 0.13, 'fbfcff', [x, 0.13, Z], { r: [90, 0, 0], e: 0.006, h: [[[-0.034, -0.01], [-0.01, -0.01], [-0.01, -0.034], [0.01, -0.034], [0.01, -0.01], [0.034, -0.01], [0.034, 0.01], [0.01, 0.01], [0.01, 0.034], [-0.01, 0.034], [-0.01, 0.01], [-0.034, 0.01]]] }),
      ]),
      box([0.33, 0.15, 0.33, 0.035], skirt, [0, 0.075, Z], { f: 'gloss' }), box([0.27, 0.09, 0.27, 0.03], top, [0, 0.17, Z], { f: 'satin' }),
      box([0.33, 0.15, 0.33, 0.035], skirt, [-0.5, 0.155, Z], { r: [58, 0, 0], f: 'gloss' }), box([0.27, 0.09, 0.27, 0.03], top, [-0.5, 0.205, Z + 0.08], { r: [58, 0, 0], f: 'satin' }),
    ]),
    view: [-0.4, 0.62],
  };
}

/** The mystery keycap: one of its cats, curled on top of a single cap. */
function akko() {
  const fur = 'f0a24a', stripe = 'c8702a', cream = 'fff1dc';
  return {
    parts: [
      cut(rounded([[-0.5, -0.5, 0.12], [0.5, -0.5, 0.12], [0.5, 0.5, 0.12], [-0.5, 0.5, 0.12]]), 0.1, 'f7f2e6', [0, 0.05, 0], { r: [90, 0, 0], e: 0.03, f: 'gloss' }),
      cut(soft(0.46, 0.46, 0.13), 0.26, '9fd3c4', [0, 0.2, 0], { r: [90, 0, 0], e: 0.05, f: 'gloss' }), cut(soft(0.4, 0.4, 0.12), 0.14, 'b4dfd2', [0, 0.31, 0], { r: [90, 0, 0], e: 0.05, f: 'gloss' }),
      // The cat, a loaf with its tail round it.
      blob([0.36, 0.25, 0.37, 2.5], fur, [0, 0.55, -0.06], { f: 'satin' }),
      blob([0.31, 0.25, 0.25, 2.4], fur, [0, 0.8, 0.17], { f: 'satin' }),
      cut(rounded([[-0.13, -0.08, 0.03], [0.12, -0.08, 0.03], [0.04, 0.2, 0.05]]), 0.11, fur, [0.19, 0.99, 0.12], { r: [0, 0, -14], e: 0.028, m: 1, f: 'satin' }),
      cut(rounded([[-0.07, -0.05, 0.02], [0.065, -0.05, 0.02], [0.025, 0.11, 0.03]]), 0.02, 'f6a8a0', [0.2, 1.01, 0.178], { r: [0, 0, -14], e: 0.008, m: 1 }),
      blob([0.13, 0.085, 0.07], cream, [0, 0.73, 0.385], { f: 'satin' }),
      blob([0.032, 0.022, 0.02], 'e27a76', [0, 0.775, 0.452], { f: 'gloss' }),
      blob([0.038, 0.048, 0.022], '15161a', [0.135, 0.835, 0.395], { r: [0, 18, 0], m: 1, f: 'gloss' }), blob([0.012, 0.014, 0.01], 'ffffff', [0.145, 0.853, 0.414], { m: 1, f: 'gloss' }),
      blob([0.045, 0.025, 0.02], 'f3897c', [0.215, 0.755, 0.36], { r: [0, 30, 0], m: 1 }),
      ...[-1, 0, 1].map((i) => tube([[i * 0.075, 1.045 - abs(i) * 0.008, 0.2], [i * 0.07, 1.0 - abs(i) * 0.008, 0.32]], [0.018, 0.012], stripe)),
      ...[-0.02, -0.15, -0.28].map((z, i) => tube(range(7, (k) => { const a = ((30 + k * 20) * PI) / 180, w = [0.355, 0.35, 0.31][i], h = [0.245, 0.243, 0.215][i]; return [w * cos(a), 0.55 + h * sin(a), z]; }), [0.022, 0.022], stripe)),
      blob([0.085, 0.055, 0.1], cream, [0.13, 0.41, 0.33], { m: 1, f: 'satin' }),
      tube([[0.18, 0.44, -0.38], [0.36, 0.42, -0.26], [0.42, 0.42, 0.0], [0.37, 0.42, 0.22]], [0.075, 0.065], fur), blob([0.07, 0.068, 0.085], cream, [0.36, 0.42, 0.25]),
    ],
    view: [-0.5, 0.3],
  };
}

/* ---------- Thumbsticks for a controller: a grip on a stem that clips over the stick. ---------- */
/** One grip from its foot up; its top is cut with a pattern of its own. */
function grip({ tall, clip, orange, dark, dome }) {
  const y = tall, R = 0.34;
  const stem = clip === 'ps'
    // Four long fingers with a ring outside them.
    ? [
      cut(oval(0.27, 0.27), 0.1, dark, [0, 0.05, 0], { r: [90, 0, 0], h: [oval(0.2, 0.2)], e: 0.015, f: 'satin' }),
      ...[45, 135, 225, 315].map((a) => box([0.13, 0.2, 0.05, 0.015], dark, [0.225 * cos((a * PI) / 180), 0.12, 0.225 * sin((a * PI) / 180)], { r: [0, 90 - a, 0], f: 'satin' })),
      turn([[0, 0.2], [0.25, 0.2, 0.02], [0.23, 0.27, 0.03], [0.15, 0.3, 0.03], [0.14, y - 0.06, 0.03], [0.24, y, 0.01], [0, y]], dark, [0, 0, 0], { f: 'satin' }),
    ]
    // A whole cup, wider and lower, with a step and slots.
    : [
      turn([[0.225, 0], [0.31, 0, 0.012], [0.31, 0.14, 0.02], [0.25, 0.19, 0.02], [0.19, 0.25, 0.03], [0.18, y - 0.07, 0.03], [0.25, y, 0.01], [0, y], [0, 0.16], [0.225, 0.16, 0.01]], dark, [0, 0, 0], { f: 'satin' }),
      ...range(6, (i) => box([0.02, 0.09, 0.05, 0.005], '0a0b0d', [0.305 * cos((i * PI) / 3), 0.065, 0.305 * sin((i * PI) / 3)], { r: [0, -i * 60, 0], f: 'matte' })),
    ];
  const at = (r, a) => [r * cos((a * PI) / 180), r * sin((a * PI) / 180)];
  const top = y + 0.13;
  return [
    ...stem,
    turn(dome ? [[0, y - 0.01], [0.3, y - 0.01, 0.02], [R, y + 0.05, 0.025], [R, y + 0.09, 0.02], [0.26, top, 0.02], [0, top + 0.02]] : [[0, y - 0.01], [0.3, y - 0.01, 0.02], [R, y + 0.05, 0.025], [R, top, 0.03], [0.285, top, 0.012], [0.26, top - 0.035, 0.012], [0, top - 0.045]], orange, [0, 0, 0], { f: 'rubber' }),
    ...range(24, (i) => { const [a, b] = at(R, i * 15); return box([0.02, 0.07, 0.03, 0.006], 'c65412', [a, y + 0.07, b], { r: [0, -i * 15, 0], f: 'rubber' }); }),
    ring([0.215, 0.009], '2b1a10', [0, top + (dome ? 0.004 : -0.04), 0], { r: [90, 0, 0], f: 'rubber' }),
    // Etched blades about the middle.
    ...range(6, (i) => { const [p, q] = [at(0.07, i * 60), at(0.18, i * 60 + 24)]; return tube([[p[0], top + (dome ? 0.017 : -0.044), p[1]], [q[0], top + (dome ? 0.009 : -0.041), q[1]]], [0.011, 0.011], '2b1a10', { f: 'rubber' }); }),
  ];
}
/** Leans a group back about x and turns nothing else; every part keeps a single turn, so only round and plain ones are used. */
const deg = 180 / PI;
const pose = (parts, r, [x, y, z] = [0, 0, 0]) => {
  const q4 = (d = [0, 0, 0]) => new Quaternion().setFromEuler(new Euler(...d.map((v) => v / deg)));
  const all = q4(r);
  const twin = ({ m: _m, ...q }) => ({ ...q, at: [-(q.at?.[0] ?? 0), q.at?.[1] ?? 0, q.at?.[2] ?? 0], ...(q.r ? { r: [q.r[0], -q.r[1], -q.r[2]] } : {}), ...(q.s === 'tube' ? { p: q.p.map(([a, b, c]) => [-a, b, c]) } : {}), ...(q.s === 'cut' ? { p: q.p.map(([a, b]) => [-a, b]).reverse(), ...(q.h ? { h: q.h.map((l) => l.map(([a, b]) => [-a, b]).reverse()) } : {}) } : {}) });
  return parts.flatMap((q) => (q.m ? [{ ...q, m: undefined }, twin(q)] : [q])).map(({ m: _m, ...q }) => {
    const p = new Vector3(...(q.at ?? [0, 0, 0])).applyQuaternion(all), e = new Euler().setFromQuaternion(all.clone().multiply(q4(q.r)));
    return { ...q, at: [r4(p.x + x), r4(p.y + y), r4(p.z + z)], r: [e.x, e.y, e.z].map((v) => r4(v * deg)) };
  });
};
function thumbsticks(clip) {
  const o = { clip, orange: 'f0701e', dark: clip === 'ps' ? '2f3137' : '26272c' };
  const tall = clip === 'ps' ? 0.5 : 0.44;
  return {
    parts: [...pose(grip({ ...o, tall }), [0, 15, 0], [-0.42, 0, 0]), ...pose(grip({ ...o, tall, dome: clip === 'xbox' }), [62, 0, 0], [0.42, 0.29, -0.12])],
    view: [-0.35, 0.38],
  };
}

/* ---------- Webcams. ---------- */
const lens = (x, y, z, r, rim = '3a3d44') => [
  cyl([r, r, 0.05, 0.012], rim, [x, y, z], { r: FACE, f: 'metal' }),
  cyl([r * 0.8, r * 0.8, 0.02, 0.006], '08090b', [x, y, z + 0.022], { r: FACE, f: 'gloss' }),
  blob([r * 0.5, r * 0.5, 0.03], '1c2350', [x, y, z + 0.026], { f: 'gloss' }), blob([r * 0.13, r * 0.13, 0.012], 'dfe6ff', [x - r * 0.2, y + r * 0.2, z + 0.052], { f: 'glow' }),
];
function ic780() {
  const y = 1.3;
  return {
    parts: [
      cut(soft(0.86, 0.29, 0.275), 0.36, '2a2c31', [0, y, 0], { e: 0.09, f: 'satin' }),
      cut(soft(0.87, 0.3, 0.285), 0.05, '8f949e', [0, y, 0.15], { e: 0.02, f: 'metal' }),
      cut(soft(0.8, 0.235, 0.223), 0.04, '0b0c0f', [0, y, 0.175], { e: 0.012, f: 'gloss' }),
      ...lens(0, y, 0.2, 0.15), ...range(4, (i) => cyl([0.01, 0.01, 0.01, 0.002], '6c7079', [-0.44 + i * 0.05, y, 0.196], { r: FACE })),
      cyl([0.045, 0.05, 0.06, 0.012], '3a3d44', [-0.07, y + 0.3, 0]),
      cyl([0.12, 0.14, 0.12, 0.02], '1d1e22', [0, 0.98, 0]),
      // The clip: a wide leaf with a hole, bent back into a foot.
      cut(rounded([[-0.4, 0.44, 0.05], [0.4, 0.44, 0.05], [0.36, -0.1, 0.06], [0.33, -0.34, 0.03], [-0.33, -0.34, 0.03], [-0.36, -0.1, 0.06]]), 0.07, '2f3137', [0, 0.5, 0.1], { e: 0.02, h: [oval(0.13, 0.07)], f: 'satin' }),
      box([0.76, 0.09, 0.34, 0.03], '2f3137', [0, 0.9, 0], { f: 'satin' }),
      box([0.66, 0.07, 0.42, 0.025], '24262a', [0, 0.23, -0.05], { r: [12, 0, 0] }), box([0.72, 0.22, 0.1, 0.03], '34363c', [0, 0.11, 0.17], { f: 'satin' }),
      box([0.6, 0.62, 0.07, 0.03], '24262a', [0, 0.52, -0.23], { r: [-6, 0, 0] }), box([0.5, 0.3, 0.02, 0.008], '45484f', [0, 0.46, -0.272], { r: [-6, 0, 0], f: 'rubber' }),
      tube([[0.3, y - 0.05, -0.15], [0.34, y - 0.2, -0.36], [0.5, 0.5, -0.45], [0.62, 0.03, -0.35], [0.9, 0.03, -0.1]], [0.026, 0.024], '24262a', { f: 'rubber' }),
    ],
    view: [-0.5, 0.18],
  };
}
/** Creative's lens stands proud in a bright ring, with a cap that hangs from it on a hinge. */
function sync({ v3 }) {
  const y = 1.18, w = v3 ? 0.86 : 0.76, h = v3 ? 0.3 : 0.34, c = v3 ? '3a404c' : '2b2d32';
  const plate = v3 ? rounded([[-w, -h, 0.1], [w, -h + 0.03, 0.1], [w, h - 0.03, 0.1], [-w, h, 0.1]]) : rounded([[-w, -h, 0.05], [w, -h, 0.05], [w, h, 0.05], [-w, h, 0.05]]);
  return {
    parts: [
      cut(plate, v3 ? 0.3 : 0.24, c, [0, y, 0], { e: v3 ? 0.06 : 0.035, f: 'satin' }),
      ...(v3
        ? [box([1.72, 0.06, 0.24, 0.028], '4a5160', [0, y + h - 0.02, -0.01], { f: 'satin' }), box([0.42, 0.07, 0.03, 0.03], '1a1d24', [0.5, y - 0.02, 0.146], { f: 'gloss' }), box([0.42, 0.07, 0.03, 0.03], '1a1d24', [-0.5, y - 0.02, 0.146], { f: 'gloss' })]
        : [cut(plate.map(([a, b]) => [a * 0.94, b * 0.87]), 0.03, '14151a', [0, y, 0.115], { e: 0.01, f: 'gloss' }), ...[-0.4, 0.4].map((x) => box([0.3, 0.055, 0.02, 0.02], '3c3f47', [x, y - 0.02, 0.132], { f: 'satin' }))]),
      cyl([0.215, 0.235, 0.14, 0.02], v3 ? '5a6170' : 'b9bdc6', [0, y, 0.18], { r: FACE, f: 'metal' }), ...lens(0, y, 0.24, 0.175, '1a1b1f'),
      cyl([0.012, 0.012, 0.01, 0.002], '6fd6f0', [0.27, y, v3 ? 0.156 : 0.138], { r: FACE, f: 'glow' }),
      { ...cyl([0.2, 0.2, 0.05, 0.016], v3 ? '2a2e37' : '232428', [0, y - 0.43, 0.27], { r: [100, 0, 0], f: 'satin' }), j: 0 }, { ...box([0.09, 0.11, 0.05, 0.015], v3 ? '2a2e37' : '232428', [0, y - 0.24, 0.265]), j: 0 },
      { ...cyl([0.14, 0.14, 0.02, 0.006], '3c3f47', [0, y - 0.43, 0.302], { r: [100, 0, 0], f: 'rubber' }), j: 0 },
      ...(v3
        ? [box([0.5, 0.12, 0.3, 0.04], '2f343e', [0, y - 0.36, -0.03]), box([0.74, 0.08, 0.5, 0.03], '2f343e', [0, 0.72, -0.06], { f: 'satin' }), box([0.74, 0.32, 0.08, 0.03], '3a404c', [0, 0.57, 0.17], { f: 'satin' }), box([0.66, 0.68, 0.08, 0.03], '2f343e', [0, 0.38, -0.28], { r: [-14, 0, 0], f: 'satin' }), box([0.66, 0.07, 0.46, 0.025], '262a32', [0, 0.05, -0.17])]
        : [cyl([0.1, 0.13, 0.2, 0.02], '1d1e22', [0, 0.78, -0.02]), box([1.02, 0.12, 0.42, 0.03], '2f3137', [0, 0.65, -0.02], { f: 'gloss' }), box([1.02, 0.16, 0.09, 0.03], '2f3137', [0, 0.54, 0.16], { f: 'gloss' }), box([0.86, 0.56, 0.08, 0.03], '24262a', [0, 0.38, -0.22], { r: [-10, 0, 0], f: 'satin' }), box([0.8, 0.07, 0.62, 0.025], '2f3137', [0, 0.1, 0], { r: [8, 0, 0], f: 'gloss' }), cyl([0.05, 0.05, 0.03, 0.006], 'c79a45', [0, 0.36, -0.16], { r: FACE, f: 'metal' })]),
      tube([[-0.4, y - 0.1, -0.1], [-0.45, y - 0.25, -0.3], [-0.62, 0.4, -0.42], [-0.7, 0.03, -0.3], [-0.95, 0.03, -0.05]], [0.026, 0.024], '24262a', { f: 'rubber' }),
    ],
    joints: [{ label: 'Close the lens cap', at: [0, y - 0.235, 0.27], axis: [1, 0, 0], by: -168 }], view: [-0.5, 0.16],
  };
}
function brio100() {
  const y = 0.82, c = '3f4249';
  return {
    parts: [
      cut(rounded([[-0.55, -0.155, 0.15], [0.55, -0.155, 0.15], [0.55, 0.155, 0.15], [-0.55, 0.155, 0.15]]), 0.3, c, [0, y, 0], { e: 0.05, f: 'matte' }),
      cut(rounded([[-0.51, -0.115, 0.11], [0.51, -0.115, 0.11], [0.51, 0.115, 0.11], [-0.51, 0.115, 0.11]]), 0.03, '15161a', [0, y, 0.146], { e: 0.008, f: 'gloss' }),
      ...lens(0, y, 0.165, 0.095, '26282d'),
      // The shutter's slider on top, slid by hand.
      box([0.34, 0.012, 0.07, 0.005], '1c1d21', [0.08, y + 0.156, 0.02]), { ...box([0.12, 0.035, 0.06, 0.014], '7a7f89', [0.18, y + 0.17, 0.02], { f: 'satin' }), j: 0 },
      cyl([0.012, 0.012, 0.01, 0.002], 'f2f5fa', [0.24, y, 0.163], { r: FACE, f: 'glow' }), ...[-0.36, 0.36].map((x) => cyl([0.009, 0.009, 0.01, 0.002], '6c7079', [x, y, 0.163], { r: FACE })),
      box([0.16, 0.12, 0.14, 0.03], '2c2e34', [0, 0.64, -0.03], { f: 'matte' }),
      box([0.5, 0.07, 0.34, 0.032], c, [0, 0.58, 0], { f: 'matte' }), box([0.5, 0.11, 0.06, 0.028], c, [0, 0.54, 0.145], { f: 'matte' }),
      box([0.46, 0.5, 0.06, 0.028], c, [0, 0.33, -0.17], { r: [-8, 0, 0], f: 'matte' }), box([0.46, 0.06, 0.34, 0.028], c, [0, 0.07, -0.06], { f: 'matte' }), box([0.38, 0.02, 0.26, 0.008], '1f2024', [0, 0.103, -0.03], { f: 'rubber' }),
      tube([[0, y, -0.14], [0.04, y - 0.05, -0.3], [0.3, 0.4, -0.42], [0.46, 0.03, -0.3], [0.7, 0.03, -0.05]], [0.022, 0.02], '2c2e34', { f: 'rubber' }),
    ],
    joints: [{ label: 'Close the shutter', to: [-0.2, 0, 0] }], view: [-0.5, 0.24],
  };
}
function brio300() {
  const y = 0.98, c = '41444b';
  return {
    parts: [
      // A cone: wide round face, tapering to where the cable leaves.
      turn([[0, 0.17], [0.4, 0.17, 0.03], [0.42, 0.11, 0.03], [0.36, 0.0, 0.06], [0.2, -0.22, 0.05], [0.11, -0.42, 0.03], [0, -0.42]], c, [0, y, 0], { r: FACE, f: 'matte' }),
      cyl([0.36, 0.37, 0.02, 0.006], '1b1c20', [0, y, 0.172], { r: FACE, f: 'satin' }), ring([0.38, 0.008], '6a6e77', [0, y, 0.174], { f: 'satin' }),
      ...lens(0, y, 0.19, 0.12, '2f3137'),
      // Its shutter turns with the ring round the lens.
      { ...ring([0.165, 0.016], '4b4f57', [0, y, 0.186], { f: 'rubber' }), j: 0 }, { ...box([0.05, 0.07, 0.03, 0.012], '8d929c', [0, y + 0.19, 0.19]), j: 0 },
      cyl([0.014, 0.014, 0.01, 0.002], 'f2f5fa', [0.27, y, 0.186], { r: FACE, f: 'glow' }),
      tube([[0, y, -0.4], [0.02, y - 0.02, -0.56], [0.16, 0.6, -0.68], [0.34, 0.03, -0.55], [0.62, 0.03, -0.2]], [0.034, 0.024], '2c2e34', { f: 'rubber' }),
      box([0.15, 0.16, 0.16, 0.04], '2c2e34', [0, 0.57, 0], { f: 'matte' }),
      box([0.54, 0.07, 0.36, 0.032], c, [0, 0.49, 0.0], { f: 'matte' }), box([0.54, 0.13, 0.06, 0.028], c, [0, 0.44, 0.155], { f: 'matte' }),
      box([0.5, 0.4, 0.06, 0.028], c, [0, 0.28, -0.19], { r: [-10, 0, 0], f: 'matte' }), box([0.5, 0.06, 0.42, 0.028], c, [0, 0.06, -0.03], { f: 'matte' }), box([0.42, 0.02, 0.32, 0.008], '1f2024', [0, 0.093, 0.0], { f: 'rubber' }),
    ],
    joints: [{ label: 'Turn the shutter', at: [0, y, 0.186], axis: [0, 0, 1], by: -90 }], view: [-0.5, 0.2],
  };
}

/* ---------- Microphones and what holds them. ---------- */
/** A net of wires round a drum: rings and uprights. */
const net = (y0, y1, r, rows, c, o) => range(rows, (i) => ring([r, 0.007], c, [0, mix(y0, y1, (i + 0.5) / rows), 0], { r: [90, 0, 0], f: 'satin', ...o }));
function a6() {
  const glow = 'e33fc0', y = 0.62;
  return {
    parts: [
      // A cone standing on its narrow end: net above, light through the foot.
      turn([[0, 0], [0.13, 0, 0.02], [0.17, 0.1, 0.01], [0, 0.1]], '2fb8f0', [0, y, 0], { f: 'glow' }),
      turn([[0, 0.1], [0.172, 0.1, 0.01], [0.225, 0.42, 0.01], [0, 0.42]], '2f3137', [0, y, 0], { f: 'matte' }),
      turn([[0, 0.42], [0.222, 0.42, 0.01], [0.27, 0.78, 0.03], [0.24, 0.84, 0.03], [0, 0.85]], glow, [0, y, 0], { f: 'glow' }),
      ...range(9, (i) => ring([0.231 + i * 0.0052, 0.011], '1b1c20', [0, y + 0.45 + i * 0.041, 0], { r: [90, 0, 0], f: 'satin' })),
      ...range(6, (i) => tube([0, 1].map((k) => { const a = (i * PI) / 6, r = k ? 0.274 : 0.228; return [r * cos(a), y + 0.43 + k * 0.37, r * sin(a)]; }), [0.009, 0.009], '1b1c20', { f: 'satin' })),
      ...range(6, (i) => tube([0, 1].map((k) => { const a = PI + (i * PI) / 6, r = k ? 0.274 : 0.228; return [r * cos(a), y + 0.43 + k * 0.37, r * sin(a)]; }), [0.009, 0.009], '1b1c20', { f: 'satin' })),
      cyl([0.262, 0.275, 0.05, 0.02], '2f3137', [0, y + 0.83, 0], { f: 'gloss' }), cyl([0.09, 0.09, 0.012, 0.004], '4a4d54', [0, y + 0.858, 0], { f: 'satin' }),
      cyl([0.075, 0.08, 0.09, 0.012], '4a4d54', [0, y - 0.03, 0], { f: 'rubber' }), pip('49e35c', 0, y + 0.3, 0.212),
      // Its cradle: two hoops hung on rubber bands.
      ring([0.31, 0.022], '2a2c31', [0, y + 0.18, 0], { r: [90, 0, 0], f: 'satin' }), ring([0.31, 0.022], '2a2c31', [0, y + 0.4, 0], { r: [90, 0, 0], f: 'satin' }),
      ...[0, 90, 180, 270].map((a) => { const [p, q] = [cos(((a + 45) * PI) / 180), sin(((a + 45) * PI) / 180)]; return tube([[p * 0.31, y + 0.18, q * 0.31], [p * 0.2, y + 0.29, q * 0.2], [p * 0.31, y + 0.4, q * 0.31]], [0.012, 0.012], 'c2372f', { f: 'rubber' }); }),
      box([0.05, 0.5, 0.08, 0.02], '2a2c31', [0.34, y + 0.17, 0], { m: 1, f: 'satin' }), tube([[0.34, y - 0.06, 0], [0.24, y - 0.17, 0], [0, y - 0.2, 0]], [0.035, 0.04], '2a2c31', { m: 1, f: 'satin' }),
      cyl([0.045, 0.05, 0.16, 0.01], '3a3d44', [0, 0.36, 0], { f: 'metal' }), cyl([0.085, 0.095, 0.1, 0.02], '2a2c31', [0, 0.26, 0]),
      ...[90, 210, 330].map((a) => { const [p, q] = [cos((a * PI) / 180), sin((a * PI) / 180)]; return tube([[p * 0.05, 0.26, q * 0.05], [p * 0.24, 0.16, q * 0.24], [p * 0.46, 0.035, q * 0.46]], [0.036, 0.03], '2a2c31', { f: 'satin' }); }),
      // The see-through screen in front.
      cyl([0.21, 0.21, 0.02, 0.006], 'aeb6c4', [0, y + 0.62, 0.37], { r: FACE, f: 'clear' }), ring([0.21, 0.017], '2a2c31', [0, y + 0.62, 0.37], { f: 'satin' }), tube([[0, y + 0.42, 0.37], [0, y + 0.38, 0.35], [0, y + 0.38, 0.3]], [0.018, 0.018], '2a2c31'),
      tube([[0, y + 0.02, -0.1], [0, y - 0.04, -0.3], [0.1, 0.2, -0.5], [0.4, 0.025, -0.5]], [0.022, 0.02], '2a2c31', { f: 'rubber' }),
    ],
    view: [-0.5, 0.16],
  };
}
function a8() {
  const y = 0.42, hues = ['3f6cf4', '6a50f0', 'a044ea', 'd840c8'];
  return {
    parts: [
      // A tall drum with a domed head, lit through its net, held in two rings over a heavy round foot.
      turn([[0, 0], [0.18, 0, 0.05], [0.235, 0.06, 0.04], [0.235, 0.5, 0.01], [0, 0.5]], '2b2d32', [0, y, 0], { f: 'matte' }),
      ...hues.map((c, i) => cyl([0.222, 0.222, 0.111, 0.002], c, [0, y + 0.56 + i * 0.11, 0], { f: 'glow' })),
      blob([0.222, 0.16, 0.222], 'e8489a', [0, y + 0.94, 0], { f: 'glow' }),
      ...net(y + 0.51, y + 0.96, 0.226, 9, '1b1c20'),
      ...range(6, (i) => tube([...range(3, (k) => [0.23 * cos((i * PI) / 6), y + 0.5 + k * 0.2, 0.23 * sin((i * PI) / 6)]), ...range(5, (k) => { const u = ((k + 1) * PI) / 6; return [0.23 * cos(u) * cos((i * PI) / 6), y + 0.95 + 0.166 * sin(u), 0.23 * cos(u) * sin((i * PI) / 6)]; }), ...range(3, (k) => [-0.23 * cos((i * PI) / 6), y + 0.9 - k * 0.2, -0.23 * sin((i * PI) / 6)])], [0.008, 0.008], '1b1c20', { f: 'satin' })),
      cyl([0.12, 0.13, 0.03, 0.01], '34363c', [0, y + 1.105, 0], { f: 'gloss' }), ring([0.242, 0.012], '4a4d54', [0, y + 0.5, 0], { r: [90, 0, 0], f: 'metal' }),
      ...[0.16, 0.4].map((k) => ring([0.315, 0.026], '26282d', [0, y + k, 0], { r: [90, 0, 0], f: 'satin' })),
      ...range(6, (i) => { const a = (i * PI) / 3 + 0.5, b = a + PI / 6; return tube([[0.315 * cos(a), y + 0.4, 0.315 * sin(a)], [0.24 * cos(b), y + 0.28, 0.24 * sin(b)], [0.315 * cos(a + PI / 3), y + 0.16, 0.315 * sin(a + PI / 3)]], [0.011, 0.011], '5f64f0', { f: 'rubber' }); }),
      tube([[0.33, y + 0.42, 0], [0.37, y + 0.2, 0], [0.33, y - 0.1, 0], [0.16, y - 0.2, 0], [0, y - 0.21, 0]], [0.03, 0.036], '26282d', { m: 1, f: 'satin', w: 1.8 }), cyl([0.06, 0.06, 0.03, 0.01], '4a4d54', [0.375, y + 0.2, 0], { r: OUT, m: 1, f: 'metal' }),
      cyl([0.05, 0.05, 0.14, 0.01], '4a4d54', [0, 0.14, 0], { f: 'metal' }), turn([[0, 0], [0.4, 0, 0.012], [0.4, 0.05, 0.02], [0.3, 0.085, 0.03], [0, 0.1]], '2b2d32', [0, 0, 0], { f: 'satin' }),
      cyl([0.05, 0.055, 0.05, 0.01], '4a4d54', [0, y + 0.2, 0.245], { r: FACE, f: 'metal' }), pip('49e35c', 0, y + 0.36, 0.235),
      tube([[0, y + 0.06, -0.22], [0, y - 0.05, -0.4], [0.1, 0.1, -0.55], [0.4, 0.025, -0.5]], [0.022, 0.02], '26282d', { f: 'rubber' }),
    ],
    view: [-0.5, 0.14],
  };
}

/** A coil spring between two points. */
const spring = (a, b, r, turns, t, c) => {
  const v = new Vector3(...b).sub(new Vector3(...a)), q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), v.clone().normalize()), n = turns * 6;
  return tube(range(n + 1, (i) => new Vector3(r * cos((i * PI) / 3), (v.length() * i) / n, r * sin((i * PI) / 3)).applyQuaternion(q).add(new Vector3(...a)).toArray().map(r4)), [t, t], c, { f: 'metal' });
};
/** One half of a spring arm: two square bars side by side in z, and the springs over them. Runs in the x-y plane. */
const half = ([ax, ay], [bx, by], { c, gap = 0.05, t = 0.016, w = 0.035, springs = 14, along = [0.08, 0.5] }) => {
  const l = Math.hypot(bx - ax, by - ay), [ux, uy] = [(bx - ax) / l, (by - ay) / l], [nx, ny] = [-uy, ux], angle = Math.atan2(uy, ux) * deg;
  const on = (k, off, z) => [mix(ax, bx, k) + nx * off, mix(ay, by, k) + ny * off, z];
  return [
    ...[-1, 1].flatMap((s) => [-1, 1].map((q) => box([l, t * 1.7, t * 1.5, 0.006], c, on(0.5, q * gap, s * w), { r: [0, 0, angle], f: 'satin' }))),
    ...[-1, 1].map((s) => spring(on(along[0], gap * 1.9, s * w), on(along[1], gap * 1.2, s * w), 0.015, springs, 0.0052, '8d929c')),
  ];
};
/** The plates where two halves meet, with their bolts. */
const knee = (x, y, c, pts, bolts) => [
  ...[-1, 1].map((s) => cut(rounded(pts), 0.016, c, [x, y, s * 0.062], { e: 0.004, f: 'satin' })),
  ...bolts.flatMap(([a, b]) => [cyl([0.022, 0.022, 0.16, 0.006], 'b4b8c1', [x + a, y + b, 0], { r: FACE, f: 'metal' })]),
];
const vice = (x, c, y = 0) => [
  // It grips the desk's edge: a bracket, a screw with a cross bar, and the socket for the arm.
  box([0.09, 0.4, 0.13, 0.015], c, [x - 0.05, y + 0.27, 0], { f: 'satin' }), box([0.32, 0.045, 0.13, 0.012], c, [x + 0.08, y + 0.45, 0], { f: 'satin' }), box([0.32, 0.045, 0.13, 0.012], c, [x + 0.08, y + 0.09, 0], { f: 'satin' }),
  cyl([0.02, 0.02, 0.3, 0.004], 'b4b8c1', [x + 0.15, y + 0.14, 0], { f: 'metal' }), cyl([0.055, 0.055, 0.025, 0.008], '8d929c', [x + 0.15, y + 0.29, 0], { f: 'metal' }), cyl([0.013, 0.013, 0.2, 0.004], 'b4b8c1', [x + 0.15, y + 0.013, 0], { r: FACE, f: 'metal' }),
  cyl([0.05, 0.055, 0.2, 0.012], c, [x - 0.05, y + 0.56, 0], { f: 'satin' }), cyl([0.022, 0.022, 0.09, 0.004], '8d929c', [x - 0.13, y + 0.58, 0], { r: [0, 0, 90], f: 'metal' }), cyl([0.035, 0.035, 0.03, 0.006], c, [x - 0.18, y + 0.58, 0], { r: [0, 0, 90], f: 'rubber' }),
];
const PLATE = [[-0.09, 0.08, 0.03], [0.1, 0.09, 0.03], [0.12, -0.07, 0.03], [-0.07, -0.1, 0.03]];
function pm4100() {
  const c = '34363c', [A, B, C] = [[-0.45, 0.86], [-0.98, 1.98], [0.42, 2.2]];
  return {
    parts: [
      ...vice(-0.4, c), cyl([0.03, 0.03, 0.16, 0.005], '8d929c', [-0.45, 0.7, 0], { f: 'metal' }), ...knee(-0.45, 0.8, c, [[-0.07, 0.15, 0.03], [0.09, 0.13, 0.03], [0.05, -0.12, 0.02], [-0.05, -0.12, 0.02]], [[-0.03, 0.08], [0.045, 0.06]]),
      ...half(A, B, { c, gap: 0.042, springs: 16, along: [0.08, 0.55] }), ...knee(...B, c, PLATE, [[-0.04, 0.02], [0.05, 0.04], [0.03, -0.05]]),
      ...half(B, C, { c, gap: 0.042, springs: 16, along: [0.08, 0.55] }),
      // The head: a bent plate, a wing bolt and the bare thread.
      ...knee(C[0] + 0.03, C[1] - 0.01, c, [[-0.09, 0.08, 0.03], [0.08, 0.07, 0.03], [0.1, -0.13, 0.03], [0.0, -0.14, 0.03]], [[-0.04, 0.03], [0.05, -0.07]]),
      box([0.09, 0.14, 0.12, 0.015], c, [C[0] + 0.1, C[1] - 0.15, 0], { r: [0, 0, 12], f: 'satin' }), cyl([0.03, 0.03, 0.17, 0.004], 'd0d4dc', [C[0] + 0.13, C[1] - 0.29, 0], { r: [0, 0, 12], f: 'metal' }), cyl([0.045, 0.045, 0.03, 0.006], 'b4b8c1', [C[0] + 0.12, C[1] - 0.235, 0], { r: [0, 0, 12], f: 'metal' }),
      box([0.03, 0.1, 0.14, 0.012], '1d1e22', [C[0] + 0.15, C[1] - 0.13, 0], { r: [0, 0, 12], f: 'rubber' }),
    ],
    view: [-0.35, 0.1],
  };
}
function t669() {
  const c = '2f3137', [A, B, C] = [[-0.72, 0.8], [-0.98, 1.72], [0.12, 1.98]], x = 0.24, y = 1.2;
  return {
    parts: [
      ...vice(-0.67, c), cyl([0.03, 0.03, 0.2, 0.005], '8d929c', [-0.72, 0.7, 0], { f: 'metal' }), ...knee(...A, c, PLATE, [[-0.03, 0.03], [0.05, 0.03]]), ...half(A, B, { c, springs: 9, along: [0.12, 0.6] }), ...knee(...B, c, PLATE, [[-0.03, 0.02], [0.06, 0.03]]), ...half(B, C, { c, springs: 10, along: [0.1, 0.6] }), ...knee(...C, c, PLATE, [[-0.04, 0.02], [0.05, 0]]),
      tube([[0.15, 1.95, 0], [x, 1.86, 0], [x, 1.76, 0]], [0.035, 0.035], '8d929c', { f: 'metal' }),
      // The microphone hangs head down in its cage; gold behind the net.
      cyl([0.13, 0.13, 0.4, 0.02], '2a2c31', [x, y + 0.22, 0], { f: 'satin' }), cyl([0.09, 0.12, 0.05, 0.015], '4a4d54', [x, y + 0.44, 0], { f: 'metal' }), cyl([0.136, 0.136, 0.03, 0.006], 'c9ccd4', [x, y + 0.02, 0], { f: 'metal' }),
      cyl([0.122, 0.11, 0.26, 0.03], '6f747e', [x, y - 0.12, 0], { f: 'metal' }), ...range(6, (i) => ring([0.123 - i * 0.0018, 0.006], '26282d', [x, y - 0.02 - i * 0.04, 0], { r: [90, 0, 0], f: 'satin' })), cyl([0.118, 0.1, 0.03, 0.012], '8d929c', [x, y - 0.26, 0], { f: 'metal' }),
      ...[0.1, 0.34].map((k) => ring([0.215, 0.02], '26282d', [x, y + k, 0], { r: [90, 0, 0], f: 'satin' })), ...[45, 135, 225, 315].map((a) => { const [p, q] = [cos((a * PI) / 180), sin((a * PI) / 180)]; return tube([[x + p * 0.215, y + 0.1, q * 0.215], [x + p * 0.138, y + 0.22, q * 0.138], [x + p * 0.215, y + 0.34, q * 0.215]], [0.01, 0.01], '8b1f1c', { f: 'rubber' }); }),
      ...[1, -1].map((s) => tube([[x + s * 0.215, y + 0.1, 0], [x + s * 0.24, y + 0.3, 0], [x + s * 0.2, y + 0.5, 0], [x, y + 0.57, 0]], [0.018, 0.022], '26282d')),
      // The round screen on its bendy neck.
      cyl([0.25, 0.25, 0.012, 0.004], '3a3d44', [x, y - 0.08, 0.34], { r: FACE, f: 'cloth' }), ring([0.25, 0.018], '26282d', [x, y - 0.08, 0.34], { f: 'satin' }),
      tube([[x + 0.25, y - 0.04, 0.34], [x + 0.42, y + 0.1, 0.32], [x + 0.42, y + 0.55, 0.2], [x + 0.2, y + 0.86, 0.06], [0.05, 1.96, 0.05]], [0.015, 0.018], '4a4d54', { f: 'metal' }),
    ],
    view: [-0.4, 0.08],
  };
}
function solocast() {
  const c = '34363b', lean = -16, up = pose([
    cyl([0.25, 0.25, 0.52, 0.015], c, [0, 0.26, 0], { f: 'matte' }),
    cyl([0.232, 0.232, 0.5, 0.005], '16171a', [0, 0.76, 0], { f: 'matte' }),
    // A net of small holes, two solid posts, and the wide flat top that mutes it.
    ...[1, -1].flatMap((s) => range(16, (i) => tube(range(7, (k) => { const a = (i * PI) / 8 + (s * k * PI) / 12; return [0.236 * cos(a), 0.515 + k * 0.081, 0.236 * sin(a)].map(r4); }), [0.0095, 0.0095], '4b4e55', { f: 'satin' }))),
    box([0.03, 0.5, 0.13, 0.012], c, [0.236, 0.76, 0], { m: 1, f: 'matte' }),
    cyl([0.275, 0.262, 0.05, 0.016], c, [0, 1.025, 0], { f: 'matte' }), cyl([0.235, 0.235, 0.01, 0.003], '43464c', [0, 1.054, 0], { f: 'cloth' }), pip('f0473a', 0, 1.062, 0.12, 0.03),
  ], [lean, 0, 0], [0, 0.42, 0.06]);
  return {
    parts: [
      ...up,
      // The foot is the end of the same drum, joined by a flat arm at the back.
      cyl([0.25, 0.25, 0.2, 0.015], c, [0, 0.105, 0], { f: 'matte' }), cyl([0.235, 0.235, 0.02, 0.004], '17181b', [0, 0.008, 0], { f: 'rubber' }),
      box([0.2, 0.62, 0.05, 0.02], '26282d', [0, 0.43, -0.215], { r: [-3, 0, 0], f: 'matte' }), cyl([0.045, 0.045, 0.24, 0.01], '45484e', [0, 0.7, -0.2], { r: [0, 0, 90], f: 'satin' }),
      tube([[0.1, 0.62, -0.24], [0.13, 0.5, -0.42], [0.24, 0.12, -0.55], [0.5, 0.025, -0.5], [0.78, 0.025, -0.3]], [0.026, 0.02], '26282d', { f: 'rubber' }),
    ],
    view: [-0.55, 0.24],
  };
}
function seiren() {
  const headAt = (h) => r4(h < 0.5 ? 0.187 : 0.09 + 0.097 * max(0, 1 - ((h - 0.5) / 0.19) ** 2) ** 0.5);
  const w = 'f3f4f7', y = 0.62;
  return {
    parts: [
      turn([[0, 0], [0.12, 0.01, 0.06], [0.19, 0.1, 0.08], [0.195, 0.32, 0.01], [0, 0.32]], w, [0, y, 0], { f: 'satin' }),
      turn([[0, 0.32], ...range(13, (i) => { const h = 0.32 + i * 0.03; return [headAt(h), h]; }), [0, 0.68]], 'b9bdc6', [0, y, 0], { f: 'satin' }),
      ...range(14, (i) => { const h = 0.335 + i * 0.0235; return ring([r4(headAt(h) - 0.001), 0.0068], w, [0, r4(y + h), 0], { r: [90, 0, 0], f: 'satin' }); }),
      cyl([0.095, 0.118, 0.03, 0.012], w, [0, y + 0.682, 0], { f: 'gloss' }),
      cyl([0.012, 0.012, 0.012, 0.003], '46e05c', [0, y + 0.22, 0.193], { r: FACE, f: 'glow' }), box([0.13, 0.05, 0.03, 0.01], '3a3d44', [0, y + 0.14, -0.188]),
      cyl([0.075, 0.09, 0.05, 0.015], 'd9dce2', [0, y, 0], { f: 'satin' }), cyl([0.05, 0.05, 0.5, 0.008], w, [0, 0.36, 0], { f: 'satin' }), blob([0.07, 0.07, 0.07], 'd9dce2', [0, y - 0.07, 0], { f: 'satin' }),
      cyl([0.075, 0.08, 0.16, 0.012], w, [0, 0.14, 0], { f: 'satin' }), ring([0.077, 0.006], 'b4b8c1', [0, 0.2, 0], { r: [90, 0, 0] }),
      turn([[0, 0], [0.33, 0, 0.01], [0.33, 0.035, 0.015], [0.1, 0.075, 0.02], [0, 0.075]], w, [0, 0, 0], { f: 'satin' }), ring([0.325, 0.006], 'c3c7cf', [0, 0.008, 0], { r: [90, 0, 0] }),
      tube([[0, y + 0.14, -0.18], [0.02, y + 0.06, -0.38], [0.16, 0.15, -0.52], [0.42, 0.025, -0.44], [0.66, 0.025, -0.2]], [0.024, 0.02], 'e2e4e9', { f: 'rubber' }),
    ],
    view: [-0.5, 0.16],
  };
}
/** A plain round-based stand; what the two of them do not share is passed in. */
const thread = (y, r = 0.024) => [cyl([r, r, 0.12, 0.004], 'cfd3db', [0, y + 0.06, 0], { f: 'metal' }), ...range(5, (i) => ring([r, 0.004], '9aa0ab', [0, y + 0.03 + i * 0.019, 0], { r: [90, 0, 0], f: 'metal' }))];
const gator = () => ({
  // 6 in base, 10 to 15 in high: a grooved iron disc, a wide grip that twists, a thin upper tube.
  parts: [
    turn([[0, 0], [0.38, 0, 0.01], [0.385, 0.035, 0.012], [0.35, 0.065, 0.012], [0.14, 0.09, 0.02], [0.085, 0.14, 0.02], [0, 0.14]], '34363c', [0, 0, 0], { f: 'matte' }), ring([0.378, 0.014], '17181b', [0, 0.014, 0], { r: [90, 0, 0], f: 'rubber' }), ring([0.27, 0.006], '1b1c20', [0, 0.079, 0], { r: [90, 0, 0] }),
    cyl([0.045, 0.045, 0.86, 0.006], '3c3f46', [0, 0.55, 0], { f: 'gloss' }),
    { ...cyl([0.068, 0.075, 0.26, 0.02], '24262b', [0, 1.02, 0], { f: 'rubber' }), j: 0 }, ...range(10, (i) => ({ ...box([0.014, 0.18, 0.014, 0.005], '4a4d54', [0.073 * cos((i * PI) / 5), 1.02, 0.073 * sin((i * PI) / 5)], { r: [0, -i * 36, 0], f: 'rubber' }), j: 0 })),
    cyl([0.03, 0.03, 0.42, 0.005], 'aeb3bd', [0, 1.32, 0], { f: 'metal' }), cyl([0.045, 0.045, 0.06, 0.01], '24262b', [0, 1.52, 0]), ...thread(1.54),
  ],
  joints: [{ label: 'Twist the grip', at: [0, 1.02, 0], axis: [0, 1, 0], by: 120 }], view: [-0.4, 0.3],
});
const onStage = () => ({
  // 6 in base, 9 to 13 in high: a stepped, domed foot, a stout tube, a small knurled nut.
  parts: [
    turn([[0, 0], [0.38, 0, 0.012], [0.38, 0.055, 0.025], [0.325, 0.08, 0.01], [0.31, 0.115, 0.012], [0.2, 0.15, 0.03], [0.09, 0.17, 0.02], [0.08, 0.23, 0.015], [0, 0.23]], '2b2d32', [0, 0, 0], { f: 'gloss' }),
    ...[90, 210, 330].map((a) => cyl([0.03, 0.03, 0.02, 0.005], '0f1012', [0.31 * cos((a * PI) / 180), 0.0, 0.31 * sin((a * PI) / 180)], { f: 'rubber' })),
    cyl([0.062, 0.062, 0.62, 0.006], '3a3d44', [0, 0.52, 0], { f: 'satin' }),
    { ...cut(range(24, (i) => { const r = i % 2 ? 0.092 : 0.082; return [r4(r * cos((i * PI) / 12)), r4(r * sin((i * PI) / 12))]; }), 0.1, 'b4b8c1', [0, 0.86, 0], { r: [90, 0, 0], e: 0.012, f: 'metal' }), j: 0 }, { ...cyl([0.06, 0.082, 0.05, 0.01], 'b4b8c1', [0, 0.93, 0], { f: 'metal' }), j: 0 },
    cyl([0.04, 0.04, 0.34, 0.005], '3a3d44', [0, 1.1, 0], { f: 'gloss' }), cyl([0.055, 0.055, 0.04, 0.008], 'b4b8c1', [0, 1.27, 0], { f: 'metal' }), ...thread(1.28, 0.028),
  ],
  joints: [{ label: 'Loosen the nut', at: [0, 0.86, 0], axis: [0, 1, 0], by: 120 }], view: [-0.4, 0.3],
});
function waveStand() {
  const c = '34363c';
  return {
    parts: [
      // A thick puck, a riser that lifts, and a short arm that tilts at the top.
      turn([[0, 0], [0.5, 0, 0.012], [0.5, 0.09, 0.025], [0.46, 0.11, 0.012], [0, 0.115]], c, [0, 0, 0], { f: 'metal' }), cyl([0.44, 0.44, 0.02, 0.006], '26282d', [0, 0.118, 0], { f: 'matte' }), cyl([0.46, 0.46, 0.02, 0.004], '141518', [0, 0.005, 0], { f: 'rubber' }),
      cyl([0.1, 0.12, 0.08, 0.015], c, [0, 0.16, -0.22], { f: 'satin' }), cyl([0.07, 0.07, 1.0, 0.008], c, [0, 0.68, -0.22], { f: 'satin' }), cyl([0.082, 0.082, 0.14, 0.02], '26282d', [0, 1.14, -0.22], { f: 'rubber' }), ring([0.083, 0.007], '8d929c', [0, 1.2, -0.22], { r: [90, 0, 0], f: 'metal' }),
      cyl([0.052, 0.052, 0.3, 0.006], '6c7079', [0, 1.33, -0.22], { f: 'metal' }),
      cyl([0.095, 0.095, 0.17, 0.02], c, [0, 1.52, -0.22], { r: [0, 0, 90], f: 'satin' }), cyl([0.06, 0.06, 0.05, 0.012], '8d929c', [0.11, 1.52, -0.22], { r: OUT, f: 'metal' }), box([0.03, 0.03, 0.13, 0.01], '26282d', [0.145, 1.52, -0.22], { f: 'rubber' }),
      ...moves([box([0.1, 0.09, 0.44, 0.035], c, [0, 1.6, 0.0], { r: [-20, 0, 0], f: 'satin' }), cyl([0.07, 0.075, 0.08, 0.015], '26282d', [0, 1.72, 0.17], { f: 'satin' }), cyl([0.028, 0.028, 0.12, 0.004], 'd0d4dc', [0, 1.81, 0.17], { f: 'metal' }), cyl([0.05, 0.05, 0.03, 0.006], 'aeb3bd', [0, 1.77, 0.17], { f: 'metal' })]),
      box([0.05, 0.1, 0.05, 0.014], '26282d', [0, 0.5, -0.3], { f: 'rubber' }),
    ],
    joints: [{ label: 'Tilt the arm', at: [0, 1.52, -0.22], axis: [1, 0, 0], by: 45 }], view: [-0.6, 0.16],
  };
}

/* ---------- Lights. ---------- */
function nexigo() {
  const y = 1.05, c = '3a3d44';
  return {
    parts: [
      // A small square lamp with a bright border-to-border face, on a clip for a screen's edge.
      cut(soft(0.45, 0.45, 0.1), 0.11, c, [0, y, 0], { e: 0.03, f: 'satin' }), cut(soft(0.415, 0.415, 0.08), 0.04, 'fff3d8', [0, y, 0.052], { e: 0.014, f: 'glow' }),
      box([0.5, 0.42, 0.1, 0.04], '2c2e34', [0, y - 0.02, -0.09], { f: 'matte' }), ...range(5, (i) => box([0.3, 0.014, 0.012, 0.004], '17181b', [0, y + 0.06 - i * 0.045, -0.142])),
      ...[-0.27, -0.13, 0.03, 0.17].map((x, i) => box([i > 1 ? 0.1 : 0.09, 0.03, 0.05, 0.012], '7a7f89', [x, y + 0.45, 0], { f: 'rubber' })), pip('49e35c', 0.3, y + 0.456, 0),
      box([0.09, 0.3, 0.05, 0.015], '4a4d54', [0, y - 0.5, -0.06], { f: 'metal' }), cyl([0.07, 0.07, 0.17, 0.015], '2c2e34', [0, y - 0.62, -0.06], { r: [0, 0, 90] }), cyl([0.05, 0.05, 0.05, 0.01], '7a7f89', [0.11, y - 0.62, -0.06], { r: OUT, f: 'rubber' }),
      box([0.4, 0.06, 0.38, 0.025], c, [0, 0.33, 0], { f: 'matte' }), box([0.4, 0.12, 0.05, 0.022], c, [0, 0.28, 0.17], { f: 'matte' }), box([0.36, 0.32, 0.05, 0.022], '2c2e34', [0, 0.18, -0.16], { r: [-12, 0, 0], f: 'matte' }), box([0.36, 0.05, 0.3, 0.02], '2c2e34', [0, 0.03, -0.06], { f: 'matte' }), box([0.3, 0.02, 0.24, 0.006], '17181b', [0, 0.058, -0.04], { f: 'rubber' }),
    ],
    view: [-0.5, 0.12],
  };
}
function neewer() {
  const y = 1.72, c = '2f3137';
  return {
    parts: [
      // A broad panel, 15.5 in across, held behind by a ball on a tube that clamps to the desk.
      cut(soft(0.98, 0.66, 0.09), 0.12, c, [0, y, 0.1], { e: 0.03, f: 'satin' }), cut(soft(0.93, 0.61, 0.07), 0.03, 'fff6e6', [0, y, 0.157], { e: 0.01, f: 'glow' }), box([1.0, 0.72, 0.12, 0.04], '26282d', [0, y, 0.0], { f: 'matte' }),
      ...range(7, (i) => box([0.7, 0.018, 0.014, 0.005], '0f1012', [0, y + 0.24 - i * 0.045, -0.062])), ...[-0.3, -0.18].map((x) => cyl([0.04, 0.04, 0.03, 0.008], '7a7f89', [x, y - 0.24, -0.065], { r: FACE, f: 'rubber' })), box([0.2, 0.09, 0.02, 0.008], '0b0c10', [0.22, y - 0.24, -0.062], { f: 'gloss' }), box([0.12, 0.03, 0.01, 0.003], '7fd8ff', [0.22, y - 0.24, -0.073], { f: 'glow' }),
      blob([0.08, 0.08, 0.08], '8d929c', [0, y, -0.13], { f: 'metal' }), cyl([0.075, 0.08, 0.13, 0.015], c, [0, y - 0.09, -0.17], { f: 'satin' }), cyl([0.035, 0.035, 0.1, 0.01], '4a4d54', [0.1, y - 0.09, -0.17], { r: OUT, f: 'rubber' }),
      cyl([0.045, 0.045, 0.62, 0.006], '8d929c', [0, y - 0.42, -0.17], { f: 'metal' }), { ...cyl([0.08, 0.08, 0.14, 0.02], '1d1e22', [0, 0.98, -0.17], { f: 'rubber' }) }, cyl([0.062, 0.062, 0.6, 0.006], c, [0, 0.64, -0.17], { f: 'satin' }),
      box([0.24, 0.07, 0.4, 0.02], c, [0, 0.36, -0.06], { f: 'satin' }), box([0.2, 0.36, 0.07, 0.02], c, [0, 0.2, -0.23], { f: 'satin' }), box([0.24, 0.06, 0.4, 0.02], c, [0, 0.06, -0.06], { f: 'satin' }), cyl([0.03, 0.03, 0.24, 0.005], '8d929c', [0, 0.1, 0.03], { f: 'metal' }), cyl([0.08, 0.08, 0.03, 0.01], '1d1e22', [0, 0.23, 0.03], { f: 'rubber' }), cyl([0.07, 0.07, 0.05, 0.014], '1d1e22', [0, -0.03, 0.03], { f: 'rubber' }),
      tube([[-0.35, y - 0.3, -0.06], [-0.36, y - 0.46, -0.2], [-0.2, 1.0, -0.28], [-0.1, 0.5, -0.27]], [0.018, 0.018], '1d1e22', { f: 'rubber' }),
    ],
    view: [-0.5, 0.08],
  };
}
function neo() {
  const w = 'f2f3f6', y = 1.02, lean = -6;
  return {
    parts: [
      ...pose([
        // Square with bowed sides; a sunk round window, a foot in each corner.
        cut(oval(0.6, 0.6, 4.6, 72), 0.15, w, [0, 0, 0], { e: 0.06, f: 'satin' }),
        ring([0.485, 0.018], 'd3d6dd', [0, 0, 0.072], { f: 'satin' }), cyl([0.475, 0.475, 0.02, 0.006], 'fff1dc', [0, 0, 0.074], { r: FACE, f: 'glow' }),
        ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([a, b]) => [cyl([0.058, 0.058, 0.014, 0.005], 'fafbfc', [a * 0.435, b * 0.435, 0.077], { r: FACE, f: 'gloss' }), ring([0.06, 0.005], 'bfc3cb', [a * 0.435, b * 0.435, 0.076])]),
        // The back: a groove round it and the arch the cable winds under.
        ring([0.44, 0.012], 'cdd1d8', [0, 0, -0.073], { f: 'satin' }), cut([...range(15, (i) => [r4(0.17 * cos((i * PI) / 14)), r4(0.14 + 0.17 * sin((i * PI) / 14))]), ...range(15, (i) => [r4(-0.17 * cos((i * PI) / 14)), r4(-0.14 - 0.17 * sin((i * PI) / 14))])], 0.06, 'e2e4e9', [0, 0, -0.09], { h: [oval(0.09, 0.2, 2.6)], e: 0.018, f: 'satin' }),
      ], [lean, 0, 0], [0, y, 0]),
      // The folding stand: a lip in front, a leg behind.
      cyl([0.05, 0.05, 0.09, 0.01], 'c9ccd4', [0, 0.4, 0.05], { f: 'metal' }), box([0.46, 0.07, 0.17, 0.03], w, [0, 0.35, 0.05], { f: 'satin' }), box([0.46, 0.4, 0.045, 0.02], w, [0, 0.18, 0.13], { r: [-14, 0, 0], f: 'satin' }), box([0.4, 0.05, 0.05, 0.015], 'cdd1d8', [0, 0.045, 0.19], { f: 'rubber' }),
      cyl([0.035, 0.035, 0.46, 0.01], 'd9dce2', [0, 0.33, -0.02], { r: [0, 0, 90], f: 'satin' }), box([0.46, 0.38, 0.045, 0.02], w, [0, 0.17, -0.1], { r: [26, 0, 0], f: 'satin' }), box([0.4, 0.05, 0.05, 0.015], 'cdd1d8', [0, 0.03, -0.19], { f: 'rubber' }),
      tube([[0.1, y - 0.36, -0.08], [0.14, y - 0.5, -0.24], [0.32, 0.12, -0.42], [0.6, 0.024, -0.36], [0.86, 0.024, -0.1]], [0.022, 0.02], w, { f: 'rubber' }),
    ],
    view: [-0.5, 0.12],
  };
}

const id = (list) => Object.fromEntries(list.map(([n, m]) => [`g-microcenter-${n}`, m]));
export default id([
  [705884, akko()], [644385, gxh5()], [701599, thumbsticks('ps')], [701600, thumbsticks('xbox')], [699819, ic780()],
  [656755, gator()], [654333, onStage()], [654243, pm4100()], [718257, jbl()],
  [678845, recon({ shell: '3b3d42', dark: '232428', tint: '2a2b30', cable: '26282d', up: true })],
  [678849, recon({ shell: '2a2b30', dark: '202125', tint: '1f7fe0', cable: '1f7fe0' })],
  [693193, nightfall()], [718075, buds3()],
  [718107, stinger({ shell: 'eef0f3', plate: 'f8f9fb', pad: 'c6c9d0', dark: 'd6d9df', accent: 'e0e2e6' })],
  [718108, stinger({ shell: '2e3035', plate: '383a40', pad: '232428', dark: '212226', accent: '46b84c', lift: true })],
  [711710, hs35()],
  [651281, nova({ strap: '3a3c42', plate: '34363c', rim: '5b5f68', mic: 'down', cable: '232428' })],
  [656114, nova({ strap: '2458c8', plate: '34363c', rim: '5b5f68', mic: 'up', cable: '232428' })],
  [656316, nova({ strap: '3a3c42', plate: '34363c', rim: '5b5f68', mic: 'in', cable: '232428' })],
  [683755, kraken()], [687129, hs55()], [700895, g321()], [718083, buds3s()],
  [648983, ornata()], [700067, gmbk()], [640803, apexTkl()], [709472, eve()], [710262, sk30()], [617999, apexFull()], [706327, k752()], [695020, fun60()],
  [657282, sync({})], [669665, brio100()], [657177, sync({ v3: true })], [662707, brio300()],
  [695254, a6()], [695255, a8()], [695258, t669()], [700395, solocast()], [675513, seiren()],
  [686972, waveStand()], [663690, nexigo()], [668646, neewer()], [686973, neo()], [659328, gk30()], [690144, aura()],
]);

export { apexFull, apexTkl, board, crown, cushion, ear, g321, HEAD, lead, moves, OUT, oval, over, seventyFive, sixtyFive, swing, U, full as fullKeys, wire };
