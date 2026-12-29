/** Cube camera on a ball stand: body, face plate and lens well in one run of rounded squares, a turned foot, and its cable. y up, 0 = top of the foot. */
import * as T from 'three';
import { box, look, rings, ringOf, rrect, smooth, sweep, turned, type Maker, type P2, type P3 } from './core';

export function minicam(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = 2;
  const own = { print: .95, tol: .3, graze: .34 }, bare = { print: 0 };
  const shell = look(c.shell!, { rough: .55, ...own }), plate = look(c.plate!, { rough: .5, ...own }), well = look(c.well!, { rough: .6, ...own }), glass = look(c.glass!, { rough: .1, coat: .8, ...own }), seam = look('#101011', { rough: .8, ...own }), lamp = look(c.lamp!, { rough: .3, ...own }), foot = look('#1b1b1c', { rough: .95, ...bare }), cord = look(c.cord!, { rough: .6, ...own });
  const up = new T.Group(); up.rotation.x = -Math.PI / 2; g.add(up);
  // Foot: base, post, ball shoulder and neck, all turned.
  const [R, tall, R2] = k.a('base') as P3, post = k.a('post'), wall: P2[] = []; for (let i = 0; i < post.length; i += 2) wall.push([post[i]!, post[i + 1]!]);
  const slope = k.n('slope');
  k.add(turned([[0, -tall], [R2 - .1, -tall], [R2, -tall + .05], ...(smooth([[R2, -tall + .06], [R, -tall * .62], [R - .03, -slope - .16], [R - .16, -slope], [R - .5, -slope * .62], [wall[0]![0] + .5, -slope * .12], [wall[0]![0] - .1, 0]], 22) as P2[]), [0, 0]], 96), shell, up, [0, 0, 0], .5);
  k.add(turned([[0, -tall - .05], [R2 - .35, -tall - .05], [R2 - .3, -tall], [0, -tall]], 72), foot, up, [0, 0, 0], .5);
  k.add(turned([[0, -.02], ...wall, [0, wall.at(-1)![1]]], 80), shell, up, [0, 0, 0], .45);
  // Head: local z is the way it looks.
  const [x, y, z, yaw, pitch, roll] = k.a('head') as [number, number, number, number, number, number], [w, h, d, r, soft] = k.a('body') as [number, number, number, number, number], head = new T.Group();
  head.position.set(x, y, z); head.rotation.set(-pitch, yaw, roll, 'YXZ'); g.add(head);
  const sq = (W: number, H: number, rr: number, zz: number, dx = 0, dy = 0): P3[] => rrect(W, H, rr, 12).map(([a, b]) => [a + dx, b + dy, zz]), pw = k.n('pow');
  const at = (i: number, zz: number): P3[] => rrect(w - 2 * i, h - 2 * i, r - i * .8, 12, pw).map(([a, b]) => [a, b, zz]);
  const [edge, lip, dome] = k.a('plate') as P3, f = d / 2, rows: P3[][] = [];
  for (let i = 0; i <= 9; i++) { const a = i / 9 * Math.PI / 2; rows.push(at(soft * (1 - Math.sin(a)), -f + soft * .62 * (1 - Math.cos(a)))); }
  for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; rows.push(at(edge * (1 - Math.cos(a)), f - lip + lip * Math.sin(a) - .03)); }
  k.add(rings(rows), shell, head, [0, 0, 0], .5);
  k.add(rings([at(edge - .01, f - .1), at(edge - .01, f - .015), at(edge + .035, f - .015), at(edge + .035, f - .1)]), seam, head, [0, 0, 0], .5);
  const [lx, ly, lw, lh, lr, deep, ring, eye] = k.a('lens') as [number, number, number, number, number, number, number, number], out = at(edge + .02, f), hole = sq(lw, lh, lr, f + dome, lx, ly);
  const mix = (t: number, zz: number): P3[] => out.map((p, i) => [p[0] + (hole[i]![0] - p[0]) * t, p[1] + (hole[i]![1] - p[1]) * t, zz]);
  k.add(rings([at(edge + .02, f - .08), out, mix(.06, f + dome * .35), mix(.3, f + dome * .8), mix(.65, f + dome), hole], { cap: false }), plate, head, [0, 0, 0], .5);
  const round = (q: number, zz: number): P3[] => ringOf(q, 200).slice(0, 0).concat(hole.map(([a, b]) => { const u = Math.atan2(b - ly, a - lx); return [lx + q * Math.cos(u), ly + q * Math.sin(u)] as P2; })).map(([a, b]) => [a, b, zz]);
  k.add(rings([sq(lw, lh, lr, f + dome, lx, ly), sq(lw - .06, lh - .06, lr - .03, f + dome - .05, lx, ly), round(ring + .02, f + dome - deep), round(ring, f + dome - deep), round(ring, f + dome - deep + .06), round(ring - .04, f + dome - deep + .09), round(eye + .05, f + dome - deep + .02), round(eye, f + dome - deep - .04), round(eye * .5, f + dome - deep - .05)]), well, head, [0, 0, 0], .5);
  k.add(turned(Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI / 2; return [eye * .98 * Math.cos(a), .3 * eye * Math.sin(a)] as P2; }), 48), glass, head, [lx, ly, f + dome - deep - .03], 0);
  const [sx, sy, sw, sh] = k.a('lamp') as [number, number, number, number];
  k.add(box(sw + .14, sh + .14, .06, (sh + .14) / 2, .02), seam, head, [sx, sy, f + dome * .75 - .022], .5); k.add(box(sw, sh, .06, sh / 2, .02), lamp, head, [sx, sy, f + dome * .75 - .012], .5);
  // Collar under the head, square to the head's turn.
  const [cw, cd, ch, cy] = k.a('collar') as [number, number, number, number], under = new T.Group(); under.position.set(x, 0, z); under.rotation.y = yaw; g.add(under);
  const lay = new T.Group(); lay.rotation.x = -Math.PI / 2; under.add(lay); k.add(box(cw, cd, ch, cd * .46, .1), shell, lay, [0, 0, cy + ch / 2], .5);
  // Back, plain: a socket low down, where the cable goes in.
  const path = k.a('cord'), pts: number[][] = []; for (let i = 0; i < path.length; i += 3) pts.push(path.slice(i, i + 3));
  head.updateMatrixWorld(true);
  const [ox, oy, thick] = k.a('socket') as P3, from = head.localToWorld(new T.Vector3(ox, oy, -f + .15)), step = head.localToWorld(new T.Vector3(ox, oy - .08, -f - .42));
  k.add(sweep(smooth([from.toArray(), step.toArray(), ...pts], k.fast ? 24 : 56) as P3[], () => ringOf(thick, 14), [1, 0, 0]), cord, g, [0, 0, 0], 0);
  const plug = k.add(turned([[0, -.12], [thick + .1, -.12], [thick + .1, .05], [thick + .05, .1], [0, .1]], 32), cord, head, [ox, oy, -f - .02], .5); plug.rotation.y = Math.PI;
  const F = f + .001, m = (n: string, a: number, b: number, q: number) => k.mark(n, a, b, q, head);
  m('lens', lx, ly, F + dome - deep); m('faceL', -w / 2 + edge, 0, F); m('faceR', w / 2 - edge, 0, F); m('faceT', 0, h / 2 - edge, F); m('faceB', 0, -h / 2 + edge, F); m('lampM', sx, sy, F + dome * .75); m('two', w / 2, 0, 0); m('holeT', lx, ly + lh / 2, F + dome); m('holeB', lx, ly - lh / 2, F + dome); m('holeL', lx - lw / 2, ly, F + dome); m('holeR', lx + lw / 2, ly, F + dome);
  pts.forEach((p, i) => k.mark('cord' + i, p[0]!, p[1]!, p[2]!));
}
