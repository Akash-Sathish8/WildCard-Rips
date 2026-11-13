import { APPLE_BUTTON } from './regions';
import type { ParityState } from './states';

/** Extra parity states owned by the onboarding port. Capture their iOS references with capture-ios.ts <id> (it waits for the simulator lock). */
export const ONBOARDING_STATES: ParityState[] = [
  // The account screen with Reduce Motion on: the turntable holds still, so the hero can be compared.
  { id: 'onboarding-account-still', session: 'none', reducedMotion: true, ios: {}, web: '/', settle: 3, ignore: [APPLE_BUTTON] },
];
