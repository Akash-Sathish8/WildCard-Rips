import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as { location?: unknown }).location ??= new URL('https://ripwildcard.com/');
});

import { creatorName } from '../src/lib/creator';

/** The module as a freshly opened page has it (it remembers within one page). */
const opened = async () => {
  vi.resetModules();
  return import('../src/lib/creator');
};

function store(works = true) {
  const kept = new Map<string, string>();
  const use = <T,>(f: () => T): T => {
    if (!works) throw new DOMException('blocked', 'SecurityError');
    return f();
  };
  vi.stubGlobal('localStorage', { getItem: (k: string) => use(() => kept.get(k) ?? null), setItem: (k: string, v: string) => use(() => void kept.set(k, v)) });
}

beforeEach(() => store());
afterEach(() => vi.unstubAllGlobals());

describe('a creator’s link', () => {
  it('takes the names the API takes, in any case, with or without the @', () => {
    for (const [raw, name] of [['Maya.Scents', 'maya.scents'], ['@maya_scents', 'maya_scents'], [' jo-1 ', 'jo-1'], ['a'.repeat(64), 'a'.repeat(64)]] as const) expect(creatorName(raw)).toBe(name);
    for (const raw of [null, '', '@', '.maya', 'maya scents', 'maya/1', '<b>', 'é', 'a'.repeat(65)]) expect(creatorName(raw)).toBeNull();
  });

  it('keeps the first one, over later links and later visits', async () => {
    let page = await opened();
    page.rememberCreator('?utm_source=x&c=Maya');
    page.rememberCreator('?c=jo');
    expect(page.creator()).toBe('maya');
    page = await opened();
    page.rememberCreator('?c=jo');
    expect(page.creator()).toBe('maya');
  });

  it('a broken link doesn’t use up the first', async () => {
    const page = await opened();
    page.rememberCreator('?c=not%20a%20name');
    page.rememberCreator('');
    expect(page.creator()).toBeUndefined();
    page.rememberCreator('?c=maya');
    expect(page.creator()).toBe('maya');
  });

  it('works for this visit with storage off', async () => {
    store(false);
    const page = await opened();
    page.rememberCreator('?c=maya');
    expect(page.creator()).toBe('maya');
  });

  it('goes in the address another browser opens, the first creator’s', async () => {
    const page = await opened();
    expect(page.withCreator('https://ripwildcard.com/packs')).toBe('https://ripwildcard.com/packs');
    page.rememberCreator('?c=maya');
    expect(page.withCreator('https://ripwildcard.com/packs/daily-wear?c=jo&utm_source=x')).toBe('https://ripwildcard.com/packs/daily-wear?c=maya&utm_source=x');
    expect(page.withCreator('https://ripwildcard.com/wallet')).toBe('https://ripwildcard.com/wallet?c=maya');
  });

  it('is sent with the three calls that can create an account, and no other', async () => {
    const page = await opened();
    const { api } = await import('../src/api/client');
    const bodies: Record<string, { creator?: string }> = {};
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      bodies[new URL(url, 'https://x').pathname] = JSON.parse(String(init.body));
      return new Response('{"user":{}}', { status: 200 });
    }));
    const all = async () => {
      await api.startEmailAuth('a@b.co', 'password');
      await api.verifyEmailAuth('a@b.co', '123456', 'password');
      await api.signInWithApple({ identityToken: 't', rawNonce: 'n', authorizationCode: 'c', redirectUri: 'https://ripwildcard.com' });
      await api.signInWithGoogle('t', 'n');
      await api.finishPasswordReset('a@b.co', '12345678', 'password');
    };
    await all();
    expect(Object.values(bodies).some((b) => 'creator' in b)).toBe(false);
    page.rememberCreator('?c=maya');
    await all();
    expect(Object.entries(bodies).filter(([, b]) => 'creator' in b).map(([path, b]) => [path.replace(/^.*\/auth/, '/auth'), b.creator])).toEqual([
      ['/auth/email/verify', 'maya'],
      ['/auth/apple', 'maya'],
      ['/auth/google', 'maya'],
    ]);
  });
});
