import { describe, expect, it } from 'vitest';
import type { Withdrawal } from '../src/api/types';
import { destinationWait, nothingToWithdraw, validRoutingNumber, venmoHint, withdrawNote, withdrawalExpected, withdrawalStatus } from '../src/lib/withdrawals';

const w = (over: Partial<Withdrawal>): Withdrawal => ({ id: 'w1', amountCents: '1290', status: 'paid', createdAt: '2026-12-12T00:02:35.000Z', decidedAt: '2026-12-12T04:35:09.000Z', ...over });

describe('how a withdrawal reads', () => {
  it('a sent withdrawal is on its way until the processor says it arrived', () => {
    expect(withdrawalStatus(w({ expectedAt: null, arrivedAt: null }))).toBe('On its way');
    expect(withdrawalStatus(w({ expectedAt: '2026-12-15T14:59:05.000Z', arrivedAt: null }))).toBe('On its way');
    expect(withdrawalStatus(w({ expectedAt: '2026-12-15T14:59:05.000Z', arrivedAt: '2026-12-15T15:10:00.000Z' }))).toBe('Paid');
  });

  it('says in how many days, as a range counted from today, only while it is on its way', () => {
    // Robby's payout: sent Friday Dec 11, Whop's window Dec 15 to Dec 19.
    const sent = w({ expectedAt: '2026-12-15T17:00:00.000Z', expectedBy: '2026-12-19T17:00:00.000Z', arrivedAt: null });
    const on = (day: string, of = sent) => withdrawalExpected(of, Date.parse(`${day}T18:00:00.000Z`));
    expect(on('2026-12-12')).toBe('in 3–7 days');
    expect(on('2026-12-14')).toBe('in 1–5 days');
    // Inside the window it is not late: it counts down to the last day.
    expect(on('2026-12-15')).toBe('within 4 days');
    expect(on('2026-12-18')).toBe('within 1 day');
    expect(on('2026-12-19')).toBe('today');
    expect(on('2026-12-20')).toBeNull();
    // One day, not a window (an older API, or Whop gives no end).
    expect(on('2026-12-12', w({ expectedAt: sent.expectedAt, arrivedAt: null }))).toBe('in 3 days');
    expect(on('2026-12-14', w({ expectedAt: sent.expectedAt, expectedBy: sent.expectedAt, arrivedAt: null }))).toBe('in 1 day');
    // Only the end.
    expect(on('2026-12-14', w({ expectedAt: null, expectedBy: sent.expectedBy, arrivedAt: null }))).toBe('within 5 days');
    expect(on('2026-12-12', w({ expectedAt: null, expectedBy: null, arrivedAt: null }))).toBeNull();
    expect(on('2026-12-12', w({ expectedAt: 'not a date', arrivedAt: null }))).toBeNull();
    expect(on('2026-12-12', { ...sent, arrivedAt: '2026-12-15T18:00:00.000Z' })).toBeNull();
    expect(on('2026-12-12', { ...sent, status: 'requested' })).toBeNull();
  });

  it('the other states, and an API that does not say whether it arrived, read as before', () => {
    expect(withdrawalStatus(w({ status: 'requested' }))).toBe('Payout in progress');
    expect(withdrawalStatus(w({ status: 'rejected' }))).toBe('Returned to your balance');
    expect(withdrawalStatus(w({ status: 'returned' }))).toBe('Came back to your balance');
    expect(withdrawalStatus(w({}))).toBe('Paid');
    expect(withdrawalExpected(w({}))).toBeNull();
  });
});

