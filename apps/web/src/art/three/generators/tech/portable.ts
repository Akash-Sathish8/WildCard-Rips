import * as T from 'three';
import { add, block, Kit, Motion, satin } from './kit';
import { weave } from './detail';
import { housing } from './oblique';

export function portable(k: Kit) {
  const {group:g,fit}=k;
  const [W,H,D]=fit.spec!.mm;
  const clip=fit.variant==='clip', w=W/H, d=D/H, h=clip?.749:1;
  const rubber=satin(clip?0x62468b:0x212123);
  const yarn=weave(k,clip?0x62418c:0x212124,clip?82:114,clip?41:48);
  const signed=(a:number,e:number)=>Math.sign(a)*Math.abs(a)**e;
  // Superellipsoidal textile shell with a moulded central spine.
  const geo=new T.SphereGeometry(1,80,52), p=geo.attributes.position!;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    p.setXYZ(i,w/2*signed(x,clip?.81:.409),h/2*signed(y,clip?.83:.41),d/2*signed(z,.41));
  }
  geo.computeVertexNormals();
  add(g,geo,yarn,0,h/2);
  if(clip){
    add(g,housing(w+.002,h,.068,.265,.015),rubber,0,h/2);
    const arch=new T.CatmullRomCurve3([[-.261,.547],[-.207,.828],[-.143,.94],[0,.973],[.143,.942],[.202,.858],[.246,.622]].map(([x,y])=>new T.Vector3(x,y,0)));
    const pivot=new T.Group();
    pivot.position.copy(arch.getPoint(.97));
    g.add(pivot);
    for(const gate of [false,true]) {
      const path=new T.CatmullRomCurve3(Array.from({length:33},(_,i)=>arch.getPoint(gate?.676+i/32*.324:i/32*.676)));
      const rail=add(gate?pivot:g,new T.TubeGeometry(path,36,.027,14),rubber);
      if(gate)rail.position.copy(pivot.position).negate();
    }
    k.joints.push(new Motion(k.host,pivot,'Press gate',t=>{pivot.rotation.z=.48*t;},26,true));
    for(const y of [.218,.318,.418])add(g,block(.016,.049,.053,.007),rubber,-w*.481,y,0);
  } else {
    for(const s of [-1,1]){
      add(g,housing(.34,.813,.026,.136,.01),rubber,s*(w/2-.005),.5).rotation.y=s*Math.PI/2;
      add(g,block(.827,.375,.026,.166),rubber,0,.5+s*.488).rotation.x=Math.PI/2;
      add(g,block(.611,.016,.021,.008),new T.MeshBasicMaterial({color:0xf2efed}),0,.5+s*.474,.205);
    }
    const strap=new T.CatmullRomCurve3([[.51,.889,0],[.76,1.016,.034],[.925,1.023,.061],[.923,.952,.045],[.752,.857,.012],[.552,.813,0]].map(v=>new T.Vector3(...v)));
    const loop=add(g,new T.TubeGeometry(strap,36,.032,12),weave(k,0x252424,38,9));
    loop.scale.z=1.68;
  }
  for(const i of [-1,0,1]) {
    const key=add(g,block(clip?.069:.124,.016,.021,.007),rubber,i*(clip?.119:.217),clip?.59:.996,clip?.174:0);
    if(!clip)key.rotation.x=Math.PI/2;
    if(i===1)add(key,block(.014,clip?.068:.107,.022,.006),rubber);
    k.joints.push(new Motion(k.host,key,'Press key',t=>{if(clip)key.position.z=.174-.006*t;else key.position.y=.996-.005*t;},28,true));
  }
  add(g,block(.087,.031,.011,.014),satin(0x08080a),0,h*.236,-d*.49);
  return k.item(1.19);
}
