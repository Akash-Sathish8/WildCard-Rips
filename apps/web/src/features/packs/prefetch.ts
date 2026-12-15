import type { QueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { PackSummary } from '../../api/types';

/** How long a prefetched pack page counts as fresh: opening it in that time draws it as it is. */
const FRESH_MS = 60_000;
/** After the shelf's list arrives: the shelf's own box art and photos go first. */
const AFTER_MS = 1200;
/** Pack pages fetched ahead at most: the one in view and the next few a swipe reaches. */
export const PREFETCH_MAX = 6;

/**
 * The packs worth fetching ahead: the one in view, then the ones after it on its shelf (then the
 * ones before), at most PREFETCH_MAX. Not every pack: on 2026-12-15 every visitor fetched all 36
 * pack pages a second after the shelf drew, most of the API's reads, for pages nobody opened.
 */
export function packsToPrefetch<T>(shelf: readonly T[], index: number, max = PREFETCH_MAX): T[] {
  const i = Math.min(Math.max(index, 0), Math.max(shelf.length - 1, 0));
  return [...shelf.slice(i), ...shelf.slice(0, i)].slice(0, max);
}

/**
 * Fetch these packs' page data (GET /packs/:id) a moment after the shelf is up, so opening one
 * draws at once. A page already fetched in the last minute is not asked again. The page still
 * asks again in the background, and a purchase carries the price the player saw, so a stale copy
 * can never charge a different amount. Returns a cleanup.
 */
export function prefetchPackDetails(qc: QueryClient, packs: readonly Pick<PackSummary, 'id'>[], after = AFTER_MS): () => void {
  if (!packs.length) return () => {};
  const t = setTimeout(() => {
    for (const p of packs) void qc.prefetchQuery({ queryKey: ['pack', p.id], queryFn: () => api.pack(p.id), staleTime: FRESH_MS });
  }, after);
  return () => clearTimeout(t);
}
