/** Apple Vision Pro: curved glass in an aluminium frame, light seal, audio straps, and two ribbed knit bands. */
import * as T from 'three';
import { box, cyl, look, outward, rings, rrect, slab, smooth, sweep, turned, type Look, type Maker, type P2, type P3 } from './core';
import { course, strap, weave } from './cloth';

const N = 72, FACE = '#373739', SIDE = '#77777a';

/** Colours along a skin made of rings, `n` points a ring. */
function tinted(g: T.BufferGeometry, tones: string[], n: number) {
  const p = g.attributes.position!, out = new Float32Array(p.count * 3), c = new T.Color();
  for (let i = 0; i < p.count; i++) c.set(tones[Math.min(tones.length - 1, i < tones.length * n ? Math.floor(i / n) : i === tones.length * n ? 0 : tones.length - 1)]!).toArray(out, i * 3);
  g.setAttribute('color', new T.BufferAttribute(out, 3));
  return g;
}
const shaded = (o: Look) => { const l = look('#ffffff', o); l.vertexColors = true; return l; };
/** The same skin seen from inside. */
function inward(g: T.BufferGeometry) {
  const ix = g.index!;
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
  g.computeVertexNormals();
  return g;
}
/** Coated glass: nearly black, with a violet bloom and a blue edge below. */
const coating = (k: Maker) => k.canvas(256, 256, (c, w) => {
  c.fillStyle = '#0a0911'; c.fillRect(0, 0, w, w);
  const bloom = (x: number, y: number, r: number, squash: number, tone: string, turn = 0) => {
    c.save(); c.translate(x * w, y * w); c.rotate(turn); c.scale(1, squash);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r * w); g.addColorStop(0, tone + 'ff'); g.addColorStop(.55, tone + '99'); g.addColorStop(1, tone + '00');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, r * w, 0, 7); c.fill(); c.restore();
  };
  bloom(.25, .32, .3, .8, '#332f4e', -.5); bloom(.55, .46, .42, .5, '#1e1b30', .1); bloom(.88, .5, .2, 1.2, '#1c1a2c');
  bloom(.5, .6, .13, .7, '#4a4652'); bloom(.45, .9, .3, .32, '#3f8099', .1); bloom(.17, .62, .1, 2, '#173a44', -.3);
});

