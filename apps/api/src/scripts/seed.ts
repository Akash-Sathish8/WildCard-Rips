/**
 * Development seed: an admin, a demo user with $1,000, the fragrance catalog
 * (with multiple physical units of the common bottles) and the catalog's packs, For Him
 * and For Her, each with expected value near 90% inside an 85-95% band.
 *
 * The catalog is docs/fragrance-catalog.json, the single source of truth shared
 * with the iOS mock. `mockWeight` there is for the mock only; weights here are
 * solved per physical unit.
 *
 *   pnpm db:migrate && pnpm db:seed
 */
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createDb, schema } from '@rip/db';
import {
  activatePack,
  addToPool,
  checkEvBand,
  consoleAlerts,
  createPack,
  formatUsd,
  intakeItem,
  parseSeedKey,
  startDeposit,
  type Actor,
  type CoreContext,
} from '@rip/core';
import { CONCENTRATION_ABBR, CONCENTRATIONS, CONDITIONS, FAMILIES, GENDERS, type FragranceAttributes } from '@rip/category-fragrances';
import catalogJson from '../../../../docs/fragrance-catalog.json' with { type: 'json' };
import { loadEnv } from '../env';
import { fakePayments } from '../providers';
import { buildRegistry } from '../registry';

const CatalogItem = z.object({
  brand: z.string().min(1),
  name: z.string().min(1),
  conc: z.enum(CONCENTRATIONS),
  ml: z.number().int().positive(),
  condition: z.enum(CONDITIONS),
  family: z.enum(FAMILIES),
  key: z.string().min(1),
  guide: z.number().int().positive().optional(), // whole dollars (curated items)
  guideCents: z.number().int().positive().optional(), // cents (harvested market prices)
  units: z.number().int().positive(),
  year: z.number().int().optional(), // production year of a vintage batch
  discontinued: z.boolean().optional(),
  gender: z.enum(GENDERS).optional(),
  launched: z.number().int().optional(), // launch year of the line
}).refine((c) => c.guide !== undefined || c.guideCents !== undefined, { message: 'item needs guide or guideCents' });
type CatalogItem = z.infer<typeof CatalogItem>;

const CatalogPack = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  tier: z.string().min(1),
  audience: z.enum(['him', 'her']),
  price: z.number().int().positive(), // whole dollars
  pool: z.string().min(1),
  description: z.string(),
});

// Catalog v2: packs name a pool; pools are lists of catalog items (an item can sit in several).
const { packs: PACKS, pools: POOLS } = z
  .object({ version: z.literal(2), packs: z.array(CatalogPack).min(1), pools: z.record(z.string(), z.array(CatalogItem)) })
  .parse(catalogJson);

/** "Creed Aventus EDP 250 ml, 2010 batch" */
function titleFor(c: CatalogItem): string {
  const label = c.name.toLowerCase() === c.brand.toLowerCase() ? c.brand : `${c.brand} ${c.name}`;
  const base = `${label} ${CONCENTRATION_ABBR[c.conc]} ${c.ml} ml`;
  return c.discontinued && c.year ? `${base}, ${c.year} batch` : base;
}

/** Deterministic, unique per physical unit: brand initials + sequence, e.g. "MFK00042". */
let batchSeq = 0;
function batchCodeFor(brand: string): string {
  batchSeq += 1;
  const initials = brand
    .normalize('NFD')
    .toUpperCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Z0-9]/g, '').charAt(0))
    .join('')
    .slice(0, 4);
  return `${initials || 'X'}${String(batchSeq).padStart(5, '0')}`;
}

function attributesFor(c: CatalogItem, guideCents: bigint): FragranceAttributes {
  return {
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
    guideValueCents: guideCents.toString(),
  };
}

/**
 * Pick integer weights w_i proportional to (minFmv / fmv_i)^alpha, scaled so the
 * largest is 1e6, with alpha found by bisection so the pool's EV ratio lands at
 * the target. alpha > 0 favors cheaper units; alpha < 0 favors pricier ones, which
 * a pool needs when its plain unit average sits below the target (Niche Reserve).
 * For alpha >= 0 the scale factor is 1, i.e. w_i = round(1e6 * (minFmv / fmv_i)^alpha).
 * Weights are not money, so floating point is fine here; the EV check itself is exact.
 */
