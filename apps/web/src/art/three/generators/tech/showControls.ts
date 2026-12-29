import * as T from 'three';
import { add, block, disc, type Kit, Motion, satin } from './kit';

// Echo Show 5 (third generation), viewed from behind. Seat each control
// separately because the textile shoulder curves away near the ends.
export function showControls(k: Kit, shell: T.Mesh, bezel: T.Group) {
  const rubber = satin(0x303034);
  const mount = (x: number) => {
    const seat = new T.Group();
    const normal = new T.Vector3(0, .75, .66).normalize();
    const origin = new T.Vector3(x, .947, -.10).addScaledVector(normal, .2);
    const hit = new T.Raycaster(origin, normal.clone().negate()).intersectObject(shell, false)[0]!;
    seat.position.copy(hit.point);
    seat.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), hit.normal!.normalize());
    seat.addEventListener('childadded', ({ child }) => {
      child.traverse(part => { part.userData.unprinted = true; });
    });
    k.group.add(seat);
    return seat;
  };
  for (const i of [-1, 0, 1]) {
    const key = new T.Group();

    if (i === 1) {
      disc(key, .043, .018, 0x262629, 0, 0, -.003);
      add(key, new T.TorusGeometry(.024, .004, 6, 32), rubber, 0, 0, .007);
    }
    add(key, block(.097, .013, .019, .006), rubber, 0, 0, .001).rotation.z = i === 1 ? .72 : 0;
    if (i === -1) add(key, block(.013, .097, .019, .006), rubber, 0, 0, .001);
    mount(.139 + i * .279).add(key);
    k.joints.push(new Motion(k.host, key, 'Press key', t => { key.position.z = -.005 * t; }, 29, true));
  }
  const seat = mount(-.43);
  add(seat, block(.215, .091, .032, .045), satin(0x161617), 0, 0, -.011);
  const slider = disc(seat, .041, .021, 0x323235, .05, 0, .012);
  const flag = add(seat, block(.075, .056, .002, .027), satin(0xc03221), 0, 0, .006);
  // The cover is visible through the lens opening only.
  const cover = disc(bezel, .017, .002, 0xd4d4d5, -.68, .43, -.034);
  cover.userData.unprinted = true;
  k.joints.push(new Motion(k.host, slider, 'Slide camera cover', t => {
    slider.position.x = .05 - .10 * t;
    flag.visible = t > .02;
    flag.scale.x = Math.max(.001, t);
    flag.position.x = .048 - .0375 * t;
    cover.visible = t > .01;
    cover.scale.x = Math.max(.001, t);
    cover.position.x = -.68 + .017 * (1 - t);
  }, 20));
}
