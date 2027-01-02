/**
 * Browse first, sign up only when it matters. Anyone can look at every shelf, pack, odds board and
 * Provable Odds without an account; ripping a pack, adding funds and the personal tabs ask for
 * one. `useRequireAccount()(intent)` runs the intent now for a ready account, otherwise opens one
 * sheet over the current page: create an account or sign in (two ways in that say which they are and
 * lead to each other, way.ts), then the state + 18+ step if it
 * isn't done, then back where the visitor was, and the intent runs once.
 *
 * The intent should only open UI (a sheet, a confirm), never charge: the person signing in may
 * have tapped Rip on a $500 pack minutes ago.
 */
import { createContext, Suspense, useCallback, useContext, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { api } from '../../api/client';
import type { PackSummary, User } from '../../api/types';
import { PackBox } from '../../art/PackBox';
import { frontOf } from '../../art/items3d';
import { cents, formatMoney } from '../../lib/money';
import { useApp } from '../../app/model';
import { lazyRetry, preloadWhenIdle } from '../../app/recovery';
import { BalancePill, GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { XMark } from '../rip/icons';
import { hasOutcome } from './google';
import { readCodeStep } from './codeStep';
import { clearGate, readReturn, saveGate, type GateReturn } from './gateReturn';
import { readWay, rememberKnown, saveWay, usualWay, type AccountWay } from './way';
import './auth.css';
import '../onboarding/onboarding.css';

/** Why the sheet opened: its first line. */
export type GateReason = 'rip' | 'funds' | 'verify' | 'account';

/** The pack they tapped Rip on: kept in sight through sign-up. */
export type GatePack = Pick<PackSummary, 'name' | 'tier' | 'palette' | 'slug' | 'priceCents' | 'topItems'>;

/** `way`: the button said which (Sign in, Create account). Left out, the likelier one for this browser. */
type Require = (intent?: () => void, reason?: GateReason, pack?: GatePack, way?: AccountWay) => void;

const Ctx = createContext<Require | null>(null);
/** What a sign-in that took the page away was for, until the page has gone on with it. */
const Returning = createContext<MutableRefObject<GateReturn | null> | null>(null);

export function useRequireAccount(): Require {
  const r = useContext(Ctx);
  if (!r) throw new Error('useRequireAccount outside AccountGate');
  return r;
}

/** The gate where there is one (the dev rip preview has none: then a no-op). */
export function useRequireAccountIfAny(): Require {
  return useContext(Ctx) ?? (() => {});
}

/**
 * Go on with what a sign-in was for, when it took the page away (gateReturn.ts). `run` is what the tap
 * did, through the gate again; undefined until the page is ready for it. Like any intent it only opens
 * UI, never a charge. Runs once.
 */
export function useGateReturn(reason: GateReason, run: (() => void) | undefined): void {
  const returning = useContext(Returning);
  const { phase } = useApp();
  useEffect(() => {
    const was = returning?.current;
    if (!run || !returning || !was || was.reason !== reason || phase === 'launching' || phase === 'unreachable') return;
    returning.current = null;
    if (was.path === location.pathname) run();
  });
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

// Only for someone signing in: every first page waited for them too.
const AccountStep = lazyRetry(() => import('./AccountStep').then((m) => ({ default: m.AccountStep })));
const EligibilityStep = lazyRetry(() => import('../onboarding/EligibilityStep').then((m) => ({ default: m.EligibilityStep })));
const wait = (className = '') => <div className={`gate-finishing ${className}`} aria-busy="true"><span className="spinner tertiary" role="status" aria-label="Loading" /></div>;

export function AccountGate({ children }: { children: ReactNode }) {
  const app = useApp();
  const ready = app.phase === 'signedIn' && app.user != null && isEligible(app.user);
  const [open, setOpen] = useState(false);
  const [back] = useState(() => {
    const store = session();
    return store && readReturn(store, location.pathname, hasOutcome(store) || readCodeStep(store) != null);
  });
  const returning = useRef(back);
  const [reason, setReason] = useState<GateReason>(back?.reason ?? 'account');
  const [pack, setPack] = useState<GatePack | null>(null);
  const [way, setWay] = useState<AccountWay>(() => readWay() ?? usualWay());
  const choose = useCallback((next: AccountWay) => {
    setWay(next);
    saveWay(next);
  }, []);
  const intent = useRef<(() => void) | null>(null);
  useEffect(() => preloadWhenIdle([AccountStep, EligibilityStep]), []);
  /** Finished (not cancelled): the intent runs once the sheet has gone. */
  const done = useRef(false);
  const finishing = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const require = useCallback<Require>(
    (next, why = 'account', forPack, asked) => {
      const store = session();
      if (ready) {
        if (store) clearGate(store);
        next?.();
        return;
      }
      if (store) saveGate(store, { reason: why, path: location.pathname });
      intent.current = next ?? null;
      done.current = false;
      setError(null);
      setReason(why);
      setPack(forPack ?? null);
      // Signed in already (only the state step left): how they came in stays as it was.
      // Past pulls are an account's own: whoever wants to check them has one.
      if (app.phase !== 'signedIn') choose(asked ?? (why === 'verify' ? 'signin' : usualWay()));
      setOpen(true);
    },
    [ready, app.phase, choose],
  );

  useEffect(() => {
    if (app.phase === 'signedIn') rememberKnown();
  }, [app.phase]);

  // A Google sign-in that went the long way (popup blocked) and failed left word for the account
  // step, or this tab was waiting on an emailed code before a reload: open the sheet on it.
  useEffect(() => {
    const store = session();
    if (store && (hasOutcome(store) || readCodeStep(store)) && app.phase === 'signedOut') setOpen(true);
  }, [app.phase]);

  // Back from Google with a new account, from a plain Sign in: no page has anything to go on with, but
  // the state step is still theirs to do, as it is when the page never left.
  useEffect(() => {
    if (returning.current?.reason !== 'account' || !app.user) return;
    returning.current = null;
    if (!ready) require();
  }, [app.user, ready, require]);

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

  const forget = () => {
    returning.current = null;
    saveWay(null);
    const store = session();
    if (store) clearGate(store);
  };
  const close = () => {
    forget();
    intent.current = null;
    done.current = false;
    setOpen(false);
  };
  const exited = () => {
    if (done.current) forget();
    const run = done.current ? intent.current : null;
    intent.current = null;
    done.current = false;
    run?.();
  };

  const step: 'account' | 'eligibility' | 'finishing' = !app.user ? 'account' : !isEligible(app.user) ? 'eligibility' : 'finishing';

  return (
    <Ctx.Provider value={require}>
      <Returning.Provider value={returning}>{children}</Returning.Provider>
      <Sheet open={open} onClose={close} onExited={exited} label={step === 'eligibility' ? 'Before you rip' : way === 'signup' ? 'Create account' : 'Sign in'} className="gate-sheet">
        <SheetBar
          className="gate-bar"
          trailing={
            <GlassButton icon className="gate-close" aria-label="Close" onClick={close}>
              <XMark size={15} />
            </GlassButton>
          }
        />
        {pack && <GatePackBar pack={pack} step={step === 'account' ? 0 : step === 'eligibility' ? 1 : 2} />}
        <div className="gate-body">
          {step === 'account' ? (
            <div className="sheet-step" key="account">
              {/* As tall as the step: the sheet doesn't jump under a finger when it arrives. */}
              <Suspense fallback={wait('for-account')}>
                <AccountStep variant="sheet" reason={reason} way={way} onWay={choose} />
              </Suspense>
            </div>
          ) : step === 'eligibility' ? (
            <div className="gate-eligibility step-fade" key="eligibility">
              <Suspense fallback={wait()}>
                <EligibilityStep onSaved={(user) => app.updateUser(user)} notice={readWay() === 'signin' ? <NewAccountNotice onOther={() => choose('signin')} /> : null} />
              </Suspense>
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

/**
 * They came to sign in, and there was no finished account behind it (another Google account, another
 * email): said here, with the way back, rather than leaving them wondering where their items went.
 */
function NewAccountNotice({ onOther }: { onOther: () => void }) {
  const app = useApp();
  const [failed, setFailed] = useState(false);
  const other = async () => {
    setFailed(false);
    if (await app.signOut()) onOther();
    else setFailed(true);
  };
  return (
    <div className="gate-new">
      <p>
        <strong>{app.user?.email}</strong> isn’t set up yet.
      </p>
      <button type="button" className="acct-link" onClick={() => void other()}>
        Use a different account
      </button>
      {failed && <p role="alert">Couldn’t sign out. Check your connection and try again.</p>}
    </div>
  );
}

const STEPS = ['Account', 'State', 'Pay'] as const;

/** What the sign-up is for, and how much of it is left. */
function GatePackBar({ pack, step }: { pack: GatePack; step: 0 | 1 | 2 }) {
  return (
    <div className="gate-pack">
      <div className="gate-pack-row">
        <span className="gate-pack-box" aria-hidden="true">
          <PackBox pack={pack} front={frontOf(pack.topItems)} style={{ width: '100%' }} />
        </span>
        <span className="gate-pack-text">
          <span className="gate-pack-name">{pack.name}</span>
          <span className="gate-pack-price">{formatMoney(cents(pack.priceCents))}</span>
        </span>
      </div>
      <ol className="gate-steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((name, i) => (
          <li key={name} className={i < step ? 'done' : undefined} aria-current={i === step ? 'step' : undefined}>
            {name}
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Sign in and Create account, side by side (where the balance shows once signed in). On a wide screen
 * they are in the top bar, on every page (`nav`); on a phone, in the page's own corner.
 */
export function AccountButtons({ place }: { place: 'nav' | 'page' | 'panel' }) {
  const require = useRequireAccount();
  return (
    <div className={`auth-pair in-${place}`}>
      <button type="button" className="sign-in-link pressable" onClick={() => require(undefined, 'account', undefined, 'signin')}>
        Sign in
      </button>
      <button type="button" className="sign-in-pill pressable" onClick={() => require(undefined, 'account', undefined, 'signup')}>
        Create account
      </button>
    </div>
  );
}

/**
 * The header pill: the balance (tap to add funds) once signed in, Sign in and Create account before. Adding funds
 * goes through the gate too, so an account that still owes its state + 18+ step does that first.
 */
export function AccountPill({ onAddFunds }: { onAddFunds: () => void }) {
  const app = useApp();
  const require = useRequireAccount();
  if (app.phase === 'signedOut') return <AccountButtons place="page" />;
  return <BalancePill balance={app.balance} onClick={() => require(onAddFunds, 'funds')} />;
}

/** A personal tab (Collection, Wallet, Profile) while signed out: what it's for, and both ways in. */
export function SignedOutPanel({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  const require = useRequireAccount();
  return (
    <main className="page signed-out-page">
      <h1 className="page-title">{title}</h1>
      <div className="signed-out-panel">
        <p className="signed-out-line">{line}</p>
        <div className="signed-out-actions">
          <PrimaryButton type="button" onClick={() => require(undefined, 'account', undefined, 'signup')}>Create account</PrimaryButton>
          <SecondaryButton type="button" onClick={() => require(undefined, 'account', undefined, 'signin')}>Sign in</SecondaryButton>
        </div>
      </div>
      {children}
    </main>
  );
}
