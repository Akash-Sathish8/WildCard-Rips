import { describe, expect, it } from 'vitest';
import { catalogProblems, categoryManifest } from '@rip/core';
import { runCategoryPluginContract } from '@rip/core/testing';
import catalogJson from '../data/catalog.json' with { type: 'json' };
import { createBagsPlugin, parseBagsCatalog, type BagAttributes } from '../src/index';

const tote: BagAttributes = {
  brand: 'Longchamp',
  model: 'Medium Le Pliage Nylon Shoulder Tote',
  style: 'tote',
  size: 'medium',
  color: 'MOCHA',
  condition: 'new',
  retailer: 'nordstrom',
  retailerSku: '2941048',
  serial: 'bags-longchamp-le-pliage-1',
  valueCents: '16500',
  aspectMilli: 1180,
  tint: '#6b4a3a',
};

const catalog = parseBagsCatalog(catalogJson);

runCategoryPluginContract(() => createBagsPlugin({ blockedSkus: ['BLOCKED-1'] }), {
  valid: [{ title: 'Longchamp Medium Le Pliage Nylon Shoulder Tote (Mocha)', attributes: tote }],
  invalid: [{ ...tote, condition: 'pre-owned' }, { ...tote, style: 'duffle' }, { ...tote, valueCents: '-1' }, null],
  authFailure: { title: 'Blocked listing', attributes: { ...tote, retailerSku: 'BLOCKED-1' } },
  catalog,
});

describe('bags', () => {
  it('ships hidden, on the For Her shelf, insured with a signature over $500', () => {
    const plugin = createBagsPlugin();
    expect(plugin.defaultEnabled).toBe(false);
    expect(categoryManifest(plugin).shelves).toEqual([{ id: 'her', label: 'For Her', palette: 'rose' }]);
    expect(plugin.shippingRules).toMatchObject({ insuranceRequired: true, signatureRequiredAboveCents: 50_000n, hazmat: false });
  });

  it('lays out a wide card from the photo and draws a tote until it loads', () => {
    const d = createBagsPlugin().presentItem!(tote).display!;
    expect(d).toMatchObject({ brand: 'Longchamp', detail: 'Medium · Mocha', aspect: 1.18, heightCm: 25 });
    expect(d.art).toEqual({ kind: 'bag', hints: { seed: '2941048', variant: 'tote', accent: 'gold', tint: '#6b4a3a' } });
  });

  it('stands card cases small and large bags tall on the shelves', () => {
    const present = createBagsPlugin().presentItem!;
    expect(present({ ...tote, style: 'card-case', size: null }).display!.scale).toBeLessThan(0.3);
    expect(present({ ...tote, size: 'large' }).display!.scale).toBe(1);
  });

  it('has four For Her packs at $100 / $250 / $1,000 / $2,500 and a clean catalog', () => {
    expect(catalog.packs.map((p) => [p.name, p.shelf, p.priceCents])).toEqual([
      ['Deuce', 'her', 10000n],
      ['Jack', 'her', 25000n],
      ['King', 'her', 100000n],
      ['Ace', 'her', 250000n],
    ]);
    expect(catalogProblems(catalog, categoryManifest(createBagsPlugin()))).toEqual([]);
  });
});
