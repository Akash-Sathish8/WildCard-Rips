/**
 * OWNER: wallet. Port of IdentityDetailsSheet (apps/ios/Rip/Features/Wallet/IdentityDetails.swift):
 * sign-up skips the legal name, birthday and home address, so the first deposit (or, for older
 * accounts, the ID check) asks for whatever is missing (IDENTITY_DETAILS_REQUIRED), then carries on.
 */
import { useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react';
import { api } from '../../api/client';
import { GlassButton, PrimaryButton, Sheet, SheetBar, useWhenSheetSettles } from '../../design/components';
import { useApp } from '../../app/model';
import { AddressForm } from '../shipping/AddressForm';
import { ExclamationCircleIcon } from './icons';
import { EARLIEST_BIRTHDAY, birthdayDigits, birthdayIso, formatBirthday, latestAdultBirthday, type IdentityDetail } from './identityDetails';
import '../shipping/shipping.css';
import './wallet.css';

export interface IdentityDetailsSheetProps {
  open: boolean;
  /** What to ask for; null while closed. */
  missing: IdentityDetail[] | null;
  /** What it's for ("Deuce, $25.00."), in front of why. */
  lead?: string;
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

/**
 * Everything on one page with one button. It was two full screens in a row, straight after "Pay":
 * the second came as a surprise (first five minutes walk, 2026-12-27).
 */
function DetailsBody({ missing, lead, onClose, onDone }: IdentityDetailsSheetProps & { missing: IdentityDetail[] }) {
  const app = useApp();
  // As asked when it opened: saving the name updates the user, not the page.
  const needsAbout = missing.includes('name') || missing.includes('birthday');
  const needsAddress = missing.includes('address');
  const about = useRef<AboutYouHandle>(null);

  return (
    <>
      <SheetBar
        className="wallet-bar"
        title={!needsAddress ? 'About you' : needsAbout ? 'Your details' : 'Home address'}
        leading={<GlassButton onClick={onClose}>Cancel</GlassButton>}
      />
      <div className="ship-address">
        {/* Why, first: asked out of nowhere before a first payment, it read as a grab. */}
        <p className="ios-sheet-note identity-why" data-testid="identity-why">
          {lead ? `${lead} ` : ''}
          {IDENTITY_WHY}
        </p>
        {needsAddress ? (
          <AddressForm
            askRecipient={false}
            lead={needsAbout ? <AboutYouFields ref={about} /> : undefined}
            saveLead={needsAbout ? () => about.current!.save() : undefined}
            onSaved={(user) => {
              app.updateUser(user);
              onDone();
            }}
          />
        ) : (
          <AboutYouForm onSaved={onDone} />
        )}
      </div>
    </>
  );
}

/** One line on why these are asked. */
export const IDENTITY_WHY = 'Asked once, for card payments and withdrawals.';

/** A name as on an ID: letters (any alphabet), spaces, hyphens, apostrophes and periods. */
const NAME_RE = /^[\p{L}\p{M}' .’-]+$/u;

interface AboutYouHandle {
  /** Checks and saves; false (and the first problem focused) when something is missing. Throws what the API said. */
  save: () => Promise<boolean>;
}

/** Legal name and birthday on their own, for an account whose address is already saved. */
function AboutYouForm({ onSaved }: { onSaved: () => void }) {
  const fields = useRef<AboutYouHandle>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    setWorking(true);
    try {
      if (await fields.current!.save()) onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setWorking(false);
    }
  };
  return (
    <form
      className="addr-form about-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!working) void save();
      }}
    >
      <AboutYouFields ref={fields} />
      {error && (
        <p className="fld-banner" role="alert">
          <ExclamationCircleIcon size={16} />
          <span>{error}</span>
        </p>
      )}
      <div className="addr-footer">
        <PrimaryButton type="submit" loading={working}>
          Continue
        </PrimaryButton>
      </div>
    </form>
  );
}

