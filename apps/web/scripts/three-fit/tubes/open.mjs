import { alphaMask, bbox, hexOf, labPlane, median, medianLab, pieces, quantile } from '../lib/image.mjs';
import { apply, lean, mirrorLine, PAD, rowSpans } from '../lib/view.mjs';
import { fillOf } from '../lib/perfume.mjs';
import { erode } from '../lib/art.mjs';
import { UNITS, contours, linePath } from '../lib/trace.mjs';
const { round, sin, cos, PI } = Math;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// The source coordinate system is never rotated for comparison. Work in each
// piece's own frame and retain the inverse transform of its base on the photo.
export function upright(src) {
  const mask = alphaMask(src);
  const { w, h } = src;
  const [l, t, r, b] = bbox(mask, w, h);
  let x = 0, y = 0, xy = 0, xx = 0, yy = 0, count = 0;
  for (let i = 0; i < mask.length; i++)
    if (mask[i]) {
      const u = i % w, v = Math.floor(i / w);
      x += u;
      y += v;
      xy += u * v;
      xx += u * u;
      yy += v * v;
      count++;
    }
  const principal = -.5 * Math.atan2(2 * (xy - x * y / count), yy - xx + (x * x - y * y) / count);
  const angles = [0, principal];
  if (b - t > (r - l) * 1.2 || Math.abs(principal) < 1.2) {
    angles.push(lean(mask, w, h, false) * PI / 180);
  }
  const m = Math.ceil(Math.hypot(w, h) / 2);
  const keep = [0, w];
  const fit = angle => {
    const turn = angle * 180 / PI;
    let box = angle ? [-m, -m, w + m, h + m] : [0, 0, w, h];
    if (angle) {
      const raw = apply(src, { keep, turn, box });
      box = bbox(alphaMask(raw), raw.w, raw.h).map(n => n - m);
    }
    else
      box = [l, t, r, b];
    const image = apply(src, { keep, turn, box }, PAD);
    const spans = rowSpans(alphaMask(image), image.w, image.h);
    const { axis, score } = mirrorLine(spans);
    const u = box[0] + axis - PAD - w / 2, v = box[3] - h / 2;
    const width = range(image.h - 2 * PAD, i => spans.r[i + PAD] - spans.l[i + PAD]);
    return { image, spans, width, axis, score, angle, x: w / 2 + u * cos(angle) - v * sin(angle), y: h / 2 - u * sin(angle) - v * cos(angle) };
  };
  const base = fit(r - l > (b - t) * 1.5 ? principal : 0);
  if (base.score > .997) return base;
  let best = base;
  for (const angle of angles.slice(1)) {
    if (Math.abs(angle) < .002) continue;
    const candidate = fit(angle);
    if (candidate.score > best.score + .001)
      best = candidate;
  }

  // On a narrow barrel a fraction of a degree affects both edges. Refine
  // around the robust line rather than mistaking a wider end for a tilt.
  if (best.score < .965 && r - l < (b - t) * .35) {
    const theta = best.angle;
    for (let j = -5; j <= 5; j++) {
      const candidate = fit(theta + j * .0016);
      if (candidate.score > best.score)
        best = candidate;
    }
  }
  return best;
}

