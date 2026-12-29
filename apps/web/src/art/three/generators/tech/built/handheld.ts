/** A tablet held between two grips: the screen slab, a dark neck on each side that carries the stick, and two smooth shells. */
import * as T from 'three';
import { box, cyl, look, rrect, slab, smooth, turned, type Maker, type P2, type P3 } from './core';
import { ringsOf } from './gamepad';
import { mould, pairs } from './mould';

export function handheld(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all';
  const own = { print: .95, tol: .5, graze: .22 }, bare = { print: 0 };
  const shell = look(c.shell!, { rough: .55, ...own }), dark = look(c.dark!, { rough: .6, ...own }), rear = look(c.tablet!, { rough: .6, ...bare }), rubber = look('#252b39', { rough: .65, ...bare }), lining = look('#262b38', { rough: .6, ...own }), glass = look('#05060a', { rough: .08, coat: 1, print: .97, tol: .4, graze: .1 }), black = look('#0b0c0f', { rough: .7, ...bare });
  const [W, H, D, dy] = k.a('tablet') as [number, number, number, number], [sw, sh] = k.a('screen') as P2;
  // Screen slab: the glass faces z = 0.
  k.add(slab((i) => rrect(W - 2 * i, H - 2 * i, .7 - i, 8), D, .1, .3, 4), rear, g, [0, dy, -D / 2 - .02], .5);
  k.add(slab((i) => rrect(W - .16 - 2 * i, H - .16 - 2 * i, .62 - i, 8), .06, .03, 0, 2), glass, g, [0, dy, -.03], .5);
  for (const [i, x, y] of [[0, -1, 1], [1, 1, 1], [2, 1, -1], [3, -1, -1]] as const) k.mark('s' + i, x * sw / 2, y * sh / 2, 0);
  // Behind the screen: a raised middle with two rows of slots and four feet, all plain.
  k.add(slab((i) => rrect(W * .74 - 2 * i, H * .72 - 2 * i, 1.2 - i, 10), .5, .3, 0, 5), look(c.tablet!, { rough: .5, ...bare }), g, [0, dy, -D - .2], .5).rotation.y = Math.PI;
  for (let i = 0; i < 14; i++) k.add(slab((q) => rrect(.18 - 2 * q, 1.0 - 2 * q, .09 - q, 5), .04, .01, 0, 1), black, g, [(i - 6.5) * .42, dy + H * .2, -D - .46]).rotation.y = Math.PI;

  const F = k.n('front'), B = k.n('back'), zg = k.n('zg'), white = smooth(pairs(k.a('edge')), 110, true) as P2[], neck = smooth(pairs(k.a('neck')), 130, true) as P2[], flip = (l: P2[], s: number) => l.map(([x, y]) => [s * x, y] as P2);
  for (const s of [-1, 1]) {
    const grip = mould(flip(white, s), { step: k.fast ? .4 : .21, soft: k.n('soft'), round: .5, lift: (_x, y) => zg - .035 * Math.max(0, 1 - y) ** 1.5, front: () => F, back: (_x, y) => B * (1 - .06 * Math.max(0, -1 - y)) });
    k.add(grip.geometry, shell, g, [0, 0, 0], 0);
    // The dark lining down the inside of each grip: a part of its own that stands a little proud of the shell's edge.
    { const e = pairs(k.a('edge')), [a, b, d, t] = [e[12]!, e[11]!, e[10]!, e[9]!], o = .15, line: P2[] = [[a[0] - o, a[1] - 1], [b[0] - o, b[1]], [d[0] - o, d[1]], [t[0] - o * .7, t[1] - o * .7], [t[0] + 1.3, t[1] + .8], [d[0] + 2.4, d[1] + .3], [b[0] + 2.4, b[1]], [a[0] + 2.4, a[1] - 1]];
      k.add(mould(flip(smooth(line, 90, true) as P2[], s), { step: k.fast ? .4 : .26, soft: k.n('soft'), round: .5, lift: (_x, y) => zg - .035 * Math.max(0, 1 - y) ** 1.5, front: () => F * 1.06, back: () => B * .5 }).geometry, lining, g, [0, 0, 0], 0); }
    const arm = mould(flip(neck, s), { step: k.fast ? .35 : .17, soft: .5, round: .5, lift: (_x, y) => zg - .035 * Math.max(0, 1 - y) ** 1.5 + .12, front: () => F * .82, back: () => D });
    k.add(arm.geometry, dark, g, [0, 0, 0], 0);
    const stand = (x: number, y: number, m = grip) => { const e = .15, dx = (m.front(x + e, y) - m.front(x - e, y)) / 2 / e, dz = (m.front(x, y + e) - m.front(x, y - e)) / 2 / e, p = new T.Group(); p.position.set(x, y, m.front(x, y)); p.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(-dx * .6, -dz * .6, 1).normalize()); g.add(p); return p; };
    // Stick on its round housing.
    const [sx, sy, cap, tall] = k.a('stick') as [number, number, number, number], p = new T.Group(); p.position.set(s * sx, sy, arm.front(s * sx, sy)); g.add(p);
    k.add(turned([[cap * 1.9, -1.1], [cap * 1.85, -.35], [cap * 1.6, -.02], [cap * 1.25, .08], [cap * 1.12, .02], [cap * 1.05, -.2], [0, -.2]], 48), dark, p, [0, 0, 0], .6);
    const q = new T.Group(); p.add(q);
    k.add(turned([[0, -.15], [cap * .95, -.12], [cap * .8, .15], [cap * .45, .35], [cap * .4, tall - .3], [0, tall - .3]], 36), black, q, [0, 0, 0], .6);
    k.add(turned([[cap * .4, tall - .34], [cap * .88, tall - .3], [cap, tall - .2], [cap, tall - .08], [cap * .92, tall], [cap * .78, tall - .02], [cap * .66, tall - .08], [0, tall - .11]], 48), rubber, q, [0, 0, 0], .5);
    k.joint(q, 'Tilt a stick', (t) => { q.rotation.x = -.28 * t; }, true, 6); k.mark(s > 0 ? 'stickR' : 'stickL', 0, 0, tall - .05, p);
    // Buttons.
    const press = (a: T.Group) => { const b = new T.Group(); a.add(b); k.joint(b, 'Press a button', (t) => { b.position.z = -.05 * t; }, true, 6); return b; };
    if (s > 0) { const l = k.a('keys'); for (let i = 0; i < l.length; i += 3) { const a = stand(l[i]!, l[i + 1]!), r = l[i + 2]!; k.add(turned([[r + .035, -.05], [r + .035, .004], [0, .004]], 32), look('#b9bcc4', { rough: .4, ...own }), a, [0, 0, 0], .5); k.add(turned([[r, -.1], [r, .05], [r * .92, .09], [0, .1]], 36), shell, press(a), [0, 0, 0], .5); k.mark('key' + i / 3, 0, 0, .1, a); } }
    else {
      const [x, y, a] = k.a('cross') as P3; k.mark('crossL', x, y, grip.front(x, y));
      for (let i = 0; i < 4; i++) { const t = i * Math.PI / 2, o = stand(x + a * .72 * Math.cos(t), y + a * .72 * Math.sin(t)), w = .36, shape = (q: number): P2[] => ([[-.36, 0], [-.14, -w * .8], [.3, -w * .8], [.38, -w * .55], [.38, w * .55], [.3, w * .8], [-.14, w * .8]] as P2[]).map(([u, v]) => { const f = 1 - q / .36, X = u * f, Y = v * f; return [X * Math.cos(t) - Y * Math.sin(t), X * Math.sin(t) + Y * Math.cos(t)]; }); k.add(slab(shape, .2, .04, 0, 2), shell, press(o), [0, 0, -.01]); }
    }
    { const o = stand(s * 10.75, 4.45); k.add(slab((i) => rrect(.2 - 2 * i, .62 - 2 * i, .1 - i, 6), .16, .04, 0, 2), shell, press(o), [0, 0, 0]).rotation.z = -s * .25; }
    // Bumper and trigger on the top edge.
    const [tx, ty, tl] = k.a('trigger') as P3, h = new T.Group(); h.position.set(s * tx, ty, zg); h.rotation.z = -s * .2; g.add(h);
    k.add(box(2.1, .62, .62, .2, .12, .12), look(c.dark!, { rough: .6, ...bare }), h, [0, .2, -.62]);
    const side: P2[] = [[.5, -.85], [.58, -1.15], [.4, -1.7], [.05, -tl], [-.35, -tl - .3], [-.55, -tl - .25], [-.5, -tl], [-.3, -1.5], [-.3, -.85]], t = new T.Group(); h.add(t);
    k.add(ringsOf([-1, -.93, -.8, .8, .93, 1].map((x, i) => side.map(([y, z]) => [x * 1.02, y * [.75, .93, 1, 1, .93, .75][i]!, z] as P3))), dark, t, [0, 0, 0], .7);
    k.joint(t, 'Pull a trigger', (v) => { t.position.y = -.12 * v; }, true, 6);
    // Two screws in each grip.
    for (const [x, y] of [[12.4, 1.4], [13.5, -3.7]] as const) { const a = new T.Group(); a.position.set(s * x, y, grip.back(s * x, y)); a.rotation.y = Math.PI; g.add(a); k.add(turned([[.2, -.05], [.2, .012], [.14, .012], [.13, -.03], [0, -.03]], 24), black, a, [0, 0, 0], .5); k.add(cyl(.11, .03, 16, .008), look('#8b8d92', { metal: .7, rough: .35, ...bare }), a, [0, 0, -.01]); }
    const low = white.reduce((a, b) => (b[1] < a[1] ? b : a)), far = white.reduce((a, b) => (b[0] > a[0] ? b : a)), n = s > 0 ? 'R' : 'L';
    k.mark('tip' + n, s * low[0], low[1], zg - .035 * (1 - low[1]) ** 1.5); k.mark('out' + n, s * far[0], far[1], zg - .035 * (1 - far[1]) ** 1.5);
  }
}
