/**
 * OWNER: wallet (shipping). Port of ShipmentsView (apps/ios/Rip/Features/Shipping/ShippingGate.swift):
 * every bottle the user asked us to ship, with its status (Getting ready, On its way, Delivered,
 * Canceled), date, address, and tracking links for UPS, USPS and FedEx. Profile renders it at
 * /profile/shipments under its own nav bar and large title.
 */
import { useCallback, useEffect, useState } from 'react';
import { keepUnits } from '../../lib/itemLabel';
import { useNavigate } from 'react-router';
import { api } from '../../api/client';
import { SecondaryButton } from '../../design/components';
import type { Shipment } from '../../api/types';
import { ShippingBoxIcon } from '../wallet/icons';
import { addressOneLine } from './address';
import '../wallet/wallet.css';
import './shipping.css';
import { aNoun, useNoun } from '../../lib/categories';

const STATUS: Record<Shipment['status'], string> = {
  requested: 'Getting ready',
  shipped: 'On its way',
  delivered: 'Delivered',
  canceled: 'Canceled',
};

/** The carrier's tracking page, or null for a carrier we don't know. */
export function trackingURL(carrier: string | null, number: string): string | null {
  const n = encodeURIComponent(number);
  switch (carrier?.toLowerCase()) {
    case 'ups':
      return `https://www.ups.com/track?tracknum=${n}`;
    case 'usps':
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
    case 'fedex':
      return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
    default:
      return null;
  }
}

/** `.dateTime.month().day()`: "Nov 13". */
const monthDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export default function ShipmentsView() {
  const noun = useNoun();
  const navigate = useNavigate();
  const [shipments, setShipments] = useState<Shipment[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setShipments((await api.shipments()).shipments);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  }, []);

  useEffect(() => {
    void load();
    // Back from a carrier's page in another tab: tracking may have changed.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  if (shipments === null) {
    return error ? (
      <div className="ig-section shipments-list shipments-error" role="alert">
        <p className="ig-message" style={{ margin: 0 }}>
          {error}
        </p>
        <SecondaryButton compact onClick={() => void load()}>
          Try again
        </SecondaryButton>
      </div>
    ) : (
      <div className="ig-loading shipments-list">
        <span className="spinner" role="status" aria-label="Loading" />
      </div>
    );
  }

  if (shipments.length === 0) {
    return (
      <div className="unavailable-view">
        <ShippingBoxIcon size={62} strokeWidth={1.3} />
        <h2>No shipments yet</h2>
        <p>Ship {aNoun(noun)} from your collection.</p>
        {/* The next step, not a dead end. */}
        <SecondaryButton compact className="shipments-empty-cta" onClick={() => navigate('/collection')}>
          Go to collection
        </SecondaryButton>
      </div>
    );
  }

  return (
    <ul className="ig-section shipments-list">
      {shipments.map((s) => {
        const url = s.trackingNumber ? trackingURL(s.carrier, s.trackingNumber) : null;
        const tracking = s.trackingNumber ? `${s.carrier ?? 'Tracking'} ${s.trackingNumber}` : null;
        return (
          <li key={s.id} className="ig-row shipment-row">
            <div className="shipment-head">
              <span className="t-subheadline">{STATUS[s.status]}</span>
              <time className="t-footnote tertiary" dateTime={s.createdAt}>
                {monthDay(s.createdAt)}
              </time>
            </div>
            {s.item && (
              <div className="shipment-item">
                <span className="shipment-thumb" aria-hidden="true">
                  {s.item.imageUrl ? <img src={s.item.imageUrl} alt="" loading="lazy" decoding="async" /> : <ShippingBoxIcon size={20} strokeWidth={1.3} />}
                </span>
                <span className="t-subheadline">{keepUnits(s.item.title)}</span>
              </div>
            )}
            <span className="t-footnote secondary">{addressOneLine(s.address)}</span>
            {tracking &&
              (url ? (
                <a className="t-footnote shipment-link" href={url} target="_blank" rel="noopener noreferrer">
                  {tracking}
                </a>
              ) : (
                <span className="t-footnote secondary">{tracking}</span>
              ))}
          </li>
        );
      })}
    </ul>
  );
}
