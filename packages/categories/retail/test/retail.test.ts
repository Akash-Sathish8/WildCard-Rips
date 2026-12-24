import { describe, expect, it } from 'vitest';
import { bandFor, catalogProblems, categoryManifest, SHIPPING_FEE_CENTS, solveVolatility, solveWeights, VOLATILITIES } from '@rip/core';
import { runCategoryPluginContract } from '@rip/core/testing';
import tech from '../data/tech.json' with { type: 'json' };
import golf from '../data/golf.json' with { type: 'json' };
import lego from '../data/lego.json' with { type: 'json' };
import { createRetailPlugin, GOLF, LEGO, parseRetailCatalog, TECH, type RetailAttributes } from '../src/index';

const driver: RetailAttributes = {
  brand: 'Titleist',
  product: 'GT2 Driver',
  type: 'Driver',
  spec: 'Right-handed · Stiff · 10.5°',
  condition: 'new',
  retailer: 'pgatss',
  retailerSku: '2000000045824',
  serial: 'golf-titleist-gt2-driver-1',
  valueCents: '45000',
  aspectMilli: 620,
  tint: '#1d1d20',
};

for (const [category, json] of [[TECH, tech], [GOLF, golf], [LEGO, lego]] as const) {
  runCategoryPluginContract(() => createRetailPlugin(category, { blockedSkus: ['BLOCKED-1'] }), {
    valid: [{ title: 'Titleist GT2 Driver', attributes: driver }],
    invalid: [{ ...driver, condition: 'used' }, { ...driver, retailer: 'ebay' }, { ...driver, valueCents: '450.00' }, null],
    authFailure: { title: 'Blocked listing', attributes: { ...driver, retailerSku: 'BLOCKED-1' } },
    catalog: parseRetailCatalog(json),
  });
}

