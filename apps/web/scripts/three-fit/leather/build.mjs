/** One spec (specs.mjs, in pixels of the photo) to an item's JSON and pictures. */
import { below, bled, close, curve, hexAt, inset, leather, maskOf, outline, rect, sew, stroke } from './kit.mjs';

const CARDS = ['#b9bec8', '#23262d', '#8d7a55', '#5c6470'];
const BRANDS = ['Kate Spade New York', 'Coach', 'M-Clip', 'Theodore Leather', 'Christian Louboutin', 'Ferragamo', 'Givenchy', 'Longchamp', 'Marc Jacobs', 'Mulberry', 'Tory Burch', 'Valentino Garavani', 'Amiri', 'Balenciaga', 'Bottega Veneta', 'Brunello Cucinelli', 'Burberry', 'Dolce & Gabbana', 'Johnston & Murphy', 'Montblanc', 'Sandro', 'Tumi', 'Versace'];

export function build({ id, title }, img, s) {
  const { w, h } = img;
  const u = 4000 / h;
  /** Outlines run anticlockwise, y up. */
  const path = (pts) => {
    const area = pts.reduce((n, p, i) => { const q = pts[(i + 1) % pts.length]; return n + p[0] * q[1] - q[0] * p[1]; }, 0);
    const loop = area > 0 ? [...pts].reverse() : pts;
    let [px, py] = [0, 0];
    return loop.map(([x, y], i) => {
      const [X, Y] = [Math.round((x - w / 2) * u), Math.round((h - y) * u)];
      const d = i ? `${X - px} ${Y - py} ` : `M${X} ${Y}l`;
      [px, py] = [X, Y];
      return d;
    }).join('').trimEnd().replaceAll(' -', '-') + 'Z';
  };
  /** Pixels a centimetre of the real thing takes. */
  const cm = (s.across ?? w) / s.wide;
  const whole = inset(s.outline ?? outline(maskOf(img, s.body, s.thin), w, h, s), s.trim ?? 2);
  const plates = [];
  const plate = (loop, z, deep, more = {}) => plates.push({ path: path(loop), z, deep, ...more });
  const back = leather(img, s.patch, w, h, s.leather);
  const face = [];
  if (s.slots) {
    const slots = s.slots.map((p) => curve(p));
    plate(whole, 0, 70, { round: 24, photo: true });
    slots.forEach((edge, i) => plate(below(whole, edge), 42 * (i + 1), 40, { round: 10, photo: true }));
    // A pocket of its own on the back.
    const lip = s.lip ?? 0.2;
    const [top, foot] = [Math.min(...whole.map((p) => p[1])), Math.max(...whole.map((p) => p[1]))];
    const rear = [[0, top + (foot - top) * lip], [w, top + (foot - top) * lip]];
    plate(below(whole, rear), -66, 34, { round: 10 });
    stroke(back, rear.map(([x, y]) => [x, y - 1.5]), 1.6, [0, 0, 0], 0.4);
    stroke(back, rear.map(([x, y]) => [x, y + 2]), 0.9, [255, 255, 255], 0.16);
    const [x0, x1] = [Math.min(...whole.map((p) => p[0])), Math.max(...whole.map((p) => p[0]))];
    const half = Math.min(8.56 * cm, (x1 - x0) * 0.88) / 2, mid = (x0 + x1) / 2;
    slots.forEach((edge, i) => {
      const y = Math.max(...edge.filter((p) => Math.abs(p[0] - mid) < half).map((p) => p[1])) + h * 0.03;
      plate(rect(mid - half, y, mid + half, Math.min(foot - h * 0.03, y + 5.4 * cm), 0.3 * cm), 14 + 42 * i, 11, { round: 4, color: CARDS[i % 4], on: 'cards' });
    });
  }
  if (s.thread) sew(back, close(inset(whole, s.inset ?? 12)), s.thread, s.stitch);
  return {
    json: {
      v: 1, id, category: 'wallets', title, brand: BRANDS.find((b) => title.startsWith(b)) ?? null, heightCm: Math.round((h / cm) * 10) / 10, flags: [], width: Math.round(w * u), left: Math.round((-w / 2) * u),
      wallet: { type: { value: 'card holder' }, fold: { value: 'none' }, texture: { value: 'other' }, leather: hexAt(img, s.patch) },
      skin: { file: `${id}.skin.webp`, back: `${id}-back.skin.webp` },
      leaves: { plates, ...(s.slots && { slide: 1500, pull: true }) },
      ...face,
    },
    pictures: { [`${id}.skin.webp`]: bled(img), [`${id}-back.skin.webp`]: back },
  };
}
