/** Small leather goods from one photo each: straight outlines, pocket edges, the photo as a skin and a plain leather back. */
import { photo } from '../cases/io.mjs';
import { alphaMask, warp } from '../lib/image.mjs';
import { contours } from '../lib/trace.mjs';
import { simplify } from '../../../src/art/ar/contour.ts';

/** The photo, with more range: the studio light on the model lifts the darks and dulls the lights. */
export function shot(file) {
  const img = photo(file);
  const d = new Uint8ClampedArray(img.d.length);
  for (let i = 0; i < d.length; i += 4) {
    // Never so far that one channel runs out and the hue turns.
    const f = Math.min(1.1, Math.max(1, 264 / Math.max(1, img.d[i], img.d[i + 1], img.d[i + 2])));
    for (let c = 0; c < 3; c++) d[i + c] = img.d[i + c] * f - 10;
    d[i + 3] = img.d[i + 3];
  }
  return { ...img, d };
}
const lerp = (a, b, t) => a + (b - a) * t;
export const rng = (s = 7) => () => (s = (s * 16807) % 2147483647) / 2147483647;

/** The photo's shape inside `box`, without thin things hanging off it (narrower than `thin` pixels). */
export function maskOf(img, box = [0, 0, img.w, img.h], thin = 0) {
  const m = alphaMask(img);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (x < box[0] || y < box[1] || x >= box[2] || y >= box[3]) m[y * img.w + x] = 0;
  return thin ? grow(shrink(m, img.w, img.h, thin / 2), img.w, img.h, thin / 2) : m;
}
/** Distance in pixels to the nearest pixel that is `on` (two chamfer passes). */
export function distance(m, w, h, on = 1) {
  const d = Float32Array.from(m, (v) => (v === on ? 0 : 1e6));
  const D = Math.SQRT2;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? (on ? 1e6 : 1) : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = Math.min(d[y * w + x], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + D, at(x + 1, y - 1) + D);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) d[y * w + x] = Math.min(d[y * w + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + D, at(x - 1, y + 1) + D);
  return d;
}
export const shrink = (m, w, h, r) => Uint8Array.from(distance(m, w, h, 0), (d) => (d > r ? 1 : 0));
export const grow = (m, w, h, r) => Uint8Array.from(distance(m, w, h, 1), (d) => (d <= r ? 1 : 0));

/** A line through edge points that forgives strays: a·t + b. */
function line(pts) {
  let use = pts;
  let [a, b] = [0, 0];
  for (let k = 0; k < 8; k++) {
    const n = use.length;
    const mt = use.reduce((s, p) => s + p[0], 0) / n, mv = use.reduce((s, p) => s + p[1], 0) / n;
    a = use.reduce((s, p) => s + (p[0] - mt) * (p[1] - mv), 0) / (use.reduce((s, p) => s + (p[0] - mt) ** 2, 0) || 1);
    b = mv - a * mt;
    const off = pts.map((p) => Math.abs(p[1] - a * p[0] - b)).sort((x, y) => x - y);
    const lim = Math.max(0.6, off[Math.floor(off.length * 0.7)]);
    use = pts.filter((p) => Math.abs(p[1] - a * p[0] - b) <= lim);
  }
  return [a, b];
}

