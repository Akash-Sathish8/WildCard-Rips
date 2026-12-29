/** Putting mats. 1 unit = 10 cm; the mat runs away from the player along -z, y up. */
import * as T from 'three';
import { box, look, smooth, sweep, turned, type Maker, type P2, type P3 } from './core';

const PI = Math.PI;
/** A flat strip that follows a path of (z, y), its rows close together where the path bends. */
function strip(path: P2[], x0: number, x1: number, deep: number, cols: number) {
  const pos: number[] = [], idx: number[] = [], n = path.length, w = cols + 1;
  const at = (i: number, up: number, j: number) => { const a = path[Math.max(0, i - 1)]!, b = path[Math.min(n - 1, i + 1)]!, dz = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dz, dy) || 1, p = path[i]!; pos.push(x0 + (x1 - x0) * j / cols, p[1] - up * Math.abs(dz) / m, p[0] - up * dy / m * Math.sign(-dz || 1) * -1); };
  for (const up of [0, deep]) for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) at(i, up, j);
  const v = (s: number, i: number, j: number) => (s * n + i) * w + j, quad = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, a, c, d);
  for (let i = 0; i + 1 < n; i++) { for (let j = 0; j < cols; j++) { quad(v(0, i, j), v(0, i, j + 1), v(0, i + 1, j + 1), v(0, i + 1, j)); quad(v(1, i, j), v(1, i + 1, j), v(1, i + 1, j + 1), v(1, i, j + 1)); } quad(v(0, i, 0), v(0, i + 1, 0), v(1, i + 1, 0), v(1, i, 0)); quad(v(0, i, cols), v(1, i, cols), v(1, i + 1, cols), v(0, i + 1, cols)); }
  for (let j = 0; j < cols; j++) { quad(v(0, 0, j), v(1, 0, j), v(1, 0, j + 1), v(0, 0, j + 1)); quad(v(0, n - 1, j), v(0, n - 1, j + 1), v(1, n - 1, j + 1), v(1, n - 1, j)); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** A plate in the y-z plane, cut from an outline with holes. */
export function plate(out: P2[], holes: P2[][], deep: number, soft = .03) {
  const s = new T.Shape(out.map(([a, b]) => new T.Vector2(a, b))); for (const h of holes) s.holes.push(new T.Path(h.map(([a, b]) => new T.Vector2(a, b))));
  const g = new T.ExtrudeGeometry(s, { depth: deep - 2 * soft, bevelEnabled: soft > 0, bevelSize: soft, bevelThickness: soft, bevelOffset: -soft, bevelSegments: 2, curveSegments: 1 }); g.translate(0, 0, -deep / 2 + soft); return g;
}
export const ring = (r: number, n: number, cx = 0, cy = 0, from = 0, to = 2 * PI): P2[] => Array.from({ length: n }, (_, i) => { const a = from + (to - from) * i / (to - from > 6.2 ? n : n - 1); return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as P2; });

/** An open ring round z: its section is given as (radius, z), so nothing closes the middle. */
const hoop = (sec: P2[], n: number) => sweep(ring(1, n).map(([x, y]) => [x * sec[0]![0], y * sec[0]![0], 0] as P3), () => sec.map(([r, z]) => [z, sec[0]![0] - r] as P2), [0, 0, 1], true);

/** A long mat that climbs to a hole in a clear reel, with a rail that rolls the ball back. */
export function reelmat(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = 1;
  const [W, thick] = k.a('mat') as P2, [knee, shelf, high] = k.a('ramp') as P3, hr = k.n('hole'), crest = shelf - 3.1 * hr - .7; // the level part always holds the whole hole
  const own = { print: 1, tol: .6 }, turf = look(c.turf!, { rough: .95, ...own, graze: .16 }), rim = look(c.edge!, { rough: .9, ...own, graze: .2 }), under = look('#26402a', { rough: .95, print: 0 });
  const clear = look(c.reel!, { rough: .22, coat: .5, ...own, print: .92, graze: .3, opacity: .82, through: true, double: true, glow: .38 }), wall = look(c.wall!, { rough: .25, coat: .5, ...own, print: .96, graze: .2, tol: 1.2, opacity: .9, through: true, double: true, glow: .5 }), lip = look(c.lip!, { rough: .3, coat: .4, ...own, graze: .3, glow: .45 }), rail = look('#f1f1f1', { rough: .4, ...own, graze: .24 }), grey = look('#b9babd', { rough: .5, ...own, graze: .24 });
  const n = k.fast ? 1 : 2;
  // Mat: flat, a soft climb, then the level shelf with the hole cut through it.
  const bend = smooth([[-knee + 1.1, thick], [-knee + .35, thick + .02], [-knee - .25, thick + .2], [-(knee + crest) / 2, thick + (high - thick) * .52], [-crest + .28, high - .22], [-crest - .25, high - .02], [-crest - .7, high]], 24 * n) as P2[];
  const path: P2[] = [...Array.from({ length: 10 * n }, (_, i) => [-(knee - 1.1) * i / (10 * n), thick] as P2), ...bend];
  k.add(strip(path, -W / 2, W / 2, thick * .8, 8), turf, g, [0, 0, 0], .6);
  const hx = k.n('holex'), zs = -crest - .7, hz = -shelf + 1.7 * hr;
  const top = new T.Group(); top.position.set(0, high - thick * .4, 0); top.rotation.x = -PI / 2; g.add(top);
  k.add(plate([[-W / 2, -zs], [W / 2, -zs], [W / 2, shelf], [-W / 2, shelf]], [ring(hr, 40, hx, -hz)], thick * .8, 0), turf, top, [0, 0, 0], .5);
  const cup = hoop([[hr - .02, -.62], [hr + .02, -.62], [hr + .02, thick * .2], [hr - .02, thick * .2]], 40); k.add(cup, clear, top, [hx, -hz, 0], .5); k.add(turned([[0, -.64], [hr, -.64]], 40), clear, top, [hx, -hz, 0], .5);
  // Near end: a firm strip with two studs.
  k.add(box(W, .3, thick * 1.02, .03, .02), rim, g, [0, thick * .51, -.12], .5).rotation.x = -PI / 2;
  for (const s of [-1, 1]) k.add(turned([[.12, 0], [.12, .02], [.1, .035], [0, .035]], 24), look('#2b2c2c', { rough: .6, ...own, graze: .2 }), g, [s * W * .4, thick, -.14], .5).rotation.x = -PI / 2;
  k.add(box(W - .5, knee - 2.4, .03, .02, 0), under, g, [0, .015, -knee / 2 + .6], .5).rotation.x = -PI / 2;
  k.mark('nl', -W / 2, thick, 0); k.mark('nr', W / 2, thick, 0); k.mark('kl', -W / 2, thick, -knee); k.mark('kr', W / 2, thick, -knee); k.mark('bl', -W / 2, high, -shelf); k.mark('br', W / 2, high, -shelf); k.mark('hole', hx, high, hz);
  // Reel. Three rings on one axle; the outer two stand on flat feet.
  const [cy, past, R, r2, r3] = k.a('reel') as [number, number, number, number, number], [xl, xb, xc] = k.a('discs') as P3, cz = shelf + past, xa = Math.min(xl, -W / 2 - .09 - Math.abs(k.a('set')[1]!) * (high + .1)), m = k.fast ? 40 : 72, t = .07;
  const [turn, lean] = k.a('set') as P2, seat = new T.Group(); seat.position.set(0, 0, -cz); seat.rotation.set(0, turn, lean); g.add(seat); // the reel may stand a little askew to the mat
  const hub = new T.Group(); hub.position.set(0, cy, 0); hub.rotation.y = PI / 2; seat.add(hub); // its x is world -z, its z is world x
  const foot = (r: number): P2[] => [...ring(r, m, 0, 0, -.2 * PI, 1.2 * PI), [-r * .5, -cy], [r * .5, -cy]];
  const arch = (r: number): P2[] => [...ring(r, 28, 0, 0, .06 * PI, .94 * PI), [-r * .98, r * .02], [r * .98, r * .02]];
  const spool = r3 * .74;
  k.add(plate(foot(R), [arch(R * .6).map(([a, b]) => [a, b - R * .08] as P2)], t), clear, hub, [0, 0, xa], .5);
  k.add(plate(ring(r2, m), [ring(spool - .06, 48)], t), clear, hub, [0, 0, xb], .5);
  k.add(plate(foot(r3), [ring(r3 * .66, 48)], t), clear, hub, [0, 0, xc], .5);
  k.add(hoop([[spool - .05, xb], [spool, xb], [spool, xc], [spool - .05, xc]], 56), clear, hub, [0, 0, 0], .5);
  // A thicker rim; on the standing rings it stops where the foot begins.
  for (const [x, r, stands] of [[xa, R, 1], [xb, r2, 0], [xc, r3, 1]] as P3[]) k.add(stands ? sweep(ring(r - .03, m, 0, 0, -.2 * PI, 1.2 * PI).map(([a, b]) => [a, b, 0] as P3), () => [[-.09, -.04], [.09, -.04], [.09, .04], [-.09, .04]] as P2[], [0, 0, 1]) : hoop([[r - .07, -.09], [r + .01, -.09], [r + .01, .09], [r - .07, .09]], m), lip, hub, [0, 0, x], .5);
  // Backstop: a curved wall round the back, stiffened with ribs, that the ball runs into; the band winds on it.
  const [b0, b1, br] = k.a('back') as P3, arc = Array.from({ length: 21 }, (_, i) => { const a = b0 + (b1 - b0) * i / 20; return [br * Math.cos(a), br * Math.sin(a), 0] as P3; });
  const span = xb - xa, mid = (xa + xb) / 2;
  k.add(sweep(arc, () => [[-span / 2, -.035], [span / 2, -.035], [span / 2, .035], [-span / 2, .035]] as P2[], [0, 0, 1]), wall, hub, [0, 0, mid], .5);
  for (const f of [-.36, 0, .36]) k.add(sweep(arc.slice(0, -3).map(([x, y]) => [x * 1.035, y * 1.035, 0] as P3), () => [[-.035, -.05], [.035, -.05], [.035, .05], [-.035, .05]] as P2[], [0, 0, 1]), clear, hub, [0, 0, mid + f * span], .5);
  // Shelf under the hole.
  k.add(box(W - .1, shelf - crest - .5, .08, .04, .01), clear, g, [0, high - thick * .8 - .06, -(shelf + crest + .5) / 2], .5).rotation.x = -PI / 2;
  const mark = (name: string, x: number, y: number, z = 0) => { const c = Math.cos(lean), d = Math.sin(lean), u = x * c - y * d, v = x * d + y * c; k.mark(name, u * Math.cos(turn) + z * Math.sin(turn), v, -cz - u * Math.sin(turn) + z * Math.cos(turn)); };
  { const e = arc.at(-1)!; mark('wl', xa, e[1] + cy, -e[0]); mark('wr', xb, e[1] + cy, -e[0]); }
  mark('lt', xa, cy + R); mark('mt', xb, cy + r2); mark('rt', xc, cy + r3); mark('mb', xb, cy - r2);
  // Ball rail: a white channel from the reel back to the player, with a stop at the near end.
  const [rx, rw, rh, ry] = k.a('rail') as [number, number, number, number], thin = (i: number) => 1 - .3 * Math.max(0, (i - 28) / 11), run = [...Array.from({ length: 16 }, (_, i) => [rx, .02, -.12 - (knee + .7) * i / 16]), ...smooth([[rx, .02, -knee - .82], [rx, .03, -knee - 1.4], [rx, ry * .22, -knee - 2.1], [rx, ry * .62, -(knee + 2.1 + cz - 1.2) / 2], [rx, ry, -cz + 1.2]], 24), [rx, ry + .02, -cz + .95]] as P3[];
  k.add(sweep(run, (i) => ([[-rw / 2, 0], [rw / 2, 0], [rw / 2, rh], [rw * .3, rh], [rw * .16, rh * .35], [-rw * .16, rh * .35], [-rw * .3, rh], [-rw / 2, rh]] as P2[]).map(([x, y]) => [x * thin(i), y] as P2), [1, 0, 0]), rail, g, [0, 0, 0], .5);
  k.add(sweep(run, () => [[-rw * .11, rh * .36], [rw * .11, rh * .36], [rw * .11, rh * .4], [-rw * .11, rh * .4]] as P2[], [1, 0, 0]), grey, g, [0, 0, 0], .5);
  k.add(box(rw * 1.08, .26, rh * 1.15, .05, .03), rail, g, [rx, rh * .55, -.02], .5).rotation.x = -PI / 2;
}
