import { imac } from './imac';
import { portable } from './portable';
import { handheld } from './handheld';
import { board, stick, tag } from './accessories';
import { loadSkin, project, split } from './skin';
import { lamp } from './lamp';
import { echo } from './echo';
import { homepod, pill } from './sound';
import { doorbell, bank, standCamera, party } from './oblique';
import { band } from './wrist';
import { frames, phones } from './wear';
import { headset } from './headset';
import { slab, notebook } from './devices';
import { pedal, mouse, shellMouse, trackpad } from "./input";
import { pad } from "./pad";
import { deck, remote, transmitter } from "./controls";
import { beside } from './beside';
import { lobed } from './lobed';
import { keyboard } from './keyboard';
import { buds, charging } from './buds';
import { builtItem } from './built/index';
import * as T from 'three';
import { meshes, meshItem, readMesh, type MeshSpec } from './mesh';
import type { TechItem } from '../../../../../scripts/three-fit/schema-tech';
import type { Item, StageHost } from '../../stage';
import { lathe, profile } from '../turned';
import { loft, round } from '../shape';
import { add, block, dark, disc, Kit, Motion, satin } from './kit';

function computer(k: Kit) {
  const { group: g, fit } = k;
  const w = fit.width, foot = fit.seam! - (fit.mesh ? 0 : .009), d = fit.depth!.value;
  const a = w / 2, b = d / 2;
  const rows = [foot, foot + 0.008, 0.992, 1].map((y, i) => {
    const bevel = i === 0 || i === 3 ? 0.008 : 0;
    return { y, a: a - bevel, b: b - bevel, c: 0, rx: a * 0.22, rz: a * 0.22 };
  });
  add(g, loft(rows, { top: 1, foot: 0 }), k.skin(0.53));
  add(g, lathe(profile([[0, 0], [w * 0.37, 0, 0.009], [w * 0.426, foot], [0, foot]])), new T.MeshBasicMaterial({ color: fit.mesh ? 0x55565a : 0x060607 }));
  const vents = new T.InstancedMesh(new T.BoxGeometry(fit.mesh ? 0.008 : 0.016, Math.hypot(0.056 * w, foot) * 0.96, 0.008), new T.MeshBasicMaterial({ color: fit.mesh ? 0xbdbec1 : 0x363638 }), fit.mesh ? 222 : 104);
  for (let i = 0; i < vents.count; i++) {
    const angle = (i - 0.5) / vents.count * Math.PI * 2;
    const m = new T.Matrix4().makeRotationY(angle).multiply(new T.Matrix4().makeRotationX(Math.atan(0.056 * w / foot)));
    m.setPosition(Math.sin(angle) * w * 0.399, foot / 2, Math.cos(angle) * w * 0.399);
    vents.setMatrixAt(i, m);
  }
  g.add(vents);
  for (const [x, y, p, q] of fit.ports!) {
    add(g, block(p, q, 0.006, Math.min(p, q) * 0.46), satin(0x08090b), x, y, b + 0.002);
    if (q > p * 1.4) add(g, block(p * 0.22, q * 0.7, 0.003, 0.004), satin(0x565659), x, y, b + 0.006);
  }
  disc(g, 0.016, 0.003, 0xfdfdfd, a * (fit.mesh ? 0.676 : 0.39), fit.ports![0]![1], b + 0.001);
  return k.item(1.55 / w);
}

function mat(k: Kit) {
  const { group: g, fit } = k;
  const d = fit.depth!.value;
  const geo = block(fit.width, 1, d, 0.05);
  const p = geo.attributes.position!, uv = geo.attributes.seen!;
  for (let i = 0; i < p.count; i++)uv.setXY(i, 0.5 + p.getX(i) / fit.width, 0.5 - p.getY(i));
  add(g, geo, k.skin(), 0, 0.5, 0);
  add(g, block(0.2, 0.063, 0.012, 0.012), satin(0x353538), 0, 0.965, d / 2 + 0.005);
  k.lettering(() => [d / 2, 0, 1], fit.art!.slice(0, 1));
  k.lettering(() => [d / 2 + 0.011, 0, 1], fit.art!.slice(1));
  return k.item(2);
}

