import * as T from 'three';
import { add, block, disc, Kit, Motion, satin } from './kit';
import { lathe, profile } from '../turned';
import { loft, round } from '../shape';

// Rounded across the back as well as around the face. The outer
// dimensions include the bevel, so the same tool can form a square
// camera head and the taller wall housing.
export function housing(w: number, h: number, d: number, r: number, bevel: number) {
  const s = new T.Shape();
  const a = w / 2 - bevel, b = h / 2 - bevel, q = r - bevel;
  s.moveTo(a, b - q);
  s.absarc(a - q, b - q, q, 0, Math.PI / 2, false);
  s.absarc(q - a, b - q, q, Math.PI / 2, Math.PI, false);
  s.absarc(q - a, q - b, q, Math.PI, 1.5 * Math.PI, false);
  s.absarc(a - q, q - b, q, 1.5 * Math.PI, 2 * Math.PI, false);
  s.closePath();
  return new T.ExtrudeGeometry(s, { depth: d - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 6, curveSegments: 10 }).translate(0, 0, bevel - d / 2);
}

export function standCamera(k: Kit) {
  const { fit, group: g } = k;
  const tube = fit.variant === 'barrel';
  const [w, h, d] = fit.spec!.mm;
  const width = tube ? .574 * w / h : .593;
  const length = tube ? .713 * d / h : width * d / w;
  const diameter = tube ? w / h : .694;
  const casing = tube ? 0xe7e3e4 : 0x3a393d;
  const shell = new T.MeshPhysicalMaterial({ color: casing, roughness: .45, emissive: casing, emissiveIntensity: tube ? .32 : .12, specularIntensity: .16 });
  const foot = tube ? .109 : .14;
  add(g, lathe(profile([[0, 0], [diameter * .448, 0, .011], [diameter * .5, .018, .008], [diameter * .5, foot * (tube ? .98 : .84), tube ? .006 : .032], [diameter * .38, foot, .009], [0, foot]])), shell);
  const y = 1 - width / 2;
  const postZ = tube ? -.131 : 0;
  const postX = tube ? -.271 : 0;
  if (tube) {
    add(g, new T.CylinderGeometry(.102, .102, .884, 48), shell, postX, .544, postZ);
  } else {
    add(g, lathe(profile([[0, foot], [.132, foot], [.132, .247, .054], [.071, .302, .027], [0, .302]])), shell);
    add(g, new T.CylinderGeometry(.031, .031, .09, 24), satin(0x222225), 0, .321);
    add(g, new T.SphereGeometry(.076, 24, 16), satin(0x27272b), 0, .253);
  }
  const hinge = new T.Group();
  g.add(hinge);
  hinge.position.set(tube ? .102 : 0, tube ? y : .353, postZ);
  const center = y - hinge.position.y;
  const forward = tube ? .138 : 0;
  if (tube) {
    add(g, new T.CylinderGeometry(.055, .055, .14, 32).rotateZ(Math.PI / 2), shell, postX + .112, y, postZ);
    add(hinge, new T.CylinderGeometry(width / 2, width / 2, length, 80).rotateX(Math.PI / 2), shell, 0, center, forward);
    add(g, new T.CylinderGeometry(.014, .014, .003, 20), satin(0xc2c1bf), postX, .986, postZ);
    disc(hinge, .003, .002, 0xf2f3f4, 0, center + .199, forward + length / 2 + .005);
    for (const dy of [-.184, -.211]) disc(hinge, .005, .002, 0x121316, 0, center + dy, forward + length / 2 + .005);
    disc(hinge, width * .47, .008, 0x1e2022, 0, center, forward + length / 2);
  } else {
    add(hinge, housing(.251, .065, .226, .026, .017), shell, 0, .026);
    const curve = new T.CatmullRomCurve3([new T.Vector3(.11, -.225, -.17), new T.Vector3(.111, -.109, -.273), new T.Vector3(.112, .088, -.273), new T.Vector3(.111, .125, -.217)]);
    const wire = add(g, new T.TubeGeometry(curve, 24, .013, 10), satin(0x222225), 0, .353);
    let angle = 0;
    k.joints.push(new Motion(k.host, hinge, 'Tilt camera', t => {
      if (angle === t) return;
      angle = t; hinge.rotation.x = -.34 * t;
      curve.points[3]!.set(.111, .125, -.217).applyQuaternion(hinge.quaternion);
      curve.points[2]!.set(.112, .083, -.279).applyQuaternion(hinge.quaternion);
      curve.updateArcLengths();
      const before = wire.geometry;
      wire.geometry = new T.TubeGeometry(curve, 24, .013, 10);
      before.dispose();
    }));
    add(hinge, housing(width, width, length, .168, .046), shell, 0, center);
    add(hinge, block(width * .912, width * .921, .014, .141), satin(0x39393b), 0, center, length / 2);
    add(hinge, block(.111, .062, .008, .031), satin(0x1f1e21), 0, center + .196, length / 2 + .01);
    add(hinge, block(.094, .043, .005, .021), satin(0x938e8f), 0, center + .196, length / 2 + .015);
    add(hinge, block(.221, .232, .006, .091), satin(0x171719), 0, center, length / 2 + .008);
    for (const x of [-.155, .155]) disc(hinge, .005, .002, 0x161619, x, center, length / 2 + .008);
    disc(hinge, .006, .002, 0x101010, 0, center - .16, length / 2 + .008);
    const badge = new T.Group();
    badge.position.set(.113, -.345, 0);
    hinge.add(badge);
    k.lettering(() => [length / 2 + .007, 0, 1], fit.art, badge);
  }
  for (const [i, c] of [0x232326, 0x303033, 0x18181b, 0x25252a, 0x121215].entries()) {
    disc(hinge, width * (tube ? .322 : .148) * [1, .87, .55, .38, .22][i]!, .003, c, 0, center, forward + length / 2 + (tube ? .005 : .012) + i * .0029);
  }
  disc(hinge, .004, .001, 0x818192, .004, center + .005, forward + length / 2 + (tube ? .019 : .026));
  if (tube) k.joints.push(new Motion(k.host, hinge, 'Tilt camera', t => { hinge.rotation.x = t * 1.24; }));
  return k.item(1.26);
}

