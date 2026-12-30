/**
 * Sound and Haptics switches (iOS: Sounds.offKey / Haptics.offKey in UserDefaults). Stored in
 * localStorage as "1" / "0" under `rip.sound` and `rip.haptics`; missing means on. The rip
 * stage reads them with `feedbackEnabled`.
 */
import { useCallback, useEffect, useState } from 'react';

export type FeedbackKey = 'rip.sound' | 'rip.haptics';

const OFF_VALUES = new Set(['0', 'off', 'false']);
const sessionValues = new Map<FeedbackKey, boolean>();

export function feedbackEnabled(key: FeedbackKey): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v !== null) return !OFF_VALUES.has(v);
  } catch {
    // Storage blocked: fall back to this visit's in-memory value.
  }
  return sessionValues.get(key) ?? true;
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
      sessionValues.set(key, next);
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
