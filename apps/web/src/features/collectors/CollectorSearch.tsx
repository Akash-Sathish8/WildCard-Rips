/**
 * Look someone up by their exact username and open their collection, if they shared it.
 * Port of apps/ios/Rip/Features/Collectors/CollectorSearch.swift (CollectorSearch and
 * PublicCollectionView), presented as a sheet with its own navigation.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../../api/client';
import type { PublicCollection, ReportReason } from '../../api/types';
import { useApp } from '../../app/model';
import { GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar, usePresence } from '../../design/components';
import { SlowNote } from '../../design/SlowNote';
import { useRetryWhenOnline } from '../../lib/useRetryWhenOnline';
import { ActionSheet } from '../../design/dialogs';
import { cents, formatMoney } from '../../lib/money';
import { normalizeUsername, usernameProblem } from '../../lib/rules';
import { useStableCallback } from '../collection/chrome';
import { AlertCircleIcon, BackIcon, CheckCircleIcon, FlagIcon, MoreIcon, UnknownPersonIcon } from '../collection/icons';
import { CollectionShelves } from '../collection/ShelfScene';
import { SHELF_DARK } from '../collection/ShelfArt';
import { perShelfFor, ShelfMetrics } from '../collection/shelfLayout';
import { tierClass } from '../packs/theme';
import './collectors.css';
import { countOf, useNoun, usePacks } from '../../lib/categories';

export const REPORT_REASONS: { reason: ReportReason; label: string }[] = [
  { reason: 'offensive_username', label: 'Offensive username' },
  { reason: 'impersonation', label: 'Pretending to be someone' },
  { reason: 'spam', label: 'Spam' },
  { reason: 'other', label: 'Something else' },
];

export function CollectorSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  /** Opened from a link (`/collection?collector=<name>`): Back closes the sheet, there's no search behind it. */
  const [fromLink, setFromLink] = useState(false);
  const [reporting, setReporting] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setOpened(null);
      setFromLink(false);
      return;
    }
    // A shared link: ?collector=<name> opens that collection straight away.
    const linked = new URLSearchParams(location.search).get('collector');
    if (linked && usernameProblem(linked) === null) {
      setQuery(linked);
      setOpened(normalizeUsername(linked));
      setFromLink(true);
    }
  }, [open]);

  const close = useStableCallback(() => (reporting ? setReporting(false) : onClose()));
  const canOpen = usernameProblem(query) === null;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (canOpen) setOpened(normalizeUsername(query));
  };

  /** From a dead link to the search: from here on Back comes back to it. */
  const toSearch = () => {
    setFromLink(false);
    setOpened(null);
  };

  return (
    // The field takes focus once the sheet is up (a keyboard mid-slide pans the page under it).
    <Sheet open={open} onClose={close} onSettled={() => input.current?.focus({ preventScroll: true })} label={opened ? `@${opened}` : 'Find a collector'} detent="large">
      {opened ? (
        <PublicCollectionView username={opened} onBack={fromLink ? onClose : () => setOpened(null)} onSearch={toSearch} reporting={reporting} setReporting={setReporting} />
      ) : (
        <form className="collector-search cx-full-sheet" onSubmit={submit} noValidate>
          <SheetBar className="cx-bar" title="Find a collector" leading={<GlassButton onClick={onClose}>Cancel</GlassButton>} />
          <div className="cx-form-body">
            <label className="cx-form-row">
              <span className="cx-form-at" aria-hidden="true">
                @
              </span>
              <input
                ref={input}
                className="cx-form-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="username"
                aria-label="Username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
              />
            </label>
            <p className="cx-form-footer">
              {query.trim() === '' && <span className="cx-form-hint">Type a username to see their shelves.</span>}
              Only public collections show up.
            </p>
          </div>
          <div className="sheet-cta">
            <PrimaryButton type="submit" disabled={!canOpen}>
              View
            </PrimaryButton>
          </div>
        </form>
      )}
    </Sheet>
  );
}

