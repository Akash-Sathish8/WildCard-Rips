/**
 * Port of apps/ios/Rip/Features/Wallet/Withdraw.swift: the withdrawal, and the bank it goes to.
 * Shown only while `withdrawalsEnabled`, after the ID check.
 *
 * With Whop payouts (`payoutMode` 'whop') the bank is typed here once (routing and account number,
 * sent straight to the API, never kept in the page) and every withdrawal is sent at once; Whop's
 * payout fee comes out of the amount, shown before the player confirms. With manual payouts we
 * confirm the bank by email and send the transfer by hand.
 */
import { useEffect, useState } from 'react';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import { GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { useApp } from '../../app/model';
import { cents, formatMoney, parseMoney, type Cents } from '../../lib/money';
import { BankIcon } from './icons';
import { openHosted } from './ui';
import { Alert } from '../profile/DeleteAccount';
import type { BankDetails, InstantPayouts, PayoutSpeed, WithdrawalQuote } from '../../api/types';
import { withdrawalExpected } from '../../lib/withdrawals';
import './wallet.css';

const MIN_WITHDRAWAL: Cents = 1_000n;

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

interface WithdrawSheetProps {
  open: boolean;
  onClose: () => void;
  withdrawable: Cents;
  /** Where it goes, e.g. "Chase ••6789". Null: no bank saved yet (the sheet asks for it first). */
  account: { label: string } | null;
  /** 'whop': bank typed here, sent at once. 'manual': we confirm the bank by email. */
  payoutMode?: string;
  /** Instant payouts to this bank: ready, on after saving the bank again, or not offered. */
  instant?: InstantPayouts;
}

/** How much to withdraw. Only deposits used on rips (and sell-backs) can go. */
export function WithdrawSheet(props: WithdrawSheetProps) {
  // A fresh sheet (amount, key, sent state) every time it opens, like a SwiftUI sheet's @State.
  return (
    <Sheet open={props.open} onClose={props.onClose} label="Withdraw">
      <div className="ios-sheet">
        <WithdrawBody {...props} />
      </div>
    </Sheet>
  );
}

/** sent: on its way to the bank (`expected`: the day the processor gives, when it already has one). */
type Outcome = { kind: 'sent'; expected: string | null; instant: boolean } | { kind: 'requested' };

function WithdrawBody({ onClose, withdrawable, account: initialAccount, payoutMode, instant: initialInstant = null }: WithdrawSheetProps) {
  const app = useApp();
  const automatic = payoutMode === 'whop';
  const [account, setAccount] = useState(initialAccount);
  const [editing, setEditing] = useState(automatic && !initialAccount);
  const [text, setText] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [key, setKey] = useState(() => newIdempotencyKey('withdraw'));
  const [quote, setQuote] = useState<WithdrawalQuote | null>(null);
  const [instant, setInstant] = useState<InstantPayouts>(initialInstant);
  const [speed, setSpeed] = useState<PayoutSpeed>('standard');
  const fast = speed === 'instant' && instant === 'ready';

  // Empty: everything there is. Typed: exactly that, or nothing when it can't be read as dollars
  // and cents. It used to fall back to the whole balance for "abc" or "-10" (12 Dec 2026 user
  // test, chaos-04).
  const typed = text.trim() === '' ? withdrawable : parseMoney(text);
  const amount = typed ?? (0n as Cents);
  const allowed = typed !== null && amount >= MIN_WITHDRAWAL && amount <= withdrawable;

  // The fee and what arrives, for the amount as typed (after a pause in typing).
  useEffect(() => {
    setQuote(null);
    if (!automatic || !account || !allowed) return;
    let live = true;
    const t = setTimeout(() => {
      api
        .withdrawalQuote(amount.toString(), fast ? 'instant' : 'standard')
        .then((q) => live && setQuote(q))
        .catch(() => {});
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [automatic, account, allowed, amount, fast]);

  const changeAccount = async () => {
    if (automatic) {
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
      const res = await api.withdraw(amount.toString(), key, fast ? 'instant' : 'standard');
      app.applyBalance(cents(res.balanceCents));
      if (res.withdrawal.status === 'rejected') {
        setKey(newIdempotencyKey('withdraw'));
        setError('Your bank turned the transfer down, so the money is back in your balance. Check your bank details.');
      } else {
        setOutcome(res.withdrawal.status === 'paid' ? { kind: 'sent', expected: withdrawalExpected(res.withdrawal), instant: res.withdrawal.speed === 'instant' } : { kind: 'requested' });
      }
    } catch (e) {
      // The bank was removed elsewhere: ask for it again (iOS does the same).
      if (e instanceof ApiError && e.code === 'PAYOUT_ACCOUNT_REQUIRED' && automatic) {
        setAccount(null);
        setEditing(true);
        return;
      }
      // The same key is replayed on a retry; a definite refusal changed nothing, so the next try is new.
      if (e instanceof ApiError && e.isDefiniteRefusal) setKey(newIdempotencyKey('withdraw'));
      setError(message(e));
    }
    setWorking(false);
  };

  if (editing) {
    return (
      <div className="sheet-step" key="bank">
        <BankForm
          replacing={account !== null}
          onCancel={() => (account ? setEditing(false) : onClose())}
          onSaved={(a) => {
            setAccount({ label: a.label });
            setInstant(a.instantPayouts);
            setEditing(false);
          }}
        />
      </div>
    );
  }

  return (
    <div className="sheet-step" key="amount">
      <SheetBar className="wallet-bar" title="Withdraw" leading={outcome ? undefined : <GlassButton onClick={onClose}>Cancel</GlassButton>} />
      <form
        className="ios-sheet-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (allowed && !working && !outcome) void submit();
        }}
      >
        <div>
          <p className="t-value" style={{ margin: 0 }}>
            {typed === null ? '—' : formatMoney(amount)}
          </p>
          <p className="t-subheadline secondary" style={{ margin: '20px 0 0' }}>
            Up to {formatMoney(withdrawable)}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BankIcon size={18} />
          <span className="t-subheadline" style={{ flex: 1 }} data-testid="withdraw-destination">
            {account?.label ?? 'No bank added'}
          </span>
          <button type="button" className="t-subheadline wd-change" disabled={working || outcome !== null} onClick={() => void changeAccount()}>
            {account ? 'Change' : 'Add'}
          </button>
        </div>
        {automatic && account && instant === 'ready' && (
          <div className="deposit-methods" role="radiogroup" aria-label="Speed">
            {(['standard', 'instant'] as const).map((s) => (
              <SecondaryButton
                key={s}
                type="button"
                compact
                role="radio"
                aria-checked={speed === s}
                aria-pressed={speed === s}
                disabled={working || outcome !== null}
                onClick={() => {
                  setSpeed(s);
                  setKey(newIdempotencyKey('withdraw'));
                  setError(null);
                }}
              >
                {s === 'standard' ? '1–5 days' : 'Instant'}
              </SecondaryButton>
            ))}
          </div>
        )}
        {automatic && account && instant === 'add_bank' && !outcome && (
          <button type="button" className="t-footnote wd-change" style={{ alignSelf: 'flex-start' }} disabled={working} onClick={() => setEditing(true)}>
            Want it in minutes? Add your bank again
          </button>
        )}
        <input
          className="input"
          inputMode="decimal"
          placeholder="Amount"
          aria-label="Amount"
          maxLength={10}
          value={text}
          disabled={working || outcome !== null}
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
        ) : typed === null ? (
          <p className="ios-sheet-note">Enter dollars and cents, like 25 or 25.50</p>
        ) : amount > withdrawable ? (
          <p className="ios-sheet-note">More than you can withdraw</p>
        ) : text !== '' && amount < MIN_WITHDRAWAL ? (
          <p className="ios-sheet-note">Minimum {formatMoney(MIN_WITHDRAWAL)}</p>
        ) : quote ? (
          <p className="ios-sheet-note" data-testid="withdraw-quote">
            {formatMoney(cents(quote.feeCents))} transfer fee. You receive {formatMoney(cents(quote.receiveCents))}
            {fast ? ' in minutes.' : ' in 1 to 5 business days.'}
          </p>
        ) : null}
        <div className="sheet-cta">
          {outcome ? (
            <>
              <p className="t-body withdraw-outcome" role="status">
                {outcome.kind === 'requested'
                  ? 'Withdrawal in progress.'
                  : outcome.instant
                    ? 'On its way. Usually there in minutes.'
                    : outcome.expected
                      ? `On its way. Expected ${outcome.expected}.`
                      : 'On its way. Banks take 1 to 5 business days.'}
              </p>
              <PrimaryButton type="button" onClick={onClose}>
                Done
              </PrimaryButton>
            </>
          ) : (
            <PrimaryButton type="submit" loading={working} disabled={!allowed}>
              {typed === null ? 'Withdraw' : `Withdraw ${formatMoney(amount)}`}
            </PrimaryButton>
          )}
        </div>
      </form>
    </div>
  );
}

