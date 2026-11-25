/**
 * OWNER: wallet. Port of DepositSheet (apps/ios/Rip/Features/Wallet/WalletView.swift): presets and a
 * custom amount, POST /wallet/deposit, then either the processor's card fields in the sheet (NMI:
 * tokenize, then POST /wallet/deposits/:id/pay) or its hosted checkout as a full-page redirect
 * (Coinflow, back at /wallet/return). The fake provider settles on the spot. The first deposit asks
 * for the legal name, birthday and home address first (IDENTITY_DETAILS_REQUIRED), then carries on.
 * USDC (the wallet's depositMethods includes 'usdc'): the server picks a unique exact amount and the
 * sheet shows what to send and where (UsdcDeposit), until the transfer is credited.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import { GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { useApp } from '../../app/model';
import { MAX_DEPOSIT, MIN_DEPOSIT, cents, formatMoney, formatMoneyCompact, parseMoney, type Cents } from '../../lib/money';
import { savePendingDeposit, saveResumeToken } from './pendingDeposit';
import { CardFields, type CardFieldsHandle } from './CardFields';
import type { CardForm, DepositMethod, UsdcInstructions, Wallet } from '../../api/types';
import { LinkedUsdcDeposit, UsdcDeposit } from './UsdcDeposit';
import { IdentityDetailsSheet } from './IdentityDetailsSheet';
import { missingDetails, type IdentityDetail } from './identityDetails';
import './wallet.css';

export interface DepositSheetProps {
  open: boolean;
  onClose: () => void;
  /** Once it has finished animating away. */
  onExited?: () => void;
  /** "Pay $X and rip": a fixed amount (no presets), with how it's split. */
  fixedAmount?: Cents;
  breakdown?: PayBreakdown;
  /** The deposit settled here (fake provider) with this new balance. */
  onPaid?: (balance: Cents) => void;
  /** Where /wallet/return should send the user after a hosted checkout, e.g. the pack page to resume "Pay and rip". */
  resumeTo?: string;
  /** The sheet's title. Default "Add funds" (PackDetailView passes the pack's name with fixedAmount). */
  title?: string;
}

/** How a "Pay and rip" splits: the pack, from the balance, the card; a footnote when the card minimum leaves change. */
export interface PayBreakdown {
  rows: { label: string; value: string }[];
  footnote?: string;
}

const PRESETS: Cents[] = [2_500n, 5_000n, 10_000n, 25_000n];
const FAILED = 'That payment didn’t go through. Try again.';

/** The details sheet over this one, and what carries the deposit on once they're saved. */
type DetailsRequest = { missing: IdentityDetail[]; resume: () => void };

export function DepositSheet(props: DepositSheetProps) {
  const [details, setDetails] = useState<DetailsRequest | null>(null);
  // A fresh sheet (amount, key, errors) every time it opens, like a SwiftUI sheet's @State.
  return (
    <>
      <Sheet open={props.open} onClose={props.onClose} onExited={props.onExited} label={props.title ?? 'Add funds'}>
        <div className="ios-sheet">
          <DepositGate {...props} askDetails={setDetails} />
        </div>
      </Sheet>
      <IdentityDetailsSheet
        open={details !== null}
        missing={details?.missing ?? null}
        onClose={() => setDetails(null)}
        onDone={() => {
          details?.resume();
          setDetails(null);
        }}
      />
    </>
  );
}

/** No payment processor yet (the API's PAYMENTS_PROVIDER=none): say so instead of asking for an amount. */
function DepositGate(props: DepositSheetProps & { askDetails: (request: DetailsRequest) => void }) {
  const flags = useQuery({ queryKey: ['wallet-flags'], queryFn: () => api.wallet(), staleTime: 60_000 });
  if (flags.data?.depositsEnabled !== false) return <DepositBody {...props} methods={flags.data?.depositMethods} wallet={flags.data} />;
  const title = props.title ?? 'Add funds';
  return (
    <>
      <SheetBar className="wallet-bar" title={title} leading={<GlassButton onClick={props.onClose}>Cancel</GlassButton>} />
      <div className="ios-sheet-body deposits-closed">
        <div className="deposits-closed-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        </div>
        <p className="deposits-closed-title">Adding funds opens soon</p>
        <p className="ios-sheet-note">Card payments are almost ready. Until then, look around: every pack, what's in it and its odds are open.</p>
        <div className="sheet-cta">
          <PrimaryButton type="button" onClick={props.onClose}>
            Got it
          </PrimaryButton>
        </div>
      </div>
    </>
  );
}

