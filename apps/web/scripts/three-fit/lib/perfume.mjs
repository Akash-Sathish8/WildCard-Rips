/** One perfume photo to parts, footprint, glass, cap and print. */
import { alphaMask, dE, hexOf, labPlane, median, medianLab, quantile } from './image.mjs';
import { erode, traceArt } from './art.mjs';
import { contours, curvePath, parsePath, smoothLoop, UNITS } from './trace.mjs';
import { mirrorLine, PAD, rowSpans, sideView } from './view.mjs';

const r2 = (v) => Math.round(v * 100) / 100;
const guess = (value, confidence) => ({ value, confidence: r2(Math.max(0, Math.min(1, confidence))), by: 'script' });

/** Local peaks of a signal, strongest first, at least `gap` apart. */
export function peaks(s, gap, floor) {
  const order = [...s.keys()].filter((i) => s[i] >= floor).sort((a, b) => s[b] - s[a]);
  const out = [];
  for (const i of order) if (out.every((j) => Math.abs(i - j) >= gap)) out.push(i);
  return out;
}

/**
 * Where a bottle divides, from its row widths, how much of each row changes colour, and each row's colour.
 * Returns rows: top of collar (cap end), top of body, top of base (or null) and how sure the cut is.
 */
export function splitParts(width, change, color) {
  const h = width.length;
  const wide = Math.max(...width);
  const win = Math.max(3, Math.round(h * 0.012));
  const far = Math.max(5, Math.round(h * 0.04));
  const avg = (y0, y1) => {
    let s = 0;
    let n = 0;
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) [s, n] = [s + width[y], n + 1];
    return n ? s / n : 0;
  };
  const tone = (y0, y1) => medianLab(color.slice(Math.max(0, y0), Math.min(h, y1)));
  const step = new Float32Array(h);
  const score = new Float32Array(h);
  for (let y = 4; y < h - 4; y++) {
    step[y] = (avg(y + 1, y + 1 + win) - avg(y - win, y)) / wide;
    const s = Math.abs(step[y]) * 2 + Math.max(0, change[y] - 0.35) * 1.1;
    score[y] = s < 0.12 ? s : s + 0.5 * Math.min(1, dE(tone(y - far, y - 1), tone(y + 2, y + far)) / 35);
  }
  const at = peaks(score, Math.max(4, Math.round(h * 0.015)), 0.3).slice(0, 16);
  let best = null;
  let second = -1;
  for (const b of at) {
    if (b < h * 0.08 || b > h * 0.72) continue;
    const bodyW = quantile(Array.from(width.slice(b)), 0.6);
    if (bodyW < wide * 0.55) continue;
    for (const c of [b, ...at.filter((q) => q < b && b - q < h * 0.2 && b - q >= h * 0.012)]) {
      if (c < h * 0.05) continue;
      const capW = quantile(Array.from(width.slice(0, c)), 0.7);
      const neckW = c < b ? median(Array.from(width.slice(c, b))) : 0;
      let s = score[b] * 1.2 + (c < b ? score[c] * 0.55 - 0.05 : 0);
      s += Math.max(0, step[b]) * 0.8;
      // A full-width join above means the real shoulder is higher up.
      let inner = 0;
      for (let y = Math.round(h * 0.06); y < c - win * 2; y++) if (avg(y + win, y + far) > bodyW * 0.85) inner = Math.max(inner, step[y]);
      s -= inner * 2.2;
      if (step[b] < 0.03 && capW < bodyW * 0.8) s -= 0.7;
      if (c < b && neckW > capW * 1.05 && neckW > bodyW * 0.9) s -= 0.5;
      if (b > h * 0.6) s -= (b / h - 0.6) * 4;
      if (!best || s > best.s) {
        if (best && best.b !== b) second = best.s;
        best = { s, b, c };
      } else if (b !== best.b) second = Math.max(second, s);
    }
  }
  if (!best) return { collar: null, body: 0, base: null, confidence: 0.2 };
  let base = null;
  for (const y of at) if (y > best.b + (h - best.b) * 0.72 && y < h - Math.max(4, h * 0.012) && (change[y] > 0.6 || Math.abs(step[y]) > 0.06) && (base === null || score[y] > score[base])) base = y;
  return { collar: best.c < best.b ? best.c : null, body: best.b, base, confidence: Math.max(0.1, Math.min(1, 0.35 + best.s * 0.25 + Math.min(0.3, (best.s - second) * 0.5))) };
}

/** Row by row colours cut down to the few stops that carry the change: [thousandths from the top, colour]. */
export function stopsOf(rows, limit) {
  const have = rows.map((c, i) => [i, c]).filter(([, c]) => c);
  if (!have.length) return [[500, [50, 0, 0]]];
  const smooth = have.map(([i], k) => [i, medianLab(have.slice(Math.max(0, k - 1), k + 2).map(([, c]) => c))]);
  const last = smooth.length - 1;
  const cuts = new Set([0, last]);
  while (cuts.size < limit) {
    const at = [...cuts].sort((a, b) => a - b);
    let worst = 3;
    let where = -1;
    for (let q = 0; q + 1 < at.length; q++) {
      const [a, b] = [smooth[at[q]], smooth[at[q + 1]]];
      for (let k = at[q] + 1; k < at[q + 1]; k++) {
        const t = (smooth[k][0] - a[0]) / (b[0] - a[0]);
        const d = dE(smooth[k][1], a[1].map((v, z) => v + (b[1][z] - v) * t));
        if (d > worst) [worst, where] = [d, k];
      }
    }
    if (where < 0) break;
    cuts.add(where);
  }
  return [...cuts].sort((a, b) => a - b).map((k) => [Math.round(((smooth[k][0] + 0.5) / rows.length) * 1000), smooth[k][1]]);
}

