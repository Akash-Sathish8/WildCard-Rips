import type { OddsRow } from '../../api/types';
import { cents, formatMoneyCompact, percentFromPpm, type Cents } from '../../lib/money';

/** At least this share of pulls has to land in a range before it is called the most likely one. */
const MOST = 0.6;

export interface Likely {
  low: Cents;
  high: Cents;
  /** "$105 to $220" */
  range: string;
  /** "71.2%": every item in the range as written, by its published odds. */
  share: string;
}

/**
 * What a pull is most likely worth: the tightest range of retail values that holds at least 60% of
 * pulls, in whole dollars. The share is counted over the range as it is written, from the pack's own
 * published odds, and rounded down. Null for a pool with no odds.
 */
export function mostLikely(odds: Pick<OddsRow, 'item' | 'weight'>[]): Likely | null {
  const byValue = new Map<Cents, number>();
  let total = 0;
  for (const { item, weight } of odds) {
    if (!(weight > 0)) continue;
    const v = cents(item.fmvCents);
    byValue.set(v, (byValue.get(v) ?? 0) + weight);
    total += weight;
  }
  if (total === 0) return null;
  const values = [...byValue].sort(([a], [b]) => (a < b ? -1 : 1));
  let best: [Cents, Cents] | null = null;
  let mass = 0;
  let from = 0;
  for (const [high, weight] of values) {
    mass += weight;
    // The tightest range ending here: drop from the bottom while enough is left.
    while (mass - values[from]![1] >= total * MOST) mass -= values[from++]![1];
    if (mass < total * MOST) continue;
    const low = values[from]![0];
    if (!best || high - low < best[1] - best[0]) best = [low, high];
  }
  if (!best) return null;
  const low = (best[0] / 100n) * 100n;
  const high = ((best[1] + 99n) / 100n) * 100n;
  const inside = values.reduce((sum, [v, w]) => (v >= low && v <= high ? sum + w : sum), 0);
  return {
    low,
    high,
    range: low === high ? formatMoneyCompact(low) : `${formatMoneyCompact(low)} to ${formatMoneyCompact(high)}`,
    share: percentFromPpm(Math.floor((inside * 1e3) / total) * 1e3),
  };
}
