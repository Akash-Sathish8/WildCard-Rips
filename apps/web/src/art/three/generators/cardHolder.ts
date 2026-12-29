import { poseCover } from './hinge';
/**
 * OWNER: art. A flat card holder from its fitted description: the photo's outline, its card slots cut
 * where the photo shows them, and a plain card in each that slides up under the finger, stays out or
 * goes back. 1 unit = 10 cm.
 */
import * as THREE from 'three';
import type { WalletItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';
import { LIGHT, print } from './bottle';
import { LEATHER, lining, plate, skinOf, stitches } from './leather';
import { paint } from './seen';
import { loopsOf, printOf, spanAt, sticker, UNITS } from './shape';

/** Plain cards: nothing on them, no bank's colours. */
const CARDS = [0xb9bec8, 0x23262d, 0x8d7a55, 0x5c6470, 0x3b2f2b, 0x99a0a8];

interface Slot {
  card: THREE.Group;
  /** Height of its mouth over the middle, how far its card comes out, and where that is now. */
  lip: (x: number) => number;
  far: number;
  out: number;
  speed: number;
  goal: number;
}

export function cardHolder(host: StageHost, item: WalletItem): Item {
  /** An empty case lies flat: each pocket adds only the leather's own edge. */
  const slim = (item.wallet as { slim?: number }).slim ?? 1;
  const [CARD, LEAF, GAP] = [0.0076 * slim, 0.0075 * slim, 0.0092 * slim];
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const k = THREE.MathUtils.clamp(item.heightCm ?? 8, 6, 12) / 10 / UNITS;
  const loops = loopsOf(item.parts[0]!.path);
  const xs = loops.flat().map((p) => p[0]);
  const [x0, x1] = [Math.min(...xs) * k, Math.max(...xs) * k];
  const [W, H] = [x1 - x0, UNITS * k];
  // The outline as an upper and a lower edge over closely spaced columns.
  const N = 120;
  const columns = Array.from({ length: N + 1 }, (_, i) => x0 + W * (0.5 - 0.5 * Math.cos((i / N) * Math.PI)));
  const edges = columns.map((x) => (spanAt(loops, THREE.MathUtils.clamp(x, x0 + W * 0.0012, x1 - W * 0.0012) / k, 0) ?? [0, UNITS]).map((v) => v * k) as [number, number]);
  poseCover(group, item.wallet, H);
  const seen = (x: number, y: number): [number, number] => [(x - x0) / W, 1 - y / H];
  const skin = patternedSkin(item, textures);
  const inside = lining(item, 0.8);

  /** Everything of the outline between two edges, as one flat piece. */
  const leaf = (upper: (x: number) => number, z: number, thick: number, m: THREE.Material, from = x0, to = x1, lower: (x: number) => number = () => 0): THREE.Mesh | null => {
    const up: [number, number][] = [];
    const down: [number, number][] = [];
    columns.forEach((x, i) => {
      if (x < from - 1e-6 || x > to + 1e-6) return;
      const [b, t] = edges[i]!;
      const [lo, hi] = [Math.max(b, lower(x)), Math.min(t, upper(x))];
      if (hi - lo < 0.002) return;
      up.push([x, hi]);
      down.push([x, lo]);
    });
    if (up.length < 3) return null;
    const mesh = new THREE.Mesh(plate([...down, ...up.reverse()], z, thick, seen), m);
    group.add(mesh);
    return mesh;
  };

  const lines = (item.wallet.slots ?? []).map((points) => {
    const p = points.map(([x, y]) => [x * k, y * k] as const);
    return (x: number) => {
      const i = Math.max(1, Math.min(p.length - 1, p.findIndex((q) => q[0] >= x) < 0 ? p.length - 1 : p.findIndex((q) => q[0] >= x)));
      const [a, b] = [p[i - 1]!, p[i]!];
      return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    };
  });

  // From the back: the back leaf, a pocket open at the top, the front leaf, then a leaf for each slot.
  const spine = (item.wallet as { back?: number }).back ?? 0.014;
  const depth = spine + GAP + LEAF + lines.length * (GAP + LEAF);
  let z = -depth / 2 + spine;
  const windowed = (item.wallet as { window?: boolean }).window;
  const lipAt = (x: number) => H * (0.68 + 0.28 * Math.abs(x / W));
  if (windowed) {
    // The loop above the card is open through both sides.
    leaf(lipAt, z, 0.014, skin);
    leaf(() => H, z, 0.014, skin, x0, x1, (x) => H * (0.93 - 0.26 * Math.max(0, (Math.abs(x / W) - 0.42) * 20)));
  } else leaf(() => H, z, spine, skin);
  const slots: Slot[] = [];
  const faces: { lip: (x: number) => number; z: number }[] = [];
  const upright = H > W * 1.15;
  const wide = W * 0.86;
  const add = (lip: (x: number) => number, at: number) => {
    const mid = (x0 + x1) / 2;
    const low = Math.min(...Array.from({ length: 21 }, (_, i) => Math.min(lip(mid + wide * (i / 20 - 0.5) * 0.98), (spanAt(loops, (mid + wide * (i / 20 - 0.5) * 0.98) / k, 0)?.[1] ?? 0) * k)));
    const tall = Math.min(upright ? wide * 1.586 : wide * 0.63, low - 0.03);
    const [a, b, r] = [wide / 2, tall, 0.032];
    const line: [number, number][] = [];
    for (const [cx, cy, from] of [[a - r, -r, 0], [-a + r, -r, 1], [-a + r, -b + r, 2], [a - r, -b + r, 3]] as const) for (let i = 0; i <= 5; i++) line.push([cx + r * Math.cos(((from + i / 5) * Math.PI) / 2), cy + r * Math.sin(((from + i / 5) * Math.PI) / 2)]);
    const card = new THREE.Group();
    const face = new THREE.Mesh(plate(line, CARD / 2, CARD), new THREE.MeshPhysicalMaterial({ color: CARDS[slots.length % CARDS.length], roughness: 0.38, metalness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.2 }));
    face.name = `card ${slots.length}`;
    card.add(face);
    card.position.set(mid, low - 0.007, at);
    card.userData.rest = card.position.y;
    group.add(card);
    slots.push({ card, lip, far: tall * 0.64, out: 0, speed: 0, goal: 0 });
  };
  const pocket = (lip: (x: number) => number) => {
    add(lip, z + GAP / 2);
    // Sewn shut at the sides and the foot.
    const seam = 0.024;
    leaf(lip, z + GAP, GAP, inside, x0, x0 + seam);
    leaf(lip, z + GAP, GAP, inside, x1 - seam, x1);
    leaf((x) => Math.min(lip(x), seam), z + GAP, GAP, inside);
    z += GAP + LEAF;
    const mesh = leaf(lip, z, LEAF, skin);
    if (mesh) mesh.name = `pocket ${slots.length - 1}`;
    faces.push({ lip, z });
  };
  pocket(windowed ? lipAt : () => H);
  lines.forEach(pocket);
  // The turned edge follows the actual pocket cut, including thumb notches.
  const welt = (item.wallet as { welt?: { color: string; thread?: string } }).welt;
  if (welt && lines.length) {
    const lip = lines.at(-1)!;
    const points = columns.slice(4, -4).map((x) => new THREE.Vector3(x, lip(x) - 0.004, z));
    const path = new THREE.CatmullRomCurve3(points);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(path, 160, 0.004, 6), new THREE.MeshStandardMaterial({ color: welt.color, roughness: 0.46 })));
    if (welt.thread) group.add(stitches(path.getSpacedPoints(32).map((v) => [v.x, v.y - 0.019]), new THREE.Color(welt.thread).getHex(), () => z, 0.78));
  }

  const zAt = (x: number, y: number) => (faces.filter((f) => y <= f.lip(x)).at(-1) ?? faces[0]!).z;
  // A woven tab sewn into a pocket bridges the lower layers in one piece.
  const { tab } = item.wallet as WalletItem['wallet'] & { tab?: WalletItem['art'] };
  if (tab) {
    const band = printOf(tab, k);
    if (band) {
      textures.push(band.map);
      const cloth = paint(print(), { seen: band.map, ...LIGHT.satin, glow: LEATHER.glow });
      const mesh = new THREE.Mesh(sticker(band, () => [z - LEAF, 0, 1], 0), cloth);
      mesh.name = 'letters';
      mesh.renderOrder = 3;
      group.add(mesh);
    }
  }
  const ink = printOf(item.art, k);
  if (ink) {
    textures.push(ink.map);
    const mesh = new THREE.Mesh(sticker(ink, (x, y) => [zAt(x, y), 0, 1], 0.0008), paint(print(), { seen: ink.map, ...LIGHT.satin, glow: LEATHER.glow }));
    mesh.name = 'letters';
    mesh.renderOrder = 3;
    group.add(mesh);
  }
  const { stitching: s } = item.wallet;
  if (s.confidence > 0.4 && s.sides.length && s.color) {
    const e = THREE.MathUtils.clamp(s.inset * k, 0.015, 0.05);
    const color = new THREE.Color(s.color).getHex();
    const put = (line: [number, number][]) => group.add(stitches(line, color, (x, y) => zAt(x, y) + 0.0004, (s as { size?: number }).size));
    if (s.sides.includes('left')) put([[x0 + e, H * 0.05], [x0 + e, windowed ? lipAt(x0 + e) : H * 0.95]]);
    if (s.sides.includes('right')) put([[x1 - e, H * 0.05], [x1 - e, windowed ? lipAt(x0 + e) : H * 0.95]]);
    if ((s as { top?: boolean }).top) put([[x0 + W * 0.05, H - e], [x1 - W * 0.05, H - e]]);
    if (s.sides.includes('bottom')) put([[x0 + W * 0.05, e], [x1 - W * 0.05, e]]);
  }

  // One card at a time follows the finger; let go, it stays out or goes back.
  let held: Slot | null = null;
  let pull = 0;
  let last = slots.at(-1)!;
  let used = false;
  const settle = (s: Slot, goal: number) => {
    s.goal = goal;
    last = s;
    used = true;
    if (host.reduced) s.out = goal;
    host.changed();
  };
  const toggle = (s: Slot) => settle(s, s.goal ? 0 : s.far);
  const most = () => Math.max(...slots.map((s) => s.out / H));

  return {
    name: 'card holder',
    group,
    frame: { width: W * 1.12, height: H },
    room: () => 1 - 0.32 * Math.min(1, most() * 1.6),
    middle: () => 0,
    step(dt) {
      for (const s of slots) {
        const want = s === held ? pull : s.goal;
        // In the fingers it is held tight; on its own the leather brakes it.
        s.speed += ((s === held ? 1600 : 190) * (want - s.out) - (s === held ? 80 : 23) * s.speed) * dt;
        s.out = THREE.MathUtils.clamp(s.out + s.speed * dt, 0, s.far * 1.04);
        if (s.out === 0 && s.speed < 0) s.speed = 0;
      }
    },
    sync() {
      for (const s of slots) s.card.position.y = (s.card.userData.rest as number) + s.out;
    },
    busy: () => !!held || slots.some((s) => Math.abs(s.speed) > 0.01 || Math.abs(s.goal - s.out) > 0.0008),
    grab(hit) {
      const [, kind, n] = /^(card|pocket) (\d+)$/.exec(hit.object.name) ?? [];
      const at = group.worldToLocal(hit.point.clone());
      let s = kind ? slots[Number(n)] : undefined;
      // A finger just over the mouth means the card in it; lower down it holds the leather.
      if (kind !== 'card') {
        s = slots.filter((q, i) => at.y > Math.min(q.lip(at.x), H) - 0.13 && at.y < q.lip(at.x) + 0.05 && i > 0).at(-1) ?? (at.y > H - 0.13 ? slots[0] : undefined);
        if (at.z < 0 && kind !== 'pocket') s = slots[0];
        if (at.y < H * 0.45) s = undefined;
      }
      if (!s) return null;
      const slot = s;
      const start = slot.out;
      // On phones a card can travel less than 70px even face-on. Keep the projected
      // drag direction unless the card is nearly edge-on.
      const to = host.follow((t) => new THREE.Vector3(at.x, at.y - start + t, at.z).applyMatrix4(group.matrixWorld), start, 0, slot.far, 8);
      let moved = false;
      return {
        move(_ray, dx, dy) {
          if (!moved && Math.hypot(dx, dy) < 4) return;
          moved = true;
          held = slot;
          pull = to(dx, dy);
          if (host.reduced) slot.out = pull;
        },
        end(tap) {
          const heading = slot.out + slot.speed * 0.12;
          held = null;
          if (tap) toggle(slot);
          else if (moved) settle(slot, heading > slot.far * (slot.goal ? 0.72 : 0.28) ? slot.far : 0);
        },
      };
    },
    tap: () => toggle(last),
    nudge() {
      if (!last.goal) last.speed = 1.1;
    },
    hint: () => (used ? '' : 'Pull a card'),
    actions: () => [{ id: 'card', label: last.goal ? 'Card in' : 'Card out' }],
    act: (id, down) => {
      if (id === 'card' && down) toggle(last);
    },
    state: () => ({ cards: slots.length, out: last.out, far: last.far, open: last.goal > 0 }),
    dispose() {
      for (const t of textures) t.dispose();
    },
  };
}

