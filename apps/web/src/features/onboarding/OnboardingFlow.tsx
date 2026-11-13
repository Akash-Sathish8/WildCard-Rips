/**
 * Port of apps/ios/Rip/Features/Onboarding/OnboardingFlow.swift. First run: account, then your
 * state and the 18+ / Terms switch, then how it works, then Packs.
 *
 * Signed out it's the account screen; signed in it's a small navigation stack (push, back) with a
 * progress bar and the Sign out / Delete account menu. Resuming starts at the first missing step
 * with earlier steps behind it (OnboardingStep.first(for:)).
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { User } from '../../api/types';
import { useApp } from '../../app/model';
import { AccountStep } from '../auth/AccountStep';
import { EligibilityStep } from './EligibilityStep';
import { HowItWorks } from './HowItWorks';
import { DeleteAccountDialog, OnboardingBar } from './OnboardingChrome';
import './onboarding.css';

export type OnboardingStep = 'account' | 'eligibility' | 'howItWorks';

/** Sign-up's one required step is done: a state on file and the Terms accepted (or the older name + birthday + address). */
export function isEligible(user: User): boolean {
  return (user.termsAcceptedAt != null && (user.homeRegion != null || user.address != null)) || (user.legalName != null && user.dateOfBirth != null && user.address != null);
}

/** Where to start (or resume) for this user. */
export function firstStep(user: User | null): OnboardingStep {
  if (!user) return 'account';
  return isEligible(user) ? 'howItWorks' : 'eligibility';
}

/** Position in the progress bar. The account step sits outside it. */
const PROGRESS_INDEX: Record<OnboardingStep, number | null> = { account: null, eligibility: 0, howItWorks: 1 };

export default function OnboardingFlow() {
  const { phase } = useApp();
  return (
    <div key={phase === 'signedOut' ? 'out' : 'in'} className="ob-phase">
      {phase === 'signedOut' ? <AccountStep /> : <SignedInFlow />}
    </div>
  );
}

type Pushed = Exclude<OnboardingStep, 'account' | 'eligibility'>;

function SignedInFlow() {
  const app = useApp();
  // Steps already done stay behind the current one, so Back can still reach them.
  const [path, setPath] = useState<Pushed[]>(() => (firstStep(app.user) === 'howItWorks' ? ['howItWorks'] : []));
  const [motion, setMotion] = useState<'push' | 'pop' | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [resume, setResume] = useState(0);
  const top: OnboardingStep = path.at(-1) ?? 'eligibility';

  // After a failed finish and a refresh: start again at the first missing step.
  useEffect(() => {
    if (resume === 0) return;
    setMotion('pop');
    setPath(firstStep(app.user) === 'howItWorks' ? ['howItWorks'] : []);
    // Only on a resume request, with the user that refresh just loaded.
  }, [resume]);

  const signOut = useCallback(() => {
    void app.signOut();
  }, [app]);
  const closeDelete = useCallback(() => setConfirmingDelete(false), []);

  const push = (step: Pushed) => {
    setMotion('push');
    setPath((p) => [...p, step]);
  };
  const pop = () => {
    setMotion('pop');
    setPath((p) => p.slice(0, -1));
  };

  const finish = async () => {
    try {
      const res = await api.completeOnboarding();
      app.finishOnboarding(res.user);
    } catch {
      // The state or the Terms are missing on the server: send them back to fill it in.
      await app.refresh();
      setResume((n) => n + 1);
    }
  };

  const bar = (
    <OnboardingBar
      step={PROGRESS_INDEX[top]}
      onBack={path.length > 0 ? pop : undefined}
      onSignOut={signOut}
      onDelete={() => setConfirmingDelete(true)}
    />
  );

  return (
    <>
      <div key={top} className={`ob-screen ${motion ? `ob-${motion}` : ''}`}>
        {bar}
        {top === 'eligibility' ? (
          <EligibilityStep
            onSaved={(user) => {
              app.updateUser(user);
              push('howItWorks');
            }}
          />
        ) : (
          <HowItWorks mode="onboarding" onDone={finish} />
        )}
      </div>
      <DeleteAccountDialog open={confirmingDelete} onClose={closeDelete} />
    </>
  );
}
