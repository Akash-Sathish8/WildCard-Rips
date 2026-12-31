/**
 * Fifty-one games. Every scene is our own, told by a setting, its objects and its vehicles:
 * no characters, no creatures, no cover art, no lettering. Low shapes throughout, so whole towns stay light.
 */
import * as T from 'three';
import { blob, cut, FACE, game as cased, hull, ring, rounded, star, tube, turn } from '../kit.mjs';

const RAD = Math.PI / 180;
const FLAT = [-90, 0, 0], SIDE = [0, 90, 0];
const glow = { f: 'glow' }, metal = { f: 'metal' }, gloss = { f: 'gloss' }, soft = { f: 'soft' }, clear = { f: 'clear' };
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const least = Math.min;

const flip = ({ m: _m, ...q }) => ({
  ...q, at: [-(q.at?.[0] ?? 0), q.at?.[1] ?? 0, q.at?.[2] ?? 0], ...(q.r ? { r: [q.r[0], -q.r[1], -q.r[2]] } : {}),
  ...(q.s === 'tube' ? { p: q.p.map(([x, y, z]) => [-x, y, z]) } : q.s === 'cut' ? { p: q.p.map(([x, y]) => [-x, y]).reverse(), ...(q.h ? { h: q.h.map((l) => l.map(([x, y]) => [-x, y])) } : {}) } : q.s === 'hull' ? { p: q.p.map(([z, a, f, u, n, x = 0]) => [z, a, f, u, n, -x]) } : {}),
});
/** Turns, scales and moves a group as one, mirrored and turned parts included. */
const put = (parts, at = [0, 0, 0], turnBy = 0, size = 1) => {
  const way = new T.Quaternion().setFromEuler(new T.Euler(...(Array.isArray(turnBy) ? turnBy : [0, turnBy, 0]).map((d) => d * RAD)));
  const z = (a) => a.map((v) => v * size);
  return parts.flat(Infinity).filter(Boolean).flatMap((q) => { const { m, ...one } = q; return m ? [one, flip(q)] : [one]; }).map((q) => {
    const v = new T.Vector3(...(q.at ?? [0, 0, 0])).multiplyScalar(size).applyQuaternion(way).add(new T.Vector3(...at));
    const e = new T.Euler().setFromQuaternion(way.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(...(q.r ?? [0, 0, 0]).map((d) => d * RAD)))));
    const o = { ...q, at: v.toArray(), r: [e.x, e.y, e.z].map((a) => a / RAD) };
    switch (q.s) {
      case 'tube': return { ...o, p: q.p.map(z), t: z(q.t) };
      case 'cut': return { ...o, p: q.p.map(z), d: q.d * size, e: (q.e ?? 0.01) * size, ...(q.h ? { h: q.h.map((l) => l.map(z)) } : {}) };
      case 'hull': return { ...o, p: q.p.map(([l, a, f, u, n, x = 0]) => [l * size, a * size, f * size, u * size, n, x * size]) };
      case 'turn': return { ...o, p: q.p.map(z) };
      case 'blob': return { ...o, p: [...z(q.p.slice(0, 3)), ...q.p.slice(3)] };
      default: return { ...o, p: [q.p[0] * size, q.p[1] * size, ...q.p.slice(2)] };
    }
  });
};

// Light shapes. A y given to b, cy and k is where the shape stands; to all others it is the middle.
const ngon = (r, n = 18) => many(n, (i) => [r * Math.cos((i * 2 * Math.PI) / n), r * Math.sin((i * 2 * Math.PI) / n)]);
const p = (points, d, c, x, y, z, o) => cut(points, d, c, [x, y, z], { e: least(0.008, d * 0.25), f: 'matte', ...o });
const b = (w, h, d, c, x, y, z, o) => p([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], d, c, x, y + h / 2, z, { e: least(0.01, w * 0.2, h * 0.2, d * 0.2), ...o });
const round = (r, l, c, at, way, { n = 18, ...o } = {}) => cut(ngon(r, n), l, c, at, { r: way, e: least(0.008, r * 0.2, l * 0.2), f: 'matte', ...o });
const cy = (r, h, c, x, y, z, o) => round(r, h, c, [x, y + h / 2, z], FLAT, o);
const cx = (r, l, c, x, y, z, o) => round(r, l, c, [x, y, z], SIDE, o);
const cz = (r, l, c, x, y, z, o) => round(r, l, c, [x, y, z], [0, 0, 0], o);
/** Narrows from r to q over its height. */
const k = (r, q, h, c, x, y, z, o) => turn(q > 0.003 ? [[0, 0], [r - 0.002, 0], [r, 0.003], [q, h - 0.003], [q - 0.002, h], [0, h]] : [[0, 0], [r - 0.002, 0], [r, 0.003], [0, h]], c, [x, y, z], { f: 'matte', ...o });
const s = (r, c, x, y, z, { ky = 1, ...o } = {}) => { const n = r < 0.035 ? 6 : r < 0.1 ? 9 : 12; return turn(many(n + 1, (i) => { const a = ((i / n) * 180 - 90) * RAD; return [i % n ? r * Math.cos(a) : 0, r * ky * Math.sin(a)]; }), c, [x, y, z], { f: 'matte', ...o }); };
const dome = (r, c, x, y, z, { ky = 1, ...o } = {}) => turn([[0, 0], ...many(9, (i) => { const a = (i / 8) * 90 * RAD; return [i < 8 ? r * Math.cos(a) : 0, r * ky * Math.sin(a)]; })], c, [x, y, z], { f: 'matte', ...o });
const t = (points, a, z, c, o) => tube(points, [a, z], c, { open: 1, f: 'matte', ...o });
/** A tube with closed ends. */
const tc = (points, a, z, c, o) => tube(points, [a, z], c, { f: 'matte', ...o });
const rod = (a, z, r, c, o) => {
  const [u, v] = [new T.Vector3(...a), new T.Vector3(...z)], d = v.clone().sub(u);
  const e = new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), d.clone().normalize()));
  return round(r, d.length(), c, u.add(v).multiplyScalar(0.5).toArray(), [e.x, e.y, e.z].map((q) => q / RAD), { n: 12, ...o });
};
const lie = (r, w, c, x, y, z, o) => ring([r, w], c, [x, y, z], { r: FACE, f: 'matte', ...o });
const stand = (r, w, c, x, y, z, o) => ring([r, w], c, [x, y, z], { f: 'matte', ...o });
const slab = (w, d, h, c, { rr = 0.1, y = 0, x = 0, z = 0.06, ...o } = {}) => cut(rounded([[-w / 2, -d / 2, rr], [w / 2, -d / 2, rr], [w / 2, d / 2, rr], [-w / 2, d / 2, rr]]), h, c, [x, y + h / 2, z], { r: FLAT, e: least(0.02, h * 0.3), f: 'matte', ...o });
/** An uneven island: its outline is a wavering oval. */
const isle = (w, d, h, c, { seed = 1, y = 0, x = 0, z = 0.06, ...o } = {}) => cut(many(16, (i) => { const a = (i * 22.5) * RAD, q = 1 - 0.09 * (0.5 + 0.5 * Math.sin(i * 2.3 * seed + seed)); return [(w / 2) * q * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.8, (d / 2) * q * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.8]; }), h, c, [x, y + h / 2, z], { r: FLAT, o: 1, e: least(0.035, h * 0.4), f: 'matte', ...o });
const rock = (x, y, z, r, c = '77746f', i = 1) => cut(many(8, (n) => { const q = r * (0.82 + 0.18 * Math.sin(n * 2.7 + i * 1.9)); return [q * Math.cos(n * 0.785), q * 0.8 * Math.sin(n * 0.785)]; }), r * 1.5, c, [x, y + r * 0.35, z], { e: r * 0.42, r: [i * 7 % 20, i * 53, i * 5 % 14], f: 'matte' });
const flame = (x, y, z, q = 1, a = 'ff7a2e', c = 'ffd65c') => [
  turn([[0, 0], [0.05 * q, 0.012 * q], [0.062 * q, 0.05 * q], [0.045 * q, 0.11 * q], [0.016 * q, 0.18 * q], [0, 0.23 * q]], a, [x, y, z], glow),
  turn([[0, 0], [0.036 * q, 0.01 * q], [0.042 * q, 0.035 * q], [0.024 * q, 0.085 * q], [0, 0.14 * q]], c, [x + 0.006 * q, y + 0.004, z + 0.03 * q], glow),
];
const gem = (x, y, z, r, h, c, lean = [0, 0, 0], o = glow) => put([turn([[0, 0], [r * 0.75, 0], [r, h * 0.66], [0, h]], c, [0, 0, 0], o)], [x, y, z], lean);
const tuft = (x, y, z, c = '5da545', q = 1) => [-1, 0, 1].map((i) => rod([x + i * 0.012 * q, y - 0.01, z], [x + i * 0.045 * q, y + (0.085 - Math.abs(i) * 0.02) * q, z + 0.01], 0.009 * q, c));
const pine = (x, y, z, h, c = '2f7a50', snow) => [k(h * 0.06, h * 0.045, h * 0.25, '6b4a35', x, y, z), ...many(3, (i) => [k(h * (0.26 - i * 0.06), h * 0.03, h * 0.36, c, x, y + h * (0.17 + i * 0.22), z), snow && k(h * (0.2 - i * 0.05), h * 0.02, h * 0.3, 'f2f7fb', x, y + h * (0.245 + i * 0.22), z)])];
const tree = (x, y, z, h, c = '55a549', d = '418f42', bark = '7d5539') => [t([[x, y - 0.01, z], [x + h * 0.03, y + h * 0.3, z], [x, y + h * 0.6, z]], h * 0.07, h * 0.045, bark), s(h * 0.26, c, x, y + h * 0.74, z, { ky: 0.92 }), s(h * 0.2, d, x - h * 0.2, y + h * 0.6, z + h * 0.05), s(h * 0.19, d, x + h * 0.21, y + h * 0.62, z), s(h * 0.17, c, x + h * 0.04, y + h * 0.58, z + h * 0.17)];
const palm = (x, y, z, h, lean = 0.08, c = '45a552') => [
  t([[x, y - 0.01, z], [x + lean * 0.3, y + h * 0.45, z], [x + lean, y + h, z]], h * 0.05, h * 0.032, 'a87f52'),
  ...many(8, (i) => { const a = i * 0.785 + 0.3, u = Math.cos(a), v = Math.sin(a), l = h * 0.42; return t([[x + lean, y + h, z], [x + lean + u * l * 0.5, y + h * 1.09, z + v * l * 0.5], [x + lean + u * l, y + h * 0.88, z + v * l]], h * 0.045, 0.004, i % 2 ? c : '61bd5e'); }),
  s(h * 0.035, '7a4e2a', x + lean + 0.02, y + h * 0.96, z + h * 0.04), s(h * 0.035, '7a4e2a', x + lean - 0.03, y + h * 0.96, z + h * 0.02),
];
const wheel = (x, y, z, r, w = 0.06, rim = 'c9ccd2', o = { m: 1 }) => [cx(r, w, '2b2d33', x, y, z, { n: 22, ...o, f: 'rubber' }), cx(r * 0.62, w + 0.01, rim, x, y, z, { ...o, f: 'metal' }), cx(r * 0.22, w + 0.022, '4a4d55', x, y, z, { n: 10, ...o })];
const crate = (x, y, z, a, c = 'b98a52', d = '8d6437', ry = 0) => put([b(a, a, a, c, 0, 0, 0), ...[-1, 1].map((v) => b(a * 1.05, a * 0.14, a * 1.05, d, 0, v < 0 ? -0.001 : a * 0.87, 0)), b(a * 0.13, a, a * 1.04, d, a * 0.44, 0, 0, { m: 1 })], [x, y, z], ry);
const barrel = (x, y, z, r, h, c = '9a6538', hoop = '4d4a48') => [turn([[0, 0], [r * 0.82, 0], [r * 0.84, 0.003], [r, h * 0.35], [r, h * 0.65], [r * 0.84, h - 0.003], [r * 0.82, h], [0, h]], c, [x, y, z], { f: 'matte' }), ...[0.2, 0.74].map((v) => cy(r * 0.99, h * 0.07, hoop, x, y + h * v, z, metal))];
const chest = (x, y, z, q = 1, ry = 0) => put([b(0.2, 0.09, 0.13, '9a5f34', 0, 0, 0), p([[-0.065, 0], [0.065, 0], [0.055, 0.045], [0, 0.065], [-0.055, 0.045]], 0.2, 'ab6d3d', 0, 0.092, 0, { r: SIDE }), ...[-0.075, 0.075].map((v) => p([[-0.069, -0.092], [0.069, -0.092], [0.069, 0], [0.058, 0.049], [0, 0.07], [-0.058, 0.049], [-0.069, 0]], 0.022, 'e0b24c', v, 0.092, 0, { r: SIDE, ...metal })), b(0.04, 0.05, 0.02, 'e0b24c', 0, 0.065, 0.066, metal)], [x, y, z], ry, q);
/** Windows on all four walls of a box that stands at 0, 0, 0; every so many are lit. */
const panes = (w, d, y0, h, cols, rows, { lit = 'ffd98a', dark = '39465c', every = 3, side = 1, ww = 0.55, hh = 0.55 } = {}) => many(rows, (r) => {
  const y = y0 + (h / rows) * (r + (1 - hh) / 2), high = (h / rows) * hh, deep = Math.max(1, Math.round((cols * d) / w));
  const look = (i) => ((i * 5 + r * 3) % every ? [dark, { e: 0.001, ...gloss }] : [lit, { e: 0.001, ...glow }]);
  return [
    ...many(cols, (i) => { const x = -w / 2 + (w / cols) * (i + 0.5), [c, o] = look(i), [c2, o2] = look(i + 1); return [b((w / cols) * ww, high, 0.012, c, x, y, d / 2, o), b((w / cols) * ww, high, 0.012, c2, x, y, -d / 2, o2)]; }),
    ...(side ? many(deep, (i) => { const z = -d / 2 + (d / deep) * (i + 0.5), [c, o] = look(i + 2); return b(0.012, high, (d / deep) * ww, c, w / 2, y, z, { ...o, m: 1 }); }) : []),
  ];
});
/** A tower block with its windows. */
const block = (x, z, w, d, h, c, { y = 0, cols = 3, rows = 5, ry = 0, top = c, ...o } = {}) => put([b(w, h, d, c, 0, 0, 0), panes(w, d, h * 0.06, h * 0.88, cols, rows, o), b(w * 1.06, 0.02, d * 1.06, top, 0, h - 0.004, 0)], [x, y, z], ry);
/** A house with a gable to the front. */
const house = (w, h, d, up, wall, roof, { over = 0.03, thick = 0.028 } = {}) => {
  const W = w / 2 + over, low = h - (over * up) / (w / 2) + 0.002, A = h + up + 0.002;
  return [p([[-w / 2, 0], [w / 2, 0], [w / 2, h], [0, h + up], [-w / 2, h]], d, wall, 0, 0, 0), p([[-W, low], [0, A], [W, low], [W, low + thick], [0, A + thick * 1.35], [-W, low + thick]], d + over * 2, roof, 0, 0, 0)];
};
const pane = (x, y, z, w, h, c = 'ffdf94', frame = '6b4a33', o = glow) => [b(w + 0.022, h + 0.022, 0.014, frame, x, y - 0.011, z), b(w, h, 0.014, c, x, y, z + 0.005, { e: 0.002, ...o }), b(0.007, h, 0.014, frame, x, y, z + 0.009, { e: 0.001 })];
const arch = (w, h) => [[-w / 2, 0], [w / 2, 0], [w / 2, h - w / 2], ...many(9, (i) => [(w / 2) * Math.cos(((i + 1) * 18) * RAD), h - w / 2 + (w / 2) * Math.sin(((i + 1) * 18) * RAD)]), [-w / 2, h - w / 2]];
const door = (x, y, z, w, h, c = '7a4a2c', frame = 'c9bda5') => [p(arch(w + 0.03, h + 0.016), 0.014, frame, x, y, z), p(arch(w, h), 0.014, c, x, y, z + 0.006)];
/** A wall with a round-topped way through. */
const gate = (w, h, d, iw, ih, c, x, y, z, o) => cut([[iw / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h], [-w / 2, 0], ...arch(iw, ih).toReversed().slice(0, -1)], d, c, [x, y, z], { e: 0.005, f: 'matte', ...o });
const teeth = (x, y, z, r, c, n = 8, q = 1) => many(n, (i) => { const a = i * (360 / n); return b(r * 0.42 * q, r * 0.42, r * 0.22, c, x + r * 0.92 * Math.sin(a * RAD), y, z + r * 0.92 * Math.cos(a * RAD), { r: [0, a, 0] }); });
const turret = (x, y, z, r, h, c, roof, slit = '2f2c38') => [k(r, r * 0.92, h, c, x, y, z), k(r * 0.94, r * 1.14, 0.03, c, x, y + h - 0.01, z), roof ? [k(r * 1.22, 0, r * 2.4, roof, x, y + h + 0.018, z), s(r * 0.13, 'e6bd5a', x, y + h + r * 2.4 + 0.016, z, metal)] : [cy(r * 1.12, 0.02, c, x, y + h + 0.015, z), teeth(x, y + h + 0.03, z, r * 1.12, c)], b(r * 0.24, r * 0.7, 0.02, slit, x, y + h * 0.66, z + r * 0.93)];
const flag = (x, y, z, h, c, w = 0.13, side = 1) => [rod([x, y, z], [x, y + h, z], 0.007, 'c9ccd2', metal), p([[0, 0], [side * w, -0.012], [side * w * 0.86, -0.045], [side * w, -0.08], [0, -0.075]], 0.01, c, x, y + h - 0.006, z)];
const lamp = (x, y, z, h, c = 'ffe2a0', iron = '4a525e') => [k(0.032, 0.022, 0.03, iron, x, y, z), rod([x, y, z], [x, y + h, z], 0.009, iron), k(0.022, 0.034, 0.06, c, x, y + h, z, glow), k(0.044, 0.006, 0.035, iron, x, y + h + 0.058, z)];
const cloud = (x, y, z, r, c = 'eef3f8') => [[0, 0, 0, 1], [0.95, -0.12, 0.1, 0.72], [-0.95, -0.1, 0.06, 0.76], [0.3, -0.12, 0.55, 0.62]].map(([u, v, w, q]) => s(r * q, c, x + u * r, y + v * r, z + w * r, { ky: 0.72, ...soft }));
const gear = (R, d, c, x, y, z, { teeth: n = 12, bore = 0.3, ...o } = {}) => cut(many(n, (i) => { const a = (i * 360) / n, q = 360 / n; return [[-0.26, 0.82], [-0.17, 1], [0.17, 1], [0.26, 0.82]].map(([u, v]) => [R * v * Math.cos((a + u * q) * RAD), R * v * Math.sin((a + u * q) * RAD)]); }).flat(), d, c, [x, y, z], { h: [ngon(R * bore, 14)], e: 0.005, f: 'metal', ...o });
const sail = (w, h, belly, c, x, y, z, o) => hull([[0, w * 0.5, -0.008, 0.004, 7], [h * 0.45, w * 0.47, -belly - 0.008, -belly + 0.004, 7], [h, w * 0.43, -0.008, 0.004, 7]], c, { at: [x, y, z], r: FLAT, f: 'matte', ...o });
/** Water with a few crests. */
const sea = (w, d, c = '2f8fb8', crest = 'bfe6f2', o) => [slab(w, d, 0.07, c, { rr: 0.12, ...gloss, ...o }), ...[[-0.36, 0.38], [0.1, 0.44], [0.42, 0.34], [-0.2, -0.26], [0.36, -0.24]].map(([x, z], i) => t([[x * w * 0.7 - 0.07, 0.07, z + 0.01], [x * w * 0.7, 0.078, z - 0.006], [x * w * 0.7 + 0.07, 0.07, z + 0.01]], 0.006 + (i % 2) * 0.002, 0.003, crest))];

/** A flat round world to stand behind a scene; bands are cut to its edge: [from, to, colour]. */
const orb = (r, c, x, y, z, bands = [], tilt = 0) => put([cz(r, 0.05, c, 0, 0, 0, { n: 44 }), ...bands.map(([u, v, d], i) => { const w = (h) => Math.sqrt(Math.max(0, r * r - h * h)), at = many(6, (n) => u + ((v - u) * n) / 5); return p([...at.map((h) => [w(h), h]), ...at.toReversed().map((h) => [-w(h), h])], 0.058 + (i % 2) * 0.002, d, 0, 0, 0, { e: 0.002 }); })], [x, y, z], [0, 0, tilt]);
/** Its ring: the near half passes in front, the far half behind. */
const halo = (R, thick, c, x, y, z, tilt, flat = 0.22, o = {}) => put([1, -1].map((v) => t(many(13, (i) => { const a = i * 15 * RAD; return [R * Math.cos(a), -v * R * flat * Math.sin(a), v * 0.045 * least(1, Math.sin(a) * 4)]; }), thick, thick, c, o)), [x, y, z], [0, 0, tilt]);

const PS5 = { shell: '2b5fb8', disc: true }, PS4 = { shell: '2456b4', disc: true }, XS = { shell: '2f9b3c', disc: true }, ONE = { shell: '43a63a', disc: true };
const SW = { shell: 'd8242c', card: 'e23a3f' }, SW2 = { shell: 'f0202b', card: 'ff4a50' };
const game = (kind, scene, more) => ({ ...cased({ ...kind, scene: scene.flat(Infinity).filter(Boolean) }), ...more });

// ---------------------------------------------------------------- 1. a spired city under a hanging citadel, the sky torn above it
const veil = () => game(PS5, [
  isle(1.36, 0.82, 0.1, '4a4664', { seed: 2 }),
  ...[[-0.52, 0.02, 0.11, 0.3], [-0.34, -0.1, 0.09, 0.4], [0.34, -0.1, 0.09, 0.38], [0.53, 0.03, 0.11, 0.27], [-0.34, 0.25, 0.08, 0.17], [0.36, 0.26, 0.085, 0.19]].map(([x, z, r, h], i) => put([
    b(r * 1.6, h, r * 1.6, i % 2 ? '7c7898' : '8d88ab', 0, 0, 0), panes(r * 1.6, r * 1.6, 0, h, 2, Math.round(h * 11), { every: 2, lit: 'ffc873', dark: '3b3856' }),
    k(r * 1.05, 0, r * 2.9, i % 2 ? '3fa79a' : '37897f', 0, h, 0, { f: 'satin' }), rod([0, h + r * 2.7, 0], [0, h + r * 3.5, 0], 0.006, 'e8c469', metal),
  ], [x, 0.09, z], (i % 3) * 8 - 8)),
  // The tear: it stands open behind the citadel and holds it.
  ...[['8a3fd8', 1, 0.05, -0.22], ['e25cf0', 0.72, 0.07, -0.21], ['8dffd9', 0.42, 0.09, -0.2], ['f4fff8', 0.17, 0.11, -0.19]].map(([c, q, d, z]) => p([[0.03, 1.36 - (1 - q) * 0.2], [0.14 * q, 1.12], [0.1 * q, 1.02], [0.3 * q, 0.82], [0.24 * q, 0.7], [0.33 * q, 0.52], [0.15 * q, 0.34], [0.17 * q, 0.22], [0.0, 0.07], [-0.12 * q, 0.24], [-0.1 * q, 0.36], [-0.3 * q, 0.5], [-0.23 * q, 0.66], [-0.32 * q, 0.86], [-0.13 * q, 1.0], [-0.12 * q, 1.16]], d, c, 0, 0, z, { e: 0.004, ...glow })),
  // The hanging citadel, its spires turned to the ground.
  ...put([
    k(0.05, 0.27, 0.12, '6b6690', 0, -0.12, 0), cy(0.27, 0.05, '9a94bd', 0, -0.005, 0, { n: 8 }), lie(0.27, 0.012, 'e8c469', 0, 0.02, 0, metal),
    ...[[-0.16, 0.03, 0.2], [0.16, 0.03, 0.2], [0, 0.0, 0.36], [-0.08, 0.13, 0.16], [0.09, 0.13, 0.16]].map(([x, z, h]) => turn([[0, -h], [0.045, 0], [0, 0]], '7c7898', [x, -0.03, z], { f: 'matte' })),
    ...[[0, 0, 0.085, 0.2], [-0.16, 0.05, 0.052, 0.12], [0.16, 0.05, 0.052, 0.12]].map(([x, z, r, h]) => [k(r, r * 0.8, h, '9a94bd', x, 0.04, z), k(r * 1.1, 0, h * 1.25, '3fa79a', x, 0.035 + h, z, { f: 'satin' }), b(r * 0.3, h * 0.5, 0.012, 'ffc873', x, 0.06 + h * 0.2, z + r * 0.88, glow)]),
  ], [0, 0.74, 0.05]),
  ...gem(-0.1, 0.09, 0.3, 0.035, 0.16, 'e25cf0', [0, 0, 14]), ...gem(-0.02, 0.09, 0.33, 0.045, 0.22, 'b06cff', [6, 0, -4]), ...gem(0.08, 0.09, 0.3, 0.032, 0.14, '8dffd9', [0, 0, -18]),
]);

// ---------------------------------------------------------------- 2. the back-street coffee bar where a heist is planned
const heistCafe = () => {
  const R = 'd31f2b', K = '34353b', W = 'f4f1ea';
  return game(PS4, [
    slab(1.36, 0.8, 0.05, K, { rr: 0.03 }), ...many(8, (i) => many(4, (n) => (i + n) % 2 ? b(0.165, 0.012, 0.19, R, -0.578 + i * 0.165, 0.044, -0.225 + n * 0.19) : null)),
    // Back shelf of beans, a wall lamp, a red star.
    b(1.2, 0.86, 0.06, '6d3a26', 0, 0.05, -0.28), ...[0.52, 0.72].map((y) => b(1.1, 0.02, 0.12, '9a5a38', 0, y, -0.2)),
    ...many(8, (i) => [0.54, 0.74].map((y, r) => (i === 3 || i === 4) && r ? null : [cy(0.042, 0.1, 'cfe0e4', -0.46 + i * 0.131, y, -0.2, { ...gloss, n: 14 }), cy(0.0435, 0.065, (i + r) % 3 ? '5a321f' : '8b5430', -0.46 + i * 0.131, y + 0.004, -0.2, { n: 14 }), cy(0.036, 0.022, 'd8b065', -0.46 + i * 0.131, y + 0.1, -0.2, { n: 14, ...metal })])),
    p(star(0.2, 0.1), 0.04, W, 0, 0.94, -0.21, { r: [0, 0, 12] }), p(star(0.165, 0.082), 0.05, R, 0, 0.94, -0.205, { r: [0, 0, 12], ...glow }),
    // The counter.
    b(1.1, 0.3, 0.22, '7c4229', 0, 0.05, 0.06), ...many(6, (i) => b(0.15, 0.2, 0.02, '95552f', -0.45 + i * 0.18, 0.095, 0.17)), b(1.18, 0.035, 0.28, 'c98a55', 0, 0.345, 0.06, gloss),
    ...[-0.42, -0.12, 0.42].map((x) => [cy(0.075, 0.035, R, x, 0.235, 0.34, gloss), rod([x, 0.05, 0.34], [x, 0.24, 0.34], 0.013, 'c9ccd2', metal), cy(0.06, 0.014, 'c9ccd2', x, 0.05, 0.34, metal)]),
    // Syphon: globe, funnel, frame and burner.
    ...[-0.34, -0.1].map((x, i) => [cy(0.055, 0.018, K, x, 0.378, 0.06), rod([x - 0.06, 0.38, 0.03], [x - 0.06, 0.62, 0.03], 0.009, 'd8b065', metal), rod([x - 0.06, 0.53, 0.03], [x, 0.53, 0.06], 0.008, 'd8b065', metal), s(0.055, i ? '4b2413' : 'd9ecf2', x, 0.478, 0.06, gloss), k(0.02, 0.05, 0.13, i ? 'd9ecf2' : '6a3519', x, 0.535, 0.06, gloss), lie(0.05, 0.005, W, x, 0.665, 0.06), turn([[0, 0], [0.012, 0.008], [0, 0.034]], '62b7ff', [x, 0.394, 0.06], glow)]),
    // Cups, a curry plate, a calling card with nothing on it but a colour, and the masks left on the bar.
    ...[0.12].map((x) => [cy(0.055, 0.008, W, x, 0.38, 0.13), k(0.028, 0.04, 0.045, W, x, 0.386, 0.13), cy(0.034, 0.006, '4b2413', x, 0.426, 0.13)]),
    k(0.05, 0.095, 0.018, W, 0.4, 0.38, 0.08), s(0.05, 'fbf6e6', 0.365, 0.402, 0.08, { ky: 0.55 }), s(0.052, 'a4591f', 0.43, 0.398, 0.085, { ky: 0.35, ...gloss }), s(0.014, 'e2762b', 0.44, 0.42, 0.1),
    ...put([p([[-0.12, 0.035], [-0.06, 0.055], [0, 0.02], [0.06, 0.055], [0.12, 0.035], [0.1, -0.035], [0.05, -0.05], [0, -0.012], [-0.05, -0.05], [-0.1, -0.035]], 0.018, W, 0, 0, 0, { o: 1, h: [[[-0.075, 0.012], [-0.045, 0.02], [-0.025, -0.004], [-0.055, -0.016]], [[0.075, 0.012], [0.045, 0.02], [0.025, -0.004], [0.055, -0.016]]] })], [0.62 - 0.38, 0.425, 0.15], [-22, 0, -8], 0.9),
    ...[-0.26, 0.26].map((x) => [rod([x, 1.16, 0.02], [x, 0.98, 0.02], 0.006, '8a8d96', metal), k(0.1, 0.03, 0.07, R, x, 0.92, 0.02, gloss), s(0.035, 'ffe6a8', x, 0.925, 0.02, glow)]), b(0.62, 0.022, 0.022, '8a8d96', 0, 1.15, 0.02, metal), ...[-0.3, 0.3].map((x) => [b(0.022, 0.26, 0.022, '8a8d96', x, 0.9, -0.24, metal), b(0.022, 0.022, 0.28, '8a8d96', x, 1.15, -0.11, metal)]),
  ]);
};

// ---------------------------------------------------------------- 3. a palace balcony on a Caribbean isle
const palace = () => game(PS4, [
  sea(1.4, 0.86, '2aa9c4'), isle(1.28, 0.74, 0.12, 'f0dba4', { seed: 1.4 }), isle(1.06, 0.56, 0.15, '6fb850', { seed: 2.2, z: 0.0 }),
  b(0.66, 0.05, 0.36, 'e9dcc0', 0, 0.14, -0.06), b(0.6, 0.48, 0.28, 'f6a98a', 0, 0.18, -0.09), b(0.24, 0.6, 0.32, 'f9b99b', 0, 0.18, -0.08), ...[0.41, 0.655].map((y) => b(0.64, 0.024, 0.31, 'fff4e2', 0, y, -0.09)),
  p([[-0.15, 0], [0.15, 0], [0, 0.1]], 0.34, 'fff4e2', 0, 0.78, -0.08), cy(0.1, 0.07, 'fff4e2', 0, 0.84, -0.1), dome(0.105, '3f8f86', 0, 0.91, -0.1, { f: 'satin' }), ...flag(0, 1.0, -0.1, 0.2, 'e8453c', 0.15),
  ...[-0.22, 0.22].flatMap((x) => [0.22, 0.47].map((y) => [p(arch(0.1, 0.15), 0.014, 'fff4e2', x, y, 0.052), p(arch(0.074, 0.13), 0.014, '3a6d74', x, y + 0.004, 0.058), ...[-0.055, 0.055].map((d) => b(0.028, 0.12, 0.012, '2f8f8a', x + d, y + 0.004, 0.062))])),
  door(0, 0.18, 0.084, 0.11, 0.18), p(arch(0.13, 0.19), 0.014, 'ffdf94', 0, 0.46, 0.084, glow),
  // The balcony, with its bank of microphones.
  b(0.3, 0.028, 0.13, 'fff4e2', 0, 0.42, 0.14), ...many(8, (i) => b(0.014, 0.07, 0.014, 'fff4e2', -0.133 + i * 0.038, 0.446, 0.196)), b(0.3, 0.018, 0.024, 'fff4e2', 0, 0.513, 0.196), ...[-0.12, 0.12].map((x) => cy(0.017, 0.24, 'fff4e2', x, 0.18, 0.18)),
  ...[-0.045, 0, 0.045].map((x) => [rod([x, 0.44, 0.15], [x, 0.585, 0.17], 0.005, '4a4d55', metal), s(0.017, '7c818c', x, 0.592, 0.172, metal)]),
  ...[[-0.5, 0.04, 0.62, -0.04], [-0.42, -0.12, 0.74, -0.02], [0.49, -0.02, 0.66, 0.04], [0.42, -0.14, 0.5, 0.06]].map(([x, z, h, l]) => palm(x, 0.13, z, h, l)),
  // For export: bananas, cigars, coffee sacks; a gold statue plinth coin.
  crate(-0.4, 0.13, 0.27, 0.14, 'c9995c', '9a6a3a', 12), ...many(5, (i) => t([[-0.4 + (i - 2) * 0.012, 0.28, 0.27], [-0.4 + (i - 2) * 0.03, 0.32, 0.31], [-0.4 + (i - 2) * 0.042, 0.29, 0.36]], 0.014, 0.008, 'ffd23c')),
  ...put([b(0.24, 0.07, 0.15, '8a4a26', 0, 0, 0, gloss), b(0.215, 0.012, 0.125, 'e6c27a', 0, 0.066, 0), ...many(6, (i) => round(0.014, 0.19, '7a4320', [0, 0.085, -0.045 + i * 0.018], SIDE, { n: 10 })), ...many(6, (i) => round(0.0148, 0.022, 'e0453c', [0.05, 0.085, -0.045 + i * 0.018], SIDE, { n: 10 })), b(0.24, 0.15, 0.014, '9a5630', 0, 0.066, -0.082, { r: [-14, 0, 0], ...gloss })], [0.38, 0.13, 0.26], -14, 1.1),
  ...[[0.1, 0.33], [0.2, 0.36]].map(([x, z], i) => blob([0.055, 0.075, 0.045, 3], i ? 'd8b98a' : 'c9a878', [x, 0.19, z], { f: 'cloth', r: [0, i * 24, 0] })),
]);

// ---------------------------------------------------------------- 4. falling blocks on one side, jelly drops on the other
const blocksAndDrops = () => {
  const cell = 0.092, cube = (i, j, c) => [b(cell * 0.96, cell * 0.96, cell * 0.96, c, -0.6 + cell * (i + 0.5), 0.115 + j * cell, 0.02, { e: 0.014, ...gloss })];
  const map = ['aab.ccc', 'aabbdc.', 'eebgdgg', '.eebggf', 'hhhhffc'];
  const col = { a: 'ffd23c', b: '4fd05a', c: 'ff8f2e', d: '3f7df0', e: 'f0443e', f: 'b04fe8', g: '35c9e8', h: '35c9e8' };
  const drop = (x, y, c, q = 1) => turn([[0, -0.056 * q], [0.04 * q, -0.053 * q], [0.063 * q, -0.028 * q], [0.066 * q, 0.004 * q], [0.053 * q, 0.036 * q], [0.026 * q, 0.056 * q], [0, 0.072 * q]], c, [x, y, 0.02], gloss);
  const well = (x, c) => [b(0.66, 0.06, 0.24, c, x, 0.055, 0.02, gloss), b(0.03, 1.02, 0.18, c, x - 0.325, 0.055, 0.02, gloss), b(0.03, 1.02, 0.18, c, x + 0.325, 0.055, 0.02, gloss), b(0.62, 0.94, 0.012, '3b4166', x, 0.11, -0.055)];
  return game(SW, [
    slab(1.4, 0.7, 0.06, '5d58a8', { rr: 0.12 }), ...well(-0.335, '4b86f0').map((q) => q), ...well(0.335, 'f07ab8'),
    ...map.reverse().flatMap((row, j) => [...row].map((q, i) => (q === '.' || i > 5 ? null : cube(i, j, col[q])))),
    // One more piece on its way down, on the well's back.
    ...[[2, 7.4], [3, 7.4], [4, 7.4], [3, 8.4]].map(([i, j]) => [cube(i, j, 'b04fe8'), b(0.05, 0.05, 0.05, 'b04fe8', -0.6 + cell * (i + 0.5), 0.13 + j * cell, -0.03)]),
    ...['rrgby', 'gbgry', 'bbyr.', '.yy..'].flatMap((row, j) => [...row].map((q, i) => (q === '.' ? null : [drop(0.09 + i * 0.123, 0.172 + j * 0.121, { r: 'f0443e', g: '4fd05a', b: '3f8df5', y: 'ffd23c' }[q], 1.02)]))),
    ...[[0.333, 0.83, 'f0443e'], [0.333, 0.95, '4fd05a']].map(([x, y, c]) => [drop(x, y, c, 1.02), cz(0.025, 0.05, c, x, y, -0.03)]),
    // Same colours run together.
    round(0.034, 0.12, 'f0443e', [0.15, 0.17, 0.02], SIDE), round(0.034, 0.12, '3f8df5', [0.15, 0.414, 0.02], SIDE), round(0.034, 0.12, 'ffd23c', [0.275, 0.535, 0.02], SIDE), round(0.034, 0.12, 'ffd23c', [0.336, 0.475, 0.02], FLAT),
    ...[-0.335, 0.335].map((x, i) => p(star(0.07, 0.034), 0.03, 'ffe26a', x, 1.13, 0.02, { r: [0, 0, i * 20], ...glow })), ...[-0.335, 0.335].map((x) => b(0.68, 0.03, 0.18, 'f4f1ea', x, 1.045, 0.02, gloss)),
  ]);
};

