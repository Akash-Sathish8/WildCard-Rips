import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The client reads the page's address when it loads (dev parity overrides): tests have no page.
vi.hoisted(() => {
  (globalThis as { location?: unknown }).location ??= new URL('https://ripwildcard.com/');
});

import { ApiError, LOGOUT_TIMEOUT_MS, READ_TIMEOUT_MS, SLOW_READ_TIMEOUT_MS, api, retryDelayMs, setAccountChangedHandler, setCatalogShared, setPageUser } from '../src/api/client';
import { PREFETCH_MAX, packsToPrefetch } from '../src/features/packs/prefetch';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

/** fetch that records each request's init, and answers with `answer` (or never, until aborted). */
function fakeFetch(answer: (() => Response) | 'never') {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn((url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (answer !== 'never') return Promise.resolve(answer());
    return new Promise<Response>((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
    });
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setCatalogShared(false);
});

describe('the catalog asked for without the cookie', () => {
  it('goes with the cookie until /me says the catalog is the shared one', async () => {
    const calls = fakeFetch(() => ok({ packs: [], categories: [] }));
    await api.packs();
    expect(calls[0]!.init.credentials).toBe('include');
  });

  it('goes without it for packs, a pack and categories once it is shared', async () => {
    expect(setCatalogShared(true)).toBe(true);
    expect(setCatalogShared(true)).toBe(false);
    const calls = fakeFetch(() => ok({ packs: [], categories: [] }));
    await api.packs();
    await api.pack('6f1c2c0e-58f5-4f0b-9d3a-1d2f3e4a5b6c');
    await api.categories();
    expect(calls.map((c) => c.init.credentials)).toEqual(['omit', 'omit', 'omit']);
  });

  it('never drops the cookie from anything personal', async () => {
    setCatalogShared(true);
    const calls = fakeFetch(() => ok({}));
    await api.me();
    await api.wallet();
    await api.pulls(5);
    expect(calls.map((c) => c.init.credentials)).toEqual(['include', 'include', 'include']);
  });

  it('goes back to the cookie when the viewer stops sharing it (an admin signs in)', async () => {
    setCatalogShared(true);
    expect(setCatalogShared(false)).toBe(true);
    const calls = fakeFetch(() => ok({ packs: [], categories: [] }));
    await api.packs();
    expect(calls[0]!.init.credentials).toBe('include');
  });
});

describe('a purchase', () => {
  const bought = () => ok({ pull: {}, balanceCents: '0', replayed: false });
  const bodyOf = (call: { init: RequestInit }) => JSON.parse(call.init.body as string) as Record<string, unknown>;

  it('sends the price, the odds version and the offer version the player was shown', async () => {
    const calls = fakeFetch(bought);
    await api.purchase('p', '1500', 'buy-shown-1', 'classic', 'a'.repeat(64), 'b'.repeat(64));
    expect(bodyOf(calls[0]!)).toEqual({ expectedPriceCents: '1500', expectedOddsVersion: 'a'.repeat(64), expectedOfferVersion: 'b'.repeat(64) });
    await api.purchase('p', '1500', 'buy-shown-2', 'wild', 'a'.repeat(64), 'b'.repeat(64));
    expect(bodyOf(calls[1]!)).toEqual({ expectedPriceCents: '1500', volatility: 'wild', expectedOddsVersion: 'a'.repeat(64), expectedOfferVersion: 'b'.repeat(64) });
  });

  it('leaves out a version an older server did not give, rather than sending an empty one', async () => {
    const calls = fakeFetch(bought);
    await api.purchase('p', '1500', 'buy-old-1', 'classic', 'a'.repeat(64));
    await api.purchase('p', '1500', 'buy-old-2', 'classic', null, null);
    expect(calls.map(bodyOf)).toEqual([{ expectedPriceCents: '1500', expectedOddsVersion: 'a'.repeat(64) }, { expectedPriceCents: '1500' }]);
  });
});

describe('after a purchase refused because the pack moved', () => {
  const refused = (code: string) => () => new Response(JSON.stringify({ error: { code, message: 'x' } }), { status: 409 });

  it('asks for the catalog with the cookie for a minute (past the edge copy), then without it again', async () => {
    vi.useFakeTimers();
    setCatalogShared(true);
    for (const code of ['PRICE_CHANGED', 'ODDS_CHANGED', 'PACK_UNAVAILABLE']) {
      fakeFetch(refused(code));
      await expect(api.purchase('p', '1500', 'buy-1')).rejects.toMatchObject({ code });
      const calls = fakeFetch(() => ok({ packs: [], categories: [] }));
      await api.pack('6f1c2c0e-58f5-4f0b-9d3a-1d2f3e4a5b6c');
      await api.packs();
      expect(calls.map((c) => c.init.credentials)).toEqual(['include', 'include']);
      await vi.advanceTimersByTimeAsync(60_000);
      await api.packs();
      expect(calls[2]!.init.credentials).toBe('omit');
    }
  });

  it('not for a refusal that says nothing about the pack', async () => {
    // Well past any minute the test above started.
    vi.useFakeTimers({ now: Date.now() + 10 * 60_000 });
    setCatalogShared(true);
    fakeFetch(refused('INSUFFICIENT_FUNDS'));
    await expect(api.purchase('p', '1500', 'buy-2')).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    const calls = fakeFetch(() => ok({ packs: [], categories: [] }));
    await api.packs();
    expect(calls[0]!.init.credentials).toBe('omit');
  });
});

describe('a read that never answers', () => {
  beforeEach(() => vi.useFakeTimers());

  it('fails as a dropped connection after the timeout', async () => {
    fakeFetch('never');
    const read = api.packs();
    const result = expect(read).rejects.toMatchObject({ code: 'NETWORK', status: 0 });
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
    await result;
    await expect(read).rejects.toBeInstanceOf(ApiError);
  });

  it('is not cut short before the timeout', async () => {
    fakeFetch('never');
    let settled = false;
    const read = api.me().finally(() => (settled = true));
    read.catch(() => {});
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
  });

  it('gives a read that waits on Whop (wallet, withdrawal fee) longer than Whop gets on the server', async () => {
    fakeFetch('never');
    for (const read of [() => api.wallet(), () => api.payoutAccount()]) {
      let settled = false;
      const r = read().finally(() => (settled = true));
      r.catch(() => {});
      // The server gives each Whop call 20 s, and some reads make two in a row.
      await vi.advanceTimersByTimeAsync(40_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(SLOW_READ_TIMEOUT_MS - 40_000);
      await expect(r).rejects.toMatchObject({ code: 'NETWORK' });
    }
  });

  it("leaves a payout alone: Whop can be slow, and giving up wouldn't say whether it happened", async () => {
    const calls = fakeFetch('never');
    let settled = false;
    void api.withdraw('2500', 'withdraw-key').then(
      () => (settled = true),
      () => (settled = true),
    );
    await vi.advanceTimersByTimeAsync(SLOW_READ_TIMEOUT_MS * 4);
    expect(settled).toBe(false);
    expect(calls[0]!.init.signal ?? null).toBeNull();
  });

  it('a sale that never answers is sent again with the same key, then says so', async () => {
    const calls = fakeFetch('never');
    const sale = expect(api.sell('pull-1', '2500', 'sell-key')).rejects.toMatchObject({ code: 'NETWORK' });
    await vi.advanceTimersByTimeAsync(90_000);
    await sale;
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((c) => (c.init.headers as Record<string, string>)['idempotency-key']))).toEqual(new Set(['sell-key']));
  });
});

