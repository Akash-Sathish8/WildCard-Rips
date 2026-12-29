/** Watches with an upright rounded case: glass, bezel, a real back, and a strap closed round an empty wrist by a buckle or by its own loop. */
import * as T from 'three';
import { box, cyl, look, rings, rrect, slab, sweep, turned, type Maker, type P2, type P3 } from './core';
import { course } from './cloth';

export function rectwatch(k: Maker, c: Record<string, string>) {
  const g = k.group;
  g.userData.warp = 'all'; g.userData.skirt = Number(c.skirt ?? 3);
  const own = { print: .94, tol: Number(c.tol ?? .4), graze: Number(c.graze ?? .34) }, bare = { print: 0 };
  const cloth = look(c.strap!, { rough: .75, ...own }), metal = Number(c.metal ?? 0), body = look(c.body!, { metal, rough: .45, ...own }), rim = look(c.bezel ?? c.body!, { metal, rough: .35, ...own });
  const glass = look('#08090b', { rough: .08, coat: 1, print: .97, tol: .5, graze: .15 }), dark = look('#0b0b0c', { rough: .7, ...bare }), clasp = look(c.buckle ?? '#1b1c1e', { metal: .4, rough: .35, ...own });

  // Case: rounded upright rings from the wrist side to the glass.
  const [W, H, r, pow, D] = k.a('case') as [number, number, number, number, number], [gi, dome, foot] = k.a('glass') as P3;
  const at = (i: number, z: number, s = 1): P3[] => rrect(W - 2 * i, H - 2 * i, Math.max(.05, r - i * .9), 12, pow).map(([x, y]) => [x * s, y * s, z]);
  k.add(rings([at(foot + .12, -D), at(foot, -D + .05), at(foot * .45, -D * .72), at(foot * .1, -D * .5), at(0, -D * .36), at(0, -.16), at(.02, -.07), at(.07, -.015), at(.12, 0), at(gi - .02, 0), at(gi, -.03), at(gi + .02, -.1)]), body, g, [0, 0, 0], .5);
  if (c.ring) k.add(rings([at(.1, -.05), at(.085, .012), at(.13, .035), at(gi - .03, .03), at(gi, -.02)], { cap: false }), rim, g, [0, 0, 0], .5);
  k.add(rings([at(gi - .01, -.06), at(gi, .012), at(gi + .04, .035), ...[.93, .8, .6, .35, .002].map((s) => at(gi + .04, .035 + dome * (1 - s * s), s))], { cap: false }), glass, g, [0, 0, 0], .5);
  for (const [name, x, y] of [['m12', 0, 1], ['m3', 1, 0], ['m6', 0, -1], ['m9', -1, 0]] as const) { k.mark(name, x * W / 2, y * H / 2, -.05); k.mark(name + 'g', x * (W / 2 - gi), y * (H / 2 - gi), .01); }

  // The wrist side: a plate with a domed sensor window and charging contacts.
  const back = new T.Group(); back.position.z = -D; back.rotation.y = Math.PI; g.add(back);
  const pw = W - 2 * foot - .4, ph = H - 2 * foot - .4;
  k.add(slab((i) => rrect(pw - 2 * i, ph - 2 * i, r * .7 - i, 10, pow), .1, .04, 0, 3), look(c.plate ?? '#242527', { rough: .5, ...bare }), back, [0, 0, 0], .5);
  const s0 = Math.min(pw, ph) * .33, seat: P2[] = Array.from({ length: 9 }, (_, i) => [s0 * Math.cos(i / 8 * Math.PI / 2), .06 + .1 * Math.sin(i / 8 * Math.PI / 2)]);
  k.add(turned([[s0 + .05, .03], [s0 + .05, .07], ...seat], 56), look('#0c0d10', { rough: .06, coat: 1, ...bare }), back, [0, 0, 0], .7);
  for (let i = 0; i < 4; i++) k.add(cyl(.04, .03, 14, .008), look('#b79a5a', { metal: .7, rough: .3, ...bare }), back, [(i - 1.5) * .17, -ph * .41, .055]);

  let pin: P2 = k.f.lug ? [0, 0] : k.a('pin') as P2;
  if (k.f.lug) {
    // Lugs: two horns above and two below, with the strap's end between them.
    // Each is a flat tab with a round end, standing back from the case: place across, thickness, height, how far back, length up and down.
    const [lx, lw, ly, lz, lh] = k.a('lug') as [number, number, number, number, number];
    for (const s of [-1, 1]) for (const e of [-1, 1]) {
      const deep = -.35 - lz, tab = k.add(slab((i) => rrect(deep - 2 * i, lh - 2 * i, lh * .46 - i, 9), lw, .07, .07, 3), body, g, [e * lx, s * ly, (lz - .35) / 2]);
      tab.rotation.y = Math.PI / 2;
      k.mark('lug' + (s > 0 ? 'T' : 'B') + (e > 0 ? 'r' : 'l'), e * (lx + lw / 2), s * ly, lz);
    }
    pin = [ly, lz + lh * .5];
  }

  // Strap: one line round the wrist, from the top of the case to its foot.
  const th = k.n('thick'), path: number[] = [];
  // `hoop`: highest and lowest point, reach behind the glass, where the top and the foot turn over, and how full each half is.
  const [hi, lo, reach, zt, zb, pt, pb, ft = 2, fb = 2] = k.a('hoop') as [number, number, number, number, number, number, number, number?, number?], [py, pz] = pin, sn = (f: number, q: number) => Math.sin(f * Math.PI / 2) ** (2 / q), cs = (f: number, q: number) => Math.cos(f * Math.PI / 2) ** (2 / q);
  for (const f of [.33, .66]) path.push(py + (hi - py) * sn(f, ft), zt + (pz - zt) * cs(f, ft));
  const my0 = (hi + lo) / 2; for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI, C = Math.cos(a), S = Math.sin(a), up = C > 0, q = 2 / (up ? pt : pb), zc = up ? zt : zb; path.push(my0 + (hi - lo) / 2 * Math.sign(C) * Math.abs(C) ** q, zc + (-reach - zc) * Math.abs(S) ** q); }
  for (const f of [.66, .33]) path.push(-py + (lo + py) * sn(f, fb), zb + (pz - zb) * cs(f, fb));
  let raw = course([...pin, ...path, -pin[0], pin[1]], 2, 240);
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
  const [w0, w1] = k.a('band') as P2, plain = (t: number) => w1 + (w0 - w1) * Math.min(1, Math.max(0, Math.abs(t - .5) * 2.4 - .2)) ** 1.5;
  const eased = Number(c.eased ?? .055), flat = () => 0;
  /** A length of strap from t0 to t1. x from `a` to `b`: shares of the half width `wide`; `ends` rounds the start (-1) or the end (1). */
  const piece = (t0: number, t1: number, a: number | ((t: number) => number), b: number | ((t: number) => number), off: (t: number) => number, o: { m?: T.Material; thick?: number; round?: number; extra?: number; wide?: (t: number) => number; steps?: number } = {}) => {
    const thick = o.thick ?? th, wide = o.wide ?? plain, steps = o.steps ?? Math.max(2, Math.ceil((t1 - t0) * (k.fast ? 60 : 130))), line: P3[] = [], q: P2[][] = [], round = o.round ?? 0, get = (v: typeof a, t: number) => typeof v === 'number' ? v : v(t);
    for (let i = 0; i <= steps; i++) {
      const f = i / steps, t = t0 + (t1 - t0) * (round > 0 ? 1 - (1 - f) ** 1.5 : round < 0 ? f ** 1.5 : f), p = on(t, off(t)), end = round ? Math.min(1, Math.max(0, (round > 0 ? t1 - t : t - t0) * L / (wide(t) * .8))) : 1;
      const h = (wide(t) + (o.extra ?? 0)) * (round ? Math.sqrt(Math.max(.01, 1 - (1 - end) ** 2)) : 1), A0 = get(a, t), B0 = get(b, t), x0 = A0 * h, x1 = B0 * h, e = Math.min(eased, thick * .42, (x1 - x0) * .4), A = A0 <= -.999 || c.eased ? e : .004, B = B0 >= .999 || c.eased ? e : .004, d = .29;
      line.push([0, p.y, p.z]);
      q.push([[x1 - B, thick / 2], [x0 + A, thick / 2], [x0 + A * d, thick / 2 - A * d], [x0, thick / 2 - A], [x0, -thick / 2 + A], [x0 + A * d, -thick / 2 + A * d], [x0 + A, -thick / 2], [x1 - B, -thick / 2], [x1 - B * d, -thick / 2 + B * d], [x1, -thick / 2 + B], [x1, thick / 2 - B], [x1 - B * d, thick / 2 - B * d]]);
    }
    return k.add(sweep(line, (i) => q[i]!), o.m ?? cloth, g, [0, 0, 0], .6);
  };
  const S = T.MathUtils.smoothstep, seen = Number(c.side ?? 1);
  const mid = (name: string, t: number, x: number, off = 0) => { const p = on(t, off); k.mark(name, x, p.y, p.z); };

  if (c.clasp === 'loop') {
    // The upper strap ends in a wide loop. The lower one goes out through it, back in through a second opening, and lies inside.
    const [a, b, cc, d, bar] = k.a('slots') as [number, number, number, number, number], end = d + bar, [w2, w3, w4, rail, wb, corner] = k.a('waist') as [number, number, number, number, number, number], tip = k.n('tip'), [tw, hole] = k.a('tongue') as P2;
    const bump = (t: number, m: number, w: number) => Math.exp(-(((t - m) / w) ** 2)), upper = (t: number) => {
      const m = (a + b) / 2, base = plain(t) * (1 - S(t, a - .05, b)) + w3 * S(t, a - .05, b), e = Math.min(1, Math.max(0, (end - t) * L / corner));
      return (base + (w2 - base) * bump(t, m, wb) + (w4 - w3) * S(t, b + .02, cc + .02)) * (t > d - .02 && e < 1 ? .35 + .65 * Math.sqrt(Math.max(0, 1 - (1 - e) ** 2.4)) : 1);
    };
    const lower = (t: number) => tw + (plain(t) - tw) * S(t, d, 1), side = (t: number) => Math.min(upper(t) - .1, Math.max(upper(t) - rail, tw - .02)) / upper(t);
    const lift = (t: number) => th * 1.02 * S(t, cc - .01, d);
    piece(0, a, -1, 1, flat, { wide: upper });
    for (const s of [-1, 1]) for (const [p, q] of [[a, b], [cc, d]] as const) piece(p - .004, q + .004, s < 0 ? -1 : side, s < 0 ? (t) => -side(t) : 1, lift, { wide: upper, steps: 14 });
    piece(b, cc, -1, 1, lift, { wide: upper }); piece(d, end, -1, 1, lift, { wide: upper, steps: 26 });
    // Lower strap: under the loop's end, outside between the openings, then inside.
    const q = (t: number) => -th * 1.03 * (1 - S(t, b - .035, b + .025)) + th * 1.03 * S(t, b - .035, b + .025) * (1 - S(t, cc - .025, cc + .04));
    const [h0, h1, count, hx, hy] = k.a('holes') as [number, number, number, number, number], half = hy / L / 2, spots = Array.from({ length: count }, (_, i) => h0 + (h1 - h0) * i / Math.max(1, count - 1));
    let from = tip;
    const inner = (x: number) => (t: number) => x / lower(t);
    spots.forEach((t, i) => { piece(from, t - half, -1, 1, q, { wide: lower, round: i ? 0 : -1 }); piece(t - half, t + half, -1, inner(-hx), q, { wide: lower, steps: 2 }); piece(t - half, t + half, inner(hx), 1, q, { wide: lower, steps: 2 }); from = t + half; mid('h' + i, t, 0, q(t) - th / 2); });
    piece(from, 1, -1, 1, q, { wide: lower });
    // The peg that sits in one of the holes.
    const t = k.n('peg'), p = on(t, -th / 2 - .03), peg = k.add(slab((i) => rrect(hole - 2 * i, .34 - 2 * i, .15 - i, 8), .1, .035, 0, 3), look(c.peg ?? '#a9aaac', { metal: .5, rough: .35, ...own }), g, [0, p.y, p.z]);
    peg.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(1, 0, 0), new T.Vector3(0, p.nz, -p.ny), new T.Vector3(0, -p.ny, -p.nz)));
    mid('peg', t, 0, -th / 2 - .06); mid('tip', tip, 0, q(tip)); mid('slotR', b, upper(b) - rail, -th / 2); mid('slotL', b, -upper(b) + rail, -th / 2);
    for (const [n, u] of [['A', (a + b) / 2], ['N', (b + cc) / 2], ['C', (cc + d) / 2], ['E', end]] as const) { mid(n + 'r', u, upper(u), lift(u)); mid(n + 'l', u, -upper(u), lift(u)); }
    mid('tR', a - .06, tw, -th); mid('tL', a - .06, -tw, -th);
  } else {
    const [tb, tail] = k.a('ends') as P2, [bh, bo, wire0 = .085] = k.a('buckle') as [number, number, number?];
    piece(0, tb, -1, 1, flat);
    // The free end leaves the buckle and lies on the outside, under the keepers.
    const over = (t: number) => th * 1.06 * S(tb + .035 - t, 0, .05);
    const [h0, h1, count, hx, hy] = k.a('holes') as [number, number, number, number, number], half = hy / L / 2, spots = Array.from({ length: count }, (_, i) => h0 + (h1 - h0) * i / Math.max(1, count - 1)).filter((t) => t - half > tail + .05), thin = { thick: th * .97 };
    let from = tail;
    spots.forEach((t, i) => { piece(from, t - half, -1, 1, over, { ...thin, round: i ? 0 : -1 }); piece(t - half, t + half, -1, -hx, over, { ...thin, steps: 2 }); piece(t - half, t + half, hx, 1, over, { ...thin, steps: 2 }); from = t + half; });
    piece(from, 1, -1, 1, over, thin);
    spots.forEach((t, i) => { mid('h' + i, t, 0, over(t) - th / 2); if (i === spots.length - 1) mid('hL', t, 0, over(t) - th / 2); });
    k.a('keepers').forEach((t, i) => { mid('k' + i, t, seen * (plain(t) + .1), th * .8); const kh = k.n('keep') / L / 2, e = .1;
      piece(t - kh, t + kh, -1, 1, () => th * 1.55 + e / 2 - .01, { thick: e, steps: 3, extra: e }); piece(t - kh, t + kh, -1, 1, () => -th / 2 - e / 2 + .02, { thick: e * .7, steps: 3, extra: e });
      for (const s of [-1, 1]) { const p = on(t, th / 2); k.add(box(e, kh * 2 * L, th * 2.1 + e, .03, .02), cloth, g, [s * (plain(t) + e / 2 - .01), p.y, p.z]).rotation.x = -Math.atan2(p.ny, p.nz); } });
    // Buckle: a frame round the free end, its bar in the short piece's loop, and the pin.
    const p = on(tb), frame = new T.Group(), F = plain(tb) + .17;
    frame.position.set(0, p.y + p.ny * bo, p.z + p.nz * bo);
    const rest = on(tb + bh * .93 / L, th * 1.56 + .11); frame.rotation.x = Math.atan2(rest.z - frame.position.z, rest.y - frame.position.y);
    const sleeve = on(tb, bo - .06); k.add(cyl(th * .6, plain(tb) * 2, 24, .03), cloth, g, [0, sleeve.y, sleeve.z]).rotation.y = Math.PI / 2;
    g.add(frame);
    const line = rrect(F * 2, bh, .22, 6).map(([x, y]) => [x, y + bh * .43, .1 * Math.cos(y / bh * Math.PI)] as P3), wire = Array.from({ length: 10 }, (_, i) => [wire0 * Math.cos(i / 5 * Math.PI), wire0 * 1.5 * Math.sin(i / 5 * Math.PI)] as P2);
    k.add(sweep(line, () => wire, [0, 0, 1], true), clasp, frame, [0, 0, 0], .9);
    k.add(cyl(.075, F * 2, 16, .01), clasp, frame, [0, 0, -.06]).rotation.y = Math.PI / 2;
    k.add(sweep([[0, -.05, -.02], [0, bh * .4, .12], [0, bh * .92, .13]], () => rrect(.16, .06, .025, 3)), clasp, frame, [0, 0, 0], .8);
    k.mark('buckle', F + .06, -bh * .07, 0, frame); k.mark('buckleLow', F, bh * .93, 0, frame); k.mark('buckleFar', -F - .06, bh * .4, 0, frame);
    // Raised ribs across the strap next to the case.
    const ribs = k.f.ribs ? k.a('ribs') : []; for (let i = 0; i < ribs.length; i++) piece(ribs[i]! - .012, ribs[i]! + .012, -.93, .93, () => th / 2 + (ribs[i]! > .5 ? th * 1.06 * 0 : 0), { thick: .09, steps: 3 });
  }
  for (const t of [10, 15, 20, 25, 30, 35, 40, 50, 60, 65, 70, 75, 80, 85, 90]) for (const [q, s] of [['r', 1], ['l', -1]] as const) { mid(q + t, t / 100, s * plain(t / 100), th / 2); mid(q + 'i' + t, t / 100, s * plain(t / 100), -th / 2); }

  // Side buttons: [side, y, z, length, width, height above the case].
  const list = k.a('knobs');
  for (let i = 0; i < list.length; i += 6) {
    const [s, y, z, l, w, up] = list.slice(i, i + 6) as [number, number, number, number, number, number], spot = new T.Group(), push = new T.Group();
    spot.position.set(s * (W / 2 - .03), y, z); spot.rotation.y = s * Math.PI / 2; g.add(spot); spot.add(push);
    k.add(slab((q) => rrect(w + .1 - 2 * q, l + .1 - 2 * q, (w + .1) / 2 - q, 8), .06, .02, 0, 2), dark, spot, [0, 0, .012], .5);
    k.add(slab((q) => rrect(w - 2 * q, l - 2 * q, w / 2 - q, 8), up + .1, .05, 0, 3), look(c.button ?? c.body!, { metal: Number(c.buttonShine ?? metal), rough: .35, ...own }), push, [0, 0, up / 2 - .02], .5);
    k.mark('b' + i / 6 + 't', 0, l / 2, up, push); k.mark('b' + i / 6 + 'b', 0, -l / 2, up, push);
    k.joint(push, 'Press the button', (t) => { push.position.z = -.05 * t; }, true, 6);
  }
}
