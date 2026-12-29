import { simplify, signedArea2 } from '../../../src/art/ar/contour.ts';
import { warp, alphaMask, bbox, dE, cluster, hexOf, labPlane, pieces, median } from './image.mjs';
import { fillOf } from './perfume.mjs';
import { apply, mirrorLine, rowSpans } from './view.mjs';
import { contours, curvePath, smoothLoop } from './trace.mjs';

const guess = (value, confidence = 0.4) => ({ value, confidence, by: 'script' });
const round = n => Math.round(n * 1000) / 1000;

// Closed vector paths. Each subpath starts with its length and absolute move,
// then alternating dx, dy. Zigzag integers, radix 45 with continuation.
const digits = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter(c => !'"\\'.includes(c));
function integer(n) {
  let s = '';
  for (; n >= 45; n = Math.floor(n / 45)) s += digits[45 + n % 45];
  return s + digits[n];
}
export function pack(loop) {
  let s = integer(loop.length);
  const last = [0, 0];
  for (const p of loop) for (let i = 0; i < 2; i++) {
    const v = Math.round(2 * (p[i] + 0.5));
    const d = v - last[i];
    last[i] = v;
    s += integer(d < 0 ? -2 * d - 1 : 2 * d);
  }
  return s;
}

// Find repeating rows and columns of a slope display. Fit the white rules,
// leaving just coloured contours and an outline to clip the grid to.
function screenGrid(img) {
  const { w, h, d } = img;
  const traces = [new Float32Array(w), new Float32Array(h)];
  const field = new Uint8Array(w * h);
  let lawn = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const [r, g, b] = d.subarray(i * 4, i * 4 + 3);
    if (g > 70 && g > 2 * r && g > 2 * b) lawn++;
    if (x < 0.23 * w || x > 0.78 * w || y < 0.26 * h || y > 0.8 * h) continue;
    if (r > 105 && g > 120 && b > 115) { traces[0][x]++; traces[1][y]++; }
    field[i] = +(r > 90 && r > b * 0.85);
  }
  if (lawn < w * h * 0.2) return;
  const waves = traces.map(row => {
    let best = { strength: 0 };
    for (let n = 80; n <= 170; n++) {
      let a = 0, b = 0, sum = 0;
      const step = n / 10;
      const rate = Math.PI * 2 / step;
      row.forEach((v, i) => { a += v * Math.cos(i * rate); b += v * Math.sin(i * rate); sum += v; });
      const strength = Math.hypot(a, b) / sum;
      if (strength > best.strength) best = { step, offset: round(Math.atan2(b, a) / rate), strength };
    }
    return best;
  });
  if (waves.some(v => v.strength < 0.1) || Math.abs(waves[0].step - waves[1].step) > 0.5) return;
  const inside = new Uint8Array(field.length);
  for (let y = 6; y < h - 6; y++) for (let x = 6; x < w - 6; x++) {
    const i = y * w + x;
    let sum = 0;
    for (let j = -5; j <= 5; j += 2) for (let k = -5; k <= 5; k += 2) sum += field[i + k + j * w];
    inside[i] = +(sum > 14);
  }
  const loop = contours(inside, w, h, 200).sort((a, b) => b.length - a.length)[0];
  if (!loop) return;
  // Remove the lattice before tracing the coloured zones.
  const src = d.slice();
  for (let i = 0; i < inside.length; i++) if (inside[i]) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = -4; y <= 4; y += 2) for (let x = -4; x <= 4; x += 2) {
      const j = i + x + y * w;
      if (!field[j]) continue;
      const p = j * 4;
      if (src[p + 2] > 160) continue;
      r += src[p]; g += src[p + 1]; b += src[p + 2]; n++;
    }
    d.set(n < 3 ? [215, 240, 235] : [r / n, g / n, b / n], 4 * i);
  }
  return { path: pack(simplify(loop, 2)), axes: waves.map(v => [v.offset, v.step]) };
}

// High-frequency, neutral speaker cloth repeats vertically. Estimate its
// boundary and tone from the repeat instead of tracing individual threads.
function grille(img) {
  const { w, h, d } = img;
  const step = 10, nx = Math.floor(w / step), ny = Math.floor(h / step);
  const cells = new Uint8Array(nx * ny);
  let sum = 0, n = 0;
  for (let y = 1; y < ny - 1; y++) for (let x = 0; x < nx; x++) {
    let short = 0, repeat = 0, value = 0, chroma = 0;
    for (let v = 0; v < step; v++) for (let u = 0; u < step; u++) {
      const p = 4 * ((y * step + v) * w + x * step + u);
      const g = d[p + 1];
      short += Math.abs(g - d[p + 1 + 4 * w * 3]);
      repeat += Math.abs(g - d[p + 1 + 4 * w * step]);
      chroma += Math.abs(d[p] - g);
      value += g;
    }
    if (short > 1450 && repeat < short * 0.86 && chroma < 1400) {
      cells[y * nx + x] = 1;
      n++; sum += value;
    }
  }
  if (!n) return;
  const level = Math.round(sum / n / 100);
  const controls = new Uint16Array(w);
  for (let y = Math.round(h * 0.1); y < h * 0.7; y++) for (let x = 0; x < w; x++) {
    const p = 4 * (y * w + x);
    if (d[p] - d[p + 1] > 42) controls[x]++;
  }
  const region = new Uint8Array(w * h);
  for (let i = 0; i < region.length; i++) {
    const x = Math.min(nx - 1, Math.floor(i % w / step)), y = Math.floor(i / w / step);
    let count = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) count += cells[(y + a) * nx + Math.min(nx - 1, Math.max(x + b, 0))] ?? 0;
    if (controls[i % w] > 12 && y > 4 && y < ny * 0.7) continue;
    if (count >= 4) { region[i] = 1; d.set([level, level, level], i * 4); }
  }
  const keys = Array.from(controls.keys()).filter(x => controls[x] > 12);
  // Where keys run along the outside edge, keep the woven surface
  // continuous up to the narrow rubber insert.
  if (keys.length && median(keys) < w * 0.18) {
    const centre = median(keys);
    const [, start, , end] = bbox(region, w, h);
    for (let y = start; y < end; y++)for (let x = 0; x < w * 0.21; x++) {
      const dy = Math.max(0, 0.1 * h - y, y - 0.66 * h);
      region[y * w + x] = Number(Math.hypot(x - centre, dy) > w * 0.032);
    }
  }
  const path = contours(region, w, h, 55).map(l => pack(simplify(l, 4))).join('');
  const [, top, , foot] = bbox(region, w, h);
  // Sample the two end collars before replacing the cloth with a weave.
  const bands = [];
  for (const start of [0, foot]) {
    const end = start ? h : top;
    const rows = [];
    for (let y = start; y < end; y++) {
      let reds = 0;
      for (let x = 0; x < w; x++) {
        const j = 4 * (y * w + x);
        if (d[j] - d[j + 1] > 45) reds++;
      }
      if (reds > w * 0.34) rows.push(y);
    }
    if (rows.length) bands.push([round(rows[0] / h), round((rows.at(-1) + 1) / h)]);
  }
  return { path, level, top: round(top / h), foot: round(foot / h), bands };
}