const ROUTING_RE = /^\d{9}$/;
const ACCOUNT_RE = /^\d{4,17}$/;

/** The bank withdrawals go to: a US checking or savings account in the player's legal name. */
function BankForm({ replacing, onCancel, onSaved }: { replacing: boolean; onCancel: () => void; onSaved: (a: { label: string; instantPayouts: InstantPayouts }) => void }) {
  const app = useApp();
  const [bank, setBank] = useState<BankDetails>({ routingNumber: '', accountNumber: '', accountType: 'checking' });
  const [confirm, setConfirm] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauth, setReauth] = useState<string | null>(null);
  const mismatch = confirm !== '' && confirm !== bank.accountNumber;
  const valid = ROUTING_RE.test(bank.routingNumber) && ACCOUNT_RE.test(bank.accountNumber) && confirm === bank.accountNumber;
  const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);
  const name = app.user?.legalName ? `${app.user.legalName.first} ${app.user.legalName.last}` : null;

  const save = async () => {
    setWorking(true);
    setError(null);
    try {
      onSaved(await api.saveBank(bank));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REAUTH_REQUIRED') setReauth(e.message);
      else setError(message(e));
    }
    setWorking(false);
  };

  return (
    <>
      <SheetBar className="wallet-bar" title={replacing ? 'Change bank' : 'Your bank'} leading={<GlassButton onClick={onCancel}>{replacing ? 'Back' : 'Cancel'}</GlassButton>} />
      <form
        className="ios-sheet-body"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !working) void save();
        }}
      >
        <div className="deposit-methods" role="radiogroup" aria-label="Account type">
          {(['checking', 'savings'] as const).map((t) => (
            <SecondaryButton
              key={t}
              type="button"
              compact
              role="radio"
              aria-checked={bank.accountType === t}
              aria-pressed={bank.accountType === t}
              disabled={working}
              onClick={() => setBank((b) => ({ ...b, accountType: t }))}
            >
              {t === 'checking' ? 'Checking' : 'Savings'}
            </SecondaryButton>
          ))}
        </div>
        <input
          className="input"
          inputMode="numeric"
          placeholder="Routing number"
          aria-label="Routing number"
          value={bank.routingNumber}
          disabled={working}
          onChange={(e) => {
            setBank((b) => ({ ...b, routingNumber: digits(e.target.value, 9) }));
            setError(null);
          }}
        />
        <input
          className="input"
          inputMode="numeric"
          placeholder="Account number"
          aria-label="Account number"
          value={bank.accountNumber}
          disabled={working}
          onChange={(e) => {
            setBank((b) => ({ ...b, accountNumber: digits(e.target.value, 17) }));
            setError(null);
          }}
        />
        <input
          className="input"
          inputMode="numeric"
          placeholder="Confirm account number"
          aria-label="Confirm account number"
          value={confirm}
          disabled={working}
          onChange={(e) => setConfirm(digits(e.target.value, 17))}
        />
        {error ? (
          <p className="ios-sheet-error" role="alert">
            {error}
          </p>
        ) : mismatch ? (
          <p className="ios-sheet-note">The account numbers don’t match.</p>
        ) : (
          <p className="ios-sheet-note">{name ? `A US account in your name, ${name}.` : 'A US account in your name.'}</p>
        )}
        <div className="sheet-cta">
          <PrimaryButton type="submit" loading={working} disabled={!valid}>
            Save bank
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
