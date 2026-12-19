import { describe, expect, it } from 'vitest';
import { HUNG_WINDOW_MS, answersHealth, hungStep } from '../deploy/src/hung';

describe('a hung API restarts itself', () => {
  it('two failed checks in a row restart it; one, or two far apart, only watch; an answer clears it', () => {
    const t = 1_000_000;
    expect(hungStep(true, t, t + 60_000)).toEqual({ action: 'clear' });
    expect(hungStep(false, undefined, t)).toEqual({ action: 'watch', since: t });
    expect(hungStep(false, t, t + 5 * 60_000)).toEqual({ action: 'restart' });
    expect(hungStep(false, t, t + HUNG_WINDOW_MS + 1)).toEqual({ action: 'watch', since: t + HUNG_WINDOW_MS + 1 });
  });

  it('answering on any of three tries is alive; a slow or failing /health three times is not', async () => {
    const noWait = async () => undefined;
    let n = 0;
    expect(await answersHealth(async () => (++n < 3 ? Promise.reject(new Error('timeout')) : new Response('ok')), noWait)).toBe(true);
    expect(n).toBe(3);
    n = 0;
    expect(await answersHealth(async () => (n++, new Response(null, { status: 500 })), noWait)).toBe(false);
    expect(n).toBe(3);
  });
});
