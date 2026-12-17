/**
 * OWNER: wallet. One activity row in full (iOS TransactionDetailSheet in Features/Wallet/Activity.swift):
 * the amount, what it was, when, and where it leads (the pull's proof, the shipment, the
 * withdrawal's status).
 */
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { PullView, Shipment, WalletTransaction, Withdrawal } from '../../api/types';
import { GlassButton, Sheet, SheetBar } from '../../design/components';
import { capitalized, useNoun } from '../../lib/categories';
import { cents, formatMoney } from '../../lib/money';
import { activityTitle } from '../../lib/walletActivity';
import { withdrawalExpected, withdrawalStatus } from '../../lib/withdrawals';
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
}: {
  tx: WalletTransaction | null;
  withdrawals: readonly Withdrawal[];
  onClose: () => void;
}) {
  // What it showed stays while the sheet leaves.
  const [shown, setShown] = useState(tx);
  if (tx && tx !== shown) setShown(tx);
  return (
    <Sheet open={tx !== null} onClose={onClose} label="Details" detent="medium" grabber>
      <SheetBar title="Details" trailing={<GlassButton onClick={onClose}>Done</GlassButton>} />
      {shown && <Detail tx={shown} withdrawals={withdrawals} />}
    </Sheet>
  );
}

function Detail({ tx, withdrawals }: { tx: WalletTransaction; withdrawals: readonly Withdrawal[] }) {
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
      <dl className="ig-section tx-detail-facts">
        <Fact label="Date" value={new Date(tx.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })} />
        {d.packName && <Fact label="Pack" value={d.packName} />}
        {d.itemTitle && <Fact label={capitalized(noun.one)} value={d.itemTitle} />}
        {withdrawal && <Fact label="Status" value={withdrawalStatus(withdrawal)} />}
        {withdrawal && withdrawalExpected(withdrawal) && <Fact label="Expected" value={capitalized(withdrawalExpected(withdrawal)!)} />}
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
      <p className="tx-ref t-footnote tertiary">Ref {tx.id.slice(0, 8)}</p>
      {proof && <PullFairnessSheet pull={proof} open={proofOpen} onClose={() => setProofOpen(false)} />}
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
