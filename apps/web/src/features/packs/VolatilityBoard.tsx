/**
 * The pack's odds by tier (VolatilityBoard.swift): each tier's value range and its chance, as bars.
 * Average retail and downside describe all published Classic odds, independent of browsing filters.
 *
 * Steady / Classic / Wild is gone from the web (Akash, 13 Dec 2026: the three were too alike to
 * explain): every web rip uses the standard odds. The API still offers the levels for the iPhone app.
 */
import type { CSSProperties } from 'react';
import type { PackDetail, Rarity } from '../../api/types';
import { aNoun, useCategoryNoun } from '../../lib/categories';
import { SHIPPING_FEE_CENTS } from '../../lib/rules';
import { cents, formatMoney, formatMoneyCompact, percentFromBps, type Cents } from '../../lib/money';
import { RARITIES, RARITY_LABEL, rarityColor, rarityRank } from '../../lib/rarity';
import { rarityOddsAt } from '../../lib/volatility';
import './volatility.css';

interface TierRange {
  rarity: Rarity;
  low: Cents;
  high: Cents;
}

/** Tiers this pool actually holds, top tier first. */
function tierRanges(detail: PackDetail): TierRange[] {
  const spans = new Map<Rarity, [Cents, Cents]>();
  for (const row of detail.odds) {
    const v = cents(row.item.fmvCents);
    const s = spans.get(row.rarity);
    spans.set(row.rarity, s ? [v < s[0] ? v : s[0], v > s[1] ? v : s[1]] : [v, v]);
  }
  return RARITIES.filter((r) => spans.has(r))
    .map((r) => ({ rarity: r, low: spans.get(r)![0], high: spans.get(r)![1] }))
    .sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity));
}

/** "$20 – $29", whole dollars (low rounded down, high up), or one figure when they meet. */
function rangeLabel(r: TierRange): string {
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

/** A tier's chance at the standard odds (the one level the web offers since 13 Dec 2026). */
const chance = (detail: PackDetail, rarity: Rarity): number => rarityOddsAt(detail, 'classic').find((r) => r.rarity === rarity)?.probabilityPpm ?? 0;

function OddsBoard({ detail }: { detail: PackDetail }) {
  // A tier nobody can pull isn't listed (first-timer-18: a 0% Legendary read as a worse pack).
  const ranges = tierRanges(detail).filter((r) => chance(detail, r.rarity) > 0);
  const scale = Math.max(1, ...ranges.map((r) => chance(detail, r.rarity)));
  return (
    <ul className="vb-board" aria-label="Odds by tier">
      {ranges.map((r, i) => {
        const ppm = chance(detail, r.rarity);
        const label = rangeLabel(r);
        return (
          <li
            key={r.rarity}
            className="vb-row"
            style={{ '--tier': rarityColor(r.rarity), '--fill': ppm === 0 ? 0 : Math.max(0.008, Math.min(1, ppm / scale)) } as CSSProperties}
            aria-label={`${RARITY_LABEL[r.rarity]}, ${label.replace('–', 'to')}, ${boardPercent(ppm)} chance`}
          >
            <div className="vb-row-top" aria-hidden="true">
              <div className="vb-row-left">
                <span className="vb-stamp">{RARITY_LABEL[r.rarity]}</span>
                <span className="vb-range">{label}</span>
              </div>
              <span className={`vb-pct${i === 0 && ppm > 0 ? ' top' : ''}${ppm === 0 ? ' none' : ''}`}>{boardPercent(ppm)}</span>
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
  return (
    <section className="vb-panel" aria-labelledby="vb-title">
      <div className="vb-head">
        <h2 className="eyebrow vb-title" id="vb-title">
          Odds
        </h2>
      </div>
      <div className="pk-economics">
        <div>Average retail<strong>{formatMoney(cents(detail.evCents))} · {percentFromBps(detail.evRatioBps)}</strong></div>
        <div>Below pack price<strong>{boardPercent(1_000_000 - detail.chanceAtLeastPricePpm)}</strong></div>
      </div>
      <p className="vb-caption">Each draw is independent. The average includes rare items. Shipping costs {formatMoney(SHIPPING_FEE_CENTS)} extra.</p>
      <OddsBoard detail={detail} />
      <p className="vb-caption">Tiers compare {aNoun(noun)}’s value to the pack price.</p>
    </section>
  );
}
