import * as T from 'three';
import { add, block, Kit, Motion, satin } from './kit';
import { inscription, weave } from './detail';
import { ribbon } from './wear';
import { lathe, profile } from '../turned';

type Parts = { shell: T.Material; foam: T.Material; seam: T.Material };
type Sweep = ReturnType<typeof ribbon>;
type Strap = (u: number, v: number, z: number) => [number, number, number];

function cushion(g: T.Group, m: Parts, w: number, h: number, x: number, thick: number) {
  const lip = add(g, new T.TorusGeometry(.73, .27, 20, 64), m.foam, x);
  lip.rotation.y = Math.PI / 2; lip.scale.set(w, h, thick / .27);
  const fabric = add(g, new T.CylinderGeometry(.65, .65, .01, 48).rotateZ(Math.PI / 2), m.seam, x + .011);
  fabric.scale.set(1, h, w);
}
function disc(g: T.Group, r: number, x: number, thick: number, m: T.Material, ry = r) {
  const face = add(g, new T.CylinderGeometry(r * .99, r, thick, 64).rotateZ(-Math.PI / 2), m, x);
  face.scale.y = ry / r;
  return face;
}

// Local +X faces away from the ear. The green QC uses a two-sided
// fork over a recessed oval shell and a separate stepped faceplate.
function quiet(g: T.Group, m: Parts, r: number, h: number) {
  const cup = lathe(profile([[0, -.081], [r * .94, -.081, .012], [r, -.034, .022], [r * .968, .05, .018], [r * .854, .101, .02], [0, .101]]));
  cup.rotateZ(-Math.PI / 2).scale(1, h / r, 1);
  add(g, cup, m.shell);
  disc(g, r * .92, .087, .017, m.seam, h * .922);
  disc(g, r * .9, .103, .021, m.shell, h * .903);
  const dome = add(g, new T.SphereGeometry(1, 48, 24), m.shell, .113);
  dome.scale.set(.041, h * .87, r * .87);
  const fork = new T.CatmullRomCurve3(Array.from({ length: 23 }, (_, i) => {
    const a = (i / 22 - .5) * Math.PI * .91;
    return new T.Vector3(.018, (h + .024) * Math.cos(a), (r + .018) * Math.sin(a));
  }));
  add(g, new T.TubeGeometry(fork, 44, .021, 12), m.shell);
  for (const side of [-1, 1]) for (let j = -2; j <= 2; j++) for (const x of [0, .008]) {
    add(g, new T.SphereGeometry(.0027, 8, 6), m.seam, .143 - x, .043 + .009 * j, side * (.113 + x));
  }
  cushion(g, m, r, h, -.1, .058);
}

// Round steel arm merges into the small circular Beats control housing.
// The large inner oval is a separate fabric earpad.
function beats(g: T.Group, m: Parts, r: number, h: number) {
  const body = add(g, new T.SphereGeometry(1, 56, 32), m.shell, -.016);
  body.scale.set(.118, h, r);
  disc(g, r * .91, -.049, .045, m.shell, h * .949);
  const face = lathe(profile([[0, .049], [.165, .05, .014], [.176, .096, .015], [.171, .139, .023], [.123, .151, .012], [0, .154]]));
  add(g, face.rotateZ(-Math.PI / 2), m.shell, 0, -.045);
  const logo = satin(0xa3a2a6, .23, .33);
  add(g, new T.TorusGeometry(.026, .006, 10, 36).rotateY(Math.PI / 2), logo, .155, -.053);
  add(g, new T.CapsuleGeometry(.006, .056, 5, 10), logo, .155, -.025, .026);
  const strut = new T.CatmullRomCurve3([new T.Vector3(.087, .117, 0), new T.Vector3(.077, .16, 0), new T.Vector3(.045, .224, 0), new T.Vector3(.024, h + .032, 0)]);
  add(g, new T.TubeGeometry(strut, 22, .027, 16), m.shell);
  cushion(g, m, r * .96, h * .97, -.103, .063);
}