type Inlay = {
  kind: 'basket' | 'check';
  /** Normalised bounds within the leather, top down. */
  area: [number, number, number, number];
  /** Width and phase of a strip, as fractions of the panel width. */
  repeat: number;
  offset: [number, number];
  colors: string[];
  stripe?: [number, number];
};

/** Interlaced diagonal straps or a twill check. Work in the leather's
 * existing UVs, including its rounded edges. Build the mip chain once. */
export function patternedSkin(item: WalletItem, textures: THREE.Texture[]): THREE.MeshPhysicalMaterial {
  const skin = skinOf(item, textures);
  const f = (item.wallet as { inlay?: Inlay }).inlay;
  if (!f) return skin;
  const map = skin.userData.seen as THREE.DataTexture;
  const [left, top, right, bottom] = f.area;
  const colors = f.colors.map((s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)));
  const width = 512;
  const height = Math.round(width * UNITS / item.width);
  const pixels = new Uint8ClampedArray(width * height * 4);
  const src = map.image;
  const frac = (x: number) => x - Math.floor(x);
  const ridge = (x: number) => Math.min(frac(x), 1 - frac(x));
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const u = (i + 0.5) / width;
    const v = (j + 0.5) / height;
    const start = 4 * (j * width + i);
    const from = 4 * (Math.floor(v * src.height) * src.width + Math.floor(u * src.width));
    if (u < left || u > right || v < top || v > bottom) {
      pixels.set(src.data!.subarray(from, from + 4), start);
      continue;
    }
    const x = (u - f.offset[0]) / f.repeat;
    const y = (v * height / width - f.offset[1]) / f.repeat;
    const thread = Math.sin((i + j) * 0.86);
    let shade = 1;
    let color = 0;
    if (f.kind === 'basket') {
      const a = x + y, b = x - y;
      const cross = (Math.floor(a) + Math.floor(b)) & 1;
      const along = frac(cross ? b : a);
      const edge = ridge(cross ? a : b);
      // A bevel on each cut edge and a shadow where one strap dives under.
      shade = 0.86 + 0.2 * Math.sin(Math.PI * along) - 0.57 * Math.exp(-edge * 68)
        + 0.19 * Math.exp(-Math.abs(edge - 0.046) * 44) + 0.065 * Math.sin(Math.PI * (a + b));
      color = cross;
    } else {
      const band = (t: number) => frac(t / 4) < 0.25;
      color = Number(band(x)) + Number(band(y));
      if (f.stripe && u >= f.stripe[0] && u < f.stripe[1]) color = 3;
      shade = 1 + thread * (color ? 0.17 : 0.04) + 0.04 * Math.sin(i * 2.8) * Math.cos(j * 2.8);
    }
    for (let c = 0; c < 3; c++) pixels[start + c] = colors[color]![c]! * shade;
    pixels[start + 3] = 255;
  }
  map.image = { data: new Uint8Array(pixels.buffer), width, height };
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return skin;
}