/** The colour of a run of stops at t (thousandths). */
export function stopAt(stops, t) {
  let i = 0;
  while (i < stops.length - 1 && stops[i + 1][0] < t) i++;
  const [a, b] = [stops[i], stops[i + 1] ?? stops[i]];
  const u = b[0] > a[0] ? Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))) : 0;
  return a[1].map((v, q) => v + (b[1][q] - v) * u);
}

/** Flat colours down a part and how each strip across it differs (Lab). */
export function fillOf(L, use, spans, w, y0, y1, down, across, refine = false) {
  const rows = [];
  const h = y1 - y0;
  for (let y = y0; y < y1; y++) {
    const l = spans.l[y];
    const r = spans.r[y];
    const pts = [];
    if (l >= 0) for (let x = Math.round(l + (r - l) * 0.04); x < l + (r - l) * 0.96; x += 2) if (use[y * w + x]) pts.push([L[(y * w + x) * 3], L[(y * w + x) * 3 + 1], L[(y * w + x) * 3 + 2]]);
    rows.push(pts.length > Math.max(2, (r - l) * 0.08) ? medianLab(pts) : null);
  }
  const stops = stopsOf(rows, down);
  const side = Array.from({ length: across }, () => []);
  const bands = Math.max(1, Math.min(5, Math.round(h / 22)));
  const near = Array.from({ length: bands * across }, () => []);
  const samples = [];
  for (let y = y0; y < y1; y++) {
    const l = spans.l[y];
    const n = spans.r[y] - l;
    if (l < 0 || n < 4) continue;
    const base = stopAt(stops, ((y - y0 + 0.5) / h) * 1000);
    for (let x = l + 1; x < l + n - 1; x += 2)
      if (use[y * w + x]) {
        const o = (y * w + x) * 3;
        const strip = Math.min(across - 1, Math.floor(((x - l) / n) * across));
        const off = [0, 1, 2].map((q) => L[o + q] - base[q]);
        if (refine) samples.push([((x + 0.5 - l) / n) * across - 0.5, ((y - y0 + 0.5) / h) * bands - 0.5, off]);
        side[strip].push(off);
        near[Math.floor(((y - y0) / h) * bands) * across + strip].push(off);
      }
  }
  const strips = side.map((v) => (v.length ? medianLab(v).map(Math.round) : [0, 0, 0]));
  // Light falls differently on a shoulder and a foot: the same strips again, level by level.
  const levels = Array.from({ length: bands }, (_, b) => strips.map((all, i) => (near[b * across + i].length > 12 ? medianLab(near[b * across + i]).map(Math.round) : [...all])));
  if (refine) refineStrips(levels, samples);
  return { down: stops.map(([t, c]) => [t, hexOf(c)]), across: bands === 1 ? levels[0] : strips, ...(bands > 1 ? { levels } : {}) };
}

/** Fit the interpolated colour, especially where a narrow glass rim meets the liquid.
 * Each observation adjusts the four stops contributing to it. Limit the weight of
 * outliers so a metal glint or a missed letter cannot tint the entire strip. */
function refineStrips(levels, samples) {
  const n = levels[0].length;
  const cells = levels.flat();
  const pair = (x, end) => {
    const t = Math.min(end - 1, Math.max(0, x));
    return [Math.floor(t), Math.ceil(t), t % 1];
  };
  for (let pass = 0; pass < 10; pass++) {
    const sum = cells.map(() => [0, 0, 0, 0]);
    for (const [x, y, target] of samples) {
      const [a, b, u] = pair(x, n);
      const [c, d, v] = pair(y, levels.length);
      const ids = [c * n + a, c * n + b, d * n + a, d * n + b];
      const weights = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
      const error = target.map((t, k) => t - ids.reduce((s, i, j) => s + cells[i][k] * weights[j], 0));
      const scale = 1 / Math.max(2, Math.hypot(...error));
      for (let j = 0; j < 4; j++) {
        const out = sum[ids[j]];
        const w = scale * weights[j];
        for (let k = 0; k < 3; k++) out[k] += w * error[k];
        out[3] += w;
      }
    }
    cells.forEach((cell, i) => {
      const s = sum[i];
      for (let k = 0; k < 3; k++) cell[k] += s[k] / (s[3] + 0.5);
    });
  }
  for (const cell of cells) for (let k = 0; k < 3; k++) cell[k] = Math.round(cell[k]);
}

/** How far a strip differs from its row at t (0 top to 1 foot), u strips from the left. */
export function acrossAt(fill, t, u) {
  const sets = fill.levels ?? [fill.across];
  const v = Math.max(0, Math.min(sets.length - 1, t * sets.length - 0.5));
  const j = Math.floor(v);
  const i = Math.floor(u);
  const at = (row) => row[i].map((c, z) => c + ((row[i + 1] ?? row[i])[z] - c) * (u - i));
  const [a, b] = [at(sets[j]), at(sets[j + 1] ?? sets[j])];
  return a.map((c, z) => c + (b[z] - c) * (v - j));
}

