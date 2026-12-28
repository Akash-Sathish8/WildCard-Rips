/**
 * What a pack is, for someone who has just landed on one from a creator's link: one line under its
 * name, what it can hold, and what happens after. The numbers are the pack's own published odds.
 */
import { useMemo } from 'react';
import type { PackDetail, PackSummary } from '../../api/types';
import { useCategoryNoun } from '../../lib/categories';
import { itemLabel } from '../../lib/itemLabel';
import { cents, formatMoney, formatMoneyCompact, percentFromPpm } from '../../lib/money';
import { RARITY_LABEL, rarityColor } from '../../lib/rarity';
import { mostLikely } from './likely';
import { crossSection } from './pool';
import { BottleThumb } from './shared';

/** "One bottle, picked at random. Niche and luxury houses, up to Creed Absolu Aventus." */
export function PackLine({ detail }: { detail: PackSummary }) {
  const noun = useCategoryNoun(detail.categoryId);
  return (
    <p className="pk-line">
      One {noun.one}, picked at random.{detail.description ? ` ${detail.description}` : ''}
    </p>
  );
}

/**
 * What most pulls are worth, and how many are worth less than the pack: before the pictures of what
 * else it could be. Both from the pack's published odds (likely.ts). The first waits for the pool.
 */
export function PackFacts({ pack, detail }: { pack: PackSummary; detail: PackDetail | null }) {
  const likely = useMemo(() => (detail ? mostLikely(detail.odds) : null), [detail]);
  const below = 1_000_000 - pack.chanceAtLeastPricePpm;
  return (
    <dl className="pk-facts" aria-busy={!detail || undefined}>
      <div>
        <dt>Most likely</dt>
        <dd>{likely ? likely.range : '\u00a0'}</dd>
        <dd>{likely ? `${likely.share} of pulls` : '\u00a0'}</dd>
      </div>
      <div>
        <dt>Below pack price</dt>
        <dd>{percentFromPpm(below)}</dd>
        <dd>of pulls</dd>
      </div>
    </dl>
  );
}

/** A row of what it can hold: the likeliest item of every tier, then the next of each. */
export function InsidePack({ detail }: { detail: PackDetail }) {
  const picks = useMemo(() => crossSection(detail), [detail]);
  if (picks.length < 3) return null;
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
          </li>
        ))}
      </ul>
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
    ['Rip it', `Get one ${noun.one} at random`],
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
