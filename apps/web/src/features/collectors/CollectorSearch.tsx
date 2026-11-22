/**
 * Look someone up by their exact username and open their collection, if they shared it.
 * Port of apps/ios/Rip/Features/Collectors/CollectorSearch.swift (CollectorSearch and
 * PublicCollectionView), presented as a sheet with its own navigation.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { PublicCollection, ReportReason } from '../../api/types';
import { useApp } from '../../app/model';
import { GlassButton, Sheet, SheetBar, usePresence } from '../../design/components';
import { cents, formatMoney } from '../../lib/money';
import { normalizeUsername, usernameProblem } from '../../lib/rules';
import { useStableCallback } from '../collection/chrome';
import { AlertCircleIcon, BackIcon, CheckCircleIcon, FlagIcon, MoreIcon, UnknownPersonIcon } from '../collection/icons';
import { ItemFrontCard } from '../../art/Cards';
import './collectors.css';
import { countOf, useNoun } from '../../lib/categories';

export const REPORT_REASONS: { reason: ReportReason; label: string }[] = [
  { reason: 'offensive_username', label: 'Offensive username' },
  { reason: 'impersonation', label: 'Pretending to be someone' },
  { reason: 'spam', label: 'Spam' },
  { reason: 'other', label: 'Something else' },
];

export function CollectorSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setOpened(null);
      return;
    }
    input.current?.focus({ preventScroll: true });
    // Development: ?collector=<name> opens that collection straight away (iOS DEMO_COLLECTOR).
    const demo = import.meta.env.DEV ? new URLSearchParams(location.search).get('collector') : null;
    if (demo && usernameProblem(demo) === null) {
      setQuery(demo);
      setOpened(normalizeUsername(demo));
    }
  }, [open]);

  const close = useStableCallback(() => (reporting ? setReporting(false) : onClose()));
  const canOpen = usernameProblem(query) === null;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (canOpen) setOpened(normalizeUsername(query));
  };

  return (
    <Sheet open={open} onClose={close} label={opened ? `@${opened}` : 'Find a collector'} detent="large">
      {opened ? (
        <PublicCollectionView username={opened} onBack={() => setOpened(null)} reporting={reporting} setReporting={setReporting} />
      ) : (
        <form className="collector-search cx-full-sheet" onSubmit={submit} noValidate>
          <SheetBar
            className="cx-bar"
            title="Find a collector"
            leading={<GlassButton onClick={onClose}>Close</GlassButton>}
            trailing={
              <GlassButton type="submit" prominent disabled={!canOpen}>
                Open
              </GlassButton>
            }
          />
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
            <p className="cx-form-footer">Only collections their owners made public show up.</p>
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
  reporting,
  setReporting,
}: {
  username: string;
  onBack: () => void;
  reporting: boolean;
  setReporting: (v: boolean) => void;
}) {
  const noun = useNoun();
  const app = useApp();
  const [collection, setCollection] = useState<PublicCollection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = usePresence(menuOpen);
  const reportSheet = usePresence(reporting);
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
        if (live) setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
      });
    return () => {
      live = false;
    };
  }, [username]);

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

  const canReport = collection !== null && username !== app.user?.username;
  const count = collection?.items.length ?? 0;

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
                  <div className={`cx-menu${menu.leaving ? ' leaving' : ''}`} role="menu" inert={menu.leaving || undefined} onAnimationEnd={menu.onAnimationEnd}>
                    <button
                      type="button"
                      role="menuitem"
                      className="cx-menu-item"
                      autoFocus
                      onClick={() => {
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
          {count === 0 ? (
            <p className="public-empty t-subheadline secondary">No {noun.many} yet.</p>
          ) : (
            <ul className="public-grid">
              {collection.items.map((entry) => (
                <li key={entry.id} className="public-entry">
                  <ItemFrontCard item={entry.item} rarity={entry.rarity} />
                  <span className="public-entry-title">{entry.item.title}</span>
                  <span className="t-caption tertiary">{entry.packName}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : error ? (
        <div className="public-unavailable">
          <UnknownPersonIcon />
          <h3>{error}</h3>
        </div>
      ) : (
        <div className="public-loading">
          <span className="spinner tertiary" role="status" aria-label="Loading" />
        </div>
      )}

      {reportSheet.present && (
        <div
          className={`cx-action-sheet-backdrop${reportSheet.leaving ? ' leaving' : ''}`}
          inert={reportSheet.leaving || undefined}
          onClick={() => setReporting(false)}
          onAnimationEnd={reportSheet.onAnimationEnd}
        >
          <div className="cx-action-sheet" role="dialog" aria-modal="true" aria-label={`Report @${username}?`} onClick={(e) => e.stopPropagation()}>
            <div className="cx-action-sheet-group">
              <p className="cx-action-sheet-title">Report @{username}?</p>
              {REPORT_REASONS.map(({ reason, label }, i) => (
                <button key={reason} type="button" className="cx-action-sheet-item" autoFocus={i === 0} onClick={() => void report(reason)}>
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="cx-action-sheet-item cx-action-sheet-cancel" onClick={() => setReporting(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
