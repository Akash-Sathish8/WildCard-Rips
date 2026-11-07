import { DEFAULT_BUYBACK_POLICY, maxCents, type CategoryPlugin, type Cents, type Item } from '@rip/core';
import {
  createAttributeGuide,
  createFixtureCertVerifier,
  createFixtureSpotProvider,
  type CertVerifier,
  type PriceGuide,
  type SpotPriceProvider,
} from './providers';
import { coinAttributesSchema, PRECIOUS_METALS, type CoinAttributes } from './schema';

export interface CoinsPluginDeps {
  certVerifier: CertVerifier;
  spotPrices: SpotPriceProvider;
  priceGuide: PriceGuide;
  /** Shipments above this declared value need a signature. Default $500. */
  signatureAboveCents?: Cents;
}

const MICRO = 1_000_000n;

/** Melt value: spot x pure metal content, floored to whole cents. */
export function meltValueCents(spotCentsPerOzt: Cents, metalContentMicroOzt: number): Cents {
  return (spotCentsPerOzt * BigInt(metalContentMicroOzt)) / MICRO;
}

/** "1.0000 ozt" from millionths of an ounce, with integer math. */
export function formatOzt(micro: number): string {
  const m = BigInt(micro);
  const whole = m / MICRO;
  const frac = ((m % MICRO) / 100n).toString().padStart(4, '0');
  return `${whole}.${frac} ozt`;
}

const METAL_LABEL: Record<CoinAttributes['metal'], string> = {
  gold: 'Gold',
  silver: 'Silver',
  platinum: 'Platinum',
  palladium: 'Palladium',
  copper: 'Copper',
  nickel: 'Nickel',
  clad: 'Clad',
};

export function createCoinsPlugin(deps: CoinsPluginDeps): CategoryPlugin<CoinAttributes> {
  async function melt(attrs: CoinAttributes): Promise<{ cents: Cents; spot: Cents }> {
    if (!PRECIOUS_METALS.has(attrs.metal) || attrs.metalContentMicroOzt === 0) return { cents: 0n, spot: 0n };
    const spot = await deps.spotPrices.spot(attrs.metal);
    if (!spot) return { cents: 0n, spot: 0n };
    return { cents: meltValueCents(spot.centsPerOzt, attrs.metalContentMicroOzt), spot: spot.centsPerOzt };
  }

  return {
    id: 'coins',
    displayName: 'Coins & Bullion',
    itemSchema: coinAttributesSchema,

    async authenticate({ attributes: a }) {
      const checkedAt = new Date();
      if (a.grader === 'none') {
        const reasons = PRECIOUS_METALS.has(a.metal) && a.metalContentMicroOzt > 0 ? [] : ['Raw coins are only accepted as precious-metal bullion'];
        return { ok: reasons.length === 0, method: 'bullion_inspection', reasons, details: { metal: a.metal }, checkedAt };
      }
      const record = await deps.certVerifier.verify({ grader: a.grader, certNumber: a.certNumber!, claimedGrade: a.grade });
      if (!record) {
        return { ok: false, method: `${a.grader.toLowerCase()}_cert_lookup`, reference: a.certNumber!, reasons: [`${a.grader} has no record of cert ${a.certNumber}`], details: {}, checkedAt };
      }
      const norm = (g: string) => g.replace('-', '').replace('+', '');
      const reasons = norm(record.grade) === norm(a.grade!) ? [] : [`Grade on file is ${record.grade}, item claims ${a.grade}`];
      return {
        ok: reasons.length === 0,
        method: `${a.grader.toLowerCase()}_cert_lookup`,
        reference: a.certNumber!,
        reasons,
        details: { verifier: deps.certVerifier.name, record: { ...record.raw, grade: record.grade, description: record.description } },
        checkedAt,
      };
    },

    async priceOracle(item: Item<CoinAttributes>) {
      const a = item.attributes;
      const [guide, m] = await Promise.all([deps.priceGuide.lookup(a), melt(a)]);
      const guideCents = guide?.cents ?? 0n;
      const cents = maxCents(guideCents, m.cents);
      return {
        cents,
        source: guide && guideCents >= m.cents ? deps.priceGuide.name : 'melt',
        asOf: guide?.asOf ?? new Date(),
        floorCents: m.cents,
        components: { guideCents: guideCents.toString(), meltCents: m.cents.toString(), spotCentsPerOzt: m.spot.toString() },
      };
    },

    async valueFloor(item: Item<CoinAttributes>) {
      return (await melt(item.attributes)).cents;
    },

    buybackPolicy: DEFAULT_BUYBACK_POLICY,

    shippingRules: {
      insuranceRequired: true,
      signatureRequiredAboveCents: deps.signatureAboveCents ?? 50_000n,
      hazmat: false,
      blockedShipRegions: [],
    },

    presentItem(a) {
      const gradeLabel = a.grader === 'none' ? 'Raw' : `${a.grader} ${a.grade}`;
      const badges = [a.grader === 'none' ? 'Bullion' : a.grader, ...(a.grade ? [a.grade] : []), ...(a.designation ? [a.designation] : [])];
      const facts = [
        { label: 'Year', value: String(a.year) },
        { label: 'Mint mark', value: a.mintMark ?? 'None' },
        { label: 'Denomination', value: a.denomination },
        { label: 'Series', value: a.series },
        { label: 'Grade', value: gradeLabel },
      ];
      if (PRECIOUS_METALS.has(a.metal) && a.metalContentMicroOzt > 0) {
        facts.push({ label: 'Metal content', value: `${formatOzt(a.metalContentMicroOzt)} ${a.metal}` });
      }
      if (a.certNumber) facts.push({ label: 'Cert', value: `${a.grader} #${a.certNumber}` });
      return { subtitle: `${gradeLabel} · ${METAL_LABEL[a.metal]}`, badges, facts };
    },
  };
}

/** Coins plug-in wired to deterministic fixtures (dev, tests, seed data). */
export function createFixtureCoinsPlugin(): CategoryPlugin<CoinAttributes> {
  return createCoinsPlugin({
    certVerifier: createFixtureCertVerifier({ unknown: ['99999999'] }),
    spotPrices: createFixtureSpotProvider(),
    priceGuide: createAttributeGuide(),
  });
}
