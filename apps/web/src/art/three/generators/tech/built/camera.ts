/** Ring Indoor Cam (2nd Gen): 49 mm across, 96.8 mm high with its stand (ring.com). A round body, a privacy cover that turns about it, a stand with a cord. */
import * as T from 'three';
import { cyl, look, ringOf, rings, rrect, smooth, sweep, turned, type Maker, type P2, type P3 } from './core';

/** A piece of a round wall: radii, angles from the viewer to the right, heights; its edges rounded. */
function wall(r0: number, r1: number, a0: number, a1: number, y0: number, y1: number, edge: number, n: number) {
  const list: P3[][] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, end = i === 0 || i === n ? edge * 0.6 : 0;
    list.push(rrect(y1 - y0 - 2 * end, r1 - r0 - end, edge, 3).map(([u, v]) => { const r = (r0 + r1) / 2 + v; return [r * Math.sin(a), (y0 + y1) / 2 + u, r * Math.cos(a)] as P3; }));
  }
  return rings(list);
}
/** Turned about the upright line through x, z. */
const upright = (rows: [number, number, number?, number?][], n = 64) => rings(rows.map(([r, y, x = 0, z = 0]) => ringOf(Math.max(r, 1e-4), n).map(([a, b]) => [x + a, y, z - b] as P3)));

