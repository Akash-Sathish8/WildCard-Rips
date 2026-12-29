import * as THREE from 'three';
import type { Assembly, LegoItem } from '../../../../../scripts/three-fit/schema-lego';
import type { Item, StageHost } from '../../stage';

export async function unpack(item: LegoItem): Promise<Assembly> {
  if (!item.assembly) throw Error("Missing assembly");
  const bytes = Uint8Array.from(atob(item.assembly), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let offset = 0;
  function read() {
    let n = 0;
    for (let bits = 0; bits <= 28 && offset < buf.length; bits += 7) {
      const b = buf[offset++]!;
      n |= (b & 127) << bits;
      if (b < 128) return (n >>> 1) ^ -(n & 1);
    }
    throw Error('Invalid LEGO assembly');
  }
  const length = read();
  const data = JSON.parse(new TextDecoder().decode(buf.subarray(offset,offset+length))) as Assembly;
  offset += length;
  data.parts = [];
  while (offset < buf.length) {
    const vertices: number[] = [];
    const faces: number[] = [];
    for (let n = read(); n > 0; n--) vertices.push(read() + (vertices[vertices.length-3] ?? 0));
    let last = 0;
    for (let n = read(); n > 0; n--) faces.push(faces.length%4 === 3 ? read() : (last += read()));
    data.parts.push([vertices,faces]);
  }
  return data;
}

/** Expand repeated parts once at load, one draw call for each rigid group. */
export function meshes(data: Assembly) {
  const pieces = [new THREE.Vector3(), ...data.axles.map(a => new THREE.Vector3().fromArray(a))];
  const colors = data.palette.map(hex => new THREE.Color(hex));
  return pieces.map((pivot, group) => {
    const list = data.placements.filter(row => row[14] === group);
    const n = list.reduce((sum, row) => sum + data.parts[row[0]!]![1].length / 4, 0);
    const pos = new Float32Array(n * 9);
    const rgb = new Float32Array(n * 9);
    const matrix = new THREE.Matrix4();
    const point = new THREE.Vector3();
    let cursor = 0;
    for (const row of list) {
      const [vertices, faces] = data.parts[row[0]!]!;
      matrix.set(...row.slice(2,14) as [number,number,number,number,number,number,number,number,number,number,number,number],0,0,0,1);
      for (let i = 0; i < faces.length; i += 4) {
        const color = colors[faces[i+3] === -1 ? row[1]! : faces[i+3]!]!;
        for (let j = 0; j < 3; j++) {
          point.fromArray(vertices, faces[i+j]! * 3).multiplyScalar(.25).applyMatrix4(matrix).sub(pivot).toArray(pos,cursor);
          color.toArray(rgb,cursor);
          cursor += 3;
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos,3));
    geometry.setAttribute('color', new THREE.BufferAttribute(rgb,3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors:true, roughness:.43, side:THREE.DoubleSide, metalness:.025,
    }));
    mesh.position.copy(pivot);
    return mesh;
  });
}

export function ldraw(host: StageHost, item: LegoItem, data: Assembly): Item {
  const axleCount = data.axles.length;
  // Preserve whole parts. Gather static placements into height bands for the drop.
  const stationary = data.placements.filter(row=>row[14]===0);
  const ys = stationary.map(row=>row[9]!);
  const low = Math.min(...ys), span = Math.max(...ys)-low || 1;
  const bands = new Map<number,number>();
  for (const row of stationary) {
    const band = Math.floor((row[9]!-low)*8/span);
    if (!band) continue;
    if (!bands.has(band)) bands.set(band,data.axles.push([0,0,0]));
    row[14] = bands.get(band)!;
  }
  const parts = meshes(data);
  const wheels = parts.slice(1,1+axleCount);
  const group = new THREE.Group();
  const assembly = new THREE.Group();
  assembly.add(...parts);
  assembly.rotation.set(item.angles[1], item.angles[0], 0, 'XYZ');
  const bounds = new THREE.Box3().setFromObject(assembly,true);
  const size = bounds.getSize(new THREE.Vector3());
  bounds.getCenter(assembly.position).negate();
  assembly.position.y = -bounds.min.y;
  group.add(assembly);
  group.scale.setScalar(.004);
  let velocity = 0;
  let held = false;
  const roll = (delta: number) => {
    for (const wheel of wheels) wheel.rotation.x += delta;
  };
  return {
    group, name:item.title, frame:{width:size.x*.004,height:size.y*.004},
    grab(hit) {
      if (!wheels.some(part => hit.object === part)) return null;
      held = true;
      let last = 0;
      velocity = 0;
      return {
        move(_ray,dx,dy) {
          const delta = (dy + dx * Math.sin(item.angles[0])) / 38;
          velocity = THREE.MathUtils.clamp((delta-last)*45,-12,12);
          roll(delta-last);
          last = delta;
        },
        end() { held = false; if (host.reduced) velocity = 0; },
      };
    },
    step(dt) {
      if (!held && velocity) {
        roll(velocity*dt);
        velocity *= Math.exp(-5*dt);
        if (Math.abs(velocity)<.01) velocity=0;
      }
    },
    busy:()=> !held && velocity !== 0, sync() {}, nudge() {}, hint:()=>'', actions:()=>[], act() {},
    state:()=>({set:item.set, wheel:wheels[0]?.rotation.x}),
    // Stage.clear owns and disposes the attached geometries and materials.
  };
}
