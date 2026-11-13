/** Small pieces the wallet and shipping sheets share: the sheet's nav bar and SwiftUI's `.alert`. */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { PrimaryButton } from '../../design/components';
import './wallet.css';

/** NavigationStack inline bar in a sheet: a glass button on the leading side, the title centred. */
export function SheetNav({ title, leading, onLeading, raised }: { title?: string; leading: string; onLeading: () => void; raised?: boolean }) {
  return (
    <div className="ios-sheet-nav">
      <button type="button" className={`ios-bar-button ${raised ? 'raised' : ''}`} onClick={onLeading}>
        {leading}
      </button>
      {title && <h2>{title}</h2>}
    </div>
  );
}

/** A sheet body at the medium detent (floating on phones) or the large one. */
export function SheetFrame({ detent, children }: { detent: 'medium' | 'large'; children: ReactNode }) {
  const scale = useFloatingScale(detent === 'medium');
  return (
    <div className={`ios-sheet ios-sheet-${detent}`} style={scale ? ({ '--ios-sheet-scale': scale } as CSSProperties) : undefined}>
      {children}
    </div>
  );
}

/** iOS 26 floats a medium sheet 8pt in from the screen edges by shrinking a full-width layout. */
function useFloatingScale(on: boolean): number | null {
  const read = () => (on && window.innerWidth < 768 ? (window.innerWidth - 16) / window.innerWidth : null);
  const [scale, setScale] = useState(read);
  useEffect(() => {
    const onResize = () => setScale(read());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [on]);
  return scale;
}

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
