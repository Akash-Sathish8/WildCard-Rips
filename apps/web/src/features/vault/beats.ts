/** Port of VaultBeat.fire(): haptics and sound for one beat of the opening, on the same frame as its picture. */
import { Haptics } from './haptics';
import type { VaultBeat } from './script';
import { Sounds as Bank, type Sound } from './sounds';

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** While the score (audio/engine.ts) plays the opening, beats only drive haptics. */
let scoreActive = false;
export function setScoreActive(on: boolean): void {
  // The score can take over mid-opening (its stems decode after the first mine started the bank's
  // drone). The beats that would stop the drone then go to SILENT, so stop it here.
  if (on && !scoreActive) Bank.stop('drone', 0.25);
  scoreActive = on;
}

const SILENT = { prepare: () => Promise.resolve(), play: () => {}, loop: () => {}, fade: () => {}, stop: () => {} };

export function fireBeat(beat: VaultBeat): void {
  const Sounds = scoreActive ? SILENT : Bank;
  switch (beat.kind) {
    case 'prepare':
      void Sounds.prepare();
      break;
    case 'mine': {
      Haptics.mineSet();
      Sounds.play((['mine1', 'mine2', 'mine3'] as Sound[])[clamp(beat.index, 0, 2)]!, 0.9);
      if (beat.index === 0) Sounds.loop('drone', 0.22, 1.2);
      break;
    }
    case 'tick': {
      const k = clamp(beat.progress, 0, 1);
      Haptics.armTick(k);
      Sounds.play((['tick0', 'tick1', 'tick2', 'tick3'] as Sound[])[Math.min(3, Math.floor(k * 4))]!, 0.45 + 0.4 * k);
      break;
    }
    case 'countdown':
      Sounds.fade('drone', 0.75, beat.duration);
      break;
    case 'hold':
      Haptics.charge(beat.duration);
      Sounds.stop('drone', 0.08);
      Sounds.play('charge', 0.8);
      break;
    case 'blast':
      Haptics.detonate(beat.count, beat.stagger);
      Sounds.play('blast');
      break;
    case 'tier':
      Haptics.tierStep(beat.step);
      Sounds.play((['tier1', 'tier2', 'tier3', 'tier4'] as Sound[])[clamp(beat.step, 1, 4) - 1]!, 0.85);
      break;
    case 'reveal':
      Haptics.reveal(beat.rank);
      Sounds.play((['reveal0', 'reveal1', 'reveal2', 'reveal3', 'reveal4'] as Sound[])[clamp(beat.rank, 0, 4)]!);
      break;
    case 'inner':
      // Its own haptics; its sounds come from the score (these one-shots are the fallback
      // while the score isn't running).
      if (beat.step === 'appear') {
        Haptics.innerAppear();
        Sounds.play('mine1', 0.75);
      } else if (beat.step === 'unlock') {
        Haptics.innerDial();
        Sounds.play('tick1', 0.6);
      } else if (beat.step === 'bolt') {
        const i = clamp(beat.index ?? 0, 0, 3);
        Haptics.innerBolt(i);
        Sounds.play((['tick0', 'tick1', 'tick2', 'tick3'] as Sound[])[i]!, 0.55 + 0.1 * i);
      } else {
        Haptics.innerOpen();
        Sounds.play('tier4', 0.9);
      }
      break;
    case 'dark':
      // Letting go is felt (and heard) as the held breath; the blackout only quiets the room.
      if (beat.step === 'blackout') {
        Haptics.innerAppear();
        Sounds.play('mine3', 0.6);
      }
      break;
    case 'ignite':
      Haptics.innerDial();
      Sounds.play('tier4', 0.7);
      break;
    case 'bolts':
      Haptics.boltsOn(beat.pair);
      Sounds.play('bolt-on', 0.5 + 0.1 * beat.pair);
      break;
    case 'heartbeat':
      Haptics.heartbeat();
      Sounds.play('heartbeat', 0.9);
      break;
    case 'hush':
      Bank.stop('light-hum', 0.08);
      Sounds.stop('drone', 0.25);
      Sounds.stop('charge', 0.05);
      break;
  }
}
