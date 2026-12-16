import { describe, expect, it } from 'vitest';
import { PLAYER_START_WAIT_MS, Readiness } from '../deploy/src/readiness';

describe('the Worker in front of the API container', () => {
  it('checks the container once, not before every request, and again after a failure or a stop', async () => {
    let checks = 0;
    let fail = false;
    const r = new Readiness(async () => {
      checks++;
      await new Promise((done) => setTimeout(done, 5));
      if (fail) throw new Error('not ready');
    });
    // Requests arriving together share one check.
    await Promise.all([r.ensure(true), r.ensure(true), r.ensure(true)]);
    expect(checks).toBe(1);
    // Requests after it: no check at all.
    for (let i = 0; i < 20; i++) await r.ensure(true);
    expect(checks).toBe(1);
    // The container stopped: checked (and started) again.
    await r.ensure(false);
    expect(checks).toBe(2);
    // A forward failed: checked again; a failed check is not remembered as ready.
    r.forget();
    fail = true;
    await expect(r.ensure(true)).rejects.toThrow('not ready');
    fail = false;
    await r.ensure(true);
    expect(checks).toBe(4);
    await r.ensure(true);
    expect(checks).toBe(4);
  });

  it('a player waits a bounded time for a start, then hears "busy"; the start carries on for the next request', async () => {
    let checks = 0;
    let finish: () => void = () => {};
    const r = new Readiness(() => {
      checks++;
      return new Promise<void>((done) => {
        finish = done;
      });
    });
    await expect(r.ensure(false, 20)).rejects.toThrow('still starting');
    // The next request joins the same start rather than beginning another.
    const next = r.ensure(false, 1000);
    finish();
    await next;
    expect(checks).toBe(1);
    // Internal callers (no limit) wait the start out.
    expect(PLAYER_START_WAIT_MS).toBeLessThanOrEqual(30_000);
  });
});
