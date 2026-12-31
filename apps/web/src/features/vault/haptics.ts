/**
 * Port of Haptics.swift's vault patterns as `navigator.vibrate` patterns, where the browser has
 * it (Android; iOS Safari doesn't). Durations stand in for intensity: a vibration motor only
 * knows on and off. The Haptics switch lives in localStorage `rip.haptics` (on unless set off).
 */
import { feedbackEnabled } from '../profile/settings';
import { VaultFlags } from './flags';

/** The Haptics switch alone (enabled() also requires the Vibration API). */
function hapticsSwitchOn(): boolean {
  return feedbackEnabled('rip.haptics');
}

function enabled(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  return feedbackEnabled('rip.haptics');
}

/**
 * iOS Safari has no Vibration API, but toggling a native switch control taps the Taptic Engine
 * (iOS 18+). One hidden switch, clicked through its label: one light tap per call, so a pattern
 * becomes a tap per pulse. Behind VaultFlags.iosSwitchHaptics until felt on a device.
 */
let switchLabel: HTMLLabelElement | null | undefined;
function iosTap(): boolean {
  if (!VaultFlags.iosSwitchHaptics || typeof document === 'undefined') return false;
  if (switchLabel === undefined) {
    const probe = document.createElement('input');
    probe.type = 'checkbox';
    // Only WebKit knows the switch attribute; elsewhere this is a plain checkbox (no tap).
    if (!('switch' in probe)) {
      switchLabel = null;
      return false;
    }
    probe.setAttribute('switch', '');
    switchLabel = document.createElement('label');
    switchLabel.setAttribute('aria-hidden', 'true');
    switchLabel.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    switchLabel.appendChild(probe);
    document.body.appendChild(switchLabel);
  }
  if (!switchLabel) return false;
  try {
    switchLabel.click();
  } catch {
    return false;
  }
  return true;
}

function vibrate(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate !== 'function') {
    // No Vibration API (iOS Safari): one tap per pulse, if the switch trick is on.
    if (!hapticsSwitchOn()) return;
    const pulses = typeof pattern === 'number' ? [pattern] : pattern;
    let at = 0;
    pulses.forEach((ms, i) => {
      if (i % 2 === 0 && ms > 0) {
        if (at === 0) iosTap();
        else setTimeout(iosTap, at);
      }
      at += ms;
    });
    return;
  }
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

/**
 * First Light: the pull, in the hand: a shape of its own for every rarity, so it could be told with your eyes
 * shut. A knock; a knock and its echo; three steps up; one long weight; and for a legendary a
 * swell with a trail of gold after it.
 */
const REVEALS: readonly (readonly [number, number])[][] = [
  [[0, 22]],
  [[0, 24], [0.13, 12]],
  [[0, 14], [0.09, 22], [0.19, 34]],
  [[0, 90], [0.2, 26], [0.34, 12]],
  [[0, 240], [0.34, 30], ...Array.from({ length: 9 }, (_, i) => [0.48 + i * 0.085, 9] as const)],
];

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
    if (VaultFlags.firstLight) return vibrate(pulses(REVEALS[Math.min(Math.max(rank, 0), 4)]!.map((e) => [...e])));
    const events: [number, number][] = [[0, 40]];
    if (rank >= 2) {
      const sparkles = 2 + rank * 2;
      for (let i = 0; i < sparkles; i++) events.push([0.2 + i * 0.075, 8]);
    }
    vibrate(pulses(events));
  },
  /** First Light: a pair of the vault's bolts thrown on. Each pair lands heavier. */
  boltsOn: (pair: number) => vibrate(pulses([[0, 10 + 5 * pair], [0.05, 8]])),
  /** An epic: the bolts beat, lub-dub. */
  heartbeat: () => vibrate(pulses([[0, 34], [0.12, 20]])),
  /** First Light: a part of the pull comes into the light. Barely there. */
  lightCatch: (quarter: number) => vibrate(4 + 2 * quarter),
  /** The legendary second vault: it stands up, its dial ratchets, a bolt draws back, it opens. */
  innerAppear: () => vibrate(pulses([[0, 30], [0.12, 18]])),
  innerDial: () => vibrate(pulses(Array.from({ length: 8 }, (_, i) => [0.85 * (0.5 - 0.5 * Math.cos((Math.PI * i) / 7)), 6] as [number, number]))),
  innerBolt: (i: number) => vibrate(pulses([[0, 10], [0.13, 22 + 4 * i]])),
  innerOpen: () => vibrate(pulses([[0, 40], [0.25, 12], [0.4, 10], [0.55, 8]])),
  /** A bottle set down in the collection. */
  keep: () => vibrate(pulses([[0, 30], [0.06, 10]])),
  /** The value counting up: a run of ticks that slows as the number lands. */
  countUp: (duration: number) => {
    const ticks = Math.max(6, Math.floor(duration * 16));
    vibrate(pulses(Array.from({ length: ticks }, (_, i) => [duration * (1 - (1 - i / (ticks - 1)) ** 2.2) * 0.96, 6] as [number, number])));
  },
};
