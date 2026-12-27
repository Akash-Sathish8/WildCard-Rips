/**
 * The opening's score, as data: every sound the vault makes, placed on the timeline's clock.
 * Pure (timeline in, cues out), so it's tested without audio hardware, and the engine only has to
 * play what's here.
 *
 * Buses (mixed in engine.ts): room (the space), mech (the door's mechanics), music (the tier climb
 * and the reveal), impact (the blast and the things that hit). Music and room duck under impacts.
 */
import type { VaultFinish } from '../metrics';
import { VaultMetrics } from '../metrics';
import type { VaultTimeline } from '../script';

export type Bus = 'room' | 'mech' | 'music' | 'impact';

export interface Cue {
  /** Stable across rebuilds of the same moment: the scheduler diffs on it. */
  key: string;
  sound: string;
  /** Seconds on the timeline. */
  at: number;
  bus: Bus;
  gain: number;
  /** -1 (left) … 1 (right). */
  pan: number;
  /** Playback rate at the start, and (optionally) where it glides to over the sound. */
  rate?: number;
  rateTo?: number;
  /** Loops: fade in over `fadeIn`, then hold until `stopAt` (timeline seconds), fading out over `fadeOut`. */
  loop?: boolean;
  fadeIn?: number;
  stopAt?: number;
  fadeOut?: number;
  /** Ramp the loop's gain to this, finishing at `rampAt` (the countdown's swell). */
  rampTo?: number;
  rampAt?: number;
  /** Duck the room and music buses under this one, by this much (0…1), for `duckFor` seconds. */
  duck?: number;
  duckFor?: number;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** Each metal's clank at matched loudness (gold rings longer, so it sits lower; tools/sounds/check.py). */
const CLANK_GAIN: Record<VaultFinish['id'], number> = { steel: 0.85, bronze: 0.85, gold: 0.55, obsidian: 0.85 };
/** A mine's knob, left to right: where its clank sits in the stereo field. */
const knobPan = (i: number) => 0.6 * Math.cos((VaultMetrics.knobAngles[i]! * Math.PI) / 180);

export function cuesFor(tl: VaultTimeline, finish: VaultFinish, rank: number): Cue[] {
  const cues: Cue[] = [];
  const add = (c: Omit<Cue, 'key'> & { key?: string }) => cues.push({ ...c, key: c.key ?? `${c.sound}@${r3(c.at)}` });
  let roomCue: Cue | null = null;
  let riserCue: Cue | null = null;
  let hushAt: number | null = null;

  for (const { at, beat } of tl.beats) {
    switch (beat.kind) {
      case 'mine': {
        const i = Math.min(Math.max(beat.index, 0), 2);
        add({ sound: `clank-${finish.id}`, at, bus: 'mech', gain: CLANK_GAIN[finish.id], pan: knobPan(i), rate: 1 + 0.04 * i });
        add({ sound: `mine${i + 1}`, at, bus: 'mech', gain: 0.45, pan: knobPan(i) });
        if (i === 0) {
          add({ sound: 'room', at, bus: 'room', gain: 0.5, pan: 0, loop: true, fadeIn: 1.2, fadeOut: 1.5 });
          roomCue = cues[cues.length - 1]!;
        }
        break;
      }
      case 'tick': {
        const k = Math.min(Math.max(beat.progress, 0), 1);
        add({ sound: `tick${Math.min(3, Math.floor(k * 4))}`, at, bus: 'mech', gain: 0.4 + 0.35 * k, pan: 0 });
        break;
      }
      case 'countdown':
        add({ sound: 'riser', at, bus: 'music', gain: 0.05, pan: 0, loop: true, fadeIn: 0.3, rampTo: 0.55, rampAt: at + beat.duration, fadeOut: 0.06 });
        riserCue = cues[cues.length - 1]!;
        break;
      case 'hold':
        if (riserCue) riserCue.stopAt = at;
        add({ sound: 'charge', at, bus: 'impact', gain: 0.8, pan: 0 });
        break;
      case 'blast':
        add({ sound: 'blast', at, bus: 'impact', gain: 1, pan: 0, duck: 0.7, duckFor: 1.4 });
        // The door coming at the camera: the whoosh drops in pitch as it passes.
        add({ sound: 'whoosh', at: at + 0.02, bus: 'impact', gain: 0.7, pan: 0, rate: 1.15, rateTo: 0.7 });
        break;
      case 'tier': {
        const step = Math.min(Math.max(beat.step, 1), 4);
        // By hand each step has its bolts' knock with it, so the note sits back.
        add({ sound: `tier${step}`, at, bus: 'music', gain: tl.lookAt !== null ? 0.55 : 0.85, pan: 0 });
        break;
      }
      case 'inner': {
        if (beat.step === 'appear') add({ sound: 'inner-appear', at, bus: 'impact', gain: 0.8, pan: 0, duck: 0.4, duckFor: 0.8 });
        else if (beat.step === 'unlock') add({ sound: 'inner-dial', at, bus: 'mech', gain: 0.75, pan: 0 });
        else if (beat.step === 'bolt') {
          const i = beat.index ?? 0;
          add({ sound: 'inner-bolt', at, bus: 'mech', gain: 0.8, pan: [0.5, -0.5, -0.5, 0.5][i] ?? 0, rate: 1 + 0.05 * i, key: `inner-bolt${i}@${r3(at)}` });
        } else add({ sound: 'inner-open', at, bus: 'music', gain: 0.7, pan: 0 });
        break;
      }
      case 'reveal': {
        const rk = Math.min(Math.max(beat.rank, 0), 4);
        // By hand a common is one good lamp switched on, and a legendary is all eight bolts at once.
        const byHand = tl.lookAt !== null && tl.lookAt < at;
        if (byHand && rk === 0) add({ sound: 'lamp', at, bus: 'music', gain: 0.9, pan: 0 });
        else add({ sound: `reveal${rk}`, at, bus: 'music', gain: byHand ? 0.5 : 1, pan: 0 });
        if (byHand && rk === 4) add({ sound: 'ignition', at, bus: 'impact', gain: 0.3, pan: 0 });
        if (rk === 4) add({ sound: 'legend-pad', at: at + 0.05, bus: 'music', gain: byHand ? 0.22 : 0.35, pan: 0 });
        break;
      }
      case 'dark':
        // The lights going out before a legendary: one low knock, and everything else held down under it.
        if (beat.step === 'blackout') add({ sound: 'inner-appear', at, bus: 'impact', gain: 0.5, pan: 0, duck: 0.92, duckFor: Math.max(0.1, beat.duration - 0.12) });
        break;
      case 'ignite':
        // The chord the whole climb was heading for, under the line of light.
        add({ sound: 'inner-open', at, bus: 'music', gain: 0.6, pan: 0 });
        break;
      case 'bolts':
        // One either side, a step higher for every pair.
        for (const side of [-1, 1])
          add({ sound: 'bolt-on', at: at + (side > 0 ? 0.012 : 0), bus: 'mech', gain: 0.32 + 0.05 * beat.pair, pan: side * 0.55, rate: 0.94 + 0.06 * beat.pair, key: `bolt-on${side}@${r3(at)}` });
        break;
      case 'heartbeat':
        add({ sound: 'heartbeat', at, bus: 'impact', gain: 0.65, pan: 0, duck: 0.5, duckFor: 0.12 });
        break;
      case 'hush':
        hushAt = at;
        break;
      case 'prepare':
        break;
    }
  }

  // The room fades once the bottle has been left alone a while; a hush (skip, fail) stops
  // everything still looping where it is.
  if (roomCue) roomCue.stopAt = tl.finishedAt !== null ? tl.finishedAt + 1.5 : undefined;
  if (hushAt !== null) {
    for (const c of cues) {
      if (c.loop && (c.stopAt === undefined || c.stopAt > hushAt)) {
        c.stopAt = hushAt;
        c.fadeOut = c.sound === 'room' ? 0.25 : 0.05;
      }
    }
  }
  void rank;
  return cues.sort((a, b) => a.at - b.at);
}
