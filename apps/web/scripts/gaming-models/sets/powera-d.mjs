/** The rest of PowerA's shop: pads, headsets, earbuds, light strips, cases and a car charger. Outlines and places measured on the maker's photos; no picture is used, no lettering, no logos. */
import { blob, box, cut, cyl, FACE, hull, ring, rounded, tube, turn } from '../kit.mjs';
import { bent, cloth, coil, ear, even, front, joined, leans, ls10, oblong, oval, plan, pose, rise, round, shells, spectra, stick, strap, usbA } from './powera-b.mjs';
import { caseTwo, lights, NIGHT, plain, portalCase, wiredTwo } from './powera-c.mjs';
import { advantage, dense, gem, hill, inset, lighter, pill, roundPad, standard, trigger, within } from './xbox-retro-pads.mjs';

const { cos, sin, PI } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const many = (n, f) => range(n, f).flat();
const r4 = (v) => +v.toFixed(4);
const F = 0.17, OUT = [0, 0, -90];
/** The same thing in other colours. */
const dyed = (m, to) => ({ ...m, parts: m.parts.map((q) => ({ ...q, c: to[q.c] ?? q.c })) });
const moved = (parts, [x, y, z]) => pose(parts, [0, 0, 0], [x, y, z]);

/* ---------- Pads. ---------- */
/** Switch 2 pad of the white one with lights, in black. */
const twoBlack = () => dyed(wiredTwo(), { eef0f4: '33353a', b3b7bf: '15161a', f7f8fa: '3f4249', e2e5ea: '2c2e33', '6d717b': '0d0e10', c3c7ce: '5b5e67', d9dce2: '26282c', dfe2e7: '2b2d32', eceef1: '3c3f46', dfe1e6: '4a4d55', '8b8f98': '15161a', f4f5f7: '43464d', e6e8ec: '34363c' });
/** Arctic Ice: white, with pale blue lightning branching over its right side. */
const ICE = plain('eff1f4', 'e6e8ec', 'c9cdd4', 'e0e3e8', 'f8f9fb', { cable: 'eceef1', crown: 'eceef1', crownHi: 'f8f9fb', rim: 'c3c7ce', collar: 'dcdfe4', well: 'b3b7bf', post: 'dfe2e7', crossRim: 'aeb3bc', guide: '26282c', guideRim: 'b3b7bf', cap: 'e2e5ea', face: 'f4f5f7', lamp: 'c9cdd4', lock: 'c9cdd4', paddle: 'f4f5f7' });
const bolts = ({ P, o }) => {
  const flat = inset(dense(o), F * 0.5 + 0.004), at = (x, y) => P(500 + (x - 397) * 0.7234, 358 + (y - 237) * 0.733);
  // Each crack: how wide it is at its middle, whether it thins at its ends, and its corners.
  const way = [
    [46, 0.5, [[896, 292], [860, 268], [806, 266], [778, 300], [740, 336], [690, 368], [650, 404], [612, 446]]], [30, 0.5, [[610, 600], [560, 606], [500, 612], [450, 634], [404, 662], [380, 704]]],
    [9, 1, [[640, 380], [592, 368], [548, 398], [500, 400], [452, 388]]], [10, 1, [[684, 246], [642, 254], [612, 240], [574, 244]]], [8, 1, [[628, 210], [630, 236], [644, 262], [640, 300]]], [10, 1, [[784, 190], [786, 208], [800, 224], [792, 262]]], [8, 1, [[846, 226], [838, 262]]],
    [12, 0.8, [[826, 384], [856, 418], [884, 430], [922, 418]]], [16, 0.8, [[888, 424], [902, 452], [906, 494], [944, 520], [954, 486]]], [8, 1, [[884, 432], [864, 462], [858, 494], [816, 498], [778, 530], [740, 516], [706, 520], [662, 524]]], [10, 1, [[706, 494], [708, 520], [684, 550], [644, 560], [634, 596], [640, 636]]], [7, 1, [[684, 550], [680, 606], [644, 622]]],
    [12, 0.8, [[462, 512], [430, 516], [398, 520], [380, 492], [356, 486]]], [9, 0.8, [[398, 520], [386, 574], [394, 604], [424, 640]]], [9, 1, [[318, 602], [330, 640], [350, 656], [398, 662]]], [9, 0.8, [[380, 690], [330, 684], [276, 706], [206, 706], [192, 664], [166, 656]]],
    [22, 0.6, [[566, 604], [584, 636], [606, 652]]], [10, 0.8, [[600, 648], [646, 646], [690, 670], [710, 690], [716, 740]]], [8, 1, [[584, 640], [574, 680], [584, 706]]], [8, 1, [[710, 688], [672, 706], [640, 714]]], [7, 1, [[440, 656], [462, 676], [440, 704], [404, 700]]],
  ];
  return way.flatMap(([w, thin, l], k) => {
    const pts = l.slice(1).reduce((a, q, i) => { const [x, y] = l[i]; return [...a, ...range(6, (n) => [x + ((q[0] - x) * (n + 1)) / 6, y + ((q[1] - y) * (n + 1)) / 6])]; }, [l[0]]).map((q) => at(...q)).filter((q) => within(flat, q)), n = pts.length, wide = w * 0.7234 * 0.0017 * 0.5;
    if (n < 4) return [];
    const off = (s) => pts.map(([x, y], i) => { const [a, b] = [pts[Math.max(0, i - 2)], pts[Math.min(n - 1, i + 2)]], u = b[0] - a[0], v = b[1] - a[1], d = Math.hypot(u, v), t = wide * (0.25 + 0.75 * sin((PI * (i + 0.5)) / n) ** thin) * (1 + 0.16 * sin(i * 2.3 + s)); return [r4(x - (v / d) * t * s), r4(y + (u / d) * t * s)]; });
    return [cut([...off(1), ...off(-1).reverse()], 0.008, w > 20 ? '7fd6dc' : '8adbe0', [0, 0, F + 0.0005 + k * 0.0002], { e: 0.002, f: 'satin' })];
  });
};
/** XP-ULTRA: a small pad that sits in a pair of long grips; the phone clip and the lead stand by it. */
function ultra() {
  const P = front(270, 443, 0.0033), z = 0.2, K = '15161a', c = '36383e', g = '484a53', hi = '5b5e67', o = (l) => even(l.map(([x, y]) => P(x, y)));
  const hold = o([[270, 176], [340, 176], [400, 172], [430, 170], [452, 164], [464, 172], [476, 210], [490, 275], [504, 340], [513, 392], [505, 425], [478, 442], [450, 437], [425, 410], [400, 372], [376, 351], [330, 349], [270, 349]]);
  const pad = o([[270, 108], [345, 109], [400, 116], [426, 136], [434, 170], [438, 220], [442, 272], [437, 296], [416, 305], [384, 308], [362, 322], [330, 329], [298, 322], [270, 320]]);
  const L = P(150, 178), R = P(332, 268), D = P(203, 281), up = z - F, on = (parts) => moved(parts, [0, 0, up]);
  const st = { r: 0.086, collar: '24262b', well: K, post: '26282d', c: '3c3f46', top: '4a4d55' };
  const clip = [
    // A long back plate with a jaw at each end, on a jointed arm with a round knob, over the foot that locks to the pad.
    box([0.3, 0.86, 0.05, 0.02], c, [0, 1.12, 0], { f: 'satin' }), box([0.2, 0.7, 0.02, 0.01], '2b2d32', [0, 1.14, 0.03], { f: 'rubber' }), box([0.32, 0.05, 0.17, 0.016], c, [0, 1.54, 0.06]), box([0.32, 0.09, 0.035, 0.014], hi, [0, 1.52, 0.14]), box([0.34, 0.05, 0.19, 0.016], c, [0, 0.72, 0.07]), box([0.34, 0.12, 0.035, 0.014], hi, [0, 0.76, 0.15]),
    box([0.2, 0.42, 0.07, 0.02], '2f3136', [0, 0.55, -0.02], { r: [-14, 0, 0] }), cyl([0.085, 0.085, 0.34, 0.014], c, [0, 0.4, 0], { r: OUT, f: 'satin' }), ...[-1, 1].map((s) => cyl([0.1, 0.1, 0.05, 0.012], hi, [s * 0.19, 0.4, 0], { r: OUT })),
    box([0.24, 0.34, 0.08, 0.02], c, [0, 0.22, 0.03], { r: [16, 0, 0] }), box([0.34, 0.09, 0.22, 0.02], c, [0, 0.045, 0.07]), box([0.2, 0.03, 0.08, 0.01], K, [0, 0.1, 0.1]),
  ];
  return {
    parts: [
      ...shells(hold, { F: 0.16, c: g, back: '43454e', well: '0d0e10', grip: { p: [0.14, 0.4, 0.17, 2.3, 1.1, 1.15], at: [0.63, 0.4, -0.14], r: [0, 0, 11], edge: hi }, screws: [[0.69, 0.1, -0.28], [0.67, 0.44, -0.3]] }),
      cut(pad, 0.27, c, [0, 0, up + 0.045], { o: 1, e: 0.05, f: 'satin' }), cut(inset(dense(pad), -0.007), 0.05, K, [0, 0, 0.07], { e: 0.01, f: 'matte' }), cut(inset(dense(pad), 0.05), 0.02, '3b3d44', [0, 0, z - 0.006], { e: 0.007, f: 'satin' }),
      ...on([
        hill(L, 0.158, 0.125, c, 0.046), hill(R, 0.158, 0.125, c, 0.046), ...stick(L, F + 0.01, { ...st, j: 0 }), ...stick(R, F + 0.01, { ...st, j: 1 }), ...roundPad(D, 0.128, { hillC: c, well: K, c: '2f3136', hi: '4a4d55', R: 0.165 }),
        ...[[386, 152, 'e8c81e'], [418, 185, 'dc2c34'], [386, 218, '3fae48'], [352, 185, '38a8d8']].flatMap(([x, y, t]) => [...gem(P(x, y), 0.049, '1d1e22', '4a4d55'), cyl([0.021, 0.021, 0.008, 0.003], t, [...P(x, y), F + 0.0595], { r: FACE, f: 'gloss' })]),
        ...gem(P(267, 192), 0.05, 'eceef1', K), ...pill(P(231, 163), 0.08, 0.056, '2b2d32', hi), ...pill(P(302, 163), 0.08, 0.056, '2b2d32', hi), ...pill(P(266, 223), 0.08, 0.056, '2b2d32', hi), ...pill(P(266, 287), 0.032, 0.06, '2b2d32', hi),
        cut(rounded([[-0.21, 1.095, 0.02], [0.21, 1.095, 0.02], [0.17, 0.965, 0.03], [-0.17, 0.965, 0.03]]), 0.014, '2b2d32', [0, 0, F + 0.004], { e: 0.004, f: 'satin' }), box([0.29, 0.03, 0.02, 0.008], K, [0, 1.065, F + 0.008], { f: 'matte' }),
      ]),
      tube([[0.2, 1.1, 0], [0.34, 1.13, -0.02], [0.45, 1.1, -0.03], [0.53, 1.02, -0.05]], [0.055, 0.045], '43464d', { m: 1, f: 'gloss' }), ...trigger([0.42, 1.0, -0.14], '3a3d44', 0.22, -14),
      // The latch in the foot; the spine down the back with its two slots; a square button under each hand.
      box([0.22, 0.05, 0.16, 0.014], '34363c', [0, 0.33, 0.1]), box([0.1, 0.04, 0.1, 0.01], K, [0, 0.3, 0.1]), cut(rounded([[-0.2, 0.92, 0.04], [0.2, 0.92, 0.04], [0.14, 0.34, 0.04], [-0.14, 0.34, 0.04]]), 0.08, '52545e', [0, 0, -0.17], { e: 0.025, f: 'satin' }), ...[0.86, 0.72].map((y) => box([0.18, 0.045, 0.03, 0.008], K, [0, y, -0.205], { f: 'matte' })), box([0.12, 0.08, 0.03, 0.016], '3a3c43', [0, 0.55, -0.208]),
      cut(oblong(0.09, 0.15, 0.03), 0.05, '3a3c43', [0.44, 0.42, -0.245], { r: [0, 0, 12], m: 1, e: 0.012, f: 'gloss' }), box([0.12, 0.02, 0.05, 0.02], '08090b', [0, 1.1, 0.0]),
      ...pose(clip, [0, -14, 0], [1.24, 0, 0.02]),
      // The lead, wound flat and strapped.
      ...range(4, (i) => tube(range(29, (k) => { const a = (k / 28) * 2 * PI; return [r4(0.02 + (0.4 - i * 0.045) * cos(a)), r4(0.03 + i * 0.016), r4(0.66 + (0.19 - i * 0.034) * sin(a))]; }), [0.023, 0.023], '3f4249', { f: 'cloth' })), box([0.09, 0.13, 0.46, 0.02], '2b2d32', [0, 0.055, 0.66], { f: 'cloth' }),
      ...usbA(0.52, 0.06, 0.55, [90, 0, -76], '3a3d44'), box([0.17, 0.05, 0.09, 0.016], '3a3d44', [0.47, 0.045, 0.78], { r: [0, 8, 0] }), box([0.07, 0.022, 0.06, 0.008], 'c9ccd4', [0.585, 0.045, 0.765], { r: [0, 8, 0], f: 'metal' }),
    ],
    joints: leans([L, z], [R, z]), view: [-0.35, 0.18],
  };
}

