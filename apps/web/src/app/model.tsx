/**
 * App-wide session state: who is signed in, their balance and fairness seed. Ported from
 * apps/ios/Rip/App/AppModel.swift. The session itself is an httpOnly cookie, so "signed in"
 * is whatever GET /me says.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, setCatalogShared, setTermsRequiredHandler, setUnauthenticatedHandler } from '../api/client';
import { confirmSignOut } from '../lib/signOut';
import type { FairnessState, User } from '../api/types';
import { cents, type Cents } from '../lib/money';
import { reportSignInNotKept } from './problems';

/** `onboarding`: signed in, but eligibility or the explainer is still to do. `unreachable`: /me failed for a reason other than 401. */
/** Signed in, but the browser didn't keep the session cookie (the next request was signed out). */
export const SESSION_NOT_KEPT_MESSAGE = "Couldn't keep you signed in. Allow cookies, or open this in Safari or Chrome.";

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
  /**
   * Ends the session on the server, then here. False when the server never confirmed: still signed
   * in (say so). `anyway`: clear this screen regardless, for "Sign in again", where the person signs
   * in on the spot and the new session replaces the old cookie.
   */
  signOut(opts?: { anyway?: boolean }): Promise<boolean>;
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

/** The catalog's queries: the same for every viewer, so they're asked again on a change, never dropped. */
const CATALOG_QUERIES = ['packs', 'pack', 'categories'];

const phaseFor = (user: User | null): Phase => (!user ? 'signedOut' : user.onboardedAt ? 'signedIn' : 'onboarding');

export function AppProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('launching');
  const [user, setUser] = useState<User | null>(null);
  const [balance, setBalanceState] = useState<Cents>(0n);
  const [fairness, setFairness] = useState<FairnessState | null>(null);
  const [holdingsVersion, setHoldingsVersion] = useState(0);
  const depositWatch = useRef<AbortController | null>(null);
  const qc = useQueryClient();

  // Signing in or out changes what the catalog shows: an admin or a flagged tester sees more
  // categories, and a pack's fairness seed is the user's. The browsing lists load again for
  // whoever is here now. Not at launch, and not on the repeated 401s of a visitor's refresh.
  const viewer = user?.id ?? null;
  const lastViewer = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (phase === 'launching') return;
    const before = lastViewer.current;
    lastViewer.current = viewer;
    if (before === undefined || before === viewer) return;
    // Anything personal (collection, wallet, pulls) belonged to whoever was here before.
    qc.removeQueries({ predicate: (q) => !CATALOG_QUERIES.includes(String(q.queryKey[0])) });
    for (const key of CATALOG_QUERIES) void qc.invalidateQueries({ queryKey: [key] });
  }, [viewer, phase, qc]);

  const clearSession = useCallback(() => {
    setUser(null);
    setBalanceState(0n);
    setFairness(null);
    setPhase('signedOut');
  }, []);

  const applyMe = useCallback(
    (me: Awaited<ReturnType<typeof api.me>>) => {
      // Asked for with the wrong credentials so far (an admin's own, or the shared one): again.
      if (setCatalogShared(me.catalogShared === true)) for (const key of CATALOG_QUERIES) void qc.invalidateQueries({ queryKey: [key] });
      setUser(me.user);
      setBalanceState(cents(me.balanceCents));
      setFairness(me.fairness);
      setPhase(phaseFor(me.user));
    },
    [qc],
  );

  const refresh = useCallback(async () => {
    try {
      applyMe(await api.me());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) clearSession();
      else setPhase((p) => (p === 'launching' ? 'unreachable' : p));
    }
  }, [clearSession, applyMe]);

  useEffect(() => {
    // A signed-in request came back 401 partway through: the session expired or was revoked.
    // The user goes too: with it kept, Sign in found an "account" and closed again at once
    // (12 Dec 2026 user test, chaos-07).
    setUnauthenticatedHandler(() => {
      setPhase((p) => (p === 'signedIn' || p === 'onboarding' || p === 'unreachable' ? 'signedOut' : p));
      setUser(null);
      setBalanceState(0n);
    });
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
        // Ask /me before closing the sheet: it proves the browser kept the session cookie. When
        // one doesn't (cookies blocked, an in-app browser, a Safari change like 2026-12-13), the
        // player is told on the sheet, not bounced back to Sign in a moment later, and ops hear.
        try {
          applyMe(await api.me());
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            clearSession();
            reportSignInNotKept();
            throw new ApiError(401, 'SESSION_NOT_KEPT', SESSION_NOT_KEPT_MESSAGE);
          }
          // Couldn't check (offline, busy): in on the user the sign-in returned; the next refresh catches up.
          setUser(u);
          setPhase(phaseFor(u));
        }
      },
      updateUser: setUser,
      finishOnboarding(u) {
        setUser(u);
        setPhase('signedIn');
      },
      async signOut(opts) {
        const ok = await confirmSignOut(() => api.logout(), (ms) => new Promise((r) => setTimeout(r, ms)));
        if (ok || opts?.anyway) clearSession();
        return ok;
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
    [phase, user, balance, fairness, holdingsVersion, refresh, clearSession, applyMe],
  );

  return <Ctx.Provider value={model}>{children}</Ctx.Provider>;
}
