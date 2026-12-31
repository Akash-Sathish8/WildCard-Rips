/**
 * Gaming: consoles, games, controllers, accessories, official merch and licensed collectibles,
 * bought new (sealed) at the regular price from the platform's own store or an authorized
 * retailer, and shipped to the winner. Consoles are the chase in every pack, in two groups ("new"
 * and "retro") with their own fixed published odds per level (CatalogPackSpec.chaseOneIn). Off by default: hidden from
 * players until the category:gaming flag is turned on for them, and unopenable unless every console
 * is confirmed (GAMING_CONSOLES). See packages/categories/README.md.
 */
import { z } from 'zod';
import { DEFAULT_BUYBACK_POLICY, nameSays, type CategoryCatalog, type CategoryPlugin } from '@rip/core';

/** Where a unit is bought new. Only these count as authorized. */
export const GAMING_SOURCES = ['nintendo', 'playstation', 'xbox', 'gamestop', 'logitech', 'funko', 'razer', 'powera', 'stoneagegamer', 'glorious', '8bitdo', 'keychron', 'steelseries', 'retrofighters', 'centralcomputer', 'colamco', 'videogamesnewyork', 'hori', 'estarland', 'ultrapro', 'miniaturemarket', 'microcenter', 'antonline', 'asmodee', 'hyte', 'electronicexpress'] as const;

/** What a player reads beside the platform: "Accessory" only for what has no plainer word. */
export const GAMING_TYPES = ['Console', 'Handheld', 'Game', 'Controller', 'Headset', 'Speakers', 'Keyboard', 'Mouse', 'Mouse pad', 'Memory card', 'Charger', 'Stand', 'Case', 'Dice', 'Deck box', 'Accessory', 'Collectible', 'Merch', 'Tabletop'] as const;

export const gamingAttributesSchema = z
  .object({
    brand: z.string().min(1).max(80),
    product: z.string().min(1).max(160),
    type: z.enum(GAMING_TYPES),
    /** What it plays on or works with ("Nintendo Switch 2", "PlayStation 5", "PC"). Required for games and consoles. */
    platform: z.string().min(1).max(40).nullable(),
    condition: z.literal('new'),
    retailer: z.enum(GAMING_SOURCES),
    retailerSku: z.string().min(1).max(240),
    /** Unique per physical unit. */
    serial: z.string().min(1).max(140),
    /** Regular retail price at intake, integer cents as a string. */
    valueCents: z.string().regex(/^\d+$/),
  })
  .refine((a) => a.platform !== null || (a.type !== 'Game' && a.type !== 'Console'), { message: 'Games and consoles name their platform', path: ['platform'] });

export type GamingAttributes = z.infer<typeof gamingAttributesSchema>;

/** A chase console and where it is bought. Confirmed only once it is hand-checked before launch: New, in stock, at its listed price, from a store that ships to winners. */
export interface ConsoleSupplier {
  product: string;
  store: string;
  priceCents: number;
  confirmed: boolean;
}

/** No Gaming pack can be sold until every chase console is confirmed, whatever the category flag says. */
export const gamingSellable = (consoles: readonly Pick<ConsoleSupplier, 'confirmed'>[] | null | undefined) => !!consoles?.length && consoles.every((c) => c.confirmed === true);

/** How prizes are bought: after a win from a live-checked store, or ahead of time into the owner's own stock. */
export type StockModel = 'buy_on_win' | 'owned';

/**
 * Whether a pack may be sold. Bought on a win: only with every console confirmed. Owned stock: only when every
 * unit of every product in the pool, the console included, is in hand; nothing is bought after a win.
 */
export function gamingPackSellable(p: { stockModel?: StockModel; consoles?: readonly Pick<ConsoleSupplier, 'confirmed'>[] | null; pool: readonly { key: string; units: number }[]; inHand: ReadonlyMap<string, number> }): boolean {
  if ((p.stockModel ?? 'buy_on_win') === 'buy_on_win') return gamingSellable(p.consoles);
  return p.pool.length > 0 && p.pool.every((x) => (p.inHand.get(x.key) ?? 0) >= x.units);
}