function monitor(k: Kit) {
  const { group: g, fit } = k;
  const r = fit.width / 2;
  add(g, lathe(profile([[0, 0], [r * 0.91, 0, 0.009], [r * 0.995, 0.04, 0.007], [r * 0.96, 0.18, 0.01], [0, 0.155]])), satin(0x343537));
  add(g, block(r * 0.79, 0.208, 0.18, 0.02), satin(0x212226), 0, 0.24, 0);
  add(g, new T.SphereGeometry(0.093, 32, 24), satin(dark), 0, 0.376, 0);
  const head = new T.Group();
  head.position.y = 0.376;
  g.add(head);
  const y = 1 - r - head.position.y;
  add(head, lathe(profile([[0, -0.20], [r * 0.55, -0.19, 0.045], [r * 0.93, -0.105, 0.05], [r, 0, 0.024], [r, 0.135, 0.012], [0, 0.135]])), satin(0x242528), 0, y, 0).rotation.x = Math.PI / 2;
  // Smoked face with a softbox reflection and a deep black lower half.
  const face = document.createElement('canvas');
  face.width = face.height = 256;
  const c = face.getContext('2d')!;
  const grad = c.createLinearGradient(55, 0, 190, 173);
  grad.addColorStop(0, '#717376');
  grad.addColorStop(0.55, '#232528');
  grad.addColorStop(0.551, '#010102');
  c.fillStyle = grad;
  c.fillRect(0, 0, 256, 256);
  const tint = new T.CanvasTexture(face);
  tint.colorSpace = T.SRGBColorSpace;
  k.textures.push(tint);
  add(head, new T.CircleGeometry(r * 0.94, 96), new T.MeshBasicMaterial({ map: tint }), 0, y, 0.1363);
  for (const [i, c] of [0x151519, 0x414246, 0x0b1011, 0x142a29, 0x12151a, 0x303031, 0x070709].entries()) {
    disc(head, r * [0.31, 0.29, 0.26, 0.23, 0.2, 0.093, 0.074][i]!, 0.005, c, 0, y, 0.1375 + 0.004 * i);
  }
  add(head, block(0.106, 0.049, 0.01, 0.024), satin(0xd6cfbf), 0, y + 0.19, 0.143);
  for (const x of [-0.024, 0.024]) disc(head, 0.012, 0.004, 0xffdb94, x, y + 0.19, 0.15);
  for (const dy of [0.168, 0.217]) disc(head, 0.006, 0.004, 0x414246, 0, y - dy, 0.14);
  k.joints.push(new Motion(k.host, head, 'Tilt camera', t => { head.rotation.x = -0.32 * t; }));
  return k.item(1);
}

// A seamless two-yarn diamond repeat. Use cylindrical UVs for the knit,
// leaving the shared seen attribute in front coordinates.
function knit(k: Kit, geo: T.BufferGeometry, skin: T.MeshPhysicalMaterial, nx: number, ny: number) {
  const uv = geo.attributes.uv!, p = geo.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const u = Math.atan2(p.getZ(i), p.getX(i)) / (2 * Math.PI);
    uv.setXY(i, (u < 0 ? 1 + u : u) * nx, p.getY(i) * ny);
  }
  // Split the wrap triangles at the angular UV discontinuity. Without
  // this a whole circumference of yarn gets squeezed into one face.
  const indices = geo.getIndex()!;
  const seam = new Map<number, number>();
  for (let i = 0; i < indices.count; i += 3) {
    const tri = [0, 1, 2].map(j => indices.getX(i + j));
    const u = tri.map(j => uv.getX(j));
    if (Math.max(...u) - Math.min(...u) < nx / 2) continue;
    tri.forEach((j, t) => {
      if (uv.getX(j) > nx / 2) return;
      if (!seam.has(j)) seam.set(j, p.count + seam.size);
      indices.setX(i + t, seam.get(j)!);
    });
  }
  for (const [key, attr] of Object.entries(geo.attributes)) {
    const a = new Float32Array((attr.count + seam.size) * attr.itemSize);
    a.set(attr.array);
    for (const [i, j] of seam) {
      for (let c = 0; c < attr.itemSize; c++)a[j * attr.itemSize + c] = attr.array[i * attr.itemSize + c]! + (key === 'uv' && !c ? nx : 0);
    }
    geo.setAttribute(key, new T.BufferAttribute(a, attr.itemSize));
  }
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)for (let x = 0; x < size; x++) {
    const a = Math.cos((x + y) * 2 * Math.PI / size), b = Math.sin((x - y) * 2 * Math.PI / size);
    const v = Math.round(k.fit.model === 'tower' ? 9 + 246 * ((Math.max(a, b) + 1) / 2) ** 2.7 :
      (k.fit.width > 1.05 ? 98 + 157 * ((Math.max(a, b) + 1) / 2) ** 3 : 7 + 248 * ((Math.max(a, b) + 1) / 2) ** 14));
    data.set([v, v, v, 255], (y * size + x) * 4);
  }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  skin.map = map;
  // Differentiate the two yarn heights in tangent space. The relief
  // follows both the pitch and the circumference under a moving light.
  const slopes = new Uint8Array(data.length);
  const height = (x: number, y: number) => data[4 * ((x + size) % size + size * ((y + size) % size))]! / 255;
  const normal = new T.Vector3();
  for (let y = 0; y < size; y++)for (let x = 0; x < size; x++) {
    normal.set(12 * (height(x - 1, y) - height(x + 1, y)), 12 * (height(x, y - 1) - height(x, y + 1)), 1).normalize();
    slopes.set([127.5 * (normal.x + 1), 127.5 * (normal.y + 1), 127.5 * (normal.z + 1), 255], 4 * (x + y * size));
  }
  const relief = new T.DataTexture(slopes, size, size);
  relief.wrapS = relief.wrapT = T.RepeatWrapping;
  relief.magFilter = T.LinearFilter;
  relief.minFilter = T.LinearMipmapLinearFilter;
  relief.generateMipmaps = true;
  relief.needsUpdate = true;
  skin.normalMap = relief;
  skin.roughness = 0.53;
  k.textures.push(relief);
  skin.color.setScalar(k.fit.model === "tower" ? 2.01 : k.fit.width > 1.05 ? 1.34 : k.fit.model === "orb" ? 3.06 : 4.5);
  k.textures.push(map);
}

