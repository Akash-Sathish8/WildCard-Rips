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
 * say. Two names, for the same reason as a withdrawal's: every page before 2026-12-31 used the second.
 */
export const purchaseAttempt = (packId: string, userId: string): readonly string[] => [`purchase.${packId}.${userId}`, `purchase.${packId}`];

/**
 * A withdrawal by this player: with an `amount`, that amount's own name first, so asking for another
 * one never loses it. Then their own name, then the one every page before 2026-12-30 used for
 * everyone. Kept under both, so a page from before a deploy, or after a rollback, still finds it.
 */
export const withdrawalAttempt = (userId: string, amount?: string): readonly string[] => [...(amount ? [`withdraw.${userId}.${amount}`] : []), `withdraw.${userId}`, 'withdraw'];

/** One name, or the names one attempt is kept under. */
type What = string | readonly string[];
const names = (what: What): readonly string[] => (typeof what === 'string' ? [what] : what);

/** What is kept under this name, whoever's it is, unless it's too old to matter. */
function kept<T>(name: string, now = Date.now()): Attempt<T> | null {
  try {
    const a = JSON.parse(sessionStorage.getItem(at(name)) ?? 'null') as Partial<Attempt<T>> | null;
    if (!a || typeof a.key !== 'string' || typeof a.userId !== 'string' || typeof a.since !== 'number' || a.request == null || now - a.since > KEEP_MS) return null;
    return a as Attempt<T>;
  } catch {
    return null;
  }
}

/**
 * Under every name, except one that holds someone else's: theirs is still unanswered. With only one
 * name, the latest has it: an attempt kept nowhere could be sent twice.
 */
export function saveAttempt<T>(what: What, attempt: Attempt<T>): void {
  for (const name of names(what)) {
    if (typeof what !== 'string' && (kept(name)?.userId ?? attempt.userId) !== attempt.userId) continue;
    try {
      sessionStorage.setItem(at(name), JSON.stringify(attempt));
    } catch {
      // No storage: as before, the key lives as long as the screen.
    }
  }
}

/** The unsettled attempt at `what` by this player, if any: the latest, when its names hold two. `request`: only one that asked for this. */
export function readAttempt<T>(what: What, userId: string | null | undefined, now = Date.now(), request?: T): Attempt<T> | null {
  const theirs = names(what).flatMap((name) => kept<T>(name, now) ?? []).filter((a) => a.userId === userId && (request === undefined || a.request === request));
  return theirs.reduce<Attempt<T> | null>((last, a) => (last && last.since >= a.since ? last : a), null);
}

/** Answered: gone from every name, except one that holds someone else's, or (with `request`) something else they asked for. */
export function settleAttempt(what: What, userId?: string, request?: unknown): void {
  for (const name of names(what)) {
    if (userId && (kept(name)?.userId ?? userId) !== userId) continue;
    if (request !== undefined && (kept(name)?.request ?? request) !== request) continue;
    try {
      sessionStorage.removeItem(at(name));
    } catch {
      // Nothing kept.
    }
  }
}

/**
 * Refusals the server gives before it looks at the key, so they say nothing about an earlier try
 * with it: signed out, the Terms, the state, too many requests. Nor does an answer that isn't the
 * API's own (a proxy's page: DECODING, or INTERNAL without our error in it).
 */
const BEFORE_THE_KEY = new Set(['UNAUTHENTICATED', 'TERMS_REQUIRED', 'REGION_BLOCKED', 'RATE_LIMITED', 'NOT_FOUND', 'INVITE_REQUIRED', 'ONBOARDING_REQUIRED', 'ACCOUNT_BLOCKED', 'FEATURE_DISABLED', 'REGION_UNKNOWN', 'DECODING', 'INTERNAL']);

/** The server looked at this very request and refused it: it never happened (a repeat of one that did is answered with it, never refused), and asking again is new. (Not when someone else is signed in now: it refused them, not the earlier try.) */
export const neverHappened = (error: ApiError): boolean =>
  error.isDefiniteRefusal && error.details.accountChanged !== true && ![401, 403, 404, 408, 425, 429].includes(error.status) && !BEFORE_THE_KEY.has(error.code);
