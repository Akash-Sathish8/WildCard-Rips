/** Premium tabletop: metal and stone dice, dice spinners, clay chips, a wooden chest, storage, and large boxed games with their own pieces. Shapes and colours by eye; no pictures, no lettering, no logos. */
import { CatmullRomCurve3, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { blob, box, cap, cut, cyl, FACE, place, ring, rounded, star, tube, turn } from '../kit.mjs';

const M = {};
export default M;
const RAD = Math.PI / 180;
/** The same shape for far fewer triangles: small discs, balls and thin-edged boxes become outlines with depth, which the page draws lightly. */
const spin = (r = [0, 0, 0], by) => {
  const e = new Euler().setFromQuaternion(new Quaternion().setFromEuler(new Euler(...r.map((v) => v * RAD))).multiply(new Quaternion().setFromEuler(new Euler(...by.map((v) => v * RAD)))));
  return [e.x, e.y, e.z].map((n) => +(n / RAD).toFixed(2));
};
const roundOf = (a, b, n) => Array.from({ length: n }, (_, i) => [+(a * Math.cos((i * 2 * Math.PI) / n)).toFixed(4), +(b * Math.sin((i * 2 * Math.PI) / n)).toFixed(4)]);
const light = (q) => {
  const as = (p, d, e, by) => ({ ...q, s: 'cut', p, d, e: Math.min(e, d / 2.1), r: spin(q.r, by), o: undefined });
  if (q.s === 'cyl' && Math.abs(q.p[0] - q.p[1]) < 1e-4 && q.p[0] < 0.4) return as(roundOf(q.p[0], q.p[0], Math.round(Math.min(44, 12 + q.p[0] * 130))), q.p[2], Math.min(q.p[3] ?? 0.01, q.p[0] / 2), [-90, 0, 0]);
  if (q.s === 'ring' && !q.p[2] && q.p[0] < 0.24) {
    const [R, t] = q.p, n = Math.round(14 + R * 90);
    return { ...as(roundOf(R + t, R + t, n), t * 2, t * 0.95, [0, 0, 0]), h: [roundOf(R - t, R - t, n)] };
  }
  if (q.s === 'box' && (q.p[3] ?? 0.02) <= 0.02) {
    const [w, h, d, r = 0.02] = q.p, least = Math.min(w, h, d), sq = (a, b) => [[-a / 2, -b / 2], [a / 2, -b / 2], [a / 2, b / 2], [-a / 2, b / 2]];
    return least === d ? as(sq(w, h), d, r, [0, 0, 0]) : least === h ? as(sq(w, d), h, r, [-90, 0, 0]) : as(sq(d, h), w, r, [0, 90, 0]);
  }
  if (q.s === 'blob' && (q.p[3] ?? 2) === 2 && !q.p[4] && Math.max(...q.p.slice(0, 3)) < 0.06) {
    const [x, y, z] = q.p, least = Math.min(x, y, z);
    return least === z ? as(roundOf(x, y, 14), z * 2, z, [0, 0, 0]) : least === y ? as(roundOf(x, z, 14), y * 2, y, [-90, 0, 0]) : as(roundOf(z, y, 14), x * 2, x, [0, 90, 0]);
  }
  if (q.s === 'cut' && q.o && !q.h) {
    const xs = q.p.map((v) => v[0]), ys = q.p.map((v) => v[1]);
    if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 0.36)
      return { ...q, o: undefined, p: new CatmullRomCurve3(q.p.map(([x, y]) => new Vector3(x, y, 0)), true, 'centripetal').getPoints(q.p.length * 3).slice(0, -1).map((v) => [+v.x.toFixed(4), +v.y.toFixed(4)]) };
  }
  return q;
};
const add = (key, parts, o = {}) => { M[`g-miniaturemarket-${key}`] = { parts: parts.flat(9).map(light), view: [-0.5, 0.5], ...o }; };

// ------------------------------------------------------------------ moving groups of parts
const FLAT = [-90, 0, 0];
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat(9);
const flip = (q) => {
  if (!q.m) return [q];
  const { m: _, ...a } = q, [x, y, z] = a.at ?? [0, 0, 0], [p, t, r] = a.r ?? [0, 0, 0];
  const b = { ...a, at: [-x, y, z], r: [p, -t, -r] };
  if (a.s === 'tube') b.p = a.p.map(([i, j, k]) => [-i, j, k]);
  if (a.s === 'cut') b.p = a.p.map(([i, j]) => [-i, j]).reverse();
  return [a, b];
};
/** Turns, scales and moves parts as one, their own turns kept. */
const grp = (parts, at = [0, 0, 0], r = [0, 0, 0], k = 1, j) => {
  const turnBy = new Quaternion().setFromEuler(new Euler(...r.map((v) => v * RAD)));
  return parts.flat(9).flatMap(flip).map((q) => ({ ...place([{ ...q, at: [0, 0, 0] }], [0, 0, 0], k)[0], at: (q.at ?? [0, 0, 0]).map((n) => n * k) })).map((q) => {
    const v = new Vector3(...q.at).applyQuaternion(turnBy).add(new Vector3(...at));
    const e = new Euler().setFromQuaternion(turnBy.clone().multiply(new Quaternion().setFromEuler(new Euler(...(q.r ?? [0, 0, 0]).map((n) => n * RAD)))));
    return { ...q, at: [v.x, v.y, v.z], r: [e.x, e.y, e.z].map((n) => +(n / RAD).toFixed(2)), ...(j === undefined ? {} : { j }) };
  });
};
/** Made upright facing you, laid on its back on the table. */
const lay = (parts, [x, y, z], yaw = 0, k = 1) => grp(parts, [x, y, z], [-90, 0, yaw], k);
/** Made upright and centred, `h` high, leaning back `tilt` degrees on its lower edge. */
const lean = (parts, h, at, tilt = 14, yaw = 0, k = 1) => grp(grp(grp(parts, [0, h / 2, 0]), [0, 0.006, 0], [-tilt, 0, 0]), at, [0, yaw, 0], k);

// ------------------------------------------------------------------ cards, boxes, dice, tokens
const rr = (w, h, r) => rounded([[-w / 2, -h / 2, r], [w / 2, -h / 2, r], [w / 2, h / 2, r], [-w / 2, h / 2, r]]).filter((_, i) => r === 0 || i % 9 % 2 === 0);
const plate = (w, h, d, c, at, o = {}) => cut(rr(w, h, o.k ?? 0.03), d, c, at, { e: Math.min(0.003, d / 3), f: 'satin', ...o, k: undefined });
/** A card, its face to +z: rim, face, back, and what is on the face (z from 0). */
const card = (face, art = [], { w = 0.44, h = 0.64, rim = 'f6f1e6', back = '39414f', m = 0.022, r = 0.035 } = {}) => [
  cut(rr(w, h, r), 0.012, rim, [0, 0, 0], { e: 0.003 }),
  cut(rr(w - m * 2, h - m * 2, r * 0.6), 0.008, face, [0, 0, 0.0065], { e: 0.001 }),
  cut(rr(w - m * 2, h - m * 2, r * 0.6), 0.008, back, [0, 0, -0.0065], { e: 0.001 }),
  ...grp(art, [0, 0, 0.0145]),
];
/** A pile of cards, backs up. */
const deck = (w, d, t, back, [x, y, z], yaw = 0, rim = 'f1ebde') => grp([box([w, t, d, 0.012], rim, [0, t / 2, 0], { f: 'matte' }), plate(w - 0.045, d - 0.045, 0.008, back, [0, t + 0.0015, 0], { r: FLAT })], [x, y, z], [0, yaw, 0]);
const PIPS = { 0: [], 1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, 1], [1, 1], [-1, -1], [1, -1]], 5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]], 6: [[-1, 1], [-1, 0], [-1, -1], [1, 1], [1, 0], [1, -1]] };
const pips = (n, c, s = 0.2) => PIPS[n].map(([x, y]) => cyl([s * 0.09, s * 0.09, 0.012, 0.003], c, [x * s * 0.26, y * s * 0.26, 0], { r: FACE }));
/** A die standing on its foot. `faces`: front, right, top, back, left. */
const die = (s, c, faces, at, yaw = 0, f = 'gloss') => grp([box([s, s, s, s * 0.14], c, [0, s / 2, 0], { f }), ...[[0, 0, 0], [0, 90, 0], [-90, 0, 0], [0, 180, 0], [0, -90, 0]].flatMap((r, i) => (faces[i] ? grp(grp(faces[i], [0, 0, s / 2]), [0, s / 2, 0], r) : []))], at, [0, yaw, 0]);
const d6 = (s, c, dot, n, at, yaw, f) => die(s, c, n.map((v) => pips(v, dot, s)), at, yaw, f);
const disc = (r, t, c, at, o = {}) => cyl([r, r, t, Math.min(0.006, t / 3)], c, [at[0], at[1] + t / 2, at[2]], o);
const ngon = (n, r, a = 0) => Array.from({ length: n }, (_, i) => [+(r * Math.cos((a + (i * 360) / n) * RAD)).toFixed(4), +(r * Math.sin((a + (i * 360) / n) * RAD)).toFixed(4)]);



// ------------------------------------------------------------------ dice with real edges: faces, bevels and corners of their own
const DICE = (() => {
  const degrees = (q) => { const e = new Euler().setFromQuaternion(q); return [e.x, e.y, e.z].map((v) => +(v / RAD).toFixed(2)); };
  const chance = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const PHI = (1 + Math.sqrt(5)) / 2;
  const ups = (l) => l.flatMap(([x, y, z]) => [1, -1].flatMap((a) => [1, -1].flatMap((b) => [1, -1].map((c) => [x * a, y * b, z * c])))).filter((p, i, all) => all.findIndex((q) => q.every((v, k) => Math.abs(v - p[k]) < 1e-6)) === i);
  const round3 = ([x, y, z]) => [[x, y, z], [y, z, x], [z, x, y]];
  const corners = {
    4: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]],
    6: ups([[1, 1, 1]]),
    8: ups([[1, 0, 0], [0, 1, 0], [0, 0, 1]]),
    10: [[0, 1.05, 0], [0, -1.05, 0], ...Array.from({ length: 10 }, (_, i) => [Math.cos((i * Math.PI) / 5), (i % 2 ? 1 : -1) * 0.1108, Math.sin((i * Math.PI) / 5)])],
    12: ups([[1, 1, 1], ...round3([0, 1 / PHI, PHI])]),
    20: ups(round3([0, 1, PHI])),
  };
  /** From middle to corner, and how round the edges are, for the dice of a set beside each other. */
  const SIZE = { 4: 0.37, 6: 0.4, 8: 0.32, 10: 0.31, 12: 0.31, 20: 0.33 };
  const SOFT = { 4: 0.034, 6: 0.07, 8: 0.026, 10: 0.024, 12: 0.026, 20: 0.022 };
  /** A solid's faces (outline seen from outside, middle, way out) and edges, resting on its first face at y = 0. */
  const solids = {};
  const solid = (n) => (solids[n] ??= (() => {
    const long = Math.max(...corners[n].map((p) => Math.hypot(...p)));
    let v = corners[n].map((p) => new Vector3(...p).multiplyScalar(SIZE[n] / long));
    const find = () => {
      const out = [];
      for (let a = 0; a < v.length; a++) for (let b = a + 1; b < v.length; b++) for (let c = b + 1; c < v.length; c++) {
        const way = v[b].clone().sub(v[a]).cross(v[c].clone().sub(v[a])).normalize();
        if (way.dot(v[a]) < 0) way.negate();
        const far = way.dot(v[a]);
        if (far < 1e-6 || v.some((p) => way.dot(p) > far + 1e-3) || out.some((f) => f.way.dot(way) > 0.999)) continue;
        const on = v.map((p, i) => i).filter((i) => way.dot(v[i]) > far - 1e-3), mid = on.reduce((s, i) => s.add(v[i]), new Vector3()).divideScalar(on.length);
        const x = v[on[0]].clone().sub(mid).normalize(), y = way.clone().cross(x), turn = (i) => { const d = v[i].clone().sub(mid); return Math.atan2(d.dot(y), d.dot(x)); };
        out.push({ way, far, mid, on: on.sort((p, q) => turn(p) - turn(q)), x, y });
      }
      return out;
    };
    const stand = new Quaternion().setFromUnitVectors(find()[0].way, new Vector3(0, -1, 0));
    v = v.map((p) => p.applyQuaternion(stand));
    const faces = find().sort((a, b) => a.way.y - b.way.y), h = faces[0].far, edges = [];
    faces.forEach((f, i) => f.on.forEach((a, k) => { const b = f.on[(k + 1) % f.on.length], g = faces.findIndex((o, m) => m > i && o.on.includes(a) && o.on.includes(b)); if (g > 0) edges.push([a, b, i, g]); }));
    return { v, h, faces, edges, up: faces.at(-1).way.y > 0.999 ? h * 2 : h + Math.max(...v.map((p) => p.y)) };
  })());
  /** The outlines, with their holes, of where a field is above zero in a square: marching squares, then only the points that matter. */
  const islands = (field, size, step) => {
    const n = Math.max(3, Math.round(size / step)), at = (i, k) => [i, k].map((q) => -size / 2 + (Math.min(n, Math.max(0, q)) * size) / n);
    const value = (i, k) => (i < 0 || k < 0 || i > n || k > n ? -1 : field(...at(i, k)) || 1e-6), next = new Map(), place = new Map();
    for (let i = -1; i <= n; i++) for (let k = -1; k <= n; k++) {
      const c = [[i, k], [i + 1, k], [i + 1, k + 1], [i, k + 1]], v = c.map((p) => value(...p)), outs = [], ins = [];
      for (let e = 0; e < 4; e++) {
        const [a, b, p, q] = [v[e], v[(e + 1) % 4], c[e], c[(e + 1) % 4]];
        if (a > 0 === b > 0) continue;
        const key = [p, q].map(String).sort().join('|'), t = a / (a - b), [m, o] = [at(...p), at(...q)];
        place.set(key, [m[0] + (o[0] - m[0]) * t, m[1] + (o[1] - m[1]) * t]);
        (a > 0 ? outs : ins).push([e, key]);
      }
      for (const [e, key] of outs) next.set(key, ins.sort((p, q) => ((e - p[0] + 4) % 4) - ((e - q[0] + 4) % 4))[0][1]);
    }
    const thin = (l) => { // Leaves out a point that lies on the way from the last kept one to the next.
      const out = [];
      for (let i = 0; i < l.length; i++) { const a = out.at(-1) ?? l.at(-1), p = l[i], b = l[(i + 1) % l.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; if (Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L > 0.0038) out.push(p); }
      return out;
    };
    const loops = [];
    while (next.size) { const loop = []; let k = next.keys().next().value; while (next.has(k)) { const o = next.get(k); next.delete(k); loop.push(place.get(k)); k = o; } loops.push(thin(loop)); }
    const area = (l) => l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
    const inside = ([x, y], l) => l.reduce((r, p, i) => { const q = l[(i + 1) % l.length]; return p[1] > y !== q[1] > y && x < ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]) + p[0] ? !r : r; }, false);
    const big = loops.filter((l) => l.length > 2 && Math.abs(area(l)) > 0.0006), sign = Math.sign(big.reduce((a, l) => (Math.abs(area(l)) > Math.abs(a) ? area(l) : a), 0));
    return big.filter((l) => area(l) * sign > 0).map((l) => ({ p: l, h: big.filter((o) => area(o) * sign < 0 && inside(o[0], l)) }));
  };
  const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]] };
  const round = (r, n = 10, x = 0, y = 0) => Array.from({ length: n }, (_, i) => [+(x + r * Math.cos((i * 2 * Math.PI) / n)).toFixed(4), +(y + r * Math.sin((i * 2 * Math.PI) / n)).toFixed(4)]);
  /** Which count lies on each side of a cube, in the order x, -x, y, -y, z, -z: opposite sides make seven. */
  const COUNTS = [[1, 6, 2, 5, 3, 4], [3, 4, 5, 2, 6, 1], [5, 2, 6, 1, 4, 3], [2, 5, 4, 3, 1, 6], [6, 1, 3, 4, 2, 5], [4, 3, 1, 6, 5, 2]];
  /** Flecks in a polygon given as a test: small slivers, no two touching. */
  const flecks = (inside, reach, n, next, k0) => {
    const done = [];
    for (let tries = 0; done.length < n && tries < n * 30; tries++) {
      const x = (next() - 0.5) * 2 * reach, y = (next() - 0.5) * 2 * reach, k = k0 * (0.6 + next() * 0.8), a = next() * 6.28;
      if (!inside(x, y, k) || done.some((d) => Math.hypot(d.x - x, d.y - y) < (d.k + k) * 0.85)) continue;
      done.push({ x, y, k, p: [0, 1, 2].map((i) => { const r = k * (0.75 + next() * 0.6), t = a + i * 2.094 + next() * 0.5; return [r * Math.cos(t), r * Math.sin(t)]; }) });
      const last = done.at(-1), slim = 0.4 + next() * 0.6, w = next() * 6.28, [cs, sn] = [Math.cos(w), Math.sin(w)];
      last.p = last.p.map(([a, b]) => { const [u, v] = [(a * cs + b * sn) * 1.15, (b * cs - a * sn) * slim]; return [+(x + u * cs - v * sn).toFixed(4), +(y + u * sn + v * cs).toFixed(4)]; });
    }
    return done;
  };
  /**
   * One die of a set, resting at `at`. The look: c, f its colour and finish; ink, inkF its markings; runs: other
   * colours running through it, each where its field (of a place in the die) is above zero; flecks: colours of
   * specks, with `many` to a face; core: what is seen inside a clear one.
   */
  const die = (n, look, at, spin, k, seed) => {
    const { c, f = 'gloss', ink, inkF = 'satin', runs = [], specks, many = 6, speckF = 'satin', core } = look, S = solid(n), r = SOFT[n], s = (S.h - r) / S.h, next = chance(seed * 97 + 13);
    const lift = 0.0035, off = new Vector3(seed * 1.7, seed * 0.9, -seed * 1.3);
    /** The colour at a place: the last run whose field covers it. */
    const colour = (p) => runs.reduce((was, run) => (run.at(p.clone().divideScalar(0.31), off) > 0 ? [run.c, run.f ?? f] : was), [c, f]);
    const parts = [];
    S.faces.forEach((F, i) => {
      const { way, mid, on, x, y } = F, q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, way)), turn = degrees(q);
      const flat = on.map((a) => { const d = S.v[a].clone().multiplyScalar(s).sub(mid.clone().multiplyScalar(s)); return [d.dot(x), d.dot(y)]; }), grown = (g) => flat.map((p) => p.map((v) => +(v * g).toFixed(4)));
      const apart = Math.min(...flat.map((a, m) => { const b = flat[(m + 1) % flat.length]; return Math.abs(a[0] * b[1] - a[1] * b[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]); }));
      const middle = mid.clone().multiplyScalar(s), put = (up) => middle.clone().addScaledVector(way, r + up).toArray();
      const from = (px, py) => Math.min(...flat.map((a, m) => { const b = flat[(m + 1) % flat.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / L; }));
      parts.push(cut(grown(1.004), 0.012, c, put(-0.006), { r: turn, e: 0, f }));
      // Marching squares cuts the corners off: each is put back where the colour runs into it.
      const side = ([px, py], m) => { const a = flat[m], b = flat[(m + 1) % flat.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return Math.abs((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / L < 0.0025; };
      const filled = (l) => l.flatMap((a, m) => { const b = l[(m + 1) % l.length], c = flat.findIndex((v, g) => { const e = (g + flat.length - 1) % flat.length; return Math.hypot(a[0] - v[0], a[1] - v[1]) < 0.09 && Math.hypot(b[0] - v[0], b[1] - v[1]) < 0.09 && ((side(a, e) && side(b, g)) || (side(a, g) && side(b, e))) && !(side(a, e) && side(b, e)) && !(side(a, g) && side(b, g)); }); return c < 0 ? [a] : [a, flat[c].map((v) => +v.toFixed(4))]; });
      const wide = 2 * Math.max(...flat.flat().map(Math.abs)) + 0.004;
      runs.forEach((run, m) => islands((px, py) => Math.min(run.at(mid.clone().addScaledVector(x, px).addScaledVector(y, py).divideScalar(0.31), off) * 0.12, from(px, py) + 0.001), wide, run.step ?? 0.026).forEach((o) => parts.push(cut(filled(o.p), 0.006, run.c, put(m * lift), { r: turn, e: 0, f: run.f ?? f, ...(o.h.length ? { h: o.h } : {}) }))));
      const top = runs.length * lift, high = specks ? top + 0.004 : top;
      const area = flat.reduce((a, p, m) => { const b = flat[(m + 1) % flat.length]; return a + (p[0] * b[1] - p[1] * b[0]) / 2; }, 0);
      if (specks) flecks((px, py, g) => from(px, py) > g * 0.45, wide / 2, Math.round(many * area), next, look.size ?? 0.026).forEach((o, m) => parts.push(cut(o.p, 0.006, specks[(m + i) % specks.length], put(top), { r: turn, e: 0, f: speckF })));
      if (n === 6) {
        const face = COUNTS[seed % 6][i];
        for (const [a, b] of PIPS[face]) parts.push(cut(round(0.034, 12, a * 0.107, b * 0.107), 0.01, ink, put(top), { r: turn, e: 0.002, f: inkF }));
      } else {
        const g = n === 4 ? 0.66 : n === 10 ? 0.72 : 0.74, w = (n === 20 ? 0.0085 : 0.01) / apart;
        parts.push(cut(grown(g), 0.01, ink, put(high), { r: turn, e: 0.001, f: inkF, h: [grown(g - w).reverse()] }));
      }
      if (core) for (const [k, cc, ff] of [[n === 4 ? 0.76 : n === 6 ? 0.83 : 0.88, core.c, 'clear'], [n === 4 ? 0.52 : 0.66, core.c, 'glow']]) parts.push(cut(grown(k / s), 0.008, cc, mid.clone().multiplyScalar(k).addScaledVector(way, -0.004).toArray(), { r: turn, e: 0, f: ff }));
    });
    for (const [a, b, p, q] of S.edges) {
      const [A, B] = [S.v[a], S.v[b]].map((v) => v.clone().multiplyScalar(s)), along = B.clone().sub(A).normalize(), [n1, n2] = [S.faces[p].way, S.faces[q].way], out = n1.clone().add(n2).normalize(), side = along.clone().cross(out);
      const half = Math.acos(Math.min(1, n1.dot(n2))) / 2, steps = Math.max(2, Math.ceil((half * 2) / 0.45)), arc = Array.from({ length: steps + 1 }, (_, i) => { const t = -half + (i * 2 * half) / steps; return [r * Math.cos(t), r * Math.sin(t)]; });
      const turn = degrees(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(out, side, along))), bits = runs.length ? 3 : 1;
      for (let i = 0; i < bits; i++) {
        const mid = A.clone().lerp(B, (i + 0.5) / bits), [cc, ff] = colour(mid.clone().addScaledVector(out, r));
        parts.push(cut([[0, 0], ...arc], A.distanceTo(B) / bits, cc, mid.toArray(), { r: turn, e: 0, f: ff }));
      }
    }
    for (const v of S.v) { const p = v.clone().multiplyScalar(s), [cc, ff] = colour(p); parts.push(specks ? cut(round(r * 0.8, 6), r * 0.9, cc, p.clone().addScaledVector(v.clone().normalize(), r * 0.5).toArray(), { r: degrees(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), v.clone().normalize())), e: r * 0.38, f: ff }) : cut(round(r, 11), r * 2, cc, p.toArray(), { r: degrees(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), v.clone().normalize())), e: r * 0.95, f: ff })); }
    return grp(grp(parts, [0, S.h, 0]), at, [0, spin, 0], k);
  };
  return { die, solid };
})();

// ------------------------------------------------------------------ boxed games: the front of the box is z = 0, its foot y = 0, and the cover is built up on it
const { sin, cos, PI } = Math;
const r4 = (v) => +v.toFixed(4);
const mix = (a, b, t) => [0, 2, 4].map((n) => Math.round(parseInt(a.slice(n, n + 2), 16) * (1 - t) + parseInt(b.slice(n, n + 2), 16) * t).toString(16).padStart(2, '0')).join('');
/** Chance that is the same every time. */
const chance = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** What of an outline lies inside a frame [left, foot, right, top]. */
const within = (l, [a, b, c, d]) => [[0, 1, a], [0, -1, -c], [1, 1, b], [1, -1, -d]].reduce((left, [k, s, m]) => left.flatMap((q, i) => {
  const p = left.at(i - 1), f = p[k] * s - m, g = q[k] * s - m, t = f / (f - g);
  return [...(f < 0 !== g < 0 ? [[r4(p[0] + (q[0] - p[0]) * t), r4(p[1] + (q[1] - p[1]) * t)]] : []), ...(g >= 0 ? [q] : [])];
}), l);
/**
 * A box standing up, with what a cover needs: `on(points, colour, layer)` puts a flat shape on it, cut off at the
 * cover's edge; each layer lies a little further out, so nothing fights for the same place.
 */
