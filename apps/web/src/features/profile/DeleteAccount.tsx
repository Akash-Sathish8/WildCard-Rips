/**
 * Deleting the account, ported from apps/ios/Rip/Features/Profile/DeleteAccount.swift: the
 * system confirmation (an action sheet) saying exactly what is given up, then an alert if the
 * server refuses. REAUTH_REQUIRED (session older than 10 minutes) offers "Sign in again".
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, api } from '../../api/client';
import { useApp } from '../../app/model';
import { usePresence } from '../../design/components';
import { deleteAccountMessage } from './copy';
import './dialogs.css';
import { useNoun } from '../../lib/categories';

/** Focus the dialog, close on Esc, give focus back when it closes. */
function useModal(open: boolean, onEscape: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') escape.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus();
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
  message: string;
  onCancel: () => void;
  children: ReactNode;
}) {
  const ref = useModal(open, onCancel);
  const shown = usePresence(open);
  if (!shown.present) return null;
  return (
    <div
      className={`dlg-backdrop dlg-bottom${shown.leaving ? ' leaving' : ''}`}
      inert={shown.leaving || undefined}
      onClick={open ? onCancel : undefined}
      onAnimationEnd={shown.onAnimationEnd}
    >
      <div ref={ref} className="action-sheet" role="alertdialog" aria-modal="true" aria-labelledby="as-title" aria-describedby="as-msg" onClick={(e) => e.stopPropagation()}>
        <div className="action-sheet-group">
          <div className="action-sheet-head">
            <p id="as-title" className="action-sheet-title">
              {title}
            </p>
            <p id="as-msg" className="action-sheet-msg">
              {message}
            </p>
          </div>
          {children}
        </div>
        <button type="button" className="action-sheet-cancel" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function Alert({ open, title, message, children, onEscape }: { open: boolean; title: string; message: string; children: ReactNode; onEscape: () => void }) {
  const ref = useModal(open, onEscape);
  const shown = usePresence(open);
  if (!shown.present) return null;
  return (
    <div className={`dlg-backdrop dlg-center${shown.leaving ? ' leaving' : ''}`} inert={shown.leaving || undefined} onAnimationEnd={shown.onAnimationEnd}>
      <div ref={ref} className="alert" role="alertdialog" aria-modal="true" aria-labelledby="alert-title" aria-describedby="alert-msg">
        <p id="alert-title" className="alert-title">
          {title}
        </p>
        <p id="alert-msg" className="alert-msg">
          {message}
        </p>
        <div className="alert-buttons">{children}</div>
      </div>
    </div>
  );
}

export function DeleteAccountConfirmation({ open, onClose }: { open: boolean; onClose: () => void }) {
  const noun = useNoun();
  const app = useApp();
  /** Bottles still in the collection, counted when the dialog opens. */
  const [bottles, setBottles] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    api
      .vault()
      .then((v) => live && setBottles(v.items.length))
      .catch(() => live && setBottles(0));
    return () => {
      live = false;
    };
  }, [open]);

  async function remove() {
    onClose();
    setDeleting(true);
    try {
      await app.deleteAccount();
    } catch (err) {
      setNeedsSignIn(err instanceof ApiError && err.code === 'REAUTH_REQUIRED');
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setDeleting(false);
    }
  }

  const dismissError = () => {
    setError(null);
    setNeedsSignIn(false);
  };

  return (
    <>
      <ActionSheet open={open} title="Delete your account?" message={deleteAccountMessage(app.balance, bottles, noun)} onCancel={onClose}>
        <button type="button" className="action-sheet-button destructive" disabled={deleting} onClick={() => void remove()}>
          Delete account
        </button>
      </ActionSheet>
      <Alert open={error !== null} title="Couldn't delete your account" message={error ?? ''} onEscape={dismissError}>
        {needsSignIn ? (
          <>
            <button type="button" className="alert-button" onClick={dismissError}>
              Cancel
            </button>
            <button
              type="button"
              className="alert-button bold"
              onClick={() => {
                dismissError();
                void app.signOut();
              }}
            >
              Sign in again
            </button>
          </>
        ) : (
          <button type="button" className="alert-button bold" onClick={dismissError}>
            OK
          </button>
        )}
      </Alert>
    </>
  );
}
