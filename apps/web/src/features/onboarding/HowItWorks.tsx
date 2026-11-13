/**
 * OWNER: onboarding. Port of apps/ios/Rip/Features/Onboarding/HowItWorksView.swift: five pages
 * (Pick a pack, Rip it open with the small looping vault, Keep/sell/ship, Verified real, Provable
 * Odds). In onboarding it ends with "Start ripping"; from Profile it's a sheet. Stub until the port lands.
 */
export interface HowItWorksProps {
  mode: 'onboarding' | 'sheet';
  /** Onboarding: finished (calls POST /me/onboarding/complete first). Sheet: closed. */
  onDone: () => void;
}

export function HowItWorks(_props: HowItWorksProps) {
  return null;
}
