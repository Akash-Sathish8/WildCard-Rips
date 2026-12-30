import { createHash } from 'node:crypto';
import { DomainError } from './errors';

/**
 * Ops commands that can't be undone run twice: a dry run shows what would happen and prints a code,
 * and the real run needs that code. It names the row's id and everything that was shown, so it only
 * fits the same account or parcel, unchanged. Work it out again under the locks the change holds.
 */
export function confirmationCode(...facts: unknown[]): string {
  const text = JSON.stringify(facts, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
  return createHash('sha256').update(text).digest('hex').slice(0, 8);
}

/** Refuse a code that isn't for what is there now. `what`: "account" or "parcel". */
export function assertConfirmed(given: string | undefined, now: string, what: string): void {
  if (given === now) return;
  throw new DomainError('INVALID_STATE', `${given ? `Code ${given} is not for this ${what} as it is now` : 'No code given'}. Nothing was done. Run it with --dry-run again and check what it shows.`);
}
