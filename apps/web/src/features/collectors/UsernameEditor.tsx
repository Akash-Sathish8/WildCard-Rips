/**
 * OWNER: collection (collectors). Port of apps/ios/Rip/Features/Collectors/UsernameEditor.swift:
 * choose or change the @username (PUT /me/username, USERNAME_TAKEN / USERNAME_NOT_ALLOWED copy).
 * Rendered as a page at /profile/username and from the collection's "Choose a username" prompt.
 *
 * As a page it draws the form and Save, pinned above the tab bar on phones; the profile route supplies
 * the "Username" navigation bar and its back button. In the collection's sheet it adds its own bar
 * with Cancel (`UsernameEditorInSheet`). The sheet is "Share your shelves": it says where the shelves
 * will be and, on Save, makes them public (12 Dec 2026 user test, new-player-14).
 */
import { createContext, useContext, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import { useApp } from '../../app/model';
import { GlassButton, PrimaryButton, SheetBar, useWhenSheetSettles } from '../../design/components';
import { normalizeUsername, usernameProblem } from '../../lib/rules';
import { AlertCircleIcon } from '../collection/icons';
import './collectors.css';

export interface UsernameEditorProps {
  /** Saved or cancelled. */
  onDone: () => void;
}

/** Presented in a sheet (from the collection): Cancel instead of a back button. */
const InSheet = createContext(false);

export function UsernameEditorInSheet(props: UsernameEditorProps) {
  return (
    <InSheet.Provider value={true}>
      <UsernameEditor {...props} />
    </InSheet.Provider>
  );
}

export function UsernameEditor({ onDone }: UsernameEditorProps) {
  const app = useApp();
  const inSheet = useContext(InSheet);
  const [name, setName] = useState(() => app.user?.username ?? '');
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const whenSettled = useWhenSheetSettles();
  useEffect(() => whenSettled(() => input.current?.focus({ preventScroll: true })), []);

  // In the sheet, Save also makes the shelves public: still to do if only the name went through.
  const canSave = usernameProblem(name) === null && (normalizeUsername(name) !== app.user?.username || (inSheet && !app.user?.collectionPublic));
  const problem = name !== '' ? usernameProblem(name) : null;

  const onChange = (next: string) => {
    setError(null);
    const clean = normalizeUsername(next);
    setName(clean !== next && !next.startsWith('@') ? clean : next);
  };

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSave || working) return;
    setWorking(true);
    try {
      const res = await api.setUsername(normalizeUsername(name));
      app.updateUser(res.user);
      if (inSheet && !res.user.collectionPublic) app.updateUser((await api.setCollectionPublic(true, res.user.id)).user);
      onDone();
    } catch (err) {
      // USERNAME_TAKEN: "That username is taken." USERNAME_NOT_ALLOWED: "That username isn’t available."
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <form className={`username-editor ${inSheet ? 'in-sheet cx-full-sheet' : 'as-page'}`} onSubmit={(e) => void save(e)} noValidate>
      {inSheet && <SheetBar className="cx-bar" title="Username" leading={<GlassButton onClick={onDone}>Cancel</GlassButton>} />}
      <div className="cx-form-body">
        <label className="cx-form-row">
          <span className="cx-form-at" aria-hidden="true">
            @
          </span>
          <input
            ref={input}
            className="cx-form-input"
            value={name}
            onChange={(e) => onChange(e.target.value)}
            placeholder="username"
            aria-label="Username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-invalid={error !== null || problem !== null || undefined}
            aria-describedby="username-footer"
          />
        </label>
        <p id="username-footer" className="cx-form-footer" aria-live="polite">
          {error ? (
            <span className="cx-form-error">
              <AlertCircleIcon />
              {error}
            </span>
          ) : (
            (problem ?? 'Use letters, numbers, underscores and periods.')
          )}
        </p>
        {inSheet && (
          <p className="cx-form-footer">
            Anyone can see your shelves at ripwildcard.com/u/{normalizeUsername(name) || '…'}
          </p>
        )}
      </div>
      <div className="cx-form-cta">
        <PrimaryButton type="submit" loading={working} disabled={!canSave}>
          Save
        </PrimaryButton>
      </div>
    </form>
  );
}
