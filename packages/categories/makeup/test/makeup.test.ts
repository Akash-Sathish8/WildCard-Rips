import { describe, expect, it } from 'vitest';
import { bandFor, catalogProblems, categoryManifest, solveVolatility, VOLATILITIES } from '@rip/core';
import { runCategoryPluginContract } from '@rip/core/testing';
import catalogJson from '../data/catalog.json' with { type: 'json' };
import { createMakeupPlugin, parseMakeupCatalog, type MakeupAttributes } from '../src/index';

const lipstick: MakeupAttributes = {
  brand: 'Charlotte Tilbury',
  product: 'Matte Revolution Lipstick',
  shade: 'Pillow Talk',
  type: 'lipstick',
  size: '3.5 g',
  kind: 'full',
  condition: 'sealed',
  retailer: 'sephora',
  retailerSku: '2214433',
  serial: 'makeup-ct-pillow-talk-1',
  valueCents: '3500',
  aspectMilli: 310,
  tint: '#b2715f',
};

const catalog = parseMakeupCatalog(catalogJson);

runCategoryPluginContract(() => createMakeupPlugin({ blockedSkus: ['BLOCKED-1'] }), {
  valid: [{ title: 'Charlotte Tilbury Matte Revolution Lipstick (Pillow Talk)', attributes: lipstick }],
  invalid: [{ ...lipstick, valueCents: '35.00' }, { ...lipstick, condition: 'opened' }, { ...lipstick, tint: 'pink' }, null],
  authFailure: { title: 'Blocked listing', attributes: { ...lipstick, retailerSku: 'BLOCKED-1' } },
  catalog,
});

describe('makeup', () => {
  it('is openable, on the For Her shelf', () => {
    const plugin = createMakeupPlugin();
    expect(plugin.rippable).toBe(true);
    expect(categoryManifest(plugin).shelves).toEqual([{ id: 'her', label: 'For Her', palette: 'rose' }]);
  });

  it('lays out a card with shade, type and the photo aspect', () => {
    const d = createMakeupPlugin().presentItem!(lipstick).display!;
    expect(d).toMatchObject({ brand: 'Charlotte Tilbury', name: 'Matte Revolution Lipstick', detail: 'Pillow Talk · 3.5 g', aspect: 0.31 });
    expect(d.art).toEqual({ kind: 'lipstick', hints: { seed: '2214433', variant: 'classic', tint: '#b2715f', accent: 'gold' } });
  });

  it('says the type only when the name does not, and never drops a shade the name happens to contain', () => {
    const card = (product: string, shade: string) => createMakeupPlugin().presentItem!({ ...lipstick, product, shade });
    expect(card('Black Opium Lipstick', 'Black').display!.detail).toBe('Black · 3.5 g');
    expect(card('Matte Revolution', 'Pillow Talk').display!.detail).toBe('Pillow Talk · Lipstick · 3.5 g');
    // Want lists match on this: it stays as it was.
    expect(card('Black Opium Lipstick', 'Black').subtitle).toBe('Black · Lipstick · 3.5 g');
  });

  it('badges gift sets and minis', () => {
    const present = createMakeupPlugin().presentItem!;
    expect(present({ ...lipstick, type: 'set', kind: 'set', shade: null, size: null }).display!.highlight).toBe('Gift set');
    expect(present({ ...lipstick, kind: 'mini' }).display!.highlight).toBe('Mini');
  });

  it('has four For Her packs at $15 / $25 / $50 / $100 and a clean catalog', () => {
    expect(catalog.packs.map((p) => [p.name, p.shelf, p.priceCents])).toEqual([
      ['Deuce', 'her', 1500n],
      ['Jack', 'her', 2500n],
      ['King', 'her', 5000n],
      ['Ace', 'her', 10000n],
    ]);
    expect(catalogProblems(catalog, categoryManifest(createMakeupPlugin()))).toEqual([]);
  });

  it('solves every pack at its payout target on every level', () => {
    for (const pack of catalog.packs) {
      const target = pack.targetEvBps ?? 9000;
      const band = { priceCents: pack.priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
      const values = catalog.pools[pack.pool]!.flatMap((c) => Array.from({ length: c.units }, () => c.valueCents));
      for (const level of VOLATILITIES) {
        const solved = solveVolatility(values, band, level, pack.classicShape);
        expect(solved.ok, `${pack.slug} ${level}`).toBe(true);
        if (solved.ok) expect(Math.abs(solved.check.ratioBps - bandFor(band, level).targetEvBps), `${pack.slug} ${level}`).toBeLessThanOrEqual(2);
      }
    }
    expect(catalog.packs.map((p) => p.targetEvBps ?? 9000)).toEqual([8840, 8720, 9000, 9000]);
  });

  it('carries no product that has to match the buyer, and a shade wherever the retailer sells one', () => {
    const products = Object.values(catalogJson.products);
    expect(products.filter((p) => p.type === 'foundation' || p.type === 'concealer')).toEqual([]);
    expect(products.filter((p) => p.type === 'powder' && /\b(fair|light|medium|tan|deep|dark)\b/i.test(p.shade ?? ''))).toEqual([]);
    const single = new Set(['palette', 'set', 'primer']);
    expect(products.filter((p) => !single.has(p.type) && !p.shade).map((p) => `${p.brand} ${p.product}`)).toEqual([]);
  });
});
