import { describe, expect, it } from 'vitest';
import { categoryEnabled, categoryManifest } from '@rip/core';
import { runCategoryPluginContract } from '@rip/core/testing';
import catalogJson from '../data/catalog.json' with { type: 'json' };
import { createGamingPlugin, parseGamingCatalog } from '../src/index';

const item = { brand: 'Nintendo', product: 'Nintendo Switch 2 System', type: 'Console' as const, platform: 'Nintendo Switch 2', condition: 'new' as const, retailer: 'nintendo' as const, retailerSku: '123669', serial: 'g-1', valueCents: '49999' };
const catalog = parseGamingCatalog(catalogJson);

runCategoryPluginContract(() => createGamingPlugin({ blockedSkus: ['blocked-1'] }), {
  valid: [{ title: 'Nintendo Switch 2 System', attributes: item }],
  invalid: [{ ...item, platform: null }, { ...item, condition: 'used' }, { ...item, retailer: 'ebay' }, { ...item, valueCents: '499.99' }, null],
  authFailure: { title: 'Blocked', attributes: { ...item, retailerSku: 'blocked-1' } },
  catalog,
});

describe('gaming', () => {
  it('is hidden from players and cannot be opened unless switched on', () => {
    const plugin = createGamingPlugin();
    expect(plugin.defaultEnabled).toBe(false);
    expect(plugin.rippable).toBe(false);
    expect(categoryManifest(plugin).rippable).toBe(false);
    expect(categoryEnabled(plugin, [], 'US-NY')).toBe(false);
    expect(categoryEnabled(plugin, [], null)).toBe(false);
  });

  it('names consoles next to their odds', () => {
    expect(categoryManifest(createGamingPlugin()).chaseNoun).toEqual({ one: 'console', many: 'consoles' });
  });

  it('sells $10, $25 and $75 packs, each with consoles as the chase at fixed odds', () => {
    expect(catalog.packs.map((p) => p.priceCents)).toEqual([1000n, 2500n, 7500n]);
    for (const pack of catalog.packs) {
      expect(pack.chaseOneIn).toEqual({ steady: 1000, classic: 500, wild: 250 });
      const pool = catalog.pools[pack.pool]!;
      const consoles = pool.filter((p) => p.chase);
      expect(consoles.length).toBeGreaterThan(0);
      for (const c of consoles) expect((c.unitAttributes(0) as { type: string }).type).toBe('Console');
      for (const p of pool.filter((x) => !x.chase)) expect((p.unitAttributes(0) as { type: string }).type).not.toBe('Console');
    }
  });

  it('names the platform on every game and console, and carries nothing banned', () => {
    for (const p of Object.values(catalog.pools).flat()) {
      const a = p.unitAttributes(0) as { type: string; platform: string | null; product: string };
      if (a.type === 'Game' || a.type === 'Console') expect(a.platform, p.key).toBeTruthy();
      if (a.type === 'Game') expect(p.title, p.key).toContain(a.platform!);
      expect(p.title, p.key).not.toMatch(/refurb|recertified|pre-owned|used|digital code|download|gift card|code in box|madden|fc 2\d|nba 2k|mlb|nhl|pga/i);
    }
  });
});
