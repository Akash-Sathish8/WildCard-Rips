/** OWNER: art. A reduced mesh with the catalog photo printed from the camera that fits it. */
import * as THREE from 'three';
import type { Item } from '../../stage';
import { paint } from '../seen';

export interface MeshSpec { file: string; focal: number; aspect: number; glow?: number; metal?: boolean; /** Colour of the unseen side by slices along the item: where along [x, y, start] of the print, six hex digits a slice. */ cloth?: { along: [number, number, number]; colors: string }; tubes?: { a: [number, number, number]; b: [number, number, number]; r: number; color: string }[]; shaft?: { from: [number, number, number]; dir: [number, number, number]; length: number; grip: number; radius: number; color: string; /** The steel wears the photo's own print, read this far below its lower end. */ print?: number } }

export interface MeshData { position: Float32Array; uv: Float32Array; index: Uint16Array; weight: Float32Array; image: HTMLImageElement }
export const meshes = new Map<string, MeshData>();

export function readMesh(buffer: ArrayBuffer, image: HTMLImageElement): MeshData {
  const head = new DataView(buffer, 0, 24);
  const n = head.getUint32(0, true), count = head.getUint32(4, true);
  const lo = [8, 12, 16].map((at) => head.getFloat32(at, true)), step = head.getFloat32(20, true);
  const p = new Uint16Array(buffer, 24, n * 3), t = new Uint16Array(buffer, 24 + n * 6, n * 2);
  const index = new Uint16Array(buffer.slice(24 + n * 10, 24 + n * 10 + count * 2));
  const w = new Uint8Array(buffer, 24 + n * 10 + count * 2, n);
  return {
    position: Float32Array.from(p, (q, i) => lo[i % 3]! + q * step),
    uv: Float32Array.from(t, (q) => q / 65535),
    weight: Float32Array.from(w, (q) => q / 255),
    index, image,
  };
}

