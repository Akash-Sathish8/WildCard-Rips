import * as T from 'three';
import { loopsOf } from '../shape';
import { add, block, disc, Kit, Motion, satin } from './kit';

function screen(k: Kit, parent: T.Group, w: number, h: number, y: number, z: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(1.024, 1.024);
  ctx.fillStyle = '#030508';
  ctx.fillRect(0, 0, 1000, 1000);
  if (k.fit.variant === 'mini') {
    const bg = ctx.createLinearGradient(900, 0, 140, 970);
    bg.addColorStop(0, '#20323e'); bg.addColorStop(1, '#040308');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 1000, 1000);
  }
  for (const a of k.fit.art!) {
    ctx.fillStyle = a.color;
    if (k.fit.ramps) {
      const vertical = k.fit.variant === 'mini';
      const gradient = ctx.createLinearGradient(0, 0, vertical ? 0 : 1000, vertical ? 1000 : 0);
      k.fit.ramps[k.fit.art!.indexOf(a)]!.forEach((c, j) => gradient.addColorStop(.1 + .2 * j, c));
      ctx.fillStyle = gradient;
    }
    if (k.fit.ramps) {
      // Round simplification corners with an inscribed quadratic.
      // Cap the trim so that narrow highlights keep their sharp tips.
      const layer = new Path2D();
      for (const loop of loopsOf(a.path)) {
        loop.forEach(([x, y], j) => {
          const [px, py] = loop[(j + loop.length - 1) % loop.length]!;
          const [nx, ny] = loop[(j + 1) % loop.length]!;
          const trim = Math.min(.34, 22 / Math.max(1, Math.hypot(x - px, y - py), Math.hypot(x - nx, y - ny)));
          const u = x + (px - x) * trim, v = y + (py - y) * trim;
          if (!j) layer.moveTo(u, v);
          else layer.lineTo(u, v);
          layer.quadraticCurveTo(x, y, x + (nx - x) * trim, y + (ny - y) * trim);
        });
        layer.closePath();
      }
      ctx.fill(layer, 'evenodd');
    } else ctx.fill(new Path2D(a.path), 'evenodd');
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = k.fit.ramps ? 'blur(2.2px)' : k.fit.dark ? 'blur(2.3px)' : 'blur(3.2px)';
  ctx.drawImage(canvas, 0, 0);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  k.textures.push(map);
  const geo = block(w, h, .0018, .024), p = geo.attributes.position!, uv = geo.attributes.uv!;
  for (let i = 0; i < p.count; i++)uv.setXY(i, p.getX(i) / w + .5, p.getY(i) / h + .5);
  add(parent, geo, new T.MeshBasicMaterial({ map, toneMapped: false }), 0, y, z);
}
/** A camera hump that rises softly from the back: nested rounded outlines on an S curve, closed by a flat top. */
function plateau(w: number, h: number, r: number, rise: number, skirt: number) {
  const steps = 18, rows = 14, pos: number[] = [], index: number[] = [], ring = 4 * (steps + 1);
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, inset = skirt * t, z = rise * t * t * t * (t * (6 * t - 15) + 10), q = r - inset;
    for (let i = 0; i < 4; i++) for (let s = 0; s <= steps; s++) {
      const a = (i + s / steps) * Math.PI / 2;
      pos.push((i === 0 || i === 3 ? 1 : -1) * (w / 2 - r) + q * Math.cos(a), (i < 2 ? 1 : -1) * (h / 2 - r) + q * Math.sin(a), z);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < ring; i++) {
    const a = j * ring + i, b = j * ring + (i + 1) % ring;
    index.push(a, b, b + ring, a, b + ring, a + ring);
  }
  pos.push(0, 0, rise);
  for (let i = 0; i < ring; i++) index.push(rows * ring + i, rows * ring + (i + 1) % ring, pos.length / 3 - 1);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function slab(k: Kit) {
  const { fit, group: g } = k;
  const phone = fit.kind === 'phone', black = fit.dark;
  const mini = fit.variant === 'mini';
  const w = fit.width, d = fit.depth!.value, r = phone ? fit.mark ? k.fit.round ?? .081 : .081 : mini ? .071 : .054;
  const glass = satin(0x05060a, .3, .18);
  const finish = phone ? black ? 0x343435 : 0xeadff3 : mini ? 0x41474f : 0x888486;
  const rail = satin(phone ? black ? 0x19191a : 0xbaaec4 : 0x85888b, .62, .25);
  const rear = new T.MeshPhysicalMaterial({ color: finish, emissive: finish, emissiveIntensity: .39, roughness: .38, specularIntensity: .09 });
  if (phone && black) {
    rear.onBeforeCompile = shader => {
      shader.vertexShader = 'varying float elevation;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n elevation=position.y;');
      shader.fragmentShader = 'varying float elevation;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight*=.31+1.45*smoothstep(-.33,.14,elevation);\n#include <opaque_fragment>');
    };
  }
  const sign = phone ? 1 : -1;
  const fine = fit.mark ? 24 : undefined;
  add(g, block(w, 1, d - .004, r, fine), rail, 0, .5);
  add(g, block(w - .008, .992, .003, r - .004, fine), rear, 0, .5, sign * (d / 2 - .0015));
  add(g, block(w - .007, .993, .003, r - .004, fine), glass, 0, .5, -sign * (d / 2 - .0015));
  const back = new T.Group();
  if (!phone) {
    back.rotation.y = Math.PI;
    screen(k, g, w * .89, .922, .5, d / 2 + .0009);
    disc(g, .004, .001, 0x151522, w * .475, .5, d / 2 + .0004);
  } else {
    const logo = new T.Group();
    logo.scale.x = 1.48;
    logo.position.set(-.023, .014, 0);
    g.add(logo);
    k.lettering(() => [d / 2, 0, 1], fit.art, logo);
    if (fit.mark) {
      // Black glass mark, a little lighter at its top and left, as in the photo.
      const [mx, my, ms] = fit.mark, geo = badge();
      geo.computeBoundingBox();
      const p = geo.attributes.position!, { min, max } = geo.boundingBox!, tone = new Float32Array(p.count * 3), mix = new T.Color();
      for (let i = 0; i < p.count; i++) mix.setScalar((21 + 12 * (p.getY(i) - min.y) / (max.y - min.y) - 7 * (p.getX(i) - min.x) / (max.x - min.x)) / 255).convertSRGBToLinear().toArray(tone, i * 3);
      geo.setAttribute('color', new T.BufferAttribute(tone, 3));
      const m = add(g, geo, new T.MeshBasicMaterial({ vertexColors: true }), mx, my, d / 2 + .0006);
      m.scale.setScalar(ms);
      m.userData.unprinted = true;
    }
    add(g, block(.134, .034, .001, .017), satin(0x020203), 0, .943, -d / 2 - .0004);
  }
  g.add(back);
  const x = -w / 2 + (phone ? (black ? .11 : .093) : .074), y = phone ? .918 : .925;
  const bump = phone ? .016 : 0;
  if (phone) {
    const island = black ? w - .036 : .166;
    if (fit.mark) add(back, plateau(w - .016, .19, .083, bump, .028), rear, 0, .895, d / 2);
    else add(back, block(island, black ? .176 : .28, bump, .077), rear, black ? 0 : x, black ? .895 : y - .056, d / 2 + bump / 2);
  }
  for (let i = 0; i < (phone && !black ? 2 : 1); i++) {
    const cy = y - .116 * i;
    const radius = phone ? .055 : .032;
    for (const [j, c] of [black ? 0x25252b : 0xb7a6bc, 0x222329, 0x06070b, 0x10101b, 0x080912].entries()) {
      disc(back, radius * [1, .94, .85, .56, .31][j]!, .0036, c, x, cy, d / 2 + bump + .0016 + j * .0035);
    }
    disc(back, radius * .07, .001, 0x565977, x - radius * .13, cy + radius * .16, d / 2 + bump + .0178);
  }
  if (phone || mini) {
    const flash = disc(back, phone ? .016 : .014, .002, black ? 0xb3b3b4 : 0xeae3e5, phone ? black ? w * (fit.mark ? .305 : .345) : x + .115 : x, phone ? (black ? fit.mark ? .894 : .879 : .85) : y - .08, d / 2 + (phone && black ? bump : 0) + .001);
    if (fit.mark) { flash.scale.set(1.12, 1.12, 1); flash.userData.unprinted = true; }
    flash.material.dispose();
    flash.material = new T.MeshBasicMaterial({ color: black ? 0xaaaab0 : 0xe3dbe5 });
  }
  if (!phone) {
    const ink = satin(0x141419);
    add(back, badge(), satin(0x25262a, .78, .19), 0, .5, d / 2 + .00025);
    disc(back, .003, .001, 0x232327, x, y - .052, d / 2 + .0005);
    if (!mini) for (const u of [-.033, 0, .033]) disc(back, .006, .001, 0xb7b3b2, u, .057, d / 2 + .0005);
    for (const side of [-1, 1]) {
      const key = add(g, block(.043, .003, d * .58, .0014), rail, mini ? side * .035 - w * .24 : w * .374, .999);
      if (!mini && side < 0) { key.position.set(w / 2, .871, 0); key.rotation.z = Math.PI / 2; }
      const axis = mini || side > 0 ? 'y' : 'x';
      const home = key.position[axis];
      k.joints.push(new Motion(k.host, key, 'Press key', t => { key.position[axis] = home - .001 * t; }, 31, true));
      for (const end of [0, 1]) for (let j = 0; j < 10; j++)
        add(g, new T.CylinderGeometry(.0024, .0024, .001, 10), ink, side * (.12 + j * .011), end);
    }
    const key = add(g, block(.046, .003, d * .58, .0014), rail, mini ? w * .369 : w / 2, mini ? 1 : .819);
    if (!mini) key.rotation.z = Math.PI / 2;
    k.joints.push(new Motion(k.host, key, 'Press key', t => { if (mini) key.position.y = 1 - .001 * t; else key.position.x = w / 2 - .001 * t; }, 31, true));
  }
  if (phone) {
    disc(back, .005, .001, black ? 0x88888a : 0xb6aabc, black ? w * .249 : x + .108, black ? .884 : .88, d / 2 + (black ? bump : 0) + .0005);
    add(g, block(.002, .109, d * .46, .001), rail, -w / 2, .352);
    for (const side of [-1, 1]) for (const cy of [.102, .905]) add(g, block(.0015, .006, d * (fit.mark ? .55 : .88), .0006), satin(black ? 0x535358 : 0x9e95a4), side * w / 2, cy);
  }
  if (phone) for (const side of [-1, 1]) {
    for (const cy of (side > 0 ? [.80, .72] : [.632])) {
      const key = add(g, block(.003, side > 0 ? .058 : .112, d * .48, .0014), rail, side * (w / 2 + .001), cy);
      k.joints.push(new Motion(k.host, key, 'Press side key', t => { key.position.x = side * (w / 2 + .001 - .0015 * t); }, 31, true));
    }
  }
  add(g, block(.057, d * .41, .002, .005), glass, 0, 0).rotation.x = Math.PI / 2;
  return k.item(phone ? 1.56 : 1.96);
}

