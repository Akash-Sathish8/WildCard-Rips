/**
 * OWNER: art. The liquid's surface as a damped pendulum.
 *
 * The surface wants to stay level with the world, so when the glass leans by `lean` radians the
 * surface's angle *relative to the glass* wants to be `-lean`. It doesn't get there at once: it
 * swings past and settles, like juice in a bottle. Sudden moves of the bottle itself (the reveal
 * bringing it forward, the exit flinging it) kick it sideways.
 *
 * Integrated with a fixed small step so it behaves the same at 60 Hz and 120 Hz, and is a pure
 * function of its inputs (tests and frozen frames rely on that).
 */

export interface SloshState {
  /** Surface angle relative to the glass, radians. */
  angle: number;
  /** Its angular velocity, rad/s. */
  velocity: number;
}

export interface SloshParams {
  /** Natural frequency, Hz. Juice in a 100 ml bottle swings at about 2–3 Hz. */
  frequency: number;
  /** Damping ratio: < 1 overshoots. */
  damping: number;
  /** The surface never tips past this, radians (it would spill out of the picture). */
  limit: number;
}

export const DEFAULT_SLOSH: SloshParams = { frequency: 2.4, damping: 0.18, limit: 0.5 };

const STEP = 1 / 240;

/**
 * Advances the surface by `dt` seconds. `lean` is the glass's lean (radians, + = clockwise), and
 * `kick` an impulse (rad/s) added once at the start, from the bottle's own sudden motion.
 */
export function stepSlosh(s: SloshState, dt: number, lean: number, kick = 0, p: SloshParams = DEFAULT_SLOSH): SloshState {
  const w = 2 * Math.PI * p.frequency;
  let angle = s.angle;
  let velocity = s.velocity + kick;
  let left = Math.max(0, Math.min(dt, 0.25));
  const target = -lean;
  while (left > 1e-9) {
    const h = Math.min(STEP, left);
    // Semi-implicit Euler: stable for this stiffness at this step.
    const accel = -w * w * (angle - target) - 2 * p.damping * w * velocity;
    velocity += accel * h;
    angle += velocity * h;
    if (angle > p.limit) {
      angle = p.limit;
      velocity = Math.min(0, velocity) * 0.4;
    } else if (angle < -p.limit) {
      angle = -p.limit;
      velocity = Math.max(0, velocity) * 0.4;
    }
    left -= h;
  }
  return { angle, velocity };
}

/** At rest: level with the world under a still glass. */
export const SLOSH_REST: SloshState = { angle: 0, velocity: 0 };

/**
 * The surface `t` seconds after a single kick from rest, with the glass held still. Lets the
 * vault's timeline (sampled at any moment, frozen or not) draw the reveal's slosh without
 * stepping through every frame before it.
 */
export function sloshAfterKick(t: number, kick: number, p: SloshParams = DEFAULT_SLOSH): number {
  if (t <= 0) return 0;
  const w = 2 * Math.PI * p.frequency;
  const z = Math.min(p.damping, 0.999);
  const wd = w * Math.sqrt(1 - z * z);
  // Underdamped impulse response, x(0) = 0, x'(0) = kick.
  const x = (kick / wd) * Math.exp(-z * w * t) * Math.sin(wd * t);
  return Math.max(-p.limit, Math.min(p.limit, x));
}
