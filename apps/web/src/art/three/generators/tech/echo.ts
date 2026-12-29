import * as T from 'three';
import { add, block, disc, Kit, Motion, satin } from './kit';
import { weave } from './detail';
import { housing } from './oblique';
import { showControls } from './showControls';

function buttons(k: Kit, panel: T.Group, show: boolean) {
  const rubber = satin(0x303034);
  for (const i of [-1, 0, 1]) {
    const x = show ? .139 + i * .279 : i * .118;
    const key = new T.Group();
    panel.add(key);
    key.position.x = x;
    const mute = show ? i === 1 : i === 0;
    if (!show || mute) disc(key, .044, .013, 0x343439, 0, 0, 0);
    add(key, block(.097, .012, .018, .005), rubber, 0, 0, .006).rotation.z = mute ? .72 : 0;
    if (i === -1) add(key, block(.012, .097, .018, .005), rubber, 0, 0, .006);
    if (mute) add(key, new T.TorusGeometry(.025, .004, 6, 32), rubber, 0, 0, .008);
    k.joints.push(new Motion(k.host, key, 'Press key', t => { key.position.z = -.007 * t; }, 29, true));
  }
  if (show) {
    add(panel, block(.215, .091, .014, .045), satin(0x161617), -.43);
    const slider = disc(panel, .041, .021, 0x323235, -.38, 0, .01);
    k.joints.push(new Motion(k.host, slider, 'Slide camera cover', t => { slider.position.x = -.38 - .10 * t; }, 20));
  }
}

