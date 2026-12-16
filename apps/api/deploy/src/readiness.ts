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

  /** Resolves when the container is ready; `running` is false when the platform says it stopped. */
  async ensure(running: boolean): Promise<void> {
    if (this.ready && running) return;
    this.ready = false;
    this.checking ??= this.check()
      .then(() => {
        this.ready = true;
      })
      .finally(() => {
        this.checking = undefined;
      });
    await this.checking;
  }

  /** A forward to the container failed: check again before the next request. */
  forget(): void {
    this.ready = false;
  }
}
