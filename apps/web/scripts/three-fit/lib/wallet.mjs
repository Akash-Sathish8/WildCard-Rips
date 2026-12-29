/** One wallet photo to outline, type, fold, leather, stitching and logo. */
import { alphaMask, dE, hexOf, labPlane, median, medianLab, quantile } from './image.mjs';
import { erode, traceArt } from './art.mjs';
import { fillOf, outlineOf } from './perfume.mjs';
import { UNITS } from './trace.mjs';
import { mirrorLine, PAD, rowSpans } from './view.mjs';

const r2 = (v) => Math.round(v * 100) / 100;
const guess = (value, confidence) => ({ value, confidence: r2(Math.max(0, Math.min(1, confidence))), by: 'script' });

/** The shop's words settle most types; the outline only has to agree. */
export function walletType(title, named, aspect) {
  const t = title.toLowerCase();
  const hit = [
    [/money clip/, 'money clip'],
    [/trifold/, 'trifold'],
    [/passport|document/, 'document holder'],
    [/bi-?fold card/, 'bifold'],
    [/card (case|holder|pocket|sleeve|wallet)|cardholder/, 'card holder'],
    [/zip|long|continental|checkbook/, 'long or zip'],
    [/bi-?fold|billfold|flip/, 'bifold'],
  ].find(([re]) => re.test(t));
  const from = hit?.[1] ?? named ?? (aspect > 1.7 || aspect < 0.62 ? 'long or zip' : 'bifold');
  let sure = hit ? 0.9 : named ? 0.6 : 0.4;
  if (from === 'long or zip' && aspect > 0.75 && aspect < 1.4) sure -= 0.2;
  if (from !== 'long or zip' && (aspect > 1.8 || aspect < 0.5)) sure -= 0.3;
  return { value: from, confidence: r2(sure), by: hit ? 'name' : named ? 'text model' : 'script' };
}

/** Dashes that run beside an edge: how strongly a line `d` pixels in alternates, for each side. */
function stitches(L, mask, w, h, spans) {
  const y0 = PAD;
  const y1 = h - PAD;
  const side = { left: [], right: [], top: [], bottom: [] };
  const reach = Math.round(Math.min(w, h) * 0.07);
  const tops = new Int32Array(w).fill(-1);
  const feet = new Int32Array(w).fill(-1);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (mask[y * w + x]) [tops[x], feet[x]] = [tops[x] < 0 ? y : tops[x], y];
  for (let d = 3; d <= reach; d++) {
    const run = { left: [], right: [], top: [], bottom: [] };
    for (let y = Math.round(y0 + (y1 - y0) * 0.15); y < y0 + (y1 - y0) * 0.85; y++) {
      run.left.push(L[(y * w + spans.l[y] + d) * 3]);
      run.right.push(L[(y * w + spans.r[y] - 1 - d) * 3]);
    }
    for (let x = Math.round(w * 0.15); x < w * 0.85; x++) {
      run.top.push(L[((tops[x] + d) * w + x) * 3]);
      run.bottom.push(L[((feet[x] - d) * w + x) * 3]);
    }
    for (const s in run) {
      const v = run[s];
      // Energy that repeats every 3 to 12 pixels, against the line's own noise.
      const m = v.map((q, i) => q - median(v.slice(Math.max(0, i - 8), i + 9)));
      const e = m.reduce((a, q) => a + q * q, 0) / m.length;
      let best = 0;
      for (let lag = 3; lag <= 12; lag++) {
        let c = 0;
        for (let i = lag; i < m.length; i++) c += m[i] * m[i - lag];
        best = Math.max(best, c / (m.length - lag) / (e || 1));
      }
      side[s].push({ d, beat: best, power: Math.sqrt(e) });
    }
  }
  const out = {};
  for (const s in side) out[s] = side[s].reduce((a, q) => (q.beat * Math.min(1, q.power / 2) > a.score ? { score: r2(q.beat * Math.min(1, q.power / 2)), d: q.d } : a), { score: 0, d: 0 });
  return out;
}

function textureOf(L, use, w, h, title) {
  if (/monogram|gg |signature|check|logo print|supreme|intreccio|intrecciato/i.test(title) && !/vlogo/i.test(title)) return guess(/intrecc/i.test(title) ? 'weave' : 'monogram', 0.75);
  const lags = Array.from({ length: 40 }, () => [0, 0]);
  const v = [];
  let n = 0;
  let e = 0;
  const mean = new Float32Array(w * h);
  for (let y = 5; y < h - 5; y++)
    for (let x = 5; x < w - 5; x++) {
      const i = y * w + x;
      if (use[i]) mean[i] = L[i * 3] - (L[(i - 5) * 3] + L[(i + 5) * 3] + L[(i - 5 * w) * 3] + L[(i + 5 * w) * 3]) / 4;
    }
  for (let y = 8; y < h - 8; y += 2)
    for (let x = 8; x < w - 48; x += 2) {
      const i = y * w + x;
      if (!use[i]) continue;
      v.push(Math.abs(mean[i]));
      e += mean[i] ** 2;
      n++;
      for (let q = 6; q < 40; q++)
        if (use[i + q]) {
          lags[q][0] += mean[i] * mean[i + q];
          lags[q][1]++;
        }
    }
  const power = median(v);
  const beat = Math.max(...lags.slice(6).map(([s, c]) => (c > n * 0.3 ? s / c / (e / n || 1) : 0)));
  if (beat > 0.35 && power > 1.2) return guess('weave', 0.35 + beat * 0.5);
  return power > 1.1 ? guess('grain', 0.4 + Math.min(0.35, (power - 1.1) / 5)) : guess('smooth', 0.45 + Math.min(0.35, (1.1 - power) / 2.5));
}