function tower(k: Kit) {
  const { group: g, fit } = k;
  const a = fit.width / 2;
  const rows = fit.profile!.map(([r, y]) => {
    if (y > 0.31 && y < 0.69) r = a;
    else if (y > 0.95) r = Math.max(r, a * 0.78);
    return { y, c: 0, a: r, ...round(r) };
  });
  const geo = loft(rows, { top: 1, foot: 0 });
  const skin = k.skin(0.74);
  knit(k, geo, skin, 94, 87);
  add(g, geo, skin);
  for (const s of [-1, 1]) {
    const y = s < 0 ? 0 : 1;
    add(g, new T.CylinderGeometry(a * (s < 0 ? 0.42 : 0.78), a * (s < 0 ? 0.42 : 0.78), 0.017, 64), satin(0x35343a), 0, y - s * 0.0094);
    add(g, new T.TorusGeometry(a * (s < 0 ? 0.36 : 0.68), 0.009, 10, 64), satin(0x1a191c), 0, y - s * 0.009).rotation.x = Math.PI / 2;
  }
  // The rubber keys sit on the longitudinal spine opposite the badge.
  add(g, block(0.062, 0.39, 0.015, 0.029), satin(0x222226), 0, 0.5, -a + 0.003);
  for (const y of [0.40, 0.50, 0.60]) {
    const button = add(g, block(0.043, 0.059, 0.013, 0.018), satin(0x343338), 0, y, -a - 0.009);
    k.joints.push(new Motion(k.host, button, 'Press a key', t => { button.position.z = -a - 0.009 + 0.004 * t; }, 30, true));
  }
  const logo = new T.Group();
  g.add(logo);
  logo.position.y = -.017;
  k.lettering(x => { const radius = a; const z = Math.sqrt(radius * radius - x * x); return [z, x / radius, z / radius]; }, fit.art, logo);
  return k.item(1.8);
}

