import { formatMoney, type Cents } from '../../lib/money';

/** What deleting the account gives up, in words. The user reads this before confirming. */
export function deleteAccountMessage(balance: Cents, bottles: number): string {
  const losses: string[] = [];
  if (balance > 0n) losses.push(`your ${formatMoney(balance)} balance`);
  if (bottles > 0) losses.push(bottles === 1 ? '1 bottle in your collection' : `${bottles} bottles in your collection`);
  const tail = "This can't be undone.";
  if (losses.length === 0) return `Your account and everything in it will be gone for good. ${tail}`;
  return `You'll give up ${losses.join(' and ')}. Your account will be gone for good. ${tail}`;
}
