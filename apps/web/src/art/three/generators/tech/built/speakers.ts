/** Two small speakers: a ball cut by a tilted clock face, and a pill with a pierced front. 1 unit = 100 pixels of the photo. */
import * as T from 'three';
import { box, cyl, look, outward, ringOf, rings, slab, type Maker, type P2, type P3 } from './core';

/** Echo Spot: everything behind the face is one skin, turned about the face's own axis and set down on a flat foot. */
export function clockball(k: Maker, c: Record<string, string>) {
  const g = k.group, R = k.n('ball'), off = k.n('off'), len = k.n('len'), tilt = k.n('tilt'), foot = k.n('foot'), wide = k.n('wide'), own = { print: 1, tol: .35, graze: .55 };
  g.userData.warp = 'body';
  const shell = look(c.shell!, { rough: .75, ...own }), a0 = Math.acos(off / R), rf = R * Math.sin(a0), rim = k.n('rim'), z0 = off * len;
  const face = new T.Group(); face.rotation.x = -tilt; g.add(face);
  const rows: P2[] = [[rf - rim - .05, z0 - .09], [rf - rim, z0 - .08], [rf - rim + .015, z0 - .01], [rf - rim + .03, z0], [rf - .03, z0], [rf - .008, z0 - .008]], n = k.fast ? 24 : 58;
  for (let i = 0; i <= n; i++) { const a = a0 + .012 + (Math.PI - a0 - .012) * i / n; rows.push([Math.max(1e-3, R * Math.sin(a)), R * len * Math.cos(a)]); }
  // the ball eases into its flat underside
  const ease = k.n('ease'), down = (y: number) => { const d = y - foot; return foot + (d > ease ? d : d < -ease ? 0 : (d + ease) ** 2 / 4 / ease); };
  const cs = Math.cos(tilt), sn = Math.sin(tilt), hold = k.n('hold');
  const skin = rows.map(([r, z]) => ringOf(r, k.fast ? 48 : 112).map(([x, y]) => { const Y = y * cs + z * sn, Z = z * cs - y * sn, l = down(Y), t = Math.max(0, foot + ease - Y) / R; return [x * wide * (1 - hold * t * t), l, Z * (1 - hold * t * t)] as P3; }));
  k.add(rings(skin, { cap: false }), shell, g, [0, 0, 0], .75);
  k.add(cyl(k.n('base'), .04, 72, .015), look(c.foot!, { rough: .8, print: 0 }), g, [0, foot - .008, k.n('set')], .6).rotation.x = Math.PI / 2;
  // the screen above, the woven cloth below, on one line
  const r = rf - rim + .012, q = k.n('chord'), t = Math.asin(q), arc = (from: number, to: number) => { const s = new T.Shape(); s.absarc(0, 0, r, from, to, false); s.closePath(); return new T.ShapeGeometry(s, 80); };
  const glass = k.add(arc(-t, Math.PI + t), look(c.glass!, { rough: .08, coat: 1, print: 1, tol: .35, graze: .1 }), face, [0, 0, z0 - .05], 0), cloth = k.add(arc(Math.PI + t, 2 * Math.PI - t), look(c.cloth!, { rough: .95, print: 1, tol: .35, graze: .1 }), face, [0, 0, z0 - .045], 0);
  glass.scale.x = cloth.scale.x = wide;
  k.mark('L', -r * Math.cos(t) * wide, -r * q, z0 - .05, face); k.mark('R', r * Math.cos(t) * wide, -r * q, z0 - .05, face); k.mark('B', 0, -rf, z0, face); k.mark('T', 0, rf, z0, face);
  // behind the face: three keys on top, the socket low at the back
  const at = (a: number, side: number) => { const p = new T.Group(), d = new T.Vector3(Math.sin(side), 0, 0).add(new T.Vector3(0, Math.cos(a), -Math.sin(a)).multiplyScalar(Math.cos(side))); const l = d.clone().applyAxisAngle(new T.Vector3(1, 0, 0), tilt), e = 1 / Math.hypot(l.x / R / wide, l.y / R, l.z / R / len); p.position.copy(d).multiplyScalar(e); p.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), d); g.add(p); return p; };
  for (const [i, s] of [-.24, 0, .24].entries()) {
    const p = at(.62, s), key = new T.Group(); p.add(key);
    k.add(cyl(.27, .05, 40, .02), look(c.key!, { rough: .7, print: 0 }), key, [0, 0, .012], .6);
    const ink = look('#8a8a8c', { print: 0 }), bar = (w: number, h: number, x = 0) => k.add(box(w, h, .01, .01, .003), ink, key, [x, 0, .038], 0);
    if (i === 1) k.add(new T.TorusGeometry(.07, .012, 6, 28), ink, key, [0, 0, .036], 0); else { bar(.16, .026); if (i === 2) bar(.026, .16); }
    k.joint(key, 'Press a key', (v) => { key.position.z = -.025 * v; }, true, 6);
  }
  k.add(cyl(.15, .06, 32, .02), look('#0c0c0d', { print: 0 }), at(1.86, 0), [0, 0, .0], .6);
}

