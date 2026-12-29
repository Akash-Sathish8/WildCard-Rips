/** Redraws a fitted item as a flat front view. */
import { labOfHex, rgbOf } from './image.mjs';
import { acrossAt, stopAt } from './perfume.mjs';
import { coverage, parsePath } from './trace.mjs';
import { PAD } from './view.mjs';

/** The item as RGBA, `h` pixels tall including PAD empty pixels all round. */
export function draw(item, w, h) {
  const k = (h - PAD * 2) / 4000;
  const x0 = PAD - item.left * k;
  const put = (path) => parsePath(path).map((l) => l.map(([x, y]) => [x * k + x0, h - PAD - y * k]));
  const rgb = new Float32Array(w * h * 3);
  const alpha = new Float32Array(w * h);
  for (const p of item.parts) {
    const loops = put(p.path);
    const cov = coverage(loops, w, h);
    const down = p.fill.down.map(([t, c]) => [t, labOfHex(c)]);
    const y0 = h - PAD - p.top * k;
    const y1 = h - PAD - p.foot * k;
    for (let y = Math.max(0, Math.floor(y0) - 1); y < Math.min(h, y1 + 1); y++) {
      let a = 0;
      let b = w - 1;
      while (a < w && cov[y * w + a] < 0.5) a++;
      while (b > a && cov[y * w + b] < 0.5) b--;
      const c = stopAt(down, ((y + 0.5 - y0) / (y1 - y0)) * 1000);
      const n = p.fill.across.length;
      for (let x = 0; x < w; x++) {
        const q = cov[y * w + x];
        if (!q) continue;
        const u = Math.max(0, Math.min(n - 1, ((x + 0.5 - a) / (b - a + 1)) * n - 0.5));
        const s = acrossAt(p.fill, (y + 0.5 - y0) / (y1 - y0), u);
        const col = rgbOf([Math.max(0, Math.min(100, c[0] + s[0])), c[1] + s[1], c[2] + s[2]]);
        const o = y * w + x;
        const sum = Math.min(1, alpha[o] + q);
        const mix = sum ? Math.min(1, q / sum) : 0;
        for (let z = 0; z < 3; z++) rgb[o * 3 + z] += (col[z] - rgb[o * 3 + z]) * mix;
        alpha[o] = sum;
      }
    }
  }
  for (const p of item.art) {
    const c = [1, 3, 5].map((i) => parseInt(p.color.slice(i, i + 2), 16));
    const cov = coverage(put(p.path), w, h);
    for (let i = 0; i < w * h; i++) if (cov[i]) for (let z = 0; z < 3; z++) rgb[i * 3 + z] += (c[z] - rgb[i * 3 + z]) * Math.min(1, cov[i]);
  }
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], alpha[i] * 255], i * 4);
  return { w, h, d };
}
