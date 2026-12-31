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
  gold = 0xffce6b,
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

// The print wraps the face. Keep the seam behind the head.
function glasses() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 320 });
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffbd92';
  g.fillRect(0, 0, 1024, 320);
  g.translate(512, 174);
  g.fillStyle = g.strokeStyle = '#191717';
  g.lineWidth = 9;
  g.lineCap = 'round';
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    g.beginPath();
    g.arc(64, 0, 49, 0, 2 * pi);
    g.moveTo(112, -6);
    g.lineTo(241, -23);
    g.moveTo(25, -59);
    g.quadraticCurveTo(69, -95, 99, -73);
    g.stroke();
    g.beginPath();
    g.ellipse(63, 0, 19, 24, 0, 0, 2 * pi);
    g.fill();
    g.fillStyle = 'white';
    g.beginPath();
    g.arc(59, -9, 7, 0, 2 * pi);
    g.fill();
    g.restore();
  }
  g.beginPath();
  g.moveTo(-16, -6);
  g.quadraticCurveTo(0, -19, 16, -6);
  g.moveTo(-37, 79);
  g.quadraticCurveTo(8, 96, 40, 73);
  g.stroke();
  g.strokeStyle = '#984631';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(-55, -126);
  g.lineTo(-37, -101);
  g.lineTo(-51, -104);
  g.lineTo(-36, -83);
  g.stroke();
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function assembled(photo: HTMLImageElement, part: Part): Item {
  const group = new T.Group(),
    root = new T.Group();
  const map = new T.Texture(photo);
  map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
  map.anisotropy = 4;
  let relief: T.CanvasTexture | undefined;
  let face: T.CanvasTexture | undefined;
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
    const base = finish(color);
    const material = base.clone();
    material.onBeforeCompile = base.onBeforeCompile;
    material.map = relief;
    material.bumpMap = relief;
    material.bumpScale = color === gold ? 0.7 : 0.4;
    if (color === gold) material.color.setHex(0xffc848);
    const cap = new T.Mesh(new T.CircleGeometry(r * 0.953, 36), material);
    cap.position.z = depth + 0.001;
    const shell = new T.LatheGeometry(
      [
        [0, 0],
        [r, 0],
        [r, (color === gold ? 0.82 : 0.91) * depth],
        [r * 0.984, 0.97 * depth],
        [r * 0.952, depth],
        [0, depth],
      ].map(([x, y]) => new T.Vector2(x!, y!)),
      36,
    );
    top.add(new T.Mesh(shell.rotateX(pi / 2), finish(color)), cap);
    if (color === gold) {
      const lip = new T.Mesh(ring(r * 0.932, r * 0.074), finish(color));
      lip.position.z = depth - r * 0.043;
      top.add(lip);
    }
    return top;
  }
  const stock = new Map<string, T.MeshStandardMaterial>();
  const finish = (color: number, print = false) => {
    const key = color + '-' + print;
    const metal = color === silver || color === gold;
    if (!stock.has(key)) {
      const m = new T.MeshStandardMaterial({
        color,
        roughness: color === gold ? 0.085 : metal ? 0.21 : 0.36,
        metalness: color === gold ? 0.98 : metal ? 0.83 : 0.025,
      });
      if (color === gold) {
        m.envMapIntensity = 1.6;
        // Reflections of the bright vertical studio panels in the polished gold.
        m.onBeforeCompile = (s) => {
          s.fragmentShader = s.fragmentShader.replace(
            '#include <opaque_fragment>',
            `
            vec3 ray = reflect(-normalize(vViewPosition), normal);
            float strip = 1. - smoothstep(.15,.25,abs(ray.x + .07 + .17*ray.y));
            float side = 1. - smoothstep(.025,.09,abs(abs(ray.x)-.87));
            float gloss = (.87 - .36*smoothstep(.1,.36,abs(ray.y)))*strip + 3.7*side;
            gloss *= 1. - .92*smoothstep(.09,.23,abs(ray.y))*(1.-smoothstep(.28,.36,abs(ray.y)));
            gloss += 2.5*smoothstep(.35,.4,ray.y);
            gloss += 2.8*smoothstep(.94,.998,abs(ray.y));
            outgoingLight += diffuseColor.rgb*gloss*(.34 + .66*smoothstep(-.4,.4,ray.z));
            outgoingLight += vec3(1.,.96,.87)*smoothstep(.42,.6,abs(ray.x))*side*.6;
            #include <opaque_fragment>`,
          );
        };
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
    if (color === gold) printed = false;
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
      root.rotation.set(style === 'redBrick' ? 0.09 : 0.2, style === 'redBrick' ? 0.27 : -0.066, 0);
    } else {
      const baby = style === 'child',
        sonic = style === 'spikes',
        hood = style === 'hood',
        trooper = style === 'helmet',
        wizard = style === 'wizard';
      const body = { child: 0xa57b56, spikes: blue, hood: 0x88101a, helmet: white, wizard: 0x514e50, gold, cape: ink }[style];
      const hands = baby ? 0x64946b : sonic ? white : wizard ? flesh : style === 'gold' ? gold : ink;
      const leg = hood ? 0x323135 : wizard ? ink : body;
      const waist = belt * 0.88;
      add(round(w, belt * 0.17, 0.58 * w, 1.5), body, 0, 0.94 * belt, 0, !wizard);
      for (const s of [-1, 1]) {
        const x = s * 0.252 * w;
        add(round(w * 0.476, waist * 0.845, 0.51 * w, 2), leg, x, waist * 0.55, 0, !wizard);
        add(tube(waist * (style === 'gold' ? 0.3 : 0.23), 0.473 * w).rotateZ(pi / 2), leg, x, waist * 0.79, 0, !wizard);
        add(round(0.475 * w, waist * 0.211, 0.657 * w, 2), sonic ? red : leg, x, waist * 0.106, 0.073 * w, !wizard);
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
        add(new T.TubeGeometry(arm, 16, 0.12 * w, 14), sonic ? flesh : body, 0, 0, 0, !wizard);
        const end = arm.getPoint(1);
        add(oval(0.12 * w, 0.055 * w, 0.12 * w), sonic ? flesh : body, end.x, end.y, end.z, !wizard);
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
      add(torso, body, 0, (neck + belt) / 2, 0, !wizard);
      if (wizard) {
        // School jumper, shirt collar and striped tie.
        const print = (color: number, points: [number, number][], layer: number) => {
          const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x * w, neck - y * w)));
          add(new T.ShapeGeometry(shape), color, 0, 0, (0.286 + layer * 0.001) * w);
        };
        print(
          ink,
          [
            [-0.3, 0.038],
            [0.3, 0.038],
            [0, 0.34],
          ],
          1,
        );
        print(
          white,
          [
            [-0.232, 0.04],
            [0.232, 0.04],
            [0, 0.264],
          ],
          2,
        );
        print(
          0x931d25,
          [
            [-0.08, 0.041],
            [0.08, 0.041],
            [0.048, 0.115],
            [0.075, 0.207],
            [0, 0.28],
            [-0.075, 0.207],
            [-0.048, 0.115],
          ],
          3,
        );
        print(
          0xf8b73d,
          [
            [-0.05, 0.123],
            [0.057, 0.154],
            [0.072, 0.2],
            [-0.061, 0.163],
          ],
          4,
        );
        print(
          0x931d25,
          [
            [-0.467, 0.648],
            [0.467, 0.648],
            [0.467, 0.71],
            [-0.467, 0.71],
          ],
          1,
        );
        print(
          0xf8b73d,
          [
            [-0.467, 0.667],
            [0.467, 0.667],
            [0.467, 0.69],
            [-0.467, 0.69],
          ],
          2,
        );
      }
      add(tube(0.214 * w, 0.19 * w), body, 0, neck);
      const y = (neck + crown) / 2,
        h = crown - neck;
      if (baby) {
        add(oval(w * 0.74, h * 0.49, w * 0.56), hands, 0, y, 0, true);
        for (const s of [-1, 1]) {
          add(new T.ConeGeometry(h * 0.263, w * 1.15, 18).rotateZ(-s * 1.34), hands, s * w * 0.88, y);
          add(oval(w * 0.16, h * 0.129, w * 0.076), ink, s * w * 0.267, y + 0.055 * h, w * 0.505, true);
        }
      } else if (wizard || style === 'gold') {
        const profile = [
          [0, 0.036],
          [0.26, 0.036],
          [0.321, 0.069],
          [0.342, 0.107],
          [0.342, 0.612],
          [0.328, 0.65],
          [0.277, 0.683],
          [0, 0.683],
        ];
        const head = new T.LatheGeometry(
          profile.map(([r, t]) => new T.Vector2(r! * w, t! * w)),
          64,
          pi,
        );
        const uv = head.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setY(i, head.getAttribute('position').getY(i) / (0.7 * w));
        const mould = add(head, wizard ? flesh : gold, 0, neck);
        if (wizard) {
          face = glasses();
          mould.material = new T.MeshStandardMaterial({ map: face, roughness: 0.46 });
          const hair = 0x1e1918;
          add(oval(0.458 * w, 0.282 * h, 0.427 * w), hair, 0, neck + 0.728 * h, -0.023 * w);
          add(oval(0.416 * w, 0.355 * h, 0.271 * w), hair, 0, neck + 0.524 * h, -0.193 * w);
          for (const side of [-1, 1]) {
            add(oval(0.095 * w, 0.269 * h, 0.181 * w).rotateZ(-0.25 * side), hair, side * 0.345 * w, neck + 0.508 * h, 0.046 * w);
          }
          // Sweep the fringe away from the parting above the left eye.
          for (const [x, height, angle, z] of [
            [-0.338, 0.61, -0.35, 0.198],
            [-0.246, 0.727, -0.38, 0.312],
            [-0.035, 0.744, 0.38, 0.353],
            [0.105, 0.735, 0.71, 0.351],
            [0.227, 0.704, 0.61, 0.285],
            [0.34, 0.63, 0.4, 0.182],
          ] as const) {
            add(oval(0.096 * w, 0.215 * h, 0.099 * w).rotateZ(angle), hair, x * w, neck + height * h, z * w);
          }
        } else add(tube(0.162 * w, 0.153 * w), gold, 0, crown - 0.076 * w);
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
      face?.dispose();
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
