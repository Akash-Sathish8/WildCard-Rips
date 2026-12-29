import { fitOpen } from '../tubes/open.mjs';
import { alphaMask, dE, labOfHex, hexOf, labPlane, median, medianLab, quantile } from './image.mjs';
import { apply, findView, mirrorLine, PAD, rowSpans } from './view.mjs';
import { fillOf, stopsOf } from './perfume.mjs';
import { erode } from './art.mjs';
import { contours, linePath, UNITS } from './trace.mjs';

/** Cosmetic form outranks a name model's guess. Pots and hinged cases belong to the cases family. */
export function family({ title, facts }) {
  const type = facts.Type;
  if (type === 'Gift set' || /\b(kit|trio|gift set)\b/i.test(title)) return 'set';
  if (type === 'Palette' || type === 'Powder') return null;
  if (/\b(stick|stix|bronze balm)\b/i.test(title) && type !== 'Eyeliner') return /lip/i.test(title) ? 'lipstick' : 'stick';
  if (/^(Bronzer|Blush|Highlighter)$/.test(type) && !/liquid|wand|milk|tint\b|booster/i.test(title)) return null;
  if (/Primer/.test(type) && /^(?!.*liquid).*(putty|silk canvas)/i.test(title)) return null;
  if (/mascara|brow.*(gel|glue|wax)/i.test(title)) return 'mascara';
  if (/Eyeliner/.test(type) && /liquid|glitter/i.test(title)) return 'liner';
  if (/Brow|liner/i.test(type) || /\bpen\b/i.test(title)) return 'pencil';
  if (/brush/i.test(type)) return 'brush';
  if (/glossy lip balm|lip balm|lipstick/i.test(title) && !/liquid|stain|tint/i.test(title)) return 'lipstick';
  if (/lip color|tint lip balm/i.test(title)) return 'lipstick';
  if (/lip stain/i.test(title)) return 'pencil';
  if (/lip|blush/i.test(type)) return 'gloss';
  if (/dropp?er|grippy serum|underglow/i.test(title)) return 'dropper';
  return /booster|serum|milk|liquid silk/i.test(title) ? 'pump' : 'tube';
}

const round = Math.round;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));

/** Search for a joint, including the shallow circumferential groove on a solid-colour tube.
 * Compare aligned columns, so vertical reflections do not count as seams. */
function seam({ w, h, L, spans, width }, kind, bottom) {
  const [min, max, ideal] = kind === 'actuator' ? [.06, .2, .11] : bottom ? [0.55, 0.9, 0.76] :
    kind === 'lipstick' || kind === 'stick' ? [0.15, 0.85, 0.65] :
      kind === 'pencil' ? [0.09, 0.42, 0.24] : [0.18, 0.69, 0.39];
  const score = [];
  for (let y = round(h * min); y < h * max; y++) {
    const n = Math.min(...width.slice(y - 3, y + 4));
    if (n < 8) continue;
    const at = (x, v) => ((v + PAD) * w + x) * 3;
    const d = (a, b) => Math.hypot(L[a] - L[b], L[a + 1] - L[b + 1], L[a + 2] - L[b + 2]);
    const side = Math.max(...spans.l.slice(y + PAD - 3, y + PAD + 4));
    const differences = range(27, i => {
      const x = side + Math.floor(n * (.04 + i * .92 / 26));
      return Math.max(d(at(x, y - 1), at(x, y + 1)), d(at(x, y - 2), at(x, y)), d(at(x, y - 3), at(x, y + 3)) * .65);
    });
    const change = quantile(differences, .28);
    // Near-monochrome satin finishes show a hairline shadow rather than a colour step.
    const groove = range(17, i => {
      const x = side + Math.floor(n * (.1 + i * .05));
      const center = L[at(x, y)];
      return Math.min(L[at(x, y - 4)], L[at(x, y + 4)]) - center;
    });
    const line = quantile(groove, .32);
    const notch = (Math.min(width[y - 6], width[y + 6]) - Math.min(width[y], width[y - 1], width[y + 1])) / n;
    const step = Math.abs(width[y - 4] - width[y + 4]) / n;
    const strength = Math.log1p(change) + (change < 4 ? Math.min(1.1, Math.max(0, line) * .4) : 0) + Math.min(2, Math.max(0, notch) * 13) + Math.min(1, step * 6);
    score.push({ y, strength, score: strength - Math.abs(y / h - ideal) * 2.1 });
  }
  const best = score.sort((a, b) => b.score - a.score)[0];
  return { y: best?.y ?? round(h * ideal), confidence: best ? Math.min(.92, round(best.strength * 37) / 100) : 0 };
}

