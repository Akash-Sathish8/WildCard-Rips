/** Dice, card sleeves, card boxes and display cases. Shapes and colours by eye; every picture is our own; no lettering. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { box, cut, cyl, FACE, rounded, star, tube as line } from '../kit.mjs';

const RAD = Math.PI / 180, DOWN = [-90, 0, 0];
const tube = (p, t, c, o) => line(p, t, c, { at: [0, 0, 0], ...o });
const quat = ([x, y, z] = [0, 0, 0]) => new Quaternion().setFromEuler(new Euler(x * RAD, y * RAD, z * RAD));
const degrees = (q) => { const e = new Euler().setFromQuaternion(q); return [e.x, e.y, e.z].map((v) => +(v / RAD).toFixed(2)); };
/** Turns (r) then moves (at) a group of parts as one, keeping each part's own turn. */
const pose = (parts, at = [0, 0, 0], r = [0, 0, 0]) => {
  const q = quat(r);
  return parts.map((p) => {
    const v = new Vector3(...(p.at ?? [0, 0, 0])).applyQuaternion(q);
    return { ...p, at: [v.x + at[0], v.y + at[1], v.z + at[2]].map((n) => +n.toFixed(4)), r: degrees(q.clone().multiply(quat(p.r))) };
  });
};
const j = (n, parts) => parts.map((p) => ({ ...p, j: n }));
const rect = (w, h, r = 0) => rounded([[-w / 2, -h / 2, r], [w / 2, -h / 2, r], [w / 2, h / 2, r], [-w / 2, h / 2, r]]);
/** Chance that is the same every time. */
const chance = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* ---------------------------------------------------------------- Dice */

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
const WAYS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], turnTo = [[0, 90, 0], [0, -90, 0], [-90, 0, 0], [90, 0, 0], [0, 0, 0], [0, 180, 0]];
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
  if (n === 6 && specks) return pose(cubes([[0, 0, 0, 0]], { ...look, many: Math.round(many * 1.28) }, { from: seed }), at, [0, spin, 0]);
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
  return pose(pose(parts, [0, S.h, 0]), at, [0, spin, 0]);
};
/** Two solids cut into each other unless some plane parts them. */
const clash = (a, b) => {
  const ways = [...a.faces, ...b.faces, ...a.edges.flatMap((e) => b.edges.map((f) => e.clone().cross(f))).filter((v) => v.lengthSq() > 1e-4)];
  return !ways.some((w) => { const d = w.clone().normalize(), [p, q] = [a, b].map((s) => s.v.map((v) => v.dot(d))); return Math.min(...p) > Math.max(...q) - 0.004 || Math.min(...q) > Math.max(...p) - 0.004; });
};
/** Dice stood about: [sides, x, z, turn, the number of the one it stands on]. */
const layout = (list, look, name) => {
  const placed = [];
  const parts = list.flatMap(([n, x, z, t, on], i) => {
    const y = on === undefined ? 0 : placed[on].top + 0.001, S = solid(n), q = quat([0, t, 0]), move = (v) => v.clone().applyQuaternion(q);
    const me = { top: y + S.up, v: S.v.map((v) => move(v).add(new Vector3(x, y + S.h, z))), faces: S.faces.map((f) => move(f.way)), edges: S.edges.map(([a, b]) => move(S.v[a].clone().sub(S.v[b]).normalize())) };
    placed.forEach((o, m) => { if (clash(me, o)) console.log(`dice touch: ${name} ${m} and ${i}`); });
    placed.push(me);
    return die(n, look, [x, y, z], t, 1, i + 1);
  });
  return parts;
};
const GROUPS = {
  // Two loose rows, the big ones behind.
  rows: [[12, -0.66, -0.3, 10], [20, 0, -0.36, 22], [6, 0.66, -0.3, 24], [4, -0.98, 0.3, 40], [10, -0.36, 0.3, 200], [8, 0.27, 0.34, 15], [10, 0.86, 0.36, 120]],
  // A crown: the d20 up on the d6, the rest at its foot.
  crown: [[6, 0, -0.1, 45], [20, 0, -0.1, 10, 0], [12, -0.66, -0.06, 20], [10, 0.66, -0.12, 60], [8, -0.36, 0.5, 40], [4, 0.28, 0.54, 100], [10, 0.86, 0.5, 170]],
  // One tall tower and a few beside it.
  tower: [[6, -0.4, -0.1, 20], [12, -0.4, -0.1, 0, 0], [10, -0.4, -0.1, 40, 1], [4, -0.4, -0.1, 0, 2], [20, 0.3, -0.12, 30], [8, 0.1, 0.5, 60], [10, 0.76, 0.32, 220]],
  // A ring round the d20.
  ring: [[20, 0, 0, 0], [12, -0.6, -0.32, 15], [6, 0.6, -0.36, 60], [4, 0.0, -0.68, 0], [10, 0.7, 0.32, 300], [8, 0.08, 0.66, 10], [10, -0.62, 0.36, 90]],
  // Two stacks leaning on nobody, three at their feet.
  pair: [[12, -0.42, -0.14, 0], [8, -0.42, -0.14, 20, 0], [6, 0.4, -0.16, 30], [10, 0.4, -0.16, 10, 2], [20, 0.0, 0.42, 45], [4, -0.72, 0.44, 80], [10, 0.7, 0.44, 250]],
  // Stepping down from left to right.
  steps: [[6, -0.74, -0.06, 12], [12, -0.74, -0.06, 0, 0], [4, -0.74, -0.06, 60, 1], [20, -0.1, -0.1, 18], [8, -0.1, -0.1, 50, 3], [10, 0.5, -0.02, 160], [10, 0.98, 0.32, 60]],
  // A bow open to the front.
bow: [[12, -0.36, -0.4, 5], [20, 0.36, -0.42, 35], [8, 0.36, -0.42, 15, 1], [10, -0.92, -0.06, 30], [6, 0.92, 0.0, 58], [4, -0.36, 0.36, 100], [10, 0.34, 0.36, 200]],
  // Three pairs shoulder to shoulder, one in front.
  heap: [[6, 0, -0.16, 45], [12, -0.67, -0.16, 0], [20, 0.68, -0.16, 0], [10, -0.67, -0.16, 30, 1], [4, 0, -0.16, 45, 0], [8, 0.68, -0.16, 12, 2], [10, 0.02, 0.48, 270]],
};
const mirror = (l) => l.map(([n, x, z, t, ...o]) => [n, -x, z, -t, ...o]);
const set7 = (look, group, view = [-0.4, 0.34], other) => { if (GROUPS[group].map((g) => g[0]).sort((a, b) => a - b).join() !== '4,6,8,10,10,12,20') throw new Error(group); return { parts: layout(other ? mirror(GROUPS[group]) : GROUPS[group], look, group), view }; };
/** Fields: how a colour runs through a die. */
const bands = (tight, wild, cover) => (p, o) => { const x = p.x + o.x, y = p.y + o.y, z = p.z + o.z, a = Math.sin(1.7 * y + 1.1 * Math.sin(1.3 * z)), b = Math.cos(1.5 * x - z); return Math.sin(tight * (x * 0.6 + y * 0.5 - z * 0.55) + wild * a + wild * 0.7 * b) + cover; };
const veins = (tight, wild, wide) => { const b = bands(tight, wild, 0); return (p, o) => wide - Math.abs(b(p, o)); };

/** Small dice with pips, square to each other: a list of [x, y, z] in dice, or with a turn and exact place. */
const SIDE = 0.46;
const cubes = (list, look, { gap = 0.006, side = SIDE, from = 0 } = {}) => {
  const { c, f = 'gloss', ink, inkF = 'satin', specks, many = 60 } = look, taken = new Set(list.filter((q) => q.length === 3).map(String));
  return list.flatMap((q, n) => {
    const [x, y, z, t] = q, step = side + gap, count = COUNTS[(n * 5 + (n >> 2) + from) % 6], next = chance((n + from) * 131 + 7), loose = q.length > 3, half = side / 2, r = side * 0.2, far = 0.24 * side;
    const at = loose ? [x, y + half, z] : [x * step, y * step + half, z * step];
    // A side against its neighbour, or on the table, shows nothing.
    const shut = WAYS.map(([a, b, d]) => (!loose && taken.has(String([x + a, y + b, z + d]))) || (b < 0 && at[1] < side * 0.6));
    const on = WAYS.flatMap(([a, b, d], i) => (shut[i] ? [] : PIPS[count[i]].map(([u, v]) => cut(round(0.075 * side, specks ? 9 : 10, u * far, v * far), 0.012, ink, [a, b, d].map((k) => k * (half - 0.001)), { r: turnTo[i], e: 0.0015, f: inkF }))));
    // Specks run over the round edges too.
    const done = [], open = WAYS.map((_, i) => i).filter((i) => !shut[i]);
    for (let tries = 0; specks && done.length < Math.round((many * open.length) / 6) && tries < many * 20; tries++) {
      const i = open[Math.floor(next() * open.length)], [u, v] = [(next() - 0.5) * side, (next() - 0.5) * side], k = (look.size ?? 0.026) * (0.6 + next() * 0.8), a = next() * 6.28;
      const p = new Vector3(u, v, half).applyQuaternion(quat(turnTo[i])), core = p.clone().clampScalar(r - half, half - r), way = p.clone().sub(core).normalize(), spot = core.addScaledVector(way, r);
      if (PIPS[count[i]].some(([e, g]) => Math.hypot(e * far - u, g * far - v) < k * 0.8 + 0.075 * side) || done.some((o) => o.spot.distanceTo(spot) < (o.k + k) * 0.85)) continue;
      const slim = 0.4 + next() * 0.6, tilt = next() * 6.28, bent = Math.max(Math.abs(u), Math.abs(v)) > half - r ? 0.7 : 1;
      done.push({ spot, k, part: cut([0, 1, 2].map((m) => { const w = k * bent * (0.75 + next() * 0.6), b = a + m * 2.094 + next() * 0.5; const [g, h] = [w * 1.15 * Math.cos(b), w * slim * Math.sin(b)]; return [+(g * Math.cos(tilt) - h * Math.sin(tilt)).toFixed(4), +(g * Math.sin(tilt) + h * Math.cos(tilt)).toFixed(4)]; }), 0.008, specks[done.length % specks.length], spot.clone().addScaledVector(way, -0.0015).toArray(), { r: degrees(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), way)), e: 0 }) });
    }
    return pose([box([side, side, side, r], c, [0, 0, 0], { f }), ...on, ...done.map((o) => o.part)], at, [0, t ?? 0, 0]);
  });
};
const grid = (a, b, c) => Array.from({ length: a * b * c }, (_, i) => [i % a, Math.floor(i / a) % b, Math.floor(i / a / b)]);
const E1 = SIDE + 0.001;
const TWELVE = {
  // Two by two by three, each floor turned a little.
  twist: [0, 1, 2].flatMap((y) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => { const t = (y - 1) * 14, k = 0.236, q = -t * RAD; return [a * k * Math.cos(q) - b * k * Math.sin(q), y * E1, a * k * Math.sin(q) + b * k * Math.cos(q), t]; })),
  // As if just thrown, two of them landed on others.
  thrown: [[-0.95, 0, -0.5, 12], [-0.3, 0, -0.62, 40], [0.36, 0, -0.5, 70], [1.0, 0, -0.42, 20], [-0.66, 0, 0.06, 33], [0.04, 0, 0.0, 8], [0.68, 0, 0.12, 52], [-0.98, 0, 0.62, 75], [-0.3, 0, 0.6, 22], [0.34, 0, 0.66, 80], [-0.18, E1, -0.32, 25], [0.6, E1, -0.18, 62]],
  // A wall of bricks: five, four, three.
  wall: [5, 4, 3].flatMap((n, y) => Array.from({ length: n }, (_, i) => [(i - (n - 1) / 2) * 0.49, y * E1, 0, ((i * 7 + y * 5) % 5) - 2])),
  // Two wide, three steps.
  stair: [0, 1, 2].flatMap((x) => [0, 1].flatMap((z) => Array.from({ length: 3 - x }, (_, y) => [x, y, z]))),
  // A pyramid: eight and a gap filled, then three, one.
  peak: [...[-1, 0, 1].flatMap((x) => [-1, 0, 1].map((z) => [x * 0.5, 0, z * 0.5, (x * 4 + z * 3)])).slice(0, 9), [-0.25, E1, -0.2, 6], [0.27, E1, -0.2, -8], [0.0, E1 * 2, -0.2, 40]],
  // Three towers, four, five and three high.
  towers: [[-0.62, 0.05, 4, 1], [0, -0.12, 5, 2], [0.62, 0.08, 3, 3]].flatMap(([x, z, n, s]) => Array.from({ length: n }, (_, y) => [x + Math.sin(y * 2.4 + s) * 0.025, y * E1, z + Math.cos(y * 1.9 + s) * 0.02, ((y * 23 + s * 31) % 40) - 20])),
};
const set12 = (look, how, view) => ({ parts: cubes(TWELVE[how], look), view });

/* ------------------------------------------------------------- Pictures */

