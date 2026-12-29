/** Stand camera and party speaker: turned shapes with y up. */
import * as T from 'three';
import { box, cyl, look, sweep, turned, type Maker, type P2, type P3 } from './core';

const upright = (k: Maker) => { const u = new T.Group(); u.rotation.x = -Math.PI / 2; k.group.add(u); return u; };

export function standcam(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all';
  const own = { print: .95, tol: .3, graze: .3 }, bare = { print: 0 };
  const white = look(c.shell!, { rough: .5, ...own }), glass = look(c.glass!, { rough: .12, coat: .6, print: .97, tol: .3, graze: .15 }), seam = look('#b9b8b9', { rough: .6, ...bare }), black = look('#1b1c1e', { rough: .6, ...bare }), foot = look('#c4c3c4', { rough: .9, ...bare }), stem = look('#e3e1e2', { rough: .5, ...bare });
  const up = upright(k), [R, thick] = k.a('base') as P2, [px, pz, pr, ph] = k.a('post') as [number, number, number, number];
  // Base: a disc with small eased edges on a rubber foot. Its top is y = 0.
  k.add(turned([[0, -thick], [R - .16, -thick], [R - .04, -thick + .05], [R, -thick + .16], [R, -.14], [R - .04, -.04], [R - .14, 0], [0, 0]], 96), white, up, [0, 0, 0], .5);
  k.add(turned([[0, -thick - .06], [R - .5, -thick - .06], [R - .45, -thick - .02], [R - .45, -thick + .02]], 80), foot, up, [0, 0, 0], .5);
  k.add(turned([[pr + .05, -.02], [pr + .05, .008], [pr - .02, .008]], 56), seam, up, [px, -pz, 0], .5);
  // Everything above turns on the post.
  const turn = new T.Group(); turn.position.set(px, 0, pz); g.add(turn);
  const p = upright(k); turn.add(p);
  k.add(turned([[pr, -.05], [pr, ph - .1], [pr - .03, ph - .03], [pr - .1, ph], [0, ph]], 64), stem, p, [0, 0, 0], .5);
  k.add(turned([[.11, ph - .02], [.11, ph + .006], [0, ph + .006]], 24), seam, p, [0, 0, 0], .5); k.mark('pin', 0, 0, ph, p);
  const [x, y, z, yaw, pitch, r, L] = k.a('cam') as [number, number, number, number, number, number, number], q = new T.Group();
  q.position.set(x - px, y, z - pz); q.rotation.set(-pitch, yaw, 0, 'YXZ'); turn.add(q);
  k.add(turned([[0, -L], [r - .22, -L], [r - .07, -L + .06], [r, -L + .22], [r, -.1], [r - .03, -.02], [r - .1, 0], [r - .17, -.015], [r - .19, -.06]], 112), white, q, [0, 0, 0], .5);
  k.add(turned([[r - .17, -.1], [r - .185, -.03], [r - .22, -.02], [0, -.02]], 96), glass, q, [0, 0, 0], .5);
  k.mark('dotT', 0, r * .765, -.02, q); k.mark('dotB', 0, -r * .765, -.02, q); k.mark('lens', 0, 0, -.02, q);
  // Rear, plain: the lid's fine seam, a cable socket under it and a row of speaker slots.
  const rear = new T.Group(); rear.position.z = -L; rear.rotation.y = Math.PI; q.add(rear);
  k.add(turned([[r * .8, -.01], [r * .8, .006], [r * .785, .006], [r * .785, -.01]], 96), seam, rear, [0, 0, 0], .5);
  k.add(box(.95, .36, .03, .17, .008), black, rear, [0, -r * .5, .002]);
  // The short arm between post and body, square to both.
  const mid = new T.Vector3(px, y, pz), axis = new T.Vector3(0, 0, 1).applyEuler(q.rotation), from = mid.clone().sub(new T.Vector3(x, y, z)), foot2 = new T.Vector3(x, y, z).addScaledVector(axis, from.dot(axis)), way = foot2.clone().sub(mid), len = way.length(), arm = new T.Group();
  arm.position.set(0, y, 0); arm.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), way.normalize()); turn.add(arm);
  k.add(turned([[.62, pr * .5], [.62, Math.max(pr + .05, len - r + .3)]], 48), white, arm, [0, 0, 0], .5);
  k.joint(turn, 'Turn the camera', (t) => { turn.rotation.y = .9 * t; });
}

