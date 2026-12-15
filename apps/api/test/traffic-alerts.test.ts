import { describe, expect, it } from 'vitest';
import type { Alert } from '@rip/core';
import { ERRORS_MIN, QUIET_MS, SLOW_MIN_REQUESTS, SLOW_P95_MS, trafficAlerts, type Minute } from '../src/metrics';
import { within } from '../deploy/src/deadline';

const minute = (over: Partial<Minute> = {}): Minute => ({ requests: 200, s4xx: 0, s429: 0, s5xx: 0, slow: 0, p50: 40, p95: 120, p99: 300, ...over });

function watch() {
  const sent: Alert[] = [];
  let t = 1_800_000_000_000;
  const onMinute = trafficAlerts({ send: (a) => void sent.push(a) }, () => t);
  return { sent, onMinute, later: (ms: number) => (t += ms) };
}

describe('the API pages ops when a crowd meets errors', () => {
  it('after two minutes running of server errors, critical (so it is texted too)', async () => {
    const w = watch();
    await w.onMinute(minute({ s5xx: 40 }));
    expect(w.sent).toEqual([]);
    await w.onMinute(minute({ s5xx: 40 }));
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0]).toMatchObject({ code: 'API_ERRORS', severity: 'critical', data: { s5xx: 40, requests: 200 } });
  });

  it('not for one bad minute, a handful of errors, or a small share of a big minute', async () => {
    const w = watch();
    await w.onMinute(minute({ s5xx: 40 }));
    await w.onMinute(minute());
    await w.onMinute(minute({ s5xx: 40 }));
    await w.onMinute(minute({ requests: 10, s5xx: ERRORS_MIN - 1 }));
    await w.onMinute(minute({ requests: 10, s5xx: ERRORS_MIN - 1 }));
    await w.onMinute(minute({ requests: 5000, s5xx: 20 }));
    await w.onMinute(minute({ requests: 5000, s5xx: 20 }));
    expect(w.sent).toEqual([]);
  });

  it('once every half hour while it lasts, then again', async () => {
    const w = watch();
    for (let i = 0; i < 10; i++) {
      await w.onMinute(minute({ s5xx: 40 }));
      w.later(60_000);
    }
    expect(w.sent).toHaveLength(1);
    w.later(QUIET_MS);
    await w.onMinute(minute({ s5xx: 40 }));
    expect(w.sent).toHaveLength(2);
  });
});

describe('the API pages ops when it is slow', () => {
  const slow = minute({ p95: SLOW_P95_MS + 1 });

  it('after three busy minutes running with the slowest 5% over the line, a warning', async () => {
    const w = watch();
    await w.onMinute(slow);
    await w.onMinute(slow);
    expect(w.sent).toEqual([]);
    await w.onMinute(slow);
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0]).toMatchObject({ code: 'API_SLOW', severity: 'warning' });
  });

  it('not for a quiet minute with a few slow calls (payouts wait on Whop)', async () => {
    const w = watch();
    for (let i = 0; i < 5; i++) await w.onMinute(minute({ requests: SLOW_MIN_REQUESTS - 1, p95: 9000 }));
    await w.onMinute(slow);
    await w.onMinute(slow);
    await w.onMinute(minute());
    await w.onMinute(slow);
    expect(w.sent).toEqual([]);
  });
});

describe('the uptime check never waits forever', () => {
  it('fails, naming what did not answer', async () => {
    await expect(within(10, 'api health/ready', new Promise(() => {}))).rejects.toThrow('api health/ready did not answer in 0s');
  });

  it('passes an answer and an error through as they are', async () => {
    await expect(within(1000, 'x', Promise.resolve(7))).resolves.toBe(7);
    await expect(within(1000, 'x', Promise.reject(new Error('refused')))).rejects.toThrow('refused');
  });
});
