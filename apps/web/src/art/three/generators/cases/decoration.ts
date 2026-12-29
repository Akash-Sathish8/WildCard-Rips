import * as T from 'three';
import type { Design } from '../../../../../scripts/three-fit/schema-cases';
import { printPath } from '../printPath';
import { finish } from './finish';

// Draw once on construction. The same mapping follows the moulding through
// hinge travel. Pigments, foil, cursive and punched counters are vector data.
export function draw(ctx: CanvasRenderingContext2D, design: Design) {
  const {size:[w,h], ground, across, marks} = design;
  if (ground?.length) {
    const gradient = ctx.createLinearGradient(0,0,across ? w : 0,across ? 0 : h);
    ground.forEach((color,i)=>gradient.addColorStop(i/Math.max(1,ground.length-1),color));
    ctx.fillStyle=gradient;
    ctx.fillRect(0,0,w,h);
  }
  ctx.lineJoin='round';
  ctx.lineCap='round';
  for (const mark of marks) {
    ctx.strokeStyle=ctx.fillStyle=mark[0];
    if (mark.length === 2 || mark.length === 3) {
      const path=new Path2D(printPath(mark[1]));
      if (mark[2]) {
        ctx.lineWidth=mark[2];
        ctx.stroke(path);
      } else ctx.fill(path,'evenodd');
    } else {
      const [,word,x,y,width,height,font]=mark as [string,string,number,number,number,number,string?];
      ctx.save();
      ctx.font=(font ?? '100px Arial').replace('@','100px');
      const box=ctx.measureText(word);
      ctx.translate(x,y);
      ctx.scale(width/box.width,height/(box.actualBoundingBoxAscent+box.actualBoundingBoxDescent || 72));
      ctx.fillText(word,0,box.actualBoundingBoxAscent);
      ctx.restore();
    }
  }
}

export function decorate(mat:T.ShaderMaterial, design:Design | undefined | null,
  x:number,y:number,w:number,h:number, taper=0, transparent=false,
  painter?: (ctx: CanvasRenderingContext2D)=>void, plane: 'face' | 'back' | 'edge' = 'face') {
  if (!design || typeof document==='undefined') return mat;
  const canvas=document.createElement('canvas');
  const resolution=painter ? 1536 : w<.4 ? 384 : 1024;
  canvas.width=Math.round(resolution*Math.min(1,w/h));
  canvas.height=Math.round(resolution*Math.min(1,h/w));
  const ctx=canvas.getContext('2d')!;
  ctx.scale(canvas.width/design.size[0],canvas.height/design.size[1]);
  if (plane==='back') {
    ctx.translate(0,design.size[1]);
    ctx.scale(1,-1);
  }
  draw(ctx,design);
  painter?.(ctx);
  const film=new T.CanvasTexture(canvas);
  film.anisotropy=4;
  mat.addEventListener('dispose',()=>film.dispose());
  Object.assign(mat.uniforms,{
    film:{value:film}, dimensions:{value:new T.Vector4(x,y,w,h)}, taper:{value:taper/w}
  });
  mat.transparent=transparent;
  mat.depthWrite=!transparent;
  mat.fragmentShader='uniform sampler2D film; uniform vec4 dimensions; uniform float taper;\n'+mat.fragmentShader
    .replace('float band=',`
      vec2 st=(${plane==='edge'?'point.xz':'point.xy'}-dimensions.xy)/dimensions.zw+.5;
      st.x=.5+(st.x-.5)/(1.-2.*taper*st.y);
      vec4 ink=texture2D(film,st);
      c=mix(c,ink.rgb,ink.a);
      float band=`)
    .replace('gl_FragColor=',`
      ${design.effect==='satin' ? 'l+=.042*sin(1200.*st.y)+.033*sin(1542.*st.y);' : ''}
      ${design.effect==='linen' ? 'l+=.016*cos(950.*st.y)*cos(1880.*st.x);' : ''}
      ${design.effect==='glitter' ? `
        vec2 cell=floor(point.xy*670.);
        float salt=fract(52.982*fract(dot(cell,vec2(.06711056,.00583715))));
        l+=.37*(salt-.5);
        s+=.32*step(.91,salt)*pow(abs(cos(salt*48.+v.x*6.)),8.);` : ''}
      gl_FragColor=`);
  if (transparent) mat.fragmentShader=mat.fragmentShader.replace('clamp(c*l+s,0.,1.),1.', 'clamp(c*l+s,0.,1.),.055+.945*ink.a');
  return mat;
}

export function acrylic() {
  const mat=finish('#fffaff',.16);
  mat.transparent=true;
  mat.depthWrite=false;
  mat.fragmentShader=mat.fragmentShader.replace('clamp(c*l+s,0.,1.),1.', 'clamp(c*l+s,0.,1.),.02+.57*rim');
  return mat;
}
