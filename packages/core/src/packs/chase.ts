/**
 * Fixed chase odds: a pack can publish one fixed chance of pulling any of its chase items (a
 * console, say "1 in 500"), per level, instead of leaving it to the solver. The chance is exact:
 * the chase items share the weight equally, and the everyday items are solved (by the level's
 * usual solver) to whatever payout is left, then scaled so that
 *
 *   sum(chase weights) / sum(all weights) = 1 / oneIn   exactly (integers).
 *
 * Packs without fixed chase odds go through solveVolatility untouched. Draws, odds versions and
 * proofs are unchanged: the result is ordinary integer weights.
 */
import type { Cents } from '../money';
import { checkEvBand, MAX_EV_BPS, type EvBand } from './ev';
import { bandFor, EV_OFFSET_BPS, SOLVE_TOLERANCE_BPS, solveVolatility, type ClassicShape, type SolveResult, type Volatility } from './volatility';

/** "1 in N" for any chase item, per level. Null on a level: no fixed chase there. */
export interface ChaseOdds {
  steady: number | null;
  classic: number | null;
  wild: number | null;
}

/** The smallest and largest "1 in N" a pack may publish. */
export const MIN_CHASE_ONE_IN = 2;
export const MAX_CHASE_ONE_IN = 1_000_000;

export function chaseOddsProblems(odds: ChaseOdds): string[] {
  const problems: string[] = [];
  for (const [level, n] of Object.entries(odds)) {
    if (n === null) continue;
    if (!Number.isSafeInteger(n) || n < MIN_CHASE_ONE_IN || n > MAX_CHASE_ONE_IN) problems.push(`${level}: chase odds must be a whole "1 in N" from ${MIN_CHASE_ONE_IN} to ${MAX_CHASE_ONE_IN}`);
  }
  return problems;
}

export type ChaseSolveResult = SolveResult;

/**
 * One level's weights. `chase[i]` marks the chase items; `oneIn` is the level's published chance
 * (null: the level's ordinary solve, exactly as solveVolatility). Fails with `chase_unavailable`
 * when the pack publishes chase odds but has no chase item to draw, and `infeasible` when the
 * everyday items can't make up the rest of the payout target.
 */
export function solveLevel(
  values: readonly Cents[],
  chase: readonly boolean[] | null,
  packBand: EvBand,
  level: Volatility,
  classicShape: ClassicShape = 'standard',
  oneIn: number | null = null,
): ChaseSolveResult {
  if (oneIn === null) return solveVolatility(values, packBand, level, classicShape);
  if (!Number.isSafeInteger(oneIn) || oneIn < MIN_CHASE_ONE_IN || oneIn > MAX_CHASE_ONE_IN) throw new RangeError(`bad chase odds 1 in ${oneIn}`);
  if (!chase || chase.length !== values.length) throw new RangeError('chase flags must match the pool');
  const chaseIdx = values.map((_, i) => i).filter((i) => chase[i]);
  const restIdx = values.map((_, i) => i).filter((i) => !chase[i]);
  if (chaseIdx.length === 0) return { ok: false, reason: 'chase_unavailable', weights: null, alpha: null, kappa: null, check: null };
  if (restIdx.length === 0) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check: null };
  if (values.some((v) => v <= 0n)) return { ok: false, reason: 'invalid_value', weights: null, alpha: null, kappa: null, check: null };

  const band = bandFor(packBand, level);
  const price = Number(band.priceCents);
  const n = chaseIdx.length;
  const chaseMean = chaseIdx.reduce((s, i) => s + Number(values[i]!), 0) / n;
  // Payout the everyday items must carry: target = chaseMean/N + (1 - 1/N) * rest.
  const restTargetBps = Math.round(((band.targetEvBps / 10_000) * price * oneIn - chaseMean) / ((oneIn - 1) * price) * 10_000);
  if (!(restTargetBps > 0 && restTargetBps < MAX_EV_BPS)) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check: null };
  // solveVolatility applies the level's offset itself: hand it the pack-level band that lands there.
  const d = EV_OFFSET_BPS[level];
  const restBand: EvBand = { priceCents: band.priceCents, targetEvBps: restTargetBps - d, evBandLowBps: Math.max(0, restTargetBps - 500) - d, evBandHighBps: Math.min(MAX_EV_BPS - 1, restTargetBps + 500) - d };
  const rest = solveVolatility(restIdx.map((i) => values[i]!), restBand, level, classicShape);
  if (!rest.ok) return rest;

  const r0 = rest.weights.reduce((s, w) => s + w, 0);
  const c = Math.max(1, Math.round(r0 / ((oneIn - 1) * n)));
  const restTotal = (oneIn - 1) * n * c;
  const scaled = rest.weights.map((w) => Math.max(1, Math.floor((w * restTotal) / r0)));
  // Put the rounding remainder on the heaviest items, one unit each, so the total is exact.
  let diff = restTotal - scaled.reduce((s, w) => s + w, 0);
  const order = scaled.map((_, i) => i).sort((a, b) => scaled[b]! - scaled[a]! || a - b);
  for (let k = 0; diff !== 0; k = (k + 1) % order.length) {
    const i = order[k]!;
    if (diff > 0) { scaled[i]! += 1; diff -= 1; }
    else if (scaled[i]! > 1) { scaled[i]! -= 1; diff += 1; }
  }
  const weights = new Array<number>(values.length);
  chaseIdx.forEach((i) => (weights[i] = c));
  restIdx.forEach((i, k) => (weights[i] = scaled[k]!));
  if (weights.some((w) => !Number.isSafeInteger(w) || w <= 0 || w > 2_147_483_647)) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check: null };
  const check = checkEvBand(band, weights.map((weight, i) => ({ itemId: String(i), weight, fmvCents: values[i]! })));
  if (!check.ok || Math.abs(check.ratioBps - band.targetEvBps) > SOLVE_TOLERANCE_BPS) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check };
  return { ok: true, weights, alpha: rest.alpha, kappa: rest.kappa, check };
}

/** The exact chance of a chase pull as a fraction (numerator, denominator), from integer weights. */
export function chaseChance(weights: readonly number[], chase: readonly boolean[]): { num: bigint; den: bigint } {
  let num = 0n;
  let den = 0n;
  weights.forEach((w, i) => {
    den += BigInt(w);
    if (chase[i]) num += BigInt(w);
  });
  return { num, den };
}

export function chaseOneInAt(odds: ChaseOdds | null | undefined, level: Volatility): number | null {
  return odds ? odds[level] : null;
}
