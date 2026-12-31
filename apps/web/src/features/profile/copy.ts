import { countOf, type Noun } from '../../lib/noun';
import { MIN_WITHDRAWAL, formatMoney, type Cents } from '../../lib/money';
import type { DeletionPreview } from '../../api/types';
import { clearsOn } from '../../lib/withdrawals';

/**
 * What deleting the account gives up, in words. The user reads this before confirming. `shipping`
 * of the `items` are waiting to ship: their shipment is canceled too.
 */
export function deleteAccountMessage(balance: Cents, items: number, noun: Noun, shipping = 0): string {
  const losses: string[] = [];
  if (balance > 0n) losses.push(`your ${formatMoney(balance)} balance`);
  if (items > 0) losses.push(`${countOf(items, noun)} in your collection${shipping > 0 ? ` (${shipping} waiting to ship, canceled without a fee refund)` : ''}`);
  const tail = "This can't be undone.";
  if (losses.length === 0) return `Your account will be gone for good. ${tail}`;
  return `You'll give up ${losses.join(' and ')}. Your account will be gone for good. ${tail}`;
}

/** Why the account can't be deleted yet, or null. The server refuses the same cases (WITHDRAW_FIRST, RIP_FIRST). */
export function deletionBlocker(p: DeletionPreview): string | null {
  if (p.paymentsHold) return 'A payment is under review. Email support@ripwildcard.com for help closing your account.';
  const pending = p.pendingWithdrawals.reduce((sum, w) => sum + BigInt(w.amountCents), 0n);
  if (pending > 0n) return `Your ${formatMoney(pending)} withdrawal is in progress. Delete your account once it settles.`;
  // Added funds are for rips: the server refuses (RIP_FIRST) while they still buy a pack.
  const ripFirst = BigInt(p.ripFirstCents ?? '0');
  if (ripFirst > 0n) return `Your ${formatMoney(ripFirst)} in added funds is unused. Email support@ripwildcard.com to close without buying a pack.`;
  const withdrawable = BigInt(p.withdrawableCents);
  if (p.withdrawalsEnabled && withdrawable >= MIN_WITHDRAWAL) return `Withdraw your ${formatMoney(withdrawable)} first, then delete your account.`;
  // Withdrawable once card money clears: a withdrawal would refuse it today, so don't send them there.
  const later = BigInt(p.withdrawableLaterCents ?? '0');
  const day = clearsOn(p.clearsAt);
  if (p.withdrawalsEnabled && later >= MIN_WITHDRAWAL && day) return `Your ${formatMoney(later)} can be withdrawn from ${day}. Withdraw it, then delete your account.`;
  return null;
}

/** The confirmation text for a fresh preview. */
export function deletionMessage(p: DeletionPreview, noun: Noun): string {
  const message = deleteAccountMessage(BigInt(p.balanceCents), p.items, noun, p.shippingItems);
  const withdrawable = BigInt(p.withdrawableCents);
  // Under the $10 minimum it can't be withdrawn, so say why it's lost (the server lets this through).
  return p.withdrawalsEnabled && withdrawable > 0n && withdrawable < MIN_WITHDRAWAL ? `Withdrawals start at ${formatMoney(MIN_WITHDRAWAL)}, so your ${formatMoney(withdrawable)} can't be withdrawn. ${message}` : message;
}

/** What DELETE /me sends back: exactly what the confirmation showed. */
export const deletionExpectation = (p: DeletionPreview) => ({ expectedBalanceCents: p.balanceCents, expectedItems: p.items });
