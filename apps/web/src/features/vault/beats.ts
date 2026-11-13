/** Port of VaultBeat.fire(): haptics and sound for one beat of the opening, on the same frame as its picture. */
import { Haptics } from './haptics';
import type { VaultBeat } from './script';
import { Sounds, type Sound } from './sounds';

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

export function fireBeat(beat: VaultBeat): void {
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
    case 'hush':
      Sounds.stop('drone', 0.25);
      Sounds.stop('charge', 0.05);
      break;
  }
}