/** Colours of the light ring by angle from the front, going right, as the photo shows them; the rest runs on round the back. */
const RING: [number, string][] = [[-180, '#28b8c8'], [-120, '#2f86d8'], [-66, '#4668d8'], [-42, '#8a42e6'], [-28, '#a000dc'], [-15, '#bc00a8'], [-4, '#d4004a'], [8, '#ea5a3a'], [18, '#f1872e'], [32, '#f1b302'], [46, '#d3bc02'], [62, '#96c300'], [110, '#4cc060'], [180, '#28b8c8']];
export function party(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all';
  const own = { print: .95, tol: .25, graze: .4 }, bare = { print: 0 };
  const [R, y1, y2, y3, deep] = k.a('body') as [number, number, number, number, number];
  const tile = (t: T.Texture | undefined, x: number, y: number) => { if (t) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(x, y); } return t; };
  const weave = tile(k.canvas(64, 64, (d) => { d.fillStyle = '#29292c'; d.fillRect(0, 0, 64, 64); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { d.fillStyle = (i + j) % 2 ? '#3a3a3e' : '#1d1d20'; d.beginPath(); d.ellipse(i * 16 + 8, j * 16 + 8, 7.4, 5, (i + j) % 2 ? .5 : -.5, 0, 7); d.fill(); } }), 40, 26);
  const glow = k.canvas(720, 4, (d) => { const e = d.createLinearGradient(0, 0, 720, 0); for (const [a, v] of RING) e.addColorStop((a + 180) / 360, v); d.fillStyle = e; d.fillRect(0, 0, 720, 4); });
  const cloth = look(weave ? '#ffffff' : c.cloth!, { rough: .95, ...own, ...(weave ? { map: weave } : {}) }), light = look(glow ? '#ffffff' : '#c04080', { rough: .3, emit: .8, print: .95, tol: .25, graze: .72, ...(glow ? { map: glow } : {}) });
  const plastic = look(c.rim!, { rough: .5, ...own, graze: .6 }), deck = look(c.deck!, { rough: .55, print: .95, tol: .25, graze: .2 }), metal = look(c.metal!, { metal: .5, rough: .35, print: .95, tol: .25, graze: .25 }), dark = look('#141416', { rough: .8, ...own }), strap = look(c.strap!, { rough: .8, print: .9, tol: .3, graze: .3 });
  /** A straight wall with the picture running once round, its seam at the back. */
  const wall = (r0: number, a: number, r1: number, b: number, m: T.Material) => { const e = new T.CylinderGeometry(r1, r0, b - a, 112, 10, true, Math.PI); e.translate(0, (a + b) / 2, 0); k.add(e, m, g, [0, 0, 0], 0); };
  const up = upright(k), rim = R + .06;
  k.add(turned([[0, 0], [R - .75, 0], [R - .45, .06], [R - .16, .32], [R - .05, .66], [R - .02, .9]], 96), dark, up, [0, 0, 0], .6);
  wall(R - .02, .85, R, y1, cloth); wall(R - .01, y1, R - .01, y2, light);
  k.add(turned([[R - .3, y2 - .02], [rim - .02, y2 - .02], [rim, y2 + .03], [rim, y3 - .14], [rim - .05, y3 - .04], [rim - .14, y3], [rim - .3, y3], [rim - .38, y3 - .06], [rim - .4, y3 - deep], [0, y3 - deep]], 112), plastic, up, [0, 0, 0], .5);
  k.add(turned([[rim - .45, y3 - deep], [rim - .46, y3 - deep + .012], [0, y3 - deep + .012]], 96), deck, up, [0, 0, 0], .5);
  const [kx, kz, kr, kh] = k.a('knob') as [number, number, number, number], b = new T.Group(); b.position.set(kx, y3 - deep, kz); g.add(b);
  const bu = new T.Group(); bu.rotation.x = -Math.PI / 2; b.add(bu);
  k.add(turned([[kr + .22, 0], [kr + .22, .03], [kr + .16, .05], [kr, .05]], 72), dark, bu, [0, 0, 0], .5);
  k.add(turned([[kr, 0], [kr, kh - .1], [kr - .03, kh - .03], [kr - .1, kh], [kr - .2, kh], [kr - .24, kh - .03], [0, kh - .03]], 80), metal, bu, [0, 0, 0], .5);
  k.joint(bu, 'Press the button', (t) => { bu.position.y = -.12 * t; }, true, 6);
  k.mark('knob', 0, kh, 0, b);
  // Carry strap: a flat band standing off one side, its ends let into the cloth.
  const [sa, s0, s1, out, sw] = k.a('strap') as [number, number, number, number, number], h = new T.Group(); h.rotation.y = -sa; g.add(h);
  const path: P3[] = Array.from({ length: 25 }, (_, i) => { const t = i / 24, e = Math.sin(Math.PI * t) ** .55; return [R - .12 + (out + .12) * e, s1 + (s0 - s1) * t, 0]; });
  k.add(sweep(path, () => [[-.06, -sw / 2 + .05], [-.03, -sw / 2], [.03, -sw / 2], [.06, -sw / 2 + .05], [.06, sw / 2 - .05], [.03, sw / 2], [-.03, sw / 2], [-.06, sw / 2 - .05]] as P2[], [0, 0, 1]), strap, h, [0, 0, 0], .5);
  for (const y of [s0, s1]) k.add(cyl(.12, .06, 20, .02), look('#1a1a1c', { rough: .5, ...bare }), h, [R + .02, y + (y === s0 ? .35 : -.35), 0]).rotation.y = Math.PI / 2;
  // Openings round the foot.
  for (let i = 0; i < 6; i++) { const a = (i + .5) * Math.PI / 3, o = new T.Group(); o.rotation.y = a; g.add(o); k.add(box(1.5, .26, .06, .13, .01), look('#060607', { rough: .9, ...bare }), o, [0, .4, R - .165]).rotation.x = .35; }
  k.mark('botC', 0, 0, R - .75); k.mark('ringF', 0, y1, R); k.mark('ringT', 0, y2, R); k.mark('topF', 0, y3, rim); k.mark('topB', 0, y3, -rim);
}
