/** Small pieces the wallet and shipping screens share: SwiftUI's `.alert` and opening Coinflow's hosted pages. */
import { useEffect } from 'react';
import { PrimaryButton } from '../../design/components';
import './wallet.css';

/** `.alert(title, message) { Button("OK") }` */
export function Alert({ title, message, onDismiss }: { title: string; message: string | null; onDismiss: () => void }) {
  useEffect(() => {
    if (message === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [message, onDismiss]);
  if (message === null) return null;
  return (
    <div className="ios-alert-backdrop">
      <div className="ios-alert" role="alertdialog" aria-modal="true" aria-labelledby="ios-alert-title" aria-describedby="ios-alert-message">
        <h2 id="ios-alert-title">{title}</h2>
        <p id="ios-alert-message">{message}</p>
        <PrimaryButton autoFocus onClick={onDismiss}>
          OK
        </PrimaryButton>
      </div>
    </div>
  );
}

/**
 * Coinflow's hosted pages (ID check, bank link) open in a new tab and come back to /wallet/return.
 * When the browser blocks the tab (it was opened after an await), go there in this one instead.
 */
export function openHosted(url: string): void {
  const tab = window.open(url, '_blank');
  if (tab) tab.opener = null;
  else window.location.assign(url);
}
