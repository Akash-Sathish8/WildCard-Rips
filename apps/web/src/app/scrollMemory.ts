/**
 * Where each screen was scrolled, by history entry: Back and Forward return to the place (12 Dec 2026
 * user test, desktop-13: Back to a long pack page landed at 355 of 2855), and a new screen starts at
 * its top instead of wherever the last one was. The browser's own restoration can't do it here: on
 * popstate the screen hasn't rendered yet, so the page is too short to scroll to.
 *
 * A change of query only (?sheet=, ?shelf=) is the same screen and keeps its place.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';

const KEY = 'scroll.positions';
/** How long a restore keeps trying while the screen's content arrives. */
const RESTORE_MS = 2500;

function load(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

export function useScrollMemory(): void {
  const location = useLocation();
  const type = useNavigationType();
  const positions = useRef<Record<string, number> | null>(null);
  const current = useRef(location.key);
  const lastPath = useRef(location.pathname);

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    positions.current ??= load();
    let frame = 0;
    const save = () => {
      frame = 0;
      const all = (positions.current ??= load());
      all[current.current] = window.scrollY;
      try {
        sessionStorage.setItem(KEY, JSON.stringify(all));
      } catch {
        // Private mode: kept in memory only.
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(save);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  useLayoutEffect(() => {
    current.current = location.key;
    const samePath = lastPath.current === location.pathname;
    lastPath.current = location.pathname;
    if (samePath) return;
    const target = type === 'POP' ? ((positions.current ??= load())[location.key] ?? 0) : 0;
    window.scrollTo(0, target);
    if (target === 0 || Math.abs(window.scrollY - target) < 2) return;
    // The screen is still arriving (lazy code, data): try again as it grows, until it fits or the
    // visitor scrolls themselves.
    const started = performance.now();
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop);
    };
    const again = () => {
      window.scrollTo(0, target);
      if (Math.abs(window.scrollY - target) < 2 || performance.now() - started > RESTORE_MS) stop();
      else frame = requestAnimationFrame(again);
    };
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('keydown', stop);
    frame = requestAnimationFrame(again);
    return stop;
  }, [location.key, location.pathname, type]);
}
