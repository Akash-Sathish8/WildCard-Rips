/**
 * After a screen change the keyboard starts on the new screen's heading (12 Dec 2026 user test,
 * desktop-09: Enter on a pack box left focus on the page body, so Tab started over from the top).
 * Only when focus was lost with the old screen: a click on a tab, which stays on the page, keeps it.
 */
import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/** How long to wait for the new screen's heading (lazy code, data). */
const WAIT_MS = 1500;

function lost(): boolean {
  const el = document.activeElement;
  return !el || el === document.body || !el.isConnected;
}

export function useNavFocus(): void {
  const { pathname } = useLocation();
  const type = useNavigationType();
  const last = useRef(pathname);
  useLayoutEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    if (type === 'POP') return;
    const started = performance.now();
    let frame = 0;
    const tryFocus = () => {
      if (!lost()) return;
      const heading = [...document.querySelectorAll<HTMLElement>('main h1, main h2')].find((h) => h.getClientRects().length > 0 && getComputedStyle(h).visibility !== 'hidden');
      if (heading) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.dataset.navFocus = '';
        heading.focus({ preventScroll: true });
      } else if (performance.now() - started < WAIT_MS) {
        frame = requestAnimationFrame(tryFocus);
      }
    };
    frame = requestAnimationFrame(tryFocus);
    return () => cancelAnimationFrame(frame);
  }, [pathname, type]);
}
