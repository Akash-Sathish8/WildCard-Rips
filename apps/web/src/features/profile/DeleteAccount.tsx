/**
 * Deleting the account, ported from apps/ios/Rip/Features/Profile/DeleteAccount.swift: the
 * system confirmation (an action sheet) saying exactly what is given up, fetched fresh when it
 * opens and sent back with the delete, then an alert if the server refuses. BALANCE_CHANGED shows
 * the new amounts and asks again; REAUTH_REQUIRED (session older than 10 minutes) offers "Sign in again".
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../../api/client';
import { useApp } from '../../app/model';
import { trapTab, usePresence } from '../../design/components';
import { deletionBlocker, deletionExpectation, deletionMessage } from './copy';
import { PREVIEW_FAILED, PREVIEW_LOADING, useDeletionPreview } from './deletion';
import type { DeletionPreview } from '../../api/types';
import './dialogs.css';
import { useNoun } from '../../lib/categories';
import { MIN_WITHDRAWAL } from '../../lib/money';
import { useNavigate } from 'react-router';
import { useBackDismiss } from '../../design/backDismiss';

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
      else trapTab(e, ref.current);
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
  // Back cancels, as it closes a sheet.
  useBackDismiss(open, onCancel);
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
  const navigate = useNavigate();
  /** Balance, bottles and pending withdrawals, fetched when the dialog opens. */
  const { preview, failed, reload } = useDeletionPreview(open);
  /** The numbers changed between showing and deleting: the fresh ones, to confirm again. */
  const [changed, setChanged] = useState<DeletionPreview | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);

  async function remove(shown: DeletionPreview) {
    onClose();
    setChanged(null);
    setDeleting(true);
    try {
      await app.deleteAccount(deletionExpectation(shown));
    } catch (err) {
      const fresh = err instanceof ApiError && err.code === 'BALANCE_CHANGED' ? await reload() : null;
      if (fresh) {
        setChanged(fresh);
      } else {
        setNeedsSignIn(err instanceof ApiError && err.code === 'REAUTH_REQUIRED');
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      }
    } finally {
      setDeleting(false);
    }
  }

  const dismissError = () => {
    setError(null);
    setNeedsSignIn(false);
  };

  const blocker = preview ? deletionBlocker(preview) : null;
  const message = failed ? PREVIEW_FAILED : !preview ? PREVIEW_LOADING : (blocker ?? deletionMessage(preview, noun));
  const changedBlocker = changed ? deletionBlocker(changed) : null;

  return (
    <>
      <ActionSheet open={open} title="Delete your account?" message={message} onCancel={onClose}>
        {preview && preview.pendingWithdrawals.length === 0 && preview.withdrawalsEnabled && BigInt(preview.withdrawableCents) >= MIN_WITHDRAWAL ? (
          <button
            type="button"
            className="action-sheet-button"
            onClick={() => {
              onClose();
              navigate('/wallet');
            }}
          >
            Withdraw first
          </button>
        ) : null}
        {preview && !blocker ? (
          <button type="button" className="action-sheet-button destructive" disabled={deleting} onClick={() => void remove(preview)}>
            Delete account
          </button>
        ) : null}
      </ActionSheet>
      <Alert
        open={changed !== null}
        title="Your balance changed"
        message={changed ? (changedBlocker ?? deletionMessage(changed, noun)) : ''}
        onEscape={() => setChanged(null)}
      >
        <button type="button" className="alert-button" onClick={() => setChanged(null)}>
          Cancel
        </button>
        {changed && !changedBlocker ? (
          <button type="button" className="alert-button bold" onClick={() => void remove(changed)}>
            Delete account
          </button>
        ) : null}
      </Alert>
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
