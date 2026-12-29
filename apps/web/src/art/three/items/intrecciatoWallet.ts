/**
 * OWNER: art. Bottega Veneta Intrecciato bifold: 11 x 9.5 cm closed. It opens on its fold with
 * weight and a soft stop. The skin is one piece of weave: back, fold and cover; the fold bends as
 * the hinge turns. 1 unit = 10 cm.
 */
import * as THREE from 'three';
import { plainLeather, toCells, weaveHeight, weaveUv, wovenLeather } from '../materials';
import { Fold, Hinge } from '../generators/hinge';
import { type Item, type StageHost } from '../stage';

const W = 1.015;
const H = 0.948;
const T = 0.17; // closed
const CHAMFER = 0.085;
const CELL = 0.0885;
const FOLD = (Math.PI * T) / 2;
const OPEN = 2.72;
const RELIEF = 0.0045;
const EDGE = 0.022;

/** How far the skin reaches at a height: the bottom outer corner is cut. */
const reach = (y: number) => W - Math.max(0, CHAMFER - (y + H / 2));

/** The outer skin of one half: a grid with real relief and rounded free edges. `flip`: the back. */
function skin(flip: boolean): THREE.BufferGeometry {
  const nx = 112;
  const ny = 96;
  const pos: number[] = [];
  const uv: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  // More rows close to the edges, where it rounds.
  const spread = (t: number) => t - Math.sin(t * 2 * Math.PI) * 0.09;
  for (let j = 0; j <= ny; j++) {
    const y = (spread(j / ny) - 0.5) * H;
    const w = reach(y);
    for (let i = 0; i <= nx; i++) {
      const t = i / nx;
      const x = w * (t + (t * (1 - t) * t) * 0.35);
      const d = Math.min(w - x, y + H / 2, H / 2 - y, (W - x + y + H / 2 - CHAMFER) * Math.SQRT1_2);
      const k = Math.max(0, EDGE - Math.max(0, d));
      const drop = EDGE - Math.sqrt(EDGE * EDGE - k * k);
      const s = flip ? -FOLD - x : x;
      const z = weaveHeight(...toCells(s, y, CELL)) * RELIEF - RELIEF - drop * 0.8;
      pos.push(x, y, z);
      uv.push(...weaveUv(s, y, CELL));
      // Leans outwards on the round edge.
      const lean = (k / EDGE) * 0.75;
      const ex = w - x < EDGE ? 1 : 0;
      const ey = y + H / 2 < EDGE ? -1 : H / 2 - y < EDGE ? 1 : 0;
      const n = new THREE.Vector3(ex * lean, ey * lean, 1).normalize();
      normal.push(n.x, n.y, n.z);
      if (i < nx && j < ny) {
        const a = j * (nx + 1) + i;
        index.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** A flat piece of leather with rounded edges: x0..x1, y0..y1, `z` its outer face, going inwards. */
function piece(x0: number, x1: number, y0: number, y1: number, z: number, thick: number, cut = 0): THREE.BufferGeometry {
  const b = Math.min(0.004, thick / 2.2);
  const s = new THREE.Shape();
  const r = 0.02;
  s.moveTo(x0, y0);
  if (cut) s.lineTo(x1 - cut, y0).lineTo(x1, y0 + cut);
  else s.lineTo(x1 - r, y0).quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r).quadraticCurveTo(x1, y1, x1 - r, y1).lineTo(x0, y1);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.0005, thick - 2 * b), bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, z - thick + b);
  const uv = g.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 2);
  return g;
}