const boxed = (w, h, d, c, { edge = mix(c, 'ffffff', 0.28), rim = 0.012 } = {}) => {
  const F = [-w / 2 + rim, rim, w / 2 - rim, h - rim];
  const parts = [
    box([w, h, d, 0.014], c, [0, h / 2, -d / 2], { f: 'satin' }),
    // The lid ends above the tray: a fine line round the sides, light along the edges.
    ...[-1, 1].map((s) => box([0.006, h - 0.05, 0.008, 0.002], edge, [s * (w / 2 + 0.001), h / 2, -d * 0.86])), box([w - 0.05, 0.006, 0.008, 0.002], edge, [0, h + 0.001, -d * 0.86]),
    ...[-1, 1].map((s) => box([0.008, h - 0.03, 0.008, 0.002], edge, [s * (w / 2 - 0.004), h / 2, -0.001])), box([w - 0.04, 0.008, 0.008, 0.002], edge, [0, h - 0.004, -0.001]),
    // The back: a lighter panel.
    box([w - 0.16, h - 0.16, 0.01, 0.003], mix(c, 'ffffff', 0.12), [0, h / 2, -d - 0.002], { f: 'matte' }),
  ];
  const on = (pts, col, k = 1, f = 'matte', t = 0.012) => { const p = within(pts, F); if (p.length > 2) parts.push(cut(p, t, col, [0, 0, 0.002 + k * 0.007], { e: 0.002, f })); };
  return {
    parts, w, h, F, on,
    /** Bands of colour from the top down. */
    sky: (cols, top = h, foot = 0, k = 0) => cols.forEach((col, i) => { const y = top - ((top - foot) * i) / cols.length, z = top - ((top - foot) * (i + 1)) / cols.length; on([[-w, z - 0.004], [w, z - 0.004], [w, y], [-w, y]], col, k); }),
    /** Rolling ground from `y` down. */
    hill: (y, amp, turnBy, col, k, wave = 3) => on([[-w, -0.1], [w, -0.1], ...Array.from({ length: 25 }, (_, i) => { const x = (0.5 - i / 24) * (w + 0.04); return [x, y + amp * sin(x * wave + turnBy) + amp * 0.35 * sin(x * wave * 2.3 + turnBy * 2)]; })], col, k),
    disc: (x, y, r, col, k, f, ry = r) => on(roundOf(r, ry, 32).map(([a, b]) => [a + x, b + y]), col, k, f),
    rect: (x, y, a, b, col, k, f) => on([[x - a / 2, y - b / 2], [x + a / 2, y - b / 2], [x + a / 2, y + b / 2], [x - a / 2, y + b / 2]], col, k, f),
    stars: (n, seed, k, cols = ['ffffff'], from = 0) => { const q = chance(seed); for (let i = 0; i < n; i++) { const [r, x, y] = [0.004 + q() * 0.007, (q() - 0.5) * w, from + q() * (h - from)]; on(ngon(4, r, 45).map(([a, b]) => [a + x, b + y]), cols[i % cols.length], k, 'glow'); } },
    /** On the back: some of the game's own shapes in relief, made upright round the origin. */
    back: (...more) => parts.push(...grp(more, [0, h / 2, -d - 0.008], [0, 180, 0])),
    /** Real parts standing out of the cover. */
    put: (...more) => parts.push(...more.flat(9)),
  };
};
const at2 = (pts, x, y, k = 1, a = 0) => pts.map(([u, v]) => [r4(x + k * (u * cos(a * RAD) - v * sin(a * RAD))), r4(y + k * (u * sin(a * RAD) + v * cos(a * RAD)))]);

// ------------------------------------------------------------------ chips, coins, wood
const polar = (r, a) => [r4(r * cos(a * RAD)), r4(r * sin(a * RAD))];
const arcOf = (r, a, b, n = 6) => Array.from({ length: n + 1 }, (_, i) => polar(r, a + ((b - a) * i) / n));
/** A piece of a ring from angle a to b. */
const band = (r0, r1, a, b, n = 6) => [...arcOf(r1, a, b, n), ...arcOf(r0, b, a, n)];
/** A clay chip lying on y = 0: body, coloured marks round the edge, and what is on its two flat sides. */
const chip = (r, t, c, spot, { spots = 6, face, art = [], turnBy = 0 } = {}) => [
  cut(roundOf(r, r, 36), t, c, [0, t / 2, 0], { r: FLAT, e: t * 0.18, f: 'satin' }),
  ...many(spots, (i) => { const a = turnBy + (i * 360) / spots; return cut(band(r * 0.8, r + 0.002, a - 150 / spots / 2, a + 150 / spots / 2), t + 0.004, spot, [0, t / 2, 0], { r: FLAT, e: 0, f: 'satin' }); }),
  ...(face ? [cut(roundOf(r * 0.62, r * 0.62, 28), 0.006, face, [0, t + 0.001, 0], { r: FLAT, e: 0.002, f: 'satin' })] : []),
  ...grp(art, [0, t + 0.004, 0], FLAT),
];
/** Chips in a pile, each turned a little; only the top one carries its picture. */
const pile = (n, r, t, c, spot, at, o = {}, seed = 3) => { const q = chance(seed); return many(n, (i) => grp(chip(r, t, c, spot, { ...o, turnBy: i * 17 + 4, ...(i < n - 1 ? { face: undefined, art: [] } : {}) }), [at[0] + (q() - 0.5) * r * 0.05, at[1] + i * (t + 0.001), at[2] + (q() - 0.5) * r * 0.05])); };

// ------------------------------------------------------------------ pieces several games share
/** A toothed wheel lying on y = 0. */
const cog = (n, r, tooth, h, c, { hole = 0.12, f = 'satin', a0 = 0, spokes = 0 } = {}) => {
  const step = 360 / n, line = Array.from({ length: n }, (_, i) => [[-0.27, 0], [-0.16, 1], [0.16, 1], [0.27, 0]].map(([k, u]) => polar(r + u * tooth, a0 + (i + k) * step))).flat();
  const windows = Array.from({ length: spokes }, (_, i) => band(r * 0.42, r * 0.78, a0 + (i * 360) / spokes + 9, a0 + ((i + 1) * 360) / spokes - 9, 7).reverse());
  return [cut(line, h, c, [0, h / 2, 0], { r: FLAT, e: Math.min(0.01, h / 3), f, h: [...(hole ? [roundOf(hole, hole, 24).reverse()] : []), ...windows] })];
};
/** A six-sided tile, flat, a corner to +x. */
const hex = (r, h, c, [x, y, z], o = {}) => cut(ngon(6, r, o.a ?? 0), h, c, [x, y + h / 2, z], { r: FLAT, e: Math.min(0.008, h / 3), f: 'matte', ...o, a: undefined });
/** The box at the back, its pieces before it. */
const game = (key, b, pieces, { at = [0, 0, -0.42], yaw = 0, view = [-0.36, 0.3], joints } = {}) => add(key, [grp(b.parts, at, [0, yaw, 0]), pieces], { view, ...(joints ? { joints } : {}) });
/** Parts of a group that move with joint `j`. */
const moving = (parts, j) => parts.flat(9).map((q) => ({ ...q, j }));

/* ======================================================================= the products */
/** A box with no lid: walls, a floor, what lines it. Its foot is y = 0. */
const crate = (w, h, d, c, inside, { t = 0.03, f = 'satin', edge = mix(c, 'ffffff', 0.3), floor = 0.03 } = {}) => [
  box([w, floor, d, 0.008], c, [0, floor / 2, 0], { f }), box([w - t * 2 + 0.004, 0.012, d - t * 2 + 0.004, 0.003], inside, [0, floor + 0.005, 0], { f: 'matte' }),
  ...[-1, 1].map((s) => box([w, h, t, 0.008], c, [0, h / 2, s * (d / 2 - t / 2)], { f })), ...[-1, 1].map((s) => box([t, h, d - t, 0.008], c, [s * (w / 2 - t / 2), h / 2, 0], { f })),
  // Light along the upper edge, so that a dark box can be made out.
  ...[-1, 1].map((s) => box([w - 0.01, 0.008, t * 0.6, 0.003], edge, [0, h + 0.001, s * (d / 2 - t / 2)], { f })), ...[-1, 1].map((s) => box([t * 0.6, 0.008, d - 0.02, 0.003], edge, [s * (w / 2 - t / 2), h + 0.001, 0], { f })),
];

// ------------------------------------------------------------------ Diceomatic, Art Deco: black and gold plates with two dice sealed in each, their box standing open
{
  const gold = 'b8973e', pale = 'e0c674', black = '1f2025', W = 1.06, H = 0.64;
  const line = (a, b, t = 0.007, c = gold) => { const [dx, dy] = [b[0] - a[0], b[1] - a[1]]; return box([Math.hypot(dx, dy), t, 0.012, 0.002], c, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0], { r: [0, 0, Math.atan2(dy, dx) / RAD], f: 'metal' }); };
  const quarter = (sx, sy) => [
    cut([[0, 0], ...arcOf(0.115, 0, 90, 8)].map(([x, y]) => [x * sx, y * sy]), 0.014, gold, [-sx * (W / 2 - 0.032), -sy * (H / 2 - 0.032), 0], { e: 0.003, f: 'metal' }),
    ...[18, 36, 54, 72].map((a) => { const o = [-sx * (W / 2 - 0.032), -sy * (H / 2 - 0.032)]; const [x, y] = polar(0.112, a); return box([0.1, 0.004, 0.006, 0.001], black, [o[0] + (sx * x) / 2, o[1] + (sy * y) / 2, 0.008], { r: [0, 0, sx * sy * a] }); }),
  ];
  /** A fan of long leaves opening towards the middle. */
  const fan = (sx, sy) => [-34, -20, -6, 8, 22].map((a, i) => cut(at2([[0, 0], [0.012, 0.05], [0.017, 0.12 + (i % 2) * 0.012], [0, 0.155 - Math.abs(i - 2) * 0.01], [-0.017, 0.12], [-0.012, 0.05]], 0, 0, 1, a).map(([x, y]) => [x * sx, y * sy]), 0.014, i % 2 ? pale : gold, [-sx * 0.29, -sy * 0.19, 0.002], { e: 0.003, f: 'metal' }));
  const face = () => [
    cut(rr(W - 0.02, H - 0.02, 0.03), 0.012, gold, [0, 0, -0.001], { e: 0.003, f: 'metal', h: [rr(W - 0.055, H - 0.055, 0.02).reverse()] }),
    ...[1, -1].flatMap((s) => [...[0.045, 0.085, 0.125].map((y, i) => line([-0.4 + i * 0.05, s * y], [0.4 - i * 0.05, s * y], 0.005)), ...[0.225, 0.25].map((y) => line([-0.24, s * y], [0.24, s * y], 0.006)), line([-0.47, 0], [-0.2, s * 0.25], 0.007), line([0.47, 0], [0.2, s * 0.25], 0.007), ...[1, -1].flatMap((q) => [...quarter(q, s), ...fan(q, s)])]),
    box([0.8, 0.028, 0.012, 0.003], gold, [0, 0, 0], { f: 'metal' }), ...[-0.42, 0.42].map((x) => cut([[-0.05, 0], [0, 0.034], [0.05, 0], [0, -0.034]], 0.018, pale, [x, 0, 0.002], { e: 0.004, f: 'metal' })),
    ...[-0.115, 0.115].flatMap((x) => [cut(rr(0.13, 0.1, 0.03), 0.022, pale, [x, 0, 0.004], { e: 0.005, f: 'metal', h: [rr(0.098, 0.068, 0.018).reverse()] }), box([0.1, 0.07, 0.012, 0.003], '101116', [x, 0, 0.001]), box([0.066, 0.058, 0.02, 0.012], 'eceae2', [x, 0, 0.006], { f: 'gloss' })]),
  ];
  const plate = [
    cut(rr(W, H, 0.04), 0.05, gold, [0, 0, 0], { e: 0.01, f: 'metal' }), cut(rr(W - 0.026, H - 0.026, 0.03), 0.056, black, [0, 0, 0], { e: 0.003, f: 'satin' }), ...grp(face(), [0, 0, 0.031]), ...grp([
      cut(rr(W - 0.06, H - 0.06, 0.03), 0.012, gold, [0, 0, -0.001], { e: 0.003, f: 'metal', h: [rr(W - 0.09, H - 0.09, 0.02).reverse()] }), box([0.8, 0.02, 0.012, 0.003], gold, [0, 0, 0], { f: 'metal' }), ...[0.09, 0.16].flatMap((y) => [line([-0.36, y], [0.36, y], 0.006), line([-0.36, -y], [0.36, -y], 0.006)]),
    ], [0, 0, -0.031], [0, 180, 0]),
    // The steel catch on its upper edge.
    box([0.25, 0.075, 0.072, 0.012], 'b9bec8', [0, H / 2 - 0.012, 0], { f: 'metal' }), box([0.2, 0.012, 0.078, 0.003], '7c828e', [0, H / 2 - 0.012, 0], { f: 'metal' }),
  ];
  const BW = 1.24, BH = 0.82, BD = 0.86, shell = '2b2c32';
  add('yar005001', [
    grp([
      ...crate(BW, BH, BD, shell, '1a1b1f', { t: 0.035 }), box([BW - 0.08, 0.5, BD - 0.08, 0.01], '232429', [0, 0.46, 0], { f: 'soft' }), ...many(4, (i) => box([BW - 0.14, 0.012, 0.03, 0.003], '0f1013', [0, 0.712, -0.27 + i * 0.18])),
      grp(plate, [0, 0.76, -0.09]), grp(plate, [0, 0.76, 0.09]), grp(plate, [0.02, 0.86, -0.27], [0, 0, 9]),
    ], [0.12, 0, -0.42], [0, -14, 0]),
    // The lid, thrown back on its hinge, with its window.
    grp([cut(rr(BW, BD, 0.02), 0.04, shell, [0, BD / 2, 0], { e: 0.008, f: 'satin', h: [rr(BW * 0.62, BD * 0.56, 0.02).map(([x, y]) => [x, y]).reverse()] }), cut(rr(BW * 0.64, BD * 0.58, 0.02), 0.008, 'a9c4d4', [0, BD / 2, 0], { f: 'clear', e: 0.002 }), cut(rr(BW * 0.64, BD * 0.58, 0.02), 0.046, '5a5c66', [0, BD / 2, 0], { e: 0.003, h: [rr(BW * 0.61, BD * 0.55, 0.02).reverse()] }), ...[-1, 1].map((s) => box([0.02, BD - 0.02, 0.046, 0.004], '4a4c55', [s * (BW / 2 - 0.008), BD / 2, 0]))], [0.12 + 0.43 * sin(14 * RAD), BH + 0.005, -0.42 - 0.43 * cos(14 * RAD)], [0, -14, 0]).map((q) => q),
    // One plate in its foam bed in front.
    grp([box([1.32, 0.13, 0.9, 0.02], '2c2d33', [0, 0.065, 0], { f: 'soft' }), ...[-1, 1].map((s) => box([0.1, 0.02, 0.24, 0.008], '121317', [s * 0.57, 0.126, 0])), grp(plate, [0, 0.125, 0], FLAT)], [-0.62, 0, 0.62], [0, 16, 0]),
  ], { view: [-0.35, 0.55] });
}

// ------------------------------------------------------------------ clay chips on edge, in long rows
/** `n` chips side by side along z, its middle at the origin: one turned body with a groove between chips, and the coloured marks of each. */
const chipRow = (n, r, t, c, marks, { spots = 5, seed = 5, face = mix(c, 'ffffff', 0.55) } = {}) => {
  const q = chance(seed), long = n * t, line = [[0, 0], [r * 0.93, 0]];
  for (let i = 0; i < n; i++) line.push([r, i * t + t * 0.1], [r * 0.95, (i + 1) * t]);
  return [
    turn([...line, [0, long]], c, [0, 0, -long / 2], { r: FACE, f: 'satin' }),
    ...many(n, (i, a0 = q() * 360) => many(spots, (k) => { const a = (a0 + (k * 360) / spots) % 360; return a > 165 || a < 15 ? [] : [cut([[-t * 0.36, -r * 0.17], [t * 0.36, -r * 0.17], [t * 0.36, r * 0.17], [-t * 0.36, r * 0.17]], 0.016, Array.isArray(marks) ? marks[k % marks.length] : marks, grp([box([0, 0, 0, 0], 'ffffff', [r - 0.004, 0, 0])], [0, 0, -long / 2 + (i + 0.5) * t], [0, 0, a])[0].at, { r: grp([box([0, 0, 0, 0], 'ffffff', [0, 0, 0], { r: [0, 90, 0] })], [0, 0, 0], [0, 0, a])[0].r, e: 0 })]; })),
    // The chip at each end shows its face.
    ...[-1, 1].flatMap((s) => [cut(roundOf(r * 0.6, r * 0.6, 24), 0.008, face, [0, 0, s * (long / 2 + 0.002)], { e: 0.002 }), cut(ngon(6, r * 0.36, 30), 0.012, c, [0, 0, s * (long / 2 + 0.003)], { e: 0.002 }), ...many(spots, (k) => cut(band(r * 0.72, r * 0.92, (k * 360) / spots - 15, (k * 360) / spots + 15, 2), 0.008, Array.isArray(marks) ? marks[k % marks.length] : marks, [0, 0, s * (long / 2 + 0.002)], { e: 0 }))]),
  ];
};
{
  // Iron Clays: ten rows of twenty in two navy trays, a stack and loose chips in front, the closed box behind.
  const navy = '24305e', r = 0.17, t = 0.045, L = 20 * t;
  const rack = (cols) => [
    box([1.86, 0.05, L + 0.1, 0.014], navy, [0, 0.025, 0]), ...[-1, 1].map((s) => box([1.86, 0.15, 0.03, 0.01], navy, [0, 0.075, s * (L / 2 + 0.035)])), ...many(6, (i) => box([0.022, 0.16, L + 0.06, 0.008], '34437c', [-0.92 + i * 0.368, 0.08, 0])),
    ...[-1, 1].map((s) => box([1.86, 0.01, 0.034, 0.004], '5464a4', [0, 0.151, s * (L / 2 + 0.035)])), ...cols.map(([c, m], i) => grp(chipRow(20, r, t, c, m, { seed: 11 + i * 7 }), [-0.736 + i * 0.368, r + 0.05, 0])),
  ];
  const white = ['f1eeea', 'aaa6a4'], aqua = ['6fb4c4', '35505c'], red = ['b4482f', '4c2320'], blue = ['3c62a4', '161f3c'], tan = ['eab868', 'a85f28'], green = ['8fdc8c', '2c7a4a'], grey = ['8b8e98', '24262c'];
  add('rox505', [
    grp(rack([white, aqua, red, blue, tan]), [-0.24, 0, -0.62]), grp(rack([green, grey, blue, aqua, white]), [0.24, 0, 0.52]),
    pile(5, r, t, ...tan, [-1.0, 0, 0.32], { face: 'f6dca8', art: [cut(ngon(6, 0.05, 30), 0.008, tan[1], [0, 0, 0.002], { e: 0.002 })] }), pile(3, r, t, ...red, [-1.06, 0, 0.74], { face: 'dba08c', art: [cut(ngon(6, 0.05, 30), 0.008, red[1], [0, 0, 0.002], { e: 0.002 })] }, 8),
  ], { view: [-0.42, 0.5] });
}
{
  // The poker set: a black case with bright corners, 300 chips, two decks and the dealer's button; soft foam in the lid.
  const shell = '2d2f36', steel = 'd3d7de', W = 2.3, D = 1.06, H = 0.24, r = 0.125, t = 0.0335;
  const corner = (y) => [-1, 1].flatMap((a) => [-1, 1].map((b) => box([0.12, y, 0.12, 0.03], steel, [a * (W / 2 - 0.05), y / 2, b * (D / 2 - 0.05)], { f: 'metal' })));
  const rail = (y) => [...[-1, 1].map((s) => box([W, 0.022, 0.03, 0.006], '9ba1ad', [0, y, s * (D / 2 - 0.012)], { f: 'metal' })), ...[-1, 1].map((s) => box([0.03, 0.022, D, 0.006], '9ba1ad', [s * (W / 2 - 0.012), y, 0], { f: 'metal' }))];
  const suit = { dia: [[0, 0.06], [0.042, 0], [0, -0.06], [-0.042, 0]] };
  const cols = [['9a9ca4', 'e9e9ec', -0.93], ['e2e3e6', '6f737c', -0.65], ['3fa83c', 'f0f4ee', -0.37], ['2a58c0', 'f0f2f8', 0.37], ['d8442c', 'f8efe8', 0.65], ['3a3c44', 'd8dade', 0.93]];
  const pack = (c) => [box([0.36, 0.09, 0.25, 0.012], c, [0, 0.045, 0]), cut(rr(0.31, 0.2, 0.02), 0.008, 'f4f2ee', [0, 0.092, 0], { r: FLAT, e: 0.002, h: [rr(0.28, 0.17, 0.014).reverse()] }), ...[-0.07, 0.07].map((x, i) => cut(suit.dia, 0.01, i ? 'c8283a' : 'f4f2ee', [x, 0.094, 0], { r: FLAT, e: 0.002 }))];
  const lidParts = [
    cut(rr(W, D, 0.05), 0.13, shell, [0, D / 2, -0.065], { e: 0.02, f: 'satin' }), cut(rr(W - 0.09, D - 0.09, 0.03), 0.012, '1a1b20', [0, D / 2, 0.002], { e: 0.003, f: 'soft' }),
    // Egg-crate foam.
    ...many(17, (i) => many(7, (k) => cut(ngon(4, 0.07, 0), 0.04, (i + k) % 2 ? '3b3d46' : '2c2e35', [-0.99 + i * 0.124, 0.125 + k * 0.125 + (i % 2) * 0.0625, 0.012], { e: 0.016, f: 'soft' }))),
    ...[-1, 1].flatMap((a) => [0, 1].map((b) => box([0.12, 0.12, 0.15, 0.03], steel, [a * (W / 2 - 0.05), b ? D - 0.05 : 0.05, -0.065], { f: 'metal' }))), ...[0.01, D - 0.01].map((y) => box([W - 0.1, 0.026, 0.02, 0.006], '9ba1ad', [0, y, 0], { f: 'metal' })), ...[-1, 1].map((s) => box([0.026, D - 0.1, 0.02, 0.006], '9ba1ad', [s * (W / 2 - 0.01), D / 2, 0], { f: 'metal' })),
  ];
  add('jkr130017069', [
    ...crate(W, H, D, shell, '1a1b20', { t: 0.045 }), ...corner(H), ...rail(H - 0.004), box([W - 0.1, 0.05, D - 0.1, 0.01], '202126', [0, 0.05, 0], { f: 'soft' }), ...many(7, (i) => (i === 3 ? [] : box([0.016, 0.16, D - 0.11, 0.004], '3a3c44', [[-1.07, -0.79, -0.51, 0, 0.51, 0.79, 1.07][i], 0.13, 0]))),
    cols.map(([c, m, x], i) => grp(chipRow(25, r, t, c, m, { seed: 21 + i * 5, spots: 6 }), [x, 0.075 + r, 0])),
    grp(pack('1f3fa8'), [0, 0.09, -0.22]), grp(pack('b32638'), [0, 0.09, 0.22]), grp(chip(0.15, 0.04, 'eceef2', '9aa0ac', { spots: 8, face: 'fbfbfc', art: [cut(star(0.06, 0.028, 5), 0.01, '2a4fb0', [0, 0, 0], { e: 0.002 })] }), [0, 0.186, 0]),
    // The handle and the two catches.
    tube([[-0.24, 0.12, D / 2 + 0.01], [-0.22, 0.1, D / 2 + 0.13], [-0.1, 0.085, D / 2 + 0.17], [0.1, 0.085, D / 2 + 0.17], [0.22, 0.1, D / 2 + 0.13], [0.24, 0.12, D / 2 + 0.01]], [0.024, 0.024], steel, { f: 'metal' }), ...[-0.24, 0.24].map((x) => box([0.09, 0.1, 0.03, 0.01], steel, [x, 0.12, D / 2 + 0.008], { f: 'metal' })), ...[-0.62, 0.62].flatMap((x) => [box([0.14, 0.13, 0.03, 0.01], steel, [x, 0.16, D / 2 + 0.008], { f: 'metal' }), box([0.07, 0.05, 0.03, 0.008], '8d93a0', [x, 0.15, D / 2 + 0.022], { f: 'metal' })]),
    ...moving(grp(lidParts, [0, H + 0.01, -D / 2 + 0.01], [-12, 0, 0]), 0),
  ], { view: [-0.32, 0.5], joints: [{ label: 'Close the case', at: [0, H + 0.01, -D / 2 + 0.01], axis: [1, 0, 0], by: 102 }] });
}

