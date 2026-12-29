import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function makeStore() {
  const kept = new Map<string, string>();
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
}

let local: ReturnType<typeof makeStore>;
let session: ReturnType<typeof makeStore>;

beforeEach(() => {
  local = makeStore();
  session = makeStore();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', session);
  vi.stubGlobal('window', new EventTarget());
});

afterEach(() => vi.unstubAllGlobals());

describe('home reset', () => {
  it('clears the remembered shelf and pack focus and notifies open listeners', async () => {
    vi.resetModules();
    const { onHome, requestHome, takeHome } = await import('../src/lib/home');
    local.setItem('packs.shelf', 'vault');
    local.setItem('packs.audience', 'her');
    session.setItem('packs.focus', 'ace');

    requestHome();
    expect(local.getItem('packs.shelf')).toBeNull();
    expect(local.getItem('packs.audience')).toBeNull();
    expect(session.getItem('packs.focus')).toBeNull();
    expect(takeHome()).toBe(true);
    expect(takeHome()).toBe(false);

    let fired = 0;
    const stop = onHome(() => fired++);
    requestHome();
    expect(fired).toBe(1);
    expect(takeHome()).toBe(false);
    stop();
  });
});
