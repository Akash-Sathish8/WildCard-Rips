import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { AppleTokenError, jwtIdentityVerifier, publishedKeys, type AppleClient, type AppleTokenClient, type IdentityVerifier } from '../src/identity';

export const APPLE_AUD = 'dev.akash.Rip';
export const APPLE_WEB_AUD = 'com.ripwildcard.web';
export const GOOGLE_AUD = 'test-client.apps.googleusercontent.com';
export const GOOGLE_WEB_AUD = 'test-web-client.apps.googleusercontent.com';

/** A local key set standing in for Apple's and Google's, so the real verifier runs in tests. */
export async function testIdentity(opts: { google?: boolean } = {}) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256' };
  const local = createLocalJWKSet({ keys: [jwk] });
  /** Set to answer for Apple's and Google's key addresses, read (and kept) the way production does. */
  let answer: (() => Promise<Response>) | null = null;
  let asked = 0;
  const read = (provider: 'Apple' | 'Google') => publishedKeys(provider, 'https://keys.test/', () => (asked++, answer!()));
  let published = { Apple: read('Apple'), Google: read('Google') };
  const keysOf =
    (provider: 'Apple' | 'Google'): JWTVerifyGetKey =>
    (header, jws) =>
      (answer ? published[provider] : local)(header, jws);
  const verifier: IdentityVerifier = jwtIdentityVerifier({
    appleAudiences: [APPLE_AUD, APPLE_WEB_AUD],
    googleAudiences: opts.google === false ? [] : [GOOGLE_AUD, GOOGLE_WEB_AUD],
    appleKeys: keysOf('Apple'),
    googleKeys: keysOf('Google'),
  });

  async function sign(claims: JWTPayload, { iss, aud, expiresIn = '10m' }: { iss: string; aud: string; expiresIn?: string | number }) {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(iss)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(privateKey);
  }

  return {
    verifier,
    keySet: { keys: [jwk] },
    /** Null: the local key set again. After null, the next answer starts with nothing kept. */
    answerKeysWith(next: typeof answer) {
      if (!answer) published = { Apple: read('Apple'), Google: read('Google') };
      answer = next;
    },
    timesAsked: () => asked,
    /** An Apple identity token plus the raw nonce the app would send alongside it. */
    async apple(claims: JWTPayload, overrides: { aud?: string; nonceFor?: string; expiresIn?: string | number } = {}) {
      const rawNonce = randomBytes(16).toString('hex');
      const nonce = createHash('sha256').update(overrides.nonceFor ?? rawNonce).digest('hex');
      const identityToken = await sign({ nonce, ...claims }, { iss: 'https://appleid.apple.com', aud: overrides.aud ?? APPLE_AUD, expiresIn: overrides.expiresIn });
      return { identityToken, rawNonce };
    },
    /** The signed body of an Apple server-to-server notification. */
    async appleNotification(event: { type: string; sub: string }, overrides: { aud?: string } = {}) {
      const events = JSON.stringify({ ...event, event_time: Date.now() });
      return { payload: await sign({ events }, { iss: 'https://appleid.apple.com', aud: overrides.aud ?? APPLE_AUD }) };
    },
    /** A Google ID token plus the raw nonce, as the `/auth/google` body. */
    async google(claims: JWTPayload, overrides: { aud?: string; nonceFor?: string } = {}) {
      const rawNonce = randomBytes(16).toString('hex');
      const nonce = createHash('sha256').update(overrides.nonceFor ?? rawNonce).digest('hex');
      const idToken = await sign({ nonce, ...claims }, { iss: 'https://accounts.google.com', aud: overrides.aud ?? GOOGLE_AUD });
      return { idToken, rawNonce };
    },
  };
}

/** Stands in for Apple's token endpoints and records what was asked of it. */
export function fakeAppleTokens() {
  const calls = {
    exchanged: [] as string[],
    revoked: [] as string[],
    /** Per call, the client asked for (undefined = the iOS app's default). */
    exchangeClients: [] as (AppleClient | undefined)[],
    revokeClients: [] as (string | undefined)[],
  };
  const client: AppleTokenClient = {
    async exchangeCode(code, appleClient) {
      if (code === 'bad-code') throw new AppleTokenError('invalid_grant');
      if (code === 'bad-client') throw new AppleTokenError('invalid_client');
      // Whatever a client throws, an Error or not.
      if (code === 'says-too-much') throw new Error('refused for someone@example.com');
      if (code === 'not-an-error') return Promise.reject(undefined);
      calls.exchanged.push(code);
      calls.exchangeClients.push(appleClient);
      return `refresh-for-${code}`;
    },
    async revoke(refreshToken, clientId) {
      if (refreshToken === 'refresh-for-unrevokable') throw new Error('Apple token revocation failed: 400');
      calls.revoked.push(refreshToken);
      calls.revokeClients.push(clientId);
    },
  };
  return { client, calls };
}
