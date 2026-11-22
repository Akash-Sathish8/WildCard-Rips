/**
 * The onboarding steps' navigation bar (OnboardingFlow.swift `onboardingChrome`): a back button
 * when there's a step behind, a progress bar in the middle, and a menu with Sign out and Delete
 * account. Plus the delete confirmation (Profile/DeleteAccount.swift), which says what is given up.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../../api/client';
import { useApp } from '../../app/model';
import { GlassButton, Sheet, usePresence } from '../../design/components';
import { BackChevron, Ellipsis, SignOutIcon, TrashIcon } from './icons';
import { useNoun } from '../../lib/categories';
import { deletionBlocker, deletionExpectation, deletionMessage } from '../profile/copy';
import { PREVIEW_FAILED, PREVIEW_LOADING, useDeletionPreview } from '../profile/deletion';
import type { DeletionPreview } from '../../api/types';

export const PROGRESS_COUNT = 2;

export function OnboardingBar({
  step,
  title,
  onBack,
  onSignOut,
  onDelete,
}: {
  /** Position in the progress bar (0-based); null shows `title` instead. */
  step: number | null;
  title?: string;
  onBack?: () => void;
  onSignOut?: () => void;
  onDelete?: () => void;
}) {
  return (
    <header className="ob-bar">
      <div className="ob-bar-side">
        {onBack && (
          <GlassButton icon aria-label="Back" onClick={onBack}>
            <BackChevron width={12} height={22} />
          </GlassButton>
        )}
      </div>
      {step !== null ? (
        <div
          className="ob-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={PROGRESS_COUNT}
          aria-valuenow={step + 1}
          aria-label={`Step ${step + 1} of ${PROGRESS_COUNT}`}
        >
          <span style={{ width: `${((step + 1) / PROGRESS_COUNT) * 100}%` }} />
        </div>
      ) : (
        <h1 className="ob-bar-title">{title}</h1>
      )}
      <div className="ob-bar-side end">{onSignOut && onDelete && <MoreMenu onSignOut={onSignOut} onDelete={onDelete} />}</div>
    </header>
  );
}

/** The "More" menu: Sign out, and the destructive Delete account. */
function MoreMenu({ onSignOut, onDelete }: { onSignOut: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const menu = usePresence(open);

  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <div className="ob-menu" ref={root}>
      <GlassButton icon aria-label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Ellipsis width={20} height={6} />
      </GlassButton>
      {menu.present && (
        <div className={`ob-menu-panel${menu.leaving ? ' leaving' : ''}`} role="menu" inert={menu.leaving || undefined} onAnimationEnd={menu.onAnimationEnd}>
          <button ref={first} type="button" role="menuitem" onClick={pick(onSignOut)}>
            <span>Sign out</span>
            <SignOutIcon size={19} />
          </button>
          <button type="button" role="menuitem" className="destructive" onClick={pick(onDelete)}>
            <span>Delete account</span>
            <TrashIcon size={19} />
          </button>
        </div>
      )}
    </div>
  );
}

/** The confirmation for deleting the account, then the error if the server refuses. */
export function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const noun = useNoun();
  const app = useApp();
  /** Balance, bottles and pending withdrawals, fetched when the dialog opens and sent back with the delete. */
  const { preview, failed, reload } = useDeletionPreview(open);
  /** Set when the server said the numbers changed: the dialog shows the fresh ones and asks again. */
  const [changedNote, setChangedNote] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  // Stable, so the sheet doesn't re-run its focus handling on every render.
  const close = useCallback(() => {
    if (!deletingRef.current) onClose();
  }, [onClose]);
  const [error, setError] = useState<{ message: string; needsSignIn: boolean } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setChangedNote(false);
  }, [open]);

  const remove = async (shown: DeletionPreview) => {
    setDeleting(true);
    deletingRef.current = true;
    try {
      await app.deleteAccount(deletionExpectation(shown));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'BALANCE_CHANGED' && (await reload())) {
        setChangedNote(true);
        return;
      }
      setError({
        message: e instanceof Error ? e.message : 'Something went wrong. Try again.',
        needsSignIn: e instanceof ApiError && e.code === 'REAUTH_REQUIRED',
      });
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  let body: ReactNode;
  if (error) {
    body = (
      <>
        <h2 className="ob-dialog-title">Couldn’t delete your account</h2>
        <p className="ob-dialog-message">{error.message}</p>
        <div className="ob-dialog-actions">
          {error.needsSignIn ? (
            <>
              <button type="button" className="ob-dialog-btn" onClick={() => void app.signOut()}>
                Sign in again
              </button>
              <button type="button" className="ob-dialog-btn cancel" onClick={onClose}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="ob-dialog-btn cancel" onClick={() => setError(null)}>
              OK
            </button>
          )}
        </div>
      </>
    );
  } else {
    const blocker = preview ? deletionBlocker(preview) : null;
    const message = failed ? PREVIEW_FAILED : !preview ? PREVIEW_LOADING : (blocker ?? deletionMessage(preview, noun));
    body = (
      <>
        <h2 className="ob-dialog-title">{changedNote ? 'Your balance changed' : 'Delete your account?'}</h2>
        <p className="ob-dialog-message">{message}</p>
        <div className="ob-dialog-actions">
          {preview && !blocker ? (
            <button type="button" className="ob-dialog-btn destructive" disabled={deleting} aria-busy={deleting || undefined} onClick={() => void remove(preview)}>
              {deleting ? <span className="spinner" role="status" aria-label="Deleting" /> : 'Delete account'}
            </button>
          ) : null}
          <button type="button" className="ob-dialog-btn cancel" disabled={deleting} onClick={onClose}>
            Cancel
          </button>
        </div>
      </>
    );
  }

  return (
    <Sheet open={open} onClose={close} label={error ? 'Couldn’t delete your account' : 'Delete your account?'}>
      <div className="ob-dialog">{body}</div>
    </Sheet>
  );
}