/** The outline of rows a to b, smoothed harder until it is small. */
export function outlineOf(soft, w, h, a, b, first, last, to) {
  const field = new Float32Array(w * h);
  const from = first ? 0 : a;
  const end = last ? h : b;
  field.set(soft.subarray(from * w, end * w), from * w);
  // Rows cut at a join end exactly on it, not half a pixel in.
  if (!first) for (let x = 0; x < w; x++) field[(a - 1) * w + x] = soft[a * w + x] > 0.5 ? 0.4999 : 0;
  const loops = contours(field, w, h, 12).sort((p, q) => q.length - p.length);
  const big = loops.filter((l) => l.length > loops[0].length * 0.05);
  let path = '';
  for (const err of [0.45, 0.8, 1.3, 2]) {
    path = big.map((l) => curvePath(smoothLoop(l, err), to)).join('');
    if (path.length < 1800) break;
  }
  return path;
}

function capMaterial(px) {
  const c = medianLab(px);
  const spread = quantile(px.map((p) => p[0]), 0.92) - quantile(px.map((p) => p[0]), 0.08);
  const chroma = Math.hypot(c[1], c[2]);
  const hue = (Math.atan2(c[2], c[1]) * 180) / Math.PI;
  if (c[0] < 30 && chroma < 12) return guess('black plastic', 0.55 + (30 - c[0]) / 60 - (spread > 45 ? 0.25 : 0));
  if (chroma > 14 && hue > 55 && hue < 100 && c[0] > 42 && spread > 22) return guess('metal gold', 0.5 + Math.min(0.35, spread / 120));
  if (chroma > 12 && hue > 40 && hue < 85 && c[0] > 22 && c[0] < 65 && spread < 30) return guess('wood', 0.45);
  if (chroma < 8 && spread > 30) return guess('metal silver', 0.45 + Math.min(0.35, spread / 150));
  if (chroma < 8 && c[0] > 72) return guess('clear', 0.35);
  return guess('other', 0.5);
}

/** A coherent line across the lid, with quiet rows above and below it. */
export function lidSeam(L, { l, r }, w, top, foot) {
  const score = new Float32Array(foot);
  for (let y = top + 3; y < foot - 3; y++) {
    const d = [];
    for (let x = l[y] + 4; x < r[y] - 4; x++) {
      const i = (y * w + x) * 3;
      d.push(L[i + w * 3] - L[i - w * 3]);
    }
    if (d.length > w * 0.28) score[y] = Math.max(quantile(d, 0.3), -quantile(d, 0.7));
  }
  const at = peaks(score, 10, 1.8).filter((y) => y > top + (foot - top) * 0.12 && y < top + (foot - top) * 0.44);
  for (const y of at) {
    if (Math.abs(r[y - 5] - l[y - 5] - r[y + 5] + l[y + 5]) > w * 0.09) continue;
    if (score[y] > 3 * median(Array.from(score.slice(y - 12, y + 13)))) return y;
  }
  return null;
}

