/** OWNER: art. Compacts, palettes and jars whose every face has its own flat, completed picture: closed lofts
 * (a contour carried along a profile), a hinge or a loose-lid path, and the photographing camera's perspective. */
import * as T from "three";
import type { CaseItem, Crafted, CraftedPart } from "../../../../../scripts/three-fit/schema-cases";
import type { Item, StageHost } from "../../stage";
import { pillow } from "../tubes/assembly";

const vertex = `
attribute vec2 spot; varying vec2 at; varying vec3 now; varying vec3 home; uniform mat3 turn;
#ifdef LOOK
varying vec3 spine; varying vec3 eye; uniform vec3 axis;
#endif
void main() {
  at = spot; home = normal; now = turn * normal;
#ifdef LOOK
  spine = turn * axis; eye = -(modelViewMatrix * vec4(position, 1.)).xyz;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const fragment = `
varying vec2 at; varying vec3 now; varying vec3 home;
#ifdef LOOK
varying vec3 spine; varying vec3 eye; uniform vec4 look, strip; uniform float inked;
#endif
uniform sampler2D stock; uniform vec3 pigment; uniform float printed, gloss, metal, edge, veil, stay; uniform vec3 sheen; uniform vec2 plate;
float lamp(vec3 n) { return .74 + .3 * max(dot(n, normalize(vec3(-.35, .55, .75))), 0.); }
float box(vec3 n) {
  vec3 r = reflect(vec3(0., 0., -1.), n);
  return smoothstep(.25, .75, r.y) * (1. - smoothstep(.55, .95, abs(r.x + .15))) + .5 * smoothstep(.6, .9, -r.x) * smoothstep(-.6, .2, r.y);
}
void main() {
  vec3 n = normalize(now), o = normalize(home);
  if (!gl_FrontFacing) { n = -n; o = -o; }
  vec3 c;
#ifdef LOOK
  {
    // Round and shiny or clear: its lights, its walls and what is inside stay where the eye sees them; only the print turns.
    vec3 e = isOrthographic ? vec3(0., 0., 1.) : normalize(eye), a = normalize(spine), h = n - a * dot(n, a);
    float u = dot(h / max(length(h), .001), normalize(cross(a, e)));
    c = texture2D(stock, vec2(look.x + (.5 + .5 * clamp(u, -.99, .99)) * look.z, look.y + clamp((at.y - strip.y) / strip.w, .002, .998) * look.w)).rgb;
    if (inked > .5) c = mix(c, texture2D(stock, at, -.7).rgb, texture2D(stock, at + plate, -.7).g);
  }
#else
  if (printed > .5) {
    c = texture2D(stock, at, -.7).rgb;
    c = c * clamp(1. + .7 * (lamp(n) - lamp(o)), .6, 1.15) + vec3(gloss * .6) * max(box(n) - box(o), 0.);
  } else {
    c = pigment * lamp(n) + vec3(gloss) * box(n);
    if (metal > 0.) {
      vec3 r = reflect(vec3(0., 0., -1.), n);
      float sky = .5 + .5 * sin(5.2 * r.y + 2.1 * r.x + .6);
      c = mix(c, pigment * (.5 + .62 * sky) + vec3(.22) * pow(sky, 6.), metal);
    }
  }
#endif
  if (edge > 0.) c = mix(c, sheen, (1. - smoothstep(edge * .7, edge, n.z)) * smoothstep(-.1, .3, n.y));
  float a = 1.;
  if (veil > 0.) a = printed > .5 && plate.x < 9. ? mix(veil, 1., texture2D(stock, at + plate).g) : veil;
  gl_FragColor = vec4(c, a * stay);
  #include <colorspace_fragment>
}`;

type P2 = [number, number];
/** The outline drawn in by `inset`; every inset gives the same number of points. */
function contour(p: CraftedPart, inset: number): P2[] {
  const w = p.w - 2 * inset, h = p.h - 2 * inset, out: P2[] = [];
  if (p.pts) return p.pts.map(([x, y]) => [x * w, y * h]);
  if (p.s === "e") {
    const n = 112;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const x = (Math.cos(a) * w) / 2, y = (Math.sin(a) * h) / 2;
      out.push([x, p.cut ? Math.max(y, -h / 2 + p.cut[0] * Math.max(0, 1 - inset / 40) - p.cut[1] * x * x) : y]); }
    return out;
  }
  const r = Math.max(0.3, Math.min(p.r! - inset, w / 2 - 0.1, h / 2 - 0.1)), n = 9;
  ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).forEach(([sx, sy], j) => {
    for (let i = 0; i <= n; i++) {
      const a = ((j + i / n) * Math.PI) / 2;
      out.push([sx * (w / 2 - r) + Math.cos(a) * r, sy * (h / 2 - r) + Math.sin(a) * r]);
    }
  });
  return out;
}

function loft(p: CraftedPart, c: Crafted): T.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const g = new T.BufferGeometry();
  const rings = p.prof.map(([i, z]) => ({ z, hub: i < 0, pts: i < 0 ? contour(p, 0).map(() => [0, 0] as P2) : contour(p, i) }));
  const count = rings[0]!.pts.length;
  // A wide round-over along the far edge only: how high the part may still reach there, and which way it then faces.
  const top = Math.max(...p.prof.map(q => q[1])), [rr, from] = p.roll ?? [0, 0];
  const over = (y: number) => (rr ? Math.min(1, Math.max(0, (y - (p.h / 2 - rr)) / rr)) : 0);
  const cap = (j: number, y: number, z: number) => (rr ? Math.min(z, top - rr + rr * Math.sqrt(1 - over(y) ** 2) - (j < from ? p.roll![2] : 0)) : z);
  // Around the outline the direction outward; across the profile the slope.
  const away = contour(p, 0).map((_, i, a) => {
    const b = a[(i + 1) % count]!, d = a[(i + count - 1) % count]!;
    const v = new T.Vector2(b[1] - d[1], d[0] - b[0]);
    return v.normalize();
  });
  const slope = p.prof.slice(1).map(([i, z], j) => {
    const [i0, z0] = p.prof[j]!;
    const a = i0 < 0 ? p.w / 2 : i0, b = i < 0 ? p.w / 2 : i;
    return new T.Vector2(z - z0, b - a).normalize();
  });
  const soft = (j: number, end: number) => {
    const o = slope[j]!, q = slope[j + (end ? 1 : -1)];
    return q && q.dot(o) > 0.78 ? o.clone().add(q).normalize() : o;
  };
  const wall = [0];
  for (let i = 0; i < count; i++) {
    const a = rings.find(r => !r.hub)!.pts[i]!, b = rings.find(r => !r.hub)!.pts[(i + 1) % count]!;
    wall.push(wall[i]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  let start = 0;
  p.mats.forEach((mi, j) => {
    const m = c.mats[mi]!, box = m.t ? c.rects[m.t]! : null;
    const a = rings[j]!, b = rings[j + 1]!, na = soft(j, 0), nb = soft(j, 1);
    // A wall picture runs from its first band's foot to its last band's top.
    let lo = j, hi = j;
    while (p.mats[lo - 1] === mi) lo--;
    while (p.mats[hi + 1] === mi) hi++;
    const zl = rings[lo]!.z, zh = rings[hi + 1]!.z, vv = (z: number) => 1 - (z - zl) / (zh - zl || 1);
    const put = (r: typeof a, i: number, n: T.Vector2, v: number) => {
      const k = i % count, q = r.pts[k]!, o = away[k]!, z = cap(r === a ? j : j + 1, q[1], r.z), t = over(q[1]);
      pos.push(q[0], q[1], z);
      if (rr && j >= from && !m.wall && t > 0) nor.push(0, t, Math.sqrt(1 - t * t));
      else nor.push(o.x * n.x, o.y * n.x, n.y);
      if (rr) v = vv(z);
      if (!box) uv.push(0, 0);
      else {
        const [u, w] = m.wall ? [wall[i]! / wall[count]!, v] : [q[0] / p.w + 0.5, 0.5 - q[1] / p.h];
        uv.push((box[0] + u * box[2]) / c.atlas[0], 1 - (box[1] + w * box[3]) / c.atlas[1]);
      }
    };
    for (let i = 0; i < count; i++) {
      if (!b.hub) { put(a, i, na, vv(a.z)); put(b, i + 1, nb, vv(b.z)); put(b, i, nb, vv(b.z)); }
      if (!a.hub) { put(a, i, na, vv(a.z)); put(a, i + 1, na, vv(a.z)); put(b, i + 1, nb, vv(b.z)); }
    }
    g.addGroup(start, pos.length / 3 - start, mi);
    start = pos.length / 3;
  });
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setAttribute("spot", new T.Float32BufferAttribute(uv, 2));
  return g;
}

/** A six-sided section in a unit box, its corners just broken: `share` is how much of the width the front face takes. */
function hexagon(i: number, share: number): [number, number] {
  const b = 0.03, s = share, m = 1 - s, line: [number, number, number][] = [[0, 0, 1], [8, -s + b, 1], [9, -s - b * m, 1 - b], [16, -1 + b * m, b], [17, -1 + b * m, -b], [24, -s - b * m, -1 + b], [25, -s + b, -1], [32, 0, -1]];
  const k = i % ROUND, j = k > 32 ? ROUND - k : k, n = Math.max(1, line.findIndex(q => q[0] >= j)), [a, x, y] = line[n - 1]!, [c, u, v] = line[n]!, f = (j - a) / (c - a);
  return [(x + (u - x) * f) * (k > 32 ? -1 : 1), y + (v - y) * f];
}

/** A tower: sections of any width, depth and squareness stacked along z, the first point of each at the back. */
const ROUND = 64;
function tower(p: CraftedPart, c: Crafted): T.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], t = p.tiers!, g = new T.BufferGeometry();
  // The closing seam falls where the cosine is only nearly nought, which a very square section turns into a gap.
  const trim = (v: number) => (p.shut && Math.abs(v) < 1e-9 ? 0 : v);
  const rings = t.map(([z, w, h, e = 2, cx = 0, cy = 0]) => Array.from({ length: ROUND + 1 }, (_, i) => {
    if (e < 0) { const [x, y] = hexagon(i, -e); return new T.Vector3(cx + (w! / 2) * x, cy + (h! / 2) * y, z); }
    const a = (i / ROUND + 0.25) * Math.PI * 2, x = trim(Math.cos(a)), y = trim(Math.sin(a)), q = 2 / e;
    return new T.Vector3(cx + (w! / 2) * Math.sign(x) * Math.abs(x) ** q, cy + (h! / 2) * Math.sign(y) * Math.abs(y) ** q, z);
  }));
  const wide = t.reduce((b, v, i) => (v[1]! + v[2]! > t[b]![1]! + t[b]![2]! ? i : b), 0);
  const around = [0];
  for (let i = 0; i < ROUND; i++) around.push(around[i]! + rings[wide]![i]!.distanceTo(rings[wide]![i + 1]!));
  const along = [0];
  for (let j = 1; j < t.length; j++) along.push(along[j - 1]! + Math.hypot(t[j]![0]! - t[j - 1]![0]!, (t[j]![1]! - t[j - 1]![1]!) / 2, 1e-4));
  // The face normal of each cell; joined with its neighbours where they turn gently.
  const cell = rings.slice(1).map((b, j) => Array.from({ length: ROUND }, (_, i) => {
    const a = rings[j]!, u = b[(i + 1) % ROUND]!.clone().sub(a[i]!), v = b[i]!.clone().sub(a[(i + 1) % ROUND]!);
    const n = u.cross(v);
    return n.lengthSq() < 1e-12 ? new T.Vector3() : n.normalize();
  }));
  const smooth = (j: number, i: number, dj: number, di: number) => {
    const own = cell[j]![i]!, n = new T.Vector3();
    for (const [a, b] of [[j, i], [j, i + di], [j + dj, i], [j + dj, i + di]] as const) {
      const m = cell[a]?.[(b + ROUND) % ROUND];
      if (m && m.dot(own) > 0.72) n.add(m);
    }
    return n.lengthSq() ? n.normalize() : own;
  };
  let start = 0;
  p.mats.forEach((mi, j) => {
    const m = c.mats[mi]!, box = m.t ? c.rects[m.t]! : null;
    let lo = j, hi = j;
    while (p.mats[lo - 1] === mi) lo--;
    while (p.mats[hi + 1] === mi) hi++;
    const put = (r: number, i: number, di: number) => {
      const q = rings[r]![i]!, n = smooth(j, di > 0 ? i - 1 : i, r === j ? -1 : 1, di);
      pos.push(q.x, q.y, q.z); nor.push(n.x, n.y, n.z);
      if (!box) { uv.push(0, 0); return; }
      const [u, v] = m.wall ? [around[i]! / around[ROUND]!, 1 - (along[r]! - along[lo]!) / (along[hi + 1]! - along[lo]!)] : [q.x / p.w + 0.5, 0.5 - q.y / p.h];
      uv.push((box[0] + u * box[2]) / c.atlas[0], 1 - (box[1] + v * box[3]) / c.atlas[1]);
    };
    const dot = (r: number) => t[r]![1]! + t[r]![2]! < 1e-3;
    for (let i = 0; i < ROUND; i++) {
      if (!dot(j + 1)) { put(j, i, -1); put(j + 1, i + 1, 1); put(j + 1, i, -1); }
      if (!dot(j)) { put(j, i, -1); put(j, i + 1, 1); put(j + 1, i + 1, 1); }
    }
    g.addGroup(start, pos.length / 3 - start, mi);
    start = pos.length / 3;
  });
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setAttribute("spot", new T.Float32BufferAttribute(uv, 2));
  return g;
}

/** A soft thing: a cushion inside traced loops, its front and its back each with their own picture (both as seen from the front). */
function soft(p: CraftedPart, c: Crafted): T.BufferGeometry {
  const { loops, puff, deep = 1, bend } = p.soft!, whole = pillow(loops, puff, 0, 0, 1), pos = whole.getAttribute("position"), nor = whole.getAttribute("normal"), half = pos.count / 2;
  const xs = loops[0]!.filter((_, i) => !(i % 2)), ys = loops[0]!.filter((_, i) => i % 2), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const at: number[] = [], out: number[] = [], uv: number[] = [], g = new T.BufferGeometry(), n = new T.Vector3(), up = new T.Vector3(0, 1, 0), index = whole.index!;
  for (let j = 0; j < index.count; j++) {
    const i = index.getX(j), side = i < half ? 0 : 1, rim = pos.getZ(i) === 0, box = c.rects[c.mats[p.mats[side]!]!.t!]!;
    n.fromBufferAttribute(nor, i);
    if (rim) { n.z = 0; if (n.lengthSq() < 1e-6) n.z = side ? -1 : 1; } else n.z /= deep;
    n.normalize();
    let x = pos.getX(i), z = pos.getZ(i) * deep;
    if (bend) {
      // Laid round an upright cylinder: `bend` is where its middle is and how far it curves from there.
      const a = Math.asin(T.MathUtils.clamp((x - bend[0]) / bend[1], -1, 1)), far = bend[1] + z;
      x = bend[0] + Math.sin(a) * far; z = Math.cos(a) * far - bend[1]; n.applyAxisAngle(up, a);
    }
    at.push(x, pos.getY(i), z); out.push(n.x, n.y, n.z);
    uv.push((box[0] + ((pos.getX(i) - x0) / w) * box[2]) / c.atlas[0], 1 - (box[1] + ((-pos.getY(i) - y0) / h) * box[3]) / c.atlas[1]);
  }
  // Triangles come front first, then back, within each cell: sort them so each picture is one group.
  const order: number[] = [];
  for (const side of [0, 1]) { const from = order.length; for (let j = 0; j < index.count; j += 3) if ((index.getX(j) < half ? 0 : 1) === side) order.push(j, j + 1, j + 2); g.addGroup(from, order.length - from, p.mats[side]!); }
  const take = (a: number[], s: number) => new T.Float32BufferAttribute(order.flatMap(j => a.slice(j * s, j * s + s)), s);
  g.setAttribute("position", take(at, 3)); g.setAttribute("normal", take(out, 3)); g.setAttribute("spot", take(uv, 2));
  whole.dispose();
  return g;
}

/** A bent bar: part of a ring, for the lip a round lid closes with. */
function lip(p: CraftedPart, mi: number): T.BufferGeometry {
  const [r0, r1, z0, z1, a0, a1] = p.arc!, n = 40, pos: number[] = [];
  // A thumb lip runs out towards its ends.
  const foot = (a: number) => p.taper ? z1 + (z0 - z1) * Math.pow(Math.max(0, 1 - ((2 * (a - a0)) / (a1 - a0) - 1) ** 2), p.taper) : z0;
  const at = (a: number, r: number, z: number) => [Math.cos(a) * r, Math.sin(a) * r, z === z0 ? foot(a) : z];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, b = a0 + ((a1 - a0) * (i + 1)) / n;
    quad(at(a, r1, z0), at(b, r1, z0), at(b, r1, z1), at(a, r1, z1));
    quad(at(b, r0, z0), at(a, r0, z0), at(a, r0, z1), at(b, r0, z1));
    quad(at(a, r1, z1), at(b, r1, z1), at(b, r0, z1), at(a, r0, z1));
    quad(at(a, r0, z0), at(b, r0, z0), at(b, r1, z0), at(a, r1, z0));
  }
  quad(at(a0, r0, z0), at(a0, r1, z0), at(a0, r1, z1), at(a0, r0, z1));
  quad(at(a1, r1, z0), at(a1, r0, z0), at(a1, r0, z1), at(a1, r1, z1));
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // The bent faces are smooth.
  const nn = g.getAttribute("normal"), pp = g.getAttribute("position");
  for (let i = 0; i < nn.count; i++) if (Math.abs(nn.getZ(i)) < 0.5) {
    const l = Math.hypot(pp.getX(i), pp.getY(i)), side = nn.getX(i) * pp.getX(i) + nn.getY(i) * pp.getY(i);
    if (Math.abs(side) > l * 0.9) nn.setXYZ(i, Math.sign(side) * pp.getX(i) / l, Math.sign(side) * pp.getY(i) / l, 0);
  }
  g.setAttribute("spot", new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.addGroup(0, pos.length / 3, mi);
  return g;
}

export function craft(host: StageHost, item: CaseItem, reference: boolean, image?: HTMLImageElement): Item {
  const c = item.crafted!, [vw, vh] = item.frame!, k = Math.min(1.25 / vh, 1.15 / vw);
  const group = new T.Group();
  const film = image ? new T.Texture(image) : new T.Texture();
  if (image) { film.colorSpace = T.SRGBColorSpace; film.anisotropy = 4; film.needsUpdate = true; }
  const tile = (n: string) => { const [x, y, w, h] = c.rects[n]!; return new T.Vector4(x / c.atlas[0], 1 - (y + h) / c.atlas[1], w / c.atlas[0], h / c.atlas[1]); };
  const mats = c.mats.map(m => new T.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment,
    // Only a material that asks for it carries this code, so every other one keeps its very shader.
    ...(m.look ? { defines: { LOOK: 1 } } : {}), uniforms: {
    ...(m.look ? { look: { value: tile(m.look) }, strip: { value: tile(m.t!) }, inked: { value: m.mask ? 1 : 0 }, axis: { value: new T.Vector3(0, 1, 0) } } : {}),
    stock: { value: film }, pigment: { value: new T.Color(m.c ?? "#888888") }, printed: { value: m.t && image ? 1 : 0 },
    gloss: { value: m.gloss ?? 0.05 }, metal: { value: m.metal ?? 0 },
    veil: { value: m.clear ?? 0 }, stay: { value: 1 },
    plate: { value: m.mask && m.t ? new T.Vector2((c.rects[m.mask]![0] - c.rects[m.t]![0]) / c.atlas[0], (c.rects[m.t]![1] - c.rects[m.mask]![1]) / c.atlas[1]) : new T.Vector2(9, 9) }, edge: { value: m.sheen?.[1] ?? 0 }, sheen: { value: new T.Color(m.sheen?.[0] ?? "#ffffff") }, turn: { value: new T.Matrix3() } },
    ...(m.clear ? { transparent: true, depthWrite: false } : {}) }));
  // Everything hangs in one frame measured in photo pixels, y up from the photo's lower edge.
  const world = new T.Group();
  world.scale.setScalar(k);
  world.position.set((-vw / 2) * k, 0, 0);
  group.add(world);
  const teams = new Map<string, T.Group>();
  const team = (n: string) => {
    let g = teams.get(n);
    if (!g) { g = new T.Group(); g.name = n; world.add(g); teams.set(n, g); }
    return g;
  };
  // The camera that took the photo stood close: things nearer to it are larger, from whichever side one looks.
  const keep = new T.Matrix4(), bend = new T.Matrix4(), seen = new T.Matrix4(), pin = new T.Vector3(), away = new T.Vector3(), still = new T.Quaternion();
  /** Where that camera looked at, in the scene, for a view turned as `view` is; and how far off it stood. */
  const lens = (view: T.Matrix4, to: T.Vector3) => {
    const [x, y, z, far] = c.lens!;
    let eye = y;
    if (c.stand) {
      // The floor and its shadow are not bent, so away from the photo's own view the eye is the player's.
      away.setFromMatrixColumn(view, 2).applyQuaternion(world.getWorldQuaternion(still).invert());
      const flat = Math.hypot(away.x, away.z);
      eye = T.MathUtils.clamp(y - (far * away.y) / Math.max(flat, 1e-3), 0, Math.max(0, y)) * (1 - T.MathUtils.smoothstep(Math.abs(Math.atan2(away.x, away.z)), 0, 0.3));
    }
    to.set(x, eye, z).applyMatrix4(world.matrixWorld);
    return far * k * group.matrixWorld.getMaxScaleOnAxis();
  };
  const watch = (mesh: T.Mesh) => {
    if (c.lens) mesh.userData.lens = lens;
    mesh.onBeforeRender = (_r, _s, camera, _g, material) => {
      keep.copy(mesh.matrixWorld);
      seen.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
      const own = material as T.ShaderMaterial;
      if (own.uniforms?.turn) { (own.uniforms.turn.value as T.Matrix3).setFromMatrix4(seen); own.uniformsNeedUpdate = true; if (own.uniforms.axis) (own.uniforms.axis.value as T.Vector3).copy(mesh.userData.axis as T.Vector3); }
      if (!c.lens || !(camera as T.PerspectiveCamera).isPerspectiveCamera) return;
      const f = lens(camera.matrixWorld, pin);
      pin.applyMatrix4(camera.matrixWorldInverse);
      const d = -pin.z, q = 1 / d - 1 / f;
      bend.set(1, 0, -pin.x / f, (-pin.x * d) / f, 0, 1, -pin.y / f, (-pin.y * d) / f, 0, 0, d / f, -d + (d * d) / f, 0, 0, q, 1 + q * d);
      mesh.matrixWorld.copy(camera.matrixWorld).multiply(bend).multiply(seen);
    };
    mesh.onAfterRender = () => { mesh.matrixWorld.copy(keep); };
  };
  for (const p of c.parts) {
    const g = p.soft ? soft(p, c) : p.tiers ? tower(p, c) : p.arc ? lip(p, p.mats[0]!) : loft(p, c);
    // Set where it was photographed, so a normal at rest is the normal the photo saw.
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...p.at), new T.Quaternion(...p.q), new T.Vector3(1, 1, 1)));
    const mesh = new T.Mesh(g, mats);
    mesh.name = p.n;
    mesh.userData.axis = new T.Vector3(0, 0, 1).applyQuaternion(new T.Quaternion(...p.q));
    watch(mesh);
    team(p.team).add(mesh);
  }
  const balls = c.balls;
  if (balls) {
    const one = new T.IcosahedronGeometry(1, 3), p = one.getAttribute("position"), n = p.count, all = balls.list.length;
    const pos = new Float32Array(n * all * 3), nor = new Float32Array(n * all * 3), uv = new Float32Array(n * all * 2);
    const g = new T.BufferGeometry(), box = c.rects[balls.t]!;
    const put = new T.Vector3(), out = new T.Vector3(), q = new T.Quaternion(...balls.q), at = new T.Vector3(...balls.at);
    balls.list.forEach(([x, y, z, r, cell], i) => {
      for (let j = 0; j < n; j++) {
        out.fromBufferAttribute(p, j).normalize();
        put.copy(out).multiplyScalar(r).add(new T.Vector3(x, y, z)).applyQuaternion(q).add(at);
        put.toArray(pos, (i * n + j) * 3);
        const v = out.clone().applyQuaternion(q);
        v.toArray(nor, (i * n + j) * 3);
        // Each pearl wears its own picture, its far half the same picture mirrored.
        const cols = balls.cols, s = box[2] / cols;
        uv[(i * n + j) * 2] = (box[0] + ((cell % cols) + 0.5 + out.x * 0.44) * s) / c.atlas[0];
        uv[(i * n + j) * 2 + 1] = 1 - (box[1] + (Math.floor(cell / cols) + 0.5 - out.y * 0.44) * s) / c.atlas[1];
      }
    });
    g.setAttribute("position", new T.BufferAttribute(pos, 3));
    g.setAttribute("normal", new T.BufferAttribute(nor, 3));
    g.setAttribute("spot", new T.BufferAttribute(uv, 2));
    one.dispose();
    const mesh = new T.Mesh(g, mats[balls.m]);
    mesh.name = "pearls";
    watch(mesh);
    team("base").add(mesh);
  }
  for (const m of c.moves) if (m.rides) team(m.rides).add(team(m.team));
  const movers = c.moves.map(m => {
    const g = team(m.team);
    if (m.hinge) {
      const [x, y, z] = m.hinge, axis = new T.Vector3(...m.axis!);
      const inner = new T.Group();
      inner.add(...g.children);
      inner.position.set(-x, -y, -z);
      g.add(inner);
      g.position.set(x, y, z);
      const [from, to] = m.when ?? [0, 1];
      // Below 0 it opens on past the photo.
      return (q: number) => { g.quaternion.setFromAxisAngle(axis, q < 0 ? Math.sign(m.angle!) * (m.wide ?? 0) * q : m.angle! * T.MathUtils.clamp((q - from) / (to - from), 0, 1)); };
    }
    // A loose part: about its own middle, along a path that clears its neighbours.
    const inner = new T.Group(), home = new T.Vector3(...m.path![0]!);
    inner.add(...g.children);
    inner.position.copy(home).negate();
    g.add(inner);
    const line = new T.CatmullRomCurve3(m.path!.map(v => new T.Vector3(...v)), false, "centripetal");
    const still = new T.Quaternion(), end = new T.Quaternion(...m.spin!), [from, to] = m.when ?? [0, 1];
    return (q: number) => {
      const s = T.MathUtils.clamp((q - from) / (to - from), 0, 1);
      line.getPoint(s, g.position);
      g.quaternion.slerpQuaternions(still, end, T.MathUtils.smoothstep(s, 0.1, 0.8));
    };
  });
  if (c.lens) {
    // The room the item takes as the lens draws it: read when the view is framed, never drawn nor touched.
    const [x, y, z, f] = c.lens, all = new T.Box3(), v = new T.Vector3();
    for (const g of teams.values()) g.traverse(o => {
      const p = (o as T.Mesh).geometry?.getAttribute("position");
      if (p) for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const q = 1 / (1 - (v.z - z) / f);
        all.expandByPoint(v.set(x + (v.x - x) * q, y + (v.y - y) * q, v.z));
      }
    });
    if (c.stand) all.min.y = 0;
    const size = all.getSize(new T.Vector3()), room = new T.Mesh(new T.BoxGeometry(size.x, size.y, 1));
    all.getCenter(room.position);
    room.visible = false;
    room.name = "room";
    room.raycast = () => {};
    world.add(room);
  }
  // One set of numbers for each thing that can be done; most items have one. Each runs from 0, the photo, to 1;
  // where the photo shows a lid half open it also opens on past the photo, to -1.
  const acts = (c.acts ?? [{ say: ["Open", "Close"] as [string, string], shut: c.shut, tap: [] as string[] }]).map((a, i) => ({
    ...a, i, low: c.moves.some(m => (m.act ?? 0) === i && m.wide) ? -1 : 0, t: 0, goal: 0, speed: 0, held: null as number | null, slow: c.moves.some(m => (m.act ?? 0) === i && m.path) ? 28 : 60,
  }));
  type Act = (typeof acts)[number];
  let used = false;
  let ground = () => {};
  const pose = () => {
    movers.forEach((m, i) => m(acts[c.moves[i]!.act ?? 0]!.t));
    ground();
    // Shadows the lid threw on what lies under it go as it lifts.
    c.mats.forEach((m, i) => { if (m.fade) mats[i]!.uniforms.stay!.value = Math.max(0, 1 - Math.abs(acts[0]!.t) * 4); });
  };
  if (c.rest) {
    // The photo's lower edge is not where it stands: down onto its true lowest point, as photographed and, with one thing to do, all the way through it.
    const v = new T.Vector3(), one = acts.length === 1 && c.moves.length ? acts[0]! : null;
    const lowest = (t: number) => {
      if (one) one.t = t;
      pose();
      group.updateMatrixWorld(true);
      let low = Infinity;
      for (const g of teams.values()) g.traverse(o => {
        const p = (o as T.Mesh).geometry?.getAttribute("position");
        if (p) for (let i = 0; i < p.count; i++) low = Math.min(low, v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).y);
      });
      return low < Infinity ? low : 0;
    };
    if (one) {
      const n = one.low < 0 ? 32 : 16, lows = Array.from({ length: n + 1 }, (_, i) => lowest(one.low + (i * (1 - one.low)) / n));
      one.t = 0;
      ground = () => {
        const at = ((one.t - one.low) / (1 - one.low)) * n, i = Math.min(n - 1, Math.floor(at));
        world.position.y = -T.MathUtils.lerp(lows[i]!, lows[i + 1]!, at - i);
      };
    } else world.position.y = -lowest(0);
  }
  // Photographed shut: its other end is open.
  const isOpen = (a: Act) => (a.goal < 0.5) !== !!a.shut;
  const settle = (a: Act, to: number) => {
    a.goal = to;
    used = true;
    if (host.reduced) { a.t = to; a.speed = 0; pose(); }
    host.changed();
  };
  const toggle = (a: Act) => settle(a, a.goal > 0.5 ? a.low : 1);
  const word = (a: Act) => isOpen(a) ? a.say[1] : a.say[0];
  const wider = acts.find(a => a.low);
  // Opened fully it takes more room than the photo: the camera steps back by what a square picture needs.
  const near = Math.max(0.58 * vh, 0.62 * vw);
  let reach = c.tall ? 0.58 * (2 * c.tall - vh) : 0, side = 0;
  if (wider && !reach) {
    acts.forEach(a => { a.t = a.low; });
    pose();
    group.updateMatrixWorld(true);
    const flat = world.matrixWorld.clone().invert(), v = new T.Vector3(), ends = [Infinity, -Infinity], [x, y, z, f] = c.lens ?? [0, 0, 0, Infinity];
    for (const g of teams.values()) g.traverse(o => {
      const p = (o as T.Mesh).geometry?.getAttribute("position");
      if (p) for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(flat);
        const q = 1 / (1 - (v.z - z) / f);
        reach = Math.max(reach, 1.16 * Math.abs(y + (v.y - y) * q - vh / 2));
        const across = x + (v.x - x) * q;
        ends[0] = Math.min(ends[0]!, across);
        ends[1] = Math.max(ends[1]!, across);
      }
    });
    // One that opens sideways is also looked at in its new middle.
    side = (ends[0]! + ends[1]!) / 2 - vw / 2;
    if (Math.abs(side) < 0.05 * vw) side = 0;
    reach = Math.max(reach, 1.24 * Math.max(ends[1]! - vw / 2 - side, vw / 2 + side - ends[0]!));
    acts.forEach(a => { a.t = 0; });
  }
  pose();
  void reference;
  const owner = new Map<string, Act>();
  c.moves.forEach(m => owner.set(m.team, acts[m.act ?? 0]!));
  acts.forEach(a => a.tap.forEach(n => owner.set(n, a)));
  return {
    name: item.kind, group, frame: { width: vw * k, height: vh * k },
    step(dt) {
      for (const a of acts) {
        const aim = a.held ?? a.goal;
        a.speed += ((aim - a.t) * a.slow - a.speed * (a.slow > 30 ? 13 : 9.5)) * dt;
        a.t = T.MathUtils.clamp(a.t + a.speed * dt, a.low, 1);
        if ((a.t === a.low && a.speed < 0) || (a.t === 1 && a.speed > 0)) a.speed = 0;
        if (Math.abs(aim - a.t) < 0.0004 && Math.abs(a.speed) < 0.005) { a.t = aim; a.speed = 0; }
      }
    },
    sync: pose,
    busy: () => acts.some(a => a.held !== null || a.speed !== 0 || a.t !== a.goal),
    grab(hit) {
      let mine: Act | undefined;
      hit.object.traverseAncestors(o => { mine ??= owner.get(o.name); });
      if (!mine) return null;
      const a = mine, start = a.t;
      return {
        move(_ray, dx, dy) {
          if (a.held === null && Math.hypot(dx, dy) < 4) return;
          // Pushed upwards from the photo, a lid that opens wider goes on opening; any other way it closes.
          const on = a.low < 0 && start > a.low && start < 0.5 && dy < -Math.abs(dx);
          a.held = T.MathUtils.clamp(start + (start < 0.5 && !on ? 1 : -1) * Math.hypot(dx, dy) * (1 - a.low) / 200, a.low, 1);
          if (host.reduced) { a.t = a.held; pose(); }
        },
        end(tap) {
          const last = a.held;
          a.held = null;
          if (tap) toggle(a);
          else if (last !== null) settle(a, last > (start < 0 ? 0 : 0.5) ? 1 : a.low);
        },
      };
    },
    nudge() { if (!host.reduced) acts[0]!.speed = acts[0]!.t > 0.5 ? -0.6 : 0.6; },
    hint: () => used || !c.moves.length ? "" : c.all ? (isOpen(acts[0]!) ? c.all[1] : c.all[0]) : c.acts ? word(acts[0]!) : isOpen(acts[0]!) ? "Close it" : "Open it",
    actions: () => !c.moves.length ? [] : c.all ? [{ id: "open", label: isOpen(acts[0]!) ? c.all[1] : c.all[0] }]
      : acts.map(a => ({ id: a.i ? "open" + a.i : "open", label: word(a) })),
    act(id, down) {
      if (!down) return;
      if (id === "open" && c.all) {
        const to = !isOpen(acts[0]!);
        for (const a of acts) if (isOpen(a) !== to) toggle(a);
      } else if (id.startsWith("open")) { const a = acts[+id.slice(4)]; if (a) toggle(a); }
      if (id === "other") acts.forEach(a => settle(a, 1));
      if (id === "stop") acts.forEach(a => settle(a, 0));
      if (id === "wide") acts.forEach(a => settle(a, a.low));
      if (id === "mid") { for (const a of acts) { a.t = a.goal = 0.5; a.speed = 0; } pose(); host.changed(); }
    },
    state: () => ({ open: isOpen(acts[0]!), travel: Math.max(0, acts[0]!.t) }),
    // A wide or deep set: far enough back for every side of it, and for what is pulled out.
    ...(wider || c.room ? { room: () => (c.room ? c.room[0] + (c.room[1] - c.room[0]) * T.MathUtils.smoothstep(Math.max(0, ...acts.map(a => a.t)), 0, 0.3) : 1)
      * (wider ? 1 + Math.min(0, wider.t) * (1 - near / Math.max(near, reach)) : 1) } : {}),
    ...(wider ? { middle: () => -Math.min(0, wider.t) * side * k } : {}),
    dispose: () => { film.dispose(); mats.forEach(m => m.dispose()); },
  };
}
