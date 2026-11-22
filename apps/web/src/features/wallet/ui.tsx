/** Small pieces the wallet and shipping screens share: SwiftUI's `.alert` and opening Coinflow's hosted pages. */
import { useEffect, useRef } from 'react';
import { PrimaryButton, trapTab } from '../../design/components';
import './wallet.css';

/** `.alert(title, message) { Button("OK") }` */
export function Alert({ title, message, onDismiss }: { title: string; message: string | null; onDismiss: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message === null) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
      else trapTab(e, ref.current);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [message, onDismiss]);
  if (message === null) return null;
  return (
    <div className="ios-alert-backdrop">
      <div ref={ref} className="ios-alert" role="alertdialog" aria-modal="true" aria-labelledby="ios-alert-title" aria-describedby="ios-alert-message">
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
