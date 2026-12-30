/**
 * New retail goods bought at list price from an authorized retailer and dropshipped to the winner:
 * Tech, Golf and LEGO. One plug-in factory, three categories (each its own id, flag and catalog).
 * Tech and LEGO open (2026-12-11), Golf too (2026-12-12: no gloves or iron sets, which have to fit
 * the buyer; clubs carry the stock spec the retailer offers). All three sit on the Vault shelf
 * (unisex): the apps show them in the Vault tab. See packages/categories/README.md.
 */
import { z } from 'zod';
import { DEFAULT_BUYBACK_POLICY, nameSays, type CategoryCatalog, type CategoryPlugin, type ItemArtKind } from '@rip/core';

/** Where a unit is bought new. Only these count as authorized. */
export const RETAIL_SOURCES = ['apple', 'target', 'pgatss', 'lego', 'brand'] as const;

export const retailAttributesSchema = z.object({
  brand: z.string().min(1).max(80),
  product: z.string().min(1).max(160),
  /** What kind of thing it is, in the category's words ("Driver", "Headphones", "Star Wars"). */
  type: z.string().min(1).max(40),
  /** The stock configuration it ships in ("Right-handed · Stiff · 10.5°"), when it has one. */
  spec: z.string().max(80).nullable(),
  confirmed: z.object({ spec: z.string().min(1).max(80) }).optional(),
  condition: z.literal('new'),
  retailer: z.enum(RETAIL_SOURCES),
  retailerSku: z.string().min(1).max(60),
  /** Unique per physical unit. */
  serial: z.string().min(1).max(140),
  /** Retail price at intake, integer cents as a string. */
  valueCents: z.string().regex(/^\d+$/),
  /** Width / height of the photo cutout, in thousandths. Null: the category's usual shape. */
  aspectMilli: z.number().int().min(100).max(4000).nullable(),
  /** Main colour of the photo, "#RRGGBB". */
  tint: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
});

export type RetailAttributes = z.infer<typeof retailAttributesSchema>;

export interface RetailCategory {
  id: 'tech' | 'golf' | 'lego';
  displayName: string;
  noun: { one: string; many: string };
  /** Drawn while the photo loads. */
  art: ItemArtKind;
  /** Usual width / height, and how tall it stands on the collection shelves. */
  aspect: number;
  scale: number;
  /** Whether its packs can be bought. False: on the shelves as "Not available yet". */
  rippable: boolean;
}

export const TECH: RetailCategory = { id: 'tech', displayName: 'Tech', noun: { one: 'device', many: 'devices' }, art: 'object', aspect: 1.1, scale: 0.6, rippable: true };
export const GOLF: RetailCategory = { id: 'golf', displayName: 'Golf', noun: { one: 'piece', many: 'pieces' }, art: 'object', aspect: 0.8, scale: 0.8, rippable: true };
export const LEGO: RetailCategory = { id: 'lego', displayName: 'LEGO', noun: { one: 'set', many: 'sets' }, art: 'object', aspect: 1.2, scale: 0.75, rippable: true };

/** The unisex shelf: every new category that isn't For Him or For Her lives in the Vault tab. */
export const VAULT_SHELF = { id: 'vault', label: 'Vault' } as const;

export interface RetailPluginDeps {
  /** Retailer SKUs we won't take in (recalled, or a counterfeit wave reported for that listing). */
  blockedSkus?: readonly string[];
}

