/**
 * Starting point for a new category. Copy this folder, rename, and replace
 * every TODO. See ../README.md for the full checklist.
 */
import { z } from 'zod';
import { DEFAULT_BUYBACK_POLICY, type CategoryPlugin } from '@rip/core';

// TODO: describe exactly the fields intake staff must capture for one item.
export const templateAttributesSchema = z.object({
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
    id: 'template', // TODO: stable slug, e.g. "gold" or "fragrance"
    displayName: 'Template', // TODO
    itemSchema: templateAttributesSchema,

    async authenticate({ attributes }) {
      // TODO: call the real verifier (assay, batch-code lookup, ...). Never throw for a failed check.
      const ok = !attributes.sku.startsWith('REJECT');
      return { ok, method: 'template_check', reasons: ok ? [] : ['Rejected by template rule'], details: {}, checkedAt: new Date() };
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
      hazmat: false, // TODO: fragrance and other flammables must set this to true
      blockedShipRegions: [],
    },

    restrictedRegions: [],

    presentItem(a) {
      return { subtitle: `SKU ${a.sku}`, badges: [], facts: [{ label: 'SKU', value: a.sku }] };
    },
  };
}