export function fitPerfume(img) {
  const { w, h } = img;
  const mask = alphaMask(img);
  const spans = rowSpans(mask, w, h);
  const top = PAD;
  const foot = h - PAD;
  const { axis, score: symmetry } = mirrorLine(spans);
  const L = labPlane(img);
  const at = (i) => [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]];
  const k = UNITS / (foot - top);
  const to = ([x, y]) => [(x + 0.5 - axis) * k, (foot - y - 0.5) * k];

  const width = [];
  const change = [];
  const color = [];
  for (let y = top; y < foot; y++) {
    const l = Math.max(0, spans.l[y]);
    const r = Math.max(l, spans.r[y]);
    width.push(r - l);
    let n = 0;
    let hit = 0;
    const row = [];
    for (let x = l + 2; x < r - 2; x++) {
      if (x % 3 === 0) row.push(at(y * w + x));
      if (y - 2 < top || y + 2 >= foot || !mask[(y - 2) * w + x] || !mask[(y + 2) * w + x]) continue;
      n++;
      const a = ((y - 2) * w + x) * 3;
      const b = ((y + 2) * w + x) * 3;
      if (Math.hypot(L[a] - L[b], L[a + 1] - L[b + 1], L[a + 2] - L[b + 2]) > 11) hit++;
    }
    change.push(n > 4 ? hit / n : 0);
    color.push(row.length ? medianLab(row) : (color[color.length - 1] ?? [50, 0, 0]));
  }
  const cut = splitParts(Float32Array.from(width), change, color);
  // A flush-fitting lid often has just a hairline shadow, too faint for a colour step.
  if (!cut.body && symmetry >= 0.97 && w < h * 0.7) {
    const seam = lidSeam(L, spans, w, top, foot);
    if (seam) Object.assign(cut, { body: seam - top, confidence: 0.65 });
  }

  // Mirrored bottles get one clean, mirrored outline; the rest keep theirs.
  const soft = new Float32Array(w * h);
  const mirror = symmetry > 0.965;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const own = img.d[(y * w + x) * 4 + 3] / 255;
      if (!mirror) soft[y * w + x] = own;
      else {
        const m = 2 * axis - 1 - x;
        soft[y * w + x] = (own + (m >= 0 && m < w ? img.d[(y * w + m) * 4 + 3] / 255 : 0)) / 2;
      }
    }
  const rows = [0, cut.collar, cut.body, cut.base, foot - top].map((v) => (v === null ? null : v + top));
  const bands = [['cap', rows[0], rows[1] ?? rows[2]], ['collar', rows[1], rows[2]], ['body', rows[2], rows[3] ?? rows[4]], ['base', rows[3], rows[4]]].filter(([, a, b]) => a !== null && b - a >= 2);

  const full = erode(mask, w, h, 2);
  const inkAll = new Uint8Array(w * h);
  const art = [];
  let printConfidence = 1;
  let flat = null;
  const shapes = new Map(bands.map(([kind, a, b]) => [kind, outlineOf(soft, w, h, a, b, a === top, b === foot, to)]));
  let left = 12400 - [...shapes.values()].reduce((s, p) => s + p.length, 0);
  for (const [kind, a, b] of [...bands].sort((p) => (p[0] === 'body' ? -1 : 1))) {
    if (kind === 'base' || b - a < 14) continue;
    const m = Uint8Array.from(full, (v, i) => (v && i >= (a + 3) * w && i < (b - 3) * w ? 1 : 0));
    const ls = Array.from(spans.l.slice(a, b)).filter((v) => v >= 0);
    const rs = Array.from(spans.r.slice(a, b)).filter((v) => v >= 0);
    const face = [quantile(ls, 0.25), a, quantile(rs, 0.75), b];
    const free = 4 - new Set(art.map((p) => p.color)).size;
    if (free < 1) continue;
    const got = traceArt(L, m, w, h, face, to, { colors: kind === 'body' ? free : 1, budget: kind === 'body' ? left - 700 : Math.min(left, 1500), panels: kind === 'body' });
    if (kind !== 'body' && got.confidence < 0.3) continue;
    for (const p of got.art) {
      art.push({ on: kind, ...p });
      left -= p.path.length;
    }
    got.ink.forEach((v, i) => v && (inkAll[i] = 1));
    if (kind === 'body') [printConfidence, flat] = [got.confidence, got.flat];
  }

  const panels = art.filter((p) => p.kind === 'panel');
  const use = Uint8Array.from(full, (v, i) => (v && !inkAll[i] ? 1 : 0));
  if (panels.length) for (const p of panels) blockOut(p.path, use, w, h, axis, foot, k);
  const parts = bands.map(([kind, a, b]) => {
    const path = shapes.get(kind);
    const px = [];
    for (let y = a + 1; y < b - 1; y++) for (let x = Math.max(0, spans.l[y] + 2); x < spans.r[y] - 2; x += 3) if (mask[y * w + x]) px.push(at(y * w + x));
    const part = { kind, path, top: Math.round((foot - a) * k), foot: Math.round((foot - b) * k), width: Math.round(Math.max(...width.slice(a - top, b - top)) * k), fill: fillOf(L, use, spans, w, a, b, kind === 'body' ? 24 : kind === 'cap' ? 14 : 9, 9, true) };
    if (kind === 'cap' || kind === 'collar') part.material = capMaterial(px);
    return part;
  });

  const body = parts.find((p) => p.kind === 'body');
  const cap = parts.find((p) => p.kind === 'cap');
  const collar = parts.find((p) => p.kind === 'collar');
  if (cap && !collar && cap.width < body.width * 0.3 && /metal/.test(cap.material.value)) cap.atomizer = guess(true, 0.4);
  if (collar) collar.atomizer = guess(collar.width < body.width * 0.45, 0.4);
  const bodyRows = [bands.find((b) => b[0] === 'body')].map(([, a, b]) => [a, b])[0];
  return {
    width: Math.round(Math.max(...width) * k),
    left: Math.round((Math.min(...Array.from(spans.l).filter((v) => v >= 0)) - axis) * k),
    symmetry: r2(symmetry),
    split: { confidence: r2(cut.confidence) },
    parts,
    footprint: footprintOf(spans, bodyRows, foot, width, top, body.fill),
    glass: glassOf(L, use, flat, spans, w, bodyRows, k, foot, body, parts, change, top),
    art,
    print: { confidence: r2(printConfidence) },
  };
}