/** Pictures are drawn on a card 2 wide and 2.78 high about its middle, u to the unit, and cut off at its edge. */
const U = 0.33, TALL = 1.385;
const clip = (pts, a = 1, b = TALL) => [[0, 1, a], [0, -1, a], [1, 1, b], [1, -1, b]].reduce((l, [k, s, m]) => l.flatMap((p, i) => {
  const q = l[(i + 1) % l.length], [x, y] = [p[k] * s, q[k] * s], hit = () => { const t = (m - x) / (y - x); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
  return x <= m ? (y <= m ? [p] : [p, hit()]) : y <= m ? [hit()] : [];
}), pts).filter((p, i, l) => { const q = l[(i + 1) % l.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.004; });
const move = (pts, x = 0, y = 0, k = 1, turn = 0) => { const [c, s] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]; return pts.map(([a, b]) => [x + k * (a * c - b * s), y + k * (a * s + b * c)]); };
/** A smooth closed line through points. */
const soft = (p, k = 3) => p.flatMap((b, i) => { const [a, c, d] = [p.at(i - 1), p[(i + 1) % p.length], p[(i + 2) % p.length]]; return Array.from({ length: k }, (_, m) => { const t = m / k; return [0, 1].map((n) => b[n] + 0.5 * t * (c[n] - a[n] + t * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + t * (3 * (b[n] - c[n]) + d[n] - a[n])))); }); });
const wise = (l) => (l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) < 0 ? [...l].reverse() : l);
/** A piece l steps high, standing on the sleeve itself, so that nothing floats. */
const S = (pts, c, l = 1, { f = 'satin', e = 0.003 } = {}) => { const p = wise(clip(pts)), d = 0.012 + l * 0.0045; return p.length > 2 ? [cut(p.map((q) => q.map((v) => +(v * U).toFixed(4))), d, c, [0, 0, 0.0105 + l * 0.0045 - d / 2], { e: Math.min(e, 0.004 + l * 0.0015), f })] : []; };
const O = (a, b, c, x = 0, y = 0, l = 1, turn = 0, o = {}) => S(move(Array.from({ length: a + b > 0.6 ? 34 : a + b > 0.2 ? 20 : 12 }, (_, i, n = a + b > 0.6 ? 34 : a + b > 0.2 ? 20 : 12) => [a * Math.cos((i * 2 * Math.PI) / n), b * Math.sin((i * 2 * Math.PI) / n)]), x, y, 1, turn), c, l, o);
const M = (pts, c, l = 1, o = {}) => S(soft(pts), c, l, o);
/** A brush line through points, t0 to t1 half as thick. */
const pen = (pts, t0, t1, c, l = 1, o = {}) => {
  const way = pts.length < 3 ? pts : pts.slice(0, -1).flatMap((b, i) => { const a = pts[i - 1] ?? b, q = pts[i + 1], d = pts[i + 2] ?? q; return [0, 1, 2, 3].map((m) => { const t = m / 4; return [0, 1].map((n) => b[n] + 0.5 * t * (q[n] - a[n] + t * (2 * a[n] - 5 * b[n] + 4 * q[n] - d[n] + t * (3 * (b[n] - q[n]) + d[n] - a[n])))); }); }).concat([pts.at(-1)]);
  const n = way.length, at = (i, s) => { const [p, q] = [way[Math.max(0, i - 1)], way[Math.min(n - 1, i + 1)]], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, t = t0 + ((t1 - t0) * i) / (n - 1); return [way[i][0] - (s * t * (q[1] - p[1])) / L, way[i][1] + (s * t * (q[0] - p[0])) / L]; };
  const cap = (i, t, s) => { const [p, q] = [way[Math.max(0, i - 1)], way[Math.min(n - 1, i + 1)]], a = Math.atan2(q[1] - p[1], q[0] - p[0]); return [45, 0, -45].map((k) => [way[i][0] + s * t * Math.cos(a + s * 0 + k * RAD), way[i][1] + s * t * Math.sin(a + k * RAD)]); };
  return S([...way.map((_, i) => at(i, 1)), ...cap(n - 1, t1, 1), ...way.map((_, i) => at(n - 1 - i, -1)), ...cap(0, t0, -1)], c, l, { e: 0.002, ...o });
};
const ground = (y0, amp, turn, c, l, o) => S([[-1.1, -1.5], [1.1, -1.5], ...Array.from({ length: 13 }, (_, i) => { const x = 1.1 - (i / 12) * 2.2; return [x, y0 + amp * Math.sin(x * 2.6 + turn) + amp * 0.4 * Math.sin(x * 5.3 + turn * 2)]; })], c, l, o);
const full = (c, l = 0) => S([[-1, -TALL], [1, -TALL], [1, TALL], [-1, TALL]], c, l, { e: 0.001 });
const both = (fn) => [...fn(1), ...fn(-1)];
const twinkle = (x, y, k, c, l = 2) => S(move(star(1, 0.3, 4), x, y, k), c, l, { e: 0.001 });
const spark = (x, y, k, c, l = 2, turn = 0) => S(move(star(1, 0.45, 5), x, y, k, turn), c, l);
const mix = (a, b, t) => [0, 2, 4].map((n) => Math.round(parseInt(a.slice(n, n + 2), 16) * (1 - t) + parseInt(b.slice(n, n + 2), 16) * t).toString(16).padStart(2, '0')).join('');
/** Eyes with a light in them. */
const eyes = (x, y, r, c = '17181c', l = 6) => both((s) => [...O(r, r * 1.15, c, s * x, y, l, 0, { f: 'gloss' }), ...O(r * 0.36, r * 0.36, 'ffffff', s * x - r * 0.3, y + r * 0.4, l + 1)]);