/** Four straight sides and four round corners laid on a shape: what was cut with a knife looks cut with a knife. Clockwise from top left. */
export function outline(m, w, h, { r = [], ends = [0.2, 0.8], quad } = {}) {
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + 1), Math.max(y1, y + 1)];
  let c = quad;
  if (!c) {
    const side = [[], [], [], []];
    for (let x = Math.round(lerp(x0, x1, ends[0])); x < lerp(x0, x1, ends[1]); x++) {
      let a = y0, b = y1 - 1;
      while (a < y1 && !m[a * w + x]) a++;
      while (b > a && !m[b * w + x]) b--;
      if (a >= b) continue;
      side[0].push([x + 0.5, a]);
      side[2].push([x + 0.5, b + 1]);
    }
    for (let y = Math.round(lerp(y0, y1, ends[0])); y < lerp(y0, y1, ends[1]); y++) {
      let a = x0, b = x1 - 1;
      while (a < x1 && !m[y * w + a]) a++;
      while (b > a && !m[y * w + b]) b--;
      if (a >= b) continue;
      side[3].push([y + 0.5, a]);
      side[1].push([y + 0.5, b + 1]);
    }
    const [T, R, B, L] = side.map(line);
    const cross = ([a, b], [p, q]) => { const y = (a * q + b) / (1 - a * p); return [p * y + q, y]; };
    c = [cross(T, L), cross(T, R), cross(B, R), cross(B, L)];
  }
  const corner = (i, rad) => {
    const [p, o, q] = [c[(i + 3) % 4], c[i], c[(i + 1) % 4]];
    const u = unit(p, o), v = unit(q, o);
    const half = Math.acos(u[0] * v[0] + u[1] * v[1]) / 2;
    const t = rad / Math.tan(half);
    const mid = unit([u[0] + v[0], u[1] + v[1]], [0, 0]);
    const z = [o[0] + (mid[0] * rad) / Math.sin(half), o[1] + (mid[1] * rad) / Math.sin(half)];
    const a = [o[0] + u[0] * t, o[1] + u[1] * t], b = [o[0] + v[0] * t, o[1] + v[1] * t];
    let [f, g] = [Math.atan2(a[1] - z[1], a[0] - z[0]), Math.atan2(b[1] - z[1], b[0] - z[0])];
    while (g < f) g += Math.PI * 2;
    const n = Math.max(3, Math.min(22, Math.round(Math.sqrt(rad) * 1.6)));
    return Array.from({ length: n + 1 }, (_, k) => [z[0] + rad * Math.cos(lerp(f, g, k / n)), z[1] + rad * Math.sin(lerp(f, g, k / n))]);
  };
  const out = [];
  for (let i = 0; i < 4; i++) {
    let best = r[i] ?? null;
    if (best === null) {
      let least = Infinity;
      const S = Math.min(x1 - x0, y1 - y0) * 0.48;
      for (let q = 3; q < S; q += q < 20 ? 1 : 3) {
        const k = corner(i, q);
        const far = [c[(i + 1) % 4], c[(i + 2) % 4], c[(i + 3) % 4]];
        const poly = [...k, ...far];
        let miss = 0;
        for (let y = Math.max(0, Math.round(c[i][1] - S)); y < Math.min(h, c[i][1] + S); y += 2)
          for (let x = Math.max(0, Math.round(c[i][0] - S)); x < Math.min(w, c[i][0] + S); x += 2) if (inside(poly, x + 0.5, y + 0.5) !== !!m[y * w + x]) miss++;
        if (miss < least) [least, best] = [miss, q];
      }
    }
    out.push(...corner(i, best));
  }
  return out;
}
export const unit = (a, b) => { const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [(a[0] - b[0]) / l, (a[1] - b[1]) / l]; };
export function inside(p, x, y) {
  let on = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) on = !on;
  return on;
}
/** The outline a mask draws, as few points; the largest piece, or all of them with `all`. */
export function trace(m, w, h, eps = 0.8, all = false) {
  // Softened first, so stairs of pixels become a curve.
  let f = Float32Array.from(m);
  for (let k = 0; k < 2; k++) {
    const g = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; g[i] = (f[i] * 4 + (f[i - 1] + f[i + 1] + f[i - w] + f[i + w]) * 2 + f[i - w - 1] + f[i - w + 1] + f[i + w - 1] + f[i + w + 1]) / 16; }
    f = g;
  }
  const area = (l) => Math.abs(l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const loops = contours(f, w, h).sort((a, b) => area(b) - area(a)).map((l) => simplify(l, eps).map(([x, y]) => [x + 0.5, y + 0.5]));
  return all ? loops.filter((l) => l.length > 2 && area(l) > 12) : loops[0];
}

