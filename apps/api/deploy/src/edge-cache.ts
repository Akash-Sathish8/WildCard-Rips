/**
 * How long the edge keeps a signed-out catalog answer (GET /packs, /packs/:id, /categories), and
 * what it does with one it has.
 *
 * Fresh for 10 s: served as is. After that, and for up to a minute, the copy is still served at
 * once while a new one is fetched behind the answer (stale-while-revalidate). Before, a copy just
 * expired after 10 s and the next visitor waited on the API (200 to 300 ms, measured 12 Dec 2026:
 * every first open of a pack page was a miss). Now only a page nobody asked for in a minute waits.
 *
 * Under load (EDGE_RESCUE_SECONDS, RefreshGate): one refresh per copy at a time, and when the API
 * fails, or hasn't answered in 3 s, a copy up to 10 minutes old is served instead of an error.
 *
 * A visitor, or a signed-in player whose catalog is the shared one (GET /me catalogShared: the web
 * asks for it without the cookie since 2026-12-15), can see a price or odds up to a minute old.
 * Nothing is bought on them: a purchase sends the price and odds version it saw and the API refuses
 * a stale one (PRICE_CHANGED, ODDS_CHANGED, PACK_UNAVAILABLE). After such a refusal the web asks
 * for the catalog with the cookie for a minute, which skips these copies, and the API drops its own
 * cached copy of that pack (forgetCatalog), so "Back to pack" shows the pack as it is now.
 */
export const EDGE_FRESH_SECONDS = 10;
export const EDGE_KEEP_SECONDS = 60;
/**
 * Past a minute a copy is no longer served on its own, but it is kept for 10 minutes as a rescue:
 * the API is asked, and only if it fails (down, busy, deploying) does the visitor get the old copy
 * instead of an error page. Nothing can be bought while the API is failing, and a purchase after
 * it recovers is checked against the live price and odds as always.
 */
export const EDGE_RESCUE_SECONDS = 600;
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
    clearTimeout(timer);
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

export type EdgeLabel = 'HIT' | 'STALE' | 'RESCUE' | 'MISS';

/** What serveCatalog needs from the Worker (the cache, the API, the request's lifetime). */
export interface CatalogIo {
  /** The cache key (a URL). */
  key: string;
  match(): Promise<Response | undefined>;
  put(copy: Response): Promise<unknown>;
  /** Ask the API. */
  ask(): Promise<Response>;
  waitUntil(p: Promise<unknown>): void;
  /** The Worker's own 503 BUSY (reason edge), counted. */
  busy(): Response;
  now(): number;
}

/**
 * A signed-out catalog read through the edge cache (states above): HIT and STALE from the copy (one
 * background refresh per copy, RefreshGate); otherwise one ask of the API per key (InFlight), with
 * the rescue copy, the shared answer or BUSY for everyone else. Throws only for the visitor who
 * asked, with no copy, when the API failed (the Worker answers BUSY and logs it once).
 */
export async function serveCatalog(io: CatalogIo, gate: RefreshGate, inFlight: InFlight<EdgeAnswer>): Promise<Response> {
  /** Ask the API once, read the answer, and keep a 200 for the next visitors. */
  const askAndStore = async (): Promise<EdgeAnswer> => {
    const res = await io.ask();
    const answer: EdgeAnswer = { status: res.status, statusText: res.statusText, headers: [...res.headers], body: await res.arrayBuffer() };
    if (res.status === 200) {
      const stored = answerResponse(answer, true);
      stored.headers.set('cache-control', `public, max-age=${EDGE_RESCUE_SECONDS}`);
      stored.headers.set(STORED_AT_HEADER, String(io.now()));
      io.waitUntil(io.put(stored).catch(() => undefined));
    }
    return answer;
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
  if (got.status !== 200) {
    if (hit && got.status >= 500) return serve(hit, 'RESCUE');
    return answerResponse(got, !leader);
  }
  const out = answerResponse(got, !leader);
  out.headers.set('x-edge-cache', 'MISS');
  return out;
}
