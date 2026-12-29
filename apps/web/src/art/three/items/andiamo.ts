/**
 * OWNER: art. Bottega Veneta Medium Andiamo: 32 cm wide, woven. Its mouth opens: front and back lean
 * away from the wall in the middle that carries the handle, and a magnet shuts it (shops list a
 * magnetic fastening; the knot is only an ornament). The handle swings, and the braided strap with
 * its gold knot hangs from two eyelets as a rope. 1 unit = 10 cm.
 *
 * Every wall is built twice, shut and open, and the graphics chip blends the two.
 */
import * as THREE from 'three';
import { gold, plainLeather, toCells, weaveHeight, weaveUv, wovenLeather } from '../materials';
import { type Feel, type Item, type StageHost } from '../stage';

/** One pixel of the front photo in units. */
const PX = 3.2 / 640;
const H = 451 * PX;
/** Half width up the bag, from the photo: [height, half width] in pixels. */
const SIDE: [number, number][] = [[0, 306], [18, 316], [44, 318.5], [72, 319.5], [110, 319], [154, 317], [198, 314], [242, 310.5], [286, 307], [330, 303.5], [374, 299.5], [418, 295], [451, 291]];
const RELIEF = 0.012;
const CORNER = 0.2;

function halfWidth(y: number): number {
  const p = y / PX;
  let i = 1;
  while (i < SIDE.length - 1 && SIDE[i]![0] < p) i++;
  const [y0, a] = SIDE[i - 1]!;
  const [y1, b] = SIDE[i]!;
  return (a + (b - a) * THREE.MathUtils.clamp((p - y0) / (y1 - y0), 0, 1)) * PX;
}
/** Half depth: 12 cm at the base; at the top, shut (`o` 0) or open (1). */
const halfDepth = (y: number, o: number) => {
  const t = THREE.MathUtils.clamp(y / H, 0, 1);
  return 0.6 + ((o ? 0.6 : 0.2) - 0.6) * t * t * (1.7 - 0.7 * t);
};
/** A point `s` (0 to 1, from the back's middle) round a rounded rectangle, and the way out. */
function ring(s: number, a: number, b: number, r: number): [x: number, z: number, nx: number, nz: number] {
  const arc = (Math.PI / 2) * r;
  const [w, d] = [2 * (a - r), 2 * (b - r)];
  // Each side keeps its share of `s` whatever the size, so shut and open walls match point for point.
  let t = s * AROUND;
  const runs: [number, (t: number) => [number, number, number, number]][] = [];
  const line = (n: number, x: number, z: number, dx: number, dz: number) => runs.push([n, (u) => [x + dx * u, z + dz * u, -dz, dx]]);
  const bow = (cx: number, cz: number, from: number) =>
    runs.push([arc, (u) => {
      const k = from - u / r;
      return [cx + Math.cos(k) * r, cz + Math.sin(k) * r, Math.cos(k), Math.sin(k)];
    }]);
  // From the back's middle towards -x, round the left side, along the front.
  line(w / 2, 0, -b, -1, 0);
  bow(-a + r, -b + r, -Math.PI / 2);
  line(d, -a, -b + r, 0, 1);
  bow(-a + r, b - r, Math.PI);
  line(w, -a + r, b, 1, 0);
  bow(a - r, b - r, Math.PI / 2);
  line(d, a, b - r, 0, -1);
  bow(a - r, -b + r, 0);
  line(w / 2, a - r, -b, -1, 0);
  for (const [i, [n, f]] of runs.entries()) {
    const share = SHARES[i]!;
    if (t <= share || i === runs.length - 1) return f(Math.min(1, t / share) * n);
    t -= share;
  }
  throw new Error('never');
}
/** Lengths round the base: half back, corner, side, corner, front, and back again. */
const SHARES = [1.425, 0.267, 0.86, 0.267, 2.85, 0.267, 0.86, 0.267, 1.425];
const AROUND = SHARES.reduce((a, b) => a + b);
const round = (y: number, o: number) => Math.min(0.17, halfDepth(y, o) * 0.45);
/** Leather gives: the faces belly out, and the short sides fold in between the two halves. */
const soften = (x: number, z: number, y: number, nx: number, a: number, b: number, r: number, o: number) => {
  const t = THREE.MathUtils.clamp(y / H, 0, 1);
  const face = Math.max(0, 1 - (x / (a - r)) ** 2);
  const side = Math.max(0, 1 - (z / Math.max(0.01, b - r)) ** 2);
  return Math.abs(nx) > 0.99 ? -(o ? 0.16 * t * t : 0.36 * Math.pow(t, 1.6)) * side : Math.abs(nx) < 0.01 ? (0.035 * Math.sin(Math.PI * t) + (o ? 0.13 * t * t : 0)) * face : 0;
};
const wallZ = (x: number, y: number, o: number) => {
  const [a, b, r] = [halfWidth(y), halfDepth(y, o), round(y, o)];
  return b + soften(x, b, y, 0, a, b, r, o) + RELIEF * 0.8;
};
/** The front's surface at x, y with the mouth open by `o`, 0 to 1. */
const frontZ = (x: number, y: number, o: number) => wallZ(x, y, 0) * (1 - o) + wallZ(x, y, 1) * o;

