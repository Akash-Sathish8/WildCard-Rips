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
  edgeCopyState,
  serveCatalog,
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

  it('past a minute is not served on its own, only when the API fails (for up to 10 minutes)', () => {
    expect(edgeCopyState(String(stored), stored + EDGE_KEEP_SECONDS * 1000 + 1)).toBe('rescue');
    expect(EDGE_RESCUE_SECONDS).toBe(600);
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
    expect(EDGE_KEEP_SECONDS).toBeLessThanOrEqual(60);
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
  const KEY = 'https://edge-catalog.internal/packs?__geo=US-NC&__origin=';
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
    const e = edge({ api: () => slow(20, () => Response.json({ packs: 'new' }, { headers: { 'set-cookie': 'a=1' } })) });
    const answers = await crowd(50, e.visit);
    expect(e.calls.asks).toBe(1);
    expect(answers.every((r) => r.status === 200 && r.headers.get('x-edge-cache') === 'MISS')).toBe(true);
    expect(await Promise.all(answers.map((r) => r.json()))).toEqual(Array(50).fill({ packs: 'new' }));
    // Only the visitor who asked could ever get a cookie the API set.
    expect(answers.filter((r) => r.headers.get('set-cookie')).length).toBeLessThanOrEqual(1);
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
      answer(Response.json({ packs: 'new' }));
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
      const e = edge({ copyAgeMs: (EDGE_KEEP_SECONDS + 60) * 1000, api: () => slow(60_000, () => Response.json({ packs: 'new' })) });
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
    const e = edge({ copyAgeMs: (EDGE_FRESH_SECONDS + 5) * 1000, api: () => slow(5, () => Response.json({ packs: 'new' })) });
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
});
