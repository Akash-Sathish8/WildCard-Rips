/**
 * OWNER: wallet. Port of DepositSheet (apps/ios/Rip/Features/Wallet/WalletView.swift): presets and a
 * custom amount, POST /wallet/deposit, then Whop's checkout embedded in the sheet (WhopCheckout).
 * Paying, or a 3-D Secure step, lands on /wallet/return, which waits for the credit. The fake
 * provider settles on the spot.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import { GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { useApp } from '../../app/model';
import { MAX_DEPOSIT, MIN_DEPOSIT, cents, formatMoney, formatMoneyCompact, parseMoney, type Cents } from '../../lib/money';
import { savePendingDeposit } from './pendingDeposit';
import './wallet.css';

// Only loads Whop's code (and its hosted script) once a checkout is shown.
const WhopCheckout = lazy(() => import('./WhopCheckout'));

export interface DepositSheetProps {
  open: boolean;
  onClose: () => void;
  /** Once it has finished animating away. */
  onExited?: () => void;
  /** "Pay $X and open": a fixed amount (no presets), with a note on how it's split. */
  fixedAmount?: Cents;
  note?: string;
  /** The deposit settled here (fake provider) with this new balance. */
  onPaid?: (balance: Cents) => void;
  /** Where /wallet/return should send the user after paying, e.g. the pack page to resume "Pay and open". */
  resumeTo?: string;
  /** The sheet's title. Default "Add funds" (PackDetailView passes the pack's name with fixedAmount). */
  title?: string;
}

const PRESETS: Cents[] = [2_500n, 5_000n, 10_000n, 25_000n];
const FAILED = 'That payment didn’t go through. Try again.';

export function DepositSheet(props: DepositSheetProps) {
  // The checkout needs the room: the sheet grows to the large detent while it shows.
  const [checkingOut, setCheckingOut] = useState(false);
  const { onExited } = props;
  // A fresh sheet (amount, key, errors) every time it opens, like a SwiftUI sheet's @State.
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      onExited={() => {
        setCheckingOut(false);
        onExited?.();
      }}
      label={props.title ?? 'Add funds'}
      detent={checkingOut ? 'large' : 'medium'}
    >
      <div className="ios-sheet">
        <DepositBody {...props} onCheckout={() => setCheckingOut(true)} />
      </div>
    </Sheet>
  );
}

