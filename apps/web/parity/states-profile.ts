import type { ParityState } from './states';

/** Extra parity states owned by the profile port. Capture their iOS references with capture-ios.ts <id> (it waits for the simulator lock). */
export const PROFILE_STATES: ParityState[] = [
  // FairnessInfoSheet over the pack page's odds sheet (iOS opens odds, then Provable Odds on top).
  { id: 'fairness-info', ios: { DEMO_SCREEN: 'pack', DEMO_PACK: 'daily-wear', DEMO_SHEET: 'fairness' }, web: '/packs/daily-wear?sheet=fairness', settle: 5 },
];
