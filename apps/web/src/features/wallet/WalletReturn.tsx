/**
 * /wallet/return: where Coinflow's hosted pages send the browser back (COINFLOW_RETURN_URL_WEB).
 * After a deposit checkout it does what DepositSheet.waitForCredit does on iOS: check the deposit
 * every second for up to 20 tries, then hand it to the session model to keep watching. The ID
 * check and bank-link pages land here too, with no deposit pending: back to the wallet.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../api/client';
import { PrimaryButton, SecondaryButton } from '../../design/components';
import { useApp } from '../../app/model';
import { cents } from '../../lib/money';
import { clearPendingDeposit, markResumeCredited, readPendingDeposit } from './pendingDeposit';
import './wallet.css';

type Phase = { kind: 'checking' } | { kind: 'declined' } | { kind: 'waiting' };

export default function WalletReturn() {
  const app = useApp();
  const navigate = useNavigate();
  const [pending] = useState(readPendingDeposit);
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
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
          // Only a credited "Pay and open" may open the box without another tap.
          markResumeCredited(pending.depositId);
          appRef.current.applyBalance(cents(res.balanceCents));
          navigate(pending.resumeTo, { replace: true });
          return;
        }
        if (res.deposit.status === 'failed') {
          clearPendingDeposit();
          setPhase({ kind: 'declined' });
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
          <p className="t-headline">That card was declined.</p>
          <p className="t-subheadline secondary">Try another card.</p>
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
