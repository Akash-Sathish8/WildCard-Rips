/**
 * Outlines both ways: a soft field to closed loops to a compact SVG path, and a path back to coverage.
 * Units: 1/4000 of the item's height, x from its axis, y up from its foot.
 */
import { simplify } from '../../../src/art/ar/contour.ts';
import { printPath } from '../../../src/art/three/generators/printPath.ts';

export const UNITS = 4000;

/** Marching squares at 0.5, linear along the edges. Loops are closed and holes run the other way. */
export function contours(field, w, h, minPoints = 8, ink = false) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : field[y * w + x]);
  const next = new Map();
  const W = w + 2;
  const f = (a, b) => (0.5 - a) / (b - a);
  const SEG = ['', 'bl', 'rb', 'rl', 'tr', 'trbl', 'tb', 'tl', 'lt', 'bt', 'ltrb', 'rt', 'lr', 'br', 'lb', ''];
  for (let y = -1; y < h; y++)
    for (let x = -1; x < w; x++) {
      const a = at(x, y);
      const b = at(x + 1, y);
      const c = at(x + 1, y + 1);
      const d = at(x, y + 1);
      let segs = SEG[(a > 0.5 ? 8 : 0) | (b > 0.5 ? 4 : 0) | (c > 0.5 ? 2 : 0) | (d > 0.5 ? 1 : 0)];
      // Ambiguous diagonal through a thin stroke. Follow the bilinear saddle.
      if (ink && segs.length === 4) {
        const ac = (a - 0.5) * (c - 0.5);
        const bd = (b - 0.5) * (d - 0.5);
        if (a > 0.5 && ac >= bd) segs = 'lbrt';
        if (b > 0.5 && bd >= ac) segs = 'tlbr';
      }
      if (!segs) continue;
      const base = ((y + 1) * W + x + 1) * 2;
      const e = (s) =>
        s === 't' ? [base, x + f(a, b), y] : s === 'b' ? [base + W * 2, x + f(d, c), y + 1] : s === 'l' ? [base + 1, x, y + f(a, d)] : [base + 3, x + 1, y + f(b, c)];
      for (let i = 0; i < segs.length; i += 2) {
        const from = e(segs[i]);
        next.set(from[0], [from[1], from[2], e(segs[i + 1])[0]]);
      }
    }
  const loops = [];
  while (next.size) {
    let [key] = next.keys();
    const loop = [];
    while (next.has(key)) {
      const [x, y, to] = next.get(key);
      next.delete(key);
      loop.push([x, y]);
      key = to;
    }
    if (loop.length >= minPoints) loops.push(loop);
  }
  return loops;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l];
};
const bez = (c, t) => {
  const s = 1 - t;
  const k = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
  return [0, 1].map((q) => k[0] * c[0][q] + k[1] * c[1][q] + k[2] * c[2][q] + k[3] * c[3][q]);
};

/** Schneider's curve fit: one cubic if it is within `err`, else split at the worst point. */
function fitCurve(p, t0, t1, err, out) {
  const n = p.length;
  const chord = sub(p[n - 1], p[0]);
  const reach = Math.hypot(...chord);
  if (n <= 2) {
    out.push([p[0], add(p[0], chord, 1 / 3), add(p[n - 1], chord, -1 / 3), p[n - 1]]);
    return;
  }
  let u = [0];
  for (let i = 1; i < n; i++) u.push(u[i - 1] + Math.hypot(...sub(p[i], p[i - 1])));
  u = u.map((v) => v / u[n - 1]);
  let where = n >> 1;
  for (let round = 0; round < 3; round++) {
    let [a, b, c, x, y] = [0, 0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const t = u[i];
      const s = 1 - t;
      const A = [t0[0] * 3 * s * s * t, t0[1] * 3 * s * s * t];
      const B = [t1[0] * 3 * s * t * t, t1[1] * 3 * s * t * t];
      const r = sub(p[i], bez([p[0], p[0], p[n - 1], p[n - 1]], t));
      a += dot(A, A);
      b += dot(A, B);
      c += dot(B, B);
      x += dot(A, r);
      y += dot(B, r);
    }
    const det = a * c - b * b;
    let l = det ? (x * c - y * b) / det : 0;
    let m = det ? (a * y - b * x) / det : 0;
    if (!(l > reach * 1e-3) || !(m > reach * 1e-3) || l > reach * 3 || m > reach * 3) l = m = reach / 3;
    const cv = [p[0], add(p[0], t0, l), add(p[n - 1], t1, m), p[n - 1]];
    let worst = 0;
    for (let i = 1; i < n - 1; i++) {
      const d = Math.hypot(...sub(bez(cv, u[i]), p[i]));
      if (d > worst) [worst, where] = [d, i];
    }
    if (worst <= err) {
      out.push(cv);
      return;
    }
    if (worst > err * 6) break;
    const d1 = [0, 1, 2].map((i) => sub(cv[i + 1], cv[i]).map((v) => v * 3));
    const d2 = [0, 1].map((i) => sub(d1[i + 1], d1[i]).map((v) => v * 2));
    u = u.map((t, i) => {
      const s = 1 - t;
      const q = sub(bez(cv, t), p[i]);
      const q1 = [0, 1].map((k) => s * s * d1[0][k] + 2 * s * t * d1[1][k] + t * t * d1[2][k]);
      const q2 = [0, 1].map((k) => s * d2[0][k] + t * d2[1][k]);
      const den = dot(q1, q1) + dot(q, q2);
      return Math.max(0, Math.min(1, den ? t - dot(q, q1) / den : t));
    });
  }
  const mid = unit(sub(p[Math.max(0, where - 2)], p[Math.min(n - 1, where + 2)]));
  fitCurve(p.slice(0, where + 1), t0, mid, err, out);
  fitCurve(p.slice(where), [-mid[0], -mid[1]], t1, err, out);
}

