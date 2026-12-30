/**
 * Google's OpenID Connect redirect lands here (/auth/google/callback#id_token=…&state=…).
 * Rendered by App before any session check.
 *
 * - Popup: hand the result to the window that opened it (postMessage to our own origin, and a
 *   same-origin BroadcastChannel in case the browser cut the popup off from its opener), then close.
 * - Redirect (the popup was blocked, so this tab went to Google): finish the sign-in here with the
 *   raw nonce and state saved in this tab's session storage, then go back into the app.
 * - Neither: a short note with a way back.
 */
import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../../api/client';
import {
  GOOGLE_CHANNEL,
  GOOGLE_FAILED,
  GOOGLE_MESSAGE,
  checkGoogleCallback,
  clearPending,
  leaveOutcome,
  parseGoogleCallback,
  readPending,
  returnPath,
  type GoogleCallbackMessage,
} from './google';
import { clearTypedEmail } from './codeStep';
import { clearGate, markReturning } from './gateReturn';

type View = 'working' | 'done' | 'orphan';

const session = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

export default function GoogleCallback() {
  const [view, setView] = useState<View>('working');
  const ran = useRef(false);

  useEffect(() => {
    // Once (StrictMode runs effects twice in development; the fragment is gone the second time).
    if (ran.current) return;
    ran.current = true;
    const params = parseGoogleCallback(location.hash);
    // The token never stays in the address bar or the history.
    history.replaceState(null, '', location.pathname);
    const store = session();
    const pending = store ? readPending(store) : null;

    if (pending?.mode === 'redirect') {
      if (store) clearPending(store);
      void (async () => {
        const result = checkGoogleCallback(params, pending);
        if (result.kind === 'token') {
          try {
            await api.signInWithGoogle(result.idToken, result.rawNonce);
            // The page goes on with what the sign-in was for.
            if (store) {
              markReturning(store);
              clearTypedEmail(store);
            }
          } catch (e) {
            if (store) {
              if (e instanceof ApiError && e.code === 'INVITE_REQUIRED') leaveOutcome(store, { kind: 'invite', message: e.message });
              else leaveOutcome(store, { kind: 'error', message: e instanceof Error ? e.message : GOOGLE_FAILED });
            }
          }
        } else if (result.kind === 'failed' && store) {
          leaveOutcome(store, { kind: 'error', message: GOOGLE_FAILED });
        } else if (result.kind === 'cancelled' && store) clearGate(store);
        // Back to the page sign-in started on (the pack), not the root.
        location.replace(returnPath(pending));
      })();
      return;
    }

    const message: GoogleCallbackMessage = { type: GOOGLE_MESSAGE, ...params };
    let opener: Window | null = null;
    try {
      opener = window.opener && !(window.opener as Window).closed ? (window.opener as Window) : null;
    } catch {
      opener = null;
    }
    // Always on the channel, even when this window has lost both its opener and the pending
    // sign-in: the tab that started it is still listening and checks the state itself. Without it
    // that tab's spinner just stopped (2026-12-13 audit).
    if (typeof BroadcastChannel === 'function' && (params.idToken || params.error)) {
      const channel = new BroadcastChannel(GOOGLE_CHANNEL);
      channel.postMessage(message);
      channel.close();
    }
    if (!opener && pending?.mode !== 'popup') {
      setView('orphan');
      return;
    }
    opener?.postMessage(message, location.origin);
    if (store) clearPending(store);
    window.close();
    // Still here: the browser didn't let this window close itself.
    setView('done');
  }, []);

  return (
    <main className="center-screen">
      {view === 'working' ? (
        <span className="spinner tertiary" role="status" aria-label="Signing in" />
      ) : (
        <div className="unavailable">
          <h1>{view === 'done' ? 'You can close this window' : 'Nothing to finish here'}</h1>
          <p>{view === 'done' ? 'Go back to Wildcard to carry on.' : 'This sign-in window isn’t needed any more.'}</p>
          <a className="btn btn-primary" href="/">
            <span>Back to Wildcard</span>
          </a>
        </div>
      )}
    </main>
  );
}
