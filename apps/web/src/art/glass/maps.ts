/**
 * OWNER: art. Surface maps for a bottle cutout, so a flat photo can be lit like glass.
 *
 * From the cutout's alpha alone:
 * - height: how far inside the silhouette each pixel is (a Euclidean distance transform), shaped
 *   into a rounded profile, so the middle of the glass bulges toward the camera and its edges fall
 *   away. Normals come from its slope.
 * - body and cap: a bottle is a wide body under a narrow neck and cap. Scanning up from the
 *   bottom, the body ends where the silhouette first gets much narrower than its widest row.
 *   Only the body holds liquid.
 * - tint: the juice's colour, the median of the body's opaque pixels.
 *
 * Pure functions on plain arrays: they run in a worker on the web and are mirrored on iOS.
 */

export interface SurfaceMaps {
  width: number;
  height: number;
  /** RGBA8: rgb = normal (xyz mapped 0…255), a = height 0…255. */
  normals: Uint8ClampedArray;
  /** RGBA8: r = body (holds liquid), g = cap/neck, b = edge (glass wall), a = silhouette. */
  regions: Uint8ClampedArray;
  /** Rows (0 = top) where the body starts and ends, as fractions of the height. */
  bodyTop: number;
  bodyBottom: number;
  /** The juice colour, 0…1 per channel. */
  tint: [number, number, number];
}

const INF = 1e20;

/** Felzenszwalb–Huttenlocher squared distance transform of one row or column, in place. */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k--;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    const dq = q - v[k]!;
    d[q] = dq * dq + f[v[k]!]!;
  }
}

/**
 * Distance (in pixels) from each inside pixel to the nearest outside one; 0 outside.
 * `inside[i]` is 1 for silhouette pixels. The image border counts as outside.
 */
export function distanceInside(inside: Uint8Array, w: number, h: number): Float32Array {
  const n = Math.max(w, h) + 2;
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const grid = new Float64Array(w * h);
  // Columns first, padded with an outside pixel at each end (the border is outside).
  for (let x = 0; x < w; x++) {
    f[0] = 0;
    for (let y = 0; y < h; y++) f[y + 1] = inside[y * w + x] ? INF : 0;
    f[h + 1] = 0;
    edt1d(f, h + 2, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y + 1]!;
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    f[0] = 0;
    for (let x = 0; x < w; x++) f[x + 1] = grid[y * w + x]!;
    f[w + 1] = 0;
    edt1d(f, w + 2, d, v, z);
    for (let x = 0; x < w; x++) out[y * w + x] = inside[y * w + x] ? Math.sqrt(d[x + 1]!) : 0;
  }
  return out;
}

/** Widest run of silhouette in each row (pixels), and where the body sits. */
export function findBody(inside: Uint8Array, w: number, h: number): { top: number; bottom: number } {
  const widths = new Array<number>(h).fill(0);
  let bottom = -1;
  for (let y = 0; y < h; y++) {
    let count = 0;
    for (let x = 0; x < w; x++) count += inside[y * w + x]!;
    widths[y] = count;
    if (count > 0) bottom = y;
  }
  if (bottom < 0) return { top: 0, bottom: 0 };
  const widest = Math.max(...widths);
  // Up from the bottom, the body runs while the row is at least 60% of the widest. A few
  // narrower rows (a seam, an engraving) don't end it: it ends at the first run of them.
  let top = bottom;
  let narrowRun = 0;
  for (let y = bottom; y >= 0; y--) {
    if (widths[y]! >= widest * 0.6) {
      top = y;
      narrowRun = 0;
    } else if (++narrowRun > Math.max(2, Math.round(h * 0.015))) {
      break;
    }
  }
  return { top, bottom };
}

/**
 * Builds every map from RGBA pixels (a cutout already scaled to w×h). `alphaCut` is the alpha
 * (0…255) that counts as glass.
 */
export function buildSurfaceMaps(rgba: Uint8ClampedArray, w: number, h: number, alphaCut = 96): SurfaceMaps {
  const inside = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) inside[i] = rgba[i * 4 + 3]! >= alphaCut ? 1 : 0;

  const dist = distanceInside(inside, w, h);
  let maxDist = 0;
  for (let i = 0; i < dist.length; i++) if (dist[i]! > maxDist) maxDist = dist[i]!;
  // A rounded profile: a quarter circle over the first `bevel` pixels, flat on top. Thick glass
  // reads as a lens at the edges and a window in the middle.
  const bevel = Math.max(2, maxDist * 0.55);
  const heightAt = (i: number) => {
    const t = Math.min(1, dist[i]! / bevel);
    return Math.sqrt(1 - (1 - t) * (1 - t));
  };
  const hf = new Float32Array(w * h);
  for (let i = 0; i < hf.length; i++) hf[i] = inside[i] ? heightAt(i) : 0;

  const { top, bottom } = findBody(inside, w, h);
  const normals = new Uint8ClampedArray(w * h * 4);
  const regions = new Uint8ClampedArray(w * h * 4);
  // How steep the bevel reads: larger = rounder looking glass.
  const strength = 2.2;
  const wall = Math.max(1.5, maxDist * 0.12);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = i * 4;
      if (!inside[i]) continue;
      const l = hf[y * w + Math.max(0, x - 1)]!;
      const r = hf[y * w + Math.min(w - 1, x + 1)]!;
      const u = hf[Math.max(0, y - 1) * w + x]!;
      const dn = hf[Math.min(h - 1, y + 1) * w + x]!;
      let nx = -(r - l) * strength * 0.5 * (bevel / 2);
      let ny = -(dn - u) * strength * 0.5 * (bevel / 2);
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      normals[o] = Math.round((nx * 0.5 + 0.5) * 255);
      normals[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normals[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normals[o + 3] = Math.round(hf[i]! * 255);

      const inBody = y >= top && y <= bottom;
      const isWall = dist[i]! < wall;
      regions[o] = inBody && !isWall ? 255 : 0;
      regions[o + 1] = inBody ? 0 : 255;
      regions[o + 2] = isWall ? 255 : 0;
      regions[o + 3] = 255;
    }
  }

  return {
    width: w,
    height: h,
    normals,
    regions,
    bodyTop: h > 0 ? top / h : 0,
    bodyBottom: h > 0 ? (bottom + 1) / h : 0,
    tint: juiceTint(rgba, regions, w * h),
  };
}

/** Median colour of the body's opaque pixels; a neutral amber when there's no body. */
export function juiceTint(rgba: Uint8ClampedArray, regions: Uint8ClampedArray, count: number): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let i = 0; i < count; i++) {
    if (regions[i * 4]! === 0 || rgba[i * 4 + 3]! < 200) continue;
    rs.push(rgba[i * 4]!);
    gs.push(rgba[i * 4 + 1]!);
    bs.push(rgba[i * 4 + 2]!);
  }
  if (rs.length === 0) return [0.86, 0.64, 0.3];
  const median = (a: number[]) => {
    a.sort((p, q) => p - q);
    return a[Math.floor(a.length / 2)]! / 255;
  };
  return [median(rs), median(gs), median(bs)];
}
