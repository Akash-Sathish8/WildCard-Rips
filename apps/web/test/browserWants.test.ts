import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'wildcard.savedProducts.v1';
const key = (title: string) => JSON.stringify(['lego', title, '', []]);
let store: Map<string, string>;
let full: boolean;
/** A fresh copy of the module, as a reload gets. */
const load = async () => {
  vi.resetModules();
  return import('../src/features/packs/browserWants');
};

beforeEach(() => {
  store = new Map();
  full = false;
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('QuotaExceededError');
      store.set(k, v);
    },
    removeItem: (k: string) => void store.delete(k),
  });
});

describe('the want list in this browser', () => {
  it('still has what was saved before it was a want list, and leaves out what no product is', async () => {
    store.set(KEY, JSON.stringify([key('A'), 'junk', 7, '["lego","B",""]']));
    expect([...(await load()).browserWants()]).toEqual([key('A')]);
    store.set(KEY, '{broken');
    expect((await load()).browserWants().size).toBe(0);
  });

  it('keeps a save across a reload, and an undo too', async () => {
    const a = await load();
    a.setBrowserWant(key('A'), true);
    a.setBrowserWant(key('B'), true);
    a.setBrowserWant(key('A'), false);
    expect([...(await load()).browserWants()]).toEqual([key('B')]);
  });

  it('drops only what joined the account: a save made meanwhile stays', async () => {
    const a = await load();
    a.setBrowserWant(key('A'), true);
    a.setBrowserWant(key('B'), true);
    a.dropBrowserWants([key('A'), key('C')]);
    expect([...a.browserWants()]).toEqual([key('B')]);
    a.dropBrowserWants([key('B')]);
    expect(store.has(KEY)).toBe(false);
  });

  it('sees what another tab saved while no screen here was listening', async () => {
    const a = await load();
    const leave = a.subscribeWants(() => {});
    a.setBrowserWant(key('A'), true);
    leave();
    store.set(KEY, JSON.stringify([key('A'), key('X')]));
    a.subscribeWants(() => {});
    a.setBrowserWant(key('Y'), true);
    expect(JSON.parse(store.get(KEY)!)).toEqual([key('A'), key('X'), key('Y')]);
  });

  it('says when the browser keeps nothing, and still holds it for the visit', async () => {
    const a = await load();
    full = true;
    a.setBrowserWant(key('A'), true);
    expect(a.keptInBrowser()).toBe(false);
    expect(a.browserWants().has(key('A'))).toBe(true);
  });
});