/** Legal name and birthday, as on ID (PUT /me/profile). Port of AboutYouStep.swift. */
function AboutYouFields({ ref }: { ref: Ref<AboutYouHandle> }) {
  const app = useApp();
  const user = app.user;
  const shared = user?.displayName?.trim().split(/\s+/) ?? [];
  const [first, setFirst] = useState(() => user?.legalName?.first ?? (shared.length >= 2 ? shared.slice(0, -1).join(' ') : ''));
  const [last, setLast] = useState(() => user?.legalName?.last ?? (shared.length >= 2 ? shared[shared.length - 1]! : ''));
  const [digits, setDigits] = useState(() => birthdayDigits(user?.dateOfBirth ?? ''));
  // Errors show once a field is left or Continue is pressed, never while typing.
  const [touched, setTouched] = useState({ first: false, last: false, birthday: false });
  /** What the server already has from this page: a second try (the address was refused) doesn't send it again. */
  const saved = useRef('');
  const firstRef = useRef<HTMLInputElement>(null);
  const lastRef = useRef<HTMLInputElement>(null);
  const birthdayRef = useRef<HTMLInputElement>(null);

  const whenSettled = useWhenSheetSettles();
  useEffect(() => whenSettled(() => (first === '' ? firstRef.current : last === '' ? lastRef.current : digits === '' ? birthdayRef.current : null)?.focus({ preventScroll: true })), []);

  const birthday = birthdayIso(digits);
  const problems = {
    first: first.trim() === '' ? 'Enter your first name.' : !NAME_RE.test(first.trim()) ? 'Use letters as on your ID.' : null,
    last: last.trim() === '' ? 'Enter your last name.' : !NAME_RE.test(last.trim()) ? 'Use letters as on your ID.' : null,
    birthday:
      digits.length === 0
        ? 'Enter your date of birth.'
        : digits.length < 8
          ? 'Enter the full date.'
        : !isRealDate(birthday) || birthday < EARLIEST_BIRTHDAY
          ? 'Enter a real date.'
          : birthday > latestAdultBirthday()
            ? 'You must be 18 or older.'
            : null,
  };
  const shown = (k: keyof typeof problems) => (touched[k] ? problems[k] : null);

  useImperativeHandle(ref, () => ({
    save: async () => {
      setTouched({ first: true, last: true, birthday: true });
      const firstBad = problems.first ? firstRef : problems.last ? lastRef : problems.birthday ? birthdayRef : null;
      if (firstBad) {
        firstBad.current?.focus();
        return false;
      }
      const profile = { legalFirstName: first.trim(), legalLastName: last.trim(), dateOfBirth: birthday };
      if (JSON.stringify(profile) === saved.current) return true;
      const { user: updated } = await api.updateProfile(profile);
      saved.current = JSON.stringify(profile);
      app.updateUser(updated);
      return true;
    },
  }));

  const next = (to: RefObject<HTMLInputElement | null>) => (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      to.current?.focus();
    }
  };

  return (
    <div className="about-fields">
      <div className="fld-pair">
        <Field label="First name" error={shown('first')}>
          {(props) => (
            <input
              {...props}
              ref={firstRef}
              autoComplete="given-name"
              maxLength={60}
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              value={first}
              onChange={(e) => setFirst(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, first: true }))}
              onKeyDown={next(lastRef)}
            />
          )}
        </Field>
        <Field label="Last name" error={shown('last')}>
          {(props) => (
            <input
              {...props}
              ref={lastRef}
              autoComplete="family-name"
              maxLength={60}
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              value={last}
              onChange={(e) => setLast(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, last: true }))}
              onKeyDown={next(birthdayRef)}
            />
          )}
        </Field>
      </div>
      <p className="fld-hint">As shown on your ID.</p>
      <Field label="Birthday" error={shown('birthday')} hint="You must be 18 or older.">
        {(props) => (
          <input
            {...props}
            ref={birthdayRef}
            inputMode="numeric"
            autoComplete="bday"
            placeholder="MM / DD / YYYY"
            enterKeyHint="done"
            value={formatBirthday(digits)}
            onChange={(e) => {
              const typed = birthdayDigits(e.target.value);
              // Backspace over a " / " leaves the digits as they were: take the digit before it.
              const deleting = e.target.value.length < formatBirthday(digits).length;
              setDigits(deleting && typed === digits ? digits.slice(0, -1) : typed);
            }}
            onBlur={() => setTouched((t) => ({ ...t, birthday: digits !== '' || t.birthday }))}
          />
        )}
      </Field>
    </div>
  );
}

const isRealDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

/** A labelled text field: label above, the input, then an error (or a hint) under it. */
function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error: string | null;
  hint?: string;
  children: (props: { id: string; className: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="fld" data-invalid={error ? '' : undefined}>
      <label className="fld-label" htmlFor={id}>
        {label}
      </label>
      {children({ id, className: 'fld-input', 'aria-invalid': !!error, 'aria-describedby': note ? `${id}-note` : undefined })}
      {note ? (
        <p id={`${id}-note`} className={error ? 'fld-hint fld-error' : 'fld-hint'} role={error ? 'alert' : undefined}>
          {error ? <ExclamationCircleIcon size={14} /> : null}
          <span>{note}</span>
        </p>
      ) : null}
    </div>
  );
}
