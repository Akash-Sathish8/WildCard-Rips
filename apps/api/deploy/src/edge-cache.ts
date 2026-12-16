/**
 * How long the edge keeps a signed-out catalog answer (GET /packs, /packs/:id, /categories), and
 * what it does with one it has.
 *
 * Fresh for 10 s: served as is. After that, and for up to a minute, the copy is still served at
 * once while a new one is fetched behind the answer (stale-while-revalidate). Before, a copy just
 * expired after 10 s and the next visitor waited on the API (200 to 300 ms, measured 12 Dec 2026:
 * every first open of a pack page was a miss). Now only a page nobody asked for in a minute waits.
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
/** When the copy was stored (ms since the epoch), on the stored response. */
export const STORED_AT_HEADER = 'x-edge-stored-at';

export type EdgeCopy = 'fresh' | 'stale';

/** A stored copy's state. A copy with no readable time is treated as stale: served, and replaced. */
export function edgeCopyState(storedAt: string | null, now: number): EdgeCopy {
  const at = Number(storedAt);
  if (!storedAt || !Number.isFinite(at)) return 'stale';
  return now - at <= EDGE_FRESH_SECONDS * 1000 ? 'fresh' : 'stale';
}
