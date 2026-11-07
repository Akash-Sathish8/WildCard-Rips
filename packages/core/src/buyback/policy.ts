import type { BuybackPolicy } from '../categories/plugin';
import { applyBps, BPS_DENOMINATOR, type Cents } from '../money';

/** Spec default: 100% for 2 minutes, 90% until 24 hours, 80% after. */
export const DEFAULT_BUYBACK_POLICY: BuybackPolicy = {
  steps: [
    { untilSeconds: 120, bps: 10_000 },
    { untilSeconds: 86_400, bps: 9_000 },
    { untilSeconds: null, bps: 8_000 },
  ],
};

/** Returns a list of problems; empty means valid. */
export function validateBuybackPolicy(policy: BuybackPolicy): string[] {
  const problems: string[] = [];
  const { steps } = policy;
  if (!Array.isArray(steps) || steps.length === 0) return ['policy must have at least one step'];
  let prevUntil = 0;
  let prevBps = Number.POSITIVE_INFINITY;
  steps.forEach((step, i) => {
    const last = i === steps.length - 1;
    if (!Number.isSafeInteger(step.bps) || step.bps < 0 || step.bps > BPS_DENOMINATOR) {
      problems.push(`step ${i}: bps must be an integer in [0, ${BPS_DENOMINATOR}]`);
    }
    if (step.bps > prevBps) problems.push(`step ${i}: offers may only decay (bps increased)`);
    prevBps = step.bps;
    if (last) {
      if (step.untilSeconds !== null) problems.push('final step must have untilSeconds: null');
    } else if (step.untilSeconds === null) {
      problems.push(`step ${i}: only the final step may be open-ended`);
    } else if (!Number.isSafeInteger(step.untilSeconds) || step.untilSeconds <= prevUntil) {
      problems.push(`step ${i}: untilSeconds must be an integer greater than ${prevUntil}`);
    } else {
      prevUntil = step.untilSeconds;
    }
  });
  return problems;
}

export interface BuybackOffer {
  bps: number;
  cents: Cents;
  /** When the offer next drops, or null if it is at its final rate. */
  nextChangeAt: Date | null;
  nextBps: number | null;
}

/**
 * The offer at `now` for an item revealed at `revealedAt`.
 * Step i applies while elapsedMs < untilSeconds * 1000 (boundary belongs to the next step).
 */
export function buybackOfferAt(
  policy: BuybackPolicy,
  fmvAtReveal: Cents,
  revealedAt: Date,
  now: Date,
): BuybackOffer {
  const elapsedMs = Math.max(0, now.getTime() - revealedAt.getTime());
  const { steps } = policy;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (step.untilSeconds === null || elapsedMs < step.untilSeconds * 1000) {
      const next = steps[i + 1];
      return {
        bps: step.bps,
        cents: applyBps(fmvAtReveal, step.bps),
        nextChangeAt:
          step.untilSeconds === null ? null : new Date(revealedAt.getTime() + step.untilSeconds * 1000),
        nextBps: next ? next.bps : null,
      };
    }
  }
  throw new Error('invalid buyback policy: no open-ended final step');
}
