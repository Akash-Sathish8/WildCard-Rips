/**
 * OWNER: art. Any bag from its JSON (types.ts): body with depth, flap, handles, chains, hardware. The JSON and its
 * pictures are written by scripts/three-fit/bags/fit.mjs from the photo and a few values set by hand.
 */
import * as T from 'three';
import type { Item, StageHost } from '../../stage';
import { bodyOf, overOf, type Made } from './body';
import { grainTexture, lookOf, type Pictures, type Wear } from './look';
import { ballsOf, chainOf, fringeOf, plateOf, ringOf, strapOf, turnOf } from './pieces';
import type { BagItem, BagPart } from './types';

async function picture(name: string | undefined, item: BagItem): Promise<T.Texture | undefined> {
  if (!name) return;
  if (!name.startsWith(item.id) || !/^[\w.-]+$/.test(name)) throw new Error('Invalid item skin');
  const image = new Image();
  image.src = `/three-items/${name}`;
  await image.decode();
  const t = new T.Texture(image);
  Object.assign(t, { flipY: false, colorSpace: T.SRGBColorSpace, anisotropy: 8, needsUpdate: true });
  return t;
}

/** Fetches a bag's pictures; then it is built in one step. */
export async function prepareBag(item: BagItem): Promise<(host: StageHost) => Item> {
  const { bag } = item;
  const [skin, under, rear, tile] = await Promise.all([bag.skin, bag.under, bag.rear, bag.tile].map((n) => picture(n, item)));
  if (tile) tile.wrapS = tile.wrapT = T.MirroredRepeatWrapping;
  return () => makeBag(item, { skin, under, rear, tile });
}

export function makeBag(item: BagItem, pictures: Pictures): Item {
  const { bag } = item;
  const group = new T.Group(), model = new T.Group();
  group.add(model);
  const grain = grainTexture();
  const looks = new Map<string, T.Material>();
  const look = (m: string, wear: Wear) => {
    const key = m + JSON.stringify(wear);
    let l = looks.get(key);
    if (!l) looks.set(key, (l = lookOf(bag.mats[m] ?? { c: '222222' }, wear, item, pictures, grain)));
    return l;
  };
  let body: Made | undefined;
  /** What lies on the front there: the last panel that covers it, or the body. */
  const panels: { made: Made; part: Extract<BagPart, { k: 'over' }>; box: [number, number, number, number] }[] = [];
  const front = (x: number, y: number) => {
    let z = body?.front(x, y) ?? 0;
    for (const { made, part, box } of panels) if (x > box[0] && x < box[1] && y > box[2] && y < box[3] && within(x, y, part.line)) z = Math.max(z, made.front(x, y));
    return z;
  };
  const flat = () => 0;
  for (const part of bag.parts) {
    const on = 'on' in part && part.on ? front : part.k === 'plate' ? front : flat;
    let made: T.BufferGeometry | T.InstancedMesh;
    let wear: Wear = { photo: !!part.photo };
    switch (part.k) {
      case 'body': {
        const b = bodyOf(part);
        body ??= b;
        made = b.geometry;
        for (const loop of b.edge ?? [])
          for (const s of [1, -1]) {
            const path = new T.CatmullRomCurve3(loop.map((p) => new T.Vector3(p.x, p.y, (part.z ?? 0) + s * p.z)), true);
            model.add(new T.Mesh(new T.TubeGeometry(path, loop.length * 2, part.piping![1] / 2, 7, true), look(part.piping![0], {})));
          }
        const ys = part.line.map((p) => p[1]);
        wear = { photo: part.photo !== 0, under: true, rear: true, zones: part.zones, inside: part.mouth, mouth: part.mouth ? [Math.min(...ys), Math.max(...ys)] : undefined };
        break;
      }
      case 'over': {
        const xs = part.line.map((p) => p[0]), ys = part.line.map((p) => p[1]);
        const o = overOf(part, { ...body!, front });
        if (part.back !== 2) panels.push({ made: o, part, box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] });
        made = o.geometry;
        wear = { photo: part.photo !== 0, under: true };
        break;
      }
      case 'strap':
        made = strapOf(part, on);
        wear = { photo: part.photo !== 0, round: true, near: part.photo === 2 };
        break;
      case 'plate': made = plateOf(part, on); break;
      case 'chain': made = chainOf(part, on); break;
      case 'ball': made = ballsOf(part, on); wear = {}; break;
      case 'ring': made = ringOf(part, on); break;
      case 'turn': made = turnOf(part, on); break;
      case 'fringe': made = fringeOf(part, on); break;
    }
    const material = look(part.m, wear);
    if (made instanceof T.InstancedMesh) made.material = material;
    const mesh = made instanceof T.InstancedMesh ? made : new T.Mesh(made, material);
    mesh.name = part.k;
    if (part.back !== 2) model.add(mesh);
    if (part.back) {
      // Turned round the bag's middle plane, not mirrored: its triangles keep their way.
      if (made instanceof T.InstancedMesh) {
        const twin = new T.InstancedMesh(made.geometry.clone(), material, made.count), one = new T.Matrix4();
        for (let i = 0; i < made.count; i++) {
          made.getMatrixAt(i, one);
          one.elements[14] *= -1;
          twin.setMatrixAt(i, one);
        }
        model.add(twin);
      } else model.add(new T.Mesh(flipped(made), material));
    }
  }
  const box = new T.Box3().setFromObject(model, true);
  const size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
  const k = 1 / Math.max(size.y, Math.hypot(size.x, size.z) / 1.55);
  model.position.set(-mid.x, -box.min.y, -mid.z);
  group.scale.setScalar(k);
  return {
    name: item.title,
    group,
    frame: { width: Math.hypot(size.x, size.z) * k * 1.04, height: size.y * k },
    ...(bag.view ? { view: { yaw: bag.view[0], pitch: bag.view[1] } } : {}),
    sync: () => {},
    step: () => {},
    busy: () => false,
    grab: () => null,
    nudge: () => {},
    hint: () => '',
    actions: () => [],
    act: () => {},
    state: () => ({}),
    dispose: () => {
      grain.dispose();
      for (const t of Object.values(pictures) as (T.Texture | undefined)[]) t?.dispose();
    },
  };
}

function flipped(g: T.BufferGeometry): T.BufferGeometry {
  const f = g.clone().scale(1, 1, -1);
  const i = f.index;
  if (i) for (let k = 0; k < i.count; k += 3) {
    const a = i.getX(k + 1);
    i.setX(k + 1, i.getX(k + 2));
    i.setX(k + 2, a);
  } else
    for (const a of Object.values(f.attributes) as T.BufferAttribute[])
      for (let k = 0; k < a.count; k += 3)
        for (let c = 0; c < a.itemSize; c++) {
          const v = a.getComponent(k + 1, c);
          a.setComponent(k + 1, c, a.getComponent(k + 2, c));
          a.setComponent(k + 2, c, v);
        }
  return f;
}

function within(x: number, y: number, line: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const [ax, ay] = line[i]!, [bx, by] = line[j]!;
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside;
}