function solveWeights(fmvs: bigint[], price: bigint, targetBps: number): number[] {
  const min = Number(fmvs.reduce((m, v) => (v < m ? v : m)));
  const weightsFor = (alpha: number) => {
    const raw = fmvs.map((v) => (min / Number(v)) ** alpha);
    const top = Math.max(...raw);
    return raw.map((r) => Math.max(1, Math.round(1e6 * (r / top))));
  };
  const ratio = (w: number[]) => {
    const check = checkEvBand({ priceCents: price, targetEvBps: targetBps, evBandLowBps: 0, evBandHighBps: 1e9 }, w.map((weight, i) => ({ itemId: String(i), weight, fmvCents: fmvs[i]! })));
    return check.ratioBps ?? 0;
  };
  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (ratio(weightsFor(mid)) > targetBps) lo = mid;
    else hi = mid;
  }
  return weightsFor((lo + hi) / 2);
}

async function main() {
  const env = loadEnv();
  const { db, close } = createDb(env.DATABASE_URL);
  const ctx: CoreContext = {
    db,
    registry: buildRegistry(env),
    seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
    alerts: consoleAlerts,
    now: () => new Date(),
  };
  try {
    const firstSlug = PACKS[0]!.slug; // "daily-wear"
    const [existing] = await db.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, firstSlug));
    if (existing) {
      console.log(`Already seeded (pack "${firstSlug}" exists). To start over: dropdb rip_dev && createdb rip_dev && pnpm db:migrate && pnpm db:seed`);
      return;
    }

    const [admin] = await db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' }).returning();
    const actor: Actor = { type: 'admin', userId: admin!.id };

    for (const spec of PACKS) {
      const pool = POOLS[spec.pool];
      if (!pool?.length) throw new Error(`pack ${spec.slug} names pool "${spec.pool}", which is missing or empty in the catalog`);
      const priceCents = BigInt(spec.price) * 100n;
      const units: Array<{ id: string; fmv: bigint }> = [];
      for (const c of pool) {
        const title = titleFor(c);
        for (let u = 0; u < c.units; u++) {
          const guideCents = c.guideCents !== undefined ? BigInt(c.guideCents) : BigInt(c.guide!) * 100n;
          const { item, authenticated, reasons } = await intakeItem(ctx, actor, {
            categoryId: 'fragrances',
            title,
            attributes: attributesFor(c, guideCents),
            costBasisCents: (guideCents * 85n) / 100n,
            storageLocation: `VAULT-A/${spec.slug.toUpperCase()}/${String(units.length + 1).padStart(3, '0')}`,
          });
          if (!authenticated) throw new Error(`seed item failed auth: ${title}: ${reasons.join('; ')}`);
          units.push({ id: item.id, fmv: item.fmvCents! });
        }
      }
      const weights = solveWeights(units.map((u) => u.fmv), priceCents, 9000);
      const pack = await createPack(ctx, actor, {
        slug: spec.slug,
        name: spec.name,
        description: spec.description,
        categoryId: 'fragrances',
        tier: spec.tier,
        audience: spec.audience,
        priceCents,
        targetEvBps: 9000,
        evBandLowBps: 8500,
        evBandHighBps: 9500,
      });
      const check = await addToPool(ctx, actor, pack.id, units.map((u, i) => ({ itemId: u.id, weight: weights[i]! })));
      await activatePack(ctx, actor, pack.id);
      console.log(`${spec.name.padEnd(15)} ${formatUsd(priceCents).padStart(8)}  ${String(units.length).padStart(3)} items  EV ${check.ok ? (check.ratioBps / 100).toFixed(2) : '?'}%`);
    }

    const [demo] = await db.insert(schema.users).values({ email: 'demo@rip.local', displayName: 'Demo' }).returning();
    await startDeposit(ctx, fakePayments, { userId: demo!.id, amountCents: 100_000n, idempotencyKey: 'seed-demo-deposit', geo: { ipRegion: 'US-NC', addressRegion: null } });
    console.log('Users: admin@rip.local (admin), demo@rip.local ($1,000.00). Sign in with POST /auth/email/start; dev responses include devCode.');
  } finally {
    await close();
  }
}

await main();
