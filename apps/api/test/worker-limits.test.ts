import { describe, expect, it } from 'vitest';
import { limitKey, limitKindFor, refusal, routedPath } from '../deploy/src/limits';

describe('the Worker\'s per-IP limits', () => {
  it('counts a request against the limit for the route the API will run, escapes decoded', () => {
    // Fastify routes /auth/email/%73tart to /auth/email/start: it must count as a sign-in email.
    expect(limitKindFor(routedPath('/auth/email/%73tart'), 'POST')).toBe('email');
    expect(limitKindFor(routedPath('/auth/password/reset/%73tart'), 'POST')).toBe('email');
    expect(limitKindFor(routedPath('/%70acks'), 'GET')).toBe('catalog');
    expect(limitKindFor(routedPath('/auth/email/start'), 'POST')).toBe('email');
    expect(limitKindFor(routedPath('/wallet'), 'GET')).toBe('general');
    expect(limitKindFor(routedPath('/webhooks/whop'), 'POST')).toBeNull();
    expect(limitKindFor(routedPath('/wallet'), 'OPTIONS')).toBeNull();
  });

  it('tells a refused sign-in when to try again and what else works', () => {
    expect(refusal('email')).toEqual({
      message: 'Too many sign-ins from this network. Try again in a minute, or try Apple or Google.',
      retryAfterSeconds: 60,
      details: { retryAfterSeconds: 60, instead: 'social' },
    });
    // Worth trying: they count against another limit.
    for (const path of ['/auth/apple', '/auth/google', '/auth/email/verify']) expect(limitKindFor(path, 'POST')).toBe('general');
    expect(refusal('catalog').message).toBe('Too many requests. Try again in a moment.');
  });

  it('counts an IPv6 /64 as one network, like the API', () => {
    const key = (ip?: string) => limitKey(new Headers(ip ? { 'cf-connecting-ip': ip } : {}));
    expect(key('2001:db8:1:2::1')).toBe('2001:db8:1:2::/64');
    expect(key('2001:db8:1:2:ffff:1:2:3')).toBe(key('2001:db8:1:2::1'));
    expect(key('2001:db8:1:3::1')).not.toBe(key('2001:db8:1:2::1'));
    expect(key('203.0.113.7')).toBe('203.0.113.7');
    expect(key()).toBeNull();
  });

  it('keeps a malformed path as it came (the API answers it 400 or 404)', () => {
    expect(routedPath('/auth/%E0%A4%A')).toBe('/auth/%E0%A4%A');
    expect(limitKindFor(routedPath('/auth/%E0%A4%A'), 'POST')).toBe('general');
  });
});
