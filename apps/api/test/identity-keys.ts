import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, createLocalJWKSet, createRemoteJWKSet, customFetch, exportJWK, generateKeyPair, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { jwtIdentityVerifier, type AppleClient, type AppleTokenClient, type IdentityVerifier } from '../src/identity';

export const APPLE_AUD = 'dev.akash.Rip';
export const APPLE_WEB_AUD = 'com.ripwildcard.web';
export const GOOGLE_AUD = 'test-client.apps.googleusercontent.com';
export const GOOGLE_WEB_AUD = 'test-web-client.apps.googleusercontent.com';

/** A local key set standing in for Apple's and Google's, so the real verifier runs in tests. */
export async function testIdentity(opts: { google?: boolean } = {}) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256' };
  const local = createLocalJWKSet({ keys: [jwk] });
  /** Set to answer for Apple's and Google's key addresses, read the way production reads them. */
  let answer: (() => Promise<Response>) | null = null;
  const keys: JWTVerifyGetKey = (header, jws) =>
    answer ? createRemoteJWKSet(new URL('https://keys.test/'), { [customFetch]: answer })(header, jws) : local(header, jws);
  const verifier: IdentityVerifier = jwtIdentityVerifier({
    appleAudiences: [APPLE_AUD, APPLE_WEB_AUD],
    googleAudiences: opts.google === false ? [] : [GOOGLE_AUD, GOOGLE_WEB_AUD],
    appleKeys: keys,
    googleKeys: keys,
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
    answerKeysWith(next: typeof answer) {
      answer = next;
    },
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
      if (code === 'bad-code') throw new Error('invalid_grant');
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
