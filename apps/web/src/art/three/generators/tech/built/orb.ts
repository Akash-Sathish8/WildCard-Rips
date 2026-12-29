/** A round speaker: knitted cloth above a tilted seam, smooth plastic below it, a ring of light and a foot. 1 unit = 1 cm, y up from the middle of the ball. */
import * as T from 'three';
import { look, turned, type Maker, type P2, type P3 } from './core';
import { sheet } from './gospeaker';

const PI = Math.PI;
export function orb(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = 1;
  const R = k.n('ball'), [s0, sx, sz] = k.a('seam') as P3, [r0, r1, foot] = k.a('ring') as P3, n = k.fast ? 48 : 112;
  const own = { print: 0 }; // one cloth, one plastic: nothing on it needs the photo, so no print can end half way round
  // Knit, drawn once and tiled: short leaning stitches in offset rows.
  const N = 8, knit = k.canvas(256, 256, (d) => {
    d.fillStyle = '#08080a'; d.fillRect(0, 0, 256, 256); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + (j % 2 ? .75 : .25)) * 256 / N, y = (j + .5) * 256 / N, v = .75 + .55 * rnd(), tone = (a: number) => `rgb(${a * v | 0},${a * v | 0},${a * v * 1.06 | 0})`;
      for (const q of [-256, 0, 256]) for (const [w, h, a, o] of [[13.5, 9, 45, 0], [7, 3, 90 * (rnd() > .55 ? 1.3 : .7), 2]] as [number, number, number, number][]) { d.fillStyle = tone(a); d.beginPath(); d.ellipse(x + q - o, y - o, w, h, j % 2 ? .45 : -.45, 0, 7); d.fill(); } }
  });
  if (knit) { knit.wrapS = knit.wrapT = T.RepeatWrapping; knit.anisotropy = 8; }
  const cloth = look(knit ? '#ffffff' : c.cloth!, { rough: .95, ...own, ...(knit ? { map: knit } : {}) }), shell = look(c.shell!, { rough: .42, ...own }), dark = look('#0a0a0b', { rough: .9, print: 0 }), glow = k.canvas(512, 4, (d) => { const q = d.createLinearGradient(0, 0, 512, 0); for (const [t, v] of [[0, '#08d8ec'], [.09, '#0ab4f2'], [.2, '#0a74ff'], [.36, '#0a62f4'], [.5, '#0a84ff'], [.64, '#0a62f4'], [.8, '#0a74ff'], [.91, '#0ab4f2'], [1, '#08d8ec']] as [number, string][]) q.addColorStop(t, v); d.fillStyle = q; d.fillRect(0, 0, 512, 4); }), light = look(glow ? '#ffffff' : c.light!, { rough: .5, ...own, emit: .95, ...(glow ? { map: glow } : {}) }), rubber = look('#2a2a2c', { rough: .7, ...own });
  /** Height on the ball where the seam plane crosses it, going round. */
  const cut = (phi: number) => { let y = s0; for (let i = 0; i < 12; i++) { const r = Math.sqrt(R * R - y * y); y = s0 + sx * r * Math.sin(phi) + sz * r * Math.cos(phi); } return y; };
  const at = (phi: number, y: number, r = R): P3 => { const q = Math.sqrt(Math.max(0, r * r - y * y)); return [q * Math.sin(phi), y, q * Math.cos(phi)]; };
  const round = Array.from({ length: n + 1 }, (_, j) => j / n * 2 * PI);
  // The weave is laid flat from the middle of the cloth, so it only tightens towards the seam.
  const pole = new T.Vector3(-sx, 1, -sz).normalize(), e1 = new T.Vector3(0, 1, 0).cross(pole).normalize(), e2 = pole.clone().cross(e1);
  const lay = (p: P3) => { const v = new T.Vector3(...p).normalize(), a = Math.acos(Math.max(-1, Math.min(1, v.dot(pole)))), x = v.dot(e1), y = v.dot(e2), m = Math.hypot(x, y) || 1; return [x / m * a * R / .88, y / m * a * R / .88]; };
  const M = k.fast ? 20 : 44, cap = Array.from({ length: M + 1 }, (_, i) => round.map((phi) => { const lo = Math.asin(cut(phi) / R), a = lo + (PI / 2 - lo) * i / M; return at(phi, R * Math.sin(Math.min(a, PI / 2 - .0005))); }));
  k.add(sheet(cap, (i, j) => lay(cap[i]![j]!) as P2), cloth, g, [0, 0, 0], 0);
  const low = -Math.sqrt(R * R - r1 * r1), S = k.fast ? 6 : 12, skin = Array.from({ length: S + 1 }, (_, i) => round.map((phi) => { const hi = Math.asin(cut(phi) / R), lo = Math.asin(low / R), a = lo + (hi - lo) * i / S; return at(phi, R * Math.sin(a) - (i === S ? .012 : 0), R + .012 - (i === S ? .03 : 0)); }));
  k.add(sheet(skin, (i, j) => [j / n, i / S]), shell, g, [0, 0, 0], 0);
  // A fine shadow line where cloth meets plastic.
  k.add(sheet([0, 1].map((i) => round.map((phi) => at(phi, cut(phi) + (i - .5) * .05, R + .006))), (i, j) => [j / n, i]), dark, g, [0, 0, 0], 0);
  // Light, then the foot under it.
  const lo2 = -Math.sqrt(R * R - r0 * r0), up = (p: P2[]) => { const b = new T.Group(); b.rotation.x = -PI / 2; g.add(b); return [turned(p, k.fast ? 48 : 112), b] as const; };
  k.add(sheet([0, .5, 1].map((t) => round.map((phi) => { const y = lo2 + (low - lo2) * t; return at(phi, y, R + .015 + .03 * Math.sin(PI * t)); })), (i, j) => [j / n, i / 2]), light, g, [0, 0, 0], 0);
  const [a2, b2] = up([[0, lo2 - foot], [r0 - foot * 1.5, lo2 - foot], [r0 - foot * .75, lo2 - foot * .55], [r0 - .03, lo2 - .02], [r0 - .03, lo2 + .02]]); k.add(a2, shell, b2, [0, 0, 0], .5);
  // Four keys in a cross behind the crown, and the power socket low at the back.
  const [kr, ka, lean, way] = k.a('keys') as [number, number, number, number], tip = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(Math.sin(lean) * Math.sin(way), Math.cos(lean), Math.sin(lean) * Math.cos(way)));
  for (let i = 0; i < 4; i++) { const p = new T.Vector3(...at(ka + i * PI / 2, Math.sqrt(R * R - kr * kr))).applyQuaternion(tip).toArray() as P3, key = new T.Group(); key.position.set(...p); key.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(...p).normalize()); g.add(key); const cap2 = k.add(turned([[.52, -.1], [.52, .05], [.47, .1], [0, .11]], 36), rubber, key, [0, 0, 0], .5); k.joint(cap2, 'Press a key', (t) => { cap2.position.z = -.05 * t; }, true); }
  const sock = at(PI, -R * .62, R + .01), port = new T.Group(); port.position.set(...sock); port.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(...sock).normalize()); g.add(port);
  k.add(turned([[.36, -.02], [.36, .015], [.3, .03], [.27, .015], [.27, -.02]], 32), dark, port, [0, 0, 0], .5); k.add(turned([[0, .004], [.28, .004]], 32), dark, port, [0, 0, 0], .5); k.add(turned([[.07, 0], [.07, .02], [0, .02]], 16), rubber, port, [0, 0, 0], .5);
  k.mark('sl', ...at(-PI / 2, cut(-PI / 2))); k.mark('sr', ...at(PI / 2, cut(PI / 2))); k.mark('sf', ...at(0, cut(0)));
  k.mark('rl', -r1, low, 0); k.mark('rr', r1, low, 0); k.mark('rf', 0, low, r1); k.mark('ff', 0, lo2 - foot, r0 - foot * 1.5);
}
