/**
 * The Makeup category: sealed, new makeup from authorized retailers (Sephora, Ulta), drugstore to
 * luxury, dropshipped to the winner. Shelved under For Her and hidden until launched
 * (`ops flag:set category:makeup '*' on`). See packages/categories/README.md.
 */
import { z } from 'zod';
import { DEFAULT_BUYBACK_POLICY, nameSays, type CategoryCatalog, type CategoryPlugin } from '@rip/core';

export const MAKEUP_TYPES = [
  'lipstick',
  'gloss',
  'lip-liner',
  'lip-oil',
  'foundation',
  'concealer',
  'powder',
  'blush',
  'bronzer',
  'highlighter',
  'primer',
  'palette',
  'eyeshadow',
  'mascara',
  'eyeliner',
  'brow',
  'set',
  'other',
] as const;
export type MakeupType = (typeof MAKEUP_TYPES)[number];

/** Where a unit was (or will be) bought. Only these count as authorized. */
export const MAKEUP_RETAILERS = ['sephora', 'ulta', 'brand'] as const;

export const makeupAttributesSchema = z.object({
  brand: z.string().min(1).max(80),
  /** The product as the retailer names it, e.g. "Pillow Talk Matte Revolution Lipstick". */
  product: z.string().min(1).max(160),
  /** Shade or variant, e.g. "Pillow Talk". Null for products sold in one shade. */
  shade: z.string().min(1).max(80).nullable(),
  type: z.enum(MAKEUP_TYPES),
  /** "3.5 g", "Mini", ... as printed. */
  size: z.string().max(40).nullable(),
  /** Gift sets, minis and limited editions get a badge on the art. */
  kind: z.enum(['full', 'mini', 'set', 'limited']),
  confirmed: z.object({ size: z.string().min(1).max(40).optional(), shade: z.string().min(1).max(80).optional() }).optional(),
  condition: z.literal('sealed'),
  retailer: z.enum(MAKEUP_RETAILERS),
  /** The retailer's SKU (the photo and price source). */
  retailerSku: z.string().min(1).max(40),
  /** Unique per physical unit. */
  serial: z.string().min(1).max(120),
  /** Retail price at intake, integer cents as a string. */
  valueCents: z.string().regex(/^\d+$/),
  /** Width / height of the photo cutout, in thousandths (no floats). Null: use the type's usual shape. */
  aspectMilli: z.number().int().min(100).max(4000).nullable(),
  /** The product's main colour, "#RRGGBB" (from its photo): drives the stage light and the drawn art. */
  tint: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
});

export type MakeupAttributes = z.infer<typeof makeupAttributesSchema>;

const TYPE_LABEL: Record<MakeupType, string> = {
  lipstick: 'Lipstick',
  gloss: 'Lip gloss',
  'lip-liner': 'Lip liner',
  'lip-oil': 'Lip oil',
  foundation: 'Foundation',
  concealer: 'Concealer',
  powder: 'Powder',
  blush: 'Blush',
  bronzer: 'Bronzer',
  highlighter: 'Highlighter',
  primer: 'Primer',
  palette: 'Palette',
  eyeshadow: 'Eyeshadow',
  mascara: 'Mascara',
  eyeliner: 'Eyeliner',
  brow: 'Brow',
  set: 'Gift set',
  other: 'Makeup',
};