/**
 * Card slots: lines from one side to the other where the leather steps, straight, slanted or in a V.
 * Each comes back as a few points from left to right.
 */
export function slotsOf(L, use, w, h, to) {
  const N = 28;
  const [x0, x1] = [PAD + (w - PAD * 2) * 0.05, w - PAD - (w - PAD * 2) * 0.05];
  const tall = h - PAD * 2;
  const g = Array.from({ length: N }, (_, i) => {
    const row = new Float32Array(h).fill(NaN);
    for (let y = PAD + 2; y < h - PAD - 2; y++) {
      const v = [];
      for (let x = Math.round(x0 + ((x1 - x0) * i) / N); x < x0 + ((x1 - x0) * (i + 1)) / N; x++) if (use[y * w + x]) v.push(L[(y * w + x) * 3]);
      if (v.length > 2) row[y] = median(v);
    }
    return Float32Array.from(row, (_v, y) => {
      const s = Math.abs((row[y + 1] + row[y + 2] - row[y - 1] - row[y - 2]) / 2);
      return Number.isFinite(s) ? s : 0;
    });
  });
  const noise = median(g.map((r) => median(Array.from(r.slice(PAD + 6, h - PAD - 6))))) || 0.3;
  const top = PAD + Math.round(tall * 0.025);
  const low = PAD + Math.round(tall * 0.52);
  const step = Math.max(2, Math.round(((x1 - x0) / N) * 0.5));
  const out = [];
  let best = null;
  while (out.length < 4) {
    let cost = Float32Array.from({ length: h }, (_, y) => (y >= top && y < low ? g[0][y] : -1e6));
    const from = [];
    for (let i = 1; i < N; i++) {
      const next = new Float32Array(h).fill(-1e6);
      const back = new Int16Array(h);
      for (let y = top; y < low; y++)
        for (let d = -step; d <= step; d++) {
          const c = (cost[y + d] ?? -1e6) - Math.abs(d) * noise * 0.25;
          if (c > next[y]) [next[y], back[y]] = [c, y + d];
        }
      for (let y = top; y < low; y++) next[y] += Math.min(g[i][y], noise * 14);
      cost = next;
      from.push(back);
    }
    let y = top;
    for (let q = top; q < low; q++) if (cost[q] > cost[y]) y = q;
    const line = [y];
    for (let i = N - 2; i >= 0; i--) line.unshift((y = from[i][y]));
    const force = line.map((q, i) => g[i][q]);
    best ??= median(force);
    if (median(force) < Math.max(1, noise * 3, best * 0.4) || force.filter((f) => f > noise * 1.8).length < N * 0.82) break;
    out.push(line);
    const gap = Math.max(4, Math.round(tall * 0.045));
    line.forEach((q, i) => g[i].fill(0, Math.max(0, q - gap), q + gap + 1));
    // Slots never cross.
    if (out.some((o) => o !== line && Math.sign(o[0] - line[0]) !== Math.sign(o[N - 1] - line[N - 1]))) {
      out.pop();
      break;
    }
  }
  return out
    .sort((a, b) => a[N >> 1] - b[N >> 1])
    .map((line) => [0, 4, 9, 13.5, 18, 23, 27].map((i) => to([x0 + ((x1 - x0) * (i + 0.5)) / N, (line[Math.floor(i)] + line[Math.ceil(i)]) / 2]).map(Math.round)));
}

