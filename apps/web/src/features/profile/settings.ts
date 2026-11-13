/**
 * Sound and Haptics switches (iOS: Sounds.offKey / Haptics.offKey in UserDefaults). Stored in
 * localStorage as "1" / "0" under `rip.sound` and `rip.haptics`; missing means on. The rip
 * stage reads them with `feedbackEnabled`.
 */
import { useCallback, useEffect, useState } from 'react';

export type FeedbackKey = 'rip.sound' | 'rip.haptics';

export function feedbackEnabled(key: FeedbackKey): boolean {
  try {
    return localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
}

export function useFeedbackSetting(key: FeedbackKey): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => feedbackEnabled(key));
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) setOn(feedbackEnabled(key));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);
  const set = useCallback(
    (next: boolean) => {
      setOn(next);
      try {
        localStorage.setItem(key, next ? '1' : '0');
      } catch {
        // Private mode: the switch still works for this visit.
      }
    },
    [key],
  );
  return [on, set];
}