/** Drawn art (until the photo loads) and how tall it stands on the collection shelves. */
const SHAPE: Record<MakeupType, { art: 'lipstick' | 'compact' | 'object'; variant?: string; scale: number; heightCm: number; aspect: number }> = {
  lipstick: { art: 'lipstick', variant: 'classic', scale: 0.42, heightCm: 8, aspect: 0.3 },
  gloss: { art: 'lipstick', variant: 'slim', scale: 0.5, heightCm: 10, aspect: 0.25 },
  'lip-liner': { art: 'lipstick', variant: 'slim', scale: 0.6, heightCm: 15, aspect: 0.12 },
  'lip-oil': { art: 'lipstick', variant: 'slim', scale: 0.48, heightCm: 9, aspect: 0.3 },
  foundation: { art: 'object', scale: 0.62, heightCm: 12, aspect: 0.45 },
  concealer: { art: 'lipstick', variant: 'slim', scale: 0.48, heightCm: 9, aspect: 0.3 },
  powder: { art: 'compact', variant: 'round', scale: 0.36, heightCm: 3, aspect: 1.1 },
  blush: { art: 'compact', variant: 'round', scale: 0.36, heightCm: 2.5, aspect: 1.1 },
  bronzer: { art: 'compact', variant: 'square', scale: 0.38, heightCm: 2.5, aspect: 1.1 },
  highlighter: { art: 'compact', variant: 'square', scale: 0.36, heightCm: 2.5, aspect: 1.1 },
  primer: { art: 'object', scale: 0.55, heightCm: 11, aspect: 0.4 },
  palette: { art: 'compact', variant: 'square', scale: 0.55, heightCm: 12, aspect: 1.4 },
  eyeshadow: { art: 'compact', variant: 'round', scale: 0.32, heightCm: 2, aspect: 1.1 },
  mascara: { art: 'lipstick', variant: 'slim', scale: 0.55, heightCm: 13, aspect: 0.18 },
  eyeliner: { art: 'lipstick', variant: 'slim', scale: 0.58, heightCm: 14, aspect: 0.12 },
  brow: { art: 'lipstick', variant: 'slim', scale: 0.55, heightCm: 13, aspect: 0.15 },
  set: { art: 'object', scale: 0.75, heightCm: 18, aspect: 1.1 },
  other: { art: 'object', scale: 0.5, heightCm: 10, aspect: 0.6 },
};

const KIND_BADGE: Record<MakeupAttributes['kind'], string | null> = { full: null, mini: 'Mini', set: 'Gift set', limited: 'Limited' };

export interface MakeupPluginDeps {
  /** Retailer SKUs we won't take in (recalled, or a counterfeit wave reported for that listing). */
  blockedSkus?: readonly string[];
}

export function createMakeupPlugin(deps: MakeupPluginDeps = {}): CategoryPlugin<MakeupAttributes> {
  const blocked = new Set(deps.blockedSkus ?? []);
  return {
    id: 'makeup',
    displayName: 'Makeup',
    itemSchema: makeupAttributesSchema,
    // Openable once the `category:makeup` flag is on. No foundations, concealers or skin-tone powders:
    // those have to match the buyer (checked against Sephora and Ulta, 2026-12-12).
    rippable: true,

    manifest: {
      noun: { one: 'product', many: 'products' },
      shelves: [{ id: 'her', label: 'For Her', palette: 'rose' }],
      art: 'lipstick',
    },

    // Bought new and sealed from an authorized retailer; the order is the proof of authenticity.
    async authenticate({ attributes: a }) {
      const reasons: string[] = [];
      if (blocked.has(a.retailerSku)) reasons.push(`${a.retailer} ${a.retailerSku} is blocked from intake`);
      if (!(MAKEUP_RETAILERS as readonly string[]).includes(a.retailer)) reasons.push(`${a.retailer} is not an authorized retailer`);
      if (a.condition !== 'sealed') reasons.push('Makeup must be sealed');
      return { ok: reasons.length === 0, method: 'authorized_retailer', reference: `${a.retailer}:${a.retailerSku}`, reasons, details: { retailer: a.retailer }, checkedAt: new Date() };
    },

    async priceOracle(item) {
      return { cents: BigInt(item.attributes.valueCents), source: `retail:${item.attributes.retailer}`, asOf: new Date() };
    },

    buybackPolicy: DEFAULT_BUYBACK_POLICY,

    // Nail polish and aerosols are never stocked, so nothing here is hazmat.
    shippingRules: {
      hazmat: false,
      blockedShipRegions: [],
    },

    restrictedRegions: [],

    presentItem(a) {
      const shape = SHAPE[a.type];
      const shade = a.shade === 'Single shade' ? null : a.shade ?? a.confirmed?.shade;
      const size = a.size ?? a.confirmed?.size;
      const version = (colour: string | null | undefined, amount: string | null | undefined, kindSaid = false) =>
        [colour, a.kind === 'set' || kindSaid ? null : TYPE_LABEL[a.type], amount && !a.product.toLowerCase().includes(amount.toLowerCase()) ? amount : null].filter(Boolean).join(' · ');
      return {
        subtitle: version(a.shade, a.size) || TYPE_LABEL[a.type],
        badges: KIND_BADGE[a.kind] ? [KIND_BADGE[a.kind]!] : [],
        facts: [
          { label: 'Brand', value: a.brand },
          { label: 'Product', value: a.product },
          ...(shade ? [{ label: 'Shade', value: shade }] : []),
          { label: 'Type', value: TYPE_LABEL[a.type] },
          ...(size ? [{ label: 'Size', value: size }] : []),
          { label: 'Condition', value: 'New' },
        ],
        display: {
          brand: a.brand,
          name: a.product,
          detail: version(shade, size, nameSays(a.product, TYPE_LABEL[a.type])) || null,
          highlight: KIND_BADGE[a.kind],
          scale: a.kind === 'mini' ? shape.scale * 0.75 : shape.scale,
          heightCm: shape.heightCm,
          aspect: a.aspectMilli !== null ? a.aspectMilli / 1000 : shape.aspect,
          art: {
            kind: shape.art,
            hints: { seed: a.retailerSku, ...(shape.variant ? { variant: shape.variant } : {}), ...(a.tint ? { tint: a.tint } : {}), accent: 'gold' },
          },
        },
      };
    },
  };
}

