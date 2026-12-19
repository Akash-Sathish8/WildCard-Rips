/**
 * The vault opening's sequence (VaultOpening.swift `play()`, `playReduced()`, `skip()`,
 * `standDown()`), written out as a timeline instead of run as a task: every beat is stamped
 * with its time, every animation is a curve from that time. Built again whenever something
 * outside it changes (the pull lands, a tap skips, the purchase fails, the bottle leaves);
 * nothing before that moment changes, so the picture never jumps.
 */
import {
  Motion,
  delay,
  easeIn,
  easeInOut,
  easeOut,
  quint,
  repeatForever,
  spring,
  timing,
  type Curve,
} from './curves';
import { glowFor, holdFor, kitGlow, spillFor, vaultLight, type RGB, type StageLight } from './metrics';
import { Track } from './track';

/** One beat of the opening, as the hand and the ear get it (VaultBeat.swift). */
export type VaultBeat =
  | { kind: 'prepare' }
  | { kind: 'mine'; index: number }
  | { kind: 'tick'; progress: number }
  | { kind: 'countdown'; duration: number }
  | { kind: 'hold'; duration: number }
  | { kind: 'blast'; count: number; stagger: number }
  | { kind: 'tier'; step: number }
  | { kind: 'reveal'; rank: number }
  /** The legendary second vault: it stands in the smoke, unlocks, its bolts retract, it opens. */
  | { kind: 'inner'; step: 'appear' | 'unlock' | 'bolt' | 'open'; index?: number }
  | { kind: 'hush' };

export type VaultExit = 'toBalance' | 'toVault';

export interface VaultInputs {
  /** The pull's rank (0 common … 4 legendary); null while the purchase is in flight. */
  rank: number | null;
  /** When the pull landed on this timeline. With a rank and no time, it's in from the start. */
  pullAt: number | null;
  reduced: boolean;
  /** "Rip another": the build-up plays quicker. */
  quick: boolean;
  /** Scales every beat; below 1 plays faster. */
  pace: number;
  skipAt: number | null;
  failAt: number | null;
  exit: { kind: VaultExit; at: number } | null;
  /** While the pull is still out, how far ahead to write the held countdown. */
  horizon?: number;
  /** Legendary pulls open a second, inner vault before the reveal (VaultFlags.secondVault). Off when absent. */
  secondVault?: boolean;
  /** Epic and legendary light the door's seams during the held breath (VaultFlags.tell). Off when absent. */
  tell?: boolean;
  /** The stage's light: the kit's (default), or a For Her pack's. */
  light?: StageLight;
}

/**
 * Time between blinks as the charges count down. 12/13 (luxury, Akash): quicker, about 4 s to a
 * common. 12/14 (user feedback): that blew the door before anyone felt it coming, so the
 * countdown and the held breath are about 0.8 s longer again.
 */
const BLINK_GAPS = [0.3, 0.26, 0.22, 0.19, 0.16, 0.135, 0.11, 0.09, 0.075, 0.06];
/**
 * Time the light holds on each tier before it climbs to the next. Each holds longer than the
 * last, so the climb slows as it gets rarer (12/14: the colours went by too fast to read).
 */
const CLIMB_GAPS = [0.32, 0.38, 0.44, 0.52];
/** How long the light takes to change to the next tier's colour. */
const TINT_IN = 0.2;
/** The held breath before the blast (the charge sound is 0.46 s). */
const HOLD = 0.45;
export const CHAIN_STAGGER = 0.06;

/** A value that changes in steps: the last one set at or before t. */
export class Discrete<T> {
  private steps: { at: number; value: T }[] = [];
  constructor(private readonly initial: T) {}
  set(at: number, value: T): void {
    this.steps.push({ at, value });
  }
  value(t: number): T {
    let v = this.initial;
    for (const s of this.steps) {
      if (s.at > t) break;
      v = s.value;
    }
    return v;
  }
}

