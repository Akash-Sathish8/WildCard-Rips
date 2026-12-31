import { describe, expect, it } from 'vitest';
import { categoryEnabled, categoryManifest } from '@rip/core';
import { runCategoryPluginContract } from '@rip/core/testing';
import catalogJson from '../data/catalog.json' with { type: 'json' };
import { createGamingPlugin, GAMING_CONSOLES, GAMING_SOURCES, gamingPackSellable, gamingSellable, gamingTitle, parseGamingCatalog, withoutBrand } from '../src/index';

const item = { brand: 'Nintendo', product: 'Nintendo Switch 2 System', type: 'Console' as const, platform: 'Nintendo Switch 2', condition: 'new' as const, retailer: 'nintendo' as const, retailerSku: '123669', serial: 'g-1', valueCents: '49999' };
const catalog = parseGamingCatalog(catalogJson);

runCategoryPluginContract(() => createGamingPlugin({ blockedSkus: ['blocked-1'] }), {
  valid: [{ title: 'Nintendo Switch 2 System', attributes: item }],
  invalid: [{ ...item, platform: null }, { ...item, condition: 'used' }, { ...item, retailer: 'ebay' }, { ...item, valueCents: '499.99' }, null],
  authFailure: { title: 'Blocked', attributes: { ...item, retailerSku: 'blocked-1' } },
  catalog,
});