const ART = {
  otter: { edge: '1c6f86', art: () => [
    ...full('2a93a8'), ...ground(0.62, 0.05, 0, '3fb0c0', 1), ...ground(0.05, 0.06, 2, '2a93a8', 2), ...ground(-0.6, 0.06, 4, '1f7d95', 3), ...O(0.24, 0.24, 'ffe19a', 0.62, 1.02, 1),
    // Lying on its back in the water, a shell on its belly.
    ...M([[0.2, -0.75], [0.42, -1.0], [0.72, -1.05], [0.8, -0.92], [0.5, -0.82], [0.32, -0.6]], '6b4429', 4),
    ...M([[-0.4, 0.3], [-0.5, -0.2], [-0.42, -0.68], [-0.14, -0.9], [0.14, -0.9], [0.42, -0.68], [0.5, -0.2], [0.4, 0.3]], '7d5232', 5, { e: 0.009 }),
    ...M([[-0.24, 0.2], [-0.3, -0.2], [-0.22, -0.6], [0, -0.72], [0.22, -0.6], [0.3, -0.2], [0.24, 0.2]], 'd9b48a', 6),
    ...both((s) => [...O(0.17, 0.1, '5d3a22', s * 0.27, -0.86, 7, s * 25), ...O(0.12, 0.12, '6b4429', s * 0.42, 0.86, 5), ...O(0.06, 0.06, 'c99a78', s * 0.42, 0.86, 6)]),
    ...M([[-0.5, 0.55], [-0.4, 0.86], [0, 0.98], [0.4, 0.86], [0.5, 0.55], [0.38, 0.24], [0, 0.12], [-0.38, 0.24]], '7d5232', 7, { e: 0.01 }),
    ...M([[-0.33, 0.4], [-0.2, 0.55], [0, 0.52], [0.2, 0.55], [0.33, 0.4], [0.22, 0.2], [0, 0.14], [-0.22, 0.2]], 'ecd2ad', 8), ...eyes(0.23, 0.66, 0.062, '17181c', 9),
    ...M([[-0.09, 0.5], [0.09, 0.5], [0.05, 0.4], [-0.05, 0.4]], '2b1c16', 9.5), ...pen([[-0.12, 0.3], [-0.05, 0.27], [0, 0.34], [0.05, 0.27], [0.12, 0.3]], 0.014, 0.014, '2b1c16', 9),
    ...both((s) => [0.44, 0.35].flatMap((y) => pen([[s * 0.24, y], [s * 0.56, y + (y - 0.4) * 1.2]], 0.01, 0.006, 'f6ead6', 9))),
    ...M([[-0.2, -0.22], [-0.15, -0.04], [0, 0.03], [0.15, -0.04], [0.2, -0.22], [0, -0.31]], 'f4a7a0', 8), ...[-0.1, 0, 0.1].flatMap((x) => pen([[x * 0.4, -0.28], [x, -0.03]], 0.01, 0.01, 'c9706c', 9)),
    ...both((s) => pen([[s * 0.44, 0.08], [s * 0.38, -0.12], [s * 0.17, -0.16]], 0.1, 0.075, '6b4429', 9)),
  ] },
  plains: { edge: 'b98a3c', art: () => [
    ...full('f3d9a0'), ...S([[-1.1, 0.35], [1.1, 0.35], [1.1, 1.5], [-1.1, 1.5]], '9cc4d4', 0.6), ...O(0.3, 0.3, 'fff3c9', 0.32, 0.72, 1), ...M([[-1.1, 0.7], [-0.7, 0.86], [-0.3, 0.74], [-0.1, 0.62], [-0.6, 0.56], [-1.1, 0.56]], 'f7efe2', 1.6), ...M([[0.2, 1.1], [0.6, 1.24], [1.1, 1.14], [1.1, 0.98], [0.5, 0.98]], 'f7efe2', 1.6),
    ...S([[-1.1, 0.22], [-0.62, 0.56], [-0.42, 0.42], [-0.1, 0.72], [0.3, 0.36], [0.6, 0.46], [1.1, 0.2], [1.1, 0], [-1.1, 0]], '8f9db4', 2), ...S([[-0.24, 0.6], [-0.1, 0.72], [0.06, 0.58], [-0.04, 0.6], [-0.1, 0.54], [-0.16, 0.62]], 'f7f4ee', 3),
    ...ground(0.12, 0.05, 1, 'd9a94c', 3), ...ground(-0.18, 0.08, 3, 'e8bf5c', 4), ...ground(-0.6, 0.07, 5, 'cf9438', 5),
    // A track over the fields, and a lone tree.
    ...M([[0.0, 0.02], [0.06, 0.02], [-0.06, -0.2], [0.24, -0.5], [0.2, -1.5], [-0.42, -1.5], [-0.02, -0.5], [-0.18, -0.2]], 'f7e3b2', 5.6), ...pen([[0.6, -0.12], [0.58, 0.18]], 0.035, 0.03, '6b4a2c', 6), ...M([[0.36, 0.24], [0.4, 0.44], [0.6, 0.54], [0.8, 0.44], [0.84, 0.24], [0.6, 0.14]], '6f8c3c', 7, { e: 0.008 }),
    ...[-0.88, -0.66, -0.44, 0.5, 0.7, 0.9].flatMap((x, i) => { const top = -0.62 - (i % 3) * 0.1, w = (i % 2 ? 1 : -1) * 0.07; return [...pen([[x, -1.5], [x + w * 0.4, -1.0], [x + w, top]], 0.018, 0.014, '9a6a22', 6), ...[0, 1, 2, 3].flatMap((k) => both((s) => O(0.075, 0.034, 'f7d27a', x + w * (1 - k * 0.14) + s * 0.05, top - k * 0.1, 7, s * 52))), ...O(0.034, 0.075, 'f7d27a', x + w, top + 0.06, 7)]; }),
  ] },
  pow: { edge: '1f55b8', art: () => [
    ...full('2c6fe0'), ...Array.from({ length: 12 }, (_, i) => S(move([[0, 0], [2.2, 0.2], [2.2, -0.2]], 0, 0, 1, i * 30 + 8), '4d8cf0', 1)).flat(),
    // A burst, with a glove flying out of it.
    ...S(move(star(1.02, 0.66, 13), 0, 0.02, 1, 5), '17181c', 2), ...S(move(star(0.95, 0.6, 13), 0, 0.02, 1, 5), 'f03a34', 3), ...S(move(star(0.74, 0.47, 13), 0, 0.02, 1, 18), 'ffcf2e', 4), ...S(move(star(0.52, 0.34, 11), 0, 0.02), 'fff6cf', 5),
    ...M([[-0.5, -0.62], [-0.3, -0.76], [-0.1, -0.46], [-0.28, -0.3]], 'fdfdfb', 6), ...pen([[-0.36, -0.46], [-0.16, -0.6]], 0.02, 0.02, 'd0262a', 7),
    ...M([[-0.3, -0.24], [-0.36, 0.1], [-0.16, 0.36], [0.16, 0.44], [0.42, 0.26], [0.44, -0.02], [0.22, -0.26], [-0.06, -0.42]], '17181c', 6), ...M([[-0.26, -0.23], [-0.31, 0.08], [-0.13, 0.31], [0.15, 0.39], [0.37, 0.23], [0.39, -0.01], [0.19, -0.22], [-0.06, -0.37]], 'e2282c', 7, { e: 0.01 }),
    ...M([[-0.26, 0.0], [-0.06, 0.08], [0.1, -0.02], [0.04, -0.14], [-0.16, -0.14]], 'f4574f', 8), ...pen([[0.1, 0.32], [0.16, 0.12], [0.08, 0.0]], 0.014, 0.014, '9c1519', 8.4), ...pen([[0.25, 0.25], [0.29, 0.08], [0.22, -0.06]], 0.014, 0.014, '9c1519', 8.4),
    ...[[-0.72, 0.98, 14], [0.74, 1.04, -12], [0.76, -0.98, 20], [-0.74, -1.04, 0]].flatMap(([x, y, t]) => spark(x, y, 0.17, 'ffcf2e', 3, t)),
  ] },
  cauldron: { edge: '3b2560', art: () => [
    ...full('4a2f7a'), ...O(0.72, 0.72, '6b48a8', 0, 0.5, 1), ...ground(-0.95, 0.04, 1, '2b1c48', 2),
    // Steam in curls.
    ...pen([[-0.2, 0.18], [-0.42, 0.46], [-0.16, 0.7], [-0.36, 0.98], [-0.2, 1.14]], 0.09, 0.03, 'a6ec7a', 3), ...pen([[0.2, 0.2], [0.42, 0.5], [0.14, 0.78], [0.3, 1.0]], 0.08, 0.025, '86d85c', 3),
    ...both((s) => pen([[s * 0.34, -0.8], [s * 0.44, -1.06]], 0.07, 0.05, '1f2126', 3)), ...[[-0.3, -1.02, 0.12], [0, -1.05, 0.16], [0.28, -1.02, 0.12]].flatMap(([x, y, k]) => [...M(move([[-0.7, -0.6], [-0.6, 0.3], [0, 1.4], [0.6, 0.3], [0.7, -0.6]], x, y, k), 'f47b20', 3), ...M(move([[-0.4, -0.5], [0, 0.6], [0.4, -0.5]], x, y, k), 'ffd23e', 4)]),
    ...M([[-0.6, 0.02], [-0.74, -0.32], [-0.6, -0.7], [-0.24, -0.9], [0.24, -0.9], [0.6, -0.7], [0.74, -0.32], [0.6, 0.02]], '3a3d46', 5, { e: 0.013 }), ...pen([[-0.54, -0.2], [-0.56, -0.42], [-0.44, -0.62]], 0.045, 0.03, '6c7180', 6),
    ...both((s) => pen([[s * 0.66, -0.06], [s * 0.86, -0.16], [s * 0.74, -0.32]], 0.035, 0.035, '565a66', 5)),
    ...O(0.68, 0.15, '50545f', 0, 0.06, 6, 0, { e: 0.008 }), ...O(0.57, 0.1, '7fe04e', 0, 0.08, 7), ...[[-0.3, 0.13, 0.1], [0.05, 0.17, 0.13], [0.33, 0.12, 0.08]].flatMap(([x, y, r]) => [...O(r, r, 'a6f27c', x, y, 8, 0, { f: 'gloss' }), ...O(r * 0.28, r * 0.28, 'f0ffe4', x - r * 0.3, y + r * 0.35, 9)]),
    ...[[-0.72, 0.36, 0.06], [0.66, 0.3, 0.08], [0.56, 0.86, 0.05]].flatMap(([x, y, r]) => O(r, r, 'a6f27c', x, y, 2, 0, { f: 'gloss' })), ...[[-0.74, 1.12, 0.12], [0.76, 1.1, 0.09], [-0.78, 0.72, 0.07]].flatMap(([x, y, k]) => twinkle(x, y, k, 'ffe08a')),
  ] },
  zombie: { edge: '35506a', art: () => [
    ...full('5b83a8'), ...O(0.74, 0.74, 'cfe2d8', 0, 0.42, 1), ...ground(-0.86, 0.05, 2, '3f5a3a', 2), ...[-0.76, 0.78].flatMap((x, i) => [...M([[x - 0.17, -1.0], [x - 0.17, -0.6], [x, -0.44], [x + 0.17, -0.6], [x + 0.17, -1.0]], i ? '8b93a0' : '9ba3b0', 3)]),
    ...both((s) => [...pen([[s * 0.17, -0.7], [s * 0.18, -1.02]], 0.13, 0.12, '3c4a6a', 4), ...O(0.18, 0.09, '4a382c', s * 0.2, -1.1, 5)]),
    // Arms held wide for anyone who comes.
    ...both((s) => [...pen([[s * 0.28, -0.12], [s * 0.6, -0.06], [s * 0.78, 0.2]], 0.115, 0.095, '7b5a86', 5), ...pen([[s * 0.76, 0.17], [s * 0.83, 0.3]], 0.085, 0.085, '93c06a', 6), ...[-34, 0, 34].flatMap((t) => pen([[s * 0.83, 0.32], [s * (0.83 + 0.15 * Math.sin((t * RAD))), 0.32 + 0.17 * Math.cos(t * RAD)]], 0.034, 0.03, '93c06a', 6))]),
    ...M([[-0.34, -0.02], [-0.36, -0.74], [-0.2, -0.68], [-0.08, -0.78], [0.08, -0.68], [0.22, -0.78], [0.36, -0.7], [0.34, -0.02], [0, 0.06]], '8f6a9c', 6, { e: 0.009 }), ...M(move([[0, -0.9], [-0.8, 0], [-0.75, 0.6], [-0.35, 0.72], [0, 0.35], [0.35, 0.72], [0.75, 0.6], [0.8, 0]], 0, -0.3, 0.19), 'ee5a6a', 7),
    ...M([[-0.42, 0.5], [-0.4, 0.14], [-0.2, -0.02], [0.2, -0.02], [0.4, 0.14], [0.42, 0.5], [0.3, 0.8], [-0.3, 0.8]], '9fce74', 8, { e: 0.01 }), ...M([[-0.44, 0.52], [-0.44, 0.8], [-0.2, 0.96], [0.2, 0.94], [0.44, 0.8], [0.42, 0.56], [0.28, 0.72], [0.12, 0.64], [-0.06, 0.74], [-0.26, 0.64]], '3d3a34', 9),
    ...O(0.13, 0.13, 'fdfdf6', -0.18, 0.42, 9), ...O(0.1, 0.1, 'fdfdf6', 0.19, 0.42, 9), ...O(0.045, 0.045, '1a1b1f', -0.15, 0.42, 10), ...O(0.045, 0.045, '1a1b1f', 0.17, 0.4, 10), ...pen([[-0.2, 0.15], [0, 0.09], [0.2, 0.17]], 0.03, 0.03, '40322e', 9), ...[-0.07, 0.09].flatMap((x) => S([[x - 0.03, 0.14], [x + 0.03, 0.14], [x + 0.03, 0.07], [x - 0.03, 0.07]], 'fdfdf6', 10)), ...pen([[0.26, 0.6], [0.36, 0.5]], 0.012, 0.012, '4c7a34', 9), ...both((s) => pen([[0.31 + s * 0.03, 0.55 + s * 0.05], [0.31 + s * 0.03 - 0.05, 0.55 + s * 0.05 - 0.05]], 0.01, 0.01, '4c7a34', 9.4)),
    ...[[-0.5, 1.06, 0.1], [0.46, 1.14, 0.13], [0, 1.2, 0.08]].flatMap(([x, y, k]) => M(move([[0, -0.9], [-0.8, 0], [-0.75, 0.6], [-0.35, 0.72], [0, 0.35], [0.35, 0.72], [0.75, 0.6], [0.8, 0]], x, y, k), 'ee5a6a', 3)),
  ] },
  rainbow: { edge: '1d1f4a', art: () => [
    ...full('23265c'), ...[['f0443e', 1.0], ['f78a2c', 0.88], ['fbd23a', 0.76], ['4fc75a', 0.64], ['3aa0ee', 0.52], ['8a55dc', 0.4]].flatMap(([c, k], i) => S(move(soft(star(1, 0.52, 5), 2), 0, 0.02, k, 0), c, 2 + i, { e: 0.005 })), ...S(move(star(0.24, 0.12, 5), 0, 0.02), 'fffdf2', 9, { e: 0.006 }),
    ...[[-0.74, 1.08, 0.15, 'fbd23a'], [0.7, 1.14, 0.11, '6fd2f5'], [-0.8, -0.98, 0.12, 'f58ab8'], [0.78, -1.02, 0.16, 'fbd23a'], [0.0, -1.2, 0.09, '8ee08a'], [0.86, 0.72, 0.07, 'ffffff'], [-0.86, -0.5, 0.06, 'ffffff']].flatMap(([x, y, k, c]) => spark(x, y, k, c, 2, x * 20)),
  ] },
  spice: { edge: 'a5521c', art: () => [
    ...full('e8853a'), ...O(0.84, 0.84, 'f5b05e', 0, 0.1, 1), ...ground(-0.82, 0.02, 0, '8a4a24', 2),
    ...pen([[-0.16, 0.76], [-0.28, 0.94], [-0.1, 1.08], [-0.2, 1.26]], 0.04, 0.02, 'fff1dc', 3), ...pen([[0.12, 0.78], [0.0, 0.96], [0.18, 1.1], [0.08, 1.26]], 0.04, 0.02, 'fff1dc', 3),
    // A cup with cream on top, a small pumpkin at its side.
    ...S([[-0.46, 0.3], [0.46, 0.3], [0.33, -0.86], [-0.33, -0.86]], 'fdf6ea', 4, { e: 0.009 }), ...S([[-0.435, 0.06], [0.435, 0.06], [0.37, -0.52], [-0.37, -0.52]], '8f5630', 5), ...S([[-0.54, 0.4], [0.54, 0.4], [0.5, 0.24], [-0.5, 0.24]], 'fdf6ea', 6),
    ...M([[-0.48, 0.38], [-0.48, 0.54], [-0.3, 0.6], [-0.26, 0.74], [-0.06, 0.76], [0.02, 0.88], [0.12, 0.74], [0.28, 0.72], [0.32, 0.58], [0.48, 0.54], [0.48, 0.38]], 'fffaf0', 7, { e: 0.01 }), ...[[-0.24, 0.5, 20], [0.06, 0.58, -30], [0.26, 0.48, 40], [-0.04, 0.44, 0], [0.02, 0.72, 60]].flatMap(([x, y, t]) => O(0.035, 0.014, 'b5622a', x, y, 8, t)),
    ...M(move([[0, -0.5], [-0.22, -0.5], [-0.3, 0], [0, 0.5], [0.3, 0], [0.22, -0.5]], 0, -0.23, 0.32), 'f28a2e', 6),
    ...both((s) => [...O(0.13, 0.19, 'e06a1c', 0.52 + s * 0.17, -0.82, 7), ...O(0.12, 0.2, 'f07f28', 0.52 + s * 0.08, -0.82, 8)]), ...O(0.09, 0.21, 'fa9440', 0.52, -0.82, 9), ...pen([[0.52, -0.64], [0.56, -0.52]], 0.035, 0.025, '4f7a34', 9), ...M([[0.55, -0.58], [0.72, -0.5], [0.8, -0.6], [0.68, -0.66]], '6c9c40', 9),
    ...pen([[-0.8, -0.95], [-0.42, -0.78]], 0.05, 0.05, '7a3d1c', 7), ...pen([[-0.82, -0.8], [-0.44, -0.94]], 0.05, 0.05, '96502a', 8),
    ...[[-0.72, 0.9, 30], [0.74, 0.86, -40], [0.8, 0.0, 80]].flatMap(([x, y, t]) => [...M(move([[0, 0.16], [-0.08, 0], [0, -0.14], [0.08, 0]], x, y, 1, t), 'c8431e', 3), ...pen(move([[0, 0.1], [0, -0.2]], x, y, 1, t), 0.01, 0.01, '7a2a12', 4)]),
  ] },
  scalesBlue: { edge: '173a86', art: () => [...full('10296a'), ...Array.from({ length: 10 }, (_, r) => Array.from({ length: 5 + (r % 2) }, (_, i) => { const x = (i - (4 + (r % 2)) / 2) * 0.46, y = 1.3 - r * 0.3; return S(soft(move([[0, -0.36], [-0.2, -0.16], [-0.235, 0.12], [-0.1, 0.26], [0.1, 0.26], [0.235, 0.12], [0.2, -0.16]], x, y), 2), ['2b6ad8', '3a82ec', '2459c0', '4a96f5'][(i * 3 + r * 5) % 4], 1 + (10 - r) * 0.55, { e: 0.009, f: 'gloss' }); }).flat()).flat()] },
  scalesBlack: { edge: '2a2c34', art: () => [...full('15161b'), ...Array.from({ length: 9 }, (_, r) => Array.from({ length: 4 + (r % 2) }, (_, i) => { const x = (i - (3 + (r % 2)) / 2) * 0.56, y = 1.3 - r * 0.34, t = ['3d404b', '4b4f5c', '343741'][(i * 2 + r) % 3]; return [...S(move([[0, -0.46], [-0.275, -0.02], [-0.18, 0.26], [0.18, 0.26], [0.275, -0.02]], x, y), t, 1 + (9 - r) * 0.7, { e: 0.01, f: 'gloss' }), ...S(move([[0, -0.36], [-0.035, -0.04], [0, 0.14], [0.035, -0.04]], x, y), '7d8394', 2 + (9 - r) * 0.7, { e: 0.003, f: 'gloss' })]; }).flat()).flat()] },
  flamingo: { edge: '1c8c84', art: () => [
    ...full('5fd0c0'), ...O(0.6, 0.6, 'ffe59a', -0.24, 0.62, 1), ...ground(-0.84, 0.03, 0, '2fa3a8', 2), ...[[0, -1.0, 0.5], [0.06, -1.14, 0.7]].flatMap(([x, y, a]) => O(a, 0.03, '9fe6e0', x, y, 3)),
    ...both((s) => [...pen(move([[0, 0], [s * 0.1, 0.6], [s * 0.42, 1.0]], s * 0.8, -1.3), 0.04, 0.015, '1f7d5c', 3)]), ...[[-0.78, -0.5, 40], [-0.66, -0.7, 10], [-0.9, -0.76, 70], [0.86, 0.9, 200], [0.7, 1.1, 230], [0.92, 1.2, 180]].flatMap(([x, y, t]) => M(move([[-0.32, 0], [0, 0.09], [0.32, 0], [0, -0.09]], x, y, 1, t), '2c9a6a', 3)),
    // One leg down, one drawn up.
    ...pen([[0.12, -0.3], [0.1, -0.64], [0.1, -1.02]], 0.03, 0.026, 'e0607a', 4), ...pen([[0.1, -1.02], [-0.06, -1.06]], 0.026, 0.02, 'e0607a', 4), ...pen([[0.24, -0.3], [0.34, -0.56], [0.12, -0.68]], 0.03, 0.026, 'e0607a', 5),
    ...M([[-0.24, -0.1], [-0.1, 0.12], [0.2, 0.16], [0.5, 0.02], [0.76, -0.14], [0.54, -0.28], [0.24, -0.38], [-0.1, -0.34]], 'fb87a0', 6, { e: 0.011 }), ...M([[0.0, 0.02], [0.26, 0.06], [0.52, -0.06], [0.72, -0.16], [0.44, -0.24], [0.14, -0.2]], 'f25f86', 7), ...pen([[0.14, -0.06], [0.4, -0.12]], 0.016, 0.01, 'ffb4c4', 8),
    ...pen([[-0.12, -0.14], [-0.36, 0.1], [-0.18, 0.4], [-0.08, 0.64], [-0.24, 0.86], [-0.42, 0.8]], 0.12, 0.085, 'fb87a0', 7, { e: 0.006 }), ...O(0.15, 0.13, 'fb87a0', -0.4, 0.8, 8, 0, { e: 0.008 }),
    ...M([[-0.48, 0.84], [-0.66, 0.74], [-0.68, 0.5], [-0.56, 0.6], [-0.46, 0.7]], 'fdf2e6', 8.6), ...M([[-0.64, 0.7], [-0.7, 0.58], [-0.66, 0.44], [-0.56, 0.58]], '26272c', 9.2), ...O(0.03, 0.03, '17181c', -0.42, 0.84, 10),
  ] },
  water: { edge: '134a9c', art: () => [
    ...full('1b62c8'), ...O(0.86, 0.86, '0f3f8c', 0, 0, 1), ...O(0.79, 0.79, 'bfe4fb', 0, 0, 2), ...M([[0, 0.66], [-0.2, 0.3], [-0.42, -0.1], [-0.34, -0.44], [0, -0.6], [0.34, -0.44], [0.42, -0.1], [0.2, 0.3]], '1b62c8', 3, { e: 0.012, f: 'gloss' }), ...pen([[-0.26, -0.1], [-0.24, -0.3], [-0.08, -0.44]], 0.04, 0.03, 'e6f6ff', 4),
    ...both((s) => [...pen([[-0.8, s * 1.12], [-0.4, s * 1.12 + 0.08], [0, s * 1.12], [0.4, s * 1.12 - 0.08], [0.8, s * 1.12]], 0.035, 0.035, '6fb8f2', 2)]),
  ] },
  sun: { edge: 'c98a18', art: () => [
    ...full('f0b52c'), ...O(0.86, 0.86, 'b9730e', 0, 0, 1), ...O(0.79, 0.79, 'fff4cf', 0, 0, 2), ...Array.from({ length: 8 }, (_, i) => M(move([[0.36, -0.11], [0.5, -0.09], [0.68, 0.05], [0.52, 0.06], [0.37, 0.1]], 0, 0, 1, i * 45), 'f0961c', 3)).flat(), ...O(0.31, 0.31, 'f0961c', 0, 0, 4, 0, { e: 0.013, f: 'gloss' }), ...O(0.19, 0.19, 'ffc84a', 0, 0, 5),
    ...both((s) => [-0.5, 0, 0.5].flatMap((x) => S(move([[0, 0.09], [-0.09, 0], [0, -0.09], [0.09, 0]], x, s * 1.12), 'fff4cf', 2))),
  ] },
  zen: { edge: 'a8956c', art: () => [
    ...full('ead9b4'), ...Array.from({ length: 9 }, (_, i) => pen([[-1.02, 1.3 - i * 0.32], [-0.4, 1.3 - i * 0.32 + 0.03], [0.3, 1.3 - i * 0.32 - 0.03], [1.02, 1.3 - i * 0.32]], 0.022, 0.022, 'd0bb8c', 1)).flat(),
    // Rings raked round the stones.
    ...[[0.2, 0.46, 0.66], [-0.36, -0.68, 0.52]].flatMap(([x, y, r]) => [0, 1, 2, 3].flatMap((k) => O(r - k * 0.11, (r - k * 0.11) * 0.92, k % 2 ? 'cbb584' : 'f3e6c6', x, y, 2 + k * 0.7))),
    ...M([[-0.06, 0.32], [-0.02, 0.58], [0.2, 0.7], [0.42, 0.56], [0.46, 0.34], [0.2, 0.24]], '6b6f78', 6, { e: 0.014 }), ...M([[0.04, 0.5], [0.2, 0.63], [0.34, 0.54], [0.18, 0.5]], '8d929c', 7), ...M([[-0.54, -0.74], [-0.48, -0.56], [-0.3, -0.52], [-0.18, -0.7], [-0.34, -0.82]], '575b64', 6, { e: 0.013 }), ...O(0.09, 0.07, '7d828c', -0.12, -0.84, 6, 10, { e: 0.01 }),
    ...M([[-0.05, 0.3], [0.08, 0.36], [0.3, 0.27], [0.2, 0.2], [0.04, 0.22]], '7fa04e', 7), ...[[0.7, -0.32, 20], [-0.68, 1.06, 70], [0.56, -1.1, -30]].flatMap(([x, y, t]) => [...S(move([[0, 0.2], [0.05, 0.1], [0.12, 0.14], [0.1, 0.05], [0.2, 0.02], [0.11, -0.04], [0.12, -0.1], [0, -0.07], [-0.12, -0.1], [-0.11, -0.04], [-0.2, 0.02], [-0.1, 0.05], [-0.12, 0.14], [-0.05, 0.1]], x, y, 1, t), 'd9482e', 5), ...pen(move([[0, 0.02], [0, -0.2]], x, y, 1, t), 0.012, 0.01, '9c2c1a', 6)]),
    ...pen([[0.86, -1.28], [0.24, -0.5]], 0.028, 0.028, '8a5a34', 6), ...pen([[0.08, -0.6], [0.4, -0.34]], 0.04, 0.04, '9c6a40', 7), ...[0, 1, 2, 3].flatMap((i) => pen([[0.09 + i * 0.1, -0.59 + i * 0.082], [0.02 + i * 0.1, -0.5 + i * 0.082]], 0.02, 0.016, '9c6a40', 7)),
  ] },
  panda: { edge: '4a5a78', art: () => [
    ...full('7f97bd'), ...M([[-0.8, 0.9], [-0.7, 1.16], [-0.36, 1.2], [-0.1, 1.32], [0.3, 1.24], [0.66, 1.2], [0.82, 0.96], [0.5, 0.84], [0, 0.88], [-0.5, 0.82]], 'd8e0ec', 1), ...[[-0.8, 0.5], [-0.62, 0.1], [0.74, 0.56], [0.84, 0.1], [-0.84, -0.4], [0.84, -0.42], [0.6, 0.76], [-0.5, 0.74]].flatMap(([x, y]) => pen([[x, y], [x - 0.05, y - 0.16]], 0.018, 0.018, 'c5e0f7', 1)), ...ground(-0.92, 0.02, 0, '55698e', 2), ...O(0.66, 0.07, '6f86ad', 0, -1.06, 3),
    // Slumped, chin down, its bamboo dropped.
    ...M([[-0.36, 0.0], [-0.54, -0.5], [-0.46, -0.94], [0, -1.04], [0.46, -0.94], [0.54, -0.5], [0.36, 0.0]], 'f7f6f1', 4, { e: 0.01 }), ...M([[-0.44, -0.02], [-0.5, -0.24], [0, -0.32], [0.5, -0.24], [0.44, -0.02], [0, 0.04]], '2c2e35', 5),
    ...both((s) => [...pen([[s * 0.42, -0.16], [s * 0.58, -0.5], [s * 0.5, -0.82]], 0.13, 0.11, '2c2e35', 6), ...O(0.24, 0.2, '2c2e35', s * 0.34, -0.96, 7, s * 12, { e: 0.01 }), ...O(0.1, 0.09, 'b9a9a0', s * 0.35, -0.98, 8), ...O(0.17, 0.17, '2c2e35', s * 0.42, 0.68, 6, 0, { e: 0.009 })]),
    ...M([[-0.6, 0.26], [-0.48, 0.62], [0, 0.76], [0.48, 0.62], [0.6, 0.26], [0.46, -0.06], [0, -0.18], [-0.46, -0.06]], 'fbfaf5', 8, { e: 0.012 }), ...both((s) => [...O(0.17, 0.13, '2c2e35', s * 0.27, 0.27, 9, s * -52), ...O(0.06, 0.065, 'fdfdfd', s * 0.25, 0.27, 10), ...O(0.035, 0.04, '101114', s * 0.245, 0.25, 11), ...pen([[s * 0.16, 0.5], [s * 0.36, 0.42]], 0.02, 0.016, '2c2e35', 9)]),
    ...M([[-0.08, 0.12], [0.08, 0.12], [0.04, 0.03], [-0.04, 0.03]], '2c2e35', 10), ...pen([[-0.13, -0.1], [0, -0.03], [0.13, -0.1]], 0.018, 0.018, '2c2e35', 9), ...M([[0.3, 0.14], [0.25, 0.02], [0.32, -0.05], [0.38, 0.02]], '5fb4f0', 10, { f: 'gloss' }),
    ...pen([[-0.9, -1.2], [-0.2, -1.24]], 0.045, 0.045, '6fa548', 6), ...M([[-0.5, -1.2], [-0.36, -1.08], [-0.2, -1.1], [-0.34, -1.2]], '8cc25c', 7),
  ] },
  space: { edge: '1b1e44', art: () => [
    ...full('20244f'), ...M([[-1.1, 0.2], [-0.4, 0.5], [0.3, 1.1], [1.1, 1.3], [1.1, 0.8], [0.3, 0.5], [-0.3, 0.0], [-1.1, -0.3]], '3a3580', 1), ...O(0.36, 0.36, 'e88a4a', 0.52, 0.86, 2, 0, { e: 0.012 }), ...pen([[0.22, 0.94], [0.5, 0.98], [0.78, 0.92]], 0.03, 0.03, 'f7b27a', 3), ...pen([[0.0, 0.66], [0.4, 0.72], [0.86, 0.96], [1.06, 1.12]], 0.04, 0.03, 'f6e2b0', 4),
    ...S([[-1.1, -1.5], [1.1, -1.5], [1.1, -1.12], [0.6, -0.96], [0, -0.9], [-0.6, -0.96], [-1.1, -1.12]], 'b9c0d2', 2), ...[[-0.6, -1.14, 0.14], [0.52, -1.16, 0.18], [0.0, -1.24, 0.1]].flatMap(([x, y, r]) => O(r, r * 0.45, '8d95ab', x, y, 3)),
    // The rocket, climbing.
    ...((m) => [...M(m([[-0.12, -0.6], [-0.2, -0.9], [0, -1.3], [0.2, -0.9], [0.12, -0.6]]), 'f7862a', 4), ...M(m([[-0.07, -0.6], [-0.1, -0.84], [0, -1.08], [0.1, -0.84], [0.07, -0.6]]), 'ffe066', 5), ...S(m([[-0.2, -0.2], [-0.44, -0.58], [-0.4, -0.68], [-0.14, -0.52]]), 'd8303a', 5), ...S(m([[0.2, -0.2], [0.44, -0.58], [0.4, -0.68], [0.14, -0.52]]), 'd8303a', 5),
      ...M(m([[0, 0.76], [-0.17, 0.46], [-0.24, 0.05], [-0.2, -0.4], [-0.14, -0.6], [0.14, -0.6], [0.2, -0.4], [0.24, 0.05], [0.17, 0.46]]), 'f2f4f8', 6, { e: 0.013 }), ...M(m([[0, 0.77], [-0.16, 0.48], [0, 0.42], [0.16, 0.48]]), 'd8303a', 7.5), ...S(move(round(0.12, 16), ...m([[0, 0.14]])[0]), '5b6478', 7.5), ...S(move(round(0.085, 16), ...m([[0, 0.14]])[0]), '7fd4f7', 8.5, { f: 'gloss' }), ...S(m([[-0.2, -0.3], [0.2, -0.3], [0.18, -0.4], [-0.18, -0.4]]), 'd8303a', 7.5)])((p) => move(p, -0.16, 0.06, 0.96, -20)),
    ...[[-0.76, 1.12, 0.1], [-0.3, 1.02, 0.06], [-0.84, 0.62, 0.05], [0.8, 0.2, 0.09], [0.7, -0.5, 0.06], [-0.8, -0.5, 0.08], [0.1, 1.24, 0.05]].flatMap(([x, y, k]) => twinkle(x, y, k, 'fff2c0')),
  ] },
  trying: { edge: '5a4a9c', art: () => [
    ...full('8f7fd6'), ...Array.from({ length: 6 }, (_, i) => S([[-1.2, -1.6 + i * 0.62], [1.2, -1.0 + i * 0.62], [1.2, -0.76 + i * 0.62], [-1.2, -1.36 + i * 0.62]], '9d8ee0', 1)).flat(),
    // A small star that has been through a lot, still up.
    ...both((s) => [...pen([[s * 0.16, -0.5], [s * 0.18, -0.86]], 0.05, 0.05, '3a2f6e', 3), ...O(0.13, 0.07, 'e8513c', s * 0.22, -0.92, 4)]), ...O(0.62, 0.06, '6c5cb4', 0, -1.0, 2), ...pen([[-0.5, 0.0], [-0.78, 0.1], [-0.84, 0.42]], 0.045, 0.045, '3a2f6e', 3), ...pen([[0.5, 0.0], [0.76, -0.12], [0.7, -0.36]], 0.045, 0.045, '3a2f6e', 3), ...M(move([[-0.7, -0.8], [-0.9, 0], [-0.5, 0.8], [0.4, 0.85], [0.8, 0.2], [0.6, -0.7]], -0.84, 0.5, 0.12), 'fdfaf0', 5),
    ...S(move(soft(star(0.82, 0.46, 5), 3), 0, 0.02, 1, -6), 'ffce3a', 5, { e: 0.013 }), ...eyes(0.17, 0.1, 0.065, '2b2440', 7), ...pen([[-0.17, -0.14], [-0.05, -0.1], [0.06, -0.16], [0.18, -0.12]], 0.02, 0.02, '2b2440', 7), ...both((s) => O(0.07, 0.045, 'ff9a62', s * 0.32, -0.04, 6.4)), ...M([[0.24, 0.32], [0.2, 0.22], [0.26, 0.16], [0.31, 0.22]], '7fd0f7', 8, { f: 'gloss' }),
    ...pen([[-0.24, 0.52], [0.06, 0.34]], 0.07, 0.07, 'f3c7a4', 7), ...pen([[-0.13, 0.455], [-0.05, 0.405]], 0.05, 0.05, 'fbe3cf', 8), ...pen([[-0.4, 0.96], [-0.2, 1.08], [0.0, 0.98], [0.2, 1.1], [0.42, 0.98]], 0.03, 0.03, '6c5cb4', 2),
  ] },
  penguin: { edge: '3f8fb8', art: () => [
    ...full('9bdcf2'), ...O(0.8, 0.8, 'c9eefa', 0, 0.2, 1), ...ground(-0.86, 0.05, 1, 'fbfdff', 2), ...bird(-0.1, -0.1, 1), ...cone(0.62, 0.02, 1, ['f79ac0', 'fdf0d2', '8ad8b4']), ...pen([[0.32, -0.12], [0.5, -0.2], [0.6, -0.18]], 0.1, 0.07, '2b3352', 10), ...[[-0.76, 1.1], [0.8, 1.14], [-0.8, 0.46], [0.2, 1.2], [-0.34, 1.0]].flatMap(([x, y], i) => twinkle(x, y, 0.07 + (i % 2) * 0.03, 'ffffff')),
  ] },
  globe: { edge: '14163a', art: () => [
    ...full('1a1d48'), ...[[-0.8, 1.14, 0.09], [0.72, 1.18, 0.06], [-0.4, 1.22, 0.05], [0.86, 0.86, 0.07], [-0.86, -0.92, 0.07], [0.78, -1.1, 0.1], [0.1, -1.22, 0.05], [-0.5, -1.16, 0.06]].flatMap(([x, y, k]) => twinkle(x, y, k, 'fff2c0')), ...O(0.86, 0.86, '2f6fc4', 0, 0, 1), ...O(0.79, 0.79, '2f8fe0', 0, 0, 3, 0, { e: 0.02, f: 'gloss' }),
    // Land of the Americas on one side, Africa's shoulder on the other.
    ...M([[-0.5, 0.52], [-0.24, 0.68], [0.02, 0.66], [0.0, 0.5], [-0.14, 0.42], [-0.1, 0.28], [-0.26, 0.2], [-0.32, 0.08], [-0.2, 0.02], [-0.3, 0.02], [-0.46, 0.2], [-0.6, 0.34]], '58b84c', 4.6), ...M([[-0.2, 0.0], [0.02, -0.04], [0.14, -0.18], [0.04, -0.38], [-0.08, -0.62], [-0.16, -0.62], [-0.18, -0.36], [-0.3, -0.16]], '4aa844', 4.6), ...M([[0.42, 0.42], [0.62, 0.42], [0.74, 0.2], [0.76, -0.04], [0.66, -0.3], [0.56, -0.16], [0.42, 0.08], [0.34, 0.24]], '58b84c', 4.6), ...M([[0.24, 0.7], [0.42, 0.64], [0.5, 0.52], [0.34, 0.54]], '58b84c', 4.6), ...M([[-0.24, 0.77], [0, 0.79], [0.24, 0.76], [0, 0.71]], 'f4fafd', 5), ...M([[-0.24, -0.76], [0, -0.7], [0.24, -0.76], [0, -0.79]], 'f4fafd', 5),
    ...pen([[-0.66, 0.02], [-0.44, 0.0], [-0.34, -0.06]], 0.04, 0.025, 'f4fafd', 5.6), ...pen([[0.14, 0.26], [0.34, 0.32], [0.56, 0.28]], 0.035, 0.02, 'f4fafd', 5.6), ...pen([[0.2, -0.46], [0.4, -0.5], [0.5, -0.46]], 0.035, 0.02, 'f4fafd', 5.6),
    // The way right round it, and the little ship that proves it.
    ...pen([[-0.98, -0.26], [-0.6, -0.44], [0, -0.42], [0.6, -0.16], [0.98, 0.2]], 0.02, 0.02, 'ffcf4a', 7), ...S(move([[-0.12, 0.02], [0.12, 0.02], [0.07, -0.07], [-0.07, -0.07]], 0.32, -0.24, 1.3, 20), 'd8452e', 8), ...S(move([[0, 0.03], [0, 0.2], [0.11, 0.03]], 0.32, -0.24, 1.3, 20), 'ffffff', 8),
  ] },
  alpaca: { edge: 'b4567a', art: () => [
    ...full('f59ab4'), ...O(0.78, 0.78, 'ffd0c0', 0, 0.3, 1), ...S([[-1.1, -0.6], [-0.7, 0.0], [-0.4, -0.3], [0.1, 0.16], [0.56, -0.28], [0.8, -0.08], [1.1, -0.5], [1.1, -1], [-1.1, -1]], 'd8708c', 2), ...ground(-0.78, 0.05, 1, '7cbf6a', 3),
    ...[[-0.24, 0], [-0.08, 1], [0.24, 0], [0.4, 1]].flatMap(([x, b]) => [...pen([[x, -0.6], [x, -1.04]], 0.075, 0.06, b ? 'f6ead6' : 'e2d0b4', b ? 5 : 4), ...O(0.06, 0.04, '5a4636', x, -1.09, 6)]),
    // Wool in soft lumps.
    ...M([[-0.4, -0.2], [-0.46, -0.44], [-0.32, -0.68], [-0.08, -0.72], [0.14, -0.76], [0.36, -0.7], [0.54, -0.6], [0.62, -0.38], [0.5, -0.16], [0.24, -0.1], [-0.1, -0.06]], 'fbf2e2', 6, { e: 0.013 }), ...O(0.1, 0.12, 'fbf2e2', 0.62, -0.24, 7), ...M([[-0.46, -0.2], [-0.48, 0.2], [-0.42, 0.54], [-0.08, 0.54], [-0.02, 0.2], [0.02, -0.2]], 'fbf2e2', 7, { e: 0.012 }),
    ...both((s) => [...M(move([[-0.07, 0], [-0.08, 0.2], [0, 0.36], [0.08, 0.2], [0.07, 0]], -0.25 + s * 0.19, 0.84, 1, -s * 14), 'efdfc6', 7), ...M(move([[-0.03, 0.04], [0, 0.26], [0.03, 0.04]], -0.25 + s * 0.19, 0.84, 1, -s * 14), 'f2a8a0', 8)]),
    ...M([[-0.55, 0.62], [-0.5, 0.88], [-0.25, 0.98], [0.0, 0.88], [0.05, 0.62], [-0.06, 0.38], [-0.25, 0.3], [-0.44, 0.38]], 'fbf2e2', 9, { e: 0.013 }), ...M([[-0.46, 0.94], [-0.36, 1.08], [-0.22, 1.12], [-0.08, 1.04], [-0.02, 0.9], [-0.14, 0.8], [-0.26, 0.86], [-0.38, 0.8]], 'fffaf0', 10), ...M([[-0.38, 0.56], [-0.25, 0.64], [-0.12, 0.56], [-0.14, 0.4], [-0.25, 0.34], [-0.36, 0.4]], 'efdcc0', 10), ...both((s) => [...O(0.05, 0.058, '1c1a1e', -0.25 + s * 0.17, 0.7, 11, 0, { f: 'gloss' }), ...O(0.018, 0.018, 'ffffff', -0.265 + s * 0.17, 0.72, 12), ...O(0.05, 0.032, 'f7a8a0', -0.25 + s * 0.21, 0.58, 10.6)]), ...O(0.05, 0.032, '6a4c40', -0.25, 0.53, 11), ...pen([[-0.32, 0.45], [-0.25, 0.43], [-0.18, 0.45]], 0.012, 0.012, '6a4c40', 11),
    // A woven blanket with tassels.
    ...M([[0.08, -0.08], [0.06, -0.5], [0.44, -0.48], [0.42, -0.1]], 'e0483c', 8), ...[['ffcf4a', -0.2], ['3fa8a0', -0.3], ['ffcf4a', -0.4]].flatMap(([c, y]) => S([[0.08, y + 0.03], [0.43, y + 0.03], [0.43, y - 0.03], [0.07, y - 0.03]], c, 9)), ...[0.1, 0.18, 0.26, 0.34, 0.42].flatMap((x) => pen([[x, -0.5], [x, -0.58]], 0.018, 0.018, 'ffcf4a', 8)), ...[['3fa8a0', 0.02], ['ffcf4a', -0.06], ['e0483c', -0.14]].flatMap(([c, y]) => pen([[-0.47, y + 0.03], [-0.24, y - 0.04], [-0.01, y + 0.03]], 0.026, 0.026, c, 9)),
    ...[[-0.8, -1.02], [0.78, -1.0], [-0.62, -1.22], [0.62, -1.24]].flatMap(([x, y]) => [...[0, 72, 144, 216, 288].flatMap((t) => O(0.04, 0.03, 'fff4d0', x + 0.05 * Math.cos(t * RAD), y + 0.05 * Math.sin(t * RAD), 5, t)), ...O(0.03, 0.03, 'f0a030', x, y, 6)]),
  ] },
  yeet: { edge: '147a78', art: () => [
    ...full('28b0a4'), ...[0, 1, 2, 3, 4].flatMap((i) => S([[-1.2, -1.1 + i * 0.5], [1.2, -0.3 + i * 0.5], [1.2, -0.08 + i * 0.5], [-1.2, -0.88 + i * 0.5]], '3cc4b4', 1)), ...ground(-0.98, 0.015, 0, '14605e', 2),
    // Someone lets fly: the box goes over the top.
    ...pen([[-0.36, -0.42], [-0.62, -0.7], [-0.72, -1.02]], 0.115, 0.09, '34406e', 4), ...pen([[-0.24, -0.42], [0.02, -0.66], [0.2, -1.0]], 0.115, 0.09, '3f4d84', 5), ...O(0.15, 0.07, 'fdfdf8', -0.68, -1.08, 5), ...O(0.15, 0.07, 'fdfdf8', 0.27, -1.06, 6),
    ...pen([[-0.2, 0.06], [-0.52, 0.0], [-0.72, -0.24]], 0.08, 0.065, 'e8a47c', 4), ...M([[-0.48, -0.4], [-0.36, 0.02], [-0.12, 0.22], [0.1, 0.12], [0.06, -0.16], [-0.12, -0.5]], 'ffcf3a', 6, { e: 0.01 }), ...pen([[0.0, 0.1], [0.26, 0.28], [0.44, 0.54]], 0.095, 0.075, 'ffcf3a', 7), ...pen([[0.42, 0.5], [0.56, 0.68]], 0.07, 0.07, 'e8a47c', 7.5), ...O(0.2, 0.22, 'e8a47c', 0.03, 0.42, 8, -12, { e: 0.01 }), ...M([[-0.18, 0.4], [-0.2, 0.62], [0.02, 0.72], [0.22, 0.6], [0.16, 0.52], [0.0, 0.54], [-0.08, 0.36]], '4a2c22', 9), ...O(0.026, 0.03, '1c1a1e', 0.12, 0.44, 9.5), ...O(0.045, 0.055, '8c2f2c', 0.14, 0.32, 9.5),
    ...[[0.36, 1.14, 0.1, 0.5], [0.16, 0.98, 0.2, 0.62]].flatMap(([a, b, c, d]) => pen([[c - 0.4, d + 0.2], [a - 0.24, b - 0.02], [a + 0.12, b]], 0.008, 0.03, 'eafffa', 3)), ...S(move([[-0.17, -0.22], [0.17, -0.22], [0.17, 0.22], [-0.17, 0.22]], 0.68, 1.02, 1, -28), 'e8413c', 5, { e: 0.008 }), ...S(move([[-0.17, 0.08], [0.17, 0.08], [0.17, 0.22], [-0.17, 0.22]], 0.68, 1.02, 1, -28), 'fbe9d2', 6), ...[[0.9, 0.66, 20], [0.36, 0.86, -40], [0.84, 0.4, 60]].flatMap(([x, y, t]) => S(move([[-0.07, -0.1], [0.07, -0.1], [0.07, 0.1], [-0.07, 0.1]], x, y, 1, t), 'fdfdf8', 5)),
  ] },
  drop: { edge: '3c4048', art: () => [
    ...full('6b7280'), ...S([[-1.1, -0.86], [1.1, -0.86], [1.1, -1.5], [-1.1, -1.5]], '4b505c', 1), ...S([[-0.62, 1.5], [0.62, 1.5], [0.98, -0.86], [-0.98, -0.86]], '828a99', 1), ...O(0.66, 0.08, '383c46', 0, -1.1, 2),
    // Two lost, and the whole deck goes in the bin.
    ...both((s) => [...O(0.21, 0.21, '2c2f38', s * 0.3, 1.08, 2), ...O(0.165, 0.165, 'd8403c', s * 0.3, 1.08, 3, 0, { e: 0.009 }), ...pen([[s * 0.3 - 0.07, 1.04], [s * 0.3, 1.09], [s * 0.3 + 0.07, 1.04]], 0.02, 0.02, 'fff0ec', 4)]),
    ...[[-0.24, 0.6, 24, 'e8a838'], [0.18, 0.7, -18, '3a7bd8'], [0.0, 0.36, 8, '9c4fc4'], [0.34, 0.3, -40, '3aa868'], [-0.32, 0.18, 48, 'e0584a']].flatMap(([x, y, t, c], i) => { const k = [[-0.13, -0.18], [0.13, -0.18], [0.13, 0.18], [-0.13, 0.18]]; return [...S(move(k, x, y, 1, t), 'fbf8f0', 3 + i * 1.1), ...S(move(k, x, y, 0.8, t), c, 4 + i * 1.1)]; }),
    ...S([[-0.5, 0.0], [0.5, 0.0], [0.38, -1.08], [-0.38, -1.08]], '3e5a72', 9, { e: 0.01 }), ...[-0.3, -0.1, 0.1, 0.3].flatMap((x) => pen([[x, -0.14], [x * 0.78, -0.98]], 0.026, 0.022, '2b4256', 10)), ...S([[-0.58, 0.08], [0.58, 0.08], [0.54, -0.06], [-0.54, -0.06]], '56789a', 11, { e: 0.008 }),
    ...pen([[-0.84, 0.46], [-0.84, 0.2]], 0.016, 0.016, 'c6ccd8', 2), ...pen([[-0.7, 0.7], [-0.7, 0.46]], 0.016, 0.016, 'c6ccd8', 2), ...pen([[0.76, 0.66], [0.76, 0.4]], 0.016, 0.016, 'c6ccd8', 2),
  ] },
  unicorn: { edge: '7a5ac8', art: () => [
    ...full('bfe6fb'), ...['f0544e', 'f8983c', 'fbd84a', '66c86a', '4aa4ee', '9a6ae0'].flatMap((c, i) => O(1.12 - i * 0.12, 1.12 - i * 0.12, c, 0, -0.34, 1 + i * 0.6)), ...O(0.4, 0.4, 'd9f1fd', 0, -0.34, 5), ...both((s) => [[0.62, -0.92, 0.3], [0.9, -0.8, 0.3], [0.34, -1.04, 0.28]].flatMap(([x, y, r]) => O(r, r, 'fdfeff', s * x, y, 6))), ...S([[-1.1, -1.0], [1.1, -1.0], [1.1, -1.5], [-1.1, -1.5]], 'f3f7fd', 6.7),
    // Neck and head, a curling mane, a gold horn.
    ...M([[0.4, -1.3], [0.46, -0.7], [0.36, -0.2], [0.24, 0.3], [0.0, 0.5], [-0.24, 0.34], [-0.52, 0.02], [-0.6, -0.16], [-0.5, -0.3], [-0.3, -0.24], [-0.1, -0.12], [-0.12, -0.5], [-0.26, -0.9], [-0.3, -1.3]], 'fdfbff', 7, { e: 0.013 }), ...M([[-0.6, -0.12], [-0.6, -0.24], [-0.48, -0.3], [-0.4, -0.18], [-0.48, -0.06]], 'f7c4d8', 8), ...O(0.022, 0.03, 'b0708c', -0.52, -0.16, 9),
    ...M([[0.08, 0.42], [0.12, 0.68], [0.24, 0.42]], 'fdfbff', 8), ...M([[0.12, 0.44], [0.14, 0.58], [0.2, 0.42]], 'f7c4d8', 9), ...S([[-0.2, 0.36], [-0.34, 0.96], [-0.02, 0.44]], 'f6c33a', 8, { e: 0.008, f: 'metal' }), ...[0, 1, 2].flatMap((i) => pen([[-0.21 - i * 0.035, 0.5 + i * 0.13], [-0.09 - i * 0.06, 0.54 + i * 0.13]], 0.014, 0.014, 'c98a1c', 9)),
    ...pen([[-0.24, 0.08], [-0.17, 0.02], [-0.09, 0.08]], 0.02, 0.02, '3a2f5c', 9), ...O(0.07, 0.045, 'fbb0cc', -0.3, -0.1, 8.6), ...[['f0609c', 0.06, 0.44, 0], ['f8983c', 0.24, 0.3, 0.06], ['fbd84a', 0.32, 0.04, 0.1], ['5cc88a', 0.4, -0.24, 0.12], ['5a9cf0', 0.44, -0.54, 0.12]].flatMap(([c, x, y], i) => pen([[x, y], [x + 0.2, y - 0.02], [x + 0.26, y - 0.24], [x + 0.12, y - 0.4]], 0.1, 0.03, c, 9 + i * 0.5)), ...pen([[-0.02, 0.48], [-0.14, 0.32], [-0.06, 0.2]], 0.07, 0.025, '9a6ae0', 9), ...[[-0.8, 1.12, 0.1], [0.8, 1.16, 0.08], [0.1, 1.2, 0.07]].flatMap(([x, y, k]) => spark(x, y, k, 'fff2a0', 5)),
  ] },
  lolly: { edge: '2f6ea8', art: () => [
    ...full('4a9ad8'), ...O(0.3, 0.3, 'ffe28a', -0.64, 0.98, 1), ...S([[-1.1, -0.5], [-0.7, 0.24], [-0.44, -0.06], [-0.1, 0.36], [0.36, -0.2], [0.74, 0.2], [1.1, -0.3], [1.1, -1], [-1.1, -1]], 'd4eefb', 1), ...ground(-0.74, 0.05, 3, 'fbfdff', 2), ...bird(0.18, -0.16, 0.96, 1), ...pen([[-0.24, -0.2], [-0.44, 0.0], [-0.5, 0.16]], 0.1, 0.07, '2b3352', 10),
    ...pen([[-0.52, 0.06], [-0.52, 0.34]], 0.035, 0.035, 'e2bd84', 8), ...S(move(rounded([[-0.19, -0.3, 0.05], [0.19, -0.3, 0.05], [0.19, 0.34, 0.18], [-0.19, 0.34, 0.18]]), -0.52, 0.6), 'f2607e', 9, { e: 0.011, f: 'gloss' }), ...S([[-0.7, 0.62], [-0.34, 0.62], [-0.34, 0.46], [-0.7, 0.46]], 'fdf2d8', 10), ...both((s) => pen([[-0.52 + s * 0.07, 0.72], [-0.52 + s * 0.07, 0.8]], 0.022, 0.022, 'ffc4d0', 10)), ...[[0.7, 1.12], [0.3, 1.24], [0.84, 0.7], [-0.1, 1.06]].flatMap(([x, y]) => O(0.045, 0.045, 'ffffff', x, y, 2)),
  ] },
  whale: { edge: '0f2f5a', art: () => [
    ...full('f7a85c'), ...O(0.5, 0.5, 'ffe08a', 0.3, 0.86, 1), ...ground(0.36, 0.04, 0, '3f93c4', 2), ...ground(-0.94, 0.05, 2, '16406f', 8),
    // The whale fills the sea; the boat is a crumb above it.
    ...M([[-0.94, -0.2], [-0.86, 0.16], [-0.5, 0.34], [0.0, 0.34], [0.4, 0.16], [0.66, -0.1], [0.8, -0.1], [0.9, 0.12], [0.98, 0.02], [0.9, -0.28], [0.62, -0.5], [0.2, -0.7], [-0.4, -0.76], [-0.8, -0.56]], '24507f', 4, { e: 0.016 }), ...M([[0.76, -0.06], [0.72, 0.2], [0.54, 0.3], [0.7, 0.36], [0.86, 0.22], [1.0, 0.34], [1.04, 0.2], [0.92, 0.0]], '24507f', 5), ...M([[-0.92, -0.28], [-0.5, -0.24], [-0.1, -0.36], [0.24, -0.66], [-0.36, -0.76], [-0.78, -0.58]], 'dfeaf2', 5), ...[0, 1, 2, 3].flatMap((i) => pen([[-0.84 + i * 0.05, -0.38 - i * 0.075], [-0.44 + i * 0.05, -0.38 - i * 0.075], [-0.06 + i * 0.03, -0.44 - i * 0.07]], 0.012, 0.012, '9fb8cc', 6)), ...M([[-0.3, -0.36], [-0.04, -0.44], [0.06, -0.82], [-0.2, -0.7]], '1b3f68', 7), ...O(0.042, 0.042, '0e1420', -0.56, -0.12, 6), ...O(0.016, 0.016, 'ffffff', -0.57, -0.105, 7), ...both((s) => pen([[-0.4, 0.34], [-0.4 + s * 0.05, 0.58], [-0.4 + s * 0.2, 0.62], [-0.4 + s * 0.24, 0.5]], 0.034, 0.022, 'd6f0fb', 3)),
    ...S([[0.42, 0.44], [0.7, 0.44], [0.64, 0.36], [0.48, 0.36]], 'd8452e', 4), ...S([[0.56, 0.46], [0.56, 0.66], [0.68, 0.46]], 'ffffff', 4),
  ] },
};
/** The penguin, standing at x, y. */
function bird(x, y, k, up) {
  const m = (p) => move(p, x, y, k), o = (a, b, c, u, v, l, t = 0, q) => O(a * k, b * k, c, x + u * k, y + v * k, l, t, q);
  return [
    ...both((s) => o(0.18, 0.08, 'f79a2c', s * 0.2, -0.86, 4, s * 8)), ...(up ? [] : pen(m([[-0.38, -0.02], [-0.56, -0.24], [-0.56, -0.44]]), 0.1 * k, 0.06 * k, '2b3352', 4)), ...(up ? pen(m([[0.38, -0.02], [0.56, -0.24], [0.56, -0.44]]), 0.1 * k, 0.06 * k, '2b3352', 4) : []), ...M(m([[-0.3, 0.7], [0, 0.82], [0.3, 0.7], [0.42, 0.42], [0.46, -0.1], [0.46, -0.56], [0.26, -0.84], [-0.26, -0.84], [-0.46, -0.56], [-0.46, -0.1], [-0.42, 0.42]]), '2b3352', 5, { e: 0.013 }),
    ...M(m([[-0.3, 0.52], [-0.14, 0.6], [0, 0.5], [0.14, 0.6], [0.3, 0.52], [0.3, 0.3], [0.34, -0.1], [0.34, -0.5], [0.2, -0.76], [-0.2, -0.76], [-0.34, -0.5], [-0.34, -0.1], [-0.3, 0.3]]), 'fbfcff', 6), ...both((s) => [...o(0.056, 0.066, '17181c', s * 0.17, 0.42, 7, 0, { f: 'gloss' }), ...o(0.02, 0.02, 'ffffff', s * 0.17 - 0.016, 0.445, 8), ...o(0.065, 0.04, 'f9b0b8', s * 0.26, 0.29, 7)]), ...M(m([[-0.1, 0.34], [0, 0.38], [0.1, 0.34], [0, 0.22]]), 'f79a2c', 8, { e: 0.008 }), ...pen(m([[-0.36, 0.14], [0, 0.05], [0.36, 0.14]]), 0.065 * k, 0.065 * k, 'e8484e', 8), ...pen(m([[-0.16, 0.06], [-0.2, -0.22]]), 0.06 * k, 0.07 * k, 'd23a42', 9),
  ];
}
/** An ice cream: a cone and scoops. */
function cone(x, y, k, scoops) {
  return [...S(move([[-0.17, 0], [0.17, 0], [0, -0.52]], x, y, k), 'e0a254', 8, { e: 0.008 }), ...pen(move([[-0.11, -0.04], [0.05, -0.32]], x, y, k), 0.009, 0.009, 'b87a34', 9), ...pen(move([[0.11, -0.04], [-0.05, -0.32]], x, y, k), 0.009, 0.009, 'b87a34', 9), ...scoops.flatMap((c, i) => O((0.21 - i * 0.02) * k, (0.18 - i * 0.015) * k, c, x, y + (0.1 + i * 0.22) * k, 9 + i * 0.6, 0, { e: 0.011 })), ...O(0.05 * k, 0.05 * k, 'd8283c', x, y + (0.07 + scoops.length * 0.22) * k, 11, 0, { f: 'gloss' })];
}

