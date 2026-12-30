import { createHash, timingSafeEqual } from 'node:crypto';
import { SignJWT, createRemoteJWKSet, customFetch, errors, importJWK, importPKCS8, jwtVerify, type JWK, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { DomainError } from '@rip/core';

/** A Sign in with Apple / Google account, after its ID token has been checked. */
export interface VerifiedIdentity {
  provider: 'apple' | 'google';
  /** The provider's stable user id (`sub`). */
  subject: string;
  /** Lower-cased email, or null if the provider did not share one. */
  email: string | null;
  emailVerified: boolean;
  /**
   * True when the provider is the authority for this address, so it may link to an
   * existing account with the same email. Apple is for its own addresses (iCloud, Hide My
   * Email); Google for gmail.com and Workspace (`hd`) addresses. For any other domain their
   * "verified" reflects a one-time check when the Apple ID or Google account was made, not
   * current control of the inbox: whoever had a recycled or lapsed address then could
   * otherwise open the account its owner made with it later.
   */
  emailAuthoritative: boolean;
  givenName: string | null;
  familyName: string | null;
  /**
   * Apple only: the client the token was issued to (`aud`), the iOS bundle id or the web's
   * Services ID. Apple's token endpoints need the same client id for that sign-in's code.
   */
  clientId?: string;
  /**
   * The one ID token this identity was read from. A token signs in once: the sign-in records
   * `tokenHash` and refuses a token it has seen, so a captured token can't be sent again.
   */
  assertion: IdentityAssertion;
}

export interface IdentityAssertion {
  /** sha256 (hex) of the token's signed part, the same however its signature is encoded. */
  tokenHash: string;
  /** The token's own expiry (`exp`). No verifier accepts it after this, so the record can go then. */
  expiresAt: Date;
}

/** What Apple tells our server about a Sign in with Apple account, outside of any sign-in. */
export interface AppleAccountEvent {
  /** `consent-revoked`: the user stopped using Apple ID with the app. `account-delete`: the Apple ID is gone. */
  type: 'consent-revoked' | 'account-delete' | 'email-disabled' | 'email-enabled';
  subject: string;
}

export interface IdentityVerifier {
  /** Checks the signed payload of an Apple server-to-server notification. Null for event types we don't know. */
  verifyAppleNotification(payload: string): Promise<AppleAccountEvent | null>;
  /** `rawNonce` is the value the app generated; Apple's token carries its sha256 (hex). */
  verifyApple(identityToken: string, rawNonce: string): Promise<VerifiedIdentity>;
  /** `rawNonce` as for Apple: the app gave Google its sha256 (hex), which the token echoes. */
  verifyGoogle(idToken: string, rawNonce: string): Promise<VerifiedIdentity>;
}

const APPLE_ISSUER = 'https://appleid.apple.com';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export interface JwtIdentityOptions {
  /** Apple `aud`: the app's bundle id, then the web's Services ID if there is one. */
  appleAudiences: readonly string[];
  /** Google `aud`: the OAuth client ids of the apps (iOS, web). Empty turns Google sign-in off. */
  googleAudiences: readonly string[];
  /** Overridable for tests; default to the providers' published key sets. */
  appleKeys?: JWTVerifyGetKey;
  googleKeys?: JWTVerifyGetKey;
}

const rejected = () => new DomainError('UNAUTHENTICATED', 'Couldn’t verify that sign-in. Try again.');

/** `true`, `"true"` and the like: Apple sends booleans as strings. */
function truthy(v: unknown): boolean {
  return v === true || v === 'true';
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Apple's or Google's signing keys couldn't be read, so no token can be checked: the API answers 503 and tells ops. */
export class SigninUnavailable extends Error {
  readonly code = 'SIGNIN_UNAVAILABLE';
  constructor(
    readonly provider: 'Apple' | 'Google',
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

/** The key set was read and has no key for this token: the token's fault, and anyone can send one. */
const isTokensFault = (err: unknown) =>
  err instanceof errors.JWKSNoMatchingKey || err instanceof errors.JWKSMultipleMatchingKeys || err instanceof errors.JOSENotSupported;

async function verify(provider: 'Apple' | 'Google', token: string, keys: JWTVerifyGetKey, issuer: string | string[], audience: string | string[]): Promise<JWTPayload> {
  const getKey: JWTVerifyGetKey = async (header, jws) => {
    try {
      return await keys(header, jws);
    } catch (err) {
      throw isTokensFault(err) ? err : new SigninUnavailable(provider, err);
    }
  };
  try {
    const { payload } = await jwtVerify(token, getKey, { issuer, audience, clockTolerance: 30 });
    return payload;
  } catch (err) {
    if (err instanceof SigninUnavailable) throw err;
    throw rejected();
  }
}

/** What marks this token as used. A token with no expiry could never be forgotten, so it is refused. */
function assertionOf(token: string, p: JWTPayload): IdentityAssertion {
  if (typeof p.exp !== 'number' || !Number.isFinite(p.exp)) throw rejected();
  // The signature covers exactly `header.payload`; its own base64url has spare bits, so it is left out.
  const signed = token.slice(0, token.lastIndexOf('.'));
  return { tokenHash: createHash('sha256').update(signed).digest('hex'), expiresAt: new Date(p.exp * 1000) };
}

/** The token must carry the sha256 of the nonce the app made for this sign-in (replay protection). */
function checkNonce(p: JWTPayload, rawNonce: string): void {
  const expected = createHash('sha256').update(rawNonce).digest('hex');
  if (typeof p.nonce !== 'string' || !sameHex(p.nonce, expected)) throw rejected();
}

/** Addresses Apple runs: Sign in with Apple's say over these is current. */
const APPLE_DOMAINS = new Set(['privaterelay.appleid.com', 'icloud.com', 'me.com', 'mac.com']);

/** Whether this key could check a signature (Apple and Google both sign with RS256). */
async function signs(key: JWK | null): Promise<boolean> {
  if (!key || key.kty !== 'RSA' || (key.use ?? 'sig') !== 'sig' || (key.alg ?? 'RS256') !== 'RS256') return false;
  return importJWK(key, 'RS256').then(
    () => true,
    () => false,
  );
}

/**
 * A provider's published keys. An answer with no key that can check a signature is an outage, not a
 * key set: it is refused before it is kept, or every sign-in would read as the player's fault until it aged out.
 */
export function publishedKeys(url: string, doFetch: typeof fetch = fetch): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(url), {
    [customFetch]: async (href, init) => {
      const res = await doFetch(href, init);
      if (res.status !== 200) return res;
      const set = (await res.clone().json()) as { keys?: unknown } | null;
      const usable = Array.isArray(set?.keys) ? await Promise.all((set.keys as (JWK | null)[]).map(signs)) : [];
      if (!usable.includes(true)) throw new Error('the answer has no usable signing key');
      return res;
    },
  });
}

/** Checks ID tokens against Apple's and Google's signing keys. */
export function jwtIdentityVerifier(opts: JwtIdentityOptions): IdentityVerifier {
  const appleKeys = opts.appleKeys ?? publishedKeys('https://appleid.apple.com/auth/keys');
  const googleKeys = opts.googleKeys ?? publishedKeys('https://www.googleapis.com/oauth2/v3/certs');

  return {
    async verifyApple(identityToken, rawNonce) {
      const p = await verify('Apple', identityToken, appleKeys, APPLE_ISSUER, [...opts.appleAudiences]);
      checkNonce(p, rawNonce);
      if (!p.sub) throw rejected();
      const aud = Array.isArray(p.aud) ? p.aud[0] : p.aud;
      const appleEmail = str(p.email)?.toLowerCase() ?? null;
      return {
        provider: 'apple',
        subject: p.sub,
        email: appleEmail,
        // Apple only issues addresses it has verified, including private relay ones.
        emailVerified: p.email_verified === undefined ? appleEmail !== null : truthy(p.email_verified),
        emailAuthoritative: appleEmail !== null && APPLE_DOMAINS.has(appleEmail.slice(appleEmail.lastIndexOf('@') + 1)),
        givenName: null,
        familyName: null,
        clientId: aud,
        assertion: assertionOf(identityToken, p),
      };
    },

    async verifyAppleNotification(payload) {
      const p = await verify('Apple', payload, appleKeys, APPLE_ISSUER, [...opts.appleAudiences]);
      let event: unknown = p.events;
      // Apple sends `events` as a JSON string.
      if (typeof event === 'string') {
        try {
          event = JSON.parse(event);
        } catch {
          throw rejected();
        }
      }
      const { type, sub } = (event ?? {}) as { type?: unknown; sub?: unknown };
      if (typeof sub !== 'string' || sub === '') throw rejected();
      const known = ['consent-revoked', 'account-delete', 'email-disabled', 'email-enabled'] as const;
      const match = known.find((k) => k === type);
      return match ? { type: match, subject: sub } : null;
    },

    async verifyGoogle(idToken, rawNonce) {
      if (opts.googleAudiences.length === 0) throw new DomainError('INVALID_STATE', 'Google sign-in isn’t set up.');
      const p = await verify('Google', idToken, googleKeys, GOOGLE_ISSUERS, [...opts.googleAudiences]);
      checkNonce(p, rawNonce);
      if (!p.sub) throw rejected();
      const email = str(p.email)?.toLowerCase() ?? null;
      return {
        provider: 'google',
        subject: p.sub,
        email,
        emailVerified: truthy(p.email_verified),
        emailAuthoritative: (email?.endsWith('@gmail.com') ?? false) || str(p.hd) !== null,
        givenName: str(p.given_name),
        familyName: str(p.family_name),
        assertion: assertionOf(idToken, p),
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Apple tokens: needed only so access can be revoked when an account is deleted
// (App Store Review Guideline 5.1.1(v)).
// ---------------------------------------------------------------------------

/**
 * Which Apple client a code or refresh token belongs to. Omitted: the iOS app (`clientId` of the
 * options). The web's Services ID also needs the redirect URI its sign-in was started with.
 */
export interface AppleClient {
  clientId: string;
  redirectUri?: string;
}

export interface AppleTokenClient {
  /** Trade a sign-in's one-time authorization code for a refresh token. */
  exchangeCode(authorizationCode: string, client?: AppleClient): Promise<string>;
  /** Invalidate a refresh token: the app disappears from the user's Sign in with Apple list. */
  revoke(refreshToken: string, clientId?: string): Promise<void>;
}

/** The OAuth errors Apple names, kept as they are; anything else it says could carry a player's details. */
const APPLE_REFUSALS = ['invalid_client', 'invalid_grant', 'invalid_request', 'invalid_scope', 'unauthorized_client', 'unsupported_grant_type'] as const;

/** Why Apple's token endpoints didn't do what we asked, in our own fixed words: safe to log and to email. */
export class AppleTokenError extends Error {
  constructor(readonly reason: (typeof APPLE_REFUSALS)[number] | 'bad_key' | 'no_answer' | 'server_error' | 'refused' | 'no_token') {
    super(`Apple token call failed: ${reason}`);
  }
}

export interface AppleTokenOptions {
  /** The app's bundle id: the default client. */
  clientId: string;
  teamId: string;
  /** Id of the Sign in with Apple key (.p8) from the developer account. */
  keyId: string;
  /** The .p8 file's contents (PKCS#8 PEM). Literal `\n` sequences are accepted, for single-line env vars. */
  privateKey: string;
  fetch?: typeof fetch;
  now?: () => Date;
}

const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
const APPLE_REVOKE_URL = 'https://appleid.apple.com/auth/revoke';

export function appleTokenClient(opts: AppleTokenOptions): AppleTokenClient {
  const doFetch = opts.fetch ?? fetch;
  const key = importPKCS8(opts.privateKey.replace(/\\n/g, '\n').trim(), 'ES256');
  // Reported by each call that needs it (bad_key), not as an unhandled rejection.
  key.catch(() => undefined);

  /** Apple's "client secret" is a short-lived JWT signed with the team's key. */
  async function clientSecret(clientId: string): Promise<string> {
    const iat = Math.floor((opts.now?.() ?? new Date()).getTime() / 1000);
    return new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: opts.keyId })
      .setIssuer(opts.teamId)
      .setSubject(clientId)
      .setAudience(APPLE_ISSUER)
      .setIssuedAt(iat)
      .setExpirationTime(iat + 300)
      .sign(await key);
  }

  async function post(url: string, clientId: string, fields: Record<string, string>): Promise<Response> {
    const secret = await clientSecret(clientId).catch(() => {
      throw new AppleTokenError('bad_key');
    });
    const body = new URLSearchParams({ client_id: clientId, client_secret: secret, ...fields });
    // Apple's token endpoint can hang; a sign-in waits at most 10 s for it.
    return doFetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(10_000) }).catch(() => {
      throw new AppleTokenError('no_answer');
    });
  }

  return {
    async exchangeCode(authorizationCode, client) {
      const fields: Record<string, string> = { grant_type: 'authorization_code', code: authorizationCode };
      if (client?.redirectUri) fields.redirect_uri = client.redirectUri;
      const res = await post(APPLE_TOKEN_URL, client?.clientId ?? opts.clientId, fields);
      const json = (await res.json().catch(() => null)) as { refresh_token?: unknown; error?: unknown } | null;
      if (!res.ok) throw new AppleTokenError(APPLE_REFUSALS.find((r) => r === json?.error) ?? (res.status >= 500 ? 'server_error' : 'refused'));
      if (typeof json?.refresh_token !== 'string' || !json.refresh_token) throw new AppleTokenError('no_token');
      return json.refresh_token;
    },
    async revoke(refreshToken, clientId) {
      const res = await post(APPLE_REVOKE_URL, clientId ?? opts.clientId, { token: refreshToken, token_type_hint: 'refresh_token' });
      if (!res.ok) throw new Error(`Apple token revocation failed: ${res.status}`);
    },
  };
}