// On a foreshortened spine, keep one coherent, contrasting ink. Tiny
// fragments from the trim and unreadable barcodes stay in the paper tone.
function spineInk(img, spine, lab) {
  const { w, h } = img;
  const x0 = spine.sign > 0 ? spine.seam : 0;
  const width = spine.sign > 0 ? w - x0 : spine.seam;
  const sample = [];
  for (let x = 0; x < width; x += 3)for (let y = 0; y < h; y += 3) sample.push(lab[((x + x0) + w * y) * 3]);
  const light = median(sample);
  const field = new Uint8Array(width * h);
  const ink = [];
  for (let y = 0; y < h; y++)for (let x = 0; x < width; x++) {
    const i = 3 * (w * y + x + x0);
    const c = [lab[i], lab[i + 1], lab[i + 2]];
    if ((light < 50 ? c[0] - light : light - c[0]) < 30) continue;
    field[y * width + x] = 1;
    ink.push(c);
  }
  if (!ink.length) return;
  const paths = [];
  for (const loop of contours(field, width, h, 12)) {
    const area = Math.abs(signedArea2(loop)) / 2;
    if (area < 20 || loop.some(([x, y]) => x < 0.07 * width || x > 0.93 * width || y < 0.025 * h || y > 0.975 * h)) continue;
    const pts = simplify(loop, 1.3);
    if (pts.length > 2) paths.push(pack(pts.map(([x, y]) => [x + x0, y])));
  }
  const code = paths.join('');
  if (paths.length < 8 || code.length < 550 || code.length > 2200) return;
  return [hexOf([0, 1, 2].map(k => median(ink.map(c => c[k])))), code];
}