describe('gaming', () => {
  it('never repeats the brand before a name that already starts with it', () => {
    const shown = (a: object) => createGamingPlugin().presentItem!({ ...item, ...a } as typeof item).display!;
    expect(shown({}).name).toBe('Switch 2 System');
    expect(shown({ brand: 'NINTENDO', product: 'Nintendo™ Switch™ 2 System' }).name).toBe('Switch™ 2 System');
    expect(shown({ brand: 'Razer®', product: 'Razer Goliathus Mobile', type: 'Accessory' }).name).toBe('Goliathus Mobile');
    expect(shown({ brand: 'Razer', product: 'Razer® - Goliathus Mobile', type: 'Accessory' }).name).toBe('Goliathus Mobile');
    expect(shown({ brand: 'Hori', product: 'Horipad Wired Controller', type: 'Controller' }).name).toBe('Horipad Wired Controller');
    expect(shown({ brand: 'PowerA', product: 'Enhanced Wired Controller', type: 'Controller' }).name).toBe('Enhanced Wired Controller');
    expect(withoutBrand('Nintendo', 'Nintendo')).toBe('Nintendo');
    expect(createGamingPlugin().presentItem!({ ...item, product: 'Nintendo Switch 2 System' }).facts).toContainEqual({ label: 'Product', value: 'Nintendo Switch 2 System' });
    // The type is said once, and stays among the facts.
    const mouse = createGamingPlugin().presentItem!({ ...item, brand: 'Logitech G', product: 'G203 Gaming Mouse', type: 'Mouse', platform: 'PC' });
    expect([mouse.subtitle, mouse.facts.find((f) => f.label === 'Type')?.value]).toEqual(['PC', 'Mouse']);
    expect(createGamingPlugin().presentItem!({ ...item, brand: 'SteelSeries', product: 'Rival 5', type: 'Mouse', platform: 'PC' }).subtitle).toBe('PC · Mouse');
    // A game's row leads with its platform; its maker is still there to read and to search by.
    expect(createGamingPlugin().presentItem!({ ...item, type: 'Game', platform: 'Tabletop', brand: 'A Maker' }).facts).toContainEqual({ label: 'Brand', value: 'A Maker' });
    expect(gamingTitle({ brand: 'Nintendo', product: 'Nintendo™ Switch 2 System', platform: null, type: 'Console' })).toBe('Nintendo™ Switch 2 System');
    expect(gamingTitle({ brand: 'PowerA', product: 'Enhanced Wired Controller', platform: null, type: 'Controller' })).toBe('PowerA Enhanced Wired Controller');
  });

  it('is hidden from players until switched on, and cannot be opened without its consoles', () => {
    const plugin = createGamingPlugin();
    expect(plugin.defaultEnabled).toBe(false);
    expect(plugin.soldOutLeaves).toBe(true);
    expect(plugin.rippable).toBe(false);
    expect(categoryManifest(plugin).rippable).toBe(false);
    expect(categoryEnabled(plugin, [], 'US-NY')).toBe(false);
    expect(categoryEnabled(plugin, [], null)).toBe(false);
  });

  it('opens when switched on only with every console confirmed', () => {
    const on = [{ flag: 'category:gaming', region: '*', enabled: true }];
    const one = { product: 'Nintendo Switch 2', store: 'microcenter', priceCents: 49999 };
    const ok = { ...one, confirmed: true }, open = { ...one, confirmed: false };
    for (const consoles of [undefined, null, [], [open], [ok, open]]) {
      const plugin = createGamingPlugin({ consoles });
      expect(categoryEnabled(plugin, on, 'US-NY')).toBe(true);
      expect(categoryManifest(plugin).rippable).toBe(false);
    }
    expect(gamingSellable(undefined)).toBe(false);
    expect(gamingSellable([])).toBe(false);
    expect(gamingSellable([ok, open])).toBe(false);
    expect(gamingSellable([ok, ok])).toBe(true);
    // What the API sells by is the list the packs were built with, all confirmed, and still hidden by default.
    expect(GAMING_CONSOLES).toEqual(catalogJson.consoles.map((c) => ({ product: c.name, store: c.store, priceCents: c.priceCents, confirmed: c.confirmed })));
    const live = createGamingPlugin({ consoles: GAMING_CONSOLES });
    expect(categoryManifest(live).rippable).not.toBe(false);
    expect(categoryEnabled(live, [], 'US-NY')).toBe(false);
  });

  it('sells a pack only with every console confirmed, or from owned stock only with every unit in hand', () => {
    const one = { product: 'Nintendo Switch 2', store: 'microcenter', priceCents: 49999 };
    const pool = [{ key: 'g-a', units: 1 }, { key: 'g-console', units: 2 }];
    const all = new Map([['g-a', 1], ['g-console', 2]]);
    expect(gamingPackSellable({ pool, inHand: all })).toBe(false);
    expect(gamingPackSellable({ pool, inHand: all, consoles: [{ ...one, confirmed: false }] })).toBe(false);
    expect(gamingPackSellable({ pool, inHand: new Map(), consoles: [{ ...one, confirmed: true }] })).toBe(true);
    expect(gamingPackSellable({ stockModel: 'owned', pool, inHand: all })).toBe(true);
    expect(gamingPackSellable({ stockModel: 'owned', pool, inHand: new Map([['g-a', 1], ['g-console', 1]]) })).toBe(false);
    expect(gamingPackSellable({ stockModel: 'owned', pool, inHand: new Map([['g-console', 2]]), consoles: [{ ...one, confirmed: true }] })).toBe(false);
    expect(gamingPackSellable({ stockModel: 'owned', pool: [], inHand: all })).toBe(false);
  });

  it('names consoles next to their odds', () => {
    expect(categoryManifest(createGamingPlugin()).chaseNoun).toEqual({ one: 'console', many: 'consoles' });
  });

  it('sells $15 and $25 packs, each with retro consoles at fixed odds, bought on a win', () => {
    expect(catalogJson.stockModel).toBe('buy_on_win');
    expect(catalog.packs.map((p) => [p.slug, p.priceCents, p.pool, p.targetEvBps, p.classicShape, p.offerWild ?? true])).toEqual([
      ['gaming-15', 1500n, 'g15', 8800, 'centered', false],
      ['gaming-25', 2500n, 'g25', 8670, 'centered', true],
    ]);
    expect(Object.keys(catalog.pools).sort()).toEqual(['g15', 'g25']);
    expect(catalog.packs.map((p) => p.chaseOneIn)).toEqual([
      { retro: { steady: 400, classic: 200, wild: 100 } },
      { retro: { steady: 200, classic: 100, wild: 50 } },
    ]);
    const listed = new Map(catalogJson.consoles.map((c) => [c.key, c.group]));
    for (const pack of catalog.packs) {
      const pool = catalog.pools[pack.pool]!;
      const consoles = pool.filter((p) => p.chase);
      expect(new Map(consoles.map((c) => [c.key, c.chase]))).toEqual(listed);
      for (const c of consoles) expect((c.unitAttributes(0) as { type: string }).type).toBe('Console');
      for (const p of pool.filter((x) => !x.chase)) expect((p.unitAttributes(0) as { type: string }).type).not.toBe('Console');
    }
  });

  it('refuses a catalog game or console without a platform, naming the product', () => {
    const json = structuredClone(catalogJson) as { products: Record<string, { type: string; platform: string | null }> };
    const [key, product] = Object.entries(json.products).find(([, p]) => p.type === 'Console')!;
    product.type = 'Game';
    product.platform = null;
    expect(() => parseGamingCatalog(json)).toThrow(new RegExp(`"products",\\s*"${key}",\\s*"platform"[\\s\\S]*Games and consoles name their platform`));
  });

  it('names the platform on every game and console, and carries nothing banned', () => {
    for (const p of Object.values(catalog.pools).flat()) {
      const a = p.unitAttributes(0) as { type: string; platform: string | null; product: string };
      if (a.type === 'Game' || a.type === 'Console') expect(a.platform, p.key).toBeTruthy();
      if (a.type === 'Game') expect(p.title, p.key).toContain(a.platform!);
      expect(p.title, p.key).not.toMatch(/refurb|recertified|pre-owned|used|digital code|download|gift card|code in box|madden|fc 2\d|nba 2k|mlb|nhl|pga/i);
    }
  });

  it('carries each product once: no two items share a normalized title and platform', () => {
    const stop = new Set(['the', 'a', 'an', 'of', 'and', 'edition', 'nintendo', 'switch', '2', 'playstation', '5', 'ps5', 'xbox', 'series', 'x', 's', 'one', 'for', 'standard', 'game']);
    const same = (name: string) => (name.replace(/[\u2122\u00ae\u00a9]/g, '').toLowerCase().replace(/&/g, ' and ').match(/[a-z0-9]+/g) ?? []).filter((t) => !stop.has(t)).join(' ');
    const seen = new Map<string, string>();
    for (const p of new Map(Object.values(catalog.pools).flat().map((p) => [p.key, p])).values()) {
      const a = p.unitAttributes(0) as { product: string; platform: string | null; retailerSku: string };
      for (const id of [`${same(a.product)}|${a.platform ?? ''}`, `sku:${a.retailerSku.replace(/^0+/, '')}`]) {
        expect(seen.get(id), `${p.key} repeats ${seen.get(id)}`).toBeUndefined();
        seen.set(id, p.key);
      }
    }
    expect(same('The Legend of Zelda\u2122: Breath of the Wild \u2013 Nintendo Switch\u2122 2 Edition')).toBe(same('The Legend of Zelda: Breath of the Wild Nintendo Switch 2 Edition - Nintendo Switch 2'));
  });

  // Charging, display, storage and vertical stands are whole products; a bare stand is a console part.
  // Whole display stands the owner allowed by name, though their titles don't say "display".
  const allowedStands = new Set([
    'Retro Frog Analogue Pocket Stand White',
    'Retro Frog Analogue Pocket Stand Black',
    'Humble Bazooka Virtual Boy Cartridge and Box Stand Yellow',
    'Humble Bazooka Virtual Boy Cartridge and Box Stand Red',
    'Humble Bazooka Virtual Boy Cartridge and Box Stand Black',
    'Humble Bazooka Virtual Boy Cartridge Stand Yellow',
    'Humble Bazooka Virtual Boy Cartridge Stand Red',
    'Humble Bazooka Virtual Boy Cartridge Stand Light Blue',
    'Retro Frog Neo Geo CD Control Pad Stand Black',
    'Retro Frog Neo Geo CD Control Pad Stand Red',
  ]);
  const notAPrize = (title: string) =>
    !allowedStands.has(title) &&
    /replacement|eyeshade|bracket|\bstand\b|battery cover|pot cover|cable|adapter|rattle|lovey|board book|\b\d{1,2} ?(m|mo|months?)\b|onesie|bodysuit|\bbib\b|socks|t-?shirt|hoodie|pajama|pants|apparel|wrist strap/i.test(
      title.replace(/\b(charging|display|vertical|storage) stand\b/gi, ''),
    );

  it('carries no spare parts, cables, adapters, covers, baby items or clothes', () => {
    for (const p of Object.values(catalog.pools).flat()) expect(notAPrize(p.title), `${p.key}: ${p.title}`).toBe(false);
  });

  it('lets charging and display stands in, but not a bare replacement stand or a bracket', () => {
    expect(notAPrize('Solo Charging Stand for XBOX Series X|S')).toBe(false);
    expect(notAPrize('Display Stand for Super NES Cartridges (Trogg Tech)')).toBe(false);
    expect(notAPrize('3DO Xport ODE Vertical Stand')).toBe(false);
    expect(notAPrize('Retro Frog Analogue Pocket Stand White')).toBe(false);
    expect(notAPrize('Humble Bazooka Virtual Boy Cartridge and Box Stand Yellow')).toBe(false);
    expect(notAPrize('Retro Frog Nintendo Switch Stand')).toBe(true);
    expect(notAPrize('Nintendo Virtual Boy Stand w/ Trogg Tech Medallion + Brace')).toBe(true);
    expect(notAPrize('Replacement Stand for Virtual Boy')).toBe(true);
    expect(notAPrize('Replacement Charging Stand')).toBe(true);
    expect(notAPrize('Wall Mount Bracket for PS5')).toBe(true);
  });

  it('a product key never says which store we buy from (players can see it)', () => {
    for (const [key, p] of Object.entries(catalogJson.products)) {
      const own = `${p.brand} ${p.product}`.toLowerCase().replace(/[^a-z0-9]/g, '');
      expect(key).toMatch(/^g-[a-z0-9]+(-[a-z0-9]+)*$/);
      for (const store of GAMING_SOURCES) if (!own.includes(store)) expect(key.replace(/-/g, ''), key).not.toContain(store);
    }
  });

  it('what players are sent about an item names neither the store nor its key', () => {
    const shown = JSON.stringify(createGamingPlugin().presentItem!({ ...item, retailer: 'stoneage', retailerSku: 'SAG-KEY-1' } as unknown as typeof item));
    expect(shown).not.toMatch(/SAG-KEY-1|stoneage/);
  });

  it('labels Switch 2 hardware as Switch 2', () => {
    for (const p of Object.values(catalog.pools).flat()) {
      const a = p.unitAttributes(0) as { product: string; platform: string | null };
      if (/switch\W*2\b|joy-con\W*2\b/i.test(a.product)) expect(a.platform, p.key).toMatch(/^Nintendo Switch 2/);
    }
  });
});
