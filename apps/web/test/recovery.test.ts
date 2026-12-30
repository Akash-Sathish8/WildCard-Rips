import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { inlineText } from '../scripts/inline.mjs';
import { installPreloadRecovery, reloadOnce, retryOnce } from '../src/app/recovery';

function memoryStore() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}

describe('reloadOnce', () => {
  it('reloads the first time in a session only', () => {
    const store = memoryStore();
    const reload = vi.fn();
    expect(reloadOnce(store, reload)).toBe(true);
    expect(reloadOnce(store, reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a tab left open across two deploys reloads for the second too (10 minutes apart or more)', () => {
    const store = memoryStore();
    const reload = vi.fn();
    const t0 = Date.parse('2026-12-19T18:00:00Z');
    expect(reloadOnce(store, reload, t0)).toBe(true);
    // Still missing a minute later: really missing, not a new build. No loop.
    expect(reloadOnce(store, reload, t0 + 60_000)).toBe(false);
    // The next deploy, an hour later.
    expect(reloadOnce(store, reload, t0 + 60 * 60_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads without storage (no way to stop a loop)', () => {
    const reload = vi.fn();
    expect(reloadOnce(null, reload)).toBe(false);
    const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => {} };
    expect(reloadOnce(throwing, reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('retryOnce', () => {
  it('retries a failed load once', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('dropped')).mockResolvedValueOnce('chunk');
    await expect(retryOnce(load, 0)).resolves.toBe('chunk');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('gives up after the second failure', async () => {
    const load = vi.fn().mockRejectedValue(new Error('gone'));
    await expect(retryOnce(load, 0)).rejects.toThrow('gone');
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('installPreloadRecovery', () => {
  const setup = () => {
    vi.useFakeTimers();
    const target = new EventTarget() as EventTarget & { setTimeout: typeof setTimeout };
    target.setTimeout = ((fn: () => void, ms: number) => setTimeout(fn, ms)) as typeof setTimeout;
    const reload = vi.fn();
    installPreloadRecovery(target as unknown as Window, reload, memoryStore());
    return { target, reload };
  };

  it('does not reload for preloads Safari cut off just before it says the page is being left', () => {
    const { target, reload } = setup();
    const cut = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(cut);
    expect(cut.defaultPrevented).toBe(true);
    target.dispatchEvent(new Event('beforeunload'));
    vi.advanceTimersByTime(1000);
    expect(reload).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('reloads once for a chunk that failed while the page stays', () => {
    const { target, reload } = setup();
    target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    vi.advanceTimersByTime(1000);
    expect(reload).toHaveBeenCalledTimes(1);
    // A second failure is left to the error boundary (no reload loop).
    const again = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

it('the reloaded page gives a missing lazy chunk one later attempt, shared with boot failures', () => {
  vi.useFakeTimers();
  try {
    const store = memoryStore();
    const reload = vi.fn();
    const page = () => {
      const target = Object.assign(new EventTarget(), { setTimeout });
      runInNewContext(inlineText('boot-retry.js'), {
        addEventListener: target.addEventListener.bind(target), sessionStorage: store, location: { reload }, setTimeout, Date,
      });
      installPreloadRecovery(target as unknown as Window, reload, store);
      return target;
    };
    const fail = (target: EventTarget) => target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    fail(page());
    vi.advanceTimersByTime(1000);
    expect(reload).toHaveBeenCalledTimes(1);
    const second = page();
    fail(second);
    fail(second);
    vi.advanceTimersByTime(5000);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(reload).toHaveBeenCalledTimes(2);
    fail(page());
    vi.advanceTimersByTime(30_000);
    expect(reload).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
