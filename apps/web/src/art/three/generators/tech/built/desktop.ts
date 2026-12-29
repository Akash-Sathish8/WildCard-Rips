/** The 24-inch iMac: 54.7 x 46.1 cm, 11.5 mm thin, on an aluminium foot 14.7 cm deep. */
import * as T from 'three';
import { box, cyl, hoop, look, rrect, slab, smooth, type Maker, type P2, type P3 } from './core';

const W = 54.7, TOP = 46.1, D = 1.15;

/** The poppy wallpaper, drawn again as smooth shapes on the whole 16:9 screen. */
function art(c: CanvasRenderingContext2D, w: number, h: number) {
  const X = w / 160, Y = h / 90;
  // a closed curve through its points; a point given twice is a corner
  const blob = (color: string, pts: number[][]) => {
    c.fillStyle = color;
    c.beginPath();
    smooth(pts, pts.length * 12, true).forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x! * X, y! * Y));
    c.fill();
  };
  c.fillStyle = '#ffd6c6';
  c.fillRect(0, 0, w, h);
  // upper wings
  blob('#ffae2b', [[24, 24], [31, 16], [40, 12.4], [49, 12], [58, 15], [64, 20], [68, 29], [68, 36], [55, 36], [40, 30]]);
  blob('#f4582b', [[20, 28], [20, 28], [35, 28], [51, 23.5], [58, 27], [66, 33], [76, 43], [76, 45], [66, 45.6], [57, 43.5], [51, 39], [47, 35], [42, 38], [36, 42], [28, 43.4], [20, 42], [20, 42]]);
  blob('#ff9b78', [[20, 17], [20, 17], [33, 17.4], [44, 20], [50, 23.4], [44, 29], [35, 31], [27, 30], [20, 26], [20, 26]]);
  blob('#1f3fc0', [[56, 30], [60, 29], [66, 32.5], [71, 37], [76, 42], [70, 40.8], [62, 39.4], [61, 35.5], [52, 38], [52, 38], [59, 33]]);
  blob('#e6b0dd', [[96, 28], [104, 22], [115, 18.5], [128, 15], [140, 13.8], [140, 30], [118, 31]]);
  blob('#1f3fc0', [[91, 16], [91, 16], [102, 16.6], [114, 19], [114, 19], [103, 24], [91, 30], [91, 30], [92, 22]]);
  blob('#f4582b', [[79, 44], [84, 37], [91, 31], [99, 27.4], [112, 27], [124, 27.6], [135, 27.6], [138, 20], [140, 14], [140, 14], [146, 13.4], [152, 14], [152, 14], [152, 26], [149, 35], [142, 41], [132, 43.4], [122, 41], [114, 36], [110, 33], [107, 39], [101, 44], [94, 45.6], [86, 44.6]]);
  // lower wings
  blob('#e6b0dd', [[12, 60], [22, 52], [34, 45], [41, 44], [44, 50], [32, 60], [20, 66]]);
  blob('#1f3fc0', [[22, 64], [30, 57], [42, 52], [54, 48.6], [61, 48.6], [58, 54], [46, 60], [38, 66], [30, 71.4], [25, 68]]);
  blob('#f4582b', [[10, 76], [16, 70], [22, 65], [30, 71], [40, 65], [51, 59.6], [51, 66], [47, 74], [41, 80], [32, 82.6], [20, 81]]);
  blob('#ffae2b', [[58, 74], [71, 74], [71, 79], [66, 83], [60, 81]]);
  blob('#f4582b', [[77, 46.6], [66, 46.6], [58, 49], [58, 55], [53, 64], [52, 71], [56, 77], [62, 78], [68, 74], [70, 64], [72, 54]]);
  blob('#ff9b78', [[106, 50], [116, 46.6], [127, 46.6], [136, 50], [142, 58], [142, 68], [130, 66]]);
  blob('#e6b0dd', [[86, 57], [92, 56], [92, 66], [88, 69]]);
  blob('#e6b0dd', [[94, 88], [98, 83], [106, 80.4], [114, 82], [121, 88]]);
  blob('#f4582b', [[80, 46.6], [92, 47], [104, 49.6], [118, 54], [130, 60], [138, 68], [140, 76], [134, 82], [127, 83], [118, 80], [112, 74], [108, 62], [103, 57], [94, 57.4], [87, 55]]);
  blob('#1f3fc0', [[103, 58], [111, 57.4], [110, 60.4], [118, 60.4], [118, 60.4], [111, 65], [117, 67], [117, 72], [114, 75.4], [110, 73], [109, 66]]);
  blob('#f4582b', [[93, 58], [99, 56], [104, 62], [106, 71], [103, 76.6], [97, 78], [91, 76], [87, 71], [90, 65]]);
  blob('#ffb52b', [[126, 64], [131, 60], [138, 61], [144, 68], [149, 74], [146, 79], [138, 82.6], [130, 79], [126, 72]]);
  c.strokeStyle = '#f6bd62'; c.lineWidth = 3 * X; c.lineCap = 'round';
  c.beginPath(); c.moveTo(78 * X, 38 * Y); c.lineTo(78.3 * X, 85 * Y); c.stroke();
  c.strokeStyle = '#b5705c'; c.lineWidth = .45 * X;
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo((78 + s) * X, 44 * Y); c.quadraticCurveTo((78 + s) * X, 30 * Y, (78 + 6 * s) * X, 25 * Y); c.stroke(); }
  // the drawing app around it
  c.fillStyle = '#e2603d'; c.fillRect(0, 0, w, 1.9 * Y);
  c.fillStyle = '#fbf5f3'; c.fillRect(0, 1.9 * Y, w, 7 * Y);
  c.fillStyle = '#f5edea'; c.fillRect(0, 8.9 * Y, 19 * X, 35.5 * Y);
  c.fillStyle = '#fff'; c.fillRect(0, 88.4 * Y, w, 1.6 * Y);
  const bar = (color: string, x: number, y: number, a: number, b: number) => { c.fillStyle = color; c.fillRect(x * X, y * Y, a * X, b * Y); };
  for (const [y, color, a] of [[12, '#b9b2b0', 9], [15, '#c8664f', 5], [17, '#a7a09e', 11], [19.6, '#8d8785', 6], [22, '#8a8583', 11], [24.6, '#d9d2cf', 12], [32.4, '#b3787a', 14], [36, '#b0494d', 5], [39.4, '#cfc7c5', 10], [41.8, '#c4bcba', 12]] as const) bar(color, 2, y, a, .9);
  ['#46b83a', '#5ad0b0', '#2b8be0', '#3a2ac0', '#5b1a86', '#1d0f2c'].forEach((q, i) => bar(q, 2 + i * 2.9, 27, 2.95, 1.7));
  for (const [x, y, a] of [[4, 5, 7], [21, 5.6, 14], [40, 5.2, 9], [54, 5.6, 17], [76, 4.8, 9], [92, 3, 16], [115, 3.4, 9], [132, 3.6, 12], [150, 3, 6]] as const) bar('#8f8a8a', x, y, a, .8);
  bar('#d9d8d8', 20, 6.6, 140, 2);
  bar('#8b8f98', 2, 88.7, 5, .8); bar('#7c8088', 10, 88.7, 9, .8); bar('#a5a7ac', 24, 88.7, 12, .8);
}

