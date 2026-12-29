import * as THREE from 'three';
import { Assembly, block, mix, power, rod, skin, tau, V } from './solid';

type Quad = [number,number,number,number,number,number,number,number];

/** Four corners on the glass and four on the backplate, clockwise from upper left.
 * Interpolate through the housing, retaining the edge bevels on both planes. */
export function instrument(a: Assembly) {
  const type = a.item.model.equipment!.variant;
  const w = a.width, depth = a.item.model.depthCm.value / a.item.model.heightCm.value;
  const black = 0x101118;
  const pt = (x:number,y:number,z:number) => V(x*w,1-y,z);
  function panel(front: Quad, rear: Quad, thick: number, radius: number, z=0, rake=0, skew=0, name='case') {
    const b = block(0,0,0,w,1,thick,radius);
    const p = b.attributes.position!;
    function surface(q:Quad,u:number,v:number) {
      return pt(mix(mix(q[0],q[2],u),mix(q[6],q[4],u),v),mix(mix(q[1],q[3],u),mix(q[7],q[5],u),v),z+rake*v+skew*u);
    }
    for(let i=0;i<p.count;i++){
      const u=p.getX(i)/w+0.5,v=0.5-p.getY(i),t=0.5-p.getZ(i)/thick;
      const point=surface(front,u,v).lerp(surface(rear,u,v),t);
      p.setXYZ(i,point.x,point.y,point.z-thick*t);
    }
    b.computeVertexNormals();
    return a.add(b,name,undefined,true);
  }
  function kick(start:THREE.Vector3,end:THREE.Vector3,width:number) {
    const g=block(0,0,0,width,start.distanceTo(end),0.024);
    const axis=end.clone().sub(start);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0,-1,0),axis.normalize()));
    g.translate(...end.clone().sub(start).multiplyScalar(0.5).toArray());
    const foot=a.add(g,'kickstand',type==='kit'?0x96969b:black);
    foot.position.copy(start);
    a.joints.push({parts:[foot],set(t){foot.rotation.x=-t*Math.atan2(start.z-end.z,start.y-end.y);}});
  }
  if(type==='r50'){
    // The touchscreen overhangs the optical body. Its forward edge forms the brow.
    panel([0.24,0.37,1,0.26,0.99,0.87,0.285,1],[0.13,0.29,0.8,0.19,0.79,0.72,0.052,0.83],0.50,0.048,0,0.08,-0.15);
    panel([-0.01,0.09,0.70,-0.006,1,0.27,0.24,0.39],[0.013,0.14,0.71,0.04,1,0.35,0.255,0.47],0.12,0.047,-0.42,0.46,-0.15,'touchscreen');
    panel([0.29,0.52,1,0.405,1,0.77,0.30,0.90],[0.28,0.51,0.99,0.39,0.99,0.77,0.29,0.89],0.055,0.007,0.056,0.052,-0.15,'sensor glass');
    for(let j=0;j<12;j++) a.add(block(w*(0.21+j*0.042),0.45, -0.50-j*0.009,0.012,0.39,0.025),'vent',0x313134);
  } else if(type==='gc3'||type==='spica'){
    const gc=type==='gc3';
    const levels=a.item.model.equipment!.sections!;
    const rings=levels.slice().reverse().map(([v=0,l=0,r=1])=>{
      const waist=Math.exp(-((v-0.43)**2)/0.035);
      const d=depth*(1-0.31*waist);
      const exponent=gc?0.38:0.61;
      return Array.from({length:64},(_,j)=>{
        const t=tau*j/64, s=power(Math.sin(t),exponent), c=power(Math.cos(t),exponent);
        return pt(mix(l,r,0.5+0.5*s),v,0.5*(c-1)*d-0.105*waist);
      });
    });
    for(const side of [0,1]){
      const ring=rings[side? rings.length-1:0]!;
      const center=ring.reduce((v,p)=>v.add(p),V(0,0,0)).divideScalar(ring.length);
      const cap=ring.map(()=>center);
      if(side)rings.push(cap);else rings.unshift(cap);
    }
    a.add(skin(rings),'waisted housing',gc?0x393a40:0xe3e3e3,true);
    for(let j=0;j<3;j++){
      const v=(gc?0.265:0.29)+j*(gc?0.247:0.238);
      const pos=pt(gc?0.50:0.42,v,-0.105*Math.exp(-((v-0.43)**2)/0.035));
      a.add(block(pos.x,pos.y,pos.z-0.012,w*(gc?0.56:0.41),0.099,0.056,0.024),'camera recess',black,true);
      a.add(rod(pos,pos.clone().add(V(0,0,0.022)),0.033,0.03),'objective',0x151931,true,0.4);
    }
    a.add(block(w*0.5,0.11,-depth,0.2,0.08,0.034),'connector plate',black);
  } else if(type==='kit'||type==='lm1'){
    const kit=type==='kit';
    if(kit)panel([0.055,-0.003,0.83,0.058,0.988,0.795,0.16,0.88],[-0.005,0.024,0.765,0.084,0.92,0.786,0.1,0.86],0.125,0.023,0,0.18,-0.13);
    else panel([0.224,0.012,0.916,0.005,0.77,0.88,0.012,0.79],[0.30,0.021,1,0.05,0.85,0.88,0.10,0.77],0.16,0.033,0,0.195,0.16);
    for(const j of [0,1]){
      const x=kit?0.157+j*0.61:0.025+j*0.524,y=kit?0.865-j*0.08:0.735+j*0.07;
      const b=y+(kit?0.135:0.184),s=kit?0.02:-0.03,f=kit?-0.05:0.06;
      panel([x,y-0.04,x+0.23,y-0.04,x+0.23+s,b,x+s,b],[x+f,y-0.04,x+0.23+f,y-0.04,x+0.23+s+f,b-0.02,x+s+f,b-0.02],kit?0.12:0.15,0.013,kit?0.17-j*0.1:0.175+j*0.1,0.04,0,'foot');
    }
    const pos=pt(0.53,0.59,kit?-0.08:0.028);
    kick(pos,pt(kit?0.45:0.77,kit?0.87:0.89,-0.32),0.132);
  } else if(type==='mini') {
    panel([0.025,0.08,0.71,0,0.72,0.96,0,1],[0.306,0.135,0.99,0.055,1,0.69,0.31,0.73],depth,0.011,0,0.03,0.08);
    for(const y of [0.253,0.78]){
      const pos=pt(0.416,y,y*0.03+0.046);
      a.add(rod(pos.clone().add(V(0,0,-0.04)),pos,0.062,0.043),'optics',black,true);
    }
  } else if(type==='st'){
    panel([-0.01,0.19,0.88,0.29,0.823,1.012,0.064,0.848],[0.19,-0.007,1,0.071,0.91,0.81,0.225,0.695],depth,0.062,0,0.02,0.12);
    panel([0.034,0.34,0.839,0.435,0.82,0.62,0.04,0.522],[0.05,0.32,0.85,0.41,0.83,0.61,0.05,0.51],0.052,0.018,0.02,0.012,0.11,'camera window');
  } else if(type==='xo'||type==='xr'){
    if(type==='xo')panel([0.106,0.002,1,0.78,0.996,0.815,0.114,0.175],[0,0.345,0.843,0.82,0.842,1,0.005,0.516],0.72,0.018,0,-0.04,-0.82);
    else panel([0,0.213,0.992,0.213,0.93,0.69,0.004,1],[0.024,0.05,0.982,0.05,0.86,0.52,0.03,0.76],0.85,0.025);
  } else if(type==='rain'){
    panel([0.31,-0.005,0.714,0.08,0.43,0.943,0.017,0.79],[0.38,0.015,0.8,0.11,0.51,0.944,0.096,0.82],0.14,0.045,0,0.31,0.14);
    const pivot=pt(0.45,0.934,0.41);
    const far=pt(0.94,0.584,-0.26);
    const frame=[pivot,far,far.clone().add(V(-0.36,0.088,-0.15)),pivot.clone().add(V(-0.36,0.108,-0.14)),pivot];
    const handle:THREE.Mesh[]=[];
    for(let j=0;j<4;j++){
      const p=frame[j]!,q=frame[j+1]!,axis=q.clone().sub(p);
      const g=block(0,0,0,axis.length()+0.025,0.11,0.034,0.014);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(1,0,0),axis.normalize()));
      const piece=a.add(g.translate(...p.clone().lerp(q,0.5).toArray()),'handle',undefined,true);
      piece.geometry.translate(...pivot.clone().negate().toArray());
      piece.position.copy(pivot);
      handle.push(piece);
    }
    a.joints.push({parts:handle,set(t){for(const m of handle)m.rotation.x=0.9*t;}});
  } else if(type==='phantom'){
    panel([0.095,0.154,1.01,-0.014,0.972,0.835,0.128,1.03],[-0.016,0.119,0.898,-0.02,0.89,0.806,0.026,0.98],0.196,0.074,0,0.035,-0.166);
  } else {
    a.add(new THREE.CylinderGeometry(0.48,0.48,0.112,64).rotateX(Math.PI/2).scale(w,1,1).translate(0.46*w,0.48,0),'dial',0xd6d4cc,true);
    a.add(new THREE.CylinderGeometry(0.48,0.48,0.15,64).rotateX(Math.PI/2).scale(w,1,1).translate(0.517*w,0.51,-0.11),'shell',black,true);
    a.add(block(0.57*w,0.59,-0.22,0.21,0.81,0.06),'clip',0xb2b0ac,false,0.55);
  }
}
