/** The first twelve bags, by hand. */
const GOLD = { c: 'e6bb66', f: 'metal' };
/** A swivel clip from the strap's end down to its ring; `k` is its size, 1 for a small one. */
const clip = (x0, y0, x1, y1, z = 0, k = 1) => {
  const at = (t, off = 0) => [x0 + (x1 - x0) * t + off * k, y0 + (y1 - y0) * t, z];
  return [
    { k: 'ring', m: 'gold', at: at(0.06), p: [6.5 * k, 8 * k], wire: 4.4 * k, r: [0, 55, 0] },
    { k: 'ball', m: 'gold', at: [at(0.24)], r: 5.6 * k },
    { k: 'strap', m: 'gold', photo: 0, round: 1, p: [at(0.26), at(0.4), at(0.52)], w: [6.5 * k, 9 * k, 7.5 * k], d: 8 * k },
    { k: 'strap', m: 'gold', photo: 0, round: 1, p: [at(0.5, -1), at(0.68, -4.5), at(0.88, -4), at(1, 0), at(0.9, 5), at(0.68, 5), at(0.5, 1)], w: 5 * k, d: 5 * k },
    { k: 'ball', m: 'gold', at: [at(0.6, 8)], r: 2.8 * k },
  ];
};

export default {
  'bags-coach-kisslock-glovetanned-leather-frame-bag-black': {
    title: 'Coach Kisslock Glovetanned Leather Frame Bag (Black)',
    mats: { main: { c: '121212', f: 'smooth' }, gold: GOLD, strap: { c: '101010', f: 'smooth' }, tag: { c: '161616', f: 'smooth' } },
    body: { in: [[0, 520], [672, 520], [672, 596], [688, 650], [738, 712], [780, 730], [780, 1000], [0, 1000]], open: 16, foot: 992, d: [[510, 14], [560, 24], [620, 58], [720, 104], [850, 122], [950, 112], [990, 100]], soft: 150, rim: [0.55, 0.2, 0.9], tuck: 14 },
    parts: [
      { k: 'strap', m: 'gold', photo: 1, back: 1, p: [[112, 612, 17], [114, 580, 17], [122, 552, 17], [140, 531, 17], [166, 520, 17], [385, 520, 17], [602, 520, 17], [630, 530, 17], [648, 551, 17], [656, 580, 17], [657, 606, 17]], w: 21, d: 22 },
      // The two ball clasps, each on its own stem, crossed over the bar.
      { k: 'strap', m: 'gold', photo: 0, p: [[350, 508, 0], [420, 508, 0]], w: 7, d: 34 },
      { k: 'ball', m: 'gold', at: [[368, 470, 9], [402, 470, -9]], r: 17 },
      { k: 'strap', m: 'gold', photo: 0, round: 1, p: [[374, 484, 8], [381, 496, 9], [390, 507, 11]], w: [13, 9, 9], d: 9 },
      { k: 'strap', m: 'gold', photo: 0, round: 1, p: [[397, 484, -8], [390, 496, -9], [381, 507, -11]], w: [13, 9, 9], d: 9 },
      // The handle: a thin band on edge, its ends folded back through the clips.
      { k: 'strap', m: 'strap', snap: 1, p: [[231, 428, 0], [231, 340, 0], [238, 240, 0], [262, 130, 0], [312, 45, 0], [384, 8, 0], [452, 40, 0], [505, 120, 0], [534, 230, 0], [544, 330, 0], [539, 428, 0]], w: 12, d: 27 },
      { k: 'strap', m: 'strap', p: [[238, 392, 0], [236, 410, 0], [234, 430, 0]], w: 6, d: 25 },
      { k: 'strap', m: 'strap', p: [[531, 393, 0], [534, 410, 0], [536, 430, 0]], w: 6, d: 25 },
      { k: 'strap', m: 'strap', photo: 0, round: 1, p: [[226, 431, 0], [236, 431, 0]], w: 14, d: 27 },
      { k: 'strap', m: 'strap', photo: 0, round: 1, p: [[533, 431, 0], [543, 431, 0]], w: 14, d: 27 },
      ...clip(231, 440, 219, 512),
      ...clip(539, 440, 547, 512),
      { k: 'ring', m: 'gold', at: [217, 511, 0], p: [7, 9], wire: 4.5, r: [0, 80, 0] },
      { k: 'ring', m: 'gold', at: [548, 511, 0], p: [7, 9], wire: 4.5, r: [0, 80, 0] },
      // The leather hangtag, on a bead chain.
      { k: 'ball', m: 'gold', at: [[664, 598, 6], [669, 602, 5], [674, 606, 4], [679, 610, 3], [684, 614, 2], [689, 618, 1]], r: 2.9 },
      { k: 'plate', m: 'tag', photo: 1, line: [[684, 606], [710, 609], [776, 694], [752, 716], [736, 712], [692, 640]], z: -6, t: 9, e: 2.5 },
    ],
  },
};
