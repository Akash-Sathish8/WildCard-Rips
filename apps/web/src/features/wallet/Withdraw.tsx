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
import { MIN_WITHDRAWAL, cents, formatMoney, parseMoney, type Cents } from '../../lib/money';
import { BankIcon } from './icons';
import { openHosted } from './ui';
import type { BankDetails, InstantPayouts, PayoutSpeed, WithdrawalQuote } from '../../api/types';
import { validRoutingNumber, withdrawalExpected } from '../../lib/withdrawals';
import './wallet.css';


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
  /** Saving a bank now would need a fresh sign-in: ask for it before the bank form, not after. */
  signInFirst?: boolean;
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

/**
 * The fee for each speed offered, fetched for the amount as typed. 'failed' when the standard fee
 * couldn't be had; an Instant fee Whop refuses fails only Instant (standard still goes).
 */
type SpeedQuote = WithdrawalQuote | null | 'failed';
type Quotes = { status: 'none' } | { status: 'loading' } | { status: 'failed' } | { status: 'ready'; by: Partial<Record<PayoutSpeed, SpeedQuote>> };

function WithdrawBody({ onClose, withdrawable, account: initialAccount, payoutMode, instant: initialInstant = null, signInFirst = false }: WithdrawSheetProps) {
  const app = useApp();
  const automatic = payoutMode === 'whop';
  const [account, setAccount] = useState(initialAccount);
  const [editing, setEditing] = useState(automatic && !initialAccount);
  const [text, setText] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [key, setKey] = useState(() => newIdempotencyKey('withdraw'));
  const [quotes, setQuotes] = useState<Quotes>({ status: 'none' });
  const [quoteTry, setQuoteTry] = useState(0);
  const [instant, setInstant] = useState<InstantPayouts>(initialInstant);
  const [speed, setSpeed] = useState<PayoutSpeed>('standard');
  // Once saved here, the sign-in was fresh enough.
  const [needsSignIn, setNeedsSignIn] = useState(signInFirst);
  const fast = speed === 'instant' && instant === 'ready';
  const offersInstant = automatic && account !== null && instant === 'ready';

  // Empty: everything there is. Typed: exactly that, or nothing when it can't be read as dollars
  // and cents. It used to fall back to the whole balance for "abc" or "-10" (12 Dec 2026 user
  // test, chaos-04).
  const typed = text.trim() === '' ? withdrawable : parseMoney(text);
  const amount = typed ?? (0n as Cents);
  const inRange = typed !== null && amount >= MIN_WITHDRAWAL && amount <= withdrawable;
  // With Whop payouts the fee is known before the player confirms: no withdrawal goes without it.
  const picked = quotes.status === 'ready' ? quotes.by[fast ? 'instant' : 'standard'] : undefined;
  const pickedFailed = picked === 'failed';
  const quoted = !automatic || account === null || (quotes.status === 'ready' && !pickedFailed);
  const allowed = inRange && quoted;
  const quote = picked && picked !== 'failed' ? picked : null;

  // The fee and what arrives for each speed offered, for the amount as typed (after a pause in
  // typing). A failure says so and offers another try: it never passes as "no fee".
  useEffect(() => {
    if (!automatic || !account || !inRange) {
      setQuotes({ status: 'none' });
      return;
    }
    setQuotes({ status: 'loading' });
    let live = true;
    const speeds: PayoutSpeed[] = offersInstant ? ['standard', 'instant'] : ['standard'];
    const t = setTimeout(() => {
      void Promise.all(speeds.map((sp) => api.withdrawalQuote(amount.toString(), sp).catch((): SpeedQuote => 'failed'))).then((qs) => {
        if (!live) return;
        const by: Partial<Record<PayoutSpeed, SpeedQuote>> = Object.fromEntries(speeds.map((sp, i) => [sp, qs[i] ?? null]));
        setQuotes(by.standard === 'failed' ? { status: 'failed' } : { status: 'ready', by });
      });
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [automatic, account, inRange, amount, offersInstant, quoteTry]);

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
    } finally {
      // Every way out, including back from the bank form: never a spinner that stays.
      setWorking(false);
    }
  };

  if (editing && needsSignIn) {
    return (
      <div className="sheet-step" key="sign-in">
        <SignInFirst replacing={account !== null} onCancel={() => (account ? setEditing(false) : onClose())} />
      </div>
    );
  }

  if (editing) {
    return (
      <div className="sheet-step" key="bank">
        <BankForm
          replacing={account !== null}
          onCancel={() => (account ? setEditing(false) : onClose())}
          onSignIn={() => setNeedsSignIn(true)}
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
            {formatMoney(withdrawable)} available
          </p>
        </div>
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
        <div className="wd-destination">
          <BankIcon size={18} />
          <span className="t-body" style={{ flex: 1, minWidth: 0 }} data-testid="withdraw-destination">
            {account?.label ?? 'No bank added'}
          </span>
          <button type="button" className="wd-change" disabled={working || outcome !== null} onClick={() => void changeAccount()}>
            {account ? 'Change' : 'Add'}
          </button>
        </div>
        {offersInstant && (
          <div className="deposit-methods wd-speeds" role="radiogroup" aria-label="Speed">
            {(['standard', 'instant'] as const).map((sp) => {
              const q = quotes.status === 'ready' ? quotes.by[sp] : undefined;
              const fee = q && q !== 'failed' ? q : null;
              return (
                <SecondaryButton
                  key={sp}
                  type="button"
                  compact
                  role="radio"
                  aria-checked={speed === sp}
                  disabled={working || outcome !== null}
                  onClick={() => {
                    setSpeed(sp);
                    setKey(newIdempotencyKey('withdraw'));
                    setError(null);
                  }}
                >
                  {sp === 'standard' ? '1–5 days' : 'Instant'}
                  {fee && <small className="wd-speed-fee">{formatMoney(cents(fee.feeCents))} fee</small>}
                </SecondaryButton>
              );
            })}
          </div>
        )}
        {automatic && account && instant === 'add_bank' && !outcome && (
          <button type="button" className="t-footnote wd-change" style={{ alignSelf: 'flex-start' }} disabled={working} onClick={() => setEditing(true)}>
            Want it in minutes? Add your bank again
          </button>
        )}
        {error ? (
          <p className="ios-sheet-error" role="alert">
            {error}
          </p>
        ) : typed === null ? (
          <p className="ios-sheet-note">Enter dollars and cents, like 25 or 25.50</p>
        ) : amount > withdrawable ? (
          <p className="ios-sheet-note">More than you can withdraw</p>
        ) : amount < MIN_WITHDRAWAL ? (
          <p className="ios-sheet-note">Minimum {formatMoney(MIN_WITHDRAWAL)}</p>
        ) : quotes.status === 'failed' || pickedFailed ? (
          <p className="ios-sheet-error" role="alert">
            {pickedFailed && fast ? 'Instant isn’t available right now. Choose 1–5 days, or ' : 'Couldn’t get the transfer fee. '}
            <button type="button" className="wd-retry" onClick={() => setQuoteTry((n) => n + 1)}>
              {pickedFailed && fast ? 'try again' : 'Try again'}
            </button>
          </p>
        ) : quotes.status === 'loading' ? (
          <p className="ios-sheet-note" role="status">
            Getting the transfer fee…
          </p>
        ) : quote ? (
          <div data-testid="withdraw-quote">
            <dl className="deposit-summary">
              <div>
                <dt>Amount</dt>
                <dd>{formatMoney(cents(quote.amountCents))}</dd>
              </div>
              <div>
                <dt>Transfer fee</dt>
                <dd>−{formatMoney(cents(quote.feeCents))}</dd>
              </div>
              <div className="deposit-summary-total">
                <dt>You receive</dt>
                <dd>{formatMoney(cents(quote.receiveCents))}</dd>
              </div>
            </dl>
            <p className="ios-sheet-note wd-arrives">{fast ? 'Usually there in minutes.' : 'Arrives in 1 to 5 business days.'}</p>
          </div>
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

/**
 * Before the bank form when the sign-in is too old to save a bank (the API says so up front):
 * nothing has been typed yet, so signing in again loses nothing.
 */
function SignInFirst({ replacing, onCancel }: { replacing: boolean; onCancel: () => void }) {
  const app = useApp();
  const [working, setWorking] = useState(false);
  return (
    <>
      <SheetBar className="wallet-bar" title={replacing ? 'Change bank' : 'Your bank'} leading={<GlassButton onClick={onCancel}>{replacing ? 'Back' : 'Cancel'}</GlassButton>} />
      <div className="ios-sheet-body">
        <div className="wd-signin">
          <p className="t-headline" style={{ margin: 0 }}>
            Confirm it’s you
          </p>
          <p className="ios-sheet-note">
            {replacing ? 'For your security, sign in again before you change your bank.' : 'For your security, sign in again before you add a bank.'}
          </p>
        </div>
        <div className="sheet-cta">
          <PrimaryButton
            type="button"
            loading={working}
            onClick={() => {
              setWorking(true);
              void app.signOut();
            }}
          >
            Sign in again
          </PrimaryButton>
        </div>
      </div>
    </>
  );
}

const ROUTING_RE = /^\d{9}$/;
const ACCOUNT_RE = /^\d{4,17}$/;

/** The bank withdrawals go to: a US checking or savings account in the player's legal name. */
function BankForm({
  replacing,
  onCancel,
  onSignIn,
  onSaved,
}: {
  replacing: boolean;
  onCancel: () => void;
  /** The sign-in got too old while the form was open (REAUTH_REQUIRED): ask for a fresh one. */
  onSignIn: () => void;
  onSaved: (a: { label: string; instantPayouts: InstantPayouts }) => void;
}) {
  const app = useApp();
  const [bank, setBank] = useState<BankDetails>({ routingNumber: '', accountNumber: '', accountType: 'checking' });
  const [confirm, setConfirm] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mismatch = confirm !== '' && confirm !== bank.accountNumber;
  // Nine digits that fail the checksum: a typo, said now rather than after Save.
  const badRouting = ROUTING_RE.test(bank.routingNumber) && !validRoutingNumber(bank.routingNumber);
  const valid = ROUTING_RE.test(bank.routingNumber) && !badRouting && ACCOUNT_RE.test(bank.accountNumber) && confirm === bank.accountNumber;
  const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);
  const name = app.user?.legalName ? `${app.user.legalName.first} ${app.user.legalName.last}` : null;

  const save = async () => {
    setWorking(true);
    setError(null);
    try {
      onSaved(await api.saveBank(bank));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REAUTH_REQUIRED') onSignIn();
      else setError(message(e));
    } finally {
      setWorking(false);
    }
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
        ) : badRouting ? (
          <p className="ios-sheet-error" role="alert">
            That routing number isn’t valid.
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
    </>
  );
}
