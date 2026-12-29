/**
 * OWNER: art. How a wallet opens, for every wallet: the cover is a board on a hinge, moved by gravity,
 * the turn of the view and the leather, held by the finger wherever it was taken; the skin bends
 * round the fold as it turns. The hinge runs up the item's own y axis, the cover lies towards x.
 */
import * as THREE from 'three';
import type { Action, Feel, Grab, StageHost } from '../stage';

/** Along the outer skin round the fold, `s` from the back: x, z and the angle turned. */
function along(s: number, turn: number, thick: number): [x: number, z: number, angle: number] {
  const k = turn / ((Math.PI * thick) / 2);
  const a = k * s;
  if (Math.abs(k) < 1e-3) return [-s, -thick / 2, a];
  return [-Math.sin(a) / k, -thick / 2 + (1 - Math.cos(a)) / k, a];
}

/** A strip that bends round the fold. `inside`: distance in from the outer skin. */
export class Fold {
  readonly geometry = new THREE.BufferGeometry();
  /** How much of the height the lining takes. */
  lined = 0.985;
  private readonly nx = 26;
  private readonly ny = 96;
  constructor(
    private readonly of: { height: number; thick: number },
    private readonly inside: number,
    private readonly skin?: { uv(s: number, y: number): [number, number]; puff(s: number, y: number): number; seen?(y: number, s: number): [number, number] },
  ) {
    const { nx, ny } = this;
    const long = (Math.PI * of.thick) / 2;
    const uv: number[] = [];
    const seen: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const y = (j / ny - 0.5) * of.height;
        uv.push(...(skin ? skin.uv((long * i) / nx, y) : ([(i / nx) * long * 2, y * 2] as const)));
        seen.push(...(skin?.seen?.(y, (long * i) / nx) ?? [0, 0]));
        const a = j * (nx + 1) + i;
        if (i < nx && j < ny) index.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
      }
    const n = (nx + 1) * (ny + 1) * 3;
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geometry.setAttribute('seen', new THREE.Float32BufferAttribute(seen, 2));
    this.geometry.setIndex(index);
  }
  bend(turn: number): void {
    const { nx, ny, of, skin } = this;
    const long = (Math.PI * of.thick) / 2;
    const p = this.geometry.attributes.position!;
    const n = this.geometry.attributes.normal!;
    for (let i = 0; i <= nx; i++) {
      const s = (long * i) / nx;
      const [x, z, a] = along(s, turn, of.thick);
      const ox = -Math.sin(a);
      const oz = -Math.cos(a);
      for (let j = 0; j <= ny; j++) {
        const y = (j / ny - 0.5) * of.height;
        const puff = skin ? skin.puff(s, y) : -this.inside;
        p.setXYZ(j * (nx + 1) + i, x + ox * puff, y * (skin ? 1 : this.lined), z + oz * puff);
        n.setXYZ(j * (nx + 1) + i, ox, 0, oz);
      }
    }
    p.needsUpdate = n.needsUpdate = true;
  }
}

export interface HingeSpec {
  cover: THREE.Object3D;
  /** The cover's parent; the hinge is its y axis. */
  inner: THREE.Object3D;
  width: number;
  thick: number;
  /** How far it opens, radians. */
  open: number;
  /** How much of its weight the cover feels; one that opens upwards must still stay open. */
  weight?: number;
}

export class Hinge {
  angle = 0;
  goal = 0;
  private speed = 0;
  private finger: number | null = null;
  /** Seconds since the hinge last turned. */
  private still = 1;
  private used = false;
  private readonly felt = new THREE.Vector3();
  private readonly r = new THREE.Vector3();

  constructor(
    private readonly host: StageHost,
    private readonly spec: HingeSpec,
  ) {}

  pose(a = this.angle): void {
    const { cover, thick } = this.spec;
    const turn = Math.PI - a;
    const [x, z] = along((Math.PI * thick) / 2, turn, thick);
    cover.position.set(x, 0, z);
    cover.rotation.y = Math.atan2(-Math.sin(turn), -Math.cos(turn));
    cover.updateMatrix();
  }
  private settle(to: number): void {
    this.goal = to;
    this.still = 0;
    this.used = true;
    if (this.host.reduced) this.angle = to;
    this.host.changed();
  }
  toggle(): void {
    this.settle(this.goal ? 0 : this.spec.open);
  }

