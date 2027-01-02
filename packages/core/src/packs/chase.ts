/**
 * Fixed chase odds: a pack can publish a fixed chance of pulling any of its chase items (a
 * console, say "1 in 500"), per level, instead of leaving it to the solver, for one group or two
 * ("new" and "retro" consoles, each with its own chance). Each chance is exact: a group's items
 * share its weight equally, and the everyday items are solved (by the level's usual solver) to
 * whatever payout is left, then scaled so that, for every group,
 *
 *   sum(group weights) / sum(all weights) = 1 / oneIn   exactly (integers).
 *
 * Packs without fixed chase odds go through solveVolatility untouched. Draws, odds versions and
 * proofs are unchanged: the result is ordinary integer weights.
 */
import type { Cents } from '../money';
import { checkEvBand, expectedValue, MAX_EV_BPS, type EvBand } from './ev';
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
 * A pack publishes at most two chase groups, each with its own fixed odds: "new" (every pack with a
 * single group) and "retro". A pack with both shows "Any new console" and "Any retro console".
 */
export const CHASE_GROUPS = ['new', 'retro'] as const;
export type ChaseGroup = (typeof CHASE_GROUPS)[number];
/** A pool entry's group: true is the "new" group (the single group of a one-group pack). */
export type ChaseMark = ChaseGroup | boolean | null | undefined;
/** One level's published "1 in N" per group; a number is the "new" group alone. */
export type LevelChaseOdds = number | Partial<Record<ChaseGroup, number | null>> | null;

export const chaseGroupOf = (mark: ChaseMark): ChaseGroup | null => (mark === true ? 'new' : mark === false || mark == null ? null : mark);
const levelOdds = (odds: LevelChaseOdds): Array<[ChaseGroup, number]> =>
  odds === null ? [] : typeof odds === 'number' ? [['new', odds]] : CHASE_GROUPS.flatMap((g) => (odds[g] == null ? [] : [[g, odds[g]!] as [ChaseGroup, number]]));
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * One level's weights. `chase[i]` gives each item's chase group (true: "new"); `odds` is the
 * level's published "1 in N" per group (null or no group: the level's ordinary solve, exactly as
 * solveVolatility). Each published group's total chance is exactly its 1 in N, split equally inside
 * the group; the everyday items (every item outside a published group) are solved to the rest of
 * the payout. Fails with `chase_unavailable` when a published group has no item to draw, and
 * `infeasible` when the everyday items can't make up the rest of the payout target. With one group
 * the arithmetic is exactly the one-group solver's, so those packs keep the same weights.
 */
