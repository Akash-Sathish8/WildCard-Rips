/** Short names for the shapes of src/art/three/generators/gaming.ts, and what whole families share. */
const part = (s, p, c, o = {}) => ({ s, p, c, ...o });
export const blob = (p, c, at, o) => part('blob', p, c, { at, ...o });
export const box = (p, c, at, o) => part('box', p, c, { at, ...o });
export const cyl = (p, c, at, o) => part('cyl', p, c, { at, ...o });
export const cap = (p, c, at, o) => part('cap', p, c, { at, ...o });
export const ring = (p, c, at, o) => part('ring', p, c, { at, ...o });
export const turn = (p, c, at, o) => part('turn', p, c, { at, ...o });
export const cut = (p, d, c, at, o) => part('cut', p, c, { d, at, ...o });
export const tube = (p, t, c, o) => part('tube', p, c, { t, ...o });
export const hull = (p, c, o) => part('hull', p, c, o);
/** An outline with round corners: [x, y, radius] each. */
export const rounded = (points) => points.flatMap(([x, y, r = 0], i) => {
  if (!r) return [[x, y]];
  const [a, b] = [points.at(i - 1), points[(i + 1) % points.length]].map(([p, q]) => { const l = Math.hypot(p - x, q - y); return [(p - x) / l, (q - y) / l]; });
  return Array.from({ length: 9 }, (_, k) => { const t = k / 8; return [0, 1].map((n) => +([x, y][n] + r * (a[n] * (1 - t) ** 2 + b[n] * t ** 2)).toFixed(4)); });
});
/** A line painted on a blob's skin, through places given as [degrees round from the front, degrees up]. */
export const mark = ([rx, ry, rz, n = 2], at, way, t, c, o) => {
  const pts = [];
  for (let i = 0; i < way.length - 1; i++) for (let k = 0; k < 4 + (i === way.length - 2); k++) {
    const [a, b] = [0, 1].map((q) => ((way[i][q] + ((way[i + 1][q] - way[i][q]) * k) / 4) * Math.PI) / 180);
    const d = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
    const long = (Math.abs(d[0] / rx) ** n + Math.abs(d[1] / ry) ** n + Math.abs(d[2] / rz) ** n) ** (-1 / n);
    pts.push(d.map((v, q) => +(v * (long - t * 0.72) + at[q]).toFixed(4)));
  }
  return tube(pts, [t, t], c, { f: 'satin', ...o });
};
export const FACE = [90, 0, 0];
/** Moves (and turns about y, then scales) a list of parts as one. Rotated parts keep their own turn: only for whole-number scales and moves. */
export const place = (parts, [x, y, z], k = 1) =>
  parts.map((q) => {
    const v = (n) => +(n * k).toFixed(4);
    const o = { ...q, at: [v(q.at?.[0] ?? 0) + x, v(q.at?.[1] ?? 0) + y, v(q.at?.[2] ?? 0) + z] };
    if (q.s === 'tube') return { ...o, at: [x, y, z], p: q.p.map((a) => a.map(v)), t: q.t.map(v) };
    if (q.s === 'cut') return { ...o, p: q.p.map((a) => a.map(v)), d: v(q.d), ...(q.e ? { e: v(q.e) } : {}), ...(q.h ? { h: q.h.map((l) => l.map((a) => a.map(v))) } : {}) };
    if (q.s === 'hull') return { ...o, p: q.p.map(([z, a, f, t, n, m = 0]) => [v(z), v(a), v(f), v(t), n, v(m)]) };
    if (q.s === 'turn') return { ...o, p: q.p.map((a) => a.map(v)) };
    if (q.s === 'blob') return { ...o, p: [...q.p.slice(0, 3).map(v), ...q.p.slice(3)] };
    if (q.s === 'ring') return { ...o, p: [v(q.p[0]), v(q.p[1]), ...q.p.slice(2)] };
    return { ...o, p: q.p.map(v) };
  });
export const star = (R, r = R * 0.5, n = 5) => Array.from({ length: n * 2 }, (_, i) => {
  const a = Math.PI / 2 + (i * Math.PI) / n, q = i % 2 ? r : R;
  return [+(q * Math.cos(a)).toFixed(4), +(q * Math.sin(a)).toFixed(4)];
});

/** A vinyl figure: a big soft-square head on a small body, black bead eyes. The caller dresses it. */
export function vinyl({ skin, top = skin, legs = '222222', shoes = legs, hand = skin, eyes = '0b0b0d', head = [0.5, 0.43, 0.42] }) {
  return [
    blob([...head, 2.9], skin, [0, 1.05, 0], { f: 'satin' }),
    ...(eyes ? [blob([0.085, 0.085, 0.035], eyes, [0.235, 1.0, 0.405], { m: 1, f: 'gloss', r: [0, 12, 0] })] : []),
    blob([0.05, 0.034, 0.035], skin, [0, 0.93, 0.425]),
    blob([0.2, 0.235, 0.15, 2.6, 0.86, 0.9], top, [0, 0.47, 0]),
    tube([[0.17, 0.6, 0], [0.265, 0.5, 0.02], [0.28, 0.37, 0.05]], [0.068, 0.058], top, { m: 1 }),
    blob([0.066, 0.07, 0.066], hand, [0.282, 0.315, 0.06], { m: 1 }),
    cyl([0.085, 0.09, 0.24, 0.02], legs, [0.1, 0.18, 0], { m: 1 }),
    blob([0.1, 0.06, 0.145, 2.6], shoes, [0.105, 0.06, 0.035], { m: 1 }),
  ];
}

/** A game's case for its platform, standing open a little behind, with a sculpture of our own in front. */
export function game({ shell, disc, card, scene }) {
  const w = 1.02, h = 1.62;
  return {
    parts: [
      box([w, h, 0.05, 0.03], shell, [0, h / 2, -0.32], { f: 'gloss' }),
      box([w - 0.08, h - 0.08, 0.02, 0.02], '15161a', [0, h / 2, -0.29], { f: 'matte' }),
      box([0.05, h, 0.1, 0.024], shell, [-w / 2, h / 2, -0.29], { f: 'gloss' }),
      ...(disc ? [
        cyl([0.43, 0.43, 0.012, 0.004], 'c9ced8', [0.02, h / 2, -0.272], { r: FACE, f: 'metal' }),
        ring([0.3, 0.004], 'a5acb9', [0.02, h / 2, -0.265], { f: 'metal' }),
        cyl([0.11, 0.11, 0.016, 0.004], 'eceef2', [0.02, h / 2, -0.268], { r: FACE, f: 'gloss' }),
        cyl([0.045, 0.045, 0.03, 0.006], '15161a', [0.02, h / 2, -0.262], { r: FACE }),
      ] : []),
      ...(card ? [box([0.2, 0.29, 0.03, 0.02], card, [0.28, 1.36, -0.27], { f: 'satin' }), box([0.13, 0.05, 0.034, 0.01], '15161a', [0.28, 1.45, -0.269])] : []),
      // The lid, on its spine, a little open.
      box([w, h, 0.03, 0.02], shell, [0, h / 2, -0.235], { f: 'clear', j: 0 }),
      ...scene.map((q) => ({ ...q, at: [q.at?.[0] ?? 0, q.at?.[1] ?? 0, (q.at?.[2] ?? 0) + 0.24] })),
    ],
    joints: [{ label: 'Open the case', at: [-w / 2, 0, -0.25], axis: [0, 1, 0], by: -118 }],
  };
}
