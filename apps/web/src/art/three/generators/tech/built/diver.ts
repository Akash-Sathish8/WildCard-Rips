/** Apple Watch Ultra 4: 49 x 44 x 14.4 mm titanium case with an Alpine Loop closed round an empty wrist. */
import * as T from 'three';
import { box, cyl, look, rings, rrect, slab, sweep, turned, type Maker, type P2, type P3 } from './core';
import { course, strap, weave } from './cloth';

export function diver(k: Maker) {
  const g = k.group;
  g.userData.warp = 'all';
  const steel = look('#b9b0a4', { metal: .55, rough: .42, print: .92, tol: .5, graze: .3 }), shade = look('#8f867b', { metal: .6, rough: .45, print: .9, tol: .5, graze: .3 });
  const black = look('#08090b', { rough: .1, coat: 1, print: .97, tol: .6, graze: .15 }), dark = look('#17181a', { rough: .5, print: .8, tol: .5 });
  const orange = look('#f0672c', { rough: .35, print: .9, tol: .5 });
  const W = 4.4, H = 4.9, D = 1.2;
  // Case: soft sides swelling to the middle, and the raised flat lip that guards the glass.
  const R = k.n('corner'), sec = (w: number, h: number, r: number, z: number): P3[] => rrect(w, h, r, 14, 2.25).map(([x, y]) => [x, y, z]);
  const rows: P3[][] = [];
  for (const [i, z] of [[.62, -D / 2], [.42, -D / 2 + .02], [.2, -D / 2 + .1], [.07, -D / 2 + .24], [.01, -D / 2 + .42], [0, -D / 2 + .6], [.02, .22], [.08, .38], [.17, .5], [.24, .56], [.25, .6], [.26, .66], [.28, .68], [.31, .68], [.335, .66], [.35, .55]] as const) rows.push(sec(W - 2 * i, H - 2 * i, R - i * .7, z));
  k.add(rings(rows), steel, g, [0, 0, 0], .7);
  k.add(slab((i) => rrect(W - .69 - 2 * i, H - .69 - 2 * i, R - .25 - i, 14, 2.25), .2, .05, 0, 3), black, g, [0, 0, .58], .6);
  // Lugs: the case runs on above and below, open for the band's ends.
  const lug = k.n('lug');
  for (const s of [-1, 1]) {
    for (const e of [-1, 1]) {
      const horn: P3[] = [[e * (lug / 2 + .1), s * 1.9, -.06], [e * (lug / 2 + .09), s * 2.3, -.07], [e * (lug / 2 + .06), s * k.n('horn') * .93, -.1], [e * (lug / 2 + .03), s * k.n('horn'), -.17]];
      k.add(sweep(horn, (i) => rrect([.4, .36, .26, .16][i]!, [.7, .7, .6, .42][i]!, [.2, .18, .12, .07][i]!, 5)), steel, g, [0, 0, 0], .8);
    }
    k.add(box(lug, .5, .62, .12, .08), steel, g, [0, s * 2.33, -.06]);
    k.add(box(lug - .1, .12, .3, .05, .02), dark, g, [0, s * 2.6, -.12]);
  }
  // Right side: guard, crown with its orange ring, side button, microphone.
  const [gx, gy, gz, gh, gd] = k.a('guard') as [number, number, number, number, number];
  const guard = new T.Group();
  guard.position.set(gx, gy, gz);
  guard.rotation.y = Math.PI / 2;
  g.add(guard);
  k.add(slab((i) => rrect(gd - 2 * i, gh - 2 * i, gd / 2 - i, 12), .56, .09, 0, 4), steel, guard, [0, 0, -.28]);
  const [cy, cr, cl] = k.a('crown') as P3;
  const crown = new T.Group();
  crown.position.set(gx, cy, gz);
  crown.rotation.y = Math.PI / 2;
  g.add(crown);
  const gear: P2[] = Array.from({ length: 96 }, (_, i) => { const a = (i / 96) * 2 * Math.PI, r = cr * (i % 4 < 2 ? 1 : .925); return [r * Math.cos(a), r * Math.sin(a)]; });
  k.add(slab((i) => gear.map(([x, y]) => { const f = 1 - i / cr; return [x * f, y * f]; }), .42, .05, .05, 3), shade, crown, [0, 0, cl - .24]);
  k.add(turned([[0, -.1], [cr * .86, -.1], [cr * .84, .02], [cr * .78, .05], [0, .05]], 56), steel, crown, [0, 0, cl - .02]);
  k.add(new T.TorusGeometry(cr * .74, .024, 8, 64), orange, crown, [0, 0, cl + .03], 0);
  k.mark('crown', gx + cl + .03, cy, gz);
  const [by, bh] = k.a('press') as P2;
  k.add(slab((i) => rrect(.4 - 2 * i, bh - 2 * i, .2 - i, 10), .06, .01, 0, 2), dark, guard, [0, by - gy, .0]);
  const button = k.add(slab((i) => rrect(.33 - 2 * i, bh - .07 - 2 * i, .165 - i, 10), .1, .04, 0, 3), steel, guard, [0, by - gy, .02]);
  k.add(cyl(.035, .02, 16, .004), dark, guard, [0, by - gy + bh / 2 + .15, .0]);
  // Left side: the orange Action button and the speaker's slots.
  const left = new T.Group();
  left.position.set(-W / 2, 0, gz);
  left.rotation.y = -Math.PI / 2;
  g.add(left);
  k.add(slab((i) => rrect(.42 - 2 * i, 1.12 - 2 * i, .21 - i, 10), .1, .02, 0, 2), steel, left, [0, .72, .01]);
  k.add(slab((i) => rrect(.3 - 2 * i, .98 - 2 * i, .15 - i, 10), .14, .04, 0, 3), orange, left, [0, .72, .03]);
  for (const y of [-.35, -.62, -.89]) k.add(slab((i) => rrect(.11 - 2 * i, .2 - 2 * i, .055 - i, 6), .03, .005, 0, 1), dark, left, [0, y, .0]);
  for (const s of [-1, 1]) k.add(cyl(.05, .03, 14, .006), dark, g, [k.n('vent'), s * 1.62, .02]).rotation.y = Math.PI / 2;
  // Back: ceramic plate, domed crystal, sensor windows, screws and lettering.
  const back = new T.Group();
  back.position.set(0, 0, -D / 2);
  back.rotation.y = Math.PI;
  g.add(back);
  const map = k.canvas(512, 512, (c) => {
    c.fillStyle = '#1b1c1f'; c.fillRect(0, 0, 512, 512); c.translate(256, 256);
    c.fillStyle = '#9b958c'; c.font = '600 19px Arial'; c.textAlign = 'center';
    const ring = (t: string, r: number, from: number) => [...t].forEach((q, i) => { c.save(); c.rotate(from + i * .058); c.fillText(q, 0, -r); c.restore(); });
    ring('APPLE WATCH ULTRA', 222, -.46); ring('TITANIUM CASE  49MM  WR 100M', 222, 2.4);
  });
  const ceramic = new T.CircleGeometry(1.76, 64);
  k.add(turned([[0, -.02], [1.82, -.02], [1.8, .03], [1.7, .05], [0, .05]], 64), look('#1b1c1f', { rough: .25, coat: .6, print: 0 }), back);
  k.add(ceramic, look('#ffffff', { map, rough: .25, coat: .6, print: 0 }), back, [0, 0, .056], 0);
  const dome: P2[] = Array.from({ length: 13 }, (_, i) => [1.28 * Math.cos((i / 12) * Math.PI / 2), .06 + .16 * Math.sin((i / 12) * Math.PI / 2)]);
  k.add(turned([[1.3, .03], ...dome], 64), look('#0c0d10', { rough: .04, coat: 1, print: 0 }), back);
  k.add(new T.TorusGeometry(1.27, .025, 8, 64), look('#a9a39a', { metal: .8, rough: .3, print: 0 }), back, [0, 0, .07], 0);
  const seat = (r: number) => .066 + .16 * Math.sqrt(Math.max(0, 1 - (r / 1.28) ** 2));
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const eye = k.add(slab((q) => rrect(.42 - 2 * q, .3 - 2 * q, .12 - q, 6), .02, .005, 0, 1), look('#5a1f28', { rough: .1, coat: 1, print: 0 }), back, [.62 * Math.cos(a), .62 * Math.sin(a), seat(.62)]);
    eye.rotation.z = a + Math.PI / 2;
    const lens = k.add(slab((q) => rrect(.44 - 2 * q, .3 - 2 * q, .13 - q, 6), .02, .005, 0, 1), look('#2f3a36', { rough: .1, coat: 1, print: 0 }), back, [.68 * Math.cos(a + Math.PI / 4), .68 * Math.sin(a + Math.PI / 4), seat(.68)]);
    lens.rotation.z = a - Math.PI / 4;
    k.add(cyl(.085, .03, 18, .01), look('#8f867b', { metal: .8, rough: .3, print: 0 }), back, [1.72 * Math.sign(Math.cos(a)), 2.0 * Math.sign(Math.sin(a)), -.012 - .02]);
  }
  k.add(cyl(.2, .02, 28, .004), look('#40e08a', { emit: 1, print: 0 }), back, [0, 0, seat(0)]);

  // Alpine Loop. The lower strap goes all the way round; pleats are woven on its outside; the upper strap lies on top.
  const knit = weave(k, '#a08059', '#5b452b', '#c4a47a'), cloth = look(knit ? '#ffffff' : '#a98357', { map: knit, rough: .95, print: .93, tol: .5, graze: .3 });
  const bw = k.n('band'), th = .13;
  const flat = (w: number, h: number) => { const r = h * .48, o: P2[] = []; for (const [x, y] of rrect(w, h, r, 3)) o.push([x, y]); return o; };
  const under = course(k.a('under'), 2, 90).map(([y, z]) => [0, y!, z!]);
  k.add(strap(under, () => flat(bw, th), .5), cloth, g, [0, 0, 0], 0);
  const over = course(k.a('over'), 2, 60).map(([y, z]) => [0, y!, z!]);
  k.add(strap(over, () => flat(bw - .04, th + .02), .5), cloth, g, [0, 0, 0], 0);
  // Pleats: a ribbon that rises and falls along the outside.
  const high = k.a('pleat')[2]!;
  const nose = (i: number) => { const a = under[Math.max(0, i - 1)]!, b = under[Math.min(89, i + 1)]!, l = Math.hypot(b[1]! - a[1]!, b[2]! - a[2]!); return [(b[2]! - a[2]!) / l, -(b[1]! - a[1]!) / l] as const; };
  for (const [from, to, count] of [[.02, k.a('pleat')[0]!, 8], [k.a('pleat')[1]!, .96, 7]] as const) {
  const steps = count * 9, wave: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = from + (to - from) * i / steps, q = t * 89, j = Math.min(88, Math.floor(q)), f = q - j, a = under[j]!, b = under[j + 1]!, [ny, nz] = nose(j), p = i / 9 * 2 * Math.PI;
    const lift = th * .5 + .04 + high * (.5 - .5 * Math.cos(p)) ** .8, lean = .05 * Math.sin(p);
    const y = a[1]! + (b[1]! - a[1]!) * f, z = a[2]! + (b[2]! - a[2]!) * f, s = Math.sign(k.n('out'));
    wave.push([0, y + s * ny * lift + nz * lean, z + s * nz * lift - ny * lean]);
  }
  k.add(strap(wave, () => flat(bw - .02, .09), .5), look(knit ? '#ffffff' : '#a98357', { map: knit, rough: .95, print: .93, tol: .5, graze: .3 }), g, [0, 0, 0], 0);
  }
  // The titanium G-hook on the upper strap's end.
  const [hy, hz, hw, turn, far] = k.a('hook') as [number, number, number, number, number], hook = new T.Group();
  hook.position.set(0, hy, hz);
  hook.rotation.x = turn;
  g.add(hook);
  const wire = (pts: P3[]) => k.add(sweep(pts, () => Array.from({ length: 12 }, (_, i) => [.1 * Math.cos(i / 6 * Math.PI), .1 * Math.sin(i / 6 * Math.PI)] as P2), [0, 0, 1]), steel, hook);
  const bent = (list: number[][]) => list as P3[], ring: P3[] = [];
  const outline = rrect(hw, far, .22, 6);
  for (const [x, y] of outline.slice(2, outline.length - 3)) ring.push([x, y, 0]);
  wire(bent(ring));
  k.add(sweep([[-hw / 2, 0, 0], [0, 0, 0], [hw / 2, 0, 0]], () => Array.from({ length: 12 }, (_, i) => [.08 * Math.cos(i / 6 * Math.PI), .08 * Math.sin(i / 6 * Math.PI)] as P2), [0, 0, 1]), steel, hook);

  k.joint(crown, 'Turn the crown', (t) => { crown.rotation.z = t * Math.PI; }, false, 8);
  k.joint(button, 'Press the button', (t) => { button.position.z = .02 - .05 * t; }, true, 6);
}