// Paint large colour regions first. A counter in a letter is itself a smaller
// region of the background colour. This avoids tracing the same edge twice.
function artwork(img, mask, budget, shape, spine) {
  const { w, h } = img;
  const lab = labPlane(img);
  const sample = [];
  for (let i = 0; i < mask.length; i += 7) if (mask[i]) sample.push([lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]);
  const colors = cluster(sample, 14).map(p => p.lab);
  const paper = shape === 'carton';
  const warm = paper && colors[0][1] > 35 && colors[0][0] > 44;
  const embossed = paper && colors.every(c => Math.hypot(c[1], c[2]) < 7) && colors[0][0] > 65;
  const splitMetal = shape === 'fork';
  const enamel = splitMetal && colors[0][0] > 65;
  // The chromatic centre of an LCD may be larger than its dark housing.
  if (!paper && Math.hypot(...colors[0].slice(1)) > 30 && colors[1]?.[0] < 20)
    [colors[0], colors[1]] = [colors[1], colors[0]];
  const base = hexOf(colors[0]);
  const palette = [];
  const monochrome = shape === 'monitor' && colors[0][0] < 30 && colors[1]?.[1] > 30;
  for (const c of colors) {
    if (palette.every(p => dE(p, c) > (monochrome ? 33 : (paper || shape === 'tripod' || enamel) ? 0 : 12))) palette.push(c);
  }
  const foil = paper && colors[0][0] < 25 && colors[0][2] < -12 && colors.some(c => c[0] < 15 && Math.hypot(c[1], c[2]) < 6);
  const near = palette.map(c => dE(c, colors[0]) < (embossed ? 6 : paper ? 23 : shape === 'tripod' ? 5 : 12));

  const neutralPaper = paper && colors[0][0] > 75 && Math.hypot(...colors[0].slice(1)) < 9;
  const blue = neutralPaper ? palette.findIndex(c => c[2] < -30) : -1;
  const index = new Int8Array(mask.length).fill(-1);
  for (let i = 0; i < mask.length; i++) if (mask[i]) {
    let best = Infinity;
    for (let j = 0; j < palette.length; j++) {
      const c = palette[j];
      const d = (lab[3 * i] - c[0]) ** 2 + (lab[3 * i + 1] - c[1]) ** 2 + (lab[3 * i + 2] - c[2]) ** 2;
      if (d < best) { best = d; index[i] = j; }
    }
  }
  if (blue >= 0) for (let i = 0; i < index.length; i++) {
    if (mask[i] && lab[i * 3 + 2] < -20) index[i] = blue;
  }
  if (monochrome) {
    const black = palette.findIndex(c => c[0] < 8);
    if (black >= 0) for (let i = 0; i < index.length; i++) {
      const j = i * 3;
      if (mask[i] && lab[j + 2] > 5) index[i] = lab[j] > 32 ? 1 : black;
    }
  }
  // The broad housing panels have continuous illumination, not islands of
  // separate inks. Compute their background from the full rows.
  const housing = shape === 'receiver' || shape === 'overhead';
  const surface = Uint8Array.from(index, (v, i) => +(splitMetal && i > w * h * 0.53 ? !!mask[i] : !!near[v]));
  if (shape === 'monitor') for (let i = 0; i < surface.length; i++) {
    if (!mask[i]) continue;
    const u = (i % w) / w;
    if ((u < 0.125 || u > 0.875)
      && Math.abs(lab[3 * i + 1]) < 12 && Math.abs(lab[3 * i + 2]) < 12) surface[i] = 1;
  }
  const fill = fillOf(lab, housing || warm ? mask : surface, rowSpans(mask, w, h), w, 0, h, 9, 9);
  budget -= JSON.stringify(fill).length + 16;
  // At anti-aliased edges, choose the local foreground or background,
  // avoiding a separate path for every grey fringe of a glyph.
  const initial = index.slice();
  for (let i = 2 * w + 2; i < index.length - 2 * w - 2; i++) if (mask[i] && !monochrome && !enamel) {
    let low = i, high = i;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
      const p = i + x + y * w;
      if (!mask[p]) continue;
      if (lab[p * 3] < lab[low * 3]) low = p;
      if (lab[p * 3] > lab[high * 3]) high = p;
    }
    const span = lab[3 * high] - lab[3 * low];
    if (span < 32) continue;
    const t = (lab[3 * i] - lab[3 * low]) / span;
    const pick = t < (near[initial[low]] ? 0.4 : 0.55) ? low : high;
    if (Math.hypot(lab[pick * 3 + 1] - lab[i * 3 + 1], lab[pick * 3 + 2] - lab[i * 3 + 2]) < 28) index[i] = initial[pick];
  }
  // Keep the spine separate. The narrow side has much lower sampling
  // density, so preserve only resolved printing, away from the fold.
  const onSide = x => spine && (x - spine.seam) * spine.sign >= 0;
  const sideInk = paper && !embossed && spineInk(img, spine, lab);
  if (sideInk) budget -= sideInk[1].length + 15;
  if (spine) for (let i = 0; i < index.length; i++) if (onSide(i % w)) index[i] = -1;
  // Reflective lettering can span several neutral inks. Trace the
  // opaque core as a single run before estimating the surrounding foil.
  if (paper && colors[0][0] < 74 && colors[0][0] > 40 && colors[0][2] > 8) {
    const light = palette.findIndex(c => c[0] > 84 && Math.abs(c[2]) < 10);
    if (light >= 0) for (let i = 0; i < index.length; i++) {
      if (index[i] >= 0 && lab[3 * i] > 74 && Math.abs(lab[3 * i + 2]) < 10) index[i] = light;
    }
  }
  if (paper && !embossed && colors[0][0] < 70 && Math.hypot(...colors[0].slice(1)) < 5) {
    const silver = palette.length;
    palette.push([90, 0, 0]);
    near.push(false);
    for (let i = 0; i < index.length; i++) {
      if (index[i] < 0 || Math.hypot(lab[3 * i + 1], lab[3 * i + 2]) > 8) continue;
      if (i < 0.44 * h * w) index[i] = lab[3 * i] > 75 ? silver : 0;
      else if (lab[3 * i] > 82) index[i] = silver;
    }
  }
  if (embossed) {
    // A single metallic ink can grade from dark at the ends to a midtone
    // in the middle. Group its connected strokes under one colour.
    const tone = palette.length;
    palette.push([64, 0, 0]);
    near.push(false);
    for (let i = 0; i < index.length; i++) if (!onSide(i % w) && i > w * h * 0.62 && index[i] >= 0) {
      const u = (i % w) / w;
      const v = i / (w * h);
      const cutoff = 71 - 12 * Math.max(0, (u - 0.65) / 0.35) - (u > 0.72 && v < 0.78 ? 7 : 0);
      index[i] = lab[3 * i] < cutoff ? tone : 0;
    }
  }
  if (embossed) {
    const dark = palette.length - 1;
    const original = index.slice();
    for (let y = Math.ceil(h * 0.63); y < h - 4; y++)for (let x = 4; x < w - 4; x++) {
      const i = y * w + x;
      if (index[i] !== dark) continue;
      let core = false;
      for (let j = -4; j <= 4 && !core; j++) {
        core = true;
        for (let k = 0; k < 6; k++)if (original[i + j + k] !== dark) core = false;
      }
      if (!core) index[i] = 0;
    }
    const highlight = palette.length;
    palette.push([97, 0, 0], [48, 0, 0]);
    near.push(false, false);
    for (let i = 5 * w; i < w * h * 0.62; i++) if (index[i] >= 0) {
      const delta = lab[3 * i] - (lab[3 * (i - 4)] + lab[3 * (i + 4)] + lab[3 * (i - 4 * w)] + lab[3 * (i + 4 * w)]) / 4;
      if (delta > 6) index[i] = highlight;
      else if (delta < -7) index[i] = highlight + 1;
      else index[i] = 0;
    }
  }
  if (neutralPaper && !embossed) {
    const grey = palette.length;
    palette.push([33, 0, 0]);
    near.push(false);
    // Retain small neutral strokes of embossed seals, including letters
    // which occupy only one or two samples across the stroke.
    for (let i = 0; i < index.length; i++) {
      if (index[i] < 0 || onSide(i % w) || Math.hypot(lab[3 * i + 1], lab[3 * i + 2]) > 8) continue;
      if (i < 5 * w || i >= w * (h - 5)) continue;
      const l = lab[3 * i];
      if (l > 28 && l < 82 && lab[3 * i + 15] + lab[3 * i - 15] + lab[3 * (i - 5 * w)] + lab[3 * (i + 5 * w)] > 4 * l + 35) index[i] = grey;
    }
  }
  if (neutralPaper && !embossed) {
    // Black type should stay connected across a printed halftone.
    const black = palette.findIndex(c => c[0] < 25 && Math.hypot(c[1], c[2]) < 10);
    if (black >= 0) for (let i = 0; i < index.length; i++) {
      if (index[i] >= 0 && lab[3 * i] < 38 && Math.hypot(lab[3 * i + 1], lab[3 * i + 2]) < 10) index[i] = black;
    }
  }
  if (warm) for (let i = 0; i < index.length; i++) {
    if (index[i] >= 0 && lab[3 * i + 1] > 20) index[i] = 0;
  }
  const paths = [];
  for (let j = 0; j < palette.length; j++) {
    if (near[j] && j !== 0) continue;
    const field = Uint8Array.from(index, (v, i) => +(j === 0 ? !!near[v] : v === j) * +(!splitMetal || i < w * h * 0.8));
    for (const loop of contours(field, w, h, neutralPaper ? 4 : 7)) {
      const area = -signedArea2(loop) / 2;
      if (area < (neutralPaper ? 1 : 3) || (j === 0 && area > w * h * (paper ? 0.6 : 0.96))) continue;
      // A large low-contrast region touching the lower rim of a dark
      // fascia is illumination. Leave its shading to the fitted gradient.

      // Specular streaks on side walls are lighting, not printing.
      const grey = Math.hypot(palette[j][1], palette[j][2]) < 16;
      if (shape === 'loop speaker') {
        const x = median(loop.map(([x]) => x)) / w, y = median(loop.map(([, y]) => y)) / h;
        if (y > 0.412 ? (y < 0.8 || Math.abs(x - 0.5) > 0.2) : (x < 0.18 || x > 0.82 || y < 0.32)) continue;
      }
      if (shape === 'monitor' && grey && loop.some(([x, y]) => x < w * 0.117 || x > w * 0.883 || y < h * 0.022 || y > h * 0.974)) continue;

      if (warm && loop.some(([, y]) => y > 0.66 * h)) continue;
      if (warm && (area < 35 || (j === 0 && area > w * h * 0.03))) continue;
      if (neutralPaper && !embossed && grey && palette[j][0] > 46 && loop.some(([, y]) => y > h * 0.97)) continue;
      if (embossed && area < 26 && (loop[0][1] < h * 0.53 || loop[0][1] > h * 0.63)) continue;
      if (embossed && area < 340 && loop[0][1] > h * 0.68) continue;
      if (embossed && area > 0.002 * w * h && loop.some(([, y]) => y < h * 0.61)) continue;
      if (embossed && area > 0.02 * w * h && !loop.some(([, y]) => y > 0.96 * h)) continue;
      if (embossed && area > 0.005 * w * h && palette[j][0] > 69) continue;
      if (shape === 'overhead' && loop.some(([, y]) => y < 0.125 * h)) continue;
      if (housing && palette[j][0] < 55 && Math.hypot(...palette[j].slice(1)) < 22) {
        if (shape === 'receiver' || loop.some(([x, y]) => x < 0.33 * w || x > 0.67 * w || y > h * 0.54 || y < 0.13 * h)) continue;
      }
      const [l, a, b] = palette[j];
      let diff = 0;
      for (const [x, y] of loop) {
        const i = Math.floor(y) * w + Math.floor(x);
        let d = 0;
        for (const p of [i, i + 1, i + w, i + w + 1]) {
          const c = palette[index[p]];
          if (c) d = Math.max(d, (c[0] - l) ** 2 + (c[1] - a) ** 2 + (c[2] - b) ** 2);
        }
        diff += Math.sqrt(d);
      }
      const contrast = diff / loop.length;
      const clean = embossed && area > 0.01 * w * h ? loop.map(([x, y], i) => {
        for (let k = 1; k <= 5; k++) {
          const a = loop[(i + k) % loop.length], b = loop[(i - k + loop.length) % loop.length];
          x += a[0] + b[0];
          y += a[1] + b[1];
        }
        return [x / 11, y / 11];
      }) : loop;
      const points = simplify(clean, contrast > 28 ? (paper ? 0.62 : 0.72) : (paper ? 1.1 : 1.25));
      if (points.length < 3) continue;
      const path = pack(points);
      paths.push({ j, area, path, priority: (neutralPaper && l < 25 && area > 250 ? 10 : 1) * (contrast + 3) ** 1.65 * Math.pow(area, 0.72) / Math.pow(path.length, 0.65) });
    }
  }

  const reserve = shape === 'monitor' && colors[0][0] < 12 ? 720 : 0;
  budget -= reserve;
  const selected = [];
  for (const p of paths.sort((a, b) => b.priority - a.priority)) {
    if (p.path.length + 14 > budget) continue;
    selected.push(p);
    budget -= p.path.length + 14;
  }
  const inks = [];
  for (const p of selected.sort((a, b) => b.area - a.area)) {
    const color = hexOf(palette[p.j]);
    if (inks.at(-1)?.[0] === color) inks.at(-1)[1] += p.path;
    else inks.push([color, p.path]);
  }
  budget += reserve;
  // A black emblem on a near-black shell can be below the palette
  // separation but still be very clear against a uniform surround.
  if (reserve > 0) {
    const black = Uint8Array.from(mask, (m, i) => +(m && lab[i * 3] < 1.2));
    for (const loop of contours(black, w, h, 60)) {
      const area = -signedArea2(loop) / 2;
      const x = loop[0][0] / w, y = loop[0][1] / h;
      if (x < 0.2 || x > 0.8 || y < 0.2 || y > 0.8 || area < w * h * 0.001 || area > w * h * 0.03) continue;
      const path = pack(simplify(loop, 0.65));
      if (path.length + 16 > budget) continue;
      inks.push(['#000000', path]);
      budget -= path.length + 16;
    }
  }
  if (sideInk) inks.push(sideInk);
  // Detect a curved foil highlight from the brightest rows in three
  // strips on the upper panel, then describe it with a quadratic.
  let arc;
  if (foil) {
    const front = spine.sign < 0 ? spine.seam : 0;
    const width = w - (spine.sign < 0 ? spine.seam : w - spine.seam);
    const ys = [0.26, 0.5, 0.74].map(t => {
      const centre = Math.round(front + t * width);
      const peaks = [];
      for (let x = centre - 15; x <= centre + 15; x++) {
        let best = 0, y0 = 0;
        for (let y = Math.floor(h * 0.075); y < h * 0.29; y++) {
          let brightness = 0;
          for (let j = -5; j <= 5; j++) brightness += lab[3 * ((y + j) * w + x)];
          if (brightness > best) { best = brightness; y0 = y; }
        }
        peaks.push(y0);
      }
      return median(peaks);
    });
    if (ys[1] < ys[0] && ys[1] < ys[2]) arc = [front, width, ...ys];
  }
  return { base, inks, fill, arc };
}

