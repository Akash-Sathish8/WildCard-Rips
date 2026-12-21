/**
 * OWNER: wallet. Whop's checkout embedded in the Add funds sheet. Loaded lazily (DepositSheet), so
 * Whop's hosted script only loads once someone actually pays.
 *
 * The checkout configuration (made by POST /wallet/deposit) fixes the amount and carries the
 * deposit id; the browser never asserts an amount. A finished checkout, and any off-site step such
 * as 3-D Secure, sends the tab to /wallet/return, which waits for the webhook to credit the deposit.
 *
 * A checkout that isn't up after CHECKOUT_READY_MS (Whop's script or its frame stalled) stops
 * spinning: it says so with Try again, and ops hear of it. It used to spin for good.
 */
import { useEffect, useState } from 'react';
import { Checkout, CheckoutElement, WhopElements } from '@whop/elements-react';
import { SecondaryButton } from '../../design/components';
import { reportPayProblem } from '../../app/problems';
import { WHOP_ENVIRONMENT as ENVIRONMENT, whop } from './whopLoader';

export interface WhopCheckoutProps {
  checkoutId: string;
  email?: string;
  /** The buyer finished paying (the redirect to /wallet/return follows). */
  onPaid: () => void;
}

/**
 * No "I'm buying on behalf of a company" box: players are people adding to their own balance. Whop
 * locks its VAT-ID collection on while it remits the tax, so the box is hidden by its part name.
 */
/** How long the checkout may take to show before the player is told and ops hear. */
export const CHECKOUT_READY_MS = 20_000;

const APPEARANCE = {
  theme: { appearance: 'dark', accentColor: 'green', grayColor: 'slate' },
  classes: { 'whop-CheckoutCompanyPurchase': { display: 'none' } },
} as const;

export default function WhopCheckout({ checkoutId, email, onPaid }: WhopCheckoutProps) {
  // Whop's script failed to load: its retry.
  const [failed, setFailed] = useState<(() => void) | null>(null);
  // The checkout didn't show in time, or failed to: Try again mounts a fresh one.
  const [stuck, setStuck] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [readyAttempt, setReadyAttempt] = useState(-1);
  const returnUrl = `${window.location.origin}/wallet/return`;
  const ready = readyAttempt === attempt;

  useEffect(() => {
    if (ready || stuck || failed) return;
    const t = setTimeout(() => {
      reportPayProblem('whop_load', `checkout not ready after ${CHECKOUT_READY_MS / 1000} s`);
      setStuck(true);
    }, CHECKOUT_READY_MS);
    return () => clearTimeout(t);
  }, [ready, stuck, failed, attempt]);

  return (
    <WhopElements
      elements={whop()}
      onLoadError={(err, retry) => {
        reportPayProblem('whop_load', err instanceof Error ? err.message : String(err));
        setFailed(() => retry);
      }}
      environment={ENVIRONMENT}
      skipPixel
      appearance={APPEARANCE}
    >
      {(failed || stuck) && (
        <div role="alert">
          <p className="ios-sheet-error">The checkout didn’t load. Check your connection.</p>
          <SecondaryButton
            type="button"
            compact
            onClick={() => {
              const retry = failed;
              setFailed(null);
              setStuck(false);
              setAttempt((a) => a + 1);
              retry?.();
            }}
          >
            Try again
          </SecondaryButton>
        </div>
      )}
      {!failed && !stuck && (
        <Checkout
          key={attempt}
          checkoutConfiguration={checkoutId}
          returnUrl={returnUrl}
          analytics={false}
          onComplete={(done) => {
            if (done.result === 'payment') onPaid();
          }}
          fallback={
            <div className="deposit-checkout-loading" aria-live="polite">
              <span className="spinner" aria-hidden="true" />
            </div>
          }
        >
          <CheckoutElement
            buyerEmail={email ?? ''}
            onReady={() => setReadyAttempt(attempt)}
            onError={(e) => {
              // The fallback would keep spinning: say so instead, and ops hear of it.
              reportPayProblem('whop_load', `checkout: ${e.code ? `${e.code}: ` : ''}${e.message}`);
              setStuck(true);
            }}
          />
        </Checkout>
      )}
    </WhopElements>
  );
}
