import { describe, expect, it } from 'vitest';
import { bandFor, catalogProblems, categoryManifest, solveVolatility, VOLATILITIES } from '@rip/core';
import { runCategoryPluginContract } from '@rip/core/testing';
import catalogJson from '../data/catalog.json' with { type: 'json' };
import walletsJson from '../data/wallets.json' with { type: 'json' };
import { createBagsPlugin, createWalletsPlugin, parseBagsCatalog, type BagAttributes } from '../src/index';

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
  it('ships hidden, on the For Her shelf, not hazmat', () => {
    const plugin = createBagsPlugin();
    expect(plugin.rippable).toBe(false);
    expect(categoryManifest(plugin).shelves).toEqual([{ id: 'her', label: 'For Her', palette: 'rose' }]);
    expect(plugin.shippingRules).toMatchObject({ hazmat: false });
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

runCategoryPluginContract(() => createWalletsPlugin({ blockedSkus: ['BLOCKED-1'] }), {
  valid: [{ title: 'Bellroy Hide & Seek Wallet', attributes: { ...tote, style: 'wallet', size: null } }],
  invalid: [{ ...tote, condition: 'pre-owned' }, null],
  authFailure: { title: 'Blocked listing', attributes: { ...tote, retailerSku: 'BLOCKED-1' } },
  catalog: parseBagsCatalog(walletsJson),
});

describe("men's wallets", () => {
  it('is its own open category on the For Him shelf', () => {
    const plugin = createWalletsPlugin();
    expect(plugin.id).toBe('wallets');
    expect(plugin.rippable).toBe(true);
    expect(categoryManifest(plugin)).toMatchObject({ displayName: 'Wallets', noun: { one: 'wallet', many: 'wallets' }, shelves: [{ id: 'him', label: 'For Him' }] });
    const catalog = parseBagsCatalog(walletsJson);
    expect(catalog.categoryId).toBe('wallets');
    expect(catalog.packs.map((p) => [p.shelf, p.priceCents])).toEqual([['him', 7500n], ['him', 15000n], ['him', 30000n], ['him', 60000n]]);
    expect(catalogProblems(catalog, categoryManifest(plugin))).toEqual([]);
  });

  it('solves every pack at its payout target on every level; the Ace pays 85%', () => {
    const catalog = parseBagsCatalog(walletsJson);
    expect(catalog.packs.map((p) => p.targetEvBps ?? 9000)).toEqual([9000, 9000, 8750, 8500]); // King 87.5%: 2026-12-13 margin floor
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
  });
});
