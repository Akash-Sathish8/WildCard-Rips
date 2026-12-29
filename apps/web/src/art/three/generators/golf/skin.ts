import * as THREE from 'three';
import type { GolfItem } from '../../../../../scripts/three-fit/schema-golf';
import { paint } from '../seen';
import { meshes, readMesh } from './mesh';
import type { Fitted } from './finish';
import { kitOf } from './kit';

const images = new WeakMap<GolfItem['skin'] & object, HTMLImageElement>();
/** The packed bodies of a kit's mesh pieces, beside the picture they wear. */
const bodies = new WeakMap<GolfItem['skin'] & object, ArrayBuffer>();

/** `decoded`: the item already read from that path (catalog.ts), else it is read here. */
export async function loadGolfItem(path: string, decoded?: GolfItem): Promise<GolfItem> {
  const res = decoded ? { url: new URL(path, location.href).href } : await fetch(path, { mode: 'same-origin' });
  if (res instanceof Response && !res.ok) throw Error(path);
  const item: GolfItem = res instanceof Response ? await res.json() : decoded!;
  const skin = item.skin;
  if (skin) {
    if (!/^(?:golf|wallets)-[a-z0-9-]+$/.test(item.id) || skin.file !== item.id + '.skin.webp') throw Error('Bad golf skin path');
    const image = new Image();
    image.src = new URL(skin.file, res.url).href;
    await image.decode();
    if (image.naturalWidth !== skin.width || image.naturalHeight !== skin.height) throw Error(skin.file);
    images.set(skin, image);
    const mesh = item.model?.mesh;
    if (mesh) {
      if (mesh.file !== item.id + '.mesh.bin') throw Error('Bad golf mesh path');
      const data = await fetch(new URL(mesh.file, res.url), { mode: 'same-origin' });
      if (!data.ok) throw Error(mesh.file);
      meshes.set(item.id, readMesh(await data.arrayBuffer(), image));
    }
    const pack = kitOf(item)?.file;
    if (pack) {
      if (pack !== item.id + '.mesh.bin') throw Error('Bad golf mesh path');
      const data = await fetch(new URL(pack, res.url), { mode: 'same-origin' });
      if (!data.ok) throw Error(pack);
      bodies.set(skin, await data.arrayBuffer());
    }
  }
  return item;
}

export const skinBodies = (skin: NonNullable<GolfItem['skin']>) => bodies.get(skin);
export const skinImage = (skin: NonNullable<GolfItem['skin']>) => images.get(skin);

export function skinFinish(item:Fitted) {
  const skin=item.skin!;
  const image=images.get(skin);
  if (!image && typeof window !== 'undefined') throw Error('Await loadGolfItem before showing '+item.id);
  const canvas=Object.assign(document.createElement('canvas'),{width:skin.width,height:skin.height});
  if(image)canvas.getContext('2d')!.drawImage(image,0,0);
  const seen=new THREE.CanvasTexture(canvas);
  seen.flipY=false;
  seen.premultiplyAlpha=true;
  seen.anisotropy=4;
  const material=paint(new THREE.MeshPhysicalMaterial({roughness:0.47,specularIntensity:0.12,envMapIntensity:0.4}),{seen,glow:0.73,lit:0.85,shine:0.001});
  const compile=material.onBeforeCompile;
  const unfolded=skin.projection==='unfolded', rear=!!skin.rear;
  const [left,top,right,bottom]=item.view.box, tall=item.model.heightCm.value/10;
  material.onBeforeCompile=(s,r)=>{
    compile.call(material,s,r);
    s.uniforms.shell={value:new THREE.Color(item.model.back.value)};
    s.vertexShader='varying float facing;\n'+s.vertexShader.replace('vSeen = seen;', 'vSeen = seen; facing = '+(unfolded?'1.0':'normal.z')+';');
    s.fragmentShader='uniform vec3 shell; varying float facing;\n'+s.fragmentShader.replace('vec3 want = unTone(seenAt.rgb);',`
      float border = min(min(vSeen.x,vSeen.y),min(1.-vSeen.x,1.-vSeen.y));
      float coverage = smoothstep(0.03,0.38,facing)*smoothstep(-0.001,0.003,border)*seenAt.a;
      vec3 toned = mix(seenAt.rgb, vec3(0.12), 0.006);
      vec3 want = mix(shell, unTone(toned), coverage);
      seenAt.a = 1.0;`);
    // rear: the picture's lower half is the back; the walls between wear its middle, turned the corner, so cloth and bands run right round.
    if(rear){
      s.uniforms.size={value:new THREE.Vector2(tall*(right-left)/(bottom-top),tall)};
      s.uniforms.wall={value:new THREE.Color(skin.wall??'#000')};
      s.uniforms.walled={value:skin.wall?1:0};
      s.vertexShader='varying vec3 vSpot, vNorm;\n'+s.vertexShader.replace('vSeen = seen;','vSeen = seen; vSpot = position; vNorm = normal;');
      s.fragmentShader='varying vec3 vSpot, vNorm; uniform vec2 size; uniform vec3 wall; uniform float walled;\n'+s.fragmentShader
        .replace('vec4 seenAt = texture2D(seenMap, vec2(seenAcross(seenN, seenHow.w), vSeen.y))','vec4 seenAt = texture2D(seenMap, vec2(vSeen.x, min(vSeen.y, 0.997) * 0.5))')
        .replace('vec3 want = mix(shell, unTone(toned), coverage);',`
      float high = clamp(1.0 - vSpot.y / size.y, 0.003, 0.997) * 0.5 + 0.5;
      vec3 flank = walled > 0.5 ? sRGBTransferOETF(vec4(wall, 1.0)).rgb : texture2D(seenMap, vec2(0.5 + clamp(vSpot.z / size.x, -0.45, 0.45), high)).rgb;
      vec3 behind = texture2D(seenMap, vec2(clamp(0.5 + vSpot.x / size.x, 0.004, 0.996), high)).rgb;
      vec3 rest = mix(flank, behind, smoothstep(0.35, 0.8, -vNorm.z));
      vec3 want = mix(unTone(sRGBTransferEOTF(vec4(rest, 1.0)).rgb), unTone(toned), smoothstep(0.2, 0.6, facing));`);
    }
  };
  material.customProgramCacheKey=()=> 'golf-skin-'+unfolded+(rear?'-rear':'');
  return {material,seen,dispose:()=>seen.dispose()};
}
