/**
 * Port of apps/ios/Rip/Features/Wallet/Withdraw.swift: the ID check before the first withdrawal,
 * and the withdrawal itself. Shown only while `withdrawalsEnabled`.
 */
import { useState } from 'react';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import { GlassButton, PrimaryButton, Sheet, SheetBar } from '../../design/components';
import { useApp } from '../../app/model';
import { cents, formatMoney, parseMoney, type Cents } from '../../lib/money';
import { BankIcon } from './icons';
import { openHosted } from './ui';
import './wallet.css';

const MIN_WITHDRAWAL: Cents = 1_000n;

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/**
 * Before the first withdrawal: says what's coming, then Whop's hosted ID check (photo ID and a
 * selfie) opens in a new tab, prefilled with the sign-up details.
 */
export function IdentitySheet({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: () => Promise<string | null> }) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setWorking(true);
    const err = await onSubmit();
    setWorking(false);
    setError(err);
    if (err === null) onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} label="Verify your ID" detent="medium">
      <div className="ios-sheet">
        <SheetBar className="wallet-bar" title="Verify your ID" leading={<GlassButton onClick={onClose}>Cancel</GlassButton>} />
        <form
          className="ios-sheet-body"
          onSubmit={(e) => {
            e.preventDefault();
            if (!working) void submit();
          }}
        >
          <p className="t-subheadline secondary" style={{ margin: 0 }}>
            We check your ID once, before your first withdrawal. Have your driver’s license or passport ready; it takes a couple of minutes.
          </p>
          {error && (
            <p className="ios-sheet-error" role="alert">
              {error}
            </p>
          )}
          <div className="spacer" />
          <p className="t-footnote tertiary" style={{ margin: 0 }}>
            Checked by Whop, our payments partner, in a new tab.
          </p>
          <PrimaryButton type="submit" loading={working}>
            Continue
          </PrimaryButton>
        </form>
      </div>
    </Sheet>
  );
}

/** How much to cash out. Only money that has been played (and sell-backs) can go. */
export function WithdrawSheet({ open, onClose, withdrawable, destination }: { open: boolean; onClose: () => void; withdrawable: Cents; destination: string }) {
  const app = useApp();
  const [text, setText] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [key, setKey] = useState(() => newIdempotencyKey('withdraw'));

  const amount = parseMoney(text) ?? withdrawable;
  const allowed = amount >= MIN_WITHDRAWAL && amount <= withdrawable;

  const changeAccount = async () => {
    try {
      const url = await api.payoutAccountLinkURL();
      onClose();
      openHosted(url);
    } catch (e) {
      setError(message(e));
    }
  };

  const submit = async () => {
    setWorking(true);
    setError(null);
    try {
      const res = await api.withdraw(amount.toString(), key);
      app.applyBalance(cents(res.balanceCents));
      setDone(true);
    } catch (e) {
      // The same key is replayed on a retry; a definite refusal changed nothing, so the next try is new.
      if (e instanceof ApiError && e.isDefiniteRefusal) setKey(newIdempotencyKey('withdraw'));
      setError(message(e));
    }
    setWorking(false);
  };

  return (
    <Sheet open={open} onClose={onClose} label="Withdraw" detent="medium">
      <div className="ios-sheet">
        <SheetBar className="wallet-bar" title="Withdraw" leading={<GlassButton onClick={onClose}>Cancel</GlassButton>} />
        <form
          className="ios-sheet-body"
          onSubmit={(e) => {
            e.preventDefault();
            if (allowed && !working && !done) void submit();
          }}
        >
          <div>
            <p className="t-value" style={{ margin: 0 }}>
              {formatMoney(amount)}
            </p>
            <p className="t-subheadline secondary" style={{ margin: '20px 0 0' }}>
              Up to {formatMoney(withdrawable)}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BankIcon size={18} />
            <span className="t-subheadline" style={{ flex: 1 }}>
              {destination}
            </span>
            <button type="button" className="t-subheadline" disabled={working || done} onClick={() => void changeAccount()}>
              Change
            </button>
          </div>
          <input
            className="field-card"
            inputMode="decimal"
            placeholder="Amount"
            aria-label="Amount"
            value={text}
            disabled={working || done}
            onChange={(e) => {
              setText(e.target.value);
              setKey(newIdempotencyKey('withdraw'));
              setError(null);
            }}
          />
          {error ? (
            <p className="ios-sheet-error" role="alert">
              {error}
            </p>
          ) : text !== '' && amount < MIN_WITHDRAWAL ? (
            <p className="ios-sheet-note">Minimum $10.00</p>
          ) : null}
          <div className="spacer" />
          {done ? (
            <>
              <p className="ios-sheet-note">Requested. We’ll send it within a few business days.</p>
              <PrimaryButton type="button" onClick={onClose}>
                Done
              </PrimaryButton>
            </>
          ) : (
            <PrimaryButton type="submit" loading={working} disabled={!allowed}>
              Withdraw {formatMoney(amount)}
            </PrimaryButton>
          )}
        </form>
      </div>
    </Sheet>
  );
}
