/** Laser rangefinders: an egg-shaped body with a cut outer shell, two lenses in front, eyepiece (and battery cap) behind. x runs from the lenses (0) to the eyepiece, y is up. */
import * as T from 'three';
import { look, rings, rrect, slab, turned, type Maker, type P2, type P3 } from './core';

/** Smooth curve through x, y pairs that never overshoots. */
function curve(p: number[], step = 2, at = 1) {
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < p.length; i += step) { xs.push(p[i]!); ys.push(p[i + at]!); }
  const n = xs.length, d = xs.slice(1).map((x, i) => (ys[i + 1]! - ys[i]!) / (x - xs[i]!));
  const m = xs.map((_, i) => i === 0 ? d[0] ?? 0 : i === n - 1 ? d[n - 2]! : d[i - 1]! * d[i]! <= 0 ? 0 : 2 * d[i - 1]! * d[i]! / (d[i - 1]! + d[i]!));
  return (x: number) => {
    if (n === 1 || x <= xs[0]!) return ys[0]!; if (x >= xs[n - 1]!) return ys[n - 1]!;
    let i = 0; while (x > xs[i + 1]!) i++;
    const h = xs[i + 1]! - xs[i]!, t = (x - xs[i]!) / h;
    return ys[i]! * (1 + 2 * t) * (1 - t) ** 2 + m[i]! * h * t * (1 - t) ** 2 + ys[i + 1]! * t * t * (3 - 2 * t) + m[i + 1]! * h * t * t * (t - 1);
  };
}

