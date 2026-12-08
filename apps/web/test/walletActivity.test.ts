import { describe, expect, it } from 'vitest';
import type { WalletTransaction } from '../src/api/types';
import { activityFilters, activitySubject, activityTitle, filterFor, matchesFilter } from '../src/lib/walletActivity';

const tx = (kind: string, extra: Partial<WalletTransaction> = {}): WalletTransaction => ({
  id: kind,
  kind,
  description: null,
  amountCents: '-100',
  createdAt: '2026-12-08T12:00:00.000Z',
  ...extra,
});

describe('wallet activity', () => {
  it('groups kinds into filters', () => {
    expect(filterFor('pack_purchase')).toBe('rips');
    expect(filterFor('buyback')).toBe('sales');
    expect(filterFor('shipping_fee_refunded')).toBe('shipping');
    expect(filterFor('withdrawal_paid')).toBe('funds');
    expect(filterFor('something_new')).toBe('funds');
    expect(matchesFilter(tx('buyback'), 'all')).toBe(true);
    expect(matchesFilter(tx('buyback'), 'rips')).toBe(false);
  });

  it('never shows a raw kind as a title', () => {
    expect(activityTitle(tx('shipping_fee_refunded'))).toBe('Shipping fee refunded');
    expect(activityTitle(tx('deposit', { description: 'Added funds' }))).toBe('Added funds');
  });

  it('names the bottle when there is one', () => {
    expect(activitySubject(tx('buyback', { detail: { itemTitle: 'Creed Aventus' } }))).toBe('Creed Aventus');
    expect(activitySubject(tx('deposit', { detail: {} }))).toBeNull();
    expect(activitySubject(tx('deposit'))).toBeNull();
  });

  it('shows chips only when there are at least two kinds of row', () => {
    expect(activityFilters([tx('deposit')])).toEqual([]);
    expect(activityFilters([tx('deposit'), tx('pack_purchase')]).map((f) => f.id)).toEqual(['all', 'funds', 'rips']);
  });
});
