import * as T from 'three';
import { add, block, disc, Kit, Motion, satin } from './kit';
import { housing } from './oblique';
import { profile, lathe } from '../turned';

export function stick(k: Kit) {
  const fire = k.fit.variant === 'fire';
  const [w,h,d] = k.fit.spec!.mm, length = w/h, depth = d/h;
  const plug = (fire?9.5:9.18)/h, body = length-plug;
  const g = k.group;
  const s = fire ? -1 : 1;
  const graphite = satin(fire ? 0x353538 : 0x1c1d1e);
  const shell = fire ? housing(body,1,depth,.14,.061) : housing(1,depth,body,.27,.019).rotateY(-Math.PI/2).rotateX(Math.PI/2);
  add(g,shell,graphite,s*plug/2,.5);
  const tip = new T.Group();
  g.add(tip);
  tip.position.set(-s*body/2,.5,0);
  tip.rotation.y = -s*Math.PI/2;
  add(tip,block(5/h,14/h,plug,.04),satin(0xd2d2d2,.75));
  add(tip,block(4/h,13/h,.012,.02),satin(0x151516),0,0,plug/2);
  add(tip,block(1/h,11/h,.013,.01),satin(0x555454),0,0,plug/2+.001);
  add(g,block(.46,.15,.018,.06),satin(0x09090a),s*.59,.988).rotation.x=-Math.PI/2;
  if (!fire) {
    const key = disc(g,.067,.017,0x292929,.96,.5,-depth/2);
    k.joints.push(new Motion(k.host,key,'Press reset',t=>{key.position.z=-depth/2+.006*t;},30,true));
    disc(g,.062,.007,0xe1e4ee,1.57,.5,depth/2);
  }
  return k.item(.59);
}

export function tag(k: Kit) {
  const [w,,d] = k.fit.spec!.mm;
  const g=k.group, a=d/w;
  const body = lathe(profile([[0,-a/2],[.178,-.121,.04],[.352,-.095,.04],[.444,-.052,.035],[.5,.007,.034],[.5,.064,.02],[.466,.099,.018],[.424,.103,.009],[.404,.081],[0,.08]]));
  add(g,body.rotateX(Math.PI/2),satin(0xf6f7fb),0,.5);
  const cover = lathe(profile([[0,.078],[.405,.078,.005],[.401,.104,.01],[.283,.12,.02],[0,a/2]]));
  const lid=add(g,cover.rotateX(Math.PI/2),satin(0xb5b6ba,.87,.28),0,.5);
  k.joints.push(new Motion(k.host,lid,'Twist cover',t=>{lid.rotation.z=.38*t;lid.position.z=-.006*Math.sin(t*Math.PI);}));
  return k.item(.9);
}

// Switch positions measured in the straight-on manufacturer views.
// The Wave deck also undulates in depth across the home row.
export function board(k: Kit) {
  const g=k.group, wave=k.fit.variant==='wave';
  const [W,H,D]=k.fit.spec!.mm;
  const h=wave?361:266, w=wave?621:624, depth=H/D;
  const polymer=satin(0xe8e8e9), thick=wave?.068:.16;
  const base=housing(w/h,wave?.716:1,thick,wave?.065:.024,.012);
  add(g,base,polymer,0,wave?.642:.5,-thick/2);
  function cap(x:number,y:number,width:number,height:number) {
    const tilt = wave && x<480 ? Math.atan(.00089*(238-x)) : 0;
    const z = wave && x<480 ? .015+.021*Math.cos((x-218)*.024) : 0;
    const key=add(g,block((width-2)/h,(height-2)/h,wave?.068:.1,wave?.013:.009),polymer,(x-w/2)/h,1-y/h,z);
    key.rotation.z=tilt;
    k.joints.push(new Motion(k.host,key,'Press key',t=>{key.position.z=z-(wave?.007:.014)*t;},32,true));
  }
  if (wave) {
    const shape=new T.Shape();
    shape.moveTo(-.849,.287);
    shape.bezierCurveTo(-.849,.08,-.78,.094,-.65,.062);
    shape.bezierCurveTo(-.18,-.035,.23,.012,.715,.117);
    shape.bezierCurveTo(.854,.145,.85,.211,.85,.322);
    shape.bezierCurveTo(.85,.566,-.065,.239,-.66,.38);
    shape.bezierCurveTo(-.8,.414,-.849,.39,-.849,.287);
    const rest=new T.ExtrudeGeometry(shape,{depth:.064,bevelSize:.01,bevelThickness:.013,bevelSegments:5,curveSegments:24});
    add(g,rest,satin(0xcacdd1),0,0,-.055);
    const rows=[[1.48,...Array(12).fill(1),1.9],[...Array(13).fill(1),2.2],[1.64,...Array(12).fill(1),1.54],[1.96,...Array(11).fill(1),2.23],[2.28,...Array(10).fill(1),2.93],[1,1,1.2,1,5.2,1.15,1.1,1.2,1.25,1.1]];
    rows.forEach((row,j)=>{
      let x=14;
      for (const units of row) {
        const b=units*30.25, centre=x+b/2;
        const y=(j===5?204:46+30*j)-.00045*(centre-235)**2;
        if (j===5 && x>390) {
          cap(centre,y-8,b,15);
          cap(centre,y+8,b,15);
        } else cap(centre,y,b,j?30:23);
        x+=b;
      }
    });
    for(let j=0;j<6;j++) for(let i=0;i<4;i++) {
      if(j===5 && i===1 || j===4 && i===3) continue;
      const zero=j===5 && !i, enter=j===5 && i===3;
      cap(497+i*31+(zero?15:0),j?23+j*31-(enter?15:0):25,zero?61:31,enter?60:j?31:24);
    }
  } else {
    const rows=[[1,...Array(12).fill(1),1,1],[...Array(13).fill(1),2],[1.5,...Array(12).fill(1),1.5],[1.75,...Array(11).fill(1),2.25],[2.25,...Array(10).fill(1),1.75,1],[1.25,1.25,1.25,6.25,1,1,1]];
    rows.forEach((row,j)=>{
      let x=13;
      row.forEach((u,i)=>{
        if(!j && [1,5,9,13,14].includes(i))x+=6;
        const b=u*(j?36.85:35);
        cap(x+b/2,35+j*38+(j?4:0),b,37);
        x+=b;
      });
      if(j>0 && j<4)cap(594,39+j*38,38,37);
    });
    for(let i=0;i<3;i++) cap(519+i*38,234,38,37);
    const dial=disc(g,.061,.101,0xa7a7a6,(594-w/2)/h,1-35/h,.017);
    k.joints.push(new Motion(k.host,dial,'Turn dial',t=>{dial.rotation.z=-t*2.1;}));
  }
  for (const side of [-1,1]) for(const y of [.17,.9]) add(g,block(.17,.043,.008,.018),satin(0x87898b),side*(W/D*.5-.17),y,-thick-.003);
  g.scale.z=depth/(thick+.06);
  return k.item(1.04);
}