// ---------------------------------------------------------------- 5. a street car lifted by red cables
const redCables = () => {
  const C = 'ff2e4e';
  return game(PS5, [
    slab(1.38, 0.84, 0.07, '5b616e', { rr: 0.04 }), ...[-0.46, -0.16, 0.14, 0.44].map((x) => b(0.16, 0.008, 0.025, 'e9e4d2', x, 0.067, 0.2)), b(1.36, 0.05, 0.14, '8b919c', 0, 0.066, -0.27), b(1.36, 0.05, 0.1, '8b919c', 0, 0.066, 0.42),
    block(-0.5, -0.24, 0.24, 0.2, 0.86, '7d8798', { y: 0.1, rows: 9, lit: 'ffb35c' }), block(0.48, -0.25, 0.28, 0.2, 1.06, '69748a', { y: 0.1, rows: 11, lit: '7fe4ff' }), block(-0.2, -0.28, 0.24, 0.15, 0.6, '929bab', { y: 0.1, rows: 6 }), block(0.17, -0.28, 0.25, 0.15, 0.72, '808a9d', { y: 0.1, rows: 7, lit: 'ffb35c' }),
    // Broken road under it, and the light rising.
    ...[[-0.24, 0.12, 0.09], [0.0, 0.14, 0.12], [0.22, 0.1, 0.08], [0.1, 0.24, 0.06], [-0.12, 0.26, 0.05]].map(([x, z, r], i) => rock(x, 0.08, z, r, '737985', i + 1)),
    // A city bus, thrown up at a slant.
    ...put([
      b(0.27, 0.24, 0.84, 'f3f1ea', 0, 0.06, 0), b(0.274, 0.07, 0.844, 'f0a13a', 0, 0.09, 0), b(0.25, 0.03, 0.8, 'd9dce2', 0, 0.295, 0), ...many(6, (i) => b(0.012, 0.09, 0.105, '35475c', 0.135, 0.18, -0.33 + i * 0.128, { m: 1, ...gloss })), b(0.22, 0.12, 0.014, '35475c', 0, 0.155, 0.42, gloss), b(0.2, 0.1, 0.014, '35475c', 0, 0.17, -0.42, gloss),
      ...[-0.27, 0.27].map((z) => wheel(0.12, 0.06, z, 0.068, 0.045)), cz(0.02, 0.02, 'fff3c4', 0.1, 0.12, 0.425, { m: 1, ...glow }), b(0.05, 0.025, 0.014, 'ff5a4a', 0.1, 0.11, -0.422, { m: 1, ...glow }),
    ], [0.0, 0.5, 0.16], [0, 78, 17], 1),
    // The cables, from the ground into the bus, and one across the street.
    ...[[-0.5, 0.36, -0.3, 0.52], [-0.24, 0.42, -0.14, 0.55], [0.2, 0.42, 0.1, 0.6], [0.5, 0.36, 0.3, 0.7]].map(([x, z, u, v], i) => [t([[x, 0.06, z], [x * 1.12, 0.3, z + 0.05], [(x + u) / 2, 0.42 + i * 0.02, z + 0.02], [u, v, 0.2]], 0.015, 0.011, C, glow), lie(0.036, 0.008, C, x, 0.12, z, glow)]),
    t([[-0.36, 0.72, 0.1], [-0.62, 0.9, 0.0], [-0.5, 1.02, -0.12]], 0.01, 0.01, C, glow), t([[0.38, 0.82, 0.12], [0.6, 1.02, 0.05], [0.5, 1.14, -0.2]], 0.01, 0.01, C, glow),
    ...[[-0.6, 0.2], [0.62, 0.18]].map(([x, z]) => [k(0.04, 0.012, 0.1, 'ff8a3a', x, 0.066, z), k(0.028, 0.02, 0.022, 'f4f1ea', x, 0.11, z)]),
  ]);
};

// ---------------------------------------------------------------- 6. a farm laid out in squares, ready for a mad rush
const farmRush = () => {
  const plot = { w: ['e8cf6a', 'd2b04a'], s: ['79c65a', 'e8433c'], c: ['6fbf55', 'ff9a2e'], g: ['58b04c', '8d5fd6'], d: ['93593a', '7c492e'] };
  const grid = ['wwscc', 'wssgc', 'ddsgg'];
  return game(SW, [
    slab(1.38, 0.84, 0.09, '86cf5c', { rr: 0.12 }),
    ...grid.flatMap((row, r) => [...row].map((q, i) => { const x = -0.12 + i * 0.165, z = 0.02 + r * 0.165, [c, d] = plot[q]; return [
      b(0.155, 0.035, 0.155, q === 'd' ? c : '93593a', x, 0.085, z),
      ...(q === 'd' ? many(3, (n) => b(0.13, 0.014, 0.024, d, x, 0.118, z - 0.045 + n * 0.045)) : many(4, (n) => { const u = x + (n % 2 ? 0.036 : -0.036), v = z + (n > 1 ? 0.036 : -0.036); return q === 'w' ? [rod([u, 0.11, v], [u + 0.006, 0.2, v], 0.008, c), k(0.016, 0.004, 0.06, d, u + 0.006, 0.19, v)] : [k(0.034, 0.018, 0.03, c, u, 0.118, v), s(0.024, d, u, 0.155, v)]; })),
    ]; })),
    // The barn: gambrel roof, big crossed doors, hay in the loft; a silo by it.
    ...put([p([[-0.19, 0], [0.19, 0], [0.19, 0.24], [0.125, 0.38], [0, 0.46], [-0.125, 0.38], [-0.19, 0.24]], 0.34, 'd8433a', 0, 0, 0), p([[-0.215, 0.235], [-0.145, 0.395], [0, 0.49], [0.145, 0.395], [0.215, 0.235], [0.19, 0.225], [0.126, 0.372], [0, 0.455], [-0.126, 0.372], [-0.19, 0.225]], 0.4, '7b5648', 0, 0, 0),
      b(0.2, 0.2, 0.016, 'f7f0e2', 0, 0, 0.172), b(0.172, 0.178, 0.016, 'c23a32', 0, 0.004, 0.176), ...[45, -45].map((a) => b(0.018, 0.235, 0.012, 'f7f0e2', 0, -0.024, 0.182, { r: [0, 0, a] })), b(0.014, 0.18, 0.014, 'f7f0e2', 0, 0.004, 0.184), b(0.1, 0.08, 0.016, 'f7f0e2', 0, 0.28, 0.172), b(0.08, 0.06, 0.02, 'f0cf5f', 0, 0.285, 0.174)], [-0.44, 0.085, -0.14], 14, 1.1),
    cy(0.095, 0.5, 'd9dde4', -0.09, 0.085, -0.22, { n: 24, ...metal }), dome(0.1, 'e8ecf2', -0.09, 0.585, -0.22, metal), ...[0.2, 0.36].map((y) => cy(0.098, 0.014, 'a9b0bb', -0.09, 0.085 + y, -0.22, { n: 24, ...metal })),
    // Windmill pump.
    ...[[-0.05, -0.05], [0.05, -0.05], [-0.05, 0.05], [0.05, 0.05]].map(([u, v]) => rod([0.42 + u * 1.5, 0.08, -0.22 + v * 1.5], [0.42 + u * 0.3, 0.74, -0.22 + v * 0.3], 0.008, 'e9e4d6')), ...[0.28, 0.48].map((y) => b(0.12 - y * 0.08, 0.01, 0.12 - y * 0.08, 'e9e4d6', 0.42, y, -0.22)), ...many(8, (i) => p([[-0.012, 0.03], [0.012, 0.03], [0.036, 0.17], [-0.036, 0.17]], 0.008, i % 2 ? 'f7f0e2' : 'e8433c', 0.42, 0.76, -0.16, { r: [0, 14, i * 45] })), cz(0.03, 0.05, '7b5648', 0.42, 0.76, -0.17), p([[0, -0.01], [0.13, -0.05], [0.13, 0.05], [0, 0.01]], 0.01, 'e8433c', 0.42, 0.76, -0.25, { r: [0, 90, 0] }),
    // A crate piled with the first load.
    ...put([b(0.2, 0.09, 0.13, 'c9995c', 0, 0, 0), ...[0.02, 0.06].map((y) => b(0.206, 0.016, 0.136, '9a6a3a', 0, y, 0)), ...[[-0.06, 0.02], [0, -0.02], [0.06, 0.025], [0.03, 0.04]].map(([x, z], i) => s(0.036, ['e8433c', 'ff9a2e', '8d5fd6', 'e8433c'][i], x, 0.105, z, gloss))], [-0.45, 0.088, 0.3], 24, 1.15), ...tuft(-0.6, 0.09, 0.14), ...tuft(0.62, 0.09, -0.08),
  ]);
};

// ---------------------------------------------------------------- 7. the great tree over a drowned, rusting world
const worldTree = () => game(PS5, [
  isle(1.38, 0.86, 0.1, '6f9a4a', { seed: 1.7 }), isle(0.44, 0.2, 0.02, '9fdc3f', { seed: 3, x: 0.36, y: 0.088, z: 0.3, ...gloss }),
  // Trunk, five long roots, a wide crown.
  turn([[0.0, 0], [0.19, 0], [0.12, 0.12], [0.088, 0.3], [0.095, 0.52], [0.15, 0.68], [0, 0.7]], '8a6244', [-0.04, 0.09, -0.12], { f: 'matte' }),
  ...[[-0.6, 0.22, 0.3], [-0.3, 0.42, 0.22], [0.16, 0.34, 0.2], [0.6, 0.02, 0.26], [-0.6, -0.2, 0.24]].map(([x, z, h]) => t([[-0.04, 0.3, -0.1], [-0.04 + x * 0.35, h, -0.1 + (z + 0.1) * 0.35], [x * 0.75, 0.2, z * 0.8 - 0.02], [x, 0.07, z]], 0.07, 0.02, '7c5539')),
  ...[[-0.42, 0.84, 0.0], [0.36, 0.86, 0.0], [0.05, 0.92, 0.05], [-0.16, 0.95, -0.2], [0.2, 0.94, -0.22]].map(([x, y, z]) => t([[-0.04, 0.68, -0.12], [x * 0.5, 0.76, z * 0.5 - 0.06], [x, y, z]], 0.05, 0.022, '8a6244')),
  ...[[-0.44, 0.9, 0.0, 0.19], [0.4, 0.92, 0.0, 0.19], [0.0, 1.0, 0.06, 0.2], [-0.2, 1.04, -0.14, 0.2], [0.2, 1.05, -0.12, 0.21], [-0.27, 0.9, 0.12, 0.14], [0.22, 0.89, 0.13, 0.14]].map(([x, y, z, r], i) => s(r, ['f0a63a', 'e8863a', 'f5c04a'][i % 3], x, y, z, { ky: 0.62 })),
  // A dead car, taken back by moss.
  ...put([b(0.2, 0.07, 0.44, 'a8603c', 0, 0.045, 0), hull([[-0.16, 0.08, 0.1, 0.16, 5], [-0.1, 0.09, 0.1, 0.195, 5], [0.05, 0.09, 0.1, 0.195, 5], [0.13, 0.085, 0.1, 0.13, 5]], '8f4e33', { f: 'matte' }), ...[[0.092, 0.02], [0.092, -0.08]].map(([x, z]) => b(0.012, 0.05, 0.075, '34434a', x, 0.125, z, { m: 1 })), b(0.15, 0.05, 0.012, '34434a', 0, 0.125, 0.1, { r: [-38, 0, 0] }), wheel(0.098, 0.045, -0.14, 0.05, 0.035, '9a7458'), wheel(0.098, 0.045, 0.14, 0.05, 0.035, '9a7458'), cz(0.018, 0.012, 'e6dcb8', 0.07, 0.085, 0.222, { m: 1 }), s(0.07, '7fae48', 0.02, 0.19, -0.05, { ky: 0.35 }), s(0.05, '7fae48', -0.05, 0.115, 0.17, { ky: 0.4 }), ...tuft(0.05, 0.11, 0.18, '9ccf5a')], [-0.33, 0.085, 0.3], [0, 62, 7], 1.05),
  // Leaking drums and a warning pipe.
  ...[[0.42, 0.24, 0], [0.55, 0.16, 0]].map(([x, z], i) => [cy(0.055, 0.15, i ? 'e8b13a' : 'd99a2c', x, 0.09, z), ...[0.04, 0.1].map((y) => cy(0.058, 0.01, '6c4a2c', x, 0.09 + y, z))]), round(0.055, 0.15, 'e8b13a', [0.32, 0.15, 0.3], [0, 52, 0]), t([[0.36, 0.13, 0.35], [0.4, 0.118, 0.4], [0.36, 0.115, 0.44]], 0.03, 0.02, 'b6f04a', glow),
  ...tuft(-0.05, 0.1, 0.38, '9ccf5a', 1.2), ...tuft(0.62, 0.09, 0.06, '9ccf5a', 1.1), ...[[-0.6, 0.02], [0.12, 0.42]].map(([x, z]) => [rod([x, 0.08, z], [x, 0.17, z], 0.011, 'efe3cf'), k(0.05, 0.008, 0.04, 'd15a7c', x, 0.16, z)]),
]);

/** A wooden sailing ship, bow to +z. */
const ship = ({ wood, wale, trim, canvas, masts, guns = 0, gold = 'e0b24c', stripe }) => [
  hull([[-0.5, 0.12, 0.12, 0.36, 3], [-0.42, 0.145, 0.04, 0.34, 3], [-0.18, 0.155, 0, 0.245, 3], [0.14, 0.145, 0, 0.235, 2.8], [0.38, 0.085, 0.04, 0.275, 2.4], [0.52, 0.01, 0.17, 0.32, 2]], wood, { f: 'satin' }),
  t([[0.1, 0.36, -0.5], [0.147, 0.335, -0.42], [0.158, 0.243, -0.18], [0.148, 0.233, 0.14], [0.09, 0.27, 0.37], [0.006, 0.32, 0.53]], 0.014, 0.012, trim, { m: 1 }), t([[0.115, 0.2, -0.49], [0.149, 0.185, -0.4], [0.16, 0.13, -0.16], [0.148, 0.125, 0.14], [0.088, 0.16, 0.37], [0.01, 0.23, 0.52]], 0.011, 0.01, wale, { m: 1 }),
  stripe && t([[0.12, 0.25, -0.49], [0.15, 0.235, -0.4], [0.158, 0.185, -0.16], [0.149, 0.18, 0.14], [0.09, 0.21, 0.36]], 0.018, 0.014, stripe, { m: 1 }),
  // Stern: cabin, windows, lanterns.
  b(0.22, 0.09, 0.2, wood, 0, 0.32, -0.4), b(0.25, 0.022, 0.22, trim, 0, 0.405, -0.4), ...[-0.07, 0, 0.07].map((x) => [b(0.045, 0.06, 0.014, gold, x, 0.23, -0.5, metal), b(0.034, 0.048, 0.016, 'ffd98a', x, 0.236, -0.503, glow)]), ...[-0.1, 0.1].map((x) => [rod([x, 0.42, -0.49], [x, 0.49, -0.5], 0.006, gold, metal), k(0.015, 0.024, 0.04, 'ffd98a', x, 0.485, -0.5, glow)]), b(0.05, 0.065, 0.014, '3a2a20', 0, 0.33, -0.298),
  b(0.2, 0.012, 0.42, 'c9a06a', 0, 0.236, -0.02), b(0.075, 0.03, 0.09, trim, 0, 0.24, 0.0), rod([0, 0.28, 0.42], [0, 0.42, 0.74], 0.013, trim),
  ...many(guns, (i) => { const z = -0.3 + i * (0.56 / Math.max(1, guns - 1)), x = 0.155 - Math.max(0, z) * 0.12; return [b(0.02, 0.042, 0.046, '2a2320', x - 0.004, 0.142, z, { m: 1 }), cx(0.012, 0.06, '6b7079', x + 0.02, 0.162, z, { m: 1, n: 10, ...metal }), b(0.012, 0.006, 0.05, gold, x + 0.012, 0.186, z, { m: 1, ...metal })]; }),
  ...masts.map(([z, h, sails]) => [
    rod([0, 0.2, z], [0, 0.24 + h, z], 0.014, trim), cy(0.032, 0.022, trim, 0, 0.24 + h * 0.78, z),
    ...sails.map(([y, w, g]) => [rod([-w / 2 - 0.02, y + g + 0.008, z + 0.018], [w / 2 + 0.02, y + g + 0.008, z + 0.018], 0.009, trim), sail(w, g, 0.05, canvas, 0, y, z + 0.022)]),
    ...[-0.05, 0.06].map((d) => rod([0.145, 0.24, z + d], [0.006, 0.22 + h * 0.8, z], 0.0035, 'cdb892', { m: 1, n: 6 })),
  ]),
  rod([0, 0.41, 0.71], [0, 0.24 + masts.at(-1)[1] * 0.92, masts.at(-1)[0]], 0.0035, 'cdb892', { n: 6 }),
  p([[0, 0], [-0.3, 0.02], [-0.3, 0.3]].map(([u, v]) => [u * 0.8, v]), 0.012, canvas, 0, 0.42, 0.66, { r: [0, -90, 0] }),
];

// ---------------------------------------------------------------- 8. a black-sailed galleon, broadside on
const pirates = () => game(PS5, [
  sea(1.4, 0.86, '23708f', 'a8d8e6'), rock(-0.56, 0.06, -0.26, 0.14, '6d6470', 2), rock(-0.42, 0.05, -0.3, 0.09, '7d7480', 4), rock(0.6, 0.05, -0.25, 0.09, '6d6470', 6),
  ...put([ship({ wood: '7a4428', wale: '4c2b1d', trim: '9a6538', stripe: 'c23a34', canvas: '4a4754', guns: 5, masts: [[-0.27, 0.6, [[0.42, 0.3, 0.2], [0.66, 0.24, 0.13]]], [0.0, 0.82, [[0.34, 0.42, 0.27], [0.65, 0.34, 0.2], [0.89, 0.24, 0.11]]], [0.27, 0.7, [[0.38, 0.34, 0.24], [0.66, 0.27, 0.18]]]] }),
    ...flag(0, 1.05, 0, 0.12, 'd8352f', 0.12).map((q) => ({ ...q, ...(q.s === 'cut' && q.p.length === 5 ? { r: [0, 90, 0] } : {}) }))], [0.0, 0.045, 0.06], [4, 54, -3], 1.13),
  // Two shots landing, a drifting cask and a floating chest.
  ...[[0.52, 0.36], [-0.5, 0.38]].map(([x, z]) => [lie(0.06, 0.012, 'dff2f8', x, 0.072, z), many(7, (i) => { const u = Math.cos(i * 51 * RAD), v = Math.sin(i * 51 * RAD), h = 0.1 + (i % 3) * 0.035; return t([[x + u * 0.03, 0.06, z + v * 0.03], [x + u * 0.045, 0.06 + h * 0.6, z + v * 0.045], [x + u * 0.085, 0.06 + h, z + v * 0.085]], 0.02, 0.003, 'dff2f8'); })]),
  ...put(barrel(0, 0, 0, 0.055, 0.14), [0.12, 0.09, 0.42], [0, 30, 84]), chest(-0.24, 0.055, 0.42, 0.8, 20),
]);

// ---------------------------------------------------------------- 9. a fighting pit in front of a giant engine
const dieselPit = () => {
  const br = 'd09a45', iron = '6a6f78', rust = 'a85c36';
  return game(PS5, [
    slab(1.38, 0.84, 0.06, '5a5148', { rr: 0.05 }),
    // The pit: two lanes, front and back, under hazard edges.
    b(1.16, 0.09, 0.36, iron, 0, 0.055, 0.24, metal), ...[0.15, 0.33].map((z) => b(1.08, 0.012, 0.14, '8b7a5e', 0, 0.142, z)), b(1.1, 0.014, 0.012, 'ff9a3a', 0, 0.143, 0.24, glow), ...many(12, (i) => b(0.05, 0.05, 0.014, i % 2 ? 'e8b13a' : '3a3b40', -0.52 + i * 0.0945, 0.075, 0.422, { r: [0, 0, 0] })), ...[-0.56, 0.56].map((x) => [cy(0.028, 0.24, br, x, 0.14, 0.38, metal), s(0.034, 'ffb14a', x, 0.4, 0.38, glow), cy(0.028, 0.24, br, x, 0.14, 0.1, metal), s(0.034, 'ffb14a', x, 0.4, 0.1, glow)]),
    // Engine block: cylinders, rockers, pistons, crank gears.
    b(0.92, 0.4, 0.22, '7f5139', 0, 0.055, -0.18), b(0.98, 0.05, 0.26, iron, 0, 0.44, -0.18, metal),
    ...[-0.33, -0.11, 0.11, 0.33].map((x, i) => [cy(0.085, 0.24, br, x, 0.48, -0.18, { n: 22, ...metal }), ...[0.05, 0.1, 0.15].map((y) => cy(0.097, 0.018, iron, x, 0.48 + y, -0.18, { n: 22, ...metal })), rod([x, 0.7, -0.18], [x, 0.78 + (i % 2) * 0.09, -0.18], 0.025, 'd9dde4', metal), b(0.13, 0.05, 0.13, rust, x, 0.77 + (i % 2) * 0.09, -0.18)]),
    ...[[-0.3, 0.27, 0.13, 14], [-0.06, 0.3, 0.11, 12], [0.16, 0.26, 0.11, 12]].map(([x, y, r, n], i) => [gear(r, 0.04, i % 2 ? iron : br, x, y, -0.045, { teeth: n, r: [0, 0, i * 13] }), cz(0.03, 0.06, 'd9dde4', x, y, -0.04, metal)]), 
    cz(0.09, 0.03, br, 0.36, 0.3, -0.06, { n: 24, ...metal }), cz(0.074, 0.034, 'f6ecd2', 0.36, 0.3, -0.058, { n: 24 }), b(0.008, 0.06, 0.012, 'c4302a', 0.36, 0.3, -0.042, { r: [0, 0, -40] }),
    // Stacks with their fire, pipes round the side.
    ...[-0.58, 0.58].map((x) => [k(0.075, 0.055, 0.98, rust, x, 0.055, -0.2, { f: 'satin' }), ...[0.3, 0.62].map((y) => cy(0.078, 0.022, iron, x, y, -0.2, metal)), k(0.056, 0.08, 0.07, iron, x, 1.02, -0.2, metal), ...flame(x, 1.07, -0.2, 1.05)]),
    t([[-0.46, 0.35, -0.12], [-0.52, 0.35, 0.0], [-0.58, 0.2, 0.0], [-0.58, 0.06, 0.0]], 0.026, 0.026, br, metal), t([[0.46, 0.42, -0.12], [0.52, 0.42, 0.0], [0.58, 0.3, 0.0], [0.58, 0.06, 0.0]], 0.026, 0.026, br, metal),
    ...many(4, (i) => s(0.012, 'e9d9b0', -0.45 + i * 0.3, 0.41, -0.066, metal)),
  ]);
};

// ---------------------------------------------------------------- 10. the pasture after the goat has been
const goatWasHere = () => game(XS, [
  isle(1.38, 0.86, 0.09, '7cc552', { seed: 2.6 }), b(0.34, 0.014, 0.8, '8a8f97', 0.36, 0.08, 0.05, { r: [0, 12, 0] }), ...[-0.2, 0.05, 0.3].map((z) => b(0.02, 0.008, 0.11, 'f4e9b0', 0.36 + z * 0.21, 0.092, z + 0.05, { r: [0, 12, 0] })),
  // A house with a tractor through its roof.
  ...put([house(0.5, 0.3, 0.36, 0.2, 'f4e2c0', '4f86b8', { over: 0.05 }), door(0, 0, 0.182, 0.1, 0.19, 'd8543f', 'ffffff'), pane(-0.16, 0.11, 0.184, 0.09, 0.09, 'bfe6f5', 'ffffff', gloss), pane(0.16, 0.11, 0.184, 0.09, 0.09, 'bfe6f5', 'ffffff', gloss), ...[[-0.2, 0.42, 20], [0.07, 0.56, -34], [-0.04, 0.58, 60]].map(([x, y, a]) => b(0.09, 0.02, 0.05, '3b3c44', x + 0.06, y, 0.19, { r: [20, 0, a] }))], [-0.34, 0.08, -0.12], 16, 1.08),
  ...put([b(0.13, 0.1, 0.28, 'e0453c', 0, 0.09, 0.06, gloss), b(0.11, 0.04, 0.012, '3a3d44', 0, 0.12, 0.205), b(0.18, 0.08, 0.13, 'e0453c', 0, 0.09, -0.13, gloss), ...[-0.075, 0.075].map((x) => [rod([x, 0.17, -0.18], [x, 0.31, -0.18], 0.008, '3a3d44'), rod([x, 0.17, -0.06], [x, 0.31, -0.06], 0.008, '3a3d44')]), b(0.19, 0.02, 0.17, 'f4f1ea', 0, 0.305, -0.12), wheel(0.12, 0.1, -0.13, 0.105, 0.06, 'f2c53a'), wheel(0.09, 0.06, 0.14, 0.062, 0.045, 'f2c53a'), rod([0.045, 0.18, 0.1], [0.045, 0.29, 0.1], 0.011, '6a6f78', metal)], [-0.3, 0.52, -0.1], [32, 62, 0], 0.98),
  // The trampoline, with a hay bale in the air above it on its springy bounce line.
  ...put([lie(0.2, 0.018, '4aa3e8', 0, 0.17, 0), cy(0.185, 0.012, '3f424b', 0, 0.165, 0, { n: 24 }), ...many(6, (i) => { const a = i * 60 * RAD; return rod([0.2 * Math.cos(a), 0, 0.2 * Math.sin(a)], [0.2 * Math.cos(a), 0.17, 0.2 * Math.sin(a)], 0.009, 'd3d7de', metal); })], [0.36, 0.085, 0.14], 0, 1.1),
  t([[0.36, 0.27, 0.14], [0.39, 0.34, 0.14], [0.33, 0.41, 0.14], [0.39, 0.48, 0.14], [0.34, 0.55, 0.14], [0.37, 0.62, 0.14]], 0.01, 0.01, 'd3d7de', metal), ...put([round(0.1, 0.16, 'eccb62', [0, 0, 0], SIDE, { n: 22 }), ...[-0.04, 0.04].map((x) => cx(0.103, 0.012, 'b5893a', x, 0, 0, { n: 22 })), ...[-1, 1].map((v) => stand(0.05, 0.008, 'cda345', v * 0.079, 0, 0, { r: SIDE }))], [0.37, 0.71, 0.14], [10, 20, 24]),
  // The fence it went through, a collar and bell, tins.
  ...[-0.62, -0.42, -0.04, 0.1].map((x, i) => b(0.035, 0.22, 0.03, 'e9d2a4', x, 0.08, 0.36, { r: [0, 0, i === 1 ? 14 : i === 2 ? -18 : 0] })), ...[0.15, 0.23].map((y) => [b(0.17, 0.028, 0.018, 'd8bb84', -0.55, y, 0.38, { r: [0, 0, y > 0.2 ? 8 : -4] }), b(0.18, 0.028, 0.018, 'd8bb84', 0.05, y, 0.38, { r: [0, 0, y > 0.2 ? -12 : 5] })]), ...[[-0.32, 0.46, 30], [-0.17, 0.44, -50]].map(([x, z, a]) => b(0.15, 0.02, 0.03, 'd8bb84', x, 0.088, z, { r: [0, a, 0] })),
  ...put([lie(0.075, 0.014, '9a4a2c', 0, 0, 0), k(0.045, 0.026, 0.055, 'f0c14a', 0.075, -0.02, 0, { r: [0, 0, -70], ...metal })], [-0.25, 0.105, 0.33], [6, -50, 0], 1.15),
  ...tree(0.58, 0.08, -0.24, 0.52), ...tuft(0.12, 0.09, 0.2), ...tuft(-0.62, 0.09, 0.14),
]);

// ---------------------------------------------------------------- 11. a slice through a world of cubes
const dugWorld = () => {
  const a = 0.082, C = { g: '6cc24a', d: '9a6a44', s: '8b9099', o: 'd98a52', e: 'f0c94a', i: 'b9a8e8', l: 'ff7a2a', w: 'c08a50', h: 'c9544a', L: '5cb84e', t: '7d5230', x: '5f6470', m: 'cf5bd8', j: '5fd0b8', p: 'ffe08a' };
  const rows = [
    '.....LLL........', '....LLLLL...h...', '....LLLLL..hhh..', '.....LtL..hhhhh.', '......t....wpw..', '......t....w.w..', 'ggggggggggggggg.', 'dddddgdddsdddddg', 'ddso.....dddssdd', 'ssd.......ssdsds', 'sses..j....ssoss', 'ssssss....sissss', 'xsssxxs..sssmxss', 'xxxsllllllxxmmxx',
  ];
  const n = rows.length;
  return game(ONE, [
    slab(1.4, 0.56, 0.045, '4a4d58', { rr: 0.04, z: 0.02 }),
    ...rows.flatMap((row, r) => [...row].map((q, i) => { if (!C[q]) return null; const x = (i - 7.5) * a, y = 0.045 + (n - 1 - r) * a; const deep = 'LhwptgL'.includes(q) && r < 6 ? (q === 't' ? 1 : q === 'L' ? 2.4 : 2.2) : 3; const glo = 'leimjp'.includes(q); return b(a * 0.985, a * 0.985, a * deep, C[q], x, y, 0, { e: 0.006, ...(q === 'l' || q === 'p' || q === 'j' ? glow : glo ? gloss : {}) }); })),
    ...rows.flatMap((row, r) => [...row].map((q, i) => (q === '.' && r > 6 ? b(a, a, a * 0.7, r > 11 ? '3b3d48' : '564436', (i - 7.5) * a, 0.045 + (n - 1 - r) * a, -a * 1.1, { e: 0.001 }) : null))),
    // In the cave: a chest, torches and a mine cart's worth of gold; a pick left at the edge.
    chest(-0.18, 0.045 + 3 * a - 0.03 + 0.03, 0.02, 0.85, 0), ...[[-0.3, 4.5], [0.17, 4.2]].map(([x, j]) => [rod([x, 0.045 + j * a, -0.03], [x, 0.045 + (j + 0.8) * a, 0.01], 0.009, 'a57444'), ...flame(x, 0.045 + (j + 0.7) * a, 0.012, 0.42)]),
    ...put([b(0.026, 0.27, 0.026, 'a57444', 0, 0, 0), p([[-0.13, -0.03], [-0.07, 0.025], [0.07, 0.025], [0.13, -0.03], [0.06, -0.012], [-0.06, -0.012]], 0.034, 'cfd6e2', 0, 0.25, 0, metal)], [-0.4, 0.045 + 7 * a, 0.03], [0, 0, 22], 0.95),
    ...[[0.19, 0.0], [-0.52, 0.05]].map(([x, z], i) => [rod([x, 0.045 + 8 * a - a, z], [x, 0.045 + 8 * a - 0.03, z], 0.008, '4fa845'), k(0.03, 0.012, 0.03, i ? 'f06a8a' : 'ffd84a', x, 0.045 + 7.55 * a, z)]),
  ]);
};

// ---------------------------------------------------------------- 12. the final's stage: three corners, one cup
const tournament = () => game(PS5, [
  slab(1.38, 0.84, 0.06, '3f4356', { rr: 0.05 }), cut(ngon(0.56, 8), 0.1, '6c7290', [0, 0.11, 0.12], { r: FLAT, e: 0.02, f: 'satin' }), cut(ngon(0.5, 8), 0.02, 'e8e2d2', [0, 0.163, 0.12], { r: FLAT, e: 0.004, f: 'matte' }), cut(ngon(0.45, 8), 0.02, 'c2322f', [0, 0.167, 0.12], { r: FLAT, e: 0.004, h: [ngon(0.41, 8)], f: 'matte' }),
  // The cup in the middle, on three steps of three colours.
  ...[['3f7df0', -0.14], ['f0443e', 0], ['f5c23a', 0.14]].map(([c, x], i) => b(0.14, [0.1, 0.16, 0.07][i], 0.16, c, x, 0.17, 0.1, gloss)),
  turn([[0, 0], [0.075, 0], [0.075, 0.03], [0.03, 0.05], [0.022, 0.12], [0.05, 0.15], [0.1, 0.22], [0.118, 0.36], [0.108, 0.36], [0.09, 0.24], [0, 0.2]], 'f0c245', [0, 0.33, 0.1], metal), ...[-1, 1].map((v) => t([[v * 0.108, 0.65, 0.1], [v * 0.19, 0.66, 0.1], [v * 0.18, 0.55, 0.1], [v * 0.085, 0.52, 0.1]], 0.012, 0.012, 'f0c245', metal)), p(star(0.045, 0.022), 0.02, 'fff2b8', 0, 0.6, 0.212, glow),
  // Fire bowls at the four corners.
  ...[[-0.54, 0.36], [0.54, 0.36], [-0.56, -0.1], [0.56, -0.1]].map(([x, z]) => [k(0.05, 0.03, 0.14, '8b8fa3', x, 0.055, z), k(0.035, 0.085, 0.06, 'd9a441', x, 0.19, z, metal), ...flame(x, 0.24, z, 0.95)]),
  // The light rig and the banners of three teams.
  ...[-0.6, 0.6].map((x) => [b(0.04, 1.14, 0.04, 'aab0be', x, 0.055, -0.26, metal), b(0.09, 0.03, 0.09, 'aab0be', x, 0.055, -0.26, metal)]), ...[1.1, 1.19].map((y) => b(1.26, 0.022, 0.022, 'aab0be', 0, y, -0.26, metal)), ...many(12, (i) => rod([-0.58 + i * 0.1, i % 2 ? 1.11 : 1.2, -0.26], [-0.48 + i * 0.1, i % 2 ? 1.2 : 1.11, -0.26], 0.007, 'aab0be', { n: 6, ...metal })),
  ...[['3f7df0', -0.36], ['f0443e', 0], ['f5c23a', 0.36]].map(([c, x]) => [p([[-0.13, 0], [0.13, 0], [0.13, -0.56], [0, -0.66], [-0.13, -0.56]], 0.014, c, x, 1.11, -0.25), p([[-0.09, -0.24], [0, -0.14], [0.09, -0.24], [0.09, -0.3], [0, -0.2], [-0.09, -0.3]], 0.012, 'f4f1ea', x, 1.09, -0.24), p([[-0.09, -0.24], [0, -0.14], [0.09, -0.24], [0.09, -0.3], [0, -0.2], [-0.09, -0.3]], 0.012, 'f4f1ea', x, 0.98, -0.24)]),
  ...[-0.48, -0.18, 0.18, 0.48].map((x) => put([k(0.028, 0.05, 0.09, '5a5f70', 0, -0.09, 0), cy(0.043, 0.01, 'fff4cc', 0, 0.0, 0, glow)], [x, 1.08, -0.2], [115, 0, x * 40])),
]);

