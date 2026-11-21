/** Small hooks the collection screens share. */
import { useCallback, useLayoutEffect, useRef } from 'react';
import './chrome.css';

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
