/**
 * OWNER: app. Our own count of visits: each page opened, once a load and once for each move to another
 * page, sent to this site's own /v (deploy/worker.ts), which passes it to the data worker. No cookie,
 * nothing kept in the browser, no outside service (public/privacy.html says so).
 *
 * It waits until the page is idle, and nothing waits for it. A count that fails is lost, quietly.
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { creator } from '../lib/creator';

/** The page as it is counted, or null for one that isn't. Nobody's name is in it. */
export function visitPath(pathname: string): string | null {
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (/^\/u\/./.test(path)) return '/u';
  if (/^\/(auth|wallet\/return)(\/|$)/.test(path)) return null;
  // The app's own addresses are plain. Anything else (an email typed after the slash) stays here.
  return /^\/[\w/-]{0,99}$/.test(path) ? path : null;
}

/** The site this visitor came from: its name only. Null for our own, or none. */
function cameFrom(): string | null {
  try {
    const host = new URL(document.referrer).hostname;
    return host && host !== location.hostname ? host : null;
  } catch {
    return null;
  }
}

/** Once the page has loaded and has nothing to do, or as the visitor leaves if that comes first. */
function whenIdle(run: () => void): void {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    window.removeEventListener('pagehide', go);
    run();
  };
  // Safari has no requestIdleCallback.
  const wait = () => void (typeof requestIdleCallback === 'function' ? requestIdleCallback(go, { timeout: 5_000 }) : setTimeout(go, 1_000));
  window.addEventListener('pagehide', go);
  if (document.readyState === 'complete') wait();
  else window.addEventListener('load', wait, { once: true });
}

let last: string | undefined;

export function countVisit(pathname: string): void {
  // Our own checks of the live site are not visitors.
  if (navigator.webdriver || pathname === last) return;
  const first = last === undefined;
  last = pathname;
  const path = visitPath(pathname);
  if (!path) return;
  const body = JSON.stringify({ path, ref: first ? cameFrom() : null, c: creator() ?? null });
  whenIdle(() => {
    try {
      // `origin`: the Referer header would otherwise carry the full address, a collector's name included.
      void fetch('/v', { method: 'POST', body, keepalive: true, credentials: 'omit', referrerPolicy: 'origin' }).catch(() => {});
    } catch {
      // Counting never gets in the visitor's way.
    }
  });
}

/** Draws nothing; its own component, so a move to another page doesn't redraw the app around it. */
export function CountVisits(): null {
  const { pathname } = useLocation();
  useEffect(() => countVisit(pathname), [pathname]);
  return null;
}
