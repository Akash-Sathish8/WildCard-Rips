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
import { glowFor, handGlow, rarityGlow, holdFor, spillFor, vaultLight, type RGB, type StageLight } from './metrics';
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
  /** The player's light goes out and the room holds its breath: as they let go, and before a legendary lights itself. */
  | { kind: 'dark'; duration: number; step: 'letGo' | 'blackout' }
  /** A legendary lighting itself: its outline drawn in light, foot to cap. */
  | { kind: 'ignite'; duration: number }
  /** First Light: a pair of the vault's bolts comes on (1…4), and an epic's two heartbeats. */
  | { kind: 'bolts'; pair: number }
  | { kind: 'heartbeat'; index: number }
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
  /**
   * First Light: the player opens it by hand (VaultOpening's `hands`). They hold the door, let go,
   * then find the pull in the dark with the light under their finger. Absent: the opening plays by
   * itself, as in How it works. Ignored with `reduced`.
   */
  hands?: HandInputs;
}

/** When the player's hand did what. Each is null until it happens (the stage does it for them after a while). */
export interface HandInputs {
  /** They pressed the door. */
  pressAt: number | null;
  /** They let go. Before the charges are set, the door still takes its time. */
  releaseAt: number | null;
  /** Their light has been over enough of the pull. */
  foundAt: number | null;
}

/**
 * Time between blinks as the charges count down. 12/13 (luxury, Akash), and 12/31 for the colours: the whole opening is
 * about 6 s for a common and about 8 s for a legendary; every beat is still there, only quicker.
 */
const BLINK_GAPS = [0.2, 0.17, 0.14, 0.12, 0.1, 0.085, 0.07, 0.06, 0.05];
/** Time the light holds on each tier before it climbs to the next. */
const CLIMB_GAPS = [0.18, 0.2, 0.22, 0.24];
/**
 * Before that the light runs through every colour, up and back down, one melting into the next. The same
 * for every pull, so it gives nothing away, and it never leaves a common from a legendary's colour.
 */
