import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import type { CategoryManifest, PackSummary } from '../src/api/types';
import { EARLY_WAIT_MS, takeEarly } from '../src/app/early';
import { firstPack } from '../src/app/earlyBox';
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
    expect(v.asked.map((a) => a.url)).toEqual([`${API}/packs`, `${API}/packs/p1`]);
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
    categories: [{ id: 'fragrances', displayName: 'Fragrances', shelves: [{ id: 'him', label: 'For Him' }, { id: 'her', label: 'For Her' }] }] as unknown as CategoryManifest[],
  };
  const none = () => null;
  it('is the linked pack, or the first of the first shelf', () => {
    expect(firstPack(catalog, '/packs/m2', '', none)?.id).toBe('m2');
    expect(firstPack(catalog, '/packs/gone', '', none)).toBeNull();
    expect(firstPack(catalog, '/packs', '', none)?.id).toBe('m1');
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

it('has a first screen for the packs and a pack only', () => {
  expect(['/', '/packs', '/packs/', '/packs/ace', '/wallet', '/packs/a/b'].map(earlyKind)).toEqual(['shelf', 'shelf', 'shelf', 'pack', null, null]);
});