/** Beats Pill: one capsule. Its picture is the photo unrolled round it (look.wrap): one skin, so no edge between seen and unseen. */
export function pillbox(k: Maker, c: Record<string, string>) {
  const g = k.group, R = k.n('round'), a = k.n('half'), gh = k.n('mesh'), gx = k.n('meshX'), gy = k.n('meshY');
  g.userData.warp = 'body';
  const L = a + R * Math.PI / 2, M = k.fast ? 40 : 110, N = k.fast ? 40 : 96, at = (s: number, t: number): P3 => { const q = Math.max(0, Math.abs(s) - a) / R, r = R * Math.cos(q); return [Math.sign(s) * (Math.min(a, Math.abs(s)) + R * Math.sin(q)), r * Math.sin(t), r * Math.cos(t)]; };
  let map: T.Texture | undefined;
  if (k.sheet) { map = new T.Texture(k.sheet); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8; map.wrapT = T.RepeatWrapping; map.needsUpdate = true; k.textures.push(map); }
  const pos: number[] = [], uv: number[] = [], ix: number[] = [];
  for (let i = 0; i <= M; i++) for (let j = 0; j <= N; j++) { const s = (i / M * 2 - 1) * L * .9999, t = (j / N * 2 - 1) * Math.PI; pos.push(...at(s, t)); uv.push(i / M, j / N); if (i && j) { const m = i * (N + 1) + j; ix.push(m - N - 2, m - 1, m, m - N - 2, m, m - N - 1); } }
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); geo.setIndex(ix); outward(geo);
  const nor = geo.attributes.normal!; for (let i = 0; i < pos.length; i += 3) { const x = pos[i]!, e = x - Math.sign(x) * Math.min(a, Math.abs(x)); nor.setXYZ(i / 3, e / R, pos[i + 1]! / R, pos[i + 2]! / R); }
  k.add(geo, look(map ? '#ffffff' : c.shell!, { rough: .5, coat: .1, ...(map ? { map, emit: .55 } : {}), print: 0 }), g, [0, 0, 0], 0);
  // the b stands on the mesh
  const [bx, by, size, turn] = k.a('b') as [number, number, number, number], b = new T.Group(); b.position.set(bx, R * Math.sin(by), R * Math.cos(by)); b.rotation.set(-by, 0, turn); g.add(b);
  const w = k.n('stroke') * size, r = size * .5, s = new T.Shape(), top = size * k.n('stem');
  s.moveTo(-r, 0); s.lineTo(-r, top); s.lineTo(-r + w, top - w * .25); s.lineTo(-r + w, Math.sqrt(r * r - (r - w) ** 2)); s.absarc(0, 0, r, Math.PI - Math.acos((r - w) / r), -Math.PI, true); 
  const hole = new T.Path(); hole.absarc(0, 0, r - w, 0, Math.PI * 2, false); s.holes.push(hole);
  k.add(new T.ExtrudeGeometry(s, { depth: .03, bevelEnabled: true, bevelThickness: .012, bevelSize: .008, bevelSegments: 2, curveSegments: 20 }), look(c.badge!, { rough: .35, metal: .35, print: 0 }), b, [0, 0, -.005], .5);
  k.mark('b', 0, 0, .03, b); k.mark('gL', -gx - gh, gy, Math.sqrt(Math.max(0, R * R - gy * gy - (gx + gh - a) ** 2)), g);
  k.mark('gT', 0, gy + gh, Math.sqrt(Math.max(0, R * R - (gy + gh) ** 2)), g); k.mark('gB', 0, gy - gh, Math.sqrt(Math.max(0, R * R - (gy - gh) ** 2)), g);
  for (const [n, q] of [['L', -2], ['R', 2]] as const) for (const [m, e] of [['eT', gh], ['eB', -gh]] as const) k.mark(m + n, q, gy + e, Math.sqrt(Math.max(0, R * R - (gy + e) ** 2)), g);
  // a long foot below, four keys along the top, the socket behind
  const fw = k.n('footW'); k.add(slab((i) => { const e = .2 - i, l = fw - .2; return Array.from({ length: 36 }, (_, j) => [Math.sign(Math.cos((j + .5) / 18 * Math.PI)) * l + e * Math.cos((j + .5) / 18 * Math.PI), e * Math.sin((j + .5) / 18 * Math.PI)] as P2); }, .1, .02), look(c.foot ?? c.shell!, { rough: .7, print: 0 }), g, [0, -R + k.n('footY'), 0], .6).rotation.x = Math.PI / 2;
  for (const [i, x] of [-1.25, -.5, .7, 1.2].entries()) {
    const p = new T.Group(); p.rotation.x = -Math.PI / 2 - .5; p.position.set(x, R * Math.cos(.5), -R * Math.sin(.5)); g.add(p); const key = new T.Group(); p.add(key);
    k.add(cyl(.125, .04, 32, .015), look(c.shell!, { rough: .6, print: 0 }), key, [0, 0, .008], .6);
    const ink = look(c.metal!, { print: 0 }); if (i) k.add(box(.1, .018, .008, .008, .002), ink, key, [0, 0, .029], 0); else k.add(cyl(.02, .008, 16, .002), ink, key, [0, 0, .029], 0); if (i === 3) k.add(box(.018, .1, .008, .008, .002), ink, key, [0, 0, .029], 0);
    k.joint(key, 'Press a key', (v) => { key.position.z = -.022 * v; }, true, 6);
  }
  k.add(box(.32, .13, .05, .065, .015), look('#1d1917', { print: 0 }), g, [0, 0, -R], .5);
}
