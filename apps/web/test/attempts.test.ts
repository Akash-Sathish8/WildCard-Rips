import { beforeEach, describe, expect, it, vi } from 'vitest';
// The client reads the page's address when it loads: tests have no page.
vi.hoisted(() => {
  (globalThis as { location?: unknown }).location ??= new URL('https://ripwildcard.com/');
});

import { ApiError } from '../src/api/client';
import { neverHappened, purchaseAttempt, readAttempt, saveAttempt, settleAttempt, withdrawalAttempt } from '../src/lib/attempts';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
});

describe('a request whose answer never came', () => {
  const attempt = { key: 'purchase-1', userId: 'u1', request: { packId: 'p' }, since: 1_000 };
  it('comes back as it was asked, for the same player only', () => {
    saveAttempt('purchase.p', attempt);
    expect(readAttempt('purchase.p', 'u1', 2_000)).toEqual(attempt);
    expect(readAttempt('purchase.p', 'u2', 2_000)).toBeNull();
    expect(readAttempt('purchase.p', null, 2_000)).toBeNull();
    expect(readAttempt('purchase.other', 'u1', 2_000)).toBeNull();
  });
  it('is gone once settled, after a day, or when it can’t be read', () => {
    saveAttempt('a', attempt);
    expect(readAttempt('a', 'u1', 1_000 + 25 * 3_600_000)).toBeNull();
    settleAttempt('a');
    expect(readAttempt('a', 'u1', 2_000)).toBeNull();
    for (const broken of ['{nope', JSON.stringify({ ...attempt, request: null })]) {
      store.set('attempt.a', broken);
      expect(readAttempt('a', 'u1', 2_000), broken).toBeNull();
    }
  });
});

describe('a withdrawal, kept under two names', () => {
  const mine = { key: 'k1', userId: 'u1', request: '2000', since: Date.now() - 1_000 };
  const newer = { ...mine, key: 'k2', since: mine.since + 500 };
  const theirs = { ...mine, key: 'k-u2', userId: 'u2' };
  const what = withdrawalAttempt('u1');

  it('is where the page before and the page after both look, and gone from both once answered', () => {
    saveAttempt(what, mine);
    expect([...store.keys()].sort()).toEqual(['attempt.withdraw', 'attempt.withdraw.u1']);
    for (const name of [what, 'withdraw', 'withdraw.u1']) expect(readAttempt(name, 'u1')).toEqual(mine);
    settleAttempt(what, 'u1');
    expect(store.size).toBe(0);
  });
  it('two of them: the later one, whichever name it is under', () => {
    saveAttempt('withdraw.u1', mine);
    saveAttempt('withdraw', newer);
    expect(readAttempt(what, 'u1')).toEqual(newer);
    saveAttempt('withdraw.u1', { ...newer, key: 'k3', since: newer.since + 1 });
    expect(readAttempt<string>(what, 'u1')?.key).toBe('k3');
  });
  it('someone else’s under the old name is never read, replaced or removed', () => {
    saveAttempt('withdraw', theirs);
    expect(readAttempt(what, 'u1')).toBeNull();
    saveAttempt(what, mine);
    settleAttempt(what, 'u1');
    expect([...store.keys()]).toEqual(['attempt.withdraw']);
    expect(readAttempt('withdraw', 'u2')).toEqual(theirs);
    // Too old to matter: it no longer holds the name.
    store.set('attempt.withdraw', JSON.stringify({ ...theirs, since: Date.now() - 25 * 3_600_000 }));
    saveAttempt(what, mine);
    expect(readAttempt('withdraw', 'u1')).toEqual(mine);
  });
  it('another amount asked for, answered or refused, never loses this one', () => {
    const [twenty, thirty] = [withdrawalAttempt('u1', '2000'), withdrawalAttempt('u1', '3000')];
    saveAttempt(twenty, mine);
    saveAttempt(thirty, { ...newer, request: '3000' });
    expect(readAttempt(twenty, 'u1', Date.now(), '2000')).toEqual(mine);
    settleAttempt(thirty, 'u1', '3000');
    expect(readAttempt(thirty, 'u1', Date.now(), '3000')).toBeNull();
    expect(readAttempt(twenty, 'u1', Date.now(), '2000')).toEqual(mine);
    saveAttempt(thirty, { ...newer, request: '3000' });
    settleAttempt(twenty, 'u1', '2000');
    expect(readAttempt<string>(thirty, 'u1', Date.now(), '3000')?.key).toBe('k2');
    settleAttempt(thirty, 'u1', '3000');
    expect(store.size).toBe(0);
  });
  it('storage full: the old one is found, and gone once answered', () => {
    saveAttempt('withdraw', mine);
    vi.stubGlobal('sessionStorage', { ...sessionStorage, setItem: () => { throw new Error('QuotaExceededError'); } });
    saveAttempt(what, mine);
    expect(readAttempt(what, 'u1')).toEqual(mine);
    settleAttempt(what, 'u1');
    expect(readAttempt(what, 'u1')).toBeNull();
  });
});

describe('a rip, kept the same way', () => {
  it('per pack and player, and where a page from before looks', () => {
    const rip = { key: 'k1', userId: 'u1', request: { packId: 'p' }, since: Date.now() };
    saveAttempt(purchaseAttempt('p', 'u1'), rip);
    saveAttempt(purchaseAttempt('p', 'u2'), { ...rip, key: 'k2', userId: 'u2' });
    expect(readAttempt('purchase.p', 'u1')).toEqual(rip);
    expect(readAttempt<object>(purchaseAttempt('p', 'u2'), 'u2')?.key).toBe('k2');
    settleAttempt(purchaseAttempt('p', 'u2'), 'u2');
    expect(readAttempt(purchaseAttempt('p', 'u1'), 'u1')).toEqual(rip);
    expect(readAttempt(purchaseAttempt('q', 'u1'), 'u1')).toBeNull();
  });
});

it('with one name, a second player’s is kept too: it is the one that could be sent again', () => {
  const first = { key: 'k1', userId: 'u1', request: 'jack', since: Date.now() - 1_000 };
  const second = { ...first, key: 'k2', userId: 'u2', since: Date.now() };
  saveAttempt('purchase.p', first);
  saveAttempt('purchase.p', second);
  expect(readAttempt('purchase.p', 'u2')).toEqual(second);
});

describe('what a refusal proves', () => {
  const never = (status: number, code: string) => neverHappened(new ApiError(status, code, ''));
  it('the server looked at this request and said no: it never happened', () => {
    for (const code of ['PRICE_CHANGED', 'ODDS_CHANGED', 'INSUFFICIENT_FUNDS', 'PACK_UNAVAILABLE']) expect(never(409, code), code).toBe(true);
  });
  it('anything said before the key is looked at, or no answer, proves nothing about an earlier try', () => {
    expect(never(0, 'NETWORK')).toBe(false);
    expect(never(500, 'INTERNAL')).toBe(false);
    expect(never(503, 'DECODING')).toBe(false);
    // Not our API's words: a proxy in between answered.
    expect(never(409, 'DECODING')).toBe(false);
    expect(never(413, 'INTERNAL')).toBe(false);
    expect(never(401, 'UNAUTHENTICATED')).toBe(false);
    expect(never(429, 'RATE_LIMITED')).toBe(false);
    expect(never(409, 'TERMS_REQUIRED')).toBe(false);
    // Someone else is signed in: they were refused, not the earlier try.
    expect(neverHappened(new ApiError(409, 'INVALID_STATE', '', { accountChanged: true }))).toBe(false);
  });
});