// ---------------------------------------------------------------- 13. a prison on a dead moon, the great planet rising
const icePrison = () => game(PS5, [
  isle(1.38, 0.84, 0.09, 'cfd8e2', { seed: 1.2 }), ...[[-0.58, 0.02, 0.14], [0.6, 0.0, 0.13], [-0.5, 0.36, 0.07], [0.56, 0.36, 0.08], [-0.42, -0.2, 0.13], [0.42, -0.22, 0.12]].map(([x, z, r], i) => rock(x, 0.07, z, r, i % 2 ? '8d9bad' : 'b4c0ce', i + 1)),
  // The planet: a disc of bands with its one red storm.
  ...many(9, (i) => { const y0 = -0.42 + i * 0.0933, y1 = y0 + 0.0933, w = (y) => Math.sqrt(Math.max(0, 0.1764 - y * y)); return p([...many(4, (n) => [-w(y0 + (n / 3) * 0.0933), y0 + (n / 3) * 0.0933]), ...many(4, (n) => [w(y1 - (n / 3) * 0.0933), y1 - (n / 3) * 0.0933])], 0.05, ['d9a878', 'b97650', 'e8c49a', 'c98a60', 'f0d5b2', 'b06a48', 'e0b488', 'c98a60', 'd9a878'][i], 0.12, 0.78, -0.26, { r: [0, 0, 14], e: 0.002 }); }), blob([0.07, 0.036, 0.02], 'c2452f', [0.27, 0.68, -0.235], { r: [0, 0, 14] }), rod([0.12, 0.06, -0.26], [0.12, 0.42, -0.26], 0.05, '8d9bad'),
  // The block: sloping concrete, slit lights, one door.
  hull([[0, 0.3, -0.17, 0.17, 8], [0.18, 0.26, -0.14, 0.14, 8], [0.3, 0.24, -0.125, 0.125, 8]], '5f6a78', { at: [0.02, 0.08, 0.0], r: FLAT, f: 'matte' }), b(0.52, 0.03, 0.29, '7b8797', 0.02, 0.375, 0), ...[0.17, 0.27].map((y) => many(5, (i) => b(0.06, 0.018, 0.014, i === 2 && y < 0.2 ? '5f6a78' : 'ffb35c', -0.17 + i * 0.095, y, 0.165 - (y - 0.17) * 0.18, glow))),
  b(0.15, 0.17, 0.04, '454e5a', 0.02, 0.08, 0.17), b(0.11, 0.14, 0.02, '8b96a5', 0.02, 0.08, 0.188, metal), b(0.008, 0.14, 0.024, '2b3038', 0.02, 0.08, 0.19), b(0.12, 0.014, 0.02, 'ff3b30', 0.02, 0.233, 0.192, glow),
  // Watchtower with its searchlight, comm mast, fence.
  k(0.075, 0.05, 0.66, '6c7786', -0.4, 0.08, 0.02), cy(0.12, 0.03, '4d5663', -0.4, 0.73, 0.02, { n: 8 }), cy(0.1, 0.09, 'ffcf80', -0.4, 0.755, 0.02, { n: 8, ...glow }), ...many(8, (i) => b(0.014, 0.09, 0.014, '4d5663', -0.4 + 0.102 * Math.cos((i * 45 + 22) * RAD), 0.755, 0.02 + 0.102 * Math.sin((i * 45 + 22) * RAD))), k(0.13, 0.05, 0.05, '4d5663', -0.4, 0.843, 0.02), rod([-0.4, 0.88, 0.02], [-0.4, 1.06, 0.02], 0.007, 'aab4c2', metal), s(0.016, 'ff3b30', -0.4, 1.06, 0.02, glow),
  ...many(5, (i) => rod([0.44 + (i % 2) * 0.06, 0.08 + i * 0.12, 0.08], [0.5 - (i % 2) * 0.06, 0.2 + i * 0.12, 0.08], 0.006, 'aab4c2', { n: 6, ...metal })), ...[0.44, 0.5].map((x) => rod([x, 0.08, 0.08], [x, 0.72, 0.08], 0.01, 'aab4c2', metal)), turn([[0, 0], [0.05, 0.012], [0.09, 0.05], [0.084, 0.052], [0.045, 0.02], [0, 0.012]], 'e3e8ee', [0.47, 0.72, 0.08], { r: [50, 0, 20], f: 'satin' }), s(0.015, 'ff3b30', 0.47, 0.76, 0.12, glow),
  ...many(9, (i) => rod([-0.48 + i * 0.12, 0.07, 0.36], [-0.48 + i * 0.12, 0.23, 0.36], 0.008, '7b8797', metal)), ...[0.12, 0.17, 0.22].map((y) => rod([-0.48, y, 0.36], [0.48, y, 0.36], 0.004, 'aab4c2', { n: 6, ...metal })),
  ...[-0.08, 0.12].map((x) => s(0.014, 'ff3b30', x, 0.105, 0.32, glow)),
]);

// ---------------------------------------------------------------- 14. a lightless maze in cross-section, one glowing rail through it
const darkMaze = () => {
  const a = 0.115, M = ['###########', '#.....#...#', '#.###.#.#.#', '#.#...o.#.#', '#.#.###.#.#', '#...#...#.#', '###.#.###.#', '#o....#...#', '###########'];
  const X = (i) => (i - 5) * a, Y = (r) => 0.16 + (M.length - 1 - r) * a, Q = 'ffd21f';
  const way = [[1, 7], [2, 7], [3, 7], [3, 6], [3, 5], [2, 5], [1, 5], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [5, 2], [5, 3], [6, 3], [7, 3], [7, 2], [7, 1], [8, 1], [9, 1], [9, 2], [9, 3], [9, 4], [9, 5], [9, 6], [9, 7]];
  return game(SW, [
    slab(1.38, 0.76, 0.07, '3d3b58', { rr: 0.06 }), b(1.27, 1.04, 0.05, '2c2a47', 0, 0.09, -0.16),
    ...M.flatMap((row, r) => [...row].map((q, i) => (q === '#' ? b(a * 0.99, a * 0.99, 0.2 + ((i * 7 + r * 5) % 3) * 0.02, ['5a5780', '514e76', '66628e'][(i * 3 + r) % 3], X(i), Y(r) - a / 2, -0.04, { e: 0.012 }) : null))),
    // The rail with its lights, and the four great ones.
    ...way.slice(1).map(([i, r], n) => rod([X(way[n][0]), Y(way[n][1]), -0.09], [X(i), Y(r), -0.09], 0.008, '4fd8ff', glow)), ...way.filter((_, n) => n % 2).map(([i, r]) => s(0.02, Q, X(i), Y(r), -0.07, glow)), ...[[1, 7], [6, 3], [9, 7]].map(([i, r]) => s(0.042, 'fff07a', X(i), Y(r), -0.06, glow)),
    // Before it: a blade in a stone, cold crystals.
    rock(0.0, 0.07, 0.28, 0.12, '77739c', 2), rock(-0.13, 0.06, 0.3, 0.07, '66628e', 4), rock(0.13, 0.06, 0.32, 0.06, '66628e', 5),
    ...put([p([[-0.022, 0], [0.022, 0], [0.026, 0.26], [0, 0.32], [-0.026, 0.26]], 0.014, 'dfe8f5', 0, 0, 0, { r: [0, 0, 180], ...metal }), p([[-0.005, 0.01], [0.005, 0.01], [0.005, 0.25], [-0.005, 0.25]], 0.02, '4fd8ff', 0, 0, 0, { r: [0, 0, 180], ...glow }), p([[-0.09, 0.012], [0, -0.014], [0.09, 0.012], [0.08, 0.03], [0, 0.012], [-0.08, 0.03]], 0.026, 'c79a45', 0, 0.005, 0, metal), rod([0, 0.01, 0], [0, 0.12, 0], 0.012, '8b3a4a'), s(0.022, Q, 0, 0.135, 0, glow)], [0.0, 0.42, 0.28], [0, 14, 6], 1.05),
    ...gem(-0.52, 0.07, 0.26, 0.05, 0.24, '6fe3ff', [0, 0, 12]), ...gem(-0.42, 0.07, 0.32, 0.036, 0.15, 'a5efff', [8, 0, -10]), ...gem(0.52, 0.07, 0.26, 0.05, 0.2, 'b98bff', [0, 0, -12]), ...gem(0.42, 0.07, 0.33, 0.034, 0.13, 'd2b4ff', [10, 0, 8]),
  ]);
};

const banana = (x, y, z, q = 1, r = [0, 0, 0]) => put([t([[-0.05, 0.03, 0], [-0.026, 0.002, 0], [0.01, -0.004, 0], [0.045, 0.02, 0]], 0.015, 0.012, 'ffd92e', { f: 'satin' }), rod([0.044, 0.018, 0], [0.062, 0.042, 0], 0.006, '7d5a2a'), s(0.01, '7d5a2a', -0.051, 0.031, 0)], [x, y, z], r, q);

// ---------------------------------------------------------------- 15. a tilting course in the sky and a goal at the top
const tiltCourse = () => {
  const checks = (n, m, u, v, y, z, c, d) => many(n, (i) => many(m, (j) => b(u, 0.05, v, (i + j) % 2 ? c : d, (i - (n - 1) / 2) * u, y, z + (j - (m - 1) / 2) * v, { e: 0.004, f: 'satin' })));
  return game(SW, [
    ...[[-0.44, 0.125, 0.2, 0.17], [0.4, 0.125, 0.24, 0.17], [0.0, 0.112, 0.32, 0.15], [-0.2, 0.112, -0.12, 0.15], [0.3, 0.118, -0.12, 0.16]].map(([x, y, z, r]) => cloud(x, y, z, r)), 
    k(0.09, 0.05, 0.3, 'f4f1ea', -0.2, 0.08, 0.2), k(0.09, 0.05, 0.56, 'f4f1ea', 0.36, 0.1, -0.08),
    // Low plate, ramp, high plate.
    ...put([checks(4, 4, 0.13, 0.12, 0, 0, '4fc36a', 'a8ec8e'), b(0.54, 0.03, 0.5, '2f7fd1', 0, -0.024, 0), ...[-0.275, 0.275].map((x) => b(0.022, 0.08, 0.5, 'ffcf3a', x, -0.01, 0, gloss))], [-0.26, 0.38, 0.2], [6, 0, -5]),
    ...put([checks(4, 2, 0.1, 0.12, 0, 0, 'ff8a3d', 'ffd98a'), ...[-0.13, 0.13].map((z) => b(0.42, 0.07, 0.02, 'f0523f', 0, -0.012, z, gloss)), b(0.4, 0.03, 0.24, 'c44632', 0, -0.024, 0)], [0.12, 0.49, 0.06], [0, 0, 34]),
    ...put([checks(3, 3, 0.125, 0.12, 0, 0, '4fa5f0', 'bfe3ff'), b(0.39, 0.03, 0.37, '6d4fd1', 0, -0.024, 0)], [0.44, 0.63, -0.04], [3, 0, 0]),
    // The goal: posts, tape, a party ball.
    ...[-0.14, 0.14].map((x) => [cy(0.022, 0.32, 'f0523f', 0.44 + x, 0.67, -0.12, gloss), cy(0.024, 0.05, 'f8f6ee', 0.44 + x, 0.76, -0.12, gloss), cy(0.024, 0.05, 'f8f6ee', 0.44 + x, 0.88, -0.12, gloss)]), b(0.38, 0.1, 0.04, 'ffcf3a', 0.44, 0.98, -0.12, gloss), ...many(7, (i) => b(0.048, 0.035, 0.044, i % 2 ? '33353f' : 'f8f6ee', 0.296 + i * 0.048, i % 2 ? 0.995 : 1.03, -0.12)), rod([0.3, 0.8, -0.12], [0.58, 0.8, -0.12], 0.008, 'ff6aa8', glow), rod([0.44, 0.98, -0.12], [0.44, 0.93, -0.12], 0.006, 'f8f6ee'), s(0.045, 'ff6aa8', 0.44, 0.9, -0.12, gloss), lie(0.045, 0.006, 'ffe26a', 0.44, 0.9, -0.12),
    // The empty ball, bananas in a line and one great bunch.
    s(0.14, 'e8f4ff', -0.3, 0.555, 0.22, clear), stand(0.139, 0.008, 'ff4f5e', -0.3, 0.555, 0.22, { r: [0, 24, 14], ...gloss }), stand(0.139, 0.008, 'f8f6ee', -0.3, 0.555, 0.22, { r: [90, 0, 14], ...gloss }), banana(-0.3, 0.545, 0.22, 1.5, [0, 20, 20]), rod([-0.3, 0.43, 0.22], [-0.3, 0.55, 0.22], 0.006, 'e8f4ff', clear),
    banana(-0.06, 0.45, 0.33, 1.2, [0, 30, 0]), banana(-0.1, 0.45, 0.12, 1.2, [0, -20, 0]), banana(0.12, 0.57, 0.08, 1.2, [0, 0, 34]), banana(0.34, 0.71, 0.05, 1.2, [0, 20, 0]),
    ...[-24, -8, 8, 24].map((r, i) => banana(0.52 + i * 0.012, 0.72, 0.06, 1.5, [0, 70 + r, 80])),
  ]);
};

const box = (x, y, z, w, h, d, ry = 0, c = 'd0a06a') => put([b(w, h, d, c, 0, 0, 0, { e: 0.006 }), b(w * 0.2, h + 0.006, d + 0.006, 'e9d3a6', 0, -0.001, 0)], [x, y, z], ry);
const sofa = (c, d) => [b(0.44, 0.1, 0.2, c, 0, 0.045, 0, soft), b(0.44, 0.2, 0.07, c, 0, 0.1, -0.09, { r: [-6, 0, 0], e: 0.02, ...soft }), b(0.07, 0.16, 0.22, c, 0.225, 0.05, 0.0, { m: 1, e: 0.02, ...soft }), b(0.185, 0.05, 0.17, d, 0.096, 0.14, 0.02, { m: 1, e: 0.016, ...soft }), b(0.17, 0.13, 0.05, d, 0.096, 0.18, -0.05, { m: 1, r: [-10, 0, 0], e: 0.018, ...soft }), k(0.013, 0.018, 0.05, '6b4632', 0.2, 0, 0.07, { m: 1 }), k(0.013, 0.018, 0.05, '6b4632', 0.2, 0, -0.07, { m: 1 })];

// ---------------------------------------------------------------- 16. moving day, done in a hurry
const movingDay = () => game(SW, [
  slab(1.4, 0.86, 0.07, '6cc05a', { rr: 0.1 }), b(1.38, 0.014, 0.34, '7a808c', 0, 0.064, 0.26), ...[-0.5, -0.17, 0.17, 0.5].map((x) => b(0.16, 0.006, 0.022, 'f4efd8', x, 0.076, 0.3)), b(1.38, 0.03, 0.05, 'd9dce2', 0, 0.062, 0.07), 
  // The house: a window and its frame knocked out of the wall.
  ...put([b(0.62, 0.6, 0.26, 'f2b56a', 0, 0, 0), p([[-0.36, 0], [0.36, 0], [0.28, 0.14], [-0.28, 0.14]], 0.34, 'b8504a', 0, 0.6, 0), ...door(-0.14, 0, 0.132, 0.13, 0.24, '3f8fa8', 'fff4e2'), pane(-0.2, 0.36, 0.134, 0.13, 0.13, 'ffe7a6', 'fff4e2'), pane(0.17, 0.05, 0.134, 0.15, 0.15, 'ffe7a6', 'fff4e2'), p([[-0.11, -0.07], [-0.03, -0.1], [0.05, -0.08], [0.12, -0.09], [0.1, 0.02], [0.12, 0.09], [0.02, 0.07], [-0.06, 0.1], [-0.12, 0.06], [-0.09, -0.01]], 0.016, '5b3a34', 0.17, 0.43, 0.13), b(0.1, 0.14, 0.1, '9a5a4a', 0.2, 0.72, -0.04)], [-0.33, 0.066, -0.17], 0, 1.05),
  // The van, its back wide open and overfull.
  ...put([
    b(0.3, 0.36, 0.46, 'f7f4ec', 0, 0.09, -0.08), b(0.306, 0.09, 0.466, '3fb0c8', 0, 0.14, -0.08), b(0.306, 0.02, 0.466, 'ff9a3a', 0, 0.245, -0.08), b(0.26, 0.3, 0.02, '4c4a52', 0, 0.12, -0.306), b(0.012, 0.32, 0.28, 'f7f4ec', 0.185, 0.11, -0.43, { m: 1, r: [0, -18, 0] }),
    p([[0, 0], [0.2, 0], [0.2, 0.09], [0.13, 0.12], [0.07, 0.24], [0, 0.24]], 0.28, '3fb0c8', 0, 0.09, 0.14, { r: [0, -90, 0], ...gloss }), p([[0.02, 0.13], [0.115, 0.13], [0.062, 0.225], [0.02, 0.225]], 0.29, '35475c', 0, 0.09, 0.14, { r: [0, -90, 0], ...gloss }), b(0.24, 0.012, 0.115, '35475c', 0, 0.268, 0.238, { r: [66, 0, 0], ...gloss }), b(0.29, 0.03, 0.03, 'c9ccd2', 0, 0.085, 0.345, metal), cz(0.025, 0.016, 'fff3c4', 0.095, 0.145, 0.342, { m: 1, ...glow }),
    wheel(0.13, 0.065, 0.2, 0.072, 0.05), wheel(0.13, 0.065, -0.2, 0.072, 0.05), b(0.24, 0.016, 0.3, 'aab0be', 0, 0.05, -0.44, { r: [-17, 0, 0], ...metal }),
    box(-0.07, 0.12, -0.32, 0.12, 0.11, 0.1), box(0.07, 0.12, -0.33, 0.1, 0.16, 0.1, 6, 'c08e58'), box(-0.05, 0.23, -0.32, 0.14, 0.1, 0.1, -8),
    // On the roof, tied on: an armchair, a rug, a lamp.
    round(0.045, 0.3, 'c9544a', [0.09, 0.495, -0.08], [0, 0, 0]), ...[-0.15, 0.0].map((z) => cz(0.047, 0.03, 'f4e2b8', 0.09, 0.495, z)), b(0.16, 0.05, 0.14, '8d6fd0', -0.05, 0.45, -0.1, soft), b(0.16, 0.14, 0.04, '8d6fd0', -0.05, 0.47, -0.18, soft), b(0.035, 0.1, 0.14, '8d6fd0', -0.13, 0.455, -0.1, soft), b(0.035, 0.1, 0.14, '8d6fd0', 0.02, 0.455, -0.1, soft),
  ], [0.33, 0.066, 0.1], [0, 62, 0], 1.12),
  // On the lawn and in the air: the sofa balanced on boxes, a fish tank, a plant.
  box(-0.42, 0.075, 0.3, 0.16, 0.13, 0.14, 10), box(-0.22, 0.075, 0.3, 0.14, 0.11, 0.14, -8, 'c08e58'), ...put(sofa('e8574a', 'f07a66'), [-0.33, 0.2, 0.29], [0, 12, 6], 0.98),
  ...put([k(0.045, 0.06, 0.08, 'c9683c', 0, 0, 0), ...many(6, (i) => t([[0, 0.07, 0], [0.05 * Math.cos(i), 0.17, 0.05 * Math.sin(i)], [0.11 * Math.cos(i), 0.15 + (i % 2) * 0.05, 0.11 * Math.sin(i)]], 0.018, 0.004, i % 2 ? '4fa845' : '63c052'))], [0.02, 0.075, 0.36], 0, 1.1),
]);

// ---------------------------------------------------------------- 17. a kitchen that has split down the middle
const splitKitchen = () => {
  const W = 'f4f1ea', S = 'c9ced8', unit = (x, z, c, h = 0.2) => [b(0.2, h, 0.2, c, x, 0.12, z), b(0.21, 0.026, 0.21, 'e6d2ae', x, 0.12 + h, z, gloss)], top = 0.346;
  const plate = (x, y, z, q = 1) => k(0.035 * q, 0.062 * q, 0.012, W, x, y, z, gloss);
  return game(PS5, [
    // Two halves of floor on hot rock.
    slab(1.38, 0.84, 0.05, '6b2f2a', { rr: 0.1 }), b(0.13, 0.03, 0.8, 'ff7a2a', 0.0, 0.04, 0.06, glow), ...[[-0.36, 1], [0.36, 0]].map(([x, q]) => [b(0.6, 0.075, 0.76, '8d5a48', x, 0.04, 0.06), ...many(4, (i) => many(5, (j) => b(0.146, 0.012, 0.146, (i + j + q) % 2 ? 'f0e3c8' : '6fc0b8', x - 0.222 + i * 0.148, 0.11, -0.236 + j * 0.148, { e: 0.003 })))]),
    // Back run: hob with pans, one alight; hood; a window hatch.
    ...unit(-0.56, -0.2, 'e8574a'), ...unit(-0.35, -0.2, S), ...unit(-0.14, -0.2, 'e8574a'), ...[-0.35].map((x) => [b(0.14, 0.1, 0.012, '3a3d46', x, 0.16, -0.098, gloss), b(0.12, 0.012, 0.016, 'f4f1ea', x, 0.275, -0.09, metal), ...[-0.06, -0.02, 0.02, 0.06].map((d) => cz(0.01, 0.014, '3a3d46', x + d, 0.31, -0.092, { n: 10 }))]),
    k(0.085, 0.095, 0.022, '43464f', -0.35, top, -0.2, metal), rod([-0.27, 0.36, -0.17], [-0.14, 0.375, -0.12], 0.011, '2f3138'), ...flame(-0.35, top + 0.01, -0.21, 1.35), ...flame(-0.4, top + 0.01, -0.17, 0.8), ...flame(-0.3, top + 0.01, -0.17, 0.85),
    cy(0.075, 0.1, S, -0.56, top, -0.2, { n: 22, ...metal }), cy(0.07, 0.008, 'e8743a', -0.56, top + 0.096, -0.2), ...[-1, 1].map((v) => rod([-0.56 + v * 0.07, top + 0.07, -0.2], [-0.56 + v * 0.1, top + 0.07, -0.2], 0.01, '2f3138')), rod([-0.55, top + 0.06, -0.19], [-0.5, top + 0.22, -0.15], 0.008, 'c08e58'),
    p([[-0.17, 0], [0.17, 0], [0.09, 0.14], [0.09, 0.3], [-0.09, 0.3], [-0.09, 0.14]], 0.16, S, -0.42, 0.79, -0.25, metal), b(0.36, 0.03, 0.18, 'aab0be', -0.42, 0.775, -0.25, metal), ...[-0.62, -0.08].map((x) => b(0.03, 0.82, 0.03, 'aab0be', x, 0.11, -0.31, metal)), b(0.57, 0.03, 0.03, 'aab0be', -0.35, 0.91, -0.31, metal),
    // Right half: chopping, sink of plates, serving belt.
    ...unit(0.2, -0.2, '4fa5c8'), ...unit(0.41, -0.2, S), ...unit(0.62 - 0.01, -0.2, '4fa5c8'), b(0.15, 0.016, 0.13, 'b9854e', 0.2, top, -0.2), s(0.035, 'e8433c', 0.17, top + 0.045, -0.2, gloss), ...[0.215, 0.235, 0.255].map((x) => cx(0.028, 0.008, '7cc552', x, top + 0.042, -0.19, { n: 14 })), p([[0, 0], [0.1, 0], [0.11, 0.03], [0, 0.034]], 0.007, 'e9eef5', 0.2, top + 0.02, -0.14, { r: [0, 8, 6], ...metal }), rod([0.2, top + 0.035, -0.139], [0.14, top + 0.03, -0.13], 0.01, '2f3138'),
    b(0.15, 0.02, 0.14, '5b6472', 0.41, top - 0.008, -0.2), blob([0.066, 0.03, 0.06], 'f4fbff', [0.41, top + 0.015, -0.2], soft), t([[0.41, top, -0.28], [0.41, top + 0.16, -0.28], [0.41, top + 0.17, -0.22], [0.41, top + 0.11, -0.2]], 0.011, 0.009, 'e9eef5', metal), ...many(5, (i) => plate(0.61, top + i * 0.014, -0.2, 1.15)),
    ...[0.16, 0.66].map((x) => b(0.03, 0.84, 0.03, 'aab0be', x, 0.11, -0.31, metal)), b(0.53, 0.03, 0.12, 'b9854e', 0.41, 0.72, -0.27), ...[0.24, 0.35, 0.47, 0.58].map((x, i) => [cy(0.036, 0.075, ['f0b93c', 'e8574a', '7cc552', 'f0e3c8'][i], x, 0.75, -0.27, { n: 14 }), cy(0.038, 0.014, W, x, 0.822, -0.27, { n: 14 })]), b(0.53, 0.02, 0.02, 'aab0be', 0.41, 0.93, -0.31, metal),
    // The front counters: burgers up, an extinguisher, onions.
    ...unit(-0.5, 0.28, 'e8574a', 0.14), ...unit(-0.29, 0.28, 'e8574a', 0.14), plate(-0.5, 0.286, 0.28, 1.5), dome(0.055, 'e0953f', -0.5, 0.348, 0.28, { ky: 0.8, ...gloss }), cy(0.058, 0.014, '7a4128', -0.5, 0.32, 0.28), cy(0.062, 0.009, '7cc552', -0.5, 0.334, 0.28), cy(0.056, 0.02, 'e0953f', -0.5, 0.3, 0.28), plate(-0.29, 0.286, 0.28, 1.5), ...[-0.03, 0.0, 0.03].map((d, i) => s(0.03, ['e8433c', '7cc552', 'ffcf3a'][i], -0.29 + d, 0.315 + (i % 2) * 0.012, 0.28 + (i % 2) * 0.02, gloss)),
    b(0.44, 0.12, 0.2, S, 0.4, 0.12, 0.28, metal), b(0.4, 0.022, 0.16, '43464f', 0.4, 0.234, 0.28), ...many(8, (i) => b(0.016, 0.026, 0.16, '6b7079', 0.225 + i * 0.05, 0.234, 0.28)), plate(0.3, 0.262, 0.28, 1.4), b(0.07, 0.03, 0.06, 'f0c96a', 0.3, 0.274, 0.28, { r: [0, 20, 0] }), plate(0.5, 0.262, 0.28, 1.4), dome(0.045, 'e8743a', 0.5, 0.274, 0.28, { ky: 0.6 }),
    cy(0.04, 0.15, 'd8242c', -0.12, 0.12, 0.33, gloss), dome(0.04, 'd8242c', -0.12, 0.27, 0.33, gloss), b(0.03, 0.03, 0.03, '2f3138', -0.12, 0.3, 0.33), t([[-0.12, 0.32, 0.33], [-0.05, 0.3, 0.34], [-0.06, 0.18, 0.36]], 0.009, 0.012, '2f3138'),
  ]);
};

/** A low coupe, nose to +z. */
const coupe = (c, dark = '2a2c33', rim = 'dfe3ea') => [
  hull([[-0.45, 0.17, 0.09, 0.21, 4], [-0.38, 0.2, 0.05, 0.235, 4], [-0.05, 0.19, 0.045, 0.2, 4], [0.28, 0.195, 0.045, 0.18, 3.8], [0.42, 0.165, 0.055, 0.135, 3.4], [0.47, 0.11, 0.065, 0.1, 3]], c, gloss),
  hull([[-0.32, 0.1, 0.19, 0.235, 3], [-0.14, 0.135, 0.17, 0.315, 3.2], [0.06, 0.125, 0.16, 0.28, 3], [0.22, 0.1, 0.15, 0.18, 2.8]], '26333f', gloss), hull([[-0.2, 0.1, 0.27, 0.306, 3], [-0.1, 0.108, 0.28, 0.322, 3.2], [0.0, 0.1, 0.27, 0.312, 3]], c, gloss),
  wheel(0.175, 0.09, 0.28, 0.088, 0.06, rim), wheel(0.18, 0.093, -0.27, 0.093, 0.07, rim), blob([0.045, 0.013, 0.045, 2.4], 'f4f8ff', [0.12, 0.15, 0.375], { r: [22, 14, 0], m: 1, f: 'glow' }), b(0.26, 0.03, 0.03, dark, 0, 0.062, 0.445), b(0.28, 0.02, 0.014, 'ff3b3b', 0, 0.18, -0.446, glow),
  b(0.38, 0.014, 0.08, dark, 0, 0.3, -0.42), b(0.014, 0.09, 0.05, dark, 0.12, 0.215, -0.41, { m: 1 }), b(0.012, 0.045, 0.1, dark, 0.2, 0.13, -0.09, { m: 1 }), blob([0.028, 0.017, 0.02, 2.6], c, [0.18, 0.228, 0.09], { m: 1, ...gloss }), ...[-0.045, 0.045].map((x) => b(0.032, 0.006, 0.24, 'f4f1ea', x, 0.176, 0.27, { r: [10, 0, 0], ...gloss })),
];

// ---------------------------------------------------------------- 18. the workshop: a sports car up on the lift
const workshop = () => {
  const R = 'e23a34';
  return game(SW, [
    slab(1.4, 0.86, 0.05, '8d939f', { rr: 0.03, f: 'satin' }), ...[-0.34, 0.34].map((x) => b(0.014, 0.008, 0.62, 'ffcf3a', x * 1.25, 0.046, 0.12)), ...[-0.18, 0.43].map((z) => b(0.86, 0.008, 0.014, 'ffcf3a', 0, 0.046, z)),
    b(1.34, 0.98, 0.04, '555c6b', 0, 0.045, -0.3), ...[0.98].map((y) => b(1.36, 0.05, 0.08, R, 0, y, -0.29)), ...[-0.4, 0, 0.4].map((x) => [b(0.3, 0.022, 0.05, 'aab0be', x, 0.9, -0.255, metal), b(0.27, 0.014, 0.04, 'f4fbff', x, 0.89, -0.25, glow)]),
    // The two-post lift.
    ...[-0.5, 0.5].map((x) => [b(0.075, 0.82, 0.09, '2f7fd1', x, 0.045, 0.06, gloss), b(0.13, 0.03, 0.18, '2f7fd1', x, 0.045, 0.06), b(0.09, 0.09, 0.11, 'ffcf3a', x, 0.36, 0.06), ...[-1, 1].map((v) => rod([x, 0.375, 0.06], [x * 0.56, 0.375, 0.06 + v * 0.06], 0.02, 'ffcf3a', metal)), b(0.05, 0.02, 0.06, 'c9ccd2', x, 0.866, 0.06)]), b(1.02, 0.03, 0.05, '2f7fd1', 0, 0.86, 0.06, gloss),
    ...put(coupe('f28a1e'), [0, 0.375, 0.08], [0, 68, 0], 0.93),
    // Tool chest, bench, wall of spanners, tyres.
    b(0.24, 0.26, 0.15, R, -0.5, 0.07, -0.2, gloss), ...many(5, (i) => [b(0.21, 0.038, 0.014, 'f0574a', -0.5, 0.085 + i * 0.048, -0.122), b(0.12, 0.008, 0.02, 'e9eef5', -0.5, 0.108 + i * 0.048, -0.114, metal)]), ...[-0.08, 0.08].map((x) => cx(0.02, 0.02, '2b2d33', -0.5 + x, 0.062, -0.15, { n: 10 })),
    ...many(4, (i) => { const x = -0.6 + i * 0.05; return [rod([x, 0.48, -0.268], [x, 0.6 + i * 0.02, -0.268], 0.007, 'e9eef5', { n: 8, ...metal }), cz(0.016, 0.012, 'e9eef5', x, 0.61 + i * 0.02, -0.268, { n: 6, ...metal }), cz(0.014, 0.012, 'e9eef5', x, 0.475, -0.268, { n: 6, ...metal })]; }), ...many(3, (i) => cy(0.09, 0.055, '2f3138', 0.52, 0.048 + i * 0.056, -0.18, { n: 22, f: 'rubber' })), cy(0.05, 0.06, 'dfe3ea', 0.52, 0.155, -0.18, metal), stand(0.09, 0.024, '2f3138', 0.44, 0.7, -0.26, { f: 'rubber' }), cz(0.07, 0.03, 'dfe3ea', 0.44, 0.7, -0.26, { n: 22, ...metal }),
    // An engine on a trolley, a jack, a cone.
    ...put([b(0.22, 0.02, 0.16, R, 0, 0.05, 0), ...[-0.09, 0.09].map((x) => [cx(0.02, 0.02, '2b2d33', x, 0.022, 0.06, { n: 10 }), cx(0.02, 0.02, '2b2d33', x, 0.022, -0.06, { n: 10 })]), b(0.14, 0.09, 0.1, 'aab0be', 0, 0.07, 0, metal), ...[-1, 1].map((v) => b(0.15, 0.05, 0.045, 'f28a1e', 0, 0.15, v * 0.04, { r: [v * 28, 0, 0] })), ...[-0.045, 0, 0.045].map((x) => cy(0.012, 0.045, 'e9eef5', x, 0.18, 0, { n: 10, ...metal })), cx(0.04, 0.02, '3a3d46', 0.08, 0.12, 0, metal)], [-0.24, 0.045, 0.34], 20, 1.1),
    k(0.05, 0.012, 0.13, 'ff8a3a', 0.4, 0.05, 0.38), b(0.1, 0.012, 0.1, 'ff8a3a', 0.4, 0.046, 0.38), k(0.034, 0.025, 0.025, 'f4f1ea', 0.4, 0.1, 0.38), t([[0.05, 0.055, 0.42], [0.15, 0.052, 0.46], [0.24, 0.052, 0.38], [0.14, 0.052, 0.33], [0.05, 0.055, 0.42]], 0.009, 0.009, '3f8fe0'),
  ]);
};

// ---------------------------------------------------------------- 19. scorched ground, a burning blade, the other world hanging near
const burningBlade = () => {
  const E = 'ff6a2a';
  return game(PS5, [
    isle(1.38, 0.84, 0.1, '6a4a42', { seed: 1.9 }), ...[[-0.55, 0.3, -0.2, 0.18, 0.04, 0.3], [0.56, 0.3, 0.2, 0.2, 0.05, 0.28], [-0.34, -0.06, -0.12, 0.1, -0.04, 0.24], [0.4, -0.1, 0.16, 0.06, 0.03, 0.22]].map((q) => t([[q[0], 0.098, q[1]], [q[2], 0.1, q[3]], [q[4], 0.1, q[5]]], 0.018, 0.012, E, glow)),
    // The other world: blue, ringed, brought close.
    ...put([cz(0.4, 0.05, '4a7fd8', 0, 0, 0, { n: 44 }), cut(many(28, (i) => [0.4 * Math.cos(i * 12.857 * RAD) * (i > 14 ? 1 : 1), 0.4 * Math.sin(i * 12.857 * RAD)]).map(([u, v]) => [u * 0.8 + 0.06, v * 0.8 - 0.05]), 0.056, '78b0f0', [0, 0, 0], { e: 0.002, f: 'matte' }), ...[[-0.14, 0.14, 0.1], [0.14, -0.05, 0.12], [-0.05, -0.17, 0.08], [0.17, 0.2, 0.06]].map(([u, v, r]) => cz(r, 0.062, 'cfe6ff', u, v, 0, { n: 9 })), halo(0.56, 0.017, 'ffd98a', 0, 0, 0, 14, 0.24, glow), halo(0.49, 0.009, 'fff0cc', 0, 0, 0, 14, 0.24, glow)], [0.1, 0.88, -0.22]), k(0.16, 0.05, 0.5, '5a3e3a', 0.12, 0.08, -0.24),
    // A keep on the left, burnt trees on the right.
    ...turret(-0.5, 0.08, -0.12, 0.09, 0.4, '8d6a5c', 'b0412f'), ...turret(-0.3, 0.08, -0.2, 0.07, 0.3, '7d5c50', 'b0412f'), b(0.2, 0.22, 0.08, '7d5c50', -0.4, 0.08, -0.15), ...[[-0.46, 0.2], [-0.36, 0.2]].map(([x, y]) => b(0.024, 0.05, 0.014, 'ffb35c', x, y, -0.108, glow)),
    ...[[0.52, -0.06, 0.42], [0.38, -0.18, 0.32]].map(([x, z, h]) => [t([[x, 0.08, z], [x + 0.03, 0.08 + h * 0.5, z], [x - 0.02, 0.08 + h, z]], 0.034, 0.008, '4d3a38'), t([[x + 0.025, 0.08 + h * 0.45, z], [x + 0.1, 0.08 + h * 0.65, z], [x + 0.12, 0.08 + h * 0.85, z]], 0.018, 0.004, '4d3a38'), t([[x + 0.02, 0.08 + h * 0.6, z], [x - 0.07, 0.08 + h * 0.74, z]], 0.014, 0.004, '4d3a38')]),
    // The blade, point down in a cairn, all fire.
    ...put([
      p([[-0.045, 0], [0.045, 0], [0.052, 0.38], [0.02, 0.5], [0, 0.54], [-0.02, 0.5], [-0.052, 0.38]], 0.022, 'ffb23c', 0, 0, 0, { r: [0, 0, 180], ...glow }), p([[-0.016, 0], [0.016, 0], [0.016, 0.44], [0, 0.48], [-0.016, 0.44]], 0.034, 'fff0b0', 0, 0, 0, { r: [0, 0, 180], ...glow }),
      p([[-0.14, 0.03], [-0.05, -0.02], [0.05, -0.02], [0.14, 0.03], [0.12, 0.055], [0.04, 0.03], [-0.04, 0.03], [-0.12, 0.055]], 0.045, '4a4a58', 0, 0, 0, metal), p(ngon(0.034, 6), 0.06, 'ff3d2a', 0, 0.006, 0, glow), rod([0, 0.03, 0], [0, 0.19, 0], 0.017, '7a3028'), s(0.028, 'd9a441', 0, 0.2, 0, metal),
      ...[[-0.06, -0.12, 0.9], [0.065, -0.2, 1.05], [-0.07, -0.3, 1.15], [0.06, -0.36, 1.0], [0.0, -0.1, 0.8]].map(([x, y, q], i) => flame(x, y - 0.04, -0.012 + (i % 2) * 0.01, q)),
    ], [0.02, 0.68, 0.24], [0, 12, -5], 1.05),
    ...[[0.02, 0.26, 0.12], [-0.12, 0.28, 0.08], [0.15, 0.27, 0.085], [0.05, 0.36, 0.06]].map(([x, z, r], i) => rock(x, 0.08, z, r, i % 2 ? '7d5c50' : '8d6a5c', i + 1)), ...[[-0.42, 0.3], [0.44, 0.24], [0.3, 0.36], [-0.24, 0.38]].map(([x, z], i) => flame(x, 0.09, z, 0.45 + (i % 2) * 0.15)),
  ]);
};