/** data/catalog.json, written by tools/catalog/build_category.py from a retailer harvest. */
const productSchema = makeupAttributesSchema
  .omit({ serial: true, condition: true, valueCents: true })
  .extend({ sizeSource: z.string().optional(), shadeSource: z.string().optional(), valueCents: z.number().int().positive(), costCents: z.number().int().positive().optional(), units: z.number().int().positive() });

const catalogFileSchema = z.object({
  version: z.literal(1),
  category: z.literal('makeup'),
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

export const makeupTitle = (p: { brand: string; product: string; shade: string | null }) => `${p.brand} ${p.product}${p.shade ? ` (${p.shade})` : ''}`;

export function parseMakeupCatalog(json: unknown): CategoryCatalog<MakeupAttributes> {
  const file = catalogFileSchema.parse(json);
  return {
    categoryId: 'makeup',
    packs: file.packs.map(({ ev, ...p }) => ({ ...p, priceCents: BigInt(p.price) * 100n, ...(ev ? { targetEvBps: Math.round(ev * 100) } : {}) })),
    pools: Object.fromEntries(
      Object.entries(file.pools).map(([name, keys]) => [
        name,
        keys.map((key) => {
          const { valueCents, costCents, units, sizeSource, shadeSource, ...attrs } = file.products[key] ?? (() => { throw new Error(`pool ${name}: no product ${key}`); })();
          // Keep the original title and subtitle for saved-item keys.
          if (sizeSource && attrs.size) {
            attrs.confirmed = { size: attrs.size };
            attrs.size = null;
          }
          if (shadeSource && attrs.shade) {
            attrs.confirmed = { ...attrs.confirmed, shade: attrs.shade };
            attrs.shade = null;
          }
          return {
            key,
            title: makeupTitle(attrs),
            valueCents: BigInt(valueCents),
            costCents: costCents !== undefined ? BigInt(costCents) : undefined,
            units,
            unitAttributes: (unit: number) => ({ ...attrs, condition: 'sealed' as const, serial: `${key}-${unit + 1}`, valueCents: String(valueCents) }),
          };
        }),
      ]),
    ),
  };
}
