/**
 * /wallet/return: where Whop sends the browser back (WHOP_RETURN_URL_WEB). After the embedded
 * checkout (paid, or back from a 3-D Secure step) Whop adds `?payment=…&status=succeeded|failed|canceled`;
 * a failed or canceled one shows the declined screen at once. Otherwise it does what
 * DepositSheet.waitForCredit does on iOS: check the deposit every second for up to 20 tries, then
 * hand it to the session model to keep watching. Whop's ID check and payout portal land here too,
 * with no deposit pending: back to the wallet.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { PrimaryButton, SecondaryButton } from '../../design/components';
import { useApp } from '../../app/model';
import { cents } from '../../lib/money';
import { clearPendingDeposit, readPendingDeposit } from './pendingDeposit';
import './wallet.css';

type Phase = { kind: 'checking' } | { kind: 'declined'; canceled: boolean } | { kind: 'waiting' };

export default function WalletReturn() {
  const app = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // What the checkout reported. A redirect can't credit anything; only the webhook does.
  const outcome = params.get('status');
  const [pending] = useState(readPendingDeposit);
  const [phase, setPhase] = useState<Phase>(() =>
    pending && (outcome === 'failed' || outcome === 'canceled') ? { kind: 'declined', canceled: outcome === 'canceled' } : { kind: 'checking' },
  );
  const started = useRef(false);
  const appRef = useRef(app);
  appRef.current = app;

  useEffect(() => {
    if (!pending) {
      // An ID check or bank link finished (or this tab has no deposit): the wallet reloads itself.
      void appRef.current.refresh();
      navigate('/wallet', { replace: true });
      return;
    }
    if (phase.kind === 'declined') {
      // The deposit stays open (unpaid); "Try again" starts a fresh one.
      clearPendingDeposit();
      return;
    }
    if (started.current) return;
    started.current = true;
    let cancelled = false;
    void (async () => {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (cancelled) return;
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1000));
        const res = await api.depositStatus(pending.depositId).catch(() => null);
        if (!res || cancelled) continue;
        if (res.deposit.status === 'succeeded') {
          clearPendingDeposit();
          appRef.current.applyBalance(cents(res.balanceCents));
          navigate(pending.resumeTo, { replace: true });
          return;
        }
        if (res.deposit.status === 'failed') {
          clearPendingDeposit();
          setPhase({ kind: 'declined', canceled: false });
          return;
        }
      }
      if (cancelled) return;
      // Paid (or still on its way): the session keeps checking and the balance updates on its own.
      clearPendingDeposit();
      appRef.current.watchDeposit(pending.depositId);
      setPhase({ kind: 'waiting' });
    })();
    return () => {
      cancelled = true;
      started.current = false;
    };
    // `phase` is read for the first run only (declined straight from the redirect).
  }, [pending, navigate]);

  const resumeTo = pending?.resumeTo ?? '/wallet';

  return (
    <main className="wallet-return">
      {phase.kind === 'checking' ? (
        <div aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          <p className="t-subheadline secondary">Adding your funds…</p>
        </div>
      ) : phase.kind === 'declined' ? (
        <div role="alert">
          <p className="t-headline">{phase.canceled ? 'Payment canceled.' : 'That payment didn’t go through.'}</p>
          <p className="t-subheadline secondary">{phase.canceled ? 'Nothing was charged.' : 'Try another card.'}</p>
          <div style={{ height: 8 }} />
          <PrimaryButton onClick={() => navigate('/wallet?sheet=deposit', { replace: true })}>Try again</PrimaryButton>
          <SecondaryButton onClick={() => navigate(resumeTo, { replace: true })}>Not now</SecondaryButton>
        </div>
      ) : (
        <div aria-live="polite">
          <p className="t-headline">Paid.</p>
          <p className="t-subheadline secondary">Your balance will update shortly.</p>
          <div style={{ height: 8 }} />
          <PrimaryButton onClick={() => navigate(resumeTo, { replace: true })}>Done</PrimaryButton>
        </div>
      )}
    </main>
  );
}
