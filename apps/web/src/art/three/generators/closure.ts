/**
 * OWNER: art. How a perfume bottle opens and sprays, for every bottle: the cap holds on, gives, comes
 * off in the fingers or by a tap, stands beside the bottle and drops back on; with it off (or when
 * there is none) the nozzle sprays while it is held. A bottle to dab from only opens.
 */
import { finial } from './finial';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { eye, ribbon, type Ornament } from './ornament';
import { Mist, SprayBreath } from '../mist';
import type { Action, Grab, StageHost } from '../stage';

/** The way the hole in the nozzle points: to the right of the label, so the mist is seen from the front. */
export const AIM = new THREE.Vector3(Math.sin(1.05), 0.06, Math.cos(1.05)).normalize();

export interface ClosureSpec {
  /** Its own origin is its middle. */
  cap: { group: THREE.Group; r: number; h: number; seat: number } | null;
  /** `at`: the hole's height and how far out it is. */
  pump: { group: THREE.Group; at: number; out: number; aim?: THREE.Vector3; travel: number } | null;
  /** The bottle as the loose cap knows it. */
  walls: [shape: CANNON.Shape, middle: CANNON.Vec3][];
  /** The cap clears the neck here; until then it only slides. */
  clear: number;
  /** How far from the middle it stands when it is off, and may never pass. */
  beside: number;
  reach: number;
  /** Something was sprayed for this long. */
  onSpray(dt: number): void;
}

/** A bottle shown off sprays for an instant: so much thicker that it is seen over the light behind it. */
const SHOWN = 6;

