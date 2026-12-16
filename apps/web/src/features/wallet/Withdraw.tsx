/**
 * Port of apps/ios/Rip/Features/Wallet/Withdraw.swift: the withdrawal, and the bank it goes to.
 * Shown only while `withdrawalsEnabled`, after the ID check.
 *
 * With Whop payouts (`payoutMode` 'whop') every withdrawal is sent at once, and Whop's payout fee
 * comes out of the amount, shown before the player confirms. Where it goes is chosen once (and
 * changed with Change), best first as the API lists them (`options`): a bank linked by signing in
 * to it (Plaid), Venmo, or the account and routing number typed in (sent straight to the API, never
 * kept in the page). With manual payouts we confirm the bank by email and send the transfer by hand.
 */
import { useEffect, useState } from 'react';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import { GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { ChevronRight } from '../../design/icons';
import { useApp } from '../../app/model';
import { MIN_WITHDRAWAL, cents, formatMoney, parseMoney, type Cents } from '../../lib/money';
import { BankIcon, VenmoIcon } from './icons';
import { linkWithPlaid } from './plaid';
import { openHosted } from './ui';
import type { BankDetails, PayoutAccount, PayoutOption, WithdrawalQuote } from '../../api/types';
import { destinationWait, validRoutingNumber, venmoHint, withdrawalExpected } from '../../lib/withdrawals';
import './wallet.css';


const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

interface WithdrawSheetProps {
  open: boolean;
  onClose: () => void;
  withdrawable: Cents;
  /** Where it goes, e.g. "Chase ••6789". Null: none saved yet (the sheet asks for it first). */
  account: PayoutAccount | null;
  /** Ways to add one, best first. Absent: the typed-in bank only. */
  options?: PayoutOption[];
  /** 'whop': bank typed here, sent at once. 'manual': we confirm the bank by email. */
  payoutMode?: string;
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
type Outcome = { kind: 'sent'; expected: string | null } | { kind: 'requested' };

/** The fee for the amount as typed. Bank payouts take 1 to 5 business days. */
type Quotes = { status: 'none' } | { status: 'loading' } | { status: 'failed' } | { status: 'ready'; quote: WithdrawalQuote | null };

/** amount: how much. choose: where it goes (Plaid, Venmo, or typed in). venmo / bank: those forms. */
type Step = 'amount' | 'choose' | 'venmo' | 'bank';

function WithdrawBody({ onClose, withdrawable, account: initialAccount, options = ['bank'], payoutMode, signInFirst = false }: WithdrawSheetProps) {
  const app = useApp();
  const automatic = payoutMode === 'whop';
  // Plaid and Venmo are offered: a choice first. Otherwise straight to the bank form.
  const choosing = options.includes('plaid') || options.includes('venmo');
  const addStep: Step = choosing ? 'choose' : 'bank';
  const [account, setAccount] = useState(initialAccount);
  const [step, setStep] = useState<Step>(automatic && !initialAccount ? addStep : 'amount');
  const editing = step !== 'amount';
  const [text, setText] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [key, setKey] = useState(() => newIdempotencyKey('withdraw'));
  const [quotes, setQuotes] = useState<Quotes>({ status: 'none' });
  const [quoteTry, setQuoteTry] = useState(0);
  // Once saved here, the sign-in was fresh enough.
  const [needsSignIn, setNeedsSignIn] = useState(signInFirst);

  // Empty: everything there is. Typed: exactly that, or nothing when it can't be read as dollars
  // and cents. It used to fall back to the whole balance for "abc" or "-10" (12 Dec 2026 user
  // test, chaos-04).
  const typed = text.trim() === '' ? withdrawable : parseMoney(text);
  const amount = typed ?? (0n as Cents);
  const inRange = typed !== null && amount >= MIN_WITHDRAWAL && amount <= withdrawable;
  // With Whop payouts the fee is known before the player confirms: no withdrawal goes without it.
  const quoted = !automatic || account === null || quotes.status === 'ready';
  // A destination that just replaced another can't be used for 48 hours: said, and nothing sent.
  const waitNote = destinationWait(account);
  const allowed = inRange && quoted && waitNote === null;
  const quote = quotes.status === 'ready' ? quotes.quote : null;

  // The fee and what arrives, for the amount as typed (after a pause in typing). A failure says so
  // and offers another try: it never passes as "no fee".
  useEffect(() => {
    if (!automatic || !account || !inRange) {
      setQuotes({ status: 'none' });
      return;
    }
    setQuotes({ status: 'loading' });
    let live = true;
    const t = setTimeout(() => {
      api.withdrawalQuote(amount.toString()).then(
        (q) => live && setQuotes({ status: 'ready', quote: q }),
        () => live && setQuotes({ status: 'failed' }),
      );
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [automatic, account, inRange, amount, quoteTry]);

  const changeAccount = async () => {
    if (automatic) {
      setStep(addStep);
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
      if (res.withdrawal.status === 'rejected') {
        setKey(newIdempotencyKey('withdraw'));
        setError(
          account?.kind === 'venmo'
            ? 'Venmo turned it down, so the money is back in your balance. Check your Venmo.'
            : 'Your bank turned the transfer down, so the money is back in your balance. Check your bank details.',
        );
      } else {
        setOutcome(res.withdrawal.status === 'paid' ? { kind: 'sent', expected: withdrawalExpected(res.withdrawal) } : { kind: 'requested' });
      }
    } catch (e) {
      // The bank was removed elsewhere: ask for it again (iOS does the same).
      if (e instanceof ApiError && e.code === 'PAYOUT_ACCOUNT_REQUIRED' && automatic) {
        setAccount(null);
        setStep(addStep);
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

  // Back from a step: to the choice it came from, else to the amount, else (nothing saved) out.
  const back = () => (step !== 'choose' && choosing ? setStep('choose') : account ? setStep('amount') : onClose());
  const saved = (a: PayoutAccount) => {
    setAccount(a);
    setStep('amount');
  };

  if (editing && needsSignIn) {
    return (
      <div className="sheet-step" key="sign-in">
        <SignInFirst replacing={account !== null} choosing={choosing} onCancel={() => (account ? setStep('amount') : onClose())} />
      </div>
    );
  }

  if (step === 'choose') {
    return (
      <div className="sheet-step" key="choose">
        <ChooseDestination
          replacing={account !== null}
          options={options}
          onCancel={back}
          onPick={(s) => setStep(s)}
          onSignIn={() => setNeedsSignIn(true)}
          onSaved={saved}
        />
      </div>
    );
  }

  if (step === 'venmo') {
    return (
      <div className="sheet-step" key="venmo">
        <VenmoForm onCancel={back} onSignIn={() => setNeedsSignIn(true)} onSaved={saved} />
      </div>
    );
  }

  if (step === 'bank') {
    return (
      <div className="sheet-step" key="bank">
        <BankForm replacing={account !== null} fromChoice={choosing} onCancel={back} onSignIn={() => setNeedsSignIn(true)} onSaved={saved} />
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
          aria-describedby="withdraw-amount-hint"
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
          {account?.kind === 'venmo' ? <VenmoIcon size={18} className="wd-venmo-mark" /> : <BankIcon size={18} />}
          <span className="t-body" style={{ flex: 1, minWidth: 0 }} data-testid="withdraw-destination">
            {account?.label ?? (choosing ? 'Nowhere added yet' : 'No bank added')}
          </span>
          <button type="button" className="wd-change" disabled={working || outcome !== null} onClick={() => void changeAccount()}>
            {account ? 'Change' : 'Add'}
          </button>
        </div>
        {error ? (
          <p className="ios-sheet-error" role="alert">
            {error}
          </p>
        ) : null}
        {/* Why Withdraw is off, or the fee: tied to the field and the button, read as it changes. */}
        <div id="withdraw-amount-hint" aria-live="polite">
        {error ? null : waitNote ? (
          <p className="ios-sheet-note" data-testid="withdraw-wait">
            {waitNote}
          </p>
        ) : typed === null ? (
          <p className="ios-sheet-note">Enter dollars and cents, like 25 or 25.50</p>
        ) : amount > withdrawable ? (
          <p className="ios-sheet-note">More than you can withdraw</p>
        ) : amount < MIN_WITHDRAWAL ? (
          <p className="ios-sheet-note">Minimum {formatMoney(MIN_WITHDRAWAL)}</p>
        ) : quotes.status === 'failed' ? (
          <p className="ios-sheet-error" role="alert">
            Couldn’t get the transfer fee.{' '}
            <button type="button" className="wd-retry" onClick={() => setQuoteTry((n) => n + 1)}>
              Try again
            </button>
          </p>
        ) : quotes.status === 'loading' ? (
          <p className="ios-sheet-note">Getting the transfer fee…</p>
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
            <p className="ios-sheet-note wd-arrives">{account?.kind === 'venmo' ? 'Arrival time depends on Venmo.' : 'Arrives in 1 to 5 business days.'}</p>
          </div>
        ) : null}
        </div>
        <div className="sheet-cta">
          {outcome ? (
            <>
              <p className="t-body withdraw-outcome" role="status">
                {outcome.kind === 'requested'
                  ? 'Withdrawal in progress.'
                  : outcome.expected
                    ? `On its way. Expected ${outcome.expected}.`
                    : account?.kind === 'venmo'
                      ? 'On its way to your Venmo.'
                      : 'On its way. Banks take 1 to 5 business days.'}
              </p>
              <PrimaryButton type="button" onClick={onClose}>
                Done
              </PrimaryButton>
            </>
          ) : (
            <PrimaryButton type="submit" loading={working} disabled={!allowed} aria-describedby="withdraw-amount-hint">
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
function SignInFirst({ replacing, choosing, onCancel }: { replacing: boolean; choosing: boolean; onCancel: () => void }) {
  const app = useApp();
  const [working, setWorking] = useState(false);
  return (
    <>
      <SheetBar className="wallet-bar" title={choosing ? 'Withdraw to' : replacing ? 'Change bank' : 'Your bank'} leading={<GlassButton onClick={onCancel}>{replacing ? 'Back' : 'Cancel'}</GlassButton>} />
      <div className="ios-sheet-body">
        <div className="wd-signin">
          <p className="t-headline" style={{ margin: 0 }}>
            Confirm it’s you
          </p>
          <p className="ios-sheet-note">
            {choosing
              ? `For your security, sign in again before you ${replacing ? 'change' : 'choose'} where withdrawals go.`
              : replacing
                ? 'For your security, sign in again before you change your bank.'
                : 'For your security, sign in again before you add a bank.'}
          </p>
        </div>
        <div className="sheet-cta">
          <PrimaryButton
            type="button"
            loading={working}
            onClick={() => {
              setWorking(true);
              void app.signOut({ anyway: true });
            }}
          >
            Sign in again
          </PrimaryButton>
        </div>
      </div>
    </>
  );
}

/**
 * Where withdrawals go, best first: the bank (sign in to it with Plaid), Venmo, and, as a plain link
 * under them, the account and routing number typed in. Fees as Whop charges them (2026-12-15); the
 * exact fee for the amount shows before every withdrawal.
 */
function ChooseDestination({
  replacing,
  options,
  onCancel,
  onPick,
  onSignIn,
  onSaved,
}: {
  replacing: boolean;
  options: PayoutOption[];
  onCancel: () => void;
  onPick: (step: 'venmo' | 'bank') => void;
  onSignIn: () => void;
  onSaved: (a: PayoutAccount) => void;
}) {
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const linkBank = async () => {
    setLinking(true);
    setError(null);
    try {
      const token = await api.plaidLinkToken();
      const result = await linkWithPlaid(token);
      if (result.kind === 'closed') {
        // Closed on purpose: nothing to say. Plaid's own error: say it didn't link.
        if (result.error) setError('Your bank didn’t link. Try again, or enter your account and routing number.');
        return;
      }
      onSaved(await api.savePlaid(result.publicToken));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REAUTH_REQUIRED') onSignIn();
      else setError(e instanceof ApiError ? e.message : 'Couldn’t open your bank’s sign-in. Try again.');
    } finally {
      setLinking(false);
    }
  };

  return (
    <>
      <SheetBar className="wallet-bar" title="Withdraw to" leading={<GlassButton onClick={onCancel}>{replacing ? 'Back' : 'Cancel'}</GlassButton>} />
      <div className="ios-sheet-body">
        <div className="wd-options">
          {options.includes('plaid') && (
            <button type="button" className="wd-option" disabled={linking} aria-busy={linking || undefined} onClick={() => void linkBank()}>
              <span className="wd-option-icon wd-option-icon--bank">
                <BankIcon size={20} />
              </span>
              <span className="wd-option-text">
                <span className="wd-option-title">Bank account</span>
                <span className="wd-option-sub">Sign in to your bank · $2.50 fee</span>
              </span>
              {linking ? <span className="spinner wd-option-end" role="status" aria-label="Opening your bank" /> : <ChevronRight size={16} className="wd-option-end" />}
            </button>
          )}
          {options.includes('venmo') && (
            <button type="button" className="wd-option" disabled={linking} onClick={() => onPick('venmo')}>
              <span className="wd-option-icon wd-option-icon--venmo">
                <VenmoIcon size={20} />
              </span>
              <span className="wd-option-text">
                <span className="wd-option-title">Venmo</span>
                <span className="wd-option-sub">5% + $2.50 fee</span>
              </span>
              <ChevronRight size={16} className="wd-option-end" />
            </button>
          )}
        </div>
        {error && (
          <p className="ios-sheet-error" role="alert">
            {error}
          </p>
        )}
        {options.includes('bank') && (
          <button type="button" className="wd-manual" onClick={() => onPick('bank')}>
            Enter account and routing number
          </button>
        )}
      </div>
    </>
  );
}

/** The phone number or email on the player's Venmo: what Whop sends the money to. */
export function venmoHandleOk(v: string): boolean {
  const t = v.trim();
  if (t.includes('@')) return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t);
  const digits = t.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return /^[0-9\s\-().+]{7,20}$/.test(t) && /^[2-9]\d{2}[2-9]\d{6}$/.test(ten);
}

function VenmoForm({ onCancel, onSignIn, onSaved }: { onCancel: () => void; onSignIn: () => void; onSaved: (a: PayoutAccount) => void }) {
  const [handle, setHandle] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = venmoHandleOk(handle);

  const save = async () => {
    setWorking(true);
    setError(null);
    try {
      onSaved(await api.saveVenmo(handle.trim()));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REAUTH_REQUIRED') onSignIn();
      else setError(message(e));
    } finally {
      setWorking(false);
    }
  };

  return (
    <>
      <SheetBar className="wallet-bar" title="Venmo" leading={<GlassButton onClick={onCancel}>Back</GlassButton>} />
      <form
        className="ios-sheet-body"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok && !working) void save();
        }}
      >
        <input
          className="input"
          type="text"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Phone number or email"
          aria-label="Phone number or email on your Venmo"
          maxLength={254}
          value={handle}
          disabled={working}
          onChange={(e) => {
            setHandle(e.target.value);
            setError(null);
          }}
        />
        {error || venmoHint(handle) ? (
          <p className="ios-sheet-error" role="alert">
            {error ?? venmoHint(handle)}
          </p>
        ) : (
          <p className="ios-sheet-note">The one on your Venmo account. Fee 5% + $2.50.</p>
        )}
        <div className="sheet-cta">
          <PrimaryButton type="submit" loading={working} disabled={!ok}>
            Save Venmo
          </PrimaryButton>
        </div>
      </form>
    </>
  );
}

const ROUTING_RE = /^\d{9}$/;
const ACCOUNT_RE = /^\d{4,17}$/;

/** The bank withdrawals go to: a US checking or savings account in the player's legal name. */
function BankForm({
  replacing,
  fromChoice = false,
  onCancel,
  onSignIn,
  onSaved,
}: {
  replacing: boolean;
  /** Opened from the list of ways to get paid: Back goes there. */
  fromChoice?: boolean;
  onCancel: () => void;
  /** The sign-in got too old while the form was open (REAUTH_REQUIRED): ask for a fresh one. */
  onSignIn: () => void;
  onSaved: (a: PayoutAccount) => void;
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
      <SheetBar className="wallet-bar" title={replacing ? 'Change bank' : 'Your bank'} leading={<GlassButton onClick={onCancel}>{replacing || fromChoice ? 'Back' : 'Cancel'}</GlassButton>} />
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
