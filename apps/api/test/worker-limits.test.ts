import { describe, expect, it } from 'vitest';
import { limitKindFor, routedPath } from '../deploy/src/limits';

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

  it('keeps a malformed path as it came (the API answers it 400 or 404)', () => {
    expect(routedPath('/auth/%E0%A4%A')).toBe('/auth/%E0%A4%A');
    expect(limitKindFor(routedPath('/auth/%E0%A4%A'), 'POST')).toBe('general');
  });
});
