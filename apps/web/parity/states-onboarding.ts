import { APPLE_BUTTON } from './regions';
import type { ParityState } from './states';

/** Extra parity states owned by the onboarding port. Capture their iOS references with capture-ios.ts <id> (it waits for the simulator lock). */
export const ONBOARDING_STATES: ParityState[] = [
  // The account screen with Reduce Motion on: the turntable holds still, so the hero can be compared.
  // How it works with Reduce Motion on: the Ace box's idle sheen (a band sweeping across every few
  // seconds, never at the same place at capture time) holds still on both sides.
  { id: 'how-it-works-still', reducedMotion: true, ios: { DEMO_SCREEN: 'how-it-works' }, web: '/profile?sheet=how-it-works', settle: 3 },
  { id: 'onboarding-account-still', session: 'none', reducedMotion: true, ios: {}, web: '/', settle: 3, ignore: [APPLE_BUTTON] },
];
