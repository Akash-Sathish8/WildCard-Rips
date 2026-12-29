import * as T from 'three';
import type { Item, StageHost } from '../../stage';

/** A built set from `<id>.mesh.bin`: a gzipped JSON header and unsigned varints, made by three-fit/lego/assemble.mjs. */
type Head = {
  camera: [yaw: number, pitch: number, roll: number, near: number, scale: number, x: number, y: number];
  aspect: [number, number];
  unit: number;
  palette: [number, number, number][];
  lo: [number, number, number];
  size: number;
  vertices: number;
  /** Per run: faces, color, brick code, chunk. 0: no seams, 1: brick seams. In a header without `mirror`, 2 and 3 are the same two for unprinted bricks (photo pixels of their own color only); in one with it, 2: no seams, never mirrored, 3: the same, built by hand. */
  runs: [number, number, number, number][];
  homes: Record<string, [number, number, number]>;
  /** x, y, z, color, layer. */
  studs: [number, number, number, number, number][];
  /** The level cut above layer i: closed regions with color, outlines and studs (1/10000 units). Shown only while it builds. */
  /** 1: what the photo saw of a car is mirrored (z = 0) onto the side it did not see; 2: plain-colored parts, so a neighbor's color never lands on them; 3: round things (helmets), no print where the photo grazes them; `flips` are lettered panels [x0, x1, y0, y1] kept readable there. */
  /** 1: the depth picture reaches as far as the set does; absent: 1.6, as the set was packed and scored. Set by three-fit/lego/deep.mjs. */
  deep?: 1;
  /** Written, even as 0, by the packer of mirrored sets only: its presence tells which meaning codes 2 and 3 have. */
  mirror?: number;
  flips?: [number, number, number, number][];
  caps: { y: number; q: { c: number; p: number[][]; s: number[] }[] }[];
};
export type Built = { head: Head; position: Float32Array; index: Uint32Array };

export function read(bytes: Uint8Array): Built {
  const long = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + long))) as Head;
  let at = 4 + long;
  const next = () => {
    let n = 0, shift = 0, b;
    do { b = bytes[at++]!; n |= (b & 127) << shift; shift += 7; } while (b & 128);
    return n;
  };
  const signed = () => { const n = next(); return n & 1 ? -(n + 1) / 2 : n / 2; };
  const position = new Float32Array(head.vertices * 3);
  for (let k = 0; k < 3; k++) {
    let v = 0;
    for (let i = 0; i < head.vertices; i++) { v += signed(); position[i * 3 + k] = head.lo[k]! + (v / 8191) * head.size; }
  }
  const faces = head.runs.reduce((n, r) => n + r[0], 0);
  const index = new Uint32Array(faces * 3);
  let high = 0;
  for (let i = 0; i < index.length; i++) { const back = next(); index[i] = high - back; if (!back) high++; }
  return { head, position, index };
}

export async function fetchBuilt(url: string): Promise<Built> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw Error('Missing LEGO mesh');
  return read(new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
}

/** One corner per face corner; normals shared only across soft edges. */
function corners({ head, position, index }: Built) {
  const n = index.length, count = n / 3;
  const face = new Float32Array(n), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = position[index[i]! * 3 + k]!;
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (let f = 0; f < count; f++) {
    a.fromArray(pos, f * 9); b.fromArray(pos, f * 9 + 3).sub(a); c.fromArray(pos, f * 9 + 6).sub(a);
    b.cross(c).toArray(face, f * 3);
  }
  const start = new Uint32Array(head.vertices + 1), list = new Uint32Array(n);
  for (const v of index) start[v + 1]!++;
  for (let v = 0; v < head.vertices; v++) start[v + 1]! += start[v]!;
  const fill = start.slice();
  for (let i = 0; i < n; i++) list[fill[index[i]!]!++] = (i / 3) | 0;
  const size = new Float32Array(count);
  for (let f = 0; f < count; f++) size[f] = Math.hypot(face[f * 3]!, face[f * 3 + 1]!, face[f * 3 + 2]!) || 1;
  for (let i = 0; i < n; i++) {
    const f = (i / 3) | 0, v = index[i]!;
    let x = 0, y = 0, z = 0;
    for (let j = start[v]!; j < start[v + 1]!; j++) {
      const g = list[j]!;
      const dot = (face[f * 3]! * face[g * 3]! + face[f * 3 + 1]! * face[g * 3 + 1]! + face[f * 3 + 2]! * face[g * 3 + 2]!) / (size[f]! * size[g]!);
      if (dot > 0.86) { x += face[g * 3]!; y += face[g * 3 + 1]!; z += face[g * 3 + 2]!; }
    }
    const l = Math.hypot(x, y, z) || 1;
    nor[i * 3] = x / l; nor[i * 3 + 1] = y / l; nor[i * 3 + 2] = z / l;
  }
  const paint = head.palette.map(([r, g, l]) => new T.Color().setRGB(r / 255, g / 255, l / 255, T.SRGBColorSpace));
  let at = 0;
  for (const [faces, color, seam] of head.runs) for (const end = at + faces * 3; at < end; at++) { paint[color]!.toArray(col, at * 4); col[at * 4 + 3] = seam; }
  return { pos, nor, col, paint };
}

