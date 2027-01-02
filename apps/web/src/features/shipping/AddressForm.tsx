/**
 * OWNER: wallet (shipping). Port of apps/ios/Rip/Features/Onboarding/AddressStep.swift +
 * AddressSearch.swift: name, street, apt, city, state, ZIP, with Apple MapKit JS suggestions when
 * VITE_MAPKIT_TOKEN is set (a plain form otherwise). PUT /me/address. Used by the ship sheet and
 * Profile > Shipping address; the screen around it renders the title.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, api } from '../../api/client';
import type { User } from '../../api/types';
import { PrimaryButton, useWhenSheetSettles } from '../../design/components';
import { useApp } from '../../app/model';
import { US_STATES, isValidPostalCode, stateName } from '../../lib/rules';
import { ExclamationCircleIcon } from '../wallet/icons';
import { Alert } from '../../design/dialogs';
import { addressSearchAvailable, resolve, suggest, type Suggestion } from './addressSearch';
import '../wallet/wallet.css';
import './shipping.css';

export interface AddressFormProps {
  /** Ask for the recipient's name (shipping needs it). Default true, as on iOS. */
  askRecipient?: boolean;
  onSaved: (user: User) => void;
  /** Not shown by the form itself (iOS has no Cancel here); the screen's back or Cancel button covers it. */
  onCancel?: () => void;
  /** The main button. Default "Continue"; Profile says "Save". */
  saveTitle?: string;
  /** Fields above the address, on the same page and the same button (the first payment's name and birthday). */
  lead?: ReactNode;
  /** Checks and saves the lead, before the address. False: something is missing there, and it says so. */
  saveLead?: () => Promise<boolean>;
}

type Field = 'search' | 'name' | 'line1' | 'line2' | 'city' | 'postalCode';