function blockOut(path, use, w, h, axis, foot, k) {
  const n = path.match(/-?\d+/g).map(Number);
  let [x, y] = n;
  let [x0, x1, y0, y1] = [x, x, y, y];
  for (let i = 2; i < n.length; i += 2) {
    x += n[i];
    y += n[i + 1];
    [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  }
  // A band right round the bottle would leave nothing to sample, so its own rows stay.
  // A label's frame goes with it.
  const rim = Math.max(3, Math.round(((x1 - x0) / k) * 0.035));
  for (let v = Math.max(0, Math.floor(foot - y1 / k) - rim); v < Math.min(h, foot - y0 / k + rim); v++) for (let u = Math.max(0, Math.floor(axis + x0 / k) - rim); u < Math.min(w, axis + x1 / k + rim); u++) use[v * w + u] = 0;
}

function footprintOf(spans, [a, b], foot, width, top, fill) {
  const w = Math.max(...width.slice(a - top, b - top));
  const tall = (b - a) / w;
  const cut = (t) => width[Math.round(a - top + (b - a) * t)] / w;
  const straight = Math.min(cut(0.3), cut(0.5), cut(0.7), cut(0.85)) > 0.97;
  // How far the bottom edge bows: a round foot seen from slightly above curves, a flat one does not.
  const at = (t) => {
    const y = Math.round(foot - 1 - w * t);
    return (width[y - top] ?? 0) / w;
  };
  const bow = 1 - at(0.02);
  const s = fill.across.map((v) => v[0]);
  const mid = (s[3] + s[4] + s[5]) / 3;
  const roll = Math.abs((s[1] + s[7]) / 2 - mid) + Math.abs((s[2] + s[6]) / 2 - mid) * 0.5;
  let round = 0;
  round += tall > 2.2 ? 1.3 : tall > 1.6 ? 0.4 : -0.5;
  round += Math.min(1, bow * 3) + Math.min(0.8, roll / 18);
  if (straight) round -= 0.2;
  const curvy = cut(0.5) - Math.min(cut(0.12), cut(0.95)) > 0.12;
  if (!straight && curvy) return guess(tall < 1.1 ? 'oval' : 'round', 0.4);
  return round > 0.8 ? guess('round', 0.35 + Math.min(0.35, (round - 0.8) * 0.3)) : guess('rectangular', 0.4 + Math.min(0.35, (0.8 - round) * 0.3));
}

function glassOf(L, use, flat, spans, w, [a, b], k, foot, body, parts, change, top) {
  const tint = medianLab(body.fill.down.map(([, s]) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))));
  // Liquid: the strongest line in the upper body that crosses most of it and is lighter above.
  let liquid = null;
  for (let y = a + Math.round((b - a) * 0.05); y < a + (b - a) * 0.42; y++) {
    const c = change[y - top];
    if (c > 0.5 && (!liquid || c > liquid.c)) liquid = { y, c };
  }
  const rim = Math.abs((body.fill.across[0][0] + body.fill.across[8][0]) / 2 - body.fill.across[4][0]);
  let rough = 0;
  if (flat) {
    const v = [];
    for (let y = a + 4; y < b - 4; y += 3) for (let x = spans.l[y] + 4; x < spans.r[y] - 4; x += 3) if (use[y * w + x]) v.push(Math.abs(L[(y * w + x) * 3] - flat[(y * w + x) * 3]));
    rough = v.length ? quantile(v, 0.8) : 0;
  }
  const clear = 0.15 + (liquid ? 0.25 : 0) + Math.min(0.25, rim / 60) + (parts.some((p) => p.kind === 'base') ? 0.15 : 0) + Math.min(0.25, rough / 14);
  return {
    clear: guess(clear > 0.45, 0.4 + Math.abs(clear - 0.45)),
    tint: '#' + tint.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''),
    liquid: liquid ? { at: Math.round((foot - liquid.y) * k), confidence: r2(liquid.c * 0.6) } : null,
  };
}

/** Edges that run up the cap. Use the median signed difference to reject print and
 * short glints. Repeated ridges compress at the sides, so measure pitch near the middle. */
export function flutes(L, spans, w, a, b) {
  const left = Math.round(median(Array.from(spans.l.slice(a, b))));
  const right = Math.round(median(Array.from(spans.r.slice(a, b))));
  const width = right - left;
  const edges = [];
  for (let x = left + 3; x < right - 3; x++) {
    const d = [];
    for (let y = a + 2; y < b - 2; y += 2) {
      if (spans.l[y] + 2 >= x || spans.r[y] - 2 <= x) continue;
      const i = (y * w + x) * 3;
      d.push(L[i + 3] - L[i - 3]);
    }
    edges.push(d.length > (b - a) / 5 ? median(d) : 0);
  }
  const strong = peaks(edges.map(Math.abs), 4, 5);
  const mid = peaks(edges, 3, 3).filter((x) => x > width * 0.12 && x < width * 0.88).sort((p, q) => p - q);
  const gaps = mid.slice(1).map((x, i) => x - mid[i]);
  const pitch = gaps.length ? median(gaps) : 0;
  const regular = gaps.filter((d) => Math.abs(d - pitch) <= pitch * 0.32).length;
  return { edges: strong.length, ribs: regular >= Math.max(5, gaps.length * 0.58) ? Math.min(96, 4 * Math.round(Math.PI * width / pitch / 4)) : 0 };
}

