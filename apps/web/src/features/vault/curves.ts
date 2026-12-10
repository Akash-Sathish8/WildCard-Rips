/**
 * SwiftUI's animation curves, as functions of elapsed time. The vault draws every frame from one
 * clock, so each animation is a curve sampled at (now - start), never a running tween.
 */

/** Progress of an animation `elapsed` seconds after it started: 0 at the start, 1 when done (springs overshoot). */
export interface Curve {
  at(elapsed: number): number;
  /** Seconds until it rests at 1 (Infinity for one that repeats). */
  readonly duration: number;
}

/** A unit cubic Bézier, solved like WebKit's UnitBezier (Newton, then bisection). */
export function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const solve = (x: number) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-7) return t;
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (lo < hi) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-7) return t;
      if (x > v) lo = t;
      else hi = t;
      t = (hi - lo) / 2 + lo;
      if (hi - lo < 1e-7) break;
    }
    return t;
  };
  return (x) => (x <= 0 ? 0 : x >= 1 ? 1 : sy(solve(x)));
}

/** `.timingCurve(x1, y1, x2, y2, duration:)`, `.easeOut` and friends. */
export function timing(x1: number, y1: number, x2: number, y2: number, duration: number): Curve {
  const f = bezier(x1, y1, x2, y2);
  return { duration, at: (e) => (duration <= 0 ? 1 : f(Math.min(1, Math.max(0, e / duration)))) };
}

export const easeOut = (d: number) => timing(0, 0, 0.58, 1, d);
export const easeIn = (d: number) => timing(0.42, 0, 1, 1, d);
export const easeInOut = (d: number) => timing(0.42, 0, 0.58, 1, d);
export const linear = (d: number): Curve => ({ duration: d, at: (e) => (d <= 0 ? 1 : Math.min(1, Math.max(0, e / d))) });
/** The app's strong ease-out (Motion.enter / press, and the vault's arrivals). */
export const quint = (d: number) => timing(0.23, 1, 0.32, 1, d);

/**
 * A damped spring's displacement from its target `t` seconds in, starting `x0` away with
 * velocity `v0` (SwiftUI `Spring(response:dampingRatio:)`: stiffness (2π/response)², mass 1).
 */
export function springState(response: number, damping: number, x0: number, v0: number, t: number): { x: number; v: number } {
  const w0 = (2 * Math.PI) / response;
  if (damping < 1) {
    const wd = w0 * Math.sqrt(1 - damping * damping);
    const decay = Math.exp(-damping * w0 * t);
    const a = x0;
    const b = (v0 + damping * w0 * x0) / wd;
    const c = Math.cos(wd * t);
    const s = Math.sin(wd * t);
    const x = decay * (a * c + b * s);
    const v = decay * ((-a * wd + b * -damping * w0) * s + (b * wd - a * damping * w0) * c);
    return { x, v };
  }
  // Critically damped.
  const decay = Math.exp(-w0 * t);
  const b = v0 + w0 * x0;
  const x = decay * (x0 + b * t);
  const v = decay * (b - w0 * (x0 + b * t));
  return { x, v };
}

/** `.spring(response:dampingFraction:)`: 0 → 1 from rest. */
export function spring(response: number, damping: number): Curve {
  // Settled once it's within a hair of the target.
  const settle = (-Math.log(0.0005) / (Math.min(damping, 1) * ((2 * Math.PI) / response))) + 0.05;
  return { duration: settle, at: (e) => (e <= 0 ? 0 : e >= settle ? 1 : 1 - springState(response, damping, 1, 0, e).x) };
}

/**
 * `.spring(response:dampingFraction:)` 0 → 1 already moving: `v0` is its speed at the start, in
 * the whole distance per second (a finger letting go at 900 px/s with 300 px left is 3). Its
 * duration runs until it has settled, scanned rather than estimated, since a fast start settles later.
 */
export function springWith(response: number, damping: number, v0: number): Curve {
  let settle = 0.05;
  for (let t = 0.05; t < 3; t += 1 / 120) {
    const s = springState(response, damping, 1, -v0, t);
    settle = t;
    if (Math.abs(s.x) < 0.0005 && Math.abs(s.v) < 0.01) break;
  }
  return { duration: settle, at: (e) => (e <= 0 ? 0 : e >= settle ? 1 : 1 - springState(response, damping, 1, -v0, e).x) };
}

/** `Spring(duration:bounce:)` presets. */
export const SPRING_BOUNCY = { response: 0.5, damping: 0.7 };
export const SPRING_SNAPPY = { response: 0.5, damping: 0.85 };

/** `.delay(_:)`. */
export function delay(c: Curve, by: number): Curve {
  return { duration: c.duration + by, at: (e) => c.at(e - by) };
}

/** `.repeatForever(autoreverses: true)`. */
export function repeatForever(c: Curve): Curve {
  const d = c.duration;
  return {
    duration: Infinity,
    at: (e) => {
      if (e <= 0) return 0;
      const n = Math.floor(e / d);
      const k = c.at(e - n * d);
      return n % 2 === 0 ? k : 1 - k;
    },
  };
}

// Motion.swift
export const Motion = {
  standard: () => spring(0.4, 1),
  snappy: () => spring(0.28, 1),
  momentum: () => spring(0.42, 0.78),
  sheet: () => spring(0.36, 0.86),
  enter: () => quint(0.32),
  fade: () => easeOut(0.2),
};

/**
 * A keyframe track (SwiftUI `KeyframeTimeline`): cubic keyframes ease in and out, spring
 * keyframes carry the velocity in, linear ones are straight.
 */
export type Keyframe =
  | { kind: 'cubic'; to: number; duration: number }
  | { kind: 'linear'; to: number; duration: number }
  | { kind: 'spring'; to: number; duration: number; response: number; damping: number };

export function keyframes(initial: number, frames: Keyframe[], t: number): number {
  let value = initial;
  let velocity = 0;
  let start = 0;
  for (const f of frames) {
    const local = t - start;
    if (f.kind === 'spring') {
      if (local < f.duration) return f.to + springState(f.response, f.damping, value - f.to, velocity, Math.max(0, local)).x;
      const s = springState(f.response, f.damping, value - f.to, velocity, f.duration);
      value = f.to + s.x;
      velocity = s.v;
    } else {
      if (local < f.duration) {
        const k = Math.max(0, local / f.duration);
        const e = f.kind === 'linear' ? k : k * k * (3 - 2 * k);
        return value + (f.to - value) * e;
      }
      value = f.to;
      velocity = 0;
    }
    start += f.duration;
  }
  return value;
}
