import { DEFAULT_BUYBACK_POLICY, type CategoryPlugin, type Cents, type Item } from '@rip/core';
import { createAttributeGuide, createFixtureBatchCodeVerifier, type BatchCodeVerifier, type PriceGuide } from './providers';
import { fragranceAttributesSchema, type Concentration, type Condition, type Family, type FragranceAttributes } from './schema';

export interface FragrancePluginDeps {
  batchVerifier: BatchCodeVerifier;
  priceGuide: PriceGuide;
  /** Shipments above this declared value need a signature. Default $500. */
  signatureAboveCents?: Cents;
}

/** Partials below this fill level are not accepted at intake. */
export const MIN_PARTIAL_FILL_PERCENT = 50;

/**
 * Places that are air-only from the contiguous US. Fragrance is a flammable
 * liquid (hazmat, ground only), so it cannot ship there. Territories are listed
 * both as ISO 3166-2:US subdivisions and as their own ISO 3166-1 codes, since a
 * geo or address provider may report either.
 */
export const AIR_ONLY_REGIONS = [
  'US-AK', 'US-HI', 'US-PR', 'US-VI', 'US-GU', 'US-AS', 'US-MP', 'US-UM',
  'PR', 'VI', 'GU', 'AS', 'MP', 'UM',
] as const;

export const CONCENTRATION_LABEL: Record<Concentration, string> = {
  cologne: 'Eau de Cologne',
  edt: 'Eau de Toilette',
  edp: 'Eau de Parfum',
  parfum: 'Parfum',
  extrait: 'Extrait de Parfum',
};

/** Short form for item titles: "Creed Aventus EDP 100 ml". */
export const CONCENTRATION_ABBR: Record<Concentration, string> = {
  cologne: 'EDC',
  edt: 'EDT',
  edp: 'EDP',
  parfum: 'Parfum',
  extrait: 'Extrait',
};

const CONDITION_LABEL: Record<Condition, string> = {
  sealed: 'Sealed',
  unboxed: 'Unboxed',
  tester: 'Tester',
  partial: 'Partial',
};

const FAMILY_LABEL: Record<Family, string> = {
  fresh: 'Fresh',
  citrus: 'Citrus',
  aquatic: 'Aquatic',
  aromatic: 'Aromatic',
  woody: 'Woody',
  amber: 'Amber',
  leather: 'Leather',
  gourmand: 'Gourmand',
  floral: 'Floral',
};

/** Full-bottle value scaled to what is left, floored to whole cents. */
export function scaleByFill(fullBottleCents: Cents, fillPercent: number): Cents {
  return (fullBottleCents * BigInt(fillPercent)) / 100n;
}

export function createFragrancePlugin(deps: FragrancePluginDeps): CategoryPlugin<FragranceAttributes> {
  return {
    id: 'fragrances',
    displayName: 'Fragrances',
    itemSchema: fragranceAttributesSchema,

    async authenticate({ attributes: a }) {
      const checkedAt = new Date();
      const method = 'batch_code_lookup';
      const reasons: string[] = [];
      if (a.condition === 'partial' && a.fillPercent < MIN_PARTIAL_FILL_PERCENT) {
        reasons.push(`Partials must be at least ${MIN_PARTIAL_FILL_PERCENT}% full, this one is ${a.fillPercent}%`);
      }
      const record = await deps.batchVerifier.lookup({ brand: a.brand, batchCode: a.batchCode, claimedYear: a.productionYear });
      if (!record) {
        reasons.unshift(`No ${a.brand} batch on file for code ${a.batchCode}`);
        return { ok: false, method, reference: a.batchCode, reasons, details: { verifier: deps.batchVerifier.name }, checkedAt };
      }
      if (a.productionYear !== null && record.producedYear !== a.productionYear) {
        reasons.push(
          record.producedYear === null
            ? `Batch ${a.batchCode} has no production year on file, item claims ${a.productionYear}`
            : `Batch ${a.batchCode} was produced in ${record.producedYear}, item claims ${a.productionYear}`,
        );
      }
      return {
        ok: reasons.length === 0,
        method,
        reference: a.batchCode,
        reasons,
        details: { verifier: deps.batchVerifier.name, record: { ...record.raw, batchCode: record.batchCode, producedYear: record.producedYear } },
        checkedAt,
      };
    },

    // No valueFloor: a fragrance has no hard floor like melt value, so the core stores none.
    async priceOracle(item: Item<FragranceAttributes>) {
      const a = item.attributes;
      const guide = await deps.priceGuide.lookup(a);
      const fullBottleCents = guide?.cents ?? 0n;
      return {
        // fillPercent is 100 for everything except partials (the schema enforces it).
        cents: scaleByFill(fullBottleCents, a.fillPercent),
        source: guide ? deps.priceGuide.name : 'no_guide',
        asOf: guide?.asOf ?? new Date(),
        components: { guideCents: fullBottleCents.toString(), fillPercent: String(a.fillPercent) },
      };
    },

    buybackPolicy: DEFAULT_BUYBACK_POLICY,

    shippingRules: {
      insuranceRequired: true,
      signatureRequiredAboveCents: deps.signatureAboveCents ?? 50_000n,
      hazmat: true,
      blockedShipRegions: [...AIR_ONLY_REGIONS],
    },

    presentItem(a) {
      const conditionLabel = CONDITION_LABEL[a.condition];
      const badges = [
        conditionLabel,
        ...(a.discontinued ? ['Discontinued'] : []),
        ...(a.discontinued && a.productionYear !== null ? [`${a.productionYear} batch`] : []),
      ];
      const facts = [
        { label: 'Brand', value: a.brand },
        { label: 'Fragrance', value: a.name },
        { label: 'Concentration', value: CONCENTRATION_LABEL[a.concentration] },
        { label: 'Size', value: `${a.sizeMl} ml` },
        { label: 'Condition', value: a.condition === 'partial' ? `${conditionLabel}, ${a.fillPercent}% full` : conditionLabel },
        { label: 'Family', value: FAMILY_LABEL[a.family] },
        { label: 'Batch', value: a.batchCode },
      ];
      if (a.productionYear !== null) facts.push({ label: 'Produced', value: String(a.productionYear) });
      if (a.launchYear !== null) facts.push({ label: 'Launched', value: String(a.launchYear) });
      if (a.gender !== null) facts.push({ label: 'For', value: a.gender === 'unisex' ? 'Everyone' : a.gender === 'men' ? 'Men' : 'Women' });
      return { subtitle: `${CONCENTRATION_LABEL[a.concentration]} · ${a.sizeMl} ml`, badges, facts };
    },
  };
}

/** Batch code the fixture verifier reports as not found. */
export const FIXTURE_UNKNOWN_BATCH_CODE = 'NOTFOUND1';

/** Fragrance plug-in wired to deterministic fixtures (dev, tests, seed data). */
export function createFixtureFragrancePlugin(): CategoryPlugin<FragranceAttributes> {
  return createFragrancePlugin({
    batchVerifier: createFixtureBatchCodeVerifier({ unknown: [FIXTURE_UNKNOWN_BATCH_CODE] }),
    priceGuide: createAttributeGuide(),
  });
}