export function camera(k: Maker) {
  const g = k.group, R = k.n('body'), C = k.n('cover'), aim = k.n('aim');
  const o = { tol: 0.35, graze: 0.3 };
  const skin = look('#333436', { rough: 0.5, print: 0.92, ...o, graze: 0.14 }), shell = look('#414244', { rough: 0.5, print: 0.92, ...o });
  const glass = look('#08090b', { rough: 0.08, coat: 1, print: 0.9, ...o }), black = look('#0a0b0c', { rough: 0.45, print: 0.92, ...o }), inside = look('#1d1e20', { rough: 0.7, print: 0.9, ...o });
  const foot = look('#2b2c2e', { rough: 0.5, print: 0.92, ...o }), wire = look('#161718', { rough: 0.4, print: 0, coat: 0.3 });
  const [b0, b1] = k.a('bodyY') as P2, [c0, c1] = k.a('coverY') as P2, [nx, nz] = k.a('neck') as P2;
  // Stand: a round foot in two layers, a leaning cone and the neck.
  const F = k.n('foot'), h = k.n('footH'), nr = k.n('neckR'), top = k.n('coneY');
  const s = new T.Group(); s.userData.warp = 'stand'; g.add(s);
  const lean = (t: number) => [nx * t, nz * t] as const;
  k.add(upright([[F * 0.96, 0], [F * 0.985, 0.03], [F * 0.985, 0.24]]), inside, s);
  k.add(upright([[F * 0.96, 0.24], [F, 0.28], [F, h - 0.05], [F * 0.985, h], ...[0.15, 0.35, 0.55, 0.75, 0.9, 1].map((t) => [F * 0.985 + (nr * 1.25 - F * 0.985) * t, h + (top - h) * t ** 1.25, ...lean(t)] as [number, number, number, number]), [nr, top + 0.12, nx, nz], [nr, c0 + 0.1, nx, nz]]), foot, s);
  // Head: turns on the neck.
  const swing = new T.Group(), head = new T.Group();
  swing.position.set(nx, 0, nz);
  head.position.set(k.n('bodyX') - nx, 0, k.n('bodyZ') - nz);
  head.userData.warp = 'head';
  swing.add(head); g.add(swing);
  const at = (r: number, a: number, y: number, m: T.Object3D) => { m.position.set(r * Math.sin(a), y, r * Math.cos(a)); m.rotation.y = a; return m; };
  k.add(upright([[R - 0.12, b0], [R - 0.03, b0 + 0.03], [R, b0 + 0.12], [R, b1 - 0.12], [R - 0.03, b1 - 0.03], [R - 0.12, b1]], 96), skin, head);
  k.add(upright([[0.7, c0], [0.8, c0 + 0.04], [0.8, b0 + 0.02]], 40), inside, head, [nx - head.position.x - nx, 0, -head.position.z]);
  const half = k.n('pane'), [w0, w1] = k.a('paneY') as P2;
  k.add(wall(R - 0.1, R + 0.012, aim - half, aim + half, w0, w1, 0.02, 28), glass, head);
  k.add(wall(R - 0.1, R + 0.01, aim - half, aim + half, b0 + 0.13, w0 - 0.06, 0.02, 28), skin, head);
  const eye = new T.Group(), L = k.n('eye');
  at(R - 0.1, aim, k.n('eyeY'), eye);
  head.add(eye);
  k.add(turned([[L * 1.02, 0], [L, 0.13], [L * 0.95, 0.19], [L * 0.86, 0.2], [L * 0.74, 0.12], [L * 0.6, 0.1]], 48), black, eye);
  k.add(turned([[L * 0.72, 0.08], [L * 0.6, 0.13], [L * 0.35, 0.165], [0, 0.18]], 40), look('#0b1720', { rough: 0.05, coat: 1, print: 0.9, ...o }), eye);
  const lamp = k.add(cyl(0.05, 0.03, 16), look('#9fd4ff', { emit: 1, print: 0 }), head);
  at(R + 0.012, aim, k.n('lampY'), lamp);
  k.mark('lamp', ...(lamp.getWorldPosition(new T.Vector3()).toArray() as P3));
  // The word on the side, upright and whole: the photo sees it only on edge.
  const [ta, ty] = k.a('word') as P2, tw = 0.95, th = 1.25;
  const word = k.canvas(456, 600, (c) => {
    c.strokeStyle = c.fillStyle = '#8b8c8f'; c.lineWidth = 21; c.lineCap = c.lineJoin = 'round';
    const q = (u: number, v: number) => [((v + 30) / 115) * 456, 600 - ((u + 15) / 450) * 600] as const;
    const line = (...p: [number, number][]) => { c.beginPath(); c.moveTo(...q(...p[0]!)); for (let i = 1; i < p.length - 1; i++) c.arcTo(...q(...p[i]!), ...q(...p[i + 1]!), 34); c.lineTo(...q(...p[p.length - 1]!)); c.stroke(); };
    line([10, 50], [10, 0], [82, 0]);
    line([125, 50], [125, 0]);
    c.beginPath(); c.arc(...q(125, -16), 13, 0, 7); c.fill();
    line([172, 50], [172, 0], [280, 0], [280, 50]);
    line([412, 25], [412, 0], [318, 0], [318, 46], [412, 46], [412, 0]);
    line([412, 30], [412, 70], [318, 70]);
  });
  const strip = new T.PlaneGeometry(tw, th, 16, 1), sp = strip.attributes.position!;
  for (let i = 0; i < sp.count; i++) { const a = ta + sp.getX(i) / R; sp.setXYZ(i, (R + 0.008) * Math.sin(a), ty + sp.getY(i), (R + 0.008) * Math.cos(a)); }
  strip.computeVertexNormals();
  k.add(strip, look('#ffffff', { map: word, opacity: 1 }), head, [0, 0, 0], 0).renderOrder = 1;
  // The privacy cover: open in the photo, it turns in front of the lens.
  const cover = new T.Group();
  cover.name = 'cover';
  head.add(cover);
  const [a0, a1] = k.a('open') as P2;
  k.add(wall(C - 0.13, C, a0, a1, c0, c1, 0.04, 72), shell, cover);
  k.add(wall(R + 0.01, C - 0.1, a0 + 0.03, a1 - 0.03, b0, b1 - 0.05, 0.01, 60), inside, cover);
  k.joint(cover, 'Turn the privacy cover', (t) => {
    // It clears the lens, which stands a little proud of the round body.
    const wide = 1 + 0.05 * Math.min(1, t * 5);
    cover.rotation.y = -(a0 - aim + 0.95) * t;
    cover.scale.set(wide, 1, wide);
  });
  k.joint(swing, 'Turn the camera', (t) => { swing.rotation.y = -aim * t; });
  // Cord.
  const c = k.a('cord'), pts = Array.from({ length: c.length / 3 }, (_, i) => c.slice(i * 3, i * 3 + 3));
  const line = smooth(pts, 36) as P3[], thick = k.n('cordR');
  k.add(sweep(line, () => ringOf(thick, 10), [0, 1, 0]), wire).userData.warp = 'cord';
  k.mark('eye', ...(eye.getWorldPosition(new T.Vector3()).add(new T.Vector3(Math.sin(aim) * 0.15, 0, Math.cos(aim) * 0.15)).toArray() as P3));
  const spot = (name: string, r: number, a: number, y: number) => k.mark(name, r * Math.sin(a), y, r * Math.cos(a), head);
  spot('paneTL', R, aim - half, w1); spot('paneTR', R, aim + half, w1); spot('paneBL', R, aim - half, w0); spot('paneBR', R, aim + half, w0);
  spot('edge', C, a0, c1); spot('edgeB', C, a0, c0);
}
