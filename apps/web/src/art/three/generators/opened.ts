/** OWNER: art. A bifold wallet that lies open: both leaves and the soft strip between them are one sheet that bends
 *  about its strip. The photo lies on the inside, a second picture on the outside. Closes and opens by hand.
 *  Fitted units measured on the unfolded sheet: x from the middle of the strip, y up, z towards the viewer. */
import * as THREE from 'three';
import type { WalletItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';
import { picturesOf, plateOf, printed, type Plate } from './leaves';

export interface Opened {
  /** Half the strip, and how far the photo's wallet was folded already (radians). */
  half: number;
  rest: number;
  foot: number;
  top: number;
  deep: number;
  plates: (Plate & { side: 'left' | 'right' })[];
}
export type OpenedItem = WalletItem & { opened: Opened; skin: { file: string; back: string } };

const SHUT = 3.08;

export async function openedOf(item: OpenedItem): Promise<(host: StageHost) => Item> {
  const [photo, cover] = (await picturesOf(item.skin.file, item.skin.back)) as [THREE.Texture, THREE.Texture];
  return (host) => build(host, item, photo, cover);
}

function build(host: StageHost, item: OpenedItem, photo: THREE.Texture, cover: THREE.Texture): Item {
  const spec = item.opened, S = spec.half;
  const k = THREE.MathUtils.clamp(item.heightCm ?? 10, 5, 13) / 10 / 4000;
  const group = new THREE.Group(), left = new THREE.Group(), right = new THREE.Group(), all = new THREE.Group();
  left.name = 'cover';
  all.scale.setScalar(k);
  all.add(left, right);
  group.add(all);
  const made: { dispose(): void }[] = [photo, cover];
  const inner = printed(photo), outer = printed(cover);
  made.push(inner, outer);
  for (const p of spec.plates) {
    const g = plateOf(p.path, p.z, p.deep, p.round ?? 10, item).translate(p.side === 'left' ? S : -S, 0, 0);
    made.push(g);
    const mesh = new THREE.Mesh(g, [p.photo ? inner : outer, outer]);
    mesh.name = 'plate';
    (p.side === 'left' ? left : right).add(mesh);
  }
  // The strip: inside, outside and its two ends, bent anew whenever the wallet moves.
  const N = 24;
  const rings = [[spec.foot, 0], [spec.top, 0], [spec.top, 0], [spec.top, -spec.deep], [spec.top, -spec.deep], [spec.foot, -spec.deep], [spec.foot, -spec.deep], [spec.foot, 0]] as const;
  const at = new Float32Array((N + 1) * 8 * 3), uv = new Float32Array((N + 1) * 8 * 2), index: number[] = [];
  for (let i = 0; i <= N; i++)
    rings.forEach(([y], j) => {
      uv.set([(-S + (2 * S * i) / N - item.left) / item.width, y / 4000], (i * 8 + j) * 2);
      if (i < N && j % 2 === 0) {
        const a = i * 8 + j;
        index.push(a, a + 8, a + 9, a, a + 9, a + 1);
      }
    });
  const strip = new THREE.BufferGeometry();
  strip.setAttribute('position', new THREE.BufferAttribute(at, 3));
  strip.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // Inside faces first, so that each side has its own picture.
  const inside = index.filter((_, i) => Math.floor(i / 6) % 4 === 0), rest = index.filter((_, i) => Math.floor(i / 6) % 4 !== 0);
  strip.setIndex([...inside, ...rest]);
  strip.addGroup(0, inside.length, 0);
  strip.addGroup(inside.length, rest.length, 1);
  made.push(strip);
  const band = new THREE.Mesh(strip, [inner, outer]);
  band.name = 'spine';
  band.frustumCulled = false;
  all.add(band);

  const leaf = item.width / 2 - S;
  let fold = spec.rest, goal = spec.rest, used = false, drawn = NaN;
  const shut = () => (fold - spec.rest) / (SHUT - spec.rest);
  function bend() {
    if (fold === drawn) return;
    drawn = fold;
    // The sheet's direction at s along the strip; closing turns the lower leaf flat behind the other.
    const lean = (-fold / 2) * shut();
    const spot = (s: number, z: number): [number, number] => {
      const n = 12, d = s / n;
      let [x, w] = [0, 0];
      for (let i = 0; i < n; i++) {
        const t = lean + (fold * (d * (i + 0.5))) / (2 * S);
        x += Math.cos(t) * d;
        w += Math.sin(t) * d;
      }
      const t = lean + (fold * s) / (2 * S);
      return [x - Math.sin(t) * z, w + Math.cos(t) * z];
    };
    const shift = (-leaf / 2) * shut();
    for (let i = 0; i <= N; i++)
      rings.forEach(([y, z], j) => {
        const [x, w] = spot(-S + (2 * S * i) / N, z);
        at.set([x + shift, y, w], (i * 8 + j) * 3);
      });
    strip.attributes.position!.needsUpdate = true;
    strip.computeVertexNormals();
    strip.computeBoundingSphere();
    strip.computeBoundingBox();
    for (const [g, s] of [[left, -S], [right, S]] as const) {
      const [x, w] = spot(s, 0);
      g.position.set(x + shift, 0, w);
      g.rotation.y = -(lean + (fold * s) / (2 * S));
    }
  }
  bend();
  const set = (v: number) => {
    goal = THREE.MathUtils.clamp(v, spec.rest, SHUT);
    used = true;
    if (host.reduced) fold = goal;
    host.changed();
  };
  const isIn = (o: THREE.Object3D | null): boolean => !!o && (o === left || isIn(o.parent));
  const middle = (spec.rest + SHUT) / 2;
  return {
    name: 'wallet',
    group,
    frame: { width: item.width * k + 0.2, height: 4000 * k },
    room: () => 1,
    middle: () => 0,
    step(dt) {
      fold += (goal - fold) * Math.min(1, dt * 8);
      if (Math.abs(goal - fold) < 0.002) fold = goal;
    },
    sync: bend,
    busy: () => fold !== goal,
    grab(hit) {
      if (!isIn(hit.object)) return null;
      const from = goal;
      const along = host.follow((t) => new THREE.Vector3(hit.point.x + (t - from) * leaf * k * 0.6, hit.point.y, hit.point.z), from, spec.rest, SHUT);
      return { move: (_, dx, dy) => set(along(dx, dy)), end: (tap) => set(tap ? (from > middle ? spec.rest : SHUT) : goal > middle ? SHUT : spec.rest) };
    },
    nudge() {
      if (fold !== spec.rest) return;
      fold = spec.rest + 0.12;
      host.changed();
    },
    hint: () => (used ? '' : 'Close the wallet'),
    actions: () => [{ id: 'fold', label: goal > middle ? 'Open' : 'Close' }],
    act(id, down) {
      if (id === 'fold' && down) set(goal > middle ? spec.rest : SHUT);
    },
    state: () => ({ fold }),
    dispose() {
      for (const x of made) x.dispose();
    },
  };
}
