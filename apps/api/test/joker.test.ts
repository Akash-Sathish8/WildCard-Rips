import { expect, it } from 'vitest';
import { catalogProblems, categoryManifest, solveVolatility } from '@rip/core';
import { buildRegistry } from '../src/registry';
import { loadCatalogs, productKeysByTitle } from '../src/catalog';
import { loadCosts } from '../src/stock';
import gallery from '../../web/src/features/three/joker.json';
import { chooseJokerTerms, floorCents, freightCents, jokerRows, scoreJoker } from '../src/joker-economics';
import { jokerCatalogs } from '../src/joker';

it('keeps Joker separate from normal stock and solves every proposed pool at $5', async () => {
  const registry = buildRegistry({ SPOT_PRICES: 'off' });
  const base = await loadCatalogs(registry);
  const preview = jokerCatalogs(base);
  expect(base.flatMap((c) => c.packs).some((p) => p.tier === 'joker')).toBe(false);
  expect(() => productKeysByTitle([...base, ...preview])).not.toThrow();
  const placements: string[] = [];
  const costs = loadCosts();
  const cards = gallery.flatMap((group) => group.items);
  const products = preview.flatMap((category) => Object.values(category.pools).flat());
  expect(products.map(({ key, title }) => ({ id: key, title }))).toEqual(cards);
  for (const product of products) expect(Number(costs.get(product.key) ?? product.costCents)).toBeGreaterThan(0);
  for (const catalog of preview) {
    expect(catalogProblems(catalog, categoryManifest(registry.get(catalog.categoryId)))).toEqual([]);
    for (const pack of catalog.packs) {
      placements.push(catalog.categoryId + ':' + pack.shelf);
      expect(pack).toMatchObject({ tier: 'joker', priceCents: 500n });
      const items = catalog.pools[pack.pool]!;
      expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
      const rows = jokerRows(items, costs, freightCents[catalog.categoryId]!);
      for (const mode of scoreJoker(rows, pack.targetEvBps!, pack.classicShape!)) {
        expect(mode?.worst).toBeGreaterThanOrEqual(floorCents);
      }
      const values = items.flatMap((i) => Array<bigint>(i.units).fill(i.valueCents));
      expect(values.some((v) => v > 500n)).toBe(true);
      for (const level of ['classic', 'steady', 'wild'] as const) {
        const band = { priceCents: pack.priceCents, targetEvBps: pack.targetEvBps!, evBandLowBps: pack.targetEvBps! - 500, evBandHighBps: pack.targetEvBps! + 500 };
        const result = solveVolatility(values, band, level, pack.classicShape);
        expect(result.ok, pack.slug + ' ' + level).toBe(true);
      }
    }
  }
  expect(placements.sort()).toEqual(['fragrances:her', 'fragrances:him', 'golf:vault']);
});

it('rejects missing costs and delivery quotes that cannot support a $5 pack', async () => {
  const base = await loadCatalogs(buildRegistry({ SPOT_PRICES: 'off' }));
  const pool = jokerCatalogs(base)[0]!.pools.joker!;
  expect(() => jokerRows([{ ...pool[0]!, costCents: undefined }], new Map(), 895)).toThrow('Missing cost');
  expect(() => chooseJokerTerms(jokerRows(pool, loadCosts(), 1500))).toThrow('contribution floor');
});

it('rejects a losing mix even when the all-ship and all-sell averages pass', () => {
  const rows = [
    { value: 250n, cost: 520, sold: 206, shipped: -120 },
    { value: 610n, cost: 100, sold: -154, shipped: 331 },
  ];
  const classic = scoreJoker(rows, 8600, 'standard').find(r => r?.mode === 'classic')!;
  expect(classic.sell).toBeGreaterThan(20);
  expect(classic.ship).toBeGreaterThan(20);
  expect(classic.worst).toBeLessThan(0);
  expect(() => chooseJokerTerms(rows)).toThrow('contribution floor');
});
