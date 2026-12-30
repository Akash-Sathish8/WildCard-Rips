/**
 * OWNER: wallet. One activity row in full (iOS TransactionDetailSheet in Features/Wallet/Activity.swift):
 * the amount, what it was, when, and where it leads (the pull's proof, the shipment, the
 * withdrawal's status).
 */
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { PullView, Shipment, WalletTransaction, Withdrawal } from '../../api/types';
import { GlassButton, SecondaryButton, Sheet, SheetBar } from '../../design/components';
import { capitalized, useNoun } from '../../lib/categories';
import { cents, formatMoney } from '../../lib/money';
import { activityTitle } from '../../lib/walletActivity';
import { withdrawalDates, withdrawalNext, withdrawalRef, withdrawalState, withdrawalStatus } from '../../lib/withdrawals';
import { LINKS } from '../auth/links';
import { PullFairnessSheet } from '../fairness/PullFairnessSheet';
import { trackingURL } from '../shipping/ShipmentsView';


const SHIPMENT_STATUS: Record<Shipment['status'], string> = {
  requested: 'Getting ready',
  shipped: 'On its way',
  delivered: 'Delivered',
  canceled: 'Canceled',
};

export const signedMoney = (amountCents: string) => {
  const amount = cents(amountCents);
  return (amount > 0n ? '+' : '') + formatMoney(amount);
};

export function TransactionDetailSheet({
  tx,
  withdrawals,
  onClose,
  onWithdraw,
}: {
  tx: WalletTransaction | null;
  withdrawals: readonly Withdrawal[];
  onClose: () => void;
  /** Start another withdrawal, after one came back. Absent: they're closed. */
  onWithdraw?: () => void;
}) {
  // What it showed stays while the sheet leaves.
  const [shown, setShown] = useState(tx);
  if (tx && tx !== shown) setShown(tx);
  return (
    <Sheet open={tx !== null} onClose={onClose} label="Details" detent="medium" grabber>
      <SheetBar title="Details" trailing={<GlassButton onClick={onClose}>Done</GlassButton>} />
      {shown && <Detail tx={shown} withdrawals={withdrawals} onWithdraw={onWithdraw} />}
    </Sheet>
  );
}

function Detail({ tx, withdrawals, onWithdraw }: { tx: WalletTransaction; withdrawals: readonly Withdrawal[]; onWithdraw?: () => void }) {
  const noun = useNoun();
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [proof, setProof] = useState<PullView | null>(null);
  const [proofOpen, setProofOpen] = useState(false);
  const [loadingProof, setLoadingProof] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const d = tx.detail ?? {};
  const withdrawal = d.withdrawalId ? withdrawals.find((w) => w.id === d.withdrawalId) : undefined;
  const positive = cents(tx.amountCents) > 0n;

  useEffect(() => {
    setShipment(null);
    if (!d.shipmentId) return;
    let live = true;
    api
      .shipments()
      .then((r) => live && setShipment(r.shipments.find((s) => s.id === d.shipmentId) ?? null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [d.shipmentId]);

  const openProof = async () => {
    if (!d.pullId) return;
    setLoadingProof(true);
    try {
      setProof(await api.pull(d.pullId));
      setProofOpen(true);
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setLoadingProof(false);
    }
  };

  const tracking = shipment?.trackingNumber ? { text: `${shipment.carrier ?? ''} ${shipment.trackingNumber}`.trim(), url: trackingURL(shipment.carrier, shipment.trackingNumber) } : null;

  return (
    <div className="ios-sheet-body tx-detail">
      <div className="tx-detail-hero">
        <p className={`tx-detail-amount t-value ${positive ? 'positive' : ''}`}>{signedMoney(tx.amountCents)}</p>
        <p className="t-subheadline secondary">{activityTitle(tx)}</p>
      </div>
      {/* Before the facts: on a phone the sheet shows only the top of them. */}
      {withdrawal && <WithdrawalNext w={withdrawal} onWithdraw={onWithdraw} />}
      <dl className="ig-section tx-detail-facts">
        <Fact label="Date" value={dateTime(tx.createdAt)} />
        {d.packName && <Fact label="Pack" value={d.packName} />}
        {d.itemTitle && <Fact label={capitalized(noun.one)} value={d.itemTitle} />}
        {withdrawal && <WithdrawalFacts w={withdrawal} />}
        {shipment && <Fact label="Shipment" value={SHIPMENT_STATUS[shipment.status]} />}
        {tracking && (
          <div className="tx-fact">
            <dt>Tracking</dt>
            <dd>{tracking.url ? <a href={tracking.url} target="_blank" rel="noreferrer">{tracking.text}</a> : tracking.text}</dd>
          </div>
        )}
      </dl>
      {d.pullId && (
        <>
          <button type="button" className="ig-section ig-row tx-proof" onClick={() => void openProof()} disabled={loadingProof} aria-busy={loadingProof || undefined}>
            <span className="ig-row-text">
              <span className="t-subheadline">Provable Odds</span>
            </span>
            {loadingProof ? <span className="spinner" role="status" aria-label="Loading" /> : <span aria-hidden="true" className="tx-chevron">›</span>}
          </button>
          {problem && (
            <p className="ios-sheet-error" role="alert">
              {problem}
            </p>
          )}
        </>
      )}
      {!withdrawal && <p className="tx-ref t-footnote tertiary">Ref {tx.id.slice(0, 8)}</p>}
      {proof && <PullFairnessSheet pull={proof} open={proofOpen} onClose={() => setProofOpen(false)} />}
    </div>
  );
}

const dateTime = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

function WithdrawalFacts({ w }: { w: Withdrawal }) {
  const state = withdrawalState(w);
  const unsent = state === 'processing' || state === 'waiting' || state === 'held';
  const back = state === 'returned' || state === 'declined';
  const expected = withdrawalDates(w);
  return (
    <>
      {unsent && <Fact label="Transfer fee" value="Set when it’s sent" />}
      {back && <Fact label="Transfer fee" value="None" />}
      {back && <Fact label="Back in your balance" value={formatMoney(cents(w.amountCents))} />}
      {w.feeCents && <Fact label="Transfer fee" value={`−${formatMoney(cents(w.feeCents))}`} />}
      {w.receiveCents && <Fact label="You receive" value={formatMoney(cents(w.receiveCents))} />}
      {expected && <Fact label="Expected" value={expected} />}
      {state === 'arrived' && w.arrivedAt && <Fact label="Arrived" value={dateTime(w.arrivedAt)} />}
      {w.updatedAt && <Fact label="Last update" value={dateTime(w.updatedAt)} />}
      <Fact label="Reference" value={withdrawalRef(w)} />
    </>
  );
}

function WithdrawalNext({ w, onWithdraw }: { w: Withdrawal; onWithdraw?: () => void }) {
  const next = withdrawalNext(w);
  return (
    <div className="tx-next">
      <p className="t-headline">{withdrawalStatus(w)}</p>
      <p className="t-subheadline secondary">{next.text}</p>
      {next.again && onWithdraw && <SecondaryButton onClick={onWithdraw}>Withdraw again</SecondaryButton>}
      {next.support && (
        <a className="tx-support t-subheadline" href={`mailto:${LINKS.email}?subject=${encodeURIComponent(`Withdrawal ${withdrawalRef(w)}`)}`}>
          Contact support
        </a>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="tx-fact">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