export function intrecciatoWallet(host: StageHost): Item {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  inner.position.set(-W / 2, H / 2, 0);
  group.add(inner);

  const woven = wovenLeather(0x2e3541, 0.5);
  const navy = plainLeather(0x2a313d, 0.55);
  const brown = plainLeather(0x4a3c30, 0.7);
  navy.side = woven.side = THREE.DoubleSide;
  const thread = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.8 });

  // Stitches round the three free edges.
  const stitch = new THREE.CapsuleGeometry(0.0034, 0.017, 2, 5);
  stitch.rotateZ(Math.PI / 2);
  const inset = 0.03;
  const c = CHAMFER + inset * 0.42;
  const line: [number, number][] = [[0.02, H / 2 - inset], [W - inset, H / 2 - inset], [W - inset, -H / 2 + c], [W - c, -H / 2 + inset], [0.02, -H / 2 + inset]];
  const spots: THREE.Matrix4[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = new THREE.Vector2(...line[i - 1]!);
    const d = new THREE.Vector2(...line[i]!).sub(a);
    const n = Math.round(d.length() / 0.031);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), d.angle());
    for (let j = 0; j < n; j++) {
      const p = a.clone().addScaledVector(d, (j + 0.5) / n);
      spots.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, -0.0018), q, new THREE.Vector3(1, 1, 1)));
    }
  }

  const half = (flip: boolean): THREE.Group => {
    const g = new THREE.Group();
    const put = (geometry: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, m);
      g.add(mesh);
      return mesh;
    };
    put(skin(flip), woven);
    const seams = new THREE.InstancedMesh(stitch, thread, spots.length);
    spots.forEach((m, i) => seams.setMatrixAt(i, m));
    g.add(seams);
    const h = H / 2;
    put(piece(0, W - 0.004, -h + 0.004, h - 0.004, -0.012, 0.018, CHAMFER), navy);
    put(piece(0, W + (flip ? 0.004 : -0.012), -h + 0.002, h - 0.008, -0.031, 0.009, flip ? 0 : CHAMFER), brown);
    // The bill pocket's wall, then three card pockets, each a step lower.
    put(piece(-0.01, W - 0.022, -h + 0.014, h - 0.05, -0.043, 0.008), navy);
    for (let i = 0; i < 3; i++) {
      const y = h - 0.17 - i * 0.12;
      put(piece(0.075, W - 0.034, -h + 0.022, y, -0.0515 - i * 0.0068, 0.0066), navy);
      put(piece(0.08, W - 0.04, y - 0.012, y - 0.009, -0.0508 - i * 0.0068, 0.002), brown);
    }
    return g;
  };
  // A mark for the tests, on the cover's free edge.
  const edge = new THREE.Object3D();
  edge.name = 'cover-edge';
  edge.position.set(W * 0.88, 0, 0);
  // The back is the cover turned over: same piece, mirrored.
  const back = half(true);
  back.scale.z = -1;
  back.position.z = -T / 2;
  const cover = half(false);
  cover.name = 'cover';
  cover.add(edge);
  const shape = { height: H, thick: T };
  const outside = new Fold(shape, 0, {
    uv: (t, y) => weaveUv(t - FOLD, y, CELL),
    puff(t, y) {
      const k = Math.max(0, EDGE - Math.min(y + H / 2, H / 2 - y));
      return weaveHeight(...toCells(t - FOLD, y, CELL)) * RELIEF * 1.7 - RELIEF - (EDGE - Math.sqrt(EDGE * EDGE - k * k)) * 0.8;
    },
  });
  const inside = new Fold(shape, 0.034);
  const foldMesh = new THREE.Mesh(outside.geometry, woven);
  foldMesh.frustumCulled = false;
  const liningMesh = new THREE.Mesh(inside.geometry, navy);
  liningMesh.frustumCulled = false;
  inner.add(back, cover, foldMesh, liningMesh);

  const hinge = new Hinge(host, { cover, inner, width: W, thick: T, open: OPEN });
  let drawn = NaN;
  const spread = () => 0.5 - 0.5 * Math.cos(hinge.angle);

  return {
    name: 'wallet',
    group,
    frame: { width: 1.3, height: H },
    room: () => 1 - 0.33 * spread(),
    middle: () => -spread() * (W + FOLD) * 0.5,
    step: (dt, feel) => hinge.step(dt, feel),
    sync() {
      hinge.pose();
      if (hinge.angle === drawn) return;
      drawn = hinge.angle;
      outside.bend(Math.PI - drawn);
      inside.bend(Math.PI - drawn);
    },
    busy: () => hinge.busy(),
    grab: (hit) => hinge.grab(hit),
    tap: () => hinge.toggle(),
    nudge: () => hinge.nudge(),
    hint: () => hinge.hint(),
    actions: () => hinge.actions(),
    act: (id, down) => hinge.act(id, down),
    state: () => hinge.state(),
  };
}
