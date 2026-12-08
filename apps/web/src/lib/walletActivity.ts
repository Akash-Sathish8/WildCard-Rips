/**
 * How the wallet's activity list groups, names and describes rows. Pure (unit tested); iOS's
 * Core/WalletActivity.swift says the same.
 */
import type { WalletTransaction } from '../api/types';

export type ActivityFilter = 'all' | 'funds' | 'rips' | 'sales' | 'shipping';

export const ACTIVITY_FILTERS: readonly { id: ActivityFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'funds', label: 'Funds' },
  { id: 'rips', label: 'Rips' },
  { id: 'sales', label: 'Sales' },
  { id: 'shipping', label: 'Shipping' },
];

/** The filter a kind belongs to. Money in and out (deposits, withdrawals, reversals) is Funds. */
export function filterFor(kind: string): Exclude<ActivityFilter, 'all'> {
  switch (kind) {
    case 'pack_purchase':
      return 'rips';
    case 'buyback':
      return 'sales';
    case 'shipping_fee':
    case 'shipping_fee_refunded':
      return 'shipping';
    default:
      return 'funds';
  }
}

export const matchesFilter = (tx: WalletTransaction, f: ActivityFilter) => f === 'all' || filterFor(tx.kind) === f;

/** The row's title: the server's description, else a readable kind (never `shipping_fee_refunded`). */
export function activityTitle(tx: WalletTransaction): string {
  if (tx.description) return tx.description;
  const words = tx.kind.split('_').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The second line's lead-in: the bottle (rips, sales), else nothing. */
export const activitySubject = (tx: WalletTransaction): string | null => tx.detail?.itemTitle || null;

/** The filters worth showing: All plus each one the list has rows for. One kind only: no chips. */
export function activityFilters(txs: readonly WalletTransaction[]): typeof ACTIVITY_FILTERS {
  const present = new Set(txs.map((t) => filterFor(t.kind)));
  const shown = ACTIVITY_FILTERS.filter((f) => f.id === 'all' || present.has(f.id));
  return shown.length > 2 ? shown : [];
}
