import * as T from 'three';
import type { TechItem } from '../../../../../scripts/three-fit/schema-tech';
import type { Grab, Item, StageHost } from '../../stage';
import { print } from '../bottle';
import { plate } from '../leather';
import { paint, fillTexture } from '../seen';
import { printOf, sticker } from '../shape';

export const dark = 0x1c1d21;
export const satin = (color: number, metalness = 0.12, roughness = 0.45) => {
  const c = new T.Color(color);
  if (Math.max(c.r, c.g, c.b) > 0.095) return new T.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.5 });
  // Keep grazing glints without a broad grey lobe across black mouldings.
  return new T.MeshPhysicalMaterial({
    color: c, roughness: roughness * 0.55, metalness,
    specularIntensity: 0.12, envMapIntensity: 0.23, clearcoat: 0.025, clearcoatRoughness: 0.16
  });
};
export function block(w: number, h: number, d: number, r: number, steps = r > 0.035 ? 8 : 4) {
  const corners: [number, number][] = [];
  for (let i = 0; i < 4; i++) {
    const x = (i === 0 || i === 3 ? 1 : -1) * (w / 2 - r), y = (i < 2 ? 1 : -1) * (h / 2 - r);
    for (let j = 0; j <= steps; j++) {
      const a = (i + j / steps) * Math.PI / 2;
      corners.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
    }
  }
  return plate(corners, d / 2, d);
}
export function add(parent: T.Object3D, g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0) {
  const o = new T.Mesh(g, m);
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}
export function disc(parent: T.Object3D, r: number, d: number, color: number, x: number, y: number, z: number) {
  return add(parent, new T.CylinderGeometry(r, r, d, 40).rotateX(Math.PI / 2), satin(color), x, y, z);
}

// Positions are normalized along the actual travel of each part. The finger follows
// the projected arc. Damping increases near the seat to absorb a quick release.
export class Motion {
  t = 0;
  goal = 0;
  speed = 0;
  held: number | null = null;
  used = false;
  private pulse = 0;
  constructor(readonly host: StageHost, readonly part: T.Object3D, readonly label: string, readonly pose: (t: number) => void, readonly weight = 14, readonly press = false) { }
  set(goal: number) {
    this.goal = goal;
    this.used = true;
    if (this.host.reduced) { this.t = goal; this.speed = 0; }
    this.host.changed();
  }
  step(dt: number) {
    this.pulse = Math.max(0, this.pulse - dt);
    const target = this.pulse > 0 ? 1 : this.held ?? this.goal;
    const rate = this.held === null ? this.weight : 42;
    const edge = Math.max(0, 1 - Math.abs(target - this.t) * 6);
    this.speed += ((target - this.t) * rate * rate - (1.45 + 0.6 * edge) * rate * this.speed) * dt;
    this.t = T.MathUtils.clamp(this.t + this.speed * dt, 0, 1);
    if (Math.abs(target - this.t) < 0.0005 && Math.abs(this.speed) < 0.01) { this.t = target; this.speed = 0; }
  }
  grab(hit: T.Intersection): Grab | null {
    let own = hit.object === this.part;
    hit.object.traverseAncestors(o => { own ||= o === this.part; });
    if (!own) return null;
    if (this.press) {
      this.set(1);
      return { end: tap => { if (tap && !this.host.reduced && this.t < 0.65) { this.pulse = 0.054; this.speed = 12; } this.set(0); } };
    }
    const local = hit.object.worldToLocal(hit.point.clone());
    const follow = this.host.follow(t => { this.pose(t); return hit.object.localToWorld(local.clone()); }, this.t, 0, 1);
    this.pose(this.t);
    return {
      move: (_ray: T.Ray, dx: number, dy: number) => {
        if (Math.hypot(dx, dy) < 3 && this.held === null) return;
        this.held = follow(dx, dy);
        if (this.host.reduced) this.t = this.held;
      },
      end: (tap: boolean) => {
        const to = this.held;
        this.held = null;
        if (tap) this.set(1 - this.goal);
        else if (to !== null) this.set(to + this.speed * 0.07 > 0.5 ? 1 : 0);
      }
    };
  }
}

export class Kit {
  group = new T.Group();
  textures: T.Texture[] = [];
  joints: Motion[] = [];
  /** The lower strip of the skin: a picture for parts the photo does not show. */
  extra?: T.Texture;
  constructor(readonly host: StageHost, readonly fit: TechItem) { }
  skin(glow = 0.65) {
    const seen = fillTexture(this.fit.fill!);
    this.textures.push(seen);
    const black = ['remote', 'tower', 'pod', 'orb'].includes(this.fit.model!);
    return paint(new T.MeshPhysicalMaterial({ roughness: black ? 0.39 : 0.65, specularIntensity: black ? 0.06 : 0.14, envMapIntensity: black ? 0.28 : 0.48 }), { seen, lit: 0.78, shine: 0.002, glow });
  }
  lettering(at: (x: number, y: number) => [number, number, number], art = this.fit.art, parent: T.Object3D = this.group) {
    const box = art?.length ? printOf(art, 1 / 4000) : null;
    if (!box) return;
    this.textures.push(box.map);
    const m = paint(print(), { seen: box.map, glow: 0.75, lit: 0.8, shine: 0.003 });
    add(parent, sticker(box, at, 0.001), m).name = 'letters';
  }
  item(scale: number): Item {
    const { group, joints, textures, fit } = this;

    const sync = () => joints.forEach(j => j.pose(j.t));
    sync();
    // Convert authored units to the published envelope in the measuring pose.
    // The runtime still chooses a comfortable display scale for the stage.
    const model = fit.model!;
    if (fit.spec && fit.variant !== 'console' && ['pad', 'mat', 'mouse', 'deck', 'computer', 'tower', 'pod', 'orb', 'keyboard', 'transmitter', 'remote'].includes(model) && fit.kind !== 'laptop') {
      const [w, h, d] = fit.spec.mm;
      const dims = fit.offset ? [w, h, d] : ['pad', 'mat', 'keyboard', 'mouse'].includes(model) ? [w, d, h] : model === 'tower' ? [h, w, d] : [w, h, d];
      const size = new T.Box3().setFromObject(group, true).getSize(new T.Vector3());
      if (model === 'transmitter') size.y = fit.seam!;
      group.scale.fromArray(dims).divide(size).multiplyScalar(scale * size.y / dims[1]!);
    } else group.scale.setScalar(scale);
    return {
      name: fit.title, group, frame: { width: scale * Math.hypot(fit.width, fit.depth!.value) * 1.06, height: scale },
      sync, step: dt => joints.forEach(j => j.step(dt)),
      busy: () => joints.some(j => j.held !== null || j.t !== j.goal || j.speed !== 0),
      grab: hit => { for (const j of joints) { const g = j.grab(hit); if (g) return g; } return null; },
      nudge: () => { if (joints[0] && !this.host.reduced) joints[0].speed = 4; },
      hint: () => joints.some(j => j.used) ? '' : joints[0]?.label ?? '',
      actions: () => joints.flatMap((j, i) => j.press ? [] : [{ id: String(i), label: j.goal && j.label.startsWith("Close") ? j.label.replace("Close", "Open") : j.label }]),
      act: (id, down) => { const j = joints[Number(id)]; if (j && down) j.set(1 - j.goal); },
      state: () => ({ travel: joints.map(j => j.t) }),
      dispose: () => textures.forEach(t => t.dispose())
    };
  }
}
