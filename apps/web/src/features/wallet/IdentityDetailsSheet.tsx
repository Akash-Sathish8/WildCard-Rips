/**
 * OWNER: wallet. Port of IdentityDetailsSheet (apps/ios/Rip/Features/Wallet/IdentityDetails.swift):
 * sign-up skips the legal name, birthday and home address, so the first deposit (or, for older
 * accounts, the ID check) asks for whatever is missing (IDENTITY_DETAILS_REQUIRED), then carries on.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import { GlassButton, PrimaryButton, Sheet, SheetBar } from '../../design/components';
import { useApp } from '../../app/model';
import { AddressForm } from '../shipping/AddressForm';
import { ExclamationCircleIcon } from './icons';
import { EARLIEST_BIRTHDAY, isAdultBirthday, latestAdultBirthday, type IdentityDetail } from './identityDetails';
import '../shipping/shipping.css';
import './wallet.css';

export interface IdentityDetailsSheetProps {
  open: boolean;
  /** What to ask for; null while closed. */
  missing: IdentityDetail[] | null;
  onClose: () => void;
  /** Everything is saved: run the ID check. */
  onDone: () => void;
}

export function IdentityDetailsSheet(props: IdentityDetailsSheetProps) {
  // A fresh body every time it opens, like a SwiftUI sheet's @State.
  return (
    <Sheet open={props.open} onClose={props.onClose} label="Your details" detent="large">
      <div className="ios-sheet">{props.missing && <DetailsBody {...props} missing={props.missing} />}</div>
    </Sheet>
  );
}

function DetailsBody({ missing, onClose, onDone }: IdentityDetailsSheetProps & { missing: IdentityDetail[] }) {
  const app = useApp();
  const needsAbout = missing.includes('name') || missing.includes('birthday');
  const needsAddress = missing.includes('address');
  const [step, setStep] = useState<'about' | 'address'>(needsAbout ? 'about' : 'address');

  const aboutSaved = () => (needsAddress ? setStep('address') : onDone());
  const leading =
    step === 'address' && needsAbout ? <GlassButton onClick={() => setStep('about')}>Back</GlassButton> : <GlassButton onClick={onClose}>Cancel</GlassButton>;

  return (
    <>
      <SheetBar className="wallet-bar" title={step === 'about' ? 'About you' : 'Home address'} leading={leading} />
      <div className="ship-address">
        {step === 'about' ? (
          <AboutYouForm onSaved={aboutSaved} />
        ) : (
          <AddressForm
            askRecipient={false}
            onSaved={(user) => {
              app.updateUser(user);
              onDone();
            }}
          />
        )}
      </div>
    </>
  );
}

/** Legal name and birthday, as on ID (PUT /me/profile). Port of AboutYouStep.swift. */
function AboutYouForm({ onSaved }: { onSaved: () => void }) {
  const app = useApp();
  const user = app.user;
  const shared = user?.displayName?.trim().split(/\s+/) ?? [];
  const [first, setFirst] = useState(() => user?.legalName?.first ?? (shared.length >= 2 ? shared.slice(0, -1).join(' ') : ''));
  const [last, setLast] = useState(() => user?.legalName?.last ?? (shared.length >= 2 ? shared[shared.length - 1]! : ''));
  const [birthday, setBirthday] = useState(user?.dateOfBirth ?? '');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const lastRef = useRef<HTMLInputElement>(null);
  const birthdayRef = useRef<HTMLInputElement>(null);
  const max = latestAdultBirthday();

  useEffect(() => {
    const t = setTimeout(() => (first === '' ? firstRef.current : last === '' ? lastRef.current : birthday === '' ? birthdayRef.current : null)?.focus(), 250);
    return () => clearTimeout(t);
  }, []);

  const tooYoung = birthday !== '' && /^\d{4}-\d{2}-\d{2}$/.test(birthday) && birthday > max;
  const canSave = first.trim() !== '' && last.trim() !== '' && isAdultBirthday(birthday);

  const save = async () => {
    setError(null);
    setWorking(true);
    try {
      const { user: updated } = await api.updateProfile({ legalFirstName: first.trim(), legalLastName: last.trim(), dateOfBirth: birthday });
      app.updateUser(updated);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setWorking(false);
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
      <p className="addr-intro">We check these against your ID before your first withdrawal.</p>
      <div className="addr-group">
        <h2 className="eyebrow ig-header addr-header">Legal name</h2>
        <div className="ig-section">
          <div className="ig-row ig-field">
            <input
              ref={firstRef}
              className="ig-input"
              placeholder="First name"
              aria-label="First name"
              autoComplete="given-name"
              autoCapitalize="words"
              autoCorrect="off"
              enterKeyHint="next"
              value={first}
              onChange={(e) => setFirst(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  lastRef.current?.focus();
                }
              }}
            />
          </div>
          <div className="ig-row ig-field">
            <input
              ref={lastRef}
              className="ig-input"
              placeholder="Last name"
              aria-label="Last name"
              autoComplete="family-name"
              autoCapitalize="words"
              autoCorrect="off"
              enterKeyHint="next"
              value={last}
              onChange={(e) => setLast(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  birthdayRef.current?.focus();
                }
              }}
            />
          </div>
        </div>
        <p className="ig-footer">Must match your ID.</p>
      </div>
      <div className="addr-group">
        <h2 className="eyebrow ig-header addr-header">Birthday</h2>
        <div className="ig-section">
          <label className="ig-row ig-field">
            <input
              ref={birthdayRef}
              className="ig-input"
              type="date"
              aria-label="Birthday"
              autoComplete="bday"
              min={EARLIEST_BIRTHDAY}
              max={max}
              value={birthday}
              onChange={(e) => setBirthday(e.target.value)}
            />
          </label>
        </div>
        {tooYoung ? (
          <p className="ig-footer addr-error" role="alert">
            <ExclamationCircleIcon size={14} />
            <span>You must be 18 or older.</span>
          </p>
        ) : (
          <p className="ig-footer">You must be 18 or older.</p>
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
          Continue
        </PrimaryButton>
      </div>
    </form>
  );
}
