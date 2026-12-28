/** A list read newest first, a page at a time: Wallet's activity, shipments. Pure (unit tested). */
export interface Pages<T extends { id: string }> {
  rows: T[];
  /** Where the next older page starts. Null: that was the last. Missing: an API that doesn't page. */
  nextCursor?: string | null;
}

/**
 * The newest page read again, over what is on screen: its rows win, older ones already shown stay.
 * If so much is new that the two don't meet, start again from it rather than hide a gap.
 */
export function refreshed<T extends { id: string }>(shown: Pages<T> | null, fresh: Pages<T>): Pages<T> {
  if (!shown) return fresh;
  const ids = new Set(fresh.rows.map((r) => r.id));
  const older = shown.rows.filter((r) => !ids.has(r.id));
  if (older.length === 0 || older.length === shown.rows.length) return fresh;
  return { rows: [...fresh.rows, ...older], nextCursor: shown.nextCursor };
}

/** Older rows under what is shown, unless the list moved on while they were being read. */
export function withOlder<T extends { id: string }>(shown: Pages<T>, from: string, older: Pages<T>): Pages<T> {
  if (shown.nextCursor !== from) return shown;
  const ids = new Set(shown.rows.map((r) => r.id));
  return { rows: [...shown.rows, ...older.rows.filter((r) => !ids.has(r.id))], nextCursor: older.nextCursor };
}
