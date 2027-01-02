/**
 * App-wide session state: who is signed in, their balance and fairness seed. Ported from
 * apps/ios/Rip/App/AppModel.swift. The session itself is an httpOnly cookie, so "signed in"
 * is whatever GET /me says.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, setAccountChangedHandler, setCatalogShared, setPageUser, setTermsRequiredHandler, setUnauthenticatedHandler } from '../api/client';
import { ensureDeviceClientSeed } from '../features/fairness/deviceSeed';
import { forgetCreator } from '../lib/creator';
import { confirmSignOut } from '../lib/signOut';
import { announceSignOut, onSignOutElsewhere } from '../lib/signedOutElsewhere';
import type { FairnessState, User } from '../api/types';
import { cents, type Cents } from '../lib/money';
import { WATCH_DELAYS_MS, depositStands, watchCredit } from '../lib/creditWait';
import { IN_FLIGHT_MS, clearDepositInFlight, readDepositInFlight, saveDepositInFlight } from '../features/wallet/pendingDeposit';
import { reportSignInNotKept } from './problems';

/** `onboarding`: signed in, but eligibility or the explainer is still to do. `unreachable`: /me failed for a reason other than 401. */
/** Signed in, but the browser didn't keep the session cookie (the next request was signed out). */
export const SESSION_NOT_KEPT_MESSAGE = "Couldn't keep you signed in. Allow cookies, or open this in Safari or Chrome.";

export type Phase = 'launching' | 'signedOut' | 'onboarding' | 'signedIn' | 'unreachable';

export interface AppModel {
  phase: Phase;
  user: User | null;
  /** Whose screens these are: still theirs once their session has ended, until they sign out or someone else signs in. Whatever a screen sends or keeps is theirs. */
  pageUser: string | undefined;
  balance: Cents;
  fairness: FairnessState | null;
  /** Bumped after anything that changes holdings, so lists refetch. */
  holdingsVersion: number;
  /** Ask who is signed in and what they have. `refused`: what to say if it's someone else now. */
  refresh(refused?: string): Promise<void>;
  /** Goes up when another account takes this page over (signed in in another tab): every screen starts again. */
  takeovers: number;
  /** Said once, after that. */
  takeoverNotice: string | null;
  dismissTakeover(): void;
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
  /** `whose`: who asked for it. Someone else here by the time it comes keeps their own. */
  applyFairness(f: FairnessState, whose: string | undefined): void;
  /**
   * A deposit paid (or being paid, or maybe paid) and not credited yet: kept on this device and watched until it's
   * credited or failed, across reloads. Add funds says it's processing meanwhile. `payer`: who paid, as
   * it was at the tap. Someone else signed in since sees nothing of it; it waits for the payer.
   * `chargeId`: the wallet charge about to be sent. If that is declined, it's over.
   */
  watchDeposit(id: string, payer: string | undefined, chargeId?: string): void;
  /** That deposit was seen credited or failed elsewhere (the sheet's own wait, /wallet/return). `declined`: and nobody has said so yet. */
  depositSettled(id: string, payer: string | undefined, declined?: boolean): void;
  /** The deposit in flight, if any (cleared after IN_FLIGHT_MS even if nothing was heard). */
  depositInFlight: string | null;
  /** The payment last in flight was declined, and the player hasn't been told: Add funds says so. */
  depositDeclined: boolean;
  declineSaid(): void;
}

const Ctx = createContext<AppModel | null>(null);

export function useApp(): AppModel {
  const m = useContext(Ctx);
  if (!m) throw new Error('useApp outside AppProvider');
  return m;
}

/** The catalog's queries: the same for every viewer, so they're asked again on a change, never dropped. */
const CATALOG_QUERIES = ['packs', 'pack', 'categories'];

const TAKEN_OVER = 'Another account is signed in now. Sign back in to carry on.';

const phaseFor = (user: User | null): Phase => (!user ? 'signedOut' : user.onboardedAt ? 'signedIn' : 'onboarding');

