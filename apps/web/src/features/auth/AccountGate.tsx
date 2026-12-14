/**
 * Browse first, sign up only when it matters. Anyone can look at every shelf, pack, odds board and
 * Provable Odds without an account; ripping a pack, adding funds and the personal tabs ask for
 * one. `useRequireAccount()(intent)` runs the intent now for a ready account, otherwise opens one
 * sheet over the current page: sign in or create an account, then the state + 18+ step if it
 * isn't done, then back where the visitor was, and the intent runs once.
 *
 * The intent should only open UI (a sheet, a confirm), never charge: the person signing in may
 * have tapped Rip on a $500 pack minutes ago.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../api/client';
import type { User } from '../../api/types';
import { useApp } from '../../app/model';
import { BalancePill, GlassButton, PrimaryButton, Sheet, SheetBar } from '../../design/components';
import { XMark } from '../rip/icons';
import { EligibilityStep } from '../onboarding/EligibilityStep';
import { AccountStep } from './AccountStep';
import { hasOutcome } from './google';
import { readCodeStep } from './codeStep';
import './auth.css';
import '../onboarding/onboarding.css';

/** Why the sheet opened: its first line. */
export type GateReason = 'rip' | 'funds' | 'verify' | 'account';

type Require = (intent?: () => void, reason?: GateReason) => void;

const Ctx = createContext<Require | null>(null);

export function useRequireAccount(): Require {
  const r = useContext(Ctx);
  if (!r) throw new Error('useRequireAccount outside AccountGate');
  return r;
}

/** The gate where there is one (the dev rip preview has none: then a no-op). */
export function useRequireAccountIfAny(): Require {
  return useContext(Ctx) ?? (() => {});
}

/** Sign-up's one required step is done: a state on file and the Terms accepted (or the older name + birthday + address). */
export function isEligible(user: User): boolean {
  return (user.termsAcceptedAt != null && (user.homeRegion != null || user.address != null)) || (user.legalName != null && user.dateOfBirth != null && user.address != null);
}

/** Signed in, past the state + 18+ step: ripping and adding funds can go ahead. */
export function useAccountReady(): boolean {
  const { phase, user } = useApp();
  return phase === 'signedIn' && user != null && isEligible(user);
}

const session = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

export function AccountGate({ children }: { children: ReactNode }) {
  const app = useApp();
  const ready = app.phase === 'signedIn' && app.user != null && isEligible(app.user);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<GateReason>('account');
  const intent = useRef<(() => void) | null>(null);
  /** Finished (not cancelled): the intent runs once the sheet has gone. */
  const done = useRef(false);
  const finishing = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const require = useCallback<Require>(
    (next, why = 'account') => {
      if (ready) {
        next?.();
        return;
      }
      intent.current = next ?? null;
      done.current = false;
      setError(null);
      setReason(why);
      setOpen(true);
    },
    [ready],
  );

  // A Google sign-in that went the long way (popup blocked) and failed left word for the account
  // step, or this tab was waiting on an emailed code before a reload: open the sheet on it.
  useEffect(() => {
    const store = session();
    if (store && (hasOutcome(store) || readCodeStep(store)) && app.phase === 'signedOut') setOpen(true);
  }, [app.phase]);

  // Signed in and past the state step while the sheet is up: finish sign-up (no tour), get the
  // real balance, and close. The intent runs when the sheet is gone (onExited).
  useEffect(() => {
    if (!open || error || !app.user || !isEligible(app.user) || finishing.current) return;
    finishing.current = true;
    void (async () => {
      try {
        if (!app.user!.onboardedAt) {
          const res = await api.completeOnboarding();
          app.finishOnboarding(res.user);
        }
        await app.refresh();
        done.current = true;
        setOpen(false);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      } finally {
        finishing.current = false;
      }
    })();
  }, [open, app, error]);

  const close = () => {
    intent.current = null;
    done.current = false;
    setOpen(false);
  };
  const exited = () => {
    const run = done.current ? intent.current : null;
    intent.current = null;
    done.current = false;
    run?.();
  };

  const step: 'account' | 'eligibility' | 'finishing' = !app.user ? 'account' : !isEligible(app.user) ? 'eligibility' : 'finishing';

  return (
    <Ctx.Provider value={require}>
      {children}
      <Sheet open={open} onClose={close} onExited={exited} label={step === 'eligibility' ? 'Before you rip' : 'Sign in'} className="gate-sheet">
        <SheetBar
          className="gate-bar"
          trailing={
            <GlassButton icon className="gate-close" aria-label="Close" onClick={close}>
              <XMark size={15} />
            </GlassButton>
          }
        />
        <div className="gate-body">
          {step === 'account' ? (
            <div className="sheet-step" key="account">
              <AccountStep variant="sheet" reason={reason} />
            </div>
          ) : step === 'eligibility' ? (
            <div className="gate-eligibility step-fade" key="eligibility">
              <EligibilityStep onSaved={(user) => app.updateUser(user)} />
            </div>
          ) : (
            <div className="gate-finishing step-fade" key="finishing" aria-busy={error ? undefined : true}>
              {error ? (
                <>
                  <h2 className="t-headline">Couldn’t finish</h2>
                  <p className="acct-error" role="alert">
                    <span>{error}</span>
                  </p>
                  {/* Clearing the error runs the finish again. */}
                  <PrimaryButton onClick={() => setError(null)}>Try again</PrimaryButton>
                </>
              ) : (
                <span className="spinner tertiary" role="status" aria-label="Signing in" />
              )}
            </div>
          )}
        </div>
      </Sheet>
    </Ctx.Provider>
  );
}

/** The header's Sign in pill (where the balance shows once signed in). */
export function SignInPill() {
  const require = useRequireAccount();
  return (
    <button type="button" className="sign-in-pill pressable" onClick={() => require()}>
      Sign in
    </button>
  );
}

/**
 * The header pill: the balance (tap to add funds) once signed in, Sign in before. Adding funds
 * goes through the gate too, so an account that still owes its state + 18+ step does that first.
 */
export function AccountPill({ onAddFunds }: { onAddFunds: () => void }) {
  const app = useApp();
  const require = useRequireAccount();
  if (app.phase === 'signedOut') return <SignInPill />;
  return <BalancePill balance={app.balance} onClick={() => require(onAddFunds, 'funds')} />;
}

/** A personal tab (Collection, Wallet, Profile) while signed out: one line and Sign in. */
export function SignedOutPanel({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  const require = useRequireAccount();
  return (
    <main className="page signed-out-page">
      <h1 className="page-title">{title}</h1>
      <div className="signed-out-panel">
        <p className="signed-out-line">{line}</p>
        <button type="button" className="btn btn-primary" onClick={() => require()}>
          <span>Sign in</span>
        </button>
      </div>
      {children}
    </main>
  );
}
