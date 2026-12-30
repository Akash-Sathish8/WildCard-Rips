/**
 * The deposit being paid in Whop's checkout, kept for this tab across the full-page load of
 * /wallet/return that ends it. Ids only: nothing secret.
 */
export interface PendingDeposit {
  depositId: string;
  /** Where to land once it's credited, e.g. the pack page to resume "Pay and rip". */
  resumeTo: string;
  /** Whose. Absent from a page before 2026-12-31. */
  userId?: string;
}

const KEY = 'wallet.pendingDeposit';

export function savePendingDeposit(p: PendingDeposit): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Private mode without storage: /wallet/return falls back to the wallet.
  }
}

export function readPendingDeposit(): PendingDeposit | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PendingDeposit>;
    if (typeof p.depositId !== 'string' || !p.depositId) return null;
    // Only same-app paths: never an absolute URL someone could plant.
    const resumeTo = typeof p.resumeTo === 'string' && p.resumeTo.startsWith('/') && !p.resumeTo.startsWith('//') ? p.resumeTo : '/wallet';
    return { depositId: p.depositId, resumeTo, userId: typeof p.userId === 'string' ? p.userId : undefined };
  } catch {
    return null;
  }
}

/**
 * "Try again" after a declined checkout: back to what the player was paying for. A pack's
 * "Pay and rip" reopens that pack's pay sheet; anything else reopens Add funds.
 */
export function retryPath(resumeTo: string): string {
  const path = pathOf(resumeTo);
  return /^\/packs\/[^/]+$/.test(path) ? `${path}?sheet=pay` : '/wallet?sheet=deposit';
}

