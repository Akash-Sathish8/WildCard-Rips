/** Official merch, first half: tumblers, bags, blankets, towels, ornaments, plush. By eye from each product's page. Prints are thin raised shapes; lettering and logos are left out. */
import { blob, box, cut, cyl, FACE, hull, place, ring, star, tube, turn } from '../kit.mjs';

const M = {};
const D = Math.PI / 180;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// Turning whole groups: the turns are multiplied, then read back as degrees about x, y, z.
const turnOf = ([a, b, c]) => {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a * D), Math.sin(a * D), Math.cos(b * D), Math.sin(b * D), Math.cos(c * D), Math.sin(c * D)];
  return [[cb * cc, -cb * sc, sb], [ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb], [sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb]];
};
const times = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
const degrees = (m) => (Math.abs(m[0][2]) > 0.99999
  ? [Math.atan2(m[2][1], m[1][1]) / D, Math.sign(m[0][2]) * 90, 0]
  : [Math.atan2(-m[1][2], m[2][2]) / D, Math.asin(m[0][2]) / D, Math.atan2(-m[0][1], m[0][0]) / D]);
/** Moves, turns (and first scales) parts as one. Parts with `m` must be symmetric about the group's own middle. */
const move = (parts, at = [0, 0, 0], r = [0, 0, 0], k = 1) => {
  const R = turnOf(r);
  return (k === 1 ? parts : place(parts, [0, 0, 0], k)).map((q) => {
    const p = q.at ?? [0, 0, 0];
    return { ...q, at: R.map((row, i) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2] + at[i]), r: degrees(times(R, turnOf(q.r ?? [0, 0, 0]))) };
  });
};
const behind = (parts) => move(parts, [0, 0, 0], [0, 180, 0]);

// Outlines: an ellipse, a smooth line through points, a stroke, a fatter copy, a cloud, a splash of ink.
const el = (x, y, a, b = a, turned = 0, n = 16) => range(n, (i) => {
  const t = (i / n) * 2 * Math.PI, [u, v] = [a * Math.cos(t), b * Math.sin(t)];
  return [x + u * Math.cos(turned * D) - v * Math.sin(turned * D), y + u * Math.sin(turned * D) + v * Math.cos(turned * D)];
});
const sm = (p, n = 4) => p.flatMap((_, i) => {
  const [a, b, c, d] = [-1, 0, 1, 2].map((k) => p.at((i + k) % p.length));
  return range(n, (j) => { const t = j / n; return [0, 1].map((q) => b[q] + 0.5 * t * (c[q] - a[q] + t * (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q] + t * (3 * (b[q] - c[q]) + d[q] - a[q])))); });
});
const area = (p) => p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0) / 2;
const fat = (p, d) => {
  const s = Math.sign(area(p));
  return p.map(([x, y], i) => {
    const [a, b] = [p.at(i - 1), p[(i + 1) % p.length]];
    const n = [[x - a[0], y - a[1]], [b[0] - x, b[1] - y]].map(([u, v]) => { const l = Math.hypot(u, v) || 1; return [(v / l) * s, (-u / l) * s]; });
    const m = [n[0][0] + n[1][0], n[0][1] + n[1][1]], l = Math.hypot(...m) || 1;
    const k = d / Math.max(0.55, l / 2) / l;
    return [x + m[0] * k, y + m[1] * k];
  });
};
/** A stroke `w` wide along an open line; `soft` bends smoothly through its points; `w2`: its width at the end. */
const band = (line, w, soft, w2 = w) => {
  const p = soft && line.length > 2 ? line.slice(0, -1).flatMap((_, i) => {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => line[Math.min(line.length - 1, Math.max(0, i + k))]);
    return range(5, (j) => { const t = j / 5; return [0, 1].map((q) => b[q] + 0.5 * t * (c[q] - a[q] + t * (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q] + t * (3 * (b[q] - c[q]) + d[q] - a[q])))); });
  }).concat([line.at(-1)]) : line;
  const side = p.map(([x, y], i) => {
    const [a, b] = [p[Math.max(0, i - 1)], p[Math.min(p.length - 1, i + 1)]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const h = (w + ((w2 - w) * i) / (p.length - 1)) / 2;
    return [[x - ((b[1] - a[1]) / l) * h, y + ((b[0] - a[0]) / l) * h], [x + ((b[1] - a[1]) / l) * h, y - ((b[0] - a[0]) / l) * h]];
  });
  return [...side.map((s) => s[1]), ...side.map((s) => s[0]).reverse()];
};
const cloud = (x, y, a, b, n = 7, deep = 0.13) => range(n * 5, (i) => { const t = (i / (n * 5)) * 2 * Math.PI + 0.3, q = 1 - deep + deep * 1.3 * Math.abs(Math.sin((t * n) / 2)); return [x + a * q * Math.cos(t), y + b * q * Math.sin(t)]; });
const splat = (x, y, R, n = 9, seed = 1) => sm(range(n, (i) => {
  const step = 360 / n, a = i * step + seed * 23, far = 0.84 + (((i * 7 + seed * 5) % 5) / 4) * 0.26;
  return [[-0.5, 0.54], [-0.16, 0.62], [-0.1, far * 0.8], [-0.17, far * 0.93], [0, far * 1.05], [0.17, far * 0.93], [0.1, far * 0.8], [0.16, 0.62]].map(([u, q]) => [x + R * q * Math.cos((a + u * step) * D), y + R * q * Math.sin((a + u * step) * D)]);
}).flat(), 2);

// A print: levels of flat shapes, [outline, colour, finish?] each, every level a little further out. Solid down into the cloth.
const shift = (levels, x, y, k = 1, flip = 1) => levels.map((l) => l.map(([p, ...rest]) => [p.map(([u, v]) => [x + u * k * flip, y + v * k]), ...rest]));
const mix = (...all) => range(Math.max(...all.map((a) => a.length)), (i) => all.flatMap((a) => a[i] ?? []));
const art = (levels, { k = 1, at, r, z = 0, back = 0.014, lift = 0.006, f = 'matte' } = {}) => {
  let n = 0;
  return move(levels.flatMap((l, i) => l.map(([p, c, finish]) => {
    // Neighbours on one level are a hair apart, so that where they overlap they do not flicker.
    const top = z + lift * (i + 1) + (n++ % 5) * 0.0006;
    return cut(p.map(([x, y]) => [+(x * k).toFixed(4), +(y * k).toFixed(4)]), top + back, c, [0, 0, (top - back) / 2], { e: 0.0016, f: finish ?? f });
  })), at, r);
};
/** Shapes with a dark line round them. */
const inked = (shapes, c, d = 0.02) => [shapes.map(([p]) => [fat(p, d), c]), shapes];

// Skins to print on: where a point (x, y) of the front lies, and which way the cloth faces there.
const on = (f, x, y, spin = 0) => {
  const h = 0.01, u = (f(x + h, y) - f(x - h, y)) / (2 * h), v = (f(x, y + h) - f(x, y - h)) / (2 * h), l = Math.hypot(u, v, 1);
  return { at: [x, y, f(x, y)], r: [Math.atan2(v / l, 1 / l) / D, Math.asin(-u / l) / D, spin] };
};
const over = (f, line, t, c, o, out = 0.3) => {
  const p = line.slice(0, -1).flatMap((a, i) => range(4, (j) => [0, 1].map((q) => a[q] + ((line[i + 1][q] - a[q]) * j) / 4))).concat([line.at(-1)]);
  return tube(p.map(([x, y]) => [x, y, f(x, y) + t * out]), [t, t], c, { f: 'matte', ...o });
};
/** Something round, printed at `a` degrees from the front, `y` up. */
const about = (R, a, y, spin = 0) => ({ at: [R * Math.sin(a * D), y, R * Math.cos(a * D)], r: [0, a, spin] });
const wire = (R, line, t, c, o) => tube(line.slice(0, -1).flatMap((a, i) => {
  const b = line[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.ceil(l / 0.05));
  return [...range(n, (j) => (j ? j / n : i ? 0.02 : 0)), 0.98].map((q) => [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q]);
}).concat([line.at(-1)]).map(([x, y]) => [R * Math.sin(x / R), y, R * Math.cos(x / R)]), [t, t], c, { f: 'matte', ...o });