/** A rounded curve through a few hand-set points, however unevenly they lie. */
export function curve(p, n = 8) {
  if (p.length < 3) return p;
  const out = [];
  for (let i = 0; i < p.length - 1; i++) {
    const [b, c] = [p[i], p[i + 1]];
    const a = p[i - 1] ?? [2 * b[0] - c[0], 2 * b[1] - c[1]], d = p[i + 2] ?? [2 * c[0] - b[0], 2 * c[1] - b[1]];
    const gap = (q, r) => Math.max(0.01, Math.sqrt(Math.hypot(q[0] - r[0], q[1] - r[1])));
    const t1 = gap(a, b), t2 = t1 + gap(b, c), t3 = t2 + gap(c, d);
    const mix = (q, r, from, to, t) => [0, 1].map((k) => (q[k] * (to - t) + r[k] * (t - from)) / (to - from));
    for (let k = 0; k < n; k++) {
      const t = lerp(t1, t2, k / n);
      const [e, f, g] = [mix(a, b, 0, t1, t), mix(b, c, t1, t2, t), mix(c, d, t2, t3, t)];
      out.push(mix(mix(e, f, 0, t2, t), mix(f, g, t1, t3, t), t1, t2, t));
    }
  }
  return [...out, p.at(-1)];
}
/** What of a clockwise outline lies below a line that runs from left to right (`above`: above it). */
export function below(loop, edge, above = false) {
  const at = (x) => {
    let i = edge.findIndex((p) => p[0] >= x);
    if (i <= 0) return (i ? edge.at(-1) : edge[0])[1];
    const [a, b] = [edge[i - 1], edge[i]];
    return b[0] === a[0] ? b[1] : lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0]));
  };
  const keep = loop.map(([x, y]) => (above ? y < at(x) : y > at(x)));
  const n = loop.length;
  const first = keep.findIndex((k, i) => k && !keep[(i + n - 1) % n]);
  if (first < 0) return loop;
  const out = [];
  let i = first;
  for (; keep[i % n]; i++) out.push(loop[i % n]);
  const cut = (a, b) => { let [p, q] = [a, b]; for (let k = 0; k < 24; k++) { const c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; if ((above ? c[1] < at(c[0]) : c[1] > at(c[0])) === (above ? a[1] < at(a[0]) : a[1] > at(a[0]))) p = c; else q = c; } return p; };
  const start = cut(loop[first], loop[(first + n - 1) % n]), end = cut(loop[(i - 1) % n], loop[i % n]);
  const [lo, hi] = [Math.min(start[0], end[0]) + 1, Math.max(start[0], end[0]) - 1];
  const mid = edge.filter((p) => p[0] > lo && p[0] < hi);
  return [start, ...out, end, ...(end[0] > start[0] ? [...mid].reverse() : mid)];
}
export const rect = (x0, y0, x1, y1, r = 0) => {
  if (!r) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const out = [];
  for (const [cx, cy, f] of [[x0 + r, y0 + r, 2], [x1 - r, y0 + r, 3], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 1]]) for (let i = 0; i <= 5; i++) out.push([cx + r * Math.cos(((f + i / 5) * Math.PI) / 2), cy + r * Math.sin(((f + i / 5) * Math.PI) / 2)]);
  return out;
};
/** Moves an outline in (or out, below 0) by so many pixels. */
export function inset(loop, by) {
  const n = loop.length;
  return loop.map((p, i) => {
    const u = unit(p, loop[(i + n - 1) % n]), v = unit(loop[(i + 1) % n], p);
    const m = [-(u[1] + v[1]) / 2, (u[0] + v[0]) / 2];
    const l = Math.max(0.35, m[0] ** 2 + m[1] ** 2);
    return [p[0] + (m[0] * by) / l, p[1] + (m[1] * by) / l];
  });
}

