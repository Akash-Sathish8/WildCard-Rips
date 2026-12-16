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
