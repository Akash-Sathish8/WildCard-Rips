// Fitted solids for golf goods photographed at an angle: rounded boxes, lofted
// housings and balls, plus the one camera their photo was taken with. Shared by
// the app generator and the node fitter, so both see the same shape.
import * as THREE from 'three';

const lerp = THREE.MathUtils.lerp;

/** Rounded box, optionally tapered and sheared towards its top. Faces are subdivided. */
function box(p) {
  const g = new THREE.BoxGeometry(1, 1, 1, 16, 16, 16);
  const a = g.attributes.position;
  const half = [p.w / 2, p.h / 2, p.d / 2];
  const r = Math.min(p.r ?? 0.02, ...half);
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) {
    const q = [a.getX(i), a.getY(i), a.getZ(i)].map((t, k) => {
      // Crowd rows into the rounded rim.
      const s = Math.abs(t) * 16, flat = half[k] - r;
      const out = s >= 5 ? flat + r * (s - 5) / 3 : flat * s / 5;
      return Math.sign(t) * out;
    });
    v.set(...q);
    c.set(...q.map((x, k) => THREE.MathUtils.clamp(x, -(half[k] - r), half[k] - r)));
    v.sub(c);
    if (v.lengthSq() > 1e-12) v.setLength(r);
    v.add(c);
    const t = v.y / p.h + 0.5;
    a.setXYZ(i, v.x * lerp(1, p.tw ?? 1, t) + (p.sx ?? 0) * t, v.y, v.z * lerp(1, p.td ?? 1, t) + (p.sz ?? 0) * t);
    // A leaning top: lower towards the front.
    if (p.lean) a.setY(i, v.y + p.lean * (v.z / p.d) * t);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Housing lofted along +z. `s` holds [a, b, cx, cy] stations from rear to front,
 * `n` is the section's squareness, `rim` the rounding of both ends.
 */
function loft(p) {
  const N = 72, rows = [];
  const n = p.n ?? 3.2;
  // Even spacing by arc length of the unit section.
  const fine = [];
  for (let i = 0; i <= 720; i++) {
    const t = i / 720 * Math.PI * 2;
    fine.push([Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** (2 / n), Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** (2 / n)]);
  }
  const length = [0];
  for (let i = 1; i <= 720; i++) length.push(length[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const unit = [];
  for (let i = 0, j = 0; i < N; i++) {
    while (length[j] < length[720] * i / N) j++;
    unit.push(fine[j]);
  }
  const K = p.s.length;
  const spline = (t, q) => {
    // Straight runs between stations keep machined edges straight.
    if (p.lin) {
      const x = Math.max(0, Math.min(1, t)) * (K - 1), i = Math.min(K - 2, Math.floor(x));
      return lerp(p.s[i][q], p.s[i + 1][q], x - i);
    }
    const x = t * (K - 1), i = Math.min(K - 2, Math.floor(x)), f = x - i;
    const at = k => p.s[Math.max(0, Math.min(K - 1, k))][q];
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3);
  };
  const rim = Math.min(p.rim ?? 0.05, p.len / 3);
  const ring = (t, z, inset) => unit.map(([x, y]) => {
    const a = spline(t, 0) - inset, b = spline(t, 1) - inset;
    return [spline(t, 2) + x * Math.max(0, a), spline(t, 3) + y * Math.max(0, b), z];
  });
  const L = p.len;
  for (const f of [1, 0.75, 0.5, 0.25]) {
    const t = rim / L;
    const flat = unit.map(([x, y]) => [spline(0, 2) + x * (spline(0, 0) - rim) * (1 - f), spline(0, 3) + y * (spline(0, 1) - rim) * (1 - f), -L / 2]);
    if (t >= 0) rows.push(flat);
  }
  for (let j = 0; j <= 5; j++) {
    const a = j / 5 * Math.PI / 2;
    rows.push(ring(rim * (1 - Math.cos(a)) / L, -L / 2 + rim * (1 - Math.cos(a)), rim * (1 - Math.sin(a))));
  }
  for (let j = 1; j < 30; j++) {
    const z = -L / 2 + rim + (L - 2 * rim) * j / 30;
    rows.push(ring(z / L + 0.5, z, 0));
  }
  for (let j = 5; j >= 0; j--) {
    const a = j / 5 * Math.PI / 2;
    rows.push(ring(1 - rim * (1 - Math.cos(a)) / L, L / 2 - rim * (1 - Math.cos(a)), rim * (1 - Math.sin(a))));
  }
  // fine: enough rows across the front face for its print to follow the photo
  for (const f of p.fine ? Array.from({ length: 24 }, (_, i) => (i + 1) / 24) : [0.25, 0.5, 0.75, 1]) rows.push(unit.map(([x, y]) => [spline(1, 2) + x * (spline(1, 0) - rim) * (1 - f), spline(1, 3) + y * (spline(1, 1) - rim) * (1 - f), L / 2]));
  const points = rows.flat().flat();
  const index = [];
  for (let j = 1; j < rows.length; j++) for (let i = 0; i < N; i++) {
    const a = (j - 1) * N + i, b = (j - 1) * N + (i + 1) % N;
    index.push(a, b, a + N, b, b + N, a + N);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  // Raked ends: the front face may lean, as moulded noses do.
  if (p.rake) for (let i = 0; i < points.length; i += 3) points[i + 2] += p.rake * points[i + 1] * Math.max(0, points[i + 2] / L + 0.5) ** 2;
  if (p.rake) g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A golf ball; dimples are shallow and evenly spread. */
function ball(p, smooth) {
  const g = new THREE.SphereGeometry(p.r, smooth ? 24 : 120, smooth ? 16 : 80);
  if (smooth) return g;
  const seeds = [];
  for (let i = 0; i < 332; i++) {
    const y = 1 - 2 * (i + 0.5) / 332, a = i * 2.39996323, s = Math.sqrt(1 - y * y);
    seeds.push([Math.cos(a) * s, y, Math.sin(a) * s]);
  }
  const a = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) {
    v.fromBufferAttribute(a, i).normalize();
    let best = -1;
    for (const [x, y, z] of seeds) best = Math.max(best, v.x * x + v.y * y + v.z * z);
    const d = Math.acos(Math.min(1, best)) / 0.085;
    if (d < 1) { v.multiplyScalar(p.r * (1 - 0.025 * (1 - d * d))); a.setXYZ(i, v.x, v.y, v.z); }
  }
  g.computeVertexNormals();
  return g;
}

/** A flat machined or moulded piece: its own profile (with holes), `d` thick, edges rounded. */
/** Large flat faces cut into triangles no longer than `size`, so a print seen in perspective stays true across them. */
function finer(g, size) {
  const a = g.attributes.position, out = [];
  const v = i => [a.getX(i), a.getY(i), a.getZ(i)], mid = (p, q) => p.map((x, k) => (x + q[k]) / 2), len = (p, q) => Math.hypot(...p.map((x, k) => x - q[k]));
  const cut = (p, q, r) => {
    const l = [len(p, q), len(q, r), len(r, p)], m = Math.max(...l);
    if (m <= size) { out.push(...p, ...q, ...r); return; }
    if (m === l[0]) { const c = mid(p, q); cut(p, c, r); cut(c, q, r); } else if (m === l[1]) { const c = mid(q, r); cut(p, q, c); cut(p, c, r); } else { const c = mid(r, p); cut(p, q, c); cut(c, q, r); }
  };
  for (let i = 0; i < a.count; i += 3) cut(v(i), v(i + 1), v(i + 2));
  const b = new THREE.BufferGeometry();
  b.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  b.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.length / 3 * 2), 2));
  b.setIndex([...Array(out.length / 3).keys()]);
  b.computeVertexNormals();
  return b;
}