export function meshItem(id: string, spec: MeshSpec, back: string): Item {
  const data = meshes.get(id);
  if (!data) throw Error('Load the mesh before showing ' + id);
  const group = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
  geometry.setAttribute('seen', new THREE.BufferAttribute(data.uv, 2));
  geometry.setAttribute('weight', new THREE.BufferAttribute(data.weight, 1));
  geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
  geometry.computeVertexNormals();
  const canvas = Object.assign(document.createElement('canvas'), { width: data.image.naturalWidth, height: data.image.naturalHeight });
  canvas.getContext('2d')!.drawImage(data.image, 0, 0);
  const seen = new THREE.CanvasTexture(canvas);
  seen.flipY = false;
  seen.anisotropy = 4;
  let cloth: THREE.DataTexture | null = null;
  if (spec.cloth) {
    const n = spec.cloth.colors.length / 6, px = new Uint8Array(n * 4).fill(255);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) px[i * 4 + k] = parseInt(spec.cloth.colors.slice(i * 6 + k * 2, i * 6 + k * 2 + 2), 16);
    cloth = new THREE.DataTexture(px, n, 1);
    Object.assign(cloth, { colorSpace: THREE.SRGBColorSpace, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
  }
  const look = (shell: string, metal: boolean, key: string) => {
  const material = paint(new THREE.MeshPhysicalMaterial({ roughness: 0.47, specularIntensity: 0.12, envMapIntensity: 0.4 }), { seen, glow: spec.glow ?? 0.8, lit: 0.85, shine: 0.001 });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => {
    compile.call(material, s, r);
    s.uniforms.shell = { value: new THREE.Color(shell) };
    s.uniforms.metal = { value: metal ? 1 : 0 };
    if (cloth) { s.uniforms.cloth = { value: cloth }; s.uniforms.along = { value: new THREE.Vector3(...spec.cloth!.along) }; }
    s.vertexShader = 'attribute float weight; varying float vWeight; varying vec3 vPos;\n' + s.vertexShader.replace('vSeen = seen;', 'vSeen = seen; vWeight = weight; vPos = position;');
    s.fragmentShader = (cloth ? 'uniform sampler2D cloth; uniform vec3 along;\n' : '') + 'uniform vec3 shell; uniform float metal; varying float vWeight; varying vec3 vPos;\n' + s.fragmentShader.replace('vec3 want = unTone(seenAt.rgb);', `
      float form = 0.5 + 0.75 * max(dot(seenN, normalize(vec3(-0.4, 0.6, 0.7))), 0.0);
      if (metal > 0.5) { float sheen = 0.5 + 0.5 * sin(11.0 * (vPos.y + 0.7 * vPos.x)); vec3 bounce = reflect(-normalize(vViewPosition), seenN); form = 0.3 + 0.75 * smoothstep(-0.5, 0.7, bounce.y) + 0.45 * pow(max(dot(bounce, normalize(vec3(0.5, 0.5, 0.7))), 0.0), 8.0); form *= 0.75 + 0.8 * sheen * sheen; }
      vec3 want = mix(unTone(${cloth ? 'texture2D(cloth, vec2(dot(vec3(vSeen, 1.0), along), 0.5)).rgb' : 'shell'} * form), unTone(seenAt.rgb), vWeight);
      seenAt.a = 1.0;`);
  };
  material.customProgramCacheKey = () => 'mesh-skin' + key + (cloth ? '-cloth' : '');
  return material;
  };
  const material = look(back, !!spec.metal, 'body');
  /** The photo on a turned part: printed where it faces the camera, its own colour behind. */
  const printed = (g: THREE.BufferGeometry, slide?: (at: THREE.Vector3) => void) => {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    const uv = new Float32Array(p.count * 2), weight = new Float32Array(p.count);
    const eye = new THREE.Vector3(), normal = new THREE.Vector3(), at = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      slide?.(at.fromBufferAttribute(p, i));
      if (!slide) at.fromBufferAttribute(p, i);
      const k = spec.focal / (spec.focal - at.z);
      uv[i * 2] = 0.5 + (at.x * k) / spec.aspect;
      uv[i * 2 + 1] = 0.5 - (at.y - 0.5) * k;
      eye.set(-at.x, 0.5 - at.y, spec.focal - at.z).normalize();
      weight[i] = THREE.MathUtils.smoothstep(normal.fromBufferAttribute(n, i).dot(eye), 0.1, 0.45);
    }
    g.setAttribute('seen', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('weight', new THREE.BufferAttribute(weight, 1));
  };
  const body = new THREE.Mesh(geometry, material);
  body.name = 'body';
  group.add(body);
  const made: { dispose(): void }[] = [geometry, material, seen, ...(cloth ? [cloth] : [])];
  const rod = spec.shaft;
  if (rod) {
    const dir = new THREE.Vector3(...rod.dir), from = new THREE.Vector3(...rod.from);
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const part = (start: number, length: number, r0: number, r1: number, look: THREE.Material) => {
      const g = new THREE.CylinderGeometry(r1, r0, length, 20);
      const m = new THREE.Mesh(g, look);
      m.quaternion.copy(turn);
      m.position.copy(from).addScaledVector(dir, start + length / 2);
      group.add(m);
      made.push(g);
    };
    const color = new THREE.Color(rod.color);
    const steel = color.getHSL({ h: 0, s: 0, l: 0 }).l > 0.25;
    const tube = new THREE.MeshStandardMaterial({ color, roughness: steel ? 0.28 : 0.4, metalness: steel ? 0.65 : 0.2 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x161617, roughness: 0.85 });
    made.push(tube, rubber);
    if (rod.print) {
      const long = rod.length - rod.grip, g = new THREE.CylinderGeometry(rod.radius, rod.radius, long, 32, 1, true).applyQuaternion(turn);
      g.translate(from.x + dir.x * long / 2, from.y + dir.y * long / 2, from.z + dir.z * long / 2);
      printed(g, (at) => at.addScaledVector(dir, -rod.print! - (dir.dot(at) - dir.dot(from))));
      const skin = look(rod.color, steel, 'tube');
      group.add(new THREE.Mesh(g, skin));
      made.push(g, skin);
    } else part(0, rod.length - rod.grip, rod.radius * 0.96, rod.radius * 1.04, tube);
    part(rod.length - rod.grip, rod.grip, rod.radius * 1.25, rod.radius * 1.65, rubber);
    part(rod.length, rod.radius * 0.5, rod.radius * 1.65, rod.radius, rubber);
  }
  for (const t of spec.tubes ?? []) {
    const a = new THREE.Vector3(...t.a), b = new THREE.Vector3(...t.b);
    const g = new THREE.CylinderGeometry(t.r, t.r, a.distanceTo(b), 20, 8, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    const ball = new THREE.SphereGeometry(t.r, 16, 10).translate(a.x, a.y, a.z);
    const metal = new THREE.Color(t.color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.25;
    const skin = look(t.color, metal, 'tube');
    for (const part of [g, ball]) {
      printed(part);
      group.add(new THREE.Mesh(part, skin));
    }
    made.push(g, ball, skin);
  }
  const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  const lift = -new THREE.Box3().setFromObject(group).min.y;
  const rig = new THREE.Group().add(...group.children);
  rig.position.y = lift;
  rig.name = 'rig';
  group.add(rig);
  return {
    name: 'mesh', group, frame: { width: Math.hypot(size.x, size.z), height: size.y },
    step() {}, sync() {}, busy: () => false, grab: () => null, nudge() {}, hint: () => '', actions: () => [], act() {}, state: () => ({}),
    dispose: () => made.forEach((m) => m.dispose()),
  };
}