const NU = 420;
const NV = 104;
/** A strip's width. */
const CELL = 0.188;

/** The columns of the wall: front and back each reach the middle of both short sides, where they meet. */
const COLUMNS = (() => {
  const side = SHARES.slice(0, 2).reduce((a, b) => a + b) + SHARES[2]! / 2;
  const s0 = side / AROUND;
  const half = (from: number, to: number) => Array.from({ length: NU / 2 + 1 }, (_, i) => from + ((to - from) * i) / (NU / 2));
  return [half(s0, 1 - s0), half(1 - s0, 1 + s0)];
})();

/** How far along the leather each column lies from the middle of its half: strips keep one width all round. */
function lengths(half: number[], y: number, pull: number): number[] {
  const sum = new Array<number>(half.length).fill(0);
  for (const o of [0, 1]) {
    const [a, b, c] = [halfWidth(y), halfDepth(y, o), round(y, o)];
    let far = 0;
    let last: [number, number] | null = null;
    const at = half.map((s) => {
      const [x, z, nx, nz] = ring(s % 1, a - pull, b - pull, Math.max(0.03, c - pull * 0.6));
      const by = soften(x, z, y, nx, a, b, c, o);
      const p: [number, number] = [x + nx * by, z + nz * by];
      if (last) far += Math.hypot(p[0] - last[0], p[1] - last[1]);
      last = p;
      return far;
    });
    // Between shut and open, closer to shut.
    at.forEach((l, i) => (sum[i]! += (l - far / 2) * (o ? 0.25 : 0.75)));
  }
  return sum;
}

