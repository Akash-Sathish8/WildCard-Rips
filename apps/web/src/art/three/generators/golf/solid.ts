import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Item, StageHost } from '../../stage';
import { finish, type Fitted } from './finish';

export type Point = [number, number, number];
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const tau = Math.PI * 2;
export const power = (x: number, n: number) => Math.sign(x) * Math.abs(x) ** n;
export const mix = THREE.MathUtils.lerp;

/** Knit equal-size rings. Adjacent rings run up, winding from +Z towards +X. */
export function skin(rings: THREE.Vector3[][]) {
  const g = new THREE.BufferGeometry().setFromPoints(rings.flat());
  const indices = [], n = rings[0]!.length;
  for (let j = 1; j < rings.length; j++) for (let i = 0; i < n; i++) {
    const a = (j - 1) * n + i, b = (j - 1) * n + (i + 1) % n;
    indices.push(a, b, a + n, b, b + n, a + n);
  }
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function rod(a: THREE.Vector3, b: THREE.Vector3, bottom: number, top = bottom, sides = 20) {
  const axis = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(top, bottom, axis.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), axis.normalize()));
  return g.translate(...a.clone().lerp(b, 0.5).toArray());
}

export function cord(points: THREE.Vector3[], radius: number, closed = false) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), Math.max(12, points.length * 3), radius, 7, closed);
}

export function block(x: number, y: number, z: number, w: number, h: number, d: number, r = 0.006) {
  return new RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z);
}

export type Motion = {
  parts: THREE.Mesh[];
  set(t: number): void;
  press?: boolean;
};

/** Work at unit height in the reference pose. Bake the vector UVs once, before any joints move. */
export class Assembly {
  root = new THREE.Group();
  width: number;
  paint;
  joints: Motion[] = [];
  finishes = new Map<string, THREE.MeshStandardMaterial>();

  constructor(public item: Fitted) {
    const [x, y, r, b] = item.view.box;
    this.width = (r - x) / (b - y);
    this.paint = finish(item);
  }

  add(g: THREE.BufferGeometry, name: string, color: string | number = this.item.model.back.value, print = false, metal = 0): THREE.Mesh {
    const key = color + '/' + metal;
    let mat = this.finishes.get(key);
    if (!mat && !print) {
      mat = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: 0.64 - metal * 0.4 });
      this.finishes.set(key, mat);
    }
    if (print) {
      const p = g.attributes.position!;
      const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / this.width, 1 - p.getY(i));
      g.setAttribute('seen', uv);
      g.clearGroups();
    } else g.clearGroups();
    const mesh = new THREE.Mesh(g, print ? this.paint.material : mat!);
    mesh.name = name;
    this.root.add(mesh);
    return mesh;
  }

  build(host: StageHost): Item {
    const { root, item, joints } = this;
    const group = new THREE.Group().add(root);
    const bounds = new THREE.Box3().setFromObject(root, true);
    const center = bounds.getCenter(V(0, 0, 0));
    const size = bounds.getSize(V(0, 0, 0));
    const scale = item.model.heightCm.value / 10 / (root.userData.clubLength ?? size.y);
    root.position.set(-center.x, -bounds.min.y, -center.z);
    group.scale.setScalar(scale);
    const springs = joints.map(j => ({ ...j, t: 0, target: 0, v: 0 }));
    return {
      name: item.model.shape, group,
      frame: { width: Math.hypot(size.x, size.z) * scale, height: size.y * scale },
      small: springs.flatMap(s => s.parts),
      grab(hit) {
        const s = springs.find(j => j.parts.includes(hit.object as THREE.Mesh));
        if (!s) return null;
        const aim = (t: number) => {
          s.target = t;
          if (host.reduced) { s.t = t; s.v = 0; }
          host.changed();
        };
        const start = s.target;
        if (s.press) aim(1);
        return {
          move(_, dx, dy) { if (!s.press) aim(THREE.MathUtils.clamp(start + (dx - dy) / 120, 0, 1)); },
          end(tap) {
            aim(s.press ? 0 : tap ? 1 - start : Number(s.target > 0.5));
            if (s.press && tap && !host.reduced && s.t < 0.3) s.v = 45;
          }
        };
      },
      step(dt) {
        for (const s of springs) {
          const k = s.press ? 42 : 16;
          s.v += ((s.target - s.t) * k * k - 1.96 * k * s.v) * dt;
          s.t = THREE.MathUtils.clamp(s.t + s.v * dt, 0, 1);
          if (Math.abs(s.t - s.target) < 0.0005 && Math.abs(s.v) < 0.004) { s.t = s.target; s.v = 0; }
        }
      },
      sync() { for (const s of springs) s.set(s.t); },
      busy: () => springs.some(s => s.t !== s.target || s.v !== 0),
      nudge() {}, hint: () => '', actions: () => [], act() {},
      state: () => ({ joints: springs.map(s => s.t) }), dispose: this.paint.dispose
    };
  }
}

// Register soft exterior contours against the measured supports. The displacements
// taper to zero in the core. Rigid objectives only share the global pose correction.
export function fitGrip(a:Assembly){
  const radii=a.item.model.equipment!.radii!;
  const box=new THREE.Box3().setFromObject(a.root,true);
  const size=box.getSize(V(0,0,0));
  const meshes=a.root.children as THREE.Mesh[];
  const n=radii.length,outer=new Float32Array(n);
  const index=(x:number,y:number)=>n*(1+Math.atan2(y,x)/tau)%n;
  for(const mesh of meshes){
    const g=mesh.geometry;
    g.translate(...box.min.clone().multiply(V(-1,-1,0)).toArray());
    g.scale(a.width/size.x,1/size.y,1);
    const p=g.attributes.position!;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i)-a.width/2,y=p.getY(i)-.5,j=Math.round(index(x,y))%n;
      outer[j]=Math.max(outer[j]!,Math.hypot(x,y));
    }
  }
  const delta=radii.map((v,i)=>outer[i]?THREE.MathUtils.clamp(v/1000-outer[i]!,-.088,.088):0);
  const at=(j:number)=>delta[(j+n)%n]!;
  for(const mesh of meshes){
    const g=mesh.geometry,p=g.attributes.position!,uv=g.attributes.seen;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i)-a.width/2,y=p.getY(i)-.5,d=Math.hypot(x,y);
      const j=Math.round(index(x,y))%n;
      if(mesh.name==='contoured rubber housing'||mesh.name==='key'){
        const shift=(mesh.name==="key"?1:THREE.MathUtils.smoothstep(i,100,400)*THREE.MathUtils.smoothstep(p.count-i,100,400))*(at(j-1)+at(j)*2+at(j+1))*.25*THREE.MathUtils.smoothstep(d/radii[j]!*1000,.68,.97);
        const f=shift/Math.max(d,.01);
        p.setXY(i,p.getX(i)+x*f,p.getY(i)+y*f);
      }
      uv?.setXY(i,p.getX(i)/a.width,1-p.getY(i));
    }
    if(mesh.name==='contoured rubber housing')g.computeVertexNormals();
  }
}
