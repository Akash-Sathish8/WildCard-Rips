import type { Cents } from '@rip/core';
import type { CoinAttributes, Grader, Metal } from './schema';

/** Looks up a PCGS/NGC certification. Real implementations call the grader's API. */
export interface CertVerifier {
  readonly name: string;
  /**
   * `claimedGrade` is what the intake form says. Real verifiers must ignore it
   * and return the grade on file; only the fixture echoes it.
   */
  verify(q: { grader: Exclude<Grader, 'none'>; certNumber: string; claimedGrade: string | null }): Promise<CertRecord | null>;
}

export interface CertRecord {
  certNumber: string;
  grade: string;
  year: number | null;
  description: string;
  raw: Record<string, unknown>;
}

/** Spot price per troy ounce, in cents. */
export interface SpotPriceProvider {
  readonly name: string;
  spot(metal: Metal): Promise<{ centsPerOzt: Cents; asOf: Date } | null>;
}

/** Numismatic price guide (collector value above melt). */
export interface PriceGuide {
  readonly name: string;
  lookup(attrs: CoinAttributes): Promise<{ cents: Cents; asOf: Date } | null>;
}

// ---------------------------------------------------------------------------
// Fixture implementations for development and tests. Deterministic, no network.
// ---------------------------------------------------------------------------

/**
 * Treats every well-formed cert as found and echoes the grade the item claims,
 * unless the cert is listed in `unknown` (not found) or `grades` (grade on file differs).
 */
export function createFixtureCertVerifier(opts: { unknown?: Iterable<string>; grades?: Record<string, string> } = {}): CertVerifier {
  const unknown = new Set(opts.unknown ?? []);
  const grades = new Map(Object.entries(opts.grades ?? {}));
  return {
    name: 'fixture',
    async verify({ grader, certNumber, claimedGrade }) {
      if (unknown.has(certNumber)) return null;
      const grade = grades.get(certNumber) ?? claimedGrade ?? 'MS65';
      return { certNumber, grade, year: null, description: `${grader} fixture record`, raw: { fixture: true } };
    },
  };
}

/** Fixture spot prices (illustrative, not market data). */
export const FIXTURE_SPOT_CENTS_PER_OZT: Record<Metal, Cents> = {
  gold: 300_000n,
  silver: 3_500n,
  platinum: 100_000n,
  palladium: 100_000n,
  copper: 0n,
  nickel: 0n,
  clad: 0n,
};

export function createFixtureSpotProvider(prices: Partial<Record<Metal, Cents>> = {}): SpotPriceProvider {
  const table = { ...FIXTURE_SPOT_CENTS_PER_OZT, ...prices };
  return {
    name: 'fixture_spot',
    async spot(metal) {
      return { centsPerOzt: table[metal], asOf: new Date() };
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
