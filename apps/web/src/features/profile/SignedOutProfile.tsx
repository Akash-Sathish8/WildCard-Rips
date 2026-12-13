/** Profile while signed out: Sign in, How it works (the tour sign-up no longer shows) and the policies. */
import { Suspense, useState } from 'react';
import { lazyRetry } from '../../app/recovery';
import { Sheet } from '../../design/components';
import { SignedOutPanel } from '../auth/AccountGate';
import { LINKS } from '../auth/links';

// Its own chunk (it carries the vault animation): the screen draws without waiting for it, and
// the tap that opens it starts the fetch (12 Dec 2026 user test, speed-03).
const HowItWorks = lazyRetry(() => import('../onboarding/HowItWorks').then((m) => ({ default: m.HowItWorks })));
import '../onboarding/onboarding.css';
import './profile.css';

export default function SignedOutProfile() {
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [opened, setOpened] = useState(false);
  const close = () => setShowHowItWorks(false);
  return (
    <SignedOutPanel title="Profile" line="Sign in to see your account.">
      <nav className="signed-out-links" aria-label="More">
        <button
          type="button"
          onPointerDown={() => void HowItWorks.preload()}
          onClick={() => {
            setOpened(true);
            setShowHowItWorks(true);
          }}
        >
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
          {opened && (
            <Suspense fallback={<span className="spinner tertiary" role="status" aria-label="Loading" />}>
              <HowItWorks mode="sheet" onDone={close} />
            </Suspense>
          )}
        </div>
      </Sheet>
    </SignedOutPanel>
  );
}
