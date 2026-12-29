import * as T from 'three';
import { loft } from '../shape';
import { atlas } from './controls';
import { add, block, disc, Kit, Motion, satin } from './kit';

export class Stick extends Motion {
  private axis = new T.Vector2(0, 1);
  constructor(host: Kit['host'], part: T.Group, private lever: T.Group, limit=.39) {
    super(host, part, limit < .2 ? 'Rock pad' : 'Move a stick', t => {
      lever.rotation.set(-this.axis.y * limit * t, this.axis.x * limit * t, 0);
    }, 24, true);
  }
  override grab(hit: T.Intersection) {
    let own = false;
    hit.object.traverseAncestors(o => { own ||= o === this.part; });
    if (!own) return null;
    const from = this.part.worldToLocal(hit.point.clone());
    const normal = new T.Vector3(0, 0, 1).applyQuaternion(this.part.getWorldQuaternion(new T.Quaternion()));
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
    let moved = false;
    return {
      move: (ray: T.Ray) => {
        const p = ray.intersectPlane(plane, new T.Vector3());
        if (!p) return;
        this.part.worldToLocal(p).sub(from);
        this.axis.set(p.x, p.y);
        this.set(Math.min(1, this.axis.length() / 0.084));
        this.axis.normalize();
        moved = true;
      },
      end: () => { if (!moved && !this.host.reduced) this.speed = 23; this.set(0); }
    };
  }
}

function stick(k: Kit, x: number, y: number) {
  const pivot = new T.Group();
  k.group.add(pivot);
  pivot.position.set(x, y, -0.013);
  disc(pivot, 0.116, 0.029, 0x121315, 0, 0, 0);
  add(pivot, new T.TorusGeometry(0.102, 0.01, 8, 48), satin(0x242527), 0, 0, 0.011);
  const lever = new T.Group();
  pivot.add(lever);
  disc(lever, 0.044, 0.102, 0x242427, 0, 0, 0.051);
  disc(lever, 0.088, 0.049, k.fit.red?0x08090b:0x17181a, 0, 0, 0.102);
  disc(lever, 0.071, 0.013, k.fit.red || k.fit.offset ? 0x181a1e : 0x353943, 0, 0, 0.131);
  add(lever, new T.TorusGeometry(0.073, 0.012, 10, 48), satin(k.fit.red?0x09090b:0x16181b), 0, 0, 0.134);
  k.joints.push(new Stick(k.host, pivot, lever));
}