const SWEEP = [1, 2, 3, 4, 3, 2, 1, 0];
/** Seconds a colour, slow enough never to flicker. */
const SWEEP_GAP = 0.22;
/** A repeat by hand: the countdown is five blinks. */
const QUICK_GAPS = [0.09, 0.07, 0.06, 0.05, 0.05];
/** How long an epic's bolts take to beat once. */
const HEARTBEAT = 0.3;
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
  /** First Light: how dark the stage is around the player's light (0…1), and how strong that light is. */
  dark: 0,
  hand: 0,
  /** How far the held door has sunk under the finger (0…1). */
  press: 0,
  /** A legendary's outline, drawn in its own light (0…1). */
  ignite: 0,
  /**
   * First Light: the vault's eight bolts, lit in pairs, each throwing a shaft of light. How many
   * are lit is the rarity: none for a common, then two, four, six, and all eight for a legendary.
   */
  bolt1: 0,
  bolt2: 0,
  bolt3: 0,
  bolt4: 0,
  /** All of them together: an epic's heartbeats, a legendary's flare. */
  bolts: 1,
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
  /** The rarity the lit bolts are coloured for: the tier the climb has reached. */
  boltTier: Discrete<number>;
  shakeAt: number | null;
  labelAt: number | null;
  /** First Light: every charge is set, so letting go blows the door; and the moment the dark is theirs to search. */
  armedAt: number | null;
  lookAt: number | null;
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
    boltTier: new Discrete(0),
    bites: [null, null, null],
    shakeAt: null,
    labelAt: null,
    armedAt: null,
    lookAt: null,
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
  const glowAt = (r: number) => (input.hands ? handGlow : rarityGlow)(r, input.light);

  /** Holds the countdown at its fastest until the pull is in. */
  const awaitPull = (letGo = -Infinity) => {
    const [on, off] = input.reduced ? [0.12, 0.34] : [0.04, 0.06];
    // Frozen (no time given): the pull is in by now.
    // By hand, it holds for them to let go too.
    const landed = Math.max(letGo, input.rank === null ? (input.horizon ?? 30) : (input.pullAt ?? -Infinity));
    // The horizon is for a wait with no end yet. Once the end is known, always go on to it: with the
    // tab hidden, the purchase can land long past the last horizon that was written.
    const until = input.rank !== null && Number.isFinite(landed) ? Infinity : (input.horizon ?? 30);
    for (let guard = 0; guard < 100_000 && now < landed; guard++) {
      if (now > until) throw new Stop();
      setLed(true);
      beat({ kind: 'tick', progress: input.reduced ? 0.5 : 1 });
      pause(on);
      setLed(false);
      pause(off);
    }
    if (input.rank === null) throw new Stop();
  };

  /** Every bolt the pull has earned, on together. */
  const lightBolts = (c: Curve) => {
    tl.boltTier.set(now, rank);
    for (let i = 1; i <= rank; i++) anim(c, { [`bolt${i}`]: 1 });
  };

  const finish = () => {
    tl.finishedAt = now;
    anim(Motion.enter(), { finished: 1 });
    if (!input.reduced) anim(repeatForever(easeInOut(T(3.6))), { bob: 1 });
  };

  /** The detonation: the same to the millisecond however the opening got here. */
  const detonate = () => {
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
    anim(easeOut(T(0.22)), { screenFlash: 0 });
    anim(easeOut(T(0.6)), { ring: 1 });
    anim(quint(T(0.55)), { doorFlight: 1 });
    anim(quint(T(0.45)), { hinges: 1 });
    anim(spring(T(0.45), 0.75), { push: 1 });
    anim(easeOut(T(0.3)), { heat: 0, dim: 0.2, scorch: 1, ambient: 0.2 });
    if (tracks.tell.goal > 0) anim(easeOut(T(0.25)), { tell: 0 });
    pause(0.14);
  };

  /** The reveal: the key light finds the bottle and it comes forward. */
  const reveal = (smoke = 0.16, hold = holdFor(rank)) => {
    tl.revealAt.set(now, now);
    tl.ringOn.set(now, false);
    beat({ kind: 'reveal', rank });
    anim(quint(T(0.5)), { revealed: 1, light: glowFor(rank), wash: spillFor(rank), smoke, dim: 0, ambient: 0 });
    if (tracks.inner.goal > 0) anim(easeOut(T(0.3)), { inner: 0 });
    anim(spring(T(0.7), 0.78), { forward: 1 });
    anim(spring(T(0.8), 1), { push: 0.96 });
    anim(delay(timing(0.4, 0, 0.2, 1, T(0.8)), T(0.12)), { glint: 1 });
    anim(easeOut(T(0.12)), { surge: 0.8 });
    pause(0.12);
    anim(easeOut(T(0.7)), { surge: 0 });
    if (tracks.bolts.goal > 1) anim(easeOut(T(rank === 4 ? 1.3 : 0.7)), { bolts: 1 });
    pause(0.3);
    tl.labelAt = now;
    tl.exploding.set(now, false);
    pause(hold);
  };

  /** The light climbs the tiers, one color at a time. */
  const climbStep = (step: number) => {
    pings.push({ at: now, color: vaultLight(step) });
    tl.pings.set(now, [...pings]);
    beat({ kind: 'tier', step });
    const c = easeOut(T(0.12));
    tint(c, glowAt(step));
    return c;
  };

  /** Waits for something the player does. Not yet: the timeline ends here, and is written on when they do. */
  const waitFor = (at: number | null) => {
    const until = at ?? Infinity;
    if (until > cancelAt) {
      now = cancelAt;
      throw new Stop();
    }
    if (at === null) throw new Stop();
    now = Math.max(now, at);
  };

  /**
   * First Light. The stage is dark and the only light is the player's. Hold the door: it sinks
   * under the finger and the charges come to it. Let go: the light dies, one breath, and it blows
   * (the same detonation). Then it is dark again, with something in the smoke, and their light is
   * the only way to see it. Once they have found it the vault's own light takes over.
   */
  const playByHand = (hands: HandInputs) => {
    set('dark', 0.84);
    pause(0.05);
    beat({ kind: 'prepare' });
    anim(quint(T(0.6)), { shown: 1 });
    anim(easeOut(T(0.7)), { hand: 1 });
    pause(0.1);
    tl.particles.set(now, true);
    waitFor(hands.pressAt);

    // 1. Held: the first charge is already on its way as the finger lands.
    const { quick } = input;
    anim(spring(T(0.32), 0.8), { press: 1 });
    const land = (i: number) => {
      hits[i] = now;
      tl.bites[i] = now;
      tl.hits.set(now, [...hits]);
      setLed(false, i);
      beat({ kind: 'mine', index: i });
      setLit(i + 1, quint(T(0.32)));
    };
    const throwAt = (i: number) => anim(timing(0.55, 0, 0.95, 0.5, T(0.17)), { [`throw${i}`]: 1 });
    if (quick) {
      // A repeat: one handful. They leave together and land as a roll.
      throwAt(0);
      pause(0.06);
      throwAt(1);
      pause(0.06);
      throwAt(2);
      pause(0.05);
      for (let i = 0; i < 3; i++) {
        land(i);
        pause(0.06);
      }
      setLed(false);
    } else {
      for (let i = 0; i < 3; i++) {
        throwAt(i);
        pause(0.17);
        land(i);
        pause(0.05);
        setLed(false);
        pause([0.1, 0.07, 0.05][i]!);
      }
    }

    // 2. The countdown, tighter than the one that plays by itself: a hand is waiting on it.
    const gaps = quick ? QUICK_GAPS : BLINK_GAPS.map((g) => g * 0.72);
    const countdown = T(gaps.reduce((a, b) => a + b, 0));
    beat({ kind: 'countdown', duration: countdown });
    anim(timing(0.5, 0, 0.9, 0.6, countdown), { push: quick ? 1.09 : 1.13, heat: 1 });
    anim(delay(easeIn(countdown * 0.45), countdown * 0.55), { rattle: 1 });
    gaps.forEach((gap, i) => {
      setLed(true);
      beat({ kind: 'tick', progress: i / (gaps.length - 1) });
      const on = Math.min(0.05, gap * 0.45);
      pause(on);
      setLed(false);
      pause(gap - on);
    });
    tl.armedAt = now;
    awaitPull(hands.releaseAt ?? Infinity);

    // 3. Let go: their light dies at once, and everything stops for one breath.
    const breath = quick ? 0.16 : 0.28;
    setLed(true);
    set('hot', 1);
    tl.atmosphere.set(now, true);
    beat({ kind: 'dark', duration: T(breath), step: 'letGo' });
    beat({ kind: 'hold', duration: T(breath) });
    anim(easeOut(T(0.08)), { rattle: 0, hand: 0 });
    anim(spring(T(0.26), 0.7), { press: 0 });
    anim(timing(0.5, 0, 0.9, 0.5, T(breath)), { charge: 1, push: quick ? 1.11 : 1.15 });
    pause(breath);

    set('dark', 0);
    detonate();

    // 5. The smoke, and then the dark comes back over it.
    anim(easeOut(T(0.4)), { light: 0.3, wash: 0.2, dim: 0.1 });
    pause(quick ? 0.2 : 0.3);
    setLit(0, null);
    set('doorOpacity', 0);
    anim(easeInOut(T(quick ? 0.26 : 0.42)), { dark: 1, light: 0, wash: 0, push: 1.05 });
    anim(easeOut(T(quick ? 0.45 : 0.75)), { smoke: 0.06 });
    pause(quick ? 0.1 : 0.2);
    anim(easeOut(T(quick ? 0.22 : 0.4)), { silhouette: 1, hand: 1 });
    pause(quick ? 0.08 : 0.16);

    // 6. Theirs to find.
    tl.lookAt = now;
    waitFor(hands.foundAt);

    // 7. Found. The vault answers with its bolts: a pair for every tier, each with its own shafts of
    // light, note and knock, stopping at the pull's own. A common has none: it is simply lit.
    for (let step = 1; step <= rank; step++) {
      const c = climbStep(step);
      tl.boltTier.set(now, step);
      beat({ kind: 'bolts', pair: step });
      anim(quint(T(0.34)), { [`bolt${step}`]: 1 });
      anim(c, { surge: 0.5, light: 0.12 + 0.1 * step, wash: 0.14 * step, dark: 1 - 0.13 * step });
      pause(0.12);
      anim(easeOut(T(0.35)), { surge: 0 });
      pause(CLIMB_GAPS[step - 1]! - 0.12);
    }
    // An epic's bolts beat twice, like a heart, and on the second it is there.
    if (rank === 3) {
      pause(0.1);
      for (let i = 0; i < 2; i++) {
        beat({ kind: 'heartbeat', index: i });
        anim(easeOut(T(0.05)), { bolts: 1.5, surge: 0.35 });
        pause(0.05);
        anim(easeOut(T(HEARTBEAT - 0.05)), { bolts: 0.3, surge: 0 });
        pause(HEARTBEAT - 0.05);
      }
    }
    // For a legendary every light then goes out, theirs too. It lights itself.
    if (rank === 4) {
      pause(0.22);
      beat({ kind: 'dark', duration: T(0.34), step: 'blackout' });
      anim(easeOut(T(0.09)), { hand: 0, light: 0, wash: 0, surge: 0, dark: 1, smoke: 0, bolts: 0 });
      pause(0.34);
      beat({ kind: 'ignite', duration: T(0.62) });
      anim(timing(0.45, 0, 0.35, 1, T(0.62)), { ignite: 1 });
      pause(0.56);
    }
    // The light that found it stays in their hand, soft, for as long as it stands there.
    anim(quint(T(0.5)), { dark: 0, hand: 0.4 });
    // ...and the bolts flare as it comes forward: a legendary's all eight at once.
    if (rank > 0) anim(easeOut(T(0.07)), { bolts: rank === 4 ? 2 : 1.35 });
    // The air is clear by now: nothing hangs between them and it. A repeat's common is straight there.
    reveal(0.05, quick ? [0, 0.15, 0.4, 0.75, 1.1][rank]! : holdFor(rank));
    finish();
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
      tint(c, glowAt(rank));
      anim(c, { revealed: 1, light: glowFor(rank), wash: spillFor(rank), smoke: 0.16, ambient: 0 });
      if (input.hands) lightBolts(c);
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
    beat({ kind: 'hold', duration: T(0.28) });
    anim(easeOut(T(0.08)), { rattle: 0 });
    anim(timing(0.5, 0, 0.9, 0.5, T(0.28)), { charge: 1, push: 1.15, dim: 0.62 });
    // The tell (off unless VaultFlags.tell): only for a pull that really is epic or legendary.
    if (input.tell && rank >= 3) anim(easeIn(T(0.28)), { tell: 1 });
    pause(0.28);

    detonate();

    // 5. The vault stands open, full of smoke, and its own light comes up behind it.
    anim(easeOut(T(0.6)), { light: 0.62, wash: 0.45, dim: 0.1 });
    pause(0.3);

    setLit(0, null);
    set('doorOpacity', 0);
    anim(easeOut(T(0.5)), { silhouette: 1, smoke: 0.62 });
    // The same for every pull: a longer one would give away how far the light has to climb.
    anim(easeInOut(T(0.9 + SWEEP.length * SWEEP_GAP * (input.quick ? 0.7 : 1))), { push: 1.07 });
    pause(0.42);

    // 6. The light runs through every colour...
    anim(easeOut(T(0.4)), { wash: 0.85, light: 0.8 });
    const gap = SWEEP_GAP * (input.quick ? 0.7 : 1);
    for (const step of SWEEP) {
      tint(easeInOut(T(gap)), glowAt(step));
      pause(gap);
    }
    // ...then climbs to the pull's own, one at a time.
    for (let step = 1; step <= rank; step++) {
      const c = climbStep(step);
      anim(c, { surge: 0.8, smoke: 0.62 - 0.07 * step });
      pause(0.12);
      anim(easeOut(T(0.35)), { surge: 0 });
      pause(CLIMB_GAPS[step - 1]! - 0.12);
    }
    pause(rank === 0 ? 0.22 : 0.1);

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

    reveal();
    finish();
  };

  try {
    if (input.hands && !input.reduced) playByHand(input.hands);
    else play();
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
  }

  if (input.failAt !== null && input.failAt <= (input.skipAt ?? Infinity)) {
    // The purchase failed: the mines come off and the door stays shut.
    now = input.failAt;
    beat({ kind: 'hush' });
    const c = input.reduced ? Motion.fade() : Motion.standard();
    anim(c, { shown: 1, led0: 0, led1: 0, led2: 0, hot: 0, charge: 0, mines: 0, heat: 0, dim: 0, rattle: 0, push: 1, press: 0 });
    if (input.hands) anim(c, { dark: 0.6, hand: 0.6 });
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
    tint(c, glowAt(rank));
    anim(c, {
      shown: 1, throw0: 1, throw1: 1, throw2: 1, mines: 0, led0: 0, led1: 0, led2: 0, hot: 0, charge: 0,
      heat: 0, dim: 0, ambient: 0, rattle: 0, push: input.reduced ? 1 : 0.96,
      screenFlash: 0, doorOpacity: 0, hinges: 1, scorch: 1,
      light: glowFor(rank), surge: 0, wash: spillFor(rank), smoke: 0.16,
      silhouette: 1, revealed: 1, forward: 1, glint: 1,
      tell: 0, inner: 0, innerSwing: 1, dark: 0, press: 0, hand: input.hands ? 0.4 : 0, bolts: 1,
    });
    if (input.hands) lightBolts(c);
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
