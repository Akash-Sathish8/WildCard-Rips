import * as THREE from 'three';
import { Assembly, cord, rod, skin, V } from './solid';

export function shaft(a: Assembly, start: THREE.Vector3, direction: THREE.Vector3, length:number, r:number, steel:boolean) {
  const unit=direction.clone().normalize();
  const at=(t:number)=>start.clone().addScaledVector(unit,t*length);
  const matte=0x1a1b20;
  const shaftColor=a.item.id.includes('hibore')?0xd4d5d4:steel?0xc9cbd0:matte;
  a.add(rod(start,at(0.76),r,1.19*r),'shaft',shaftColor,false,steel?0.75:0.26);
  a.add(rod(at(0.755),at(0.77),r*1.22,r*1.56),'grip lip',matte);
  a.add(rod(at(0.769),at(0.998),r*1.56,r*2.01),'rubber grip',0x242428);
  a.add(rod(at(0.995),at(1),r*2.04,r*1.95),'grip cap',matte);
  for (const t of [0.77,0.986]) {
    const radius = r*(t<.8?1.57:2.01);
    a.add(rod(at(t),at(t+.002),radius,radius),'grip trim',0x606167);
  }
  a.root.userData.crop = a.width;
  a.root.userData.clubLength = length + .5;
}

