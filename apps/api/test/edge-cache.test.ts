import { describe, expect, it, vi } from 'vitest';
import {
  EDGE_ASK_LET_GO_MS,
  EDGE_FOLLOW_WAIT_MS,
  EDGE_FRESH_SECONDS,
  EDGE_KEEP_SECONDS,
  EDGE_RESCUE_SECONDS,
  EDGE_RESCUE_WAIT_MS,
  InFlight,
  REFRESH_EVERY_MS,
  RefreshGate,
  STORED_AT_HEADER,
  answerWithin,
  edgeCatalogKey,
  edgeCopyState,
  presentsCredentials,
  publicAnswer,
  serveCatalog,
  sharedAskHeaders,
  sharedAskUrl,
  type CatalogIo,
  type EdgeAnswer,
} from '../deploy/src/edge-cache';

describe('the edge copy of a signed-out catalog answer', () => {
  const stored = 1_800_000_000_000;

  it('is served as is while fresh', () => {
    expect(edgeCopyState(String(stored), stored)).toBe('fresh');
    expect(edgeCopyState(String(stored), stored + EDGE_FRESH_SECONDS * 1000)).toBe('fresh');
  });

  it('past fresh is still served, and replaced behind the answer', () => {
    expect(edgeCopyState(String(stored), stored + EDGE_FRESH_SECONDS * 1000 + 1)).toBe('stale');
    expect(edgeCopyState(String(stored), stored + (EDGE_KEEP_SECONDS - 1) * 1000)).toBe('stale');
  });

  it('past 10 minutes is not served on its own, only when the API fails (for up to an hour)', () => {
    expect(edgeCopyState(String(stored), stored + EDGE_KEEP_SECONDS * 1000 + 1)).toBe('rescue');
    expect(EDGE_RESCUE_SECONDS).toBe(3600);
  });

  it('starts one refresh per copy at a time, not one per visitor', () => {
    const gate = new RefreshGate();
    const key = 'https://edge-catalog.internal/packs?__geo=US-NC&__origin=';
    expect(gate.claim(key, 0)).toBe(true);
    for (let i = 1; i < 500; i++) expect(gate.claim(key, i)).toBe(false);
    // Another pack refreshes on its own.
    expect(gate.claim(`${key}x`, 1)).toBe(true);
    // Done: the next stale visitor starts the next one.
    gate.done(key);
    expect(gate.claim(key, 600)).toBe(true);
    // One that never reports back is let go.
    expect(gate.claim(key, 600 + REFRESH_EVERY_MS - 1)).toBe(false);
    expect(gate.claim(key, 600 + REFRESH_EVERY_MS)).toBe(true);
  });

  it('a copy with no readable time is replaced', () => {
    expect(edgeCopyState(null, stored)).toBe('stale');
    expect(edgeCopyState('soon', stored)).toBe('stale');
  });

  it('is kept longer than it is fresh, but not for long', () => {
    expect(EDGE_KEEP_SECONDS).toBeGreaterThan(EDGE_FRESH_SECONDS);
    expect(EDGE_KEEP_SECONDS).toBeLessThanOrEqual(600);
  });

  it('a visitor with a rescue copy waits a few seconds for the API, not its whole start', async () => {
    expect(EDGE_RESCUE_WAIT_MS).toBeLessThanOrEqual(3000);
    const starting = new Promise<string>((resolve) => setTimeout(() => resolve('late'), 200));
    expect(await answerWithin(starting, 20)).toBeNull();
    expect(await answerWithin(Promise.resolve('now'), 20)).toBe('now');
    await expect(answerWithin(Promise.reject(new Error('down')), 20)).rejects.toThrow('down');
  });
});

