import * as THREE from 'three';
import { Assembly, fitGrip, mix, power, rod, skin, tau, V } from './solid';

export function optics(a:Assembly){
  const [x,y,w,h,roll,end,top,bottom,eye,count]=a.item.model.equipment!.dimensions! as [number,number,number,number,number,number,number,number,number,number];
  const width=a.width,angle=roll*Math.PI/180;
  const edge=V(Math.cos(angle),Math.sin(angle),0), up=V(-edge.y,edge.x,0);
  const origin=V(x*width,1-y,0);
  const thick=Math.max(w*width*1.09,h*0.54);
  const yaw=Math.asin(Math.min(0.92,w*width/thick));
  const across=edge.clone().multiplyScalar(Math.sin(yaw)).add(V(0,0,Math.cos(yaw)));
  const out=across.clone().cross(up).normalize();
  const rear=V((end-w*0.29)*width,1-(top+bottom)/2,0);
  rear.z=-rear.clone().sub(origin).dot(edge)*Math.tan(yaw)*0.86;
  const straight=Math.abs(roll)<14;
  const rHeight=(bottom-top)*(straight?1:0.83);
  const center=(t:number)=>origin.clone().lerp(rear,t);
  function ring(t:number,k:number){
    const e=0.73;
    const radius=thick*0.5*k*(1-0.23*t);
    const height=mix(h,rHeight,t)*k;
    return Array.from({length:64},(_,i)=>{
      const theta=tau*i/64;
      const s=power(Math.sin(theta),e),c=power(Math.cos(theta),e);
      const v=s*height/2+(s<0?0.067*Math.sin(t*Math.PI)**2*s*s:0);
      return center(t).addScaledVector(across,radius*c).addScaledVector(up,v);
    });
  }
  const sections=[ring(1,.93),ring(.974,.99),...Array.from({length:32},(_,i)=>ring(.95-i*.029,1)),ring(.035,1),ring(.01,.992),ring(0,.954)];
  sections.unshift(sections[0]!.map(()=>rear));
  a.add(skin(sections),'contoured rubber housing',undefined,true);
  const face=new THREE.Shape(sections.at(-1)!.map(p=>{
    const d=p.clone().sub(origin);
    return new THREE.Vector2(d.dot(across),d.dot(up));
  }));
  const axis=new THREE.Matrix4().makeBasis(across,up,out).setPosition(origin);
  const black=0x14151a;
  const lens=(p:THREE.Vector3,r:number,normal:THREE.Vector3)=>{
    const v=(d:number)=>p.clone().addScaledVector(normal,d);
    a.add(rod(v(-.058),v(-.032),r,r,40),'objective well',black);
    const glass=new THREE.SphereGeometry(r*.92,32,14).scale(1,1,.12);
    glass.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0,0,1),normal));
    glass.translate(...v(-.026).toArray());
    const m=new THREE.MeshPhysicalMaterial({color:0x06272c,metalness:.3,roughness:.15,clearcoat:0.32,envMapIntensity:.24});
    a.root.add(new THREE.Mesh(glass,m));
    const rim=new THREE.TorusGeometry(r,.011,8,40);
    rim.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0,0,1),normal));
    a.add(rim.translate(...p.toArray()),'lens bezel',black,false,.37);
  };
  for(let j=0;j<count;j++){
    const v=h*(count===3?.255:.194)*(1-j*2/(count-1));
    const r=Math.min(thick*.357,h*(count===3?j===1?.085:.121:j===0?.17:.144));
    const hole=new THREE.Path();
    hole.absarc(0,v,r,0,tau,true);
    face.holes.push(hole);
    const tube=new THREE.CylinderGeometry(r,r,.06,40,1,true).rotateX(Math.PI/2).translate(0,v,-.029).applyMatrix4(axis);
    const idx=tube.index!;
    for(let k=0;k<idx.count;k+=3){
      const first=idx.getX(k);
      idx.setX(k,idx.getX(k+2));idx.setX(k+2,first);
    }
    tube.computeVertexNormals();
    a.add(tube,'lens barrel',black);
    lens(origin.clone().addScaledVector(up,v),r,out);
  }
  a.add(new THREE.ExtrudeGeometry(face,{depth:.018,bevelEnabled:false,curveSegments:20}).translate(0,0,-.018).applyMatrix4(axis),'optical fascia',black,true);
  const ocular=rear.clone().addScaledVector(up,rHeight*.242);
  const relief=Math.max(.055,((1-end+eye*.05)*width)/Math.max(.55,-out.x));
  const tip=ocular.clone().addScaledVector(out,-relief);
  const r=Math.min(thick*.38,rHeight*.22);
  a.add(rod(ocular.clone().addScaledVector(out,.058),tip,r,r*.94,36),'eyecup',black);
  lens(tip,r*.79,out.clone().negate());
  for(const t of [.56,.73]){
    const p=center(t).addScaledVector(up,mix(h,rHeight,t)*.492);
    const key=a.add(rod(p.clone().addScaledVector(up,-.026),p.clone().addScaledVector(up,.018),.062,.05),'key',black,true);
    a.joints.push({parts:[key],press:true,set(s){key.position.copy(up).multiplyScalar(-.015*s);}});
  }
  fitGrip(a);
}
