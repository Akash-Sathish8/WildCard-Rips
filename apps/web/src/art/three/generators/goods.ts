/** OWNER: art. What small leather goods carry beside their cut plates (leaves.ts): zips with teeth, padded bodies,
 *  cords, rings, beads, studs, bent metal, and pieces that hang in front. Fitted units, y up, z to the viewer. */
import * as THREE from 'three';
import type { Item, StageHost } from '../stage';
import { leavesOf, pictureOf, plateOf, printed, type Leaved, type Plate } from './leaves';
import { loopsOf } from './shape';

type Dots = [x: number, y: number, z: number][];
interface Look { color: string; metal?: number; rough?: number }
export interface Goods {
  /** The whole photo, where the skin has the hanging pieces taken out. */
  photo?: string;
  /** Pieces wearing that photo in front. `lean` tips one back or forward from a height. */
  more?: (Plate & { lean?: [slope: number, from: number] })[];
  /** A padded body: its rim is `edge` thick each way, its middle stands `front` and `back` further out, over `run`. */
  puffs?: { path: string; edge: number; front: number; back: number; run: number; z?: number }[];
  /** Teeth along a line, facing outwards from it (to its left as it runs). */
  zips?: ({ line: Dots; pitch: number; size: [along: number, out: number, deep: number] } & Look)[];
  tubes?: ({ line: Dots; r: number; closed?: boolean; flat?: number } & Look)[];
  beads?: ({ at: [number, number, number, number][] } & Look)[];
  /** Points: x, y, z, radius and height; `sides` 4 is a pyramid, more is a cone. */
  studs?: ({ at: [number, number, number, number, number][]; sides: number; turn?: number } & Look)[];
  /** A strip of metal bent along x and z, from one height to another. */
  bends?: ({ line: [number, number][]; y: [number, number]; thick: number; photo?: boolean } & Look)[];
}
export type GoodsItem = Leaved & { goods: Goods };

/** Every triangle cut until no side is longer than `most`; sides shared by two are cut alike. */
function finer(from: THREE.Vector2[][], most: number): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  const cut = (a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2, left: number) => {
    const s = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)];
    const long = Math.max(...s);
    if (long <= most || !left) return void out.push(a, b, c);
    const [p, q, r] = s[0] === long ? [a, b, c] : s[1] === long ? [b, c, a] : [c, a, b];
    const m = p.clone().add(q).multiplyScalar(0.5);
    cut(p, m, r, left - 1);
    cut(m, q, r, left - 1);
  };
  for (const [a, b, c] of from) cut(a!, b!, c!, 14);
  return out;
}

