/** Clip-on speaker: an egg-shaped body with a cloth front, and a carabiner whose gate swings in. x right, y up, z to the front. */
import * as T from 'three';
import { look, rings, smooth, sweep, type Maker, type P2, type P3 } from './core';

export function clipspeaker(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = Number(c.skirt ?? 2);
  const own = { print: .95, tol: .35, graze: .4 }, bare = { print: 0 };
  // Slanted threads, two by two, for the cloth the photo does not show.
  const weave = k.canvas(64, 64, (d) => {
    d.fillStyle = c.gap!; d.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 2; i++) for (let j = -1; j < 3; j++) { const X = i * 32 + 16, Y = j * 32 + 16 + i * 16, e = d.createLinearGradient(X - 8, Y - 10, X + 8, Y + 10); e.addColorStop(0, c.thread!); e.addColorStop(1, c.thread2!); d.fillStyle = e; d.beginPath(); d.ellipse(X, Y, 15, 9.5, i ? .5 : .35, 0, 7); d.fill(); }
  });
  if (weave) { weave.wrapS = weave.wrapT = T.RepeatWrapping; }
  const shell = look(c.shell!, { rough: .6, ...own }), cloth = look(weave ? '#ffffff' : c.thread!, { rough: .95, ...own, ...(weave ? { map: weave } : {}) }), clip = look(c.clip!, { rough: .38, metal: .25, ...own }), seam = look(c.seam!, { rough: .8, ...bare }), pad = look(c.pad!, { rough: .85, ...bare });
  const my = k.n('mid'), m = k.fast ? 90 : 180;
  // The outline: half width, height above and below the middle, how full it is above and below.
  const [W, hi, lo, p1, p2] = k.a('egg') as [number, number, number, number, number];
  const oval2 = (w: number, h: number, l: number): P2[] => Array.from({ length: m }, (_, i) => { const a = i / m * 2 * Math.PI, C = Math.cos(a), S = Math.sin(a), q = 2 / (S > 0 ? p1 : p2) * S * S + 2 / ((p1 + p2) / 2) * C * C; return [w * Math.sign(C) * Math.abs(C) ** q, my + (S > 0 ? h : l) * Math.sign(S) * Math.abs(S) ** q]; });
  const edge = oval2(W, hi, lo);
  // Every ring is the outline drawn in towards the middle: pairs of share and height.
  const ring = (s: number, z: number): P3[] => edge.map(([x, y]) => [x * s, my + (y - my) * s, z]);
  const [back, side, rim, puff, top] = k.a('deep') as [number, number, number, number, number];
  const behind = (smooth([[.62, -back], [.76, -back + .05], [.9, -back + .32], [.975, -back + .8], [1, -side], [1, -side * .4], [1, rim - .1]], k.fast ? 14 : 26) as P2[]).map(([s, z]) => ring(s, z));
  k.add(rings([...behind, ring(.996, rim - .02), ring(.985, rim), ring(.965, rim), ring(.955, rim - .08)]), shell, g, [0, 0, 0], .5);
  const front = (smooth([[.962, rim - .06], [.952, rim + .25 * puff], [.915, rim + .52 * puff], [.84, rim + .74 * puff], [.7, rim + .9 * puff], [.45, rim + puff + top * .5], [.2, rim + puff + top * .85], [.001, rim + puff + top]], k.fast ? 14 : 30) as P2[]).map(([s, z]) => ring(Math.max(s, .001), z)), face = rings(front, { cap: false }), p = face.attributes.position!, tile = k.n('tile');
  // Threads keep their size over the rounded edge: they are laid along the surface, not across the picture.
  const N = edge.length, run = [0]; { const l = front.slice().reverse(); l.forEach((r, i) => { if (i) run.push(run[i - 1]! + Math.hypot(r[0]![0] - l[i - 1]![0]![0], r[0]![2] - l[i - 1]![0]![2])); }); run.reverse(); }
  face.setAttribute('uv', new T.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => { const r = Math.floor(i / N), f = run[r]! / Math.max(1e-3, Math.abs(front[r]![0]![0])); return [p.getX(i) * f / tile, (p.getY(i) - my) * f / tile]; }).flat(), 2));
  k.add(face, cloth, g, [0, 0, 0], 0);
  // Plain back: one soft pad with a fine seam round it.
  k.add(rings([ring(.6, -back - .005), ring(.595, -back - .02), ring(.58, -back - .02), ring(.575, -back)]), seam, g, [0, 0, 0], .5);
  k.add(rings([ring(.565, -back + .02), ring(.565, -back - .02), ring(.545, -back - .06), ring(.4, -back - .07), ring(.001, -back - .07)], { cap: false }), pad, g, [0, 0, 0], .5);
  // Carabiner: one path from the left foot over the top to the right foot.
  const half = k.a('loop'), L: number[][] = []; for (let i = 0; i < half.length; i += 2) L.push([half[i]!, half[i + 1]!]);
  L.push(...L.slice(0, -1).reverse().map(([x, y]) => [-x!, y!])); // both legs alike
  const n = k.fast ? 61 : 121, all = smooth(L, n), both = (a: number[]) => [...a, ...a.slice(0, -1).reverse()], wide = both(k.a('wide')), thick = both(k.a('thick')), z = k.a('stand');
  const list = (a: number[], u: number) => { const t = Math.min(.9999, Math.max(0, u)) * (a.length - 1), i = Math.floor(t), q = t - i, e = q * q * (3 - 2 * q); return a[i]! + (a[i + 1]! - a[i]!) * e; };
  const oval = (w: number, h: number): P2[] => Array.from({ length: 22 }, (_, i) => { const a = i / 22 * 2 * Math.PI, C = Math.cos(a), S = Math.sin(a); return [h / 2 * Math.sign(C) * Math.abs(C) ** .82, w / 2 * Math.sign(S) * Math.abs(S) ** .82]; });
  const cut = k.n('gate'), at = Math.round(cut * (n - 1)), arc = (from: number, to: number, parent: T.Object3D, o: P3) => {
    const ids = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    return k.add(sweep(ids.map((i) => [all[i]![0]! - o[0], all[i]![1]! - o[1], list(z, i / (n - 1)) - o[2]] as P3), (j) => {
      const u = ids[j]! / (n - 1), ends = Math.min(u, 1 - u) / .035, e = ends < 1 ? Math.sqrt(1 - (1 - ends) ** 2) * .97 + .03 : 1, lip = ids[j] === at ? .93 : 1;
      return oval(list(wide, u) * e * lip, list(thick, u) * e * lip);
    }, [0, 0, 1]), clip, parent, [0, 0, 0], .7);
  };
  arc(0, at, g, [0, 0, 0]);
  const foot = all[n - 1 - Math.round(n * .06)]!, hinge: P3 = [foot[0]!, foot[1]!, list(z, .95)], gate = new T.Group(); gate.position.set(...hinge); g.add(gate);
  arc(at, n - 1, gate, hinge);
  k.joint(gate, 'Open the clip', (t) => { gate.rotation.z = .34 * t; });
  k.mark('gate', all[at]![0]!, all[at]![1]!, list(z, cut)); k.mark('footL', all[0]![0]!, all[0]![1]!, list(z, 0)); k.mark('top', all[n >> 1]![0]!, all[n >> 1]![1]!, list(z, .5));
  const e = (name: string, f: (q: P2) => number) => { const b = edge.reduce((a, q) => f(q) > f(a) ? q : a); k.mark(name, b[0] * .975, my + (b[1] - my) * .975, rim); };
  e('rimL', ([x]) => -x); e('rimT', ([, y]) => y); e('rimB', ([, y]) => -y); e('rimTL', ([x, y]) => y - x * 1.2); e('rimBL', ([x, y]) => -y - x * 1.2);
}
