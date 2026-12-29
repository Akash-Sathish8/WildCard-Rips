import { alphaMask, bbox, median } from '../lib/image.mjs';

// Only remove neighbours on the hidden side of a continuous visible rim.
// Work on a copy unless an explicitly documented tablet repair is required.
export function foreground({ title }, src) {
  if (!/iphone|ipad|macbook|doorbell|watch ultra/i.test(title)) return src;
  const { w, h } = src;
  const mask = alphaMask(src);
  const [x0, y0, x1, y1] = bbox(mask, w, h);
  const H = y1 - y0, W = x1 - x0;
  const d = Uint8Array.from(src.d);
  const on = (x, y) => mask[y * w + x];
  const g = (x, y) => d[4 * (y * w + x) + 1];
  function best(lo, hi, f) {
    let s = -Infinity, j;
    for (let i = Math.ceil(lo); i < hi; i++) {
      const v = f(i);
      if (v > s) { j = i; s = v; }
    }
    return j;
  }
  const crop = (selection, inside) => {
    for (let y = y0; y < y1; y++)for (let x = x0; x < x1; x++)if (!inside(x, y)) d.fill(0, 4 * (y * w + x), 4 * (y * w + x) + 4);
    return { w, h, d, selection };
  };
  if (/watch ultra/i.test(title)) {
    // The sand loop and titanium case are warmer than the graphite
    // behind them. Interpolate the transition over isolated reflections.
    const edges = Array.from({ length: h }, (_, y) => {
      for (let x = Math.round(.39 * w); x < .76 * w; x++) {
        const p = 4 * (y * w + x);
        if (on(x, y) && d[p] - d[p + 2] > 9) return x;
      }
      return w;
    });
    const smooth = edges.map((v, y) => median(edges.slice(Math.max(0, y - 5), y + 6)));
    if (smooth[h >> 1] > .52 * w) return src;
    return crop('foreground titanium case and sand loop, warm edge against graphite watch', (x, y) => x >= smooth[y]);
  }
  if (/doorbell/i.test(title)) {
    if (W / H < .55) return src;
    // The white chime begins at a persistent rising luminance edge.
    const edges = Array.from({ length: h }, (_, y) => best(x0 + W * .36, x0 + W * .71, x => g(x + 1, y) - g(x - 1, y)));
    const lip = median(edges.slice(Math.floor(.5 * h), Math.floor(.83 * h)));
    if (g(lip + 4, h >> 1) - g(lip - 4, h >> 1) < 65) return src;
    return crop('dark foreground unit, visible edge against white chime', (x, y) => x <= lip && (x < lip - W * .18 || g(x, y) < 135));
  }
  if (/macbook/i.test(title)) {
    if (W / H < 1.75) return src;
    const mid = y0 + (H >> 1);
    let l = x0;
    while (l < x1 && !on(l, mid)) l++;
    // Strong vertical line at the far bezel, repeated over most rows.
    const right = best(l + 1.15 * H, Math.min(x1 - 4, l + 1.33 * H), x => {
      let s = 0;
      for (let y = mid - (H >> 2); y < mid + (H >> 2); y++)s += Math.min(50, Math.max(0, g(x, y) - g(x - 2, y)));
      return s;
    });
    let top = y0;
    while (top < mid && !on(l + 22, top)) top++;
    let deck = mid;
    while (deck < y1 && !on(x0 + 8, deck)) deck++;
    if (top === y0 || deck === y1 || !right) return src;
    const rim = right + 1;
    const selected = crop('front laptop, screen rim and symmetric base', (x, y) => {
      if (y >= deck) return x < rim + l - x0;
      const r = Math.round(.035 * H), v = Math.min(y - top, deck - y);
      return v >= 0 && x < rim && (v >= r || x <= rim - r + Math.sqrt(r * r - (v - r) ** 2));
    });
    selected.screenRatio = (rim - l) / (rim + l - 2 * x0);
    return selected;
  }
  const phone = /iphone/i.test(title);
  const expected = phone ? 0.345 : 0.7;
  const mid = y0 + (H >> 1);
  const left = best(x1 - H * (expected + 0.044), x1 - H * (expected - 0.035), x => {
    let s = 0;
    for (let y = mid - (H >> 2); y < mid + (H >> 2); y++) {
      const red = d[4 * (w * y + x)] - d[4 * (w * y + x - 1)];
      const contrast = phone ? Math.max(Math.abs(red), 4 * Math.abs(red - g(x, y) + g(x - 1, y))) : g(x, y) - g(x + 2, y);
      s += Math.min(96, Math.max(0, contrast));
    }
    return s;
  });
  if (!left || left <= x0) return src;
  const edge = phone ? left : left - 2;
  if (!phone) {
    // Fit the continuous black glass edge where it meets the metal. The
    // exposed upper-right arc constrains r independently of the 3D model.
    const top = best(y0, y0 + .024 * H, y => {
      let s = 0;
      for (let x = left + 60; x < x1 - 60; x++) s += Math.max(0, g(x, y) - g(x, y + 2));
      return s;
    });
    const bottom = y1;
    const candidates = [];
    for (let y = top + 3; y < top + .064 * H; y++) {
      let x = x1 - 1;
      while (x > x1 - .08 * H && !on(x, y)) x--;
      const u = x1 - x - 1, v = y - top;
      if (u >= 2 && u < .06 * H) candidates.push(u + v + Math.sqrt(2 * u * v));
    }
    if (candidates.length < 5) return src;
    const radius = Math.round(median(candidates));
    const box = [edge, top, x1, bottom];
    let filled = 0;
    const result = crop('front tablet, rounded rectangle rebuilt from intact rails and top corner', (x, y) => {
      const a = Math.min(x - edge, x1 - 1 - x), b = Math.min(y - top, bottom - 1 - y);
      if (Math.hypot(Math.max(0, radius - a), Math.max(0, radius - b)) > radius) return false;
      if (!on(x, y)) {
        // Interpolate across a missing run only when both ends are
        // inside the display. At broken outside edges use black bezel.
        let l = x, r = x;
        while (l > edge && !on(l, y)) l--;
        while (r < x1 && !on(r, y)) r++;
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) d[i + c] = Math.min(a, b) > H * .04 && l > edge && r < x1 ?
          (d[i + 4 * (l - x) + c] * (r - x) + d[i + 4 * (r - x) + c] * (x - l)) / (r - l) : 1;
        d[i + 3] = 255;
        filled++;
      }
      return true;
    });
    result.repair = { box, radius, filled, method: 'Reconstructed photo alpha from intact rails and upper right arc. Lost bezel black, interior holes interpolated across rows.' };
    return result;
  }
  const samples = [.25, .4, .6, .75].map(y => g(edge + Math.round(.13 * H), Math.round(y0 + H * y)));
  const black = median(samples) < 95;
  const radius = H * (phone ? .074 : .068);
  return crop('rightmost device, continuous side rail', (x, y) => {
    const end = Math.min(y - y0, y1 - 1 - y);
    if (end >= radius) return x >= edge;
    const start = edge + radius - Math.sqrt(Math.max(0, radius ** 2 - (radius - end) ** 2));
    if (x < start - 2) return false;
    if (x > start + 4) return true;
    return x >= start || (phone && black && g(x, y) < 90);
  });
}
