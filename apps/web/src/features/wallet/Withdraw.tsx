/**
 * Port of apps/ios/Rip/Features/Wallet/Withdraw.swift: the ID check before the first withdrawal,
 * and the withdrawal itself. Shown only while `withdrawalsEnabled`.
 */
import { useState } from 'react';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import { GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { useApp } from '../../app/model';
import { cents, formatMoney, parseMoney, type Cents } from '../../lib/money';
import { BankIcon } from './icons';
import { openHosted } from './ui';
import { Alert } from '../profile/DeleteAccount';
import type { PayoutMethod } from '../../api/types';
import './wallet.css';

const MIN_WITHDRAWAL: Cents = 1_000n;

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/** Coinflow runs it on the sign-up details plus the SSN's last four; some people then get its photo-ID page. */
export function IdentitySheet({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (ssn: string) => Promise<string | null> }) {
  const [ssn, setSsn] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^\d{4}$/.test(ssn);

  const submit = async () => {
    setWorking(true);
    const err = await onSubmit(ssn);
    setWorking(false);
    setError(err);
    if (err === null) onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} label="Verify your ID">
      <div className="ios-sheet">
        <SheetBar className="wallet-bar" title="Verify your ID" leading={<GlassButton onClick={onClose}>Cancel</GlassButton>} />
        <form
          className="ios-sheet-body"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !working) void submit();
          }}
        >
          <p className="t-subheadline secondary" style={{ margin: 0 }}>
            We check your ID once, before your first withdrawal.
          </p>
          <input
            className="input"
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Last 4 of your SSN"
            aria-label="Last 4 of your SSN"
            value={ssn}
            disabled={working}
            onChange={(e) => {
              setSsn(e.target.value.replace(/\D/g, '').slice(0, 4));
              setError(null);
            }}
          />
          {error && (
            <p className="ios-sheet-error" role="alert">
              {error}
            </p>
          )}
          <p className="t-footnote tertiary" style={{ margin: 0 }}>
            Checked by Coinflow, our payments partner. You may be asked for a photo ID.
          </p>
          <div className="sheet-cta">
            <PrimaryButton type="submit" loading={working} disabled={!valid}>
              Continue
            </PrimaryButton>
          </div>
        </form>
      </div>
    </Sheet>
  );
}

interface WithdrawSheetProps {
  open: boolean;
  onClose: () => void;
  withdrawable: Cents;
  /** The payout provider's label for a bank transfer. */
  destination: string;
  /** Where withdrawals can go (with USDC payouts on: 'usdc_solana' too). Older APIs: bank only. */
  payoutMethods?: PayoutMethod[];
  payoutDestination?: { method: PayoutMethod; address: string | null };
}

const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-6)}`;

/** How much to withdraw. Only deposits used on rips (and sell-backs) can go. */
export function WithdrawSheet(props: WithdrawSheetProps) {
  // A fresh sheet (amount, key, Requested state) every time it opens, like a SwiftUI sheet's @State.
  return (
    <Sheet open={props.open} onClose={props.onClose} label="Withdraw">
      <div className="ios-sheet">
        <WithdrawBody {...props} />
      </div>
    </Sheet>
  );
}

function WithdrawBody({ onClose, withdrawable, destination, payoutMethods, payoutDestination }: WithdrawSheetProps) {
  const app = useApp();
  const canUsdc = payoutMethods?.includes('usdc_solana') === true;
  const [dest, setDest] = useState(payoutDestination ?? { method: 'bank' as PayoutMethod, address: null });
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [key, setKey] = useState(() => newIdempotencyKey('withdraw'));

  const amount = parseMoney(text) ?? withdrawable;
  const allowed = amount >= MIN_WITHDRAWAL && amount <= withdrawable;

  const changeAccount = async () => {
    if (canUsdc) {
      setEditing(true);
      return;
    }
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

  if (editing) {
    return (
      <PayoutDestinationEditor
        current={dest}
        onCancel={() => setEditing(false)}
        onSaved={(d) => {
          setDest(d);
          setEditing(false);
        }}
      />
    );
  }

  const label = dest.method === 'usdc_solana' && dest.address ? `USDC on Solana to ${shortAddress(dest.address)}` : destination;

  return (
    <>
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
          <span className="t-subheadline" style={{ flex: 1 }} data-testid="withdraw-destination">
            {label}
          </span>
          <button type="button" className="t-subheadline" disabled={working || done} onClick={() => void changeAccount()}>
            Change
          </button>
        </div>
        <input
          className="input"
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
        <div className="sheet-cta">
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
        </div>
      </form>
    </>
  );
}

/** Where withdrawals go: USDC to the player's own Solana address, or a bank transfer. */
function PayoutDestinationEditor({
  current,
  onCancel,
  onSaved,
}: {
  current: { method: PayoutMethod; address: string | null };
  onCancel: () => void;
  onSaved: (d: { method: PayoutMethod; address: string | null }) => void;
}) {
  const app = useApp();
  const [method, setMethod] = useState<PayoutMethod>(current.method);
  const [address, setAddress] = useState(current.address ?? '');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauth, setReauth] = useState<string | null>(null);
  const trimmed = address.trim();
  const valid = method === 'bank' || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed);

  const save = async () => {
    setWorking(true);
    setError(null);
    try {
      const res = await api.setPayoutDestination(method === 'usdc_solana' ? { method, address: trimmed } : { method: 'bank' });
      onSaved(res.payoutDestination);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REAUTH_REQUIRED') setReauth(e.message);
      else setError(message(e));
    }
    setWorking(false);
  };

  return (
    <>
      <SheetBar className="wallet-bar" title="Send withdrawals to" leading={<GlassButton onClick={onCancel}>Back</GlassButton>} />
      <form
        className="ios-sheet-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !working) void save();
        }}
      >
        <div className="deposit-methods" role="radiogroup" aria-label="Send withdrawals to">
          {(['usdc_solana', 'bank'] as const).map((m) => (
            <SecondaryButton
              key={m}
              type="button"
              compact
              role="radio"
              aria-checked={method === m}
              disabled={working}
              onClick={() => {
                setMethod(m);
                setError(null);
              }}
            >
              {m === 'usdc_solana' ? 'USDC' : 'Bank'}
            </SecondaryButton>
          ))}
        </div>
        {method === 'usdc_solana' ? (
          <>
            <input
              className="input"
              placeholder="Your Solana address"
              aria-label="Your Solana address"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={address}
              disabled={working}
              onChange={(e) => {
                setAddress(e.target.value);
                setError(null);
              }}
            />
            <p className="ios-sheet-note">
              Your wallet's USDC receive address on Solana (in Cash App: receive USDC on Solana). We send USDC on Solana only. Check it: a wrong address can't be undone.
            </p>
          </>
        ) : (
          <p className="ios-sheet-note">We'll email you to confirm your bank details before the first transfer.</p>
        )}
        {error && (
          <p className="ios-sheet-error" role="alert">
            {error}
          </p>
        )}
        <div className="sheet-cta">
          <PrimaryButton type="submit" loading={working} disabled={!valid}>
            Save
          </PrimaryButton>
        </div>
      </form>
      <Alert open={reauth !== null} title="Sign in again" message={reauth ?? ''} onEscape={() => setReauth(null)}>
        <button type="button" className="alert-button" onClick={() => setReauth(null)}>
          Cancel
        </button>
        <button
          type="button"
          className="alert-button bold"
          onClick={() => {
            setReauth(null);
            void app.signOut();
          }}
        >
          Sign in again
        </button>
      </Alert>
    </>
  );
}
