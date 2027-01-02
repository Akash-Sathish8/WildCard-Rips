import type { Cents } from '../money';
import { ratioBps } from '../money';

export interface EvEntry {
  itemId: string;
  weight: number;
  /** Effective FMV; null means unpriced, which blocks sale. */
  fmvCents: Cents | null;
}

/**
 * No pack may pay this much or more (bps of price), whatever its band says: at 100% the house has no
 * edge. checkEvBand treats it as above the band, so the solver, activation, the EV guard and the
 * purchase pre-check all refuse it.
 */
export const MAX_EV_BPS = 10_000;

export interface EvBand {
  priceCents: Cents;
  targetEvBps: number;
  evBandLowBps: number;
  evBandHighBps: number;
}

export type EvCheck =
  | { ok: true; ratioBps: number; evCents: Cents; totalWeight: bigint }
  | {
      ok: false;
      /** 'chase_odds': the stored weights don't give a chase chance the pack publishes (pool.ts chaseOddsHold). */
      reason: 'empty_pool' | 'unpriced_item' | 'below_band' | 'above_band' | 'chase_odds';
      ratioBps: number | null;
      evCents: Cents | null;
      totalWeight: bigint;
    };

/** Exact expected value: sum(w_i * fmv_i) / sum(w_i), floored to whole cents. */
export function expectedValue(entries: readonly EvEntry[]): { evCents: Cents; weightedSum: bigint; totalWeight: bigint } | null {
  let totalWeight = 0n;
  let weightedSum = 0n;
  for (const e of entries) {
    if (e.fmvCents === null) return null;
    totalWeight += BigInt(e.weight);
    weightedSum += BigInt(e.weight) * e.fmvCents;
  }
  if (totalWeight === 0n) return null;
  return { evCents: weightedSum / totalWeight, weightedSum, totalWeight };
}

/**
 * Compare a pool's EV/price ratio against the pack's configured band (inclusive). `ceilingBps` is for
 * solving part of an offer (solveLevel's everyday items) only: a whole offer is always held to MAX_EV_BPS.
 */
export function checkEvBand(band: EvBand, entries: readonly EvEntry[], ceilingBps: number = MAX_EV_BPS): EvCheck {
  const totalWeight = entries.reduce((s, e) => s + BigInt(e.weight), 0n);
  if (entries.length === 0) return { ok: false, reason: 'empty_pool', ratioBps: null, evCents: null, totalWeight };
  const ev = expectedValue(entries);
  if (!ev) return { ok: false, reason: 'unpriced_item', ratioBps: null, evCents: null, totalWeight };
  // ratio = (weightedSum / totalWeight) / price, computed exactly before flooring.
  const bps = ratioBps(ev.weightedSum, ev.totalWeight * band.priceCents);
  if (bps < band.evBandLowBps) return { ok: false, reason: 'below_band', ratioBps: bps, evCents: ev.evCents, totalWeight };
  if (bps > band.evBandHighBps || bps >= ceilingBps) return { ok: false, reason: 'above_band', ratioBps: bps, evCents: ev.evCents, totalWeight };
  return { ok: true, ratioBps: bps, evCents: ev.evCents, totalWeight };
}

export interface OddsRow {
  itemId: string;
  weight: number;
  /** Exact probability is weight / totalWeight. Parts-per-million is for display. */
  probabilityPpm: number;
}

export function oddsFor(entries: readonly { itemId: string; weight: number }[]): { totalWeight: bigint; rows: OddsRow[] } {
  const totalWeight = entries.reduce((s, e) => s + BigInt(e.weight), 0n);
  return {
    totalWeight,
    rows: entries.map((e) => ({
      itemId: e.itemId,
      weight: e.weight,
      probabilityPpm: totalWeight === 0n ? 0 : Number((BigInt(e.weight) * 1_000_000n) / totalWeight),
    })),
  };
}

/** Probability (ppm) that a pull is worth at least `threshold` (e.g. the pack price). */
export function chanceAtLeastPpm(entries: readonly EvEntry[], threshold: Cents): number {
  let total = 0n;
  let hit = 0n;
  for (const e of entries) {
    total += BigInt(e.weight);
    if (e.fmvCents !== null && e.fmvCents >= threshold) hit += BigInt(e.weight);
  }
  return total === 0n ? 0 : Number((hit * 1_000_000n) / total);
}
