import * as T from 'three';
import type { TechItem } from '../../../../../scripts/three-fit/schema-tech';
import type { Kit } from './kit';

export async function loadSkin(fit: TechItem) {
  const file = fit.skin!.file;
  if (!/^[a-z0-9-]+\.skin\.webp$/.test(file) || file !== fit.id + '.skin.webp') throw Error('Unexpected tech skin name');
  const image = new Image();
  image.src = new URL(file, new URL('/three-items/' + fit.id + '.json', location.href)).href;
  await image.decode();
  if (image.width !== fit.skin!.width || image.height !== fit.skin!.height) throw Error('Wrong skin size');
  return image;
}

/** Takes the strip under the photo off the skin and keeps it as a texture of its own. */
export function split(k: Kit, image: HTMLImageElement | HTMLCanvasElement, extra: number) {
  const cut = (y: number, h: number) => {
    const c = Object.assign(document.createElement('canvas'), { width: image.width, height: h });
    c.getContext('2d')!.drawImage(image, 0, -y);
    return c;
  };
  const photo = image.height - extra;
  k.extra = new T.CanvasTexture(cut(photo, extra));
  k.extra.colorSpace = T.SRGBColorSpace;
  k.extra.anisotropy = 8;
  k.textures.push(k.extra);
  return cut(0, photo);
}

