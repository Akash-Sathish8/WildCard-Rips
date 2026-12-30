import { describe, expect, it } from 'vitest';
import { bandFor, chaseChance, chaseOddsProblems, checkEvBand, solveLevel, solveVolatility, VOLATILITIES, type EvBand } from '../src/index';

const c = (d: number) => BigInt(Math.round(d * 100));
// A synthetic $10 pool: everyday prizes from $2 to $70, and three consoles.
const EVERYDAY = [2, 3, 4.5, 6, 7, 8, 9, 10, 11, 12.5, 15, 18, 20, 25, 30, 40, 50, 70].map(c);
const CONSOLES = [c(449.99), c(499.99), c(549.99)];
const VALUES = [...EVERYDAY, ...CONSOLES];
const CHASE = VALUES.map((_, i) => i >= EVERYDAY.length);
const BAND: EvBand = { priceCents: 1000n, targetEvBps: 8730, evBandLowBps: 8230, evBandHighBps: 9230 };
const ONE_IN = { steady: 1000, classic: 500, wild: 250 } as const;

describe('fixed chase odds', () => {
  for (const level of VOLATILITIES) {
    it(`${level}: chance of any chase item is exactly 1 in ${ONE_IN[level]}, payout on target`, () => {
      const r = solveLevel(VALUES, CHASE, BAND, level, level === 'wild' ? 'standard' : 'centered', ONE_IN[level]);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const { num, den } = chaseChance(r.weights, CHASE);
      expect(den).toBe(num * BigInt(ONE_IN[level]));
      // Split equally between consoles.
      expect(new Set(r.weights.filter((_, i) => CHASE[i])).size).toBe(1);
      expect(r.weights.every((w) => Number.isSafeInteger(w) && w > 0)).toBe(true);
      const target = bandFor(BAND, level).targetEvBps;
      const check = checkEvBand(bandFor(BAND, level), r.weights.map((weight, i) => ({ itemId: String(i), weight, fmvCents: VALUES[i]! })));
      expect(check.ok).toBe(true);
      if (check.ok) expect(Math.abs(check.ratioBps - target)).toBeLessThanOrEqual(10);
    });
  }

  it('is deterministic', () => {
    expect(solveLevel(VALUES, CHASE, BAND, 'classic', 'centered', 500)).toEqual(solveLevel(VALUES, CHASE, BAND, 'classic', 'centered', 500));
  });

  it('without chase odds it is exactly the ordinary solver', () => {
    for (const level of VOLATILITIES) expect(solveLevel(VALUES, CHASE, BAND, level, 'centered', null)).toEqual(solveVolatility(VALUES, BAND, level, 'centered'));
  });

  it('keeps the published odds exact when a console is repriced or removed', () => {
    const repriced = VALUES.map((v, i) => (i === VALUES.length - 1 ? c(599.99) : v));
    const removed = VALUES.slice(0, -1);
    for (const [vals, flags] of [[repriced, CHASE], [removed, CHASE.slice(0, -1)]] as const) {
      const r = solveLevel(vals, flags, BAND, 'classic', 'centered', 500);
      expect(r.ok).toBe(true);
      if (r.ok) {
        const { num, den } = chaseChance(r.weights, flags);
        expect(den).toBe(num * 500n);
      }
    }
  });

  it('refuses when no chase item is left', () => {
    const r = solveLevel(EVERYDAY, EVERYDAY.map(() => false), BAND, 'classic', 'centered', 500);
    expect(r).toMatchObject({ ok: false, reason: 'chase_unavailable' });
  });

  it('refuses when the chase alone would eat the payout', () => {
    const r = solveLevel(VALUES, CHASE, BAND, 'classic', 'centered', 50);
    expect(r).toMatchObject({ ok: false, reason: 'infeasible' });
  });

  it('rounds exactly for awkward odds and pool sizes', () => {
    for (const n of [2, 3, 7, 499, 501, 997, 1009, 4999]) {
      const r = solveLevel(VALUES, CHASE, { ...BAND, priceCents: 7500n }, 'classic', 'centered', n);
      if (!r.ok) continue;
      const { num, den } = chaseChance(r.weights, CHASE);
      expect(den).toBe(num * BigInt(n));
    }
  });

  it('validates published odds', () => {
    expect(chaseOddsProblems({ steady: 1000, classic: 500, wild: 250 })).toEqual([]);
    expect(chaseOddsProblems({ steady: 1, classic: 500.5, wild: null })).toHaveLength(2);
  });
});
