/**
 * OWNER: wallet. Whop's checkout embedded in the Add funds sheet. Loaded lazily (DepositSheet), so
 * Whop's hosted script only loads once someone actually pays.
 *
 * The checkout configuration (made by POST /wallet/deposit) fixes the amount and carries the
 * deposit id; the browser never asserts an amount. A finished checkout, and any off-site step such
 * as 3-D Secure, sends the tab to /wallet/return, which waits for the webhook to credit the deposit.
 */
import { useState } from 'react';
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
const APPEARANCE = {
  theme: { appearance: 'dark', accentColor: 'green', grayColor: 'slate' },
  classes: { 'whop-CheckoutCompanyPurchase': { display: 'none' } },
} as const;

export default function WhopCheckout({ checkoutId, email, onPaid }: WhopCheckoutProps) {
  const [failed, setFailed] = useState<(() => void) | null>(null);
  const returnUrl = `${window.location.origin}/wallet/return`;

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
      {failed && (
        <div role="alert">
          <p className="ios-sheet-error">The checkout didn’t load. Check your connection.</p>
          <SecondaryButton
            type="button"
            compact
            onClick={() => {
              const retry = failed;
              setFailed(null);
              retry();
            }}
          >
            Try again
          </SecondaryButton>
        </div>
      )}
      <Checkout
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
        <CheckoutElement buyerEmail={email ?? ''} />
      </Checkout>
    </WhopElements>
  );
}
