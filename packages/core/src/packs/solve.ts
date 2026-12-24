import type { Cents } from '../money';
import type { EvBand } from './ev';
import { solveVolatility, type ClassicShape, type SolveResult } from './volatility';

export { MAX_WEIGHT, type SolveResult } from './volatility';

/**
 * Classic weights for a pool so its expected value lands on the pack's target (band.targetEvBps).
 *
 * w_i is proportional to (minValue / value_i)^alpha, scaled so the largest weight is MAX_WEIGHT
 * (never below 1), and alpha is found by bisection. alpha > 0 favours cheaper items; alpha < 0
 * favours pricier ones, which a pool needs when its plain average sits below the target (Ace).
 * An optional shape term concentrates weight near the pack price (see volatility.ts).
 *
 * Deterministic: the same values give the same weights, so re-solving an unchanged pool changes nothing.
 */
export function solveWeights(values: readonly Cents[], band: EvBand, classicShape?: ClassicShape): SolveResult {
  return solveVolatility(values, band, 'classic', classicShape);
}