const NUMBERS = {
  shown: 0,
  throw0: 0,
  throw1: 0,
  throw2: 0,
  arc0: 0,
  arc1: 0,
  arc2: 0,
  /** `lit` as a number: the hub's glow follows it. */
  lit: 0,
  led0: 0,
  led1: 0,
  led2: 0,
  hot: 0,
  charge: 0,
  /** 1 while the mines are on the door (minesGone = false). */
  mines: 1,
  heat: 0,
  dim: 0,
  ambient: 1,
  push: 1,
  rattle: 0,
  screenFlash: 0,
  ring: 0,
  doorFlight: 0,
  doorOpacity: 1,
  hinges: 0,
  scorch: 0,
  smoke: 0,
  light: 0,
  surge: 0,
  /**
   * What VaultGlow and VaultSmoke are given: light × (1 + 0.55 surge), animated as SwiftUI does
   * it. The views get the product of the *targets* and animate that one number (multiplying the
   * two animated values instead dims the reveal's flare, the surge landing on a light still
   * rising); and when light and surge change in separate withAnimation blocks of one update (the
   * reveal), the view's change runs on the last block's curve. VaultSmoke's `smoke` goes with it
   * (see syncViews).
   */
  air: 0,
  wash: 0,
  tintR: 0,
  tintG: 0,
  tintB: 0,
  silhouette: 0,
  revealed: 0,
  forward: 0,
  glint: 0,
  bob: 0,
  finished: 0,
  /** The bottle leaving: 0 = here, 1 = gone. */
  exit: 0,
  /** The tell: the door's seams lit in the pull's tier colour (0…1). */
  tell: 0,
  /** The legendary second vault: there (0…1), its dial's spin (0…1), bolts drawn (0…4), the
   * seam of light (0…1), swung open on its hinge (0…1). */
  inner: 0,
  innerDial: 0,
  innerBolts: 0,
  innerSeam: 0,
  innerSwing: 0,
} as const;

export type TrackName = keyof typeof NUMBERS;

export interface VaultTimeline {
  tracks: Record<TrackName, Track>;
  /** When each mine clamped on (sparks, the bite, the door's kick). */
  hits: Discrete<(number | null)[]>;
  detonatedAt: Discrete<number | null>;
  exploding: Discrete<boolean>;
  ringOn: Discrete<boolean>;
  atmosphere: Discrete<boolean>;
  particles: Discrete<boolean>;
  pings: Discrete<{ at: number; color: RGB }[]>;
  revealAt: Discrete<number | null>;
  /** When each mine bit onto its knob. */
  bites: (number | null)[];
  /** When `lit` stepped up (the dial's index pops). */
  litAt: Discrete<number | null>;
  shakeAt: number | null;
  labelAt: number | null;
  finishedAt: number | null;
  exitKind: VaultExit | null;
  beats: { at: number; beat: VaultBeat }[];
}

class Stop extends Error {}

/** Every moment a mine landed, so the door's kick can find the last one. */
export function lastHit(hits: (number | null)[], t: number): number | null {
  let last: number | null = null;
  for (const h of hits) if (h !== null && h <= t && (last === null || h > last)) last = h;
  return last;
}

