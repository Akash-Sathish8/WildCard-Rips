/** Small pieces the wallet and shipping screens share: SwiftUI's `.alert` and opening a link in a new tab. */
import { useRef } from 'react';
import { Alert as SystemAlert } from '../profile/DeleteAccount';
import './wallet.css';

/** `.alert(title, message) { Button("OK") }`: the app's one alert (profile/DeleteAccount), with one OK. */
export function Alert({ title, message, onDismiss }: { title: string; message: string | null; onDismiss: () => void }) {
  // The message stays while the alert fades out.
  const last = useRef(message);
  if (message !== null) last.current = message;
  return (
    <SystemAlert open={message !== null} title={title} message={last.current ?? ''} onEscape={onDismiss}>
      <button type="button" className="alert-button bold" onClick={onDismiss}>
        OK
      </button>
    </SystemAlert>
  );
}

/**
 * A page outside the app (a verification link, the manual-payouts email) opens in a new tab.
 * When the browser blocks the tab (it was opened after an await), go there in this one instead.
 */
export function openHosted(url: string): void {
  const tab = window.open(url, '_blank');
  if (tab) tab.opener = null;
  else window.location.assign(url);
}
