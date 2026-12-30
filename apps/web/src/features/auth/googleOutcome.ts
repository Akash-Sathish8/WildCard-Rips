/** What a sign-in that finished on the callback page (redirect fallback) leaves for the account step. */
export const GOOGLE_OUTCOME_KEY = 'rip.google.outcome';

/** A redirect-mode sign-in left something for the account step (without taking it). */
export function hasOutcome(storage: Storage): boolean {
  try {
    return storage.getItem(GOOGLE_OUTCOME_KEY) != null;
  } catch {
    return false;
  }
}
