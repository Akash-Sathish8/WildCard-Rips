/**
 * Volatility: the player picks how a rip behaves before opening it. Same pack, same price, same
 * pool; only the shape of the odds changes, and each level has its own payout target:
 *
 *   steady   most pulls land near the pack price; the top items are rarer      (pack target − 2%)
 *   classic  the pack's own odds (the default)                                 (pack target)
 *   wild     mostly smaller pulls, a much better shot at the top items         (pack target)
 *
 * Every level's weights are stored on the pool entry (classic in `weight`, the others in
 * `weight_steady` / `weight_wild`), and a pull snapshots the weights it was drawn with, so every
 * level is provable the same way.
 */
import type { Cents } from '../money';
import { checkEvBand, type EvBand, type EvCheck } from './ev';

export const VOLATILITIES = ['steady', 'classic', 'wild'] as const;
export type ClassicShape = 'standard' | 'centered';
export type Volatility = (typeof VOLATILITIES)[number];

export const VOLATILITY_LABEL: Record<Volatility, string> = { steady: 'Steady', classic: 'Classic', wild: 'Wild' };

export const isVolatility = (v: unknown): v is Volatility => typeof v === 'string' && (VOLATILITIES as readonly string[]).includes(v);

/**
 * Payout target of each level relative to the pack's (bps of price). Wild pays the pack's own target:
 * it changes the shape of the odds, not the house edge (it paid +2% until 2026-12-11, which gave the
 * biggest spenders an 8% edge instead of 10%).
 */
export const EV_OFFSET_BPS: Record<Volatility, number> = { steady: -200, classic: 0, wild: 0 };

/**
 * Shape of each level: κ in w ∝ (min/v)^α · exp(−κ · ln(v/price)²). κ > 0 pulls the odds toward
 * items worth about the pack price; κ < 0 pushes them out to both tails. Classic defaults to κ = 0.
 * Centered packs also boost near-price items on Classic and Steady, with κ = 6 for Steady.
 */
export const SHAPE_KAPPA: Record<Volatility, number> = { steady: 1.5, classic: 0, wild: -0.8 };

/**
 * A solve must land this close to its level's target (bps of price), or it fails. The band (±5%) is
 * the EV guard's alarm, not room to drift in: before 2026-12-20 a solve anywhere in the band counted.
 */
export const SOLVE_TOLERANCE_BPS = 10;

/** Largest weight the solver hands out. pool_entries weights are int4, and a pool sums them as bigint. */
export const MAX_WEIGHT = 1_000_000;

/** The level's band: the pack's band and target shifted by the level's offset. */
export function bandFor(band: EvBand, level: Volatility): EvBand {
  const d = EV_OFFSET_BPS[level];
  return { priceCents: band.priceCents, targetEvBps: band.targetEvBps + d, evBandLowBps: band.evBandLowBps + d, evBandHighBps: band.evBandHighBps + d };
}

export type SolveResult =
  | { ok: true; weights: number[]; alpha: number; kappa: number; check: EvCheck & { ok: true } }
  | { ok: false; reason: 'empty_pool' | 'invalid_value' | 'infeasible' | 'chase_unavailable'; weights: null; alpha: null; kappa: null; check: EvCheck | null };

/**
 * Weights for one level, so its expected value lands on the level's target (bandFor(band, level)).
 *
 * Standard w_i ∝ (min/v_i)^α · exp(−κ · ln(v_i/price)²). Centered Classic and Steady multiply this
 * by the bounded factor in solveShape. Scale so the largest weight is MAX_WEIGHT (never
 * below 1); α is found by bisection for the level's κ. For standard packs, if that κ can't reach the target, it is
 * halved, quartered, then dropped (the level still pays its own target, with less shaping).
 * Floating point is fine for weights (they aren't money); the result is re-checked exactly with
 * checkEvBand, and anything outside the band or more than SOLVE_TOLERANCE_BPS off the target comes
 * back as `infeasible`. Deterministic. `ceilingBps`: see checkEvBand.
 */
export function solveVolatility(values: readonly Cents[], packBand: EvBand, level: Volatility, classicShape: ClassicShape = 'standard', ceilingBps?: number): SolveResult {
  if (values.length === 0) return { ok: false, reason: 'empty_pool', weights: null, alpha: null, kappa: null, check: null };
  if (values.some((v) => v <= 0n)) return { ok: false, reason: 'invalid_value', weights: null, alpha: null, kappa: null, check: null };
  const band = bandFor(packBand, level);
  // Stocking and repricing both use the same public pack configuration. Do not silently
  // substitute the standard distribution when a centered pack cannot reach its target.
  if (classicShape === 'centered' && level !== 'wild') {
    return solveShape(values, band, level === 'steady' ? 6 : 0, true, ceilingBps);
  }
  const base = SHAPE_KAPPA[level];
  const kappas = base === 0 ? [0] : [base, base / 2, base / 4, 0];
  let last: SolveResult | null = null;
  for (const kappa of kappas) {
    last = solveShape(values, band, kappa, false, ceilingBps);
    if (last.ok) return last;
  }
  return last!;
}

