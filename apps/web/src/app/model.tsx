/**
 * App-wide session state: who is signed in, their balance and fairness seed. Ported from
 * apps/ios/Rip/App/AppModel.swift. The session itself is an httpOnly cookie, so "signed in"
 * is whatever GET /me says.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, setCatalogShared, setTermsRequiredHandler, setUnauthenticatedHandler } from '../api/client';
import { ensureDeviceClientSeed } from '../features/fairness/deviceSeed';
import { forgetCreator } from '../lib/creator';
import { confirmSignOut } from '../lib/signOut';
import type { FairnessState, User } from '../api/types';
import { cents, type Cents } from '../lib/money';
import { WATCH_DELAYS_MS, watchCredit } from '../lib/creditWait';
import { IN_FLIGHT_MS, clearDepositInFlight, readDepositInFlight, saveDepositInFlight } from '../features/wallet/pendingDeposit';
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
  /**
   * A deposit paid (or maybe paid) and not credited yet: kept on this device and watched until it's
   * credited or failed, across reloads. Add funds says it's processing meanwhile.
   */
  watchDeposit(id: string): void;
  /** That deposit was seen credited or failed elsewhere (the sheet's own wait, /wallet/return). */
  depositSettled(id: string): void;
  /** The deposit in flight, if any (cleared after IN_FLIGHT_MS even if nothing was heard). */
  depositInFlight: string | null;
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
  const [inFlight, setInFlight] = useState<{ id: string; since: number } | null>(null);
  // Read by callbacks a sheet holds on to across a payment (its `app` from before the payment).
  const inFlightRef = useRef(inFlight);
  inFlightRef.current = inFlight;
  const userRef = useRef(user);
  userRef.current = user;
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
    // Not the want list just asked for by whoever is here now: its key says whose it is.
    qc.removeQueries({ predicate: ({ queryKey: [name, of] }) => !CATALOG_QUERIES.includes(String(name)) && !(name === 'wants' && viewer !== null && of === viewer) });
    for (const key of CATALOG_QUERIES) void qc.invalidateQueries({ queryKey: [key] });
  }, [viewer, phase, qc]);

  // For the next visit's first screen (public/early.js): signed in, the shelf stands a line higher.
  useEffect(() => {
    if (phase !== 'signedIn' && phase !== 'signedOut') return;
    try {
      if (phase === 'signedIn') localStorage.setItem('rip.in', '1');
      else localStorage.removeItem('rip.in');
    } catch {
      // Private mode: the next first screen starts a line low.
    }
  }, [phase]);

  const clearSession = useCallback(() => {
    setUser(null);
    setBalanceState(0n);
    setFairness(null);
    setPhase('signedOut');
  }, []);

  const applyMe = useCallback(
    (me: Awaited<ReturnType<typeof api.me>>) => {
      // Asked for without the cookie, and this account has a catalog of its own: again, with it. The
      // other way round (a first visit, asked with it) the answer was already the shared one.
      if (setCatalogShared(me.catalogShared === true) && me.catalogShared !== true) for (const key of CATALOG_QUERIES) void qc.invalidateQueries({ queryKey: [key] });
      setUser(me.user);
      setBalanceState(cents(me.balanceCents));
      setFairness(me.fairness);
      // A new pair is on the server's stand-in seed: send this device's own for the hash just shown.
      void ensureDeviceClientSeed(me.fairness, api.setDeviceClientSeed).then((own) => {
        if (own) setFairness((cur) => (cur?.serverSeedHash === own.serverSeedHash ? own : cur));
      });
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

  /** Watch a deposit in flight until it's credited or failed (resumed: ask at once, it may have landed). */
  const watch = useCallback((id: string, since: number, resumed: boolean) => {
    depositWatch.current?.abort();
    const ctl = new AbortController();
    depositWatch.current = ctl;
    inFlightRef.current = { id, since };
    setInFlight({ id, since });
    void watchCredit({
      stopped: () => ctl.signal.aborted,
      status: async () => {
        const res = await api.depositStatus(id).catch(() => null);
        return res ? { status: res.deposit.status, balanceCents: res.balanceCents } : null;
      },
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      delays: resumed ? [0, ...WATCH_DELAYS_MS] : WATCH_DELAYS_MS,
      onCredited: (b) => {
        setBalanceState(cents(b));
        setHoldingsVersion((v) => v + 1);
      },
    }).then((out) => {
      if (out !== 'credited' && out !== 'failed') return;
      clearDepositInFlight(id);
      setInFlight((f) => (f?.id === id ? null : f));
    });
  }, []);

  // Signed in (again, or after a reload): carry on watching a deposit this device paid and hasn't
  // seen credited. Signed out: stop, and say nothing about another account's deposit.
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) {
      depositWatch.current?.abort();
      setInFlight(null);
      return;
    }
    const saved = readDepositInFlight(userId);
    if (saved) watch(saved.depositId, saved.since, true);
  }, [userId, watch]);

  // Nothing heard for IN_FLIGHT_MS: Add funds offers paying again (the server's own check has
  // credited it or told ops by then). The watch, if still running, still updates the balance.
  useEffect(() => {
    if (!inFlight) return;
    const t = setTimeout(
      () => {
        if (userId) readDepositInFlight(userId);
        setInFlight((f) => (f?.id === inFlight.id ? null : f));
      },
      Math.max(0, inFlight.since + IN_FLIGHT_MS - Date.now()),
    );
    return () => clearTimeout(t);
  }, [inFlight, userId]);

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
        forgetCreator();
        clearSession();
      },
      setBalance: setBalanceState,
      applyBalance(b) {
        setBalanceState(b);
        setHoldingsVersion((v) => v + 1);
      },
      holdingsChanged: () => setHoldingsVersion((v) => v + 1),
      applyFairness: setFairness,
      /** A payment went through (or may have) but wasn't credited yet: keep checking, past the server's own 10-minute check. */
      watchDeposit(id) {
        const current = inFlightRef.current;
        const since = current?.id === id ? current.since : Date.now();
        const u = userRef.current;
        if (u) saveDepositInFlight({ depositId: id, userId: u.id, since });
        watch(id, since, false);
      },
      depositSettled(id) {
        clearDepositInFlight(id);
        if (inFlightRef.current?.id !== id) return;
        depositWatch.current?.abort();
        inFlightRef.current = null;
        setInFlight(null);
      },
      depositInFlight: inFlight?.id ?? null,
    }),
    [phase, user, balance, fairness, holdingsVersion, refresh, clearSession, applyMe, inFlight?.id, watch],
  );

  return <Ctx.Provider value={model}>{children}</Ctx.Provider>;
}
