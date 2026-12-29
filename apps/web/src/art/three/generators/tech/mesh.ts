/** OWNER: art. A reduced mesh with the catalog photo printed from the camera that fits it. */
import * as THREE from 'three';
import type { Item } from '../../stage';
import { paint } from '../seen';

export interface MeshSpec { file: string; focal: number; aspect: number; glow?: number; metal?: boolean; lift?: number; weave?: number; shaft?: { from: [number, number, number]; dir: [number, number, number]; length: number; grip: number; radius: number; color: string } }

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
  const material = paint(new THREE.MeshPhysicalMaterial({ roughness: 0.47, specularIntensity: 0.12, envMapIntensity: 0.4 }), { seen, glow: spec.glow ?? 0.8, lit: 0.85, shine: 0.001 });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => {
    compile.call(material, s, r);
    s.uniforms.shell = { value: new THREE.Color(back) };
    s.uniforms.metal = { value: spec.metal ? 1 : 0 };
    s.uniforms.lift = { value: spec.lift ?? 0 };
    s.uniforms.weave = { value: spec.weave ?? 0 };
    s.vertexShader = 'attribute float weight; varying float vWeight; varying vec3 vPos;\n' + s.vertexShader.replace('vSeen = seen;', 'vSeen = seen; vWeight = weight; vPos = position;');
    s.fragmentShader = 'uniform vec3 shell; uniform float metal; uniform float lift; uniform float weave; varying float vWeight; varying vec3 vPos;\n' + s.fragmentShader.replace('vec3 want = unTone(seenAt.rgb);', `
      float form = 0.5 + 0.75 * max(dot(seenN, normalize(vec3(-0.4, 0.6, 0.7))), 0.0);
      if (metal > 0.5) { float sheen = smoothstep(-0.2, 0.25, vPos.y - 0.5 + 0.6 * vPos.x); vec3 bounce = reflect(-normalize(vViewPosition), seenN); form = 0.3 + 0.75 * smoothstep(-0.5, 0.7, bounce.y) + 0.45 * pow(max(dot(bounce, normalize(vec3(0.5, 0.5, 0.7))), 0.0), 8.0); form *= 0.8 + 0.65 * sheen; }
      form = mix(form, 1.0, lift);
      // a woven strap stays woven on the sides the photo never saw: offset rows of knots
      float thread = 0.0;
      if (weave > 0.0) {
        vec3 axis = abs(normalize(cross(dFdx(vPos), dFdy(vPos)))); axis /= axis.x + axis.y + axis.z;
        vec3 q = vPos * weave * 6.2832;
        float knot = dot(axis, vec3(sin(q.y) * sin(q.z), sin(q.x) * sin(q.z), sin(q.x) * sin(q.y)));
        float fade = 1.0 - smoothstep(1.5, 3.5, length(fwidth(q)));
        thread = fade * 0.075 * (smoothstep(0.0, 0.75, knot) - 0.12) * (0.5 + 0.5 * form);
      }
      vec3 want = mix(unTone(min(shell * form + thread, vec3(0.9))), unTone(seenAt.rgb), vWeight);
      seenAt.a = 1.0;`);
  };
  material.customProgramCacheKey = () => 'mesh-skin';
  const body = new THREE.Mesh(geometry, material);
  body.name = 'body';
  group.add(body);
  const made: { dispose(): void }[] = [geometry, material, seen];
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
    part(0, rod.length - rod.grip, rod.radius * 0.96, rod.radius * 1.04, tube);
    part(rod.length - rod.grip, rod.grip, rod.radius * 1.25, rod.radius * 1.65, rubber);
    part(rod.length, rod.radius * 0.5, rod.radius * 1.65, rod.radius, rubber);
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