/** Group 0 is the front, group 1 the rim and the back. */
function puffOf(p: NonNullable<Goods['puffs']>[number], frame: { left: number; width: number }): THREE.BufferGeometry {
  let line = loopsOf(p.path)[0]!.map(([x, y]) => new THREE.Vector2(x, y));
  if (THREE.ShapeUtils.isClockWise(line)) line = line.reverse();
  // Sides no longer than the net's own, so rim and net share their corners.
  line = line.flatMap((a, i) => {
    const b = line[(i + 1) % line.length]!;
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / 110));
    return Array.from({ length: n }, (_, k) => a.clone().lerp(b, k / n));
  });
  const net = finer(THREE.ShapeUtils.triangulateShape(line, []).map((t) => t.map((i) => line[i]!)), 112);
  const far = (q: THREE.Vector2) => {
    let d = Infinity;
    for (let i = 0; i < line.length; i++) {
      const a = line[i]!, b = line[(i + 1) % line.length]!;
      const [vx, vy] = [b.x - a.x, b.y - a.y];
      const t = THREE.MathUtils.clamp(((q.x - a.x) * vx + (q.y - a.y) * vy) / (vx * vx + vy * vy || 1), 0, 1);
      d = Math.min(d, (a.x + vx * t - q.x) ** 2 + (a.y + vy * t - q.y) ** 2);
    }
    return Math.sqrt(d);
  };
  const known = new Map<string, number>();
  const rise = (q: THREE.Vector2) => {
    const key = `${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    let v = known.get(key);
    if (v === undefined) known.set(key, (v = Math.sqrt(1 - (1 - Math.min(1, far(q) / p.run)) ** 2)));
    return v;
  };
  const z = p.z ?? 0;
  const pos: number[] = [], uv: number[] = [];
  const put = (q: THREE.Vector2, h: number, slip = 0) => {
    pos.push(q.x, q.y, h);
    uv.push((q.x + slip - frame.left) / frame.width, q.y / 4000);
  };
  for (const q of net) put(q, z + p.edge + p.front * rise(q));
  const first = net.length;
  for (let i = 0; i < net.length; i += 3) for (const q of [net[i]!, net[i + 2]!, net[i + 1]!]) put(q, z - p.edge - p.back * rise(q));
  line.forEach((a, i) => {
    const b = line[(i + 1) % line.length]!;
    for (const [q, h] of [[a, 1], [a, -1], [b, -1], [a, 1], [b, -1], [b, 1]] as const) put(q, z + h * p.edge, h * p.edge);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // Smooth over the cushion, sharp at its rim.
  const flat = g.clone();
  flat.computeVertexNormals();
  const n = flat.getAttribute('normal');
  const sum = new Map<string, THREE.Vector3>();
  const part = (i: number) => (i < first ? 0 : i < first * 2 ? 1 : 2);
  const key = (i: number) => `${part(i)} ${pos[i * 3]!.toFixed(1)} ${pos[i * 3 + 1]!.toFixed(1)} ${pos[i * 3 + 2]!.toFixed(0)}`;
  for (let i = 0; i < n.count; i++) {
    const k = key(i);
    sum.set(k, (sum.get(k) ?? new THREE.Vector3()).add(new THREE.Vector3().fromBufferAttribute(n, i)));
  }
  const nor: number[] = [];
  for (let i = 0; i < n.count; i++) nor.push(...sum.get(key(i))!.clone().normalize().toArray());
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  flat.dispose();
  g.addGroup(0, first, 0);
  g.addGroup(first, pos.length / 3 - first, 1);
  return g;
}

export async function goodsOf(item: GoodsItem): Promise<(host: StageHost) => Item> {
  const { goods } = item;
  const pictures = Promise.all([pictureOf(item.skin.file), pictureOf(item.skin.back)]);
  const [base, [skin, back], whole] = await Promise.all([leavesOf(item, pictures), pictures, goods.photo ? pictureOf(goods.photo) : null]);
  return (host) => {
    const made = base(host);
    const k = THREE.MathUtils.clamp(item.heightCm ?? 10, 5, 13) / 10 / 4000;
    const all = new THREE.Group();
    all.scale.setScalar(k);
    made.group.add(all);
    const kept: { dispose(): void }[] = whole ? [whole] : [];
    const keep = <T extends { dispose(): void }>(x: T) => (kept.push(x), x);
    const add = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[]) => all.add(new THREE.Mesh(keep(g), m));
    const look = ({ color, metal = 0, rough = 0.5 }: Look) => keep(new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, emissive: color, emissiveIntensity: metal ? 0.18 : 0.25, envMapIntensity: metal ? 1 : 0.6 }));
    const photo = keep(printed(skin)), leather = keep(printed(back)), front = whole ? keep(printed(whole)) : photo;
    for (const p of goods.puffs ?? []) add(puffOf(p, item), [photo, leather]);
    for (const p of goods.more ?? []) {
      const own = p.color ? look({ color: p.color, metal: p.metal, rough: p.rough }) : leather;
      const g = plateOf(p.path, p.z, p.deep, p.round ?? 20, item);
      if (p.lean) g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, p.lean[0], 1, -p.lean[0] * p.lean[1], 0, 0, 0, 1));
      add(g, [p.photo ? front : own, own]);
    }
    for (const t of goods.tubes ?? []) {
      const way = new THREE.CatmullRomCurve3(t.line.map((p) => new THREE.Vector3(...p)), t.closed);
      const g = new THREE.TubeGeometry(way, Math.min(160, t.line.length * 10), t.r, 10, !!t.closed);
      if (t.flat) g.scale(1, 1, t.flat);
      add(g, look(t));
      if (!t.closed) for (const end of [t.line[0]!, t.line.at(-1)!]) add(new THREE.SphereGeometry(t.r, 10, 8).translate(...end).scale(1, 1, t.flat ?? 1), look(t));
    }
    const many = (g: THREE.BufferGeometry, m: THREE.Material, spots: THREE.Matrix4[]) => {
      const mesh = new THREE.InstancedMesh(keep(g), m, spots.length);
      spots.forEach((s, i) => mesh.setMatrixAt(i, s));
      kept.push(mesh);
      all.add(mesh);
    };
    const none = new THREE.Quaternion();
    for (const b of goods.beads ?? []) many(new THREE.SphereGeometry(1, 28, 20), look(b), b.at.map(([x, y, z, r]) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), none, new THREE.Vector3(r, r, r))));
    for (const s of goods.studs ?? []) {
      const g = new THREE.ConeGeometry(1, 1, s.sides, 1).rotateY(s.turn ?? 0).rotateX(Math.PI / 2).translate(0, 0, 0.5);
      many(s.sides < 9 ? g.toNonIndexed() : g, look(s), s.at.map(([x, y, z, r, h]) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), none, new THREE.Vector3(r, r, h))));
      if (s.sides < 9) keep(g);
    }
    for (const z of goods.zips ?? []) {
      const at = z.line.map((p) => new THREE.Vector3(...p));
      const spots: THREE.Matrix4[] = [];
      let owed = 0, n = 0;
      for (let i = 1; i < at.length; i++) {
        const [a, b] = [at[i - 1]!, at[i]!];
        const way = b.clone().sub(a), long = way.length();
        const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(way.y, way.x));
        for (; owed < long; owed += z.pitch, n++) {
          const p = a.clone().lerp(b, owed / long);
          p.z += (n % 2 ? 0.2 : -0.2) * z.size[2];
          spots.push(new THREE.Matrix4().compose(p, turn, new THREE.Vector3(1, 1, 1)));
        }
        owed -= long;
      }
      many(new THREE.BoxGeometry(...z.size), look(z), spots);
    }
    for (const b of goods.bends ?? []) {
      // The strip's two faces, moved half its thickness either way from its middle line.
      const side = (by: number) => b.line.map(([x, z], i) => {
        const [p, q] = [b.line[Math.max(0, i - 1)]!, b.line[Math.min(b.line.length - 1, i + 1)]!];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        return new THREE.Vector2(x - ((q[1] - p[1]) / l) * by, z + ((q[0] - p[0]) / l) * by);
      });
      const shape = new THREE.Shape([...side(b.thick / 2), ...side(-b.thick / 2).reverse()]);
      const g = new THREE.ExtrudeGeometry(shape, { depth: b.y[1] - b.y[0], bevelEnabled: false });
      g.rotateX(-Math.PI / 2).scale(1, 1, -1).translate(0, b.y[0], 0);
      // Turned inside out by the mirroring: put right.
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i += 3) {
        const v = [p.getX(i), p.getY(i), p.getZ(i)] as const;
        p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1));
        p.setXYZ(i + 1, ...v);
      }
      g.computeVertexNormals();
      g.clearGroups();
      add(g, look(b));
    }
    return Object.assign(made, { dispose: ((was) => () => {
      was?.call(made);
      for (const x of kept) x.dispose();
    })(made.dispose) });
  };
}