describe('a busy API on the first /me', () => {
  it('is asked once more, so a blip is not the "can\'t connect" screen', async () => {
    let n = 0;
    const calls = fakeFetch(() => (++n === 1 ? new Response(JSON.stringify({ error: { code: 'BUSY', message: 'Busy' } }), { status: 503 }) : ok({ user: null })));
    await expect(api.me()).resolves.toEqual({ user: null });
    expect(calls).toHaveLength(2);
  });

  it('only once, and never for maintenance or another read', async () => {
    const busy = () => new Response(JSON.stringify({ error: { code: 'BUSY', message: 'Busy' } }), { status: 503 });
    let calls = fakeFetch(busy);
    await expect(api.me()).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(2);
    calls = fakeFetch(() => new Response(JSON.stringify({ error: { code: 'MAINTENANCE', message: 'Back soon' } }), { status: 503 }));
    await expect(api.me()).rejects.toMatchObject({ code: 'MAINTENANCE' });
    expect(calls).toHaveLength(1);
    calls = fakeFetch(busy);
    await expect(api.wallet()).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(1);
  });
});

describe('pack pages fetched ahead', () => {
  const shelf = Array.from({ length: 12 }, (_, i) => `p${i}`);

  it('fetches the one in view and the next few, never the whole catalog', () => {
    expect(packsToPrefetch(shelf, 0)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
    expect(packsToPrefetch(shelf, 0)).toHaveLength(PREFETCH_MAX);
  });

  it('wraps to the start from the end of a shelf', () => {
    expect(packsToPrefetch(shelf, 10)).toEqual(['p10', 'p11', 'p0', 'p1', 'p2', 'p3']);
  });

  it('takes a short shelf whole, and an empty one or a stray index without trouble', () => {
    expect(packsToPrefetch(['a', 'b'], 1)).toEqual(['b', 'a']);
    expect(packsToPrefetch([], 3)).toEqual([]);
    expect(packsToPrefetch(['a', 'b'], -1)).toEqual(['a', 'b']);
    expect(packsToPrefetch(['a', 'b'], 9)).toEqual(['b', 'a']);
  });
});

describe('retrying a busy server', () => {
  it('waits 1 to 2 s, then 2 to 4 s: a crowd retrying gives an overloaded server room, never three tries in a second', () => {
    expect(retryDelayMs(0, 0)).toBe(1000);
    expect(retryDelayMs(0, 0.999)).toBeLessThan(2000);
    expect(retryDelayMs(1, 0)).toBe(2000);
    expect(retryDelayMs(1, 0.999)).toBeLessThan(4000);
  });
});

describe('signing out', () => {
  it('a logout request that never answers gives up after 5 s, so sign-out can try again (writes otherwise wait)', async () => {
    vi.useFakeTimers();
    fakeFetch('never');
    const out = api.logout().then(
      () => 'ok',
      (e: unknown) => (e instanceof ApiError ? e.code : String(e)),
    );
    await vi.advanceTimersByTimeAsync(LOGOUT_TIMEOUT_MS + 10);
    expect(await out).toBe('NETWORK');
  });
});

describe('whose page a write came from', () => {
  const bodyOf = (call: { init: RequestInit }) => JSON.parse(call.init.body as string) as Record<string, unknown>;
  afterEach(() => {
    setPageUser(null);
    setAccountChangedHandler(null);
  });

  it('every signed-in write says it; one that follows another keeps the player who started it; signing in says nothing', async () => {
    const calls = fakeFetch(() => ok({ account: {}, user: {}, ok: true }));
    setPageUser('u1');
    await api.saveBank({ routingNumber: '1', accountNumber: '2', accountType: 'checking' });
    await api.acceptTerms();
    await api.deleteAccount({ expectedBalanceCents: '0', expectedItems: 0 });
    setPageUser('u2');
    await api.savePlaid('public-x', 'u1');
    await api.verifyEmailAuth('a@b.co', '123456', '');
    await api.logout();
    setPageUser(null);
    await api.acceptTerms();
    expect(calls.map((c) => bodyOf(c).userId)).toEqual(['u1', 'u1', 'u1', 'u1', undefined, undefined, undefined]);
    // In the body: a new header would need its own CORS permission from the API first.
    expect(Object.keys(calls[0]!.init.headers as object).filter((h) => h !== 'x-dev-region').sort()).toEqual(['accept', 'content-type', 'x-rip-client']);
  });

  it('refused because someone else is signed in: the app hears it, whichever write it was', async () => {
    const message = 'Another account is signed in now. Sign back in to carry on.';
    fakeFetch(() => new Response(JSON.stringify({ error: { code: 'INVALID_STATE', message, details: { accountChanged: true } } }), { status: 409 }));
    const heard = vi.fn();
    setAccountChangedHandler(heard);
    await expect(api.setUsername('someone')).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(heard).toHaveBeenCalledExactlyOnceWith(message);
  });
});