function plate(p) {
  const [outer, ...holes] = p.pts.map(ring => ring.map(([x, y]) => new THREE.Vector2(x, y)));
  const s = new THREE.Shape(outer);
  s.holes = holes.map(h => new THREE.Path(h));
  const bevel = Math.min(p.d * 0.3, p.round ?? 0.012);
  const g = new THREE.ExtrudeGeometry(s, { depth: p.d - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 }).translate(0, 0, bevel - p.d / 2);
  if (p.cells) return finer(g, p.cells);
  g.setIndex([...Array(g.attributes.position.count).keys()]);
  return g;
}

/** The part's own frame: turned (rx, ry, rz) and moved to (x, y, z). */
export function place(g, p) {
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(p.x ?? 0, p.y ?? 0, p.z ?? 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0, 'YXZ')),
    new THREE.Vector3(1, 1, 1),
  ));
  return g;
}

export function shape(p, coarse = false) {
  return place(p.type === 'plate' ? plate(p) : p.type === 'box' ? box(p) : p.type === 'ball' ? ball(p, coarse) : loft(p), p);
}

export const turned = fit => new THREE.Matrix4().makeRotationY(fit.turn);

/** Where the photo camera stands, for geometry already turned and measured. */
export function viewer(cam, bounds) {
  const center = bounds.getCenter(new THREE.Vector3());
  const h = bounds.max.y - bounds.min.y;
  center.y += (cam.lift ?? 0) * h;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-cam.pitch, 0, cam.roll, 'YXZ'));
  const inverse = q.clone().invert();
  const D = cam.focal / cam.scale;
  return {
    center, h,
    /** Camera position in geometry units. */
    eye: new THREE.Vector3(0, 0, D * h).applyQuaternion(q).add(center),
    /** Crop-normalised picture position: u over `aspect` heights, v over one, y down. */
    project(v, out = new THREE.Vector3()) {
      out.copy(v).sub(center).divideScalar(h).applyQuaternion(inverse);
      const k = cam.focal / (D - out.z);
      return out.set(0.5 + (cam.x + out.x * k) / cam.aspect, 0.5 - cam.y - out.y * k, D - out.z);
    },
  };
}