function pod(k: Kit) {
  const { fit, group: g } = k;
  const a = fit.width / 2, orb = fit.model === 'orb';
  const pitch = orb ? 0 : a > 0.525 ? 0.175 : 0.109;
  const drop = a * 0.48 * Math.sin(pitch);
  const rows = fit.profile!.map(([r, y]) => {
    if (orb) r = Math.sqrt(Math.max(.001, a * a - ((y - 1) * .926 + a) ** 2));
    return { y: y * (1 - drop), c: 0, a: r, ...round(r) };
  });
  if (!orb) {
    // Radius at the top of a fabric shell follows the edge of the touch disc.
    const top = rows.at(-1)!;
    top.a = Math.min(rows.at(-2)!.a, a * 0.5);
    Object.assign(top, round(top.a));
  }
  const geo = loft(rows, { top: 1, foot: 0 });
  const pos = geo.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const mix = T.MathUtils.smoothstep(y, 0.68, 1 - drop);
    pos.setY(i, y - Math.tan(pitch) * pos.getZ(i) * mix);
  }
  geo.computeVertexNormals();
  const skin = k.skin(0.77);
  knit(k, geo, skin, orb ? 128 : 110, orb ? 57 : 46);
  add(g, geo, skin);
  if (orb) {
    const rubber = satin(0x242426);
    for (let i = 0; i < 4; i++) {
      const phi = i * Math.PI / 2;
      const key = new T.Group();
      g.add(key);
      key.position.set(0.112 * Math.sin(phi), 0.98, 0.112 * Math.cos(phi));
      key.rotation.order = 'YXZ';
      key.rotation.set(0.26, phi, 0);
      const button = add(key, new T.CylinderGeometry(0.031, 0.033, 0.017, 24), rubber);
      k.joints.push(new Motion(k.host, button, 'Press a key', t => { button.position.y = 0.005 - 0.004 * t; }, 33, true));
    }
    // The luminous ring sits below the angled fabric/plastic seam.
    const boundary = skin.onBeforeCompile;
    skin.customProgramCacheKey = () => 'orb grille';
    skin.onBeforeCompile = (shader, renderer) => {
      boundary.call(skin, shader, renderer);
      shader.vertexShader = 'varying vec3 shell;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nshell=position;');
      shader.fragmentShader = 'varying vec3 shell;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
        outgoingLight*=1.-.47*smoothstep(.22,.51,shell.x);
        float height = shell.y-.12*shell.z-.19*shell.x;
        if(height<.32) outgoingLight=vec3(.012)+vec3(.104)*pow(abs(normal.x),8.);
        float ring=shell.y-.020;
        if(ring<.068) outgoingLight=ring>.026?vec3(.001,.21+.73*exp(-29.*shell.x*shell.x),.91):vec3(.030);
        #include <opaque_fragment>
      `);
    };
  } else {
    const r = rows.at(-1)!.a * 0.98;
    const panel = new T.Group();
    panel.position.y = 1 - drop;
    panel.rotation.x = pitch;
    g.add(panel);
    const glow = document.createElement('canvas');
    glow.width = glow.height = 128;
    const ctx = glow.getContext('2d')!;
    const gradient = ctx.createRadialGradient(63, 66, 2, 64, 64, 64);
    gradient.addColorStop(0, '#f9f4f2');
    gradient.addColorStop(0.35, '#c6d7e6');
    gradient.addColorStop(1, a > 0.5 ? '#151820' : '#f7c9ce');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    const lit = new T.CanvasTexture(glow);
    lit.colorSpace = T.SRGBColorSpace;
    k.textures.push(lit);
    add(panel, new T.CylinderGeometry(r, r, 0.007, 72), new T.MeshBasicMaterial({ map: lit }));
    const ink = satin(0x6b6a78);
    for (const x of [-r * 0.54, r * 0.54]) add(panel, new T.BoxGeometry(r * 0.21, 0.001, 0.005), ink, x, 0.004, 0);
    add(panel, new T.BoxGeometry(0.005, 0.001, r * 0.21), ink, r * 0.54, 0.004, 0);
  }
  return k.item(a > 0.5 ? 0.9 : 1.68);
}

const builders = { imac, portable, handheld, charging, board, stick, tag, lamp, echo, doorbell, bank, standCamera, party: (k: Kit) => party(k, knit), pill, trackpad, shellMouse, band, frames, phones: (k: Kit) => k.fit.variant === 'max' ? phones(k) : headset(k), slab, notebook, pedal, mouse, pad, deck, remote, transmitter, keyboard, computer, mat, monitor, tower: (k: Kit) => k.fit.lobed ? lobed(k) : tower(k), buds, pod: homepod, orb: pod };
export function kindOf(item: TechItem) {
  return item.category === 'tech' && item.model && !item.photo ? item.kind : null;
}
async function loadMesh(item: TechItem) {
  const spec = item.scan as MeshSpec;
  if (spec.file !== item.id + '.mesh.bin') throw Error('Unexpected tech mesh name');
  const [image, data] = await Promise.all([loadSkin(item), fetch('/three-items/' + spec.file, { mode: 'same-origin' })]);
  if (!data.ok) throw Error(spec.file);
  meshes.set(item.id, readMesh(await data.arrayBuffer(), image));
  return (): Item => meshItem(item.id, spec, item.back!);
}
export function generatorFor(item: TechItem) {
  const model = item.model;
  if (!kindOf(item) || !model) return null;
  if (model === 'mesh') return loadMesh(item);
  if (model === 'built') return builtItem(item);
  const make = (image?: HTMLImageElement | HTMLCanvasElement) => (host: StageHost): Item => {
    const kit = new Kit(host, item);
    if (image && item.skin!.extra) image = split(kit, image, item.skin!.extra);
    const built = builders[model as keyof typeof builders](kit);
    if (item.beside) {
      beside(kit, item.beside);
      const size = new T.Box3().setFromObject(kit.group, true).getSize(new T.Vector3());
      built.frame.width = Math.hypot(size.x, size.z) * 1.06;
    }
    if (image) project(kit, image);
    return built;
  };
  return item.skin ? loadSkin(item).then(make) : make();
}
