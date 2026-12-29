/** Label panels and lettering of one face, as flat-colour vector paths. */
import { cluster, coarseMedian, dE, hexOf, medianLab, pieces, quantile } from './image.mjs';
import { contours, inkPath, linePath } from './trace.mjs';

/** Shrinks a mask by n pixels. */
export function erode(mask, w, h, n) {
  let m = mask;
  for (let k = 0; k < n; k++) {
    const o = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        o[i] = m[i] & m[i - 1] & m[i + 1] & m[i - w] & m[i + w];
      }
    m = o;
  }
  return m;
}

/**
 * Marks that read as print: lines of at least three alike marks, a joined-up word, or one compact mark
 * near the middle. Long streaks, ragged scatter and anything at the rim are reflections.
 */
export function keepPrint(list, face) {
  const [fx0, fy0, fx1, fy1] = face;
  const fw = fx1 - fx0;
  const fh = fy1 - fy0;
  const mid = (fx0 + fx1) / 2;
  const marks = list
    .map((p) => ({ ...p, bw: p.x1 - p.x0 + 1, bh: p.y1 - p.y0 + 1, cx: (p.x0 + p.x1 + 1) / 2, cy: (p.y0 + p.y1 + 1) / 2, line: -1 }))
    .filter((p) => {
      if (p.n < 4) return false;
      if (p.bh > fh * 0.28 && p.bw < fw * 0.14) return false;
      if (p.x0 < fx0 + fw * 0.012 || p.x1 > fx1 - fw * 0.012) return false;
      return !(p.bw > fw * 0.9 && p.bh > fh * 0.5);
    });
  // A lone upright may be a letter or a streak of light: it only counts beside other print.
  const thin = (p) => p.bh > p.bw * 5 && p.bh > fh * 0.06;
  const all = marks.filter((p) => !thin(p));
  const alike = (p, q) => {
    const tall = Math.max(p.bh, q.bh);
    if (tall > Math.min(p.bh, q.bh) * 2.2 + 1) return false;
    if (Math.min(Math.abs(p.y1 - q.y1), Math.abs(p.cy - q.cy), Math.abs(p.y0 - q.y0)) > Math.max(1, tall * 0.22)) return false;
    if (p.color && q.color && dE(p.color, q.color) > 26) return false;
    return Math.abs(q.cx - p.cx) < (p.bw + q.bw) / 2 + Math.max(4, tall * 2.2);
  };
  const lines = [];
  all.forEach((p, i) => {
    if (p.line >= 0) return;
    p.line = lines.length;
    const line = [p];
    for (let k = 0; k < line.length; k++)
      for (let j = i + 1; j < all.length; j++)
        if (all[j].line < 0 && alike(line[k], all[j])) {
          all[j].line = p.line;
          line.push(all[j]);
        }
    lines.push(line);
  });
  const good = lines.map((line) => {
    const y0 = Math.min(...line.map((p) => p.y0));
    const y1 = Math.max(...line.map((p) => p.y1));
    const tall = [...line].sort((a, b) => a.bh - b.bh)[line.length >> 1].bh;
    // The foot of a glass bottle is full of small glints.
    return line.length >= (y0 > fy1 - fh * 0.1 ? 6 : 3) && y1 - y0 + 1 < tall * 2.4 + 2;
  });
  const words = all.filter((p) => good[p.line]);
  // A mark in many strokes (script, crest, monogram): close together, in the middle, all one colour.
  const near = (p, q) => Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1) < fw * 0.03 + 1 && Math.max(p.y0, q.y0) - Math.min(p.y1, q.y1) < fw * 0.03 + 1;
  const marked = new Set();
  const seen = new Set();
  for (const p of all) {
    if (seen.has(p) || !p.color) continue;
    const pile = [p];
    seen.add(p);
    for (let k = 0; k < pile.length; k++) for (const q of all) if (!seen.has(q) && near(pile[k], q)) pile.push((seen.add(q), q));
    const n = pile.reduce((a, q) => a + q.n, 0);
    const [x0, y0, x1, y1] = [Math.min(...pile.map((q) => q.x0)), Math.min(...pile.map((q) => q.y0)), Math.max(...pile.map((q) => q.x1)) + 1, Math.max(...pile.map((q) => q.y1)) + 1];
    const color = [0, 1, 2].map((k) => pile.reduce((a, q) => a + q.color[k] * q.n, 0) / n);
    const spread = pile.reduce((a, q) => a + dE(q.color, color) * q.n, 0) / n;
    const fill = n / ((x1 - x0) * (y1 - y0));
    if (n > 40 && spread < 9 && fill > 0.1 && fill < 0.75 && Math.abs((x0 + x1) / 2 - mid) < fw * 0.09 && x1 - x0 > fw * 0.12 && x1 - x0 < fw * 0.86 && y1 - y0 < fh * 0.6) for (const q of pile) marked.add(q);
  }
  return marks.filter((p) => {
    if (good[p.line] || marked.has(p)) return true;
    // Dots, accents and split strokes that sit in or against a line of print.
    if (words.some((q) => p.cy > q.y0 - q.bh * 0.5 && p.cy < q.y1 + q.bh * 0.3 && p.bh < q.bh * 2 && Math.abs(p.cx - q.cx) < (p.bw + q.bw) / 2 + q.bh * 0.8)) return true;
    if (p.n < 12 || thin(p) || p.y0 > fy1 - fh * 0.1) return false;
    if (Math.abs(p.cx - mid) > fw * 0.1 || p.bh > p.bw * 3 || p.bw > fw * 0.85) return false;
    return p.bw > p.bh * 2.5 ? p.bh > 4 : true;
  });
}

