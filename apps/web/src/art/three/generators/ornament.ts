import type { Finial } from './finial';
import * as THREE from 'three';
import { gold, steel } from '../materials';

export type Ornament = { value: 'socket'; width: number } | Trim | Finial;
interface Trim {
  value: 'loop' | 'eye' | 'bow';
  width: number;
  height: number;
  color: string;
  tweed?: boolean;
}

/** The upper eye is hollow. It travels with the shallow stopper under it. */
export function eye(o: Trim, seat: number): THREE.Mesh {
  const tube = o.width * (o.value === 'eye' ? 0.052 : 0.067);
  if (o.value === 'eye') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(o.width / 2 - tube, tube, 12, 56), steel());
    ring.scale.y = o.height / o.width;
    ring.position.y = seat + o.height / 2 - 0.001;
    return ring;
  }
  const radius = o.width / 2 - tube;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 12, 56, Math.PI + 1.82), o.color === 'gold' ? gold() : steel());
  ring.rotation.z = -0.91;
  ring.scale.y = o.height / (radius * 1.38 + tube);
  ring.position.y = seat + radius * 0.38 * ring.scale.y;
  return ring;
}

/** Gathered ribbon. The front and return of each loop meet at the rolled outer fold.
 * Across the ribbon, the pleats flatten as they leave the knot. */
export function ribbon(o: Trim, y: number, z: number): THREE.Group {
  const group = new THREE.Group();
  const { width: w, height: h } = o;
  const cloth = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.68, side: THREE.DoubleSide });
  if (o.tweed) {
    // Twist of the yarn and occasional coloured slubs across both loops.
    cloth.roughness = 0.91;
    cloth.onBeforeCompile = (s) => {
      s.vertexShader = 'varying vec2 threadUV;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nthreadUV = uv;');
      s.fragmentShader = 'varying vec2 threadUV;\n' + s.fragmentShader.replace('#include <color_fragment>', `
        vec2 thread = threadUV * vec2(116., 44.);
        float spot = fract(sin(dot(floor(thread), vec2(21.334,72.154))) * 7324.76);
        vec3 yarn = spot < 0.032 ? vec3(0.55,0.14,0.18) : spot > 0.96 ? vec3(0.31,0.32,0.18) : vec3(1.);
        diffuseColor.rgb *= yarn * (0.81 + 0.32 * spot + 0.2 * sin(5.2 * thread.y + thread.x));`);
    };
  }
  for (const sign of [-1, 1]) {
    const g = new THREE.PlaneGeometry(1, 1, 48, 16);
    const p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const a = (p.getX(i) + 0.5) * 2 * Math.PI;
      const v = p.getY(i);
      const u = (1 - Math.cos(a)) / 2;
      const notch = o.tweed && sign < 0 ? u ** 4 * (0.5 - Math.abs(v)) * 0.28 : 0;
      const pleat = Math.sin(4 * Math.PI * v + u) * (1 - u) * 0.09;
      p.setXYZ(i, sign * w * (0.045 + 0.44 * u + v * 0.028 - notch), h * (v * (0.39 + u * (sign < 0 ? 0.24 : 0.55)) + sign * u * 0.13), h * (pleat + Math.sin(a) * 0.21 + u * 0.12));
    }
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, cloth));
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), cloth);
  knot.scale.set(w * 0.102, h * 0.34, h * 0.29);
  group.add(knot);
  group.position.set(0, y, z);
  return group;
}