/** A soft bag, open at the top: rows of [height, half width, half depth, how square]. */
const bag = (rows, c, o = {}) => {
  const [y, a, d, n] = rows.at(-1), deep = o.deep ?? 0.3, w = o.wall ?? 0.022;
  const spline = (all) => (k, t) => {
    const i = Math.min(all.length - 2, Math.floor(t)), g = t - i, v = (m) => all[Math.min(all.length - 1, Math.max(0, m))][k];
    const [p, q, s, u] = [v(i - 1), v(i), v(i + 1), v(i + 2)];
    return q + 0.5 * g * (s - p + g * (2 * p - 5 * q + 4 * s - u + g * (3 * (q - s) + u - p)));
  };
  const outside = spline(rows), when = (h) => range(400, (i) => ((rows.length - 1) * i) / 399).find((s) => outside(0, s) >= h);
  // The lining keeps inside the cloth all the way down.
  const dims = (h) => { const t = when(h) ?? rows.length - 1; return [1, 2, 3].map((k) => outside(k, t)); };
  const inner = (h) => { const t = when(h); return [h, outside(1, t) - w * 1.5, Math.max(0.01, outside(2, t) - w * 1.5), n]; };
  const full = [...rows, [y + 0.006, a - w / 2, d - w / 2, n], [y - 0.004, a - w, Math.max(0.01, d - w), n], inner(y - deep * 0.4), inner(y - deep * 0.75), inner(y - deep)];
  const at = spline(full);
  const steps = range((rows.length - 1) * 40 + 1, (i) => i / 40);
  const f = (x, h) => {
    const t = steps.find((s) => at(0, s) >= h) ?? rows.length - 1;
    const [A, B, N] = [at(1, t), at(2, t), at(3, t)];
    return B * (1 - Math.min(0.98, Math.abs(x) / A) ** N) ** (1 / N);
  };
  return { body: hull(full.map(([h, u, v, m]) => [h, u, -v, v, m]), c, { r: [-90, 0, 0], f: o.f ?? 'soft' }), f, dims };
};
/** Cloth folded or rolled: two plies along a line seen from the side (z, y), `wide` across. The line turns with the front's face outside. */
const cloth = (line, wide, [front, back], t, o = {}) => {
  const p = line.flatMap((_, i) => (i === line.length - 1 ? [line[i]] : range(5, (j) => {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => line[Math.min(line.length - 1, Math.max(0, i + k))]), g = j / 5;
    return [0, 1].map((q) => b[q] + 0.5 * g * (c[q] - a[q] + g * (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q] + g * (3 * (b[q] - c[q]) + d[q] - a[q]))));
  })));
  const edge = (h) => p.map(([x, y], i) => { const [a, b] = [p[Math.max(0, i - 1)], p[Math.min(p.length - 1, i + 1)]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [x + ((b[1] - a[1]) / l) * h, y - ((b[0] - a[0]) / l) * h]; });
  const ply = (h0, h1, c, w) => cut([...edge(h0), ...edge(h1).reverse()], w, c, [0, 0, 0], { e: t * 0.46, r: [0, -90, 0], f: 'plush', ...o });
  return [ply(-t, 0.002, front, wide), ply(-0.002, t, back, wide + (o.more ?? 0.012))];
};
/** The top of folded cloth `t` thick a ply: its height over z, for the first run of the line. */
const lay = (line, t) => (what, x, z, k, spin = 0, z0 = 0) => {
  const run = line.slice(0, line.findIndex(([u], i) => i && u < line[i - 1][0]) >>> 0).flatMap(([u, v], i, l) => (i === l.length - 1 ? [[u, v]] : range(6, (j) => [0, 1].map((q) => { const [a, b, c, d] = [-1, 0, 1, 2].map((m) => l[Math.min(l.length - 1, Math.max(0, i + m))][q]), g = j / 6; return b + 0.5 * g * (c - a + g * (2 * a - 5 * b + 4 * c - d + g * (3 * (b - c) + d - a))); }))));
  const outer = run.map(([u, v], i) => { const [a, b] = [run[Math.max(0, i - 1)], run[Math.min(run.length - 1, i + 1)]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [u - ((b[1] - a[1]) / l) * t, v + ((b[0] - a[0]) / l) * t, Math.atan2(b[1] - a[1], b[0] - a[0]) / D]; });
  const i = Math.max(1, outer.findIndex(([u]) => u >= z)), [a, b] = [outer[i - 1], outer[i]], g = (z - a[0]) / (b[0] - a[0] || 1);
  return art(what, { k, at: [x, a[1] + (b[1] - a[1]) * g, z], r: [-90 - (a[2] + (b[2] - a[2]) * g), 0, spin], z: z0, back: 0.03, lift: 0.0045 });
};
/** The ornament's eye and its loop: a white ribbon, or only steel. */
const hanger = (x, y, z, ribbon = true) => [
  cyl([0.022, 0.026, 0.03, 0.006], 'c9ced6', [x, y, z], { f: 'metal' }),
  ring([0.034, 0.009], 'c9ced6', [x, y + 0.042, z], { f: 'metal' }),
  ...(ribbon ? [tube([[x, y + 0.055, z], [x - 0.035, y + 0.15, z], [x - 0.03, y + 0.26, z], [x, y + 0.3, z], [x + 0.03, y + 0.26, z], [x + 0.035, y + 0.15, z], [x, y + 0.055, z]], [0.02, 0.02], 'f6f6f4', { w: 0.35, open: 1, f: 'satin' })] : []),
];

// Little pictures, about one high each, their middle at 0, 0.
const INK = '4c5157';
const tree = (crown = '9fd9d2', fruit = 'ef8f8f', ink = INK) => [[[band([[0, -0.5], [0, -0.05]], 0.13), 'e8d9c0'], [fat(cloud(0, 0.14, 0.4, 0.36), 0.025), ink]], [[cloud(0, 0.14, 0.4, 0.36), crown]], fruit ? [[el(-0.17, 0.12, 0.07, 0.07, 0, 10), fruit], [el(0.16, 0.2, 0.07, 0.07, 0, 10), fruit], [el(0.03, -0.02, 0.07, 0.07, 0, 10), fruit]] : []];
const pine = (c = '9fd9d2', ink = INK) => { const p = [[0, 0.5], [0.17, 0.2], [0.1, 0.2], [0.26, -0.08], [0.17, -0.08], [0.34, -0.38], [-0.34, -0.38], [-0.17, -0.08], [-0.26, -0.08], [-0.1, 0.2], [-0.17, 0.2]]; return [[[fat(p, 0.025), ink], [band([[0, -0.5], [0, -0.3]], 0.1), 'e8d9c0']], [[p, c]]]; };
const house = (roof = 'ee8d92', wall = 'fbf6ee', ink = INK) => {
  const r = [[-0.62, 0.02], [-0.4, 0.42], [0.4, 0.42], [0.62, 0.02]], w = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.04], [-0.5, 0.04]];
  return [[[fat(w, 0.022), ink], [fat(r, 0.022), ink]], [[w, wall]], [[r, roof], [[[-0.09, -0.5], [0.13, -0.5], [0.13, -0.12], [0.02, -0.06], [-0.09, -0.12]], 'c98a63'], [el(-0.3, -0.2, 0.1, 0.1, 0, 10), 'f7d777'], [el(0.32, -0.2, 0.1, 0.1, 0, 10), 'f7d777']], [[band([[-0.52, 0.2], [0.52, 0.2]], 0.02), ink]]];
};
const hall = (roof = 'ee8d92', wall = 'f3c868', ink = INK) => {
  const w = [[-0.7, -0.5], [0.7, -0.5], [0.7, 0.05], [-0.7, 0.05]], t = [[-0.2, -0.5], [0.2, -0.5], [0.2, 0.34], [-0.2, 0.34]];
  return [[[fat(w, 0.022), ink], [fat(t, 0.022), ink]], [[w, wall]], [[t, 'fbf3e2'], [[[-0.8, 0.02], [-0.66, 0.26], [-0.2, 0.26], [-0.2, 0.02]], roof], [[[0.8, 0.02], [0.66, 0.26], [0.2, 0.26], [0.2, 0.02]], roof], [[[-0.27, 0.32], [0, 0.52], [0.27, 0.32]], roof]], [[el(0, 0.17, 0.11, 0.11, 0, 12), ink], [[[-0.1, -0.5], [0.1, -0.5], [0.1, -0.12], [-0.1, -0.12]], 'c98a63'], ...[-0.55, -0.36, 0.36, 0.55].map((x) => [[[x - 0.06, -0.3], [x + 0.06, -0.3], [x + 0.06, -0.1], [x - 0.06, -0.1]], 'fff8e4'])], [[el(0, 0.17, 0.08, 0.08, 0, 12), 'ffffff']]];
};
/** A villager: [ears: 'round' | 'cat' | 'long' | 'droop', fur, clothes, marking]. */
const friend = (ears, fur, dress, face = 'fff6e6', ink = INK) => {
  const e = { round: (s) => el(s * 0.22, 0.44, 0.1, 0.1, 0, 12), cat: (s) => [[s * 0.06, 0.4], [s * 0.3, 0.32], [s * 0.27, 0.6]], long: (s) => el(s * 0.1, 0.56, 0.075, 0.2, -s * 9, 12), droop: (s) => el(s * 0.31, 0.12, 0.1, 0.21, s * 14, 12) }[ears];
  const head = el(0, 0.2, 0.32, 0.27), body = [[-0.14, 0], [0.14, 0], [0.22, -0.36], [-0.22, -0.36]];
  return [[[fat(head, 0.03), ink], [fat(e(1), 0.03), ink], [fat(e(-1), 0.03), ink], [fat(body, 0.03), ink], [band([[-0.1, -0.5], [-0.09, -0.28], [0.09, -0.28], [0.1, -0.5]], 0.1), ink]], [[e(1), fur], [e(-1), fur], [body, dress]], [[head, fur]], [[el(0, 0.11, 0.19, 0.13), face], [el(-0.13, 0.23, 0.045, 0.065, 0, 10), '24262b'], [el(0.13, 0.23, 0.045, 0.065, 0, 10), '24262b']], [[el(0, 0.14, 0.05, 0.035, 0, 8), '24262b']]];
};
/** One of the shop's twins: ears, a dark mask, an apron. */
const nookling = (fur, dark, light = 'fbf6ee', apron = light) => {
  const head = el(0, 0.2, 0.33, 0.27);
  return [[[fat(head, 0.03), dark], [el(0.23, 0.45, 0.12, 0.12, 0, 12), dark], [el(-0.23, 0.45, 0.12, 0.12, 0, 12), dark], [[[-0.17, 0], [0.17, 0], [0.24, -0.38], [-0.24, -0.38]], dark], [el(0.33, -0.25, 0.17, 0.09, 38), dark], [band([[-0.09, -0.3], [-0.1, -0.5]], 0.12), dark], [band([[0.09, -0.3], [0.1, -0.5]], 0.12), dark]], [[head, fur], [el(0.23, 0.45, 0.06, 0.06, 0, 10), light], [el(-0.23, 0.45, 0.06, 0.06, 0, 10), light], [[[-0.11, -0.03], [0.11, -0.03], [0.18, -0.34], [-0.18, -0.34]], apron]], [[sm([[0, 0.22], [0.14, 0.32], [0.28, 0.25], [0.27, 0.1], [0.12, 0.06], [0, 0.12], [-0.12, 0.06], [-0.27, 0.1], [-0.28, 0.25], [-0.14, 0.32]], 2), dark]], [[el(-0.15, 0.2, 0.07, 0.08, 0, 12), light], [el(0.15, 0.2, 0.07, 0.08, 0, 12), light], [el(0, 0.06, 0.07, 0.045, 0, 10), dark]], [[el(-0.14, 0.19, 0.03, 0.045, 0, 8), dark], [el(0.14, 0.19, 0.03, 0.045, 0, 8), dark]]];
};
const petals = (x, y, R, c, mid, n = 5) => [range(n, (i) => { const a = 90 + (i * 360) / n; return [el(x + R * 0.58 * Math.cos(a * D), y + R * 0.58 * Math.sin(a * D), R * 0.42, R * 0.34, a, 10), c]; }), [[el(x, y, R * 0.32, R * 0.32, 0, 10), mid]]];
/** A Pikmin: its colour, and what grows on its head. */
const pikmin = (c, top = 'leaf') => {
  const g = top === 'flower' ? petals(0.3, 0.66, 0.24, 'ffffff', 'f3b93c') : [[[sm([[0.12, 0.52], [0.28, 0.5], [0.5, 0.74], [0.26, 0.7]], 3), '6fb53a']], []];
  return mix([[[band([[0.02, 0.2], [0.06, 0.42], [0.2, 0.58]], 0.11, 1, 0.05), c], [el(0, 0.12, 0.2, 0.18), c], [sm([[-0.09, 0], [0.09, 0], [0.13, -0.24], [0, -0.3], [-0.13, -0.24]], 3), c], [band([[-0.24, -0.14], [-0.07, -0.05], [0.07, -0.05], [0.24, -0.14]], 0.05), c], [band([[-0.12, -0.46], [-0.05, -0.2], [0.05, -0.2], [0.12, -0.46]], 0.06), c]], [[el(-0.1, 0.15, 0.06, 0.06, 0, 10), 'ffffff'], [el(0.1, 0.15, 0.06, 0.06, 0, 10), 'ffffff']], [[el(-0.09, 0.15, 0.03, 0.03, 0, 8), '15161a'], [el(0.11, 0.15, 0.03, 0.03, 0, 8), '15161a']]], g);
};
const squid = (c, eye) => [[[sm([[0, 0.5], [0.16, 0.34], [0.36, 0.12], [0.33, 0.03], [0.2, 0.02], [0.21, -0.18], [0.28, -0.36], [0.2, -0.45], [0.12, -0.34], [0.05, -0.47], [-0.05, -0.47], [-0.12, -0.34], [-0.2, -0.45], [-0.28, -0.36], [-0.21, -0.18], [-0.2, 0.02], [-0.33, 0.03], [-0.36, 0.12], [-0.16, 0.34]], 3), c]], [[el(-0.09, -0.08, 0.1, 0.09, 0, 12), eye], [el(0.09, -0.08, 0.1, 0.09, 0, 12), eye]], [[el(-0.08, -0.08, 0.055, 0.05, 0, 10), c], [el(0.08, -0.08, 0.055, 0.05, 0, 10), c]], [[el(-0.07, -0.08, 0.025, 0.028, 0, 8), eye], [el(0.07, -0.08, 0.025, 0.028, 0, 8), eye]]];
/** The question block's mark, one high: its hook and its dot. */
const QUESTION = [
  [[-0.31, 0.12], [-0.31, 0.38], [-0.2, 0.5], [0.22, 0.5], [0.33, 0.38], [0.33, 0.1], [0.22, -0.01], [0.11, -0.05], [0.11, -0.19], [-0.09, -0.19], [-0.09, 0.02], [0.0, 0.11], [0.12, 0.15], [0.12, 0.31], [-0.1, 0.31], [-0.1, 0.12]],
  [[-0.09, -0.29], [0.11, -0.29], [0.11, -0.47], [-0.09, -0.47]],
];
const rounded4 = (h, r = h * 0.25) => [[-h + r, -h], [h - r, -h], [h - r * 0.3, -h + r * 0.3], [h, -h + r], [h, h - r], [h - r * 0.3, h - r * 0.3], [h - r, h], [-h + r, h], [-h + r * 0.3, h - r * 0.3], [-h, h - r], [-h, -h + r], [-h + r * 0.3, -h + r * 0.3]];
/** A seam round a bag at height `y`, from `a0` to `a1` degrees (90 is the front's middle). */
const seam = (dims, y, t, c, a0 = 0, a1 = 360, o = {}) => {
  const [a, d, n] = dims(y), sg = (v) => Math.sign(v) * Math.abs(v) ** (2 / n), k = a1 - a0 > 200 ? 56 : 28;
  return tube(range(k + 1, (i) => { const q = (a0 + ((a1 - a0) * i) / k) * D; return [(a + t * 0.5) * sg(Math.cos(q)), y, (d + t * 0.5) * sg(Math.sin(q))]; }), [t, t], c, { f: 'matte', ...o });
};
/** Webbing: flat, `w` wide, along a line in the plane of the front. */
const web = (line, w, c, at, r, thick = 0.018, f = 'soft') => cut(band(line, w, 1), thick, c, at, { r, e: 0.005, f });

// ---- Two tumblers of one make, each with its own print ----
function tumbler(c, lid, print) {
  const R = 0.235;
  return {
    parts: [
      turn([[0, 0], [0.2, 0, 0.03], [0.206, 0.46], [0.212, 0.475], [R, 0.5, 0.012], [R, 1.32], [0, 1.32]], c, [0, 0, 0], { f: 'satin' }),
      // The lid: its rim, a sunk middle, the lip to drink from.
      turn([[R - 0.004, 1.3], [R + 0.006, 1.32, 0.006], [R + 0.01, 1.375, 0.012], [R - 0.03, 1.375, 0.008], [R - 0.045, 1.35], [0, 1.35]], lid, [0, 0, 0], { f: 'satin' }),
      cut([[0, -0.13], [0.09, -0.09], [0.135, 0], [0.09, 0.09], [0, 0.13]], 0.024, lid, [0.17, 1.36, 0], { r: [-90, 0, 0], e: 0.009 }),
      cyl([0.052, 0.058, 0.02, 0.008], lid, [0, 1.36, 0], { f: 'satin' }),
      { ...turn([[0, 0.9], [0.032, 0.9], [0.032, 1.76, 0.006], [0.022, 1.76, 0.004], [0.022, 1.6], [0, 1.6]], lid, [0, 0, 0], { f: 'satin' }), j: 0 },
      tube([[-0.2, 1.24, 0], [-0.3, 1.245, 0], [-0.375, 1.235, 0], [-0.392, 1.17, 0], [-0.385, 1.0, 0], [-0.372, 0.8, 0], [-0.36, 0.735, 0], [-0.3, 0.72, 0], [-0.2, 0.72, 0]], [0.021, 0.021], c, { w: 2.1, open: 1, f: 'satin' }),
      ...print(R),
    ],
    joints: [{ label: 'Pull out the straw', to: [0, 0.32, 0] }],
    view: [0.12, 0.16],
  };
}
M['g-nintendo-00840150807759'] = tumbler('efe3c8', 'ece0c2', (R) => {
  const red = '96382f', cream = 'f7eed8', t = 0.0045, x0 = -0.05;
  const L = (p) => wire(R, p.map(([x, y]) => [x + x0, y + 0.86]), t, red);
  // The town hall in thin lines, Isabelle in front of it on the right.
  return [
    L([[-0.17, 0], [-0.17, 0.15], [-0.05, 0.15]]), L([[-0.17, 0], [0.12, 0]]), L([[-0.05, 0], [-0.05, 0.22], [0.05, 0.22], [0.05, 0]]), L([[-0.075, 0.22], [0, 0.265], [0.075, 0.22], [-0.075, 0.22]]),
    L([[-0.19, 0.15], [-0.15, 0.2], [-0.05, 0.2]]), L([[0.05, 0.2], [0.13, 0.2]]), L([[0.05, 0.15], [0.12, 0.15]]), L([[-0.028, 0], [-0.028, 0.1], [0.028, 0.1], [0.028, 0]]), L([[0, 0], [0, 0.1]]),
    ...[-0.14, -0.09].flatMap((x) => [L([[x - 0.017, 0.04], [x + 0.017, 0.04], [x + 0.017, 0.115], [x - 0.017, 0.115], [x - 0.017, 0.04]]), L([[x, 0.04], [x, 0.115]])]),
    ...art([[[el(0, 0, 0.034, 0.034), red]], [[el(0, 0, 0.026, 0.026), cream]], [[band([[0, 0.018], [0, 0], [0.012, -0.006]], 0.005), red]]], { ...about(R, (x0 / R) / D, 1.025), lift: 0.004 }),
    ...art([
      [[el(0, 0.17, 0.29, 0.25), red], [el(0, 0.47, 0.16, 0.13), red], [el(-0.33, 0.05, 0.11, 0.25, -10), red], [el(0.33, 0.05, 0.11, 0.25, 10), red], [[[-0.15, -0.05], [0.15, -0.05], [0.24, -0.46], [-0.24, -0.46]], red], [band([[-0.09, -0.4], [-0.09, -0.62]], 0.12), red], [band([[0.09, -0.4], [0.09, -0.62]], 0.12), red], [band([[0.12, -0.12], [0.32, -0.3]], 0.1), red], [band([[-0.12, -0.12], [-0.2, 0.02]], 0.1), red]],
      [[el(0, 0.1, 0.245, 0.19), cream], [sm([[-0.25, 0.13], [-0.2, 0.33], [0, 0.4], [0.2, 0.33], [0.25, 0.13], [0.1, 0.2], [0.02, 0.27], [-0.12, 0.17]], 3), cream], [[[-0.1, -0.1], [0.1, -0.1], [0.18, -0.41], [-0.18, -0.41]], cream], [el(0, 0.47, 0.07, 0.035, 20, 10), cream]],
      [[el(-0.1, 0.11, 0.032, 0.05, 0, 10), red], [el(0.1, 0.11, 0.032, 0.05, 0, 10), red], [el(0, 0.05, 0.04, 0.026, 0, 8), red], [band([[-0.07, -0.01], [0, -0.03], [0.07, -0.01]], 0.02, 1), red], [band([[-0.13, -0.3], [0.13, -0.3]], 0.025), red], [band([[0, -0.1], [0, -0.3]], 0.025), red], [band([[-0.25, 0.13], [-0.12, 0.19], [0.02, 0.28], [0.12, 0.2], [0.25, 0.13]], 0.022, 1), red]],
    ], { k: 0.2, ...about(R, 26, 0.93), z: 0.012, back: 0.03, lift: 0.004 }),
  ];
});
M['g-nintendo-00840150807742'] = tumbler('9dc3d1', '7fb0c0', (R) => {
  const dark = '3f5058', light = 'b9d9e3';
  return [
    ...art(nookling(light, dark, light), { k: 0.24, ...about(R, -26, 0.99), back: 0.03, lift: 0.004 }),
    ...art(shift(nookling(light, dark, light), 0, 0, 1, -1), { k: 0.24, ...about(R, 26, 0.99), back: 0.03, lift: 0.004 }),
    // The ribbon under their feet, its tails folded back.
    tube(range(9, (i) => { const a = -50 + i * 12.5; return [R * Math.sin(a * D), 0.815 + 0.045 * (a / 50) ** 2, R * Math.cos(a * D)]; }), [0.032, 0.032], dark, { open: 1, w: 0.4, f: 'matte' }),
    tube(range(7, (i) => { const a = -42 + i * 14; return [(R + 0.011) * Math.sin(a * D), 0.835 + 0.045 * (a / 50) ** 2, (R + 0.011) * Math.cos(a * D)]; }), [0.004, 0.004], light, { f: 'matte' }),
    tube(range(7, (i) => { const a = -42 + i * 14; return [(R + 0.011) * Math.sin(a * D), 0.797 + 0.045 * (a / 50) ** 2, (R + 0.011) * Math.cos(a * D)]; }), [0.004, 0.004], light, { f: 'matte' }),
    ...[-1, 1].flatMap((s) => art([[[[[-0.05 * s, 0.03], [0.05 * s, 0.03], [0.025 * s, 0], [0.05 * s, -0.03], [-0.05 * s, -0.03]], dark]]], { ...about(R, s * 57, 0.89), lift: 0.005, back: 0.02 })),
    // Four small sprouts above, in an arc.
    ...[-42, -14, 14, 42].flatMap((a) => art([[[sm([[0, -0.03], [0.025, 0], [0, 0.035], [-0.025, 0]], 3), dark]]], { ...about(R, a, 1.2 - 0.03 * (a / 42) ** 2, -a * 0.5), lift: 0.005 })),
  ];
});