export function notebook(k: Kit) {
  const { fit, group: g } = k;
  const [width, height, length] = fit.spec!.mm;
  const w = width / length, t = height / length;
  const lidT = t * .32, base = t - lidT - .006;
  const shell = satin(fit.dark ? 0x434348 : 0xb6bec3, .34, .42), ink = satin(0x07080b);
  const deck = w;
  g.name = "clamshell";
  add(g, block(deck, 1, base, .034), shell, 0, base / 2, .5).rotation.x = -Math.PI / 2;
  add(g, block(.29, .012, .01, .005), satin(0x707278), 0, base - .007, .998);
  // Offset the hinge pin equally inward and downward. This puts
  // the display against the rear edge when raised and the front lip
  // when closed without stretching the display through the motion.
  const hinge = (1 - .985 * .977) / 2;
  const pivot = new T.Group();
  const pin = new T.Group();
  pin.position.set(0, base + lidT / 2 + .006 - hinge, hinge);
  g.add(pin);
  pivot.position.set(0, hinge, -hinge);
  pin.add(pivot);
  for (const side of [-1, 1]) add(pin, block(.085, .027, .009, .004), ink, side * w * .39, hinge / 2, -hinge / 2).rotation.x = -Math.PI / 4;
  add(g, new T.CylinderGeometry(lidT * .53 + .003, lidT * .53 + .003, w * .86, 24).rotateZ(Math.PI / 2), ink, 0, base + .003, 0);
  add(pivot, block(w, .985, lidT * .8, .035), shell, 0, .4925);
  add(pivot, block(w - .008, .98, .002, .031), ink, 0, .4925, lidT * .40);
  // The lid's lower corners are nearly square.
  if (k.extra) { add(pivot, block(w, .06, lidT * .8, .007), shell, 0, .03); add(pivot, block(w - .008, .055, .002, .006), ink, 0, .03, lidT * .40); }
  screen(k, pivot, w * .965, .933, .489, lidT * .40 + .0019);
  add(pivot, block(.16, .024, .002, .008), ink, 0, .95, lidT * .4 + .003);
  add(g, block(w * .91, k.extra ? .526 : .492, .001, .02), k.extra ? new T.MeshBasicMaterial({ color: 0x0c0d0f }) : ink, 0, base, k.extra ? .296 : .277).rotation.x = -Math.PI / 2;
  // Separate keys stay below the closed panel.
  if (k.extra && fit.keys) {
    const [l, u, e, f] = [Math.min(...fit.keys.map(q => q[0])), Math.min(...fit.keys.map(q => q[1])), Math.max(...fit.keys.map(q => q[0] + q[2])), Math.max(...fit.keys.map(q => q[1] + q[3]))];
    const s = w * .89 / (e - l), caps = new T.MeshPhysicalMaterial({ map: k.extra, roughness: .6, specularIntensity: .15, envMapIntensity: .3 });
    for (const [x, y, a, b] of fit.keys) {
      const geo = block(a * s, b * s, .004, Math.min(a, b) * .11 * s), p = geo.attributes.position!, uv = geo.attributes.uv!;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (x + a / 2 + p.getX(i) / s - l) / (e - l), 1 - (y + b / 2 - p.getY(i) / s - u) / (f - u));
      const cap = add(g, geo, caps, (x + a / 2 - (l + e) / 2) * s, base + .002, .296 + (y + b / 2 - (u + f) / 2) * s);
      cap.rotation.x = -Math.PI / 2;
      k.joints.push(new Motion(k.host, cap, 'Press key', t => { cap.position.y = base + .002 - .002 * t; }, 30, true));
    }
  } else
  for (let row = 0; row < 6; row++) {
    const n = row === 5 ? 8 : 14;
    const step = w * .90 / 14;
    for (let col = 0; col < n; col++) {
      const spans = row === 5 && col === 3 ? 7 : 1;
      const idx = col + (row === 5 && col > 3 ? 6 : 0);
      const cap = add(g, block(step * spans - .008, .071, .004, .009), satin(0x262729), (idx + spans / 2 - 7) * step, base + .002, .08 + row * .079);
      cap.rotation.x = -Math.PI / 2;
      k.joints.push(new Motion(k.host, cap, 'Press key', t => { cap.position.y = base + .002 - .002 * t; }, 30, true));
    }
  }
  add(g, block(.56, .368, .002, .025), satin(fit.dark ? 0x39393e : 0xa1aaaf), 0, base, .758).rotation.x = -Math.PI / 2;
  k.joints.unshift(new Motion(k.host, pin, 'Close screen', t => { pin.rotation.x = t * Math.PI / 2; }, 10));
  for (const x of [-1, 1]) for (const z of [.079, .92]) add(g, new T.CylinderGeometry(.045, .043, .009, 32), ink, x * w * .425, -.0035, z);
  pivot.scale.y = .977;
  return k.item(1.52);
}

export function badge() {
  // Curved outline of the same badge visible on the catalog phones.
  const fruit = new T.Shape();
  fruit.moveTo(.042, .023);
  fruit.bezierCurveTo(.026, .046, .012, .032, 0, .032);
  fruit.bezierCurveTo(-.022, .041, -.05, .036, -.049, .002);
  fruit.bezierCurveTo(-.048, -.018, -.032, -.052, -.018, -.047);
  fruit.bezierCurveTo(.006, -.035, .013, -.056, .026, -.045);
  fruit.quadraticCurveTo(.037, -.035, .045, -.016);
  fruit.bezierCurveTo(.022, -.004, .026, .014, .042, .023);
  const leaf = new T.Shape();
  leaf.moveTo(0, .037);
  leaf.quadraticCurveTo(.001, .056, .023, .063);
  leaf.quadraticCurveTo(.019, .041, 0, .037);
  return new T.ShapeGeometry([fruit, leaf]);
}