export function clearPendingDeposit(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * "Pay and rip" across the checkout's redirect: the pack page opens the box by itself only when this
 * tab started that payment and /wallet/return saw it credited. A bare `?resume=open` link (someone
 * else's, or a stale one) never buys anything without a tap.
 */
interface ResumeToken {
  depositId: string;
  /** The pack page's path, e.g. /packs/ace-reserve. */
  path: string;
  credited: boolean;
  /** Who tapped Pay and rip, and the offer they saw (offerOf): it opens for nobody else, and at nothing else. */
  userId: string;
  offer: string;
}

const RESUME_KEY = 'wallet.resumeOpen';

const pathOf = (to: string) => to.split(/[?#]/)[0]!;

function readResumeToken(): ResumeToken | null {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as Partial<ResumeToken>;
    // From before it said whose and what: Rip pack is a tap.
    if (typeof t.depositId !== 'string' || typeof t.path !== 'string' || typeof t.userId !== 'string' || typeof t.offer !== 'string') return null;
    return { depositId: t.depositId, path: t.path, credited: t.credited === true, userId: t.userId, offer: t.offer };
  } catch {
    return null;
  }
}

function writeResumeToken(t: ResumeToken): void {
  try {
    sessionStorage.setItem(RESUME_KEY, JSON.stringify(t));
  } catch {
    // No storage: the player taps Rip pack once they're back.
  }
}

/** DepositSheet, just before it hands the tab to the hosted checkout for "Pay and rip". */
export function saveResumeToken(depositId: string, resumeTo: string, userId: string, offer: string): void {
  writeResumeToken({ depositId, path: pathOf(resumeTo), credited: false, userId, offer });
}

/** /wallet/return, once that deposit has succeeded. */
export function markResumeCredited(depositId: string): void {
  const t = readResumeToken();
  if (t?.depositId === depositId) writeResumeToken({ ...t, credited: true });
}

/** The pack page: the Pay and rip that `?resume=open` may carry on at this path without a tap, if it's this player's. Doesn't consume it. */
export function resumeAllowed(path: string, userId: string | undefined): { userId: string; offer: string } | null {
  const t = readResumeToken();
  return t && t.credited && t.path === pathOf(path) && t.userId === userId ? { userId: t.userId, offer: t.offer } : null;
}

export function clearResumeToken(): void {
  try {
    sessionStorage.removeItem(RESUME_KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * What Whop's checkout says on the way back: it adds `status` (succeeded, failed or canceled) to
 * /wallet/return. Only the webhook credits a deposit; this only says what to show while it lands.
 */
export function checkoutOutcome(search: string): 'succeeded' | 'failed' | 'canceled' | null {
  const status = new URLSearchParams(search).get('status');
  return status === 'succeeded' || status === 'failed' || status === 'canceled' ? status : null;
}

/**
 * A deposit the player paid (or is paying, or may have paid) that isn't credited yet, kept on this device across
 * reloads (localStorage, not this tab's sessionStorage): the app watches it again on start, and Add
 * funds says it's processing instead of offering a second payment. Ids only: nothing secret.
 * Dropped once it's credited, declined or failed, or after IN_FLIGHT_MS: by then the server's own check
 * (apps/api deposit-watch, 10 minutes) has credited it or told ops, and paying again is allowed.
 */
export interface DepositInFlight {
  depositId: string;
  /** Whose: another account signed in on this device never sees it. */
  userId: string;
  /** When it went in flight (ms since the epoch). */
  since: number;
  /** The wallet charge it waits on (saved just before it's sent). The server says if that one was declined. */
  chargeId?: string;
}

/** Each payer's own, then the one every page before 2026-12-31 used for everyone: kept there too while it isn't someone else's. */
const FLIGHT_KEY = 'wallet.depositInFlight';
const flightKeys = (userId: string) => [`${FLIGHT_KEY}.${userId}`, FLIGHT_KEY];
export const IN_FLIGHT_MS = 15 * 60_000;

/** What is kept at this key, whoever's it is; forgotten once it's too old or can't be read. */
function flightAt(key: string, now: number): DepositInFlight | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    let d: Partial<DepositInFlight> = {};
    try {
      d = (JSON.parse(raw) as Partial<DepositInFlight> | null) ?? {};
    } catch {
      // Not ours to read: dropped below.
    }
    // A clock set back (or a planted value) never holds Add funds for longer than IN_FLIGHT_MS.
    if (typeof d.depositId !== 'string' || !d.depositId || typeof d.userId !== 'string' || typeof d.since !== 'number' || now - d.since >= IN_FLIGHT_MS || d.since > now + 60_000) {
      localStorage.removeItem(key);
      return null;
    }
    return { depositId: d.depositId, userId: d.userId, since: d.since, chargeId: typeof d.chargeId === 'string' ? d.chargeId : undefined };
  } catch {
    return null;
  }
}

/** Also forgets everyone's that are too old: whoever doesn't come back leaves nothing here. */
export function saveDepositInFlight(d: DepositInFlight): void {
  const now = Date.now();
  try {
    const kept = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of kept) if (key?.startsWith(`${FLIGHT_KEY}.`)) flightAt(key, now);
  } catch {
    // No storage: nothing kept.
  }
  for (const key of flightKeys(d.userId)) {
    if ((flightAt(key, now)?.userId ?? d.userId) !== d.userId) continue;
    try {
      localStorage.setItem(key, JSON.stringify(d));
    } catch {
      // No storage: the watch still runs for this page.
    }
  }
}

/** This user's deposit in flight (the latest), unless it's older than IN_FLIGHT_MS (then it's forgotten). */
export function readDepositInFlight(userId: string, now: number = Date.now()): DepositInFlight | null {
  const mine = flightKeys(userId).flatMap((key) => flightAt(key, now) ?? []).filter((d) => d.userId === userId);
  return mine.sort((a, b) => b.since - a.since)[0] ?? null;
}

/** Credited or failed: forget it (only that deposit, so a newer one stays). */
export function clearDepositInFlight(depositId: string, userId: string, now: number = Date.now()): void {
  for (const key of flightKeys(userId)) {
    if (flightAt(key, now)?.depositId !== depositId) continue;
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing to clear.
    }
  }
}
