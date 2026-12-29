import { readFileSync } from 'node:fs';
import { listItems } from '../lib/items.mjs';
const shapes = JSON.parse(readFileSync(new URL('../../../../../../shapes.json', import.meta.url)));
export const products = (await listItems(['makeup'])).map(i => ({ ...i, guess: shapes.find(s => s.title === i.title) })).sort((a, b) => a.guess.id - b.guess.id);

// Photo readings, like model-answers.json. No colors, paths or geometry overrides.
// Columns × rows, pan shape, and which face of the lid is visible.
// The three percentages locate the lid edge and first/last pan edges in % of the image.
// Optional visible print and its rough search area (left/right/top/bottom %).
// The fitter snaps these coarse landmarks to edges and samples each material.
const readings = `
49 compact edge 2x1 rect 12 12 90
50 palette outside 3x1 rect 22 7 83
51 compact outside 1x1 disc 45 13 89
52 jar photo
53 palette outside 5x3 rect 26 13 88 foil 6 94 5 29
54 palette outside 5x3 rect 26 12 92 dark 6 74 11 20
55 palette outside 5x3 rect 25 13 89 dark 6 74 11 20
56 palette photo
57 palette outside 5x3 rect 26 13 89 dark 6 74 11 20
58 compact outside 1x1 disc 33 12 88 foil 22 78 5 23
61 palette outside 5x1 rect 28 8 88
62 compact outside 2x2 rect 41 14 91
63 palette inside 2x2 disc 32 16 90
65 compact photo
68 compact outside 1x1 disc 21 18 86 dark 4 75 1 23
71 jar photo
72 compact outside 1x1 rect 29 13 86 white 2 98 0 14
75 compact photo
76 jar photo
79 compact photo
83 palette outside 6x1 rect 45 8 91 foil 6 94 5 21
89 palette inside 4x2 oval 51 8 90
93 palette closed 5x1 rect 0 5 83
94 palette closed 5x1 rect 0 5 83
95 palette closed 5x1 rect 0 5 83
108 palette outside 4x4 rect 20 18 91 white 8 92 11 19
109 palette outside 4x3 disc 21 12 91 white 8 92 11 19
110 palette outside 4x3 disc 21 13 91 white 8 92 11 19
111 palette outside 3x3 disc 25 18 91 white 8 92 11 19
112 palette outside 3x3 disc 25 18 91 white 8 92 11 19
120 compact closed 1x1 disc 0 11 89
121 palette inside 4x4 rect 30 7 95
122 palette inside 4x4 rect 30 7 95
123 palette inside 4x4 rect 30 7 95
124 palette inside 4x3 disc 30 14 94
125 palette inside 4x3 disc 30 14 94
142 palette outside 3x3 disc 19 14 92 white 19 81 4 18
145 palette outside 3x3 disc 19 14 92 white 19 81 4 18
159 jar photo
229 palette edge 5x2 disc 23 6 93
230 palette closed 5x2 disc 0 5 90
231 palette closed 5x2 disc 0 5 90
232 palette closed 5x2 disc 0 5 90
233 palette closed 5x2 disc 0 5 90
234 palette outside 5x3 rect 26 13 88 dark 6 74 11 20
235 compact photo
236 palette photo
237 palette outside 5x1 rect 51 7 84 dark 36 64 9 28
239 compact outside 1x1 disc 24 12 90
241 palette inside 6x1 rect 47 8 90
242 palette outside 2x2 rect 17 16 67
243 palette outside 12x1 rect 43 7 66 foil 6 94 5 29
245 palette inside 2x2 rect 41 12 94
246 palette outside 8x1 rect 35 9 74
247 palette outside 8x1 rect 22 9 74
248 palette outside 8x1 rect 22 9 74
249 palette photo
253 compact outside 1x1 disc 55 15 91
255 palette outside 2x2 rect 40 14 90
259 palette photo
261 palette outside 6x4 disc 16 13 92
267 palette edge 3x2 disc 12 14 88
268 compact inside 1x1 disc 36 16 92
269 palette photo
270 palette edge 3x2 disc 12 14 88
271 palette edge 3x2 disc 12 14 88
272 compact inside 1x1 rect 27 12 87
274 compact photo
279 compact photo
280 palette outside 3x3 rect 28 10 94 foil 15 85 1 17
283 compact outside 1x1 disc 46 11 91 foil 22 78 5 23
301 compact outside 1x1 disc 41 19 90 foil 22 78 5 23
800 palette closed 5x2 disc 0 5 90
801 palette outside 5x3 rect 26 13 88 dark 6 74 11 20
802 compact photo
804 compact photo
805 compact outside 1x1 disc 38 13 91
807 compact outside 2x2 rect 41 14 91
808 compact outside 1x1 rect 41 14 91
810 palette outside 3x2 rect 23 8 89 white 2 98 0 14
811 palette inside 2x2 rect 42 13 86
812 palette outside 6x1 rect 45 10 83 dark 4 75 1 23
813 palette photo
814 palette edge 4x3 disc 12 13 92
815 palette edge 4x3 disc 12 13 92
816 palette outside 4x3 rect 24 9 91 dark 40 60 3 16
818 jar photo
820 jar photo
823 palette outside 7x2 rect 32 7 72 white 19 81 4 18
827 palette outside 4x1 rect 35 7 86
831 compact inside 1x1 disc 26 18 92
835 jar shut
838 compact outside 1x1 disc 47 17 89 foil 22 78 5 23
840 compact outside 1x1 disc 39 12 91 foil 22 78 5 23
843 palette outside 6x1 rect 55 9 83 dark 8 92 2 29
844 palette outside 6x5 disc 14 11 92 dark 18 82 2 10
846 compact photo
1201 compact outside 1x1 rect 28 14 92 dark 15 85 1 18
1202 compact outside 1x2 rect 24 14 91 foil 15 85 1 17
`;
// Visual evidence in the source photos. These tags select shared
// extraction rules, never replacement colors, geometry or text.
const embossed = new Set([58, 62, 807, 808, 805, 831, 1201, 272]);
// Additional row readings. Each group describes the number of joined
// shades in each pan, the left edge and the lower boundary of that row.
const upperRows = new Map([[61, { groups: [3, 2], left: .123, bottom: .557 }]]);
// Rotate sideways photos to put the hinge at the top.
const sideways = new Map([[246, 90], [247, -90], [248, -90]]);
// Surviving lettering after inspecting the flattened covers at full size.
const legible = new Set([68, 83, 237, 812, 816, 823, 843]);
const omissions = new Map([
  [246, 'dual-ended applicator'], [247, 'brush'], [248, 'dual-ended applicator'],
  [242, 'paired applicators in the lower slot'], [243, 'dual-ended brush in the lower slot'],
  [823, 'brush in the lower slot']
]);
export const cases = readings.trim().split('\n').map(line => {
  const [key, kind, pose, grid, shape, seam, left, bottom, ink, ...box] = line.split(' ');
  const [cols, rows] = (grid ?? '1x1').split('x').map(Number);
  const item = products.find(p => p.guess.id === Number(key));
  if (!item)
    throw Error(key);
  return { ...item, reading: { upper: upperRows.get(+key), turn: sideways.get(+key) ?? 0, legible: legible.has(+key), pressed: embossed.has(+key), skip: omissions.get(+key), kind, pose, cols, rows, shape, ink, box: box.map(v => Number(v) / 100), seam: +seam / 100, left: +left / 100, bottom: +bottom / 100 } };
});
