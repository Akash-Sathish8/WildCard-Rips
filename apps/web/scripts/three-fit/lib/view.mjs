/** Straightens a product photo: drops anything standing beside the item, undoes a small tilt, crops tight. */
import { alphaMask, bbox, median, pieces, warp } from './image.mjs';

export const PAD = 2;

/** Leftmost and rightmost item pixel of every row (-1 when empty). */
export function rowSpans(mask, w, h, x0 = 0, x1 = w) {
  const l = new Int32Array(h).fill(-1);
  const r = new Int32Array(h).fill(-1);
  for (let y = 0; y < h; y++) {
    for (let x = x0; x < x1; x++)
      if (mask[y * w + x]) {
        if (l[y] < 0) l[y] = x;
        r[y] = x + 1;
      }
  }
  return { l, r };
}

/** Best vertical mirror line of the spans and how well they mirror (0..1). */
export function mirrorLine({ l, r }) {
  const rows = [...l.keys()].filter((y) => l[y] >= 0);
  if (!rows.length) return { axis: 0, score: 0 };
  const start = Math.round(median(rows.map((y) => l[y] + r[y])));
  const wide = Math.max(...rows.map((y) => r[y] - l[y]));
  let best = { axis: start / 2, score: 0 };
  for (let s = start - Math.ceil(wide * 0.2); s <= start + Math.ceil(wide * 0.2); s++) {
    let both = 0;
    let any = 0;
    for (const y of rows) {
      const a = s - r[y];
      const b = s - l[y];
      const i = Math.max(0, Math.min(b, r[y]) - Math.max(a, l[y]));
      both += i;
      any += 2 * (r[y] - l[y]) - i;
    }
    if (both / any > best.score) best = { axis: s / 2, score: both / any };
  }
  return best;
}

/** Where a box or second item joins the first, seen as two halves that each mirror better than the whole. */
export function splitBeside(mask, w, h) {
  const whole = mirrorLine(rowSpans(mask, w, h)).score;
  if (whole > 0.9) return null;
  const [x0, , x1] = bbox(mask, w, h);
  let best = null;
  for (let c = Math.round(x0 + (x1 - x0) * 0.2); c < x0 + (x1 - x0) * 0.8; c += 3) {
    const halves = [rowSpans(mask, w, h, x0, c), rowSpans(mask, w, h, c, x1)];
    const s = halves.map((q) => mirrorLine(q).score);
    const low = Math.min(...s);
    if (low > 0.93 && low > whole + 0.08 && (!best || low > best.low)) best = { low, c, halves };
  }
  if (!best) return null;
  return livelier(best.halves) ? [best.c, x1] : [x0, best.c];
}

/** Which of two silhouettes is the item: a box keeps one width all the way up. */
function livelier(halves) {
  const vary = halves.map(({ l, r }) => {
    const v = [...l.keys()].filter((y) => l[y] >= 0).map((y) => r[y] - l[y]);
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) / m;
  });
  return vary[1] > vary[0] ? 1 : 0;
}

/** Least-squares slope of points, ignoring the worst fifth. */
function slope(pts) {
  let use = pts;
  let m = 0;
  for (let k = 0; k < 3; k++) {
    const ax = use.reduce((a, p) => a + p[0], 0) / use.length;
    const ay = use.reduce((a, p) => a + p[1], 0) / use.length;
    const d = use.reduce((a, p) => a + (p[0] - ax) ** 2, 0);
    if (!d) return 0;
    m = use.reduce((a, p) => a + (p[0] - ax) * (p[1] - ay), 0) / d;
    const off = (p) => Math.abs(p[1] - ay - m * (p[0] - ax));
    use = [...use].sort((p, q) => off(p) - off(q)).slice(0, Math.ceil(use.length * 0.8));
  }
  return m;
}