// Smooth, asymmetric XM6 cup and round lower touch plateau with an
// exposed telescoping joint extending down over the shell.
function xm6(g: T.Group, m: Parts, r: number, h: number) {
  const shape = lathe(profile([[0, -.082], [r * .91, -.082, .022], [r, -.02, .044], [r, .057, .03], [r * .81, .125, .032], [.14, .149, .017], [0, .149]]));
  shape.rotateZ(-Math.PI / 2).scale(1, h / r, 1);
  const p = shape.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), x = p.getX(i);
    p.setXYZ(i, x - .061 * Math.max(0, y / h), y - .035 * Math.max(0, x / .15), p.getZ(i) * (1 - .054 * y / h));
  }
  shape.computeVertexNormals();
  add(g, shape, m.shell);
  disc(g, .145, .148, .006, new T.MeshStandardMaterial({color:0x333435, emissive:0x202020, roughness:.83}), .148).position.y = -.055;
  add(g, new T.CylinderGeometry(.034, .036, .158, 28), m.shell, .082, h - .018);
  add(g, new T.CylinderGeometry(.035, .035, .009, 28), m.seam, .082, h + .04);
  add(g, new T.CylinderGeometry(.029, .031, .104, 28), satin(0x343436, .38), .082, h + .104);
  cushion(g, m, r, h, -.101, .059);
}

// CH530 has a concentric on-ear driver and a narrow C-shaped yoke.
function ch530(g: T.Group, m: Parts, r: number) {
  disc(g, r, 0, .142, m.shell);
  disc(g, r * .949, .075, .014, m.seam);
  disc(g, r * .885, .09, .034, m.shell);
  const back = add(g, new T.SphereGeometry(1, 48, 20), m.shell, .106);
  back.scale.set(.016, r * .865, r * .865);
  add(g, new T.TorusGeometry(r * .895, .018, 12, 44, Math.PI * .998).rotateY(Math.PI / 2), m.shell, .089);
  add(g, block(.058, .107, .091, .022), m.shell, .071, r + .009);
  cushion(g, m, r, r, -.108, .055);
}