/* ------------------------------------------------------------- Sleeves */

const W = 2 * U + 0.026, H = 2 * TALL * U + 0.026;
/** One sleeve: the picture on +z, on -z the clear pocket with its folded-back lip. `plain`: only its colours. */
const sleeve = ({ edge, art }, plain) => [
  cut(rect(W, H, 0.02), 0.012, edge, [0, 0, 0], { e: 0.003, f: 'satin' }), ...(plain ? [] : art()),
  cut(rect(W - 0.03, H - 0.03, 0.015), 0.004, mix(edge, 'ffffff', 0.72), [0, 0, -0.0068], { e: 0.001, f: 'satin' }), cut(rect(W, H - 0.03, 0.02), 0.006, 'dfeaf5', [0, -0.015, -0.0125], { e: 0.001, f: 'clear' }), ...[1, -1].map((s) => box([0.008, H - 0.04, 0.006, 0.002], mix(edge, 'ffffff', 0.35), [s * (W / 2 - 0.007), -0.01, -0.0115])),
];
/** Leaning back by `t` degrees about its foot, which is on the table. */
const lean = (parts, x, z, t = 14, roll = 0, yaw = 0, h = H, w = W) => { const a = Math.abs(roll) * RAD; return pose(pose(parts, [0, ((h / 2) * Math.cos(a) + (w / 2) * Math.sin(a)) * Math.cos(t * RAD) + 0.008, 0], [-t, 0, roll]), [x, 0, z], [0, yaw, 0]); };
/** A squared stack of n sleeves, its foot at 0, along +y. */
const stack = ({ edge }, high) => [box([W - 0.004, high, H - 0.004, 0.008], edge, [0, high / 2, 0], { f: 'satin' }), ...Array.from({ length: Math.round(high / 0.03) - 1 }, (_, i) => box([W + 0.002, 0.004, H + 0.002, 0.001], mix(edge, 'ffffff', i % 2 ? 0.55 : 0.3), [0, (i + 1) * 0.03, 0]))];
/** The rest of the pack, stood on its edge: a pocket on its back like every other. Its front is at z. */
const standing = (a, high, x, z, yaw = 0) => pose([...pose(stack(a, high), [0, H / 2, -high], [90, 0, 0]), ...pose(sleeve(a, true), [0, H / 2 + 0.002, -high - 0.004]), ...pose(sleeve(a, true), [0, H / 2 + 0.002, 0.004])], [x, 0, z], [0, yaw, 0]);
/** A picture's ground without what stands on it, for a sleeve that is nearly hidden. */
const ground0 = (a) => ({ ...a, art: () => a.art().filter((p) => p.at[2] + p.d / 2 < 0.0285) });
/** Four ways to lay fifty sleeves out. */
const SPREAD = {
  // Fanned like a hand of cards against the rest of the pack.
  fan: (a, whole) => {
    const hand = [0, 1, 2, 3, 4].flatMap((i) => { const t = (i - 2) * 15, k = Math.abs(t) * RAD, v = i - 2; return pose(sleeve(Math.abs(v) < 2 || whole ? a : ground0(a)), [Math.sin(t * RAD) * 0.92, (H / 2) * Math.cos(k) + (W / 2) * Math.sin(k), -Math.abs(v) * 0.072 - (v > 0 ? 0.036 : 0)], [0, 0, -t]); });
    return { parts: [...pose(hand, [0, 0.036, 0.27], [-13, 0, 0]), ...standing(a, 0.22, 0, -0.14)], view: [-0.3, 0.16] };
  },
  // A pile, one stood against it, two slid off the top.
  pile: (a) => ({ parts: [
    ...pose(stack(a, 0.5), [0.1, 0, -0.36], [0, 5, 0]), ...pose(sleeve(a), [0.1, 0.51, -0.36], [-90, 0, 5]), ...lean(sleeve(a), -0.14, 0.44, 19, 0, 3), ...pose(sleeve(a, true), [0.44, 0.02, 0.32], [-90, 0, -12]), ...pose(sleeve(a), [0.54, 0.05, 0.44], [-90, 0, -27]),
  ], view: [-0.34, 0.34] }),
  // One behind the other, each stepping aside to show itself.
  file: (a) => ({ parts: [...standing(a, 0.24, 0.3, -0.32), ...[[0.52, -0.09], [0.16, -0.022], [-0.2, 0.046]].flatMap(([x, z]) => lean(sleeve(a), x, z, 13))], view: [-0.3, 0.18] }),
  // Two stood half turned to each other, half a pack behind each, a few lying in front.
  sweep: (a) => ({ parts: [
    ...[1, -1].flatMap((s) => pose([...standing(a, 0.12, 0, -0.22), ...lean(sleeve(a), 0, 0.02, 12)], [s * 0.4, 0, 0], [0, -s * 16, 0])),
    ...pose(sleeve(a, true), [0.06, 0.02, 0.62], [-90, 0, 82]), ...pose(sleeve(a), [-0.02, 0.05, 0.68], [-90, 0, 97]),
  ], view: [-0.24, 0.3] }),
};

