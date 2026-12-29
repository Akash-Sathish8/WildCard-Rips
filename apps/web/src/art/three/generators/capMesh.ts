/** OWNER: art. A sculpted cap or body from a reduced mesh, printed with the catalog photo from the
 * camera that fits it. In catalog.ts and batch.ts wrap the factory:
 *   await withMesh(item, await withSkin(item, generatorFor(item)))
 * JSON: "mesh":{"file":"<id>.mesh.bin","skin":"<id>.mesh.skin.webp","replace":["cap"],"back":"#rrggbb"}
 * The named part keeps its place and its motion; only its geometry and surface change. */
import * as THREE from 'three';
import type { ThreeItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';
import { paint } from './seen';

export interface MeshSkin { file: string; skin: string; replace: string[]; back: string; metal?: boolean; clear?: number; cut?: number }
type Make = (host: StageHost) => Item;

export async function withMesh(item: ThreeItem & { mesh?: MeshSkin }, make: Make | null, address = `/three-items/${item.id}.json`): Promise<Make | null> {
  const spec = item.mesh;
  if (!spec?.file || !make) return make;
  const url = new URL(address, location.href);
  if (url.origin !== location.origin || spec.file !== item.id + '.mesh.bin' || spec.skin !== item.id + '.mesh.skin.webp') throw new Error('Invalid item mesh');
  const image = new Image();
  image.src = new URL(spec.skin, url).href;
  const [response] = await Promise.all([fetch(new URL(spec.file, url)), image.decode()]);
  if (!response.ok) throw new Error('Missing item mesh');
  const buffer = await response.arrayBuffer();
  return (host) => {
    const model = make(host);
    put(model, spec, buffer, image);
    return model;
  };
}

function put(model: Item, spec: MeshSkin, buffer: ArrayBuffer, image: HTMLImageElement): void {
  const head = new DataView(buffer, 0, 24);
  const n = head.getUint32(0, true), count = head.getUint32(4, true);
  const lo = [8, 12, 16].map((at) => head.getFloat32(at, true)), step = head.getFloat32(20, true);
  const p = new Uint16Array(buffer, 24, n * 3), t = new Uint16Array(buffer, 24 + n * 6, n * 2);
  const index = new Uint16Array(buffer.slice(24 + n * 10, 24 + n * 10 + count * 2));
  const w = new Uint8Array(buffer, 24 + n * 10 + count * 2, n);
  model.sync();
  const root = model.group;
  root.updateWorldMatrix(true, true);
  const all = spec.replace.includes('all');
  const found: THREE.Mesh[] = [];
  root.traverse((o) => void (o instanceof THREE.Mesh && (all || spec.replace.includes(o.name)) && found.push(o)));
  // Whole-item mesh: the cap keeps its own piece so that it still lifts off.
  const cap = all ? found.find((m) => m.name === 'cap') : undefined;
  const target = (all ? found.find((m) => m.name === 'glass' || m.name === 'body') : undefined) ?? found.find((m) => m !== cap);
  if (!target) return;
  // Stored in fitted units, 4000 high; the model is frame.height high.
  const scale = model.frame.height / 4000;
  const xyz = new THREE.BufferAttribute(Float32Array.from(p, (q, i) => (lo[i % 3]! + q * step) * scale), 3);
  const whole = new THREE.BufferGeometry();
  whole.setAttribute('position', xyz);
  whole.setIndex(new THREE.BufferAttribute(index, 1));
  whole.computeVertexNormals();
  const part = (mesh: THREE.Mesh, keep: (y: number) => boolean) => {
    const own: number[] = [];
    for (let i = 0; i < count; i += 3) if (keep(Math.min(...[0, 1, 2].map((c) => lo[1]! + p[index[i + c]! * 3 + 1]! * step)))) own.push(index[i]!, index[i + 1]!, index[i + 2]!);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', xyz.clone());
    g.setAttribute('normal', whole.getAttribute('normal').clone());
    g.setAttribute('seen', new THREE.BufferAttribute(Float32Array.from(t, (q) => q / 65535), 2));
    g.setAttribute('weight', new THREE.BufferAttribute(Float32Array.from(w, (q) => q / 255), 1));
    g.setIndex(own);
    const into = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld.clone().invert(), root.matrixWorld);
    // A mirrored parent turns the faces round.
    if (into.determinant() < 0) g.setIndex(own.map((_, i) => own[i - (i % 3) + [0, 2, 1][i % 3]!]!));
    g.applyMatrix4(into);
    return g;
  };
  const made = cap ? [part(target, (y) => y < spec.cut! * 4000), part(cap, (y) => y >= spec.cut! * 4000)] : [part(target, () => true)];
  whole.dispose();
  const seen = new THREE.Texture(image);
  seen.flipY = false;
  seen.colorSpace = THREE.SRGBColorSpace;
  seen.anisotropy = 4;
  seen.needsUpdate = true;
  const material = paint(new THREE.MeshPhysicalMaterial({ roughness: 0.4, specularIntensity: 0.14, envMapIntensity: 0.45, side: THREE.DoubleSide }), { seen, glow: 0.8, lit: 0.85, shine: 0.001 });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => {
    compile.call(material, s, r);
    s.uniforms.shell = { value: new THREE.Color(spec.back) };
    s.uniforms.metal = { value: spec.metal ? 1 : 0 };
    s.vertexShader = 'attribute float weight; varying float vWeight;\n' + s.vertexShader.replace('vSeen = seen;', 'vSeen = seen; vWeight = weight;');
    s.fragmentShader = 'uniform vec3 shell; uniform float metal; varying float vWeight;\n' + s.fragmentShader.replace('vec3 want = unTone(seenAt.rgb);', `
      float form = 0.5 + 0.75 * max(dot(seenN, normalize(vec3(-0.4, 0.6, 0.7))), 0.0);
      if (metal > 0.5) { vec3 bounce = reflect(-normalize(vViewPosition), seenN); form = 0.35 + 0.75 * smoothstep(-0.5, 0.7, bounce.y) + 0.45 * pow(max(dot(bounce, normalize(vec3(0.5, 0.5, 0.7))), 0.0), 8.0); }
      vec3 want = mix(unTone(min(shell * form, vec3(0.9))), unTone(seenAt.rgb), vWeight);
      seenAt.a = 1.0;`);
  };
  if (spec.clear) Object.assign(material, { transparent: true, opacity: spec.clear });
  material.customProgramCacheKey = () => 'cap-mesh';
  for (const mesh of found) if (mesh !== target && mesh !== cap) mesh.removeFromParent();
  [target, cap].forEach((mesh, i) => {
    if (!mesh || !made[i]) return;
    if (!made[i]!.index!.count) return void mesh.removeFromParent();
    mesh.clear();
    mesh.geometry.dispose();
    mesh.geometry = made[i]!;
    mesh.material = material;
    mesh.renderOrder = 0;
  });
  const dispose = model.dispose?.bind(model);
  model.dispose = () => {
    seen.dispose();
    made.forEach((g) => g.dispose());
    material.dispose();
    dispose?.();
  };
}
