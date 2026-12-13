/**
 * The fragrance catalog file (docs/fragrance-catalog.json, built by tools/catalog/build.py) as a
 * generic CategoryCatalog: the seed and ops tools only ever see that shape.
 */
import { z } from 'zod';
import type { CategoryCatalog, CatalogProduct } from '@rip/core';
import { fragranceNames, nameSaysConcentration } from './names';
import { CONCENTRATION_ABBR } from './plugin';
import { CONCENTRATIONS, CONDITIONS, FAMILIES, GENDERS, type FragranceAttributes } from './schema';

export const FragranceCatalogItem = z
  .object({
    brand: z.string().min(1),
    name: z.string().min(1),
    conc: z.enum(CONCENTRATIONS),
    ml: z.number().int().positive(),
    condition: z.enum(CONDITIONS),
    family: z.enum(FAMILIES),
    key: z.string().min(1),
    guide: z.number().int().positive().optional(), // whole dollars (curated items)
    guideCents: z.number().int().positive().optional(), // cents (harvested market prices)
    retailCents: z.number().int().positive().optional(), // cents, the brand's list price (docs/catalog-prices.csv)
    units: z.number().int().positive(),
    year: z.number().int().optional(), // production year of a vintage batch
    discontinued: z.boolean().optional(),
    gender: z.enum(GENDERS).optional(),
    launched: z.number().int().optional(), // launch year of the line
    vial: z.boolean().optional(), // the brand's own sample vial, not a bottle
    sku: z.string().min(1).optional(), // FragranceNet's SKU: the daily price feed is keyed by it
  })
  .refine((c) => c.guide !== undefined || c.guideCents !== undefined, { message: 'item needs guide or guideCents' });
export type FragranceCatalogItem = z.infer<typeof FragranceCatalogItem>;

const FragranceCatalogPack = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  tier: z.string().min(1),
  /** The shelf (For Him / For Her). Called audience in catalog v2. */
  audience: z.enum(['him', 'her']),
  price: z.number().int().positive(), // whole dollars
  pool: z.string().min(1),
  description: z.string(),
  ev: z.number().int().min(50).max(99).optional(), // payout target in percent; 90 when absent
});

// Catalog v2: packs name a pool; pools are lists of catalog items (an item can sit in several).
const FragranceCatalogFile = z.object({
  version: z.literal(2),
  packs: z.array(FragranceCatalogPack).min(1),
  pools: z.record(z.string(), z.array(FragranceCatalogItem)),
});

/** "Creed Aventus EDP 250 ml, 2010 batch"; "Prada Luna Rossa Ocean Parfum 1 ml vial" */
export function fragranceTitle(c: FragranceCatalogItem): string {
  const { name, label } = fragranceNames(c.brand, c.name);
  const abbr = CONCENTRATION_ABBR[c.conc];
  const base = `${label}${nameSaysConcentration(name, abbr) ? '' : ` ${abbr}`} ${c.ml} ml${c.vial ? ' vial' : ''}`;
  return c.discontinued && c.year ? `${base}, ${c.year} batch` : base;
}

/** The value the app shows: retail when known, else the guide price. */
function shownCents(c: FragranceCatalogItem): bigint {
  if (c.retailCents !== undefined) return BigInt(c.retailCents);
  return c.guideCents !== undefined ? BigInt(c.guideCents) : BigInt(c.guide!) * 100n;
}

/** Parse the catalog file into the generic shape. Batch codes are unique per unit: brand initials + a sequence ("MFK00042"). */
export function parseFragranceCatalog(json: unknown): CategoryCatalog<FragranceAttributes> {
  const file = FragranceCatalogFile.parse(json);
  let batchSeq = 0;
  const batchCodeFor = (brand: string) => {
    batchSeq += 1;
    const initials = brand
      .normalize('NFD')
      .toUpperCase()
      .split(/\s+/)
      .map((w) => w.replace(/[^A-Z0-9]/g, '').charAt(0))
      .join('')
      .slice(0, 4);
    return `${initials || 'X'}${String(batchSeq).padStart(5, '0')}`;
  };
  const product = (c: FragranceCatalogItem): CatalogProduct<FragranceAttributes> => {
    const valueCents = shownCents(c);
    return {
      key: c.key,
      title: fragranceTitle(c),
      valueCents,
      ...(c.sku ? { supplierSku: c.sku } : {}),
      units: c.units,
      unitAttributes: () => ({
        brand: c.brand,
        name: c.name,
        concentration: c.conc,
        sizeMl: c.ml,
        condition: c.condition,
        fillPercent: 100,
        family: c.family,
        batchCode: batchCodeFor(c.brand),
        productionYear: c.year ?? null,
        discontinued: c.discontinued ?? false,
        gender: c.gender ?? null,
        launchYear: c.launched ?? null,
        guideValueCents: valueCents.toString(),
      }),
    };
  };
  return {
    categoryId: 'fragrances',
    packs: file.packs.map((p) => ({
      slug: p.slug,
      name: p.name,
      tier: p.tier,
      shelf: p.audience,
      priceCents: BigInt(p.price) * 100n,
      pool: p.pool,
      description: p.description,
      ...(p.ev ? { targetEvBps: p.ev * 100 } : {}),
    })),
    pools: Object.fromEntries(Object.entries(file.pools).map(([name, items]) => [name, items.map(product)])),
  };
}
