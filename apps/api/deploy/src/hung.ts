/**
 * A hung API: the container is running but Node no longer answers /health (which touches nothing
 * but Node: a database outage never looks hung). Before 2026-12-19 nothing restarted it; the
 * DOWN alarm went out and a person had to redeploy `main`. Now the 5-minute check, when it fails,
 * asks the container directly; two failed checks in a row (one at a time can be a start after a
 * deploy, or a long pause under load) stop it, and the next request starts it fresh.
 */

/** Two failures this close together count as "in a row" (the cron runs every 5 minutes). */
export const HUNG_WINDOW_MS = 11 * 60_000;

export type HungStep =
  | { action: 'clear' }
  | { action: 'watch'; since: number }
  | { action: 'restart' };

/** What to do after one liveness check: `since` is when the last failed one was, if any. */
export function hungStep(alive: boolean, since: number | undefined, now: number): HungStep {
  if (alive) return { action: 'clear' };
  if (since !== undefined && now - since < HUNG_WINDOW_MS) return { action: 'restart' };
  return { action: 'watch', since: now };
}

/** Whether Node answers /health: three tries, 5 s each, 2 s apart. */
export async function answersHealth(fetchHealth: (signal: AbortSignal) => Promise<Response>, wait: (ms: number) => Promise<unknown>): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await wait(2000);
    try {
      const res = await fetchHealth(AbortSignal.timeout(5000));
      await res.body?.cancel();
      if (res.ok) return true;
    } catch {
      // Not answering: try again.
    }
  }
  return false;
}
