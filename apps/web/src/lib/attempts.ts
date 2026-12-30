/**
 * A money request this tab sent and hasn't heard the end of: the connection dropped, the page was
 * refreshed, the sheet or the opening was closed. The server may well have done it. Kept here with its
 * idempotency key and exactly what was asked, so asking for the same thing again sends the same request:
 * the server then does it once, or gives back what it already did. Without it a fresh sheet made a
 * fresh key, and one purchase could be charged twice (e2e/crowd.spec.ts).
 *
 * sessionStorage: it survives a refresh and the browser's Back, and another tab's tap is its own.
 */
import { ApiError } from '../api/client';

export interface Attempt<T> {
  key: string;
  userId: string;
  /** What was asked, sent again as it was. */
  request: T;
  /** When (ms since the epoch). */
  since: number;
}

/** Longer than any phone keeps a tab waiting; the server remembers its keys for good. */
const KEEP_MS = 24 * 60 * 60_000;
const at = (what: string) => `attempt.${what}`;

/**
 * This player's rip of this pack. One per pack: an unfinished rip of another pack is that pack's page to
 * say. One per player: someone else's in the same tab never takes its place.
 */
export const purchaseAttempt = (packId: string, userId: string) => `purchase.${packId}.${userId}`;
/** Theirs, or one saved before 2026-12-31, when it was one per pack for everyone. */
export const unansweredPurchase = <T>(packId: string, userId: string | null | undefined): Attempt<T> | null => (userId ? adoptAttempt<T>(`purchase.${packId}`, purchaseAttempt(packId, userId), userId) : null);

/** A withdrawal by this player. One each: someone else's in the same tab never takes its place. */
export const withdrawalAttempt = (userId: string) => `withdraw.${userId}`;

export function saveAttempt<T>(what: string, attempt: Attempt<T>): void {
  try {
    sessionStorage.setItem(at(what), JSON.stringify(attempt));
  } catch {
    // No storage: as before, the key lives as long as the screen.
  }
}

/** The unsettled attempt at `what` by this player, if any. */
export function readAttempt<T>(what: string, userId: string | null | undefined, now = Date.now()): Attempt<T> | null {
  try {
    const raw = sessionStorage.getItem(at(what));
    if (!raw || !userId) return null;
    const a = JSON.parse(raw) as Partial<Attempt<T>>;
    if (typeof a.key !== 'string' || typeof a.since !== 'number' || a.request === undefined || a.userId !== userId || now - a.since > KEEP_MS) return null;
    return a as Attempt<T>;
  } catch {
    return null;
  }
}

/**
 * The same, with one a page from before this name saved under its old one: moved here, so a reload onto
 * a new version still sends the same request. The old name is emptied, or a later request would find it.
 */
export function adoptAttempt<T>(oldName: string, what: string, userId: string | null | undefined): Attempt<T> | null {
  const kept = readAttempt<T>(what, userId);
  const old = readAttempt<T>(oldName, userId);
  if (!old) return kept;
  if (!kept) saveAttempt(what, old);
  if (readAttempt(what, userId)) settleAttempt(oldName);
  return kept ?? old;
}

export function settleAttempt(what: string): void {
  try {
    sessionStorage.removeItem(at(what));
  } catch {
    // Nothing kept.
  }
}

/**
 * Refusals the server gives before it looks at the key, so they say nothing about an earlier try
 * with it: signed out, the Terms, the state, too many requests.
 */
const BEFORE_THE_KEY = new Set(['UNAUTHENTICATED', 'TERMS_REQUIRED', 'REGION_BLOCKED', 'RATE_LIMITED', 'NOT_FOUND', 'INVITE_REQUIRED', 'ONBOARDING_REQUIRED', 'ACCOUNT_BLOCKED', 'FEATURE_DISABLED', 'REGION_UNKNOWN']);

/** The server looked at this very request and refused it: it never happened, and asking again is new. (Not when someone else is signed in now: it refused them, not the earlier try.) */
export const neverHappened = (error: ApiError): boolean =>
  error.isDefiniteRefusal && error.details.accountChanged !== true && ![401, 403, 404, 408, 425, 429].includes(error.status) && !BEFORE_THE_KEY.has(error.code);
