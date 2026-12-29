/**
 * Getting an item's 3D model ready ahead of its place on screen. Opening one used to take its steps
 * one after another: the 3D engine, the model's description, its family's code, its pictures, each
 * a trip to the server. Here they start together, at the tap, and the engine itself comes earlier
 * still, while a pack's page is at rest. Nothing here is in the shop's own code (LiveItem.tsx is
 * fetched when asked), and nothing here can fail out loud: without it the still stays.
 */
import { holdBackHeavy } from '../lib/network';

type Module = typeof import('./LiveItem');

let module: Module | null = null;
let loading: Promise<Module> | null = null;

/** LiveItem.tsx if it is here already. */
export const liveModule = (): Module | null => module;

export function loadLive(): Promise<Module> {
  loading ??= import('./LiveItem').then(
    (m) => (module = m),
    (err: unknown) => {
      // Offline, or a deploy in between: the next item opened asks again.
      loading = null;
      throw err;
    },
  );
  return loading;
}

/** This model is about to be shown: everything it is made of, now. */
export function prepareLive(model: string): void {
  // Asked for at once, whatever else is still on its way; LiveItem finds it in the browser's cache.
  const described = module ? null : fetch(`/three-items/${model}.json`).catch(() => null);
  void loadLive()
    .then((m) => m.prepare(model, described))
    .catch(() => {});
}

/**
 * The 3D engine and this category's shapes, once the page has nothing else to do. Not on Data Saver
 * or a slow connection, where the quarter megabyte would hold up what was asked for. Returns a cleanup.
 */
export function warmLive(category: string): () => void {
  if (module || holdBackHeavy()) return () => {};
  let idle = 0;
  let timer = 0;
  const run = () => void loadLive().then((m) => m.warmFamily(category)).catch(() => {});
  const later = () => {
    timer = window.setTimeout(() => {
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(run, { timeout: 3_000 });
      else run();
    }, 1_000);
  };
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
  return () => {
    window.removeEventListener('load', later);
    clearTimeout(timer);
    if (idle && 'cancelIdleCallback' in window) window.cancelIdleCallback(idle);
  };
}
