/**
 * The Bags category: new designer handbags and small leather goods from authorized retailers
 * (Nordstrom, the brands' own stores), contemporary to high-end, dropshipped to the winner.
 * Shelved under For Her and hidden until launched (`ops flag:set category:bags '*' on`).
 * See packages/categories/README.md.
 */
import { z } from 'zod';
import { DEFAULT_BUYBACK_POLICY, type CategoryCatalog, type CategoryPlugin } from '@rip/core';

export const BAG_STYLES = ['tote', 'shoulder', 'crossbody', 'top-handle', 'clutch', 'bucket', 'belt-bag', 'backpack', 'wallet', 'card-case', 'pouch'] as const;
export type BagStyle = (typeof BAG_STYLES)[number];
export const BAG_SIZES = ['mini', 'small', 'medium', 'large'] as const;
export type BagSize = (typeof BAG_SIZES)[number];

/** Where a unit was (or will be) bought new. Only these count as authorized. */
export const BAG_RETAILERS = ['nordstrom', 'ekster', 'saks', 'neiman', 'brand'] as const;

export const bagAttributesSchema = z.object({
  brand: z.string().min(1).max(80),
  /** As the retailer names it, e.g. "Medium Le Pliage Nylon Shoulder Tote". */
  model: z.string().min(1).max(160),
  style: z.enum(BAG_STYLES),
  size: z.enum(BAG_SIZES).nullable(),
  color: z.string().max(60).nullable(),
  condition: z.literal('new'),
  retailer: z.enum(BAG_RETAILERS),
  /** The retailer's product id (the photo and price source). */
  retailerSku: z.string().min(1).max(40),
  /** Unique per physical unit (the brand's serial or date code once received). */
  serial: z.string().min(1).max(120),
  /** Retail price at intake, integer cents as a string. */
  valueCents: z.string().regex(/^\d+$/),
  /** Width / height of the photo cutout, in thousandths (no floats). Null: use the style's usual shape. */
  aspectMilli: z.number().int().min(100).max(4000).nullable(),
  /** The bag's main colour, "#RRGGBB" (from its photo). */
  tint: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
});

export type BagAttributes = z.infer<typeof bagAttributesSchema>;

const STYLE_LABEL: Record<BagStyle, string> = {
  tote: 'Tote',
  shoulder: 'Shoulder bag',
  crossbody: 'Crossbody',
  'top-handle': 'Top handle',
  clutch: 'Clutch',
  bucket: 'Bucket bag',
  'belt-bag': 'Belt bag',
  backpack: 'Backpack',
  wallet: 'Wallet',
  'card-case': 'Card case',
  pouch: 'Pouch',
};

/** The drawn bag shape for a style (art kind `bag`: tote | satchel | clutch | bucket). */
const VARIANT: Record<BagStyle, string> = {
  tote: 'tote',
  shoulder: 'satchel',
  crossbody: 'satchel',
  'top-handle': 'satchel',
  clutch: 'clutch',
  bucket: 'bucket',
  'belt-bag': 'clutch',
  backpack: 'bucket',
  wallet: 'clutch',
  'card-case': 'clutch',
  pouch: 'clutch',
};

/** How tall it stands on the collection shelves, its real height and usual width/height. */
function shape(a: Pick<BagAttributes, 'style' | 'size'>): { scale: number; heightCm: number; aspect: number } {
  if (a.style === 'card-case') return { scale: 0.26, heightCm: 8, aspect: 1.4 };
  if (a.style === 'wallet' || a.style === 'pouch') return { scale: 0.36, heightCm: 11, aspect: 1.6 };
  const bySize: Record<BagSize, { scale: number; heightCm: number }> = {
    mini: { scale: 0.5, heightCm: 13 },
    small: { scale: 0.66, heightCm: 18 },
    medium: { scale: 0.85, heightCm: 25 },
    large: { scale: 1.0, heightCm: 32 },
  };
  const s = bySize[a.size ?? 'medium'];
  return { ...s, aspect: a.style === 'tote' ? 1.15 : a.style === 'clutch' || a.style === 'belt-bag' ? 1.7 : 1.3 };
}

export interface BagsPluginDeps {
  /** Retailer SKUs we won't take in (recalled, or a counterfeit wave reported for that listing). */
  blockedSkus?: readonly string[];
}

/** The same leather-goods plug-in under another category: Men's Wallets (`wallets`, For Him). */
export interface LeatherGoodsCategory {
  id: string;
  displayName: string;
  noun: { one: string; many: string };
  shelves: Array<{ id: string; label: string; palette?: 'standard' | 'rose' }>;
  /** Whether its packs can be bought. False: on the shelves as "Not available yet". */
  rippable: boolean;
}

const BAGS: LeatherGoodsCategory = { id: 'bags', displayName: 'Bags', noun: { one: 'bag', many: 'bags' }, shelves: [{ id: 'her', label: 'For Her', palette: 'rose' }], rippable: false };
export const WALLETS: LeatherGoodsCategory = { id: 'wallets', displayName: 'Wallets', noun: { one: 'wallet', many: 'wallets' }, shelves: [{ id: 'him', label: 'For Him' }], rippable: true };

/** Men's wallets: the bags plug-in as its own category, flag and For Him shelf. */
export function createWalletsPlugin(deps: BagsPluginDeps = {}): CategoryPlugin<BagAttributes> {
  return createBagsPlugin(deps, WALLETS);
}

