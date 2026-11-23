import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { appleOutcome, appleRedirectUri, prepareApple } from '../src/features/auth/apple';

const response = (state = 's1', user?: { name?: { firstName?: string; lastName?: string } }) => ({
  authorization: { code: 'c1', id_token: 'tok', state },
  user,
});

describe('Sign in with Apple (web)', () => {
  it('hashes the raw nonce the way the server checks it', async () => {
    const p = await prepareApple();
    expect(p.nonceHash).toBe(createHash('sha256').update(p.rawNonce).digest('hex'));
    expect(p.state).toMatch(/^[0-9a-f]{32}$/);
  });

  it('passes the token, code and first-time name through', () => {
    expect(appleOutcome({ ok: true, value: response('s1', { name: { firstName: ' Ada ', lastName: '' } }) }, 's1')).toEqual({
      kind: 'token',
      identityToken: 'tok',
      authorizationCode: 'c1',
      firstName: 'Ada',
      lastName: undefined,
    });
  });

  it('refuses a response for another sign-in', () => {
    expect(appleOutcome({ ok: true, value: response('other') }, 's1')).toEqual({ kind: 'failed' });
  });

  it('treats closing the popup as a cancel, and names a blocked popup', () => {
    expect(appleOutcome({ ok: false, error: { error: 'popup_closed_by_user' } }, 's1')).toEqual({ kind: 'cancelled' });
    expect(appleOutcome({ ok: false, error: { error: 'user_cancelled_authorize' } }, 's1')).toEqual({ kind: 'cancelled' });
    expect(appleOutcome({ ok: false, error: { error: 'popup_blocked_by_browser' } }, 's1')).toEqual({ kind: 'blocked' });
    expect(appleOutcome({ ok: false, error: new Error('x') }, 's1')).toEqual({ kind: 'failed' });
  });

  it('uses the origin root as the return URL', () => {
    expect(appleRedirectUri('https://app.ripwildcard.com')).toBe('https://app.ripwildcard.com/');
  });
});
