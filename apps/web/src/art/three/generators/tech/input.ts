import * as T from 'three';
import { badge } from './devices';
import { loft } from '../shape';
import { add, block, Kit, Motion, satin } from './kit';

export function pedal(k: Kit) {
  const { fit, group: g } = k;
  const w = fit.width;
  const [width, height, depth] = fit.spec!.mm;
  const length = depth * w / width;
  // The height spec is at the rear. Incline the platform, keeping
  // the foot and the stroke vertical relative to the pedal bed.
  const rise = height * w / width - .32;
  const tilt = Math.atan2(rise, length) + Math.acos(.718 / Math.hypot(length, rise));
  const projection = Math.cos(tilt) + rise / length * Math.sin(tilt);
  const bed = new T.Group();
  bed.matrixAutoUpdate = false;
  bed.matrix.makeRotationX(-tilt).multiply(new T.Matrix4().makeShear(0, 0, 0, rise / length, 0, 0));
  bed.matrix.setPosition(0, 0, .69);
  g.add(bed);
  function wedge(width: number, h: number, d: number, x: number, y: number) {
    const geo = block(width, h, d, Math.min(0.143, width * 0.275));
    const p = geo.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const taper = 1 - 0.115 * (y + p.getY(i)) / length - 0.046 * T.MathUtils.smoothstep((y + p.getY(i)) / length, 0.82, 1);
      p.setX(i, (x + p.getX(i)) * taper + 0.023 * (y + p.getY(i)) / length);
    }
    geo.computeVertexNormals();
    return geo;
  }
  add(bed, wedge(w, length, 0.053, 0, length / 2), satin(0x101012), 0, length / 2, 0.0265);
  for (const side of [-1, 1]) {
    add(bed, wedge(0.017, length - 0.014, 0.19, side * 0.291 * w, length / 2), satin(0x131316), 0, length / 2, 0.095);
  }
  for (const side of [-1, 1]) add(bed, block(0.401, 0.112, 0.026, 0.039), satin(0x141415), side * 0.393 * w, 0.06, -0.01);
  const top = 0.297;

  for (const i of [-1, 0, 1]) {
    const hinge = new T.Group();
    hinge.position.set(0, length - 0.014, 0.098);
    bed.add(hinge);
    add(bed, new T.CylinderGeometry(0.033, 0.033, 0.193, 24).rotateZ(Math.PI / 2), satin(0x141418), i * w * 0.345, length - 0.111, 0.076);
    const x = i * w * 0.395, wide = w * (i ? 0.192 : 0.57);
    const panel = add(hinge, wedge(wide, length - 0.048, 0.192, x, length / 2), satin(0x101013, 0.01, 0.86), 0, -length / 2 + 0.014, 0.096);
    add(panel, wedge(wide - 0.067, length - 0.139, 0.009, x, length / 2), satin(i ? 0x303032 : 0x323235, 0.01, 0.88), 0, 0, 0.099);
    if (!i) {
      const print = new T.Group();
      print.position.y = -length / 2 - (top + .027) * Math.sin(tilt) / projection;
      print.scale.y = 1.006 / projection;
      panel.add(print);
      k.lettering(() => [0.104, 0, 1], fit.art, print);
    }
    k.joints.push(new Motion(k.host, hinge, 'Press a pedal', t => { hinge.rotation.x = 0.034 * t; }, 20, true));
  }
  g.position.y = 0.018;
  return k.item(1);
}