export function solveLevel(
  values: readonly Cents[],
  chase: readonly ChaseMark[] | null,
  packBand: EvBand,
  level: Volatility,
  classicShape: ClassicShape = 'standard',
  odds: LevelChaseOdds = null,
): ChaseSolveResult {
  const groups = levelOdds(odds);
  if (groups.length === 0) return solveVolatility(values, packBand, level, classicShape);
  for (const [, oneIn] of groups) if (!Number.isSafeInteger(oneIn) || oneIn < MIN_CHASE_ONE_IN || oneIn > MAX_CHASE_ONE_IN) throw new RangeError(`bad chase odds 1 in ${oneIn}`);
  if (!chase || chase.length !== values.length) throw new RangeError('chase flags must match the pool');
  const marks = chase.map(chaseGroupOf);
  const published = new Set(groups.map(([g]) => g));
  const members = groups.map(([g, oneIn]) => ({ oneIn, idx: values.map((_, i) => i).filter((i) => marks[i] === g) }));
  const restIdx = values.map((_, i) => i).filter((i) => !published.has(marks[i]!));
  if (members.some((m) => m.idx.length === 0)) return { ok: false, reason: 'chase_unavailable', weights: null, alpha: null, kappa: null, check: null };
  if (restIdx.length === 0) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check: null };
  if (values.some((v) => v <= 0n)) return { ok: false, reason: 'invalid_value', weights: null, alpha: null, kappa: null, check: null };

  const band = bandFor(packBand, level);
  const price = Number(band.priceCents);
  // Payout the everyday items must carry: target = sum(mean_g / N_g) + (1 - sum(1 / N_g)) * rest,
  // multiplied through by P = product(N_g), so one group is the one-group solver's sum to the last bit.
  const p = members.reduce((a, m) => a * m.oneIn, 1);
  const chasePart = members.reduce((a, m) => a + (m.idx.reduce((s, i) => s + Number(values[i]!), 0) / m.idx.length) * (p / m.oneIn), 0);
  const restShare = members.reduce((a, m) => a - p / m.oneIn, p);
  const restTargetBps = Math.round(((band.targetEvBps / 10_000) * price * p - chasePart) / (restShare * price) * 10_000);
  if (!(restShare > 0 && restTargetBps > 0)) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check: null };
  // Beside a chase worth less than the price, the everyday items may have to average over it. That is no
  // offer of its own: the whole one is held under 100% below.
  const over = restTargetBps >= MAX_EV_BPS;
  // solveVolatility applies the level's offset itself: hand it the pack-level band that lands there.
  const d = EV_OFFSET_BPS[level];
  const restBand: EvBand = { priceCents: band.priceCents, targetEvBps: restTargetBps - d, evBandLowBps: Math.max(0, restTargetBps - 500) - d, evBandHighBps: (over ? restTargetBps + 500 : Math.min(MAX_EV_BPS - 1, restTargetBps + 500)) - d };
  const rest = solveVolatility(restIdx.map((i) => values[i]!), restBand, level, classicShape, over ? Number.POSITIVE_INFINITY : undefined);
  if (!rest.ok) return rest;

  // The total weight is k * L, L = lcm(N_g * n_g): each group's share (k * L / N_g) splits evenly
  // between its n_g items, and what is left (k * unit) goes to the everyday items.
  const l = members.reduce((a, m) => { const x = m.oneIn * m.idx.length; return (a / gcd(a, x)) * x; }, 1);
  if (!Number.isSafeInteger(l)) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check: null };
  const unit = members.reduce((a, m) => a - l / m.oneIn, l);
  const r0 = rest.weights.reduce((s, w) => s + w, 0);
  const k = Math.max(1, Math.round(r0 / unit));
  const restTotal = unit * k;
  const scaled = rest.weights.map((w) => Math.max(1, Math.floor((w * restTotal) / r0)));
  // Put the rounding remainder on the heaviest items, one unit each, so the total is exact.
  let diff = restTotal - scaled.reduce((s, w) => s + w, 0);
  const order = scaled.map((_, i) => i).sort((a, b) => scaled[b]! - scaled[a]! || a - b);
  for (let j = 0; diff !== 0; j = (j + 1) % order.length) {
    const i = order[j]!;
    if (diff > 0) { scaled[i]! += 1; diff -= 1; }
    else if (scaled[i]! > 1) { scaled[i]! -= 1; diff += 1; }
  }
  const weights = new Array<number>(values.length);
  for (const m of members) m.idx.forEach((i) => (weights[i] = (k * l) / (m.oneIn * m.idx.length)));
  restIdx.forEach((i, j) => (weights[i] = scaled[j]!));
  if (weights.some((w) => !Number.isSafeInteger(w) || w <= 0 || w > 2_147_483_647)) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check: null };
  const entries = weights.map((weight, i) => ({ itemId: String(i), weight, fmvCents: values[i]! }));
  const check = checkEvBand(band, entries);
  if (!check.ok || !withinSolveTolerance(band.priceCents, band.targetEvBps, entries)) return { ok: false, reason: 'infeasible', weights: null, alpha: null, kappa: null, check };
  return { ok: true, weights, alpha: rest.alpha, kappa: rest.kappa, check };
}

/** Whether these weights pay within SOLVE_TOLERANCE_BPS of the target, compared exactly (a payout floored to whole bps hides up to 1 bp). */
export function withinSolveTolerance(priceCents: Cents, targetEvBps: number, entries: readonly { weight: number; fmvCents: Cents }[]): boolean {
  const ev = expectedValue(entries.map((e) => ({ itemId: '', ...e })));
  if (!ev) return false;
  const whole = priceCents * ev.totalWeight;
  const off = ev.weightedSum * 10_000n - BigInt(targetEvBps) * whole;
  return (off < 0n ? -off : off) <= BigInt(SOLVE_TOLERANCE_BPS) * whole;
}

/**
 * Whether one level's stored weights give exactly what it publishes: every published group's total
 * chance is its 1 in N, split equally between the group's items. True when it publishes nothing.
 */
export function chaseOddsMatch(weights: readonly number[], chase: readonly ChaseMark[], odds: LevelChaseOdds): boolean {
  return levelOdds(odds).every(([group, oneIn]) => {
    const { num, den } = chaseChance(weights, chase, group);
    const inGroup = weights.filter((_, i) => chaseGroupOf(chase[i]) === group);
    return num > 0n && num * BigInt(oneIn) === den && inGroup.every((w) => w === inGroup[0]);
  });
}

/** The exact chance of pulling from a chase group (default: any chase item) as a fraction, from integer weights. */
export function chaseChance(weights: readonly number[], chase: readonly ChaseMark[], group?: ChaseGroup): { num: bigint; den: bigint } {
  let num = 0n;
  let den = 0n;
  weights.forEach((w, i) => {
    den += BigInt(w);
    const g = chaseGroupOf(chase[i]);
    if (g !== null && (group === undefined || g === group)) num += BigInt(w);
  });
  return { num, den };
}

export function chaseOneInAt(odds: ChaseOdds | null | undefined, level: Volatility): number | null {
  return odds ? odds[level] : null;
}

/** Each group's published odds, for the groups a pack publishes. */
export type ChaseGroupOdds = Partial<Record<ChaseGroup, ChaseOdds>>;

/** One level's "1 in N" per published group. */
export function levelChaseOdds(groups: ChaseGroupOdds | null | undefined, level: Volatility): Partial<Record<ChaseGroup, number | null>> | null {
  if (!groups) return null;
  const out = Object.fromEntries(CHASE_GROUPS.filter((g) => groups[g]).map((g) => [g, groups[g]![level]]));
  return Object.keys(out).length ? out : null;
}
