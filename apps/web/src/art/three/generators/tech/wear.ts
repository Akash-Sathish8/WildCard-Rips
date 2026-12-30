import * as T from 'three';
import { add, block, disc, Kit, Motion, satin } from './kit';


// A flexible solid strip with a rounded section. Build one indexed
// surface and move its stations in place, including while dragging.
export function ribbon(group: T.Group, mat: T.Material, half: number, thick: number, closed: boolean) {
  const geo = new T.BufferGeometry();
  const count = 80, edges = half > .09 && !closed ? 48 : 16;
  const p = new T.BufferAttribute(new Float32Array((count + 1) * edges * 3), 3);
  geo.setAttribute('position', p);
  const index: number[] = [];
  for (let i = 0; i < count; i++)for (let j = 0; j < edges; j++) {
    const a = i * edges + j, b = i * edges + (j + 1) % edges;
    index.push(a, b, a + edges, b, b + edges, a + edges);
  }
  if (!closed) for (let i = 1; i < edges - 1; i++) {
    const n = count * edges;
    index.push(0, i + 1, i, n, n + i, n + i + 1);
  }
  geo.setIndex(index);
  const mesh = add(group, geo, mat);
  mesh.frustumCulled = false;
  const signed = (x: number) => Math.sign(x) * Math.abs(x) ** .38;
  return (path: (t: number, u: number, v: number) => [number, number, number]) => {
    for (let i = 0; i <= count; i++)for (let j = 0; j < edges; j++) {
      const t = j * Math.PI * 2 / edges;
      p.setXYZ(i * edges + j, ...path(i / count, half * (edges === 48 ? Math.cos(t) : signed(Math.cos(t))), thick * signed(Math.sin(t))));
    }
    p.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  };
}

