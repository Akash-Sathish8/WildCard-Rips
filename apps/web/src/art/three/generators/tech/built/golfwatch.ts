/** Round golf watches: case with lugs and a real back, buttons, and a two-piece strap closed by its buckle round an empty wrist. */
import * as T from 'three';
import { box, cyl, look, rings, rrect, slab, sweep, turned, type Maker, type P2, type P3 } from './core';
import { course, weave } from './cloth';

export function golfwatch(k: Maker, c: Record<string, string>) {
  const g = k.group;
  g.userData.warp = 'all'; g.userData.skirt = Number(c.skirt ?? 4);
  const own = { print: .93, tol: .45, graze: .3 }, bare = { print: 0 };
  const knit = c.knit ? weave(k, c.strap!, c.knit, c.strapLight ?? c.strap!, 4, .5) : undefined;
  const cloth = look(knit ? '#ffffff' : c.strap!, { rough: c.knit ? .95 : .75, map: knit, ...own });
  const metal = Number(c.metal ?? 0), body = look(c.body!, { metal, rough: .45, ...own, graze: .55 }), rim = look(c.bezel!, { metal: Number(c.shine ?? metal), rough: .35, ...own, graze: c.teeth ? .75 : .45 });
  const glass = look('#08090b', { rough: .08, coat: 1, print: .97, tol: .5, graze: .15 }), clasp = look(c.buckle!, { metal: .55, rough: .32, ...own }), dark = look('#0b0b0c', { rough: .7, ...bare });
  const R = k.n('r'), D = k.n('deep'), [fat, waist] = k.a('case') as P2, [gr, lip] = k.a('glass') as P2;

  // Case: one turned body, narrower toward the wrist; the bezel and the glass sit on it.
  const n = 96;
  k.add(turned([[0, -D], [waist * .9, -D], [waist, -D + .06], [(waist + fat) / 2 + .04, -D * .72], [fat, -D * .5], [fat, -D * .32], [R - .02, -.2], [R * .8, -.18], [0, -.18]], n), body, g, [0, 0, 0], .5);
  const teeth = Number(c.teeth ?? 0), ring = (r: number, z: number, cut = 0): P3[] => Array.from({ length: teeth ? teeth * 6 : n }, (_, i) => {
    const a = i / (teeth ? teeth * 6 : n) * 2 * Math.PI, q = r - (teeth && i % 6 < 2 ? cut : 0);
    return [q * Math.cos(a), q * Math.sin(a), z];
  });
  k.add(rings([ring(gr, -.24), ring(R - .04, -.24, .06), ring(R, -.19, .06), ring(R, -.05, .06), ring(R - .05, 0, .06), ring(gr + .04, lip), ring(gr, lip - .03)], { cap: false }), rim, g, [0, 0, 0], .5);
  k.add(turned([[0, -.2], [gr + .01, -.2], [gr + .01, lip - .05], [gr - .06, lip - .02], [0, lip - .015]], n), glass, g, [0, 0, 0], .5);
  if (c.line) k.add(turned([[R - .03, -.29], [R + .015, -.29], [R + .015, -.22], [R - .03, -.22]], n), look(c.line, { rough: .4, ...own }), g, [0, 0, 0], .5);
  for (const [name, a] of [['m12', 90], ['m3', 0], ['m6', 270], ['m9', 180]] as const) k.mark(name, R * Math.cos(a * Math.PI / 180), R * Math.sin(a * Math.PI / 180), -.03);

  // The back that lies on the wrist: a steel plate held by four screws; a domed sensor window or plain charging contacts.
  const back = new T.Group();
  back.position.set(0, 0, -D);
  back.rotation.y = Math.PI;
  g.add(back);
  const w = waist * .86;
  k.add(turned([[0, -.03], [w, -.03], [w, .03], [w - .05, .06], [0, .06]], 72), look(c.plate ?? '#2a2b2d', { rough: .5, metal: .25, ...bare }), back, [0, 0, 0], .5);
  k.add(turned([[w * .8, .05], [w * .8, .075], [w * .78, .075], [w * .78, .05]], 72), dark, back, [0, 0, 0], .5);
  if (c.sensor) {
    const s = w * .6, dome: P2[] = Array.from({ length: 9 }, (_, i) => [s * Math.cos(i / 8 * Math.PI / 2), .07 + .12 * Math.sin(i / 8 * Math.PI / 2)]);
    k.add(turned([[s + .05, .05], [s + .05, .09], ...dome], 64), look('#0c0d10', { rough: .06, coat: 1, ...bare }), back, [0, 0, 0], .7);
    const seat = (r: number) => .072 + .12 * Math.sqrt(1 - (r / s) ** 2);
    for (const [x, y, q] of [[0, 0, '#23402f'], [-.42, 0, '#2b2e33'], [.42, 0, '#2b2e33'], [0, .42, '#3a1f22'], [0, -.42, '#3a1f22']] as const) k.add(slab((i) => rrect(.24 - 2 * i, .24 - 2 * i, .07 - i, 5), .03, .006, 0, 1), look(q, { rough: .12, coat: 1, ...bare }), back, [x, y, seat(Math.hypot(x, y)) - .012]);
  } else k.add(slab((i) => rrect(1.0 - 2 * i, .42 - 2 * i, .2 - i, 8), .05, .015, 0, 2), dark, back, [0, -w * .32, .062]);
  for (let i = 0; i < 4; i++) k.add(cyl(.04, .03, 14, .008), look('#b79a5a', { metal: .7, rough: .3, ...bare }), back, c.sensor ? [(i - 1.5) * .17, -w * .7, .062] : [(i - 1.5) * .2, -w * .32, .085]);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, at: P3 = [w * .9 * Math.cos(a), w * .9 * Math.sin(a), .062];
    k.add(cyl(.085, .03, 20, .01), look('#8b8c8e', { metal: .7, rough: .35, ...bare }), back, at);
    k.add(box(.11, .022, .01, .004, .002), dark, back, [at[0], at[1], .079]).rotation.z = a;
  }

  // Lugs: two horns above and two below, with the strap's end between them.
  const [lx, lw, ly, lz, root] = k.a('lug') as [number, number, number, number, number], bandAt = k.a('band');
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    const side: P2[] = [[root * .5, -.3], [root, -.3], [ly - .3, -.34 + lz * .62], [ly - .05, -.4 + lz * .95], [ly, -.5 + lz], [ly - .02, -.72 + lz], [ly - .16, -.8 + lz], [root + .1, -D * .82], [root * .5, -D * .82]];
    // The wedge narrows a little toward its tip, and all its edges are eased.
    const inset = (q: number): P3[] => side.map(([y, z], i) => { const a = side[(i + 8) % 9]!, b = side[(i + 1) % 9]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [0, y - (b[1] - a[1]) / l * -q, z + (b[0] - a[0]) / l * -q]; });
    const slice = (x: number, q: number) => inset(q).map(([, y, z]) => [e * (lx + x * (1 - .3 * Math.max(0, (y - root) / (ly - root)))), s * y, z] as P3);
    k.add(rings([slice(-lw / 2, .05), slice(-lw / 2 + .04, 0), slice(lw / 2 - .07, 0), slice(lw / 2, .08)]), body, g, [0, 0, 0], .5);
  }
  const pin: P2 = [ly - .24, -.44 + lz * .72];

  // Strap: one line round the wrist, from the upper lugs to the lower ones.
  const path = k.a('loop'), th = k.n('thick');
  // It starts and ends on the bars between the lugs; easing the line keeps the bend even.
  let raw = course([...pin, ...path.slice(2, -2), -pin[0], pin[1]], 2, 240);
  for (let i = 0; i < 260; i++) raw = raw.map((q, j) => (j && j < 239 ? [(raw[j - 1]![0]! + q[0]! * 2 + raw[j + 1]![0]!) / 4, (raw[j - 1]![1]! + q[1]! * 2 + raw[j + 1]![1]!) / 4] : q));
  const long = [0];
  for (let i = 1; i < 240; i++) long.push(long[i - 1]! + Math.hypot(raw[i]![0]! - raw[i - 1]![0]!, raw[i]![1]! - raw[i - 1]![1]!));
  const L = long[239]!, my = raw.reduce((s, q) => s + q[0]!, 0) / 240, mz = raw.reduce((s, q) => s + q[1]!, 0) / 240;
  /** A point t of the way round, `off` outside the middle line; also the way out. */
  const on = (t: number, off = 0) => {
    const d = Math.min(1, Math.max(0, t)) * L; let i = 0;
    while (i < 238 && long[i + 1]! < d) i++;
    const u = (d - long[i]!) / (long[i + 1]! - long[i]! || 1), a = raw[i]!, b = raw[i + 1]!, a0 = raw[Math.max(0, i - 2)]!, b1 = raw[Math.min(239, i + 3)]!;
    const y = a[0]! + (b[0]! - a[0]!) * u, z = a[1]! + (b[1]! - a[1]!) * u, l = Math.hypot(b1[0]! - a0[0]!, b1[1]! - a0[1]!);
    let ny = (b1[1]! - a0[1]!) / l, nz = -(b1[0]! - a0[0]!) / l;
    if (ny * (y - my) + nz * (z - mz) < 0) { ny = -ny; nz = -nz; }
    return { y: y + ny * off, z: z + nz * off, ny, nz };
  };
  const [w0, w1] = bandAt as P2, wide = (t: number) => w1 + (w0 - w1) * Math.max(0, Math.abs(t - .5) * 2.4 - .2) ** 1.5;
  /** A length of strap: x from a to b (shares of the half width), t from t0 to t1. */
  const piece = (t0: number, t1: number, a: number, b: number, off: (t: number) => number, m = cloth, thick = th, steps = Math.max(1, Math.ceil((t1 - t0) * 90)), round = 0, extra = 0) => {
    const path: P3[] = [], q: P2[][] = [];
    for (let i = 0; i <= steps; i++) {
      const t = t0 + (t1 - t0) * i / steps, p = on(t, off(t)), end = round ? Math.min(1, Math.max(0, (round > 0 ? t1 - t : t - t0) * L / (wide(t) * .7))) : 1;
      const h = (wide(t) + extra) * (round ? Math.sqrt(Math.max(.04, 1 - (1 - end) ** 2)) : 1), x0 = a * h, x1 = b * h;
      path.push([0, p.y, p.z]);
      const e = Math.min(.055, thick * .4), A = a <= -1 ? e : .004, B = b >= 1 ? e : .004;
      q.push([[x1 - B, thick / 2], [x0 + A, thick / 2], [x0, thick / 2 - A], [x0, -thick / 2 + A], [x0 + A, -thick / 2], [x1 - B, -thick / 2], [x1, -thick / 2 + B], [x1, thick / 2 - B]]);
    }
    const s = sweep(path, (i) => q[i]!), uv = new Float32Array(s.attributes.position!.count * 2);
    path.forEach((_, i) => q[i]!.forEach(([x, y], j) => { uv[(i * 8 + j) * 2] = (x + y) / .5; uv[(i * 8 + j) * 2 + 1] = (t0 + (t1 - t0) * i / steps) * L / .5; }));
    s.setAttribute('uv', new T.BufferAttribute(uv, 2));
    return k.add(s, m, g, [0, 0, 0], .55);
  };
  for (const s of [-1, 1]) {
    k.add(cyl(th * .56, w0 * 2, 24, .03), cloth, g, [0, s * pin[0], pin[1]]).rotation.y = Math.PI / 2;
    k.add(cyl(.05, lx * 2 + lw * .3, 14, .01), look('#77787a', { metal: .7, rough: .3, ...bare }), g, [0, s * pin[0], pin[1]]).rotation.y = Math.PI / 2;
  }
  const seen = Number(c.side ?? 1), flat = () => 0, [tb, tail] = k.a('ends') as P2, [bh, bo] = k.a('buckle') as P2;
  if (c.knit) {
    // A hook-and-loop strap: threaded through the upper lugs' bar and laid back on itself.
    piece(0, 1, -1, 1, flat);
    piece(tail, tb, -.97, .97, () => th * 1.02, cloth, th, undefined, -1);
  } else {
    piece(0, tb, -1, 1, flat);
    // The free end leaves the buckle and lies on the outside, under the keepers.
    const over = (t: number) => th * 1.06 * T.MathUtils.smoothstep(tb + .035 - t, 0, .05);
    const [h0, h1, count, hx, hy] = k.a('holes') as [number, number, number, number, number], half = hy / L / 2, spots = Array.from({ length: count }, (_, i) => h0 + (h1 - h0) * i / Math.max(1, count - 1)).filter((t) => t - half > tail + .05);
    let from = tail;
    spots.forEach((t, i) => { piece(from, t - half, -1, 1, over, cloth, th * .97, undefined, i ? 0 : -1); piece(t - half, t + half, -1, -hx, over, cloth, th * .97, 2); piece(t - half, t + half, hx, 1, over, cloth, th * .97, 2); from = t + half; });
    piece(from, 1, -1, 1, over, cloth, th * .97);
    // Holes that stop inside the rubber have a dark floor; the others let the light through.
    if (c.blind && spots.length) piece(spots[0]! - half * 2, spots[spots.length - 1]! + half * 2, -hx - .06, hx + .06, over, look(c.blind, { rough: .8, ...bare }), th * .3);
    spots.forEach((t, i) => { const p = on(t, over(t) - th / 2); k.mark('h' + i, 0, p.y, p.z); if (i === spots.length - 1) k.mark('hL', 0, p.y, p.z); });
    k.a('keepers').forEach((t, i) => { const p = on(t, th * .8); k.mark('k' + i, seen * (wide(t) + .1), p.y, p.z); });
    for (const t of k.a('keepers')) {
      const kh = k.n('keep') / L / 2, o = th * 1.0, e = .1;
      piece(t - kh, t + kh, -1, 1, () => th * 1.55 + e / 2 - .01, cloth, e, 3, 0, e);
      piece(t - kh, t + kh, -1, 1, () => -th / 2 - e / 2 + .02, cloth, e * .7, 3, 0, e);
      for (const s of [-1, 1]) { const p = on(t, o / 2); const b2 = k.add(box(e, kh * 2 * L, th * 2.1 + e, .03, .02), cloth, g, [s * (wide(t) + e / 2 - .01), p.y, p.z]); b2.rotation.x = Math.atan2(p.nz, p.ny) - Math.PI / 2; b2.rotation.x = -Math.atan2(p.ny, p.nz); }
    }
    // Buckle: a frame round the free end, its bar in the short piece's loop, and the pin.
    const p = on(tb), frame = new T.Group(), W = wide(tb) + .17;
    frame.position.set(0, p.y + p.ny * bo, p.z + p.nz * bo);
    // Its free bar rests on the outside of the strap, so the frame can never sink into it.
    const rest = on(tb + bh * .93 / L, th * 1.56 + .11);
    frame.rotation.x = Math.atan2(rest.z - frame.position.z, rest.y - frame.position.y);
    const sleeve = on(tb, bo - .06), wrap = k.add(cyl(th * .6, wide(tb) * 2, 24, .03), cloth, g, [0, sleeve.y, sleeve.z]);
    wrap.rotation.y = Math.PI / 2;
    g.add(frame);
    const line = rrect(W * 2, bh, .22, 6).map(([x, y]) => [x, y + bh * .43, .1 * Math.cos(y / bh * Math.PI)] as P3), wire = Array.from({ length: 10 }, (_, i) => [.085 * Math.cos(i / 5 * Math.PI), .13 * Math.sin(i / 5 * Math.PI)] as P2);
    const h = k.add(sweep(line, () => wire, [0, 0, 1], true), clasp, frame, [0, 0, 0], .9);
    h.name = 'buckle';
    k.add(cyl(.075, W * 2, 16, .01), clasp, frame, [0, 0, -.06]).rotation.y = Math.PI / 2;
    k.add(sweep([[0, -.05, -.02], [0, bh * .4, .12], [0, bh * .92, .13]], () => rrect(.16, .06, .025, 3)), clasp, frame, [0, 0, 0], .8);
    k.mark('buckle', W + .06, -bh * .07, 0, frame); k.mark('buckleLow', W, bh * .93, 0, frame);
    k.mark('buckleFar', -W - .06, bh * .4, 0, frame);
  }
  const mid = (name: string, t: number, side: number, off: number) => { const p = on(t, off); k.mark(name, side * wide(t), p.y, p.z); };
  for (const t of [15, 25, 35, 50, 65, 75, 85]) for (const [q, s] of [['r', 1], ['l', -1]] as const) { mid(q + t, t / 100, s, th / 2); mid(q + 'i' + t, t / 100, s, -th / 2); }
  for (const [name, s] of [['r', 1], ['l', -1]] as const) { mid(name + '0', .03, s, th / 2); mid(name + '100', .97, s, th / 2); }

  // Buttons: [angle, reach, depth, radius, 0 round | 1 long].
  const list = k.a('knobs');
  for (let i = 0; i < list.length; i += 5) {
    const [deg, reach, z, r, kind] = list.slice(i, i + 5) as [number, number, number, number, number], a = deg * Math.PI / 180, spot = new T.Group();
    spot.position.set(fat * .93 * Math.cos(a), fat * .93 * Math.sin(a), z);
    spot.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(Math.cos(a), Math.sin(a), 0));
    g.add(spot);
    const push = new T.Group(); spot.add(push);
    const far = reach - fat * .93, paint2 = look(i === 0 && c.knob ? c.knob : c.button ?? c.body!, { metal: Number(c.buttonShine ?? metal), rough: .4, ...own });
    if (kind) k.add(slab((q) => rrect(r * 1.1 - 2 * q, r * 3.4 - 2 * q, r * .5 - q, 8), far + .2, .07, 0, 3), paint2, push, [0, 0, far / 2 - .1]);
    else {
      k.add(cyl(r * .72, far + .2, 28, .02), body, push, [0, 0, far / 2 - .13]);
      const gear = Array.from({ length: 72 }, (_, q) => { const b = q / 72 * 2 * Math.PI, f = r * (c.knob && !c.buttonShine && q % 4 >= 2 ? .95 : 1); return [f * Math.cos(b), f * Math.sin(b)] as P2; });
      k.add(slab((q) => gear.map(([x, y]) => [x * (1 - q / r), y * (1 - q / r)] as P2), Math.min(.22, far * .8 + .04), .05, .03, 2), paint2, push, [0, 0, far - Math.min(.22, far * .8 + .04) / 2]);
    }
    k.mark('knob' + i / 5, 0, 0, far, spot);
    k.joint(push, 'Press the button', (t) => { push.position.z = -.06 * t; }, true, 6);
  }
}