/** The photo, its own colours run out past its edge, so no rim of the background is ever seen. `keep`: only what is under this mask counts. */
export function bled(img, keep, rim = 2.5) {
  const { w, h } = img;
  const solid = Uint8Array.from({ length: w * h }, (_, i) => (img.d[i * 4 + 3] > 250 && (!keep || keep[i]) ? 1 : 0));
  const m = shrink(solid, w, h, rim);
  const d = new Uint8ClampedArray(w * h * 4);
  const from = new Int32Array(w * h).fill(-1);
  for (let i = 0; i < w * h; i++) if (m[i]) from[i] = i;
  // The nearest kept pixel, passed on from neighbour to neighbour.
  const near = (i, j, x, y) => { if (j < 0 || from[j] < 0) return; const q = from[j]; const far = (k) => ((k % w) - x) ** 2 + (Math.floor(k / w) - y) ** 2; if (from[i] < 0 || far(q) < far(from[i])) from[i] = q; };
  for (let k = 0; k < 2; k++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x) near(i, i - 1, x, y); if (y) near(i, i - w, x, y); if (x && y) near(i, i - w - 1, x, y); if (y && x < w - 1) near(i, i - w + 1, x, y); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x < w - 1) near(i, i + 1, x, y); if (y < h - 1) near(i, i + w, x, y); if (x < w - 1 && y < h - 1) near(i, i + w + 1, x, y); if (x && y < h - 1) near(i, i + w - 1, x, y); }
  }
  for (let i = 0; i < w * h; i++) { const q = Math.max(0, from[i]) * 4; d.set([img.d[q], img.d[q + 1], img.d[q + 2], 255], i * 4); }
  // Along the edge, so it runs out evenly and not in streaks.
  const soft = blur(Float32Array.from({ length: w * h * 3 }, (_, i) => d[Math.floor(i / 3) * 4 + (i % 3)]), w, h, 4);
  for (let i = 0; i < w * h; i++) if (!m[i]) for (let c = 0; c < 3; c++) d[i * 4 + c] = soft[i * 3 + c];
  return { w, h, d };
}