export function AddressForm({ askRecipient = true, onSaved, saveTitle = 'Continue', lead, saveLead }: AddressFormProps) {
  const app = useApp();
  const user = app.user;
  const saved = user?.address ?? null;
  const [name, setName] = useState(
    () => saved?.recipientName ?? (user?.legalName ? `${user.legalName.first} ${user.legalName.last}` : (user?.displayName ?? '')),
  );
  const [line1, setLine1] = useState(saved?.line1 ?? '');
  const [line2, setLine2] = useState(saved?.line2 ?? '');
  const [city, setCity] = useState(saved?.city ?? '');
  // The state picked at sign-up, so a first address doesn't ask for it twice.
  const [region, setRegion] = useState(saved?.region ?? user?.homeRegion ?? '');
  const [postalCode, setPostalCode] = useState(saved?.postalCode ?? '');
  const [regionError, setRegionError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Setting or moving the address needs a recent sign-in (REAUTH_REQUIRED), as deleting the account does. */
  const [reauth, setReauth] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [searchFailed, setSearchFailed] = useState(false);
  const [resolving, setResolving] = useState<string | null>(null);

  const refs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({});
  const focus = (f: Field) => refs.current[f]?.focus();

  // Land in the search field (or the street) unless there's an address already: once the sheet
  // it's in has stopped moving, so the keyboard doesn't pan the page under it mid-slide.
  const whenSettled = useWhenSheetSettles();
  useEffect(
    () =>
      whenSettled(() => {
        // With a lead, the first field is its own.
        if (!line1 && !lead) refs.current[addressSearchAvailable ? 'search' : askRecipient && !name ? 'name' : 'line1']?.focus({ preventScroll: true });
      }),
    [],
  );

  // Suggestions for 3+ characters, a beat after typing stops.
  useEffect(() => {
    if (!addressSearchAvailable) return;
    const q = query.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setSearchFailed(false);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      suggest(q)
        .then((s) => {
          if (!live) return;
          setSuggestions(s);
          setSearchFailed(false);
        })
        .catch(() => {
          if (!live) return;
          setSuggestions([]);
          setSearchFailed(true);
        });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const pick = async (s: Suggestion) => {
    setResolving(s.id);
    const r = await resolve(s).catch(() => null);
    setResolving(null);
    if (r) {
      setLine1(r.line1);
      setCity(r.city);
      setRegion(r.region);
      setRegionError(null);
      setPostalCode(r.postalCode.slice(0, 5));
      setQuery('');
      // Most people still owe an apartment number; land them there.
      focus('line2');
    } else {
      setLine1(s.title);
      focus('city');
    }
  };

  const canSave =
    (!askRecipient || name.trim().length >= 2) && line1.trim() !== '' && city.trim() !== '' && region !== '' && isValidPostalCode(postalCode);

  const save = async () => {
    setError(null);
    setRegionError(null);
    setWorking(true);
    try {
      if (saveLead && !(await saveLead())) return;
      const { user: updated } = await api.saveAddress({
        line1: line1.trim(),
        line2: line2.trim() === '' ? null : line2.trim(),
        city: city.trim(),
        region,
        postalCode,
        // Left out when not asked: the server keeps a saved name.
        recipientName: askRecipient ? name.trim() : undefined,
        userId: app.pageUser,
      });
      onSaved(updated);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REGION_BLOCKED') setRegionError(`Not available in ${stateName(region)} yet.`);
      else if (e instanceof ApiError && e.code === 'REAUTH_REQUIRED') setReauth(e.message);
      else setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setWorking(false);
    }
  };

  const next = (f: Field) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      focus(f);
    }
  };

  return (
    <form
      className="addr-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave && !working) void save();
      }}
    >
      {lead}
      {addressSearchAvailable && (
        <div className="addr-group">
          <div className="ig-section">
            <div className="ig-row ig-field">
              <input
                ref={(el) => {
                  refs.current.search = el;
                }}
                className="ig-input"
                type="search"
                placeholder="Search address"
                aria-label="Search address"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
              />
            </div>
            {suggestions.map((s) => (
              <button key={s.id} type="button" className="ig-row addr-suggestion" disabled={resolving !== null} onClick={() => void pick(s)}>
                <span className="ig-row-text">
                  <span className="t-body">{s.title}</span>
                  <span className="t-subheadline secondary">{s.subtitle}</span>
                </span>
                {resolving === s.id && <span className="spinner" role="status" aria-label="Loading" />}
              </button>
            ))}
          </div>
          {searchFailed && <p className="ig-footer">Search unavailable. Enter it below.</p>}
        </div>
      )}

      <div className="addr-group">
        <h2 className="eyebrow ig-header addr-header">Address</h2>
        <div className="ig-section">
          {askRecipient && (
            <div className="ig-row ig-field">
              <input
                ref={(el) => {
                  refs.current.name = el;
                }}
                className="ig-input"
                placeholder="Full name"
                aria-label="Full name"
                maxLength={80}
                autoComplete="name"
                autoCapitalize="words"
                enterKeyHint="next"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={next('line1')}
              />
            </div>
          )}
          <div className="ig-row ig-field">
            <input
              ref={(el) => {
                refs.current.line1 = el;
              }}
              className="ig-input"
              placeholder="Street address"
              aria-label="Street address"
              maxLength={100}
              autoComplete="address-line1"
              enterKeyHint="next"
              value={line1}
              onChange={(e) => setLine1(e.target.value)}
              onKeyDown={next('line2')}
            />
          </div>
          <div className="ig-row ig-field">
            <input
              ref={(el) => {
                refs.current.line2 = el;
              }}
              className="ig-input"
              placeholder="Apt or suite (optional)"
              aria-label="Apt or suite (optional)"
              autoComplete="address-line2"
              maxLength={100}
              enterKeyHint="next"
              value={line2}
              onChange={(e) => setLine2(e.target.value)}
              onKeyDown={next('city')}
            />
          </div>
          <div className="ig-row ig-field">
            <input
              ref={(el) => {
                refs.current.city = el;
              }}
              className="ig-input"
              placeholder="City"
              aria-label="City"
              maxLength={60}
              autoComplete="address-level2"
              autoCapitalize="words"
              enterKeyHint="next"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              onKeyDown={next('postalCode')}
            />
          </div>
          <label className="ig-row addr-picker">
            <span className="addr-picker-label">State</span>
            <span className="addr-picker-value">
              {region ? stateName(region) : 'Choose'}
              <UpDownIcon />
            </span>
            <select
              aria-label="State"
              autoComplete="address-level1"
              value={region}
              onChange={(e) => {
                setRegion(e.target.value);
                setRegionError(null);
              }}
            >
              <option value="">Choose</option>
              {US_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="ig-row ig-field">
            <input
              ref={(el) => {
                refs.current.postalCode = el;
              }}
              className="ig-input"
              placeholder="ZIP code"
              aria-label="ZIP code"
              autoComplete="postal-code"
              inputMode="numeric"
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value.replace(/\D/g, '').slice(0, 5))}
            />
          </div>
        </div>
        {postalCode.length === 5 && !isValidPostalCode(postalCode) ? (
          <p className="ig-footer addr-error" role="alert">
            <ExclamationCircleIcon size={14} />
            <span>Enter a real ZIP code.</span>
          </p>
        ) : postalCode.length > 0 && postalCode.length < 5 ? (
          <p className="ig-footer">ZIP codes have 5 digits.</p>
        ) : null}
        {regionError && (
          <p className="ig-footer addr-error" role="alert">
            <ExclamationCircleIcon size={14} />
            <span>{regionError}</span>
          </p>
        )}
      </div>

      {error && (
        <div className="ig-section addr-group">
          <p className="ig-row addr-error" role="alert" style={{ margin: 0 }}>
            <ExclamationCircleIcon size={18} />
            <span>{error}</span>
          </p>
        </div>
      )}

      <div className="addr-footer">
        <PrimaryButton type="submit" loading={working} disabled={!canSave}>
          {saveTitle}
        </PrimaryButton>
      </div>

      {/* On top of the sheet this form may sit in. */}
      {createPortal(
        <Alert open={reauth !== null} title="Couldn't save your address" message={reauth ?? ''} onEscape={() => setReauth(null)}>
          <button type="button" className="alert-button" onClick={() => setReauth(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="alert-button bold"
            onClick={() => {
              setReauth(null);
              void app.signOut({ anyway: true });
            }}
          >
            Sign in again
          </button>
        </Alert>,
        document.body,
      )}
    </form>
  );
}

/** chevron.up.chevron.down, the menu Picker's accessory. */
function UpDownIcon() {
  return (
    <svg width="12" height="16" viewBox="0 0 12 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m2.5 6 3.5-3.5L9.5 6M2.5 10 6 13.5 9.5 10" />
    </svg>
  );
}
