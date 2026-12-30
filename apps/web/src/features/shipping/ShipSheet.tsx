/**
 * OWNER: wallet (shipping). Port of ShipSheet (apps/ios/Rip/Features/Shipping/ShippingGate.swift):
 * ship-to address with Change, fee ($9.99 on every shipment), "Ship it"; ADDRESS_REQUIRED opens the address
 * form (with who it goes to); SHIP_REGION_BLOCKED explains ground-only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { itemLabel, keepUnits } from '../../lib/itemLabel';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import type { PullView, ShipQuote, Shipment } from '../../api/types';
import { GlassButton, Hairline, PrimaryButton, Sheet, SheetBar } from '../../design/components';
import { SlowNote } from '../../design/SlowNote';
import { useApp } from '../../app/model';
import { cents, formatMoney, type Cents } from '../../lib/money';
import { stateName } from '../../lib/rules';
import { ItemFrontCard } from '../collection/ItemFrontCard';
import { ExclamationCircleIcon, ShippingBoxFillIcon, ShippingBoxIcon } from '../wallet/icons';
import { addressOneLine } from './address';
import { AddressForm } from './AddressForm';
import { DepositSheet } from '../wallet/DepositSheet';
// The front card's styles live with the collection; the rip screen shows this sheet too.
import '../collection/collection.css';
import '../wallet/wallet.css';
import './shipping.css';

export interface ShipSheetProps {
  pull: PullView;
  open: boolean;
  onClose: () => void;
  onShipped?: (result: { shipment: Shipment; pull: PullView; balance: Cents }) => void;
}

export function ShipSheet(props: ShipSheetProps) {
  // A fresh sheet (quote, key, state) every time it opens, like a SwiftUI sheet's @State.
  return (
    <Sheet open={props.open} onClose={props.onClose} label="Ship to me" detent="large">
      <div className="ios-sheet">
        <ShipBody {...props} />
      </div>
    </Sheet>
  );
}

function ShipBody({ pull, onClose, onShipped }: ShipSheetProps) {
  const app = useApp();
  const { refresh } = app;
  const [quote, setQuote] = useState<ShipQuote | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);
  const [shipped, setShipped] = useState<Shipment | null>(null);
  const [addingFunds, setAddingFunds] = useState(false);
  // The server refused for funds though the balance here looked enough.
  const [shortAtServer, setShortAtServer] = useState(false);
  // Reused across retries until the server definitely refuses, so a lost response can't ship twice.
  const key = useRef(newIdempotencyKey('ship'));

  const load = useCallback(async () => {
    try {
      setQuote((await api.shipQuote(pull.id)).quote);
      setLoadError(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_FOUND') void refresh();
      setLoadError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  }, [pull.id, refresh]);

  useEffect(() => {
    void load();
  }, [load]);

  const addressRequired = quote?.blockedReason === 'ADDRESS_REQUIRED';
  const showingForm = editingAddress || addressRequired;

  const ship = async (q: ShipQuote) => {
    setWorking(true);
    setError(null);
    try {
      const res = await api.ship(pull.id, q.feeCents, key.current);
      const balance = cents(res.balanceCents);
      app.applyBalance(balance);
      setShipped(res.shipment);
      onShipped?.({ shipment: res.shipment, pull: res.pull, balance });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.isDefiniteRefusal) key.current = newIdempotencyKey('ship');
        switch (e.code) {
          case 'INVALID_STATE': {
            // Already asked for (a tap whose answer was lost, or another phone): that shipment, not an error.
            const mine = await api.shipments().then((r) => r.shipments.find((s) => s.pullId === pull.id && s.status !== 'canceled'), () => undefined);
            const fresh = mine ? await api.pull(pull.id).catch(() => null) : null;
            if (mine && fresh) {
              setShipped(mine);
              onShipped?.({ shipment: mine, pull: fresh, balance: app.balance });
              void app.refresh();
            } else setError('It’s no longer in your collection.');
            break;
          }
          case 'INSUFFICIENT_FUNDS':
            // The balance here was out of date (or the fee went up): the server's is the one that
            // counts. With it, the footer says what's short and offers Add funds.
            await app.refresh();
            setShortAtServer(true);
            break;
          case 'PRICE_CHANGED':
          case 'ADDRESS_REQUIRED':
          case 'SHIP_REGION_BLOCKED':
            setError(e.message);
            await load();
            break;
          default:
            // Not found: someone else's session, most likely.
            if (e.code === 'NOT_FOUND') void refresh();
            setError(e.message);
        }
      } else {
        setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      }
    } finally {
      setWorking(false);
    }
  };

  const leading =
    editingAddress && !addressRequired
      ? { label: 'Back', action: () => setEditingAddress(false) }
      : { label: shipped ? 'Done' : 'Cancel', action: onClose };

  return (
    <>
      <SheetBar className="wallet-bar" title={showingForm ? 'Ship to' : 'Ship to me'} leading={<GlassButton onClick={leading.action}>{leading.label}</GlassButton>} />
      {/* Each state fades in where the last one was (spinner → quote, quote ⇄ address). */}
      {showingForm ? (
        <div className="ship-address step-fade" key="form">
          <AddressForm
            askRecipient
            onSaved={(user) => {
              app.updateUser(user);
              setEditingAddress(false);
              setQuote(null);
              void load();
            }}
          />
        </div>
      ) : quote ? (
        <div className="sheet-step" key="confirm">
          <Confirm
            quote={quote}
            pull={pull}
            shipped={shipped}
            working={working}
            error={error}
            balance={app.balance}
            shortAtServer={shortAtServer}
            onChange={() => setEditingAddress(true)}
            onShip={() => void ship(quote)}
            onAddFunds={() => setAddingFunds(true)}
            onDone={onClose}
          />
        </div>
      ) : loadError ? (
        <div className="unavailable-view ship-unavailable">
          <ShippingBoxIcon size={62} strokeWidth={1.3} />
          <h2>Couldn’t load shipping</h2>
          <p>{loadError}</p>
          <button type="button" className="ship-retry" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : (
        <div className="ship-loading">
          <span className="spinner" role="status" aria-label="Loading" />
          <SlowNote />
        </div>
      )}
      {/* Over this sheet; when it has added funds the balance covers the fee and the button is Ship it again. */}
      <DepositSheet
        open={addingFunds}
        short={quote ? shipShortfall(cents(quote.feeCents), app.balance) : undefined}
        onClose={() => setAddingFunds(false)}
        onPaid={() => {
          setShortAtServer(false);
          setAddingFunds(false);
        }}
      />
    </>
  );
}

