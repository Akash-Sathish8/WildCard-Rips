/**
 * Sound and Haptics switches (iOS: Sounds.offKey / Haptics.offKey in UserDefaults). Stored in
 * localStorage as "1" / "0" under `rip.sound` and `rip.haptics`; missing means on. The rip
 * stage reads them with `feedbackEnabled`.
 */
import { useCallback, useEffect, useState } from 'react';

export type FeedbackKey = 'rip.sound' | 'rip.haptics';

const OFF_VALUES = new Set(['0', 'off', 'false']);
/** What storage wouldn't take, for the rest of this visit. */
const sessionValues = new Map<FeedbackKey, boolean>();

export function feedbackEnabled(key: FeedbackKey): boolean {
  const unsaved = sessionValues.get(key);
  if (unsaved !== undefined) return unsaved;
  try {
    const v = localStorage.getItem(key);
    return v === null || !OFF_VALUES.has(v);
  } catch {
    return true;
  }
}

export function useFeedbackSetting(key: FeedbackKey): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => feedbackEnabled(key));
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) {
        sessionValues.delete(key);
        setOn(feedbackEnabled(key));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);
  const set = useCallback(
    (next: boolean) => {
      setOn(next);
      try {
        localStorage.setItem(key, next ? '1' : '0');
        sessionValues.delete(key);
      } catch {
        // Blocked or full: the switch still works for this visit.
        sessionValues.set(key, next);
      }
    },
    [key],
  );
  return [on, set];
}