export function frames(k: Kit) {
  const { group: g, fit } = k;
  const [lens, height, temple] = fit.spec?.mm ?? [50, 41, 150];
  const scale = 1 / (height + 9), w = lens * scale, l = temple * scale;
  const metal = satin(fit.variant === 'blue' ? 0x485872 : fit.variant === 'amber' ? 0x1b1b1c : 0x29292a, .09, .4);
  metal.emissive.setHex(fit.variant === 'blue' ? 0x263244 : fit.variant === 'amber' ? 0x111112 : 0x1a1a1b);
  const tint = fit.variant === 'blue' ? 0x2e3a50 : fit.variant === 'clear' ? 0xe4e9ee : 0x69503d;
  const glass = new T.MeshPhysicalMaterial({ color: tint, roughness: .13, specularIntensity: .13, envMapIntensity: .32, transparent: true, opacity: fit.variant === 'clear' ? .048 : .91, depthWrite: false });
  const bridge = 22 * scale;
  const half = w + bridge / 2 + .134;
  const span = bridge / 2 + .028;
  const arch = new T.Shape();
  arch.moveTo(-span, .63); arch.bezierCurveTo(-.08, .823, .08, .823, span, .63);
  arch.lineTo(span, .914); arch.bezierCurveTo(.08, .852, -.08, .852, -span, .914); arch.closePath();
  add(g, new T.ExtrudeGeometry(arch, { depth: .087, bevelThickness: .012, bevelSize: .008, bevelSegments: 3 }), metal, 0, 0, -.04);
  const temples: T.Group[] = [];
  for (const sign of [-1, 1]) {
    const rim = new T.Group();
    g.add(rim);
    rim.scale.x = sign;
    rim.position.x = sign * (bridge / 2 + w / 2);
    const trace = fit.trace!;
    function curve(loop: [number, number][]) {
      const spline = new T.CatmullRomCurve3(loop.map(([x, y]) => new T.Vector3(w * x, .479 + y * height * scale, 0)), true);
      return spline.getPoints(72).map(p => new T.Vector2(p.x, p.y));
    }
    const outside = new T.Shape(curve(trace.rim));
    const inside = curve(trace.lens).reverse();
    outside.holes.push(new T.Path(inside));
    add(rim, new T.ExtrudeGeometry(outside, { depth: .08, bevelSegments: 3, bevelThickness: .012, bevelSize: .011 }), metal, 0, 0, -.04);
    add(rim, new T.ExtrudeGeometry(new T.Shape(inside.map(p => new T.Vector2(p.x * 1.006, (p.y - .48) * 1.006 + .48))), { depth: .027, bevelEnabled: false }), glass);
    rim.rotation.y = sign * .112;
    rim.position.z = -.034;
    const nose = add(rim, new T.SphereGeometry(1, 24, 12), metal, -w / 2 - .046, .593, -.059);
    nose.scale.set(.061, .162, .094);
    nose.rotation.z = .24;
    const hingeCase = add(rim, block(.179, .244, .141, .045), metal, w / 2 + .123, .79, -.049);
    hingeCase.rotation.z = -.06;
    disc(rim, .060, .014, 0x73747a, w / 2 + .129, .805, .048);
    disc(rim, .047, .012, 0x06060b, w / 2 + .129, .805, .060);
    disc(rim, .026, .012, 0x121925, w / 2 + .129, .805, .071);
    const pivot = new T.Group();
    pivot.name = "temple";
    const offset = sign < 0 ? .237 : .381;
    add(g, block(.14, .284, offset - .084, .038), metal, sign * half, .79, -offset / 2 - .043);
    pivot.position.set(sign * half, .79, -offset);
    temples.push(pivot);
    g.add(pivot);
    const end = l - offset;
    const drop = fit.variant === 'amber' ? .304 : .352;
    const outline = new T.Shape();
    outline.moveTo(0, .14);
    outline.bezierCurveTo(.42, .145, end * .69, .16, end * .81, .123);
    outline.bezierCurveTo(end * .935, .092, end - .064, -.08, end, -drop + .071);
    outline.bezierCurveTo(end + .027, -drop - .05, end - .148, -drop - .065, end - .19, -drop + .024);
    outline.bezierCurveTo(end - .27, -.206, end * .86, .002, end * .796, -.022);
    outline.bezierCurveTo(end * .7, -.029, end * .687, -.147, end * .572, -.158);
    outline.lineTo(0, -.154); outline.closePath();
    const arm = new T.ExtrudeGeometry(outline, { depth: .074, bevelThickness: .014, bevelSize: .013, bevelSegments: 3 });
    arm.translate(0, 0, -.037);
    const pos = arm.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / end;
      const hook = T.MathUtils.smoothstep(u, .8, 1);
      pos.setZ(i, pos.getZ(i) - sign * (.023 * u + .056 * hook));
      pos.setY(i, pos.getY(i) - .026 * u);
    }
    arm.computeVertexNormals();
    add(pivot, arm, metal).rotation.y = Math.PI / 2;
    if (fit.art?.length) {
      const brand = new T.Group();
      pivot.add(brand);
      brand.position.set(.042 * sign, -.056, -.304);
      brand.rotation.y = sign * 1.609;
      k.lettering(() => [0, 0, 1], fit.art, brand);
    }
    add(pivot, block(.104, .136, .214, .03), satin(0x737171, .68), -sign * .017, 0, -.085);
    add(pivot, block(.012, .032, .129, .006), satin(0x29292d), -sign * .052, .015, -.291);
    add(pivot, new T.CylinderGeometry(.037, .037, .205, 20), satin(0x706e6b));
  }
  // Stack the temples in hinge order, reversing the order on opening.
  const hinge = new T.Group();
  g.add(hinge);
  for (const p of temples) hinge.add(p);
  k.joints.push(new Motion(k.host, hinge, 'Fold temples', t => {
    temples[0]!.rotation.y = -1.543 * Math.min(1, t * 2);
    temples[1]!.rotation.y = 1.543 * Math.max(0, t * 2 - 1);
  }, 10));
  return k.item(.65);
}