/** What stops a tap on Ship it from going through, known before the tap. */
export function shipShortfall(fee: Cents, balance: Cents): Cents {
  return fee > balance ? ((fee - balance) as Cents) : (0n as Cents);
}

function Confirm({
  quote,
  pull,
  shipped,
  working,
  error,
  balance,
  shortAtServer,
  onChange,
  onShip,
  onAddFunds,
  onDone,
}: {
  quote: ShipQuote;
  pull: PullView;
  shipped: Shipment | null;
  working: boolean;
  error: string | null;
  balance: Cents;
  shortAtServer: boolean;
  onChange: () => void;
  onShip: () => void;
  onAddFunds: () => void;
  onDone: () => void;
}) {
  const fee = cents(quote.feeCents);
  // A fee the balance can't pay: said here, with the way out, instead of a tap that goes nowhere.
  const short = quote.blockedReason === null && (shipShortfall(fee, balance) > 0n || shortAtServer);
  return (
    <div className="ship-confirm">
      <ItemFrontCard item={pull.item} rarity={pull.rarity} className="ship-card" />
      <h2 className="t-product-headline ship-title">{keepUnits(itemLabel(pull.item))}</h2>
      {/* The exact version that comes: it can't be changed once it's asked for. */}
      {pull.item.display.detail && <p className="ship-version">{keepUnits(pull.item.display.detail)}</p>}

      {shipped ? (
        <>
          <div className="card ship-done" role="status">
            <ShippingBoxFillIcon size={34} />
            <p className="t-headline">On its way soon</p>
            <p className="t-footnote secondary">We’ll add tracking when it ships. Find it under Profile, Shipments.</p>
            <p className="t-footnote tertiary">{addressOneLine(shipped.address)}</p>
          </div>
          <div className="sheet-cta ship-cta">
            <PrimaryButton onClick={onDone}>Done</PrimaryButton>
          </div>
        </>
      ) : (
        <>
          <div className="card ship-summary">
            <div className="ship-to">
              <div className="ship-to-text">
                <span className="eyebrow">Ship to</span>
                {quote.address && (
                  <>
                    <span className="t-subheadline ship-name">{quote.address.recipientName ?? ''}</span>
                    <span className="t-footnote secondary">{addressOneLine(quote.address)}</span>
                  </>
                )}
              </div>
              <button type="button" className="t-subheadline ship-change" onClick={onChange}>
                Change
              </button>
            </div>
            <Hairline />
            <div className="ship-fee">
              <span className="t-subheadline secondary">Shipping</span>
              <span className="ship-fee-value">{formatMoney(fee)}</span>
            </div>
          </div>

          <p className="t-footnote tertiary ship-note">
            Paid from your balance.
            {quote.hazmat ? ' Ground shipping.' : ''}
          </p>

          {/*
            Pinned at the bottom of the sheet, like every other sheet's action. What's wrong sits in
            here with the button, never in the scrolling part: on a short phone that put the message
            behind this bar, and Ship it looked dead (12/12 user test, new-player-02).
          */}
          <div className="sheet-cta ship-cta">
            {quote.blockedReason === 'SHIP_REGION_BLOCKED' && (
              <p className="ship-blocked" role="alert">
                <ExclamationCircleIcon size={16} />
                <span>
                  {quote.blockedMessage
                    ? `${quote.blockedMessage}, so we can’t ship to ${stateName(quote.address?.region ?? '')}.`
                    : `We can’t ship this to ${stateName(quote.address?.region ?? '')} yet.`}{' '}
                  Try another address.
                </span>
              </p>
            )}
            {short ? (
              <p className="ship-error" role="status">
                {`Shipping is ${formatMoney(fee)}. Your balance is ${formatMoney(balance)}.`}
              </p>
            ) : (
              error && (
                <p className="ship-error" role="alert">
                  {error}
                </p>
              )
            )}
            {short ? (
              <PrimaryButton onClick={onAddFunds}>Add funds</PrimaryButton>
            ) : (
              <PrimaryButton loading={working} disabled={quote.blockedReason !== null} onClick={onShip}>
                Ship it
              </PrimaryButton>
            )}
          </div>
        </>
      )}
    </div>
  );
}