// ------------------------------------------------------------------ storage: soft-covered cases with a low front, dividers and loose lids
const four = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
/** A wall whose upper edge dips between two high corners. */
const dipped = (w, h, dip, s, t, c, at, o) => cut(rounded([[-w / 2, 0, 0.015], [w / 2, 0, 0.015], [w / 2, h, 0.03], [w / 2 - s, h, 0.05], [w / 2 - s - 0.07, h - dip, 0.06], [s + 0.07 - w / 2, h - dip, 0.06], [s - w / 2, h, 0.05], [-w / 2, h, 0.03]]), t, c, at, { e: 0.008, f: 'soft', ...o });
/** Stitches along a line. */
const stitch = (a, b, z, c, gap = 0.045) => { const [dx, dy] = [b[0] - a[0], b[1] - a[1]], n = Math.round(Math.hypot(dx, dy) / gap); return many(n, (i) => cut(four(gap * 0.55, 0.006), 0.006, c, [a[0] + (dx * (i + 0.5)) / n, a[1] + (dy * (i + 0.5)) / n, z], { e: 0, r: [0, 0, Math.atan2(dy, dx) / RAD] })); };
/** The open case, its foot at y = 0: covered outside, lined inside, a light line where the two meet. */
const holder = (w, h, d, c, inside, { dip = 0.2, s = 0.22, back = 0, edge = mix(c, 'ffffff', 0.3), sew = edge } = {}) => {
  const wall = (q, z, k) => (q ? [dipped(w, h, q, s, 0.034, c, [0, 0, z]), dipped(w - 0.03, h + 0.006, q, s, 0.012, edge, [0, 0, z - k * 0.017]), dipped(w - 0.07, h - 0.004, q, s - 0.02, 0.016, inside, [0, 0, z - k * 0.026])] : [box([w, h, 0.034, 0.012], c, [0, h / 2, z], { f: 'soft' }), box([w - 0.03, h, 0.012, 0.003], edge, [0, h / 2 + 0.004, z - k * 0.017]), box([w - 0.07, h - 0.01, 0.016, 0.004], inside, [0, h / 2, z - k * 0.026], { f: 'soft' })]);
  return [
    box([w - 0.01, 0.03, d - 0.01, 0.01], c, [0, 0.015, 0], { f: 'soft' }), box([w - 0.06, 0.012, d - 0.06, 0.003], inside, [0, 0.036, 0], { f: 'soft' }), wall(dip, d / 2 - 0.017, 1), wall(back, 0.017 - d / 2, -1),
    ...[-1, 1].flatMap((k) => [box([0.034, h, d - 0.03, 0.012], c, [k * (w / 2 - 0.017), h / 2, 0], { f: 'soft' }), box([0.012, h, d - 0.05, 0.003], edge, [k * (w / 2 - 0.034), h / 2 + 0.004, 0]), box([0.016, h - 0.01, d - 0.07, 0.004], inside, [k * (w / 2 - 0.043), h / 2, 0], { f: 'soft' })]),
    stitch([-w / 2 + 0.04, 0.035], [w / 2 - 0.04, 0.035], d / 2 + 0.001, sew), ...[-1, 1].map((k) => stitch([k * (w / 2 - 0.035), 0.05], [k * (w / 2 - 0.035), h - 0.04], d / 2 + 0.001, sew)),
    ...[-1, 1].flatMap((k) => grp([stitch([-d / 2 + 0.05, h - 0.035], [d / 2 - 0.05, h - 0.035], 0, sew), stitch([-d / 2 + 0.05, 0.035], [d / 2 - 0.05, 0.035], 0, sew)], [k * (w / 2 + 0.001), 0, 0], [0, k * 90, 0])),
  ];
};
/** The lid: a top and what folds down in front, its hinge at the origin and itself towards +z. */
const flap = (w, d, fall, c, inside, { edge = mix(c, 'ffffff', 0.3) } = {}) => [
  box([w, 0.034, d, 0.012], c, [0, 0.022, d / 2], { f: 'soft' }), box([w - 0.03, 0.01, d - 0.02, 0.003], edge, [0, 0.004, d / 2]), box([w - 0.06, 0.012, d - 0.05, 0.004], inside, [0, -0.002, d / 2], { f: 'soft' }),
  ...grp([stitch([-w / 2 + 0.05, 0.05], [w / 2 - 0.05, 0.05], 0, edge), stitch([-w / 2 + 0.05, d - 0.05], [w / 2 - 0.05, d - 0.05], 0, edge)], [0, 0.0395, d], FLAT),
  ...(fall ? [box([w, fall, 0.034, 0.012], c, [0, 0.039 - fall / 2, d + 0.017], { f: 'soft' }), box([w - 0.03, fall - 0.02, 0.01, 0.003], edge, [0, 0.039 - fall / 2, d - 0.002]), box([w - 0.07, fall - 0.05, 0.012, 0.004], inside, [0, 0.036 - fall / 2, d - 0.008], { f: 'soft' }), ...[-1, 0, 1].map((k) => cyl([0.03, 0.03, 0.008, 0.002], edge, [k * w * 0.3, 0.06 - fall, d - 0.014], { r: FACE }))] : []),
];
/** A sheet of clear plastic standing across a case. */
const pane = (w, h, at, r = [0, 0, 0]) => grp([cut(rr(w, h, 0.03), 0.014, 'dfe8ee', [0, h / 2, 0], { e: 0.002, f: 'clear' }), ...[-1, 1].map((k) => box([0.008, h - 0.03, 0.016, 0.002], 'f4f8fb', [k * (w / 2 - 0.004), h / 2, 0], { f: 'gloss' })), box([w - 0.04, 0.008, 0.016, 0.002], 'f4f8fb', [0, h - 0.004, 0], { f: 'gloss' })], at, r);

{ // Dungeon 1100+, midnight grey: a long case in two lanes, the L-shaped cover lifted off it.
  const c = '596170', inside = '3f4551', w = 1.86, h = 0.6, d = 0.94;
  add('ggs20036ml', [
    holder(w, h, d, c, inside, { dip: 0.26, s: 0.2 }), ...[-1, 1].flatMap((k) => [box([w - 0.08, 0.36, 0.022, 0.008], '6b7484', [0, 0.22, k * 0.14 - 0.02], { f: 'soft' }), box([w - 0.09, 0.008, 0.012, 0.002], '9aa3b2', [0, 0.402, k * 0.14 - 0.02])]), ...[-0.52, 0.02, 0.5].map((x) => box([0.02, 0.4, 0.3, 0.008], '6b7484', [x, 0.24, 0.29], { f: 'soft' })), ...[-0.3, 0.36].map((x) => box([0.02, 0.44, 0.27, 0.008], '6b7484', [x, 0.26, -0.29], { f: 'soft' })),
    ...[-1, 0, 1].map((k) => cyl([0.034, 0.034, 0.01, 0.003], '868e9d', [k * 0.5, 0.2, d / 2 + 0.002], { r: FACE })), moving(grp(flap(w + 0.01, d + 0.01, 0.34, c, inside), [0, h + 0.012, -d / 2], [-78, 0, 0]), 0),
  ], { view: [-0.5, 0.42], joints: [{ label: 'Close the case', at: [0, h + 0.012, -d / 2], axis: [1, 0, 0], by: 78 }] });
}
{ // Dungeon Pro, black: wide and deep, low at front and back, a clear pane between its lanes; its light backpack folded in a pouch.
  const c = '3b3d45', inside = '2b2d34', w = 1.62, h = 0.6, d = 1.12, e = '7d808c';
  add('ggs20231ml', [
    grp([holder(w, h, d, c, inside, { dip: 0.24, s: 0.17, back: 0.24, edge: e }), pane(w - 0.1, 0.62, [0, 0.045, 0.03]),
    ], [0.1, 0, -0.1], [0, 0, 0]),
    // The lid leans behind; it is a shallow box of its own.
    grp(lean([box([w + 0.02, d, 0.05, 0.016], c, [0, 0, 0], { f: 'soft' }), box([w - 0.03, d - 0.05, 0.01, 0.003], inside, [0, 0, 0.026], { f: 'soft' }), ...[-1, 1].flatMap((k) => [box([w + 0.02, 0.034, 0.12, 0.01], c, [0, k * (d / 2 - 0.017), 0.06], { f: 'soft' }), box([w, 0.012, 0.008, 0.002], e, [0, k * (d / 2 - 0.017), 0.121]), box([0.034, d - 0.04, 0.12, 0.01], c, [k * (w / 2 - 0.007), 0, 0.06], { f: 'soft' }), box([0.012, d - 0.03, 0.008, 0.002], e, [k * (w / 2 - 0.007), 0, 0.121])])], d, [0, 0, 0], 13), [0.1, 0, -0.86]),
    grp([blob([0.27, 0.15, 0.2, 3], '42454e', [0, 0.15, 0], { f: 'cloth' }), box([0.5, 0.01, 0.012, 0.003], 'a6abb8', [0, 0.22, 0.165], { f: 'metal' }), box([0.05, 0.05, 0.02, 0.005], 'c3c8d2', [0.2, 0.2, 0.18], { f: 'metal' }), tube([[-0.12, 0.28, 0], [-0.1, 0.38, 0], [0.1, 0.38, 0], [0.12, 0.28, 0]], [0.014, 0.014], '8b8f9b', { f: 'cloth' }), ...[-1, 1].map((k) => box([0.035, 0.29, 0.02, 0.006], '6c707c', [k * 0.12, 0.155, 0.19], { f: 'cloth' }))], [-0.96, 0, 0.56], [0, 24, 0]),
  ], { view: [-0.45, 0.5] });
}
{ // Cards' Lair PRO, grey outside and red within: a long case with a tray on one end, its lid beside it.
  const c = '7b7e86', red = 'b3192f', w = 1.9, h = 0.52, d = 0.7;
  add('ggs20170ml', [
    grp([holder(w, h, d, c, red, { dip: 0.24, s: 0.52, edge: 'c5c8cf' }), pane(0.6, 0.46, [-0.06, 0.045, 0], [0, 90, 0]), box([0.024, 0.42, 0.6, 0.008], red, [0.36, 0.25, 0], { f: 'soft' }), box([0.012, 0.008, 0.59, 0.002], 'e2677a', [0.36, 0.463, 0]),
      // The loose tray: grey, lined red.
      grp([box([0.5, 0.03, 0.6, 0.008], c, [0, 0.015, 0], { f: 'soft' }), box([0.44, 0.01, 0.54, 0.003], red, [0, 0.034, 0], { f: 'soft' }), ...[-1, 1].flatMap((k) => [box([0.5, 0.17, 0.026, 0.008], c, [0, 0.085, k * 0.287], { f: 'soft' }), box([0.026, 0.17, 0.56, 0.008], c, [k * 0.237, 0.085, 0], { f: 'soft' }), box([0.44, 0.15, 0.008, 0.002], red, [0, 0.09, k * 0.271], { f: 'soft' }), box([0.008, 0.15, 0.53, 0.002], red, [k * 0.221, 0.09, 0], { f: 'soft' }), box([0.49, 0.008, 0.012, 0.002], 'd6d8de', [0, 0.171, k * 0.287]), box([0.012, 0.008, 0.56, 0.002], 'd6d8de', [k * 0.237, 0.171, 0])])], [0.65, 0.42, 0]),
    ], [0, 0, 0.26]),
    grp(lean([box([w + 0.02, d + 0.02, 0.05, 0.014], c, [0, 0, 0], { f: 'soft' }), ...[-1, 1].flatMap((k) => [box([w + 0.02, 0.034, 0.15, 0.01], c, [0, k * (d / 2 - 0.007), 0.07], { f: 'soft' }), box([w, 0.014, 0.008, 0.002], 'c5c8cf', [0, k * (d / 2 - 0.007), 0.146]), box([0.034, d - 0.02, 0.15, 0.01], c, [k * (w / 2 - 0.007), 0, 0.07], { f: 'soft' }), box([0.014, d - 0.01, 0.008, 0.002], 'c5c8cf', [k * (w / 2 - 0.007), 0, 0.146])]), box([w - 0.05, d - 0.05, 0.014, 0.004], red, [0, 0, 0.026], { f: 'soft' })], d, [0, 0, 0], 12), [0, 0, -0.48]),
  ], { view: [-0.42, 0.52] });
}
{ // Games' Lair 600+, blue with grey within: nearly square, its front let down, a tray over one half.
  const c = '2c5fa6', g = '6c727e', w = 1.24, h = 0.56, d = 0.98, e = '86aede';
  add('ggs20087ml', [
    holder(w, h, d, c, g, { dip: 0.3, s: 0.16, edge: e }), box([0.022, 0.42, d - 0.08, 0.008], g, [-0.03, 0.25, 0], { f: 'soft' }), box([0.012, 0.008, d - 0.09, 0.002], 'b4bac6', [-0.03, 0.463, 0]), pane(0.52, 0.42, [-0.32, 0.045, -0.12]),
    grp([box([0.58, 0.028, 0.86, 0.008], c, [0, 0.014, 0], { f: 'soft' }), box([0.52, 0.01, 0.8, 0.003], g, [0, 0.032, 0], { f: 'soft' }), ...[-1, 1].flatMap((k) => [box([0.58, 0.16, 0.026, 0.008], c, [0, 0.08, k * 0.417], { f: 'soft' }), box([0.026, 0.16, 0.82, 0.008], c, [k * 0.277, 0.08, 0], { f: 'soft' }), box([0.57, 0.008, 0.012, 0.002], e, [0, 0.161, k * 0.417]), box([0.012, 0.008, 0.82, 0.002], e, [k * 0.277, 0.161, 0])]), box([0.02, 0.12, 0.8, 0.005], g, [0, 0.09, 0], { f: 'soft' })], [0.3, 0.44, 0]),
    // The front, folded down on to the table.
    grp([box([w - 0.02, 0.034, 0.5, 0.012], c, [0, 0.017, 0.26], { f: 'soft' }), box([w - 0.05, 0.01, 0.47, 0.003], g, [0, 0.036, 0.26], { f: 'soft' }), box([w - 0.03, 0.012, 0.008, 0.002], e, [0, 0.03, 0.508]), ...[-1, 1].map((k) => cyl([0.035, 0.035, 0.01, 0.003], 'b4bac6', [k * 0.4, 0.042, 0.42]))], [0, 0, d / 2], [0, 0, 0]),
    moving(grp(flap(w + 0.01, d, 0, c, g, { edge: e }), [0, h + 0.012, -d / 2], [-104, 0, 0]), 0),
  ], { view: [-0.5, 0.5], joints: [{ label: 'Close the lid', at: [0, h + 0.012, -d / 2], axis: [1, 0, 0], by: 104 }] });
}
{ // OmniHive 1000+, petrol through and through: low and wide, the lid thrown back, two loose trays at its ends.
  const c = '17808c', inside = '1f929e', e = '7fd0d6', w = 1.8, h = 0.42, d = 1.06;
  const loose = (x) => grp([box([0.3, 0.03, d - 0.1, 0.008], c, [0, 0.015, 0], { f: 'soft' }), ...[-1, 1].flatMap((k) => [box([0.3, 0.2, 0.024, 0.008], c, [0, 0.1, k * (d / 2 - 0.062)], { f: 'soft' }), box([0.024, 0.2, d - 0.14, 0.008], c, [k * 0.138, 0.1, 0], { f: 'soft' }), box([0.29, 0.008, 0.01, 0.002], e, [0, 0.201, k * (d / 2 - 0.062)]), box([0.01, 0.008, d - 0.13, 0.002], e, [k * 0.138, 0.201, 0])]), box([0.25, 0.012, d - 0.15, 0.003], '3db0ba', [0, 0.036, 0], { f: 'soft' })], [x, 0.235, 0]);
  add('ugd011305', [
    holder(w, h, d, c, inside, { dip: 0.17, s: 0.34, edge: e }), loose(-0.7), loose(0.7), ...[-0.17, 0.17].map((z) => box([1.06, 0.3, 0.022, 0.008], inside, [0, 0.19, z], { f: 'soft' })), ...[-0.17, 0.17].map((z) => box([1.05, 0.008, 0.012, 0.002], e, [0, 0.342, z])),
    // The claw that locks it.
    box([0.17, 0.09, 0.03, 0.01], 'bfe6e8', [0, 0.16, d / 2 + 0.01], { f: 'metal' }), box([0.12, 0.05, 0.03, 0.008], c, [0, 0.155, d / 2 + 0.02]),
    moving(grp([flap(w + 0.01, d + 0.01, 0.12, c, inside, { edge: e }), box([0.12, 0.05, 0.03, 0.008], 'bfe6e8', [0, -0.09, d + 0.03], { f: 'metal' })], [0, h + 0.012, -d / 2], [-112, 0, 0]), 0),
  ], { view: [-0.42, 0.5], joints: [{ label: 'Close the case', at: [0, h + 0.012, -d / 2], axis: [1, 0, 0], by: 112 }] });
}
{ // Card Case Gallery: a black frame of sixteen magnetic windows, one slid out and stood in front.
  const black = '34363d', edge = '8a8e9a', w = 0.42, h = 0.56, gx = 0.47, gy = 0.61;
  const window_ = (lit = '70757f') => [cut(rr(w, h, 0.02), 0.05, black, [0, 0, 0], { e: 0.008, f: 'satin' }), cut(rr(w - 0.004, h - 0.004, 0.02), 0.006, edge, [0, 0, 0.0255], { e: 0.001, h: [rr(w - 0.022, h - 0.022, 0.014).reverse()] }), cut(rr(w - 0.08, h - 0.08, 0.012), 0.008, lit, [0, 0, 0.024], { e: 0.001, f: 'satin' }), cut(rr(w - 0.07, h - 0.07, 0.014), 0.008, 'e8eef4', [0, 0, 0.031], { e: 0.001, f: 'clear' }), cut(rr(w - 0.066, h - 0.066, 0.014), 0.012, '5a5e69', [0, 0, 0.028], { e: 0.002, h: [rr(w - 0.084, h - 0.084, 0.012).reverse()] }), cut([[-0.13, -0.2], [-0.05, -0.2], [0.13, 0.2], [0.05, 0.2]], 0.003, 'b9c0cc', [0, 0, 0.034], { e: 0, f: 'clear' })];
  add('ggs60179ml', [
    grp(lean([
      cut(rr(gx * 4 + 0.05, gy * 4 + 0.05, 0.03), 0.06, black, [0, 0, 0], { e: 0.01, f: 'satin' }), cut(rr(gx * 4 + 0.05, gy * 4 + 0.05, 0.03), 0.012, edge, [0, 0, 0.028], { e: 0.002, h: [rr(gx * 4 + 0.022, gy * 4 + 0.022, 0.02).reverse()] }),
      ...many(16, (i) => { const [x, y] = [(i % 4) - 1.5, 1.5 - Math.floor(i / 4)]; return i === 14 ? [cut(rr(w, h, 0.02), 0.012, '24262c', [x * gx, y * gy, 0.03], { e: 0.002 }), ...[-0.18, 0.18].map((q) => cyl([0.03, 0.03, 0.012, 0.003], 'b9bec8', [x * gx, y * gy + q, 0.036], { r: FACE, f: 'metal' }))] : grp(window_(i % 5 === 1 ? '7b8290' : '70757f'), [x * gx, y * gy, 0.055]); }),
      // Behind: ribs, and the two holes it hangs by.
      ...[-1, 0, 1].map((k) => box([0.05, gy * 4 - 0.1, 0.03, 0.008], '4a4d57', [k * 0.62, 0, -0.04])), ...[-1, 1].map((k) => cyl([0.05, 0.05, 0.02, 0.004], 'b9bec8', [k * 0.62, 0.95, -0.056], { r: FACE, f: 'metal' })),
    ], gy * 4 + 0.05, [0, 0, 0], 14), [0, 0, -0.5]),
    grp(lean(window_('868d9b'), h, [0, 0, 0], 20), [0.62, 0, 0.5], [0, -16, 0]),
  ], { view: [-0.42, 0.22] });
}
{ // Legion Sentinel Dropship, red: a long upright case in stitched red vinyl, lined black in two halves, its lid lifted off and leaning.
  const c = 'c4262c', inside = '3a3c45', e = 'f08a86', w = 1.84, h = 0.62, d = 0.68;
  add('uprledropr', [
    grp([holder(w, h, d, c, inside, { dip: 0.22, s: 0.12, edge: e, sew: '7c1418' }), box([0.03, 0.5, d - 0.08, 0.008], inside, [0.04, 0.29, 0], { f: 'soft' }), box([0.014, 0.008, d - 0.09, 0.002], '8d919d', [0.04, 0.543, 0]),
    ], [0, 0, 0.24]),
    grp(lean([box([w + 0.03, d + 0.03, 0.05, 0.014], c, [0, 0, 0], { f: 'soft' }), box([w - 0.04, d - 0.04, 0.012, 0.004], inside, [0, 0, 0.026], { f: 'soft' }), ...[-1, 1].flatMap((k) => [box([w + 0.03, 0.034, 0.3, 0.01], c, [0, k * (d / 2 - 0.002), 0.15], { f: 'soft' }), box([w, 0.014, 0.008, 0.002], e, [0, k * (d / 2 - 0.002), 0.301]), box([0.034, d - 0.02, 0.3, 0.01], c, [k * (w / 2 - 0.002), 0, 0.15], { f: 'soft' }), box([0.014, d - 0.01, 0.008, 0.002], e, [k * (w / 2 - 0.002), 0, 0.301])]), ...grp([stitch([-w / 2 + 0.05, d / 2 - 0.045], [w / 2 - 0.05, d / 2 - 0.045], 0, '7c1418'), stitch([-w / 2 + 0.05, 0.045 - d / 2], [w / 2 - 0.05, 0.045 - d / 2], 0, '7c1418')], [0, 0, -0.026], [0, 180, 0])], d + 0.03, [0, 0, 0], 11), [0, 0, -0.62]),
  ], { view: [-0.42, 0.5] });
}
{ // Regal Sharp Cut, Angels: seven clear dice with sharp edges, a pale agate ring in each, in a long white box lined with blue.
  const w = 2.5, d = 0.44, blue = '6cc6dc', white = 'eef0f2', look = { c: 'e6f1f8', f: 'clear', ink: 'a9cfe4', inkF: 'gloss' };
  const eye = (r) => [blob([r, r, r], 'f2f1ec', [0, 0, 0], { f: 'gloss' }), ring([r * 0.8, r * 0.26], '8fb9cc', [0, 0, r * 0.44], { f: 'gloss' }), ring([r * 0.5, r * 0.16], 'f7f5ef', [0, 0, r * 0.78], { f: 'gloss' }), blob([r * 0.34, r * 0.34, r * 0.3], '3c6f8c', [0, 0, r * 0.8], { f: 'gloss' })];
  add('smgdcc01', [
    box([w, 0.14, d, 0.01], white, [0, 0.07, 0]), ...[-1, 1].flatMap((k) => [box([w, 0.1, 0.02, 0.005], white, [0, 0.18, k * (d / 2 - 0.01)]), box([0.02, 0.1, d - 0.04, 0.005], white, [k * (w / 2 - 0.01), 0.18, 0])]), box([w - 0.05, 0.02, d - 0.05, 0.004], blue, [0, 0.15, 0], { f: 'soft' }),
    ...[20, 12, 10, 10, 8, 6, 4].map((n, i) => { const x = -1.05 + i * 0.35, S_ = DICE.solid(n), k = n === 4 || n === 6 ? 0.46 : 0.53; return [cut(roundOf(0.13, 0.13, 26), 0.012, '3d9fb8', [x, 0.163, 0], { r: FLAT, e: 0.002, f: 'soft' }), DICE.die(n, look, [x, 0.168, 0], 14 + i * 23, k, i + 2), grp(eye(n === 4 ? 0.058 : 0.075), [x, 0.168 + S_.h * k, 0], [-38, 0, 0])]; }),
    // The lid, hinged along the back, blue inside.
    ...moving(grp([box([w, 0.02, d, 0.006], white, [0, 0.01, d / 2]), box([w - 0.03, 0.006, d - 0.03, 0.002], 'dfe9ee', [0, -0.001, d / 2], { f: 'soft' }), box([w, 0.06, 0.016, 0.004], white, [0, -0.02, d + 0.008]), ...[-1, 1].map((k) => box([0.016, 0.06, d - 0.02, 0.004], white, [k * (w / 2 + 0.006), -0.02, d / 2]))], [0, 0.235, -d / 2], [-112, 0, 0]), 0),
  ], { view: [-0.5, 0.5], joints: [{ label: 'Close the box', at: [0, 0.235, -d / 2], axis: [1, 0, 0], by: 112 }] });
}
{ // The dice bag: black hide gathered into folds, a broad brown strap over the top with a brass snap, laces at the sides.
  const hide = '33353d', brown = '7d4a2c', light_ = 'b98a5c', brass = 'c9a44e';
  // Eight-cornered folds: a hull would be smooth, so upright gores stand round the middle.
  const gore = (a, wide, k) => { const [x, z] = [sin(a * RAD), cos(a * RAD)]; return tube([[0.49, 0.09], [0.565, 0.2], [0.51, 0.48], [0.38, 0.78], [0.24, 1.0], [0.2, 1.13]].map(([r, y]) => [r4(x * r * 0.94 * k), y, r4(z * r * 0.76 * k)]), [wide, wide * 0.42], hide, { f: 'gloss' }); };
  // The strap's way over the bag, seen from its side: [z, y].
  const way = [[0.47, 0.06], [0.515, 0.22], [0.475, 0.48], [0.375, 0.78], [0.275, 1.0], [0.2, 1.17], [0.06, 1.24], [-0.08, 1.23], [-0.2, 1.14], [-0.28, 0.98], [-0.38, 0.76], [-0.475, 0.48], [-0.515, 0.22], [-0.47, 0.06]];
  const strap = (from, to, wide, thick, c, out, f = 'satin', path = way) => path.slice(from, to).flatMap(([z, y], i, l) => { if (!i) return []; const [p, q] = l[i - 1], [dz, dy] = [z - p, y - q], L = Math.hypot(dz, dy), n = [dy / L, -dz / L], s = n[0] * (z + p) / 2 + n[1] * ((y + q) / 2 - 0.5) < 0 ? -1 : 1; return [box([wide, L + 0.03, thick, Math.min(0.012, thick / 3)], c, [0, (y + q) / 2 + n[1] * s * out, (z + p) / 2 + n[0] * s * out], { r: [Math.atan2(dz, dy) / RAD, 0, 0], f })]; });
  add('gbl003', [
    grp([
      turn([[0, 0], [0.36, 0], [0.42, 0.06], [0.45, 0.2], [0.41, 0.48], [0.31, 0.78], [0.21, 1.0], [0.18, 1.12], [0, 1.12]], hide, [0, 0, 0], { f: 'gloss' }), ...many(20, (i) => gore(i * 18 + 9, 0.085, 1.0)),
      strap(0, 14, 0.36, 0.03, light_, 0.0, 'matte'), strap(0, 14, 0.335, 0.032, brown, 0.006),
      // Stitches down both edges of the strap.
      ...[-1, 1].flatMap((k) => strap(0, 14, 0.01, 0.01, '2b1a12', 0.024).map((q) => ({ ...q, at: [k * 0.145, q.at[1], q.at[2]] }))),
      // The flap's rounded tongue and its brass snap.
      grp([cut(rounded([[-0.19, 0.3], [0.19, 0.3], [0.19, 0.02, 0.05], [0.09, -0.12, 0.08], [-0.09, -0.12, 0.08], [-0.19, 0.02, 0.05]]), 0.03, light_, [0, 0, 0], { e: 0.006, f: 'matte' }), cut(rounded([[-0.18, 0.3], [0.18, 0.3], [0.18, 0.024, 0.05], [0.085, -0.11, 0.08], [-0.085, -0.11, 0.08], [-0.18, 0.024, 0.05]]), 0.034, '6b3a24', [0, 0, 0.003], { e: 0.006, f: 'satin' }), cyl([0.052, 0.058, 0.025, 0.008], brass, [0, 0.0, 0.03], { r: FACE, f: 'metal' }), cyl([0.034, 0.034, 0.03, 0.008], 'e4c67a', [0, 0.0, 0.031], { r: FACE, f: 'metal' })], [0, 0.9, 0.37], [-23, 0, 0]),
      cyl([0.026, 0.026, 0.02, 0.006], brass, [0, 0.66, 0.448], { r: [68, 0, 0], f: 'metal' }),
      // The belt's loop standing up behind, with its two rivets.
      [[0.16, light_, -0.004, 'matte', 0.022], [0.145, brown, 0.004, 'satin', 0.026]].map(([wide, c, out, f, thick]) => strap(0, 12, wide, thick, c, out, f, [[-0.5, 0.56], [-0.44, 0.76], [-0.36, 1.0], [-0.31, 1.24], [-0.3, 1.42], [-0.27, 1.52], [-0.2, 1.57], [-0.13, 1.54], [-0.09, 1.45], [-0.09, 1.34], [-0.1, 1.22]])),
      ...[0.62, 0.74].map((y) => cyl([0.024, 0.024, 0.02, 0.006], brass, [0, y, -0.492 + (y - 0.62) * 0.3], { r: [-68, 0, 0], f: 'metal' })),
      // Laces out of the sides, knotted.
      ...[-1, 1].flatMap((k) => [tube([[k * 0.2, 1.02, 0.16], [k * 0.42, 0.9, 0.24], [k * 0.58, 0.62, 0.26], [k * 0.62, 0.32, 0.3], [k * 0.6, 0.18, 0.34]], [0.014, 0.014], light_, { f: 'matte' }), blob([0.035, 0.032, 0.032], light_, [k * 0.6, 0.17, 0.345], { f: 'matte' }), tube([[k * 0.6, 0.16, 0.35], [k * 0.66, 0.06, 0.42], [k * 0.74, 0.02, 0.5]], [0.014, 0.012], light_, { f: 'matte' })]),
    ], [-0.1, 0, -0.1], [0, 0, 0]),
  ], { view: [-0.4, 0.28] });
}

