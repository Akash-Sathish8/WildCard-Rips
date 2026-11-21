/**
 * Recovering from a screen's code failing to load. Every screen is a lazy chunk with a hashed name;
 * after a deploy the old names are gone (the SPA fallback answers them with index.html), and on a
 * flaky network a chunk request can just drop. Without this the whole app would go blank.
 */
import { lazy, type ComponentType } from 'react';

const RELOADED_KEY = 'wc.chunkReload';

interface SessionStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function sessionStore(): SessionStore | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Reload the page to pick up the new build, at most once per tab session, so a chunk that is
 * really missing can't loop. Returns whether it reloaded. With no storage (private mode), never.
 */
export function reloadOnce(store: SessionStore | null = sessionStore(), reload: () => void = () => location.reload()): boolean {
  if (!store) return false;
  try {
    if (store.getItem(RELOADED_KEY)) return false;
    store.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    return false;
  }
  reload();
  return true;
}

/** Vite fires this when a dynamic import's preload fails: reload once, else let it throw to the error boundary. */
export function installPreloadRecovery(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce()) event.preventDefault();
  });
}

/** Run `load`; if it fails, wait a moment and try once more before giving up. */
export async function retryOnce<T>(load: () => Promise<T>, waitMs = 400): Promise<T> {
  try {
    return await load();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return load();
  }
}

/** React.lazy whose import gets one retry (a dropped chunk request on a flaky network). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- React.lazy's own constraint
export function lazyRetry<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => retryOnce(load));
}