function DepositBody({
  onClose,
  fixedAmount,
  breakdown,
  onPaid,
  resumeTo,
  title = 'Add funds',
  askDetails,
  methods,
  wallet,
}: DepositSheetProps & { askDetails: (request: DetailsRequest) => void; methods?: DepositMethod[]; wallet?: Wallet }) {
  const app = useApp();
  // Wallets the player linked: sending from them needs no exact amount.
  const linked = wallet?.linkedWallets ?? [];
  const [exactInstead, setExactInstead] = useState(false);
  const [linking, setLinking] = useState(false);
  // Older APIs don't list methods: cards only, and the request carries no method.
  const [method, setMethod] = useState<DepositMethod | undefined>(methods?.[0]);
  useEffect(() => {
    if (method === undefined && methods?.length) setMethod(methods[0]);
  }, [methods, method]);
  // A USDC deposit waiting for its transfer: what to send and where.
  const [usdc, setUsdc] = useState<{ depositId: string; usdc: UsdcInstructions } | null>(null);
  const usdcRef = useRef(usdc);
  usdcRef.current = usdc;
  const credited = useRef(false);
  // Closed before the transfer landed: keep watching, so the balance updates by itself.
  useEffect(
    () => () => {
      if (usdcRef.current && !credited.current) app.watchDeposit(usdcRef.current.depositId);
    },
    [app],
  );
  const [amount, setAmount] = useState<Cents>(fixedAmount ?? 10_000n);
  const [custom, setCustom] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paidAwaitingCredit, setPaidAwaitingCredit] = useState(false);
  // Card fields for this deposit (NMI), once the server has made the deposit.
  const [card, setCard] = useState<{ form: CardForm; depositId: string } | null>(null);
  const cardFields = useRef<CardFieldsHandle>(null);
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
    credited.current = true;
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

  /** Card fields showing: tokenize the card, charge it for this deposit. A decline keeps the deposit open. */
  const payWithCard = async () => {
    if (!card) return;
    setWorking(true);
    setError(null);
    try {
      const { token, cardholderName, billingZip } = await cardFields.current!.tokenize();
      const res = await api.payDeposit(card.depositId, token, { cardholderName, billingZip });
      if (res.deposit.status === 'succeeded') return finish(cents(res.balanceCents));
      return await waitForCredit(card.depositId);
    } catch (e) {
      fail(e instanceof Error ? e.message : FAILED);
    }
  };

  const submit = async () => {
    if (card) return payWithCard();
    setWorking(true);
    setError(null);
    try {
      const res = await api.deposit(amount.toString(), key.current, methods ? method : undefined);
      switch (res.deposit.status) {
        case 'succeeded':
          return finish(cents(res.balanceCents));
        case 'pending':
          if (res.usdc) {
            setUsdc({ depositId: res.deposit.id, usdc: res.usdc });
            setWorking(false);
            return;
          }
          if (res.cardForm) {
            // The amount is fixed now: the card fields charge this deposit.
            setCard({ form: res.cardForm, depositId: res.deposit.id });
            setWorking(false);
            return;
          }
          if (!res.checkoutUrl) return await waitForCredit(res.deposit.id);
          // Coinflow binds the link to this browser's IP: open it here, full page. /wallet/return picks it up.
          savePendingDeposit({ depositId: res.deposit.id, resumeTo: resumeTo ?? '/wallet' });
          // "Pay and rip": the pack page may open the box once /wallet/return sees this deposit credited.
          if (resumeTo) saveResumeToken(res.deposit.id, resumeTo);
          window.location.assign(res.checkoutUrl);
          return;
        default:
          key.current = newIdempotencyKey('deposit');
          return fail(FAILED);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'IDENTITY_DETAILS_REQUIRED') {
        // The first deposit: legal name, birthday and address, then this same deposit carries on.
        setWorking(false);
        askDetails({ missing: missingDetails(e.details.missing, app.user), resume: () => void submit() });
        return;
      }
      if (e instanceof ApiError && e.isDefiniteRefusal) key.current = newIdempotencyKey('deposit');
      fail(e instanceof Error ? e.message : FAILED);
    }
  };

  /** Link a wallet: the link page asks the wallet to sign (here, or inside the wallet app on a phone). */
  const linkWallet = async () => {
    setLinking(true);
    setError(null);
    try {
      const { url } = await api.startWalletLink();
      window.location.assign(url);
    } catch (e) {
      setLinking(false);
      if (e instanceof ApiError && e.code === 'IDENTITY_DETAILS_REQUIRED') {
        askDetails({ missing: missingDetails(e.details.missing, app.user), resume: () => void linkWallet() });
        return;
      }
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  };

  const locked = working || paidAwaitingCredit || card !== null;

  if (method === 'usdc' && linked.length > 0 && wallet?.usdcReceive && fixedAmount === undefined && !exactInstead && !usdc) {
    return (
      <>
        <SheetBar className="wallet-bar" title={title} leading={<GlassButton onClick={onClose}>Close</GlassButton>} />
        <div className="ios-sheet-body">
          <LinkedUsdcDeposit
            receive={wallet.usdcReceive}
            from={linked.map((w) => w.address)}
            startBalance={cents(wallet.balanceCents)}
            onCredited={finish}
            onExact={() => setExactInstead(true)}
            onClose={onClose}
          />
        </div>
      </>
    );
  }

  if (usdc) {
    return (
      <>
        <SheetBar className="wallet-bar" title={title} leading={<GlassButton onClick={onClose}>Close</GlassButton>} />
        <div className="ios-sheet-body">
          <UsdcDeposit depositId={usdc.depositId} usdc={usdc.usdc} requested={amount} onCredited={finish} onClose={onClose} />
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
        {/* A fixed payment is a static price (the kit's display face); a chosen amount stays system type. */}
        <p className={`t-value deposit-amount${fixedAmount !== undefined ? ' fixed' : ''}`} aria-live="polite">
          {formatMoney(amount)}
        </p>
        {breakdown && (
          <div className="pay-breakdown">
            <dl className="card pay-breakdown-rows">
              {breakdown.rows.map((r) => (
                <div key={r.label} className="pay-breakdown-row">
                  <dt>{r.label}</dt>
                  <dd>{r.value}</dd>
                </div>
              ))}
            </dl>
            {breakdown.footnote && <p className="ios-sheet-note">{breakdown.footnote}</p>}
          </div>
        )}
        {methods && methods.length > 1 && !card && (
          <div className="deposit-methods" role="radiogroup" aria-label="Pay with">
            {methods.map((m) => (
              <SecondaryButton key={m} type="button" compact role="radio" aria-checked={method === m} aria-pressed={method === m} disabled={locked} onClick={() => setMethod(m)}>
                {m === 'usdc' ? 'USDC' : 'Card'}
              </SecondaryButton>
            ))}
          </div>
        )}
        {fixedAmount === undefined && !card && (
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
              className="input"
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
        {card && (
          <CardFields
            ref={cardFields}
            form={card.form}
            disabled={working}
            defaultName={app.user?.legalName ? `${app.user.legalName.first} ${app.user.legalName.last}` : ''}
            defaultZip={app.user?.address?.postalCode.slice(0, 5) ?? ''}
          />
        )}
        {error ? (
          <p className="ios-sheet-error" role="alert">
            {error}
          </p>
        ) : custom !== '' && amount < MIN_DEPOSIT ? (
          <p className="ios-sheet-note">Minimum {formatMoney(MIN_DEPOSIT)}</p>
        ) : amount > MAX_DEPOSIT ? (
          <p className="ios-sheet-note">Up to {formatMoneyCompact(MAX_DEPOSIT)} at a time</p>
        ) : null}
        <div className="sheet-cta">
          {paidAwaitingCredit ? (
            <>
              <p className="ios-sheet-note">Paid. Your balance will update shortly.</p>
              <PrimaryButton type="button" onClick={onClose}>
                Done
              </PrimaryButton>
            </>
          ) : (
            <>
              {method === 'usdc' ? (
                <>
                  <p className="t-footnote tertiary" style={{ margin: 0 }}>Pay with USDC on Solana, from Cash App or any wallet.</p>
                  {wallet?.walletLinking && linked.length === 0 && (
                    <button type="button" className="usdc-switch t-footnote" disabled={linking} onClick={() => void linkWallet()}>
                      Using Phantom or another wallet? Link it and skip the exact amount
                    </button>
                  )}
                </>
              ) : (
                import.meta.env.DEV && <p className="t-footnote tertiary" style={{ margin: 0 }}>Test mode. No real card is charged.</p>
              )}
              <PrimaryButton type="submit" loading={working} disabled={!amountAllowed}>
                {fixedAmount === undefined && !card ? `Add ${formatMoney(amount)}` : `Pay ${formatMoney(amount)}`}
              </PrimaryButton>
            </>
          )}
        </div>
      </form>
    </>
  );
}
