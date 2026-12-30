/**
 * OWNER: wallet. One-tap Apple Pay (Safari) or Google Pay (Chrome) in the Add funds sheet, on Whop's
 * payment request: no checkout form. Loaded lazily by DepositSheet.
 *
 * Browsers only open a wallet sheet inside the tap itself, so the total is priced first: the server
 * quotes the amount at the player's home address (POST /wallet/deposit/quote; the player pays the
 * sales tax on top, its own line in the sheet), and the sheet shows exactly that. On the tap: the sheet, then the deposit, then the server charges
 * the sheet's token at the quote. Whop's webhook credits the deposit, as for the checkout.
 *
 * Shows nothing when no wallet can pay here (or the quote is refused, e.g. before the first
 * deposit's details): the card checkout below it is the way then.
 */
import { useEffect, useRef, useState } from 'react';
import { isWalletCancel } from '../../lib/walletCancel';
import { WhopElements, useWhop } from '@whop/elements-react';
import type { Whop } from '@whop/elements';
import { ApiError, api, newChargeId } from '../../api/client';
import { reportPayProblem } from '../../app/problems';
import type { Cents } from '../../lib/money';
import { chargeMayHaveGoneThrough, isUnknownWalletStatus, mayNeedStep, walletPayState } from '../../lib/walletPayStatus';
import { WHOP_ENVIRONMENT, whop } from './whopLoader';

type Wallet = 'apple_pay' | 'google_pay';
type PaymentRequestResource = ReturnType<Whop['payments']['paymentRequest']['create']>;

export interface WalletPayProps {
  amount: Cents;
  /** Changes when the sheet wants a fresh quote (the first deposit's details were just saved). */
  priceRound?: number;
  email?: string;
  disabled: boolean;
  /** Whether a wallet button is showing, so the sheet can make the card the second choice. */
  onAvailable: (shown: boolean) => void;
  /** The sheet is up: the deposit sheet locks. */
  onStart: () => void;
  /** Make (or reuse) the pending deposit for this amount; resolves with its id. */
  createDeposit: () => Promise<string>;
  /** The charge is about to be sent: kept on this device from here, so a reload mid-charge never forgets it. */
  onCharge: (depositId: string, chargeId: string) => void;
  /**
   * Charged, or maybe charged: wait for the webhook to credit this deposit, and never invite a
   * second payment meanwhile. `unconfirmed`: no clear answer (timed out, our server failed); the
   * charge may have gone through. `processing`: Whop's status isn't final yet.
   */
  onPaid: (depositId: string, how?: 'unconfirmed' | 'processing') => void;
  /**
   * Not charged. null: the player closed the sheet, so nothing to say. `newDeposit`: the server may
   * not know yet that this one was declined, so the next try needs a deposit of its own.
   */
  onFail: (message: string | null, newDeposit?: boolean) => void;
}

const DECLINED = 'That payment didn’t go through. Try again or pay by card.';
/** Quotes lapse after a while: price again before then. */
const REPRICE_MS = 10 * 60_000;

export default function WalletPay(props: WalletPayProps) {
  return (
    <WhopElements elements={whop()} environment={WHOP_ENVIRONMENT} skipPixel onLoadError={(err) => reportPayProblem('whop_load', err instanceof Error ? err.message : String(err))}>
      <WalletButton {...props} />
    </WhopElements>
  );
}

interface Ready {
  request: PaymentRequestResource;
  type: Wallet;
  quoteId: string;
  amount: Cents;
  art: { color: string; image: string } | null;
}