/**
 * The chase consoles in the packs, each seen in stock at this price on its store's own page on 2026-12-31.
 * Only what we can buy for a winner: one that sells out leaves the packs. The same list as
 * data/catalog.json's (tested), here so the API doesn't load the whole catalog to know it may sell.
 */
export const GAMING_CONSOLES: readonly ConsoleSupplier[] = [
  { product: 'MegaRetroN HD Gaming Console', store: 'stoneagegamer', priceCents: 5999, confirmed: true },
  { product: 'RetroN 77 HD Gaming Console Retro Amber', store: 'stoneagegamer', priceCents: 7999, confirmed: true },
  { product: 'RetroN 2 HD 2-in-1 Gaming Console Space Black', store: 'stoneagegamer', priceCents: 7999, confirmed: true },
  { product: 'RetroN GX HD Retro Gaming Console', store: 'stoneagegamer', priceCents: 9999, confirmed: true },
  { product: 'SupaBoy Portable Super NES Console Crimson', store: 'stoneagegamer', priceCents: 12999, confirmed: true },
];

export interface GamingPluginDeps {
  /** Retailer SKUs we won't take in (recalled, or a counterfeit wave reported for that listing). */
  blockedSkus?: readonly string[];
  /** Every chase console in the packs; opening needs each one confirmed. */
  consoles?: readonly ConsoleSupplier[] | null;
}

export function createGamingPlugin(deps: GamingPluginDeps = {}): CategoryPlugin<GamingAttributes> {
  const blocked = new Set(deps.blockedSkus ?? []);
  return {
    id: 'gaming',
    displayName: 'Gaming',
    itemSchema: gamingAttributesSchema,
    // Hidden until category:gaming is on for a player, and unopenable without a confirmed console list.
    defaultEnabled: false,
    rippable: gamingSellable(deps.consoles),
    // Only what we can buy for a winner today.
    soldOutLeaves: true,

    manifest: { noun: { one: 'prize', many: 'prizes' }, chaseNoun: { one: 'console', many: 'consoles' }, shelves: [], art: 'object' },

    // Bought new from the platform's store or an authorized retailer; the order is the proof.
    async authenticate({ attributes: a }) {
      const reasons: string[] = [];
      if (blocked.has(a.retailerSku)) reasons.push(`${a.retailer} ${a.retailerSku} is blocked from intake`);
      if (!(GAMING_SOURCES as readonly string[]).includes(a.retailer)) reasons.push(`${a.retailer} is not an authorized retailer`);
      return { ok: reasons.length === 0, method: 'authorized_retailer', reference: `${a.retailer}:${a.retailerSku}`, reasons, details: { retailer: a.retailer }, checkedAt: new Date() };
    },

    async priceOracle(item) {
      return { cents: BigInt(item.attributes.valueCents), source: `retail:${item.attributes.retailer}`, asOf: new Date() };
    },

    buybackPolicy: DEFAULT_BUYBACK_POLICY,

    shippingRules: { hazmat: false, blockedShipRegions: [] },

    restrictedRegions: [],

    presentItem(a) {
      // "G203 Gaming Mouse" needs no "Mouse" under it.
      const detail = [a.platform, a.platform && nameSays(a.product, a.type) ? null : a.type].filter(Boolean).join(' · ');
      return {
        subtitle: detail,
        badges: [],
        facts: [
          { label: 'Brand', value: a.brand },
          { label: 'Product', value: a.product },
          ...(a.platform ? [{ label: 'Platform', value: a.platform }] : []),
          { label: 'Type', value: a.type },
          { label: 'Condition', value: 'New, sealed' },
        ],
        display: {
          brand: a.type === 'Game' && a.platform ? a.platform : a.brand,
          name: withoutBrand(a.type === 'Game' && a.platform ? a.platform : a.brand, a.product),
          detail,
          highlight: null,
          scale: a.type === 'Console' ? 0.8 : 0.6,
          heightCm: null,
          // No seed: players would see the store's key for it, and the art falls back to brand and name.
          art: { kind: 'object', hints: {} },
        },
      };
    },
  };
}