/** Low-pass the edge jitter, then keep extrema needed to reproduce the taper and rolled lips. */
function outline(width, start, end, k, h) {
  const a = width.slice(start, end);
  const r = a.map((v, i) => .5 * median(a.slice(Math.max(0, i - 2), i + 3)));
  const keep = new Set([0, r.length - 1]);

  function refine(l, u) {
    let p = -1, error = .55;
    for (let i = l + 1; i < u; i++) {
      const d = Math.abs(r[i] - r[l] - (r[u] - r[l]) * (i - l) / (u - l));
      if (d > error) {
        p = i;
        error = d;
      }
    }
    if (p < 0 || keep.size >= 65)
      return;
    keep.add(p);
    refine(l, p);
    refine(p, u);
  }
  refine(0, r.length - 1);
  return [...keep].sort((a, b) => b - a).flatMap(i => [round((h - start - i - (i === 0 ? 0 : i === r.length - 1 ? 1 : .5)) * k), round(Math.max(1, r[i]) * k)]);
}

/** Most lettering runs up a narrow barrel. Estimate the unprinted background along
 * the barrel, preserving long specular stripes. Trace both light and dark inks. */
function lettering({ L, w, h, spans, mask, tube, fluted }, a, b, to, kind, budget) {
  const ink = new Uint8Array(mask.length), groups = [];
  const lab = i => [L[3 * i], L[3 * i + 1], L[3 * i + 2]];
  const skip = Math.max(2, round(w * .055));
  const window = w < 105 ? clamp(round(w * .22), 14, 46) : clamp(round(w * .32), 26, 76);
  const interior = range(b - a - 12, i => a + 6 + i);
  const columns = range(w, x => medianLab(interior.filter(y => mask[y * w + x]).map(y => lab(y * w + x))));
  const stable = interior.filter(y => {
    const l = spans.l[y] + skip, r = spans.r[y] - skip;
    if (l >= r) return false;
    return median(range(r - l, i => dE(lab(y * w + l + i), columns[l + i]))) < 5;
  });
  const plain = stable.length > interior.length * .54 && !((spans.r[a + 8] - spans.l[a + 8]) > (spans.r[b - 9] - spans.l[b - 9]) * 1.22);
  const fields = [new Float32Array(mask.length), new Float32Array(mask.length)];
  const colors = [[], []];
  for (let y = a + 6; y < b - 6; y++) {
    const near = spans.l[y] + skip, far = spans.r[y] - skip;
    const marks = [];
    for (let x = near; x < far; x++) {
      const i = y * w + x;
      if (!mask[i])
        continue;
      const pts = [];
      if (!plain)
        for (let j = Math.max(a + 1, y - window); j < Math.min(b - 1, y + window); j += 3)
          if (mask[j * w + x])
            pts.push(lab(j * w + x));
      if (!plain && pts.length < 5)
        continue;
      const v = lab(i), base = plain ? columns[x] : medianLab(pts);
      if (plain && (x < w * .14 || x > w * .86) && dE(v, base) < 19)
        continue;
      let dif = dE(v, base);
      // Recover strokes wider than the local vertical median (e.g. block capitals).
      if (!plain && x > w * .12 && x < w * .88) {
        const sample = [];
        const r = clamp(round(w * .064), 5, 15);
        for (let u = x - r; u <= x + r; u += 3)
          for (let j = y - r; j <= y + r; j += 3)
            if (j > a && j < b && mask[j * w + u])
              sample.push(lab(j * w + u));
        const around = medianLab(sample);
        const delta = dE(v, around);
        if (delta > dif && delta > 12 && dE(around, columns[x]) < 20) {
          dif = delta;
          base[0] = around[0];
        }
      }
      if (dif < 3.25)
        continue;
      marks.push([i, +(v[0] > base[0]), dif, v]);
    }
    if (marks.filter(p => p[2] > 14).length > (far - near) * .86) continue;
    if (plain && marks.filter(p => p[2] > 9).length > (far - near) * .82 && (y > b - (b - a) * .12 || y < a + (b - a) * .08)) continue;
    for (const [i, j, d, v] of marks) {
      fields[j][i] = d;
      if (d >= 6)
        colors[j].push([d, v]);
    }
  }
  const paper = medianLab(columns.slice(round(w * .18), round(w * .82)));
  const peaks = colors.map(pts => quantile(pts.map(p => p[0]), .95));
  for (const j of [0, 1]) {
    const pts = colors[j];
    if (pts.length < 15) continue;
    const max = peaks[j];
    if (j === 0 && kind === 'body' && tube === 'pump' && paper[0] < 70 && peaks[1] > max) continue;
    if (max < peaks[1 - j] * .45 || max < 9 && b - a > h * .34) continue;
    const color = medianLab(pts.filter(p => p[0] >= max * .8).map(p => p[1]));
    const tone = hexOf(color);
    const contrast = dE(color, paper);
    if (contrast < 10 && peaks[1 - j] > max * 1.25) continue;
    if (kind === 'cap' && (tube === 'airless' || tube === 'pump' || tube === 'tube' || tube === 'pencil')) continue;
    if (kind === 'body' && contrast < 12 && peaks[1 - j] > 16 && tube !== 'mascara') continue;
    const field = fields[j];
    const threshold = clamp(max * .33, max < 11 ? 3.1 : plain ? 5 : 6, 32);
    if (max < 10 && pts.length < 100) continue;
    for (let i = a * w; i < b * w; i++) {
      if (field[i] >= threshold)
        ink[i] = 1;
      field[i] = Math.min(1, field[i] / (2 * threshold));
    }
    // Reconnect strokes in a dense word. In the interior of the stroke the
    // local median itself may be ink. Require the same colour and nearby evidence.
    if (contrast > 11) {
      const source = field.slice();
      for (let y = a + 4; y < b - 4; y++)
        for (let x = spans.l[y] + skip; x < spans.r[y] - skip; x++) {
          const i = y * w + x;
          if (source[i] > .7 || !mask[i])
            continue;
          const v = lab(i);
          const diff = dE(v, color);
          if (diff > Math.min(contrast * .44, 18) || dE(v, columns[x]) < diff * 1.2)
            continue;
          let near = 0;
          for (const j of [-1, 1])
            for (let r = 1; r <= 8; r++) {
              if (source[i + j * r * w] > .55 || source[i + j * r] > .55) {
                near++;
                break;
              }
            }
          if (near === 2) {
            field[i] = 1 - diff / contrast;
            ink[i] = 1;
          }
        }
    }
    // With pale foil over a dark finish, lettering is the lightest connected
    // feature. Exclude the margins of clear glass and follow the ink colour
    // through the specular stripe, even where it has the opposite contrast.
    if (kind === 'body' && tube !== 'airless' && contrast > 17 && (color[0] > 78 && paper[0] < 73 || color[0] < 25 && paper[0] > 67)) {
      for (let y = a + 4; y < b - 4; y++)
        for (let x = spans.l[y] + skip; x < spans.r[y] - skip; x++) {
          const i = y * w + x, v = lab(i);
          const dist = dE(color, v);
          if (x < w * .16 || x > w * .84 || dist > Math.min(contrast * .46, 21))
            continue;
          if (dE(columns[x], color) < dist + 6)
            continue;
          if (y > b - (b - a) * .14 && color[0] > 78)
            continue;
          if (!mask[i])
            continue;
          field[i] = Math.max(field[i], 1 - dist / contrast);
          ink[i] = 1;
        }
    }
    // Screen printing stays in the middle of the face. On crimped tubes,
    // glare and the ribs on the heat seal are not lettering.
    if (kind === 'body' && tube === 'airless') {
      for (let y = a; y < b; y++)
        for (let x = 0; x < w; x++) {
          // A long horizontal stroke can cover most of a row. Recover the
          // measured silhouette of black ink below the header on light panels.
          if (j === 0 && y > a + .25 * h && color[0] < 20 && mask[y * w + x]) {
            const d = dE(lab(y * w + x), color);
            if (d < 31) field[y * w + x] = Math.max(field[y * w + x], 1 - d / 66);
          }
          if ((j === 0 && y < a + .22 * h && peaks[1] > 40) || y < a + .055 * h || y > b - .045 * h || Math.abs(x - w / 2) > (spans.r[y] - spans.l[y]) * .39 || (j === 1 && y > a + .2 * h))
            field[y * w + x] = 0;
        }
    }
    const loops = contours(field, w, h + 2 * PAD, 7).filter(l => {
      const xs = l.map(q => q[0]), ys = l.map(q => q[1]);
      const dx = Math.max(...xs) - Math.min(...xs), dy = Math.max(...ys) - Math.min(...ys);
      const edge = Math.min(...ys) < a + 8 || Math.max(...ys) > b - 9;
      if (kind === 'body' && tube === 'mascara' && fluted && Math.min(...ys) < a + .05 * (b-a) && dy < .04*h) return false;
      if (kind === 'body' && tube === 'lipstick' && (Math.min(...ys) < a + .10 * (b - a) || Math.max(...ys) > b - .12 * (b - a)))
        return false;
      if (kind === 'body' && tube === 'pump' && Math.min(...ys) < a + .028 * (b - a) && dx < .09 * w)
        return false;
      if (kind === 'body' && plain && contrast < 40 && (Math.min(...ys) < a + .045 * (b - a) || Math.max(...ys) > b - .045 * (b - a)) && (dx < .11 * w || dy < .022 * h))
        return false;
      if (kind === 'cap' && tube === 'lipstick' && Math.max(...ys) - a < (b - a) * .7)
        return false;
      if (kind === 'cap' && tube === 'gloss' && (Math.max(...ys) < a + (b - a) * .15 || Math.min(...ys) > b - (b - a) * .1))
        return false;
      if (kind === 'cap' && contrast < 15 && (dy > (b - a) * .27 || dx > w * .32 || b - a > h * .48))
        return false;
      if (kind === 'cap' && (dy > (b - a) * .43 || dx > w * .44) && contrast < 20)
        return false;
      if (kind === 'body' && dy > h * .06 && dx > w * .04 && (Math.min(...xs) < w * .08 || Math.max(...xs) > w * .92) && contrast < 22)
        return false;
      if (edge && (dx > w * .12 || dy > h * .04))
        return false;
      if (Math.min(...xs) < w * .09 && Math.max(...xs) < w * .24 && dy > h * .03)
        return false;
      return !(dy > h * .19 && dx < w * .35 && (contrast < 45 || dx < w * .09)) && dx > .8 && dy > .8 && !(dx > w * .55 && dy < 4) && !(dx > w * .76 && dy < 12) && !(dy > h * .16 && dx < w * .07);
    });
    groups.push({ color: tone, loops });
  }

  // A pale, nearly neutral logo can be lost next to much darker ink. Find
  // connected areas of low chroma away from the specular edges of a tinted tube.
  if (tube === 'tube' && kind === 'body' && paper[0] > 83 && Math.hypot(paper[1], paper[2]) > 8 && groups.length === 1) {
    const pale = new Float32Array(mask.length);
    for (let y = a + 15; y < b - 15; y++)
      for (let x = spans.l[y] + 3; x < spans.r[y] - 3; x++) {
        const i = y * w + x;
        const [l, u, v] = lab(i);
        if (mask[i] && l > 87)
          pale[i] = clamp((8.5 - Math.hypot(u, v)) * .22, 0, 1);
      }
    const loops = contours(pale, w, h + 2 * PAD, 20).filter(l => {
      const xs = l.map(p => p[0]), ys = l.map(p => p[1]);
      return Math.max(...xs) - Math.min(...xs) > w * .1 && Math.max(...ys) - Math.min(...ys) > h * .09;
    });
    if (loops.length) {
      const points = loops.flat().map(([x, y]) => lab(round(y) * w + round(x)));
      groups.push({ color: hexOf(medianLab(points)), loops });
    }
  }
  let art = [];
  for (const error of [.23, .36, .52, .75, 1.05]) {
    art = groups.map(({ color, loops }) => ({ kind: 'ink', on: kind, color, path: loops.map(l => linePath(l, error, to)).join(''), confidence: .6 })).filter(p => p.path);
    if (JSON.stringify(art).length <= budget) break;
  }
  return { ink, art, plain, columns };
}

