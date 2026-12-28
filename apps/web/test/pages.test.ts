import { describe, expect, it } from 'vitest';
import type { WalletActivityPage, WalletTransaction } from '../src/api/types';
import { refreshed, withOlder, type Pages } from '../src/lib/pages';
import { activityFilters, readOlderActivity } from '../src/lib/walletActivity';

const rows = (...ids: number[]) => ids.map((n) => ({ id: String(n) }));
const ids = (p: Pages<{ id: string }>) => p.rows.map((r) => Number(r.id));

describe('a list in pages', () => {
  const shown = { rows: rows(9, 8, 7, 6, 5, 4), nextCursor: '4' };
  it('read again: new rows on top, nothing lost between, the same place to go on from', () => {
    const now = refreshed(shown, { rows: rows(11, 10, 9), nextCursor: '9' });
    expect(ids(now)).toEqual([11, 10, 9, 8, 7, 6, 5, 4]);
    expect(now.nextCursor).toBe('4');
  });
  it('starts over when so much is new that there would be a gap, or nothing older is shown', () => {
    expect(ids(refreshed(shown, { rows: rows(20, 19, 18), nextCursor: '18' }))).toEqual([20, 19, 18]);
    expect(refreshed({ rows: rows(3, 2), nextCursor: null }, { rows: rows(4, 3, 2), nextCursor: null }).nextCursor).toBeNull();
    expect(ids(refreshed(null, shown))).toEqual(ids(shown));
  });
  it('older rows go under, once; not when the list moved on meanwhile', () => {
    const more = { rows: rows(4, 3, 2), nextCursor: null };
    expect(ids(withOlder(shown, '4', more))).toEqual([9, 8, 7, 6, 5, 4, 3, 2]);
    expect(withOlder(shown, '7', more)).toBe(shown);
  });
});

describe('older wallet activity', () => {
  const tx = (id: number, kind: string): WalletTransaction => ({ id: String(id), kind, description: null, amountCents: '1', createdAt: '2026-01-01T00:00:00Z' });
  const history = Array.from({ length: 450 }, (_, i) => tx(450 - i, i === 449 ? 'deposit' : 'pack_purchase'));
  const asked: number[] = [];
  const read = async (cursor: string, limit: number): Promise<WalletActivityPage> => {
    asked.push(limit);
    const at = history.findIndex((t) => t.id === cursor) + 1;
    const page = history.slice(at, at + limit);
    return { transactions: page, withdrawals: [], nextCursor: at + limit < history.length ? page.at(-1)!.id : null };
  };
  it('one page for All; with a filter, on until there is something to show', async () => {
    asked.length = 0;
    expect((await readOlderActivity('401', 'all', read)).transactions).toHaveLength(50);
    expect(asked).toEqual([50]);
    asked.length = 0;
    const found = await readOlderActivity('401', 'funds', read);
    expect(asked).toEqual([100, 100, 100, 100]);
    expect(found.transactions.map((t) => Number(t.id))).toEqual(Array.from({ length: 400 }, (_, i) => 400 - i));
    expect(found.nextCursor).toBeNull();
  });
  it('every filter is offered while older activity could hold any kind', () => {
    expect(activityFilters([tx(1, 'deposit')])).toHaveLength(0);
    expect(activityFilters([tx(1, 'deposit')], true)).toHaveLength(5);
  });
});
