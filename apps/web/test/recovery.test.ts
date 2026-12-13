import { describe, expect, it, vi } from 'vitest';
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
  it('does not reload for a preload cut off by leaving the page', () => {
    const target = new EventTarget() as EventTarget & { setTimeout: typeof setTimeout };
    target.setTimeout = ((fn: () => void, ms: number) => setTimeout(fn, ms)) as typeof setTimeout;
    const reload = vi.fn();
    installPreloadRecovery(target as unknown as Window, reload, memoryStore());
    target.dispatchEvent(new Event('beforeunload'));
    const cut = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(cut);
    expect(reload).not.toHaveBeenCalled();
    expect(cut.defaultPrevented).toBe(true);
  });

  it('reloads once for a chunk that failed while the page stays', () => {
    const target = new EventTarget() as EventTarget & { setTimeout: typeof setTimeout };
    target.setTimeout = ((fn: () => void, ms: number) => setTimeout(fn, ms)) as typeof setTimeout;
    const reload = vi.fn();
    installPreloadRecovery(target as unknown as Window, reload, memoryStore());
    target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