export function headset(k: Kit) {
  const { variant, spec } = k.fit;
  const bose = variant === 'green', b = variant === 'beats', small = variant === 'on-ear';
  const [width, height, depth] = spec?.mm ?? (small ? [168, 187, 75] : [168, 191, 86]);
  const r = depth / height / 2, h = bose ? .275 : b ? .236 : small ? r : .261;
  const color = bose ? 0x394932 : b ? 0x29292b : small ? 0x494e4e : 0x292a2b;
  const m: Parts = { shell: satin(color, .09, .59), foam: b ? weave(k, 0x242223, 92, 33) : satin(bose ? 0x344431 : small ? 0x393d3e : 0x1e1f20, 0, .86), seam: satin(0x101012) };
  if (m.shell instanceof T.MeshPhysicalMaterial) {
    m.shell.emissive.setHex(bose ? 0x131911 : small ? 0x303534 : b ? 0x111013 : 0x171719);
    m.shell.specularIntensity = .32;
  }
  const arc = new T.Group(); arc.name = 'headband'; k.group.add(arc);
  const arms: T.Group[] = [];
  const band: Sweep = ribbon(arc, m.shell, b ? .027 : small ? .069 : bose ? .069 : .059, b ? .027 : small ? .022 : bose ? .019 : .042, false);
  const cushionBand = small || b || bose ? ribbon(arc, m.foam, b ? .081 : .063, b ? .034 : .025, false) : null;
  const tilt = bose ? .47 : b ? .39 : small ? .19 : .314;
  if (b) {
    const cloth = arc.children[1] as T.Mesh;
    const uv = [];
    for (let i = 0; i <= 80; i++) for (let j = 0; j < 16; j++) uv.push(i / 80, j / 16);
    cloth.geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  }
  for (const side of [-1, 1]) {
    const arm = new T.Group(); arms.push(arm); k.group.add(arm);
    const swivel = new T.Group(); swivel.name = 'swivel'; arm.add(swivel);
    const cup = new T.Group(); cup.scale.x = side; cup.rotation.z = -side * tilt;
    cup.position.set(-side * Math.sin(tilt) * h, -h * Math.cos(tilt), 0);
    // Yaw about the centreline of the fork or slider, even when
    // the earpiece has a substantial resting cant.
    const joint = bose ? .015 : b ? .023 : small ? .062 : .082;
    swivel.position.x = side * joint;
    cup.position.x -= side * joint;
    swivel.add(cup);
    if (bose) {
      quiet(cup, m, r, h);
      if (!k.fit.skin && typeof document !== 'undefined') {
        const name = inscription(k, cup, 'BOSE', '#adb1a3', .153, .036, .67);
        name.position.set(.156, -.016, 0);
        name.rotation.y = Math.PI / 2;
        if (side < 0) name.scale.x = -1;
      }
    }
    else if (b) beats(cup, m, r, h);
    else if (small) ch530(cup, m, r);
    else xm6(cup, m, r, h);
    if (!bose && !b && !small) {
      // Keep the telescoping lower stem seated under its sleeve.
      add(arm, new T.CylinderGeometry(.036, .033, .081, 28), m.shell, side * .082, .117);
      if (!k.fit.skin && typeof document !== 'undefined') {
        const name = inscription(k, cup, 'SONY', '#cec49b', .066, .017);
        name.rotation.set(0, Math.PI / 2, -Math.PI / 2, 'YXZ');
        name.position.set(.118, h - .015, 0);
      }
    }
    if (!bose && !b && !small) {
      const pin = new T.Vector3(.082,h+.103,0);
      pin.multiply(cup.scale).applyEuler(cup.rotation).add(cup.position);
      const collar = new T.Vector3(0,.119,0);
      const connector = new T.LineCurve3(pin, collar);
      add(swivel, new T.TubeGeometry(connector, 4, .028, 16),m.shell);
    }
    if (bose || small) {
      add(arm, block(small ? .061 : .048, .113, .119, .02), m.shell, side * (small ? .062 : .015), .058);
      if (small && !k.fit.skin && typeof document !== 'undefined') {
        const name = inscription(k, arm, 'SONY', '#252728', .121, .028);
        name.rotation.set(0, side * Math.PI / 2, -Math.PI / 2, 'YXZ');
        name.position.set(side * .095, .042, 0);
      }
      add(arm, block(.052, .009, .12, .004), m.seam, side * (small ? .062 : .015), .095);
    }
    if (side === 1) {
      const key = add(cup, block(.032, .026, .056, .012), m.shell, .025, -h + .006, .006);
      if (bose) key.position.set(.155, .074, .023);
      const origin = key.position.clone();
      k.joints.push(new Motion(k.host, key, 'Press key', t => { key.position.copy(origin); if (bose) key.position.x -= t * .006; else key.position.y += t * .006; }, 32, true));
    }
    k.joints.push(new Motion(k.host, swivel, 'Swivel ear cup', t => { swivel.rotation.y = side * t * (b ? .19 : small ? 1.26 : 1.33); }, 13));
  }
  let last = -1;
  k.joints.push(new Motion(k.host, arc, 'Flex headband', t => {
    if (last === t) return;
    last = t;
    const span = width / height / 2 - (bose ? .023 : b ? .038 : small ? .038 : .031) + t * .056;
    const base = 2 * h + (bose ? .083 : b ? .017 : small ? .098 : .122);
    const top = (b ? .973 : small ? .978 : bose ? .981 : .954) - t * .048;
    function bow(pad: boolean): Strap {
      return (u, z, v) => {
        const q = (u - .5) * Math.PI * (pad ? (b ? .656 : .527) : 1), s = Math.sin(q), c = Math.cos(q);
        const flare = b ? .011 : bose ? .019 : small ? .026 : .003;
        const x = span * s * (1 + flare * (1 - c * c) * c * 3);
        const lift = small ? .89 : bose ? .93 : b ? .97 : .89;
        const offset = pad ? (b ? .053 : .034) : 0;
        const taper = pad ? Math.min(1, Math.sqrt(22 * Math.min(u, 1 - u))) : 1;
        const edge = pad ? v * taper - offset * (.65 + .35 * taper) : v;
        return [x + edge * s, base + (top - base) * c ** lift + edge * c, -z * taper * (b && !pad ? 1 : 1 - .17 * s * s)];
      };
    }
    band(bow(false)); cushionBand?.(bow(true));
    arms.forEach((arm, i) => arm.position.set((2 * i - 1) * (span - (bose ? .015 : b ? .023 : small ? .062 : .082)), 2 * h, 0));
  }, 10));
  return k.item(1.68);
}
