/**
 * "Continue with Apple": Apple's white button (Human Interface Guidelines, for dark backgrounds),
 * as on iOS. Apple's JS loads when the button appears; the click opens Apple's popup.
 */
import { useEffect, useRef, useState } from 'react';
import {
  APPLE_FAILED,
  APPLE_POPUP_BLOCKED,
  APPLE_SERVICES_ID,
  appleOutcome,
  appleRedirectUri,
  loadAppleJs,
  prepareApple,
  type PreparedApple,
} from './apple';

export interface AppleCredential {
  identityToken: string;
  rawNonce: string;
  authorizationCode: string;
  redirectUri: string;
  firstName?: string;
  lastName?: string;
}

function AppleLogo() {
  return (
    <svg width="16" height="19" viewBox="0 0 814 1000" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M788 341c-6 4-108 62-108 190 0 149 131 201 135 202-1 3-21 72-69 142-43 62-88 123-156 123s-86-40-164-40c-77 0-104 41-167 41s-106-57-156-128C45 789 0 664 0 545 0 356 123 255 244 255c64 0 118 42 158 42 38 0 98-45 171-45 28 0 128 3 194 89zM561 165c30-36 52-86 52-136 0-7-1-14-2-19-49 2-108 33-143 74-28 32-54 82-54 133 0 8 1 15 2 18 3 1 9 1 14 1 45 0 101-30 131-71z"
      />
    </svg>
  );
}

export function AppleButton({
  label,
  loading,
  disabled,
  onCredential,
  onError,
}: {
  /** What it does here: "Sign up with Apple", "Sign in with Apple". */
  label: string;
  loading: boolean;
  disabled: boolean;
  onCredential: (c: AppleCredential) => void;
  onError: (message: string) => void;
}) {
  const [waiting, setWaiting] = useState(false);
  const [ready, setReady] = useState(false);
  const prepared = useRef<PreparedApple | null>(null);

  useEffect(() => {
    if (!APPLE_SERVICES_ID) return;
    let live = true;
    Promise.all([loadAppleJs(), prepareApple()])
      .then(([, p]) => {
        if (!live) return;
        prepared.current = p;
        setReady(true);
      })
      .catch(() => {
        // Apple's script didn't load (offline, blocker): the click says so.
        if (live) setReady(true);
      });
    return () => {
      live = false;
    };
  }, []);

  const start = () => {
    if (!APPLE_SERVICES_ID || waiting || loading || disabled) return;
    const p = prepared.current;
    const AppleID = window.AppleID;
    if (!p || !AppleID) {
      onError(APPLE_FAILED);
      return;
    }
    // One nonce per attempt: the next click gets a fresh one.
    prepared.current = null;
    void prepareApple().then((next) => (prepared.current = next));

    const redirectUri = appleRedirectUri(location.origin);
    AppleID.auth.init({ clientId: APPLE_SERVICES_ID, scope: 'name email', redirectURI: redirectUri, state: p.state, nonce: p.nonceHash, usePopup: true });
    setWaiting(true);
    // Called synchronously in the click so the popup counts as user-initiated.
    AppleID.auth
      .signIn()
      .then(
        (value) => appleOutcome({ ok: true, value }, p.state),
        (error: unknown) => appleOutcome({ ok: false, error }, p.state),
      )
      .then((outcome) => {
        setWaiting(false);
        if (outcome.kind === 'token') {
          const { identityToken, authorizationCode, firstName, lastName } = outcome;
          onCredential({ identityToken, rawNonce: p.rawNonce, authorizationCode, redirectUri, firstName, lastName });
        } else if (outcome.kind === 'blocked') onError(APPLE_POPUP_BLOCKED);
        else if (outcome.kind === 'failed') onError(APPLE_FAILED);
      });
  };

  if (!APPLE_SERVICES_ID) return null;
  return (
    <button
      type="button"
      className="btn btn-apple"
      disabled={disabled || loading || waiting || !ready}
      aria-busy={loading || waiting || undefined}
      onClick={start}
    >
      <span className="apple-btn-label">
        <AppleLogo />
        {label}
      </span>
      {(loading || waiting) && <span className="spinner" role="status" aria-label="Loading" />}
    </button>
  );
}
