import * as T from 'three';
import { loft, type Row } from '../shape';
import { add, block, disc, Kit, Motion, satin } from './kit';

// A rounded tray with a rolled edge. Continue along the inside of the lid
// in reverse order so the recessed ceiling and inner walls face the buds.
function tray(w: number, d: number, h: number, lid: boolean) {
  const rows: Row[] = [];
  function level(y: number, shrink: number, wall = 0) {
    const a = w / 2 - shrink - wall, b = d / 2 - shrink * 0.57 - wall;
    rows.push({ y, c: 0, a, b, rx: Math.min(a, b), rz: b });
  }
  const corner = Math.min(0.28, h * 0.7);
  if (lid) {
    level(0, 0.003, 0.021);
    level(h - corner, 0, 0.021);
    for (let i = 1; i <= 12; i++) {
      const u = i * Math.PI / 24;
      level(h - corner + (corner - 0.021) * Math.sin(u), corner * (1 - Math.cos(u)), 0.021);
    }
    const inner = loft(rows, { top: h, foot: 0 }, { inward: true, foot: false });
    rows.length = 0;
    level(0, 0.003, 0.021);
    level(0, 0.003);
    level(0.006, 0);
    level(h - corner, 0);
    for (let i = 1; i <= 12; i++) {
      const u = i * Math.PI / 24;
      level(h - corner + corner * Math.sin(u), corner * (1 - Math.cos(u)));
    }
    return [loft(rows, { top: h, foot: 0 }, { foot: false }), inner];
  }
  for (let i = 0; i <= 12; i++) {
    const u = i * Math.PI / 24;
    level(corner * (1 - Math.cos(u)), corner * (1 - Math.sin(u)));
  }
  level(h - 0.006, 0);
  level(h, 0.003);
  return [loft(rows, { top: h, foot: 0 })];
}

export function buds(k: Kit) {
  const { fit, group: g } = k;
  const d = fit.depth!.value, w = fit.width, h = fit.seam!;
  const white = new T.MeshPhysicalMaterial({ color: 0xe3e5e9, roughness: 0.29, clearcoat: 0.26, emissive: 0xd9dfe6, emissiveIntensity: 0.48 });
  const cavity = new T.MeshStandardMaterial({ color: 0xb3b4bc, emissive: 0xb4b5bc, emissiveIntensity: 0.92 });
  for (const geo of tray(w, d, h, false)) add(g, geo, white);
  const pivot = new T.Group();
  g.add(pivot);
  pivot.position.set(0, h, -d / 2);
  const [outer, inner] = tray(w, d, fit.spec ? w * fit.spec.mm[1] / fit.spec.mm[0] - h : 1 - h, true);
  add(pivot, outer!, white, 0, 0.002, d / 2);
  add(pivot, inner!, cavity, 0, 0.002, d / 2);
  add(g, new T.CylinderGeometry(0.014, 0.014, 0.23, 32).rotateZ(Math.PI / 2), satin(0xaaaeb2, 0.55), 0, h, -d / 2 + 0.008);
  add(g, new T.SphereGeometry(0.009, 20, 12), new T.MeshBasicMaterial({ color: 0x63ffa3 }), 0, h - 0.084, d / 2 - 0.003);
  add(g, block(0.113, 0.033, 0.004, 0.016), satin(0x414249), 0, 0.001, 0).rotation.x = Math.PI / 2;
  for (const side of [-1, 1]) {
    const bud = new T.Group();
    g.add(bud);
    bud.position.set(0.205 * side, h, 0);
    const dome = add(bud, new T.SphereGeometry(1, 48, 32, 0, Math.PI * 2, 0, Math.PI / 2), white);
    dome.scale.set(0.178, 0.21, 0.154);
    // Sound ports conform to the earpiece. Build on its ellipsoid rather
    // than sticking a flat oval on the tangent plane.
    for (const top of [false, true]) {
      const patch = new T.RingGeometry(0, 1, 40, 12);
      const p = patch.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i), v = p.getY(i);
        const x = (top ? 0.015 + 0.021 * u + 0.015 * v : -0.11 + 0.022 * u + 0.009 * v);
        const y = top ? 0.177 + 0.029 * v : 0.08 + 0.026 * v + 0.012 * u;
        const z = 0.154 * Math.sqrt(Math.max(0, 1 - (x / 0.178) ** 2 - (y / 0.21) ** 2));
        p.setXYZ(i, x, y, z + 0.0015);
      }
      const grille = add(bud, patch, satin(0x111114));
      if (side < 0) grille.scale.x = -1;
    }
  }
  k.joints.push(new Motion(k.host, pivot, 'Close lid', t => { pivot.rotation.x = -1.614 * (1 - t); }, 19));
  return k.item(0.62);
}

