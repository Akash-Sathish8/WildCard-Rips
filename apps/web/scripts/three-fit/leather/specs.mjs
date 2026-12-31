/** What was read off each photo, in its pixels: pocket edges, a clean patch of leather, the thread. `wide`: the real width, cm. */
const flat = (y) => [[0, y], [640, y]];
const round = (x, y, r) => Array.from({ length: 24 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 12), y + r * Math.sin((i * Math.PI) / 12)]);
const JET = { color: '#050506', metal: 0, rough: 0.3 };
const CHERRY = { color: '#8a0c1a', rough: 0.14 };
const CLIP = {
  plate: [[44, 2], [300, 2], [560, 2], [590, 5], [613, 20], [626, 48], [635, 100], [638, 165], [635, 230], [626, 282], [613, 310], [590, 325], [560, 328], [300, 328], [44, 328]],
  window: [[272, 71], [474, 76], [484, 100], [496, 135], [498, 170], [492, 215], [480, 246], [274, 244], [258, 210], [248, 170], [248, 130], [258, 92]],
  channel: [[44, 60], [478, 66], [494, 78], [506, 125], [509, 180], [501, 225], [484, 258], [44, 259]],
};
export const SPECS = {
  'kate-spade-new-york-classic-smooth-leather-card-case-dark-turquoise': { wide: 10.2, slots: [[[0, 79], [320, 80], [640, 77]], [[0, 142], [320, 142], [640, 139]], [[0, 208], [320, 208], [640, 204]]], patch: [40, 235, 600, 400], thread: '#17434c', inset: 13 },
  'kate-spade-new-york-devin-saffiano-leather-card-holder-black': { wide: 10.2, slots: [[[0, 84], [300, 81], [560, 80], [590, 84], [612, 98], [626, 122], [636, 140]], [[0, 158], [300, 156], [560, 153], [590, 158], [609, 172], [622, 200], [640, 209]]], patch: [40, 180, 340, 420], thread: '#2b2c2d', inset: 13 },
  'coach-signature-embossed-leather-bifold-wallet-black': { wide: 11, fold: { thick: 1.3 }, patch: [40, 24, 600, 450], leather: { even: 0.4 }, thread: '#0b0b0c', inset: 12 },
  'coach-tabby-leather-card-case-maple': {
    wide: 10.8, thick: 1.1, patch: [50, 290, 210, 425], leather: { tiled: false }, thread: '#a5746b', inset: 13, outline: { quad: [[7, 2], [633, 2], [629, 462], [6, 460]], r: [6, 6, 26, 26] },
    layers: [
      { line: [[262, 230], [268, 330], [262, 380], [262, 410], [278, 428], [310, 438], [345, 436], [368, 422], [378, 400], [380, 350], [384, 230]], up: 0.12 },
{ quad: [[3, 2], [635, 2], [639, 300], [1, 300]], r: [5, 5, 2, 2], above: [[0, 168], [5, 184], [30, 199], [110, 211], [190, 228], [238, 248], [270, 268], [330, 275], [385, 262], [420, 240], [470, 222], [540, 208], [606, 197], [632, 180], [640, 160]], up: 0.18 },
    ],
    metal: [{ box: [225, 225, 420, 370], is: 'gold', up: 0.3, close: 3 }],
  },
  'kate-spade-new-york-mini-pebble-leather-zip-card-case-black': {
    wide: 11, patch: [40, 90, 580, 340], thread: '#0c0c0d', inset: 12, outline: { quad: [[44, 35], [637, 32], [630, 428], [44, 428]], r: [3, 82, 14, 2] },
    zip: { panel: { quad: [[4, 51], [619, 49], [617, 467], [5, 464]], r: [7, 72, 6, 10] }, from: [70, 35], to: [632, 405] },
    hang: [{ box: [40, 0, 240, 34], gap: 0, is: 'gold', z: 0.16, up: 0.32 }],
  },
  'm-clip-tightwad-money-clip-silver-steel': {
    wide: 5.6, corners: [[350, 143], [656, 306], [578, 463], [231, 275]], size: [640, 330], behind: [[-10, 186], [264, -4], [386, 101], [94, 296]], outline: { quad: [[2, 2], [638, 2], [638, 328], [2, 328]], r: [2, 60, 60, 2], trim: 0 }, bend: 0.62, sheet: 0.07, view: [0.32, 0.45],
    plates: [
      { loops: [CLIP.plate, CLIP.window], z: 0.31, deep: 0.07 },
      { loops: [CLIP.channel, CLIP.window], z: 0.37, deep: 0.08, bevel: 40 },
      { quad: [[44, 3], [548, 3], [548, 327], [44, 327]], r: [1, 46, 46, 1], z: -0.24, deep: 0.07, photo: false },
      { line: [[262, 62], [490, 66], [506, 100], [512, 170], [500, 254], [262, 254], [240, 200], [240, 110]], z: -0.21, deep: 0.05 },
      { line: [[330, 139], [440, 137], [451, 148], [453, 196], [444, 210], [330, 222], [318, 210], [312, 170], [318, 148]], z: -0.12, deep: 0.1, bevel: 60 },
      { line: [[318, 112], [480, 118], [494, 140], [494, 190], [480, 210], [325, 214], [312, 190], [310, 140]], z: -0.24, deep: 0.14, bevel: 60, photo: false },
    ],
  },
  'theodore-leather-men-s-leather-wallet-black': {
    wide: 9.4, corners: [[4, 84], [438, 26], [425, 553], [5, 640]], size: [500, 640], fold: { thick: 1.5, color: '#19191b' }, patch: [80, 80, 440, 560], thread: '#7a4a3c', inset: 14, round: 14, view: [0.16, 0.42],
  },

  // Card cases.
  'coach-essential-crystal-signature-denim-card-case-black': { wide: 10, mend: 29, slots: [flat(64), [[0, 112], [100, 117], [200, 130], [320, 136], [440, 130], [540, 117], [640, 110]]], patch: [40, 72, 600, 110], thread: '#3a3b3e', inset: 12 },
  'coach-essential-crystal-signature-suede-card-case-dark-chocolate': { wide: 10, slots: [flat(57), [[0, 115], [100, 118], [200, 130], [320, 136], [440, 130], [540, 118], [640, 113]]], patch: [22, 62, 618, 105], thread: '#a08574', inset: 12 },
  'coach-essential-pebble-leather-card-case-black': { wide: 10, slots: [flat(57), [[0, 110], [100, 112], [200, 127], [320, 136], [440, 128], [540, 114], [640, 110]]], patch: [30, 260, 610, 430], thread: '#2c2c2e', inset: 12, metal: [{ box: [262, 172, 380, 255], is: 'gold' }] },
  'coach-essential-pillow-quilted-leather-card-case-black': { wide: 10, slots: [flat(57), [[0, 105], [110, 107], [200, 120], [320, 133], [440, 120], [530, 107], [640, 103]]], patch: [40, 62, 600, 98], leather: { gain: 0.45, soft: 0.5 }, thread: '#8d8d8d', inset: 12 },
  'coach-essential-signature-canvas-leather-card-case-tan-caramel': { wide: 10, slots: [flat(52), [[0, 106], [110, 108], [200, 118], [320, 122], [440, 118], [530, 108], [640, 105]]], patch: [238, 262, 402, 436], leather: { tiled: false }, thread: '#b0622e', inset: 12, plates: [{ on: true, under: true, quad: [[207, 119], [433, 119], [433, 456], [209, 456]], r: [2, 2, 2, 2], deep: 0.05 }], metal: [{ box: [268, 168, 370, 240], is: 'brass', least: 0.1 }] },
  'coach-signature-crystal-logo-jacquard-card-case-mushroom': { wide: 10, slots: [flat(58), [[0, 113], [110, 114], [200, 128], [320, 133], [430, 128], [530, 114], [640, 112]]], patch: [32, 64, 600, 108], leather: { soft: 0.4 }, thread: '#d8bba6', inset: 12 },
  'longchamp-le-foulonne-leather-card-case-black': { wide: 10, slots: [flat(65), flat(131)], patch: [30, 190, 610, 330], thread: '#0c0c0d', inset: 12 },
  'marc-jacobs-the-stamp-sticker-print-leather-card-case-maroon-multi': { wide: 10.5, slots: [flat(72), flat(136)], patch: [290, 385, 358, 430], thread: '#1d0c0e', inset: 14 },
  'marc-jacobs-the-suede-stamp-patchwork-card-case-glazed-ginger-multi': { wide: 10.5, slots: [flat(65), flat(127)], patch: [250, 14, 600, 60], thread: '#5b3414', inset: 14, plates: [
    { on: true, line: [[30, 230], [45, 195], [90, 165], [150, 147], [200, 150], [235, 180], [247, 215], [240, 260], [215, 283], [170, 288], [110, 280], [60, 262]], deep: 0.08, look: { color: '#8c8a2c' } },
    { on: true, sharp: true, line: [[447, 175], [500, 192], [562, 160], [556, 222], [606, 255], [550, 273], [525, 333], [497, 290], [430, 282], [478, 242]], deep: 0.08, look: { color: '#6d6253' } }] },
  'tory-burch-bunny-knot-leather-card-case-beeswax': { wide: 10, across: 572, body: [69, 0, 640, 410], slots: [flat(72), flat(136)], patch: [90, 80, 620, 130], thread: '#cdb455', inset: 12, hang: [{ box: [0, 50, 70, 285], is: 'gold', z: 0.2 }], metal: [{ box: [90, 240, 160, 312], is: 'knot', up: 0.12 }, { box: [325, 240, 392, 312], is: 'knot', up: 0.12 }, { box: [550, 235, 615, 308], is: 'knot', up: 0.12 }] },
  'tory-burch-charlie-quilted-leather-card-case-black': { wide: 10, slots: [flat(77), flat(141)], patch: [30, 92, 610, 136], leather: { soft: 0.6 }, thread: '#0b0b0c', inset: 12, metal: [{ box: [258, 292, 378, 410], is: 'gold' }] },
  'amiri-ma-quad-leather-card-case-black': { wide: 10.2, slots: [[[0, 60], [205, 60], [214, 63], [238, 90], [246, 93], [388, 93], [396, 90], [420, 63], [430, 60], [640, 60]], [[0, 122], [200, 122], [209, 125], [233, 152], [242, 156], [392, 156], [401, 152], [424, 125], [433, 122], [640, 122]]], patch: [30, 68, 200, 112], thread: '#0d0e0b', inset: 13, metal: [{ box: [258, 206, 385, 345], is: 'gold' }] },
  'bottega-veneta-intrecciato-leather-card-holder-black-shamrock': { wide: 10, slots: [flat(61), flat(122), flat(186)], patch: [30, 130, 610, 180], thread: '#0b0b10', inset: 12 },
  'burberry-sandon-check-card-case-charcoal': { wide: 10, slots: [flat(62), flat(124)], patch: [30, 70, 610, 118], leather: { soft: 0.4 }, thread: '#0a0a0a', inset: 12 },
  'coach-leather-card-case-redwood': { wide: 10, slots: [flat(57), flat(114), [[0, 170], [130, 170], [150, 173], [180, 186], [240, 199], [320, 203], [395, 199], [450, 186], [480, 173], [500, 170], [640, 170]]], patch: [30, 230, 610, 360], thread: '#8f5b45', inset: 13 },
  'versace-medusa-leather-card-case-black-gold': { wide: 10, slots: [flat(68), flat(139)], patch: [40, 160, 600, 255], thread: '#0a120f', inset: 12, metal: [{ box: [278, 262, 375, 360], is: 'gold', close: 6 }] },

  // Flaps.
  'coach-essential-leather-card-holder-brown': { wide: 10.5, thick: 1.2, outline: { quad: [[10, 2], [630, 2], [628, 460], [10, 460]], r: [10, 10, 10, 10] }, layers: [{ quad: [[3, 2], [637, 2], [637, 357], [3, 357]], r: [8, 8, 48, 48] }], patch: [30, 375, 610, 440], thread: '#7d3a22', inset: 13, metal: [{ box: [272, 230, 380, 306], is: 'brass' }] },
  'coach-essential-refined-calf-leather-wallet-black': { wide: 11, thick: 1.3, outline: { quad: [[8, 3], [632, 3], [630, 461], [8, 461]], r: [10, 10, 10, 10] }, layers: [{ quad: [[2, 2], [637, 2], [637, 302], [2, 302]], r: [8, 8, 50, 50] }], patch: [40, 330, 600, 440], thread: '#3a3a3c', inset: 13, metal: [{ box: [238, 150, 390, 260], is: 'gold', up: 0.2 }] },
  'givenchy-mini-day-leather-trifold-wallet-burgundy': { wide: 10, thick: 1.6, outline: { quad: [[10, 6], [632, 6], [630, 532], [12, 534]], r: [10, 10, 12, 12] }, layers: [{ quad: [[4, 2], [636, 2], [636, 440], [4, 440]], r: [12, 12, 7, 7] }, { line: round(319, 346, 27), up: 0.1 }], patch: [30, 80, 600, 300], thread: '#4a2629', inset: 13 },
  'mulberry-continental-leather-trifold-wallet-chalk': { wide: 13, thick: 1.6, outline: { quad: [[8, 4], [632, 4], [630, 438], [8, 436]], r: [10, 10, 10, 10] }, layers: [{ quad: [[3, 2], [637, 2], [637, 408], [3, 408]], r: [8, 8, 45, 45] }], patch: [40, 60, 600, 290], thread: '#b5a893', inset: 13 },
  'mulberry-leather-continental-wallet-chalk': { wide: 19, thick: 2, outline: { quad: [[8, 3], [634, 3], [632, 306], [8, 306]], r: [10, 10, 10, 10] }, layers: [{ quad: [[2, 2], [638, 2], [638, 269], [2, 269]], r: [10, 10, 35, 35] }], patch: [30, 40, 600, 200], thread: '#c9bfab', inset: 10 },
  'ferragamo-icona-clip-continental-wallet-nero': { twin: { box: [350, 182, 500, 222], axis: 322 }, wide: 19, thick: 2, outline: { quad: [[12, 3], [630, 3], [630, 308], [14, 308]], r: [10, 10, 10, 10] }, layers: [{ quad: [[13, 2], [627, 2], [640, 240], [0, 240]], r: [6, 6, 1, 1], above: [[-4, 170], [15, 184], [100, 197], [210, 208], [320, 212], [430, 208], [530, 196], [622, 184], [644, 170]] }], patch: [40, 30, 280, 160], thread: '#111112', inset: 10, metal: [{ box: [145, 100, 500, 242], is: 'gold', up: 0.3, close: 3 }] },

  // Zips.
  'christian-louboutin-panettone-leather-coin-purse-black': {
    wide: 11, patch: [168, 48, 236, 86], thread: '#101010', inset: 12, outline: { quad: [[38, 4], [634, 3], [634, 388], [38, 352]], r: [55, 55, 6, 6] },
    zip: { panel: { quad: [[48, 21], [625, 21], [620, 418], [48, 416]], r: [42, 42, 6, 6] }, from: [38, 335], to: [634, 375], tooth: 'dark', thick: 2, puff: 0.14 },
    hang: [{ over: true, line: [[0, 405], [8, 396], [40, 402], [70, 406], [95, 400], [118, 406], [160, 430], [154, 436], [140, 434], [125, 443], [105, 445], [85, 434], [60, 423], [30, 423], [8, 418]], is: '#8e2a30', up: 0.18 }, { over: true, line: [[8, 350], [20, 338], [28, 348], [26, 365], [32, 380], [32, 338], [46, 336], [46, 398], [30, 404], [12, 398]], is: 'silver', up: 0.2 }],
    goods: ({ X, Y, face, deep }) => {
      const up = Math.round(face - deep(0.04)), r = (v) => deep(v);
      const flower = [[130, 68], [101, 93], [157, 94], [127, 123]];
      const at = [[0, 0], [142, 0], [277, 0], [420, 0], [0, 137], [142, 137], [277, 137], [420, 137], [0, 275], [142, 275], [277, 275], [420, 275]].flatMap(([x, y]) => flower.map(([a, b]) => [X(a + x), Y(b + y), up, r(0.33), r(0.36)]));
      return {
        studs: [{ at, sides: 24, ...JET }, { at: [[X(341), Y(305), up, r(0.5), r(0.35)]], sides: 4, turn: 0, ...JET }],
        beads: [{ at: [[342, 141], [318, 170], [366, 167], [342, 191]].map(([x, y]) => [X(x), Y(y), up + r(0.15), r(0.27)]), ...JET }],
      };
    },
  },
  'coach-essential-slim-smooth-leather-wallet-black': {
    wide: 19, across: 612, patch: [60, 120, 600, 280], thread: '#2a2a2b', inset: 8, outline: { quad: [[27, 3], [637, 3], [637, 285], [27, 262]], r: [44, 44, 6, 6] },
    zip: { panel: { quad: [[33, 12], [631, 12], [626, 297], [33, 297]], r: [32, 32, 4, 4] }, from: [27, 240], to: [637, 270], tooth: 'silver', thick: 2, puff: 0.12 },
    hang: [{ box: [0, 90, 26, 302], is: '#1b1b1c', z: 0.15, up: 0.3 }], metal: [{ box: [296, 38, 366, 90], is: 'silver' }],
  },
  'coach-essential-zip-around-card-case-with-charms-powder-pink': {
    wide: 11, across: 500, patch: [330, 120, 460, 290], thread: '#b98a93', inset: 8, outline: { quad: [[138, 5], [635, 5], [636, 290], [136, 300]], r: [52, 52, 6, 6] },
    zip: { panel: { quad: [[156, 12], [627, 12], [633, 309], [157, 309]], r: [38, 38, 4, 4] }, from: [137, 280], to: [636, 275], tape: '#b98d9a', plain: true, thick: 2, puff: 0.12 },
    plates: [{ on: true, under: true, quad: [[312, 10], [473, 10], [473, 312], [314, 312]], r: [2, 2, 2, 2], deep: 0.06 }], metal: [{ box: [350, 46, 430, 102], is: 'brass' }],
    hang: [{ box: [0, 100, 150, 316], is: 'brass', z: 0.3, up: 0.24 }],
    goods: ({ X, Y, deep }) => ({ beads: [{ at: [[76, 291], [132, 290]].map(([x, y]) => [X(x), Y(y), deep(0.45), deep(0.54)]), ...CHERRY }] }),
  },
  'coach-small-essential-coated-canvas-leather-zip-around-card-holder-tan-caramel': {
    wide: 12, patch: [240, 170, 415, 385], leather: { tiled: false }, thread: '#c98a70', inset: 12, outline: { quad: [[2, 3], [638, 3], [638, 345], [2, 330]], r: [75, 75, 30, 30] },
    zip: { panel: { quad: [[28, 27], [634, 27], [626, 396], [28, 396]], r: [42, 42, 4, 4] }, from: [2, 295], to: [638, 305], tape: '#7a3021', plain: true, thick: 2.2, puff: 0.12 },
    plates: [{ on: true, under: true, quad: [[224, 21], [428, 21], [428, 401], [226, 401]], r: [2, 2, 2, 2], deep: 0.06 }], metal: [{ box: [280, 80, 372, 146], is: 'brass' }],
  },
  'coach-small-essential-pebbled-leather-zip-around-card-holder-black': {
    wide: 12, across: 612, patch: [60, 150, 610, 370], thread: '#2a2a2b', inset: 12, outline: { quad: [[28, 3], [638, 3], [637, 330], [26, 312]], r: [75, 75, 24, 24] },
    zip: { panel: { quad: [[48, 21], [630, 21], [621, 384], [49, 384]], r: [52, 52, 5, 5] }, from: [27, 280], to: [637, 295], thick: 2.2, puff: 0.12 },
    hang: [{ box: [0, 90, 27, 365], is: '#17181a', z: 0.15, up: 0.3 }], metal: [{ box: [290, 70, 380, 140], is: 'gold' }],
  },
  'coach-refined-calf-leather-new-york-zip-wallet-maple': {
    wide: 19, across: 612, patch: [50, 90, 600, 280], thread: '#9a8078', inset: 8, outline: { quad: [[22, 3], [637, 3], [637, 280], [22, 265]], r: [45, 45, 6, 6] },
    zip: { panel: { quad: [[30, 11], [633, 11], [630, 293], [30, 293]], r: [34, 34, 4, 4] }, from: [22, 245], to: [637, 260], tape: '#3a2320', thick: 2, puff: 0.12 },
    hang: [{ box: [0, 75, 22, 262], is: '#2a1a18', z: 0.15, up: 0.3 }],
  },
  'marc-jacobs-the-mini-leather-compact-wallet-black': {
    wide: 11, across: 560, patch: [100, 365, 610, 440], thread: '#101011', inset: 12, outline: { quad: [[74, 3], [638, 3], [638, 395], [73, 388]], r: [56, 56, 6, 6] },
    zip: { panel: { quad: [[82, 13], [630, 14], [628, 456], [84, 456]], r: [40, 40, 4, 4] }, from: [73, 360], to: [638, 370], thick: 2.2, puff: 0.12 },
    hang: [{ box: [0, 205, 74, 446], is: '#1b1b1d', z: 0.15, up: 0.3 }],
  },
  'tory-burch-charlie-leather-continental-zip-wallet-black': {
    wide: 19, across: 575, patch: [90, 120, 610, 250], leather: { tiled: false }, thread: '#0d0d0e', inset: 9, outline: { quad: [[64, 3], [638, 3], [638, 292], [64, 288]], r: [46, 46, 6, 6] },
    zip: { panel: { quad: [[72, 17], [630, 17], [632, 311], [76, 311]], r: [34, 34, 4, 4] }, from: [64, 270], to: [638, 275], thick: 2, puff: 0.12 },
    hang: [{ box: [0, 278, 74, 313], is: 'gold', z: 0.1, up: 0.2 }], metal: [{ box: [318, 45, 380, 102], is: 'gold' }],
  },
  'tory-burch-zip-continental-wallet-black': {
    wide: 19.5, across: 468, patch: [190, 80, 620, 230], thread: '#0d0d0e', inset: 7, outline: { quad: [[170, 2], [638, 2], [638, 236], [170, 218]], r: [38, 38, 5, 5] },
    zip: { panel: { quad: [[176, 9], [636, 9], [634, 249], [176, 249]], r: [28, 28, 3, 3] }, from: [170, 205], to: [638, 222], thick: 2, puff: 0.12 },
    hang: [{ box: [0, 212, 176, 262], is: '#1d1c1b', z: 0.15, up: 0.3 }],
  },
  'coach-new-york-refined-leather-card-case-maple': {
    wide: 13.5, patch: [40, 130, 590, 262], thread: '#7d5a50', inset: 10, outline: { quad: [[4, 6], [628, 13], [636, 370], [4, 370]], r: [4, 62, 3, 22] },
    zip: { panel: { quad: [[4, 37], [609, 37], [611, 370], [4, 370]], r: [2, 44, 2, 22] }, from: [55, 7], to: [632, 318], tape: '#3a2320', thick: 0.9, puff: 0, pockets: [[[-4, 76], [100, 80], [200, 105], [290, 115], [380, 110], [480, 90], [560, 78], [640, 75]]] },
    hang: [{ box: [40, 0, 172, 13], gap: 0, is: 'gold', z: 0.14, up: 0.28 }],
  },
  'kate-spade-new-york-devin-smooth-leather-wallet-red-jam': {
    wide: 14, patch: [40, 130, 600, 300], thread: '#5a0f20', inset: 10, outline: { quad: [[42, 11], [634, 12], [634, 402], [42, 402]], r: [3, 3, 3, 3] },
    zip: { panel: { quad: [[4, 19], [636, 19], [636, 404], [8, 404]], r: [5, 5, 5, 5] }, from: [46, 11], to: [590, 12], tooth: 'silver', tape: '#6d1226', thick: 1.3, puff: 0.18 },
    hang: [{ box: [36, 0, 212, 12], gap: 0, is: 'silver', z: 0.16, up: 0.3 }],
  },
  'kate-spade-new-york-mini-smooth-leather-zip-card-case-bright-sarah-blue': {
    wide: 11, patch: [40, 90, 580, 330], thread: '#101862', inset: 12, outline: { quad: [[44, 32], [635, 32], [631, 422], [44, 422]], r: [3, 82, 14, 2] },
    zip: { panel: { quad: [[4, 46], [619, 46], [620, 467], [5, 464]], r: [7, 72, 6, 10] }, from: [70, 32], to: [633, 400], tooth: '#1a2590', tape: '#141d78' },
    hang: [{ box: [40, 0, 236, 31], gap: 0, is: 'silver', z: 0.16, up: 0.32 }],
  },
  'kate-spade-new-york-mini-rose-dot-embroidered-leather-zip-card-case-black': {
    wide: 11, across: 600, patch: [175, 260, 430, 380], thread: '#0c0c0d', inset: 12, outline: { quad: [[32, 222], [600, 220], [602, 595], [32, 595]], r: [3, 85, 14, 2] },
    zip: { panel: { quad: [[4, 238], [586, 237], [590, 637], [6, 635]], r: [7, 75, 5, 8] }, from: [70, 222], to: [602, 575], tooth: '#2b2b2d' },
    hang: [{ box: [20, 0, 352, 221], gap: 0, is: 'silver', z: 0.12, up: 0.24 }],
  },
  'kate-spade-new-york-loop-pebbled-leather-card-case-cashew-milk': {
    wide: 13, patch: [40, 130, 600, 310], thread: '#c9bfb2', inset: 10, outline: { quad: [[20, 67], [637, 65], [636, 416], [20, 416]], r: [4, 4, 4, 4] },
    zip: { panel: { quad: [[4, 78], [634, 76], [638, 419], [5, 419]], r: [8, 6, 8, 8] }, from: [60, 67], to: [625, 65], tape: '#d9cfc2', thick: 1.1, puff: 0.18 },
    hang: [{ box: [34, 0, 152, 67], gap: 0, is: 'gold', z: 0.14, up: 0.28 }, { box: [152, 0, 405, 67], gap: 0, is: '#a99f93', z: 0.2, up: 0.4 }],
  },
  'marc-jacobs-the-j-marc-top-zip-card-case-black': {
    wide: 13, patch: [40, 300, 600, 390], thread: '#0b0b0f', inset: 10, outline: { quad: [[24, 26], [634, 29], [636, 380], [24, 395]], r: [3, 60, 14, 2] },
    zip: { panel: { quad: [[4, 49], [620, 49], [622, 401], [6, 401]], r: [3, 46, 3, 5] }, from: [50, 26], to: [636, 355], thick: 1, puff: 0, pockets: [[[-4, 118], [640, 119]]] },
    hang: [{ box: [40, 0, 310, 27], gap: 0, is: '#1c1c20', z: 0.16, up: 0.3 }], metal: [{ box: [270, 155, 352, 295], is: 'gold', up: 0.2 }],
  },
  'marc-jacobs-the-top-zip-multi-leather-wallet-argan-oil': {
    wide: 13, patch: [30, 356, 600, 400], thread: '#3d1a10', inset: 12, outline: { quad: [[54, 41], [634, 50], [634, 392], [54, 392]], r: [3, 72, 12, 2] },
    zip: { panel: { quad: [[4, 59], [612, 63], [622, 419], [4, 408]], r: [4, 56, 4, 4] }, from: [80, 41], to: [634, 365], tape: '#6b3324', thick: 1.1, puff: 0, pockets: [[[-4, 104], [640, 106]]] },
    hang: [{ box: [54, 0, 300, 42], gap: 0, is: '#7a3a28', z: 0.16, up: 0.3 }],
  },
  'valentino-garavani-rockstud-zip-coin-card-pouch-violet': {
    wide: 12.5, patch: [90, 220, 550, 420], outline: { quad: [[8, 30], [630, 32], [628, 428], [8, 428]], r: [4, 4, 6, 6] },
    zip: { panel: { quad: [[2, 51], [637, 52], [631, 434], [4, 431]], r: [6, 6, 15, 15] }, from: [50, 30], to: [580, 32], tape: '#54308a', thick: 1.1, puff: 0.2 },
    hang: [{ box: [80, 0, 124, 34], gap: 0, is: 'gold', z: 0.14, up: 0.25 }, { over: true, line: [[117, 8], [130, 3], [152, 2], [162, 30], [185, 72], [212, 118], [229, 155], [200, 164], [164, 171], [154, 145], [138, 95], [122, 45]], is: '#5b2f8f', up: 0.42 }], wipe: 8,
    goods: ({ X, Y, face, deep }) => {
      const up = Math.round(face - deep(0.13)), at = (x, y, z = up) => [X(x), Y(y), z, deep(0.46), deep(0.34)];
      return { studs: [{ at: [...[90, 169, 246, 323, 399].flatMap((y) => [at(34, y), at(606, y)]), ...[113, 194, 275, 360, 443, 523].map((x) => at(x, 90)), at(151, 34, Math.round(face + deep(0.44)))], sides: 4, turn: Math.PI / 4, color: '#cfc4aa', metal: 0.85, rough: 0.25 }] };
    },
  },
  'coach-signature-coated-canvas-leather-small-wristlet-with-charms-powder-pink': {
    wide: 16, across: 580, patch: [280, 130, 425, 320], wipe: 10, leather: { tiled: false }, thread: '#b98a93', inset: 8, outline: { quad: [[62, 15], [636, 13], [634, 380], [62, 380]], r: [4, 4, 26, 26] },
    zip: { panel: { quad: [[62, 24], [637, 22], [635, 386], [61, 385]], r: [5, 5, 28, 28] }, from: [130, 15], to: [628, 13], tape: '#c79aa3', thick: 1.2, puff: 0.25 },
    plates: [{ on: true, quad: [[258, 24], [435, 24], [435, 384], [263, 384]], r: [2, 2, 2, 2], deep: 0.05 }], metal: [{ box: [320, 60, 378, 108], is: 'brass', z: 0 }],
    hang: [
      { over: true, line: [[26, 214], [46, 214], [58, 250], [76, 288], [105, 325], [140, 342], [180, 339], [230, 325], [262, 319], [290, 325], [311, 348], [312, 372], [296, 386], [262, 392], [225, 387], [170, 370], [110, 342], [72, 306], [44, 260]], hole: [[128, 347], [180, 349], [230, 337], [270, 330], [294, 340], [304, 360], [296, 375], [265, 381], [228, 376], [180, 364], [150, 356]], is: '#6b4a50', up: 0.18 },
      { over: true, line: [[55, 12], [75, 8], [82, 20], [64, 36], [64, 70], [50, 102], [20, 114], [18, 80], [20, 42], [35, 26], [48, 26]], is: 'brass', up: 0.28 },
      { over: true, line: [[10, 120], [22, 114], [28, 105], [50, 105], [56, 114], [67, 119], [67, 212], [62, 217], [12, 217], [8, 212]], is: '#c0919a', up: 0.22 },
      { over: true, line: [[74, 44], [92, 50], [96, 78], [90, 118], [58, 113], [62, 82]], is: 'brass', up: 0.12 },
      { over: true, line: [[84, 30], [98, 10], [122, 14], [136, 40], [135, 74], [126, 98], [100, 97], [84, 66]], is: 'brass', up: 0.24 },
      { box: [88, 0, 136, 14], gap: 0, is: 'brass', z: 0.15, up: 0.25 },
    ],
    goods: ({ X, Y, face, deep }) => ({ beads: [{ at: [[114, 103], [153, 87]].map(([x, y]) => [X(x), Y(y), Math.round(face + deep(0.35)), deep(0.47)]), ...CHERRY }] }),
  },
  'kate-spade-new-york-devin-saffiano-leather-card-case-black': {
    wide: 11, across: 545, patch: [110, 215, 400, 300], thread: '#161617', inset: 10, outline: { quad: [[92, 22], [636, 30], [632, 425], [92, 425]], r: [3, 92, 10, 2] },
    zip: { panel: { quad: [[92, 43], [612, 44], [618, 466], [95, 475]], r: [3, 74, 4, 4] }, from: [150, 24], to: [634, 400], thick: 1.1, puff: 0, pockets: [102, 151, 203].map((y) => [[80, y], [300, y - 1], [562, y - 2], [586, y + 3], [603, y + 18], [612, y + 42], [640, y + 48]]) },
    hang: [
      { over: true, line: [[2, 145], [20, 150], [38, 165], [36, 225], [50, 278], [95, 310], [170, 319], [270, 311], [330, 316], [372, 344], [393, 390], [391, 420], [366, 456], [310, 476], [230, 483], [120, 480], [70, 456], [30, 392], [8, 312], [1, 225]], hole: [[22, 262], [42, 293], [87, 325], [170, 332], [270, 324], [325, 330], [360, 355], [380, 395], [376, 425], [352, 448], [300, 462], [230, 468], [125, 466], [85, 445], [45, 385], [24, 320]], is: '#141415', up: 0.2 },
      { box: [0, 20, 92, 168], is: 'gold', z: 0.2, up: 0.32 }, { box: [140, 0, 332, 25], gap: 0, is: 'gold', z: 0.16, up: 0.3 },
    ],
  },

  // Folding wallets.
  'balenciaga-cash-logo-leather-wallet-black-multi': { wide: 11, fold: { thick: 1.6, color: '#151516' }, patch: [130, 208, 440, 250], thread: '#070707', inset: 12 },
  'brunello-cucinelli-brushed-leather-zip-wallet-black': {
    wide: 9.8, outline: { quad: [[3, 14], [285, 20], [286, 446], [3, 446]], r: [10, 10, 10, 10] }, fold: { thick: 1.8, color: '#19191a' }, patch: [30, 50, 260, 180], thread: '#070707', inset: 9,
    plates: [{ on: true, under: true, line: [[152, 218], [200, 210], [245, 203], [287, 187], [296, 184], [299, 188], [299, 276], [296, 280], [240, 280], [195, 278], [156, 274], [148, 268], [146, 224]], deep: 0.12 }, { z: 0.72, deep: 1.6, bevel: 10, line: [[287, 188], [297, 185], [300, 190], [300, 274], [297, 280], [287, 281]] }], metal: [{ box: [196, 220, 252, 280], is: 'silver', close: 5 }],
  },
  'brunello-cucinelli-nubuck-wallet-cognac': { wide: 11, body: [0, 13, 398, 321], fold: { thick: 1.6, color: '#a8662f' }, patch: [30, 40, 270, 200], thread: '#8a4f1f', inset: 8 },
  'dolce-gabbana-leather-card-holder-blue': { wide: 7.5, fold: { thick: 1.1, color: '#12172a', count: 3 }, patch: [60, 60, 380, 480], thread: '#101526', inset: 13 },
  'givenchy-leather-bifold-wallet-black': { wide: 11, fold: { thick: 1.6, color: '#161615' }, patch: [140, 60, 600, 230], thread: '#0a0a0a', inset: 12 },
  'johnston-murphy-jackson-leather-bifold-wallet-tan-oiled': { wide: 11, fold: { thick: 1.5, color: '#5c4131' }, patch: [60, 40, 580, 350], thread: '#3a281c', inset: 14, body: [0, 0, 628, 503] },
  'montblanc-meisterstuck-leather-wallet-8cc-black': { wide: 11.5, fold: { thick: 1.4, color: '#17171a' }, patch: [40, 50, 600, 370], thread: '#626262', inset: 11 },
  'mulberry-8-card-leather-wallet-black': { wide: 11, corners: [[0, 74], [555, 0], [561, 541], [2, 588]], size: [640, 540], round: 16, fold: { thick: 1.7, color: '#141414' }, patch: [40, 60, 600, 420], thread: '#0a0a0a', inset: 12, view: [0.1, 0.45] },
  'sandro-braided-leather-card-holder-black': { wide: 7.5, body: [0, 6, 435, 640], fold: { thick: 1.4, color: '#14141b', count: 3 }, patch: [60, 65, 372, 585], leather: { even: 0.4, tiled: true }, thread: '#0a0a0f', inset: 12 },
  'tumi-alpha-global-removable-passcase-wallet-black': { wide: 11.5, body: [0, 47, 640, 528], fold: { thick: 1.8, color: '#161617' }, patch: [60, 90, 580, 340], view: [0.16, 0.22], metal: [{ box: [455, 398, 565, 436], is: 'silver', up: 0.08, close: 0.5 }] },
  'tumi-alpha-l-fold-wallet-black': { wide: 8.8, body: [0, 31, 479, 640], fold: { thick: 1.8, color: '#161617', count: 3 }, patch: [60, 70, 420, 440], view: [0.16, 0.22], metal: [{ box: [278, 496, 392, 536], is: 'silver', up: 0.08, close: 0.5 }] },
  'tumi-alpha-slim-wallet-black': { wide: 11.5, body: [0, 40, 640, 466], fold: { thick: 1.4, color: '#161617' }, patch: [60, 60, 580, 270], view: [0.16, 0.22], metal: [{ box: [434, 312, 548, 354], is: 'silver', up: 0.08, close: 0.5 }] },

  // Pouches.
  'kate-spade-new-york-liv-denim-suede-heart-coin-purse-blue-multi': {
    wide: 10, across: 385, patch: [60, 380, 330, 530], leather: { tiled: false }, thread: '#a9c4cf', inset: 13,
    outline: { line: [[198, 322], [215, 312], [235, 300], [262, 292], [290, 291], [320, 300], [350, 322], [372, 355], [385, 395], [386, 430], [375, 470], [350, 510], [310, 550], [265, 590], [225, 622], [205, 637], [198, 639], [188, 637], [170, 622], [125, 590], [75, 550], [38, 510], [12, 465], [2, 420], [5, 380], [20, 345], [48, 312], [80, 296], [112, 290], [145, 294], [172, 305], [185, 314]], trim: 1 },
    cushion: { edge: 0.45, front: 0.45, run: 1.6, from: [30, 498], to: [335, 528], tooth: 'silver' },
    hang: [{ box: [100, 0, 300, 325], is: 'silver', z: 0.12, up: 0.24 }, { box: [30, 505, 64, 640], is: 'silver', z: 0.12, up: 0.24 }, { line: [[185, 180], [214, 192], [218, 230], [222, 267], [178, 268], [181, 225]], is: '#5f8799', z: 0.2, up: 0.4 }],
  },
  'longchamp-le-pliage-xtra-leather-coin-purse-black': {
    wide: 16, patch: [215, 150, 335, 290], inset: 12, wipe: 7,
    outline: { line: [[85, 64], [140, 62], [207, 64], [330, 63], [440, 64], [520, 74], [562, 82], [576, 100], [573, 130], [555, 185], [530, 230], [500, 275], [478, 305], [470, 312], [440, 319], [330, 321], [220, 319], [172, 311], [150, 280], [115, 215], [95, 165], [82, 125]] },
    cushion: { edge: 0.8, front: 0.8, run: 2 },
    plates: [
      { line: [[84, 48], [145, 43], [330, 44], [440, 55], [560, 64], [562, 86], [440, 84], [84, 84]], z: 0.25, deep: 0.5, look: { color: '#1d1d20' } },
      { line: [[3, 3], [14, 4], [45, 32], [85, 45], [88, 64], [55, 64], [25, 40], [8, 20]], z: 0.15, deep: 0.3, look: { color: '#1a1a1c' } },
      { line: [[634, 14], [641, 24], [630, 50], [600, 78], [580, 103], [562, 84], [560, 60], [592, 48], [612, 28]], z: 0.15, deep: 0.3, look: { color: '#1a1a1c' } },
      { line: [[210, 34], [225, 33], [430, 33], [437, 34], [441, 70], [438, 92], [415, 108], [380, 120], [325, 128], [280, 122], [240, 110], [212, 92], [207, 70]], z: 1.14, deep: 0.16, lean: [-0.25, 34], look: { color: '#1a1a1c' } },
      { line: [[210, 34], [225, 33], [430, 33], [437, 34], [439, 44], [437, 52], [210, 52], [208, 44]], z: 1.14, deep: 2.28, bevel: 90, look: { color: '#1a1a1c' } },
      { line: [[210, 34], [225, 33], [430, 33], [437, 34], [440, 70], [438, 92], [430, 100], [325, 101], [220, 100], [212, 92], [207, 70]], z: -0.98, deep: 0.16, lean: [0.25, 34], look: { color: '#1a1a1c' } },
      { line: Array.from({ length: 20 }, (_, i) => [323 + 24 * Math.cos((i * Math.PI) / 10), 87 + 15.5 * Math.sin((i * Math.PI) / 10)]), z: 1.26, deep: 0.2, bevel: 60, lean: [-0.25, 34], look: { color: '#4a4a4c', metal: 0.8, rough: 0.35 } },
    ],
    hang: [
      { over: true, line: [[98, 80], [115, 120], [140, 180], [165, 222], [200, 262], [240, 291], [290, 312], [330, 324], [400, 330], [460, 328], [500, 325], [525, 322], [534, 330], [530, 345], [518, 353], [480, 354], [400, 352], [330, 347], [280, 339], [230, 322], [190, 300], [150, 260], [115, 200], [95, 145], [82, 95], [84, 78]], is: '#19191b', z: 1.75, up: 0.4 },
      { over: true, line: [[36, 80], [45, 64], [62, 61], [78, 68], [84, 50], [100, 38], [118, 40], [130, 55], [135, 80], [128, 100], [116, 112], [100, 100], [84, 128], [60, 118], [42, 102]], is: '#19191b', z: 1.3, up: 0.5 },
      { over: true, line: [[118, 38], [135, 33], [150, 28], [153, 34], [150, 40], [156, 56], [140, 58], [128, 52]], is: 'silver', z: 0.5, up: 0.3 },
    ],
  },
};
