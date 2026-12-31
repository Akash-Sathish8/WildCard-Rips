import * as T from 'three';
import type { Item } from '../stage';
import { outline } from './cases/solid';
import { lathe, profile } from './turned';

interface Bar {
  width: number;
  height: number;
  radius: number;
  cast?: boolean;
  diamond?: boolean;
}

export type CoinItem = {
  id: string;
  title: string;
  category: 'gold';
  metal: 'gold' | 'silver';
  skin: string;
  depth: number;
  rear?: string;
} & ({ bar?: never; reeds: number } | { bar: Bar });

// The grooves stop short of the rolled lips on both sides.
function edge(z: number, reeds: number) {
  const path = profile([
    [.481, -z], [.485, -z - .004], [.496, -z - .004], [.499, -z - .003], [.5, -z],
    [.5, .005 - z], [.5, z - .005], [.5, z], [.499, z + .003], [.496, z + .004], [.485, z + .004], [.481, z],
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

function block(bar: Bar, depth: number) {
  const { width, height, radius, cast } = bar;
  const b = cast ? .033 : .009;
  const w = width - b * 2, h = height - b * 2;
  const corners = outline(w, h, radius - b, 0);
  const loop = cast ? corners.flatMap((a, i) => {
    const end = corners[(i + 1) % corners.length]!;
    const n = Math.ceil(a.distanceTo(end) * 32);
    return Array.from({ length: n }, (_, j) => a.clone().lerp(end, j / n));
  }) : corners;
  const g = new T.ExtrudeGeometry(new T.Shape(loop), {
    depth: depth - 2 * b, bevelThickness: b, bevelSize: b, bevelSegments: cast ? 6 : 3,
  }).translate(0, 0, b - depth / 2);
  // The extrusion groups both caps together. Give each its own finish and reading direction.
  const cap = g.groups[0]!.count / 2;
  g.clearGroups();
  g.addGroup(0, cap, 0);
  g.addGroup(cap, cap, 1);
  const p = g.getAttribute('position'), uv = g.getAttribute('uv');
  g.addGroup(cap * 2, p.count - cap * 2, 2);
  const normals = g.getAttribute('normal');
  const normal = new T.Vector3();
  const outside = (v: number, bound: number) => v - T.MathUtils.clamp(v, -bound, bound);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    uv.setXY(i, .5 + (z < 0 ? -x : x) / w, .5 + y / h);
    // Round the bevel normals without bending the stamped field.
    if (i >= cap * 2) {
      normal.set(outside(x, width / 2 - radius), outside(y, height / 2 - radius), 0);
      normal.setLength(Math.max(0, normal.length() - radius + b));
      normal.z = outside(z, depth / 2 - b);
      normal.normalize();
      normals.setXYZ(i, normal.x, normal.y, normal.z);
    }
    if (cast) {
      const taper = 1 + .05 * z / depth;
      p.setXYZ(i, x * taper + .0018 * Math.sin(27 * y + 11 * y * y + x), y * taper + .002 * Math.cos(23 * x + 14 * x * x + y), z);
    }
  }
  if (bar.diamond) g.rotateZ(Math.PI / 4);
  return g;
}

function grain(bar: boolean) {
  const n = 512, data = new Uint8Array(n * n);
  let seed = 17;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const r = Math.hypot(i % n - n / 2, Math.floor(i / n) - n / 2);
    const lines = bar ? 12 * Math.sin(i % n * .72) : 26 * Math.sin(1.4 * r);
    data[i] = 115 + lines + (seed >>> 27);
  }
  const map = new T.DataTexture(data, n, n, T.RedFormat);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

async function load(file: string) {
  const image = new Image();
  image.src = '/three-items/' + file;
  await image.decode();
  return image;
}

function struck(image: HTMLImageElement) {
  const map = new T.Texture(image);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return new T.MeshStandardMaterial({
    map, metalness: 1, roughness: .39, bumpMap: map, bumpScale: .76, envMapIntensity: 1.55,
    emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .69,
  });
}

export async function prepareCoin(item: CoinItem) {
  if (item.skin !== item.id + '.skin.webp' || (item.rear && item.rear !== item.id + '.rear.skin.webp')) throw Error('Unexpected coin skin');
  const [image, rear] = await Promise.all([load(item.skin), item.rear && load(item.rear)]);
  return (): Item => {
    const group = new T.Group();
    const color = item.metal === 'gold' ? 0xffd16b : 0xf6f5f4;
    const rim = new T.MeshStandardMaterial({ color, metalness: 1, roughness: item.bar?.cast ? .43 : .27, envMapIntensity: 1.4 });
    const back = rear ? struck(rear) : new T.MeshStandardMaterial({
      color, metalness: .94, roughness: .54, bumpMap: grain(!!item.bar), bumpScale: .76, envMapIntensity: 3.1,
    });
    const front = struck(image);
    let width = 1, height = 1;
    if (item.bar) {
      const g = block(item.bar, item.depth);
      group.add(new T.Mesh(g, [back, front, rim]));
      g.computeBoundingBox();
      ({ x: width, y: height } = g.boundingBox!.getSize(new T.Vector3()));
      group.position.y = -g.boundingBox!.min.y;
    } else {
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
    }
    return {
      name: item.bar ? 'bar' : 'coin', group, frame: { width, height }, view: { yaw: item.bar ? .23 : .32, pitch: .05 },
      step() {}, sync() {}, busy: () => false, grab: () => null, nudge() {}, hint: () => '', actions: () => [], act() {}, state: () => ({}),
      dispose() { front.map!.dispose(); back.bumpMap!.dispose(); },
    };
  };
}
