import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LegoItem } from '../../../../../scripts/three-fit/schema-lego';
import type { Item } from '../../stage';

/** Project onto the resting geometry. Keep registration as the player turns it.
 * Only use with individually reviewed, geometry-only, rigid GLBs.
 */
export async function shape(url:string, spec:NonNullable<LegoItem['shape']>, image:HTMLImageElement):Promise<Item> {
  const {scene}=await new GLTFLoader().loadAsync(url);
  const group=new T.Group();
  scene.rotation.set(...spec.angles);
  scene.updateMatrixWorld(true);
  const bounds=new T.Box3().setFromObject(scene,true);
  const center=bounds.getCenter(new T.Vector3());
  const size=bounds.getSize(new T.Vector3());
  const ratio=image.width/image.height;
  const width=Math.max(size.x,size.y*ratio);
  const height=width/ratio;
  const map=new T.Texture(image);
  map.colorSpace=T.SRGBColorSpace;
  map.needsUpdate=true;
  scene.traverse(o=>{
    if (!(o instanceof T.Mesh))return;
    const g=o.geometry.clone().applyMatrix4(o.matrixWorld);
    o.geometry.dispose();
    for(const m of [o.material].flat())m.dispose();
    g.translate(-center.x,-bounds.min.y,-center.z);
    g.computeVertexNormals();
    const positions=g.getAttribute('position');
    const uv=new Float32Array(positions.count*2);
    for(let i=0;i<positions.count;i++){
      uv[i*2]=.5+positions.getX(i)/width;
      uv[i*2+1]=.5+(positions.getY(i)-size.y*.5)/height;
    }
    g.setAttribute('uv',new T.BufferAttribute(uv,2));
    const mat=new T.MeshStandardMaterial({color:spec.color,roughness:.48,map,bumpMap:map,bumpScale:.0015*height});
    mat.onBeforeCompile=shader=>{
      shader.vertexShader='varying float facing;\n'+shader.vertexShader.replace('#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\n facing = smoothstep(.18,.65,normal.z);');
      shader.fragmentShader='varying float facing;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        vec4 printInk = texture2D(map, vMapUv);
        vec3 printColor = mix(printInk.rgb, vec3(.45), .035);
        diffuseColor.rgb = mix(diffuseColor.rgb, printColor, facing * printInk.a);
      `).replace('#include <normal_fragment_maps>',`
        vec3 baseNormal = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(baseNormal,normal,facing * printInk.a));
      `);
    };
    group.add(new T.Mesh(g,mat));
  });
  if (!group.children.length) {map.dispose();throw Error('Empty LEGO mesh');}
  return {
    group,name:'LEGO',frame:{width:size.x,height:size.y},busy:()=>false,grab:()=>null,
    sync(){},step(){},nudge(){},hint:()=>'',actions:()=>[],act(){},state:()=>({}),dispose:()=>map.dispose(),
  };
}