export function headset(k: Maker) {
  const g = k.group;
  g.userData.warp = 'all';
  const alu = look('#b3b4b8', { metal: .5, rough: .36, glow: .8, print: 0 }), glass = look('#07080b', { rough: .04, coat: 1, print: 0 });
  const white = look('#e6e5e2', { rough: .4, coat: .2, print: .93, tol: .8, graze: .5 }), black = look('#0b0b0d', { rough: .6, print: 0 });
  const orange = look('#f0692e', { rough: .6, print: .93, tol: .8 });
  const fine = weave(k, '#b3b2ae', '#8b8a87', '#cfceca', 6, .1), rib = weave(k, '#bbbab6', '#8f8e8b', '#d6d5d1', 5, .7);
  const knit = look(fine ? '#ffffff' : '#b3b2ae', { map: fine, rough: .95, print: .93, tol: .8, graze: .28 }), puff = look(rib ? '#ffffff' : '#bbbab6', { map: rib, rough: .95, print: .93, tol: .8, graze: .62 });
  puff.vertexColors = true;
  const m = new T.Group();
  m.userData.warp = 'mask';
  g.add(m);
  const xs = k.n('mid'), x0 = k.n('maskMid'), cy = k.n('eye'), [hw, up, low, notch] = k.a('front') as [number, number, number, number], zf = k.n('nose'), c = k.n('curve');
  // The mask's outline: broad and rounded, with room for the nose below.
  const oval = (turn: number, w: number, top: number, bottom: number, p: number) => {
    const C = Math.cos(turn), S = Math.sin(turn), f = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / p);
    return [w * f(C), (S > 0 ? top : bottom) * f(S), S] as P3;
  };
  const turns = Array.from({ length: N }, (_, i) => (i / N) * 2 * Math.PI);
  const mask = turns.map((a) => { const [x, y, S] = oval(a, hw, up, low, 2.7); return [x, y + (S < 0 ? notch * Math.exp(-((x / 2.6) ** 2)) : 0)] as P2; });
  const at = (s: number, back: number): P3[] => mask.map(([x, y]) => [x0 + x * s, cy + y * s, zf - c * (x * s) ** 2 - .008 * (y * s) ** 2 - back]);
  k.add(rings([at(.001, 0), at(.3, 0), at(.6, 0), at(.85, .01), at(.94, .06), at(.98, .18), at(1, .38), at(.992, .46), at(.9, .46)]), glass, m, [0, 0, 0], .9);
  // A dark gap between the glass and the metal.
  k.add(rings([at(.95, .42), at(.99, .42), at(.99, .7), at(.95, .7)], { loop: true }), black, m, [0, 0, 0], .5);

  // The metal frame runs from the gap to the seal. Air slots are cut into its top.
  const [rim, deep, rs, rc, rt] = k.a('frame') as [number, number, number, number, number];
  const metal = (a: number, t: number, sink = 0): P3 => {
    const r = a * Math.PI / 180, [x, y, S] = oval(r, hw, up, low, 2.7), [u, v] = oval(r, hw * rs, up * rs, low * rs, 2.6);
    const y1 = y + (S < 0 ? notch * Math.exp(-((x / 2.6) ** 2)) : 0), y2 = v + (S < 0 ? 1.2 * Math.exp(-((u / 2.6) ** 2)) : 0);
    const X = x + (u - x) * t, Y = y1 + (y2 - y1) * t, g2 = 1 + .012 * Math.sin(Math.PI * t) - sink / Math.hypot(X, Y);
    return [x0 + X * g2, cy + Y * g2, (zf - rim - c * x * x) * (1 - t) + (zf - deep - rc * u * u + rt * v) * t];
  };
  const cols = Array.from({ length: N }, (_, i) => { const a = i * 5; return a === 85 ? 87 : a === 95 ? 93 : a === 100 ? 97 : a === 80 ? 83 : a; });
  const bands: [number, number][] = [[0, .1], [0, 0], [.03, -.03], [.1, 0], [.17, 0], [.57, 0], [.8, 0], [.95, 0], [1, .05], [1, .3], [.7, .5]];
  const pts: number[] = [], ix: number[] = [], L = bands.length;
  for (const [t, sink] of bands) for (const a of cols) pts.push(...metal(a, t, sink));
  const slots = [[87, 93, 88.6, 91.4], [97, 130, 98.5, 127.5], [50, 83, 52.5, 81.5]] as const;
  for (let i = 0; i < L; i++) for (let j = 0; j < N; j++) {
    if (i === 4 && slots.some(([a, b]) => cols[j]! >= a && cols[(j + 1) % N]! <= b && j < N - 1)) continue;
    const a = i * N + j, b = i * N + (j + 1) % N, C = ((i + 1) % L) * N + j, d = ((i + 1) % L) * N + (j + 1) % N;
    ix.push(a, b, C, b, d, C);
  }
  // Which way the skin above is wound: the slots follow it.
  const V = (i: number) => new T.Vector3(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]), v0 = V(4 * N), wound = Math.sign(V(4 * N + 1).sub(v0).cross(V(5 * N).sub(v0)).dot(new T.Vector3(v0.x - x0, v0.y - cy, 0)));
  for (const [a0, a1, s0, s1] of slots) {
    // Lengths along the slot in centimetres, so that its ends are round.
    const table = Array.from({ length: 81 }, (_, i) => [a0 + (a1 - a0) * i / 80, 0] as P2);
    for (let i = 1; i < 81; i++) table[i]![1] = table[i - 1]![1] + Math.hypot(...metal(table[i]![0], .38).map((v, q) => v - metal(table[i - 1]![0], .38)[q]!));
    const far = (a: number) => { const i = Math.min(79, Math.max(0, Math.floor((a - a0) / (a1 - a0) * 80))), p = table[i]!, q = table[i + 1]!; return p[1] + (q[1] - p[1]) * (a - p[0]) / (q[0] - p[0]); };
    const from = far(s0), long = far(s1) - from, tall = zf - rim - (zf - deep), half = k.n('slot');
    const hole = (inset: number, sink: number) => rrect(long - 2 * inset, 2 * (half - inset), half - inset, 6).map(([x, y]) => {
      const d = from + x + long / 2;
      let i = 0;
      while (i < 79 && table[i + 1]![1] < d) i++;
      const [p, q] = [table[i]!, table[i + 1]!];
      return metal(p[0] + (q[0] - p[0]) * (d - p[1]) / (q[1] - p[1] || 1), .365 + y / tall, sink);
    });
    // Skin between the slot and the frame around it.
    const inner = hole(0, 0), row = (i: number, list: number[]) => list.map((j) => i * N + j), span = cols.map((a, j) => [a, j] as P2).filter(([a]) => a >= a0 && a <= a1).map((q) => q[1]);
    const outer = [...row(5, span), ...row(4, [...span].reverse())], base = pts.length / 3;
    for (const p of inner) pts.push(...p);
    // A slight bulge keeps every point of the edge in use.
    const flatOuter = outer.map((q, i) => new T.Vector2(far(cols[q % N]!), ((i < span.length ? .57 : .17) - .365) * tall + (i < span.length ? .05 : -.05) * Math.sin(Math.PI * far(cols[q % N]!) / table[80]![1]))), flatInner = rrect(long, 2 * half, half, 6).map(([x, y]) => new T.Vector2(from + long / 2 + x, y));
    const all = [...outer, ...inner.map((_, i) => base + i)], P = (i: number) => new T.Vector3(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
    for (const [q, r, s] of T.ShapeUtils.triangulateShape(flatOuter, [flatInner]) as P3[]) {
      const A = P(all[q]!), n = P(all[r]!).sub(A).cross(P(all[s]!).sub(A));
      ix.push(all[q]!, ...(n.dot(new T.Vector3(A.x - x0, A.y - cy, 0)) * wound > 0 ? [all[r]!, all[s]!] : [all[s]!, all[r]!]));
    }
    k.add(inward(rings([hole(0, 0), hole(.03, .06), hole(.03, .34), hole(half * .9, .35)])), look('#070708', { rough: .8, print: 0 }), m, [0, 0, 0], .5);
  }
  const frame = new T.BufferGeometry();
  frame.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
  frame.setIndex(ix);
  // Satin metal: darker on top and where it turns to the glass, a dark seam at the knit.
  const tone = new Float32Array(pts.length), soft = (a: number, b: number, v: number) => T.MathUtils.smoothstep(v, a, b);
  for (let i = 0; i < pts.length / 3; i++) {
    const [x, y] = [pts[i * 3]! - x0, pts[i * 3 + 1]! - cy], t = i < L * N ? bands[Math.floor(i / N)]![0] : .365, up2 = soft(.35, .95, y / Math.hypot(x, y));
    const side = .66 + .46 * soft(.1, .57, t), top = .74 + .1 * soft(.1, .8, t), v = t > .97 ? .2 : side + (top - side) * up2;
    tone.fill(v * v, i * 3, i * 3 + 3);
  }
  frame.setAttribute('color', new T.Float32BufferAttribute(tone, 3));
  const satin = look('#b3b4b8', { metal: .5, rough: .36, glow: .8, print: 0 });
  satin.vertexColors = true;
  k.add(outward(frame), satin, m, [0, 0, 0], .6);
  // The round grid below each side: flat holes that follow the metal.
  const upright = (o: T.Object3D, a: number, t: number, off: number) => {
    const p = new T.Vector3(...metal(a, t)), u = new T.Vector3(...metal(a + 2, t)).sub(p), v = new T.Vector3(...metal(a, t + .05)).sub(p), n = u.cross(v).normalize();
    if (n.dot(new T.Vector3(p.x - x0, p.y - cy, 0)) < 0) n.negate();
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), n);
    o.position.copy(p).addScaledVector(n, off);
  };
  for (const side of [0, 1]) for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
    const a = 204 + i * 3.1 + (j % 2) * 1.55, hole = k.add(new T.CircleGeometry(.115, 12), black, m, [0, 0, 0], 0);
    upright(hole, side ? 540 - a : a, .36 + j * .13, .012);
  }
  // The top button (near side) and the Digital Crown (far side).
  for (const [side, r, h] of [[-1, .42, .42], [1, .52, .5]] as const) {
    const knob = new T.Group();
    m.add(knob);
    upright(knob, side < 0 ? 142 : 40, .45, .06);
    k.add(cyl(r, h, 32, .1), alu, knob);
    if (side < 0) k.mark('button', ...knob.position.toArray() as P3);
  }

  // Light seal: a knitted shell from the frame to the dark cushion that lies on the face.
  const [fw, fu, fl, fr, fz, fc, ft, fy, fn, fk, seam] = k.a('seal') as [number, number, number, number, number, number, number, number, number, number, number];
  const [iw, iu, il, iy, inn] = k.a('hole') as [number, number, number, number, number];
  const lie = (x: number, y: number, back: number): P3 => [x0 + x, y, fz - fc * x * x + ft * (y - fy) + back];
  const edge = (bottom: number, nose: number, back: number) => turns.map((a) => {
    const [x, y, S] = oval(a, fw, fu, bottom, 2.35);
    return lie(x, fy + y + (S < 0 ? nose * Math.exp(-((x / 2) ** 2)) - fk * Math.exp(-(((Math.abs(x) - 3.9) / 1.5) ** 2)) : 0), back);
  });
  const mouth = (back: number, s = 1) => turns.map((a) => {
    const [x, y, S] = oval(a, iw * s, iu * s, il * s, 2.3);
    return lie(x, iy + y + (S < 0 ? inn * Math.exp(-((x / 1.9) ** 2)) : 0), back);
  });
  const mix = (A: P3[], B: P3[], t: number, back = 0): P3[] => A.map((p, i) => [0, 1, 2].map((q) => p[q]! + (B[i]![q]! - p[q]!) * t + (q === 2 ? back : 0)) as P3);
  const joint = edge(fl, fn, seam), crest = edge(fr, fn * .8, .4), hem = joint.map(([x, y, z]) => [x0 + (x - x0) * .985, fy + (y - fy) * .985, z + .03] as P3);
  const tuck = turns.map((a) => metal(a * 180 / Math.PI, .985, .1)), swell = (p: P3[], s: number) => p.map(([x, y, z]) => [x0 + (x - x0) * s, cy + (y - cy) * s, z] as P3);
  const seal = weave(k, '#c1c3c3', '#9ea09f', '#d3d5d5', 6, .5);
  const shell = rings([tuck, swell(mix(tuck, hem, .2), 1.012), swell(mix(tuck, hem, .5), 1.018), swell(mix(tuck, hem, .8), 1.01), hem], { cap: false });
  const sp = shell.attributes.position!, su = new Float32Array(sp.count * 2);
  for (let i = 0; i < sp.count; i++) { su[i * 2] = (i % N) / N * 72; su[i * 2 + 1] = Math.floor(i / N) * 1.4; }
  shell.setAttribute('uv', new T.BufferAttribute(su, 2));
  k.add(shell, look(seal ? '#ffffff' : '#c8c7c3', { map: seal, rough: .95, print: 0 }), m, [0, 0, 0], 0);
  const lip = mouth(.3), rows: [P3[], string][] = [
    [mix(joint, lip, .2, .4), '#262627'], [joint, '#3c3c3d'], [swell(mix(joint, crest, .3), 1.006), SIDE], [swell(mix(joint, crest, .7), 1.006), SIDE], [crest, '#525253'], [mix(crest, lip, .06, -.24), '#434345'], [mix(crest, lip, .16, -.37), FACE],
    [mix(crest, lip, .5, -.36), FACE], [mix(crest, lip, .86, -.22), FACE], [mix(crest, lip, .95, -.1), '#2c2c2e'], [lip, '#111112'], [mouth(.55, .985), '#050505'], [mouth(.9, .985), '#040404'], [mix(joint, lip, .6, .9), '#0a0a0b'],
  ];
  k.add(tinted(rings(rows.map((r) => r[0]), { loop: true }), rows.map((r) => r[1]), N), shaded({ rough: .92, print: 0 }), m, [0, 0, 0], 0);
  // The well is closed: dark walls that run forward to a dark floor around the lenses.
  const floor = k.n('well'), flat = (s: number): P3[] => mouth(0, s).map(([x, y]) => [x, y, floor]), walls: [P3[], string][] = [[mouth(.5, .99), '#040404'], [mix(mouth(.5, .99), flat(.95), .4), '#040404'], [mix(mouth(.5, .99), flat(.95), .8), '#040405'], [flat(.9), '#040405'], [flat(.5), '#040404'], [flat(.001), '#040404']];
  k.add(inward(tinted(rings(walls.map((r) => r[0]), { cap: false }), walls.map((r) => r[1]), N)), shaded({ rough: .9, glow: .95, print: 0 }), m, [0, 0, 0], 0);
  // Lenses: a stepped barrel and a domed glass, turned a little towards the nose.
  const [ex, ey, ez, er, turnIn, turnUp] = k.a('lens') as [number, number, number, number, number, number];
  for (const s of [-1, 1]) {
    const eye = new T.Group(), n = new T.Vector3(-s * Math.sin(turnIn), Math.sin(turnUp), -Math.cos(turnIn)).normalize(), u = new T.Vector3(0, 1, 0).cross(n).normalize();
    eye.position.set(x0 + s * ex, ey, ez);
    eye.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(u, new T.Vector3().crossVectors(n, u), n));
    m.add(eye);
    const barrel: P2[] = [[er * 1.42, ez - floor - .5], [er * 1.36, -.55], [er * 1.24, -.5], [er * 1.22, -.22], [er * 1.12, -.18], [er * 1.1, .02], [er * 1.05, .06], [er, .03], [er * .985, -.05]];
    k.add(tinted(turned(barrel, 40), ['#050506', '#0a0a0b', '#0e0e0f', '#0b0b0c', '#111112', '#19191b', '#3a3a3e', '#1a1a1c', '#050506'], 40), shaded({ rough: .5, print: 0 }), eye, [0, 0, 0], 0);
    const dome = turned([[er * .99, -.02], [er * .9, .07], [er * .7, .17], [er * .4, .25], [er * .15, .28], [0, .285]], 40), dp = dome.attributes.position!, du = new Float32Array(dp.count * 2);
    for (let i = 0; i < dp.count; i++) { du[i * 2] = .5 + s * dp.getX(i) / er / 2; du[i * 2 + 1] = .5 + dp.getY(i) / er / 2; }
    dome.setAttribute('uv', new T.BufferAttribute(du, 2));
    const sheen = coating(k);
    k.add(dome, look(sheen ? '#ffffff' : '#14131f', { map: sheen, rough: .06, coat: .6, print: 0, emit: .6 }), eye, [0, 0, 0], 0);
    if (s > 0) k.mark('lens', x0 + ex, ey, ez - .3);
  }

  // Both sides alike: audio strap with its speaker pod, the knitted yoke, and what fastens it.
  const [s0z, s0y, s1z, s1y, sxs, sx1, sh] = k.a('arm') as [number, number, number, number, number, number, number];
  const plate = k.a('yoke');
  for (const side of [-1, 1]) {
    const X = (v: number) => xs + side * v;
    const line = smooth([[X(sxs), s0y, s0z], [X(sxs + .18), s0y + (s1y - s0y) * .3, s0z + (s1z - s0z) * .3], [X((sxs + sx1) / 2 + .12), s0y + (s1y - s0y) * .65, s0z + (s1z - s0z) * .65], [X(sx1), s1y, s1z]], 16) as P3[];
    k.add(sweep(line, (i) => rrect(sh * (i === 0 || i === 15 ? .8 : i === 1 || i === 14 ? .95 : 1), .42, .16, 4), [0, 1, 0]), white, g, [0, 0, 0], .7);
    if (side < 0) { k.mark('armF', ...line[0]!); k.mark('armR', ...line[15]!); }
    const [pt, pw, ph, pd, py] = k.a('pod') as [number, number, number, number, number], p = line[Math.round(pt * 15)]!, pod = new T.Group();
    pod.position.set(p[0] + side * .25, p[1] + py, p[2]);
    pod.rotation.set(0, side * Math.PI / 2, 0);
    pod.rotateZ(side * k.n('podTurn'));
    g.add(pod);
    k.add(slab((i) => rrect(pw - 2 * i, ph - 2 * i, pw * .36 - i, 6), pd, pd * .42, .1, 5), white, pod, [0, 0, pd * .25]);
// A slot in the rear edge of the pod, where its corner rounds.
    const r = pw * .36, lean = .5, slot = k.add(slab((i) => rrect(.24 - 2 * i, .85 - 2 * i, .12 - i, 4), .05, .015, 0, 2), black, pod, [side * (pw / 2 - r + (r + .005) * Math.cos(lean)), -(ph / 2 - r) - (r + .005) * Math.sin(lean), pd * .3]);
    slot.rotation.set(0, side * Math.PI / 2, 0);
    slot.rotation.order = 'ZYX';
    slot.rotation.z = -side * lean;
    if (side < 0) k.mark('pod', p[0], p[1] + py, p[2]);
    // Yoke: one knitted piece that forks into the top band and the back band.
    const nodes = smooth(Array.from({ length: plate.length / 2 }, (_, i) => [plate[i * 2]!, plate[i * 2 + 1]!]), 60, true), [bx, by, bz] = k.a('yokeAt') as P3;
    const loop = (d: number, s: number): P3[] => nodes.map(([z, y]) => { const Z = bz + (z! - bz) * s, Y = by + (y! - by) * s; return [X(bx - k.n('yokeBend') * (Z - bz) ** 2 - k.n('yokeLean') * Math.max(0, Y - by) ** 2 + d), Y, Z]; });
    const yoke = rings([loop(-.17, .4), loop(-.17, .97), loop(-.1, 1), loop(.1, 1), loop(.17, .97), loop(.17, .4)]);
    const p3 = yoke.attributes.position!, uv = new Float32Array(p3.count * 2);
    for (let i = 0; i < p3.count; i++) { uv[i * 2] = p3.getZ(i) / .7; uv[i * 2 + 1] = p3.getY(i) / .7; }
    yoke.setAttribute('uv', new T.BufferAttribute(uv, 2));
    k.add(yoke, knit, g, [0, 0, 0], 0);
    // Fit dial outside on one side; pull tab and catch on both, inside.
    const [dz, dy, dr] = k.a('dial') as P3, turn = new T.Group();
    turn.position.set(X(bx + .1), dy, dz);
    turn.rotation.y = side * Math.PI / 2;
    g.add(turn);
    if (side < 0) {
      const teeth: P2[] = Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * 2 * Math.PI, r = dr * (i % 4 < 2 ? 1 : .965); return [r * Math.cos(a), r * Math.sin(a)]; });
      k.add(slab((i) => teeth.map(([x, y]) => [x * (1 - i / dr), y * (1 - i / dr)] as P2), .7, .12, .05, 3), look('#a9a8a5', { rough: .5, print: .93, tol: .8, graze: .25 }), turn, [0, 0, .3]);
      k.add(turned([[0, 0], [dr * .86, 0], [dr * .84, .05], [dr * .8, .07], [0, .07]], 40), look('#b9b8b5', { rough: .45, print: .93, tol: .8, graze: .25 }), turn, [0, 0, .64]);
      k.mark('dial', X(bx + .9), dy, dz);
      k.joint(turn, 'Turn the fit dial', (t) => { turn.rotation.z = t * Math.PI; }, false, 10);
    } else {
      k.add(slab((i) => rrect(2.0 - 2 * i, 2.3 - 2 * i, .6 - i, 5), .1, .04, 0, 3), alu, turn, [0, 0, .1]);
    }
    const [tz, ty] = k.a('tab') as P2, catcher = new T.Group();
    catcher.position.set(X(bx - .2), ty, tz);
    catcher.rotation.y = -side * Math.PI / 2;
    g.add(catcher);
    k.add(slab((i) => rrect(1.9 - 2 * i, 2.3 - 2 * i, .7 - i, 5), .16, .06, 0, 3), look('#9a9a99', { rough: .6, print: .93, tol: .8, graze: .25 }), catcher, [0, 0, .03]);
    k.add(slab((i) => rrect(.5 - 2 * i, 1.7 - 2 * i, .25 - i, 4), .12, .05, 0, 2), look('#a5a5a4', { rough: .5, print: .93, tol: .8, graze: .4 }), catcher, [side * .12, 0, .12]);
    k.add(box(.68, .98, .12, .08, .04), orange, catcher, [-side * .79, -.385, .16]);
    if (side > 0) k.mark('tab', X(bx - .35), ty - .1, tz - .95);
  }

  // Bands: a flat strap with soft ribs across it, threaded with an orange cord.
  const ribbed = (name: string, nodes: number[], width: (t: number) => number, lean: (t: number) => P3, out: (p: P3) => P3) => {
    const line = course(nodes, 3, 80) as P3[];
    k.mark(name + '0', ...line[0]!); k.mark(name + '1', ...line[40]!); k.mark(name + '2', ...line[79]!);
    const strip2 = (i: number): P2[] => rrect(width(i / 40) - .1, .16, .07, 1);
    const path = line.filter((_, i) => i % 2 === 0 || i === 79), last = path.length - 1, flat = sweep(path, strip2, (i) => lean(i / last));
    const n = strip2(0).length, uv = new Float32Array(flat.attributes.position!.count * 2);
    path.forEach((_, i) => strip2(i).forEach(([x], j) => { uv[(i * n + j) * 2] = x / .7; uv[(i * n + j) * 2 + 1] = i; }));
    flat.setAttribute('uv', new T.BufferAttribute(uv, 2));
    k.add(flat, knit, g, [0, 0, 0], 0);
    const cords: P3[][] = [[], []];
    // Each rib by its place along the band, its half width, and how much it slants.
    const ribs = k.a(name);
    for (let q = 0; q < ribs.length; q += 3) {
      const t = ribs[q]!, r = ribs[q + 1]!, slant = ribs[q + 2]!, f = t * 79, i = Math.floor(f), u = f - i, a = line[i]!, b = line[i + 1]!;
      const p: P3 = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], along = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      const w = new T.Vector3(...lean(t)); w.addScaledVector(along, -w.dot(along)).normalize();
      const o = new T.Vector3(...out(p)); o.addScaledVector(along, -o.dot(along)).addScaledVector(w, -o.dot(w)).normalize();
      const short = name === 'ribsBack' ? .28 : 0, long = width(t) - short, run = 79 * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      // Round ends: rows close together at the tips.
      const half = long / 2, rows = [0, .15, .5, 1].map((d) => -half + d * r), stops = [...rows, ...rows.map((v) => -v).reverse()];
      const size = stops.map((v) => { const d = (half - Math.abs(v)) / r; return d >= 1 ? 1 : Math.sqrt(Math.max(.02, 1 - (1 - d) ** 2)); });
      const spine = stops.map((v) => { const e = v / half, g2 = e * run * slant, d = v - short / 2; return [p[0] + w.x * d + o.x * .06 + along.x * g2, p[1] + w.y * d + o.y * .06 + along.y * g2, p[2] + w.z * d + o.z * .06 + along.z * g2]; });
      const roll = strap(spine, (j) => Array.from({ length: 8 }, (_, q2) => { const a2 = q2 / 4 * Math.PI, f2 = size[j]!; return [Math.cos(a2) * r * f2, Math.sin(a2) * r * 1.12 * f2] as P2; }), .55, along.toArray() as P3);
      // The fold between two ribs lies in shade: each rib darkens toward the strap.
      const at3 = roll.attributes.position!, shade = new Float32Array(at3.count * 3);
      for (let j = 0; j < at3.count; j++) {
        const high = (at3.getX(j) - p[0]) * o.x + (at3.getY(j) - p[1]) * o.y + (at3.getZ(j) - p[2]) * o.z - .06;
        shade.fill(high < -r * .5 ? .8 : .2 + .8 * T.MathUtils.smoothstep(high, -r * .1, r * .75), j * 3, j * 3 + 3);
      }
      roll.setAttribute('color', new T.BufferAttribute(shade, 3));
      k.add(roll, puff, g, [0, 0, 0], 0);
      for (const s of [0, 1]) cords[s]!.push([p[0] + w.x * ((s - .5) * (long - .7) - short / 2) + o.x * (r * .3), p[1] + w.y * ((s - .5) * (long - .7) - short / 2) + o.y * (r * .3), p[2] + w.z * ((s - .5) * (long - .7) - short / 2) + o.z * (r * .3)]);
    }
    for (const cord of cords) k.add(sweep(cord, () => [[.09, 0], [.045, .07], [-.045, .07], [-.09, 0], [-.045, -.07], [.045, -.07]], out(cord[0]!)), orange, g, [0, 0, 0], 0);
  };
  const [tw, tl, tc] = k.a('topBand') as P3, [rw, re, rl] = k.a('backBand') as P3;
  // Both bands are even arcs from side to side: how wide, how far, how round, and how much they lean.
  const arc = (put: (c: number, s: number) => P3) => Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * Math.PI; return put(-Math.cos(a), Math.sin(a)); }).flat();
  const pow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;
  // They start where the yoke ends, so nothing steps at the join.
  const [bx, by, bz] = k.a('yokeAt') as P3, fork = k.a('yoke'), reach = (z: number, y: number) => bx - k.n('yokeBend') * (z - bz) ** 2 - k.n('yokeLean') * Math.max(0, y - by) ** 2;
  const oz = (fork[0]! + fork[2]!) / 2 - .3, oy = (fork[1]! + fork[3]!) / 2 - .35, qz = (fork[12]! + fork[14]! + fork[16]!) / 3 + .3, qy = (fork[13]! + fork[17]!) / 2;
  const [oh, op, ot] = k.a('arch') as P3, [qd, qp, ql] = k.a('nape') as P3, ox = reach(oz, oy), qx = reach(qz, qy);
  ribbed('ribsOver', arc((c, s) => [xs + ox * pow(c, op), oy + oh * pow(s, op), oz + (ot - oz) * s]), (t) => tw + k.n('crown') * Math.sin(Math.PI * t) ** .8, (t) => [0, tl + tc * Math.sin(Math.PI * t), 1], (p) => [p[0] - xs, Math.max(.5, p[1] - oy), 0]);
  ribbed('ribsBack', arc((c, s) => [xs + qx * pow(c, qp), qy - qd * s, qz - ql * pow(s, qp)]), (t) => re + (rw - re) * Math.sin(Math.PI * t) ** .6, (t) => [0, 1, rl * Math.sin(Math.PI * t)], (p) => [p[0] - xs, 0, Math.min(-.5, p[2] - qz)]);
}
