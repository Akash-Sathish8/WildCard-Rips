/**
 * The page's look (PackLook on iOS): the For Her shelf and its packs are "vanity" (blush, berry and
 * rose gold), everything else the brand's dark. The root carries `data-look="vanity"` while a screen
 * asks for it; tokens.css swaps every token under it. Only the packs screens ask, so leaving them
 * always returns to dark.
 *
 * A change of look never flashes: the whole page cross-fades (~300ms) through a view transition, or
 * eases its background and text colour where there are none. Reduced motion: it just changes.
 *
 * Screens ask with usePackLook. Asks are counted and applied once per commit (a screen handing over
 * to another with the same look, or StrictMode's second mount, changes nothing). A change that a tap
 * is about to cause (a shelf switch, leaving the packs tab) can go through changeLook, so the fade
 * runs from the old screen to the new one, not just from the new screen's old colours.
 */
import { useLayoutEffect } from 'react';
import type { PackPalette } from '../api/types';
import { isVanity } from '../art/packTheme';

export { isVanity };
export type Look = 'dark' | 'vanity';

/** The browser chrome (Safari's toolbar tint) follows the page. */
const THEME_COLOR: Record<Look, string | null> = { dark: null, vanity: '#F7E9E6' };
/** How long the cross-fade runs (tokens.css ::view-transition rules use the same). */
const FADE_MS = 300;
/** Longest a changeLook transition waits for the new screen before fading anyway. */
const WAIT_MS = 600;

let applied: Look = 'dark';
const asks = new Set<symbol>();
let queued = false;
/** A changeLook transition waiting for the look to change: apply inside it, then let it run. */
let waiting: (() => void) | null = null;
let running: ViewTransition | null = null;
let fallbackTimer = 0;
let darkThemeColor: string | null = null;

// One look since the minimal pass (12/11): For Her keeps the same black page; its pink is an accent.
const wanted = (): Look => 'dark';
/** The look a screen asking for `look` actually gets (see `wanted`). */
const resolve = (look: Look): Look => {
  void look;
  return 'dark';
};

/** The look on screen now. */
export const currentLook = (): Look => applied;

function reduceMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function canTransition(): boolean {
  return typeof document.startViewTransition === 'function' && document.visibilityState === 'visible' && !reduceMotion();
}

function set(look: Look): void {
  const root = document.documentElement;
  if (look === 'dark') delete root.dataset.look;
  else root.dataset.look = look;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    if (applied === 'dark') darkThemeColor = meta.content;
    meta.content = THEME_COLOR[look] ?? darkThemeColor ?? meta.content;
  }
  applied = look;
}

/** Marks the root while a look cross-fades (tokens.css times the fade by it). */
function marking(t: ViewTransition): void {
  const root = document.documentElement;
  root.dataset.lookFade = '';
  running = t;
  // Skipped (another transition started, or the tab hid): not an error.
  t.ready.catch(() => {});
  void t.finished.finally(() => {
    if (running !== t) return;
    running = null;
    delete root.dataset.lookFade;
  });
}

/** Without view transitions: the background and text ease to the new colours. */
function fallbackFade(look: Look): void {
  const root = document.documentElement;
  root.dataset.lookEase = '';
  set(look);
  clearTimeout(fallbackTimer);
  fallbackTimer = window.setTimeout(() => delete root.dataset.lookEase, FADE_MS + 40);
}

function flush(): void {
  queued = false;
  const next = wanted();
  if (next === applied) return;
  if (waiting) {
    const done = waiting;
    waiting = null;
    set(next);
    done();
    return;
  }
  if (reduceMotion()) set(next);
  else if (canTransition()) marking(document.startViewTransition(() => set(next)));
  else fallbackFade(next);
}

function request(): void {
  if (queued) return;
  queued = true;
  queueMicrotask(flush);
}

/** The screen asks for its shelf's look while it is mounted. */
export function usePackLook(palette: PackPalette | null | undefined): void {
  const vanity = isVanity(palette);
  // Before paint, so a screen never shows a frame in the other look's colours without a fade over it.
  useLayoutEffect(() => {
    if (!vanity) return;
    const id = Symbol('look');
    asks.add(id);
    request();
    return () => {
      asks.delete(id);
      request();
    };
  }, [vanity]);
}

/**
 * Runs `update` (a state change or a navigation that will change the look to `to`) inside a view
 * transition, so the old screen cross-fades into the new one. If the look won't change, or motion
 * is reduced, it just runs `update`.
 */
export function changeLook(to: Look, update: () => void): void {
  // A look that won't really change must not open a transition: it would hold the old frame until
  // WAIT_MS gave up (600ms frozen on every For Him ↔ For Her switch, 12/11).
  if (resolve(to) === applied || !canTransition()) {
    update();
    return;
  }
  marking(
    document.startViewTransition(
      () =>
        new Promise<void>((resolve) => {
          const timer = window.setTimeout(() => {
            if (waiting === finish) waiting = null;
            resolve();
          }, WAIT_MS);
          const finish = () => {
            clearTimeout(timer);
            resolve();
          };
          waiting = finish;
          update();
        }),
    ),
  );
}
