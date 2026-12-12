/**
 * Volatility on the real catalog: every pack, every level. Each level must hit its own payout
 * target, and the spread must rise Steady < Classic < Wild with a clear gap, or the picker is a lie.
 * Classic must be exactly the original solver (κ = 0). Prints the table with VOL_TABLE=1.
 */
import { describe, expect, it } from 'vitest';
import { bandFor, solveVolatility, solveWeights, spreadOf, VOLATILITIES, type Volatility } from '@rip/core';
import catalogJson from '../../../../docs/fragrance-catalog.json' with { type: 'json' };
import { parseFragranceCatalog } from '../src/index';

const catalog = parseFragranceCatalog(catalogJson);

/** The chance of a pull from the pool's top tenth by value ("more weight on the top tiers"). */
function topTenthChance(values: readonly bigint[], weights: readonly number[]): number {
  const cut = [...values].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))[Math.max(0, Math.floor(values.length / 10) - 1)]!;
  const total = weights.reduce((s, w) => s + w, 0);
  return values.reduce((s, v, i) => s + (v >= cut ? weights[i]! : 0), 0) / total;
}

/** One value per physical unit, as the seed stocks them. */
const unitValues = (pool: string) => catalog.pools[pool]!.flatMap((c) => Array.from({ length: c.units }, () => c.valueCents));

describe('volatility on the fragrance catalog', () => {
  const rows: string[] = [];
  for (const pack of catalog.packs) {
    const values = unitValues(pack.pool);
    const band = { priceCents: pack.priceCents, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };

    it(`${pack.slug}: every level hits its target and the spread rises`, () => {
      const spread = {} as Record<Volatility, ReturnType<typeof spreadOf>>;
      const top = {} as Record<Volatility, number>;
      for (const level of VOLATILITIES) {
        const r = solveVolatility(values, band, level);
        expect(r.ok, `${pack.slug} ${level}`).toBe(true);
        if (!r.ok) return;
        expect(Math.abs(r.check.ratioBps - bandFor(band, level).targetEvBps)).toBeLessThanOrEqual(2);
        spread[level] = spreadOf(values, r.weights, pack.priceCents);
        top[level] = topTenthChance(values, r.weights);
        rows.push(
          `${pack.slug.padEnd(18)} ${level.padEnd(8)} κ=${r.kappa.toFixed(3).padStart(6)} EV ${(r.check.ratioBps / 100).toFixed(2)}%  σ ${(spread[level].sigmaOfPrice * 100).toFixed(0).padStart(4)}% of price  P(≥2x) ${(spread[level].chanceAtLeast2x * 100).toFixed(2)}%`,
        );
      }
      expect(spread.steady.sigmaOfPrice).toBeLessThan(spread.classic.sigmaOfPrice * 0.9);
      // 1.05, not 1.1: Her Ace's bottles sit between $142 and $626 since the hand-picked trophies
      // (not sold on FragranceNet) left on 2026-12-11, so Wild has little room above Classic there.
      expect(spread.wild.sigmaOfPrice).toBeGreaterThan(spread.classic.sigmaOfPrice * 1.05);
      // Not P(≥2x): on a $10 pack Wild moves weight from $20 minis to the $90 top and to the vials,
      // so the 2x chance can dip while the top tiers gain. The picker promises the top tiers.
      expect(top.steady).toBeLessThan(top.classic);
      expect(top.wild).toBeGreaterThan(top.classic);
    });

    it(`${pack.slug}: classic is the original solver`, () => {
      const classic = solveVolatility(values, band, 'classic');
      expect(classic.weights).toEqual(solveWeights(values, band).weights);
      expect(classic.kappa).toBe(0);
    });
  }

  it('prints the table', () => {
    if (process.env.VOL_TABLE) console.log(`\n${rows.join('\n')}`);
  });
});
