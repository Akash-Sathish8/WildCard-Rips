import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import type { CategoryManifest, PackSummary } from '../src/api/types';
import { EARLY_WAIT_MS, takeEarly } from '../src/app/early';
import { boxKey, firstPack } from '../src/app/earlyBox';
import { earlyKind } from '../src/app/EarlyPage';

const API = 'https://api.test';
const LIST = { packs: [{ id: 'p1', slug: 'niche', name: 'Ace', priceCents: '125000' }] };
const script = readFileSync(fileURLToPath(new URL('../public/early.js', import.meta.url)), 'utf8');

/** Runs public/early.js on a page at `path`. */
function visit(path: string, { stored = null as string | null, answer = (url: string): unknown => (url.endsWith('/packs') ? LIST : { id: 'p1' }) } = {}) {
  const asked: { url: string; credentials: string; cache: string }[] = [];
  const words: Record<string, { textContent: string }> = { name: { textContent: '' }, price: { textContent: '' } };
  const added: Record<string, unknown>[] = [];
  const root: Record<string, string> = {};
  const attrs: Record<string, string> = { 'data-api': API, 'data-box': '/assets/a.js /assets/box.js', 'data-pack': '/assets/pack.js /assets/pack.css', 'data-shelf': '/assets/shelf.js' };
  const window: { __early?: Parameters<typeof takeEarly>[1] } = {};
  runInNewContext(script, {
    window,
    location: { pathname: path },
    localStorage: { getItem: () => stored },
    document: {
      currentScript: { getAttribute: (k: string) => attrs[k] ?? null },
      documentElement: { setAttribute: (k: string, v: string) => (root[k] = v), getAttribute: (k: string) => root[k] ?? null },
      createElement: () => {
        const el: Record<string, unknown> = {};
        return Object.assign(el, { setAttribute: (k: string, v: string) => (el[k] = v) });
      },
      head: { appendChild: (el: Record<string, unknown>) => added.push(el) },
      querySelector: (q: string) => words[/"(\w+)"/.exec(q)![1]!],
    },
    fetch: async (url: string, init: { credentials: string; cache: string }) => {
      asked.push({ url, credentials: init.credentials, cache: init.cache });
      const body = answer(url);
      return { ok: body != null, json: async () => body };
    },
  });
  return { asked, words, added, root, early: window.__early };
}

