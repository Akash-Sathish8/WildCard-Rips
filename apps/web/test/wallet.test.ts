import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../src/api/types';
import { birthdayDigits, birthdayIso, formatBirthday, isAdultBirthday, latestAdultBirthday, missingDetails } from '../src/features/wallet/identityDetails';
import {
  IN_FLIGHT_MS,
  checkoutOutcome,
  clearDepositInFlight,
  clearResumeToken,
  markResumeCredited,
  readDepositInFlight,
  resumeAllowed,
  retryPath,
  saveDepositInFlight,
  readPendingDeposit,
  savePendingDeposit,
  saveResumeToken,
} from '../src/features/wallet/pendingDeposit';

describe('ID check details', () => {
  const user = (over: Partial<User>): User =>
    ({ legalName: null, dateOfBirth: null, address: null, ...over }) as User;

  it("takes the server's list, else what the user lacks, else all three", () => {
    expect(missingDetails(['address', 'bogus'], null)).toEqual(['address']);
    expect(missingDetails(undefined, user({ legalName: { first: 'A', last: 'B' }, dateOfBirth: '1990-01-01' }))).toEqual(['address']);
    expect(missingDetails([], user({}))).toEqual(['name', 'birthday', 'address']);
    expect(missingDetails(null, null)).toEqual(['name', 'birthday', 'address']);
  });

  it('caps the birthday at 18 years ago, and not before 1900', () => {
    const today = new Date(2026, 10, 21);
    expect(latestAdultBirthday(today)).toBe('2008-11-21');
    expect(isAdultBirthday('2008-11-21', today)).toBe(true);
    expect(isAdultBirthday('2008-11-22', today)).toBe(false);
    expect(isAdultBirthday('1899-12-31', today)).toBe(false);
    expect(isAdultBirthday('1990-02-30', today)).toBe(false);
    expect(isAdultBirthday('', today)).toBe(false);
    // Feb 29 today: 18 years back has no Feb 29, so the cutoff is Feb 28.
    expect(latestAdultBirthday(new Date(2028, 1, 29))).toBe('2010-02-28');
  });
});

describe("Whop's checkout coming back", () => {
  it('reads the status Whop adds to the return page, and nothing else', () => {
    expect(checkoutOutcome('?payment=pay_1&status=succeeded')).toBe('succeeded');
    expect(checkoutOutcome('?status=failed')).toBe('failed');
    expect(checkoutOutcome('?status=canceled')).toBe('canceled');
    expect(checkoutOutcome('?status=paid')).toBeNull();
    expect(checkoutOutcome('')).toBeNull();
  });
});

describe('Pay and rip across the hosted checkout', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as { sessionStorage?: unknown }).sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  });
  afterEach(() => {
    delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  const mine = { userId: 'u1', offer: '2500 odds offer' };

  it('a bare ?resume=open link never opens a box', () => {
    expect(resumeAllowed('/packs/ace-reserve', 'u1')).toBeNull();
  });

  it('opens only after this tab paid and the deposit was credited, for that pack and that player', () => {
    saveResumeToken('dep-1', '/packs/ace-reserve?resume=open', mine.userId, mine.offer);
    expect(resumeAllowed('/packs/ace-reserve', 'u1')).toBeNull();
    markResumeCredited('dep-other');
    expect(resumeAllowed('/packs/ace-reserve', 'u1')).toBeNull();
    markResumeCredited('dep-1');
    expect(resumeAllowed('/packs/ace-reserve', 'u1')).toEqual(mine);
    expect(resumeAllowed('/packs/other-pack', 'u1')).toBeNull();
    expect(resumeAllowed('/packs/ace-reserve', 'u2')).toBeNull();
    expect(resumeAllowed('/packs/ace-reserve', undefined)).toBeNull();
    clearResumeToken();
    expect(resumeAllowed('/packs/ace-reserve', 'u1')).toBeNull();
  });

  it('one kept before it said whose it is opens nothing', () => {
    store.set('wallet.resumeOpen', JSON.stringify({ depositId: 'dep-1', path: '/packs/ace-reserve', credited: true }));
    expect(resumeAllowed('/packs/ace-reserve', 'u1')).toBeNull();
  });

  it('a payment on its way through the checkout says whose it is', () => {
    savePendingDeposit({ depositId: 'dep-1', resumeTo: '/wallet', userId: 'u1' });
    expect(readPendingDeposit()).toEqual({ depositId: 'dep-1', resumeTo: '/wallet', userId: 'u1' });
  });
});

describe('birthday field', () => {
  it('reads typed digits, ISO autofill and pastes', () => {
    expect(birthdayDigits('04 / 12 / 1990')).toBe('04121990');
    expect(birthdayDigits('1990-04-12')).toBe('04121990');
    expect(birthdayDigits('4/12/19901')).toBe('41219901');
  });
  it('formats as it is typed and gives ISO only when whole', () => {
    expect(formatBirthday('0')).toBe('0');
    expect(formatBirthday('041')).toBe('04 / 1');
    expect(formatBirthday('04121990')).toBe('04 / 12 / 1990');
    expect(birthdayIso('0412199')).toBe('');
    expect(birthdayIso('04121990')).toBe('1990-04-12');
  });
});

describe('Try again after a declined checkout', () => {
  it("reopens the pack's pay sheet when the player was paying for a pack", () => {
    expect(retryPath('/packs/mystery-box?resume=open')).toBe('/packs/mystery-box?sheet=pay');
  });
  it('reopens Add funds otherwise', () => {
    expect(retryPath('/wallet')).toBe('/wallet?sheet=deposit');
    expect(retryPath('/collection')).toBe('/wallet?sheet=deposit');
  });
});

