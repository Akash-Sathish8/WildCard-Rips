/** Profile while signed out: Sign in, How it works (the tour sign-up no longer shows) and the policies. */
import { useState } from 'react';
import { Sheet } from '../../design/components';
import { SignedOutPanel } from '../auth/AccountGate';
import { LINKS } from '../auth/links';
import { HowItWorks } from '../onboarding/HowItWorks';
import '../onboarding/onboarding.css';
import './profile.css';

export default function SignedOutProfile() {
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const close = () => setShowHowItWorks(false);
  return (
    <SignedOutPanel title="Profile" line="Sign in to see your account.">
      <nav className="signed-out-links" aria-label="More">
        <button type="button" onClick={() => setShowHowItWorks(true)}>
          How it works
        </button>
        <a href={LINKS.terms} target="_blank" rel="noopener noreferrer">
          Terms
        </a>
        <a href={LINKS.privacy} target="_blank" rel="noopener noreferrer">
          Privacy Policy
        </a>
      </nav>
      <Sheet open={showHowItWorks} onClose={close} label="How it works" detent="large" className="profile-how-sheet-panel">
        <div className="profile-how-sheet">
          <HowItWorks mode="sheet" onDone={close} />
        </div>
      </Sheet>
    </SignedOutPanel>
  );
}