/* ----------------------------------------------------------- Card boxes */

/** A folding card box: one sheet, a lid that swings over the back and tucks its lip down the front. */
const cardBox = ({ edge, art }, { side, back, open = false }) => {
  const k = 1.14, w = W * k + 0.05, h = H * k + 0.04, d = 0.56, t = 0.016, m = d / 2;
  const picture = art().map((p) => ({ ...p, p: p.p.map((q) => q.map((v) => +(v * k).toFixed(4))), at: [0, h / 2 - 0.004, m + p.at[2] - 0.005] }));
  const lid = [box([w + 0.012, t, d + 0.018, 0.006], edge, [0, h + t / 2, 0]), box([w - 0.12, 0.004, d - 0.1, 0.001], side, [0, h + t + 0.001, 0]), cut(rounded([[-w / 2 + 0.03, 0], [w / 2 - 0.03, 0], [w / 2 - 0.03, -0.18, 0.12], [-w / 2 + 0.03, -0.18, 0.12]].reverse()), 0.01, mix(edge, 'ffffff', 0.2), [0, h, m - 0.026], { e: 0.002 }), ...[1, -1].map((s) => box([0.01, 0.1, d - 0.1, 0.004], mix(edge, 'ffffff', 0.2), [s * (w / 2 - 0.022), h - 0.05, 0]))];
  return {
    parts: [
      box([w, h, t, 0.006], edge, [0, h / 2, m - t / 2]), box([w, h, t, 0.006], edge, [0, h / 2, -m + t / 2]), ...[1, -1].map((s) => box([t, h, d, 0.006], edge, [s * (w / 2 - t / 2), h / 2, 0])), box([w, t, d, 0.006], edge, [0, t / 2, 0]),
      ...picture, ...pose(back(w, h), [0, h / 2, -m], [0, 180, 0]),
      ...[1, -1].flatMap((s) => pose([cut(rect(d - 0.07, h - 0.07, 0.03), 0.008, side, [0, 0, 0.001], { e: 0.002 })], [s * (w / 2), h / 2, 0], [0, s * 90, 0])),
      // The deck in its sleeves, and the divider.
      box([w - 0.07, h - 0.12, d - 0.14, 0.008], 'f3efe6', [0, t + (h - 0.12) / 2, -0.02], { f: 'matte' }), ...Array.from({ length: 9 }, (_, i) => box([w - 0.066, h - 0.116, 0.005, 0.001], 'b8b2a6', [0, t + (h - 0.12) / 2, -0.2 + i * 0.045])), box([w - 0.06, h - 0.06, 0.012, 0.004], side, [0, t + (h - 0.06) / 2, 0.215]),
      ...j(0, open ? pose(lid.map((p) => ({ ...p, at: [p.at[0], p.at[1] - h, p.at[2] + m] })), [0, h, -m], [-112, 0, 0]) : lid),
    ],
    joints: [{ label: open ? 'Close the lid' : 'Open the lid', at: [0, h, -m], axis: [1, 0, 0], by: open ? 112 : -112 }], view: [-0.5, 0.2],
  };
};
const u = (p, k) => p.map((q) => ({ ...q, p: q.p.map((v) => v.map((n) => +(n * k).toFixed(4))), at: [0, 0, q.at[2]] }));

