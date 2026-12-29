import * as T from 'three';
import { add, block, disc, Kit, Motion, satin } from './kit';
import { housing } from './oblique';

// The pink computer at the right of the lineup is seen edge-on.
// The support stays on the desk while the screen pivots over the foot.
export function imac(k: Kit) {
  const [width, height, depth] = k.fit.spec!.mm;
  const w = width / height, d = depth / height;
  const g = k.group;
  const alloy = satin(0xdc7795, .38, .41), pale = satin(0xefafbf, .28);
  add(g, housing(.32,.023,d,.011,.006), pale, 0,.012);
  const post = add(g, block(.252,.348,.023,.011), pale, 0,.184,-.054);
  post.rotation.x = .276;
  add(g, new T.CylinderGeometry(.023,.023,.256,36).rotateZ(Math.PI/2), alloy, 0,.361,-.004);
  const hinge = new T.Group();
  g.add(hinge);
  hinge.position.set(0,.361,-.004);
  const y = .214;
  add(hinge,housing(w,.85,.025,.026,.004),alloy,0,y,.028);
  add(hinge,block(w-.002,.848,.003,.025),pale,0,y,.041);
  add(hinge,block(w-.006,.736,.002,.022),satin(0xfaf8f7),0,y+.054,.043);
  add(hinge,block(w-.046,.653,.002,.005),satin(0x17191b,.27),0,y+.054,.045);
  disc(hinge,.006,.002,0x16161b,0,.614,.045);
  disc(hinge,.012,.004,0x25252a,-w/2,-.172,.028).rotation.y=-Math.PI/2;
  for (const x of [.365,.4,.435,.47]) {
    add(hinge,block(.012,.027,.003,.006),satin(0x331326),x,-.145,.014);
  }
  k.joints.push(new Motion(k.host,hinge,'Tilt screen', t=>{hinge.rotation.x=-t*.36;},16));
  return k.item(1.5);
}
