/** Over-ear and on-ear headphones: two whole earcups with cushions, a padded band, sliders and the arm that holds each cup. */
import * as T from 'three';
import { cyl, look, rings, ringOf, rrect, slab, smooth, sweep, type Maker, type P2, type P3 } from './core';

export function headphones(k: Maker, c: Record<string, string>) {
  const g = k.group;
  g.userData.warp = 'all'; g.userData.skirt = Number(c.skirt ?? 3);
  const own = { print: Number(c.ink ?? .95), tol: Number(c.tol ?? .5), graze: Number(c.graze ?? .3) }, bare = { print: 0 };
  const shell = look(c.shell!, { rough: .5, ...own }), plate = look(c.plate ?? c.shell!, { rough: .45, ...own }), soft = look(c.pad!, { rough: Number(c.padRough ?? .62), ...bare }), padPrint = look(c.pad!, { rough: Number(c.padRough ?? .62), ...own, tol: 1.2 }), under = look(c.pad!, { rough: .7, ...own });
  const strap = look(c.band ?? c.shell!, { rough: .55, ...own }), slide = look(c.slide ?? c.band ?? c.shell!, { rough: .4, metal: Number(c.metal ?? 0), ...own }), dark = look(c.ear ?? '#0d0d0e', { rough: .9, ...bare }), mesh = look(c.cloth ?? '#17181a', { rough: .95, ...own });

  // Band: one arch, from one end round to the other. `wide` and `thick` go from the ends to the top.
  // `bow`: widest half-width, height where it is widest, top, squareness, how far the ends curl in, height of the ends.
  const [X, Yw, top, sq, curl, low] = k.a('bow') as [number, number, number, number, number, number], half: P2[] = [];
  for (let i = 0; i < 8; i++) half.push([X - curl * (1 - i / 8) ** 2, low + (Yw - low) * i / 8]);
  for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI / 2; half.push([X * Math.cos(a) ** (2 / sq), Yw + (top - Yw) * Math.sin(a) ** (2 / sq)]); }
  const arch = smooth([...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y])], 141) as P2[];
  const run = [0]; arch.forEach((p, i) => { if (i) run.push(run[i - 1]! + Math.hypot(p[0] - arch[i - 1]![0], p[1] - arch[i - 1]![1])); });
  const L = run[140]!, up = (i: number) => 1 - Math.abs(run[i]! / L * 2 - 1), lean = k.n('lean'), y0 = half[0]![1], sway = k.n('sway');
  const list = (name: string, u: number) => { const a = k.a(name), t = Math.min(.9999, Math.max(0, u)) * (a.length - 1), i = Math.floor(t), q = t - i, e = q * q * (3 - 2 * q); return a[i]! + (a[i + 1]! - a[i]!) * e; };
  const out = (i: number): P2 => { const a = arch[Math.max(0, i - 1)]!, b = arch[Math.min(140, i + 1)]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
  const at = (i: number, off = 0): P3 => { const [x, y] = arch[i]!, n = out(i); const dip = c.tuck ? k.a('tuck') as P2 : [0, 1] as P2, sink = dip[0] * Math.max(0, 1 - up(i) / dip[1]) ** 2; return [x + n[0] * off - Math.sign(x) * sink, y + n[1] * off, sway + lean * (y - y0)]; };
  const [more, over, ahead] = c.flare ? k.a('flare') as P3 : [0, 1, 0], wing = (u: number) => more * Math.max(0, 1 - u / over) ** 2.5, w = (u: number) => list('wide', u) + wing(u), t = (u: number) => list('thick', u), joint = k.n('joint'), crown = k.n('crown');
  const strip = (from: number, to: number, w: (u: number) => number, t: (u: number) => number, off: (u: number) => number, m: T.Material, bulge = 0, end = 0, belly = 0) => {
    for (const [a, b] of from > 0 ? [[from, to]] : [[from, to]]) {
      const idx = Array.from({ length: 141 }, (_, i) => i).filter((i) => up(i) >= a! - 1e-6 && up(i) <= b! + 1e-6);
      const groups = b! >= .999 ? [idx] : [idx.filter((i) => i <= 70), idx.filter((i) => i > 70)];
      for (const ids of groups) if (ids.length > 1) {
        k.add(sweep(ids.map((i) => at(i, off(up(i)))), (j) => {
          const u = up(ids[j]!), low = Math.min(run[ids[j]!]!, L - run[ids[j]!]!) - a! * L / 2, e = end ? Math.sqrt(Math.max(.03, 1 - Math.max(0, 1 - low / end) ** 2)) : 1, only = !c.flareAt || Number(c.flareAt) === Math.sign(arch[ids[j]!]![0]) ? 1 : 0, W = (w(u) - (1 - only) * wing(u)) * e, H = t(u);
          return rrect(W, H, Math.min(H * .48, W * .3), 4).map(([x, y]) => [x + ahead * wing(u) * only, y * (1 + belly * (1 - (2 * x / W) ** 2)) + bulge * (1 - (2 * x / W) ** 2)] as P2);
        }, [0, 0, 1]), m, g, [0, 0, 0], .7);
      }
    }
  };
  // The sweep's section points inward for this arch: a positive bulge fills toward the outside.
  strip(joint, 1, w, t, () => 0, strap, -crown, Number(c.sleeve ? 0 : .02));
  if (c.under) { const [from, share, deep, sink] = k.a('under') as [number, number, number, number]; strip(from, 1, (u) => w(u) * share, () => deep, (u) => -(t(u) / 2 + sink), under, .25 * deep, .35); }
  const arm = c.arm!;
  if (arm === 'rod') strip(joint - .014, joint + .03, (u) => w(u) * 1.03, (u) => t(u) * 1.03, () => 0, slide, -crown, 0);
  if (arm === 'flat') strip(0, joint + .012, (u) => w(u) * .985, (u) => t(u) * .86, () => 0, slide, -crown, Number(k.a('tip')[0]));
  else if (arm === 'hug') strip(0, joint + .012, (u) => w(u) * .97, (u) => t(u) * .8, () => 0, slide, -crown, 0);
  for (const s of [-1, 1]) {
    const find = (u: number) => { let b = 0; for (let i = s > 0 ? 0 : 140; s > 0 ? i <= 70 : i >= 70; i += s) if (up(i) <= u) b = i; return b; };
    const q = s > 0 ? 'A' : 'B';
    // marks along both edges of the band
    for (const [name, u] of [['0', .02], ['j', joint], ['4', .4], ['6', .6], ['8', .8], ['9', .999]] as const) { const p = at(find(u), 0); k.mark(`band${q}${name}f`, p[0], p[1], p[2] + w(u) / 2); k.mark(`band${q}${name}b`, p[0], p[1], p[2] - w(u) / 2); }
    { const p = at(s > 0 ? 0 : 140); k.mark(`tip${q}`, ...p); }
    // Cup: turned to its own angle, everything on it built outward along local z.
    const [cx, cy, cz] = k.a('cup') as P3, [tilt, toe, spin] = k.a(q === 'A' ? 'turnA' : 'turnB') as P3, hold = new T.Group(), cup = new T.Group();
    const own = c.lower ? k.a('lower') as P2 : [0, 0] as P2; // one cup slid further down its arm
    hold.position.set(s * cx, cy - (own[0] === s ? own[1] : 0), cz); hold.rotation.set(0, s * toe, s * tilt, 'YZX'); g.add(hold);
    cup.rotation.y = s * Math.PI / 2; hold.add(cup);
    const spinner = new T.Group(); spinner.rotation.z = s * spin; cup.add(spinner);
    const [W, H, pow] = k.a('oval') as P3, N = 88, fwd = -s;
    const oval = (f: number, z: number, dx = 0, dy = 0): P3[] => Array.from({ length: N }, (_, i) => { const a = i / N * 2 * Math.PI, C = Math.cos(a), S = Math.sin(a), h = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / pow); return [fwd * dx + W * f * h(C), dy + H * f * h(S), z]; });
    // `body`: rows of height, share of the outline, and how far the ring slides forward and up.
    const deep = k.n('deep'), slip = k.a('skew') as P2, stretch = (z: number) => z > 0 ? z * deep : z;
    // Everything further out slides toward `skew` (front, up), so the outer face can sit off centre.
    const chunk = (list: number[]) => Array.from({ length: list.length / 2 }, (_, i) => [stretch(list[i * 2]!), list[i * 2 + 1]!] as P2), rows = chunk(k.a('body')), cap = chunk(k.a('cap')), low = rows[0]![0], far = Math.max(...cap.map((r) => r[0]), ...rows.map((r) => r[0]));
    const ring = ([z, f]: P2) => { const q = Math.max(0, (z - low) / (far - low)) ** 1.4; return oval(f, z, slip[0] * q, slip[1] * q); };
    const body = (c.soft ? smooth(rows, 26) as P2[] : rows).map(ring);
    k.add(rings(body), shell, spinner, [0, 0, 0], .55);
    const lid = cap.map(ring);
    if (lid.length > 1) k.add(rings(lid), plate, spinner, [0, 0, 0], .5);
    // Cushion: a full roll round the ear opening, with cloth stretched over the driver.
    const [z0, fat, share, hole, lift] = k.a('ring') as [number, number, number, number, number], roll: P3[][] = [];
    for (let i = 0; i < 20; i++) {
      const a = i / 20 * 2 * Math.PI, mid = (share + hole) / 2, r = (share - hole) / 2, f = (v: number) => Math.sign(v) * Math.abs(v) ** .8;
      roll.push(oval(mid + r * f(Math.cos(a)), z0 - fat / 2 + fat / 2 * f(Math.sin(a)), 0, lift));
    }
    const pad = k.add(rings(roll, { loop: true }), c.pads || Number(c.nearPad ?? 0) === s ? padPrint : soft, spinner, [0, 0, 0], 0);
    // `pads`: the far cushion takes the photo too, mirrored along the stretch the near cup hides.
    if (c.pads && Number(c.nearPad ?? 0) !== s) pad.userData.hoop = N;
    k.add(rings([oval(hole * 1.15, z0 - fat * .35, 0, lift), oval(.001, z0 - fat * .3, 0, lift)], { cap: false }), mesh, spinner, [0, 0, 0], 0);
    k.add(rings([oval(hole * 1.15, z0 - fat * .3, 0, lift), oval(hole * 1.15, z0 - fat * .36, 0, lift), oval(.001, z0 - fat * .36, 0, lift)]), dark, spinner, [0, 0, 0], .5);
    for (const [name, a] of [['f', 0], ['n', 90], ['b', 180], ['s', 270]] as const) { const p = lid[Number(c.edge ?? lid.length - 2)]![Math.round((s > 0 ? 540 - a : a) / 360 * N) % N]!; k.mark(`cap${q}${name}`, p[0], p[1], p[2], spinner); }
    for (const [name, a] of [['f', 0], ['n', 90], ['b', 180], ['s', 270]] as const) { const p = oval(hole, z0 - fat * .55, 0, lift)[Math.round((s > 0 ? 540 - a : a) / 360 * N) % N]!; k.mark(`ear${q}${name}`, p[0], p[1], p[2], spinner); }

    if (arm === 'hug') {
      // The arm spreads over the cup's upper rim and ends on both sides of it.
      const [a0, a1, f, z, high, thick2] = k.a('hug') as [number, number, number, number, number, number], R = 25, path: P3[] = [];
      for (let i = 0; i < R; i++) { const a = a0 + (a1 - a0) * i / (R - 1), h = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / pow); path.push([-s * W * f * h(Math.cos(a)), H * f * h(Math.sin(a)), z]); }
      k.add(sweep(path, (i) => { const v = Math.min(i, R - 1 - i) / 5, e2 = Math.sqrt(Math.max(.05, 1 - Math.max(0, 1 - v) ** 2)); return rrect(high * e2, thick2, thick2 * .45, 4); }, [0, 0, 1]), slide, spinner, [0, 0, 0], .7); k.mark(`hug${q}`, ...path[0]!, spinner);
    } else if (arm === 'rod') {
      const [r, , gap, , drop] = k.a('rod') as [number, number, number, number, number];
      let [, len, , clasp] = k.a('rod') as [number, number, number, number, number];
      const a = at(find(joint)), n = at(find(Math.min(1, joint + .04))), d = new T.Vector3(a[0] - n[0], a[1] - n[1], a[2] - n[2]).normalize(), rod = new T.Group();
      // `into`: this side's arm runs straight into its cup, so nothing stands off it.
      if (Number(c.into ?? 0) === s) { hold.updateMatrix(); const goal = new T.Vector3(0, H * .72, -.1).applyMatrix4(hold.matrix).sub(new T.Vector3(...a)); len = goal.length(); d.copy(goal).normalize(); clasp = .5; }
      rod.position.set(...a); rod.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), d); g.add(rod);
      k.add(cyl(r, len, 40, .04), slide, rod, [0, 0, len / 2]);
      if (Number(c.into ?? 0) === s) k.add(new T.SphereGeometry(r * .995, 32, 20), slide, rod); // the bend, closed where the arm leaves its sleeve
      k.add(slab((i) => ringOf(r * 1.03 - i, 40), .1, .02), dark, rod, [0, 0, gap]);
      const end = new T.Group(); end.position.set(0, 0, len); rod.add(end);
      k.add(slab((i) => rrect(r * 2.1 - 2 * i, r * 1.9 - 2 * i, r * .7 - i, 8), clasp, .1, .05, 3), slide, end, [0, 0, clasp / 2 - drop]);
      k.mark(`rod${q}`, 0, 0, len + clasp - drop, rod); k.mark(`rodTop${q}`, 0, 0, .4, rod);
    }
    if (c.screws) for (const [u, z] of [[joint + .03, .3], [joint + .03, -.3], [.06, .28]] as const) { const p = at(find(u), -t(u) / 2 - .01), n = out(find(u)), b = k.add(cyl(.12, .05, 16, .01), dark, g, [p[0], p[1], p[2] + z * w(u)]); b.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(n[0], n[1], 0)); }
  }
}