/** Flat areas that sit inside the face and differ from what is round them. */
export function findPanels(L, flat, mask, w, h, face) {
  const pts = [];
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) if (mask[y * w + x]) pts.push([flat[(y * w + x) * 3], flat[(y * w + x) * 3 + 1], flat[(y * w + x) * 3 + 2]]);
  const groups = cluster(pts, 4);
  if (groups.length < 2) return [];
  const area = pts.length * 9;
  const own = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    let best = Infinity;
    groups.forEach((g, j) => {
      const d = Math.hypot(flat[i * 3] - g.lab[0], flat[i * 3 + 1] - g.lab[1], flat[i * 3 + 2] - g.lab[2]);
      if (d < best) [best, own[i]] = [d, j + 1];
    });
  }
  const mid = (face[0] + face[2]) / 2;
  const found = [];
  groups.forEach((_, j) => {
    const m = Uint8Array.from(own, (v) => (v === j + 1 ? 1 : 0));
    const { id, list } = pieces(m, w, h);
    for (const p of list) {
      const bw = p.x1 - p.x0 + 1;
      const bh = p.y1 - p.y0 + 1;
      if (p.n < area * 0.025 || p.n > area * 0.7 || bw < 12 || bh < 6) continue;
      // Fill holes left by big letters before judging the shape.
      const solid = new Uint8Array(w * h);
      let n = 0;
      for (let y = p.y0; y <= p.y1; y++) {
        let a = p.x0;
        let b = p.x1;
        while (a < b && id[y * w + a] !== p.id) a++;
        while (b > a && id[y * w + b] !== p.id) b--;
        for (let x = a; x <= b; x++) {
          solid[y * w + x] = 1;
          n++;
        }
      }
      if (p.n < n * 0.45) continue;
      const fill = n / (bw * bh);
      const inset = Math.min(p.x0 - face[0], face[2] - 1 - p.x1) / (face[2] - face[0]);
      const spans = bw > (face[2] - face[0]) * 0.93;
      if (Math.abs((p.x0 + p.x1) / 2 - mid) > (face[2] - face[0]) * 0.07) continue;
      if (!spans && inset < 0.04) continue;
      if (spans && (fill < 0.93 || bh > (face[3] - face[1]) * 0.6 || p.y0 <= face[1] + 2 || p.y1 >= face[3] - 3)) continue;
      if (fill < 0.45) continue;
      const ring = [];
      const inside = [];
      for (let y = p.y0 - 5; y <= p.y1 + 5; y += 2)
        for (let x = p.x0 - 5; x <= p.x1 + 5; x += 2) {
          if (x < 0 || y < 0 || x >= w || y >= h || !mask[y * w + x]) continue;
          const i = y * w + x;
          (solid[i] ? inside : ring).push([flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]]);
        }
      if (ring.length < 8 || inside.length < 8) continue;
      const color = medianLab(inside);
      const step = dE(color, medianLab(ring));
      if (step < 11) continue;
      // A real label ends sharply; a glow in glass fades. Find the edge row by row in the unsmoothed photo.
      const around = medianLab(ring);
      const at = (x, y) => {
        const i = (y * w + x) * 3;
        const v = [L[i], L[i + 1], L[i + 2]];
        return dE(v, color) < dE(v, around);
      };
      const edge = (from, to_, cross, get) => {
        const hits = [];
        let sharp = 0;
        for (let c = cross[0]; c <= cross[1]; c += 2) {
          const dir = from < to_ ? 1 : -1;
          let v = from;
          while (v !== to_ && !(get(v, c) && get(v + dir, c) && get(v + 2 * dir, c))) v += dir;
          if (v === to_) continue;
          hits.push(v);
          const i = get(v, c, true);
          const o = get(v - 3 * dir, c, true);
          const n_ = get(v + 2 * dir, c, true);
          if (i >= 0 && o >= 0 && n_ >= 0 && Math.hypot(L[o] - L[n_], L[o + 1] - L[n_ + 1], L[o + 2] - L[n_ + 2]) > step * 0.55) sharp++;
        }
        return { v: quantile(hits, 0.5), sharp: hits.length ? sharp / hits.length : 0 };
      };
      const clampX = (v) => Math.max(1, Math.min(w - 2, v));
      const clampY = (v) => Math.max(1, Math.min(h - 2, v));
      const across = (x, y, index) => (index ? (clampY(y) * w + clampX(x)) * 3 : mask[clampY(y) * w + clampX(x)] && at(clampX(x), clampY(y)));
      const down = (y, x, index) => across(x, y, index);
      const my = [Math.round(p.y0 + bh * 0.2), Math.round(p.y1 - bh * 0.2)];
      const mx = [Math.round(p.x0 + bw * 0.2), Math.round(p.x1 - bw * 0.2)];
      const cx = Math.round((p.x0 + p.x1) / 2);
      const cy = Math.round((p.y0 + p.y1) / 2);
      const sides = [edge(p.x0 - 7, cx, my, across), edge(p.y0 - 7, cy, mx, down), edge(p.x1 + 7, cx, my, across), edge(p.y1 + 7, cy, mx, down)];
      const sharp = (spans ? [sides[1], sides[3]] : sides).filter((s) => s.sharp > 0.5).length;
      if (sharp < (spans ? 2 : 3)) continue;
      const box = [spans ? p.x0 : sides[0].v, sides[1].v, spans ? p.x1 + 1 : sides[2].v + 1, sides[3].v + 1];
      // Walk just inside and just outside each clean shape: the one whose rim divides the colours is it.
      const rim = (point) => {
        let hit = 0;
        for (let k = 0; k < 96; k++) {
          const [x, y, ox, oy] = point(k / 96);
          const i = across(Math.round(x - ox * 2.5), Math.round(y - oy * 2.5));
          const o = across(Math.round(x + ox * 3), Math.round(y + oy * 3));
          hit += (i ? 0.5 : 0) + (o ? 0 : 0.5);
        }
        return hit / 96;
      };
      const [bx, by, ex, ey] = [box[0] - 0.5, box[1] - 0.5, box[2] - 0.5, box[3] - 0.5];
      const asRect = rim((t) => {
        const u = (t * 4) % 1;
        return [[bx + (ex - bx) * (u * 0.94 + 0.03), by, 0, -1], [ex, by + (ey - by) * (u * 0.94 + 0.03), 1, 0], [bx + (ex - bx) * (u * 0.94 + 0.03), ey, 0, 1], [bx, by + (ey - by) * (u * 0.94 + 0.03), -1, 0]][Math.floor(t * 4)];
      });
      const asRound = rim((t) => {
        const [c, s] = [Math.cos(t * 2 * Math.PI), Math.sin(t * 2 * Math.PI)];
        return [(bx + ex) / 2 + (c * (ex - bx)) / 2, (by + ey) / 2 + (s * (ey - by)) / 2, c, s];
      });
      const whole = [p.x0 - 0.5, p.y0 - 0.5, p.x1 + 0.5, p.y1 + 0.5];
      const tips = [[(whole[0] + whole[2]) / 2, whole[1]], [whole[2], (whole[1] + whole[3]) / 2], [(whole[0] + whole[2]) / 2, whole[3]], [whole[0], (whole[1] + whole[3]) / 2]];
      const asDiamond = fill > 0.62 ? 0 : rim((t) => {
        const k = Math.floor(t * 4);
        const u = ((t * 4) % 1) * 0.8 + 0.1;
        const [a, b] = [tips[k], tips[(k + 1) % 4]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, (b[1] - a[1]) / l, (a[0] - b[0]) / l];
      });
      const shape = asDiamond > 0.85 ? 'diamond' : Math.max(asRect, asRound) < 0.88 || fill < 0.7 ? 'free' : asRect >= asRound ? 'rect' : 'round';
      if (shape === 'diamond') whole.forEach((v, i) => (box[i] = v + 0.5));
      if (shape === 'free' && (sharp < 4 || fill < 0.8)) continue;
      found.push({ solid, n, fill, step, color, box, shape });
    }
  });
  // The rim of a label is its own colour group and would come back as the same label again.
  const same = (a, b) => {
    const cut = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    return cut / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - cut) > 0.6;
  };
  const out = [];
  for (const p of found.sort((a, b) => b.n - a.n)) if (out.length < 2 && !out.some((q) => same(p.box, q.box))) out.push(p);
  return out;
}

