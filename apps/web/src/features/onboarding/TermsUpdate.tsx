/**
 * Port of TermsUpdateView (apps/ios/Rip/Features/Onboarding/TermsUpdate.swift): the Terms changed
 * since the user accepted them (`user.termsCurrent` false), so the app asks again before anything
 * else. Buying packs and adding funds are refused server-side (TERMS_REQUIRED) until they accept.
 */
import { useState } from 'react';
import { api } from '../../api/client';
import { useApp } from '../../app/model';
import { PrimaryButton, SecondaryButton } from '../../design/components';
import { LINKS } from '../auth/links';

export default function TermsUpdate() {
  const app = useApp();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = async () => {
    setWorking(true);
    setError(null);
    try {
      const res = await api.acceptTerms();
      app.updateUser(res.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="center-screen">
      <main className="unavailable terms-update">
        <img src="/img/card.webp" alt="" width={44} height={54} />
        <h1>We updated our Terms</h1>
        <p>
          Read the new{' '}
          <a href={LINKS.terms} target="_blank" rel="noopener noreferrer">
            Terms of Service
          </a>{' '}
          and accept them to keep playing.
        </p>
        {error && (
          <p className="negative" role="alert">
            {error}
          </p>
        )}
        <PrimaryButton loading={working} onClick={() => void accept()}>
          I'm 18 or older and accept
        </PrimaryButton>
        <SecondaryButton onClick={() => void app.signOut()}>Sign out</SecondaryButton>
      </main>
    </div>
  );
}
