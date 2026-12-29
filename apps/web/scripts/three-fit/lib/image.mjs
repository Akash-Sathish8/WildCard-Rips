/** Small image kit for the 3D fitter: decode, crop, colour, filters, PNG. Plain typed arrays, no dependencies. */
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';

/** @typedef {{ w: number, h: number, d: Uint8Array | Uint8ClampedArray }} Rgba */

/** Any webp (dwebp) or other picture (ffmpeg) as RGBA. */
export function decode(file) {
  const max = { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] };
  const b = file.endsWith('.webp')
    ? execFileSync('dwebp', ['-quiet', '-pam', file, '-o', '-'], max)
    : execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-pix_fmt', 'rgba', '-c:v', 'pam', '-f', 'image2pipe', '-'], max);
  const end = b.indexOf('ENDHDR\n') + 7;
  const head = b.toString('latin1', 0, end);
  const num = (k) => Number(new RegExp(`${k} (\\d+)`).exec(head)[1]);
  return { w: num('WIDTH'), h: num('HEIGHT'), d: new Uint8Array(b.buffer, b.byteOffset + end, num('WIDTH') * num('HEIGHT') * 4) };
}

export function encodePng({ w, h, d }) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(d.buffer, d.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const crcOf = (b) => {
    let c = ~0;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return ~c >>> 0;
  };
  const chunk = (type, data) => {
    const b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, 'latin1');
    data.copy(b, 8);
    b.writeUInt32BE(crcOf(b.subarray(4, data.length + 8)), data.length + 8);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const LIN = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const cube = Float32Array.from({ length: 4097 }, (_, i) => (i / 4096 > 0.008856 ? Math.cbrt(i / 4096) : (7.787 * i) / 4096 + 16 / 116));

export function lab(r, g, b) {
  const R = LIN[r];
  const G = LIN[g];
  const B = LIN[b];
  const f = (t) => cube[Math.min(4096, Math.round(t * 4096))];
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function rgbOf([L, a, b]) {
  const y = (L + 16) / 116;
  const f = (t) => (t > 0.2069 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = f(y + a / 500) * 0.95047;
  const Y = f(y);
  const Z = f(y - b / 200) * 1.08883;
  return [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z].map((v) =>
    Math.max(0, Math.min(255, Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055)))),
  );
}

export const hexOf = (c) => '#' + rgbOf(c).map((v) => v.toString(16).padStart(2, '0')).join('');
export const labOfHex = (s) => lab(...[1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)));
export const dE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function quantile(values, q) {
  if (!values.length) return 0;
  const s = Float32Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}
export const median = (v) => quantile(v, 0.5);
export const medianLab = (pts) => [0, 1, 2].map((k) => median(pts.map((p) => p[k])));

/** Interleaved Lab plane of an RGBA picture. */
export function labPlane({ w, h, d }) {
  const out = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] > 8) out.set(lab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), i * 3);
  return out;
}

/** Bilinear sample of the picture through `map(x, y) -> [u, v]`, premultiplied so cut edges stay clean. */
export function warp(img, w, h, map) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [u, v] = map(x, y);
      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          const px = x0 + i;
          const py = y0 + j;
          if (px < 0 || py < 0 || px >= img.w || py >= img.h) continue;
          const k = (py * img.w + px) * 4;
          const q = (i ? u - x0 : 1 - u + x0) * (j ? v - y0 : 1 - v + y0) * img.d[k + 3];
          r += q * img.d[k];
          g += q * img.d[k + 1];
          b += q * img.d[k + 2];
          a += q;
        }
      if (a > 0) out.set([r / a, g / a, b / a, a], (y * w + x) * 4);
    }
  return { w, h, d: out };
}

/** Area-average shrink (or bilinear grow) to an exact size. */
export function resize(img, w, h) {
  const sx = img.w / w;
  const sy = img.h / h;
  if (sx <= 1 && sy <= 1) return warp(img, w, h, (x, y) => [(x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5]);
  const n = Math.max(1, Math.ceil(Math.max(sx, sy)));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const k = (Math.min(img.h - 1, Math.floor((y + (j + 0.5) / n) * sy)) * img.w + Math.min(img.w - 1, Math.floor((x + (i + 0.5) / n) * sx))) * 4;
          const q = img.d[k + 3];
          r += q * img.d[k];
          g += q * img.d[k + 1];
          b += q * img.d[k + 2];
          a += q;
        }
      if (a) out.set([r / a, g / a, b / a, a / n / n], (y * w + x) * 4);
    }
  return { w, h, d: out };
}

export function bbox(mask, w, h) {
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  return [x0, y0, x1 + 1, y1 + 1];
}

