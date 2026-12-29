/**
 * OWNER: art. A folding wallet, a folded card case or a leather money clip from its fitted
 * description: the photo is the closed cover; it opens on its fold (left, right, top or foot) to card
 * pockets, or to the steel clip. What is inside is our guess, in the leather's own colour. 1 unit = 10 cm.
 */
import * as THREE from 'three';
import type { WalletItem } from '../../../../scripts/three-fit/schema';
import { gold, steel } from '../materials';
import type { Item, StageHost } from '../stage';
import { LIGHT, print } from './bottle';
import { Fold, Hinge, poseCover } from './hinge';
import { LEATHER, lining, plate, stitches } from './leather';
import { paint } from './seen';
import { patternedSkin } from './cardHolder';
import { geometry, loopsOf, printOf, spanAt, sticker, UNITS } from './shape';
import { zipper, zipWallet, type Zip } from './zipWallet';

const EDGE = 0.014;
/** Quarter turns from the photo to a wallet that folds at its left. */
const TURN = { left: 0, right: 2, top: 1, bottom: -1, none: 0 };

export function foldingWallet(host: StageHost, item: WalletItem): Item {
  const zip = (item.wallet as { zip?: Zip }).zip;
  if (zip && item.wallet.fold.value === 'none') return zipWallet(host, item, zip);
  const third = item.wallet.type.value === 'trifold';
  const long = item.wallet.type.value === 'long or zip' && (item.width < 3400 || item.width > 6200);
  const clip = item.wallet.type.value === 'money clip';
  const plainClip = clip && !/wallet/i.test(item.title) && item.width > 6000;
  const small = item.wallet.type.value === 'card holder';
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);
  const textures: THREE.Texture[] = [];
  const k = THREE.MathUtils.clamp(item.heightCm ?? 10, 5, 13) / 10 / UNITS;
  const T = (item.wallet as { thick?: number }).thick ?? (third ? 0.232 : clip ? 0.09 : small ? 0.13 : 0.17);
  const FOLD = (Math.PI * T) / 2;
  const OPEN = plainClip ? 1.65 : clip ? 2.3 : 2.72;

  // The photo's outline, turned so that the fold is at the left.
  const turn = TURN[item.wallet.fold.value];
  const [c, s] = [Math.round(Math.cos((turn * Math.PI) / 2)), Math.round(Math.sin((turn * Math.PI) / 2))];
  const spun = (x: number, y: number): [number, number] => [c * x - s * y, s * x + c * y];
  const loops = loopsOf(item.parts[0]!.path).map((l) => l.map(([x, y]) => spun(x * k, y * k)));
  const all = loops.flat();
  const bound = (i: 0 | 1, f: typeof Math.min) => f(...all.map((p) => p[i]));
  const [x0, x1, y0, y1] = [bound(0, Math.min), bound(0, Math.max), bound(1, Math.min), bound(1, Math.max)];
  const [H, mid, axis] = [y1 - y0, (y0 + y1) / 2, x0 + T / 2];
  const W = x1 - axis;
  /** How far the skin reaches from the fold at a height. */
  const reach = (y: number) => Math.max(W * 0.3, (spanAt(loops, THREE.MathUtils.clamp(y + mid, y0 + H * 0.002, y1 - H * 0.002))?.[1] ?? x1) - axis);
  // Colours lie where they do in the photo.
  const [wide, tall] = turn % 2 ? [H, x1 - x0] : [x1 - x0, H];
  const left = item.left * k;
  const seen = (x: number, y: number): [number, number] => {
    const [px, py] = [x + axis, y + mid];
    return [(c * px + s * py - left) / wide, 1 - (c * py - s * px) / (UNITS * k)];
  };
  inner.rotation.z = (-turn * Math.PI) / 2;

  const skin = patternedSkin(item, textures);
  const lined = lining(item, 0.85);
  const dark = lining(item, 0.6);

  /** The outer skin of one half: flat, its free edges rounded. */
  const face = (): THREE.BufferGeometry => {
    const [nx, ny] = [44, 60];
    const [pos, nor, uv, index]: [number[], number[], number[], number[]] = [[], [], [], []];
    const spread = (t: number) => t - Math.sin(t * 2 * Math.PI) * 0.13;
    for (let j = 0; j <= ny; j++) {
      const y = (spread(j / ny) - 0.5) * H;
      const w = reach(y);
      for (let i = 0; i <= nx; i++) {
        const t = i / nx;
        const x = w * (t + t * (1 - t) * t * 0.6);
        const e = Math.max(0, EDGE - Math.max(0, Math.min(w - x, y + H / 2, H / 2 - y)));
        const lean = (e / EDGE) * 0.8;
        pos.push(x, y, -(EDGE - Math.sqrt(EDGE * EDGE - e * e)) * 0.8);
        const n = new THREE.Vector3(w - x < EDGE ? lean : 0, y + H / 2 < EDGE ? -lean : H / 2 - y < EDGE ? lean : 0, 1).normalize();
        nor.push(n.x, n.y, n.z);
        uv.push(...seen(x, y));
        const a = j * (nx + 1) + i;
        if (i < nx && j < ny) index.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
      }
    }
    return geometry(pos, nor, uv, index);
  };
  /** A flat layer inside: `in_` from the free edges, between two heights, its outer face at `z`. */
  const layer = (from: number, in_: number, low: number, high: number, z: number, thick: number): THREE.BufferGeometry => {
    const line: [number, number][] = [[from, low]];
    for (let i = 0; i <= 24; i++) {
      const y = low + ((high - low) * i) / 24;
      line.push([reach(THREE.MathUtils.clamp((y / (H / 2 - in_)) * (H / 2 - 0.001), -H / 2, H / 2)) - in_, y]);
    }
    line.push([from, high]);
    return plate(line, z, thick);
  };

  const flip = turn === 2 ? -1 : 1;
  const half = (sleeve = false): THREE.Group => {
    const g = new THREE.Group();
    const put = (shape: THREE.BufferGeometry, m: THREE.Material) => g.add(new THREE.Mesh(shape, m));
    put(face(), skin);
    const h = H / 2;
    put(layer(0, 0.004, -h + 0.004, h - 0.004, -0.009, clip ? 0.02 : 0.024), lined);
    if (!clip) {
      put(layer(-0.01, 0.018, -h + 0.014, h - 0.014 - (small ? 0 : 0.03), -0.034, 0.008), lined);
      // A long billfold has room for notes upright behind a full-length slip pocket.
      if (sleeve) {
        put(layer(W * 0.2, 0.024, -h + 0.028, h - 0.028, -0.043, 0.01), dark);
        return g;
      }
      // Slots where the photo shows them, as shares of the height from the top (or traced polylines).
      const own = (item.wallet as { slots?: (number | [number, number][])[] }).slots;
      const pockets = own?.length ?? (long ? 5 : small ? 2 : 3);
      for (let i = 0; i < pockets; i++) {
        const entry = own?.[i];
        const share = typeof entry === 'number' && Number.isFinite(entry)
          ? entry
          : Array.isArray(entry) && entry.length
            ? THREE.MathUtils.clamp(1 - entry.reduce((s, pt) => s + (Number.isFinite(pt?.[1]) ? pt[1]! : 0), 0) / entry.length / UNITS, 0.08, 0.85)
            : 0.17 + i * 0.13;
        const top = h - H * share;
        const [a, b] = flip > 0 ? [-h + 0.022, top] : [-top, h - 0.022];
        put(layer(0.06, 0.03, a, b, -0.0425 - i * 0.0068, 0.0066), i % 2 ? dark : lined);
      }
    }
    return g;
  };
  // The back is the cover turned over: same piece, mirrored.
  const behind = half(long);
  behind.scale.z = -1;
  behind.position.z = -T / 2;
  const cover = half();
  cover.name = 'cover';
  // A shorter front reveals the lining along the mouth of the bill compartment.
  const lip = (item.wallet as { lip?: { height: number; color: string } }).lip;
  if (lip) {
    const rise = lip.height * k;
    cover.scale.y = 1 - rise / H;
    behind.add(new THREE.Mesh(layer(0, 0.001, H / 2 - rise * 2, H / 2 - 0.001, -0.033, 0.006), new THREE.MeshStandardMaterial({ color: lip.color })));
  }
  const edge = new THREE.Object3D();
  edge.name = 'cover-edge';
  edge.position.set(W * 0.88, 0, 0);
  cover.add(edge);
  const chain = zip && !turn ? zipper(host, zip, W, k, dark) : null;
  if (chain && zip) {
    chain.group.position.set(W / 2, zip.at * k - mid, 0.003);
    cover.add(chain.group);
  }
  const ink = printOf(item.art, k);
  if (ink) {
    textures.push(ink.map);
    const g = sticker(ink, () => [0, 0, 1], 0.0009);
    g.applyMatrix4(new THREE.Matrix4().makeRotationZ((turn * Math.PI) / 2)).translate(-axis, -mid, 0);
    const mesh = new THREE.Mesh(g, paint(print(), { seen: ink.map, ...LIGHT.satin, glow: LEATHER.glow }));
    mesh.name = 'letters';
    mesh.renderOrder = 3;
    cover.add(mesh);
  }
  const { stitching: sewn } = item.wallet;
  if (sewn.confidence > 0.4 && sewn.sides.length && sewn.color) {
    const e = THREE.MathUtils.clamp(sewn.inset * k, 0.018, 0.05);
    const size = (sewn as { size?: number }).size;
    const line: [number, number][] = [[0.02, H / 2 - e]];
    for (let i = 0; i <= 20; i++) {
      const y = (H / 2 - e) * (1 - i / 10);
      line.push([reach(size ? y : (y / (H / 2 - e)) * (H / 2 - 0.001)) - e, y]);
    }
    line.push([0.02, -H / 2 + e]);
    const color = new THREE.Color(sewn.color).getHex();
    for (const g of [cover, behind]) g.add(stitches(line, color, () => 0.0002, size));
  }
  const pinEnds = clip && turn % 2 && item.art.some((a) => new THREE.Color(a.color).b < new THREE.Color(a.color).r * 0.85);
  if (clip && !plainClip) {
    // The rolled leather along a visible metal hinge stops short of its polished ends.
    if (pinEnds) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(T * 0.42, T * 0.42, H, 24), gold());
      pin.position.x = -T * 0.1;
      inner.add(pin);
    }
    // A sprung steel bar on the back leaf, closed at the fold: it is what holds the notes.
    const [w, h] = [Math.min(W * 0.62, 0.5), Math.min(H * 0.32, 0.17)];
    const bar: [number, number][] = [[0.03, -h / 2], [w - 0.03, -h / 2], [w, -h / 2 + 0.03], [w, h / 2 - 0.03], [w - 0.03, h / 2], [0.03, h / 2]];
    const m = new THREE.Mesh(plate(bar, 0.005, 0.01), steel());
    m.position.z = -T / 2 + 0.037;
    inner.add(m);
  }

  const spine = !!(item.wallet as { spine?: boolean }).spine;
  const outside = new Fold({ height: pinEnds ? H * 0.74 : H, thick: T }, 0, {
    uv: (t, y) => [(t - FOLD) * 2, y * 2],
    puff: (_t, y) => {
      const e = Math.max(0, EDGE - Math.min(y + H / 2, H / 2 - y));
      return -(EDGE - Math.sqrt(EDGE * EDGE - e * e)) * 0.8;
    },
    // With a spine the photo's leather runs on over the fold instead of plain leather.
    seen: (y, s) => seen(spine ? (-T / 2) * Math.sin(Math.min(Math.PI, (2 * s) / T)) : -T / 4, y),
  });
  const inside = new Fold({ height: H, thick: T }, clip ? 0.02 : 0.03);
  if ('wear' in item) inside.lined = 1;
  const foldMesh = new THREE.Mesh(outside.geometry, skin);
  const liningMesh = new THREE.Mesh(inside.geometry, lined);
  foldMesh.userData.spine = spine;
  foldMesh.frustumCulled = liningMesh.frustumCulled = false;
  inner.add(behind, cover, foldMesh, liningMesh);
  // It stands on the floor, its middle over the turntable's.
  const middle = new THREE.Vector3((W - T / 2) / 2, 0, 0).applyEuler(inner.rotation);
  inner.position.set(-middle.x, tall / 2 - middle.y, 0);
  const rest = inner.position.y;

  if (lip) for (const child of cover.children) child.position.y -= (lip.height * k) / (2 * cover.scale.y);
  const hinge = new Hinge(host, { cover, inner, width: W, thick: T, open: OPEN, weight: turn % 2 ? 0.02 : 0.8 });
  const initial = poseCover(group, item.wallet, tall);
  if (initial) hinge.angle = hinge.goal = initial;
  // The tucked leaf folds from the opposite edge, in the space between the other two.
  const tucked = () => {
    const thick = 0.134;
    const width = W - thick * 0.65;
    const pivot = new THREE.Group();
    pivot.rotation.z = Math.PI;
    pivot.position.set(width, 0, (thick - T) / 2);
    const flap = half();
    flap.scale.x = (width - 0.025) / W;
    const bend = new Fold({ height: H - 0.01, thick }, 0);
    const seam = new THREE.Mesh(bend.geometry, lined);
    seam.frustumCulled = false;
    pivot.add(flap, seam);
    inner.add(pivot);
    const joint = new Hinge(host, { inner: pivot, cover: flap, width, thick, open: OPEN, weight: 0.25 });
    return { joint, bend };
  };
  const second = third ? tucked() : null;
  let drawn = NaN;
  let other = NaN;
  const toggle = () => {
    if (second && hinge.goal) {
      if (!second.joint.goal) return second.joint.toggle();
      second.joint.toggle();
    }
    hinge.toggle();
  };
  const spread = () => 0.5 - 0.5 * Math.cos(hinge.angle);
  const way = new THREE.Vector3(-(W + FOLD) * 0.5, 0, 0).applyEuler(inner.rotation);

  return {
    small: chain?.small,
    name: 'wallet',
    group,
    frame: { width: wide + 0.28, height: tall },
    room: () => 1 - (third ? 0.62 : 0.36) * spread(),
    middle: () => spread() * way.x * (second ? (1 + Math.cos(second.joint.angle)) / 2 : 1),
    step(dt, feel) {
      chain?.step(dt);
      if (!second || hinge.goal || second.joint.angle < 0.04) hinge.step(dt, feel);
      if (second && hinge.angle > 2) second.joint.step(dt, feel);
    },
    sync() {
      chain?.sync();
      if (second && other !== second.joint.angle) {
        other = second.joint.angle;
        second.joint.pose();
        second.bend.bend(Math.PI - other);
      }
      hinge.pose();
      if (hinge.angle === drawn) return;
      drawn = hinge.angle;
      // One that opens upwards sinks a little, so that both halves stay in view.
      inner.position.y = rest - spread() * way.y;
      outside.bend(Math.PI - drawn);
      inside.bend(Math.PI - drawn);
    },
    busy: () => !!chain?.busy() || hinge.busy() || !!(second && hinge.angle > 2 && second.joint.busy()),
    grab(hit) {
      if (second && hinge.angle > 2 && hinge.goal) {
        const flap = second.joint.grab(hit);
        if (flap || second.joint.goal || second.joint.angle > 0.04) return flap;
      }
      return chain?.grab(hit) ?? hinge.grab(hit);
    },
    tap: toggle,
    nudge: () => hinge.nudge(),
    hint: () => hinge.hint(),
    actions: () => [...(second && hinge.goal ? second.joint.actions() : hinge.actions()), ...(chain?.actions() ?? [])],
    act(id, down) {
      if (id === 'open' && down) toggle();
      else chain?.act(id, down);
    },
    state: () => ({ ...hinge.state(), ...chain?.state(), ...(second && { flap: second.joint.angle }) }),
    dispose() {
      for (const t of textures) t.dispose();
    },
  };
}
