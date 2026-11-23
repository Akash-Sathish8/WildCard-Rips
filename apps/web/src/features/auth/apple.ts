/**
 * Sign in with Apple on the web, through Apple's own JS (appleid.auth.js) in popup mode: the web
 * counterpart of SignInWithAppleButton (AccountStep.swift). Apple puts the nonce we pass inside
 * the identity token, so we pass the sha256 (hex) of a raw value we keep and the server checks
 * it, exactly as on iOS.
 *
 * Unset `VITE_APPLE_SERVICES_ID` (the Services ID from the Apple developer account) hides the button.
 */
import { randomNonce, sha256Hex } from './nonce';

export const APPLE_SERVICES_ID: string | undefined = import.meta.env.VITE_APPLE_SERVICES_ID || undefined;
export const APPLE_JS_URL = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';
export const APPLE_FAILED = 'Apple sign-in failed. Try again.';
export const APPLE_POPUP_BLOCKED = 'Allow pop-ups for this site to sign in with Apple.';

/** Registered as a Return URL on the Services ID. The popup never lands there; Apple only checks it. */
export const appleRedirectUri = (origin: string) => `${origin}/`;

/** What the popup hands back. `user` comes only the first time someone signs in to the app. */
export interface AppleSignInResponse {
  authorization: { code: string; id_token: string; state?: string };
  user?: { email?: string; name?: { firstName?: string; lastName?: string } };
}

interface AppleIDGlobal {
  auth: {
    init(config: { clientId: string; scope: string; redirectURI: string; state?: string; nonce?: string; usePopup: boolean }): void;
    signIn(): Promise<AppleSignInResponse>;
  };
}

declare global {
  interface Window {
    AppleID?: AppleIDGlobal;
  }
}

/** A sign-in ready to start inside a click: the hash is computed ahead (async) so the popup opens synchronously. */
export interface PreparedApple {
  rawNonce: string;
  nonceHash: string;
  state: string;
}

export async function prepareApple(): Promise<PreparedApple> {
  const rawNonce = randomNonce(32);
  return { rawNonce, nonceHash: await sha256Hex(rawNonce), state: randomNonce(16) };
}

let loading: Promise<AppleIDGlobal> | null = null;

export function loadAppleJs(): Promise<AppleIDGlobal> {
  if (window.AppleID) return Promise.resolve(window.AppleID);
  loading ??= new Promise<AppleIDGlobal>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = APPLE_JS_URL;
    script.async = true;
    script.onload = () => (window.AppleID ? resolve(window.AppleID) : reject(new Error('AppleID missing')));
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('Could not load Sign in with Apple'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export type AppleOutcome =
  | { kind: 'token'; identityToken: string; authorizationCode: string; firstName?: string; lastName?: string }
  /** Closed the popup or tapped Cancel: not an error. */
  | { kind: 'cancelled' }
  | { kind: 'blocked' }
  | { kind: 'failed' };

/** Turn what AppleID.auth.signIn resolved or threw into an outcome, checking the state is ours. */
export function appleOutcome(result: { ok: true; value: AppleSignInResponse } | { ok: false; error: unknown }, state: string): AppleOutcome {
  if (!result.ok) {
    const code = (result.error as { error?: unknown } | null)?.error;
    if (code === 'popup_closed_by_user' || code === 'user_cancelled_authorize') return { kind: 'cancelled' };
    if (code === 'popup_blocked_by_browser') return { kind: 'blocked' };
    return { kind: 'failed' };
  }
  const a = result.value?.authorization;
  if (!a?.id_token || !a.code || (a.state !== undefined && a.state !== state)) return { kind: 'failed' };
  const name = result.value.user?.name;
  const clean = (s?: string) => s?.trim() || undefined;
  return { kind: 'token', identityToken: a.id_token, authorizationCode: a.code, firstName: clean(name?.firstName), lastName: clean(name?.lastName) };
}
