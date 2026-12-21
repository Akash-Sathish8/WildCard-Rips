/**
 * What a Whop payment's status means for an Apple Pay / Google Pay deposit: paid, declined, or
 * still in flight. By Whop's status code only, never by words in a message. No imports: tested on
 * its own.
 *
 * Anything not known to be final is in flight, so the money may still move: the app watches the
 * deposit and never invites a second payment. It used to call every status it didn't list a
 * decline (2026-12-20), and a player could pay again while Whop still took the first.
 */
export type WalletPayState = 'paid' | 'declined' | 'in_flight';

const PAID = ['paid', 'succeeded'];
/** Final, and nothing was taken. */
const DECLINED = ['failed', 'canceled', 'cancelled', 'void', 'uncollectible', 'declined', 'requires_payment_method'];
/** Not final yet, and expected: Whop (or the bank) is still deciding. */
const IN_FLIGHT = ['pending', 'processing', 'requires_action', 'requires_confirmation', 'requires_capture', 'open', 'draft', 'unresolved'];

export function walletPayState(status: string | null | undefined): WalletPayState {
  const s = (status ?? '').toLowerCase();
  if (PAID.includes(s)) return 'paid';
  if (DECLINED.includes(s)) return 'declined';
  return 'in_flight';
}

/** A status none of the lists above know: treated as in flight, and ops hear of it. */
export function isUnknownWalletStatus(status: string | null | undefined): boolean {
  const s = (status ?? '').toLowerCase();
  return !PAID.includes(s) && !DECLINED.includes(s) && !IN_FLIGHT.includes(s);
}

/**
 * In flight with a step the bank may still ask of the player (3-D Secure): worth handing to Whop's
 * next-action handler. `pending` and `processing` have no step: Whop is only deciding.
 */
export function mayNeedStep(status: string | null | undefined): boolean {
  const s = (status ?? '').toLowerCase();
  return walletPayState(s) === 'in_flight' && s !== 'pending' && s !== 'processing';
}

/**
 * After the charge request went out, an error that isn't a clear refusal (no answer, our server
 * failing, an answer it couldn't read) may hide a charge Whop took: in flight, not a decline.
 * `status` is the HTTP status the app saw (0: no answer; null: not an HTTP error at all), `code`
 * the API's error code. A 4xx, and the API's own "busy" (its database, or Whop rate-limiting it,
 * both before any charge) and "maintenance", are clear refusals: nothing was charged.
 */
export function chargeMayHaveGoneThrough(status: number | null, code?: string | null): boolean {
  if (status !== null && status >= 400 && status < 500) return false;
  if (status === 503 && (code === 'BUSY' || code === 'MAINTENANCE')) return false;
  // No answer, a 5xx, or a success we couldn't read.
  return true;
}