// ---------------------------------------------------------------- 20. the great stone ball on its way to the gate
const boulder = () => game(SW, [
  slab(1.4, 0.86, 0.08, '7dbb52', { rr: 0.12 }),
  // A walled road running down from the left.
  p([[-0.66, 0.06], [0.24, 0.06], [0.24, 0.1], [-0.66, 0.62]], 0.34, 'c9b48c', 0, 0, 0.14), ...[-0.045, 0.325].map((z) => p([[-0.66, 0.06], [0.24, 0.06], [0.24, 0.16], [-0.66, 0.68]], 0.035, 'e6d6b4', 0, 0, z)), ...many(6, (i) => b(0.06, 0.06, 0.04, 'e6d6b4', -0.6 + i * 0.15, 0.635 - i * 0.087, 0.325, { r: [0, 0, -30] })), ...many(4, (i) => p(arch(0.13, 0.2 - i * 0.045), 0.02, '9c8560', -0.55 + i * 0.19, 0.08, 0.34)),
  // The ball, scarred and veined, grinding along.
  ...put([s(0.24, 'a4a6ab', 0, 0, 0), ...many(12, (i) => { const u = i * 137.5 * RAD, v = Math.asin(-0.85 + (i / 11) * 1.7), q = [Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)]; return blob([0.055 + (i % 3) * 0.014, 0.05, 0.022, 2.6], i % 2 ? '8d9096' : 'b9bbc0', q.map((n) => n * 0.232), { r: [-v / RAD, 90 - u / RAD, i * 30], f: 'matte' }); }), t([[-0.16, 0.12, 0.145], [-0.06, 0.06, 0.228], [0.0, 0.09, 0.225], [0.08, -0.02, 0.232], [0.12, -0.12, 0.175]], 0.008, 0.006, '5f6268'), t([[0.0, 0.09, 0.227], [0.05, 0.17, 0.165], [0.03, 0.22, 0.1]], 0.007, 0.004, '5f6268')], [-0.23, 0.66, 0.14], [0, 0, -20]),
  // The gate with its doors broken in, towers, a siege engine, splinters.
  ...turret(0.33, 0.07, -0.18, 0.095, 0.56, 'd9c6a0', '3d6fb0'), ...turret(0.62, 0.07, 0.16, 0.095, 0.5, 'd9c6a0', '3d6fb0'), ...put([gate(0.42, 0.42, 0.1, 0.2, 0.3, 'cbb68e', 0, 0, 0), ...many(4, (i) => b(0.06, 0.055, 0.1, 'd9c6a0', -0.15 + i * 0.1, 0.415, 0)), p([[0, 0], [0.1, 0], [0.1, 0.12], [0.06, 0.1], [0.05, 0.2], [0, 0.22]], 0.024, '8a5a34', -0.1, 0, 0.05, { r: [0, -40, 0] }), p([[0, 0], [0.1, 0], [0.1, 0.24], [0.05, 0.2], [0.03, 0.12], [0, 0.1]], 0.024, '8a5a34', 0.03, 0, 0.08, { r: [0, 50, 0] })], [0.48, 0.07, -0.01], -50), ...flag(0.33, 0.86, -0.18, 0.12, 'f0b93c', 0.1), ...flag(0.62, 0.8, 0.16, 0.12, 'f0b93c', 0.08, -1),
  ...[[0.32, 0.36, 20], [0.4, 0.42, -40], [0.24, 0.42, 70]].map(([x, z, a]) => b(0.14, 0.018, 0.03, 'a06c40', x, 0.078, z, { r: [0, a, 8] })), rock(0.5, 0.075, 0.38, 0.045, 'cbb68e', 3), rock(0.33, 0.075, 0.27, 0.035, 'cbb68e', 5),
  ...put([b(0.05, 0.04, 0.3, '8a5a34', 0.07, 0.05, 0, { m: 1 }), rod([-0.08, 0.05, 0.08], [-0.02, 0.24, 0], 0.014, 'a06c40'), rod([0.08, 0.05, 0.08], [0.02, 0.24, 0], 0.014, 'a06c40'), rod([-0.08, 0.05, -0.08], [-0.02, 0.24, 0], 0.014, 'a06c40'), rod([0.08, 0.05, -0.08], [0.02, 0.24, 0], 0.014, 'a06c40'), rod([0, 0.12, 0.16], [0, 0.42, -0.14], 0.013, 'c08e58'), b(0.08, 0.08, 0.08, '6d6a66', 0, 0.07, 0.16), k(0.02, 0.05, 0.03, '6d6a66', 0, 0.41, -0.145), wheel(0.1, 0.05, 0.1, 0.05, 0.02, 'c08e58'), wheel(0.1, 0.05, -0.1, 0.05, 0.02, 'c08e58')], [-0.02, 0.07, -0.24], 70, 0.95),
]);

// ---------------------------------------------------------------- 21. a little hillside café with wings on its roof
const hillCafe = () => {
  const W = 'fff4e0', wood = '9a6440', roof = '4fae9c';
  return game(SW, [
    isle(1.36, 0.84, 0.09, '7fca5e', { seed: 2.1 }), isle(0.9, 0.5, 0.17, '93d66e', { seed: 1.3, x: -0.12, z: -0.06 }),
    // Round house, thatched like a scaled back, two wings, a tail of a chimney.
    ...put([
      cy(0.27, 0.34, W, 0, 0, 0, { n: 28 }), ...many(9, (i) => { const a = i * 40 * RAD; return b(0.03, 0.34, 0.03, wood, 0.27 * Math.sin(a + 0.35), 0, 0.27 * Math.cos(a + 0.35), { r: [0, i * 40 + 20, 0] }); }),
      ...[0, 1, 2, 3].map((i) => k(0.36 - i * 0.085, 0.24 - i * 0.075, 0.115, i % 2 ? '5fc0ad' : roof, 0, 0.32 + i * 0.085, 0)), ...many(5, (i) => p([[-0.03, 0], [0.03, 0], [0, 0.07]], 0.02, 'ffc65c', 0, 0.38 + i * 0.075, 0.33 - i * 0.075, { r: [-40, 0, 0] })),
      ...[-1, 1].map((v) => p([[0, 0], [0.12, 0.1], [0.3, 0.2], [0.27, 0.09], [0.31, 0.02], [0.2, 0.0], [0.18, -0.07], [0.08, -0.05]].map(([u, w]) => [u * v, w]), 0.02, 'ff9f6a', v * 0.17, 0.5, -0.02, { r: [0, v * 14, 0] })),
      door(0, 0, 0.276, 0.13, 0.22, 'd8695a', wood), b(0.06, 0.05, 0.014, 'ffe7a6', 0, 0.13, 0.29, glow), ...[-0.17, 0.17].map((x) => [cz(0.05, 0.03, wood, x, 0.19, 0.212), cz(0.038, 0.034, 'ffe7a6', x, 0.19, 0.216, glow)]), ...many(6, (i) => b(0.052, 0.014, 0.13, i % 2 ? W : 'ff7f7a', -0.13 + i * 0.052, 0.255, 0.33, { r: [22, 0, 0] })),
      b(0.08, 0.2, 0.08, 'b98a72', 0.2, 0.42, -0.12), s(0.035, 'f4f1ea', 0.2, 0.65, -0.12, soft), s(0.045, 'f4f1ea', 0.225, 0.71, -0.12, soft),
    ], [-0.18, 0.165, -0.06], 12, 1.05),
    // The terrace: a table laid for lunch under a parasol, stools of tree stump.
    ...put([cy(0.17, 0.024, 'd6a06a', 0, 0.17, 0, { n: 28 }), k(0.03, 0.022, 0.17, wood, 0, 0, 0), rod([0, 0.19, 0], [0, 0.56, 0], 0.01, W), k(0.24, 0.0, 0.11, 'ff7f7a', 0, 0.5, 0), ...many(4, (i) => { const a = i * 90 * RAD; return t([[0, 0.615, 0], [0.12 * Math.cos(a), 0.562, 0.12 * Math.sin(a)], [0.238 * Math.cos(a), 0.504, 0.238 * Math.sin(a)]], 0.008, 0.026, W); }),
      k(0.034, 0.06, 0.02, 'fafafa', 0.07, 0.194, 0.08), s(0.036, 'ffd23c', 0.07, 0.217, 0.08, { ky: 0.5 }), b(0.03, 0.01, 0.008, 'e8433c', 0.07, 0.232, 0.09), k(0.034, 0.055, 0.02, 'fafafa', -0.08, 0.194, 0.06), ...[0, 1, 2].map((i) => cy(0.038, 0.012, 'e0a856', -0.08, 0.21 + i * 0.012, 0.06)), b(0.016, 0.01, 0.016, 'fff0a0', -0.08, 0.246, 0.06), k(0.028, 0.034, 0.045, '7fc6e8', -0.02, 0.194, 0.12, gloss),
      ...[[-0.2, 0.12], [0.22, 0.08]].map(([x, z]) => [cy(0.06, 0.1, wood, x, 0, z), cy(0.05, 0.006, 'e6c391', x, 0.098, z)])], [0.4, 0.085, 0.24], 0, 1.08),
    // Kitchen garden, a post box, steps.
    ...many(3, (i) => cy(0.06, 0.022, 'd9cdb8', -0.12 + i * 0.03, 0.155 - i * 0.022, 0.24 + i * 0.09)), b(0.24, 0.04, 0.13, '7c5236', -0.44, 0.09, 0.3), ...many(3, (i) => [s(0.036, ['ff8a3a', 'e8433c', 'ff8a3a'][i], -0.51 + i * 0.07, 0.15, 0.3, gloss), rod([-0.51 + i * 0.07, 0.17, 0.3], [-0.5 + i * 0.07, 0.205, 0.3], 0.006, '4fa845')]),
    ...tree(0.54, 0.08, -0.18, 0.56, '9ad860', '6cb84e'), ...tuft(-0.6, 0.09, 0.14), ...tuft(0.12, 0.09, 0.4), ...lamp(0.12, 0.085, 0.16, 0.26, 'ffe2a0', '8a6a4c'),
  ]);
};

// ---------------------------------------------------------------- 22. a camper van on a summer road trip
const roadTrip = () => {
  const R = 'e0303a', W = 'f7f4ec';
  return game(SW, [
    slab(1.4, 0.86, 0.07, 'f0c96a', { rr: 0.1 }), b(1.38, 0.014, 0.36, '6b7180', 0, 0.064, 0.2), ...[-0.5, -0.1, 0.3].map((x) => b(0.2, 0.006, 0.022, W, x, 0.076, 0.33)),
    // Low sun, sea of heat, a far city wheel.
    ...[['ff6a5c', 0.72], ['ff964a', 0.62], ['ffc94e', 0.51]].map(([c, r], i) => p(many(23, (n) => [r * Math.cos((n / 22) * Math.PI), 1.25 * r * Math.sin((n / 22) * Math.PI)]), 0.04, c, 0.0, 0.06, -0.3 + i * 0.012, glow)),
    ...put([stand(0.2, 0.012, W, 0, 0.27, 0), stand(0.13, 0.006, W, 0, 0.27, 0), ...many(6, (i) => rod([0.2 * Math.cos(i * 30 * RAD), 0.27 + 0.2 * Math.sin(i * 30 * RAD), 0], [-0.2 * Math.cos(i * 30 * RAD), 0.27 - 0.2 * Math.sin(i * 30 * RAD), 0], 0.005, W, { n: 6 })), ...many(12, (i) => cz(0.024, 0.04, i % 2 ? R : '3f8fe0', 0.2 * Math.cos(i * 30 * RAD), 0.27 + 0.2 * Math.sin(i * 30 * RAD), 0, { n: 10 })), rod([-0.12, 0, 0.02], [0, 0.27, 0.02], 0.011, R), rod([0.12, 0, 0.02], [0, 0.27, 0.02], 0.011, R)], [-0.46, 0.06, -0.2], 0, 1.35),
    ...block(0.52, -0.2, 0.17, 0.14, 0.44, '8d7fb0', { y: 0.065, lit: 'fff0b0' }), ...block(0.36, -0.22, 0.13, 0.12, 0.3, 'a08fc0', { y: 0.065, rows: 3, cols: 2, lit: 'fff0b0' }),
    // The camper: over-cab bunk, stripe, awning, luggage.
    ...put([
      p([[-0.42, 0.06], [0.27, 0.06], [0.42, 0.06], [0.43, 0.18], [0.36, 0.2], [0.31, 0.33], [0.4, 0.36], [0.4, 0.47], [0.36, 0.49], [-0.42, 0.49]], 0.32, W, 0, 0, 0, { r: [0, -90, 0], e: 0.02, f: 'gloss' }), ...[-1, 1].map((v) => p([[-0.42, 0.17], [0.42, 0.17], [0.425, 0.2], [0.15, 0.22], [-0.05, 0.3], [-0.42, 0.3]], 0.01, R, v * 0.161, 0, 0, { r: [0, -90, 0] })),
      ...[-1, 1].map((v) => [p([[0.12, 0.225], [0.335, 0.215], [0.3, 0.325], [0.12, 0.325]], 0.012, '35475c', v * 0.164, 0, 0, { r: [0, -90, 0], ...gloss }), b(0.012, 0.1, 0.2, '35475c', v * 0.164, 0.33, -0.2, gloss), b(0.012, 0.08, 0.12, '35475c', v * 0.164, 0.385, 0.2, gloss)]), b(0.012, 0.3, 0.13, 'd9dce2', 0.166, 0.07, 0.03),
      b(0.27, 0.12, 0.012, '35475c', 0, 0.2, 0.352, { r: [-22, 0, 0], ...gloss }), b(0.33, 0.04, 0.05, '3f434e', 0, 0.05, 0.42), b(0.16, 0.05, 0.014, '3f434e', 0, 0.105, 0.43), cz(0.028, 0.02, 'fff3c4', 0.12, 0.135, 0.43, { m: 1, ...glow }), b(0.05, 0.035, 0.014, 'ff5a4a', 0.12, 0.13, -0.424, { m: 1, ...glow }), cx(0.075, 0.02, '3f434e', 0.155, 0.085, 0.27, { m: 1 }), cx(0.075, 0.02, '3f434e', 0.155, 0.085, -0.25, { m: 1 }), wheel(0.145, 0.07, 0.27, 0.068, 0.045), wheel(0.145, 0.07, -0.25, 0.068, 0.045),
      // Roof: cases, a board, a cooler; the striped awning.
      b(0.15, 0.07, 0.11, 'b5733f', -0.05, 0.5, -0.26), b(0.13, 0.06, 0.12, '3f8fe0', 0.08, 0.5, -0.12), ...[-0.26].map((z) => b(0.02, 0.074, 0.114, 'e6c391', -0.05, 0.5, z)), p([[-0.34, 0], [-0.2, 0.05], [0.12, 0.055], [0.3, 0], [0.12, -0.055], [-0.2, -0.05]], 0.022, 'ffd23c', -0.07, 0.515, 0.06, { r: [90, 0, 90], o: 1, ...gloss }), ...many(6, (i) => b(0.17, 0.012, 0.07, i % 2 ? W : R, 0.24, 0.42, -0.35 + i * 0.07, { r: [0, 0, -14] })), ...[-0.36, 0.01].map((z) => rod([0.32, 0.02, z], [0.32, 0.405, z], 0.007, 'c9ccd2', metal)),
    ], [0.0, 0.075, 0.12], [0, 66, 0], 1.12),
    // Camp things: folding chair, grill, cooler.
    ...put([b(0.12, 0.014, 0.11, R, 0, 0.085, 0, soft), b(0.12, 0.12, 0.014, R, 0, 0.09, -0.06, { r: [-14, 0, 0], ...soft }), ...[-0.055, 0.055].map((x) => [rod([x, 0, 0.06], [x, 0.16, -0.05], 0.006, 'c9ccd2', metal), rod([x, 0, -0.06], [x, 0.09, 0.055], 0.006, 'c9ccd2', metal)])], [0.55, 0.07, 0.4], -30, 1.15), ...put([turn([[0, 0], [0.05, 0.012], [0.075, 0.05], [0.07, 0.052], [0, 0.04]], '4a4d55', [0, 0.1, 0], { f: 'satin' }), ...[90, 210, 330].map((a) => rod([0.03 * Math.cos(a * RAD), 0.11, 0.03 * Math.sin(a * RAD)], [0.065 * Math.cos(a * RAD), 0, 0.065 * Math.sin(a * RAD)], 0.006, 'c9ccd2', metal)), cy(0.066, 0.006, 'ff8a3a', 0, 0.144, 0, glow), ...[-0.025, 0.025].map((x) => b(0.025, 0.014, 0.07, 'a4522f', x, 0.15, 0))], [-0.56, 0.07, 0.36], 0, 1.15),
  ]);
};

// ---------------------------------------------------------------- 23. set down on an unknown world
const starfighter = (c, d) => [
  hull([[-0.34, 0.07, 0.1, 0.23, 3], [-0.2, 0.1, 0.07, 0.25, 3], [0.05, 0.09, 0.08, 0.235, 2.8], [0.3, 0.045, 0.1, 0.18, 2.6], [0.52, 0.012, 0.125, 0.15, 2]], c, { f: 'satin' }), hull([[-0.06, 0.05, 0.2, 0.25, 2.4], [0.05, 0.068, 0.19, 0.288, 2.4], [0.18, 0.055, 0.17, 0.245, 2.4], [0.3, 0.02, 0.16, 0.185, 2.2]], '6fd0e8', gloss),
  p([[0.08, 0.16], [0.42, -0.1], [0.46, -0.26], [0.4, -0.3], [0.08, -0.22]], 0.026, d, 0, 0.16, 0, { r: [90, 0, 0], m: 1, f: 'satin' }), p([[0.3, 0.0], [0.42, -0.1], [0.46, -0.26], [0.38, -0.26]], 0.034, c, 0, 0.16, 0, { r: [90, 0, 0], m: 1, f: 'satin' }), b(0.024, 0.16, 0.2, d, 0.43, 0.12, -0.24, { m: 1, r: [0, 0, -12] }),
  round(0.065, 0.36, 'e9e6de', [0.14, 0.17, -0.2], [0, 0, 0], { m: 1, f: 'satin' }), round(0.067, 0.05, d, [0.14, 0.17, -0.06], [0, 0, 0], { m: 1 }), round(0.05, 0.03, '6ff0ff', [0.14, 0.17, -0.385], [0, 0, 0], { m: 1, f: 'glow' }), rod([0.4, 0.15, -0.1], [0.4, 0.15, 0.16], 0.012, '6b7180', { m: 1, f: 'metal' }), p([[-0.02, 0], [-0.18, 0], [-0.24, 0.17], [-0.17, 0.17]], 0.02, d, 0, 0.22, -0.12, { r: [0, -90, 0] }),
  ...[[0.14, -0.2], [-0.14, -0.2], [0, 0.26]].map(([x, z]) => [rod([x, 0.12, z], [x * 1.2, 0.015, z], 0.013, '6b7180', metal), b(0.06, 0.018, 0.08, '6b7180', x * 1.2, 0, z)]),
];
const farWorld = () => game(PS5, [
  isle(1.38, 0.84, 0.1, 'd8608c', { seed: 1.1 }), isle(0.44, 0.22, 0.018, '3fc8c0', { seed: 2.4, x: 0.34, z: 0.3, y: 0.09, ...gloss }),
  // Ringed giant and its moon, on a rock spire.
  ...orb(0.34, 'f0a05a', -0.12, 0.98, -0.24, [[0.13, 0.19, 'ffc98a'], [-0.04, 0.05, 'd87a48'], [-0.2, -0.14, 'ffc98a']], -14), ...halo(0.47, 0.02, 'ffe6b8', -0.12, 0.98, -0.24, -14), ...halo(0.54, 0.009, 'ffe6b8', -0.12, 0.98, -0.24, -14), k(0.17, 0.05, 0.62, 'a8446c', -0.14, 0.08, -0.26), ...orb(0.09, 'bfe3ff', 0.42, 1.16, -0.25), rod([0.42, 0.08, -0.26], [0.42, 1.09, -0.26], 0.012, 'a8446c'),
  ...put(starfighter('f4f1ea', 'e8492f'), [0.02, 0.095, 0.19], [0, 42, 0], 1.12),
  // What grows here.
  ...[[-0.56, 0.02, 0.44], [-0.44, -0.12, 0.3], [0.58, -0.08, 0.5]].map(([x, z, h], i) => [t([[x, 0.08, z], [x + 0.03, 0.08 + h * 0.5, z], [x - 0.01, 0.08 + h, z]], 0.024, 0.014, 'ffe0c8'), k(0.12 - i * 0.01, 0.01, 0.08, i % 2 ? '8d6fe8' : '5fe0c0', x - 0.01, 0.06 + h, z), ...[0, 1, 2, 3].map((n) => s(0.014, 'fff6a0', x - 0.01 + 0.08 * Math.cos(n * 1.57), 0.058 + h, z + 0.08 * Math.sin(n * 1.57), glow))]),
  ...[[-0.5, 0.3], [-0.3, 0.38]].map(([x, z], i) => [...many(5, (n) => t([[x, 0.09, z], [x + 0.05 * Math.cos(n * 1.257), 0.19, z + 0.05 * Math.sin(n * 1.257)], [x + 0.1 * Math.cos(n * 1.257), 0.17 + i * 0.03, z + 0.1 * Math.sin(n * 1.257)]], 0.014, 0.004, i ? '8d6fe8' : '5fe0c0')), s(0.032, 'fff6a0', x, 0.135, z, glow)]), ...gem(0.56, 0.09, 0.16, 0.045, 0.22, '7af0ff', [0, 0, -10]), ...gem(0.48, 0.09, 0.12, 0.03, 0.14, 'b6f7ff', [0, 0, 14]), rock(0.18, 0.09, 0.42, 0.045, 'b85078', 3), rock(-0.05, 0.08, 0.4, 0.035, 'b85078', 6),
]);

// ---------------------------------------------------------------- 24. a ball of everything, still rolling
const rolledUp = () => {
  const bits = [];
  const on = (parts, lon, lat, size = 1, twist = 0) => { const a = lon * RAD, c = lat * RAD, d = new T.Vector3(Math.sin(a) * Math.cos(c), Math.sin(c), Math.cos(a) * Math.cos(c)), e = new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), twist * RAD))); bits.push(...put(parts, d.multiplyScalar(0.33).toArray(), [e.x, e.y, e.z].map((q) => q / RAD), size)); };
  const pencil = (c) => [rod([-0.13, 0.03, 0], [0.1, 0.05, 0], 0.014, c), round(0.0145, 0.02, 'f59ab0', [-0.135, 0.029, 0], SIDE, { n: 10 }), turn([[0, 0], [0.013, 0], [0, 0.035]], 'f0d7ab', [0.1, 0.05, 0], { r: [0, 0, -85] })];
  const mug = (c) => [cy(0.045, 0.085, c, 0, 0.0, 0, gloss), stand(0.028, 0.008, c, 0.055, 0.045, 0), cy(0.036, 0.004, '6a3d22', 0, 0.083, 0)];
  const die = [b(0.08, 0.08, 0.08, 'fafafa', 0, 0, 0, gloss), cy(0.013, 0.004, 'e8433c', 0, 0.078, 0, { n: 10 }), ...[-0.02, 0.02].map((d) => cz(0.01, 0.004, '33353f', d, 0.04 + d, 0.04, { n: 10 })), ...[-0.02, 0, 0.02].map((d) => cx(0.01, 0.004, '33353f', 0.04, 0.04 + d, d, { n: 10 }))];
  const chair = [b(0.09, 0.014, 0.09, 'c9854a', 0, 0.06, 0), b(0.09, 0.09, 0.014, 'c9854a', 0, 0.07, -0.04), ...[[-0.036, -0.036], [0.036, -0.036], [-0.036, 0.036], [0.036, 0.036]].map(([x, z]) => rod([x, 0, z], [x, 0.065, z], 0.007, '9a6440'))];
  const shroom = [k(0.022, 0.018, 0.06, 'fff4e0', 0, 0, 0), dome(0.05, 'e8433c', 0, 0.055, 0, gloss), ...[0, 120, 240].map((a) => s(0.01, 'fff4e0', 0.03 * Math.cos(a * RAD), 0.09, 0.03 * Math.sin(a * RAD)))];
  const bloom = (c) => [rod([0, 0, 0], [0, 0.1, 0], 0.007, '4fa845'), ...many(5, (i) => s(0.022, c, 0.03 * Math.cos(i * 1.257), 0.105, 0.03 * Math.sin(i * 1.257), { ky: 0.5 })), s(0.017, 'ffd23c', 0, 0.112, 0)];
  const cone = [k(0.045, 0.01, 0.12, 'ff8a3a', 0, 0, 0), b(0.1, 0.01, 0.1, 'ff8a3a', 0, 0, 0), k(0.032, 0.024, 0.025, 'fafafa', 0, 0.045, 0)];
  const home = house(0.1, 0.07, 0.09, 0.05, 'fff0cc', '4f86d8', { over: 0.012, thick: 0.012 });
  const cake = [cy(0.05, 0.04, 'fff4e0', 0, 0, 0), cy(0.051, 0.012, 'f59ab0', 0, 0.034, 0), s(0.014, 'e8433c', 0, 0.056, 0, gloss)];
  const brush = [rod([-0.1, 0.025, 0], [0.07, 0.025, 0], 0.009, '3fc0c8'), b(0.05, 0.03, 0.016, 'fafafa', 0.075, 0.025, 0)];
  const list = [pencil('ffcf3a'), mug('3f8fe0'), die, chair, shroom, bloom('f07ab8'), cone, home, cake, brush, pencil('e8433c'), mug('ffcf3a'), bloom('8d6fe8'), shroom, die, home, bloom('fafafa'), cone, chair, pencil('4fc36a'), cake, mug('f07ab8'), bloom('ff8a3a'), brush, home, die, shroom, pencil('8d6fe8')];
  list.forEach((q, i) => { const lat = Math.asin(0.93 - (i / (list.length - 1)) * 1.62) / RAD; on(q, i * 137.5 + 20, lat, 1.5, i * 70); });
  return game(SW, [
    slab(1.38, 0.84, 0.07, 'ffd98a', { rr: 0.16 }), ...many(7, (i) => many(4, (j) => (i + j) % 2 ? b(0.17, 0.01, 0.17, 'ff9ab0', -0.51 + i * 0.17, 0.063, -0.2 + j * 0.17, { e: 0.003 }) : null)),
    // The knobbed core shows between the things it has picked up.
    ...put([s(0.335, '5fc36a', 0, 0, 0), ...many(26, (i) => { const u = i * 137.5 * RAD, v = Math.asin(-0.94 + (i / 25) * 1.88), q = [Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)].map((n) => n * 0.335); return s(0.05, i % 2 ? 'ffd23c' : 'f0574a', ...q, { ky: 0.95 }); }), bits], [0.02, 0.53, 0.08], [0, 0, 0], 1.02),
    // A rainbow behind, and what's next in its way.
    ...['f0574a', 'ff9a3a', 'ffd23c', '5fc36a', '3f8fe0', '8d6fe8'].map((c, i) => stand(0.64 - i * 0.036, 0.018, c, 0, 0.06, -0.3, {})).map((q) => ({ ...q, p: [q.p[0], q.p[1], 180] })), ...[-0.55, 0.55].map((x) => cloud(x, 0.11, -0.28, 0.09)),
    ...put(mug('5fc36a'), [-0.52, 0.07, 0.34], 30, 1.1), ...put(shroom, [0.5, 0.07, 0.34], 0, 1.1), ...put(pencil('3f8fe0'), [0.56, 0.05, 0.12], 70), ...put(die, [-0.6, 0.07, 0.12], 20, 0.8),
  ]);
};

// ---------------------------------------------------------------- 25. white terraces over a bright sea, gold at the top
const brightHeaven = () => {
  const W = 'fbf8f2', G = 'f0c245', V = 'dcd8ea';
  const column = (x, y, z, h) => [cy(0.032, 0.02, V, x, y, z), k(0.024, 0.02, h, W, x, y + 0.018, z), cy(0.032, 0.02, V, x, y + h + 0.014, z)];
  return game(SW, [
    slab(1.38, 0.84, 0.06, '3fa9e8', { rr: 0.14, ...gloss }), ...[[-0.5, 0.4], [0.02, 0.44], [0.5, 0.36]].map(([x, z]) => t([[x - 0.1, 0.06, z], [x, 0.068, z - 0.015], [x + 0.1, 0.06, z]], 0.007, 0.003, 'e8fbff')),
    // Three terraces stepping up, with long shining stairs.
    b(1.12, 0.16, 0.54, W, 0, 0.05, 0.0), b(1.16, 0.024, 0.58, V, 0, 0.2, 0.0), b(0.76, 0.17, 0.34, W, 0.1, 0.22, -0.1), b(0.8, 0.024, 0.38, V, 0.1, 0.38, -0.1), ...many(6, (i) => b(0.2, 0.028, 0.045, i % 2 ? W : V, -0.02, 0.06 + i * 0.027, 0.42 - i * 0.03)), ...many(6, (i) => b(0.18, 0.03, 0.04, i % 2 ? V : W, 0.12, 0.224 + i * 0.027, 0.23 - i * 0.03)),
    ...[-0.42, -0.21, 0.21, 0.42].map((x) => p(arch(0.12, 0.11), 0.014, '8fb8e8', x, 0.07, 0.274)),
    // The gate and its halo.
    ...[-0.2, 0.2].map((x) => [b(0.09, 0.44, 0.09, W, 0.1 + x, 0.4, -0.12), b(0.12, 0.03, 0.12, G, 0.1 + x, 0.4, -0.12, metal), b(0.12, 0.03, 0.12, G, 0.1 + x, 0.83, -0.12, metal)]), p([[-0.27, 0], [0.27, 0], [0.27, 0.05], [0, 0.17], [-0.27, 0.05]], 0.12, W, 0.1, 0.86, -0.12), p([[-0.15, 0.03], [0.15, 0.03], [0, 0.11]], 0.135, G, 0.1, 0.87, -0.12, metal), ...[-0.12, -0.06, 0, 0.06, 0.12].map((x) => rod([0.1 + x, 0.4, -0.12], [0.1 + x, 0.78, -0.12], 0.007, G, metal)), ...[0.52, 0.7].map((y) => rod([-0.05, y, -0.12], [0.25, y, -0.12], 0.007, G, metal)),
    stand(0.27, 0.02, 'ffe88a', 0.1, 1.02, -0.2, glow), ...many(12, (i) => { const a = i * 30 * RAD; return p([[-0.014, 0], [0.014, 0], [0, i % 2 ? 0.07 : 0.12]], 0.014, 'ffe88a', 0.1 + 0.29 * Math.cos(a), 1.02 + 0.29 * Math.sin(a), -0.2, { r: [0, 0, i * 30 - 90], ...glow }); }), 
    // Colonnade, a bright pool falling to the sea, a floating run of cards on their posts.
    ...[-0.52, -0.38].map((x) => [-0.18, 0.02].map((z) => column(x, 0.22, z, 0.3))), b(0.24, 0.035, 0.32, W, -0.45, 0.548, -0.08), dome(0.12, '6fc6e0', -0.45, 0.58, -0.08, { f: 'satin' }), s(0.02, G, -0.45, 0.715, -0.08, metal),
    b(0.22, 0.01, 0.22, '6fe0ff', 0.42, 0.222, 0.14, glow), b(0.16, 0.17, 0.012, '8fe8ff', 0.42, 0.06, 0.296, glow), blob([0.13, 0.03, 0.05], 'f4fdff', [0.42, 0.075, 0.31], soft), b(0.18, 0.012, 0.09, '8fe8ff', 0.42, 0.218, 0.25, glow),
    ...[['ff5aa8', -0.4, 0.36, -14], ['9a6bff', -0.29, 0.41, 2], ['ffcf3a', -0.18, 0.37, 16]].map(([c, x, y, a]) => put([b(0.085, 0.125, 0.012, W, 0, 0, 0, { e: 0.003 }), b(0.066, 0.106, 0.018, c, 0, 0.0095, 0, { e: 0.002, ...glow }), p([[0, 0.03], [0.02, 0], [0, -0.03], [-0.02, 0]], 0.024, W, 0, 0.0625, 0, { e: 0.002 }), rod([0, 0.01, -0.012], [0, -0.16, -0.03], 0.006, G, metal)], [x, y, 0.23], [0, 0, a], 1.05)),
    // A blade left on the step.
    ...put([t([[0, 0, 0], [0.14, 0.012, 0], [0.32, 0.05, 0]], 0.012, 0.004, 'eef4fb', { w: 0.4, ...metal }), cx(0.026, 0.01, G, 0, 0, 0, metal), rod([-0.01, 0, 0], [-0.12, -0.006, 0], 0.011, '33354a')], [0.2, 0.105, 0.4], [0, -10, 0], 0.9), ...cloud(-0.58, 0.09, -0.28, 0.1, 'ffffff'), ...cloud(0.6, 0.09, -0.26, 0.11, 'ffffff'),
  ]);
};

// ---------------------------------------------------------------- 26. a star freighter down among fields and a castle
const freighter = () => game(PS5, [
  isle(1.38, 0.84, 0.1, '6cae52', { seed: 1.6 }), ...[[-0.38, 0.32, 'e0c45a'], [-0.18, 0.37, 'c9a840']].map(([x, z, c], i) => [b(0.2, 0.02, 0.13, c, x, 0.092, z, { r: [0, i * 8 - 6, 0] }), ...many(4, (n) => b(0.012, 0.03, 0.12, 'f0dc86', x - 0.07 + n * 0.046, 0.1, z, { r: [0, i * 8 - 6, 0] }))]),
  // Castle on its hill.
  isle(0.54, 0.36, 0.13, '7fbf62', { seed: 2.5, x: -0.36, z: -0.14, y: 0.08 }), ...turret(-0.54, 0.2, -0.16, 0.06, 0.28, 'd6d2dc', '5b6fc0'), ...turret(-0.2, 0.2, -0.16, 0.06, 0.24, 'd6d2dc', '5b6fc0'), ...turret(-0.37, 0.2, -0.22, 0.075, 0.42, 'e2dfe8', '5b6fc0'), gate(0.3, 0.17, 0.06, 0.09, 0.12, 'c9c4d2', -0.37, 0.2, -0.1), b(0.085, 0.12, 0.02, '6b4a33', -0.37, 0.2, -0.105), ...many(5, (i) => b(0.036, 0.03, 0.06, 'c9c4d2', -0.49 + i * 0.06, 0.365, -0.1)),
  // The ship: long white nose, engines, a wing swept forward each side; it ploughed in and lies tilted.
  ...put([
    hull([[-0.5, 0.09, 0.05, 0.2, 3.4], [-0.3, 0.12, 0.02, 0.24, 3.4], [0.0, 0.1, 0.03, 0.22, 3], [0.3, 0.055, 0.06, 0.17, 2.6], [0.58, 0.012, 0.09, 0.12, 2]], 'eef1f6', { f: 'satin' }), hull([[0.02, 0.05, 0.19, 0.225, 2.4], [0.12, 0.055, 0.17, 0.235, 2.4], [0.25, 0.035, 0.15, 0.195, 2.4], [0.34, 0.01, 0.145, 0.165, 2]], '2f5f9a', gloss),
    hull([[-0.44, 0.05, 0.2, 0.28, 3], [-0.32, 0.06, 0.22, 0.34, 3], [-0.18, 0.05, 0.22, 0.3, 3], [-0.06, 0.03, 0.21, 0.235, 3]], 'd3d9e4', { f: 'satin' }), b(0.09, 0.02, 0.014, '6fe8ff', 0, 0.29, -0.2, glow),
    p([[0.09, -0.04], [0.42, 0.16], [0.46, 0.13], [0.36, -0.16], [0.1, -0.3]], 0.026, '4a6fd1', 0, 0.12, 0, { r: [90, 0, 0], m: 1, f: 'satin' }), rod([0.425, 0.12, 0.17], [0.36, 0.12, -0.17], 0.012, 'ffcf5a', { m: 1, f: 'metal' }), p([[0, 0], [-0.2, 0], [-0.24, 0.19], [-0.15, 0.19]], 0.022, '4a6fd1', 0.07, 0.21, -0.26, { r: [0, -90, -22], m: 1 }),
    round(0.075, 0.24, '8a94a8', [0.14, 0.12, -0.4], [0, 0, 0], { m: 1, f: 'metal' }), round(0.055, 0.03, '6fe8ff', [0.14, 0.12, -0.525], [0, 0, 0], { m: 1, f: 'glow' }), round(0.05, 0.03, '6fe8ff', [0, 0.12, -0.51], [0, 0, 0], glow), t([[0.112, 0.13, -0.36], [0.122, 0.13, -0.25], [0.103, 0.125, 0.0], [0.058, 0.12, 0.3]], 0.008, 0.006, '6fe8ff', { m: 1, ...glow }),
  ], [0.16, 0.18, 0.07], [9, 58, -8], 1.12),
  // Earth thrown up at the nose, and the way it came down, all stars.
  ...[[0.62, 0.26, 0.08], [0.54, 0.38, 0.06], [0.64, 0.12, 0.055], [0.44, 0.42, 0.045]].map(([x, z, r], i) => rock(x, 0.085, z, r, i % 2 ? '8a6a4a' : '755a40', i + 1)),
  t([[-0.2, 0.42, -0.24], [-0.2, 0.9, -0.24], [0.06, 1.2, -0.24], [0.4, 1.18, -0.24], [0.62, 0.92, -0.24]], 0.03, 0.006, '6fb8ff', glow), t([[-0.2, 0.42, -0.23], [-0.19, 0.89, -0.215], [0.06, 1.18, -0.215], [0.4, 1.16, -0.215], [0.6, 0.92, -0.22]], 0.014, 0.004, 'eaf6ff', glow),
  ...[[-0.2, 0.74, 0.1, 10], [-0.08, 1.08, 0.075, -8], [0.2, 1.22, 0.13, 14], [0.45, 1.13, 0.07, -12], [0.6, 0.94, 0.05, 6]].map(([x, y, r, a]) => p(star(r, r * 0.3, 4), 0.035, 'fff0a8', x, y, -0.22, { r: [0, 0, a], ...glow })),
  ...pine(0.6, 0.085, -0.2, 0.34, '3f8f58'), ...pine(0.46, 0.085, -0.26, 0.42, '358050'), ...pine(-0.62, 0.085, 0.14, 0.26, '3f8f58'), ...tuft(0.06, 0.1, 0.42, '8fd06a'),
]);

