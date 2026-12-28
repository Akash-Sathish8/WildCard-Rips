/**
 * How the wallet's activity list groups, names and describes rows. Pure (unit tested); iOS's
 * Core/WalletActivity.swift says the same.
 */
import type { Wallet, WalletActivityPage, WalletTransaction } from '../api/types';
import { refreshed, withOlder } from './pages';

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

/**
 * The filters worth showing: All plus each one the list has rows for. One kind only: no chips. With
 * older activity still to read, all of them: what it holds isn't known yet.
 */
export function activityFilters(txs: readonly WalletTransaction[], more = false): typeof ACTIVITY_FILTERS {
  if (more) return ACTIVITY_FILTERS;
  const present = new Set(txs.map((t) => filterFor(t.kind)));
  const shown = ACTIVITY_FILTERS.filter((f) => f.id === 'all' || present.has(f.id));
  return shown.length > 2 ? shown : [];
}

const pagesOf = (w: WalletActivityPage) => ({ rows: w.transactions, nextCursor: w.nextCursor });
/** The first one's win: the wallet's own are the freshest. */
const allWithdrawals = (a: WalletActivityPage, b: WalletActivityPage) => [...a.withdrawals, ...b.withdrawals.filter((w) => !a.withdrawals.some((x) => x.id === w.id))];

/** The wallet read again, with the older activity already on screen kept under it. */
export function refreshedWallet(shown: Wallet | null, fresh: Wallet): Wallet {
  const { rows, nextCursor } = refreshed(shown && pagesOf(shown), pagesOf(fresh));
  return { ...fresh, transactions: rows, nextCursor, withdrawals: shown ? allWithdrawals(fresh, shown) : fresh.withdrawals };
}

/** The wallet with older activity under it. */
export function withOlderActivity(shown: Wallet, from: string, older: WalletActivityPage): Wallet {
  const { rows, nextCursor } = withOlder(pagesOf(shown), from, pagesOf(older));
  return { ...shown, transactions: rows, nextCursor, withdrawals: allWithdrawals(shown, older) };
}

/** Rows a tap on Show older looks for, and the most pages it reads to find them. */
const WANTED = 10;
const PAGE = 100;
const MOST_PAGES = 10;

/**
 * The next older activity. With a filter on, it reads on until there is something to show under it
 * (a deposit from months of rips ago), so a tap never seems to do nothing.
 */
export async function readOlderActivity(from: string, filter: ActivityFilter, read: (cursor: string, limit: number) => Promise<WalletActivityPage>): Promise<WalletActivityPage> {
  let page = await read(from, filter === 'all' ? 50 : PAGE);
  for (let i = 1; filter !== 'all' && i < MOST_PAGES && page.nextCursor && page.transactions.filter((t) => matchesFilter(t, filter)).length < WANTED; i++) {
    const next = await read(page.nextCursor, PAGE);
    page = { transactions: [...page.transactions, ...next.transactions], withdrawals: allWithdrawals(page, next), nextCursor: next.nextCursor };
  }
  return page;
}
