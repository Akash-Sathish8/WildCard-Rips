import { describe, expect, it } from 'vitest';
import type { Withdrawal } from '../src/api/types';
import { withdrawalExpected, withdrawalStatus } from '../src/lib/withdrawals';

const w = (over: Partial<Withdrawal>): Withdrawal => ({ id: 'w1', amountCents: '1290', status: 'paid', createdAt: '2026-12-12T00:02:35.000Z', decidedAt: '2026-12-12T04:35:09.000Z', ...over });

describe('how a withdrawal reads', () => {
  it('a sent withdrawal is on its way until the processor says it arrived', () => {
    expect(withdrawalStatus(w({ expectedAt: null, arrivedAt: null }))).toBe('On its way');
    expect(withdrawalStatus(w({ expectedAt: '2026-12-15T14:59:05.000Z', arrivedAt: null }))).toBe('On its way');
    expect(withdrawalStatus(w({ expectedAt: '2026-12-15T14:59:05.000Z', arrivedAt: '2026-12-15T15:10:00.000Z' }))).toBe('Paid');
  });

  it('says the day it is expected, once there is one, and only while it is on its way', () => {
    // Robby's payout, 2026-12-11: sent Friday 11:35 pm ET, Whop's estimate the next Tuesday.
    expect(withdrawalExpected(w({ expectedAt: '2026-12-15T17:00:00.000Z', arrivedAt: null }))).toBe('Tue, Dec 15');
    expect(withdrawalExpected(w({ expectedAt: null, arrivedAt: null }))).toBeNull();
    expect(withdrawalExpected(w({ expectedAt: 'not a date', arrivedAt: null }))).toBeNull();
    expect(withdrawalExpected(w({ expectedAt: '2026-12-15T17:00:00.000Z', arrivedAt: '2026-12-15T18:00:00.000Z' }))).toBeNull();
    expect(withdrawalExpected(w({ status: 'requested', expectedAt: null, arrivedAt: null }))).toBeNull();
  });

  it('the other states, and an API that does not say whether it arrived, read as before', () => {
    expect(withdrawalStatus(w({ status: 'requested' }))).toBe('Payout in progress');
    expect(withdrawalStatus(w({ status: 'rejected' }))).toBe('Returned to your balance');
    expect(withdrawalStatus(w({ status: 'returned' }))).toBe('Came back to your balance');
    expect(withdrawalStatus(w({}))).toBe('Paid');
    expect(withdrawalExpected(w({}))).toBeNull();
  });
});