function height(y: number) {
  return 0.059 + 0.253 * Math.pow(Math.max(0.0001, Math.sin(Math.PI * y ** 0.73)), 0.63);
}
export function mouse(k: Kit) {
  const { fit, group: g } = k;
  const rows = fit.profile!.map(([a, y]) => {
    const b = height(y) / 2;
    return { a, b, y, c: 0, rx: Math.min(a * 0.92, 0.156), rz: b };
  });
  const shell = loft(rows, { foot: 0, top: 1 });
  const p = shell.attributes.position!;
  for (let i = 0; i < p.count; i++)p.setZ(i, p.getZ(i) + height(p.getY(i)) / 2);
  shell.computeVertexNormals();
  const white = new T.MeshPhysicalMaterial({ color: 0xe8e8e8, roughness: 0.53, emissive: 0xdfdfde, emissiveIntensity: 0.59 });
  add(g, shell, white);
  // Trace over the domed palm rest. Follow the same elliptical sections.
  k.lettering((x, y) => {
    const above = Math.max(1, rows.findIndex(r => r.y >= y));
    const l = rows[above - 1]!, r = rows[above]!;
    const a = T.MathUtils.lerp(l.a, r.a, (y - l.y) / (r.y - l.y));
    const rx = Math.min(a * 0.92, 0.156);
    const s = T.MathUtils.clamp((Math.abs(x) - a + rx) / rx, 0, 1);
    return [height(y) * 0.5 * (1 + Math.sqrt(1 - s * s)), s * Math.sign(x), Math.sqrt(1 - s * s)];
  });
  const slot = add(g, block(0.064, 0.155, 0.046, 0.021), satin(0x101114), 0, 0.834, height(0.834) - 0.018);
  slot.rotation.x = -0.55;
  const wheel = new T.Group();
  wheel.position.set(0, 0.834, height(0.834) - 0.018);
  g.add(wheel);
  add(wheel, new T.CylinderGeometry(0.074, 0.074, 0.05, 60).rotateZ(Math.PI / 2), satin(0xc3b9b1));
  const tread = new T.InstancedMesh(new T.BoxGeometry(0.048, 0.002, 0.003), satin(0x938881), 60);
  for (let i = 0; i < 60; i++) {
    const m = new T.Matrix4().makeRotationX(i * Math.PI / 30);
    tread.setMatrixAt(i, m.multiply(new T.Matrix4().makeTranslation(0, 0, 0.074)));
  }
  wheel.add(tread);
  k.joints.push(new Wheel(k.host, wheel, 'Scroll', t => { wheel.rotation.x = t; }, 23, true));
  for (const side of [-1, 1]) {
    // A key flexes from its heel. The ruled surface follows the arch of
    // the shell up to the wheel opening and down to the side gutter.
    const nx = 24, ny = 40;
    const geo = new T.PlaneGeometry(1, 1, nx, ny);
    const points = geo.attributes.position!;
    for (let j = 0; j <= ny; j++) {
      const y = 0.985 - 0.424 * j / ny;
      const above = rows.findIndex(r => r.y >= y);
      const l = rows[above - 1]!, r = rows[above]!;
      const a = T.MathUtils.lerp(l.a, r.a, (y - l.y) / (r.y - l.y));
      const rx = Math.min(a * 0.92, 0.156);
      const gap = 0.002 + 0.032 * (1 - T.MathUtils.smoothstep(Math.abs(y - 0.834), 0.075, 0.082));
      for (let i = 0; i <= nx; i++) {
        const x = T.MathUtils.lerp(gap, a * 0.928, i / nx);
        const s = Math.max(0, (x - a + rx) / rx);
        const z = height(y) * 0.5 * (1 + Math.sqrt(1 - s * s));
        points.setXYZ(j * (nx + 1) + i, x, y, z + 0.008);
      }
    }
    // Return the perimeter to the housing to give the cap its edge.
    const vertices = Array.from(points.array);
    const indices = Array.from(geo.index!.array);
    const ring: number[] = [];
    for (let i = 0; i < nx; i++)ring.push(i);
    for (let j = 0; j < ny; j++)ring.push(j * (nx + 1) + nx);
    for (let i = nx; i > 0; i--)ring.push(ny * (nx + 1) + i);
    for (let j = ny; j > 0; j--)ring.push(j * (nx + 1));
    const start = points.count;
    ring.forEach((v, i) => {
      vertices.push(points.getX(v), points.getY(v), points.getZ(v) - 0.012);
      const j = (i + 1) % ring.length;
      indices.push(v, ring[j]!, start + i, ring[j]!, start + j, start + i);
    });
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.deleteAttribute('uv');
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const plate = add(g, geo, white);
    plate.scale.x = side;
    k.joints.push(new Motion(k.host, plate, 'Click', t => { plate.position.z = -0.005 * t; }, 31, true));
  }
  return k.item(1.23);
}

