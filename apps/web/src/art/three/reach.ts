/** OWNER: art. How far off the camera has to stand for all of an item to be in view, from any side and however it is opened. */
import * as THREE from 'three';

/** The part of the view an item keeps to: -1 to 1 across and up. */
export interface Window {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** Points looked at in one shape, at most: its outermost ones stand for all of them. */
const SOME = 5000;
const WAYS = 64;
/** Directions spread evenly all round. */
const [AX, AY, AZ] = [0, 1, 2].map((q) =>
  Float64Array.from({ length: WAYS }, (_, i) => {
    const y = 1 - (2 * i + 1) / WAYS;
    const turn = i * 2.39996;
    return [Math.sqrt(1 - y * y) * Math.cos(turn), y, Math.sqrt(1 - y * y) * Math.sin(turn)][q]!;
  }),
) as [Float64Array, Float64Array, Float64Array];

/** The outermost of these points, each way. */
export function outermost(points: ArrayLike<number>): Float32Array {
  const kept = new Set<number>();
  for (let w = 0; w < WAYS; w++) {
    const ax = AX[w]!;
    const ay = AY[w]!;
    const az = AZ[w]!;
    let far = -Infinity;
    let at = -1;
    for (let i = 0; i < points.length; i += 3) {
      const d = ax * points[i]! + ay * points[i + 1]! + az * points[i + 2]!;
      if (d > far && d < Infinity) {
        far = d;
        at = i;
      }
    }
    if (at >= 0) kept.add(at);
  }
  return Float32Array.from([...kept].flatMap((i) => [points[i]!, points[i + 1]!, points[i + 2]!]));
}

function pointsOf(mesh: THREE.Mesh): Float32Array {
  const at = mesh.geometry.attributes.position as THREE.BufferAttribute;
  const step = Math.max(1, Math.floor(at.count / SOME));
  const out = new Float32Array(Math.ceil(at.count / step) * 3);
  for (let i = 0, o = 0; i < at.count; i += step) {
    out[o++] = at.getX(i);
    out[o++] = at.getY(i);
    out[o++] = at.getZ(i);
  }
  const one = outermost(out);
  if (!(mesh instanceof THREE.InstancedMesh)) return one;
  const all: number[] = [];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (let c = 0; c < mesh.count; c++) {
    mesh.getMatrixAt(c, m);
    for (let i = 0; i < one.length; i += 3) all.push(...p.fromArray(one, i).applyMatrix4(m).toArray());
  }
  return outermost(all);
}

/** An item drawn in the perspective of its photo (crafted.ts): the point it bends about, in the scene, and how far off that camera stood. */
export type Lens = (view: THREE.Matrix4, to: THREE.Vector3) => number;

export class Reach {
  private readonly pin = new THREE.Vector3();

  private readonly points = new WeakMap<THREE.Mesh, { version: number; points: Float32Array }>();

  /**
   * Distance from `at` at which everything drawn in `group` is inside `view`, for a camera looking at
   * `at` with this turn and lens. The group's matrices are up to date.
   */
  need(group: THREE.Object3D, at: THREE.Vector3, turn: THREE.Matrix4, lens: THREE.Matrix4, view: Window): number {
    const [r, l] = [turn.elements, lens.elements];
    const across = l[0]!;
    const up = l[5]!;
    // Where the camera points, in the view: the lens can be shifted.
    const [ox, oy] = [-l[8]!, -l[9]!];
    const slope = [across / Math.max(0.05, view.right - ox), across / Math.max(0.05, ox - view.left), up / Math.max(0.05, view.top - oy), up / Math.max(0.05, oy - view.bottom)] as const;
    let need = 0;
    group.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || !o.layers.isEnabled(0)) return;
      const version = (o.geometry.attributes.position as THREE.BufferAttribute).version + (o instanceof THREE.InstancedMesh ? o.instanceMatrix.version : 0);
      let kept = this.points.get(o);
      if (kept?.version !== version) this.points.set(o, (kept = { version, points: pointsOf(o) }));
      const { points } = kept;
      const e = o.matrixWorld.elements;
      const lens = o.userData.lens as Lens | undefined;
      const { pin } = this;
      const f = lens ? lens(turn, pin) : 0;
      if (lens) pin.sub(at).set(r[0]! * pin.x + r[1]! * pin.y + r[2]! * pin.z, r[4]! * pin.x + r[5]! * pin.y + r[6]! * pin.z, r[8]! * pin.x + r[9]! * pin.y + r[10]! * pin.z);
      for (let i = 0; i < points.length; i += 3) {
        const [a, b, c] = [points[i]!, points[i + 1]!, points[i + 2]!];
        const px = e[0]! * a + e[4]! * b + e[8]! * c + e[12]! - at.x;
        const py = e[1]! * a + e[5]! * b + e[9]! * c + e[13]! - at.y;
        const pz = e[2]! * a + e[6]! * b + e[10]! * c + e[14]! - at.z;
        let x = r[0]! * px + r[1]! * py + r[2]! * pz;
        let y = r[4]! * px + r[5]! * py + r[6]! * pz;
        let z = r[8]! * px + r[9]! * py + r[10]! * pz;
        if (lens) {
          // What is nearer than the pin is drawn larger about it, all on its plane.
          const m = 1 / (1 - (z - pin.z) / f);
          x = pin.x + (x - pin.x) * m;
          y = pin.y + (y - pin.y) * m;
          z = pin.z;
        }
        need = Math.max(need, z + (x > 0 ? x * slope[0] : -x * slope[1]), z + (y > 0 ? y * slope[2] : -y * slope[3]));
      }
    });
    return need;
  }
}
