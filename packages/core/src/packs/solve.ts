import type { Cents } from '../money';
import { checkEvBand, type EvBand, type EvCheck } from './ev';

/** Largest weight the solver hands out. pool_entries weights are int4, and a pool sums them as bigint. */
export const MAX_WEIGHT = 1_000_000;

export type SolveResult =
  | { ok: true; weights: number[]; alpha: number; check: EvCheck & { ok: true } }
  | { ok: false; reason: 'empty_pool' | 'invalid_value' | 'infeasible'; weights: null; alpha: null; check: EvCheck | null };

/**
 * Weights for a pool so its expected value lands on the pack's target (band.targetEvBps).
 *
 * w_i is proportional to (minValue / value_i)^alpha, scaled so the largest weight is MAX_WEIGHT
 * (never below 1), and alpha is found by bisection. alpha > 0 favours cheaper items; alpha < 0
 * favours pricier ones, which a pool needs when its plain average sits below the target (Ace).
 * Floating point is fine for weights (they aren't money); the result is re-checked exactly with
 * checkEvBand, and anything outside the band comes back as `infeasible`.
 *
 * Deterministic: the same values give the same weights, so re-solving an unchanged pool changes nothing.
 * There is one set of odds per pack (Steady and Wild were removed 2026-12-14).
 */
export function solveWeights(values: readonly Cents[], band: EvBand): SolveResult {
  if (values.length === 0) return { ok: false, reason: 'empty_pool', weights: null, alpha: null, check: null };
  if (values.some((v) => v <= 0n)) return { ok: false, reason: 'invalid_value', weights: null, alpha: null, check: null };
  const min = Number(values.reduce((m, v) => (v < m ? v : m)));
  const weightsFor = (alpha: number) => {
    const raw = values.map((v) => (min / Number(v)) ** alpha);
    const top = Math.max(...raw);
    return raw.map((r) => Math.min(MAX_WEIGHT, Math.max(1, Math.round(MAX_WEIGHT * (r / top)))));
  };
  const ratio = (w: number[]) =>
    checkEvBand(
      { priceCents: band.priceCents, targetEvBps: band.targetEvBps, evBandLowBps: 0, evBandHighBps: Number.MAX_SAFE_INTEGER },
      w.map((weight, i) => ({ itemId: String(i), weight, fmvCents: values[i]! })),
    ).ratioBps ?? 0;

  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (ratio(weightsFor(mid)) > band.targetEvBps) lo = mid;
    else hi = mid;
  }
  const alpha = (lo + hi) / 2;
  const weights = weightsFor(alpha);
  const check = checkEvBand(band, weights.map((weight, i) => ({ itemId: String(i), weight, fmvCents: values[i]! })));
  if (!check.ok) return { ok: false, reason: 'infeasible', weights: null, alpha: null, check };
  return { ok: true, weights, alpha, check };
}