const PHOTO = `
  uniform mat3 view3; uniform vec4 lens; uniform float reach; varying vec4 vPhoto;
  vec4 toPhoto(vec3 p) { vec3 q = view3 * p; float w = 1.0 - q.z * lens.x; return vec4(q.x * lens.y + lens.z * w, -q.y * lens.y + lens.w * w, -q.z / reach, w); }`;

/** Photo on what its camera saw, flat brick color with seams everywhere else. */
export function built(host: StageHost, data: Built, photo: HTMLImageElement): Item {
  const { head } = data, [yaw, pitch, roll, near, scale, cx, cy] = head.camera;
  const { pos, nor, col, paint } = corners(data);
  const attrs = { position: new T.BufferAttribute(pos, 3), normal: new T.BufferAttribute(nor, 3), color: new T.BufferAttribute(col, 4) };
  const view3 = new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationZ(roll).multiply(new T.Matrix4().makeRotationX(pitch)).multiply(new T.Matrix4().makeRotationY(yaw)));
  // How deep the set stands along the photo's line of sight: in a set marked `deep` all of it fits in the depth picture.
  let reach = 1.6;
  if (head.deep) for (let i = 0, e = view3.elements; i < pos.length; i += 3) { const z = e[2]! * pos[i]! + e[5]! * pos[i + 1]! + e[8]! * pos[i + 2]!; reach = Math.max(reach, Math.abs(z) / (1 - z * near) * 1.02); }
  const map = new T.Texture(photo);
  map.colorSpace = T.SRGBColorSpace; map.flipY = false; map.anisotropy = 8; map.needsUpdate = true;
  const W = Math.round(1280 * head.aspect[0]), H = Math.round(1280 * head.aspect[1]);
  const target = new T.WebGLRenderTarget(W, H, { depthTexture: new T.DepthTexture(W, H, T.UnsignedIntType), minFilter: T.NearestFilter, generateMipmaps: false, magFilter: T.NearestFilter });
  const uniforms = {
    view3: { value: view3 }, lens: { value: new T.Vector4(near, scale, cx, cy) }, photo: { value: map }, depths: { value: target.depthTexture }, plain: { value: target.texture },
    aspect: { value: new T.Vector2(...head.aspect) }, reach: { value: reach }, texel: { value: 1 / 1280 }, unit: { value: head.unit }, origin: { value: new T.Vector3(...head.lo) },
    twin: { value: head.mirror ?? 0 }, coded: { value: head.mirror === undefined ? 0 : 1 }, flips: { value: Array.from({ length: 8 }, (_, i) => new T.Vector4(...(head.flips?.[i] ?? [9, 9, 9, 9]))) },
  };
  const material = new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, side: T.DoubleSide });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = PHOTO + '\nvarying vec3 vAt; varying vec3 vFlat; varying float vTurn;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vAt = position; vFlat = normal; vPhoto = toPhoto(position);
      vTurn = dot(normalize(view3 * normal), normalize(vec3(0.0, 0.0, 1.0 / max(lens.x, 0.02)) - view3 * position));`);
    s.fragmentShader = `uniform sampler2D photo, depths, plain; uniform vec2 aspect; uniform float texel, unit; uniform vec3 origin; uniform mat4 turn; uniform mat3 view3; uniform vec4 lens; uniform float twin, coded, reach; uniform vec4 flips[8];
      varying vec4 vPhoto; varying vec3 vAt; varying vec3 vFlat; varying float vTurn; float print, close; vec3 groove, shot;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
      float alien(vec2 at, vec3 ink, vec3 own) {
        float mine = distance(ink, own), far = 0.0;
        if (mine < 0.3 || dot(own, vec3(0.33)) > 0.6 || dot(ink - own, vec3(0.33)) < 0.0) return 0.0;
        for (int i = 0; i < 16; i++) { float t = float(i) * 2.4; vec2 o = vec2(cos(t), sin(t)) * texel * (4.0 + float(i) * 1.6), b = vec2(at.x + o.x, aspect.y - at.y - o.y) / aspect; far = max(far, smoothstep(0.0, 0.1, mine - distance(ink, texture2D(plain, b).rgb) * 1.25)); }
        return far;
      }
      float line(float d, float px) { return 1.0 - smoothstep(0.018, 0.018 + max(px, 0.02), d); }\n` + s.fragmentShader
      .replace('#include <color_fragment>', `
        diffuseColor.rgb = vColor.rgb;
        vec2 at = vPhoto.xy / vPhoto.w, uv = at / aspect;
        vec3 seen = texture2D(photo, uv).rgb, own = sqrt(vColor.rgb), ink = sqrt(seen);
        float hide = 0.0, turned = vTurn; vec3 eye = vec3(0.0, 0.0, 1.0 / max(lens.x, 0.02)) * view3 - vAt;
        // Mirror 4: on a round shell the change from print to mirrored print follows the shape, not each facet.
        if (twin > 3.5 && vColor.a < 1.5) turned = min(vTurn + 0.3, dot(normalize(vec3(vAt.x, 0.0, vAt.z / 0.7)), normalize(eye)));
        float deep = vPhoto.z / vPhoto.w * 0.5 + 0.5, open = 0.0, spill = 0.0, mine = distance(ink, own);
        for (int i = 0; i < 9; i++) {
          vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * texel;
          open += step(deep - 0.006, texture2D(depths, vec2(at.x + o.x, aspect.y - at.y - o.y) / aspect).r) / 9.0;
          // Across an edge the photo may show the neighbour's color: then it is not this part's.
          o *= 7.0;
          vec2 b = vec2(at.x + o.x, aspect.y - at.y - o.y) / aspect;
          float d = texture2D(depths, b).r;
          if (d < 0.999 && abs(d - deep) > (twin > 0.5 ? 0.035 : 0.01)) spill = max(spill, smoothstep(0.0, 0.12, mine - distance(ink, texture2D(plain, b).rgb) * 1.25));
        }
        // Close to where the photo was taken from, even faces seen at a low angle look as they do in it; turned away they show their brick color.
        close = smoothstep(0.86, 0.975, dot(normalize(mat3(viewMatrix) * mat3(turn) * eye), normalize(vViewPosition)));
        print = smoothstep(mix(0.4, 0.1, close), mix(0.8, 0.4, close), open) * smoothstep(mix(0.32, 0.05, close), mix(0.46, 0.12, close), mix(turned, vTurn, close)) * (1.0 - spill * (1.0 - close));
        // Codes 2 and 3 in a set packed without mirror: unprinted, only photo pixels of their own color. With it: no seams, never mirrored.
        float bond = coded > 0.5 ? step(0.5, vColor.a) * step(vColor.a, 1.5) : mod(vColor.a + 0.5, 2.0) > 1.0 ? 1.0 : 0.0, sum = ink.r + ink.g + ink.b, mineSum = own.r + own.g + own.b;
        if (coded < 0.5 && vColor.a > 1.5) print *= 1.0 - max(smoothstep(0.14, 0.21, distance(ink / max(sum, 0.05), own / max(mineSum, 0.05)) * min(1.0, min(sum, mineSum) * 1.6)), smoothstep(0.38, 0.52, abs(sum - mineSum) / 3.0));
        if (twin > 0.5) print = max(print, smoothstep(0.75, 1.0, open) * smoothstep(0.2, 0.3, turned) * (1.0 - close) * (1.0 - spill));
        float faint = twin > 0.5 && twin < 2.5 ? smoothstep(0.75, 1.0, open) * smoothstep(0.1, 0.22, vTurn) * (1.0 - close) * (1.0 - spill) : 0.0;
        if (coded > 0.5 && vColor.a > 2.5) { print *= close; faint = 0.0; } // built by hand: the photo only from where it was taken
        // Lettered panels to leave plain: [x1, x0, ..] in the mirrored print; with y swapped too, also in the photo's own print once turned away from it.
        float bare = 0.0;
        if (twin > 0.5) for (int i = 0; i < 8; i++) { vec4 b = flips[i]; if (b.x > b.y) { vec2 e = min(vec2(vAt.x - b.y, vAt.y - min(b.z, b.w)), vec2(b.x - vAt.x, max(b.z, b.w) - vAt.y)); float h = smoothstep(0.0, 0.012, min(e.x, e.y)); if (flips[7].x < 1.0 && abs(vAt.z) > 0.3 && vAt.y < flips[7].x * 2.0 && length(vec2(abs(vAt.x) - 0.6, vAt.y - flips[7].x)) < flips[7].x * 1.1) h = 0.0; bare = max(bare, h); if (b.z > b.w) hide = max(hide, h); } }
        // The far side of something symmetric: the photo of the near side, mirrored.
        if (twin > 0.5 && print < 0.6 && abs(vAt.z) > 0.1 && vColor.a < 1.5) {
          vec3 q = vAt * vec3(1.0, 1.0, -1.0), m = vFlat * vec3(1.0, 1.0, -1.0);
          if (abs(m.z) > 0.35) for (int i = 0; i < 4; i++) { vec4 b = flips[i]; if (q.x > b.x && q.x < b.y && q.y > b.z && q.y < b.w) q.x = b.x + b.y - q.x; }
          vec3 e = view3 * q; float w = 1.0 - e.z * lens.x, d = (-e.z / reach) / w * 0.5 + 0.5, clear = 0.0;
          vec2 a = vec2(e.x * lens.y / w + lens.z, -e.y * lens.y / w + lens.w);
          for (int i = 0; i < 9; i++) { vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * texel * 3.5; clear += step(d - 0.03, texture2D(depths, vec2(a.x + o.x, aspect.y - a.y - o.y) / aspect).r) / 9.0; }
          float face = dot(normalize(view3 * m), normalize(vec3(0.0, 0.0, 1.0 / max(lens.x, 0.02)) - e)), other = smoothstep(0.7, 0.98, clear) * smoothstep(twin > 2.5 ? 0.2 : 0.1, twin > 2.5 ? 0.3 : 0.22, face);
          if (twin > 1.5 && twin < 2.5 && other > 0.0) other *= 1.0 - alien(a, sqrt(texture2D(photo, a / aspect).rgb), own);
          other *= 1.0 - bare; if (twin > 3.5) other = smoothstep(0.4, 0.6, other);
          if (other > print) { print = other; seen = texture2D(photo, a / aspect).rgb; close = 0.0; faint = 0.0; }
        }
        print = max(print, faint) * (1.0 - hide * (1.0 - close));
        // Bricks: rows of 9.6 mm, four studs long, every other row shifted.
        vec3 g = (vAt - origin) / unit, n = abs(vFlat);
        float wall = step(n.y, 0.75);
        vec2 face = wall > 0.5 ? vec2(n.x > n.z ? g.z : g.x, g.y / 1.2) : vec2(g.x, g.z / 2.0);
        float row = floor(face.y); face.x = face.x / 4.0 + 0.5 * mod(row, 2.0) + 0.25 * floor(hash(vec3(row)) * 3.0);
        vec2 cell = floor(face), f = face - cell, near = min(f, 1.0 - f) * vec2(4.0, wall > 0.5 ? 1.2 : 2.0), px = fwidth(face) * vec2(4.0, wall > 0.5 ? 1.2 : 2.0);
        float far = 1.0 - smoothstep(0.12, 0.45, max(px.x, px.y)), brick = bond * (1.0 - print) * far;
        float seam = max(line(near.x, px.x), line(near.y, px.y)) * brick;
        diffuseColor.rgb *= (1.0 + (hash(vec3(cell, wall)) - 0.5) * 0.07 * brick) * (1.0 - 0.5 * seam);
        vec2 lip = (1.0 - smoothstep(0.02, 0.09, near)) * sign(f - 0.5) * brick * 0.35;
        vec3 side = wall > 0.5 ? (n.x > n.z ? vec3(0, 0, 1) : vec3(1, 0, 0)) : vec3(1, 0, 0);
        groove = side * lip.x + (wall > 0.5 ? vec3(0, 1, 0) : vec3(0, 0, 1)) * lip.y;
        shot = seen; diffuseColor = vec4(mix(diffuseColor.rgb, seen, print), 1.0);`)
      // The photo already holds its own light: on what its camera saw, most of it is kept as it is (the stage's tone curve undone).
      .replace('#include <opaque_fragment>', 'vec3 over = clamp(shot - 0.68, 0.0, 0.27); outgoingLight = mix(outgoingLight, min(shot, 0.68) + 0.32 * over / (0.32 - over), mix(0.72, 0.92, close) * print);\n#include <opaque_fragment>')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.5, print);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(normal + mat3(viewMatrix) * mat3(turn) * groove);')
      ;
    s.uniforms.turn = turn;
  };
  const turn = { value: new T.Matrix4() };
  const ink = new T.ShaderMaterial({ uniforms, side: T.DoubleSide, vertexColors: true, vertexShader: PHOTO + 'uniform vec2 aspect; varying vec3 vTint; void main() { vTint = sqrt(color.rgb); vPhoto = toPhoto(position); gl_Position = vec4((vPhoto.x / aspect.x * 2.0 - vPhoto.w), vPhoto.w - vPhoto.y / aspect.y * 2.0, vPhoto.z, vPhoto.w); }', fragmentShader: 'varying vec3 vTint; void main() { gl_FragColor = vec4(vTint, 1.0); }' });

  const clear = new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.08, transparent: true, opacity: 0.3, side: T.DoubleSide, depthWrite: false, clearcoat: 1 });
  const root = new T.Group(), group = new T.Group();
  group.add(root);
  const whole = new T.BufferGeometry();
  whole.setAttribute('position', attrs.position);
  whole.setAttribute('color', attrs.color);
  const flat = new T.Mesh(whole, ink);
  flat.frustumCulled = false;
  // Layers from 90 up are clear plastic: last in the file, not in the depth picture, so the photo lands on what stands behind them.
  whole.setDrawRange(0, head.runs.reduce((n, r) => n + (r[3] < 90 ? r[0] * 3 : 0), 0));
  const scene = new T.Scene().add(flat), r = host.renderer, was = r.getRenderTarget();
  r.setRenderTarget(target); r.clear(); r.render(scene, new T.Camera()); r.setRenderTarget(was);
  whole.dispose(); ink.dispose();

  let at = 0;
  const spans = new Map<number, [number, number]>();
  for (const [faces, , , chunk] of head.runs) { const s = spans.get(chunk) ?? [at, 0]; s[1] += faces * 3; spans.set(chunk, s); at += faces * 3; }
  const layers = new Map<number, T.Mesh>();
  const bounds = new T.Box3(), p = new T.Vector3(), geometries: T.BufferGeometry[] = [];
  for (const [chunk, [from, count]] of spans) {
    const g = new T.BufferGeometry();
    for (const [name, a] of Object.entries(attrs)) g.setAttribute(name, a);
    g.setDrawRange(from, count);
    g.boundingBox = new T.Box3();
    for (let i = from; i < from + count; i++) g.boundingBox.expandByPoint(p.fromArray(pos, i * 3));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new T.Sphere());
    const m = new T.Mesh(g, chunk < 90 ? material : clear);
    m.castShadow = chunk < 90; m.receiveShadow = true;
    m.position.fromArray(head.homes[chunk] ?? [0, 0, 0]);
    bounds.union(g.boundingBox.clone().translate(m.position));
    geometries.push(g); root.add(m); layers.set(chunk, m);
  }
  const u = head.unit, plastic = new T.MeshPhysicalMaterial({ roughness: 0.34, side: T.DoubleSide }), lid = new T.MeshPhysicalMaterial({ roughness: 0.34, side: T.DoubleSide, vertexColors: true }), tops: T.Object3D[] = [];
  const stud = new T.LatheGeometry([[0.3, 0], [0.3, 0.18], [0.27, 0.21], [0, 0.21]].map(([x, y]) => new T.Vector2(x! * u, y! * u)), 14);
  geometries.push(stud);
  const place = new T.Matrix4();
  const knobs = (list: number[][], on: T.Object3D, cap: boolean) => {
    const many = new T.InstancedMesh(stud, plastic, list.length);
    list.forEach(([x, y, z, c], i) => { many.setMatrixAt(i, place.makeTranslation(x!, y!, z!)); many.setColorAt(i, paint[c!]!); });
    many.castShadow = !cap; many.receiveShadow = true; many.userData.rides = true;
    many.computeBoundingBox(); many.computeBoundingSphere();
    on.add(many);
    if (cap) tops.push(many);
  };
  const by = new Map<number, number[][]>();
  for (const s of head.studs) by.set(s[4], [...(by.get(s[4]) ?? []), s]);
  for (const [k, list] of by) knobs(list, layers.get(k) ?? layers.values().next().value!, false);
  head.caps.forEach(({ y, q }, k) => {
    const under = layers.get(k), over = layers.get(k + 1), pos: number[] = [], tint: number[] = [], list: number[][] = [];
    for (const { c, p: rings, s } of q) {
      const pts = rings.map((r) => Array.from({ length: r.length / 2 }, (_, i) => new T.Vector2(r[i * 2]! / 1e4, r[i * 2 + 1]! / 1e4))), all = pts.flat();
      for (const t of T.ShapeUtils.triangulateShape(pts[0]!, pts.slice(1))) for (const i of t) { pos.push(all[i]!.x, y, all[i]!.y); tint.push(...paint[c]!.toArray()); }
      for (let i = 0; i < s.length; i += 2) list.push([s[i]! / 1e4, y, s[i + 1]! / 1e4, c]);
    }
    if (!pos.length) return;
    const g = new T.BufferGeometry(), up = new Float32Array(pos.length);
    for (let i = 1; i < up.length; i += 3) up[i] = 1;
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(up, 3)); g.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
    geometries.push(g);
    for (const on of [under, over]) if (on) { const m = new T.Mesh(g, lid); m.userData.rides = true; on.add(m); tops.push(m); }
    if (under && list.length) knobs(list, under, true);
  });
  const middle = bounds.getCenter(new T.Vector3()), size = bounds.getSize(new T.Vector3());
  root.position.set(-middle.x, -bounds.min.y, -middle.z);
  group.rotation.y = yaw + 0.24;
  group.userData.tops = tops;
  // Room for the widest view while it turns.
  let wide = 0;
  for (let i = 0; i < pos.length; i += 21) wide = Math.max(wide, Math.hypot(pos[i]! - middle.x, pos[i + 2]! - middle.z));
  const width = wide * 1.5;
  return {
    group, name: 'LEGO', frame: { width, height: size.y }, busy: () => false, grab: () => null,
    sync() { group.updateWorldMatrix(true, false); turn.value.copy(group.matrixWorld).setPosition(0, 0, 0); const s = group.matrixWorld.getMaxScaleOnAxis(); turn.value.scale(p.setScalar(1 / s)); },
    step() {}, nudge() {}, hint: () => '', actions: () => [], act() {}, state: () => ({}),
    dispose() { geometries.forEach((g) => g.dispose()); root.traverse((o) => { if (o instanceof T.InstancedMesh) o.dispose(); }); plastic.dispose(); lid.dispose(); clear.dispose(); material.dispose(); map.dispose(); target.depthTexture?.dispose(); target.dispose(); },
  };
}
