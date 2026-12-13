import type { Cents } from '@rip/core';
import type { FragranceAttributes } from './schema';

/** Market price guide for a full bottle. */
export interface PriceGuide {
  readonly name: string;
  lookup(attrs: FragranceAttributes): Promise<{ cents: Cents; asOf: Date } | null>;
}

// ---------------------------------------------------------------------------
// Fixture implementations for development and tests. Deterministic, no network.
// ---------------------------------------------------------------------------

/** Uses the guide value captured on the item at intake. */
export function createAttributeGuide(): PriceGuide {
  return {
    name: 'intake_guide',
    async lookup(attrs) {
      return attrs.guideValueCents === null ? null : { cents: BigInt(attrs.guideValueCents), asOf: new Date() };
    },
  };
}
