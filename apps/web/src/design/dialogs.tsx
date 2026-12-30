import { useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { OverlayLayer, trapTab, usePresence } from './components';
import { useBackDismiss } from './backDismiss';
import { currentOpener } from './opener';
import './dialogs.css';

/** Focus the dialog, close on Esc, give focus back when it closes. */
function useModal(open: boolean, onEscape: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    if (!open) return;
    const prev = currentOpener();
    ref.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // Only this dialog handles the key when presented over another sheet.
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Escape') escape.current();
      else trapTab(e, ref.current);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus({ preventScroll: true });
    };
  }, [open]);
  return ref;
}

export function ActionSheet({
  open,
  title,
  message,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  message?: string;
  onCancel: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useModal(open, onCancel);
  const shown = usePresence(open);
  const layer = useContext(OverlayLayer);
  // Back cancels, as it closes a sheet.
  useBackDismiss(open, onCancel);
  if (!shown.present) return null;
  return createPortal(
    <div
      className={`dlg-backdrop dlg-bottom${layer === 'stage' ? ' on-stage' : ''}${shown.leaving ? ' leaving' : ''}`}
      inert={shown.leaving || undefined}
      onClick={(e) => {
        e.stopPropagation();
        if (open) onCancel();
      }}
      onTransitionEnd={shown.onTransitionEnd}
    >
      <div ref={ref} className="action-sheet" role={message ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby={id} aria-describedby={message ? `${id}-msg` : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="action-sheet-group">
          <div className="action-sheet-head">
            <p id={id} className="action-sheet-title">
              {title}
            </p>
            {message && <p id={`${id}-msg`} className="action-sheet-msg">{message}</p>}
          </div>
          {children}
        </div>
        <button type="button" className="action-sheet-cancel" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>,
    document.body,
  );
}

export function Alert({ open, title, message, children, onEscape }: { open: boolean; title: string; message: string; children: ReactNode; onEscape: () => void }) {
  const id = useId();
  const ref = useModal(open, onEscape);
  const shown = usePresence(open);
  const layer = useContext(OverlayLayer);
  if (!shown.present) return null;
  // At the end of <body>, over the page and any sheet it was asked from.
  return createPortal(
    <div className={`dlg-backdrop dlg-center${layer === 'stage' ? ' on-stage' : ''}${shown.leaving ? ' leaving' : ''}`} inert={shown.leaving || undefined} onTransitionEnd={shown.onTransitionEnd}>
      <div ref={ref} className="alert" role="alertdialog" aria-modal="true" aria-labelledby={id} aria-describedby={`${id}-msg`}>
        <p id={id} className="alert-title">
          {title}
        </p>
        <p id={`${id}-msg`} className="alert-msg">
          {message}
        </p>
        <div className="alert-buttons">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
