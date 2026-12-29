/** How close a picture of an item is to its photo. Works for our flat redraw and for a real 3D render. */
import { alphaMask, bbox, coarseMedian, labPlane, pieces, resize } from './image.mjs';
import { erode, keepPrint } from './art.mjs';

const TALL = 320;

function fit(img) {
  const m = alphaMask(img);
  const [x0, y0, x1, y1] = bbox(m, img.w, img.h);
  if (x1 <= x0) return null;
  const w = x1 - x0;
  const h = y1 - y0;
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) d.set(img.d.subarray(((y + y0) * img.w + x0) * 4, ((y + y0) * img.w + x1) * 4), y * w * 4);
  return { w, h, d };
}

/** Fine marks of a picture (streaks of light left out), and the share of them laid out like print. */
function marks(L, mask, w, h) {
  const flat = coarseMedian(L, mask, w, h, 3, 3);
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = mask[i] && Math.hypot(L[i * 3] - flat[i * 3], L[i * 3 + 1] - flat[i * 3 + 1], L[i * 3 + 2] - flat[i * 3 + 2]) > 12 ? 1 : 0;
  const { id, list } = pieces(m, w, h);
  const fine = list.filter((p) => p.n > 2 && !(p.y1 - p.y0 > h * 0.12 && p.x1 - p.x0 < w * 0.08) && !(p.x1 - p.x0 > w * 0.7 && p.y1 - p.y0 < 6));
  const tone = new Float32Array((list.length + 1) * 3);
  for (let i = 0; i < w * h; i++) if (id[i]) for (let q = 0; q < 3; q++) tone[id[i] * 3 + q] += L[i * 3 + q];
  for (const p of fine) p.color = [0, 1, 2].map((q) => tone[p.id * 3 + q] / p.n);
  const only = (keep) => {
    const ok = new Set(keep.map((p) => p.id));
    return Uint8Array.from(m, (v, i) => (v && ok.has(id[i]) ? 1 : 0));
  };
  return { all: only(fine), print: only(keepPrint(fine, bbox(mask, w, h))) };
}

const grow = (m, w, h) => {
  const o = Uint8Array.from(m);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (m[y * w + x]) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) o[(y + j) * w + x + i] = 1;
  return o;
};

export function compare(photo, other) {
  const p = fit(photo);
  const q = fit(other);
  if (!p || !q) return { outline: 0, color: 100, label: 0, missed: 1 };
  // Both at the photo's height; widths stay their own so a wrong proportion costs outline.
  const wp = Math.round((p.w / p.h) * TALL);
  const wq = Math.round((q.w / q.h) * TALL);
  const w = Math.max(wp, wq);
  const place = (img, iw) => {
    const r = resize(img, iw, TALL);
    if (iw === w) return r;
    const d = new Uint8Array(w * TALL * 4);
    const o = (w - iw) >> 1;
    for (let y = 0; y < TALL; y++) d.set(r.d.subarray(y * iw * 4, (y + 1) * iw * 4), (y * w + o) * 4);
    return { w, h: TALL, d };
  };
  const a = place(p, wp);
  const b = place(q, wq);
  const ma = alphaMask(a);
  const mb = alphaMask(b);
  const La = labPlane(a);
  const Lb = labPlane(b);
  let both = 0;
  let any = 0;
  let sum = 0;
  const shared = new Uint8Array(w * TALL);
  for (let i = 0; i < w * TALL; i++) {
    any += ma[i] | mb[i];
    if (!(ma[i] & mb[i])) continue;
    shared[i] = 1;
    both++;
    sum += Math.hypot(La[i * 3] - Lb[i * 3], La[i * 3 + 1] - Lb[i * 3 + 1], La[i * 3 + 2] - Lb[i * 3 + 2]);
  }
  const inner = erode(shared, w, TALL, 7);
  const area = inner.reduce((s, v) => s + v, 0) || 1;
  const pa = marks(La, inner, w, TALL);
  const pb = marks(Lb, inner, w, TALL);
  const share = (m, near) => {
    let n = 0;
    let hit = 0;
    for (let i = 0; i < m.length; i++) if (m[i]) [n, hit] = [n + 1, hit + near[i]];
    return { n, hit, part: n ? hit / n : 1 };
  };
  const drawn = grow(pb.all, w, TALL);
  const recall = share(pa.print, drawn).part;
  const precision = share(pb.print, grow(pa.all, w, TALL)).part;
  const fine = share(pa.all, drawn);
  const [na, nb] = [pa.print, pb.print].map((m) => m.reduce((s, v) => s + v, 0));
  const none = na / area < 0.001 && nb / area < 0.001;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return {
    outline: r3(both / any),
    color: r3(both ? sum / both : 100),
    label: none ? null : r3(recall + precision ? (2 * recall * precision) / (recall + precision) : 0),
    missed: r3((fine.n - fine.hit) / area),
  };
}