// ---------------------------------------------------------------- 27. the sacred tree above its shrine
const sacredTree = () => {
  const V = 'd6402f';
  return game(SW, [
    isle(1.38, 0.84, 0.1, '7a5aa0', { seed: 2.3 }), isle(1.1, 0.6, 0.15, '8fc36a', { seed: 1.2, z: -0.02 }), b(0.2, 0.012, 0.32, 'd9d2c4', 0, 0.14, 0.12),
    // Twisted trunk, its rope, layers of blossom.
    ...[[-0.06, 0], [0.05, 0.03], [0.0, -0.05]].map(([x, z], i) => t([[x * 2.4, 0.12, -0.16 + z], [x + 0.05 * (i - 1), 0.34, -0.16 + z], [-x * 1.4, 0.56, -0.16 - z], [(i - 1) * 0.2, 0.82, -0.17 + z]], 0.1, 0.04, ['7a5348', '6a463e', '8a6052'][i])), ...[[-0.3, 0.2, -0.02], [0.3, 0.19, -0.05], [-0.18, 0.18, 0.06], [0.2, 0.18, 0.04]].map(([x, h, z]) => t([[x * 0.2, 0.34, -0.14], [x * 0.6, h + 0.02, (z - 0.14) / 2], [x, 0.13, z]], 0.05, 0.015, '6a463e')),
    lie(0.118, 0.02, 'f0e2b8', 0, 0.42, -0.16, { r: [90, 6, 0] }), ...[-0.07, 0, 0.07].map((x) => p([[0, 0], [0.02, -0.02], [0.004, -0.04], [0.026, -0.07], [0.006, -0.1], [-0.012, -0.07], [-0.004, -0.045], [-0.02, -0.02]], 0.006, 'fdfbf4', x, 0.41, -0.025 - Math.abs(x) * 0.35)),
    ...[[0, 1.08, -0.16, 0.24], [-0.28, 0.94, -0.12, 0.2], [0.28, 0.95, -0.12, 0.2], [-0.47, 0.8, -0.08, 0.14], [0.47, 0.8, -0.08, 0.14], [-0.12, 0.88, 0.02, 0.16], [0.14, 0.9, 0.02, 0.16], [0.0, 1.24, -0.18, 0.15]].map(([x, y, z, r], i) => s(r, ['ff8fc0', 'f56fae', 'ffb0d2', 'e85fa8'][i % 4], x, y, z, { ky: 0.6 })), ...[[-0.38, 0.72], [-0.2, 0.74], [0.24, 0.76], [0.42, 0.7]].map(([x, y]) => [rod([x, y - 0.12, 0.0], [x, y + 0.1, -0.04], 0.004, 'f0e2b8', { n: 6 }), k(0.028, 0.034, 0.05, 'ffd06a', x, y - 0.16, 0.0, glow), k(0.036, 0.008, 0.02, V, x, y - 0.115, 0.0)]),
    // The gate on the path, stone lanterns, a small hall.
    ...[-0.15, 0.15].map((x) => [k(0.022, 0.018, 0.36, V, x, 0.13, 0.28), cy(0.03, 0.03, '3a3444', x, 0.13, 0.28)]), b(0.38, 0.024, 0.026, V, 0, 0.4, 0.28), p([[-0.25, 0.03], [0, 0.0], [0.25, 0.03], [0.265, 0.072], [0, 0.036], [-0.265, 0.072]], 0.05, V, 0, 0.475, 0.28), p([[-0.265, 0.074], [0, 0.038], [0.265, 0.074], [0.275, 0.094], [0, 0.056], [-0.275, 0.094]], 0.062, '3a3444', 0, 0.475, 0.28), b(0.03, 0.055, 0.024, V, 0, 0.424, 0.28),
    ...[-0.3, 0.3].map((x) => [k(0.04, 0.026, 0.03, 'b4b0bc', x, 0.13, 0.3), cy(0.016, 0.08, 'b4b0bc', x, 0.15, 0.3), b(0.056, 0.05, 0.056, 'ffd98a', x, 0.23, 0.3, glow), k(0.058, 0.01, 0.035, 'b4b0bc', x, 0.278, 0.3)]),
    ...put([b(0.24, 0.03, 0.2, 'a59fb0', 0, 0, 0), b(0.2, 0.14, 0.15, 'f4ead2', 0, 0.03, 0), ...[-0.09, -0.03, 0.03, 0.09].map((x) => b(0.014, 0.14, 0.014, V, x, 0.03, 0.077)), b(0.046, 0.1, 0.012, 'ffe2a0', 0, 0.034, 0.074, glow), p([[-0.17, 0], [-0.1, 0.05], [0, 0.13], [0.1, 0.05], [0.17, 0], [0.13, -0.004], [0, 0.07], [-0.13, -0.004]], 0.22, '4f8f9a', 0, 0.155, 0), p([[-0.1, 0], [0.1, 0], [0, 0.075]], 0.15, 'f4ead2', 0, 0.168, 0)], [-0.5, 0.13, 0.12], 26, 1.05),
    ...put([k(0.05, 0.07, 0.08, 'a8603c', 0, 0, 0), k(0.055, 0.05, 0.012, '3a3444', 0, 0.078, 0)], [0.52, 0.12, 0.2]), ...[[0.36, 0.42], [-0.12, 0.44], [0.56, 0.3]].map(([x, z]) => blob([0.02, 0.006, 0.014], 'ffb0d2', [x, 0.104, z], { f: 'matte' })), ...gem(0.6, 0.09, 0.02, 0.035, 0.18, 'c46cff', [0, 0, -14]), ...gem(-0.62, 0.09, -0.06, 0.035, 0.18, 'c46cff', [0, 0, 12]), 
  ]);
};

/** A brick wall with courses picked out. */
const bricks = (w, h, d, c, e, x, y, z, seed = 0) => [b(w, h, d, c, x, y, z), ...many(Math.round(h / 0.075), (r) => many(Math.round(w / 0.24), (i) => ((i * 3 + r * 5 + seed) % 4 ? null : b(0.085, 0.03, 0.012, e, x - w / 2 + 0.07 + i * 0.235 + (r % 2) * 0.05, y + 0.02 + r * 0.073, z + d / 2, { e: 0.003 }))))];
const bike = (c, d = '2f3138') => [
  ...[-0.2, 0.21].map((z) => [cx(0.085, 0.045, d, 0, 0.085, z, { n: 24, f: 'rubber' }), cx(0.056, 0.05, 'c9ccd2', 0, 0.085, z, metal), cx(0.02, 0.07, '6b7079', 0, 0.085, z, metal)]), rod([0.032, 0.085, 0.21], [0.032, 0.27, 0.13], 0.011, 'c9ccd2', { m: 1, ...metal }), rod([0.03, 0.085, -0.2], [0.03, 0.12, 0], 0.014, '6b7079', { m: 1, ...metal }),
  b(0.09, 0.1, 0.13, '8a8f9a', 0, 0.075, -0.0, metal), ...[0.1, 0.125, 0.15].map((y) => b(0.1, 0.01, 0.12, '5f646e', 0, y, 0, metal)), hull([[-0.08, 0.035, 0.19, 0.24, 2.6], [0.0, 0.05, 0.18, 0.265, 2.6], [0.1, 0.045, 0.19, 0.26, 2.6], [0.14, 0.02, 0.21, 0.25, 2.4]], c, gloss), hull([[-0.27, 0.025, 0.235, 0.265, 2.6], [-0.18, 0.045, 0.19, 0.245, 2.8], [-0.06, 0.035, 0.18, 0.235, 2.8]], '3a3d46', { f: 'satin' }), hull([[-0.3, 0.014, 0.225, 0.245, 2.4], [-0.2, 0.034, 0.16, 0.21, 2.6], [-0.1, 0.03, 0.15, 0.2, 2.6]], c, gloss),
  rod([-0.12, 0.3, 0.09], [0.12, 0.3, 0.09], 0.009, 'c9ccd2', metal), rod([0.08, 0.3, 0.09], [0.13, 0.295, 0.075], 0.013, d, { m: 1 }), k(0.03, 0.044, 0.04, d, 0, 0.225, 0.165, { r: [80, 0, 0] }), cz(0.036, 0.014, 'fff3c4', 0, 0.232, 0.21, glow), rod([0.055, 0.075, 0.04], [0.06, 0.1, -0.28], 0.018, 'c9ccd2', metal), b(0.04, 0.02, 0.014, 'ff4a3a', 0, 0.205, -0.31, glow),
];

// ---------------------------------------------------------------- 28. a ruined back street, held by gangs
const gangStreet = () => game(PS5, [
  slab(1.38, 0.84, 0.06, '6a6474', { rr: 0.04 }), b(1.36, 0.04, 0.2, '948da0', 0, 0.055, -0.17), ...[-0.4, 0.02, 0.44].map((x) => b(0.18, 0.006, 0.022, 'f0c23c', x, 0.057, 0.2)),
  // Shutters, a bitten wall, a fire escape, neon in plain shapes.
  ...bricks(0.62, 0.86, 0.12, 'a8543f', 'c26b52', -0.36, 0.09, -0.29), ...bricks(0.5, 0.62, 0.12, '7a5a78', '94708f', 0.38, 0.09, -0.29, 2), p([[-0.25, 0], [0.25, 0], [0.25, 0.05], [0.16, 0.16], [0.08, 0.09], [-0.02, 0.2], [-0.12, 0.1], [-0.25, 0.14]], 0.12, '7a5a78', 0.38, 0.705, -0.29),
  b(0.3, 0.32, 0.02, '8a93a5', -0.44, 0.095, -0.225, metal), ...many(6, (i) => b(0.29, 0.008, 0.012, '6a7283', -0.44, 0.13 + i * 0.046, -0.213)), b(0.36, 0.05, 0.05, '4a4453', -0.44, 0.42, -0.21), door(-0.17, 0.092, -0.226, 0.11, 0.22, '3f8f8a', '4a4453'),
  ...[0.6, 0.76].map((y) => [b(0.3, 0.012, 0.11, '4f525c', -0.36, y - 0.03, -0.18, metal), ...many(6, (i) => b(0.008, 0.07, 0.008, '4f525c', -0.5 + i * 0.056, y - 0.02, -0.13)), b(0.3, 0.01, 0.01, '4f525c', -0.36, y + 0.05, -0.13), pane(-0.45, y - 0.005, -0.226, 0.07, 0.1, 'ffd98a', '4a4453'), pane(-0.27, y - 0.005, -0.226, 0.07, 0.1, '4a5870', '4a4453', gloss)]), rod([-0.24, 0.58, -0.14], [-0.5, 0.74, -0.14], 0.009, '4f525c'), ...[-0.02, 0.02].map((d) => rod([-0.22 + d, 0.36, -0.13], [-0.22 + d, 0.58, -0.13], 0.006, '4f525c')), ...many(4, (i) => rod([-0.24, 0.39 + i * 0.05, -0.13], [-0.2, 0.39 + i * 0.05, -0.13], 0.004, '4f525c', { n: 6 })),
  b(0.36, 0.26, 0.02, '3a3850', 0.38, 0.13, -0.225), b(0.33, 0.2, 0.02, '5a7fa8', 0.38, 0.16, -0.22, gloss), ...[[0.09, 0.03], [0.03, 0.055], [-0.05, 0.05], [-0.1, 0.0], [-0.04, -0.055], [0.05, -0.05]].map(([u, v]) => rod([0.38, 0.26, -0.208], [0.38 + u, 0.26 + v, -0.208], 0.003, 'e6f0f8', { n: 6 })),
  ...put([stand(0.075, 0.009, 'ff4fa8', 0, 0, 0, glow), p([[0.02, 0.055], [-0.03, 0.004], [0, 0.004], [-0.02, -0.055], [0.034, 0.012], [0.004, 0.012]], 0.014, 'ffe04a', 0, 0, 0.004, glow)], [0.24, 0.57, -0.22], 0, 1.05), [0.4, 0.47, 0.54].map((u) => p([[-0.025, -0.045], [0.005, 0], [-0.025, 0.045], [0.0, 0.045], [0.032, 0], [0.0, -0.045]], 0.016, '4ff0ff', u, 0.57, -0.222, glow)),
  // The bike, the burning drum, tyres, bins, a bat.
  ...put(bike('e0303a'), [0.2, 0.058, 0.2], [0, 72, 0], 1.32),
  cy(0.07, 0.19, '8a5a3a', -0.44, 0.058, 0.16, { f: 'satin' }), ...[0.05, 0.12].map((y) => cy(0.073, 0.012, '6b4630', -0.44, 0.058 + y, 0.16)), ...[[-0.46, 1.1], [-0.41, 0.85]].map(([x, q]) => flame(x, 0.235, 0.16, q)), ...many(3, (i) => cy(0.08, 0.05, '3a3c44', -0.6, 0.058 + i * 0.051, -0.06, { n: 22, f: 'rubber' })), ...put([k(0.055, 0.065, 0.16, '8a93a5', 0, 0, 0, metal), k(0.07, 0.02, 0.03, 'a5aebd', 0, 0.158, 0, metal)], [0.6, 0.09, -0.13], 0, 1.1),
  ...put([rod([0, 0, 0], [0.2, 0, 0], 0.013, 'd9a868'), rod([0.18, 0, 0], [0.36, 0, 0], 0.022, 'e0b478'), s(0.017, '3a3c44', 0, 0, 0)], [-0.36, 0.08, 0.4], [0, 14, 0]), crate(-0.13, 0.092, -0.1, 0.11, 'a87c4c', '7d5a36', 14), ...[[-0.02, 0.44], [0.03, 0.4], [-0.54, 0.32]].map(([x, z], i) => rock(x, 0.057, z, 0.022 + i * 0.005, 'a8543f', i + 2)),
]);

const sprayCan = (c, cap = 'f4f1ea') => [cy(0.045, 0.15, c, 0, 0, 0, metal), k(0.044, 0.026, 0.025, 'd3d9e4', 0, 0.148, 0, metal), cy(0.02, 0.03, cap, 0, 0.17, 0), cz(0.007, 0.01, '3a3c44', 0, 0.187, 0.02, { n: 8 }), cy(0.0465, 0.03, cap, 0, 0.05, 0)];

// ---------------------------------------------------------------- 29. rooftops at noon, rails to grind and paint to spare
const paintedRoofs = () => {
  const O = 'ff7a1a', B = '1fa8e0', P = 'ff4fa0', L = 'b8f03c';
  return game(PS5, [
    slab(1.38, 0.84, 0.05, '5a5f88', { rr: 0.03 }), ...block(-0.42, -0.02, 0.5, 0.56, 0.42, 'ffd98f', { y: 0.045, cols: 4, rows: 3, lit: '7fe4ff', top: 'e8a84f' }), ...block(0.4, -0.06, 0.52, 0.52, 0.26, '8fd8c8', { y: 0.045, cols: 4, rows: 2, lit: 'fff0b0', top: '4fa89a' }), ...block(0.52, -0.24, 0.24, 0.15, 0.78, 'f08a7a', { y: 0.045, cols: 2, rows: 7, lit: 'fff0b0', top: 'c8584a' }), b(0.24, 0.012, 0.8, '3f4468', -0.01, 0.045, 0.06),
    // Tank and billboard on the left roof.
    ...put([...[[-0.05, -0.05], [0.05, -0.05], [-0.05, 0.05], [0.05, 0.05]].map(([x, z]) => rod([x, 0, z], [x, 0.13, z], 0.009, '4a4f78')), cy(0.09, 0.17, P, 0, 0.12, 0, { n: 22 }), k(0.1, 0.01, 0.07, '4a4f78', 0, 0.288, 0)], [-0.55, 0.47, -0.2], 0, 1.1),
    ...put([b(0.34, 0.2, 0.024, B, 0, 0.1, 0), p([[-0.15, -0.02], [-0.04, 0.05], [-0.02, 0.0], [0.15, 0.04], [0.04, -0.05], [0.03, 0.0]], 0.014, L, 0, 0.2, 0.014), cz(0.03, 0.014, O, 0.1, 0.15, 0.013), ...[-0.12, 0.12].map((x) => rod([x, 0, 0], [x, 0.12, 0], 0.01, '4a4f78'))], [-0.3, 0.47, -0.22]),
    // A long grind rail across the gap, a quarter pipe, arrows of paint.
    t([[-0.64, 0.62, 0.2], [-0.3, 0.6, 0.2], [0.05, 0.5, 0.2], [0.36, 0.41, 0.16], [0.6, 0.41, 0.1]], 0.014, 0.014, O, metal), ...[[-0.6, 0.62, 0.2, 0.47], [-0.26, 0.595, 0.2, 0.47], [0.24, 0.44, 0.18, 0.31], [0.58, 0.41, 0.1, 0.31]].map(([x, y, z, q]) => rod([x, q, z], [x, y, z], 0.01, '4a4f78', metal)),
    p([[0, 0], [0.2, 0], [0.2, 0.2], [0.17, 0.2], [0.155, 0.12], [0.11, 0.055], [0, 0.012]], 0.24, 'f4f1ea', 0.24, 0.318, -0.14, { r: [0, 180, 0] }), rod([0.045, 0.52, -0.26], [0.045, 0.52, -0.02], 0.009, O, metal), ...[[0.42, 0.05], [0.5, 0.05]].map(([x, z]) => p([[-0.03, -0.05], [0.01, 0], [-0.03, 0.05], [0.0, 0.05], [0.04, 0], [0.0, -0.05]], 0.008, P, x, 0.325, z, { r: FLAT })),
    // Down on the street, giant: cans, a boombox, a board.
    ...put(sprayCan(O), [-0.58, 0.05, 0.36], 0, 1.35), ...put(sprayCan(P, L), [-0.44, 0.05, 0.4], 0, 1.35), ...put([...sprayCan(B, 'ffe04a')], [-0.2, 0.115, 0.42], [90, 0, 62], 1.3), 
    ...put([b(0.36, 0.19, 0.1, '4a4f78', 0, 0, 0, gloss), ...[-0.11, 0.11].map((x) => [cz(0.066, 0.02, 'd3d9e4', x, 0.085, 0.046, { n: 24, ...metal }), cz(0.054, 0.026, '2f3350', x, 0.085, 0.046, { n: 24 }), cz(0.022, 0.034, O, x, 0.085, 0.046)]), b(0.08, 0.05, 0.014, L, 0, 0.04, 0.05, glow), ...many(5, (i) => b(0.01, 0.014, 0.014, 'f4f1ea', -0.03 + i * 0.015, 0.105, 0.05)), b(0.3, 0.016, 0.014, P, 0, 0.162, 0.05), t([[-0.15, 0.18, 0], [-0.14, 0.24, 0], [0.14, 0.24, 0], [0.15, 0.18, 0]], 0.011, 0.011, 'd3d9e4', metal), rod([0.13, 0.19, -0.03], [0.22, 0.36, -0.03], 0.004, 'd3d9e4', { n: 6, ...metal })], [0.18, 0.05, 0.38], 10, 1.08),
    ...put([p([[-0.17, 0], [-0.13, 0.045], [0.13, 0.045], [0.17, 0], [0.13, -0.045], [-0.13, -0.045]], 0.016, L, 0, 0.05, 0, { r: FLAT, o: 1 }), ...[-0.1, 0.1].map((x) => [cz(0.02, 0.02, 'fafafa', x, 0.02, 0.035, { n: 14 }), cz(0.02, 0.02, 'fafafa', x, 0.02, -0.035, { n: 14 }), b(0.03, 0.016, 0.06, 'd3d9e4', x, 0.026, 0, metal)])], [0.54, 0.05, 0.38], [0, 24, 0], 1.0),
  ]);
};

// ---------------------------------------------------------------- 30. a small settlement round its fire, and the storm over it
const stormSettlement = () => {
  const G = '2f7d6a';
  const hut = (x, z, a, c, q = 1) => put([house(0.2, 0.13, 0.18, 0.13, 'b98a5c', c, { over: 0.04 }), ...[-0.095, 0.095].map((u) => b(0.018, 0.13, 0.014, '6b4632', u, 0, 0.09)), door(0, 0, 0.09, 0.06, 0.1, '6b4632', '8a6040'), b(0.036, 0.03, 0.012, 'ffc65c', 0, 0.145, 0.09, glow), b(0.034, 0.12, 0.034, '8d8795', 0.06, 0.18, -0.04)], [x, 0.1, z], a, q);
  return game(PS5, [
    isle(1.38, 0.84, 0.11, '4f8a5a', { seed: 2.7 }), isle(0.8, 0.46, 0.02, 'a88a5c', { seed: 1.4, y: 0.1, z: 0.12 }),
    ...[[-0.58, -0.14, 0.44], [-0.44, -0.24, 0.52], [0.58, -0.12, 0.46], [0.45, -0.24, 0.54], [-0.62, 0.1, 0.32], [0.63, 0.12, 0.3], [0.16, -0.28, 0.44], [-0.18, -0.28, 0.42]].map(([x, z, h], i) => pine(x, 0.1, z, h, i % 2 ? G : '3f9a80')),
    // The hearth: stone ring, tall fire, posts with banners.
    cy(0.15, 0.04, '8d8795', 0, 0.115, 0.14, { n: 12 }), cy(0.12, 0.05, '6d6878', 0, 0.115, 0.14, { n: 12 }), ...many(5, (i) => rod([0.09 * Math.cos(i * 1.257), 0.15, 0.14 + 0.09 * Math.sin(i * 1.257)], [0, 0.29, 0.14], 0.016, '7a5236')), ...flame(0, 0.17, 0.14, 1.5), ...flame(-0.05, 0.16, 0.17, 0.9), ...flame(0.05, 0.16, 0.17, 0.95),
    ...hut(-0.36, 0.06, 32, 'd2663f', 1.15), ...hut(0.36, 0.06, -32, 'd2663f', 1.15), ...hut(-0.02, -0.14, 0, '8f5fc0', 1.35), ...hut(-0.42, 0.34, 58, 'e0a03f', 0.85),
    // Work and stores.
    crate(0.3, 0.115, 0.34, 0.09, undefined, undefined, 14), crate(0.4, 0.115, 0.36, 0.08, undefined, undefined, -12), crate(0.34, 0.205, 0.35, 0.07, undefined, undefined, 30), ...barrel(0.5, 0.105, 0.28, 0.045, 0.1), ...[0, 1, 2].map((i) => round(0.024, 0.18, 'a87848', [-0.18 + (i % 2) * 0.05 - (i === 2 ? 0.05 : 0), 0.138 + (i === 2 ? 0.0 : 0), 0.38 + (i === 2 ? 0 : 0)], [0, 14, 0])), round(0.024, 0.18, 'b98a5c', [-0.18, 0.176, 0.38], [0, 14, 0]),
    // The storm: heavy cloud, rain in rods down to the trees, one bolt.
    ...[[-0.42, 1.12, -0.14, 0.17], [-0.16, 1.18, -0.12, 0.21], [0.14, 1.17, -0.12, 0.21], [0.42, 1.11, -0.14, 0.17], [-0.28, 1.05, 0.0, 0.14], [0.02, 1.07, 0.03, 0.17], [0.3, 1.05, 0.0, 0.14]].map(([x, y, z, r], i) => s(r, ['6a6f96', '7b80a8', '5c6188'][i % 3], x, y, z, { ky: 0.62, ...soft })),
    ...[[-0.52, -0.12, 0.45], [-0.4, -0.02, 0.4], [-0.27, -0.2, 0.3], [0.28, -0.2, 0.3], [0.42, -0.02, 0.4], [0.54, -0.12, 0.45], [0.16, -0.05, 0.5], [-0.14, -0.05, 0.5]].map(([x, z, y]) => rod([x - 0.05, y, z], [x, 1.06, z], 0.0045, '9fd0ff', { n: 6, ...glow })), p([[0.05, 0.3], [-0.05, 0.04], [0.005, 0.05], [-0.04, -0.2], [0.075, 0.1], [0.02, 0.095], [0.11, 0.3]], 0.02, 'ffe67a', 0.26, 0.8, -0.1, glow),
  ]);
};

// ---------------------------------------------------------------- 31. a cheerful university on its lawn
const campus = () => {
  const B = 'd97a52', W = 'fff4e2', S = '4f7fb8';
  return game(PS5, [
    slab(1.38, 0.84, 0.08, '7fce5c', { rr: 0.14 }), b(0.16, 0.012, 0.44, 'ecdcb8', 0, 0.075, 0.24), cy(0.16, 0.013, 'ecdcb8', 0, 0.075, 0.26, { n: 28 }), b(1.1, 0.012, 0.08, 'ecdcb8', 0, 0.075, 0.26),
    // Two wings and a clock tower with a pillared porch.
    ...[-1, 1].map((v) => put([b(0.42, 0.34, 0.26, B, 0, 0, 0), panes(0.42, 0.26, 0.03, 0.29, 4, 2, { every: 3, lit: 'ffe7a6', dark: '4a6a88' }), b(0.45, 0.024, 0.29, W, 0, 0.33, 0), p([[-0.17, 0], [0.17, 0], [0.09, 0.12], [-0.09, 0.12]], 0.44, S, 0, 0.352, 0, { r: SIDE })], [v * 0.4, 0.078, -0.12])),
    b(0.3, 0.62, 0.3, 'e58a60', 0, 0.078, -0.12), b(0.33, 0.028, 0.33, W, 0, 0.69, -0.12), b(0.22, 0.16, 0.22, W, 0, 0.71, -0.12), ...[0].map(() => [cz(0.082, 0.014, 'f0c245', 0, 0.565, 0.034, { n: 28, ...metal }), cz(0.07, 0.014, 'fffdf4', 0, 0.565, 0.039, { n: 28 }), rod([0, 0.565, 0.05], [0, 0.615, 0.05], 0.005, '3a3c44'), rod([0, 0.565, 0.05], [0.032, 0.55, 0.05], 0.005, '3a3c44')]), p(arch(0.12, 0.13), 0.23, '5a7898', 0, 0.72, -0.12), k(0.03, 0.05, 0.05, 'f0c245', 0, 0.75, -0.02, metal), k(0.17, 0, 0.2, S, 0, 0.865, -0.12), s(0.02, 'f0c245', 0, 1.07, -0.12, metal), ...flag(0, 1.07, -0.12, 0.15, 'ff6aa8', 0.13),
    ...[-0.13, -0.045, 0.045, 0.13].map((x) => k(0.018, 0.014, 0.22, W, x, 0.12, 0.09)), b(0.34, 0.044, 0.14, W, 0, 0.078, 0.09), p([[-0.18, 0], [0.18, 0], [0, 0.09]], 0.14, W, 0, 0.34, 0.09), ...door(0, 0.12, 0.034, 0.09, 0.17, '7a4a2c', W),
    // The oversized coursework: a mortar board, a stack of books, a flask, a giant pizza in the oven's glow.
    ...put([k(0.09, 0.105, 0.09, '4a4f78', 0, 0, 0, soft), b(0.32, 0.02, 0.32, '5a5f90', 0, 0.09, 0, { r: [0, 45, 0], ...soft }), s(0.014, 'f0c245', 0, 0.115, 0), t([[0, 0.115, 0], [0.12, 0.12, 0.08], [0.17, 0.08, 0.12], [0.175, 0.0, 0.125]], 0.006, 0.006, 'f0c245'), k(0.022, 0.008, 0.05, 'f0c245', 0.175, -0.03, 0.125)], [-0.45, 0.26, 0.28], [10, 0, -6], 0.95), ...[['e8574a', 0, 0], ['3fb0a0', 10, 0.062], ['ffc23c', -8, 0.12]].map(([c, a, y]) => put([b(0.24, 0.058, 0.17, c, 0, 0, 0), b(0.225, 0.04, 0.172, 'fffaf0', 0.012, 0.009, 0.004)], [-0.45, 0.078 + y, 0.28], a)),
    ...put([k(0.12, 0.03, 0.17, 'bfe9ff', 0, 0, 0, clear), k(0.112, 0.068, 0.085, '8fe04a', 0, 0.006, 0, glow), k(0.032, 0.034, 0.08, 'bfe9ff', 0, 0.165, 0, clear), lie(0.034, 0.007, 'e6f6ff', 0, 0.245, 0), ...[[0.0, 0.26, 0.026], [0.02, 0.31, 0.02]].map(([x, y, r]) => s(r, 'b8f07a', x, y, 0, glow))], [0.5, 0.078, 0.3], 0, 1.1),
    ...put([cy(0.11, 0.016, 'e0a856', 0, 0, 0, { n: 26 }), cy(0.095, 0.01, 'ffcf4a', 0, 0.012, 0, { n: 26 }), ...many(6, (i) => cy(0.018, 0.007, 'd8432f', 0.055 * Math.cos(i * 1.05), 0.02, 0.055 * Math.sin(i * 1.05), { n: 10 }))], [0.24, 0.085, 0.38], [16, 0, 0]), ...tree(0.62, 0.075, 0.04, 0.32, 'ff9f5a', 'f0833f'), ...tree(-0.63, 0.075, 0.06, 0.34, 'ffb85a', 'f0953f'),
  ]);
};

// ---------------------------------------------------------------- 32. a merchantman at the quay of a Caribbean port
const tradePort = () => {
  const store = (w, h, d, c, r) => [house(w, h, d, 0.1, c, r), ...[-0.25, 0.25].map((u) => [pane(u * w, h * 0.5, d / 2, 0.05, 0.075, '3f6f7a', 'fff4e2', gloss)]), door(0, 0, d / 2, 0.085, 0.15, '5a7a4a', 'fff4e2')];
  return game(XS, [
    sea(1.4, 0.86, '1fb0c0', 'd8f6f4'), b(1.36, 0.1, 0.26, 'dcc79c', 0, 0.05, -0.24), b(1.36, 0.02, 0.28, 'b9a27a', 0, 0.145, -0.24), ...many(9, (i) => cy(0.02, 0.13, '7c5236', -0.62 + i * 0.155, 0.05, -0.085)),
    ...put(store(0.28, 0.24, 0.17, 'ffd27a', 'c8553d'), [-0.5, 0.163, -0.27], 0), ...put(store(0.26, 0.32, 0.17, '8fd0c0', 'c8553d'), [-0.21, 0.163, -0.28], 0), ...put(store(0.3, 0.2, 0.17, 'f7a08a', 'b84a36'), [0.46, 0.163, -0.27], 0), ...palm(0.61, 0.16, -0.12, 0.46, 0.02), ...palm(0.24, 0.16, -0.15, 0.6, 0.05),
    // The ship, white canvas, tied up; a jetty with a crane loading it.
    ...put(ship({ wood: 'b5793f', wale: 'f4e6c8', trim: '7a4a2a', stripe: '2f6fa8', canvas: 'fdf6e4', masts: [[-0.24, 0.62, [[0.44, 0.34, 0.22], [0.7, 0.26, 0.14]]], [0.12, 0.74, [[0.38, 0.38, 0.27], [0.69, 0.3, 0.2]]]] }), [0.12, 0.045, 0.14], [0, -58, 0], 1.02).map((q) => q),
    b(0.2, 0.024, 0.5, 'b98a5c', -0.5, 0.13, 0.14), ...many(6, (i) => b(0.204, 0.01, 0.008, '7c5236', -0.5, 0.148, -0.06 + i * 0.085)), ...[-0.02, 0.18, 0.36].map((z) => [-0.59, -0.41].map((x) => cy(0.018, 0.13, '7c5236', x, 0.04, z))),
    ...put([b(0.03, 0.42, 0.03, '9a6538', 0, 0, 0), rod([0, 0.38, 0], [0.3, 0.52, 0], 0.013, '9a6538'), rod([0, 0.16, 0], [0.15, 0.44, 0], 0.01, '9a6538'), rod([0.29, 0.515, 0], [0.29, 0.31, 0], 0.004, 'e6d2ae', { n: 6 }), cz(0.03, 0.04, '7c5236', 0, 0.12, 0.02)], [-0.53, 0.15, 0.2], -8), ...crate(-0.243, 0.36, 0.24, 0.1, undefined, undefined, 20),
    ...barrel(-0.44, 0.152, 0.33, 0.042, 0.095), ...barrel(-0.54, 0.152, 0.34, 0.042, 0.095), blob([0.05, 0.05, 0.04, 3], 'e6d2ae', [-0.46, 0.2, 0.07], { f: 'cloth' }), ...crate(0.06, 0.163, -0.18, 0.09), ...crate(-0.03, 0.163, -0.17, 0.07, 'c9995c', '9a6a3a', 20), ...flag(-0.21, 0.6, -0.28, 0.16, '2f6fa8', 0.1),
  ]);
};

// ---------------------------------------------------------------- 33. the industrial town: works, bridge, paddle steamer
const steamTown = () => {
  const R = 'b5533c', I = '5f7a78';
  return game(XS, [
    sea(1.4, 0.86, '3f86a8'), b(1.36, 0.11, 0.38, '9a9288', 0, 0.045, -0.18), b(1.38, 0.022, 0.4, 'c4bbab', 0, 0.145, -0.18),
    // Works: saw-tooth roofs, chimneys with smoke, lit windows.
    ...put([b(0.6, 0.3, 0.24, R, 0, 0, 0), panes(0.6, 0.24, 0.03, 0.25, 6, 2, { every: 2, lit: 'ffd27a', dark: '4a5a68' }), b(0.62, 0.02, 0.26, 'e0cdb0', 0, 0.295, 0), ...[-0.2, 0, 0.2].map((x) => [p([[-0.1, 0], [0.1, 0], [0.1, 0.11]], 0.24, '6b7280', x, 0.313, 0), ...[-0.07, 0, 0.07].map((z) => b(0.012, 0.07, 0.055, 'ffe2a0', x + 0.1, 0.33, z, glow))])], [-0.34, 0.164, -0.2]),
    ...[[-0.56, -0.3, 0.72], [-0.36, -0.32, 0.84], [-0.14, -0.31, 0.66]].map(([x, z, h], i) => [k(0.055, 0.036, h, i % 2 ? 'c4664a' : R, x, 0.164, z), cy(0.046, 0.024, 'e0cdb0', x, 0.15 + h, z), ...[[0, 0.05, 0.05], [0.05, 0.12, 0.065], [0.12, 0.18, 0.075]].map(([u, v, r]) => s(r, 'c9ccd4', x + u, 0.15 + h + v, z + 0.01, soft))]),
    // Town hall with a dome, terraces.
    ...put([b(0.26, 0.32, 0.2, 'ecdcbc', 0, 0, 0), panes(0.26, 0.2, 0.03, 0.26, 3, 2, { every: 2 }), b(0.29, 0.022, 0.23, 'fff6e4', 0, 0.31, 0), cy(0.075, 0.09, 'fff6e4', 0, 0.33, 0), dome(0.08, '4fa890', 0, 0.42, 0, { ky: 1.1, f: 'satin' }), rod([0, 0.5, 0], [0, 0.6, 0], 0.008, 'f0c245', metal), p([[-0.09, 0], [0.09, 0], [0, 0.06]], 0.02, 'fff6e4', 0, 0.33, 0.1)], [0.2, 0.164, -0.22]), ...put([house(0.15, 0.24, 0.18, 0.09, 'c4664a', '4f5a70'), pane(0, 0.06, 0.09, 0.05, 0.07), pane(0, 0.16, 0.09, 0.05, 0.06)], [0.44, 0.164, -0.23]), ...put([house(0.15, 0.28, 0.18, 0.09, 'e0b070', '4f5a70'), pane(0, 0.06, 0.09, 0.05, 0.07), pane(0, 0.18, 0.09, 0.05, 0.06)], [0.6, 0.164, -0.23]),
    // Quay crane, the steamer.
    ...put([b(0.12, 0.05, 0.12, I, 0, 0, 0), ...[-0.04, 0.04].map((x) => rod([x, 0.04, 0], [x * 0.4, 0.34, 0.02], 0.009, I)), rod([0, 0.3, 0.02], [0, 0.42, 0.26], 0.012, I), rod([0, 0.1, -0.02], [0, 0.42, 0.26], 0.006, I), rod([0, 0.42, 0.26], [0, 0.28, 0.26], 0.003, '3a3c44', { n: 6 }), b(0.07, 0.05, 0.05, 'c9995c', 0, 0.23, 0.26)], [-0.55, 0.164, -0.02], 24),
    ...put([
      hull([[-0.5, 0.06, 0.03, 0.17, 3], [-0.35, 0.11, 0, 0.155, 3.4], [0.0, 0.12, 0, 0.145, 3.6], [0.32, 0.075, 0.01, 0.16, 3], [0.52, 0.008, 0.06, 0.2, 2]], '3f4756', { f: 'satin' }), t([[0.062, 0.172, -0.49], [0.112, 0.158, -0.35], [0.122, 0.148, 0], [0.077, 0.163, 0.32], [0.006, 0.204, 0.52]], 0.011, 0.01, 'e8c469', { m: 1 }), t([[0.058, 0.07, -0.49], [0.107, 0.05, -0.35], [0.118, 0.045, 0], [0.072, 0.055, 0.32], [0.01, 0.09, 0.5]], 0.013, 0.01, 'c23a34', { m: 1 }),
      b(0.16, 0.08, 0.44, 'fff6e4', 0, 0.145, -0.08), ...many(6, (i) => b(0.012, 0.035, 0.036, '4a5a68', 0.08, 0.17, -0.25 + i * 0.066, { m: 1, ...gloss })), b(0.19, 0.016, 0.48, 'c9995c', 0, 0.222, -0.08), b(0.11, 0.06, 0.1, 'fff6e4', 0, 0.236, 0.06), b(0.12, 0.014, 0.11, 'c9995c', 0, 0.294, 0.06),
      cx(0.13, 0.06, 'c23a34', 0.15, 0.1, -0.06, { n: 26, m: 1 }), cx(0.1, 0.066, 'fff6e4', 0.15, 0.1, -0.06, { n: 26, m: 1 }), cx(0.03, 0.074, 'e8c469', 0.15, 0.1, -0.06, { m: 1, ...metal }), ...[0, 45, 90, 135].map((a) => b(0.072, 0.2, 0.014, 'c23a34', 0.15, 0, -0.06, { r: [a, 0, 0], m: 1 })),
      ...[-0.16, -0.02].map((z) => [k(0.036, 0.034, 0.24, 'c23a34', 0, 0.23, z), cy(0.037, 0.04, '3a3c44', 0, 0.45, z), s(0.05, 'd9dce2', -0.01, 0.53, z - 0.02, soft), s(0.066, 'd9dce2', -0.02, 0.6, z - 0.09, soft)]), rod([0, 0.15, 0.3], [0, 0.52, 0.28], 0.009, '8a5a34'), rod([0, 0.15, -0.38], [0, 0.48, -0.4], 0.009, '8a5a34'), rod([0, 0.51, 0.28], [0, 0.21, 0.5], 0.003, 'e6d2ae', { n: 6 }),
    ].map((q) => (q.s === 'cut' && q.m && q.r?.[0] ? { ...q, at: [0.15, 0.1, -0.06] } : q)), [0.12, 0.05, 0.24], [0, 74, 0], 1.02),
  ]);
};

