import * as THREE from 'three';
import { Assembly, rod, V } from './solid';
import { shaft } from './club';

export function putter(a:Assembly){
  const e=a.item.model.equipment!,variant=e.variant;
  const [i,x,y,X,Y,dx,dy,tx,ty,px,py,sx,sy,r]=e.dimensions! as [number,number,number,number,number,number,number,number,number,number,number,number,number,number];
  const h=Math.min(260,280/a.width),offset=(280-h*a.width)/2;
  const point=(u:number,v:number,z=0)=>V((u-offset)/h,1-v/h,z);
  // Recover depth from the observed foreshortening. The face width and
  // the runners are perpendicular even in a rolled product shot.
  const u=V((X-x)/h,(y-Y)/h,0),v=V(dx/h,-dy/h,0);
  const dot=u.dot(v);
  const dz=Math.sqrt(Math.abs(dot)*.68);
  u.z=dz?-Math.sign(-dot)*dz:0;
  v.z=dz?-Math.abs(dot)/dz:0;
  const z=V(tx/h,-ty/h,-.155*u.length());
  if(i===6){u.z*=-1;v.z*=-1;z.z*=-1;}
  const o=point(x,y);
  const local=(j:number,k:number,l:number)=>o.clone().addScaledVector(u,j).addScaledVector(v,k).addScaledVector(z,l);
  const basis=new THREE.Matrix4().makeBasis(u,v,z).setPosition(o);
  const reverse=basis.determinant()<0;
  function mount(g:THREE.BufferGeometry,name:string,printed=true,color=a.item.model.back.value){
    g.applyMatrix4(basis);
    if(reverse){
      const index=g.index?.array??Array.from({length:g.attributes.position!.count},(_,i)=>i);
      const out=[];
      for(let j=0;j<index.length;j+=3)out.push(index[j]!,index[j+2]!,index[j+1]!);
      g.setIndex(out);
    }
    return a.add(g,name,color,printed,.48);
  }
  const outline=new THREE.Shape();

  if(variant==='ring'){
    outline.moveTo(.12,0);outline.lineTo(.88,0);outline.quadraticCurveTo(.99,.01,1,.20);
    outline.bezierCurveTo(.47,.255,1,.54,.94,.725);
    outline.bezierCurveTo(.81,1.095,.19,1.095,.06,.725);
    outline.bezierCurveTo(0,.54,.53,.255,0,.20);outline.quadraticCurveTo(0,.02,.12,0);
    const hole=new THREE.Path();hole.absarc(.5,.667,.19,0,Math.PI*2,true);outline.holes.push(hole);
  }else{
    outline.moveTo(.06,0);outline.lineTo(.94,0);outline.quadraticCurveTo(1,0,1,.1);
    const rails=e.sections!.map(([l=0,d=0])=>new THREE.Vector2(l,d));
    const lip=new THREE.Vector2(0,.1);
    for(let k=0;k<rails.length;k++){
      const prev=rails[k-1]??new THREE.Vector2(1,.1),cur=rails[k]!,next=rails[k+1]??lip;
      const round=variant==='round'||variant==='turtle'?.35:.16;
      const left=cur.clone().lerp(prev,round),right=cur.clone().lerp(next,round);
      outline.lineTo(left.x,left.y);
      outline.quadraticCurveTo(cur.x,cur.y,right.x,right.y);
    }
    outline.lineTo(0,.1);outline.quadraticCurveTo(0,0,.06,0);
    if(variant==='window'||variant==='spider'){
      for(const x0 of variant==='window'?[.25]:[.17,.65]){
        const hole=new THREE.Path(),b=variant==='window'?.5:.18;
        hole.moveTo(x0,.38);hole.lineTo(x0,.66);hole.lineTo(x0+b,.66);hole.lineTo(x0+b,.38);hole.closePath();outline.holes.push(hole);
      }
    }
  }
  const g=new THREE.ExtrudeGeometry(outline,{depth:.94,bevelSize:.017,bevelThickness:.03,bevelOffset:-.017,bevelSegments:3}).translate(0,0,.03);
  const p=g.attributes.position!;
  for(let j=0;j<p.count;j++){
    const t=p.getY(j);
    p.setY(j,t+.012*p.getZ(j));
    if(variant!=='blade'&&variant!=='ring'){
      const ramp=THREE.MathUtils.smoothstep(t,.18,.88);
      const center=1-Math.abs(2*p.getX(j)-1);
      p.setZ(j,p.getZ(j)*(1-(.37+.26*center)*ramp));
    }
  }
  g.computeVertexNormals();
  mount(g,'milled head');
  if(variant==='ring'){
    for(const [l,d] of [[.08,.155],[.245,.097],[.345,.316],[.229,.544]] as const){
      for(const side of [l,1-l]){
        a.add(rod(local(side,d,.02),local(side,d,-.032),.043,.042,32),'balance plug',0x96969a,true,.64);
      }
    }
    a.add(rod(local(.5,.045,1.01),local(.5,.384,1.01),.004),'alignment stripe',0xf0f0f0);
  }else{
    const face=new THREE.BoxGeometry(.86,.022,.76).translate(.5,-.002,.5);
    face.rotateX(-.024);
    mount(face,'face insert');
    if(i!==106&&i!==117&&i!==16&&i!==123)for(const s of [.145,.855]){
      const center=local(s,.195,0);
      a.add(rod(center,center.clone().addScaledVector(z,-.045),u.length()*.072,u.length()*.069,32),'sole weight',0x787876,true,.7);
    }
    if(variant==='blade'){
      for(const t of [.09,.91])mount(new THREE.BoxGeometry(.158,.69,.14).translate(t,.596,1.024),'back bumper',false);
    }
    if(i!==6) a.add(rod(local(.5,.04,1.01),local(.5,.24,1.01),.003),'sight line',0xece9dc);
  }
  const radius=r/h;
  const heel=[16,101,106,112,6,7].includes(i);
  const post=local(i===117?.505:heel?.814:.5,.195,i===6?.12:.86);
  const elbow=point(px,py,post.z-.17);
  const direct=[4,104,118].includes(i);
  if(direct)elbow.copy(post).add(V(0,.027,-.09));
  const dir=direct?V(0,0,-1):point(sx,sy,elbow.z+(i===6?.16:-.16)).sub(elbow).normalize();
  if(i===106){
    const base=point(208,166,post.z-.08);
    a.add(rod(post,base,radius*1.44,radius*1.42),'flow neck',undefined,true,.62);
    a.add(rod(base,elbow,radius*1.42,radius*1.19),'neck',undefined,true,.62);
  }else if(i===7){
    const bend=point(175,111,post.z-.09);
    a.add(rod(post,bend,radius),'lower bend',undefined,true,.5);
    a.add(rod(bend,elbow,radius),'upper bend',undefined,true,.5);
  }else if(heel&&i!==6){
    const bend=post.clone().lerp(elbow,.81);
    bend.x=post.x;
    a.add(rod(post,bend,radius*1.37,radius*1.14),'plumber neck',undefined,true,.62);
    a.add(rod(bend,elbow,radius*1.15),'neck offset',undefined,true,.62);
  }else a.add(rod(post,elbow,radius*1.13,radius),'post',undefined,true,.47);
  const joint=elbow.clone().addScaledVector(dir,radius*1.72);
  a.add(rod(elbow.clone().addScaledVector(dir,-radius*.45),joint,radius*1.34),'hosel',undefined,true,.56);
  shaft(a,joint,dir,u.length()*7.55,radius,[3,6,7,16,101,105,106,112,117,132].includes(i));
}