/** Section families supported by the outline. All depths and hidden repeats are guesses. */
export function sculpt(item, img) {
  const { w, h } = img;
  const L = labPlane(img);
  const spans = rowSpans(alphaMask(img), w, h);
  const cap = item.parts.find((p) => p.kind === 'cap');
  const body = item.parts.find((p) => p.kind === 'body');
  const base = item.parts.find((p) => p.kind === 'base');
  if (!cap || !body || item.symmetry < 0.95 || item.flags.some((f) => f !== 'angled photo')) return;
  const y = (v) => Math.round(PAD + (h - 2 * PAD) * (1 - v / UNITS));
  const profile = (p) => (t) => {
    const j = y(p.top + (p.foot - p.top) * t);
    return (spans.r[j] - spans.l[j]) * UNITS / (h - 2 * PAD) / p.width;
  };
  const c = profile(cap);
  const b = profile(body);
  const material = cap.material.value;
  const height = cap.top - cap.foot;
  const aspect = cap.width / height;
  const edges = flutes(L, spans, w, y(cap.top), y(cap.foot));
  const relief = (value, params = {}) => ({ ...guess(value, 0.6), ...params });
  const faceted = (n, depth) => relief('cut', { n, depth });
  const cylinder = Math.min(c(0.15), c(0.5), c(0.85)) > 0.94;
  const stone = aspect > 1.65 && c(0.05) < 0.8 && c(0.5) > 0.9 && (material === 'clear' || c(0.95) < 0.7);
  if (stone && cap.width > body.width * 0.5) cap.relief = faceted(16, 0.64);
  else if (material.includes('metal') && c(0.05) < 0.45 && c(0.15) > 0.94 && cylinder && edges.edges > 7) {
    // Follow the crest column by column. A scanline across this folded lip can
    // contain two islands, so a single turned profile would fill the dip.
    const a = y(cap.top);
    const j = y(cap.top - height * 0.5);
    const mask = alphaMask(img);
    const crest = Array.from({ length: 29 }, (_, i) => {
      const x = spans.l[j] + 3 + Math.round((spans.r[j] - spans.l[j] - 7) * i / 28);
      let q = a;
      while (q < j && !mask[q * w + x]) q++;
      return r2((q - a) / (y(cap.foot) - a));
    });
    if (Math.max(...crest) < 0.18 && Math.max(...crest) - Math.min(...crest) > 0.05) cap.relief = relief('wave', { crest, depth: 0.69 });
  }
  else if (cylinder && edges.ribs && edges.edges >= 13) cap.relief = relief(aspect > 3 ? 'knurl' : 'ribs', { n: edges.ribs });
  else if (cylinder && aspect > 2.5 && material !== 'clear') cap.relief = relief('bar', { depth: r2(Math.max(0.29, 1.2 / aspect)) });
  else if (c(0.05) < 0.48 && c(0.25) > 0.66 && !item.flags.length && c(0.55) > 0.86 && c(0.9) > 0.85 && aspect > 0.85 && aspect < 1.6 && material === 'black plastic') cap.relief = relief('dome');
  else if (c(0.4) < 0.48 && c(0.95) > 0.8 && c(0.15) > 0.7 && aspect < 0.6) {
    const signal = [];
    for (let j = y(cap.top - height * 0.3); j < y(cap.foot) - 2; j++) {
      const d = [];
      for (let x = spans.l[j] + 4; x < spans.r[j] - 4; x++) d.push(L[(j * w + x) * 3] - L[((j + 2) * w + x) * 3]);
      signal.push(d.length ? median(d) : 0);
    }
    const n = peaks(signal, 3, 2).length;
    if (n >= 6) cap.relief = relief('rings', { n, to: 0.7 });
  } else if (material === 'clear' && edges.edges >= 3 && aspect > 0.7 && c(0.6) > 0.9) cap.relief = faceted(12, 0.86);
  else if (material.includes('metal') && edges.edges >= 7 && aspect > 0.8 && c(0.5) > 0.97) cap.relief = faceted(16, 0.87);

  if (cap.relief?.value === 'ribs' && aspect > 2 && item.footprint.value === 'rectangular') cap.relief.depth = r2(Math.max(0.3, 1.1 / aspect));
  const collar = item.parts.find((p) => p.kind === 'collar');
  if (collar && body.width < 610 && height > 560 && height < 860 && cap.width > body.width * 0.91 && c(0.5) < 0.93 && c(0.8) > c(0.5) + 0.075 && Math.abs(c(0.5) - c(0.18)) < 0.04) {
    // Travel atomizer. Only the narrower button above the step moves. The
    // wider ferrule and the exposed glass under it stay on the vial.
    let at = y(cap.top - height / 2);
    while (at < y(cap.foot) && spans.r[at] - spans.l[at] < (w - 2 * PAD) * 0.93) at++;
    if (at < y(cap.foot) - 6) {
      cap.foot = collar.top = Math.round(UNITS * (1 - (at - PAD) / (h - 2 * PAD)));
      const inner = erode(alphaMask(img), w, h, 2);
      for (const p of [cap, collar]) p.fill = fillOf(L, inner, spans, w, y(p.top), y(p.foot), 8, 9);
      collar.material = cap.material;
      cap.atomizer = guess(true, 0.82);
      cap.width = Math.round((spans.r[at - 4] - spans.l[at - 4]) * UNITS / (h - 2 * PAD));
      directOutline(item, img);
      return;
    }
  }
  if (collar && material === 'black plastic' && collar.material.value === material && collar.width > cap.width * 1.25 && collar.width < cap.width * 1.65 && c(0.95) < 0.86 && c(0.5) > 0.98) {
    const width = profile(collar);
    if (width(0.55) > width(0.1) + 0.12 && width(0.65) > width(0.95) + 0.07) collar.relief = relief('knurl', { n: 12 });
  }
  if (item.footprint.value === 'round' && cylinder && material === 'black plastic' && aspect > 1.8 && cap.width > body.width * 0.97 && collar && profile(collar)(0.5) * collar.width < cap.width * 0.36) {
    // The two faces meet in a vertical arris down the middle of a broad overhanging lid.
    const votes = [];
    for (let j = y(cap.top) + 6; j < y(cap.foot) - 6; j++) {
      const i = (j * w + Math.floor(w / 2)) * 3;
      const step = Math.round(w * 0.075) * 3;
      votes.push(L[i + step] - L[i - step]);
    }
    if (votes.length && Math.abs(median(votes)) > 5) cap.relief = faceted(6, 0.95);
  }
  if (!base && collar?.relief?.value === 'knurl' && item.glass.clear.value && item.footprint.value === 'rectangular') {
    // Find rows of cut glass from the repeated notches along the shoulders and sides.
    const valleys = [];
    for (let j = 12; j <= 90; j++) {
      const v = b(j / 100);
      if (v < 0.97 && v + 0.019 < Math.min(b((j - 5) / 100), b((j + 5) / 100)) && j - (valleys.at(-1) ?? 0) > 7) valleys.push(j);
    }
    if (valleys.length >= 4) {
      const pitch = median(valleys.slice(1).map((j, i) => j - valleys[i]));
      if (pitch >= 10 && pitch <= 18) {
        body.relief = relief('studs', { n: Math.round(88 / pitch), depth: 0.56, from: 0.02, to: 0.9 });
      }
    }
  }
  if (collar && material.startsWith('metal') && cap.path.includes('ZM') && !item.art.some((a) => a.on === 'cap')) {
    // A central clear opening large enough for a finger. The solid seat ends just
    // below the top of the plug visible through that opening.
    const [, ...holes] = parsePath(cap.path);
    const hole = holes.sort((a, b) => b.length - a.length)[0];
    const xs = hole.map(([x]) => x);
    const ys = hole.map(([, v]) => v);
    const plug = Math.max(...hole.filter(([x]) => Math.abs(x) < cap.width * 0.15).map(([, v]) => v).filter((v) => v < cap.foot + height / 2));
    const roundEye = Math.min(...ys) < cap.foot + height * 0.12 && Math.max(...ys) - Math.min(...ys) > height * 0.76;
    if (roundEye && collar.top - collar.foot < 100 && Math.min(...xs) < -cap.width * 0.32 && Math.max(...xs) > cap.width * 0.32) {
      // A full eye on a narrow stem. Follow that stem down to the shoulder,
      // leaving room in the stopper for the sprayer.
      let j = y(body.top) + 6;
      while (j < y(body.top * 0.65) && spans.r[j] - spans.l[j] < w * 0.6) j++;
      const shoulder = Math.round(UNITS * (1 - (j - PAD) / (h - 2 * PAD)));
      if (body.top - shoulder > 320 && j < y(body.top * 0.65)) {
        const width = Math.round((spans.r[j - 10] - spans.l[j - 10]) * UNITS / (h - 2 * PAD));
        const half = Math.round(width / 2);
        cap.top = cap.foot + 30;
        cap.foot = collar.top = shoulder + 70;
        collar.foot = body.top = shoulder;
        directOutline(item, img);
        // The silver band has moved off the glass. Re-sample the two new visible ranges.
        const inner = erode(alphaMask(img), w, h, 2);
        cap.fill = fillOf(L, inner, spans, w, y(cap.top), y(cap.foot), 10, 9);
        body.fill = fillOf(L, inner, spans, w, y(body.top), y(body.foot), 16, 9);
        cap.ornament = { ...guess('eye', 0.78), width: cap.width, height: UNITS - cap.top, color: material.slice(6) };
        cap.path = `M-${half} ${cap.foot}l${half * 2} 0 0 ${cap.top - cap.foot} -${half * 2} 0Z`;
        delete cap.relief;
      }
    } else if (Math.min(...xs) < -cap.width * 0.25 && Math.max(...xs) > cap.width * 0.25 && Math.max(...ys) - Math.min(...ys) > height / 2 && plug > cap.foot + 170) {
      cap.ornament = { ...guess('loop', 0.85), width: cap.width, height: Math.round(UNITS - plug), color: material.slice(6) };
      cap.top = Math.round(plug);
      const half = Math.round(cap.width * 0.36);
      cap.path = `M-${half} ${cap.foot}l${half * 2} 0 0 ${cap.top - cap.foot} -${half * 2} 0Z`;
      delete cap.relief;
    }
  }
  if (collar && collar.material.value === 'clear' && collar.width > cap.width * 1.22 && b(0.1) > 0.76 && b(0.1) < 0.96 && c(0.5) > 0.88) {
    // Ribbon projects beyond both sides of a clear lid, then narrows again above the shoulders.
    const band = Array.from({ length: Math.round((h - 4) * 0.11) }, (_, j) => y(collar.top) + j);
    const span = (j) => spans.r[j] - spans.l[j];
    const peak = band.sort((a, b) => span(b) - span(a))[0];
    if (peak && span(peak) > (w - 4) * 0.87 && span(peak + 12) < span(peak) && span(peak + 22) < span(peak)) {
      const width = Math.round(span(peak) * UNITS / (h - 4));
      const points = [];
      for (let j = peak; j < peak + 24; j += 2)
        for (let x = spans.l[j] + 6; x < spans.r[j] - 6; x += 2) points.push(Array.from(L.slice((j * w + x) * 3, (j * w + x) * 3 + 3)));
      const half = Math.round(cap.width * 0.44);
      collar.path = `M-${half} ${collar.foot}l${half * 2} 0 0 ${collar.top - collar.foot} -${half * 2} 0Z`;
      collar.width = half * 2;
      collar.ornament = { ...guess('bow', 0.55), width, height: Math.round(width * 0.29), color: hexOf(medianLab(points)) };
    }
  }
  if (collar && !collar.ornament && cap.width > body.width * 0.77 && collar.top - collar.foot > 120) {
    const neck = Math.round(profile(collar)(0.55) * collar.width);
    if (neck > 150 && neck < cap.width * 0.48) collar.ornament = { ...guess('socket', 0.85), width: neck };
  }
  if (item.footprint.value === 'oval' && cap.width > body.width * 0.9 && c(0.15) < 0.8 && c(0.9) > 0.94) {
    cap.relief = relief('dome', { depth: 0.56 });
    body.relief = relief('oval', { depth: 0.56 });
  }
  if (item.footprint.value === 'other') {
    // A tapered prism, a clipped shoulder and foot, or a pendant with a clear stopper.
    // Avoid figurines, asymmetric crowns and compound outlines.
    const column = base && collar && cylinder && material === 'metal silver' && cap.width < 0.55 * body.width && b(0.1) > 0.94 && b(0.9) > 0.94 && profile(base)(0.9) < 0.85 && edges.edges >= 2;
    const diamond = collar && material === 'metal gold' && collar.material.value === material && b(0.22) > 0.96 && b(0.05) < 0.8 && b(0.9) < 0.62 && b(0.95) > 0.4;
    const taper = c(0.15) < 0.8 && c(0.75) > c(0.15) + 0.12 && b(0.8) > b(0.2) + 0.1 && aspect < 1.2;
    const bevel = b(0.05) < 0.7 && b(0.4) > 0.98 && b(0.6) > 0.98 && b(0.95) < 0.7;
    const flare = material === 'clear' && c(0.5) > 0.92 && b(0.05) > 0.45 && b(0.05) < 0.7 && b(0.85) > 0.96;
    const stepped = material === 'clear' && cap.relief && b(0.2) > 0.94 && b(0.5) > 0.98 && b(0.95) < 0.8 && body.width < 2000;
    const slope = material === 'metal silver' && c(0.5) > 0.82 && b(0.1) > 0.8 && b(0.1) < 0.87 && b(0.9) > 0.97 && base;
    const pentagon = c(0.15) < 0.38 && c(0.95) > 0.9 && b(0.05) < 0.7 && b(0.25) > 0.96 && b(0.95) > 0.78;
    if (item.footprint.confidence > 0.65 || (!column && !diamond && !taper && !bevel && !flare && !stepped && !slope && !pentagon)) return;
    item.footprint = { ...guess(bevel ? 'oval' : 'rectangular', 0.58), script: 'other' };
    body.relief = faceted(bevel || taper || diamond ? 8 : 12, bevel ? 0.83 : 0.65);
    if (column) body.relief = relief('prism', { depth: 0.53, yaw: 0 });
    if (diamond) collar.relief = body.relief;
    if (base) base.relief = body.relief;
    if (taper || slope) cap.relief = faceted(8, 0.65);
    if (taper && collar) collar.relief = faceted(8, 0.65);
  } else if (stone && cap.relief && item.footprint.value === 'rectangular' && item.glass.clear.value && b(0.45) > 0.96 && b(0.95) < 0.88 && b(0.05) < 0.8) {
    body.relief = faceted(12, 0.72);
    if (base) base.relief = body.relief;
  }
  if (item.flags.includes('angled photo') && item.footprint.value === 'rectangular') {
    const depth = r2(Math.min(0.82, Math.max(0.4, 1050 / body.width)));
    const face = sideView(L, spans, w, y(body.top), y(body.foot), depth);
    const lid = sideView(L, spans, w, y(cap.top), y(cap.foot), 0.8);
    if (!face || face.side < 0.1 || Math.abs(face.yaw) > 0.74 || b(0.5) < 0.94) return;
    body.relief = relief('prism', { yaw: face.yaw, depth });
    if (base) base.relief = body.relief;
    if (lid && Math.sign(lid.yaw) === Math.sign(face.yaw) && cylinder && lid.side > 0.25 * Math.abs(Math.tan(face.yaw))) cap.relief = relief('prism', { yaw: face.yaw, depth: r2(Math.min(1, lid.side / (1 - lid.side) / Math.abs(Math.tan(face.yaw)))) });
    item.flags = item.flags.filter((f) => f !== 'angled photo');
  }
}

/** Preserve small asymmetries in thin sprayers. Twin half-alpha edges averaged
 * together can erase a whole column on either side. Retain the original print axis. */
export function directOutline(item, img) {
  const { w, h } = img;
  const k = UNITS / (h - 2 * PAD);
  const axis = PAD - item.left / k;
  const soft = Float32Array.from({ length: w * h }, (_, i) => img.d[i * 4 + 3] / 255);
  const to = ([x, y]) => [(x + 0.5 - axis) * k, (h - PAD - y - 0.5) * k];
  const at = (y) => h - PAD - Math.round(y / k);
  for (const p of item.parts) p.path = outlineOf(soft, w, h, at(p.top), at(p.foot), p.top === UNITS, !p.foot, to);
}
