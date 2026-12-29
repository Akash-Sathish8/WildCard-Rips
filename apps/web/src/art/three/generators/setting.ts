import * as THREE from 'three';
import type { Art, Part } from '../../../../scripts/three-fit/schema';
import { gold } from '../materials';
import { front, printOf, sticker, type Row } from './shape';
import { lathe, profile } from './turned';

type Circle = [x: number, y: number, radius: number];
interface Seal {
  circle: Circle;
  conform?: boolean;
  face: string;
  edge: string;
  stone?: Circle;
  chain?: { top: number; links: number };
  engraving: Art[];
}
export interface Setting {
  stones?: Circle[];
  cabochons?: Circle[];
  seal?: Seal;
}

function jewel(parent: THREE.Object3D, x: number, y: number, z: number, r: number) {
  const cut = new THREE.IcosahedronGeometry(r, 1);
  // Alternating bright and dark facets beneath a polished crown.
  const colors = [];
  for (let i = 0; i < cut.attributes.position!.count; i++) {
    const light = [0.18, 1.35, 0.62, 0.29, 1.1][Math.floor(i / 3) % 5]!;
    colors.push(light, light, light);
  }
  cut.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const stone = new THREE.Mesh(cut, new THREE.MeshStandardMaterial({
    color: 0xe4e5ee, vertexColors: true, metalness: 0.48, roughness: 0.11, flatShading: true, emissive: 0x414149,
  }));
  stone.scale.z = 0.52;
  stone.position.set(x, y, z);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.12, 8, 32), new THREE.MeshStandardMaterial({ color: 0xbcb8af, metalness: 0.94, roughness: 0.24 }));
  bezel.position.copy(stone.position);
  parent.add(stone, bezel);
}

/** Applied to the owning part, so cap jewels lift with the cap. All positions are in fitted units. */
export function setJewelry(part: Part & Setting, rows: Row[], parent: THREE.Object3D, k: number, offset: number, textures: THREE.Texture[]) {
  for (const [x, y, r] of part.stones ?? []) jewel(parent, x * k, y * k - offset, front(rows, x * k, y * k)[0], r * k);
  for (const [x, y, radius] of part.cabochons ?? []) {
    const [z, nx, nz] = front(rows, x * k, y * k);
    const gem = new THREE.Mesh(new THREE.SphereGeometry(radius * k, 24, 12), gold());
    gem.scale.z = 0.62;
    gem.position.set(x * k, y * k - offset, z);
    gem.rotation.y = Math.atan2(nx, nz);
    parent.add(gem);
  }
  const seal = part.seal;
  if (!seal) return;
  const [x, y, r] = seal.circle.map(v => v * k) as Circle;
  const [z, nx, nz] = front(rows, x, y);
  const depth = 0.115 * r;
  const disc = new THREE.Group();
  disc.position.set(0, -offset, z);
  if (seal.conform) {
    // Rotate around the attachment, leaving the chain on the same facet.
    disc.rotation.y = Math.atan2(nx, nz);
    disc.position.x = x * (1 - Math.cos(disc.rotation.y));
    disc.position.z += x * Math.sin(disc.rotation.y) - depth * 0.08;
  }
  parent.add(disc);
  const alloy = (color: string) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.49, metalness: 0.68, roughness: 0.29 });
  const metal = alloy(seal.edge);
  const blank = new THREE.Mesh(lathe(profile([[0, 0], [r, 0], [r, depth, depth * 0.38], [0, depth]])), alloy(seal.face));
  if (seal.conform) blank.name = 'glass';
  blank.rotation.x = Math.PI / 2;
  blank.position.set(x, y, 0);
  disc.add(blank);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, r * 0.024, 8, 64), metal);
  rim.position.set(x, y, depth * 0.89);
  disc.add(rim);
  const ink = printOf(seal.engraving, k);
  if (ink) {
    textures.push(ink.map);
    ink.map.colorSpace = THREE.SRGBColorSpace;
    ink.map.premultiplyAlpha = false;
    const material = new THREE.MeshStandardMaterial({ map: ink.map, bumpMap: ink.map.userData.bump, bumpScale: 0.35, transparent: true, roughness: 0.35 });
    const g = sticker(ink, () => [depth, 0, 1], 0.0002);
    g.setAttribute('uv', g.getAttribute('seen'));
    const text = new THREE.Mesh(g, material);
    text.name = 'letters';
    text.renderOrder = 3;
    disc.add(text);
  }
  if (seal.stone) {
    const [u, v, a] = seal.stone;
    jewel(disc, u * k, v * k, depth, a * k);
  }
  if (seal.chain) {
    const { top, links } = seal.chain;
    const pitch = (top * k - y - r) / links;
    const chain = new THREE.InstancedMesh(new THREE.TorusGeometry(pitch * 0.46, pitch * 0.13, 6, 16), metal, links);
    const link = new THREE.Object3D();
    for (let i = 0; i < links; i++) {
      link.position.set(x, top * k - (i + 0.5) * pitch, depth * 0.64);
      link.rotation.y = i % 2 ? 1.24 : -0.33;
      link.scale.y = 1.51;
      link.updateMatrix();
      chain.setMatrixAt(i, link.matrix);
    }
    disc.add(chain);
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(pitch, pitch, 2 * pitch), metal);
    clasp.position.set(x, top * k, depth * 0.64 - pitch);
    disc.add(clasp);
  }
}
