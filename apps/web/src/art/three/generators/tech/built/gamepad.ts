/** Two-handed game pad: one smooth shell, sticks, cross, round buttons, bumpers and triggers, a plain back with its screws. */
import * as T from 'three';
import { cyl, look, ringOf, rrect, slab, sweep, turned, type Maker, type P2, type P3 } from './core';
import { mirrored, mould } from './mould';

export function gamepad(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all';
  const own = { print: .95, tol: .5, graze: .8 }, bare = { print: 0 };
  const shell = look(c.shell!, { rough: .5, coat: .25, ...own }), key = look(c.key!, { rough: .5, ...own }), black = look('#0d0e0f', { rough: .6, ...bare }), rub = look(c.stick ?? '#1a1b1c', { rough: .85, ...own });
  const H = k.n('front'), D = k.n('back'), bulge = k.n('grip'), lean = k.n('lean'), hip = k.n('hip');
  const low = (y: number) => Math.max(0, hip - y);
  const lift = (_x: number, y: number) => -lean * low(y) ** 1.6;
  const edge = mirrored(k.a('edge'), 150);
  const m = mould(edge, { step: k.fast ? .4 : .22, soft: k.n('soft'), lift, round: .55, front: (_x, y) => H + .25 * bulge * Math.min(1, low(y) / 3), back: (x, y) => D + bulge * Math.min(1, low(y) / 3) + .4 * Math.max(0, Math.abs(x) - 4.5) / 3 });
  k.add(m.geometry, shell, g, [0, 0, 0], 0);
  const stand = (x: number, y: number) => {
    const e = .12, dx = (m.front(x + e, y) - m.front(x - e, y)) / 2 / e, dy = (m.front(x, y + e) - m.front(x, y - e)) / 2 / e, p = new T.Group();
    p.position.set(x, y, m.front(x, y)); p.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(-dx * .7, -dy * .7, 1).normalize()); g.add(p); return p;
  };
  const press = (p: T.Group, label = 'Press a button', by = .1) => { const q = new T.Group(); p.add(q); k.joint(q, label, (t) => { q.position.z = -by * t; }, true, 6); return q; };

  // Sticks: a ring in the shell, the ball, the neck and the hollow cap.
  const st = k.a('sticks'), [cap, tall] = k.a('cap') as P2;
  for (let i = 0; i < st.length; i += 2) {
    const p = stand(st[i]!, st[i + 1]!), R = cap * 1.18;
    k.add(turned([[R + .26, -.2], [R + .24, .03], [R + .1, .1], [R, .06], [R - .05, -.14], [0, -.14]], 48), look(c.ring ?? c.shell!, { rough: .3, ...own }), p, [0, 0, 0], .5);
    const q = new T.Group(); p.add(q);
    k.add(turned([[0, -.13], [R * .86, -.1], [R * .8, .12], [R * .5, .34], [R * .34, .42], [R * .34, tall - .3], [0, tall - .3]], 40), black, q, [0, 0, 0], .6);
    k.add(turned([[cap * .3, tall - .32], [cap * .86, tall - .3], [cap * .98, tall - .2], [cap, tall - .1], [cap * .95, tall - .01], [cap * .86, tall + .02], [cap * .8, tall - .03], [cap * .55, tall - .09], [0, tall - .11]], 56), rub, q, [0, 0, 0], .5);
    k.mark('stick' + i / 2, 0, 0, tall - .05, p); k.mark('well' + i / 2, 0, 0, 0, p);
    k.joint(q, 'Tilt a stick', (t) => { q.rotation.x = -.28 * t; }, true, 6);
  }
  // Cross.
  { const [x, y, a, b] = k.a('cross') as [number, number, number, number], p = stand(x, y), q = press(p, 'Press a button', .06), shape = (i: number): P2[] => [[b, a], [-b, a], [-b, b], [-a, b], [-a, -b], [-b, -b], [-b, -a], [b, -a], [b, -b], [a, -b], [a, b], [b, b]].map(([u, v]) => [Math.sign(u!) * (Math.abs(u!) - i), Math.sign(v!) * (Math.abs(v!) - i)] as P2);
    k.add(slab(shape, .5, .05, 0, 2), key, q, [0, 0, .08]); k.mark('cross', 0, 0, .33, p); k.mark('crossUp', 0, a, .33, p); k.mark('crossRight', a, 0, .33, p); }
  // Round buttons: [x, y, radius, height].
  const list = k.a('keys');
  for (let i = 0; i < list.length; i += 4) {
    const [x, y, r, up] = list.slice(i, i + 4) as [number, number, number, number], p = stand(x, y), q = press(p, 'Press a button', Math.max(.03, up * .5));
    k.add(turned([[r + .05, -.05], [r + .05, .012], [r, .012], [0, .012]], 40), black, p, [0, 0, 0], .5);
    k.add(turned([[r, -.1], [r, up - .09], [r * .93, up - .03], [r * .7, up], [r * .35, up + .012], [0, up + .015]], 40), key, q, [0, 0, 0], .7);
    k.mark('key' + i / 4, 0, 0, up, p);
  }
  if (k.f.shot) { const [x, y, a] = k.a('shot') as P3, p = stand(x, y), q = press(p, 'Press a button', .04); k.add(slab((i) => rrect(a * 2 - 2 * i, a * 2 - 2 * i, .08), .2, .03), key, q, [0, 0, .02]); k.mark('shot', 0, 0, .1, p); }

  const wing = look(c.key!, { rough: .5, ...own, graze: .9 }), wingL = look(c.key!, { rough: .5, ...bare });
  // Shoulders: the bumper lies along the top edge, the trigger curls behind and below it.
  const [s0, s1] = k.a('shoulder') as P2, [bz, bt, bh] = k.a('bumper') as P3, [tz, tw, tl] = k.a('trigger') as P3, half = edge.filter(([x, y]) => x > .01 && y > -3).sort((a, b) => a[0] - b[0] || b[1] - a[1]), top = half.filter(([, y]) => y > 0);
  const along = (x: number): P2 => { let i = 1; while (i < top.length - 1 && top[i]![0] < x) i++; const a = top[i - 1]!, b = top[i]!, t = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0] || 1))); return [x, a[1] + (b[1] - a[1]) * t]; };
  for (const s of [-1, 1]) {
    const line = Array.from({ length: 14 }, (_, i) => along(s0 + (s1 - s0) * i / 13)), path = (dy: number, z: number) => line.map(([x, y]) => [s * x, y + dy, z] as P3);
    const end = (i: number) => Math.sqrt(Math.max(.12, 1 - (Math.abs(i - 6.5) / 6.5) ** 6));
    k.add(sweep(path(bh * .1, bz), (i) => rrect(bt * end(i), bh * 2 * end(i), Math.min(bt, bh) * .42 * end(i), 6), [0, 0, 1]), (s > 0 ? wing : wingL), g, [0, 0, 0], .7);
    const hinge = new T.Group(), a = along(s0 + .3), b = along(s1); hinge.position.set(s * (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - .35, tz + .5); hinge.rotation.z = s * Math.atan2(b[1] - a[1], b[0] - a[0]); g.add(hinge);
    // Side view of a trigger: rounded head at the top, a hooked lip at the back.
    const side: P2[] = [[.35, .1], [.42, -.35], [.3, -.8], [.02, -tl * .8], [-.22, -tl], [-.4, -tl * 1.02], [-.4, -tl * .86], [-.3, -.6], [-.42, .05], [-.2, .2]].map(([y, z]) => [y! + .1, z! + .6] as P2);
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 * tw, xs = [-1, -.94, -.8, 0, .8, .94, 1], blade = xs.map((x) => { const f = [.72, .9, 1, 1, 1, .9, .72][xs.indexOf(x)]!; return side.map(([y, z]) => [x * span, y * f, .1 + (z - .1) * f] as P3); });
    const ge = ringsOf(blade), t = new T.Group(); hinge.add(t); k.add(ge, key, t, [0, 0, 0], .7);
    k.joint(t, 'Pull a trigger', (q) => { t.rotation.x = -.22 * q; }, true, 6);
    k.mark(s > 0 ? 'bumpR' : 'bumpL', s * s1, along(s1)[1] + bh, bz); k.mark(s > 0 ? 'trigR' : 'trigL', span, -.2, -tl + .6, hinge);
  }
  // The back: screws in wells, a seam round the middle plate, the port on the top edge.
  const seat = (x: number, y: number) => { const p = new T.Group(); p.position.set(x, y, m.back(x, y)); const e = .15; p.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3((m.back(x + e, y) - m.back(x - e, y)) / 2 / e, (m.back(x, y + e) - m.back(x, y - e)) / 2 / e, -1).normalize()); g.add(p); return p; };
  const sc = k.a('screws');
  for (let i = 0; i < sc.length; i += 2) for (const s of [-1, 1]) { const p = seat(s * sc[i]!, sc[i + 1]!); k.add(turned([[.2, -.04], [.2, .015], [.15, .015], [.13, -.03], [0, -.03]], 24), black, p, [0, 0, 0], .5); k.add(cyl(.11, .03, 16, .008), look('#85878a', { metal: .7, rough: .35, ...bare }), p, [0, 0, -.01]); }
  { const [pw, ph, py] = k.a('plate') as P3, ring = rrect(pw, ph, .5, 8).map(([x, y]) => [x, y + py, m.back(x, y + py) + .005] as P3), dense: P3[] = []; ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]!; for (let q = 0; q < 6; q++) { const x = a[0] + (b[0] - a[0]) * q / 6, y = a[1] + (b[1] - a[1]) * q / 6; dense.push([x, y, m.back(x, y) + .008]); } }); k.add(sweep(dense, () => ringOf(.03, 6), [0, 0, 1], true), black, g, [0, 0, 0], .8); }
  { const [x, y] = along(.02); k.add(slab((i) => rrect(1 - 2 * i, .36 - 2 * i, .17 - i, 6), .2, .03), black, g, [x - .02, y - .06, 0]).rotation.x = -Math.PI / 2; }
  const lowest = edge.reduce((a, b) => (b[1] < a[1] ? b : a)); k.mark('tipR', Math.abs(lowest[0]), lowest[1], lift(0, lowest[1])); k.mark('tipL', -Math.abs(lowest[0]), lowest[1], lift(0, lowest[1]));
}
/** Loops of the same length joined into a closed skin. */
export function ringsOf(list: P3[][]) {
  const pos: number[] = [], idx: number[] = [], n = list[0]!.length;
  list.forEach((r) => r.forEach((p) => pos.push(...p)));
  for (let i = 0; i < list.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; idx.push(a, b, b + n, a, b + n, a + n); }
  for (const e of [0, list.length - 1]) { const c = pos.length / 3, r = list[e]!; pos.push(r.reduce((s, p) => s + p[0], 0) / n, r.reduce((s, p) => s + p[1], 0) / n, r.reduce((s, p) => s + p[2], 0) / n); for (let j = 0; j < n; j++) { const a = e * n + j, b = e * n + (j + 1) % n; if (e) idx.push(c, a, b); else idx.push(c, b, a); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  // outward
  let v = 0; for (let i = 0; i < idx.length; i += 3) { const [a, b, c2] = [0, 1, 2].map((q) => new T.Vector3().fromArray(pos, idx[i + q]! * 3)); v += a!.dot(b!.clone().cross(c2!)); }
  if (v < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1]!, idx[i]!]; g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}