export function alphaMask({ w, h, d }, t = 127) {
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = d[i * 4 + 3] > t ? 1 : 0;
  return m;
}

/** 4-connected pieces: a label per pixel (0 = none) and each piece's box and size. */
export function pieces(mask, w, h) {
  const id = new Int32Array(w * h);
  const list = [];
  const stack = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || id[s]) continue;
    const p = { id: list.length + 1, n: 0, x0: w, y0: h, x1: 0, y1: 0 };
    const visit = (i) => {
      if (mask[i] && !id[i]) {
        id[i] = p.id;
        stack.push(i);
      }
    };
    visit(s);
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i - x) / w;
      p.n++;
      if (x < p.x0) p.x0 = x;
      if (x > p.x1) p.x1 = x;
      if (y < p.y0) p.y0 = y;
      if (y > p.y1) p.y1 = y;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    list.push(p);
  }
  return { id, list };
}

/** A copy of the Lab plane with small detail (lettering) removed: a coarse median, scaled back up. */
export function coarseMedian(L, mask, w, h, cell, reach) {
  const cw = Math.ceil(w / cell);
  const ch = Math.ceil(h / cell);
  const small = new Float32Array(cw * ch * 3).fill(NaN);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const i = Math.min(h - 1, y * cell + (cell >> 1)) * w + Math.min(w - 1, x * cell + (cell >> 1));
      if (mask[i]) for (let k = 0; k < 3; k++) small[(y * cw + x) * 3 + k] = L[i * 3 + k];
    }
  // Every other cell is enough for the median, and cells with no item near them need none.
  const near = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (small[(y * cw + x) * 3] === small[(y * cw + x) * 3]) for (let j = Math.max(0, y - 1); j <= Math.min(ch - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(cw - 1, x + 1); i++) near[j * cw + i] = 1;
  const mid = new Float32Array(cw * ch * 3).fill(NaN);
  const buf = new Float32Array((2 * reach + 1) ** 2);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++)
      for (let k = 0; k < 3; k++) {
        let n = 0;
        if (!near[y * cw + x]) break;
        for (let j = Math.max(0, y - reach); j <= Math.min(ch - 1, y + reach); j++)
          for (let i = Math.max(0, x - reach) + (j & 1); i <= Math.min(cw - 1, x + reach); i += 2) {
            const v = small[(j * cw + i) * 3 + k];
            if (v === v) buf[n++] = v;
          }
        if (n) mid[(y * cw + x) * 3 + k] = buf.subarray(0, n).sort()[n >> 1];
      }
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3;
      if (!mask[y * w + x]) continue;
      const u = Math.max(0, (x - (cell >> 1)) / cell);
      const v = Math.max(0, (y - (cell >> 1)) / cell);
      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      for (let k = 0; k < 3; k++) {
        let s = 0;
        let q = 0;
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 2; i++) {
            const m = mid[(Math.min(ch - 1, y0 + j) * cw + Math.min(cw - 1, x0 + i)) * 3 + k];
            const t = (i ? u - x0 : 1 - u + x0) * (j ? v - y0 : 1 - v + y0);
            if (m === m && t) {
              s += m * t;
              q += t;
            }
          }
        out[o + k] = q ? s / q : L[o + k];
      }
    }
  return out;
}

/** k-means in Lab, seeded far apart; returns centres sorted by share. */
export function cluster(pts, k, rounds = 8) {
  if (!pts.length) return [];
  const c = [medianLab(pts)];
  while (c.length < k) {
    let far = null;
    let best = 0;
    for (let i = 0; i < pts.length; i += Math.max(1, pts.length >> 9)) {
      const d = Math.min(...c.map((q) => dE(q, pts[i])));
      if (d > best) [best, far] = [d, pts[i]];
    }
    if (best < 9) break;
    c.push([...far]);
  }
  let n = [];
  for (let r = 0; r < rounds; r++) {
    const s = c.map(() => [0, 0, 0]);
    n = c.map(() => 0);
    for (const p of pts) {
      let b = 0;
      let bd = Infinity;
      for (let j = 0; j < c.length; j++) {
        const d = (p[0] - c[j][0]) ** 2 + (p[1] - c[j][1]) ** 2 + (p[2] - c[j][2]) ** 2;
        if (d < bd) [bd, b] = [d, j];
      }
      n[b]++;
      for (let q = 0; q < 3; q++) s[b][q] += p[q];
    }
    c.forEach((_, j) => n[j] && (c[j] = s[j].map((v) => v / n[j])));
  }
  return c.map((v, j) => ({ lab: v, share: n[j] / pts.length })).filter((q) => q.share > 0).sort((a, b) => b.share - a.share);
}
