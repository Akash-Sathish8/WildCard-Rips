import { useEffect, useRef } from 'react';
import { FREEZE_AT } from '../vault/demo';

/**
 * When a sell-back offer's window runs out, ask for the new offer (and twice more, 3 s apart,
 * while it hasn't arrived), so the button doesn't sit on "Offer updating…" with the old price.
 * A new offer has a new `nextChangeAt`, which restarts this. Used by the decision panel and the
 * Collection bottle sheet (12 Dec 2026 user test, new-player-05: the sheet never asked).
 */
export function useOfferRefresh(nextChangeAt: string | null, refresh: (() => void) | undefined): void {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (FREEZE_AT !== null || !nextChangeAt) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const first = Math.max(0, new Date(nextChangeAt).getTime() - Date.now()) + 1000;
    // setTimeout's longest wait is about 24.8 days; an offer further out than that is asked
    // for again when the sheet next opens.
    if (first > 2_000_000_000) return;
    for (let i = 0; i < 3; i++) timers.push(setTimeout(() => refreshRef.current?.(), first + i * 3000));
    return () => timers.forEach(clearTimeout);
  }, [nextChangeAt]);
}
