import { beforeEach, describe, expect, it, vi } from 'vitest';
// The client reads the page's address when it loads: tests have no page.
vi.hoisted(() => {
  (globalThis as { location?: unknown }).location ??= new URL('https://ripwildcard.com/');
});

import { ApiError } from '../src/api/client';
import { adoptAttempt, neverHappened, purchaseAttempt, readAttempt, saveAttempt, settleAttempt, unansweredPurchase } from '../src/lib/attempts';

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
    store.set('attempt.a', '{nope');
    expect(readAttempt('a', 'u1', 2_000)).toBeNull();
  });
});

describe('one saved under an older name', () => {
  const old = { key: 'k-old', userId: 'u1', request: '2000', since: Date.now() };
  it('moves to the new one, once, for its own player', () => {
    saveAttempt('withdraw', old);
    expect(adoptAttempt('withdraw', 'withdraw.u2', 'u2')).toBeNull();
    expect(readAttempt('withdraw', 'u1')).toEqual(old);
    expect(adoptAttempt('withdraw', 'withdraw.u1', 'u1')).toEqual(old);
    expect([...store.keys()]).toEqual(['attempt.withdraw.u1']);
    settleAttempt('withdraw.u1');
    expect(adoptAttempt('withdraw', 'withdraw.u1', 'u1')).toBeNull();
  });
  it('a rip saved per pack for everyone becomes its player’s own', () => {
    const rip = { ...old, request: { packId: 'p' } };
    saveAttempt('purchase.p', rip);
    expect(unansweredPurchase('p', 'u2')).toBeNull();
    expect(unansweredPurchase('p', null)).toBeNull();
    expect(unansweredPurchase('p', 'u1')).toEqual(rip);
    expect([...store.keys()]).toEqual([`attempt.${purchaseAttempt('p', 'u1')}`]);
  });
  it('never replaces one already there', () => {
    const now = { ...old, key: 'k-new' };
    saveAttempt('withdraw', old);
    saveAttempt('withdraw.u1', now);
    expect(adoptAttempt('withdraw', 'withdraw.u1', 'u1')).toEqual(now);
    expect([...store.keys()]).toEqual(['attempt.withdraw.u1']);
  });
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
    expect(never(401, 'UNAUTHENTICATED')).toBe(false);
    expect(never(429, 'RATE_LIMITED')).toBe(false);
    expect(never(409, 'TERMS_REQUIRED')).toBe(false);
    // Someone else is signed in: they were refused, not the earlier try.
    expect(neverHappened(new ApiError(409, 'INVALID_STATE', '', { accountChanged: true }))).toBe(false);
  });
});
