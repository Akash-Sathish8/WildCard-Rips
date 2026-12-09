import { describe, expect, it } from 'vitest';
import { catalogProblems, categoryManifest } from '@rip/core';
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
  it('opens but isn’t sold yet, on the For Her shelf', () => {
    const plugin = createMakeupPlugin();
    expect(plugin.rippable).toBe(false);
    expect(plugin.comingSoon).toBeUndefined();
    expect(categoryManifest(plugin).shelves).toEqual([{ id: 'her', label: 'For Her', palette: 'rose' }]);
  });

  it('lays out a card with shade, type and the photo aspect', () => {
    const d = createMakeupPlugin().presentItem!(lipstick).display!;
    expect(d).toMatchObject({ brand: 'Charlotte Tilbury', name: 'Matte Revolution Lipstick', detail: 'Pillow Talk · Lipstick · 3.5 g', aspect: 0.31 });
    expect(d.art).toEqual({ kind: 'lipstick', hints: { seed: '2214433', variant: 'classic', tint: '#b2715f', accent: 'gold' } });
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
});
