/** Anker 10,000 mAh power bank: 71.4 x 151 x 15.9 mm, glossy top with the display, a corded clear connector. */
import * as T from 'three';
import { box, cyl, look, rings, rrect, slab, smooth, sweep, turned, type Maker, type P2, type P3 } from './core';

export function power(k: Maker) {
  const g = k.group, W = 7.14 * k.n('grow'), H = 15.1 * k.n('grow'), D = 1.59, e = k.n('edge'), r = k.n('corner');
  g.userData.warp = 'all';
  const shell = look('#343435', { rough: .5, print: .88, tol: .5, graze: .25 }), gloss = look('#0c0c0d', { rough: .08, coat: 1, print: .9, tol: .5, graze: .25 });
  const trim = look('#1b1b1c', { rough: .2, coat: .6, print: .85, tol: .5, graze: .25 }), hole = look('#050506', { rough: .7, print: .8, tol: .5 });
  const steel = look('#77787b', { metal: .8, rough: .3, print: .8, tol: .5 });
  // Two half shells with a dark seam all round.
  k.add(box(W, H, D, r, e, e * .8, 10), shell);
  const groove = (z: number, d: number) => k.add(slab(() => rrect(W + .03, H + .03, r, 10), d, 0, 0, 1), trim, g, [0, 0, z]);
  groove(D / 2 - e - .07, .05); groove(-D / 2 + e * .8 + .07, .05);
  // Glossy panel with the display and the ribbed button.
  const bh = k.n('band'), inset = .22;
  k.add(slab((i) => rrect(W - 2 * inset - 2 * i, bh - 2 * i, .7 - i, 8), .06, .03), gloss, g, [0, H / 2 - inset - bh / 2, D / 2]);
  const [bx, by, br] = k.a('button') as [number, number, number];
  const key = k.add(turned([[0, -.05], [br, -.05], [br, .05], [br * .92, .09], [br * .84, .09], [0, .075]], 44), steel, g, [bx, by, D / 2 + .03]);
  k.add(turned([[br * 1.02, 0], [br * 1.13, 0], [br * 1.13, .035], [br * 1.02, .035]], 44), hole, g, [bx, by, D / 2 + .02]);
  k.joint(key, 'Press the button', (t) => { key.position.z = D / 2 + .03 - .06 * t; }, true);
  const [dx, dy] = k.a('digits') as [number, number];
  const lit = k.canvas(256, 160, (c) => {
    c.fillStyle = '#f4f6f8';
    const seg = (x: number, on: number[]) => { const a = [[4, 0, 32, 7], [36, 4, 7, 40], [36, 50, 7, 40], [4, 88, 32, 7], [-3, 50, 7, 40], [-3, 4, 7, 40], [4, 44, 32, 7]]; for (const i of on) { const q = a[i]!; c.beginPath(); c.roundRect(x + q[0]!, 30 + q[1]!, q[2]!, q[3]!, 3); c.fill(); } };
    c.setTransform(1, 0, -.08, 1, 14, 0);
    seg(60, [0, 1, 2, 3, 4, 5]); seg(128, [0, 1, 2, 3, 4, 5]);
    c.font = '600 26px Arial'; c.fillText('%', 184, 124);
    c.fillStyle = '#39c558'; c.beginPath(); c.arc(196, 40, 5, 0, 7); c.fill();
  });
  if (lit) k.add(new T.PlaneGeometry(1.6, 1), look('#ffffff', { map: lit, opacity: 1, emit: 1 }), g, [dx, dy, D / 2 + .034], 0).visible = k.n('drawn') > 0;
  // Sockets on the top: USB-A and USB-C, with a lit legend beside each.
  const socket = (x: number, w: number, h: number, c: boolean) => {
    k.add(box(w, h, .1, c ? h / 2 : .06, .02), hole, g, [x, H / 2, 0]).rotation.x = -Math.PI / 2;
    k.add(box(w * .74, h * (c ? .2 : .36), .06, .03, .01), c ? steel : look('#2c2c2e', { print: .8, tol: .5 }), g, [x, H / 2 + .04, c ? 0 : .06]).rotation.x = -Math.PI / 2;
  };
  const [ax, cx] = k.a('ports') as [number, number];
  socket(ax, 1.32, .56, false); socket(cx, .94, .36, true);
  const ink = (text: string, w: number, h: number, font: string, color: string) => k.canvas(512, 128, (c) => { c.fillStyle = color; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 256, 66); void w; void h; });
  const label = (text: string, w: number, h: number, at: P3, turn: P3, font: string, color: string) => {
    const map = ink(text, w, h, font, color);
    if (!map) return;
    const m = k.add(new T.PlaneGeometry(w, h), look('#ffffff', { map, opacity: 1 }), g, at, 0);
    m.rotation.set(...turn);
    m.renderOrder = 1;
  };
  // What the photo cannot show: the data plate on the back.
  label('ANKER', 3.4, .85, [0, H * .32, -D / 2 - .006], [0, Math.PI, 0], '800 92px Arial', '#7d7e82');
  label('Power Bank  10000mAh 36Wh', 4.6, 1.15, [0, -H * .30, -D / 2 - .006], [0, Math.PI, 0], '600 32px Arial', '#6d6e72');
  label('USB-C  5V 3A / 9V 2.5A    22.5W Max', 4.6, 1.15, [0, -H * .335, -D / 2 - .006], [0, Math.PI, 0], '400 28px Arial', '#6d6e72');

  // The cord: a flat lead from the corner to a clear connector, and the loop below it.
  const cord = look('#29292a', { rough: .5, print: .85, tol: .5, graze: .25 });
  const list = (name: string) => { const a = k.a(name), z = k.n('cordZ'); return Array.from({ length: a.length / 3 }, (_, i) => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]! + z * 0] as P3); };
  const toward = new T.Vector3(...(k.a('facing') as P3)).normalize();
  // flat side to the viewer of the photo, thin side along it
  const lead = (pts: P3[], w: number, t: number, loop = false) => {
    const path = smooth(pts, pts.length * 9, loop) as P3[], n = path.length;
    return sweep(path, () => rrect(w, t, t * .45, 3), (i) => {
      const a = path[loop ? (i + n - 1) % n : Math.max(0, i - 1)]!, b = path[loop ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
      return new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(toward).normalize().toArray() as P3;
    }, loop);
  };
  k.add(lead(list('lead'), k.n('leadW'), .24), cord);
  k.add(lead(list('loop'), k.n('loopW'), .3), cord);
  const eyelet = k.a('eyelet') as P3;
  k.add(new T.TorusGeometry(.26, .1, 10, 24), trim, g, eyelet, 0).rotation.set(.4, .7, .2);
  // Connector: clear cover, metal plug and moulding inside.
  const c = new T.Group(), [px, py, pz] = k.a('plug') as P3, [pw, ph, pd] = k.a('plugSize') as P3;
  const up = new T.Vector3(...(k.a('plugUp') as P3)).normalize(), side = new T.Vector3().crossVectors(up, toward).normalize();
  c.matrixAutoUpdate = true;
  c.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(side, up, new T.Vector3().crossVectors(side, up)));
  c.position.set(px, py, pz);
  g.add(c);
  const cover = k.add(box(pw, ph, pd, pw * .3, .12, .12, 6), look('#c9ccd2', { rough: .08, coat: 1, opacity: .34, through: true, glow: .5, print: .92, tol: .8, graze: .3 }), c);
  cover.renderOrder = 2;
  k.add(box(pw * .62, ph * .3, pd * .7, .1, .04), look('#5b5c60', { rough: .3, coat: .5, print: 0 }), c, [0, ph * .02, 0]);
  k.add(box(pw * .5, ph * .34, .32, .12, .04), steel, c, [0, ph * .3, 0]);
  k.add(box(pw * .72, ph * .3, pd * .5, .12, .05), trim, c, [0, -ph * .28, 0]);
  k.add(cyl(.2, .3, 24), trim, c, [0, ph / 2, 0]).rotation.x = Math.PI / 2;
  k.mark('FTL', -W / 2, H / 2, D / 2); k.mark('FTR', W / 2, H / 2, D / 2); k.mark('FBL', -W / 2, -H / 2, D / 2); k.mark('FBR', W / 2, -H / 2, D / 2);
  k.mark('BTL', -W / 2, H / 2, -D / 2); k.mark('BTR', W / 2, H / 2, -D / 2); k.mark('BBR', W / 2, -H / 2, -D / 2);
  k.mark('button', bx, by, D / 2 + .1);
  void rings; void (0 as unknown as P2);
}
