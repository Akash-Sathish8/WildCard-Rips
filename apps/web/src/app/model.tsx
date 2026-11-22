/**
 * App-wide session state: who is signed in, their balance and fairness seed. Ported from
 * apps/ios/Rip/App/AppModel.swift. The session itself is an httpOnly cookie, so "signed in"
 * is whatever GET /me says.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, setTermsRequiredHandler, setUnauthenticatedHandler } from '../api/client';
import type { FairnessState, User } from '../api/types';
import { cents, type Cents } from '../lib/money';

/** `onboarding`: signed in, but eligibility or the explainer is still to do. `unreachable`: /me failed for a reason other than 401. */
export type Phase = 'launching' | 'signedOut' | 'onboarding' | 'signedIn' | 'unreachable';

export interface AppModel {
  phase: Phase;
  user: User | null;
  balance: Cents;
  fairness: FairnessState | null;
  /** Bumped after anything that changes holdings, so lists refetch. */
  holdingsVersion: number;
  refresh(): Promise<void>;
  retryLaunch(): Promise<void>;
  didSignIn(user: User): Promise<void>;
  updateUser(user: User): void;
  finishOnboarding(user: User): void;
  signOut(): Promise<void>;
  deleteAccount(expected: { expectedBalanceCents: string; expectedItems: number }): Promise<void>;
  setBalance(balance: Cents): void;
  applyBalance(balance: Cents): void;
  holdingsChanged(): void;
  applyFairness(f: FairnessState): void;
  watchDeposit(id: string): void;
}

const Ctx = createContext<AppModel | null>(null);

export function useApp(): AppModel {
  const m = useContext(Ctx);
  if (!m) throw new Error('useApp outside AppProvider');
  return m;
}

const phaseFor = (user: User | null): Phase => (!user ? 'signedOut' : user.onboardedAt ? 'signedIn' : 'onboarding');

export function AppProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('launching');
  const [user, setUser] = useState<User | null>(null);
  const [balance, setBalanceState] = useState<Cents>(0n);
  const [fairness, setFairness] = useState<FairnessState | null>(null);
  const [holdingsVersion, setHoldingsVersion] = useState(0);
  const depositWatch = useRef<AbortController | null>(null);

  const clearSession = useCallback(() => {
    setUser(null);
    setBalanceState(0n);
    setFairness(null);
    setPhase('signedOut');
  }, []);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me.user);
      setBalanceState(cents(me.balanceCents));
      setFairness(me.fairness);
      setPhase(phaseFor(me.user));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) clearSession();
      else setPhase((p) => (p === 'launching' ? 'unreachable' : p));
    }
  }, [clearSession]);

  useEffect(() => {
    // A signed-in request came back 401 partway through: the session expired or was revoked.
    setUnauthenticatedHandler(() => setPhase((p) => (p === 'signedIn' || p === 'onboarding' || p === 'unreachable' ? 'signedOut' : p)));
    // The Terms changed under an open app: refresh the user, and App shows the update screen.
    setTermsRequiredHandler(() => void refresh());
    void refresh();
    // Back in the foreground: the balance may have moved (a deposit credited late).
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      setUnauthenticatedHandler(null);
      setTermsRequiredHandler(null);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const model = useMemo<AppModel>(
    () => ({
      phase,
      user,
      balance,
      fairness,
      holdingsVersion,
      refresh,
      async retryLaunch() {
        setPhase('launching');
        await refresh();
      },
      async didSignIn(u) {
        // In at once on the user the sign-in returned; balance and seed follow from /me. If that
        // fails the user is still signed in (the cookie is set), and the next refresh catches up.
        setUser(u);
        setPhase(phaseFor(u));
        void refresh();
      },
      updateUser: setUser,
      finishOnboarding(u) {
        setUser(u);
        setPhase('signedIn');
      },
      async signOut() {
        await api.logout().catch(() => undefined);
        clearSession();
      },
      async deleteAccount(expected) {
        await api.deleteAccount(expected);
        clearSession();
      },
      setBalance: setBalanceState,
      applyBalance(b) {
        setBalanceState(b);
        setHoldingsVersion((v) => v + 1);
      },
      holdingsChanged: () => setHoldingsVersion((v) => v + 1),
      applyFairness: setFairness,
      /** A payment went through but wasn't credited yet: keep checking for two minutes. */
      watchDeposit(id) {
        depositWatch.current?.abort();
        const ctl = new AbortController();
        depositWatch.current = ctl;
        void (async () => {
          for (let i = 0; i < 40 && !ctl.signal.aborted; i++) {
            await new Promise((r) => setTimeout(r, 3000));
            if (ctl.signal.aborted) return;
            const res = await api.depositStatus(id).catch(() => null);
            if (!res) continue;
            if (res.deposit.status === 'succeeded') {
              setBalanceState(cents(res.balanceCents));
              setHoldingsVersion((v) => v + 1);
              return;
            }
            if (res.deposit.status === 'failed') return;
          }
        })();
      },
    }),
    [phase, user, balance, fairness, holdingsVersion, refresh, clearSession],
  );

  return <Ctx.Provider value={model}>{children}</Ctx.Provider>;
}