// Level pinhole camera. Recover the common vertical edge and the heights
// at both far ends from the two lines bounding each visible plane.
export function solveBox(mask, w, h, rounded = false) {
  const columns = [];
  for (let x = 0; x < w; x++) {
    let top = 0, bottom = 0;
    while (top < h && !mask[top * w + x]) top++;
    while (bottom < h && !mask[(h - 1 - bottom) * w + x]) bottom++;
    columns.push({ x: x + 0.5, top, bottom, loss: top + bottom });
  }
  const min = Math.min(...columns.map(c => c.loss));
  let edge = median(columns.filter(c => c.loss <= min + 2).map(c => c.x));
  if (min > 0.015 * h || Math.min(edge, w - edge) < 0.03 * w) return;
  // The flat band of longest columns extends farther along the shallow
  // slope. Intersect fitted lines to avoid biasing the fold towards it.
  if (!rounded) {
    const [left, right] = [0, w].map(end => {
      const band = columns.filter(c => {
        const t = (c.x - edge) / (end - edge);
        return t > 0.22 && t < 0.86;
      });
      const slopes = band.slice(0, Math.floor(band.length / 2)).map((a, i) => {
        const b = band[i + Math.floor(band.length / 2)];
        return (b.loss - a.loss) / (b.x - a.x);
      });
      const slope = median(slopes);
      return { slope, offset: median(band.map(c => c.loss - c.x * slope)) };
    });
    const crossing = (right.offset - left.offset) / (left.slope - right.slope);
    if (left.slope < 0 && right.slope > 0 && Math.abs(crossing - edge) < 0.035 * w) edge = crossing;
  }
  const arms = [0, w].map(end => {
    const run = end - edge;
    const band = columns.filter(c => {
      const t = (c.x - edge) / run;
      return t > 0.15 && t < (rounded ? 0.72 : 0.94);
    });
    const fit = key => median(band.map(c => c[key] * run / (c.x - edge)));
    const top = fit('top'), bottom = fit('bottom');
    const loss = top + bottom;
    // Unit physical height. A vertical of image height H lies f/H away.
    return { top, loss, dx: (end - w / 2) / (h - loss) - (edge - w / 2) / h, dz: loss / (h - loss) };
  });
  const sign = edge < w / 2 ? 1 : -1;
  const [front, side] = sign === 1 ? arms.reverse() : arms;
  if (arms.some(a => a.loss < 0.012 * h || a.loss > 0.37 * h)) return;
  // Dot product of the two horizontal edges is zero. f is in image heights.
  const focal = Math.sqrt(-front.dx * side.dx / (front.dz * side.dz));
  const yaw = -sign * Math.atan2(focal * front.dz, Math.abs(front.dx));
  const horizon = (front.loss * front.top + side.loss * side.top) / (front.loss ** 2 + side.loss ** 2);
  const width = Math.hypot(front.dx, focal * front.dz);
  const depth = Math.hypot(side.dx, focal * side.dz);
  if (![width, depth, horizon, focal].every(Number.isFinite) || horizon < 0 || horizon > 1) return;
  const camera = { yaw, focal, horizon, aspect: w / h, ridge: edge / h, width, depth };
  return Object.fromEntries(Object.entries(camera).map(([k, v]) => [k, +v.toFixed(6)]));
}

