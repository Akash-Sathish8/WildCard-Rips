/** The Invictus cup: faceted glass on a round foot, a ringed collar with two handles, and a top that is pressed. */
import * as T from 'three';
import { cyl, look, rings, rrect, slab, smooth, turned, type Maker, type P2, type P3 } from './core';

export function trophy(k: Maker, colors: Record<string, string>) {
  const g = k.group, metal = Number(colors.metal ?? .8);
  g.userData.warp = 'all';
  const cap = look(colors.cap!, { metal, rough: Number(colors.rough ?? .22), coat: .3, print: .93, tol: 1, graze: .3 });
  const down = k.canvas(8, 256, (c) => {
    const f = c.createLinearGradient(0, 0, 0, 256);
    colors.glass!.split(' ').forEach((q, i, all) => f.addColorStop(i / (all.length - 1), q));
    c.fillStyle = f; c.fillRect(0, 0, 8, 256);
  });
  const glass = look(down ? '#ffffff' : '#223344', { map: down, rough: .06, coat: 1, print: .94, tol: 1, graze: .25, glow: .55 });
  const foot = colors.foot === 'clear' ? look('#d9d9d6', { opacity: .55, through: true, rough: .05, coat: 1, print: .94, tol: 1, graze: .25, glow: .6 }) : look(colors.foot!, { rough: .06, coat: 1, print: .94, tol: 1, graze: .25, glow: .6 });

  // Glass. The front and back panels run to a point at the foot; flat facets fill the sides and meet in a ridge.
  const prof = smooth(Array.from({ length: k.a('cup').length / 2 }, (_, i) => [k.a('cup')[i * 2]!, k.a('cup')[i * 2 + 1]!]), 34), M = 96, wide = k.n('panel');
  const yTop = prof[0]![1]!, yLow = prof.at(-1)![1]!;
  const rows = prof.map(([r, y], n) => {
    const t = Math.max(0, (y! - yLow) / (yTop - yLow)), p = wide * Math.min(1, t * 1.03) ** .9;
    const soft = n < 2 ? .25 : 1;
    return Array.from({ length: M }, (_, i) => {
      const a = (i / M) * 2 * Math.PI, q = Math.abs(((a + Math.PI / 2) % Math.PI) - Math.PI / 2);
      let R = r!;
      if (q > p) {
        // chord from the panel's edge to the ridge at the side
        const [ax, az, bx, bz] = [Math.sin(p) * r!, Math.cos(p) * r!, r! * k.n('ridge'), 0], [dx, dz] = [Math.sin(q), Math.cos(q)];
        const det = dx * (bz - az) - dz * (bx - ax);
        const flat = Math.abs(det) < 1e-6 ? r! : (ax * (bz - az) - az * (bx - ax)) / det;
        R = r! + (flat - r!) * soft;
      } else {
        // each panel is a little sunk along its edges
        const e = p > .02 ? (p - q) / p : 1;
        R = r! * (1 - .02 * soft * Math.exp(-((e / .12) ** 2)));
      }
      return [Math.sin(a) * R, y!, Math.cos(a) * R] as P3;
    });
  });
  const body = rings(rows), pos = body.attributes.position!, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = .5; uv[i * 2 + 1] = (pos.getY(i) - yLow) / (yTop - yLow); }
  body.setAttribute('uv', new T.BufferAttribute(uv, 2));
  k.add(body, glass, g, [0, 0, 0], .16);
  const [fr, fh, fe] = k.a('foot') as P3, up = (o: T.Object3D) => { o.rotation.x = -Math.PI / 2; return o; };
  const base: P2[] = [[0, .06], [fr * .6, .06], [fr * .72, 0], [fr - fe * .6, 0]];
  for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; base.push([fr - fe * (1 - Math.sin(a)), fe * (1 - Math.cos(a))]); }
  for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; base.push([fr - fe * (1 - Math.cos(a)), fh - fe * (1 - Math.sin(a))]); }
  base.push([k.n('neck') * 1.12, fh + .02], [k.n('neck'), fh + .1], [k.n('neck') * 1.02, fh + .32], [0, fh + .32]);
  up(k.add(turned(base, 80), foot, g, [0, 0, 0], .5));

  // Collar: a drum with fine rings cut all the way round it.
  const [cr, c0, c1, r0, r1] = k.a('collar') as [number, number, number, number, number], count = Math.round(k.n('grooves')), drum: P2[] = [[cr * .9, c0], [cr - .05, c0], [cr, c0 + .05]];
  drum.push([cr, r0 - .03]);
  for (let i = 0; i < count; i++) { const y = r0 + (r1 - r0) * i / count, s = (r1 - r0) / count; drum.push([cr - .055, y], [cr - .055, y + s * .28], [cr - .012, y + s * .42], [cr - .012, y + s * .86]); }
  drum.push([cr - .055, r1], [cr, r1 + .03], [cr, c1 - .06], [cr - .06, c1]);
  // Shoulder and the flared top that one presses.
  const lid = new T.Group();
  g.add(lid);
  drum.push([k.a('top')[0]! + .02, c1 + .02], [k.a('top')[0]! * .8, c1 - .1], [0, c1 - .1]);
  up(k.add(turned(drum, 120), cap, g, [0, 0, 0], .5));
  const crown = smooth(Array.from({ length: k.a('top').length / 2 }, (_, i) => [k.a('top')[i * 2]!, k.a('top')[i * 2 + 1]!]), 30) as P2[];
  const [er, ey] = crown.at(-1)!;
  up(k.add(turned([[0, c1 - .04], ...crown, [er - .03, ey + .05], [er - .12, ey + .09], [er * .5, ey + .12], [0, ey + .13]], 88), cap, lid, [0, 0, 0], .5));

  // Nozzle: an upright slot in the collar's front.
  const [nx, ny, nw, nh] = k.a('slot') as [number, number, number, number];
  k.add(slab((i) => rrect(nw + .1 - 2 * i, nh + .1 - 2 * i, nw / 2 + .05 - i, 10), .12, .05, 0, 3), cap, g, [nx, ny, cr - .03]);
  k.add(slab((i) => rrect(nw - 2 * i, nh - 2 * i, nw / 2 - i, 10), .06, .02, 0, 2), look('#0a0a0c', { rough: .4, print: .93, tol: 1 }), g, [nx, ny, cr + .015]);
  k.add(cyl(nw * .3, .04, 20, .01), look('#3a3a3d', { metal: .6, rough: .3, print: .93, tol: 1 }), g, [nx, ny + nh * .2, cr + .04]);
  k.mark('slot', nx, ny, cr + .04);

  // Handles: one outline, open in the middle or filled with a darker panel.
  const pts = (list: number[], s: number) => Array.from({ length: list.length / 2 }, (_, i) => new T.Vector2(s * list[i * 2]!, list[i * 2 + 1]!));
  const depth = k.n('grip'), hole = k.a('hole');
  for (const s of [-1, 1]) {
    const shape = new T.Shape(pts(k.a('handle'), s));
    shape.holes.push(new T.Path(pts(hole, s)));
    const geo = new T.ExtrudeGeometry(shape, { depth: depth - .12, bevelEnabled: true, bevelThickness: .06, bevelSize: .06, bevelOffset: -.06, bevelSegments: 3 });
    k.add(geo, cap, g, [0, 0, -depth / 2 + .06], .6);
    if (colors.fill) k.add(new T.ExtrudeGeometry(new T.Shape(pts(hole, s)), { depth: depth * .6, bevelEnabled: false }), look(colors.fill, { metal: .6, rough: .15, coat: .6, print: .94, tol: 1, graze: .25 }), g, [0, 0, -depth * .3], .6);
  }
  k.joint(lid, 'Press the top', (t) => { lid.position.y = -.14 * t; }, true, 5);
}