export class Closure {
  /** On (lift 0, or being pulled), away (lifting off by itself), free, or on its way back. */
  cap: 'on' | 'away' | 'free' | 'back' | 'none';
  /** A finger is wider than the nozzle: this is what it presses. */
  readonly press = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 12), new THREE.MeshBasicMaterial());
  private lift = 0;
  private liftV = 0;
  private pulled: number | null = null;
  private carry: THREE.Vector3 | null = null;
  /** Where it sets itself down, beside the bottle. */
  private place: THREE.Vector3 | null = null;
  private way = 0;
  private reversingReturn = false;
  private readonly from = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private readonly used = { cap: false, spray: false };
  private spraying = false;
  private puff = 0;
  private nozzle = 0;
  private nozzleV = 0;
  /** Seconds the mist has hung since the nozzle closed. */
  private clear = 0;
  private readonly mist = new Mist();
  private readonly breath = new SprayBreath();
  private readonly upright = new CANNON.Body({ type: CANNON.Body.STATIC });
  private readonly body = new CANNON.Body({ mass: 0.05, linearDamping: 0.2, angularDamping: 0.6 });
  private readonly p = this.body.position;
  private readonly q = this.body.quaternion as unknown as THREE.Quaternion;
  private readonly h: number;
  private readonly mountX: number;
  private readonly size = new THREE.Vector2();

  constructor(
    private readonly host: StageHost,
    private readonly spec: ClosureSpec,
  ) {
    const { cap, pump } = spec;
    this.cap = cap ? 'on' : 'none';
    this.h = cap?.h ?? 0;
    // On a displaced neck the fit is in bottle coordinates. Centre the
    // loose cap on its own bore so it can turn, land and reseat correctly.
    const shell = cap?.group.getObjectByName('cap');
    this.mountX = shell instanceof THREE.Mesh ? (shell.geometry.userData.mountX ?? 0) : 0;
    if (this.mountX && cap) {
      for (const child of cap.group.children) child.position.x -= this.mountX;
      const neck = spec.walls[1];
      if (neck) neck[1].x = this.mountX;
    }
    host.scene.add(this.mist.points);
    // The bottle stands still; a cap that is off is a thing of its own.
    for (const [shape, middle] of spec.walls) this.upright.addShape(shape, middle);
    host.world.addBody(this.upright);
    if (cap) {
      const radius = Math.max(0.01, cap.r - Math.abs(this.mountX));
      this.body.addShape(new CANNON.Cylinder(radius, radius, cap.h, 20));
      const ornament = (mesh?: THREE.Object3D) => mesh instanceof THREE.Mesh ? mesh.geometry.userData.ornament as Ornament | undefined : undefined;
      const loop = ornament(cap.group.getObjectByName('cap'));
      if (loop?.value === 'legs' || loop?.value === 'daisy' || loop?.value === 'bouquet') {
        cap.group.add(finial(loop, cap.h / 2));
        this.body.addShape(new CANNON.Box(new CANNON.Vec3(loop.width * 0.45, loop.height / 2, loop.width * 0.16)), new CANNON.Vec3(0, (cap.h + loop.height) / 2, 0));
      }
      if (loop?.value === 'loop' || loop?.value === 'eye') {
        cap.group.add(eye(loop, cap.h / 2));
        this.body.addShape(new CANNON.Box(new CANNON.Vec3(loop.width / 2, loop.height / 2, loop.width * 0.07)), new CANNON.Vec3(0, (cap.h + loop.height) / 2, 0));
      }
      const collar = cap.group.parent?.getObjectByName('collar');
      const bow = ornament(collar);
      if (bow?.value === 'socket') {
        // A broad lid can overhang a very narrow stem. The neck must stay inside it.
        const neck = cap.group.parent?.getObjectByName('neck');
        if (neck instanceof THREE.Mesh) {
          const bounds = new THREE.Box3().setFromObject(neck);
          const ratio = Math.min(1, bow.width * 0.94 / (bounds.max.x - bounds.min.x));
          neck.scale.set(ratio, 1, ratio);
        }
      }
      if (bow?.value === 'bow' && collar instanceof THREE.Mesh) {
        const box = new THREE.Box3().setFromObject(collar);
        collar.add(ribbon(bow, (box.max.y + box.min.y) / 2 - bow.height * 0.43, box.max.z + bow.height * 0.24));
      }
    }
    this.body.sleepSpeedLimit = 0.35;
    this.body.sleepTimeLimit = 0.2;
    this.press.name = 'press';
    this.press.layers.set(1);
    if (pump) this.press.position.y = pump.at + 0.018;
    else this.press.visible = false;
    if (cap) {
      // A mark for the tests.
      const crown = new THREE.Object3D();
      crown.name = 'cap-top';
      crown.position.y = cap.h / 2;
      cap.group.add(crown);
    }
  }

  private spot = () => new THREE.Vector3(this.p.x, this.p.y, this.p.z);
  private seatAt = (above: number) => new THREE.Vector3(this.mountX, (this.spec.cap?.seat ?? 0) + this.h / 2 + above, 0);

  private free(): void {
    this.cap = 'free';
    this.used.cap = true;
    this.p.set(this.mountX, this.seatAt(this.lift).y, 0);
    this.q.set(0, 0, 0, 1);
    this.body.velocity.setZero();
    this.body.angularVelocity.setZero();
    this.host.world.addBody(this.body);
    this.body.wakeUp();
    if (this.pulled !== null) this.carry = this.spot();
    this.host.changed();
  }
  private seat(): void {
    this.cap = 'on';
    this.lift = this.liftV = 0;
    this.spec.cap!.group.quaternion.identity();
    this.host.changed();
  }
  private goBack(): void {
    this.cap = 'back';
    this.carry = this.place = null;
    this.way = 0;
    this.reversingReturn = false;
    this.from.p.copy(this.spot());
    this.from.q.copy(this.q);
    this.host.world.removeBody(this.body);
    if (this.host.reduced) this.seat();
    else this.host.changed();
  }
  /** Off by itself, to the right as the player sees it, a little to the front. */
  private takeOff(): void {
    if (!this.host.reduced) {
      this.cap = 'away';
      return this.host.changed();
    }
    this.free();
    const side = this.beside();
    const far = this.spec.beside + 0.02;
    this.p.set(side.x * far, this.h / 2, side.z * far);
    this.body.sleep();
  }
  /** Set down: upright on the floor, and still. Left to the physics, some caps slide for minutes. */
  private stand(): void {
    const { body } = this;
    this.place = this.carry = null;
    this.p.y = this.h / 2;
    const { y, w } = body.quaternion;
    const n = Math.hypot(y, w);
    body.quaternion.set(0, n ? y / n : 0, 0, n ? w / n : 1);
    body.velocity.setZero();
    body.angularVelocity.setZero();
    body.sleep();
  }
  /** Beside the bottle, on the side it was pulled to. */
  private towards(p: CANNON.Vec3): THREE.Vector3 {
    const far = Math.hypot(p.x, p.z);
    const { beside } = this.spec;
    if (far < 0.06) return this.beside().multiplyScalar(beside);
    return new THREE.Vector3((p.x / far) * beside, 0, (p.z / far) * beside);
  }
  private beside(): THREE.Vector3 {
    const { restingAt } = this.host;
    if (typeof restingAt === 'number') {
      // As below, from where the view is on its way to.
      const [s, c] = [Math.sin(-restingAt), Math.cos(-restingAt)];
      return new THREE.Vector3(c + s * 0.45, 0, -s + c * 0.45).normalize();
    }
    const c = this.host.camera.matrixWorld.elements;
    return new THREE.Vector3(c[0]! + c[8]! * 0.45, 0, c[2]! + c[10]! * 0.45).normalize();
  }
  private get open(): boolean {
    return this.cap === 'free' || this.cap === 'none';
  }
  private start(): void {
    if (!this.open || !this.spec.pump) return;
    this.puff = 0.14;
    this.spraying = !this.host.reduced;
    this.used.spray = true;
    this.breath.start();
    this.host.changed();
  }
  private stop(): void {
    this.spraying = false;
    // On the sound's own clock: with the page out of sight no picture comes to end it.
    this.breath.stop(Math.max(0, this.puff));
  }
  /** Let go close to the neck: the magnet takes it. */
  private letGo(): void {
    if (this.place) return;
    this.carry = null;
    // Close as the player sees it: how far in front or behind it hangs is not theirs to judge.
    const gap = this.spot().sub(this.seatAt(0.1));
    const away = this.host.camera.getWorldDirection(new THREE.Vector3());
    if (this.cap === 'free' && gap.addScaledVector(away, -gap.dot(away)).length() < 0.34) this.goBack();
  }
  /** Carries the cap under the finger, in the plane that faces the viewer. */
  private carrying(at: THREE.Vector3): (ray: THREE.Ray) => void {
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.host.camera.getWorldDirection(new THREE.Vector3()), at);
    return (ray) => {
      const p = ray.intersectPlane(plane, new THREE.Vector3());
      if (p) this.carry = p.setY(Math.max(this.h / 2, p.y));
    };
  }

  step(dt: number): void {
    const { spec, body, p: capP } = this;
    if (this.cap === 'on') {
      // A magnet: stiff at first, then it lets go.
      const loose = this.pulled !== null;
      this.liftV += ((loose ? 1400 : 520) * ((this.pulled ?? 0) - this.lift) - (loose ? 60 : 22) * this.liftV) * dt;
      this.lift = Math.max(0, this.lift + this.liftV * dt);
      if (this.lift === 0 && this.liftV < 0) this.liftV *= -0.25;
      // A cancelled lift can already be above clearance on its way down.
      if (this.lift >= spec.clear && this.liftV >= 0) this.free();
    } else if (this.cap === 'away') {
      this.lift += dt * (0.5 + this.lift * 9);
      if (this.lift > spec.clear + 0.18) {
        this.free();
        this.place = this.beside().multiplyScalar(spec.beside);
      }
    } else if (this.cap === 'back') {
      // Retrace the same arc to the detached body's saved pose.
      this.way = Math.min(1, this.way + (this.reversingReturn ? -dt : dt) / 0.5);
      if (this.way <= 0) {
        this.cap = 'free';
        this.body.velocity.setZero();
        this.body.angularVelocity.setZero();
        this.host.world.addBody(this.body);
        this.body.wakeUp();
        this.place = this.beside().multiplyScalar(spec.beside);
        this.host.changed();
      }
      if (this.way >= 1) {
        this.seat();
        this.liftV = 0.5;
      }
    } else if (this.cap === 'free') {
      const { place } = this;
      if (place) {
        // Over the shoulder first, then down.
        const gap = Math.hypot(place.x - capP.x, place.z - capP.z);
        this.carry = new THREE.Vector3(place.x, gap > 0.1 ? Math.max(capP.y, spec.cap!.seat + this.h) : this.h / 2, place.z);
        if (gap < 0.02 && capP.y < this.h / 2 + 0.01) this.stand();
      }
      if (this.carry) {
        const v = this.carry.clone().sub(this.spot()).multiplyScalar(this.place ? 11 : 24).clampLength(0, this.place ? 7 : 40);
        body.velocity.set(v.x, v.y, v.z);
        // It stands up straight in the fingers.
        const t = new THREE.Vector3(0, 1, 0).applyQuaternion(this.q).cross(new THREE.Vector3(0, 1, 0)).multiplyScalar(14);
        body.angularVelocity.set(t.x, 0, t.z);
        body.wakeUp();
      } else {
        // It stays beside the bottle.
        const far = Math.hypot(capP.x, capP.z);
        if (far > spec.reach && body.sleepState !== CANNON.Body.SLEEPING) {
          const v = body.velocity;
          const out = (v.x * capP.x + v.z * capP.z) / far;
          const by = (out > 0 ? out * 1.3 : 0) + 30 * dt;
          v.x -= (capP.x / far) * by;
          v.z -= (capP.z / far) * by;
        }
      }
      this.host.world.step(dt);
    }

    const { pump } = spec;
    if (!pump) return;
    const open = this.open && (this.spraying || this.puff > 0);
    this.nozzleV += (900 * ((open ? pump.travel : 0) - this.nozzle) - 46 * this.nozzleV) * dt;
    this.nozzle = THREE.MathUtils.clamp(this.nozzle + this.nozzleV * dt, 0, pump.travel * 1.1);
    if (open && this.nozzle > pump.travel * 0.6) {
      const out = pump.out + 0.013;
      const aim = pump.aim ?? AIM;
      this.mist.spray(new THREE.Vector3(this.mountX + aim.x * out, pump.at - this.nozzle, aim.z * out), aim, dt, this.host.reduced, typeof this.host.restingAt === 'number' ? SHOWN : 1);
      spec.onSpray(dt);
    }
    if (this.puff > 0) {
      this.puff -= dt;
      if (this.puff <= 0 && !this.spraying) this.breath.stop();
    }
    if (this.mist.points.visible || open) {
      this.mist.step(dt);
      this.clear = open ? 0 : this.clear + dt;
    }
  }

  sync(): void {
    const { cap, pump } = this.spec;
    if (cap) {
      const g = cap.group;
      if (this.cap === 'on' || this.cap === 'away') g.position.copy(this.seatAt(this.lift));
      else if (this.cap === 'free') {
        g.position.copy(this.spot());
        g.quaternion.copy(this.q);
      } else {
        // Up and over, then straight down onto the neck.
        const { way, from } = this;
        const a = Math.min(1, (way * way * (3 - 2 * way)) / 0.72);
        const down = Math.max(0, (way - 0.62) / 0.38);
        g.position.lerpVectors(from.p, this.seatAt(this.spec.clear + 0.08), a);
        g.position.y += Math.sin(a * Math.PI) * 0.25;
        g.quaternion.copy(from.q).slerp(new THREE.Quaternion(), a);
        if (down > 0) g.position.lerp(this.seatAt(0), down * down);
      }
    }
    // Under the cap there is nothing to press, however small the cap is.
    this.press.layers.set(this.open ? 1 : 2);
    if (pump) pump.group.position.y = -this.nozzle;
    const { camera, renderer } = this.host;
    this.mist.setScale((camera.projectionMatrix.elements[5]! * renderer.getDrawingBufferSize(this.size).y) / 2);
  }

  busy(): boolean {
    return (
      this.mist.live > 0 ||
      this.spraying ||
      this.puff > 0 ||
      this.nozzle > 0.0004 ||
      Math.abs(this.nozzleV) > 0.01 ||
      this.cap === 'back' ||
      this.cap === 'away' ||
      (this.cap === 'free' && this.body.sleepState !== CANNON.Body.SLEEPING) ||
      (this.cap === 'on' && (this.lift > 0.0006 || Math.abs(this.liftV) > 0.02))
    );
  }

  grab(hit: THREE.Intersection): Grab | null {
    const { host, spec } = this;
    let part: 'cap' | 'pump' | null = hit.object === this.press ? 'pump' : null;
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
      if (spec.cap && o === spec.cap.group) part = 'cap';
      else if (spec.pump && o === spec.pump.group) part = 'pump';
    }
    if (part === 'cap') {
      if (this.cap === 'on') {
        const along = host.follow((t) => this.seatAt(t), 0, 0, 0.6);
        const pixel = (hit.distance * Math.tan((host.camera.fov * Math.PI) / 360) * 2) / host.renderer.domElement.clientHeight;
        const take = this.carrying(hit.point);
        return {
          move: (ray, dx, dy) => {
            if (this.cap === 'free') return take(ray);
            // Along the bottle best; far enough any other way works too.
            const pull = Math.max(along(dx, dy), (Math.hypot(dx, dy) - 30) * pixel);
            // The first 5 mm fight back.
            this.pulled = pull < 0.05 ? Math.max(0, pull * 0.25) : pull;
          },
          end: (tap) => {
            this.pulled = null;
            if (tap && this.cap === 'on') this.takeOff();
            // Pulled off and let go above the bottle, it goes beside it, not back on.
            else if (this.cap === 'free' && Math.hypot(this.p.x, this.p.z) < spec.beside - 0.04) this.place = this.towards(this.p);
          },
        };
      }
      if (this.cap !== 'free') return {};
      this.place = null;
      return {
        move: this.carrying(this.spot()),
        end: (tap) => {
          if (tap && this.cap === 'free') this.goBack();
          else this.letGo();
        },
      };
    }
    if (part === 'pump' && this.open) {
      this.start();
      return { end: () => this.stop() };
    }
    return null;
  }

  nudge(): void {
    if (this.cap === 'on') this.liftV = 1.6;
    else if (this.cap === 'none' && this.spec.pump) this.nozzleV = 0.5;
  }
  hint(): string {
    if (this.cap !== 'none' && !this.used.cap) return 'Pull the cap';
    return this.spec.pump && !this.used.spray ? 'Press to spray' : '';
  }
  actions(): Action[] {
    const spray: Action[] = this.spec.pump ? [{ id: 'spray', label: 'Spray', hold: true }] : [];
    if (this.cap === 'none') return spray;
    return this.cap === 'on' || (this.cap === 'back' && !this.reversingReturn) ? [{ id: 'cap', label: 'Cap off' }] : [{ id: 'cap', label: 'Cap on' }, ...spray];
  }
  act(id: string, down: boolean): void {
    if (id === 'spray') return down ? this.start() : this.stop();
    if (!down) return;
    if (this.cap === 'on') this.takeOff();
    else if (this.cap === 'away') {
      this.cap = 'on';
      this.liftV = 0;
      this.host.changed();
    } else if (this.cap === 'back') {
      this.reversingReturn = !this.reversingReturn;
      this.host.changed();
    } else if (this.cap === 'free') this.goBack();
  }
  state(): Record<string, unknown> {
    return { cap: this.cap, lift: this.lift, capPosition: this.cap === 'free' ? this.p.toArray() : null, nozzle: this.nozzle, droplets: this.mist.live, clear: this.clear };
  }
  dispose(): void {
    this.host.scene.remove(this.mist.points);
    this.host.world.removeBody(this.upright);
    this.host.world.removeBody(this.body);
    this.mist.dispose();
    this.breath.dispose();
  }
}
