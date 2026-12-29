import { alphaMask } from '../lib/image.mjs';
import { contours, linePath } from '../lib/trace.mjs';

// Isoluminance contours of the visible display. Artwork is in the
// display's own coordinates, independent of the lid and the camera.
export function display(img, laptop, mini) {
  const { w, h, d } = img;
  const x0 = Math.round(w * (laptop ? .098 : .056)), y0 = Math.round(h * (laptop ? .026 : .04));
  const W = w - 2 * x0, H = Math.round(h * (laptop ? .89 : .923));
  const mask = alphaMask(img);
  const points = Array.from({ length: W * H }, (_, i) => (y0 + Math.floor(i / W)) * w + x0 + i % W);
  const dark = points.reduce((s, i) => s + d[i * 4 + 1], 0) / points.length < 38;
  const levels = mini ? [51, 74, 104, 138, 176, 209, 236] : dark ? [6, 12, 22, 35, 53, 75, 97, 122] : laptop ? [15, 47, 84, 125, 167, 211] : [14, 38, 62, 87, 110, 134, 158, 181, 205, 228];
  const to = ([x, y]) => [x * 1000 / W, y * 1000 / H];
  for (const precision of laptop ? [1.1, 1.6, 2.3, 3.1, 4.6, 6, 9] : [1.1, 1.6, 2.3, 3.1, 3.6, 4, 4.6, 5.3, 6, 7, 8, 9]) {
    const ramps = [];
    const art = levels.map((level, j) => {
      const sum = [0, 0, 0]; let n = 0;
      const bands = Array.from({ length: 5 }, () => [0, 0, 0, 0]);
      const field = Float32Array.from(points, i => {
        const v = mini ? (d[4 * i + 2] * .32 + d[4 * i + 1] * .68) : d[4 * i + 1];
        if (!mask[i] || v < level) return 0;
        if (v < (levels[j + 1] || 256)) {
          const band = bands[Math.min(4, Math.floor(5 * (mini ? Math.floor(i / w) / h : i % w / w)))];
          band[3]++;
          for (let c = 0; c < 3; c++)band[c] += d[4 * i + c];
          n++; for (let c = 0; c < 3; c++)sum[c] += d[4 * i + c];
        }
        return 1;
      });
      const path = contours(field, W, H, 60).map(p => linePath(p, precision, to)).join('');
      const color = '#' + sum.map(x => Math.round(x / Math.max(1, n)).toString(16).padStart(2, '0')).join('');
      if (path) ramps.push(bands.map(b => b[3] < 32 ? color : '#' + b.slice(0, 3).map(x => Math.round(x / b[3]).toString(16).padStart(2, '0')).join('')));
      return { color, path, on: 'body', kind: 'ink', confidence: .8 };
    }).filter(a => a.path);
    if (!laptop && JSON.stringify({ art, ramps }).length < 13300) return { art, ramps, dark };
    if (laptop && JSON.stringify(art).length < 13200) return { art, dark };
  }
  return { art: [], dark };
}
