/**
 * Port of apps/ios/Rip/Features/Onboarding/EligibilityStep.swift, the only form in sign-up: the
 * state you live in (availability varies by state) and one switch for 18+ and the Terms. Name,
 * birthday and street address wait until they're needed.
 */
import { useId, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { User } from '../../api/types';
import { useApp } from '../../app/model';
import { PrimaryButton } from '../../design/components';
import { stateName, US_STATES } from '../../lib/rules';
import { ExclamationCircleFill } from '../auth/icons';
import { LINKS } from '../auth/links';
import { UpDownChevron } from './icons';

export function EligibilityStep({ onSaved }: { onSaved: (user: User) => void }) {
  const { user } = useApp();
  // Resume with what's saved: the declared state, else the address's.
  const [region, setRegion] = useState(() => user?.homeRegion ?? user?.address?.region ?? '');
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
      <main className="ob-form">
        <h1 className="ob-large-title">Before you play</h1>

        <section className="form-section">
          <h2 className="form-header" id={`${stateId}-h`}>
            Where do you live?
          </h2>
          <div className="form-group">
            <label className="form-row form-picker" htmlFor={stateId}>
              <span>State</span>
              <span className="form-picker-value" aria-hidden="true">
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
            <p className="form-footer negative" id={`${stateId}-f`} role="alert">
              <ExclamationCircleFill size={13} />
              <span>{regionError}</span>
            </p>
          ) : (
            <p className="form-footer" id={`${stateId}-f`}>
              Availability varies by state.
            </p>
          )}
        </section>

        <section className="form-section">
          <div className="form-group">
            <label className="form-row form-toggle" htmlFor={termsId}>
              <span>I'm 18 or older and agree to the Terms and Privacy Policy</span>
              <input id={termsId} type="checkbox" role="switch" className="switch" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            </label>
          </div>
          <p className="form-footer">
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
          <section className="form-section">
            <div className="form-group">
              <p className="form-row form-error" role="alert">
                <ExclamationCircleFill size={15} />
                <span>{error}</span>
              </p>
            </div>
          </section>
        )}
      </main>

      <footer className="ob-footer">
        <PrimaryButton type="button" loading={working} disabled={!region || !accepted || working} onClick={() => void save()}>
          Continue
        </PrimaryButton>
      </footer>
    </>
  );
}
