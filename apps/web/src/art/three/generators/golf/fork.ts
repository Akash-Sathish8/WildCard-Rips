import * as THREE from 'three';
import type { Grab, StageHost } from '../../stage';
import { plate } from '../leather';
import { loopsOf, UNITS } from '../shape';
import { printFaces, type Fitted } from './finish';

type Point = [number, number];

/** Split the continuous outer silhouette at the end of the two cheeks.
 * The fork swings in the clear space between them. */
export function foldingFork(host: StageHost, item: Fitted, group: THREE.Group, ink: THREE.Material, metal: THREE.Material, w: number, h: number, d: number) {
  const { y, cut, stud } = item.model.fork!.pivot!.value;
  const pivot = (1 - y) * h, split = (1 - cut) * h;
  const line = loopsOf(item.model.outline!)[0]!.map(([x, v]): Point => [x * h / UNITS, v * h / UNITS]);
  const handle: Point[] = [], fork: Point[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[i]!, b = line[(i + 1) % line.length]!;
    (a[1] > split ? handle : fork).push(a);
    if ((a[1] > split) !== (b[1] > split)) {
      const p: Point = [THREE.MathUtils.lerp(a[0], b[0], (split - a[1]) / (b[1] - a[1])), split];
      handle.push(p);
      fork.push(p);
    }
  }
  const gap = d * 0.42, cheek = (d - gap) / 2;
  const uv = (x: number, v: number): Point => [0.5 + x / w, 1 - v / h];
  const front = plate(handle, d / 2, cheek, uv);
  printFaces(front, (_, nz) => nz > 0.25);
  const grip = new THREE.Mesh(front, [ink, metal]);
  group.add(grip, new THREE.Mesh(plate(handle, -gap / 2, cheek), metal));
  // Orient the open end of the fork from left to right, then close the
  // hidden part with a semicircular shoulder around the pin.
  const i = fork.findIndex((a, i) => a[1] === split && fork[(i + 1) % fork.length]![1] === split);
  if (i < 0) throw Error('Fork has no straight shoulder');
  const outline = fork.slice(i + 1).concat(fork.slice(0, i + 1));
  if (outline[0]![0] > 0) outline.reverse();
  const radius = w * 0.28;
  for (let j = 0; j <= 16; j++) outline.push([radius * Math.cos(j * Math.PI / 16), pivot + radius * Math.sin(j * Math.PI / 16)]);
  const prongs = new THREE.Shape(outline.map(([x, v]) => new THREE.Vector2(x, v - pivot)));
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.017, 0, Math.PI * 2, false);
  prongs.holes.push(hole);
  const blade = new THREE.ExtrudeGeometry(prongs, { depth: gap - 0.003, bevelEnabled: false });
  blade.translate(0, 0, -(gap - 0.003) / 2);
  const p = blade.attributes.position!;
  for (let j = 0; j < p.count; j++) {
    const v = p.getY(j) + pivot;
    p.setZ(j, p.getZ(j) * (0.36 + 0.64 * THREE.MathUtils.smoothstep(v, 0, split)));
    blade.attributes.uv!.setXY(j, ...uv(p.getX(j), Math.min(v, split)));
  }
  blade.setAttribute('seen', blade.attributes.uv!);
  blade.computeVertexNormals();
  printFaces(blade, (_, nz) => nz > 0.5);
  const hinge = new THREE.Mesh(blade, [ink, metal]);
  hinge.position.y = pivot;
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0169, 0.0169, gap, 32), metal);
  pin.rotation.x = Math.PI / 2;
  pin.position.y = pivot;
  group.add(pin, hinge);
  const release = new THREE.Vector3((stud[0] - 0.5) * w, (1 - stud[1]) * h, d / 2);
  const place = (a: number) => new THREE.Vector3(pivot * Math.sin(a), pivot * (1 - Math.cos(a)), 0);
  let angle = 0, goal = 0, velocity = 0, held = false;
  const aim = (a: number) => {
    goal = a;
    if (host.reduced) { angle = a; velocity = 0; }
    host.changed();
  };
  return {
    toggle: () => aim(goal > 1.5 ? 0 : Math.PI),
    angle: () => angle,
    grab(hit: THREE.Intersection): Grab | null {
      if (hit.object !== hinge && !(hit.object === grip && hit.point.distanceTo(release) < w * 0.16)) return null;
      const from = angle;
      held = true;
      const follow = host.follow(place, angle, 0, Math.PI);
      return {
        move: (_, dx, dy) => aim(follow(dx, dy)), end(tap) {
          held = false;
          aim((tap ? from < 1.5 : goal > 1.5) ? Math.PI : 0);
        }
      };
    },
    step(dt: number) {
      velocity += ((goal - angle) * 320 - velocity * 33) * dt;
      angle = THREE.MathUtils.clamp(angle + dt * velocity, 0, Math.PI);
      if (Math.abs(goal - angle) < 0.0005 && Math.abs(velocity) < 0.005) { angle = goal; velocity = 0; }
    },
    sync() { hinge.rotation.z = angle; },
    busy: () => held || angle !== goal || velocity !== 0,
  };
}
