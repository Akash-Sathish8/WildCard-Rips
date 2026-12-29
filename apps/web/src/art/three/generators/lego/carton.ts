import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LegoItem } from '../../../../../scripts/three-fit/schema-lego';
import { disposeObject } from '../../dispose';

type Paint = [string, number, number, number, number, string?];
const ink = '#132539', paper = '#f7f5ee', gold = '#ffbf36', mist = '#acbfcc';

/** Print commands in texture pixels. The proof sheets consume the same layout. */
export function artwork(item: LegoItem, aspect: number, photoAspect: number, panel: 'front'|'back'|'spine') {
  const max = panel === 'front' ? 1024 : 640;
  const w = Math.round(max * Math.min(1,aspect)), h = Math.round(max / Math.max(1,aspect));
  const ops: Paint[] = [[ink,0,0,w,h]];
  const unit = Math.min(w,h);
  const pad = unit*.049;
  const title = item.title.replace(/^LEGO /,'');
  const number = String(item.set);
  const facts = [item.box.age, item.box.pieces && item.box.pieces.toLocaleString('en-US')+' PCS'].filter(Boolean).join('    /    ');
  function print(color:string, x:number, y:number, width:number, size:number, label:string) {
    if (label) ops.push([color,x,y,width,size,label]);
  }
  function mark(x:number,y:number,s:number) {
    ops.push([gold,x,y,s*1.7,s], [gold,x+s*.2,y-s*.22,s*.5,s*.24], [gold,x+s,y-s*.22,s*.5,s*.24]);
  }
  if (panel === 'spine') {
    ops.push([gold,0,0,w*.035,h]);
    print(gold,w*.05,h*.5,w*.2,h*.39,number);
    print(paper,w*.29,h*.5,w*.66,h*.28,title);
  } else {
    const band = unit*.141;
    mark(pad,band*.35,unit*.049);
    print(gold,pad+unit*.107,band*.51,w*.32,unit*.068,number);
    const statsWidth = Math.min(w*.49, facts.length*unit*.031);
    print(paper,w-pad-statsWidth,band*.51,statsWidth,unit*.047,facts);
    const front = panel === 'front';
    const area = w-2*pad;
    const words = title.split(' ');
    const wrap = title.length*unit*.037 > area && words.length>1;
    let best = 1;
    for (let i=2;i<words.length;i++) {
      const balance = (j:number) => Math.abs(words.slice(0,j).join(' ').length-title.length/2);
      if (balance(i)<balance(best)) best=i;
    }
    const lines = wrap ? [words.slice(0,best).join(' '),words.slice(best).join(' ')] : [title];
    const size = unit*(wrap?.057:.067);
    const base = front ? h-pad-size*lines.length*1.17 : h*.39;
    ops.push([front?paper:'#223b52',0,band,w,base-band-pad*.68]);
    if (front) {
      const width = Math.min(area,(base-band-pad*1.7)*photoAspect);
      const height = width/photoAspect;
      ops.push(['photo',(w-width)/2,(base+band-pad*.68-height)/2,width,height]);
    } else {
      for (let j=0;j<9;j++) mark(pad+j*area/9,band+(base-band)*.34,area/22);
      print(mist,pad,h*.85,area,unit*.032,'LEGO   /   SET '+number);
      ops.push([gold,pad,h*.9,area,unit*.008]);
    }
    lines.forEach((line,i)=>print(paper,pad,base+size*(i+.64)*1.17,area,size,line));
  }
  return {w,h,ops};
}

function texture(layout: ReturnType<typeof artwork>, photo: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width=layout.w;
  canvas.height=layout.h;
  const ctx=canvas.getContext('2d')!;
  for (const [color,x,y,w,h,text] of layout.ops) {
    if (color==='photo') ctx.drawImage(photo,x,y,w,h);
    else {
      ctx.fillStyle=color;
      if (text) {
        ctx.textBaseline='middle';
        ctx.font='bold '+h+'px Arial, sans-serif';
        const measured = ctx.measureText(text).width;
        if (measured>w) ctx.font='bold '+(h*w/measured)+'px Arial, sans-serif';
        ctx.fillText(text,x,y);
      } else ctx.fillRect(x,y,w,h);
    }
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  return map;
}

/** A die-cut sleeve closed by two pairs of dust flaps and overlapping glued ends. */
export function carton(item:LegoItem, photo:HTMLImageElement) {
  const [w,h,d]=item.box.mm.map(n=>n/100) as [number,number,number];
  const t=.006;
  const group=new T.Group();
  group.name='sealed carton';
  const stock: T.BoxGeometry[]=[];
  const tape: T.BoxGeometry[]=[];
  function card(x:number,y:number,z:number,a:number,b:number,c:number,color:number,seal=false) {
    const geo=new T.BoxGeometry(a,b,c).translate(x,y,z);
    const tint=new T.Color(color);
    const colors=new Float32Array(geo.attributes.position!.count*3);
    for(let i=0;i<colors.length;i+=3)tint.toArray(colors,i);
    geo.setAttribute('color',new T.BufferAttribute(colors,3));
    (seal?tape:stock).push(geo);
  }
  const maps:T.Texture[]=[];
  function print(panel:'front'|'back'|'spine',a:number,b:number,x:number,y:number,z:number,angle:number) {
    const map=texture(artwork(item,a/b,photo.width/photo.height,panel),photo);
    maps.push(map);
    const face=new T.Mesh(new T.PlaneGeometry(a,b),new T.MeshStandardMaterial({map,roughness:.61}));
    face.position.set(x,y,z);
    face.rotation.y=angle;
    if(panel==='spine')face.rotateZ(Math.PI/2);
    group.add(face);
  }
  for (const sign of [-1,1]) {
    const x=sign*(w-t)/2;
    card(0,h/2,sign*(d-t)/2,w-2*t,h,t,0xb99b74);
    card(0,sign>0?h-t/2:t/2,0,w-2*t,t,d-2*t,0x142638);
    for(const y of [d*.23,h-d*.23])card(x-2*sign*t,y,0,t,d*.46,d-2*t,0xb99b74);
    card(x-sign*t,h/2,-d*.2,t,h-2*t,d*.58,0x0b1926);
    card(x,h/2,d*.07,t,h-2*t,d*.86,0x132539);
    card(x,h/2,-d*.358,t,h-2*t,t,0xb99b74);
    print(sign>0?'front':'back',w-2*t,h,0,h/2,sign*(d/2+.0005),sign>0?0:Math.PI);
    print('spine',h-2*t,d*.84,sign*(w/2+.0005),h/2,d*.07,sign*Math.PI/2);
    for(const y of [.17*h,.83*h]){
      const b=Math.min(.16,h*.095);
      card(sign*(w/2+.0015),y,-d*.36,.002,b,Math.min(.2,d*.26),0x8294a1,true);
      card(sign*(w/2+.003),y,-d*.36,.001,b*.65,.011,0xe1e4df,true);
    }
  }
  for(const batch of [stock,tape]){
    const material=new T.MeshStandardMaterial({vertexColors:true,roughness:batch===tape?.17:.75});
    group.add(new T.Mesh(mergeGeometries(batch),material));
    batch.forEach(g=>g.dispose());
  }
  return { group, dispose: () => { maps.forEach(map => map.dispose()); disposeObject(group); } };
}
