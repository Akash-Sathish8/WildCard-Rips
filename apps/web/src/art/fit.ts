/**
 * How a product cutout sits in its box: the largest copy that fits, standing on the bottom edge.
 *
 * `minWidth` is for small tiles. A sample vial is about 1:8, so fitted by height in a 40 px tile
 * it was a line 3 to 6 px wide (12 Dec 2026 user test, bottles-04). With a minimum width the
 * cutout is drawn at least that wide and, when that makes it taller than the box, shown from its
 * top (the cap) down as far as fits: the box's owner clips the rest.
 */
export interface PhotoFit {
  w: number;
  h: number;
  /** Offset of the photo's top-left corner in the box. */
  left: number;
  top: number;
}

export function fitPhoto(box: { w: number; h: number }, natural: { w: number; h: number }, minWidth = 0): PhotoFit {
  if (box.w <= 0 || box.h <= 0 || natural.w <= 0 || natural.h <= 0) return { w: 0, h: 0, left: 0, top: 0 };
  const fit = Math.min(box.w / natural.w, box.h / natural.h);
  const k = Math.max(fit, Math.min(minWidth, box.w) / natural.w);
  const w = natural.w * k;
  const h = natural.h * k;
  return { w, h, left: (box.w - w) / 2, top: h > box.h ? 0 : box.h - h };
}
