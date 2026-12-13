import { useEffect, useRef } from 'react';

/**
 * A screen whose load failed tries again by itself when the connection comes back (the
 * `online` event), and when the page is shown again: Collection and Wallet kept "Can't
 * connect" on screen after the signal returned, until Try again was tapped (12 Dec 2026 user
 * test, chaos-02). Off while `failed` is false.
 */
export function useRetryWhenOnline(failed: boolean, retry: () => void): void {
  const retryRef = useRef(retry);
  retryRef.current = retry;
  useEffect(() => {
    if (!failed) return;
    const again = () => {
      if (navigator.onLine && document.visibilityState === 'visible') retryRef.current();
    };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [failed]);
}