// Store the nearest surface along each ray. In particular, opening a lid
// or folding an arm must not reveal another copy of the front printing.
function raster(p: Float32Array, index: T.BufferAttribute | null, z: Float32Array, w: number, h: number) {
  for (let i = 0; i < (index?.count ?? p.length / 4); i += 3) {
    const a = 4 * (index?.getX(i) ?? i), b = 4 * (index?.getX(i + 1) ?? i + 1), c = 4 * (index?.getX(i + 2) ?? i + 2);
    const ax = p[a]! * w, ay = p[a+1]! * h, bx = p[b]! * w, by = p[b+1]! * h, cx = p[c]! * w, cy = p[c+1]! * h;
    const det = (bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
    if (Math.abs(det) < 1e-6) continue;
    const high = Math.min(h, Math.ceil(Math.max(ay,by,cy))), end = Math.min(w, Math.ceil(Math.max(ax,bx,cx)));
    for (let y = Math.max(0,Math.floor(Math.min(ay,by,cy))); y < high; y++) {
      for (let x = Math.max(0,Math.floor(Math.min(ax,bx,cx))); x < end; x++) {
        const u = ((x+.5-ax)*(cy-ay)-(y+.5-ay)*(cx-ax))/det;
        const v = ((bx-ax)*(y+.5-ay)-(by-ay)*(x+.5-ax))/det;
        if (u<0 || v<0 || u+v>1) continue;
        const t = y*w+x;
        z[t] = Math.max(z[t]!, p[a+2]!*(1-u-v)+p[b+2]!*u+p[c+2]!*v);
      }
    }
  }
}

// Bake the projection once in the rest pose. Each vertex keeps its own
// coordinates through subsequent articulation and strap deformation.
export function project(k: Kit, image: HTMLImageElement | HTMLCanvasElement) {
  const { fit, group } = k;
  const camera = fit.camera;
  const rotation = new T.Matrix4().makeRotationFromEuler(new T.Euler(...(camera?.angles ?? [0,0,0] as const), 'ZXY'));
  const bounds = new T.Box3(), world = new T.Vector3(), n = new T.Vector3();
  const meshes: T.Mesh[] = [];
  const used = new Set<T.BufferGeometry>();
  group.updateMatrixWorld(true);
  group.traverse(o => {
    if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || o.name === 'letters' || o.userData.unprinted || o.material.transparent) return;
    if (used.has(o.geometry)) o.geometry = o.geometry.clone();
    used.add(o.geometry);
    meshes.push(o);
    const m = rotation.clone().multiply(o.matrixWorld);
    const p = o.geometry.attributes.position!;
    for (let i=0; i<p.count; i++) bounds.expandByPoint(world.fromBufferAttribute(p,i).applyMatrix4(m));
  });
  const centre = bounds.getCenter(new T.Vector3()), height = bounds.max.y-bounds.min.y;
  const eye = centre.z + height * (camera?.distance ?? 72);
  const axis = bounds.min.y + height * (camera?.horizon ?? .5);
  const projected = new T.Box3();
  const data = meshes.map(mesh => {
    const m = rotation.clone().multiply(mesh.matrixWorld), normal = new T.Matrix3().getNormalMatrix(m);
    const p = mesh.geometry.attributes.position!, normals = mesh.geometry.attributes.normal!;
    const a = new Float32Array(p.count*4);
    // Around the upright axis, onto the part the photo shows best.
    const fold = mesh.userData.fold as number | undefined;
    const at0 = new T.Vector3(), turn = new T.Vector3(), up = new T.Vector3(0,1,0);
    for (let i=0; i<p.count; i++) {
      world.fromBufferAttribute(p,i);
      n.fromBufferAttribute(normals,i);
      const zone = mesh.userData.fold2 as [number, number] | undefined;
      if (zone) {
        // Past the clean part of the front, to and fro between two angles that hold no lettering.
        const at = Math.atan2(world.x, world.z), side = Math.abs(at), leg = zone[1] - zone[0];
        if (side > zone[1]) {
          const run = (side - zone[1]) % (2 * leg), to = run < leg ? zone[1] - run : zone[0] + run - leg;
          world.applyAxisAngle(up, Math.sign(at) * to - at);
          n.applyAxisAngle(up, Math.sign(at) * to - at);
        }
        // A little closer together there, so that the edge of the weave stays clear of what the photo shows beyond it.
        world.y = .5 + (world.y - .5) * (1 - (mesh.userData.tuck ?? 0) * T.MathUtils.smoothstep(side, zone[1] - .15, zone[1] + .1));
      }
      if (fold) {
        // To and fro within +-fold on the front, and the same mirrored behind,
        // so the weave keeps its size all round and never jumps.
        const at = Math.atan2(world.x, world.z);
        const near = Math.min(Math.abs(at), Math.PI - Math.abs(at));
        const by = (Math.sign(at) * (near < fold ? near : 2*fold - near) - at) * (1 - T.MathUtils.smoothstep(world.y, .8, .93));
        world.applyAxisAngle(up, by);
        n.applyAxisAngle(up, by);
      }
      turn.copy(n);
      world.applyMatrix4(m);
      const d = eye-world.z;
      world.set((world.x-centre.x)/d,(world.y-axis)/d,(world.z-centre.z)/height);
      // The print is framed by the whole form, not by the folded one.
      if (fold) { const v = at0.fromBufferAttribute(p,i).applyMatrix4(m), far = eye-v.z; projected.expandByPoint(v.set((v.x-centre.x)/far,(v.y-axis)/far,(v.z-centre.z)/height)); }
      else projected.expandByPoint(world);
      n.copy(turn).applyNormalMatrix(normal);
      a.set([world.x,world.y,world.z,n.z-n.x*world.x-n.y*world.y], i*4);
    }
    return a;
  });
  const w = image.width, h = image.height;
  const size = projected.getSize(new T.Vector3());
  // One focal length on both axes, aligned on the projected centre.
  const width = size.y*w/h;
  const depth = new Float32Array(w*h).fill(-10);
  const materials = new Set<T.Material>();
  meshes.forEach((mesh,j) => {
    const a = data[j]!;
    for (let i=0; i<a.length; i+=4) {
      a[i] = .5+(a[i]!-projected.min.x-size.x/2)/width;
      a[i+1] = (a[i+1]!-projected.min.y)/(projected.max.y-projected.min.y);
    }
    raster(a,mesh.geometry.index,depth,w,h);
    // Interpolate homogeneous coordinates even on large planar panels.
    const q = new Float32Array(a.length/4);
    for (let i=0; i<q.length; i++) {
      const distance = (eye-centre.z)/height-a[4*i+2]!;
      q[i]=distance;
      a[4*i]=a[4*i]!*distance;
      a[4*i+1]=a[4*i+1]!*distance;
    }
    mesh.geometry.setAttribute('stock',new T.BufferAttribute(a,4));
    mesh.geometry.setAttribute('stockQ',new T.BufferAttribute(q,1));
    for (const mat of [mesh.material].flat()) materials.add(mat);
  });
  const mask = new T.DataTexture(depth,w,h,T.RedFormat,T.FloatType);
  const texture = new T.Texture(image);
  texture.colorSpace = T.SRGBColorSpace;
  texture.needsUpdate = mask.needsUpdate = true;
  k.textures.push(texture,mask);
  for (const material of materials) {
    const prior = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + ' stock projection' + (fit.skin?.whites ? ' whites' : '') + (material.userData.pale ? ' pale' : '');
    material.onBeforeCompile = (s,r) => {
      prior.call(material,s,r);
      s.uniforms.stockMap = { value: texture };
      s.uniforms.stockDepth = { value: mask };
      s.vertexShader = 'attribute vec4 stock; attribute float stockQ; varying float sourceQ; varying vec4 sourceProj;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nsourceProj=stock; sourceQ=stockQ;');
      s.fragmentShader = 'varying float sourceQ; varying vec4 sourceProj; uniform sampler2D stockMap,stockDepth;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
        vec4 sourcePoint = vec4(sourceProj.xy/sourceQ,sourceProj.zw);
        vec4 ink = texture2D(stockMap, sourcePoint.xy,-.55);
        float dz = texture2D(stockDepth,sourcePoint.xy).r - sourcePoint.z;
        vec2 edgeDistance = min(sourcePoint.xy,1.-sourcePoint.xy);
        float weight = smoothstep(0.,.006,min(edgeDistance.x,edgeDistance.y))*ink.a * smoothstep(.06,.39,sourcePoint.w) * (1.-smoothstep(.003,.012,dz))${material.userData.pale ? ' * smoothstep(.16,.27,max(ink.r,max(ink.g,ink.b)))' : ''};
        // Suppress baked specular peaks. Keep a contribution from the
        // underlying lit material, increasing towards the grazing angles.
        vec3 stockPigment = ink.rgb * (1.015 - .065 * smoothstep(.65,1.,max(ink.r,max(ink.g,ink.b))));
        ${fit.skin?.whites ? `// Undo the shoulder of the neutral tone curve, so that white stays as white as in the photo.
        float crest = max(ink.r,max(ink.g,ink.b));
        stockPigment = ink.rgb * (crest > .76 ? .56 + .0576 / (1. - min(crest,.95)) : crest + .04 * smoothstep(0.,.08,crest)) / max(crest,.001);` : ''}
        outgoingLight = mix(outgoingLight, stockPigment, .94 * weight);
        #include <opaque_fragment>`);
    };
  }
}
