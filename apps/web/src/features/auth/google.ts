/**
 * Google sign-in on the web: the OpenID Connect implicit flow (response_type=id_token) in a
 * popup, the web counterpart of GoogleSignInFlow (SocialAuth.swift). Google echoes the sha256 of
 * a raw nonce we keep inside the ID token; the server checks it against the raw value.
 *
 * Pure helpers here (unit-tested); the button and the callback page do the window plumbing.
 * Unset `VITE_GOOGLE_CLIENT_ID` means Google isn't offered at all.
 */
import { randomNonce, sha256Hex } from './nonce';

export const GOOGLE_CLIENT_ID: string | undefined = import.meta.env.VITE_GOOGLE_CLIENT_ID || undefined;

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_CALLBACK_PATH = '/auth/google/callback';
/** The postMessage / BroadcastChannel envelope the callback page sends. */
export const GOOGLE_MESSAGE = 'rip:google-callback';
export const GOOGLE_CHANNEL = 'rip-google-sign-in';
/** What a sign-in that finished on the callback page (redirect fallback) leaves for the account step. */
export const GOOGLE_OUTCOME_KEY = 'rip.google.outcome';
const PENDING_KEY = 'rip.google.pending';
/** A started sign-in is good for this long (Google's ID tokens live an hour; nobody takes ten minutes). */
const PENDING_TTL_MS = 10 * 60 * 1000;

export const GOOGLE_FAILED = 'Google sign-in failed. Try again.';

/** A sign-in in flight: the raw nonce (only its hash goes to Google) and the anti-forgery state. */
export interface PendingGoogle {
  state: string;
  rawNonce: string;
  /** Popup, or the whole tab when the browser blocked the popup. */
  mode: 'popup' | 'redirect';
  at: number;
  /** Redirect only: the page to come back to (the pack the visitor was on), a same-origin path. */
  returnTo?: string;
}

/** What Google put in the callback URL's fragment. */
export interface GoogleCallbackParams {
  idToken: string | null;
  state: string | null;
  error: string | null;
}

export interface GoogleCallbackMessage extends GoogleCallbackParams {
  type: typeof GOOGLE_MESSAGE;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function newPending(mode: PendingGoogle['mode'], now = Date.now()): PendingGoogle {
  return { state: randomNonce(16), rawNonce: randomNonce(32), mode, at: now };
}

export function savePending(storage: Storage, pending: PendingGoogle): void {
  try {
    storage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {
    // Storage off (private mode): the popup's message still carries the state, checked in memory.
  }
}

export function readPending(storage: Storage, now = Date.now()): PendingGoogle | null {
  try {
    const raw = storage.getItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PendingGoogle>;
    if (typeof p.state !== 'string' || typeof p.rawNonce !== 'string' || typeof p.at !== 'number') return null;
    if (p.mode !== 'popup' && p.mode !== 'redirect') return null;
    if (now - p.at > PENDING_TTL_MS || now < p.at - 60_000) return null;
    return p as PendingGoogle;
  } catch {
    return null;
  }
}

export function clearPending(storage: Storage): void {
  try {
    storage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Google's authorization URL for an ID token, bound to this nonce (hashed) and state. */
export function googleAuthUrl(p: { clientId: string; origin: string; nonceHash: string; state: string }): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: `${p.origin}${GOOGLE_CALLBACK_PATH}`,
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce: p.nonceHash,
    state: p.state,
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_URL}?${q.toString()}`;
}

export async function googleAuthUrlFor(pending: PendingGoogle, clientId: string, origin: string): Promise<string> {
  return googleAuthUrl({ clientId, origin, nonceHash: await sha256Hex(pending.rawNonce), state: pending.state });
}

/** The fragment Google redirects back with: `#id_token=…&state=…` or `#error=access_denied&state=…`. */
export function parseGoogleCallback(hash: string): GoogleCallbackParams {
  const q = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  return { idToken: q.get('id_token') || null, state: q.get('state') || null, error: q.get('error') || null };
}

export type GoogleCallbackCheck =
  | { kind: 'token'; idToken: string; rawNonce: string }
  /** The user backed out at Google: not an error, nothing to say. */
  | { kind: 'cancelled' }
  | { kind: 'failed' };

/** Constant-time-ish comparison; both values are ours and public-length. */
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Match a callback to the sign-in we started: its state must be ours, and it must carry a token. */
export function checkGoogleCallback(params: GoogleCallbackParams, pending: Pick<PendingGoogle, 'state' | 'rawNonce'> | null): GoogleCallbackCheck {
  if (!pending || !params.state || !sameString(params.state, pending.state)) return { kind: 'failed' };
  if (params.error) return params.error === 'access_denied' ? { kind: 'cancelled' } : { kind: 'failed' };
  if (!params.idToken) return { kind: 'failed' };
  return { kind: 'token', idToken: params.idToken, rawNonce: pending.rawNonce };
}

/** A message from our own callback page (same origin, our envelope), or null. */
export function callbackMessage(data: unknown): GoogleCallbackMessage | null {
  if (!data || typeof data !== 'object') return null;
  const m = data as Record<string, unknown>;
  if (m.type !== GOOGLE_MESSAGE) return null;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return { type: GOOGLE_MESSAGE, idToken: str(m.idToken), state: str(m.state), error: str(m.error) };
}

/** What a redirect-mode sign-in left for the account step to show. */
export type GoogleOutcome = { kind: 'invite'; message: string } | { kind: 'error'; message: string };

export function takeOutcome(storage: Storage): GoogleOutcome | null {
  try {
    const raw = storage.getItem(GOOGLE_OUTCOME_KEY);
    if (!raw) return null;
    storage.removeItem(GOOGLE_OUTCOME_KEY);
    const o = JSON.parse(raw) as GoogleOutcome;
    return (o.kind === 'invite' || o.kind === 'error') && typeof o.message === 'string' ? o : null;
  } catch {
    return null;
  }
}

/** A redirect-mode sign-in left something for the account step (without taking it). */
export function hasOutcome(storage: Storage): boolean {
  try {
    return storage.getItem(GOOGLE_OUTCOME_KEY) != null;
  } catch {
    return false;
  }
}

/** Where a redirect-mode sign-in goes back to: the saved path when it is one of ours, else the app's root. */
export function returnPath(pending: Pick<PendingGoogle, 'returnTo'> | null): string {
  const to = pending?.returnTo;
  return typeof to === 'string' && to.startsWith('/') && !to.startsWith('//') && !to.startsWith('/auth/') ? to : '/';
}

export function leaveOutcome(storage: Storage, outcome: GoogleOutcome): void {
  try {
    storage.setItem(GOOGLE_OUTCOME_KEY, JSON.stringify(outcome));
  } catch {
    // The account step just won't say why.
  }
}
