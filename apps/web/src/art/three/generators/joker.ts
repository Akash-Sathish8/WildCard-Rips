import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Item, StageHost } from '../stage';
import { lathe, profile } from './turned';
import { dimples } from './golf/dozen';

export interface JokerItem {
  id: string;
  category: 'fragrances' | 'makeup' | 'golf';
  title: string;
  brand: string;
  line: string;
  accent: string;
  cap?: string;
  label?: string;
  joker: 'spray' | 'dab' | 'liner' | 'mascara' | 'balm' | 'tin' | 'ball' | 'tees' | 'step';
}

type Ink = CanvasRenderingContext2D;
function print(g: Ink, text: string, y: number, size: number, width = 236, face = 'bold Arial', x = 512) {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const space = face.lastIndexOf(' ');
  g.font = face.slice(0, space + 1) + size + 'px ' + face.slice(space + 1);
  g.fillText(text, x, y, width);
}

/** Labels wrap the solid, so the same ink is visible when the item turns over. */
function artwork(bg: string, draw: (g: Ink) => void, height = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, height);
  draw(g);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

const finish = (color: string, metalness = 0, roughness = 0.32) => new T.MeshStandardMaterial({ color, metalness, roughness });
function add(parent: T.Group, shape: T.BufferGeometry, material: T.Material, y = 0, x = 0, z = 0) {
  const mesh = new T.Mesh(shape, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
function turned(parent: T.Group, mat: T.Material, points: Parameters<typeof profile>[0]) {
  return add(parent, lathe(profile(points)), mat);
}
function barrel(parent: T.Group, mat: T.Material, r: number, bottom: number, top: number) {
  return turned(parent, mat, [
    [0, bottom],
    [r, bottom, 0.002],
    [r, top, 0.002],
    [0, top],
  ]);
}
function wrap(parent: T.Group, texture: T.Texture, r: number, bottom: number, top: number) {
  const surface = new T.CylinderGeometry(r, r, top - bottom, 80, 1, true, Math.PI);
  add(parent, surface, new T.MeshStandardMaterial({ map: texture, roughness: 0.4 }), (bottom + top) / 2);
}

function vial(p: JokerItem, body: T.Group, lid: T.Group) {
  const dab = p.joker === 'dab';
  const large = p.title.includes('0.17 oz');
  const r = large ? 0.088 : p.title.includes('0.06 oz') ? 0.077 : 0.064;
  const top = dab ? 0.86 : 0.73;
  const accent = '#' + p.accent;
  const glass = new T.MeshPhysicalMaterial({ color: '#effaff', transparent: true, opacity: 0.26, roughness: 0.09, clearcoat: 1, depthWrite: false });
  const metal = finish('#dad7cc', 0.83, 0.21);
  turned(body, glass, [
    [0, 0],
    [r, 0, 0.012],
    [r, top - 0.023, 0.012],
    [r * 0.73, top],
    [r * 0.73, top + 0.014],
    [r * 0.57, top + 0.014],
    [r * 0.57, top],
    [r - 0.006, top - 0.024],
    [r - 0.006, 0.028, 0.01],
    [0, 0.028],
  ]);
  barrel(
    body,
    new T.MeshPhysicalMaterial({ color: large ? '#edac49' : '#ffdd94', transparent: true, opacity: 0.54, roughness: 0.12 }),
    r - 0.007,
    0.031,
    top - 0.102,
  );
  barrel(body, finish('#faefd8', 0.18), r * 0.85, 0.008, 0.017);
  const dark = ['152b4b', '393837'].includes(p.label!);
  const label = artwork('#' + p.label, (g) => {
    g.fillStyle = accent;
    g.fillRect(0, 28, 1024, 9);
    g.fillRect(0, 974, 1024, 9);
    if (p.brand === 'PRADA') g.fillRect(456, 340, 112, 178);
    g.fillStyle = dark ? '#fff' : '#241b21';
    print(g, p.brand, 183, p.brand === 'Dolce' ? 98 : 62, 255, p.brand === 'Dolce' ? 'italic Georgia' : 'bold Georgia');
    if (p.brand !== 'PRADA') {
      g.fillStyle = accent;
      print(g, '✦', 434, 106);
    }
    g.fillStyle = dark ? '#fff' : accent;
    print(g, p.line, 648, 65, 254, 'bold Georgia');
    g.fillStyle = dark ? '#fff' : '#201a20';
    print(g, p.title.split(' ').slice(-4, -3)[0]!.toUpperCase(), 820, 34);
    print(g, p.title.endsWith('on card') ? 'SAMPLE' : p.title.split(' ').slice(-3, -1).join(' '), 901, 35);
    print(g, p.brand, 514, 50, 228, 'bold Arial', 128);
  });
  wrap(body, label, r + 0.0007, 0.09, top - 0.146);
  const cap = finish('#' + p.cap, large || p.cap === 'd5a147' ? 0.72 : 0.24, 0.23);
  if (dab) {
    barrel(lid, finish('#fff7df'), 0.009, 0.32, top + 0.02);
    barrel(lid, cap, r * 0.55, top - 0.04, top + 0.02);
  } else {
    barrel(body, finish('#fff8da'), 0.005, 0.04, top);
    barrel(body, metal, r * 0.96, top, top + 0.067);
    barrel(body, finish('#eeeae5'), r * 0.64, top + 0.067, top + 0.176);
    add(body, new T.SphereGeometry(0.009, 16, 10), finish('#25212a'), top + 0.137, 0, r * 0.62);
  }
  turned(lid, cap, [
    [r * 0.98, top],
    [r * 1.05, top],
    [r * 1.05, 1, 0.01],
    [0, 1],
    [0, 0.99],
    [r * 0.98, 0.99],
    [r * 0.98, top],
  ]);
  barrel(lid, metal, r * 1.06, top + 0.015, top + 0.023);
}

function cosmetics(p: JokerItem, body: T.Group, lid: T.Group) {
  const black = finish('#17151a', 0.14);
  const shade = finish('#' + p.accent);
  const silver = finish('#d0cfd5', 0.86, 0.19);
  const wordmark = (line: string, bg: string) =>
    artwork(bg, (g) => {
      g.translate(512, 512);
      g.rotate(-Math.PI / 2);
      g.fillStyle = '#ffffff';
      print(g, 'e.l.f.', 0, 174, 300, 'normal Arial', -282);
      print(g, line, 0, 88, 510, 'bold Arial', 171);
    });
  if (p.joker === 'liner') {
    barrel(body, black, 0.032, 0, 0.778);
    barrel(body, shade, 0.0322, 0, 0.111);
    wrap(body, wordmark('CREAM GLIDE', '#17151a'), 0.0322, 0.22, 0.591);
    barrel(body, silver, 0.0324, 0.758, 0.767);
    turned(body, finish('#d7af89'), [
      [0, 0.778],
      [0.032, 0.778],
      [0.009, 0.857],
      [0, 0.857],
    ]);
    turned(body, shade, [
      [0, 0.85],
      [0.011, 0.85],
      [0.003, 0.882, 0.002],
      [0, 0.882],
    ]);
    turned(lid, black, [
      [0.032, 0.77],
      [0.034, 0.77],
      [0.034, 1, 0.004],
      [0, 1],
      [0, 0.995],
      [0.032, 0.995],
      [0.032, 0.77],
    ]);
  } else if (p.joker === 'mascara') {
    const clear = new T.MeshPhysicalMaterial({ color: '#d7f0fa', transparent: true, opacity: 0.32, depthWrite: false, clearcoat: 1, roughness: 0.1 });
    barrel(lid, black, 0.059, 0.302, 0.698);
    wrap(lid, wordmark('BROW & LASH', '#18171b'), 0.0594, 0.31, 0.69);
    for (const sign of [-1, 1]) {
      const socket = new T.Group();
      socket.position.y = 0.5;
      socket.rotation.z = sign < 0 ? Math.PI : 0;
      (sign > 0 ? body : lid).add(socket);
      barrel(socket, clear, 0.059, 0.2, 0.5);
      barrel(socket, silver, 0.059, 0.198, 0.213);
      barrel(socket, silver, 0.058, 0.483, 0.492);
      const wand = new T.Group();
      wand.position.y = 0.5;
      wand.rotation.z = socket.rotation.z;
      lid.add(wand);
      barrel(wand, black, 0.009, 0.18, 0.457);
      const brush = finish('#29252a');
      const teeth = new T.InstancedMesh(new T.CylinderGeometry(0.001, 0.003, 0.026, 5), brush, 192);
      for (let i = 0; i < 192; i++) {
        const a = i * 2.4;
        teeth.setMatrixAt(
          i,
          new T.Matrix4()
            .makeRotationY(a)
            .multiply(new T.Matrix4().makeRotationZ(Math.PI / 2))
            .setPosition(0.017 * Math.cos(a), 0.302 + i * 0.0008, -0.017 * Math.sin(a)),
        );
      }
      wand.add(teeth);
    }
  } else {
    const tube = new T.CylinderGeometry(0.118, 0.087, 0.7, 80, 40, true, Math.PI);
    const v = tube.attributes.position!;
    for (let i = 0; i < v.count; i++) {
      const t = (v.getY(i) + 0.35) / 0.7;
      v.setXYZ(i, v.getX(i) * (1 + 0.34 * t), v.getY(i), v.getZ(i) * (1 - 0.955 * t * t));
    }
    tube.computeVertexNormals();
    const map = artwork('#' + p.accent, (g) => {
      g.fillStyle = '#812339';
      print(g, 'e.l.f.', 342, 216, 296, 'normal Arial');
      print(g, 'SQUEEZE ME', 651, 67, 246);
      print(g, 'LIP BALM', 733, 52, 210, 'normal Arial');
    });
    add(body, tube, new T.MeshStandardMaterial({ map, roughness: 0.38 }), 0.627);
    add(body, new RoundedBoxGeometry(0.317, 0.028, 0.016, 2, 0.004), shade, 0.986);
    barrel(body, shade, 0.087, 0.244, 0.278);
    barrel(body, finish('#fff1ef'), 0.049, 0.166, 0.245);
    barrel(lid, finish('#ee7091'), 0.088, 0, 0.242);
  }
}

function golf(p: JokerItem, body: T.Group, lid: T.Group) {
  if (p.joker === 'ball') {
    const map = artwork(
      '#fff',
      (g) => {
        g.fillStyle = '#' + p.accent;
        g.fillRect(0, 205, 1024, 102);
        g.fillStyle = '#15171b';
        for (const y of [205, 301]) g.fillRect(0, y, 1024, 6);
        for (const x of [256, 768]) {
          print(g, 'TaylorMade', 151, 29, 188, 'italic bold Arial', x);
          print(g, '1', 185, 22, 60, 'bold Arial', x);
          print(g, 'TOUR RESPONSE', 256, 17, 148, 'italic bold Arial', x);
          g.fillRect(x - 122, 254, 43, 4);
          g.fillRect(x + 79, 254, 43, 4);
          print(g, '◀', 256, 15, 20, 'bold Arial', x - 123);
          print(g, '▶', 256, 15, 20, 'bold Arial', x + 123);
        }
      },
      512,
    );
    const ball = add(
      body,
      new T.SphereGeometry(0.5, 96, 64),
      new T.MeshStandardMaterial({ map, roughness: 0.34, normalMap: dimples(), normalMapType: T.ObjectSpaceNormalMap }),
      0.5,
    );
    ball.rotation.z = 0.31;
    return;
  }
  if (p.joker === 'tin') {
    const steel = finish('#cbced0', 0.76, 0.26);
    const base = barrel(body, steel, 0.485, -0.095, 0.025);
    base.rotation.x = Math.PI / 2;
    base.position.y = 0.5;
    const insert = add(body, new RoundedBoxGeometry(0.748, 0.458, 0.01, 3, 0.008), finish('#34373c'), 0.5, 0, 0.032);
    insert.name = 'card insert';
    const rim = add(lid, new T.TorusGeometry(0.486, 0.014, 16, 100), steel, 0.5, 0, 0.048);
    rim.name = 'rolled lip';
    const dome = add(
      lid,
      new T.SphereGeometry(0.487, 96, 64, 0, Math.PI * 2, 0, Math.PI / 2),
      new T.MeshStandardMaterial({
        color: '#f1f2f3',
        metalness: 0.43,
        roughness: 0.3,
        normalMap: dimples(),
        normalMapType: T.ObjectSpaceNormalMap,
        side: T.DoubleSide,
      }),
      0.5,
      0,
      0.049,
    );
    dome.rotation.x = Math.PI / 2;
    dome.scale.y = 0.46;
    return;
  }
  const step = p.joker === 'step';
  const plastic = finish('#' + p.accent, 0.05, 0.21);
  const shaft = lathe(
    profile([
      [0, 0],
      [0.026, 0.153],
      [0.033, 0.59],
      [0.039, 0.824],
      [0.055, 0.9, 0.018],
      [0.081, 0.973, 0.012],
      [0.081, 1, 0.005],
      [0.066, 1],
      [0.05, 0.973],
      [0, 0.962],
    ]),
    40,
  );
  for (let i = 0; i < 6; i++) {
    const tee = new T.Group();
    tee.position.x = (i - 2.5) * 0.175;
    tee.name = 'tee-' + i;
    body.add(tee);
    add(tee, shaft, plastic);
    if (step)
      turned(tee, plastic, [
        [0.027, 0.35],
        [0.077, 0.35, 0.005],
        [0.077, 0.38, 0.004],
        [0.031, 0.475],
        [0.027, 0.475],
      ]);
    for (const y of [0.795, 0.819]) barrel(tee, finish('#faf4df'), 0.04, y, y + 0.012);
  }
  const band = new RoundedBoxGeometry(1.086, 0.27, 0.176, 3, 0.023);
  add(lid, band, finish('#192438'), 0.608);
  const paper = artwork(
    '#192438',
    (g) => {
      g.fillStyle = '#' + p.accent;
      g.fillRect(0, 0, 22, 256);
      g.fillRect(833, 0, 191, 256);
      g.fillStyle = '#fff';
      print(g, 'Hi-Ball', 96, 145, 620, 'italic bold Arial', 426);
      print(g, p.line + '   /   2¾″', 202, 49, 680, 'bold Arial', 426);
      print(g, '6', 125, 150, 148, 'bold Arial', 925);
    },
    256,
  );
  add(lid, new T.PlaneGeometry(1.045, 0.232), new T.MeshStandardMaterial({ map: paper }), 0.608, 0, 0.089);
}

export function makeJoker(host: StageHost, p: JokerItem): Item {
  const group = new T.Group();
  const body = new T.Group();
  const lid = new T.Group();
  group.add(body, lid);
  if (p.category === 'fragrances') vial(p, body, lid);
  else if (p.category === 'makeup') cosmetics(p, body, lid);
  else golf(p, body, lid);
  const tees = p.joker === 'tees' || p.joker === 'step';
  const tin = p.joker === 'tin';
  const ball = p.joker === 'ball';
  const brush = p.joker === 'mascara';
  const travel = brush ? -0.44 : p.joker === 'balm' ? -0.16 : p.joker === 'dab' ? 0.64 : 0.235;
  const width = new T.Box3().setFromObject(group).getSize(new T.Vector3()).x;
  const action = ball ? 'Spin' : tees ? 'Fan out' : tin ? 'Lift lid' : brush ? 'Pull wand' : 'Uncap';
  let t = 0,
    goal = 0,
    speed = 0;
  const toggle = () => {
    goal = 1 - goal;
    if (host.reduced) {
      t = goal;
      speed = 0;
    }
    host.changed();
  };
  return {
    name: p.id,
    group,
    frame: { width, height: 1 },
    view: { yaw: tin ? -0.26 : 0, pitch: tees ? 0.18 : tin ? 0.12 : 0.035 },
    room: () => 1 / (1 + t * (tin ? 0.95 : tees ? 0.52 : ball ? 0 : Math.abs(travel))),
    middle: () => (tin ? 0.5 * t : 0),
    grab: () => null,
    tap: toggle,
    nudge() {},
    hint: () => (goal ? '' : action),
    actions: () => [{ id: 'toggle', label: !goal ? action : ball ? 'Spin back' : tees ? 'Bundle' : 'Close' }],
    act(id, down) {
      if (down && id === 'toggle') toggle();
    },
    step(dt) {
      speed += ((goal - t) * 256 - 32 * speed) * dt;
      t = T.MathUtils.clamp(t + speed * dt, 0, 1);
      if (Math.abs(goal - t) < 0.0005) {
        t = goal;
        speed = 0;
      }
    },
    busy: () => t !== goal,
    sync() {
      if (ball) body.rotation.y = t * Math.PI * 2.5;
      else if (tees) {
        lid.position.y = -0.62 * T.MathUtils.smoothstep(t, 0, 0.52);
        lid.visible = t < 0.52;
        body.children.forEach((tee, i) => {
          tee.rotation.z = (2.5 - i) * 0.16 * T.MathUtils.smoothstep(t, 0.52, 1);
        });
      } else if (tin) {
        lid.position.z = 0.22 * Math.sin(Math.PI * t);
        lid.position.x = 1.03 * T.MathUtils.smoothstep(t, 0.16, 1);
      } else {
        body.position.y = (-travel * t) / 2;
        lid.position.y = (travel * t) / 2;
        if (p.joker === 'balm' || brush) lid.rotation.y = -Math.PI * 2 * t;
      }
    },
    state: () => ({ open: goal === 1, progress: t }),
    dispose() {
      group.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.material.map?.dispose();
          o.material.normalMap?.dispose();
        }
      });
    },
  };
}