// Unbounded wheel travel, with the last bit of momentum settling at a detent.
class Wheel extends Motion {
  override grab(hit: T.Intersection) {
    let own = false;
    hit.object.traverseAncestors(o => { own ||= o === this.part; });
    if (!own) return null;
    const start = this.t;
    return {
      move: (_ray: T.Ray, _dx: number, dy: number) => { this.held = start + dy / 30; if (this.host.reduced) this.t = this.held; },
      end: (tap: boolean) => {
        const tick = Math.PI / 10;
        const stop = tap ? start + tick : Math.round(((this.held ?? start) + this.speed * 0.064) / tick) * tick;
        this.held = null;
        this.set(stop);
      }
    };
  }
  override step(dt: number) {
    const target = this.held ?? this.goal;
    this.speed += ((target - this.t) * 640 - 40 * this.speed) * dt;
    this.t += this.speed * dt;
    if (Math.abs(target - this.t) < 0.0005 && Math.abs(this.speed) < 0.01) { this.t = target; this.speed = 0; }
  }
}

export function trackpad(k: Kit) {
  const [width, height, length] = k.fit.spec!.mm;
  const w = width / length, t = height / length;
  const pad = k.group;
  const base = block(w, 1, t - .012, .094);
  const p = base.attributes.position!;
  const low = 4.9 / length;
  for (let i = 0; i < p.count; i++) {
    const f = (p.getZ(i) + (t - .012) / 2) / (t - .012);
    p.setZ(i, f * (low - .012 + (t - low) * (.5 + p.getY(i))));
  }
  base.computeVertexNormals();
  add(pad, base, satin(0xc0c2c4, .25), 0, 0, 0).rotation.x = -Math.PI / 2;
  const glass = new T.MeshPhysicalMaterial({ color: 0xd5dce6, emissive: 0xcdd5e3, emissiveIntensity: .5, roughness: .33 });
  add(pad, block(w - .002, 1, .012, .093), glass, 0, (low + t) / 2 - .006, 0).rotation.x = -Math.PI / 2 + Math.atan(t - low);
  add(pad, block(.076, .022, .002, .01), satin(0x222328), 0, t * .48, -.501);
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(pad, new T.CylinderGeometry(.033, .03, .006, 24), satin(0xc7c8ca), x * (w / 2 - .079), -.002, z * .421);
  const power = add(pad, block(.051, .021, .003, .01), satin(0x337741), w / 2 - .137, t * .45, -.5);
  const slider = add(pad, block(.029, .021, .005, .01), satin(0xbababc), power.position.x + .012, t * .45, -.503);
  k.joints.push(new Motion(k.host, slider, 'Slide power switch', t => { slider.position.x = power.position.x + .012 - .024 * t; }, 23));
  pad.position.y = .006;
  return k.item(1.4);
}