describe('public/early.js', () => {
  it('a pack link: asks for the list, then its page, and says its name and price', async () => {
    const v = visit('/packs/niche');
    expect(await v.early!.pack).toEqual({ id: 'p1' });
    expect(v.asked.map((a) => a.url)).toEqual([`${API}/packs`, `${API}/packs/p1?odds=first`]);
    expect(v.words).toEqual({ name: { textContent: 'Ace' }, price: { textContent: '$1,250.00' } });
    expect(v.root['data-early']).toBe('pack');
    expect(v.added).toMatchObject([{ rel: 'modulepreload', href: '/assets/a.js' }, { type: 'module', src: '/assets/box.js' }, { rel: 'modulepreload', href: '/assets/pack.js', fetchpriority: 'low' }, { rel: 'preload', as: 'style', href: '/assets/pack.css', fetchpriority: 'low' }]);
  });

  it("asks for this screen's own code, behind everything else, and no other's", () => {
    expect(visit('/packs').added.slice(2)).toMatchObject([{ rel: 'modulepreload', href: '/assets/shelf.js', fetchpriority: 'low' }]);
  });

  it('asks the way the app does: the cookie unless the catalog is known to be shared, never a cache', () => {
    expect(visit('/packs').asked).toEqual([{ url: `${API}/packs`, credentials: 'include', cache: 'no-store' }]);
    expect(visit('/packs', { stored: '1' }).asked[0]!.credentials).toBe('omit');
  });

  it('never asks who is signed in, and does nothing on other pages', () => {
    expect(script).not.toMatch(/['"]\/me/);
    for (const path of ['/wallet', '/profile', '/auth/google/callback', '/packs/a/b']) expect(visit(path)).toMatchObject({ asked: [], added: [], root: {} });
  });

  it('a refusal or a dead connection is nothing: the app asks again itself', async () => {
    const v = visit('/packs/niche', { answer: () => null });
    expect(await v.early!.packs).toBeNull();
    expect(await v.early!.pack).toBeNull();
  });
});

describe('takeEarly', () => {
  const early = (shared = false) => ({ api: API, shared, packs: Promise.resolve(LIST as never), pack: null });
  it('hands the answer over once', async () => {
    const e = early();
    expect(await takeEarly('packs', e, API, false)).toBe(await Promise.resolve(LIST));
    expect(await takeEarly('packs', e, API, false)).toBeNull();
  });
  it('not one asked of another API, or with the other cookie rule', async () => {
    expect(await takeEarly('packs', early(), 'https://other.test', false)).toBeNull();
    expect(await takeEarly('packs', early(true), API, false)).toBeNull();
    expect(await takeEarly('packs', undefined, API, false)).toBeNull();
  });
  it('gives up on a stalled one', async () => {
    vi.useFakeTimers();
    const got = takeEarly('packs', { ...early(), packs: new Promise(() => {}) }, API, false);
    await vi.advanceTimersByTimeAsync(EARLY_WAIT_MS);
    expect(await got).toBeNull();
    vi.useRealTimers();
  });
});

describe('the first box', () => {
  const pack = (id: string, shelf: string) => ({ id, slug: id, categoryId: 'fragrances', shelf }) as PackSummary;
  const catalog = {
    packs: [pack('h1', 'her'), pack('m1', 'him'), pack('m2', 'him')],
    categories: [{ id: 'fragrances', displayName: 'Fragrances', shelves: [{ id: 'him', label: 'Colognes' }, { id: 'her', label: 'Perfumes' }] }] as unknown as CategoryManifest[],
  };
  const none = () => null;
  it('is the linked pack, or the first of the first shelf', () => {
    expect(firstPack(catalog, '/packs/m2', '', none)?.id).toBe('m2');
    expect(firstPack(catalog, '/packs/gone', '', none)).toBeNull();
    expect(firstPack(catalog, '/packs', '', none)?.id).toBe('m1');
    // A creator's tracked link opens on it too.
    expect(firstPack(catalog, '/', '?ref=someone', none)?.id).toBe('m1');
  });
  it('is left to the page once a shelf or a pack was picked, except at the root /', () => {
    expect(firstPack(catalog, '/packs', '?shelf=fragrances:her', none)).toBeNull();
    expect(firstPack(catalog, '/', '?shelf=fragrances:her', none)).toBeNull();
    for (const key of ['packs.shelf', 'packs.audience', 'packs.focus']) {
      expect(firstPack(catalog, '/packs', '', (k) => (k === key ? 'x' : null))).toBeNull();
      expect(firstPack(catalog, '/', '', (k) => (k === key ? 'x' : null))?.id).toBe('m1');
    }
  });
});

describe("the packs inside the page (public/early.js)", () => {
  /** Runs it where the build put the packs in; what it left on <html>, and the ways to go on. */
  function arrive(path: string, { search = '', local = {} as Record<string, string>, session = {} as Record<string, string>, calm = false, hidden = false, blocked = false } = {}) {
    const root: Record<string, string> = {};
    const on: Record<string, (e: unknown) => void> = {};
    const said: string[] = [];
    const store = (kept: Record<string, string>) => ({
      getItem: (k: string) => {
        if (blocked) throw new Error('no storage');
        return kept[k] ?? null;
      },
      setItem: (k: string, v: string) => (kept[k] = v),
    });
    const listen = (type: string, fn: (e: unknown) => void) => (on[type] = fn);
    runInNewContext(script, {
      window: { matchMedia: () => ({ matches: calm }), addEventListener: listen, dispatchEvent: (e: Event) => said.push(e.type) },
      Event,
      location: { pathname: path, search },
      localStorage: store(local),
      sessionStorage: store(session),
      setTimeout: () => 0,
      document: {
        currentScript: { getAttribute: (k: string) => (k === 'data-ready' ? '1' : null) },
        visibilityState: hidden ? 'hidden' : 'visible',
        addEventListener: listen,
        documentElement: { setAttribute: (k: string, v: string) => (root[k] = v), getAttribute: (k: string) => root[k] ?? null, removeAttribute: (k: string) => delete root[k] },
      },
    });
    return { root, on, session, said };
  }

  it('are shown where the shelf opens on them, and only there', () => {
    const shows = (...a: Parameters<typeof arrive>) => 'data-boxes' in arrive(...a).root;
    expect(shows('/')).toBe(true);
    expect(shows('/packs')).toBe(true);
    expect(shows('/', { search: '?ref=creator' })).toBe(true);
    expect(shows('/', { search: '?shelf=fragrances:her' })).toBe(false);
    expect(shows('/packs', { search: '?a=1&audience=her' })).toBe(false);
    expect(shows('/packs/ace')).toBe(false);
    expect(shows('/wallet')).toBe(false);
    // Picked before: the root starts over, the shelf's own address doesn't (firstPack's rule).
    expect(shows('/', { local: { 'packs.shelf': 'makeup:her' } })).toBe(true);
    expect(shows('/packs', { local: { 'packs.shelf': 'makeup:her' } })).toBe(false);
    expect(shows('/packs', { session: { 'packs.focus': 'p2' } })).toBe(false);
  });

  it('come with the intro once a visit; never with Reduce Motion, in a hidden tab, or without storage to know', () => {
    const first = arrive('/');
    expect(first.root).toHaveProperty('data-intro');
    expect(arrive('/', { session: first.session }).root).not.toHaveProperty('data-intro');
    for (const why of [{ calm: true }, { hidden: true }, { blocked: true }]) {
      const { root } = arrive('/', why);
      expect(root).toHaveProperty('data-boxes');
      expect(root).not.toHaveProperty('data-intro');
    }
  });

  it('says when the intro is over, once: its last movement, or any tap', () => {
    const tapped = arrive('/');
    tapped.on.pointerdown!({});
    tapped.on.animationend!({ animationName: 'intro-shine' });
    expect(tapped.root).toEqual({ 'data-early': 'shelf', 'data-boxes': '' });
    expect(tapped.said).toEqual(['wc:intro']);
    const played = arrive('/');
    played.on.animationend!({ animationName: 'intro-drop' });
    expect(played.root).toHaveProperty('data-intro');
    expect(played.said).toEqual([]);
    played.on.animationend!({ animationName: 'intro-shine' });
    expect(played.root).not.toHaveProperty('data-intro');
    expect(played.said).toEqual(['wc:intro']);
  });

  it('keeps a tap on the pack for the page, until the page is there', () => {
    const v = arrive('/');
    const tap = { target: { closest: () => ({ getAttribute: () => 'minis' }) } };
    v.on.click!({ target: { closest: () => null } });
    expect(v.root).not.toHaveProperty('data-early-tap');
    v.on.click!(tap);
    expect(v.root['data-early-tap']).toBe('minis');
    const late = arrive('/');
    delete late.root['data-early'];
    late.on.click!(tap);
    expect(late.root).not.toHaveProperty('data-early-tap');
  });

  it('are known by all their picture shows, and not by the price', () => {
    const pack = { slug: 'a', name: 'Ace', tier: 'elite', palette: 'standard', status: 'active', priceCents: '1', topItems: [] } as unknown as PackSummary;
    const same = (over: object) => boxKey({ ...pack, ...over } as PackSummary) === boxKey(pack);
    expect(same({ priceCents: '2' })).toBe(true);
    for (const over of [{ slug: 'b' }, { name: 'B' }, { tier: 'core' }, { palette: 'rose' }, { status: 'paused' }]) expect(same(over), JSON.stringify(over)).toBe(false);
  });
});

it('has a first screen for the packs and a pack only', () => {
  expect(['/', '/packs', '/packs/', '/packs/ace', '/wallet', '/packs/a/b'].map(earlyKind)).toEqual(['shelf', 'shelf', 'shelf', 'pack', null, null]);
});
