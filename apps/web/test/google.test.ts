import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  GOOGLE_MESSAGE,
  callbackMessage,
  checkGoogleCallback,
  clearPending,
  googleAuthUrl,
  googleAuthUrlFor,
  newPending,
  parseGoogleCallback,
  readPending,
  savePending,
  takeOutcome,
  leaveOutcome,
} from '../src/features/auth/google';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('Google sign-in (OpenID Connect implicit flow)', () => {
  it('builds the authorization URL with the hashed nonce and our callback', async () => {
    const pending = newPending('popup');
    const url = new URL(await googleAuthUrlFor(pending, 'client-123', 'http://localhost:5181'));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const q = url.searchParams;
    expect(q.get('client_id')).toBe('client-123');
    expect(q.get('redirect_uri')).toBe('http://localhost:5181/auth/google/callback');
    expect(q.get('response_type')).toBe('id_token');
    expect(q.get('scope')).toBe('openid email profile');
    expect(q.get('prompt')).toBe('select_account');
    expect(q.get('state')).toBe(pending.state);
    // The server checks sha256(rawNonce), hex, against the token's nonce claim.
    expect(q.get('nonce')).toBe(createHash('sha256').update(pending.rawNonce).digest('hex'));
    expect(q.get('nonce')).not.toBe(pending.rawNonce);
  });

  it('makes a fresh, random state and nonce each time', () => {
    const a = newPending('popup');
    const b = newPending('popup');
    expect(a.state).toMatch(/^[0-9a-f]{32}$/);
    expect(a.rawNonce).toMatch(/^[0-9a-f]{64}$/);
    expect(a.state).not.toBe(b.state);
    expect(a.rawNonce).not.toBe(b.rawNonce);
  });

  it('encodes parameters safely', () => {
    const url = new URL(googleAuthUrl({ clientId: 'a b&c', origin: 'https://app.ripwildcard.com', nonceHash: 'n', state: 's' }));
    expect(url.searchParams.get('client_id')).toBe('a b&c');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.ripwildcard.com/auth/google/callback');
  });

  it('parses the callback fragment', () => {
    expect(parseGoogleCallback('#state=abc&id_token=eyJ.x.y&authuser=0&prompt=consent')).toEqual({ idToken: 'eyJ.x.y', state: 'abc', error: null });
    expect(parseGoogleCallback('#error=access_denied&state=abc')).toEqual({ idToken: null, state: 'abc', error: 'access_denied' });
    expect(parseGoogleCallback('id_token=t&state=s')).toEqual({ idToken: 't', state: 's', error: null });
    expect(parseGoogleCallback('')).toEqual({ idToken: null, state: null, error: null });
  });

  it('accepts only a token whose state matches the sign-in in flight', () => {
    const pending = { state: 'state-1', rawNonce: 'raw-1' };
    expect(checkGoogleCallback({ idToken: 'tok', state: 'state-1', error: null }, pending)).toEqual({ kind: 'token', idToken: 'tok', rawNonce: 'raw-1' });
    expect(checkGoogleCallback({ idToken: 'tok', state: 'state-2', error: null }, pending)).toEqual({ kind: 'failed' });
    expect(checkGoogleCallback({ idToken: 'tok', state: 'state-11', error: null }, pending)).toEqual({ kind: 'failed' });
    expect(checkGoogleCallback({ idToken: 'tok', state: null, error: null }, pending)).toEqual({ kind: 'failed' });
    expect(checkGoogleCallback({ idToken: 'tok', state: 'state-1', error: null }, null)).toEqual({ kind: 'failed' });
    expect(checkGoogleCallback({ idToken: null, state: 'state-1', error: null }, pending)).toEqual({ kind: 'failed' });
  });

  it('treats access_denied as a quiet cancel and other errors as failures', () => {
    const pending = { state: 's', rawNonce: 'r' };
    expect(checkGoogleCallback({ idToken: null, state: 's', error: 'access_denied' }, pending)).toEqual({ kind: 'cancelled' });
    expect(checkGoogleCallback({ idToken: null, state: 's', error: 'server_error' }, pending)).toEqual({ kind: 'failed' });
    // A forged cancel with the wrong state is still just a failure.
    expect(checkGoogleCallback({ idToken: null, state: 'x', error: 'access_denied' }, pending)).toEqual({ kind: 'failed' });
  });

  it('reads only its own message envelope', () => {
    expect(callbackMessage({ type: GOOGLE_MESSAGE, idToken: 't', state: 's', error: null })).toEqual({ type: GOOGLE_MESSAGE, idToken: 't', state: 's', error: null });
    expect(callbackMessage({ type: 'other', idToken: 't', state: 's' })).toBeNull();
    expect(callbackMessage('rip:google-callback')).toBeNull();
    expect(callbackMessage(null)).toBeNull();
    expect(callbackMessage({ type: GOOGLE_MESSAGE, idToken: 42, state: '', error: undefined })).toEqual({ type: GOOGLE_MESSAGE, idToken: null, state: null, error: null });
  });

  it('keeps the sign-in in flight in session storage, for ten minutes', () => {
    const store = memoryStorage();
    const p = newPending('redirect', 1_000_000);
    savePending(store, p);
    expect(readPending(store, 1_000_000 + 60_000)).toEqual(p);
    expect(readPending(store, 1_000_000 + 11 * 60_000)).toBeNull();
    clearPending(store);
    expect(readPending(store, 1_000_000)).toBeNull();
    store.setItem('rip.google.pending', '{"state":1}');
    expect(readPending(store)).toBeNull();
    store.setItem('rip.google.pending', 'not json');
    expect(readPending(store)).toBeNull();
  });

  it('hands a redirect sign-in outcome to the account step once', () => {
    const store = memoryStorage();
    leaveOutcome(store, { kind: 'invite', message: 'WildCard is invite-only for now.' });
    expect(takeOutcome(store)).toEqual({ kind: 'invite', message: 'WildCard is invite-only for now.' });
    expect(takeOutcome(store)).toBeNull();
  });
});
