/**
 * Port of Haptics.swift's vault patterns as `navigator.vibrate` patterns, where the browser has
 * it (Android; iOS Safari doesn't). Durations stand in for intensity: a vibration motor only
 * knows on and off. The Haptics switch lives in localStorage `rip.haptics` (on unless set off).
 */

function enabled(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  try {
    const v = localStorage.getItem('rip.haptics');
    return v === null || !['0', 'off', 'false'].includes(v);
  } catch {
    return true;
  }
}

function vibrate(pattern: number | number[]) {
  if (!enabled()) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* not allowed without a gesture, or unsupported */
  }
}

/** Turns a list of (time s, length ms) pulses into a vibrate pattern. */
function pulses(events: [number, number][]): number[] {
  const out: number[] = [];
  let cursor = 0;
  for (const [at, len] of events.sort((a, b) => a[0] - b[0])) {
    const start = Math.round(at * 1000);
    const gap = Math.max(0, start - cursor);
    if (out.length === 0) {
      if (gap > 0) out.push(0, gap);
    } else {
      out.push(gap);
    }
    out.push(len);
    cursor = start + len;
  }
  return out;
}

export const Haptics = {
  tap: () => vibrate(8),
  success: () => vibrate([12, 60, 18]),
  error: () => vibrate([20, 50, 20, 50, 30]),
  /** A mine clamping onto the door: a sharp bite, then the weight of it landing. */
  mineSet: () => vibrate(pulses([[0, 18], [0.035, 14]])),
  /** One blink of the arming lights. Firmer as the countdown speeds up. */
  armTick: (progress: number) => vibrate(Math.round(5 + 10 * Math.min(Math.max(progress, 0), 1))),
  /** The held breath before the blast: a hum that climbs, then cuts out. */
  charge: (duration: number) => vibrate(Math.round(duration * 1000)),
  /** The mines going off in a chain: a crack per mine, then a long rumble that dies away. */
  detonate: (count: number, stagger: number) =>
    vibrate(pulses([...Array.from({ length: count }, (_, i) => [i * stagger, 25] as [number, number]), [0.2, 400], [0.65, 250]])),
  /** The vault's light climbing a tier. Each step lands harder than the last. */
  tierStep: (step: number) => vibrate(Math.round(14 + 6 * (Math.min(Math.max(step, 1), 4) - 1))),
  /** The light finding the bottle; on a hit, a trail of lighter beats after it. */
  reveal: (rank: number) => {
    const events: [number, number][] = [[0, 40]];
    if (rank >= 2) {
      const sparkles = 2 + rank * 2;
      for (let i = 0; i < sparkles; i++) events.push([0.2 + i * 0.075, 8]);
    }
    vibrate(pulses(events));
  },
  /** A bottle set down in the collection. */
  keep: () => vibrate(pulses([[0, 30], [0.06, 10]])),
  /** The value counting up: a run of ticks that slows as the number lands. */
  countUp: (duration: number) => {
    const ticks = Math.max(6, Math.floor(duration * 16));
    vibrate(pulses(Array.from({ length: ticks }, (_, i) => [duration * (1 - (1 - i / (ticks - 1)) ** 2.2) * 0.96, 6] as [number, number])));
  },
};
