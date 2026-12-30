/**
 * One bottle from the collection: what it is, what it's worth, and what you can do with it.
 * Port of CollectionItemSheet in apps/ios/Rip/Features/Collection/CollectionView.swift.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, api, newIdempotencyKey } from '../../api/client';
import type { PullStatus, PullView } from '../../api/types';
import { useApp } from '../../app/model';
import { KitBadge, statusBadge } from '../../design/badges';
import { GlassButton, PrimaryButton, SecondaryButton, Sheet, SheetBar, StatView } from '../../design/components';
import { cents, formatMoney } from '../../lib/money';
import { announce } from '../../lib/announce';
import { offerWarning } from '../../lib/offerWarning';
import { SELL_BACK_SCHEDULE, SHIPPING_FEE_CENTS, sellOfferCaption } from '../../lib/rules';
import { PullFairnessSheet } from '../fairness/PullFairnessSheet';
import { ShipSheet } from '../shipping/ShipSheet';
import { useStableCallback } from './chrome';
import { ItemStage } from '../../art/ItemStage';
import { stillOf } from '../../art/items3d';
import { fullItemLabel, keepUnits } from '../../lib/itemLabel';
import { canQuickLook, viewBottleInAR } from '../../art/ar/quicklook';
import { loadImage } from '../../art/images';
import { useCategoryNoun } from '../../lib/categories';
import { SharePullButton } from './SharePull';
import { useOfferRefresh } from '../rip/useOfferRefresh';

/** Where the pull is, beside its kit status badge (Vaulted, Shipped, Sold Back). */
const STATUS_TEXT: Record<PullStatus, string> = {
  revealed: 'In your collection',
  vaulted: 'In your collection',
  ship_requested: 'Shipping soon',
  shipped: 'Shipped',
  sold: 'Sold back',
};

/** Facts the heading already shows (brand, name and the detail line): not repeated in the table. */
const CARD_FACTS = new Set(['Brand', 'Fragrance', 'Product', 'Model', 'Concentration', 'Size']);