// Map a position on either face into the source. The arc coordinate is
// measured in box heights along the unfolded wrapper from the near edge.
export function project(camera, arc, v) {
  const { yaw, focal, horizon, aspect, ridge } = camera;
  const front = arc * yaw <= 0;
  const x = front ? arc * Math.cos(yaw) : Math.abs(arc) * Math.sin(yaw);
  const z = front ? -arc * Math.sin(yaw) : Math.abs(arc) * Math.cos(yaw);
  const scale = focal / (focal + z);
  return [aspect / 2 + (ridge - aspect / 2 + x) * scale, horizon + (v - horizon) * scale];
}

function flatten(img, camera) {
  const { width, depth, yaw } = camera;
  const h = img.h;
  const seam = Math.round((yaw < 0 ? depth : width) * h);
  const w = seam + Math.round((yaw < 0 ? width : depth) * h);
  const atlas = warp(img, w, h, (x, y) => {
    const [u, v] = project(camera, (x + 0.5 - seam) / h, (y + 0.5) / h);
    return [u * h - 0.5, v * h - 0.5];
  });
  const mask = alphaMask(atlas);
  const { l, r } = rowSpans(mask, w, h, yaw < 0 ? seam : 0, yaw < 0 ? w : seam);
  const symmetry = Math.round(mirrorLine({ l, r }).score * 100) / 100;
  // Bleed the closest intact print through sampling gaps along the trim.
  for (let x = 0; x < w; x++) {
    let a = 0, b = h - 1;
    while (a < h && !mask[a * w + x]) a++;
    while (b >= 0 && !mask[b * w + x]) b--;
    if (a > b) continue;
    for (let y = 0; y < h; y++) if (y < a || y > b) {
      const j = (Math.max(a, Math.min(y, b)) * w + x) * 4;
      atlas.d.copyWithin((y * w + x) * 4, j, j + 4);
    }
  }
  return { atlas, symmetry, seam };
}

function boxed(item, seen, camera, shape) {
  const { atlas, symmetry, seam } = flatten(seen, camera);
  const height = 14;
  item.sourceSymmetry = item.symmetry;
  item.symmetry = symmetry;
  item.split.confidence = 0.9;
  item.model = {
    shape, camera, atlas: [atlas.w, atlas.h, seam], heightCm: guess(height),
    depthCm: guess(round(camera.depth * height), 0.8),
    inside: guess(shape === 'carton' ? 'paperboard, lift-off lid, fitted tray and four sleeves' : 'rounded housing, optical strip and solid rear')
  };
  const art = artwork(atlas, alphaMask(atlas), 14840 - Buffer.byteLength(JSON.stringify(item)), shape, { seam, sign: Math.sign(camera.yaw), span: camera.depth * seen.h });
  Object.assign(item.model, art, { back: guess(art.base) });
  return item;
}