// ---- Recipe box ----
M['g-nintendo-00810166780063'] = (() => {
  const [w, h, d] = [1.34, 0.7, 0.94], white = 'fbf8f2', mint = '9adcd0', gold = 'f0cd84';
  const lid = [
    box([w + 0.05, 0.03, d + 0.05, 0.012], mint, [0, 0.875, 0]), box([w + 0.02, 0.012, d + 0.02, 0.004], gold, [0, 0.858, 0]),
    box([w + 0.05, 0.2, 0.022, 0.008], mint, [0, 0.785, d / 2 + 0.014]), box([w + 0.05, 0.2, 0.022, 0.008], mint, [0, 0.785, -d / 2 - 0.014]),
    box([0.022, 0.2, d + 0.05, 0.008], mint, [w / 2 + 0.014, 0.785, 0]), box([0.022, 0.2, d + 0.05, 0.008], mint, [-w / 2 - 0.014, 0.785, 0]),
  ].map((q) => ({ ...q, j: 0 }));
  const put = (what, x, y, k, z = 0) => art(what, { k, at: [x, y, d / 2], z, lift: 0.005 });
  const side = (what, x, y, k, z = 0) => art(what, { k, at: [x, y, w / 2], z, lift: 0.005 });
  return {
    parts: [
      box([w, h, 0.03, 0.008], white, [0, h / 2, d / 2 - 0.015]), box([w, h, 0.03, 0.008], white, [0, h / 2, -d / 2 + 0.015]), box([0.03, h, d, 0.008], white, [w / 2 - 0.015, h / 2, 0]), box([0.03, h, d, 0.008], white, [-w / 2 + 0.015, h / 2, 0]), box([w, 0.03, d, 0.008], white, [0, 0.015, 0]),
      box([w - 0.06, 0.82, 0.02, 0.006], gold, [0, 0.42, d / 2 - 0.04]), box([w - 0.06, 0.82, 0.02, 0.006], gold, [0, 0.42, -d / 2 + 0.04]), box([0.02, 0.82, d - 0.07, 0.006], gold, [w / 2 - 0.04, 0.42, 0]), box([0.02, 0.82, d - 0.07, 0.006], gold, [-w / 2 + 0.04, 0.42, 0]),
      // Cards and their dividers.
      ...range(5, (i) => cut([[-0.6, 0], [0.6, 0], [0.6, 0.72], [-0.36 + i * 0.24, 0.72], [-0.37 + i * 0.24, 0.79], [-0.59 + i * 0.24, 0.79], [-0.6 + i * 0.24, 0.72], [-0.6, 0.72]], 0.012, 'a9dfe0', [0, 0.03, 0.3 - i * 0.15], { e: 0.003 })),
      ...range(4, (i) => box([1.18, 0.7, 0.07, 0.006], 'fdfcf8', [0, 0.38, 0.225 - i * 0.15], { f: 'matte' })),
      ...lid,
      // The village, all the way round.
      ...put(hall(), -0.12, 0.5, 0.28), ...put(house(), 0.34, 0.47, 0.26), ...put(house(), -0.48, 0.3, 0.26, 0.012), ...put(house('86cfc4', 'fdf3dc'), -0.36, 0.13, 0.22, 0.03), ...put(house('86cfc4', 'f6c9c4'), 0.33, 0.14, 0.24, 0.02),
      ...put(tree(), -0.45, 0.56, 0.24), ...put(tree(undefined, null), 0.12, 0.53, 0.24), ...put(tree(), 0.535, 0.51, 0.26), ...put(tree(), 0.535, 0.17, 0.26), ...put(tree(undefined, null), 0.1, 0.17, 0.27), ...put(pine(), -0.58, 0.56, 0.2, 0.012), ...put(pine(), -0.57, 0.11, 0.2),
      ...put(nookling('b7bdc2', '3a3f45', 'fbf6ee', '9fd9d2'), -0.17, 0.11, 0.18, 0.02), ...put(friend('droop', 'f7d777', 'ee8d92'), 0.0, 0.33, 0.17, 0.02), ...put(friend('cat', '9cc7dd', 'f7d777'), 0.19, 0.32, 0.16, 0.02), ...put(friend('long', 'fbf3ee', 'ee8d92'), 0.47, 0.32, 0.16, 0.02),
      ...move([...side(tree(), -0.27, 0.46, 0.32), ...side(house('ee8d92', 'f7dc96'), 0.17, 0.45, 0.3), ...side(pine(), -0.27, 0.14, 0.24), ...side(friend('round', 'e3b27e', '9fd9d2'), 0, 0.15, 0.2, 0.01), ...side(tree(), 0.28, 0.16, 0.26)], [0, 0, 0], [0, 90, 0]),
      ...move([...side(pine(), -0.25, 0.44, 0.32), ...side(tree(), 0.18, 0.46, 0.34), ...side(house('86cfc4'), -0.16, 0.16, 0.26, 0.012)], [0, 0, 0], [0, -90, 0]),
      ...behind([...put(house('86cfc4', 'fdf3dc'), -0.4, 0.45, 0.32), ...put(tree(), 0.02, 0.43, 0.38), ...put(pine(), 0.36, 0.47, 0.34), ...put(tree(undefined, null), -0.5, 0.16, 0.26), ...put(friend('cat', 'f3b8b8', '9fd9d2'), -0.18, 0.15, 0.2, 0.01), ...put(house('ee8d92'), 0.36, 0.16, 0.28)]),
    ],
    joints: [{ label: 'Open the lid', at: [0, 0.72, -d / 2 - 0.02], axis: [1, 0, 0], by: -108 }],
    view: [-0.45, 0.28],
  };
})();

// ---- Two blankets, folded each its own way ----
M['g-nintendo-00198422741790'] = (() => {
  const t = 0.076, W = 1.25;
  // From the back over the top, round the front, back, round again, and forward along the floor.
  const line = [[-0.56, 0.4], [-0.3, 0.428], [0, 0.42], [0.3, 0.424], [0.46, 0.418], [0.57, 0.335], [0.47, 0.25], [0.3, 0.256], [0, 0.252], [-0.3, 0.256], [-0.46, 0.25], [-0.57, 0.165], [-0.46, 0.082], [-0.3, 0.086], [0, 0.078], [0.3, 0.084], [0.56, 0.08]];
  const flat = lay(line, t);
  const face = (what, x, k, spin = 0) => art(what, { k, at: [x, 0.335, 0.642], r: [0, 0, spin], back: 0.03, lift: 0.0045 });
  const dot = (c) => [[[el(0, 0, 0.032, 0.028, 0, 12), c]]];
  return {
    parts: [
      ...cloth(line, W, ['faf7f1', 'ef9d9d'], t),
      ...flat(friend('cat', '9fd4d8', 'cfe9ea'), -0.42, -0.3, 0.25, 12), ...flat(tree('fbfaf6', 'ef8f8f', '3c4046'), -0.05, -0.32, 0.28, -8), ...flat(friend('long', 'f6c4c4', 'f7dc96'), 0.36, -0.3, 0.26, 14),
      ...flat(pine('9fd9d2', '3c4046'), -0.44, 0.1, 0.28, -10), ...flat(nookling('d9dcde', '3a3f45', 'fbf6ee', '9fd9d2'), -0.08, 0.1, 0.25, 10), ...flat(tree('9fd9d2', 'f7b6b6', '3c4046'), 0.24, 0.07, 0.27, 12), ...flat(friend('round', 'f2cf92', 'ef9d9d'), 0.49, 0.18, 0.22, -14),
      ...[[-0.24, -0.42, 'f7d777'], [0.15, -0.16, 'ef9d9d'], [-0.24, -0.08, 'ef9d9d'], [0.53, -0.08, 'a9d9ea'], [-0.26, 0.32, 'a9d9ea'], [0.1, 0.36, 'f7d777'], [0.18, -0.46, 'a9d9ea'], [-0.55, -0.1, 'f7d777'], [0.36, 0.38, 'ef9d9d']].flatMap(([x, z, c]) => flat(dot(c), x, z, 1)),
      ...face(friend('droop', 'f7d777', 'ef9d9d'), -0.42, 0.14, 8), ...face(pine('9fd9d2', '3c4046'), -0.14, 0.15, -6), ...face(friend('cat', 'b9a6d6', 'f7d777'), 0.14, 0.14, -8), ...face(tree('9fd9d2', 'f7b6b6', '3c4046'), 0.42, 0.15, 6), ...face(dot('ef9d9d'), 0.28, 1), ...face(dot('f7d777'), -0.28, 1),
    ],
    view: [-0.6, 0.62],
  };
})();
M['g-nintendo-00198422741806'] = (() => {
  const c = 'f3ead2', k0 = '26272b', red = 'e1382f', t = 0.06;
  // A deep pile with the top sheet running out in front onto the table.
  const line = [[-0.62, 0.43], [-0.4, 0.462], [-0.1, 0.455], [0.2, 0.455], [0.42, 0.41], [0.6, 0.27], [0.74, 0.13], [0.88, 0.068], [1.02, 0.062]];
  const low = [[0.42, 0.29], [0.2, 0.32], [-0.1, 0.326], [-0.4, 0.33], [-0.54, 0.32], [-0.65, 0.195], [-0.54, 0.07], [-0.4, 0.066], [0, 0.062], [0.44, 0.064]];
  const mid = [[-0.44, 0.196], [0, 0.194], [0.4, 0.185], [0.5, 0.15]];
  const flat = lay(line, t), slope = (what, x, k, spin) => flat(what, x, 0.655, k, spin);
  // Toad running off with a green shell, bold as a brush drawing.
  const toad = [
    [[fat(el(-0.12, 0.2, 0.3, 0.27), 0.028), k0], [fat(cloud(0.3, 0.22, 0.23, 0.19, 6, 0.05), 0.028), k0], [fat(sm([[-0.22, -0.02], [0.02, -0.04], [0.06, -0.32], [-0.3, -0.3]], 3), 0.028), k0], [fat(el(-0.32, -0.4, 0.12, 0.08, 40), 0.028), k0], [fat(el(0.1, -0.38, 0.13, 0.08, -10), 0.028), k0], [fat(band([[-0.12, -0.08], [0.26, 0.06]], 0.1), 0.028), k0]],
    [[el(-0.12, 0.2, 0.3, 0.27), 'fdfaf0'], [sm([[-0.22, -0.02], [0.02, -0.04], [0.06, -0.32], [-0.3, -0.3]], 3), 'f6f0e2'], [el(-0.32, -0.4, 0.12, 0.08, 40), red], [el(0.1, -0.38, 0.13, 0.08, -10), red], [cloud(0.3, 0.22, 0.23, 0.19, 6, 0.05), 'fdfaf0']],
    [[el(-0.22, 0.34, 0.11, 0.09, 30), red], [el(-0.34, 0.13, 0.07, 0.1, 0), red], [sm([[-0.08, 0.14], [0.08, 0.14], [0.13, 0.02], [0.02, -0.08], [-0.12, -0.02]], 3), 'f7c795'], [sm([[0.1, 0.25], [0.18, 0.37], [0.32, 0.4], [0.46, 0.33], [0.5, 0.21], [0.3, 0.24]], 3), '2f9a48'], [sm([[-0.22, -0.05], [-0.06, -0.06], [-0.1, -0.24], [-0.28, -0.22]], 3), '3f9fd8']],
    [[el(0.0, 0.07, 0.02, 0.045, 0, 8), k0], [el(0.08, 0.07, 0.018, 0.04, 0, 8), k0], [band([[-0.12, -0.07], [0.05, -0.02], [0.27, 0.08]], 0.085, 1), 'f7c795'], [band([[0.24, 0.38], [0.27, 0.27]], 0.02), k0], [band([[0.38, 0.37], [0.38, 0.24]], 0.02), k0]],
  ];
  const line2 = (p, w = 0.045) => [band(p, w, 1), k0];
  const castle = [[line2([[-0.5, -0.4], [0.5, -0.4]]), line2([[-0.36, -0.4], [-0.36, 0.05]]), line2([[0.36, -0.4], [0.36, 0.05]]), line2([[-0.13, -0.1], [-0.13, 0.22]]), line2([[0.13, -0.1], [0.13, 0.22]]), [band([[-0.44, 0.04], [-0.27, 0.32], [-0.12, 0.04]], 0.045), k0], [band([[0.44, 0.04], [0.27, 0.32], [0.12, 0.04]], 0.045), k0], [band([[-0.2, 0.2], [0, 0.54], [0.2, 0.2], [-0.18, 0.2]], 0.045), k0], line2([[-0.09, -0.4], [-0.08, -0.22], [0, -0.16], [0.08, -0.22], [0.09, -0.4]])]];
  const puff = [[line2([[-0.48, -0.12], [-0.46, 0.06], [-0.3, 0.08], [-0.2, 0.26], [0.06, 0.26], [0.16, 0.12], [0.36, 0.14], [0.46, -0.02], [0.44, -0.12], [-0.46, -0.13]], 0.05)]];
  const shroom = [[[fat(sm([[-0.4, 0], [-0.3, 0.32], [0, 0.45], [0.3, 0.32], [0.4, 0], [0, -0.08]], 3), 0.035), k0], [fat(sm([[-0.22, 0], [0.22, 0], [0.24, -0.34], [0, -0.42], [-0.24, -0.34]], 3), 0.035), k0]], [[sm([[-0.22, 0], [0.22, 0], [0.24, -0.34], [0, -0.42], [-0.24, -0.34]], 3), 'f7d9ac']], [[sm([[-0.4, 0], [-0.3, 0.32], [0, 0.45], [0.3, 0.32], [0.4, 0], [0, -0.08]], 3), red], [el(-0.07, -0.2, 0.03, 0.07, 0, 8), k0], [el(0.07, -0.2, 0.03, 0.07, 0, 8), k0]], [[el(0, 0.2, 0.12, 0.12), 'fdfaf0'], [el(-0.29, 0.1, 0.06, 0.09, 0, 10), 'fdfaf0'], [el(0.29, 0.1, 0.06, 0.09, 0, 10), 'fdfaf0']]];
  return {
    parts: [
      ...cloth(low, 1.24, ['efe5cb', 'ece1c4'], t), ...cloth(mid, 1.22, ['efe5cb', 'ece1c4'], t), ...cloth(line, 1.3, [c, 'efe6cd'], t, { more: 0.02 }),
      ...flat(toad, 0.02, -0.06, 0.82, 0, 0.01), ...flat(puff, 0.5, -0.45, 0.24), ...flat(puff, -0.5, -0.05, 0.22), 
      ...slope(shroom, -0.42, 0.24, 8), ...slope(shroom, 0.42, 0.24, -8), ...slope(castle, 0, 0.34, 0),
      // Woven hem along the front.
      tube([[-0.63, 0.124, 0.94], [0, 0.124, 0.94], [0.63, 0.124, 0.94]], [0.008, 0.008], 'd9caa2', { f: 'matte' }),
    ],
    view: [-0.5, 0.62],
  };
})();

