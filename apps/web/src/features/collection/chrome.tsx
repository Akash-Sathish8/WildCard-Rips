/**
 * Small pieces of iOS chrome the collection screens share: the Liquid Glass toolbar buttons and a
 * sheet's inline navigation bar.
 */
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from 'react';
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

/** A toolbar item on iOS 26: content in a glass capsule (a circle for an icon alone). */
export function GlassButton({ className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return (
    <button type="button" {...rest} className={`cx-glass-btn ${className ?? ''}`}>
      {children}
    </button>
  );
}

/** A sheet's inline navigation bar: leading and trailing glass buttons, a centered title. */
export function SheetBar({ title, leading, trailing }: { title?: string; leading?: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="cx-sheet-bar">
      <div className="cx-sheet-bar-side">{leading}</div>
      {title ? <h2 className="cx-sheet-bar-title">{title}</h2> : <span />}
      <div className="cx-sheet-bar-side end">{trailing}</div>
    </div>
  );
}
