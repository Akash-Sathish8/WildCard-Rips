import * as T from 'three';
import { Kit, Motion, add, block, disc, satin } from './kit';
import { housing } from './oblique';
import { ribbon } from './wear';

function braid(k: Kit, strip: T.Mesh, m: T.MeshStandardMaterial) {
  const p = strip.geometry.attributes.position!, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const a = i % 16 * Math.PI / 8;
    uv[i * 2] = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** .38 * 6.5;
    uv[i * 2 + 1] = Math.floor(i / 16) * .846;
  }
  strip.geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  const d = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 4096; i++) {
    const u = (i % 64) * Math.PI / 32, v = Math.floor(i / 64) * Math.PI / 32;
    const l = 155 + 57 * Math.sin(u + v) + 40 * Math.sin(u - v);
    d.set([l, l, l, 255], 4 * i);
  }
  const map = new T.DataTexture(d, 64, 64);
  map.wrapS = map.wrapT = T.RepeatWrapping; map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter; map.generateMipmaps = true; map.needsUpdate = true;
  k.textures.push(map); m.map = map; m.bumpMap = map; m.bumpScale = .00096;
}

export function band(k: Kit) {
  const { fit, group: g } = k, trace = fit.wrist!;
  const watch = fit.variant === 'ultra', woven = fit.variant === 'woven', wide = fit.variant === 'wide';
  const [width, height, depth] = fit.spec!.mm;
  const length = height / (trace.case[3]! - trace.case[1]!);
  const w = width / length, h = height / length, d = depth / length, a = trace.bandWidth / length;
  const thickness = watch ? .021 : woven ? .025 : .019;
  const rubber = satin(watch ? 0xc7a579 : woven ? 0x434448 : wide ? 0x414040 : 0x232827, 0, .87);
  const metal = satin(watch ? 0xc6bbae : wide ? 0x373738 : 0x2c2d30, .41, .49);
  const black = satin(0x07070a, .04, .25);
  const strap = new T.Group(); strap.name = 'strap'; g.add(strap);
  const sweep = ribbon(strap, rubber, a / 2, thickness, woven);
  if (woven || watch) braid(k, strap.children[0] as T.Mesh, rubber);
  // A fixed front chord connects the lugs. Compress only the free
  // length so the curved back and keeper move together under the finger.
  const ry = .5 - thickness;
  const span = trace.loop[9]![2]! - trace.loop[9]![1]!;
  const R = watch ? .422 : wide ? .436 : woven ? .419 : .416;
  const start = woven ? 0 : Math.asin((h * .5 - (watch ? .021 : .044)) / ry);
  const anchor = R * Math.cos(start);
  const front = woven ? R - .073 - d / 2 : anchor + d * .16;
  const round = Math.min(w * trace.radius, h * .27);
  add(g, housing(w, h, d, round, watch ? .044 : .057), metal, 0, .5, front);
  if (!woven) for (const sign of [-1, 1]) {
    const lug = add(g, block(a + .016, .086, d * .66, .035), watch ? metal : rubber, 0, .5 + sign * (h * .5 - .016), anchor - .018);
    lug.rotation.x = -sign * .34;
  }
  const base = front - d / 2;
  disc(g, w * .326, .018, 0x18191b, 0, .5, base - .005);
  disc(g, w * .217, .007, 0x0c1011, 0, .5, base - .017);
  for (const x of [-1, 1]) for (const y of [-1, 1]) disc(g, w * .046, .003, 0x27312c, x * w * .095, .5 + y * w * .093, base - .022);
  if (!woven) {
    const face = front + d / 2;
    const gw = w * (watch ? .907 : wide ? .918 : .762), gh = h * trace.screen[3]! / (trace.case[3]! - trace.case[1]!);
    add(g, block(gw, gh, .015, Math.min(gw * .431, round * .945)), black, 0, .5, face + .002);
    const print = new T.Group(); print.position.y = .5 - gh / 2; print.scale.set(gw, gh, 1);
    g.add(print); k.lettering(() => [face + .0097, 0, 1], fit.art, print);
    if (watch) {
      add(g, block(.041, .38, .098, .02), metal, w / 2, .506, front);
      const crown = add(g, new T.CylinderGeometry(.061, .061, .057, 48), metal, w / 2 + .025, .59, front);
      crown.rotation.z = -Math.PI / 2;
      add(crown, new T.TorusGeometry(.047, .004, 8, 36), satin(0xf57218), 0, .029).rotation.x = Math.PI / 2;
      for (let i = 0; i < 30; i++) {
        const q = i * Math.PI / 15;
        add(crown, new T.CylinderGeometry(.003, .003, .044, 6), metal, .061 * Math.sin(q), 0, .061 * Math.cos(q));
      }
      k.joints.push(new Motion(k.host, crown, 'Press crown', t => { crown.position.x = w / 2 + .025 - t * .008; }, 25, true));
      const action = add(g, block(.014, .142, .051, .007), satin(0xe05a14), -w / 2, .5, front);
      k.joints.push(new Motion(k.host, action, 'Press action key', t => { action.position.x = -w / 2 + t * .005; }, 28, true));
    }
    const s = wide || watch ? 1 : -1, at = s * (w / 2 + (watch ? .024 : .003));
    const key = add(g, block(.017, watch ? .143 : .216, d * .423, .008), watch ? metal : black, at, watch ? .394 : .5, front);
    k.joints.push(new Motion(k.host, key, 'Press side key', t => { key.position.x = at - s * .005 * t; }, 28, true));
  }
  const hardware = new T.Group(); strap.add(hardware);
  const keeper = new T.Group(); strap.add(keeper);
  const frame = (group: T.Group, dy: number, mat: T.Material) => {
    const path = new T.Shape();
    const half = a / 2 + .019;
    path.moveTo(-half, -dy); path.lineTo(half, -dy); path.lineTo(half, dy); path.lineTo(-half, dy); path.closePath();
    const hole = new T.Path();
    hole.moveTo(-a / 2, -thickness); hole.lineTo(-a / 2, thickness); hole.lineTo(a / 2, thickness); hole.lineTo(a / 2, -thickness); hole.closePath();
    path.holes.push(hole);
    add(group, new T.ExtrudeGeometry(path, { depth: .054, bevelSegments: 3, bevelSize: .004, bevelThickness: .005 }), mat, 0, .027).rotation.x = -Math.PI / 2;
  };
  if (woven || watch) frame(hardware, thickness + .014, metal);
  else {
    frame(hardware, thickness + .023, wide ? rubber : metal);
    frame(keeper, thickness + .014, rubber);
    add(hardware, block(.056, .044, .015, .015), metal, 0, 0, -thickness - .021);
  }
  const mark = watch || woven ? [] : Array.from({ length: 12 }, () => add(strap, block(.069, .021, .003, .01), black));
  let last = -1;
  k.joints.unshift(new Motion(k.host, strap, 'Flex strap', t => {
    if (last === t) return;
    last = t;
    const point = (angle: number, x: number, v: number): [number, number, number] => {
      const c = Math.cos(angle), s = Math.sin(angle);
      // The textile runs flat across the screenless sensor. Its
      // curved ends leave the front of the capsule completely covered.
      const flat = woven && c > 0;
      const z = flat ? Math.min(R * c, R - .054) : R * c;
      const stretch = flat ? Math.max(0, 1 - c / .835) : 1 - c / Math.cos(start);
      const bow = Math.min(1, stretch);
      return [x, .5 + (ry + .034 * t * bow - v) * s, z - v * c + .052 * t * stretch * span];
    };
    sweep((u, x, v) => point(start + u * (2 * Math.PI - 2 * start), x, v));
    const angle = woven ? .761 : watch ? 4.04 : wide ? 3.386 : Math.PI + .116;
    hardware.position.set(...point(angle, 0, 0)); hardware.rotation.x = -angle;
    keeper.position.set(...point(angle - .291, 0, 0)); keeper.rotation.x = -(angle - .291);
    mark.forEach((m, i) => {
      const q = Math.PI + .344 + (i % 6) * .149;
      m.position.set(...point(q, 0, (i < 6 ? 1 : -1) * thickness)); m.rotation.x = -q;
    });
  }, 12));
  return k.item(1.28);
}