export function AppProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('launching');
  const [user, setUser] = useState<User | null>(null);
  const [balance, setBalanceState] = useState<Cents>(0n);
  const [fairness, setFairness] = useState<FairnessState | null>(null);
  const [holdingsVersion, setHoldingsVersion] = useState(0);
  const depositWatch = useRef<AbortController | null>(null);
  const [inFlight, setInFlight] = useState<{ id: string; since: number; chargeId?: string } | null>(null);
  const [depositDeclined, setDepositDeclined] = useState(false);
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
  // Whose screens these are: kept through a session that ends, until they sign out themselves.
  const owner = useRef<string | null>(null);
  const pageUser = user?.id ?? owner.current ?? undefined;
  // Before any screen's effects can send something.
  setPageUser(pageUser ?? null);
  const refused = useRef<string | null>(null);
  const [takeovers, setTakeovers] = useState(0);
  const [takeoverNotice, setTakeoverNotice] = useState<string | null>(null);
  // Before paint, so a tap never lands on one account's screen as another.
  useLayoutEffect(() => {
    if (phase === 'launching') return;
    const before = lastViewer.current;
    lastViewer.current = viewer;
    if (viewer !== null) {
      // Nothing one player opened, typed or paid for carries on as someone else.
      if (owner.current !== null && owner.current !== viewer) {
        setTakeovers((n) => n + 1);
        if (before || refused.current) setTakeoverNotice(refused.current ?? TAKEN_OVER);
        refused.current = null;
      }
      owner.current = viewer;
    }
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
    userRef.current = null;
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
      // At once, not at the next draw: an answer about the last one's money can land in between.
      userRef.current = me.user;
      setUser(me.user);
      setBalanceState(cents(me.balanceCents));
      setFairness(me.fairness);
      // A new pair is on the server's stand-in seed: send this device's own for the hash just shown.
      void ensureDeviceClientSeed(me.fairness, (seed, hash) => api.setDeviceClientSeed(seed, hash, me.user.id)).then((own) => {
        if (own) setFairness((cur) => (cur?.serverSeedHash === own.serverSeedHash ? own : cur));
      });
      setPhase(phaseFor(me.user));
    },
    [qc],
  );

  /**
   * GET /me, in the order asked: an answer that comes after a later one's is old news (it may be about
   * whoever was here before), and is dropped. One that fails says nothing, so an earlier answer still counts.
   */
  const asked = useRef(0);
  const heard = useRef(0);
  const askMe = useCallback(async () => {
    const n = ++asked.current;
    const news = () => {
      if (n < heard.current) return false;
      heard.current = n;
      return true;
    };
    try {
      const me = await api.me();
      return { me: news() ? me : null };
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return { me: null, signedOut: news() };
      throw err;
    }
  }, []);
  /** Signed in or out here: nothing asked before says who is here now. */
  const forgetAsked = () => (heard.current = ++asked.current);

  const refresh = useCallback(async (why?: string) => {
    if (why) refused.current = why;
    try {
      const { me, signedOut } = await askMe();
      if (me && me.user.id === userRef.current?.id) refused.current = null;
      if (me) applyMe(me);
      else if (signedOut) clearSession();
    } catch {
      setPhase((p) => (p === 'launching' ? 'unreachable' : p));
      if (why) refused.current = null;
    }
  }, [askMe, clearSession, applyMe]);

  // Signed out in another tab: this one too, at once, not at its next /me. Whoever signed out
  // meant it, so their screens start again (an open rip's ship sheet shows their address), and
  // the layout effect above drops everything personal before the next paint.
  useEffect(
    () =>
      onSignOutElsewhere(() => {
        owner.current = null;
        forgetAsked();
        clearSession();
        setTakeovers((n) => n + 1);
      }),
    [clearSession],
  );

  useEffect(() => {
    // A signed-in request came back 401 partway through: the session expired or was revoked.
    // The user goes too: with it kept, Sign in found an "account" and closed again at once
    // (12 Dec 2026 user test, chaos-07).
    setUnauthenticatedHandler(() => {
      setPhase((p) => (p === 'signedIn' || p === 'onboarding' || p === 'unreachable' ? 'signedOut' : p));
      userRef.current = null;
      setUser(null);
      setBalanceState(0n);
    });
    // The Terms changed under an open app: refresh the user, and App shows the update screen.
    setTermsRequiredHandler(() => void refresh());
    // Something this page sent was refused: someone else is signed in now, and the page becomes theirs.
    setAccountChangedHandler((message) => void refresh(message));
    void refresh();
    // Back in the foreground: the balance may have moved (a deposit credited late).
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      setUnauthenticatedHandler(null);
      setTermsRequiredHandler(null);
      setAccountChangedHandler(null);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  /** Watch a deposit in flight until it's credited or failed (resumed: ask at once, it may have landed). */
  const watch = useCallback((id: string, payer: string, since: number, resumed: boolean, chargeId?: string) => {
    depositWatch.current?.abort();
    const ctl = new AbortController();
    depositWatch.current = ctl;
    inFlightRef.current = { id, since, chargeId };
    setInFlight(inFlightRef.current);
    setDepositDeclined(false);
    void watchCredit({
      stopped: () => ctl.signal.aborted,
      status: async () => {
        const res = await api.depositStatus(id).catch(() => null);
        return res ? depositStands(res, chargeId) : null;
      },
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      delays: resumed ? [0, ...WATCH_DELAYS_MS] : WATCH_DELAYS_MS,
      onCredited: (b) => {
        if (userRef.current?.id !== payer) return;
        setBalanceState(cents(b));
        setHoldingsVersion((v) => v + 1);
      },
    }).then((out) => {
      if (out !== 'credited' && out !== 'failed' && out !== 'declined') return;
      if (out === 'declined') setDepositDeclined(true);
      clearDepositInFlight(id, payer);
      setInFlight((f) => (f?.id === id ? null : f));
    });
  }, []);

  // Signed in (again, or after a reload): carry on watching a deposit this device paid and hasn't
  // seen credited. Signed out, or someone else: stop, and say nothing about another account's deposit.
  const userId = user?.id ?? null;
  useEffect(() => {
    const saved = userId ? readDepositInFlight(userId) : null;
    if (saved) return watch(saved.depositId, saved.userId, saved.since, true, saved.chargeId);
    depositWatch.current?.abort();
    setInFlight(null);
    setDepositDeclined(false);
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

  // An answer that comes after someone else signed in is about the last one's money, not theirs.
  const setBalance = useCallback((b: Cents) => {
    if ((userRef.current?.id ?? null) === userId) setBalanceState(b);
  }, [userId]);

  // Likewise a saved name or address, answered late.
  const updateUser = useCallback((u: User) => setUser((now) => (now?.id === u.id ? u : now)), []);

  const model = useMemo<AppModel>(
    () => ({
      phase,
      user,
      pageUser,
      balance,
      fairness,
      holdingsVersion,
      refresh,
      takeovers,
      takeoverNotice,
      dismissTakeover: () => setTakeoverNotice(null),
      async retryLaunch() {
        setPhase('launching');
        await refresh();
      },
      async didSignIn(u) {
        // Ask /me before closing the sheet: it proves the browser kept the session cookie. When
        // one doesn't (cookies blocked, an in-app browser, a Safari change like 2026-12-13), the
        // player is told on the sheet, not bounced back to Sign in a moment later, and ops hear.
        forgetAsked();
        let now: Awaited<ReturnType<typeof askMe>>;
        try {
          now = await askMe();
          if (now.me) applyMe(now.me);
        } catch {
          // Couldn't check (offline, busy): in on the user the sign-in returned; the next refresh catches up.
          userRef.current = u;
          setUser(u);
          setPhase(phaseFor(u));
          return;
        }
        if (now.signedOut) {
          clearSession();
          reportSignInNotKept();
          throw new ApiError(401, 'SESSION_NOT_KEPT', SESSION_NOT_KEPT_MESSAGE);
        }
      },
      updateUser,
      finishOnboarding(u) {
        if (userRef.current?.id !== u.id) return;
        setUser(u);
        setPhase('signedIn');
      },
      async signOut(opts) {
        const ok = await confirmSignOut(() => api.logout(), (ms) => new Promise((r) => setTimeout(r, ms)));
        // Signed out on purpose: whoever is next starts from where the page is.
        if (ok && !opts?.anyway) owner.current = null;
        if (ok || opts?.anyway) {
          forgetAsked();
          clearSession();
        }
        if (ok) announceSignOut();
        return ok;
      },
      async deleteAccount(expected) {
        await api.deleteAccount(expected);
        forgetCreator();
        owner.current = null;
        forgetAsked();
        clearSession();
        announceSignOut();
      },
      setBalance,
      applyBalance(b) {
        setBalance(b);
        setHoldingsVersion((v) => v + 1);
      },
      holdingsChanged: () => setHoldingsVersion((v) => v + 1),
      applyFairness(f, whose) {
        if (userRef.current?.id === whose) setFairness(f);
      },
      /** A payment went through (or may have) but wasn't credited yet: keep checking, past the server's own 10-minute check. */
      watchDeposit(id, payer, chargeId) {
        if (!payer) return;
        const before = readDepositInFlight(payer) ?? { depositId: inFlightRef.current?.id, since: inFlightRef.current?.since, chargeId: inFlightRef.current?.chargeId };
        // The same payment, further along: since when and which charge are kept. Another charge starts again.
        const same = before.depositId === id && (chargeId === undefined || before.chargeId === chargeId);
        const now = { since: (same && before.since) || Date.now(), chargeId: same ? before.chargeId : chargeId };
        saveDepositInFlight({ depositId: id, userId: payer, ...now });
        if (userRef.current?.id === payer) watch(id, payer, now.since, false, now.chargeId);
      },
      depositSettled(id, payer, declined = false) {
        if (payer) clearDepositInFlight(id, payer);
        // Its watch heard first (and said so), or another payment has begun since: nothing more to say.
        if (!declined) setDepositDeclined(false);
        if (inFlightRef.current?.id !== id) return;
        setDepositDeclined(declined);
        depositWatch.current?.abort();
        inFlightRef.current = null;
        setInFlight(null);
      },
      depositInFlight: inFlight?.id ?? null,
      depositDeclined,
      declineSaid: () => setDepositDeclined(false),
    }),
    [phase, user, pageUser, updateUser, setBalance, balance, takeovers, takeoverNotice, fairness, holdingsVersion, refresh, askMe, clearSession, applyMe, inFlight?.id, depositDeclined, watch],
  );

  return <Ctx.Provider value={model}>{children}</Ctx.Provider>;
}