// ---------------------------------------------------------------- 34. the last room of a dead station, its crystal guarded
const lastRoom = () => {
  const N = '5c6488', C = '5ff0e0', M = 'ff5ab0';
  const gun = (x, z, a, c) => put([k(0.07, 0.05, 0.05, '8a92b4', 0, 0, 0), cy(0.025, 0.07, '6b7296', 0, 0.045, 0), b(0.1, 0.08, 0.12, 'f2a63a', 0, 0.105, 0, { e: 0.015, f: 'satin' }), ...[-0.026, 0.026].map((u) => [rod([u, 0.15, 0.04], [u, 0.16, 0.19], 0.014, '8a92b4', metal), cz(0.017, 0.02, c, u, 0.16, 0.19, { n: 12, ...glow })]), b(0.05, 0.02, 0.06, c, 0, 0.183, -0.01, glow), b(0.018, 0.09, 0.1, '8a92b4', 0.06, 0.1, 0, { m: 1 })], [x, 0.12, z], a, 1.15);
  return game(XS, [
    cut(ngon(0.72, 6).map(([u, v]) => [u * 0.98, v * 0.72]), 0.09, '454c70', [0, 0.045, 0.06], { r: FLAT, e: 0.02, f: 'satin' }), ...many(7, (i) => many(4, (j) => { const x = -0.48 + i * 0.16, z = -0.22 + j * 0.18 + (i % 2) * 0.09; return Math.abs(x) + Math.abs(z - 0.06) * 0.8 > 0.6 ? null : cut(ngon(0.092, 6), 0.022, (i + j) % 3 ? N : '6b7498', [x, 0.095, z], { r: FLAT, e: 0.005, f: 'satin' }); })),
    // Back walls with two blast doors, pipes and lamps.
    ...[-1, 1].map((v) => put([b(0.62, 0.56, 0.07, '4f5678', 0, 0, 0), b(0.64, 0.05, 0.1, '8a92b4', 0, 0.55, 0, metal), b(0.64, 0.05, 0.1, '8a92b4', 0, 0, 0, metal), p([[-0.15, 0], [0.15, 0], [0.15, 0.26], [0.09, 0.36], [-0.09, 0.36], [-0.15, 0.26]], 0.03, '8a92b4', 0, 0.04, 0.035, metal), p([[-0.115, 0], [0.115, 0], [0.115, 0.24], [0.07, 0.32], [-0.07, 0.32], [-0.115, 0.24]], 0.03, v < 0 ? M : C, 0, 0.045, 0.045, glow), p([[-0.105, 0], [-0.006, 0], [-0.006, 0.31], [-0.062, 0.31], [-0.105, 0.235]], 0.03, '6b7296', 0, 0.05, 0.052, { m: 1 }), ...[-0.23, 0.23].map((x) => [b(0.03, 0.4, 0.03, '6b7296', x, 0.08, 0.045), b(0.014, 0.26, 0.034, v < 0 ? M : C, x, 0.15, 0.05, glow)])], [v * 0.31, 0.085, -0.13], [0, v * -20, 0])),
    // The crystal in its cradle, cables out to the generators.
    k(0.17, 0.12, 0.08, '8a92b4', 0, 0.1, 0.12, metal), lie(0.13, 0.012, C, 0, 0.182, 0.12, glow), ...[45, 135, 225, 315].map((a) => { const u = Math.cos(a * RAD), v = Math.sin(a * RAD); return t([[u * 0.12, 0.17, 0.12 + v * 0.12], [u * 0.18, 0.3, 0.12 + v * 0.18], [u * 0.11, 0.42, 0.12 + v * 0.11]], 0.02, 0.01, 'f2a63a', { f: 'satin' }); }),
    ...put([turn([[0, 0], [0.09, 0.16], [0.1, 0.24], [0.05, 0.42], [0, 0.5]], C, [0, 0, 0], glow), turn([[0, 0.02], [0.05, 0.16], [0.056, 0.26], [0, 0.44]], 'eafffb', [0, 0.01, 0.05], glow)], [0, 0.17, 0.12], [0, 0, 5]), ...gem(-0.07, 0.17, 0.17, 0.04, 0.2, M, [8, 0, 24]), ...gem(0.08, 0.17, 0.16, 0.036, 0.17, '9a7bff', [8, 0, -26]),
    ...gun(-0.42, 0.24, -38, M), ...gun(0.42, 0.24, 38, C), ...[[-0.2, 0.44], [0.2, 0.44]].map(([x, z], i) => [cy(0.055, 0.12, '8a92b4', x, 0.1, z - 0.03, metal), cy(0.057, 0.03, i ? C : M, x, 0.14, z - 0.03, glow), t([[x, 0.12, z - 0.04], [x * 0.9, 0.115, z - 0.12], [x * 0.6, 0.125, 0.26]], 0.012, 0.012, 'f2a63a')]),
  ]);
};

// ---------------------------------------------------------------- 35. the water ball over its stadium, and a stage lit for a song
const waterSphere = () => {
  const G = 'e8b84a', T1 = '3f8f9a';
  return game(PS4, [
    slab(1.38, 0.84, 0.07, '3fb0d0', { rr: 0.16, ...gloss }), isle(1.2, 0.72, 0.05, 'd9c8a4', { seed: 0, y: 0.06, z: 0.0 }),
    // Bowl of stands, seen into from the front.
    ...many(4, (r) => many(13, (i) => { const R = 0.36 + r * 0.05, q = (180 + i * 15) * RAD; return b(0.108 + r * 0.013, 0.05 + r * 0.045, 0.05, (i + r) % 2 ? 'f4e6c8' : ['e0704a', '3f9fb0', 'e8b84a', 'c85a7a'][r], R * Math.cos(q), 0.11, 0.0 + R * 0.74 * Math.sin(q), { r: [0, -(180 + i * 15) - 90, 0] }); })),
    // Curved golden arms reach up and carry the sphere of water.
    ...[-1, 1].map((v) => [t([[v * 0.56, 0.1, -0.1], [v * 0.68, 0.45, -0.1], [v * 0.6, 0.85, -0.08], [v * 0.3, 1.14, -0.05]], 0.045, 0.012, G, metal), t([[v * 0.5, 0.1, 0.1], [v * 0.6, 0.32, 0.1], [v * 0.52, 0.62, 0.08], [v * 0.33, 0.72, 0.03]], 0.032, 0.01, G, metal), s(0.045, '6fe8ff', v * 0.56, 0.16, -0.05, glow)]),
    s(0.35, '4fc8f0', 0, 0.72, -0.02, { f: 'clear' }), s(0.33, '2f9fe0', 0, 0.72, -0.02, { f: 'clear' }), stand(0.35, 0.012, 'bff2ff', 0, 0.72, -0.02, glow), lie(0.35, 0.008, 'bff2ff', 0, 0.72, -0.02, glow), k(0.13, 0.2, 0.07, G, 0, 0.32, -0.02, metal), k(0.05, 0.11, 0.2, '8fe8ff', 0, 0.13, -0.02, glow),
    // In the water: a ball and its wake, two goals of rings.
    s(0.055, 'f4f7ff', 0.07, 0.8, 0.0, gloss), ...many(6, (i) => s(0.014, '5a7ae8', 0.07 + 0.054 * Math.cos(i * 1.05), 0.8 + 0.054 * Math.sin(i * 1.05), 0.012)), t([[0.03, 0.78, 0.0], [-0.08, 0.7, 0.0], [-0.2, 0.68, 0.0]], 0.03, 0.004, 'dffaff', glow), ...[-0.27, 0.27].map((x) => stand(0.07, 0.01, 'ffd06a', x, 0.72, -0.02, { r: SIDE, ...glow })), ...[[-0.1, 0.9], [0.18, 0.62], [-0.16, 0.56], [0.02, 0.98]].map(([x, y]) => s(0.014, 'eafcff', x, y, 0.05, glow)),
    // In front, the second story: a song stage, a mic, lamps, two water lilies.
    k(0.2, 0.18, 0.05, 'c85a9a', 0, 0.12, 0.33), cy(0.16, 0.012, 'ffd6ea', 0, 0.168, 0.33, { n: 26 }), lie(0.19, 0.008, 'fff0a8', 0, 0.165, 0.33, glow), cy(0.04, 0.012, 'c9ccd2', 0, 0.178, 0.33, metal), rod([0, 0.18, 0.33], [0, 0.36, 0.33], 0.007, 'c9ccd2', metal), rod([0, 0.36, 0.33], [0.015, 0.39, 0.36], 0.011, '4a4d58'), s(0.02, 'e9eef5', 0.02, 0.4, 0.37, metal), 
    ...[-0.52, 0.52].map((x) => [cy(0.075, 0.012, '4fae6a', x, 0.07, 0.38, { n: 14 }), ...many(7, (i) => blob([0.018, 0.04, 0.01], 'ffb8dc', [x + 0.03 * Math.cos(i * 0.9), 0.108, 0.38 + 0.03 * Math.sin(i * 0.9)], { r: [25 * Math.sin(i * 0.9), 0, -25 * Math.cos(i * 0.9)], f: 'satin' })), s(0.018, 'ffe06a', x, 0.105, 0.38, glow)]), ...[-0.24, 0.24].map((x) => [b(0.09, 0.14, 0.07, T1, x, 0.1, 0.36), cz(0.032, 0.014, '2f3a48', x, 0.19, 0.396), cz(0.018, 0.018, G, x, 0.19, 0.398, metal)]),
  ]);
};

const fish = (x, y, z, q, c, d, a = 0, tilt = 0) => put([blob([0.062, 0.036, 0.018, 2.1], c, [0, 0, 0], { f: 'satin' }), p([[0, 0], [-0.05, 0.036], [-0.036, 0], [-0.05, -0.036]], 0.01, d, -0.052, 0, 0), p([[-0.03, 0], [0.024, 0], [-0.02, 0.03]], 0.008, d, 0, 0.026, 0), s(0.006, '20242c', 0.042, 0.008, 0.012), s(0.006, '20242c', 0.042, 0.008, -0.012)], [x, y, z], [0, a, tilt], q);

// ---------------------------------------------------------------- 36. warm water: kelp, coral, a ray, a shoal and drowned arches
const reef = () => {
  const kelp = (x, z, h, c) => [t([[x, 0.08, z], [x + 0.05, 0.08 + h * 0.35, z], [x - 0.04, 0.08 + h * 0.7, z], [x + 0.03, 0.08 + h, z]], 0.014, 0.006, c), ...many(Math.round(h * 11), (i) => { const u = (i + 1) / (h * 11 + 1), v = i % 2 ? 1 : -1; return p([[0, 0], [v * 0.05, 0.03], [v * 0.1, 0.02], [v * 0.05, -0.012]], 0.01, i % 2 ? c : '6fc27a', x + 0.035 * Math.sin(u * 6), 0.08 + h * u, z, { r: [0, v * 25, 0] }); })];
  return game(PS4, [
    isle(1.38, 0.86, 0.1, 'e6d3a0', { seed: 1.8 }), isle(0.6, 0.3, 0.06, 'd2ba84', { seed: 2.4, x: -0.35, z: -0.12, y: 0.08 }),
    // Old blue-tiled arch, half buried.
    ...put([gate(0.5, 0.62, 0.12, 0.26, 0.46, '8fb7c4', 0, 0, 0), b(0.56, 0.05, 0.16, 'c2dbe0', 0, 0.61, 0), ...[-0.19, 0.19].map((x) => many(4, (i) => p([[0, 0.04], [0.03, 0], [0, -0.04], [-0.03, 0]], 0.014, '1f6fc0', x, 0.1 + i * 0.12, 0.062, gloss))), ...many(5, (i) => cz(0.018, 0.014, 'f0c245', -0.16 + i * 0.08, 0.565, 0.062, metal)), p([[-0.09, 0], [0.09, 0], [0, 0.12]], 0.1, '8fb7c4', 0, 0.655, 0)], [0.16, 0.06, -0.2], -8, 1.12), rock(0.52, 0.07, -0.16, 0.12, '8fb7c4', 3),
    ...kelp(-0.56, -0.06, 1.05, '3f9f5f'), ...kelp(-0.44, -0.2, 1.2, '4fae6a'), ...kelp(0.6, 0.04, 0.8, '3f9f5f'), ...kelp(-0.63, 0.14, 0.62, '4fae6a'),
    // A great ray gliding over, resting on the tallest weed and the arch.
    ...put([hull([[-0.22, 0.02, -0.01, 0.012, 2], [-0.12, 0.1, -0.03, 0.04, 2.2], [0.02, 0.12, -0.035, 0.05, 2.2], [0.14, 0.07, -0.02, 0.035, 2.2], [0.18, 0.03, -0.008, 0.02, 2]], '3a6fa8', { f: 'satin' }), ...[-1, 1].map((v) => p([[0.05, 0.12], [0.2, 0.05], [0.36, -0.12], [0.2, -0.08], [0.05, -0.16]].map(([u, w]) => [u * v, w]), 0.022, '3a6fa8', 0, 0.005, 0, { r: [90, v * -10, 0], e: 0.008, f: 'satin' })), ...[-1, 1].map((v) => p([[0.1, 0.06], [0.2, 0.02], [0.27, -0.08], [0.14, -0.05]].map(([u, w]) => [u * v, w]), 0.024, 'dfeaf2', 0, -0.002, 0, { r: [90, v * -10, 0] })), t([[0, 0, -0.2], [0.02, 0.01, -0.34], [-0.03, 0.03, -0.46]], 0.012, 0.003, '3a6fa8'), ...[-0.045, 0.045].map((x) => rod([x, 0.01, 0.16], [x * 1.2, 0.0, 0.225], 0.012, '3a6fa8'))], [-0.1, 0.98, 0.0], [26, 56, 8], 1.2),
    // The shoal swirls up along a strand of bubbles.
    t([[0.4, 0.09, 0.26], [0.36, 0.26, 0.23], [0.47, 0.36, 0.2], [0.27, 0.38, 0.2], [0.4, 0.48, 0.2], [0.24, 0.52, 0.19], [0.36, 0.62, 0.17], [0.5, 0.66, 0.15], [0.42, 0.79, 0.14], [0.3, 0.84, 0.12]], 0.005, 0.005, 'a8e4f4'),
    ...[[0.36, 0.26, 0.23, 1, 0], [0.47, 0.36, 0.2, 1, 1], [0.27, 0.38, 0.2, 1.1, 0], [0.4, 0.48, 0.2, 1, 1], [0.24, 0.52, 0.19, 0.95, 0], [0.36, 0.62, 0.17, 1.1, 1], [0.5, 0.66, 0.15, 1, 0], [0.42, 0.79, 0.14, 0.95, 0], [0.3, 0.84, 0.12, 0.9, 1]].map(([x, y, z, q, c]) => fish(x, y, z, q, c ? 'ffb42e' : 'ff7a3a', c ? 'fff0c8' : 'ffd9a8', x > 0.38 ? 200 : 10, 14)), ...[[0.3, 0.14], [0.345, 0.2], [0.33, 0.44], [0.4, 0.57], [0.4, 0.72], [0.36, 0.9]].map(([x, y], i) => s(0.015 + (i % 3) * 0.005, 'dff8ff', x, y, 0.18, clear)),
    // Corals, a clam, a star.
    ...[[-0.34, 0.3, 'ff6f91', 0.26], [0.02, 0.36, 'ff9f5a', 0.18]].map(([x, z, c, h]) => many(5, (i) => { const a = (i - 2) * 26 * RAD; return tc([[x, 0.09, z], [x + Math.sin(a) * h * 0.5, 0.09 + Math.cos(a) * h * 0.5, z + (i % 2) * 0.03], [x + Math.sin(a) * h * 0.75, 0.09 + h * Math.cos(a) * 0.98, z + (i % 2) * 0.05]], 0.026, 0.018, c); })), ...many(6, (i) => k(0.03, 0.036, 0.1 + (i % 3) * 0.035, 'b07ae8', -0.14 + (i % 3) * 0.055, 0.09, 0.32 + (i > 2 ? 0.06 : 0))), s(0.075, 'f0d23f', 0.56, 0.11, 0.26, { ky: 0.7 }), ...many(7, (i) => t([[0.56, 0.16, 0.26], [0.56 + 0.05 * Math.cos(i * 0.9), 0.13, 0.26 + 0.05 * Math.sin(i * 0.9)], [0.56 + 0.078 * Math.cos(i * 0.9), 0.09, 0.26 + 0.078 * Math.sin(i * 0.9)]], 0.006, 0.006, 'c8a52a')), p(star(0.055, 0.026), 0.022, 'ff6a4a', -0.54, 0.112, 0.34, { r: [-88, 0, 12] }),
  ]);
};

// ---------------------------------------------------------------- 37. a winged liner leaving its landing tower
const skyLiner = () => {
  const W = 'f7f4ea', B = '3a6fc0', G = 'e0b24c';
  return game(SW2, [
    isle(1.38, 0.84, 0.1, '7cc55a', { seed: 1.3 }), b(1.06, 0.012, 0.09, 'e6d6b0', 0, 0.092, 0.32, { r: [0, 6, 0] }),
    // Landing tower with its arm, a walled town, a mill.
    k(0.11, 0.085, 0.62, 'e9dfca', 0.36, 0.08, -0.14), ...[0.24, 0.42].map((y) => cy(0.105, 0.02, 'c98a5a', 0.36, 0.08 + y, -0.14)), cy(0.17, 0.035, 'c2b498', 0.36, 0.69, -0.14, { n: 22 }), ...many(10, (i) => rod([0.36 + 0.155 * Math.cos(i * 0.628), 0.72, -0.14 + 0.155 * Math.sin(i * 0.628)], [0.36 + 0.155 * Math.cos(i * 0.628), 0.775, -0.14 + 0.155 * Math.sin(i * 0.628)], 0.005, G, { n: 6, ...metal })), k(0.07, 0.06, 0.12, 'e9dfca', 0.36, 0.72, -0.14), k(0.095, 0, 0.14, 'd2603f', 0.36, 0.835, -0.14), ...[0.2, 0.36, 0.5].map((y) => b(0.03, 0.06, 0.02, 'ffdf94', 0.36, 0.08 + y, -0.14 + 0.108 - y * 0.036, glow)), b(0.24, 0.022, 0.07, 'c2b498', 0.18, 0.7, -0.1), rod([0.28, 0.62, -0.12], [0.1, 0.7, -0.1], 0.01, G, metal),
    ...[[0.52, 0.1, 'd2603f', 0.17, -14], [0.6, -0.12, '4f86b8', 0.2, -8], [0.36, 0.14, '4f86b8', 0.14, 8]].map(([x, z, c, h, a]) => put([house(0.16, h, 0.15, 0.1, 'f7ecd4', c), door(0, 0, 0.075, 0.045, 0.09), pane(0, h * 0.75, 0.075, 0.036, 0.04)], [x, 0.09, z], a)),
    ...put([k(0.095, 0.065, 0.32, 'f7ecd4', 0, 0, 0), k(0.085, 0, 0.11, 'd2603f', 0, 0.31, 0), door(0, 0, 0.092, 0.05, 0.1), cz(0.02, 0.07, '7a5236', 0, 0.31, 0.08), ...[20, 110, 200, 290].map((a) => put([b(0.011, 0.2, 0.012, '7a5236', 0, 0, 0), b(0.05, 0.15, 0.006, 'fbf6e8', 0.03, 0.045, 0)], [0, 0.31, 0.115], [0, 0, a]))], [-0.5, 0.09, 0.02], 14, 1.05),
    // The liner: long boat-shaped hull, promenade windows, wing sails with turning blades.
    ...put([
      hull([[-0.52, 0.03, 0.05, 0.15, 2.6], [-0.4, 0.1, -0.02, 0.17, 3], [-0.1, 0.135, -0.05, 0.16, 3], [0.2, 0.115, -0.04, 0.16, 2.8], [0.42, 0.05, 0.02, 0.165, 2.4], [0.54, 0.01, 0.1, 0.17, 2]], W, { f: 'satin' }), t([[0.05, 0.06, -0.5], [0.112, 0.04, -0.36], [0.139, 0.035, -0.1], [0.12, 0.04, 0.2], [0.055, 0.075, 0.42], [0.008, 0.13, 0.54]], 0.017, 0.012, B, { m: 1 }), t([[0.035, 0.155, -0.51], [0.1, 0.17, -0.38], [0.13, 0.162, -0.1], [0.112, 0.162, 0.2], [0.05, 0.168, 0.42], [0.006, 0.172, 0.55]], 0.01, 0.009, G, { m: 1, ...metal }),
      b(0.17, 0.07, 0.42, W, 0, 0.155, -0.06), ...many(7, (i) => b(0.012, 0.036, 0.036, 'ffdf94', 0.085, 0.172, -0.22 + i * 0.055, { m: 1, ...glow })), b(0.19, 0.016, 0.45, B, 0, 0.222, -0.06), hull([[0.1, 0.06, 0.15, 0.29, 3], [0.18, 0.055, 0.15, 0.285, 3], [0.24, 0.03, 0.15, 0.2, 2.6]], '35577a', gloss),
      p([[0.1, 0.08], [0.46, 0.0], [0.5, -0.06], [0.44, -0.14], [0.1, -0.12]], 0.022, B, 0, 0.13, -0.06, { r: [90, 8, 0], m: 1, f: 'satin' }), p([[0.36, 0.024], [0.46, 0.0], [0.5, -0.06], [0.44, -0.14], [0.34, -0.133]], 0.03, G, 0, 0.13, -0.06, { r: [90, 8, 0], m: 1, ...metal }), round(0.036, 0.16, W, [0.3, 0.105, -0.05], [0, 0, 0], { m: 1, f: 'satin' }), ...[0, 60, 120].map((a) => b(0.016, 0.2, 0.008, 'c9ccd2', 0.3, 0.005, 0.04, { r: [0, 0, a], m: 1 })), round(0.02, 0.03, G, [0.3, 0.105, 0.045], [0, 0, 0], { m: 1, ...metal }),
      p([[0, 0], [-0.22, 0.02], [-0.3, 0.3], [-0.18, 0.28]], 0.02, B, 0, 0.14, -0.24, { r: [0, -90, 0] }), p([[0.02, 0], [0.2, -0.08], [0.2, -0.15], [0.02, -0.12]], 0.018, B, 0, 0.34, -0.4, { r: [90, 0, 0], m: 1 }), ...[-0.2, 0.0].map((z) => [k(0.03, 0.026, 0.07, B, 0, 0.235, z), cy(0.028, 0.012, G, 0, 0.302, z, metal)]), lie(0.075, 0.012, '7fe8ff', 0, -0.06, -0.08, glow),
    ], [-0.16, 0.72, 0.17], [-4, -66, 5], 1.14),
    // It's carried by a bank of cloud rising from the meadow.
    ...[[-0.2, 0.15, 0.14, 0.11], [-0.12, 0.28, 0.1, 0.1], [-0.22, 0.4, 0.1, 0.115], [-0.13, 0.53, 0.1, 0.12], [-0.3, 0.55, 0.08, 0.09]].map(([x, y, z, r]) => s(r, 'f2f7fc', x, y, z, { ky: 0.8, ...soft })), ...tree(-0.34, 0.09, 0.32, 0.22), ...tree(0.14, 0.09, 0.4, 0.17), ...tuft(0.6, 0.1, 0.3),
  ]);
};

// ---------------------------------------------------------------- 38. a puppet theatre in a gas-lit city, its stage empty but for strings
const puppetTheatre = () => {
  const R = 'a82a3a', G = 'd9a441', W = '5a4a52';
  return game(SW2, [
    slab(1.38, 0.84, 0.06, '5c5a68', { rr: 0.05 }), ...many(12, (i) => many(4, (j) => (i * 3 + j * 5) % 4 ? b(0.1, 0.014, 0.075, (i + j) % 2 ? '7a788a' : '6c6a7c', -0.61 + i * 0.111 + (j % 2) * 0.02, 0.054, 0.2 + j * 0.088, { e: 0.005 }) : null)),
    // City front at each side: tall windows, mansards.
    ...[-0.53, 0.53].map((x, i) => put([b(0.26, 0.72, 0.18, i ? '8a7a86' : '7c7488', 0, 0, 0), panes(0.26, 0.18, 0.06, 0.62, 2, 4, { every: 3, lit: 'ffcf80', dark: '3f4256', hh: 0.62 }), b(0.29, 0.022, 0.21, 'c9bcae', 0, 0.71, 0), p([[-0.13, 0], [0.13, 0], [0.09, 0.15], [-0.09, 0.15]], 0.18, '46506a', 0, 0.73, 0), b(0.07, 0.09, 0.03, 'c9bcae', 0, 0.75, 0.085), b(0.045, 0.06, 0.03, 'ffcf80', 0, 0.76, 0.09, glow), b(0.05, 0.12, 0.05, '7c5a50', 0.05, 0.86, -0.03)], [x, 0.055, -0.22])),
    // The theatre: stage box, gilt arch, looped curtains.
    b(0.76, 0.2, 0.34, W, 0, 0.055, -0.08), ...many(5, (i) => p([[0, 0.05], [0.05, 0], [0, -0.05], [-0.05, 0]], 0.014, G, -0.28 + i * 0.14, 0.155, 0.094, metal)), b(0.8, 0.026, 0.38, G, 0, 0.25, -0.08, metal), b(0.72, 0.62, 0.04, '3a2c44', 0, 0.27, -0.24), cz(0.15, 0.02, 'f7ecc8', 0.0, 0.62, -0.215, { n: 30, ...glow }),
    ...[-0.36, 0.36].map((x) => [k(0.036, 0.03, 0.6, G, x, 0.27, 0.05, metal), cy(0.046, 0.025, G, x, 0.27, 0.05, metal), cy(0.046, 0.025, G, x, 0.86, 0.05, metal)]), b(0.8, 0.05, 0.36, W, 0, 0.88, -0.08), p([[-0.42, 0], [0.42, 0], [0.42, 0.04], [0.2, 0.09], [0, 0.22], [-0.2, 0.09], [-0.42, 0.04]], 0.06, R, 0, 0.92, 0.08), p([[-0.36, 0.015], [0.36, 0.015], [0.18, 0.065], [0, 0.18], [-0.18, 0.065]], 0.07, G, 0, 0.92, 0.078, metal), gear(0.055, 0.03, W, 0, 1.0, 0.118, { teeth: 10 }),
    ...[-1, 1].map((v) => [0, 1, 2, 3].map((i) => t([[v * (0.32 - i * 0.045), 0.88, 0.02 + (i % 2) * 0.014], [v * (0.33 - i * 0.03), 0.64, 0.03 + (i % 2) * 0.014], [v * (0.325 - i * 0.008), 0.48, 0.035], [v * (0.33 - i * 0.022), 0.28, 0.02 + (i % 2) * 0.014]], 0.03, 0.026, i % 2 ? 'c23a4a' : R, soft))), ...[-0.32, 0.32].map((x) => lie(0.04, 0.01, G, x, 0.49, 0.04, metal)), ...many(6, (i) => dome(0.06, i % 2 ? 'c23a4a' : R, -0.275 + i * 0.11, 0.885, 0.045, { r: [180, 0, 0], ky: 1.2, ...soft })),
    // On stage: control bars and strings, holding a brass heart; a stool, a tool box.
    rod([-0.12, 0.84, -0.06], [0.12, 0.8, -0.06], 0.012, 'c98a55'), rod([0, 0.82, -0.13], [0, 0.82, 0.01], 0.012, 'c98a55'), rod([0, 0.82, -0.06], [0, 0.9, -0.06], 0.006, 'e9e4d6'), ...[[-0.11, 0.838, -0.075, 0.56], [0.11, 0.8, 0.075, 0.56], [0, 0.82, 0, 0.6]].map(([x, y, u, w]) => rod([x, y, -0.06], [u, w, -0.05], 0.0035, 'f4f0e4', { n: 6 })), p([[0, -0.1], [0.1, 0.0], [0.105, 0.06], [0.06, 0.09], [0, 0.05], [-0.06, 0.09], [-0.105, 0.06], [-0.1, 0]], 0.06, 'c9853a', 0, 0.52, -0.05, { o: 1, e: 0.02, ...metal }), gear(0.042, 0.02, 'ffd06a', 0, 0.53, -0.008, { teeth: 9, ...glow }), 
    ...put([cy(0.075, 0.02, 'c98a55', 0, 0.12, 0), ...[0, 120, 240].map((a) => rod([0.05 * Math.cos(a * RAD), 0.12, 0.05 * Math.sin(a * RAD)], [0.07 * Math.cos(a * RAD), 0, 0.07 * Math.sin(a * RAD)], 0.01, '8a5a38'))], [0, 0.275, -0.05]), ...put([b(0.15, 0.07, 0.08, '7c4a34', 0, 0, 0), tc([[-0.05, 0.07, 0], [-0.04, 0.1, 0], [0.04, 0.1, 0], [0.05, 0.07, 0]], 0.007, 0.007, G)], [0.24, 0.276, 0.0], -16),
    ...lamp(-0.5, 0.055, 0.24, 0.46, 'fff0b0', '6a7080'), ...lamp(0.5, 0.055, 0.24, 0.46, 'fff0b0', '6a7080'), ...put([gear(0.075, 0.03, 'c9853a', 0, 0, 0, { teeth: 12 })], [-0.3, 0.13, 0.3], [-14, 20, 0]), ...put([gear(0.05, 0.026, '9aa0b0', 0, 0, 0, { teeth: 10 })], [-0.2, 0.085, 0.38], [-80, 0, 0]), k(0.06, 0.07, 0.1, '7c4a34', 0.32, 0.06, 0.3), ...many(3, (i) => rod([0.3 + i * 0.02, 0.12, 0.3], [0.27 + i * 0.05, 0.28, 0.3], 0.009, 'd9b48a')),
  ]);
};

// ---------------------------------------------------------------- 39. eight roads from one fire, half by day and half by night
const eightRoads = () => {
  const vox = (x, y, z, w, h, d, c, o) => b(w, h, d, c, x, y, z, { e: 0.005, ...o });
  const lands = ['8fd06a', 'f0d890', 'e8a45a', 'cfe0ea', '6f8fd0', '5a6ab8', '8f7ac8', '4f9a8a'];
  const sites = [
    // By day: forest, coast, canyon, snow. By night: harbour town, works, theatre quarter, marsh.
    [vox(0, 0, 0, 0.03, 0.1, 0.03, '8a5a38'), vox(0, 0.09, 0, 0.15, 0.09, 0.13, '4fae55'), vox(0, 0.17, 0, 0.09, 0.07, 0.08, '63c25e'), vox(0.1, 0, 0.03, 0.02, 0.05, 0.02, '8a5a38'), vox(0.1, 0.05, 0.03, 0.08, 0.09, 0.08, '4fae55')],
    [vox(0, 0, 0, 0.1, 0.16, 0.1, 'fbf6ea'), vox(0, 0.16, 0, 0.08, 0.08, 0.08, 'e8574a'), vox(0, 0.24, 0, 0.06, 0.05, 0.06, 'fff0a0', glow), vox(0, 0.29, 0, 0.08, 0.02, 0.08, 'e8574a')],
    [vox(-0.03, 0, 0, 0.12, 0.22, 0.12, 'd2703f'), vox(-0.03, 0.22, 0, 0.15, 0.05, 0.14, 'e8935a'), vox(0.08, 0, 0.03, 0.08, 0.12, 0.09, 'c2603a'), vox(0.09, 0.12, 0.03, 0.02, 0.07, 0.02, '4f9a4a')],
    [vox(0, 0, 0, 0.17, 0.09, 0.15, 'b4c2d2'), vox(0, 0.09, 0, 0.13, 0.09, 0.12, 'c9d6e2'), vox(0, 0.18, 0, 0.08, 0.09, 0.08, 'f4f9fd'), vox(0, 0.27, 0, 0.04, 0.05, 0.04, 'ffffff')],
    [vox(0, 0, 0, 0.13, 0.13, 0.11, '8a93c0'), vox(0, 0.13, 0, 0.16, 0.03, 0.14, 'c05a6a'), vox(0, 0.16, 0, 0.1, 0.03, 0.14, 'c05a6a'), vox(0, 0.19, 0, 0.05, 0.03, 0.14, 'c05a6a'), vox(0, 0.05, 0.056, 0.04, 0.05, 0.012, 'ffd27a', glow)],
    [vox(-0.02, 0, 0, 0.16, 0.1, 0.12, '9a6a70'), vox(-0.06, 0.1, 0, 0.045, 0.16, 0.045, 'b87a70'), vox(-0.06, 0.26, 0, 0.055, 0.05, 0.05, 'aab0d0'), vox(-0.03, 0.31, 0, 0.07, 0.05, 0.06, 'c2c8e0'), ...[-0.05, 0.02].map((x) => vox(x, 0.04, 0.062, 0.035, 0.035, 0.012, 'ffd27a', glow))],
    [vox(0, 0, 0, 0.15, 0.16, 0.12, '9a7ad0'), vox(0, 0.16, 0, 0.18, 0.03, 0.14, 'f0c245'), vox(0, 0.19, 0, 0.1, 0.06, 0.1, '7a5ab8'), vox(0, 0.02, 0.062, 0.08, 0.1, 0.012, 'ff8fc0', glow)],
    [vox(-0.02, 0, 0, 0.03, 0.16, 0.03, '5a5070'), vox(-0.02, 0.14, 0, 0.14, 0.05, 0.12, '3f8a7a'), vox(-0.02, 0.19, 0, 0.08, 0.05, 0.08, '4fa08a'), vox(0.08, 0, 0.02, 0.05, 0.03, 0.05, '7ff0d0', glow)],
  ];
  return game(SW2, [
    slab(1.4, 0.86, 0.05, '4a4668', { rr: 0.03 }),
    ...many(8, (i) => { const a = (i * 45 + 22.5) * RAD, right = i < 2 || i > 5, u = Math.cos(a), v = Math.sin(a), q = right ? [4, 5, 0, 0, 0, 0, 6, 7][i] : i - 2; const y = 0.05 + (v < 0 ? 0.16 : 0.0) + (Math.abs(u) < 0.5 && v < 0 ? 0.12 : 0), x = u * 0.52, z = 0.06 + v * 0.3; return [
      vox(x, 0.05, z, 0.31, y - 0.05 + 0.07, 0.21, right ? '3f4680' : 'a87848'), vox(x, y + 0.06, z, 0.312, 0.03, 0.212, lands[q]), ...put(sites[q], [x, y + 0.09, z - 0.015], 0, 1.18),
      // The road in, a step at a time.
      ...many(3, (n) => vox(u * (0.14 + n * 0.08), 0.1 + (y - 0.05) * ((n + 0.5) / 3) * 0.6, 0.06 + v * (0.12 + n * 0.05), 0.075, 0.02, 0.06, right ? '9aa4e0' : 'f4e2b8')),
    ]; }),
    vox(0, 0.05, 0.06, 0.34, 0.06, 0.26, '7a6a7a'), ...many(8, (i) => vox(0.075 * Math.cos(i * 45 * RAD), 0.11, 0.06 + 0.06 * Math.sin(i * 45 * RAD), 0.035, 0.025, 0.03, 'b4b0bc')), vox(0, 0.11, 0.06, 0.1, 0.09, 0.09, 'ff7a2a', glow), vox(0, 0.2, 0.06, 0.07, 0.1, 0.065, 'ffb03a', glow), vox(0.01, 0.3, 0.06, 0.04, 0.09, 0.04, 'ffe88a', glow),
    // Sun over the day, moon over the night, each built of blocks on a post.
    ...put([vox(0, -0.09, 0, 0.18, 0.18, 0.05, 'ffc63a', glow), vox(0, -0.12, 0, 0.1, 0.24, 0.045, 'ffc63a', glow), vox(0, -0.05, 0, 0.24, 0.1, 0.045, 'ffc63a', glow), ...[0, 90, 180, 270].map((a) => put([vox(0, 0.14, 0, 0.035, 0.05, 0.04, 'ffe07a', glow)], [0, 0, 0], [0, 0, a])), vox(0, -0.6, -0.005, 0.022, 0.5, 0.022, 'f4e2b8')], [-0.32, 1.02, -0.24]),
    ...put([...many(5, (i) => many(5, (j) => (Math.abs(i - 2) === 2 && Math.abs(j - 2) === 2 ? null : vox((i - 2) * 0.046, (j - 2) * 0.046 - 0.023, 0, 0.047, 0.047, 0.05, [[1, 3], [3, 1], [3, 2], [2, 4]].some(([u, v]) => u === i && v === j) ? 'a9b6e8' : 'eef2ff', glow)))).flat(), vox(0, -0.62, -0.005, 0.022, 0.53, 0.022, '9aa4e0')], [0.34, 1.02, -0.24]),
  ]);
};