// Detect a radar head above three separate feet. Regress the leg slope
// from two cross sections and recover its diameter perpendicular to it.
function standFit(mask, w, h, spans) {
  const join = Array.from(spans.l.keys()).find(y => y > h * 0.25 && spans.r[y] - spans.l[y] < w * 0.45);
  if (!join || join > h * 0.6) return;
  function slice(t) {
    const y = Math.round(t * h);
    const edges = [];
    for (let x = 1; x < w; x++) if (mask[w * y + x] !== mask[w * y + x - 1]) edges.push(x);
    if (edges.length !== 6) return;
    return { center: (edges[0] + edges[1]) / 2, width: edges[1] - edges[0], rear: edges[3] - edges[2] };
  }
  const a = slice(0.68), b = slice(0.88);
  if (!a || !b || a.center <= b.center) return;
  const slope = (a.center - b.center) / (h * 0.2);
  return { join: round(join / h), axis: round((w / 2 - a.center) / h), slope: round(slope), radius: round(a.width / 2 / h / Math.hypot(1, slope)), rear: round(a.rear / h) };
}

// A square watch face has short strap ends above and below it. Estimate
// the case and find the individual pushers beyond the right-hand edge.
function watchFit(spans, w, h) {
  const rows = Array.from(spans.l.keys());
  const wide = rows.filter(y => spans.r[y] - spans.l[y] > w * 0.8);
  if (!wide.length || wide[0] < h * 0.1 || wide.at(-1) > h * 0.92) return;
  const middle = rows.filter(y => Math.abs(y / h - 0.5) < 0.15);
  const edge = Math.min(...middle.map(y => spans.r[y]));
  const keys = [];
  for (let y = 0; y < h; y++) if (spans.r[y] > edge + 5) {
    const top = y;
    while (y < h && spans.r[y] > edge + 5) y++;
    if (y - top > h * 0.05) keys.push([round(top / h), round(y / h)]);
  }
  if (!keys.length || keys.length > 4 || edge < w * 0.9) return;
  return { edge: round(edge / w), top: round(wide[0] / h - 0.03), bottom: round(wide.at(-1) / h + 0.03), keys };
}

// Blind sockets on the training face. Only isolate solid, compact ovals,
// skipping print, the code, rings and features too near the outer rim.
function sockets(img) {
  const { w, h, d } = img;
  const dark = Uint8Array.from({ length: w * h }, (_, i) => +(d[i * 4 + 1] < 84 && d[i * 4 + 3] > 127));
  return pieces(dark, w, h).list.flatMap(p => {
    const a = p.x1 - p.x0 + 1, b = p.y1 - p.y0 + 1;
    const density = p.n / (a * b);
    return a > w * 0.035 && a < w * 0.12 && b > h * 0.02 && density > 0.64 && density < 0.9
      ? [[round((p.x0 + a / 2) / w), round((p.y0 + b / 2) / h), round(a / w / 2), round(b / h / 2)]] : [];
  });
}

// Support planes of a straight rounded bar. Each silhouette tangent gives
// a plane through the camera. Fit the bar and camera jointly, keeping the
// long edges parallel and the two ends identical.
function tower(mask, w, h) {
  const { l, r } = rowSpans(mask, w, h);
  const angles = Array.from({ length: 96 }, (_, i) => i * Math.PI / 48);
  for (let i = -40; i <= 40; i++) angles.push(0.002 * i, Math.PI + 0.002 * i);
  const tangents = angles.map(t => {
    const u = Math.cos(t), v = Math.sin(t);
    let support = -Infinity;
    for (let y = 0; y < h; y++) if (l[y] >= 0) {
      const x = u < 0 ? l[y] : r[y];
      support = Math.max(support, (u * (x - w / 2) + v * (h / 2 - y - Number(v < 0))) / h);
    }
    return [u, v, support];
  });
  const topVisible = r[Math.floor(h * 0.04)] - l[Math.floor(h * 0.04)] < w * 0.76;
  function loss([yaw, pitch, roll, focal, scale, x, y, width, corner, rim, depth]) {
    const c = Math.cos(yaw), s = Math.sin(yaw), a = Math.cos(pitch), b = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    let sum = 0;
    for (const [u, v, k] of tangents) {
      const q = k - x * u - y * v;
      const right = u * cr - v * sr, up = u * sr + v * cr, back = q / focal;
      const nx = right * c - up * s * b + back * s * a;
      const ny = up * a + back * b;
      const nz = -right * s - up * c * b + back * c * a;
      const radius = !topVisible && nx < 0 && nz > 0 ? 0.016 : corner;
      const extent = (width / 2 - radius) * Math.abs(nx) + (depth / 2 - radius) * Math.abs(nz) + (0.5 - rim) * Math.abs(ny)
        + (radius - rim) * Math.hypot(nx, nz) + rim * Math.hypot(nx, ny, nz);
      sum += (q - extent * scale) ** 2 * (Math.min(Math.abs(u), Math.abs(v)) < 0.01 ? 35 : 1);
    }
    const elevation = Math.sin(pitch) - 0.5 * scale / focal;
    const error = topVisible ? elevation - 0.24 : Math.max(0, elevation + 0.12);
    return sum + (topVisible ? 0.26 : 5) * error ** 2 + 0.011 * (yaw + 0.78) ** 2 + (topVisible ? 4 : 0.25) * (width - depth) ** 2;
  }
  const lo = [-0.89, 0, -0.06, 1.4, 0.83, -0.05, -0.07, 0.22, 0.025, 0.003, 0.22];
  const hi = [-0.55, 0.42, 0.06, 14, 1.07, 0.05, 0.07, 0.39, 0.095, topVisible ? 0.021 : 0.014, 0.39];
  let best, score = Infinity;
  for (const tilt of [0.05, 0.25]) {
    const p = [-0.75, tilt, 0, 3, 0.95, 0, 0, 0.3, 0.04, 0.012, 0.3];
    for (let iteration = 0; iteration < 75; iteration++) {
      for (let j = 0; j < p.length; j++) {
        const start = p[j], step = (hi[j] - lo[j]) * 0.1 * 0.93 ** iteration;
        let value = start, err = loss(p);
        for (const dir of [-1, 1]) {
          p[j] = Math.min(hi[j], Math.max(lo[j], start + dir * step));
          const trial = loss(p);
          if (trial < err) { err = trial; value = p[j]; }
        }
        p[j] = value;
      }
    }
    // Refine correlated changes (such as distance and focal length)
    // together using a bounded Nelder-Mead simplex.
    function evaluate(point) {
      const q = point.map((v, j) => Math.min(hi[j], Math.max(lo[j], v)));
      return { q, error: loss(q) };
    }
    const simplex = [evaluate(p), ...p.map((v, i) => evaluate(p.map((x, j) => j === i ? v + (v === hi[i] ? -1 : 1) * 0.04 * (hi[i] - lo[i]) : x)))];
    for (let k = 0; k < 550; k++) {
      simplex.sort((a, b) => a.error - b.error);
      const worst = simplex.pop();
      const mean = p.map((_, j) => simplex.reduce((a, b) => a + b.q[j], 0) / p.length);
      const move = t => evaluate(mean.map((v, j) => v + t * (v - worst.q[j])));
      let trial = move(1);
      if (trial.error < simplex[0].error) {
        const expand = move(2);
        if (expand.error < trial.error) trial = expand;
      } else if (trial.error >= simplex.at(-1).error) {
        const contract = move(trial.error < worst.error ? 0.5 : -0.5);
        if (contract.error < Math.min(trial.error, worst.error)) trial = contract;
        else {
          simplex.push(worst);
          for (let i = 1; i < simplex.length; i++)simplex[i] = evaluate(simplex[i].q.map((v, j) => (v + simplex[0].q[j]) / 2));
          continue;
        }
      }
      simplex.push(trial);
    }
    p.splice(0, p.length, ...simplex[0].q);
    if (loss(p) < score) { best = p; score = loss(p); }
  }
  const [yaw, pitch, roll, focal, scale, x, y, width, radius, rim, depth] = best.map(n => +n.toFixed(6));
  if (radius <= rim || score > 0.05) return;
  return { yaw, pitch, roll, focal, scale, x, y, width, radius, rim, depth, topVisible, aspect: w / h };
}