export function shellMouse(k: Kit) {
  const [width, , length] = k.fit.spec!.mm;
  const w = width / length;
  // One plan and one arched lip for both halves, solved together with the camera from the photo's outline and its dark seam.
  const plan = (v: number) => w / 2 * Math.pow(Math.max(0, 1 - Math.abs(v) ** 4.3981), 0.2501);
  const edge = (v: number) => 0.1502 - 0.0909 * v * v - 0.0035 * v ** 4 - 0.0150 * v ** 6 + 0.0014 * v ** 3;
  // The lip reaches a little further down at both ends.
  const seam = (v: number) => edge(v) - 0.0260 * Math.min(.88, Math.max(0, v)) ** 13.4483 - 0.0007 * Math.max(0, -v) ** 3.0000;
  const roof = (v: number, s: number) => edge(v) + 0.0184 + 0.0332 * Math.pow(Math.max(0, 1 - Math.abs(v) ** 2.1449), 0.5509) * (1 - s * s);
  const belly = (v: number) => Math.min(0.0115 + 0.0315 * Math.abs(v) ** 13.3250, seam(v) - .002);
  const sheet = (m: number, out: boolean, at: (v: number, i: number) => [number, number, number]) => {
    const n = 88, p: number[] = [], ix: number[] = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= m; i++) {
      p.push(...at(Math.sin((j / n - .5) * Math.PI), i));
      if (j < n && i < m) { const a = j * (m + 1) + i; if (out) ix.push(a, a + m + 1, a + 1, a + 1, a + m + 1, a + m + 2); else ix.push(a, a + 1, a + m + 1, a + 1, a + m + 2, a + m + 1); }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(p, 3)); geo.setIndex(ix); geo.computeVertexNormals();
    return geo;
  };
  const finish = (upper: boolean) => new T.MeshPhysicalMaterial({ color: upper ? 0xe3e8f1 : 0xbfc1c6, metalness: upper ? .06 : .31, roughness: upper ? .23 : .44, emissive: upper ? 0xd5dce6 : 0xa7a8ab, emissiveIntensity: upper ? .51 : .38 });
  const top = finish(true), metal = finish(false), gap = .001;
  // Aluminium: down one side, under, and up the other.
  add(k.group, sheet(40, true, (v, i) => { const q = i / 40 * Math.PI, c = Math.cos(q); return [-plan(v) * Math.sign(c) * Math.abs(c) ** 0.6344, seam(v) - gap - (seam(v) - gap - belly(v)) * Math.sin(q) ** 1.4000, -v / 2]; }), metal);
  // The dark line between the halves.
  const dark = new T.MeshStandardMaterial({ color: 0x2a2b2e, roughness: .8 });
  for (const s of [-1, 1]) add(k.group, sheet(1, false, (v, i) => [s * (plan(v) * .985 - .001), seam(v) + (s > 0 ? 1 - 2 * i : 2 * i - 1) * gap * 1.5, -v * .494]), dark).userData.unprinted = true;
  // Touch surface: its upright lip, then the crown.
  const cap = new T.Group(); k.group.add(cap);
  add(cap, sheet(30, false, (v, i) => { const s = Math.sin((i / 30 - .5) * Math.PI); return [s * plan(v), roof(v, s), -v / 2]; }), top);
  for (const s of [-1, 1]) add(cap, sheet(2, false, (v, i) => { const u = (s > 0 ? 2 - i : i) / 2; return [s * plan(v), seam(v) + gap + (edge(v) + 0.0184 - seam(v) - gap) * u, -v / 2]; }), top);
  // Cut fine enough to follow the crown.
  let mark = badge().toNonIndexed();
  for (let round = 0; round < 3; round++) {
    const a = mark.attributes.position!, p: number[] = [], at = (i: number) => [a.getX(i), a.getY(i)] as const, mid = (q: readonly [number, number], r: readonly [number, number]) => [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2] as const;
    for (let i = 0; i < a.count; i += 3) {
      const [q, r, s] = [at(i), at(i + 1), at(i + 2)], [x, y, z] = [mid(q, r), mid(r, s), mid(s, q)];
      for (const o of [q, x, z, x, r, y, z, y, s, x, y, z]) p.push(o[0], o[1], 0);
    }
    mark = new T.BufferGeometry(); mark.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  }
  const logo = mark;
  const points = logo.attributes.position!;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), v = 2 * (points.getY(i) - .255);
    points.setXYZ(i, x, roof(v, x / plan(v)) + .0006, -v / 2);
  }
  logo.computeVertexNormals();
  add(cap, logo, satin(0xb4b9be, .29));
  const ink = satin(0x1a1b1d);
  for (const s of [-1, 1]) add(k.group, block(.041, 0.7210, .018, .02), ink, s * 0.1001, 0.0132, -0.0174).rotation.x = -Math.PI / 2;
  add(k.group, new T.CylinderGeometry(.031, .031, .006, 28), ink, 0, .012, .318);
  add(k.group, new T.CylinderGeometry(.019, .019, .005, 28), satin(0x2b2e3a), 0, .008, .318);
  add(k.group, block(.079, .024, .01, .012), ink, 0, .015, -.32).rotation.x = Math.PI / 2;
  add(k.group, block(.02, .049, .004, .01), satin(0x33784c), -.069, .013, .318).rotation.x = Math.PI / 2;
  const toggle = add(k.group, block(.019, .026, .008, .009), satin(0xb2b3b4), -.069, .01, .33);
  toggle.rotation.x = Math.PI / 2;
  k.joints.push(new Motion(k.host, toggle, 'Slide power switch', t => { toggle.position.z = .33 - .024 * t; }, 24));
  k.joints.push(new Motion(k.host, cap, 'Click mouse', t => { cap.rotation.x = .002 * t; cap.position.y = -.00086 * t; }, 28, true));
  return k.item(1.3);
}
