/**
 * The worker in front of the site never asks the API for anything ahead of the app (2026-12-13:
 * a Link preload of /me, sent by Safari without the session cookie and then handed to the app after
 * sign-in, signed everyone out on Safari).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import redirect from '../deploy/redirect/worker';
import { describe, expect, it, vi } from 'vitest';
import worker, { abroad, stateOf } from '../deploy/worker';
import { likelyState } from '../src/lib/rules';

const html = () =>
  new Response('<!doctype html><title>Wildcard</title>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
const env = { ASSETS: { fetch: async () => html() } };

describe('the worker', () => {
  for (const path of ['/', '/packs', '/packs/minis', '/collection', '/wallet', '/profile']) {
    it(`preloads nothing from the API on ${path}`, async () => {
      const res = await worker.fetch(new Request(`https://ripwildcard.com${path}`), env);
      expect(res.status).toBe(200);
      const link = res.headers.get('link') ?? '';
      expect(link).not.toMatch(/api\.ripwildcard\.com/);
      expect(link).not.toMatch(/rel=preload[^,]*as=fetch/);
    });
  }
});

describe('app and www aliases', () => {
  it('associates pack links with the iPhone app and leaves checkout returns in the browser', () => {
    const file = readFileSync(join(__dirname, '../public/.well-known/apple-app-site-association'), 'utf8');
    const [app] = JSON.parse(file).applinks.details;
    expect(app.appIDs).toContain('6LUH3937N2.dev.akash.Rip');
    const packs = app.components.find((rule: { '/': string }) => rule['/'] === '/packs/*');
    expect(packs).toBeDefined();
    expect(packs.exclude).not.toBe(true);
    expect(app.components).toContainEqual(expect.objectContaining({ '/': '/wallet/return*', exclude: true }));
  });

  for (const path of ['/packs/minis', '/wallet/return?payment=pay_1&status=succeeded']) {
    it.each(['app', 'www'])(`preserves ${path} from %s`, async (host) => {
      const res = await redirect.fetch(new Request(`https://${host}.ripwildcard.com${path}`));
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe(`https://ripwildcard.com${path}`);
      expect((await worker.fetch(new Request(res.headers.get('location')!), env)).status).toBe(200);
    });
  }

  for (const path of ['/.well-known/apple-app-site-association', '/.well-known/apple-developer-merchantid-domain-association', '/packs/minis?x=1']) {
    it.each(['app', 'www'])(`sends plain http ${path} on %s to https on the same host`, async (host) => {
      const res = await redirect.fetch(new Request(`http://${host}.ripwildcard.com${path}`));
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe(`https://${host}.ripwildcard.com${path}`);
    });
  }

  for (const [path, type] of [
    ['/.well-known/apple-app-site-association', 'application/json'],
    ['/.well-known/apple-developer-merchantid-domain-association', 'application/octet-stream'],
  ] as const) {
    const bytes = readFileSync(join(__dirname, '../public', path));
    for (const present of [true, false]) {
      it(`${path} ${present ? 'keeps its bytes and type' : 'is a no-store 404 when absent'} on all hosts`, async () => {
        const apex = (url: string) => worker.fetch(new Request(url), {
          ASSETS: { fetch: async () => {
            const res = present ? new Response(bytes) : html();
            res.headers.set('cache-control', 'public, max-age=3600');
            return res;
          } },
        });
        const url = `https://ripwildcard.com${path}`;
        const fetchApex = vi.fn(apex);
        vi.stubGlobal('fetch', fetchApex);
        try {
          for (const prefix of ['', 'app.', 'www.']) {
            const res = prefix ? await redirect.fetch(new Request(`https://${prefix}ripwildcard.com${path}`)) : await apex(url);
            expect(res.status).toBe(present ? 200 : 404);
            expect(res.headers.get('content-type')).toBe(present ? type : 'text/plain');
            if (present) expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes);
            else expect(res.headers.get('cache-control')).toBe('no-store');
          }
          expect(fetchApex.mock.calls.map(([asked]) => asked)).toEqual([url, url]);
        } finally {
          vi.unstubAllGlobals();
        }
      });
    }
  }
});

describe('the state "Before you rip" starts on', () => {
  const visit = (cf?: object) => Object.assign(new Request('https://ripwildcard.com/packs/minis'), { cf });
  it('is the one Cloudflare puts the visit in, for the US only', () => {
    expect(stateOf(visit({ country: 'US', regionCode: 'NC' }))).toBe('NC');
    expect(stateOf(visit({ country: 'CA', regionCode: 'ON' }))).toBeNull();
    expect(stateOf(visit({ country: 'US' }))).toBeNull();
    expect(stateOf(visit())).toBeNull();
  });
  it('outside the US, the page is told so before anyone signs up', () => {
    expect(abroad(visit({ country: 'GB', regionCode: 'ENG' }))).toBe(true);
    expect(abroad(visit({ country: 'CA', regionCode: 'ON' }))).toBe(true);
    expect(abroad(visit({ country: 'US', regionCode: 'NC' }))).toBe(false);
    // Unknown, or Tor: say nothing rather than guess.
    for (const cf of [undefined, {}, { country: 'XX' }, { country: 'T1' }]) expect(abroad(visit(cf))).toBe(false);
  });
  it('is only ever a state the form lists', () => {
    expect(likelyState({ dataset: { state: 'NC' } })).toBe('NC');
    expect(likelyState({ dataset: { state: 'ZZ' } })).toBeNull();
    expect(likelyState({ dataset: {} })).toBeNull();
  });
});

describe('an address the app doesn’t have', () => {
  const get = (path: string) => worker.fetch(new Request(`https://ripwildcard.com${path}`), env);
  it('is a 404 with the app’s page in it; every route of the app is not', async () => {
    for (const path of ['/nope', '/packs/minis/extra', '/collection/x', '/wallet/nope', '/u/', '/sitemap.xml', '/og/gone.0000000000.jpg']) {
      const res = await get(path);
      expect([path, res.status]).toEqual([path, 404]);
      expect(await res.text()).toContain('<title>');
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    const app = readFileSync(join(__dirname, '../src/app/App.tsx'), 'utf8');
    const written = [...app.matchAll(/\bpath\s*=\s*\{?\s*["'`]([^"'`]+)["'`]/g)].map(([, p]) => p!);
    // One this can't read (a variable) would go unchecked: write it out.
    expect(written.length).toBe(app.match(/<Route\s+(?=[^>]*\bpath\s*=)/g)!.length);
    const routes = written.filter((p) => p !== '*').map((p) => p.replace(/:\w+|\*/, 'x'));
    expect(routes.length).toBeGreaterThan(8);
    for (const path of [...routes, '/profile', '/auth/google/callback', '/packs/minis/']) expect([path, (await get(path)).status]).toEqual([path, 200]);
  });
  it('says so to HEAD and to "changed since?" too, and a file still answers "not modified"', async () => {
    const site = {
      ASSETS: {
        fetch: async (r: Request) => {
          const file = new URL(r.url).pathname === '/icon.png';
          if (r.headers.get('if-none-match')) return new Response(null, { status: 304, headers: { etag: '"a"' } });
          const res = file ? new Response('png', { headers: { 'content-type': 'image/png' } }) : html();
          res.headers.set('etag', '"a"');
          return r.method === 'HEAD' ? new Response(null, res) : res;
        },
      },
    };
    const ask = (path: string, init: RequestInit) => worker.fetch(new Request(`https://ripwildcard.com${path}`, init), site);
    const since = { 'if-none-match': '"a"' };
    for (const init of [{ method: 'HEAD' }, { headers: since }, { method: 'HEAD', headers: since }]) {
      const res = await ask('/nope', init);
      expect([init, res.status, res.headers.get('etag')]).toEqual([init, 404, null]);
      expect((await ask('/terms', init)).status).toBe('headers' in init ? 304 : 200);
      expect((await ask('/icon.png', init)).status).toBe('headers' in init ? 304 : 200);
    }
    expect((await ask('/packs', { method: 'HEAD' })).status).toBe(200);
  });
  it('a pack link with escapes is left alone (the asset server would send it straight back)', async () => {
    for (const path of ['/packs/caf%C3%A9', '/packs/Caf%c3%a9']) expect((await get(path)).status).toBe(200);
  });
  it('a pack link typed with capitals goes to the pack, creator and all', async () => {
    const res = await get('/packs/Daily-Wear?c=Maya');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://ripwildcard.com/packs/daily-wear?c=Maya');
  });
});

