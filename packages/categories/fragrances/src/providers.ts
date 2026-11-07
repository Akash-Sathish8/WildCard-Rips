import type { Cents } from '@rip/core';
import { BATCH_CODE_RE, type FragranceAttributes } from './schema';

/** Looks up a batch code. Real implementations call a batch-code decoding service. */
export interface BatchCodeVerifier {
  readonly name: string;
  /**
   * `claimedYear` is what the intake form says. Real verifiers must ignore it
   * and return the year on file; only the fixture echoes it.
   */
  lookup(q: { brand: string; batchCode: string; claimedYear: number | null }): Promise<BatchCodeRecord | null>;
}

export interface BatchCodeRecord {
  batchCode: string;
  /** Year the batch was produced, or null if the service cannot date it. */
  producedYear: number | null;
  raw: Record<string, unknown>;
}

/** Market price guide for a full bottle. */
export interface PriceGuide {
  readonly name: string;
  lookup(attrs: FragranceAttributes): Promise<{ cents: Cents; asOf: Date } | null>;
}

// ---------------------------------------------------------------------------
// Fixture implementations for development and tests. Deterministic, no network.
// ---------------------------------------------------------------------------

/**
 * Treats every well-formed batch code as found and echoes the year the item
 * claims, unless the code is listed in `unknown` (not found) or `years`
 * (year on file differs, or null for an undatable batch).
 */
export function createFixtureBatchCodeVerifier(opts: { unknown?: Iterable<string>; years?: Record<string, number | null> } = {}): BatchCodeVerifier {
  const unknown = new Set(opts.unknown ?? []);
  const years = new Map(Object.entries(opts.years ?? {}));
  return {
    name: 'fixture',
    async lookup({ brand, batchCode, claimedYear }) {
      if (!BATCH_CODE_RE.test(batchCode) || unknown.has(batchCode)) return null;
      const producedYear = years.has(batchCode) ? years.get(batchCode)! : claimedYear;
      return { batchCode, producedYear, raw: { fixture: true, brand } };
    },
  };
}

/** Uses the guide value captured on the item at intake. */
export function createAttributeGuide(): PriceGuide {
  return {
    name: 'intake_guide',
    async lookup(attrs) {
      return attrs.guideValueCents === null ? null : { cents: BigInt(attrs.guideValueCents), asOf: new Date() };
    },
  };
}
