/** Metal bezels and rows of set stones. Dimensions in fitted units, angles
 * measured from the front. Use the existing surface for the seat of each. */
import * as THREE from 'three';
import type { Guess, Part } from '../../../../scripts/three-fit/schema';
import { front, rowAt, type Row } from './shape';

interface Setting extends Guess<'stones' | 'bezel'> {
  color: string;
  rings?: [y: number, count: number, radius: number, offset: number][];
  studs?: [x: number, y: number, radius: number][];
  rims?: [x: number, y: number, radius: number, heightRatio: number, wire: number][];
}

export function mount(group: THREE.Group, p: Part, rows: Row[], k: number, origin = 0): void {
  const f = (p as Part & { setting?: Setting }).setting;
  if (!f) return;
  const metal = new THREE.MeshPhysicalMaterial({ color: f.color, metalness: 0.82, roughness: 0.2, clearcoat: 0.4 });
  for (const [x, y, r, ratio, wire] of f.rims ?? []) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r * k, wire * k, 10, 96), metal);
    rim.scale.y = ratio;
    rim.position.set(x * k, y * k - origin, front(rows, x * k, y * k)[0] + wire * k * 0.32);
    group.add(rim);
  }
  const spots: THREE.Matrix4[] = [];
  const put = (x: number, y: number, z: number, normal: THREE.Vector3, r: number) => {
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.normalize());
    spots.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - origin, z), rotation, new THREE.Vector3(r, r, r * 0.65)));
  };
  for (const [x, y, r] of f.studs ?? []) {
    const [z, nx, nz] = front(rows, x * k, y * k);
    put(x * k, y * k, z, new THREE.Vector3(nx, 0, nz), r * k);
  }
  for (const [y, count, radius, offset] of f.rings ?? []) {
    const row = rowAt(rows, y * k);
    const slope = (rowAt(rows, (y - 6) * k).a - rowAt(rows, (y + 6) * k).a) / (12 * k);
    for (let i = 0; i < count; i++) {
      const angle = (i + offset) * Math.PI * 2 / count;
      const x = Math.sin(angle), z = Math.cos(angle);
      put(row.c + x * row.a, row.y, z * row.b, new THREE.Vector3(x, slope, z), radius * k);
    }
  }
  if (!spots.length) return;
  const stone = new THREE.IcosahedronGeometry(1, 0);
  const rim = new THREE.TorusGeometry(0.91, 0.12, 5, 12);
  const jewel = new THREE.MeshPhysicalMaterial({ color: f.color, metalness: 0.63, roughness: 0.11, flatShading: true, clearcoat: 0.85 });
  for (const mesh of [new THREE.InstancedMesh(stone, jewel, spots.length), new THREE.InstancedMesh(rim, metal, spots.length)]) {
    spots.forEach((m, i) => mesh.setMatrixAt(i, m));
    group.add(mesh);
  }
}
