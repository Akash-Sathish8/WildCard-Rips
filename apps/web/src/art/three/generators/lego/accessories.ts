import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { LegoItem } from '../../../../../scripts/three-fit/schema-lego';
import type { Item, StageHost } from '../../stage';
import { carton } from './carton';
import { reveal } from './index';

type Chain = {
  style: 'cape' | 'child' | 'wizard' | 'goldBrick' | 'gold' | 'redBrick' | 'hood' | 'helmet' | 'spikes';
  cx: number;
  ring: number;
  width: number;
  belt: number;
  neck: number;
  crown: number;
};
type Part = Chain | { style: 'shakers' | 'plate' };
const pi = Math.PI;
const silver = 0xbfc4ca,
  gold = 0xf3b430,
  ink = 0x131316,
  white = 0xf7f6f3,
  blue = 0x0064c8,
  flesh = 0xf2b085,
  red = 0xb31321;
const vector = (x: number, y: number, z = 0) => new T.Vector3(x, y, z);
const round = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 3, r);
const tube = (r: number, h: number) => new T.CylinderGeometry(r, r, h, 36);
const ring = (r: number, t: number) => new T.TorusGeometry(r, t, 10, 48);
const oval = (x: number, y: number, z: number) => new T.SphereGeometry(1, 32, 20).scale(x, y, z);