/** Degrees the item leans. Bottles: drift of the middle of each row. Flat goods: lean of all four edges. */
export function lean(mask, w, h, flat) {
  const { l, r } = rowSpans(mask, w, h);
  const rows = [...l.keys()].filter((y) => l[y] >= 0);
  const cut = rows.slice(Math.floor(rows.length * 0.12), Math.ceil(rows.length * 0.88));
  if (cut.length < 20) return 0;
  if (!flat) return (-Math.atan(slope(cut.map((y) => [y, (l[y] + r[y]) / 2]))) * 180) / Math.PI;
  const [x0, , x1] = bbox(mask, w, h);
  const top = [];
  const bottom = [];
  for (let x = Math.round(x0 + (x1 - x0) * 0.15); x < x0 + (x1 - x0) * 0.85; x++) {
    let a = 0;
    let b = h - 1;
    while (a < h && !mask[a * w + x]) a++;
    while (b > a && !mask[b * w + x]) b--;
    top.push([x, a]);
    bottom.push([x, b]);
  }
  const all = [slope(top), slope(bottom), -slope(cut.map((y) => [y, l[y]])), -slope(cut.map((y) => [y, r[y]]))];
  const mid = median(all);
  return all.filter((s) => Math.abs(s - mid) < 0.02).length >= 3 ? (Math.atan(mid) * 180) / Math.PI : 0;
}

/** How to look at the photo: columns to keep, degrees to turn back, then the tight box. */
export function findView(img, flat) {
  const mask = alphaMask(img);
  const { list } = pieces(mask, img.w, img.h);
  if (!list.length) throw new Error('empty photo');
  list.sort((a, b) => b.n - a.n);
  let main = list[0];
  const rival = list[1];
  if (!flat && rival && rival.n > main.n * 0.35 && (rival.x0 > main.x1 || rival.x1 < main.x0)) main = [main, rival][livelier([main, rival].map((p) => rowSpans(mask, img.w, img.h, p.x0, p.x1 + 1)))];
  const beside = list.filter((p) => p !== main && p.n > main.n * 0.05 && (p.x0 > main.x1 || p.x1 < main.x0));
  let keep = [0, img.w];
  for (const p of beside) keep = p.x0 > main.x1 ? [keep[0], Math.min(keep[1], p.x0)] : [Math.max(keep[0], p.x1 + 1), keep[1]];
  const flags = beside.length ? ['second item beside'] : [];
  // An off-centre cap above one uninterrupted slab is not a box standing beside it.
  const body = rowSpans(mask, img.w, img.h);
  const broad = [...body.l.keys()].filter((y) => body.r[y] - body.l[y] >= (main.x1 - main.x0) * 0.96);
  if (!flat && !beside.length && broad.length < (main.y1 - main.y0) * 0.65) {
    const cut = splitBeside(mask, img.w, img.h);
    if (cut) {
      keep = cut;
      flags.push('box beside');
    }
  }
  const only = apply(img, { keep, turn: 0, box: [0, 0, img.w, img.h] });
  let turn = lean(alphaMask(only), img.w, img.h, flat);
  if (Math.abs(turn) < 0.25 || Math.abs(turn) > 8) turn = 0;
  if (flat && !turn) turn = walletRoll(alphaMask(only), img.w, img.h) ?? 0;
  if (turn && !flat) {
    const was = mirrorLine(rowSpans(alphaMask(only), img.w, img.h)).score;
    const now = apply(img, { keep, turn, box: [0, 0, img.w, img.h] });
    if (mirrorLine(rowSpans(alphaMask(now), img.w, img.h)).score < was + 0.002) turn = 0;
  }
  turn = Math.round(turn * 100) / 100;
  const border = Math.abs(turn) > 8 ? Math.ceil(Math.hypot(img.w, img.h) / 2) : 20;
  const full = apply(img, { keep, turn, box: [-border, -border, img.w + border, img.h + border] });
  const m = alphaMask(full);
  const big = pieces(m, full.w, full.h);
  const top = Math.max(...big.list.map((p) => p.n));
  const ok = new Set(big.list.filter((p) => p.n > top * 0.004).map((p) => p.id));
  for (let i = 0; i < m.length; i++) m[i] = ok.has(big.id[i]) ? 1 : 0;
  const [x0, y0, x1, y1] = bbox(m, full.w, full.h);
  return { view: { keep, turn, box: [x0 - border, y0 - border, x1 - border, y1 - border] }, flags };
}