// ---------------------------------------------------------------- 40. an eclipse over a drowned golden city
const blackSun = () => {
  const G = 'e0a83a', K = '4a3f4a', E = 'ffb52e';
  const spire = (x, z, h, r, a) => put([hull([[0, r, -r * 0.7, r * 0.7, 3], [h * 0.45, r * 0.75, -r * 0.55, r * 0.55, 3], [h * 0.8, r * 0.4, -r * 0.3, r * 0.3, 2.6], [h, 0.006, -0.006, 0.006, 2]], K, { r: FLAT, f: 'satin' }), ...[0.24, 0.46, 0.66].map((q) => cy(r * (1.02 - q * 0.5), 0.016, G, 0, h * q, 0, { ...metal })), b(0.014, h * 0.5, 0.014, E, 0, h * 0.12, r * 0.66, { r: [-3, 0, 0], ...glow })], [x, 0.09, z], [0, 0, a]);
  return game(PS5, [
    isle(1.38, 0.84, 0.1, '7a4a3a', { seed: 2.2 }), isle(0.9, 0.36, 0.02, 'ff8a2a', { seed: 1.5, y: 0.09, z: 0.24, ...glow }), isle(0.8, 0.29, 0.022, 'ffc04a', { seed: 1.9, y: 0.092, z: 0.24, ...glow }),
    // The sun, gone black: corona, disc, long rays.
    ...many(20, (i) => { const a = i * 18; return p([[-0.022, 0.32], [0.022, 0.32], [0, i % 2 ? 0.44 : 0.55]], 0.02, i % 2 ? 'ff8a2a' : E, 0, 0.86, -0.27, { r: [0, 0, a + 9], ...glow }); }), cz(0.36, 0.04, E, 0, 0.86, -0.26, { n: 40, ...glow }), cz(0.325, 0.05, 'fff0b8', 0, 0.86, -0.255, { n: 40, ...glow }), cz(0.295, 0.066, '2b222c', 0.012, 0.87, -0.25, { n: 40, f: 'satin' }), k(0.09, 0.04, 0.46, K, 0, 0.08, -0.26),
    ...spire(-0.5, -0.08, 0.82, 0.1, 7), ...spire(-0.32, -0.14, 0.5, 0.075, -4), ...spire(0.5, -0.08, 0.7, 0.1, -8), ...spire(0.33, -0.15, 0.56, 0.075, 5),
    // A great stair and gate going down into the light.
    ...many(4, (i) => b(0.42 - i * 0.05, 0.05, 0.09, i % 2 ? '6a5660' : '7a6670', 0, 0.09 + i * 0.045, 0.06 - i * 0.055)), ...put([gate(0.34, 0.4, 0.07, 0.16, 0.28, '6a5660', 0, 0, 0), p([[-0.2, 0], [0.2, 0], [0.13, 0.06], [0, 0.13], [-0.13, 0.06]], 0.08, G, 0, 0.395, 0, metal), b(0.15, 0.26, 0.02, 'ffd06a', 0, 0.01, -0.015, glow)], [0, 0.25, -0.14]), ...[-0.24, 0.24].map((x) => [k(0.03, 0.022, 0.24, G, x, 0.09, 0.05, metal), lie(0.05, 0.01, G, x, 0.34, 0.05, { r: [70, 0, 0], ...metal }), s(0.03, E, x, 0.35, 0.05, glow)]),
    // A crashed scout pod at the shore.
    ...put([blob([0.1, 0.085, 0.13, 2.4], 'e6e9ee', [0, 0.05, 0], { f: 'satin' }), blob([0.07, 0.05, 0.07], '3a5a78', [0, 0.095, 0.055], gloss), ...[-1, 1].map((v) => p([[0, 0], [0.13, -0.05], [0.14, -0.12], [0, -0.1]].map(([u, w]) => [u * v, w]), 0.018, 'd2603f', v * 0.08, 0.05, 0, { r: [90, 0, v * 12] })), cz(0.05, 0.03, '8a8f9a', 0, 0.05, -0.13, metal)], [0.44, 0.1, 0.3], [-12, -50, 14], 1.1),
    ...[[-0.52, 0.3, 0.08], [-0.38, 0.4, 0.05], [0.6, 0.12, 0.07], [0.28, 0.42, 0.04]].map(([x, z, r], i) => rock(x, 0.085, z, r, '5f4650', i + 2)), ...[[-0.18, 0.28], [0.12, 0.32], [-0.02, 0.2]].map(([x, z], i) => lie(0.05 + i * 0.012, 0.005, 'fff0b8', x, 0.114, z, glow)),
  ]);
};

/** A twin-tailed fighter, nose to +z. */
const jet = (c, d, e) => [
  hull([[-0.42, 0.075, -0.03, 0.05, 4], [-0.2, 0.09, -0.04, 0.065, 4], [0.05, 0.075, -0.035, 0.075, 3.4], [0.25, 0.042, -0.025, 0.062, 2.6], [0.42, 0.022, -0.015, 0.03, 2.2], [0.54, 0.004, 0.002, 0.012, 2]], c, { f: 'satin' }), hull([[0.04, 0.02, 0.05, 0.085, 2.2], [0.12, 0.034, 0.045, 0.108, 2.2], [0.22, 0.03, 0.04, 0.092, 2.2], [0.31, 0.012, 0.035, 0.055, 2]], '3f6f94', gloss),
  p([[0.06, 0.2], [0.13, 0.1], [0.42, -0.16], [0.42, -0.23], [0.2, -0.22], [0.06, -0.26]], 0.018, c, 0, 0.005, 0, { r: [90, 0, 0], m: 1, f: 'satin' }), p([[0.36, -0.107], [0.42, -0.16], [0.42, -0.23], [0.34, -0.226]], 0.024, e, 0, 0.005, 0, { r: [90, 0, 0], m: 1, f: 'satin' }), p([[0.07, -0.26], [0.23, -0.38], [0.23, -0.44], [0.07, -0.41]], 0.014, d, 0, 0.0, 0, { r: [90, 0, 0], m: 1 }),
  p([[0, 0], [-0.17, 0], [-0.23, 0.17], [-0.14, 0.17]], 0.014, d, 0.07, 0.045, -0.2, { r: [0, -90, -14], m: 1 }), p([[-0.127, 0.13], [-0.216, 0.13], [-0.23, 0.17], [-0.14, 0.17]], 0.018, e, 0.07, 0.045, -0.2, { r: [0, -90, -14], m: 1 }),
  b(0.05, 0.055, 0.16, d, 0.09, -0.045, 0.06, { m: 1 }), b(0.04, 0.042, 0.012, '20242c', 0.09, -0.038, 0.141, { m: 1 }), round(0.036, 0.09, '6a707c', [0.04, 0.008, -0.44], [0, 0, 0], { m: 1, ...metal }), round(0.027, 0.03, 'ff9a3a', [0.04, 0.008, -0.478], [0, 0, 0], { m: 1, ...glow }), ...[0.2, 0.3].map((x) => [rod([x, -0.025, -0.2], [x, -0.025, 0.02], 0.011, 'f4f6fa', { m: 1 }), b(0.008, 0.022, 0.09, d, x, -0.02, -0.1, { m: 1 })]),
];

// ---------------------------------------------------------------- 41. two fighters breaking over the clouds
const overClouds = () => game(PS5, [
  ...[[-0.48, 0.12, 0.2, 0.2], [-0.18, 0.13, 0.3, 0.19], [0.16, 0.12, 0.32, 0.19], [0.48, 0.12, 0.2, 0.2], [-0.36, 0.14, -0.1, 0.2], [0.0, 0.15, -0.04, 0.23], [0.36, 0.14, -0.1, 0.2], [-0.6, 0.09, 0.02, 0.13], [0.62, 0.09, 0.02, 0.13]].map(([x, y, z, r], i) => s(r, i % 3 ? 'f4f8fd' : 'dfeaf6', x, y, z, { ky: 0.6, ...soft })),
  // Peaks through the cloud; a low sun.
  k(0.2, 0, 0.42, '7488a8', 0.44, 0.1, -0.2), k(0.1, 0, 0.205, 'fafdff', 0.44, 0.32, -0.2), k(0.15, 0, 0.3, '8a9cba', 0.26, 0.1, -0.22), k(0.075, 0, 0.155, 'fafdff', 0.26, 0.25, -0.22), cz(0.17, 0.04, 'ffc65a', -0.46, 0.37, -0.26, { n: 36, ...glow }), cz(0.215, 0.03, 'ff9f5a', -0.46, 0.37, -0.27, { n: 36, ...glow }), 
  // The trails lift each aircraft.
  ...[-0.045, 0.045].map((d) => t([[-0.5, 0.16, 0.26 + d], [-0.42, 0.3, 0.22 + d], [-0.28, 0.46, 0.18 + d], [-0.12, 0.6, 0.15 + d]], 0.032, 0.014, 'f4f8fd', soft)), ...put(jet('8a9ab0', '65758c', 'f0b93c'), [0.14, 0.74, 0.12], [-28, 60, 30], 1.12),
  ...[-0.025, 0.025].map((d) => t([[0.6, 0.12, -0.1], [0.6, 0.5, -0.12 + d], [0.42, 0.86, -0.13 + d], [0.16, 1.05, -0.14 + d]], 0.026, 0.01, 'e8f1fa', soft)), ...put(jet('d9dee8', '9aa6b8', 'd2413a'), [-0.12, 1.13, -0.12], [-14, -70, -34], 0.62),
  // Flares falling away.
  ...[[0.42, 0.36, 0.26], [0.5, 0.28, 0.3], [0.34, 0.27, 0.34]].map(([x, y, z]) => [s(0.024, 'fff0a8', x, y, z, glow), t([[x, y, z], [x + 0.02, y - 0.06, z], [x + 0.01, y - 0.18, z]], 0.012, 0.012, 'f4f8fd', soft)]),
]);

// ---------------------------------------------------------------- 42. a trade city's square: the great bell, a tram, towers going up behind
const bellSquare = () => {
  const W = 'efe6d2', G = 'e0b24c';
  return game(SW2, [
    slab(1.38, 0.84, 0.06, 'b8b2a8', { rr: 0.05 }), cy(0.3, 0.012, 'd9d0be', -0.18, 0.055, 0.12, { n: 30 }), lie(0.29, 0.008, 'c9764a', -0.18, 0.068, 0.12),
    // The very tall tower and its neighbours.
    ...put([b(0.24, 1.18, 0.16, '7fa4c8', 0, 0, 0, gloss), panes(0.24, 0.16, 0.02, 1.13, 3, 14, { every: 4, lit: 'fff0b8', dark: '4a6f94', ww: 0.75, hh: 0.62 }), ...[0.4, 0.8].map((y) => b(0.26, 0.022, 0.18, 'e6edf4', 0, y, 0)), b(0.18, 0.09, 0.12, 'e6edf4', 0, 1.17, 0), rod([0, 1.25, 0], [0, 1.4, 0], 0.009, 'c9ccd2', metal), s(0.013, 'ff4a3a', 0, 1.4, 0, glow)], [0.3, 0.055, -0.26]), ...block(0.55, -0.24, 0.2, 0.18, 0.62, 'c98a6a', { y: 0.055, rows: 6, top: W }), ...block(0.06, -0.28, 0.2, 0.13, 0.52, 'd8b48a', { y: 0.055, rows: 5, top: W }), ...block(-0.56, -0.24, 0.22, 0.18, 0.56, 'c47a62', { y: 0.055, rows: 5, top: W }), ...block(-0.3, -0.29, 0.24, 0.12, 0.7, 'b8a6c0', { y: 0.055, rows: 7, top: W }),
    // The bell in its open pavilion.
    ...put([k(0.17, 0.15, 0.05, W, 0, 0, 0), cy(0.13, 0.02, 'd9d0be', 0, 0.048, 0), ...[45, 135, 225, 315].map((a) => k(0.02, 0.016, 0.34, W, 0.11 * Math.cos(a * RAD), 0.06, 0.11 * Math.sin(a * RAD))), cy(0.15, 0.028, W, 0, 0.395, 0, { n: 26 }), dome(0.145, '4f9a8a', 0, 0.42, 0, { ky: 0.7, f: 'satin' }), s(0.022, G, 0, 0.53, 0, metal), turn([[0, 0.17], [0.03, 0.165], [0.045, 0.14], [0.052, 0.07], [0.082, 0.012], [0.082, 0], [0.066, 0], [0.04, 0.07], [0, 0.13]], G, [0, 0.18, 0], metal), rod([0, 0.34, 0], [0, 0.4, 0], 0.012, '6a5a48'), rod([0, 0.3, 0], [0, 0.185, 0], 0.007, '6a5a48'), s(0.018, '6a5a48', 0, 0.178, 0)], [-0.18, 0.066, 0.1], 0, 1.3),
    // Tram on its rails, wire above.
    ...[0.3, 0.42].map((z) => b(1.36, 0.01, 0.014, '7a7f8a', 0, 0.055, z, metal)), ...put([b(0.17, 0.05, 0.46, '4a4d58', 0, 0.015, 0), b(0.19, 0.09, 0.5, '2f8f6a', 0, 0.05, 0, gloss), b(0.182, 0.11, 0.49, 'f7efd8', 0, 0.138, 0), ...many(5, (i) => b(0.012, 0.075, 0.074, '4a6478', 0.092, 0.155, -0.18 + i * 0.09, { m: 1, ...gloss })), ...[-1, 1].map((v) => [b(0.13, 0.075, 0.012, '4a6478', 0, 0.155, v * 0.248, gloss), cz(0.018, 0.014, 'fff3c4', 0, 0.095, v * 0.252, glow)]), b(0.2, 0.024, 0.52, '2f8f6a', 0, 0.246, 0), b(0.1, 0.03, 0.3, 'f7efd8', 0, 0.268, 0), b(0.194, 0.012, 0.5, G, 0, 0.132, 0, metal), rod([0, 0.29, 0], [0, 0.4, -0.07], 0.006, '4a4d58'), rod([-0.05, 0.4, -0.07], [0.05, 0.4, -0.07], 0.006, '4a4d58'), ...[-0.14, 0.14].map((z) => cx(0.03, 0.18, '6a707c', 0, 0.03, z, metal))], [0.34, 0.055, 0.36], 90, 1.0), rod([-0.66, 0.46, 0.36], [0.67, 0.46, 0.36], 0.004, '6a707c', { n: 6 }), ...[-0.65, 0.66].map((x) => [rod([x, 0.055, 0.45], [x, 0.52, 0.45], 0.011, '4f7a6a'), rod([x, 0.48, 0.45], [x, 0.46, 0.35], 0.006, '4f7a6a')]),
    ...[[-0.52, 0.28], [-0.5, 0.0]].map(([x, z]) => tree(x, 0.055, z, 0.26)), ...lamp(0.14, 0.055, 0.12, 0.26), ...lamp(0.42, 0.055, 0.08, 0.26),
  ]);
};

const patterned = (R, H, c, d) => { const w = (y) => Math.sin(Math.min(1, Math.max(0, y / H)) ** 0.82 * Math.PI) ** 0.62 * R; return [turn(many(17, (i) => [i % 16 ? w((i / 16) * H) : 0, (i / 16) * H]), c, [0, 0, 0], { f: 'satin' }), ...[0.24, 0.72].map((q) => { const n = 9; return t(many(n * 4 + 1, (i) => { const a = (i / (n * 4)) * 2 * Math.PI, y = H * q + (i % 4 === 1 ? 0.035 : i % 4 === 3 ? -0.035 : 0) * (R / 0.2); return [w(y) * Math.cos(a), y, w(y) * Math.sin(a)]; }), 0.011, 0.011, d); }), ...many(8, (i) => { const a = i * 45 * RAD, y = H * 0.47; return s(0.036 * (R / 0.2), d, w(y) * 0.93 * Math.sin(a), y, w(y) * 0.93 * Math.cos(a), { ky: 1.25 }); })]; };

// ---------------------------------------------------------------- 43. a nest of great eggs under crystal growth
const nest = () => game(PS5, [
  isle(1.38, 0.84, 0.1, '9a7a58', { seed: 1.4 }), isle(0.7, 0.36, 0.02, '86bf5a', { seed: 2.2, x: -0.34, y: 0.09, z: 0.22 }),
  // A cave mouth of leaning rock.
  ...[[-0.52, 0.1, -0.16, 0.2, 1], [-0.48, 0.36, -0.2, 0.18, 3], [-0.34, 0.6, -0.22, 0.17, 5], [-0.1, 0.74, -0.24, 0.17, 2], [0.16, 0.74, -0.24, 0.17, 6], [0.38, 0.6, -0.22, 0.17, 4], [0.5, 0.36, -0.2, 0.18, 7], [0.54, 0.1, -0.16, 0.2, 8]].map(([x, y, z, r, i]) => rock(x, y - 0.03, z, r, i % 2 ? '8a7f8c' : '786e7c', i)),
  // Nest: woven boughs, three eggs of three kinds.
  ...many(3, (r) => many(14, (i) => { const a = (i * 25.7 + r * 9) * RAD, R = 0.34 - r * 0.015, y = 0.12 + r * 0.045; return rod([R * Math.cos(a), y, 0.1 + R * 0.72 * Math.sin(a)], [R * 1.04 * Math.cos(a + 0.62), y + 0.03, 0.1 + R * 0.75 * Math.sin(a + 0.62)], 0.021, ['b98a52', '9a6d3e', 'cfa468'][(i + r) % 3]); })), isle(0.64, 0.46, 0.05, 'e0c07a', { seed: 1.7, y: 0.1, z: 0.1 }),
  ...put(patterned(0.2, 0.52, 'f4ead6', 'e2543f'), [0.0, 0.14, 0.06], [0, 14, 0], 1.04), ...put(patterned(0.2, 0.52, '7fc6d8', '2f5fa8'), [-0.2, 0.14, 0.14], [8, 0, 18], 0.66), ...put(patterned(0.2, 0.52, 'f0c95a', '7a4aa8'), [0.2, 0.14, 0.15], [8, 0, -17], 0.62),
  // Pale crystal, mirrored in pairs, creeping in.
  ...[[-0.42, 0.62, -0.06, 0.05, 0.24, 150], [0.44, 0.62, -0.06, 0.05, 0.24, -150], [-0.6, 0.08, 0.08, 0.055, 0.34, 10], [0.6, 0.08, 0.08, 0.055, 0.34, -10], [-0.5, 0.08, 0.02, 0.04, 0.22, -14], [0.5, 0.08, 0.02, 0.04, 0.22, 14]].map(([x, y, z, r, h, a]) => gem(x, y, z, r, h, x < 0 ? 'ff9ad8' : '8ff0ff', [0, 0, a])),
  // The egg-hunter's kit: pack, horn, lantern.
  ...put([blob([0.075, 0.085, 0.055, 3], 'b5653f', [0, 0.085, 0], { f: 'cloth' }), b(0.15, 0.05, 0.12, '8a4a30', 0, 0.13, 0.0, { e: 0.015 }), b(0.09, 0.06, 0.03, '8a4a30', 0, 0.03, 0.055), round(0.03, 0.19, '6a9a5a', [0, 0.2, 0], SIDE, soft), ...[-0.05, 0.05].map((x) => b(0.014, 0.075, 0.066, 'e6c27a', x, 0.165, 0))], [-0.46, 0.1, 0.32], 18, 1.05), t([[0.38, 0.125, 0.4], [0.46, 0.115, 0.42], [0.54, 0.14, 0.38], [0.57, 0.2, 0.34]], 0.012, 0.04, 'f4e6c8', { f: 'satin' }), lie(0.04, 0.007, 'c9853a', 0.57, 0.2, 0.34, { r: [60, 0, -20], ...metal }), ...tuft(-0.28, 0.1, 0.42), ...tuft(-0.62, 0.1, 0.24), rock(0.28, 0.09, 0.42, 0.04, '8a7f8c', 4),
]);

// ---------------------------------------------------------------- 44. a road bike before a dead city shot through with thorns
const thornCity = () => {
  const R = 'c2203a';
  const wreck = (x, z, w, d, h, c, seed) => put([p([[-w / 2, 0], [w / 2, 0], [w / 2, h * 0.86], [w * 0.28, h * 0.93], [w * 0.12, h * 0.8], [-w * 0.08, h], [-w * 0.26, h * 0.9], [-w / 2, h * 0.96]], d, c, 0, 0, 0), many(Math.round(h * 9), (r) => many(3, (i) => (i * 5 + r * 3 + seed) % 4 ? b(w * 0.18, 0.06, 0.012, (i + r + seed) % 7 ? '3a3f50' : 'ff8a4a', (i - 1) * w * 0.3, 0.04 + r * 0.1, d / 2, (i + r + seed) % 7 ? gloss : glow) : null)).flat().filter(Boolean)], [x, 0.09, z]);
  return game(PS5, [
    isle(1.38, 0.84, 0.1, '6a6474', { seed: 1.7 }), p([[-0.6, -0.12], [0.0, -0.15], [0.6, -0.1], [0.58, 0.09], [0.0, 0.1], [-0.58, 0.1]], 0.016, '4c4b5a', 0, 0.104, 0.27, { r: FLAT }), ...[-0.46, -0.16, 0.42].map((x) => b(0.14, 0.006, 0.018, 'e6dcc0', x, 0.111, 0.27)),
    // A blood moon behind the ruins.
    cz(0.33, 0.05, 'e0455a', 0.12, 0.92, -0.26, { n: 40, ...glow }), ...[[0.02, 1.02, 0.05], [0.24, 0.98, 0.07], [0.2, 0.8, 0.045]].map(([x, y, r]) => cz(r, 0.056, 'c2304a', x, y, -0.26, { n: 14, ...glow })),
    ...wreck(-0.48, -0.16, 0.26, 0.18, 0.78, '7d7a92', 1), ...wreck(0.12, -0.24, 0.24, 0.14, 0.66, '8a87a0', 2), ...wreck(0.5, -0.18, 0.25, 0.18, 0.9, '74718a', 3), ...wreck(-0.2, -0.25, 0.22, 0.12, 0.5, '8f8ca6', 0),
    // Thorns: long red arcs bursting from the ground, spined.
    ...[[[-0.32, 0.06, 0.02], [-0.36, 0.5, 0.0], [-0.12, 0.84, -0.04], [0.16, 0.76, -0.06]], [[0.3, 0.06, 0.0], [0.38, 0.4, 0.0], [0.22, 0.62, 0.02], [0.02, 0.54, 0.04]], [[0.62, 0.06, 0.06], [0.68, 0.36, 0.04], [0.56, 0.66, 0.0], [0.36, 0.72, -0.04]], [[-0.62, 0.06, 0.06], [-0.68, 0.4, 0.04], [-0.54, 0.66, 0.02], [-0.36, 0.64, 0.02]]].map((way, w) => { const curve = new T.CatmullRomCurve3(way.map((v) => new T.Vector3(...v)), false, 'centripetal'); return [t(way, 0.05, 0.004, w % 2 ? 'd8354e' : R, { f: 'satin' }), ...many(6, (i) => { const u = 0.12 + i * 0.13, v = curve.getPointAt(u), q = curve.getTangentAt(u), side = i % 2 ? 1 : -1; return turn([[0, 0], [0.022 * (1 - u * 0.6), 0], [0, 0.1 * (1 - u * 0.4)]], 'f0607a', v.toArray(), { r: [0, 0, (Math.atan2(q.y, q.x) / RAD) - 90 + side * 75], f: 'satin' }); })]; }),
    ...put(bike('e6e9ef', '383b46'), [-0.04, 0.108, 0.27], [0, 74, 0], 1.38), ...put([p([[-0.02, 0], [0.02, 0], [0.024, 0.34], [0, 0.4], [-0.012, 0.34]], 0.014, 'dfe6f0', 0, 0, 0, metal), p([[-0.05, 0.0], [0.05, 0.0], [0.06, 0.022], [-0.06, 0.022]], 0.03, R, 0, 0.38 - 0.05, 0), rod([0, 0.35, 0], [0, 0.48, 0], 0.013, '383b46')], [0.5, 0.07, 0.3], [0, 10, -14]), ...gem(-0.5, 0.1, 0.3, 0.035, 0.15, 'ff5a78', [0, 0, 12]), ...gem(-0.43, 0.1, 0.34, 0.026, 0.1, 'ff8aa0', [0, 0, -12]), rock(0.36, 0.1, 0.42, 0.045, '7d7a92', 3), rock(-0.6, 0.09, 0.2, 0.06, '7d7a92', 5),
  ]);
};

// ---------------------------------------------------------------- 45. a steel case; a war helmet on its stand, two blades, a keep on fire
const warHelmet = () => {
  const L = '8f2233', G = 'e0b24c', K = '454856';
  const model = game({ shell: 'c3c9d6', disc: true }, [
    slab(1.38, 0.84, 0.05, '5f3a30', { rr: 0.03, f: 'satin' }), slab(1.22, 0.68, 0.03, 'c9b98a', { rr: 0.02, y: 0.045 }), ...[-0.61, 0.0, 0.61].map((x) => b(0.03, 0.034, 0.68, '4a6a58', x, 0.045, 0.06)),
    // The keep, in five roofs, burning at the top.
    ...put([...many(4, (i) => { const w = 0.38 - i * 0.075, y = i * 0.17; return [b(w, 0.13, w * 0.6, 'efe8da', 0, y, 0), ...many(4 - i, (n) => b(0.03, 0.05, 0.012, '3f4256', (n - (3 - i) / 2) * 0.085, y + 0.045, w * 0.3)), p([[-w * 0.78, 0], [-w * 0.6, 0.02], [-w * 0.36, 0.075], [w * 0.36, 0.075], [w * 0.6, 0.02], [w * 0.78, 0], [w * 0.6, -0.008], [-w * 0.6, -0.008]], w * 0.82, '56688a', 0, y + 0.11, 0)]; }), p([[-0.09, 0], [0.09, 0], [0, 0.09]], 0.1, '56688a', 0, 0.69, 0), ...[-0.07, 0.07].map((x) => t([[x, 0.74, 0], [x * 1.3, 0.8, 0], [x * 1.05, 0.83, 0]], 0.013, 0.004, G, metal)), k(0.27, 0.23, 0.12, '8a8696', 0, -0.12, 0)], [-0.4, 0.19, -0.16], 0, 1.05), ...[[-0.52, 0.66, 0.8], [-0.4, 0.92, 1], [-0.27, 0.62, 0.85], [-0.56, 0.4, 0.6]].map(([x, y, q]) => flame(x, y, -0.09, q)),
    // The stand and the helmet.
    b(0.36, 0.05, 0.28, '7a3f2c', 0.12, 0.075, 0.1, gloss), b(0.06, 0.2, 0.06, '7a3f2c', 0.12, 0.12, 0.08, gloss), b(0.3, 0.12, 0.22, L, 0.12, 0.26, 0.08, { e: 0.03, ...soft }),
    ...put([
      turn([[0, 0.24], [0.09, 0.22], [0.16, 0.16], [0.192, 0.08], [0.196, 0], [0.18, 0], [0.17, 0.07], [0, 0.2]], K, [0, 0, 0], { f: 'satin' }), ...many(10, (i) => { const a = i * 36 * RAD; return t([[0.198 * Math.cos(a), 0.01, 0.198 * Math.sin(a)], [0.194 * Math.cos(a), 0.08, 0.194 * Math.sin(a)], [0.162 * Math.cos(a), 0.162, 0.162 * Math.sin(a)], [0.05 * Math.cos(a), 0.236, 0.05 * Math.sin(a)]], 0.006, 0.005, G, metal); }), cy(0.036, 0.02, G, 0, 0.232, 0, metal),
      // Neck guard in lacquered rows, brow, cheek wings, crest.
      ...many(4, (i) => many(9, (n) => { const a = (n * 27 + 72) * RAD, R = 0.2 + i * 0.02; return b(0.108 + i * 0.01, 0.042, 0.016, i % 2 ? L : 'a82c40', R * Math.sin(a), -0.045 - i * 0.038, R * Math.cos(a), { r: [-14, n * 27 + 72, 0], f: 'gloss' }); })), p([[-0.17, 0], [-0.1, -0.012], [0, -0.03], [0.1, -0.012], [0.17, 0], [0.13, 0.04], [0, 0.035], [-0.13, 0.04]], 0.05, K, 0, 0.0, 0.18, { r: [28, 0, 0], f: 'satin' }), ...[-1, 1].map((v) => p([[0, 0], [0.09, 0.03], [0.1, -0.05], [0.01, -0.07]].map(([a, c]) => [a * v, c]), 0.018, L, v * 0.17, 0.01, 0.13, { r: [0, v * 34, 0], f: 'gloss' })),
      ...[-1, 1].map((v) => p([[0, 0], [0.06, 0.03], [0.15, 0.13], [0.21, 0.31], [0.13, 0.2], [0.045, 0.09], [0, 0.06]].map(([a, c]) => [a * v, c]), 0.016, G, 0, 0.05, 0.196, { r: [-6, 0, 0], ...metal })), cz(0.034, 0.024, G, 0, 0.085, 0.205, metal), cz(0.02, 0.03, 'ff6a4a', 0, 0.085, 0.206, glow),
      // An iron half mask with a plaited moustache-guard: the armour's own, no face behind it.
      p([[-0.1, 0.03], [-0.05, 0.0], [0, 0.035], [0.05, 0.0], [0.1, 0.03], [0.095, -0.07], [0.045, -0.125], [-0.045, -0.125], [-0.095, -0.07]], 0.05, '6a4a50', 0, -0.05, 0.13, { e: 0.018, f: 'satin' }), ...[-0.03, 0, 0.03].map((x) => b(0.01, 0.03, 0.012, '2b2d38', x, -0.125, 0.157)), tc([[-0.045, -0.17, 0.13], [0, -0.2, 0.14], [0.045, -0.17, 0.13]], 0.01, 0.01, G),
    ], [0.12, 0.5, 0.1], [0, -6, 0], 1.22),
    // The pair of swords on their rack.
    ...put([b(0.46, 0.03, 0.09, '7a3f2c', 0, 0, 0, gloss), ...[-0.15, 0.15].map((x) => [b(0.025, 0.17, 0.05, '7a3f2c', x, 0.025, -0.01, gloss), b(0.025, 0.02, 0.08, '7a3f2c', x, 0.085, 0.01, gloss), b(0.025, 0.02, 0.08, '7a3f2c', x, 0.165, 0.01, gloss)]), ...[[0.118, L, 0.0], [0.198, '3a5a78', 0.02]].map(([y, c, x]) => [t([[-0.3 + x, y, 0.02], [-0.05 + x, y + 0.018, 0.02], [0.14 + x, y + 0.012, 0.02]], 0.014, 0.016, c, gloss), cx(0.03, 0.01, G, 0.145 + x, y + 0.012, 0.02, metal), t([[0.15 + x, y + 0.012, 0.02], [0.3 + x, y, 0.02]], 0.014, 0.013, 'efe6d0'), ...many(4, (i) => b(0.012, 0.03, 0.03, K, 0.18 + x + i * 0.03, y - 0.008, 0.02, { r: [0, 0, 40] })), cx(0.017, 0.014, G, -0.3 + x, y, 0.02, metal)])], [-0.28, 0.075, 0.27], [0, 8, 0], 1.05),
    ...[[0.5, 0.26], [0.57, 0.12]].map(([x, z], i) => [k(0.03, 0.05, 0.05, G, x, 0.075, z, metal), turn([[0, 0], [0.03, 0.02], [0.036, 0.06], [0.014, 0.13], [0, 0.17]], i ? '8fb4ff' : '6fe8ff', [x, 0.125, z], glow)]), rod([0.6, 0.06, -0.18], [0.6, 1.08, -0.18], 0.011, '7a3f2c'), rod([0.6, 1.06, -0.18], [0.4, 1.06, -0.18], 0.008, '7a3f2c'), p([[0, 0], [-0.18, 0], [-0.18, -0.52], [-0.09, -0.48], [0, -0.52]], 0.01, L, 0.59, 1.05, -0.18), cz(0.055, 0.016, 'efe6d0', 0.5, 0.86, -0.178, { n: 24 }), cz(0.034, 0.02, L, 0.5, 0.86, -0.178),
  ]);
  return { ...model, parts: model.parts.map((q, i) => (i < 3 && i !== 1 ? { ...q, f: 'metal' } : q)) };
};

