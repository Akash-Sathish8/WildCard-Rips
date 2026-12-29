import * as T from 'three';
import type { CaseItem } from '../../../../../scripts/three-fit/schema-cases';
import { finish } from './finish';

export async function loadSkin(item: CaseItem, address = '/three-items/' + item.id + '.json') {
  if (!item.skin) return;
  if (item.skin.file !== item.id + '.skin.webp') throw Error('Unexpected case skin');
  const image = new Image();
  image.src = new URL(item.skin.file, new URL(address, location.origin)).href;
  await image.decode();
  return image;
}

// Project in part-local coordinates at the reference angle only. The stored
// transformation stays fixed on each leaf when the user opens the hinge.
export function applySkin(item: CaseItem, image: HTMLImageElement, group: T.Group, lid:T.Group, k:number) {
  const tray=item.tray!, cap=tray.lid;
  const film=new T.Texture(image);
  film.anisotropy=4;
  film.needsUpdate=true;
  const pin=lid.position.z;
  const c=Math.cos(cap.angle), s=Math.sin(cap.angle);
  const origin=lid.position.y-(pin+(tray.hinge?.rise??0)*k)*c;
  const low=origin-cap.h*k*Math.max(c,0);
  const height=Math.max(tray.h*k+2*pin,origin+cap.depth.value*k*s-cap.h*k*Math.min(c,0));
  const width=height*item.width/4000;
  const cut=item.skin?.seam!==undefined ? height*(1-item.skin.seam) : low;
  // A skin of double height: the photo above, below it the tray finished where the lid hid it.
  const under=item.skin?.under;
  const board=new Set(['hinge block','base','tray','powder','pan','catch','catch lip']);
  const cover=new Set(['enamel','lid','tongue']);
  let count=0;
  group.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return;
    if(under && obj.name==='mirror' && obj.material.userData.seen) {
      Object.assign(obj.material.userData.seen,{stock:{value:film},frame:{value:new T.Vector3(width,height,(item.skin?.shift??0)*width)}});
      count++;
      obj.material.addEventListener('dispose',()=>{if(--count===0)film.dispose()});
    }
    const inner=c<0 && !tray.lining && obj.name==='mirror';
    const moving=inner || cover.has(obj.name);
    if(!moving&&!board.has(obj.name))return;
    if(moving && (tray.clear || (c<0 && obj.name==='enamel')))return;
    const old=obj.material;
    const mat=finish(moving ? obj.name==='enamel'||inner?cap.face:cap.edge : tray.shell,.08);
    if(old.isShaderMaterial && !moving) {
      mat.dispose();
      obj.material=old;
    } else {
      if(obj.name!=='lid' && obj.name!=='pan')old.dispose();
      obj.material=mat;
    }
    const m:T.ShaderMaterial=obj.material;
    count++;
    m.addEventListener('dispose',()=>{if(--count===0)film.dispose()});
    Object.assign(m.uniforms,{
      stock:{value:film}, frame:{value:new T.Vector4(width,height,moving?cap.offset*k:0,moving?origin:0)},
      angle:{value:new T.Vector4(moving?c:1,moving?s:0,tray.clear?height:cut,cap.r*k)},
      limits:{value:new T.Vector4(cap.w*k/2,Math.abs(c),cap.offset*k,(item.skin?.shift??0)*width)}
    });
    if (m.vertexShader.includes('varying vec3 localNormal')) return;
    m.vertexShader='varying vec3 localNormal;\n'+m.vertexShader.replace('point=position;', 'point=position;localNormal=normal;');
    m.fragmentShader='varying vec3 localNormal; uniform sampler2D stock; uniform vec4 frame,angle,limits;\n'+m.fragmentShader.replace('gl_FragColor=',`
      vec2 xy=vec2(point.x,dot(point.yz,angle.xy))+frame.zw;
      vec2 uvStock=(xy+vec2(frame.x*.5+limits.w,0.))/frame.xy;
      ${under ? `uvStock.y=${moving ? `.5+.5*clamp(uvStock.y,${obj.name==='tongue' ? '.002' : (1-under).toFixed(4)},1.)` : '.5*clamp(uvStock.y,0.,.998)'};` : ''}
      vec4 dye=texture2D(stock,uvStock);
      float facing=dot(normalize(localNormal),vec3(0.,-angle.y,angle.x));
      float weight=smoothstep(.075,.28,facing)*smoothstep(.24,.87,dye.a);
      ${moving || under || obj.name==='hinge block' ? '' : `
        float dx=max(0.,abs(xy.x-limits.z)-limits.x+angle.w);
        float arc=angle.w-sqrt(max(0.,angle.w*angle.w-dx*dx));
        weight*=1.-smoothstep(angle.z+arc*limits.y-.002,angle.z+arc*limits.y+.001,xy.y);`}
      vec3 pigment=mix(dye.rgb,c,.055);
      float key=.055*v.y-.05*v.x-.21*(1.-abs(v.z));
      vec3 lit=pigment*(1.+key)+.036*lamp*lamp;
      c=mix(c*l+s,lit,weight);
      l=1.;s=0.;
      gl_FragColor=`);
  });
}
