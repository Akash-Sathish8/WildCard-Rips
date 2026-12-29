/** Measured relief on the outside of a loft. Keep the section and the label on the same surface. */
import * as THREE from 'three';
import type { Row } from './shape';

export interface Relief {
  value: 'cut' | 'bar' | 'dome' | 'ribs' | 'rings' | 'oval' | 'wave' | 'studs' | 'knurl' | 'prism' | 'scallops';
  projection?: number;
  plaque?: [bottom: number, top: number, halfWidth: number];
  n?: number;
  crest?: number[];
  yaw?: number;
  depth?: number;
  from?: number;
  to?: number;
}

const { PI, sin, cos, abs } = Math;
const { lerp, clamp } = THREE.MathUtils;
export function sides(r: Row): number {
  const f = r.relief!;
  if (f.value === 'scallops') return f.n! * 24;
  if (f.value === 'studs') return 48;
  return f.value === 'cut' ? f.n! * 2 : f.value === 'ribs' || f.value === 'knurl' ? f.n! * 4 : 80;
}

/** A rotated rectangular section. Its two projected widths add up to the observed width.
 * The bevel removes a little at either end, so normalise by its actual support. */
function prism(r: Row, j: number): [number, number, number, number] {
  const yaw = r.relief!.yaw ?? 0;
  const s = sin(yaw);
  const c = cos(yaw);
  const d = r.relief!.value === 'prism' ? r.relief!.depth! : r.b / r.a;
  const e = Math.min(1, d) * 0.095;
  const scale = r.a / ((1 - e) * c + (d - e) * abs(s) + e);
  const q = Math.floor(j / 20);
  const t = (q + (j % 20) / 19) * PI / 2;
  const u = (q === 0 || q === 3 ? 1 : -1) * (1 - e) + cos(t) * e;
  const v = (q < 2 ? 1 : -1) * (d - e) + sin(t) * e;
  return [r.c + scale * (u * c + v * s), scale * (v * c - u * s), cos(t - yaw), sin(t - yaw)];
}

/** Front and return of a folded metal cap. The deepest dip in the top
 * edge locates the fold. Carry its section down the entire skirt. */
function foldedEdge(r: Row, j: number): [number, number, number, number] {
  const crest = r.relief!.crest!;
  const i = j < 40 ? j : 80 - j;
  const side = j < 40 ? 1 : -1;
  const e = r.a * 0.11;
  const t = (clamp(i / 6, 0, 1) + clamp((i - 34) / 6, 0, 1)) * PI / 2;
  const u = 1 - clamp((i - 6) / 28, 0, 1);
  const crease = crest.indexOf(Math.max(...crest)) / (crest.length - 1);
  const trough = Math.exp(-(((u - crease) / 0.085) ** 2));
  const x = (2 * u - 1) * (r.a - e) + e * cos(t);
  const z = r.b - e + e * sin(t) - r.a * (0.12 * trough + 0.06 * sin(2 * PI * u));
  const slope = 0.2 * cos(2 * PI * u) - 17 * (u - crease) * trough;
  const a = t - Math.atan(slope) * sin(t);
  return [r.c + x, side * z, cos(a), side * sin(a)];
}

export function edgeHeight(r: Row, x: number): number {
  const crest = r.relief?.crest;
  if (!crest || !r.band) return r.y;
  const s = clamp(0.5 + (x - r.c) / (1.78 * r.a), 0, 1) * (crest.length - 1);
  const i = Math.min(crest.length - 2, Math.floor(s));
  return r.y - r.band * lerp(crest[i]!, crest[i + 1]!, s - i);
}

export function reliefEdge(r: Row, j: number): [number, number, number, number] {
  const f = r.relief!;
  if (f.value === 'wave') return foldedEdge(r, j);
  if (f.value === 'prism' || f.value === 'bar') return prism(r, j);
  const n = sides(r);
  if (f.value === 'scallops') {
    // Rounded ends of the vertical recesses on a cylindrical sleeve.
    const t = j * 2 * PI / n;
    const u = ((j % 24) - 12) / 6;
    const v = Math.max(0, 1 - r.band! * 2.6);
    const q = clamp(1 - u * u - v * v, 0, 1);
    const radius = 1 - 0.085 * q * (2 - q);
    const normal = t - Math.atan(0.34 * u * (1 - q) * f.n! * 2 / PI / radius) * Number(q > 0);
    return [r.c + r.a * radius * cos(t), r.b * radius * sin(t), cos(normal), sin(normal)];
  }
  if (f.value === 'studs') {
    // Eight columns across each broad face and four along its return.
    // Keep a flat bed under the printed plaque.
    const sign = j < 24 ? 1 : -1;
    const i = j % 24;
    const side = i < 8;
    const u = side ? 1 : 1 - (i - 8) / 8;
    const v = side ? i / 4 - 1 : 1;
    const [bottom, top, width] = f.plaque ?? [0.25, 0.8, 0.55];
    const peak = j % 2 && (sign < 0 || side || Math.abs(u) > width || r.band! < bottom || r.band! > top);
    const bump = peak ? Math.max(0, 1 - Math.abs((r.band! * f.n! % 1) * 2 - 1)) : 0;
    const x = r.a * u * (side ? 0.996 + 0.004 * bump : 0.996);
    const z = r.b * v + (side ? 0 : r.a * (f.projection ?? 0.065) * bump);
    return [r.c + sign * x, sign * z, side ? sign : 0, side ? 0 : sign];
  }
  const cut = f.value === 'cut';
  const offset = cut && f.n === 6 ? PI / 6 : 0;
  const t = cut ? Math.ceil(j / 2) * 4 * PI / n + offset : j * 2 * PI / n;
  const a = cut ? (Math.floor(j / 2) + 0.5) * 4 * PI / n + offset : t;
  const rib = f.value === 'ribs' || f.value === 'knurl';
  const phase = t * (f.n ?? 0);
  const gain = rib ? Math.min(0.052, 0.5 / f.n!) : 0;
  const wave = f.value === 'knurl' ? cos(PI * r.band!) : 1;
  const radial = 1 - gain * (1 - cos(phase) * wave);
  const slope = gain * (f.n ?? 0) * sin(phase) * wave;
  if (f.value === 'ribs' && f.depth && f.depth < 0.55) {
    // Equal pitch along the flats and the rounded corners of a wide ribbed bar.
    const e = r.b * 0.28;
    const x = r.a - e;
    const z = r.b - e;
    const quarter = x + z + PI * e / 2;
    const q = Math.floor(j * 4 / n);
    const u = (j * 4 / n - q) * quarter;
    const d = q % 2 ? quarter - u : u;
    const angle = clamp((d - z) / e, 0, PI / 2);
    const radius = e - (1 - radial) * r.a;
    const sx = q === 0 || q === 3 ? 1 : -1;
    const sz = q < 2 ? 1 : -1;
    const normal = angle + (q % 2 ? -1 : 1) * Math.atan(slope);
    return [r.c + sx * (Math.min(x, quarter - d) + radius * cos(angle)), sz * (Math.min(z, d) + radius * sin(angle)), sx * cos(normal), sz * sin(normal)];
  }
  const nx = (cos(a) - slope * sin(a)) * cos(offset) / r.a;
  const nz = (sin(a) + slope * cos(a)) / r.b;
  const norm = Math.hypot(nx, nz);
  return [r.c + r.a * radial * cos(t) / cos(offset), r.b * radial * sin(t), nx / norm, nz / norm];
}

