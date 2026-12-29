import * as T from 'three';
import { lathe, profile } from '../turned';
import { add, block, disc, Kit, Motion, satin } from './kit';

function key(k: Kit, m: T.Object3D, travel = 0.006) {
  const z = m.position.z;
  k.joints.push(new Motion(k.host, m, 'Press a key', t => { m.position.z = z - t * travel; }, 30, true));
}

// The markings share one vector atlas. Each moving key owns the rectangle
// on its face, so the icon travels with it and never hangs above the bezel.
export function atlas(k: Kit, art = k.fit.art!) {
  // Printed by the photo itself.
  if (!art.length) return () => {};
  const w = k.fit.width;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(1400 * w);
  canvas.height = 1400;
  const c = canvas.getContext('2d')!;
  c.setTransform(canvas.width / (w * 4000), 0, 0, -0.35, canvas.width / 2, 1400);
  for (const a of art) {
    c.fillStyle = a.color;
    c.fill(new Path2D(a.path));
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  k.textures.push(map);
  const print = new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
  if (k.fit.model === 'deck') print.color.setScalar(1.12);
  return (m: T.Mesh, x: number, y: number, width: number, height: number, z: number) => {
    const plane = new T.PlaneGeometry(width, height);
    const uv = plane.attributes.uv!, p = plane.attributes.position!;
    for (let i = 0; i < p.count; i++)uv.setXY(i, 0.5 + (x + p.getX(i)) / w, y + p.getY(i));
    add(m, plane, print, k.fit.model === "deck" ? 0 : x - m.position.x, k.fit.model === 'deck' ? 0 : y - m.position.y, z + 0.0003).name = 'letters';
  };
}

/** The deck in its true size: a face plate, a smaller foot behind it and domed keys on the measured grid. */
function console15(k: Kit) {
  const g = k.group, w = 118 / 84, shell = satin(0x222223), [px, py, top] = [0.2317, 0.2317, 0.7315];
  add(g, block(w, 1, 0.155, 0.066), shell, 0, 0.5, -0.0775);
  add(g, block(w * 0.8, 0.7, 0.112, 0.04), shell, 0, 0.54, -0.209);
  add(g, block(0.09, 0.034, 0.004, 0.015), satin(0x08080a), 0, 0.54, -0.266);
  for (const x of [-1, 1]) for (const y of [0.27, 0.81]) add(g, new T.CylinderGeometry(0.035, 0.035, 0.006, 24).rotateX(Math.PI / 2), satin(0x101011), x * w * 0.34, y, -0.267);
  const rim = satin(0x050506), glass = new T.MeshPhysicalMaterial({ color: 0x050608, roughness: 0.16, specularIntensity: 0.2, clearcoat: 0.1, envMapIntensity: 0.3 });
  for (let i = 0; i < 15; i++) {
    const x = (i % 5 - 2) * px, y = top - Math.floor(i / 5) * py;
    add(g, block(0.208, 0.208, 0.006, 0.05), rim, x, y, 0.002);
    const cap = add(g, block(0.192, 0.192, 0.028, 0.044), glass, x, y, 0.014);
    key(k, cap, 0.009);
  }
  return k.item(1.1);
}

export function deck(k: Kit) {
  if (k.fit.variant === 'console') return console15(k);
  const g = k.group, w = k.fit.width;
  add(g, block(w, 0.95, 0.145, 0.062), satin(0x252527), 0, 0.475, -0.074);
  const panel = block(w * .988, .925, .018, .062);
  const paint = satin(0x3b3b3c);
  paint.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 mould;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n mould=position.xy;');
    shader.fragmentShader = 'varying vec2 mould;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edge=smoothstep(.26,.77,abs(mould.x+.06));
      outgoingLight*=max(.35,1.53+1.22*mould.y-edge*.86);
      #include <opaque_fragment>
    `);
  };
  add(g, panel, paint, 0, .537, .007);
  const badge = new T.Group();
  badge.position.y = .053;
  g.add(badge);
  k.lettering(() => [0.016, 0, 1], k.fit.art!.slice(0, 1), badge);
  const print = atlas(k);
  // The recessed gap receives very little direct light.
  const rim = new T.MeshPhysicalMaterial({color: 0x030406, roughness: .22, metalness: .2, specularIntensity: .04, envMapIntensity: .08});
  for (let i = 0; i < 15; i++) {
    const row = Math.floor(i / 5), x = (i % 5 - 2) * (0.237 + 0.003 * row), y = 0.803 - 0.219 * row;
    add(g, block(0.22, 0.194, 0.012, 0.045), rim, x, y, 0.02);
    const button = add(g, block(0.202, 0.18, 0.029, 0.036), new T.MeshPhysicalMaterial({ color: 0x030406, roughness: .19, metalness: .22, specularIntensity: .11, clearcoat: .075, envMapIntensity: .24 }), x, y, 0.036);
    print(button, (i % 5 - 2) * (.237 + .003 * row), 0.732 - 0.211 * row, 0.202, 0.18, 0.0145);
    key(k, button, 0.009);
  }
  return k.item(1.1);
}

export function remote(k: Kit) {
  const { group: g, fit } = k;
  const w = fit.width;
  const body = block(w, 1, 0.085, 0.057);
  const p = body.attributes.position!, uv = body.attributes.seen!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    uv.setXY(i, 0.5 + x / w, 0.5 - y);
    p.setY(i, y * (1 - 0.03 * (x / w * 2) ** 2));
  }
  add(g, body, k.skin(0.67), 0, 0.5, -0.0425);
  add(g, block(0.011, 0.022, 0.002, 0.005), satin(0x111114), 0, 0.959, 0.001);
  const print = atlas(k);
  const button = (x: number, y: number, a: number, b: number, color = 0x29292a) => {
    add(g, block(a + 0.004, b + 0.004, 0.004, Math.min(a, b) * 0.49), satin(0x070708), x, y, 0.001);
    const cap = add(g, block(a, b, 0.012, Math.min(a, b) * 0.49), satin(color), x, y, 0.007);
    print(cap, x, y, a, b, 0.006);
    key(k, cap);
  };
  button(-0.087, 0.943, 0.041, 0.041);
  button(0, 0.881, 0.055, 0.055, 0x0eb4d4);
  disc(g, 0.108, 0.007, 0x101011, 0, 0.723, 0.002);
  const nav = add(g, lathe(profile([[0.065, 0], [0.105, 0], [0.105, 0.014, 0.003], [0.065, 0.014, 0.003], [0.065, 0]])), satin(0x373739, 0.5, 0.27), 0, 0.723, 0.003);
  nav.rotation.x = Math.PI / 2;
  key(k, nav);
  button(0, 0.723, 0.128, 0.128, 0x414144);
  for (let i = 0; i < 9; i++) {
    if (i === 7) continue;
    button((i % 3 - 1) * 0.079, 0.566 - 0.079 * Math.floor(i / 3), 0.056, 0.056);
  }
  button(0, 0.367, 0.055, 0.136);
  for (const x of [-0.058, 0.058]) {
    button(x, 0.258, 0.096, 0.039, x < 0 ? 0x14689b : 0xf8f8f8);
    button(x, 0.194, 0.096, 0.039);
  }
  k.lettering(() => [0, 0, 1], fit.art!.slice(3));
  return k.item(1.42);
}

export function transmitter(k: Kit) {
  const { group: g, fit } = k;
  const h = fit.seam!;
  const white = new T.MeshPhysicalMaterial({ color: 0xe9ebee, roughness: 0.42, emissive: 0xe4e4e4, emissiveIntensity: 0.52 });
  add(g, block(fit.width * 0.99, h, 0.077, 0.105), white, 0, h / 2, -0.0385);
  k.lettering(() => [0, 0, 1]);
  add(g, lathe(profile([[0, h], [0.0165, h], [0.0165, 0.711], [0.0375, 0.711, 0.005], [0.0375, 0.872, 0.006], [0, 0.872]])), white, 0, 0, -0.0385);
  add(g, lathe(profile([[0, 0.872], [0.0165, 0.872], [0.0165, 0.989], [0.011, 1, 0.003], [0, 1]])), satin(0xd5d6d8, 0.76, 0.26), 0, 0, -0.0385);
  for (const y of [0.927, 0.965]) add(g, new T.CylinderGeometry(0.0164, 0.0164, 0.004, 36), satin(0xefefef), 0, y, -0.0385);
  disc(g, 0.004, 0.002, 0xe99425, 0, h - 0.055, 0.001);
  const edge = satin(0xbdbebe);
  add(g, block(0.098, 0.173, 0.006, 0.039), edge, 0, 0.353, 0.002);
  const rocker = add(g, block(0.094, 0.168, 0.009, 0.037), white, 0, 0.353, 0.007);
  for (const y of [-0.043, 0.043, 0]) add(rocker, new T.BoxGeometry(y ? 0.023 : 0.094, 0.0015, 0.001), edge, 0, y, 0.005);
  add(rocker, new T.BoxGeometry(0.0015, 0.023, 0.001), edge, 0, 0.043, 0.005);
  key(k, rocker, 0.003);
  return k.item(1.13);
}