export function buildTimeline(input: VaultInputs): VaultTimeline {
  const tracks = Object.fromEntries(Object.entries(NUMBERS).map(([k, v]) => [k, new Track(v)])) as Record<TrackName, Track>;
  const white = vaultLight(0);
  tracks.tintR.set(0, white[0]);
  tracks.tintG.set(0, white[1]);
  tracks.tintB.set(0, white[2]);
  if (input.reduced) tracks.forward.set(0, 1);

  const tl: VaultTimeline = {
    tracks,
    hits: new Discrete<(number | null)[]>([null, null, null]),
    detonatedAt: new Discrete<number | null>(null),
    exploding: new Discrete(false),
    ringOn: new Discrete(false),
    atmosphere: new Discrete(false),
    particles: new Discrete(false),
    pings: new Discrete<{ at: number; color: RGB }[]>([]),
    revealAt: new Discrete<number | null>(null),
    litAt: new Discrete<number | null>(null),
    bites: [null, null, null],
    shakeAt: null,
    labelAt: null,
    finishedAt: null,
    exitKind: null,
    beats: [],
  };

  const pace = input.pace;
  const cancelAt = Math.min(input.skipAt ?? Infinity, input.failAt ?? Infinity);
  let now = 0;
  const T = (s: number) => s * pace;
  const pause = (s: number) => {
    if (now + T(s) > cancelAt) {
      now = cancelAt;
      throw new Stop();
    }
    now += T(s);
  };
  /**
   * After light, surge or smoke changes: what the glow and the smoke views are given. Each view
   * animates all of its inputs together, on the curve of the last withAnimation that touched
   * them in this update.
   */
  const syncViews = (curve: Curve | null) => {
    const air = tracks.light.goal * (1 + 0.55 * tracks.surge.goal);
    if (curve === null) {
      if (air !== tracks.air.goal) tracks.air.set(now, air);
      return;
    }
    if (air !== tracks.air.goal || tracks.air.animatedAt(now)) tracks.air.setMerged(now, air, curve);
    if (tracks.smoke.animatedAt(now)) tracks.smoke.setMerged(now, tracks.smoke.goal, curve);
  };
  const viewInput = (name: string) => name === 'light' || name === 'surge' || name === 'smoke';
  const set = (name: TrackName, v: number) => {
    tracks[name].set(now, v);
    if (viewInput(name)) syncViews(null);
  };
  const anim = (curve: Curve, changes: Partial<Record<TrackName, number>>) => {
    for (const [k, v] of Object.entries(changes)) tracks[k as TrackName].set(now, v, curve);
    if (Object.keys(changes).some(viewInput)) syncViews(curve);
  };
  const tint = (curve: Curve | null, c: RGB) => {
    tracks.tintR.set(now, c[0], curve);
    tracks.tintG.set(now, c[1], curve);
    tracks.tintB.set(now, c[2], curve);
  };
  const beat = (b: VaultBeat) => tl.beats.push({ at: now, beat: b });
  const hits: (number | null)[] = [null, null, null];
  const pings: { at: number; color: RGB }[] = [];
  const setLed = (on: boolean, solo: number | null = null) => {
    for (let i = 0; i < 3; i++) set(`led${i}` as TrackName, on || solo === i ? 1 : 0);
  };
  const setLit = (n: number, curve: Curve | null) => {
    for (let i = 0; i < 3; i++) tracks[`arc${i}` as TrackName].set(now, n > i ? 1 : 0, curve);
    tracks.lit.set(now, n, curve);
    if (n > 0) tl.litAt.set(now, now);
  };
  const rank = input.rank ?? 0;

  /** Holds the countdown at its fastest until the pull is in. */
  const awaitPull = () => {
    const [on, off] = input.reduced ? [0.12, 0.34] : [0.04, 0.06];
    // Frozen (no time given): the pull is in by now.
    const landed = input.rank === null ? (input.horizon ?? 30) : (input.pullAt ?? -Infinity);
    for (let guard = 0; guard < 100_000 && now < landed; guard++) {
      setLed(true);
      beat({ kind: 'tick', progress: input.reduced ? 0.5 : 1 });
      pause(on);
      setLed(false);
      pause(off);
    }
    if (input.rank === null) throw new Stop();
  };

  const finish = () => {
    tl.finishedAt = now;
    anim(Motion.enter(), { finished: 1 });
    if (!input.reduced) anim(repeatForever(easeInOut(T(3.6))), { bob: 1 });
  };

  const play = () => {
    pause(0.05);
    beat({ kind: 'prepare' });
    anim(quint(T(0.4)), { shown: 1 });

    if (input.reduced) {
      // Reduce Motion: a short, still opening (12 Dec 2026 user test, chaos-09: it ran 5.7 s, the
      // countdown included). The mines fade on, one blink, and the door fades open on the pull.
      pause(0.2);
      anim(Motion.fade(), { throw0: 1, throw1: 1, throw2: 1 });
      setLit(3, Motion.fade());
      tl.bites = [now, now, now];
      pause(0.3);
      setLed(true);
      beat({ kind: 'tick', progress: 0.5 });
      pause(0.14);
      setLed(false);
      pause(0.2);
      awaitPull();
      tl.atmosphere.set(now, true);
      beat({ kind: 'blast', count: 1, stagger: 0 });
      anim(easeOut(T(0.15)), { screenFlash: 0.14 });
      pause(0.15);
      anim(easeOut(T(0.6)), {
        screenFlash: 0, mines: 0, doorOpacity: 0, hinges: 1, scorch: 1,
        light: 0.6, wash: 0.45, smoke: 0.3, silhouette: 1, ambient: 0.2,
      });
      pause(0.5);
      beat({ kind: 'reveal', rank });
      const c = easeOut(T(0.6));
      tint(c, kitGlow(rank, input.light));
      anim(c, { revealed: 1, light: glowFor(rank), wash: spillFor(rank), smoke: 0.16, ambient: 0 });
      pause(0.5);
      tl.labelAt = now;
      pause(holdFor(rank));
      finish();
      return;
    }

    // A repeat opening gets to the blast sooner. Nothing after the blast is ever hurried.
    const build = input.quick ? 0.72 : 1;
    pause(0.22 * build);
    tl.particles.set(now, true);

    // 1. Three charges, set on the door. Each lands sooner after the last.
    for (let i = 0; i < 3; i++) {
      anim(timing(0.55, 0, 0.95, 0.5, T(0.17)), { [`throw${i}`]: 1 });
      pause(0.17);
      hits[i] = now;
      tl.bites[i] = now;
      tl.hits.set(now, [...hits]);
      setLed(false, i);
      beat({ kind: 'mine', index: i });
      setLit(i + 1, quint(T(0.32)));
      pause(0.07);
      setLed(false);
      pause([0.09, 0.07, 0.09][i]! * build);
    }

    // Armed: all three chirp together, once.
    setLed(true);
    beat({ kind: 'tick', progress: 0.2 });
    pause(0.06);
    setLed(false);
    pause(0.07);
    pause(0.1 * build);

    // 2. The countdown.
    const gaps = BLINK_GAPS.map((g) => g * build);
    const countdown = T(gaps.reduce((a, b) => a + b, 0));
    beat({ kind: 'countdown', duration: countdown });
    anim(timing(0.5, 0, 0.9, 0.6, countdown), { push: 1.13, heat: 1, dim: 0.4 });
    anim(delay(easeIn(countdown * 0.45), countdown * 0.55), { rattle: 1 });
    gaps.forEach((gap, i) => {
      setLed(true);
      beat({ kind: 'tick', progress: i / (gaps.length - 1) });
      const on = Math.min(0.05, gap * 0.45);
      pause(on);
      setLed(false);
      pause(gap - on);
    });
    awaitPull();

    // 3. The held breath.
    setLed(true);
    set('hot', 1);
    tl.atmosphere.set(now, true);
    beat({ kind: 'hold', duration: T(HOLD) });
    anim(easeOut(T(0.08)), { rattle: 0 });
    anim(timing(0.5, 0, 0.9, 0.5, T(HOLD)), { charge: 1, push: 1.15, dim: 0.62 });
    // The tell (off unless VaultFlags.tell): only for a pull that really is epic or legendary.
    if (input.tell && rank >= 3) anim(easeIn(T(HOLD)), { tell: 1 });
    pause(HOLD);

    // 4. Detonation.
    beat({ kind: 'blast', count: 3, stagger: CHAIN_STAGGER });
    tl.detonatedAt.set(now, now);
    tl.exploding.set(now, true);
    tl.shakeAt = now;
    set('screenFlash', 0.1);
    set('mines', 0);
    setLed(false);
    set('hot', 0);
    tl.ringOn.set(now, true);
    set('smoke', 1);
    pause(0.016);
    anim(easeOut(T(0.26)), { screenFlash: 0 });
    anim(easeOut(T(0.7)), { ring: 1 });
    anim(quint(T(0.65)), { doorFlight: 1 });
    anim(quint(T(0.5)), { hinges: 1 });
    anim(spring(T(0.5), 0.75), { push: 1 });
    anim(easeOut(T(0.35)), { heat: 0, dim: 0.2, scorch: 1, ambient: 0.2 });
    if (tracks.tell.goal > 0) anim(easeOut(T(0.25)), { tell: 0 });
    pause(0.18);

    // 5. The vault stands open, full of smoke, and its own light comes up behind it.
    const climb = CLIMB_GAPS.slice(0, rank).reduce((a, b) => a + b, 0);
    anim(easeOut(T(0.7)), { light: 0.62, wash: 0.45, dim: 0.1 });
    pause(0.36);

    setLit(0, null);
    set('doorOpacity', 0);
    anim(easeOut(T(0.55)), { silhouette: 1, smoke: 0.62 });
    anim(easeInOut(T(1.1 + climb)), { push: 1.07 });
    pause(0.5);

    // 6. The light climbs the tiers, one color at a time.
    for (let step = 1; step <= rank; step++) {
      pings.push({ at: now, color: vaultLight(step) });
      tl.pings.set(now, [...pings]);
      beat({ kind: 'tier', step });
      const c = easeOut(T(TINT_IN));
      tint(c, kitGlow(step, input.light));
      anim(c, { surge: 0.8, smoke: 0.62 - 0.07 * step });
      pause(TINT_IN);
      anim(easeOut(T(0.45)), { surge: 0 });
      pause(CLIMB_GAPS[step - 1]! - TINT_IN);
    }
    // A breath on the final colour before the bottle comes through it.
    pause(rank === 0 ? 0.4 : 0.22);

    // 6b. Legendary only: a second vault stands in the smoke. The light has already said
    // legendary; this is the celebration, not a hint. Its dial spins, its bolts draw back one by
    // one, light breaks round its edge and it swings open on its hinge.
    if (input.secondVault && rank === 4) {
      beat({ kind: 'inner', step: 'appear' });
      // The shape in the smoke steps back behind it: nothing ghosts through the door as it comes.
      anim(easeOut(T(0.2)), { silhouette: 0 });
      anim(easeOut(T(0.32)), { inner: 1, smoke: 0.42 });
      pause(0.3);
      beat({ kind: 'inner', step: 'unlock' });
      anim(timing(0.6, 0, 0.2, 1, T(0.42)), { innerDial: 1 });
      pause(0.42);
      for (let i = 0; i < 4; i++) {
        beat({ kind: 'inner', step: 'bolt', index: i });
        anim(quint(T(0.07)), { innerBolts: i + 1 });
        pause(0.07);
      }
      anim(easeIn(T(0.2)), { innerSeam: 1, surge: 0.5 });
      pause(0.2);
      beat({ kind: 'inner', step: 'open' });
      anim(quint(T(0.5)), { innerSwing: 1 });
      anim(easeOut(T(0.3)), { silhouette: 1 });
      anim(easeOut(T(0.5)), { surge: 0 });
      pause(0.2);
    }

    // 7. The reveal.
    tl.revealAt.set(now, now);
    tl.ringOn.set(now, false);
    beat({ kind: 'reveal', rank });
    anim(quint(T(0.6)), { revealed: 1, light: glowFor(rank), wash: spillFor(rank), smoke: 0.16, dim: 0, ambient: 0 });
    if (tracks.inner.goal > 0) anim(easeOut(T(0.3)), { inner: 0 });
    anim(spring(T(0.8), 0.78), { forward: 1 });
    anim(spring(T(0.9), 1), { push: 0.96 });
    anim(delay(timing(0.4, 0, 0.2, 1, T(0.9)), T(0.12)), { glint: 1 });
    anim(easeOut(T(0.12)), { surge: 0.8 });
    pause(0.12);
    anim(easeOut(T(0.8)), { surge: 0 });
    pause(0.36);
    tl.labelAt = now;
    tl.exploding.set(now, false);
    pause(holdFor(rank));
    finish();
  };

  try {
    play();
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
  }

  if (input.failAt !== null && input.failAt <= (input.skipAt ?? Infinity)) {
    // The purchase failed: the mines come off and the door stays shut.
    now = input.failAt;
    beat({ kind: 'hush' });
    const c = input.reduced ? Motion.fade() : Motion.standard();
    anim(c, { shown: 1, led0: 0, led1: 0, led2: 0, hot: 0, charge: 0, mines: 0, heat: 0, dim: 0, rattle: 0, push: 1 });
    setLit(0, c);
  } else if (input.skipAt !== null && input.rank !== null) {
    // Straight to the open vault and the bottle, with the reveal's ring as the payoff.
    now = input.skipAt;
    beat({ kind: 'hush' });
    tl.detonatedAt.set(now, null);
    tl.exploding.set(now, false);
    tl.ringOn.set(now, false);
    tl.hits.set(now, [null, null, null]);
    tl.pings.set(now, []);
    tl.atmosphere.set(now, true);
    tl.particles.set(now, true);
    tl.revealAt.set(now, now);
    const c = input.reduced ? Motion.fade() : Motion.standard();
    tint(c, kitGlow(rank, input.light));
    anim(c, {
      shown: 1, throw0: 1, throw1: 1, throw2: 1, mines: 0, led0: 0, led1: 0, led2: 0, hot: 0, charge: 0,
      heat: 0, dim: 0, ambient: 0, rattle: 0, push: input.reduced ? 1 : 0.96,
      screenFlash: 0, doorOpacity: 0, hinges: 1, scorch: 1,
      light: glowFor(rank), surge: 0, wash: spillFor(rank), smoke: 0.16,
      silhouette: 1, revealed: 1, forward: 1, glint: 1,
      tell: 0, inner: 0, innerSwing: 1,
    });
    setLit(0, c);
    beat({ kind: 'reveal', rank });
    tl.labelAt = now;
    finish();
  }

  if (input.exit) {
    // Once the bottle has left, the empty vault's light settles.
    now = input.exit.at;
    tl.exitKind = input.exit.kind;
    const c = easeOut(0.7);
    tracks.light.set(now, 0.5, c);
    syncViews(c);
    tracks.wash.set(now, tracks.wash.goal * 0.6, c);
    tracks.exit.set(now, 1, input.reduced ? Motion.fade() : Motion.momentum());
  }

  return tl;
}