function isolate(src, id, n) {
  const d = src.d.slice();
  for (let i = 0; i < id.length; i++)
    if (id[i] !== n)
      d[4 * i + 3] = 0;
  return { ...src, d };
}
// A pair of cylindrical parts sometimes touches along a vertical edge.
// Look for two persistent vertical runs above the shared section.
export function separate(src, tube) {
  const { w, h } = src;
  const mask = alphaMask(src);
  const { list, id } = pieces(mask, w, h);
  const large = list.filter(p => p.n > 100).sort((a, b) => b.n - a.n);
  if (large.length === 2 && large[1].n > large[0].n * .09) return large.map(p => isolate(src, id, p.id));
  if (large.length === 1 && tube === 'dropper') {
    // A pipette resting on a neck has a long diagonal boundary interrupted
    // by the rim. Track the gap between the separate runs below the rim.
    const spans = rowSpans(mask, w, h);
    const cx = median(range(round(h * .35), i => (spans.l[h - 15 - i] + spans.r[h - 15 - i]) / 2));
    const gaps = [];
    for (let y = round(h * .16); y < h * .6; y++) {
      if (!mask[y * w + round(cx)]) continue;
      let left = round(cx);
      while (left > 0 && mask[y * w + left - 1])
        left--;
      if (left > spans.l[y] + w * .09 && left > cx - w * .29)
        gaps.push([y, left]);
    }
    if (gaps.length > h * .11) {
      const neck = median(gaps.slice(0, round(h * .12)).map(p => p[1]));
      const first = gaps.find(([y, x]) => x <= neck + 5 && spans.r[y] - x > w * .16)?.[0];
      if (!first) return [];
      const edges = new Map(gaps);
      const labels = mask.map((v, i) => {
        const y = Math.floor(i / w), x = i % w;
        if (y < first) return 1;
        if (y > gaps.at(-1)[0]) return 2;
        const left = edges.get(y) ?? neck;
        return x < left ? 1 : 2;
      });
      return [1, 2].map(n => isolate(src, labels, n));
    }
  }
  if (large.length !== 1 || w / h < .18 || w / h > .55) return [];
  const columns = range(w, x => range(h, y => mask[y * w + x]).reduce((a, b) => a + b, 0));
  let best;
  for (let x = round(w * .32); x < w * .68; x++) {
    if (columns[x] > .68 * h) continue;
    if (Math.max(...columns.slice(0, x)) < h * .73 || Math.max(...columns.slice(x)) < h * .73) continue;
    const sides = [[0, x], [x, w]].map(([a, b]) => mirrorLine(rowSpans(mask, w, h, a, b)).score);
    const score = Math.min(...sides);
    if (score > .947 && (!best || score > best.score))
      best = { x, score };
  }
  if (!best && tube === 'mascara') {
    // Fit the exposed shaft independently when the cap touches the bottle.
    const runs = [];
    for (let y = 0; y < h; y++) {
      let a = 0;
      while (a < w && !mask[y * w + a])
        a++;
      let b = a;
      while (b < w && mask[y * w + b])
        b++;
      let c = b;
      while (c < w && !mask[y * w + c])
        c++;
      if (c < w && b - a < w * .25 && c > w * .35)
        runs.push(c);
    }
    if (runs.length > h * .18)
      best = { x: median(runs) };
  }
  if (!best) return [];
  const labels = mask.map((v, i) => i % w < best.x ? 1 : 2);
  return [1, 2].map(n => isolate(src, labels, n));
}

function transition(width, start, end, direction) {
  let best = { at: 0, change: 0 };
  for (let y = round(start * width.length); y < end * width.length; y++) {
    const change = direction * (median(width.slice(y, y + 5)) - median(width.slice(y - 5, y)));
    if (change > best.change)
      best = { at: y, change };
  }
  if (best.at) {
    const mid = (width[best.at - 4] + width[best.at + 4]) / 2;
    while (best.at > 3 && (width[best.at - 1] - mid) * direction > 0)
      best.at--;
    while (best.at < width.length - 1 && (width[best.at] - mid) * direction < 0)
      best.at++;
  }
  return best;
}