// Later cases are photographed with one piece removed. Bring that bud
// home before swinging the lid through its arc, then reverse on opening.
export function charging(k: Kit) {
  const { group:g,fit }=k;
  const pro=fit.variant==='pro', mini=fit.variant==='mini';
  const [W,H,D]=fit.spec!.mm;
  const d=D/W, h=pro?.508:mini?.289:.397;
  const color=pro?0xe9ebed:mini?0x282829:0x802889;
  const finish=new T.MeshPhysicalMaterial({color,roughness:mini?.53:.31,clearcoat:.23,emissive:color,emissiveIntensity:pro?.39:.08});
  const inner=satin(pro?0xbfc2c7:mini?0x101012:0x501359);
  const pivot=new T.Group();
  pivot.position.set(0,h,-d/2);
  g.add(pivot);
  for(const shape of tray(1,d,h,false)) add(g,shape,finish);
  const [lid,lining]=tray(1,d,H/W-h,true);
  add(pivot,lid!,finish,0,.002,d/2);
  add(pivot,lining!,inner,0,.002,d/2);
  add(g,new T.CylinderGeometry(.015,.015,.261,28).rotateZ(Math.PI/2),satin(0x9f9fa1,.58),0,h,-d/2);
  add(g,block(.122,.042,.006,.02),satin(0x1a1a1f),0,.002).rotation.x=Math.PI/2;
  disc(g,.009,.004,pro?0x73ffaa:0x33bffa,0,h-.09,d/2);
  if(mini) {
    const loop=new T.CatmullRomCurve3([[.47,.17,0],[.699,.187,0],[.712,.147,0],[.47,.133,0]].map(v=>new T.Vector3(...v)));
    add(g,new T.TubeGeometry(loop,28,.018,8),satin(0x313132)).scale.z=3.6;
  }
  for(const s of [-1,1]) {
    const x=s*(pro?.267:mini?.191:.182);
    const bud=new T.Group();
    g.add(bud);
    const well=disc(g,pro?.122:.15,.003,pro?0xc9cacf:mini?0x070708:0x34083d,x,h+.001,0);
    well.rotation.x=-Math.PI/2;
    if(!pro) for(const t of [-1,1]) add(g,new T.CylinderGeometry(.007,.007,.013,12),satin(0xd7b68a,.68),x+t*.039,h+.007);
    if(pro) {
      const stem=add(bud,new T.CapsuleGeometry(.05,.217,8,26),finish,0,-.107);
      add(stem,new T.CylinderGeometry(.047,.039,.012,30),satin(0xc6c9ca,.7),0,-.148);
      add(bud,new T.SphereGeometry(1,42,24),finish,-s*.033,0,0).scale.set(.131,.124,.123);
      const tip=new T.Group();
      tip.position.set(-s*.112,-.016,.055);
      tip.rotation.y=-s*.63;
      tip.rotation.x=.42;
      bud.add(tip);
      add(tip,new T.TorusGeometry(.067,.034,16,40),finish);
      disc(tip,.046,.007,0x4c4c51,0,0,.003);
      const vent=disc(bud,.024,.011,0x151519,s*.037,.061,.088);
      vent.scale.x=1.3;
      vent.rotation.set(-.57,s*.47,s*.58);
    } else {
      const pod=add(bud,new T.SphereGeometry(1,36,24),finish);
      pod.scale.set(.153,.143,.148);
      disc(bud,.106,.032,color,0,0,.105);
      disc(bud,.094,.009,mini?0x39393b:0x602266,0,0,.124);
      const tip=add(bud,new T.SphereGeometry(1,32,18),inner,.128,0,-.093);
      tip.scale.set(.093,.091,.084);
      disc(bud,.044,.014,0x111013,.131,0,-.173);
    }
    const seated=new T.Vector3(x,h+(pro?.229:.063),0);
    bud.position.copy(seated);
    if(!pro) bud.rotation.x=-Math.PI/2;
    if(s>0) {
      const loose=pro?new T.Vector3(.275,h+.452,.035):new T.Vector3(mini?.439:.283,.126,.475);
      k.joints.push(new Motion(k.host,bud,'Seat earbud',t=>{
        bud.position.lerpVectors(loose,seated,t);
        if(!pro) {
          bud.position.y+=.39*Math.sin(Math.PI*t);
          bud.rotation.set(-Math.PI*t/2,(mini?-.4:-.55)*(1-t),0);
        }
      },15));
    }
  }
  const moving=k.joints[0]!;
  k.joints.push(new Motion(k.host,pivot,'Close lid',t=>{pivot.rotation.x=-(pro?1.69:mini?1.99:1.96)*(1-Math.min(t,moving.t));},13));
  return k.item(.83);
}