/** The frame around a paper label is often more distinct than the paper.
 * Find a connected rule, then measure its four sides independently. A wrap
 * can end at the silhouette, where only three of the rules are visible. */
function framed(L, mask, w, h, face, to, budget) {
  const [left, top, right, foot] = face;
  const width = right - left, height = foot - top;
  for (const limit of [72, 88, -48]) {
    const light = limit < 0;
    // A low rule can extend across the seam between the body and base.
    const raw = mask.map((m, i) => {
      const seam = i >= (foot - 3) * w && i < (foot + 24) * w && mask[i % w + (foot - 4) * w];
      return +((m || seam) && (light ? L[3 * i] > -limit : L[3 * i] < limit));
    });
    for (const p of pieces(raw, w, h).list) {
      const dx = p.x1 - p.x0, dy = p.y1 - p.y0;
      if (dx < width * 0.4 || dy < height * 0.23 || p.n > dx * dy * 0.32 || p.n < dx + dy) continue;
      if (p.y0 <= top + 6 || p.y1 >= foot + 22) continue;
      const side = (x, y, stride, n, d) => {
        const hits = [];
        for (let j = Math.floor(n * 0.15); j < n * 0.85; j++) {
          const i = y * w + x + j * stride;
          let a = 0, b = 0;
          while (a < 14 && !raw[i + a * d]) a++;
          b = a;
          while (b < a + 24 && raw[i + b * d]) b++;
          if (a < 14 && b < a + 24 && (light ? L[(i + (b + 1) * d) * 3] < 35 : L[(i + (b + 1) * d) * 3] > 83)) hits.push([a, b - a, i + ((a + b - 1) >> 1) * d]);
        }
        if (hits.length < n * 0.51) return null;
        const start = quantile(hits.map(([a]) => a), 0.5);
        const thick = quantile(hits.map(([, b]) => b), 0.5);
        if (hits.filter(([a, b]) => Math.abs(a - start) < 4 && Math.abs(b - thick) < 3).length < n * 0.47) return null;
        return { start, thick, hits };
      };
      const a = side(p.x0, p.y0, w, dy, 1), b = side(p.x1, p.y0, w, dy, -1);
      const c = side(p.x0, p.y0, 1, dx, w), d = side(p.x0, p.y1, 1, dx, -w);
      if (!c || !d || (!a && !b) || (!a && p.x0 > left + 5) || (!b && p.x1 < right - 6)) continue;
      const sides = [a, b, c, d].filter(Boolean);
      const thickness = quantile(sides.map((s) => s.thick), 0.5);
      if (sides.some((s) => Math.abs(s.thick - thickness) > Math.max(2, thickness / 4))) continue;
      const x0 = p.x0 + (a?.start ?? 0), y0 = p.y0 + c.start;
      const x1 = p.x1 + 1 - (b?.start ?? 0), y1 = p.y1 + 1 - d.start;
      const inset = thickness + 3;
      const box = [x0 + inset, y0 + inset, x1 - inset, y1 - inset];
      const pixel = (i) => [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]];
      const frame = medianLab(sides.flatMap((s) => s.hits.map(([, , i]) => pixel(i))));
      const inside = [];
      for (let y = box[1]; y < box[3]; y += 2) for (let x = box[0]; x < box[2]; x += 2) inside.push(pixel(y * w + x));
      if (inside.length < 100 || quantile(inside.map(([l]) => light ? 100 - l : l), 0.3) < 78) continue;
      const rect = (l, t, r, b) => linePath([[l, t], [r, t], [r, b], [l, b]], 0, ([x, y]) => to([x - 0.5, y - 0.5]));
      const art = [rect(x0, y0, x1, y1), rect(x0 + (a ? thickness : 0), y0 + thickness, x1 - (b ? thickness : 0), y1 - thickness)]
        .map((path, i) => ({ kind: 'panel', shape: 'rect', color: hexOf(i ? medianLab(inside) : frame), path, confidence: 0.9 }));
      const print = traceRegion(L, w, box, { split: !light, light });
      const paths = fitInks(print, to, budget - art[0].path.length - art[1].path.length);
      if (paths.length) return art.concat(paths);
    }
  }
}

