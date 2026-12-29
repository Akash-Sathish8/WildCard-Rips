import * as THREE from 'three';
import type { Grab, StageHost } from '../../stage';
const clamp = (t: number) => THREE.MathUtils.clamp(t, 0, 1);
const ease = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);

/** A damped slide with detents. Finger travel and velocity are both in fractions of the stroke. */
export class Slide {
  position = 0;
  goal = 0;
  speed = 0;
  held = false;
  settle(goal: number, reduced: boolean) {
    this.goal = clamp(goal);
    if (reduced) {
      this.position = this.goal;
      this.speed = 0;
    }
  }
  step(dt: number, long = false) {
    if (!this.busy())
      return;
    const spring = this.held ? 1700 : long ? 48 : 172;
    this.speed += (spring * (this.goal - this.position) - (this.held ? 75 : long ? 13 : 23) * this.speed) * dt;
    this.position = clamp(this.position + this.speed * dt);
    if (Math.abs(this.goal - this.position) < 0.0005 && Math.abs(this.speed) < 0.01) {
      this.position = this.goal;
      this.speed = 0;
    }
  }
  busy() {
    return this.held || this.position !== this.goal || this.speed !== 0;
  }
}

export interface Travel {
  seat: number;
  height: number;
  clear: number;
  beside: number;
  bottom: boolean;
  screw: boolean;
  wand: number;
  extension: number;
  press: number;
  exposed: boolean;
}

/** Pull straight until the applicator clears the mouth. Only then can it pass beside the body. */
export function pose(t: number, s: Travel) {
  const turn = s.screw ? ease(t, 0, 0.23) : 0;
  const lift = s.screw ? 0.09 * turn + 0.91 * ease(t, 0.23, 0.57) : ease(t, 0, 0.5);
  const side = ease(t, 0.57, 0.82);
  const down = ease(t, 0.82, 1);
  const rest = s.bottom ? 0 : s.wand ? s.wand + 0.08 * s.height - s.seat : -s.seat;
  return {
    x: s.beside * side,
    y: s.clear * (lift - down) + rest * down,
    turn: turn * 2 * Math.PI,
  };
}

export function motion(host: StageHost, s: Travel, cap: THREE.Group, barrel: THREE.Group, tip: THREE.Group) {
  const slide = new Slide();
  const twist = new Slide();
  const press = new Slide();
  let release = false;
  let used = false;
  let closing = false;
  const sync = () => {
    const p = pose(slide.position, s);
    cap.position.set(p.x, s.bottom ? 0 : p.y, 0);
    barrel.position.y = tip.position.y = s.bottom ? p.y : 0;
    if (s.exposed)
      cap.position.y = -press.position * s.press;
    else if (s.press)
      tip.position.y += press.position * s.press * (s.bottom ? 1 : -1);
    cap.rotation.y = s.bottom ? -p.turn : p.turn;
    if (s.extension) {
      barrel.rotation.y = twist.position * Math.PI * 2;
      tip.position.y = twist.position * s.extension;
    }
  };

  function set(which: Slide, t: number) {
    used = true;
    if (which === slide) {
      closing = t === 0 && twist.position > 0 && !host.reduced;
      if (t < 1)
        twist.settle(0, host.reduced);
      if (closing)
        return;
    }
    which.settle(t, host.reduced);
    host.changed();
  }
  const grab = (hit: THREE.Intersection): Grab | null => {
    const onCap = !!cap.getObjectById(hit.object.id);
    if (s.press && (s.exposed ? onCap : slide.position === 1 && tip.getObjectById(hit.object.id))) {
      used = true;
      press.settle(1, host.reduced);
      return {
        end(tap) {
          release = tap && !host.reduced;
          if (!release)
            press.settle(0, host.reduced);
          host.changed();
        },
      };
    }
    if (!onCap && (!s.extension || slide.position !== 1 || slide.goal !== 1 || closing)) return null;
    const which = onCap ? slide : twist;
    const start = which.position;
    // Follow the extraction axis. Projecting the entire path would let the
    // falling part of the arc steal the drag as it passes the finger again.
    const follow = host.follow(t => new THREE.Vector3(0, s.seat + (s.bottom ? -1 : 1) * t * Math.max(s.clear, .32 * s.height), 0), start, 0, 1);
    let waiting = false;
    return {
      move(_ray, dx, dy) {
        if (Math.hypot(dx, dy) < 4 && !which.held)
          return;
        which.held = true;
        if (onCap && twist.position) {
          waiting = true;
          twist.settle(0, host.reduced);
          return;
        }
        waiting = false;
        const rotary = !onCap || (s.screw && Math.abs(dx) > Math.abs(dy) * 1.5 && start < .25);
        const t = rotary ? start + dx / 140 : follow(dx, dy);
        set(which, t);
      },
      end(tap) {
        const moved = which.held;
        which.held = false;
        if (tap || waiting)
          set(which, start < .5 ? 1 : 0);
        else if (moved)
          set(which, which.goal + which.speed * .045 > (start < .5 ? .18 : .82) ? 1 : 0);
      },
    };
  };
  return {
    grab, sync,
    step(dt: number) {
      press.step(dt);
      if (release && press.position > .92) {
        release = false;
        press.settle(0, false);
      }
      twist.step(dt);
      if (closing && twist.position === 0)
        set(slide, 0);
      slide.step(dt, true);
    },
    busy: () => closing || press.busy() || slide.busy() || twist.busy(),
    room() {
      const width = (s.beside * 2.1) / (s.height * .5);
      const lift = slide.busy() ? 1 - ease(slide.position, .79, 1) * slide.goal - (1 - ease(slide.position, 0, .24)) * (1 - slide.goal) : 0;
      return 1 / Math.max(1, width * ease(slide.position, .42, .71), 1 + 1.95 * lift * s.clear / s.height);
    },
    middle: () => cap.position.x / 2,
    hint: () => s.press && (s.exposed || slide.position === 1) ? 'Press pump' : s.extension && slide.position === 1 && !twist.goal ? 'Twist base' : used ? '' : s.screw ? 'Unscrew cap' : 'Pull cap',
    nudge() {
      if (!used && !host.reduced) (s.exposed ? press : slide).speed = 1.8;
    },
    actions: () => [],
    act() { },
    state: () => ({ open: slide.position, twist: twist.position, press: press.position }),
  };
}