/* ------------------------------------------------------- Pockets, cases */

/** A bar with a crisp edge, far lighter than a round one: for cases with many. */
const bar = ([w, h, d], c, at, o = {}) => cut(rect(w, h), d, c, at, { e: Math.min(0.008, w / 5, h / 5, d / 5), ...o });

const seam = (w, h, c, z) => [[0, h / 2, w, 0.008], [0, -h / 2, w, 0.008], [w / 2, 0, 0.008, h], [-w / 2, 0, 0.008, h]].map(([x, y, a, b]) => box([a, b, 0.006, 0.002], c, [x, y, z], { f: 'matte' }));
/** A blank card of our own to stand in a window: a hill and a sun, or a moon. */
const guest = (w, h, night) => [box([w, h, 0.012, 0.015], 'f6f1e4', [0, 0, 0]), box([w - 0.05, h - 0.05, 0.01, 0.01], night ? '28306a' : '7cc4e4', [0, 0, 0.004]), cyl([0.075, 0.075, 0.01, 0.002], night ? 'f4eec8' : 'ffd650', [w * 0.18, h * 0.2, 0.006], { r: FACE }), cut([[-w / 2 + 0.025, -h / 2 + 0.025], [w / 2 - 0.025, -h / 2 + 0.025], [w / 2 - 0.025, -h * 0.06], [w * 0.16, h * 0.02], [-w * 0.08, -h * 0.14], [-w * 0.26, h * 0.04], [-w / 2 + 0.025, -h * 0.1]], 0.01, night ? '4c4a9c' : '5cab58', [0, 0, 0.007], { e: 0.002 })];
/** Patchcraft pocket: a sewn holder for one card, a window with a thumb notch, a zip at the top, hooks on its back. */
const pocket = (c, light, dark, night) => [
  cut(rect(0.84, 1.14, 0.07), 0.06, c, [0, 0, 0], { e: 0.02, f: 'cloth' }), ...seam(0.77, 1.07, light, 0.031), box([0.68, 0.94, 0.01, 0.02], dark, [0, -0.02, 0.028]), ...pose(guest(0.6, 0.84, night), [0, -0.03, 0.034]),
  cut(rounded([[-0.34, -0.49, 0.03], [0.34, -0.49, 0.03], [0.34, 0.45, 0.03], [0.13, 0.45], [0.1, 0.36, 0.05], [-0.1, 0.36, 0.05], [-0.13, 0.45], [-0.34, 0.45, 0.03]]), 0.008, 'dfeaf5', [0, 0, 0.05], { e: 0.002, f: 'clear' }), ...[[0, -0.495, 0.7, 0.03], [-0.345, -0.02, 0.03, 0.96], [0.345, -0.02, 0.03, 0.96]].map(([x, y, w, h]) => box([w, h, 0.02, 0.006], mix(c, 'ffffff', 0.1), [x, y, 0.048], { f: 'cloth' })),
  box([0.74, 0.012, 0.012, 0.004], light, [0, 0.51, 0.032]), ...Array.from({ length: 25 }, (_, i) => box([0.012, 0.03, 0.01, 0.002], 'aeb4c0', [-0.36 + i * 0.03, 0.51, 0.034], { f: 'metal' })), box([0.05, 0.05, 0.03, 0.01], 'c9ced8', [0.33, 0.51, 0.045], { f: 'metal' }), cut(rect(0.034, 0.12, 0.015), 0.012, 'c9ced8', [0.33, 0.45, 0.066], { e: 0.003, f: 'metal' }),
  cut(rect(0.7, 0.98, 0.04), 0.02, dark, [0, 0, -0.036], { e: 0.004, f: 'rubber' }), ...Array.from({ length: 13 }, (_, i) => box([0.62, 0.02, 0.014, 0.004], mix(dark, 'ffffff', 0.16), [0, -0.42 + i * 0.07, -0.046], { f: 'rubber' })),
];
const patch = (pts, rim, c, on) => [cut(pts(1), 0.05, rim, [0, 0, 0], { e: 0.018, f: 'plush' }), cut(pts(0.84), 0.02, c, [0, 0, 0.022], { e: 0.006, f: 'cloth' }), ...on, cut(pts(0.86), 0.012, '2a2c31', [0, 0, -0.027], { e: 0.002, f: 'rubber' })];
const patches = [
  patch((k) => round(0.2 * k, 28), 'f0b63c', '3a5fb0', [cut(star(0.12, 0.055, 5), 0.03, 'fff3d0', [0, 0, 0.034], { e: 0.008, f: 'plush' })]),
  patch((k) => soft([[0, -0.21], [-0.17, -0.02], [-0.18, 0.12], [-0.08, 0.17], [0, 0.1], [0.08, 0.17], [0.18, 0.12], [0.17, -0.02]].map((p) => p.map((v) => v * k)), 3), 'fdf3ee', 'd8404a', [cut(rect(0.13, 0.03, 0.01), 0.012, 'fdf3ee', [0, 0.03, 0.034], { e: 0.003, r: [0, 0, 24], f: 'plush' })]),
];