export function phones(k: Kit) {
  const { fit, group: g } = k;
  const max = fit.variant === 'max', small = fit.variant === 'on-ear';
  const [width, height, depth] = fit.spec?.mm ?? [168, 191, 78];
  // On a pure side view the ear shell is the measured depth. The
  // difference from the retracted height is exposed slider travel.
  const extension = max ? T.MathUtils.clamp(depth * 0.995 / fit.width - height, 0, 26) : 0;
  const span = width / (height + extension), diam = depth / (height + extension);
  const radius = diam / 2, ry = small ? .217 : max ? .255 : .27;
  const own = (part: 'shell' | 'pad' | 'band', usual: number) => (fit.tones?.[part] ? parseInt(fit.tones[part].slice(1), 16) : usual);
  const finish = own('shell', max ? 0x454f5a : fit.variant === 'green' ? 0x374131 : 0x252629);
  const shell = satin(finish, max ? .46 : .1, .49), pad = satin(max ? own('pad', 0x333b43) : fit.variant === 'green' ? 0x262e24 : 0x17181b, 0, .83);
  const arc = new T.Group();
  arc.name = "headband";
  g.add(arc);
  // The headband's frame and stems: the shell's finish, or a colour of their own.
  const frame = fit.tones ? satin(own('band', finish), .1, .6) : shell;
  const sweep = ribbon(arc, fit.tones ? satin(own('band', finish), 0, .83) : pad, max ? .106 : .072, max ? .009 : .038, false);
  const rails = max ? [-1, 1].map(() => ribbon(arc, frame, .015, .015, false)) : [];
  const arms: T.Group[] = [];
  for (const s of [-1, 1]) {
    const arm = new T.Group();
    g.add(arm);
    arms.push(arm);
    add(arm, new T.CylinderGeometry(.017, .017, .165, 28), satin(max ? 0xc7cbce : 0x292a2e, .53), 0, .063);
    if (max) {
      add(arm, new T.CylinderGeometry(.03, .029, .19, 32), frame, 0, .15);
      add(arm, new T.CylinderGeometry(.028, .028, .013, 32), satin(0x98999c, .58), 0, .061);
    }
    const cup = new T.Group();
    cup.name = "swivel";
    arm.add(cup);
    cup.rotation.order = 'YXZ';
    const shellBody = add(cup, new T.SphereGeometry(1, 48, 32), shell, 0, -ry);
    shellBody.scale.set(.133, ry, radius);
    if (max) {
      const pos = shellBody.geometry.attributes.position!;
      const curve = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), .758);
      for (let i = 0; i < pos.count; i++)pos.setXYZ(i, curve(pos.getX(i)), curve(pos.getY(i)), curve(pos.getZ(i)));
      shellBody.geometry.computeVertexNormals();
    }
    if (!max) {
      const panel = add(cup, new T.CylinderGeometry(radius * .79, radius * .85, .048, 64), shell, s * .105, -ry);
      panel.rotation.z = Math.PI / 2;
      panel.scale.x = ry / radius;
    } else {
      if (s === 1) {
        const dial = add(cup, new T.CylinderGeometry(.023, .023, .018, 32), shell, s * .032, -.005, .082);
        dial.rotation.x = .24;
        k.joints.push(new Motion(k.host, dial, 'Press crown', t => { dial.position.y = -.005 - .003 * t; }, 30, true));
        const control = add(cup, block(.026, .013, .054, .006), shell, s * .03, -.005, -.082);
        control.rotation.x = -.26;
        k.joints.push(new Motion(k.host, control, 'Press listening mode key', t => { control.position.y = -.005 - .003 * t; }, 30, true));
      }
    }
    // Leave a recess for the inner pad and the acoustic screen.
    const surface = shellBody.geometry.attributes.position!;
    for (let i = 0; i < surface.count; i++) {
      const x = surface.getX(i);
      if (x * s < 0) surface.setX(i, x * .72);
    }
    shellBody.geometry.computeVertexNormals();
    const cushion = add(cup, new T.TorusGeometry(radius * .735, radius * .254, 16, 64), pad, -s * .092, -ry);
    cushion.rotation.y = Math.PI / 2;
    cushion.scale.y = ry / radius;
    add(cup, new T.CircleGeometry(radius * .61, 48), satin(0x101113), -s * .101, -ry).rotation.y = -s * Math.PI / 2;
    k.joints.splice(max && s === 1 ? 3 : 0, 0, new Motion(k.host, cup, 'Swivel ear cup', t => { cup.rotation.y = s * 1.29 * t; }, 12));
  }
  let previous = -1;
  k.joints.push(new Motion(k.host, arc, 'Flex headband', t => {
    if (previous === t) return;
    previous = t;
    const r = span / 2 - .133 + t * .076;
    const top = (max ? .985 : .965) - t * .05;
    const base = ry * 2 + (max ? .225 : .13);
    arc.position.y = -.05 * t;
    const bow = (f: number, z: number, v: number, side = 0): [number, number, number] => {
      const u = (f - .5) * Math.PI;
      const flare = T.MathUtils.smoothstep(Math.cos(u), .062, .486);
      const dz = side ? side * (.014 + .078 * flare) + z : z * (max ? .18 + .72 * flare : 1);
      const sag = max && !side ? .081 * flare * (1 - (z / .106) ** 2) : 0;
      return [(r + v) * Math.sin(u), base + (top - base + v - sag) * Math.cos(u) - arc.position.y, -dz];
    };
    sweep(bow);
    rails.forEach((edge, i) => edge((f, z, v) => bow(f, z, v, i * 2 - 1)));
    arms[0]!.position.set(-r, 2 * ry, 0);
    arms[1]!.position.set(r, 2 * ry, 0);
  }, 10));
  if (max && extension > 0) {
    for (const arm of arms) {
      const cup = arm.getObjectByName('swivel')!;
      k.joints.push(new Motion(k.host, arm, 'Adjust slider', t => {
        cup.position.y = t * Math.min(.048, extension / (height + extension));
        arm.children[0]!.position.y = .063 + .45 * cup.position.y;
      }, 13));
    }
  }
  return k.item(1.8);
}
