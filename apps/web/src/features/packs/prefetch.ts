import type { QueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { PackSummary } from '../../api/types';

/** How long a prefetched pack page counts as fresh: opening it in that time draws it as it is. */
const FRESH_MS = 60_000;
/** After the shelf's list arrives: the shelf's own box art and photos go first. */
const AFTER_MS = 1200;

/**
 * Fetch every pack's page data (GET /packs/:id) a moment after the shelf is up, so opening a pack
 * draws at once. The page still asks again in the background, and a purchase carries the price
 * the player saw, so a stale copy can never charge a different amount. Returns a cleanup.
 */
export function prefetchPackDetails(qc: QueryClient, packs: readonly Pick<PackSummary, 'id'>[], after = AFTER_MS): () => void {
  if (!packs.length) return () => {};
  const t = setTimeout(() => {
    for (const p of packs) void qc.prefetchQuery({ queryKey: ['pack', p.id], queryFn: () => api.pack(p.id), staleTime: FRESH_MS });
  }, after);
  return () => clearTimeout(t);
}
