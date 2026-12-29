import * as THREE from 'three';
import type { FitPart } from '../../../../../scripts/three-fit/schema-golf';
import type { Item, StageHost } from '../../stage';
import { paint } from '../seen';
import type { Fitted } from './finish';
import { shape, turned, viewer } from './fitmesh';
import { skinImage } from './skin';

/**
 * One skin, many parts: every surface that faced the photo camera carries the
 * photo; the rest keeps its own plain colour.
 */
export function fitted(item: Fitted, host: StageHost): Item {
  const fit = item.model.fit!, cam = item.model.prism!, skin = item.skin!;
  const image = skinImage(skin);
  if (!image && typeof window !== 'undefined') throw Error('Await loadGolfItem before showing ' + item.id);
  const canvas = Object.assign(document.createElement('canvas'), { width: skin.width, height: fit.far ? skin.height / 2 : skin.height });
  if (image) canvas.getContext('2d')!.drawImage(image, 0, 0);
  const rear = Object.assign(document.createElement('canvas'), { width: fit.far ? canvas.width : 1, height: fit.far ? canvas.height : 1 });
  if (image && fit.far) rear.getContext('2d')!.drawImage(image, 0, -canvas.height);
  const far = new THREE.CanvasTexture(rear);
  far.flipY = false;
  if (fit.clean) far.anisotropy = 4;
  const seen = new THREE.CanvasTexture(canvas);
  seen.flipY = false;
  seen.premultiplyAlpha = true;
  seen.anisotropy = 4;

  const all = turned(fit);
  const meshes: { g: THREE.BufferGeometry; p: FitPart }[] = fit.parts.map(p => ({ g: shape(fit.clean ? { ...p, fine: true } : p).applyMatrix4(all), p }));
  const bounds = new THREE.Box3();
  for (const { g } of meshes) { g.computeBoundingBox(); bounds.union(g.boundingBox!); }
  const view = viewer(cam, bounds);
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-cam.pitch, 0, cam.roll, 'YXZ'));
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tilt), up = new THREE.Vector3(0, 1, 0).applyQuaternion(tilt), at2 = new THREE.Vector3();
  /** Slides a point across the photo by the item's warp net; its distance from the camera stays. */
  function trim(p: THREE.Vector3) {
    const net = fit.warp;
    if (!net) return p;
    view.project(p, at2);
    const grid = (t: number) => THREE.MathUtils.clamp((t + 0.1) / 1.2, 0, 0.99999) * (net.n - 1);
    const x = grid(at2.x), y = grid(at2.y), i = Math.floor(x), j = Math.floor(y);
    const read = (k: number) => {
      const c = (a: number, b: number) => net.d[(b * net.n + a) * 2 + k]!;
      return THREE.MathUtils.lerp(THREE.MathUtils.lerp(c(i, j), c(i + 1, j), x - i), THREE.MathUtils.lerp(c(i, j + 1), c(i + 1, j + 1), x - i), y - j);
    };
    const unit = at2.z / cam.focal * view.h, du = read(0) * unit, dv = read(1) * unit;
    return p.addScaledVector(right, du).addScaledVector(up, -dv);
  }

  // Where each ball shows in the photo: the faces behind it keep their plain colour.
  const cover = [0, 1, 2].map(() => new THREE.Vector3(-9, -9, 0));
  meshes.filter(m => m.p.type === 'ball').slice(0, 3).forEach(({ g }, i) => {
    const sphere = new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);
    const at = view.project(sphere.getCenter(new THREE.Vector3()));
    cover[i]!.set(at.x * cam.aspect, at.y, (sphere.max.y - sphere.min.y) / 2 / view.h * cam.focal / at.z);
  });

  const group = new THREE.Group(), root = new THREE.Group();
  group.add(root);
  const materials: THREE.Material[] = [], geometries: THREE.BufferGeometry[] = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3(), out = new THREE.Vector3();

  function dress(g: THREE.BufferGeometry, p: { type?: string; color: string; bare?: boolean; rough?: number; metal?: number; bands?: FitPart['bands']; fade?: number[]; panels?: FitPart['panels']; ridges?: number; faces?: string; solid?: FitPart['solid']; rake?: number; len?: number }, name: string, local?: THREE.Matrix4) {
    const pos = g.attributes.position!, normal = g.attributes.normal!;
    const uv = new Float32Array(pos.count * 2), facing = new Float32Array(pos.count), wrap = new Float32Array(pos.count * 2), spot = new Float32Array(pos.count * 3), over = new Float32Array(pos.count * 3);
    // Bands are boxes in the part's own 0..1 bounds, measured before it is turned and placed.
    const panels = [0, 1, 2].map(i => p.panels?.[i]);
    const corners = panels.flatMap(x => Array.from({ length: 12 }, (_, k) => new THREE.Vector2(...((x?.pts[Math.min(k, x.pts.length - 1)] ?? [9, 9]) as [number, number]))));
    const paints = panels.map(x => new THREE.Color(x?.color ?? p.color));
    const own = g.clone().applyMatrix4(local ?? new THREE.Matrix4());
    own.computeBoundingBox();
    const b = own.boundingBox!, size = b.getSize(new THREE.Vector3()), mine = own.attributes.position!;
    const home = (local ?? new THREE.Matrix4()).clone().invert(), side = own.attributes.normal!;
    for (let i = 0; i < pos.count; i++) {
      if (fit.far) {
        // The same spot on the other side, as the photo shows it.
        v.fromBufferAttribute(mine, i); v.x = b.min.x + b.max.x - v.x; trim(v.applyMatrix4(home));
        n.fromBufferAttribute(side, i); n.x *= -1; n.transformDirection(home);
        view.project(v, out);
        over.set([out.x, out.y, n.dot(view.eye.clone().sub(v).normalize())], i * 3);
      }
      trim(v.fromBufferAttribute(pos, i));
      pos.setXYZ(i, v.x, v.y, v.z);
      view.project(v, out);
      uv.set([out.x, out.y], i * 2);
      n.fromBufferAttribute(normal, i);
      facing[i] = p.bare ? -1 : n.dot(view.eye.clone().sub(v).normalize());
      spot.set([(mine.getX(i) - b.min.x) / size.x, (mine.getY(i) - b.min.y) / size.y, (mine.getZ(i) - b.min.z) / size.z], i * 3);
      if (p.solid?.edge && p.rake && p.len) {
        // height along the part before its end was slanted, so a coloured edge follows the slant
        let t = 0.5;
        for (let k = 0; k < 30; k++) t = (t + THREE.MathUtils.clamp((mine.getZ(i) - p.rake * mine.getY(i) * t * t) / p.len + 0.5, 0, 1)) / 2;
        spot[i * 3 + 2] = t;
      }
    }
    // clean: faces the camera never saw carry the colours of the seen side's nearest edge round with them.
    const wraps = !!fit.clean && !p.solid && p.type === 'loft' && !p.bare && !!p.faces;
    if (wraps) {
      const N = 72, near = v.copy(view.eye).applyMatrix4(local!).x > (b.min.x + b.max.x) / 2 ? 1 : -1;
      for (let i = 0; i < pos.count; i++) {
        const row = Math.min(fit.rear ?? 34, Math.max(11, Math.floor(i / N))) * N, cx = (mine.getX(row) + mine.getX(row + N / 2)) / 2, cy = (mine.getY(row + N / 4) + mine.getY(row + N * 3 / 4)) / 2, high = Math.abs(mine.getY(row + N / 4) - cy) * 0.9;
        const y = THREE.MathUtils.clamp(mine.getY(i), cy - high, cy + high);
        // The seen side's surface at just this height, between the two points of the ring around it.
        let best = row, next = row, t = 0, off = 1e9;
        for (let k = 0; k < N; k++) {
          const q = row + k, r = row + (k + 1) % N;
          if ((mine.getX(q) - cx) * near <= 0 || (mine.getX(r) - cx) * near <= 0) continue;
          const y0 = mine.getY(q), y1 = mine.getY(r), u = y0 === y1 ? 0 : THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1), e = Math.abs(y0 + (y1 - y0) * u - y);
          if (e < off - 1e-9) { off = e; best = q; next = r; t = u; }
        }
        trim(v.fromBufferAttribute(mine, best).lerp(n.fromBufferAttribute(mine, next), t).applyMatrix4(home));
        view.project(v, out);
        wrap.set([out.x, out.y], i * 2);
      }
    }
    g.setAttribute('wrap', new THREE.BufferAttribute(wrap, 2));
    const facet = new Float32Array(pos.count * 3);
    facet.set(own.attributes.normal!.array as Float32Array);
    // Which of front, rear, right, left, top and bottom the camera really sees.
    const back = (local ?? new THREE.Matrix4()).clone().invert(), middle = b.getCenter(new THREE.Vector3()).applyMatrix4(back);
    const towards = view.eye.clone().sub(middle).normalize();
    const shown = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]].map(d => (new THREE.Vector3(...(d as [number, number, number])).transformDirection(back).dot(towards) > 0.1 ? 1 : 0));
    // clean: a bezel's rim keeps the colour of the side the photo shows, all the way round.
    if (fit.clean && name === 'bezel') shown[4] = shown[5] = 0;
    // and the housing's front edge, standing out round the bezel, takes its side's colour too.
    if (fit.clean && name === 'body') shown[0] = 0;
    if (p.faces === 'front') shown.fill(shown[0]!);
    // 'face': the front face alone, so nothing printed on a bezel runs round its edge.
    if (p.faces === 'face') shown.fill(0, 1);
    // solid.all: every face takes the photo as far as the camera really looks at it.
    if (p.solid?.all) shown.fill(1);
    own.dispose();
    g.setAttribute('facet', new THREE.BufferAttribute(facet, 3));
    const bands = Array.from({ length: 8 }, (_, i) => p.bands?.[i]);
    const from = bands.map(x => new THREE.Vector3(...((x?.from.map(c => c <= 0 ? -1 : c) ?? [2, 2, 2]) as [number, number, number])));
    const to = bands.map(x => new THREE.Vector3(...((x?.to.map(c => c >= 1 ? 2 : c) ?? [-1, -1, -1]) as [number, number, number])));
    const tint = bands.map(x => new THREE.Color(x?.color ?? p.color));
    g.setAttribute('seen', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('facing', new THREE.BufferAttribute(facing, 1));
    g.setAttribute('over', new THREE.BufferAttribute(over, 3));
    g.setAttribute('spot', new THREE.BufferAttribute(spot, 3));
    g.clearGroups();
    const material = paint(new THREE.MeshPhysicalMaterial({ roughness: p.rough ?? 0.47, metalness: p.metal ?? 0, specularIntensity: 0.12, envMapIntensity: 0.4 }), { seen, glow: 0.73, lit: 0.85, shine: 0.001 });
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = (s, r) => {
      compile.call(material, s, r);
      s.uniforms.cover = { value: p.type === 'ball' ? [new THREE.Vector3(-9, -9, 0), new THREE.Vector3(-9, -9, 0), new THREE.Vector3(-9, -9, 0)] : cover };
      s.uniforms.wide = { value: cam.aspect };
      s.uniforms.base = { value: new THREE.Color(p.color) };
      s.uniforms.bandFrom = { value: from };
      s.uniforms.bandTo = { value: to };
      s.uniforms.tint = { value: tint };
      s.uniforms.poly = { value: corners };
      s.uniforms.paints = { value: paints };
      s.uniforms.farMap = { value: far };
      s.uniforms.hasFar = { value: fit.far && !p.bare ? 1 : 0 };
      s.uniforms.wraps = { value: wraps ? 1 : 0 };
      s.uniforms.ridges = { value: p.ridges ?? 0 };
      s.uniforms.shown = { value: shown };
      const o = p.solid, w = o?.window;
      s.uniforms.solid = { value: o ? o.all ? 2 : 1 : 0 };
      s.uniforms.shades = { value: [0, 1, 2].map(i => new THREE.Color(o?.shades?.[i] ?? p.color)) };
      s.uniforms.window = { value: Array.from({ length: 16 }, (_, i) => new THREE.Vector2(...((w?.[Math.min(i, w.length - 1)] ?? [9, 9]) as [number, number]))) };
      s.uniforms.windowed = { value: w ? 1 : 0 };
      s.uniforms.farTo = { value: o?.farTo ?? 2 };
      s.uniforms.grooves = { value: new THREE.Vector4(...((o?.ribs ? [o.ribs.count, o.ribs.bend ?? 0, o.ribs.phase, o.ribs.dark] : [0, 0, 0, 0]) as [number, number, number, number])) };
      s.uniforms.backed = { value: new THREE.Vector3(...((o?.back ? [o.back.from, o.back.rise, o.back.to] : [9, 0, 0]) as [number, number, number])) };
      s.uniforms.backing = { value: new THREE.Color(o?.back?.color ?? p.color) };
      s.uniforms.edged = { value: o?.edge?.from ?? 9 };
      s.uniforms.edging = { value: new THREE.Color(o?.edge?.color ?? p.color) };
      s.uniforms.grooved = { value: new THREE.Vector3(...((o?.ribs ? [o.ribs.from, o.ribs.to, o.ribs.smoothTo ?? -1] : [0, 0, -1]) as [number, number, number])) };
      s.uniforms.faced = { value: p.faces ? 1 : 0 };
      s.uniforms.fade = { value: new THREE.Vector2(...(p.fade ?? [0.04, 0.22]) as [number, number]) };
      s.vertexShader = 'attribute float facing; attribute vec2 wrap; varying vec2 vWrap; attribute vec3 over; varying vec3 vOver; attribute vec3 spot; attribute vec3 facet; varying float vFacing; varying vec3 vSpot; varying vec3 vFacet;\n' + s.vertexShader.replace('vSeen = seen;', 'vSeen = seen; vFacing = facing; vWrap = wrap; vOver = over; vSpot = spot; vFacet = facet;');
      s.fragmentShader = 'varying float vFacing; varying vec2 vWrap; uniform float wraps; varying vec3 vOver; uniform sampler2D farMap; uniform float hasFar; varying vec3 vSpot; uniform vec3 base; uniform vec3 bandFrom[8]; uniform vec3 bandTo[8]; uniform vec3 tint[8]; uniform vec3 cover[3]; uniform float wide; uniform vec2 fade; uniform vec2 poly[36]; uniform vec3 paints[3]; uniform float ridges; uniform float shown[6]; uniform float faced; uniform float solid; uniform vec3 shades[3]; uniform vec2 window[16]; uniform float windowed; uniform float farTo; uniform vec4 grooves; uniform vec3 grooved; uniform vec3 backed; uniform vec3 backing; uniform float edged; uniform vec3 edging; varying vec3 vFacet;\n' + s.fragmentShader.replace('vec3 want = unTone(seenAt.rgb);', `
        float border = min(min(vSeen.x,vSeen.y),min(1.-vSeen.x,1.-vSeen.y));
        float coverage = smoothstep(fade.x,fade.y,vFacing)*smoothstep(-0.006,-0.001,border)*smoothstep(0.5,0.98,seenAt.a);
        for (int i = 0; i < 3; i++) coverage *= smoothstep(0.96, 1.04, distance(vec2(vSeen.x * wide, vSeen.y), cover[i].xy) / max(cover[i].z, 0.0001));
        vec3 plain = base;
        for (int i = 0; i < 8; i++) { vec3 d = pow(abs(vSpot * 2.0 - bandFrom[i] - bandTo[i]) / max(bandTo[i] - bandFrom[i], vec3(0.001)), vec3(8.0)); if (bandFrom[i].x < 1.5 && d.x + d.y + d.z <= 1.0) plain = tint[i]; }
        for (int i = 0; i < 3; i++) {
          bool inside = false;
          for (int k = 0; k < 12; k++) {
            vec2 a = poly[i * 12 + k], b = poly[i * 12 + (k == 11 ? 0 : k + 1)];
            if ((a.y > vSpot.y) != (b.y > vSpot.y) && vSpot.z < (b.x - a.x) * (vSpot.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
          }
          if (inside && abs(vSpot.x - 0.5) > 0.2) plain = paints[i];
        }
        plain *= 1.0 + ridges * sin((vSpot.z * 0.8 + vSpot.y) * 110.0);
        if (wraps > 0.5) plain = unTone(sRGBTransferEOTF(vec4(texture2D(farMap, vWrap).rgb, 1.0)).rgb);
        if (solid > 0.5) {
          // solid: a plain body, light to dark from top to bottom, with even grooves cut round it.
          plain = vSpot.y > 0.5 ? mix(shades[1], shades[0], vSpot.y * 2.0 - 1.0) : mix(shades[2], shades[1], vSpot.y * 2.0);
          float turn = vSpot.z * (grooves.x + grooves.y * vSpot.z) - grooves.z, wide = fwidth(turn), off = abs(fract(turn + 0.5) - 0.5);
          float cut = (1.0 - smoothstep(0.16 - wide, 0.16 + wide, off)) * step(grooved.x, vSpot.z) * step(vSpot.z, grooved.y) * step(abs(normalize(vFacet).z), 0.8);
          if (vFacet.y > 0.0 && vSpot.z < grooved.z && abs(vSpot.x - 0.5) < 0.24) cut = 0.0;
          if (vSpot.z < backed.z && vSpot.y > backed.x + backed.y * vSpot.z) plain = backing;
          if (vSpot.z > edged) plain = edging;
          plain = unTone(plain * (1.0 - grooves.w * cut));
        }
        if (faced > 0.5) {
          vec3 n = normalize(vFacet);
          int face = n.z > 0.72 ? 0 : n.z < -0.72 ? 1 : abs(n.x) > abs(n.y) ? (n.x > 0.0 ? 2 : 3) : (n.y > 0.0 ? 4 : 5);
          float on = face == 0 ? shown[0] : face == 1 ? shown[1] : face == 2 ? shown[2] : face == 3 ? shown[3] : face == 4 ? shown[4] : shown[5];
          coverage = on * step(0.5, seenAt.a);
          for (int i = 0; i < 3; i++) coverage *= smoothstep(0.96, 1.04, distance(vec2(vSeen.x * wide, vSeen.y), cover[i].xy) / max(cover[i].z, 0.0001));
        }
        if (solid > 1.5 || solid > 0.5 && abs(vFacet.z) < 0.72) coverage *= smoothstep(0.1, 0.32, vFacing);
        if (windowed > 0.5) {
          bool inside = false;
          for (int k = 0; k < 16; k++) {
            vec2 a = window[k], b = window[k == 15 ? 0 : k + 1];
            if ((a.y > vSeen.y) != (b.y > vSeen.y) && vSeen.x < (b.x - a.x) * (vSeen.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
          }
          coverage = inside && vFacing > 0.2 && vSpot.z > 0.075 && abs(vFacet.z) < 0.5 ? step(0.5, seenAt.a) : 0.0;
        }
        if (hasFar > 0.5 && windowed < 0.5) {
          vec4 far = texture2D(farMap, vOver.xy);
          float on = smoothstep(fade.x, fade.y, vOver.z);
          if (faced > 0.5) { vec3 n = normalize(vFacet); on = abs(n.z) < 0.72 && abs(n.x) > abs(n.y) ? (n.x > 0.0 ? shown[3] : shown[2]) : 0.0; }
          if (solid > 0.5) { vec3 n = normalize(vFacet); on = smoothstep(0.45, 0.85, abs(n.x)) * (n.x > 0.0 ? shown[3] : shown[2]) * (1.0 - smoothstep(farTo - 0.1, farTo, vSpot.z)) * smoothstep(0.14, 0.26, vSpot.z); }
          plain = mix(plain, unTone(sRGBTransferEOTF(vec4(far.rgb, 1.0)).rgb), on * step(0.5, far.a));
        }
        vec3 want = mix(plain, unTone(seenAt.rgb/max(seenAt.a,0.001)), coverage);
        seenAt.a = 1.0;`);
    };
    material.customProgramCacheKey = () => 'golf-fitted';
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    materials.push(material);
    geometries.push(g);
    root.add(mesh);
    return mesh;
  }

  meshes.forEach(({ g, p }, i) => {
    const at = new THREE.Matrix4().compose(new THREE.Vector3(p.x ?? 0, p.y ?? 0, p.z ?? 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    dress(g, p, p.name ?? 'part ' + i, all.clone().multiply(at).invert());
  });

  // Lenses, caps and keys sit on a part's face. Positions are in the part's own frame.
  const presses: { mesh: THREE.Mesh; axis: THREE.Vector3; travel: number; t: number; target: number; v: number }[] = [];
  for (const f of fit.details ?? []) {
    // clean: the photo's own lenses, seen into at an angle, are on the front already; a second ring beside them would double them.
    if (fit.clean && f.kind === 'lens') continue;
    const frame = new THREE.Matrix4().compose(
      new THREE.Vector3(...f.at),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...f.normal).normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    const put = (g: THREE.BufferGeometry) => g.applyMatrix4(frame).applyMatrix4(all);
    const bare = f.bare ?? false;
    const faces = fit.parts[f.part ?? 0]?.faces ? 'front' as const : undefined;
    if (f.kind === 'lens' && faces) {
      // A real ring standing on the face, round a flat coated glass.
      dress(put(new THREE.TorusGeometry(f.r * 0.93, f.r * 0.07, 10, 48).translate(0, 0, f.r * 0.03)), { color: f.color ?? '#17181a', rough: 0.3, faces }, 'lens ring');
      dress(put(new THREE.CircleGeometry(f.r * 0.87, 48).translate(0, 0, 0.006)), { color: f.glass ?? '#14232b', rough: 0.05, faces }, 'lens glass');
      continue;
    }
    if (f.kind === 'lens' || f.kind === 'eye') {
      const deep = f.r * (f.flush ? 0.02 : f.kind === 'eye' ? 0.14 : 0.07);
      // A raised ring with a domed glass inside it.
      const profile = [[f.r * 0.8, 0], [f.r * 0.82, deep], [f.r * 0.9, deep * 1.15], [f.r, deep], [f.r * 1.03, 0]].map(([x, y]) => new THREE.Vector2(x, y));
      dress(put(new THREE.LatheGeometry(profile.reverse(), 48).rotateX(Math.PI / 2)), { color: f.color ?? '#151517', bare, rough: 0.35 }, f.kind + ' ring');
      const dome = new THREE.SphereGeometry(f.r * 1.7, 48, 8, 0, Math.PI * 2, 0, Math.asin(0.47)).rotateX(Math.PI / 2).translate(0, 0, -f.r * 1.7 + deep * 0.7);
      dress(put(dome), { color: f.glass ?? '#0c1a20', bare, rough: 0.08 }, f.kind + ' glass');
    } else if (f.kind === 'key') {
      const cap = new THREE.CylinderGeometry(f.r * 0.86, f.r, f.r * 0.36, 32).rotateX(Math.PI / 2).translate(0, 0, f.r * (f.flush ? -0.17 : -0.04));
      const mesh = dress(put(cap), { color: f.color ?? '#1b1b1d', bare: f.bare ?? true, rough: 0.5 }, 'key');
      const axis = new THREE.Vector3(...f.normal).normalize().transformDirection(all);
      presses.push({ mesh, axis, travel: f.r * 0.1, t: 0, target: 0, v: 0 });
    } else {
      const ring = new THREE.TorusGeometry(f.r, f.r * (f.thick ?? 0.12), 12, 48);
      dress(put(ring), { color: f.color ?? '#1b1b1d', bare, rough: 0.5 }, 'trim');
    }
  }

  const whole = new THREE.Box3().setFromObject(root, true);
  const center = whole.getCenter(new THREE.Vector3()), size = whole.getSize(new THREE.Vector3());
  const scale = item.model.heightCm.value / 10 / size.y;
  if (fit.warp) root.userData.photo = { center: view.center.clone().setY(view.center.y - (cam.lift ?? 0) * view.h), h: view.h };
  root.position.set(-center.x, -whole.min.y, -center.z);
  group.scale.setScalar(scale);

  return {
    name: 'fitted', group,
    frame: { width: Math.hypot(size.x, size.z) * scale, height: size.y * scale },
    small: presses.map(p => p.mesh),
    grab(hit) {
      const s = presses.find(p => p.mesh === hit.object);
      if (!s) return null;
      const aim = (t: number) => {
        s.target = t;
        if (host.reduced) { s.t = t; s.v = 0; }
        host.changed();
      };
      aim(1);
      return { end(tap) { aim(0); if (tap && !host.reduced && s.t < 0.3) s.v = 45; } };
    },
    step(dt) {
      for (const s of presses) {
        s.v += ((s.target - s.t) * 42 * 42 - 1.96 * 42 * s.v) * dt;
        s.t = THREE.MathUtils.clamp(s.t + s.v * dt, 0, 1);
        if (Math.abs(s.t - s.target) < 0.0005 && Math.abs(s.v) < 0.004) { s.t = s.target; s.v = 0; }
      }
    },
    sync() { for (const s of presses) s.mesh.position.copy(s.axis).multiplyScalar(-s.travel * s.t); },
    busy: () => presses.some(s => s.t !== s.target || s.v !== 0),
    nudge() {}, hint: () => '', actions: () => [], act() {},
    state: () => ({ joints: presses.map(s => s.t) }),
    dispose() { seen.dispose(); far.dispose(); for (const m of materials) m.dispose(); for (const g of geometries) g.dispose(); },
  };
}
