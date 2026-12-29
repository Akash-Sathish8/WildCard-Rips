import * as THREE from 'three';
import type { Shell, TubeItem } from '../../../../../scripts/three-fit/schema-tubes';

const images = new WeakMap<TubeItem, HTMLImageElement>();

/** Resolve the sibling skin against the final JSON URL, including redirects.
 * `decoded`: the item already read from there (catalog.ts), else it is read here. */
export async function loadTube(url: string, decoded?: TubeItem): Promise<TubeItem> {
  const response = decoded ? { url: new URL(url, location.href).href } : await fetch(url, { mode: 'same-origin' });
  if (response instanceof Response && !response.ok) throw Error('Missing tube ' + response.status);
  const item: TubeItem = response instanceof Response ? await response.json() : decoded!;
  if (item.skin) {
    const src = new URL(item.skin.file, response.url);
    if (src.origin !== location.origin || item.skin.file !== item.id + '.skin.webp') throw Error('Invalid tube skin');
    const image = new Image();
    image.src = src.href;
    await image.decode();
    images.set(item, image);
  }
  return item;
}

export function skinTexture(item: TubeItem) {
  const img = images.get(item);
  if (!img) throw Error('Await loadTube before building a skinned tube');
  const texture = new THREE.Texture(img);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Project in part-local coordinates so ink travels with the moving shell.
 * The stored projection is axis, baseline and catalog pixels per model unit. */
export function project(material: THREE.MeshPhysicalMaterial, g: THREE.BufferGeometry,
  part: Shell, k: number, atlas: THREE.Texture, size: NonNullable<TubeItem['skin']>) {
  const [x,y,s] = part.projection!;
  const p = g.attributes.position!, n = g.attributes.normal!;
  const uv = new THREE.BufferAttribute(new Float32Array(3 * p.count), 3);
  for (let i = 0; i < p.count; i++) {
    uv.setXYZ(i, (x + p.getX(i)*s/k)/size.width, (y - p.getY(i)*s/k)/size.height,
      THREE.MathUtils.smoothstep(n.getZ(i), .12, .53));
  }
  g.setAttribute('catalogUV',uv);
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + ' projected';
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material,shader,renderer);
    shader.uniforms.catalogMap = {value:atlas};
    shader.vertexShader = 'attribute vec3 catalogUV; varying vec3 vCatalog;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCatalog=catalogUV;');
    shader.fragmentShader = 'uniform sampler2D catalogMap; varying vec3 vCatalog;\n' +
      shader.fragmentShader.replace('vec3 want = unTone(seenAt.rgb);', `
        vec4 label = texture2D(catalogMap, vCatalog.xy);
        // Retain a contribution from the live material even at face-on incidence.
        seenAt.rgb = mix(seenAt.rgb, label.rgb, .92 * label.a * vCatalog.z);
        vec3 want = unTone(seenAt.rgb);`);
  };
}
