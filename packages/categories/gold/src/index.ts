/**
 * Gold & Silver: bullion coins, rounds and bars from a bullion dealer (JM Bullion), dropshipped to
 * the winner. Prices follow spot every day (`livePrices`): value = spot × fine troy oz × (1 + the
 * dealer premium measured at harvest), never below melt. Coming soon; Vault shelf.
 */
import { z } from 'zod';
import { DEFAULT_BUYBACK_POLICY, type CategoryCatalog, type CategoryPlugin, type Cents } from '@rip/core';

export const METALS = ['gold', 'silver'] as const;
export type Metal = (typeof METALS)[number];

export const goldAttributesSchema = z.object({
  brand: z.string().min(1).max(80),
  product: z.string().min(1).max(160),
  metal: z.enum(METALS),
  /** Fine troy ounces of metal, in thousandths (1/10 oz = 100, 1 oz = 1000, 10 oz = 10000). */
  fineOzMilli: z.number().int().min(1).max(1_000_000),
  form: z.enum(['coin', 'round', 'bar']),
  /** The dealer's price over melt at harvest, in basis points (800 = 8% over spot). */
  premiumBps: z.number().int().min(0).max(100_000),
  /** Value at harvest, integer cents as a string: used when no spot price is available. */
  valueCents: z.string().regex(/^\d+$/),
  condition: z.literal('new'),
  retailer: z.enum(['jmbullion', 'brand']),
  retailerSku: z.string().min(1).max(120),
  serial: z.string().min(1).max(160),
  aspectMilli: z.number().int().min(100).max(4000).nullable(),
  tint: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
});

export type GoldAttributes = z.infer<typeof goldAttributesSchema>;

/** Spot price per troy ounce, in cents. */
export interface SpotPriceProvider {
  readonly name: string;
  spotCentsPerOz(metal: Metal): Promise<{ cents: Cents; asOf: Date }>;
}

const SYMBOL: Record<Metal, string> = { gold: 'XAU', silver: 'XAG' };

/**
 * gold-api.com: free, no key. One request per metal, cached for `ttlMs` (the daily job prices
 * every unit with one quote per metal).
 */
export function goldApiSpotProvider(opts: { fetchImpl?: typeof fetch; ttlMs?: number; now?: () => number } = {}): SpotPriceProvider {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const ttl = opts.ttlMs ?? 10 * 60_000;
  const now = opts.now ?? Date.now;
  const cache = new Map<Metal, { at: number; value: Promise<{ cents: Cents; asOf: Date }> }>();
  return {
    name: 'gold-api.com',
    spotCentsPerOz(metal) {
      const hit = cache.get(metal);
      if (hit && now() - hit.at < ttl) return hit.value;
      const value = (async () => {
        const res = await fetchImpl(`https://api.gold-api.com/price/${SYMBOL[metal]}`, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) throw new Error(`gold-api.com answered ${res.status} for ${metal}`);
        const body = (await res.json()) as { price?: number; updatedAt?: string };
        if (typeof body.price !== 'number' || !(body.price > 0)) throw new Error(`gold-api.com gave no ${metal} price`);
        return { cents: BigInt(Math.round(body.price * 100)), asOf: body.updatedAt ? new Date(body.updatedAt) : new Date() };
      })();
      cache.set(metal, { at: now(), value });
      value.catch(() => cache.delete(metal));
      return value;
    },
  };
}

/** A fixed spot price, for tests and local runs. */
export function fixedSpotProvider(prices: Record<Metal, Cents>): SpotPriceProvider {
  return { name: 'fixed', spotCentsPerOz: async (metal) => ({ cents: prices[metal], asOf: new Date() }) };
}

/** Melt value: spot × fine oz. */
export const meltCents = (spot: Cents, fineOzMilli: number): Cents => (spot * BigInt(fineOzMilli)) / 1000n;
/** Market value: melt plus the dealer premium, rounded up to the cent. */
export const marketCents = (spot: Cents, a: Pick<GoldAttributes, 'fineOzMilli' | 'premiumBps'>): Cents =>
  (spot * BigInt(a.fineOzMilli) * BigInt(10_000 + a.premiumBps) + 9_999_999n) / 10_000_000n;

export interface GoldPluginDeps {
  /** Null: no live prices, every unit keeps its harvest value (local runs without a network). */
  spot: SpotPriceProvider | null;
  blockedSkus?: readonly string[];
}