// ------------------------------------------------------------------ mats: a sheet on the table, one end still rolled up
/** An uneven patch. */
const patch = (r, q, n = 9, flat = 1) => { const t = q() * 6.28; return Array.from({ length: n }, (_, i) => { const a = (i * 2 * PI) / n, k = r * (0.6 + q() * 0.55); const [x, y] = [k * cos(a), k * sin(a) * flat]; return [r4(x * cos(t) - y * sin(t)), r4(x * sin(t) + y * cos(t))]; }); };
/** Things drawn on a mat of w by d, clipped to it: `on(points, colour, layer, finish)` with x to the right and y to the back. */
const sheet = (w, d, c, under, { f = 'matte', t = 0.02 } = {}) => {
  const parts = [cut(rr(w, d, 0.03), t * 0.6, under, [0, t * 0.3, 0], { r: FLAT, e: 0.002, f: 'rubber' }), cut(rr(w, d, 0.03), t * 0.5, c, [0, t * 0.8, 0], { r: FLAT, e: 0.002, f })];
  const F = [-w / 2 + 0.012, -d / 2 + 0.012, w / 2 - 0.012, d / 2 - 0.012];
  return { parts, w, d, on: (pts, col, k = 1, g = f, o = {}) => { const p = within(pts, F); if (p.length > 2) parts.push(cut(p, 0.004, col, [0, t * 1.05 + k * 0.0022, 0], { r: FLAT, e: 0, f: g, ...o })); } };
};
/** The rolled end: a coil along z at x, its own colours outside. */
const coil = (d, r, c, under, x, turns = 2.4, marks = []) => {
  const pts = Array.from({ length: 34 }, (_, i) => { const a = -90 + (i / 33) * turns * 360, q = r * (1 - (0.55 * i) / 33); return [r4(q * cos(a * RAD)), r4(q * sin(a * RAD))]; }), back = pts.map(([a, b]) => { const l = Math.hypot(a, b); return [r4(a * (1 - 0.018 / l)), r4(b * (1 - 0.018 / l))]; }).reverse();
  return [cut([...pts, ...back], d, under, [x, r + 0.004, 0], { e: 0, f: 'rubber' }), cyl([r + 0.003, r + 0.003, d - 0.01, 0.004], c, [x, r + 0.006, 0], { r: FACE, f: 'matte' }), ...[-1, 1].flatMap((k) => [cut(roundOf(r * 0.97, r * 0.97, 30), 0.008, mix(under, '000000', 0.25), [x, r + 0.006, k * (d / 2 - 0.004)], { e: 0 }), cut([...pts, ...back], 0.012, mix(under, 'ffffff', 0.45), [x, r + 0.006, k * (d / 2 + 0.002)], { e: 0 })]), ...marks];
};
{ // Two vinyl mats with inch squares: grass, and the dungeon's stone floor lying half over it.
  const q = chance(41), W = 1.5, D = 1.0, n = [30, 20];
  const grass = sheet(W, D, '5f9440', '2f3a2a'), stone = sheet(W, D, '3f3b3d', '2c2a2d');
  for (let i = 0; i < 70; i++) grass.on(at2(patch(0.05 + q() * 0.12, q), (q() - 0.5) * W, (q() - 0.5) * D), ['4f8436', '70a74c', '86b860', '457a30', '66a045'][i % 5], 1 + (i % 4));
  for (let i = 0; i < 60; i++) grass.on(at2(patch(0.012 + q() * 0.014, q, 5), (q() - 0.5) * W, (q() - 0.5) * D), ['9bc873', '3b6c2a'][i % 2], 5);
  for (let i = 1; i < n[0]; i++) grass.on(at2(four(0.004, D), -W / 2 + (i * W) / n[0], 0), '3f6e2c', 6);
  for (let i = 1; i < n[1]; i++) grass.on(at2(four(W, 0.004), 0, -D / 2 + (i * D) / n[1]), '3f6e2c', 6.4);
  for (let i = 0; i < n[0]; i++) for (let k = 0; k < n[1]; k++) stone.on(at2(four(W / n[0] - 0.007, D / n[1] - 0.007), -W / 2 + ((i + 0.5) * W) / n[0], -D / 2 + ((k + 0.5) * D) / n[1]), ['9a9093', '877d81', 'a59b9d', '7a7175', '92888c'][Math.floor(q() * 5)], 1);
  add('gf9bb957', [grp(grass.parts, [-0.22, 0, -0.42], [0, 8, 0]), grp(coil(D, 0.085, '5f9440', '2f3a2a', W / 2 - 0.02), [-0.22, 0, -0.42], [0, 8, 0]), grp(stone.parts, [0.16, 0.04, 0.46], [0, -7, 0]), grp(coil(D, 0.085, '877d81', '4b474a', -W / 2 + 0.02), [0.16, 0.036, 0.46], [0, -7, 0])], { view: [-0.35, 0.75] });
}
{ // Rural and city: dry fields with a dirt road and a lane, the far end rolled back to show the broken city paving underneath.
  const q = chance(17), W = 2.1, D = 1.4, m = sheet(W, D, 'b3a157', '8f9496');
  for (let i = 0; i < 60; i++) m.on(at2(patch(0.07 + q() * 0.17, q), (q() - 0.5) * W, (q() - 0.5) * D), ['a3974a', 'c2b068', '94904a', 'cbb47a', '8a8d48', 'b58f62'][i % 6], 1 + (i % 4));
  // Ploughed fields with furrows, a hedge round each.
  for (const [x, y, a, b, t, c, e] of [[-0.62, 0.34, 0.62, 0.46, 6, '8c6f42', 'a98a55'], [0.42, -0.4, 0.66, 0.4, -9, '9c9a3e', 'bdb857'], [-0.6, -0.42, 0.5, 0.34, 4, 'a88a4c', 'c5a866']]) {
    m.on(at2(four(a, b), x, y, 1, t), c, 5);
    for (let i = 0; i < 11; i++) m.on(at2(at2(four(a - 0.03, b / 26), 0, -b / 2 + ((i + 0.5) * b) / 11), x, y, 1, t), e, 6);
    for (const [p, r, u, v] of [[0, b / 2, a, 0.022], [0, -b / 2, a, 0.022], [a / 2, 0, 0.022, b], [-a / 2, 0, 0.022, b]]) m.on(at2(at2(four(u, v), p, r), x, y, 1, t), '56662f', 7);
  }
  const lane = (way, wide, c, k) => way.slice(1).forEach((b, i) => { const a = way[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD; m.on(at2(four(L + wide * 0.6, wide), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1, t), c, k); });
  const road = [[-1.1, -0.06], [-0.6, -0.03], [-0.2, 0.05], [0.2, 0.06], [0.6, 0.0], [1.1, 0.02]], side = [[0.06, 0.06], [0.14, 0.34], [0.1, 0.75]];
  lane(road, 0.17, '8d7350', 8); lane(side, 0.11, '8d7350', 8); lane(road, 0.12, 'b69a70', 9); lane(side, 0.07, 'b69a70', 9); for (const k of [-0.03, 0.03]) lane(road.map(([x, y]) => [x, y + k]), 0.014, '937955', 10);
  for (let i = 0; i < 46; i++) { const p = [(q() - 0.5) * W, (q() - 0.5) * D]; m.on(at2(patch(0.018 + q() * 0.02, q, 6), ...p), ['4d6030', '637a3b', '40542a'][i % 3], 11); }
  // The city side, seen on the roll: grey slabs with cracks and rubble.
  const r = 0.13, x = W / 2 - 0.03, slabs = many(13, (k) => many(9, (i) => { const a = 130 - i * 32, z = -D / 2 + 0.06 + (k * (D - 0.12)) / 12; return [cut(four(0.066, 0.098), 0.006, ['a9adb0', '8f9496', '9da1a2', 'b7b4ac', '7f8588'][Math.floor(q() * 5)], [x + (r + 0.006) * cos(a * RAD), r + 0.006 + (r + 0.006) * sin(a * RAD), z], { r: [FLAT[0], a - 90 > 0 ? 0 : 0, 0], e: 0 })].map((p) => ({ ...p, r: grp([{ ...p, at: [0, 0, 0], r: FLAT }], [0, 0, 0], [0, 0, a - 90])[0].r })); }));
  add('gf9bb956', [m.parts, coil(D, r, '6f7577', '6b7072', x, 2.4, slabs)], { view: [-0.45, 0.62] });
}
{ // Hellscape: dark rock split by lava, craters, a pale ash track; the carrying bag beside it.
  const q = chance(29), W = 1.9, D = 1.36, m = sheet(W, D, '574641', '26262a');
  for (let i = 0; i < 90; i++) m.on(at2(patch(0.05 + q() * 0.15, q, 9), (q() - 0.5) * W, (q() - 0.5) * D), ['4a3b39', '66524a', '75594f', '3f3434', '5d4d3c', '6e4a45'][i % 6], 1 + (i % 4));
  for (let i = 0; i < 24; i++) { const t = i / 23; m.on(at2(patch(0.1 + q() * 0.05, q, 9), -0.95 + t * 1.9, 0.42 - 0.5 * sin(t * 3) + (q() - 0.5) * 0.06), ['8c6d66', '9b7c72', '84625c'][i % 3], 5 + (i % 2)); }
  // Lava: a dark crust, red round orange round yellow, cracks running out.
  for (const [x, y, R] of [[-0.62, -0.38, 0.23], [0.55, 0.38, 0.16], [0.3, -0.42, 0.13], [-0.3, 0.44, 0.1]]) {
    m.on(at2(patch(R * 1.35, q, 13), x, y), '2b2022', 7); m.on(at2(patch(R * 1.08, q, 12), x, y), '8e1f14', 8, 'glow'); m.on(at2(patch(R * 0.78, q, 11), x, y), 'e0481a', 9, 'glow'); m.on(at2(patch(R * 0.45, q, 9), x, y), 'ffb43c', 10, 'glow');
    for (let i = 0; i < 9; i++) { let [px, py, a] = [x, y, i * 40 + q() * 30]; for (let s = 0; s < 5; s++) { const L = R * (0.42 + q() * 0.25), nx = px + L * cos(a * RAD), ny = py + L * sin(a * RAD); m.on(at2(four(L * 1.1, 0.022 - s * 0.0035), (px + nx) / 2, (py + ny) / 2, 1, a), s < 2 ? 'ff8a2a' : 'd23a16', 11, 'glow'); [px, py, a] = [nx, ny, a + (q() - 0.5) * 80]; } }
  }
  for (const [x, y, R] of [[0.05, 0.12, 0.1], [0.75, -0.1, 0.075], [-0.75, 0.2, 0.08]]) { m.on(at2(patch(R * 1.25, q, 14), x, y), '8a7468', 12); m.on(at2(patch(R, q, 14), x, y), '33292a', 13); m.on(at2(patch(R * 0.5, q, 10), x, y), '4b3c39', 14); }
  const bag = '3f424b';
  add('mgtc242', [grp(m.parts, [0.12, 0, 0.1]), grp(coil(D, 0.1, '574641', '3a3b42', W / 2 - 0.02), [0.12, 0, 0.1]),
    grp([cyl([0.1, 0.1, 1.5, 0.03], bag, [0, 0.1, 0], { r: [0, 0, 90], f: 'cloth' }), ...[-0.6, 0.6].map((x) => cyl([0.104, 0.104, 0.05, 0.008], '6f7380', [x, 0.1, 0], { r: [0, 0, 90], f: 'cloth' })), ...[-1, 1].map((k) => ring([0.092, 0.01], '8a8f9c', [k * 0.745, 0.1, 0], { r: [0, 90, 0] })), box([1.3, 0.012, 0.014, 0.003], 'a9aeba', [0, 0.19, 0.045], { f: 'metal' }), tube([[-0.6, 0.18, 0.05], [-0.4, 0.06, 0.24], [0, 0.03, 0.3], [0.4, 0.06, 0.24], [0.6, 0.18, 0.05]], [0.022, 0.022], '5a5e69', { f: 'cloth' })], [0.05, 0, -0.86], [0, 0, 0]),
  ], { view: [-0.4, 0.68] });
}
{ // Rebel Outpost: blue-white ice with dark crags, frozen pools and three smoking wrecks.
  const q = chance(53), W = 2.4, D = 1.16, m = sheet(W, D, 'c3d7df', '4c5a66');
  for (let i = 0; i < 80; i++) { const t = 18 + (q() - 0.5) * 24; m.on(at2(patch(0.06 + q() * 0.14, q, 9, 0.4), (q() - 0.5) * W, (q() - 0.5) * D, 1, 0 * t), ['b2cbd6', 'd6e5ea', 'a7c2cf', 'e2eef2', 'bcd2da'][i % 5], 1 + (i % 4)); }
  for (let i = 0; i < 120; i++) m.on(at2(four(0.07 + q() * 0.12, 0.006), (q() - 0.5) * W, (q() - 0.5) * D, 1, 24 + (q() - 0.5) * 20), i % 3 ? 'edf5f7' : '98b6c4', 5);
  for (const [x, y] of [[-0.75, 0.14], [-0.1, 0.18], [0.95, 0.42], [-0.95, -0.2], [0.98, 0.06]]) { m.on(at2(patch(0.17, q, 12), x, y), '86aabb', 6); m.on(at2(patch(0.11, q, 11), x, y), '5f8ba1', 7, 'gloss'); }
  for (const [x, y, k] of [[-0.88, 0.3, 1.2], [-0.48, 0.34, 0.9], [0.92, 0.22, 1.2], [-0.02, -0.12, 1.1], [-0.2, 0.46, 0.6]]) for (let i = 0; i < 11; i++) { const p = [x + (q() - 0.5) * 0.3 * k, y + (q() - 0.5) * 0.2 * k], g = patch(0.036 + q() * 0.03, q, 7); m.on(at2(g, ...p), '39435a', 8); m.on(at2(g, p[0] - 0.005, p[1] + 0.006, 0.66), ['5a6680', '6d7993', '4c5872'][i % 3], 9); }
  for (const [x, y] of [[0.24, 0.42], [-0.3, 0.02], [0.72, -0.08]]) { m.on(at2(patch(0.1, q, 12), x, y), '7f8f96', 8); m.on(at2(patch(0.065, q, 10), x, y), '3c4247', 9); m.on(at2(four(0.09, 0.024), x, y, 1, 35), '8d969a', 10, 'metal'); m.on(at2(four(0.05, 0.03), x + 0.02, y - 0.01, 1, -30), '6a7276', 11, 'metal'); m.on(at2(patch(0.014, q, 6), x - 0.02, y + 0.012), 'ff8a3a', 12, 'glow'); }
  for (let i = 0; i < 60; i++) { const [x, y] = [[-0.62, -0.38], [0.3, -0.4], [0.72, -0.4]][i % 3]; m.on(at2(patch(0.01 + q() * 0.012, q, 5), x + (q() - 0.5) * 0.4, y + (q() - 0.5) * 0.22), ['5d676d', '89949a', '3f474c'][i % 3], 9); }
  add('gf9bb751', [m.parts, coil(D, 0.115, 'c3d7df', '5b6b78', W / 2 - 0.02), ...many(16, (i) => cut(patch(0.03 + q() * 0.02, q, 8, 0.6), 0.006, ['a7c2cf', 'e2eef2', '98b6c4'][i % 3], [W / 2 - 0.02 + (i % 2 ? -0.045 : 0.01), i % 2 ? 0.226 : 0.238, -0.5 + i * 0.066], { r: grp([box([0, 0, 0, 0], 'ffffff', [0, 0, 0], { r: FLAT })], [0, 0, 0], [0, 0, i % 2 ? 24 : 0])[0].r, e: 0 }))], { view: [-0.35, 0.72] });
}

// ------------------------------------------------------------------ rooms of printed card, and stone walls
const PLAIN = { r: FLAT, e: 0, f: 'matte' };
/** An open room, its corner at [x, z], n by m squares: tiles, walls with light top edges, and lit windows on the inside. */
const room = (x, z, n, m, y, { floor, wall, out, top, lit = 'ffcf73', seed = 3, h = 0.15, skip = [], gap = 3, outer }) => {
  const q = chance(seed), s = 0.1, w = n * s, d = m * s, t = 0.02;
  const side = (l, face) => [ // A wall upright on the x axis, its inside to +z.
    box([l, h, t, 0.003], out, [0, h / 2, 0], { f: 'matte' }), cut(four(l - 0.02, h - 0.01), 0.006, wall, [0, h / 2, t / 2 + 0.001], { e: 0, f: 'matte' }), cut(four(l, t + 0.006), 0.006, top, [0, h + 0.002, 0], PLAIN),
    ...(outer ? grp(outer(l, h), [0, 0, -t / 2], [0, 180, 0]) : []), ...(face ? [cut(four(l - 0.02, 0.02), 0.006, mix(wall, '000000', 0.4), [0, 0.02, t / 2 + 0.005], { e: 0 })] : []), ...many(Math.max(1, Math.round(l / s / gap)), (i, k = Math.max(1, Math.round(l / s / gap))) => [cut([...arcOf(0.02, 0, 180, 5), [-0.02, -0.045], [0.02, -0.045]], 0.006, lit, [-l / 2 + ((i + 0.5) * l) / k, h * 0.62, t / 2 + 0.005], { e: 0, f: 'glow' }), cut([...arcOf(0.022, 0, 180, 5), [-0.022, -0.05], [0.022, -0.05]], 0.006, mix(lit, '3a2c22', 0.45), [-l / 2 + ((i + 0.5) * l) / k, h * 0.58, -t / 2 - 0.002], { e: 0 })]),
  ];
  return grp([
    box([w, 0.012, d, 0.003], mix(floor[0], '000000', 0.55), [w / 2, 0.006, d / 2]),
    ...many(n, (i) => many(m, (k) => (skip.some(([a, b, c, e]) => i >= a && i < c && k >= b && k < e) ? [] : [cut(four(s - 0.007, s - 0.007), 0.006, floor[Math.floor(q() * floor.length)], [(i + 0.5) * s, 0.0145, (k + 0.5) * s], PLAIN)]))),
    grp(side(w, 1), [w / 2, 0, t / 2]), grp(side(w, 1), [w / 2, 0, d - t / 2], [0, 180, 0]), grp(side(d - t * 2, 1), [t / 2, 0, d / 2], [0, 90, 0]), grp(side(d - t * 2, 1), [w - t / 2, 0, d / 2], [0, -90, 0]),
  ], [x, y, z]);
};
/** A doorway of grey stone set over a wall. */
const door = (at, yaw = 0, c = 'a9abae') => grp([...[-1, 1].map((k) => box([0.026, 0.17, 0.06, 0.004], c, [k * 0.052, 0.085, 0])), box([0.14, 0.03, 0.064, 0.005], mix(c, 'ffffff', 0.25), [0, 0.182, 0]), box([0.08, 0.155, 0.044, 0.003], '6b4226', [0, 0.08, 0]), ...[-0.02, 0.02].map((x) => box([0.004, 0.15, 0.05, 0.001], '3d2413', [x, 0.08, 0])), ...[-1, 1].map((k) => cyl([0.007, 0.007, 0.008, 0.002], 'd9b45a', [0.028, 0.08, k * 0.025], { r: FACE, f: 'metal' }))], at, [0, yaw, 0]);
{ // The Temple: sandstone halls joined into one, a pool, a pit, stairs, a round altar.
  const sand = { floor: ['b39a70', 'a78c62', 'c2aa80', '9a8058', 'b8925f', 'cbb68f'], wall: 'c9b184', out: 'a58d62', top: 'eadcb8', outer: (l, h) => many(2, (k) => many(Math.round(l / 0.16), (i, n = Math.round(l / 0.16)) => (k === 1 && i % 3 === 1 ? [] : cut(four(l / n - 0.007, h / 2 - 0.007), 0.006, ['b89f72', 'ab9265', 'c6ae82', '9f875b'][(i * 3 + k * 5) % 4], [-l / 2 + ((i + 0.5) * l) / n, ((k + 0.5) * h) / 2, 0.001], { e: 0, f: 'matte' })))) };
  const hall = (x, z, n, m, o = {}) => room(x, z, n, m, 0, { ...sand, seed: 5 + Math.round((x + 3) * 11 + (z + 3) * 7), ...o });
  const stairs = (n, wide, c = 'd6c49c') => many(n, (i) => box([wide, 0.016 * (n - i), 0.05, 0.003], i % 2 ? c : mix(c, '000000', 0.1), [0, 0.02 + 0.008 * (n - i), i * 0.05], { f: 'matte' }));
  add('gf9tfd004', [grp([
    hall(-0.75, -0.72, 9, 7, { h: 0.18 }), hall(0.15, -0.42, 9, 8, { h: 0.18 }), hall(-1.45, -0.82, 4, 4), hall(-1.05, -0.62, 3, 2, { h: 0.12 }), hall(-1.35, -0.1, 6, 2, { h: 0.12 }), hall(-0.65, 0.12, 5, 5), hall(-0.12, 0.42, 5, 5, { skip: [[1, 1, 4, 4]] }), hall(0.45, 0.38, 6, 4), hall(1.05, -0.32, 4, 5), hall(-0.35, -1.12, 5, 4), hall(0.35, -0.92, 4, 5, { h: 0.12 }),
    // The pool: eight-sided, blue-green, a pale basin in it.
    cut(ngon(8, 0.18, 22.5), 0.03, '7d8c86', [-0.4, 0.03, -0.42], { r: FLAT, e: 0.005 }), cut(ngon(8, 0.145, 22.5), 0.012, '1f6672', [-0.4, 0.046, -0.42], { r: FLAT, e: 0.002, f: 'gloss' }), cut(ngon(8, 0.08, 22.5), 0.03, 'c9d3c6', [-0.4, 0.05, -0.42], { r: FLAT, e: 0.005 }), cut(ngon(8, 0.055, 22.5), 0.012, '4fc3c9', [-0.4, 0.066, -0.42], { r: FLAT, e: 0.002, f: 'glow' }),
    // The pit, its sides stepping down into the dark.
    ...[0.15, 0.115, 0.08].map((r, i) => cut(four(r * 2, r * 2), 0.006, ['6d5c40', '453a29', '1c1814'][i], [0.13, 0.016 + i * 0.004, 0.67], PLAIN)), ...[-1, 1].flatMap((k) => [box([0.32, 0.025, 0.02, 0.004], 'd6c49c', [0.13, 0.025, 0.67 + k * 0.155]), box([0.02, 0.025, 0.32, 0.004], 'd6c49c', [0.13 + k * 0.155, 0.025, 0.67])]),
    grp(stairs(5, 0.36), [0.6, 0, -0.28]), grp(stairs(4, 0.28), [-1.25, 0, -0.7]), ...[0.13, 0.095, 0.05].map((r, i) => cut(roundOf(r, r, 28), 0.02, ['8f7a55', 'd9c79e', 'b08d54'][i], [-0.4, 0.026 + i * 0.016, 0.37], { r: FLAT, e: 0.004 })),
    ...[[0.42, 0.42], [0.98, 0.42], [0.42, -0.02], [0.98, -0.02]].map(([x, z]) => grp([box([0.07, 0.03, 0.07, 0.005], 'e0cfa6', [0, 0.03, 0]), cyl([0.024, 0.028, 0.2, 0.004], 'd2bf93', [0, 0.14, 0]), box([0.065, 0.025, 0.065, 0.005], 'e0cfa6', [0, 0.25, 0])], [x, 0, z - 0.12])),
    door([-0.3, 0, -0.02], 0), door([0.15, 0, -0.2], 90), door([1.05, 0, 0.1], 90), door([0.32, 0, 0.42], 0), door([-0.95, 0, -0.1], 0), door([0.0, 0, -0.72], 0),
  ], [-0.02, 0, 0.12])], { view: [-0.55, 0.75] });
}
{ // The Town: timbered houses open to view, the red-roofed clock tower standing over them, one house still closed under slate.
  const inn = { floor: ['5a3a24', '6b452b', '4d311f', '77502f', '63402a'], wall: '6d4527', out: '7a4b2a', top: 'b98652', lit: 'ffc861' };
  const hall = (x, z, n, m, o = {}) => room(x, z, n, m, 0, { ...inn, seed: 9 + Math.round((x + 3) * 13 + (z + 3) * 5), h: 0.16, outer: beams, ...o });
  /** Timber and plaster on an outer wall facing +z. */
  const beams = (l, h, plaster = 'c79a63') => [cut(four(l - 0.02, h - 0.03), 0.006, plaster, [0, h / 2, 0.003], { e: 0, f: 'matte' }), ...[0.012, h - 0.014, h * 0.5].map((y) => box([l, 0.018, 0.012, 0.002], '3f2716', [0, y, 0.006])), ...many(Math.round(l / 0.13) + 1, (i, n = Math.round(l / 0.13)) => box([0.016, h, 0.012, 0.002], '3f2716', [-l / 2 + 0.008 + (i * (l - 0.016)) / n, h / 2, 0.007])), ...many(Math.round(l / 0.13), (i, n = Math.round(l / 0.13)) => (i % 2 ? [cut([...arcOf(0.026, 0, 180, 5), [-0.026, -0.04], [0.026, -0.04]], 0.008, 'ffd070', [-l / 2 + ((i + 0.5) * l) / n, h * 0.72, 0.008], { e: 0, f: 'glow' })] : [box([0.012, h * 0.52, 0.01, 0.002], '3f2716', [-l / 2 + ((i + 0.5) * l) / n, h * 0.26, 0.007], { r: [0, 0, 40] })]))];
  /** Rows of roof tiles over w by d. */
  const tiles = (w, d, y, cols, seed) => { const q = chance(seed), n = Math.round(w / 0.075), m = Math.round(d / 0.075); return many(n, (i) => many(m, (k) => cut(four(w / n - 0.005, d / m - 0.005), 0.01, cols[Math.floor(q() * cols.length)], [-w / 2 + ((i + 0.5) * w) / n, y, -d / 2 + ((k + 0.5) * d) / m], PLAIN))); };
  const around = (w, d, h, f) => [[0, 0, d / 2, w], [180, 0, -d / 2, w], [90, w / 2, 0, d], [-90, -w / 2, 0, d]].flatMap(([a, x, z, l]) => grp(f(l, h), [x, 0, z], [0, a, 0]));
  const tower = [
    box([0.58, 0.42, 0.52, 0.006], '7a4b2a', [0, 0.21, 0]), around(0.582, 0.522, 0.42, (l, h) => beams(l, h, 'b5552f')), box([0.6, 0.02, 0.54, 0.004], '4b2a1a', [0, 0.43, 0]), tiles(0.59, 0.53, 0.445, ['b8482c', 'a53d25', 'c75a37', '94341f'], 7),
    box([0.26, 0.3, 0.26, 0.005], 'a8502f', [0.06, 0.59, 0]), around(0.262, 0.262, 0.3, (l, h) => [cut(roundOf(0.07, 0.07, 22), 0.012, '3c2417', [0, h * 0.6, 0.004], { e: 0.002 }), cut(roundOf(0.056, 0.056, 22), 0.014, 'ffe2a0', [0, h * 0.6, 0.006], { e: 0.002, f: 'glow' }), box([0.006, 0.045, 0.006, 0.001], '2a1a12', [0, h * 0.6 + 0.02, 0.016]), box([0.034, 0.006, 0.006, 0.001], '2a1a12', [0.014, h * 0.6, 0.016]), box([l, 0.02, 0.012, 0.002], '3f2716', [0, 0.05, 0.005]), ...[-1, 1].map((k) => box([0.02, h, 0.012, 0.002], '3f2716', [k * (l / 2 - 0.01), h / 2, 0.005]))]).map((q) => ({ ...q, at: [q.at[0] + 0.06, q.at[1] + 0.44, q.at[2]] })),
    // Its roof: four slopes.
    ...[0, 90, 180, 270].flatMap((a) => grp([cut([[-0.17, 0], [0.17, 0], [0, 0.225]], 0.012, a % 180 ? 'a53d25' : 'c0502f', [0, 0, 0], { e: 0, r: [-49, 0, 0] }), ...[0.05, 0.1, 0.15].map((v) => grp([box([0.33 * (1 - v / 0.225), 0.006, 0.01, 0.001], '7c2a18', [0, v, 0.006])], [0, 0, 0], [-49, 0, 0]))], [0.06 + 0.168 * sin(a * RAD), 0.74, 0.168 * cos(a * RAD)], [0, a, 0])), cyl([0.003, 0.012, 0.1, 0.002], 'd9b45a', [0.06, 0.93, 0], { f: 'metal' }),
  ];
  const slate = [box([0.7, 0.26, 0.5, 0.006], '6c7178', [0, 0.13, 0]), around(0.702, 0.502, 0.26, (l, h) => [...many(3, (k) => many(Math.round(l / 0.13), (i, n = Math.round(l / 0.13)) => cut(four(l / n - 0.008, h / 3 - 0.01), 0.008, ['868b92', '767b83', '949aa1', '6a6f77'][(i * 3 + k * 5) % 4], [-l / 2 + ((i + 0.5) * l) / n, ((k + 0.5) * h) / 3, 0.003], { e: 0 }))), cut([...arcOf(0.03, 0, 180, 5), [-0.03, -0.05], [0.03, -0.05]], 0.012, 'ffd070', [0.1, h * 0.55, 0.006], { e: 0, f: 'glow' })]), tiles(0.71, 0.51, 0.27, ['4f6f8c', '5f84a4', '44607a', '6f93b0'], 13), box([0.72, 0.02, 0.03, 0.004], '9fb8cc', [0, 0.28, 0])];
  add('gf9tfd003', [grp([
    hall(-0.95, -0.2, 9, 8, { h: 0.18 }), hall(-1.45, -0.62, 5, 4), hall(-0.95, -0.62, 4, 4), hall(-0.05, 0.1, 6, 5), hall(-0.05, 0.6, 6, 3, { floor: ['7a2f26', '8c3a2c', '6b2720', '9a4a34'] }), hall(0.55, 0.1, 5, 8), hall(-1.35, 0.3, 4, 3, { out: '5d6a3a', wall: '7a5a38' }),
    grp(tower, [0.36, 0, -0.32], [0, 0, 0]), grp(slate, [-0.24, 0, -0.62], [0, 0, 0]),
    // The hearth, rugs, tables, beds and a bar.
    box([0.16, 0.16, 0.06, 0.006], '8b8d91', [-1.15, 0.09, 0.35]), cut([...arcOf(0.045, 0, 180, 6), [-0.045, -0.05], [0.045, -0.05]], 0.012, 'ff8a2a', [-1.15, 0.07, 0.382], { e: 0, f: 'glow' }),
    ...[[-0.72, 0.1], [-0.4, 0.3], [-0.72, 0.42]].flatMap(([x, z]) => [cyl([0.075, 0.075, 0.016, 0.004], 'b07a45', [x, 0.09, z]), cyl([0.018, 0.024, 0.08, 0.004], '6b452b', [x, 0.05, z]), ...[0, 90, 180, 270].map((a) => cyl([0.024, 0.024, 0.045, 0.004], '8a5a34', [x + 0.115 * cos(a * RAD), 0.035, z + 0.115 * sin(a * RAD)]))]),
    box([0.36, 0.09, 0.05, 0.005], '9a6638', [-0.34, 0.06, -0.06]), box([0.38, 0.012, 0.07, 0.003], 'd0a06a', [-0.34, 0.11, -0.06]), ...[[0.7, 0.28], [0.7, 0.62]].flatMap(([x, z]) => [box([0.14, 0.05, 0.22, 0.006], '6b452b', [x, 0.04, z]), box([0.13, 0.03, 0.16, 0.008], 'b8403a', [x, 0.075, z + 0.03], { f: 'soft' }), box([0.11, 0.03, 0.05, 0.01], 'f0e8d8', [x, 0.078, z - 0.078], { f: 'soft' })]), cut(rr(0.3, 0.2, 0.02), 0.006, 'c03a35', [0.24, 0.02, 0.34], { r: FLAT, e: 0 }), cut(rr(0.24, 0.14, 0.015), 0.006, 'e3b45c', [0.24, 0.023, 0.34], { r: FLAT, e: 0 }), cut(rr(0.2, 0.1, 0.01), 0.006, 'a02a28', [0.24, 0.026, 0.34], { r: FLAT, e: 0 }),
    door([-0.05, 0, 0.4], 90), door([-0.55, 0, -0.2], 0), door([-1.2, 0, -0.21], 0), door([0.55, 0, 0.36], 90), door([0.25, 0, 0.6], 0), door([-0.95, 0, 0.46], 90),
  ], [0.18, 0, -0.05])], { view: [-0.45, 0.68] });
}
{ // City Sewers: two round basins and a stepped passage behind walls of stone, green water, plank bridges; the violet box behind.
  const q = chance(71), stone = ['8b8f8e', '7a7e7e', '9a9e9b', '6e7272'], cap_ = ['b9bcb6', 'a8aba6', 'c6c8c1'];
  const arc = (x, z, r, a, b, n) => Array.from({ length: n + 1 }, (_, i) => { const t = (a + ((b - a) * i) / n) * RAD; return [x + r * cos(t), z + r * sin(t)]; });
  const line = [[-1.25, -0.02], [-0.75, -0.02], ...arc(-0.3, 0.32, 0.45, 215, 262, 5), [0.02, -0.12], [0.02, -0.42], [0.26, -0.42], [0.26, -0.62], [0.72, -0.62], [0.72, -0.36], [0.86, -0.36], ...arc(0.62, 0.16, 0.5, -48, 128, 16), ...arc(-0.3, 0.32, 0.45, 18, 150, 13), [-0.86, 0.34], [-1.25, 0.34]];
  const wall = line.flatMap(([x, z], i) => { const [a, b] = line[(i + 1) % line.length], L = Math.hypot(a - x, b - z), n = Math.max(1, Math.round(L / 0.1)), t = Math.atan2(b - z, a - x) / RAD; if (i === line.length - 1) return []; return many(n, (k) => { const [px, pz] = [x + ((a - x) * (k + 0.5)) / n, z + ((b - z) * (k + 0.5)) / n]; return grp([...[0, 1, 2].map((y) => cut(four(L / n - 0.006, 0.072), 0.07 + q() * 0.01, stone[Math.floor(q() * 4)], [y % 2 ? 0.004 : 0, 0.04 + y * 0.078, 0], { e: 0.004, f: 'matte' })), cut(four(L / n - 0.003, 0.03), 0.095, cap_[Math.floor(q() * 3)], [0, 0.25, 0], { e: 0.005, f: 'matte' })], [px, 0, pz], [0, -t, 0]); }); });
  const flat = line.map(([x, z]) => [x, -z]), inside = ([x, y]) => flat.reduce((r, p, i) => { const o = flat[(i + 1) % flat.length]; return p[1] > y !== o[1] > y && x < ((o[0] - p[0]) * (y - p[1])) / (o[1] - p[1]) + p[0] ? !r : r; }, false);
  const pool = (pts, y) => cut(pts, 0.01, '5d7a3a', [0, y, 0], { ...PLAIN, f: 'gloss' });
  const wet = [ngon(20, 0.24).map(([a, b]) => [a - 0.32, b * 0.9 - 0.34]), ngon(20, 0.27).map(([a, b]) => [a + 0.64, b * 0.9 - 0.2]), [[-1.2, -0.09], [-0.5, -0.09], [-0.5, -0.26], [-1.2, -0.26]], [[0.38, 0.55], [0.56, 0.55], [0.56, -0.1], [0.38, -0.1]]];
  const dry = (p) => wet.every((l) => !l.reduce((r, a, i) => { const o = l[(i + 1) % l.length]; return a[1] > p[1] !== o[1] > p[1] && p[0] < ((o[0] - a[0]) * (p[1] - a[1])) / (o[1] - a[1]) + a[0] ? !r : r; }, false));
  const cobbles = many(26, (i) => many(14, (k) => { const p = [-1.25 + i * 0.097 + (k % 2) * 0.048, 0.6 - k * 0.095]; return inside(p) && inside([p[0] + 0.06, p[1]]) && inside([p[0] - 0.06, p[1]]) && inside([p[0], p[1] + 0.05]) && inside([p[0], p[1] - 0.05]) && dry(p) ? [cut(at2(patch(0.05, q, 7), 0, 0), 0.02, ['7d8468', '6c7459', '8b9176', '747a66'][Math.floor(q() * 4)], [p[0], 0.028, -p[1]], { r: FLAT, e: 0.003, f: 'matte' })] : []; }));
  const planks = (x, z, n, long, yaw) => grp([...many(n, (i) => box([long, 0.014, 0.045, 0.003], ['8a5d38', '7a5030', '9b6c43'][i % 3], [(i % 2) * 0.01, 0.075, (i - (n - 1) / 2) * 0.05], { f: 'matte' })), ...[-1, 1].map((k) => box([0.03, 0.03, n * 0.05, 0.004], '5c3b22', [k * long * 0.38, 0.055, 0]))], [x, 0, z], [0, yaw, 0]);
  const torch = (x, z, yaw) => grp([box([0.012, 0.06, 0.012, 0.002], '3c2a1c', [0, 0.17, 0.06], { r: [24, 0, 0] }), blob([0.016, 0.026, 0.016], 'ff9a3a', [0, 0.215, 0.078], { f: 'glow' })], [x, 0, z], [0, yaw, 0]);
  const b = boxed(1.5, 1.32, 0.26, '34333c', { edge: '9a86d8' });
  b.on([[-0.8, 0.98], [-0.55, 0.98], [-0.5, 1.1], [-0.32, 1.1], [-0.28, 1.02], [0.36, 1.02], [0.4, 1.12], [0.54, 1.12], [0.6, 1.0], [0.8, 1.0], [0.8, 1.4], [-0.8, 1.4]], '5b3fb0', 2, 'satin'); b.on([[-0.8, -0.1], [0.8, -0.1], [0.8, 0.3], [0.6, 0.27], [0.5, 0.18], [0.1, 0.16], [0, 0.12], [-0.4, 0.12], [-0.5, 0.05], [-0.8, 0.05]], '5b3fb0', 2, 'satin');
  for (let i = 1; i < 11; i++) b.rect(-0.75 + i * 0.136, 0.6, 0.004, 0.9, '4c4a57', 1); for (let i = 1; i < 7; i++) b.rect(0, 0.2 + i * 0.125, 1.5, 0.004, '4c4a57', 1);
  // On its front the same walls, small, in relief.
  const small = (o, c, k, f) => b.on(o.map(([x, y]) => [x * 0.5, y * 0.5 + 0.6]), c, k, f);
  small(flat.map(([x, y]) => [x * 1.09, y * 1.09]), 'b9bcb6', 3); small(flat.map(([x, y]) => [x * 1.04, y * 1.04]), '6e7272', 4); small(flat.map(([x, y]) => [x * 0.98, y * 0.96]), '747a5e', 5); for (const l of [[[-1.18, -0.08], [-0.42, -0.08], [-0.42, -0.5], [-0.24, -0.5], [-0.24, -0.02], [-0.3, 0.06], [-0.55, 0.02], [-1.18, -0.02]], [[0.4, 0.52], [0.58, 0.52], [0.58, -0.06], [0.9, -0.06], [0.9, -0.24], [0.4, -0.24]]]) small(l, '4f6a34', 6, 'gloss'); for (const [x, y, a] of [[-0.33, -0.3, 0], [0.49, 0.2, 0], [0.74, -0.15, 90], [-0.8, -0.05, 90]]) for (let i = -1; i < 2; i++) small(at2(four(0.3, 0.05), x, y, 1, a).map(([u, v]) => (a ? [u + i * 0.065, v] : [u, v + i * 0.065])), ['8a5d38', '9b6c43', '7a5030'][i + 1], 7);
  b.put([box([1.5, 0.012, 0.262, 0.003], '6d50c4', [0, 1.32, -0.13]), ...[-1, 1].map((k) => box([0.006, 0.36, 0.24, 0.002], '5b3fb0', [k * 0.751, 1.12, -0.13]))]);
  b.back(cut(flat.map(([x, y]) => [x * 0.5, y * 0.5 - 0.02]), 0.012, 'b9bcb6', [0, 0, 0], { e: 0.002 }), cut(flat.map(([x, y]) => [x * 0.465 - 0.004, y * 0.44 - 0.02]), 0.018, '5b3fb0', [0, 0, 0], { e: 0.002 }));
  add('wzk16536', [grp([cut(flat, 0.02, '4c5140', [0, 0.01, 0], PLAIN), ...wet.map((l) => pool(l, 0.028)), cobbles, wall, planks(-0.32, 0.3, 4, 0.62, 28), planks(0.64, 0.24, 5, 0.66, -18), planks(0.47, -0.3, 3, 0.4, 0), planks(-0.86, 0.17, 3, 0.36, 90), ...[[-1.0, 0.0, 0], [0.12, -0.38, 0], [0.98, -0.2, -40], [-0.42, -0.1, 0], [0.5, -0.58, 0]].map((t) => torch(...t)),
    // A round grating where the water comes in.
    grp([ring([0.1, 0.014], '9aa0a0', [0, 0, 0], { f: 'metal' }), ...[-0.05, 0, 0.05].map((x) => box([0.01, 0.19 - Math.abs(x), 0.01, 0.002], '9aa0a0', [x, 0, 0], { f: 'metal' }))], [-1.24, 0.12, 0.16], [0, 90, 0])], [0.05, 0, 0.42], [0, 0, 0], 1.08), grp(b.parts, [0.1, 0, -0.62])], { view: [-0.42, 0.55] });
}

/* ======================================================================= boxed games */
/** A six-sided track tile lying at [x, z]: its colour, the line across it (straight, bent or forked), a town or a city. */
const railTile = (r, c, kind, at, turnBy = 0, y = 0) => {
  const R = r * 0.866, ink = '26241f', flat = (p, col, k, h = 0.006) => cut(p, h, col, [0, 0.026 + k * 0.003, 0], { r: FLAT, e: 0, f: 'matte' });
  const run = { straight: () => [four(R * 2, r * 0.13)], bend: () => [arcOf(r * 1.5 + r * 0.065, 150, 210, 10).concat(arcOf(r * 1.5 - r * 0.065, 210, 150, 10)).map(([a, b]) => [a + R * 2, b])], fork: () => [four(R * 2, r * 0.13), at2(four(R, r * 0.13), R / 4, R * 0.433, 1, 60)] }[kind[0]];
  return grp([cut(ngon(6, r, 30), 0.024, mix(c, '000000', 0.25), [0, 0.012, 0], { r: FLAT, e: 0.004, f: 'matte' }), cut(ngon(6, r * 0.95, 30), 0.006, c, [0, 0.024, 0], { r: FLAT, e: 0, f: 'matte' }), ...run().map((p) => flat(p, ink, 1)), ...(kind[1] === 'city' ? [flat(roundOf(r * 0.36, r * 0.36, 24), ink, 2), flat(roundOf(r * 0.29, r * 0.29, 24), 'f4efe2', 3)] : kind[1] === 'pair' ? [flat(rr(r * 1.0, r * 0.56, r * 0.2), ink, 2), ...[-1, 1].map((k) => cut(roundOf(r * 0.2, r * 0.2, 20), 0.006, 'f4efe2', [k * r * 0.23, 0.035, 0], { r: FLAT, e: 0 }))] : kind[1] === 'town' ? [flat(four(r * 0.12, r * 0.5), ink, 2)] : [])], [at[0], y, at[1]], [0, turnBy, 0]);
};
/** Several of them laid edge to edge, by columns and rows. */
const railMap = (r, list, at, yaw = 0) => grp(list.map(([i, k, c, kind, a]) => railTile(r, c, kind, [(i + (k % 2) * 0.5) * r * 1.732, k * r * 1.5], a)), at, [0, yaw, 0]);
/** Share papers: a coloured band, plain lines and a round seal. */
const share = (c, at, yaw = 0) => lay(card('f4eedd', [cut(four(0.38, 0.11), 0.006, c, [0, 0.22, 0], { e: 0 }), cut(roundOf(0.06, 0.06, 20), 0.008, c, [-0.1, -0.16, 0], { e: 0 }), ...[0.09, 0.03, -0.03].map((y) => cut(four(0.3, 0.014), 0.006, 'b9ad92', [0, y, 0], { e: 0 }))], { back: c }), at, yaw, 0.62);
const money = (c, n, at, yaw = 0) => grp(many(n, (i) => [box([0.44, 0.008, 0.22, 0.002], i % 2 ? c : mix(c, 'ffffff', 0.35), [(i % 3) * 0.006, 0.005 + i * 0.008, (i % 2) * 0.006])]).concat([cut(rr(0.39, 0.17, 0.01), 0.005, mix(c, 'ffffff', 0.5), [0, n * 0.008 + 0.004, 0], { r: FLAT, e: 0, h: [rr(0.36, 0.14, 0.01).reverse()] }), cut(roundOf(0.045, 0.045, 18), 0.005, mix(c, '000000', 0.25), [0, n * 0.008 + 0.004, 0], { r: FLAT, e: 0 })]), at, [0, yaw, 0]);
const cube = (s, c, at, yaw = 0) => box([s, s, s, 0.008], c, [at[0], at[1] + s / 2, at[2]], { r: [0, yaw, 0] });

{ // Sol: a black box, on it a dark sun ringed by glowing towers; in front the sun's own board and the five worlds' pieces.
  const b = boxed(1.7, 1.2, 0.3, '232126', { edge: '7a5a48' }), q = chance(77), cx = 0, cy = 0.6;
  b.disc(cx, cy, 0.5, '2c1a16', 1); b.disc(cx, cy, 0.45, '1a1517', 2);
  for (let i = 0; i < 74; i++) { const a = i * 4.865 + q() * 3, r = 0.345 + q() * 0.05, l = [0.05, 0.08, 0.12, 0.2][Math.floor(q() * q() * 4)] + q() * 0.02, w = 0.014 + q() * 0.034, hot = q(); b.on(at2(at2(four(l, w), r + l * 0.3, 0), cx, cy, 1, a), hot > 0.62 ? 'fff0c4' : hot > 0.3 ? 'ffb052' : 'f06a20', 3 + (i % 3), 'glow'); }
  for (let i = 0; i < 36; i++) { const a = i * 10 + q() * 6; b.on(at2(at2(four(0.03 + q() * 0.04, 0.008), 0.3 + q() * 0.2, 0), cx, cy, 1, a + (i % 2) * 90 * 0), 'd8501a', 3, 'glow'); }
  const rays = Array.from({ length: 48 }, (_, i) => polar(i % 2 ? 0.62 : 0.72 + (i % 3) * 0.035, i * 7.5));
  const board = [cut(rr(1.62, 1.62, 0.02), 0.022, '2b1814', [0, 0.011, 0], { r: FLAT, e: 0.003 }), ...[[rays, 'c23c14'], [Array.from({ length: 48 }, (_, i) => polar(i % 2 ? 0.56 : 0.65, i * 7.5 + 3)), 'ee6a1c'], [roundOf(0.55, 0.55, 48), 'f8942c'], [roundOf(0.42, 0.42, 44), 'ffb845'], [roundOf(0.29, 0.29, 36), 'ffd873'], [roundOf(0.15, 0.15, 28), 'fff0b8']].map(([p, c], i) => cut(p, 0.006, c, [0, 0.023 + i * 0.004, 0], { r: FLAT, e: 0, f: i > 1 ? 'glow' : 'matte' })),
    ...[0.42, 0.29, 0.55].map((r) => cut(roundOf(r + 0.006, r + 0.006, 48), 0.006, 'fff6dc', [0, 0.046, 0], { r: FLAT, e: 0, h: [roundOf(r - 0.006, r - 0.006, 48).reverse()] })), ...many(13, (i) => cut(at2(four(0.13, 0.008), 0.485, 0, 1, 0).map(([x, y]) => at2([[x, y]], 0, 0, 1, i * 27.7)[0]), 0.006, 'fff6dc', [0, 0.046, 0], { r: FLAT, e: 0 })), ...many(8, (i) => cut(at2([[0.29, -0.004], [0.42, -0.004], [0.42, 0.004], [0.29, 0.004]], 0, 0, 1, i * 45 + 10), 0.006, 'fff6dc', [0, 0.046, 0], { r: FLAT, e: 0 }))];
  /** One world's pieces: a mothership, gates, a tower and divers. */
  const world = ['f0eee8', '35a6e0', '8a4fd0', '4c4f5a', '7ccf3c'], ship = (c, at, yaw) => grp([cut([[-0.09, -0.05], [0.09, -0.05], [0.05, 0.03], [0, 0.11], [-0.05, 0.03]], 0.05, c, [0, 0.03, 0], { r: FLAT, e: 0.01, f: 'satin' }), cap([0.018, 0.06], mix(c, 'ffffff', 0.35), [0, 0.065, 0], { r: FACE })], at, [0, yaw, 0]);
  const gate = (c, at, yaw) => grp([cut([...arcOf(0.075, 0, 180, 10), ...arcOf(0.045, 180, 0, 10)], 0.045, c, [0, 0, 0], { e: 0.006, f: 'satin' })], at, [0, yaw, 0]), spire = (c, at) => grp([turn([[0, 0], [0.05, 0], [0.05, 0.02], [0.026, 0.05], [0.018, 0.15], [0.032, 0.17], [0, 0.21]], c, [0, 0, 0], { f: 'satin' })], at);
  b.back(...many(40, (i) => cut(at2(at2(four([0.05, 0.1, 0.07, 0.15][i % 4], 0.026), 0.3, 0), 0, 0, 1, i * 9), 0.01, ['fff0c4', 'ffb052', 'f06a20'][i % 3], [0, 0, 0], { e: 0, f: 'glow' })), ...[0.2, 0.12].map((r) => cut(roundOf(r, r, 32), 0.008, 'c65a20', [0, 0, 0], { e: 0, h: [roundOf(r - 0.008, r - 0.008, 32).reverse()] })));
  game('elabsol001', b, [
    grp(board, [0.22, 0, 0.55], [0, 12, 0]), ...world.flatMap((c, i) => { const [x, z] = polar(0.485, i * 72 + 24); return [ship(c, [0.22 + x, 0.045, 0.55 + z], 90 - i * 72), gate(c, [0.22 + 0.36 * cos((i * 72 + 50) * RAD), 0.045, 0.55 + 0.36 * sin((i * 72 + 50) * RAD)], 40 - i * 72)]; }), spire(world[1], [0.4, 0.045, 0.5]), spire(world[4], [0.12, 0.045, 0.75]),
    ...world.flatMap((c, i) => [spire(c, [-1.02 + (i % 2) * 0.12, 0, 0.02 + i * 0.24]), cube(0.055, c, [-0.86 + (i % 2) * 0.1, 0, 0.08 + i * 0.24], i * 20), cube(0.055, c, [-0.78 + (i % 2) * 0.08, 0, 0.0 + i * 0.24], 40 + i * 20)]),
  ], { at: [0, 0, -0.52], view: [-0.36, 0.42] });
}
/** A struck silver coin standing or lying: rim, beads, rings, and a plain eight-leaved rose in the middle. */
const silver = (r, t, c = 'c3c7cf') => [
  cyl([r, r, t, t * 0.3], c, [0, 0, 0], { r: FACE, f: 'metal' }), ...[0.97, 0.72, 0.46].map((k) => ring([r * k, r * 0.022], 'dfe2e8', [0, 0, t / 2], { f: 'metal' })), ...many(44, (i) => { const [x, y] = polar(r * 0.9, (i * 360) / 44); return cut(ngon(6, r * 0.027), 0.014, 'e6e9ee', [x, y, t / 2], { e: 0.003, f: 'metal' }); }),
  ...many(14, (i) => cut(at2([[r * 0.53, -r * 0.03], [r * 0.66, -r * 0.045], [r * 0.66, r * 0.045], [r * 0.53, r * 0.03]], 0, 0, 1, (i * 360) / 14), 0.014, i % 2 ? 'e2e5ea' : 'a4a9b4', [0, 0, t / 2], { e: 0.003, f: 'metal' })), ...many(8, (i) => cut(at2([[r * 0.08, 0], [r * 0.22, -r * 0.085], [r * 0.38, 0], [r * 0.22, r * 0.085]], 0, 0, 1, i * 45), 0.018, i % 2 ? 'eef0f4' : 'b4b9c3', [0, 0, t / 2 + 0.002], { e: 0.005, f: 'metal' })), cyl([r * 0.09, r * 0.09, 0.02, 0.005], 'eef0f4', [0, 0, t / 2 + 0.004], { r: FACE, f: 'metal' }),
];
{ // Kutna Hora: black, a town cut faintly into it, the great silver coin; in front the mine, the town's houses and stacks of silver.
  const b = boxed(1.28, 1.28, 0.3, '26272c', { edge: '80848f' }), q = chance(19);
  const roofs = (y, k, c, n, amp) => { for (let i = 0; i < n; i++) { const x = -0.62 + (i * 1.24) / (n - 1), w = 0.08 + q() * 0.06, h = amp * (0.5 + q() * 0.6); b.on([[x - w / 2, y - 0.4], [x + w / 2, y - 0.4], [x + w / 2, y + h * 0.6], [x, y + h * 1.25], [x - w / 2, y + h * 0.6]], c, k); if (i % 2) b.rect(x, y + h * 0.3, 0.02, 0.03, mix(c, 'ffffff', 0.3), k + 0.5); } };
  roofs(0.86, 1, '3a3c44', 9, 0.16); roofs(0.62, 2, '33353c', 10, 0.17); roofs(0.36, 3, '3d3f48', 9, 0.16); roofs(0.1, 4, '34363e', 8, 0.16);
  for (const [x, h] of [[-0.46, 1.16], [0.4, 1.2]]) b.on([[x - 0.05, 0.6], [x + 0.05, 0.6], [x + 0.05, h - 0.18], [x, h], [x - 0.05, h - 0.18]], '464954', 2);
  b.put(grp(silver(0.36, 0.05), [0.02, 0.6, 0.055]));
  const house = (c, roof, at, yaw, k = 1) => grp([box([0.13, 0.12, 0.13, 0.006], c, [0, 0.06, 0]), cut([[-0.08, 0], [0.08, 0], [0, 0.085]], 0.14, roof, [0, 0.118, 0], { e: 0.005 }), box([0.03, 0.045, 0.006, 0.002], mix(c, '000000', 0.5), [0.02, 0.026, 0.066])], at, [0, yaw, 0], k);
  const plot = (x, z, c) => [box([0.26, 0.022, 0.26, 0.005], c, [x, 0.011, z], { f: 'matte' }), box([0.23, 0.006, 0.23, 0.002], mix(c, 'ffffff', 0.22), [x, 0.023, z], { f: 'matte' })];
  const heap = (n, x, z, r = 0.085) => many(n, (i) => cyl([r, r, 0.024, 0.006], i % 2 ? 'b4b9c3' : 'd3d7de', [x + sin(i * 2.1) * 0.006, 0.012 + i * 0.025, z + cos(i * 1.7) * 0.006], { f: 'metal' }));
  b.back(...silver(0.2, 0.03), ...[[-0.38, 'e6d9bd', 'b04a30'], [0.38, '5f86b0', '56606e']].map(([x, c, r]) => [cut(four(0.2, 0.2), 0.02, c, [x, -0.06, 0], { e: 0.004 }), cut([[-0.13, 0], [0.13, 0], [0, 0.14]], 0.024, r, [x, 0.04, 0], { e: 0.004 }), cut(four(0.05, 0.08), 0.026, '2b2c31', [x, -0.12, 0], { e: 0.002 })]));
  game('cge00070', b, [
    ...many(12, (i) => plot(-0.12 + (i % 4) * 0.27, 0.28 + Math.floor(i / 4) * 0.27, ['7d8a4e', 'a5764a', '8a8d92', '9a5a3e', 'b39a62', '6f7f58'][(i * 5) % 6])), house('e6d9bd', 'b04a30', [-0.12, 0.026, 0.28], 0), house('d3b98c', '8e3c28', [0.42, 0.026, 0.28], 90), house('5f86b0', '3b4a66', [0.15, 0.026, 0.55], 0), house('c9574a', '6e2c26', [0.69, 0.026, 0.55], 90), house('e0b752', '8a5a24', [-0.12, 0.026, 0.82], 90), house('6ea065', '3f5c3a', [0.42, 0.026, 0.82], 0),
    // The cathedral, tall and pale, on its own plot.
    grp([box([0.17, 0.19, 0.12, 0.006], 'd8d2c2', [0, 0.095, 0]), cut([[-0.07, 0], [0.07, 0], [0, 0.11]], 0.18, '56606e', [0, 0.188, 0], { r: [0, 90, 0], e: 0.004 }), ...[-0.07, 0.07].flatMap((x) => [box([0.045, 0.28, 0.045, 0.004], 'e6e1d3', [x, 0.14, 0.05]), cyl([0.002, 0.03, 0.13, 0.002], '56606e', [x, 0.345, 0.05])]), cut([...arcOf(0.02, 0, 180, 5), [-0.02, -0.05], [0.02, -0.05]], 0.01, '4a5a78', [0, 0.1, 0.061], { e: 0 })], [0.69, 0.026, 0.82], [0, -20, 0]),
    heap(7, -0.5, 0.34), heap(4, -0.68, 0.5), heap(10, -0.72, 0.24), heap(2, -0.46, 0.6), grp(silver(0.15, 0.03), [-0.62, 0.016, 0.84], FLAT), ...[[-0.36, 0.76, 'b04a30'], [-0.4, 0.92, '5f86b0'], [-0.3, 0.98, 'e0b752']].map(([x, z, c], i) => cube(0.075, c, [x, 0, z], i * 25)),
  ], { at: [0, 0, -0.34], view: [-0.38, 0.36] });
}
{ // Pulsar 2849: white to violet space, a dark rose star in a bright halo, long arcs, ships; in front pulsars with their rings, dice, and ships of three sides.
  const b = boxed(1.34, 1.34, 0.3, 'd9dcf0', { edge: 'ffffff' });
  b.sky(['5d5a9c', '7d7cc0', 'a3a8dc', 'c3cdf0', 'e4ecfb', 'dbe4f8', 'aab6e0', '7682bd', '4d568f'], 1.34, 0);
  const q = chance(37); for (let i = 0; i < 16; i++) b.on(at2(patch(0.1 + q() * 0.14, q, 11, 0.5), (q() - 0.5) * 1.4, q() * 1.34, 1, 30), ['c9b3e6', 'f2f5ff', '9f8fd0', 'dfe9ff'][i % 4], 1); b.stars(60, 9, 2);
  b.disc(0, 0.7, 0.42, 'e9effe', 2, 'glow'); b.disc(0, 0.7, 0.35, 'ffffff', 3, 'glow'); b.disc(0, 0.7, 0.285, 'dcb4dc', 4);
  // The star itself: a ball, dark rose above and paling below, wisps across it.
  ['5f1a4a', '7a2459', '94316b', 'ad4680', 'c56498', 'd98ab2', 'eab4cc', 'f7dce6'].forEach((c, i, l) => { const [hi, lo] = [1 - (i * 2) / l.length, 1 - ((i + 1) * 2) / l.length].map((v) => (Math.asin(v) / RAD)); b.on([...arcOf(0.25, lo, hi, 5), ...arcOf(0.25, 180 - hi, 180 - lo, 5)].map(([x, y]) => at2([[x, y]], 0, 0.7, 1, 16)[0]), c, 5, 'satin'); });
  for (const [y, w, c] of [[0.1, 0.3, '8f2f68'], [0.03, 0.36, 'c9709f'], [-0.05, 0.3, 'e6a6c4'], [0.16, 0.2, 'a23f78']]) b.on(at2([[-w / 2, 0], [-w * 0.1, -0.012], [w / 2, 0.004], [w * 0.1, 0.016]], 0, 0.7 + y, 1, 16), c, 6);
  for (const [r, x, y, a, e, w, c] of [[0.78, -0.22, 0.62, -58, 62, 0.034, '4a4a72'], [0.8, -0.22, 0.62, -58, 62, 0.01, 'f4f6ff'], [0.7, 0.2, 0.7, 120, 236, 0.016, 'eef1ff'], [0.52, 0, 0.7, 20, 330, 0.008, 'ffffff']]) b.on(band(r - w, r, a, e, 30).map(([u, v]) => [u + x, v + y]), c, 8);
  /** A ship for the box: a truss with panels. */
  const craft = (at, yaw, k, c = '3a3c52') => grp([box([0.3, 0.05, 0.05, 0.01], c, [0, 0, 0], { f: 'metal' }), ...[-0.09, 0, 0.09].flatMap((x) => [box([0.05, 0.19, 0.014, 0.004], '7f88b8', [x, 0, 0], { f: 'metal' }), box([0.036, 0.17, 0.018, 0.003], '333d74', [x, 0, 0], { f: 'gloss' })]), cyl([0.035, 0.045, 0.06, 0.008], 'c9cede', [0.17, 0, 0], { r: [0, 0, 90], f: 'metal' }), blob([0.018, 0.018, 0.018], 'ff9a5a', [-0.16, 0, 0], { f: 'glow' })], at, [0, 0, yaw], k);
  b.put(craft([0.16, 0.22, 0.09], 35, 1.1), craft([-0.42, 1.1, 0.08], -28, 0.7), craft([0.42, 1.12, 0.08], 14, 0.5));
  const pulsar = (x, z, c, ringC, k = 1) => grp([cyl([0.21, 0.21, 0.02, 0.005], '2a2d52', [0, 0.01, 0]), cyl([0.19, 0.19, 0.006, 0.002], '4a4f8c', [0, 0.022, 0]), blob([0.075, 0.075, 0.075], c, [0, 0.12, 0], { f: 'glow' }), ring([0.125, 0.014], ringC, [0, 0.12, 0], { r: [70, 0, 18], f: 'metal' }), ring([0.16, 0.009], 'e4e8f4', [0, 0.12, 0], { r: [106, 14, 0], f: 'metal' }), cyl([0.004, 0.016, 0.16, 0.002], c, [0, 0.25, 0], { f: 'glow' }), cyl([0.016, 0.004, 0.08, 0.002], c, [0, 0.05, 0], { f: 'glow' })], [x, 0, z], [0, 0, 0], k);
  const rocket = (c, at, yaw) => grp([turn([[0, 0], [0.028, 0], [0.034, 0.05], [0.026, 0.13], [0, 0.18]], c, [0, 0.02, 0], { f: 'satin' }), ...[0, 120, 240].map((a) => grp([cut([[0.02, 0], [0.07, 0], [0.03, 0.07]], 0.014, mix(c, '000000', 0.2), [0, 0.0, 0], { e: 0.003 })], [0, 0, 0], [0, a, 0]))], at, [0, yaw, 0]);
  b.back(cut(roundOf(0.17, 0.17, 36), 0.014, '94316b', [0, 0, 0], { e: 0.004 }), ...[0.28, 0.39, 0.5].map((r) => cut(roundOf(r, r, 44), 0.01, '6a68ac', [0, 0, 0], { e: 0, h: [roundOf(r - 0.012, r - 0.012, 44).reverse()] })), ...many(7, (i) => { const [x, y] = polar([0.275, 0.385, 0.495][i % 3], i * 97); return cut(roundOf(0.04, 0.04, 16), 0.018, ['f2c14e', 'e0719f', '5fc3e8', '4d568f'][i % 4], [x, y, 0], { e: 0.004 }); }));
  game('cge00042', b, [
    // A round board in front: ways between the systems.
    cut(roundOf(0.74, 0.74, 60), 0.022, '1f2342', [0.18, 0.011, 0.62], { r: FLAT, e: 0.004 }), cut(roundOf(0.71, 0.71, 60), 0.006, '333a72', [0.18, 0.022, 0.62], { r: FLAT, e: 0 }), ...[0.64, 0.45, 0.26].map((r) => cut(roundOf(r, r, 52), 0.006, '8f9ade', [0.18, 0.026, 0.62], { r: FLAT, e: 0, h: [roundOf(r - 0.01, r - 0.01, 52).reverse()] })), ...many(18, (i) => { const [x, z] = polar([0.64, 0.45, 0.26][i % 3], i * 47); return disc(0.03, 0.008, ['f2c14e', 'e4e8f4', 'e0719f', '5fc3e8'][i % 4], [0.18 + x, 0.026, 0.62 + z]); }),
    ...[['ff8fc0', 'e0b24a', 0.18, 0.62, 1.05], ['7fd8ff', 'd8dce8', -0.24, 0.4, 0.8], ['ffd27a', '5a63b8', 0.62, 0.44, 0.8], ['c79aff', 'e0b24a', 0.3, 1.1, 0.72]].map(([c, g, x, z, k]) => grp(pulsar(0, 0, c, g, k), [x, 0.026, z])), ...[['e0453a', -0.12, 0.86], ['3aa0e0', 0.52, 0.8], ['f0b63a', 0.0, 0.2]].map(([c, x, z], i) => rocket(c, [x, 0.026, z], i * 40)),
    ...many(5, (i) => d6(0.115, ['f3f3f7', 'f3f3f7', '43466e', 'f3f3f7', '43466e'][i], [2, 4].includes(i) ? 'ffffff' : '3a3c5c', [[3, 1, 5], [6, 2, 4], [1, 3, 2], [4, 6, 1], [5, 4, 3]][i], [[-0.86, 0, 0.3], [-0.72, 0, 0.5], [-0.92, 0, 0.58], [-0.74, 0, 0.78], [-0.9, 0, 0.94]][i], i * 27)),
  ], { at: [0, 0, -0.42], view: [-0.36, 0.38] });
}
{ // Orloj: stained glass round the astronomical clock, the dark tower and red roofs before it; in front the clock itself, its rings to be turned.
  const b = boxed(1.34, 1.34, 0.3, '2b3550', { edge: 'd9b45a' }), q = chance(23), gold = 'd0a548', cy = 0.68;
  const glass = ['3f7d86', 'c98a3a', '8a3f34', 'd9b45a', '35557e', '6d8f5c', 'b5653a', '4c9a9a'];
  for (let i = 0; i < 12; i++) for (const [x, y, w, h] of [[-0.6 + (i * 1.2) / 11, 0.045, 0.1, 0.06], [-0.6 + (i * 1.2) / 11, 1.295, 0.1, 0.06], [-0.625, 0.1 + i * 0.104, 0.06, 0.095], [0.625, 0.1 + i * 0.104, 0.06, 0.095]]) b.rect(x, y, w, h, glass[Math.floor(q() * 8)], 1, 'gloss');
  for (const [x, y, w, h] of [[0, 0.085, 1.2, 0.012], [0, 1.255, 1.2, 0.012], [-0.585, 0.67, 0.012, 1.18], [0.585, 0.67, 0.012, 1.18]]) b.rect(x, y, w, h, gold, 2, 'metal');
  for (const [r, c] of [[0.565, '1c2740'], [0.555, '26355a']]) b.disc(0, cy, r, c, r > 0.56 ? 1 : 1.5); for (const [x, y] of [[-0.5, 1.18], [0.5, 1.18], [-0.5, 0.17], [0.5, 0.17]]) b.on(at2(star(0.04, 0.014, 4), x, y), 'ffe08a', 3, 'glow');
  b.disc(0, cy, 0.545, gold, 2, 'metal'); b.disc(0, cy, 0.53, 'e8cf8c', 3); b.disc(0, cy, 0.445, gold, 4, 'metal'); b.disc(0, cy, 0.43, 'f0dc9a', 5);
  for (let i = 0; i < 24; i++) b.on(at2(at2(i % 2 ? [[0, 0.018], [-0.012, 0], [0, -0.018], [0.012, 0]] : four(0.014, 0.05), 0, 0.487), 0, cy, 1, i * 15), '7a4a1c', 4);
  ['f8e4a0', 'f2c46a', 'a8cfc4', '6fb0b8'].forEach((c, i) => b.on([...arcOf(0.42, i * 22, i * 22 + 24, 8), [0, 0]].map(([x, y]) => [x, y + cy]), c, 6)); ['6fb0b8', 'a8cfc4', 'f2c46a', 'fbe9b0'].forEach((c, i) => b.on([...arcOf(0.42, 90 + i * 22, 90 + i * 22 + 24, 8), [0, 0]].map(([x, y]) => [x, y + cy]), c, 6));
  for (const [r, x, y] of [[0.3, 0.03, 0.82], [0.2, -0.06, 0.9]]) b.on([...arcOf(r, 0, 350, 40), ...arcOf(r - 0.01, 350, 0, 40)].map(([u, v]) => [u + x, v + y]), gold, 8, 'metal'); b.disc(0.13, 0.98, 0.05, 'fff0b0', 9, 'glow'); b.on([...arcOf(0.055, 60, 300, 14), ...arcOf(0.045, 285, 75, 12).map(([x, y]) => [x + 0.02, y])].map(([x, y]) => [x - 0.2, y + 0.98]), 'fff0b0', 9, 'glow');
  // The town.
  const h_ = (x, w, y, wall, roof, k) => { b.on([[x - w / 2, 0.2], [x + w / 2, 0.2], [x + w / 2, y], [x - w / 2, y]], wall, k); b.on([[x - w / 2 - 0.012, y], [x + w / 2 + 0.012, y], [x, y + w * 0.75]], roof, k + 0.4); for (const u of [-0.22, 0.22]) for (const v of [0.05, 0.12]) b.rect(x + u * w, y - v, w * 0.16, 0.03, '4a5a70', k + 0.6); };
  [[-0.1, 0.12, 0.52, 'e8c98a'], [0.06, 0.11, 0.56, 'd99a6a'], [0.2, 0.12, 0.5, 'f0dcae'], [0.33, 0.1, 0.46, 'c98a5a']].forEach(([x, w, y, c]) => h_(x, w, y, c, 'b5452c', 9)); [[-0.02, 0.15, 0.4, 'f3e3bc'], [0.14, 0.14, 0.38, 'e0b070'], [0.29, 0.14, 0.36, 'ead0a0']].forEach(([x, w, y, c]) => h_(x, w, y, c, 'c9542f', 11));
  for (const [x, y] of [[0.1, 0.78], [0.42, 0.74]]) { b.rect(x, y - 0.2, 0.05, 0.3, '55647c', 8); b.on([[x - 0.03, y - 0.06], [x + 0.03, y - 0.06], [x, y + 0.1]], '35435c', 8.5); }
  b.on([[-0.54, 0.1], [-0.24, 0.1], [-0.24, 0.62], [-0.54, 0.62]], '3d5468', 12); b.on([[-0.56, 0.62], [-0.22, 0.62], [-0.25, 0.66], [-0.31, 0.9], [-0.35, 1.02], [-0.43, 1.02], [-0.47, 0.9], [-0.53, 0.66]], '26384c', 13); for (const y of [0.2, 0.36, 0.52]) for (const x of [-0.46, -0.39, -0.32]) b.on([...arcOf(0.022, 0, 180, 6), [-0.022, -0.05], [0.022, -0.05]].map(([u, v]) => [u + x, v + y]), 'f2c46a', 13, 'glow'); for (const y of [0.28, 0.45, 0.6]) b.rect(-0.39, y, 0.31, 0.014, '7f9aa8', 13); b.rect(-0.39, 1.06, 0.012, 0.12, gold, 13, 'metal');
  // The clock, standing: base, dial, two turning rings, and hands.
  const teeth = (n, r, c, h, z, a0 = 0) => cog(n, r, 0.022, h, c, { hole: r - 0.055, f: 'metal', a0 }).map((p) => ({ ...p, at: [0, 0, z], r: [0, 0, 0] }));
  const clock = [
    cyl([0.44, 0.44, 0.05, 0.012], '2f4168', [0, 0, 0], { r: FACE }), ring([0.44, 0.024], gold, [0, 0, 0.02], { f: 'metal' }), cyl([0.4, 0.4, 0.012, 0.003], '1f5f86', [0, 0, 0.026], { r: FACE }), cut([...arcOf(0.4, 200, 340, 26)], 0.01, 'c9713a', [0, 0, 0.03], { e: 0 }), cut([...arcOf(0.4, 222, 318, 22)], 0.01, '22242e', [0, 0, 0.034], { e: 0 }), cut(roundOf(0.15, 0.15, 30), 0.012, '4f9fc4', [0, 0.0, 0.036], { e: 0.002 }), ...many(24, (i) => cut(at2(four(0.012, i % 2 ? 0.024 : 0.044), 0, 0.374).map((p) => at2([p], 0, 0, 1, i * 15)[0]), 0.01, 'f2dc96', [0, 0, 0.034], { e: 0, f: 'metal' })),
  ];
  const zodiac = [...teeth(48, 0.255, gold, 0.02, 0.06), ...many(12, (i) => { const [x, y] = polar(0.222, i * 30); return cut(i % 3 ? ngon(4, 0.017, i * 30) : roundOf(0.016, 0.016, 10), 0.012, i % 2 ? '7a2f28' : '2f4168', [x, y, 0.072], { e: 0.002 }); }), ...many(4, (i) => box([0.2, 0.012, 0.012, 0.003], gold, [0.1 * cos(i * 90 * RAD), 0.1 * sin(i * 90 * RAD), 0.06], { r: [0, 0, i * 90], f: 'metal' }))];
  const hands = [box([0.014, 0.42, 0.012, 0.004], 'e9c76a', [0, 0.13, 0.092], { f: 'metal' }), cyl([0.034, 0.034, 0.014, 0.004], 'ffe08a', [0, 0.27, 0.096], { r: FACE, f: 'metal' }), cut(star(0.05, 0.02, 8), 0.012, 'fff0b0', [0, 0.35, 0.094], { e: 0.002, f: 'metal' }), cyl([0.03, 0.03, 0.05, 0.008], gold, [0, 0, 0.08], { r: FACE, f: 'metal' })];
  const at = [0.52, 0.375, 0.46], K = 0.74, small = (l) => grp(l, at, [0, 0, 0], K);
  b.back(cut(roundOf(0.4, 0.4, 44), 0.012, 'd0a548', [0, 0, 0], { e: 0.003, f: 'metal' }), cut(roundOf(0.37, 0.37, 44), 0.016, '1f5f86', [0, 0, 0], { e: 0.002 }), ...many(12, (i) => cut(at2(four(0.02, 0.05), 0, 0.33).map((v) => at2([v], 0, 0, 1, i * 30)[0]), 0.02, 'f2dc96', [0, 0, 0], { e: 0, f: 'metal' })), ...cog(20, 0.2, 0.024, 0.024, 'd0a548', { hole: 0.1, f: 'metal' }).map((v) => ({ ...v, at: [0, 0, 0.004], r: [0, 0, 0] })), ...many(12, (i) => box([0.08, 0.08, 0.014, 0.003], glass[i % 8], [-0.5 + (i % 6) * 0.2, i < 6 ? 0.51 : -0.51, 0], { f: 'gloss' })));
  game('devorloj', b, [
    box([0.6, 0.045, 0.26, 0.012], '4a4f5c', [at[0], 0.0225, at[2] - 0.01], { f: 'matte' }), box([0.46, 0.04, 0.18, 0.01], '6a7080', [at[0], 0.06, at[2] - 0.01], { f: 'matte' }), small(clock), moving(small(zodiac), 0), moving(small(hands), 0), small([cyl([0.42, 0.42, 0.02, 0.006], '24304c', [0, 0, -0.03], { r: FACE }), ...grp(cog(16, 0.16, 0.034, 0.03, 'd0a548', { hole: 0.03, f: 'metal', spokes: 5 }), [0.1, 0.06, -0.07], [90, 0, 0]), ...grp(cog(12, 0.11, 0.03, 0.03, 'a8623a', { hole: 0.03, f: 'metal', spokes: 4 }), [-0.16, -0.05, -0.07], [90, 0, 0])]),
    ...[['c9a24a', -0.24, 0.42, 0.17, 14], ['8f949e', 0.02, 0.64, 0.12, 10], ['a8623a', -0.46, 0.66, 0.13, 11]].map(([c, x, z, r, n]) => grp(cog(n, r, 0.034, 0.03, c, { hole: 0.03, f: 'metal', spokes: 5 }), [x, 0, z])), ...many(6, (i) => hex(0.075, 0.022, ['3f7d86', 'c98a3a', '8a3f34', 'd9b45a', '35557e', '6d8f5c'][i], [-0.66 + (i % 3) * 0.15 + (i > 2 ? 0.075 : 0), 0, 0.92 + (i > 2 ? 0.13 : 0)], { a: 30 })), ...[['d9b45a', -0.7, 0.26], ['35557e', -0.62, 0.42], ['8a3f34', -0.76, 0.5]].map(([c, x, z]) => disc(0.05, 0.05, c, [x, 0, z])),
  ], { at: [-0.02, 0, -0.34], view: [-0.36, 0.3], joints: [{ label: 'Turn the clock', at, axis: [0, 0, 1], by: 360 }] });
}
{ // 18 India: green and gold sky, white peaks, a great dome with its minarets, the red electric engine rushing out; in front the track tiles, shares and money.
  const b = boxed(1.12, 1.46, 0.28, 'c9892e', { edge: 'f3d58a' });
  b.sky(['7fc4b0', 'a3cfa4', 'cfd98a', 'ecd96c', 'f5cf62', 'f0b04c', 'e0913c', 'c77a30', 'a8642a', '7d4a22'], 1.46, 0.1); const q = chance(3); for (let i = 0; i < 12; i++) b.on(at2(patch(0.12 + q() * 0.1, q, 11, 0.4), (q() - 0.5) * 1.1, 0.9 + q() * 0.5, 1, 10), ['e6e9b0', 'f8dd8c', 'b9d9b4'][i % 3], 1);
  b.on([[-0.6, 0.9], [0.6, 0.9], [0.6, 1.08], [0.46, 1.14], [0.36, 1.08], [0.24, 1.17], [0.1, 1.09], [0, 1.16], [-0.12, 1.08], [-0.26, 1.18], [-0.38, 1.1], [-0.5, 1.15], [-0.6, 1.07]], 'd8b25a', 2); b.on([[0.36, 1.1], [0.46, 1.14], [0.54, 1.1], [0.46, 1.09]], 'fff2c0', 3); b.on([[-0.34, 1.12], [-0.26, 1.18], [-0.17, 1.11], [-0.26, 1.1]], 'fff2c0', 3); b.on([[0.15, 1.12], [0.24, 1.17], [0.31, 1.11], [0.24, 1.09]], 'fff2c0', 3);
  // The dome.
  const dome = (x, y, r, c, k) => b.on([[x - r * 0.8, y], [x + r * 0.8, y], [x + r, y + r * 0.5], [x + r * 0.86, y + r * 1.05], [x + r * 0.45, y + r * 1.5], [x, y + r * 2.0], [x - r * 0.45, y + r * 1.5], [x - r * 0.86, y + r * 1.05], [x - r, y + r * 0.5]], c, k);
  b.rect(0.02, 0.86, 0.5, 0.2, 'b5703c', 4); b.rect(0.02, 0.965, 0.52, 0.016, 'e0aa6a', 5); dome(0.02, 0.97, 0.125, 'b06a44', 5); dome(0.04, 0.98, 0.09, 'cf8a58', 6); dome(-0.16, 0.97, 0.045, 'a05e3a', 6); dome(0.2, 0.97, 0.045, 'a05e3a', 6); b.rect(0.02, 1.26, 0.01, 0.07, 'f0cf7a', 6); b.on([...arcOf(0.06, 0, 180, 8), [-0.06, -0.11], [0.06, -0.11]].map(([x, y]) => [x + 0.02, y + 0.87]), '6e3c22', 6); for (const x of [-0.14, 0.18]) b.on([...arcOf(0.03, 0, 180, 6), [-0.03, -0.06], [0.03, -0.06]].map(([u, v]) => [u + x, v + 0.88]), '6e3c22', 6);
  for (const [x, h, w] of [[-0.34, 1.12, 0.036], [0.12, 1.2, 0.045], [0.38, 1.12, 0.036]]) { b.rect(x, (0.76 + h) / 2, w, h - 0.76, x === 0.12 ? 'a8683e' : '9a5a36', 7); for (const y of [0.35, 0.7, 1]) b.rect(x, 0.76 + (h - 0.76) * y, w * 1.5, 0.014, 'e0aa6a', 8); dome(x, h, w * 0.62, 'c98455', 8); }
  // Orange, white and green cloth streaming by, then the embankment.
  [['f08a2c', 0.76], ['fbf4e2', 0.71], ['4f9a3e', 0.66]].forEach(([c, y], i) => b.on([[-0.6, y], [-0.3, y - 0.02], [0.1, y - 0.0], [0.6, y + 0.03], [0.6, y - 0.06], [0.1, y - 0.07], [-0.3, y - 0.085], [-0.6, y - 0.06]], c, 9 + i)); b.on([[-0.6, 0.5], [0.6, 0.24], [0.6, 0], [-0.6, 0]], '6b4a24', 9); for (let i = 0; i < 16; i++) b.on(at2(four(0.4 + q() * 0.3, 0.012), (q() - 0.5) * 0.9, 0.05 + q() * 0.32, 1, -12), ['e0b040', 'a87a34', '3f2c18', 'c99a4a'][i % 4], 10);
  /** The electric engine, real, coming out of the cover: nose to +x. */
  const red = 'd4342a', loco = [box([1.0, 0.2, 0.17, 0.03], red, [-0.06, 0.2, 0], { f: 'gloss' }), cut([[0, 0.1], [0.13, 0.1], [0.16, 0.18], [0.09, 0.3], [0, 0.3]], 0.17, red, [0.43, 0, 0], { e: 0.016, f: 'gloss' }), box([1.0, 0.035, 0.178, 0.006], 'f3d58a', [-0.06, 0.155, 0]), box([0.99, 0.03, 0.15, 0.008], '8f959e', [-0.06, 0.31, 0], { f: 'metal' }), cut([[0, 0], [0.05, 0], [0.005, 0.08], [-0.03, 0.08]], 0.13, '1f2a3a', [0.545, 0.2, 0], { e: 0.004, f: 'gloss' }), ...many(7, (i) => box([0.07, 0.05, 0.18, 0.006], '26303f', [-0.46 + i * 0.115, 0.235, 0], { f: 'gloss' })), ...[-0.42, -0.3, -0.18, 0.12, 0.24, 0.36].map((x) => cyl([0.055, 0.055, 0.18, 0.01], '33353c', [x, 0.055, 0], { r: FACE, f: 'metal' })), box([0.94, 0.05, 0.14, 0.01], '3c3f47', [-0.05, 0.085, 0]), ...[-1, 1].map((k) => cyl([0.02, 0.02, 0.02, 0.005], 'fff3c4', [0.585, 0.135, k * 0.055], { r: [0, 0, 90], f: 'glow' })), ...[-0.34, 0.2].flatMap((x) => [tube([[x - 0.07, 0.32, 0], [x + 0.05, 0.385, 0], [x - 0.05, 0.45, 0]], [0.008, 0.008], 'c9cdd6', { f: 'metal' }), box([0.02, 0.012, 0.16, 0.003], 'c9cdd6', [x - 0.05, 0.455, 0], { f: 'metal' })])];
  b.put(grp(loco, [-0.05, 0.27, 0.13], [0, -18, -9], 0.98));
  const Y = 'f0cf4a', Gn = '6fb35c', Br = 'b5753f', P = 'e9e0c8';
  b.back(grp(railMap(0.15, [[-1, 0, 'f0cf4a', ['straight', 'city'], 0], [0, 0, '6fb35c', ['fork', 'pair'], 60], [-1, 1, '6fb35c', ['bend'], 60], [0, 1, 'f0cf4a', ['straight', 'town'], 0], [-1, 2, 'b5753f', ['fork', 'city'], 0], [0, 2, 'f0cf4a', ['bend'], 180]], [0.06, 0, -0.22]), [0, 0, -0.008], [90, 0, 0]));
  game('gmt2216', b, [
    railMap(0.17, [[0, 0, Y, ['straight', 'city'], 0], [1, 0, P, ['bend'], 60], [2, 0, Gn, ['fork', 'pair'], 60], [-1, 1, Y, ['bend'], 120], [0, 1, Gn, ['fork', 'city'], 0], [1, 1, Y, ['straight', 'town'], 60], [2, 1, P, ['straight'], 0], [0, 2, Y, ['bend'], 0], [1, 2, Br, ['fork', 'pair'], 120], [2, 2, Y, ['straight', 'city'], 60], [-1, 3, P, ['straight'], 120], [0, 3, Gn, ['bend'], 180], [1, 3, Y, ['fork', 'city'], 60]], [-0.12, 0, 0.26], 0),
    share('c8352c', [-0.68, 0.006, 0.3], 10), share('2f6fb8', [-0.7, 0.02, 0.56], -6), share('4f9a3e', [-0.64, 0.034, 0.8], 14), money('8fbf8a', 6, [0.72, 0, 0.28], 14), money('e39a7a', 4, [0.76, 0, 0.56], -8), ...[['c8352c', -0.03, 0.27], ['2f6fb8', 0.18, 0.5], ['f0f0ee', 0.32, 0.78]].map(([c, x, z]) => disc(0.045, 0.022, c, [x, 0.036, z])), ...many(4, (i) => disc(0.05, 0.022, i % 2 ? 'c8352c' : 'e8d9b0', [0.76, i * 0.023, 0.84])),
  ], { at: [0, 0, -0.34], view: [-0.36, 0.36] });
}
{ // 1846: a green steam engine head on, its great pilot like a fan, autumn trees, a crane and a farmhouse; the Midwest's track in front.
  const b = boxed(1.12, 1.46, 0.28, '7f8fa8', { edge: 'dfe6f0' }), q = chance(61), g = '2f7a3e', lg = '58a84e', dk = '2b2e33';
  b.sky(['5f7fae', '7f9cc4', 'a3b9d6', 'c9d3dc', 'e2d9c4', 'e8d49a'], 1.46, 0.55); for (let i = 0; i < 14; i++) b.on(at2(patch(0.1 + q() * 0.1, q, 11, 0.55), (q() - 0.5) * 1.1, 0.95 + q() * 0.5), ['f3f1ea', 'dfe4ea', 'b9c6d6'][i % 3], 1);
  b.hill(0.62, 0.02, 1, 'a5a24a', 2); b.hill(0.5, 0.02, 2.4, '8a9140', 3); for (let i = 0; i < 46; i++) { const L = i % 2, a = q(); b.on(at2(patch(0.05 + q() * 0.05, q, 9), L ? -0.5 + q() * 0.22 : 0.5 - q() * 0.13, 0.72 + a * (L ? 0.66 : 0.34)), ['c9742a', 'e09a34', '9a5a24', 'd98a2c', '7d6a2c'][i % 5], 4 + (i % 3)); } b.rect(-0.42, 0.68, 0.04, 0.36, '5a3a22', 3);
  // The farmhouse, and the crane's red lattice.
  b.rect(-0.44, 0.56, 0.18, 0.12, 'd9c9a4', 7); b.on([[-0.55, 0.61], [-0.33, 0.61], [-0.37, 0.7], [-0.51, 0.7]], '7a4a34', 8); for (const x of [-0.49, -0.41]) b.rect(x, 0.56, 0.03, 0.045, '4a5a70', 8); for (const x of [0.4, 0.46]) b.rect(x, 0.82, 0.012, 0.76, 'c0392b', 7); for (let i = 0; i < 9; i++) b.on(at2(four(0.09, 0.009), 0.43, 0.5 + i * 0.08, 1, i % 2 ? 48 : -48), 'c0392b', 7.5); b.on(at2(four(0.42, 0.012), 0.27, 1.27, 1, 24), 'c0392b', 7.5);
  b.on([[-0.6, 0], [0.6, 0], [0.6, 0.3], [0.1, 0.42], [-0.3, 0.42], [-0.6, 0.34]], '8d7a5e', 8); for (let i = 0; i < 60; i++) b.on(at2(patch(0.016, q, 5), (q() - 0.5) * 1.08, 0.03 + q() * 0.3), ['b3a184', '6e5e46', 'c9b999'][i % 3], 9);
  // The engine, real: rings of its boiler, funnel, lamp, bell, cab, and the pilot of slats.
  const front = [
    box([0.6, 0.5, 0.05, 0.01], g, [0, 0.86, 0.02], { f: 'gloss' }), box([0.68, 0.035, 0.1, 0.008], lg, [0, 1.12, 0.03]), ...[-0.23, 0.23].map((x) => box([0.1, 0.16, 0.056, 0.006], 'f0d58a', [x, 0.98, 0.022], { f: 'glow' })), cyl([0.21, 0.21, 0.16, 0.016], dk, [0, 0.8, 0.1], { r: FACE, f: 'satin' }), ring([0.205, 0.02], g, [0, 0.8, 0.17], { f: 'gloss' }), cyl([0.17, 0.17, 0.02, 0.006], '4b4f57', [0, 0.8, 0.182], { r: FACE, f: 'metal' }), ring([0.1, 0.008], 'c9a44e', [0, 0.8, 0.194], { f: 'metal' }), cyl([0.036, 0.036, 0.03, 0.008], 'c9a44e', [0, 0.8, 0.198], { r: FACE, f: 'metal' }), ...many(12, (i) => { const [x, y] = polar(0.145, i * 30); return cyl([0.01, 0.01, 0.014, 0.003], 'c9cdd6', [x, 0.8 + y, 0.194], { r: FACE, f: 'metal' }); }),
    turn([[0, 0], [0.06, 0], [0.055, 0.12], [0.09, 0.24], [0.1, 0.27], [0.07, 0.29], [0, 0.29]], dk, [0, 0.99, 0.12], { f: 'satin' }), ring([0.095, 0.009], 'c9a44e', [0, 1.255, 0.12], { r: FACE, f: 'metal' }), box([0.13, 0.13, 0.08, 0.01], g, [0, 1.07, 0.2], { f: 'gloss' }), cyl([0.048, 0.048, 0.03, 0.006], 'c9a44e', [0, 1.07, 0.245], { r: FACE, f: 'metal' }), cyl([0.038, 0.038, 0.034, 0.006], 'fff3c4', [0, 1.07, 0.248], { r: FACE, f: 'glow' }),
    box([0.7, 0.09, 0.1, 0.012], g, [0, 0.52, 0.15], { f: 'gloss' }), box([0.7, 0.016, 0.104, 0.004], 'c9a44e', [0, 0.57, 0.15], { f: 'metal' }), ...[-0.25, 0.25].flatMap((x) => [cyl([0.075, 0.075, 0.12, 0.014], '4b4f57', [x, 0.62, 0.13], { r: FACE, f: 'metal' }), cyl([0.05, 0.05, 0.13, 0.008], 'c9cdd6', [x, 0.62, 0.135], { r: FACE, f: 'metal' })]),
    ...many(15, (i) => { const u = (i - 7) / 7, a = [u * 0.23, 0.48, 0.17], z = [u * 0.47, 0.13, 0.34 - Math.abs(u) * 0.17]; return tube([a, a.map((v, k) => (v + z[k]) / 2), z], [0.014, 0.017], i % 2 ? lg : g, { f: 'satin' }); }), ...[-1, 1].map((k) => tube([[0, 0.125, 0.35], [k * 0.25, 0.125, 0.26], [k * 0.48, 0.125, 0.17]], [0.022, 0.022], g, { f: 'satin' })),
    ...[-0.24, 0.24].map((x) => box([0.03, 0.03, 0.36, 0.006], 'b9bec9', [x, 0.055, 0.19], { f: 'metal' })), ...many(4, (i) => box([0.74, 0.03, 0.05, 0.006], '6b4a2e', [0, 0.02, 0.05 + i * 0.1], { f: 'matte' })),
  ];
  b.put(grp(front, [0.02, 0.0, 0.05]));
  const Y = 'f0cf4a', Gn = '6fb35c', Br = 'b5753f', P = 'dfe3cf';
  b.back(...[[0, 0.3], [-0.3, 0.13], [0.3, 0.13]].map(([x, r]) => [cut(roundOf(r, r, 36), 0.016, '2f7a3e', [x, r - 0.24, 0], { e: 0.004, h: [roundOf(r * 0.84, r * 0.84, 36).reverse()] }), cut(roundOf(r * 0.2, r * 0.2, 20), 0.018, 'c9a44e', [x, r - 0.24, 0], { e: 0.003, f: 'metal' }), ...many(10, (i) => cut(at2(four(r * 0.7, r * 0.06), r * 0.5, 0).map((v) => at2([v], 0, 0, 1, i * 36)[0]), 0.012, '58a84e', [x, r - 0.24, 0], { e: 0 }))]).slice(0, 1), box([0.86, 0.02, 0.014, 0.003], 'dfe3ea', [0, -0.25, 0], { f: 'metal' }), ...many(9, (i) => box([0.05, 0.06, 0.012, 0.003], '6b4a2e', [-0.4 + i * 0.1, -0.292, 0])));
  game('gmt1605-21', b, [
    railMap(0.16, [[-2, 0, P, ['straight'], 60], [2, 0, Y, ['bend'], 0], [-2, 1, Y, ['fork', 'city'], 0], [-1, 1, Gn, ['bend'], 60], [0, 1, Y, ['straight', 'town'], 0], [1, 1, P, ['bend'], 180], [-1, 2, Y, ['straight', 'city'], 120], [0, 2, Br, ['fork', 'pair'], 60], [1, 2, Gn, ['fork', 'city'], 0], [2, 2, Y, ['bend'], 120], [-1, 3, P, ['straight'], 0], [0, 3, Y, ['bend'], 240], [1, 3, Gn, ['straight', 'town'], 60]], [-0.03, 0, 0.36], 0),
    share('2f7a3e', [-0.8, 0.006, 0.5], 8), share('c08a2c', [-0.78, 0.02, 0.78], -10), share('35558e', [0.82, 0.006, 0.74], -8), money('9ab8d0', 7, [-0.74, 0, 0.22], 12), money('d9b45a', 4, [0.82, 0, 0.42], -14), ...[['2f7a3e', -0.45, 0.62], ['c0392b', 0.1, 0.86], ['35558e', 0.4, 0.86]].map(([c, x, z]) => disc(0.042, 0.022, c, [x, 0.036, z])),
  ], { at: [0, 0, -0.34], view: [-0.34, 0.34] });
}
{ // Valencia: a white box, a bell tower in the middle of circling roofs under a gold sky; in front goods, coins and a little town.
  const b = boxed(1.34, 1.38, 0.32, 'f0ece2', { edge: 'c9bfa8' }), q = chance(47), cx = 0.02, cy = 0.52;
  b.on(at2(patch(0.66, q, 26, 0.9), cx, 0.66), 'e9c684', 1); b.on(at2(patch(0.56, q, 24, 0.8), cx, 0.78), 'f5b648', 2); b.disc(cx, 0.98, 0.2, 'ffd566', 3, 'glow'); b.disc(cx, 0.98, 0.13, 'fff0b4', 4, 'glow');
  // Roofs in rings, flattened by the slant of the view: far ones first.
  for (let r = 6; r >= 1; r--) { const n = 9 + r * 6; for (let i = 0; i < n; i++) { const a = (i * 360) / n + r * 9, d = 0.12 + r * 0.082; const x = cx + d * cos(a * RAD), y = cy + d * 0.66 * sin(a * RAD) - 0.04; if (y < 0.1 || (Math.abs(x - cx) < 0.05 && y < cy)) continue; const w = 0.054 + q() * 0.02, c = ['b5552f', 'a34826', 'c9693a', '8f4226', 'd07a48', 'b86038'][Math.floor(q() * 6)], k = 6 + (1.2 - y) * 5, t = Math.max(-34, Math.min(34, (a % 180) - 90)) * 0.4; b.on(at2([[-w / 2, -0.055], [w / 2, -0.055], [w / 2, 0], [-w / 2, 0]], x, y, 1, t), ['ecd2a4', 'e0bf8c', 'f3e0ba'][i % 3], k); b.on(at2([[-w * 0.58, -0.004], [w * 0.58, -0.004], [w * 0.4, 0.034], [-w * 0.4, 0.034]], x, y, 1, t), c, k + 0.4); if (i % 3 === 0) b.on(at2(four(0.012, 0.018), x, y - 0.03, 1, t), '6b3a24', k + 0.5); if (i % 7 === 2) b.disc(x + 0.03, y - 0.04, 0.016, '5a8a4a', k + 0.7); } }
  b.disc(cx, cy - 0.12, 0.12, 'ecd7a8', 11, 'matte', 0.075); for (const [x, y] of [[-0.05, 0.38], [0.09, 0.4], [0.02, 0.35]]) { b.disc(x, y, 0.026, 'f7f4ea', 12, 'matte', 0.016); b.disc(x, y, 0.012, '5fb0c8', 13, 'gloss', 0.008); }
  // The bell tower stands out of the cover.
  b.put(grp([cut(ngon(8, 0.066, 22.5), 0.46, 'c98a56', [0, 0.23, 0], { r: FLAT, e: 0.004, f: 'matte' }), ...[0.1, 0.23, 0.36, 0.46].map((y) => cut(ngon(8, 0.075, 22.5), 0.018, 'e8bb84', [0, y, 0], { r: FLAT, e: 0.003 })), ...many(8, (i) => grp([cut([...arcOf(0.015, 0, 180, 5), [-0.015, -0.05], [0.015, -0.05]], 0.008, '6b3a24', [0, 0.41, 0.0625], { e: 0 }), cut([...arcOf(0.011, 0, 180, 5), [-0.011, -0.03], [0.011, -0.03]], 0.008, '6b3a24', [0, 0.17, 0.0625], { e: 0 }), cyl([0.002, 0.009, 0.045, 0.002], 'e8bb84', [0, 0.49, 0.062])], [0, 0, 0], [0, i * 45, 0])), cut(ngon(8, 0.042, 22.5), 0.11, 'c98a56', [0, 0.52, 0], { r: FLAT, e: 0.003 }), cyl([0.004, 0.036, 0.09, 0.004], 'a34826', [0, 0.615, 0]), cyl([0.003, 0.003, 0.07, 0.001], '8a7a5a', [0, 0.69, 0], { f: 'metal' })], [cx, 0.4, 0.13], [0, 12, 0], 1.12));
  const home = (c, at, yaw, k = 1) => grp([box([0.16, 0.13, 0.13, 0.006], c, [0, 0.065, 0]), cut([[-0.095, 0], [0.095, 0], [0, 0.07]], 0.15, 'b5552f', [0, 0.128, 0], { e: 0.005 }), ...[-0.04, 0.04].map((x) => box([0.026, 0.035, 0.006, 0.002], '6b3a24', [x, 0.08, 0.066]))], at, [0, yaw, 0], k);
  const barrel = (at, c = '9a6638') => grp([turn([[0, 0], [0.045, 0], [0.056, 0.055], [0.045, 0.11], [0, 0.11]], c, [0, 0, 0]), ...[0.028, 0.082].map((y) => ring([0.052, 0.006], '6f737c', [0, y, 0], { r: FACE, f: 'metal' }))], at), sack = (at) => grp([blob([0.055, 0.06, 0.05, 2.4], 'd9c49a', [0, 0.055, 0], { f: 'cloth' }), blob([0.022, 0.02, 0.022], 'c4ac7c', [0, 0.12, 0], { f: 'cloth' })], at), orange = (at) => blob([0.034, 0.034, 0.034], 'f08a24', [at[0], at[1] + 0.034, at[2]], { f: 'satin' });
  b.back(cut(roundOf(0.3, 0.3, 36), 0.01, 'f5b648', [0, 0.06, 0], { e: 0.002 }), cut(ngon(4, 0.11, 45).map(([x, y]) => [x * 0.8, y * 3]), 0.018, 'c98a56', [0, 0.02, 0], { e: 0.003 }), cut([[-0.075, 0], [0.075, 0], [0, 0.17]], 0.018, 'a34826', [0, 0.25, 0], { e: 0.003 }), ...many(7, (i) => [cut(four(0.13, 0.11), 0.022, ['f3e0ba', 'e6b98a', 'e9c684'][i % 3], [-0.45 + i * 0.15, -0.27, 0], { e: 0.003 }), cut([[-0.08, 0], [0.08, 0], [0.05, 0.07], [-0.05, 0.07]], 0.026, ['b5552f', 'a34826', 'c9693a'][i % 3], [-0.45 + i * 0.15, -0.215, 0], { e: 0.003 })]));
  game('qng26313', b, [
    box([1.1, 0.022, 0.78, 0.006], 'cda66a', [0.16, 0.011, 0.6], { f: 'matte' }), box([1.05, 0.006, 0.73, 0.002], 'ecd7a8', [0.16, 0.023, 0.6], { f: 'matte' }), ...many(15, (i) => cut(rr(0.17, 0.2, 0.012), 0.006, ['e9b85c', 'c9693a', '7fae7a', '5fa3b8', 'd98f8a'][(i * 3) % 5], [-0.24 + (i % 5) * 0.2, 0.028, 0.35 + Math.floor(i / 5) * 0.24], { r: FLAT, e: 0.001, f: 'matte' })),
    home('f3e0ba', [-0.24, 0.03, 0.36], 0), home('e6b98a', [0.16, 0.03, 0.36], 20), home('f7f0e0', [0.56, 0.03, 0.6], -15), home('e9c684', [-0.04, 0.03, 0.62], 90), home('f3e0ba', [0.36, 0.03, 0.84], 8), ...[[0.36, 0.36], [-0.24, 0.6], [0.16, 0.84]].map(([x, z], i) => grp([cyl([0.022, 0.026, 0.05, 0.004], '6b452b', [0, 0.025, 0]), blob([0.06, 0.07, 0.06], ['5a8a4a', '6a9a52', '4a7a42'][i], [0, 0.1, 0]), ...many(5, (k) => blob([0.013, 0.013, 0.013], 'f08a24', [0.052 * cos(k * 1.3), 0.08 + (k % 3) * 0.022, 0.052 * sin(k * 1.3)]))], [x, 0.03, z])),
    barrel([-0.62, 0, 0.36]), barrel([-0.74, 0, 0.44], '7f522c'), barrel([-0.6, 0, 0.5]), sack([-0.8, 0, 0.62]), sack([-0.68, 0, 0.68]), ...many(6, (i) => orange([-0.66 + (i % 3) * 0.07, i > 4 ? 0.05 : 0, 0.86 + Math.floor(i / 3) * 0.066])), ...many(5, (i) => disc(0.055, 0.02, i % 2 ? 'd9ab3f' : 'edc767', [-0.42, i * 0.021, 0.8], { f: 'metal' })), ...many(3, (i) => disc(0.055, 0.02, i % 2 ? 'b4b9c3' : 'd3d7de', [-0.5, i * 0.021, 0.95], { f: 'metal' })), deck(0.24, 0.34, 0.07, 'b5552f', [0.92, 0, 0.42], 6), lay(card('f3e0ba', [cut(roundOf(0.1, 0.1, 24), 0.006, 'f08a24', [0, 0.06, 0], { e: 0 }), cut(four(0.28, 0.05), 0.006, 'b5552f', [0, -0.17, 0], { e: 0 })]), [0.92, 0.008, 0.78], -10, 0.54),
  ], { at: [0, 0, -0.38], view: [-0.36, 0.34] });
}
{ // Captain Sonar: deep green water, two submarines feeling for each other by their lamps, burning mines; in front the screens, the charts and the pens.
  const b = boxed(1.26, 1.36, 0.28, '1d4a50', { edge: '7fc0c0' }), q = chance(83);
  b.sky(['2f6e72', '2a666b', '265d63', '225359', '1e4a50', '1a4147', '16383e', '123036'], 1.36, 0); for (const [x, y, r] of [[-0.2, 0.62, 0.42], [0.38, 0.86, 0.3], [-0.4, 1.02, 0.2]]) for (let i = 0; i < 4; i++) b.disc(x, y, r * (1 - i * 0.2), mix('2f7274', 'b9d6b4', i * 0.2), 1 + i * 0.4);
  for (const [x, y, r] of [[-0.36, 1.12, 0.05], [0.44, 1.24, 0.036], [0.42, 0.62, 0.03]]) { b.disc(x, y, r * 1.9, 'c98a4a', 3, 'glow'); b.disc(x, y, r * 1.3, 'f6c67a', 3.5, 'glow'); b.disc(x, y, r * 0.8, 'fff4d2', 4, 'glow'); }
  for (let i = 0; i < 70; i++) { const t = i / 70, x = -0.5 + 0.22 * sin(t * 3.4), y = 0.5 + t * 0.5; b.on(at2(ngon(5, 0.005 + q() * 0.007), x + (q() - 0.5) * 0.05, y), '8fd0cc', 3, 'glow'); } for (let i = 0; i < 30; i++) b.on(at2(ngon(5, 0.005 + q() * 0.006), 0.36 + (q() - 0.5) * 0.05, 0.98 + i * 0.012), '8fd0cc', 3, 'glow');
  /** A submarine, its bow to +x. */
  const sub = (c, trim, lamp = 'ffe9b0') => [
    turn([[0, -0.62], [0.05, -0.6], [0.11, -0.48], [0.155, -0.28], [0.17, 0.0], [0.165, 0.3], [0.13, 0.5], [0.07, 0.6], [0, 0.625]], c, [0, 0, 0], { r: [0, 0, -90], f: 'satin' }), ...[-0.34, -0.12, 0.12, 0.34].map((x, i) => ring([[0.152, 0.17, 0.172, 0.163][i], 0.006], trim, [x, 0, 0], { r: [0, 90, 0], f: 'metal' })),
    cut(rounded([[-0.17, 0], [0.15, 0], [0.12, 0.17, 0.03], [-0.1, 0.17, 0.03]]), 0.1, c, [0.06, 0.14, 0], { e: 0.014, f: 'satin' }), cyl([0.009, 0.009, 0.15, 0.002], trim, [0.09, 0.37, 0], { f: 'metal' }), box([0.05, 0.014, 0.014, 0.003], trim, [0.105, 0.44, 0], { f: 'metal' }), cyl([0.007, 0.007, 0.1, 0.002], trim, [0.02, 0.35, 0], { f: 'metal' }), box([0.1, 0.012, 0.3, 0.004], c, [0.1, 0.24, 0]),
    ...[0, 90, 180, 270].map((a) => grp([cut([[-0.09, 0.05], [0.05, 0.08], [0.0, 0.23], [-0.09, 0.23]], 0.018, trim, [-0.5, 0, 0], { e: 0.004 })], [0, 0, 0], [a, 0, 0])), ...[0, 72, 144, 216, 288].map((a) => grp([cut([[-0.02, 0.0], [0.02, 0.0], [0.035, 0.11], [-0.015, 0.12]], 0.012, 'c9a44e', [0, 0, 0], { r: [0, 60, 0], e: 0.003, f: 'metal' })], [-0.65, 0, 0], [a, 0, 0])), blob([0.03, 0.03, 0.03], 'c9a44e', [-0.65, 0, 0], { f: 'metal' }),
    ...many(6, (i) => [-1, 1].map((k) => cyl([0.018, 0.018, 0.012, 0.003], lamp, [-0.2 + i * 0.1, 0.05, k * 0.163], { r: [90 - k * 16, 0, 0], f: 'glow' }))), blob([0.034, 0.034, 0.034], 'fff6d6', [0.55, 0.05, 0.07], { f: 'glow' }), blob([0.034, 0.034, 0.034], 'fff6d6', [0.55, 0.05, -0.07], { f: 'glow' }),
  ];
  b.put(grp(sub('4d6b6a', '8fb0a8'), [-0.02, 0.5, 0.1], [0, -14, 10], 0.86), grp(sub('46625f', '86a89f'), [0.3, 0.98, 0.07], [0, 200, 16], 0.42)); b.put(grp([blob([0.04, 0.04, 0.04], '3c4a4c', [0, 0, 0], { f: 'metal' }), ...many(6, (i) => cyl([0.006, 0.006, 0.025, 0.002], '9fb0b0', [0.046 * cos(i * 60 * RAD), 0.046 * sin(i * 60 * RAD), 0], { r: [0, 0, i * 60 - 90], f: 'metal' }))], [0.48, 0.24, 0.05]));
  /** Half of the great screen: a folding wall between the crews. */
  const screen = (c, at, yaw) => grp([...[[-0.38, 24], [0, 0], [0.38, -24]].map(([x, a]) => grp([box([0.4, 0.34, 0.016, 0.004], c, [0, 0.17, 0]), cut(rr(0.36, 0.3, 0.02), 0.006, mix(c, 'ffffff', 0.16), [0, 0.17, 0.01], { e: 0 }), cut(roundOf(0.085, 0.085, 26), 0.006, mix(c, 'ffffff', 0.5), [0, 0.18, 0.013], { e: 0, h: [roundOf(0.076, 0.076, 26).reverse()] }), cut(roundOf(0.05, 0.05, 22), 0.006, mix(c, 'ffffff', 0.5), [0, 0.18, 0.013], { e: 0, h: [roundOf(0.043, 0.043, 22).reverse()] }), cut([[0, 0], ...arcOf(0.08, 30, 70, 5)], 0.006, 'b9f0c8', [0, 0.18, 0.014], { e: 0, f: 'glow' }), box([0.4, 0.008, 0.02, 0.002], mix(c, 'ffffff', 0.45), [0, 0.34, 0])], [x, 0, Math.abs(x) * 0.22], [0, a, 0]))], at, [0, yaw, 0]);
  const chart = (at, yaw, islands) => { const s = sheet(0.62, 0.5, 'cfe3dc', '7d9a94', { t: 0.014 }), p = chance(islands); for (let i = 1; i < 12; i++) s.on(at2(four(0.003, 0.46), -0.31 + i * 0.0517, 0), '8fb5ae', 1); for (let i = 1; i < 10; i++) s.on(at2(four(0.58, 0.003), 0, -0.25 + i * 0.05), '8fb5ae', 1); for (let i = 0; i < 6; i++) s.on(at2(patch(0.03 + p() * 0.03, p, 8), (p() - 0.5) * 0.5, (p() - 0.5) * 0.38), '5f8a5a', 2); let [x, y] = [-0.2, -0.15]; for (let i = 0; i < 8; i++) { const h = i % 2 ? [0.0517 * (1 + (i % 3)), 0] : [0, 0.05 * (1 + (i % 2))]; s.on(at2(four(Math.abs(h[0]) + 0.01, Math.abs(h[1]) + 0.01), x + h[0] / 2, y + h[1] / 2), 'c8352c', 3); x += h[0]; y += h[1]; } return grp(s.parts, at, [0, yaw, 0]); };
  const pen = (c, at, yaw) => grp([cyl([0.018, 0.018, 0.26, 0.005], 'f2f2f0', [0, 0.018, 0], { r: [0, 0, 90] }), cyl([0.02, 0.02, 0.09, 0.005], c, [0.13, 0.02, 0], { r: [0, 0, 90] }), cyl([0.019, 0.019, 0.02, 0.003], c, [-0.13, 0.019, 0], { r: [0, 0, 90] })], at, [0, yaw, 0]);
  b.back(...[0.14, 0.27, 0.4].map((r) => cut(roundOf(r, r, 40), 0.01, '8fc7bd', [0, 0, 0], { e: 0, h: [roundOf(r - 0.01, r - 0.01, 40).reverse()] })), cut([[0, 0], ...arcOf(0.395, 24, 62, 7)], 0.008, '5fae96', [0, 0, 0], { e: 0, f: 'glow' }), box([0.8, 0.007, 0.012, 0.002], '8fc7bd', [0, 0, 0]), box([0.007, 0.8, 0.012, 0.002], '8fc7bd', [0, 0, 0]), ...[[0.2, 0.24], [-0.26, 0.1], [-0.08, -0.29]].map(([x, y]) => cut(roundOf(0.022, 0.022, 14), 0.016, 'f6c67a', [x, y, 0], { e: 0.003, f: 'glow' })));
  game('matcpt101', b, [grp(screen('1f5a68', [0, 0, 0], 26), [-0.76, 0, 0.44], [0, 0, 0], 0.8), grp(screen('8a3a32', [0, 0, 0], -26), [0.76, 0, 0.44], [0, 0, 0], 0.8), chart([-0.42, 0, 0.86], 12, 5), chart([0.42, 0, 0.86], -12, 12), pen('c8352c', [-0.02, 0, 0.98], 80), pen('2f6fb8', [0.06, 0, 0.62], 100), pen('2b2e33', [-0.16, 0, 0.5], 14)], { at: [0, 0, -0.3], view: [-0.36, 0.3] });
}
{ // Dice Realms: a dark study, a great amber die on a gilded stand with lands in its faces; in front the black tray of loose faces and dice that take them.
  const b = boxed(1.6, 1.3, 0.32, '43241a', { edge: 'd08a4a' }), q = chance(91);
  b.sky(['2f1712', '43201a', '5a2b1c', '6b3520', '5a2c1a', '40200f'], 1.3, 0.3); for (let i = 0; i < 9; i++) b.on([[-0.8 + i * 0.2, 0.3], [-0.72 + i * 0.2, 0.3], [-0.74 + i * 0.2, 1.3], [-0.78 + i * 0.2, 1.3]], i % 2 ? '6e3a24' : '34190f', 1); for (const r of [0.52, 0.42, 0.33]) b.disc(0, 0.72, r, { 0.52: '7a3c1c', 0.42: '98501f', 0.33: 'c06a24' }[r], 2 + (0.52 - r) * 4, r < 0.4 ? 'glow' : 'matte');
  b.on([[-0.82, -0.1], [0.82, -0.1], [0.82, 0.24], [-0.82, 0.24]], '5c3420', 4); b.rect(0, 0.243, 1.6, 0.014, 'a5683a', 5); for (let i = 0; i < 5; i++) b.rect((q() - 0.5) * 0.4, 0.04 + i * 0.042, 1.5, 0.006, '432414', 5);
  // The die on its stand.
  const land = (cols) => [cut(roundOf(0.135, 0.135, 30), 0.012, 'a8611c', [0, 0, 0], { e: 0.003, f: 'metal' }), cut(roundOf(0.12, 0.12, 30), 0.012, cols[0], [0, 0, 0.003], { e: 0.002 }), cut(within(at2(patch(0.1, q, 11), -0.02, 0.03), [-0.09, -0.09, 0.09, 0.09]), 0.01, cols[1], [0, 0, 0.007], { e: 0.002 }), cut([[-0.115, -0.02], [-0.04, -0.045], [0.02, -0.02], [0.115, -0.04], [0.11, -0.06], [0.02, -0.045], [-0.04, -0.07], [-0.11, -0.045]], 0.008, '4f9fd0', [0, 0, 0.012], { e: 0, f: 'gloss' }), ...many(5, (i) => box([0.022, 0.026, 0.026, 0.003], ['e9d3a0', 'c9542f', 'f0e0b8'][i % 3], [-0.05 + i * 0.024, 0.035 + (i % 2) * 0.022, 0.018])), ...many(4, (i) => blob([0.013, 0.013, 0.013], '4f8a3a', [-0.07 + i * 0.045, -0.088 + (i % 2) * 0.012, 0.014]))];
  const s = 0.36, die_ = [box([s, s, s, 0.075], 'e8952c', [0, 0, 0], { f: 'gloss' }), ...[[[0, 0, 0], ['8fb04a', 'd9b45a']], [[0, 90, 0], ['d9a03c', '7fae4a']], [[0, -90, 0], ['a5b84e', 'e0c070']], [[-90, 0, 0], ['c98a3a', 'b5552f']]].map(([r, c]) => grp(grp(land(c), [0, 0, s / 2]), [0, 0, 0], r)), ...many(5, (i) => box([0.026, 0.05 + (i % 3) * 0.03, 0.026, 0.003], i % 2 ? 'c9542f' : 'f0dca8', [-0.06 + i * 0.03, s / 2 + 0.035, (i % 2) * 0.05 - 0.02]))];
  b.put(grp(die_, [0, 0.765, 0.17], [16, 34, -12]), grp([turn([[0, 0], [0.15, 0], [0.155, 0.025], [0.11, 0.045], [0.05, 0.075], [0.032, 0.13], [0.052, 0.16], [0.03, 0.19], [0.05, 0.23], [0.13, 0.27], [0.16, 0.31], [0.145, 0.315], [0, 0.29]], 'd98a34', [0, 0, 0], { f: 'metal' }), ...[0.028, 0.155, 0.31].map((y, i) => ring([[0.152, 0.05, 0.157][i], 0.008], 'f6c46a', [0, y, 0], { r: FACE, f: 'metal' }))], [0, 0.23, 0.17]));
  // A chest, a candle, letters and a bottle on the desk.
  b.put(grp([box([0.3, 0.2, 0.14, 0.01], '6b3f24', [0, 0.1, 0]), cut([...arcOf(0.075, 0, 180, 10)], 0.3, '7d4b2b', [0, 0.2, 0], { r: [0, 90, 0], e: 0.004 }), ...[-0.12, 0, 0.12].map((x) => box([0.022, 0.21, 0.15, 0.004], 'c99a4a', [x, 0.1, 0], { f: 'metal' })), box([0.05, 0.06, 0.02, 0.005], 'e4bd6a', [0, 0.18, 0.076], { f: 'metal' })], [-0.6, 0.24, 0.08]), grp([cyl([0.026, 0.028, 0.16, 0.005], 'f3e6c4', [0, 0.1, 0]), cyl([0.06, 0.065, 0.02, 0.005], 'c99a4a', [0, 0.01, 0], { f: 'metal' }), blob([0.015, 0.034, 0.015], 'ffc35a', [0, 0.215, 0], { f: 'glow' })], [-0.36, 0.2, 0.12]), grp(many(6, (i) => box([0.27, 0.014, 0.16, 0.003], ['ecd9ae', 'd9bf8c', 'f3e6c4'][i % 3], [(i % 3) * 0.012, 0.008 + i * 0.015, 0], { r: [0, (i % 3) * 7 - 6, 0] })), [0.5, 0.22, 0.1]), grp([turn([[0, 0], [0.045, 0], [0.05, 0.07], [0.022, 0.11], [0.02, 0.15], [0, 0.15]], '8a7048', [0, 0, 0], { f: 'gloss' })], [0.62, 0.32, 0.08]), tube([[0.36, 0.34, 0.16], [0.5, 0.38, 0.16], [0.68, 0.46, 0.14]], [0.01, 0.026], 'e9dcc0', { f: 'matte' }));
  // The tray of faces: four rows of five wells, round chips by colour.
  const wells = ['3c9a50', 'e6c637', 'e0903a', 'b9bec8', 'c98ad0'], W = 1.12, D = 0.82, tray_ = [
    ...crate(W, 0.09, D, '34363e', '24262c', { t: 0.024, edge: '8a8e9a', floor: 0.02 }), ...many(4, (i) => box([0.014, 0.075, D - 0.04, 0.004], '4b4e58', [-W / 2 + ((i + 1) * W) / 5, 0.045, 0])), ...many(3, (i) => box([W - 0.04, 0.075, 0.014, 0.004], '4b4e58', [0, 0.045, -D / 2 + ((i + 1) * D) / 4])),
    ...many(20, (i) => many(7, (k) => { const x = -W / 2 + (((i % 5) + 0.5) * W) / 5, z = -D / 2 + ((Math.floor(i / 5) + 0.5) * D) / 4; return cut(roundOf(0.04, 0.04, 14), 0.014, k % 3 ? wells[(i + (i < 5 ? 2 : 0)) % 5] : mix(wells[(i + (i < 5 ? 2 : 0)) % 5], 'ffffff', 0.3), [x + (q() - 0.5) * 0.12, 0.036 + k * 0.009, z + (q() - 0.5) * 0.1], { r: [-90 + (q() - 0.5) * 26, 0, (q() - 0.5) * 26], e: 0.003, f: 'satin' }); })),
  ];
  /** A die with round faces that come out. */
  const realm = (c, faces, at, yaw) => grp([box([0.17, 0.17, 0.17, 0.034], c, [0, 0.085, 0], { f: 'gloss' }), ...[[0, 0, 0], [0, 90, 0], [-90, 0, 0], [0, 180, 0], [0, -90, 0]].map((r, i) => grp([cut(roundOf(0.062, 0.062, 22), 0.012, faces[i % faces.length], [0, 0, 0.086], { e: 0.003, f: 'satin' }), cut(i % 3 ? ngon(4, 0.026, 0) : star(0.03, 0.013, 6), 0.008, mix(faces[i % faces.length], '000000', 0.55), [0, 0, 0.093], { e: 0 })], [0, 0.085, 0], r))], at, [0, yaw, 0]);
  const grain = (at, yaw) => cut([[-0.05, -0.028], [-0.022, -0.02], [0.022, -0.028], [0.05, -0.02], [0.05, 0.022], [0.022, 0.018], [-0.022, 0.026], [-0.05, 0.024]], 0.034, 'c9b437', [at[0], 0.017, at[1]], { r: [-90, 0, yaw], e: 0.006 });
  b.back(...many(10, (i) => [cut(roundOf(0.095, 0.095, 26), 0.016, ['3c9a50', 'e6c637', 'e0903a', 'b9bec8', 'c98ad0'][(i * 3) % 5], [-0.5 + (i % 5) * 0.25, i < 5 ? 0.14 : -0.14, 0], { e: 0.004 }), cut(i % 3 ? ngon(4, 0.045) : star(0.05, 0.022, 6), 0.02, '43241a', [-0.5 + (i % 5) * 0.25, i < 5 ? 0.14 : -0.14, 0], { e: 0.002 })]));
  game('rio563', b, [
    grp(tray_, [0.32, 0, 0.62], [0, -8, 0]), realm('26282e', ['e6c637', 'b9bec8', '3c9a50'], [-0.46, 0, 0.42], 22), realm('f1efe9', ['3c9a50', 'e0903a', 'c98ad0'], [-0.68, 0, 0.6], -18), realm('c8352c', ['f1efe9', 'e6c637', 'b9bec8'], [-0.42, 0, 0.74], 48), realm('9da2ad', ['c98ad0', '3c9a50', 'e0903a'], [-0.72, 0, 0.9], 10), ...many(7, (i) => grain([-0.86 + (i % 3) * 0.1, 0.24 + Math.floor(i / 3) * 0.08], i * 37)), ...many(5, (i) => hex(0.055, 0.018, i % 2 ? '7f9a3e' : 'a3b85a', [-0.42 + (i % 3) * 0.1 + (i > 2 ? 0.05 : 0), 0, 0.98 + (i > 2 ? 0.09 : 0)], { a: 30 })), cyl([0.05, 0.05, 0.03, 0.005], '6a3fa0', [-0.52, 0.015, 0.22]),
  ], { at: [0, 0, -0.34], view: [-0.36, 0.36] });
}

export { arcOf, at2, band, boxed, card, chance, cog, cube, d6, deck, die, disc, four, grp, hex, lay, lean, light, many, mix, ngon, pips, plate, polar, r4, roundOf, rr };