/** A case for graded cards: a hard shell lined with foam, slabs standing in its slots, clear slabs with cards of our own. */
const vault = () => {
  const w = 1.5, d = 0.86, h = 0.62, c = '34373f', slab = (x, z, night) => pose([bar([0.5, 0.8, 0.05], 'e4eef8', [0, 0, 0], { f: 'clear' }), ...[[0, 0.385, 0.5, 0.03], [0, -0.385, 0.5, 0.03], [0.235, 0, 0.03, 0.8], [-0.235, 0, 0.03, 0.8], [0, 0.22, 0.44, 0.02]].map(([a, b, p, q]) => bar([p, q, 0.055], 'd3deea', [a, b, 0], { f: 'gloss' })), ...pose(guest(0.38, 0.53, night), [0, -0.09, 0])], [x, 0.52, z]);
  const lid = [
    cut(rect(w, d, 0.09), 0.2, c, [0, h + 0.1, 0], { r: DOWN, e: 0.05, f: 'satin' }), cut(rect(w - 0.22, d - 0.2, 0.06), 0.02, '444852', [0, h + 0.204, 0], { r: DOWN, e: 0.006, f: 'satin' }), ...[-0.42, -0.14, 0.14, 0.42].map((x) => box([0.05, 0.016, d - 0.34, 0.006], '5a5f6b', [x, h + 0.218, 0])), cut(rect(w - 0.12, d - 0.12, 0.05), 0.04, '22242a', [0, h - 0.004, 0], { r: DOWN, e: 0.004, f: 'cloth' }),
    ...[-0.46, 0.46].map((x) => box([0.16, 0.13, 0.03, 0.01], 'b8bec9', [x, h + 0.035, d / 2 + 0.012], { f: 'metal' })),
  ];
  return {
    parts: [
      cut(rect(w, d, 0.09), 0.08, c, [0, 0.05, 0], { r: DOWN, e: 0.03, f: 'satin' }), cut(rect(w, d, 0.09), h - 0.05, c, [0, h / 2 + 0.02, 0], { r: DOWN, e: 0.004, f: 'satin', h: [rect(w - 0.12, d - 0.12, 0.05).reverse()] }), box([w - 0.12, 0.1, d - 0.12, 0.01], '22242a', [0, 0.13, 0], { f: 'cloth' }),
      // Foam dividers and the slabs between them.
      ...[-0.36, -0.18, 0, 0.18, 0.36].map((z) => box([w - 0.13, 0.4, 0.05, 0.012], '4b505c', [0, 0.36, z * 0.94], { f: 'cloth' })), box([0.06, 0.42, d - 0.14, 0.012], '4b505c', [0, 0.36, 0], { f: 'cloth' }),
      ...[-0.27, -0.09, 0.09, 0.27].flatMap((z, i) => [-0.35, 0.35].flatMap((x, k) => pose(slab(x, z * 0.94, (i + k) % 2), [0, 0.06, 0]))),
      ...[-0.46, 0.46].flatMap((x) => [box([0.18, 0.12, 0.03, 0.01], '8d93a0', [x, h - 0.09, d / 2 + 0.01], { f: 'metal' }), cyl([0.018, 0.018, 0.15, 0.004], 'c9ced8', [x, h - 0.03, d / 2 + 0.03], { r: [0, 0, 90], f: 'metal' })]),
      ...[-0.2, 0.2].map((x) => box([0.07, 0.1, 0.05, 0.012], '8d93a0', [x, h - 0.2, d / 2 + 0.016], { f: 'metal' })), tube([[-0.2, h - 0.2, d / 2 + 0.05], [-0.19, h - 0.32, d / 2 + 0.07], [0.19, h - 0.32, d / 2 + 0.07], [0.2, h - 0.2, d / 2 + 0.05]], [0.028, 0.028], '4b505c', { f: 'rubber' }),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => cyl([0.05, 0.06, 0.03], '1d1f24', [a * (w / 2 - 0.12), 0.012, b * (d / 2 - 0.12)])), ...[-0.4, 0.4].map((x) => cyl([0.022, 0.022, 0.2, 0.004], '8d93a0', [x, h + 0.0, -d / 2 - 0.012], { r: [0, 0, 90], f: 'metal' })),
      ...j(0, pose(lid.map((p) => ({ ...p, at: [p.at[0], p.at[1] - h, p.at[2] + d / 2] })), [0, h, -d / 2], [-104, 0, 0])),
    ],
    joints: [{ label: 'Close the lid', at: [0, h, -d / 2], axis: [1, 0, 0], by: 104 }], view: [-0.46, 0.3],
  };
};
/** The playmat display: two clear sheets held by screws, a mat between them, standing on two feet. */
const matDisplay = () => {
  const w = 2.1, h = 1.26, y = h / 2 + 0.07, m = (l) => l.map(([a, b]) => [a * 0.93, b * 0.55]);
  const mat = [box([1.94, 1.1, 0.02, 0.01], '1f2a55', [0, 0, 0], { f: 'cloth' }), ...[['33407c', [[-1, -0.2], [-0.6, 0.16], [-0.2, -0.1], [0.24, 0.34], [0.62, 0], [1, 0.24], [1, -0.98], [-1, -0.98]], 0.012], ['4d64a8', [[-1, -0.5], [-0.66, -0.2], [-0.24, -0.46], [0.2, -0.16], [0.7, -0.44], [1, -0.28], [1, -0.98], [-1, -0.98]], 0.017], ['7fa8cc', [[-1, -0.76], [-0.4, -0.62], [0.1, -0.78], [0.6, -0.64], [1, -0.74], [1, -0.98], [-1, -0.98]], 0.022]].map(([c, p, z]) => cut(m(p), 0.012, c, [0, 0, z], { e: 0.002, f: 'satin' })), cyl([0.13, 0.13, 0.012, 0.002], 'f6e6b4', [-0.5, 0.26, 0.012], { r: FACE }), ...[[-0.8, 0.4], [-0.2, 0.42], [0.1, 0.28], [0.5, 0.44], [0.8, 0.3], [-0.76, 0.12]].map(([a, b]) => cut(star(0.022, 0.009, 4), 0.01, 'f6e6b4', [a, b, 0.012], { e: 0.001 }))];
  const rim = (z) => [[0, h / 2 - 0.006, w, 0.012], [0, -h / 2 + 0.006, w, 0.012], [w / 2 - 0.006, 0, 0.012, h], [-w / 2 + 0.006, 0, 0.012, h]].map(([a, b, p, q]) => box([p, q, 0.036, 0.004], 'b9d6ea', [a, b, z], { f: 'gloss' }));
  const screw = ([a, b]) => [cyl([0.036, 0.036, 0.03, 0.01], 'd3d8e0', [a, b, 0.056], { r: FACE, f: 'metal' }), box([0.044, 0.008, 0.008, 0.002], '6b717d', [a, b, 0.072], { r: [0, 0, 35] }), cyl([0.03, 0.03, 0.02, 0.006], 'd3d8e0', [a, b, -0.05], { r: FACE, f: 'metal' })];
  return { parts: [
    ...pose([...mat, box([1.94, 1.1, 0.01, 0.004], '2c2f3a', [0, 0, -0.014], { f: 'rubber' }), box([w, h, 0.03, 0.012], 'e4f0fa', [0, 0, 0.045], { f: 'clear' }), box([w, h, 0.03, 0.012], 'e4f0fa', [0, 0, -0.035], { f: 'clear' }), ...rim(0.024), ...rim(-0.02), ...[-1, 0, 1].flatMap((a) => [1, -1].flatMap((b) => screw([a * (w / 2 - 0.045), b * (h / 2 - 0.04)])))], [0, y, 0], [-6, 0, 0]),
    ...[-0.72, 0.72].flatMap((x) => [cut(rounded([[-0.3, 0, 0.02], [0.2, 0, 0.02], [0.2, 0.1, 0.03], [0.1, 0.1], [0.075, 0.055], [-0.03, 0.055], [-0.03, 0.34, 0.03], [-0.08, 0.34, 0.03]].map(([a, b, r]) => [a - 0.01, b, r])), 0.05, 'c4dcee', [x, 0, 0.05], { r: [0, -90, 0], e: 0.008, f: 'gloss' })]),
  ], view: [-0.42, 0.14] };
};
/** The pack dispenser: clear, six chutes side by side in two rows, an open mouth at the foot of each. */
const dispenser = () => {
  const w = 1.5, h = 1.5, t = 0.024, deep = 0.34, cols = 3, cw = (w - t) / cols, tint = ['e0483c', 'f2a02c', '4fb45c', '3a86dc', '8a58cc', 'e0609c'];
  const pack = (c, x, y, z) => [bar([cw - 0.09, 0.05, 0.27], c, [x, y, z], { f: 'metal' }), ...[1, -1].map((s) => bar([0.022, 0.022, 0.27], mix(c, 'ffffff', 0.45), [x + s * (cw / 2 - 0.045), y, z], { f: 'metal' }))];
  const row = (z, foot, tall, k) => [
    ...Array.from({ length: cols + 1 }, (_, i) => [box([t, tall, deep, 0.006], 'dcebf7', [-w / 2 + t / 2 + i * cw, foot + tall / 2, z], { f: 'clear' }), box([t + 0.002, tall, 0.012, 0.003], 'a9cbe2', [-w / 2 + t / 2 + i * cw, foot + tall / 2, z + deep / 2 - 0.004], { f: 'gloss' }), box([t + 0.002, 0.012, deep, 0.003], 'a9cbe2', [-w / 2 + t / 2 + i * cw, foot + tall - 0.004, z], { f: 'gloss' })]).flat(),
    box([w, tall, t, 0.006], 'dcebf7', [0, foot + tall / 2, z - deep / 2 + t / 2], { f: 'clear' }), box([w, t, deep + 0.12, 0.006], 'c4dcee', [0, foot + t / 2, z + 0.06], { f: 'gloss' }), box([w, 0.07, t, 0.006], 'a9cbe2', [0, foot + 0.035, z + deep / 2 + 0.11], { f: 'gloss' }),
    ...Array.from({ length: cols }, (_, i) => { const x = -w / 2 + t / 2 + (i + 0.5) * cw; return [...[1, -1].map((s) => bar([0.06, tall - 0.16, 0.016], 'c4dcee', [x + s * (cw / 2 - 0.036), foot + 0.16 + (tall - 0.16) / 2, z + deep / 2 - 0.012], { f: 'clear' })), ...Array.from({ length: [7, 9, 6, 8, 5, 9][i + k] }, (_, n) => pack(tint[i + k], x, foot + t + 0.03 + n * 0.056, z + (n ? 0 : 0.07))).flat()]; }).flat(),
  ];
  return { parts: [...row(0.26, 0.02, 0.76, 0), ...row(-0.16, 0.6, h - 0.62, 3), box([w, 0.6, deep, 0.01], 'dcebf7', [0, 0.3, -0.16], { f: 'clear' }), ...[1, -1].map((s) => box([0.014, 0.58, deep, 0.003], 'a9cbe2', [s * (w / 2 - 0.006), 0.3, -0.16], { f: 'gloss' })), box([w, 0.02, 1.0, 0.008], 'a9cbe2', [0, 0.01, 0.06], { f: 'gloss' })], view: [-0.42, 0.24] };
};