function shell(o: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= NV; j++) {
    // The first rows turn the bottom corner.
    const t = j / NV;
    const v = t * (H + CORNER * 0.571);
    const turn = Math.min(1, v / (CORNER * 1.571)) * (Math.PI / 2);
    const y = v < CORNER * 1.571 ? CORNER * (1 - Math.cos(turn)) : v - CORNER * 0.571;
    const pull = CORNER * (1 - Math.sin(turn));
    const down = Math.cos(turn);
    const [a, b, c] = [halfWidth(y), halfDepth(y, o), round(y, o)];
    COLUMNS.forEach((half, h) => {
      const along = lengths(half, y, pull);
      half.forEach((s, i) => {
        const [x, z, nx, nz] = ring(s % 1, a - pull, b - pull, Math.max(0.03, c - pull * 0.6));
        const [cu, cv] = [along[i]!, v];
        // Flat where the halves meet, so no gap shows.
        const edge = Math.min(1, Math.min(i, half.length - 1 - i) / 3);
        const out = (weaveHeight(...toCells(cu, cv, CELL)) - 0.5) * RELIEF * edge + soften(x, z, y, nx, a, b, c, o);
        const flat = Math.sin(turn);
        pos.push(x + nx * out * flat, y - out * down * 0.6 + RELIEF * 0.4 * down, z + nz * out * flat);
        const n = new THREE.Vector3(nx * flat, -down + 0.06, nz * flat).normalize();
        nor.push(n.x, n.y, n.z);
        uv.push(...weaveUv(cu, cv, CELL));
        const k = j * (NU + 2) + h * half.length + i;
        if (i < half.length - 1 && j < NV) index.push(k, k + 1, k + NU + 3, k, k + NU + 3, k + NU + 2);
      });
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** Rings joined into a surface: the inside, the rim, the base. `dark`: how black it gets, by height. */
function rings(rows: { y: number; in: number; dark?: number }[], o: number, n = 200): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const colour: number[] = [];
  const index: number[] = [];
  rows.forEach((row, j) => {
    const [a, b, c] = [halfWidth(row.y), halfDepth(row.y, o), round(row.y, o)];
    for (let i = 0; i <= n; i++) {
      const [x, z, nx, nz] = ring(i / n, Math.max(0.02, a - row.in), Math.max(0.004, b - row.in), Math.max(0.002, Math.min(c, (b - row.in) * 0.7)));
      const by = soften(x, z, row.y, nx, a, b, c, o);
      pos.push(x + nx * by, row.y, z + nz * by);
      uv.push((i / n) * 16, row.y * 2 + row.in * 2);
      const k = j * (n + 1) + i;
      const l = 1 - (row.dark ?? 0);
      colour.push(l, l, l);
      if (i < n && j < rows.length - 1) index.push(k, k + 1, k + n + 2, k, k + n + 2, k + n + 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** One wall that blends from shut to open. */
function flexing(make: (o: number) => THREE.BufferGeometry): THREE.BufferGeometry {
  const g = make(0);
  const open = make(1);
  g.morphAttributes.position = [open.attributes.position!];
  g.morphAttributes.normal = [open.attributes.normal!];
  return g;
}

/** Three strands plaited along a moving line. */
class Braid {
  readonly geometry = new THREE.BufferGeometry();
  private readonly p: THREE.BufferAttribute;
  private readonly n: THREE.BufferAttribute;
  private static readonly SIDES = 8;
  constructor(private readonly steps: number, private readonly waves: number, private readonly size = 0.026) {
    const S = Braid.SIDES;
    const count = 3 * (steps + 1) * (S + 1);
    this.p = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.n = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const uv: number[] = [];
    const index: number[] = [];
    for (let k = 0; k < 3; k++)
      for (let i = 0; i <= steps; i++)
        for (let j = 0; j <= S; j++) {
          uv.push(i / 8, j / S / 2);
          const a = (k * (steps + 1) + i) * (S + 1) + j;
          if (i < steps && j < S) index.push(a, a + S + 2, a + S + 1, a, a + 1, a + S + 2);
        }
    this.geometry.setAttribute('position', this.p);
    this.geometry.setAttribute('normal', this.n);
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geometry.setIndex(index);
  }
  lay(points: THREE.Vector3[], out: THREE.Vector3): void {
    const S = Braid.SIDES;
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const centre: THREE.Vector3[][] = [[], [], []];
    const t = new THREE.Vector3();
    const side = new THREE.Vector3();
    const face = new THREE.Vector3();
    const frames: [THREE.Vector3, THREE.Vector3][] = [];
    for (let i = 0; i <= this.steps; i++) {
      const u = i / this.steps;
      const c = curve.getPoint(u);
      curve.getTangent(u, t);
      side.crossVectors(out, t).normalize();
      face.crossVectors(t, side).normalize();
      frames.push([side.clone(), face.clone()]);
      for (let k = 0; k < 3; k++) {
        const f = (u * this.waves + k / 3) * Math.PI * 2;
        centre[k]!.push(c.clone().addScaledVector(side, Math.sin(f) * this.size * 0.95).addScaledVector(face, Math.sin(2 * f) * this.size * 0.55));
      }
    }
    let o = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let k = 0; k < 3; k++)
      for (let i = 0; i <= this.steps; i++) {
        const line = centre[k]!;
        t.copy(line[Math.min(i + 1, this.steps)]!).sub(line[Math.max(i - 1, 0)]!).normalize();
        a.crossVectors(frames[i]![1], t).normalize();
        b.crossVectors(t, a);
        for (let j = 0; j <= S; j++) {
          const g = (j / S) * Math.PI * 2;
          const x = Math.cos(g);
          const y = Math.sin(g);
          const nx = a.x * x + b.x * y;
          const ny = a.y * x + b.y * y;
          const nz = a.z * x + b.z * y;
          const q = line[i]!;
          this.n.setXYZ(o, nx, ny, nz);
          this.p.setXYZ(o++, q.x + nx * this.size, q.y + ny * this.size, q.z + nz * this.size);
        }
      }
    this.p.needsUpdate = this.n.needsUpdate = true;
  }
}

/** The gold knot: a figure of eight in double wire, bound at the middle. Lies along x, 7 cm. */
function knot(): THREE.Group {
  const g = new THREE.Group();
  const m = gold();
  const loop = (sx: number, sy: number, z: number) =>
    new THREE.CatmullRomCurve3(
      Array.from({ length: 48 }, (_, i) => {
        const t = (i / 48) * Math.PI * 2;
        // Two long loops that cross at the middle.
        const x = Math.sin(t);
        return new THREE.Vector3(x * sx, Math.sin(2 * t) * sy * (0.75 + 0.25 * Math.abs(x)), z + Math.cos(t) * 0.022);
      }),
      true,
    );
  for (const [sx, sy, z] of [[0.35, 0.098, 0], [0.31, 0.066, 0.012]] as const) g.add(new THREE.Mesh(new THREE.TubeGeometry(loop(sx, sy, z), 120, 0.0135, 9, true), m));
  for (const [x, tilt, r] of [[-0.052, 0.42, 0.062], [-0.018, 0.2, 0.07], [0.018, -0.05, 0.072], [0.05, -0.36, 0.064]] as const) {
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0165, 10, 36), m);
    wrap.position.x = x;
    wrap.rotation.set(0, Math.PI / 2, 0);
    wrap.rotateX(tilt);
    wrap.scale.set(0.62, 1.12, 1);
    g.add(wrap);
  }
  return g;
}

const N = 15;
const MID = (N - 1) / 2;
/** The knot spans these points. */
const K0 = MID - 2;
const K1 = MID + 2;
const EYE_X = 227.5 * PX;
const EYE_Y = H - 50 * PX;
const ROPE_R = 0.05;
const GRIP_R = 109 * PX;
const GRIP_T = 0.0425;

export function andiamo(host: StageHost): Item {
  const group = new THREE.Group();
  const woven = wovenLeather(0x40382d, 0.5);
  const plain = plainLeather(0x342c23, 0.5);
  const strands = plainLeather(0x3f362b, 0.45);
  const lining = plainLeather(0x43382c, 0.7);
  lining.side = THREE.DoubleSide;
  lining.vertexColors = true;
  const brass = gold();
  const put = (geometry: THREE.BufferGeometry, m: THREE.Material, name = '', to: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(geometry, m);
    mesh.name = name;
    to.add(mesh);
    return mesh;
  };
  const walls = [
    put(flexing(shell), woven, 'bag'),
    put(
      flexing((o) =>
        rings([{ y: H, in: 0.02 }, { y: H * 0.86, in: 0.03, dark: 0.12 }, { y: H * 0.6, in: 0.03, dark: 0.4 }, { y: H * 0.3, in: 0.03, dark: 0.6 }, { y: 0.09, in: 0.05, dark: 0.72 }, { y: 0.08, in: 0.09, dark: 0.7 }, { y: 0.08, in: 0.3, dark: 0.5 }, { y: 0.08, in: 0.6, dark: 0.5 }], o),
      ),
      lining,
      'inside',
    ),
    put(
      flexing((o) => rings([{ y: H - 0.035, in: -0.012 }, { y: H - 0.004, in: -0.013 }, { y: H + 0.004, in: -0.004 }, { y: H + 0.004, in: 0.014 }, { y: H - 0.004, in: 0.022 }, { y: H - 0.12, in: 0.024 }], o)),
      plain,
      'rim',
    ),
  ];
  const base = rings([{ y: 0.002, in: 0.6 }, { y: 0.002, in: 0.3 }, { y: 0.002, in: CORNER - 0.02 }], 0);
  const bp = base.attributes.position!;
  for (let i = 0; i < bp.count; i++) base.attributes.uv!.setXY(i, ...weaveUv(bp.getX(i), bp.getZ(i), CELL));
  const under = wovenLeather(0x40382d, 0.5);
  under.side = THREE.DoubleSide;
  put(base, under);

  // The wall in the middle: it parts the inside in two, holds a zip pocket and carries the handle.
  const wallTop = H - 0.13;
  const wallW = halfWidth(H) - 0.36;
  const slab = new THREE.Shape();
  slab.moveTo(-wallW - 0.02, 0.09).lineTo(wallW + 0.02, 0.09).lineTo(wallW, wallTop).lineTo(-wallW, wallTop).closePath();
  const wall = new THREE.ExtrudeGeometry(slab, { depth: 0.03, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
  wall.translate(0, 0, -0.015);
  wall.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: wall.attributes.position!.count }, (_, i) => Array(3).fill(0.35 + 0.65 * THREE.MathUtils.clamp(wall.attributes.position!.getY(i) / wallTop, 0, 1) ** 2)).flat(), 3));
  put(wall, lining, 'inside');
  for (const side of [1, -1]) {
    put(new THREE.BoxGeometry(wallW * 1.7, 0.012, 0.006), brass).position.set(0, wallTop - 0.17, side * 0.026);
    put(new THREE.CapsuleGeometry(0.014, 0.07, 3, 8), brass).position.set(wallW * 0.8, wallTop - 0.22, side * 0.034);
  }

  // Eyelets, front and back.
  const eye = new THREE.LatheGeometry([[0.145, -0.02], [0.145, 0.012], [0.136, 0.02], [0.076, 0.02], [0.068, 0.012], [0.068, -0.02]].map(([x, y]) => new THREE.Vector2(x, y)), 48);
  eye.rotateX(Math.PI / 2);
  const hole = new THREE.CircleGeometry(0.07, 32);
  const black = new THREE.MeshBasicMaterial({ color: 0x050403 });
  const eyes = [1, -1].flatMap((side) =>
    [-EYE_X, EYE_X].map((x) => {
      const e = new THREE.Group();
      e.add(new THREE.Mesh(eye, plain), new THREE.Mesh(hole, black));
      e.children[1]!.position.z = 0.004;
      group.add(e);
      return { e, x, side };
    }),
  );
  const slope = (o: number) => Math.atan((frontZ(EYE_X, EYE_Y - 0.1, o) - frontZ(EYE_X, EYE_Y + 0.1, o)) / 0.2);

  // The handle: half a ring on two legs, hinged on the middle wall.
  const grip = new THREE.Group();
  grip.position.set(-1.5 * PX, H - 0.05, 0);
  const arch = new THREE.CatmullRomCurve3(
    [new THREE.Vector3(-GRIP_R, -0.1, 0), ...Array.from({ length: 17 }, (_, i) => {
      const a = Math.PI * (1 - i / 16);
      return new THREE.Vector3(Math.cos(a) * GRIP_R, 0.06 + Math.sin(a) * GRIP_R, 0);
    }), new THREE.Vector3(GRIP_R, -0.1, 0)],
    false,
    'centripetal',
  );
  put(new THREE.TubeGeometry(arch, 72, GRIP_T, 14), plain, 'handle', grip);
  // A finger is wider than the handle: this is what it takes.
  put(new THREE.TubeGeometry(arch, 24, 0.2, 6), black, 'handle-touch', grip).layers.set(1);
  group.add(grip);
  // Marks for the tests.
  for (const [name, to, x, y, z] of [['handle-top', grip, 0, 0.06 + GRIP_R, 0], ['mouth', group, 0, H - 0.05, 0.2]] as const) {
    const mark = new THREE.Object3D();
    mark.name = name;
    mark.position.set(x, y, z);
    to.add(mark);
  }
  for (const x of [-GRIP_R, GRIP_R]) put(new THREE.BoxGeometry(0.13, 0.16, 0.07), plain).position.set(x - 1.5 * PX, wallTop - 0.03, 0);

  // The strap: a rope of points between the front eyelets.
  const rope: { p: THREE.Vector3; v: THREE.Vector3; w: number }[] = [];
  const PIX: [number, number][] = [[-227.5, 50], [-190, 56], [-140, 58], [-75, 72], [0, 69], [70, 72], [140, 60], [190, 54], [227.5, 50]];
  for (let i = 0; i < N; i++) {
    const at = (i / (N - 1)) * (PIX.length - 1);
    const k = Math.min(Math.floor(at), PIX.length - 2);
    const x = THREE.MathUtils.lerp(PIX[k]![0], PIX[k + 1]![0], at - k) * PX;
    const y = H - THREE.MathUtils.lerp(PIX[k]![1], PIX[k + 1]![1], at - k) * PX;
    const end = i === 0 || i === N - 1;
    rope.push({ p: new THREE.Vector3(x, y, frontZ(x, y, 0) + (end ? 0 : ROPE_R)), v: new THREE.Vector3(), w: end ? 0 : i >= K0 && i <= K1 ? 0.35 : 1 });
  }
  const links: [number, number, number, number][] = [];
  const link = (a: number, b: number, stiff: number) => links.push([a, b, rope[a]!.p.distanceTo(rope[b]!.p), stiff]);
  for (let i = 0; i < N - 1; i++) link(i, i + 1, 1);
  for (let i = 0; i < N - 2; i++) link(i, i + 2, i >= K0 && i + 2 <= K1 ? 1 : 0.35);
  link(K0, K1, 1);

  const left = new Braid(66, 4.5);
  const right = new Braid(66, 4.5);
  for (const b of [left, right]) put(b.geometry, strands, 'strap').frustumCulled = false;
  const behind = new Braid(150, 13);
  put(behind.geometry, strands).frustumCulled = false;
  const clasp = knot();
  clasp.name = 'knot';
  group.add(clasp);
  const cuff = new THREE.CapsuleGeometry(0.046, 0.05, 4, 14);
  cuff.rotateZ(Math.PI / 2);
  for (const x of [-0.375, 0.375]) put(cuff, plain, '', clasp).position.set(x, 0, 0);
  put(new THREE.BoxGeometry(0.86, 0.36, 0.16), black, 'knot-touch', clasp).layers.set(1);

  // The mouth, 0 shut to 1 open.
  let mouth = 0;
  let mouthV = 0;
  let goal = 0;
  let finger: number | null = null;
  let used = false;
  // The handle's angle.
  let swing = 0;
  let swingV = 0;
  let hand: number | null = null;
  let pull: THREE.Vector3 | null = null;
  let moving = 1;
  /** Seconds since the mouth or the handle last moved. */
  let still = 1;
  const LIMIT = 1.5;
  const f = new THREE.Vector3();
  const d = new THREE.Vector3();
  const tip = new THREE.Vector3();

  let drawn = NaN;
  const lay = () => {
    grip.rotation.x = swing;
    const tilt = slope(mouth);
    if (mouth !== drawn) {
      drawn = mouth;
      for (const w of walls) w.morphTargetInfluences![0] = mouth;
      for (const { e, x, side } of eyes) {
        e.position.set(x, EYE_Y, (frontZ(x, EYE_Y, mouth) + 0.012) * side);
        e.rotation.set(-tilt, side < 0 ? Math.PI : 0, 0, 'YXZ');
      }
      behind.lay(
        Array.from({ length: 9 }, (_, i) => {
          const x = (1 - i / 4) * EYE_X;
          const y = EYE_Y - 0.09 * (1 - (x / EYE_X) ** 2);
          return new THREE.Vector3(x, y, -frontZ(x, y, mouth) - (i % 8 ? ROPE_R : -0.02));
        }),
        new THREE.Vector3(0, 0, -1),
      );
    }
    const p = rope.map((r) => r.p);
    const out = new THREE.Vector3(0, 0, 1);
    left.lay(p.slice(0, K0 + 1), out);
    right.lay(p.slice(K1), out);
    // The knot lies between its two ends, leaning on the bag.
    clasp.position.copy(p[K0]!).add(p[K1]!).multiplyScalar(0.5);
    const along = p[K1]!.clone().sub(p[K0]!).normalize();
    const face = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt)).addScaledVector(along, -along.z).normalize();
    const upwards = face.clone().cross(along).normalize();
    clasp.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, upwards, along.clone().cross(upwards)));
  };

  const step = (dt: number, feel: Feel) => {
    const was = [mouth, swing] as const;
    // Mouth: leather springs to where it was left; the magnet takes it over the last bit.
    let push = finger !== null ? 1200 * (finger - mouth) - 70 * mouthV : 70 * (goal - mouth) - 10 * mouthV;
    if (finger === null && !goal && mouth < 0.16) push -= 60 * (0.16 - mouth) + 8 * mouthV;
    mouthV += push * dt;
    mouth += mouthV * dt;
    if (mouth < 0 || mouth > 1.08) {
      mouth = THREE.MathUtils.clamp(mouth, 0, 1.08);
      mouthV *= -0.15;
    }

    // Handle: gravity and the turn on its middle; stiff leather holds it up.
    const r = GRIP_R * 0.8;
    tip.set(0, Math.cos(swing) * r, Math.sin(swing) * r);
    feel.at(d.copy(tip).setY(tip.y + grip.position.y), f);
    push = ((tip.y * f.z - tip.z * f.y) / (r * r)) * 0.62 - 175 * swing - 4.2 * swingV;
    if (hand !== null) push = 900 * (hand - swing) - 60 * swingV;
    if (Math.abs(swing) > LIMIT - 0.25 && swing * swingV > 0) push -= swingV * 22;
    swingV = THREE.MathUtils.clamp(swingV + push * dt, -24, 24);
    swing += swingV * dt;
    if (Math.abs(swing) > LIMIT) {
      swing = LIMIT * Math.sign(swing);
      swingV *= -0.15;
    }
    still = Math.abs(mouth - was[0]) > 0.004 * dt || Math.abs(swing - was[1]) > 0.03 * dt ? 0 : still + dt;

    // Strap.
    const keep = Math.exp(-2.2 * dt);
    const old = rope.map((n) => n.p.clone());
    for (const i of [0, N - 1]) rope[i]!.p.z = frontZ(rope[i]!.p.x, EYE_Y, mouth);
    for (const n of rope) {
      if (!n.w) continue;
      n.v.addScaledVector(feel.at(n.p, f), dt).multiplyScalar(keep);
      n.p.addScaledVector(n.v, dt);
    }
    if (pull) rope[MID]!.p.lerp(pull, 0.3);
    const floor = rope.map((n, i) => ({ min: n.p.y < H ? frontZ(n.p.x, n.p.y, mouth) + (i >= K0 && i <= K1 ? 0.045 : ROPE_R) : -9, hit: false }));
    for (let k = 0; k < 40; k++) {
      for (const [a, b, len, stiff] of links) {
        const A = rope[a]!;
        const B = rope[b]!;
        d.subVectors(B.p, A.p);
        const l = d.length() || 1e-6;
        const by = ((l - len) / l / (A.w + B.w)) * stiff;
        A.p.addScaledVector(d, by * A.w);
        B.p.addScaledVector(d, -by * B.w);
      }
      for (let i = 1; i < N - 1; i++) {
        const p = rope[i]!.p;
        if (p.z < floor[i]!.min) {
          p.z = floor[i]!.min;
          floor[i]!.hit = true;
        }
      }
    }
    moving = 0;
    rope.forEach((n, i) => {
      if (!n.w) return;
      n.v.subVectors(n.p, old[i]!).divideScalar(dt).clampLength(0, 40);
      // Leather on leather: it grips.
      if (floor[i]!.hit) n.v.multiplyScalar(Math.exp(-13 * dt));
      moving = Math.max(moving, n.v.length());
    });
  };
  // Let the strap hang before anyone looks.
  const calm = { at: (_p: THREE.Vector3, out: THREE.Vector3) => out.set(0, -98.1, 0) } as Feel;
  for (let i = 0; i < 240; i++) step(1 / 120, calm);
  lay();

  const settle = (to: number) => {
    goal = to;
    used = true;
    still = 0;
    if (host.reduced) mouth = to;
    if (to) host.glance(0.72);
    host.changed();
  };
  const toggle = () => settle(goal ? 0 : 1);
  const stretch = () => Math.max(...links.filter((l) => l[3] === 1).map(([a, b, len]) => Math.abs(rope[a]!.p.distanceTo(rope[b]!.p) / len - 1)));

  return {
    name: 'bag',
    group,
    frame: { width: 3.3, height: 2.88 },
    step,
    sync: lay,
    busy: () => hand !== null || pull !== null || finger !== null || moving > 0.09 || still < 0.12,
    grab(hit) {
      let part = hit.object.name;
      hit.object.traverseAncestors((o) => (part = o === clasp ? 'knot' : part));
      if (part.startsWith('handle')) {
        const at = new THREE.Vector3(0, 0.06 + GRIP_R, 0);
        const to = host.follow((t) => at.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), t).add(grip.position), swing, -LIMIT, LIMIT);
        return {
          move(_ray, dx, dy) {
            if (Math.hypot(dx, dy) > 3) hand = to(dx, dy);
          },
          end(tap) {
            hand = null;
            if (tap) toggle();
          },
        };
      }
      if (part === 'knot' || part === 'strap') {
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(host.camera.getWorldDirection(new THREE.Vector3()), hit.point);
        const start = hit.point.clone();
        const from = rope[MID]!.p.clone();
        return {
          move(ray) {
            const p = ray.intersectPlane(plane, new THREE.Vector3());
            if (!p) return;
            const by = p.sub(start);
            // Towards the finger, and a little off the bag.
            pull = from.clone().add(by).add(new THREE.Vector3(0, 0, by.length() * 0.35));
          },
          end(tap) {
            pull = null;
            if (tap) toggle();
          },
        };
      }
      // The mouth: the rim, everything inside it, and a finger's width of the wall below.
      const p = hit.point;
      if (part !== 'inside' && part !== 'rim' && p.y < H - 0.46) return null;
      const side = p.z < 0 ? -1 : 1;
      const x = THREE.MathUtils.clamp(p.x, -EYE_X, EYE_X);
      const y = Math.max(p.y, H - 0.46);
      const to = host.follow((t) => new THREE.Vector3(x, y, side * frontZ(x, y, t)), THREE.MathUtils.clamp(mouth, 0, 1), 0, 1);
      return {
        move(_ray, dx, dy) {
          if (finger === null && Math.hypot(dx, dy) < 4) return;
          finger = to(dx, dy);
          if (host.reduced) mouth = finger;
        },
        end(tap) {
          const left = finger === null ? mouth : finger + mouthV * 0.1;
          const moved = finger !== null;
          finger = null;
          if (tap) toggle();
          else if (moved) settle(left > (goal ? 0.7 : 0.3) ? 1 : 0);
        },
      };
    },
    tap: toggle,
    nudge() {
      if (!goal) mouthV = 2.6;
      still = 0;
    },
    hint: () => (used ? '' : 'Open it'),
    actions: () => [{ id: 'open', label: goal ? 'Close' : 'Open' }],
    act: (id, down) => {
      if (id === 'open' && down) toggle();
    },
    state: () => ({ mouth, open: goal > 0, handle: swing, handleMax: LIMIT, strapStretch: stretch(), knot: rope[MID]!.p.toArray() }),
  };
}
