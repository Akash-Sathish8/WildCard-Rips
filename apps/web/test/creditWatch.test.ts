import { describe, expect, it } from 'vitest';
import { WATCH_DELAYS_MS, watchCredit } from '../src/lib/creditWait';

describe("the app's watch on a paid deposit", () => {
  it('outlasts the server catching a lost webhook (10 minutes), so a late credit still shows', async () => {
    const total = WATCH_DELAYS_MS.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(11 * 60_000);
    let clock = 0;
    let credited: string | null = null;
    await watchCredit({
      stopped: () => false,
      // Credited 10 minutes 40 seconds in, as deposit-watch would after a lost webhook.
      status: async () => (clock >= 640_000 ? { status: 'succeeded', balanceCents: '10000' } : { status: 'pending', balanceCents: '0' }),
      sleep: async (ms) => {
        clock += ms;
      },
      onCredited: (b) => {
        credited = b;
      },
    });
    expect(credited).toBe('10000');
  });

  it("doesn't ask every 3 s for the whole time: slower after two minutes", () => {
    expect(WATCH_DELAYS_MS.filter((ms) => ms <= 3_000).length * 3_000).toBe(120_000);
    expect(WATCH_DELAYS_MS.length).toBeLessThan(80);
  });

  it('stops when the payment failed, or when another deposit took over the watch', async () => {
    let asked = 0;
    await watchCredit({ stopped: () => false, status: async () => (asked++, { status: 'failed', balanceCents: '0' }), sleep: async () => {}, onCredited: () => {} });
    expect(asked).toBe(1);
    asked = 0;
    await watchCredit({ stopped: () => true, status: async () => (asked++, null), sleep: async () => {}, onCredited: () => {} });
    expect(asked).toBe(0);
  });

  it('says how it ended, so a credited or failed deposit stops holding Add funds', async () => {
    const run = (status: string | null, stopped = false) =>
      watchCredit({
        stopped: () => stopped,
        status: async () => (status === null ? null : { status, balanceCents: '500' }),
        sleep: async () => {},
        onCredited: () => {},
        delays: [0, 0],
      });
    expect(await run('succeeded')).toBe('credited');
    expect(await run('failed')).toBe('failed');
    expect(await run('pending')).toBe('slow');
    expect(await run(null)).toBe('slow');
    expect(await run('pending', true)).toBe('stopped');
  });

  it('asks at once when resumed after a reload', async () => {
    const slept: number[] = [];
    await watchCredit({
      stopped: () => false,
      status: async () => ({ status: 'succeeded', balanceCents: '1' }),
      sleep: async (ms) => void slept.push(ms),
      onCredited: () => {},
      delays: [0, ...WATCH_DELAYS_MS],
    });
    expect(slept).toEqual([0]);
  });
});
