import * as THREE from 'three';
import { gold } from '../materials';

export interface Finial {
  value: 'legs' | 'daisy' | 'bouquet';
  width: number;
  height: number;
}

/** Small castings mounted above the cap. Coordinates measured from the seat of the casting. */
export function finial(o: Finial, seat: number) {
  const root = new THREE.Group();
  root.position.y = seat;
  const metal = gold();
  const { width: w, height: h } = o;
  const sphere = new THREE.SphereGeometry(1, 32, 18);
  if (o.value === 'legs') {
    metal.color.set(0xffdbbb);
    metal.emissive.set(0xffead4).multiplyScalar(0.55);
    // Sections from hip through bent knee, calf and ankle to the pointed shoe.
    for (const side of [-1, 1]) {
      const points = [
        [side * 0.08, -0.01, 0.11], [-0.08 + side * 0.09, 0.14, 0.103],
        [-0.22 + side * 0.075, 0.31, 0.071], [-0.18 + side * 0.075, 0.4, 0.064],
        [-0.04 + side * 0.11, side < 0 ? 0.6 : 0.51, 0.071],
        [side < 0 ? 0.12 : 0.39, side < 0 ? 0.83 : 0.69, 0.035],
        [side < 0 ? 0.1 : 0.46, side < 0 ? 0.88 : 0.7, 0.045],
        [side < 0 ? 0.21 : 0.62, side < 0 ? 0.99 : 0.77, 0.008],
      ];
      const path = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x! * w, y! * h, side * w * 0.1)));
      const tube = new THREE.TubeGeometry(path, 56, w, 16);
      const p = tube.getAttribute('position');
      const v = new THREE.Vector3();
      for (let i = 0; i <= 56; i++) {
        const t = i / 8;
        const j = Math.min(6, Math.floor(t));
        const r = THREE.MathUtils.lerp(points[j]![2]!, points[j + 1]![2]!, t - j);
        const center = path.getPoint(t / 7);
        for (let a = 0; a <= 16; a++) {
          const q = i * 17 + a;
          v.fromBufferAttribute(tube.getAttribute('normal'), q).multiplyScalar(w * r).add(center);
          p.setXYZ(q, v.x, v.y, v.z);
        }
      }
      tube.computeVertexNormals();
      root.add(new THREE.Mesh(tube, metal));
      const toe = new THREE.Mesh(sphere, metal);
      toe.scale.setScalar(w * 0.009);
      toe.position.copy(path.getPoint(1));
      root.add(toe);
    }
  } else {
    const ivory = new THREE.MeshStandardMaterial({ color: 0xfffaf3, roughness: 0.43 });
    function flower(x: number, y: number, z: number, radius: number, yaw: number, tilt: number) {
      const head = new THREE.Group();
      head.position.set(x, y, z);
      head.rotation.set(tilt, yaw, yaw * 0.35);
      for (let i = 0; i < 5; i++) {
        const petal = new THREE.Mesh(sphere, ivory);
        const t = (i * 2 * Math.PI) / 5;
        petal.scale.set(radius * 0.33, radius * 0.46, radius * 0.075);
        petal.rotation.set(0, 0, t);
        petal.rotateX(0.23);
        petal.position.set(-Math.sin(t) * radius * 0.55, Math.cos(t) * radius * 0.55, 0);
        head.add(petal);
      }
      const boss = new THREE.Mesh(sphere, metal);
      boss.scale.set(radius * 0.33, radius * 0.33, radius * 0.24);
      boss.position.z = radius * 0.09;
      head.add(boss);
      root.add(head);
    }
    if (o.value === 'daisy') {
      flower(0, h * 0.36, 0, w * 0.51, 0, -0.52);
    } else {
      flower(-w * 0.25, h * 0.36, w * 0.1, w * 0.29, -0.92, -0.51);
      flower(w * 0.25, h * 0.36, w * 0.1, w * 0.29, 0.92, -0.51);
      flower(0, h * 0.64, -w * 0.12, w * 0.22, 0, -1.04);
    }
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.09, w * 0.1, h * 0.42, 32), metal);
    stem.position.y = h * 0.2;
    root.add(stem);
  }
  return root;
}