function WalletButton({ amount, priceRound = 0, email, disabled, onAvailable, onStart, createDeposit, onCharge, onPaid, onFail }: WalletPayProps) {
  const w = useWhop();
  const [ready, setReady] = useState<Ready | null>(null);
  // Bumped to price again: a quote is used once, and lapses.
  const [round, setRound] = useState(0);
  // Google Pay's logo that didn't load (blocked, offline): the button says its name instead, never a blank bar.
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const pricedOnce = useRef(false);

  useEffect(() => {
    if (!w) return;
    let live = true;
    // The button on screen stays (disabled while it's re-priced), so a new amount doesn't take it
    // away and bring it back, swapping the sheet's buttons and moving its edge twice per tap.
    // Wait for the amount to settle (typing a custom amount) before pricing it; the first price
    // at once, so the button is up as soon as Whop's script is.
    const price = setTimeout(async () => {
      pricedOnce.current = true;
      try {
        const q = await api.depositQuote(amount.toString());
        const total = Number(q.totalCents);
        const tax = total - Number(amount);
        const request = w.payments.paymentRequest.create({
          accountId: q.accountId,
          currency: 'usd',
          amount: total,
          requestPayerEmail: !email,
          lineItems: [{ label: 'Wildcard balance', amount: Number(amount) }, ...(tax > 0 ? [{ label: 'Sales tax', amount: tax }] : [])],
        });
        const can = await request.canMakePayment({ types: ['apple_pay', 'google_pay'] });
        const order = (can.order ?? ['apple_pay', 'google_pay']).filter((t): t is Wallet => t === 'apple_pay' || t === 'google_pay');
        const type = order.find((t) => (t === 'apple_pay' ? can.applePay : can.googlePay));
        if (!live) return;
        if (!type) return setReady(null);
        setReady({ request, type, quoteId: q.quoteId, amount, art: can.wallets?.[type]?.button?.dark ?? null });
      } catch (e) {
        // The server declining to quote (details not on file yet, signed out) is the card's turn.
        // Anything else is Whop's or the browser's payment code failing: ops hear of it.
        if (!(e instanceof ApiError)) reportPayProblem('wallet_setup', describe(e));
        if (live) setReady(null);
      }
    }, pricedOnce.current ? 350 : 0);
    const reprice = setTimeout(() => setRound((r) => r + 1), REPRICE_MS);
    return () => {
      live = false;
      clearTimeout(price);
      clearTimeout(reprice);
    };
  }, [w, amount, email, round, priceRound]);

  const shown = ready !== null;
  /** Priced for another amount: on screen, but not tappable until the new quote lands. */
  const stale = ready !== null && ready.amount !== amount;
  useEffect(() => {
    // In braces: whatever the callback returns must not become this effect's cleanup.
    onAvailable(shown);
  }, [shown, onAvailable]);
  if (!shown || !ready) return null;

  /** Whop's answer to the charge: paid, declined, or not final yet (in flight: watched, never paid twice). */
  const settle = async (depositId: string, res: { status: string; clientSecret: string | null }) => {
    let status = res.status;
    if (isUnknownWalletStatus(status)) reportPayProblem('wallet_sheet', `${ready.type}: unknown payment status ${String(status).slice(0, 40)}`);
    // A step left for the bank (3-D Secure): in a dialog here, or a page that returns to /wallet/return.
    if (mayNeedStep(status) && res.clientSecret && w) {
      try {
        const next = await w.payments.handleNextAction({ clientSecret: res.clientSecret, returnUrl: `${window.location.origin}/wallet/return` });
        if (next.redirected) return;
        status = next.status;
        if (isUnknownWalletStatus(status)) reportPayProblem('wallet_sheet', `${ready.type}: unknown payment status ${String(status).slice(0, 40)}`);
      } catch (e) {
        // The payment exists and may still go through (Whop: "the payment stays pending").
        reportPayProblem('wallet_sheet', `${ready.type}: next action: ${describe(e)}`);
        return onPaid(depositId, 'processing');
      }
    }
    const state = walletPayState(status);
    if (state === 'paid') return onPaid(depositId);
    if (state === 'declined') return onFail(DECLINED, walletPayState(res.status) !== 'declined');
    return onPaid(depositId, 'processing');
  };

  const tap = () => {
    if (disabled || stale) return;
    // First thing in the tap, before any await: the browser refuses a sheet opened later.
    const sheet = ready.request.show(ready.type, email ? { email } : undefined);
    onStart();
    void (async () => {
      let ctok: string;
      try {
        ctok = (await sheet).ctok;
      } catch (e) {
        if (isWalletCancel(e)) return onFail(null);
        reportPayProblem('wallet_sheet', `${ready.type}: ${describe(e)}`);
        return onFail('The wallet didn’t open. Pay by card instead.');
      } finally {
        // The quote is spent (or the sheet closed): price again for the next tap.
        setRound((r) => r + 1);
      }
      let depositId: string;
      try {
        depositId = await createDeposit();
      } catch (e) {
        // Nothing charged yet: the deposit wasn't made.
        return onFail(e instanceof Error ? e.message : DECLINED);
      }
      let res: { status: string; clientSecret: string | null };
      const chargeId = newChargeId();
      onCharge(depositId, chargeId);
      try {
        res = await api.payDepositWithWallet(depositId, ready.quoteId, ctok, chargeId);
      } catch (e) {
        // A clear refusal (declined, a quote that lapsed, busy): nothing was charged.
        if (!chargeMayHaveGoneThrough(e instanceof ApiError ? e.status : null, e instanceof ApiError ? e.code : null)) return onFail(e instanceof Error ? e.message : DECLINED);
        // No answer, or our side failed after the charge went out: maybe charged. Watch for the
        // credit, never invite a second payment. The server tells ops of its own failures; a reply
        // lost on the way here only this browser sees.
        if (!(e instanceof ApiError && e.code === 'PAYMENT_UNCONFIRMED')) reportPayProblem('wallet_sheet', `${ready.type}: charge unanswered: ${describe(e)}`);
        return onPaid(depositId, 'unconfirmed');
      }
      await settle(depositId, res);
    })();
  };

  if (ready.type === 'apple_pay') {
    // Safari draws Apple's own button.
    return <button type="button" className="wallet-pay apple-pay" aria-label="Pay with Apple Pay" disabled={disabled} aria-disabled={stale || undefined} onClick={tap} />;
  }
  const art = ready.art && ready.art.image !== failedArt ? ready.art : null;
  return (
    <button type="button" className="wallet-pay google-pay" aria-label="Pay with Google Pay" disabled={disabled} aria-disabled={stale || undefined} onClick={tap} style={art ? { background: art.color } : undefined}>
      {art ? (
        <img
          src={art.image}
          alt=""
          onError={() => {
            reportPayProblem('wallet_art', art.image.split(/[?#]/)[0]);
            setFailedArt(art.image);
          }}
        />
      ) : (
        'Google Pay'
      )}
    </button>
  );
}

/** An error's code and words, for the report. */
function describe(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  const message = e instanceof Error ? e.message : String(e);
  return (typeof code === 'string' && code ? `${code}: ${message}` : message).slice(0, 280);
}