// ---- Two totes ----
const strap = (f, x, y0, top, c, w = 0.09, inn = 0.97, out = 0.008) => {
  // Its plane carries on the slope of the bag's front.
  const lean = (f(x, y0) - f(x, 0.88)) / (0.88 - y0), k = Math.hypot(1, lean), h = (top - y0) * k;
  const low = h - x * 1.15;
  return web([[-x, 0], [-x, low * 0.5], ...range(13, (i) => { const a = (180 - i * 15) * D; return [x * inn * Math.cos(a) + (i === 0 ? -x * (1 - inn) : i === 12 ? x * (1 - inn) : 0), low + (h - low) * Math.sin(a)]; }), [x, low * 0.5], [x, 0]], w, c, [0, y0, f(x, y0) + out], [-Math.atan(lean) / D, 0, 0]);
};
M['g-nintendo-00198422738110'] = (() => {
  const { body, f, dims } = bag([[0, 0.44, 0.16, 5], [0.03, 0.47, 0.19, 5], [0.45, 0.535, 0.155, 5], [0.9, 0.6, 0.1, 4]], 'd9ccb8', { deep: 0.4 });
  const pink = 'c8697a', mint = '9cc3bb', p = (what, x, y, k, z = 0) => art(what, { k, ...on(f, x, y), z, back: 0.02, lift: 0.005 });
  return {
    parts: [
      body,
      strap(f, 0.26, 0.8, 1.56, pink), ...behind([strap(f, 0.26, 0.8, 1.56, pink)]),
      ...[-1, 1].flatMap((s) => [0, 1].flatMap((b) => { const q = art([[[[[-0.05, -0.045], [0.05, -0.045], [0.05, 0.05], [-0.05, 0.05]], pink]], [[band([[-0.035, -0.03], [0.035, 0.035]], 0.007), 'e9a3ae'], [band([[0.035, -0.03], [-0.035, 0.035]], 0.007), 'e9a3ae']]], { ...on(f, s * 0.26, 0.815), z: 0.01, lift: 0.004 }); return b ? behind(q) : q; })),
      seam(dims, 0.865, 0.005, 'bba98e'), ...behind([seam(dims, 0.7, 0.005, 'bba98e', 8, 172)]),
      // The village: trees behind, the shop and a house, villagers in front.
      ...p(tree(mint, 'd9737c'), -0.2, 0.5, 0.36), ...p(tree(mint, 'd9737c'), 0.3, 0.46, 0.34), ...p(pine(mint), 0.06, 0.46, 0.32), ...p(tree(mint, null), -0.38, 0.42, 0.26), ...p(tree(mint, null), 0.36, 0.25, 0.26, 0.01),
      ...p(house('8dbab1', 'e9dcc5'), -0.2, 0.28, 0.36, 0.018), ...p(house('d9737c', 'e9dcc5'), 0.37, 0.4, 0.2, 0.018), ...p(tree(mint, 'd9737c'), 0.12, 0.22, 0.32, 0.018),
      ...p(nookling('a9b2b5', '3a3f45', 'f3ead9', mint), -0.3, 0.12, 0.18, 0.044), ...p(nookling('a9b2b5', '3a3f45', 'f3ead9', mint), -0.15, 0.12, 0.18, 0.044), ...p(friend('droop', 'e9c878', 'd9737c'), 0.02, 0.12, 0.17, 0.044), ...p(friend('cat', 'e8a7a7', mint), 0.3, 0.12, 0.16, 0.044),
      // Behind: only a villager with a present on a balloon.
      ...behind([...p(friend('cat', 'f0cf86', 'd9737c'), 0.3, 0.17, 0.2), ...p([[[fat(el(0, 0.12, 0.05, 0.06), 0.005), INK], [band([[0, 0.06], [0, -0.05]], 0.006), INK], [[[-0.03, -0.1], [0.03, -0.1], [0.03, -0.045], [-0.03, -0.045]], INK]], [[el(0, 0.12, 0.05, 0.06), 'e07b88'], [[[-0.024, -0.094], [0.024, -0.094], [0.024, -0.051], [-0.024, -0.051]], 'f0cf86']]], 0.26, 0.43, 1)]),
    ],
    view: [-0.4, 0.14],
  };
})();
M['g-nintendo-00198422738141'] = (() => {
  const { body, f, dims } = bag([[0, 0.45, 0.17, 5], [0.03, 0.48, 0.2, 5], [0.4, 0.53, 0.17, 5], [0.74, 0.575, 0.135, 4.5]], '2a3350', { deep: 0.1 });
  const g = bag([[0.735, 0.572, 0.133, 4.5], [0.75, 0.579, 0.139, 4.5], [0.89, 0.6, 0.12, 4.2]], 'e0232b', { deep: 0.42 });
  const gold = 'c99a4a', blue = '2a3350', brass = 'dcb869';
  const up = (line) => [0.011, -0.011].map((o) => over(f, line.map(([x, y]) => [x + o, y]), 0.0036, gold, {}, 1));
  const button = (x, y, r) => { const { at, r: turned } = on(f, x, y); return move([cyl([r * 0.9, r, 0.02, 0.008], brass, [0, 0, 0.012], { r: FACE, f: 'metal' }), ring([r * 0.55, r * 0.09], 'b8924a', [0, 0, 0.022], { f: 'metal' })], at, turned); };
  return {
    parts: [
      body, g.body,
      strap((x, y) => (y > 0.75 ? g.f(x, y) : f(x, y)), 0.25, 0.66, 1.56, blue, 0.104, 0.98, 0.016), ...behind([strap((x, y) => (y > 0.75 ? g.f(x, y) : f(x, y)), 0.25, 0.7, 1.56, blue, 0.104, 0.98, 0.016)]),
      ...[-1, 1].flatMap((s) => art([[[[[-0.056, -0.05], [0.056, -0.05], [0.056, 0.05], [-0.056, 0.05]], blue]], [[band([[-0.046, 0.05], [-0.046, -0.04], [0.046, -0.04], [0.046, 0.05]], 0.006), gold]]], { ...on(f, s * 0.25, 0.68), z: 0.014, lift: 0.005 })),
      ...[-1, 1].flatMap((s) => move(button(0, 0, 0.034), [s * 0.25, 0, 0.022]).map((q) => ({ ...q, at: [q.at[0], q.at[1] + 0.685, q.at[2] + f(0.25, 0.685) - f(0, 0)] }))),
      // Seams: the band's edge, slanted hip pockets with rivets, the wide front pocket in three.
      seam(dims, 0.715, 0.0036, gold), seam(dims, 0.695, 0.0036, gold), seam(dims, 0.37, 0.0036, gold, 0, 180), seam(dims, 0.35, 0.0036, gold, 0, 180), ...up([[-0.2, 0.35], [-0.2, 0.03]]), ...up([[0.2, 0.35], [0.2, 0.03]]),
      ...[-1, 1].flatMap((s) => [over(f, [[s * 0.4, 0.7], [s * 0.45, 0.6], [s * 0.525, 0.53]], 0.0036, gold, {}, 1), over(f, [[s * 0.38, 0.7], [s * 0.435, 0.585], [s * 0.52, 0.51]], 0.0036, gold, {}, 1)]),
      ...[[-0.2, 0.36], [0.2, 0.36], [-0.39, 0.685], [0.39, 0.685], [-0.5, 0.535], [0.5, 0.535]].flatMap(([x, y]) => button(x, y, 0.016)),
      seam(g.dims, 0.868, 0.004, 'b0161e'),
    ],
    view: [-0.4, 0.14],
  };
})();

// ---- Fan: a pleated half circle on bamboo ribs ----
M['g-nintendo-00810166780117'] = (() => {
  const n = 26, sweep = 172, step = sweep / n, [r0, r1] = [0.36, 1.06], wood = 'e8cf9f';
  const facet = (i, parts) => move(move(parts, [0, 0, 0], [0, i % 2 ? 17 : -17, 0]), [0, 0.09, 0], [0, 0, sweep / 2 - (i + 0.5) * step]);
  const half = (r) => r * Math.tan((step / 2) * D) * 1.06;
  const isle = [[[sm([[-0.4, 0.05], [-0.34, 0.2], [0, 0.26], [0.34, 0.2], [0.4, 0.05], [0.26, -0.2], [0.18, -0.4], [-0.18, -0.4], [-0.26, -0.2]], 2), 'f2a27a']], [[sm([[-0.4, 0.05], [-0.34, 0.2], [0, 0.26], [0.34, 0.2], [0.4, 0.05], [0, 0.0]], 2), '9fd6b4'], [band([[0, 0.2], [0.04, 0.5]], 0.07), 'c98a63']], [[el(-0.12, 0.54, 0.17, 0.07, 25, 10), '7cc79c'], [el(0.2, 0.54, 0.17, 0.07, -25, 10), '7cc79c']]];
  const palm = [[[band([[-0.05, -0.5], [0, 0.1]], 0.1, 0, 0.06), 'f2a27a']], [-65, -25, 25, 65, 150].map((a) => [el(0.2 * Math.sin(a * D), 0.14 + 0.2 * Math.cos(a * D) * 0.8, 0.23, 0.075, 90 - a, 10), '8fcfa8'])];
  const coral = [[[[-0.0, -0.45], [0, 0.4]], [[0, -0.2], [-0.28, 0.1], [-0.28, 0.32]], [[0, -0.05], [0.26, 0.2], [0.24, 0.42]], [[-0.14, 0], [-0.1, 0.34]]].map((l) => [band(l, 0.09), 'f7b48f'])];
  const nook = [[[el(0, 0.2, 0.3, 0.25), '9a6238'], [el(0.22, 0.42, 0.1, 0.1, 0, 10), '9a6238'], [el(-0.22, 0.42, 0.1, 0.1, 0, 10), '9a6238'], [[[-0.17, 0], [0.17, 0], [0.24, -0.34], [-0.24, -0.34]], '9fd9c8'], [band([[-0.09, -0.3], [-0.1, -0.5]], 0.11), '5b3a28'], [band([[0.09, -0.3], [0.1, -0.5]], 0.11), '5b3a28'], [el(0.31, -0.2, 0.15, 0.08, 38), '9a6238']], [[el(0, 0.17, 0.26, 0.13), '4a3024']], [[el(-0.12, 0.19, 0.055, 0.06, 0, 8), 'fbf6ee'], [el(0.12, 0.19, 0.055, 0.06, 0, 8), 'fbf6ee'], [el(0, 0.06, 0.06, 0.04, 0, 8), '2b1c16']]];
  const plane = [[[el(0, 0, 0.44, 0.14, 12), '8fcbd6'], [el(0.05, -0.2, 0.26, 0.05, 12, 10), 'f7d28a']], [[band([[-0.2, 0.12], [0.34, 0.26]], 0.09), '6fb3c4']]];
  const print = [[0, palm, 0.62, 0.17], [1, nook, 0.86, 0.17], [2, isle, 0.68, 0.16], [3, coral, 0.92, 0.15], [4, nook, 0.62, 0.15], [5, isle, 0.86, 0.18], [6, palm, 0.68, 0.16], [6, coral, 0.95, 0.13], [7, nook, 0.88, 0.17], [8, coral, 0.62, 0.14], [9, palm, 0.92, 0.18], [10, nook, 0.68, 0.16], [11, isle, 0.92, 0.18], [12, plane, 0.76, 0.12], [13, nook, 0.92, 0.18], [14, palm, 0.68, 0.17], [15, coral, 0.88, 0.15], [16, isle, 0.72, 0.17], [17, nook, 0.9, 0.17], [18, coral, 0.64, 0.14], [18, palm, 0.93, 0.16], [19, nook, 0.72, 0.16], [20, isle, 0.92, 0.18], [21, palm, 0.68, 0.16], [22, nook, 0.88, 0.17], [23, coral, 0.7, 0.15], [24, isle, 0.86, 0.17], [25, palm, 0.68, 0.16]];
  return {
    parts: [
      ...range(n, (i) => facet(i, [cut([[-half(r0), r0], [half(r0), r0], [half(r1), r1], [-half(r1), r1]], 0.01, i % 2 ? 'd9ecf1' : 'e6f3f5', [0, 0, 0], { e: 0.002, f: 'soft' })])).flat(),
      ...print.flatMap(([i, what, r, k]) => facet(i, art(what, { k: k * 0.72, at: [0, r, 0.005], back: 0.004, lift: 0.004 }))),
      // Ribs, fanned behind each other at the pin, and the two thick outer sticks.
      ...range(13, (i) => move([cut([[-0.03, -0.07], [0.03, -0.07], [0.022, 0.06], [0.013, 0.42], [0.012, 0.98], [-0.012, 0.98], [-0.013, 0.42], [-0.022, 0.06]], 0.008, i % 2 ? wood : 'dfc391', [0, 0, 0], { e: 0.002, f: 'satin' })], [0, 0.09, -0.024 - (i % 2) * 0.004], [0, 0, 80 - i * (160 / 12)])).flat(),
      ...[-1, 1].flatMap((s) => move([cut([[-0.034, -0.08], [0.034, -0.08], [0.03, 0.1], [0.026, 1.05], [0.012, 1.08], [-0.012, 1.08], [-0.026, 1.05], [-0.03, 0.1]], 0.02, 'd9b87e', [0, 0, 0], { e: 0.006, f: 'satin' })], [0, 0.09, s * 0.014 - 0.004], [0, 0, s * 87])),
      cyl([0.024, 0.024, 0.07, 0.008], 'c9ced6', [0, 0.09, -0.01], { r: FACE, f: 'metal' }), cyl([0.082, 0.082, 0.03, 0.006], wood, [0, 0.09, -0.01], { r: FACE }),
    ],
    view: [-0.25, 0.1],
  };
})();

