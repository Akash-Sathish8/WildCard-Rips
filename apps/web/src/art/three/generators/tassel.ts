import * as THREE from 'three';
import type { Feel, Grab } from '../stage';
import { steel } from '../materials';

type Point = [x: number, y: number, z: number];
export interface Trim {
  anchor: Point;
  color: string;
  tag?: { at: Point; width: number; height: number; tilt: number; metal: string; plate?: string; flower?: boolean;
    /** The tag's own outline, its eye and what is pressed into it, from `at`: [x, y, ...]. cut: letters, keep: the islands in them. */
    form?: { outline: number[]; /** The outline a little inside the rounded edge. */ face?: number[]; eye: number[]; deep: number; cut?: number[][]; keep?: number[][]; floor?: string };
    /** The bead chains as they hang, bead radius and spacing. */
    chains?: Point[][]; bead?: [r: number, gap: number] };
  cords: { path: Point[]; end: Point; radius: number; bare?: boolean }[];
}

/** A pair tied at a common loop. The bottle supports the cords from behind. */
export function tassels(spec: Trim, k: number, parent: THREE.Group) {
  const pivot = new THREE.Group();
  parent.add(pivot);
  pivot.position.fromArray(spec.anchor).multiplyScalar(k);
  const local = (p: Point) => new THREE.Vector3(...p).multiplyScalar(k).sub(pivot.position);
  const silk = new THREE.MeshStandardMaterial({ color: spec.color, emissive: spec.color, emissiveIntensity: 0.36, roughness: 0.68 });
  const sphere = spec.cords.some((c) => !c.bare) ? new THREE.SphereGeometry(1, 24, 16) : undefined;
  const metal = steel();
  metal.emissive.setHex(0xa7a29e);
  if (spec.tag) {
    const tag = spec.tag;
    const w = tag.width * k, h = tag.height * k;
    const end = local(tag.at);
    const chains: THREE.Curve<THREE.Vector3>[] | undefined = tag.chains?.map((c) => new THREE.CatmullRomCurve3(c.map(local), false, 'centripetal'));
    const path = chains?.[0] ?? new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(end.x * 0.92, 0, end.z), end);
    metal.color.set(tag.metal);
    metal.emissive.set(tag.metal).multiplyScalar(0.32);
    const [bead, gap] = tag.bead ?? [18, 38];
    const count = Math.ceil(path.getLength() / (gap * k));
    const beads = new THREE.InstancedMesh(tag.bead ? new THREE.SphereGeometry(bead * k, 12, 9) : new THREE.SphereGeometry(18 * k, 8, 6), metal, count + 1);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i <= count; i++) beads.setMatrixAt(i, matrix.makeTranslation(path.getPointAt(i / count)));
    pivot.add(beads, new THREE.Mesh(new THREE.TubeGeometry(path, 20, 6 * k, 6), metal));
    for (const more of chains?.slice(1) ?? []) {
      const n = Math.ceil(more.getLength() / (gap * k));
      const row = new THREE.InstancedMesh(beads.geometry, metal, n + 1);
      for (let i = 0; i <= n; i++) row.setMatrixAt(i, matrix.makeTranslation(more.getPointAt(i / n)));
      pivot.add(row, new THREE.Mesh(new THREE.TubeGeometry(more, 20, 6 * k, 6), metal));
    }
    const hide = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.6, side: THREE.DoubleSide });
    const cut = (width: number, length: number) => {
      const a = width / 2, b = width * 0.18;
      const shape = new THREE.Shape();
      shape.moveTo(-a + b, 0);
      shape.lineTo(a - b, 0);
      shape.lineTo(a, -b);
      shape.lineTo(a, -length + b);
      shape.quadraticCurveTo(a, -length, a - b, -length);
      shape.lineTo(-a + b, -length);
      shape.quadraticCurveTo(-a, -length, -a, -length + b);
      shape.lineTo(-a, -b);
      shape.closePath();
      const hole = new THREE.Path();
      hole.absarc(0, -b, b * 0.45, 0, 2 * Math.PI, true);
      shape.holes.push(hole);
      return new THREE.ExtrudeGeometry(shape, { depth: 32 * k, bevelThickness: 6 * k, bevelSize: 6 * k, bevelSegments: 2 });
    };
    if (tag.form) {
      const f = tag.form;
      const flat = (l: number[]) => Array.from({ length: l.length / 2 }, (_, i) => new THREE.Vector2(l[i * 2]! * k, l[i * 2 + 1]! * k));
      const sheet = (holes: number[][], own = f.outline) => Object.assign(new THREE.Shape(flat(own)), { holes: holes.map((l) => new THREE.Path(flat(l))) });
      const sink = 9 * k, edge = 7 * k, deep = f.deep * k;
      const body = new THREE.Mesh(new THREE.ExtrudeGeometry(sheet([f.eye]), { depth: deep - sink - edge, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: 3 }), hide);
      body.name = 'hangtag';
      body.position.copy(end).z -= deep - sink;
      pivot.add(body);
      // The stamp is a real hollow: the top skin of the leather is cut to the letters, their floor lies under it.
      if (f.cut) {
        const top: THREE.Mesh[] = [new THREE.Mesh(new THREE.ExtrudeGeometry(sheet([f.eye, ...f.cut], f.face), { depth: sink, bevelEnabled: false }), hide)];
        for (const l of f.keep ?? []) top.push(new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(flat(l)), { depth: sink, bevelEnabled: false }), hide));
        const floor = new THREE.MeshStandardMaterial({ color: f.floor ?? spec.color, roughness: 0.8 });
        for (const l of f.cut) top.push(new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(flat(l))).translate(0, 0, k), floor));
        for (const m of top) { m.position.copy(end); pivot.add(m); }
      }
    } else {
      const leather = new THREE.Mesh(cut(w, h), hide);
      leather.name = 'hangtag';
      leather.position.copy(end);
      leather.rotation.z = tag.tilt;
      const eye = new THREE.Mesh(new THREE.TorusGeometry(w * 0.14, k * 10, 6, 24), metal);
      eye.position.copy(end).y -= w * 0.04;
      eye.position.z += k * 23;
      eye.rotation.y = 1.16;
      pivot.add(leather, eye);
    }
    if (tag.plate) {
      const plaque = new THREE.Mesh(cut(w * 0.56, h * 0.75), new THREE.MeshStandardMaterial({ color: tag.plate, metalness: 0.48, roughness: 0.36 }));
      plaque.position.copy(end).z += k * 51;
      plaque.rotation.z = tag.flower ? 0.85 : tag.tilt * 0.4;
      pivot.add(plaque);
    }
    if (tag.flower) {
      const petal = new THREE.SphereGeometry(1, 16, 10);
      for (let i = 0; i < 6; i++) {
        const t = i * Math.PI / 3;
        const bud = new THREE.Mesh(petal, hide);
        bud.scale.set(w * 0.49, w * 0.59, w * 0.095);
        bud.rotation.z = t;
        bud.position.copy(end).add(new THREE.Vector3(-Math.sin(t) * w * 0.49, (Math.cos(t) * 0.49 - 0.68) * w, k * 68));
        pivot.add(bud);
      }
    }
  }
  for (const cord of spec.cords) {
    const r = cord.radius * k;
    const path = [new THREE.Vector3(), ...cord.path.map(local)];
    const top = path.at(-1)!;
    const end = local(cord.end);
    if (cord.bare) {
      const line = new THREE.CatmullRomCurve3([...path, end]);
      pivot.add(new THREE.Mesh(new THREE.TubeGeometry(line, 48, r * 0.62, 8), silk));
      continue;
    }
    const axis = end.clone().sub(top).normalize();
    const down = new THREE.Vector3(0, -1, 0);
    const knot = new THREE.Mesh(sphere, silk);
    knot.position.copy(top).addScaledVector(axis, r);
    knot.scale.set(r, 1.31 * r, r);
    knot.quaternion.setFromUnitVectors(down, axis);
    const tie = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r * 0.7, r * 0.65, 24), metal);
    tie.position.copy(top).addScaledVector(axis, 2.34 * r);
    tie.quaternion.copy(knot.quaternion);
    pivot.add(knot, tie);
    const line = new THREE.CatmullRomCurve3(path);
    for (const sign of [-1, 1]) {
      const strand = Array.from({ length: 60 }, (_, i) => {
        const phi = 0.52 * i;
        return line.getPoint(i / 59).add(new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi)).multiplyScalar(sign * r * 0.16));
      });
      pivot.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strand), 60, 0.22 * r, 7), silk));
    }
    // One draw call for the skirt. Each hank fans away from the binding.
    const start = tie.position.clone().addScaledVector(axis, 0.25 * r);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.4 * r, 0, 0), new THREE.Vector3(r, -r, 0),
      new THREE.Vector3(1.23 * r, -2.5 * r, 0), new THREE.Vector3(1.5 * r, -start.distanceTo(end), 0),
    ]);
    const fringe = new THREE.InstancedMesh(new THREE.TubeGeometry(curve, 12, r * 0.24, 7), silk, 42);
    fringe.position.copy(start);
    fringe.quaternion.copy(knot.quaternion);
    const hank = new THREE.Object3D();
    for (let i = 0; i < fringe.count; i++) {
      const w = i < 22 ? 1 : i < 36 ? 0.69 : 0.34;
      hank.rotation.y = i * Math.PI * 2 / (i < 22 ? 22 : i < 36 ? 14 : 6);
      hank.scale.set(w, 1 + 0.035 * Math.sin(8 * i), w);
      hank.updateMatrix();
      fringe.setMatrixAt(i, hank.matrix);
    }
    pivot.add(fringe);
  }
  if (!spec.tag && spec.cords.every((c) => c.bare)) metal.dispose();
  const force = new THREE.Vector3();
  let velocity = 0;
  let target = 0;
  return {
    step(dt: number, feel: Feel) {
      const push = THREE.MathUtils.clamp(feel.at(pivot.position, force).x * 0.003, -0.09, 0.09);
      velocity += ((target + push - pivot.rotation.z) * 180 - 14 * velocity) * dt;
      pivot.rotation.z += velocity * dt;
      if (Math.abs(velocity) + Math.abs(pivot.rotation.z) < 0.0001) velocity = pivot.rotation.z = 0;
    },
    busy: () => !!velocity || !!pivot.rotation.z,
    grab(hit: THREE.Intersection): Grab | null {
      if (hit.object.parent !== pivot) return null;
      return {
        move(_, dx) { target = THREE.MathUtils.clamp(dx / 350, -0.1, 0.1); },
        end(tap) { target = 0; if (tap) velocity = 0.8; },
      };
    },
  };
}