const APPLE = 'M12.15 6.9c-.95 0-2.42-1.08-3.96-1.04-2.04.03-3.91 1.18-4.96 3.01-2.12 3.68-.55 9.1 1.52 12.09 1.01 1.45 2.21 3.09 3.79 3.04 1.52-.07 2.09-.99 3.94-.99 1.83 0 2.35.99 3.96.95 1.64-.03 2.68-1.48 3.68-2.95 1.16-1.69 1.64-3.32 1.66-3.41-.04-.01-3.18-1.22-3.22-4.86-.03-3.04 2.48-4.49 2.6-4.56-1.43-2.09-3.62-2.32-4.39-2.38-2-.16-3.68 1.09-4.61 1.09zM15.53 3.83c.84-1.01 1.4-2.43 1.25-3.83-1.21.05-2.66.81-3.53 1.82-.78.9-1.46 2.34-1.27 3.71 1.34.1 2.72-.69 3.56-1.7';

export function desktop(k: Maker) {
  const tilt = k.n('tilt'), low = k.n('low'), H = TOP - low;
  const shell = look('#f0805a', { metal: .35, rough: .36, print: .8, tol: 1.5, graze: .15 }), pale = look('#f3b79e', { metal: .15, rough: .42, print: .8, tol: 1.5, graze: .15 });
  // The foot: a flat plate and a leaning post with the hole for the cable.
  const g = k.group, fw = k.n('footW'), fd = k.n('footD'), fz = k.n('footZ');
  k.add(box(fw, fd, k.n('footT'), .3, .1, .1), pale, g, [0, k.n('footT') / 2, fz]).rotation.x = -Math.PI / 2;
  const zb = k.n('postZ'), hinge = low + k.n('hinge');
  const foot: P3 = [0, .4, zb], head: P3 = [0, hinge, k.n('headZ')];
  const lean = Math.atan2(head[2] - foot[2], head[1] - foot[1]), long = Math.hypot(head[1] - foot[1], head[2] - foot[2]);
  const post = new T.Group();
  post.position.set(0, foot[1], foot[2]);
  post.rotation.x = lean;
  g.add(post);
  const plate = new T.Shape(rrect(k.n('postW'), long, .3, 5).map(([x, y]) => new T.Vector2(x, y + long / 2)));
  plate.holes.push(new T.Path(rrect(3.1, 3.1, 1.55, 12).map(([x, y]) => new T.Vector2(x, y + long * .42))));
  k.add(new T.ExtrudeGeometry(plate, { depth: .5, bevelThickness: .06, bevelSize: .06, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -.25), pale, post);
  k.add(hoop(1.62, .1), pale, post, [0, long * .42, -.27]);
  k.add(hoop(1.62, .1), pale, post, [0, long * .42, .27]);
  // The screen turns on a bar at the top of the post.
  const turn = new T.Group();
  turn.position.set(0, hinge, head[2]);
  g.add(turn);
  k.add(cyl(.62, fw * .96, 28, .05), shell, turn).rotation.y = Math.PI / 2;
  // what the bar carries: a short block fixed to the back of the screen
  const reach = k.n('bodyZ') - D / 2;
  if (reach > .1) k.add(box(k.n('postW') * .9, 1.1, reach + .1, .3, .05), shell, turn, [0, 0, reach / 2]);
  const body = new T.Group();
  body.position.set(0, low - hinge + H / 2, k.n('bodyZ'));
  turn.add(body);
  k.add(box(W, H, D, 1.25, .1, .1, 8), shell, body);
  const chin = k.n('chin'), rim = .06;
  const face = (x0: number, x1: number, y0: number, y1: number, r: number[]): P2[] => {
    const c: P2[] = [];
    [[x1, y1, 0], [x0, y1, 1], [x0, y0, 2], [x1, y0, 3]].forEach(([x, y, q], i) => { const s = r[i]!; for (let j = 0; j <= 8; j++) { const a = (q! + j / 8) * Math.PI / 2; c.push([x! + s * (Math.cos(a) - (q === 0 || q === 3 ? 1 : -1)), y! + s * (Math.sin(a) - (q! < 2 ? 1 : -1))]); } });
    return c;
  };
  const a = W / 2 - rim, b = H / 2 - rim;
  k.add(slab(() => face(-a, a, -b, -H / 2 + chin, [.001, .001, 1.1, 1.1]), .1, 0, 0, 1), look('#fbc6ac', { emit: .5, metal: .1, rough: .45, print: .97, tol: 1.5, graze: .15 }), body, [0, 0, D / 2 + .01]);
  k.add(slab(() => face(-a, a, -H / 2 + chin, b, [1.1, 1.1, .001, .001]), .12, 0, 0, 1), look('#fbf8f6', { rough: .12, coat: .5, emit: .7, print: .95, tol: 1.5, graze: .15 }), body, [0, 0, D / 2 + .012]);
  const sw = 52.1, sh = sw * 9 / 16, sy = H / 2 - k.n('brow') - sh / 2;
  const screen = new T.PlaneGeometry(sw, sh);
  k.add(screen, look('#ffffff', { map: k.canvas(1920, 1080, art), rough: .1, coat: .4, emit: 1, print: k.n('ink'), graze: .15, tol: 1.5 }), body, [0, sy, D / 2 + .09], 0);
  k.add(new T.CircleGeometry(.22, 20), look('#1b1b1f', { print: 0 }), body, [0, H / 2 - .62, D / 2 + .08], 0);
  // Back: logo, sockets and the power inlet; headphone jack on the left edge.
  const mark = k.canvas(256, 256, (c) => { c.fillStyle = '#b8472a'; c.setTransform(10, 0, 0, 10, 8, 8); c.fill(new Path2D(APPLE)); });
  if (mark) {
    const m = new T.MeshPhysicalMaterial({ map: mark, transparent: true, roughness: .2, metalness: .3, envMapIntensity: .5 });
    k.add(new T.PlaneGeometry(9, 9), m, body, [0, H * .08, -D / 2 - .012], 0).rotation.y = Math.PI;
  }
  const hole = look('#3a1710', { print: 0, rough: .6 });
  for (const x of [15.2, 17.6, 20, 22.4]) k.add(box(.9, .3, .1, .15, .02), hole, body, [-x, -H / 2 + 3.2, -D / 2 + .02]);
  k.add(cyl(.95, .16, 36), look('#f6d2c3', { print: 0 }), body, [0, -H / 2 + 5.4, -D / 2 + .02]);
  k.add(cyl(.62, .2, 30), hole, body, [0, -H / 2 + 5.4, -D / 2 + .02]);
  k.add(cyl(.2, .1, 20), hole, body, [-W / 2 + .02, -H / 2 + k.n('jack'), 0]).rotation.y = Math.PI / 2;
  turn.rotation.x = -tilt;
  const pw = k.n('postW') / 2;
  k.mark('postB', -pw, 0, -.3, post); k.mark('postT', -pw, long * .8, -.3, post); k.mark('postBR', pw, 0, .3, post); k.mark('postTR', pw, long * .8, .3, post);
  k.mark('tl', -W / 2, H / 2, D / 2, body); k.mark('bl', -W / 2, -H / 2, D / 2, body);
  k.mark('tr', W / 2, H / 2, D / 2, body); k.mark('br', W / 2, -H / 2, D / 2, body);
  k.mark('tlb', -W / 2, H / 2, -D / 2, body); k.mark('blb', -W / 2, -H / 2, -D / 2, body);
  k.mark('chinL', -W / 2, -H / 2 + chin, D / 2, body); k.mark('chinR', W / 2, -H / 2 + chin, D / 2, body);
  k.mark('jack', -W / 2, -H / 2 + k.n('jack'), 0, body);
  k.mark('scrTL', -sw / 2, sy + sh / 2, D / 2 + .09, body); k.mark('scrBL', -sw / 2, sy - sh / 2, D / 2 + .09, body);
  k.mark('scrTR', sw / 2, sy + sh / 2, D / 2 + .09, body); k.mark('scrBR', sw / 2, sy - sh / 2, D / 2 + .09, body);
  k.mark('footBL', -fw / 2, 0, fz - fd / 2); k.mark('footFR', fw / 2, 0, fz + fd / 2); k.mark('footFL', -fw / 2, 0, fz + fd / 2);
  k.joint(turn, 'Tilt screen', (t) => { turn.rotation.x = -tilt - .3 * t; });
}