function sample(p, start, end) {
  const { image, spans } = p;
  const L = labPlane(image), colors = [];
  for (let y = PAD + round(start); y < PAD + round(end); y++) {
    const a = spans.l[y], b = spans.r[y];
    for (let x = round(a + .18 * (b - a)); x < b - .18 * (b - a); x++) {
      const i = (y * image.w + x) * 3;
      colors.push([L[i], L[i + 1], L[i + 2]]);
    }
  }
  return hexOf(medianLab(colors));
}
// Keep the local axis offsets at shoulders and very slim tips. A symmetric
// profile alone loses a full pixel on a pencil that is 24 pixels wide.
function profile(piece, k, wand) {
  const { width, axis, spans } = piece, n = width.length;
  const radii = [], centers = [];
  for (let i = 0; i < n; i++) {
    const l = median([...spans.l.slice(PAD + Math.max(0, i - 1), PAD + Math.min(n, i + 2))]);
    const r = median([...spans.r.slice(PAD + Math.max(0, i - 1), PAD + Math.min(n, i + 2))]);
    radii.push(Math.max(1, (r - l + width[i] % 1) / 2));
    centers.push((r + l) / 2 - axis);
  }
  const points = new Set([0, n - 1]);
  // Dense teeth can consume every simplification point. Reserve samples on
  // the stem to preserve its length and its change in width at the ferrule.
  if (wand) {
    const { flip, handle } = wand;
    const length = flip ? handle : n - handle;
    for (let fraction = .06; fraction < .64; fraction += .045)
      points.add(round(handle + (flip ? -1 : 1) * length * fraction));
  }
  for (let iteration = 0; iteration < 62; iteration++) {
    const sorted = [...points].sort((a, b) => a - b);
    let worst = .48, index;
    for (let j = 1; j < sorted.length; j++) {
      const a = sorted[j - 1], b = sorted[j];
      for (let i = a + 1; i < b; i++) {
        const err = arr => Math.abs(arr[i] - arr[a] - (arr[b] - arr[a]) * (i - a) / (b - a));
        const value = err(radii) + err(centers);
        if (value > worst) {
          worst = value;
          index = i;
        }
      }
    }
    if (index === undefined) break;
    points.add(index);
  }
  const indices = [...points].sort((a, b) => b - a);
  return {
    outline: indices.flatMap(i => [round((n - i - (i === 0 ? 0 : i === n - 1 ? 1 : .5)) * k), round(radii[i] * k)]),
    centers: indices.map(i => round(centers[i] * k)),
  };
}
// A forked brow pen has repeated narrow runs that merge into one ferrule.
// Measure each tip independently so the gaps remain open when turning it.
function forkedTip(p, k) {
  const { image, axis, width } = p;
  const mask = alphaMask(image);
  const rows = range(round(width.length * .1), y => {
    const runs = [];
    for (let x = 0; x < image.w; x++) {
      if (!mask[(y + PAD) * image.w + x]) continue;
      const left = x;
      while (mask[(y + PAD) * image.w + x + 1])
        x++;
      runs.push({ x: (x + 1 + left) * .5 - axis, r: (x + 1 - left) * .5 });
    }
    return runs;
  });
  const fork = rows.filter(r => r.length === 3);
  if (fork.length < width.length * .018)
    return;
  const end = rows.lastIndexOf(fork.at(-1)) + 1;
  if (end >= rows.length || rows[end].length !== 1)
    return;
  const points = range(3, i => {
    const x = median(fork.map(r => r[i].x)), radius = quantile(fork.map(r => r[i].r), .75);
    const first = rows.findIndex(r => r.some(run => Math.abs(run.x - x) < radius + 1));
    return { x: round(x * k), radius: round(radius * k), length: round((end - first) * k) };
  });
  if (points.some((p, i) => i && p.x - p.radius <= points[i - 1].x + points[i - 1].radius))
    return;
  return { base: round((width.length - end) * k), points };
}