/** A dense loop as cubic curves that keep its corners. */
export function smoothLoop(loop, err = 0.5) {
  const n = loop.length;
  const R = Math.max(2, Math.min(6, Math.floor(n / 12)));
  const at = (i) => loop[((i % n) + n) % n];
  const turn = loop.map((p, i) => Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(p, at(i - R))), unit(sub(at(i + R), p)))))));
  let corners = [];
  for (let i = 0; i < n; i++) {
    let top = turn[i] > 0.6;
    for (let k = 1; top && k <= R; k++) if (turn[(i + k) % n] > turn[i] || turn[(i - k + n) % n] >= turn[i]) top = false;
    if (top) corners.push(i);
  }
  if (corners.length < 2) corners = [corners[0] ?? 0, (corners[0] ?? 0) + (n >> 1)];
  const out = [];
  corners.forEach((c, j) => {
    const end = j + 1 < corners.length ? corners[j + 1] : corners[0] + n;
    const run = [];
    for (let i = c; i <= end; i++) run.push(at(i));
    const k = Math.min(3, run.length - 1);
    fitCurve(run, unit(sub(run[k], run[0])), unit(sub(run[run.length - 1 - k], run[run.length - 1])), err, out);
  });
  return out;
}

/** Curves as an SVG path; `to` maps picture pixels to units. */
export function curvePath(curves, to) {
  const n = (p) => to(p).map(Math.round).join(' ');
  if (!curves.length) return '';
  return `M${n(curves[0][0])}${curves.map((c) => `C${n(c[1])} ${n(c[2])} ${n(c[3])}`).join('')}Z`;
}

/** Straight-sided loop as a compact relative SVG path. */
export function linePath(loop, eps, to) {
  const p = simplify(loop, eps).map((q) => to(q).map(Math.round));
  if (p.length < 3) return '';
  let s = `M${p[0].join(' ')}l`;
  for (let i = 1; i < p.length; i++) {
    const [x, y] = sub(p[i], p[i - 1]);
    if (x || y) s += `${s.endsWith('l') || x < 0 ? '' : ' '}${x}${y < 0 ? '' : ' '}${y}`;
  }
  return s.endsWith('l') ? '' : s + 'Z';
}

/** Keep counters and dots with their letters. Try a denser spelling of the
 * same vectors before spending any more of the sub-pixel error allowance. */
export function inkPath(loops, eps, to, step = 0) {
  if (!step) return loops.map((l) => linePath(l, eps, to) || linePath(l, 0, to)).join('');
  let x = 0, y = 0, path = '';
  const put = (v) => {
    let n = v < 0 ? -2 * v - 1 : 2 * v;
    do {
      const c = 35 + (n % 45) + (n >= 45 ? 45 : 0);
      path += String.fromCharCode(c >= 92 ? c + 1 : c);
      n = Math.floor(n / 45);
    } while (n);
  };
  for (const loop of loops) {
    let p = simplify(loop, eps);
    if (p.length < 3) p = loop;
    if (p.length < 3) continue;
    path += '!';
    for (const pt of p) {
      const [u, v] = to(pt).map((a) => Math.round(a / step));
      put(u - x);
      put(v - y);
      x = u;
      y = v;
    }
  }
  return path && '~' + step + path;
}

/** Our own paths (M, C, l, Z) back to closed loops. */
export function parsePath(s) {
  s = printPath(s);
  const loops = [];
  let cur = [];
  for (const [, op, body] of s.matchAll(/([MClZ])([^MClZ]*)/g)) {
    const v = (body.match(/-?\d+/g) ?? []).map(Number);
    if (op === 'M') loops.push((cur = [[v[0], v[1]]]));
    else if (op === 'l') for (let i = 0; i + 1 < v.length; i += 2) cur.push(add(cur[cur.length - 1], [v[i], v[i + 1]]));
    else if (op === 'C') {
      const c = [cur[cur.length - 1], [v[0], v[1]], [v[2], v[3]], [v[4], v[5]]];
      const steps = Math.max(2, Math.min(24, Math.ceil(Math.hypot(...sub(c[3], c[0])) / 40)));
      for (let i = 1; i <= steps; i++) cur.push(bez(c, i / steps));
    }
  }
  return loops;
}

/** Non-zero winding coverage (0..1) of loops in picture pixels: 4 lines per row, exact across. */
export function coverage(loops, w, h) {
  const out = new Float32Array(w * h);
  const S = 4;
  const rows = Array.from({ length: h * S }, () => []);
  for (const l of loops)
    for (let i = 0; i < l.length; i++) {
      const a = l[i];
      const b = l[(i + 1) % l.length];
      if (a[1] === b[1]) continue;
      const [p, q, dir] = a[1] < b[1] ? [a, b, 1] : [b, a, -1];
      for (let r = Math.max(0, Math.ceil(p[1] * S - 0.5)); r < h * S && (r + 0.5) / S < q[1]; r++)
        rows[r].push([p[0] + ((q[0] - p[0]) * ((r + 0.5) / S - p[1])) / (q[1] - p[1]), dir]);
    }
  rows.forEach((hits, r) => {
    hits.sort((a, b) => a[0] - b[0]);
    const o = Math.floor(r / S) * w;
    let wind = 0;
    hits.forEach(([x, dir], i) => {
      wind += dir;
      if (!wind || i + 1 >= hits.length) return;
      const from = Math.max(0, x);
      const to = Math.min(w, hits[i + 1][0]);
      for (let px = Math.floor(from); px < to; px++) out[o + px] += (Math.min(px + 1, to) - Math.max(px, from)) / S;
    });
  });
  return out;
}