  step(dt: number, feel: Feel): void {
    const { cover, inner, width: W, thick, open, weight = 0.8 } = this.spec;
    const { r, felt } = this;
    const was = this.angle;
    this.pose();
    r.set(W / 2, 0, -thick / 4).applyMatrix4(cover.matrix);
    const rx = r.x - cover.position.x;
    const rz = r.z - cover.position.z;
    feel.at(r.setX(r.x - W / 2).applyQuaternion(inner.quaternion), felt);
    felt.applyQuaternion(back.copy(inner.quaternion).invert());
    let push = (-(rz * felt.x - rx * felt.z) / ((W * W) / 3)) * weight;
    if (this.finger !== null) push += 1600 * (this.finger - this.angle) - 80 * this.speed;
    else push += 46 * (this.goal - this.angle) - 7.5 * this.speed;
    // A soft stop: the last few degrees push back and swallow the speed.
    const past = this.angle > open - 0.3 && this.speed > 0 ? (this.angle - (open - 0.3)) / 0.3 : this.angle < 0.3 && this.speed < 0 ? (0.3 - this.angle) / 0.3 : 0;
    push -= this.speed * past * 26;
    this.speed = THREE.MathUtils.clamp(this.speed + push * dt, -30, 30);
    this.angle += this.speed * dt;
    if (this.angle < 0 || this.angle > open) {
      this.angle = THREE.MathUtils.clamp(this.angle, 0, open);
      this.speed *= -0.12;
    }
    this.still = Math.abs(this.angle - was) > 0.03 * dt ? 0 : this.still + dt;
  }
  busy(): boolean {
    return this.finger !== null || this.still < 0.12;
  }

  grab(hit: THREE.Intersection): Grab | null {
    const { cover, inner, width: W, open } = this.spec;
    let onCover = false;
    hit.object.traverseAncestors((o) => (onCover ||= o === cover));
    if (!onCover) return null;
    // The point under the finger stays under it, all the way round.
    const at = cover.worldToLocal(hit.point.clone());
    at.x = Math.max(at.x, W * 0.45);
    const start = this.angle;
    const to = this.host.follow(
      (t) => {
        this.pose(t);
        return at.clone().applyMatrix4(cover.matrix).applyMatrix4(inner.matrixWorld);
      },
      start,
      0,
      open,
    );
    this.pose(start);
    return {
      move: (_ray, dx, dy) => {
        if (this.finger === null && Math.hypot(dx, dy) < 4) return;
        this.finger = to(dx, dy);
        if (this.host.reduced) this.angle = this.finger;
      },
      end: (tap) => {
        const left = this.finger === null ? this.angle : this.finger + this.speed * 0.12;
        const moved = this.finger !== null;
        this.finger = null;
        if (tap) this.toggle();
        // By where it is and how fast it goes: it takes less to finish than to go back.
        else if (moved) this.settle(left > (this.goal ? open - 0.7 : 0.7) ? open : 0);
      },
    };
  }
  nudge(): void {
    if (!this.goal) this.speed = 3.4;
    this.still = 0;
  }
  hint(): string {
    return this.used ? '' : 'Open it';
  }
  actions(): Action[] {
    return [{ id: 'open', label: this.goal ? 'Close' : 'Open' }];
  }
  act(id: string, down: boolean): void {
    if (id === 'open' && down) this.toggle();
  }
  state(): Record<string, unknown> {
    return { hinge: this.angle, open: this.goal > 0, hingeMax: this.spec.open };
  }
}
const back = new THREE.Quaternion();

/** The two measured axes describe the visible cover. Undo any initial
 * opening angle on the parent, so closing a partially open billfold still
 * brings both leaves together around their common spine. */
export function poseCover(group: THREE.Group, wallet: { leather: string; camera?: { axes: number[]; opening?: number } }, height: number): number {
  const camera = wallet.camera;
  if (!camera) return 0;
  const right = new THREE.Vector3().fromArray(camera.axes).normalize();
  const up = new THREE.Vector3().fromArray(camera.axes, 3);
  const normal = new THREE.Vector3().crossVectors(right, up).normalize();
  up.crossVectors(normal, right);
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal));
  const opening = camera.opening ?? 0;
  group.rotateY(opening);
  group.position.set(0, -height / 2, 0).applyQuaternion(group.quaternion);
  group.position.y += height / 2;
  return opening;
}
