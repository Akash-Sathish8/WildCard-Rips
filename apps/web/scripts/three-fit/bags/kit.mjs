/** Pieces many bags have, for the data files. Same units: thousandths of the photo, y down, z towards the viewer. */
export const GOLD = { c: 'e6bb66', f: 'metal' };
export const SILVER = { c: 'f0eeec', f: 'satin' };

/** A swivel clip from the strap's end down to its ring; `k` is its size, 1 for a small one. */
export const clip = (x0, y0, x1, y1, z = 0, k = 1, m = 'gold') => {
  const at = (t, off = 0) => [x0 + (x1 - x0) * t + off * k, y0 + (y1 - y0) * t, z];
  return [
    { k: 'ring', m, at: at(0.06), p: [6.5 * k, 8 * k], wire: 4.4 * k, r: [0, 55, 0] },
    { k: 'ball', m, at: [at(0.24)], r: 5.6 * k },
    { k: 'strap', m, photo: 0, round: 1, p: [at(0.26), at(0.4), at(0.52)], w: [6.5 * k, 9 * k, 7.5 * k], d: 8 * k },
    { k: 'strap', m, photo: 0, round: 1, p: [at(0.5, -1), at(0.68, -4.5), at(0.88, -4), at(1, 0), at(0.9, 5), at(0.68, 5), at(0.5, 1)], w: 5 * k, d: 5 * k },
    { k: 'ball', m, at: [at(0.6, 8)], r: 2.8 * k },
  ];
};

/** A leather keeper round a strap: a short sleeve at x, y; w across the strap, h along it, `turn` where the strap runs (degrees, 90 is down). */
export const keeper = (x, y, w, h, d, turn = 90, m = 'main', z = 0) => {
  const [c, s] = [Math.cos((turn * Math.PI) / 180) * h * 0.5, Math.sin((turn * Math.PI) / 180) * h * 0.5];
  return { k: 'strap', m, p: [[x - c, y - s, z], [x + c, y + s, z]], w, d };
};