// ---- Two cinch bags ----
const strips = (f, x0, y0, c, metal) => [-1, 1].flatMap((s) => [
  // A webbing loop from the top corner out and back to the bottom corner.
  web([[s * (x0 - 0.05), y0], [s * (x0 + 0.12), y0 + 0.005], [s * (x0 + 0.22), y0 - 0.06], [s * (x0 + 0.245), y0 - 0.22], [s * (x0 + 0.23), y0 - 0.5], [s * (x0 + 0.19), 0.36], [s * (x0 + 0.15), 0.17], [s * (x0 + 0.08), 0.125], [s * (x0 - 0.05), 0.12]], 0.085, c, [0, 0, -0.022]),
  ...[y0 + 0.005, 0.125].flatMap((y) => [box([0.026, 0.12, 0.034, 0.01], metal, [s * (x0 + 0.045), y, -0.022], { f: 'gloss' }), box([0.026, 0.12, 0.034, 0.01], metal, [s * (x0 + 0.105), y, -0.022], { f: 'gloss' }), box([0.08, 0.02, 0.034, 0.008], metal, [s * (x0 + 0.075), y + 0.052, -0.022], { f: 'gloss' }), box([0.08, 0.02, 0.034, 0.008], metal, [s * (x0 + 0.075), y - 0.052, -0.022], { f: 'gloss' })]),
]);
const cord = (f, y, c, tip) => [
  tube([[-0.09, y, f(0.09, y) - 0.005], [-0.02, y - 0.06, f(0, y - 0.06) + 0.012], [0.02, y - 0.15, f(0, y - 0.15) + 0.014], [0.09, y - 0.27, f(0.09, y - 0.27) + 0.012], [0.19, y - 0.33, f(0.19, y - 0.33) + 0.012]], [0.011, 0.011], c, { f: 'satin' }),
  tube([[0.09, y, f(0.09, y) - 0.005], [0.02, y - 0.06, f(0, y - 0.06) + 0.012], [-0.01, y - 0.17, f(0, y - 0.17) + 0.014], [0.05, y - 0.31, f(0.05, y - 0.31) + 0.012], [0.14, y - 0.38, f(0.14, y - 0.38) + 0.012]], [0.011, 0.011], c, { f: 'satin' }),
  blob([0.034, 0.034, 0.03], tip, [0, y - 0.1, f(0, y - 0.1) + 0.02], { f: 'gloss' }),
  tube([[0.17, y - 0.325, f(0.17, y - 0.325) + 0.013], [0.24, y - 0.345, f(0.24, y - 0.345) + 0.013]], [0.015, 0.015], tip, { f: 'gloss' }), tube([[0.12, y - 0.372, f(0.12, y - 0.372) + 0.013], [0.19, y - 0.4, f(0.19, y - 0.4) + 0.013]], [0.015, 0.015], tip, { f: 'gloss' }),
];
const zip = (f, x, y, c, teeth, charm) => {
  const { at, r } = on(f, x, y);
  return move([
    box([0.03, 0.44, 0.02, 0.006], teeth, [0, -0.12, 0]), ...range(9, (i) => box([0.036, 0.012, 0.026, 0.004], c, [0, 0.07 - i * 0.045, 0.001])),
    box([0.036, 0.05, 0.034, 0.01], c, [0, 0.09, 0.01], { f: 'gloss' }), box([0.026, 0.12, 0.014, 0.006], c, [0, 0.02, 0.028], { f: 'gloss' }), ring([0.014, 0.005], '8f959e', [0, -0.045, 0.028], { f: 'metal' }), ...charm.map((q) => ({ ...q, at: [q.at[0], q.at[1] - 0.05, (q.at[2] ?? 0) + 0.03] })),
  ], at, r);
};
const loop = (y, c, x = 0.19) => web([[-x, y - 0.08], [-x, y + 0.05], [-x * 0.72, y + 0.17], [0, y + 0.22], [x * 0.72, y + 0.17], [x, y + 0.05], [x, y - 0.08]], 0.085, c, [0, 0, -0.02]);
/** Mario's face as print, its middle at the nose; `n` empty levels come first. */
const mario = (n = 0, hair = '6a3a22') => [...range(n, () => []),
  [[el(0, 0, 0.3, 0.27), 'f8c79b'], [el(-0.29, -0.02, 0.06, 0.1, 0, 10), hair], [el(0.29, -0.02, 0.06, 0.1, 0, 10), hair]],
  [[el(-0.085, 0.1, 0.075, 0.115, 0, 12), 'ffffff'], [el(0.085, 0.1, 0.075, 0.115, 0, 12), 'ffffff'], [sm([[-0.14, -0.1], [0, -0.06], [0.14, -0.1], [0.08, -0.22], [0, -0.25], [-0.08, -0.22]], 3), '9c1f22']],
  [[el(-0.065, 0.09, 0.04, 0.07, 0, 10), '2f7fd0'], [el(0.065, 0.09, 0.04, 0.07, 0, 10), '2f7fd0'], [sm([[0, -0.02], [0.13, -0.04], [0.25, -0.02], [0.17, -0.13], [0.07, -0.12], [0, -0.15], [-0.07, -0.12], [-0.17, -0.13], [-0.25, -0.02], [-0.13, -0.04]], 2), '2a1a14'], [band([[-0.17, 0.23], [-0.04, 0.21]], 0.045), hair], [band([[0.17, 0.23], [0.04, 0.21]], 0.045), hair]],
  [[el(-0.06, 0.085, 0.02, 0.04, 0, 8), '15161a'], [el(0.06, 0.085, 0.02, 0.04, 0, 8), '15161a'], [el(0, -0.005, 0.1, 0.085, 0, 12), 'f5b98a']],
];
M['g-nintendo-00198422737625'] = (() => {
  const { body, f } = bag([[0, 0.5, 0.07, 4], [0.04, 0.55, 0.11, 4], [0.5, 0.56, 0.165, 4], [1.05, 0.555, 0.13, 4], [1.3, 0.54, 0.075, 4], [1.42, 0.535, 0.055, 4]], 'f3a22e', { deep: 0.14 });
  const Y = 'f8df62', W = 'fdf4dc', o = '2a2322', dots = [];
  for (let row = 0; row < 9; row++) for (let i = -3; i <= 3; i++) dots.push([i * 0.17 + (row % 2 ? 0.085 : 0), 0.1 + row * 0.148]);
  const show = (list) => list.filter(([x]) => Math.abs(x) < 0.49).flatMap(([x, y]) => art([[[el(0, 0, 0.042, 0.042, 0, 14), 'f6d23c']]], { ...on(f, x, y), lift: 0.005 }));
  const suit = [[band([[0.3, -0.36], [0.47, -0.26], [0.46, -0.05], [0.4, 0.06]], 0.11, 1, 0.08), Y], [sm([[-0.2, 0], [0.2, 0.02], [0.36, -0.3], [0.32, -0.5], [-0.2, -0.5], [-0.24, -0.25]], 3), Y], [band([[-0.12, -0.06], [-0.36, -0.02], [-0.46, 0.09]], 0.13, 1), Y], [el(0, 0.24, 0.33, 0.3), Y], [[[-0.3, 0.36], [-0.06, 0.52], [-0.27, 0.66]], Y], [[[0.3, 0.36], [0.06, 0.52], [0.27, 0.66]], Y], [cloud(-0.48, 0.13, 0.12, 0.11, 5, 0.12), W], [cloud(-0.02, -0.46, 0.19, 0.11, 5, 0.12), W], [cloud(0.27, -0.46, 0.14, 0.09, 5, 0.12), W]];
  const cat = mix([...inked(suit, o, 0.022), [[[[-0.25, 0.42], [-0.12, 0.51], [-0.24, 0.59]], 'f6a9a0'], [[[0.25, 0.42], [0.12, 0.51], [0.24, 0.59]], 'f6a9a0'], [sm([[-0.12, -0.02], [0.12, 0], [0.13, -0.28], [0, -0.38], [-0.14, -0.26]], 3), W], [band([[-0.06, 0.52], [0, 0.43]], 0.035), 'e8a23a'], [band([[0.06, 0.52], [0, 0.43]], 0.035), 'e8a23a'], [band([[0.34, -0.2], [0.24, -0.24]], 0.03), 'e8a23a'], [band([[0.36, -0.3], [0.26, -0.33]], 0.03), 'e8a23a']]], shift(mario(3), 0, 0.2, 0.92));
  const bell = [[[fat(sm([[0, 0.1], [0.055, 0.075], [0.07, -0.02], [0.1, -0.07], [-0.1, -0.07], [-0.07, -0.02], [-0.055, 0.075]], 3), 0.008), o], [el(0, 0.1, 0.028, 0.026, 0, 10), 'e8d23c']], [[sm([[0, 0.1], [0.055, 0.075], [0.07, -0.02], [0.1, -0.07], [-0.1, -0.07], [-0.07, -0.02], [-0.055, 0.075]], 3), 'e6e04a']], [[band([[-0.066, 0.02], [0.066, 0.02]], 0.014), 'b8b428'], [el(-0.02, 0.0, 0.008, 0.022, 0, 8), o], [el(0.02, 0.0, 0.008, 0.022, 0, 8), o], [el(0, -0.072, 0.034, 0.022, 0, 10), 'fdf6e0']]];
  return {
    parts: [
      body, loop(1.42, 'f3a22e'), ...strips(f, 0.55, 1.24, 'ee9620', 'd8272c'), ...cord(f, 1.36, 'e08a1c', 'd8272c'),
      ...show(dots.filter(([x, y]) => !(Math.abs(x - 0.02) < 0.34 && y > 0.16 && y < 0.83))), ...behind(show(dots)),
      ...art(cat, { k: 0.56, ...on(f, 0.02, 0.45), back: 0.03, lift: 0.005 }),
      ...zip(f, -0.46, 1.1, 'd8272c', 'e8b83a', art(bell, { at: [0, -0.12, 0], back: 0.008, lift: 0.005, f: 'gloss' })),
    ],
    view: [-0.3, 0.12],
  };
})();
M['g-nintendo-00198422737618'] = (() => {
  // Fuller, its mouth pulled in.
  const { body, f, dims } = bag([[0, 0.52, 0.12, 4], [0.05, 0.57, 0.17, 4], [0.5, 0.56, 0.2, 3.6], [1.0, 0.52, 0.17, 3.4], [1.24, 0.44, 0.12, 3], [1.33, 0.4, 0.09, 3], [1.42, 0.43, 0.11, 3]], 'e0262c', { deep: 0.12 });
  const dark = 'b3171f', o = '2a1f22', red = 'e8332f';
  // Slanting stripes, all the way round, each mostly sunk in the cloth.
  const at = (q, y, sunk) => { const [a, d, n] = dims(y), sg = (v) => Math.sign(v) * Math.abs(v) ** (2 / n); return [(a - sunk) * sg(Math.cos(q)), y, (d - sunk) * sg(Math.sin(q))]; };
  const way = range(1441, (i) => at((i / 4) * D, 0.5, 0)), far = [0];
  way.slice(1).forEach((p, i) => far.push(far[i] + Math.hypot(p[0] - way[i][0], p[2] - way[i][2])));
  const all = range(18, (i) => {
    const p = range(16, (j) => {
      const y = 0.05 + (j * 1.13) / 15, s = ((((i / 18) * far[1440] - y * 1.05) % far[1440]) + far[1440]) % far[1440];
      return at((far.findIndex((v) => v >= s) / 4) * D, y, 0.05);
    });
    return tube(p, [0.058, 0.058], dark, { open: 1, f: 'soft' });
  });
  const suit = [[band([[-0.12, -0.12], [-0.34, 0.0], [-0.42, 0.12]], 0.14, 1), red], [band([[0.12, -0.12], [0.32, -0.14], [0.44, -0.08]], 0.14, 1), red], [sm([[-0.16, -0.04], [0.16, -0.04], [0.2, -0.34], [0, -0.42], [-0.2, -0.32]], 3), red], [band([[-0.1, -0.3], [-0.3, -0.36], [-0.44, -0.33]], 0.16, 1), red], [band([[0.1, -0.32], [0.2, -0.46], [0.24, -0.54]], 0.16, 1), red], [el(0, 0.22, 0.35, 0.32), red], [cloud(-0.45, 0.2, 0.1, 0.1, 5, 0.16), 'fdfaf4'], [cloud(0.53, -0.04, 0.1, 0.1, 5, 0.16), 'fdfaf4'], [el(-0.53, -0.34, 0.09, 0.14, 12), '3a86d8'], [el(0.27, -0.63, 0.15, 0.08, 12), '3a86d8'], [band([[0, 0.5], [0.02, 0.64]], 0.06), 'e8c23c'], [el(-0.17, 0.68, 0.19, 0.06, -8), 'f2d857'], [el(0.2, 0.66, 0.19, 0.06, 8), 'f2d857']];
  const fly = mix([...inked(suit, o, 0.022), [[band([[-0.62, -0.32], [-0.6, -0.42], [-0.5, -0.47]], 0.05, 1), 'f2d857'], [band([[0.13, -0.68], [0.27, -0.71], [0.41, -0.65]], 0.05, 1), 'f2d857'], [band([[0, -0.06], [0, -0.3]], 0.025), 'fdfaf4']]], shift(mario(3), 0, 0.17, 0.9));
  const shroom = [[[fat(el(0, -0.02, 0.075, 0.065), 0.008), o], [fat(el(-0.055, 0.075, 0.06, 0.02, -8, 12), 0.007), o], [fat(el(0.055, 0.075, 0.06, 0.02, 8, 12), 0.007), o], [fat(el(0, -0.075, 0.045, 0.036, 0, 12), 0.008), o], [band([[0, 0.03], [0, 0.08]], 0.02), 'c9b83a']], [[el(0, -0.02, 0.075, 0.065), 'ea8d33'], [el(-0.055, 0.075, 0.06, 0.02, -8, 12), 'dcd64e'], [el(0.055, 0.075, 0.06, 0.02, 8, 12), 'dcd64e']], [[el(0, -0.075, 0.045, 0.036, 0, 12), 'f8ead0'], [el(-0.06, -0.02, 0.014, 0.03, 0, 10), 'f7d28a'], [el(0.06, -0.02, 0.014, 0.03, 0, 10), 'f7d28a']], [[el(-0.014, -0.072, 0.006, 0.017, 0, 8), o], [el(0.014, -0.072, 0.006, 0.017, 0, 8), o]]];
  return {
    parts: [
      body, loop(1.42, 'd11f26', 0.17), ...strips(f, 0.47, 1.12, 'cf1d25', '2f5bb8'), ...cord(f, 1.32, 'b3171f', '2f5bb8'), ...all,
      // Folds where the cord draws the cloth in.
      ...[...range(7, (i) => -0.3 + i * 0.1)].flatMap((x) => { const g = [tube([[x * 1.05, 1.41, f(x * 1.05, 1.4) - 0.004], [x, 1.32, f(x, 1.32) + 0.002], [x * 1.12, 1.2, f(x * 1.12, 1.2) - 0.006]], [0.014, 0.006], 'cf2028', { f: 'soft' })]; return [...g, ...behind(g)]; }),
      ...art(fly, { k: 0.5, ...on(f, 0.0, 0.52), z: 0.006, back: 0.03, lift: 0.005 }),
      ...zip(f, -0.44, 1.02, '2f5bb8', '8f141b', art(shroom, { at: [0, -0.14, 0], back: 0.008, lift: 0.005, f: 'gloss' })),
    ],
    view: [-0.3, 0.12],
  };
})();