describe('a crowd on a catalog page the edge has no copy of (launch, deploy, restart)', () => {
  const KEY = 'https://edge-catalog.internal/v2/packs?__geo=US-NC&__origin=';
  const stored = 1_800_000_000_000;

  /** A fake edge: one cache slot, an API whose answers the test controls, the Worker's BUSY counted. */
  function edge(opts: { copyAgeMs?: number; api: () => Promise<Response> }) {
    let copy: Response | undefined = opts.copyAgeMs === undefined ? undefined : new Response('{"packs":"old"}', { headers: { [STORED_AT_HEADER]: String(stored - opts.copyAgeMs) } });
    const calls = { asks: 0, puts: 0, busy: 0 };
    const later: Promise<unknown>[] = [];
    const gate = new RefreshGate();
    const inFlight = new InFlight<EdgeAnswer>();
    const io: CatalogIo = {
      key: KEY,
      match: async () => copy?.clone(),
      put: async (c) => {
        calls.puts++;
        copy = c;
      },
      ask: () => {
        calls.asks++;
        return opts.api();
      },
      waitUntil: (p) => void later.push(p),
      busy: () => {
        calls.busy++;
        return Response.json({ error: { code: 'BUSY', details: { reason: 'edge' } } }, { status: 503 });
      },
      now: () => stored,
    };
    const visit = () => serveCatalog(io, gate, inFlight);
    const settle = () => Promise.all(later);
    return { visit, calls, settle };
  }
  /** A catalog answer the API marked as the same for everyone (routes.ts sharedByEveryone). */
  const pub = (body: unknown, headers: Record<string, string> = {}) => Response.json(body, { headers: { 'cache-control': 'public, max-age=0', ...headers } });
  /** `value()` after `ms` (a throw becomes a failed answer). */
  const slow = <T>(ms: number, value: () => T) =>
    new Promise<T>((resolve, reject) =>
      setTimeout(() => {
        try {
          resolve(value());
        } catch (err) {
          reject(err);
        }
      }, ms),
    );
  const crowd = <T>(n: number, f: () => Promise<T>) => Promise.all(Array.from({ length: n }, f));
  /** Settles every visit (rejections included), so a crowd's results can be counted. */
  const crowdSettled = <T>(n: number, f: () => Promise<T>) => Promise.allSettled(Array.from({ length: n }, f));

  it('with no copy: one visitor asks the API, the other 49 share its answer, and it is stored once', async () => {
    const e = edge({ api: () => slow(20, () => pub({ packs: 'new' })) });
    const answers = await crowd(50, e.visit);
    expect(e.calls.asks).toBe(1);
    expect(answers.every((r) => r.status === 200 && r.headers.get('x-edge-cache') === 'MISS')).toBe(true);
    expect(await Promise.all(answers.map((r) => r.json()))).toEqual(Array(50).fill({ packs: 'new' }));
    // The browser never keeps it: the edge does.
    expect(answers.every((r) => r.headers.get('cache-control') === 'no-store')).toBe(true);
    await e.settle();
    expect(e.calls.puts).toBe(1);
    // Now a copy: the next visitor gets it from the edge.
    const next = await e.visit();
    expect(next.headers.get('x-edge-cache')).toBe('HIT');
    expect(e.calls.asks).toBe(1);
  });

  it('with no copy and the API down: one API call, one error for the asker, a fast BUSY for the rest', async () => {
    const e = edge({ api: () => slow(10, () => { throw new Error('connection refused'); }) });
    const results = await crowdSettled(30, e.visit);
    expect(e.calls.asks).toBe(1);
    // The asker's error goes to the Worker (which answers BUSY and logs it once); the others get BUSY directly.
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const busy = results.filter((r): r is PromiseFulfilledResult<Response> => r.status === 'fulfilled');
    expect(busy.every((r) => r.value.status === 503)).toBe(true);
    expect(e.calls.busy).toBe(29);
    // The failed ask isn't remembered: the next visitor asks again.
    await e.visit().catch(() => undefined);
    expect(e.calls.asks).toBe(2);
  });

  it('with no copy and the API slow to start: the crowd waits for the one ask, then BUSY after 10 s', async () => {
    vi.useFakeTimers();
    try {
      let answer!: (r: Response) => void;
      const e = edge({ api: () => new Promise<Response>((r) => (answer = r)) });
      const visits = Array.from({ length: 20 }, e.visit);
      await vi.advanceTimersByTimeAsync(EDGE_FOLLOW_WAIT_MS - 1);
      expect(e.calls.busy).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(e.calls.busy).toBe(19);
      // The asker still gets the API's answer when it comes.
      answer(pub({ packs: 'new' }));
      const results = await Promise.all(visits);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 503)).toHaveLength(19);
      expect(e.calls.asks).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('with a rescue copy and the API slow: everyone gets the copy after 3 s, from one API call', async () => {
    vi.useFakeTimers();
    try {
      const e = edge({ copyAgeMs: (EDGE_KEEP_SECONDS + 60) * 1000, api: () => slow(60_000, () => pub({ packs: 'new' })) });
      const visits = Promise.all(Array.from({ length: 40 }, e.visit));
      await vi.advanceTimersByTimeAsync(EDGE_RESCUE_WAIT_MS);
      const answers = await visits;
      expect(answers.every((r) => r.headers.get('x-edge-cache') === 'RESCUE')).toBe(true);
      expect(await answers[0]!.json()).toEqual({ packs: 'old' });
      expect(e.calls).toMatchObject({ asks: 1, busy: 0 });
      // The API's answer still replaces the copy when it comes.
      await vi.advanceTimersByTimeAsync(60_000);
      await e.settle();
      expect(e.calls.puts).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('with a rescue copy and the API down or failing: everyone gets the copy, from one API call', async () => {
    for (const api of [() => slow(5, (): Response => { throw new Error('down'); }), () => slow(5, () => new Response('oops', { status: 502 }))]) {
      const e = edge({ copyAgeMs: (EDGE_KEEP_SECONDS + 60) * 1000, api });
      const answers = await crowd(25, e.visit);
      expect(answers.every((r) => r.headers.get('x-edge-cache') === 'RESCUE')).toBe(true);
      expect(e.calls).toMatchObject({ asks: 1, busy: 0, puts: 0 });
    }
  });

  it('a page the API refuses (404) is passed on to the whole crowd, from one API call, and not stored', async () => {
    const e = edge({ api: () => slow(5, () => Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })) });
    const answers = await crowd(10, e.visit);
    expect(answers.every((r) => r.status === 404 && !r.headers.get('x-edge-cache'))).toBe(true);
    await e.settle();
    expect(e.calls).toMatchObject({ asks: 1, puts: 0 });
  });

  it('a stale copy is still served at once, with one refresh behind it', async () => {
    const e = edge({ copyAgeMs: (EDGE_FRESH_SECONDS + 5) * 1000, api: () => slow(5, () => pub({ packs: 'new' })) });
    const answers = await crowd(20, e.visit);
    expect(answers.every((r) => r.headers.get('x-edge-cache') === 'STALE')).toBe(true);
    await e.settle();
    expect(e.calls).toMatchObject({ asks: 1, puts: 1 });
  });

  it('an ask that never settles is let go, so the page is not stuck behind it', async () => {
    const asks = new InFlight<string>();
    const hung = new Promise<string>(() => {});
    expect(asks.join('k', 0, () => hung).leader).toBe(true);
    expect(asks.join('k', EDGE_ASK_LET_GO_MS - 1, () => Promise.resolve('x')).leader).toBe(false);
    expect(asks.join('k', EDGE_ASK_LET_GO_MS, () => Promise.resolve('x')).leader).toBe(true);
    // Another page has its own.
    expect(asks.join('other', 1, () => hung).leader).toBe(true);
  });
  // --- Signed-in answers are never stored or shared (finding: the edge could serve one to everyone) ---

  it('an answer the API did not mark public (its default no-store) is never stored and never given to another visitor', async () => {
    let n = 0;
    // What a signed-in answer looks like if one ever came back on this path: per-request, no-store.
    const e = edge({ api: () => slow(10, () => Response.json({ viewer: `user-${++n}` }, { headers: { 'cache-control': 'no-store' } })) });
    const answers = await crowd(12, e.visit);
    const bodies = (await Promise.all(answers.map((r) => r.json()))) as Array<{ viewer: string }>;
    // Every visitor got an answer fetched by their own request: no two share one.
    expect(new Set(bodies.map((b) => b.viewer)).size).toBe(12);
    expect(e.calls.asks).toBe(12);
    expect(answers.every((r) => r.status === 200 && r.headers.get('cache-control') === 'no-store' && !r.headers.get('x-edge-cache'))).toBe(true);
    await e.settle();
    expect(e.calls.puts).toBe(0);
    // Still nothing to serve from: the next visitor asks again.
    expect(await (await e.visit()).json()).toEqual({ viewer: 'user-13' });
  });

  it('fails closed on every marker of a per-user answer, even next to "public"', async () => {
    const perUser: Array<Record<string, string>> = [
      {},
      { 'cache-control': 'no-store' },
      { 'cache-control': 'private' },
      { 'cache-control': 'public, no-store' },
      { 'cache-control': 'PUBLIC, Private, max-age=60' },
      { 'cache-control': 'public, no-cache' },
      { 'cache-control': 'max-age=60' },
      { 'cache-control': 'public, max-age=0', 'set-cookie': 'rip_session=abcdefghijklmnopqrstuvwxyz; Path=/; HttpOnly' },
      { 'cache-control': 'public, max-age=0', 'set-cookie': 'other=1' },
      { 'cache-control': 'public, max-age=0', vary: 'Origin, Cookie' },
      { 'cache-control': 'public, max-age=0', vary: 'authorization' },
      { 'cache-control': 'public, max-age=0', vary: '*' },
    ];
    for (const headers of perUser) {
      let n = 0;
      const e = edge({ api: () => slow(5, () => Response.json({ viewer: ++n }, { headers })) });
      const answers = await crowd(5, e.visit);
      const viewers = (await Promise.all(answers.map((r) => r.json()))) as Array<{ viewer: number }>;
      expect(new Set(viewers.map((b) => b.viewer)).size, JSON.stringify(headers)).toBe(5);
      // A cookie the API set reaches at most the visitor whose own request produced it, and no copy.
      await e.settle();
      expect(e.calls.puts, JSON.stringify(headers)).toBe(0);
      expect((await e.visit()).headers.get('x-edge-cache'), JSON.stringify(headers)).toBeNull();
    }
    // The opt-in itself, with the CORS Vary the API always sends.
    const ok: EdgeAnswer = { status: 200, statusText: 'OK', headers: [['cache-control', 'public, max-age=0'], ['vary', 'Origin']], body: new ArrayBuffer(0) };
    expect(publicAnswer(ok)).toBe(true);
    expect(publicAnswer({ ...ok, status: 206 })).toBe(false);
    expect(publicAnswer({ ...ok, headers: [...ok.headers, ['Set-Cookie', 'a=1']] })).toBe(false);
    expect(publicAnswer({ ...ok, headers: [...ok.headers, ['Cache-Control', 'private']] })).toBe(false);
  });

  it('a stale or rescue copy is not replaced by an answer the API did not mark public', async () => {
    const stale = edge({ copyAgeMs: (EDGE_FRESH_SECONDS + 5) * 1000, api: () => slow(5, () => Response.json({ viewer: 'ann' })) });
    const answers = await crowd(10, stale.visit);
    expect(await Promise.all(answers.map((r) => r.json()))).toEqual(Array(10).fill({ packs: 'old' }));
    await stale.settle();
    expect(stale.calls).toMatchObject({ asks: 1, puts: 0 });

    let n = 0;
    const rescue = edge({ copyAgeMs: (EDGE_KEEP_SECONDS + 60) * 1000, api: () => slow(5, () => Response.json({ viewer: ++n })) });
    const got = (await Promise.all((await crowd(6, rescue.visit)).map((r) => r.json()))) as Array<{ viewer?: number }>;
    expect(new Set(got.map((b) => b.viewer)).size).toBe(6);
    await rescue.settle();
    expect(rescue.calls.puts).toBe(0);
  });

  it('a follower whose own ask fails after an unshared answer gets BUSY, not the asker’s answer', async () => {
    let n = 0;
    const e = edge({
      api: () =>
        slow(5, () => {
          if (++n > 1) throw new Error('down');
          return Response.json({ viewer: 'ann' });
        }),
    });
    const answers = await crowd(4, e.visit);
    expect(answers.filter((r) => r.status === 200)).toHaveLength(1);
    expect(answers.filter((r) => r.status === 503)).toHaveLength(3);
  });
});

describe('which requests the edge treats as signed out', () => {
  const url = (path: string) => new URL(`https://api.ripwildcard.com${path}`);
  const GEO = { country: 'US', regionCode: 'NC' };
  const key = (headers: Record<string, string>, path = '/packs', geo = GEO, method = 'GET') => edgeCatalogKey(method, url(path), new Headers(headers), geo);
  const TOKEN = 'abcdefghijklmnopqrstuvwxyz';
  /** Cookie headers the API reads a session from (web-session.ts cookieToken trims names and values). */
  const SESSION_COOKIES = [
    `rip_session=${TOKEN}`,
    `__Host-rip_session=${TOKEN}`,
    `a=1; rip_session=${TOKEN}`,
    `a=1;rip_session=${TOKEN}`,
    `rip_session =${TOKEN}`,
    ` rip_session=${TOKEN}`,
    `a=1;\t__Host-rip_session = ${TOKEN}`,
    `a=1 ; rip_session\t=${TOKEN}; b=2`,
  ];

  it('any spelling of the session cookie the API accepts, or any Authorization header, is signed in: no key, never shared', () => {
    for (const cookie of SESSION_COOKIES) {
      expect(presentsCredentials(new Headers({ cookie })), cookie).toBe(true);
      for (const path of ['/packs', '/categories', '/packs/0b9f3c1e-8a55-4c8e-9a51-0d3f6a1c2b7e']) expect(key({ cookie }, path), cookie).toBeNull();
    }
    for (const authorization of [`Bearer ${TOKEN}`, `bearer  ${TOKEN}`, 'Basic x', '']) expect(key({ authorization }), authorization).toBeNull();
    // Spellings the API would not accept are still kept out: wider is the safe direction.
    expect(key({ cookie: 'RIP_SESSION=x' })).toBeNull();
    expect(key({ cookie: 'x=rip_session' })).toBeNull();
  });

  it('a signed-in and a signed-out request for the same page at the same time never meet', async () => {
    const asked: Headers[] = [];
    const inFlight = new InFlight<EdgeAnswer>();
    const gate = new RefreshGate();
    /** The Worker's fetch for a catalog path (index.ts), with a fake API that answers by who asked. */
    const api = async (headers: Headers) => {
      asked.push(headers);
      await new Promise((r) => setTimeout(r, 10));
      const signedIn = presentsCredentials(headers);
      return Response.json({ viewer: signedIn ? 'ann' : null }, { headers: { 'cache-control': signedIn ? 'no-store' : 'public, max-age=0' } });
    };
    let copy: Response | undefined;
    const worker = (headers: Record<string, string>) => {
      const h = new Headers(headers);
      const k = edgeCatalogKey('GET', url('/packs'), h, GEO);
      if (!k) return api(h);
      return serveCatalog(
        { key: k, match: async () => copy?.clone(), put: async (c) => void (copy = c), ask: () => api(sharedAskHeaders(h)), waitUntil: () => undefined, busy: () => new Response(null, { status: 503 }), now: () => 1_800_000_000_000 },
        gate,
        inFlight,
      );
    };
    const visits = [
      worker({ cookie: `rip_session =${TOKEN}` }),
      worker({}),
      worker({ authorization: `Bearer ${TOKEN}` }),
      worker({ cookie: '_ga=1' }),
      worker({ cookie: `a=1;\t__Host-rip_session=${TOKEN}` }),
      worker({}),
    ];
    const bodies = (await Promise.all((await Promise.all(visits)).map((r) => r.json()))) as Array<{ viewer: string | null }>;
    expect(bodies.map((b) => b.viewer)).toEqual(['ann', null, 'ann', null, 'ann', null]);
    // Three signed-in asks of their own, one shared ask for the three signed-out visitors.
    expect(asked.filter((h) => presentsCredentials(h))).toHaveLength(3);
    expect(asked.filter((h) => !presentsCredentials(h))).toHaveLength(1);
    // The copy is the signed-out answer, and a signed-in request after it still goes to the API.
    expect(await copy!.json()).toEqual({ viewer: null });
    expect(await (await worker({ cookie: `rip_session=${TOKEN}` })).json()).toEqual({ viewer: 'ann' });
    expect(await (await worker({})).json()).toEqual({ viewer: null });
  });

  it('the shared ask carries nothing of the visitor but what the answer is keyed on', () => {
    const sent = sharedAskHeaders(
      new Headers({
        cookie: `_ga=1; session=${TOKEN}`,
        authorization: `Bearer ${TOKEN}`,
        'x-ops-secret': 's',
        'x-job-secret': 's',
        'x-dev-region': 'US-CA',
        'x-forwarded-for': '1.2.3.4',
        'idempotency-key': 'k',
        'if-none-match': '"x"',
        'x-rip-client': 'web',
        origin: 'https://ripwildcard.com',
        accept: 'application/json',
      }),
    );
    expect(Object.fromEntries(sent)).toEqual({ origin: 'https://ripwildcard.com', accept: 'application/json' });
  });

  it('where the API trusts the region header (the soak copy), the shared ask carries it and the key holds it', () => {
    const nc = new Headers({ 'x-dev-region': 'US-NC', cookie: '_ga=1', 'x-ops-secret': 's' });
    const ca = new Headers({ 'x-dev-region': 'US-CA' });
    // Production: the header is not passed on and cannot split or steer the key.
    expect(Object.fromEntries(sharedAskHeaders(nc))).toEqual({});
    expect(edgeCatalogKey('GET', url('/packs'), nc, GEO)).toBe(edgeCatalogKey('GET', url('/packs'), ca, GEO));
    // Soak: the API reads the region from it, so it goes with the ask (alone) and into the key.
    expect(Object.fromEntries(sharedAskHeaders(nc, true))).toEqual({ 'x-dev-region': 'US-NC' });
    const keys = [nc, ca, new Headers()].map((h) => edgeCatalogKey('GET', url('/packs'), h, GEO, true));
    expect(new Set(keys).size).toBe(3);
    expect(keys[0]).toBe('https://edge-catalog.internal/v2/packs?__geo=dev%3AUS-NC&__origin=');
    // A signed-in request is still never keyed there.
    expect(edgeCatalogKey('GET', url('/packs'), new Headers({ 'x-dev-region': 'US-NC', authorization: `Bearer ${TOKEN}` }), GEO, true)).toBeNull();
  });

  it('keeps regions, origins, pages and queries apart, and reads no copy stored before this version', () => {
    const base = key({});
    expect(base).toBe('https://edge-catalog.internal/v2/packs?__geo=US-NC&__origin=');
    const others = [
      key({}, '/packs', { country: 'US', regionCode: 'CA' }),
      key({}, '/packs', { country: 'CA', regionCode: 'NC' }),
      key({ origin: 'https://ripwildcard.com' }),
      key({ origin: 'https://evil.example' }),
      key({}, '/packs?category=bottles'),
      key({}, '/categories'),
      key({}, '/packs/0b9f3c1e-8a55-4c8e-9a51-0d3f6a1c2b7e'),
    ];
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
    expect(others.every((k) => k !== null)).toBe(true);
    // A visitor cannot choose the region or origin part of the key from the query string.
    expect(key({}, '/packs?__geo=US-CA&__origin=https%3A%2F%2Fripwildcard.com')).toBe(base);
    // The old key (no version) held answers stored without the API's opt-in.
    expect(base).not.toContain('edge-catalog.internal/packs');
    // Only catalog reads are keyed at all.
    for (const path of ['/me', '/wallet', '/packs/0b9f3c1e-8a55-4c8e-9a51-0d3f6a1c2b7e/purchase', '/packs/x', '/vault']) expect(key({}, path), path).toBeNull();
    expect(key({}, '/packs', GEO, 'POST')).toBeNull();
    expect(key({}, '/packs', GEO, 'HEAD')).toBeNull();
  });

  it('keys a percent-encoded or upper-case spelling of a catalog route as that route, and asks the API for it', () => {
    const id = '0fd38515-3111-4784-a2e3-35d8777f8e56';
    const spellings: Array<[string, string]> = [
      ['/%70acks', '/packs'],
      ['/%63ategories', '/categories'],
      ['/p%61cks?category=bottles', '/packs?category=bottles'],
      [`/%70acks/${id}?odds=first`, `/packs/${id}?odds=first`],
      [`/packs%2F${id}`, `/packs/${id}`],
      [`/packs/${id.toUpperCase()}`, `/packs/${id}`],
      ['/%70acks/0FD38515-3111-4784-A2E3-35D8777F8E56', `/packs/${id}`],
    ];
    for (const [spelled, route] of spellings) {
      expect(key({}, spelled), spelled).toBe(key({}, route));
      expect(key({}, spelled), spelled).not.toBeNull();
      expect(sharedAskUrl(url(spelled)).toString(), spelled).toBe(url(route).toString());
    }
    // A HEAD is never keyed, however it is spelled.
    expect(key({}, '/%70acks', GEO, 'HEAD')).toBeNull();
  });
});
