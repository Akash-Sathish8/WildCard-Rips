/**
 * Whether the API container is known to be up, so the one Durable Object in front of it checks
 * only when it has to. It used to run the whole start-and-health check before every request that
 * didn't overlap another: a /health round trip per request, and under load (a GC pause, a slow
 * answer) a 1 s health timeout held every request behind it. Now: checked once, shared by the
 * requests that arrive meanwhile, and again only after a forward fails or the container stopped.
 */
export class Readiness {
  private ready = false;
  private checking: Promise<void> | undefined;

  constructor(private readonly check: () => Promise<void>) {}

  /**
   * Resolves when the container is ready; `running` is false when the platform says it stopped.
   * `waitMs`: give up waiting after this long (the start carries on, for the requests after this
   * one). A player's request used to wait for a whole restart, up to the start's own limit of
   * minutes, behind a spinner; now it is told "busy" and the app tries again.
   */
  async ensure(running: boolean, waitMs?: number): Promise<void> {
    if (this.ready && running) return;
    this.ready = false;
    this.checking ??= this.check()
      .then(() => {
        this.ready = true;
      })
      .finally(() => {
        this.checking = undefined;
      });
    if (waitMs === undefined) return this.checking;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`the API is still starting after ${Math.round(waitMs / 1000)}s`)), waitMs);
    });
    // The start itself is never dropped: its failure is the next request's to see.
    this.checking.catch(() => undefined);
    try {
      await Promise.race([this.checking, late]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /** A forward to the container failed: check again before the next request. */
  forget(): void {
    this.ready = false;
  }
}

/** How long a request from the internet waits for the API to start before it is answered "busy". */
export const PLAYER_START_WAIT_MS = 30_000;
