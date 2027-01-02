/**
 * Port of apps/ios/Rip/Features/Onboarding/EligibilityStep.swift, the only form in sign-up: the
 * state you live in (availability varies by state) and one checkbox for 18+ and the Terms. Name,
 * birthday and street address wait until they're needed.
 */
import { useId, useState, type ReactNode } from 'react';
import { ApiError, api } from '../../api/client';
import type { User } from '../../api/types';
import { useApp } from '../../app/model';
import { PrimaryButton } from '../../design/components';
import { likelyState, stateName, US_STATES } from '../../lib/rules';
import { ExclamationCircleFill } from '../auth/icons';
import { LINKS } from '../auth/links';
import { UpDownChevron } from './icons';

export function EligibilityStep({ onSaved, notice }: { onSaved: (user: User) => void; /** Above the form: whose account this is, when that may surprise. */ notice?: ReactNode }) {
  const { user } = useApp();
  // Resume with what's saved: the declared state, else the address's, else where they are now.
  const [region, setRegion] = useState(() => user?.homeRegion ?? user?.address?.region ?? likelyState() ?? '');
  const [accepted, setAccepted] = useState(() => user?.termsAcceptedAt != null);
  const [regionError, setRegionError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const stateId = useId();
  const termsId = useId();

  const save = async () => {
    if (!region || !accepted || working) return;
    setError(null);
    setRegionError(null);
    setWorking(true);
    try {
      const res = await api.saveEligibility(region, accepted);
      onSaved(res.user);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REGION_BLOCKED') setRegionError(`Not available in ${stateName(region)} yet.`);
      else setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <>
      {/* Not a <main>: this is a sheet over a page that has one. */}
      <div className="ob-form">
        <h1 className="ob-large-title">Before you rip</h1>
        {notice}

        <section className="ob-form-section">
          <h2 className="eyebrow ob-form-header" id={`${stateId}-h`}>
            Where do you live?
          </h2>
          <div className="ob-form-group">
            <label className="ob-form-row ob-form-picker" htmlFor={stateId}>
              <span>State</span>
              <span className="ob-form-picker-value" aria-hidden="true">
                {region ? stateName(region) : 'Choose'}
                <UpDownChevron width={11} height={18.33} />
              </span>
              <select
                id={stateId}
                value={region}
                aria-invalid={regionError ? true : undefined}
                aria-describedby={`${stateId}-f`}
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
          </div>
          {regionError ? (
            <p className="ob-form-footer negative" id={`${stateId}-f`} role="alert">
              <ExclamationCircleFill size={13} />
              <span>{regionError}</span>
            </p>
          ) : (
            <p className="ob-form-footer" id={`${stateId}-f`}>
              Availability varies by state.
            </p>
          )}
        </section>

        <section className="ob-form-section">
          <div className="ob-form-group">
            <label className="ob-form-row ob-form-toggle ob-form-check" htmlFor={termsId}>
              {/* A real checkbox, drawn as one: the box leads, the agreement follows. */}
              <input id={termsId} type="checkbox" className="ob-check" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>I'm 18 or older and agree to the Terms and Privacy Policy</span>
            </label>
          </div>
          <p className="ob-form-footer">
            Read the{' '}
            <a href={LINKS.terms} target="_blank" rel="noopener noreferrer">
              Terms
            </a>{' '}
            and{' '}
            <a href={LINKS.privacy} target="_blank" rel="noopener noreferrer">
              Privacy Policy
            </a>
            .
          </p>
        </section>

        {error && (
          <section className="ob-form-section">
            <div className="ob-form-group">
              <p className="ob-form-row ob-form-error" role="alert">
                <ExclamationCircleFill size={15} />
                <span>{error}</span>
              </p>
            </div>
          </section>
        )}
      </div>

      <footer className="ob-footer">
        <PrimaryButton type="button" loading={working} disabled={!region || !accepted || working || regionError !== null} onClick={() => void save()}>
          Continue
        </PrimaryButton>
      </footer>
    </>
  );
}