/** Trace a reviewed region of print in the original pixel grid. Estimate
 * paper and ink from opposite ends of its tone range. Use local contrast
 * for hairlines, foil and words fading into a reflection. */
export function traceRegion(L, w, box, { light = false, split = false, floor = 5, local = false, silver = false } = {}) {
  const [x, y, r, b] = box;
  if (x < 1 || y < 1 || r >= w || b >= L.length / (3 * w) || x >= r || y >= b) throw new RangeError('Invalid print region');
  const W = r - x + 2, H = b - y + 2;
  const at = (i) => ((y - 1 + Math.floor(i / W)) * w + x - 1 + i % W) * 3;
  const sign = light ? 1 : -1;
  // Silver foil can reflect both light and dark along a single stem.
  // On a saturated background the loss of chroma survives both.
  const tone = Float32Array.from({ length: W * H }, (_, i) => {
    const k = at(i);
    return silver ? -Math.hypot(L[k + 1], L[k + 2]) : sign * L[k];
  });
  const paper = quantile([...tone], 0.12);
  const contrast = new Float32Array(tone.length);
  for (let j = 1; j < H - 1; j++)
    for (let i = j * W + 1; i < (j + 1) * W - 1; i++) {
      let base = paper;
      if (local) {
        const sample = [];
        for (let v = Math.max(1, j - 11); v <= Math.min(H - 2, j + 11); v += 2)
          for (let u = Math.max(1, i % W - 5); u <= Math.min(W - 2, i % W + 5); u += 2) sample.push(tone[v * W + u]);
        base = quantile(sample, 0.18);
      }
      contrast[i] = Math.max(0, tone[i] - base);
    }
  const peak = quantile([...contrast], 0.99);
  if (peak < floor) return [];
  const field = new Float32Array(tone.length);
  const colors = [[], []];
  for (let i = W; i < tone.length - W; i++) {
    if (contrast[i] < floor * 0.35) continue;
    let ridge = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) ridge = Math.max(ridge, contrast[i + v * W + u]);
    const level = Math.max(floor * 1.7, peak * (split ? 0.14 : local ? 0.22 : 0.49), Math.min(peak, ridge));
    // A fine diagonal shares its coverage across neighbours. Restore the
    // ridge before interpolating, without growing both sides of a heavy stem.
    const across = Math.min(...[1, W, W - 1, W + 1].map((d) => (contrast[i - d] + contrast[i + d]) / 2));
    field[i] = Math.min(1, (contrast[i] + Math.max(0, contrast[i] - across) * 0.19) / level);
    if (field[i] > 0.81) {
      const k = at(i);
      colors[+(split && ridge < peak * 0.46)].push([L[k], L[k + 1], L[k + 2]]);
    }
  }
  const layers = colors.map((c) => {
    const edge = quantile(c.map((p) => sign * p[0]), 0.45);
    return { color: c.length ? hexOf(medianLab(c.filter((p) => sign * p[0] >= edge))) : null, loops: [] };
  });
  const row = Array.from({ length: H }, (_, y) => quantile([...contrast.subarray(y * W, (y + 1) * W)], 0.94));
  for (const loop of contours(field, W, H, 4, true)) {
    let max = 0;
    for (const [u, v] of loop) {
      const k = Math.floor(v) * W + Math.floor(u);
      max = Math.max(max, contrast[k], contrast[k + 1], contrast[k + W], contrast[k + W + 1]);
    }
    if (loop.some(([u, v]) => u < 0.95 || v < 0.95 || u > W - 1.95 || v > H - 1.95)) continue;
    if (max < floor || (loop.length < 6 && max < peak * 0.22)) continue;
    const mid = Math.round(loop.reduce((a, p) => a + p[1], 0) / loop.length);
    const j = +(split && layers[1].color && Math.max(...row.slice(mid - 1, mid + 2)) < peak * 0.4);
    layers[j].loops.push(loop.map(([u, v]) => [x - 1 + u, y - 1 + v]));
  }
  return layers.filter((p) => p.color && p.loops.length);
}