type Finish = (k: Kit, geo: T.BufferGeometry, m: T.MeshPhysicalMaterial, nx: number, ny: number) => void;
export function party(k: Kit, knit: Finish) {
  const { fit, group: g } = k;
  const [w, h] = fit.spec!.mm;
  const r = w / (2 * h);
  const rows = [[.92, .032], [.98, .058], [1, .091], [1, .805], [.993, .83], [.963, .855]].map(([p, y]) => ({ y: y!, c: 0, a: p! * r, ...round(p! * r) }));
  const shell = loft(rows, { top: .855, foot: .032 });
  const mat = new T.MeshPhysicalMaterial({ roughness: .58 });
  knit(k, shell, mat, 69, 44);
  mat.color.setHex(0x505159);
  add(g, shell, mat);
  const rubber = satin(0x19191a);
  add(g, new T.CylinderGeometry(.923 * r, .84 * r, .039, 60), rubber, 0, .02);
  const light = new T.CylinderGeometry(.963 * r, .963 * r, .082, 80);
  const p = light.attributes.position!, colors = [];
  const c = new T.Color();
  for (let j = 0; j < p.count; j++) {
    c.setHSL(.98 + Math.atan2(p.getX(j), p.getZ(j)) / (2 * Math.PI), .91, .45);
    colors.push(c.r, c.g, c.b);
  }
  light.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  add(g, light, new T.MeshBasicMaterial({ vertexColors: true }), 0, .895);
  add(g, new T.CylinderGeometry(r, .962 * r, .063, 60), rubber, 0, .967);
  const dial = add(g, new T.CylinderGeometry(.074, .074, .031, 48), satin(0x343439), 0, 1.013);
  add(dial, new T.BoxGeometry(.005, .002, .026), satin(0xe0e0df), 0, .016, .046);
  k.joints.push(new Motion(k.host, dial, 'Turn dial', t => { dial.rotation.y = t * 1.95; }));
  const loop = new T.CatmullRomCurve3([new T.Vector3(-r, .918, 0), new T.Vector3(-r - .026, .844, 0), new T.Vector3(-r - .023, .615, 0), new T.Vector3(-r, .536, 0)]);
  add(g, new T.TubeGeometry(loop, 35, .015, 12), satin(0x0984a7));
  return k.item(1.42);
}

