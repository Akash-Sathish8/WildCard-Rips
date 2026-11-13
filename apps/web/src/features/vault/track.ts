/**
 * Animated values on one timeline, combined the way SwiftUI combines animations: a change made
 * with an animation adds (new target - old target) × curve(elapsed) on top of whatever is still
 * running; a change made without one (a snap) is a cut. Sampling is a pure function of time, so
 * any moment can be drawn (or frozen) without playing up to it.
 */
import type { Curve } from './curves';

interface Change {
  at: number;
  /** null = a cut to `value`. */
  curve: Curve | null;
  value: number;
  /** Target before this change (filled in when built). */
  delta: number;
}

export class Track {
  private changes: Change[] = [];
  private target: number;

  constructor(private readonly initial: number) {
    this.target = initial;
  }

  /** The value the last change aimed for. */
  get goal(): number {
    return this.target;
  }

  set(at: number, value: number, curve: Curve | null = null): void {
    this.changes.push({ at, curve, value, delta: value - this.target });
    this.target = value;
  }

  /** True when the last change is an animated one made at `at`. */
  animatedAt(at: number): boolean {
    const last = this.changes[this.changes.length - 1];
    return last !== undefined && last.at === at && last.curve !== null;
  }

  /**
   * A view's input changed by several withAnimation blocks in the same update (one view taking
   * values from several states): SwiftUI sees the view's animatable data change once, animated
   * by the last of those transactions. So an animated change at the same moment as the last one
   * replaces it, from the same starting target.
   */
  setMerged(at: number, value: number, curve: Curve): void {
    if (this.animatedAt(at)) {
      const last = this.changes.pop()!;
      this.target = last.value - last.delta;
    }
    this.set(at, value, curve);
  }

  value(t: number): number {
    let base = this.initial;
    let sum = 0;
    // Index of the last cut at or before t: everything before it is gone.
    let from = 0;
    for (let i = 0; i < this.changes.length; i++) {
      const c = this.changes[i]!;
      if (c.at > t) break;
      if (c.curve === null) from = i;
    }
    for (let i = from; i < this.changes.length; i++) {
      const c = this.changes[i]!;
      if (c.at > t) break;
      if (c.curve === null) {
        base = c.value;
        sum = 0;
        continue;
      }
      sum += c.delta * (c.curve.at(t - c.at) - 1);
      base = c.value;
    }
    return base + sum;
  }
}
