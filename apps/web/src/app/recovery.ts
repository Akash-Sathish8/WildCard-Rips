/**
 * Recovering from a screen's code failing to load. Every screen is a lazy chunk with a hashed name;
 * after a deploy the old names are gone (the SPA fallback answers them with index.html), and on a
 * flaky network a chunk request can just drop. Without this the whole app would go blank.
 */
import { createElement, lazy, useState, type ComponentProps, type ComponentType } from 'react';

const RELOADED_KEY = 'wc.chunkReload';
/** How long after a failed preload to wait for the page's beforeunload before reloading. */
const LEAVE_GRACE_MS = 400;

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
 * A reload this recent means the chunk is really missing (not a new build): don't reload again,
 * so it can't loop. Older, it was an earlier deploy: a tab left open across two deploys reloads
 * for the second too, instead of showing an error.
 */
const RELOAD_AGAIN_AFTER_MS = 10 * 60_000;

function reloadedRecently(store: SessionStore, now: number): boolean {
  const at = Number(store.getItem(RELOADED_KEY) ?? NaN);
  return Number.isFinite(at) ? now - at < RELOAD_AGAIN_AFTER_MS : store.getItem(RELOADED_KEY) !== null;
}

/**
 * Reload the page to pick up the new build, at most once per 10 minutes in a tab session, so a
 * chunk that is really missing can't loop. Returns whether it reloaded. With no storage (private
 * mode), never.
 */
export function reloadOnce(store: SessionStore | null = sessionStore(), reload: () => void = () => location.reload(), now = Date.now()): boolean {
  if (!store) return false;
  try {
    if (reloadedRecently(store, now)) return false;
    store.setItem(RELOADED_KEY, String(now));
  } catch {
    return false;
  }
  reload();
  return true;
}

/**
 * Vite fires this when a dynamic import's preload fails: reload once, else let it throw to the
 * error boundary. Not while the page is being left: Safari cancels the screens still preloading
 * when a link, a sign-in or a checkout takes the tab elsewhere, and reloading then cancelled the
 * way out and put the player back where they were (13 Dec 2026, every full-page navigation in
 * the first seconds after a load).
 */
export function installPreloadRecovery(
  target: Pick<Window, 'addEventListener' | 'setTimeout'> = window,
  reload?: () => void,
  store: SessionStore | null = sessionStore(),
): void {
  let leaving = false;
  target.addEventListener('beforeunload', () => {
    leaving = true;
    // A navigation that is called off (a prompt, a download) leaves the page live again.
    target.setTimeout(() => (leaving = false), 3000);
  });
  target.addEventListener('vite:preloadError', (event) => {
    if (leaving) {
      event.preventDefault();
      return;
    }
    // Safari fails the cut-off loads a moment *before* it fires beforeunload: wait for that moment
    // before deciding. A page being left never runs this timer.
    let reloaded = false;
    try {
      reloaded = store ? reloadedRecently(store, Date.now()) : false;
    } catch {
      reloaded = true;
    }
    if (!store || reloaded) return;
    event.preventDefault();
    target.setTimeout(() => {
      if (!leaving) reloadOnce(store, reload);
    }, LEAVE_GRACE_MS);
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

/**
 * React.lazy whose import gets one retry (a dropped chunk request on a flaky network), plus
 * `preload()` to fetch the chunk ahead of the first visit. One already here is drawn at once:
 * React.lazy always shows its fallback first, and React then keeps that up for 300 ms, so every
 * screen came a third of a second after its code did.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- React.lazy's own constraint
export function lazyRetry<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  let here: T | null = null;
  const get = () =>
    load().then((m) => {
      here = m.default;
      return m;
    });
  const Later = lazy(() => retryOnce(get));
  function Screen(props: ComponentProps<T>) {
    // Picked once: the code arriving later must not swap the screen under the player.
    const [{ Shown }] = useState(() => ({ Shown: (here ?? Later) as ComponentType<ComponentProps<T>> }));
    return createElement(Shown, props);
  }
  return Object.assign(Screen, { preload: () => get().then(() => undefined, () => undefined) });
}

/**
 * Fetch the other screens' chunks once the page is idle, as an installed app has all its screens:
 * a tab first opened on a train with no signal then shows its own offline state (its data can't
 * load) instead of failing to exist.
 */
export function preloadWhenIdle(screens: { preload: () => Promise<void> }[]): () => void {
  // Not while the first screen is still coming in: on a phone's connection, two dozen chunks for
  // the other tabs fought the open screen's own chunk, its data and its photos for the line (the
  // Packs screen's script took a second longer). The page's load, a moment, then an idle spell.
  let idle = 0;
  let timer = 0;
  const run = () => {
    for (const s of screens) void s.preload();
  };
  const later = () => {
    timer = window.setTimeout(() => {
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(run, { timeout: 4_000 });
      else run();
    }, 2_500);
  };
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
  return () => {
    window.removeEventListener('load', later);
    clearTimeout(timer);
    if (idle && 'cancelIdleCallback' in window) window.cancelIdleCallback(idle);
  };
}
