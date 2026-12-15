/** Every fragrance pack's odds solve to its payout target on the real catalog (one set of odds per pack). */
import { describe, expect, it } from 'vitest';
import { solveWeights } from '@rip/core';
import catalogJson from '../../../../docs/fragrance-catalog.json' with { type: 'json' };
import { parseFragranceCatalog } from '../src/index';

const catalog = parseFragranceCatalog(catalogJson);

describe('fragrance odds', () => {
  for (const pack of catalog.packs) {
    it(`${pack.slug} solves to its payout target`, () => {
      const target = pack.targetEvBps ?? 9000;
      const band = { priceCents: pack.priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
      const values = catalog.pools[pack.pool]!.flatMap((c) => Array.from({ length: c.units }, () => c.valueCents));
      const solved = solveWeights(values, band);
      expect(solved.ok).toBe(true);
      if (solved.ok) expect(Math.abs(solved.check.ratioBps - target)).toBeLessThanOrEqual(2);
    });
  }
});