function solveShape(values: readonly Cents[], band: EvBand, kappa: number, centered = false, ceilingBps?: number): SolveResult {
  const min = Number(values.reduce((m, v) => (v < m ? v : m)));
  const price = Number(band.priceCents);
  // A bounded bump (1–8× before normalization) brings ordinary pulls closer to the ticket.
  // Returning to 1 in the tails leaves the power law in charge of high-value items.
  const shape = centered
    ? values.map((v) => {
        const relative = Number(v) / price;
        const boost = 1 + 7 * Math.exp(-0.5 * ((relative - 1) / 0.16) ** 2);
        return boost * Math.exp(-kappa * Math.log(relative) ** 2);
      })
    : kappa === 0 ? null : values.map((v) => Math.exp(-kappa * Math.log(Number(v) / price) ** 2));
  const weightsFor = (alpha: number) => {
    const raw = values.map((v, i) => (min / Number(v)) ** alpha * (shape ? shape[i]! : 1));
    const top = Math.max(...raw);
    return raw.map((r) => Math.min(MAX_WEIGHT, Math.max(1, Math.round(MAX_WEIGHT * (r / top)))));
  };
  const ratio = (w: number[]) =>
    checkEvBand(
      { priceCents: band.priceCents, targetEvBps: band.targetEvBps, evBandLowBps: 0, evBandHighBps: Number.MAX_SAFE_INTEGER },
      w.map((weight, i) => ({ itemId: String(i), weight, fmvCents: values[i]! })),
    ).ratioBps ?? 0;

  let hi = centered ? 24 : 8;
  let lo = -hi;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const weights = weightsFor(mid);
    // Aim for the actual target, not the top of a rounded bps bucket. Preserve legacy rounding.
    const aboveTarget = centered
      ? weights.reduce((sum, w, j) => sum + BigInt(w) * (values[j]! * 10_000n - band.priceCents * BigInt(band.targetEvBps)), 0n) > 0n
      : ratio(weights) > band.targetEvBps;
    if (aboveTarget) lo = mid;
    else hi = mid;
  }
  const alpha = (lo + hi) / 2;
  const weights = weightsFor(alpha);
  const check = checkEvBand(band, weights.map((weight, i) => ({ itemId: String(i), weight, fmvCents: values[i]! })), ceilingBps);
  if (!check.ok || Math.abs(check.ratioBps - band.targetEvBps) > SOLVE_TOLERANCE_BPS) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check };
  return { ok: true, weights, alpha, kappa, check };
}

/** How spread out a level's pulls are: σ of value as a share of price, and the chance of 2× price or more. */
export function spreadOf(values: readonly Cents[], weights: readonly number[], priceCents: Cents): { sigmaOfPrice: number; chanceAtLeast2x: number; evOfPrice: number } {
  const total = weights.reduce((s, w) => s + w, 0);
  const price = Number(priceCents);
  let mean = 0;
  for (let i = 0; i < values.length; i++) mean += (weights[i]! / total) * Number(values[i]!);
  let variance = 0;
  let hit = 0;
  for (let i = 0; i < values.length; i++) {
    const p = weights[i]! / total;
    variance += p * (Number(values[i]!) - mean) ** 2;
    if (Number(values[i]!) >= 2 * price) hit += p;
  }
  return { sigmaOfPrice: Math.sqrt(variance) / price, chanceAtLeast2x: hit, evOfPrice: mean / price };
}

/** What a pool row needs for per-level odds: Classic in `weight`, the others nullable. */
export interface LevelWeights {
  weight: number;
  weightSteady: number | null;
  weightWild: number | null;
}

/** A row's weight at this level, or null when that level isn't solved for it. */
export function weightAt(row: LevelWeights, level: Volatility): number | null {
  return level === 'classic' ? row.weight : level === 'steady' ? row.weightSteady : row.weightWild;
}

/**
 * The pool re-weighted for a level (each row's `weight` replaced by that level's), or null when the
 * level isn't offered: any row unsolved, or an empty pool.
 */
export function poolAt<T extends LevelWeights>(pool: readonly T[], level: Volatility): T[] | null {
  if (pool.length === 0) return null;
  const out: T[] = [];
  for (const row of pool) {
    const w = weightAt(row, level);
    if (w === null) return null;
    out.push(level === 'classic' ? row : { ...row, weight: w });
  }
  return out;
}

/** The levels a pool offers, in order. Classic is always one when the pool has rows. */
export function levelsOffered(pool: readonly LevelWeights[]): Volatility[] {
  return VOLATILITIES.filter((level) => poolAt(pool, level) !== null);
}
