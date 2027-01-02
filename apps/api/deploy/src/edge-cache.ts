import { catalogRoute, routedPath } from './limits';

/**
 * How long the edge keeps a signed-out catalog answer (GET /packs, /packs/:id, /categories), and
 * what it does with one it has.
 *
 * Fresh for 10 s: served as is. After that, and for up to 10 minutes, the copy is still served at
 * once while a new one is fetched behind the answer (stale-while-revalidate). It was a minute until
 * 2026-12-29: copies are kept for each Cloudflare location and each state, so on a quiet day most
 * visitors were the first in a minute and waited 400 to 750 ms on the API for the page's first data.
 *
 * Under load (EDGE_RESCUE_SECONDS, RefreshGate): one refresh per copy at a time, and when the API
 * fails, or hasn't answered in 3 s, a copy up to an hour old is served instead of an error.
 *
 * A visitor, or a signed-in player whose catalog is the shared one (GET /me catalogShared: the web
 * asks for it without the cookie since 2026-12-15), can see a price or odds up to 10 minutes old.
 * Nothing is bought on them: a purchase sends the price and odds version it saw and the API refuses
 * a stale one (PRICE_CHANGED, ODDS_CHANGED, PACK_UNAVAILABLE). After such a refusal the web asks
 * for the catalog with the cookie for a minute, which skips these copies, and the API drops its own
 * cached copy of that pack (forgetCatalog), so "Back to pack" shows the pack as it is now.
 */
export const EDGE_FRESH_SECONDS = 10;
export const EDGE_KEEP_SECONDS = 600;
/**
 * Past that a copy is no longer served on its own, but it is kept for an hour as a rescue:
 * the API is asked, and only if it fails (down, busy, deploying) does the visitor get the old copy
 * instead of an error page. Nothing can be bought while the API is failing, and a purchase after
 * it recovers is checked against the live price and odds as always.
 */
export const EDGE_RESCUE_SECONDS = 3600;
/**
 * How long a visitor with a rescue copy waits on the API before getting the copy. An API that is
 * starting (after a deploy or a restart: migrations, then listening, tens of seconds) doesn't fail,
 * it just doesn't answer yet; without this the visitor stared at a blank page the whole time.
 * The API's answer still replaces the copy when it comes.
 */
export const EDGE_RESCUE_WAIT_MS = 3000;

