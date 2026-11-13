/** Small hooks the collection screens share. */
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import './chrome.css';

const DARK = '(prefers-color-scheme: dark)';

/**
 * A callback whose identity never changes but always runs the latest `fn`. The shared Sheet re-runs
 * its focus effect whenever `onClose` changes, which would pull focus out of a field mid-typing.
 */
export function useStableCallback<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}

/** The system appearance, live. */
export function useDarkMode(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(DARK);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(DARK).matches,
    () => false,
  );
}
