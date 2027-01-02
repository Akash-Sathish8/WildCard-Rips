/** Profile while signed out: Sign in, How it works (the tour sign-up no longer shows) and the policies. */
import { useState } from 'react';
import { SignedOutPanel } from '../auth/AccountGate';
import { HowItWorksSheet } from '../onboarding/HowItWorksSheet';
import { HowItWorksRow, SupportLinks } from './ProfileLinks';

export default function SignedOutProfile() {
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  return (
    <SignedOutPanel title="Profile" line="Your account, shipments and past pulls.">
      <nav className="ls-card signed-out-links" aria-label="More">
        <HowItWorksRow onClick={() => setShowHowItWorks(true)} />
        <SupportLinks />
      </nav>
      <HowItWorksSheet open={showHowItWorks} onClose={() => setShowHowItWorks(false)} />
    </SignedOutPanel>
  );
}
