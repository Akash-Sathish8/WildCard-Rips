import type { ParityState } from './states';

/** Extra parity states owned by the packs port. Capture their iOS references with capture-ios.ts <id> (it waits for the simulator lock). */
export const PACKS_STATES: ParityState[] = [
  // The shelf with Reduce Motion on: no idle sheen sweeping across the boxes (a band of light every
  // ~6 s on both sides, never in the same place at capture time), so the boxes can be compared.
  { id: 'packs-still', reducedMotion: true, ios: { DEMO_SCREEN: 'packs', DEMO_AUDIENCE: 'him' }, web: '/packs' },
  { id: 'packs-her-still', reducedMotion: true, ios: { DEMO_SCREEN: 'packs', DEMO_AUDIENCE: 'her' }, web: '/packs?audience=her' },
];