function smoothFabric(img) {
  const { w, h, d } = img;
  const src = d.slice();
  for (let i = w + 1; i < w * (h - 1) - 1; i++) {
    if (!d[i * 4 + 3]) continue;
    for (let k = 0; k < 3; k++) {
      let n = 0;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) n += src[(i + x + y * w) * 4 + k];
      d[i * 4 + k] = Math.round(n / 9);
    }
  }
}

export function fitGolf(entry, img) {
  const { id, title, heightCm, facts } = entry;
  const box = bbox(alphaMask(img), img.w, img.h);
  const view = { keep: [0, img.w], turn: 0, box };
  const seen = apply(img, view);
  const { w, h } = seen;
  const mask = alphaMask(seen);
  const spans = rowSpans(mask, w, h);
  const symmetry = Math.round(mirrorLine(spans).score * 100) / 100;
  const fill = mask.reduce((a, b) => a + b) / w / h;
  let kind = facts.Type;
  if (/speaker/i.test(title)) kind = 'Speaker';
  if (/watch/i.test(title)) kind = 'Watch';
  if (kind === 'Golf balls') kind = w / h < 0.95 && fill > 0.74 ? 'Cutaway' : 'Carton';
  const item = { v: 1, id, title, category: 'golf', brand: facts.Brand ?? null, heightCm, view, flags: [], symmetry, split: { confidence: 0 }, kind };
  const reject = why => { delete item.model; item.flags.push(why); return item; };
  let shape, height, depth, watch, stand, prism;
  if (kind === 'Carton') {
    if (fill < 0.85 || w <= h) return reject('loose balls, reflections or multiple objects');
    const camera = solveBox(mask, w, h);
    if (!camera || camera.width < 1 || camera.depth > 0.85) return reject('carton edge unclear');
    return boxed(item, seen, camera, 'carton');
  } else if (kind === 'Launch monitor' && symmetry < 0.95 && fill > 0.92 && w / h > 0.85 && w / h < 1.2) {
    const camera = solveBox(mask, w, h, true);
    if (!camera || camera.depth > 0.9) return reject('camera uncertain');
    return boxed(item, seen, camera, 'receiver');
  } else if (kind === 'GPS' && w / h < 0.62 && fill > 0.86 && symmetry >= 0.95) {
    shape = 'handheld'; height = 10; depth = 1.65;
  } else if (kind === 'Launch monitor' && symmetry >= 0.95 && fill < 0.68 && (stand = standFit(mask, w, h, spans))) {
    shape = 'tripod'; height = 15; depth = 4;
    mask.fill(0, Math.round(stand.join * h) * w);
  } else if (kind === 'Launch monitor' && symmetry >= 0.95 && fill > 0.82 && w < h) {
    shape = 'monitor';
    const compact = w / h > 0.7 || (fill < 0.92 && w / h > 0.49);
    height = compact ? 14 : 24; depth = compact ? 4 : 10;
  } else if (kind === 'Launch monitor' && symmetry >= 0.95 && w > h && fill > 0.9) {
    shape = 'overhead'; height = 19; depth = 11;
  } else if (kind === 'Speaker' && symmetry >= 0.95 && fill > 0.97 && w / h < 0.5) {
    shape = 'speaker'; height = 19; depth = round(height * w / h);
  } else if (kind === 'Speaker' && symmetry >= 0.95 && fill > 0.89 && w / h < 0.47 && (prism = tower(mask, w, h))) {
    shape = 'tower'; height = 19; depth = round(height * prism.depth);
  } else if (kind === 'Speaker' && symmetry >= 0.95 && fill > 0.65 && fill < 0.78 && spans.r[20] - spans.l[20] < w * 0.25) {
    shape = w / h > 0.7 ? 'badge speaker' : 'loop speaker';
    height = 12; depth = 4;
  } else if (kind === 'Accessory' && /divot tool|repair tool/i.test(title) && symmetry >= 0.95 && fill > 0.5 && fill < 0.7) {
    shape = 'fork'; height = 10; depth = 0.85;
  } else if (kind === 'Training aid' && /board/i.test(title) && symmetry >= 0.95 && fill > 0.87 && w / h < 0.32) {
    shape = 'board'; height = 42; depth = 1.2;
    const start = Array.from(spans.l.keys()).find(y => spans.r[y] - spans.l[y] > 0.22 * w);
    item.split.join = round(start / h);
    mask.fill(0, 0, start * w);
  } else if (kind === 'Training aid' && /cube/i.test(title) && symmetry >= 0.95 && fill > 0.98) {
    shape = 'trainer'; height = 10; depth = 9;
  } else if (kind === 'Watch' && symmetry >= 0.95 && w / h < 0.75 && (watch = watchFit(spans, w, h))) {
    shape = 'watch'; height = 6.6; depth = 5.9;
  } else {
    if (kind === 'Cutaway') return reject('cutaway layers');
    if (['Putter', 'Driver', 'Wedge', 'Golf bag'].includes(kind)) return reject('incomplete or ambiguous 3D shape');
    if (kind === 'Rangefinder') return reject('oblique optics or companion screen');
    return reject('no reliable solid from this view');
  }
  if (shape === 'badge speaker' || shape === 'loop speaker') {
    const neck = Array.from(spans.l.keys()).find(y => spans.r[y] - spans.l[y] > w * 0.25);
    item.split.join = round(neck / h);
    mask.fill(0, 0, neck * w);
  }
  const lines = contours(mask, w, h, 60).sort((a, b) => b.length - a.length);
  const outline = lines.filter((l, i) => !i || signedArea2(l) > w * h * 0.009).map(loop => {
    // Smooth stair steps along the perimeter before fitting the mould.
    const rounded = loop.map((_, i) => {
      const p = [0, 0];
      for (let j = -7; j <= 7; j++) {
        const [x, y] = loop[(i + j + loop.length) % loop.length];
        p[0] += x / 15; p[1] += y / 15;
      }
      return p;
    });
    return curvePath(smoothLoop(rounded, 1.15),
      ([x, y]) => [(x + 0.5 - w / 2) * 4000 / h, (h - y - 0.5) * 4000 / h]);
  }).join('');
  item.split.confidence = 0.9;
  const inside = {
    speaker: 'cylindrical cloth grille and end caps, sealed controls',
    'loop speaker': 'rounded grille body, ferrule and fixed cord',
    'badge speaker': 'rounded grille body and hanging tab',
    overhead: 'angled optics housing',
    handheld: 'sealed housing, corner radii, static screen and plain rear shell',
    monitor: 'sealed housing, corner radii, static optical panels and plain rear shell',
    fork: 'tapered metal tines, removable magnetic marker and recess, grip thickness',
    board: 'moulded base, hanger, reversible pile and strike depth',
    tower: 'straight speaker, rounded corners, inferred camera pose, end rounding and rear finish',
    tripod: 'sealed radar head, three pivoting legs, rear leg reach, grip and hinge stops',
    watch: 'fastened elastomer band, case thickness, key travel and plain back',
    trainer: 'solid training block, blind recesses, unmarked sides and back',
  };
  item.model = { shape, outline, heightCm: guess(height), depthCm: guess(depth), inside: guess(inside[shape]) };
  if (shape === 'fork') {
    const firstGap = Array.from(spans.l.keys()).reverse().find(y => mask[y * w + Math.floor(w / 2)]);
    if (!firstGap || firstGap > h * 0.84 || firstGap < h * 0.6) return reject('fork split unclear');
    item.model.fork = { gap: round(firstGap / h), disc: round(w / h * 0.403) };
    // Require all three cues for a folding tool, a centre pin, an offset
    // release stud and a continuous dark fork extending to the tips.
    const marks = pieces(Uint8Array.from(mask, (m, i) => +(m && seen.d[4 * i + 1] < 123)), w, h).list;
    const rivets = marks.filter(p => p.n > 0.006 * w * w && p.x1 - p.x0 < w * 0.18 && p.y1 - p.y0 < w * 0.18 && p.y0 > h * 0.45 && p.y0 < firstGap);
    const pin = rivets.find(p => Math.abs((p.x0 + p.x1) / 2 - w / 2) < w * 0.06);
    const stud = rivets.find(p => p.x1 < w * 0.4);
    const metal = marks.find(p => p.y1 > h * 0.97 && p.y0 > h * 0.5 && p.y0 < firstGap && p.x1 - p.x0 > w * 0.6);
    if (pin && stud && metal) {
      item.model.fork.pivot = guess({ y: round((pin.y0 + pin.y1) / 2 / h), cut: round((metal.y0 + 2) / h), stud: [round((stud.x0 + stud.x1) / 2 / w), round((stud.y0 + stud.y1) / 2 / h)] }, 0.68);
      item.model.inside = guess('slotted grip, pivot pin, stud release, fold direction and spring, magnetic marker');
    }
  }
  if (prism) {
    item.model.prism = prism;
    delete item.model.outline;
    smoothFabric(seen);
  }
  if (stand) {
    item.model.stand = stand;
  }
  if (watch) {
    item.model.watch = watch;
    delete item.model.outline;
  }
  if (shape === 'trainer') {
    item.model.sockets = sockets(seen);
  }
  if (shape === 'speaker') item.model.grille = grille(seen);
  if (shape.endsWith(' speaker')) smoothFabric(seen);
  if (shape === 'handheld') item.model.grid = screenGrid(seen);
  const art = artwork(seen, alphaMask(seen), 14840 - Buffer.byteLength(JSON.stringify(item)), shape);
  Object.assign(item.model, art, { back: guess(shape === 'fork' ? '#696971' : shape === 'watch' ? '#35363c' : art.base) });
  return item;
}