describe('retail categories', () => {
  it('sit on the Vault shelf with their own nouns, all three open', () => {
    for (const c of [TECH, GOLF, LEGO]) {
      const plugin = createRetailPlugin(c);
      expect(plugin.rippable).toBe(true);
      expect(categoryManifest(plugin).shelves).toEqual([{ id: 'vault', label: 'Vault' }]);
    }
    expect(categoryManifest(createRetailPlugin(LEGO)).noun).toEqual({ one: 'set', many: 'sets' });
  });

  it("puts a club's stock spec on the card", () => {
    expect(createRetailPlugin(GOLF).presentItem!(driver).display).toMatchObject({ brand: 'Titleist', name: 'GT2 Driver', detail: 'Driver · Right-handed · Stiff · 10.5°', aspect: 0.62 });
  });

  it('has four packs per category and clean catalogs', () => {
    for (const [c, json] of [[TECH, tech], [GOLF, golf], [LEGO, lego]] as const) {
      const catalog = parseRetailCatalog(json);
      expect(catalog.packs.map((p) => p.name)).toEqual(['Deuce', 'Jack', 'King', 'Ace']);
      expect(catalog.packs.every((p) => p.shelf === 'vault')).toBe(true);
      expect(catalogProblems(catalog, categoryManifest(createRetailPlugin(c)))).toEqual([]);
    }
    expect(parseRetailCatalog(golf).packs.map((p) => p.priceCents)).toEqual([5000n, 15000n, 50000n, 200000n]);
  });

  it('carries nothing that has to fit the winner: no gloves, no iron sets', () => {
    const types = new Set(Object.values(golf.products).map((p) => p.type));
    expect(types.has('Glove')).toBe(false);
    expect(types.has('Iron set')).toBe(false);
  });

  it('golf Deuce and Jack start at half their price or more: no pull far below what the pack costs', () => {
    const catalog = parseRetailCatalog(golf);
    const floor = (slug: string) => {
      const pack = catalog.packs.find((p) => p.slug === slug)!;
      return catalog.pools[pack.pool]!.reduce((m, c) => (c.valueCents < m ? c.valueCents : m), BigInt(Number.MAX_SAFE_INTEGER));
    };
    expect(floor('golf-deuce')).toBeGreaterThanOrEqual(2500n);
    expect(floor('golf-jack')).toBeGreaterThanOrEqual(6000n);
  });

  it('offers varied builds around the ticket price and covers the modeled fees at every level', () => {
    const catalog = parseRetailCatalog(lego);
    const products = Object.values(lego.products);
    expect(new Set(products.map((p) => p.retailerSku)).size).toBe(products.length);
    for (const pack of catalog.packs.slice(0, 2)) {
      const rows = catalog.pools[pack.pool]!;
      const price = Number(pack.priceCents);
      const target = pack.targetEvBps!;
      const band = { priceCents: pack.priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
      const values = rows.map((r) => r.valueCents);
      expect(rows.every((r) => r.units === 1 && !/key chain|baseplate/i.test(r.title))).toBe(true);
      expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
      expect(Math.min(...values.map(Number))).toBeGreaterThanOrEqual(price / 2);
      const shape = pack.classicShape;
      for (const level of VOLATILITIES) {
        const solved = solveVolatility(values, band, level, shape);
        if (!solved.ok) throw new Error(pack.slug + ' ' + level);
        const probs = solved.weights.map((w) => w / Number(solved.check.totalWeight));
        if (level === 'classic') {
          expect(solveWeights(values, band, shape)).toEqual(solved);
          const chance = (matches: (value: number) => boolean) =>
            probs.reduce((sum, p, i) => sum + (matches(Number(values[i])) ? p : 0), 0);
          expect(chance((v) => v >= price * 0.8 && v <= price * 1.2)).toBeGreaterThan(0.60);
          expect(chance((v) => v >= price * 2)).toBeGreaterThan(0.005);
          expect(chance((v) => v >= price * 5)).toBeGreaterThan(0);
          expect(Math.max(...probs)).toBeLessThan(0.05);
          expect(probs.reduce((sum, p) => sum + p * p, 0)).toBeLessThan(0.03);
        }
        // One deposit per pack. Full retail, 7.5% supplier tax, LEGO US $6.95 through $34.99 (rounds to $35).
        const net = price - 0.047 * 1.07 * price - 37;
        const shipped = rows.reduce((sum, r, i) => {
          const cost = Number(r.costCents ?? r.valueCents);
          return sum + probs[i]! * (cost * 1.075 + (cost <= 3500 ? 695 : 0) - Number(SHIPPING_FEE_CENTS));
        }, 0);
        const sold = probs.reduce((sum, p, i) => sum + p * Number(values[i]), 0);
        expect((net - Math.max(shipped, sold)) / price, pack.slug + ' ' + level).toBeGreaterThanOrEqual(0.04);
      }
    }
  });

  it('solves every pack at its payout target on every level; including the high-priced packs', () => {
    for (const json of [tech, golf, lego]) {
      const catalog = parseRetailCatalog(json);
      for (const pack of catalog.packs) {
        const target = pack.targetEvBps ?? 9000;
        const band = { priceCents: pack.priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
        const values = catalog.pools[pack.pool]!.flatMap((c) => Array.from({ length: c.units }, () => c.valueCents));
        const shape = pack.classicShape;
        for (const level of VOLATILITIES) {
          const solved = solveVolatility(values, band, level, shape);
          expect(solved.ok, `${pack.slug} ${level}`).toBe(true);
          if (solved.ok) expect(Math.abs(solved.check.ratioBps - bandFor(band, level).targetEvBps), `${pack.slug} ${level}`).toBeLessThanOrEqual(2);
        }
      }
    }
    // 2026-12-13 margin floor (docs/decisions.md): >=4% after fees even if every winner ships.
    const targets = { tech: [9000, 8900, 8620, 8500], golf: [8580, 8870, 8620, 8500], lego: [8940, 9030, 8800, 8560] };
    for (const [name, json] of Object.entries({ tech, golf, lego })) {
      expect(parseRetailCatalog(json).packs.map((p) => p.targetEvBps ?? 9000), name).toEqual(targets[name as keyof typeof targets]);
    }
  });
});