describe('a deposit in flight across a reload', () => {
  const now = 1_800_000_000_000;
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size;
      },
    };
    vi.useFakeTimers({ toFake: ['Date'], now });
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it('is kept for the player who paid, and only them', () => {
    saveDepositInFlight({ depositId: 'dep-1', userId: 'u1', since: now });
    expect(readDepositInFlight('u1', now + 60_000)).toEqual({ depositId: 'dep-1', userId: 'u1', since: now });
    expect(readDepositInFlight('u2', now + 60_000)).toBeNull();
    // Still there for its owner.
    expect(readDepositInFlight('u1', now + 60_000)?.depositId).toBe('dep-1');
  });

  it('is forgotten after the time limit, so paying again is offered', () => {
    saveDepositInFlight({ depositId: 'dep-1', userId: 'u1', since: now });
    expect(readDepositInFlight('u1', now + IN_FLIGHT_MS - 1)).not.toBeNull();
    expect(readDepositInFlight('u1', now + IN_FLIGHT_MS)).toBeNull();
    expect(store.size).toBe(0);
  });

  it('never holds Add funds for a time from the future or a malformed record', () => {
    saveDepositInFlight({ depositId: 'dep-1', userId: 'u1', since: now + 10 * 60 * 60_000 });
    expect(readDepositInFlight('u1', now)).toBeNull();
    store.set('wallet.depositInFlight', '{"depositId":"dep-1"}');
    expect(readDepositInFlight('u1', now)).toBeNull();
    store.set('wallet.depositInFlight', 'not json');
    expect(readDepositInFlight('u1', now)).toBeNull();
  });

  it('two players on one device: each keeps their own, whoever paid last', () => {
    saveDepositInFlight({ depositId: 'dep-a', userId: 'u1', since: now });
    saveDepositInFlight({ depositId: 'dep-b', userId: 'u2', since: now + 1_000 });
    expect(readDepositInFlight('u1', now + 2_000)?.depositId).toBe('dep-a');
    expect(readDepositInFlight('u2', now + 2_000)?.depositId).toBe('dep-b');
    // Where a page from before looks: the first one's, until it's done.
    expect(JSON.parse(store.get('wallet.depositInFlight')!)).toMatchObject({ depositId: 'dep-a', userId: 'u1' });
    clearDepositInFlight('dep-b', 'u2', now + 2_000);
    expect(readDepositInFlight('u1', now + 2_000)?.depositId).toBe('dep-a');
    clearDepositInFlight('dep-a', 'u1', now + 2_000);
    expect(store.size).toBe(0);
  });

  it('saving one forgets those too old, whoever they were, and no live one', () => {
    const kept = (depositId: string, userId: string, age: number) => store.set(`wallet.depositInFlight.${userId}`, JSON.stringify({ depositId, userId, since: now - age }));
    kept('dep-old', 'u1', IN_FLIGHT_MS);
    kept('dep-older', 'u2', 30 * IN_FLIGHT_MS);
    kept('dep-live', 'u3', IN_FLIGHT_MS - 1);
    store.set('wallet.somethingElse', 'stays');
    saveDepositInFlight({ depositId: 'dep-new', userId: 'u4', since: now });
    expect([...store.keys()].sort()).toEqual(['wallet.depositInFlight', 'wallet.depositInFlight.u3', 'wallet.depositInFlight.u4', 'wallet.somethingElse']);
    expect(readDepositInFlight('u3')?.depositId).toBe('dep-live');
  });

  it('saving an older payment again leaves the live one a page from before keeps for someone else', () => {
    const theirs = JSON.stringify({ depositId: 'dep-b', userId: 'u2', since: now - 1_000 });
    store.set('wallet.depositInFlight', theirs);
    // Paid ten minutes ago, seen again now.
    saveDepositInFlight({ depositId: 'dep-a', userId: 'u1', since: now - 10 * 60_000 });
    expect(store.get('wallet.depositInFlight')).toBe(theirs);
    expect(readDepositInFlight('u2')?.depositId).toBe('dep-b');
    expect(readDepositInFlight('u1')?.depositId).toBe('dep-a');
  });

  it('keeps the wallet charge it waits on', () => {
    saveDepositInFlight({ depositId: 'dep-1', userId: 'u1', since: now, chargeId: 'charge-1' });
    expect(readDepositInFlight('u1', now)).toEqual({ depositId: 'dep-1', userId: 'u1', since: now, chargeId: 'charge-1' });
  });

  it('one kept by a page from before is found', () => {
    store.set('wallet.depositInFlight', JSON.stringify({ depositId: 'dep-1', userId: 'u1', since: now }));
    expect(readDepositInFlight('u1', now)?.depositId).toBe('dep-1');
    clearDepositInFlight('dep-1', 'u1', now);
    expect(store.size).toBe(0);
  });

  it('clearing one deposit leaves a newer one alone', () => {
    saveDepositInFlight({ depositId: 'dep-2', userId: 'u1', since: now });
    clearDepositInFlight('dep-1', 'u1', now);
    expect(readDepositInFlight('u1', now)?.depositId).toBe('dep-2');
    clearDepositInFlight('dep-2', 'u1', now);
    expect(readDepositInFlight('u1', now)).toBeNull();
  });
});
