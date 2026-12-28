/**
 * Inside Instagram, TikTok and the like: a way out to the phone's own browser, before signing up or
 * paying (an account made here isn't signed in there). It tries to open the browser itself; when the
 * app won't let it, the link is already copied and it says what to do. Nothing in a real browser.
 */
import { useEffect, useRef, useState } from 'react';
import { SecondaryButton } from '../../design/components';
import { withCreator } from '../../lib/creator';
import { browserName, browserUrl, IN_APP } from './inApp';
import './openInBrowser.css';

/** Still here this long after the tap: the app didn't open the browser. */
const STILL_HERE_MS = 1200;

/** Whose link they came by goes along in the address: Safari and Chrome know nothing of this browser. */
function carryCreator() {
  const to = withCreator(location.href);
  if (to !== location.href) history.replaceState(history.state, '', to);
}

export function OpenInBrowser({ paying = false }: { /** On the payment itself: already signed in here. */ paying?: boolean }) {
  const [step, setStep] = useState<'offer' | 'copied' | 'manual'>('offer');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The app's own ••• menu opens the address as it is, and moving around the site drops ?c= from it.
  useEffect(() => {
    if (IN_APP) carryCreator();
  }, []);
  if (!IN_APP) return null;
  const name = browserName(navigator.userAgent);
  const pay = name === 'Safari' ? 'Apple Pay' : 'Google Pay';
  const why = paying ? `${pay} works there. You’ll sign in again.` : `${pay} and one-tap sign-in work there.`;

  const open = async () => {
    carryCreator();
    // Asked for in the tap itself: some of these apps allow the clipboard only then.
    const copying = navigator.clipboard?.writeText(location.href).then(
      () => true,
      () => false,
    );
    const to = browserUrl(navigator.userAgent, location.href);
    if (to) location.href = to;
    const copied = (await copying) ?? false;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => document.visibilityState === 'visible' && setStep(copied ? 'copied' : 'manual'), to ? STILL_HERE_MS : 0);
  };

  return (
    <div className="open-in" role="group" aria-label={`Open in ${name}`}>
      <p className="open-in-text" role="status">
        {step === 'offer' ? why : step === 'copied' ? `Link copied. Paste it in ${name}, or tap ••• here and open in browser.` : 'Tap ••• at the top, then open in browser.'}
      </p>
      <SecondaryButton type="button" compact onClick={() => void open()}>
        Open in {name}
      </SecondaryButton>
    </div>
  );
}
