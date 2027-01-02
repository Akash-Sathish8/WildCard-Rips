import { describe, expect, it } from 'vitest';
import { SIGNED_OUT_KEY, announceSignOut, onSignOutElsewhere } from '../src/lib/signedOutElsewhere';

/** One browser's tabs without BroadcastChannel (Safari before 15.4): a storage event reaches every tab but the one writing. */
function storageOnly() {
  const tabs: { listeners: Set<(e: { key: string | null; newValue: string | null }) => void> }[] = [];
  return () => {
    const me = { listeners: new Set<(e: { key: string | null; newValue: string | null }) => void>() };
    tabs.push(me);
    const others = (key: string, newValue: string | null) => tabs.filter((t) => t !== me).forEach((t) => t.listeners.forEach((fn) => fn({ key, newValue })));
    return {
      localStorage: { setItem: (k: string, v: string) => others(k, v), removeItem: (k: string) => others(k, null) },
      addEventListener: (_: 'storage', fn: (e: { key: string | null; newValue: string | null }) => void) => void me.listeners.add(fn),
      removeEventListener: (_: 'storage', fn: (e: { key: string | null; newValue: string | null }) => void) => void me.listeners.delete(fn),
    };
  };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

describe('signed out in another tab', () => {
  it('reaches the other tabs on a BroadcastChannel', async () => {
    let heard = 0;
    const stop = onSignOutElsewhere(() => heard++, { BroadcastChannel });
    announceSignOut({ BroadcastChannel });
    await settle();
    expect(heard).toBe(1);
    stop();
    announceSignOut({ BroadcastChannel });
    await settle();
    expect(heard).toBe(1);
  });

  it('reaches them through storage when there is no BroadcastChannel', () => {
    const tab = storageOnly();
    const [a, b] = [tab(), tab()];
    let heard = 0;
    onSignOutElsewhere(() => heard++, b);
    announceSignOut(a);
    expect(heard).toBe(1);
  });

  it('is heard once when it arrives both ways', async () => {
    const tab = storageOnly();
    const [a, b] = [tab(), tab()];
    let heard = 0;
    onSignOutElsewhere(() => heard++, { ...b, BroadcastChannel });
    announceSignOut({ ...a, BroadcastChannel });
    await settle();
    expect(heard).toBe(1);
  });

  it('ignores other keys and the clearing of its own', () => {
    let heard = 0;
    let fire: (e: { key: string | null; newValue: string | null }) => void = () => {};
    onSignOutElsewhere(() => heard++, { addEventListener: (_, fn) => (fire = fn) });
    fire({ key: 'rip.in', newValue: 'x' });
    fire({ key: SIGNED_OUT_KEY, newValue: null });
    expect(heard).toBe(0);
  });
});
