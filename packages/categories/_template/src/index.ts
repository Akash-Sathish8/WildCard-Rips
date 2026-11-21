/**
 * Starting point for a new category. Don't copy by hand: run
 *
 *   pnpm new:category <id> "<Display name>" <noun> <nouns>     e.g. pnpm new:category watches "Watches" watch watches
 *
 * which copies this folder, renames it and installs it. Then replace every TODO. See ../README.md.
 */
import { z } from 'zod';
import { DEFAULT_BUYBACK_POLICY, type CategoryCatalog, type CategoryPlugin } from '@rip/core';

// TODO: exactly the fields intake staff capture for one item. Money is integer cents as a string; no floats.
export const templateAttributesSchema = z.object({
  brand: z.string().min(1).max(80),
  /** The product line, e.g. "Submariner". */
  model: z.string().min(1).max(120),
  /** Unit serial or SKU, unique per physical unit. */
  sku: z.string().min(1).max(64),
  /** Reference value captured at intake, integer cents as a string. */
  referenceValueCents: z.string().regex(/^\d+$/),
});

export type TemplateAttributes = z.infer<typeof templateAttributesSchema>;

export interface TemplatePluginDeps {
  // TODO: inject external services (verifiers, price feeds) as interfaces here,
  // never import SDKs directly into the plug-in body.
}

export function createTemplatePlugin(_deps: TemplatePluginDeps = {}): CategoryPlugin<TemplateAttributes> {
  return {
    id: 'template', // stable slug, stored on every item and pack
    displayName: 'Template',
    itemSchema: templateAttributesSchema,

    // How the apps show it. Everything is optional; the defaults work for any product.
    manifest: {
      noun: { one: 'item', many: 'items' }, // app copy: "3 items", "Ship an item"
      // Tabs on the Packs screen; leave empty for one tab named after displayName.
      // e.g. [{ id: 'him', label: 'For Him' }, { id: 'her', label: 'For Her', palette: 'rose' }]
      shelves: [],
      // What's drawn until an item has a photo: 'watch', 'bag', 'lipstick', 'compact', 'sneaker',
      // 'ring', 'bottle' (fragrance, adds glass and liquid) or 'object' (a neutral block).
      art: 'object',
    },

    async authenticate({ attributes }) {
      // TODO: call the real verifier (serial lookup, lab report, ...). Never throw for a failed check.
      const ok = !attributes.sku.startsWith('REJECT');
      return { ok, method: 'template_check', reference: attributes.sku, reasons: ok ? [] : ['Rejected by template rule'], details: {}, checkedAt: new Date() };
    },

    async priceOracle(item) {
      // TODO: real market price. Must already respect valueFloor.
      return { cents: BigInt(item.attributes.referenceValueCents), source: 'intake_reference', asOf: new Date() };
    },

    // TODO (optional): valueFloor, e.g. melt value of the metal content.

    buybackPolicy: DEFAULT_BUYBACK_POLICY, // TODO: confirm the category's decay schedule

    shippingRules: {
      insuranceRequired: true,
      signatureRequiredAboveCents: 50_000n,
      hazmat: false, // flammables (fragrance, nail polish, aerosols) must set this to true
      blockedShipRegions: [], // e.g. ['US-AK', 'US-HI'] for ground-only goods
      // blockedRegionMessage: 'Nail polish ships by ground only',
    },

    restrictedRegions: [],

    presentItem(a) {
      return {
        subtitle: `SKU ${a.sku}`,
        badges: [],
        facts: [
          { label: 'Brand', value: a.brand },
          { label: 'Model', value: a.model },
          { label: 'SKU', value: a.sku },
        ],
        // What the apps lay out: small brand line, big name, one detail line. All optional.
        display: {
          brand: a.brand,
          name: a.model,
          detail: null,
          // scale: 1,       // how tall it stands on the collection shelves next to others (0.1…1.1)
          // heightCm: 12,   // real height, for life-size views
          // Steer the drawn art (see manifest.art): colour, metal, and shape.
          // art: { kind: 'bag', hints: { tint: 'cognac', accent: 'gold', variant: 'satchel' } },
        },
      };
    },
  };
}

/**
 * The category's starting stock, for `pnpm db:seed`. Built from data/catalog.json; keep the file in
 * whatever shape is easiest to maintain and map it here.
 */
export function parseTemplateCatalog(json: unknown): CategoryCatalog<TemplateAttributes> {
  const file = z
    .object({
      packs: z.array(z.object({ slug: z.string(), name: z.string(), tier: z.string(), shelf: z.string().default(''), price: z.number().int().positive(), pool: z.string(), description: z.string().default('') })),
      pools: z.record(z.string(), z.array(z.object({ key: z.string(), brand: z.string(), model: z.string(), valueCents: z.number().int().positive(), units: z.number().int().positive() }))),
    })
    .parse(json);
  return {
    categoryId: 'template',
    packs: file.packs.map((p) => ({ ...p, priceCents: BigInt(p.price) * 100n })),
    pools: Object.fromEntries(
      Object.entries(file.pools).map(([name, products]) => [
        name,
        products.map((c) => ({
          key: c.key,
          title: `${c.brand} ${c.model}`,
          valueCents: BigInt(c.valueCents),
          units: c.units,
          unitAttributes: (unit: number) => ({ brand: c.brand, model: c.model, sku: `${c.key.toUpperCase()}-${unit + 1}`, referenceValueCents: String(c.valueCents) }),
        })),
      ]),
    ),
  };
}