export function CollectionItemSheet({
  initial,
  open = true,
  onClose,
  onExited,
  openShipAfter,
}: {
  initial: PullView;
  /** False once it's closing: it animates away, then `onExited`. */
  open?: boolean;
  onClose: () => void;
  onExited?: () => void;
  /** `?sheet=ship`: open the ship sheet once, half a second after this one. */
  openShipAfter?: number;
}) {
  const app = useApp();
  const navigate = useNavigate();
  const [pull, setPull] = useState(initial);
  const noun = useCategoryNoun(pull.item.categoryId);
  const [selling, setSelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Sold from here: what it went for, said where the button was. */
  const [soldFor, setSoldFor] = useState<bigint | null>(null);
  const [showProof, setShowProof] = useState(false);
  const [shipping, setShipping] = useState(false);
  // Reused across retries of the same sale until the server refuses it.
  const sellKey = useRef(newIdempotencyKey('sell'));

  useEffect(() => {
    if (openShipAfter === undefined) return;
    const t = setTimeout(() => setShipping(true), openShipAfter);
    return () => clearTimeout(t);
  }, [openShipAfter]);

  const sell = async () => {
    if (selling) return;
    setSelling(true);
    try {
      const res = await api.sell(pull.id, pull.buyback.offerCents, sellKey.current);
      app.applyBalance(cents(res.balanceCents));
      // Said here, where the tap was; the shelf behind has closed the gap by the time this is closed.
      announce(`Sold back for ${formatMoney(cents(res.soldForCents))}.`);
      setError(null);
      setPull(res.pull);
      setSoldFor(cents(res.soldForCents));
    } catch (err) {
      if (err instanceof ApiError && err.isDefiniteRefusal) sellKey.current = newIdempotencyKey('sell');
      // PRICE_CHANGED and the like: show the offer as it is now and let them ask again.
      const fresh = await api.pull(pull.id).catch(() => null);
      if (fresh) setPull(fresh);
      // Sold or shipped elsewhere (another tab): the status line says so; no error on top.
      // Not found: someone else's session, most likely.
      if (err instanceof ApiError && err.code === 'NOT_FOUND') void app.refresh();
      const moved = fresh !== null && fresh.status !== pull.status;
      setError(moved ? null : err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setSelling(false);
    }
  };

  // The offer's window ran out while the sheet is open: show the new one by itself.
  useOfferRefresh(pull.buyback.available ? pull.buyback.nextChangeAt : null, () => {
    if (selling) return;
    void api.pull(pull.id).then(
      (fresh) => {
        if (fresh.buyback.offerCents !== pull.buyback.offerCents) sellKey.current = newIdempotencyKey('sell');
        setPull(fresh);
      },
      () => {},
    );
  });

  // The tapped button is gone: focus goes to what happened.
  const soldRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (soldFor !== null) soldRef.current?.focus({ preventScroll: true });
  }, [soldFor]);

  // Esc closes only the topmost sheet.
  const close = useStableCallback(() => {
    if (!shipping && !showProof) onClose();
  });
  const closeShip = useStableCallback(() => {
    setShipping(false);
    if (pull.status === 'ship_requested') onClose();
  });
  const closeProof = useStableCallback(() => setShowProof(false));

  // Life-size in AR (iPhone and iPad Safari). Made on the device from its 3D model's still.
  const [arBusy, setArBusy] = useState(false);
  const arUrl = stillOf(pull.item);
  const canAR = arUrl !== null && canQuickLook();
  const viewInAR = async () => {
    if (!arUrl) return;
    setArBusy(true);
    try {
      const image = await loadImage(arUrl);
      const ok = image !== null && (await viewBottleInAR({ image, heightCm: pull.item.display.heightCm }));
      if (!ok) setError(`Couldn’t open AR for this ${noun.one}.`);
    } catch {
      setError(`Couldn’t open AR for this ${noun.one}.`);
    } finally {
      setArBusy(false);
    }
  };

  const offer = cents(pull.buyback.offerCents);
  const facts = pull.item.facts.filter((f) => !CARD_FACTS.has(f.label));
  const canShip = pull.status === 'vaulted' || pull.status === 'revealed';

  return (
    <>
      <Sheet open={open} onClose={close} onExited={onExited} label={fullItemLabel(pull.item)} detent="large">
        <div className="item-sheet cx-full-sheet">
          <SheetBar className="cx-bar" title={`Your ${noun.one}`} trailing={<GlassButton onClick={() => onClose()}>Done</GlassButton>} />
          <div className="item-sheet-body">
            <ItemStage item={pull.item} badge={pull.item.display.highlight} className="item-sheet-stage" />
            <div className="item-sheet-heading">
              <h2 className="item-sheet-name">{pull.item.display.name}</h2>
              <p className="t-footnote secondary">{keepUnits([pull.item.display.brand, pull.item.display.detail].filter(Boolean).join(' · '))}</p>
              <p className="item-sheet-status">
                <KitBadge name={statusBadge(pull.status)} size={56} />
                <span className="t-subheadline">{STATUS_TEXT[pull.status]}</span>
              </p>
            </div>
            <div className="card item-sheet-stats">
              <StatView label="Retail value" value={formatMoney(cents(pull.item.fmvCents))} />
              <StatView label="Value at pull" value={formatMoney(cents(pull.fmvAtRevealCents))} />
            </div>
            {facts.length > 0 && (
              <dl className="card item-sheet-facts">
                {facts.map((f) => (
                  <div key={f.label} className="item-sheet-fact">
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {/* No caption under the bottle (Akash, 2026-11-20): imageCredit stays in the data, unshown. */}
            {error && (
              <p className="t-footnote item-sheet-error" role="alert">
                {error}
              </p>
            )}
            <div className="item-sheet-actions">
              {soldFor === null && <p className="t-footnote tertiary">
                Sell back: {SELL_BACK_SCHEDULE} Shipping is {formatMoney(SHIPPING_FEE_CENTS)}.
              </p>}
              {canAR && (
                <SecondaryButton loading={arBusy} onClick={() => void viewInAR()}>
                  View in AR
                </SecondaryButton>
              )}
              {pull.status !== 'sold' && <SharePullButton pull={pull} className="btn btn-secondary" />}
              <button type="button" className="t-subheadline item-sheet-proof" onClick={() => setShowProof(true)}>
                View fairness proof
              </button>
            </div>
          </div>
          {/* The two actions, pinned at the bottom of the sheet. */}
          {soldFor !== null && (
            <div className="sheet-cta item-sheet-cta item-sheet-sold">
              <p ref={soldRef} tabIndex={-1}>
                <strong>Sold back for {formatMoney(soldFor)}</strong>
                <span>Balance {formatMoney(app.balance)}</span>
              </p>
              <PrimaryButton onClick={() => onClose()}>Done</PrimaryButton>
              <SecondaryButton onClick={() => navigate('/packs')}>Rip a pack</SecondaryButton>
            </div>
          )}
          {canShip && (
          <div className="sheet-cta item-sheet-cta">
            <PrimaryButton loading={selling} disabled={!pull.buyback.available} onClick={() => void sell()}>
              <span className="item-sheet-sell">
                <span>Sell back {formatMoney(offer)}</span>
                {pull.buyback.available && <OfferRate bps={pull.buyback.bps} nextBps={pull.buyback.nextBps} nextChangeAt={pull.buyback.nextChangeAt} />}
              </span>
            </PrimaryButton>
            <SecondaryButton onClick={() => setShipping(true)}>
              Ship it
            </SecondaryButton>
          </div>
          )}
        </div>
      </Sheet>
      <ShipSheet
        pull={pull}
        open={shipping}
        onClose={closeShip}
        onShipped={(res) => {
          setPull(res.pull);
          app.setBalance(res.balance);
          app.holdingsChanged();
        }}
      />
      <PullFairnessSheet pull={pull} open={showProof} onClose={closeProof} />
    </>
  );
}

/** The rate under the Sell button's price ("90% of value for 23h 5m · then 80%"), kept current. */
function OfferRate({ bps, nextBps, nextChangeAt }: { bps: number; nextBps: number | null; nextChangeAt: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!nextChangeAt) return;
    // Every second in the full-value window (a clock), every 30 s after (hours and minutes).
    const id = setInterval(() => setNow(Date.now()), bps === 10_000 ? 1000 : 30_000);
    return () => clearInterval(id);
  }, [bps, nextChangeAt]);
  const remaining = nextChangeAt ? Math.max(0, (new Date(nextChangeAt).getTime() - now) / 1000) : null;
  // A ticking clock: shown, not read out every second (the button is named "Sell back $X"). A
  // screen reader hears it once, 30 s before full value ends.
  return (
    <>
      <span className="item-sheet-sell-rate" aria-hidden="true">{sellOfferCaption(bps, nextBps, remaining)}</span>
      <span className="visually-hidden" aria-live="polite" data-testid="offer-warning">
        {offerWarning(bps, nextBps, remaining)}
      </span>
    </>
  );
}