export function fitWallet(img, title, named) {
  const { w, h } = img;
  const mask = alphaMask(img);
  const spans = rowSpans(mask, w, h);
  const { score: symmetry } = mirrorLine(spans);
  const foot = h - PAD;
  const k = UNITS / (foot - PAD);
  const axis = w / 2;
  const to = ([x, y]) => [(x + 0.5 - axis) * k, (foot - y - 0.5) * k];
  const aspect = (w - PAD * 2) / (h - PAD * 2);
  const L = labPlane(img);
  const soft = Float32Array.from({ length: w * h }, (_, i) => img.d[i * 4 + 3] / 255);
  const outline = outlineOf(soft, w, h, PAD, foot, true, true, to);
  const inner = erode(mask, w, h, Math.max(3, Math.round(Math.min(w, h) * 0.03)));
  const got = traceArt(L, inner, w, h, [PAD, PAD, w - PAD, foot], to, { colors: 4, budget: 9000 });
  const use = Uint8Array.from(inner, (v, i) => (v && !got.ink[i] ? 1 : 0));
  const px = [];
  for (let i = 0; i < w * h; i += 7) if (use[i]) px.push([L[i * 3], L[i * 3 + 1], L[i * 3 + 2]]);
  const leather = medianLab(px);
  const seams = stitches(L, mask, w, h, spans);
  const order = Object.entries(seams).sort((a, b) => a[1].score - b[1].score);
  const type = walletType(title, named, aspect);
  // The fold is the long side with no seam; upright wallets fold on the left, wide ones may fold on top.
  const sides = type.value === 'money clip' || type.value === 'bifold' || type.value === 'trifold' ? ['left', 'right', 'top'] : [];
  const bare = order.find(([s]) => sides.includes(s));
  const sewn = Object.values(seams).filter((s) => s.score > 0.3);
  const gap = bare ? median(sides.map((s) => seams[s].score)) - bare[1].score : 0;
  let thread = null;
  if (sewn.length) {
    const line = [];
    for (let y = Math.round(h * 0.2); y < h * 0.8; y++) for (const [s, x] of [['left', spans.l[y] + seams.left.d], ['right', spans.r[y] - 1 - seams.right.d]]) if (seams[s].score > 0.3) line.push([L[(y * w + x) * 3], L[(y * w + x) * 3 + 1], L[(y * w + x) * 3 + 2]]);
    if (line.length) {
      const far = line.sort((p, q) => dE(q, leather) - dE(p, leather)).slice(0, Math.ceil(line.length / 4));
      thread = hexOf(medianLab(far));
    }
  }
  return {
    width: Math.round((w - PAD * 2) * k),
    left: Math.round((PAD - axis) * k),
    symmetry: r2(symmetry),
    split: { confidence: 1 },
    parts: [{ kind: 'leather', path: outline, top: UNITS, foot: 0, width: Math.round((w - PAD * 2) * k), fill: fillOf(L, use, spans, w, PAD, foot, 10, 9) }],
    art: got.art.map((p) => ({ on: 'leather', ...p })),
    print: { confidence: r2(got.confidence) },
    wallet: {
      type,
      fold: sides.length ? (gap > 0.15 ? guess(bare[0], 0.4 + gap) : guess('left', 0.35)) : guess('none', type.confidence),
      ...(type.value === 'card holder' ? { slots: slotsOf(L, use, w, h, to) } : {}),
      leather: hexOf(leather),
      evenness: r2(1 - Math.min(1, (quantile(px.map((p) => p[0]), 0.9) - quantile(px.map((p) => p[0]), 0.1)) / 60)),
      texture: textureOf(L, use, w, h, title),
      stitching: { sides: Object.entries(seams).filter(([, s]) => s.score > 0.3).map(([s]) => s), inset: sewn.length ? Math.round(median(sewn.map((s) => s.d)) * k) : 0, color: thread, confidence: r2(sewn.length ? Math.min(0.8, median(sewn.map((s) => s.score)) + 0.2) : 0.5) },
    },
  };
}

/** Additional evidence for a previously unclassified closed wallet. Don't infer a zip
 * merely from the combined "long or zip" category. Look for the row of teeth. */
export function walletDetails(item, img) {
  const { w, h } = img;
  const L = labPlane(img);
  const wallet = item.wallet;
  if (wallet.fold.value !== 'none' || item.flags.length || !['smooth', 'grain'].includes(wallet.texture.value)) return;
  const mask = alphaMask(img);
  const spans = rowSpans(mask, w, h);
  const k = UNITS / (h - 2 * PAD);
  if (wallet.type.value === 'long or zip') {
    const top = /top zip/i.test(item.title);
    const rail = [];
    for (let y = PAD + 3; y < h * 0.22; y++) {
      const edges = [];
      for (let x = Math.round(w * 0.1); x < w * 0.9; x++) {
        const i = y * w + x;
        if (mask[i] && mask[i + 2]) edges.push(Math.abs(L[i * 3] - L[(i + 2) * 3]));
      }
      if (edges.length > w * 0.68) rail.push({ y, power: median(edges) });
    }
    rail.sort((a, b) => b.power - a.power);
    if (!rail.length || (!top && rail[0].power < 9)) return;
    const y = top ? spans.l.findIndex((x, j) => spans.r[j] - x > w * 0.8) : rail[0].y;
    if (y < h * 0.045 || y > h * 0.2) return;
    const x = top ? (spans.l[PAD + 3] + spans.r[PAD + 3]) / 2 : w * 0.89;
    if (!top && /folded/i.test(item.title)) wallet.fold = guess('left', 0.55);
    wallet.zip = { top, start: Math.round((x - w / 2) * k), at: Math.round((h - PAD - y) * k), brass: top, by: 'script', confidence: 0.6 };
  } else if (['bifold', 'document holder'].includes(wallet.type.value)) {
    const slots = slotsOf(L, mask, w, h, ([x, y]) => [(x - w / 2) * k, (h - PAD - y) * k]);
    if (slots.length >= 2 && !/\bID\b/i.test(item.title) && item.art.every((a) => a.kind !== 'panel')) {
      wallet.slots = slots;
      wallet.type = guess('card holder', 0.65);
    }
  }
}