function assembled(photo: HTMLImageElement, part: Part): Item {
  const group = new T.Group(),
    root = new T.Group();
  const map = new T.Texture(photo);
  map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
  map.anisotropy = 4;
  let relief: T.CanvasTexture | undefined;
  function stud(color: number, r: number, depth: number) {
    const top = new T.Group();
    if (!relief) {
      const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#eee';
      ctx.fillRect(0, 0, 256, 256);
      ctx.font = 'italic bold 84px Arial';
      ctx.textAlign = 'center';
      for (const [dy, shade] of [
        [3, '#fff'],
        [-3, '#888'],
        [0, '#dadada'],
      ] as const) {
        ctx.fillStyle = shade;
        ctx.fillText('LEGO', 128, 157 + dy, 190);
      }
      relief = new T.CanvasTexture(canvas);
      relief.colorSpace = T.SRGBColorSpace;
      relief.anisotropy = 4;
    }
    const material = finish(color).clone();
    material.map = relief;
    material.bumpMap = relief;
    material.bumpScale = 0.4;
    const cap = new T.Mesh(new T.CircleGeometry(r * 0.953, 36), material);
    cap.position.z = depth + 0.001;
    const shell = new T.LatheGeometry(
      [
        [0, 0],
        [r, 0],
        [r, 0.91 * depth],
        [r * 0.984, 0.97 * depth],
        [r * 0.952, depth],
        [0, depth],
      ].map(([x, y]) => new T.Vector2(x!, y!)),
      36,
    );
    top.add(new T.Mesh(shell.rotateX(pi / 2), finish(color)), cap);
    return top;
  }
  const stock = new Map<string, T.MeshStandardMaterial>();
  const finish = (color: number, print = false) => {
    const key = color + '-' + print;
    const metal = color === silver || color === gold;
    if (!stock.has(key)) {
      const m = new T.MeshStandardMaterial({
        color,
        roughness: metal ? 0.21 : 0.36,
        metalness: color === gold ? 0.53 : metal ? 0.83 : 0.025,
      });
      if (color === gold) {
        m.emissive.setHex(0x8e6315);
        m.emissiveIntensity = 0.34;
      }
      if (print) {
        m.map = map;
        // The photographed decorations belong to the front of the moulding only.
        m.onBeforeCompile = (s) => {
          s.vertexShader =
            'varying float face;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nface=normal.z;');
          s.fragmentShader =
            'varying float face;\n' +
            s.fragmentShader.replace(
              '#include <map_fragment>',
              `
            vec4 ink=texture2D(map,vMapUv);
            diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb,ink.a*smoothstep(.08,.43,face));`,
            );
        };
      }
      stock.set(key, m);
    }
    return stock.get(key)!;
  };
  function add(g: T.BufferGeometry, color: number, x = 0, y = 0, z = 0, printed = false) {
    if (printed && 'cx' in part) {
      const p = g.getAttribute('position'),
        uv = g.getAttribute('uv');
      for (let i = 0; i < p.count; i++) uv.setXY(i, (part.cx + x + p.getX(i)) / photo.width, (y + p.getY(i)) / photo.height);
    }
    const mesh = new T.Mesh(g, finish(color, printed));
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }
  if (part.style === 'plate') {
    const green = 0x008429;
    add(round(32, 0.36, 32, 0.042), green);
    const studs = new T.InstancedMesh(tube(0.302, 0.22), finish(green), 1024);
    const pose = new T.Matrix4();
    for (let i = 0; i < 1024; i++) studs.setMatrixAt(i, pose.makeTranslation((i % 32) - 15.5, 0.29, Math.floor(i / 32) - 15.5));
    const sockets = new T.InstancedMesh(new T.CylinderGeometry(0.212, 0.212, 0.012, 12), finish(0x006021), 1024);
    for (let i = 0; i < 1024; i++) sockets.setMatrixAt(i, pose.makeTranslation((i % 32) - 15.5, -0.181, Math.floor(i / 32) - 15.5));
    root.add(studs, sockets);
    root.rotation.set(0.47, -0.34, 0);
  } else if (part.style === 'shakers') {
    for (const s of [-1, 1]) {
      const block = new T.Group(),
        color = s < 0 ? 0x262529 : white;
      const piece = (g: T.BufferGeometry, c: number, x: number, y: number, z: number) => block.add(add(g, c, x, y, z));
      piece(round(1, 1.2, 1, 0.025), color, 0, 0.6, 0);
      const knob = stud(color, 0.316, 0.201);
      knob.position.y = 1.197;
      knob.rotation.x = -pi / 2;
      block.add(knob);
      piece(tube(0.383, 0.015), s < 0 ? ink : 0xccccca, 0, 0.001, 0);
      for (const a of [-1, 1])
        for (const b of [-1, 0, 1]) piece(tube(0.018, 0.004), 0x151518, b * 0.108, 1.399, a * (0.206 - 0.027 * b * b));
      block.position.x = 0.67 * s;
      block.rotation.y = -0.32;
      root.add(block);
    }
    root.rotation.x = 0.53;
  } else if ('ring' in part) {
    const { style, ring: r, width: w, belt, neck, crown } = part;
    const axis = photo.height - r * 1.13;
    for (const z of [-0.082, 0.082]) add(ring(r, 0.092 * r), silver, 0, axis, z * r);
    const eye = w * 0.105;
    add(tube(w * 0.05, eye * 1.1), silver, 0, crown + eye * 0.23);
    add(ring(eye, eye * 0.27), silver, 0, crown + eye);
    const top = axis - r,
      bottom = crown + 2 * eye,
      span = top - bottom;
    const links = Math.max(5, 2 * Math.round(span / (0.58 * r)) + 1);
    const step = span / links;
    for (let j = 0; j < links; j++) {
      const angle = j % 2 === 0 ? 1.22 : -0.35;
      add(
        ring(step * 0.69, step * 0.175)
          .scale(0.77, 1, 1)
          .rotateY(angle),
        silver,
        0,
        bottom + (j + 0.5) * step,
      );
    }
    if (style === 'goldBrick' || style === 'redBrick') {
      const color = style === 'goldBrick' ? gold : 0xd42e23,
        d = w * 0.61;
      add(round(w, crown, 0.13 * w, 1), color, 0, crown / 2, d / 2 - 0.065 * w);
      for (const s of [-1, 1]) {
        add(round(w * 0.09, crown, d, 1), color, w * 0.455 * s, crown / 2);
        add(round(w * 0.83, 0.09 * w, d, 1), color, 0, s < 0 ? 0.045 * w : crown - 0.045 * w);
        for (let j = 0; j < 4; j++) {
          const knob = stud(color, 0.152 * w, 0.106 * w);
          knob.position.set(s * 0.25 * w, ((j + 0.5) * crown) / 4, d / 2 - 0.01);
          root.add(knob);
        }
      }
      for (let j = 1; j < 4; j++) {
        const section = [
          [0.15, -0.296],
          [0.203, -0.296],
          [0.203, 0.19],
          [0.15, 0.19],
          [0.15, -0.296],
        ];
        add(
          new T.LatheGeometry(
            section.map(([x, y]) => new T.Vector2(x! * w, y! * w)),
            32,
          ).rotateX(pi / 2),
          color,
          0,
          (j * crown) / 4,
        );
      }
      root.rotation.set(0.09, style === 'redBrick' ? 0.27 : -0.09, 0);
    } else {
      const baby = style === 'child',
        sonic = style === 'spikes',
        hood = style === 'hood',
        trooper = style === 'helmet',
        wizard = style === 'wizard';
      const body = { child: 0xa57b56, spikes: blue, hood: 0x88101a, helmet: white, wizard: 0x454449, gold, cape: ink }[style];
      const hands = baby ? 0x64946b : sonic ? white : wizard ? flesh : style === 'gold' ? gold : ink;
      const leg = hood ? 0x323135 : wizard ? ink : body;
      const waist = belt * 0.88;
      add(round(w, belt * 0.17, 0.58 * w, 1.5), body, 0, 0.94 * belt, 0, true);
      for (const s of [-1, 1]) {
        const x = s * 0.252 * w;
        add(round(w * 0.476, waist * 0.845, 0.51 * w, 2), leg, x, waist * 0.55, 0, !wizard);
        add(tube(waist * 0.23, 0.473 * w).rotateZ(pi / 2), leg, x, waist * 0.79, 0, !wizard);
        add(round(0.475 * w, waist * 0.211, 0.657 * w, 2), sonic ? red : leg, x, waist * 0.106, 0.073 * w, true);
        if (!baby)
          for (const y of [0.31, 0.76])
            add(tube(0.115 * w, 0.018 * w).rotateX(pi / 2), style === 'gold' ? 0xb87819 : 0x363638, x, waist * y, -0.254 * w);
        const mid = (neck + belt) / 2;
        const bent = [
          vector(0.36 * w, neck - 0.137 * w),
          vector(0.532 * w, neck - 0.17 * w),
          vector(0.633 * w, mid, 0.035 * w),
          vector(0.684 * w, belt + 0.106 * w, 0.1 * w),
        ];
        const arm = new T.CatmullRomCurve3(bent.map((v) => v.multiply(vector(s, 1, 1))));
        add(new T.TubeGeometry(arm, 16, 0.12 * w, 14), sonic ? flesh : body, 0, 0, 0, true);
        const end = arm.getPoint(1);
        add(oval(0.12 * w, 0.055 * w, 0.12 * w), sonic ? flesh : body, end.x, end.y, end.z, true);
        add(tube(0.076 * w, 0.16 * w), hands, s * 0.69 * w, belt + 0.06 * w, 0.1 * w);
        for (const angle of [-0.195 * pi, 1.195 * pi]) {
          add(
            oval(0.053 * w, 0.053 * w, 0.053 * w),
            hands,
            (s * 0.7 + Math.cos(angle) * 0.138) * w,
            belt + (-0.097 + Math.sin(angle) * 0.138) * w,
            0.11 * w,
          );
        }
        add(
          new T.TorusGeometry(w * 0.138, w * 0.053, 12, 32, pi * 1.39).rotateZ(-0.195 * pi),
          hands,
          s * 0.7 * w,
          belt - 0.097 * w,
          0.11 * w,
        );
      }
      const torso = round(w, neck - belt, 0.57 * w, 3);
      const p = torso.getAttribute('position');
      for (let j = 0; j < p.count; j++) p.setX(j, p.getX(j) * (0.89 - (0.19 * p.getY(j)) / (neck - belt)));
      torso.computeVertexNormals();
      add(torso, body, 0, (neck + belt) / 2, 0, true);
      add(tube(0.214 * w, 0.19 * w), body, 0, neck);
      const y = (neck + crown) / 2,
        h = crown - neck;
      if (baby) {
        add(oval(w * 0.74, h * 0.49, w * 0.56), hands, 0, y, 0, true);
        for (const s of [-1, 1]) {
          add(new T.ConeGeometry(h * 0.263, w * 1.15, 18).rotateZ(-s * 1.34), hands, s * w * 0.88, y);
          add(oval(w * 0.16, h * 0.129, w * 0.076), ink, s * w * 0.267, y + 0.055 * h, w * 0.505, true);
        }
      } else if (style === 'gold') {
        add(tube(0.34 * w, h * 0.72), gold, 0, y - 0.03 * h, 0, true);
        add(tube(0.158 * w, h * 0.185), gold, 0, crown - 0.092 * h);
      } else if (wizard) {
        add(round(0.662 * w, h * 0.714, 0.66 * w, w * 0.21), flesh, 0, neck + 0.386 * h, 0, true);
        add(oval(0.389 * w, 0.306 * h, w * 0.376), 0x251e1b, 0, neck + 0.721 * h, -0.035 * w, true);
        for (let j = -2; j <= 2; j++)
          add(
            oval(w * 0.107, 0.19 * h, 0.09 * w).rotateZ(0.32 * j),
            0x251e1b,
            j * w * 0.123,
            neck + (0.729 - 0.027 * j * j) * h,
            0.248 * w,
            true,
          );
      } else {
        add(round((sonic ? 1.097 : trooper ? 0.953 : hood ? 0.877 : 0.773) * w, h, w * 0.9, w * 0.344), body, 0, y, 0, true);
        if (trooper) {
          add(oval(0.568 * w, 0.24 * h, 0.53 * w), white, 0, neck + 0.3 * h, 0, true);
          add(tube(0.477 * w, h * 0.088), ink, 0, y + h * 0.13, 0, true);
          add(round(w * 0.63, h * 0.28, 0.242 * w, 9), white, 0, neck + 0.129 * h, 0.377 * w, true);
        }
        if (sonic || style === 'cape') {
          for (const s of [-1, 1])
            add(
              new T.ConeGeometry(w * (sonic ? 0.172 : 0.095), w * (sonic ? 0.32 : 0.49), 20).rotateZ(-s * 0.13),
              body,
              s * w * (sonic ? 0.368 : 0.299),
              crown + (sonic ? -0.092 : 0.092) * w,
              0,
              true,
            );
        }
        if (sonic) {
          for (const s of [-1, 1])
            for (const level of [-1, 1])
              add(
                new T.ConeGeometry(w * 0.246, w * 0.68, 16).rotateX(-2.21).rotateY(-s * 0.34),
                body,
                s * 0.315 * w,
                y + h * 0.206 * level,
                -0.51 * w,
              );
          add(oval(0.387 * w, h * 0.173, 0.2 * w), flesh, 0, neck + 0.172 * h, 0.38 * w, true);
          add(oval(0.076 * w, 0.076 * w, 0.09 * w), ink, 0, neck + 0.259 * h, 0.565 * w);
        }
        if (style === 'cape') {
          const cape = new T.Shape();
          cape
            .moveTo(-0.4 * w, neck)
            .quadraticCurveTo(-0.95 * w, neck - 0.03 * w, -1.25 * w, 0.12 * w)
            .quadraticCurveTo(-0.48 * w, -0.05 * w, 0, 0.18 * w)
            .quadraticCurveTo(0.64 * w, 0, 1.54 * w, 0.25 * w)
            .quadraticCurveTo(0.97 * w, neck - 0.19 * w, 0.4 * w, neck)
            .closePath();
          const cloth = new T.ExtrudeGeometry(cape, { depth: 2, bevelSize: 1, bevelThickness: 1, bevelSegments: 2 });
          const v = cloth.getAttribute('position');
          for (let k = 0; k < v.count; k++) v.setZ(k, v.getZ(k) - w * (0.41 + 0.069 * Math.sin(v.getX(k) * 0.15)));
          cloth.computeVertexNormals();
          add(cloth, ink);
        }
      }
      root.rotation.y = -0.085;
    }
  }
  const bounds = new T.Box3().setFromObject(root, true);
  const size = bounds.getSize(vector(0, 0));
  bounds.getCenter(root.position).negate();
  root.position.y = -bounds.min.y;
  group.add(root);
  return {
    group,
    name: 'Accessory',
    frame: { width: size.x, height: size.y },
    step() {},
    sync() {},
    busy: () => false,
    grab: () => null,
    nudge() {},
    hint: () => '',
    actions: () => [],
    act() {},
    state: () => ({}),
    dispose() {
      map.dispose();
      relief?.dispose();
    },
  };
}

export async function accessory(item: LegoItem, url: string) {
  if (item.skin.file !== item.id + '.skin.webp' || !/^lego-[a-z0-9-]+$/.test(item.id)) throw Error('Invalid accessory skin');
  const photo = new Image();
  photo.src = new URL(item.skin.file, new URL(url, location.href)).href;
  await photo.decode();
  const { accessory: part } = item as LegoItem & { accessory: Part };
  return (host: StageHost) => reveal(host, item, carton(item, photo), assembled(photo, part), { opened: host.opened });
}