describe('scripts and stylesheets', () => {
  const asked: string[] = [];
  const files: Record<string, string> = { '/assets/app-1.js': 'plain', '/assets/app-1.js.br': 'small', '/assets/old-1.css': 'plain' };
  const site = {
    ASSETS: {
      fetch: async (r: Request) => {
        const path = new URL(r.url).pathname;
        asked.push(path);
        return files[path] === undefined ? html() : new Response(files[path], { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable', 'content-security-policy': "default-src 'self'" } });
      },
    },
  };
  const ask = (path: string, encodings: string, init: RequestInit = {}) => worker.fetch(Object.assign(new Request(`https://ripwildcard.com${path}`, init), { cf: { clientAcceptEncoding: encodings } }), site);

  it('go out as their well-compressed copy, said to be what they are, with the same headers', async () => {
    const res = await ask('/assets/app-1.js', 'gzip, deflate, br, zstd');
    expect(await res.text()).toBe('small');
    expect(res.headers.get('content-encoding')).toBe('br');
    expect(res.headers.get('content-type')).toMatch(/^text\/javascript/);
    expect(res.headers.get('vary')).toMatch(/accept-encoding/i);
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'self'");
  });
  it('go out as they are to a browser that reads no Brotli, for part of one, or with no such copy', async () => {
    for (const encodings of ['gzip', '', 'gzip, br;q=0']) expect(await (await ask('/assets/app-1.js', encodings)).text()).toBe('plain');
    expect(await (await ask('/assets/app-1.js', 'br', { headers: { range: 'bytes=0-1' } })).text()).toBe('plain');
    const old = await ask('/assets/old-1.css', 'br');
    expect(await old.text()).toBe('plain');
    expect(old.headers.get('content-encoding')).toBeNull();
  });
  it('that are gone are still a 404 nobody keeps', async () => {
    const res = await ask('/assets/gone-1.js', 'br');
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('a page asked for again', () => {
  // Cloudflare's own drops the file's tag as it rewrites; so does this one.
  class Rewriter {
    on() {
      return this;
    }
    transform(res: Response) {
      const headers = new Headers(res.headers);
      headers.delete('etag');
      return new Response(res.body, { status: res.status, headers });
    }
  }
  const get = async (path: string, { file = 'W/"v1"', asked = null as string | null, cf = { country: 'US', regionCode: 'NC' } as object } = {}) => {
    vi.stubGlobal('HTMLRewriter', Rewriter);
    try {
      const site = { ASSETS: { fetch: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html', etag: file, 'content-security-policy': "default-src 'self'" } }) } };
      return await worker.fetch(Object.assign(new Request(`https://ripwildcard.com${path}`, asked ? { headers: { 'if-none-match': asked } } : {}), { cf }), site);
    } finally {
      vi.unstubAllGlobals();
    }
  };
  it('is not sent again while it is the same, and is as soon as anything in it changes', async () => {
    const first = await get('/packs');
    const tag = first.headers.get('etag')!;
    expect(first.status).toBe(200);
    expect(tag).toMatch(/^W\/"[0-9a-f]{24}"$/);
    const again = await get('/packs', { asked: `"other", ${tag}` });
    expect(again.status).toBe(304);
    expect(again.headers.get('etag')).toBe(tag);
    expect(again.headers.get('content-security-policy')).toBe("default-src 'self'");
    expect(await again.text()).toBe('');
    expect((await get('/packs', { asked: tag.slice(2) })).status).toBe(304);
    // A new build, another state, abroad, another page.
    expect((await get('/packs', { asked: tag, file: 'W/"v2"' })).status).toBe(200);
    expect((await get('/packs', { asked: tag, cf: { country: 'US', regionCode: 'CA' } })).status).toBe(200);
    expect((await get('/packs', { asked: tag, cf: { country: 'GB' } })).status).toBe(200);
    expect((await get('/packs/minis', { asked: tag })).status).toBe(200);
  });
});