/** Set a line transcribed during photo review. The font input is a glyph
 * table flattened from an OFL face at fit time. Only outlines and provenance
 * travel to the phone. Tracking is in ems. Boxes use photo edge coordinates. */
export function setLine(title, text, { font, license, weight, units, glyphs }, box, tracking = 0, vertical = false) {
  const words = (s) => ' ' + s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  if (!words(text).trim() || !words(title).includes(words(text)) || license !== 'OFL-1.1') throw new Error('Unconfirmed type');
  let pen = 0;
  const lines = [];
  for (const ch of text) {
    const glyph = glyphs[ch];
    if (!glyph) throw new Error('Missing glyph: ' + ch);
    for (const loop of glyph.loops) lines.push(loop.map(([x, y]) => [x + pen, y]));
    pen += glyph.width + tracking * units;
  }
  const points = lines.flat();
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  const l = Math.min(...xs), b = Math.min(...ys);
  const w = Math.max(...xs) - l, h = Math.max(...ys) - b;
  const [x0, y0, x1, y1] = box;
  const loops = lines.map((loop) => loop.map(([x, y]) => {
    const u = (x - l) / w, v = (y - b) / h;
    return [x0 + (vertical ? 1 - v : u) * (x1 - x0) - 0.5, y1 - (vertical ? u : v) * (y1 - y0) - 0.5];
  }));
  return { loops, source: { text, font, weight, license } };
}