/* ---------------------------------------------------------------- Looks */

const plain = (c, ink, o) => ({ c, ink, ...o });
const clear = (c, deep, ink, o) => ({ c, f: 'clear', ink, core: { c: deep }, ...o });
/** Colours from the shop's photos. `many`: specks to a unit of skin (dice sets) or to a die (cubes). */
const SPECK = {
  fire: { c: 'd8391c', specks: ['f7b52c', 'f2742a', '9c1f12', 'fbd564'], ink: '1c1a1b', many: 150, size: 0.022 },
  rust: { c: 'cfcdc6', specks: ['c4682a', 'b0541c', 'd9813c', 'a04a18'], ink: '1c1a1b', many: 158, size: 0.036 },
  passion: { c: '5a57c4', specks: ['c65cc0', '8d8be8', '34309a', 'e08ad4'], ink: 'f4647c', many: 155, size: 0.031 },
  pink: { c: 'f6eef0', specks: ['e0609c', 'ea86b4', 'd84488'], ink: '1c1a1b', many: 88, size: 0.034 },
  birthday: { c: 'f5f1e8', specks: ['e0483c', '3a7ad8', 'f0b02c', '46a858', '8a58c8', 'f2803a'], ink: '1c1a1b', many: 80, size: 0.02 },
  water: { c: '2672c4', specks: ['153f86', '5aa8ea', '1a4f9c', '86c4f2'], ink: 'f4f8fc', many: 72, size: 0.033 },
};
const BLOCK = {
  slab: grid(6, 2, 3).map(([x, y, z]) => [x - 2.5, y, z - 1]),
  brick: grid(4, 3, 3).map(([x, y, z]) => [x - 1.5, y, z - 1]),
  stair: [5, 4, 3].flatMap((n, k) => Array.from({ length: n }, (_, y) => [0, 1, 2].map((x) => [x - 1, y, k * -1 + 1])).flat()),
};
BLOCK.stair = [3, 4, 5].flatMap((n, k) => Array.from({ length: n }, (_, y) => [0, 1, 2].map((x) => [x - 1, y, 1 - k])).flat());
/** Ten d10: towers of one, two, three and four, and five pairs in a bow. */
const TEN = {
climb: [1, 2, 3, 4].flatMap((n, r) => Array.from({ length: n }, (_, i) => [10, [-0.86, -0.3, 0.28, 0.86][r], [0.2, 0.02, -0.02, 0.1][r], r * 47 + i * 33, ...(i ? [(r * (r + 1)) / 2 + i - 1] : [])])),
  pairs: [-2, -1, 0, 1, 2].flatMap((i, n) => { const x = i * 0.62, z = Math.abs(i) ** 1.6 * 0.17 - 0.2; return [[10, x, z, i * 14 + 8], [10, x, z, i * 14 + 40, n * 2]]; }),
};
const M10 = (id) => `g-miniaturemarket-${id}`, UP = (id) => `g-ultrapro-${id}`;

export default {
  [M10('chx25458')]: set7(plain('2b2e33', '6fd04a'), 'rows'),
  [M10('chx25466')]: set7(plain('98cee2', '2a2d33'), 'crown', [-0.36, 0.26]),
  [M10('chx25664')]: set12(plain('f6b8cc', '26272c'), 'twist', [-0.6, 0.28]),
  [M10('chx25626')]: set12(plain('3a5066', 'e09a5c', { inkF: 'metal' }), 'thrown', [-0.36, 0.44]),
  [M10('chx25620')]: set12(plain('53565c', 'd58a52', { inkF: 'metal' }), 'wall', [-0.42, 0.2]),
  [M10('chx25448')]: set7(plain('2b2e33', 'f46ab0'), 'tower', [-0.36, 0.2]),
  [M10('gps-tq10-1')]: set7(clear('2c6cf4', '0f3cc4', 'f0c45a', { inkF: 'metal' }), 'ring', [-0.5, 0.42]),
  [M10('chx25262')]: { parts: layout(TEN.climb, plain('f5e676', '2a2b30'), 'climb'), view: [-0.4, 0.4] },
  [M10('chx20503')]: set7({ c: 'b8701c', f: 'gloss', ink: 'dfe6ea', inkF: 'metal', specks: ['ffd76a', 'f6b43a', 'fff0b4', 'e08a24'], speckF: 'metal', many: 165, size: 0.017 }, 'pair', [-0.4, 0.26]),
  [M10('chx20493')]: set7({ c: '6e4526', f: 'metal', ink: 'eef2f6', inkF: 'metal', runs: [{ at: bands(3.2, 1.3, -0.35), c: 'c08c3c', f: 'metal' }, { at: (p, o) => bands(3.4, 1.5, -1.05)(p, { x: o.x + 1.4, y: o.y - 2, z: o.z }), c: '5a6da0', f: 'metal' }] }, 'steps', [-0.36, 0.22]),
  [M10('chx20374')]: set7(clear('ff4a4a', 'b0101c', 'ffffff'), 'bow', [-0.3, 0.3]),
  [M10('chx25266')]: { parts: layout(TEN.pairs, plain('98cee2', '2a2d33'), 'pairs'), view: [-0.36, 0.26] },
  [M10('chx20478')]: set7({ c: '3a3b40', f: 'gloss', ink: 'f0343a', runs: [{ at: veins(3.6, 1.5, 0.42), c: '6d6f76', f: 'gloss' }] }, 'heap', [-0.36, 0.24]),
  [M10('chx20384')]: set7(clear('ff8ac0', 'e0489a', 'ffffff'), 'crown', [-0.36, 0.26], true),
  [M10('chx20630')]: set7({ c: '26283a', ink: 'ffffff', runs: [{ at: bands(1.6, 1.0, 0.1), c: 'ee6fae' }] }, 'pair', [-0.4, 0.26], true),
  [M10('chx20433')]: set7({ c: 'f2641c', ink: '1f1c1c', runs: [{ at: veins(3.0, 1.9, 0.34), c: 'ff9a34' }] }, 'rows', [-0.4, 0.34], true),
  [M10('chx20440')]: set7({ c: '3558c0', ink: 'ffffff', runs: [{ at: bands(2.0, 1.4, -0.15), c: 'a8a2b8', step: 0.032 }, { at: (p, o) => bands(2.4, 1.6, -0.6)(p, { x: o.x + 2, y: o.y - 1, z: o.z }), c: '8c3a9c', step: 0.032 }, { at: (p, o) => bands(2.6, 1.6, -0.86)(p, { x: o.x - 3, y: o.y + 1, z: o.z }), c: 'd8b03a', step: 0.032 }] }, 'ring', [-0.5, 0.42], true),
  [M10('chx20403')]: set7({ c: '23756e', ink: 'eef2f0', runs: [{ at: veins(3.0, 1.9, 0.3), c: 'a4603c' }] }, 'tower', [-0.36, 0.2], true),
  [M10('chx20415')]: set7({ c: '176a48', f: 'metal', ink: 'e0b04c', inkF: 'metal', runs: [{ at: bands(3.6, 1.2, -0.3), c: '3a9a72', f: 'metal' }] }, 'heap', [-0.36, 0.24], true),
  [M10('chx25754')]: set12({ ...SPECK.pink }, 'stair', [-0.62, 0.3]),
  [M10('chx25303')]: set7({ ...SPECK.fire }, 'steps', [-0.36, 0.22], true),
  [M10('chx25721')]: set12({ ...SPECK.birthday }, 'peak', [-0.5, 0.34]),
  [M10('chx25706')]: set12({ ...SPECK.water }, 'towers', [-0.36, 0.2]),
  [M10('chx25333')]: set7({ ...SPECK.rust }, 'bow', [-0.3, 0.3], true),
  [M10('chx25367')]: set7({ ...SPECK.passion }, 'crown', [-0.36, 0.26]),
  [M10('chx25816')]: { parts: cubes(BLOCK.slab, plain('2f94e0', 'ffffff')), view: [-0.6, 0.4] },
  [M10('chx25818')]: { parts: cubes(BLOCK.brick, plain('2b2e33', 'ee3a3c')), view: [-0.6, 0.34] },
  [M10('chx25865')]: { parts: cubes(BLOCK.stair, plain('b4e0b0', '26282d')), view: [-0.6, 0.28] },

  [UP('818889016179')]: cardBox(ART.unicorn, { side: 'f7a8cc', back: (w, h) => u([...S([[-0.9, -1.2], [0.9, -1.2], [0.9, 1.2], [-0.9, 1.2]], '9a7ae0', 0), ...['f0544e', 'f8983c', 'fbd84a', '66c86a', '4aa4ee'].flatMap((c, i) => O(0.72 - i * 0.12, 0.72 - i * 0.12, c, 0, -0.1, 1 + i * 0.8)), ...[[-0.6, 0.9], [0.6, 0.9], [0, 1.0]].flatMap(([x, y]) => spark(x, y, 0.13, 'fff2a0', 2))], 1.14 * (w > h ? 1 : 1)) }),
  [UP('818889011440')]: cardBox(ART.lolly, { side: '8fd0ee', open: true, back: () => u([...S([[-0.9, -1.2], [0.9, -1.2], [0.9, 1.2], [-0.9, 1.2]], '8fd0ee', 0), ...cone(0, -0.22, 1.55, ['f79ac0', 'fdf0d2', '8ad8b4']).map((p) => p)], 1.14) }),
  [UP('840333703755')]: cardBox(ART.whale, { side: 'f7a85c', back: () => u([...S([[-0.9, -1.2], [0.9, -1.2], [0.9, 1.2], [-0.9, 1.2]], '24507f', 0), ...M([[-0.08, -0.7], [-0.1, -0.1], [-0.36, 0.2], [-0.74, 0.3], [-0.5, 0.5], [-0.16, 0.42], [0, 0.26], [0.16, 0.42], [0.5, 0.5], [0.74, 0.3], [0.36, 0.2], [0.1, -0.1], [0.08, -0.7]], 'dfeaf2', 2), ...S([[-0.9, -1.2], [0.9, -1.2], [0.9, -0.5], [0.6, -0.42], [0.3, -0.5], [0, -0.42], [-0.3, -0.5], [-0.6, -0.42], [-0.9, -0.5]], '3f93c4', 3), ...S([[-0.9, -1.2], [0.9, -1.2], [0.9, -0.76], [0.6, -0.84], [0.3, -0.76], [0, -0.84], [-0.3, -0.76], [-0.6, -0.84], [-0.9, -0.76]], '7fb4d8', 4)], 1.14) }),

  [UP('818889017398')]: SPREAD.fan(ART.otter),
  [UP('818889016377')]: SPREAD.file(ART.plains),
  [UP('818889015790')]: SPREAD.fan(ART.pow),
  [UP('818889010467')]: SPREAD.pile(ART.cauldron),
  [UP('818889018036')]: SPREAD.file(ART.zombie),
  [UP('818889010436')]: SPREAD.fan(ART.rainbow),
  [UP('818889016223')]: SPREAD.sweep(ART.spice),
  [UP('818889016902')]: SPREAD.fan(ART.scalesBlue, true),
  [UP('818889016896')]: SPREAD.pile(ART.scalesBlack),
  [UP('818889017404')]: SPREAD.sweep(ART.flamingo),
  [UP('818889016971')]: SPREAD.pile(ART.water),
  [UP('818889016988')]: SPREAD.sweep(ART.sun),
  [UP('818889015684')]: SPREAD.pile(ART.zen),
  [UP('818889016674')]: SPREAD.file(ART.panda),
  [UP('818889015974')]: SPREAD.fan(ART.space),
  [UP('818889011044')]: SPREAD.file(ART.trying),
  [UP('818889011037')]: SPREAD.sweep(ART.penguin),
  [UP('818889010771')]: SPREAD.pile(ART.globe),
  [UP('818889010412')]: SPREAD.fan(ART.alpaca),
  [UP('818889015462')]: SPREAD.file(ART.yeet),
  [UP('818889010153')]: SPREAD.sweep(ART.drop),

  [UP('074427166441')]: { parts: [...pose(pocket('34373f', '7d828e', '22242a', true), [0, 0.6, 0], [-12, 0, 0]), box([0.3, 0.5, 0.03, 0.01], '34373f', [0, 0.25, -0.24], { r: [14, 0, 0], f: 'cloth' }), ...pose(patches[0], [0.64, 0.2, 0.12], [-14, -10, 0]), ...pose(patches[1], [-0.66, 0.21, 0.14], [-14, 12, 0]), ...[0.64, -0.66].map((x) => box([0.12, 0.3, 0.02, 0.006], '34373f', [x, 0.14, 0.03], { r: [22, 0, 0] }))], view: [-0.36, 0.14] },
  [UP('074427166458')]: { parts: [...pose(pocket('8d929c', 'd6dae2', '4b4f59', false), [-0.24, 0.6, 0], [-12, 18, 0]), box([0.3, 0.5, 0.03, 0.01], '8d929c', [-0.31, 0.25, -0.23], { r: [14, 18, 0], f: 'cloth' }), ...pose(patches[1], [0.44, 0.036, 0.2], [-90, 0, -14]), ...pose(patches[0], [0.62, 0.21, -0.18], [-14, -14, 0]), box([0.12, 0.3, 0.02, 0.006], '8d929c', [0.64, 0.14, -0.27], { r: [22, -14, 0] })], view: [-0.44, 0.24] },
  [UP('074427162955')]: vault(),
  [UP('074427162207')]: matDisplay(),
  [UP('074427816933')]: dispenser(),
};