/** `answer`, or `null` if it hasn't settled within `ms`. A failure within `ms` is thrown. */
export async function answerWithin<T>(answer: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([answer, late]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
/** When the copy was stored (ms since the epoch), on the stored response. */
export const STORED_AT_HEADER = 'x-edge-stored-at';

export type EdgeCopy = 'fresh' | 'stale' | 'rescue';

/** A stored copy's state. A copy with no readable time is treated as stale: served, and replaced. */
export function edgeCopyState(storedAt: string | null, now: number): EdgeCopy {
  const at = Number(storedAt);
  if (!storedAt || !Number.isFinite(at)) return 'stale';
  const age = now - at;
  return age <= EDGE_FRESH_SECONDS * 1000 ? 'fresh' : age <= EDGE_KEEP_SECONDS * 1000 ? 'stale' : 'rescue';
}

/**
 * One background refresh per copy at a time, in this isolate. Every visitor on a stale copy used to
 * start its own: with the API slow, a busy pack sent one API call per visitor, exactly when the API
 * could least take it. A refresh that never reports back is let go after `REFRESH_EVERY_MS`.
 */
export const REFRESH_EVERY_MS = 10_000;
const KEYS_REMEMBERED = 1_000;
export class RefreshGate {
  private readonly startedAt = new Map<string, number>();

  /** True if this caller should refresh the copy now (and the others should not). */
  claim(key: string, now: number): boolean {
    const last = this.startedAt.get(key);
    if (last !== undefined && now - last < REFRESH_EVERY_MS) return false;
    this.startedAt.delete(key);
    this.startedAt.set(key, now);
    if (this.startedAt.size > KEYS_REMEMBERED) this.startedAt.delete(this.startedAt.keys().next().value!);
    return true;
  }

  /** The refresh finished (stored or failed): the next stale visitor may start another. */
  done(key: string): void {
    this.startedAt.delete(key);
  }
}

/**
 * A crowd on a catalog page with no copy to serve on its own (none yet, or only a rescue copy) used
 * to send one API call per visitor at once, the moment the API could least take it: a launch, a
 * deploy, a restart. Now one visitor per key (in this isolate) asks the API and the others share its
 * answer. A follower with a rescue copy gets it after EDGE_RESCUE_WAIT_MS as before; one with
 * nothing waits up to EDGE_FOLLOW_WAIT_MS, then gets the Worker's own BUSY (the app asks again).
 * An ask that never settles is let go after EDGE_ASK_LET_GO_MS: the next visitor asks again.
 */
export const EDGE_FOLLOW_WAIT_MS = 10_000;
export const EDGE_ASK_LET_GO_MS = 35_000;

/** The API's answer, read once and shared: a body can only be read by one visitor. */
export interface EdgeAnswer {
  status: number;
  statusText: string;
  headers: Array<[string, string]>;
  body: ArrayBuffer;
}

const NULL_BODY = new Set([101, 204, 205, 304]);

/** A new response from a shared answer. A follower never gets the asker's cookies. */
export function answerResponse(a: EdgeAnswer, follower: boolean): Response {
  const headers = new Headers(a.headers);
  if (follower) headers.delete('set-cookie');
  return new Response(NULL_BODY.has(a.status) ? null : a.body.slice(0), { status: a.status, statusText: a.statusText, headers });
}

export class InFlight<T> {
  private readonly asks = new Map<string, { answer: Promise<T>; at: number }>();

  /** `ask()` for this key, unless one is already running: then its answer, shared. */
  join(key: string, now: number, ask: () => Promise<T>): { answer: Promise<T>; leader: boolean } {
    const running = this.asks.get(key);
    if (running && now - running.at < EDGE_ASK_LET_GO_MS) return { answer: running.answer, leader: false };
    const entry = { answer: Promise.resolve().then(ask), at: now };
    const clear = () => {
      if (this.asks.get(key) === entry) this.asks.delete(key);
    };
    entry.answer.then(clear, clear);
    this.asks.set(key, entry);
    if (this.asks.size > KEYS_REMEMBERED) this.asks.delete(this.asks.keys().next().value!);
    return { answer: entry.answer, leader: true };
  }
}

/**
 * Anything that could sign a request in: an Authorization header (iOS), or a Cookie header naming
 * the session cookie in any spelling. The API trims and splits cookies its own way (web-session.ts);
 * this is deliberately wider than that, so the two can never disagree in the unsafe direction.
 * Such a request is never keyed, coalesced, stored or answered from a copy: it goes to the API alone.
 */
export function presentsCredentials(headers: Headers): boolean {
  return headers.has('authorization') || /rip_session/i.test(headers.get('cookie') ?? '');
}

/** Bumped when what may be stored changes: copies under an older version are never read again. */
export const EDGE_KEY_VERSION = 'v2';

/** The only headers of the visitor's request the API sees on a shared catalog read. */
const SHARED_ASK_HEADERS = ['accept', 'origin'];

/** The header a development API (GEOIP_PROVIDER=header: the soak copy, never production) reads the region from. */
export const DEV_REGION_HEADER = 'x-dev-region';

/**
 * The headers for the API call whose answer is shared: nothing of the visitor's but what the answer
 * is keyed on. No Cookie, no Authorization, no client-set header the API could act on, so the API
 * cannot build a signed-in answer here even if the check above were wrong. `devRegion` (the soak
 * copy only) also passes the region header that API trusts; it is then part of the key too.
 */
export function sharedAskHeaders(headers: Headers, devRegion = false): Headers {
  const out = new Headers();
  for (const name of devRegion ? [...SHARED_ASK_HEADERS, DEV_REGION_HEADER] : SHARED_ASK_HEADERS) {
    const value = headers.get(name);
    if (value !== null) out.set(name, value);
  }
  return out;
}

/**
 * The edge cache key for a signed-out catalog read (GET /packs, /packs/:id, /categories), or null.
 * What a signed-out visitor sees depends only on the URL and their region (category flags), and
 * CORS echoes their origin, so all three are in the key. Signed-in requests always reach the API.
 * With `devRegion` the API takes the region from the visitor's header, so the key does as well.
 */
export function edgeCatalogKey(
  method: string,
  url: URL,
  headers: Headers,
  geo: { country?: string; regionCode?: string } | undefined,
  devRegion = false,
): string | null {
  // A HEAD has no body to share: it is never keyed (and the API answers it 404).
  if (method !== 'GET') return null;
  const p = catalogRoute(method, routedPath(url.pathname));
  if (!p) return null;
  if (presentsCredentials(headers)) return null;
  const key = new URL(`https://edge-catalog.internal/${EDGE_KEY_VERSION}${p}`);
  key.search = url.search;
  key.searchParams.set('__geo', devRegion ? `dev:${headers.get(DEV_REGION_HEADER) ?? ''}` : `${geo?.country ?? ''}-${geo?.regionCode ?? ''}`);
  key.searchParams.set('__origin', headers.get('origin') ?? '');
  return key.toString();
}

/**
 * The URL a shared catalog read asks the API for: the route its key names (catalogRoute), so the
 * answer stored under a key is always that route's, however the visitor spelled the path.
 */
export function sharedAskUrl(url: URL): URL {
  const out = new URL(url);
  out.pathname = catalogRoute('GET', routedPath(url.pathname)) ?? url.pathname;
  return out;
}

const UNSHARED_DIRECTIVES = new Set(['private', 'no-store', 'no-cache']);
const UNSHARED_VARY = new Set(['*', 'cookie', 'authorization']);

/**
 * True only for an answer the API itself marked as the same for everyone: a 200 with
 * `Cache-Control: public`, no private/no-store/no-cache, no Set-Cookie and no Vary on credentials.
 * The API's default is no-store (app.ts), so an answer it did not opt in is never stored and never
 * given to another visitor.
 */
export function publicAnswer(a: EdgeAnswer): boolean {
  if (a.status !== 200) return false;
  const all = (name: string) =>
    a.headers
      .filter(([n]) => n.toLowerCase() === name)
      .flatMap(([, v]) => v.toLowerCase().split(','))
      .map((v) => v.trim());
  if (a.headers.some(([n]) => n.toLowerCase() === 'set-cookie')) return false;
  const directives = all('cache-control').map((d) => d.split('=')[0]!.trim());
  if (!directives.includes('public') || directives.some((d) => UNSHARED_DIRECTIVES.has(d))) return false;
  return !all('vary').some((v) => UNSHARED_VARY.has(v));
}

export type EdgeLabel = 'HIT' | 'STALE' | 'RESCUE' | 'MISS';

/** What serveCatalog needs from the Worker (the cache, the API, the request's lifetime). */
export interface CatalogIo {
  /** The cache key (a URL). */
  key: string;
  match(): Promise<Response | undefined>;
  put(copy: Response): Promise<unknown>;
  /** Ask the API, with sharedAskHeaders only: the answer may go to other visitors. */
  ask(): Promise<Response>;
  waitUntil(p: Promise<unknown>): void;
  /** The Worker's own 503 BUSY (reason edge), counted. */
  busy(): Response;
  now(): number;
}

/**
 * A signed-out catalog read through the edge cache (states above). Only an answer the API marked
 * public (publicAnswer) is stored or given to anyone but the visitor whose request fetched it.
 * HIT and STALE from the copy (one
 * background refresh per copy, RefreshGate); otherwise one ask of the API per key (InFlight), with
 * the rescue copy, the shared answer or BUSY for everyone else. Throws only for the visitor who
 * asked, with no copy, when the API failed (the Worker answers BUSY and logs it once).
 */
export async function serveCatalog(io: CatalogIo, gate: RefreshGate, inFlight: InFlight<EdgeAnswer>): Promise<Response> {
  const read = async (): Promise<EdgeAnswer> => {
    const res = await io.ask();
    return { status: res.status, statusText: res.statusText, headers: [...res.headers], body: await res.arrayBuffer() };
  };
  /** Ask the API once, read the answer, and keep it for the next visitors if the API marked it public. */
  const askAndStore = async (): Promise<EdgeAnswer> => {
    const answer = await read();
    if (publicAnswer(answer)) {
      const stored = answerResponse(answer, true);
      stored.headers.set('cache-control', `public, max-age=${EDGE_RESCUE_SECONDS}`);
      stored.headers.set(STORED_AT_HEADER, String(io.now()));
      io.waitUntil(io.put(stored).catch(() => undefined));
    }
    return answer;
  };
  /** An answer for this visitor only. The browser never keeps a catalog answer: the edge does. */
  const own = (a: EdgeAnswer, label?: EdgeLabel): Response => {
    const res = answerResponse(a, false);
    res.headers.set('cache-control', 'no-store');
    if (label) res.headers.set('x-edge-cache', label);
    return res;
  };
  const serve = (copy: Response, label: EdgeLabel): Response => {
    const res = new Response(copy.body, copy);
    res.headers.set('cache-control', 'no-store');
    res.headers.delete(STORED_AT_HEADER);
    res.headers.set('x-edge-cache', label);
    return res;
  };
  const hit = await io.match().catch(() => undefined);
  const state = hit ? edgeCopyState(hit.headers.get(STORED_AT_HEADER), io.now()) : null;
  if (hit && state !== 'rescue') {
    // Past fresh: this visitor still gets the copy now; one refresh (not one per visitor) runs behind it.
    if (state === 'stale' && gate.claim(io.key, io.now())) {
      io.waitUntil(
        askAndStore()
          .catch(() => undefined)
          .finally(() => gate.done(io.key)),
      );
    }
    return serve(hit, state === 'fresh' ? 'HIT' : 'STALE');
  }
  // No copy to serve on its own: one visitor asks the API, the others share its answer.
  const { answer, leader } = inFlight.join(io.key, io.now(), askAndStore);
  // The asker's API call finishes (and is stored) even if the asker goes away: others are waiting on it.
  if (leader) io.waitUntil(answer.catch(() => undefined));
  let got: EdgeAnswer | null;
  try {
    got = hit ? await answerWithin(answer, EDGE_RESCUE_WAIT_MS) : leader ? await answer : await answerWithin(answer, EDGE_FOLLOW_WAIT_MS);
  } catch (err) {
    // The API can't be reached at all: an old copy beats an error page.
    if (hit) return serve(hit, 'RESCUE');
    if (leader) throw err;
    return io.busy();
  }
  // The API is slow (starting after a deploy, or busy): the old copy now, the new one when it comes.
  if (got === null) return hit ? serve(hit, 'RESCUE') : io.busy();
  if (got.status >= 400) {
    if (hit && got.status >= 500) return serve(hit, 'RESCUE');
    return answerResponse(got, !leader);
  }
  if (!publicAnswer(got)) {
    // Not marked public by the API: it is the asker's alone. Everyone else asks for their own.
    if (leader) return own(got);
    try {
      return own(await read());
    } catch {
      return hit ? serve(hit, 'RESCUE') : io.busy();
    }
  }
  const out = answerResponse(got, !leader);
  out.headers.set('cache-control', 'no-store');
  out.headers.set('x-edge-cache', 'MISS');
  return out;
}