export function pad(k: Kit) {
  const { group: g, fit } = k;
  const half = fit.sections!;
  const w = fit.width;
  const xbox = fit.offset;
  const red = fit.red;
  const edge = !red && !xbox;
  const levels = half.concat(half.slice().reverse().map(([x, b, t]): [number, number, number] => [-x, b, t]));
  const rows = levels.map(([x, b, t]) => {
    const a = (t - b) / 2;
    const depth = Math.min(0.165, Math.sqrt(Math.max(0.00001, w / 2 - Math.abs(x)) * 0.22) + 0.02);
    return { a, b: depth, c: -(t + b) / 2, y: -x, rx: Math.min(a, 0.091 + 0.092 * T.MathUtils.smoothstep(Math.abs(x), 0.38, 0.58)), rz: depth * 0.98 };
  });
  const geo = loft(rows, { foot: -w / 2, top: w / 2 }).rotateZ(-Math.PI / 2);
  const p = geo.attributes.position!;
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (xbox) {
      const u = Math.abs(p.getX(i));
      if (y < .42) p.setY(i, y - .026 * (1 - T.MathUtils.smoothstep(u, .31, .46)));
      if (y > .52) p.setX(i, p.getX(i) * (1 - .016 * T.MathUtils.smoothstep(u, .39, .57)));
    }
    const roll = T.MathUtils.smoothstep(0.43 - y, 0, 0.47);
    const z = p.getZ(i) - 0.165 - roll * (xbox ? .37 : .19);
    p.setZ(i, z);
    const c = xbox ? 0x404043 : 0x16191e;
    const tone = new T.Color(c).multiplyScalar(xbox ? 0.22 + 2.2 * y * y : 0.69 + 0.6 * y);
    colors.push(tone.r, tone.g, tone.b);
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const material = new T.MeshPhysicalMaterial({ roughness: 0.36, specularIntensity: xbox ? 0.15 : 0.06, envMapIntensity: 0.29, clearcoat: 0.025, clearcoatRoughness: 0.2 });
  if (!xbox) {
    material.customProgramCacheKey = () => red ? 'berry' : 'graphite';
    material.onBeforeCompile = shader => {
      shader.vertexShader = 'varying vec2 shell;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nshell=position.xy;');
      shader.fragmentShader = 'varying vec2 shell;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float inner=.248+.48*pow(max(0.,.69-shell.y),.713);
        bool handle = shell.y>.664 || abs(shell.x)>inner;
        float along=clamp(shell.y,0.,1.);
        vec3 berry=vec3(.125,.002,.018)+vec3(.325,.010,.084)*along+vec3(.08,.006,.016)*smoothstep(.55,.74,abs(shell.x));
        vec3 centre=vec3(.012,.017,.024);
        vec3 pigment=handle ? (${red ? 'berry' : 'vec3(.022,.025,.032)*(.27+along)'}) : (${red ? 'centre' : 'vec3(.0012,.0013,.0016)'});
        ${red ? '' : `
        // The gloss along the inside of each handle and around the two
        // stick wells is a reflection on the piano-black centre plate.
        vec2 u=vec2(abs(shell.x)-.239,shell.y-.505);
        float halo=exp(-5700.*pow(abs(length(u)-.132),2.));
        float lip=exp(-6900.*pow(abs(shell.y-.352),2.));
        float bevel=exp(-3300.*pow(abs(abs(shell.x)-inner),2.));
        pigment+=vec3(.18,.18,.19)*((.61*halo+lip*.42)*(handle?0.:1.)+.025*bevel);
        `}
        diffuseColor.rgb=pigment*.18;
      `).replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=pigment*.845;
      `);
    };
  }
  material.vertexColors = true;
  add(g, geo, material);
  const mark = atlas(k, fit.art!);
  if (!xbox && !red) {
    // Polished collars around the replaceable stick modules.
    const piano = new T.MeshPhysicalMaterial({ color: 0x030406, roughness: .18, metalness: .29, clearcoat: .63, clearcoatRoughness: .16 });
    for (const sign of [-1, 1]) {
      const axis = sign * .239;
      const paddle = add(g, block(.053, .172, .04, .026), satin(0x27282c, .5), axis, .56, -.353);
      paddle.rotation.z = -sign * .62;
      k.joints.push(new Motion(k.host, paddle, 'Press back button', t => { paddle.position.z = -.353 + t * .011; }, 28, true));
      add(g, block(.054, .162, .016, .024), satin(0x090a0b), sign * .348, .78, -.33);
      const stop = add(g, block(.041, .055, .021, .015), satin(0x232328), sign * .348, .82, -.341);
      k.joints.push(new Motion(k.host, stop, 'Slide trigger stop', t => { stop.position.y = .82 - t * .084; }));

      add(g, new T.TorusGeometry(.127, .013, 12, 64), piano, axis, .508, -.001);
      const tab = add(g, block(.108, .057, .038, .016), satin(0x191c20), axis, .323, -.004);
      for (let i = -3; i <= 3; i++) add(tab, block(.084, .003, .002, .001), satin(0x343940), 0, i * .006, .02);
      k.joints.push(new Motion(k.host, tab, 'Press function key', t => { tab.position.y = .323 + t * .008; }, 24, true));
    }
    add(g, block(.089, .03, .01, .015), satin(0x030303), 0, .978, -.198).rotation.x = Math.PI / 2;
    add(g, block(.033, .005, .002, .002), new T.MeshBasicMaterial({ color: 0xfafafa }), 0, .666, .034);
  }
  // In the offset-stick layout the rolled grips recede from the
  // key plane. Unproject the controls together, including their print.
  const keys = new T.Group();
  const shellCount = g.children.length;
  const press = (m: T.Mesh, travel = 0.009) => {
    const z = m.position.z;
    k.joints.push(new Motion(k.host, m, 'Press a button', t => { m.position.z = z - travel * t; }, 31, true));
  };
  for (const s of [-1, 1]) {
    const x = s * (xbox ? 0.342 : 0.465);
    const shoulder = add(g, block(0.203, 0.095, 0.198, 0.033), satin(0x171719), x, 0.945, -0.19);
    shoulder.rotation.z = -s * (xbox ? .19 : .13);
    k.joints.push(new Motion(k.host, shoulder, 'Squeeze a trigger', t => { shoulder.rotation.x = t * 0.27; shoulder.position.y = 0.945 - t * 0.024; }, 20, true));
  }
  if (!xbox) {
    const panel = (w: number, h: number, c: number, z: number) => {
      const shape = block(w, h, 0.032, 0.061);
      const p = shape.attributes.position!;
      for (let i = 0; i < p.count; i++)p.setX(i, p.getX(i) * (0.885 + p.getY(i) * 0.655));
      return add(g, shape, new T.MeshPhysicalMaterial({ color: c, roughness: 0.56, specularIntensity: 0.12, emissive: c, emissiveIntensity: 0.19 }), 0, 0.814, z);
    };
    panel(red ? .641 : .654, 0.319, red ? 0x263a94 : 0x4068dc, 0.003);
    press(panel(0.623, 0.324, red ? 0xa61951 : 0x16181c, 0.016));
    for (const s of [-1, 1]) press(add(g, block(0.037, 0.063, 0.028, 0.015), satin(red ? 0xab1955 : 0x161619), s * 0.351, 0.866, 0.005));
    for (let j = 0; j < 9; j++)add(g, new T.CircleGeometry(0.009, 20), new T.MeshBasicMaterial({ color: 0x030405 }), (j < 5 ? j - 2 : j - 6.5) * 0.027, j < 5 ? 0.616 : 0.593, edge ? .011 : 0.001);
  }
  if (edge) {
    add(g, block(.175, .064, .003, .026), satin(0x535456), 0, .607, .002);
    add(g, block(.081, .018, .006, .009), satin(0x17181a), 0, .35, .005);
  }
  const home = disc(g, xbox ? 0.058 : 0.045, 0.044, edge ? 0x080809 : 0x14171a, 0, xbox ? 0.872 : 0.513, 0.009);
  mark(home, 0, home.position.y, 0.114, 0.11, 0.022);
  press(home);
  if (xbox) {
    for (const s of [-1, 1]) {
      const menu = disc(g, 0.035, 0.026, 0x272729, 0.105 * s, 0.725, 0.009);
      mark(menu, 0.105 * s, 0.725, 0.06, 0.06, 0.013);
      press(menu);
    }
    const share = add(g, block(0.078, 0.05, 0.026, 0.023), satin(0x29292b), 0, 0.646, 0.009);
    mark(share, 0, 0.646, 0.067, 0.042, 0.013);
    press(share);
  } else {
    press(add(g, block(0.071, 0.014, 0.023, 0.006), satin(0x616469), 0, 0.425, 0.008));
  }
  const dx = xbox ? -0.191 : -0.465, dy = xbox ? 0.492 : 0.709;
  if (xbox) {
    disc(g, 0.118, 0.015, 0x111113, dx, dy, 0.004);
    disc(g, 0.105, 0.021, 0x29292b, dx, dy, 0.013);
  }
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const x = (xbox ? 0.37 : 0.465) + Math.cos(a) * (xbox ? 0.098 : 0.109);
    const y = (xbox ? 0.724 : 0.709) + Math.sin(a) * (xbox ? 0.094 : 0.109);
    disc(g, 0.053, 0.016, red ? 0x260016 : 0x0b0b0c, x, y, 0.004);
    const button = disc(g, 0.048, 0.04, red ? 0xb3084e : 0x1a1b1e, x, y, 0.011);
    mark(button, x, y, 0.091, 0.091, 0.02);
    press(button);
    const bx = dx + Math.cos(a) * .078, by = dy + Math.sin(a) * .078;
    if (!edge) add(g, block(0.081, 0.081, 0.014, 0.017), satin(red ? 0x2a0017 : 0x101114), bx, by, 0.004);
    const key = block(edge ? .081 : .074, edge ? .096 : .074, .042, .015);
    if (edge) {
      const v = key.attributes.position!;
      for (let j = 0; j < v.count; j++) v.setX(j, v.getX(j) * (1 - 16 * Math.max(0, -v.getY(j) - .005)));
      key.rotateZ(a - Math.PI / 2);
      key.computeVertexNormals();
    }
    if (edge) {
      const well = add(g, key, satin(0x040405), bx, by, -.012);
      well.scale.set(1.15, 1.15, 1);
    }
    const arrow = add(g, key, satin(red ? 0xb40951 : 0x29292a), bx, by, 0.012);
    if (!xbox) mark(arrow, bx, by, 0.065, 0.065, 0.021);
    press(arrow);
  }
  if (!red && !xbox) {
    for (let row = 0; row < 12; row++) {
      const count = 24 - 2 * Math.floor(row / 5);
      const dots = new T.InstancedMesh(new T.CircleGeometry(0.0037, 6), satin(row < 5 ? 0x5a5c5e : 0x090a0c), count);
      for (let i = 0; i < count; i++)dots.setMatrixAt(i, new T.Matrix4().makeTranslation((i - count / 2 + 0.5) * 0.022, 0.93 - 0.022 * row, 0.0323));
      g.add(dots);
    }
  }
  stick(k, xbox ? -0.37 : edge ? -.239 : -0.235, xbox ? 0.724 : 0.508);
  stick(k, edge ? .239 : 0.219, 0.508);
  if (xbox) {
    for (const child of g.children.slice(shellCount + 2)) keys.add(child);
    keys.position.y = -.045;
    g.add(keys);
  }
  return k.item(1.06);
}