function stableWidth(width, start, end) {
  const run = width.slice(start, end);
  return quantile(run, .9) < quantile(run, .1) * 1.14;
}

export function fitTube(record, img) {
  const { id, title, category, heightCm, facts } = record;
  let tube = family(record);
  if (!tube) return null;
  const { view, flags } = findView(img, false);
  const seen = apply(img, view, PAD);
  const { w } = seen, h = seen.h - 2 * PAD, k = UNITS / h;
  const mask = alphaMask(seen), spans = rowSpans(mask, w, seen.h);
  const { axis, score: symmetry } = mirrorLine(spans);
  const width = range(h, i => spans.r[i + PAD] - spans.l[i + PAD]);
  const diameter = median(width);
  const top = median(width.slice(3, 16)) / diameter;
  const bottomWidth = median(width.slice(-18, -3)) / diameter;
  const crimp = median(width.slice(0, 20)) > diameter * 1.15 && bottomWidth < 1;
  if (crimp && (tube === 'gloss' || tube === 'pump'))
    tube = 'tube';
  if (tube === 'tube' && !crimp)
    tube = /highlighter/i.test(title) ? 'gloss' : 'pump';
  if (tube === 'liner' && top < .5 && bottomWidth > .72 && diameter / h < .11)
    tube = 'pencil';
  if (tube === 'liner' && (top < .45 || bottomWidth < .4))
    flags.push('wand alone');
  const narrow = median(width.slice(28, 50)) / diameter;
  const dome = Math.min(...width.slice(round(h * .1), round(h * .2))) < median(width.slice(round(h * .07), round(h * .1))) * .92;
  if ((tube === 'pump' || tube === 'gloss') && narrow > .34 && narrow < .67 && width[round(h * .2)] > diameter * .58)
    tube = 'actuator';
  if (tube === 'tube' && /grip primer|jelly/i.test(title))
    tube = 'airless';
  if (tube === 'set')
    flags.push('set');
  if (tube === 'brush')
    flags.push('unresolved bristles');
  if (symmetry < .95 || w > h * .62 || width.includes(0))
    flags.push('uncertain outline');
  if (tube === 'pencil' && top < .7)
    flags.push('tip exposed');
  if (tube === 'mascara' && narrow < .86 && width[round(h * .2)] > diameter * .94 && top > .5)
    flags.push('exposed neck');
  if (tube === 'gloss' && narrow < .8 && !dome)
    flags.push('exposed neck');
  if ((tube === 'lipstick' || tube === 'stick') && top < .68 && !dome)
    flags.push('bullet exposed');
  if (tube === 'mascara' && /gel|wax|glue/i.test(title) && top < .85 && narrow > .5)
    flags.push('uncertain applicator');
  const L = labPlane(seen), data = { w, h, L, spans, mask, width, tube, fluted: top < .65 };
  const bottom = tube === 'tube' || tube === 'airless';
  const cut = seam(data, tube, bottom);
  if (tube === 'stick' && cut.confidence < .5) {
    // A weak curved seam can disappear in row medians. Require a consistent arc
    // across the middle half of the barrel.
    const dark = range(41, i => {
      const x = round(axis + diameter * (i / 48 - .4167));
      const level = y => L[((y + PAD) * w + x) * 3];
      const contrast = y => Math.abs(level(y - 3) - level(y + 3));
      const y = range(25, i => cut.y + i - 12).sort((u, v) => contrast(v) - contrast(u))[0];
      return [y, contrast(y)];
    });
    const center = median(dark.map(p => p[0]));
    if (dark.filter(([y, c]) => c > 2 && Math.abs(y - center) < 5).length >= 24) {
      cut.y = center;
      cut.confidence = .62;
    }
  }
  if (tube === 'actuator' && top < .25)
    flags.push('uncovered nozzle');
  if (tube === 'actuator') {
    const step = width.findIndex((v, i) => i > h * .065 && v > diameter * (narrow + .12));
    if (step > 0 && step < h * .19) {
      cut.y = step;
      cut.confidence = .85;
    }
    else
      flags.push('pump uncertain');
  }
  const split = { at: round((h - cut.y) * k), bottom, confidence: cut.confidence };
  const straight = quantile(width, .9) - quantile(width, .1) < diameter * .035;
  const roll = range(9, i => median(range(Math.floor(.45 * h), j => L[((j + PAD + round(h * .25)) * w + round(axis + diameter * (i - 4) * .09)) * 3])));
  const square = !bottom && straight && diameter > h * .21 && Math.max(...roll) - Math.min(...roll) < 4;
  const footprint = { value: square ? 'rectangular' : 'round', confidence: .6, by: 'script' };
  const shade = tube === 'mascara' || tube === 'pencil' || tube === 'liner' ? '#24191a' : tube === 'stick' ? '#b47150' : '#ae495d';
  const guesses = { back: 'unprinted, same finish', inside: tube + ' mechanism, proportions and contents inferred', depth: square ? .7 : 1, shade, finish: 'satin with studio reflections', size: 'catalog class height clamped to 7–16 cm' };
  if (tube === 'mascara') guesses.brush = /brow/i.test(title) ? 'short' : 'long';
  const item = { v: 1, id, title, category, heightCm, brand: facts.Brand, view, flags, tube, split, symmetry: +symmetry.toFixed(4), footprint, guesses, parts: [], art: [] };
  item.shadeSource = 'guess';
  if (flags.length || split.confidence < .5) return fitOpen(item, img, lettering) ?? item;
  // Use the deskewed image only for measuring geometry and print. The
  // generated object is put back at the photographed angle before scoring.
  if (view.turn) item.lean = view.turn * Math.PI / 180;
  item.view = { keep: [0, img.w], box: [0, 0, img.w, img.h], turn: 0 };
  const to = ([x, y]) => [(x + .5 - axis) * k, (h + PAD - y - .5) * k];
  const full = erode(mask, w, seen.h, 2);
  // On slim cylinders, deskew resampling can erase a full pixel of a
  // shoulder. Measure the diameter on the original rows, projecting them
  // onto the transverse axis. Keep the rotated profile at abrupt steps.
  const diameters = width.slice();
  if (item.lean && diameter < h * .15) {
    const raw = rowSpans(alphaMask(img), img.w, img.h);
    const c = Math.cos(item.lean), s = Math.sin(item.lean);
    for (let y = 0; y < h; y++) {
      const row = round(img.h / 2 + (view.box[1] + y - img.h / 2) * c + (view.box[0] + axis - PAD - img.w / 2) * s);
      const transverse = (raw.r[row] - raw.l[row]) * c;
      if (Math.abs(transverse - width[y]) < 1.1) diameters[y] = transverse;
    }
  }
  const bands = [[bottom ? 'body' : 'cap', 0, cut.y], [bottom ? 'cap' : 'body', cut.y, h]];
  for (const [kind, start, end] of bands) {
    const a = start + PAD, b = end + PAD;
    const { art, ink, plain, columns } = lettering(data, a, b, to, kind, kind === 'cap' ? 3400 : 8200);
    // A lone dark patch on a ball or fluted lid is a studio reflection.
    if (kind !== 'cap' || (!dome && tube !== 'mascara') || art.some(layer => layer.path.length > 900))
      item.art.push(...art);
    const use = full.map((v, i) => v && !ink[i] ? 1 : 0);
    const fill = fillOf(L, use, spans, w, a, b, 14, 9);
    const part = { kind, outline: outline(diameters, start, end, k, h), fill };
    // Preserve the cap's maximum diameter when reducing a very slim cylinder
    // to a profile. A half pixel at a shoulder is significant at this size.
    if (diameter < h * .15 && straight && symmetry < .999) {
      const radius = round((w - 2 * PAD + .6) * k / 2);
      for (let i = 1; i < part.outline.length; i += 2)
        if (radius - part.outline[i] <= k * .55)
          part.outline[i] = radius;
    }
    if (diameter < h * .1 || (straight && diameter < h * .15 && symmetry > .99)) {
      // For pencil-width products even a half-pixel offset of the axis matters.
      // Retain the measured axis of each short run instead of mirroring its edge.
      const rows = [];
      const centers = [];
      for (let i = end - 1; i >= start; i -= Math.min(9, Math.max(1, i - start))) {
        const y = i + PAD;
        const l = median([...spans.l.slice(Math.max(start + PAD, y - 2), Math.min(end + PAD, y + 3))]);
        const r = median([...spans.r.slice(Math.max(start + PAD, y - 2), Math.min(end + PAD, y + 3))]);
        rows.push(round((h - i - (i === end - 1 ? 1 : 0)) * k), round((r - l + .55) * k / 2));
        centers.push(round(((r + l) / 2 - axis) * k));
        if (i === start)
          break;
      }
      part.outline = [];
      part.centers = [];
      for (let i = 0; i < centers.length; i++) {
        if (i && i + 1 < centers.length && centers[i] === centers[i - 1] && centers[i] === centers[i + 1] &&
          rows[2 * i + 1] === rows[2 * i - 1] && rows[2 * i + 1] === rows[2 * i + 3])
          continue;
        part.outline.push(rows[2 * i], rows[2 * i + 1]);
        part.centers.push(centers[i]);
      }
    }
    if (kind === 'body' && tube === 'actuator') {
      // Preserve the shoulder line between the metal collar and the liquid.
      const changes = range(round(h * .32), i => i + start + 8).map(y => [y, median(width.slice(y + 1, y + 8)) - median(width.slice(y - 7, y))]);
      const boundary = changes.sort((a, b) => b[1] - a[1])[0][0] + PAD;
      const upper = fillOf(L, full, spans, w, a, boundary, 7, 9);
      const lower = fillOf(L, use, spans, w, boundary, b, 12, 9);
      part.band = { at: round((boundary - a) / (b - a) * 1000), fill: upper };
      part.fill = lower;
    }
    if (!part.band && plain && (!bottom || kind === 'cap' || (tube === 'tube' && stableWidth(width, start, end)))) {
      // A polished cylinder needs more than nine strips to resolve the light boxes.
      // Measure its gradient once, apart from ink, then keep only coherent bands.
      const mid = medianLab(columns.slice(round(w * .15), round(w * .85)));
      const diameter = median(width.slice(start, end));
      const across = range(47, i => {
        const x = clamp(round(axis + ((i + .5) / 47 - .5) * diameter - .5), PAD + 1, w - PAD - 2);
        return medianLab(columns.slice(x - 1, x + 2)).map((v, q) => round(v - mid[q]));
      });
      const vertical = range(b - a, j => {
        const y = j + a;
        const points = [];
        for (let x = spans.l[y] + 3; x < spans.r[y] - 3; x++) {
          const i = y * w + x;
          if (mask[i])
            points.push(columns[x].map((v, q) => L[3 * i + q] - v));
        }
        const delta = medianLab(points);
        const uniform = quantile(points.map(v => dE(delta, v)), .64) < 9;
        if (!uniform && j > (b - a) * .08 && j < (b - a) * .92)
          return mid;
        return mid.map((v, q) => v + delta[q]);
      });
      // Clear bases do not inherit the tint of the barrel's vertical reflections.
      if (kind === 'body' && mid[0] < 80 && vertical.slice(-10).some(c => c[0] > 85) && !bottom) {
        const boundary = vertical.findIndex((c, i) => i > vertical.length * .78 && c[0] > mid[0] + 20);
        if (boundary > 0 && vertical.length - boundary > 6) {
          const foot = fillOf(L, full, spans, w, a + boundary, b, 6, 9);
          part.band = { at: round(1000 * boundary / (b - a)), fill };
          part.fill = foot;
          vertical.length = boundary;
        }
      }
      fill.down = stopsOf(vertical, 16).map(([t, c]) => [t, hexOf(c)]);
      fill.across = across;
      delete fill.levels;
    }
    if (kind === 'body' && bottom) {
      // A small amount of pale ink can dominate a row where several large
      // letters line up. Smooth isolated light bands in otherwise even tubes.
      const colors = fill.down.map(([, c]) => labOfHex(c));
      const mid = medianLab(colors);
      if (quantile(colors.map(c => dE(c, mid)), .7) < 7 && mid[0] > 55) {
        fill.down = fill.down.filter(([t], i) => t < 80 || t > 930 || colors[i][0] < mid[0] + 3);
      }
    }
    if (kind === 'body' && tube === 'airless') {
      // A black header above a bright panel is a hard colour change. Keep it
      // separate from the barrel, and exclude the wide black strokes below it.
      const level = y => median(range(round(w * .44), i => L[(y * w + round(w * .28) + i) * 3]));
      const header = range(round((b - a) * .35), i => i + a + round((b - a) * .15));
      const border = header.find(y => level(y) > 50 && level(y - 7) < 44 && level(y + 9) > 58 && level(y + 16) > 58);
      if (border && level(a + round((b - a) * .10)) < 45) {
        const usePanel = full.map((v, i) => v && !ink[i] && L[i * 3] > 40 ? 1 : 0);
        part.band = { at: round(1000 * (border - a) / (b - a)), fill: fillOf(L, use, spans, w, a, border, 10, 9) };
        part.fill = fillOf(L, usePanel, spans, w, border, b, 12, 9);
      }
    }
    if (kind === 'cap' && tube === 'airless') {
      // The central column seen through the lid belongs to the pump. Measure
      // the outer rim separately so it stays transparent when removed.
      const sample = (u) => medianLab(range(b - a - 20, i => [0, 1, 2].map(q => L[((a + 10 + i) * w + round(axis + u * medianWidth)) * 3 + q])));
      const medianWidth = median(width.slice(start, end));
      const center = medianLab([-.18, 0, .18].map(sample));
      const edge = medianLab([-.42, -.39, .39, .42].map(sample));
      const stripes = range(23, i => sample((i - 11) * .031));
      part.piston = { down: [[0, hexOf(center)], [1000, hexOf(center)]], across: stripes.map(c => c.map((v, i) => round(v - center[i]))) };
      part.fill = { down: [[0, hexOf(edge)], [1000, hexOf(edge)]], across: range(9, () => [0, 0, 0]) };
    }
    item.parts.push(part);
  }
  if (tube === 'gloss') {
    const c = medianLab(range(51, j => [0, 1, 2].map(q => L[(round(h * .64 + j) * w + round(axis - diameter * .19)) * 3 + q])));
    if (!square && c[1] > 5) {
      guesses.shade = hexOf(c);
      item.shadeSource = 'liquid';
    } else guesses.shade = '#e6b1ae';
  }
  if (Buffer.byteLength(JSON.stringify(item)) > 15000)
    flags.push('print too large');
  return item;
}
