import * as T from 'three';
import { add, block, Kit, Motion, satin } from './kit';

export function keyboard(k: Kit) {
  const { fit, group: g } = k;
  const laptop = fit.kind === 'laptop';
  const dark = fit.dark;
  const H = fit.view.box[3] - fit.view.box[1];
  const w = fit.width;
  const board = laptop ? .97 * fit.spec!.mm[0] / fit.spec!.mm[2] : w;
  const thick = laptop ? .97 * fit.spec!.mm[1] / fit.spec!.mm[2] - .031 : .062;
  const top = laptop ? 0.97 : dark ? 0.91 : 1;
  const metal = satin(dark ? 0x787879 : laptop ? 0xd6d9db : 0xc0c2c3, 0.12, 0.55);
  if (laptop) {
    metal.color.setHex(0x555657);
    metal.emissive.setHex(0xd5d7da);
  }
  add(g, block(board, top, thick, laptop && fit.camera?.distance ? 0.078 : 0.055), metal, 0, top / 2, -thick / 2);
  if (dark) add(g, block(w * 0.92, 0.18, 0.074, 0.08), satin(0x262627), 0, 0.91, -0.05);
  if (laptop) {
    const lid = new T.Group();
    lid.position.set(0, top, 0.027);
    g.add(lid);
    add(g, new T.CylinderGeometry(0.018, 0.018, board * 0.74, 32).rotateZ(Math.PI / 2), satin(0x28282b), 0, top, 0.012);
    add(lid, block(board, 0.957, 0.026, 0.045), metal, 0, 0.479, 0);
    add(lid, block(board - 0.026, 0.933, 0.003, 0.035), new T.MeshBasicMaterial({ color: 0x0b0b0d }), 0, 0.479, 0.0119).userData.unprinted = true;
    add(lid, block(board - 0.075, 0.874, 0.002, 0.022), new T.MeshPhysicalMaterial({ color: 0x101216, roughness: 0.3, specularIntensity: 0.05, envMapIntensity: 0.2 }), 0, 0.482, 0.0129).userData.unprinted = true;
    add(g, block(0.55, 0.346, 0.003, 0.021), satin(0x898b8d), 0, 0.192, 0.0007);
    add(g, block(0.545, 0.341, 0.003, 0.019), metal, 0, 0.192, 0.003);
    k.joints.push(new Motion(k.host, lid, 'Close screen', t => { lid.rotation.x = Math.PI / 2 * (1 + t); }, 10));
  }
  const sheet = document.createElement('canvas');
  sheet.width = Math.round(w * H) * 3;
  sheet.height = H * 3;
  const c = sheet.getContext('2d')!;
  c.scale(3, 3);
  c.fillStyle = dark ? '#090909' : '#434345';
  c.fillRect(0, 0, sheet.width, sheet.height);
  const caps = fit.keys!;
  const z = laptop ? 0.006 : 0.016;
  const surfaces: T.BufferGeometry[] = [];
  for (const [x, y, a, b] of caps) {
    c.beginPath();
    c.roundRect(x - 0.14, y - 0.14, a + 0.28, b + 0.28, Math.min(a, b) * 0.085);
    const wash = c.createLinearGradient(0, y, 0, y + b);
    wash.addColorStop(0, dark ? '#131315' : '#dddfe2');
    wash.addColorStop(0.57, dark ? '#222224' : '#eef0f4');
    wash.addColorStop(1, dark ? '#303031' : '#eef0f4');
    c.fillStyle = wash;
    c.fill();
    const geo = block((a + 1.85) / H, (b + (b < 17 ? 0.75 : 1.85)) / H, 0.022, Math.min(a, b) * 0.116 / H);
    const p = geo.attributes.position!, uv = geo.attributes.uv!;
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, (x + a / 2 + p.getX(i) * H) / (w * H), 1 - (y + b / 2 - p.getY(i) * H) / H);
    }
    surfaces.push(geo);
  }
  c.scale(0.25, 0.25);
  c.fillStyle = dark ? '#79797b' : '#898a8e';
  if (fit.legends) c.fill(new Path2D(fit.legends));
  const map = new T.CanvasTexture(sheet);
  map.colorSpace = T.SRGBColorSpace;
  k.textures.push(map);
  const finish = new T.MeshBasicMaterial({ map });
  caps.forEach(([x, y, a, b], i) => {
    const cap = add(g, surfaces[i]!, finish, (x + a / 2) / H - w / 2, 1 - (y + b / 2) / H, z - 0.009);
    k.joints.push(new Motion(k.host, cap, 'Press a key', t => { cap.position.z = z - 0.009 - 0.005 * t; }, 30, true));
  });
  return k.item(laptop ? 2.01 : 1.18);
}