// ---- Barrel duffel, printed all over with power-ups ----
M['g-nintendo-00198422737717'] = (() => {
  const k0 = '2b2b30', red = 'e2362f', navy = '27304d';
  const cap = (c, spots, eyes = 1) => [[[fat(sm([[-0.45, -0.05], [-0.34, 0.3], [0, 0.45], [0.34, 0.3], [0.45, -0.05], [0, -0.14]], 3), 0.05), k0], [fat(el(0, -0.2, 0.25, 0.22, 0, 12), 0.05), k0]], [[el(0, -0.2, 0.25, 0.22, 0, 12), 'fbe3bd']], [[sm([[-0.45, -0.05], [-0.34, 0.3], [0, 0.45], [0.34, 0.3], [0.45, -0.05], [0, -0.14]], 3), c]], [[el(0, 0.17, 0.14, 0.13, 0, 12), spots], [el(-0.34, 0.06, 0.07, 0.1, 0, 10), spots], [el(0.34, 0.06, 0.07, 0.1, 0, 10), spots], ...(eyes ? [[el(-0.08, -0.24, 0.03, 0.08, 0, 8), k0], [el(0.08, -0.24, 0.03, 0.08, 0, 8), k0]] : [])]];
  const flower = (c) => [[[band([[0, -0.1], [0, -0.5]], 0.1), '3f9a44'], [fat(el(0, 0.17, 0.42, 0.3), 0.05), k0], [el(-0.2, -0.36, 0.2, 0.09, -25, 10), '4fb24e'], [el(0.2, -0.36, 0.2, 0.09, 25, 10), '4fb24e']], [[el(0, 0.17, 0.42, 0.3), c]], [[el(0, 0.17, 0.3, 0.2), 'fbd64a']], [[el(0, 0.17, 0.19, 0.12, 0, 12), 'ffffff'], [el(-0.06, 0.17, 0.025, 0.07, 0, 8), k0], [el(0.06, 0.17, 0.025, 0.07, 0, 8), k0]]];
  // Small, so his face is kept to what shows: skin, eyes, nose, moustache.
  const head = (hat, brim = hat) => [
    [[fat(sm([[-0.38, 0.12], [-0.32, 0.42], [0, 0.54], [0.32, 0.42], [0.38, 0.12], [0.34, -0.2], [0, -0.38], [-0.34, -0.2]], 3), 0.045), k0]],
    [[el(0, -0.06, 0.36, 0.31), '6a3a22']], [[el(0, -0.08, 0.27, 0.27), 'f8c79b'], [sm([[-0.38, 0.12], [-0.32, 0.42], [0, 0.54], [0.32, 0.42], [0.38, 0.12], [0, 0.22]], 3), hat]],
    [[el(0, 0.02, 0.17, 0.12), 'ffffff'], [sm([[-0.3, 0.14], [0, 0.26], [0.3, 0.14], [0, 0.2]], 3), brim], [el(0, 0.36, 0.09, 0.08, 0, 10), 'ffffff'], [sm([[0, -0.12], [0.15, -0.13], [0.28, -0.1], [0.19, -0.23], [0, -0.22], [-0.19, -0.23], [-0.28, -0.1], [-0.15, -0.13]], 2), '2a1a14']],
    [[el(-0.07, 0.03, 0.035, 0.07, 0, 8), '2f6fc0'], [el(0.07, 0.03, 0.035, 0.07, 0, 8), '2f6fc0'], [el(0, -0.08, 0.11, 0.085, 0, 12), 'f5b98a']],
  ];
  const boo = [[[fat(cloud(0, 0, 0.42, 0.4, 6, 0.06), 0.045), k0]], [[cloud(0, 0, 0.42, 0.4, 6, 0.06), 'fbfbf8']], [[el(-0.12, 0.12, 0.05, 0.1, 0, 8), k0], [el(0.1, 0.12, 0.05, 0.1, 0, 8), k0], [sm([[-0.22, -0.06], [0.2, -0.06], [0.12, -0.25], [-0.12, -0.25]], 2), 'b8252c']], [[el(0, -0.2, 0.09, 0.07, 0, 10), 'f08a96']]];
  const starry = [[[fat(star(0.45, 0.24), 0.05), k0]], [[star(0.45, 0.24), 'f9d33a']], [[el(-0.07, 0.03, 0.028, 0.09, 0, 8), k0], [el(0.07, 0.03, 0.028, 0.09, 0, 8), k0]]];
  const flame = [[[fat(sm([[0, 0.5], [0.12, 0.25], [0.34, 0.2], [0.36, -0.15], [0, -0.42], [-0.36, -0.15], [-0.3, 0.1], [-0.14, 0.14]], 2), 0.02), red]], [[sm([[0, 0.34], [0.22, 0.08], [0.24, -0.16], [0, -0.32], [-0.24, -0.16], [-0.16, 0.06]], 2), 'f79a34']], [[el(0, -0.12, 0.14, 0.14, 0, 10), 'fbe36a']]];
  const shell = (c) => [[[fat(sm([[-0.42, -0.1], [-0.3, 0.3], [0, 0.42], [0.3, 0.3], [0.42, -0.1]], 3), 0.05), k0], [fat(el(0, -0.18, 0.44, 0.13), 0.045), k0]], [[el(0, -0.18, 0.44, 0.13), 'fdf3d8']], [[sm([[-0.42, -0.1], [-0.3, 0.3], [0, 0.42], [0.3, 0.3], [0.42, -0.1]], 3), c]], [[band([[0, 0.36], [0, 0.1], [-0.28, -0.06]], 0.045), k0], [band([[0, 0.1], [0.28, -0.06]], 0.045), k0]]];
  const ice = head('7cc6ee', '4da3d8'), w = 'fbf9f4';
  const list = [ // degrees round, height, what, size
    [-62, 1.02, head(red)], [-38, 1.06, cap(red, w)], [-17, 1.02, boo], [38, 1.04, flower(red)], [62, 1.02, head('f3c23c')], [-52, 0.8, starry], [-27, 0.8, head('3f9a44')], [-1, 0.8, flame], [3, 1.03, starry], [8, 0.58, cap(red, w)], [24, 0.82, head('8a5a34', '6d4426')], [50, 0.8, cap('3f9a44', w)], [-64, 0.58, shell('3f9a44')], [-40, 0.57, flower('7cc6ee')], [-14, 0.57, ice], [36, 0.57, starry], [60, 0.57, head(w, 'e4e0d8')], [-52, 0.37, boo], [-27, 0.37, head(red)], [-3, 0.37, cap('3a6fc4', w)], [22, 0.37, shell(red)], [48, 0.37, flame],
    [92, 0.92, cap(red, w)], [92, 0.5, head(red)], [-92, 0.92, boo], [-92, 0.5, starry], [124, 1.0, head(red)], [126, 0.7, flower(red)], [122, 0.42, ice], [-124, 1.0, starry], [-124, 0.7, head('3f9a44')], [-124, 0.42, cap(red, w)], [156, 1.03, flame], [-156, 1.03, cap('3a6fc4', w)], [156, 0.68, starry], [-156, 0.67, flower(red)], [150, 0.86, shell('3f9a44')], [152, 0.5, boo], [-150, 0.84, flame], [-150, 0.5, head('f3c23c')],
  ];
  const { body } = bag([[0.2, 0.41, 0.41, 2], [0.6, 0.43, 0.43, 2], [0.95, 0.425, 0.425, 2], [1.14, 0.39, 0.39, 2], [1.27, 0.31, 0.31, 2], [1.35, 0.28, 0.28, 2], [1.43, 0.31, 0.31, 2]], w, { deep: 0.2 });
  const R = (y) => 0.43 - Math.max(0, y - 0.95) * 0.12 - Math.abs(y - 0.7) * 0.006;
  return {
    parts: [
      body, turn([[0, 0], [0.4, 0, 0.03], [0.44, 0.03, 0.02], [0.44, 0.24, 0.008], [0.4, 0.25], [0, 0.25]], navy, [0, 0, 0], { f: 'soft' }), cyl([0.28, 0.28, 0.02], navy, [0, 1.26, 0], { f: 'soft' }),
      ...list.flatMap(([a, y, what]) => art(what, { k: 0.175, ...about(R(y), a, y, (a * 7 + y * 100) % 17 - 8), back: 0.03, lift: 0.0045 })),
      // Gathers round the neck, the cord through its eyelets, both ends hanging.
      ...range(14, (i) => { const a = (i * 360) / 14 + 12, p = (r, y) => [r * Math.sin(a * D), y, r * Math.cos(a * D)]; return tube([p(0.312, 1.425), p(0.281, 1.35), p(0.315, 1.265), p(0.375, 1.17)], [0.016, 0.006], w, { f: 'soft' }); }),
      ring([0.287, 0.013], navy, [0, 1.35, 0], { r: [90, 0, 0], f: 'soft' }), ...range(8, (i) => { const a = i * 45 + 22; return move([ring([0.022, 0.006], 'c9ced6', [0, 0, 0], { f: 'metal' })], [0.296 * Math.sin(a * D), 1.352, 0.296 * Math.cos(a * D)], [0, a, 0]); }).flat(),
      tube([[-0.02, 1.35, 0.29], [0.02, 1.27, 0.35], [0.06, 1.05, 0.44], [0.1, 0.7, 0.47], [0.13, 0.44, 0.475], [0.12, 0.1, 0.47]], [0.013, 0.013], navy, { f: 'soft' }), tube([[0.03, 1.35, 0.29], [0.06, 1.25, 0.36], [0.12, 1.02, 0.44], [0.15, 0.7, 0.465], [0.13, 0.44, 0.475], [0.17, 0.12, 0.465]], [0.013, 0.013], navy, { f: 'soft' }),
      blob([0.035, 0.045, 0.03], navy, [0.03, 1.22, 0.375], { f: 'soft' }), blob([0.032, 0.04, 0.03], navy, [0.13, 0.42, 0.478], { f: 'soft' }), blob([0.018, 0.028, 0.018], navy, [0.12, 0.1, 0.47], { f: 'soft' }), blob([0.018, 0.028, 0.018], navy, [0.17, 0.12, 0.465], { f: 'soft' }),
      // The leather patch: a block, stitched, with its mark pressed in.
      ...art([[[rounded4(0.075), '9c4a34']], [[band([[-0.058, 0.058], [0.058, 0.058], [0.058, -0.058], [-0.058, -0.058], [-0.058, 0.055]], 0.006), 'c97a5c'], ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [el(a * 0.043, b * 0.043, 0.006, 0.006, 0, 8), '6f2f20']), [QUESTION[0].map(([x, y]) => [x * 0.11, y * 0.11]), '7d3826'], [QUESTION[1].map(([x, y]) => [x * 0.11, y * 0.11]), '7d3826']]], { ...about(0.44, -14, 0.125), back: 0.02, lift: 0.006 }),
      // The shoulder strap, up the back.
      tube([[0, 1.33, -0.29], [0.02, 1.22, -0.42], [0.05, 0.95, -0.52], [0.08, 0.6, -0.57], [0.07, 0.3, -0.54], [0.03, 0.09, -0.45]], [0.055, 0.055], navy, { w: 0.24, open: 1, f: 'soft' }), box([0.15, 0.11, 0.02, 0.008], 'b9bec7', [0.06, 0.98, -0.525], { r: [-10, 0, 0], f: 'metal' }), box([0.09, 0.06, 0.03, 0.008], navy, [0.03, 0.09, -0.44], { f: 'soft' }), box([0.1, 0.06, 0.05, 0.01], navy, [0, 1.33, -0.295], { f: 'soft' }),
    ],
    view: [-0.2, 0.14],
  };
})();

// ---- Question block ornament ----
M['g-nintendo-00661127052282'] = (() => {
  const y = 'f6c916', side = [
    ...QUESTION.map((p) => cut(p.map(([a, b]) => [a * 0.74, b * 0.74]), 0.07, 'fbfaf6', [0, 0, 0.51], { e: 0.012, f: 'gloss' })),
    ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([a, b]) => [cyl([0.034, 0.034, 0.012, 0.003], '6a4310', [a * 0.39, b * 0.39, 0.5], { r: FACE, f: 'matte' }), ring([0.036, 0.007], 'd9a80c', [a * 0.39, b * 0.39, 0.503], { f: 'gloss' })]),
  ];
  return { parts: [box([1, 1, 1, 0.055], y, [0, 0.5, 0], { f: 'gloss' }), ...[0, 90, 180, -90].flatMap((a) => move(side, [0, 0.5, 0], [0, a, 0])), ...hanger(0, 1.005, 0)], view: [-0.5, 0.25] };
})();

// ---- Brick storage box ----
M['g-nintendo-00810166780162'] = (() => {
  const s = 1.2, dark = '3a2722', clay = ['a9553c', 'b05d42', 'a24f38'];
  // Bricks on a wall w by h, laid in courses; those at the edges are cut short.
  const wall = (w, h, rows, first = 0) => {
    const gap = 0.026, bh = h / rows, out = [], long = 0.6;
    for (let i = 0; i < rows; i++) for (let x = -w / 2 - ((i + first) % 2 ? long / 2 : 0.12); x < w / 2; x += long) {
      const [a, b] = [Math.max(x, -w / 2) + gap / 2, Math.min(x + long, w / 2) - gap / 2], [c, d] = [-h / 2 + i * bh + gap / 2, -h / 2 + (i + 1) * bh - gap / 2], q = 0.03;
      if (b - a > 0.08) out.push(cut([[a + q, c], [b - q, c], [b, c + q], [b, d - q], [b - q, d], [a + q, d], [a, d - q], [a, c + q]], 0.02, clay[out.length % 3], [0, 0, 0], { e: 0.004, f: 'matte' }));
    }
    return out;
  };
  const H = 1.13, t = 0.03;
  const lid = [box([s + 0.05, 0.03, s + 0.05, 0.01], dark, [0, H + 0.035, 0]), ...move(wall(s + 0.05, s + 0.05, 4), [0, H + 0.05, 0], [-90, 0, 0]),
    ...[0, 90, -90, 180].flatMap((a) => move([box([s + 0.05, 0.16, 0.022, 0.006], dark, [0, 0, 0]), ...wall(s + 0.05, 0.15, 1, a ? 1 : 0).map((q) => ({ ...q, at: [0, 0, 0.004] }))], [Math.sin(a * D) * (s / 2 + 0.016), H - 0.035, Math.cos(a * D) * (s / 2 + 0.016)], [0, a, 0]))].map((q) => ({ ...q, j: 0 }));
  return {
    parts: [
      ...[0, 90, 180, -90].flatMap((a) => move([box([s, H, t, 0.006], dark, [0, H / 2, s / 2 - t / 2]), ...wall(s, H, 4, a % 180 ? 1 : 0).map((q) => ({ ...q, at: [0, H / 2, s / 2 - 0.002] }))], [0, 0, 0], [0, a, 0])),
      box([s - 0.02, 0.03, s - 0.02, 0.006], '2a1d19', [0, 0.02, 0]), ...lid,
    ],
    joints: [{ label: 'Lift the lid', at: [0, H, -s / 2 - 0.02], axis: [1, 0, 0], by: -105 }],
    view: [-0.6, 0.32],
  };
})();

