import * as T from 'three';
import { lathe, profile } from '../turned';
import { add, Kit, satin } from './kit';
import { inscription } from './detail';

// A19 with E26 rolled metal cap. The four lamps show the four different
// colours in the pack view. They are separate identical solids.
export function lamp(k: Kit) {
  const [w, h] = k.fit.spec!.mm;
  const radius = w / (2 * h);
  const diffuser = [0x91ffcb, 0xffbdfa, 0xe2ceff, 0xffd784];
  const pitch = 3.63 / h;
  const screw = new T.CylinderGeometry(.107, .101, .145, 48);
  const path = new T.CatmullRomCurve3(Array.from({ length: 161 }, (_, i) => {
    const t = i / 40 * Math.PI * 2;
    return new T.Vector3(.105 * Math.cos(t), .068 + pitch * i / 40, .105 * Math.sin(t));
  }));
  const thread = new T.TubeGeometry(path, 160, .0105, 10);
  const alloy = new T.MeshStandardMaterial({ color: 0xdad9d5, metalness: .93, roughness: .31, emissive: 0x363632 });
  const neck = lathe(profile([[0, .204], [.124, .204, .012], [.15, .252, .021], [.173, .426, .041], [.20, .526, .036], [.236, .614, .008], [0, .611]]));
  const glass = lathe(profile([[0, .612], [.232, .611, .006], [.259, .671, .023], [radius, .761, .037],
    [.247, .839, .036], [.202, .912, .035], [.129, .967, .032], [.069, .992, .025], [0, 1]]));
  const ceramic = new T.MeshStandardMaterial({ color: 0x93969a, emissive: 0xd1d3d5, roughness: .74 });
  const ink = satin(0x66676b);
  for (const [i, color] of diffuser.entries()) {
    const lamp = new T.Group();
    lamp.position.x = (i - 1.5) * .61;
    k.group.add(lamp);
    add(lamp, neck, ceramic).scale.set(.962, 1, .962);
    add(lamp, screw, alloy, 0, .133);
    add(lamp, thread, alloy);
    add(lamp, lathe(profile([[0, 0], [.038, 0, .004], [.057, .018], [.095, .06], [.101, .069], [0, .057]]), 48), ceramic);
    add(lamp, new T.CylinderGeometry(.043, .036, .008, 36), alloy, 0, .004);
    add(lamp, new T.CylinderGeometry(.12, .113, .027, 48), alloy, 0, .193);
    const glow = new T.MeshStandardMaterial({ color, emissive: color, toneMapped: false, roughness: .58 });
    glow.onBeforeCompile = s => {
      s.vertexShader = 'varying vec3 point;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\npoint=position;');
      s.fragmentShader = 'varying vec3 point;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
        float centre=exp(-62.*dot(vec2(point.x,point.y-.804),vec2(point.x,point.y-.804)));
        float edge = smoothstep(.708,1.,point.y);
        float glow = max(.8*centre,.63*edge);
        outgoingLight = mix(diffuseColor.rgb,vec3(1.),glow) + .012*outgoingLight;
        #include <opaque_fragment>
      `);
    };
    add(lamp, glass, glow);
    inscription(k, lamp, 'reveal', '#636466', .086, .03, .17).position.set(0, .367, .17);
    const brand = new T.Group();
    lamp.add(brand);
    brand.position.set(0, .429, .176);
    add(brand, new T.TorusGeometry(.015, .002, 6, 28, 5.12), ink).rotation.z = .58;
    for (let j = 0; j < 8; j++) {
      const t = j * Math.PI / 4;
      add(brand, new T.BoxGeometry(.014, .0035, .002), ink, .034 * Math.cos(t), .034 * Math.sin(t), .002).rotation.z = t;
    }
    brand.rotation.x = .14;
  }
  return k.item(1.01);
}