/** Plain leather of any size out of a clean patch of the photo: its grain, without its light and shade. */
export function leather(img, [x0, y0, x1, y1], w, h, { even = 1, gain = 1, full = false, tiled = false, soft = 1 } = {}) {
  const [pw, ph] = [x1 - x0, y1 - y0];
  // A pebbled hide runs one way: the patch is laid once across, not mirrored half way.
  const big = full ? w / pw : 1;
  const p = new Float32Array(pw * ph * 3);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) for (let c = 0; c < 3; c++) p[(y * pw + x) * 3 + c] = img.d[((y + y0) * img.w + x + x0) * 4 + c];
  const mean = [0, 1, 2].map((c) => { let s = 0; for (let i = c; i < p.length; i += 3) s += p[i]; return s / (pw * ph); });
  // Slow changes of light are the photographer's, not the leather's.
  const R = Math.max(4, Math.round(Math.min(pw, ph) / 9));
  const slow = blur(p, pw, ph, R);
  const d = new Uint8ClampedArray(w * h * 4);
  if (!tiled) {
    // Small round crops from anywhere in the patch, laid over each other: its grain goes on without a seam.
    const S = Math.min(96, pw, ph), hop = Math.max(4, Math.floor(S / 3)), next = rng(pw * 31 + ph);
    const sum = new Float32Array(w * h * 3), force = new Float32Array(w * h);
    const win = Float32Array.from({ length: S }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / S) ** 2);
    for (let gy = -S; gy < h; gy += hop) for (let gx = -S; gx < w; gx += hop) {
      const [X, Y] = [gx + Math.floor(next() * hop), gy + Math.floor(next() * hop)];
      const [a, b] = [Math.floor(next() * (pw - S + 1)), Math.floor(next() * (ph - S + 1))];
      for (let y = Math.max(0, -Y); y < S && Y + y < h; y++) for (let x = Math.max(0, -X); x < S && X + x < w; x++) {
        const q = win[x] * win[y], from = ((b + y) * pw + a + x) * 3, to = (Y + y) * w + X + x;
        for (let c = 0; c < 3; c++) sum[to * 3 + c] += q * (p[from + c] - slow[from + c]);
        force[to] += q * q;
      }
    }
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 4; c++) d[i * 4 + c] = c === 3 ? 255 : (mean[c] + (soft * sum[i * 3 + c]) / Math.sqrt(force[i] || 1)) * gain;
    return { w, h, d };
  }
  const fold = (v, n) => { const q = ((v % (2 * n)) + 2 * n) % (2 * n); return q < n ? q : 2 * n - 1 - q; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (fold(Math.floor(y / big), ph) * pw + fold(Math.floor(x / big), pw)) * 3;
    for (let c = 0; c < 3; c++) d[(y * w + x) * 4 + c] = (p[i + c] - (slow[i + c] - mean[c]) * even) * gain;
    d[(y * w + x) * 4 + 3] = 255;
  }
  return { w, h, d };
}
export function blur(p, w, h, R) {
  const run = (src, n, m, at) => {
    const out = new Float32Array(src.length);
    for (let j = 0; j < m; j++) for (let c = 0; c < 3; c++) {
      let s = 0, k = 0;
      const take = (i, by) => { s += by * src[at(i, j) + c]; k += by; };
      for (let i = 0; i < Math.min(n, R); i++) take(i, 1);
      for (let i = 0; i < n; i++) {
        if (i + R < n) take(i + R, 1);
        if (i - R - 1 >= 0) take(i - R - 1, -1);
        out[at(i, j) + c] = s / k;
      }
    }
    return out;
  };
  let q = p;
  for (let k = 0; k < 2; k++) q = run(run(q, w, h, (i, j) => (j * w + i) * 3), h, w, (i, j) => (i * w + j) * 3);
  return q;
}
const rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
function dot(img, x, y, r, color, a) {
  for (let j = Math.floor(y - r - 1); j <= y + r + 1; j++) for (let i = Math.floor(x - r - 1); i <= x + r + 1; i++) {
    if (i < 0 || j < 0 || i >= img.w || j >= img.h) continue;
    const q = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(i + 0.5 - x, j + 0.5 - y))) * a;
    const k = (j * img.w + i) * 4;
    for (let c = 0; c < 3; c++) img.d[k + c] += (color[c] - img.d[k + c]) * q;
  }
}
export function stroke(img, pts, r, color, a = 1) {
  const c = typeof color === 'string' ? rgb(color) : color;
  for (let i = 1; i < pts.length; i++) { const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); for (let t = 0; t < L; t += 0.6) dot(img, lerp(pts[i - 1][0], pts[i][0], t / L), lerp(pts[i - 1][1], pts[i][1], t / L), r, c, a); }
}
/** Thread along a line: each stitch in its own small shadow. */
export function sew(img, pts, color, { long = 7, gap = 4, r = 1 } = {}) {
  let on = 0, run = [];
  const c = rgb(color);
  const put = () => { 
    if (run.length > 2) {
      stroke(img, run.map(([x, y]) => [x + 0.8, y + 1.2]), r + 0.7, [0, 0, 0], c[1] > 120 ? 0.08 : 0.22);
      stroke(img, run, r, c, 0.8);
    }
    run = [];
  };
  for (let i = 1; i < pts.length; i++) {
    const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    for (let t = 0; t < L; t += 0.5) {
      on = (on + 0.5) % (long + gap);
      if (on < long) run.push([lerp(pts[i - 1][0], pts[i][0], t / L), lerp(pts[i - 1][1], pts[i][1], t / L)]);
      else put();
    }
  }
  put();
}
export const close = (l) => [...l, l[0]];
export const hexAt = (img, [x0, y0, x1, y1]) => { const s = [0, 0, 0]; let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, n++) for (let c = 0; c < 3; c++) s[c] += img.d[(y * img.w + x) * 4 + c]; return '#' + s.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join(''); };