/* ---------- Light strip on its reel. 1 = 50 mm. ---------- */
/** The reel lies flat: two flanges with four spokes, the strip wound between them. */
const reel = (R, c, lit, w = 0.2) => {
  const n = Math.round((R * 0.86 - R * 0.34) / 0.052), flange = (y) => [plan(round(R, 48), 0.03, c, [0, y, 0], { e: 0.008, f: 'satin', h: [round(R * 0.86, 48)] }), plan(round(R * 0.3, 32), 0.03, c, [0, y, 0], { e: 0.008, f: 'satin', h: [round(R * 0.11, 20)] }), ...range(4, (i) => { const a = 25 + i * 90, q = (a * PI) / 180, m = R * 0.58; return box([R * 0.6, 0.03, R * 0.15, 0.008], c, [m * cos(q), y, -m * sin(q)], { r: [0, a, 0], f: 'satin' }); })];
  return [...flange(0.02), ...flange(w + 0.05), plan(round(R * 0.29, 32), w, 'd5d8df', [0, w / 2 + 0.035, 0], { h: [round(R * 0.12, 20)] }), ...range(n, (i) => { const r = R * 0.34 + i * 0.052; return plan(round(r + 0.03, 44), w - 0.02, i % 3 === 2 ? 'e6e8ec' : lit[i % lit.length], [0, w / 2 + 0.035, 0], { e: 0.004, f: i % 3 === 2 || lit.length < 2 ? 'satin' : 'glow', h: [round(r, 44)] }); })];
};
/** A length of strip on its edge along the floor: white tape, copper marks, a lamp every so often. */
const strip = (line, w, lamps, on) => {
  const path = bent(line, 0.016, 0.016, 60), half = path.length / 2, mid = range(half, (i) => { const [a, b] = [path[i], path.at(-1 - i)]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; });
  const at = (k) => { const i = Math.min(half - 2, Math.round(k * (half - 1))), [a, b] = [mid[i], mid[i + 1]]; return [a, (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / PI]; };
  return [plan(path, w, 'f1f3f7', [0, w / 2 + 0.01, 0], { e: 0.003, f: 'satin' }), ...many(lamps, (i) => { const [[x, y], t] = at((i + 0.5) / lamps); return [box([0.06, 0.06, 0.04, 0.008], on, [x, w / 2 + 0.01, y], { r: [0, t, 0], f: 'glow' }), ...(i % 3 ? [] : range(3, (k) => { const [[a, b], s] = at((i + 1) / lamps); return box([0.05, 0.022, 0.022, 0.002], 'e08a3a', [a, 0.05 + k * ((w - 0.08) / 2), b], { r: [0, s, 0], f: 'satin' }); }))]; })];
};
const lightStrip = () => ({
  parts: [...moved(reel(1.0, 'eef0f4', ['3f6cff', '5b8cff']), [0.45, 0, -0.25]), ...strip([[1.2, 0.42], [1.05, 0.75], [0.7, 1.05], [0.2, 1.2], [-0.3, 1.1], [-0.68, 0.78], [-0.85, 0.35], [-0.95, -0.1], [-1.15, -0.42], [-1.5, -0.55]], 0.2, 22, 'a9bcff')],
  view: [-0.25, 0.62],
});
/** The Xbox pad with lights, its reel of strip and the switch that hangs on the strip's lead. */
const padAndStrip = () => {
  const m = standard({ ...NIGHT, cable: '464950', lock: '8a8e97', tint: ['eceef2'] }, { more: (at) => [...lights(['ff9f2e', '3fe04b', '7be02e', 'ffb42e', '8a5cff'])(at), ...advantage({ ...NIGHT, lock: '8a8e97' })()] });
  return { ...m, view: [-0.3, 0.3], parts: [
    ...m.parts, ...moved(reel(0.5, '3a3d44', ['2f3640'], 0.13), [1.36, 0, 0.12]), ...strip([[1.72, 0.44], [1.6, 0.62], [1.42, 0.68], [1.26, 0.66]], 0.12, 5, 'f4f6fa'),
    tube([[1.26, 0.06, 0.66], [1.14, 0.04, 0.7], [1.05, 0.05, 0.74]], [0.016, 0.016], '26282c', { f: 'rubber' }), box([0.42, 0.08, 0.13, 0.02], '2f3136', [0.84, 0.045, 0.78], { r: [0, 10, 0] }), ...range(3, (i) => cyl([0.024, 0.024, 0.014, 0.005], '6d717b', [0.74 + i * 0.1, 0.09, 0.797 - i * 0.0175])),
    tube([[0.64, 0.05, 0.82], [0.5, 0.03, 0.86], [0.34, 0.03, 0.74], [0.42, 0.03, 0.6], [0.56, 0.03, 0.62], [0.52, 0.03, 0.78], [0.28, 0.03, 0.86], [0.12, 0.05, 0.84]], [0.016, 0.016], '26282c', { f: 'rubber' }), ...usbA(0.04, 0.055, 0.83, [90, 0, 94], '34363c'),
  ] };
};

/* ---------- Headsets and earbuds. ---------- */
/** The first LS10X: ls10's frame with a bare plastic band, a broad ring round the disc and no coiled wire. */
const first = (c, insert) => {
  const m = ls10(c), wire = (q) => q.s === 'tube' && q.m && q.p.length === 25;
  return { ...m, parts: [...m.parts.filter((q) => !wire(q)).map((q) => (q.c === c.band && q.f === 'cloth' ? { ...q, f: 'satin' } : q)),
    ring([0.322, 0.014], c.hi, [0.765, 0.5, 0], { r: [0, 90, 0], m: 1, f: 'gloss' }), cyl([0.1, 0.1, 0.012, 0.004], c.mark, [0.836, 0.5, 0], { r: OUT, m: 1, f: 'gloss' }),
    // The insert that runs up each side of the band.
    ...[[1, 30], [150, 179]].map(([from, to]) => strap({ rx: 0.757, top: 1.727, y0: 1.12, th: 0.03, d: 0.1, from, to, e: 0.004 }, insert, { f: 'gloss' })),
  ] };
};
/** LS500X: deep cups that flare to a flat-sided rim, a big low disc, a cloth band clasped to an arm that narrows to a point, a short stiff microphone. */
function ls500({ c, pad, inner, band, under, disc, mark, clasp, wire, arm = c, edge }) {
  const y = 0.62, x = 0.5, H = { rx: 0.82, top: 1.74, y0: 1.2 }, at = [0.66, 0.24, 0.2];
  return {
    parts: [
      ear(oval(0.4, 0.47, 2.3), 0.24, pad, [x - 0.07, y], { h: [oval(0.2, 0.28, 2.2)], e: 0.085, f: 'cloth' }), ear(oval(0.25, 0.32, 2.2), 0.03, inner, [x, y], { e: 0.006, f: 'cloth' }),
      hull([[0, 0.45, -0.42, 0.42, 2.5], [0.03, 0.478, -0.445, 0.445, 2.5], [0.12, 0.482, -0.45, 0.45, 2.5], [0.16, 0.465, -0.435, 0.435, 2.4], [0.27, 0.36, -0.37, 0.33, 2.2], [0.285, 0.34, -0.35, 0.31, 2.1]].map(([d, h, , b, n]) => [d, b, -h, h, n]), c, { at: [x + 0.03, y, 0], r: [0, 90, 0], m: 1, f: 'satin' }),
      ear(oval(0.452, 0.49, 2.5), 0.014, edge, [x + 0.05, y], { e: 0.005, f: 'gloss' }), cyl([0.29, 0.3, 0.05, 0.016], disc, [x + 0.325, y - 0.045, 0], { r: OUT, m: 1, f: 'satin' }), ring([0.3, 0.008], edge, [x + 0.315, y - 0.045, 0], { r: [0, 90, 0], m: 1 }), cyl([0.1, 0.1, 0.012, 0.004], mark, [x + 0.352, y - 0.05, 0], { r: OUT, m: 1, f: 'gloss' }),
      // The band, its lining, the clasps, and the arm down to the cup.
      strap({ ...H, th: 0.05, d: 0.36, foot: 1.24 }, band, { f: 'cloth' }), strap({ rx: 0.775, top: 1.695, y0: 1.2, th: 0.055, d: 0.32, from: 1, to: 179, e: 0.018 }, under, { f: 'cloth' }), ear(oblong(0.4, 0.1, 0.02, [0, 1.25]), 0.075, clasp, [0.795, 0], { e: 0.014, f: 'satin' }),
      ear(rounded([[-0.18, 1.22, 0.02], [-0.18, 1.12, 0.1], [-0.055, 0.96, 0.05], [-0.045, 0.84, 0.03], [0.045, 0.84, 0.03], [0.055, 0.96, 0.05], [0.18, 1.12, 0.1], [0.18, 1.22, 0.02]]), 0.07, arm, [0.8, 0], { e: 0.022, f: 'satin' }), box([0.12, 0.1, 0.08, 0.02], arm, [0.74, 0.9, 0], { m: 1 }), coil([0.74, 1.18, 0.05], [0.66, 1.03, 0.05], 0.034, 2, 0.013, wire),
      ...range(3, (i) => box([0.05, 0.014, 0.03, 0.005], edge, [x + 0.12, y + 0.478, -0.1 - i * 0.05], { m: 1 })), cyl([0.05, 0.05, 0.06, 0.012], arm, at, { r: OUT }),
      ...joined([tube([at, [0.66, 0.17, 0.32], [0.63, 0.12, 0.45], [0.55, 0.085, 0.6], [0.47, 0.065, 0.7]], [0.04, 0.034], c, { f: 'satin' }), box([0.075, 0.075, 0.12, 0.02], c, [0.45, 0.062, 0.725], { r: [0, -40, 0] }), box([0.02, 0.05, 0.08, 0.006], under, [0.42, 0.062, 0.7], { r: [0, -40, 0], f: 'cloth' })], 0),
    ],
    joints: [{ label: 'Swing the microphone', at, axis: [1, 0, 0], by: -100 }], view: [-0.55, 0.14],
  };
}
/** Quest earbuds: a hook over the ear, a round dial, a battery bar; their case stands open behind, the adapter lies in front. 1 = 34 mm. */
function questBuds() {
  const W = 'eceef1', S = 'd5d8df', K = '34363d', P = front(160, 378, 0.0046);
  const at = (x, y, z) => [...P(x, y), z];
  const bud = [
    tube([at(232, 150, 0), at(226, 122, 0), at(180, 109, 0), at(128, 122, 0), at(92, 170, -0.01), at(80, 222, -0.02), at(90, 272, -0.02), at(112, 300, -0.02)], [0.062, 0.085], W, { f: 'satin' }), cyl([0.118, 0.118, 0.62, 0.045], W, at(172, 326, -0.02), { r: [0, 0, -113.7], f: 'satin' }),
    // The body slants down from the dial; the soft tip points in, to the ear.
    cyl([0.17, 0.165, 0.62, 0.12], W, at(183, 205, 0.0), { r: [0, 0, -18.4], f: 'satin' }), cyl([0.185, 0.19, 0.09, 0.02], 'f6f7f9', at(202, 148, 0.19), { r: FACE, f: 'gloss' }), ring([0.19, 0.006], '9b9ea4', at(202, 148, 0.152), { f: 'satin' }), blob([0.012, 0.012, 0.008], '17181b', at(156, 180, 0.17)), blob([0.014, 0.014, 0.01], '17181b', at(162, 260, 0.13)),
    ...pose([cyl([0.09, 0.12, 0.16, 0.02], S, [0, 0.02, 0]), turn([[0.08, 0.06], [0.16, 0.08, 0.03], [0.175, 0.16, 0.05], [0.13, 0.27, 0.06], [0.06, 0.31, 0.02], [0.05, 0.22]], 'f6f7f9', [0, 0, 0], { f: 'rubber' })], [-60, 0, -58], at(200, 248, -0.08)),
  ];
  const w = 1.7, sq = (g) => oblong(w + g * 2, w + g * 2, 0.42 + g);
  const base = [
    plan(sq(0), 0.44, W, [0, 0.23, 0], { e: 0.1, f: 'satin' }), plan(sq(-0.08), 0.03, K, [0, 0.45, 0], { e: 0.01, f: 'satin' }), ...[-1, 1].flatMap((s) => [plan(oval(0.24, 0.3, 2.4), 0.02, '1d1e22', [s * 0.42, 0.462, -0.2], { e: 0.006, f: 'matte' }), plan(oblong(0.6, 0.2, 0.09), 0.02, '1d1e22', [s * 0.42, 0.462, 0.42], { e: 0.006, f: 'matte' })]), plan(oblong(0.5, 0.2, 0.09), 0.02, '15161a', [0, 0.465, 0.12], { e: 0.006, f: 'matte' }), cyl([0.05, 0.05, 0.02, 0.006], 'c9ccd4', [0, 0.468, -0.6]), blob([0.016, 0.016, 0.01], 'ffb43a', [0, 0.24, 0.85], { f: 'glow' }),
  ];
  const lid = pose([plan(sq(0), 0.3, W, [0, 0.15, 0], { e: 0.09, f: 'satin' }), plan(sq(-0.08), 0.03, K, [0, 0.005, 0], { e: 0.01, f: 'satin' }), plan(oblong(1.2, 0.9, 0.3), 0.02, '1d1e22', [0, -0.008, -0.08], { e: 0.008, f: 'matte' }), plan(oblong(0.6, 0.2, 0.095), 0.03, '15161a', [0, -0.012, 0.6], { e: 0.008, f: 'matte' }), ...[-1, 1].map((s) => box([0.3, 0.02, 0.07, 0.01], W, [s * 0.52, -0.015, 0.42], { r: [0, s * 28, 0] }))], [-80, 0, 0], [0, 0.52 + 0.85, -0.98]);
  const adapter = [box([0.62, 0.22, 0.3, 0.1], W, [0, 0.11, 0], { f: 'satin' }), box([0.62, 0.006, 0.304, 0.002], S, [0, 0.12, 0]), box([0.16, 0.05, 0.2, 0.02], 'aeb3be', [0.1, 0.12, -0.24], { f: 'metal' }), box([0.16, 0.06, 0.01, 0.02], '15161a', [-0.06, 0.11, 0.149], { f: 'matte' })];
  return {
    parts: [
      ...moved(base, [0, 0, -0.15]), ...lid, ...moved(bud, [-1.45, 0, 0.35]), ...mirrored(moved(bud, [-1.45, 0, 0.35])), ...pose(adapter, [0, 12, 0], [-0.3, 0, 1.15]),
      ...[[0.42, 1.05], [0.72, 1.0], [0.5, 1.33], [0.82, 1.28]].map(([x, z]) => turn([[0.08, 0], [0.12, 0.01, 0.02], [0.125, 0.07, 0.04], [0.1, 0.15, 0.05], [0.05, 0.19, 0.02], [0.04, 0.1]], 'f6f7f9', [x, 0, z], { f: 'rubber' })),
    ],
    view: [-0.25, 0.32],
  };
}
/** Left for right: the kit's own mirror (`m`) kept to the far side only. */
const mirrored = (parts) => parts.map((q) => {
  const [a, b, d] = q.r ?? [0, 0, 0], o = { ...q, at: [-(q.at?.[0] ?? 0), q.at?.[1] ?? 0, q.at?.[2] ?? 0], r: [a, -b, -d] };
  if (q.s === 'tube') return { ...o, p: q.p.map(([x, y, z]) => [-x, y, z]) };
  if (q.s === 'cut') return { ...o, p: q.p.map(([x, y]) => [-x, y]).reverse(), ...(q.h ? { h: q.h.map((l) => l.map(([x, y]) => [-x, y]).reverse()) } : {}) };
  return o;
});

/* ---------- Cases and the car charger. ---------- */
/** The kit: the Switch 2 case, two screen films, a cloth, and a red sticker for dust. */
const kit = () => {
  const m = caseTwo(), sheet = (w, d, at, t) => pose([plan(oblong(w, d, 0.05), 0.012, 'c9d2de', [0, 0, 0], { e: 0.003, f: 'clear' }), plan(oblong(w, d, 0.05), 0.012, 'eef2f7', [0, 0, 0], { e: 0.003, f: 'gloss', h: [oblong(w - 0.035, d - 0.035, 0.04)] }), box([0.2, 0.014, 0.12, 0.004], 'f0562e', [-w / 2 + 0.06, 0.003, -d / 2 + 0.06])], [0, t, 0], at);
  return { ...m, view: [-0.35, 0.34], parts: [...m.parts, ...sheet(1.7, 0.96, [0.68, 0.012, 1.0], 0), ...sheet(1.7, 0.96, [0.42, 0.034, 1.36], 4), ...cloth(0.7, 0.7, '2b2d32', 6, [-0.98, 0, 1.15]), box([0.3, 0.012, 0.3, 0.004], 'e0342e', [-1.0, 0.075, 0.72], { r: [0, 8, 0], f: 'gloss' }), box([0.32, 0.066, 0.32, 0.01], 'e6e8ec', [-1.0, 0.034, 0.72], { r: [0, 8, 0] })] };
};
/** The Portal case in white over black. */
const portalWhite = () => dyed(portalCase(), { '37383d': 'eceef1', '3f4046': 'f4f5f7', '3a3b40': 'eceef1', '2f344c': '2b2d32', '2b3046': '26282c', '1f2336': '1b1c20', '3a405c': '303238', '454b69': '3a3d44', '343a54': '2b2d32', '4a4f68': '34363c' });
/** Car charger: a round nose with a sprung pin and two sprung side contacts, a square body under it, a ribbed boot and a long braided lead. 1 = 50 mm. */
function carCharger() {
  const K = '313338', M = 'c9ccd4', up = 0.62, y = (v) => up + (945 - v) * 0.0049;
  return {
    parts: [
      rise([[y(945), 0.27, 0.2, -0.2, 5], [y(938), 0.278, 0.208, -0.208, 5], [y(860), 0.278, 0.208, -0.208, 5], [y(815), 0.262, 0.21, -0.21, 3.5], [y(782), 0.236, 0.222, -0.222, 2.2]], K, { f: 'satin' }), cyl([0.232, 0.232, 0.014, 0.003], '15161a', [0, y(777), 0], { f: 'matte' }),
      turn([[0, y(774)], [0.228, y(774), 0.01], [0.226, y(645)], [0.2, y(620), 0.04], [0.13, y(604), 0.03], [0.07, y(602)], [0, y(602)]], '36383e', [0, 0, 0], { f: 'satin' }), cyl([0.052, 0.058, 0.13, 0.03], M, [0, y(590), 0], { f: 'metal' }), cyl([0.075, 0.08, 0.03, 0.008], '1b1c20', [0, y(603), 0]),
      // A bowed leaf of steel at each side.
      ...[1, -1].map((s) => cut(bent([[s * 0.21, y(718)], [s * 0.255, y(702)], [s * 0.268, y(686)], [s * 0.255, y(670)], [s * 0.21, y(655)]], 0.022), 0.1, M, [0, 0, 0], { e: 0.006, f: 'metal' })),
      box([0.22, 0.05, 0.16, 0.02], '26282c', [0, up - 0.02, 0]), ...range(6, (i) => cyl([0.082 - i * 0.004, 0.085 - i * 0.004, 0.03, 0.008], '34363c', [0, up - 0.065 - i * 0.042, 0], { f: 'rubber' })),
      tube([[0, up - 0.06, 0], [0, up - 0.35, 0], [0.02, 0.16, 0.03], [0.14, 0.05, 0.14], [0.45, 0.045, 0.2], [0.8, 0.045, 0.05], [0.86, 0.045, -0.3], [0.5, 0.045, -0.55], [0, 0.045, -0.6], [-0.5, 0.045, -0.52], [-0.84, 0.045, -0.2], [-0.72, 0.045, 0.18], [-0.3, 0.045, 0.42], [0.2, 0.05, 0.5], [0.62, 0.05, 0.46]], [0.042, 0.042], '43464d', { f: 'cloth' }),
      cyl([0.05, 0.062, 0.12, 0.01], '34363c', [0.68, 0.06, 0.45], { r: OUT, f: 'rubber' }), box([0.26, 0.11, 0.17, 0.03], '34363c', [0.84, 0.06, 0.44], { r: [0, 4, 0] }), box([0.13, 0.045, 0.12, 0.02], M, [1.02, 0.06, 0.43], { r: [0, 4, 0], f: 'metal' }),
    ],
    view: [-0.35, 0.22],
  };
}

const P = (id) => `g-powera-${id}`;
const VOLT = { c: 'b4dc1e', hi: 'a0c818', pad: '3a3c42', inner: '26272c', under: 'dfe2e7', wire: 'b4dc1e', tag: 'dfe2e7', disc: 'bce428', knurl: 'a8d01a', tip: '7f9f12', band: 'b4dc1e', seam: '8fb014', fork: 'c4ea38', slots: '5b7010', mark: '26282c' };
const COAL = { c: '313338', hi: '4a4d55', pad: '2f3136', inner: '5b5e67', under: '2b2d32', wire: '3f4249', tag: '34363c', disc: '3a3c42', knurl: '43464d', tip: 'c8303a', band: '2f3136', seam: '4a4d55', fork: '4a4d55', slots: '17181b', mark: '8b8f98' };
const MODELS = {
  [P('nsgp0523-01')]: twoBlack(), [P('1522807-01')]: spectra({ glow: ['ff3a3a', 'a04bff', 'd04bff', 'ff4a3a', '5b6cff'], lead: false }), [P('xbgp0519-01')]: standard(ICE, { more: (at) => [...bolts(at), ...advantage(ICE)()] }), [P('xbgp0076-01')]: padAndStrip(), [P('1526788-01')]: ultra(),
  [P('1519628-03')]: first(COAL, '6d717b'), [P('1525658-01')]: first(VOLT, 'c4ea38'),
  [P('xbhs0505-01')]: ls500({ c: 'eceef1', pad: 'c4c1bd', inner: 'b0b3b7', band: 'e2e4e8', under: 'b9b6b2', disc: 'f1f3f6', mark: 'b09a3e', clasp: 'e4e6ea', wire: 'a5a9b0', edge: 'cfd3d9' }),
  [P('xbhs0506-01')]: ls500({ c: '34449a', pad: '4a6490', inner: '26365e', band: '43608f', under: '3a5480', disc: '4d6a98', mark: '1d2c50', clasp: '4a6694', wire: '7a4fc0', arm: '45629a', edge: '5b3fa8' }),
  [P('mqhs0426-01')]: questBuds(), [P('cpac0235-01')]: lightStrip(), [P('nscs0561-01')]: kit(), [P('pscs0355-01')]: portalWhite(), [P('1502653-01')]: carCharger(),
};
export default Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, { ...m, parts: m.parts.map(lighter) }]));
