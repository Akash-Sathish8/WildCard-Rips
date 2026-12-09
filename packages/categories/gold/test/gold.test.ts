import { describe, expect, it } from 'vitest';
import { catalogProblems, categoryManifest } from '@rip/core';
import { runCategoryPluginContract } from '@rip/core/testing';
import catalogJson from '../data/catalog.json' with { type: 'json' };
import { createGoldPlugin, fixedSpotProvider, goldApiSpotProvider, marketCents, meltCents, parseGoldCatalog, type GoldAttributes } from '../src/index';

const eagle: GoldAttributes = {
  brand: 'American',
  product: '2026 1 oz American Gold Eagle Coin',
  metal: 'gold',
  fineOzMilli: 1000,
  form: 'coin',
  premiumBps: 873,
  valueCents: '389688',
  condition: 'new',
  retailer: 'jmbullion',
  retailerSku: '2026-1-oz-american-gold-eagle-coin',
  serial: 'gold-eagle-1',
  aspectMilli: 1000,
  tint: '#c9a227',
};
const spot = fixedSpotProvider({ gold: 358_390n, silver: 4_112n });
const item = { id: 'i1', categoryId: 'gold', title: eagle.product, attributes: eagle, costBasisCents: 389_688n };

runCategoryPluginContract(() => createGoldPlugin({ spot, blockedSkus: ['BLOCKED-1'] }), {
  valid: [{ title: eagle.product, attributes: eagle }],
  invalid: [{ ...eagle, metal: 'platinum' }, { ...eagle, fineOzMilli: 0.5 }, { ...eagle, premiumBps: -1 }, null],
  authFailure: { title: 'Blocked', attributes: { ...eagle, retailerSku: 'BLOCKED-1' } },
  catalog: parseGoldCatalog(catalogJson),
});

describe('gold & silver', () => {
  it('prices at spot × fine oz × (1 + premium), never below melt', async () => {
    const plugin = createGoldPlugin({ spot });
    expect(plugin.livePrices).toBe(true);
    expect((await plugin.priceOracle(item)).cents).toBe(marketCents(358_390n, eagle));
    expect(marketCents(358_390n, eagle)).toBe(389_678n);
    expect(await plugin.valueFloor!(item)).toBe(meltCents(358_390n, 1000));
    expect(meltCents(4_112n, 100)).toBe(411n);
  });

  it('keeps the harvest value without a spot source', async () => {
    const plugin = createGoldPlugin({ spot: null });
    expect(plugin.livePrices).toBe(false);
    expect((await plugin.priceOracle(item)).cents).toBe(389_688n);
  });

  it('reads gold-api.com once per metal and caches it', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ price: 3583.899902, updatedAt: '2026-11-24T15:50:44Z' }));
    }) as unknown as typeof fetch;
    const provider = goldApiSpotProvider({ fetchImpl });
    expect((await provider.spotCentsPerOz('gold')).cents).toBe(358_390n);
    await provider.spotCentsPerOz('gold');
    expect(calls).toBe(1);
  });

  it('ships hidden on the Vault shelf with four packs', () => {
    const plugin = createGoldPlugin({ spot: null });
    expect(plugin.rippable).toBe(false);
    expect(plugin.comingSoon).toBe(true);
    const catalog = parseGoldCatalog(catalogJson);
    expect(catalog.packs.map((p) => p.priceCents)).toEqual([5000n, 25000n, 100000n, 250000n]);
    expect(catalogProblems(catalog, categoryManifest(plugin))).toEqual([]);
  });
});
