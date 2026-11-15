/**
 * OWNER: wallet. Port of DepositSheet (apps/ios/Rip/Features/Wallet/WalletView.swift): presets and a
 * custom amount, POST /wallet/deposit, then Coinflow's hosted checkout as a full-page redirect
 * (back at /wallet/return). The fake provider settles on the spot.
 */
import { useEffect, useRef, useState } from 'react';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import { GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { useApp } from '../../app/model';
import { MAX_DEPOSIT, MIN_DEPOSIT, cents, formatMoney, formatMoneyCompact, parseMoney, type Cents } from '../../lib/money';
import { savePendingDeposit } from './pendingDeposit';
import './wallet.css';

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
  /** Where /wallet/return should send the user after Coinflow, e.g. the pack page to resume "Pay and open". */
  resumeTo?: string;
  /** The sheet's title. Default "Add funds" (PackDetailView passes the pack's name with fixedAmount). */
  title?: string;
}

const PRESETS: Cents[] = [2_500n, 5_000n, 10_000n, 25_000n];
const FAILED = 'That payment didn’t go through. Try again.';

export function DepositSheet(props: DepositSheetProps) {
  // A fresh sheet (amount, key, errors) every time it opens, like a SwiftUI sheet's @State.
  return (
    <Sheet open={props.open} onClose={props.onClose} onExited={props.onExited} label={props.title ?? 'Add funds'} detent="medium">
      <div className="ios-sheet">
        <DepositBody {...props} />
      </div>
    </Sheet>
  );
}

function DepositBody({ onClose, fixedAmount, note, onPaid, resumeTo, title = 'Add funds' }: DepositSheetProps) {
  const app = useApp();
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
          if (!res.checkoutUrl) return await waitForCredit(res.deposit.id);
          // Coinflow binds the link to this browser's IP: open it here, full page. /wallet/return picks it up.
          savePendingDeposit({ depositId: res.deposit.id, resumeTo: resumeTo ?? '/wallet' });
          window.location.assign(res.checkoutUrl);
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