export function createBagsPlugin(deps: BagsPluginDeps = {}, category: LeatherGoodsCategory = BAGS): CategoryPlugin<BagAttributes> {
  const blocked = new Set(deps.blockedSkus ?? []);
  return {
    id: category.id,
    displayName: category.displayName,
    itemSchema: bagAttributesSchema,
    rippable: category.rippable,

    manifest: {
      noun: category.noun,
      shelves: category.shelves,
      art: 'bag',
    },

    // Bought new from an authorized retailer; the order is the proof of authenticity.
    async authenticate({ attributes: a }) {
      const reasons: string[] = [];
      if (blocked.has(a.retailerSku)) reasons.push(`${a.retailer} ${a.retailerSku} is blocked from intake`);
      if (!(BAG_RETAILERS as readonly string[]).includes(a.retailer)) reasons.push(`${a.retailer} is not an authorized retailer`);
      if (a.condition !== 'new') reasons.push('Bags must be new');
      return { ok: reasons.length === 0, method: 'authorized_retailer', reference: `${a.retailer}:${a.retailerSku}`, reasons, details: { retailer: a.retailer }, checkedAt: new Date() };
    },

    async priceOracle(item) {
      return { cents: BigInt(item.attributes.valueCents), source: `retail:${item.attributes.retailer}`, asOf: new Date() };
    },

    buybackPolicy: DEFAULT_BUYBACK_POLICY,

    shippingRules: {
      hazmat: false,
      blockedShipRegions: [],
    },

    restrictedRegions: [],

    presentItem(a) {
      const s = shape(a);
      const original = a.size ? a.size[0]!.toUpperCase() + a.size.slice(1) : null;
      // The subtitle is part of older saved-item keys. Only show sizes stated by the retailer.
      const size = a.size && a.model.toLowerCase().split(/\W+/).includes(a.size) ? original : null;
      const detail = (value: string | null) => [value, a.color ? titleCase(a.color) : null].filter(Boolean).join(' · ') || STYLE_LABEL[a.style];
      return {
        subtitle: detail(original),
        badges: [],
        facts: [
          { label: 'Brand', value: a.brand },
          { label: 'Model', value: a.model },
          { label: 'Style', value: STYLE_LABEL[a.style] },
          ...(size ? [{ label: 'Size', value: size }] : []),
          ...(a.color ? [{ label: 'Colour', value: titleCase(a.color) }] : []),
          { label: 'Condition', value: 'New' },
        ],
        display: {
          brand: a.brand,
          name: a.model,
          detail: detail(size),
          highlight: null,
          scale: s.scale,
          heightCm: s.heightCm,
          aspect: a.aspectMilli !== null ? a.aspectMilli / 1000 : s.aspect,
          art: { kind: 'bag', hints: { seed: a.retailerSku, variant: VARIANT[a.style], accent: 'gold', ...(a.tint ? { tint: a.tint } : {}) } },
        },
      };
    },
  };
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s/-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
}

/** data/catalog.json, written by tools/catalog/build_category.py from a retailer harvest. */
const productSchema = bagAttributesSchema
  .omit({ serial: true, condition: true, valueCents: true })
  .extend({ valueCents: z.number().int().positive(), costCents: z.number().int().positive().optional(), units: z.number().int().positive() });

const catalogFileSchema = z.object({
  version: z.literal(1),
  category: z.enum(['bags', 'wallets']),
  packs: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      tier: z.string(),
      shelf: z.string(),
      price: z.number().int().positive(),
      pool: z.string(),
      description: z.string().default(''),
      /** Payout target in percent, tenths allowed; 90 when absent (Aces pay 85; 2026-12-13 margin floor below 90 on some). */
      classicShape: z.enum(['standard', 'centered']).optional(),
      ev: z.number().multipleOf(0.1).min(50).max(99).optional(),
    }),
  ),
  /** Product key -> product. Pools list keys, so a product sits in several pools once here. */
  products: z.record(z.string(), productSchema),
  pools: z.record(z.string(), z.array(z.string())),
});

export const bagTitle = (p: { brand: string; model: string; color: string | null }) => `${p.brand} ${p.model}${p.color ? ` (${titleCase(p.color)})` : ''}`;

export function parseBagsCatalog(json: unknown): CategoryCatalog<BagAttributes> {
  const file = catalogFileSchema.parse(json);
  return {
    categoryId: file.category,
    packs: file.packs.map(({ ev, ...p }) => ({ ...p, priceCents: BigInt(p.price) * 100n, ...(ev ? { targetEvBps: Math.round(ev * 100) } : {}) })),
    pools: Object.fromEntries(
      Object.entries(file.pools).map(([name, keys]) => [
        name,
        keys.map((key) => {
          const { valueCents, costCents, units, ...attrs } = file.products[key] ?? (() => { throw new Error(`pool ${name}: no product ${key}`); })();
          return {
            key,
            title: bagTitle(attrs),
            valueCents: BigInt(valueCents),
            costCents: costCents !== undefined ? BigInt(costCents) : undefined,
            units,
            unitAttributes: (unit: number) => ({ ...attrs, condition: 'new' as const, serial: `${key}-${unit + 1}`, valueCents: String(valueCents) }),
          };
        }),
      ]),
    ),
  };
}
