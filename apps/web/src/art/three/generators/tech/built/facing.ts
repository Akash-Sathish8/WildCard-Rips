/** Things photographed straight from the front: a mouse, a two-handed pad and a step mat. 1 unit = 100 pixels of the photo, x right, y up. */
import * as T from 'three';
import { cyl, look, rrect, smooth, turned, type Maker, type P2 } from './core';
import { mould, pairs } from './mould';

type Sheet = (x: number, y: number) => number;
/** A part that lies on a curved face: its outline follows the face, its top stands `up` above it. */
function onFace(k: Maker, edge: P2[], face: Sheet, up: number, m: T.Material, to: T.Object3D, o: { step?: number; soft?: number; under?: number; dish?: Sheet } = {}) {
  const g = mould(edge, { step: o.step ?? .035, soft: o.soft ?? .035, lift: face, round: .6, front: (x, y) => up * (o.dish?.(x, y) ?? 1), back: () => o.under ?? .02 });
  return k.add(g.geometry, m, to, [0, 0, 0], 0);
}
const curve = (list: number[]) => { const p = smooth(pairs(list), 200) as P2[]; return (t: number) => { let i = 1; while (i < p.length - 1 && p[i]![0] < t) i++; const [a, b] = [p[i - 1]!, p[i]!]; return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1))); }; };
const seat = (g: T.Object3D, face: Sheet, x: number, y: number, lean = 1) => {
  const e = .08, p = new T.Group(), dx = (face(x + e, y) - face(x - e, y)) / 2 / e, dy = (face(x, y + e) - face(x, y - e)) / 2 / e;
  p.position.set(x, y, face(x, y)); p.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(-dx * lean, -dy * lean, 1).normalize()); g.add(p); return p;
};

export function mouse(k: Maker, c: Record<string, string>) {
  const g = k.group, edge = pairs(k.a('edge')), top = k.n('top'), long = k.n('long'), rise = curve(k.a('hump')), low = k.n('low');
  const own = { print: 1, tol: .4, graze: .1 }, shell = look(c.shell!, { rough: .42, coat: .15, ...own, graze: .62, emit: .4 }), dark = look('#17181a', { rough: .5, print: 0 }), pad = look('#d9d9d6', { rough: .3, print: 0 });
  const m = mould(edge, { step: k.fast ? .16 : .085, soft: k.n('soft'), round: .5, front: (x, y) => rise((top - y) / long) * (1 - .1 * (x / 1.5) ** 2), back: () => low });
  k.add(m.geometry, shell, g, [0, 0, 0], 0);
  // the wheel turns in a slot
  const [wx, wy, ww, wh, up] = k.a('wheel') as [number, number, number, number, number], p = seat(g, m.front, wx, wy), R = (wh * wh / 4 + up * up) / 2 / up, half = Math.min(.5, .5 * wh / R + .2);
  onFace(k, rrect(ww + .07, wh + .1, .1, 6).map(([x, y]) => [x + wx, y + wy] as P2), m.front, .008, look('#0c0d0e', { rough: .5, ...own }), g, { step: .06, soft: .02 });
  const wheel = new T.Group(); p.add(wheel); wheel.position.z = up - R; void half;
  const rows: P2[] = [[R * .5, -ww / 2 + .02], [R - .05, -ww / 2], [R - .012, -ww / 2 + .02], [R, -ww / 2 + .05], [R, ww / 2 - .05], [R - .012, ww / 2 - .02], [R - .05, ww / 2], [R * .5, ww / 2 - .02]];
  k.add(turned(rows, 160), look(c.wheel!, { rough: .7, ...own, graze: .3 }), wheel, [0, 0, 0], .7).rotation.y = Math.PI / 2;
  k.joint(wheel, 'Press the wheel', (t) => { wheel.position.z = up - R - .04 * t; }, true, 8);
  // underneath: two glides and the sensor's window
  for (const [y, w, h] of [[top - long * .1, 1.5, .34], [top - long * .9, 1.35, .4]] as const) k.add(cyl(1, .03, 40, .01), pad, g, [0, y, -low + .005], .5).scale.set(w / 2, h / 2, 1);
  k.add(cyl(.34, .03, 40, .01), dark, g, [0, top - long * .47, -low + .003], .5); k.add(cyl(.09, .034, 24, .01), look('#3a3d42', { rough: .1, print: 0 }), g, [0, top - long * .47, -low], .5);
  k.add(cyl(.1, .03, 24, .01), look('#c3c4c2', { print: 0 }), g, [.62, top - long * .47, -low + .003], .5);
}

