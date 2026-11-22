/**
 * The volatility board (VolatilityBoard.swift): each tier's value range and its chance at the
 * chosen level, as bars. The ranges come from the pool and never move between levels; only the
 * odds do. No average return anywhere: tiers, ranges and chances are what the draw really uses.
 *
 * - `VolatilityBoard`: the rows.
 * - `VolatilityPanel`: the pack page's block. Phones: a header chip that opens the sheet. Wide
 *   screens: the Steady / Classic / Wild switch right on it (no sheet needed).
 * - `VolatilitySheet`: "Choose your volatility": preview each level's board, then apply one.
 */
import { useState, type CSSProperties } from 'react';
import type { PackDetail, Rarity, Volatility } from '../../api/types';
import { PrimaryButton, Sheet } from '../../design/components';
import { cents, formatMoneyCompact, type Cents } from '../../lib/money';
import { RARITIES, RARITY_LABEL, rarityColor, rarityRank } from '../../lib/rarity';
import { optionsOf, rarityOddsAt, VOLATILITY_CAPTION, VOLATILITY_LABEL } from '../../lib/volatility';
import { Segmented } from './Segmented';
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

const chance = (detail: PackDetail, rarity: Rarity, level: Volatility): number =>
  rarityOddsAt(detail, level).find((r) => r.rarity === rarity)?.probabilityPpm ?? 0;

/** The biggest chance any tier has at any offered level: one scale, so switching shows the odds move. */
function scalePpm(detail: PackDetail): number {
  const levels = optionsOf(detail).filter((o) => o.available).map((o) => o.id);
  const peak = Math.max(1, ...levels.flatMap((l) => rarityOddsAt(detail, l).map((r) => r.probabilityPpm)));
  return peak;
}

const HEAT: Record<Volatility, number> = { steady: 1, classic: 2, wild: 3 };

/** Three rising bars, lit up to the level: Steady 1, Classic 2, Wild 3. */
export function VolatilityMeter({ level }: { level: Volatility }) {
  return (
    <span className="vb-meter" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <span key={i} className={i <= HEAT[level] ? 'on' : undefined} />
      ))}
    </span>
  );
}

export function VolatilityBoard({ detail, level }: { detail: PackDetail; level: Volatility }) {
  const ranges = tierRanges(detail);
  const scale = scalePpm(detail);
  return (
    <ul className="vb-board" aria-label={`Odds by tier, ${VOLATILITY_LABEL[level]}`}>
      {ranges.map((r, i) => {
        const ppm = chance(detail, r.rarity, level);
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

function LevelSwitch({ detail, level, onChange }: { detail: PackDetail; level: Volatility; onChange: (v: Volatility) => void }) {
  return (
    <Segmented
      label="Volatility"
      className="vb-seg"
      tabs={optionsOf(detail).map((o) => ({ key: o.id, label: o.label, disabled: !o.available }))}
      value={level}
      onChange={(k) => onChange(k as Volatility)}
    />
  );
}

/**
 * The pack page's block: which level this pack will rip at, and its board. Phones tap the chip
 * (or the board) for the sheet; wide screens switch levels right here.
 */
export function VolatilityPanel({ detail, level, onChange, onOpen }: { detail: PackDetail; level: Volatility; onChange: (v: Volatility) => void; onOpen: () => void }) {
  const choosable = optionsOf(detail).filter((o) => o.available).length > 1;
  return (
    <section className="vb-panel" aria-label="Volatility">
      <div className="vb-head">
        <h2 className="vb-title">Volatility</h2>
        {choosable ? (
          <button type="button" className="vb-chip pressable" onClick={onOpen} aria-label={`Volatility, ${VOLATILITY_LABEL[level]}`} aria-description="Choose Steady, Classic or Wild">
            <VolatilityMeter level={level} />
            <span>{VOLATILITY_LABEL[level]}</span>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : null}
      </div>
      {choosable ? (
        <div className="vb-inline-switch">
          <LevelSwitch detail={detail} level={level} onChange={onChange} />
        </div>
      ) : null}
      <div
        className={choosable ? 'vb-board-tap' : undefined}
        // Phones: the board opens the sheet too. Wide screens switch right above it.
        onClick={choosable ? () => !window.matchMedia('(min-width: 768px)').matches && onOpen() : undefined}
      >
        <VolatilityBoard detail={detail} level={level} />
      </div>
      <p className="vb-caption" aria-live="polite">
        <VolatilityMeter level={level} />
        {VOLATILITY_CAPTION[level]}
      </p>
    </section>
  );
}

export function VolatilitySheet({ open, onClose, detail, current, onApply }: { open: boolean; onClose: () => void; detail: PackDetail; current: Volatility; onApply: (v: Volatility) => void }) {
  const [preview, setPreview] = useState<Volatility>(current);
  // Each opening starts on the level in use.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPreview(current);
  }
  return (
    <Sheet open={open} onClose={onClose} label="Choose your volatility" detent="large" grabber>
      <div className="vb-sheet">
        <div className="vb-sheet-head">
          <h2>Choose your volatility</h2>
          <button type="button" className="vb-close pressable" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
              <path d="M2 2l10 10M12 2 2 12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <LevelSwitch detail={detail} level={preview} onChange={setPreview} />
        <p className="vb-sheet-caption" aria-live="polite">
          <VolatilityMeter level={preview} />
          {VOLATILITY_CAPTION[preview]}
        </p>
        <VolatilityBoard detail={detail} level={preview} />
        <p className="vb-note">Each tier’s value range stays the same. Only the odds change. Odds update with inventory.</p>
        <div className="vb-apply">
          <PrimaryButton
            onClick={() => {
              onApply(preview);
              onClose();
            }}
          >
            {preview === current ? `Keep ${VOLATILITY_LABEL[preview]}` : `Apply ${VOLATILITY_LABEL[preview]}`}
          </PrimaryButton>
        </div>
      </div>
    </Sheet>
  );
}