/** Piecewise-linear depth for the actual face of a cut stone, including its bevels. */
export function reliefFront(r: Row, x: number): [number, number, number] {
  let best: [number, number, number] = [-Infinity, 0, 1];
  const n = sides(r);
  let p = reliefEdge(r, n - 1);
  for (let i = 0; i < n; i++) {
    const q = reliefEdge(r, i);
    if (p[0] > q[0] && p[0] >= x && q[0] <= x) {
      const t = (p[0] - x) / (p[0] - q[0]);
      const z = lerp(p[1], q[1], t);
      if (z > best[0]) best = [z, lerp(p[2], q[2], t), lerp(p[3], q[3], t)];
    }
    p = q;
  }
  return best[0] === -Infinity ? [0, 0, 1] : best;
}

/** Keep the silhouette at the crests. Cut rings into the waist, not into the socket at its foot. */
export function dress(rows: Row[], f: Relief, at: (y: number) => Row): Row[] {
  const low = rows[0]!.y;
  const high = rows.at(-1)!.y;
  const a = Math.max(...rows.map((r) => r.a));
  const from = low + (high - low) * (f.from ?? 0);
  const to = low + (high - low) * (f.to ?? 1);
  let levels = rows;
  if (f.value === 'scallops') {
    levels = [...rows, ...Array.from({ length: 10 }, (_, i) => at(lerp(from, to, i / 24)))]
      .sort((p, q) => p.y - q.y).filter((r, i, list) => !i || r.y - list[i - 1]!.y > 0.00001);
  }
  if (f.value === 'wave') {
    const rim = lerp(low, high, 0.78);
    const skirt = at(rim);
    levels = [...rows.filter((r) => r.y < rim), skirt, { ...skirt, y: high - 0.005 }, { ...skirt, y: high, a: skirt.a - 0.004 }];
  }
  if (f.value === 'studs') {
    const count = f.n! * 2;
    levels = [...rows.filter((r) => r.y <= from || r.y >= to), ...Array.from({ length: count + 1 }, (_, i) => at(lerp(from, to, i / count)))].sort((p, q) => p.y - q.y);
  }
  if (f.value === 'rings' || f.value === 'knurl') {
    const count = f.value === 'rings' ? f.n! * 4 : Math.max(4, Math.round(f.n! * (high - low) / (Math.PI * a)));
    levels = [...rows, ...Array.from({ length: count - 1 }, (_, i) => at(lerp(from, to, (i + 1) / count)))].sort((p, q) => p.y - q.y).filter((r, i, list) => !i || r.y - list[i - 1]!.y > 0.00001);
  }
  return levels.map((r) => {
    const band = clamp((r.y - from) / (to - from), 0, 1) * (f.value === 'knurl' ? Math.max(2, Math.round(f.n! * (high - low) / (2 * PI * a))) : (f.n ?? 1));
    const atBand = f.value === 'wave' ? Math.max(0, (band - 0.78) / 0.22) * (high - low) : f.value === 'studs' || f.value === 'scallops' ? band / f.n! : band;
    let w = r.a;
    let b = f.depth ? w * f.depth : r.b;
    if (f.value === 'rings') {
      const dent = Math.min(0.0012, w * 0.017) * (1 - cos(2 * PI * band));
      w -= dent;
      b = w;
    }
    if (f.value === 'prism') {
      // The nozzle socket is cut in physical space, before projection.
      const yaw = abs(f.yaw!);
      const e = 0.095 * f.depth!;
      b /= (1 - e) * cos(yaw) + (f.depth! - e) * sin(yaw) + e;
    }
    if (f.value === 'bar') b = Math.min(w, a * f.depth!);
    if (f.value === 'dome' && !f.depth) {
      const t = Math.min(1, (high - r.y) / a);
      w = lerp(w, a * Math.sqrt(Math.max(0.001, t * (2 - t))), (1 - t) * 0.65);
      b = w;
    }
    return { ...r, a: w, b, rx: w, rz: b, relief: f, band: atBand };
  });
}