/** The picture inside four corners (clockwise from top left), laid straight at w by h. */
export function straight(img, c, w, h) {
  // Unit square to the four corners, then read back.
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = c;
  const [dx1, dx2, sx] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3], [dy1, dy2, sy] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
  return warp(img, w, h, (x, y) => {
    const [u, v] = [(x + 0.5) / w, (y + 0.5) / h];
    const q = g * u + k * v + 1;
    return [((x1 - x0 + g * x1) * u + (x3 - x0 + k * x3) * v + x0) / q - 0.5, ((y1 - y0 + g * y1) * u + (y3 - y0 + k * y3) * v + y0) / q - 0.5];
  });
}
export const flipped = (img) => { const d = new Uint8ClampedArray(img.d.length); for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) for (let c = 0; c < 4; c++) d[(y * img.w + x) * 4 + c] = img.d[(y * img.w + img.w - 1 - x) * 4 + c]; return { ...img, d }; };
export const filled = (polys, w, h) => { const m = new Uint8Array(w * h); for (const p of polys) { const ys = p.map((q) => q[1]); for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(h, Math.max(...ys)); y++) for (let x = 0; x < w; x++) if (inside(p, x + 0.5, y + 0.5)) m[y * w + x] = 1; } return m; };

/** Takes what the mask covers out of the picture: the colours round it run in, with the grain of a clean patch. */
export function without(img, m, patch, body) {
  const { w, h } = img;
  const d = Uint8ClampedArray.from(img.d);
  const grain = leather(img, patch, w, h);
  const mean = [0, 1, 2].map((c) => { let s = 0; for (let i = c; i < grain.d.length; i += 4) s += grain.d[i]; return s / (w * h); });
  const f = Float32Array.from({ length: w * h * 3 }, (_, i) => img.d[Math.floor(i / 3) * 4 + (i % 3)]);
  const todo = [];
  for (let i = 0; i < w * h; i++) if (m[i]) { todo.push(i); for (let c = 0; c < 3; c++) f[i * 3 + c] = mean[c]; }
  // Only from the piece itself: what hangs past its foot has other colours.
  const edge = (i) => body[i] && img.d[i * 4 + 3] > 200;
  for (let n = 0; n < 500; n++) for (const i of n % 2 ? [...todo].reverse() : todo) {
    const [x, y] = [i % w, Math.floor(i / w)];
    let k = 0;
    const s = [0, 0, 0];
    for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && (m[j] || edge(j))) { k++; for (let c = 0; c < 3; c++) s[c] += f[j * 3 + c]; }
    if (k) for (let c = 0; c < 3; c++) f[i * 3 + c] = s[c] / k;
  }
  for (const i of todo) { for (let c = 0; c < 3; c++) d[i * 4 + c] = f[i * 3 + c] + grain.d[i * 4 + c] - mean[c]; d[i * 4 + 3] = 255; }
  return { w, h, d };
}
const TESTS = {
  gold: (r, g, b) => r > 95 && r + g - 2 * b > 60,
  // Gold on tan or pink leather, that is nearly as yellow.
  brass: (r, g, b) => g > 98 && r + g - 2 * b > 62,
  silver: (r, g, b) => Math.min(r, g, b) > 105,
  knot: (r, g) => r < 165 && r > g * 1.35,
  bright: (r, g, b) => Math.max(r, g, b) > 75,
};
/** A metal piece set on leather, by its colour, inside a box. */
export function metalIn(img, [x0, y0, x1, y1], test, round = 1.5) {
  const m = new Uint8Array(img.w * img.h);
  const is = typeof test === 'function' ? test : TESTS[test];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * img.w + x) * 4; m[y * img.w + x] = img.d[i + 3] > 128 && is(img.d[i], img.d[i + 1], img.d[i + 2]) ? 1 : 0; }
  return shrink(grow(m, img.w, img.h, round), img.w, img.h, round);
}
