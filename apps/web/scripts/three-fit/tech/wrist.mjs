import { alphaMask } from '../lib/image.mjs';
import { contours, linePath } from '../lib/trace.mjs';
import { rowSpans } from '../lib/view.mjs';

// Screen coordinates are centre, width, height and horizontal drift
// from top to bottom in units of the tight foreground photograph.
export function wrist(img, variant) {
  const { w, h, d } = img;
  const ultra = variant === 'ultra', wide = variant === 'wide', woven = variant === 'woven';
  const screen = ultra ? [.226, .499, .429, .584, 0] : wide ? [.195, .363, .318, .516, -.165] : [.817, .365, .264, .518, .138];
  const bezel = ultra ? [.008, .169, .523, .83] : wide ? [0, .086, .476, .655] : woven ? [.395, .153, .79, .651] : [.535, .087, .998, .669];
  const mask = alphaMask(img), spans = rowSpans(mask, w, h);
  const loop = [];
  for (let i = 1; i < 20; i++) {
    const y = Math.round(i * h / 20);
    loop.push([i / 20, +(spans.l[y] / w).toFixed(4), +(spans.r[y] / w).toFixed(4)]);
  }
  const wrist = { case: bezel, screen: woven ? [] : screen, loop, radius: ultra ? .235 : wide ? .42 : .399, bandWidth: ultra ? 26 : wide ? 21 : woven ? 18 : 16.5 };
  const angles = ultra ? [.01, -.861, 0] : woven ? [.039, .636, .415] : wide ? [.014, -.669, -.224] : [.023, .666, .221];
  const camera = { angles, limits: [.18, .27, ultra ? .024 : .17], from: 'trace of case, display axis and outer strap extrema' };
  const art = [];
  if (!woven) {
    const [cx, cy, a, b, s] = screen;
    const to = ([x, y]) => [(x / w - cx - s * (y / h - cy) / b) / a * 4000, (.5 - (y / h - cy) / b) * 4000];
    for (const [color, select] of [
      [ultra ? '#303036' : '#29334b', (r, g, b) => (ultra || wide) && b > 43 && g > 27],
      [ultra ? '#22b9c8' : wide ? '#9faeff' : '#abd668', (r, g, b) => wide ? b - r > 37 && b > 100 : g - r > 15 && g > 86],
      [ultra ? '#faffff' : wide ? '#e7f3ff' : '#d4eabc', (r, g, b) => Math.min(r, g, b) > 142],
      ...(ultra ? [['#ef4260', (r, g, b) => r - g > 65 && r - b > 35], ['#ade745', (r, g) => g - r > 35 && r > 102]] : [])
    ]) {
      const field = Float32Array.from(mask, (v, i) => {
        const [x, y] = to([i % w, Math.floor(i / w)]);
        return v && Math.abs(x) < 1840 && Math.abs(y - 2000) < 1730 && select(d[4 * i], d[4 * i + 1], d[4 * i + 2]) ? 1 : 0;
      });
      const path = contours(field, w, h, ultra ? 5 : 9).map(c => linePath(c, ultra ? .63 : .69, to)).join('');
      if (path) art.push({ path, color, on: 'body', kind: 'ink', confidence: .74 });
    }
  }
  return { variant, wrist, camera, art };
}
