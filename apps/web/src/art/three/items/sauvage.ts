/**
 * OWNER: art. Dior Sauvage EDT 100 ml: a round glass bottle, 14 cm tall. The liquid sloshes, the cap
 * pulls off and drops back on, and with the cap off the nozzle sprays. 1 unit = 10 cm.
 */
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { AIM, Closure } from '../generators/closure';
import { Slosh } from '../generators/slosh';
import { lathe, profile } from '../generators/turned';
import { clearBase, glass, lacquer, liquid, steel } from '../materials';
import { type Item, type StageHost } from '../stage';
import { LETTERS } from './sauvageLetters';

/** One pixel of the front photo (640 tall) in units. */
const PX = 1.4 / 640;
const R = 0.302; // body
const TOP = 1.02; // shoulder
const CAP_R = 0.176;
const CAP_H = 0.359;
const SEAT = 1.041; // the cap's lower edge when on
const FULL = 0.9;
/** Under this the glass is solid. */
const FLOOR = 0.196;
/** The traced lettering, wrapped round the bottle. */
function lettering(): THREE.BufferGeometry {
  const path = new THREE.ShapePath();
  for (const loop of LETTERS) {
    const n = loop.split(' ').map((v) => (Number(v) / 10) * PX);
    path.moveTo(n[0]!, n[1]!);
    for (let i = 2; i < n.length; i += 2) path.lineTo(n[i]!, n[i + 1]!);
    path.lineTo(n[0]!, n[1]!);
  }
  const g = new THREE.ShapeGeometry(path.toShapes());
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const r = R + 0.0016;
    const z = Math.sqrt(r * r - x * x);
    p.setZ(i, z);
    n.setXYZ(i, x / r, 0, z / r);
  }
  return g;
}

/** What the photo shows up the front, through lacquer and liquid. [height, colour] */
const LIQUID = 0xa9bbdc;
const SEEN: [number, number][] = [
  [0.2, 0x8f9fbc],
  [0.236, 0x7c8cab],
  [0.284, 0x60759c],
  [0.38, 0x506484],
  [0.43, 0x445473],
  [0.525, 0x2f3855],
  [0.62, 0x293149],
  [0.86, 0x222840],
  [0.95, 0x171b28],
  [1.02, 0x1d1e29],
];

