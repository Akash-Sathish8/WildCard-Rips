/**
 * "Continue with Google": the app's own secondary button carrying Google's G, as on iOS. A click
 * opens Google's account chooser in a popup (OpenID Connect, response_type=id_token); the popup
 * comes back to /auth/google/callback, which hands the result to this window. A blocked popup
 * falls back to sending the whole tab to Google and back.
 */
import { useEffect, useRef, useState } from 'react';
import { SecondaryButton } from '../../design/components';
import {
  GOOGLE_CHANNEL,
  GOOGLE_CLIENT_ID,
  GOOGLE_FAILED,
  callbackMessage,
  checkGoogleCallback,
  clearPending,
  googleAuthUrlFor,
  newPending,
  readPending,
  savePending,
  type PendingGoogle,
} from './google';
import googleG from './google-g.png';

const POPUP = { width: 480, height: 640 };

/** Opened from the Home Screen (iOS's own flag, or the manifest's standalone display). */
function homeScreenApp(): boolean {
  try {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

const session = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

export function GoogleButton({
  loading,
  disabled,
  onCredential,
  onError,
  onLeave,
}: {
  loading: boolean;
  disabled: boolean;
  onCredential: (idToken: string, rawNonce: string) => void;
  onError: (message: string) => void;
  /** The whole tab is about to go to Google: keep what the page would lose. */
  onLeave: () => void;
}) {
  /** A popup is open (or the tab is on its way to Google). */
  const [waiting, setWaiting] = useState(false);
  const pending = useRef<PendingGoogle | null>(null);
  const popup = useRef<Window | null>(null);
  const watch = useRef(0);
  const handlers = useRef({ onCredential, onError });
  useEffect(() => {
    handlers.current = { onCredential, onError };
  }, [onCredential, onError]);

  // The callback page answers by postMessage to its opener and, in case the browser cut the
  // popup off from this window, on a same-origin BroadcastChannel. Either way: ours only.
  useEffect(() => {
    const receive = (data: unknown) => {
      const msg = callbackMessage(data);
      if (!msg) return;
      const store = session();
      const p = pending.current ?? (store ? readPending(store) : null);
      // Another tab's sign-in, or one already handled.
      if (!p || msg.state !== p.state) return;
      pending.current = null;
      if (store) clearPending(store);
      window.clearInterval(watch.current);
      setWaiting(false);
      if (popup.current && !popup.current.closed) popup.current.close();
      popup.current = null;
      const result = checkGoogleCallback(msg, p);
      if (result.kind === 'token') handlers.current.onCredential(result.idToken, result.rawNonce);
      else if (result.kind === 'failed') handlers.current.onError(GOOGLE_FAILED);
      // Cancelled at Google: closing the chooser isn't an error.
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin) return;
      receive(e.data);
    };
    window.addEventListener('message', onMessage);
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(GOOGLE_CHANNEL) : null;
    const onChannel = (e: MessageEvent) => receive(e.data);
    channel?.addEventListener('message', onChannel);
    return () => {
      window.removeEventListener('message', onMessage);
      channel?.removeEventListener('message', onChannel);
      channel?.close();
      window.clearInterval(watch.current);
    };
  }, []);

  const start = () => {
    if (!GOOGLE_CLIENT_ID || waiting || loading || disabled) return;
    const clientId = GOOGLE_CLIENT_ID;
    const store = session();
    // Saved before the popup opens, so the popup's copy of this tab's session storage has it too.
    const p = newPending('popup');
    pending.current = p;
    if (store) savePending(store, p);

    // Opened synchronously in the click, so it counts as user-initiated; Google's URL follows
    // once the nonce is hashed (a few ms).
    const left = Math.round(window.screenX + (window.outerWidth - POPUP.width) / 2);
    const top = Math.round(window.screenY + (window.outerHeight - POPUP.height) / 2);
    // Added to the Home Screen, a popup opens in a separate browser that can't hand the sign-in
    // back (2026-12-13 audit): the app goes to Google itself instead, as when the popup is blocked.
    const win = homeScreenApp() ? null : window.open('', 'rip-google-sign-in', `popup=yes,width=${POPUP.width},height=${POPUP.height},left=${left},top=${top}`);

    if (!win) {
      // Popup blocked (or a Home Screen app): the whole tab goes to Google, and the callback page finishes the sign-in.
      const r: PendingGoogle = { ...p, mode: 'redirect', returnTo: location.pathname + location.search };
      pending.current = r;
      if (store) savePending(store, r);
      setWaiting(true);
      googleAuthUrlFor(r, clientId, location.origin)
        .then((url) => {
          onLeave();
          location.assign(url);
        })
        .catch(() => {
          setWaiting(false);
          onError(GOOGLE_FAILED);
        });
      return;
    }

    popup.current = win;
    setWaiting(true);
    googleAuthUrlFor(p, clientId, location.origin)
      .then((url) => {
        if (!win.closed) win.location.href = url;
      })
      .catch(() => {
        win.close();
        setWaiting(false);
        onError(GOOGLE_FAILED);
      });

    // Closed without an answer: stop the spinner. The sign-in stays matchable for a late answer.
    window.clearInterval(watch.current);
    watch.current = window.setInterval(() => {
      if (!popup.current || popup.current.closed) {
        window.clearInterval(watch.current);
        popup.current = null;
        setWaiting(false);
      }
    }, 500);
  };

  if (!GOOGLE_CLIENT_ID) return null;
  return (
    <SecondaryButton type="button" loading={loading || waiting} disabled={disabled} onClick={start}>
      <span className="google-btn-label">
        <img src={googleG} width={18} height={18} alt="" />
        Continue with Google
      </span>
    </SecondaryButton>
  );
}
