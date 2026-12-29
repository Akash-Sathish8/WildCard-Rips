import * as THREE from 'three';
import { Assembly, cord, mix, power, rod, skin, tau, V } from './solid';

export function bag(a:Assembly){
  const e=a.item.model.equipment!;
  const [h=1,bx=0,by=0,tx=0,ty=0,r=.1,hx,hy,...legs]=e.dimensions!;
  const start=V(bx*a.width,1-by,0),top=V(tx*a.width,1-ty,.07);
  const axis=top.clone().sub(start);
  const right=V(axis.y,-axis.x,0).normalize(),forward=right.clone().cross(axis).normalize();
  const at=(t:number,x=0,z=0)=>start.clone().addScaledVector(axis,t).addScaledVector(right,x).addScaledVector(forward,z);
  const black=0x171719;
  const edge=(j:number,s:number)=>{
    const sample=(k:number)=>e.sections![Math.min(30,Math.max(0,k))]![s]!/h;
    return .25*(sample(j-1)+2*sample(j)+sample(j+1));
  };
  function ring(t:number,R:number){
    return Array.from({length:40},(_,i)=>{
      const q=tau*i/40,u=Math.sin(q),v=Math.cos(q);
      const pleat=1+.016*Math.sin(q*7+t*11)*Math.sin(t*Math.PI);
      return at(t,u*R*pleat,v*R*pleat);
    });
  }
  const sleeve=Array.from({length:31},(_,j)=>ring(j/30,Math.min(r,edge(j,0),edge(j,1))));
  const lining=[ring(1,.91*r),ring(.91,.87*r),ring(.68,.81*r)];
  a.add(skin(sleeve),'sewn shell',undefined,true);
  a.add(skin([...lining,lining[2]!.map(()=>at(.68))]),'lining',0x101014);
  a.add(skin([sleeve[30]!,lining[0]!]),'gusset',black);
  a.add(rod(at(-.029),at(.037),r*.935,r,40),'sole',black,true);
  a.add(cord(ring(1,r*.95),r*.073,true),'padded cuff',black,true);
  const dividers=e.variant==='cart'?3:1;
  for(let i=0;i<dividers;i++){
    const u=(i-(dividers-1)/2)*.5*r,v=Math.sqrt(r*r-u*u)*.95;
    for(const b of [-1,1]){
      const p=(s:number)=>b<0?at(.987,u,s*v):at(.987,s*v,u);
      a.add(rod(p(-1),p(1),.006),'divider',black);
    }
  }
  function pocket(s:number,lo:number,hi:number){
    const rings=[],zip=[];
    for(let j=lo;j<=hi;j++){
      const t=j/30, f=(j-lo)/(hi-lo);
      const outer=edge(j,s<0?0:1);
      const taper=Math.min(1,Math.pow(Math.max(0,Math.sin(f*Math.PI)),.33)*1.23);
      const center=s*mix(.67*r,outer,.44);
      const span=Math.max(.09*r,outer-Math.abs(center))*taper;
      const points=Array.from({length:28},(_,i)=>{
        const q=tau*i/28;
        return at(t,center+span*power(Math.sin(q),.58),r*(.21+.74*taper*power(Math.cos(q),.65)));
      });
      rings.push(points);
      zip.push(points[s>0?3:25]!);
    }
    a.add(skin(rings),'gusseted pocket',undefined,true);
    a.add(cord(zip,.0036),'zipper tape',black);
    const tab=zip[Math.floor(zip.length*.77)]!;
    a.add(rod(tab,tab.clone().addScaledVector(axis,-.045).addScaledVector(forward,.012),.006,.004),'zip pull',0x555559,false,.33);
  }
  for(const s of [-1,1]){
    if(e.variant==='cart' && s===(a.item.id.includes('dlx')?1:-1)){
      pocket(s,1,13);pocket(s,13,19);pocket(s,19,28);
    }else pocket(s,1,s===-1&&hx?17:28);
  }
  const strap=(points:THREE.Vector3[],width:number)=>{
    const path=new THREE.CatmullRomCurve3(points);
    const rings=path.getPoints(28).map((p,i)=>{
      const t=i/28,dir=path.getTangent(t),side=dir.clone().cross(forward).normalize();
      return Array.from({length:12},(_,j)=>{
        const q=tau*j/12;
        return p.clone().addScaledVector(side,.008*Math.sin(q)).addScaledVector(forward,width*power(Math.cos(q),.42));
      });
    });
    a.add(skin(rings),'webbing',black,true);
  };
  if(e.variant==='cart'||hx)strap([at(.967,-r),at(1.075,-.62*r),at(1.075,.54*r),at(.967,r)],.026);
  const moon=a.item.id.includes('moonlite');
  const high=a.item.id.includes('fuse')||a.item.id.includes('eclipse')||a.item.id.includes('taylormade');
  const offset=moon?.55:high&&ty>.25?.418:.14;
  strap([at(.42,-.86*r,-r*.4),at(.56,-r-offset*.57,-.07),at(.83,-r-offset*.69,-.07),at(.976,-r,-.02)],.033);
  if(hx&&hy){
    const parts:THREE.Mesh[]=[],hinges:{leg:THREE.Mesh;tip:THREE.Mesh;rot:THREE.Quaternion}[]=[];
    for(let j=0;j<2;j++){
      const p=V(hx*a.width,1-hy,j?.065:-.065);
      const q=V(legs[j*2]!*a.width,1-legs[j*2+1]!,j?.32:-.32);
      const side=j?1:-1;
      const length=p.distanceTo(q);
      const stow=axis.clone().normalize().multiplyScalar(-length);
      const rot=new THREE.Quaternion().setFromUnitVectors(q.clone().sub(p).normalize(),stow.normalize());
      const pivot=at(.901,.83*r,side*.05);
      a.add(rod(pivot,p,.014),'hinge',black);
      const leg=a.add(rod(V(0,0,0),q.clone().sub(p),.008,.005),'stand leg',black);
      const tip=a.add(rod(q.clone().lerp(p,.04).sub(p),q.clone().sub(p),.009,.014),'rubber foot',black);
      for(const m of [leg,tip])m.position.copy(p);
      parts.push(leg,tip);hinges.push({leg,tip,rot});
    }
    a.joints.push({parts,set(t){for(const {leg,tip,rot} of hinges){leg.quaternion.identity().slerp(rot,t);tip.quaternion.copy(leg.quaternion);}}});
  }
}
