/**
 * The pack's odds by tier (VolatilityBoard.swift): each tier's value range and its chance, as bars.
 *
 * Steady / Classic / Wild is gone from the web (Akash, 13 Dec 2026: the three were too alike to
 * explain): every web rip uses the standard odds. The API still offers the levels for the iPhone app.
 */
import type { CSSProperties } from 'react';
import type { PackDetail, Rarity } from '../../api/types';
import { aNoun, useCategoryNoun, useChaseNoun } from '../../lib/categories';
import { cents, formatMoneyCompact, type Cents } from '../../lib/money';
import { RARITIES, RARITY_LABEL, rarityColor, rarityRank } from '../../lib/rarity';
import { chaseOddsAt, chaseOddsLines, rarityOddsAt } from '../../lib/volatility';
import './volatility.css';

interface TierRange {
  rarity: Rarity;
  low: Cents;
  high: Cents;
}

/** Tiers this pool actually holds, top tier first. */
function tierRanges(detail: PackDetail): TierRange[] {
  const spans = new Map<Rarity, [Cents, Cents]>(detail.tierValues?.map((t) => [t.rarity, [cents(t.lowCents), cents(t.highCents)]]));
  // An older server: worked out from every item.
  if (!detail.tierValues) for (const row of detail.odds) {
    const v = cents(row.item.fmvCents);
    const s = spans.get(row.rarity);
    spans.set(row.rarity, s ? [v < s[0] ? v : s[0], v > s[1] ? v : s[1]] : [v, v]);
  }
  return RARITIES.filter((r) => spans.has(r))
    .map((r) => ({ rarity: r, low: spans.get(r)![0], high: spans.get(r)![1] }))
    .sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity));
}

/** "$20 – $29", whole dollars (low rounded down, high up), or one figure when they meet. */
function rangeLabel(r: TierRange, exact: boolean): string {
  // A $4.99 pull on a $5 pack must not be shown as $5.
  if (exact) return r.low === r.high ? formatMoneyCompact(r.low) : `${formatMoneyCompact(r.low)} – ${formatMoneyCompact(r.high)}`;
  const lo = (r.low / 100n) * 100n;
  const hi = ((r.high + 99n) / 100n) * 100n;
  return lo === hi ? formatMoneyCompact(lo) : `${formatMoneyCompact(lo)} – ${formatMoneyCompact(hi)}`;
}

/** "12.1%", "<0.1%", "0%": one decimal, like a board. */
function boardPercent(ppm: number): string {
  if (ppm === 0) return '0%';
  if (ppm < 1_000) return '<0.1%';
  return `${(ppm / 10_000).toFixed(1)}%`;
}

/** Under 1 in a million, but not zero: a bound, never a rounded figure. */
export const BELOW_ONE_PPM_LABEL = '< 0.0001%';

export interface BoardTier extends TierRange {
  ppm: number;
  /** Winnable, at under 1 in a million. */
  belowOnePpm: boolean;
  percent: string;
}

/** The board's rows at the standard odds (the one level the web offers since 13 Dec 2026). */
export function boardTiers(detail: PackDetail): BoardTier[] {
  const odds = rarityOddsAt(detail, 'classic');
  return tierRanges(detail)
    .map((r) => {
      const row = odds.find((o) => o.rarity === r.rarity);
      const ppm = row?.probabilityPpm ?? 0;
      const belowOnePpm = ppm === 0 && row?.belowOnePpm === true;
      return { ...r, ppm, belowOnePpm, percent: belowOnePpm ? BELOW_ONE_PPM_LABEL : boardPercent(ppm) };
    })
    // A tier nobody can pull isn't listed (first-timer-18: a 0% Legendary read as a worse pack).
    .filter((t) => t.ppm > 0 || t.belowOnePpm);
}

function OddsBoard({ detail }: { detail: PackDetail }) {
  const tiers = boardTiers(detail);
  const scale = Math.max(1, ...tiers.map((t) => t.ppm));
  return (
    <ul className="vb-board" aria-label="Odds by tier">
      {tiers.map((r, i) => {
        const label = rangeLabel(r, detail.tier === 'joker');
        return (
          <li
            key={r.rarity}
            className="vb-row"
            style={{ '--tier': rarityColor(r.rarity), '--fill': Math.max(0.008, Math.min(1, r.ppm / scale)) } as CSSProperties}
            aria-label={`${RARITY_LABEL[r.rarity]}, ${label.replace('–', 'to')}, ${r.belowOnePpm ? 'less than 0.0001%' : r.percent} chance`}
          >
            <div className="vb-row-top" aria-hidden="true">
              <div className="vb-row-left">
                <span className="vb-stamp">{RARITY_LABEL[r.rarity]}</span>
                <span className="vb-range">{label}</span>
              </div>
              <span className={`vb-pct${i === 0 ? ' top' : ''}`}>{r.percent}</span>
            </div>
            <span className="vb-bar" aria-hidden="true">
              <span />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The pack page's block: the odds by tier, and what a tier means. */
export function OddsPanel({ detail }: { detail: PackDetail }) {
  const noun = useCategoryNoun(detail.categoryId);
  const chaseNoun = useChaseNoun(detail.categoryId);
  const chase = chaseOddsAt(detail, 'classic');
  return (
    <section className="vb-panel" aria-labelledby="vb-title">
      <div className="vb-head">
        <h2 className="eyebrow vb-title" id="vb-title">
          Odds
        </h2>
      </div>
      <OddsBoard detail={detail} />
      {chaseOddsLines(chase, chaseNoun).map((line) => (
        <p className="vb-chase" key={line}>
          {line}
        </p>
      ))}
      <p className="vb-caption">Tiers compare {detail.tier === 'joker' ? 'an item' : aNoun(noun)}’s value to the pack price.</p>
    </section>
  );
}