// ---- Splatoon: messenger bag, bottle, two towels ----
const cross = (w, n, c, gap = 0.062, wide = 0.034) => range(n, (i) => { const x = (i - (n - 1) / 2) * gap; return [[[x - wide / 2, -w / 2], [x + wide / 2, -w / 2], [x + wide / 2, w / 2], [x - wide / 2, w / 2]], c]; });
M['g-nintendo-00198422737830'] = (() => {
  const black = '1d1e21', edge = '2b2c30', pink = 'f2196b', [w, h, d] = [1.34, 0.98, 0.36];
  const line = '9a9da3', dots = (i) => [[el(-0.05, 0.05, 0.012, 0.012, 0, 8), line], [el(0.055, -0.03, 0.014, 0.014, 0, 8), line], [el(0.05, 0.06, 0.009, 0.009, 0, 8), line]].slice(i % 2);
  // Scribbles from the street: an ink splash, a face, an arrow, a curl.
  const scribble = [
    (i) => [[[splat(0, 0, 0.06, 7, i), line], ...dots(i)], [[splat(0, 0, 0.042, 7, i), '55585e']]],
    (i) => [[[el(0, 0, 0.052, 0.046), line], ...dots(i)], [[el(0, 0, 0.04, 0.034), '3c3e43']], [[el(-0.014, 0.004, 0.009, 0.014, 0, 8), 'c4c7cc'], [el(0.014, 0.004, 0.009, 0.014, 0, 8), 'c4c7cc']]],
    (i) => [[[band([[-0.05, -0.05], [0.0, 0.0], [-0.03, 0.02], [0.045, 0.06]], 0.016), line], ...dots(i)]],
    () => [[[band(range(12, (k) => [(0.012 + k * 0.004) * Math.cos(k * 50 * D), (0.012 + k * 0.004) * Math.sin(k * 50 * D)]), 0.012, 1), line]]],
  ];
  const base = (stripes) => [
    ...stripes.map((x) => cut([[x - 0.09, 0.03], [x - 0.02, 0.03], [x + 0.13, 0.27], [x + 0.05, 0.27]], 0.02, 'f3f3f1', [0, 0, d / 2 + 0.006], { e: 0.002, f: 'soft' })),
    ...range(12, (i) => { const x = -0.03 + (i % 6) * 0.122, y = i < 6 ? 0.092 : 0.21; return art(scribble[(i * 3 + (i > 5 ? 1 : 0)) % 4](i), { k: 0.95, at: [x, y, d / 2 + 0.008], lift: 0.004 }); }).flat(),
  ];
  const flap = [
    cut([[-w / 2 - 0.02, 0], [w / 2 + 0.02, 0], ...range(5, (i) => [w / 2 - 0.08 + 0.1 * Math.cos(i * 22.5 * D), -0.72 - 0.1 * Math.sin(i * 22.5 * D)]), ...range(5, (i) => [-w / 2 + 0.08 - 0.1 * Math.sin(i * 22.5 * D), -0.72 - 0.1 * Math.cos(i * 22.5 * D)])], 0.03, black, [0, h + 0.02, d / 2 + 0.034], { e: 0.01, f: 'matte' }),
    cut([[-w / 2 + 0.03, 0], [w / 2 - 0.03, 0], [w / 2 - 0.03, -0.7], [w / 2 - 0.09, -0.77], [-w / 2 + 0.09, -0.77], [-w / 2 + 0.03, -0.7]], 0.012, pink, [0, h - 0.01, d / 2 + 0.016], { e: 0.003, f: 'soft' }),
    box([1.2, 0.07, 0.01, 0.003], '101113', [0, 0.36, d / 2 + 0.008]),
    box([w + 0.04, 0.03, d + 0.1, 0.012], black, [0, h + 0.022, 0.0], { f: 'matte' }), box([w - 0.06, 0.012, d - 0.02, 0.003], pink, [0, h + 0.003, 0], { f: 'soft' }),
    // Bound edge, and the weave as fine lines.
    tube([[-w / 2 - 0.008, h + 0.02, d / 2 + 0.048], [-w / 2 - 0.008, 0.36, d / 2 + 0.048], [-w / 2 - 0.004, 0.27, d / 2 + 0.048], [-w / 2 + 0.05, 0.195, d / 2 + 0.048], [-w / 2 + 0.12, 0.177, d / 2 + 0.048], [0, 0.175, d / 2 + 0.048], [w / 2 - 0.12, 0.177, d / 2 + 0.048], [w / 2 - 0.05, 0.195, d / 2 + 0.048], [w / 2 + 0.004, 0.27, d / 2 + 0.048], [w / 2 + 0.008, 0.36, d / 2 + 0.048], [w / 2 + 0.008, h + 0.02, d / 2 + 0.048]], [0.018, 0.018], edge, { w: 0.5, f: 'soft' }),
    ...range(13, (i) => box([w - 0.05, 0.006, 0.006, 0.002], '292a2e', [0, 0.27 + i * 0.055, d / 2 + 0.05], { f: 'matte' })),
  ].map((q) => ({ ...q, j: 0 }));
  return {
    parts: [
      box([w, h, d, 0.05], black, [0, h / 2, 0], { f: 'soft' }), box([w + 0.016, 0.28, d + 0.016, 0.045], '44464b', [0, 0.145, 0], { f: 'soft' }), box([w + 0.026, 0.02, d + 0.026, 0.01], edge, [0, 0.288, 0], { f: 'soft' }),
      // Under the flap: a pocket and its two straps; behind: the zip.
      box([0.44, 0.3, 0.012, 0.004], '25262a', [0, 0.74, d / 2 + 0.002]), ...[-0.42, 0.42].map((x) => box([0.07, 0.6, 0.012, 0.004], '101113', [x, 0.62, d / 2 + 0.002])),
      ...base([-0.52, -0.36, -0.2]), ...behind(base([-0.52, -0.36, -0.2])),
      ...behind([box([1.0, 0.05, 0.012, 0.004], '101113', [0, 0.66, d / 2 + 0.003]), box([0.94, 0.02, 0.018, 0.004], '6c6f76', [0, 0.66, d / 2 + 0.005], { f: 'metal' }), box([0.035, 0.045, 0.03, 0.008], '3a3c42', [-0.44, 0.66, d / 2 + 0.012], { f: 'metal' }), box([0.03, 0.13, 0.014, 0.006], '3a3c42', [-0.44, 0.59, d / 2 + 0.022], { f: 'metal' })]),
      ...flap,
      // The strap: hung from a ring at each side, fallen behind, clear of the flap.
      ...move([cut(band([[-w / 2 - 0.03, 0.8], [-w / 2 - 0.08, 0.98], [-w / 2 - 0.09, 1.16], [-0.58, 1.42], [-0.3, 1.57], [0, 1.61], [0.3, 1.57], [0.58, 1.42], [w / 2 + 0.09, 1.16], [w / 2 + 0.08, 0.98], [w / 2 + 0.03, 0.8]], 0.024, 1), 0.13, '232427', [0, -0.82, 0], { e: 0.007, f: 'soft' }), ...[-1, 1].map((s) => box([0.03, 0.075, 0.16, 0.012], '17181b', [s * (w / 2 + 0.088), 0.25, 0], { f: 'gloss' }))], [0, 0.82, 0], [-154, 0, 0]),
      ...[-1, 1].flatMap((s) => [box([0.03, 0.2, 0.1, 0.01], edge, [s * (w / 2 + 0.008), 0.72, 0], { f: 'soft' }), ring([0.05, 0.011], '3a3c42', [s * (w / 2 + 0.03), 0.82, 0], { r: [0, 90, 0], f: 'metal' })]),
    ],
    joints: [{ label: 'Open the flap', at: [0, h + 0.02, -d / 2], axis: [1, 0, 0], by: -118 }],
    view: [-0.5, 0.2],
  };
})();
M['g-nintendo-00840150807711'] = (() => {
  const R = 0.21, white = 'f4f4f2', black = '1f2022';
  // The crossing: two zebra stripes over one another, a squid where they meet.
  const X = [];
  for (const s of [-1, 1]) for (const i of [-3, -2, -1.25, 1.25, 2, 3]) {
    const u = i * 0.044, x = u * s, y = u, end = Math.abs(i) === 3;
    X.push(...art([end ? [[[[-0.045, -0.012 * Math.sign(i)], [0, 0.03 * Math.sign(i)], [0.045, -0.012 * Math.sign(i)], [0.045, -0.034 * Math.sign(i)], [0, 0.006 * Math.sign(i)], [-0.045, -0.034 * Math.sign(i)]], white]] : [[[[-0.045, -0.011], [0.045, -0.011], [0.045, 0.011], [-0.045, 0.011]], white]]], { ...about(R, x / R / D, 0.68 + y, s * -45), back: 0.02, lift: 0.006 }));
  }
  const mark2 = [...X, ...art(squid(white, black), { k: 0.115, ...about(R, 0, 0.68), z: 0.004, back: 0.02, lift: 0.004 })];
  return {
    parts: [
      turn([[0, 0.03], [R, 0.03, 0.02], [R, 1.1, 0.03], [0.115, 1.27, 0.02], [0.105, 1.38], [0, 1.38]], black, [0, 0, 0], { f: 'satin' }),
      turn([[0, 0], [R + 0.008, 0, 0.03], [R + 0.014, 0.27, 0.008], [R - 0.01, 0.275], [0, 0.275]], 'cc2a68', [0, 0, 0], { f: 'rubber' }),
      { ...turn([[0, 1.37], [0.112, 1.37, 0.008], [0.112, 1.47, 0.02], [0, 1.47]], '161719', [0, 0, 0], { f: 'satin' }), j: 0 },
      { ...cut([[-0.085, 1.46], [0.085, 1.46], [0.19, 1.61], [0.185, 1.66], [0.15, 1.68], [-0.15, 1.68], [-0.185, 1.66], [-0.19, 1.61]], 0.05, '161719', [0, 0, 0], { e: 0.014, h: [[[-0.07, 1.495], [-0.145, 1.61], [-0.14, 1.64], [0.14, 1.64], [0.145, 1.61], [0.07, 1.495]]], f: 'satin' }), j: 0 },
      ...mark2, ...behind(mark2),
    ],
    joints: [{ label: 'Unscrew the cap', at: [0, 1.4, 0], axis: [0, 1, 0], by: 180, to: [0, 0.22, 0] }],
    view: [0.1, 0.12],
  };
})();
M['g-nintendo-00810166780353'] = (() => {
  const t = 0.026, k0 = '15141a', W = 1.3;
  const line = [[-0.5, 0.242], [-0.2, 0.25], [0.1, 0.246], [0.36, 0.244], [0.47, 0.238], [0.51, 0.208], [0.47, 0.178], [0.3, 0.176], [0, 0.178], [-0.3, 0.176], [-0.44, 0.172], [-0.48, 0.142], [-0.44, 0.112], [-0.3, 0.112], [0, 0.11], [0.3, 0.112], [0.44, 0.106], [0.475, 0.072], [0.44, 0.036], [0.3, 0.03], [0, 0.03], [-0.48, 0.03]];
  const flat = lay(line, t), bar = (a, b, w, c) => [band([a, b], w), c];
  const smile = [[[fat(el(0, 0, 0.45, 0.45), 0.05), 'ffffff']], [[fat(el(0, 0, 0.45, 0.45), 0.01), k0]], [[el(0, 0, 0.42, 0.42), 'f7d128']], [[el(-0.14, 0.12, 0.055, 0.12, 0, 10), k0], [el(0.14, 0.12, 0.055, 0.12, 0, 10), k0], [band([[-0.27, -0.08], [-0.12, -0.24], [0.12, -0.24], [0.27, -0.08]], 0.05, 1), k0]]];
  const drop = sm([[0, 0.5], [0.12, 0.24], [0.42, 0.34], [0.36, 0], [0.3, -0.3], [0, -0.45], [-0.3, -0.3], [-0.36, 0], [-0.42, 0.34], [-0.12, 0.24]], 3);
  const blue = [[[fat(drop, 0.07), 'ffffff']], [[fat(drop, 0.035), k0]], [[drop, '35b4ea']], [[el(-0.14, 0, 0.11, 0.15), 'ffffff'], [el(0.14, 0, 0.11, 0.15), 'ffffff'], [band([[-0.14, -0.24], [0, -0.3], [0.16, -0.22]], 0.04, 1), k0]], [[el(-0.1, 0, 0.05, 0.09, 0, 10), k0], [el(0.17, 0, 0.05, 0.09, 0, 10), k0]]];
  const cherry = [[[fat(el(-0.2, -0.24, 0.23, 0.22), 0.05), k0], [fat(el(0.26, -0.16, 0.23, 0.22), 0.05), k0], [band([[-0.18, -0.05], [-0.05, 0.25], [0.12, 0.44]], 0.12, 1), k0], [band([[0.26, 0], [0.22, 0.25], [0.12, 0.44]], 0.12, 1), k0], [fat(el(-0.12, 0.42, 0.26, 0.11, 14), 0.04), k0]], [[el(-0.2, -0.24, 0.23, 0.22), 'dc2530'], [el(0.26, -0.16, 0.23, 0.22), 'dc2530'], [band([[-0.18, -0.05], [-0.05, 0.25], [0.12, 0.44]], 0.05, 1), '4aa03a'], [band([[0.26, 0], [0.22, 0.25], [0.12, 0.44]], 0.05, 1), '4aa03a'], [el(-0.12, 0.42, 0.26, 0.11, 14), '5cb947']], [[el(-0.28, -0.16, 0.05, 0.07, -30, 10), 'ffffff'], [el(0.18, -0.08, 0.05, 0.07, -30, 10), 'ffffff']]];
  const ground = [[
    bar([-0.62, 0.3], [-0.2, 0.44], 0.16, '5b2f9e'), bar([-0.3, 0.42], [0.2, 0.2], 0.17, k0), bar([0.1, 0.42], [0.62, 0.3], 0.15, '5b2f9e'), bar([-0.6, -0.02], [-0.2, 0.2], 0.17, '2aa7bd'), bar([0.02, 0.1], [0.6, 0.02], 0.2, '3646ae'), bar([-0.6, -0.36], [0.0, -0.2], 0.16, '7a2f98'), bar([0.1, -0.18], [0.6, -0.36], 0.2, k0), bar([-0.2, -0.05], [0.18, -0.4], 0.14, '2b8f56'),
  ], [
    [[[-0.56, 0.43], [-0.4, 0.43], [-0.46, 0.33], [-0.34, 0.33], [-0.58, 0.16], [-0.52, 0.27], [-0.61, 0.27]], 'f0cf2e'], [[[0.36, 0.42], [0.56, 0.42], [0.48, 0.32], [0.6, 0.3], [0.34, 0.14], [0.42, 0.26], [0.3, 0.27]], 'e8433a'], [cloud(0.18, 0.02, 0.17, 0.13, 7, 0.2), '6a56d6'],
  ]];
  // Warning tape, its bars slanting.
  const tape = [[bar([-0.5, 0], [0.5, 0], 0.2, 'e9c52a')], range(7, (i) => { const x = -0.42 + i * 0.13; return [[[x, -0.09], [x + 0.06, -0.09], [x + 0.11, 0.09], [x + 0.05, 0.09]], k0]; })];
  return {
    parts: [
      ...cloth(line, W, ['2c2468', 'f4f3f0'], t, { more: 0.006 }),
      ...flat(ground, 0, 0.01, 0.92), ...[[-0.5, 0.16, '2aa7bd'], [-0.26, 0.2, '15141a'], [0.02, 0.18, '7a2f98'], [0.27, 0.14, 'f0cf2e'], [0.5, 0.18, '3646ae']].flatMap(([x, w, c]) => art([[[[[-w / 2 - 0.02, -0.03], [w / 2 - 0.02, -0.03], [w / 2 + 0.02, 0.03], [-w / 2 + 0.02, 0.03]], c]]], { at: [x, 0.208, 0.535], back: 0.02, lift: 0.004 })), ...flat(tape, 0.33, 0.33, 0.5, 8, 0.012), ...flat([[[splat(0, 0, 0.17, 11, 2), 'fbfbf9']]], 0.42, -0.26, 1, 0, 0.012), ...flat([[[splat(0, 0, 0.21, 10, 1), 'fbfbf9']]], -0.04, 0.2, 1, 0, 0.018), ...flat(squid('e2267a', 'fbfbf9'), -0.04, 0.2, 0.2, 0, 0.024),
      ...flat(blue, 0.05, -0.22, 0.4, -10, 0.012), ...flat(smile, -0.3, -0.04, 0.3, 10, 0.02), ...flat(cherry, 0.36, 0.08, 0.32, -6, 0.014), ...flat([[[splat(0, 0, 0.12, 8, 4), 'f07a2c']]], -0.45, 0.25, 1, 0, 0.012), ...flat([[[splat(0, 0, 0.11, 8, 3), '27b0c6']]], -0.42, -0.34, 1, 0, 0.012),
    ],
    view: [-0.45, 0.75],
  };
})();
M['g-nintendo-00810166780346'] = (() => {
  const t = 0.034, W = 0.66, black = '1b1b1d', white = 'f1f0ec', [cx, cy, R] = [-0.42, 0.335, 0.3];
  // Rolled from the far end; the last stretch lies open.
  const line = [...range(34, (i) => { const a = (270 - (33 - i) * 33) * D, r = R - ((33 - i) / 33) * 0.225; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }), [cx + 0.2, t + 0.001], [0, t], [0.3, t + 0.004], [0.6, t], [0.92, t], [1.12, t]];
  const flat = (what, x, z, k, spin = 0, z0 = 0) => art(what, { k, at: [x, 2 * t + 0.002, z], r: [-90, 0, spin], z: z0, back: 0.02, lift: 0.005, f: 'soft' });
  const at = (a) => R - (0.225 * (270 - a)) / (33 * 33);
  const roll = (what, a, z, k, spin = 0) => move(art(what, { k, r: [0, 90, spin], back: 0.03, lift: 0.005, f: 'soft' }), [cx + (at(a) + t) * Math.cos(a * D), cy + (at(a) + t) * Math.sin(a * D), z], [0, 0, a]);
  const zebra = (n, c) => [cross(0.24, n, c, 0.075, 0.04)], blot = (n, seed, c) => [[[splat(0, 0, 0.5, n, seed), c]]];
  return {
    parts: [
      ...move(cloth(line, W, [black, white], t, { more: 0.004 }), [0, 0, 0], [0, 90, 0]),
      ...flat(zebra(5, white), 0.22, 0.1, 1, -45), ...flat(zebra(5, white), 0.52, -0.1, 1, 45), ...flat(squid(white, black), 0.52, 0.18, 0.24), ...flat(zebra(5, white), 0.82, 0.08, 1, -45), ...flat(blot(10, 1, white), 0.84, -0.19, 0.24), ...flat(blot(9, 3, white), 0.25, -0.2, 0.2), ...flat(blot(8, 2, white), 1.0, 0.23, 0.15), ...flat([[[[[-0.1, -0.06], [0, 0.05], [0.1, -0.06], [0.1, -0.02], [0, 0.09], [-0.1, -0.02]], white]]], 1.02, -0.06, 0.8, -45),
      box([0.012, 0.014, W, 0.004], '3a3a3d', [1.08, 2 * t + 0.002, 0], { f: 'soft' }),
      // On the roll: small splashes, and stripes laid along it so that they follow the curve.
      ...[[62, 0.2, 0.17], [38, 0.04, 0.12], [15, 0.2, 0.15], [20, -0.17, 0.17], [58, -0.2, 0.11], [-14, 0.02, 0.13], [98, 0.02, 0.15], [165, 0.17, 0.17], [150, -0.19, 0.15], [190, -0.02, 0.15], [135, 0.05, 0.1]].flatMap(([a, z, k], i) => roll(blot(8 + (i % 3), i + 1, black), a, z, k)),
      ...[[82, -0.18], [94, -0.18], [106, -0.18], [118, -0.18], [100, 0.2], [112, 0.2], [124, 0.2], [176, -0.19], [188, -0.19]].flatMap(([a, z]) => roll([[[[[-0.1, -0.018], [0.1, -0.018], [0.1, 0.018], [-0.1, 0.018]], black]]], a, z, 1)),
    ],
    view: [-0.45, 0.5],
  };
})();