export function createGoldPlugin(deps: GoldPluginDeps): CategoryPlugin<GoldAttributes> {
  const blocked = new Set(deps.blockedSkus ?? []);
  return {
    id: 'gold',
    displayName: 'Gold & Silver',
    itemSchema: goldAttributesSchema,
    rippable: false,
    comingSoon: true,
    livePrices: deps.spot !== null,

    manifest: { noun: { one: 'piece', many: 'pieces' }, shelves: [{ id: 'vault', label: 'Vault' }], art: 'compact' },

    async authenticate({ attributes: a }) {
      const reasons: string[] = [];
      if (blocked.has(a.retailerSku)) reasons.push(`${a.retailer} ${a.retailerSku} is blocked from intake`);
      return { ok: reasons.length === 0, method: 'authorized_dealer', reference: `${a.retailer}:${a.retailerSku}`, reasons, details: { retailer: a.retailer }, checkedAt: new Date() };
    },

    async priceOracle(item) {
      const a = item.attributes;
      if (!deps.spot) return { cents: BigInt(a.valueCents), source: 'harvest', asOf: new Date() };
      const { cents: spot, asOf } = await deps.spot.spotCentsPerOz(a.metal);
      return {
        cents: marketCents(spot, a),
        source: `spot:${deps.spot.name}`,
        asOf,
        components: { spotCentsPerOz: spot.toString(), meltCents: meltCents(spot, a.fineOzMilli).toString(), premiumBps: String(a.premiumBps) },
      };
    },

    async valueFloor(item) {
      if (!deps.spot) return 0n;
      const { cents: spot } = await deps.spot.spotCentsPerOz(item.attributes.metal);
      return meltCents(spot, item.attributes.fineOzMilli);
    },

    buybackPolicy: DEFAULT_BUYBACK_POLICY,
    shippingRules: { insuranceRequired: false, signatureRequiredAboveCents: null, hazmat: false, blockedShipRegions: [] },
    restrictedRegions: [],

    presentItem(a) {
      const oz = ozLabel(a.fineOzMilli);
      const metal = a.metal === 'gold' ? 'Gold' : 'Silver';
      return {
        subtitle: `${oz} ${metal}`,
        badges: [],
        facts: [
          { label: 'Metal', value: metal },
          { label: 'Weight', value: `${oz} fine` },
          { label: 'Form', value: a.form[0]!.toUpperCase() + a.form.slice(1) },
          { label: 'Condition', value: 'New' },
        ],
        display: {
          brand: a.brand,
          name: a.product,
          detail: `${oz} · ${metal}`,
          highlight: null,
          scale: a.form === 'bar' ? 0.35 : 0.3,
          heightCm: null,
          aspect: a.aspectMilli !== null ? a.aspectMilli / 1000 : a.form === 'bar' ? 0.6 : 1,
          art: { kind: 'compact', hints: { seed: a.retailerSku, variant: a.form === 'bar' ? 'square' : 'round', tint: a.tint ?? (a.metal === 'gold' ? '#c9a227' : '#c0c4c8'), accent: a.metal === 'gold' ? 'gold' : 'silver' } },
        },
      };
    },
  };
}

function ozLabel(milli: number): string {
  const frac: Record<number, string> = { 100: '1/10 oz', 250: '1/4 oz', 500: '1/2 oz' };
  return frac[milli] ?? `${milli / 1000} oz`;
}

const productSchema = goldAttributesSchema
  .omit({ serial: true, condition: true, valueCents: true })
  .extend({ valueCents: z.number().int().positive(), costCents: z.number().int().positive().optional(), units: z.number().int().positive() });

const catalogFileSchema = z.object({
  version: z.literal(1),
  category: z.literal('gold'),
  packs: z.array(z.object({ slug: z.string(), name: z.string(), tier: z.string(), shelf: z.string(), price: z.number().int().positive(), pool: z.string(), description: z.string().default('') })),
  products: z.record(z.string(), productSchema),
  pools: z.record(z.string(), z.array(z.string())),
});

export function parseGoldCatalog(json: unknown): CategoryCatalog<GoldAttributes> {
  const file = catalogFileSchema.parse(json);
  return {
    categoryId: 'gold',
    packs: file.packs.map((p) => ({ ...p, priceCents: BigInt(p.price) * 100n })),
    pools: Object.fromEntries(
      Object.entries(file.pools).map(([name, keys]) => [
        name,
        keys.map((key) => {
          const { valueCents, costCents, units, ...attrs } = file.products[key] ?? (() => { throw new Error(`pool ${name}: no product ${key}`); })();
          return {
            key,
            title: attrs.product,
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
