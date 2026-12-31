/** Pictures for the bag fitter: read with ffmpeg, masks and outlines, patches filled in. Plain arrays. */
import { execFileSync } from 'node:child_process';

/** @typedef {{ w: number, h: number, d: Uint8ClampedArray }} Rgba */

export function decode(file) {
  const [w, h] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim().split(',').map(Number);
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  return { w, h, d: new Uint8ClampedArray(b) };
}

export const inside = (x, y, line) => {
  let is = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const [[ax, ay], [bx, by]] = [line[i], line[j]];
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) is = !is;
  }
  return is;
};
/** A box [x0, y0, x1, y1] or an outline, as an outline. */
export const poly = (a) => (typeof a[0] === 'number' ? [[a[0], a[1]], [a[2], a[1]], [a[2], a[3]], [a[0], a[3]]] : a);

/** How far (pixels) each pixel is from the nearest one where `on` is `v`: two passes, close enough. */
function distance(on, w, h, v) {
  const f = new Float32Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = !!on[i] === v ? 0 : 1e6;
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * w + x;
      if (x) f[o] = Math.min(f[o], f[o - 1] + 1);
      if (y) f[o] = Math.min(f[o], f[o - w] + 1, x ? f[o - w - 1] + D : 1e6, x < w - 1 ? f[o - w + 1] + D : 1e6);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const o = y * w + x;
      if (x < w - 1) f[o] = Math.min(f[o], f[o + 1] + 1);
      if (y < h - 1) f[o] = Math.min(f[o], f[o + w] + 1, x ? f[o + w - 1] + D : 1e6, x < w - 1 ? f[o + w + 1] + D : 1e6);
    }
  return f;
}
/** Takes away everything thinner than 2r: handles, straps, tags hanging out. */
export function opened(mask, w, h, r) {
  const shut = distance(mask, w, h, false);
  const core = Uint8Array.from(shut, (v) => (v > r ? 1 : 0));
  const back = distance(core, w, h, true);
  return Uint8Array.from(mask, (v, i) => (v && back[i] <= r + 0.7 ? 1 : 0));
}

export function largest(mask, w, h) {
  const seen = new Int32Array(w * h);
  let [best, most, id] = [0, 0, 0];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const stack = [s];
    seen[s] = ++id;
    let n = 0;
    while (stack.length) {
      const o = stack.pop(), x = o % w;
      n++;
      for (const k of [x ? o - 1 : -1, x < w - 1 ? o + 1 : -1, o - w, o + w]) if (k >= 0 && k < mask.length && mask[k] && !seen[k]) {
        seen[k] = id;
        stack.push(k);
      }
    }
    if (n > most) [most, best] = [n, id];
  }
  return Uint8Array.from(seen, (v) => (v === best && best ? 1 : 0));
}

function blurred(mask, w, h, r = 1) {
  const f = Float32Array.from(mask), g = new Float32Array(w * h);
  for (const step of [1, w])
    for (let pass = 0; pass < 2; pass++) {
      const [a, b] = [f, g];
      for (let i = 0; i < a.length; i++) {
        let s = 0;
        for (let k = -r; k <= r; k++) s += a[i + k * step] ?? 0;
        b[i] = s / (2 * r + 1);
      }
      f.set(g);
    }
  return f;
}