function DepositBody({ onClose, fixedAmount, note, onPaid, resumeTo, title = 'Add funds', onCheckout }: DepositSheetProps & { onCheckout: () => void }) {
  const app = useApp();
  // Whop's checkout for this deposit, once the server has made it.
  const [checkout, setCheckout] = useState<{ id: string; depositId: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState<Cents>(fixedAmount ?? 10_000n);
  const [custom, setCustom] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paidAwaitingCredit, setPaidAwaitingCredit] = useState(false);
  // One key per amount: a retry of the same amount reuses it, so the server never takes it twice.
  const key = useRef(newIdempotencyKey('deposit'));
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const amountAllowed = amount >= MIN_DEPOSIT && amount <= MAX_DEPOSIT;

  const changeAmount = (next: Cents) => {
    if (next !== amount) key.current = newIdempotencyKey('deposit');
    setAmount(next);
    setError(null);
  };

  const fail = (msg: string) => {
    setWorking(false);
    setError(msg);
  };

  const finish = (balance: Cents) => {
    setWorking(false);
    app.applyBalance(balance);
    onPaid?.(balance);
    onClose();
  };

  /** Nothing left to pay on this deposit (paid on an earlier try): wait up to ~20 s for the credit. */
  const waitForCredit = async (id: string) => {
    setWorking(true);
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!alive.current) return;
      if (attempt > 0) await new Promise((r) => setTimeout(r, 1000));
      const res = await api.depositStatus(id).catch(() => null);
      if (!res) continue;
      if (res.deposit.status === 'succeeded') return finish(cents(res.balanceCents));
      if (res.deposit.status === 'failed') {
        key.current = newIdempotencyKey('deposit');
        return fail(FAILED);
      }
    }
    setWorking(false);
    setPaidAwaitingCredit(true);
    app.watchDeposit(id);
  };

  const submit = async () => {
    setWorking(true);
    setError(null);
    try {
      const res = await api.deposit(amount.toString(), key.current);
      switch (res.deposit.status) {
        case 'succeeded':
          return finish(cents(res.balanceCents));
        case 'pending':
          // Nothing to pay any more (an earlier try paid it): wait for the credit.
          if (!res.checkoutId) return await waitForCredit(res.deposit.id);
          // Paying ends on /wallet/return (a full page load), which resumes from here.
          savePendingDeposit({ depositId: res.deposit.id, resumeTo: resumeTo ?? '/wallet' });
          setWorking(false);
          setCheckout({ id: res.checkoutId, depositId: res.deposit.id });
          onCheckout();
          return;
        default:
          key.current = newIdempotencyKey('deposit');
          return fail(FAILED);
      }
    } catch (e) {
      if (e instanceof ApiError && e.isDefiniteRefusal) key.current = newIdempotencyKey('deposit');
      fail(e instanceof Error ? e.message : FAILED);
    }
  };

  const locked = working || paidAwaitingCredit;

  if (checkout) {
    return (
      <>
        <SheetBar className="wallet-bar" title={title} leading={<GlassButton onClick={onClose}>{paying ? 'Close' : 'Cancel'}</GlassButton>} />
        <div className="ios-sheet-body deposit-checkout">
          <p className="t-subheadline secondary" style={{ margin: 0 }}>
            {formatMoney(amount)} to your balance, plus sales tax where it applies.
          </p>
          <Suspense
            fallback={
              <div className="deposit-checkout-loading" aria-live="polite">
                <span className="spinner" aria-hidden="true" />
              </div>
            }
          >
            <WhopCheckout
              checkoutId={checkout.id}
              email={app.user?.email}
              onPaid={() => {
                setPaying(true);
                // The redirect to /wallet/return normally follows; keep watching in case it doesn't.
                app.watchDeposit(checkout.depositId);
              }}
            />
          </Suspense>
        </div>
      </>
    );
  }

  return (
    <>
      <SheetBar className="wallet-bar" title={title} leading={<GlassButton onClick={onClose}>Cancel</GlassButton>} />
      <form
        className="ios-sheet-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (!working && amountAllowed && !paidAwaitingCredit) void submit();
        }}
      >
        <p className="t-value deposit-amount" aria-live="polite">
          {formatMoney(amount)}
        </p>
        {note && <p className="t-subheadline secondary" style={{ margin: 0 }}>{note}</p>}
        {fixedAmount === undefined && (
          <>
            <div className="deposit-presets" role="group" aria-label="Amount">
              {PRESETS.map((p) => (
                <SecondaryButton
                  key={p.toString()}
                  type="button"
                  compact
                  disabled={locked}
                  aria-pressed={amount === p && custom === ''}
                  onClick={() => {
                    changeAmount(p);
                    setCustom('');
                  }}
                >
                  {formatMoneyCompact(p)}
                </SecondaryButton>
              ))}
            </div>
            <input
              className="field-card"
              inputMode="decimal"
              placeholder="Other amount"
              aria-label="Other amount"
              value={custom}
              disabled={locked}
              onChange={(e) => {
                setCustom(e.target.value);
                const c = parseMoney(e.target.value);
                if (c !== null) changeAmount(c);
              }}
            />
          </>
        )}
        {error ? (
          <p className="ios-sheet-error" role="alert">
            {error}
          </p>
        ) : custom !== '' && amount < MIN_DEPOSIT ? (
          <p className="ios-sheet-note">Minimum {formatMoney(MIN_DEPOSIT)}</p>
        ) : null}
        <div className="spacer" />
        {paidAwaitingCredit ? (
          <>
            <p className="ios-sheet-note">Paid. Your balance will update shortly.</p>
            <PrimaryButton type="button" onClick={onClose}>
              Done
            </PrimaryButton>
          </>
        ) : (
          <>
            {import.meta.env.DEV && <p className="t-footnote tertiary" style={{ margin: 0 }}>Test mode. No real card is charged.</p>}
            <PrimaryButton type="submit" loading={working} disabled={!amountAllowed}>
              {fixedAmount === undefined ? `Add ${formatMoney(amount)}` : `Pay ${formatMoney(amount)}`}
            </PrimaryButton>
          </>
        )}
      </form>
    </>
  );
}
