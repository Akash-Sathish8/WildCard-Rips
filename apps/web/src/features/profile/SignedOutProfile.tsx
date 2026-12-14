/** Profile while signed out: Sign in, How it works (the tour sign-up no longer shows) and the policies. */
import { useState } from 'react';
import { SignedOutPanel } from '../auth/AccountGate';
import { LINKS } from '../auth/links';
import { HowItWorksSheet, preloadHowItWorks } from '../onboarding/HowItWorksSheet';
import './profile.css';

export default function SignedOutProfile() {
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  return (
    <SignedOutPanel title="Profile" line="Sign in to see your account.">
      <nav className="signed-out-links" aria-label="More">
        <button
          type="button"
          onPointerDown={preloadHowItWorks}
          onClick={() => setShowHowItWorks(true)}
        >
          How it works
        </button>
        <a href={LINKS.terms}>
          Terms
        </a>
        <a href={LINKS.privacy}>
          Privacy Policy
        </a>
        <a href={LINKS.support}>Help</a>
      </nav>
      <HowItWorksSheet open={showHowItWorks} onClose={() => setShowHowItWorks(false)} />
    </SignedOutPanel>
  );
}