// ---- Pikmin: bottle, photo frame, badge holder, reflector ----
M['g-nintendo-00810044402520'] = (() => {
  const R = 0.23, blue = '1f7fd0', wood = 'e3b872';
  const list = [[-28, 1.02, 'flower', 14], [30, 0.95, 'leaf', -12], [-34, 0.62, 'flower', -10], [26, 0.52, 'leaf', 10], [-24, 0.24, 'leaf', 12], [34, 0.2, 'flower', -14], [92, 1.05, 'leaf', 8], [95, 0.68, 'flower', -10], [90, 0.3, 'leaf', 6], [150, 0.92, 'flower', 10], [155, 0.5, 'leaf', -8], [-150, 1.04, 'leaf', 10], [-148, 0.68, 'flower', -10], [-152, 0.28, 'leaf', 6], [-92, 0.9, 'leaf', -10], [-90, 0.46, 'flower', 10]];
  return {
    parts: [
      turn([[0, 0], [R - 0.01, 0, 0.04], [R, 0.05], [R, 1.24, 0.09], [0.16, 1.35, 0.03], [0.15, 1.42], [0, 1.42]], 'eef3f4', [0, 0, 0], { f: 'satin' }),
      ring([0.153, 0.008], 'dfe7e9', [0, 1.385, 0], { r: [90, 0, 0] }),
      ...[turn([[0, 1.4], [0.185, 1.4, 0.012], [0.185, 1.585, 0.016], [0, 1.585]], wood, [0, 0, 0], { f: 'satin' }), ...[1.44, 1.49, 1.54].map((y) => ring([0.1845, 0.003], 'cf9f58', [0, y, 0], { r: [90, 0, 0] })), ...move(art(petals(0, 0, 0.09, '4a3420', wood), { back: 0.01, lift: 0.004 }), [0, 1.585, 0], [-90, 0, 0])].map((q) => ({ ...q, j: 0 })),
      ...list.flatMap(([a, y, top, spin]) => art(pikmin(blue, top), { k: 0.21, ...about(R, a, y, spin), back: 0.025, lift: 0.004 })),
    ],
    joints: [{ label: 'Lift the lid', to: [0, 0.25, 0] }],
    view: [0.1, 0.12],
  };
})();
M['g-nintendo-00810194820205'] = (() => {
  const [w, h] = [0.92, 1.26], brass = 'a88348', dark = '2c3036';
  const line = (a, b, w0 = 0.007) => [band([a, b], w0, 0, 0.002), dark];
  const cracks = [range(15, (i) => { const a = i * 24 + (i % 3) * 5, r = 0.16 + ((i * 7) % 5) * 0.02, p = [Math.cos(a * D), Math.sin(a * D)]; return line([p[0] * 0.09, p[1] * 0.09], [p[0] * r, p[1] * r * 0.95]); }).concat([line([0.12, 0.09], [0.17, 0.11]), line([-0.13, 0.08], [-0.16, 0.12]), line([-0.11, -0.11], [-0.17, -0.1])])];
  const stone = [[[[[-0.1, 0.05], [-0.03, 0.105], [0.06, 0.1], [0.1, 0.04], [0.105, -0.05], [0.05, -0.11], [-0.04, -0.105], [-0.1, -0.045]], '4c6a86']], [[[[0.02, 0.05], [0.06, 0.1], [0.1, 0.04], [0.105, -0.05], [0.03, -0.03]], '333f5e'], [[[0.03, -0.03], [0.105, -0.05], [0.05, -0.11], [-0.04, -0.105]], '3d5070'], [[[-0.1, 0.05], [-0.03, 0.105], [0.06, 0.1], [0.02, 0.05]], '6586a0']], [[el(-0.055, 0.03, 0.022, 0.022, 0, 12), 'ffffff'], [el(0.04, 0.07, 0.022, 0.022, 0, 12), 'ffffff']], [[el(-0.055, 0.03, 0.011, 0.011, 0, 8), '15161a'], [el(0.04, 0.07, 0.011, 0.011, 0, 8), '15161a']]];
  const plate = (z) => [box([w, h, 0.018, 0.004], 'e3f0f1', [0, h / 2, z], { f: 'clear' }), box([w, 0.012, 0.02, 0.004], 'bcd3d4', [0, h - 0.006, z], { f: 'clear' }), box([w, 0.012, 0.02, 0.004], 'bcd3d4', [0, 0.006, z], { f: 'clear' }), box([0.012, h, 0.02, 0.004], 'bcd3d4', [w / 2 - 0.006, h / 2, z], { m: 1, f: 'clear' })];
  const post = (x, y, long) => [cyl([0.032, 0.032, long, 0.006], '6d5534', [x, y, 0.02 - long / 2], { r: FACE, f: 'metal' }), cyl([0.034, 0.036, 0.022, 0.006], brass, [x, y, 0.026], { r: FACE, f: 'metal' }), cyl([0.034, 0.034, 0.014, 0.004], brass, [x, y, -0.045], { r: FACE, f: 'metal' })];
  const all = [...plate(0), ...plate(-0.026), ...post(-0.4, 1.2, 0.09), ...post(0.4, 1.2, 0.09), ...post(-0.4, 0.06, 0.4), ...post(0.4, 0.06, 0.4),
    ...art(cracks, { at: [0.2, 0.34, 0.009], back: 0.004, lift: 0.004, f: 'satin' }), ...art([[[band([[0.0, 0.08], [0.02, 0.17], [0.05, 0.22]], 0.022, 1, 0.012), '8f9fae']], []], { at: [0.2, 0.34, 0.009], back: 0.004, lift: 0.007 }), ...art(stone, { at: [0.2, 0.34, 0.009], z: 0.008, back: 0.004, lift: 0.006, f: 'satin' }), ...art(petals(0.055, 0.245, 0.08, '9a86dc', 'f3c63c'), { at: [0.2, 0.34, 0.009], z: 0.008, back: 0.004, lift: 0.006, f: 'satin' })];
  // It leans back on its two long posts.
  return { parts: move(all, [0, 0.02, 0.05], [-9, 0, 0]), view: [-0.35, 0.12] };
})();
const clasp = (y, big = 1) => [
  ring([0.03 * big, 0.008], 'c4c9d1', [0, y, 0], { r: [0, 90, 0], f: 'metal' }), ring([0.03 * big, 0.008], 'c4c9d1', [0, y + 0.046 * big, 0], { f: 'metal' }), ring([0.03 * big, 0.008], 'c4c9d1', [0, y + 0.092 * big, 0], { r: [0, 90, 0], f: 'metal' }),
];
M['g-nintendo-00810044404487'] = (() => {
  const gold = 'edb12e', o = 'c98a1c', green = '1d6a49';
  // A yellow one: round head, two pointed ears, a bud or a leaf.
  const one = [[[sm([[-0.05, 0.3], [0.02, 0.44], [0.14, 0.56], [0.08, 0.4], [0.06, 0.28]], 3), gold], [sm([[-0.12, 0.28], [-0.42, 0.42], [-0.3, 0.16]], 3), gold], [sm([[0.12, 0.28], [0.42, 0.42], [0.3, 0.16]], 3), gold], [el(0, 0.16, 0.24, 0.2), gold], [sm([[-0.1, 0], [0.1, 0], [0.14, -0.3], [-0.14, -0.3]], 3), gold], [band([[-0.5, -0.04], [-0.34, -0.12], [-0.08, -0.06], [0.08, -0.06], [0.34, -0.12], [0.5, -0.04]], 0.07, 1), gold], [band([[-0.09, -0.46], [-0.07, -0.26], [0.07, -0.26], [0.09, -0.46]], 0.09), gold]], [[el(-0.27, 0.27, 0.06, 0.04, 140, 8), o], [el(0.27, 0.27, 0.06, 0.04, 40, 8), o], [el(-0.1, 0.17, 0.065, 0.065, 0, 10), 'ffffff'], [el(0.1, 0.17, 0.065, 0.065, 0, 10), 'ffffff']], [[el(-0.09, 0.17, 0.034, 0.034, 0, 8), '15161a'], [el(0.09, 0.17, 0.034, 0.034, 0, 8), '15161a']]];
  const leaf = [[[sm([[-0.3, -0.2], [0.05, -0.2], [0.3, 0.25], [-0.1, 0.15]], 3), '6cc04a']]], bud = [[[sm([[0, 0.36], [0.2, 0], [0, -0.25], [-0.2, 0]], 3), 'f3f0fa']]];
  const put = (what, x, y, k) => art(what, { k, at: [x, y, 0.024], back: 0.006, lift: 0.004, f: 'satin' });
  return {
    parts: [
      box([0.7, 1.08, 0.02, 0.008], '141518', [0, 0.6, -0.014], { f: 'satin' }), box([0.7, 1.08, 0.024, 0.008], green, [0, 0.6, 0.01], { f: 'satin' }),
      ...[[-0.2, 0.93], [0.02, 0.94], [0.24, 0.93], [-0.24, 0.56], [0, 0.57], [0.23, 0.56], [-0.22, 0.2], [0.01, 0.21], [0.24, 0.2]].flatMap(([x, y], i) => put(one, x, y - 0.02, i % 3 === 1 ? 0.24 : 0.225)),
      ...[[-0.25, 1.08, 0], [0.0, 1.09, 1], [0.23, 1.08, 0], [-0.13, 0.745, 2], [0.12, 0.74, 1], [-0.29, 0.73, 0], [0.29, 0.745, 0], [-0.12, 0.385, 1], [0.12, 0.39, 0], [0.29, 0.37, 2], [-0.29, 0.38, 2]].flatMap(([x, y, q]) => put([petals(0, 0, 0.44, 'ffffff', 'f3b93c'), leaf, bud][q], x, y, 0.13)),
      // The clear case: a raised rim round the card.
      cut([[-0.42, 0.06], [-0.4, 0.02], [-0.36, 0], [0.36, 0], [0.4, 0.02], [0.42, 0.06], [0.42, 1.14], [0.4, 1.18], [0.36, 1.2], [-0.36, 1.2], [-0.4, 1.18], [-0.42, 1.14]], 0.09, 'd4dee2', [0, 0, 0], { e: 0.016, h: [[[-0.352, 0.058], [0.352, 0.058], [0.352, 1.142], [-0.352, 1.142]]], f: 'gloss' }),
      ...[[-1, 0.35], [-1, 0.85], [1, 0.35], [1, 0.85]].map(([s, y]) => box([0.03, 0.05, 0.02, 0.008], 'd4dee2', [s * 0.345, y, -0.03], { f: 'gloss' })),
      ring([0.045, 0.018], 'd4dee2', [0, 1.225, 0], { f: 'gloss' }),
      // Swivel, chain and the big snap ring.
      ring([0.034, 0.008], 'c4c9d1', [0, 1.275, 0], { r: [0, 90, 0], f: 'metal' }), cyl([0.022, 0.026, 0.12, 0.01], 'c4c9d1', [0, 1.36, 0], { f: 'metal' }), cyl([0.034, 0.034, 0.04, 0.008], 'aeb4bd', [0, 1.4, 0], { f: 'metal' }), ...clasp(1.44),
      tube(range(12, (i) => { const a = (-90 + i * 27) * D; return [0.115 * Math.cos(a), 1.7 + 0.14 * Math.sin(a), 0]; }), [0.016, 0.014], 'c9ced6', { f: 'metal' }), tube([[0.1, 1.63, 0], [0.125, 1.7, 0], [0.09, 1.8, 0], [-0.02, 1.845, 0]], [0.013, 0.01], 'aeb4bd', { f: 'metal' }), cyl([0.028, 0.028, 0.04, 0.008], 'c4c9d1', [0, 1.56, 0], { f: 'metal' }),
    ],
    view: [-0.3, 0.1],
  };
})();
M['g-nintendo-00045496541194'] = (() => {
  const g = '93dc35', rim = 'a9ea55', o = { f: 'gloss' };
  const flower = star(0.3, 0.17).map(([x, y]) => [x, y + 1.28]), petal = sm(star(0.25, 0.13).map(([x, y]) => [x, y + 1.28]), 2);
  const body = el(0, 0.56, 0.23, 0.25), low = sm([[-0.15, 0.42], [0.15, 0.42], [0.14, 0.22], [0.17, 0.1], [0.26, 0.09], [0.22, 0.01], [0.08, 0.02], [-0.02, 0.14], [-0.12, 0.26]], 3);
  const outline = [sm(flower, 3), body, low];
  return {
    parts: [
      // The welded edge, flat, and everything inside it puffed up.
      ...outline.map((p, i) => cut(fat(p, 0.035), 0.022 + i * 0.002, rim, [0, 0, 0], { e: 0.006, ...o })), cut(band([[0, 0.74], [0.02, 0.88], [0.1, 1.0], [0.06, 1.12]], 0.13, 1), 0.02, rim, [0, 0, 0], { e: 0.006, ...o }), cut(band([[-0.1, 0.32], [-0.22, 0.22], [-0.27, 0.1]], 0.13, 1), 0.023, rim, [0, 0, 0], { e: 0.006, ...o }), cut(band([[0.1, 0.32], [0.22, 0.24], [0.3, 0.16]], 0.12, 1), 0.021, rim, [0, 0, 0], { e: 0.006, ...o }),
      cut(sm(flower, 3), 0.1, g, [0, 0, 0], { e: 0.042, ...o }), cut(petal, 0.03, 'f7ce3b', [0, 0, 0.05], { e: 0.012, ...o }), cyl([0.055, 0.055, 0.03, 0.01], 'f2a83a', [0, 1.28, 0.058], { r: FACE, ...o }),
      blob([0.225, 0.245, 0.085], g, [0, 0.56, 0], o), cut(low, 0.11, g, [0, 0, 0], { e: 0.045, ...o }),
      tube([[0, 0.76, 0], [0.02, 0.88, 0], [0.1, 1.0, 0], [0.06, 1.14, 0]], [0.055, 0.045], g, { w: 0.9, ...o }), tube([[-0.1, 0.34, 0], [-0.21, 0.23, 0], [-0.265, 0.1, 0]], [0.055, 0.035], g, { w: 0.9, ...o }), tube([[0.1, 0.34, 0], [0.21, 0.25, 0], [0.29, 0.165, 0]], [0.05, 0.034], g, { w: 0.9, ...o }),
      ...[[-0.3, 0.12], [-0.25, 0.07], [0.31, 0.2], [0.33, 0.14]].map(([x, y]) => blob([0.032, 0.026, 0.028], g, [x, y, 0], o)),
      cyl([0.075, 0.075, 0.02, 0.006], '2f86dc', [-0.09, 0.6, 0.078], { r: [84, -20, 0], ...o }), cyl([0.038, 0.038, 0.024, 0.006], '8fd4f2', [-0.09, 0.6, 0.081], { r: [84, -20, 0], ...o }), cyl([0.05, 0.05, 0.02, 0.006], '2f86dc', [0.11, 0.59, 0.075], { r: [86, 24, 0], ...o }),
      cyl([0.05, 0.05, 0.024, 0.008], rim, [0, 1.615, 0], { r: FACE, ...o }), ring([0.03, 0.007], 'dfe5ea', [0, 1.62, 0.006], { f: 'metal' }),
      ...clasp(1.655, 0.85),
      // The lobster clasp.
      cyl([0.018, 0.02, 0.04, 0.006], 'b9bec7', [0, 1.775, 0], { f: 'metal' }), tube([[0, 1.79, 0], [-0.05, 1.84, 0], [-0.055, 1.92, 0], [0.0, 1.97, 0], [0.05, 1.94, 0], [0.055, 1.9, 0]], [0.022, 0.012], 'b9bec7', { f: 'metal' }), tube([[0.005, 1.79, 0], [0.045, 1.84, 0], [0.056, 1.9, 0]], [0.014, 0.01], '9fa5ae', { f: 'metal' }), blob([0.012, 0.016, 0.02], '9fa5ae', [0.05, 1.83, 0], { f: 'metal' }),
    ],
    view: [-0.25, 0.08],
  };
})();

/** Sculpts of a character: modelled, but not built or shown until the owner has settled the rights. */
const HELD = ['g-nintendo-00045496541194'];
export const held = Object.fromEntries(HELD.map((id) => [id, M[id]]));
export default Object.fromEntries(Object.entries(M).filter(([id]) => !HELD.includes(id)));
