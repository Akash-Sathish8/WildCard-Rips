/**
 * /wallet/return: where Whop's checkout sends the tab when it's done (WHOP_RETURN_URL_WEB), with
 * `status` succeeded, failed or canceled. Paid: it does what DepositSheet.waitForCredit does on
 * iOS, checking the deposit every second for up to 20 tries, then handing it to the session model
 * to keep watching. Declined: say so. Canceled, or no deposit pending in this tab: back where the
 * player was.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../api/client';
import { PrimaryButton, SecondaryButton } from '../../design/components';
import { useApp } from '../../app/model';
import { depositStands } from '../../lib/creditWait';
import { cents } from '../../lib/money';
import { checkoutOutcome, clearPendingDeposit, markResumeCredited, readDepositInFlight, readPendingDeposit, retryPath } from './pendingDeposit';
import './wallet.css';

type Phase = { kind: 'checking' } | { kind: 'declined' } | { kind: 'waiting' };

export default function WalletReturn() {
  const app = useApp();
  const navigate = useNavigate();
  const [kept] = useState(readPendingDeposit);
  const [userId] = useState(() => app.user?.id);
  /** Someone else's payment, back in a tab they no longer have: nothing to say about it here. */
  const theirs = kept?.userId !== undefined && userId !== undefined && kept.userId !== userId;
  const pending = theirs ? null : kept;
  const payer = kept?.userId ?? userId;
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const started = useRef(false);
  const appRef = useRef(app);
  appRef.current = app;

  useEffect(() => {
    const outcome = checkoutOutcome(window.location.search);
    // Kept for its payer: Add funds says it's processing when they're back.
    if (theirs && outcome !== 'canceled' && outcome !== 'failed') appRef.current.watchDeposit(kept!.depositId, payer);
    if (!pending || outcome === 'canceled') {
      // Nothing paid here (or this tab has no deposit): back, and the wallet reloads itself.
      if (pending) appRef.current.depositSettled(pending.depositId, payer);
      if (!theirs) clearPendingDeposit();
      void appRef.current.refresh();
      navigate(pending?.resumeTo ?? '/wallet', { replace: true });
      return;
    }
    if (outcome === 'failed') {
      // The checkout reopens for another card: start again from the sheet.
      appRef.current.depositSettled(pending.depositId, payer);
      clearPendingDeposit();
      setPhase({ kind: 'declined' });
      return;
    }
    if (started.current) return;
    started.current = true;
    // Paid, or still on its way (`processing`): kept on this device and watched from now, so a
    // reload or a closed tab never forgets it, and Add funds says it's processing until it lands.
    appRef.current.watchDeposit(pending.depositId, payer);
    // Back from the bank's step of a wallet charge: that charge.
    const chargeId = payer ? readDepositInFlight(payer)?.chargeId : undefined;
    let cancelled = false;
    void (async () => {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (cancelled) return;
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1000));
        const res = await api.depositStatus(pending.depositId).catch(() => null);
        if (!res || cancelled) continue;
        const { status } = depositStands(res, chargeId);
        if (status === 'succeeded') {
          appRef.current.depositSettled(pending.depositId, payer);
          clearPendingDeposit();
          // Only a credited "Pay and rip" may open the box without another tap.
          markResumeCredited(pending.depositId);
          appRef.current.applyBalance(cents(res.balanceCents));
          navigate(pending.resumeTo, { replace: true });
          return;
        }
        if (status === 'failed' || status === 'declined') {
          appRef.current.depositSettled(pending.depositId, payer);
          clearPendingDeposit();
          setPhase({ kind: 'declined' });
          return;
        }
      }
      if (cancelled) return;
      // Paid (or still on its way): the app keeps checking and the balance updates on its own.
      clearPendingDeposit();
      setPhase({ kind: 'waiting' });
    })();
    return () => {
      cancelled = true;
      started.current = false;
    };
  }, [pending, kept, theirs, payer, navigate]);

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
          <p className="t-headline">That payment didn’t go through.</p>
          <p className="t-subheadline secondary">Try another card.</p>
          <div style={{ height: 8 }} />
          <PrimaryButton onClick={() => navigate(retryPath(resumeTo), { replace: true })}>Try again</PrimaryButton>
          <SecondaryButton onClick={() => navigate(resumeTo, { replace: true })}>Not now</SecondaryButton>
        </div>
      ) : (
        <div aria-live="polite">
          <p className="t-headline">Processing.</p>
          <p className="t-subheadline secondary">Your balance updates once it’s confirmed.</p>
          <div style={{ height: 8 }} />
          <PrimaryButton onClick={() => navigate(resumeTo, { replace: true })}>Done</PrimaryButton>
        </div>
      )}
    </main>
  );
}
