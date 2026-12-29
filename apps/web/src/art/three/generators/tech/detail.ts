import * as T from 'three';
import { add, type Kit } from './kit';

// Small lettering on a local tangent plane, parented to the moving part.
// Curved labels use their actual cylinder radius, with +Z facing the reader.
export function inscription(k: Kit, parent: T.Object3D, text: string, color: string, w: number, h: number, radius = 0) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.font = text === 'SONY' ? 'bold 92px Georgia' : text === 'BOSE' ? 'italic 1000 96px Arial' : 'bold 91px Arial';
  ctx.textBaseline = 'middle';
  ctx.scale(378 / ctx.measureText(text).width, 1);
  ctx.fillText(text, 2, 51);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  k.textures.push(map);
  const shape = new T.PlaneGeometry(w, h, radius ? 28 : 1);
  const pos = shape.attributes.position!;
  if (radius) for (let i = 0; i < pos.count; i++) {
    const a = pos.getX(i) / radius;
    pos.setX(i, radius * Math.sin(a));
    pos.setZ(i, radius * (Math.cos(a) - 1));
  }
  const mesh = add(parent, shape, new T.MeshBasicMaterial({ transparent: true, depthWrite: false, map }));
  mesh.name = 'letters';
  return mesh;
}

// Crossing threads in a single repeating diamond. Height also drives the
// bump so the pattern follows the fabric when turned under the lights.
export function weave(k: Kit, color: number, nx: number, ny: number, contrast = .72) {
  const data = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 4096; i++) {
    const x = i % 64 * Math.PI / 64, y = (i >> 6) * Math.PI / 64;
    const thread = Math.max(Math.cos(x + y) ** 6 * (.9 + .1 * Math.sin(x - y)), Math.cos(x - y) ** 6 * (.9 - .1 * Math.sin(x + y)));
    const l = 255 * (1 - contrast + contrast * thread);
    data.set([l, l, l, 255], i * 4);
  }
  const map = new T.DataTexture(data, 64, 64);
  map.repeat.set(nx, ny);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  k.textures.push(map);
  return new T.MeshStandardMaterial({ color, roughness: .86, map, bumpMap: map, bumpScale: .00065, envMapIntensity: .23 });
}