export function rangefinder(k: Maker, c: Record<string, string>) {
  const g = k.group; g.userData.warp = 'all'; g.userData.skirt = Number(c.skirt ?? 2);
  const own = { print: .95, tol: Number(c.tol ?? .3), graze: Number(c.graze ?? .2) }, bare = { print: 0 };
  const body = look(c.body!, { rough: .55, ...own, graze: Number(c.sideGraze ?? c.graze ?? .2) }), shell = look(c.shell!, { rough: .5, ...own, graze: Number(c.sideGraze ?? c.graze ?? .2) }), rim = look(c.rim ?? c.shell!, { rough: .4, metal: Number(c.rimMetal ?? 0), ...own, graze: Number(c.rimGraze ?? .12) }), plate = look(c.plate!, { rough: .55, ...own, graze: .1 });
  const ringed = look(c.ring!, { rough: .35, ...own, graze: .1 }), black = look('#0c0c0e', { rough: .6, ...own, graze: .1 }), glass = look(c.glass ?? '#0a0f0d', { rough: .06, coat: 1, ...own, graze: .1 }), rubber = look(c.rubber ?? c.body!, { rough: .75, ...own, graze: Number(c.eyeGraze ?? .12) }), dark = look('#08080a', { rough: .08, coat: 1, ...bare });
  const L = k.n('len'), lean = Number(k.f.lean ?? 0), top = curve(k.a('top')), line = curve(k.a('bot')), r1 = curve(k.a('wide'), 3, 1), r2 = curve(k.a('wide'), 3, 2), high = top(0);
  // `corner`: how far the lower rear corner is rounded, along and up.
  const [cx, cy] = (k.f.corner ?? [0, 0]) as P2, bot = (x: number) => line(x) + (cx && x > L - cx ? cy * (1 - Math.sqrt(Math.max(0, 1 - ((x - L + cx) / cx) ** 2))) : 0);
  // Cross-section: a large circle above, a smaller one below, joined by their tangents.
  const HALF = 26, LOW = 44;
  const cut = (x: number, grow = 0): P3[] => {
    const R = r1(x), S = Math.min(r2(x), R), y1 = top(x) - R, y2 = Math.min(y1 - (R - S), bot(x) + S), d = y1 - y2, f = d > 1e-6 ? Math.asin(Math.min(1, (R - S) / d)) : Math.PI / 2, a = R + grow, b = S + grow;
    const up: P2[] = Array.from({ length: 2 * HALF + 1 }, (_, i) => { const q = i / (2 * HALF) * Math.PI; return [a * Math.cos(q), y1 + a * Math.sin(q)]; });
    const path: P2[] = [];
    for (let i = 0; i <= 12; i++) { const q = -f * i / 12; path.push([a * Math.cos(q), y1 + a * Math.sin(q)]); }
    for (let i = 0; i <= 24; i++) { const q = -f - (Math.PI / 2 - f) * i / 24; path.push([b * Math.cos(q), y2 + b * Math.sin(q)]); }
    const sum = [0]; for (let i = 1; i < path.length; i++) sum.push(sum[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
    const low: P2[] = Array.from({ length: LOW }, (_, i) => { const s = sum.at(-1)! * (i + 1) / LOW; let j = 1; while (j < path.length - 1 && sum[j]! < s) j++; const u = (s - sum[j - 1]!) / Math.max(1e-9, sum[j]! - sum[j - 1]!); return [path[j - 1]![0] + (path[j]![0] - path[j - 1]![0]) * u, path[j - 1]![1] + (path[j]![1] - path[j - 1]![1]) * u]; });
    const all = [...up, ...low.map(([z, y]) => [-z, y] as P2), ...low.slice(0, -1).reverse()];
    return all.map(([z, y]) => tip([x, y, z]));
  };
  const tip = ([x, y, z]: P3): P3 => [x + lean * (high - y) * (1 - x / L), y, z];
  const [wall, edge] = k.a('skin') as P2, [rw, rd, ro] = k.a('rim') as P3, begin = rd + .1;

  // Body, its rear edge rounded; the shell lies on it, cut along its outline as seen from the side.
  const rows = Array.from({ length: 49 }, (_, i) => cut(begin + (L - edge - begin) * (1 - (1 - i / 48) ** 1.6)));
  for (const q of [.25, .5, .75, 1]) { const a = q * Math.PI / 2; rows.push(cut(L - edge + edge * Math.sin(a), -edge * (1 - Math.cos(a)))); }
  k.add(rings(rows), body, g, [0, 0, 0], .5);
  const flat = k.a('shell'), poly: P2[] = []; for (let i = 0; i < flat.length; i += 2) poly.push([flat[i]!, flat[i + 1]!]);
  const inside = ([x, y]: P3) => { let w = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i]!, [e, f] = poly[j]!; if (b > y !== f > y && x < (e - a) * (y - b) / (f - b) + a) w = !w; } return w; };
  const from = .12, last = c.tail ? L - edge : L - .03, grid = Array.from({ length: 161 }, (_, i) => cut(from + (last - from) * i / 160, wall)), n = grid[0]!.length;
  const ends = Array.from({ length: n }, (_, i) => { let s = 0; while (s < 160 && inside(grid[s + 1]![i]!)) s++; if (s === 160) return 160; let a = 0, b = 1; const p = grid[s]![i]!, q = grid[s + 1]![i]!; for (let r = 0; r < 12; r++) { const h = (a + b) / 2; if (inside([p[0] + (q[0] - p[0]) * h, p[1] + (q[1] - p[1]) * h, 0])) a = h; else b = h; } return s + a; });
  const pick = (list: P3[][], s: number, i: number): P3 => { const a = Math.min(159, Math.floor(s)), u = s - a, p = list[a]![i]!, q = list[a + 1]![i]!; return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u]; };
  const under = Array.from({ length: 161 }, (_, i) => cut(from + (last - from) * i / 160, -.03));
  const M = 40, skin = Array.from({ length: M + 1 }, (_, j) => Array.from({ length: n }, (_, i) => pick(grid, ends[i]! * j / M, i)));
  k.add(rings([...skin, Array.from({ length: n }, (_, i) => pick(under, ends[i]!, i))], { cap: false }), shell, g, [0, 0, 0], .6);
  // With look.tail the shell also closes the back below the eyepiece.
  if (c.tail) k.add(rings([0, .2, .4, .6, .8, 1].map((q) => { const a = q * Math.PI / 2, x = L - edge + (edge + .02) * Math.sin(a), out = cut(x, wall - (edge + wall) * (1 - Math.cos(a))), low = cut(x, -.04 - edge * (1 - Math.cos(a))); return out.map((p, i) => ends[i] === 160 ? p : low[i]!); })), shell, g, [0, 0, 0], .6);

  // Front: a rounded rim round a plate that lies a little deeper.
  const face = (x: number, q: number) => cut(0, wall - q).map(([a, y, z]) => [a + x, y, z] as P3);
  k.add(rings([face(from + .01, .0), ...[0, .25, .5, .75, 1].map((q) => { const a = q * Math.PI / 2; return face(ro * (1 - Math.sin(a)), ro * (1 - Math.cos(a))); }), face(0, rw - .05), face(.04, rw), face(rd + .03, rw + .02), face(rd + .06, .06)], { loop: true }), rim, g, [0, 0, 0], .7);
  k.add(rings([face(rd, rw - .02), face(rd + .06, rw - .02)].reverse()), plate, g, [0, 0, 0], .5);
  const front = (y: number) => { const o = new T.Group(); o.position.set(...tip([0, y, 0])); o.position.x += rd; o.rotation.set(0, -Math.PI / 2, 0); const tilt = new T.Group(); tilt.rotation.x = Math.atan(lean); o.add(tilt); g.add(o); return tilt; };
  for (const name of ['lensA', 'lensB']) {
    const [y, r, w, p] = k.a(name) as [number, number, number, number], o = front(y);
    k.add(turned([[r + w, -.05], [r + w, .004], [r + w * .85, p * .3], [r + w * .5, p * .75], [r + w * .2, p], [r + .005, p * .97], [r - .01, p * .75], [r - .04, .03]], 72), ringed, o, [0, 0, 0], .8);
    k.add(turned([[r, .02], [r - .005, p * .7], [r - .1, p * .55], [r * .84, .05], [r * .8, .03]], 72), black, o, [0, 0, 0], .7);
    k.add(turned([[r * .86, .02], ...[1, .8, .6, .4, .2, 0].map((q) => [r * .85 * q, .035 + Math.min(.05, p * .5) * (1 - q * q)] as P2)], 72), glass, o, [0, 0, 0], .9);
    k.mark(name, 0, 0, p, o); for (const [e, a, b] of [['r', 1, 0], ['l', -1, 0], ['t', 0, 1], ['b', 0, -1]] as const) k.mark(name + e, a * r, b * r, p * .8, o);
  }

  // Behind: turned parts on the same axis, listed as height, then radius and x pairs.
  const behind = (y: number) => { const o = new T.Group(); o.position.set(0, y, 0); o.rotation.y = Math.PI / 2; g.add(o); return o; };
  const pairs = (p: number[]) => { const o: P2[] = []; for (let i = 0; i < p.length; i += 2) o.push([p[i]!, p[i + 1]!]); return o; };
  if (k.f.collar) { const [y, ...p] = k.a('collar') as [number, ...number[]]; k.add(turned(pairs(p), 72), look(c.collar!, { rough: .35, metal: .2, ...own, graze: .1 }), behind(y), [0, 0, 0], .5); }
  // With look.follow the eyepiece carries the body's round top on: its sizes are then shares of that radius, its x counts from the body's end.
  const carry = (p: number[]) => c.follow ? p.map((v, i) => i === 0 ? top(L) - r1(L) : i % 2 ? v * r1(L) : v + L) : p;
  { const [y, first, ...rest] = carry([k.a('eye')[0]!, k.a('eye')[1]!, 0, ...k.a('eye').slice(2)]) as [number, number, ...number[]], hole = first, p = rest.slice(1), o = behind(y), q = pairs(p), z = q.at(-1)![1];
    k.add(turned([...q, [hole + .05, z], [hole, z - .05], [hole - .03, z - .22], [0, z - .24]], 80), rubber, o, [0, 0, 0], .6);
    k.add(turned([[hole - .03, z - .24], ...[1, .75, .5, .25, 0].map((u) => [(hole - .04) * u, z - .21 + .07 * (1 - u * u)] as P2)], 60), dark, o, [0, 0, 0], .9); k.mark('eye', 0, 0, z, o); }
  if (k.f.seam) { const [y, r, x] = carry(k.a('seam')) as P3; k.add(turned([[r - .02, x - .012], [r + .006, x - .012], [r + .006, x + .012], [r - .02, x + .012]], 80), black, behind(y), [0, 0, 0], .4); }
  if (k.f.cap) {
    const [y, ...p] = k.a('cap') as [number, ...number[]], o = behind(y), q = pairs(p), z = q.at(-1)![1], r = q.at(-1)![0], ribs = 40;
    k.add(rings(q.map(([a, b]) => Array.from({ length: ribs * 4 }, (_, i) => { const h = i / (ribs * 4) * 2 * Math.PI, s = a - (i % 4 < 2 ? 0 : .02); return [s * Math.cos(h), s * Math.sin(h), b] as P3; }))), rubber, o, [0, 0, 0], .5);
    k.add(slab((i) => rrect(r * 1.3 - 2 * i, .16 - 2 * i, .08 - i, 6), .05, .012, 0, 2), black, o, [0, 0, z + .01]);
  }
  // Buttons on top: x, length, width, height above the body.
  const keys = (k.f.keys ?? []) as number[], keyed = look(c.key ?? c.body!, { rough: .6, ...own });
  for (let i = 0; i < keys.length; i += 4) {
    const [x, l, w, h] = keys.slice(i, i + 4) as [number, number, number, number], q = Math.atan2(top(x + l / 2) - top(x - l / 2), l), m = k.add(slab((s) => rrect(l - 2 * s, w - 2 * s, w / 2 - s, 10), h + .3, Math.min(.06, h * .8), 0, 4), keyed, g, [x, top(x) + h / 2 - .15, 0], .6);
    k.mark('key' + i / 4, x, top(x) + h, 0); k.mark('key' + i / 4 + 'a', x - l / 2, top(x) + h, 0); k.mark('key' + i / 4 + 'b', x + l / 2, top(x) + h * .5, 0);
    m.rotation.set(-Math.PI / 2, 0, 0); if (Math.abs(q) > .001) m.rotateY(-q);
  }
  if (k.f.side) { const [x, y, w, h] = k.a('side') as [number, number, number, number], s = cut(x).filter((p) => p[2] > 0).reduce((b, p) => Math.abs(p[1] - y) < Math.abs(b[1] - y) ? p : b); k.add(slab((i) => rrect(w - 2 * i, h - 2 * i, w / 2 - i, 8), .1, .03, 0, 3), look(c.side ?? '#8d8e90', { rough: .5, ...own }), g, [x, y, s[2] - .01], .6); }
  // Points for the fit.
  const y1 = (x: number) => top(x) - r1(x), sm = (n: string, x: number, y: number, z: number) => k.mark(n, ...tip([x, y, z]));
  sm('fT', 0, top(0) + wall, 0); sm('fB', 0, bot(0) - wall, 0); sm('fR', 0, y1(0), r1(0) + wall); sm('fL', 0, y1(0), -r1(0) - wall);
  sm('fr', 0, bot(0) + r2(0), r2(0) + wall); sm('fl', 0, bot(0) + r2(0), -r2(0) - wall);
  const corner = poly[2] ?? [0, 0]; sm('ledge', corner[0], corner[1], r1(corner[0]) + wall); sm('ledgeEnd', last, (poly[3] ?? corner)[1], r1(last) + wall); sm('cutT', poly[1]![0], top(poly[1]![0]) + wall, 0);

}