export function sauvage(host: StageHost): Item {
  const group = new THREE.Group();
  const add = <T extends THREE.Object3D>(o: T, name = '', to: THREE.Object3D = group): T => {
    o.name = name;
    to.add(o);
    return o;
  };

  // Glass, and what is inside it.
  const shell = lathe(profile([[R, FLOOR], ...SEEN.map(([y]): [number, number] => [R, y]).slice(1, -1), [R, TOP - 0.002, 0.03], [0.128, TOP + 0.002, 0.01], [0.122, 1.05]]), 96);
  const colours = new Float32Array(shell.attributes.position!.count * 3);
  const c = new THREE.Color();
  const juice = new THREE.Color(LIQUID);
  for (let i = 0; i < colours.length / 3; i++) {
    const y = shell.attributes.position!.getY(i);
    const k = SEEN.findIndex(([h]) => h >= y);
    const [h1, c1] = SEEN[k < 0 ? SEEN.length - 1 : k]!;
    const [h0, c0] = SEEN[Math.max(0, (k < 0 ? SEEN.length : k) - 1)]!;
    c.set(c0).lerp(new THREE.Color(c1), h1 > h0 ? THREE.MathUtils.clamp((y - h0) / (h1 - h0), 0, 1) : 0);
    // The glass colours what is behind it, so the liquid's own colour is taken out.
    if (y > 0.18) c.setRGB(c.r / juice.r, c.g / juice.g, c.b / juice.b).multiplyScalar(0.8);
    colours.set([c.r, c.g, c.b], i * 3);
  }
  shell.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  add(new THREE.Mesh(shell, glass()), 'glass');

  const cavity: [number, number, number?][] = [[0.0001, 0.205], [0.24, 0.2, 0.05], [0.286, 0.21, 0.05], [0.286, 0.985, 0.05], [0.0001, 0.99]];
  // Points spread through the cavity.
  const drops = Array.from({ length: 360 }, (_, i) => {
    const a = i * 2.39996;
    const r = 0.284 * Math.sqrt((i + 0.5) / 360);
    return new THREE.Vector3(Math.cos(a) * r, 0.2 + 0.775 * ((i * 0.61803) % 1), Math.sin(a) * r);
  });
  const slosh = new Slosh(drops, FULL);
  add(new THREE.Mesh(lathe(profile(cavity), 64), liquid(LIQUID, 0xc9d8f4, slosh.uniforms)), 'liquid');
  add(new THREE.Mesh(lathe(profile([[0.0001, 0.018], [0.2, 0.012, 0.03], [0.262, 0, 0.02], [R, 0.012, 0.03], [R, FLOOR]]), 96), clearBase({ half: [R, R], corner: R, bottom: 0, floor: FLOOR, wall: 0.03, tint: 0x5f78a8 })), 'base');

  const letters = new THREE.MeshPhysicalMaterial({ color: 0xf4f6fa, roughness: 0.42, transparent: true, emissive: 0xffffff, emissiveIntensity: 0.12 });
  add(new THREE.Mesh(lettering(), letters), 'letters').renderOrder = 2;

  // Neck, collar and nozzle.
  const metal = steel();
  const dark = lacquer(0x10131f);
  add(new THREE.Mesh(lathe(profile([[0.159, 1.012], [0.159, 1.039, 0.005], [0.13, 1.041, 0.006], [0.128, 1.115, 0.01], [0.09, 1.12, 0.006], [0.0001, 1.12]])), metal), 'collar');
  const pump = add(new THREE.Group(), 'pump');
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 20), metal), '', pump).position.y = 1.13;
  add(new THREE.Mesh(lathe(profile([[0.0001, 1.152], [0.082, 1.152, 0.008], [0.082, 1.262, 0.016], [0.06, 1.264, 0.01], [0.0001, 1.256]])), dark), 'nozzle', pump);
  const hole = add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 20), metal), '', pump);
  hole.position.set(AIM.x * 0.081, 1.212, AIM.z * 0.081);
  hole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(AIM.x, 0, AIM.z).normalize());
  const dot = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.014, 12), new THREE.MeshBasicMaterial({ color: 0x020203 })), '', hole);
  dot.position.y = 0;
  // The cap, with its three grooves. Its own origin is its middle.
  const cap = new THREE.Group();
  const g = 0.0055;
  const ring = (y: number): [number, number, number?][] => [[CAP_R, y - 0.007, 0.003], [CAP_R - g, y - 0.004], [CAP_R - g, y + 0.004], [CAP_R, y + 0.007, 0.003]];
  const h2 = CAP_H / 2;
  const capShape = profile([
    [CAP_R - 0.022, h2 - 0.03],
    [CAP_R - 0.022, -h2 + 0.012],
    [CAP_R - 0.02, -h2, 0.004],
    [CAP_R - 0.018, -h2, 0.004],
    [CAP_R - 0.012, -h2 + 0.018, 0.006],
    [CAP_R, -h2 + 0.024, 0.005],
    ...ring(-h2 + 0.085),
    ...ring(-h2 + 0.17),
    ...ring(-h2 + 0.258),
    [CAP_R, h2, 0.014],
    [0.0001, h2],
  ]);
  const capMesh = new THREE.Mesh(lathe(capShape), lacquer(0x0b0d16));
  (capMesh.material as THREE.Material).side = THREE.DoubleSide;
  capMesh.name = 'cap';
  const lid = new THREE.Mesh(new THREE.CircleGeometry(CAP_R - 0.02, 40), dark);
  lid.rotation.x = Math.PI / 2;
  lid.position.y = h2 - 0.03;
  cap.add(capMesh, lid);
  group.add(cap);
  const tall = (r: number, h: number) => new CANNON.Cylinder(r, r, h, 20);
  const closure = new Closure(host, {
    cap: { group: cap, r: CAP_R, h: CAP_H, seat: SEAT },
    pump: { group: pump, at: 1.212, out: 0.082, travel: 0.034 },
    walls: [
      [tall(R, TOP), new CANNON.Vec3(0, TOP / 2, 0)],
      [tall(0.1, 0.23), new CANNON.Vec3(0, TOP + 0.115, 0)],
    ],
    clear: 0.24,
    beside: 0.54,
    reach: 0.62,
    onSpray: (dt) => (slosh.fill = Math.max(0.35, slosh.fill - 0.012 * dt)),
  });
  group.add(closure.press);

  return {
    name: 'bottle',
    group,
    frame: { width: 0.98, height: 1.4 },
    small: [pump],
    room: () => (closure.cap === 'on' ? 1 : 0.84),
    middle: () => 0,
    step(dt, feel) {
      slosh.step(dt, feel);
      closure.step(dt);
    },
    sync() {
      closure.sync();
      slosh.sync();
    },
    busy: () => closure.busy() || slosh.busy(),
    grab: (hit) => closure.grab(hit),
    nudge: () => closure.nudge(),
    hint: () => closure.hint(),
    actions: () => closure.actions(),
    act: (id, down) => closure.act(id, down),
    state: () => ({ ...closure.state(), fill: slosh.fill, surfaceTilt: slosh.tilt }),
    dispose: () => closure.dispose(),
  };
}
