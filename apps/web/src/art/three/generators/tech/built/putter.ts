/** Winged mallet putter seen from below: sole z = 0 facing the viewer, face along y = 0, crown and shaft behind. */
import * as T from 'three';
import { creased, look, ringOf, sweep, turned, type Maker, type P2, type P3 } from './core';
import { pairs } from './mould';

const both = (half: number[]): P2[] => { const r = pairs(half); return [...r, ...r.filter(([x]) => x > .01).reverse().map(([x, y]) => [-x, y] as P2)]; };
/** An outline with eased corners, cut through where there are holes, from z = a up to z = b. */
function plate(edge: P2[], a: number, b: number, ease: number, holes: P2[][] = [], corner = .12) {
  const round = (l: P2[], C: T.Path) => { const n = l.length; l.forEach((p, i) => { const o = l[(i + n - 1) % n]!, q = l[(i + 1) % n]!, f = (t: P2) => { const d = Math.hypot(t[0] - p[0], t[1] - p[1]), k = Math.min(.45, corner / d); return [p[0] + (t[0] - p[0]) * k, p[1] + (t[1] - p[1]) * k] as P2; }, s = f(o), e = f(q); if (i) C.lineTo(...s); else C.moveTo(...s); C.quadraticCurveTo(p[0], p[1], ...e); }); C.closePath(); };
  const s = new T.Shape(); round(edge, s); for (const h of holes) { const p = new T.Path(); round(h, p); s.holes.push(p); }
  const g = new T.ExtrudeGeometry(s, { depth: b - a - 2 * ease, bevelEnabled: true, bevelThickness: ease, bevelSize: ease, bevelOffset: -ease, bevelSegments: 3, curveSegments: 5 });
  g.translate(0, 0, a + ease); g.deleteAttribute('uv'); return g;
}
export function putter(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all';
  const own = { print: .96, tol: .35, graze: .3 }, bare = { print: 0 };
  const steel = look(c.steel!, { metal: .55, rough: .35, ...own }), dark = look(c.dark!, { metal: .3, rough: .45, ...own }), under = look(c.dark!, { metal: .3, rough: .5, ...own }), rod = look('#a6a7aa', { metal: .75, rough: .25, ...bare }), rubber = look('#171718', { rough: .9, ...bare });
  const [silver, H, step, deep] = k.a('levels') as [number, number, number, number];
  const sole = both(k.a('sole')), gap = both(k.a('gap')), body = both(k.a('body')), top = both(k.a('top')), floor = pairs(k.a('floor'));
  const put = (e: T.BufferGeometry, m: T.Material) => k.fast ? k.add(e, m, g, [0, 0, 0], 0) : g.add(new T.Mesh(creased(e, .5), m));
  put(plate(sole, -silver, 0, .06, [gap]), steel);
  put(plate(body, -H, .02, .08), dark);
  put(plate(floor, -silver - .15, -Math.min(deep, silver - .12), .05), under);
  put(plate(pairs(k.a('well')), -silver - .1, -.4, .05), under);
  put(plate(top, -H, -silver + .02, .1, [], .35), dark);
  // Crown: a lower step behind the topline and one long sight line, let into the plate.
  const half = top.reduce((m, [x]) => Math.max(m, x), 0), rear = top.reduce((m, [, y]) => Math.min(m, y), 0);
  const bar = (w: number, h: number, x: number, y: number, m: T.Material, up: number) => put(plate([[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]], -H - up, -H + .1, .02), m);
  bar(half * 1.86, .62, 0, -.44, dark, step);
  bar(.12, -rear - 1.15, 0, (rear - .95) / 2, look('#e6e6e4', { rough: .5, ...bare }), .025);
  // Two weights in the sole.
  const [dx, dy, r] = k.a('weights') as P3;
  for (const s of [-1, 1]) {
    k.add(turned([[r, -.2], [r, .03], [r * .97, .045], [r * .93, .02], [r * .91, .045], [r * .5, .05], [r * .47, .03], [r * .44, .09], [r * .42, .105], [0, .105]], 56), steel, g, [s * dx, dy, 0], .5);
    k.mark(s > 0 ? 'discR' : 'discL', s * dx, dy, .05);
  }
  sole.slice(0, sole.length / 2 + 1).forEach(([x, y], i) => { k.mark('a' + i, x, y, 0); k.mark('b' + i, -x, y, 0); });
  gap.slice(0, gap.length / 2).forEach(([x, y], i) => { k.mark('c' + i, x, y, 0); k.mark('d' + i, -x, y, 0); });
  k.mark('topL', -body[0]![0], 0, -H); k.mark('topR', body[0]![0], 0, -H);
  // The catalog photo is cut off at the head, so fitting looks at the head alone.
  if (k.fast) return;
  // Neck, shaft and grip leave the crown on the heel side at the usual lean.
  const [nx, ny, lie, long, hold] = k.a('shaft') as [number, number, number, number, number], tilt = new T.Group(); tilt.position.set(nx, ny, -H); tilt.rotation.set(0, Math.PI + lie, 0); g.add(tilt);
  k.add(turned([[.62, -.1], [.6, .08], [.46, .25], [.42, .9], [.36, .98], [.3, 1.0]], 32), dark, tilt, [0, 0, 0], .6);
  k.add(turned([[.27, .9], [.33, long - hold]], 24), rod, tilt, [0, 0, 0], .6);
  k.add(turned([[.36, long - hold - .02], [.42, long - hold + .15], [.56, long - .5], [.55, long - .12], [.42, long], [0, long]], 28), rubber, tilt, [0, 0, 0], .6);
  k.add(sweep([[0, .5, long - hold + .8], [0, .56, long - .8]], () => rib(), [1, 0, 0]), rubber, tilt, [0, 0, 0], .5);
}
const rib = (): P2[] => ringOf(.12, 8);
