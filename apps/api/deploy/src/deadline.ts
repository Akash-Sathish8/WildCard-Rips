/**
 * The uptime check's time limits. A check that waits forever never says the API is down: before
 * 2026-12-15 a stuck health check or site fetch held the 5-minute check open with no alert.
 * A cold start takes well under a minute; past these, players are waiting too.
 */
export const HEALTH_DEADLINE_MS = 90_000;
export const SITE_DEADLINE_MS = 20_000;
export const JOBS_DEADLINE_MS = 30_000;

/** `work`, or an error naming `what` once `ms` pass without an answer. */
export async function within<T>(ms: number, what: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} did not answer in ${Math.round(ms / 1000)}s`)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