export function createRetailPlugin(category: RetailCategory, deps: RetailPluginDeps = {}): CategoryPlugin<RetailAttributes> {
  const blocked = new Set(deps.blockedSkus ?? []);
  return {
    id: category.id,
    displayName: category.displayName,
    itemSchema: retailAttributesSchema,
    rippable: category.rippable,

    manifest: { noun: category.noun, shelves: [VAULT_SHELF], art: category.art },

    // Bought new from an authorized retailer; the order is the proof of authenticity.
    async authenticate({ attributes: a }) {
      const reasons: string[] = [];
      if (blocked.has(a.retailerSku)) reasons.push(`${a.retailer} ${a.retailerSku} is blocked from intake`);
      if (!(RETAIL_SOURCES as readonly string[]).includes(a.retailer)) reasons.push(`${a.retailer} is not an authorized retailer`);
      return { ok: reasons.length === 0, method: 'authorized_retailer', reference: `${a.retailer}:${a.retailerSku}`, reasons, details: { retailer: a.retailer }, checkedAt: new Date() };
    },

    async priceOracle(item) {
      return { cents: BigInt(item.attributes.valueCents), source: `retail:${item.attributes.retailer}`, asOf: new Date() };
    },

    buybackPolicy: DEFAULT_BUYBACK_POLICY,

    shippingRules: { hazmat: false, blockedShipRegions: [] },

    restrictedRegions: [],

    presentItem(a) {
      const product = a.brand === 'Apple' ? a.product.replace(/\bI(Phone|Mac|Pad)\b/g, 'i$1') : a.product;
      const spec = a.spec ?? a.confirmed?.spec;
      // The store's own "Other" says nothing to a player.
      const type = a.type === 'Other' ? null : a.type;
      const detail = [type && !nameSays(product, type) ? type : null, spec].filter(Boolean).join(' · ') || null;
      return {
        subtitle: a.spec ? [a.type, spec].join(' · ') : a.type,
        badges: [],
        facts: [
          { label: 'Brand', value: a.brand },
          { label: 'Product', value: product },
          ...(type ? [{ label: 'Type', value: type }] : []),
          ...(spec ? [{ label: 'Ships as', value: spec }] : []),
          { label: 'Condition', value: 'New' },
        ],
        display: {
          brand: a.brand,
          name: product,
          detail,
          highlight: null,
          scale: category.scale,
          heightCm: null,
          aspect: a.aspectMilli !== null ? a.aspectMilli / 1000 : category.aspect,
          art: { kind: category.art, hints: { seed: a.retailerSku, ...(a.tint ? { tint: a.tint } : {}) } },
        },
      };
    },
  };
}

/** data/<id>.json, written by tools/catalog/build_category.py from a retailer harvest. */
const productSchema = retailAttributesSchema
  .omit({ serial: true, condition: true, valueCents: true })
  .extend({ specSource: z.string().optional(), valueCents: z.number().int().positive(), costCents: z.number().int().positive().optional(), units: z.number().int().positive() });

const catalogFileSchema = z.object({
  version: z.literal(1),
  category: z.enum(['tech', 'golf', 'lego']),
  packs: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      tier: z.string(),
      shelf: z.string(),
      price: z.number().int().positive(),
      pool: z.string(),
      description: z.string().default(''),
      /** Payout target in percent, in tenths of a point. Defaults to 90. */
      classicShape: z.enum(['standard', 'centered']).optional(),
      ev: z.number().multipleOf(0.1).min(50).max(99).optional(),
    }),
  ),
  products: z.record(z.string(), productSchema),
  pools: z.record(z.string(), z.array(z.string())),
});

export const retailTitle = (p: { brand: string; product: string }) => (p.product.toLowerCase().startsWith(p.brand.toLowerCase()) ? p.product : `${p.brand} ${p.product}`);

export function parseRetailCatalog(json: unknown): CategoryCatalog<RetailAttributes> {
  const file = catalogFileSchema.parse(json);
  return {
    categoryId: file.category,
    packs: file.packs.map(({ ev, ...p }) => ({ ...p, priceCents: BigInt(p.price) * 100n, ...(ev ? { targetEvBps: Math.round(ev * 100) } : {}) })),
    pools: Object.fromEntries(
      Object.entries(file.pools).map(([name, keys]) => [
        name,
        keys.map((key) => {
          const { valueCents, costCents, units, specSource, ...attrs } = file.products[key] ?? (() => { throw new Error(`pool ${name}: no product ${key}`); })();
          // Later confirmations are display-only. Keep the original fields for saved-item keys.
          if (specSource && attrs.spec) {
            attrs.confirmed = { spec: attrs.spec };
            attrs.spec = null;
          }
          return {
            key,
            title: retailTitle(attrs),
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
