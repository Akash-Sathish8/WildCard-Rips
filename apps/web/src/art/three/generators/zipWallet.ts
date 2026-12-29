import { poseCover } from './hinge';
/** Straight zipper seen across the face or along the top of a purse. */
import * as THREE from 'three';
import type { WalletItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';
import { gold, steel } from '../materials';
import { LIGHT, print } from './bottle';
import { LEATHER, lining, plate, skinOf } from './leather';
import { paint } from './seen';
import { loopsOf, printOf, spanAt, sticker, UNITS } from './shape';

export type Zip = { at: number; top: boolean; start: number; brass: boolean };
export function zipWallet(host: StageHost, item: WalletItem, zip: Zip): Item {
  const k = THREE.MathUtils.clamp(item.heightCm ?? 9, 6, 13) / 10 / UNITS;
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const skin = skinOf(item, textures);
  const dark = lining(item, 0.42);
  const h = UNITS * k;
  const w = item.width * k;
  const loops = loopsOf(item.parts[0]!.path);
  const y = zip.at * k;
  poseCover(group, item.wallet, h);
  const seen = (x: number, v: number): [number, number] => [x / w + 0.5, 1 - v / h];
  const outline: [number, number][] = [];
  for (let i = 0; i <= 96; i++) {
    const v = (zip.top ? y - 0.003 : h) * (0.5 - Math.cos((i * Math.PI) / 96) * 0.5);
    const e = spanAt(loops, THREE.MathUtils.clamp(v / k, 12, UNITS - 12));
    if (e) {
      outline.push([e[1] * k, v]);
      outline.unshift([e[0] * k, v]);
    }
  }
  const put = (g: THREE.BufferGeometry, m: THREE.Material, to = group) => {
    const obj = new THREE.Mesh(g, m);
    to.add(obj);
    return obj;
  };
  put(plate(outline, 0.045, 0.025, seen), skin);
  put(plate(outline, -0.02, 0.025, seen), skin);
  put(plate(outline, 0.02, 0.04), dark);
  const ink = printOf(item.art, k);
  if (ink) {
    textures.push(ink.map);
    const label = put(sticker(ink, () => [0.045, 0, 1]), paint(print(), { seen: ink.map, ...LIGHT.satin, glow: LEATHER.glow }));
    label.name = 'letters';
    label.renderOrder = 3;
  }
  const chain = zipper(host, zip, w, k, dark);
  chain.group.position.set(0, y, zip.top ? 0 : 0.045);
  group.add(chain.group);
  return {
    ...chain, name: 'wallet', group, frame: { width: w + 0.25, height: h },
    dispose: () => textures.forEach((t) => t.dispose()),
  };
}

export function zipper(host: StageHost, { top, start, brass, at: startHeight }: Zip, w: number, k: number, dark: THREE.Material) {
  const metal = brass ? gold() : steel();
  const put = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Group) => {
    const mesh = new THREE.Mesh(g, m);
    to.add(mesh);
    return mesh;
  };
  // Local y runs across the tapes, local z out of the purse.
  const track = new THREE.Group();
  if (top) track.rotation.x = -Math.PI / 2;
  const half = w / 2 - (top ? w * 0.092 : 0.05);
  const count = Math.round(half * 2 / 0.016);
  const teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0068, 0.015, 0.008), metal, count * 2);
  track.add(teeth);
  put(new THREE.BoxGeometry(half * 2 + 0.03, 0.065, 0.015), dark, track);
  const slider = new THREE.Group();
  track.add(slider);
  put(new THREE.BoxGeometry(0.068, 0.058, 0.03), metal, slider);
  const tab = new THREE.Group();
  tab.rotation.z = top ? Math.PI / 2 : 0;
  slider.add(tab);
  const eye = put(new THREE.TorusGeometry(0.024, 0.007, 6, 16), metal, tab);
  eye.position.set(0, -0.032, 0.016);
  const length = top ? w * 0.32 : 0.118;
  const strip = new THREE.BoxGeometry(top ? 0.102 : 0.048, length, top ? 0.025 : 0.014, 1, 16);
  if (top) {
    const p = strip.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const t = 0.5 - p.getY(i) / length;
      p.setZ(i, p.getZ(i) - 0.033 * Math.sin(Math.PI * t * 0.86));
    }
    strip.computeVertexNormals();
  }
  const pull = put(strip, top ? dark : metal, tab);
  pull.position.set(0, -length / 2 - 0.05, 0.016);
  if (top) {
    const bridge = put(new THREE.BoxGeometry(0.045, 0.025, 0.054), metal, slider);
    bridge.position.z = 0.032;
    // The doubled leather keeper rises over the bridge, then folds back into the tab.
    const rise = Math.max(0.032, (UNITS - startHeight) * k - 0.024);
    const loop = put(new THREE.TorusGeometry(0.040, 0.014, 8, 28, Math.PI), dark, slider);
    loop.rotation.x = Math.PI / 2;
    loop.scale.y = (rise - 0.012) / 0.054;
    loop.position.z = 0.012;
    tab.position.z = 0.031;
    pull.rotation.y = 0.12;
  }
  // The open part of the chain separates behind the runner, meeting again at the end stops.
  const closed = THREE.MathUtils.clamp(start * k, -half, half);
  const far = -half;
  let x = closed;
  let goal = x;
  let speed = 0;
  let held = false;
  let drawn = NaN;
  const move = (v: number) => {
    goal = v;
    if (host.reduced) x = v;
    host.changed();
  };
  const toggle = () => move(goal === closed ? far : closed);
  const matrix = new THREE.Matrix4();
  return {
    group: track, small: [slider],
    sync() {
      if (drawn === x) return;
      drawn = x;
      slider.position.set(x, 0, 0.024);
      if (top) tab.rotation.y = -THREE.MathUtils.smoothstep(x, 0, w * 0.22) * Math.PI;
      for (let i = 0; i < count * 2; i++) {
        const u = (i / count - 1) * half;
        const gap = Math.max(0, Math.min(half - Math.abs(u), Math.sign(closed - far) * (u - x)));
        teeth.setMatrixAt(i, matrix.makeTranslation(u, (i % 2 ? 1 : -1) * (0.005 + Math.min(0.019, gap * 0.25)), 0.011));
      }
      teeth.instanceMatrix.needsUpdate = true;
    },
    step(dt: number) {
      speed += ((held ? 1400 : 175) * (goal - x) - (held ? 74 : 26) * speed) * dt;
      x = THREE.MathUtils.clamp(x + dt * speed, -half, half);
    },
    busy: () => held || Math.abs(x - goal) > 0.0004 || Math.abs(speed) > 0.004,
    grab(hit: THREE.Intersection) {
      if (!track.getObjectById(hit.object.id)) return null;
      const follow = host.follow((v) => track.localToWorld(new THREE.Vector3(v, 0, 0.024)), x, -half, half);
      held = true;
      return {
        move: (_: THREE.Ray, dx: number, dy: number) => move(follow(dx, dy)),
        end(tap: boolean) {
          held = false;
          if (tap) toggle();
        },
      };
    },
    nudge() { speed = Math.sign(far - closed) * 0.85; },
    hint: () => goal === closed ? 'Pull the zip' : '',
    actions: () => [{ id: 'zip', label: goal === closed ? 'Unzip' : 'Zip' }],
    act: (id: string, down: boolean) => { if (id === 'zip' && down) toggle(); },
    state: () => ({ slider: x, unzipped: goal !== closed }),
  };
}
