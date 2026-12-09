/**
 * The two web apps in one: `phone` (the mobile web app) and `desk` (a laptop or a tablet). Every
 * screen has a version for each; this says which one this window gets. One rule, one place:
 * 768px and wider is desk (touch-safe, so tablets get it too).
 *
 * `<html data-surface="phone|desk">` carries it to CSS: each surface's styles are scoped under it.
 */
import { useSyncExternalStore } from 'react';

export type Surface = 'phone' | 'desk';

export const DESK_QUERY = '(min-width: 768px)';
const query = typeof matchMedia === 'function' ? matchMedia(DESK_QUERY) : null;

export function currentSurface(): Surface {
  return query?.matches ? 'desk' : 'phone';
}

function subscribe(onChange: () => void): () => void {
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

/** Keep `<html data-surface>` current. Call once, before the first render. */
export function installSurface(): void {
  const apply = () => {
    document.documentElement.dataset.surface = currentSurface();
  };
  apply();
  subscribe(apply);
}

/** This window's surface, re-rendering when it changes (a window dragged across 768px). */
export function useSurface(): Surface {
  return useSyncExternalStore(subscribe, currentSurface, () => 'phone');
}

/** Whether the user asked for less motion, kept current. */
const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (on) => {
      reducedQuery?.addEventListener('change', on);
      return () => reducedQuery?.removeEventListener('change', on);
    },
    () => reducedQuery?.matches ?? false,
    () => false,
  );
}