describe('before a withdrawal', () => {
  it('checks a routing number the way the API does', () => {
    expect(validRoutingNumber('021000021')).toBe(true); // JPMorgan Chase
    expect(validRoutingNumber('011000015')).toBe(true);
    expect(validRoutingNumber('021000022')).toBe(false); // one digit off
    expect(validRoutingNumber('000000000')).toBe(false);
    expect(validRoutingNumber('02100002')).toBe(false);
  });

  const state = { depositsEnabled: true, withdrawalsEnabled: true, withdrawable: 0n, unplayed: 0n };
  it('always says why Withdraw is off or what can go', () => {
    expect(withdrawNote({ ...state, depositsEnabled: false })).toBe('Adding funds opens soon.');
    expect(withdrawNote({ ...state, withdrawalsEnabled: false })).toBe('Withdrawals open soon.');
    // Money that can go is said, even with unplayed deposits beside it.
    expect(withdrawNote({ ...state, withdrawable: 2500n, unplayed: 1000n })).toBe('$25.00 available to withdraw.');
    expect(withdrawNote({ ...state, withdrawable: 500n, unplayed: 1000n })).toBe('Rip $10.00 more to unlock withdrawals.');
    expect(withdrawNote({ ...state, withdrawable: 500n })).toBe('Withdrawals start at $10.00.');
    expect(withdrawNote(state)).toBe('');
    // Play money is never "available to withdraw".
    expect(withdrawNote({ ...state, withdrawable: 1_000_000n, demo: true })).toBe('Demo account: play money, which can’t be withdrawn.');
  });

  it('says why there is nothing to withdraw before asking for an ID or a bank', () => {
    expect(nothingToWithdraw(1000n, 0n)).toBeNull();
    expect(nothingToWithdraw(999n, 0n)).toBe('The minimum withdrawal is $10.00.');
    expect(nothingToWithdraw(0n, 5000n)).toMatch(/^Deposits have to be used on rips/);
    // Nothing clearing (wallet money): a sell-back can go at once.
    expect(nothingToWithdraw(0n, 5000n)).toMatch(/Sell-backs can be withdrawn right away\.$/);
    // A fresh card deposit is unplayed and clearing: a sell-back waits for it to clear, so don't promise "right away".
    const fresh = nothingToWithdraw(0n, 2500n, 2500n, '2026-12-16T17:00:00.000Z')!;
    expect(fresh).toMatch(/^Deposits have to be used on rips/);
    expect(fresh).not.toMatch(/right away/);
  });

  it('card money still clearing says when it can go, and never hides money that can go now', () => {
    const state = { depositsEnabled: true, withdrawalsEnabled: true, withdrawable: 0n, unplayed: 0n };
    const at = '2026-12-16T17:00:00.000Z';
    // Played through and sold back, not settled yet: when, not "rip more".
    expect(withdrawNote({ ...state, clearing: 2500n, clearsAt: at })).toBe('Card money clears before it can be withdrawn: $25.00 clears Wed, Dec 16.');
    expect(nothingToWithdraw(0n, 0n, 2500n, at)).toBe('Card money clears before it can be withdrawn: $25.00 clears Wed, Dec 16.');
    // A fresh deposit is unplayed and clearing at once: ripping it comes first.
    expect(withdrawNote({ ...state, unplayed: 2500n, clearing: 2500n, clearsAt: at })).toBe('Rip $25.00 more to unlock withdrawals.');
    // Some can go now: said first, with what clears later.
    expect(withdrawNote({ ...state, withdrawable: 4000n, clearing: 2500n, clearsAt: at })).toBe('$40.00 available to withdraw. $25.00 clears Wed, Dec 16.');
    expect(nothingToWithdraw(4000n, 0n, 2500n, at)).toBeNull();
    // No good date: nothing about clearing is made up.
    expect(withdrawNote({ ...state, withdrawable: 4000n, clearing: 2500n, clearsAt: null })).toBe('$40.00 available to withdraw.');
  });
});

describe('a destination that replaced another', () => {
  it('says when it can be used, and nothing once it can', () => {
    const now = Date.parse('2026-12-15T20:00:00.000Z');
    const readyAt = '2026-12-17T20:00:00.000Z';
    expect(destinationWait({ kind: 'venmo', readyAt }, now)).toMatch(/^New Venmo: ready Thu, Dec 17, /);
    expect(destinationWait({ kind: 'bank', readyAt }, now)).toMatch(/^New bank: ready /);
    expect(destinationWait({ readyAt }, Date.parse(readyAt) + 1)).toBeNull();
    expect(destinationWait({ kind: 'bank' }, now)).toBeNull();
    expect(destinationWait(null, now)).toBeNull();
  });
});

describe('the Venmo field', () => {
  it('says why an @username is refused, and stays quiet otherwise', () => {
    expect(venmoHint('@akash')).toBe('Use the phone number or email on your Venmo, not your @username.');
    expect(venmoHint(' @Akash-Sathish ')).toBe('Use the phone number or email on your Venmo, not your @username.');
    // Typing a phone number or an email (even half-way): nothing to say.
    expect(venmoHint('')).toBeNull();
    expect(venmoHint('415 555')).toBeNull();
    expect(venmoHint('akash@')).toBeNull();
    expect(venmoHint('akash@gmail.com')).toBeNull();
  });
});
