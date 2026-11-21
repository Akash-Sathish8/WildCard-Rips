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

/** One value per physical unit, as the seed stocks them. */
const unitValues = (pool: string) => catalog.pools[pool]!.flatMap((c) => Array.from({ length: c.units }, () => c.valueCents));

describe('volatility on the fragrance catalog', () => {
  const rows: string[] = [];
  for (const pack of catalog.packs) {
    const values = unitValues(pack.pool);
    const band = { priceCents: pack.priceCents, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };

    it(`${pack.slug}: every level hits its target and the spread rises`, () => {
      const spread = {} as Record<Volatility, ReturnType<typeof spreadOf>>;
      for (const level of VOLATILITIES) {
        const r = solveVolatility(values, band, level);
        expect(r.ok, `${pack.slug} ${level}`).toBe(true);
        if (!r.ok) return;
        expect(Math.abs(r.check.ratioBps - bandFor(band, level).targetEvBps)).toBeLessThanOrEqual(2);
        spread[level] = spreadOf(values, r.weights, pack.priceCents);
        rows.push(
          `${pack.slug.padEnd(18)} ${level.padEnd(8)} κ=${r.kappa.toFixed(3).padStart(6)} EV ${(r.check.ratioBps / 100).toFixed(2)}%  σ ${(spread[level].sigmaOfPrice * 100).toFixed(0).padStart(4)}% of price  P(≥2x) ${(spread[level].chanceAtLeast2x * 100).toFixed(2)}%`,
        );
      }
      expect(spread.steady.sigmaOfPrice).toBeLessThan(spread.classic.sigmaOfPrice * 0.9);
      expect(spread.wild.sigmaOfPrice).toBeGreaterThan(spread.classic.sigmaOfPrice * 1.1);
      expect(spread.steady.chanceAtLeast2x).toBeLessThan(spread.classic.chanceAtLeast2x);
      expect(spread.wild.chanceAtLeast2x).toBeGreaterThan(spread.classic.chanceAtLeast2x);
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
