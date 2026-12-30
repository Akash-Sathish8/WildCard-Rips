/**
 * What a pack can hold and what happens after, for someone who has never opened one.
 */
import { Suspense, useEffect, useMemo, useState } from 'react';
import type { PackDetail, PackSummary } from '../../api/types';
import { lazyRetry } from '../../app/recovery';
import { useCategoryNoun } from '../../lib/categories';
import { fullItemLabel, itemLabel, keepUnits } from '../../lib/itemLabel';
import { cents, formatMoney, formatMoneyCompact } from '../../lib/money';
import { RARITY_LABEL, rarityColor } from '../../lib/rarity';
import { crossSection } from './pool';
import { modelOf } from '../../art/items3d';
import { prepareLive, warmLive } from '../../art/live';
import { GlassButton, Sheet, SheetBar } from '../../design/components';
import { BottleThumb } from './shared';

const ItemStage = lazyRetry(() => import('../../art/ItemStage').then((m) => ({ default: m.ItemStage })));

/** A row of what it can hold: the likeliest item of every tier, then the next of each. */
export function InsidePack({ detail }: { detail: PackDetail }) {
  const picks = useMemo(() => crossSection(detail, (i) => modelOf(i) !== null), [detail]);
  const [selected, setSelected] = useState<string | null>(null);
  const [sheetMounted, setSheetMounted] = useState(false);
  if (selected && !sheetMounted) setSheetMounted(true);
  const preview = picks.find(({ row }) => row.item.id === selected);
  const close = () => setSelected(null);
  // Tapped, a card is a 3D model, and so is what a rip gives.
  const shown = picks.length >= 3;
  useEffect(() => (shown ? warmLive(detail.categoryId) : undefined), [shown, detail.categoryId]);
  if (!shown) return null;
  return (
    <section className="pk-inside" aria-labelledby="pk-inside-title">
      <h2 className="eyebrow" id="pk-inside-title">
        What could be inside
      </h2>
      {/* Scrolls sideways: focusable, so the arrow keys can too. */}
      <ul className="pk-inside-row" tabIndex={0} aria-labelledby="pk-inside-title">
        {picks.map(({ row, chance }) => (
          <li key={row.item.id} className="pk-inside-card">
            <BottleThumb item={row.item} size={124} corner={14} />
            <span className="pk-inside-tier" style={{ color: rarityColor(row.rarity) }}>
              {RARITY_LABEL[row.rarity]}
            </span>
            <span className="pk-inside-name">{itemLabel(row.item)}</span>
            <span className="pk-inside-value">
              {formatMoney(cents(row.item.fmvCents))}
              <small>{chance}</small>
            </span>
            <button
              type="button"
              className="pk-inside-preview"
              aria-label={`View ${fullItemLabel(row.item)} in 3D`}
              aria-haspopup="dialog"
              // A mouse button going down is a click a moment early; a finger may only be swiping the row.
              onPointerDown={(e) => {
                const model = e.pointerType === 'mouse' ? modelOf(row.item) : null;
                if (model) prepareLive(model);
              }}
              onClick={() => setSelected(row.item.id)}
            />
          </li>
        ))}
      </ul>
      {sheetMounted && (
        <Sheet open={!!preview} onClose={close} label={preview ? fullItemLabel(preview.row.item) : '3D preview'}>
          <SheetBar title="3D preview" trailing={<GlassButton onClick={close}>Done</GlassButton>} />
          {preview && (
            <div className="pk-preview-body">
              <Suspense fallback={<div className="pk-preview-stage" />}>
                <ItemStage item={preview.row.item} className="pk-preview-stage" />
              </Suspense>
              <h2>{keepUnits(fullItemLabel(preview.row.item))}</h2>
              <div className="pk-inside-value">
                {formatMoney(cents(preview.row.item.fmvCents))}
                <small>{preview.chance} chance</small>
              </div>
            </div>
          )}
        </Sheet>
      )}
    </section>
  );
}

/** The same row while the pack's page is on its way, so nothing under it moves when it arrives. */
export function InsideLoading() {
  return (
    <section className="pk-inside" aria-busy="true">
      <p className="eyebrow">What could be inside</p>
      <div className="pk-inside-row" role="status" aria-label="Loading">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="pk-inside-card">
            <span className="pk-thumb pk-inside-blank" />
          </span>
        ))}
      </div>
    </section>
  );
}

/** The three things that happen, for someone who has never opened one. */
export function PackSteps({ detail }: { detail: PackSummary }) {
  const noun = useCategoryNoun(detail.categoryId);
  const steps = [
    ['Rip it', detail.tier === 'joker' && detail.categoryId === 'fragrances' ? 'Get one random vial or mini' : `Get one ${noun.one} at random`],
    ['See its value', `More or less than ${formatMoneyCompact(cents(detail.priceCents))}`],
    ['Your call', 'Keep it, sell it back or ship it'],
  ];
  return (
    <ol className="pk-steps" aria-label="How it works">
      {steps.map(([title, line]) => (
        <li key={title}>
          <strong>{title}</strong>
          <span>{line}</span>
        </li>
      ))}
    </ol>
  );
}
