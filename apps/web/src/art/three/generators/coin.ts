import * as T from 'three';
import type { Item } from '../stage';
import { lathe, profile } from './turned';

export interface CoinItem {
  id: string;
  category: 'gold';
  metal: 'gold' | 'silver';
  skin: string;
  depth: number;
  reeds: number;
}

// The grooves stop short of the rolled lips on both sides.
function edge(z: number, reeds: number) {
  const path = profile([
    [.481, -z], [.485, -z - .004, .002], [.496, -z - .004, .002], [.5, -z, .002],
    [.5, .005 - z], [.5, z - .005], [.5, z, .002], [.496, z + .004, .002], [.485, z + .004, .002], [.481, z],
  ]);
  const g = lathe(path, reeds ? reeds * 4 : 192);
  if (reeds) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i)) > z - .0049) continue;
      const r = Math.floor(i / path.length) % 4 < 2 ? .993 : 1;
      p.setXYZ(i, p.getX(i) * r, p.getY(i), p.getZ(i) * r);
    }
    g.computeVertexNormals();
  }
  return g.rotateX(Math.PI / 2);
}

function grain() {
  const n = 512, data = new Uint8Array(n * n);
  let seed = 17;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const r = Math.hypot(i % n - n / 2, Math.floor(i / n) - n / 2);
    data[i] = 115 + 26 * Math.sin(1.4 * r) + (seed >>> 27) + (Math.abs(r - 246) < 1.8 || Math.abs(r - 241) < 1.5 ? 65 : 0);
  }
  const map = new T.DataTexture(data, n, n, T.RedFormat);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

export async function prepareCoin(item: CoinItem) {
  if (item.skin !== item.id + '.skin.webp') throw Error('Unexpected coin skin');
  const image = new Image();
  image.src = '/three-items/' + item.skin;
  await image.decode();
  return (): Item => {
    const group = new T.Group();
    const map = new T.Texture(image);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    map.needsUpdate = true;
    const brush = grain();
    const color = item.metal === 'gold' ? 0xffd16b : 0xf6f5f4;
    const rim = new T.MeshStandardMaterial({ color, metalness: 1, roughness: .27, envMapIntensity: 1.4 });
    const back = new T.MeshStandardMaterial({ color, metalness: .94, roughness: .54, bumpMap: brush, bumpScale: .76, envMapIntensity: 3.1 });
    const front = new T.MeshStandardMaterial({
      map, metalness: 1, roughness: .39, bumpMap: map, bumpScale: .76, envMapIntensity: 1.55,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .69,
    });
    const z = item.depth / 2 - .004;
    group.add(new T.Mesh(edge(z, item.reeds), rim));
    for (const radius of [.455, .462]) {
      const bead = new T.Mesh(new T.TorusGeometry(radius, .0015, 6, 192), rim);
      bead.position.z = -z;
      group.add(bead);
    }
    const face = new T.CircleGeometry(.481, item.reeds ? item.reeds * 4 : 192);
    group.add(new T.Mesh(face.clone().rotateY(Math.PI).translate(0, 0, -z), back));
    group.add(new T.Mesh(face.translate(0, 0, z), front));
    group.position.y = .5;
    return {
      name: 'coin', group, frame: { width: 1, height: 1 }, view: { yaw: .32, pitch: .05 },
      step() {}, sync() {}, busy: () => false, grab: () => null, nudge() {}, hint: () => '', actions: () => [], act() {}, state: () => ({}),
      dispose() { map.dispose(); brush.dispose(); },
    };
  };
}