/** Outlines of a mask, pixels, the longest first: smooth, through the middle of its edge. */
export function traced(mask, w, h, blur = 1) {
  // A clear border, so that every outline closes.
  const W = w + 4, H = h + 4, big = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) big[(y + 2) * W + x + 2] = mask[y * w + x];
  const f = blurred(big, W, H, blur);
  const next = new Map(), at = new Map();
  const point = (a, b) => {
    const [p, q] = a < b ? [a, b] : [b, a], key = p * 2 + (q === p + 1 ? 0 : 1);
    if (!at.has(key)) {
      const t = (0.5 - f[p]) / (f[q] - f[p]);
      at.set(key, [(p % W) + (q === p + 1 ? t : 0) - 1.5, Math.floor(p / W) + (q === p + 1 ? 0 : t) - 1.5]);
    }
    return key;
  };
  for (let y = 0; y < H - 1; y++)
    for (let x = 0; x < W - 1; x++) {
      const o = y * W + x, c = [o, o + W, o + W + 1, o + 1];
      let out = -1, first = -1;
      for (let k = 0; k < 4; k++) {
        const [a, b] = [c[k], c[(k + 1) % 4]];
        if (f[a] > 0.5 === f[b] > 0.5) continue;
        const p = point(a, b);
        if (f[a] > 0.5) out = p;
        else if (out >= 0) {
          next.set(out, p);
          out = -1;
        }
        else first = p;
      }
      if (out >= 0 && first >= 0) next.set(out, first);
    }
  const loops = [];
  while (next.size) {
    const start = next.keys().next().value, line = [];
    for (let k = start; next.has(k); ) {
      const n = next.get(k);
      line.push(at.get(k));
      next.delete(k);
      k = n;
    }
    if (line.length > 8) loops.push(line);
  }
  const area = (l) => Math.abs(l.reduce((s, [x, y], i) => s + x * l[(i + 1) % l.length][1] - y * l[(i + 1) % l.length][0], 0)) / 2;
  return loops.map((l) => ({ l, a: area(l) })).sort((p, q) => q.a - p.a);
}

/** Fewer points, none further than `by` from the line. */
export function simpler(line, by) {
  const keep = new Uint8Array(line.length);
  const half = Math.floor(line.length / 2);
  const go = (a, b) => {
    let [far, at] = [by, -1];
    const [ax, ay] = line[a], [bx, by_] = line[b % line.length], l = Math.hypot(bx - ax, by_ - ay) || 1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = line[i];
      const d = Math.abs((x - ax) * (by_ - ay) - (y - ay) * (bx - ax)) / l;
      if (d > far) [far, at] = [d, i];
    }
    if (at < 0) return;
    keep[at] = 1;
    go(a, at);
    go(at, b);
  };
  keep[0] = keep[half] = 1;
  go(0, half);
  go(half, line.length);
  return line.filter((_, i) => keep[i]);
}

