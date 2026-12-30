/**
 * Deleting the account, ported from apps/ios/Rip/Features/Profile/DeleteAccount.swift: the
 * system confirmation (an action sheet) saying exactly what is given up, fetched fresh when it
 * opens and sent back with the delete, then an alert if the server refuses. BALANCE_CHANGED shows
 * the new amounts and asks again; REAUTH_REQUIRED (session older than 10 minutes) offers "Sign in again".
 */
import { useState } from 'react';
import { ApiError } from '../../api/client';
import { useApp } from '../../app/model';
import { ActionSheet, Alert } from '../../design/dialogs';
import { deletionBlocker, deletionExpectation, deletionMessage } from './copy';
import { PREVIEW_FAILED, PREVIEW_LOADING, useDeletionPreview } from './deletion';
import type { DeletionPreview } from '../../api/types';
import { useNoun } from '../../lib/categories';
import { MIN_WITHDRAWAL } from '../../lib/money';
import { useNavigate } from 'react-router';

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
        {failed && (
          <button type="button" className="action-sheet-button" onClick={() => void reload()}>
            Try again
          </button>
        )}
        {blocker && (
          <button
            type="button"
            className="action-sheet-button"
            onClick={() => {
              window.location.href = 'mailto:support@ripwildcard.com?subject=Close%20my%20account';
            }}
          >
            Email support
          </button>
        )}
        {preview &&
        !preview.paymentsHold &&
        preview.pendingWithdrawals.length === 0 &&
        BigInt(preview.ripFirstCents ?? '0') === 0n &&
        preview.withdrawalsEnabled &&
        BigInt(preview.withdrawableCents) >= MIN_WITHDRAWAL ? (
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
                void app.signOut({ anyway: true });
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