export function fitOpen(item, img, lettering) {
  const { tube } = item;
  const pencil = tube === 'pencil', stick = tube === 'stick' || tube === 'lipstick';
  const wand = ['mascara', 'gloss', 'dropper'].includes(tube);
  const bottom = tube === 'tube';
  if (!pencil && !stick && !wand && !bottom && tube !== 'actuator') return null;
  const k = UNITS / img.h;
  let body, lid, joint, handle, flip = false;
  if (pencil || stick) {
    if (!item.flags.length) return null;
    body = upright(img);
    const width = body.width, n = width.length, dia = median(width);
    if (dia / n > (pencil ? .145 : .42) || body.image.w > dia * 2.1 || n < img.h * .85 || body.score < .95) return null;
    if (pencil) {
      if (median(width.slice(0, 8)) > dia * .8) return null;
      joint = width.findIndex((v, i) => i > 6 && v >= dia * .94);
      if (joint < 0 || joint > n * .42) return null;
    }
    else {
      const step = transition(width, .045, .39, 1);
      // A stick may be almost flush with the sleeve. Find the first stable
      // chromatic step across the central third of the bullet.
      const { image, axis } = body, L = labPlane(image);
      const line = y => medianLab(range(11, i => {
        const p = ((PAD + y) * image.w + round(axis + dia * (i - 5) * .035)) * 3;
        return [L[p], L[p + 1], L[p + 2]];
      }));
      const edge = range(round(n * .22), i => i + round(n * .052)).map(y => {
        const a = line(y - 3), b = line(y + 3);
        return { at: y, change: Math.hypot(...a.map((v, i) => v - b[i])) };
      }).sort((a, b) => b.change - a.change)[0];
      if (edge.change > 17 && width[edge.at - 4] > dia * .46) {
        step.at = edge.at;
        step.change = dia * .1;
      }
      if (step.change < dia * .06 || width[step.at - 4] < dia * .4) return null;
      joint = step.at;
    }
  }
  else {
    const pair = separate(img, tube);
    if (!pair.length) return null;
    const parts = pair.map(upright);
    if (wand) {
      const narrow = p => quantile(p.width, .25) / quantile(p.width, .92);
      parts.sort((a, b) => narrow(b) - narrow(a));
      [body, lid] = parts;
      const n = lid.width.length;
      flip = median(lid.width.slice(0, round(n * .15))) < median(lid.width.slice(-round(n * .15)));
      const neck = transition(body.width, .025, .37, 1);
      const seam = transition(lid.width, .12, .86, flip ? 1 : -1);
      if (neck.change < median(body.width) * .105 || seam.change < quantile(lid.width, .9) * .2) return null;
      joint = neck.at;
      handle = seam.at;
    }
    else {
      [body, lid] = parts.sort((a, b) => b.width.length - a.width.length);
      if (lid.width.length > body.width.length * .62) return null;
      const step = transition(body.width, bottom ? .61 : .05, bottom ? .97 : .44, bottom ? -1 : 1);
      joint = step.at;
      if (!joint) return null;
    }
  }
  if ([body, lid].some(p => p && (p.width.includes(0) || p.score < .95))) return null;
  const n = body.width.length, dia = median(body.width);
  const pose = p => ({ x: round((p.x - img.w / 2) * k), y: round(p.y * k), angle: +p.angle.toFixed(5) });
  const seat = round((n - joint) * k);
  const open = { body: pose(body), cap: lid ? pose(lid) : null, flip, handle: lid && wand ? round((lid.width.length - handle) * k) : 0 };
  if (pencil)
    open.nibs = forkedTip(body, k);
  const result = { ...item, open, view: { keep: [0, img.w], box: [0, 0, img.w, img.h], turn: 0 }, flags: [], parts: [], art: [],
    symmetry: +Math.min(body.score, lid?.score ?? 1).toFixed(4), split: { bottom, at: seat, confidence: .8 },
    footprint: { value: 'round', confidence: .65, by: 'script' } };
  const { guesses } = result;
  if (!lid)
    guesses.cap = 'unseen matching pull cap, stored offstage';
  if (stick || pencil) {
    guesses.shade = sample(body, 1, Math.max(4, Math.min(joint * .45, n * .03)));
    result.shadeSource = 'tip';
  }
  else if (wand) {
    const m = lid.width.length;
    guesses.shade = sample(lid, flip ? 4 : m * .86, flip ? m * .14 : m - 4);
    // A colorless pipette does not identify the liquid in the bottle.
    result.shadeSource = tube === 'dropper' ? 'guess' : 'wand';
  }

  function fit(p, kind) {
    const { image, axis, spans, width } = p;
    const { w } = image, h = width.length, mask = alphaMask(image), L = labPlane(image);
    const to = ([x, y]) => [(x + .5 - axis) * k, (h + PAD - y - .5) * k];
    const full = erode(mask, w, image.h, 1);
    const a = PAD + (kind === 'body' && !bottom ? joint : 0);
    const b = PAD + (kind === 'body' && bottom ? joint : h);
    let { ink, art } = kind === 'body' ? lettering({ L, w, h, spans, mask, tube }, a, b, to, kind, 8700) : { ink: [] };
    // Dark screen print on metallic blue. Estimate the light level in
    // each column so the fine strokes survive across the reflections.
    const metallic = kind === 'body' && tube === 'mascara' && median(range(b - a, y => L[((a + y) * w + round(axis)) * 3 + 2])) < -7;
    if (kind === 'body' && (stick || bottom || tube === 'dropper' || metallic)) {
      ink = new Uint8Array(mask.length);
      const groups = [];
      const tone = i => [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]];
      // Separate the ink on dark headers from printing on the lighter panel.
      const levels = range(b - a, y => tone((a + y) * w + round(axis)));
      const paper = medianLab(levels);
      const pastel = paper[0] > 72;
      const pink = paper[1] > paper[2] + 5;
      const labelTop = bottom ? a + levels.findIndex((v, i) => i > h * .32 && v[0] > 62 && levels[i + 15]?.[0] > 63 && levels[i + 40]?.[0] > 65) : a;
      const backdrop = stick && !pastel ? range(w, x => quantile(range(round(.42 * h), j => tone((b - j - 1) * w + x)[1]), .74)) : [];
      const across = metallic ? range(w, x => quantile(range(b - a, y => L[((a + y) * w + x) * 3]), .68)) : [];
      const start = stick ? a + round(.11 * h) : metallic ? a + round(.025 * h) : a + round(.06 * h);
      const end = stick && pastel ? b - round(.24 * h) : b - round(.045 * h);
      for (const light of [true, false]) {
        const field = new Float32Array(mask.length), colors = [];
        for (let y = start; y < end; y++)
          for (let x = spans.l[y] + round(w * .08); x < spans.r[y] - round(w * .08); x++) {
            const i = y * w + x, v = tone(i);
            if (!full[i]) continue;
            let value = 0;
            if (metallic) {
              if (!light && y < b - .22 * h && x > w * .095 && x < w * .905) {
                const header = y < a + .098 * h;
                value = Math.min((across[x] - v[0]) / (header ? 13 : 25), ((header ? 50 : 42) - v[0]) / 15);
              }
            }
            else if (stick && pastel) {
              if (!light && v[2] > 12)
                value = (v[2] - 11) / 7;
            }
            else if (stick) {
              if (light && y > a + .33 * h)
                value = Math.min((v[0] - 72) / 11, (backdrop[x] - v[1]) / 19);
            }
            else if (bottom) {
              if (light && y < labelTop - 3 && y > a + .19 * h)
                value = (v[0] - 28) / 65;
              if (!light && y > labelTop + 3)
                value = (74 - v[0]) / 62;
            }
            else {
              if (pink) {
                if (!light && x > w * .17 && x < w * .84 && y > a + .027 * h && y < b - .1 * h)
                  value = Math.max((68 - v[0]) / 38, (-v[2] + .5) / 8);
              }
              else {
                value = light ? Math.min((v[0] - 86) / 10, (12 - v[2]) / 9) : (69 - v[0]) / 48;
              }
            }
            if (value > .12) {
              field[i] = Math.min(1, value);
              ink[i] = 1;
            }
            if (value > .66)
              colors.push(v);
          }
        if (colors.length < 10) continue;
        const loops = contours(field, w, image.h, 6).filter(l => {
          const xs = l.map(p => p[0]), ys = l.map(p => p[1]);
          const dx = Math.max(...xs) - Math.min(...xs), dy = Math.max(...ys) - Math.min(...ys);
          return dx < w * .81 && dy < h * (metallic ? .49 : .28) && dx > 1 && dy > 1 && !(dy > h * .09 && dx < w * .024 && !bottom);
        });
        const solid = metallic ? colors.filter(c => c[0] < 13) : colors;
        groups.push({ loops, color: hexOf(medianLab(solid.length > 12 ? solid : colors)) });
      }
      if (groups.length) {
        for (const err of [.15, .25, .39, .57, .82, 1.1]) {
          art = groups.map(g => ({ kind: 'ink', on: kind, color: g.color, path: g.loops.map(l => linePath(l, err, to)).join(''), confidence: .6 })).filter(g => g.path);
          if (JSON.stringify(art).length < 8050) break;
        }
      }
    }
    if (art)
      result.art.push(...art);
    if (open.nibs && kind === 'body') {
      // Small coloured motifs on a silver pen can have almost exactly
      // the brightness of the metal around them.
      const accents = new Float32Array(mask.length), colors = [];
      for (let i = a * w; i < b * w; i++)
        if (full[i] && L[3 * i] > 68 && L[3 * i + 1] > 5) {
          accents[i] = Math.min(1, L[3 * i + 1] / 19);
          ink[i] = 1;
          if (accents[i] > .88)
            colors.push([L[3 * i], L[3 * i + 1], L[3 * i + 2]]);
        }
      const path = contours(accents, w, image.h, 10).map(l => linePath(l, .27, to)).join('');
      if (path && colors.length)
        result.art.push({ kind: 'ink', on: kind, path, color: hexOf(medianLab(colors)), confidence: .6 });
    }
    if (tube === 'mascara' || (pencil && kind === 'body' && w < 48)) {
      // Include the antialiased shoulder in the fitted diameter.
      for (let i = 0; i < width.length; i++)
        width[i] += tube === 'mascara' ? .44 : .6;
    }
    const use = full.map((v, i) => v && !ink[i] ? 1 : 0);
    const cut = kind === 'body' ? joint : handle;
    const part = { kind, ...profile(p, k, kind === 'cap' && tube === 'mascara' ? { flip, handle } : null), fill: fillOf(L, use, spans, w, PAD + (cut || 0), h + PAD, 16, 9) };
    if (cut)
      part.band = { at: round(1000 * cut / h), fill: fillOf(L, use, spans, w, PAD, PAD + cut, 12, 9) };
    // Keep near-black cylinders free of pale horizontal bands from letters.
    if (kind === 'body' && pencil && medianLab(range(b - a, y => [L[((a + y) * w + round(axis)) * 3], 0, 0]))[0] < 22) {
      const cols = range(29, i => {
        const x = round(axis + dia * ((i + .5) / 29 - .5) - .5);
        const levels = range(b - a, y => ((a + y) * w + x)).filter(p => full[p] && !ink[p]).map(p => [L[3 * p], L[3 * p + 1], L[3 * p + 2]]);
        return medianLab(levels);
      });
      const mid = medianLab(cols);
      part.fill = { down: [[0, hexOf(mid)], [1000, hexOf(mid)]], across: cols.map(c => c.map((v, i) => round(v - mid[i]))) };
    }
    if (pencil && !open.nibs && kind === 'body' && part.fill.across.length === 9 && width.at(-4) > .65 * dia && !part.fill.down.some(([t], j) => j && t > 760 && t < 940)) {
      part.fill = polished(cut + round(.02 * h), round(h * .94), 23);
    }
    if (open.nibs && kind === 'body') {
      // Sample at fixed fractions of the local diameter as the pen tapers.
      const cols = range(19, j => medianLab(range(b - a - 18, y => {
        const row = a + y + 9;
        return row * w + spans.l[row] + Math.floor((spans.r[row] - spans.l[row]) * (j + .5) / 19);
      }).filter(i => use[i]).map(i => [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]])));
      const mid = medianLab(cols);
      part.fill = { down: [[0, hexOf(mid)], [1000, hexOf(mid)]], across: cols.map(c => c.map((v, j) => round(v - mid[j]))) };
    }
    if (kind === 'cap' && cut && wand) {
      const upper = flip ? cut : 0, lower = flip ? h : cut;
      const finish = flip ? part.fill : part.band.fill;
      const center = median(width.slice(upper, lower));
      const colors = range(35, i => {
        const x = round(axis + ((i + .5) / 35 - .5) * center - .5);
        return medianLab(range(lower - upper, y => (upper + PAD + y) * w + x).filter(i => full[i]).map(i => [L[3 * i], L[3 * i + 1], L[3 * i + 2]]));
      });
      const mid = medianLab(colors);
      if (flip && finish.down.length > 2) {
        const last = finish.down.at(-1), previous = finish.down.at(-2);
        if (last[0] - previous[0] < 12)
          last[1] = previous[1];
      }
      if (quantile(colors.map(c => c[0]), .91) - quantile(colors.map(c => c[0]), .09) > 22 && flip) {
        finish.across = colors.map(c => c.map((v, j) => round(v - mid[j])));
        delete finish.levels;
      }
    }
    // A separate metal collar or foot has its own reflection gradient. Fit
    // across the unprinted middle of that band, ignoring the cap above it.
    function polished(start, end, count = 41) {
      const size = median(width.slice(start, end));
      const cols = range(count, i => {
        const x = round(axis + ((i + .5) / count - .5) * size - .5);
        const points = range(end - start, y => (y + PAD + start) * w + x).filter(i => use[i]);
        return medianLab(points.map(i => [L[3 * i], L[3 * i + 1], L[3 * i + 2]]));
      });
      const mid = medianLab(cols);
      return { down: [[0, hexOf(mid)], [1000, hexOf(mid)]], across: cols.map(c => c.map((v, j) => round(v - mid[j]))) };
    }
    if (tube === 'dropper' && kind === 'cap') {
      const step = transition(width, .05, cut / h - .03, 1);
      if (step.change > width[step.at] * .19) {
        part.trim = { at: round(step.at / h * 1000), fill: fillOf(L, full, spans, w, PAD, step.at + PAD, 6, 9) };
        part.band.fill = polished(step.at, cut);
      }
    }
    if (kind === 'body' && tube === 'dropper') {
      part.fill = fillOf(L, use, spans, w, PAD + joint, h + PAD, 22, 24);
      part.band.fill = fillOf(L, use, spans, w, PAD, PAD + joint, 16, 15);
    }
    if (kind === 'body' && tube === 'mascara') {
      part.fill = fillOf(L, use, spans, w, PAD + joint, h + PAD, 12, 21);
    }
    if (kind === 'body' && tube === 'actuator') {
      part.fill = polished(joint + round(h * .04), round(.95 * h), 21);
    }
    if (kind === 'body' && stick) {
      const step = range(round(.27 * h), i => round(.64 * h) + i).find(y => {
        const x = round(axis), val = j => L[((PAD + j) * w + x) * 3];
        return val(y - 1) - val(y) > 35 && val(y + 6) < 30;
      });
      if (step) {
        part.trim = part.band;
        part.band = { at: round(step / h * 1000), fill: fillOf(L, use, spans, w, joint + PAD, step + PAD, 10, 9) };
        part.fill = polished(step, h);
      }
    }
    result.parts.push(part);
  }
  fit(body, 'body');
  if (lid)
    fit(lid, 'cap');
  else {
    // The cover slides over the whole sleeve to the wider shoulder.
    let cover = joint;
    if (stick)
      while (cover < n * .65 && body.width[cover] < dia * .944)
        cover++;
    const length = round((cover + Math.max(.085 * n, dia * .32)) * k);
    const r = round(Math.max(dia * (stick ? .507 : .535), pencil ? quantile(body.width, .95) * .514 : 0, ...body.width.slice(0, joint).map(x => x * .55)) * k);
    const color = sample(body, n * .46, n * .71);
    const finish = open.nibs ? result.parts[0].fill : { down: [[0, color], [1000, color]], across: range(9, () => [0, 0, 0]) };
    result.parts.push({ kind: 'cap', outline: [0, r, round(length - r * .1), r, length, round(r * .92)], fill: finish });
  }
  if (Buffer.byteLength(JSON.stringify(result)) > 15000)
    result.flags.push('print too large');
  return result;
}
