import { describe, expect, it } from 'vitest';
import type { Withdrawal } from '../src/api/types';
import { destinationWait, nothingToWithdraw, validRoutingNumber, withdrawNote, withdrawalDates, withdrawalExpected, withdrawalNext, withdrawalRef, withdrawalStatus } from '../src/lib/withdrawals';

const w = (over: Partial<Withdrawal>): Withdrawal => ({ id: 'w1', amountCents: '1290', status: 'paid', createdAt: '2026-12-12T00:02:35.000Z', decidedAt: '2026-12-12T04:35:09.000Z', ...over });

describe('how a withdrawal reads', () => {
  it('a sent withdrawal is on its way until the processor says it arrived', () => {
    expect(withdrawalStatus(w({ expectedAt: null, arrivedAt: null }))).toBe('On its way');
    expect(withdrawalStatus(w({ expectedAt: '2026-12-15T14:59:05.000Z', arrivedAt: null }))).toBe('On its way');
    expect(withdrawalStatus(w({ expectedAt: '2026-12-15T14:59:05.000Z', arrivedAt: '2026-12-15T15:10:00.000Z' }))).toBe('Arrived');
  });

  it('says in how many days, as a range counted from today, only while it is on its way', () => {
    // Sent Friday Dec 11, Whop's window Dec 15 to Dec 19.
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

  it('the other states, and an API that does not say whether it arrived', () => {
    expect(withdrawalStatus(w({ status: 'requested' }))).toBe('Processing');
    expect(withdrawalStatus(w({ status: 'rejected' }))).toBe('Declined');
    expect(withdrawalStatus(w({ status: 'returned' }))).toBe('Returned');
    expect(withdrawalStatus(w({}))).toBe('Sent');
    expect(withdrawalExpected(w({}))).toBeNull();
  });
});

describe('what a withdrawal says to do', () => {
  const states = ['processing', 'waiting', 'held', 'sent', 'arrived', 'returned', 'declined', 'unknown'] as const;

  it('every state has its own label and its own next step', () => {
    const all = states.map((state) => w({ state, arrivedAt: null }));
    expect(new Set(all.map(withdrawalStatus)).size).toBe(states.length);
    expect(new Set(all.map((x) => withdrawalNext(x).text)).size).toBe(states.length);
    // Money that is back can go again; one stuck or gone wrong has someone to ask.
    expect(all.filter((x) => withdrawalNext(x).again).map((x) => x.state)).toEqual(['returned', 'declined']);
    expect(all.filter((x) => !withdrawalNext(x).support).map((x) => x.state)).toEqual(['processing', 'waiting', 'sent']);
  });

  it('a state from a newer API is being checked, never good news', () => {
    expect(withdrawalStatus(w({ state: 'teleported' as never, arrivedAt: '2026-12-15T15:10:00.000Z' }))).toBe('Being checked');
    expect(withdrawalStatus(w({ state: 'toString' as never }))).toBe('Being checked');
  });

  it('late when the API says so, whatever days it shows; only while on its way', () => {
    const sent = w({ state: 'sent', expectedAt: '2099-12-15T17:00:00.000Z', expectedBy: '2099-12-19T17:00:00.000Z', arrivedAt: null });
    expect(withdrawalNext({ ...sent, late: false }).support).toBeUndefined();
    expect(withdrawalNext({ ...sent, late: true })).toMatchObject({ support: true, text: expect.stringMatching(/longer/) });
    expect(withdrawalNext({ ...sent, state: 'arrived', late: true }).text).not.toMatch(/longer/);
  });

  it('paid by hand reads as sent, not arrived: nobody told us', () => {
    const byHand = w({ state: 'sent', arrivedAt: '2026-12-12T04:35:09.000Z' });
    expect(withdrawalStatus(byHand)).toBe('Sent');
    expect(withdrawalNext(byHand).text).toBe('Usually 1 to 5 business days. Not there?');
    expect(withdrawalDates(byHand)).toBeNull();
  });

  it('the days it should land, and a reference that is only our own id', () => {
    const sent = w({ id: '1a2b3c4d-0000-4000-8000-000000000000', state: 'sent', expectedAt: '2026-12-15T17:00:00.000Z', expectedBy: '2026-12-19T17:00:00.000Z', arrivedAt: null });
    expect(withdrawalDates(sent)?.replace(/\s/g, ' ')).toBe('Dec 15 – 19');
    expect(withdrawalDates({ ...sent, expectedBy: null })).toBe('Dec 15');
    expect(withdrawalDates({ ...sent, expectedAt: null, expectedBy: null })).toBe('Usually 1–5 business days');
    // Late: the days Whop gave stay; with none, not the wait that has already passed.
    expect(withdrawalDates({ ...sent, late: true })?.replace(/\s/g, ' ')).toBe('Dec 15 – 19');
    expect(withdrawalDates({ ...sent, expectedAt: null, expectedBy: null, late: true })).toBeNull();
    expect(withdrawalDates(w({ state: 'waiting', status: 'requested' }))).toBe('Usually 1–5 business days after sending');
    expect(withdrawalDates(w({ state: 'held', status: 'requested' }))).toBeNull();
    expect(withdrawalRef(sent)).toBe('1A2B3C4D');
  });
});

describe('estimates and arrivals that can’t be taken at their word', () => {
  it('an API with no state: recorded and arrived at the same moment is only sent', () => {
    const paid = '2026-12-12T04:35:09.000Z';
    expect(withdrawalStatus(w({ decidedAt: paid, arrivedAt: paid }))).toBe('Sent');
    expect(withdrawalStatus(w({ decidedAt: paid, arrivedAt: '2026-12-15T15:10:00.000Z' }))).toBe('Arrived');
  });

  it('a window that runs backwards shows its later day only', () => {
    const sent = w({ state: 'sent', expectedAt: '2027-01-09T17:00:00.000Z', expectedBy: '2027-01-04T17:00:00.000Z', arrivedAt: null });
    expect(withdrawalDates(sent)).toBe('Jan 9');
    expect(withdrawalExpected(sent, Date.parse('2027-01-02T18:00:00.000Z'))).toBe('within 7 days');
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
    expect(withdrawNote({ ...state, depositsEnabled: false })).toBe('Adding funds is closed.');
    expect(withdrawNote({ ...state, withdrawalsEnabled: false })).toBe('Withdrawals are closed.');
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
    expect(nothingToWithdraw(0n, 5000n)).toMatch(/Sell-backs can be withdrawn\.$/);
    // A fresh card deposit is unplayed and clearing: a sell-back waits for it to clear, so don't promise "right away".
    const fresh = nothingToWithdraw(0n, 2500n, 2500n, '2026-12-16T17:00:00.000Z')!;
    expect(fresh).toBe('Deposits have to be used on rips before they can be withdrawn. Card payments clear first, usually in a few days.');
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
    expect(destinationWait({ readyAt }, now)).toMatch(/^New bank: ready Thu, Dec 17, /);
    expect(destinationWait({ readyAt }, Date.parse(readyAt) + 1)).toBeNull();
    expect(destinationWait({}, now)).toBeNull();
    expect(destinationWait(null, now)).toBeNull();
  });
});

describe('a withdrawal refused because the bank couldn’t confirm the name', () => {
  it('says so, and offers another go', () => {
    const w = { id: 'w', amountCents: '2000', status: 'rejected' as const, state: 'declined' as const, createdAt: '2026-12-30T00:00:00.000Z', decidedAt: null };
    expect(withdrawalNext({ ...w, nameUnconfirmed: true })).toMatchObject({ text: expect.stringContaining('couldn’t confirm your name'), again: true });
    expect(withdrawalNext(w).text).not.toContain('name');
  });
});