/** Simplify a complete set together. Never throw away just the smaller
 * outlines to hit a byte limit: those are often the counters of capitals. */
export function fitInks(layers, to, budget, confidence = 0.85) {
  for (const [eps, step] of [[0.2, 0], [0.2, 1], [0.26, 2], [0.35, 2], [0.42, 3], [0.5, 3], [0.6, 3], [0.65, 4]]) {
    const art = layers.map(({ loops, color }) => ({ kind: 'ink', color, path: inkPath(loops, eps, to, step), confidence }));
    if (art.reduce((n, a) => n + a.path.length, 0) <= budget) return art.filter((p) => p.path);
  }
  return [];
}

/**
 * Traces one face. `to` maps picture pixels to units, `colors` is how many flat colours it may use
 * and `budget` how many characters of path.
 */
export function traceArt(L, mask, w, h, face, to, { colors = 4, budget = 9500, panels: wantPanels = true } = {}) {
  const area = mask.reduce((a, b) => a + b, 0);
  if (area < 200) return { art: [], ink: new Uint8Array(w * h), confidence: 0, dropped: 0 };
  const flat = coarseMedian(L, mask, w, h, 4, 4);
  const panels = wantPanels ? findPanels(L, flat, mask, w, h, face).slice(0, colors - 1) : [];
  const art = panels.map((p) => {
    const [x0, y0, x1, y1] = p.box;
    const oval = () => Array.from({ length: 48 }, (_, i) => [(x0 + x1 - 1) / 2 + ((x1 - x0) / 2) * Math.cos((i * Math.PI) / 24), (y0 + y1 - 1) / 2 + ((y1 - y0) / 2) * Math.sin((i * Math.PI) / 24)]);
    const loop = p.shape === 'diamond' ? [[(x0 + x1 - 1) / 2, y0 - 0.5], [x1 - 0.5, (y0 + y1 - 1) / 2], [(x0 + x1 - 1) / 2, y1 - 0.5], [x0 - 0.5, (y0 + y1 - 1) / 2]] : p.shape === 'round' ? oval() : p.shape === 'rect' ? [[x0 - 0.5, y0 - 0.5], [x1 - 0.5, y0 - 0.5], [x1 - 0.5, y1 - 0.5], [x0 - 0.5, y1 - 0.5]] : contours(p.solid, w, h)[0];
    return { kind: 'panel', shape: p.shape, color: hexOf(p.color), path: linePath(loop, p.shape === 'rect' || p.shape === 'diamond' ? 0 : p.shape === 'round' ? 0.15 : 0.8, to), confidence: Math.round(Math.min(1, p.step / 30) * p.fill * 100) / 100 };
  });
  // Judge each pixel against its own side of a label's edge, and leave the edge itself out.
  const read = panels.length ? Uint8Array.from(mask) : mask;
  for (const { box, solid, shape } of panels) {
    const [x0, y0, x1, y1] = box;
    const inside = shape === 'rect' ? (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1 : shape === 'round' ? (x, y) => ((x - (x0 + x1 - 1) / 2) / ((x1 - x0) / 2)) ** 2 + ((y - (y0 + y1 - 1) / 2) / ((y1 - y0) / 2)) ** 2 < 1 : (x, y) => solid[y * w + x] === 1;
    const own = new Uint8Array(w * h);
    for (let y = Math.max(0, y0 - 40); y < Math.min(h, y1 + 40); y++) for (let x = 0; x < w; x++) own[y * w + x] = inside(x, y) ? 1 : 0;
    const parts = [mask.map((v, i) => v & own[i]), mask.map((v, i) => v & (own[i] ^ 1))].map((m) => ({ m, flat: coarseMedian(L, m, w, h, 4, 4) }));
    for (let y = Math.max(1, y0 - 40); y < Math.min(h - 1, y1 + 40); y++)
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const from = parts[own[i] ? 0 : 1].flat;
        for (let q = 0; q < 3; q++) flat[i * 3 + q] = from[i * 3 + q];
        if (own[i] !== own[i - 2] || own[i] !== own[i + 2] || own[i] !== own[i - w] || own[i] !== own[i + w]) read[i] = 0;
      }
  }
  const off = new Float32Array(w * h);
  const sample = [];
  for (let i = 0; i < w * h; i++) {
    if (!read[i]) continue;
    off[i] = Math.hypot(L[i * 3] - flat[i * 3], L[i * 3 + 1] - flat[i * 3 + 1], L[i * 3 + 2] - flat[i * 3 + 2]);
    if (i % 5 === 0) sample.push(off[i]);
  }
  const T = Math.max(8, Math.min(20, quantile(sample, 0.5) * 4));
  const raw = Uint8Array.from(off, (v, i) => (read[i] && v > T ? 1 : 0));
  const seen = pieces(raw, w, h);
  const tone = new Float32Array((seen.list.length + 1) * 3);
  for (let i = 0; i < w * h; i++) if (seen.id[i]) for (let q = 0; q < 3; q++) tone[seen.id[i] * 3 + q] += L[i * 3 + q];
  for (const p of seen.list) p.color = [0, 1, 2].map((q) => tone[p.id * 3 + q] / p.n);
  const kept = keepPrint(seen.list, face);
  const ink = new Uint8Array(w * h);
  const good = new Set(kept.map((p) => p.id));
  // The rest of a word: letters in line with those that were sure, at a lower bar, outwards from them until
  // the line ends. What runs on above and below the line (the pump's tube, a streak of light) is not a letter.
  const low = Math.max(4.5, T * 0.55);
  const more = new Uint8Array(w * h);
  const tallFace = face[3] - face[1];
  const runs = new Uint16Array(w * h);
  for (let x = 0; x < w; x++)
    for (let y = 0; y < h; y++) {
      if (!(read[y * w + x] && off[y * w + x] > low)) continue;
      let e = y;
      while (e < h && read[e * w + x] && off[e * w + x] > low) e++;
      for (let q = y; q < e; q++) runs[q * w + x] = e - y;
      y = e;
    }
  let line = kept.filter((p) => p.y1 - p.y0 > 2 && p.y1 - p.y0 < tallFace * 0.2 && p.x1 - p.x0 < (p.y1 - p.y0) * 14);
  for (let round = 0; round < 8 && line.length; round++) {
    const band = new Uint8Array(w * h);
    for (const p of line) {
      const tall = p.y1 - p.y0 + 1;
      for (let y = Math.max(0, Math.round(p.y0 - tall * 0.08)); y <= Math.min(h - 1, p.y1 + tall * 0.08); y++) for (let x = Math.max(0, Math.round(p.x0 - tall * 1.2)); x <= Math.min(w - 1, p.x1 + tall * 1.2); x++) band[y * w + x] = Math.max(band[y * w + x], Math.min(255, tall));
    }
    const found = pieces(Uint8Array.from(band, (b, i) => (b && read[i] && off[i] > low && runs[i] < b * 1.7 && !good.has(seen.id[i]) && !more[i] ? 1 : 0)), w, h);
    const tall = new Uint8Array(found.list.length + 1);
    for (let i = 0; i < w * h; i++) if (found.id[i]) tall[found.id[i]] = Math.max(tall[found.id[i]], band[i]);
    const next = found.list.filter((p) => p.n > 3 && p.y1 - p.y0 + 1 > tall[p.id] * 0.3 && p.x1 - p.x0 < tall[p.id] * 9);
    const ok = new Set(next.map((p) => p.id));
    for (let i = 0; i < w * h; i++) if (ok.has(found.id[i])) more[i] = 1;
    line = next.filter((p) => p.y1 - p.y0 + 1 > tall[p.id] * 0.7);
  }
  const strong = [];
  for (let i = 0; i < w * h; i++)
    if (good.has(seen.id[i])) {
      ink[i] = 1;
      if (off[i] > T * 1.4) strong.push([L[i * 3], L[i * 3 + 1], L[i * 3 + 2]]);
    } else if (more[i]) ink[i] = 1;
  const groups = cluster(strong, Math.max(1, Math.min(2, colors - panels.length))).filter((g) => g.share > 0.08);
  let dropped = 0;
  if (groups.length) {
    // Thin strokes never reach their full colour in a small photo: take the strong end of each group.
    let near = groups.map((g) => {
      const mine = strong.filter((p) => groups.every((q) => q === g || dE(p, g.lab) <= dE(p, q.lab)));
      const light = quantile(mine.map((p) => p[0]), 0.5);
      const paper = medianLab(kept.slice(0, 60).map((p) => { const i = p.y0 * w + p.x0; return [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]]; }));
      const lights = mine.map((p) => p[0]);
      const [low, high] = [quantile(lights, 0.4), quantile(lights, 0.6)];
      const end = mine.filter((p) => (light < paper[0] ? p[0] <= low : p[0] >= high));
      return medianLab(end.length ? end : mine);
    });
    // A soft edge is a mix of ink and paper, not an ink of its own: two groups on one line from the paper are one.
    if (near.length > 1) {
      const at = kept.slice(0, 60).map((p) => (p.y0 * w + p.x0) * 3);
      const paper = medianLab(at.map((i) => [flat[i], flat[i + 1], flat[i + 2]]));
      const [a, b] = near.map((c) => c.map((v, q) => v - paper[q]));
      const [la, lb] = [Math.hypot(...a), Math.hypot(...b)];
      if (a.reduce((t, v, q) => t + v * b[q], 0) / (la * lb || 1) > 0.9) near = [la > lb ? near[0] : near[1]];
    }
    // One letter, one ink: the colour most of its strong pixels are nearest to.
    const letters = pieces(ink, w, h);
    const votes = letters.list.map(() => near.map(() => 0));
    const seat = new Map(letters.list.map((p, i) => [p.id, i]));
    for (let i = 0; i < w * h; i++) {
      if (!letters.id[i] || off[i] < T) continue;
      const p = [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]];
      const d = near.map((c) => dE(p, c));
      votes[seat.get(letters.id[i])][d.indexOf(Math.min(...d))] += off[i];
    }
    const inkOf = (i) => {
      const id = letters.id[i] || letters.id[i - 1] || letters.id[i + 1] || letters.id[i - w] || letters.id[i + w];
      const v = votes[seat.get(id)];
      return v.indexOf(Math.max(...v));
    };
    const loops = near.map((c, j) => {
      const field = new Float32Array(w * h);
      for (let y = Math.max(1, Math.min(...kept.map((p) => p.y0)) - 1); y < Math.min(h - 1, Math.max(...kept.map((p) => p.y1)) + 2); y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!(ink[i] || ink[i - 1] || ink[i + 1] || ink[i - w] || ink[i + w]) || !mask[i]) continue;
          const p = [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]];
          if (inkOf(i) !== j) continue;
          const f = [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]];
          const v = [c[0] - f[0], c[1] - f[1], c[2] - f[2]];
          field[i] = Math.max(0, Math.min(1, ((p[0] - f[0]) * v[0] + (p[1] - f[1]) * v[1] + (p[2] - f[2]) * v[2]) / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2 || 1)));
        }
      // A stroke thinner than a pixel never fills one: judge it against its own ridge, or it breaks up.
      const whole = Float32Array.from(field);
      for (let y = 2; y < h - 2; y++)
        for (let x = 2; x < w - 2; x++) {
          const i = y * w + x;
          if (!whole[i]) continue;
          let ridge = 0;
          for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (a * a + b * b < 6) ridge = Math.max(ridge, whole[i + b * w + a]);
          field[i] = Math.min(1, whole[i] / Math.max(0.3, Math.min(1, ridge)));
        }
      return { loops: contours(field, w, h, 5, true), color: hexOf(c) };
    });
    const confidence = quantile(strong.map((p) => Math.min(...near.map((c) => dE(p, c)))), 0.5) < 14 ? 0.85 : 0.5;
    const print = fitInks(loops, to, budget - art.reduce((a, p) => a + p.path.length, 0), confidence);
    if (print.length) art.push(...print);
    else dropped = loops.reduce((n, l) => n + l.loops.length, 0);
  }
  const bordered = wantPanels && colors >= 4 && framed(L, mask, w, h, face, to, budget);
  if (bordered) return { art: bordered, ink, flat, dropped: 0, confidence: 0.9 };
  const seenArea = seen.list.reduce((a, p) => a + p.n, 0);
  return { art, ink, flat, dropped, confidence: dropped ? 0 : seenArea ? kept.reduce((a, p) => a + p.n, 0) / seenArea : 1 };
}