/** Every pixel has the colour of the nearest one well inside the item: no pale fringe, nothing clear. */
export function filled({ w, h, d }, edge = 2.4) {
  const solid = Uint8Array.from({ length: w * h }, (_, i) => (d[i * 4 + 3] > 200 ? 1 : 0));
  const deep = distance(solid, w, h, false);
  const out = new Uint8ClampedArray(d), done = Uint8Array.from(deep, (v) => (v > edge ? 1 : 0));
  // What is thinner than that keeps its own colour.
  const core = distance(done, w, h, true);
  for (let i = 0; i < done.length; i++) if (!done[i] && solid[i] && core[i] > edge + 1.5) done[i] = 1;
  let ring = [];
  for (let i = 0; i < done.length; i++) if (done[i]) ring.push(i);
  while (ring.length) {
    const next = [];
    for (const o of ring) {
      const x = o % w;
      for (const k of [x ? o - 1 : -1, x < w - 1 ? o + 1 : -1, o - w, o + w]) {
        if (k < 0 || k >= done.length || done[k]) continue;
        done[k] = 1;
        for (let c = 0; c < 3; c++) out[k * 4 + c] = out[o * 4 + c];
        next.push(k);
      }
    }
    ring = next;
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return { w, h, d: out };
}

/**
 * Takes away what lies in an outline (pixels). `from` [dx, dy]: with the surface found that far off, its light fitted
 * to what is round the hole. Without: with a smooth fill and a little grain.
 */
export function cleaned(p, line, from) {
  const { w, h, d } = p;
  const hole = [];
  const at = new Int32Array(w * h).fill(-1);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (inside(x + 0.5, y + 0.5, line)) {
    at[y * w + x] = hole.length;
    hole.push(y * w + x);
  }
  const [dx, dy] = (from ?? [0, 0]).map(Math.round);
  const src = (o, c) => {
    const x = Math.min(w - 1, Math.max(0, (o % w) + dx)), y = Math.min(h - 1, Math.max(0, Math.floor(o / w) + dy));
    return d[(y * w + x) * 4 + c];
  };
  const copy = new Uint8ClampedArray(d);
  const rims = [0, 1, 2].map((c) => (o) => (from ? d[o * 4 + c] - src(o, c) : d[o * 4 + c]));
  const usuals = rims.map((rim) => {
    const edge = hole.flatMap((o) => [o - 1, o + 1, o - w, o + w].filter((k) => at[k] < 0).map(rim)).sort((a, b) => a - b);
    return edge[edge.length >> 1] ?? 0;
  });
  // What touches the hole and is something else (a flap, a chain, the end of the bag) has no say in it.
  const own = (k) => rims.every((rim, c) => Math.abs(rim(k) - usuals[c]) < 26);
  const around = hole.map((o) => [o - 1, o + 1, o - w, o + w].filter((k) => at[k] >= 0 || own(k)));
  for (let c = 0; c < 3; c++) {
    // What has to be added to the patch: known on the edge, smooth inside.
    const v = new Float32Array(hole.length), rim = rims[c], usual = usuals[c];
    v.fill(usual);
    for (let i = 0; i < 700; i++)
      hole.forEach((o, q) => {
        const near = around[q];
        if (!near.length) return;
        let s = 0;
        for (const k of near) s += at[k] < 0 ? rim(k) : v[at[k]];
        v[q] += 1.85 * (s / near.length - v[q]);
      });
    hole.forEach((o, q) => (copy[o * 4 + c] = v[q] + (from ? src(o, c) : (((Math.sin(o * 12.9898) * 43758.5453) % 1) * 2.5))));
  }
  d.set(copy);
}

/** The colour in the middle of all in a region. */
export function median({ w, h, d }, line) {
  const c = [[], [], []];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (d[(y * w + x) * 4 + 3] > 200 && inside(x + 0.5, y + 0.5, line)) for (let k = 0; k < 3; k++) c[k].push(d[(y * w + x) * 4 + k]);
  if (!c[0].length) throw new Error('no colour there: ' + JSON.stringify(line));
  return c.map((v) => v.sort((a, b) => a - b)[v.length >> 1].toString(16).padStart(2, '0')).join('');
}

/** A patch without the light that lay over it: ready to be repeated. */
export function levelled({ w, h, d }, [x0, y0, x1, y1], keep = 0) {
  const W = Math.round(x1 - x0), H = Math.round(y1 - y0), out = new Uint8ClampedArray(W * H * 4);
  const px = (x, y, c) => d[(Math.min(h - 1, Math.round(y0) + y) * w + Math.min(w - 1, Math.round(x0) + x)) * 4 + c];
  for (let c = 0; c < 3; c++) {
    // A slope across the patch is the light; its pattern stays.
    let [m, sx, sy, xx, yy] = [0, 0, 0, 0, 0];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m += px(x, y, c);
    m /= W * H;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const [u, v, q] = [x - W / 2, y - H / 2, px(x, y, c) - m];
        sx += u * q;
        sy += v * q;
        xx += u * u;
        yy += v * v;
      }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[(y * W + x) * 4 + c] = px(x, y, c) - (1 - keep) * ((sx / xx) * (x - W / 2) + (sy / yy) * (y - H / 2));
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return { w: W, h: H, d: out };
}

/** Only this much of the photo (pixels), and in it only what is in the outline: nothing else of the picture is kept anywhere. */
export function cropped({ w, h, d }, [x0, y0, x1, y1], only) {
  const [X, Y] = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0))];
  const [W, H] = [Math.min(w, Math.ceil(x1)) - X, Math.min(h, Math.ceil(y1)) - Y], out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!only || inside(x + X + 0.5, y + Y + 0.5, only)) out.set(d.subarray(((y + Y) * w + x + X) * 4, ((y + Y) * w + x + X) * 4 + 4), (y * W + x) * 4);
  return { w: W, h: H, d: out };
}
