import { describe, expect, it } from 'vitest';
import { catalogProblems, categoryManifest } from '@rip/core';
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
  it('ship hidden, on the Vault shelf, with their own nouns', () => {
    for (const c of [TECH, GOLF, LEGO]) {
      const plugin = createRetailPlugin(c);
      expect(plugin.rippable).toBe(false);
      expect(plugin.comingSoon).toBe(true);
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
});