/** Someone's public collection: read-only, with a way to report the account. */
function PublicCollectionView({
  username,
  onBack,
  onSearch,
  reporting,
  setReporting,
}: {
  username: string;
  onBack: () => void;
  /** To the search field: Back from a shared link leaves instead. */
  onSearch: () => void;
  reporting: boolean;
  setReporting: (v: boolean) => void;
}) {
  const noun = useNoun();
  const app = useApp();
  const [collection, setCollection] = useState<PublicCollection | null>(null);
  const [error, setError] = useState<{ message: string; /** Nobody by that name, or not shared: asking again won't help. */ final: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = usePresence(menuOpen);
  const more = useRef<HTMLButtonElement>(null);
  const [reported, setReported] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .publicCollection(username)
      .then((c) => {
        if (!live) return;
        setCollection(c);
        setError(null);
      })
      .catch((err: unknown) => {
        if (live) setError({ message: err instanceof Error ? err.message : 'Something went wrong. Try again.', final: err instanceof ApiError && err.isDefiniteRefusal });
      });
    return () => {
      live = false;
    };
  }, [username, attempt]);
  const again = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };
  useRetryWhenOnline(error !== null && !error.final, again);

  const report = async (reason: ReportReason) => {
    setReporting(false);
    try {
      await api.report(username, reason);
      setReported(true);
      setReportError(null);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    }
  };

  // Reporting needs an account; a visitor from a shared link just looks.
  const canReport = collection !== null && app.phase === 'signedIn' && username !== app.user?.username;
  const count = collection?.items.length ?? 0;
  // The packs these came from, each in its tier's colour (looked up on the shelf's list).
  const packs = usePacks();
  const tierOf = (name: string) => packs.data?.packs.find((p) => p.name === name)?.tier ?? '';
  const packNames = [...new Set(collection?.items.map((e) => e.packName) ?? [])];

  // The shelves size everything from the sheet's width, as on your own collection.
  const shelvesRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = shelvesRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // A sheet is phone-width (480 at most on wide screens): four to a shelf.
  const metrics = useMemo(() => (width > 0 ? new ShelfMetrics(width, perShelfFor(Math.min(width, 430))) : null), [width]);

  return (
    <div className="public-collection cx-full-sheet">
      <SheetBar
        className="cx-bar"
        title={`@${username}`}
        leading={
          <GlassButton icon aria-label="Back" onClick={onBack}>
            <BackIcon />
          </GlassButton>
        }
        trailing={
          canReport && (
            <div className="cx-menu-anchor">
              <GlassButton
                icon
                className="cx-glass-wide"
                ref={more}
                aria-label="More"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
              >
                <MoreIcon />
              </GlassButton>
              {menu.present && (
                <>
                  {menuOpen && <div className="cx-menu-scrim" onClick={() => setMenuOpen(false)} />}
                  <div className={`cx-menu${menu.leaving ? ' leaving' : ''}`} role="menu" inert={menu.leaving || undefined} onTransitionEnd={menu.onTransitionEnd}>
                    <button
                      type="button"
                      role="menuitem"
                      className="cx-menu-item"
                      autoFocus
                      onClick={() => {
                        // The menu item disappears. Give focus back to its trigger after Cancel.
                        more.current?.focus({ preventScroll: true });
                        setMenuOpen(false);
                        setReporting(true);
                      }}
                    >
                      <span>Report</span>
                      <FlagIcon />
                    </button>
                  </div>
                </>
              )}
            </div>
          )
        }
      />
      {collection ? (
        <div className="public-body">
          <div className="public-header">
            <span className="eyebrow">Value</span>
            <span className="t-value">{formatMoney(cents(collection.totalValueCents))}</span>
            <span className="t-footnote tertiary">{countOf(count, noun)}</span>
            {collection.demo && <span className="public-demo t-footnote secondary">Demo account · play money</span>}
          </div>
          {reported ? (
            <p className="public-note t-footnote secondary" role="status">
              <CheckCircleIcon /> Thanks. We’ll take a look.
            </p>
          ) : reportError ? (
            <p className="public-note t-footnote negative" role="alert">
              <AlertCircleIcon /> {reportError}
            </p>
          ) : null}
          {packNames.length > 0 && (
            <p className="public-packs">
              <span className="eyebrow">Pulled from</span>
              {packNames.map((name) => (
                <span key={name} className={`public-pack ${tierClass(tierOf(name))}`}>
                  {name}
                </span>
              ))}
            </p>
          )}
        </div>
      ) : null}
      {/* Their shelves: the same scene as your own collection, read-only. */}
      <div ref={shelvesRef} className="public-shelves" hidden={!collection}>
        {collection && metrics && (
          <CollectionShelves
            pulls={collection.items}
            loaded
            metrics={metrics}
            palette={SHELF_DARK}
            describe={(e) => `${e.packName} pack`}
            empty={<p className="t-subheadline secondary">No {noun.many} yet.</p>}
          />
        )}
      </div>
      {collection ? null : error ? (
        <div className="public-unavailable">
          <UnknownPersonIcon />
          <h3>{error.message}</h3>
          <SecondaryButton compact type="button" onClick={error.final ? onSearch : again}>
            {error.final ? 'Find someone else' : 'Try again'}
          </SecondaryButton>
        </div>
      ) : (
        <div className="public-loading">
          <span className="spinner tertiary" role="status" aria-label="Loading" />
          <SlowNote />
        </div>
      )}

      <ActionSheet open={reporting} onCancel={() => setReporting(false)} title={`Report @${username}?`}>
        {REPORT_REASONS.map(({ reason, label }) => (
          <button key={reason} type="button" className="action-sheet-button" onClick={() => void report(reason)}>
            {label}
          </button>
        ))}
      </ActionSheet>
    </div>
  );
}
