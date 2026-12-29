// Fit only rigid camera angles. Rasterize closed solids on short scanlines
// to keep inner contours (bands and lenses) in the objective. The fitted
// view is always rendered again at full resolution by the shared batch.
export function solve(group, camera, mask) {
  const T = globalThis.three;
  const xyz = [], triangles = [];
  group.updateMatrixWorld(true);
  group.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.name === 'letters') return;
    const geo = o.geometry, p = geo.attributes.position;
    const offset = xyz.length / 3;
    const v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      xyz.push(v.x, v.y, v.z);
    }
    if (geo.index) for (const i of geo.index.array) triangles.push(offset + i);
    else for (let j = 0; j < p.count; j++)triangles.push(offset + j);
  });
  const a = new Float32Array(xyz.length / 3), b = new Float32Array(a.length);
  const { w, h, d } = mask;
  const pitch = w + 2 * h, raster = new Uint8Array(pitch * h);
  function loss(angles) {
    const m = new T.Matrix4().makeRotationFromEuler(new T.Euler(...angles, 'ZXY')).elements;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0, j = 0; i < xyz.length; i += 3, j++) {
      const x = xyz[i], y = xyz[i + 1], z = xyz[i + 2];
      const u = a[j] = m[0] * x + m[4] * y + m[8] * z, v = b[j] = -m[1] * x - m[5] * y - m[9] * z;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    if (camera.distance) {
      const cy = y1 - (y1 - y0) * camera.horizon, cx = (x0 + x1) / 2;
      let near = -Infinity, far = Infinity;
      const depths = new Float32Array(a.length);
      for (let i = 0, j = 0; i < xyz.length; i += 3, j++) {
        const z = depths[j] = m[2] * xyz[i] + m[6] * xyz[i + 1] + m[10] * xyz[i + 2];
        near = Math.max(z, near); far = Math.min(z, far);
      }
      const eye = (near + far) / 2 + camera.distance * (y1 - y0);
      x0 = y0 = Infinity; x1 = y1 = -Infinity;
      for (let i = 0; i < a.length; i++) {
        const x = a[i] = (a[i] - cx) / (eye - depths[i]), y = b[i] = (b[i] - cy) / (eye - depths[i]);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    const scale = h / (y1 - y0);
    for (let i = 0; i < a.length; i++) {
      a[i] = (a[i] - (x1 + x0) / 2) * scale + pitch / 2;
      b[i] = (b[i] - y0) * scale;
    }
    raster.fill(0);
    for (let i = 0; i < triangles.length; i += 3) {
      let l = triangles[i], mid = triangles[i + 1], r = triangles[i + 2];
      if (b[l] > b[mid]) [l, mid] = [mid, l];
      if (b[l] > b[r]) [l, r] = [r, l];
      if (b[mid] > b[r]) [mid, r] = [r, mid];
      for (let y = Math.round(b[l]); y < Math.round(b[r]); y++) {
        const t = y + .5;
        const j = t < b[mid] ? l : r;
        const left = a[l] + (t - b[l]) * (a[r] - a[l]) / (b[r] - b[l]);
        const right = a[j] + (t - b[j]) * (a[mid] - a[j]) / (b[mid] - b[j]);
        const x0 = Math.max(0, Math.round(Math.min(left, right)));
        const x1 = Math.min(pitch, Math.round(Math.max(left, right)));
        if (x1 > x0) raster.fill(1, y * pitch + x0, y * pitch + x1);
      }
    }
    let diff = 0;
    for (let i = 0; i < raster.length; i++) {
      const x = i % pitch - h;
      diff += raster[i] !== (x < 0 || x >= w ? 0 : d[Math.floor(i / pitch) * w + x]);
    }
    return diff;
  }
  let best = camera.angles, error = loss(best);
  for (const step of [.5, .25, .125, .0625, .03125, .015625]) {
    for (let pass = 0; pass < 2; pass++)for (let i = 0; i < 3; i++) {
      if (!camera.limits[i]) continue;
      for (const sign of [-1, 1]) {
        const q = best.slice();
        q[i] += sign * step * camera.limits[i];
        if (Math.abs(q[i] - camera.angles[i]) > camera.limits[i]) continue;
        const e = loss(q);
        if (e < error) { best = q; error = e; }
      }
    }
  }
  group.rotation.set(...best, 'ZXY');
  return best.map(x => +x.toFixed(6));
}

// An off-axis perspective camera keeps vertical edges parallel when
// the optical axis is at the base. Fit with one common pixels/unit.
export function perspective(group, lens, camera) {
  const T = globalThis.three;
  const { distance, horizon } = camera;
  const box = new T.Box3().setFromObject(group, true);
  const extent = box.getSize(new T.Vector3());
  const center = box.getCenter(new T.Vector3());
  const z = center.z + distance * extent.y;
  const y = box.min.y + horizon * extent.y;
  const range = new T.Box3(), v = new T.Vector3();
  group.traverse(o => {
    if (!o.isMesh || o.name === 'letters') return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      range.expandByPoint(v.set((v.x - center.x) / (z - v.z), (v.y - y) / (z - v.z), 0));
    }
  });
  const size = range.getSize(v), at = range.getCenter(new T.Vector3());
  lens.position.set(center.x, y, z);
  lens.near = (z - box.max.z) * .9;
  lens.far = (z - box.min.z) * 1.1;
  lens.fov = 360 / Math.PI * Math.atan(.52 * size.y);
  lens.aspect = size.x * 1.06 / (size.y * 1.04);
  lens.updateProjectionMatrix();
  lens.projectionMatrix.elements[8] = at.x * lens.projectionMatrix.elements[0];
  lens.projectionMatrix.elements[9] = at.y * lens.projectionMatrix.elements[5];
  lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
  lens.updateMatrixWorld();
  return Math.round(480 * lens.aspect);
}
