import type { z } from 'zod';
import type { Cents } from '../money';

/**
 * The contract every product category implements. The core only ever talks to
 * categories through this interface (via the CategoryRegistry). Adding a
 * category must never require a change in @rip/core.
 */
export interface CategoryPlugin<TAttrs = unknown> {
  /** Stable slug: "fragrances", "gold", "watches". */
  id: string;
  displayName: string;

  /** Category-specific item fields (grader, cert number, metal, weight, ...). */
  itemSchema: z.ZodType<TAttrs>;

  /** Verify an item at intake (cert lookup, assay, batch code, ...). Never throws for a failed check. */
  authenticate(item: ItemDraft<TAttrs>): Promise<AuthResult>;

  /** Current fair market value. Must already respect the category's own floor. */
  priceOracle(item: Item<TAttrs>): Promise<PriceQuote>;

  /** Optional hard floor (e.g. melt value). The core re-applies it to every quote. */
  valueFloor?(item: Item<TAttrs>): Promise<Cents>;

  /** Buyback decay schedule. */
  buybackPolicy: BuybackPolicy;

  /** Insurance, signature, hazmat and shipping-region rules. */
  shippingRules: ShippingRules;

  /** Regions where this category may not be sold at all, on top of global geofencing. */
  restrictedRegions?: string[];

  /** Optional presentation hints so generic UIs can render an item card. */
  presentItem?(attrs: TAttrs): ItemPresentation;
}

export interface ItemDraft<TAttrs = unknown> {
  categoryId: string;
  title: string;
  attributes: TAttrs;
}

export interface Item<TAttrs = unknown> extends ItemDraft<TAttrs> {
  id: string;
  costBasisCents: Cents;
}

export interface AuthResult {
  ok: boolean;
  /** e.g. "pcgs_cert_lookup", "assay", "batch_code". */
  method: string;
  /** External reference, e.g. a cert number or lab report id. */
  reference?: string;
  /** Why the check failed (or warnings on success). */
  reasons: string[];
  /** Raw details from the verifier, stored for audit. */
  details: Record<string, unknown>;
  checkedAt: Date;
}

export interface PriceQuote {
  cents: Cents;
  /** e.g. "pcgs_price_guide", "melt". */
  source: string;
  asOf: Date;
  floorCents?: Cents;
  /** Breakdown for audit/UI, e.g. { guide: "125000", melt: "98000" }. Money as integer strings. */
  components?: Record<string, string>;
}

/**
 * Ordered decay steps. A step applies while elapsed time since reveal is
 * strictly less than `untilSeconds`. The final step has `untilSeconds: null`
 * and applies forever after.
 */
export interface BuybackPolicy {
  steps: BuybackStep[];
}

export interface BuybackStep {
  untilSeconds: number | null;
  /** Offer as basis points of the FMV snapshot (10000 = 100%). */
  bps: number;
}

export interface ShippingRules {
  insuranceRequired: boolean;
  /** Require a signature when the declared value exceeds this. null = never required by category. */
  signatureRequiredAboveCents: Cents | null;
  hazmat: boolean;
  /** Regions this category cannot be shipped to (ISO 3166-1/2 codes). */
  blockedShipRegions: string[];
}

export interface ItemPresentation {
  subtitle: string;
  badges: string[];
  /** Label/value pairs for a detail view. */
  facts: Array<{ label: string; value: string }>;
}
