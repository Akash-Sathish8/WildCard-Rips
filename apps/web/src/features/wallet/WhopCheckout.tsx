/**
 * OWNER: wallet. Whop's checkout embedded in the Add funds sheet. Loaded lazily (DepositSheet), so
 * Whop's hosted script only loads once someone actually pays.
 *
 * The checkout configuration (made by POST /wallet/deposit) fixes the amount and carries the
 * deposit id; the browser never asserts an amount. A finished checkout, and any off-site step such
 * as 3-D Secure, sends the tab to /wallet/return, which waits for the webhook to credit the deposit.
 */
import { useMemo, useState } from 'react';
import { Checkout, CheckoutElement, WhopElements } from '@whop/elements-react';
import { loadWhop } from '@whop/elements';
import { SecondaryButton } from '../../design/components';

/** `sandbox` on staging and in development (test cards), `production` on app.ripwildcard.com. */
const ENVIRONMENT: 'production' | 'sandbox' = import.meta.env.VITE_WHOP_ENV === 'production' ? 'production' : 'sandbox';

let load: ReturnType<typeof loadWhop> | null = null;
/** One load of Whop's hosted SDK per page (`retry()` starts a fresh one after a failure). */
function whop() {
  load ??= loadWhop();
  return load;
}

export interface WhopCheckoutProps {
  checkoutId: string;
  email?: string;
  /** The buyer finished paying (the redirect to /wallet/return follows). */
  onPaid: () => void;
}

export default function WhopCheckout({ checkoutId, email, onPaid }: WhopCheckoutProps) {
  const [failed, setFailed] = useState<(() => void) | null>(null);
  const dark = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches, []);
  const returnUrl = `${window.location.origin}/wallet/return`;

  return (
    <WhopElements
      elements={whop()}
      onLoadError={(_err, retry) => setFailed(() => retry)}
      environment={ENVIRONMENT}
      skipPixel
      appearance={{ theme: { appearance: dark ? 'dark' : 'light', accentColor: 'gold', grayColor: 'sand' } }}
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
