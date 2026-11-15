/**
 * Port of apps/ios/Rip/Features/Onboarding/OnboardingFlow.swift. First run: account, then your
 * state and the 18+ / Terms switch, then how it works, then Packs.
 *
 * Signed out it's the account screen; signed in it's a small navigation stack (push, back) with a
 * progress bar and the Sign out / Delete account menu. Resuming starts at the first missing step
 * with earlier steps behind it (OnboardingStep.first(for:)).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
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
  const now: 'out' | 'in' = phase === 'signedOut' ? 'out' : 'in';
  // Signing in (or out) cross-fades: the new tree fades in over the one it replaces, which stays
  // (inert) until the fade is done, instead of the page showing through for a moment.
  const [seen, setSeen] = useState(now);
  const [under, setUnder] = useState<'out' | 'in' | null>(null);
  if (now !== seen) {
    setSeen(now);
    setUnder(seen);
  }
  const tree = (which: 'out' | 'in') => (which === 'out' ? <AccountStep /> : <SignedInFlow />);
  // Keyed, in one list: the tree being replaced keeps its state as it moves under the new one.
  return [
    under ? (
      <div key={under} className="ob-phase ob-phase-under" inert aria-hidden="true">
        {tree(under)}
      </div>
    ) : null,
    <div
      key={now}
      className="ob-phase"
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setUnder(null);
      }}
    >
      {tree(now)}
    </div>,
  ];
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

  // A push slides the new step in over the old one, which drifts left behind it; a pop slides
  // the top one away to uncover the one under it (UINavigationController). The step on its way
  // out stays (inert) until its animation is done.
  const [seenTop, setSeenTop] = useState(top);
  const [leaving, setLeaving] = useState<{ step: OnboardingStep; motion: 'push' | 'pop' } | null>(null);
  if (top !== seenTop) {
    setSeenTop(top);
    setLeaving(motion ? { step: seenTop, motion } : null);
  }
  const screen = (step: OnboardingStep, className: string, extra?: { inert: boolean; onEnd?: () => void }): ReactNode => (
    <div
      key={step}
      className={`ob-screen ${className}`}
      inert={extra?.inert || undefined}
      aria-hidden={extra?.inert || undefined}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) extra?.onEnd?.();
      }}
    >
      {step === top ? bar : <OnboardingBar step={PROGRESS_INDEX[step]} />}
      {step === 'eligibility' ? (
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
  );
  const current = screen(top, motion ? `ob-${motion}` : '');
  const gone = leaving && leaving.step !== top ? screen(leaving.step, `ob-leave-${leaving.motion}`, { inert: true, onEnd: () => setLeaving(null) }) : null;

  return (
    <>
      {/* Keyed, in one list: a step keeps its state as it goes from current to leaving. */}
      {gone && leaving?.motion === 'push' ? [gone, current] : gone ? [current, gone] : [current]}
      <DeleteAccountDialog open={confirmingDelete} onClose={closeDelete} />
    </>
  );
}
