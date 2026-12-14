import { describe, expect, it } from 'vitest';
import { bandFor, catalogProblems, categoryManifest, solveVolatility, VOLATILITIES } from '@rip/core';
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

  it('solves every pack at its payout target on every level; the Aces pay 85%, some packs less after the margin floor', () => {
    for (const json of [tech, golf, lego]) {
      const catalog = parseRetailCatalog(json);
      for (const pack of catalog.packs) {
        const target = pack.targetEvBps ?? 9000;
        const band = { priceCents: pack.priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
        const values = catalog.pools[pack.pool]!.flatMap((c) => Array.from({ length: c.units }, () => c.valueCents));
        for (const level of VOLATILITIES) {
          const solved = solveVolatility(values, band, level);
          expect(solved.ok, `${pack.slug} ${level}`).toBe(true);
          if (solved.ok) expect(Math.abs(solved.check.ratioBps - bandFor(band, level).targetEvBps), `${pack.slug} ${level}`).toBeLessThanOrEqual(2);
        }
      }
    }
    // 2026-12-13 margin floor (docs/decisions.md): >=4% after fees even if every winner ships.
    const targets = { tech: [9000, 8900, 8600, 8500], golf: [8700, 8800, 8600, 8500], lego: [8950, 9000, 8800, 8500] };
    for (const [name, json] of Object.entries({ tech, golf, lego })) {
      expect(parseRetailCatalog(json).packs.map((p) => p.targetEvBps ?? 9000), name).toEqual(targets[name as keyof typeof targets]);
    }
  });
});