export function twinpad(k: Maker, c: Record<string, string>) {
  const g = k.group, edge = pairs(k.a('edge')), own = { print: 1, tol: .5, graze: .04 }, bare = { print: 0 };
  const shell = look(c.shell!, { rough: .5, coat: .1, ...own, tol: 1.6 }), key = look(c.key!, { rough: .35, coat: .3, ...own }), dark = look(c.dark!, { rough: .6, ...own }), black = look('#0e1013', { rough: .6, ...bare });
  const hip = k.n('hip'), lean = k.n('lean'), grip = k.n('grip'), F = k.n('front'), B = k.n('back'), low = (y: number) => Math.max(0, hip - y);
  const lift: Sheet = (_x, y) => -lean * low(y) ** 1.5;
  const m = mould(edge, { step: k.fast ? .14 : .072, soft: k.n('soft'), round: .5, lift, front: (_x, y) => F + .2 * grip * Math.min(1, low(y) / 1.2), back: (x, y) => B + grip * Math.min(1, low(y) / 1.6) + .12 * Math.max(0, Math.abs(x) - 1.4) });
  k.add(m.geometry, shell, g, [0, 0, 0], 0);
  const press = (label: string, by: number) => { const q = new T.Group(); g.add(q); k.joint(q, label, (t) => { q.position.z = -by * t; }, true, 6); return q; };
  onFace(k, pairs(k.a('touch')), m.front, .05, look(c.shell!, { rough: .55, ...own }), press('Press the touch pad', .03), { step: .06, soft: .05 });
  const cross = k.a('cross'), size = cross.length / 4;
  for (let i = 0; i < 4; i++) onFace(k, pairs(cross.slice(i * size, (i + 1) * size)), m.front, .075, key, press('Press a button', .05));
  const keys = k.a('keys');
  for (let i = 0; i < keys.length; i += 3) {
    const [x, y, r] = keys.slice(i, i + 3) as [number, number, number];
    onFace(k, Array.from({ length: 36 }, (_, a) => [x + r * Math.cos(a / 18 * Math.PI), y + r * Math.sin(a / 18 * Math.PI)] as P2), m.front, .1, key, press('Press a button', .06));
  }
  for (const s of [-1, 1]) { const q = pairs(k.a('pill')).map(([x, y]) => [x * -s, y] as P2); onFace(k, s > 0 ? q.reverse() : q, m.front, .04, key, press('Press a button', .025), { step: .03, soft: .025 }); }
  // the maker's mark is a button of its own shape
  onFace(k, pairs(k.a('mark')), m.front, .035, dark, press('Press a button', .02), { step: .025, soft: .02 });
  const [sx, sy, R, tall] = k.a('stick') as [number, number, number, number];
  for (const s of [-1, 1]) {
    const p = seat(g, m.front, s * sx, sy, .4);
    k.add(turned([[R * 1.42, -.1], [R * 1.36, .035], [R * 1.22, .07], [R * 1.12, .055], [R * 1.05, .03], [0, .03]], 56), dark, p, [0, 0, 0], .5);
    const q = new T.Group(); p.add(q);
    k.add(turned([[0, -.02], [R * .95, -.02], [R * .85, .12], [R * .5, .26], [R * .42, .32], [R * .42, tall - .1], [0, tall - .1]], 44), black, q, [0, 0, 0], .6);
    k.add(turned([[R * .4, tall - .13], [R * .9, tall - .12], [R * .985, tall - .08], [R, tall - .03], [R * .97, tall + .015], [R * .88, tall + .035], [R * .74, tall + .02], [R * .64, tall - .012], [0, tall - .022]], 60), dark, q, [0, 0, 0], .5);
    k.joint(q, 'Tilt a stick', (t) => { q.rotation.x = -.26 * t; }, true, 6);
  }
  // shoulders: a short button in front, the long trigger behind it
  const wing = pairs(k.a('wing'));
  for (const s of [-1, 1]) {
    const e = wing.map(([x, y]) => [x * -s, y] as P2); if (s > 0) e.reverse();
    k.add(mould(e, { step: .05, soft: .07, round: .5, lift: () => -.12, front: () => .26, back: () => .2 }).geometry, dark, g, [0, 0, 0], 0);
    const tail = pairs(k.a('tail')).map(([x, y]) => [x * -s, y] as P2), top = Math.max(...tail.map((q) => q[1])); if (s > 0) tail.reverse();
    const hinge = new T.Group(); hinge.position.set(0, top - .1, -.3); g.add(hinge);
    k.add(mould(tail, { step: .05, soft: .12, round: .5, lift: (_x, y) => -.5 - .35 * Math.max(0, top - y) ** 1.3, front: () => .2, back: () => .42 }).geometry, look(c.dark!, { rough: .5, ...bare }), hinge, [0, .1 - top, .3], 0);
    k.joint(hinge, 'Pull a trigger', (t) => { hinge.rotation.x = -.16 * t; }, true, 6);
  }
  // back: port, screws
  k.add(cyl(1, .1, 24, .03), black, g, [0, edge.reduce((a, q) => Math.abs(q[0]) < .3 ? Math.max(a, q[1]) : a, -9) - .02, -.16], .5).scale.set(.17, .06, 1);
  for (const [x, y] of pairs(k.a('screws'))) for (const s of [-1, 1]) k.add(cyl(.05, .04, 20, .01), black, g, [s * x, y, m.back(s * x, y)], .5);
}

export function stepmat(k: Maker, c: Record<string, string>) {
  const g = k.group, own = { print: .97, tol: .5, graze: .3 }, thick = k.n('thick'), edge = pairs(k.a('edge'));
  const top = mould(edge, { step: k.fast ? .3 : .16, soft: .025, round: .5, front: () => thick, back: () => .01 });
  k.add(top.geometry, look(c.mat!, { rough: .9, ...own }), g, [0, 0, 0], 0);
  onFace(k, pairs(k.a('hub')), () => thick, k.n('up'), look(c.hub!, { rough: .4, coat: .3, ...own, graze: .4 }), g, { step: .035, soft: .06, under: .0 });
}