export function club(a:Assembly) {
  const eq=a.item.model.equipment!;
  const [h=1,end=0,bore=0,tip=0,root=0,x=0,slope=0,r=0,hosel=0,loft=0,face=0,screwX,screwY]=eq.dimensions!;
  const driver=eq.variant==='wood', bright=eq.variant==='chrome';
  const metal=bright?0xbcbcc1:0x323337;
  const rows=eq.sections!.map(([y=0,l=0,right=0])=>({v:y/h,l:l/h,b:right/h}));
  // The shaft, ferrule and neck share a single axis through the heel.
  // Resolve its depth component against the angle of the strike plane.
  const angle=loft*Math.PI/180;
  const sweep=driver?0:Math.min(0.5,Math.tan(angle)*0.27);
  const rise=driver?-.34:-Math.tan(angle)*Math.hypot(1,slope);
  const axis=V(slope,-1,rise);
  const at=(t:number)=>V(x+(t-1)*slope,1-t,(t-root)*rise);
  const R=driver?Math.min(.052,hosel):hosel;
  // At each heel-to-toe station the fairway wood has a shallow sole,
  // rolled face, deeper crown and a trailing edge that thins towards the skirt.
  function point(i:number,u:number){
    const {v,l,b}=rows[i]!, span=b-l;
    const arch=Math.sqrt(Math.max(0,Math.sin(Math.PI*v/end)));
    const width=Math.min(1,span/(driver?0.38:0.21));
    const depth=driver?.152*arch*width+.027:Math.min(.078,.061*width+.011);
    const t=Math.PI*2*u;
    let X,Z;
    if(driver){
      const reach=Math.min(face*arch*width*.86,span*.30);
      const roll=Math.min(.016,Math.tan(angle)*depth*.46);
      // The face is a shallow convex arc between rounded shoulders. Join
      // each shoulder tangentially to the crown or sole, then to the skirt.
      if(u<=.25){
        const k=u*4;
        X=b-reach*(1-k)+4*roll*k*(1-k);
        Z=depth*(1-2*k);
      }else{
        const sole=u>.625;
        const t=(sole?1-u:u-.25)/.375;
        const chord=span-(sole?reach:0);
        const f=1-t;
        X=l+chord*f*f*(1+2*t);
        Z=(sole?1:-1)*depth*(f*f*f+3*f*f*t*1.61+3*f*t*t*1.13);
      }
    } else {
      const z=Math.sin(t),s=Math.cos(t);
      X=l+span*(0.5+0.5*s);
      // The face is planar behind a rolled leading edge. The muscle swells
      // towards the sole, blending into the hosel at the heel.
      Z=sweep*(X-at(v).x)+depth*(z<0?Math.max(-0.74,z*3.5):z*(1.4-v/end));
    }
    return V(X,1-v,Z);
  }
  const rings=rows.map((_,i)=>Array.from({length:56},(_,j)=>point(i,j/56)));
  // The perimeter starts on the right and runs towards -Z on the driver.
  if(!driver)for(const ring of rings)ring.reverse();
  const shell=rings.reverse();
  for(const side of [0,1]){
    const edge=shell[side?shell.length-1:0]!;
    const center=edge.reduce((p,q)=>p.add(q),V(0,0,0)).divideScalar(edge.length);
    if(side)shell.push(edge.map(()=>center));else shell.unshift(edge.map(()=>center));
  }
  const head=skin(shell);
  const body=a.add(head,'head',driver?0x15161b:metal,true,.55);
  if(driver){
    // Keep the hitting surface separate from the painted sole. Split at
    // the rolled edges so the face gets a continuous brushed finish.
    const idx=head.index!,plate:number[]=[],painted:number[]=[];
    for(let k=0;k<idx.count;k+=3){
      const columns=[idx.getX(k),idx.getX(k+1),idx.getX(k+2)];
      const list=columns.every(c=>c%56<=14)?plate:painted;
      list.push(...columns);
    }
    head.setIndex(painted.concat(plate));
    head.addGroup(0,painted.length,0);
    head.addGroup(painted.length,plate.length,1);
    const silver=/quantum|elyte|smoke/.test(a.item.id);
    const faceMaterial=new THREE.MeshStandardMaterial({color:silver?0x58585c:0x292931,roughness:.4,metalness:.62,envMapIntensity:.44});
    body.material=[a.paint.material,faceMaterial];
    const ping=a.item.brand?.toLowerCase()==='ping';
    const titleist=a.item.brand==='Titleist';
    const stripes=titleist?5:ping?6:7;
    const trace=(lo:number,hi:number,u:number,gauge:number,color:number)=>{
      const line=rows.flatMap(({v},i)=>v/end>lo && v/end<hi?[point(i,u).add(V(.001,0,0))]:[]);
      if(line.length>=2)a.add(cord(line,gauge),'score line',color,false,.45);
    };
    for(let j=1;j<=stripes;j++){
      const u=j/(4*(stripes+1));
      const trim=Math.abs(.125-u)*.58;
      trace(.105+trim,.372,u,.0014,0x99999d);
      trace(.584,.835-trim,u,.0014,0x99999d);
      if(silver&&j%2===0)trace(.438,.528,u,.0014,0xbbbbbd);
    }
    if(titleist)for(const edge of [.372,.584]){
      const i=rows.findIndex(r=>r.v/end>edge);
      a.add(cord(Array.from({length:10},(_,j)=>point(i,.02+j*.023).add(V(.001,0,0))),.0015),'face rule',0x909093);
    }
    if(ping)for(let j=0;j<6;j++){
      const i=rows.findIndex(s=>s.v/end>.206+j*.092);
      const rib=Array.from({length:8},(_,k)=>point(i+(j<3?1:-1)*Math.floor(k/3),.31+k*.014));
      a.add(cord(rib,.005),'crown rib',0x19191d);
    }
    if(screwX && screwY){
      const i=rows.findIndex(p=>p.v>screwY);
      const ring=shell[shell.length-2-i]!;
      const near=ring.filter(v=>v.z>0).sort((v,z)=>Math.abs(v.x-screwX*a.width)-Math.abs(z.x-screwX*a.width))[0]!;
      const p=V(screwX*a.width,1-screwY,near.z);
      a.add(rod(p.clone().add(V(0,0,-0.048)),p,0.038,0.036,32),'sole port',0x29292d,true,0.6);
      a.add(rod(p,p.clone().add(V(0,0,0.004)),0.016,0.016,6),'hex socket',0x141416,true);
    }
  } else {
    const faceNormal=V(sweep,slope*sweep,-1).normalize();
    for(let j=1;j<16;j++){
      const i=Math.round((rows.length-1)*(0.1+0.05*j));
      const p=point(i,0.58).addScaledVector(faceNormal,0.001);
      const q=point(i,0.92).addScaledVector(faceNormal,0.001);
      a.add(rod(p,q,0.0016,0.0016,6),'milled groove',bright?0x737476:0x111114);
    }
  }
  // Sink the neck into the heel. A diagonal hosel has a wider projected
  // section than its true radius. Anchor it before the first separated row.
  const anchor=at(root);
  if(!driver){
    const heel=rows.find(row=>row.v>=root-.066)!;
    const seat=V(Math.min(anchor.x-R*.35,heel.b-R*.62),1-heel.v,0);
    seat.z=sweep*(seat.x-at(heel.v).x);
    a.add(rod(seat,anchor,R*.86,R,28),'heel blend',metal,true,.65);
  }
  const join=at(bore);
  a.add(rod(anchor.clone().addScaledVector(axis,-.01),join,R*.97,R,32),'hosel',metal,true,.65);
  if(driver) {
    a.add(rod(join,at(tip),R,1.035*r,28),'ferrule',0x141416,true);
  } else {
    const profile=eq.dimensions!.slice(10);
    const side=V(1,slope,0).normalize(),normal=side.clone().cross(axis).normalize();
    const sections=profile.map((rad,j)=>{
      const t=bore+(tip-bore)*j/(profile.length-1);
      const radius=rad/Math.hypot(1,slope);
      return Array.from({length:24},(_,k)=>{
        const theta=k*Math.PI/12;
        return at(t).addScaledVector(side,Math.sin(theta)*radius).addScaledVector(normal,Math.cos(theta)*radius);
      });
    });
    sections.unshift(sections[0]!.map(()=>join));
    sections.push(sections.at(-1)!.map(()=>at(tip)));
    a.add(skin(sections),'ferrule',0x141416,true);
  }
  a.add(rod(at(tip-.009),at(tip-.004),r*1.12,r*1.12),'trim ring',0x85858d,false,.55);
  shaft(a,at(tip),axis,driver?6.35:6.1,r/Math.hypot(1,slope),!driver && !/black-vapor|jet-black/.test(a.item.id));
}
