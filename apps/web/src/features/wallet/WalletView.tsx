/**
 * Port of WalletView (apps/ios/Rip/Features/Wallet/WalletView.swift): the balance card with Add
 * funds and Withdraw side by side (why Withdraw isn't open yet, under them), then the activity list.
 * `?sheet=deposit` opens Add funds, as iOS's DEMO_SHEET does; `?sheet=verify` (Profile's identity row)
 * asks whether to start the ID check: a link alone never starts it, since any site can link here.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type SVGProps } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, api } from '../../api/client';
import type { PayoutAccount, PayoutOption, Wallet, WalletTransaction, Withdrawal } from '../../api/types';
import { ChipRow, PrimaryButton, SecondaryButton } from '../../design/components';
import { useApp } from '../../app/model';
import { useAccountReady, useRequireAccount } from '../auth/AccountGate';
import { linkedSheet } from '../../lib/linkedSheet';
import { cents, formatMoney, type Cents } from '../../lib/money';
import { relativeTime } from '../../lib/rules';
import { DepositSheet } from './DepositSheet';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowUturnDownIcon,
  ArrowUturnLeftIcon,
  CircleIcon,
  ShippingBoxIcon,
  StackIcon,
} from './icons';
import type { IdentitySession } from '../../api/types';
import { Alert, openHosted } from './ui';
import { WithdrawSheet } from './Withdraw';
import { IdentityDetailsSheet } from './IdentityDetailsSheet';
import { missingDetails, type IdentityDetail } from './identityDetails';
import { TransactionDetailSheet, signedMoney } from './TransactionDetail';
import { activityFilters, activitySubject, activityTitle, matchesFilter, readOlderActivity, refreshedWallet, withOlderActivity, type ActivityFilter } from '../../lib/walletActivity';
import { ShowOlder } from '../../design/ShowOlder';
import { useRetryWhenOnline } from '../../lib/useRetryWhenOnline';
import { DEMO_NOTE, nothingToWithdraw, withdrawNote, withdrawalStatus } from '../../lib/withdrawals';
import { Alert as SystemAlert } from '../../design/dialogs';
import './wallet.css';

type Icon = ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;

const ICONS: Record<string, Icon> = {
  deposit: ArrowDownIcon,
  pack_purchase: StackIcon,
  buyback: ArrowUturnLeftIcon,
  shipping_fee: ShippingBoxIcon,
  shipping_fee_refunded: ArrowUturnLeftIcon,
  withdrawal_requested: ArrowUpIcon,
  withdrawal_paid: ArrowUpIcon,
  withdrawal_reversed: ArrowUturnDownIcon,
  withdrawal_returned: ArrowUturnDownIcon,
  deposit_reversed: ArrowUturnLeftIcon,
  receivable_collected: ArrowUturnLeftIcon,
};

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

export default function WalletView() {
  const app = useApp();
  // Adding funds goes through the gate, like the header pill: an account that still owes its
  // state + 18+ step does that first, not "Finish sign-up first." with no way to.
  const requireAccount = useRequireAccount();
  const accountReady = useAccountReady();
  const { balance, holdingsVersion, setBalance, refresh } = app;
  const userId = app.pageUser;
  const [params, setParams] = useSearchParams();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [payoutAccount, setPayoutAccount] = useState<PayoutAccount | null>(null);
  const [payoutOptions, setPayoutOptions] = useState<PayoutOption[]>(['bank']);
  const [signInFirst, setSignInFirst] = useState(false);
  // A short answer to Withdraw or to the ID check, titled for what the player asked.
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
  const setIdMessage = (message: string) => setNotice({ title: 'Verify your ID', message });
  const setWithdrawMessage = (message: string) => setNotice({ title: 'Withdraw', message });
  // Whop's ID page, waiting for the player's tap: opened from a tap, a new tab is never blocked.
  const [idPage, setIdPage] = useState<string | null>(null);
  // The ID check needs details sign-up skipped: ask for them, then run it again.
  const [details, setDetails] = useState<{ missing: IdentityDetail[] } | null>(null);
  const [selected, setSelected] = useState<WalletTransaction | null>(null);
  const [savedFilter, setFilterState] = useState<ActivityFilter>(() => {
    try {
      return (localStorage.getItem('wallet.filter') as ActivityFilter | null) ?? 'all';
    } catch {
      return 'all';
    }
  });
  const setFilter = (f: ActivityFilter) => {
    setFilterState(f);
    try {
      localStorage.setItem('wallet.filter', f);
    } catch {
      /* private mode */
    }
  };

  // `?sheet=deposit` opens Add funds once (a deep link, or Try again after a failed payment);
  // the sheet's own history entry makes Back close it.
  const [depositing, setDepositing] = useState(() => linkedSheet() === 'deposit' && accountReady);
  const depositLink = useRef(linkedSheet() === 'deposit' && !accountReady);
  useEffect(() => {
    if (!depositLink.current) return;
    depositLink.current = false;
    requireAccount(() => setDepositing(true), 'funds');
  }, [requireAccount]);
  // `?sheet=verify` (Profile's identity row): once the wallet is in, ask before starting the ID check.
  const verifyLink = useRef(linkedSheet() === 'verify');
  const [confirmVerify, setConfirmVerify] = useState(false);
  // Before the sheet adds its history entry (a passive effect), so Back lands on a clean URL.
  useLayoutEffect(() => {
    if (!params.has('sheet')) return;
    setParams(
      (p) => {
        p.delete('sheet');
        return p;
      },
      { replace: true },
    );
    // Mount only: the link has been read.
  }, []);

  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  const load = useCallback(async () => {
    try {
      const w = await api.wallet();
      if (!here.current) return;
      // Another account's: this tab hasn't heard of the switch yet. Never shown as this one's.
      if (w.userId && w.userId !== userId) return void refresh();
      setWallet((shown) => refreshedWallet(shown, w));
      setBalance(cents(w.balanceCents));
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, [setBalance, refresh, userId]);

  useEffect(() => {
    void load();
  }, [load, holdingsVersion]);
  useRetryWhenOnline(error !== null, () => void load());

  // Back from Whop's ID page (another tab): say so when the check passed.
  const kycBefore = useRef(wallet?.kycStatus);
  useEffect(() => {
    const prev = kycBefore.current;
    kycBefore.current = wallet?.kycStatus;
    if (prev === 'pending' && wallet?.kycStatus === 'verified') setIdMessage('You’re verified. Tap Withdraw to add your bank.');
    if (prev === 'pending' && wallet?.kycStatus === 'rejected') setIdMessage('We couldn’t verify your ID. Contact support and we’ll sort it out.');
  }, [wallet?.kycStatus]);
  // Back in this tab after a while: whose wallet it is, and where everything in it is now (even an
  // arrived withdrawal can come back). Never under an open form: what it says stays as it was opened.
  const formOpen = useRef(false);
  formOpen.current = depositing || withdrawing || details !== null;
  useEffect(() => {
    let checking = false;
    const back = async () => {
      if (document.visibilityState !== 'visible' || checking) return;
      checking = true;
      await refresh();
      if (here.current && !formOpen.current) await load();
      checking = false;
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, [refresh, load]);

  const more = Boolean(wallet?.nextCursor);
  const filters = wallet ? activityFilters(wallet.transactions, more) : [];
  // One they chose before, with nothing here to show under it and no chip to leave it by: All.
  const filter: ActivityFilter = filters.some((f) => f.id === savedFilter) ? savedFilter : 'all';
  const activity = wallet ? wallet.transactions.filter((t) => matchesFilter(t, filter)) : [];
  const activityList = useRef<HTMLUListElement>(null);
  const readOlder = async () => {
    const from = wallet?.nextCursor;
    if (!from) return;
    const older = await readOlderActivity(from, filter, api.olderActivity);
    setWallet((shown) => shown && withOlderActivity(shown, from, older));
  };

  const withdrawable: Cents = wallet ? cents(wallet.withdrawableCents) : 0n;
  const unplayed: Cents = wallet ? cents(wallet.unplayedCents) : 0n;
  const clearing: Cents = wallet?.clearingCents ? cents(wallet.clearingCents) : 0n;
  const clearsAt = wallet?.clearsAt ?? null;

  const withdrawFooter = wallet
    ? withdrawNote({ depositsEnabled: wallet.depositsEnabled !== false, withdrawalsEnabled: wallet.withdrawalsEnabled === true, withdrawable, unplayed, clearing, clearsAt, demo: wallet.demo === true })
    : '';

  const afterIdentity = async (session: IdentitySession) => {
    switch (session.status) {
      case 'verified':
        setIdMessage('You’re verified. Tap Withdraw to add your bank.');
        break;
      case 'rejected':
        setIdMessage('We couldn’t verify your ID. Contact support and we’ll sort it out.');
        break;
      default:
        // Asked after a round trip, so the browser would block a new tab: the player taps once more.
        if (session.verificationUrl) setIdPage(session.verificationUrl);
        else if (wallet?.kycMode === 'manual') setIdMessage('Thanks. We’ll email you to check your ID before your first withdrawal.');
        // Whop is checking it, or wants a closer look (ops are alerted): either way, not "a few minutes".
        else setIdMessage('Your ID is being reviewed. Check back later.');
    }
    await load();
  };

  /** Runs the ID check; when it still needs the legal name, birthday or address, asks for them first. */
  const checkIdentity = async () => {
    try {
      await afterIdentity(await api.startIdentityCheck(userId));
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'IDENTITY_DETAILS_REQUIRED')) throw e;
      setDetails({ missing: missingDetails(e.details.missing, app.user) });
    }
  };

  /** The ID check on its own (Profile's "Verify your ID"): whatever the balance. */
  const verifyId = async () => {
    setCheckingId(true);
    try {
      if (wallet?.kycStatus === 'rejected') setIdMessage('We couldn’t verify your ID. Contact support and we’ll sort it out.');
      else if (wallet?.kycStatus === 'verified') setIdMessage('You’re verified. Tap Withdraw to add your bank.');
      else await checkIdentity();
    } catch (e) {
      setIdMessage(message(e));
    } finally {
      setCheckingId(false);
    }
  };

  /**
   * Something to withdraw first (no ID check or bank form for a balance that can't go yet), then
   * the ID check (once), then the bank (once), then the amount.
   */
  const startWithdraw = async () => {
    if (wallet?.demo) {
      setWithdrawMessage(DEMO_NOTE);
      return;
    }
    const nothing = nothingToWithdraw(withdrawable, unplayed, clearing, clearsAt);
    if (nothing) {
      setWithdrawMessage(nothing);
      return;
    }
    if (wallet?.kycStatus !== 'verified') {
      await verifyId();
      return;
    }
    setCheckingId(true);
    try {
      const { account, options, signInFirst: fresh } = await api.payoutAccount();
      setPayoutAccount(account);
      setPayoutOptions(options);
      setSignInFirst(fresh);
      if (!account && wallet?.payoutMode !== 'whop') {
        // Manual payouts: we confirm the bank by email.
        openHosted(await api.payoutAccountLinkURL());
        return;
      }
      // Whop payouts with no bank yet: the sheet asks for it first.
      setWithdrawing(true);
    } catch (e) {
      setWithdrawMessage(message(e));
    } finally {
      setCheckingId(false);
    }
  };

  useEffect(() => {
    if (!verifyLink.current || !wallet) return;
    verifyLink.current = false;
    if (wallet.withdrawalsEnabled && wallet.kycStatus !== 'verified') setConfirmVerify(true);
    // Once, when the wallet first arrives.
  }, [wallet]);

  const closeAndReload = (close: () => void) => () => {
    close();
    void load();
  };

  const balanceUnavailable = !wallet && error !== null;

  return (
    <main className="page wallet-page">
      <h1 className="page-title">Wallet</h1>

      <section className="ig-section wallet-balance" aria-label="Balance">
        <span className="eyebrow">Balance</span>
        {balanceUnavailable ? (
          <span className="t-value wallet-balance-unavailable" aria-label="Balance unavailable">
            —
          </span>
        ) : (
          <span className="t-value">{formatMoney(balance)}</span>
        )}
        <div className="wallet-actions">
          <PrimaryButton className="btn-calm" onClick={() => requireAccount(() => setDepositing(true), 'funds')}>
            Add funds
          </PrimaryButton>
          <SecondaryButton loading={checkingId} disabled={wallet?.withdrawalsEnabled !== true} onClick={() => void startWithdraw()}>
            Withdraw
          </SecondaryButton>
        </div>
        {balanceUnavailable ? (
          <p className="wallet-balance-note" role="status">
            Balance unavailable.
          </p>
        ) : (
          withdrawFooter && <p className="wallet-balance-note">{withdrawFooter}</p>
        )}
      </section>

      <section className="wallet-activity" aria-labelledby="wallet-activity">
        <h2 className="eyebrow ig-header" id="wallet-activity">
          Activity
        </h2>
        {filters.length > 0 && (
          <ChipRow className="wallet-filters" label="Show activity" options={filters} value={filter} onChange={setFilter} />
        )}
        <div className="ig-section" style={{ marginTop: 9.33 }}>
          {wallet ? (
            <ul ref={activityList} className="wallet-tx-list loaded" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {wallet.transactions.length === 0 ? (
                <li className="ig-message tertiary">No activity yet. Deposits, rips and sell-backs show up here.</li>
              ) : (
                activity.length === 0 && <li className="ig-message tertiary">{more ? 'Nothing recent' : 'Nothing here yet'}</li>
              )}
              {activity.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} withdrawal={wallet.withdrawals.find((w) => w.id === tx.detail?.withdrawalId)} onOpen={() => setSelected(tx)} />
              ))}
            </ul>
          ) : error ? (
            <div className="ig-message wallet-error">
              <p style={{ margin: 0 }}>{error}</p>
              <SecondaryButton compact onClick={() => void load()}>
                Try again
              </SecondaryButton>
            </div>
          ) : (
            <ul className="wallet-tx-list" aria-busy="true" aria-label="Loading" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className="ig-row wallet-tx-skeleton" aria-hidden="true">
                  <span className="wallet-tx-icon" />
                  <span className="ig-row-text">
                    <span className="sk sk-title" />
                    <span className="sk sk-sub" />
                  </span>
                  <span className="sk sk-amount" />
                </li>
              ))}
            </ul>
          )}
        </div>
        <ShowOlder key={filter} more={more} read={readOlder} shown={activity.length} list={activityList} />
      </section>

      <DepositSheet
        open={depositing}
        onClose={() => {
          setDepositing(false);
          void load();
        }}
      />
      {wallet?.withdrawalsEnabled === true && (
        <>
          <WithdrawSheet
            open={withdrawing}
            onClose={closeAndReload(() => setWithdrawing(false))}
            withdrawable={withdrawable}
            account={payoutAccount}
            options={payoutOptions}
            payoutMode={wallet.payoutMode}
            signInFirst={signInFirst}
          />
        </>
      )}
      <IdentityDetailsSheet
        open={details !== null}
        missing={details?.missing ?? null}
        onClose={() => setDetails(null)}
        onDone={() => {
          setDetails(null);
          setCheckingId(true);
          checkIdentity()
            .catch((e: unknown) => setIdMessage(message(e)))
            .finally(() => setCheckingId(false));
        }}
      />
      <TransactionDetailSheet
        tx={selected}
        withdrawals={wallet?.withdrawals ?? []}
        onClose={() => setSelected(null)}
        onWithdraw={
          wallet?.withdrawalsEnabled === true
            ? () => {
                setSelected(null);
                void startWithdraw();
              }
            : undefined
        }
      />
      <Alert title={notice?.title ?? ''} message={notice?.message ?? null} onDismiss={() => setNotice(null)} />
      <SystemAlert
        open={confirmVerify}
        title="Verify your ID"
        message="You need to verify your ID before your first withdrawal."
        onEscape={() => setConfirmVerify(false)}
      >
        <button type="button" className="alert-button" onClick={() => setConfirmVerify(false)}>
          Not now
        </button>
        <button
          type="button"
          className="alert-button bold"
          onClick={() => {
            setConfirmVerify(false);
            void verifyId();
          }}
        >
          Verify
        </button>
      </SystemAlert>
      <SystemAlert
        open={idPage !== null}
        title="Verify your ID"
        message="Whop, our payments partner, checks your ID in a new tab. Have your photo ID ready. Come back here when you’re done."
        onEscape={() => setIdPage(null)}
      >
        <button type="button" className="alert-button" onClick={() => setIdPage(null)}>
          Not now
        </button>
        <button
          type="button"
          className="alert-button bold"
          onClick={() => {
            if (idPage) openHosted(idPage);
            setIdPage(null);
          }}
        >
          Continue
        </button>
      </SystemAlert>
    </main>
  );
}

function TransactionRow({ tx, withdrawal, onOpen }: { tx: WalletTransaction; withdrawal?: Withdrawal; onOpen: () => void }) {
  const Icon = ICONS[tx.kind] ?? CircleIcon;
  const amount = cents(tx.amountCents);
  // Where a withdrawal is, on the row it was asked for in (its money coming back has a row of its own).
  const subject = withdrawal && tx.kind === 'withdrawal_requested' ? withdrawalStatus(withdrawal) : activitySubject(tx);
  return (
    <li style={{ '--sep-inset': '56px' } as CSSProperties} className="wallet-tx-item">
      <button type="button" className="ig-row" onClick={onOpen}>
        <span className="wallet-tx-icon" aria-hidden="true">
          <Icon size={18} strokeWidth={2} />
        </span>
        <span className="ig-row-text">
          <span className="t-subheadline">{activityTitle(tx)}</span>
          <span className="t-footnote tertiary">
            {subject && <>{subject} · </>}
            <time dateTime={tx.createdAt}>{relativeTime(tx.createdAt)}</time>
          </span>
        </span>
        <span className={`wallet-tx-amount ${amount > 0n ? 'positive' : ''}`}>{signedMoney(tx.amountCents)}</span>
      </button>
    </li>
  );
}