// Front glass leans back 19 degrees. Horizontal sections round into the
// power inlet at the rear and narrow into the ridge behind the camera.
function show(k: Kit, w: number, d: number) {
  const g = k.group;
  const front = (y: number) => -d / 2 + .345 * y;
  const stations = [
    [.015, .65, .293], [.03, .73, .37], [.064, .798, .454], [.113, .839, .512],
    [.192, .865, .55], [.276, .872, .55], [.36, .878, .518], [.49, .88, .388],
    [.64, .883, .227], [.78, .884, .085], [.86, .872, .007], [.93, .828, -.075],
    [.976, .749, -.135], [.99, .684, -.181]
  ];
  const p = [], uv = [], idx = [];
  const n = 96;
  let path = 0;
  for (let i = 0; i < stations.length; i++) {
    const [y, a, back] = stations[i]! as [number, number, number];
    if (i) path += Math.hypot(y - stations[i - 1]![0]!, back - stations[i - 1]![2]!);
    const start = front(y) + .016;
    for (let j = 0; j <= n; j++) {
      const angle = j * 2 * Math.PI / n;
      const x = Math.sin(angle), z = Math.cos(angle);
      const side = Math.sign(x) * (1 - (1 - Math.abs(x)) ** 1.7);
      p.push(a * side, y, start + (back - start) * (z >= 0 ? .29 + .71 * z : .29 * (1 + z)));
      uv.push(j / n, path);
      const m = i * (n + 1) + j;
      if (i && j) idx.push(m - n - 2, m - n - 1, m, m - n - 2, m, m - 1);
    }
  }
  const last = (stations.length - 1) * (n + 1);
  for (let j = 1; j < n - 1; j++) idx.push(0, j + 1, j, last, last + j, last + j + 1);
  const body = new T.BufferGeometry();
  body.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  body.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  body.setIndex(idx);
  body.computeVertexNormals();
  const fabric = weave(k, 0x37393d, 328, 62, .96);
  fabric.onBeforeCompile = s => {
    s.vertexShader = 'varying float height;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nheight=position.y;');
    s.fragmentShader = 'varying float height;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight *= (.135 + .51 * height) * vec3(.93,1.,1.14);
      #include <opaque_fragment>
    `);
  };
  const shell = add(g, body, fabric);
  const bezel = new T.Group();
  bezel.position.set(0, .5, front(.5));
  bezel.rotation.x = Math.atan(.345);
  g.add(bezel);
  add(bezel, housing(w, 1.04, .05, .18, .009), satin(0x19191b));
  add(bezel, block(w - .044, 1.007, .006, .16), satin(0x101114, .18, .18), 0, 0, -.027);
  disc(bezel, .018, .003, 0x262a31, -.68, .43, -.031);
  if (k.fit.id === 'tech-amazon-echo-show-5-3rd-gen') {
    showControls(k, shell, bezel);
  } else {
    const keys = new T.Group();
    g.add(keys);
    keys.position.set(0, .951, -.079);
    keys.rotation.x = -.77;
    buttons(k, keys, true);
  }
  add(g, block(w * .77, .58, .024, .22), satin(0x151518), 0, .014, -.082).rotation.x = Math.PI / 2;
  disc(g, .115, .065, 0x1a191b, 0, .235, .531);
  disc(g, .078, .006, 0x09090a, 0, .235, .565);
  disc(g, .021, .007, 0x27282a, 0, .235, .569);
}

function spot(k: Kit, w: number, d: number) {
  const g = k.group, r = w / 2;
  const normal = new T.Vector3(0, .52, Math.sqrt(1 - .52 ** 2));
  const angle = Math.acos(.239);
  const shell = new T.SphereGeometry(r, 96, 56, 0, 2 * Math.PI, angle, Math.PI - angle);
  shell.rotateX(Math.acos(normal.y));
  const pos = shell.attributes.position!;
  for (let i = 0; i < pos.count; i++) pos.setY(i, Math.max(.013, .459 + pos.getY(i)));
  shell.computeVertexNormals();
  const grey = satin(0x38383a, .05, .76);
  grey.emissive.setHex(0x242424);
  add(g, shell, grey);
  add(g, new T.CylinderGeometry(.272, .257, .018, 72), satin(0x303033), 0, .009);
  const face = new T.Group();
  g.add(face);
  face.position.copy(normal).multiplyScalar(r * .239);
  face.position.y += .459;
  face.rotation.x = -Math.asin(normal.y);
  const radius = Math.sin(angle) * r;
  disc(face, radius, .018, 0x353537, 0, 0, 0);
  const glass = document.createElement('canvas');
  glass.width = glass.height = 640;
  const ctx = glass.getContext('2d')!;
  const grad = ctx.createRadialGradient(204, 128, 10, 204, 128, 434);
  grad.addColorStop(0, '#383839');
  grad.addColorStop(1, '#101011');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 640, 640);
  ctx.fillStyle = '#e6e6e7';
  ctx.font = '100 132px Helvetica Neue, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('9:00', 320, 292);
  ctx.font = '28px sans-serif';
  ctx.fillStyle = '#80c3e9';
  ctx.fillText('☁ 65°', 320, 163);
  const map = new T.CanvasTexture(glass);
  map.colorSpace = T.SRGBColorSpace;
  k.textures.push(map);
  add(face, new T.CircleGeometry(radius * .963, 96), new T.MeshBasicMaterial({ map }), 0, 0, .0095);
  const grille = new T.Shape();
  const theta = Math.asin(.205);
  grille.absarc(0, 0, radius * .961, Math.PI + theta, 2 * Math.PI - theta, false);
  grille.closePath();
  add(face, new T.ShapeGeometry(grille, 64), weave(k, 0x222225, 68, 64), 0, 0, .0102);
  const top = new T.Group();
  g.add(top);
  top.position.set(0, .91, -.19);
  top.rotation.x = -1.96;
  buttons(k, top, false);
  disc(g, .061, .045, 0x0d0d0e, 0, .15, -.364);
  g.scale.z = d / .995;
}

export function echo(k: Kit) {
  const [w, h, d] = k.fit.spec!.mm;
  if (k.fit.variant === 'show') show(k, w / h, d / h);
  else spot(k, w / h, d / h);
  return k.item(1.15);
}
