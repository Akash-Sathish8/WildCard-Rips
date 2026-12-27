import { MAX_DEPOSIT, MIN_DEPOSIT, type Cents } from '../../lib/money';

export interface DepositAmount {
  amount: Cents;
  /** How many of the pack the balance covers with it. */
  packs: number;
}

/**
 * Add funds from a pack: what it takes to open one more of it, then two, then three, counting what's
 * already in the balance. Whole dollars, never under the card minimum. Empty when one deposit can't
 * cover the pack.
 */
export function amountsFor(price: Cents, balance: Cents): DepositAmount[] {
  if (price <= 0n) return [];
  const have = balance > 0n ? balance / price : 0n;
  const out: DepositAmount[] = [];
  for (const more of [1n, 2n, 3n]) {
    const short = (have + more) * price - balance;
    const dollars = ((short + 99n) / 100n) * 100n;
    const amount = dollars > MIN_DEPOSIT ? dollars : MIN_DEPOSIT;
    if (amount > MAX_DEPOSIT || out.some((o) => o.amount === amount)) continue;
    out.push({ amount, packs: Number((balance + amount) / price) });
  }
  return out;
}
