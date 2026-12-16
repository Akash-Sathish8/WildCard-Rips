import { describe, expect, it } from 'vitest';
import { isSignedOutMe, signedOutMe } from '../deploy/src/signed-out';

const ORIGINS = 'https://ripwildcard.com,https://www.ripwildcard.com';
const get = (headers: Record<string, string> = {}, method = 'GET') => new Request('https://api.ripwildcard.com/me', { method, headers });

describe('GET /me with no session is answered at the edge', () => {
  it('a visitor with no cookie and no token: the edge answers, the API is never asked', () => {
    expect(isSignedOutMe(get({ origin: 'https://ripwildcard.com' }), '/me')).toBe(true);
    // Other cookies (analytics, Whop's) don't make a session.
    expect(isSignedOutMe(get({ cookie: '_ga=1; cf_clearance=x' }), '/me')).toBe(true);
  });

  it('anything that might be signed in goes to the API', () => {
    expect(isSignedOutMe(get({ cookie: '__Host-rip_session=abc' }), '/me')).toBe(false);
    expect(isSignedOutMe(get({ cookie: 'a=1; rip_session=abc' }), '/me')).toBe(false);
    expect(isSignedOutMe(get({ authorization: 'Bearer abcdefghijklmnopqrstuvwxyz' }), '/me')).toBe(false);
    expect(isSignedOutMe(get({}, 'DELETE'), '/me')).toBe(false);
    expect(isSignedOutMe(get(), '/me/deletion')).toBe(false);
    expect(isSignedOutMe(get(), '/packs')).toBe(false);
  });

  it("is the API's own 401: same body, never cached, CORS only for our web origins", async () => {
    const res = signedOutMe(get({ origin: 'https://ripwildcard.com' }), ORIGINS);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue', details: {} } });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBe('https://ripwildcard.com');
    expect(res.headers.get('access-control-allow-credentials')).toBe('true');
    expect(res.headers.get('vary')).toBe('origin');

    const elsewhere = signedOutMe(get({ origin: 'https://evil.example' }), ORIGINS);
    expect(elsewhere.headers.get('access-control-allow-origin')).toBeNull();
  });
});