/** The photo seen through a view. The box is given PAD empty pixels all round when it is a tight one. */
export function apply(img, { keep, turn, box }, pad = 0) {
  const w = box[2] - box[0] + pad * 2;
  const h = box[3] - box[1] + pad * 2;
  const c = Math.cos((turn * Math.PI) / 180);
  const s = Math.sin((turn * Math.PI) / 180);
  const cx = img.w / 2;
  const cy = img.h / 2;
  const src = { ...img };
  if (keep[0] > 0 || keep[1] < img.w) {
    src.d = Uint8Array.from(img.d);
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (x < keep[0] || x >= keep[1]) src.d[(y * img.w + x) * 4 + 3] = 0;
  }
  if (!turn) {
    const d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      const v = y + box[1] - pad;
      if (v < 0 || v >= img.h) continue;
      const a = Math.max(0, box[0] - pad);
      const b = Math.min(img.w, box[0] - pad + w);
      d.set(src.d.subarray((v * img.w + a) * 4, (v * img.w + b) * 4), (y * w + a - box[0] + pad) * 4);
    }
    return { w, h, d };
  }
  return warp(src, w, h, (x, y) => {
    const u = x + box[0] - pad - cx;
    const v = y + box[1] - pad - cy;
    return [c * u - s * v + cx, s * u + c * v + cy];
  });
}

/** Long vertical crease between the narrow side and the front of a rectangular bottle.
 * In weak perspective, side/front = depth/width * tan(yaw). Require agreement between
 * separate bands so a label, a glint or a crooked outer edge alone cannot set the camera. */
export function sideView(L, spans, w, a, b, depth) {
  const votes = [];
  for (let j = 0; j < 5; j++) {
    const row = new Float32Array(201);
    for (let t = 0; t < 15; t++) {
      const y = Math.floor(a + (b - a) * (0.08 + (j + t / 15) * 0.168));
      const l = spans.l[y];
      const width = spans.r[y] - l;
      if (width < 80) continue;
      for (let i = 0; i <= 200; i++) {
        const d = Math.min(i, 200 - i);
        if (d < 14 || d > 65) continue;
        const x = l + Math.round(width * i / 200);
        const p = 3 * (y * w + x);
        const delta = (k) => L[p - 6 + k] - L[p + 6 + k];
        row[i] += Math.min(45, Math.hypot(delta(0), delta(1), delta(2))) / 15;
      }
    }
    const peak = Math.max(...row);
    if (peak > 5) votes.push(row.map((v) => v / peak));
  }
  if (votes.length < 4) return null;
  // A label can outshine the crease in some bands. Count the strongest nearby
  // vote in each band, keeping its strength relative to that band's best edge.
  const support = Array.from(votes[0], (_, i) => {
    const local = votes.map((row) => Math.max(...row.subarray(Math.max(0, i - 2), i + 3)));
    return local.filter((n) => n > 0.55).length >= 4 ? local.reduce((n, v, j) => n + v + votes[j][i], 0) : 0;
  });
  const i = support.indexOf(Math.max(...support));
  if (!i) return null;
  const side = Math.min(i, 200 - i) / 200;
  const yaw = Math.atan(side / (1 - side) / depth) * Math.sign(100 - i);
  return { yaw: Math.round(yaw * 1000) / 1000, side, depth };
}

/** A flat rectangle rotated in its plane. Use all four sides, including narrow portrait wallets. */
export function walletRoll(mask, w, h) {
  const { l, r } = rowSpans(mask, w, h);
  const points = [];
  for (let y = 0; y < h; y++) if (l[y] >= 0) points.push([l[y], y], [r[y], y]);
  const area = mask.reduce((n, p) => n + p, 0);
  let best = 0;
  let angle = 0;
  for (let i = -180; i <= 180; i++) {
    const a = Math.PI * i / 720;
    const c = Math.cos(a);
    const s = Math.sin(a);
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of points) {
      const u = x * c + y * s;
      const v = y * c - x * s;
      x0 = Math.min(x0, u);
      x1 = Math.max(x1, u);
      y0 = Math.min(y0, v);
      y1 = Math.max(y1, v);
    }
    const fill = area / ((x1 - x0) * (y1 - y0));
    if (fill > best) [best, angle] = [fill, i / 4];
  }
  return best > 0.946 ? angle : null;
}