// ---------------------------------------------------------------- 46. a hill fort over crimson sand, tents and a balloon
const crimsonHold = () => {
  const C = 'c23a34', S = 'b9b0a4';
  return game(PS5, [
    isle(1.38, 0.84, 0.1, 'c4563c', { seed: 1.9 }), ...[[-0.38, 0.32, 0.2], [0.44, 0.3, 0.16]].map(([x, z, w]) => blob([w, 0.045, 0.1], 'd96c4a', [x, 0.095, z], { f: 'matte' })),
    // The crag in three steps, a waterfall down its face.
    ...[[0.0, 0.0, 0.92, 0.42, 0.22, '7d6a62', 1.3], [0.06, 0.28, 0.72, 0.34, 0.16, '8c776c', 2.1], [0.08, 0.42, 0.56, 0.3, 0.1, '9a8478', 1.6]].map(([x, y, w, d, h, c, seed]) => isle(w, d, h, c, { seed, x, y: y + 0.08, z: -0.12 })), isle(0.54, 0.28, 0.02, '7fae58', { seed: 1.6, x: 0.08, y: 0.592, z: -0.12 }), ...[[0.09, 0.225, 0.085, 0.06], [0.3, 0.23, 0.045, 0.06], [0.52, 0.09, 0.025, 0.06]].map(([y, h, z, d]) => b(0.09, h, d, '8fd8f0', -0.1, y, z, gloss)), ...[[0.303, 0.08], [0.523, 0.05]].map(([y, z]) => b(0.09, 0.012, 0.08, 'eaf8ff', -0.1, y, z)), blob([0.1, 0.035, 0.06], 'eaf8ff', [-0.1, 0.105, 0.13], soft), isle(0.32, 0.15, 0.014, '4fa8c8', { seed: 2, x: -0.1, y: 0.096, z: 0.2, ...gloss }),
    // The fort.
    ...put([b(0.36, 0.17, 0.08, S, 0, 0, 0), ...many(6, (i) => b(0.035, 0.035, 0.08, S, -0.15 + i * 0.06, 0.168, 0)), door(0, 0, 0.042, 0.09, 0.13, '6b4632', '8d857a'), turret(-0.2, 0, 0.0, 0.06, 0.26, 'cbc2b4', null), turret(0.2, 0, 0.0, 0.06, 0.22, 'cbc2b4', null), turret(0.04, 0, -0.08, 0.075, 0.42, 'd6cebf', '5f6a78'), flag(-0.2, 0.3, 0, 0.16, C, 0.12, -1), flag(0.2, 0.26, 0, 0.16, C, 0.1)], [0.09, 0.605, -0.12], 0, 0.95),
    // Path and rope bridge to the watch post.
    ...many(6, (i) => b(0.09, 0.5 - i * 0.08, 0.1, i % 2 ? 'b9a28e' : 'a8917e', 0.24 + i * 0.05, 0.08, 0.02 + i * 0.04)), ...put([...[[-0.05, -0.05], [0.05, -0.05], [-0.05, 0.05], [0.05, 0.05]].map(([x, z]) => rod([x * 1.3, 0, z * 1.3], [x, 0.36, z], 0.011, '8a5a38')), b(0.15, 0.018, 0.15, 'a87848', 0, 0.35, 0), ...[-0.068, 0.068].map((x) => b(0.012, 0.05, 0.15, 'a87848', x, 0.365, 0)), b(0.15, 0.05, 0.012, 'a87848', 0, 0.365, 0.068), ...[[-0.06, -0.06], [0.06, -0.06], [-0.06, 0.06], [0.06, 0.06]].map(([x, z]) => rod([x, 0.36, z], [x, 0.49, z], 0.008, '8a5a38')), k(0.12, 0, 0.1, '9a4a34', 0, 0.48, 0), rod([0, 0, 0.085], [0, 0.35, 0.08], 0.008, 'cfa468')], [0.58, 0.09, 0.02]),
    // Camp: two tents, fire, shield and spears.
    ...put([p([[-0.12, 0], [0.12, 0], [0, 0.17]], 0.2, 'e6d6b4', 0, 0, 0), p([[-0.045, 0], [0.045, 0], [0, 0.12]], 0.012, '6b4632', 0, 0, 0.1), b(0.012, 0.012, 0.24, '8a5a38', 0, 0.165, 0)], [-0.5, 0.1, 0.2], 24, 1.1), ...put([p([[-0.1, 0], [0.1, 0], [0, 0.14]], 0.17, C, 0, 0, 0), p([[-0.036, 0], [0.036, 0], [0, 0.1]], 0.012, '5a2a28', 0, 0, 0.085), b(0.012, 0.012, 0.2, '8a5a38', 0, 0.135, 0)], [-0.26, 0.1, 0.33], -8, 1.05),
    ...[0, 60, 120].map((a) => round(0.013, 0.12, '7a5236', [0.02, 0.122, 0.37], [0, a, 0])), ...flame(0.02, 0.125, 0.37, 0.75), ...put([cz(0.075, 0.018, '8a4a34', 0, 0, 0, { n: 24 }), stand(0.075, 0.009, 'c9ccd2', 0, 0, 0.004, metal), s(0.022, 'c9ccd2', 0, 0, 0.012, metal), ...[-1, 1].map((v) => rod([v * -0.1, -0.12, -0.02], [v * 0.08, 0.2, -0.02], 0.007, 'a87848')), ...[-1, 1].map((v) => put([turn([[0, 0], [0.016, 0.02], [0, 0.07]], 'dfe4ec', [0, 0, 0], metal)], [v * 0.08, 0.195, -0.02], [0, 0, v * -29]))], [0.3, 0.21, 0.36], [-8, -10, 0], 1.05),
    // The balloon tethered on the far left.
    ...put([turn([[0, 0], [0.03, 0], [0.09, 0.09], [0.13, 0.2], [0.115, 0.3], [0.06, 0.36], [0, 0.375]], 'f0d9a4', [0, 0, 0], { f: 'satin' }), ...many(4, (i) => { const a = i * 90 * RAD + 0.4; return t([[0.034 * Math.cos(a), 0.005, 0.034 * Math.sin(a)], [0.094 * Math.cos(a), 0.09, 0.094 * Math.sin(a)], [0.134 * Math.cos(a), 0.2, 0.134 * Math.sin(a)], [0.118 * Math.cos(a), 0.3, 0.118 * Math.sin(a)], [0.03 * Math.cos(a), 0.373, 0.03 * Math.sin(a)]], 0.014, 0.014, C); }), b(0.07, 0.06, 0.07, '9a6a3e', 0, -0.15, 0), ...[[-0.03, -0.03], [0.03, -0.03], [-0.03, 0.03], [0.03, 0.03]].map(([x, z]) => rod([x, -0.1, z], [x * 0.9, 0.01, z * 0.9], 0.004, 'cfa468', { n: 6 }))], [-0.5, 0.88, -0.08]), rod([-0.5, 0.74, -0.08], [-0.54, 0.09, -0.04], 0.006, 'cfa468'),
  ]);
};

// ---------------------------------------------------------------- 47. a longship among ice
const longship = () => {
  const wood = 'a8683a', dark = '7a4526';
  return game(SW2, [
    sea(1.4, 0.86, '2f7f9f', 'd6f2f8'), ...[[-0.54, -0.22, 0.155, 2], [-0.36, -0.28, 0.125, 4], [0.54, -0.24, 0.145, 6], [0.62, -0.1, 0.09, 3], [-0.56, 0.4, 0.08, 7], [0.54, 0.38, 0.07, 5]].map(([x, z, r, i]) => rock(x, 0.06, z, r, i % 2 ? 'e6f4fa' : 'c6e2f0', i)), k(0.13, 0.03, 0.36, 'eef8fd', -0.5, 0.12, -0.24), k(0.11, 0.02, 0.28, 'd6ecf6', 0.52, 0.12, -0.24),
    ...put([
      hull([[-0.52, 0.012, 0.15, 0.26, 2], [-0.42, 0.06, 0.05, 0.2, 2.2], [-0.2, 0.125, 0.0, 0.15, 2.4], [0.08, 0.135, -0.005, 0.145, 2.4], [0.3, 0.1, 0.02, 0.165, 2.3], [0.44, 0.05, 0.07, 0.21, 2.2], [0.54, 0.012, 0.16, 0.27, 2]], wood, { f: 'satin' }),
      ...[0.045, 0.085].map((y, i) => t([[0.018, 0.2 + i * 0.02, -0.51], [0.062, y + 0.07, -0.42], [0.119 + i * 0.006, y, -0.2], [0.129 + i * 0.006, y - 0.005, 0.08], [0.1, y + 0.02, 0.3], [0.05, y + 0.07, 0.44], [0.014, 0.2 + i * 0.02, 0.535]], 0.007, 0.007, dark, { m: 1 })), b(0.2, 0.01, 0.56, 'c98a55', 0, 0.143, 0.02), ...[-0.2, -0.08, 0.04, 0.16].map((z) => b(0.2, 0.02, 0.035, dark, 0, 0.155, z)),
      // Curled stem and stern, shields, oars.
      t([[0, 0.1, 0.5], [0, 0.26, 0.58], [0, 0.42, 0.62], [0, 0.52, 0.57], [0, 0.49, 0.5], [0, 0.44, 0.53]], 0.03, 0.014, dark), t([[0, 0.12, -0.49], [0, 0.26, -0.56], [0, 0.38, -0.59], [0, 0.45, -0.54], [0, 0.42, -0.49], [0, 0.39, -0.52]], 0.028, 0.012, dark), ...[0.3, 0.38].map((y, i) => lie(0.03, 0.008, 'e0b24c', 0, y, 0.6 + i * 0.015, metal)),
      ...many(6, (i) => { const z = -0.26 + i * 0.1, x = 0.132 - Math.abs(z - 0.02) * 0.07; return [round(0.052, 0.014, ['d2413a', 'f4e6c8', '3f7fb0'][i % 3], [x + 0.008, 0.145, z], SIDE, { m: 1, n: 20 }), round(0.018, 0.024, 'c9ccd2', [x + 0.012, 0.145, z], SIDE, { m: 1, ...metal }), rod([x - 0.02, 0.12, z + 0.05], [x + 0.17, -0.01, z - 0.03], 0.008, 'd9a86a', { m: 1 }), b(0.07, 0.008, 0.034, 'd9a86a', x + 0.17, -0.012, z - 0.03, { m: 1, r: [0, 14, -34] })]; }),
      // Mast and the broad striped sail.
      rod([0, 0.1, 0], [0, 0.98, 0], 0.017, dark), rod([-0.36, 0.86, 0.02], [0.36, 0.86, 0.02], 0.013, dark), ...many(7, (i) => sail(0.1, 0.52, 0.1, i % 2 ? 'f7efdc' : 'd2413a', -0.291 + i * 0.097, 0.335, 0.03)), rod([-0.33, 0.335, 0.03], [0.33, 0.335, 0.03], 0.008, dark), ...[-1, 1].map((v) => [rod([v * 0.33, 0.34, 0.03], [v * 0.11, 0.16, -0.2], 0.004, 'e6d2ae', { n: 6 }), rod([0, 0.95, 0], [v * 0.12, 0.15, -0.16], 0.004, 'e6d2ae', { n: 6 })]), rod([0, 0.95, 0], [0, 0.4, 0.61], 0.004, 'e6d2ae', { n: 6 }), rod([0, 0.95, 0], [0, 0.36, -0.58], 0.004, 'e6d2ae', { n: 6 }), p([[0, 0], [0.12, -0.03], [0, -0.07]], 0.008, '3f7fb0', 0.0, 0.99, 0, { r: [0, 90, 0] }),
    ], [0.0, 0.055, 0.1], [2, 42, -3], 1.13),
    // Blue spirit fire on the ice; a crate adrift.
    ...flame(-0.5, 0.46, -0.24, 0.6, '4fb8ff', 'd6f4ff'), ...flame(0.52, 0.38, -0.24, 0.55, '4fb8ff', 'd6f4ff'), ...put(barrel(0, 0, 0, 0.05, 0.12), [-0.32, 0.1, 0.42], [0, 40, 80]),
  ]);
};

// ---------------------------------------------------------------- 48. two worlds back to back: a living machine, and a terraced ruin by water
const twoRuins = () => {
  const M = 'b8456a', T2 = '3fb0a8';
  return game(PS4, [
    slab(0.7, 0.84, 0.08, '4a3558', { rr: 0.05, x: -0.35 }), slab(0.7, 0.84, 0.08, 'c9a86a', { rr: 0.05, x: 0.35 }), b(0.05, 0.9, 0.5, '7a7090', 0, 0.06, -0.1), ...many(5, (i) => b(0.06, 0.05, 0.52, i % 2 ? '5fe8d8' : '8a80a4', 0, 0.12 + i * 0.17, -0.1, i % 2 ? glow : {})),
    // Left: ribs, ducts, a pod that breathes light, a drill set down.
    ...[0, 1, 2].map((i) => t([[-0.66, 0.06, -0.24 + i * 0.13], [-0.72 + i * 0.02, 0.5, -0.24 + i * 0.13], [-0.5, 0.92 - i * 0.1, -0.24 + i * 0.13], [-0.2, 0.9 - i * 0.12, -0.24 + i * 0.12]], 0.05, 0.018, i % 2 ? '8a3a5c' : M, { f: 'satin' })), ...[0.2, 0.36, 0.52].map((y) => lie(0.055, 0.012, 'e8b84a', -0.69, y, -0.24, metal)),
    ...put([turn([[0, 0], [0.12, 0.01], [0.16, 0.08], [0.13, 0.18], [0.1, 0.2], [0, 0.2]], '6a4f80', [0, 0, 0], { f: 'satin' }), turn([[0, 0], [0.1, 0.0], [0.135, 0.1], [0.12, 0.22], [0.06, 0.32], [0, 0.34]], '6ff0b8', [0, 0.18, 0], glow), ...many(5, (i) => { const a = (i * 72 + 18) * RAD; return t([[0.13 * Math.cos(a), 0.14, 0.13 * Math.sin(a)], [0.165 * Math.cos(a), 0.3, 0.165 * Math.sin(a)], [0.08 * Math.cos(a), 0.5, 0.08 * Math.sin(a)], [0.02 * Math.cos(a), 0.55, 0.02 * Math.sin(a)]], 0.022, 0.01, M, { f: 'satin' }); }), s(0.035, 'e8b84a', 0, 0.55, 0, metal)], [-0.36, 0.075, -0.06], 0, 1.05),
    ...[[-0.14, -0.2, 0.44], [-0.1, 0.0, 0.3]].map(([x, z, h], i) => [t([[x, 0.07, z], [x - 0.03, h * 0.6, z], [x + 0.03, h, z], [x + 0.07, h + 0.03, z]], 0.028, 0.024, '7a6a98'), cy(0.04, 0.016, 'e8b84a', x, 0.075, z, metal), s(0.022, i ? 'ff7a9a' : '6ff0b8', x - 0.01, h * 0.62, z + 0.026, glow)]),
    ...put([hull([[-0.13, 0.03, 0.0, 0.075, 3], [-0.03, 0.036, -0.005, 0.085, 3], [0.07, 0.026, 0.01, 0.07, 2.6]], 'd9dee8', { f: 'satin' }), k(0.034, 0.02, 0.05, 'e8b84a', 0, 0.04, 0.06, { r: FACE, ...metal }), k(0.026, 0, 0.13, 'aab4c4', 0, 0.04, 0.105, { r: FACE, ...metal }), ...[0.13, 0.16, 0.19].map((z, i) => stand(0.02 - i * 0.005, 0.004, '6a7080', 0, 0.04, z, metal)), b(0.03, 0.075, 0.035, '4a4d60', 0, -0.06, -0.07, { r: [16, 0, 0] }), b(0.012, 0.02, 0.1, '6ff0b8', 0, 0.08, -0.03, glow)], [-0.34, 0.15, 0.32], [0, 74, 0], 1.35), ...[[-0.6, 0.3], [-0.12, 0.36]].map(([x, z], i) => [cy(0.05, 0.014, '6a4f80', x, 0.076, z), s(0.036, i ? 'ff7a9a' : '6ff0b8', x, 0.1, z, { ky: 0.7, ...glow })]),
    // Right: the stepped temple, stairs, a stream, reeds and palms; a survey drone resting on its legs.
    ...many(5, (i) => [b(0.6 - i * 0.115, 0.13, 0.42 - i * 0.075, i % 2 ? 'd2a765' : 'e0b878', 0.37, 0.075 + i * 0.13, -0.15), b(0.61 - i * 0.115, 0.018, 0.43 - i * 0.075, '4f8fb0', 0.37, 0.188 + i * 0.13, -0.15)]), ...many(10, (i) => b(0.13 - i * 0.004, 0.066, 0.06, i % 2 ? 'f0d49a' : 'd9b878', 0.37, 0.075 + i * 0.052, 0.1 - i * 0.019)), ...door(0.37, 0.6, -0.082, 0.065, 0.1, '3a4a68', 'f0d49a'), s(0.034, '5fe8ff', 0.37, 0.79, -0.15, glow), k(0.05, 0.03, 0.04, 'e8b84a', 0.37, 0.723, -0.15, metal),
    p([[-0.31, -0.03], [-0.1, -0.05], [0.1, -0.02], [0.32, -0.05], [0.32, 0.05], [0.1, 0.07], [-0.1, 0.04], [-0.31, 0.07]], 0.016, '3fa8c8', 0.36, 0.084, 0.34, { r: FLAT, o: 1, ...gloss }), ...palm(0.63, 0.075, 0.13, 0.36, 0.02), ...palm(0.12, 0.075, 0.18, 0.28, 0.02), ...put([blob([0.055, 0.04, 0.06, 2.6], 'e6e9ef', [0, 0.11, 0], { f: 'satin' }), cz(0.022, 0.02, 'ff5a5a', 0, 0.112, 0.056, glow), ...[-1, 1].map((v) => [-1, 1].map((w) => t([[v * 0.03, 0.1, w * 0.03], [v * 0.09, 0.13, w * 0.06], [v * 0.11, 0.0, w * 0.08]], 0.011, 0.006, T2))), b(0.02, 0.025, 0.05, T2, 0, 0.142, 0)], [0.5, 0.088, 0.25], -24, 1.15), ...[[0.2, 0.42], [0.26, 0.4], [0.6, 0.42]].map(([x, z]) => tuft(x, 0.085, z, '8fae4a')),
  ]);
};

// ---------------------------------------------------------------- 49. an open-air fighting platform on the sea, a gong and a training post
const seaPlatform = () => {
  const V = 'c93a30', J = '3f9a82', G = 'e0b24c';
  return game(PS4, [
    sea(1.4, 0.86, '3f9ac4', 'e0f6fb'), ...[[-0.5, 0.36], [0.5, 0.36], [-0.5, -0.22], [0.5, -0.22]].map(([x, z]) => cy(0.05, 0.14, '9a948a', x, 0.05, z)), b(1.18, 0.05, 0.72, 'c9c0ae', 0, 0.16, 0.07), b(1.1, 0.025, 0.66, 'efe6d2', 0, 0.2, 0.07), ...many(6, (i) => many(4, (j) => (i + j) % 2 ? b(0.17, 0.012, 0.15, '6f9fc8', -0.425 + i * 0.17, 0.219, -0.155 + j * 0.15, { e: 0.003 }) : null)), cy(0.13, 0.03, 'fbf6ea', 0, 0.21, 0.07, { n: 30 }), lie(0.13, 0.009, V, 0, 0.24, 0.07), p([[0, 0.09], [0.065, 0.045], [0.09, 0], [0.045, -0.02], [0, 0], [-0.045, 0.02], [-0.09, 0], [-0.065, -0.045], [0, -0.09], [-0.03, -0.045], [0, 0], [0.03, 0.045]].map(([u, v]) => [u, v]), 0.01, J, 0, 0.243, 0.07, { r: FLAT }),
    // The hall behind: sweeping roof on red pillars.
    ...put([b(0.84, 0.05, 0.22, 'c9c0ae', 0, 0, 0), ...[-0.36, -0.13, 0.13, 0.36].map((x) => [cy(0.024, 0.38, V, x, 0.05, 0.07), cy(0.034, 0.025, G, x, 0.05, 0.07, metal)]), b(0.8, 0.38, 0.03, '7a4a3a', 0, 0.05, -0.06), ...[-0.245, 0.245].map((x) => cz(0.09, 0.016, 'ffe2a0', x, 0.26, -0.04, { n: 26, ...glow })), b(0.86, 0.04, 0.2, V, 0, 0.42, 0.0), p([[-0.6, 0.06], [-0.46, 0.0], [0.46, 0.0], [0.6, 0.06], [0.56, 0.085], [0.42, 0.06], [0.32, 0.19], [-0.32, 0.19], [-0.42, 0.06], [-0.56, 0.085]], 0.26, J, 0, 0.45, 0.0), p([[-0.36, 0], [0.36, 0], [0.42, 0.05], [0.33, 0.03], [-0.33, 0.03], [-0.42, 0.05]], 0.05, G, 0, 0.635, 0.0, metal), s(0.03, G, 0, 0.69, 0, metal)], [0, 0.205, -0.22]),
    // The gong in its frame, front right; the training post, front left.
    ...put([...[-0.15, 0.15].map((x) => [b(0.03, 0.42, 0.03, V, x, 0, 0), b(0.05, 0.03, 0.14, V, x, 0, 0)]), p([[-0.21, 0.02], [0.21, 0.02], [0.24, 0.055], [0.17, 0.045], [-0.17, 0.045], [-0.24, 0.055]], 0.045, V, 0, 0.395, 0), k(0.115, 0.108, 0.026, G, 0, 0.22, -0.013, { r: FACE, ...metal }), cz(0.036, 0.034, 'f7d98a', 0, 0.22, 0.004, metal), stand(0.085, 0.005, 'b8862e', 0, 0.22, 0.014, metal), ...[-0.05, 0.05].map((x) => rod([x, 0.31, 0], [x, 0.41, 0], 0.005, 'efe6d2', { n: 6 }))], [0.4, 0.224, 0.27], -16, 1.12),
    ...put([cy(0.09, 0.035, '7a4a3a', 0, 0, 0), cy(0.044, 0.44, 'c98a55', 0, 0.03, 0), dome(0.044, 'c98a55', 0, 0.47, 0), ...[0.1, 0.42].map((y) => cy(0.047, 0.018, '8a5a38', 0, y, 0)), rod([0, 0.34, 0], [0.14, 0.35, 0.09], 0.014, 'b5763f'), rod([0, 0.34, 0], [-0.14, 0.35, 0.09], 0.014, 'b5763f'), rod([0, 0.24, 0], [0.02, 0.24, 0.17], 0.014, 'b5763f'), t([[0, 0.17, 0.03], [0.02, 0.16, 0.13], [0.03, 0.05, 0.17]], 0.018, 0.015, 'b5763f')], [-0.4, 0.224, 0.25], 14, 1.12),
    // Belts folded on the step, lanterns, a far island.
    ...[-0.56, 0.56].map((x) => [rod([x, 0.2, -0.08], [x, 0.56, -0.08], 0.01, '7a4a3a'), rod([x, 0.55, -0.08], [x * 0.88, 0.55, -0.08], 0.007, '7a4a3a'), s(0.038, V, x * 0.88, 0.47, -0.08, { ky: 1.15, ...glow }), rod([x * 0.88, 0.51, -0.08], [x * 0.88, 0.55, -0.08], 0.004, G, { n: 6 }), cy(0.02, 0.01, G, x * 0.88, 0.505, -0.08, metal)]), b(0.09, 0.03, 0.06, 'fbf6ea', 0.1, 0.222, 0.36, { ...soft }), b(0.095, 0.014, 0.02, '2f3340', 0.1, 0.25, 0.36), rock(-0.6, 0.06, -0.26, 0.1, '7d8a78', 2), rock(0.62, 0.05, 0.08, 0.06, '7d8a78', 4),
  ]);
};

// ---------------------------------------------------------------- 50. a river city's shopping street, pink with evening
const riverStreet = () => {
  const P = 'ff6fa8', Y = 'ffd23c', A = '5fd0d8';
  const shop = (w, h, wall, awn) => [b(w, h, 0.2, wall, 0, 0, 0), b(w * 1.05, 0.03, 0.23, 'fbf6ea', 0, h - 0.01, 0), b(w * 0.84, 0.17, 0.014, 'ffeab0', 0, 0.02, 0.1, glow), b(w * 0.2, 0.17, 0.018, '5a6a88', w * 0.22, 0.02, 0.102, gloss), ...many(6, (i) => b((w * 0.96) / 6, 0.014, 0.11, i % 2 ? 'fbf6ea' : awn, -w * 0.4 + i * w * 0.16, 0.225, 0.14, { r: [24, 0, 0] })), pane(-w * 0.24, h * 0.66, 0.1, w * 0.2, h * 0.17, 'ffdf94', 'fbf6ea'), pane(w * 0.24, h * 0.66, 0.1, w * 0.2, h * 0.17, '7fb0d8', 'fbf6ea', gloss)];
  return game(PS5, [
    slab(1.38, 0.84, 0.06, 'e6a6b8', { rr: 0.06 }), b(1.27, 0.014, 0.17, '3fb0d8', 0, 0.055, 0.385, gloss), b(1.36, 0.06, 0.03, 'fbe3ea', 0, 0.05, 0.29), ...many(8, (i) => cy(0.014, 0.1, 'fbf6ea', -0.62 + i * 0.177, 0.1, 0.29)), b(1.34, 0.018, 0.024, P, 0, 0.195, 0.29),
    // Burger bar, a dojo gym, an arcade.
    ...put([shop(0.36, 0.52, 'f7b84a', 'e8433c'), put([dome(0.09, 'e09a4a', 0, 0.045, 0, { ky: 0.75, ...gloss }), cy(0.098, 0.018, '7cc552', 0, 0.03, 0), cy(0.092, 0.022, '7a4128', 0, 0.01, 0), cy(0.088, 0.022, 'e09a4a', 0, -0.012, 0), rod([0, -0.08, 0], [0, 0, 0], 0.014, 'fbf6ea')], [0, 0.6, 0.04], 0, 1.2)], [-0.46, 0.06, -0.2]),
    ...put([shop(0.36, 0.68, '7a8fe0', P), put([cz(0.09, 0.03, P, 0, 0, 0, { n: 26, ...glow }), p([[0, -0.055], [0.06, 0.005], [0.062, 0.035], [0.032, 0.05], [0, 0.028], [-0.032, 0.05], [-0.062, 0.035], [-0.06, 0.005]], 0.04, 'fff4fa', 0, 0, 0, { o: 1, ...glow }), rod([0, -0.14, 0], [0, -0.08, 0], 0.014, 'fbf6ea')], [0, 0.83, 0.04], 0, 1.1)], [-0.03, 0.06, -0.23]),
    ...put([shop(0.4, 0.56, 'a86fd8', A), put([p(star(0.105, 0.05), 0.03, Y, 0, 0, 0, glow), rod([0, -0.14, 0], [0, -0.04, 0], 0.014, 'fbf6ea')], [0, 0.69, 0.04], [0, 0, 8], 1.1)], [0.42, 0.06, -0.2]),
    // Street things: vending machines, a lamp, a bench, a dropped school bag, a bat, knuckle tape, a scooter.
    ...[['e8433c', 0], ['3f8fe0', 0.13]].map(([c, d]) => put([b(0.115, 0.24, 0.09, c, 0, 0, 0, gloss), b(0.09, 0.12, 0.012, 'eaf8ff', 0, 0.1, 0.044, glow), ...many(6, (i) => cy(0.01, 0.026, ['ffd23c', '4fc36a', 'ff6fa8'][i % 3], -0.026 + (i % 3) * 0.026, 0.11 + Math.floor(i / 3) * 0.055, 0.052, { n: 8 })), b(0.07, 0.03, 0.012, '3a3c48', 0, 0.03, 0.044)], [-0.24 + d, 0.06, -0.02])),
    ...lamp(0.18, 0.06, 0.04, 0.5, 'fff0b0', '5a7a9a'), ...put([b(0.24, 0.016, 0.08, 'c98a55', 0, 0.07, 0), b(0.24, 0.05, 0.014, 'c98a55', 0, 0.1, -0.045, { r: [-10, 0, 0] }), ...[-0.09, 0.09].map((x) => b(0.014, 0.075, 0.07, '4a5a70', x, 0, 0))], [-0.46, 0.06, 0.1], 12),
    ...put([blob([0.075, 0.06, 0.035, 3], '4a5a98', [0, 0.06, 0], { f: 'cloth' }), b(0.1, 0.045, 0.02, 'f0c245', 0, 0.02, 0.034), t([[-0.05, 0.1, 0], [-0.04, 0.17, 0], [0.04, 0.17, 0], [0.05, 0.1, 0]], 0.008, 0.008, 'f0c245'), s(0.018, P, 0.065, 0.05, 0.035)], [-0.08, 0.062, 0.18], -14, 1.15),
    ...put([wheel(0, 0.05, 0.14, 0.05, 0.035, 'fbf6ea', {}), wheel(0, 0.05, -0.14, 0.05, 0.035, 'fbf6ea', {}), hull([[-0.2, 0.03, 0.09, 0.16, 2.6], [-0.1, 0.05, 0.06, 0.19, 3], [0.0, 0.045, 0.05, 0.12, 3], [0.06, 0.04, 0.05, 0.075, 3]], P, gloss), b(0.075, 0.03, 0.17, '7a4a3a', 0, 0.185, -0.1, { e: 0.012 }), hull([[0.05, 0.05, 0.05, 0.26, 3], [0.09, 0.055, 0.05, 0.27, 3], [0.11, 0.03, 0.08, 0.24, 2.6]], P, gloss), rod([0, 0.24, 0.08], [0, 0.31, 0.06], 0.014, 'c9ccd2', metal), rod([-0.09, 0.31, 0.05], [0.09, 0.31, 0.05], 0.01, '4a4d58'), cz(0.028, 0.02, 'fff3c4', 0, 0.255, 0.115, glow), blob([0.055, 0.012, 0.075], P, [0, 0.105, 0.145], gloss)], [0.46, 0.06, 0.13], [0, -68, 0], 1.18),
    ...tree(0.64, 0.06, -0.03, 0.4, 'ffb0d0', 'ff8fbc'), ...put([rod([0, 0, 0], [0.12, 0.0, 0], 0.01, '3a3c48'), rod([0.11, 0, 0], [0.28, 0, 0], 0.018, 'e0b478')], [0.05, 0.08, 0.24], [0, 6, 0]),
  ]);
};

// ---------------------------------------------------------------- 51. a sky-blue speedway: a loop, jade gates and springs
const jadeSpeedway = () => {
  const J = '3fc89a', G = 'f0c245', V = 'e0484f', B = '4f8ff0';
  const R = 0.36, loop = many(27, (i) => { const a = (-90 + i * 13.85) * RAD; return [-0.06 + R * Math.cos(a), 0.14 + R + R * Math.sin(a), 0.2 - i * 0.0115]; });
  const strip = (pts, w, h, c, o) => pts.slice(1).map((q, i) => { const a = pts[i], dx = q[0] - a[0], dy = q[1] - a[1], l = Math.hypot(dx, dy); return b(l * 1.12, h, w, (typeof c === 'string' ? c : c[i % c.length]), (a[0] + q[0]) / 2, (a[1] + q[1]) / 2 - h / 2, (a[2] + q[2]) / 2, { r: [0, 0, Math.atan2(dy, dx) / RAD], e: 0.004, ...o }); });
  const shift = (pts, dz, k2) => pts.map(([x, y, z]) => [-0.06 + (x + 0.06) * k2, 0.14 + R + (y - 0.14 - R) * k2, z + dz]);
  const pagoda = (n, w) => [...many(n, (i) => { const q = w * (1 - i * 0.2), y = i * 0.17; return [b(q, 0.12, q * 0.8, 'fbf6ea', 0, y, 0), ...[-0.42, 0.42].map((x) => b(0.02, 0.12, 0.02, V, q * x, y, q * 0.4)), b(q * 0.24, 0.07, 0.014, 'ffe2a0', 0, y + 0.02, q * 0.4, glow), p([[-q * 0.85, 0.035], [-q * 0.58, 0.0], [q * 0.58, 0], [q * 0.85, 0.035], [q * 0.4, 0.06], [-q * 0.4, 0.06]], q * 1.12, J, 0, y + 0.115, 0)]; }), k(0.02, 0, 0.12, G, 0, n * 0.17 + 0.0, 0, metal)];
  return game(PS5, [
    ...[[-0.5, 0.09, 0.3, 0.13], [-0.16, 0.08, 0.38, 0.12], [0.2, 0.08, 0.38, 0.12], [0.52, 0.09, 0.28, 0.13], [-0.56, 0.09, -0.06, 0.13], [0.58, 0.09, -0.06, 0.13], [0.0, 0.1, -0.1, 0.15]].map(([x, y, z, r]) => s(r, 'eaf6ff', x, y, z, { ky: 0.66, ...soft })), isle(1.24, 0.7, 0.07, '7fd86a', { seed: 1.5, y: 0.075 }), isle(1.16, 0.62, 0.05, 'b98a5c', { seed: 1.5, y: 0.04 }),
    // The track: run in, loop, run out; checked edges.
    ...strip([[-0.66, 0.15, 0.2], [-0.36, 0.146, 0.2], [-0.06, 0.142, 0.2]], 0.15, 0.03, B), ...strip(loop, 0.15, 0.024, B), ...strip([[-0.06, 0.142, -0.1], [0.3, 0.146, -0.1], [0.62, 0.2, -0.1]], 0.15, 0.03, B),
    ...[-0.08, 0.08].map((d) => [strip(shift(loop, d, 0.985), 0.022, 0.034, ['fbf6ea', V]), strip([[-0.66, 0.158, 0.2 + d], [-0.51, 0.156, 0.2 + d], [-0.36, 0.154, 0.2 + d], [-0.21, 0.152, 0.2 + d], [-0.06, 0.15, 0.2 + d]], 0.022, 0.034, ['fbf6ea', V]), strip([[-0.06, 0.15, -0.1 + d], [0.12, 0.152, -0.1 + d], [0.3, 0.154, -0.1 + d], [0.46, 0.18, -0.1 + d], [0.62, 0.208, -0.1 + d]], 0.022, 0.034, ['fbf6ea', V])]),
    // Crystals strung round the loop.
    ...many(7, (i) => { const a = (-40 + i * 43) * RAD, r2 = R - 0.075; return p([[0, 0.032], [0.022, 0], [0, -0.032], [-0.022, 0]], 0.02, '6ff0ff', -0.06 + r2 * Math.cos(a), 0.14 + R + r2 * Math.sin(a), 0.2 - ((i * 43 + 50) / 360) * 0.3, glow); }), ...many(7, (i) => { const a = (-40 + i * 43) * RAD, z = 0.2 - ((i * 43 + 50) / 360) * 0.3; return rod([-0.06 + (R - 0.05) * Math.cos(a), 0.14 + R + (R - 0.05) * Math.sin(a), z], [-0.06 + (R + 0.0) * Math.cos(a), 0.14 + R + R * Math.sin(a), z], 0.005, 'd6fbff', { n: 6, ...glow }); }),
    ...put(pagoda(4, 0.24), [0.48, 0.14, -0.27], 0, 0.98), ...put(pagoda(3, 0.2), [-0.56, 0.14, -0.2], 0, 0.95),
    // A dragon-roofed gate over the run out, springs, a hovering disc-bike's little cousin: a spring board and flags.
    ...put([...[-0.13, 0.13].map((x) => [cy(0.02, 0.3, V, x, 0, 0), cy(0.03, 0.026, G, x, 0, 0, metal)]), b(0.32, 0.03, 0.04, V, 0, 0.27, 0), p([[-0.22, 0.05], [-0.15, 0.0], [0.15, 0.0], [0.22, 0.05], [0.12, 0.075], [-0.12, 0.075]], 0.09, J, 0, 0.3, 0), s(0.026, G, 0, 0.39, 0, metal)], [-0.46, 0.14, 0.2], 74, 1.05),
    ...[[0.36, 0.3], [0.18, 0.34]].map(([x, z], n) => [cy(0.055, 0.02, 'fbf6ea', x, 0.14, z), t(many(25, (i) => [x + 0.032 * Math.cos(i * 0.785), 0.155 + i * 0.0028, z + 0.032 * Math.sin(i * 0.785)]), 0.006, 0.006, 'c9ccd2', metal), dome(0.06, n ? G : V, x, 0.222, z, { ky: 0.5, ...gloss })]), ...[[0.52, 0.2], [0.58, 0.08]].map(([x, z], i) => flag(x, 0.14, z, 0.26, i ? G : V, 0.11)), ...many(3, (i) => p([[0, 0.02], [0.015, 0], [0, -0.02], [-0.015, 0]].map(([u, v]) => [u * 1.8, v * 1.8]), 0.02, '6ff0ff', -0.2 + i * 0.09, 0.2, 0.31, glow)).flatMap((q, i) => [q, rod([-0.2 + i * 0.09, 0.13, 0.31], [-0.2 + i * 0.09, 0.175, 0.31], 0.005, 'd6fbff', { n: 6 })]),
  ]);
};

export default {
  'g-estarland-78506': veil(),
  'g-estarland-48621': heistCafe(),
  'g-estarland-45399': palace(),
  'g-estarland-52975': blocksAndDrops(),
  'g-estarland-62540': redCables(),
  'g-estarland-59305': farmRush(),
  'g-estarland-70523': worldTree(),
  'g-estarland-71347': pirates(),
  'g-estarland-75301': dieselPit(),
  'g-estarland-71361': goatWasHere(),
  'g-estarland-46325': dugWorld(),
  'g-estarland-65412': tournament(),
  'g-estarland-72247': icePrison(),
  'g-estarland-79662': darkMaze(),
  'g-estarland-65006': tiltCourse(),
  'g-estarland-59976': movingDay(),
  'g-estarland-62112': splitKitchen(),
  'g-estarland-55126': workshop(),
  'g-estarland-64168': burningBlade(),
  'g-estarland-58920': boulder(),
  'g-estarland-55991': hillCafe(),
  'g-estarland-62575': roadTrip(),
  'g-estarland-70860': farWorld(),
  'g-estarland-73251': rolledUp(),
  'g-estarland-75231': brightHeaven(),
  'g-estarland-71028': freighter(),
  'g-estarland-80513': sacredTree(),
  'g-estarland-74355': gangStreet(),
  'g-estarland-76723': paintedRoofs(),
  'g-estarland-80516': stormSettlement(),
  'g-estarland-69215': campus(),
  'g-estarland-61241': tradePort(),
  'g-estarland-73345': steamTown(),
  'g-estarland-72842': lastRoom(),
  'g-estarland-47810': waterSphere(),
  'g-estarland-48033': reef(),
  'g-estarland-82176': skyLiner(),
  'g-estarland-82730': puppetTheatre(),
  'g-estarland-83395': eightRoads(),
  'g-estarland-81820': blackSun(),
  'g-estarland-82699': overClouds(),
  'g-estarland-82931': bellSquare(),
  'g-estarland-81367': nest(),
  'g-estarland-81394': thornCity(),
  'g-estarland-81399': warHelmet(),
  'g-estarland-81569': crimsonHold(),
  'g-estarland-81500': longship(),
  'g-estarland-81793': twoRuins(),
  'g-estarland-81436': seaPlatform(),
  'g-estarland-81684': riverStreet(),
  'g-estarland-82264': jadeSpeedway(),
};

/** Shared with newyork-games.mjs. */
export { b, clear, cloud, coupe, cx, cy, cz, game, glow, gloss, halo, isle, k, lie, many, metal, ONE, orb, p, palm, panes, PS4, PS5, put, rock, rod, round, s, slab, stand, SW, t };
