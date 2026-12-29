/**
 * The worker in front of the site never asks the API for anything ahead of the app (2026-12-13:
 * a Link preload of /me, sent by Safari without the session cookie and then handed to the app after
 * sign-in, signed everyone out on Safari).
 */
import { describe, expect, it } from 'vitest';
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
