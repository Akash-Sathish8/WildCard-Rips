/** OWNER: art. What every leather item shares: its skin in the photo's colours, flat pieces, stitches. */
import * as THREE from 'three';
import type { WalletItem } from '../../../../scripts/three-fit/schema';
import { crossLeather, grainedLeather, plainLeather } from '../materials';
import { fillTexture, paint } from './seen';

export const LEATHER = { lit: 0.8, shine: 0.008, glow: 0.35 };

/** The outside: the photo's colours on the kind of leather it shows. */
export function skinOf(item: WalletItem, textures: THREE.Texture[]): THREE.MeshPhysicalMaterial {
  const seen = fillTexture(item.parts[0]!.fill);
  textures.push(seen);
  const m = (item.wallet.texture as { cross?: boolean }).cross ? crossLeather(0xffffff, 0.6) : item.wallet.texture.value === 'grain' ? grainedLeather(0xffffff, 0.6) : plainLeather(0xffffff, 0.55);
  Object.assign(m, { sheen: 0, specularIntensity: 0.55, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  grainSize(m, item.wallet.texture, textures);
  return paint(m, { seen, ...LEATHER });
}

/** Leather of one colour, for what the photo does not show. */
export function lining(item: WalletItem, light: number): THREE.MeshPhysicalMaterial {
  const m = plainLeather(new THREE.Color(item.wallet.leather).multiplyScalar(light).getHex(), 0.65);
  m.side = THREE.DoubleSide;
  return m;
}

/** A flat piece with rounded edges from its outline, its outer face at `z`, `thick` inwards. */
export function plate(line: [number, number][], z: number, thick: number, seen?: (x: number, y: number) => [number, number]): THREE.BufferGeometry {
  const b = Math.min(0.004, thick / 2.2);
  const shape = new THREE.Shape(line.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.0005, thick - 2 * b), bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, z - thick + b);
  const p = g.attributes.position!;
  const uv = new Float32Array(p.count * 2);
  const at = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv.set([p.getX(i) * 2, p.getY(i) * 2], i * 2);
    if (seen) at.set(seen(p.getX(i), p.getY(i)), i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('seen', new THREE.BufferAttribute(at, 2));
  return g;
}

/** Stitches along a line, each lying at the height `z` gives. */
/** Thread finer than this can't be seen, and takes tens of thousands of stitches to go round: some items turn theirs off so. */
const SEEN = 0.05;

export function stitches(line: [number, number][], color: number, z: (x: number, y: number) => number, size = 1): THREE.InstancedMesh {
  const thread = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const one = new THREE.CapsuleGeometry(0.0034 * size, 0.017 * size, 2, 5);
  one.rotateZ(Math.PI / 2);
  const spots: THREE.Matrix4[] = [];
  for (let i = 1; i < line.length && size >= SEEN; i++) {
    const a = new THREE.Vector2(...line[i - 1]!);
    const d = new THREE.Vector2(...line[i]!).sub(a);
    const n = Math.round(d.length() / (0.031 * size));
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), d.angle());
    for (let j = 0; j < n; j++) {
      const p = a.clone().addScaledVector(d, (j + 0.5) / n);
      spots.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, z(p.x, p.y)), q, new THREE.Vector3(1, 1, 1)));
    }
  }
  const m = new THREE.InstancedMesh(one, thread, spots.length);
  spots.forEach((s, i) => m.setMatrixAt(i, s));
  return m;
}

/** Scale all four channels together, keeping the shared hide untouched. */
function grainSize(m: THREE.MeshPhysicalMaterial, texture: WalletItem['wallet']['texture'] & { repeat?: number; depth?: number }, textures: THREE.Texture[]): void {
  if (!texture.repeat) return;
  for (const slot of ['map', 'normalMap', 'aoMap', 'roughnessMap'] as const) {
    const tile = m[slot]?.clone();
    if (!tile) continue;
    tile.repeat.setScalar(texture.repeat);
    textures.push(tile);
    m[slot] = tile;
  }
  m.normalScale.setScalar(texture.depth ?? 1);
}