const productSchema = z.object({
  brand: z.string().min(1).max(80),
  product: z.string().min(1).max(160),
  type: z.enum(GAMING_TYPES),
  platform: z.string().min(1).max(40).nullable(),
  retailer: z.enum(GAMING_SOURCES),
  retailerSku: z.string().min(1).max(240),
  /** Regular price, cents: the value shown and paid back. */
  valueCents: z.number().int().positive(),
  /** Modeled purchase price, cents, before tax and delivery. */
  costCents: z.number().int().positive(),
  units: z.number().int().positive(),
  /** A console's chase group; absent: an everyday product. */
  chase: z.enum(['new', 'retro']).optional(),
}).refine((p) => p.platform !== null || (p.type !== 'Game' && p.type !== 'Console'), { message: 'Games and consoles name their platform', path: ['platform'] });

const oneIn = z.number().int().min(2).max(1_000_000);
const levelOdds = z.object({ steady: oneIn, classic: oneIn, wild: oneIn });

/** data/catalog.json. */
const catalogFileSchema = z.object({
  version: z.literal(1),
  packs: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      tier: z.string(),
      price: z.number().int().positive(),
      pool: z.string(),
      /** Payout target in percent, in tenths of a point. */
      ev: z.number().multipleOf(0.1).min(50).max(99),
      classicShape: z.enum(['standard', 'centered']).optional(),
      /** Each published chase group's odds; a group is published only when the pool has its consoles. */
      chaseOneIn: z.object({ new: levelOdds.optional(), retro: levelOdds.optional() }),
      /** False: the pack doesn't offer Wild. */
      offerWild: z.boolean().optional(),
    }),
  ),
  products: z.record(z.string(), productSchema),
  pools: z.record(z.string(), z.array(z.string())),
  /** The chase consoles as named inputs ; each confirmed only once checked in stock at its price. */
  consoles: z.array(z.object({ key: z.string(), name: z.string(), store: z.string(), sku: z.string().nullable(), platform: z.string(), priceCents: z.number().int().positive(), group: z.enum(['new', 'retro']), confirmed: z.boolean() })).optional(),
  stockModel: z.enum(['buy_on_win', 'owned']).optional(),
});

const MARKS = /[™®©]/;

/** The product name after a leading brand ("Nintendo™ Switch 2" less "Nintendo" is "Switch 2"), ignoring case and ™/®/©; the whole name when it does not start with the brand. */
export function withoutBrand(brand: string, product: string): string {
  const want = [...brand].filter((ch) => !MARKS.test(ch)).join('').toLowerCase();
  let i = 0;
  for (const ch of want) {
    while (i < product.length && MARKS.test(product[i]!)) i++;
    if (product[i]?.toLowerCase() !== ch) return product;
    i++;
  }
  if (i < product.length && /[\p{L}\p{N}]/u.test(product[i]!)) return product;
  const rest = product.slice(i).replace(/^[\s™®©:–—-]+/u, '');
  return rest || product;
}

export const gamingTitle = (p: { brand: string; product: string; platform: string | null; type: string }) => {
  const name = withoutBrand(p.brand, p.product) !== p.product ? p.product : `${p.brand} ${p.product}`;
  return p.type === 'Game' && p.platform && !name.includes(p.platform) ? `${name} (${p.platform})` : name;
};

export function parseGamingCatalog(json: unknown): CategoryCatalog<GamingAttributes> {
  const file = catalogFileSchema.parse(json);
  return {
    categoryId: 'gaming',
    packs: file.packs.map(({ ev, price, ...p }) => ({ ...p, shelf: '', description: '', priceCents: BigInt(price) * 100n, targetEvBps: Math.round(ev * 100) })),
    pools: Object.fromEntries(
      Object.entries(file.pools).map(([name, keys]) => [
        name,
        keys.map((key) => {
          const { valueCents, costCents, units, chase, ...attrs } = file.products[key] ?? (() => { throw new Error(`pool ${name}: no product ${key}`); })();
          return {
            key,
            title: gamingTitle(attrs),
            valueCents: BigInt(valueCents),
            costCents: BigInt(costCents),
            supplierSku: attrs.retailerSku,
            units,
            ...(chase ? { chase } : {}),
            unitAttributes: (unit: number) => ({ ...attrs, condition: 'new' as const, serial: `${key}-${unit + 1}`, valueCents: String(valueCents) }),
          };
        }),
      ]),
    ),
  };
}