export function doorbell(k: Kit) {
  const { group: g, fit } = k;
  const [width, height, depth] = fit.spec!.mm;
  const w = width / height, d = depth / height;
  const shell = satin(0x404041, .12, .49);
  const panel = new T.MeshPhysicalMaterial({ color: 0x1c1c1d, roughness: .45, emissive: 0x171718, specularIntensity: .07 });
  add(g, housing(w, 1, d, .112, .017), shell, 0, .5);
  const face = new T.Group();
  g.add(face);
  face.position.x = .004;
  add(face, block(w - .035, .995, .004, .103), panel, 0, .5, d / 2);
  const glass = block(w - .037, .377, .005, .084);
  const p = glass.attributes.position!;
  for (let i = 0; i < p.count; i++)if (p.getY(i) < -.094) p.setY(i, -.197);
  glass.computeVertexNormals();
  const visor = new T.MeshPhysicalMaterial({ color: 0x030305, roughness: .29, specularIntensity: .017, envMapIntensity: .27 });
  visor.onBeforeCompile = s => {
    s.vertexShader = 'varying vec2 lensPos;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlensPos=position.xy;');
    s.fragmentShader = 'varying vec2 lensPos;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight+=vec3(.028*smoothstep(.01,.195,lensPos.y)*smoothstep(-.15,-.06,lensPos.x)+.012*smoothstep(.08,.164,lensPos.x));
      #include <opaque_fragment>`);
  };
  add(face, glass, visor, 0, .804, d / 2 + .004);
  const cy = .837;
  const lensX = .009;
  for (const [i, c] of [0x171718, 0x2c2c2e, 0x161618, 0x404044, 0x09090d].entries()) {
    disc(face, [.075, .072, .056, .052, .036][i]!, .0019, c, lensX, cy, d / 2 + .007 + .0018 * i);
  }
  const optic = new T.MeshPhysicalMaterial({ color: 0x060609, roughness: .18, specularIntensity: .14, envMapIntensity: .32 });
  optic.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      vec2 n=normal.xy;
      float halo=exp(-120.*pow(abs(length(n)-.17),2.));
      float shade=smoothstep(-.16,.14,n.x-n.y*.42);
      vec2 offset=n-vec2(.265,.015);
      float glint=exp(-55.*offset.x*offset.x-710.*offset.y*offset.y);
      outgoingLight*=.17+.83*shade;
      outgoingLight+=vec3(.018,.019,.024)*halo*(.06+shade)+vec3(.2,.24,.32)*glint;
      #include <opaque_fragment>`);
  };
  const lens = add(face, new T.SphereGeometry(1, 40, 24), optic, lensX, cy, d / 2 + .015);
  lens.scale.set(.033, .033, .01);
  disc(face, .022, .002, 0x2d2e30, -.099, .924, d / 2 + .007);
  disc(face, .005, .001, 0x0b0b0b, .009, .552, d / 2 + .0025);
  add(face, block(.144, .264, .004, .072), satin(0x48484a), .009, .322, d / 2 + .0035);
  const ring = add(face, block(.132, .252, .006, .066), panel, .009, .322, d / 2 + .006);
  k.joints.push(new Motion(k.host, ring, 'Press doorbell', t => { ring.position.z = d / 2 + .006 - .003 * t; }, 26, true));
  const ink = new T.Group();
  ink.position.x = -.029; face.add(ink);
  k.lettering(() => [d / 2 + .002, 0, 1], fit.art, ink);
  add(g, block(w - .043, .932, .007, .091), satin(0x29292a), 0, .5, -d / 2);
  for (const y of [.139, .862]) disc(g, .017, .003, 0x151516, 0, y, -d / 2 - .004);
  return k.item(1.36);
}

export function bank(k: Kit) {
  const { group: g, fit } = k;
  const [width, height, depth] = fit.spec!.mm;
  const w = width / height, d = depth / height;
  const graphite = satin(0x434447, .39, .42);
  add(g, block(w, 1, d, .048), graphite, 0, .5);
  add(g, block(w - .012, .984, .012, .04), satin(0x3a3b3d), 0, .50, d / 2);
  add(g, block(w - .02, .24, .007, .034), satin(0x0b0b0c, .33, .13), 0, .865, d / 2 + .009);
  const key = disc(g, .043, .008, 0x656565, w * .28, .865, d / 2 + .015);
  k.joints.push(new Motion(k.host, key, 'Press battery key', t => { key.position.z = d / 2 + .015 - .003 * t; }, 28, true));
  for (const s of [-1, 1]) add(g, block(.071, .024, .003, .01), satin(0x08090a), s * .073, 1).rotation.x = Math.PI / 2;
  const wire = new T.CatmullRomCurve3([new T.Vector3(w / 2 - .03, .98, 0), new T.Vector3(w / 2 + .037, .92, 0), new T.Vector3(w / 2 + .055, .32, 0), new T.Vector3(w / 2 + .19, .133, 0), new T.Vector3(w / 2 + .214, .325, 0), new T.Vector3(w / 2 + .061, .69, 0), new T.Vector3(w / 2 + .046, .81, 0)]);
  add(g, new T.TubeGeometry(wire, 60, .017, 12), satin(0x191a1b));
  add(g, block(.068, .174, .069, .022), graphite, w / 2 + .033, .82);
  return k.item(1.5);
}
