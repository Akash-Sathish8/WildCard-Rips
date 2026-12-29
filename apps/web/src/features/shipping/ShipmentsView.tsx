/**
 * OWNER: wallet (shipping). Port of ShipmentsView (apps/ios/Rip/Features/Shipping/ShippingGate.swift):
 * every bottle the user asked us to ship, with its status (Getting ready, On its way, Delivered,
 * Canceled), date, address, and tracking links for UPS, USPS and FedEx. Profile renders it at
 * /profile/shipments under its own nav bar and large title.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { stillOf } from '../../art/items3d';
import { keepUnits } from '../../lib/itemLabel';
import { useNavigate } from 'react-router';
import { api } from '../../api/client';
import { SecondaryButton } from '../../design/components';
import type { Shipment } from '../../api/types';
import { ShowOlder } from '../../design/ShowOlder';
import { refreshed, withOlder, type Pages } from '../../lib/pages';
import { SlowNote } from '../../design/SlowNote';
import { useRetryWhenOnline } from '../../lib/useRetryWhenOnline';
import { ErrorState } from '../packs/shared';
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

/** What the date beside it is. */
const WHEN: Record<Shipment['status'], string> = { requested: 'Asked for', shipped: 'Shipped', delivered: 'Delivered', canceled: 'Asked for' };
/** How many of the three stages are behind it: getting ready, on its way, delivered. */
const STEP: Record<Shipment['status'], number> = { requested: 1, shipped: 2, delivered: 3, canceled: 0 };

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

/** `.dateTime.month().day()`: "Nov 13"; with its year, once that isn't this one. */
const monthDay = (iso: string) => {
  const at = new Date(iso);
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};

const PAGE = 20;
const pageOf = (r: Awaited<ReturnType<typeof api.shipmentsPage>>): Pages<Shipment> => ({ rows: r.shipments, nextCursor: r.nextCursor });

/** The item's photo; the parcel when there is none, or it won't load. */
function Photo({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url) return <ShippingBoxIcon size={26} strokeWidth={1.3} />;
  return <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(url)} />;
}

export default function ShipmentsView() {
  const noun = useNoun();
  const navigate = useNavigate();
  const [pages, setPages] = useState<Pages<Shipment> | null>(null);
  const shipments = pages?.rows ?? null;
  const list = useRef<HTMLUListElement>(null);
  /** On screen now, so coming back reads those again, older ones too. */
  const shown = useRef(0);
  shown.current = shipments?.length ?? 0;
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const fresh = pageOf(await api.shipmentsPage(Math.min(100, Math.max(PAGE, shown.current))));
      setPages((had) => refreshed(had, fresh));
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

  useRetryWhenOnline(error !== null, () => void load());

  const readOlder = async () => {
    const from = pages?.nextCursor;
    if (!from) return;
    const older = pageOf(await api.shipmentsPage(PAGE, from));
    setPages((had) => had && withOlder(had, from, older));
  };

  if (shipments === null) {
    return error ? (
      <ErrorState message={error} retry={() => void load()} />
    ) : (
      <div className="ig-loading shipments-list">
        <span className="spinner" role="status" aria-label="Loading" />
        <SlowNote />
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
    <>
      <ul ref={list} className="shipments-list">
        {shipments.map((s) => {
          const url = s.trackingNumber ? trackingURL(s.carrier, s.trackingNumber) : null;
          const at = s.deliveredAt ?? s.shippedAt ?? s.createdAt;
          return (
            <li key={s.id} className="ig-section ig-row shipment-row">
              <div className="shipment-item">
                <span className="shipment-thumb" aria-hidden="true">
                  <Photo url={stillOf(s.item)} />
                </span>
                <span className="shipment-words">
                  <span className="shipment-status">{STATUS[s.status]}</span>
                  {s.item && <span className="t-subheadline shipment-title">{keepUnits(s.item.title)}</span>}
                  <time className="t-footnote secondary" dateTime={at}>
                    {WHEN[s.status]} {monthDay(at)}
                  </time>
                </span>
              </div>
              {s.status !== 'canceled' && (
                <span className="shipment-steps" data-step={STEP[s.status]} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              )}
              <span className="t-footnote secondary">{addressOneLine(s.address)}</span>
              {s.trackingNumber && <span className="t-footnote secondary shipment-number">{`${s.carrier ?? 'Tracking'} ${s.trackingNumber}`}</span>}
              {s.status === 'requested' && <span className="t-footnote secondary">Tracking shows here once it ships.</span>}
              {url && s.status !== 'canceled' && (
                <a className="btn btn-secondary shipment-link" href={url} target="_blank" rel="noopener noreferrer">
                  Track with {s.carrier}
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <ShowOlder more={Boolean(pages?.nextCursor)} read={readOlder} shown={shipments.length} list={list} />
    </>
  );
}
